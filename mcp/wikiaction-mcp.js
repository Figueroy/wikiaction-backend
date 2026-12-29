#!/usr/bin/env node
"use strict";
/**
 * Serveur MCP de Wikiaction — lecture seule.
 *
 * Expose le catalogue public de Wikiaction (121 projets, ~740 actions) à un
 * agent qui parle MCP (Claude Desktop, Cline, n'importe quel client).
 * Aucune dépendance : JSON-RPC 2.0 sur l'entrée/sortie standard.
 *
 * ⛔ LECTURE SEULE, PAR CONSTRUCTION. Ce serveur n'expose aucune écriture :
 * ni création de projet, ni engagement, ni vote. La règle du protocole est
 * qu'un agent ne doit jamais créer l'illusion d'une mobilisation humaine ;
 * les seules écritures prévues (engager une action qui l'accepte, avec un
 * livrable vérifiable) exigent un jeton humain et une validation explicite.
 * Elles viendront dans une version séparée, avec ce garde-fou.
 *
 * Variables d'environnement :
 *   WIKIACTION_API   base de l'API (défaut : API publique de production)
 *   WIKIACTION_TIMEOUT_MS  délai d'un appel HTTP (défaut 20000)
 *
 * Usage : node wikiaction-mcp.js   (le client MCP lance ce processus lui-même)
 */

const https = require("https");
const http = require("http");

const API = (process.env.WIKIACTION_API || "https://wikiaction-backend-production.up.railway.app").replace(/\/+$/, "");
const TIMEOUT = Number(process.env.WIKIACTION_TIMEOUT_MS || 20000);
const PROTOCOLE = "2024-11-05";
const VERSION = "0.1.0";

// ── HTTP minimal ────────────────────────────────────────────────────────────
function getJSON(chemin) {
    const url = new URL(API + chemin);
    const lib = url.protocol === "http:" ? http : https;
    return new Promise((resolve, reject) => {
        const req = lib.get(url, { headers: { "Accept": "application/json", "User-Agent": "wikiaction-mcp/" + VERSION } }, (res) => {
            let corps = "";
            res.setEncoding("utf8");
            res.on("data", (c) => { corps += c; });
            res.on("end", () => {
                if (res.statusCode < 200 || res.statusCode >= 300) {
                    return reject(new Error("HTTP " + res.statusCode + " sur " + chemin));
                }
                try { resolve(JSON.parse(corps)); }
                catch (e) { reject(new Error("Réponse illisible sur " + chemin + " : " + e.message)); }
            });
        });
        req.setTimeout(TIMEOUT, () => { req.destroy(new Error("Délai dépassé (" + TIMEOUT + " ms) sur " + chemin)); });
        req.on("error", reject);
    });
}

// ── Mise en forme : on ne renvoie pas 1,5 Mo à un agent ─────────────────────
const couper = (s, n) => (typeof s === "string" && s.length > n ? s.slice(0, n - 1) + "…" : s || "");

function projetResume(p) {
    const signers = Number(p.signers || 0);
    const needed = Number(p.needed || 0);
    return {
        id: p.id,
        titre: p.title,
        resume: couper(p.description, 220),
        portee: p.scope || null,
        lieu: p.location || null,
        etiquettes: p.labels || [],
        engage: signers,
        seuil: needed,
        avancement: needed > 0 ? Math.min(100, Math.round((signers / needed) * 100)) : 0,
        lance: p.isLaunched === true,
    };
}

function actionResume(a) {
    return {
        id: a.id,
        idProjet: a.projectId,
        projet: (a.Project && a.Project.title) || null,
        portee: (a.Project && a.Project.scope) || null,
        titre: a.title,
        attendu: couper(a.contains, 220),
        besoin: Number(a.peopleNeeded || 0),
        engages: Number(a.signerCount || 0),
        type: a.actionType || null,
        lieu: a.actionLocation || null,
        politiqueAgents: a.agentPolicy || "humains_seulement",
        unites: a.engagementUnit || null,
        competences: a.skills || [],
        remuneree: a.isPaid === true,
        avantLeSeuil: a.actB4Threshold === "1",
    };
}

// ── Outils ─────────────────────────────────────────────────────────────────
const OUTILS = [
    {
        name: "wikiaction_lister_projets",
        description:
            "Liste les projets publiés de Wikiaction (121 projets) avec leur seuil, le nombre d'engagements déjà pris " +
            "et leur avancement. Utile pour répondre à « qu'est-ce qui existe près de chez moi ? » ou pour choisir " +
            "un projet auquel proposer de participer.",
        inputSchema: {
            type: "object",
            properties: {
                recherche: { type: "string", description: "Texte à chercher dans le titre ou la description" },
                portee: { type: "string", enum: ["local", "regional", "national", "international", "mondiale"], description: "Filtrer par portée géographique" },
                lance: { type: "boolean", description: "true = seulement les projets lancés ; false = seulement les projets en mobilisation" },
                limite: { type: "integer", minimum: 1, maximum: 100, description: "Nombre de projets à renvoyer (défaut 20)" },
            },
        },
    },
    {
        name: "wikiaction_chercher_actions",
        description:
            "Cherche dans les ~740 actions du catalogue : intitulé, ce qui est attendu, compétence demandée, " +
            "nombre de personnes encore nécessaires, et la politique d'agents de chaque action " +
            "(humains_seulement, agents_acceptes, agents_seulement). C'est l'outil à utiliser quand une personne " +
            "cherche un engagement précis (« traduire un chapitre », « installer des bacs de compost »).",
        inputSchema: {
            type: "object",
            properties: {
                recherche: { type: "string", description: "Texte à chercher dans le titre ou la description de l'action" },
                competence: { type: "string", description: "Compétence exigée, ex. jardinage, informatique, traduction, enseignement, sante" },
                type: { type: "string", enum: ["one-time", "repeated", "ongoing"], description: "Ponctuelle, répétée ou permanente" },
                portee: { type: "string", description: "Portée du projet parent (local, regional, national, international, mondiale)" },
                limite: { type: "integer", minimum: 1, maximum: 100, description: "Nombre d'actions à renvoyer (défaut 20)" },
            },
        },
    },
    {
        name: "wikiaction_lire_projet",
        description:
            "Détail complet d'un projet : description, portée, étiquettes, liste de ses actions avec seuils et " +
            "politiques d'agents, et l'avancement action par action. À utiliser avant de recommander un projet précis.",
        inputSchema: {
            type: "object",
            properties: { idProjet: { type: "string", description: "Identifiant du projet (UUID), tel que renvoyé par wikiaction_lister_projets" } },
            required: ["idProjet"],
        },
    },
    {
        name: "wikiaction_avancement_projet",
        description:
            "Avancement chiffré d'un projet : seuil total, engagements retenus et pourcentage. Un projet ne se lance " +
            "que si chaque action qui conditionne le démarrage a atteint son propre seuil — le pourcentage global ne " +
            "suffit donc pas à conclure.",
        inputSchema: {
            type: "object",
            properties: { idProjet: { type: "string", description: "Identifiant du projet (UUID)" } },
            required: ["idProjet"],
        },
    },
];

// ── Exécution ──────────────────────────────────────────────────────────────
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function executer(nom, args) {
    const a = args || {};
    if ((nom === "wikiaction_lire_projet" || nom === "wikiaction_avancement_projet") && a.idProjet && !UUID.test(String(a.idProjet))) {
        throw new Error("idProjet doit être un UUID (ex. 489b60a0-df68-4b81-8766-33f302255c1c), reçu : " + String(a.idProjet).slice(0, 40));
    }
    const limite = Math.max(1, Math.min(100, Number(a.limite) || 20));

    if (nom === "wikiaction_lister_projets") {
        const d = await getJSON("/project/listData");
        let projets = (d.projects || d || []).map(projetResume);
        if (a.recherche) {
            const q = String(a.recherche).toLowerCase();
            projets = projets.filter((p) => (p.titre + " " + p.resume).toLowerCase().includes(q));
        }
        if (a.portee) projets = projets.filter((p) => p.portee === a.portee);
        if (typeof a.lance === "boolean") projets = projets.filter((p) => p.lance === a.lance);
        return { total_avant_limite: projets.length, renvoyes: Math.min(limite, projets.length), projets: projets.slice(0, limite) };
    }

    if (nom === "wikiaction_chercher_actions") {
        const d = await getJSON("/project/actions/search");
        let actions = (d.actions || d || []).map(actionResume);
        if (a.recherche) {
            const q = String(a.recherche).toLowerCase();
            actions = actions.filter((x) => (x.titre + " " + x.attendu).toLowerCase().includes(q));
        }
        if (a.competence) actions = actions.filter((x) => x.competences.map((s) => String(s).toLowerCase()).includes(String(a.competence).toLowerCase()));
        if (a.type) actions = actions.filter((x) => x.type === a.type);
        if (a.portee) actions = actions.filter((x) => x.portee === a.portee);
        return { total_avant_limite: actions.length, renvoyes: Math.min(limite, actions.length), actions: actions.slice(0, limite) };
    }

    if (nom === "wikiaction_lire_projet") {
        if (!a.idProjet) throw new Error("idProjet est requis");
        const d = await getJSON("/project/readOneProjectById/" + encodeURIComponent(a.idProjet));
        const p = d.project || d;
        const actions = (p.Actions || p.actions || []).map((x) => ({
            id: x.id,
            titre: x.title,
            attendu: couper(x.contains, 240),
            besoin: Number(x.peopleNeeded || 0),
            politiqueAgents: x.agentPolicy || "humains_seulement",
            avantLeSeuil: x.actB4Threshold === "1",
            unites: x.engagementUnit || null,
            competences: x.skills || [],
        }));
        const ap = d.actionsProgress || null;
        return {
            id: p.id,
            titre: p.title,
            description: p.description,
            portee: p.scope || null,
            lieu: p.location || null,
            etiquettes: p.labels || [],
            lance: p.isLaunched === true,
            seuil: p.needed !== undefined ? Number(p.needed) : actions.reduce((s, x) => s + x.besoin, 0),
            actions,
            avancement: ap ? { actionsAtteintes: ap.actionsMet, actionsRequises: ap.actionsTotal, toutAtteint: ap.allMet } : null,
        };
    }

    if (nom === "wikiaction_avancement_projet") {
        if (!a.idProjet) throw new Error("idProjet est requis");
        const d = await getJSON("/project/threshold/" + encodeURIComponent(a.idProjet));
        return { idProjet: a.idProjet, seuil: d.threshold, engages: d.engaged, pourcentage: d.percentage };
    }

    throw new Error("Outil inconnu : " + nom);
}

// ── Boucle JSON-RPC sur stdio ──────────────────────────────────────────────
function repondre(id, resultat) {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result: resultat }) + "\n");
}
function erreur(id, code, message) {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\n");
}

async function traiter(msg) {
    const { id, method, params } = msg;
    if (method === "initialize") {
        return repondre(id, {
            protocolVersion: PROTOCOLE,
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: "wikiaction", version: VERSION },
            instructions:
                "Wikiaction est un catalogue d'actions collectives à seuil : une action ne se réalise que si assez de " +
                "personnes s'engagent. Tu peux lire librement. Tu ne peux pas écrire : les engagements sont des " +
                "décisions humaines. Quand tu recommandes un projet, cite son identifiant et son avancement réel.",
        });
    }
    if (method === "notifications/initialized" || method === "notifications/cancelled") return; // pas de réponse
    if (method === "ping") return repondre(id, {});
    if (method === "tools/list") return repondre(id, { tools: OUTILS });
    if (method === "tools/call") {
        const nom = params && params.name;
        try {
            const contenu = await executer(nom, (params && params.arguments) || {});
            return repondre(id, { content: [{ type: "text", text: JSON.stringify(contenu, null, 2) }] });
        } catch (e) {
            return repondre(id, { content: [{ type: "text", text: "Erreur : " + e.message }], isError: true });
        }
    }
    return erreur(id, -32601, "Méthode inconnue : " + method);
}

let tampon = "";
let enCours = 0;          // requêtes en vol : ne pas quitter avant d'y avoir répondu
let entreesFermees = false;
process.stdin.setEncoding("utf8");
process.stdin.on("data", (bloc) => {
    tampon += bloc;
    let i;
    while ((i = tampon.indexOf("\n")) >= 0) {
        const ligne = tampon.slice(0, i).trim();
        tampon = tampon.slice(i + 1);
        if (!ligne) continue;
        let msg;
        try { msg = JSON.parse(ligne); }
        catch (e) { erreur(null, -32700, "JSON invalide"); continue; }
        enCours++;
        Promise.resolve(traiter(msg))
            .catch((e) => erreur(msg.id ?? null, -32603, e.message))
            .finally(() => { enCours--; if (entreesFermees && enCours === 0) process.exit(0); });
    }
});
process.stdin.on("end", () => {
    entreesFermees = true;
    if (enCours === 0) process.exit(0);
    // sinon : la dernière réponse part, puis finally() termine le processus.
});

module.exports = { executer, OUTILS };

"use strict";
/*
 * Verification de la file d'attente des courriels groupes — SANS base et SANS
 * reseau (les modeles Sequelize et le fournisseur sont remplaces par des espions).
 *
 *   node tests/file-courriel.test.cjs
 *
 * Ce que le test garde (demande d'Andre) :
 *   - un echec du fournisseur NE marque PLUS la ligne « envoyee » ;
 *   - la ligne reste en file et sera reessayee (jusqu'a 3 tentatives) ;
 *   - l'erreur est conservee (cause visible) ;
 *   - un succes marque bien « envoyee » ;
 *   - le plafond quotidien continue d'arreter l'envoi avant epuisement.
 */

const path = require("path");
const CHEMIN_MODELES = path.resolve(__dirname, "../models/index.js");
const CHEMIN_TRANSPORT = path.resolve(__dirname, "../helpers/emailTransport.js");
const CHEMIN_SERVICE = path.resolve(__dirname, "../helpers/emailService.js");
const CHEMIN_FILE = path.resolve(__dirname, "../helpers/emailQueue.js");

let echecs = 0;
let verifications = 0;
function verifie(condition, libelle, detail) {
    verifications++;
    if (condition) console.log("  OK   " + libelle);
    else {
        echecs++;
        console.log("  ECHEC " + libelle + (detail ? "  → " + detail : ""));
    }
}

/** Faux modele EmailQueue : juste assez pour exercer helpers/emailQueue.js. */
function fauxModeles(lignes, dejaEnvoyesAujourdhui) {
    const appels = [];
    return {
        appels,
        EmailQueue: {
            async count({ where }) {
                if (where && where.sentAt) return dejaEnvoyesAujourdhui;
                return lignes.filter((l) => l.status === "pending" || l.status === "sending").length;
            },
            async findAll() {
                return lignes.filter((l) => l.status === "pending");
            },
            async update(valeurs, { where }) {
                appels.push({ valeurs, where });
                if (where && where.id && where.id[Object.getOwnPropertySymbols(where.id)[0]]) {
                    const ids = where.id[Object.getOwnPropertySymbols(where.id)[0]];
                    for (const l of lignes) if (ids.includes(l.id) && l.status === "pending") l.status = "sending";
                    return [ids.length];
                }
                return [0];
            },
        },
    };
}

function lignesDeTest(n) {
    const lignes = [];
    for (let i = 0; i < n; i++) {
        lignes.push({
            id: i + 1,
            toEmail: `membre${i}@exemple.org`,
            kind: "threshold",
            attempts: 0,
            status: "pending",
            lastError: null,
            payload: {
                username: "membre" + i,
                actionName: "Planter des arbres",
                start: "2026-09-01",
                thresholdReached: 95,
                peopleNeeded: 100,
                current: 95,
                language: "fr",
                projectId: 42,
            },
            async update(valeurs) {
                Object.assign(this, valeurs);
                return this;
            },
        });
    }
    return lignes;
}

function chargerFile(lignes, dejaEnvoyes, envoi) {
    delete require.cache[require.resolve(CHEMIN_TRANSPORT)];
    delete require.cache[require.resolve(CHEMIN_SERVICE)];
    delete require.cache[require.resolve(CHEMIN_FILE)];
    delete require.cache[require.resolve(CHEMIN_MODELES)];

    const faux = fauxModeles(lignes, dejaEnvoyes);
    require.cache[require.resolve(CHEMIN_MODELES)] = {
        id: CHEMIN_MODELES,
        filename: CHEMIN_MODELES,
        loaded: true,
        exports: faux,
    };
    const transport = require(CHEMIN_TRANSPORT);
    transport._overridePourTest(envoi);
    const file = require(CHEMIN_FILE);
    return { file, faux, transport };
}

async function main() {
    // ═══════════════════════════════════════════════════════════════════════
    console.log("\n1. Echec du fournisseur : la ligne ne doit PAS etre marquee « envoyee »");
    {
        const lignes = lignesDeTest(2);
        const { file } = chargerFile(lignes, 0, async () => {
            const e = new Error("401 unrecognised IP address");
            e.response = { body: { message: "IP non autorisee" } };
            throw e;
        });
        const r = await file.flush({ batch: 25, spacingMs: 0 });
        verifie(r.sent === 0, "aucun envoi compte comme reussi", "sent=" + r.sent);
        verifie(r.failed === 2, "les 2 echecs sont comptes", "failed=" + r.failed);
        verifie(lignes.every((l) => l.status === "pending"),
            "les lignes restent en file (reessai possible)", lignes.map((l) => l.status).join(","));
        verifie(lignes.every((l) => l.attempts === 1), "la tentative est comptee", lignes.map((l) => l.attempts).join(","));
        verifie(lignes.every((l) => /401/.test(String(l.lastError))),
            "la cause de l'echec est conservee", String(lignes[0].lastError));
        verifie(lignes.every((l) => !l.sentAt), "aucune date d'envoi posee sur un echec");
    }

    // ═══════════════════════════════════════════════════════════════════════
    console.log("\n2. Apres 3 tentatives : la ligne est declaree « failed », plus reessayee");
    {
        const lignes = lignesDeTest(1);
        lignes[0].attempts = 2; // deux echecs deja enregistres
        const { file } = chargerFile(lignes, 0, async () => { throw new Error("401"); });
        await file.flush({ batch: 25, spacingMs: 0 });
        verifie(lignes[0].status === "failed", "3e echec → statut failed", lignes[0].status);
        verifie(lignes[0].attempts === 3, "tentatives = 3", String(lignes[0].attempts));
    }

    // ═══════════════════════════════════════════════════════════════════════
    console.log("\n3. Succes : la ligne est marquee « envoyee » et datee");
    {
        const lignes = lignesDeTest(3);
        const envoyes = [];
        const { file } = chargerFile(lignes, 0, async (m) => { envoyes.push(m); return { ok: true, id: "x" }; });
        const r = await file.flush({ batch: 25, spacingMs: 0 });
        verifie(r.sent === 3, "3 envois reussis", "sent=" + r.sent);
        verifie(lignes.every((l) => l.status === "sent" && l.sentAt instanceof Date),
            "les 3 lignes sont « envoyees » et datees");
        verifie(envoyes.every((m) => m.flow === "bulk"),
            "les paliers partent bien dans le flux groupe", envoyes.map((m) => m.flow).join(","));
        verifie(envoyes.every((m) => m.html.includes("/projets/42")),
            "chaque courriel porte le lien du VRAI projet (42)");
    }

    // ═══════════════════════════════════════════════════════════════════════
    console.log("\n4. Plafond quotidien : l'envoi s'arrete avant epuisement");
    {
        const lignes = lignesDeTest(5);
        const { file } = chargerFile(lignes, 250, async () => ({ ok: true, id: "x" }));
        const r = await file.flush({ cap: 250, batch: 25, spacingMs: 0 });
        verifie(r.sent === 0, "plafond atteint → aucun envoi", "sent=" + r.sent);
        verifie(/plafond/.test(String(r.reason)), "la raison est explicite", String(r.reason));
        verifie(lignes.every((l) => l.status === "pending"), "les lignes restent en file pour le lendemain");
    }

    console.log(`\n${verifications - echecs}/${verifications} verifications OK`);
    if (echecs) {
        console.log("ECHECS : " + echecs);
        process.exit(1);
    }
    console.log("TOUT VERT");
}

main().catch((e) => {
    console.error("Le test lui-meme a echoue :", e);
    process.exit(1);
});

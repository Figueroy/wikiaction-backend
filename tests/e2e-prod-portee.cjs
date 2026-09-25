"use strict";
/*
 * TEST MANUEL, EN PRODUCTION — a lancer AVANT de pousser un changement d'endpoint.
 *
 * ⛔ Le backend n'a PAS de preproduction : tout push part directement en production.
 *   Un changement d'endpoint se teste donc ici, sur des comptes et des donnees de
 *   TEST crees puis SUPPRIMES par le script (rien de reel n'est touche).
 *
 *   cd /workspace/wikiaction-backend
 *   export PATH="/home/hermeswebui/.nvm/versions/node/v20.20.2/bin:$PATH"
 *   PGUSER_AUDIT=... PGPASS_AUDIT=... PGDATA_AUDIT=railway node tests/e2e-prod-portee.cjs
 *
 * Ce qu'il couvre (ReferenceError hors portee, 25 sept 2026) :
 *   1. POST /project/updateProject avec une NOUVELLE action -> 500 avant, 200 apres ;
 *   2. GET /message/conversations -> 500 avant, 200 apres.
 * Il n'est PAS branche dans `npm test` (il ecrit dans la base de production).
 */
const bcrypt = require("/workspace/wikiaction-backend/node_modules/bcrypt");
const { Client } = require("/workspace/wikiaction-backend/node_modules/pg");
const crypto = require("crypto");

const B = "https://wikiaction-backend-production.up.railway.app";
const T = Date.now();
const MDP = `Recette-${T}-Aa1!`;
const cfg = { host: "altaria.proxy.rlwy.net", port: 56894, user: process.env.PGUSER_AUDIT,
    password: process.env.PGPASS_AUDIT, database: process.env.PGDATA_AUDIT,
    ssl: { rejectUnauthorized: false }, statement_timeout: 60000 };

let echecs = 0, n = 0;
function verifie(cond, libelle, detail) {
    n++;
    if (cond) console.log("  OK   " + libelle);
    else { echecs++; console.log("  ECHEC " + libelle + (detail ? "  -> " + detail : "")); }
}
const appel = async (chemin, options = {}) => {
    const r = await fetch(B + chemin, options);
    let corps = null;
    try { corps = await r.json(); } catch (e) { corps = {}; }
    return { statut: r.status, corps };
};

async function main() {
    const c = new Client(cfg);
    await c.connect();
    let idA = null, idB = null, idProjet = null;
    try {
        // ── 1. Comptes et projet de test
        console.log("1. Comptes et projet de TEST (aucune donnee reelle touchee)");
        const hash = await bcrypt.hash(MDP, 10);
        const creer = async (suffixe) => {
            const email = `recette-portee-${suffixe}-${T}@exemple.org`;
            const r = await c.query(
                `INSERT INTO "Users" (username, email, password, language, "emailVerified", "isBot", "credibilityScore")
                 VALUES ($1, $2, $3, 'fr', true, false, 1.0) RETURNING id`,
                [`RecettePortee${suffixe}${T}`, email, hash]);
            return { id: r.rows[0].id, email };
        };
        const a = await creer("a"), b = await creer("b");
        idA = a.id; idB = b.id;
        idProjet = crypto.randomUUID();
        await c.query(
            `INSERT INTO "Projects" (id, title, email, description, solution, mobilization, "userId", "isPublished", scope)
             VALUES ($1, $2, $3, 'Description de recette.', 'Solution de recette.', 'Mobilisation de recette.', $4, false, 'local')`,
            [idProjet, `Recette portee ${T}`, a.email, a.id]);
        verifie(Number.isInteger(idA) && Number.isInteger(idB) && !!idProjet, "comptes + projet crees", `A=${idA} B=${idB}`);

        // ── 2. Connexion
        console.log("\n2. Connexion par l'API");
        const co = async (u) => {
            const r = await appel("/user/log-in", { method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email: u.email, password: MDP }) });
            return r.corps.token || (r.corps.user && r.corps.user.token);
        };
        const jetonA = await co(a), jetonB = await co(b);
        verifie(!!jetonA && !!jetonB, "jetons recus pour A et B");
        if (!jetonA || !jetonB) throw new Error("jetons manquants");
        const hA = { "Content-Type": "application/json", Authorization: "Bearer " + jetonA };
        const hB = { "Content-Type": "application/json", Authorization: "Bearer " + jetonB };

        // ── 3. Modification de projet AVEC une nouvelle action (bug actionRecords)
        console.log("\n3. POST /project/updateProject avec une NOUVELLE action (sans id)");
        const maj = await appel(`/project/updateProject/${idProjet}`, { method: "POST", headers: hA,
            body: JSON.stringify({
                title: `Recette portee ${T} (modifie)`,
                description: "Description apres modification.",
                solution: "Solution apres modification.",
                mobilization: "Mobilisation apres modification.",
                actions: [{ title: "Tester le parcours de modification", contains: "Recette.", peopleNeeded: 3 }],
            }) });
        verifie(maj.statut === 200, "modification acceptee (200)", maj.statut + " " + JSON.stringify(maj.corps).slice(0, 160));
        const act = await c.query(`SELECT COUNT(*)::int AS n FROM "Actions" WHERE "projectId" = $1`, [idProjet]);
        verifie(act.rows[0].n === 1, "la nouvelle action est bien en base", "actions=" + act.rows[0].n);
        const titre = await c.query(`SELECT title FROM "Projects" WHERE id = $1`, [idProjet]);
        verifie(String(titre.rows[0].title).includes("modifie"), "le titre a bien ete mis a jour", titre.rows[0].title);

        // ── 4. Messagerie (bug credibilityMap)
        console.log("\n4. GET /message/conversations (bug credibilityMap)");
        const envoi = await appel("/message/send", { method: "POST", headers: hB,
            body: JSON.stringify({ recipientId: idA, content: "Message de recette." }) });
        // L'API renvoie 201 (creation) : attendre 200 exactement faisait echouer le test, pas le produit.
        verifie(envoi.statut === 200 || envoi.statut === 201, "message envoye (200/201)", envoi.statut + " " + JSON.stringify(envoi.corps).slice(0, 120));
        const conv = await appel("/message/conversations", { headers: hA });
        verifie(conv.statut === 200, "liste des conversations (200)", conv.statut + " " + JSON.stringify(conv.corps).slice(0, 160));
        const liste = conv.corps.conversations || [];
        verifie(liste.length === 1, "la conversation apparait", "n=" + liste.length);
        verifie(liste[0] && liste[0].partnerId === idB && "credibilityScore" in liste[0],
            "la conversation porte le partenaire et sa cote", JSON.stringify(liste[0] || null).slice(0, 140));

        // ── 5. Nettoyage
        console.log("\n5. Nettoyage");
        await c.query(`DELETE FROM "Messages" WHERE "senderId" = ANY($1::int[]) OR "recipientId" = ANY($1::int[])`, [[idA, idB]]);
        await c.query(`DELETE FROM "Actions" WHERE "projectId" = $1`, [idProjet]);
        await c.query(`DELETE FROM "Projects" WHERE id = $1`, [idProjet]);
        await c.query(`DELETE FROM "Users" WHERE id = ANY($1::int[])`, [[idA, idB]]);
        const reste = await c.query(
            `SELECT (SELECT COUNT(*) FROM "Users" WHERE id = ANY($1::int[]))::int AS comptes,
                    (SELECT COUNT(*) FROM "Projects" WHERE id = $2)::int AS projets,
                    (SELECT COUNT(*) FROM "Messages" WHERE "senderId" = ANY($1::int[]) OR "recipientId" = ANY($1::int[]))::int AS messages`,
            [[idA, idB], idProjet]);
        verifie(reste.rows[0].comptes === 0 && reste.rows[0].projets === 0 && reste.rows[0].messages === 0,
            "comptes, projet et messages de test supprimes", JSON.stringify(reste.rows[0]));

        console.log(`\n${n - echecs}/${n} controles OK` + (echecs ? ` — ${echecs} ECHEC(S)` : ""));
        process.exit(echecs ? 1 : 0);
    } catch (e) {
        console.error("\nINTERROMPU:", e.message);
        try {
            if (idProjet) { await c.query(`DELETE FROM "Actions" WHERE "projectId" = $1`, [idProjet]); await c.query(`DELETE FROM "Projects" WHERE id = $1`, [idProjet]); }
            if (idA) { await c.query(`DELETE FROM "Messages" WHERE "senderId" = ANY($1::int[]) OR "recipientId" = ANY($1::int[])`, [[idA, idB].filter(Boolean)]); await c.query(`DELETE FROM "Users" WHERE id = ANY($1::int[])`, [[idA, idB].filter(Boolean)]); }
            console.error("(nettoyage d'urgence effectue)");
        } catch (e2) { console.error("nettoyage impossible:", e2.message); }
        process.exit(1);
    }
}
main();

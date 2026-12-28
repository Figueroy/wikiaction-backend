"use strict";
// ═══════════════════════════════════════════════════════════════════════════
// Création du schéma pour une installation NEUVE.
//
// Pourquoi ce script existe, et pourquoi il n'utilise pas `sequelize-cli` :
// le dossier `migrations/` est très en retard sur les modèles. Constat du
// 28 décembre 2026 sur une base vide :
//   1. `20250224103747-create-action` référençait la table `Projects`, créée par
//      une migration POSTÉRIEURE → « relation "Projects" does not exist » ;
//   2. la migration `Settings` recréait des tables déjà créées au démarrage par
//      `helpers/vitrine.js` → « relation "SettingsLog_cle_at" already exists » ;
//   3. même une fois ces deux points réglés, les tables créées ne contiennent pas
//      les colonnes des modèles (`isBot`, `operateurEmail`, …). Autrement dit, les
//      migrations ne décrivent PAS le schéma actuel, et les rejouer ne donne pas
//      une base utilisable.
//
// La base de production, elle, a été construite depuis les modèles. Ce script
// suit la même voie — c'est la seule qui produise un schéma fonctionnel — puis il
// inscrit les migrations comme déjà appliquées, pour qu'un futur `db:migrate` ne
// tente pas de refaire ce qui existe.
//
//   node tools/init-db.js
//
// Ce script NE SUPPRIME RIEN : `sync()` sans `force` ne crée que ce qui manque.
// Il refuse de tourner si NODE_ENV=production sans --force explicite.
// ═══════════════════════════════════════════════════════════════════════════
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const models = require("../models");

const FORCE = process.argv.includes("--force");

async function main() {
    if (process.env.NODE_ENV === "production" && !FORCE) {
        console.error(
            "NODE_ENV=production : ce script est destiné à une installation neuve.\n" +
            "Relancez avec --force si vous savez ce que vous faites (aucune donnée n'est supprimée)."
        );
        process.exit(1);
    }

    console.log("Création du schéma depuis les modèles (sync, sans suppression)…");
    await models.sequelize.sync();
    console.log("Schéma en place.");

    // Tables techniques de l'interrupteur « vitrine publique » : elles ne sont pas
    // dans les modèles Sequelize, elles vivent dans helpers/vitrine.js.
    try {
        const vitrine = require("../helpers/vitrine");
        if (typeof vitrine.assurerTables === "function") {
            await vitrine.assurerTables();
            console.log("Tables de l'interrupteur vitrine en place.");
        }
    } catch (e) {
        console.warn("Vitrine non initialisée :", e.message);
    }

    // Marquer les migrations comme appliquées : SequelizeMeta est la table que lit
    // sequelize-cli. Sans cette étape, un `db:migrate` ultérieur rejouerait des
    // migrations pensées pour une base vide.
    const dossier = path.join(__dirname, "..", "migrations");
    const noms = fs.readdirSync(dossier).filter((f) => f.endsWith(".js")).sort();
    await models.sequelize.query(
        `CREATE TABLE IF NOT EXISTS "SequelizeMeta" (name VARCHAR(255) NOT NULL PRIMARY KEY)`
    );
    const [dejaLues] = await models.sequelize.query(`SELECT name FROM "SequelizeMeta"`);
    const deja = new Set(dejaLues.map((l) => l.name));
    let ajoutees = 0;
    for (const nom of noms) {
        if (deja.has(nom)) continue;
        await models.sequelize.query(`INSERT INTO "SequelizeMeta" (name) VALUES (:nom)`, {
            replacements: { nom },
        });
        ajoutees++;
    }
    console.log(
        `Migrations marquées comme appliquées : ${ajoutees} ajoutée(s), ${noms.length - ajoutees} déjà présente(s).`
    );
    console.log(
        "Terminé. Pour un catalogue de démonstration : `node seeds/demo.js` " +
        "(ou `docker compose --profile demo run --rm demo`)."
    );
    process.exit(0);
}

main().catch((e) => {
    console.error("Échec de la création du schéma :", e.message);
    process.exit(1);
});

"use strict";

// Interrupteur « vitrine publique » : état du site (une ligne par réglage) et
// journal des bascules.
//
// ⛔ Idempotente, et ce n'est pas un luxe : `helpers/vitrine.js` crée ces deux
// tables au DÉMARRAGE du backend (`CREATE TABLE IF NOT EXISTS`), donc selon l'ordre
// dans lequel on lance les conteneurs, la table existe déjà quand cette migration
// s'exécute. La version précédente échouait alors sur
// « relation "SettingsLog_cle_at" already exists » et bloquait toute installation
// neuve. Chaque étape vérifie donc ce qui est déjà là.
//
// Reference pour les autres environnements : en production la table est creee
// au demarrage par helpers/vitrine.js (assurerTables), parce qu'aucune
// migration n'est jouee automatiquement sur ce service.

async function existe(qi, requete) {
    const [lignes] = await qi.sequelize.query(requete);
    return lignes.length > 0 && Object.values(lignes[0])[0] !== null;
}

module.exports = {
    async up(queryInterface, Sequelize) {
        if (!(await existe(queryInterface, `SELECT to_regclass('"Settings"') AS t`))) {
            await queryInterface.createTable("Settings", {
                cle: {
                    type: Sequelize.STRING(64),
                    primaryKey: true,
                    allowNull: false,
                },
                valeur: { type: Sequelize.TEXT, allowNull: false },
                maj_le: {
                    type: Sequelize.DATE,
                    allowNull: false,
                    defaultValue: Sequelize.fn("now"),
                },
                maj_par: { type: Sequelize.STRING(255), allowNull: true },
            });
        } else {
            console.log('Settings : table déjà présente (créée au démarrage), on ne la recrée pas.');
        }

        if (!(await existe(queryInterface, `SELECT to_regclass('"SettingsLog"') AS t`))) {
            await queryInterface.createTable("SettingsLog", {
                id: {
                    allowNull: false,
                    autoIncrement: true,
                    primaryKey: true,
                    type: Sequelize.INTEGER,
                },
                cle: { type: Sequelize.STRING(64), allowNull: false },
                valeur: { type: Sequelize.TEXT, allowNull: false },
                par: { type: Sequelize.STRING(255), allowNull: true },
                ip: { type: Sequelize.STRING(64), allowNull: true },
                at: {
                    type: Sequelize.DATE,
                    allowNull: false,
                    defaultValue: Sequelize.fn("now"),
                },
            });
        } else {
            console.log('SettingsLog : table déjà présente, on ne la recrée pas.');
        }

        if (!(await existe(queryInterface,
            `SELECT 1 AS t FROM pg_indexes WHERE tablename = 'SettingsLog' AND indexname = 'SettingsLog_cle_at'`))) {
            await queryInterface.addIndex("SettingsLog", ["cle", "at"], {
                name: "SettingsLog_cle_at",
            });
        } else {
            console.log('SettingsLog_cle_at : index déjà présent.');
        }

        // ON CONFLICT plutôt qu'un INSERT nu : la ligne existe déjà dès que le
        // backend a démarré une fois.
        await queryInterface.sequelize.query(
            `INSERT INTO "Settings" (cle, valeur, maj_le, maj_par)
             VALUES ('vitrine_publique', 'true', now(), NULL)
             ON CONFLICT (cle) DO NOTHING`
        );
    },

    async down(queryInterface) {
        await queryInterface.dropTable("SettingsLog");
        await queryInterface.dropTable("Settings");
    },
};

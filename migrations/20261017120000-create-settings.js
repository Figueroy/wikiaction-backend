"use strict";

// Interrupteur « vitrine publique » : etat du site (une ligne par reglage) et
// journal des bascules.
//
// Reference pour les autres environnements : en production la table est creee
// au demarrage par helpers/vitrine.js (assurerTables), parce qu'aucune
// migration n'est jouee automatiquement sur ce service.

module.exports = {
    async up(queryInterface, Sequelize) {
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
        await queryInterface.addIndex("SettingsLog", ["cle", "at"], {
            name: "SettingsLog_cle_at",
        });

        await queryInterface.bulkInsert("Settings", [
            { cle: "vitrine_publique", valeur: "true", maj_le: new Date(), maj_par: null },
        ]);
    },

    async down(queryInterface) {
        await queryInterface.dropTable("SettingsLog");
        await queryInterface.dropTable("Settings");
    },
};

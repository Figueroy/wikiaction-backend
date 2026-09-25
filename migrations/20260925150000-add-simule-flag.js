"use strict";

// Marqueur « compte simule » (jeu de donnees).
//
// Decision d'Andre (25 sept 2026) : les engagements des comptes generes
// (@wikiaction.org) ne doivent PLUS compter dans les compteurs publics, mais ils
// restent EN BASE (aucune suppression) et redeviennent visibles en mode demo
// (preproduction, ou page de pilotage avec la cle d'administration).
//
// La colonne est explicite plutot que deduite du domaine : si une adresse change,
// la marque suit le compte.
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn("Users", "simule", {
            type: Sequelize.BOOLEAN,
            allowNull: false,
            defaultValue: false,
        });
        // Marquage des comptes du jeu de donnees (4 606 comptes au 25 sept 2026).
        // Aucune suppression : on marque, on ne retire rien.
        await queryInterface.sequelize.query(
            `UPDATE "Users" SET simule = true WHERE email LIKE '%@wikiaction.org'`
        );
    },

    async down(queryInterface) {
        await queryInterface.removeColumn("Users", "simule");
    },
};

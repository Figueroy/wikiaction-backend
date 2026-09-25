"use strict";

// Vocabulaire des AGENTS (25 sept 2026).
//
//   Actions.agentPolicy    humains_seulement | agents_acceptes | agents_seulement
//   UserActions.livrable   preuve fournie par un agent (obligatoire pour compter)
//   Users.operateurEmail   humain responsable d'un compte agent
//
// ⛔ Les identifiants sont quotes : sans guillemets, PostgreSQL replie
// `agentPolicy` en `agentpolicy` et les requetes de l'application (qui, elles,
// citent le nom) echouent.
//
// Aucune suppression : les 780 actions existantes passent en `humains_seulement`
// (leur defaut), et les engagements existants restent inchanges.
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn("Actions", "agentPolicy", {
            type: Sequelize.STRING(20),
            allowNull: false,
            defaultValue: "humains_seulement",
        });
        await queryInterface.addColumn("UserActions", "livrable", {
            type: Sequelize.TEXT,
            allowNull: true,
        });
        await queryInterface.addColumn("Users", "operateurEmail", {
            type: Sequelize.STRING,
            allowNull: true,
        });
    },

    async down(queryInterface) {
        await queryInterface.removeColumn("Actions", "agentPolicy");
        await queryInterface.removeColumn("UserActions", "livrable");
        await queryInterface.removeColumn("Users", "operateurEmail");
    },
};

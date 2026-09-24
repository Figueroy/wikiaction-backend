"use strict";

// Verification du courriel, changement d'adresse differe, invalidation de session.
//
// - emailVerified : seul champ qui fait foi (les jetons servent a la prouver)
// - emailVerifyToken / emailVerifyExpiresAt : jeton de verification
// - pendingEmail : adresse demandee mais non confirmee (ecrite dans `email`
//   seulement apres confirmation depuis l'ANCIENNE adresse)
// - tokenVersion : incrementee a chaque changement de mot de passe ou de
//   courriel, ce qui invalide les jetons emis avant
//
// ⛔ Les comptes existants sont marques verifies dans `up` : sans ce
// remplissage, tous les engagements deja pris cesseraient de compter.
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn("Users", "emailVerified", {
            type: Sequelize.BOOLEAN,
            allowNull: false,
            defaultValue: false,
        });
        await queryInterface.addColumn("Users", "emailVerifyToken", {
            type: Sequelize.STRING(64),
            allowNull: true,
        });
        await queryInterface.addColumn("Users", "emailVerifyExpiresAt", {
            type: Sequelize.DATE,
            allowNull: true,
        });
        await queryInterface.addColumn("Users", "pendingEmail", {
            type: Sequelize.STRING,
            allowNull: true,
        });
        await queryInterface.addColumn("Users", "tokenVersion", {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 0,
        });
        await queryInterface.sequelize.query(
            'UPDATE "Users" SET "emailVerified" = true WHERE "emailVerified" = false'
        );
    },

    async down(queryInterface) {
        await queryInterface.removeColumn("Users", "emailVerified");
        await queryInterface.removeColumn("Users", "emailVerifyToken");
        await queryInterface.removeColumn("Users", "emailVerifyExpiresAt");
        await queryInterface.removeColumn("Users", "pendingEmail");
        await queryInterface.removeColumn("Users", "tokenVersion");
    },
};

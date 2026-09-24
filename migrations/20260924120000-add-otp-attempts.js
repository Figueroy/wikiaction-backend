"use strict";

// Ajoute un compteur d'essais au code de reinitialisation.
//
// Pourquoi : un code a 6 chiffres se devine par force brute en quelques
// minutes quand rien ne limite les essais. Le delai d'expiration seul ne
// suffit pas ; il faut aussi un nombre maximal de verifications ratees.
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.addColumn("Users", "otpAttempts", {
            type: Sequelize.INTEGER,
            allowNull: false,
            defaultValue: 0,
        });
    },

    async down(queryInterface) {
        await queryInterface.removeColumn("Users", "otpAttempts");
    },
};

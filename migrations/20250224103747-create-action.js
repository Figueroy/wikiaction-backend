"use strict";
/** @type {import('sequelize-cli').Migration} */
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable("Actions", {
            id: {
                type: Sequelize.UUID,
                primaryKey: true,
                allowNull: false,
            },
            projectId: {
                type: Sequelize.UUID,
                allowNull: false,
                // ⛔ La clé étrangère vers Projects n'est PAS posée ici : à cette date,
                // la migration qui crée `Projects` (20250224104514) n'est pas encore
                // passée. La contrainte est ajoutée par
                // `20250224104600-add-action-project-fk.js`, après la création de la
                // table. Sur une base neuve, cette migration échouait avec
                // « relation "Projects" does not exist » : l'installation autonome
                // était donc impossible. Sur une base existante, ce changement est
                // sans effet (la migration est déjà enregistrée comme appliquée).
            },
            title: {
                type: Sequelize.TEXT, // Matches frontend string type
                allowNull: false,
            },
            contains: {
                type: Sequelize.TEXT, // Matches frontend long text
                allowNull: false,
            },
            peopleNeeded: {
                type: Sequelize.INTEGER, // Matches frontend number type
                allowNull: false,
            },
            peopleThreshold: {
                type: Sequelize.STRING, // Matches frontend string (radio)
                allowNull: false,
            },
            actionType: {
                type: Sequelize.STRING, // Matches frontend options
                allowNull: false,
            },
            actionDays: {
                type: Sequelize.ARRAY(Sequelize.INTEGER), // Supports storing array of integers
                allowNull: true, // Can be empty
                // defaultValue: [],
            },
            start: {
                type: Sequelize.DATEONLY, // Matches frontend ISO Date
                allowNull: true,
            },
            end: {
                type: Sequelize.DATEONLY, // Matches frontend ISO Date
                allowNull: true,
            },
            actB4Threshold: {
                type: Sequelize.STRING, // Matches frontend string (radio)
                allowNull: false,
            },
            actionDependance: {
                type: Sequelize.STRING,
                allowNull: false, // Can be NULL
            },
            createdAt: {
                type: Sequelize.DATE,
                allowNull: false,
                defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
            },
            updatedAt: {
                type: Sequelize.DATE,
                allowNull: false,
                defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
            },
        });
    },
    async down(queryInterface, Sequelize) {
        await queryInterface.dropTable("Actions");
    },
};

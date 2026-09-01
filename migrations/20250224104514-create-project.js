// project migration
"use strict";
/** @type {import('sequelize-cli').Migration} */
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable("Projects", {
            id: {
                type: Sequelize.UUID,
                primaryKey: true,
                allowNull: false,
            },
            title: {
                type: Sequelize.STRING, // Matches frontend string type
                allowNull: false,
            },
            email: {
                type: Sequelize.STRING,
                allowNull: false,
            },
            description: {
                type: Sequelize.TEXT, // Matches frontend long text
                allowNull: false,
            },
            solution: {
                type: Sequelize.TEXT, // Matches frontend long text
                allowNull: false,
            },
            mobilization: {
                type: Sequelize.TEXT, // Matches frontend long text
                allowNull: false,
            },
            start: {
                type: Sequelize.DATEONLY, // Matches frontend ISO Date
                allowNull: false,
            },
            end: {
                type: Sequelize.DATEONLY, // Matches frontend ISO Date
                allowNull: false,
            },
            isLaunched: {
                type: Sequelize.BOOLEAN,
                allowNull: false,
                defaultValue: false,
            },
            userId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: {
                    model: "Users", // References the Users table
                    key: "id",
                },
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
        await queryInterface.dropTable("Projects");
    },
};

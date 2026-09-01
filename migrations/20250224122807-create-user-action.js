"use strict";
/** @type {import('sequelize-cli').Migration} */
module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable("UserActions", {
            userId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: {
                    model: "Users", // References the Users table
                    key: "id",
                    onDelete: "CASCADE", // Add cascading delete
                },
            },
            actionId: {
                type: Sequelize.UUID,
                allowNull: false,
                references: {
                    model: "Actions", // References the Actions table
                    key: "id",
                    onDelete: "CASCADE", // Add cascading delete
                },
            },
            createdAt: {
                allowNull: false,
                type: Sequelize.DATE,
                defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
            },
            updatedAt: {
                allowNull: false,
                type: Sequelize.DATE,
                defaultValue: Sequelize.literal("CURRENT_TIMESTAMP"),
            },
        });

        // Add composite primary key (userId, actionId)
        await queryInterface.addConstraint("UserActions", {
            fields: ["userId", "actionId"],
            type: "primary key",
        });
    },
    async down(queryInterface, Sequelize) {
        await queryInterface.dropTable("UserActions");
    },
};

"use strict";

// Table de trace des connexions (deja creee en base ; ce fichier sert de
// reference pour les autres environnements).

module.exports = {
    async up(queryInterface, Sequelize) {
        await queryInterface.createTable("LoginEvents", {
            id: {
                allowNull: false,
                autoIncrement: true,
                primaryKey: true,
                type: Sequelize.INTEGER,
            },
            userId: {
                type: Sequelize.INTEGER,
                allowNull: false,
                references: { model: "Users", key: "id" },
                onDelete: "CASCADE",
            },
            email: { type: Sequelize.STRING(255), allowNull: true },
            methode: {
                type: Sequelize.STRING(32),
                allowNull: false,
                defaultValue: "mot-de-passe",
            },
            ip: { type: Sequelize.STRING(64), allowNull: true },
            agent: { type: Sequelize.TEXT, allowNull: true },
            at: {
                type: Sequelize.DATE,
                allowNull: false,
                defaultValue: Sequelize.fn("now"),
            },
        });
        await queryInterface.addIndex("LoginEvents", ["userId", "at"], {
            name: "LoginEvents_userId_at",
        });
        await queryInterface.addIndex("LoginEvents", ["at"], {
            name: "LoginEvents_at",
        });
    },

    async down(queryInterface) {
        await queryInterface.dropTable("LoginEvents");
    },
};
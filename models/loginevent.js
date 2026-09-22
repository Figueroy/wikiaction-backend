"use strict";

// Trace des connexions (une ligne par connexion reussie ou creation de compte).
// Sert au tableau de bord interne : savoir quand et depuis ou un membre se connecte.

module.exports = (sequelize, DataTypes) => {
    const LoginEvent = sequelize.define(
        "LoginEvent",
        {
            id: {
                type: DataTypes.INTEGER,
                primaryKey: true,
                autoIncrement: true,
                allowNull: false,
            },
            userId: {
                type: DataTypes.INTEGER,
                allowNull: false,
                references: { model: "Users", key: "id" },
            },
            email: { type: DataTypes.STRING, allowNull: true },
            // 'mot-de-passe' | 'creation' (et libre pour la suite)
            methode: {
                type: DataTypes.STRING(32),
                allowNull: false,
                defaultValue: "mot-de-passe",
            },
            ip: { type: DataTypes.STRING(64), allowNull: true },
            agent: { type: DataTypes.TEXT, allowNull: true },
            at: {
                type: DataTypes.DATE,
                allowNull: false,
                defaultValue: DataTypes.NOW,
            },
        },
        {
            tableName: "LoginEvents",
            timestamps: false,
        }
    );

    return LoginEvent;
};
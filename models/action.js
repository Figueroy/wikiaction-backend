// models/action.js
"use strict";
const { Model } = require("sequelize");

module.exports = (sequelize, DataTypes) => {
    class Action extends Model {
        static associate(models) {
            // An Action belongs to one Project
            Action.belongsTo(models.Project, {
                foreignKey: "projectId", // Foreign key in the Action model
                onDelete: "CASCADE", // Cascade delete actions when a project is deleted
            });
            // An Action can have many UserActions
            Action.hasMany(models.UserAction, {
                foreignKey: "actionId", // Foreign key in the UserAction model
                onDelete: "CASCADE", // Cascade delete UserActions when an action is deleted
            });
            // An Action can have many Users (many-to-many)
            Action.belongsToMany(models.User, {
                through: "UserAction", // Join table for the many-to-many relationship
                foreignKey: "actionId", // Foreign key in the join table referencing Action
                onDelete: "CASCADE", // Cascade delete UserActions when an action is deleted
            });
        }
    }

    Action.init(
        {
            id: {
                type: DataTypes.UUID,
                primaryKey: true,
                allowNull: false,
            },
            projectId: {
                type: DataTypes.UUID,
                allowNull: false,
                references: { model: "Projects", key: "id" }, // References the Projects table
            },
            title: { type: DataTypes.TEXT, allowNull: false },
            contains: { type: DataTypes.TEXT, allowNull: false },
            peopleNeeded: { type: DataTypes.INTEGER, allowNull: false },
            peopleThreshold: { type: DataTypes.STRING, allowNull: false },
            actionType: { type: DataTypes.STRING, allowNull: false },
            actionDays: {
                type: DataTypes.ARRAY(DataTypes.INTEGER), // Stores an array of integers
                allowNull: true, // Can be an empty array
                // defaultValue: [],
            },
            start: { type: DataTypes.DATEONLY, allowNull: true },
            end: { type: DataTypes.DATEONLY, allowNull: true },
            actB4Threshold: { type: DataTypes.STRING, allowNull: false },
            actionDependance: { type: DataTypes.STRING, allowNull: false },
            allowExtraSigners: { type: DataTypes.BOOLEAN, defaultValue: false },
            actionLocation: { type: DataTypes.STRING, allowNull: true, defaultValue: 'online' },
            actionAddress: { type: DataTypes.TEXT, allowNull: true },
            tags: { type: DataTypes.ARRAY(DataTypes.TEXT), defaultValue: [] },
            isPaid: { type: DataTypes.BOOLEAN, defaultValue: false },
            payDescription: { type: DataTypes.TEXT, allowNull: true },
            translations: { type: DataTypes.JSONB, defaultValue: {} },
            skills: { type: DataTypes.JSONB, defaultValue: [] },
            engagementUnit: { type: DataTypes.STRING, allowNull: true },
            maxPerPerson: { type: DataTypes.INTEGER, allowNull: true },
            // Qui peut faire cette action : humains_seulement | agents_acceptes |
            // agents_seulement. Voir helpers/agents.js — un agent ne compte que si
            // l'action l'accepte ET que son engagement porte un livrable.
            agentPolicy: {
                type: DataTypes.STRING(20),
                allowNull: false,
                defaultValue: "humains_seulement",
            },
        },
        {
            sequelize,
            modelName: "Action",
        }
    );

    // Before update hook to handle updatedAt
    Action.beforeUpdate((action) => {
        action.updatedAt = new Date();
    });

    return Action;
};

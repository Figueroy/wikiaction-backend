// models/project.js
"use strict";
const { Model } = require("sequelize");


module.exports = (sequelize, DataTypes) => {
    class Project extends Model {
        static associate(models) {
            // A Project belongs to a User (creator)
            Project.belongsTo(models.User, {
                foreignKey: "userId",
                onDelete: "CASCADE",
            });

            // A Project belongs to another User (delegate)
            Project.belongsTo(models.User, {
                as: "DelegatedUser",
                foreignKey: "delegatedTo",
                onDelete: "SET NULL",
            });

            // A Project can have many Actions
            Project.hasMany(models.Action, {
                foreignKey: "projectId",
                onDelete: "CASCADE",
            });

            // Self-referential: parent/sub projects
            Project.belongsTo(models.Project, { as: "ParentProject", foreignKey: "parentProjectId" });
            Project.hasMany(models.Project, { as: "SubProjects", foreignKey: "parentProjectId" });
        }
    }
    Project.init(
        {
            id: {
                type: DataTypes.UUID,
                primaryKey: true,
                allowNull: false,
            },
            title: { type: DataTypes.STRING, allowNull: false },
            email: { type: DataTypes.STRING, allowNull: false },
            description: { type: DataTypes.TEXT },
            solution: { type: DataTypes.TEXT },
            mobilization: { type: DataTypes.TEXT },
            // Bloc « Données et méthode » : tableaux, chiffres et calculs qui
            // appuient le problème ou la solution. Facultatif et sans limite de
            // longueur ; il est replié sur la page du projet.
            dataMethod: { type: DataTypes.TEXT },
            start: { type: DataTypes.DATEONLY, allowNull: true },
            end: { type: DataTypes.DATEONLY, allowNull: true },
            isLaunched: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: false,
            },
            isPublished: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: true,
            },
            userId: {
                // Foreign key for the User who created the project
                type: DataTypes.INTEGER,
                allowNull: false,
                references: { model: "Users", key: "id" }, // References the Users table
            },
            scope: {
                type: DataTypes.STRING,
                allowNull: true,
                defaultValue: 'local',
            },
            collection: {
                type: DataTypes.STRING,
                allowNull: true,
            },
            parentProjectId: {
                type: DataTypes.UUID,
                allowNull: true,
                references: { model: 'Projects', key: 'id' },
            },
            solutionPercent: {
                type: DataTypes.FLOAT,
                allowNull: true,
            },
            labels: {
                type: DataTypes.JSONB,
                allowNull: true,
                defaultValue: [],
            },
            location: {
                type: DataTypes.STRING,
                allowNull: true,
            },
            delegatedTo: {
                type: DataTypes.INTEGER,
                allowNull: true,
                references: { model: "Users", key: "id" },
            },
            delegatedAt: {
                type: DataTypes.DATE,
                allowNull: true,
            },
            translations: {
                type: DataTypes.JSONB,
                defaultValue: {},
            },
            // Mode d'agregation du seuil du projet :
            //  'somme'  = SUM(engages) / SUM(seuils)  — comportement historique
            //  'toutes' = min des ratios des actions qui attendent le seuil, chacun plafonne a 1
            //             (marche a deux cotes : 300 hotes + 0 voyageur = 0 %, pas 100 %)
            //  'k_sur_n' = reserve (k sous-projets lances) — non implemente, retombe sur 'somme'
            thresholdAggregation: {
                type: DataTypes.STRING(20),
                allowNull: false,
                defaultValue: 'somme',
            },
        },
        {
            sequelize,
            modelName: "Project",
        }
    );

    // Before update hook to handle updatedAt
    Project.beforeUpdate((action) => {
        action.updatedAt = new Date();
    });

    return Project;
};

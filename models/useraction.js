"use strict";
const { Model } = require("sequelize");
module.exports = (sequelize, DataTypes) => {
    class UserAction extends Model {
        /**
         * Helper method for defining associations.
         * This method is not a part of Sequelize lifecycle.
         * The `models/index` file will call this method automatically.
         */
        static associate(models) {
            // A UserAction belongs to a User
            UserAction.belongsTo(models.User, {
                foreignKey: "userId", // Foreign key in the UserAction model
                onDelete: "CASCADE", // Cascade delete UserActions when a user is deleted
            });

            // A UserAction belongs to an Action
            UserAction.belongsTo(models.Action, {
                foreignKey: "actionId", // Foreign key in the UserAction model
                onDelete: "CASCADE", // Cascade delete UserActions when an action is deleted
            });
            
            // A UserAction can be validated by another User
            UserAction.belongsTo(models.User, {
                as: "validator",
                foreignKey: "validatedBy",
                onDelete: "SET NULL",
            });
        }
    }
    UserAction.init(
        {
            userId: {
                type: DataTypes.INTEGER,
                allowNull: false,
                references: { model: "Users", key: "id" },
            },
            actionId: {
                type: DataTypes.UUID,
                allowNull: false,
                references: { model: "Actions", key: "id" },
            },
            actionDays: {
                type: DataTypes.ARRAY(DataTypes.INTEGER),
                allowNull: true,
            },
            realized: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: false,
            },
            isPrivate: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: false,
            },
            postalAddress: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
            validatedBy: {
                type: DataTypes.INTEGER,
                allowNull: true,
                references: { model: "Users", key: "id" },
            },
            validatedAt: {
                type: DataTypes.DATE,
                allowNull: true,
            },
            quantity: {
                type: DataTypes.INTEGER,
                allowNull: false,
                defaultValue: 1,
            },
            // Preuve fournie par un AGENT que l'action a ete faite (lien, reference,
            // texte). Obligatoire pour qu'un engagement d'agent compte (cf.
            // helpers/agents.js). Vide pour un engagement humain.
            livrable: {
                type: DataTypes.TEXT,
                allowNull: true,
            },
        },
        {
            sequelize,
            modelName: "UserAction",
        }
    );

    // Before update hook to handle updatedAt
    UserAction.beforeUpdate((action) => {
        action.updatedAt = new Date();
    });
    return UserAction;
};

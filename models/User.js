"use strict";
const { Model } = require("sequelize");
module.exports = (sequelize, DataTypes) => {
    class User extends Model {
        static associate(models) {
            // A User can have many Projects
            User.hasMany(models.Project, {
                foreignKey: "userId", // Foreign key in the Project model
            });
            // A User can sign many Actions (many-to-many)
            User.belongsToMany(models.Action, {
                through: "UserAction", // Join table for the many-to-many relationship
                foreignKey: "userId", // Foreign key in the join table referencing User
                onDelete: "CASCADE", // Cascade delete UserActions when a user is deleted
            });
            // A User can approve many Posts (many-to-many)
            User.belongsToMany(models.Post, {
                through: "UserPost", // Join table for the many-to-many relationship
                foreignKey: "userId", // Foreign key in the join table referencing User
                onDelete: "CASCADE", // Cascade delete the entries when a user is deleted
            });
        }
    }
    User.init(
        {
            username: { type: DataTypes.STRING, allowNull: false },
            email: { type: DataTypes.STRING, allowNull: false },
            password: { type: DataTypes.STRING, allowNull: false },
            otp: { type: DataTypes.STRING, allowNull: true }, // OTP stored as a string
            // Nombre de verifications ratees pour le code en cours. Un code a
            // 6 chiffres se devine par force brute : au-dela de quelques essais
            // le code est invalide, meme s'il est encore dans le delai.
            otpAttempts: {
                type: DataTypes.INTEGER,
                allowNull: false,
                defaultValue: 0,
            },
            language: { type: DataTypes.STRING, allowNull: false }, // has to be english or french
            otpExpiresAt: { type: DataTypes.DATE, allowNull: true }, // Expiration timestamp
            postalCode: { type: DataTypes.STRING(20), allowNull: true },
            isBot: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: false
            },
            credibilityScore: {
                type: DataTypes.FLOAT,
                allowNull: false,
                defaultValue: 1.0,
            },
        },
        {
            sequelize,
            modelName: "User",
        }
    );

    // Before update hook to handle updatedAt
    User.beforeUpdate((action) => {
        action.updatedAt = new Date();
    });
    return User;
};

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
            // Compte du jeu de donnees (« simule ») : ses engagements restent en base
            // mais ne comptent plus dans les compteurs PUBLICS (cf. engagementCompte
            // dans utils/projectThreshold.js et helpers/demoMode.js). Le mode demo les
            // reaffiche. Marque explicitement plutot que deduit du domaine.
            simule: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: false,
            },
            // Verification de l'adresse courriel. `emailVerified` est le seul
            // champ qui fait foi ; les jetons servent a la prouver.
            emailVerified: {
                type: DataTypes.BOOLEAN,
                allowNull: false,
                defaultValue: false,
            },
            emailVerifyToken: { type: DataTypes.STRING(64), allowNull: true },
            emailVerifyExpiresAt: { type: DataTypes.DATE, allowNull: true },
            // Adresse demandee mais NON encore confirmee (changement de courriel) :
            // on n'ecrit dans `email` qu'apres confirmation depuis l'ANCIENNE
            // adresse **et** depuis la NOUVELLE (cf. emailChangeToken / pendingEmailToken).
            pendingEmail: { type: DataTypes.STRING, allowNull: true },
            // Etape 1 : jeton envoye a l'ANCIENNE adresse. Autorise a poursuivre.
            emailChangeToken: { type: DataTypes.STRING(64), allowNull: true },
            emailChangeTokenExpiresAt: { type: DataTypes.DATE, allowNull: true },
            // Etape 2 : jeton envoye a la NOUVELLE adresse. C'est lui, et lui seul,
            // qui prouve qu'on possede l'adresse demandee.
            // ⛔ Délibérément DISTINCT de emailVerifyToken (inscription) : les deux
            // parcours ne doivent pas s'écraser l'un l'autre.
            pendingEmailToken: { type: DataTypes.STRING(64), allowNull: true },
            pendingEmailTokenExpiresAt: { type: DataTypes.DATE, allowNull: true },
            // Incremente a chaque changement de mot de passe ou de courriel.
            // Les jetons emis avant portent l'ancienne valeur et cessent d'etre
            // acceptes : c'est l'invalidation des sessions.
            tokenVersion: {
                type: DataTypes.INTEGER,
                allowNull: false,
                defaultValue: 0,
            },
            // Humain responsable d'un compte AGENT (compte marque `isBot`) : sur une
            // plateforme citoyenne, quelqu'un doit repondre de ce qu'un agent fait.
            operateurEmail: { type: DataTypes.STRING, allowNull: true },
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

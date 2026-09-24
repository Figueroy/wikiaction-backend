"use strict";
// File d'attente des courriels transactionnels.
// Pourquoi une file plutot qu'un envoi immediat :
//  1. Brevo (plan gratuit) plafonne a 300 courriels PAR JOUR. Un palier atteint sur une
//     action a 4 600 engages envoyait 4 600 courriels d'un coup (Promise.all) : la journee
//     etait consommee et l'envoi echouait partiellement.
//  2. Envoyer a des adresses internes de test (…@wikiaction.org) produit des rebonds durs
//     et abime la reputation du domaine — donc l'arrivee en boite de reception des vrais
//     membres. Ces adresses sont ecartees a l'entree.
//  3. `dedupeKey` empeche le renvoi : sans lui, chaque nouvelle signature d'une action
//     encore dans la bande 95 % renvoyait un courriel a TOUS les engages.

module.exports = (sequelize, DataTypes) => {
    class EmailQueue extends (require("sequelize").Model) {}

    EmailQueue.init(
        {
            id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
            toEmail: { type: DataTypes.STRING, allowNull: false },
            kind: { type: DataTypes.STRING(40), allowNull: false, defaultValue: "threshold" },
            dedupeKey: { type: DataTypes.STRING(255), allowNull: false, unique: true },
            payload: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
            status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "pending" },
            attempts: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
            lastError: { type: DataTypes.TEXT, allowNull: true },
            sentAt: { type: DataTypes.DATE, allowNull: true },
        },
        { sequelize, modelName: "EmailQueue" }
    );

    return EmailQueue;
};

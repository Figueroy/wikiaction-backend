"use strict";
/*
 * Rafraîchit les dates des engagements SIMULÉS (comptes de test / catalogue
 * d'exemples) pour que le site n'affiche pas une activité vieille de plusieurs mois.
 *
 * ⛔ RÈGLES DE SÉCURITÉ — à ne pas assouplir :
 *   1. Seuls les comptes `simule = true` sont touchés. Aucune date d'un compte réel
 *      n'est modifiée : ce serait falsifier l'historique d'une personne.
 *   2. Par défaut le script N'ÉCRIT RIEN : il affiche ce qu'il ferait. L'écriture
 *      exige `--appliquer`.
 *   3. Les dates restent ORDONNÉES et plausibles : un engagement plus ancien le
 *      reste. On ne tasse pas tout sur la même seconde.
 *   4. Pour un engagement validé, `validatedAt` suit la nouvelle date
 *      d'engagement (une validation précède la signature n'aurait aucun sens).
 *   5. `--depuis <jours>` fixe la profondeur (45 jours par défaut).
 *
 * ⚠️ EFFET DE BORD À CONNAÎTRE : la crédibilité = part des engagements honorés
 * (validés) sur SIX MOIS. En ramenant toutes les signatures dans la fenêtre, les
 * comptes sans validation voient leur score calculé s'approcher de 0,5 (lissage
 * (0+1)/(1+1)) — c'est le calcul normal, pas une anomalie. Ces comptes étant
 * simulés, ils n'entrent dans aucun compteur public quand AFFICHER_SIMULES est
 * absent ou faux.
 *
 * Usage (dans le conteneur backend, ou partout où DATABASE_URL pointe la base) :
 *   node tools/maj-dates-signatures.js                 # simulation, n'écrit rien
 *   node tools/maj-dates-signatures.js --depuis 60      # simulation, 60 jours
 *   node tools/maj-dates-signatures.js --appliquer      # écrit pour de vrai
 */

const models = require("../models");

const args = process.argv.slice(2);
const appliquer = args.includes("--appliquer");
const iDepuis = args.indexOf("--depuis");
const jours = iDepuis >= 0 ? parseInt(args[iDepuis + 1], 10) : 45;
const EPANDE = Number.isFinite(jours) && jours > 0 ? jours : 45;

async function main() {
    const { sequelize, UserAction, User } = models;
    const maintenant = Date.now();
    const debut = maintenant - EPANDE * 24 * 3600 * 1000;

    // Engagements dont l'auteur est simulé — jamais les autres.
    // ⚠️ UserActions n'a pas de colonne `id` : la clé est le couple (userId, actionId).
    const lignes = await UserAction.findAll({
        attributes: ["userId", "actionId", "createdAt", "validatedAt"],
        include: [
            {
                model: User,
                attributes: ["id", "simule"],
                required: true,
                where: { simule: true },
            },
        ],
        order: [["createdAt", "ASC"]],
    });

    if (!lignes.length) {
        console.log("Aucun engagement de compte simulé : rien à faire.");
        return;
    }

    const total = lignes.length;
    // On étale les signatures de la plus ancienne à la plus récente sur la fenêtre,
    // en conservant l'ordre : l'ancienne reste ancienne, la nouvelle est d'aujourd'hui.
    let ecrites = 0;
    let ignorees = 0;
    for (let i = 0; i < total; i += 1) {
        const ligne = lignes[i];
        const part = total === 1 ? 1 : i / (total - 1);
        const nouvelle = new Date(debut + part * (maintenant - debut));
        // Marge de 12 h : on arrondit pour éviter des milliers de dates distinctes à la
        // seconde près, ce qui attirerait l'œil plus qu'autre chose.
        nouvelle.setMinutes(nouvelle.getMinutes() > 30 ? 0 : 30, 0, 0);

        const ancienne = new Date(ligne.createdAt);
        if (Math.abs(nouvelle - ancienne) < 12 * 3600 * 1000) {
            ignorees += 1;
            continue;
        }
        if (!appliquer) {
            if (ecrites < 3 || ecrites === total - 1) {
                console.log(
                    `  ${ancienne.toISOString().slice(0, 10)} -> ${nouvelle.toISOString().slice(0, 10)}  (user ${ligne.userId} / action ${String(ligne.actionId).slice(0, 8)})`
                );
            }
            ecrites += 1;
            continue;
        }
        if (ligne.validatedAt) {
            // La validation suit la signature, avec un délai plausible (0 à 5 jours).
            const decalage = (i % 60) * 2 * 3600 * 1000;
            ligne.validatedAt = new Date(Math.min(nouvelle.getTime() + decalage, maintenant));
        }
        await UserAction.update(
            { createdAt: nouvelle, validatedAt: ligne.validatedAt },
            { where: { userId: ligne.userId, actionId: ligne.actionId }, silent: true }
        );
        ecrites += 1;
        if (ecrites % 500 === 0) console.log(`  … ${ecrites}/${total}`);
    }

    console.log("");
    console.log(`Engagements de comptes simulés : ${total}`);
    console.log(`Dates à changer : ${ecrites}   (déjà à jour : ${ignorees})`);
    console.log(`Fenêtre visée : les ${EPANDE} derniers jours, ordre conservé.`);
    console.log(
        appliquer
            ? "ÉCRIT. Les compteurs PUBLICS restent inchangés tant que AFFICHER_SIMULES est absent ou faux."
            : "SIMULATION. Rien n'a été écrit. Relancer avec --appliquer pour appliquer."
    );
    await sequelize.close();
}

main().catch(async (e) => {
    console.error("Échec :", e.message);
    try {
        await models.sequelize.close();
    } catch (_) {
        /* rien */
    }
    process.exit(1);
});

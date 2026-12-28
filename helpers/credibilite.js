"use strict";
/*
 * Credibilite d'un compte = part de ses engagements HONORES sur les six derniers mois.
 *
 * Definition arretee avec Andre (2026-12-28) :
 *   - un engagement est HONORE quand il a ete VALIDE (`validatedAt` non nul).
 *     `realized` seul est une auto-declaration : elle ne suffit pas, sinon le score
 *     mesurerait la volonte declaree et non le travail constate ;
 *   - fenetre glissante de six mois, sur la date de l'engagement ;
 *   - le score est une part : 0 a 1, jamais plus.
 *
 * Deux choix, assumes et justifies :
 *   1. Un compte SANS engagement dans la fenetre vaut 1 (neutre). Un nouveau venu, ou
 *      quelqu'un qui ne s'est pas engage depuis un an, n'a rien fait de mal : le
 *      penaliser decouragerait exactement les gens qu'on veut voir arriver.
 *   2. Lissage `(honores + 1) / (total + 1)`. Sans lissage, un compte avec un seul
 *      engagement non valide vaudrait 0 et un compte avec un seul engagement valide
 *      vaudrait 1 : deux extremes decides par un echantillon d'un. Le lissage donne
 *      0,5 et 1,0, et couvre le cas « aucune donnee » sans branche speciale.
 *
 * ⛔ NE JAMAIS incrementer ce score a la main. L'ancien code faisait `+0.1` a chaque
 *    validation : avec une part, un increment ne veut plus rien dire, et c'est ce qui
 *    avait produit des valeurs de 0,19 a 1,00 dont plus personne ne pouvait dire
 *    d'ou elles venaient. Le score se CALCULE depuis l'historique.
 */
const MOIS_FENETRE = 6;
const LISSAGE = 1;

/** Un engagement est honore s'il a ete valide par un tiers. */
function honore(engagement) {
    if (!engagement) return false;
    return Boolean(engagement.validatedAt);
}

/** L'engagement tombe-t-il dans la fenetre glissante ? */
function dansFenetre(engagement, maintenant, mois) {
    if (!engagement) return false;
    const quand = engagement.createdAt;
    // Date inconnue : on compte. Meme esprit defensif que engagementCompte : mieux
    // vaut sous-estimer un score que figer un compteur sur une donnee manquante.
    if (!quand) return true;
    const t = new Date(quand).getTime();
    if (!Number.isFinite(t)) return true;
    const debut = new Date(maintenant);
    debut.setMonth(debut.getMonth() - (mois === undefined ? MOIS_FENETRE : mois));
    return t >= debut.getTime();
}

/**
 * Score de credibilite a partir d'une liste d'engagements.
 * @param {Array<{createdAt?:*, validatedAt?:*}>} engagements
 * @param {{maintenant?:Date, mois?:number, lissage?:number}} [options]
 * @returns {number} entre 0 et 1 (1 si aucun engagement dans la fenetre)
 */
function credibilite(engagements, options) {
    const o = options || {};
    const maintenant = o.maintenant || new Date();
    const mois = o.mois === undefined ? MOIS_FENETRE : o.mois;
    const lissage = o.lissage === undefined ? LISSAGE : o.lissage;
    const liste = (engagements || []).filter((e) => dansFenetre(e, maintenant, mois));
    const total = liste.length;
    const honores = liste.filter(honore).length;
    return (honores + lissage) / (total + lissage);
}

/* ------------------------------------------------------------------ */
/* Lecture en base : ne sert qu'aux scripts et a la validation reelle. */
/* ------------------------------------------------------------------ */

function modele() {
    // Requis ici et non en haut du fichier : le module reste utilisable (et testable)
    // sans base de donnees chargee.
    return require("../models");
}

/** Engagements d'un compte dans la fenetre. */
async function engagementsRecents(userId, options) {
    const models = modele();
    const o = options || {};
    const depuis = new Date(o.maintenant || new Date());
    depuis.setMonth(depuis.getMonth() - (o.mois === undefined ? MOIS_FENETRE : o.mois));
    return models.UserAction.findAll({
        where: { userId, createdAt: { [models.Sequelize.Op.gte]: depuis } },
        attributes: ["createdAt", "validatedAt", "realized"],
        raw: true,
    });
}

/** Score calcule d'un compte, sans ecrire. */
async function scoreDe(userId, options) {
    return credibilite(await engagementsRecents(userId, options), options);
}

/** Recalcule et enregistre le score d'un compte. Renvoie le score. */
async function recalculerUtilisateur(userId, options) {
    const models = modele();
    const o = options || {};
    const score = await scoreDe(userId, o);
    const cible = await models.User.findByPk(userId);
    if (cible) {
        cible.credibilityScore = score;
        await cible.save();
    }
    return score;
}

/**
 * Recalcule tous les comptes (ou une liste).
 * @returns {{distribution:Object, changements:Array, total:number}}
 */
async function recalculerTous(options) {
    const models = modele();
    const o = options || {};
    const users = o.userIds && o.userIds.length
        ? await models.User.findAll({ where: { id: o.userIds } })
        : await models.User.findAll({ attributes: ["id", "username", "credibilityScore"] });

    const distribution = {};
    const changements = [];
    for (const u of users) {
        const avant = u.credibilityScore === null || u.credibilityScore === undefined
            ? null : Number(u.credibilityScore);
        const apres = await scoreDe(u.id, o);
        const tranche = Math.round(apres * 10) / 10;
        distribution[tranche] = (distribution[tranche] || 0) + 1;
        if (avant === null || Math.abs(avant - apres) > 0.05) {
            changements.push({ id: u.id, username: u.username, avant, apres: Math.round(apres * 100) / 100 });
        }
        if (o.appliquer) {
            u.credibilityScore = apres;
            await u.save();
        }
    }
    return { distribution, changements, total: users.length };
}

module.exports = {
    MOIS_FENETRE,
    LISSAGE,
    honore,
    dansFenetre,
    credibilite,
    engagementsRecents,
    scoreDe,
    recalculerUtilisateur,
    recalculerTous,
};

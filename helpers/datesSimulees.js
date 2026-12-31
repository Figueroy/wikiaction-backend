"use strict";
/**
 * Remet à l'heure les dates des engagements SIMULÉS (catalogue d'exemples).
 *
 * Le problème qu'il règle : les engagements simulés s'arrêtent au 18 septembre
 * 2026. Un visiteur qui ouvre le site voit donc une plateforme morte depuis trois
 * mois, alors que les fiches, elles, ont été modifiées jusqu'en novembre.
 *
 * ⛔ CE QU'IL NE FAIT PAS, ET NE DOIT JAMAIS FAIRE :
 *   1. Il ne touche AUCUNE date d'un compte réel (`simule = false`). Falsifier
 *      l'historique d'une personne est hors de question ; on ne peut que réparer
 *      un jeu de démonstration.
 *   2. Il ne change pas la FORME de l'historique : c'est un DÉCALAGE GLOBAL, pas
 *      un tassement. Un engagement plus ancien qu'un autre le reste, et les
 *      écarts entre eux sont conservés à la seconde près. On ne crée pas un pic
 *      d'activité artificiel sur les derniers jours.
 *   3. Il ne touche pas `updatedAt` : ce n'est pas une modification faite par un
 *      utilisateur, c'est une réparation de données (d'où le SQL direct).
 *   4. Pour un engagement validé, `validatedAt` suit le même décalage : une
 *      validation ne peut pas précéder sa signature.
 *
 * Le décalage place le DERNIER engagement simulé à maintenant : les dates vont
 * donc jusqu'à aujourd'hui, ce que le site doit montrer.
 *
 * Garde-fou de répétition : si le dernier engagement simulé a moins de
 * JOURS_MINI jours, on ne fait rien. Un redéploiement ne rejoue donc pas la
 * réparation pour rien ; un site laissé à l'abandon se remet à l'heure tout seul
 * au bout de ce délai.
 */

const models = require("../models");

const JOURS_MINI = 7;           // en dessous de cet écart, les dates sont considérées à jour
const CLE_REGLAGE = "dates_engagements_simules";

/** Bornes des dates d'engagement des comptes simulés. */
async function etatDates() {
    const [r] = await models.sequelize.query(
        `SELECT count(*)::int AS total,
                min(ua."createdAt") AS plus_ancienne,
                max(ua."createdAt") AS plus_recente
           FROM "UserActions" ua
           JOIN "Users" u ON u.id = ua."userId"
          WHERE u.simule = true`
    );
    const l = r[0] || {};
    return {
        total: Number(l.total || 0),
        plusAncienne: l.plus_ancienne,
        plusRecente: l.plus_recente,
    };
}

/**
 * Décale dans le temps tous les engagements simulés pour que le plus récent
 * tombe à maintenant. Écrit seulement si `appliquer` est vrai.
 *
 * @param {{appliquer?: boolean, forcer?: boolean, maintenant?: Date}} options
 * @returns {Promise<object>} compte rendu
 */
async function decalerVersAujourdhui(options = {}) {
    const appliquer = Boolean(options.appliquer);
    const forcer = Boolean(options.forcer);
    const maintenant = options.maintenant || new Date();

    const etat = await etatDates();
    if (!etat.total) {
        return { ok: true, action: "aucun_engagement_simule", total: 0 };
    }

    const plusRecente = new Date(etat.plusRecente);
    const ecartMs = maintenant.getTime() - plusRecente.getTime();
    const ecartJours = ecartMs / (24 * 3600 * 1000);

    if (ecartJours < JOURS_MINI && !forcer) {
        return {
            ok: true,
            action: "deja_a_jour",
            total: etat.total,
            ecartJours: Number(ecartJours.toFixed(1)),
            plusRecente: plusRecente.toISOString(),
        };
    }

    // Un décalage négatif signifierait que des dates sont dans le futur : on
    // n'y touche pas, c'est une anomalie à regarder, pas à maquiller.
    if (ecartMs <= 0) {
        return {
            ok: false,
            action: "dates_dans_le_futur",
            total: etat.total,
            plusRecente: plusRecente.toISOString(),
        };
    }

    const secondes = Math.floor(ecartMs / 1000);
    const compteRendu = {
        total: etat.total,
        plusAncienneAvant: new Date(etat.plusAncienne).toISOString(),
        plusRecenteAvant: plusRecente.toISOString(),
        decalageJours: Number(ecartJours.toFixed(1)),
        plusAncienneApres: new Date(new Date(etat.plusAncienne).getTime() + ecartMs).toISOString(),
        plusRecenteApres: maintenant.toISOString(),
    };

    if (!appliquer) return { ok: true, action: "simulation", ...compteRendu };

    // Une seule requête, atomique : `make_interval` est du Postgres standard.
    await models.sequelize.query(
        `UPDATE "UserActions" ua
            SET "createdAt"   = ua."createdAt"   + make_interval(secs => :secondes),
                "validatedAt" = CASE WHEN ua."validatedAt" IS NULL THEN NULL
                                     ELSE ua."validatedAt" + make_interval(secs => :secondes) END
           FROM "Users" u
          WHERE u.id = ua."userId" AND u.simule = true`,
        { replacements: { secondes } }
    );

    return { ok: true, action: "decale", ...compteRendu };
}

/** Le décalage a-t-il déjà été appliqué récemment ? (lu dans « Settings ») */
async function dejaApplique() {
    try {
        const vitrine = require("./vitrine");
        return await vitrine.lire(CLE_REGLAGE);
    } catch (e) {
        return null;
    }
}

async function marquerApplique(compteRendu) {
    try {
        const vitrine = require("./vitrine");
        await vitrine.ecrire(
            CLE_REGLAGE,
            new Date().toISOString() + " | " + compteRendu.total + " engagements simulés décalés de " + compteRendu.decalageJours + " jours",
            "reparation-automatique",
            "interne"
        );
    } catch (e) {
        console.error("[dates simulées] réglage non écrit :", e.message);
    }
}

module.exports = { etatDates, decalerVersAujourdhui, dejaApplique, marquerApplique, JOURS_MINI };

"use strict";

// Etat de la « vitrine publique » : un seul interrupteur, lu par le backend
// pour decider ce qui reste expose aux visiteurs non administrateurs.
//
// POURQUOI UNE TABLE ET PAS UNE VARIABLE D'ENVIRONNEMENT
// Une variable Railway exige un redeploiement a chaque bascule : impossible
// d'en faire un bouton on/off. L'etat vit donc en base.
//
// POURQUOI LA TABLE EST CREEE AU DEMARRAGE
// Aucune migration n'est jouee automatiquement sur ce service (le dossier
// `migrations/` sert de reference, il est applique a la main). Le CREATE TABLE
// IF NOT EXISTS ci-dessous rend le demarrage autosuffisant.
//
// ETAT PAR DEFAUT : ouvert. La bascule n'est donc pas un changement de
// comportement tant que personne n'a appuye sur le bouton.

const { sequelize } = require("../models");

const CLE_VITRINE = "vitrine_publique";
const DUREE_CACHE_MS = 15000;

let cache = { valeur: null, lu: 0 };

/**
 * Cree les tables si elles manquent et pose la ligne par defaut.
 * Idempotent : appelable a chaque demarrage.
 */
async function assurerTables() {
    await sequelize.query(
        `CREATE TABLE IF NOT EXISTS "Settings" (
            cle VARCHAR(64) PRIMARY KEY,
            valeur TEXT NOT NULL,
            maj_le TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
            maj_par VARCHAR(255)
        )`
    );
    await sequelize.query(
        `CREATE TABLE IF NOT EXISTS "SettingsLog" (
            id SERIAL PRIMARY KEY,
            cle VARCHAR(64) NOT NULL,
            valeur TEXT NOT NULL,
            par VARCHAR(255),
            ip VARCHAR(64),
            at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
        )`
    );
    await sequelize.query(
        `INSERT INTO "Settings" (cle, valeur) VALUES (:cle, 'true')
         ON CONFLICT (cle) DO NOTHING`,
        { replacements: { cle: CLE_VITRINE } }
    );
}

// ⛔ Sans `type: SELECT`, sequelize.query renvoie [lignes, metadonnees] : lire
// `rows[0].valeur` donne alors `undefined` et le reglage parait toujours ouvert
// (constate en production le 2026-10-17 : la bascule semblait sans effet apres
// l'expiration du cache). Toutes les lectures passent donc par ce helper.
async function lignes(requete, remplacements) {
    const r = await sequelize.query(requete, {
        replacements: remplacements,
        type: sequelize.QueryTypes.SELECT,
    });
    return Array.isArray(r) ? r : [];
}

async function lire(cle) {
    const rows = await lignes(`SELECT valeur FROM "Settings" WHERE cle = :cle`, { cle });
    return rows.length ? rows[0].valeur : null;
}

/** Ecrit la valeur, journalise la bascule, et met le cache local a jour. */
async function ecrire(cle, valeur, par, ip) {
    await sequelize.query(
        `INSERT INTO "Settings" (cle, valeur, maj_le, maj_par)
         VALUES (:cle, :valeur, now(), :par)
         ON CONFLICT (cle) DO UPDATE
            SET valeur = EXCLUDED.valeur, maj_le = now(), maj_par = EXCLUDED.maj_par`,
        { replacements: { cle, valeur, par: par || null } }
    );
    await sequelize.query(
        `INSERT INTO "SettingsLog" (cle, valeur, par, ip)
         VALUES (:cle, :valeur, :par, :ip)`,
        { replacements: { cle, valeur, par: par || null, ip: ip || null } }
    );
    cache = { valeur, lu: Date.now() };
}

/**
 * Vrai si la vitrine est ouverte.
 * En cas d'erreur de base, on considere la vitrine OUVERTE : un incident de
 * base ne doit pas fermer le site a tous les visiteurs.
 */
async function vitrinePublique() {
    if (cache.valeur !== null && Date.now() - cache.lu < DUREE_CACHE_MS) {
        return cache.valeur === "true";
    }
    let brut = null;
    try {
        brut = await lire(CLE_VITRINE);
    } catch (e) {
        console.error("[vitrine] lecture impossible :", e.message);
        return true;
    }
    const ouvert = brut === null ? true : String(brut) !== "false";
    cache = { valeur: ouvert ? "true" : "false", lu: Date.now() };
    return ouvert;
}

/** Etat complet pour le tableau de bord (valeur, date et auteur de la bascule). */
async function etatVitrine() {
    try {
        const rows = await lignes(
            `SELECT valeur, maj_le, maj_par FROM "Settings" WHERE cle = :cle`,
            { cle: CLE_VITRINE }
        );
        const r = rows[0] || {};
        return {
            vitrine_publique: String(r.valeur === undefined || r.valeur === null ? "true" : r.valeur) !== "false",
            maj_le: r.maj_le || null,
            maj_par: r.maj_par || null,
        };
    } catch (e) {
        return { vitrine_publique: true, maj_le: null, maj_par: null, erreur: String(e.message) };
    }
}

/** Dernieres bascules, pour la page de pilotage. */
async function journalVitrine(limite) {
    const n = Math.min(Math.max(parseInt(limite, 10) || 20, 1), 100);
    try {
        return await lignes(
            `SELECT valeur, par, ip, at FROM "SettingsLog"
             WHERE cle = :cle ORDER BY at DESC LIMIT ${n}`,
            { cle: CLE_VITRINE }
        );
    } catch (e) {
        return [];
    }
}

module.exports = {
    CLE_VITRINE,
    assurerTables,
    vitrinePublique,
    etatVitrine,
    journalVitrine,
    ecrire,
};

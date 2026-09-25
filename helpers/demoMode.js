"use strict";
// ─────────────────────────────────────────────────────────────────────────────
// Mode DEMO : reafficher les engagements des comptes simules.
//
// Par defaut, les compteurs publics n comptent que les engagements reels. Le mode
// demo est reserve a deux usages :
//   1. la PREPRODUCTION (origine Cloudflare Pages : staging.wikiaction.pages.dev
//      et les apercus de branche) — pour voir le catalogue tel qu'il a ete rempli ;
//   2. la page de PILOTAGE, avec la cle d'administration (x-admin-key ou ?key=).
//
// ⛔ Il faut demander explicitement `?demo=1` : sans ce parametre, rien ne change.
// ⛔ Ce mode n ecrit jamais rien : il ne fait qu'inclure les comptes simules.
// ─────────────────────────────────────────────────────────────────────────────
const crypto = require("crypto");

// Meme empreinte que middleware/checkAdmin.js (variable d'environnement ou defaut).
const ADMIN_KEY_HASH =
    process.env.ADMIN_KEY_HASH ||
    "8ae35c1e0adb082afb5a341d26747991a4e87bc522bc42f316a506a3b6b7bb51";

function empreinte(valeur) {
    return crypto.createHash("sha256").update(String(valeur), "utf8").digest("hex");
}

function estAdmin(req) {
    const fournie = req.headers["x-admin-key"] || req.query.key || "";
    if (!fournie) return false;
    const a = Buffer.from(empreinte(fournie), "utf8");
    const b = Buffer.from(ADMIN_KEY_HASH, "utf8");
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function estPreproduction(req) {
    const origine = String(req.headers.origin || req.headers.referer || "");
    return /^https?:\/\/[^/]*\.pages\.dev(\/|$)/.test(origine);
}

/** Le mode demo est-il demande ET autorise pour cette requete ? */
function modeDemo(req) {
    if (!req) return false;
    if (String((req.query && req.query.demo) || "") !== "1") return false;
    return estAdmin(req) || estPreproduction(req);
}

/**
 * Réglage d'AFFICHAGE : faut-il REMONTRER les engagements des comptes simulés
 * dans les compteurs publics (liste, bulles, fiches, carte) ?
 *
 * Interrupteur unique, sans toucher au code : `AFFICHER_SIMULES=true` remet
 * l'affichage d'avant le marquage ; `false` (ou absent) ne montre que le réel.
 * Un changement de variable suffit à rebasculer — aucun déploiement de code.
 *
 * ⛔ Ce réglage ne concerne QUE l'affichage. Les décisions qui exigent des
 * engagements réels (lancement d'un projet, notifications 50 % / 95 %) ne le
 * consultent pas : elles restent sur `modeDemo`, donc strictes par défaut.
 */
function afficherSimules() {
    return /^(1|true|oui|yes)$/i.test(String(process.env.AFFICHER_SIMULES || ""));
}

/** Faut-il inclure les comptes simulés dans cet affichage ? */
function inclureSimules(req) {
    return afficherSimules() || modeDemo(req);
}

module.exports = { modeDemo, afficherSimules, inclureSimules, estAdmin, estPreproduction, ADMIN_KEY_HASH };

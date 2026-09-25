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

module.exports = { modeDemo, estAdmin, estPreproduction, ADMIN_KEY_HASH };

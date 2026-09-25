"use strict";
// Envoi des courriels transactionnels par petits lots, sous plafond quotidien.
//
// Reglages par variables d'environnement (Railway), avec des defauts prudents :
//   EMAIL_DAILY_CAP    250      plafond d'envois par jour (plan Brevo gratuit = 300)
//   EMAIL_BATCH         25      courriels max par passage
//   EMAIL_SPACING_MS  1200      ecart entre deux envois (evite les rafales)
//   EMAIL_INTERNAL_DOMAINS  wikiaction.org,khawa.org   adresses internes jamais sollicitees
//
// Le vidage est declenche par POST /cronjob/flushEmails (voir controllers/cronjob.controller.js).

const { Op } = require("sequelize");
const models = require("../models");
const { sendThresholdNotificationEmail } = require("./emailService");

const INTERNAL_DOMAINS = (process.env.EMAIL_INTERNAL_DOMAINS || "wikiaction.org,khawa.org")
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);

const num = (v, d) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? n : d;
};

const DAILY_CAP = num(process.env.EMAIL_DAILY_CAP, 250);
const BATCH = num(process.env.EMAIL_BATCH, 25);
const SPACING_MS = num(process.env.EMAIL_SPACING_MS, 1200);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Adresse interne (test, alias, domaine maison) : jamais sollicitee -> rebonds evites. */
function isInternalAddress(email) {
    const parts = String(email || "").split("@");
    if (parts.length !== 2 || !parts[1]) return true;
    return INTERNAL_DOMAINS.includes(parts[1].toLowerCase());
}

/** Un destinataire reçoit un courriel seulement s'il est reel et non bot. */
function isDeliverable(user) {
    return Boolean(user && user.email && !user.isBot && !isInternalAddress(user.email));
}

function dedupeKeyFor(email, kind, actionId, palier) {
    return [String(email || "").toLowerCase(), kind, actionId, palier].join("|");
}

/** Met un courriel en file. Idempotent : la meme cle ne cree jamais de doublon. */
async function enqueue({ toEmail, kind = "threshold", dedupeKey, payload }) {
    const [row, created] = await models.EmailQueue.findOrCreate({
        where: { dedupeKey },
        defaults: { toEmail, kind, dedupeKey, payload: payload || {}, status: "pending" },
    });
    return { row, created };
}

async function pendingCount() {
    return models.EmailQueue.count({ where: { status: { [Op.in]: ["pending", "sending"] } } });
}

async function sentToday() {
    const debut = new Date();
    debut.setUTCHours(0, 0, 0, 0);
    return models.EmailQueue.count({ where: { status: "sent", sentAt: { [Op.gte]: debut } } });
}

/**
 * Envoie un lot borne par le plafond quotidien.
 * @returns {{sent:number, failed:number, dailySent:number, cap:number, remaining:number, reason?:string}}
 */
async function flush(opts = {}) {
    const cap = Number.isFinite(opts.cap) ? opts.cap : DAILY_CAP;
    const batch = Number.isFinite(opts.batch) ? opts.batch : BATCH;
    const spacing = Number.isFinite(opts.spacingMs) ? opts.spacingMs : SPACING_MS;
    const dryRun = Boolean(opts.dryRun);

    const dejaEnvoyes = await sentToday();
    const reste = Math.max(0, cap - dejaEnvoyes);
    const limite = Math.min(batch, reste);
    const enAttente = await pendingCount();

    if (limite <= 0) {
        return { sent: 0, failed: 0, dailySent: dejaEnvoyes, cap, remaining: enAttente, reason: "plafond quotidien atteint" };
    }

    // Remise en file des envois interrompus (processus recycle en plein envoi).
    await models.EmailQueue.update(
        { status: "pending" },
        {
            where: {
                status: "sending",
                updatedAt: { [Op.lt]: new Date(Date.now() - 10 * 60 * 1000) },
            },
        }
    );

    const lots = await models.EmailQueue.findAll({
        where: { status: "pending" },
        order: [["createdAt", "ASC"]],
        limit: limite,
    });

    // Revendication atomique : une ligne ne peut etre envoyee que par un seul passage
    // (utile des qu'il y a plus d'une instance du backend).
    if (lots.length) {
        const ids = lots.map((r) => r.id);
        await models.EmailQueue.update(
            { status: "sending", updatedAt: new Date() },
            { where: { id: { [Op.in]: ids }, status: "pending" } }
        );
    }

    if (dryRun) {
        return {
            sent: 0, failed: 0, dailySent: dejaEnvoyes, cap, remaining: enAttente,
            dryRun: true, wouldSend: lots.map((r) => ({ to: r.toEmail, kind: r.kind })),
        };
    }

    let sent = 0, failed = 0;
    for (const row of lots) {
        const p = row.payload || {};
        try {
            // `strict: true` : un echec du fournisseur doit remonter pour que la
            // ligne reste en file et soit reessayee. Sans ca, le `catch` ci-dessous
            // ne se declenchait jamais et un courriel refuse (401 « IP non
            // autorisee », quota atteint) etait marque « envoye ».
            await sendThresholdNotificationEmail(
                row.toEmail, p.username, p.actionName, p.start,
                p.thresholdReached, p.peopleNeeded, p.current, p.language, p.projectId,
                { strict: true }
            );
            await row.update({ status: "sent", sentAt: new Date(), attempts: row.attempts + 1 });
            sent++;
        } catch (e) {
            const messages = row.attempts + 1 >= 3 ? "failed" : "pending";
            await row.update({
                status: messages,
                attempts: row.attempts + 1,
                lastError: String((e && e.message) || e).slice(0, 500),
            });
            failed++;
        }
        if (spacing > 0) await sleep(spacing);
    }

    return { sent, failed, dailySent: dejaEnvoyes + sent, cap, remaining: await pendingCount() };
}

module.exports = {
    enqueue, flush, pendingCount, sentToday,
    isInternalAddress, isDeliverable, dedupeKeyFor,
    REGLAGES: { DAILY_CAP, BATCH, SPACING_MS, INTERNAL_DOMAINS },
};

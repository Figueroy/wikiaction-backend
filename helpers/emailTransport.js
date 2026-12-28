"use strict";
// ═══════════════════════════════════════════════════════════════════════════
// INTERFACE D'ENVOI UNIQUE — le SEUL endroit du code qui parle à un fournisseur.
//
// Objectif (demande d'André, sept 2026) : « regroupe tous les envois derrière un
// seul module (interface d'envoi unique, en SMTP ou en fonction commune), avec
// les modèles de courriels dans notre code et pas chez le fournisseur ».
//
// Règles de ce module :
//   1. Aucun autre fichier n'importe un SDK de fournisseur. Seul ce fichier le fait.
//   2. Les modèles vivent dans `helpers/emailService.js` (HTML construit ici) : on
//      n'envoie JAMAIS un identifiant de modèle hébergé chez le fournisseur.
//   3. Chaque envoi appartient à un FLUX, et un flux décide de l'adresse d'envoi :
//        - "transactional" : 1 courriel = 1 personne (OTP, vérification, confirmation)
//        - "bulk"          : 1 événement = N personnes (palier atteint, rappels, alertes)
//      Les deux flux ont leur propre sous-domaine d'envoi et donc leur propre
//      SPF/DKIM/réputation : un problème sur les envois groupés ne doit pas
//      abîmer la délivrabilité des codes de connexion.
//   4. Le suivi (pixels d'ouverture, réécriture des liens) est désactivé par
//      défaut : EMAIL_TRACKING=off.
//
// Variables d'environnement (Railway) :
//   EMAIL_PROVIDER             brevo | mailjet | scaleway        (défaut brevo)
//   EMAIL_FROM_TRANSACTIONAL   adresse d'envoi du flux transactionnel
//   EMAIL_FROM_BULK            adresse d'envoi du flux groupé
//   EMAIL_TRACKING             off | on                          (défaut off)
//   BREVO_API_KEY              jeton transactionnel Brevo
//   (mailjet / scaleway : voir providers manquants plus bas)
// ═══════════════════════════════════════════════════════════════════════════

const FROM_NAME = process.env.EMAIL_FROM_NAME || "Wikiaction";

// ⛔ Tant que les sous-domaines d'envoi ne sont pas posés dans le DNS, les DEUX
// flux retombent sur l'adresse historique. Rien ne change en production tant que
// EMAIL_FROM_BULK n'est pas défini : c'est une bascule explicite, pas un effet
// de bord d'un déploiement.
const FROM = {
    transactional: process.env.EMAIL_FROM_TRANSACTIONAL || "noreply@wikiaction.org",
    bulk: process.env.EMAIL_FROM_BULK || "noreply@wikiaction.org",
};

const PROVIDER = String(process.env.EMAIL_PROVIDER || "brevo").toLowerCase();
const TRACKING = String(process.env.EMAIL_TRACKING || "off").toLowerCase();

const FLOWS = ["transactional", "bulk"];

// ── Adaptateurs ────────────────────────────────────────────────────────────
// Chaque adaptateur expose :
//   name      nom court
//   send(m)   m = { from:{email,name}, to, subject, html, text, headers } -> { id }
//             et DOIT rejeter (throw) si le fournisseur refuse : c'est cette
//             remontée d'erreur qui permet à la file d'attente de réessayer
//             au lieu de marquer « envoyé » un courriel jamais parti.

function adaptateurBrevo() {
    const SibApiV3Sdk = require("sib-api-v3-sdk");
    SibApiV3Sdk.ApiClient.instance.authentications["api-key"].apiKey =
        process.env.BREVO_API_KEY;
    const api = new SibApiV3Sdk.TransactionalEmailsApi();
    return {
        name: "brevo",
        // Brevo n'expose pas de désactivation du suivi par message dans l'API
        // transactionnelle utilisée ici : la politique de suivi se règle au
        // compte. Signalé explicitement plutôt que simulé.
        suiviDesactivableParMessage: false,
        async send(m) {
            const res = await api.sendTransacEmail({
                sender: { email: m.from.email, name: m.from.name },
                to: [{ email: m.to }],
                subject: m.subject,
                htmlContent: m.html,
                ...(m.text ? { textContent: m.text } : {}),
                ...(m.headers ? { headers: m.headers } : {}),
            });
            return { id: (res && res.messageId) || null };
        },
    };
}

// Mailjet et Scaleway : adaptateurs à écrire avec les paramètres EXACTS de leur
// documentation (désactivation du suivi, forme du corps). Tant qu'ils ne sont pas
// écrits et vérifiés, ce module refuse de basculer dessus au lieu d'envoyer à
// l'aveugle.
const PROVIDERS_NON_ECRITS = {
    mailjet: "adaptateur Mailjet non écrit (recherche doc en cours)",
    scaleway: "adaptateur Scaleway TEM non écrit (recherche doc en cours)",
};

// Adaptateur SMTP générique — celui d'une installation autonome.
//
// Pourquoi : sur un serveur qu'on héberge soi-même, on n'a en général pas de
// compte Brevo, mais on a un serveur SMTP (celui de son hébergeur, un Postfix
// local, ou un attrape-courriel de test comme Mailpit). Sans cet adaptateur, une
// installation autonome ne peut ni vérifier une adresse ni confirmer un
// engagement : le site fonctionne, mais personne ne peut s'inscrire.
//
//   SMTP_HOST       hôte du serveur SMTP (ex. mailpit, localhost, smtp.example.org)
//   SMTP_PORT       port (défaut 587 ; 1025 pour Mailpit, 465 en TLS implicite)
//   SMTP_SECURE     on | off — on = TLS implicite dès la connexion (port 465)
//   SMTP_USER       utilisateur (facultatif : sans lui, aucun AUTH n'est tenté)
//   SMTP_PASSWORD   mot de passe
function adaptateurSmtp() {
    const nodemailer = require("nodemailer");
    const transport = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: /^(1|true|on|oui|yes)$/i.test(String(process.env.SMTP_SECURE || "off")),
        ...(process.env.SMTP_USER
            ? { auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } }
            : {}),
    });
    return {
        name: "smtp",
        suiviDesactivableParMessage: true,
        async send(m) {
            const info = await transport.sendMail({
                from: `"${m.from.name}" <${m.from.email}>`,
                to: m.to,
                subject: m.subject,
                html: m.html,
                ...(m.text ? { text: m.text } : {}),
                ...(m.headers ? { headers: m.headers } : {}),
            });
            return { id: (info && info.messageId) || null };
        },
    };
}

function chargerAdaptateur() {
    if (PROVIDER === "brevo") {
        if (!process.env.BREVO_API_KEY) return null; // pas de clé : on n'envoie pas, on journalise
        return adaptateurBrevo();
    }
    if (PROVIDER === "smtp") {
        if (!process.env.SMTP_HOST) return null; // pas d'hôte : on n'envoie pas, on journalise
        return adaptateurSmtp();
    }
    if (PROVIDERS_NON_ECRITS[PROVIDER]) {
        throw new Error(
            `EMAIL_PROVIDER="${PROVIDER}" : ${PROVIDERS_NON_ECRITS[PROVIDER]}. ` +
            `Adaptateurs disponibles : brevo, smtp.`
        );
    }
    throw new Error(`EMAIL_PROVIDER="${PROVIDER}" inconnu (attendu : brevo, smtp, mailjet, scaleway).`);
}

let adaptateur = null;
let adaptateurCharge = false;
function getAdaptateur() {
    if (!adaptateurCharge) {
        adaptateur = chargerAdaptateur();
        adaptateurCharge = true;
    }
    return adaptateur;
}

// Injections de test : permettent de vérifier le comportement sans réseau.
let _testSend = null;
function _overridePourTest(fn) {
    _testSend = fn;
    adaptateurCharge = true;
}

/**
 * Envoi unique de tout le backend.
 * @param {object} o
 * @param {"transactional"|"bulk"} o.flow  flux (décide l'adresse d'envoi)
 * @param {string} o.to                     destinataire
 * @param {string} o.subject
 * @param {string} o.html
 * @param {string} [o.text]
 * @param {object} [o.headers]
 * @param {boolean} [o.strict]  true = l'échec remonte (file d'attente) ;
 *                              false = l'échec est journalisé et avalé
 *                              (un courriel qui échoue ne doit jamais faire
 *                              échouer la requête de l'utilisateur).
 * @returns {Promise<{ok:boolean, id:string|null, provider:string, error?:string}>}
 */
async function send(o) {
    const flow = FLOWS.includes(o.flow) ? o.flow : "transactional";
    const from = { email: FROM[flow], name: FROM_NAME };
    const message = {
        flow,
        from,
        to: o.to,
        subject: o.subject,
        html: o.html,
        text: o.text,
        headers: o.headers,
        tracking: TRACKING,
    };

    // L'infection de test passe par le MEME chemin que le vrai fournisseur :
    // sinon le test ne couvrirait pas la gestion d'erreur (strict / non strict).
    const ad = _testSend ? { name: "espion-de-test", send: _testSend } : getAdaptateur();
    if (!ad) {
        const error = `aucun fournisseur configuré pour ${PROVIDER} (clé absente)`;
        if (o.strict) throw new Error(error);
        console.log("[EMAIL] non envoyé :", error, "→", o.to);
        return { ok: false, id: null, provider: PROVIDER, error };
    }

    try {
        const res = await ad.send(message);
        console.log(`[EMAIL] envoyé (${ad.name}/${flow}) →`, o.to, res && res.id ? res.id : "");
        return { ok: true, id: (res && res.id) || null, provider: ad.name };
    } catch (e) {
        const error = String((e && e.message) || e);
        // Brevo renvoie l'IP sortante à autoriser dans le corps de l'erreur :
        // la journaliser intégralement est ce qui permet de la débloquer.
        console.log("[EMAIL] échec :", error,
            JSON.stringify((e && e.response && (e.response.body || e.response.text)) || ""));
        if (o.strict) throw e;
        return { ok: false, id: null, provider: ad.name, error };
    }
}

module.exports = {
    send,
    FROM,
    PROVIDER,
    TRACKING,
    FLOWS,
    getAdaptateur,
    _overridePourTest,
};

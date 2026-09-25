"use strict";
// ─────────────────────────────────────────────────────────────────────────────
// Qui PORTE un projet ?
//
// Un projet publie cree par le compte de semence (le compte qui a rempli le
// catalogue de depart) n'a pas de porteur tant qu'aucun membre ne l'a repris :
// personne ne peut le modifier, le depublier ou repondre de son contenu.
//
// Decision d'Andre (25 sept 2026) : « projet sans porteur » = projet PUBLIE
// qu'aucun membre n'a repris. Concretement : proprietaire = compte de semence et
// aucune delegation en cours. Des qu'un membre reprend le projet
// (POST /project/claim/:id) ou qu'une delegation est posee, le statut disparait
// de lui-meme — aucun champ a maintenir a la main.
//
// ⛔ L'adresse du proprietaire ne doit JAMAIS sortir dans une reponse publique :
// on ne compare que des identifiants (Projects.userId vs Users.id).
// ⛔ Ne pas coder en dur une adresse ici : la variable d'environnement
// SEED_ACCOUNTS permet de changer les comptes sans redeployer.
// ─────────────────────────────────────────────────────────────────────────────
const models = require("../models");

const COMPTES_SEMENCE = (
    process.env.SEED_ACCOUNTS || "andre.michelet@gmail.com,andre.michelet@protonmail.com"
)
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

// Cache court : la question « ce projet cherche-t-il un porteur ? » se pose a
// chaque affichage de liste (111 projets publies). Une requete toutes les 5 min
// suffit — ces comptes ne changent jamais en cours de journee.
const TTL_MS = 5 * 60 * 1000;
let cache = { ids: null, expire: 0 };

async function idsComptesSemence() {
    if (cache.ids && cache.expire > Date.now()) return cache.ids;
    const rows = await models.User.findAll({
        where: { email: COMPTES_SEMENCE },
        attributes: ["id"],
        raw: true,
    });
    const ids = new Set(rows.map((r) => Number(r.id)));
    cache = { ids, expire: Date.now() + TTL_MS };
    return ids;
}

function estCompteSemenceId(userId, ids) {
    return ids.has(Number(userId));
}

/** Le projet est-il publie, sans delegation, et porte par le compte de semence ? */
async function chercheUnPorteur(project) {
    if (!project) return false;
    if (project.isPublished !== true) return false;
    if (project.delegatedTo) return false; // quelqu'un l'a deja pris en charge
    const ids = await idsComptesSemence();
    return estCompteSemenceId(project.userId, ids);
}

module.exports = { COMPTES_SEMENCE, idsComptesSemence, estCompteSemenceId, chercheUnPorteur };

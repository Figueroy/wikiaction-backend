"use strict";

// Verrou de la vitrine publique.
//
// Vitrine ouverte  -> la route est publique, comportement d'origine.
// Vitrine fermee   -> seuls les appels portant une cle d'administration valide
//                     passent ; tout le reste recoit 401.
//
// La comparaison de cle reste celle de checkAdmin (temps constant) : ce
// middleware ne reimplemente aucune comparaison.

const { vitrinePublique } = require("../helpers/vitrine");
const { checkAdmin } = require("./checkAdmin");

async function checkVitrine(req, res, next) {
    let ouvert = true;
    try {
        ouvert = await vitrinePublique();
    } catch (e) {
        ouvert = true;
    }
    if (ouvert) return next();
    return checkAdmin(req, res, next);
}

module.exports = { checkVitrine };

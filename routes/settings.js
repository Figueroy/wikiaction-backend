"use strict";

// Reglages publics : ce que le SPA a besoin de savoir au demarrage, et rien
// d'autre. Un seul booleen, aucune donnee de contenu, aucune cle.

const express = require("express");
const router = express.Router();
const { vitrinePublique } = require("../helpers/vitrine");

/**
 * GET /settings/public
 * { vitrine_publique: true|false }
 */
router.get("/public", async (req, res) => {
    let ouvert = true;
    try {
        ouvert = await vitrinePublique();
    } catch (e) {
        ouvert = true;
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({ vitrine_publique: ouvert });
});

module.exports = router;

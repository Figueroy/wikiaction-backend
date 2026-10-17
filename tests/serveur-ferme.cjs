"use strict";

// Serveur de test avec la vitrine FORCEE FERMEE, sans base de donnees.
//
//   node tests/serveur-ferme.cjs [port]
//
// Sert a verifier le cablage reel du verrou : les cinq routes qui exposent
// l'ensemble du site doivent repondre 401 sans cle et normalement avec la cle.
// helpers/vitrine est remplace par un double avant le chargement de index.js.

const path = require("path");

const cheminVitrine = require.resolve("../helpers/vitrine");
require.cache[cheminVitrine] = {
    id: cheminVitrine,
    filename: cheminVitrine,
    loaded: true,
    exports: {
        CLE_VITRINE: "vitrine_publique",
        vitrinePublique: async () => false,
        etatVitrine: async () => ({ vitrine_publique: false, maj_le: null, maj_par: null }),
        journalVitrine: async () => [],
        ecrire: async () => {},
        assurerTables: async () => {},
    },
};

process.env.PORT = process.argv[2] || "3112";
process.env.NODE_ENV = process.env.NODE_ENV || "production";
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgres://u:p@127.0.0.1:5432/x";

require(path.join(__dirname, "..", "index.js"));

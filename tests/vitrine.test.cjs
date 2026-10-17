"use strict";

// Test local du verrou de vitrine (aucune base de donnees requise : le module
// helpers/vitrine est remplace par un double).
//
//   node tests/vitrine.test.cjs
//
// Verifie aussi que la cle d'administration du fichier de secrets correspond
// bien a l'empreinte enregistree dans middleware/checkAdmin.js, sans jamais
// afficher la cle.

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");

let echecs = 0;
function verifier(intitule, condition) {
    console.log((condition ? "  ok   " : "  ECHEC") + " " + intitule);
    if (!condition) echecs++;
}

// --- 1. La cle du fichier de secrets correspond-elle a l'empreinte du depot ?
const sha256 = (v) => crypto.createHash("sha256").update(String(v), "utf8").digest("hex");
const empreinteDepot = require("../middleware/checkAdmin").ADMIN_KEY_HASH
    || (() => {
        const src = fs.readFileSync(path.join(__dirname, "..", "middleware", "checkAdmin.js"), "utf8");
        return (src.match(/"([0-9a-f]{64})"/) || [])[1];
    })();

const cheminsCle = [
    path.join(os.homedir(), ".hermes", "secrets", "wikiaction_admin_key.txt"),
    path.join(__dirname, "..", "secrets", "wikiaction_admin_key.txt"),
];
let cle = null;
for (const c of cheminsCle) {
    if (!fs.existsSync(c)) continue;
    // Regle sure : premiere ligne de 16 a 128 caracteres, sans espace, sans #.
    const candidates = fs
        .readFileSync(c, "utf8")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.length >= 16 && l.length <= 128 && !/\s/.test(l) && !l.startsWith("#"));
    if (candidates.length) {
        cle = candidates[0];
        break;
    }
}
console.log("--- cle d'administration ---");
if (cle) {
    verifier("la cle du fichier correspond a l'empreinte du depot", sha256(cle) === empreinteDepot);
} else {
    console.log("  ignore  fichier de cle absent sur cette machine (controle du couple cle/empreinte saute)");
}

// --- 2. Comportement du middleware, vitrine ouverte puis fermee.
const cheminVitrine = require.resolve("../helpers/vitrine");

function chargerCheckVitrine(ouvert) {
    delete require.cache[cheminVitrine];
    delete require.cache[require.resolve("../middleware/checkVitrine")];
    require.cache[cheminVitrine] = {
        id: cheminVitrine,
        filename: cheminVitrine,
        loaded: true,
        exports: {
            vitrinePublique: async () => ouvert,
            CLE_VITRINE: "vitrine_publique",
            etatVitrine: async () => ({}),
            journalVitrine: async () => [],
            ecrire: async () => {},
            assurerTables: async () => {},
        },
    };
    return require("../middleware/checkVitrine").checkVitrine;
}

function fauxEchange(headers) {
    const reponse = {
        code: null,
        corps: null,
        status(c) {
            this.code = c;
            return this;
        },
        json(o) {
            this.corps = o;
            return this;
        },
    };
    return { req: { headers: headers || {}, query: {}, ip: "127.0.0.1" }, res: reponse };
}

(async () => {
    console.log("--- vitrine ouverte ---");
    {
        const checkVitrine = chargerCheckVitrine(true);
        const { req, res } = fauxEchange({});
        let passe = false;
        await checkVitrine(req, res, () => {
            passe = true;
        });
        verifier("un visiteur sans cle passe", passe);
        verifier("aucune reponse d'erreur", res.code === null);
    }

    console.log("--- vitrine fermee ---");
    const checkVitrine = chargerCheckVitrine(false);
    {
        const { req, res } = fauxEchange({});
        let passe = false;
        await checkVitrine(req, res, () => {
            passe = true;
        });
        verifier("sans cle : refuse", !passe && res.code === 401);
    }
    {
        const { req, res } = fauxEchange({ "x-admin-key": "cle-bidon-000000000000" });
        let passe = false;
        await checkVitrine(req, res, () => {
            passe = true;
        });
        verifier("mauvaise cle : refuse", !passe && res.code === 401);
    }
    if (cle) {
        const { req, res } = fauxEchange({ "x-admin-key": cle });
        let passe = false;
        await checkVitrine(req, res, () => {
            passe = true;
        });
        verifier("bonne cle : passe", passe && res.code === null);
    }

    console.log(echecs === 0 ? "\nTout est vert." : `\n${echecs} echec(s).`);
    process.exit(echecs === 0 ? 0 : 1);
})();

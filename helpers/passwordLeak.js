// Verification des mots de passe fuités, par la base "Have I Been Pwned".
//
// Methode k-anonymat : on n'envoie JAMAIS le mot de passe, ni son empreinte
// complete. On envoie les 5 premiers caracteres de son SHA-1, et l'API renvoie
// tous les suffixes connus commencant par ce prefixe ; la comparaison se fait
// en local. Le service ne peut donc pas savoir quel mot de passe est verifie.
//
// ⛔ En cas d'indisponibilite de l'API, on NE BLOQUE PAS (fail-open) : refuser
// toutes les inscriptions et tous les changements de mot de passe parce qu'un
// service tiers est en panne serait pire que le risque couvert. L'echec est
// consigne pour etre visible.
const crypto = require("crypto");
const https = require("https");

const HOTE = "api.pwnedpasswords.com";
const DELAI_MS = 4000;

function sha1Hex(texte) {
    return crypto.createHash("sha1").update(texte, "utf8").digest("hex").toUpperCase();
}

function lirePlage(prefixe) {
    return new Promise((resolve) => {
        const req = https.request(
            {
                host: HOTE,
                path: `/range/${prefixe}`,
                method: "GET",
                headers: { "Add-Padding": "true", "User-Agent": "wikiaction" },
                timeout: DELAI_MS,
            },
            (res) => {
                if (res.statusCode !== 200) {
                    res.resume();
                    return resolve(null);
                }
                let corps = "";
                res.on("data", (c) => (corps += c));
                res.on("end", () => resolve(corps));
            }
        );
        req.on("error", () => resolve(null));
        req.on("timeout", () => {
            req.destroy();
            resolve(null);
        });
        req.end();
    });
}

/**
 * @returns {Promise<{verifie: boolean, fuite: boolean, occurrences: number}>}
 *   `verifie: false` = l'API n'a pas pu etre interrogee (on ne bloque pas).
 */
async function motDePasseFuite(motDePasse) {
    try {
        if (!motDePasse || motDePasse.length < 4) {
            return { verifie: true, fuite: false, occurrences: 0 };
        }
        const empreinte = sha1Hex(motDePasse);
        const prefixe = empreinte.slice(0, 5);
        const suffixe = empreinte.slice(5);

        const corps = await lirePlage(prefixe);
        if (corps === null) {
            console.log("[hibp] API injoignable — verification ignoree");
            return { verifie: false, fuite: false, occurrences: 0 };
        }

        for (const ligne of corps.split("\n")) {
            const [suf, compte] = ligne.trim().split(":");
            if (suf === suffixe) {
                return { verifie: true, fuite: true, occurrences: parseInt(compte, 10) || 0 };
            }
        }
        return { verifie: true, fuite: false, occurrences: 0 };
    } catch (e) {
        console.log("[hibp] erreur:", e.message);
        return { verifie: false, fuite: false, occurrences: 0 };
    }
}

module.exports = { motDePasseFuite };

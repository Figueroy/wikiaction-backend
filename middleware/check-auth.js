const jwt = require("jsonwebtoken");
const models = require("../models");
require("dotenv").config();

// Cache court de `tokenVersion`, pour ne pas ajouter une requete a CHAQUE appel
// authentifie (la messagerie, notamment, interroge souvent). 60 s est le delai
// maximal pendant lequel un jeton revoque peut encore passer — acceptable, et
// sans commune mesure avec les 30 jours de validite du jeton.
const CACHE_TTL_MS = 60 * 1000;
const cacheVersions = new Map(); // userId -> { version, expire }

function versionEnCache(userId) {
    const e = cacheVersions.get(String(userId));
    if (e && e.expire > Date.now()) return e.version;
    return undefined;
}

function memoriserVersion(userId, version) {
    cacheVersions.set(String(userId), { version, expire: Date.now() + CACHE_TTL_MS });
    // Borne la taille du cache (les ids sont peu nombreux, mais soyons prudents).
    if (cacheVersions.size > 5000) cacheVersions.clear();
}

async function checkAuth(req, res, next) {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) {
        return res.status(401).json({ message: "Unauthorized: No token provided" });
    }

    let decodedToken;
    try {
        decodedToken = jwt.verify(token, process.env.JWTKEY);
    } catch (error) {
        return res.status(401).json({ message: "Invalid or expired token" });
    }

    // ⛔ Invalidation de session : un jeton emis AVANT un changement de mot de
    // passe ou de courriel porte une version perimee et doit etre refuse, sinon
    // l'ancien proprietaire garde l'acces pendant 30 jours.
    try {
        let version = versionEnCache(decodedToken.id);
        if (version === undefined) {
            const user = await models.User.findByPk(decodedToken.id, {
                attributes: ["id", "tokenVersion"],
            });
            if (!user) {
                return res.status(401).json({ message: "Invalid or expired token" });
            }
            version = user.tokenVersion || 0;
            memoriserVersion(decodedToken.id, version);
        }
        if (version !== (decodedToken.tv || 0)) {
            return res.status(401).json({
                message: "Session expiree, veuillez vous reconnecter",
            });
        }
    } catch (e) {
        // Base injoignable : ne pas deconnecter tout le monde pour un incident
        // transitoire. L'echec est consigne.
        console.log("[auth] verification de version impossible:", e.message);
    }

    req.user = decodedToken;
    next();
}

module.exports = { checkAuth };

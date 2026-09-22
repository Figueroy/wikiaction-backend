"use strict";

// Garde-fou de la page de pilotage.
// La cle en clair n'est stockee nulle part dans le depot : on compare l'empreinte
// SHA-256 de l'en-tete x-admin-key a la constante ci-dessous (ou a la variable
// d'environnement ADMIN_KEY_HASH, qui permet de changer la cle sans redeployer).

const crypto = require("crypto");

const ADMIN_KEY_HASH =
    process.env.ADMIN_KEY_HASH ||
    "8ae35c1e0adb082afb5a341d26747991a4e87bc522bc42f316a506a3b6b7bb51";

function sha256(value) {
    return crypto.createHash("sha256").update(String(value), "utf8").digest("hex");
}

function checkAdmin(req, res, next) {
    const provided = req.headers["x-admin-key"] || req.query.key || "";
    if (!provided) {
        return res.status(401).json({ error: "Cle d'administration requise." });
    }
    const a = Buffer.from(sha256(provided), "utf8");
    const b = Buffer.from(ADMIN_KEY_HASH, "utf8");
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(401).json({ error: "Cle d'administration invalide." });
    }
    next();
}

module.exports = { checkAdmin };
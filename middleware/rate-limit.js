// Limitation des tentatives.
//
// Protege les points d'entree NON authentifies (connexion, inscription, envoi
// et verification d'un code de reinitialisation) et l'engagement, qui
// permettent tous d'eprouver des identifiants ou d'ecrire en masse.
//
// ⛔ Ne pas retirer `app.set("trust proxy", 1)` dans index.js : sans lui,
// derriere le proxy de Railway, `req.ip` vaut l'adresse interne du proxy pour
// tout le monde et TOUS les visiteurs partagent le meme compteur.
const rateLimit = require("express-rate-limit");

const json = (msg) => ({ message: msg });

// Connexion : seuls les ECHECS comptent (skipSuccessfulRequests), pour qu'un
// usage legitime ne se bloque jamais lui-meme.
const logInLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: json("Trop de tentatives de connexion. Reessayez dans 15 minutes."),
});

// Inscription : freine la creation massive de comptes.
const signUpLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: json("Trop de comptes crees depuis cette adresse. Reessayez plus tard."),
});

// Envoi d'un code de reinitialisation (par adresse email visee en plus de l'IP,
// voir otpSendLimiterParEmail) : empeche le spam de courriels.
const forgotPasswordLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: json("Trop de demandes de code. Reessayez dans une heure."),
});

// Verification d'un code : un code a 6 chiffres se devine par force brute sans
// cette limite (1 000 000 de combinaisons, triviales en quelques minutes).
const otpVerifyLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: json("Trop de tentatives de code. Reessayez dans 15 minutes."),
});

// Engagement : empeche le remplissage automatise des seuils.
const engagementLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: json("Trop d'engagements en peu de temps. Reessayez dans quelques minutes."),
});

// Confirmation d'adresse : le jeton fait 64 caracteres hexadecimales (non
// devinable), la limite n'est donc qu'un garde-fou anti-abus. Volontairement
// large : plusieurs personnes peuvent partager une meme adresse IP.
const verifyEmailLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: json("Trop de tentatives de confirmation. Reessayez dans quelques minutes."),
});

module.exports = {
    logInLimiter,
    signUpLimiter,
    forgotPasswordLimiter,
    otpVerifyLimiter,
    engagementLimiter,
    verifyEmailLimiter,
};

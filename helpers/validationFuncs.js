// Validation functions
const validateUsername = (username) => {
    return username.trim().length >= 2; // At least 2 characters
};

const validateEmail = (email) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
};

const validatePassword = (password) => {
    // Longueur minimale uniquement. Deux raisons :
    // 1. L'ancienne regex n'acceptait que 7 symboles (@ $ ! % * ? &) et REFUSAIT donc
    //    # _ - . ; l'espace, les accents... ce qui bloquait les mots de passe generes
    //    par les gestionnaires de mots de passe.
    // 2. Le NIST (SP 800-63B) recommande de ne PAS imposer de regles de composition :
    //    elles n'apportent pas de securite reelle et poussent a des schemas previsibles.
    // Tous les caracteres sont desormais acceptes (espaces, accents, unicode inclus).
    if (typeof password !== 'string') return false;
    return password.length >= 8;
};

const validateLanguage = (language) => {
    if (language == "en") return true;
    else if (language == "fr") return true;
    else return false;
};

module.exports = {
    validateEmail,
    validatePassword,
    validateUsername,
    validateLanguage,
};

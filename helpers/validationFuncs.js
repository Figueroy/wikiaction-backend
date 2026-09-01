// Validation functions
const validateUsername = (username) => {
    return username.trim().length >= 2; // At least 2 characters
};

const validateEmail = (email) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
};

const validatePassword = (password) => {
    // At least 8 characters, 1 uppercase, 1 lowercase, 1 number, 1 special character
    const passwordRegex =
        /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
    return passwordRegex.test(password);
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

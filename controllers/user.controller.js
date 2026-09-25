const models = require("../models");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { aggregateProjectProgress } = require("../utils/projectThreshold");
const { modeDemo, inclureSimules } = require("../helpers/demoMode");
const { motDePasseFuite } = require("../helpers/passwordLeak");
const {
    validateEmail,
    validateUsername,
    validatePassword,
    validateLanguage,
} = require("../helpers/validationFuncs");
require("dotenv").config();
const {
    sendOTPEmail,
    sendAccountCreationConfirmationEmail,
    sendAccountUpdateConfirmationEmail,
    sendAccountDeletionConfirmationEmail,
    sendEmailVerificationEmail,
    sendEmailChangeConfirmationEmail,
    sendNewAddressConfirmationEmail,
} = require("../helpers/emailService");

// Duree de vie des liens de confirmation.
const DUREE_VERIF_INSCRIPTION_MS = 7 * 24 * 60 * 60 * 1000; // 7 jours
const DUREE_VERIF_CHANGEMENT_MS = 24 * 60 * 60 * 1000;      // 24 heures

function nouveauJeton() {
    return crypto.randomBytes(32).toString("hex");
}

// Message unique pour un mot de passe retrouve dans une fuite publique.
const MSG_MOT_DE_PASSE_FUITE =
    "Ce mot de passe apparait dans des fuites de donnees publiques. Choisissez-en un autre.";

// Nombre maximal de verifications ratees pour un meme code de reinitialisation.
// Un code a 6 chiffres n'a que 1 000 000 de valeurs : sans plafond, il se
// devine en quelques minutes malgre le delai d'expiration.
const MAX_OTP_ATTEMPTS = 5;

// Trace une connexion. Ne doit JAMAIS faire echouer une connexion :
// toute erreur est consignee puis ignoree.
async function enregistrerConnexion(req, { userId, email, methode }) {
    try {
        const entete = req.headers || {};
        const brut = String(entete["x-forwarded-for"] || req.ip || "");
        await models.LoginEvent.create({
            userId,
            email: email || null,
            methode: methode || "mot-de-passe",
            ip: brut.split(",")[0].trim().slice(0, 60) || null,
            agent: String(entete["user-agent"] || "").slice(0, 400) || null,
        });
    } catch (e) {
        console.log("[connexion] non enregistree:", e.message);
    }
}

async function signUp(req, res) {
    try {
        // Extract and normalize user input
        const {
            username,
            email: rawEmail,
            password: plainTextPwd,
            language,
            postalCode,
        } = req.body;
        const email = rawEmail?.toLowerCase(); // normalize email

        if (!username || !email || !plainTextPwd || !language) {
            return res
                .status(400)
                .json({ message: "Missing user information fields" });
        }

        // Validation functions
        if (!validateUsername(username)) {
            return res
                .status(400)
                .json({ message: "Username must have at least 2 characters" });
        }

        if (!validateEmail(email)) {
            return res
                .status(400)
                .json({ message: "Please enter a valid email address" });
        }

        if (!validatePassword(plainTextPwd)) {
            return res.status(400).json({
                message:
                    "Password must be at least 8 characters long",
            });
        }

        // Refus des mots de passe deja presents dans des fuites publiques.
        const fuite = await motDePasseFuite(plainTextPwd);
        if (fuite.fuite) {
            return res.status(400).json({ message: MSG_MOT_DE_PASSE_FUITE });
        }

        if (!validateLanguage(language)) {
            return res.status(400).json({
                message: "Wrong input detected for language preference",
            });
        }

        // Check for duplicate email and username
        const existingUser = await models.User.findOne({ where: { email } });
        if (existingUser) {
            return res.status(400).json({ message: "Email already in use" });
        }

        const existingUsername = await models.User.findOne({
            where: { username },
        });
        if (existingUsername) {
            return res.status(400).json({ message: "Username already taken" });
        }

        // Hash password
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(plainTextPwd, salt);

        // Create new user
        // ⛔ isBot n'est JAMAIS lu depuis req.body : le statut bot exempte du
        // garde-fou « engagez-vous d'abord » (createProject) et ne doit pas
        // pouvoir etre auto-attribue par une inscription publique. Il est
        // accorde uniquement par un script d'administration.
        // ⛔ emailVerified part a false : l'adresse n'est prouvee que par le
        // lien envoye ci-dessous. En attendant, les engagements sont enregistres
        // mais ne comptent pas dans les seuils.
        const jetonVerification = nouveauJeton();
        const newUser = await models.User.create({
            username,
            email, // already normalized
            password: hashedPassword,
            language,
            postalCode: postalCode || null,
            isBot: false,
            emailVerified: false,
            emailVerifyToken: jetonVerification,
            emailVerifyExpiresAt: new Date(Date.now() + DUREE_VERIF_INSCRIPTION_MS),
        });

        // Generate JWT with user ID
        const token = jwt.sign(
            {
                id: newUser.id,
                username: newUser.username,
                email: newUser.email,
                isBot: newUser.isBot,
                tv: newUser.tokenVersion || 0,
            },
            process.env.JWTKEY,
            { expiresIn: "30d" }
        );

        // Lien de confirmation = preuve d'adresse (et non un simple accuse de reception).
        await sendEmailVerificationEmail(
            newUser.email,
            newUser.username,
            newUser.language,
            jetonVerification
        );

        await enregistrerConnexion(req, {
            userId: newUser.id,
            email: newUser.email,
            methode: "creation",
        });

        return res.status(201).json({
            message: "User created successfully",
            user: {
                id: newUser.id,
                username: newUser.username,
                email: newUser.email,
                language: newUser.language,
                postalCode: newUser.postalCode,
            },
            token,
        });
    } catch (error) {
        console.log(error);
        return res
            .status(500)
            .json({ message: error.message || "Internal Server Error" });
    }
}

async function logIn(req, res) {
    try {
        // Extract and normalize user input
        const { email: rawEmail, password: plainTextPwd } = req.body;
        const email = rawEmail?.toLowerCase();

        if (!email || !plainTextPwd) {
            console.log("email or password is missing");
            return res
                .status(400)
                .json({ message: "Missing email or password" });
        }

        if (!validateEmail(email)) {
            console.log("Please enter a valid email address");
            return res
                .status(400)
                .json({ message: "Please enter a valid email address" });
        }

        // Find user in database (email should be stored in lowercase)
        const user = await models.User.findOne({ where: { email } });
        if (!user) {
            console.log("No user found with this email");
            return res
                .status(400)
                .json({ message: "No user found with this email" });
        }

        // Compare passwords
        const isMatch = await bcrypt.compare(plainTextPwd, user.password);
        if (!isMatch) {
            console.log("Invalid password");
            return res.status(400).json({ message: "Invalid password" });
        }

        // Generate JWT with user ID
        const token = jwt.sign(
            { id: user.id, username: user.username, email: user.email, isBot: user.isBot, tv: user.tokenVersion || 0 },
            process.env.JWTKEY,
            { expiresIn: "30d" }
        );

        await enregistrerConnexion(req, {
            userId: user.id,
            email: user.email,
            methode: "mot-de-passe",
        });

        return res.status(200).json({
            message: "Login successful",
            user: { id: user.id, username: user.username, email: user.email, isBot: user.isBot, emailVerified: !!user.emailVerified },
            token,
        });
    } catch (error) {
        console.log(error);
        return res
            .status(500)
            .json({ message: error.message || "Internal Server Error" });
    }
}

async function returnUserData(req, res) {
    try {
        const { id, username, email } = req.user || {};

        // Ensure all required fields are present in decoded token
        if (!id || !username || !email) {
            return res.status(400).json({
                message: "Invalid token: Missing user fields",
            });
        }

        // Fetch from DB using all three fields
        const user = await models.User.findOne({
            where: {
                id,
                username,
                email,
            },
        });

        if (!user) {
            return res.status(404).json({
                message: "User not found with matching token data",
            });
        }

        // Send user data
        return res.status(200).json({
            message: "User data retrieved",
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                language: user.language,
                postalCode: user.postalCode,
                isBot: user.isBot,
                emailVerified: !!user.emailVerified,
                credibilityScore: user.credibilityScore || 1.0,
            },
        });
    } catch (error) {
        return res.status(500).json({
            message: error.message || "Internal Server Error",
        });
    }
}

async function deleteUser(req, res) {
    try {
        // Extract user input
        const { id, email } = req.body;
        if (!id || !email) {
            return res.status(400).json({ message: "Missing id or email" });
        }

        // ⛔ Suppression de compte : jeton obligatoire (checkAuth) ET le compte
        // doit etre celui du porteur du jeton. Sans ce controle, un simple
        // couple (id, email) suffisait a detruire un compte et tous ses projets.
        if (Number(req.user.id) !== Number(id)) {
            return res.status(403).json({ message: "Forbidden" });
        }

        if (!validateEmail(email)) {
            return res
                .status(400)
                .json({ message: "Please enter a valid email address" });
        }

        // Find user in database
        const user = await models.User.findOne({ where: { id, email } });
        if (!user) {
            return res
                .status(400)
                .json({ message: "No user found with this id and email" });
        }

        // Find all projects associated with the user
        const projects = await models.Project.findAll({
            where: { userId: id },
            attributes: ["id"], // We only need the project IDs
        });

        const projectIds = projects.map((project) => project.id);

        // If there are projects, delete related actions and user actions
        if (projectIds.length > 0) {
            const actions = await models.Action.findAll({
                where: { projectId: projectIds },
                attributes: ["id"],
            });

            const actionIds = actions.map((action) => action.id);

            if (actionIds.length > 0) {
                await models.UserAction.destroy({
                    where: { actionId: actionIds },
                });
            }

            await models.Action.destroy({ where: { projectId: projectIds } });
            await models.Post.destroy({ where: { projectId: projectIds } });
            await models.Project.destroy({ where: { id: projectIds } });
        }

        // Delete all UserActions where this user is referenced
        await models.UserAction.destroy({ where: { userId: id } });

        // Delete all UserPosts where this user is referenced (approvals)
        await models.UserPost.destroy({ where: { userId: id } });

        // Delete all posts created by this user
        await models.Post.destroy({ where: { userId: id } });

        // Finally, delete the user
        try {
            await user.destroy();
        } catch (error) {
            console.error("Error deleting user:", error);
            return res.status(500).json({ message: "Error deleting user" });
        }
        // send an email to this user confirming the deletion of their acct
        await sendAccountDeletionConfirmationEmail(
            user.email,
            user.username,
            user.language
        );

        // Return success response
        return res.status(200).json({
            message: "User and all related data deleted successfully",
            deletedUser: { id: user.id, email: user.email },
            deletedProjectsCount: projectIds.length,
        });
    } catch (error) {
        console.error("Error in deleteUser:", error);
        return res
            .status(500)
            .json({ message: error.message || "Internal Server Error" });
    }
}

async function resetUsername(req, res) {
    try {
        // Extract user input
        const { id, email, username } = req.body;

        if (!id || !email || !username) {
            return res
                .status(400)
                .json({ message: "Missing user information fields" });
        }

        // ⛔ Changement de pseudo : jeton obligatoire ET compte personnel.
        if (Number(req.user.id) !== Number(id)) {
            return res.status(403).json({ message: "Forbidden" });
        }

        if (!validateUsername(username)) {
            return res
                .status(400)
                .json({ message: "Username must have at least 2 characters" });
        }

        if (!validateEmail(email)) {
            return res
                .status(400)
                .json({ message: "Please enter a valid email address" });
        }

        // find by primary key that is Id:
        const user = await models.User.findOne({ where: { id, email } });

        // Update the user with the new hashed password
        await user.update({ username: username });

        // find the updated user:
        const updatedUser = await models.User.findOne({
            where: { id, email, username },
        });

        // send email to the user confirming account information update
        await sendAccountUpdateConfirmationEmail(
            updatedUser.email,
            updatedUser.username,
            updatedUser.language
        );

        // Generate JWT with user ID
        const token = jwt.sign(
            {
                id: updatedUser.id,
                username: updatedUser.username,
                email: updatedUser.email,
                isBot: updatedUser.isBot,
            },
            process.env.JWTKEY,
            { expiresIn: "30d" }
        );

        return res.status(200).json({
            message: "Username updated successfully",
            user: {
                id: updatedUser.id,
                username: updatedUser.username,
                email: updatedUser.email,
                isBot: updatedUser.isBot,
            },
            token,
        });
    } catch (error) {
        return res
            .status(500)
            .json({ message: error.message || "Internal Server Error" });
    }
}
async function resetLanguage(req, res) {
    try {
        // Extract user input
        const { id, email, language } = req.body;

        if (!id || !email || !language) {
            return res
                .status(400)
                .json({ message: "Missing user information fields" });
        }

        // ⛔ Changement de langue : jeton obligatoire ET compte personnel.
        if (Number(req.user.id) !== Number(id)) {
            return res.status(403).json({ message: "Forbidden" });
        }

        if (!validateEmail(email)) {
            return res
                .status(400)
                .json({ message: "Please enter a valid email address" });
        }

        if (!validateLanguage(language)) {
            return res.status(400).json({
                message: "wrong input detected for language prefference",
            });
        }

        // find by primary key that is Id:
        const user = await models.User.findOne({ where: { id, email } });

        // Update the user with the new hashed password
        await user.update({ language: language });

        // find the updated user:
        const updatedUser = await models.User.findOne({
            where: { id, email, language },
        });

        // send email to the user confirming account information update
        await sendAccountUpdateConfirmationEmail(
            updatedUser.email,
            updatedUser.username,
            updatedUser.language
        );

        return res.status(200).json({
            message: "language updated successfully",
            user: {
                id: updatedUser.id,
                email: updatedUser.email,
                language: updatedUser.language,
            },
        });
    } catch (error) {
        return res
            .status(500)
            .json({ message: error.message || "Internal Server Error" });
    }
}

async function resetPasswordNoOTP(req, res) {
    try {
        // Extract user input
        const { id, email, oldPassword, newPassword } = req.body;

        if (!id || !email || !oldPassword || !newPassword) {
            return res
                .status(400)
                .json({ message: "Missing user information fields" });
        }

        // ⛔ Jeton obligatoire ET compte personnel (en plus de l'ancien mot de passe).
        if (Number(req.user.id) !== Number(id)) {
            return res.status(403).json({ message: "Forbidden" });
        }

        // find by primary key that is Id:
        const user = await models.User.findOne({ where: { id, email } });

        // Compare old passwords
        const isMatch = await bcrypt.compare(oldPassword, user.password);
        if (!isMatch) {
            return res.status(400).json({ message: "Invalid old password" });
        }

        if (!validatePassword(newPassword)) {
            return res.status(400).json({
                message:
                    "Password must be at least 8 characters long",
            });
        }

        const fuite = await motDePasseFuite(newPassword);
        if (fuite.fuite) {
            return res.status(400).json({ message: MSG_MOT_DE_PASSE_FUITE });
        }

        // Hash new password
        const salt = await bcrypt.genSalt(10);
        const newHashedPassword = await bcrypt.hash(newPassword, salt);

        // Update the user with the new hashed password
        // ⛔ tokenVersion++ : les sessions ouvertes ailleurs cessent d'etre valides.
        await user.update({
            password: newHashedPassword,
            tokenVersion: (user.tokenVersion || 0) + 1,
        });

        // send email to the user confirming account information update
        await sendAccountUpdateConfirmationEmail(
            user.email,
            user.username,
            user.language
        );

        // find the updated user:
        const updatedUser = await models.User.findOne({
            where: { id, email },
        });

        // Generate JWT with user ID
        const token = jwt.sign(
            {
                id: updatedUser.id,
                username: updatedUser.username,
                email: updatedUser.email,
                isBot: updatedUser.isBot,
            },
            process.env.JWTKEY,
            { expiresIn: "30d" }
        );

        return res.status(200).json({
            message: "Password updated successfully",
            user: {
                id: updatedUser.id,
                username: updatedUser.username,
                email: updatedUser.email,
                isBot: updatedUser.isBot,
            },
            token,
        });
    } catch (error) {
        return res
            .status(500)
            .json({ message: error.message || "Internal Server Error" });
    }
}

async function forgotPassword(req, res) {
    try {
        const { email } = req.body;

        if (!email || !validateEmail(email)) {
            return res.status(400).json({ message: "Invalid email format" });
        }

        // Check if the email exists in the database.
        const user = await models.User.findOne({ where: { email } });

        if (!user) {
            return res
                .status(400)
                .json({ message: "No user with this email in the Database" });
        }

        // Now call the helper function to send the OTP to the user via email and
        // compare it back here;
        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        // Also send the user.language attribute here and we're set:
        const sentOTP = await sendOTPEmail(email, otp, user.language);
        const expiryTime = new Date(Date.now() + 5 * 60 * 1000);
        // now update the user with the OTP
        const updatedRows = await models.User.update(
            {
                otp: sentOTP,
                otpExpiresAt: expiryTime,
                otpAttempts: 0, // nouveau code = compteur remis a zero
            },
            { where: { email } }
        );

        return res.status(200).json({
            message: "OTP sent to provided email",
            updatedRows,
        });
    } catch (error) {
        return res.status(500).json({ message: "Internal Server Error" });
    }
}

async function checkOTP(req, res) {
    try {
        const { email, otp } = req.body;

        // Validate input
        if (!email || !otp) {
            return res.status(400).json({ message: "All fields are required" });
        }

        if (!validateEmail(email)) {
            return res
                .status(400)
                .json({ message: "Please enter a valid email address" });
        }

        const user = await models.User.findOne({ where: { email } });

        // ⛔ Plafond d'essais atteint : le code en cours est brule.
        if (user && (user.otpAttempts || 0) >= MAX_OTP_ATTEMPTS) {
            return res.status(429).json({
                message: "Trop de tentatives de code. Demandez un nouveau code.",
            });
        }

        if (!user || user.otp !== otp) {
            if (user) await user.update({ otpAttempts: (user.otpAttempts || 0) + 1 });
            return res.status(400).json({ message: "Invalid OTP" });
        }

        // Also check if the OTP has expired
        if (user.otpExpiresAt && new Date() > user.otpExpiresAt) {
            return res.status(400).json({ message: "OTP has expired" });
        }

        // Code correct : le compteur repart de zero.
        if (user.otpAttempts) await user.update({ otpAttempts: 0 });

        return res.status(200).json({ message: "OTP looks legit" });
    } catch (error) {
        return res.status(500).json({ message: "Internal Server Error" });
    }
}

async function resetPassword(req, res) {
    try {
        const { email, otp, newPassword } = req.body;

        // Validate input
        if (!email || !otp || !newPassword) {
            return res.status(400).json({ message: "All fields are required" });
        }

        if (!validateEmail(email)) {
            return res
                .status(400)
                .json({ message: "Please enter a valid email address" });
        }

        if (!validatePassword(newPassword)) {
            return res.status(400).json({
                message:
                    "Password must be at least 8 characters long",
            });
        }

        // Find user in database
        const user = await models.User.findOne({ where: { email } });
        if (!user) {
            return res
                .status(400)
                .json({ message: "No user found with this email" });
        }

        // ⛔ Plafond d'essais + expiration. Le delai d'expiration n'etait PAS
        // verifie ici : un code perime restait utilisable indefiniment.
        if ((user.otpAttempts || 0) >= MAX_OTP_ATTEMPTS) {
            return res.status(429).json({
                message: "Trop de tentatives de code. Demandez un nouveau code.",
            });
        }
        if (otp !== user.otp) {
            await user.update({ otpAttempts: (user.otpAttempts || 0) + 1 });
            return res.status(400).json({ message: "Invalid OTP" });
        }
        if (user.otpExpiresAt && new Date() > user.otpExpiresAt) {
            return res.status(400).json({ message: "OTP has expired" });
        }

        const fuite = await motDePasseFuite(newPassword);
        if (fuite.fuite) {
            return res.status(400).json({ message: MSG_MOT_DE_PASSE_FUITE });
        }

        // Hash new password
        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(newPassword, salt);

        // Update password — ⛔ tokenVersion++ : les sessions ouvertes avec
        // l'ancien mot de passe cessent d'etre valides.
        await user.update({ password: hashedPassword, tokenVersion: (user.tokenVersion || 0) + 1 });

        // send email to the user confirming account information update
        await sendAccountUpdateConfirmationEmail(
            user.email,
            user.username,
            user.language
        );

        return res.status(200).json({ message: "Password reset successfully" });
    } catch (error) {
        return res.status(500).json({ message: "Internal Server Error" });
    }
}

// Confirme une adresse courriel a partir du lien envoye par courriel.
//
// Le meme point d'entree sert aux deux cas :
//  - inscription : le jeton prouve l'adresse -> emailVerified = true
//  - changement d'adresse : `pendingEmail` est renseigne -> on applique la
//    nouvelle adresse, et on incremente tokenVersion (les sessions ouvertes
//    avec l'ancienne adresse cessent d'etre valides).
// Pas de jeton d'authentification ici : c'est le jeton recu par courriel qui
// fait foi, et il n'est utilisable qu'une fois.
async function verifyEmail(req, res) {
    try {
        const { token } = req.body;
        if (!token) {
            return res.status(400).json({ message: "Missing token" });
        }

        // ⛔ Trois jetons DISTINCTS, dans cet ordre :
        //   1. emailVerifyToken   -> verification de l'adresse a l'inscription
        //   2. emailChangeToken   -> changement d'adresse, etape 1 (lien recu a l'ANCIENNE adresse)
        //   3. pendingEmailToken  -> changement d'adresse, etape 2 (lien recu a la NOUVELLE adresse)
        // L'adresse ne change qu'a l'etape 3 : declarer une adresse qu'on ne
        // possede pas ne suffit donc plus a la faire enregistrer comme verifiee.

        // --- 1. Verification d'adresse a l'inscription ---
        const parInscription = await models.User.findOne({ where: { emailVerifyToken: token } });
        if (parInscription) {
            if (parInscription.emailVerifyExpiresAt && new Date() > parInscription.emailVerifyExpiresAt) {
                return res.status(400).json({ message: "Lien expire. Demandez-en un nouveau." });
            }
            await parInscription.update({
                emailVerified: true,
                emailVerifyToken: null,
                emailVerifyExpiresAt: null,
            });
            return res.status(200).json({
                message: "Adresse courriel confirmee",
                emailChanged: false,
                email: parInscription.email,
            });
        }

        // --- 2. Changement d'adresse, etape 1 : lien recu a l'ANCIENNE adresse ---
        const parAncienne = await models.User.findOne({ where: { emailChangeToken: token } });
        if (parAncienne) {
            if (parAncienne.emailChangeTokenExpiresAt && new Date() > parAncienne.emailChangeTokenExpiresAt) {
                return res.status(400).json({ message: "Lien expire. Refaites la demande." });
            }
            const nouvelle = parAncienne.pendingEmail;
            if (!nouvelle) {
                await parAncienne.update({ emailChangeToken: null, emailChangeTokenExpiresAt: null });
                return res.status(400).json({ message: "Aucun changement d'adresse en attente" });
            }
            // L'ancienne adresse est confirmee : on envoie le SECOND lien a la
            // nouvelle adresse. `email` n'est TOUJOURS pas modifie.
            const jetonNouvelle = nouveauJeton();
            await parAncienne.update({
                emailChangeToken: null,
                emailChangeTokenExpiresAt: null,
                pendingEmailToken: jetonNouvelle,
                pendingEmailTokenExpiresAt: new Date(Date.now() + DUREE_VERIF_CHANGEMENT_MS),
            });
            await sendNewAddressConfirmationEmail(nouvelle, parAncienne.username, parAncienne.language, jetonNouvelle);
            return res.status(200).json({
                message: "Un second lien de confirmation a ete envoye a la nouvelle adresse",
                step: "new-address-pending",
                pendingNewEmail: nouvelle,
                emailChanged: false,
                email: parAncienne.email,
            });
        }

        // --- 3. Changement d'adresse, etape 2 : lien recu a la NOUVELLE adresse ---
        const parNouvelle = await models.User.findOne({ where: { pendingEmailToken: token } });
        if (parNouvelle) {
            if (parNouvelle.pendingEmailTokenExpiresAt && new Date() > parNouvelle.pendingEmailTokenExpiresAt) {
                return res.status(400).json({ message: "Lien expire. Refaites la demande." });
            }
            const nouvelle = parNouvelle.pendingEmail;
            if (!nouvelle) {
                await parNouvelle.update({ pendingEmailToken: null, pendingEmailTokenExpiresAt: null });
                return res.status(400).json({ message: "Aucun changement d'adresse en attente" });
            }
            // L'adresse a pu etre prise entre-temps : on revérifie avant d'ecrire.
            const dejaPrise = await models.User.findOne({ where: { email: nouvelle } });
            if (dejaPrise && Number(dejaPrise.id) !== Number(parNouvelle.id)) {
                await parNouvelle.update({
                    pendingEmail: null,
                    pendingEmailToken: null,
                    pendingEmailTokenExpiresAt: null,
                });
                return res.status(409).json({ message: "Cette adresse est deja utilisee" });
            }
            await parNouvelle.update({
                email: nouvelle,
                emailVerified: true,
                pendingEmail: null,
                pendingEmailToken: null,
                pendingEmailTokenExpiresAt: null,
                tokenVersion: (parNouvelle.tokenVersion || 0) + 1,
            });
            return res.status(200).json({
                message: "Adresse courriel modifiee et confirmee",
                emailChanged: true,
                email: nouvelle,
            });
        }

        return res.status(400).json({ message: "Lien invalide ou deja utilise" });
    } catch (error) {
        console.error("verifyEmail error:", error);
        return res.status(500).json({ message: error.message || "Internal Server Error" });
    }
}

async function getCredibility(req, res) {
    try {
        const { userId } = req.query;
        if (!userId) {
            return res.status(400).json({ message: "userId is required" });
        }
        const user = await models.User.findByPk(userId, {
            attributes: ['id', 'username', 'credibilityScore', 'isBot']
        });
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }
        return res.status(200).json({
            id: user.id,
            username: user.username,
            credibilityScore: user.credibilityScore,
            isBot: user.isBot || false || 1.0,
        });
    } catch (error) {
        console.error("getCredibility error:", error);
        return res.status(500).json({ message: error.message });
    }
}


async function getPublicProfile(req, res) {
    try {
        const { userId } = req.query;
        if (!userId) {
            return res.status(400).json({ message: "userId is required" });
        }

        // Check if requester is viewing their own profile (optional auth)
        let isOwnProfile = false;
        try {
            const token = req.headers.authorization && req.headers.authorization.split(" ")[1];
            if (token) {
                const jwt = require("jsonwebtoken");
                const decoded = jwt.verify(token, process.env.JWTKEY);
                if (decoded && String(decoded.id) === String(userId)) {
                    isOwnProfile = true;
                }
            }
        } catch (e) {
            // Token invalid or missing — treat as public view
        }

        // Get user basic info (no email, no password)
        const user = await models.User.findByPk(userId, {
            attributes: ["id", "username", "credibilityScore", "createdAt", "isBot"],
        });
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        // Projects created by this user (with actions + signers for engagement %)
        const allProjects = await models.Project.findAll({
            where: { userId },
            attributes: ["id", "title", "description", "scope", "location", "collection", "isLaunched", "isPublished", "createdAt", "thresholdAggregation"],
            include: [
                {
                    model: models.Action,
                    attributes: ["id", "title", "peopleNeeded", "actB4Threshold", "engagementUnit"],
                    include: [{
                        model: models.UserAction,
                        attributes: ["userId", "actionId", "quantity"],
                        include: [{ model: models.User, attributes: ["credibilityScore", "isBot", "emailVerified"] }]
                    }]
                }
            ],
            order: [["createdAt", "DESC"]],
        });

        // Hide drafts (isPublished === false) from public profiles
        // La progression est calculee ICI, cote serveur, selon le mode d'agregation du projet :
        // le navigateur affiche la valeur recue au lieu de la recalculer (une seule source).
        const projectsCreated = (isOwnProfile
            ? allProjects
            : allProjects.filter(p => p.isPublished !== false)
        ).map(p => {
            const j = p.toJSON();
            const mode = j.thresholdAggregation === 'toutes' ? 'toutes' : 'somme';
            const agg = aggregateProjectProgress(j.Actions, mode, { demo: inclureSimules(req) });
            j.thresholdAggregation = mode;
            j.progress = agg.progress;
            if (agg.sides.length) j.sides = agg.sides;
            return j;
        });

        // Actions signed by this user — filter based on own vs public view
        const actionsWhere = isOwnProfile
            ? { userId }  // own profile: show ALL
            : { userId, isPrivate: false };  // public view: only public

        const userActions = await models.UserAction.findAll({
            where: actionsWhere,
            attributes: ["actionId", "createdAt", "realized", "isPrivate"],
            include: [{
                model: models.Action,
                attributes: ["id", "title", "projectId"],
                include: [{
                    model: models.Project,
                    attributes: ["id", "title"],
                }]
            }]
        });

        // Deduplicate by actionId (keep first)
        const seen = new Set();
        const actionsSigned = [];
        for (const ua of userActions) {
            if (ua.Action && !seen.has(ua.actionId)) {
                seen.add(ua.actionId);
                actionsSigned.push({
                    actionId: ua.actionId,
                    actionTitle: ua.Action.title,
                    projectId: ua.Action.projectId,
                    projectTitle: ua.Action.Project ? ua.Action.Project.title : null,
                    signedAt: ua.createdAt,
                    realized: ua.realized,
                    isPrivate: ua.isPrivate || false,
                });
            }
        }

        return res.status(200).json({
            id: user.id,
            username: user.username,
                credibilityScore: user.credibilityScore || 1.0,
                isBot: user.isBot || false,
            memberSince: user.createdAt,
            isOwnProfile,
            projectsCreated,
            actionsSigned,
        });
    } catch (error) {
        console.error("getPublicProfile error:", error);
        return res.status(500).json({ message: error.message || "Internal Server Error" });
    }
}


async function updateProfile(req, res) {
    try {
        const { id } = req.user;
        const { username, email, postalCode } = req.body;

        const user = await models.User.findByPk(id);
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        const updates = {};

        // Renseigne si une demande de changement d'adresse vient d'etre enregistree
        // (elle n'est PAS appliquee tout de suite).
        let demandeChangement = null;

        if (username !== undefined) {
            if (!validateUsername(username)) {
                return res.status(400).json({ message: "Username must have at least 2 characters" });
            }
            const existingUsername = await models.User.findOne({ where: { username } });
            if (existingUsername && existingUsername.id !== user.id) {
                return res.status(400).json({ message: "Username already taken" });
            }
            updates.username = username;
        }

        // ⛔ Le changement d'adresse n'est PAS applique immediatement : un lien
        // de confirmation part vers l'ANCIENNE adresse. Tant qu'il n'est pas
        // suivi, `email` ne bouge pas — detourner une session ne suffit donc pas
        // a s'approprier le compte en changeant l'adresse.
        if (email !== undefined) {
            const normalizedEmail = email.toLowerCase();
            if (!validateEmail(normalizedEmail)) {
                return res.status(400).json({ message: "Please enter a valid email address" });
            }
            if (normalizedEmail !== (user.email || "").toLowerCase()) {
                const existingEmail = await models.User.findOne({ where: { email: normalizedEmail } });
                if (existingEmail && existingEmail.id !== user.id) {
                    return res.status(400).json({ message: "Email already in use" });
                }
                const jeton = nouveauJeton();
                updates.pendingEmail = normalizedEmail;
                // ⛔ Jeton DEDIÉ au changement d'adresse. Ne PAS reutiliser
                // `emailVerifyToken` (celui de l'inscription) : les deux parcours
                // s'ecraseraient l'un l'autre.
                updates.emailChangeToken = jeton;
                updates.emailChangeTokenExpiresAt = new Date(Date.now() + DUREE_VERIF_CHANGEMENT_MS);
                // Une demande precedente est abandonnee : son second jeton ne vaut plus.
                updates.pendingEmailToken = null;
                updates.pendingEmailTokenExpiresAt = null;
                demandeChangement = { jeton, nouvelle: normalizedEmail };
            }
        }

        if (postalCode !== undefined) {
            updates.postalCode = postalCode || null;
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({ message: "No fields to update" });
        }

        await user.update(updates);
        await user.reload();

        // Le lien part vers l'ancienne adresse, qui est encore celle du compte.
        if (demandeChangement) {
            await sendEmailChangeConfirmationEmail(
                user.email,
                user.username,
                user.language,
                demandeChangement.jeton,
                demandeChangement.nouvelle
            );
        }

        // Generate new JWT if email or username changed
        const token = jwt.sign(
            { id: user.id, username: user.username, email: user.email, tv: user.tokenVersion || 0 },
            process.env.JWTKEY,
            { expiresIn: "30d" }
        );

        return res.status(200).json({
            message: demandeChangement
                ? "Premiere confirmation envoyee a votre adresse actuelle (etape 1 sur 2)"
                : "Profile updated successfully",
            pendingEmailChange: demandeChangement ? demandeChangement.nouvelle : null,
            confirmationStep: demandeChangement ? 1 : null,
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                postalCode: user.postalCode,
                language: user.language,
            },
            token,
        });
    } catch (error) {
        console.error("updateProfile error:", error);
        return res.status(500).json({ message: error.message || "Internal Server Error" });
    }
}

async function changePassword(req, res) {
    try {
        const { id } = req.user;
        const { oldPassword, newPassword } = req.body;

        if (!oldPassword || !newPassword) {
            return res.status(400).json({ message: "Missing password fields" });
        }

        const user = await models.User.findByPk(id);
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        const isMatch = await bcrypt.compare(oldPassword, user.password);
        if (!isMatch) {
            return res.status(400).json({ message: "Invalid current password" });
        }

        if (!validatePassword(newPassword)) {
            return res.status(400).json({
                message: "Password must be at least 8 characters long",
            });
        }

        const fuite = await motDePasseFuite(newPassword);
        if (fuite.fuite) {
            return res.status(400).json({ message: MSG_MOT_DE_PASSE_FUITE });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(newPassword, salt);

        // ⛔ tokenVersion++ invalide toutes les sessions ouvertes ailleurs.
        const nouvelleVersion = (user.tokenVersion || 0) + 1;
        await user.update({ password: hashedPassword, tokenVersion: nouvelleVersion });

        // Le navigateur courant recoit un jeton a jour pour ne pas etre deconnecte.
        const token = jwt.sign(
            { id: user.id, username: user.username, email: user.email, isBot: user.isBot, tv: nouvelleVersion },
            process.env.JWTKEY,
            { expiresIn: "30d" }
        );

        return res.status(200).json({ message: "Password changed successfully", token });
    } catch (error) {
        console.error("changePassword error:", error);
        return res.status(500).json({ message: error.message || "Internal Server Error" });
    }
}

module.exports = {
    signUp,
    logIn,
    returnUserData,
    deleteUser,
    resetUsername,
    resetLanguage,
    forgotPassword,
    checkOTP,
    resetPassword,
    resetPasswordNoOTP,
    getCredibility,
    getPublicProfile,
    updateProfile,
    changePassword,
    verifyEmail,
};

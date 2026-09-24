const { v4: uuidv4 } = require("uuid"); // Import UUID generator
const models = require("../models");
const {
    sendActionCreationEmail,
    sendActionUpdateEmail,
    sendActionAlertEmail,
    sendDeletionEmail,
} = require("../helpers/emailService");

async function createAction(req, res) {
    try {
        const {
            projectId,
            title,
            contains,
            peopleNeeded,
            peopleThreshold,
            actionType,
            actionDays,
            start,
            end,
            actB4Threshold,
            actionDependance,
            allowExtraSigners,
            exceptionsToCheck,
        } = req.body;

        // getting user detail from checkauth
        const { user: userDataToken } = req;
        // need language as well as username
        const user = await models.User.findOne({
            where: { email: userDataToken.email },
        });
        if (
            !user ||
            !user.id ||
            !user.username ||
            !user.email ||
            !user.language
        ) {
            return res
                .status(400)
                .json({ message: "User information is missing" });
        }

        // Validate required fields for missing
        const requiredChecks = [
            { field: "title", check: !title.trim() },
            { field: "contains", check: !contains.trim() },
            { field: "peopleNeeded", check: !peopleNeeded > 0 },
            { field: "peopleThreshold", check: !peopleThreshold.trim() },
            { field: "actionType", check: !actionType.trim() },
            {
                field: "actionDays",
                check:
                    !exceptionsToCheck.includes("actionDays") &&
                    !actionDays.length > 0,
            },
            {
                field: "start",
                check: !exceptionsToCheck.includes("start") && !start,
            },
            { field: "end", check: !exceptionsToCheck.includes("end") && !end },
            { field: "actB4Threshold", check: !actB4Threshold.trim() },
            { field: "actionDependance", check: !actionDependance.trim() },
        ];

        for (const { field, check } of requiredChecks) {
            if (check) {
                return res.status(400).json({
                    message: `All fields are required, missing field: ${field}`,
                });
            }
        }

        // Validate Individually
        // Validate title length
        if (title.trim().length < 5) {
            return res
                .status(400)
                .json({ message: "Title must be at least 5 characters long" });
        }

        // Validate contains (action detail) length
        if (contains.trim().length < 10) {
            return res.status(400).json({
                message: "Action detail must be at least 10 characters long",
            });
        }

        // Convert peopleNeeded to an integer before using it
        const peopleNeededInt = parseInt(peopleNeeded, 10);
        if (isNaN(peopleNeededInt) || peopleNeededInt < 1) {
            return res
                .status(400)
                .json({ message: "Need at least one participant" });
        }

        if (peopleNeededInt > 1000000) {
            return res
                .status(400)
                .json({ message: "Number of people seems unreasonably high" });
        }

        // Validate peopleThreshold
        if (!peopleThreshold.trim()) {
            return res
                .status(400)
                .json({ message: "Must select a people threshold option" });
        }
        // Le seuil est compare a la somme des coefficients de credibilite des signataires
        // (weightedSigned / SUM(COALESCE(NULLIF(credibilityScore,0),1))). Il doit donc etre
        // un entier : "100%" donne NaN et l'action ne se declenche jamais. 56 actions ont ete
        // creees ainsi via la valeur par defaut du wizard.
        if (!/^[0-9]+$/.test(String(peopleThreshold).trim()) || parseInt(peopleThreshold, 10) < 1) {
            return res
                .status(400)
                .json({ message: "Le seuil doit être un nombre entier de personnes (ex. 100), pas un pourcentage" });
        }

        // Validate actionType
        if (!actionType.trim()) {
            return res
                .status(400)
                .json({ message: "Must select an action type" });
        }

        // Validate actionDays
        if (
            !exceptionsToCheck.includes("actionDays") &&
            !actionDays.length > 0
        ) {
            return res.status(400).json({ message: "Must select action Days" });
        }

        // Validate actB4Threshold
        if (!actB4Threshold.trim()) {
            return res.status(400).json({
                message: "Must select whether to act before threshold",
            });
        }

        // Validate actionDependance
        if (!actionDependance.trim()) {
            return res.status(400).json({
                message:
                    "Must select wether action can be completed independant of other actions",
            });
        }

        // Validate date format (Ensure start date is before end date)
        if (
            !exceptionsToCheck.includes("start") &&
            !exceptionsToCheck.includes("end")
        ) {
            const startDate = new Date(start);
            const endDate = new Date(end);
            if (isNaN(startDate) || isNaN(endDate) || startDate > endDate) {
                return res
                    .status(400)
                    .json({ message: "Invalid start or end date" });
            }
        }

        // Check if an EXACT match exists
        const existingAction = await models.Action.findOne({
            where: {
                projectId,
                title,
                contains,
                peopleNeeded: peopleNeededInt,
                peopleThreshold,
                actionType,
                actionDays,
                start,
                end,
                actB4Threshold,
                actionDependance,
            },
        });

        if (existingAction) {
            return res
                .status(400)
                .json({ message: "This exact action already exists" });
        }

        // create action
        const action = await models.Action.create({
            id: uuidv4(),
            projectId,
            title,
            contains,
            peopleNeeded: peopleNeededInt,
            peopleThreshold,
            actionType,
            actionDays,
            start,
            end,
            actB4Threshold,
            actionDependance,
            allowExtraSigners: allowExtraSigners || false,
        });

        // send email to user who has created the action.
        await sendActionCreationEmail(
            user.email,
            user.username,
            action.title,
            user.language,
            projectId
        );

        return res.status(201).json({
            message: "Action created successfully",
            action,
        });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}

async function updateAction(req, res) {
    try {
        const actionId = req.params.actionId;
        const {
            projectId,
            title,
            contains,
            peopleNeeded,
            peopleThreshold,
            actionType,
            actionDays,
            start,
            end,
            actB4Threshold,
            actionDependance,
            exceptionsToCheck,
        } = req.body;

        // getting user detail from checkauth
        const { user: userDataToken } = req;
        // need language as well as username
        const user = await models.User.findOne({
            where: { email: userDataToken.email },
        });
        if (
            !user ||
            !user.id ||
            !user.username ||
            !user.email ||
            !user.language
        ) {
            return res
                .status(400)
                .json({ message: "User information is missing" });
        }

        // Validate required fields for missing
        const requiredChecks = [
            { field: "title", check: !title.trim() },
            { field: "contains", check: !contains.trim() },
            {
                field: "peopleNeeded",
                check: !peopleNeeded || Number(peopleNeeded) <= 0,
            },
            { field: "peopleThreshold", check: !peopleThreshold.trim() },
            { field: "actionType", check: !actionType.trim() },
            {
                field: "actionDays",
                check:
                    !exceptionsToCheck.includes("actionDays") &&
                    (!actionDays || actionDays.length === 0),
            },
            {
                field: "start",
                check: !exceptionsToCheck.includes("start") && !start,
            },
            { field: "end", check: !exceptionsToCheck.includes("end") && !end },
            { field: "actB4Threshold", check: !actB4Threshold.trim() },
            { field: "actionDependance", check: !actionDependance.trim() },
        ];

        for (const { field, check } of requiredChecks) {
            if (check) {
                return res.status(400).json({
                    message: `All fields are required, missing field: ${field}`,
                });
            }
        }

        // Validate Individually
        // Validate title length
        if (title.trim().length < 5) {
            return res
                .status(400)
                .json({ message: "Title must be at least 5 characters long" });
        }

        // Validate contains (action detail) length
        if (contains.trim().length < 10) {
            return res.status(400).json({
                message: "Action detail must be at least 10 characters long",
            });
        }

        // Convert peopleNeeded to an integer before using it
        const peopleNeededInt = parseInt(peopleNeeded, 10);
        if (isNaN(peopleNeededInt) || peopleNeededInt < 1) {
            return res
                .status(400)
                .json({ message: "Need at least one participant" });
        }

        if (peopleNeededInt > 1000000) {
            return res
                .status(400)
                .json({ message: "Number of people seems unreasonably high" });
        }

        // Validate peopleThreshold
        if (!peopleThreshold.trim()) {
            return res
                .status(400)
                .json({ message: "Must select a people threshold option" });
        }
        // Le seuil est compare a la somme des coefficients de credibilite des signataires
        // (weightedSigned / SUM(COALESCE(NULLIF(credibilityScore,0),1))). Il doit donc etre
        // un entier : "100%" donne NaN et l'action ne se declenche jamais. 56 actions ont ete
        // creees ainsi via la valeur par defaut du wizard.
        if (!/^[0-9]+$/.test(String(peopleThreshold).trim()) || parseInt(peopleThreshold, 10) < 1) {
            return res
                .status(400)
                .json({ message: "Le seuil doit être un nombre entier de personnes (ex. 100), pas un pourcentage" });
        }

        // Validate actionType
        if (!actionType.trim()) {
            return res
                .status(400)
                .json({ message: "Must select an action type" });
        }

        // Validate actionDays
        if (
            !exceptionsToCheck.includes("actionDays") &&
            !actionDays.length > 0
        ) {
            return res.status(400).json({ message: "Must select action Days" });
        }

        // Validate actB4Threshold
        if (!actB4Threshold.trim()) {
            return res.status(400).json({
                message: "Must select whether to act before threshold",
            });
        }

        // Validate actionDependance
        if (!actionDependance.trim()) {
            return res.status(400).json({
                message:
                    "Must select wether action can be completed independant of other actions",
            });
        }

        // Validate date format (Ensure start date is before end date)
        if (
            !exceptionsToCheck.includes("start") &&
            !exceptionsToCheck.includes("end")
        ) {
            const startDate = new Date(start);
            const endDate = new Date(end);
            if (isNaN(startDate) || isNaN(endDate) || startDate > endDate) {
                return res
                    .status(400)
                    .json({ message: "Invalid start or end date" });
            }
        }

        // Check if a match exists
        const existingAction = await models.Action.findOne({
            where: {
                id: actionId,
                projectId: projectId,
            },
        });

        if (!existingAction) {
            return res.status(400).json({
                message:
                    "The action with this actionId and projectId doesnt exists",
            });
        }

        // update action
        const updatedRows = await models.Action.update(
            {
                title,
                contains,
                peopleNeeded: peopleNeededInt,
                peopleThreshold,
                actionType,
                actionDays,
                start,
                end,
                actB4Threshold,
                actionDependance,
            },
            { where: { id: actionId, projectId: projectId } }
        );

        if (updatedRows[0] === 0) {
            return res
                .status(400)
                .json({ message: "No changes made to the action" });
        }

        // fetch the updated action:
        const updatedAction = await models.Action.findOne({
            where: {
                id: actionId,
                projectId: projectId,
            },
        });

        // send email confirming update to action to user who ordered the update
        await sendActionUpdateEmail(
            user.email,
            user.username,
            updatedAction.title,
            user.language
        );

        // send email informing users signed to this action of the update
        const userActions = await models.UserAction.findAll({
            where: { actionId },
            attributes: ["userId"],
            raw: true,
        });
        const uniqueSignedUserIds = [
            ...new Set(userActions.map((ua) => ua.userId)),
        ];
        if (uniqueSignedUserIds.length > 0) {
            const signedUsers = await models.User.findAll({
                where: { id: uniqueSignedUserIds },
                raw: true,
            });

            for (const signedUser of signedUsers) {
                await sendActionAlertEmail(
                    signedUser.email,
                    signedUser.username,
                    updatedAction.title,
                    signedUser.language,
                    projectId
                );
            }
        }

        return res.status(201).json({
            message: "Action updated successfully",
            updatedAction,
        });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ message: error.message });
    }
}

async function deleteAction(req, res) {
    try {
        const { projectId, actionId } = req.query; // Get query params
        // getting user detail from checkauth
        const { user: userDataToken } = req;
        // need language as well as username
        const user = await models.User.findOne({
            where: { email: userDataToken.email },
        });
        if (
            !user ||
            !user.id ||
            !user.username ||
            !user.email ||
            !user.language
        ) {
            return res
                .status(400)
                .json({ message: "User information is missing" });
        }

        if (!projectId || !actionId) {
            return res
                .status(400)
                .json({ message: "Missing required parameters" });
        }
        const action = await models.Action.findOne({
            where: { id: actionId, projectId: projectId },
        });
        if (!action) {
            return res.status(404).json({
                message:
                    "action against the provided projectId and actionId not found",
            });
        }

        // send deletion email to the user who ordered deletion
        await sendDeletionEmail(
            user.email,
            user.username,
            action.title,
            false,
            user.language
        );

        // send email informing users signed to this action of the deletion
        const userActions = await models.UserAction.findAll({
            where: { actionId },
            attributes: ["userId"],
            raw: true,
        });
        const uniqueSignedUserIds = [
            ...new Set(userActions.map((ua) => ua.userId)),
        ];
        if (uniqueSignedUserIds.length > 0) {
            const signedUsers = await models.User.findAll({
                where: { id: uniqueSignedUserIds },
                raw: true,
            });

            for (const signedUser of signedUsers) {
                await sendActionAlertEmail(
                    signedUser.email,
                    signedUser.username,
                    action.title,
                    signedUser.language,
                    projectId
                );
            }
        }

        // Delete all UserActions entries related to this action, not doing
        // so would lead to a constraint error
        const deletedUserActionRows = await models.UserAction.destroy({
            where: { actionId: actionId },
        });

        console.log("Deleted userAction rows", deletedUserActionRows);
        // now we delete the action.
        const deletedRows = await models.Action.destroy({
            where: { id: actionId, projectId: projectId },
        });

        if (deletedRows[0] === 0) {
            return res
                .status(400)
                .json({ message: "Action could not be deleted" });
        }

        return res.status(200).json({
            message: "Action Deleted Successfully !",
            deletedRows,
        });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}

async function readOneAction(req, res) {
    try {
        const { projectId, actionId } = req.query; // Get query params

        if (!projectId || !actionId) {
            return res
                .status(400)
                .json({ message: "Missing required parameters" });
        }
        const action = await models.Action.findOne({
            where: { id: actionId, projectId: projectId },
        });
        if (!action) {
            return res.status(404).json({
                message:
                    "action against the provided projectId and actionId not found",
            });
        }
        return res.status(200).json({
            message: "Action Found !",
            action,
        });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}

async function readAllActionsForProjectWithUserSignStatus(req, res) {
    try {
        const { projectId } = req.query; // Get projectId and userId from query params
        const { user } = req; // decodedToken attatched in check-auth

        // Check if user exists in request
        if (!user || !user.email || !user.id) {
            return res
                .status(400)
                .json({ message: "User information is missing" });
        }
        // check if projectId was given
        if (!projectId) {
            return res.status(400).json({
                message: "Missing projectId",
            });
        }

        // Fetch all actions for the project
        const actions = await models.Action.findAll({
            where: { projectId },
        });

        // Fetch all actions for the project which are signed by the user and
        // are in the useractions table
        const signedActions = await models.Action.findAll({
            where: { projectId },
            include: [
                {
                    model: models.UserAction,
                    where: { userId: user.id }, // Filter by userId
                    required: true, // Use LEFT JOIN
                },
            ],
        });

        // Map the actions to include a flag indicating whether the user has signed up
        const actionsWithUserStatus = actions.map((action) => {
            // Check if this action exists in the signedActions array
            const isSigned = signedActions.some(
                (signedAction) => signedAction.id === action.id
            );

            return {
                ...action.dataValues,
                isSigned, // Add the flag
            };
        });

        return res.status(200).json({
            message: "Actions fetched successfully with user sign status",
            actions: actionsWithUserStatus,
        });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}

// Resolution PUBLIQUE d'une action a partir de son SEUL identifiant.
//
// Pourquoi : le lien d'engagement partage est `/engage/<actionId>`. Ouvert a
// froid (ou par une personne deconnectee), le client ne connait que cet id et
// n'a aucun autre moyen de retrouver le projet — le seul point d'entree qui le
// permettait exigeait un jeton, donc le lien etait mort pour un visiteur.
//
// ⛔ Ne renvoie QUE de quoi afficher la page, et UNIQUEMENT si le projet est
// publie : c'est un point d'entree non authentifie, il ne doit rien laisser
// filtrer d'un brouillon (ni seuil, ni contenu, ni brouillon de titre).
async function readActionForEngage(req, res) {
    try {
        const { actionId } = req.params;
        if (!actionId) {
            return res.status(400).json({ message: "Missing actionId" });
        }

        const action = await models.Action.findOne({
            where: { id: actionId },
            attributes: ["id", "title", "projectId"],
            include: [{
                model: models.Project,
                attributes: ["id", "title", "isPublished"],
                required: true,
                where: { isPublished: true },
            }],
        });

        if (!action || !action.Project) {
            return res.status(404).json({ message: "Action introuvable" });
        }

        return res.status(200).json({
            message: "Action Found !",
            actionId: action.id,
            actionTitle: action.title,
            projectId: action.projectId,
            projectTitle: action.Project.title,
        });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}

module.exports = {
    createAction,
    readOneAction,
    updateAction,
    deleteAction,
    readAllActionsForProjectWithUserSignStatus,
    readActionForEngage,
};

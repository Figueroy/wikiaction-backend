const models = require("../models");
const emailQueue = require("../helpers/emailQueue");
const {
    sendActionSignConfirmationEmail,
    sendThresholdNotificationEmail,
} = require("../helpers/emailService");

async function signOrUnsignActions(req, res) {
    try {
        const { user: userData } = req;
        const { actionsData: actionData } = req.body;

        if (!Array.isArray(actionData) || actionData.length === 0) {
            return res.status(400).json({ message: "No action data provided" });
        }

        const user = await models.User.findOne({
            where: { email: userData.email },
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

        const newlySignedActions = new Set();

        // Fetch all actions in one go
        const actionIds = actionData.map((a) => a.id);
        const actionsInDb = await models.Action.findAll({
            where: { id: actionIds },
        });
        const actionsMap = new Map(actionsInDb.map((a) => [a.id, a]));

        // Fetch all user actions in one go
        const userActions = await models.UserAction.findAll({
            where: {
                userId: user.id,
                actionId: actionIds,
            },
        });
        const userActionsMap = new Map(
            userActions.map((ua) => [ua.actionId, ua])
        );

        // Process all actions in parallel
        await Promise.all(
            actionData.map(async (action) => {
                const { id: actionId, isSigned, selectedDays = [], postalAddress = null, quantity = 1 } = action;
                const actionInDb = actionsMap.get(actionId);
                const alreadySigned = userActionsMap.has(actionId);

                if (!actionInDb) return;

                if (isSigned && !alreadySigned) {
                    // Calculate current engagement (SUM of quantity if unit, COUNT if not)
                    let currentEngagement;
                    if (actionInDb.engagementUnit) {
                        const sumResult = await models.UserAction.findOne({
                            where: { actionId },
                            attributes: [[models.Sequelize.fn('COALESCE', models.Sequelize.fn('SUM', models.Sequelize.col('quantity')), 0), 'totalQty']],
                            raw: true
                        });
                        currentEngagement = sumResult ? parseInt(sumResult.totalQty) : 0;
                    } else {
                        currentEngagement = await models.UserAction.count({ where: { actionId } });
                    }

                    const shouldLimit =
                        currentEngagement + quantity > actionInDb.peopleNeeded &&
                        !actionInDb.allowExtraSigners;

                    if (shouldLimit) return;

                    // Enforce maxPerPerson if set
                    if (actionInDb.maxPerPerson && quantity > actionInDb.maxPerPerson) {
                        return;
                    }
                    await models.UserAction.create({
                        userId: user.id,
                        actionId,
                        actionDays: selectedDays,
                        postalAddress,
                        quantity: Math.max(1, quantity),
                    });
                    newlySignedActions.add(actionId);

                    await sendActionSignConfirmationEmail(
                        user.email,
                        user.username,
                        actionInDb.title,
                        user.language,
                        actionInDb.projectId
                    );
                }

                if (!isSigned && alreadySigned) {
                    await models.UserAction.destroy({
                        where: { userId: user.id, actionId },
                    });
                }
            })
        );

        // Send threshold notifications AFTER processing
        for (const actionId of newlySignedActions) {
            const action = actionsMap.get(actionId);
            if (!action) continue;

            // Calculate current engagement for notifications
            let current;
            if (action.engagementUnit) {
                const sumResult = await models.UserAction.findOne({
                    where: { actionId },
                    attributes: [[models.Sequelize.fn('COALESCE', models.Sequelize.fn('SUM', models.Sequelize.col('quantity')), 0), 'totalQty']],
                    raw: true
                });
                current = sumResult ? parseInt(sumResult.totalQty) : 0;
            } else {
                const userActions = await models.UserAction.findAll({
                    where: { actionId },
                    attributes: ["userId"],
                    raw: true,
                });
                const uniqueUserIds = [...new Set(userActions.map((ua) => ua.userId))];
                current = uniqueUserIds.length;
            }
            const { peopleNeeded, peopleThreshold, title, start, projectId } =
                action;

            const threshold50 = Math.floor(peopleNeeded * 0.5);
            const threshold95 = Math.floor(peopleNeeded * 0.95);
            const threshold100 = peopleNeeded;

            let thresholdReached = null;
            if (current >= threshold100) thresholdReached = 100;
            else if (current >= threshold95) thresholdReached = 95;
            else if (current >= threshold50) thresholdReached = 50;

            if (
                thresholdReached &&
                peopleThreshold !==
                    "No, more people on this action wouldn't make the project more efficient"
            ) {
                // On MET EN FILE au lieu d'envoyer d'un coup (voir helpers/emailQueue.js) :
                //  - Brevo gratuit plafonne a 300 courriels/jour ; un palier sur une action a
                //    4 600 engages envoyait 4 600 courriels d'un coup ;
                //  - anti-doublon : sans lui, chaque nouvelle signature d'une action encore
                //    dans la bande renvoyait un courriel a tous les engages ;
                //  - les adresses internes de test ne sont jamais sollicitees (rebonds).
                const uas = await models.UserAction.findAll({
                    where: { actionId },
                    attributes: ["userId"],
                    raw: true,
                });
                const ids = [...new Set(uas.map((u) => u.userId))];
                const signataires = ids.length
                    ? await models.User.findAll({
                        where: { id: ids },
                        attributes: ["id", "email", "username", "language", "isBot"],
                        raw: true,
                    })
                    : [];

                let enFile = 0, ecartes = 0;
                for (const u of signataires) {
                    if (!emailQueue.isDeliverable(u)) { ecartes++; continue; }
                    const { created } = await emailQueue.enqueue({
                        toEmail: u.email,
                        kind: "threshold",
                        dedupeKey: emailQueue.dedupeKeyFor(u.email, "threshold", actionId, thresholdReached),
                        payload: {
                            username: u.username,
                            actionName: title,
                            start: start ? new Date(start).toISOString() : null,
                            thresholdReached,
                            peopleNeeded,
                            current,
                            language: u.language,
                            projectId,
                        },
                    });
                    if (created) enFile++;
                }

                // Petit envoi immediat (sans bloquer la reponse) pour que les premiers
                // engages recoivent leur courriel sans attendre le passage du planificateur.
                // Le reste est draine par POST /cronjob/flushEmails sous plafond quotidien.
                if (enFile > 0) {
                    emailQueue.flush({ batch: 5, spacingMs: 300 }).catch(() => {});
                }
            }
        }

        return res.status(200).json({
            message: "Actions toggled successfully",
        });
    } catch (error) {
        console.error("Bulk toggle error: ", error);
        return res.status(500).json({ message: error.message });
    }
}

async function usersInProject(req, res) {
    try {
        const { projectId } = req.query;
        // Check if action id exists in request
        if (!projectId) {
            return res.status(400).json({
                message: "projectId is missing",
            });
        }

        const project = await models.Project.findByPk(projectId, {
            include: [models.Action],
        });

        if (!project) {
            return res
                .status(404)
                .json({ message: "project against Id not found" });
        }

        // destructure the Actions:
        const { Actions } = project;
        // now that we have an array of actions, we must loop
        // over this array to find the users that are signed up to
        // this action
        const promisesArrayforEachActionDbCall = Actions.map(async (action) => {
            const userActionEntriesforAction = await models.UserAction.findAll({
                where: { actionId: action.id },
            });
            const userIdsforAction = userActionEntriesforAction.map(
                (entry) => entry.userId
            );
            return userIdsforAction;
        });

        const usersSignedtoAllActions = await Promise.all(
            promisesArrayforEachActionDbCall
        );
        // Flatten the array of arrays
        const flattened = usersSignedtoAllActions.flat();
        // Create a Set to remove duplicates
        const uniqueSet = new Set(flattened);
        // Convert Set back to an array
        const uniqueUsers = Array.from(uniqueSet);
        return res.status(200).json({
            message:
                "All Unique users involved in the project retrieved successfully",
            uniqueUsers,
        });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}

async function readActionsSignedByUser(req, res) {
    try {
        const { user } = req; // From checkAuth middleware

        // Validate user exists in request
        if (!user || !user.id) {
            return res
                .status(400)
                .json({ message: "User information is missing" });
        }

        // Find all UserAction entries for this user
        const userActions = await models.UserAction.findAll({
            where: { userId: user.id },
            include: [
                {
                    model: models.Action,
                    include: [{ model: models.Project }],
                },
            ],
            raw: true, // Get raw data instead of Sequelize instances
            nest: true, // Preserve nested structure
        });

        // console.log(userActions);
        // Get signed counts for all actions
        const actionIds = userActions.map(ua => ua.Action.id);
        const signedCounts = {};
        if (actionIds.length > 0) {
            const counts = await models.UserAction.findAll({
                where: { actionId: actionIds },
                attributes: ['actionId', [models.sequelize.fn('COUNT', models.sequelize.col('actionId')), 'count']],
                group: ['actionId'],
                raw: true
            });
            counts.forEach(c => { signedCounts[c.actionId] = parseInt(c.count); });
        }

        // Extract and format the action data
        const signedActions = userActions.map((userAction) => {
            const action = userAction.Action;
            return {
                id: action.id,
                projectId: action.projectId,
                title: action.title,
                contains: action.contains,
                peopleNeeded: action.peopleNeeded,
                peopleThreshold: action.peopleThreshold,
                actionType: action.actionType,
                actionDays: action.actionDays,
                start: action.start,
                end: action.end,
                actB4Threshold: action.actB4Threshold,
                actionDependance: action.actionDependance,
                updatedAt: action.updatedAt,
                signedAt: userAction.createdAt,
                realized: userAction.realized || false,
                isPrivate: userAction.isPrivate || false,
                validatedBy: userAction.validatedBy || null,
                validatedAt: userAction.validatedAt || null,
                signedCount: signedCounts[action.id] || 0,
                isLaunched: action.Project ? action.Project.isLaunched : false,
            };
        });

        return res.status(200).json({
            message: "Successfully retrieved signed actions for user",
            signedActions,
        });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}


async function signByEmail(req, res) {
    try {
        const { email, actionId } = req.body;
        
        if (!email || !actionId) {
            return res.status(400).json({ message: "Email and actionId are required" });
        }
        
        const { sendActionSignConfirmationEmail, sendThresholdNotificationEmail } = require("../helpers/emailService");
        
        let user = await models.User.findOne({ where: { email } });
        let isNewUser = false;
        
        if (!user) {
            const crypto = require("crypto");
            const bcrypt = require("bcrypt");
            const tempPassword = crypto.randomBytes(16).toString("hex");
            const hashedPassword = await bcrypt.hash(tempPassword, 10);
            
            user = await models.User.create({
                username: email.split("@")[0],
                email,
                password: hashedPassword,
                language: "fr",
            });
            isNewUser = true;
        }
        
        const existingSign = await models.UserAction.findOne({
            where: { userId: user.id, actionId }
        });
        
        if (existingSign) {
            return res.status(200).json({ 
                message: "Already signed",
                alreadySigned: true,
                userId: user.id
            });
        }
        
        const action = await models.Action.findByPk(actionId);
        if (!action) {
            return res.status(404).json({ message: "Action not found" });
        }
        
        const existingSigners = await models.UserAction.count({ where: { actionId } });
        const shouldLimit = existingSigners >= action.peopleNeeded &&
            !action.allowExtraSigners;
        
        if (shouldLimit) {
            return res.status(400).json({ message: "Action is full" });
        }
        
        await models.UserAction.create({ userId: user.id, actionId, actionDays: [] });
        
        await sendActionSignConfirmationEmail(
            user.email, user.username, action.title, user.language, action.projectId
        );
        
        const currentSigners = await models.UserAction.findAll({
            where: { actionId },
            attributes: ["userId"],
            raw: true,
        });
        const uniqueUserIds = [...new Set(currentSigners.map(ua => ua.userId))];
        const current = uniqueUserIds.length;
        
        const { peopleNeeded, peopleThreshold, title, start, projectId } = action;
        const threshold50 = Math.floor(peopleNeeded * 0.5);
        const threshold95 = Math.floor(peopleNeeded * 0.95);
        const threshold100 = peopleNeeded;
        
        let thresholdReached = null;
        if (current >= threshold100) thresholdReached = 100;
        else if (current >= threshold95) thresholdReached = 95;
        else if (current >= threshold50) thresholdReached = 50;
        
        if (thresholdReached && peopleThreshold !== "No, more people on this action wouldn\x27t make the project more efficient") {
            const signedUsers = await models.User.findAll({
                where: { id: uniqueUserIds },
                raw: true,
            });
            
            await Promise.all(
                signedUsers.map(su =>
                    sendThresholdNotificationEmail(
                        su.email, su.username, title, start,
                        thresholdReached, peopleNeeded, current,
                        su.language, projectId
                    )
                )
            );
        }
        
        return res.status(200).json({
            message: "Action signed successfully",
            isNewUser,
            userId: user.id
        });
    } catch (error) {
        console.error("signByEmail error:", error);
        return res.status(500).json({ message: error.message });
    }
}


async function toggleRealized(req, res) {
    try {
        const { actionId, realized } = req.body;
        const userId = req.user.id;
        
        if (!actionId) {
            return res.status(400).json({ message: "actionId required" });
        }
        
        const { UserAction } = require("../models");
        const ua = await UserAction.findOne({ where: { userId, actionId } });
        
        if (!ua) {
            return res.status(404).json({ message: "Engagement not found" });
        }
        
        ua.realized = realized !== false;
        await ua.save();
        
        return res.status(200).json({ message: "Realized updated", realized: ua.realized });
    } catch (error) {
        console.error("toggleRealized error:", error);
        return res.status(500).json({ message: error.message });
    }
}



async function projectSigners(req, res) {
    try {
        const { projectId } = req.query;
        if (!projectId) {
            return res.status(400).json({ message: "projectId is required" });
        }

        const project = await models.Project.findByPk(projectId, {
            include: [{ model: models.Action }]
        });

        if (!project) {
            return res.status(404).json({ message: "Project not found" });
        }

        const actionIds = project.Actions.map(a => a.id);

        // Allow project creator OR any participant to view signers
        const isCreator = project.userId === req.user.id;
        const isParticipant = actionIds.length > 0 ? await models.UserAction.findOne({
            where: { userId: req.user.id, actionId: actionIds }
        }) : null;
        if (!isCreator && !isParticipant) {
            return res.status(403).json({ message: "Only the project creator or participants can view signers" });
        }
        if (actionIds.length === 0) {
            return res.status(200).json({ projectTitle: project.title, signers: [] });
        }

        const userActions = await models.UserAction.findAll({
            where: { actionId: actionIds },
            include: [{
                model: models.User,
                attributes: ['id', 'username', 'credibilityScore', 'isBot']
            }, {
                model: models.Action,
                attributes: ['id', 'title', 'actB4Threshold']
            }],
            order: [['createdAt', 'DESC']],
            raw: true,
            nest: true
        });

        // Progression PAR ACTION : une action est declenchee quand SES engagements
        // atteignent SON seuil (SUM(quantity) si unite d'engagement, COUNT sinon).
        // Le seuil global du projet ne doit jamais declencher la validation d'une action
        // encore vide (ex. yoga : projet a 100 % mais 3 actions sur 7 sans personne).
        const actionMeta = new Map(project.Actions.map(a => [a.id, a]));
        const actionCounts = new Map();
        for (const ua of userActions) {
            const c = actionCounts.get(ua.actionId) || { cnt: 0, qty: 0 };
            c.cnt += 1;
            c.qty += (ua.quantity || 1);
            actionCounts.set(ua.actionId, c);
        }
        const actionEngaged = (actionId) => {
            const meta = actionMeta.get(actionId);
            const c = actionCounts.get(actionId) || { cnt: 0, qty: 0 };
            return meta && meta.engagementUnit ? c.qty : c.cnt;
        };
        const actionMet = (actionId) => {
            const meta = actionMeta.get(actionId);
            if (!meta) return false;
            const needed = meta.peopleNeeded || 0;
            if (needed <= 0) return true;
            return actionEngaged(actionId) >= needed;
        };

        // Group by user, collecting actions
        const userMap = new Map();
        for (const ua of userActions) {
            const uid = ua.User.id;
            if (!userMap.has(uid)) {
                userMap.set(uid, {
                    id: uid,
                    username: ua.User.username,
                    signedAt: ua.createdAt,
                    credibilityScore: ua.User.credibilityScore || 1.0,
                    actions: []
                });
            }
            const user = userMap.get(uid);
            // Add action info with validation status and isTriggered
            const actionTitle = ua.Action.title;
            const existing = user.actions.find(a => a.title === actionTitle);
            if (!existing) {
                // isTriggered = actB4Threshold is '1' OR CETTE action a atteint son propre seuil
                const isTriggered = ua.Action.actB4Threshold === '1' || actionMet(ua.actionId);
                user.actions.push({
                    title: actionTitle,
                    actionId: ua.actionId,
                    realized: ua.realized || false,
                    validatedBy: ua.validatedBy || null,
                    validatedAt: ua.validatedAt || null,
                    isTriggered: isTriggered
                });
            }
            // Keep earliest signing date
            if (ua.createdAt < user.signedAt) {
                user.signedAt = ua.createdAt;
            }
        }

        // Sort by date descending
        const signers = Array.from(userMap.values()).sort((a, b) =>
            new Date(b.signedAt) - new Date(a.signedAt)
        );

        const actionsTotal = project.Actions.filter(a => (a.peopleNeeded || 0) > 0).length;
        const actionsMetCount = project.Actions.filter(a => (a.peopleNeeded || 0) > 0 && actionMet(a.id)).length;
        return res.status(200).json({
            projectTitle: project.title,
            signers,
            actionsMet: actionsMetCount,
            actionsTotal,
            allActionsMet: actionsTotal > 0 && actionsMetCount === actionsTotal,
        });
    } catch (error) {
        console.error("projectSigners error:", error);
        return res.status(500).json({ message: error.message });
    }
}



async function togglePrivate(req, res) {
    try {
        const { actionId } = req.body;
        const userId = req.user.id;
        if (!actionId) {
            return res.status(400).json({ message: "actionId is required" });
        }
        const ua = await models.UserAction.findOne({
            where: { userId, actionId },
        });
        if (!ua) {
            return res.status(404).json({ message: "UserAction not found" });
        }
        ua.isPrivate = !ua.isPrivate;
        await ua.save();
        return res.status(200).json({
            message: "Privacy toggled",
            actionId,
            isPrivate: ua.isPrivate,
        });
    } catch (error) {
        console.error("togglePrivate error:", error);
        return res.status(500).json({ message: error.message });
    }
}

async function actionSigners(req, res) {
    try {
        const { actionId } = req.query;
        if (!actionId) {
            return res.status(400).json({ message: "actionId is required" });
        }

        const action = await models.Action.findByPk(actionId, {
            include: [{ model: models.Project, attributes: ['id', 'title', 'userId', 'isLaunched'] }]
        });
        if (!action) {
            return res.status(404).json({ message: "Action not found" });
        }

        const userActions = await models.UserAction.findAll({
            where: { actionId },
            include: [{
                model: models.User,
                attributes: ['id', 'username', 'credibilityScore', 'isBot']
            }],
            order: [['createdAt', 'DESC']],
            raw: true,
            nest: true
        });

        const signers = userActions.map(ua => ({
            id: ua.User.id,
            username: ua.User.username,
            credibilityScore: ua.User.credibilityScore || 1.0,
            signedAt: ua.createdAt,
            realized: ua.realized || false,
            validatedBy: ua.validatedBy || null,
            validatedAt: ua.validatedAt || null,
        }));

        return res.status(200).json({
            actionTitle: action.title,
            projectId: action.projectId,
            isLaunched: action.Project ? action.Project.isLaunched : false,
            projectCreatorId: action.Project ? action.Project.userId : null,
            signers
        });
    } catch (error) {
        console.error("actionSigners error:", error);
        return res.status(500).json({ message: error.message });
    }
}

async function validateAction(req, res) {
    try {
        const { actionId, targetUserId } = req.body;
        const validatorId = req.user.id;

        if (!actionId || !targetUserId) {
            return res.status(400).json({ message: "actionId and targetUserId are required" });
        }

        if (validatorId === targetUserId) {
            return res.status(400).json({ message: "Cannot validate your own action" });
        }

        // Find the target UserAction
        const targetUA = await models.UserAction.findOne({
            where: { userId: targetUserId, actionId }
        });
        if (!targetUA) {
            return res.status(404).json({ message: "UserAction not found" });
        }

        if (!targetUA.realized) {
            return res.status(400).json({ message: "Action must be declared as realized before validation" });
        }

        if (targetUA.validatedBy) {
            return res.status(400).json({ message: "Action already validated" });
        }

        // Check validator is authorized:
        // 1) Co-participant on the same action, OR
        // 2) Creator of the project containing this action
        const action = await models.Action.findByPk(actionId);
        if (!action) {
            return res.status(404).json({ message: "Action not found" });
        }

        const project = await models.Project.findByPk(action.projectId, {
            include: [models.Action]
        });
        const isProjectCreator = project && project.userId === validatorId;

        const isCoParticipant = await models.UserAction.findOne({
            where: { userId: validatorId, actionId }
        });

        if (!isProjectCreator && !isCoParticipant) {
            return res.status(403).json({ message: "Only co-participants or the project creator can validate" });
        }

        // Check if action is triggered (actB4Threshold='1' or project at 100%)
        const projectThreshold = await models.Action.sum('peopleNeeded', {
            where: { projectId: project.id }
        });
        const projectSigned = await models.UserAction.count({
            where: { actionId: { [models.Sequelize.Op.in]: project.Actions.map(a => a.id) } },
            distinct: true,
            col: 'userId',
            include: [{ model: models.Action, where: { projectId: project.id } }]
        });
        
        const isTriggered = action.actB4Threshold === '1' || projectSigned >= projectThreshold;
        if (!isTriggered) {
            return res.status(400).json({ 
                message: "Cannot validate: action is conditioned on project threshold and project has not reached 100%" 
            });
        }

        // Perform validation
        targetUA.validatedBy = validatorId;
        targetUA.validatedAt = new Date();
        await targetUA.save();

        // Le score de credibilite n'est PAS incremente : il se calcule.
        // Definition arretee avec Andre (2026-12-28) : part des engagements HONORES
        // (valides) sur les six derniers mois. L'ancien « +0,1 » produisait des valeurs
        // que plus personne ne pouvait expliquer ; voir helpers/credibilite.js.
        try {
            await require("../helpers/credibilite").recalculerUtilisateur(targetUserId);
        } catch (e) {
            // Une validation ne doit jamais echouer parce que le recalcul a echoue :
            // on trace et on continue (le score sera remis a jour par le script).
            console.error("recalcul credibilite impossible:", e.message);
        }

        return res.status(200).json({
            message: "Action validated successfully",
            validatedBy: validatorId,
            validatedAt: targetUA.validatedAt,
        });
    } catch (error) {
        console.error("validateAction error:", error);
        return res.status(500).json({ message: error.message });
    }
}



async function remindRealization(req, res) {
    try {
        const { projectId } = req.body;
        const userId = req.user.id;

        if (!projectId) {
            return res.status(400).json({ message: "projectId is required" });
        }

        const project = await models.Project.findByPk(projectId, {
            include: [{ model: models.Action }]
        });

        if (!project) {
            return res.status(404).json({ message: "Project not found" });
        }

        if (project.userId !== userId) {
            return res.status(403).json({ message: "Only the project creator can send reminders" });
        }

        const actionIds = project.Actions.map(a => a.id);
        if (actionIds.length === 0) {
            return res.status(200).json({ message: "No actions in project", sent: 0 });
        }

        const pendingUA = await models.UserAction.findAll({
            where: { actionId: actionIds, realized: false },
            include: [{
                model: models.User,
                attributes: ['id', 'email', 'username', 'language', 'isBot']
            }, {
                model: models.Action,
                attributes: ['id', 'title']
            }],
            raw: true,
            nest: true
        });

        if (pendingUA.length === 0) {
            return res.status(200).json({ message: "All confirmed", sent: 0 });
        }

        const userMap = new Map();
        for (const ua of pendingUA) {
            const uid = ua.User.id;
            if (!userMap.has(uid)) {
                userMap.set(uid, {
                    email: ua.User.email,
                    username: ua.User.username,
                    language: ua.User.language,
                    actions: []
                });
            }
            userMap.get(uid).actions.push(ua.Action.title);
        }

        const { sendRealizationReminderEmail } = require("../helpers/emailService");

        let sent = 0;
        const errors = [];
        for (const [uid, u] of userMap) {
            try {
                await sendRealizationReminderEmail(u.email, u.username, project.title, u.actions, u.language, projectId);
                sent++;
            } catch (e) {
                errors.push({ userId: uid, error: e.message });
            }
        }

        return res.status(200).json({ message: sent + " reminder(s) sent", sent, total: userMap.size, errors: errors.length > 0 ? errors : undefined });
    } catch (error) {
        console.error("remindRealization error:", error);
        return res.status(500).json({ message: error.message });
    }
}

module.exports = {
    signOrUnsignActions,
    usersInProject,
    readActionsSignedByUser,
    togglePrivate,
    signByEmail,
    toggleRealized,
    projectSigners,
    validateAction,
    actionSigners,
    remindRealization,
};

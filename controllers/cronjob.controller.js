require("dotenv").config();
const models = require("../models");
const { sendActionReminderEmail } = require("../helpers/emailService");
const emailQueue = require("../helpers/emailQueue");
const { Op } = require("sequelize");

async function sendActionReminders(req, res) {
    try {
        // authorization header will have structure-> "Pass @kjfklsfgldhfj;gsghflsk..."
        const incomingPwd = req.headers.authorization?.split(" ")[1];
        const expectedPwd = process.env.CRON_SECRET;
        if (!incomingPwd || incomingPwd !== expectedPwd) {
            return res.status(401).json({
                message: "Unauthorized: incorrect cron pass provided",
            });
        }

        console.log("Starting action reminder process...");

        // Get current date info
        const today = new Date();
        const currentDay = today.getDay(); // 0 = Sunday, 1 = Monday, etc.
        const todayDateString = today.toISOString().split("T")[0]; // YYYY-MM-DD format

        // Build efficient database query to get only potentially active actions
        const whereConditions = {
            [Op.or]: [
                // One-time actions (English & French)
                {
                    [Op.and]: [
                        {
                            actionType: {
                                [Op.in]: [
                                    "One-time (act only once)",
                                    "Ponctuelle (une seule fois)",
                                ],
                            },
                        },
                        { start: { [Op.lte]: todayDateString } },
                        { end: { [Op.gte]: todayDateString } },
                        { start: { [Op.ne]: null } },
                        { end: { [Op.ne]: null } },
                    ],
                },
                // Repeated actions (English & French)
                {
                    [Op.and]: [
                        { actionType: { [Op.in]: ["Repeated", "Répétée"] } },
                        { start: { [Op.lte]: todayDateString } },
                        { end: { [Op.gte]: todayDateString } },
                        { start: { [Op.ne]: null } },
                        { end: { [Op.ne]: null } },
                        { actionDays: { [Op.contains]: [currentDay] } },
                    ],
                },
                // Ongoing actions (English & French)
                {
                    [Op.and]: [
                        {
                            actionType: {
                                [Op.in]: [
                                    "Ongoing, throughout the project",
                                    "Continue, tout au long du projet",
                                ],
                            },
                        },
                        { actionDays: { [Op.contains]: [currentDay] } },
                    ],
                },
            ],
        };

        // Get filtered actions from database
        const potentiallyActiveActions = await models.Action.findAll({
            where: whereConditions,
            raw: true,
        });

        if (
            !potentiallyActiveActions ||
            potentiallyActiveActions.length === 0
        ) {
            return res.status(200).json({
                message: "No potentially active actions found for today",
                processedActions: 0,
                remindersSet: 0,
            });
        }

        console.log(
            `Found ${potentiallyActiveActions.length} potentially active actions`
        );

        // Further filter actions (now with much smaller dataset)
        const activeActions = [];

        for (const action of potentiallyActiveActions) {
            const isActive = await isActionActiveToday(
                action,
                currentDay,
                todayDateString
            );
            if (isActive) {
                activeActions.push(action);
            }
        }

        console.log(`Found ${activeActions.length} active actions for today`);

        // Check threshold requirements and send reminders
        let remindersSet = 0;

        for (const action of activeActions) {
            const shouldSendReminders = await checkThresholdRequirements(
                action
            );

            if (shouldSendReminders) {
                const remindersSent =
                    await sendRemindersToAllUsersSignedtothisAction(action);
                remindersSet += remindersSent;
            }
        }

        console.log(`Sent ${remindersSet} total reminders`);

        return res.status(200).json({
            message: "Action reminder process completed",
            potentiallyActiveActions: potentiallyActiveActions.length,
            activeActions: activeActions.length,
            remindersSet: remindersSet,
        });
    } catch (error) {
        console.error("Error in sendActionReminders:", error);
        return res.status(500).json({
            message: "Error processing action reminders",
            error: error.message,
        });
    }
}

function normalizeActionType(actionType) {
    switch (actionType) {
        case "One-time (act only once)":
        case "Ponctuelle (une seule fois)":
            return "one-time";

        case "Repeated":
        case "Répétée":
            return "repeated";

        case "Ongoing, throughout the project":
        case "Continue, tout au long du projet":
            return "ongoing";

        default:
            return null;
    }
}

// Simplified function since most filtering is now done at database level
async function isActionActiveToday(action, currentDay, todayDateString) {
    const { actionType, actionDays, start, end } = action;
    const today = new Date(todayDateString);
    const normalizedActionType = normalizeActionType(actionType);

    switch (normalizedActionType) {
        // Database already filtered by date range, so we just need to verify
        // This is mostly a safety check since DB should have filtered correctly
        case "one-time":
            if (!start || !end) return false;

            const startDate = new Date(start);
            const endDate = new Date(end);

            return today >= startDate && today <= endDate;

        // Database already filtered by date range and actionDays,
        // but let's do a final verification
        case "repeated":
            if (
                !start ||
                !end ||
                !Array.isArray(actionDays) ||
                actionDays.length === 0
            )
                return false;

            const repeatStartDate = new Date(start);
            const repeatEndDate = new Date(end);

            if (today < repeatStartDate || today > repeatEndDate) return false;

            return actionDays.includes(currentDay);

        // Database already filtered by actionDays
        case "ongoing":
            if (!Array.isArray(actionDays) || actionDays.length === 0)
                return false;

            return actionDays.includes(currentDay);

        default:
            console.log(`Unknown action type: ${normalizedActionType}`);
            return false;
    }
}

async function checkThresholdRequirements(action) {
    const { id: actionId, peopleNeeded, actB4Threshold } = action;

    // Get count of users signed up for this action
    const signedUsersCount = await models.UserAction.count({
        where: { actionId },
    });

    // If acting before threshold is allowed, always send reminders
    if (actB4Threshold === "Yes" || actB4Threshold === "Oui") {
        return signedUsersCount > 0; // Only send if someone is signed up
    }

    // If acting before threshold is not allowed, only send if we have enough people
    if (
        actB4Threshold === "No it wouldn't make sense" ||
        actB4Threshold === "Non, cela n'aurait pas de sens"
    ) {
        return signedUsersCount >= peopleNeeded;
    }

    // Default case - be conservative and require full threshold
    return signedUsersCount >= peopleNeeded;
}

async function sendRemindersToAllUsersSignedtothisAction(action) {
    try {
        const { id: actionId, title: actionTitle } = action;

        // Get all users signed up for this action
        const userActions = await models.UserAction.findAll({
            where: { actionId },
            include: [
                {
                    model: models.User,
                },
            ],
        });

        if (!userActions || userActions.length === 0) {
            console.log(`No users signed up for action: ${actionTitle}`);
            return 0;
        }

        let remindersSent = 0;

        // Send reminder email to each signed user
        for (const userAction of userActions) {
            const user = userAction.User;

            if (!user || !user.email) {
                console.log(`Invalid user data for action: ${actionTitle}`);
                continue;
            }

            try {
                // You'll need to implement sendActionReminderEmail in your emailService
                await sendActionReminderEmail(
                    user.email,
                    user.username,
                    actionTitle,
                    user.language,
                    userAction.actionId
                );

                remindersSent++;
                console.log(
                    `Reminder sent to ${user.email} for action: ${actionTitle}`
                );

                // Add small delay to avoid overwhelming email service
                await new Promise((resolve) => setTimeout(resolve, 100));
            } catch (emailError) {
                console.error(
                    `Failed to send reminder to ${user.email}:`,
                    emailError
                );
            }
        }

        return remindersSent;
    } catch (error) {
        console.error(
            `Error sending reminders for action ${action.title}:`,
            error
        );
        return 0;
    }
}

async function flushEmails(req, res) {
    try {
        // Meme protection que sendActionReminders : en-tete "Pass <CRON_SECRET>".
        const incomingPwd = req.headers.authorization?.split(" ")[1];
        const expectedPwd = process.env.CRON_SECRET;
        if (!expectedPwd || !incomingPwd || incomingPwd !== expectedPwd) {
            return res.status(401).json({ message: "Unauthorized: incorrect cron pass provided" });
        }

        const dryRun = req.query.dry === "1";
        const batch = req.query.batch ? parseInt(req.query.batch, 10) : undefined;

        const resultat = await emailQueue.flush({ dryRun, batch });
        return res.status(200).json({
            message: dryRun ? "Simulation (aucun courriel envoye)" : "Lot traite",
            ...resultat,
            reglages: emailQueue.REGLAGES,
        });
    } catch (error) {
        console.error("Error in flushEmails:", error);
        return res.status(500).json({ message: error.message });
    }
}

module.exports = {
    sendActionReminders,
    flushEmails,
};

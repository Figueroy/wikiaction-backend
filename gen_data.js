require("dotenv").config();
const models = require("./models");
const { v4: uuidv4 } = require("uuid");

async function generate() {
    // Delete old projects
    await models.Project.destroy({ where: {}, truncate: true, cascade: true });
    console.log("Old projects deleted");

    const user = await models.User.findOne({ where: { email: "andre.michelet@gmail.com" } });
    if (!user) { console.log("User not found"); process.exit(1); }

    const projectCount = 20;
    for (let i = 1; i <= projectCount; i++) {
        const title = "Projet " + i;
        const actionCount = 3 + Math.floor(Math.random() * 8); // 3-10
        const cumulativeThreshold = 10 + Math.floor(Math.random() * 14991); // 10-15000
        const signatureRate = 0.05 + Math.random() * 0.9; // 5%-95%
        
        // Split threshold across actions
        const thresholds = [];
        let remaining = cumulativeThreshold;
        for (let j = 0; j < actionCount; j++) {
            const share = j === actionCount - 1 ? remaining : Math.floor(remaining * (0.3 + Math.random() * 0.5) / (actionCount - j));
            thresholds.push(Math.max(1, share));
            remaining -= share;
            if (remaining <= 0) remaining = 1;
        }

        const project = await models.Project.create({
            id: uuidv4(),
            title,
            email: user.email,
            description: "Description de " + title,
            solution: "Solution pour " + title,
            mobilization: "Mobilisation pour " + title,
            start: "2026-08-01",
            end: "2026-12-31",
            isLaunched: Math.random() > 0.3,
            userId: user.id
        });

        // Create actions
        const actions = [];
        for (let j = 0; j < actionCount; j++) {
            const action = await models.Action.create({
                id: uuidv4(),
                projectId: project.id,
                title: "Action " + (j+1) + " - " + title,
                contains: "Contenu action " + (j+1),
                peopleNeeded: thresholds[j],
                peopleThreshold: "100%",
                actionType: ["one-time", "repeated", "ongoing"][j % 3],
                actionDays: JSON.stringify([1, 3, 5]),
                start: "2026-08-15",
                end: "2026-09-15",
                actB4Threshold: "0",
                actionDependance: "0"
            });
            actions.push({ action, needed: thresholds[j] });
        }

        // Create signups based on signature rate
        const totalSignups = Math.floor(cumulativeThreshold * signatureRate);
        let signupsRemaining = totalSignups;
        for (const { action, needed } of actions) {
            const actionSignups = Math.min(needed, Math.floor(signupsRemaining * Math.random() * 0.4 + needed * signatureRate * 0.6));
            const actualSignups = Math.min(actionSignups, signupsRemaining, needed * 2);
            for (let s = 0; s < Math.min(actualSignups, 100); s++) {
                try {
                    await models.UserAction.create({
                        userId: user.id,
                        actionId: action.id
                    });
                } catch(e) { break; }
            }
            signupsRemaining -= actualSignups;
            if (signupsRemaining <= 0) break;
        }

        if (i % 5 === 0) console.log(i + " projects done...");
    }
    console.log("DONE: " + projectCount + " projects created");
    process.exit(0);
}

generate().catch(e => { console.error(e); process.exit(1); });

const { v4: uuidv4 } = require("uuid");
const models = require("../models");
const { is } = require("sequelize/lib/operators");
const {
    sendProjectCreationEmail,
    sendProjectUpdateEmail,
    sendDeletionEmail,
    detectProjectLanguage,
} = require("../helpers/emailService");
const { computeActionsProgress, getActionsProgress, aggregateRows, aggregateProjectProgress } = require("../utils/projectThreshold");
// « Cherche un porteur » : un projet publie cree par le compte de semence n'a pas
// de porteur tant qu'un membre ne l'a pas repris (helpers/carrier.js).
const { idsComptesSemence, estCompteSemenceId, chercheUnPorteur } = require("../helpers/carrier");
// Mode demo : reaffiche les engagements des comptes simules (preproduction ou
// page de pilotage). Par defaut, les compteurs publics ne comptent que le reel.
const { modeDemo, inclureSimules } = require("../helpers/demoMode");
const { agentAutorise, livrableFourni, politiqueValide, politiqueParDefaut, compteSelonPolitique } = require("../helpers/agents");

const validateEmail = (email) => /^[\s@]+@[\s@]+\.[\s@]+$/.test(email);

async function createProject(req, res) {
    try {
        const { title, description, solution, mobilization, dataMethod, start, end, scope, collection, location, labels, parentProjectId, solutionPercent, translations } = req.body;
        // Mode d'agregation du seuil : 'toutes' = chaque action a son propre seuil (marche a deux cotes)
        const thresholdAggregation = req.body.thresholdAggregation === 'toutes' ? 'toutes' : 'somme';
        const { user: userDataToken } = req;
        const user = await models.User.findOne({ where: { email: userDataToken.email } });
        if (!user || !user.id || !user.username || !user.email || !user.language)
            return res.status(400).json({ message: "User information is missing" });
        if (!title || !description || !solution || !mobilization)
            return res.status(400).json({ message: "All fields are required" });
        if (start && end) {
            const startDate = new Date(start);
            const endDate = new Date(end);
            if (isNaN(startDate) || isNaN(endDate) || startDate > endDate)
                return res.status(400).json({ message: "Invalid start or end date" });
        }
        const existingProject = await models.Project.findOne({
            where: { title, userId: user.id, email: user.email, description, solution, mobilization, start: start || null, end: end || null }
        });
        if (existingProject)
            return res.status(400).json({ message: "This exact project already exists" });
        const project = await models.Project.create({
            id: uuidv4(), title, email: user.email, description, solution, mobilization,
            dataMethod: dataMethod || null,
            start, end, isLaunched: false, userId: user.id, scope: scope || 'local', collection: collection || null, location: location || null, labels: labels || [], parentProjectId: parentProjectId || null, solutionPercent: solutionPercent || null, translations: req.body.translations || {}, thresholdAggregation
        });
        
        // Create actions if provided
        const actions = req.body.actions || [];
        if (actions.length > 0) {
            const actionRecords = actions.map(a => ({
                id: uuidv4(), projectId: project.id, title: a.title,
                contains: a.contains || a.desc || a.description || '',
                peopleNeeded: a.peopleNeeded || a.seuil || 1,
                peopleThreshold: String(a.peopleNeeded || a.seuil || 1),
                actionType: a.actionType || 'one-time',
                actionDays: a.actionDays ? (function() {
                    const dayMap = {mon:1,tue:2,wed:3,thu:4,fri:5,sat:6,sun:7};
                    const raw = typeof a.actionDays === 'string' ? a.actionDays.split(',').filter(Boolean) : a.actionDays;
                    return raw.map(d => dayMap[d] || parseInt(d) || 0).filter(d => d > 0);
                })() : [],
                start: a.start || start || null,
                end: a.end || end || null,
                actB4Threshold: a.actB4Threshold || '0',
                actionDependance: a.actionDependance || '0',
                    actionLocation: a.actionLocation || 'online',
                    actionAddress: a.actionAddress || null,
                allowExtraSigners: a.allowExtraSigners || false,
                tags: a.tags || [],
                isPaid: a.isPaid || false,
                payDescription: a.payDescription || null,
                skills: a.skills || [],
                engagementUnit: a.engagementUnit || null,
                maxPerPerson: a.maxPerPerson || null,
                // « Qui peut la faire » : la reponse du wizard, ou le defaut calcule
                // (humains seulement pour boycotts, signatures, votes, presences
                // physiques et precommandes). Voir helpers/agents.js.
                agentPolicy: politiqueValide(a.agentPolicy || politiqueParDefaut(a)),
                translations: a.translations || {}
            }));
            await models.Action.bulkCreate(actionRecords);
            
            // Resolve action dependencies: convert indices to dep:UUID format
            for (let i = 0; i < actions.length; i++) {
                const a = actions[i];
                if (a.actionDependance === '1' && a.actionDependanceIds && a.actionDependanceIds.length > 0) {
                    const depIdx = parseInt(a.actionDependanceIds[0]);
                    if (depIdx >= 0 && depIdx < actionRecords.length && depIdx !== i) {
                        await models.Action.update(
                            { actionDependance: 'dep:' + actionRecords[depIdx].id },
                            { where: { id: actionRecords[i].id } }
                        );
                    }
                }
            }
        }
        
        await sendProjectCreationEmail(user.email, user.username, project.title, detectProjectLanguage(project.title), project.id);
        return res.status(201).json({ message: "Project created successfully", project });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}

async function readAllProjects(req, res) {
    try {
        const userId = req.query.userId ? parseInt(req.query.userId) : null;
        const allProjects = await models.Project.findAll({
            where: { isPublished: true },
            order: [['createdAt', 'DESC']],
            include: [{
                model: models.Action,
                separate: true,
                attributes: ["id", "peopleNeeded", "actionLocation", "actionAddress", "tags", "isPaid", "payDescription", "translations", "skills"],
                include: [{ model: models.UserAction, separate: true, attributes: ["userId", "actionId", "realized", "validatedBy", "validatedAt", "quantity", "livrable"], include: [{ model: models.User, attributes: ["credibilityScore", "username", "isBot", "emailVerified", "simule"] }] }]
            }, {
                model: models.Project,
                as: "SubProjects",
                separate: true,
                attributes: ["id", "title", "scope", "location", "labels", "solutionPercent", "isPublished", "isLaunched"],
                include: [{ model: models.Action, separate: true, attributes: ["id", "isPaid", "payDescription", "peopleNeeded", "skills"] }],
                where: { isPublished: true },
                required: false
            },
            {
                model: models.Project,
                as: "ParentProject",
                attributes: ["id", "title", "scope"],
                required: false
            }, {
                model: models.User,
                attributes: ["username", "isBot"]
            }, {
                model: models.User,
                as: "DelegatedUser",
                attributes: ["username", "isBot"]
            }]
        });
        if (!allProjects || allProjects.length === 0)
            return res.status(404).json({ message: "No projects found" });

        // Enrich with vote scores
        const projectVotes = await models.ProjectVote.findAll({
            attributes: [
                'projectId',
                [models.sequelize.fn('SUM', models.sequelize.col('value')), 'score'],
                [models.sequelize.fn('COUNT', models.sequelize.col('ProjectVote.id')), 'voteCount']
            ],
            group: ['projectId']
        });
        const scoreMap = {};
        projectVotes.forEach(v => { scoreMap[v.projectId] = { score: parseInt(v.dataValues.score) || 0, voteCount: parseInt(v.dataValues.voteCount) || 0 }; });

        // Get current user votes if logged in
        let userVotes = {};
        if (userId) {
            const uv = await models.ProjectVote.findAll({ where: { userId } });
            uv.forEach(v => { userVotes[v.projectId] = v.value; });
        }

        const enriched = allProjects.map(p => {
            const pj = p.toJSON();
            const vs = scoreMap[pj.id] || { score: 0, voteCount: 0 };
            pj.voteScore = vs.score;
            pj.voteCount = vs.voteCount;
            pj.userVote = userVotes[pj.id] || 0;
            return pj;
        });

        return res.status(200).json({ message: "Projects Found !", allProjects: enriched });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}

async function readOneProjectById(req, res) {
    try {
        const { id } = req.params;
        const project = await models.Project.findOne({
            where: { id },
            include: [{
                model: models.Action,
                separate: true,
                include: [{ model: models.UserAction, separate: true, attributes: ["userId", "actionId", "realized", "validatedBy", "validatedAt", "quantity", "livrable"], include: [{ model: models.User, attributes: ["credibilityScore", "username", "isBot", "emailVerified", "simule"] }] }]
            }, {
                model: models.User,
                attributes: ["username", "isBot"]
            }, {
                model: models.User,
                as: "DelegatedUser",
                attributes: ["username", "isBot"]
            }, {
                model: models.Project,
                as: "SubProjects",
                attributes: ["id", "title", "scope", "location", "labels", "solutionPercent", "isPublished", "isLaunched"],
                include: [{ model: models.Action, attributes: ["id", "title", "peopleNeeded"] }],
                where: { isPublished: true },
                required: false
            }, {
                model: models.Project,
                // `translations` est necessaire pour que le fil d'Ariane de la
                // fiche projet affiche le titre du parent dans la langue du
                // lecteur. On ne l'ajoute qu'ici : sur les listes, ce champ
                // pese environ 2,2 Ko par projet.
                as: "ParentProject",
                attributes: ["id", "title", "translations"],
                required: false
            }]
        });
        if (!project) return res.status(404).json({ message: "Project not found" });
        // If unpublished, only owner can see it
        if (!project.isPublished) {
            const token = req.headers.authorization && req.headers.authorization.split(' ')[1];
            if (!token) return res.status(403).json({ message: "This project is not published" });
            try {
                const jwt = require('jsonwebtoken');
                const decoded = jwt.verify(token, process.env.JWTKEY || process.env.JWT_SECRET || 'wikiaction-secret-key-2025');
                if (Number(decoded.id) !== Number(project.userId)) {
                    return res.status(403).json({ message: "This project is not published" });
                }
            } catch(e) {
                return res.status(403).json({ message: "This project is not published" });
            }
        }
        // Progression action par action : sert au frontend pour afficher
        // "n/N actions declenchees" (un projet ne se lance que si toutes le sont).
        const demo = inclureSimules(req);
        // Compteurs PUBLICS : les engagements des comptes simules ne sont pas
        // seulement exclus du calcul, ils ne sont pas renvoyes non plus — sinon la
        // fiche afficherait « 0 / 2 450 » avec 2 279 engagees juste en dessous.
        // En mode demo (preproduction, page de pilotage) tout est renvoye.
        // ⛔ Passer par setDataValue : pour une instance Sequelize, `a.UserActions = x`
        // pose une propriete que `toJSON()` ignore (il serialise dataValues) — le
        // filtre semblait alors sans effet.
        if (!demo && Array.isArray(project.Actions)) {
            for (const a of project.Actions) {
                if (Array.isArray(a.UserActions)) {
                    // Meme regle que le comptage (helpers/agents.js) : un engagement
                    // d'agent ne s'affiche que sur une action qui l'accepte et s'il
                    // porte un livrable.
                    const gardes = a.UserActions.filter((ua) => {
                        if (ua.User && ua.User.simule === true) return false;
                        if (ua.User && ua.User.isBot === true) return agentAutorise(a) && livrableFourni(ua);
                        return true;
                    });
                    if (typeof a.setDataValue === "function") a.setDataValue("UserActions", gardes);
                    else a.UserActions = gardes;
                }
            }
        }
        const actionsProgress = computeActionsProgress(project.Actions, { demo });
        // Progression agregee (mode 'somme' ou 'toutes') : le frontend affiche cette valeur
        // au lieu de la recalculer. `sides` n'est rempli qu'en mode 'toutes'.
        const aggregation = aggregateProjectProgress(project.Actions, project.thresholdAggregation, { demo });
        // « Cherche un porteur » : projet publie cree par le compte de semence et que
        // personne n'a encore repris (voir helpers/carrier.js). On renvoie un BOOLEEN —
        // jamais l'adresse du proprietaire, qui n'a rien a faire dans une reponse publique.
        const seekingCarrier = await chercheUnPorteur(project);
        return res.status(200).json({
            message: "Project Found !",
            project: { ...project.toJSON(), seekingCarrier },
            actionsProgress,
            aggregation,
        });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}

async function updateProject(req, res) {
    try {
        const { id } = req.params;
        const { title, description, solution, mobilization, dataMethod, start, end, scope, collection, location, labels, parentProjectId, solutionPercent, translations } = req.body;
        const { user: userData } = req;
        const project = await models.Project.findOne({ where: { id } });
        if (!project) return res.status(404).json({ message: "Project not found" });
        if (project.userId !== userData.id)
            return res.status(403).json({ message: "Unauthorized: you are not the owner of this project" });
        // Refus explicite : un projet qui a des sous-projets ne peut pas passer en 'toutes'
        // (l'agregation de branche ne gere pas ce mode — le % serait faux).
        if (req.body.thresholdAggregation === 'toutes' && project.thresholdAggregation !== 'toutes') {
            const childCount = await models.Project.count({ where: { parentProjectId: id } });
            if (childCount > 0) {
                return res.status(400).json({
                    message: "Ce projet a des sous-projets : le mode « chaque côté à son seuil » n'est pas encore géré par l'agrégation de branche. Retirez ou déliez les sous-projets d'abord.",
                    subProjects: childCount,
                });
            }
        }
        await project.update({ title, description, solution, mobilization, dataMethod: (dataMethod === undefined ? project.dataMethod : (dataMethod || null)), start: start || null, end: end || null, scope, collection, location, labels, parentProjectId, solutionPercent, translations: translations || project.translations || {}, thresholdAggregation: (req.body.thresholdAggregation === 'toutes' || req.body.thresholdAggregation === 'somme') ? req.body.thresholdAggregation : (project.thresholdAggregation || 'somme') });

        // If actions are provided, preserve existing ones (by ID), create new ones, delete removed ones
        const actions = req.body.actions;
        if (actions && Array.isArray(actions)) {
            const existingIds = actions.filter(a => a.id).map(a => a.id);
            const newActions = actions.filter(a => !a.id);

            // Delete actions that are no longer in the list
            if (existingIds.length > 0) {
                await models.Action.destroy({ where: { projectId: id, id: { [models.Sequelize.Op.notIn]: existingIds } } });
            } else {
                await models.Action.destroy({ where: { projectId: id } });
            }

            // Create only new actions (those without an ID)
            // ⛔ `actionRecords` etait declare DANS ce bloc mais utilise plus bas
            // (boucle allActionUuids, resolution des dependances) : hors portee des
            // qu'une action du bloc sortait, donc ReferenceError -> 500 a CHAQUE
            // modification de projet comportant une nouvelle action. Trouve par le
            // controle eslint `no-undef` du 25 sept 2026 (l'erreur n'existait que
            // dans le chemin d'execution, invisible a node --check).
            let actionRecords = [];
            if (newActions.length > 0) {
                actionRecords = newActions.map(a => ({
                    id: uuidv4(), projectId: id, title: a.title,
                    contains: a.contains || a.desc || a.description || '',
                    peopleNeeded: a.peopleNeeded || a.seuil || 1,
                    peopleThreshold: String(a.peopleNeeded || a.seuil || 1),
                    actionType: a.actionType || 'one-time',
                    actionDays: a.actionDays ? (function() {
                        const dayMap = {mon:1,tue:2,wed:3,thu:4,fri:5,sat:6,sun:7};
                        const raw = typeof a.actionDays === 'string' ? a.actionDays.split(',').filter(Boolean) : a.actionDays;
                        return raw.map(d => dayMap[d] || parseInt(d) || 0).filter(d => d > 0);
                    })() : [],
                    start: a.start || start || null,
                    end: a.end || end || null,
                    actB4Threshold: a.actB4Threshold || '0',
                    actionDependance: a.actionDependance || '0',
                    actionLocation: a.actionLocation || 'online',
                    actionAddress: a.actionAddress || null,
                    deadlineValue: a.deadlineValue || 0,
                    deadlineUnit: a.deadlineUnit || 'days',
                    workDurationValue: a.workDurationValue || 0,
                    workDurationUnit: a.workDurationUnit || 'days',
                    allowExtraSigners: a.allowExtraSigners || false,
                    tags: a.tags || [],
                    isPaid: a.isPaid || false,
                    payDescription: a.payDescription || null,
                    engagementUnit: a.engagementUnit || null,
                    maxPerPerson: a.maxPerPerson || null,
                    agentPolicy: politiqueValide(a.agentPolicy || politiqueParDefaut(a)),
                    translations: a.translations || {}
                }));
                await models.Action.bulkCreate(actionRecords);
            }

            // Build index-to-UUID map for dependency resolution
            // Existing actions come first (by order in payload), then new actions
            const allActionUuids = [];
            let newIdx = 0;
            for (let i = 0; i < actions.length; i++) {
                if (actions[i].id) {
                    allActionUuids[i] = actions[i].id;
                } else {
                    if (newIdx < actionRecords.length) {
                        allActionUuids[i] = actionRecords[newIdx].id;
                    }
                    newIdx++;
                }
            }

            // Resolve action dependencies for ALL actions
            for (let i = 0; i < actions.length; i++) {
                const a = actions[i];
                if (a.actionDependance === '1' && a.actionDependanceIds && a.actionDependanceIds.length > 0) {
                    const depIdx = parseInt(a.actionDependanceIds[0]);
                    if (depIdx >= 0 && depIdx < allActionUuids.length && depIdx !== i && allActionUuids[depIdx]) {
                        await models.Action.update(
                            { actionDependance: 'dep:' + allActionUuids[depIdx] },
                            { where: { id: allActionUuids[i] } }
                        );
                    }
                }
            }

            // Update existing actions (translations & fields)
            const existingActions = actions.filter(a => a.id);
            for (const a of existingActions) {
                await models.Action.update({
                    ...(a.title ? { title: a.title } : {}),
                    ...(a.contains ? { contains: a.contains || a.desc || a.description } : {}),
                    ...(a.peopleNeeded ? { peopleNeeded: a.peopleNeeded } : {}),
                    ...(a.actionType ? { actionType: a.actionType } : {}),
                    ...(a.actionLocation ? { actionLocation: a.actionLocation } : {}),
                    ...(a.actionAddress !== undefined ? { actionAddress: a.actionAddress } : {}),
                    ...(a.tags ? { tags: a.tags } : {}),
                    ...(a.isPaid !== undefined ? { isPaid: a.isPaid } : {}),
                    ...(a.payDescription !== undefined ? { payDescription: a.payDescription } : {}),
                    ...(a.engagementUnit !== undefined ? { engagementUnit: a.engagementUnit } : {}),
                    ...(a.maxPerPerson !== undefined ? { maxPerPerson: a.maxPerPerson } : {}),
                    ...(a.agentPolicy ? { agentPolicy: politiqueValide(a.agentPolicy) } : {}),
                    translations: a.translations || {}
                }, { where: { id: a.id, projectId: id } });
            }
        }

        await sendProjectUpdateEmail(userData.email, userData.username, project.title, detectProjectLanguage(project.title), project.id);
        return res.status(200).json({ message: "Project updated successfully", project });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}

async function toggleLaunchProject(req, res) {
    try {
        const { id } = req.params;
        const { isLaunched } = req.body;
        const { user: userData } = req;
        const project = await models.Project.findOne({ where: { id } });
        if (!project) return res.status(404).json({ message: "Project not found" });
        if (project.userId !== userData.id)
            return res.status(403).json({ message: "Unauthorized" });

        // Garde-fou : un projet ne se lance que si CHAQUE action a atteint son propre seuil.
        // Le seuil global (somme des seuils) peut afficher 100 % alors que des actions sont
        // encore a 0 : dans ce cas le projet est incomplet, il ne doit pas demarrer.
        // Depassement de capacite => projet bis / antenne, pas un seuil gonfle.
        if (isLaunched === true && project.isLaunched !== true) {
            const progress = await getActionsProgress(id, { demo: modeDemo(req) });
            if (!progress.allMet) {
                return res.status(409).json({
                    message: "Les conditions de démarrage ne sont pas toutes atteintes : chaque action marquée « avant le seuil » doit avoir atteint son seuil.",
                    actionsMet: progress.actionsMet,
                    actionsTotal: progress.actionsTotal,
                    unmet: progress.unmet,
                });
            }
            // Mode 'toutes' (marche a deux cotes) : les actions qui ATTENDENT le seuil sont
            // elles aussi bloquantes au lancement. Sans ce garde-fou un projet affichant
            // 0 % (aucun voyageur) pourrait etre lance des que ses actions preparatoires
            // sont pretes — le marche ne s'ouvre pourtant pas.
            if (project.thresholdAggregation === 'toutes') {
                const projectWithActions = await models.Project.findByPk(id, {
                    include: [{
                        model: models.Action,
                        include: [{
                            model: models.UserAction,
                            attributes: ['quantity'],
                            include: [{ model: models.User, attributes: ['emailVerified'] }],
                        }],
                    }],
                });
                const agg = aggregateProjectProgress(projectWithActions.Actions, 'toutes', { demo: modeDemo(req) });
                if (agg.progress < 1) {
                    return res.status(409).json({
                        message: "Lancement refusé en mode « chaque côté à son seuil » : un côté n'a pas atteint son seuil.",
                        thresholdAggregation: 'toutes',
                        progress: agg.progress,
                        blocking: agg.bottleneck,
                        sides: agg.sides,
                    });
                }
            }
        }

        await project.update({ isLaunched });
        return res.status(200).json({ message: "Project launch status updated", project });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}

async function readProjectsByUserId(req, res) {
    try {
        const { user: userData } = req;
        const projects = await models.Project.findAll({
            where: { userId: userData.id },
            include: [
                { model: models.User, attributes: ["username", "isBot"] },
                { model: models.Action, separate: true, include: [{ model: models.UserAction, separate: true, attributes: ["userId", "actionId", "realized", "validatedBy", "validatedAt", "quantity", "livrable"], include: [{ model: models.User, attributes: ["credibilityScore", "username", "isBot", "emailVerified", "simule"] }] }] }
            ]
        });
        return res.status(200).json({
            message: "Projects by user retrieved successfully",
            // Progression calculee cote serveur (une seule source pour les 4 rendus de carte).
            // `sides` n'est rempli qu'en mode 'toutes'.
            projects: projects.map(p => {
                const j = p.toJSON();
                const mode = j.thresholdAggregation === 'toutes' ? 'toutes' : 'somme';
                const agg = aggregateProjectProgress(j.Actions, mode, { demo: inclureSimules(req) });
                j.thresholdAggregation = mode;
                j.progress = agg.progress;
                if (agg.sides.length) j.sides = agg.sides;
                return j;
            }),
        });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}

async function deleteProject(req, res) {
    try {
        const { projectId } = req.query;
        const { user: userData } = req;
        const project = await models.Project.findOne({ where: { id: projectId } });
        if (!project) return res.status(404).json({ message: "Project not found" });
        if (project.userId !== userData.id)
            return res.status(403).json({ message: "Unauthorized: you are not the owner of this project" });
        await project.destroy();
        await sendDeletionEmail(userData.email, userData.username, project.title, true, detectProjectLanguage(project.title));
        return res.status(200).json({ message: "Project deleted successfully", deletedRows: 1 });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}

// Transfer project ownership to another user
async function delegateProject(req, res) {
    try {
        const { id } = req.params;
        const { newOwnerEmail } = req.body;
        const { user: userData } = req;

        if (!newOwnerEmail) return res.status(400).json({ message: "New owner email is required" });

        const project = await models.Project.findOne({ where: { id } });
        if (!project) return res.status(404).json({ message: "Project not found" });
        if (project.userId !== userData.id)
            return res.status(403).json({ message: "Unauthorized: you are not the owner" });

        const newUser = await models.User.findOne({ where: { email: newOwnerEmail } });
        if (!newUser) return res.status(404).json({ message: "User not found with this email" });
        if (newUser.id === userData.id)
            return res.status(400).json({ message: "You are already the owner" });

        await project.update({ userId: newUser.id, email: newUser.email });
        return res.status(200).json({ message: "Project delegated successfully", project });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}


// ─── Reprendre un projet sans porteur ────────────────────────────────────────
// Le projet passe au membre qui clique : il en devient PROPRIETAIRE (il pourra le
// modifier, le depublier, le supprimer). Decision d'Andre (25 sept 2026).
//
// Conditions strictes, pour que personne ne puisse s'approprier le projet d'un
// membre reel :
//   - projet publie ;
//   - proprietaire actuel = COMPTE DE SEMENCE (catalogue de depart) ;
//   - aucune delegation en cours ;
//   - repreneur connecte, adresse confirmee, non bot, et pas un compte de semence.
async function claimProject(req, res) {
    try {
        const { id } = req.params;
        const { user: userData } = req;
        const project = await models.Project.findOne({ where: { id } });
        if (!project) return res.status(404).json({ message: "Project not found" });
        if (!project.isPublished) {
            return res.status(403).json({ message: "Ce projet n'est pas publie." });
        }

        const ids = await idsComptesSemence();
        if (estCompteSemenceId(userData.id, ids)) {
            return res.status(403).json({
                message: "Ce projet fait deja partie du catalogue : cree ton propre projet au lieu de reprendre celui-ci.",
            });
        }
        if (project.delegatedTo || !estCompteSemenceId(project.userId, ids)) {
            return res.status(409).json({ message: "Ce projet a deja un porteur." });
        }

        const repreneur = await models.User.findByPk(userData.id, {
            attributes: ["id", "email", "isBot", "emailVerified"],
        });
        if (!repreneur) return res.status(401).json({ message: "Invalid or expired token" });
        if (repreneur.isBot) {
            return res.status(403).json({ message: "Un compte automatise ne peut pas reprendre un projet." });
        }
        // On ne confie un projet qu'a une adresse confirmee : un porteur injoignable
        // ne peut ni repondre aux engages ni recevoir les courriels du projet.
        if (!repreneur.emailVerified) {
            return res.status(403).json({ message: "Confirmez votre adresse courriel avant de reprendre un projet." });
        }

        await project.update({
            userId: repreneur.id,
            email: repreneur.email,
            delegatedTo: null,
            delegatedAt: null,
        });
        console.log(`[PROJET] reprise : ${repreneur.email} devient porteur de ${project.id} (${project.title})`);
        return res.status(200).json({
            message: "Projet repris",
            project: { id: project.id, userId: project.userId, title: project.title, seekingCarrier: false },
        });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}

async function togglePublished(req, res) {
    try {
        const { id } = req.params;
        const { isPublished } = req.body;
        const { user: userData } = req;
        const project = await models.Project.findOne({ where: { id } });
        if (!project) return res.status(404).json({ message: "Project not found" });
        if (project.userId !== userData.id)
            return res.status(403).json({ message: "Unauthorized" });
        const cible = isPublished !== undefined ? isPublished : !project.isPublished;
        // Garde-fou : un projet publie sans aucune action (et sans sous-projet publie)
        // affiche un seuil de 0 — bulle « 0 / 0 » dans le graphique, aucun engagement
        // possible. On refuse la publication plutot que de laisser passer un projet vide.
        if (cible) {
            const nbActions = await models.Action.count({ where: { projectId: id } });
            const nbSousProjets = await models.Project.count({ where: { parentProjectId: id, isPublished: true } });
            if (nbActions === 0 && nbSousProjets === 0) {
                return res.status(400).json({ message: "Un projet doit porter au moins une action (ou un sous-projet publie) avant d'etre publie" });
            }
        }
        await project.update({ isPublished: cible });
        return res.status(200).json({ message: "Project publication status updated", project: { id: project.id, isPublished: project.isPublished } });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}



// Static FSA centroid lookup for Canadian postal codes (Montreal H-prefix)
const FSA_CENTROIDS = {
    // Montreal
    "H1A": {lat:45.6881,lon:-73.4863},"H1B":{lat:45.6270,lon:-73.5319},"H1C":{lat:45.6361,lon:-73.5937},
    "H1E":{lat:45.6079,lon:-73.6120},"H1G":{lat:45.5820,lon:-73.6387},"H1H":{lat:45.5926,lon:-73.5662},
    "H1J":{lat:45.5478,lon:-73.6716},"H1K":{lat:45.5651,lon:-73.5836},"H1L":{lat:45.5728,lon:-73.5428},
    "H1M":{lat:45.5519,lon:-73.5397},"H1N":{lat:45.5412,lon:-73.5271},"H1P":{lat:45.5367,lon:-73.5149},
    "H1R":{lat:45.5331,lon:-73.5670},"H1S":{lat:45.5237,lon:-73.5946},"H1T":{lat:45.5300,lon:-73.6189},
    "H1V":{lat:45.5053,lon:-73.6268},"H1W":{lat:45.5114,lon:-73.5685},"H1X":{lat:45.5380,lon:-73.6310},
    "H1Y":{lat:45.4948,lon:-73.5359},"H2A":{lat:45.5167,lon:-73.5833},"H2B":{lat:45.5310,lon:-73.6500},
    "H2C":{lat:45.5050,lon:-73.5650},"H2E":{lat:45.5356,lon:-73.6100},"H2G":{lat:45.5127,lon:-73.5968},
    "H2H":{lat:45.5200,lon:-73.5770},"H2J":{lat:45.5278,lon:-73.5700},"H2K":{lat:45.5356,lon:-73.5571},
    "H2L":{lat:45.5250,lon:-73.5625},"H2M":{lat:45.5400,lon:-73.6050},"H2N":{lat:45.5550,lon:-73.7100},
    "H2P":{lat:45.5100,lon:-73.6900},"H2R":{lat:45.5435,lon:-73.6385},"H2S":{lat:45.5278,lon:-73.6050},
    "H2T":{lat:45.5180,lon:-73.6150},"H2V":{lat:45.5200,lon:-73.6050},"H2W":{lat:45.5100,lon:-73.5850},
    "H2X":{lat:45.5083,lon:-73.5617},"H2Y":{lat:45.5050,lon:-73.5550},"H2Z":{lat:45.5000,lon:-73.5500},
    "H3A":{lat:45.5040,lon:-73.5740},"H3B":{lat:45.4980,lon:-73.5680},"H3C":{lat:45.5000,lon:-73.5600},
    "H3E":{lat:45.4773,lon:-73.5567},"H3G":{lat:45.4950,lon:-73.5700},"H3H":{lat:45.4900,lon:-73.5750},
    "H3J":{lat:45.4917,lon:-73.5883},"H3K":{lat:45.4800,lon:-73.5700},"H3L":{lat:45.5630,lon:-73.7400},
    "H3M":{lat:45.5530,lon:-73.7200},"H3N":{lat:45.4800,lon:-73.6300},"H3R":{lat:45.4850,lon:-73.6350},
    "H3S":{lat:45.4900,lon:-73.6450},"H3T":{lat:45.4980,lon:-73.6350},"H3V":{lat:45.4750,lon:-73.6200},
    "H3W":{lat:45.5580,lon:-73.7600},"H3X":{lat:45.4800,lon:-73.7400},"H3Y":{lat:45.4700,lon:-73.7300},
    "H3Z":{lat:45.4700,lon:-73.6900},
    "H4A":{lat:45.4690,lon:-73.5860},"H4B":{lat:45.4650,lon:-73.6000},"H4C":{lat:45.4600,lon:-73.5800},
    "H4E":{lat:45.4550,lon:-73.5850},"H4G":{lat:45.4517,lon:-73.5833},"H4H":{lat:45.4450,lon:-73.6600},
    "H4J":{lat:45.4800,lon:-73.7000},"H4K":{lat:45.4700,lon:-73.6700},"H4L":{lat:45.5350,lon:-73.7200},
    "H4M":{lat:45.5250,lon:-73.7000},"H4N":{lat:45.5100,lon:-73.7000},"H4P":{lat:45.4850,lon:-73.6150},
    "H4R":{lat:45.5250,lon:-73.6850},"H4S":{lat:45.5100,lon:-73.7300},"H4T":{lat:45.5050,lon:-73.7400},
    "H4V":{lat:45.4650,lon:-73.6200},"H4W":{lat:45.4550,lon:-73.7200},"H4X":{lat:45.4500,lon:-73.6800},
    // Laval
    "H7A":{lat:45.5800,lon:-73.7100},"H7B":{lat:45.6100,lon:-73.7400},"H7C":{lat:45.5600,lon:-73.7800},
    "H7E":{lat:45.5700,lon:-73.7300},"H7G":{lat:45.5900,lon:-73.7600},"H7H":{lat:45.6200,lon:-73.7900},
    "H7J":{lat:45.6100,lon:-73.8100},"H7K":{lat:45.6400,lon:-73.7700},"H7L":{lat:45.5800,lon:-73.8200},
    "H7M":{lat:45.5600,lon:-73.7100},"H7N":{lat:45.5500,lon:-73.7400},"H7P":{lat:45.5800,lon:-73.6800},
    "H7R":{lat:45.5500,lon:-73.7700},"H7S":{lat:45.5700,lon:-73.8100},"H7T":{lat:45.5600,lon:-73.6900},
    "H7V":{lat:45.5400,lon:-73.8000},"H7W":{lat:45.5500,lon:-73.8300},"H7X":{lat:45.6000,lon:-73.8300},
    "H7Y":{lat:45.6200,lon:-73.8500},"H7Z":{lat:45.6300,lon:-73.8600},
    // Longueuil / South Shore
    "J4K":{lat:45.5300,lon:-73.5100},"J4L":{lat:45.5100,lon:-73.4800},"J4M":{lat:45.5200,lon:-73.4600},
    "J4N":{lat:45.5000,lon:-73.4500},"J4P":{lat:45.5100,lon:-73.5000},"J4R":{lat:45.5000,lon:-73.5100},
    "J4S":{lat:45.4900,lon:-73.4900},"J4T":{lat:45.5100,lon:-73.4700},"J4V":{lat:45.4800,lon:-73.4700},
    "J4W":{lat:45.5200,lon:-73.5000},"J4X":{lat:45.4900,lon:-73.5200},
};

async function getSignerMap(req, res) {
    try {
        const { id } = req.params;
        const project = await models.Project.findOne({
            where: { id },
            include: [{
                model: models.Action,
                include: [{
                    model: models.UserAction,
                    attributes: ["userId", "actionId"],
                    include: [{ model: models.User, attributes: ["id", "username", "postalCode", "isBot", "simule"] }]
                }]
            }]
        });
        if (!project) return res.status(404).json({ message: "Project not found" });
        // Block access to unpublished projects (unless owner)
        if (!project.isPublished) {
            const token = req.headers.authorization && req.headers.authorization.split(' ')[1];
            if (!token) return res.status(403).json({ message: "This project is not published" });
            try {
                const jwt = require('jsonwebtoken');
                const decoded = jwt.verify(token, process.env.JWT_SECRET || process.env.JWTKEY || 'wikiaction-secret-key');
                if (Number(decoded.id) !== Number(project.userId)) {
                    return res.status(403).json({ message: "This project is not published" });
                }
            } catch(e) {
                return res.status(403).json({ message: "This project is not published" });
            }
        }

        // Collect FSA -> { users, actions } from signers of physical actions
        // ⛔ Les comptes simules (jeu de donnees) ne figurent pas sur la carte du
        // reseau : 4 601 d'entre eux ont un code postal et rempliraient la carte de
        // membres qui n'existent pas. Le mode demo les reaffiche.
        const demo = inclureSimules(req);
        const fsaData = {};
        const actions = project.Actions || [];
        actions.forEach(a => {
            if (a.actionLocation === 'online') return;
            (a.UserActions || []).forEach(ua => {
                if (ua.User && ua.User.simule === true && !demo) return;
                if (ua.User && ua.User.postalCode && ua.User.postalCode.trim()) {
                    const fsa = ua.User.postalCode.trim().substring(0, 3).toUpperCase();
                    if (fsa.length < 2) return;
                    if (!fsaData[fsa]) fsaData[fsa] = { users: {}, actions: {} };
                    fsaData[fsa].users[ua.User.id] = { id: ua.User.id, username: ua.User.username };
                    fsaData[fsa].actions[a.id] = { id: a.id, title: a.title };
                }
            });
        });

        // Geocode each FSA - static table first, then Nominatim fallback
        const https = require("https");
        async function geocodeFSA(fsa) {
            // 1. Static centroid table
            if (FSA_CENTROIDS[fsa]) return FSA_CENTROIDS[fsa];
            // 2. Runtime cache
            const cacheKey = "FSA:" + fsa;
            if (_geocodeCache.has(cacheKey)) return _geocodeCache.get(cacheKey);
            // 3. Nominatim fallback with province context
            await new Promise(r => setTimeout(r, 1100));
            return new Promise((resolve) => {
                const query = fsa + ", Canada";
                const url = "https://nominatim.openstreetmap.org/search?format=json&q=" + encodeURIComponent(query) + "&limit=1";
                https.get(url, { headers: { "User-Agent": "WikiactionBot/1.0" } }, (resp) => {
                    let data = "";
                    resp.on("data", (chunk) => data += chunk);
                    resp.on("end", () => {
                        try {
                            const results = JSON.parse(data);
                            if (results.length > 0) {
                                const result = { lat: parseFloat(results[0].lat), lon: parseFloat(results[0].lon) };
                                _geocodeCache.set(cacheKey, result);
                                _saveGeocodeCache();
                                resolve(result);
                            } else { resolve(null); }
                        } catch(e) { resolve(null); }
                    });
                }).on("error", () => resolve(null));
            });
        }

        const markers = [];
        for (const [fsa, info] of Object.entries(fsaData)) {
            const geo = await geocodeFSA(fsa);
            if (!geo) continue;
            const signers = Object.values(info.users);
            const actList = Object.values(info.actions);
            markers.push({
                lat: geo.lat,
                lon: geo.lon,
                fsa: fsa,
                count: signers.length,
                userIds: signers.map(s => s.id),
                signers: signers,
                actions: actList
            });
        }

        return res.status(200).json({
            scope: project.scope,
            location: project.location,
            markers: markers
        });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}

// -- Map Markers: geocode project locations with persistent file cache --
const path = require("path");
const fs = require("fs");
const GEOCACHE_FILE = path.join(__dirname, "..", "geocode_cache.json");
let _geocodeCache = new Map();
try {
    const raw = fs.readFileSync(GEOCACHE_FILE, "utf8");
    const obj = JSON.parse(raw);
    for (const [k, v] of Object.entries(obj)) {
        _geocodeCache.set(k, v);
    }
    console.log("Geocode cache loaded:", _geocodeCache.size, "entries");
} catch(e) { /* first run */ }

function _saveGeocodeCache() {
    const obj = {};
    for (const [k, v] of _geocodeCache) { obj[k] = v; }
    try { fs.writeFileSync(GEOCACHE_FILE, JSON.stringify(obj, null, 2)); } catch(e) {}
}

async function getMapMarkers(req, res) {
    try {
        const demo = inclureSimules(req);
        const projects = await models.Project.findAll({
            where: { isPublished: true },
            attributes: ["id", "title", "description", "scope", "location", "labels", "isLaunched", "collection"],
            include: [{
                model: models.Action,
                attributes: ["id", "title", "peopleNeeded", "tags", "isPaid", "payDescription", "actionLocation", "actionAddress"],
                include: [{ model: models.UserAction, attributes: ["userId", "actionId"],
                    include: [{ model: models.User, attributes: ["credibilityScore", "isBot", "emailVerified"] }]
                }]
            }],
            order: [["createdAt", "DESC"]],
        });

        const https = require("https");
        async function geocode(query) {
            if (!query || query.trim() === "") return null;
            if (_geocodeCache.has(query)) return _geocodeCache.get(query);
            await new Promise(r => setTimeout(r, 1100));
            return new Promise((resolve) => {
                const url = "https://nominatim.openstreetmap.org/search?format=json&q=" + encodeURIComponent(query) + "&limit=1";
                https.get(url, { headers: { "User-Agent": "WikiactionBot/1.0" } }, (resp) => {
                    let data = "";
                    resp.on("data", (chunk) => { data += chunk; });
                    resp.on("end", () => {
                        try {
                            const results = JSON.parse(data);
                            if (results && results.length) {
                                const r = { lat: parseFloat(results[0].lat), lon: parseFloat(results[0].lon) };
                                _geocodeCache.set(query, r);
                                _saveGeocodeCache();
                                resolve(r);
                            } else { _geocodeCache.set(query, null); _saveGeocodeCache(); resolve(null); }
                        } catch(e) { resolve(null); }
                    });
                }).on("error", () => resolve(null));
                setTimeout(() => resolve(null), 4000);
            });
        }

        const markers = [];
        const pending = [];
        for (const p of projects) {
            const loc = p.location || "";
            if (!loc || loc === "Online / Worldwide") {
                markers.push({ id: p.id, title: p.title, description: p.description, scope: p.scope, collection: p.collection, isLaunched: p.isLaunched, location: loc, lat: null, lon: null, actions: (p.Actions||[]).length });
                continue;
            }
            // Ne JAMAIS bloquer la reponse sur le geocodage Nominatim (limite 1 req/s).
            // Lieu deja en cache -> coordonnees immediates. Lieu inconnu -> marqueur sans
            // coordonnees tout de suite, geocodage lance en tache de fond pour les appels suivants.
            let geo = null;
            if (_geocodeCache.has(loc)) {
                geo = _geocodeCache.get(loc);
            } else {
                pending.push(loc);
            }
            markers.push({ id: p.id, title: p.title, description: p.description, scope: p.scope, collection: p.collection, isLaunched: p.isLaunched, location: loc, lat: geo ? geo.lat : null, lon: geo ? geo.lon : null, actions: (p.Actions||[]).length });
        }
        if (pending.length) {
            const seen = new Set();
            (async () => {
                for (const loc of pending) {
                    if (seen.has(loc)) continue;
                    seen.add(loc);
                    try { await geocode(loc); } catch(e) {}
                }
            })();
        }
        return res.status(200).json({ markers });
    } catch(error) {
        console.error("getMapMarkers error:", error);
        return res.status(500).json({ message: error.message });
    }
}

// -- Endpoint ALLEGE pour le graphique a bulles de l'accueil --
// Le graphique n'a besoin que du titre traduit, du nombre de signataires et du seuil.
// /readAllProjects renvoyait ~19 Mo (produit cartesien actions x engagements) pour
// afficher 21 bulles. Ici : 3 requetes agregees -> quelques centaines de Ko.
async function getBubbleData(req, res) {
    try {
        const S = models.sequelize;
        // parentProjectId est indispensable au graphique : un projet parent porte
        // rarement ses propres actions (le seuil vit dans ses sous-projets). Sans
        // cette colonne, un parent sans action sortait a `needed: 0` -> la bulle
        // affichait « 0 / 0 » et un ratio arbitraire. Le frontend agrege la branche
        // (getRollupThreshold, meme regle que la liste des projets).
        const demo = inclureSimules(req);
        const projects = await models.Project.findAll({
            where: { isPublished: true },
            attributes: ["id", "title", "translations", "scope", "isLaunched", "collection", "createdAt", "thresholdAggregation", "parentProjectId"],
        });

        const actions = await models.Action.findAll({
            attributes: ["id", "projectId", "title", "peopleNeeded", "engagementUnit", "actB4Threshold", "agentPolicy"],
            raw: true,
        });

        // Comptage par action : SUM(quantity) si unite d'engagement, sinon COUNT des engagements.
        // Fidele a rawSignerCount() du frontend, qui fait `ua.quantity || 1`.
        // ⛔ Le JOIN sur Users avec `emailVerified: true` ecarte les engagements
        // des adresses non confirmees (cf. engagementCompte dans projectThreshold.js).
        // ⛔ On groupe AUSSI par type de compte et par presence d'un livrable : les
        // engagements d'AGENTS ne comptent que sur les actions qui les acceptent, et
        // seulement s'ils portent un livrable (helpers/agents.js). Le regroupement
        // permet d'appliquer la politique de chaque action sans requete par action.
        const rows = await models.UserAction.findAll({
            attributes: [
                "actionId",
                [S.literal('"User"."isBot"'), "estAgent"],
                [S.literal(`("UserAction"."livrable" IS NOT NULL AND btrim("UserAction"."livrable") <> '')`), "aUnLivrable"],
                [S.fn("COUNT", S.literal("*")), "cnt"],
                [S.fn("SUM", S.fn("COALESCE", S.fn("NULLIF", S.col("quantity"), 0), 1)), "qty"],
            ],
            // ⛔ INNER JOIN : ecarte les engagements des adresses non confirmees
            // (cf. engagementCompte). `required: true` est indispensable — un LEFT
            // JOIN laisserait passer les lignes ou User est NULL.
            include: [{
                model: models.User,
                attributes: [],
                required: true,
                where: { emailVerified: true, ...(demo ? {} : { simule: false }) },
            }],
            group: ["actionId", S.literal('"User"."isBot"'), S.literal(`("UserAction"."livrable" IS NOT NULL AND btrim("UserAction"."livrable") <> '')`)],
            raw: true,
        });
        const counts = new Map();
        for (const r of rows) {
            const cur = counts.get(r.actionId) || { humains: 0, qtyHumains: 0, agentsAvec: 0, qtyAgentsAvec: 0, agentsSans: 0 };
            const cnt = parseInt(r.cnt, 10) || 0;
            const qty = parseInt(r.qty, 10) || 0;
            if (r.estAgent) {
                if (r.aUnLivrable) { cur.agentsAvec += cnt; cur.qtyAgentsAvec += qty; }
                else cur.agentsSans += cnt;
            } else {
                cur.humains += cnt;
                cur.qtyHumains += qty;
            }
            counts.set(r.actionId, cur);
        }
        const byProject = new Map();
        for (const a of actions) {
            const c = counts.get(a.id) || { humains: 0, qtyHumains: 0, agentsAvec: 0, qtyAgentsAvec: 0, agentsSans: 0 };
            const signers = compteSelonPolitique(c, a);
            const cur = byProject.get(a.projectId) || { signers: 0, needed: 0, rows: [] };
            cur.signers += signers;
            cur.needed += (a.peopleNeeded || 1);
            cur.rows.push({
                id: a.id,
                title: a.title,
                needed: a.peopleNeeded || 0,
                engaged: signers,
                blocking: a.actB4Threshold === "1" || a.actB4Threshold === "active",
            });
            byProject.set(a.projectId, cur);
        }

        const out = projects.map((p) => {
            const agg = byProject.get(p.id) || { signers: 0, needed: 0, rows: [] };
            // Mode 'toutes' : le chiffre montre le COTE BLOQUANT (ex. 0/600 voyageurs)
            // et non la somme — sinon l'etiquette contredirait la couleur de la bulle.
            const mode = p.thresholdAggregation === "toutes" ? "toutes" : "somme";
            const aggregation = mode === "toutes" ? aggregateRows(agg.rows, "toutes") : null;
            const shownSigners = aggregation && aggregation.bottleneck
                ? aggregation.bottleneck.engaged
                : agg.signers;
            const shownNeeded = aggregation && aggregation.bottleneck
                ? aggregation.bottleneck.needed
                : agg.needed;
            // translations complet pese ~2,2 Ko par projet : on ne garde que les titres
            let titles = null;
            if (p.translations && typeof p.translations === "object") {
                titles = {};
                for (const lang of Object.keys(p.translations)) {
                    const t = p.translations[lang];
                    if (t && typeof t === "object" && t.title) titles[lang] = { title: t.title };
                }
            }
            return {
                id: p.id,
                title: p.title,
                translations: titles,
                scope: p.scope,
                isLaunched: p.isLaunched,
                collection: p.collection,
                createdAt: p.createdAt,
                // Necessaire a l'agregation de la branche cote frontend (cf. plus haut).
                parentProjectId: p.parentProjectId || null,
                signers: shownSigners,
                needed: shownNeeded,
                thresholdAggregation: mode,
                progress: aggregation ? aggregation.progress : undefined,
                sides: aggregation && aggregation.sides.length ? aggregation.sides : undefined,
            };
        });

        return res.status(200).json({ projects: out });
    } catch (error) {
        console.error("getBubbleData error:", error);
        return res.status(500).json({ message: error.message });
    }
}

// -- Endpoint ALLEGE pour la liste des projets (/projects) --
// Meme principe que bubbleData : les 86k engagements sont agreges en SQL au lieu
// d'etre renvoyes en detail (~19 Mo). Les traductions sont reduites a
// title + description, les seuls champs utilises par la liste.
// Fidelite : needed avec `|| 0` (comme loadProjects, alors que le graphique utilise `|| 1`),
// weighted = somme des credibilityScore (weightedSigned du frontend), userVote defaut 0.
async function getListData(req, res) {
    try {
        const S = models.sequelize;
        const userId = req.query.userId ? parseInt(req.query.userId) : null;

        const demo = inclureSimules(req);
        const projects = await models.Project.findAll({
            where: { isPublished: true },
            order: [["createdAt", "DESC"]],
            attributes: ["id", "title", "description", "translations", "scope", "location", "labels",
                         "isLaunched", "collection", "solutionPercent", "createdAt", "thresholdAggregation",
                         // userId est indispensable au statut « cherche un porteur » : sans lui,
                         // la comparaison avec les comptes de semence portait sur `undefined`
                         // et TOUS les projets ressortaient comme ayant un porteur.
                         "userId"],
            include: [
                {
                    model: models.Project,
                    as: "SubProjects",
                    separate: true,
                    required: false,
                    where: { isPublished: true },
                    attributes: ["id"],
                    include: [{ model: models.Action, attributes: ["id", "isPaid"] }],
                },
                { model: models.Project, as: "ParentProject", required: false, attributes: ["id", "title", "scope"] },
                { model: models.User, attributes: ["username", "isBot"] },
                { model: models.User, as: "DelegatedUser", required: false, attributes: ["username", "isBot"] },
            ],
        });

        const actions = await models.Action.findAll({
            attributes: ["id", "projectId", "title", "peopleNeeded", "engagementUnit", "isPaid", "actB4Threshold", "agentPolicy"],
            raw: true,
        });

        const rows = await models.UserAction.findAll({
            attributes: [
                "actionId",
                // Meme regroupement que bubbleData : humains / agents avec livrable /
                // agents sans livrable (cf. helpers/agents.js).
                [S.literal('"User"."isBot"'), "estAgent"],
                [S.literal(`("UserAction"."livrable" IS NOT NULL AND btrim("UserAction"."livrable") <> '')`), "aUnLivrable"],
                [S.fn("COUNT", S.literal("*")), "cnt"],
                [S.fn("SUM", S.fn("COALESCE", S.fn("NULLIF", S.col("quantity"), 0), 1)), "qty"],
                [S.fn("SUM", S.fn("COALESCE", S.fn("NULLIF", S.col("User.credibilityScore"), 0), 1)), "wsum"],
            ],
            // ⛔ INNER JOIN : voir bubbleData ci-dessus.
            include: [{ model: models.User, attributes: [], required: true, where: { emailVerified: true, ...(demo ? {} : { simule: false }) } }],
            group: [S.col("UserAction.actionId"), S.literal('"User"."isBot"'), S.literal(`("UserAction"."livrable" IS NOT NULL AND btrim("UserAction"."livrable") <> '')`)],
            raw: true,
        });
        const counts = new Map();
        for (const r of rows) {
            const cur = counts.get(r.actionId) || { humains: 0, qtyHumains: 0, agentsAvec: 0, qtyAgentsAvec: 0, agentsSans: 0, w: 0 };
            const cnt = parseInt(r.cnt, 10) || 0;
            const qty = parseInt(r.qty, 10) || 0;
            if (r.estAgent) {
                if (r.aUnLivrable) { cur.agentsAvec += cnt; cur.qtyAgentsAvec += qty; }
                else cur.agentsSans += cnt;
            } else {
                cur.humains += cnt;
                cur.qtyHumains += qty;
            }
            // `weighted` reste la somme sur les comptes reels (repli d'affichage) :
            // le pourcentage servi, lui, suit `progress` calcule par le serveur.
            cur.w += parseFloat(r.wsum) || 0;
            counts.set(r.actionId, cur);
        }

        const byProject = new Map();
        for (const a of actions) {
            const c = counts.get(a.id) || { humains: 0, qtyHumains: 0, agentsAvec: 0, qtyAgentsAvec: 0, agentsSans: 0, w: 0 };
            const cur = byProject.get(a.projectId) || { signers: 0, needed: 0, weighted: 0, hasPaid: false, rows: [] };
            const actionSigners = compteSelonPolitique(c, a);
            cur.signers += actionSigners;
            cur.needed += (a.peopleNeeded || 0);
            cur.weighted += c.w;
            if (a.isPaid) cur.hasPaid = true;
            cur.rows.push({
                id: a.id,
                title: a.title,
                needed: a.peopleNeeded || 0,
                engaged: actionSigners,
                blocking: a.actB4Threshold === "1" || a.actB4Threshold === "active",
            });
            byProject.set(a.projectId, cur);
        }

        const voteRows = await models.ProjectVote.findAll({
            attributes: ["projectId", [S.fn("SUM", S.col("value")), "score"], [S.fn("COUNT", S.literal("*")), "cnt"]],
            group: ["projectId"],
            raw: true,
        });
        const voteMap = new Map();
        for (const v of voteRows) {
            voteMap.set(v.projectId, { score: parseInt(v.score, 10) || 0, cnt: parseInt(v.cnt, 10) || 0 });
        }

        const userVotes = new Map();
        if (userId) {
            const uv = await models.ProjectVote.findAll({ where: { userId }, raw: true });
            for (const v of uv) userVotes.set(v.projectId, v.value);
        }

        // « Cherche un porteur » (helpers/carrier.js) : on resout les comptes de
        // semence UNE fois pour toute la liste, puis on compare des identifiants.
        const idsSemence = await idsComptesSemence();

        const out = projects.map((p) => {
            const j = p.toJSON();
            const agg = byProject.get(j.id) || { signers: 0, needed: 0, weighted: 0, hasPaid: false, rows: [] };
            // Mode 'toutes' (marche a deux cotes) : le chiffre affiche est celui du COTE
            // BLOQUANT, et le % suit `progress` (min des ratios) — jamais la somme.
            const mode = j.thresholdAggregation === "toutes" ? "toutes" : "somme";
            const aggregation = mode === "toutes" ? aggregateRows(agg.rows, "toutes") : null;
            const shownSigners = aggregation && aggregation.bottleneck ? aggregation.bottleneck.engaged : agg.signers;
            const shownNeeded = aggregation && aggregation.bottleneck ? aggregation.bottleneck.needed : agg.needed;
            const v = voteMap.get(j.id) || { score: 0, cnt: 0 };
            let tr = null;
            if (j.translations && typeof j.translations === "object") {
                tr = {};
                for (const lang of Object.keys(j.translations)) {
                    const t = j.translations[lang];
                    if (t && typeof t === "object") {
                        const o = {};
                        if (t.title) o.title = t.title;
                        if (t.description) o.description = t.description;
                        if (Object.keys(o).length) tr[lang] = o;
                    }
                }
            }
            return {
                id: j.id,
                title: j.title,
                description: j.description,
                translations: tr,
                scope: j.scope,
                location: j.location,
                labels: j.labels,
                isLaunched: j.isLaunched,
                collection: j.collection,
                solutionPercent: j.solutionPercent,
                createdAt: j.createdAt,
                signers: shownSigners,
                needed: shownNeeded,
                thresholdAggregation: mode,
                progress: aggregation ? aggregation.progress : undefined,
                sides: aggregation && aggregation.sides.length ? aggregation.sides : undefined,
                weighted: agg.weighted,
                hasPaid: !!agg.hasPaid,
                voteScore: v.score,
                voteCount: v.cnt,
                userVote: userVotes.get(j.id) || 0,
                // Statut visible sur les cartes : ce projet n'a pas encore de porteur.
                seekingCarrier: !j.delegatedTo && estCompteSemenceId(j.userId, idsSemence),
                ParentProject: j.ParentProject || null,
                SubProjects: (j.SubProjects || []).map((sp) => ({
                    id: sp.id,
                    Actions: (sp.Actions || []).map((a) => ({ isPaid: !!a.isPaid })),
                })),
                User: j.User || null,
                DelegatedUser: j.DelegatedUser || null,
            };
        });

        return res.status(200).json({ projects: out });
    } catch (error) {
        console.error("getListData error:", error);
        return res.status(500).json({ message: error.message });
    }
}


// Vote on a project: 1 = upvote, -1 = downvote, 0 = remove
async function voteProject(req, res) {
    try {
        const { projectId, value } = req.body;
        const userId = req.user.id;
        const project = await models.Project.findByPk(projectId);
        if (!project) return res.status(404).json({ message: "Project not found" });

        // Cannot vote on own project
        if (project.userId === userId) return res.status(403).json({ message: "Cannot vote on your own project" });

        const existingVote = await models.ProjectVote.findOne({ where: { projectId, userId } });

        if (value === 0 && existingVote) {
            await existingVote.destroy();
            const score = await models.ProjectVote.sum('value', { where: { projectId } }) || 0;
            return res.json({ message: "Vote removed", score });
        }
        if (existingVote && existingVote.value === value) {
            await existingVote.destroy();
            const score = await models.ProjectVote.sum('value', { where: { projectId } }) || 0;
            return res.json({ message: "Vote removed", score });
        }
        if (existingVote) {
            existingVote.value = value;
            await existingVote.save();
        } else {
            await models.ProjectVote.create({ projectId, userId, value });
        }
        const score = await models.ProjectVote.sum('value', { where: { projectId } }) || 0;
        res.json({ message: "Vote saved", score });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}


// Create a sub-project from an existing action (promote action to sub-project)
async function createSubProject(req, res) {
    try {
        const { parentId, actionId, title, description, solution, scope, location, mobilization } = req.body;
        const { user: userData } = req;

        if (!parentId || !title) {
            return res.status(400).json({ message: "parentId and title are required" });
        }

        // Verify parent project exists and user is owner
        const parentProject = await models.Project.findByPk(parentId);
        if (!parentProject) return res.status(404).json({ message: "Parent project not found" });
        if (parentProject.userId !== userData.id) {
            return res.status(403).json({ message: "Only the parent project owner can create sub-projects" });
        }
        // Le mode 'toutes' (chaque cote a son seuil) n'est pas gere par l'agregation de
        // branche : un parent en 'toutes' avec des sous-projets afficherait un chiffre faux.
        if (parentProject.thresholdAggregation === 'toutes') {
            return res.status(400).json({ message: "Ce projet est en mode « chaque côté à son seuil » : il ne peut pas recevoir de sous-projet tant que l'agrégation de branche ne gère pas ce mode. Repassez-le en « somme » d'abord." });
        }

        // Create the new sub-project
        const subProject = await models.Project.create({
            id: uuidv4(),
            title,
            email: userData.email,
            description: description || "",
            solution: solution || "",
            mobilization: mobilization || "",
            start: parentProject.start || null,
            end: parentProject.end || null,
            isLaunched: false,
            isPublished: true,
            userId: userData.id,
            scope: scope || parentProject.scope || "local",
            location: location || parentProject.location || null,
            parentProjectId: parentId,
            labels: [],
            translations: {}
        });

        // If actionId is provided, update the action to reference the sub-project
        if (actionId) {
            const action = await models.Action.findOne({ where: { id: actionId, projectId: parentId } });
            if (action) {
                // Add a note in the action description linking to the sub-project
                const linkNote = " [Sub-project: " + subProject.id + "]";
                await action.update({
                    contains: (action.contains || "") + linkNote
                });
            }
        }

        return res.status(201).json({ message: "Sub-project created successfully", project: subProject });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}

// Link an existing project as a sub-project
async function linkSubProject(req, res) {
    try {
        const { parentId, childProjectId } = req.body;
        const { user: userData } = req;

        if (!parentId || !childProjectId) {
            return res.status(400).json({ message: "parentId and childProjectId are required" });
        }

        // Verify parent project exists and user is owner
        const parentProject = await models.Project.findByPk(parentId);
        if (!parentProject) return res.status(404).json({ message: "Parent project not found" });
        if (parentProject.userId !== userData.id) {
            return res.status(403).json({ message: "Only the parent project owner can link sub-projects" });
        }
        // Idem createSubProject : pas de sous-projet sous un parent en mode 'toutes'.
        if (parentProject.thresholdAggregation === 'toutes') {
            return res.status(400).json({ message: "Ce projet est en mode « chaque côté à son seuil » : il ne peut pas recevoir de sous-projet tant que l'agrégation de branche ne gère pas ce mode. Repassez-le en « somme » d'abord." });
        }

        // Verify child project exists
        const childProject = await models.Project.findByPk(childProjectId);
        if (!childProject) return res.status(404).json({ message: "Child project not found" });
        if (childProject.parentProjectId) {
            return res.status(400).json({ message: "This project is already a sub-project of another project" });
        }
        if (childProjectId === parentId) {
            return res.status(400).json({ message: "A project cannot be its own sub-project" });
        }

        // Check for circular references: walk up from parentId, ensure childProjectId is not an ancestor
        let ancestorId = parentId;
        const ancestorVisited = new Set([childProjectId]);
        while (ancestorId) {
            if (ancestorVisited.has(ancestorId)) {
                return res.status(400).json({ message: "Cannot link: this would create a circular reference" });
            }
            ancestorVisited.add(ancestorId);
            const ancestor = await models.Project.findByPk(ancestorId, { attributes: ["parentProjectId"] });
            ancestorId = ancestor ? ancestor.parentProjectId : null;
        }

        // Link the child project to the parent
        await childProject.update({ parentProjectId: parentId });

        return res.status(200).json({ message: "Sub-project linked successfully", project: childProject });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}


// Move an action from one project to another (link action to parent project)
async function moveActionToProject(req, res) {
    try {
        const { actionId, targetProjectId } = req.body;
        const { user: userData } = req;

        if (!actionId || !targetProjectId) {
            return res.status(400).json({ message: "actionId and targetProjectId are required" });
        }

        // Verify target project exists and user is owner
        const targetProject = await models.Project.findByPk(targetProjectId);
        if (!targetProject) return res.status(404).json({ message: "Target project not found" });
        if (targetProject.userId !== userData.id) {
            return res.status(403).json({ message: "Only the project owner can link actions" });
        }

        // Verify action exists
        const action = await models.Action.findByPk(actionId);
        if (!action) return res.status(404).json({ message: "Action not found" });

        // Verify the source project is also owned by the user
        const sourceProject = await models.Project.findByPk(action.projectId);
        if (!sourceProject) return res.status(404).json({ message: "Source project not found" });
        if (sourceProject.userId !== userData.id) {
            return res.status(403).json({ message: "You must own both the source and target projects" });
        }

        // Cannot move to the same project
        if (action.projectId === targetProjectId) {
            return res.status(400).json({ message: "Action is already in this project" });
        }

        // Move the action
        await action.update({ projectId: targetProjectId });

        return res.status(200).json({ 
            message: "Action linked successfully", 
            action: { id: action.id, title: action.title, projectId: targetProjectId }
        });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}


// Delete an action from a project (owner only)
async function deleteAction(req, res) {
    try {
        const { actionId } = req.body;
        const { user: userData } = req;

        if (!actionId) {
            return res.status(400).json({ message: "actionId is required" });
        }

        const action = await models.Action.findByPk(actionId);
        if (!action) return res.status(404).json({ message: "Action not found" });

        // Verify the project is owned by the user
        const project = await models.Project.findByPk(action.projectId);
        if (!project) return res.status(404).json({ message: "Project not found" });
        if (project.userId !== userData.id) {
            return res.status(403).json({ message: "Only the project owner can delete actions" });
        }

        // Delete associated UserActions first
        await models.UserAction.destroy({ where: { actionId } });
        
        // Delete the action
        await action.destroy();

        return res.status(200).json({ message: "Action deleted successfully" });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}


// Search all actions from published projects
async function searchActions(req, res) {
    try {
        const actions = await models.Action.findAll({
            include: [{
                model: models.Project,
                where: { isPublished: true },
                attributes: ['id', 'title', 'scope', 'location', 'labels'],
                include: [{ model: models.User, attributes: ['username', 'isBot'] }]
            }],
            order: [['createdAt', 'DESC']]
        });
        
        // Enrich with signer counts
        const result = await Promise.all(actions.map(async (action) => {
            const actionData = action.toJSON();
            const userActions = await models.UserAction.findAll({
                where: { actionId: action.id },
                attributes: ['userId']
            });
            actionData.signerCount = userActions.length;
            return actionData;
        }));
        
        return res.status(200).json({ actions: result });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}

module.exports = {
    searchActions,
    moveActionToProject,
    deleteAction,
    createProject,
    createSubProject,
    linkSubProject,
    readAllProjects,
    readOneProjectById,
    updateProject,
    toggleLaunchProject,
    togglePublished,
    readProjectsByUserId,
    deleteProject,
    delegateProject,
    getSignerMap,
    getSignerMap,
    getMapMarkers,
    getBubbleData,
    getListData,
    claimProject,
    voteProject,
};

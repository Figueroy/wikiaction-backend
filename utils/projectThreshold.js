// utils/projectThreshold.js
// Calcul dynamique des seuils de projets (récursif, supporte hiérarchie N niveaux)

const models = require('../models');

/**
 * Calcule le seuil total d'un projet = somme des peopleNeeded de toutes ses actions directes
 * + somme des seuils de ses sous-projets (récursif)
 * 
 * @param {string} projectId - UUID du projet
 * @param {Set} visited - Set des IDs visités (détection circularité)
 * @returns {number} seuil total (somme des peopleNeeded)
 */
async function calculateProjectThreshold(projectId, visited = new Set()) {
    if (visited.has(projectId)) {
        throw new Error('Circular reference detected in project hierarchy');
    }
    visited.add(projectId);

    const project = await models.Project.findByPk(projectId, {
        include: [{
            model: models.Action,
            attributes: ['id', 'peopleNeeded']
        }]
    });

    if (!project) throw new Error('Project not found: ' + projectId);

    // 1. Seuil des actions directes
    let directThreshold = 0;
    if (project.Actions && project.Actions.length > 0) {
        directThreshold = project.Actions.reduce((sum, action) => {
            return sum + (action.peopleNeeded || 0);
        }, 0);
    }

    // 2. Seuil des sous-projets (récursif)
    const subProjects = await models.Project.findAll({
        where: { parentProjectId: projectId },
        attributes: ['id']
    });

    let subProjectsThreshold = 0;
    for (const subProject of subProjects) {
        const subThreshold = await calculateProjectThreshold(subProject.id, new Set(visited));
        subProjectsThreshold += subThreshold;
    }

    return directThreshold + subProjectsThreshold;
}

/**
 * Calcule la progression d'un projet : seuil, engagés, pourcentage
 * 
 * @param {string} projectId - UUID du projet
 * @param {Set} visited - Set des IDs visités (détection circularité)
 * @returns {{ threshold: number, engaged: number, percentage: number }}
 */
async function getProjectProgress(projectId, visited = new Set()) {
    if (visited.has(projectId)) {
        throw new Error('Circular reference detected in project hierarchy');
    }
    visited.add(projectId);

    const project = await models.Project.findByPk(projectId, {
        include: [{
            model: models.Action,
            include: [{ model: models.UserAction, attributes: ['userId', 'actionId', 'quantity'] }]
        }]
    });

    if (!project) throw new Error('Project not found: ' + projectId);

    // Actions directes
    let directThreshold = 0;
    let directEngaged = 0;
    if (project.Actions) {
        directThreshold = project.Actions.reduce((sum, a) => sum + (a.peopleNeeded || 0), 0);
        directEngaged = project.Actions.reduce((sum, a) => {
            if (!a.UserActions || a.UserActions.length === 0) return sum;
            if (a.engagementUnit) {
                return sum + a.UserActions.reduce((s, ua) => s + (ua.quantity || 1), 0);
            }
            return sum + a.UserActions.length;
        }, 0);
    }

    // Sous-projets (récursif)
    const subProjects = await models.Project.findAll({
        where: { parentProjectId: projectId },
        attributes: ['id']
    });

    let subThreshold = 0;
    let subEngaged = 0;
    for (const sp of subProjects) {
        const subProgress = await getProjectProgress(sp.id, new Set(visited));
        subThreshold += subProgress.threshold;
        subEngaged += subProgress.engaged;
    }

    const threshold = directThreshold + subThreshold;
    const engaged = directEngaged + subEngaged;
    const percentage = threshold > 0 ? Math.min(100, Math.round((engaged / threshold) * 100)) : 0;

    return { threshold, engaged, percentage };
}

/**
 * Calcule la contribution (en %) d'un enfant dans son parent
 * 
 * @param {string} childProjectId - UUID du sous-projet
 * @param {string} parentProjectId - UUID du projet parent
 * @returns {number} pourcentage de contribution
 */
async function getChildContribution(childProjectId, parentProjectId) {
    const childThreshold = await calculateProjectThreshold(childProjectId);
    const parentThreshold = await calculateProjectThreshold(parentProjectId);
    
    if (parentThreshold === 0) return 0;
    return Math.round((childThreshold / parentThreshold) * 100);
}

/**
 * Progression ACTION PAR ACTION : une action est "declenchee" quand ses engagements
 * atteignent son propre seuil (SUM(quantity) si unite, COUNT sinon).
 *
 * C'est la condition de lancement d'un projet : chaque action doit avoir atteint son
 * seuil. Le seuil global (somme) ne suffit pas — il masque les actions a 0
 * (ex. yoga : 60 engages / 36 => 100 % alors que 3 actions sur 7 etaient a 0).
 *
 * Un depassement de capacite ne se traduit pas par un seuil plus grand mais par un
 * projet bis / une antenne.
 *
 * @param {string} projectId
 * @returns {{actions: Array, actionsTotal: number, actionsMet: number, allMet: boolean, unmet: Array}}
 */
function computeActionsProgress(actions) {
    const rows = (actions || []).map((a) => {
        const uas = a.UserActions || [];
        const engaged = uas.reduce((s, ua) => s + (a.engagementUnit ? (ua.quantity || 1) : 1), 0);
        const needed = a.peopleNeeded || 0;
        // 'active' est une valeur historique des scripts de retrofit = '1' (immediat)
        const immediate = a.actB4Threshold === '1' || a.actB4Threshold === 'active';
        return {
            id: a.id,
            title: a.title,
            needed,
            engaged,
            // seuil absent (needed = 0) : on ne peut pas le declencher, mais ca ne bloque pas
            met: needed > 0 ? engaged >= needed : true,
            actB4Threshold: a.actB4Threshold,
            // conditions de demarrage : action "Avant le seuil ? Oui -- immediat"
            blocking: immediate,
        };
    });
    // Une action marquee "attendre le seuil" ne peut pas etre un prerequis au lancement :
    // elle ne demarre qu'une fois le projet lance. Si aucune action n'est marquee
    // "immediat" (projets anciens), on retombe sur toutes les actions a seuil.
    const immediateRows = rows.filter((r) => r.needed > 0 && r.blocking);
    const blocking = immediateRows.length > 0 ? immediateRows : rows.filter((r) => r.needed > 0);
    const actionsMet = blocking.filter((r) => r.met).length;
    return {
        actions: rows,
        actionsTotal: blocking.length,
        actionsMet,
        blockingIds: blocking.map((r) => r.id),
        allMet: blocking.length > 0 && actionsMet === blocking.length,
        unmet: blocking.filter((r) => !r.met).map((r) => ({ id: r.id, title: r.title, engaged: r.engaged, needed: r.needed })),
    };
}

async function getActionsProgress(projectId) {
    const project = await models.Project.findByPk(projectId, {
        include: [{
            model: models.Action,
            include: [{ model: models.UserAction, attributes: ['quantity'] }]
        }]
    });
    if (!project) throw new Error('Project not found: ' + projectId);
    return computeActionsProgress(project.Actions);
}

module.exports = { calculateProjectThreshold, getProjectProgress, getChildContribution, computeActionsProgress, getActionsProgress };

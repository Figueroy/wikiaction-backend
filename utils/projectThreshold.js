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

module.exports = { calculateProjectThreshold, getProjectProgress, getChildContribution };

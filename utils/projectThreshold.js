// utils/projectThreshold.js
// Calcul dynamique des seuils de projets (récursif, supporte hiérarchie N niveaux)

const models = require('../models');
// Politique « qui peut faire cette action » (helpers/agents.js).
const { agentAutorise, livrableFourni } = require('../helpers/agents');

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
async function getProjectProgress(projectId, visited = new Set(), options) {
    if (visited.has(projectId)) {
        throw new Error('Circular reference detected in project hierarchy');
    }
    visited.add(projectId);
    const demo = Boolean(options && options.demo);

    const project = await models.Project.findByPk(projectId, {
        include: [{
            model: models.Action,
            include: [{
                model: models.UserAction,
                attributes: ['userId', 'actionId', 'quantity'],
                // emailVerified sert a ecarter les engagements non verifies,
                // `simule` a ecarter les comptes du jeu de donnees (cf. engagementCompte).
                include: [{ model: models.User, attributes: ['emailVerified', 'simule', 'isBot'] }],
            }]
        }]
    });

    if (!project) throw new Error('Project not found: ' + projectId);

    // Actions directes
    let directThreshold = 0;
    let directEngaged = 0;
    if (project.Actions) {
        directThreshold = project.Actions.reduce((sum, a) => sum + (a.peopleNeeded || 0), 0);
        directEngaged = project.Actions.reduce((sum, a) => {
            const uas = (a.UserActions || []).filter((ua) => engagementCompte(ua, demo, a));
            if (uas.length === 0) return sum;
            if (a.engagementUnit) {
                return sum + uas.reduce((s, ua) => s + (ua.quantity || 1), 0);
            }
            return sum + uas.length;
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
        const subProgress = await getProjectProgress(sp.id, new Set(visited), options);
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
/**
 * Un engagement compte-t-il dans le seuil ?
 *
 * ⛔ REGLE ACTIVE : un engagement ne compte que si l'adresse est verifiee.
 *
 * Le defaut est de COMPTER : un engagement ne cesse de compter que si
 * l'utilisateur est explicitement marque `emailVerified === false`. C'est
 * volontaire — un `include` qui oublierait la colonne ne doit jamais faire
 * s'effondrer les seuils ; le pire cas acceptable est de compter un engagement
 * non verifie, pas de ramener tous les projets a 0 %.
 *
 * Les comptes anterieurs a la verification d'adresse ont ete marques verifies
 * en base (migration) : la regle ne change rien pour eux.
 *
 * ⛔ Pour DESACTIVER la regle : passer le drapeau a `false` ET retirer les JOIN
 * `required: true, where: { emailVerified: true }` de getBubbleData et
 * getListData (project.controller.js) — ces deux agregations SQL filtrent a
 * elles seules, independamment du drapeau.
 *
 * Delivrabilite confirmee avant activation : courriel de verification recu en
 * boite de reception Gmail (pas Promotions, pas Spam), lien du courriel clique
 * et adresse effectivement confirmee.
 */
const EXIGER_VERIFICATION_POUR_COMPTER = true;

function engagementCompte(ua, demo, action) {
    if (!EXIGER_VERIFICATION_POUR_COMPTER) return true;
    if (!ua || !ua.User) return true;
    if (ua.User.emailVerified === false) return false;
    // ⛔ Comptes SIMULES (jeu de donnees) : exclus des compteurs PUBLICS.
    // Leurs engagements restent en base ; `demo` (preproduction ou page de
    // pilotage) les reaffiche. Voir helpers/demoMode.js.
    // Defaut sur : un `include` qui oublie la colonne ne doit pas faire
    // s'effondrer les seuils, mais il ne doit pas non plus gonfler l'affichage
    // public — les deux agregations SQL (bubbleData, listData) filtrent `simule`
    // independamment, et les tests verifient les chiffres en ligne.
    if (!demo && ua.User.simule === true) return false;

    // ⛔ AGENTS (comptes marques `isBot`) : un agent ne compte que si l'action
    // l'accepte ET que son engagement porte un livrable — la preuve que l'action a
    // vraiment ete faite. Voir helpers/agents.js.
    if (ua.User.isBot === true) {
        if (!agentAutorise(action)) return false;
        if (!livrableFourni(ua)) return false;
    }
    // Reciproquement, une action reservee aux agents ne compte pas d'humain.
    if (ua.User.isBot !== true && action && action.agentPolicy === "agents_seulement") return false;
    return true;
}

function computeActionsProgress(actions, options) {
    const demo = Boolean(options && options.demo);
    // Ponderation par la credibilite : ETEINTE par defaut.
    // Andre a arrete la regle (credibilite = part des engagements honores sur six mois),
    // mais basculer le seuil sur le pondere fait BAISSER toutes les progressions
    // (mesure du 28/12 : moyenne des coefficients 0,70, soit environ -30 % sur le
    // catalogue). On l'active donc par etape : SEUIL_PONDERE=true, apres avoir aligne
    // les agregats SQL de listData/bubbleData et les notifications de palier, qui
    // comptent encore a l'unite. Sinon l'ecran et la decision de lancement diraient
    // deux choses differentes.
    const pondere = options && options.pondere !== undefined
        ? Boolean(options.pondere)
        : process.env.SEUIL_PONDERE === "true";
    const rows = (actions || []).map((a) => {
        const uas = (a.UserActions || []).filter((ua) => engagementCompte(ua, demo, a));
        // Poids d'un engagement : la quantite si l'action compte en unites, fois le
        // coefficient de credibilite quand la ponderation est active. Un coefficient
        // absent vaut 1 (neutre) ; 0 n'arrive jamais avec la formule lissee.
        const poids = (ua) => {
            const base = a.engagementUnit ? (ua.quantity || 1) : 1;
            if (!pondere) return base;
            const s = ua && ua.User ? ua.User.credibilityScore : undefined;
            return base * (s === null || s === undefined || !Number.isFinite(Number(s)) ? 1 : Number(s));
        };
        const engaged = uas.reduce((s, ua) => s + poids(ua), 0);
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

async function getActionsProgress(projectId, options) {
    const project = await models.Project.findByPk(projectId, {
        include: [{
            model: models.Action,
            include: [{
                model: models.UserAction,
                attributes: ['quantity'],
                // Meme regle que partout : on a besoin de `simule`/`emailVerified`
                // pour ecarter les engagements non comptables.
                include: [{ model: models.User, attributes: ['emailVerified', 'simule', 'isBot'] }],
            }]
        }]
    });
    if (!project) throw new Error('Project not found: ' + projectId);
    return computeActionsProgress(project.Actions, options);
}

/**
 * Agregation du seuil d'un projet selon `Projects.thresholdAggregation`.
 *
 *  'somme'  : SUM(engages) / SUM(seuils) — comportement historique. 300 hotes + 0
 *             voyageur affiche 100 % : le surplus d'un cote compense le vide de l'autre.
 *  'toutes' : min des ratios des actions **qui attendent le seuil** (actB4Threshold
 *             different de '1'), chaque ratio plafonne a 1. Repond au marche a deux
 *             cotes (hotes ET voyageurs, conducteurs ET passagers, offre ET demande) :
 *             300 hotes + 0 voyageur => 0 %. Un cote ne compense jamais l'autre.
 *
 * Les actions preparatoires ('Avant le seuil' = actB4Threshold '1'/'active') sont
 * exclues du calcul : elles ne dependent pas du seuil. Si un projet n'a que des
 * actions preparatoires, on retombe sur toutes les actions a seuil.
 *
 * @param {Array} rows - {id, title, needed, engaged, blocking} (cf. computeActionsProgress)
 * @param {string} mode - 'somme' | 'toutes' ('k_sur_n' non implemente => 'somme')
 * @returns {{mode, needed, engaged, progress, sides, bottleneck}}
 */
function aggregateRows(rows, mode) {
    const withThreshold = (rows || []).filter((r) => r.needed > 0);
    const chosen = mode === 'toutes' ? 'toutes' : 'somme';

    if (chosen === 'somme') {
        const needed = withThreshold.reduce((s, r) => s + r.needed, 0);
        const engaged = withThreshold.reduce((s, r) => s + r.engaged, 0);
        return {
            mode: 'somme',
            needed,
            engaged,
            progress: needed > 0 ? Math.min(1, engaged / needed) : 0,
            sides: [],
            bottleneck: null,
        };
    }

    let concerned = withThreshold.filter((r) => !r.blocking);
    if (concerned.length === 0) concerned = withThreshold;

    const sides = concerned.map((r) => ({
        id: r.id,
        title: r.title,
        needed: r.needed,
        engaged: r.engaged,
        ratio: Math.min(1, r.engaged / r.needed),
    }));

    let bottleneck = null;
    for (const s of sides) {
        if (bottleneck === null || s.ratio < bottleneck.ratio) bottleneck = s;
    }

    return {
        mode: 'toutes',
        needed: concerned.reduce((s, r) => s + r.needed, 0),
        engaged: concerned.reduce((s, r) => s + r.engaged, 0),
        progress: sides.length ? bottleneck.ratio : 0,
        sides,
        bottleneck,
    };
}

/** Variante pour des actions Sequelize (avec UserActions). */
function aggregateProjectProgress(actions, mode, options) {
    return aggregateRows(computeActionsProgress(actions, options).actions, mode);
}

/**
 * Engagement courant d'une action, selon les MEMES regles que l'affichage.
 *
 * ⛔ Raison d'etre : les notifications de palier (50/95/100 %) calculaient leur total
 * a part — nombre de `userId` distincts, ou `SUM(quantity)` — donc SANS les exclusions
 * (courriel non verifie, comptes simules, agent sans livrable) et SANS la ponderation
 * par la credibilite. Consequences observees : un courriel « seuil atteint » pouvait
 * partir alors que l'ecran annoncait 47 %, et un compte non verifie pouvait declencher
 * une notification a lui seul. Une seule source de verite : cette fonction, qui passe
 * par `computeActionsProgress` (donc par `engagementCompte` et par le drapeau
 * `SEUIL_PONDERE`).
 */
async function engagementCourant(actionId, options) {
    const action = await models.Action.findByPk(actionId, {
        include: [
            {
                model: models.UserAction,
                separate: true,
                attributes: ["quantity", "livrable", "validatedAt"],
                include: [
                    {
                        model: models.User,
                        attributes: ["credibilityScore", "emailVerified", "simule", "isBot"],
                    },
                ],
            },
        ],
    });
    if (!action) return 0;
    const [ligne] = computeActionsProgress([action], options || {});
    return ligne ? ligne.engaged : 0;
}

module.exports = { calculateProjectThreshold, getProjectProgress, getChildContribution, computeActionsProgress, getActionsProgress, aggregateRows, aggregateProjectProgress, engagementCourant };

const express = require("express");
const router = express.Router();
const projectController = require("../controllers/project.controller");
const checkAuthMiddleware = require("../middleware/check-auth");
const { getProjectProgress, calculateProjectThreshold } = require("../utils/projectThreshold");
const { modeDemo, inclureSimules } = require("../helpers/demoMode");

router.post(
    "/createProject",
    checkAuthMiddleware.checkAuth,
    projectController.createProject
);
router.post(
    "/updateProject/:id",
    checkAuthMiddleware.checkAuth,
    projectController.updateProject
);
router.post(
    "/toggleLaunchProject/:id",
    checkAuthMiddleware.checkAuth,
    projectController.toggleLaunchProject
);
router.post(
    "/togglePublished/:id",
    checkAuthMiddleware.checkAuth,
    projectController.togglePublished
);
router.get("/readAllProjects", projectController.readAllProjects);
router.get("/readOneProjectById/:id", projectController.readOneProjectById);
router.get(
    "/readProjectsByUserId",
    checkAuthMiddleware.checkAuth,
    projectController.readProjectsByUserId
);
router.delete(
    "/deleteProject",
    checkAuthMiddleware.checkAuth,
    projectController.deleteProject
);

router.post(
    "/delegateProject/:id",
    checkAuthMiddleware.checkAuth,
    projectController.delegateProject
);

router.get("/signerMap/:id", projectController.getSignerMap);
router.get("/mapMarkers", projectController.getMapMarkers);
router.get("/bubbleData", projectController.getBubbleData);
router.get("/listData", projectController.getListData);
// Reprendre un projet sans porteur (transfert complet au membre connecte).
router.post("/claim/:id", checkAuthMiddleware.checkAuth, projectController.claimProject);
router.post("/vote", checkAuthMiddleware.checkAuth, projectController.voteProject);

router.post(
    "/createSubProject",
    checkAuthMiddleware.checkAuth,
    projectController.createSubProject
);
router.post(
    "/linkSubProject",
    checkAuthMiddleware.checkAuth,
    projectController.linkSubProject
);

// POST /project/delegate — Delegate a project to another user
router.post("/delegate", checkAuthMiddleware.checkAuth, async (req, res) => {
    try {
        const { projectId, delegatedToId } = req.body;
        if (!projectId || !delegatedToId) {
            return res.status(400).json({ message: "projectId and delegatedToId required" });
        }

        const project = await db.Project.findByPk(projectId);
        if (!project) return res.status(404).json({ message: "Project not found" });

        // Only the creator can delegate
        const tokenUserId = req.userData ? req.userData.userId : null;
        if (!tokenUserId || tokenUserId !== project.userId) {
            return res.status(403).json({ message: "Only the project creator can delegate" });
        }

        const targetUser = await db.User.findByPk(delegatedToId);
        if (!targetUser) return res.status(404).json({ message: "Target user not found" });

        project.delegatedTo = delegatedToId;
        project.delegatedAt = new Date();
        await project.save();

        res.json({
            message: "Project delegated",
            delegatedTo: targetUser.username,
            delegatedAt: project.delegatedAt,
        });
    } catch (err) {
        console.error("Delegate error:", err);
        res.status(500).json({ message: "Server error" });
    }
});

// GET /project/threshold/:id — Dynamic threshold calculation (recursive)
router.get("/threshold/:id", async (req, res) => {
    try {
        const { id } = req.params;
        const progress = await getProjectProgress(id, new Set(), { demo: inclureSimules(req) });
        return res.status(200).json(progress);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
});

// GET /project/tree/:id — Full project tree with thresholds
router.get("/tree/:id", async (req, res) => {
    try {
        const { id } = req.params;
        const models = require("../models");
        
        async function buildTree(projectId, visited = new Set()) {
            if (visited.has(projectId)) return null;
            visited.add(projectId);
            
            const project = await models.Project.findByPk(projectId, {
                include: [{
                    model: models.Action,
                    attributes: ["id", "title", "peopleNeeded"],
                    include: [{ model: models.UserAction, attributes: ["userId", "actionId"] }]
                }]
            });
            if (!project) return null;
            
            const progress = await getProjectProgress(projectId, new Set(), { demo: inclureSimules(req) });
            
            const children = await models.Project.findAll({
                where: { parentProjectId: projectId },
                attributes: ["id", "title", "scope", "location", "labels", "isPublished"]
            });
            
            const childTrees = [];
            for (const child of children) {
                const childTree = await buildTree(child.id, new Set(visited));
                if (childTree) childTrees.push(childTree);
            }
            
            const directThreshold = (project.Actions || []).reduce((s, a) => s + (a.peopleNeeded || 0), 0);
            const directEngaged = (project.Actions || []).reduce((s, a) => s + (a.UserActions ? a.UserActions.length : 0), 0);
            
            return {
                id: project.id,
                title: project.title,
                scope: project.scope,
                location: project.location,
                labels: project.labels,
                isPublished: project.isPublished,
                directActions: (project.Actions || []).length,
                directThreshold,
                directEngaged,
                totalThreshold: progress.threshold,
                totalEngaged: progress.engaged,
                percentage: progress.percentage,
                children: childTrees
            };
        }
        
        const tree = await buildTree(id);
        if (!tree) return res.status(404).json({ message: "Project not found" });
        return res.status(200).json(tree);
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
});

// POST /project/moveAction — Move an action to another project (link action)
router.post("/moveAction", checkAuthMiddleware.checkAuth, projectController.moveActionToProject);

// GET /project/actions/search — Search all actions from published projects
router.get("/actions/search", projectController.searchActions);

// POST /project/deleteAction — Delete an action from a project (owner only)
router.post("/deleteAction", checkAuthMiddleware.checkAuth, projectController.deleteAction);

module.exports = router;

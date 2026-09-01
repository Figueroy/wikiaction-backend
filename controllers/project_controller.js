const { v4: uuidv4 } = require("uuid");
const models = require("../models");
const { is } = require("sequelize/lib/operators");
const {
    sendProjectCreationEmail,
    sendProjectUpdateEmail,
    sendDeletionEmail,
} = require("../helpers/emailService");

const validateEmail = (email) => /^[\s@]+@[\s@]+\.[\s@]+$/.test(email);

async function createProject(req, res) {
    try {
        const { title, description, solution, mobilization, start, end, scope } = req.body;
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
            start, end, isLaunched: false, userId: user.id, scope: scope || 'local'
        });
        await sendProjectCreationEmail(user.email, user.username, project.title, user.language, project.id);
        return res.status(201).json({ message: "Project created successfully", project });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}

async function readAllProjects(req, res) {
    try {
        const allProjects = await models.Project.findAll({
            where: {},
            include: [{
                model: models.Action,
                attributes: ["id", "peopleNeeded"],
                include: [{ model: models.UserAction, attributes: ["userId", "actionId"] }]
            }, {
                model: models.User,
                attributes: ["username"]
            }]
        });
        if (!allProjects || allProjects.length === 0)
            return res.status(404).json({ message: "No projects found" });
        return res.status(200).json({ message: "Projects Found !", allProjects });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}

async function readOneProjectById(req, res) {
    try {
        const { id } = req.params;
        const project = await models.Project.findOne({
            where: { id },
            include: [{
                model: models.Action,
                include: [{ model: models.UserAction, attributes: ["userId", "actionId"] }]
            }, {
                model: models.User,
                attributes: ["username"]
            }]
        });
        if (!project) return res.status(404).json({ message: "Project not found" });
        return res.status(200).json({ message: "Project Found !", project });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}

async function updateProject(req, res) {
    try {
        const { id } = req.params;
        const { title, description, solution, mobilization, start, end, scope } = req.body;
        const { user: userData } = req;
        const project = await models.Project.findOne({ where: { id } });
        if (!project) return res.status(404).json({ message: "Project not found" });
        if (project.userId !== userData.id)
            return res.status(403).json({ message: "Unauthorized: you are not the owner of this project" });
        await project.update({ title, description, solution, mobilization, start, end, scope });
        await sendProjectUpdateEmail(userData.email, userData.username, project.title, userData.language, project.id);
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
        await project.update({ isLaunched });
        return res.status(200).json({ message: "Project launch status updated", project });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}

async function readProjectsByUserId(req, res) {
    try {
        const { user: userData } = req;
        const projects = await models.Project.findAll({
            where: { userId: userData.id },
            include: [{ model: models.User, attributes: ["username"] }]
        });
        return res.status(200).json({ message: "Projects by user retrieved successfully", projects });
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
        await sendDeletionEmail(userData.email, userData.username, project.title, true, userData.language);
        return res.status(200).json({ message: "Project deleted successfully", deletedRows: 1 });
    } catch (error) { return res.status(500).json({ message: error.message }); }
}

module.exports = {
    createProject,
    readAllProjects,
    readOneProjectById,
    updateProject,
    toggleLaunchProject,
    readProjectsByUserId,
    deleteProject,
};

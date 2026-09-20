const models = require("../models");

// Helper: Check if user is signed up for any action in the project
async function isUserSignedForProject(userId, projectId) {
    const actions = await models.Action.findAll({
        where: { projectId },
        attributes: ["id"],
    });
    const actionIds = actions.map((a) => a.id);
    if (actionIds.length === 0) return false;
    const userAction = await models.UserAction.findOne({
        where: { userId, actionId: actionIds },
    });
    return !!userAction;
}

// Create comment
async function createComment(req, res) {
    const { projectId, content } = req.body;
    const userId = req.user.id;

    const comment = await models.Comment.create({ projectId, userId, content });
    // All comments are published immediately — moderation happens after posting
    comment.status = "Approved";
    await comment.save();
    res.status(201).json({ message: "Comment created", comment });
}

// Vote or devote comment with toggle behavior
async function voteComment(req, res) {
    const { commentId, value } = req.body; // value: 1 (upvote), -1 (downvote), 0 (remove vote)
    const userId = req.user.id;
    const comment = await models.Comment.findByPk(commentId);
    if (!comment) return res.status(404).json({ message: "Comment not found" });

    // Only allow voting if user is signed for the project
    if (!(await isUserSignedForProject(userId, comment.projectId))) {
        return res.status(403).json({
            message:
                "You must be signed up for an action in this project to vote.",
        });
    }

    const existingVote = await models.CommentVote.findOne({
        where: { commentId, userId },
    });

    // Handle explicit removal (value === 0)
    if (value === 0 && existingVote) {
        await existingVote.destroy();
        return res.json({ message: "Vote removed" });
    }

    // Handle toggle behavior: if user clicks same vote type, remove the vote
    if (existingVote && existingVote.value === value) {
        await existingVote.destroy();
        return res.json({ message: "Vote removed" });
    }

    // Update existing vote to new value or create new vote
    if (existingVote) {
        existingVote.value = value;
        await existingVote.save();
        return res.json({ message: "Vote updated" });
    }

    // Create new vote
    await models.CommentVote.create({ commentId, userId, value });
    res.json({ message: "Vote added" });
}

// Get comments for a project with vote counts
async function getComments(req, res) {
    const { projectId } = req.params;
    const comments = await models.Comment.findAll({
        where: { projectId, status: "Approved" },
        include: [
            { model: models.User, attributes: ["id", "username", "email", "isBot"] },
            { model: models.CommentVote, attributes: ["value", "userId"] },
        ],
    });
    // Add vote summary
    const result = comments.map((comment) => {
        const upvotes = comment.CommentVotes.filter(
            (v) => v.value === 1
        ).length;
        const downvotes = comment.CommentVotes.filter(
            (v) => v.value === -1
        ).length;
        return {
            ...comment.dataValues,
            upvotes,
            downvotes,
        };
    });
    res.json(result);
}

// Delete comment (author only)
async function deleteComment(req, res) {
    const { commentId } = req.params;
    const userId = req.user.id;
    const comment = await models.Comment.findByPk(commentId);
    if (!comment) return res.status(404).json({ message: "Comment not found" });
    if (comment.userId !== userId)
        return res.status(403).json({ message: "You can only delete your own comments" });
    await comment.destroy();
    res.json({ message: "Comment deleted" });
}

module.exports = { createComment, voteComment, getComments, deleteComment };

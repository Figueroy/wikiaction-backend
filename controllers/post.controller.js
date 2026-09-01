const { v4: uuidv4 } = require("uuid"); // Import UUID generator
const models = require("../models");

async function createPost(req, res) {
    try {
        const { user } = req; // decodedToken attatched in check-auth
        const { projectId, content } = req.body;

        // Validations
        // Check if user exists in request
        if (!user || !user.email || !user.id) {
            return res
                .status(400)
                .json({ message: "User information is missing" });
        }
        // check if projectId was given
        if (!projectId) {
            return res.status(400).json({
                message: "Missing projectId",
            });
        }
        // Validate content existance and length
        if (!content.trim()) {
            return res.status(400).json({
                message: "Missing content",
            });
        }
        if (content.trim().length < 10) {
            return res.status(400).json({
                message: "post content must be at least 10 characters long",
            });
        }

        // Check if an EXACT match exists
        const existingPost = await models.Post.findOne({
            where: {
                userId: user.id,
                projectId,
                content,
            },
        });

        if (existingPost) {
            return res
                .status(400)
                .json({ message: "This exact post already exists" });
        }

        // create action
        const post = await models.Post.create({
            id: uuidv4(),
            userId: user.id,
            projectId,
            content,
        });

        return res.status(201).json({
            message: "Post created successfully",
            post,
        });
    } catch (error) {
        return res.status(500).json({ message: error.message });
    }
}

module.exports = { createPost };

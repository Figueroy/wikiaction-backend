const models = require("../models");
const { Op } = require("sequelize");

// Send a message
exports.send = async (req, res) => {
    try {
        const senderId = req.user.id;
        const { recipientId, content } = req.body;

        if (!recipientId || !content || !content.trim()) {
            return res.status(400).json({ message: "recipientId and content are required" });
        }
        if (senderId === recipientId) {
            return res.status(400).json({ message: "Cannot send message to yourself" });
        }
        const recipient = await models.User.findByPk(recipientId);
        if (!recipient) {
            return res.status(404).json({ message: "Recipient not found" });
        }

        const msg = await models.Message.create({
            senderId,
            recipientId,
            content: content.trim(),
            isRead: false,
        });
        return res.status(201).json({ message: "Message sent", data: msg });
    } catch (err) {
        console.error("send error:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

// Get conversations list
exports.conversations = async (req, res) => {
    try {
        const userId = req.user.id;
        const messages = await models.Message.findAll({
            where: {
                [Op.or]: [{ senderId: userId }, { recipientId: userId }],
            },
            order: [["createdAt", "DESC"]],
        });

        const convMap = {};
        for (const m of messages) {
            const partnerId = m.senderId === userId ? m.recipientId : m.senderId;
            if (!convMap[partnerId]) {
                convMap[partnerId] = {
                    partnerId,
                    lastMessage: m.content,
                    lastMessageAt: m.createdAt,
                    unreadCount: 0,
                };
            }
            if (m.recipientId === userId && !m.isRead) {
                convMap[partnerId].unreadCount++;
            }
        }

        const partnerIds = Object.keys(convMap).map(Number);
        let partnerMap = {};
        // ⛔ `credibilityMap` etait declare DANS le bloc ci-dessous et lu plus bas
        // (construction des conversations) : hors portee -> 500 sur
        // /message/conversations pour tout compte ayant au moins une conversation.
        // Trouve par le controle eslint `no-undef` du 25 sept 2026.
        const credibilityMap = {};
        if (partnerIds.length > 0) {
            const partners = await models.User.findAll({
                where: { id: { [Op.in]: partnerIds } },
                attributes: ["id", "username", "credibilityScore", "isBot"],
            });
            for (const p of partners) {
                partnerMap[p.id] = p.username;
                credibilityMap[p.id] = p.credibilityScore;
            }
        }

        const conversations = Object.values(convMap).map((c) => ({
            partnerId: c.partnerId,
            partnerName: partnerMap[c.partnerId] || "Unknown",
            credibilityScore: credibilityMap[c.partnerId] ?? null,
            lastMessage: c.lastMessage,
            lastMessageAt: c.lastMessageAt,
            unreadCount: c.unreadCount,
        }));

        conversations.sort((a, b) => new Date(b.lastMessageAt) - new Date(a.lastMessageAt));

        // Enrich with project/actions context: for each partner, find projects owned by userId where partner signed
        const myProjects = await models.Project.findAll({
            where: { userId: userId },
            include: [{ model: models.Action, attributes: ["id", "title"] }],
            attributes: ["id", "title"]
        });

        if (myProjects.length > 0 && partnerIds.length > 0) {
            const allActionIds = [];
            const actionToProject = {};
            for (const proj of myProjects) {
                if (proj.Actions) {
                    for (const act of proj.Actions) {
                        allActionIds.push(act.id);
                        actionToProject[act.id] = proj.title;
                    }
                }
            }

            if (allActionIds.length > 0) {
                const partnerSignatures = await models.UserAction.findAll({
                    where: {
                        userId: { [Op.in]: partnerIds },
                        actionId: { [Op.in]: allActionIds }
                    },
                    include: [{ model: models.Action, attributes: ["id", "title"] }]
                });

                // Group by partnerId
                const contextMap = {};
                for (const sig of partnerSignatures) {
                    const pid = sig.userId;
                    if (!contextMap[pid]) contextMap[pid] = { projects: new Set(), actions: new Set() };
                    const projTitle = actionToProject[sig.actionId];
                    if (projTitle) contextMap[pid].projects.add(projTitle);
                    if (sig.Action && sig.Action.title) contextMap[pid].actions.add(sig.Action.title);
                }

                            // Case 2: I signed the partner projects (partner is owner)
            const partnerProjects = await models.Project.findAll({
                where: { userId: { [Op.in]: partnerIds } },
                include: [{ model: models.Action, attributes: ["id", "title"] }],
                attributes: ["id", "title", "userId"]
            });
            if (partnerProjects.length > 0) {
                const pActionIds = [];
                const pActionToProject = {};
                for (const proj of partnerProjects) {
                    for (const act of (proj.Actions || [])) {
                        pActionIds.push(act.id);
                        pActionToProject[act.id] = { title: proj.title, ownerId: proj.userId };
                    }
                }
                if (pActionIds.length > 0) {
                    const mySigs = await models.UserAction.findAll({
                        where: { userId: userId, actionId: { [Op.in]: pActionIds } }
                    });
                    for (const sig of mySigs) {
                        const info = pActionToProject[sig.actionId];
                        if (info) {
                            if (!contextMap[info.ownerId]) contextMap[info.ownerId] = { projects: new Set(), actions: new Set() };
                            contextMap[info.ownerId].projects.add(info.title);
                        }
                    }
                }
            }

            // Attach context to each conversation
                for (const conv of conversations) {
                    const ctx = contextMap[conv.partnerId];
                    if (ctx && ctx.projects.size > 0) {
                        const projNames = Array.from(ctx.projects);
                        const actNames = Array.from(ctx.actions);
                        conv.context = projNames.join(', ') + ' — ' + actNames.join(', ');
                    }
                }
            }
        }

        return res.status(200).json({ conversations });
    } catch (err) {
        console.error("conversations error:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

// Get messages in a conversation
exports.conversationWith = async (req, res) => {
    try {
        const userId = req.user.id;
        const otherId = parseInt(req.params.userId, 10);
        if (isNaN(otherId)) {
            return res.status(400).json({ message: "Invalid userId" });
        }

        const messages = await models.Message.findAll({
            where: {
                [Op.or]: [
                    { senderId: userId, recipientId: otherId },
                    { senderId: otherId, recipientId: userId },
                ],
            },
            order: [["createdAt", "ASC"]],
        });

        // Mark received messages as read
        await models.Message.update(
            { isRead: true },
            {
                where: {
                    senderId: otherId,
                    recipientId: userId,
                    isRead: false,
                },
            }
        );

        const partner = await models.User.findByPk(otherId, { attributes: ["id", "username", "isBot"] });
        return res.status(200).json({
            partner: partner ? { id: partner.id, username: partner.username } : null,
            messages,
        });
    } catch (err) {
        console.error("conversationWith error:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

// Search users by username
exports.searchUsers = async (req, res) => {
    try {
        const q = (req.query.q || "").trim();
        const myId = req.user.id;
        if (q.length < 2) {
            return res.status(200).json({ users: [] });
        }
        const users = await models.User.findAll({
            where: {
                username: { [Op.iLike]: "%" + q + "%" },
                id: { [Op.ne]: myId },
            },
            attributes: ["id", "username", "isBot"],
            limit: 20,
            order: [["username", "ASC"]],
        });
        return res.status(200).json({ users });
    } catch (err) {
        console.error("searchUsers error:", err);
        return res.status(500).json({ message: "Server error" });
    }
};

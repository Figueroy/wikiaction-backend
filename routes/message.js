const express = require("express");
const messageController = require("../controllers/message.controller");
const checkAuth = require("../middleware/check-auth").checkAuth;

const router = express.Router();

router.post("/send", checkAuth, messageController.send);
router.get("/conversations", checkAuth, messageController.conversations);
router.get("/conversation/:userId", checkAuth, messageController.conversationWith);
router.get("/search", checkAuth, messageController.searchUsers);

module.exports = router;

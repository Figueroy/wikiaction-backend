const express = require("express");
const router = express.Router();
const commentController = require("../controllers/comments.controller");
const { checkAuth } = require("../middleware/check-auth"); // Your JWT middleware

router.post(
    "/",
    checkAuth,
    commentController.createComment
);
router.post(
    "/vote",
    checkAuth,
    commentController.voteComment
);
router.get(
    "/:projectId",
    
    commentController.getComments
);

router.delete(
    "/:commentId",
    checkAuth,
    commentController.deleteComment
);

module.exports = router;

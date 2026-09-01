const express = require("express");
const router = express.Router();
const postController = require("../controllers/post.controller");
const checkAuthMiddleware = require("../middleware/check-auth");

router.post(
    "/createPost",
    checkAuthMiddleware.checkAuth,
    postController.createPost
);

module.exports = router;

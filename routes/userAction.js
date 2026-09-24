const express = require("express");
const router = express.Router();
const userActionController = require("../controllers/userAction.controller");
const checkAuthMiddleware = require("../middleware/check-auth");
const { engagementLimiter } = require("../middleware/rate-limit");

router.post(
    "/signOrUnsignActions",
    checkAuthMiddleware.checkAuth,
    engagementLimiter,
    userActionController.signOrUnsignActions
);
router.get("/usersInProject", userActionController.usersInProject);
router.get(
    "/readActionsSignedByUser",
    checkAuthMiddleware.checkAuth,
    userActionController.readActionsSignedByUser
);

router.post(
    "/signByEmail",
    engagementLimiter,
    userActionController.signByEmail
);


router.get(
    "/projectSigners",
    checkAuthMiddleware.checkAuth,
    userActionController.projectSigners
);

router.post(
    "/toggleRealized",
    checkAuthMiddleware.checkAuth,
    userActionController.toggleRealized
);

router.post(
    "/togglePrivate",
    checkAuthMiddleware.checkAuth,
    userActionController.togglePrivate
);

router.post(
    "/validateAction",
    checkAuthMiddleware.checkAuth,
    userActionController.validateAction
);

router.get(
    "/actionSigners",
    
    userActionController.actionSigners
);

router.post(
    "/remindRealization",
    checkAuthMiddleware.checkAuth,
    userActionController.remindRealization
);

module.exports = router;

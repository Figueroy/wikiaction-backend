const express = require("express");
const userController = require("../controllers/user.controller");
const checkAuthMiddleware = require("../middleware/check-auth");

const router = express.Router();

router.post("/sign-up", userController.signUp);
router.post("/log-in", userController.logIn);
router.post("/deleteUser", userController.deleteUser);
router.post("/forgotPassword", userController.forgotPassword);
router.post("/checkOTP", userController.checkOTP);
router.post("/resetPassword", userController.resetPassword);
router.post("/resetUsername", userController.resetUsername);
router.post("/resetLanguage", userController.resetLanguage);
router.post("/resetPasswordNoOTP", userController.resetPasswordNoOTP);
router.get("/credibility", userController.getCredibility);
router.get("/public-profile", userController.getPublicProfile);
router.get(
    "/user-data",
    checkAuthMiddleware.checkAuth,
    userController.returnUserData
);

router.put(
    "/update-profile",
    checkAuthMiddleware.checkAuth,
    userController.updateProfile
);
router.put(
    "/change-password",
    checkAuthMiddleware.checkAuth,
    userController.changePassword
);

module.exports = router;

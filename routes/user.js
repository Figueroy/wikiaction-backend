const express = require("express");
const userController = require("../controllers/user.controller");
const checkAuthMiddleware = require("../middleware/check-auth");

const router = express.Router();

router.post("/sign-up", userController.signUp);
router.post("/log-in", userController.logIn);
// ⛔ Endpoints agissant sur un compte : jeton obligatoire (le controleur verifie
// en plus que le compte vise est bien celui du porteur du jeton).
router.post("/deleteUser", checkAuthMiddleware.checkAuth, userController.deleteUser);
router.post("/forgotPassword", userController.forgotPassword);
router.post("/checkOTP", userController.checkOTP);
router.post("/resetPassword", userController.resetPassword);
router.post("/resetUsername", checkAuthMiddleware.checkAuth, userController.resetUsername);
router.post("/resetLanguage", checkAuthMiddleware.checkAuth, userController.resetLanguage);
router.post("/resetPasswordNoOTP", checkAuthMiddleware.checkAuth, userController.resetPasswordNoOTP);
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

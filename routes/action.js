const express = require("express");
const router = express.Router();
const actionController = require("../controllers/action.controller");
const checkAuthMiddleware = require("../middleware/check-auth");

router.post(
    "/createAction",
    checkAuthMiddleware.checkAuth,
    actionController.createAction
);
router.post(
    "/updateAction/:actionId",
    checkAuthMiddleware.checkAuth,
    actionController.updateAction
);
// router.get("/readAllActions", actionController.);
router.get(
    "/readOneAction",
    checkAuthMiddleware.checkAuth,
    actionController.readOneAction
);
router.get(
    "/readAllActionsForProjectWithUserSignStatus",
    checkAuthMiddleware.checkAuth,
    actionController.readAllActionsForProjectWithUserSignStatus
);
// PUBLIC et volontairement minimal : permet a un visiteur deconnecte d'ouvrir
// un lien d'engagement partage (/engage/<actionId>). Ne renvoie rien pour un
// projet non publie.
router.get(
    "/forEngage/:actionId",
    actionController.readActionForEngage
);
router.delete(
    "/deleteAction",
    checkAuthMiddleware.checkAuth,
    actionController.deleteAction
);

module.exports = router;

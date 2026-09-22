"use strict";

const express = require("express");
const router = express.Router();
const adminController = require("../controllers/admin.controller");
const { checkAdmin } = require("../middleware/checkAdmin");

// Tableau de bord interne : tout est protege par la cle d'administration.
router.get("/overview", checkAdmin, adminController.overview);
router.get("/real-users", checkAdmin, adminController.realUsers);

module.exports = router;
"use strict";

const express = require("express");
const router = express.Router();
const adminController = require("../controllers/admin.controller");
const stackController = require("../controllers/stack.controller");
const hostController = require("../controllers/host.controller");
const { checkAdmin } = require("../middleware/checkAdmin");

// Tableau de bord interne : tout est protege par la cle d'administration.
router.get("/overview", checkAdmin, adminController.overview);
router.get("/real-users", checkAdmin, adminController.realUsers);
router.get("/ips", checkAdmin, adminController.ips);
router.get("/bots", checkAdmin, adminController.bots);
router.get("/stack", checkAdmin, stackController.stack);
router.get("/host", checkAdmin, hostController.hostInfo);

// Interrupteur « vitrine publique » : lire l'etat, le basculer, relire le journal.
router.get("/settings", checkAdmin, adminController.lireReglages);
router.patch("/settings", checkAdmin, adminController.basculerReglages);
router.get("/settings-log", checkAdmin, adminController.journalReglages);

module.exports = router;
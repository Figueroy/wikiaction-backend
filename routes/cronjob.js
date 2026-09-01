const express = require("express");
const cronController = require("../controllers/cronjob.controller");
const router = express.Router();

router.post("/sendActionReminders", cronController.sendActionReminders);

module.exports = router;

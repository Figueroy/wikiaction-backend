const express = require("express");
const cronController = require("../controllers/cronjob.controller");
const router = express.Router();

router.post("/sendActionReminders", cronController.sendActionReminders);

// Vidage de la file des courriels de palier (plafond quotidien + etalement).
// protege par le meme en-tete "Pass <CRON_SECRET>" ; ?dry=1 pour simuler sans envoyer.
router.post("/flushEmails", cronController.flushEmails);

module.exports = router;

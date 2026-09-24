const express = require("express");
const cronController = require("../controllers/cronjob.controller");
const { checkAdmin } = require("../middleware/checkAdmin");

// Deux facons de s'authentifier, pour ne pas dependre d'un seul secret :
//  - en-tete "Pass <CRON_SECRET>" (le planificateur historique)
//  - en-tete x-admin-key (cle de la page de pilotage)
function cronAuth(req, res, next) {
    const incoming = (req.headers.authorization || "").split(" ")[1];
    if (incoming && process.env.CRON_SECRET && incoming === process.env.CRON_SECRET) return next();
    return checkAdmin(req, res, next);
}

const router = express.Router();

router.post("/sendActionReminders", cronController.sendActionReminders);

// Vidage de la file des courriels de palier (plafond quotidien + etalement).
// protege par le meme en-tete "Pass <CRON_SECRET>" ; ?dry=1 pour simuler sans envoyer.
router.post("/flushEmails", cronAuth, cronController.flushEmails);

module.exports = router;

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

// Recalcul de la credibilite des comptes : part des engagements HONORES (valides) sur
// les six derniers mois, lissage (h+1)/(t+1), 1 si aucune donnee dans la fenetre.
// Protege par le meme en-tete que les autres taches ; ?dry=1 simule sans ecrire.
// Sert a corriger la derive des anciens scores (increment +0,1 sans plafond) sans
// acces a la base : c'est la seule facon de recalculer la production.
router.post("/credibilite", cronAuth, async (req, res) => {
    try {
        const { recalculerTous } = require("../helpers/credibilite");
        const simulation = String(req.query.dry || "") === "1";
        const r = await recalculerTous({ appliquer: !simulation });
        res.json({
            ok: true,
            mode: simulation ? "simulation" : "applique",
            total: r.total,
            distribution: r.distribution,
            changements: r.changements.length,
        });
    } catch (e) {
        res.status(500).json({ ok: false, message: e.message });
    }
});

// Remise a l'heure des dates d'engagements SIMULES (catalogue d'exemples).
// Decalage global : la forme de l'historique est conservee, la derniere signature
// tombe aujourd'hui. Ne touche QUE les comptes `simule = true`.
// ?dry=1 pour simuler, ?forcer=1 pour ignorer le garde-fou des 7 jours.
router.post("/dates-simulees", cronAuth, async (req, res) => {
    try {
        const d = require("../helpers/datesSimulees");
        const simulation = String(req.query.dry || "") === "1";
        const forcer = String(req.query.forcer || "") === "1";
        const etat = await d.etatDates();
        const r = await d.decalerVersAujourdhui({ appliquer: !simulation, forcer });
        if (!simulation && r.action === "decale") await d.marquerApplique(r);
        res.json({ ok: r.ok, etatAvant: etat, ...r });
    } catch (e) {
        res.status(500).json({ ok: false, message: e.message });
    }
});

module.exports = router;

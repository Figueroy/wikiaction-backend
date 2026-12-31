require("dotenv").config();
const express = require("express");
const bodyParser = require("body-parser");
const app = express();

// ⛔ Railway place le backend derriere UN proxy. Sans ce reglage, `req.ip`
// vaut l'adresse interne du proxy pour tout le monde : la limitation des
// tentatives compterait tous les visiteurs dans le meme seau (et les traces de
// connexion enregistreraient la mauvaise adresse). 1 = un seul saut de confiance.
app.set("trust proxy", 1);

// En-tetes de securite. CSP desactivee (le frontend la pose lui-meme via
// Cloudflare Pages) et CORP en cross-origin : la valeur par defaut
// (same-origin) bloquerait les appels de wikiaction.org vers cette API.
const helmet = require("helmet");
app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: "cross-origin" },
    crossOriginEmbedderPolicy: false,
}));


// route imports
const userRoute = require("./routes/user");
const projectRoute = require("./routes/project");
const actionRoute = require("./routes/action");
const userActionRoute = require("./routes/userAction");
const postRoute = require("./routes/post");
const commentsRoute = require("./routes/comments");
const cronJobRoute = require("./routes/cronjob");
const messageRoute = require("./routes/message");
const metaRoute = require("./routes/meta");
const adminRoute = require("./routes/admin");
const settingsRoute = require("./routes/settings");

// middleware to use everywhere
app.use(bodyParser.json());

// CORS middleware
app.use((req, res, next) => {
    const allowedOrigins = ["https://wikiaction.org", "https://www.wikiaction.org", "https://wikiaction.pages.dev", "https://staging.wikiaction.pages.dev"];
    // Also read from CORS_ORIGIN env var (comma-separated)
    if (process.env.CORS_ORIGIN) {
        process.env.CORS_ORIGIN.split(",").forEach(o => {
            const trimmed = o.trim();
            if (trimmed && !allowedOrigins.includes(trimmed)) allowedOrigins.push(trimmed);
        });
    }
    const origin = req.headers.origin;
    if (allowedOrigins.includes(origin)) {
        res.header("Access-Control-Allow-Origin", origin);
    }
    res.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.header("Access-Control-Allow-Headers", "Content-Type, Authorization, x-admin-key");
    res.header("Access-Control-Allow-Credentials", "true");
    if (req.method === "OPTIONS") { return res.sendStatus(204); }
    next();
});

// Sante : reponse volontairement minimale (aucune requete en base).
// Sert au maintien en vie du service — Railway endort le backend apres ~5 min sans
// trafic, et le premier visiteur suivant recoit une erreur 522 de Cloudflare.
let KEEPALIVE_PINGS = 0;
// Dernier passage du vidage automatique des courriels (observe depuis /health).
let VIDAGE_DERNIER = null;
let KEEPALIVE_LAST = null;
app.get("/health", (req, res) => {
    // Le planificateur s'annonce avec x-keepalive: cron -> preuve observable qu'il tourne
    // (le compteur et l'uptime repartent a zero a chaque redemarrage du service).
    if (req.headers["x-keepalive"] === "cron") {
        KEEPALIVE_PINGS += 1;
        KEEPALIVE_LAST = new Date().toISOString();
    }
    res.status(200).json({
        ok: true,
        uptime: Math.round(process.uptime()),
        moment: new Date().toISOString(),
        keepalive_pings: KEEPALIVE_PINGS,
        keepalive_last: KEEPALIVE_LAST,
        courriels_dernier_vidage: VIDAGE_DERNIER,
    });
});

// route mounts
app.use("/user", userRoute);
app.use("/project", projectRoute);
app.use("/action", actionRoute);
app.use("/userAction", userActionRoute);
app.use("/post", postRoute);
app.use("/comments", commentsRoute);
app.use("/cronjob", cronJobRoute);
app.use("/message", messageRoute);
app.use("/meta", metaRoute);
app.use("/admin", adminRoute);
app.use("/settings", settingsRoute);

// Table de l'interrupteur « vitrine publique » : creee au demarrage si elle
// manque. Non bloquant : un incident de base ne doit pas empecher le service
// de repondre (la vitrine est alors consideree ouverte).
require("./helpers/vitrine")
    .assurerTables()
    .then(() => console.log("Table Settings prete (vitrine publique)"))
    .catch((e) => console.error("Table Settings :", e.message));

// Remise a l'heure des dates d'engagements SIMULES (catalogue d'exemples).
// Sans ca, le catalogue affiche une activite arretee au 18 septembre 2026 alors
// que les fiches ont ete modifiees jusqu'en novembre : le site paraissait mort.
// Uniquement des comptes `simule = true`, jamais un compte reel. Decalage global :
// la forme de l'historique est conservee, la derniere signature tombe aujourd'hui.
// Ne rejoue pas si les dates ont moins de 7 jours (voir helpers/datesSimulees.js).
if (process.env.DATES_SIMULEES_AUTO !== "false") {
    setTimeout(async () => {
        try {
            const d = require("./helpers/datesSimulees");
            const r = await d.decalerVersAujourdhui({ appliquer: true });
            console.log("[dates simulees]", JSON.stringify(r));
            if (r.action === "decale") await d.marquerApplique(r);
        } catch (e) {
            console.error("[dates simulees] echec :", e.message);
        }
    }, 30000);
}


// Vidage automatique de la file des courriels de palier.
// Le backend s'en charge lui-meme (toutes les 3 min, lot de 5) : le planificateur
// externe n'a donc AUCUN secret a detenir, il ne sert qu'a garder le service eveille.
// Plafond quotidien et etalement restent la responsabilite de helpers/emailQueue.js.
if (process.env.EMAIL_AUTOSEND !== "false") {
    const emailQueue = require("./helpers/emailQueue");
    const PERIODE_MS = parseInt(process.env.EMAIL_AUTOSEND_PERIOD_MS || "180000", 10);
    const unVidage = async (origine) => {
        try {
            const r = await emailQueue.flush({ batch: 5 });
            VIDAGE_DERNIER = { moment: new Date().toISOString(), origine, ...r };
        } catch (e) {
            VIDAGE_DERNIER = { moment: new Date().toISOString(), origine, erreur: String(e.message).slice(0, 200) };
            console.error("vidage " + origine + " :", e.message);
        }
    };
    setTimeout(() => {
        unVidage("demarrage");
        setInterval(() => unVidage("periodique"), PERIODE_MS);
    }, 60000);
    console.log(`Vidage automatique des courriels actif (toutes les ${Math.round(PERIODE_MS / 1000)} s)`);
}

// Listen on pc port
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on PORT ${PORT}`));

require("dotenv").config();
const express = require("express");
const bodyParser = require("body-parser");
const app = express();

// ⛔ Railway place le backend derriere UN proxy. Sans ce reglage, `req.ip`
// vaut l'adresse interne du proxy pour tout le monde : la limitation des
// tentatives compterait tous les visiteurs dans le meme seau (et les traces de
// connexion enregistreraient la mauvaise adresse). 1 = un seul saut de confiance.
app.set("trust proxy", 1);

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
app.get("/health", (req, res) => {
    res.status(200).json({
        ok: true,
        uptime: Math.round(process.uptime()),
        moment: new Date().toISOString(),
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

// Listen on pc port
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on PORT ${PORT}`));

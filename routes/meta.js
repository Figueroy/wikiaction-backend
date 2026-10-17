const express = require("express");
const router = express.Router();
const db = require("../models");
const { vitrinePublique } = require("../helpers/vitrine");

const BASE_URL = "https://wikiaction.org";
const DEFAULT_IMAGE = `${BASE_URL}/og-banner.png`;

/**
 * GET /meta/project/:id
 * Pre-rendered HTML with Open Graph tags for social crawlers
 */
router.get("/project/:id", async (req, res) => {
    try {
        const project = await db.Project.findByPk(req.params.id, {
            include: [
                {
                    model: db.User,
                    attributes: ["username"],
                },
                {
                    model: db.Action,
                    attributes: ["id", "title", "peopleNeeded", "peopleThreshold"],
                },
            ],
        });

        if (!project || !project.isPublished) {
            return res.status(404).send("<html><body><h1>Project not found</h1></body></html>");
        }

        // Count total engaged users across all actions
        let totalEngaged = 0;
        let totalNeeded = 0;
        if (project.Actions && project.Actions.length > 0) {
            const actionIds = project.Actions.map(a => a.id);
            const engagements = await db.UserAction.count({
                where: { actionId: actionIds },
            });
            totalEngaged = engagements;
            totalNeeded = project.Actions.reduce((sum, a) => sum + (a.peopleNeeded || 0), 0);
        }

        const title = project.title;
        const description = (project.description || "").substring(0, 200);
        const creator = project.User ? project.User.username : "Anonyme";
        const engagementText = totalEngaged > 0
            ? ` — ${totalEngaged} engagé(s) sur ${totalNeeded} nécessaire(s)`
            : "";
        const ogDescription = `${description}${engagementText}`;
        const projectUrl = `${BASE_URL}/projets/${project.id}`;

        const html = `<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <title>${escapeHtml(title)} — Wikiaction</title>
    <meta name="description" content="${escapeAttr(ogDescription)}">

    <!-- Open Graph -->
    <meta property="og:type" content="website">
    <meta property="og:title" content="${escapeAttr(title)}">
    <meta property="og:description" content="${escapeAttr(ogDescription)}">
    <meta property="og:url" content="${projectUrl}">
    <meta property="og:image" content="${DEFAULT_IMAGE}">
    <meta property="og:site_name" content="Wikiaction">
    <meta property="og:locale" content="fr_FR">

    <!-- Twitter Card -->
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${escapeAttr(title)}">
    <meta name="twitter:description" content="${escapeAttr(ogDescription)}">
    <meta name="twitter:image" content="${DEFAULT_IMAGE}">

    <!-- JSON-LD Structured Data -->
    <script type="application/ld+json">
    ${JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Project",
        "name": title,
        "description": project.description || "",
        "url": projectUrl,
        "image": DEFAULT_IMAGE,
        "creator": {
            "@type": "Person",
            "name": creator,
        },
        "dateCreated": project.createdAt,
        "location": project.location || "",
    }, null, 2)}
    </script>

    <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 2em auto; padding: 0 1em; color: #333; }
        h1 { color: #1a1a2e; }
        .meta { color: #666; font-size: 0.9em; }
        .engage-bar { background: #f0f0f0; border-radius: 8px; padding: 1em; margin-top: 1em; }
        .bar { background: #e0e0e0; border-radius: 4px; height: 8px; margin-top: 0.5em; overflow: hidden; }
        .bar-fill { background: #c8a951; height: 100%; border-radius: 4px; }
    </style>
</head>
<body>
    <h1>${escapeHtml(title)}</h1>
    <p class="meta">Par ${escapeHtml(creator)}${project.location ? " — " + escapeHtml(project.location) : ""}</p>
    <p>${escapeHtml(project.description || "")}</p>
    ${totalNeeded > 0 ? `
    <div class="engage-bar">
        <strong>${totalEngaged}</strong> engagé(s) sur <strong>${totalNeeded}</strong>
        <div class="bar"><div class="bar-fill" style="width: ${Math.min(100, Math.round(totalEngaged / totalNeeded * 100))}%"></div></div>
    </div>` : ""}
    <p><a href="${projectUrl}">Voir le projet sur Wikiaction →</a></p>
</body>
</html>`;

        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.send(html);
    } catch (err) {
        console.error("Meta project error:", err);
        res.status(500).send("<html><body><h1>Error</h1></body></html>");
    }
});

/**
 * GET /meta/home
 * Pre-rendered HTML for the homepage (social sharing of wikiaction.org)
 */
router.get("/home", async (req, res) => {
    try {
        const projectCount = await db.Project.count({ where: { isPublished: true } });

        const title = "Wikiaction — Plateforme d'actions collectives";
        const description = `Rejoignez ${projectCount} projets d'action collective. Engagez-vous concrètement pour transformer votre communauté.`;

        const html = `<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeAttr(description)}">

    <meta property="og:type" content="website">
    <meta property="og:title" content="${escapeAttr(title)}">
    <meta property="og:description" content="${escapeAttr(description)}">
    <meta property="og:url" content="${BASE_URL}">
    <meta property="og:image" content="${DEFAULT_IMAGE}">
    <meta property="og:site_name" content="Wikiaction">
    <meta property="og:locale" content="fr_FR">

    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${escapeAttr(title)}">
    <meta name="twitter:description" content="${escapeAttr(description)}">
    <meta name="twitter:image" content="${DEFAULT_IMAGE}">

    <script type="application/ld+json">
    ${JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Organization",
        "name": "Wikiaction",
        "url": BASE_URL,
        "description": description,
        "logo": DEFAULT_IMAGE,
    })}
    </script>
</head>
<body>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeAttr(description)}</p>
    <p><a href="${BASE_URL}">Découvrir les projets →</a></p>
</body>
</html>`;

        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.send(html);
    } catch (err) {
        console.error("Meta home error:", err);
        res.status(500).send("<html><body><h1>Error</h1></body></html>");
    }
});

/**
 * GET /meta/sitemap.xml
 * Dynamic sitemap listing all published projects
 */
router.get("/sitemap.xml", async (req, res) => {
    try {
        // Vitrine fermee : aucune fiche projet n'est listee. Sans ce test, le
        // sitemap continuerait de publier les 106 projets aux moteurs de
        // recherche meme quand le site ne les montre plus.
        const ouvert = await vitrinePublique();
        const projects = ouvert
            ? await db.Project.findAll({
                  where: { isPublished: true },
                  attributes: ["id", "updatedAt"],
                  order: [["updatedAt", "DESC"]],
              })
            : [];

        const urls = projects.map(p => `  <url>
    <loc>${BASE_URL}/projets/${p.id}</loc>
    <lastmod>${p.updatedAt ? p.updatedAt.toISOString().split("T")[0] : ""}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>`).join("\n");

        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${BASE_URL}</loc>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>${ouvert ? `
  <url>
    <loc>${BASE_URL}/projets</loc>
    <changefreq>daily</changefreq>
    <priority>0.9</priority>
  </url>` : ""}
${urls}
</urlset>`;

        res.setHeader("Content-Type", "application/xml; charset=utf-8");
        res.send(xml);
    } catch (err) {
        console.error("Sitemap error:", err);
        res.status(500).send("Error generating sitemap");
    }
});

/**
 * GET /meta/robots.txt
 */
router.get("/robots.txt", async (req, res) => {
    // Vitrine fermee : on retire aussi les fiches projet et la recherche de
    // l'indexation, sinon les moteurs continuent de les proposer.
    let ouvert = true;
    try {
        ouvert = await vitrinePublique();
    } catch (e) {
        ouvert = true;
    }
    const LANGUES = ["fr", "en", "es", "it", "hi", "de", "ru", "zh", "ar"];
    // Memes interdictions que le robots.txt du depot (compte, tableau de bord,
    // edition, profil), avec la variante prefixee par la langue.
    const chemins = ["/account", "/admin", "/admin/", "/edit/", "/profile"];
    const prive = [];
    chemins.forEach((c) => {
        LANGUES.forEach((lg) => prive.push(`Disallow: /${lg}${c}`));
        prive.push(`Disallow: ${c}`);
    });
    const ferme = ouvert
        ? []
        : [
              "Disallow: /projets/",
              "Disallow: /*/projets/",
              "Disallow: /projects",
              "Disallow: /*/projects",
              "Disallow: /search-actions",
              "Disallow: /*/search-actions",
          ];
    const robots = [
        "User-agent: *",
        "Allow: /",
        "Disallow: /user/",
        "Disallow: /userAction/",
        "Disallow: /comments/",
        "Disallow: /message/",
        "Disallow: /cronjob/",
        ...prive,
        ...ferme,
        "",
        "# Pages internes (contenu non public, charge a la demande)",
        "Disallow: /pages/",
        "",
        `Sitemap: ${BASE_URL}/sitemap.xml`,
        "",
    ].join("\n");
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.send(robots);
});

function escapeHtml(str) {
    if (!str) return "";
    return str.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeAttr(str) {
    if (!str) return "";
    return str.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}


/**
 * GET /meta/llms.txt
 * Fichier llms.txt pour les agents IA et les LLM (comptes bots inclus)
 */
router.get("/llms.txt", async (req, res) => {
    try {
        const projectCount = await db.Project.count({ where: { isPublished: true } });

        const llmsContent = `# Wikiaction.org

## Description
Wikiaction is a collective action platform where users create and manage community projects. People can create projects, define actions with specific skills needed, and engage by signing up to participate in actions that match their skills.

## Purpose
- Connect people who want to take collective action on local, regional, national, or international issues
- Match project needs (skills required) with volunteers who have those skills
- Track engagement and project progress through participation metrics

## Key Features
- Project creation with detailed action plans
- Skill-based volunteer matching
- Multi-language support (FR, EN, ES, IT, HI)
- Public project directory with search and filters
- User messaging system for coordination
- Engagement tracking and statistics

## Public API Endpoints

### Projects
- \`GET /project/bubbleData\` - Lightweight list for the home bubble chart (id, title, signers, threshold)
- \`GET /project/listData\` - Lightweight list for the projects page (accepts ?userId= for votes)
- \`GET /project/readAllProjects\` - Full list of published projects with engagements (~19 MB, prefer the light endpoints)
- \`GET /project/readOneProjectById/:id\` - Get details of a specific project
- \`GET /project/mapMarkers\` - Get projects with geolocation data for map display

### Actions
- \`GET /action/readAllActions\` - List all actions across published projects

### Users
- \`GET /user/public-profile?userId=<id>\` - Get public user profile information

## Project Structure
- **Projects** have a scope (local, regional, national, international) and location
- **Actions** are tasks within projects, requiring specific skills and number of participants
- **Users** can create projects and engage in actions by signing up
- **Skills** are categories like gardening, coding, teaching, medical, etc.

## Language
Primary language is French, with full support for English, Spanish, Italian, and Hindi.

## Current Statistics
- ${projectCount} published projects

## Bot accounts
Accounts may be flagged as bots (\`isBot\` on the user). Bot accounts can sign up, engage in
actions and create projects like any other account; the flag exempts them from the
anti-abuse rules meant for humans and displays a "Bot" badge on their public profile.

## Contact
For API access or partnership inquiries: contact@wikiaction.org

## Technical Notes
- API base URL: https://wikiaction-backend-production.up.railway.app
- Most endpoints are public and don't require authentication
- User-specific operations (creating projects, engaging in actions) require JWT authentication
`;

        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.send(llmsContent);
    } catch (error) {
        console.error("Error generating llms.txt:", error);
        res.status(500).send("Error generating llms.txt");
    }
});

module.exports = router;

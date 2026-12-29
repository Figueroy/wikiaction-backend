const express = require("express");
const router = express.Router();
const db = require("../models");
const { vitrinePublique } = require("../helpers/vitrine");
const { compteSelonPolitique } = require("../helpers/agents");
const projectController = require("../controllers/project.controller");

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
                { model: db.User, attributes: ["username"] },
                { model: db.Action },
            ],
        });

        if (!project || !project.isPublished) {
            return res.status(404).send('<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Projet introuvable</title></head><body><h1>Projet introuvable</h1><p><a href="' + BASE_URL + '/fr/">Retour a l\'accueil Wikiaction</a></p></body></html>');
        }

        const actions = project.Actions || [];

        // Engagements par action : MEME regle que le reste du site (engagements non
        // verifies et comptes du jeu de donnees ecartes, politique d'agent
        // appliquee) — sinon le detail par action contredirait le seuil du projet.
        // On ne garde QUE le nombre : jamais l'identite, le courriel ni la moindre
        // donnee d'un participant.
        const engagements = await engagementsBulles(actions);

        // Seuil et engages de la BRANCHE (projet + sous-projets) : meme utilitaire
        // que l'endpoint /project/threshold/:id, donc memes chiffres que le site.
        // Totaux de la BRANCHE (projet + sous-projets) : memes donnees que le
        // graphique d'accueil et la page Explorer, donc une seule regle de
        // comptage pour tout le site.
        let branche = { signers: 0, needed: 0 };
        try {
            const data = await donneesBulles();
            const liste = (data && (data.projects || data.allProjects)) || [];
            const arbre = arbreBulles(liste);
            branche = arbre.index.has(project.id) ? arbre.calcul(project.id) : { signers: 0, needed: 0 };
        } catch (e) {
            branche = { signers: 0, needed: 0 };
        }

        const enfants = await db.Project.findAll({
            where: { parentProjectId: project.id, isPublished: true },
            attributes: ["id", "title"],
        });

        const porteur = project.User ? project.User.username : "Anonyme";
        const title = project.title;
        const description = (project.description || "").replace(/\s+/g, " ").substring(0, 300);
        const projectUrl = lienProjet(project.id);

        const jsonld = {
            "@context": "https://schema.org",
            "@type": "Project",
            name: title,
            description: project.description || "",
            url: projectUrl,
            image: DEFAULT_IMAGE,
            creator: { "@type": "Person", name: porteur },
            dateCreated: project.createdAt,
            location: project.location || "",
        };

        const dates = [];
        if (project.start) dates.push("du " + dateFr(project.start));
        if (project.end) dates.push((project.start ? "au " : "jusqu'au ") + dateFr(project.end));

        const etatSeuil = branche.needed > 0
            ? Math.min(100, Math.round(branche.signers / branche.needed * 100))
            : 0;

        let corps = '<h1>' + escapeHtml(title) + '</h1>\n';
        corps += '<p class="meta">Porteur : ' + escapeHtml(porteur) + '</p>\n';
        corps += '<p class="meta">Statut : ' + (project.isLaunched ? "lance" : "en mobilisation") + '</p>\n';
        corps += '<p class="meta">Portee : ' + escapeHtml(porteeFr(project.scope))
            + (project.location ? ' - Lieu : ' + escapeHtml(project.location) : "") + '</p>\n';
        if (dates.length) corps += '<p class="meta">Dates : ' + escapeHtml(dates.join(" ")) + '</p>\n';
        corps += '<p class="meta">Cree le ' + escapeHtml(dateFr(project.createdAt)) + '</p>\n';

        corps += '<div class="engage"><strong>' + branche.signers + '</strong> engage(s) sur <strong>'
            + branche.needed + '</strong> necessaire(s)'
            + (enfants.length ? " (projet et sous-projets confondus)" : "")
            + '<div class="bar"><i style="width:' + etatSeuil + '%"></i></div>'
            + '<p class="meta">Seuil d\'efficacite atteint : ' + etatSeuil + ' %</p></div>\n';

        if (project.description) corps += '<h2>Probleme identifie</h2>\n' + proseFr(project.description) + '\n';
        if (project.solution) corps += '<h2>Solution proposee</h2>\n' + proseFr(project.solution) + '\n';
        if (project.mobilization) corps += '<h2>Methode de calcul du seuil</h2>\n' + proseFr(project.mobilization) + '\n';

        corps += '<h2>Actions (' + actions.length + ')</h2>\n';
        if (!actions.length) {
            corps += '<p>Aucune action publique pour ce projet.</p>\n';
        }
        actions.forEach(function (a) {
            const eng = engagements.get(a.id) || 0;
            const seuil = a.peopleNeeded || 0;
            corps += '<div class="act">\n<h3>' + escapeHtml(a.title) + '</h3>\n';
            if (a.contains) corps += proseFr(a.contains) + '\n';
            corps += '<p class="kv">Participation : ' + eng + ' / ' + seuil
                + (a.engagementUnit ? ' ' + escapeHtml(a.engagementUnit) : "")
                + (a.maxPerPerson ? ' (max ' + a.maxPerPerson + ' par personne)' : "") + '</p>\n';
            const freq = frequenceFr(a);
            if (freq) corps += '<p class="kv">Frequence : ' + escapeHtml(freq) + '</p>\n';
            const ech = dateFr(a.end) || dateFr(a.start);
            if (ech) corps += '<p class="kv">Echeance : ' + escapeHtml(ech) + '</p>\n';
            const lieu = lieuFr(a);
            if (lieu) corps += '<p class="kv">Lieu : ' + escapeHtml(lieu) + '</p>\n';
            if (a.skills && (Array.isArray(a.skills) ? a.skills.length : true)) {
                const sk = Array.isArray(a.skills) ? a.skills.join(", ") : String(a.skills);
                if (sk) corps += '<p class="kv">Competences requises : ' + escapeHtml(sk) + '</p>\n';
            }
            corps += '<p class="kv">Remuneration : ' + (a.isPaid ? "oui" : "non")
                + (a.isPaid && a.payDescription ? " - " + escapeHtml(a.payDescription) : "") + '</p>\n';
            corps += '</div>\n';
        });

        if (enfants.length) {
            corps += '<h2>Sous-projets (' + enfants.length + ')</h2>\n<ul>\n';
            enfants.forEach(function (e) {
                corps += '<li><a href="' + lienProjet(e.id) + '">' + escapeHtml(e.title) + '</a></li>\n';
            });
            corps += '</ul>\n';
        }

        corps += '<p><a href="' + projectUrl + '">Voir le projet sur Wikiaction</a></p>\n';
        corps += '<p><a href="' + BASE_URL + '/fr/projects">Explorer tous les projets</a></p>\n';

        const html = enteteHtml(title + " - Wikiaction", description || title, projectUrl, jsonld) + corps + '</body>\n</html>';

        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "public, max-age=300");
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
        const title = "Wikiaction - Plateforme d'actions collectives";
        const description = "Rejoignez " + projectCount + " projets d'action collective. Engagez-vous concretement pour transformer votre communaute.";

        let corps = '<h1>' + escapeHtml(title) + '</h1>\n<p>' + escapeHtml(description) + '</p>\n';

        let ouvert = true;
        try { ouvert = await vitrinePublique(); } catch (e) { ouvert = true; }

        if (ouvert) {
            try {
                const data = await donneesBulles();
                const liste = (data && (data.projects || data.allProjects)) || [];
                const vedettes = selectionVedettes(liste, 21);
                corps += '<h2>Projets mis en avant (' + vedettes.length + ')</h2>\n<ul>\n';
                vedettes.forEach(function (p) {
                    corps += '<li><a href="' + lienProjet(p.id) + '">' + escapeHtml(p.title) + '</a> - '
                        + p.signers + ' engage(s) sur ' + p.needed + '</li>\n';
                });
                corps += '</ul>\n';
            } catch (e) {
                console.error("Meta home : donnees de bulles indisponibles", e);
            }
            corps += '<p><a href="' + BASE_URL + '/fr/projects">Explorer les ' + projectCount + ' projets</a></p>\n';
        } else {
            corps += '<p>Le catalogue des projets est momentanement ferme.</p>\n';
        }

        const jsonld = {
            "@context": "https://schema.org",
            "@type": "Organization",
            name: "Wikiaction",
            url: BASE_URL,
            description: description,
            logo: DEFAULT_IMAGE,
        };
        const html = enteteHtml(title, description, BASE_URL + "/fr/", jsonld) + corps + '</body>\n</html>';

        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "public, max-age=300");
        res.send(html);
    } catch (err) {
        console.error("Meta home error:", err);
        res.status(500).send("<html><body><h1>Error</h1></body></html>");
    }
});

/**
 * GET /meta/explorer
 * Liste pre-rendue de TOUS les projets publies : titre, lien, engages / seuil.
 * Memes chiffres que le graphique d'accueil (agregation de branche + plafond).
 */
router.get("/explorer", async (req, res) => {
    try {
        const ouvert = await vitrinePublique();
        const title = "Explorer les projets - Wikiaction";
        let corps = '<h1>Explorer les projets</h1>\n';

        if (!ouvert) {
            corps += '<p>Le catalogue des projets est momentanement ferme.</p>\n';
        } else {
            const data = await donneesBulles();
            const liste = (data && (data.projects || data.allProjects)) || [];
            const arbre = arbreBulles(liste);
            const lignes = liste.map(function (p) {
                const roll = arbre.calcul(p.id);
                const ratio = roll.needed > 0 ? Math.min(1, roll.signers / roll.needed) : 0;
                return { id: p.id, title: titreDe(p, "fr"), signers: roll.signers, needed: roll.needed, ratio: ratio, isLaunched: p.isLaunched };
            }).sort(function (a, b) {
                if (a.ratio !== b.ratio) return b.ratio - a.ratio;
                return String(a.title).localeCompare(String(b.title), "fr");
            });

            corps += '<p>' + lignes.length + ' projets publies.</p>\n<ul>\n';
            lignes.forEach(function (p) {
                corps += '<li><a href="' + lienProjet(p.id) + '">' + escapeHtml(p.title) + '</a> - '
                    + p.signers + ' engage(s) sur ' + p.needed
                    + (p.isLaunched ? ' (lance)' : "") + '</li>\n';
            });
            corps += '</ul>\n';
        }

        const description = "Liste complete des projets publies sur Wikiaction, avec le nombre d'engages et le seuil de chaque projet.";
        const html = enteteHtml(title, description, BASE_URL + "/fr/projects", null) + corps
            + '<p><a href="' + BASE_URL + '/fr/">Retour a l\'accueil</a></p>\n</body>\n</html>';

        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader("Cache-Control", "public, max-age=300");
        res.send(html);
    } catch (err) {
        console.error("Meta explorer error:", err);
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

/* ---------------------------------------------------------------------------
 * Rendu des pages pre-rendues (lecteurs sans JavaScript : agents IA, apercus).
 * Aucune donnee privee n'est rendue : jamais de courriel, de message, ni
 * d'identifiant de compte. Seuls le nom public du porteur et les chiffres
 * d'engagement sont repris.
 * ------------------------------------------------------------------------- */

// Meme plafond d'affichage que le frontend (core.js, PLAFOND_TEST_SEUIL) : sur
// wikiaction.org la jauge ne montre jamais plus de 3 % du seuil, pour ne pas
// laisser croire a une mobilisation reelle. Le pre-rendu applique la meme regle
// que la page visible, sinon les deux chiffres se contrediraient.
const PLAFOND_TEST_SEUIL = 0.03;
function plafondTest(n, needed) {
    const seuil = needed || 0;
    if (seuil <= 0) return n;
    return Math.min(n, Math.floor(PLAFOND_TEST_SEUIL * seuil));
}

const SCOPES_FR = { local: "Local", regional: "Regional", national: "National", international: "International", mondiale: "Mondial" };
function porteeFr(scope) {
    if (!scope) return "Local";
    const s = String(scope).replace(/e$/, "");
    return SCOPES_FR[s] || SCOPES_FR[scope] || String(scope);
}

const JOURS_FR = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const CODE_JOUR = { mon: "lundi", tue: "mardi", wed: "mercredi", thu: "jeudi", fri: "vendredi", sat: "samedi", sun: "dimanche" };
function joursFr(v) {
    if (!v) return null;
    const arr = (Array.isArray(v) ? v : String(v).split(",")).map((x) => String(x).trim()).filter(Boolean);
    const out = [];
    for (const x of arr) {
        if (/^\d+$/.test(x)) { const n = parseInt(x, 10); if (n >= 1 && n <= 7) out.push(JOURS_FR[n % 7]); }
        else if (CODE_JOUR[x.toLowerCase()]) out.push(CODE_JOUR[x.toLowerCase()]);
    }
    return out.length ? Array.from(new Set(out)).join(", ") : null;
}
function frequenceFr(a) {
    if (a.actionType === "one-time") return "Ponctuelle";
    if (a.actionType === "ongoing") return "Continue, toute l'annee";
    if (a.actionType === "repeated") { const j = joursFr(a.actionDays); return j ? "Recurrente - " + j : "Recurrente"; }
    return null;
}
function dateFr(v) {
    if (!v) return null;
    // Sequelize renvoie un objet Date : String(Date) donne « Mon Aug 17 2026 »,
    // pas une date ISO. On normalise avant de formater.
    const s = (v instanceof Date) ? v.toISOString() : String(v);
    const m = s.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? m[3] + "/" + m[2] + "/" + m[1] : s.slice(0, 10);
}

// Libelles des types de lieu d'une action (valeurs telles que stockees).
const LIEUX_FR = { online: "En ligne", public: "Lieu public", home: "A domicile", physical: "Sur place" };
function lieuFr(a) {
    const t = a.actionLocation ? (LIEUX_FR[String(a.actionLocation).toLowerCase()] || String(a.actionLocation)) : "";
    const adr = a.actionAddress ? String(a.actionAddress) : "";
    return [t, adr].filter(Boolean).join(" - ");
}

// Markdown tres leger, applique APRES echappement : gras et liens http(s).
function mdLeger(s) {
    return s
        .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
}
function lienProjet(id) { return BASE_URL + "/fr/projets/" + id; }
function proseFr(txt) {
    if (!txt) return "";
    return String(txt).trim().split(/\n{2,}/)
        .map(function (b) { return b.trim(); })
        .filter(function (b) { return b && !/^-{3,}$/.test(b); })
        .map(function (bloc) {
            return "<p>" + mdLeger(escapeHtml(bloc)).replace(/\n/g, "<br>") + "</p>";
        }).join("\n");
}
const STYLE_PAGE = [
    "body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:760px;margin:2em auto;padding:0 1em;color:#222;line-height:1.55}",
    "h1{color:#1a1a2e;font-size:1.5rem}h2{color:#1a1a2e;font-size:1.1rem;margin-top:1.8em}h3{font-size:1rem;margin:.1em 0 .3em}",
    ".meta{color:#666;font-size:.9rem;margin:.2em 0}",
    ".engage{background:#f4f4f4;border-radius:8px;padding:.8em 1em;margin:1em 0}",
    ".bar{background:#e0e0e0;border-radius:4px;height:8px;overflow:hidden;margin-top:.4em}.bar>i{display:block;background:#c8a951;height:100%}",
    ".act{border-left:3px solid #c8a951;padding-left:.9em;margin:1.2em 0}",
    "ul{padding-left:1.3em}li{margin:.25em 0}",
    ".kv{margin:.15em 0;font-size:.92rem}",
].join("")

/* ---------------------------------------------------------------------------
 * Donnees du graphique a bulles (meme source que l'accueil) et agregation de
 * branche, fideles a getRollupThreshold + plafondTest du frontend.
 * ------------------------------------------------------------------------- */
/**
 * Nombre d'engages RETENU par action, avec EXACTEMENT la regle du site
 * (celle de /project/bubbleData et /project/listData) : engagements des adresses
 * non verifiees ecartes, comptes du jeu de donnees ecartes, et politique d'agent
 * de chaque action appliquee. On ne renvoie que des NOMBRES : jamais l'identite,
 * le courriel ni la moindre donnee d'un participant.
 */
async function engagementsBulles(actions) {
    const out = new Map();
    if (!actions || !actions.length) return out;
    const S = db.sequelize;
    const LITT_LIVRABLE = S.literal('("UserAction"."livrable" IS NOT NULL AND btrim("UserAction"."livrable") <> \'\')');
    let rows = [];
    try {
        rows = await db.UserAction.findAll({
            attributes: [
                "actionId",
                [S.literal('"User"."isBot"'), "estAgent"],
                [LITT_LIVRABLE, "aUnLivrable"],
                [S.fn("COUNT", S.literal("*")), "cnt"],
                [S.fn("SUM", S.fn("COALESCE", S.fn("NULLIF", S.col("quantity"), 0), 1)), "qty"],
            ],
            include: [{ model: db.User, attributes: [], required: true, where: { emailVerified: true, simule: false } }],
            where: { actionId: actions.map(function (a) { return a.id; }) },
            group: ["actionId", S.literal('"User"."isBot"'), LITT_LIVRABLE],
            raw: true,
        });
    } catch (e) {
        rows = [];
    }
    const comptes = new Map();
    rows.forEach(function (r) {
        const cur = comptes.get(r.actionId) || { humains: 0, qtyHumains: 0, agentsAvec: 0, qtyAgentsAvec: 0, agentsSans: 0 };
        const cnt = parseInt(r.cnt, 10) || 0;
        const qty = parseInt(r.qty, 10) || 0;
        if (r.estAgent) {
            if (r.aUnLivrable) { cur.agentsAvec += cnt; cur.qtyAgentsAvec += qty; }
            else { cur.agentsSans += cnt; }
        } else {
            cur.humains += cnt;
            cur.qtyHumains += qty;
        }
        comptes.set(r.actionId, cur);
    });
    const vide = { humains: 0, qtyHumains: 0, agentsAvec: 0, qtyAgentsAvec: 0, agentsSans: 0 };
    actions.forEach(function (a) { out.set(a.id, compteSelonPolitique(comptes.get(a.id) || vide, a)); });
    return out;
}

function donneesBulles() {
    return new Promise(function (resolve, reject) {
        const fauxRes = {
            json: function (d) { resolve(d); },
            status: function () { return fauxRes; },
            send: function (d) { resolve(d); },
        };
        try {
            Promise.resolve(projectController.getBubbleData({ query: {} }, fauxRes)).catch(reject);
        } catch (e) { reject(e); }
    });
}

function arbreBulles(liste) {
    const index = new Map(liste.map(function (p) { return [p.id, p]; }));
    const enfants = new Map();
    liste.forEach(function (p) {
        if (!p.parentProjectId) return;
        if (!enfants.has(p.parentProjectId)) enfants.set(p.parentProjectId, []);
        enfants.get(p.parentProjectId).push(p.id);
    });
    const memo = new Map();
    function calcul(id, vus) {
        if (memo.has(id)) return memo.get(id);
        const p = index.get(id);
        if (!p) return { signers: 0, needed: 0 };
        vus = vus || new Set();
        if (vus.has(id)) return { signers: 0, needed: 0 };
        vus.add(id);
        let needed = p.needed || 0, signers = p.signers || 0;
        (enfants.get(id) || []).forEach(function (c) {
            const r = calcul(c, vus);
            needed += r.needed; signers += r.signers;
        });
        const out = { signers: plafondTest(signers, needed), needed: needed };
        memo.set(id, out);
        return out;
    }
    return { racines: liste.filter(function (p) { return !p.parentProjectId; }), calcul: calcul, index: index };
}

function titreDe(p, langue) {
    if (p.translations && p.translations[langue] && p.translations[langue].title) return p.translations[langue].title;
    return p.title;
}

/* Meme selection que le graphique d'accueil (bubbles.js) : 21 projets au plus,
 * parmi les racines en mobilisation (ratio < 1) : 11 plus recents, puis les 5
 * plus proches du seuil, puis les 5 plus engages. */
function selectionVedettes(liste, maxi) {
    maxi = maxi || 21;
    const arbre = arbreBulles(liste);
    const stats = arbre.racines.map(function (p) {
        const roll = arbre.calcul(p.id);
        const ratio = roll.needed > 0 ? Math.min(1, roll.signers / roll.needed) : 0.5;
        return { id: p.id, title: titreDe(p, "fr"), signers: roll.signers, needed: roll.needed, ratio: ratio, createdAt: p.createdAt || "" };
    }).filter(function (s) { return s.ratio < 1; });

    const dernierN = Math.round(maxi * 11 / 21);
    const procheN = Math.round(maxi * 16 / 21);
    const choisis = [], vus = new Set();
    function ajouter(p) { if (!vus.has(p.id)) { vus.add(p.id); choisis.push(p); } }

    stats.slice().sort(function (a, b) { return String(b.createdAt).localeCompare(String(a.createdAt)); })
        .slice(0, dernierN).forEach(ajouter);
    stats.filter(function (p) { return !vus.has(p.id); })
        .sort(function (a, b) { return Math.abs(1 - a.ratio) - Math.abs(1 - b.ratio); })
        .forEach(function (p) { if (choisis.length < procheN) ajouter(p); });
    stats.filter(function (p) { return !vus.has(p.id); })
        .sort(function (a, b) { return b.signers - a.signers; })
        .forEach(function (p) { if (choisis.length < maxi) ajouter(p); });
    return choisis;
}

function enteteHtml(titre, description, url, jsonld) {
    return '<!DOCTYPE html>\n<html lang="fr">\n<head>\n'
        + '    <meta charset="UTF-8">\n'
        + '    <meta name="viewport" content="width=device-width, initial-scale=1">\n'
        + '    <title>' + escapeHtml(titre) + '</title>\n'
        + '    <meta name="description" content="' + escapeAttr(description) + '">\n'
        + '    <link rel="canonical" href="' + url + '">\n'
        + '    <meta property="og:type" content="website">\n'
        + '    <meta property="og:title" content="' + escapeAttr(titre) + '">\n'
        + '    <meta property="og:description" content="' + escapeAttr(description) + '">\n'
        + '    <meta property="og:url" content="' + url + '">\n'
        + '    <meta property="og:image" content="' + DEFAULT_IMAGE + '">\n'
        + '    <meta property="og:site_name" content="Wikiaction">\n'
        + '    <meta property="og:locale" content="fr_FR">\n'
        + '    <meta name="twitter:card" content="summary_large_image">\n'
        + '    <meta name="twitter:title" content="' + escapeAttr(titre) + '">\n'
        + '    <meta name="twitter:description" content="' + escapeAttr(description) + '">\n'
        + '    <meta name="twitter:image" content="' + DEFAULT_IMAGE + '">\n'
        + (jsonld ? '    <script type="application/ld+json">\n    ' + JSON.stringify(jsonld, null, 2) + '\n    </script>\n' : '')
        + '    <style>' + STYLE_PAGE + '</style>\n</head>\n<body>\n';
}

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

## Agent access (MCP)
A read-only MCP server is provided in the repository under \`mcp/\` (no dependencies,
Node.js 18+). It exposes four tools: list projects, search actions, read one project,
read a project's progress. It never writes: an agent must not create the illusion of
human mobilization. Bot accounts (\`isBot\`) only count toward a threshold when the
action accepts agents AND the engagement carries a deliverable.
Reference: https://github.com/Figueroy/wikiaction-backend/tree/main/mcp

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

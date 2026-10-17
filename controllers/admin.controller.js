"use strict";

// Tableau de bord interne (acces protege par cle d'administration).
// Ne renvoie que des chiffres et la liste des vrais inscrits : aucune donnee
// personnelle de plus que ce qui est necessaire au pilotage.

const { sequelize } = require("../models");
const geoIp = require("../helpers/ipGeo");
const vitrine = require("../helpers/vitrine");

const DOMAINE_GENERE = "%@wikiaction.org";
const EQUIPE = ["andre.michelet@gmail.com", "andre.michelet@protonmail.com"];

async function un(requete, remplacements) {
    const rows = await sequelize.query(requete, {
        replacements: remplacements,
        type: sequelize.QueryTypes ? sequelize.QueryTypes.SELECT : "SELECT",
    });
    return rows[0];
}

async function plusieurs(requete, remplacements) {
    return sequelize.query(requete, {
        replacements: remplacements,
        type: sequelize.QueryTypes ? sequelize.QueryTypes.SELECT : "SELECT",
    });
}

function nombre(valeur) {
    return Number(valeur || 0);
}

// Vue d'ensemble : les chiffres de pilotage.
async function overview(req, res) {
    try {
        const comptesTotal = un('select count(*) as n from "Users"');
        const comptesGeneres = un(
            'select count(*) as n from "Users" where email like :domaine',
            { domaine: DOMAINE_GENERE }
        );
        const comptesReels = un(
            'select count(*) as n from "Users" where email not like :domaine',
            { domaine: DOMAINE_GENERE }
        );
        const projets = un(
            `select count(*) as total,
                    count(*) filter (where "isPublished" = true) as publies,
                    count(*) filter (where "isLaunched" = true) as lances,
                    count(*) filter (where "parentProjectId" is not null) as avec_parent
               from "Projects"`
        );
        const actions = un(
            `select count(*) as total,
                    count(*) filter (where "peopleNeeded" >= 100000 or "peopleNeeded" <= 1) as seuils_incoherents
               from "Actions"`
        );
        const engagements = un(
            `select count(*) as total,
                    count(*) filter (where "validatedAt" is not null) as valides,
                    count(*) filter (where realized = true) as realises
               from "UserActions"`
        );
        const marquage = un(
            `select count(*) filter (where "isBot") as bots,
                    count(*) filter (where "isBot" and email like :domaine) as bots_generes,
                    count(*) filter (where "isBot" and email not like :domaine) as bots_reels,
                    count(*) filter (where email not like :domaine and "credibilityScore" < 0.9) as reels_credibilite_basse
               from "Users"`,
            { domaine: DOMAINE_GENERE }
        );
        const connexions = un(
            `select count(*) as total,
                    count(*) filter (where at > now() - interval '7 days') as sept_jours,
                    count(distinct "userId") as membres,
                    count(distinct nullif(ip, '')) as ips_distinctes
               from "LoginEvents"`
        );
        const sansActivite = un(
            `select count(*) as n from "Users" u
              where u.email not like :domaine
                and (select count(*) from "Projects" p where p."userId" = u.id) = 0
                and (select count(*) from "UserActions" ua where ua."userId" = u.id) = 0`,
            { domaine: DOMAINE_GENERE }
        );
        const dernierReel = un(
            `select username, email, "createdAt"
               from "Users" where email not like :domaine
              order by "createdAt" desc limit 1`,
            { domaine: DOMAINE_GENERE }
        );

        const [comptesTot, comptesGen, comptesR, proj, act, eng, marq, conn, sansAct, dernier] = [
            await comptesTotal, await comptesGeneres, await comptesReels,
            await projets, await actions, await engagements, await marquage,
            await connexions, await sansActivite, await dernierReel,
        ];

        res.json({
            genere_le: new Date().toISOString(),
            comptes: {
                total: nombre(comptesTot.n),
                reels: nombre(comptesR.n),
                generes: nombre(comptesGen.n),
                equipe: EQUIPE.length,
                marques_bot: nombre(marq.bots),
                bots_dans_jeu_de_donnees: nombre(marq.bots_generes),
                bots_hors_jeu_de_donnees: nombre(marq.bots_reels),
                reels_sans_activite: nombre(sansAct.n),
                reels_credibilite_basse: nombre(marq.reels_credibilite_basse),
            },
            connexions: {
                total: nombre(conn.total),
                sept_derniers_jours: nombre(conn.sept_jours),
                membres_distincts: nombre(conn.membres),
                ips_distinctes: nombre(conn.ips_distinctes),
            },
            projets: {
                total: nombre(proj.total),
                publies: nombre(proj.publies),
                lances: nombre(proj.lances),
                avec_parent: nombre(proj.avec_parent),
            },
            actions: {
                total: nombre(act.total),
                seuils_incoherents: nombre(act.seuils_incoherents),
            },
            engagements: {
                total: nombre(eng.total),
                valides: nombre(eng.valides),
                realises: nombre(eng.realises),
            },
            dernier_inscrit_reel: dernier
                ? { nom: dernier.username, email: dernier.email, inscrit_le: dernier.createdAt }
                : null,
        });
    } catch (e) {
        console.error("[admin] overview:", e.message);
        res.status(500).json({ error: "Lecture impossible pour le moment." });
    }
}

// Liste des vrais inscrits (tout ce qui n'est pas le jeu de donnees genere).
async function realUsers(req, res) {
    try {
        const lignes = await plusieurs(
            `select u.id, u.username, u.email, u."createdAt", u."postalCode", u.language,
                    u."isBot", u."credibilityScore",
                    (select count(*) from "Projects" p where p."userId" = u.id) as projets,
                    (select count(*) from "UserActions" ua where ua."userId" = u.id) as engagements
               from "Users" u
              where u.email not like :domaine
              order by u."createdAt" desc`,
            { domaine: DOMAINE_GENERE }
        );
        // toutes les connexions des membres reels (il y en a peu) ; on regroupes ensuite
        const evenements = await plusieurs(
            `select e."userId", e.at, e.ip, e.agent, e.methode
               from "LoginEvents" e
              where e."userId" in (select id from "Users" where email not like :domaine)
              order by e.at desc
              limit 300`,
            { domaine: DOMAINE_GENERE }
        );
        const parMembre = {};
        evenements.forEach((e) => {
            const cle = String(e.userId);
            if (!parMembre[cle]) parMembre[cle] = [];
            if (parMembre[cle].length < 20) {
                parMembre[cle].push({
                    quand: e.at,
                    ip: e.ip || null,
                    navigateur: e.agent || null,
                    methode: e.methode || null,
                });
            }
        });

        res.json({
            total: lignes.length,
            utilisateurs: lignes.map((r) => {
                const liste = parMembre[String(r.id)] || [];
                return {
                    id: nombre(r.id),
                    nom: r.username,
                    email: r.email,
                    inscrit_le: r.createdAt,
                    code_postal: r.postalCode || null,
                    langue: r.language || null,
                    projets: nombre(r.projets),
                    engagements: nombre(r.engagements),
                    equipe: EQUIPE.includes(String(r.email || "").toLowerCase()),
                    marque_bot: !!r.isBot,
                    credibilite: r.credibilityScore === null || r.credibilityScore === undefined
                        ? null : Number(r.credibilityScore),
                    nb_connexions: liste.length,
                    derniere_connexion: liste.length ? liste[0].quand : null,
                    connexions: liste,
                };
            }),
        });
    } catch (e) {
        console.error("[admin] real-users:", e.message);
        res.status(500).json({ error: "Lecture impossible pour le moment." });
    }
}

// Adresses IP qui se sont connectees, avec leur localisation approximative.
async function ips(req, res) {
    try {
        const lignes = await plusieurs(
            `select e.ip,
                    count(*) as connexions,
                    min(e.at) as premier,
                    max(e.at) as dernier,
                    count(distinct e."userId") as membres,
                    (select string_agg(distinct u.username, ', ')
                       from "LoginEvents" e2 join "Users" u on u.id = e2."userId"
                      where e2.ip = e.ip) as noms
               from "LoginEvents" e
              where e.ip is not null and e.ip <> ''
              group by e.ip
              order by max(e.at) desc
              limit 200`
        );
        const geo = await geoIp.carte(sequelize, lignes.map((l) => l.ip), 15);
        res.json({
            total: lignes.length,
            adresses: lignes.map((l) => {
                const cle = geoIp.normaliser(l.ip);
                const g = geo[cle] || {};
                return {
                    ip: l.ip,
                    connexions: nombre(l.connexions),
                    premier: l.premier,
                    dernier: l.dernier,
                    membres: nombre(l.membres),
                    membres_noms: l.noms || null,
                    ville: g.ville || null,
                    region: g.region || null,
                    pays: g.pays || null,
                    local: !!g.local,
                    inconnue: !!g.inconnue,
                };
            }),
        });
    } catch (e) {
        console.error("[admin] ips:", e.message);
        res.status(500).json({ error: "Lecture impossible pour le moment." });
    }
}

// Comptes marques comme robots.
async function bots(req, res) {
    try {
        const demande = parseInt(req.query.limite, 10);
        const limite = Math.min(Number.isFinite(demande) && demande > 0 ? demande : 300, 500);
        const lignes = await plusieurs(
            `select u.id, u.username, u.email, u."credibilityScore", u."createdAt",
                    (select count(*) from "Projects" p where p."userId" = u.id) as projets,
                    (select count(*) from "UserActions" ua where ua."userId" = u.id) as engagements
               from "Users" u
              where u."isBot" = true
              order by u.id
              limit :limite`,
            { limite }
        );
        res.json({
            total: lignes.length,
            bots: lignes.map((r) => ({
                id: nombre(r.id),
                nom: r.username,
                email: r.email,
                credibilite: r.credibilityScore === null || r.credibilityScore === undefined
                    ? null : Number(r.credibilityScore),
                inscrit_le: r.createdAt,
                projets: nombre(r.projets),
                engagements: nombre(r.engagements),
                domaine_wikiaction: /@wikiaction\.org$/i.test(String(r.email || "")),
            })),
        });
    } catch (e) {
        console.error("[admin] bots:", e.message);
        res.status(500).json({ error: "Lecture impossible pour le moment." });
    }
}

/**
 * GET /admin/settings — etat de la vitrine publique.
 */
async function lireReglages(req, res) {
    try {
        res.json(await vitrine.etatVitrine());
    } catch (e) {
        console.error("[admin] settings:", e.message);
        res.status(500).json({ error: "Lecture impossible pour le moment." });
    }
}

/**
 * PATCH /admin/settings — bascule la vitrine publique.
 * Corps attendu : { vitrine_publique: true|false }
 */
async function basculerReglages(req, res) {
    const demande = req.body ? req.body.vitrine_publique : undefined;
    if (typeof demande !== "boolean") {
        return res.status(400).json({
            error: "Corps attendu : { vitrine_publique: true ou false }.",
        });
    }
    try {
        // L'auteur est la cle d'administration elle-meme : elle n'est jamais
        // journalisee, seule son origine (IP) l'est.
        await vitrine.ecrire(vitrine.CLE_VITRINE, demande ? "true" : "false", "cle-admin", req.ip);
        const etat = await vitrine.etatVitrine();
        console.log(
            `[admin] vitrine publique -> ${demande ? "ouverte" : "fermee"} (${req.ip || "ip inconnue"})`
        );
        res.json(etat);
    } catch (e) {
        console.error("[admin] bascule vitrine:", e.message);
        res.status(500).json({ error: "Bascule impossible pour le moment." });
    }
}

/**
 * GET /admin/settings-log — dernieres bascules (20 par defaut).
 */
async function journalReglages(req, res) {
    try {
        res.json({ bascules: await vitrine.journalVitrine(req.query.limite) });
    } catch (e) {
        console.error("[admin] journal:", e.message);
        res.status(500).json({ error: "Lecture impossible pour le moment." });
    }
}

module.exports = { overview, realUsers, ips, bots, lireReglages, basculerReglages, journalReglages };
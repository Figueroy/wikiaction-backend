"use strict";

// Tableau de bord interne (acces protege par cle d'administration).
// Ne renvoie que des chiffres et la liste des vrais inscrits : aucune donnee
// personnelle de plus que ce qui est necessaire au pilotage.

const { sequelize } = require("../models");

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
        const dernierReel = un(
            `select username, email, "createdAt"
               from "Users" where email not like :domaine
              order by "createdAt" desc limit 1`,
            { domaine: DOMAINE_GENERE }
        );

        const [comptesTot, comptesGen, comptesR, proj, act, eng, dernier] = [
            await comptesTotal, await comptesGeneres, await comptesReels,
            await projets, await actions, await engagements, await dernierReel,
        ];

        res.json({
            genere_le: new Date().toISOString(),
            comptes: {
                total: nombre(comptesTot.n),
                reels: nombre(comptesR.n),
                generes: nombre(comptesGen.n),
                equipe: EQUIPE.length,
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
                    (select count(*) from "Projects" p where p."userId" = u.id) as projets,
                    (select count(*) from "UserActions" ua where ua."userId" = u.id) as engagements
               from "Users" u
              where u.email not like :domaine
              order by u."createdAt" desc`,
            { domaine: DOMAINE_GENERE }
        );
        res.json({
            total: lignes.length,
            utilisateurs: lignes.map((r) => ({
                id: nombre(r.id),
                nom: r.username,
                email: r.email,
                inscrit_le: r.createdAt,
                code_postal: r.postalCode || null,
                langue: r.language || null,
                projets: nombre(r.projets),
                engagements: nombre(r.engagements),
                equipe: EQUIPE.includes(String(r.email || "").toLowerCase()),
            })),
        });
    } catch (e) {
        console.error("[admin] real-users:", e.message);
        res.status(500).json({ error: "Lecture impossible pour le moment." });
    }
}

module.exports = { overview, realUsers };
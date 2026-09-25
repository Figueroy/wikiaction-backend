"use strict";
/*
 * Reprendre un projet sans porteur : verification de la LOGIQUE de garde du
 * controleur, sans base et sans reseau (les modeles sont remplaces par des
 * espions). Le transfert reel en production n'est pas rejoue ici : il ne doit
 * pas dependre d'un compte de membre tiers.
 *
 *   node tests/reprise-projet.test.cjs
 *
 * Ce que le test garde :
 *   - un compte de semence ne peut pas reprendre un projet du catalogue ;
 *   - un projet non publie est refuse ;
 *   - un projet deja delegue ou deja repris est refuse (409) ;
 *   - un repreneur non verifie ou marque bot est refuse ;
 *   - le cas nominal transfere le projet (userId + email) et efface la delegation.
 */
const path = require("path");
const CHEMIN_MODELES = path.resolve(__dirname, "../models/index.js");
const CHEMIN_CONTROLEUR = path.resolve(__dirname, "../controllers/project.controller.js");

const SEMAINE = "andre.michelet@gmail.com";
const MEMBRE = "membre@exemple.org";

let echecs = 0, n = 0;
function verifie(cond, libelle, detail) {
    n++;
    if (cond) console.log("  OK   " + libelle);
    else { echecs++; console.log("  ECHEC " + libelle + (detail ? "  → " + detail : "")); }
}

/** Faux modeles : juste assez pour exercer claimProject. */
function charger({ projet, repreneur }) {
    const maj = [];
    const faux = {
        Project: {
            async findOne() { return projet ? { ...projet, update: async (v) => { maj.push(v); Object.assign(projet, v); return projet; } } : null; },
        },
        User: {
            async findAll({ where }) {
                const liste = where.email;
                const emails = Array.isArray(liste) ? liste : [liste];
                return emails.map((e) => ({ id: e === SEMAINE ? 1 : 3 })).filter((u) => emails.includes(SEMAINE) || true);
            },
            async findByPk() { return repreneur; },
        },
        sequelize: {},
    };
    // idsComptesSemence() attend [{id}] pour les adresses de semence uniquement.
    faux.User.findAll = async ({ where }) => {
        const emails = Array.isArray(where.email) ? where.email : [where.email];
        return emails.filter((e) => e === SEMAINE).map(() => ({ id: 1 }));
    };

    delete require.cache[require.resolve(CHEMIN_MODELES)];
    delete require.cache[require.resolve(CHEMIN_CONTROLEUR)];
    delete require.cache[require.resolve(path.resolve(__dirname, "../helpers/carrier.js"))];
    require.cache[require.resolve(CHEMIN_MODELES)] = {
        id: CHEMIN_MODELES, filename: CHEMIN_MODELES, loaded: true, exports: faux,
    };
    const controleur = require(CHEMIN_CONTROLEUR);
    return { controleur, maj };
}

/** Reponse Express minimale. */
function fausseReponse() {
    const r = { code: null, corps: null };
    r.status = (c) => { r.code = c; return r; };
    r.json = (b) => { r.corps = b; return r; };
    return r;
}

const PROJET_SEMENCE = { id: "p1", title: "Projet du catalogue", userId: 1, isPublished: true, delegatedTo: null };
const MEMBRE_VERIFIE = { id: 42, email: MEMBRE, isBot: false, emailVerified: true };

async function cas(libelle, { projet, repreneur, userId }, attendu) {
    const { controleur, maj } = charger({ projet: projet ? { ...projet } : null, repreneur });
    const res = fausseReponse();
    await controleur.claimProject({ params: { id: "p1" }, user: { id: userId, email: "x" } }, res);
    verifie(res.code === attendu, `${libelle} → ${attendu}`, `recu ${res.code} ${JSON.stringify(res.corps).slice(0, 90)}`);
    return { res, maj };
}

async function main() {
    console.log("\n1. Repreneur legitime");
    {
        const { res, maj } = await cas("membre verifie reprend un projet du catalogue",
            { projet: PROJET_SEMENCE, repreneur: MEMBRE_VERIFIE, userId: 42 }, 200);
        verifie(maj.length === 1, "le projet est mis a jour une fois", String(maj.length));
        verifie(maj[0] && maj[0].userId === 42 && maj[0].email === MEMBRE,
            "le transfert porte userId + email du repreneur", JSON.stringify(maj[0]));
        verifie(maj[0] && maj[0].delegatedTo === null && maj[0].delegatedAt === null,
            "la delegation est effacee");
        verifie(res.corps && res.corps.project && res.corps.project.seekingCarrier === false,
            "la reponse annonce la fin du statut");
    }

    console.log("\n2. Refus");
    await cas("compte de semence", { projet: PROJET_SEMENCE, repreneur: { ...MEMBRE_VERIFIE, id: 1 }, userId: 1 }, 403);
    await cas("projet non publie", { projet: { ...PROJET_SEMENCE, isPublished: false }, repreneur: MEMBRE_VERIFIE, userId: 42 }, 403);
    await cas("projet deja delegue", { projet: { ...PROJET_SEMENCE, delegatedTo: 7 }, repreneur: MEMBRE_VERIFIE, userId: 42 }, 409);
    await cas("projet deja repris (proprietaire = membre)", { projet: { ...PROJET_SEMENCE, userId: 9 }, repreneur: MEMBRE_VERIFIE, userId: 42 }, 409);
    await cas("adresse non confirmee", { projet: PROJET_SEMENCE, repreneur: { ...MEMBRE_VERIFIE, emailVerified: false }, userId: 42 }, 403);
    await cas("compte marque bot", { projet: PROJET_SEMENCE, repreneur: { ...MEMBRE_VERIFIE, isBot: true }, userId: 42 }, 403);
    await cas("projet inexistant", { projet: null, repreneur: MEMBRE_VERIFIE, userId: 42 }, 404);

    console.log("\n3. Aucun transfert ne part sur un refus");
    {
        const { maj } = await cas("projet non publie", { projet: { ...PROJET_SEMENCE, isPublished: false }, repreneur: MEMBRE_VERIFIE, userId: 42 }, 403);
        verifie(maj.length === 0, "aucune mise a jour du projet", String(maj.length));
    }

    console.log(`\n${n - echecs}/${n} verifications OK`);
    if (echecs) { console.log("ECHECS : " + echecs); process.exit(1); }
    console.log("TOUT VERT");
}

main().catch((e) => { console.error("Le test lui-meme a echoue :", e); process.exit(1); });

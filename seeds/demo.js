"use strict";
// ═══════════════════════════════════════════════════════════════════════════
// Jeu de DÉMONSTRATION pour une installation autonome.
//
// Pourquoi ce fichier existe : `gen_data.js` (à la racine) est un script
// d'atelier lié au compte personnel du fondateur et il EFFACE les projets
// (`destroy({ truncate: true })`). Il ne peut pas servir à quelqu'un qui vient
// d'installer Wikiaction : il ne produit rien de visible et il détruit.
//
// Ce que ce script crée :
//   - des comptes de démonstration, marqués `simule = true` avec des adresses en
//     @wikiaction.org — donc JAMAIS comptés dans les chiffres publics d'une
//     instance réelle (voir helpers/demoMode.js) ;
//   - des projets répartis sur toutes les portées géographiques, avec une ou deux
//     actions chacun ;
//   - des engagements à des taux variés, pour que le graphique de bulles montre
//     réellement son dégradé (de ~5 % à ~95 %).
//
// Le drapeau `simule` est ce qui rend ce jeu de données sûr : il est distinct du
// contenu réel, il est visible en mode démo (`AFFICHER_SIMULES=true` ou `?demo=1`),
// et il se supprime d'un coup.
//
//   node seeds/demo.js             # crée le jeu de démonstration
//   node seeds/demo.js --force     # supprime d'abord les données de démonstration
//
// Sécurité : refuse de tourner si NODE_ENV=production sans --force explicite.
// ═══════════════════════════════════════════════════════════════════════════
require("dotenv").config();
const crypto = require("crypto");
const bcrypt = require("bcrypt");
const models = require("../models");

const FORCE = process.argv.includes("--force");
const DOMAINE = "@wikiaction.org";
const MOT_DE_PASSE_DEMO = "demonstration";

const uuid = () => crypto.randomUUID();

// Portées réelles acceptées par le site (core.js : local, regional, national,
// international, mondiale) — les mélanger est le but : le filtre de portée de la
// page d'accueil doit avoir quelque chose à filtrer.
const PROJETS = [
    ["Réparer plutôt que jeter : un atelier de quartier", "local", "Montréal, Québec", ["Environnement", "Construction collaborative"], 4, 3],
    ["Cantine de quartier à prix libre", "local", "Lyon, France", ["Autonomie alimentaire", "Social"], 12, 8],
    ["Achat groupé de panneaux solaires", "regional", "Occitanie, France", ["Environnement", "Habitudes de consommation"], 40, 15],
    ["Coopérative de vélos cargo partagés", "local", "Genève, Suisse", ["Mobilité", "Bien commun"], 18, 11],
    ["Mutuelle de santé communautaire", "national", "Sénégal", ["Santé", "Solidarité"], 300, 120],
    ["Bibliothèque d'outils agricoles", "regional", "Abitibi, Québec", ["Autonomie alimentaire", "Éducation"], 25, 6],
    ["Traduction collective de logiciels libres", "mondiale", "Monde", ["Technologie", "Bien commun"], 60, 44],
    ["Production locale de médicaments essentiels", "national", "Inde", ["Souveraineté pharmaceutique", "Santé"], 500, 90],
    ["Réhabilitation d'une friche en jardin partagé", "local", "Bruxelles, Belgique", ["Environnement", "Social"], 30, 27],
    ["Réseau d'hospitalité pour personnes déplacées", "international", "Europe", ["Hospitalité", "Solidarité"], 150, 22],
    ["Atelier de couture et réparation textile", "local", "Bogotá, Colombie", ["Autonomie vestimentaire", "Éducation"], 15, 14],
    ["Sensibilisation dans les écoles : sobriété numérique", "regional", "Catalogne, Espagne", ["Sensibilisation", "Technologie"], 80, 5]
];

async function supprimerDemonstration() {
    const comptes = await models.User.findAll({ where: { simule: true }, attributes: ["id"] });
    const ids = comptes.map((c) => c.id);
    if (!ids.length) {
        console.log("Aucune donnée de démonstration à supprimer.");
        return;
    }
    const projets = await models.Project.findAll({ where: { userId: ids }, attributes: ["id"] });
    const idsProjets = projets.map((p) => p.id);
    const actions = idsProjets.length
        ? await models.Action.findAll({ where: { projectId: idsProjets }, attributes: ["id"] })
        : [];
    const idsActions = actions.map((a) => a.id);

    if (idsActions.length) await models.UserAction.destroy({ where: { actionId: idsActions } });
    if (idsProjets.length) await models.Action.destroy({ where: { projectId: idsProjets } });
    if (idsProjets.length) await models.Project.destroy({ where: { id: idsProjets } });
    await models.User.destroy({ where: { id: ids } });
    console.log(`Données de démonstration supprimées : ${ids.length} comptes, ${idsProjets.length} projets.`);
}

async function main() {
    if (process.env.NODE_ENV === "production" && !FORCE) {
        console.error(
            "NODE_ENV=production : ce jeu de démonstration crée des comptes simulés.\n" +
            "Relancez avec --force si c'est bien une instance de démonstration."
        );
        process.exit(1);
    }

    const deja = await models.User.count({ where: { simule: true } });
    if (deja && !FORCE) {
        console.error(
            `${deja} comptes de démonstration existent déjà. Relancez avec --force pour les remplacer.`
        );
        process.exit(1);
    }
    if (deja && FORCE) await supprimerDemonstration();

    const motDePasse = await bcrypt.hash(MOT_DE_PASSE_DEMO, 10);

    // Un compte par projet : les membres s'inscrivent avec ce compte de
    // démonstration pour voir la page d'un projet « porté » par quelqu'un.
    const porteurs = [];
    for (let i = 0; i < PROJETS.length; i++) {
        porteurs.push(
            await models.User.create({
                username: `porteur-demo-${i + 1}`,
                email: `porteur-demo-${i + 1}${DOMAINE}`,
                password: motDePasse,
                otpAttempts: 0,
                language: "fr",
                isBot: false,
                simule: true,
                emailVerified: true,
                tokenVersion: 0,
                credibilityScore: 0,
            })
        );
    }

    // Comptes « participants » : ils ne portent pas de projet, ils s'engagent.
    const participants = [];
    for (let i = 0; i < 40; i++) {
        participants.push(
            await models.User.create({
                username: `participant-demo-${i + 1}`,
                email: `participant-demo-${i + 1}${DOMAINE}`,
                password: motDePasse,
                otpAttempts: 0,
                language: "fr",
                isBot: false,
                simule: true,
                emailVerified: true,
                tokenVersion: 0,
                credibilityScore: 0,
            })
        );
    }

    let nbActions = 0;
    let nbEngagements = 0;

    for (let i = 0; i < PROJETS.length; i++) {
        const [titre, portee, lieu, labels, personnes, tauxVise] = PROJETS[i];
        const projet = await models.Project.create({
            id: uuid(),
            title: titre,
            email: porteurs[i].email,
            description:
                `Projet de démonstration. ${titre} : décrit ici pour que le catalogue ` +
                `ait un contenu réaliste à montrer, sans prétendre à une action réelle.`,
            solution:
                "Organisation collective : chacun s'engage à hauteur de ce qu'il peut, " +
                "et le projet ne démarre que si le seuil est atteint.",
            mobilization:
                `Il faut ${personnes} personnes pour démarrer. Sans le seuil, personne ne se ` +
                "déplace et personne n'a rien perdu.",
            userId: porteurs[i].id,
            scope: portee,
            labels: labels,
            location: lieu,
            isLaunched: false,
            isPublished: true,
            thresholdAggregation: "somme",
        });

        // Une ou deux actions par projet : la seconde sert à montrer les seuils
        // multiples et les actions complémentaires.
        const nbActionsProjet = i % 3 === 0 ? 2 : 1;
        for (let j = 0; j < nbActionsProjet; j++) {
            const seuil = j === 0 ? personnes : Math.max(2, Math.round(personnes / 3));
            const action = await models.Action.create({
                id: uuid(),
                projectId: projet.id,
                title: j === 0 ? "Participer à l'action principale" : "Aider à l'organisation",
                contains: j === 0
                    ? "Participer concrètement, une fois le seuil atteint."
                    : "Préparer, annoncer, tenir les comptes.",
                peopleNeeded: seuil,
                peopleThreshold: String(seuil),
                actionType: i % 2 === 0 ? "ponctuelle" : "continue",
                actB4Threshold: "non",
                actionDependance: "non",
                actionLocation: "online",
                tags: [],
                isPaid: false,
            });
            nbActions++;

            // Engagements : on vise un pourcentage, réparti sur les participants.
            const cible = j === 0 ? tauxVise : Math.round(tauxVise / 2);
            const nb = Math.max(0, Math.min(participants.length, Math.round((cible / 100) * seuil)));
            for (let k = 0; k < nb; k++) {
                const qui = participants[(i + k) % participants.length];
                await models.UserAction.create({
                    userId: qui.id,
                    actionId: action.id,
                    realized: false,
                    isPrivate: false,
                    quantity: 1,
                });
                nbEngagements++;
            }
        }
    }

    console.log(
        `Jeu de démonstration créé : ${porteurs.length + participants.length} comptes simulés, ` +
        `${PROJETS.length} projets, ${nbActions} actions, ${nbEngagements} engagements.`
    );
    console.log(
        "Mot de passe des comptes de démonstration : " + MOT_DE_PASSE_DEMO +
        " (adresses en " + DOMAINE + ")."
    );
    console.log(
        "Pour les voir dans les compteurs publics : AFFICHER_SIMULES=true, ou ?demo=1 avec la clé d'administration."
    );
    process.exit(0);
}

main().catch((e) => {
    console.error("Échec du jeu de démonstration :", e.message);
    process.exit(1);
});

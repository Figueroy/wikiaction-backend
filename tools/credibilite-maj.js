"use strict";
/*
 * Recalcul de la credibilite des comptes.
 *
 *   node tools/credibilite-maj.js                 # SIMULATION (defaut, n'ecrit rien)
 *   node tools/credibilite-maj.js --appliquer     # ecrit en base
 *   node tools/credibilite-maj.js --verifier 42   # detaille un compte
 *
 * Regle (arrêtée avec André, 2026-12-28) : credibilite = part des engagements HONORES
 * (valides) sur les six derniers mois, lissage (h+1)/(t+1), 1 si aucune donnee.
 *
 * ⛔ Le mode simulation est le defaut, volontairement : ce script remplace des valeurs
 *    existantes (0,19 a 1,00, d'origine inconnue). On regarde la distribution AVANT
 *    d'ecrire, et on note le resultat dans le journal de transmission.
 *
 * ⛔ Ne PAS lancer --appliquer sur la production tant que SEUIL_PONDERE est eteint :
 *    c'est sans danger pour les seuils (ils ne lisent pas encore le score), mais cela
 *    change ce que voient les interfaces qui affichent la credibilite.
 */
const { recalculerTous, scoreDe, engagementsRecents, credibilite } = require("../helpers/credibilite");

const args = process.argv.slice(2);
const appliquer = args.includes("--appliquer");
const iVerif = args.indexOf("--verifier");

async function detail(userId) {
    const engagements = await engagementsRecents(userId);
    const honores = engagements.filter((e) => e.validatedAt).length;
    const score = credibilite(engagements);
    console.log("Compte " + userId);
    console.log("  engagements dans la fenetre de 6 mois : " + engagements.length + " (honores : " + honores + ")");
    console.log("  score calcule : " + score.toFixed(3));
    return score;
}

(async () => {
    try {
        if (iVerif >= 0 && args[iVerif + 1]) {
            await detail(args[iVerif + 1]);
            process.exit(0);
        }

        console.log(appliquer
            ? "MODE APPLIQUER : les scores seront ecrits en base."
            : "MODE SIMULATION (aucune ecriture). Ajouter --appliquer pour ecrire.");

        const r = await recalculerTous({ appliquer });
        console.log("\nComptes examines : " + r.total);
        console.log("Distribution des scores calcules :");
        Object.keys(r.distribution).sort((a, b) => Number(a) - Number(b)).forEach((k) => {
            const parts = String(Math.round(100 * r.distribution[k] / Math.max(r.total, 1))).padStart(3);
            console.log("  " + Number(k).toFixed(1) + "  " + String(r.distribution[k]).padStart(5) + " comptes  (" + parts + " %)");
        });
        console.log("\nComptes dont le score change de plus de 0,05 : " + r.changements.length);
        r.changements.slice(0, 10).forEach((c) => {
            console.log("  " + String(c.username || c.id).slice(0, 28).padEnd(30)
                + " avant " + (c.avant === null ? "aucun" : c.avant.toFixed(2))
                + " → apres " + c.apres.toFixed(2));
        });
        if (!appliquer && r.changements.length) {
            console.log("\nRien n'a ete ecrit. Comparer ces chiffres a ce que dit l'interface,");
            console.log("puis relancer avec --appliquer si la distribution est credible.");
        }
        process.exit(0);
    } catch (e) {
        console.error("Echec du recalcul : " + e.message);
        process.exit(1);
    }
})();

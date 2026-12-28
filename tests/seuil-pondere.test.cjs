"use strict";
/*
 * Ponderation du seuil par la credibilite (drapeau SEUIL_PONDERE).
 *
 *   node tests/seuil-pondere.test.cjs
 *
 * Ce que le test garde :
 *   - eteint (defaut) : le seuil compte les engagements comme avant, y compris avec
 *     des coefficients de credibilite presents (aucun effet de bord) ;
 *   - allume : le poids = quantite (si unite) x coefficient ;
 *   - un coefficient absent vaut 1 (neutre), jamais 0 ;
 *   - la decision de « seuil atteint » suit la valeur ponderee ;
 *   - les exclusions (compte simule, courriel non verifie) s'appliquent AVANT
 *     la ponderation : un engagement qui ne compte pas ne pese rien.
 */
const { computeActionsProgress } = require("../utils/projectThreshold");

let echecs = 0, n = 0;
function verifie(cond, libelle, detail) {
    n++;
    if (cond) console.log("  OK   " + libelle);
    else { echecs++; console.log("  ECHEC " + libelle + (detail ? "  → " + detail : "")); }
}
const proche = (a, b, eps) => Math.abs(a - b) < (eps === undefined ? 1e-9 : eps);

const REEL = (score) => ({ emailVerified: true, simule: false, credibilityScore: score });
const engage = (user, quantity) => ({ userId: 1, actionId: "a1", quantity: quantity || 1, User: user });
const action = (userActions, extra) => Object.assign({
    id: "a1", title: "Planter", peopleNeeded: 10, engagementUnit: null,
    actB4Threshold: "1", UserActions: userActions,
}, extra || {});

const progression = (a, options) => computeActionsProgress([a], options).actions[0];

console.log("\n1. Eteint par defaut : la credibilite ne change rien");
{
    const a = action([engage(REEL(0.5)), engage(REEL(0.5)), engage(REEL(1))]);
    const r = progression(a, { pondere: false });
    verifie(proche(r.engaged, 3), "3 engagements valent 3, quel que soit le coefficient");
    verifie(r.met === false, "seuil 10 non atteint");
    const sansCoefficient = progression(action([engage(undefined), engage(undefined), engage(undefined)]), { pondere: false });
    verifie(proche(sansCoefficient.engaged, 3), "comportement identique sans coefficient");
}

console.log("\n2. Allume : le poids suit le coefficient");
{
    const a = action([engage(REEL(0.5)), engage(REEL(0.5)), engage(REEL(1))]);
    const r = progression(a, { pondere: true });
    verifie(proche(r.engaged, 2), "0,5 + 0,5 + 1 = 2");
    verifie(r.met === false, "seuil 10 non atteint (2 < 10)");
}

console.log("\n3. Unite d'engagement : quantite x coefficient");
{
    const a = action([engage(REEL(0.5), 10), engage(REEL(1), 4)], { engagementUnit: "douzaine", peopleNeeded: 9 });
    verifie(proche(progression(a, { pondere: false }).engaged, 14), "eteint : 10 + 4 = 14 (unites)");
    const r = progression(a, { pondere: true });
    verifie(proche(r.engaged, 9), "allume : 10x0,5 + 4x1 = 9");
    verifie(r.met === true, "seuil 9 atteint de justesse (9 >= 9)");
}

console.log("\n4. Coefficient absent ou invalide : neutre, jamais 0");
{
    const r = progression(action([engage({ emailVerified: true, simule: false }), engage({ emailVerified: true, simule: false, credibilityScore: null }), engage({ emailVerified: true, simule: false, credibilityScore: "invalide" })]), { pondere: true });
    verifie(proche(r.engaged, 3), "3 engagements sans coefficient exploitable valent 3");
}

console.log("\n5. Les exclusions s'appliquent avant la ponderation");
{
    const simule = { emailVerified: true, simule: true, credibilityScore: 0.5 };
    const nonVerifie = { emailVerified: false, simule: false, credibilityScore: 1 };
    const r = progression(action([engage(REEL(1)), engage(simule), engage(nonVerifie)]), { pondere: true });
    verifie(proche(r.engaged, 1), "un compte simule et un compte non verifie pesent 0, meme s'ils ont un coefficient");
}

console.log("\n6. La decision de lancement suit la valeur ponderee");
{
    const a = action([engage(REEL(1)), engage(REEL(1)), engage(REEL(0.5))], { peopleNeeded: 3 });
    verifie(progression(a, { pondere: false }).met === true, "eteint : 3 engagements atteignent le seuil 3");
    verifie(progression(a, { pondere: true }).met === false, "allume : 2,5 n'atteint pas le seuil 3");
}

console.log("\n" + (echecs ? echecs + " echec(s) sur " + n : "tous les " + n + " controles passent"));
process.exit(echecs ? 1 : 0);

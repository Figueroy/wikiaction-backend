"use strict";
/*
 * Compteurs publics : seuls les engagements REELS comptent.
 *
 *   node tests/compteurs-simules.test.cjs
 *
 * Ce que le test garde :
 *   - un engagement d'un compte simule NE compte PAS par defaut ;
 *   - il compte en mode demo (preproduction / page de pilotage) ;
 *   - il reste EN BASE (on ne supprime rien : on ne compte pas) ;
 *   - un engagement non verifie ne compte jamais ;
 *   - un engagement dont on ne connait pas le compte compte par defaut
 *     (un `include` incomplet ne doit pas faire s'effondrer les seuils).
 */
const { computeActionsProgress, aggregateRows } = require("../utils/projectThreshold");

let echecs = 0, n = 0;
function verifie(cond, libelle, detail) {
    n++;
    if (cond) console.log("  OK   " + libelle);
    else { echecs++; console.log("  ECHEC " + libelle + (detail ? "  → " + detail : "")); }
}

const action = (userActions, extra = {}) => ({
    id: "a1", title: "Planter", peopleNeeded: 10, engagementUnit: null,
    actB4Threshold: null, UserActions: userActions, ...extra,
});
const engage = (user) => ({ userId: 1, actionId: "a1", quantity: 1, User: user });

const REEL = { emailVerified: true, simule: false };
const SIMULE = { emailVerified: true, simule: true };
const NON_VERIFIE = { emailVerified: false, simule: false };
const INCONNU = undefined;

console.log("\n1. Sans mode demo : seuls les comptes reels comptent");
{
    const rows = computeActionsProgress([action([
        engage(REEL), engage(REEL), engage(SIMULE), engage(SIMULE), engage(SIMULE),
    ])]).actions;
    verifie(rows[0].engaged === 2, "5 engagements dont 3 simules → 2 comptes", "engaged=" + rows[0].engaged);
    verifie(rows[0].met === false, "seuil de 10 non atteint", "met=" + rows[0].met);
}

console.log("\n2. En mode demo : les comptes simules sont reaffiches");
{
    const rows = computeActionsProgress([action([
        engage(REEL), engage(REEL), engage(SIMULE), engage(SIMULE), engage(SIMULE),
    ])], { demo: true }).actions;
    verifie(rows[0].engaged === 5, "5 engagements comptes en demo", "engaged=" + rows[0].engaged);
}

console.log("\n3. Le mode demo ne ressuscite pas les adresses non verifiees");
{
    const rows = computeActionsProgress([action([
        engage(NON_VERIFIE), engage(SIMULE),
    ])], { demo: true }).actions;
    verifie(rows[0].engaged === 1, "seul le compte simule verifie compte", "engaged=" + rows[0].engaged);
    const sansDemo = computeActionsProgress([action([engage(NON_VERIFIE), engage(SIMULE)])]).actions;
    verifie(sansDemo[0].engaged === 0, "sans demo : aucun des deux", "engaged=" + sansDemo[0].engaged);
}

console.log("\n4. Include incomplet : on compte (le pire cas acceptable)");
{
    const rows = computeActionsProgress([action([engage(INCONNU), engage(REEL)])]).actions;
    verifie(rows[0].engaged === 2, "un engagement sans compte connu est compte", "engaged=" + rows[0].engaged);
}

console.log("\n5. Agregation d'un projet : le pourcentage suit la meme regle");
{
    const actions = [
        action([engage(REEL), engage(REEL), engage(SIMULE), engage(SIMULE), engage(SIMULE), engage(SIMULE), engage(SIMULE), engage(SIMULE), engage(SIMULE), engage(SIMULE), engage(SIMULE), engage(SIMULE)]),
    ];
    const sansDemo = aggregateRows(computeActionsProgress(actions).actions, "somme");
    const avecDemo = aggregateRows(computeActionsProgress(actions, { demo: true }).actions, "somme");
    verifie(Math.round(sansDemo.progress * 100) === 20, "public : 2/10 = 20 %", Math.round(sansDemo.progress * 100) + " %");
    verifie(Math.round(avecDemo.progress * 100) === 100, "demo : 12/10 plafonne a 100 %", Math.round(avecDemo.progress * 100) + " %");
}

console.log(`\n${n - echecs}/${n} verifications OK`);
if (echecs) { console.log("ECHECS : " + echecs); process.exit(1); }
console.log("TOUT VERT");

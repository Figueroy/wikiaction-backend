"use strict";
/*
 * Vocabulaire des AGENTS : qui peut faire une action, et quand un engagement
 * d'agent compte.
 *
 *   node tests/agents.test.cjs
 *
 * Ce que le test garde :
 *   - un agent ne compte JAMAIS sur une action « humains seulement » ;
 *   - sur une action qui l'accepte, il compte SEULEMENT avec un livrable ;
 *   - une action « agents seulement » ne compte pas d'engagement humain ;
 *   - le defaut propose a la creation est « humains seulement » pour les boycotts,
 *     signatures, votes, presences physiques et precommandes.
 */
const { computeActionsProgress } = require("../utils/projectThreshold");
const { politiqueParDefaut, politiqueValide, agentAutorise, compteSelonPolitique } = require("../helpers/agents");

let echecs = 0, n = 0;
function verifie(cond, libelle, detail) {
    n++;
    if (cond) console.log("  OK   " + libelle);
    else { echecs++; console.log("  ECHEC " + libelle + (detail ? "  → " + detail : "")); }
}

const HUMAIN = { emailVerified: true, simule: false, isBot: false };
const AGENT = { emailVerified: true, simule: false, isBot: true };

const action = (agentPolicy, userActions) => ({
    id: "a1", title: "T", peopleNeeded: 10, engagementUnit: null,
    actB4Threshold: null, agentPolicy, UserActions: userActions,
});
const engage = (user, livrable) => ({ userId: 9, actionId: "a1", quantity: 1, livrable: livrable || null, User: user });
const compte = (agentPolicy, uas, options) =>
    computeActionsProgress([action(agentPolicy, uas)], options).actions[0].engaged;

console.log("\n1. « humains seulement » (defaut du catalogue)");
{
    verifie(compte("humains_seulement", [engage(HUMAIN)]) === 1, "un humain compte");
    verifie(compte("humains_seulement", [engage(AGENT, "https://preuve.example")]) === 0,
        "un agent ne compte PAS, meme avec un livrable");
}

console.log("\n2. « agents acceptes » : il faut un livrable");
{
    verifie(compte("agents_acceptes", [engage(AGENT, "https://preuve.example")]) === 1,
        "agent + livrable : compte");
    verifie(compte("agents_acceptes", [engage(AGENT)]) === 0, "agent sans livrable : ne compte pas");
    verifie(compte("agents_acceptes", [engage(AGENT, "   ")]) === 0, "livrable vide (espaces) : ne compte pas");
    verifie(compte("agents_acceptes", [engage(HUMAIN), engage(AGENT, "preuve")]) === 2,
        "humain + agent avec livrable : les deux comptent");
}

console.log("\n3. « agents seulement »");
{
    verifie(compte("agents_seulement", [engage(AGENT, "preuve")]) === 1, "agent + livrable : compte");
    verifie(compte("agents_seulement", [engage(HUMAIN)]) === 0, "un humain ne compte pas");
}

console.log("\n4. Les comptes simules restent exclus, agents compris");
{
    const agentSimule = { emailVerified: true, simule: true, isBot: true };
    verifie(compte("agents_acceptes", [{ ...engage(agentSimule, "preuve"), User: agentSimule }]) === 0,
        "agent simule : ne compte pas hors mode demo");
    verifie(compte("agents_acceptes", [{ ...engage(agentSimule, "preuve"), User: agentSimule }], { demo: true }) === 1,
        "agent simule en mode demo : compte");
}

console.log("\n5. Valeurs acceptees et defaut propose a la creation");
{
    verifie(politiqueValide("agents_acceptes") === "agents_acceptes", "valeur connue conservee");
    verifie(politiqueValide("n_importe_quoi") === "humains_seulement", "valeur inconnue → humains seulement");
    verifie(politiqueValide(undefined) === "humains_seulement", "valeur absente → humains seulement");

    const humains = [
        { title: "Boycotter Coca-Cola" },
        { title: "Signer la pétition pour les océans" },
        { title: "Voter sur le budget participatif" },
        { title: "Participer au vote du conseil" },
        { title: "Précommander 20 chemises locales" },
        { title: "Tenir un kiosque", actionLocation: "physical" },
        { title: "Assister à la réunion", actionLocation: "physical" },
    ];
    for (const a of humains) {
        verifie(politiqueParDefaut(a) === "humains_seulement",
            "defaut humains : " + (a.title || a.actionLocation), politiqueParDefaut(a));
    }
    const ouverts = [
        { title: "Traduire 200 pages de documentation", actionLocation: "online" },
        { title: "Analyser les données de qualité de l'air", actionLocation: "online" },
        { title: "Documenter les conditions de travail" },
    ];
    for (const a of ouverts) {
        verifie(politiqueParDefaut(a) === "agents_acceptes",
            "defaut agents acceptes : " + a.title, politiqueParDefaut(a));
    }
    verifie(agentAutorise({ agentPolicy: "agents_acceptes" }) && !agentAutorise({ agentPolicy: "humains_seulement" }),
        "agentAutorise distingue les politiques");

    // ── Nombre retenu pour une action (regle partagee bubbleData/listData) ──
    // ⛔ Regression a ne jamais refaire : cette regle etait definie dans
    // getBubbleData et appelee depuis getListData → « compteSelonPolitique is not
    // defined », API 500, sitemap vide.
    const c = { humains: 3, qtyHumains: 12, agentsAvec: 2, qtyAgentsAvec: 8, agentsSans: 5 };
    verifie(compteSelonPolitique(c, { agentPolicy: "humains_seulement" }) === 3,
        "humains seulement : 3 personnes (les agents ne comptent pas)");
    verifie(compteSelonPolitique(c, { agentPolicy: "humains_seulement", engagementUnit: "h" }) === 12,
        "humains seulement + unite : 12 heures");
    verifie(compteSelonPolitique(c, { agentPolicy: "agents_acceptes" }) === 5,
        "agents acceptes : 3 personnes + 2 agents avec livrable");
    verifie(compteSelonPolitique(c, { agentPolicy: "agents_acceptes", engagementUnit: "h" }) === 20,
        "agents acceptes + unite : 12 + 8");
    verifie(compteSelonPolitique(c, { agentPolicy: "agents_seulement" }) === 2,
        "agents seulement : 2 agents (les personnes ne comptent pas)");
    verifie(compteSelonPolitique(c, { agentPolicy: "agents_seulement", engagementUnit: "h" }) === 8,
        "agents seulement + unite : 8 heures");
    verifie(compteSelonPolitique(c, {}) === 3 && compteSelonPolitique(c, null) === 3,
        "politique absente ou action nulle : les personnes (defaut sur)");
}

console.log(`\n${n - echecs}/${n} verifications OK`);
if (echecs) { console.log("ECHECS : " + echecs); process.exit(1); }
console.log("TOUT VERT");

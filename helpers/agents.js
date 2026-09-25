"use strict";
// ─────────────────────────────────────────────────────────────────────────────
// QUI PEUT FAIRE UNE ACTION ?
//
// Chaque action porte une politique `agentPolicy` :
//   humains_seulement  seules les personnes comptent (defaut du catalogue)
//   agents_acceptes    les personnes ET les agents comptent
//   agents_seulement   seuls les agents comptent
//
// ⛔ Un AGENT (compte marque `isBot`) ne compte que si DEUX conditions sont
// reunies :
//   1. l'action l'accepte (agents_acceptes ou agents_seulement) ;
//   2. l'engagement porte un LIVRABLE (la preuve que l'action a vraiment ete
//      faite : lien, reference, texte). Sans livrable, l'engagement d'un agent
//      est enregistre mais ne compte pas.
//
// Les engagements passes des comptes generes et des bots existants restent
// marques simules (Users.simule) : ils ne comptent pas non plus.
// ─────────────────────────────────────────────────────────────────────────────

const POLITIQUES = ["humains_seulement", "agents_acceptes", "agents_seulement"];

// Categories ou un agent n'a rien a faire : boycotts, signatures, votes,
// presences physiques, precommandes. Sert de DEFAUT dans le wizard — la personne
// qui cree l'action peut toujours changer la reponse.
const MOTIFS_HUMAINS = [
    /boycott/i, /p[eé]tition/i, /signature/i, /signer\b/i, /pl[eé]biscite/i,
    /\bvote\b/i, /voter\b/i, /scrutin/i, /r[eé]f[eé]rendum/i, /[eé]lection/i,
    /pr[eé]commande/i, /pr[eé]vente/i, /r[eé]servation/i, /manifestation/i,
    /rassemblement/i, /pr[eé]sence/i, /sur place/i,
];

/** Politique effectivement stockee (toute valeur inconnue retombe sur le defaut). */
function politiqueValide(valeur) {
    return POLITIQUES.includes(valeur) ? valeur : "humains_seulement";
}

/** Politique proposee par defaut a la creation d'une action. */
function politiqueParDefaut(action) {
    const a = action || {};
    if (String(a.actionLocation || "").toLowerCase() === "physical") return "humains_seulement";
    const texte = [a.title, a.contains, a.payDescription].filter(Boolean).join(" ");
    if (MOTIFS_HUMAINS.some((m) => m.test(texte))) return "humains_seulement";
    return "agents_acceptes";
}

function agentAutorise(action) {
    const p = action && action.agentPolicy;
    return p === "agents_acceptes" || p === "agents_seulement";
}

function humainAutorise(action) {
    return (action && action.agentPolicy) !== "agents_seulement";
}

function livrableFourni(ua) {
    return Boolean(ua && ua.livrable && String(ua.livrable).trim());
}

/**
 * Nombre RETENU pour une action, selon sa politique et les compteurs deja
 * separes par type (voir les agregations SQL de bubbleData et listData).
 * ⛔ Cette fonction vivait dans `getBubbleData` mais etait appelee depuis
 * `getListData` : hors de portee, elle levait `compteSelonPolitique is not
 * defined` et l'API repondait 500 — ce qui vidait aussi le sitemap (le
 * generateur lit /project/listData et retombait sur « 0 projet »).
 * Une seule definition, ici, partagee et testable.
 *
 * @param {{humains:number, qtyHumains:number, agentsAvec:number, qtyAgentsAvec:number}} c
 * @param {{agentPolicy?:string, engagementUnit?:string|null}} action
 */
function compteSelonPolitique(c, action) {
    const unite = Boolean(action && action.engagementUnit);
    const politique = (action && action.agentPolicy) || "humains_seulement";
    if (politique === "agents_seulement") return unite ? c.qtyAgentsAvec : c.agentsAvec;
    if (politique === "agents_acceptes") {
        return unite ? c.qtyHumains + c.qtyAgentsAvec : c.humains + c.agentsAvec;
    }
    return unite ? c.qtyHumains : c.humains;
}

module.exports = {
    POLITIQUES,
    MOTIFS_HUMAINS,
    politiqueValide,
    politiqueParDefaut,
    agentAutorise,
    humainAutorise,
    livrableFourni,
    compteSelonPolitique,
};

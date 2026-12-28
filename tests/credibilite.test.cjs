"use strict";
/*
 * Credibilite = part des engagements HONORES sur six mois.
 *
 *   node tests/credibilite.test.cjs
 *
 * Ce que le test garde :
 *   - un engagement valide compte comme honore, un engagement seulement « realized »
 *     ne suffit pas (auto-declaration) ;
 *   - un compte sans engagement dans la fenetre vaut 1 (neutre, jamais puni) ;
 *   - le lissage evite les extremes sur un echantillon d'un ;
 *   - un engagement hors fenetre est ignore ;
 *   - le score ne depasse jamais 1 ;
 *   - une date manquante compte (repli defensif).
 */
const { credibilite, honore, dansFenetre, MOIS_FENETRE } = require("../helpers/credibilite");

let echecs = 0, n = 0;
function verifie(cond, libelle, detail) {
    n++;
    if (cond) console.log("  OK   " + libelle);
    else { echecs++; console.log("  ECHEC " + libelle + (detail ? "  → " + detail : "")); }
}
const proche = (a, b) => Math.abs(a - b) < 1e-9;
const MAINTENANT = new Date("2026-12-28T12:00:00Z");
const recent = (jours) => new Date(MAINTENANT.getTime() - jours * 86400000);

const valide = (jours) => ({ createdAt: recent(jours), validatedAt: recent(jours - 1), realized: true });
const declare = (jours) => ({ createdAt: recent(jours), validatedAt: null, realized: true });
const enAttente = (jours) => ({ createdAt: recent(jours), validatedAt: null, realized: false });

console.log("\n1. Definition de « honore »");
verifie(honore(valide(10)) === true, "un engagement valide est honore");
verifie(honore(declare(10)) === false, "« realized » seul n'est PAS honore (auto-declaration)");
verifie(honore(enAttente(10)) === false, "un engagement sans suite n'est pas honore");
verifie(honore(null) === false, "une valeur absente n'est pas honoree");

console.log("\n2. Fenetre glissante");
verifie(dansFenetre({ createdAt: recent(30) }, MAINTENANT, MOIS_FENETRE) === true, "30 jours : dans la fenetre");
verifie(dansFenetre({ createdAt: recent(200) }, MAINTENANT, MOIS_FENETRE) === false, "200 jours : hors fenetre");
verifie(dansFenetre({ createdAt: recent(400) }, MAINTENANT, MOIS_FENETRE) === false, "400 jours : hors fenetre");
verifie(dansFenetre({}, MAINTENANT, MOIS_FENETRE) === true, "date inconnue : comptee (repli defensif)");

console.log("\n3. Aucun engagement dans la fenetre : neutre");
verifie(proche(credibilite([], { maintenant: MAINTENANT }), 1), "aucune donnee vaut 1 (nouveau venu non puni)");
verifie(proche(credibilite(null, { maintenant: MAINTENANT }), 1), "valeur absente vaut 1");
verifie(proche(credibilite([valide(400), valide(500)], { maintenant: MAINTENANT }), 1),
    "un compte inactif depuis un an revient a 1 (pas de punition d'inactivite)");

console.log("\n4. Lissage des petits echantillons");
verifie(proche(credibilite([valide(10)], { maintenant: MAINTENANT }), 1), "1 honore sur 1 → 1");
verifie(proche(credibilite([enAttente(10)], { maintenant: MAINTENANT }), 0.5), "0 honore sur 1 → 0,5 (et non 0)");
verifie(proche(credibilite([valide(10), valide(20)], { maintenant: MAINTENANT }), 1), "2 sur 2 → 1");
verifie(proche(credibilite([enAttente(10), enAttente(20)], { maintenant: MAINTENANT }), 1 / 3),
    "0 sur 2 → 1/3");

console.log("\n5. Part reelle sur un volume");
const melange = [valide(5), valide(15), valide(25), enAttente(35), enAttente(45)];
verifie(proche(credibilite(melange, { maintenant: MAINTENANT }), 4 / 6), "3 honores sur 5 → 4/6 (lissage)");
verifie(proche(credibilite([valide(1), valide(2), enAttente(3), enAttente(4), enAttente(5), enAttente(6), enAttente(7), enAttente(8), enAttente(9)], { maintenant: MAINTENANT }), 3 / 10),
    "2 honores sur 9 → 3/10 : le score baisse avec le volume, il ne s'accumule pas");

console.log("\n6. Bornes");
verifie(credibilite([valide(1), valide(2), valide(3)], { maintenant: MAINTENANT }) <= 1, "jamais plus de 1");
verifie(credibilite([enAttente(1), enAttente(2)], { maintenant: MAINTENANT }) >= 0, "jamais moins de 0");
verifie(proche(credibilite([valide(10), enAttente(200)], { maintenant: MAINTENANT }), 1),
    "un engagement hors fenetre ne fait pas baisser le score");

console.log("\n" + (echecs ? echecs + " echec(s) sur " + n : "tous les " + n + " controles passent"));
process.exit(echecs ? 1 : 0);

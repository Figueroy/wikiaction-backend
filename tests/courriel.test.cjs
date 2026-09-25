"use strict";
/*
 * Verification de l'interface d'envoi unique — SANS reseau, SANS base, SANS
 * courriel reel. On remplace le fournisseur par un espion et on verifie ce que
 * le code lui remet.
 *
 *   node tests/courriel.test.js
 *
 * Ce que le test garde :
 *   1. tout passe par helpers/emailTransport.js (aucun SDK ailleurs) ;
 *   2. chaque courriel part dans le BON flux (transactional ou bulk) ;
 *   3. le flux decide bien de l'adresse d'envoi (donc du sous-domaine/DKIM) ;
 *   4. les 5 langues changent reellement le texte (classe de bug « tout tombe
 *      en francais ») ;
 *   5. le courriel de palier porte le VRAI identifiant de projet dans son lien
 *      (regression : il envoyait vers /projets/95) ;
 *   6. un echec du fournisseur remonte quand strict=true (la file peut reessayer)
 *      et ne casse pas la requete utilisateur quand strict est absent ;
 *   7. aucun modele n'est hebergé chez le fournisseur : le HTML est toujours
 *      fourni par nous.
 */

const path = require("path");
const CHEMIN_EMAIL = path.resolve(__dirname, "../helpers/emailService.js");
const CHEMIN_TRANSPORT = path.resolve(__dirname, "../helpers/emailTransport.js");

let echecs = 0;
let verifications = 0;
function verifie(condition, libelle, detail) {
    verifications++;
    if (condition) {
        console.log("  OK   " + libelle);
    } else {
        echecs++;
        console.log("  ECHEC " + libelle + (detail ? "  → " + detail : ""));
    }
}

/** Recharge emailTransport + emailService apres avoir pose des variables d'env. */
function chargerAvecEnv(env) {
    delete require.cache[require.resolve(CHEMIN_TRANSPORT)];
    delete require.cache[require.resolve(CHEMIN_EMAIL)];
    for (const [k, v] of Object.entries(env)) {
        if (v === null) delete process.env[k];
        else process.env[k] = v;
    }
    const transport = require(CHEMIN_TRANSPORT);
    const service = require(CHEMIN_EMAIL);
    return { transport, service };
}

/** Espion : capture les messages au lieu de les envoyer. */
function espion() {
    const messages = [];
    const fn = (message) => {
        messages.push(message);
        return { ok: true, id: "espion-" + messages.length, provider: "espion" };
    };
    fn.messages = messages;
    return fn;
}

// ── Table des envois : fonction → arguments → flux attendu ────────────────
const LANGUES = ["fr", "en", "es", "it", "hi"];
const APPELS = [
    ["sendOTPEmail", "transactional", (svc, e, l) => svc.sendOTPEmail(e, "123456", l)],
    ["sendAccountCreationConfirmationEmail", "transactional", (svc, e, l) => svc.sendAccountCreationConfirmationEmail(e, "andre", l)],
    ["sendAccountUpdateConfirmationEmail", "transactional", (svc, e, l) => svc.sendAccountUpdateConfirmationEmail(e, "andre", l)],
    ["sendAccountDeletionConfirmationEmail", "transactional", (svc, e, l) => svc.sendAccountDeletionConfirmationEmail(e, "andre", l)],
    ["sendEmailVerificationEmail", "transactional", (svc, e, l) => svc.sendEmailVerificationEmail(e, "andre", l, "jeton-64")],
    ["sendEmailChangeConfirmationEmail", "transactional", (svc, e, l) => svc.sendEmailChangeConfirmationEmail(e, "andre", l, "jeton-64", "nouvelle@exemple.org")],
    ["sendNewAddressConfirmationEmail", "transactional", (svc, e, l) => svc.sendNewAddressConfirmationEmail(e, "andre", l, "jeton-64")],
    ["sendProjectCreationEmail", "transactional", (svc, e, l) => svc.sendProjectCreationEmail(e, "andre", "Ruelles en scene", l, 42)],
    ["sendActionCreationEmail", "transactional", (svc, e, l) => svc.sendActionCreationEmail(e, "andre", "Planter des arbres", l, 42)],
    ["sendDeletionEmail", "transactional", (svc, e, l) => svc.sendDeletionEmail(e, "andre", "Ruelles en scene", true, l)],
    ["sendActionSignConfirmationEmail", "transactional", (svc, e, l) => svc.sendActionSignConfirmationEmail(e, "andre", "Planter des arbres", l, 42)],
    ["sendThresholdNotificationEmail", "bulk", (svc, e, l) => svc.sendThresholdNotificationEmail(e, "andre", "Planter des arbres", "2026-09-01", 95, 100, 95, l, 42)],
    ["sendProjectUpdateEmail", "transactional", (svc, e, l) => svc.sendProjectUpdateEmail(e, "andre", "Ruelles en scene", l, 42)],
    ["sendActionUpdateEmail", "transactional", (svc, e, l) => svc.sendActionUpdateEmail(e, "andre", "Planter des arbres", l, 42)],
    ["sendActionAlertEmail", "bulk", (svc, e, l) => svc.sendActionAlertEmail(e, "andre", "Planter des arbres", l, 42)],
    ["sendActionReminderEmail", "bulk", (svc, e, l) => svc.sendActionReminderEmail(e, "andre", "Planter des arbres", l, 42)],
    ["sendRealizationReminderEmail", "bulk", (svc, e, l) => svc.sendRealizationReminderEmail(e, "andre", "Ruelles en scene", ["Planter", "Nettoyer"], l, 42)],
];

async function main() {
// ═══════════════════════════════════════════════════════════════════════════
// 1. Tous les envois passent par l'interface unique, avec le bon flux
// ═══════════════════════════════════════════════════════════════════════════
console.log("\n1. Flux de chaque courriel (defaut : une seule adresse d'envoi)");
{
    const { transport, service } = chargerAvecEnv({
        EMAIL_PROVIDER: "brevo",
        BREVO_API_KEY: "cle-de-test",
        EMAIL_FROM_TRANSACTIONAL: null,
        EMAIL_FROM_BULK: null,
    });
    const spion = espion();
    transport._overridePourTest(spion);

    for (const [nom, fluxAttendu, appel] of APPELS) {
        spion.messages.length = 0;
        verifie(typeof service[nom] === "function", nom + " est exportee");
        await appel(service, "destinataire@exemple.org", "en");
        const m = spion.messages[0];
        if (!m) {
            verifie(false, nom + " remet un message a l'interface unique");
            continue;
        }
        verifie(m.flow === fluxAttendu, `${nom} → flux ${fluxAttendu}`, "recu : " + m.flow);
        verifie(!m.sender && !m.htmlContent && typeof m.html === "string" && m.html.length > 50,
            nom + " : HTML construit chez nous (aucun modele hebergé au fournisseur)");
        verifie(m.to === "destinataire@exemple.org", nom + " : destinataire transmis");
        verifie(typeof m.subject === "string" && m.subject.length > 3, nom + " : objet non vide");
        verifie(m.from.email === "noreply@wikiaction.org", nom + " : adresse d'envoi par defaut");
    }

    const attendus = APPELS.map((a) => a[0]).sort();
    const exportees = Object.keys(service).filter((k) => k.startsWith("send") && typeof service[k] === "function").sort();
    verifie(JSON.stringify(attendus) === JSON.stringify(exportees),
        "aucune fonction d'envoi oubliee par le test (" + exportees.length + " exportees, " + attendus.length + " testees)",
        "exportees sans test : " + exportees.filter((k) => !attendus.includes(k)).join(", "));
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. Le flux decide de l'adresse d'envoi (donc du sous-domaine et de son DKIM)
// ═══════════════════════════════════════════════════════════════════════════
console.log("\n2. Adresse d'envoi par flux (sous-domaines separes)");
{
    const { transport, service } = chargerAvecEnv({
        EMAIL_PROVIDER: "brevo",
        BREVO_API_KEY: "cle-de-test",
        EMAIL_FROM_TRANSACTIONAL: "no-reply@tx.wikiaction.org",
        EMAIL_FROM_BULK: "mises-a-jour@updates.wikiaction.org",
    });
    const spion = espion();
    transport._overridePourTest(spion);

    spion.messages.length = 0;
    await service.sendOTPEmail("a@exemple.org", "000000", "fr");
    await service.sendThresholdNotificationEmail("b@exemple.org", "u", "Action", null, 100, 10, 10, "fr", 7);
    verifie(spion.messages[0].from.email === "no-reply@tx.wikiaction.org",
        "transactionnel : no-reply@tx.wikiaction.org", spion.messages[0].from.email);
    verifie(spion.messages[1].from.email === "mises-a-jour@updates.wikiaction.org",
        "groupe : mises-a-jour@updates.wikiaction.org", spion.messages[1].from.email);
    verifie(spion.messages[0].flow !== spion.messages[1].flow, "les deux flux restent distincts");
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. Les 5 langues changent VRAIMENT le texte
// ═══════════════════════════════════════════════════════════════════════════
console.log("\n3. Langues");
{
    const { transport, service } = chargerAvecEnv({ EMAIL_PROVIDER: "brevo", BREVO_API_KEY: "cle" });
    const spion = espion();
    transport._overridePourTest(spion);

    const sujets = new Set();
    for (const langue of LANGUES) {
        spion.messages.length = 0;
        await service.sendOTPEmail("a@exemple.org", "000000", langue);
        sujets.add(spion.messages[0].subject);
        verifie(!spion.messages[0].html.includes("undefined"), "OTP " + langue + " : aucun undefined dans le HTML");
    }
    verifie(sujets.size === 5, "OTP : 5 objets distincts pour 5 langues", sujets.size + " objets");

    // Cas de la regression : la langue arrive bien en 8e position du palier.
    spion.messages.length = 0;
    await service.sendThresholdNotificationEmail("a@exemple.org", "andre", "Planter", "2026-09-01", 95, 100, 95, "hi", 42);
    const m = spion.messages[0];
    verifie(m.subject.startsWith("Seema prapt"), "palier : la langue (8e argument) est bien lue", m.subject);
    verifie(m.html.includes("/projets/42"), "palier : lien vers le VRAI projet 42 (et non /projets/95)");
    verifie(!m.html.includes("/projets/95"), "palier : plus aucun lien vers le palier 95");
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. Echec du fournisseur : strict remonte, sinon la requete utilisateur survit
// ═══════════════════════════════════════════════════════════════════════════
console.log("\n4. Comportement en cas d'echec du fournisseur");
{
    const { transport, service } = chargerAvecEnv({ EMAIL_PROVIDER: "brevo", BREVO_API_KEY: "cle" });
    let strictRemonte = false;
    transport._overridePourTest(async () => {
        const e = new Error("401 unrecognised IP address");
        e.response = { body: { message: "IP non autorisee" } };
        throw e;
    });
    // Sans strict (envoi direct depuis une requete) : ne doit pas jeter, et
    // l'interface doit rapporter l'echec au lieu de faire croire a un envoi.
    let jete = false;
    try {
        await service.sendProjectCreationEmail("a@exemple.org", "andre", "Projet", "fr", 1);
    } catch (e) {
        jete = true;
    }
    verifie(!jete, "sans strict : l'echec ne fait pas planter la requete de l'utilisateur");
    const rapport = await transport.send({ flow: "transactional", to: "a@exemple.org", subject: "s", html: "<p>h</p>" });
    verifie(rapport && rapport.ok === false && String(rapport.error).includes("401"),
        "sans strict : l'echec est rapporte (ok=false) avec sa cause", JSON.stringify(rapport));
    // Avec strict (file d'attente) : doit jeter pour declencher un nouvel essai.
    try {
        await service.sendThresholdNotificationEmail("a@exemple.org", "andre", "Action", null, 95, 100, 95, "fr", 42, { strict: true });
        strictRemonte = false;
    } catch (e) {
        strictRemonte = true;
    }
    verifie(strictRemonte, "strict: true : l'echec remonte (la file d'attente peut reessayer)");
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. Fournisseur non ecrit / inconnu : refus explicite, pas d'envoi a l'aveugle
// ═══════════════════════════════════════════════════════════════════════════
console.log("\n5. Garde-fous fournisseur");
{
    for (const nom of ["mailjet", "scaleway", "fournisseur-inexistant"]) {
        const { transport } = chargerAvecEnv({ EMAIL_PROVIDER: nom, BREVO_API_KEY: null });
        let message = "";
        try {
            transport.getAdaptateur();
        } catch (e) {
            message = e.message;
        }
        verifie(message.includes(nom) && message.includes("EMAIL_PROVIDER"),
            `EMAIL_PROVIDER=${nom} : refus explicite au lieu d'un envoi silencieux`, message.slice(0, 80));
    }
    // Fournisseur unique autorise aujourd'hui : brevo.
    const { transport } = chargerAvecEnv({ EMAIL_PROVIDER: "brevo", BREVO_API_KEY: "cle" });
    const ad = transport.getAdaptateur();
    verifie(ad && ad.name === "brevo", "brevo : adaptateur charge");
    verifie(ad.suiviDesactivableParMessage === false,
        "brevo : incapacite a desactiver le suivi par message signalee, pas simulee");
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. Aucun SDK de fournisseur en dehors de l'interface unique
// ═══════════════════════════════════════════════════════════════════════════
console.log("\n6. Cloisonnement du fournisseur");
{
    const fs = require("fs");
    const racine = path.resolve(__dirname, "..");
    const aExplorer = ["controllers", "helpers", "routes", "middleware", "workers", "utils"]
        .map((d) => path.join(racine, d));
    const fichiers = [];
    const parcourir = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) parcourir(p);
            else if (e.name.endsWith(".js")) fichiers.push(p);
        }
    };
    aExplorer.forEach((d) => fs.existsSync(d) && parcourir(d));
    const fautifs = []
        .concat(fichiers.filter((f) => /sib-api-v3-sdk/.test(fs.readFileSync(f, "utf8"))))
        .concat(fichiers.filter((f) => /apiInstance\s*\.\s*sendTransacEmail/.test(fs.readFileSync(f, "utf8"))));
    const uniques = [...new Set(fautifs)].filter((f) => !f.endsWith("emailTransport.js"));
    verifie(uniques.length === 0,
        "un seul fichier parle au fournisseur (" + fichiers.length + " fichiers inspectes)",
        uniques.join(", "));
}

console.log(`\n${verifications - echecs}/${verifications} verifications OK`);
if (echecs) {
    console.log("ECHECS : " + echecs);
    process.exit(1);
}
console.log("TOUT VERT");
}

main().catch((e) => {
    console.error("Le test lui-meme a echoue :", e);
    process.exit(1);
});

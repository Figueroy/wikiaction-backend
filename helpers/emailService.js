require("dotenv").config();

// ⛔ INTERFACE D'ENVOI UNIQUE : ce fichier ne connait AUCUN fournisseur.
// Il construit les modeles (HTML, 5 langues) et remet le message a
// helpers/emailTransport.js, qui decide du fournisseur et de l'adresse d'envoi.
const transport = require("./emailTransport");

// ═══════════════════════════════════════════════════════════════════════════
// FLUX DE CHAQUE COURRIEL
//
//   transactional  1 courriel = 1 destinataire. Recoit les messages dont depend
//                  l'acces au compte (code de connexion, verification d'adresse,
//                  changement d'adresse), les confirmations personnelles, et les
//                  mises a jour de projet/action envoyees a leur porteur.
//   bulk           1 evenement = N destinataires. Recoit tout ce qui part en
//                  groupe : palier atteint (tous les engages), alertes aux
//                  engages, rappels, rappels de realisation (porteur -> engages).
//
// La regle est le NOMBRE DE DESTINATAIRES, pas le sujet du courriel : une mise a
// jour de projet va au porteur seul aujourd'hui, donc transactionnel ; le jour ou
// elle partira a tous les membres, elle basculera en groupe (une seule ligne a
// changer, ici).
//
// Chaque flux a sa propre adresse d'envoi, donc ses propres SPF/DKIM et sa
// propre reputation : un envoi groupe qui part mal ne doit pas faire tomber les
// codes de connexion. Voir helpers/emailTransport.js.
// ═══════════════════════════════════════════════════════════════════════════

const BASE_URL = "https://wikiaction.org";

// ═══════════════════════════════════════
// Language helper — 5 languages
// ═══════════════════════════════════════
function i18n(lang) {
    const translations = {
        fr: {
            hello: "Bonjour",
            team: "L\'equipe Wikiaction",
            thanks: "Merci pour votre initiative,",
            projectCreated: "Votre projet",
            createdSuccess: "a ete cree avec succes sur Wikiaction.",
            canAddActions: "Vous pouvez maintenant ajouter des actions et inviter d\'autres participants.",
            viewProject: "Voir mon projet",
            subjectCreated: "Votre projet a ete cree",
            projectUpdated: "Le projet",
            updatedBody: "a ete mis a jour.",
            reviewChanges: "Nous vous invitons a consulter les changements si necessaire.",
            subjectUpdated: "Un projet a ete mis a jour",
            actionCreated: "Votre action",
            actionSuccess: "a ete creee avec succes sur Wikiaction.",
            canInvite: "Vous pouvez maintenant inviter d\'autres participants a signer votre action.",
            viewAction: "Voir les details de l\'action",
            subjectActionCreated: "Votre action a ete creee",
            confirmActions: "Confirmer mes actions",
            reminderTitle: "Rappel: confirmez vos actions",
            reminderIntro: "Vous vous etes engage sur le projet",
            reminderBody: "mais vous n\'avez pas encore confirme la realisation de vos actions :",
            reminderAsk: "Le createur du projet souhaite savoir si vous avez pu les realiser. Votre confirmation est importante pour mesurer l\'impact collectif !",
            reminderNote: "Si vous ne les avez pas encore realisees, pas de souci - vous pourrez confirmer plus tard depuis votre tableau de bord.",
            subjectReminder: "Rappel: confirmez vos actions",
        },
        en: {
            hello: "Hello",
            team: "The Wikiaction Team",
            thanks: "Thank you for taking initiative,",
            projectCreated: "Your project",
            createdSuccess: "has been successfully created on Wikiaction.",
            canAddActions: "You can now add actions and invite others to join.",
            viewProject: "View My Project",
            subjectCreated: "Your project has been created",
            projectUpdated: "The project",
            updatedBody: "has been updated.",
            reviewChanges: "Please review the changes if needed.",
            subjectUpdated: "A project in your account has been updated",
            actionCreated: "Your action",
            actionSuccess: "has been successfully created on Wikiaction.",
            canInvite: "You can now invite others to sign your action.",
            viewAction: "View Action Details",
            subjectActionCreated: "Your action has been created",
            confirmActions: "Confirm my actions",
            reminderTitle: "Reminder: confirm your actions",
            reminderIntro: "You committed to the project",
            reminderBody: "but haven\'t confirmed completing your actions yet:",
            reminderAsk: "The project creator would like to know if you\'ve been able to complete them. Your confirmation helps measure our collective impact!",
            reminderNote: "If you haven\'t completed them yet, no worries - you can confirm later from your dashboard.",
            subjectReminder: "Reminder: confirm your actions",
        },
        es: {
            hello: "Hola",
            team: "El equipo Wikiaction",
            thanks: "Gracias por tu iniciativa,",
            projectCreated: "Tu proyecto",
            createdSuccess: "ha sido creado exitosamente en Wikiaction.",
            canAddActions: "Ahora puedes agregar acciones e invitar a otros participantes.",
            viewProject: "Ver mi proyecto",
            subjectCreated: "Tu proyecto ha sido creado",
            projectUpdated: "El proyecto",
            updatedBody: "ha sido actualizado.",
            reviewChanges: "Te invitamos a revisar los cambios si es necesario.",
            subjectUpdated: "Un proyecto ha sido actualizado",
            actionCreated: "Tu accion",
            actionSuccess: "ha sido creada exitosamente en Wikiaction.",
            canInvite: "Ahora puedes invitar a otros a firmar tu accion.",
            viewAction: "Ver detalles de la accion",
            subjectActionCreated: "Tu accion ha sido creada",
            confirmActions: "Confirmar mis acciones",
            reminderTitle: "Recordatorio: confirma tus acciones",
            reminderIntro: "Te comprometiste con el proyecto",
            reminderBody: "pero aun no has confirmado la realizacion de tus acciones:",
            reminderAsk: "El creador del proyecto quiere saber si pudiste completarlas. Tu confirmacion ayuda a medir nuestro impacto colectivo!",
            reminderNote: "Si aun no las has completado, no te preocupes - puedes confirmar mas tarde desde tu panel.",
            subjectReminder: "Recordatorio: confirma tus acciones",
        },
        it: {
            hello: "Ciao",
            team: "Il team Wikiaction",
            thanks: "Grazie per la tua iniziativa,",
            projectCreated: "Il tuo progetto",
            createdSuccess: "e stato creato con successo su Wikiaction.",
            canAddActions: "Ora puoi aggiungere azioni e invitare altri partecipanti.",
            viewProject: "Vedi il mio progetto",
            subjectCreated: "Il tuo progetto e stato creato",
            projectUpdated: "Il progetto",
            updatedBody: "e stato aggiornato.",
            reviewChanges: "Ti invitiamo a rivedere le modifiche se necessario.",
            subjectUpdated: "Un progetto e stato aggiornato",
            actionCreated: "La tua azione",
            actionSuccess: "e stata creata con successo su Wikiaction.",
            canInvite: "Ora puoi invitare altri a firmare la tua azione.",
            viewAction: "Vedi dettagli dell\'azione",
            subjectActionCreated: "La tua azione e stata creata",
            confirmActions: "Conferma le mie azioni",
            reminderTitle: "Promemoria: conferma le tue azioni",
            reminderIntro: "Ti sei impegnato nel progetto",
            reminderBody: "ma non hai ancora confermato la realizzazione delle tue azioni:",
            reminderAsk: "Il creatore del progetto vorrebbe sapere se sei riuscito a completarle. La tua conferma aiuta a misurare il nostro impatto collettivo!",
            reminderNote: "Se non le hai ancora completate, non preoccuparti - puoi confermare piu tardi dal tuo pannello.",
            subjectReminder: "Promemoria: conferma le tue azioni",
        },
        hi: {
            hello: "Namaste",
            team: "Wikiaction Team",
            thanks: "Aapki pahal ke liye dhanyavad,",
            projectCreated: "Aapki pariyojana",
            createdSuccess: "Wikiaction par safaltapoorvak banaee gayi hai.",
            canAddActions: "Ab aap actions jod sakte hain aur anya pratibhagiyon ko aamantrit kar sakte hain.",
            viewProject: "Meri pariyojana dekhen",
            subjectCreated: "Aapki pariyojana banaee gayi hai",
            projectUpdated: "Pariyojana",
            updatedBody: "update ki gayi hai.",
            reviewChanges: "Kripya avashyak hone par parivartanon ki samiksha karen.",
            subjectUpdated: "Ek pariyojana update ki gayi hai",
            actionCreated: "Aapka action",
            actionSuccess: "Wikiaction par safaltapoorvak banaaya gaya hai.",
            canInvite: "Ab aap anya logon ko aapne action par sign karne ke liye aamantrit kar sakte hain.",
            viewAction: "Action vivaran dekhen",
            subjectActionCreated: "Aapka action banaaya gaya hai",
            confirmActions: "Mere actions confirm karen",
            reminderTitle: "Reminder: apne actions confirm karen",
            reminderIntro: "Aapne pariyojana ke liye pratibaddh kiya tha",
            reminderBody: "lekin abhi tak apne actions ki puri hone ki pushti nahin ki hai:",
            reminderAsk: "Pariyojana nirmata janna chahta hai ki kya aap unhe pura kar sake hain. Aapki pushti hamare samuhik prabhav ko mapne mein madad karti hai!",
            reminderNote: "Agar aapne abhi tak unhe pura nahin kiya hai, chinta na karen - aap baad mein apne dashboard se confirm kar sakte hain.",
            subjectReminder: "Reminder: apne actions confirm karen",
        },
    };
    return translations[lang] || translations.fr;
}

function buildEmailHtml(t, bodyLines, ctaLabel, ctaUrl) {
    var html = '<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;padding:20px;border:1px solid #ddd;border-radius:10px;background:#f9f9f9">';
    html += '<h2 style="text-align:center;color:#DDA965">Wikiaction</h2>';
    html += '<p style="font-size:16px;color:#333">' + t.hello + ',</p>';
    bodyLines.forEach(function(line) {
        html += '<p style="font-size:14px;color:#333">' + line + '</p>';
    });
    if (ctaLabel && ctaUrl) {
        html += '<p style="text-align:center;margin:20px 0"><a href="' + ctaUrl + '" style="display:inline-block;background:#DDA965;color:white;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold">' + ctaLabel + '</a></p>';
    }
    html += '<p style="font-size:14px;color:#333;margin-top:30px">' + t.thanks + '<br>' + t.team + '</p>';
    html += '</div>';
    return html;
}

// Passage unique vers l'interface d'envoi. `flow` est obligatoire : c'est lui
// qui choisit l'adresse d'envoi (et donc le sous-domaine, SPF et DKIM) et qui
// separe les envois groupes des courriels de compte.
// `strict: true` remonte l'echec (utilise par la file d'attente, pour reessayer) ;
// sinon l'echec est journalise sans casser la requete de l'utilisateur.
async function sendEmail({ flow, to, subject, htmlContent, strict }) {
    const destinataire = Array.isArray(to) ? (to[0] && to[0].email) : to;
    if (!destinataire) {
        console.log("[EMAIL] destinataire manquant, envoi abandonne:", subject);
        return { ok: false, id: null, error: "destinataire manquant" };
    }
    return transport.send({
        flow,
        to: destinataire,
        subject,
        html: htmlContent,
        strict: Boolean(strict),
    });
}

// ═══════════════════════════════════════
// OTP
// ═══════════════════════════════════════
async function sendOTPEmail(email, otp, language) {
    const t = i18n(language);
    const subject = language === 'fr' ? "Votre code OTP Wikiaction" : (language === 'es' ? "Tu codigo OTP Wikiaction" : (language === 'it' ? "Il tuo codice OTP Wikiaction" : (language === 'hi' ? "Aapka Wikiaction OTP code" : "Your Wikiaction OTP Code")));
    const htmlContent = buildEmailHtml(t, [
        language === 'fr' ? 'Votre code de verification a usage unique (OTP) est :' :
        language === 'es' ? 'Tu codigo de verificacion de un solo uso (OTP) es:' :
        language === 'it' ? 'Il tuo codice di verifica monouso (OTP) e:' :
        language === 'hi' ? 'Aapka ek-baar upayog password (OTP) hai:' :
        'Your One-Time Password (OTP) is:',
        '<span style="font-size:24px;color:#DDA965;font-weight:bold">' + otp + '</span>',
    ], null, null);
    await sendEmail({ flow: "transactional", to: [{ email }], subject, htmlContent });
    return otp;
}

// ═══════════════════════════════════════
// Account creation/update/deletion
// ═══════════════════════════════════════
async function sendAccountCreationConfirmationEmail(email, username, language) {
    const t = i18n(language);
    const subject = language === 'fr' ? 'Bienvenue sur Wikiaction' : language === 'es' ? 'Bienvenido a Wikiaction' : language === 'it' ? 'Benvenuto su Wikiaction' : language === 'hi' ? 'Wikiaction mein aapka swagat hai' : 'Welcome to Wikiaction';
    const htmlContent = buildEmailHtml(t, [
        language === 'fr' ? 'Votre compte <strong>' + username + '</strong> a ete cree avec succes.' :
        language === 'es' ? 'Tu cuenta <strong>' + username + '</strong> ha sido creada exitosamente.' :
        language === 'it' ? 'Il tuo account <strong>' + username + '</strong> e stato creato con successo.' :
        language === 'hi' ? 'Aapka account <strong>' + username + '</strong> safaltapoorvak banaaya gaya hai.' :
        'Your account <strong>' + username + '</strong> has been successfully created.',
    ], null, null);
    await sendEmail({ flow: "transactional", to: [{ email }], subject, htmlContent });
}

async function sendAccountUpdateConfirmationEmail(email, username, language) {
    const t = i18n(language);
    const subject = language === 'fr' ? 'Votre compte a ete mis a jour' : language === 'es' ? 'Tu cuenta ha sido actualizada' : language === 'it' ? 'Il tuo account e stato aggiornato' : language === 'hi' ? 'Aapka account update kiya gaya hai' : 'Your account has been updated';
    const htmlContent = buildEmailHtml(t, [
        language === 'fr' ? 'Les informations de votre compte ont ete mises a jour.' :
        language === 'es' ? 'La informacion de tu cuenta ha sido actualizada.' :
        language === 'it' ? 'Le informazioni del tuo account sono state aggiornate.' :
        language === 'hi' ? 'Aapke account ki jaankari update ki gayi hai.' :
        'Your account information has been updated.',
    ], null, null);
    await sendEmail({ flow: "transactional", to: [{ email }], subject, htmlContent });
}

async function sendAccountDeletionConfirmationEmail(email, username, language) {
    const t = i18n(language);
    const subject = language === 'fr' ? 'Suppression de votre compte' : language === 'es' ? 'Eliminacion de tu cuenta' : language === 'it' ? 'Eliminazione del tuo account' : language === 'hi' ? 'Aapke account ka deletion' : 'Account deletion';
    const htmlContent = buildEmailHtml(t, [
        language === 'fr' ? 'Votre compte <strong>' + username + '</strong> a ete supprime.' :
        language === 'es' ? 'Tu cuenta <strong>' + username + '</strong> ha sido eliminada.' :
        language === 'it' ? 'Il tuo account <strong>' + username + '</strong> e stato eliminato.' :
        language === 'hi' ? 'Aapka account <strong>' + username + '</strong> delete kar diya gaya hai.' :
        'Your account <strong>' + username + '</strong> has been deleted.',
    ], null, null);
    await sendEmail({ flow: "transactional", to: [{ email }], subject, htmlContent });
}

// ═══════════════════════════════════════
// Project creation / update
// ═══════════════════════════════════════
async function sendProjectCreationEmail(email, username, projectName, language, projectId) {
    const t = i18n(language);
    const url = BASE_URL + '/projets/' + projectId;
    const htmlContent = buildEmailHtml(t, [
        t.projectCreated + ' <strong>' + projectName + '</strong> ' + t.createdSuccess,
        t.canAddActions,
    ], t.viewProject, url);
    await sendEmail({ flow: "transactional", to: [{ email }], subject: t.subjectCreated + ' — ' + projectName, htmlContent });
}

async function sendProjectUpdateEmail(email, username, projectName, language, projectId) {
    const t = i18n(language);
    const url = BASE_URL + '/projets/' + projectId;
    const htmlContent = buildEmailHtml(t, [
        t.projectUpdated + ' <strong>' + projectName + '</strong> ' + t.updatedBody,
        t.reviewChanges,
    ], t.viewProject, url);
    await sendEmail({ flow: "transactional", to: [{ email }], subject: t.subjectUpdated + ' — ' + projectName, htmlContent });
}

// ═══════════════════════════════════════
// Action creation / update
// ═══════════════════════════════════════
async function sendActionCreationEmail(email, username, actionName, language, projectId) {
    const t = i18n(language);
    const url = BASE_URL + '/projets/' + projectId;
    const htmlContent = buildEmailHtml(t, [
        t.actionCreated + ' <strong>' + actionName + '</strong> ' + t.actionSuccess,
        t.canInvite,
    ], t.viewAction, url);
    await sendEmail({ flow: "transactional", to: [{ email }], subject: t.subjectActionCreated + ' — ' + actionName, htmlContent });
}

async function sendActionUpdateEmail(email, username, actionName, language, projectId) {
    const t = i18n(language);
    const url = BASE_URL + '/projets/' + projectId;
    const htmlContent = buildEmailHtml(t, [
        (language === 'fr' ? "L'action" : language === 'es' ? "La accion" : language === 'it' ? "L'azione" : language === 'hi' ? "Action" : "The action") +
        ' <strong>' + actionName + '</strong> ' + t.updatedBody,
        t.reviewChanges,
    ], t.viewAction, url);
    await sendEmail({ flow: "transactional", to: [{ email }], subject: t.subjectUpdated + ' — ' + actionName, htmlContent });
}

// ═══════════════════════════════════════
// Action alert (to subscribers)
// ═══════════════════════════════════════
async function sendActionAlertEmail(email, username, actionName, language, projectId) {
    const t = i18n(language);
    const url = BASE_URL + '/projets/' + projectId;
    const htmlContent = buildEmailHtml(t, [
        (language === 'fr' ? "L'action" : language === 'es' ? "La accion" : language === 'it' ? "L'azione" : language === 'hi' ? "Action" : "The action") +
        ' <strong>' + actionName + '</strong> ' + (language === 'fr' ? "a atteint son seuil !" : language === 'es' ? "ha alcanzado su umbral!" : language === 'it' ? "ha raggiunto la sua soglia!" : language === 'hi' ? "apni seema tak pahunch gaya hai!" : "has reached its threshold!"),
        t.canAddActions,
    ], t.viewAction, url);
    await sendEmail({ flow: "bulk", to: [{ email }], subject: (language === 'fr' ? "Seuil atteint" : language === 'es' ? "Umbral alcanzado" : language === 'it' ? "Soglia raggiunta" : language === 'hi' ? "Seema prapt" : "Threshold reached") + ' — ' + actionName, htmlContent });
}

// ═══════════════════════════════════════
// Deletion
// ═══════════════════════════════════════
async function sendDeletionEmail(email, username, projectName, isProject, language) {
    const t = i18n(language);
    const subject = (language === 'fr' ? "Supprime" : language === 'es' ? "Eliminado" : language === 'it' ? "Eliminato" : language === 'hi' ? "Delete kiya gaya" : "Deleted") + ' — ' + projectName;
    const htmlContent = buildEmailHtml(t, [
        (isProject ? t.projectCreated : t.actionCreated) + ' <strong>' + projectName + '</strong> ' +
        (language === 'fr' ? "a ete supprime." : language === 'es' ? "ha sido eliminado." : language === 'it' ? "e stato eliminato." : language === 'hi' ? "delete kar diya gaya hai." : "has been deleted."),
    ], null, null);
    await sendEmail({ flow: "transactional", to: [{ email }], subject, htmlContent });
}

// ═══════════════════════════════════════
// Sign confirmation
// ═══════════════════════════════════════
async function sendActionSignConfirmationEmail(email, username, actionName, language, projectId) {
    const t = i18n(language);
    const url = BASE_URL + '/projets/' + projectId;
    const htmlContent = buildEmailHtml(t, [
        (language === 'fr' ? "Vous vous etes engage sur l'action" : language === 'es' ? "Te has comprometido con la accion" : language === 'it' ? "Ti sei impegnato nell'azione" : language === 'hi' ? "Aapne action par sign kiya hai" : "You have committed to the action") +
        ' <strong>' + actionName + '</strong>.',
    ], t.viewAction, url);
    await sendEmail({ flow: "transactional", to: [{ email }], subject: (language === 'fr' ? "Engagement confirme" : language === 'es' ? "Compromiso confirmado" : language === 'it' ? "Impegno confermato" : language === 'hi' ? "Pratibaddhata confirm" : "Commitment confirmed") + ' — ' + actionName, htmlContent });
}

// ═══════════════════════════════════════
// Threshold notification
// ═══════════════════════════════════════
// ⛔ CONTRAT D'APPEL — ne pas reduire cette signature.
// Les deux appelants (controllers/userAction.controller.js et helpers/emailQueue.js)
// passent 9 arguments, dans cet ordre :
//   (email, username, actionName, start, thresholdReached, peopleNeeded, current,
//    language, projectId)
// La signature avait ete reduite a 5 parametres sans toucher aux appelants :
// `language` recevait alors la date de debut (donc repli FR systematique) et
// `projectId` recevait le palier (50/95/100) — le bouton du courriel envoyait
// vers /projets/95, soit un projet sans rapport. Corrige ici : les noms
// correspondent a ce que les appelants envoient reellement.
async function sendThresholdNotificationEmail(email, username, actionName, start, thresholdReached, peopleNeeded, current, language, projectId, options) {
    const t = i18n(language);
    const url = BASE_URL + '/projets/' + projectId;
    const htmlContent = buildEmailHtml(t, [
        t.projectCreated + ' <strong>' + actionName + '</strong> ' +
        (language === 'fr' ? "a atteint son seuil de mobilisation !" : language === 'es' ? "ha alcanzado su umbral de movilizacion!" : language === 'it' ? "ha raggiunto la sua soglia di mobilitazione!" : language === 'hi' ? "apni mobilization seema tak pahunch gaya hai!" : "has reached its mobilization threshold!"),
    ], t.viewProject, url);
    return sendEmail({ flow: "bulk", to: [{ email }], subject: (language === 'fr' ? "Seuil atteint" : language === 'es' ? "Umbral alcanzado" : language === 'it' ? "Soglia raggiunta" : language === 'hi' ? "Seema prapt" : "Threshold reached") + ' — ' + actionName, htmlContent, strict: options && options.strict });
}

// ═══════════════════════════════════════
// Action reminder (from cron)
// ═══════════════════════════════════════
async function sendActionReminderEmail(email, username, actionName, language, projectId) {
    const t = i18n(language);
    const url = BASE_URL + '/projets/' + projectId;
    const htmlContent = buildEmailHtml(t, [
        (language === 'fr' ? "Rappel: l'action" : language === 'es' ? "Recordatorio: la accion" : language === 'it' ? "Promemoria: l'azione" : language === 'hi' ? "Reminder: action" : "Reminder: the action") +
        ' <strong>' + actionName + '</strong> ' +
        (language === 'fr' ? "attend votre realisation." : language === 'es' ? "espera tu realizacion." : language === 'it' ? "aspetta la tua realizzazione." : language === 'hi' ? "aapke poora karne ka intezaar kar raha hai." : "awaits your completion."),
    ], t.viewAction, url);
    await sendEmail({ flow: "bulk", to: [{ email }], subject: (language === 'fr' ? "Rappel" : language === 'es' ? "Recordatorio" : language === 'it' ? "Promemoria" : language === 'hi' ? "Reminder" : "Reminder") + ' — ' + actionName, htmlContent });
}

// ═══════════════════════════════════════
// Realization reminder (owner -> signers)
// ═══════════════════════════════════════
async function sendRealizationReminderEmail(email, username, projectTitle, actionTitles, language, projectId) {
    const t = i18n(language);
    const url = BASE_URL + '/projets/' + projectId;
    const actionList = '<ul style="margin:10px 0;padding-left:20px">' + actionTitles.map(function(x) { return '<li>' + x + '</li>'; }).join('') + '</ul>';
    const htmlContent = buildEmailHtml(t, [
        t.reminderIntro + ' <strong>' + projectTitle + '</strong>, ' + t.reminderBody,
        actionList,
        t.reminderAsk,
        '<span style="font-size:12px;color:#999">' + t.reminderNote + '</span>',
    ], t.confirmActions, url);
    await sendEmail({ flow: "bulk", to: [{ email }], subject: t.subjectReminder + ' — ' + projectTitle, htmlContent });
}

// ═══════════════════════════════════════
// Verification du courriel
// ═══════════════════════════════════════

// Envoye a la creation du compte. Le lien sert a la fois de confirmation et de
// preuve d'adresse : tant qu'il n'est pas suivi, les engagements de la personne
// ne comptent pas dans les seuils.
async function sendEmailVerificationEmail(email, username, language, token) {
    const t = i18n(language);
    const url = BASE_URL + "/verifier-courriel?token=" + token;
    const subject =
        language === "fr" ? "Confirmez votre adresse courriel" :
        language === "es" ? "Confirma tu direccion de correo" :
        language === "it" ? "Conferma il tuo indirizzo email" :
        language === "hi" ? "Apna email pata confirm karen" :
        "Confirm your email address";
    const htmlContent = buildEmailHtml(t, [
        language === "fr" ? "Merci de confirmer votre adresse courriel pour que vos engagements soient comptes dans les seuils des projets." :
        language === "es" ? "Confirma tu direccion de correo para que tus compromisos cuenten en los umbrales de los proyectos." :
        language === "it" ? "Conferma il tuo indirizzo email affinche i tuoi impegni contino nelle soglie dei progetti." :
        language === "hi" ? "Kripya apna email pata confirm karen taaki aapke commitments pariyojanaon ki seemaon mein ginen." :
        "Please confirm your email address so your commitments count toward project thresholds.",
        language === "fr" ? "Sans confirmation, vous pouvez toujours vous engager : vos engagements sont enregistres mais ne comptent pas encore dans les seuils." :
        language === "es" ? "Sin confirmacion puedes seguir comprometiendote: tus compromisos se registran pero aun no cuentan en los umbrales." :
        language === "it" ? "Senza conferma puoi comunque impegnarti: i tuoi impegni vengono registrati ma non contano ancora nelle soglie." :
        language === "hi" ? "Bina confirm kiye bhi aap engage kar sakte hain: aapke commitments darj hote hain lekin abhi seemaon mein nahin ginte." :
        "Without confirmation you can still engage: your commitments are recorded but do not yet count toward thresholds.",
        language === "fr" ? "Ce lien est valable 7 jours." :
        language === "es" ? "Este enlace es valido durante 7 dias." :
        language === "it" ? "Questo link e valido per 7 giorni." :
        language === "hi" ? "Yeh link 7 din tak valid hai." :
        "This link is valid for 7 days.",
    ], 
        language === "fr" ? "Confirmer mon courriel" :
        language === "es" ? "Confirmar mi correo" :
        language === "it" ? "Conferma la mia email" :
        language === "hi" ? "Mera email confirm karen" :
        "Confirm my email",
        url);
    await sendEmail({ flow: "transactional", to: [{ email }], subject, htmlContent });
}

// Envoye a l'ANCIENNE adresse lors d'une demande de changement. Tant que le
// lien n'est pas suivi, l'adresse du compte reste inchangee.
async function sendEmailChangeConfirmationEmail(emailAncienne, username, language, token, nouvelleAdresse) {
    const t = i18n(language);
    const url = BASE_URL + "/verifier-courriel?token=" + token;
    const subject =
        language === "fr" ? "Confirmez le changement d'adresse courriel" :
        language === "es" ? "Confirma el cambio de direccion de correo" :
        language === "it" ? "Conferma il cambio di indirizzo email" :
        language === "hi" ? "Email pate ka badlav confirm karen" :
        "Confirm your email address change";
    const htmlContent = buildEmailHtml(t, [
        language === "fr" ? "Une demande de changement d'adresse courriel vers <strong>" + nouvelleAdresse + "</strong> a ete faite depuis votre compte." :
        language === "es" ? "Se ha solicitado un cambio de direccion de correo a <strong>" + nouvelleAdresse + "</strong> desde tu cuenta." :
        language === "it" ? "E stata richiesta una modifica dell'indirizzo email a <strong>" + nouvelleAdresse + "</strong> dal tuo account." :
        language === "hi" ? "Aapke account se email pata <strong>" + nouvelleAdresse + "</strong> mein badalne ka anurodh kiya gaya hai." :
        "A request was made to change your account email address to <strong>" + nouvelleAdresse + "</strong>.",
        language === "fr" ? "Si vous etes a l'origine de cette demande, confirmez-la ci-dessous. Sinon, ignorez ce message : votre adresse actuelle reste inchangee et personne n'y a acces." :
        language === "es" ? "Si hiciste esta solicitud, confirmala abajo. De lo contrario, ignora este mensaje: tu direccion actual no cambia." :
        language === "it" ? "Se sei all'origine di questa richiesta, confermala qui sotto. Altrimenti ignora questo messaggio: il tuo indirizzo attuale resta invariato." :
        language === "hi" ? "Agar yeh anurodh aapne kiya hai to neeche confirm karen. Warna is sandesh ko nazarandaz karen: aapka vartaman pata nahin badlega." :
        "If you made this request, confirm it below. Otherwise ignore this message: your current address stays unchanged.",
        language === "fr" ? "Ce lien est valable 24 heures." :
        language === "es" ? "Este enlace es valido durante 24 horas." :
        language === "it" ? "Questo link e valido per 24 ore." :
        language === "hi" ? "Yeh link 24 ghante tak valid hai." :
        "This link is valid for 24 hours.",
    ], 
        language === "fr" ? "Confirmer le changement" :
        language === "es" ? "Confirmar el cambio" :
        language === "it" ? "Conferma la modifica" :
        language === "hi" ? "Badlav confirm karen" :
        "Confirm the change",
        url);
    await sendEmail({ flow: "transactional", to: [{ email: emailAncienne }], subject, htmlContent });
}

// Etape 2 : envoye a la NOUVELLE adresse. C'est la seule preuve qu'on la possede.
// Tant que ce lien n'est pas suivi, l'adresse du compte ne change pas.
async function sendNewAddressConfirmationEmail(nouvelleAdresse, username, language, token) {
    const t = i18n(language);
    const url = BASE_URL + "/verifier-courriel?token=" + token;
    const subject =
        language === "fr" ? "Confirmez votre nouvelle adresse courriel" :
        language === "es" ? "Confirma tu nueva direccion de correo" :
        language === "it" ? "Conferma il tuo nuovo indirizzo email" :
        language === "hi" ? "Apna naya email pata confirm karen" :
        "Confirm your new email address";
    const htmlContent = buildEmailHtml(t, [
        language === "fr" ? "Votre compte Wikiaction demande a utiliser <strong>" + nouvelleAdresse + "</strong> comme nouvelle adresse courriel." :
        language === "es" ? "Tu cuenta de Wikiaction solicita usar <strong>" + nouvelleAdresse + "</strong> como nueva direccion de correo." :
        language === "it" ? "Il tuo account Wikiaction chiede di usare <strong>" + nouvelleAdresse + "</strong> come nuovo indirizzo email." :
        language === "hi" ? "Aapka Wikiaction account <strong>" + nouvelleAdresse + "</strong> ko naya email pata banana chahta hai." :
        "Your Wikiaction account requests to use <strong>" + nouvelleAdresse + "</strong> as its new email address.",
        language === "fr" ? "Confirmez ci-dessous pour prouver que vous possedez bien cette adresse. Sans cette confirmation, l'adresse du compte reste inchangee." :
        language === "es" ? "Confirma abajo para demostrar que posees esta direccion. Sin esta confirmacion, la direccion de la cuenta no cambia." :
        language === "it" ? "Conferma qui sotto per dimostrare che possiedi questo indirizzo. Senza conferma, l'indirizzo dell'account resta invariato." :
        language === "hi" ? "Neeche confirm karen ki yeh pata aapka hai. Bina pushti ke account ka pata nahin badlega." :
        "Confirm below to prove you own this address. Without it, the account address stays unchanged.",
        language === "fr" ? "Ce lien est valable 24 heures. Si vous n'etes pas a l'origine de cette demande, ignorez ce message : votre adresse actuelle reste inchangee." :
        language === "es" ? "Este enlace es valido durante 24 horas. Si no hiciste esta solicitud, ignora este mensaje: tu direccion actual no cambia." :
        language === "it" ? "Questo link e valido per 24 ore. Se non sei all'origine della richiesta, ignora questo messaggio: il tuo indirizzo attuale resta invariato." :
        language === "hi" ? "Yeh link 24 ghante tak valid hai. Agar yeh anurodh aapne nahin kiya, is sandesh ko nazarandaz karen: aapka vartaman pata nahin badlega." :
        "This link is valid for 24 hours. If you did not make this request, ignore this message: your current address stays unchanged.",
    ],
        language === "fr" ? "Confirmer ma nouvelle adresse" :
        language === "es" ? "Confirmar mi nueva direccion" :
        language === "it" ? "Conferma il mio nuovo indirizzo" :
        language === "hi" ? "Mera naya pata confirm karen" :
        "Confirm my new address",
        url);
    await sendEmail({ flow: "transactional", to: [{ email: nouvelleAdresse }], subject, htmlContent });
}

module.exports = {
    sendOTPEmail,
    sendAccountCreationConfirmationEmail,
    sendAccountUpdateConfirmationEmail,
    sendAccountDeletionConfirmationEmail,
    sendEmailVerificationEmail,
    sendEmailChangeConfirmationEmail,
    sendNewAddressConfirmationEmail,
    sendProjectCreationEmail,
    sendActionCreationEmail,
    sendProjectUpdateEmail,
    sendActionUpdateEmail,
    sendActionAlertEmail,
    sendDeletionEmail,
    sendActionSignConfirmationEmail,
    sendThresholdNotificationEmail,
    sendActionReminderEmail,
    sendRealizationReminderEmail,
};

// Detect language from project title
function detectProjectLanguage(title) {
    if (!title) return 'fr';
    const t = title.toLowerCase();
    
    // Spanish indicators
    if (/corredores|hospitalidad|libre|español|hispanófono/.test(t)) return 'es';
    
    // Italian indicators
    if (/rete|ospitalità|corridoi|italofoni/.test(t)) return 'it';
    
    // English indicators
    if (/free|open|community|network|worldwide|global|library|knowledge|ocean|rescue|climate|observatory|seed|bank|living|archives|biodiversity|shield|mental|health|support|dating|carpooling|film|ai|gpu|nextcloud|couchsurfing/.test(t)) return 'en';
    
    // Default to French
    return 'fr';
}

module.exports.detectProjectLanguage = detectProjectLanguage;

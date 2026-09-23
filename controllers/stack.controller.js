"use strict";

// Description de la construction du site : services, role de chacun, cout, et
// ce qui tombe si l'un d'eux tombe. Contenu volontairement descriptif — aucun
// secret (pas de cles, pas de jetons) : les valeurs sensibles restent hors du
// depot.

const GENERE_LE = "2026-09-23";

const STACK = {
    genere_le: GENERE_LE,
    resume:
        "Wikiaction, c'est trois etages : des fichiers statiques servis par Cloudflare, une API + base de donnees " +
        "chez Railway, et le courrier (envoi par Brevo, reception par Cloudflare). GitHub garde le code et " +
        "declenche les mises a jour. Deux services sont payants : les noms de domaine et Railway.",
    services: [
        {
            id: "navigateur",
            nom: "Le navigateur du visiteur",
            categorie: "Point de depart",
            icone: "🧑",
            role: "C'est le seul vrai point de depart : le visiteur ouvre une page, et cette page n'est qu'un fichier texte qu'on lui envoie.",
            pourquoi_compte: "Aucun compte : ce n'est pas un service que tu loues.",
            cout: "Gratuit",
            detail: "Rien n'est facture ici. Tout le reste existe uniquement pour lui repondre.",
            lien: null,
        },
        {
            id: "cloudflare",
            nom: "Cloudflare",
            categorie: "Façade publique",
            icone: "☁️",
            role:
                "Trois choses : il repond pour tes domaines (DNS), il heberge les sites statiques (Cloudflare Pages : " +
                "deux projets, wikiaction et khawa), et il recoit le courrier de tes adresses (Email Routing).",
            pourquoi_compte:
                "Tout domaine a besoin d'un service qui repond 'ici se trouvent ce site et ce courrier'. Cloudflare " +
                "le fait gratuitement — c'est la tour de controle du domaine.",
            cout: "Gratuit",
            detail:
                "Offre 'Free Website' sur les deux domaines. Hebergement statique, DNS, Email Routing : aucun frais. " +
                "Le site est reparti sur plusieurs centaines de serveurs, c'est pourquoi il repond vite partout.",
            lien: "https://dash.cloudflare.com",
        },
        {
            id: "github",
            nom: "GitHub",
            categorie: "Source du code",
            icone: "📁",
            role:
                "Le classeur du projet : le code du site et celui de l'API y sont ranges, avec tout leur historique. " +
                "C'est aussi le point de depart des mises a jour (quand l'API est modifiee, Railway la reconstruit seul).",
            pourquoi_compte:
                "Il faut un endroit unique et versionne pour le code, sinon chaque modification serait un fichier " +
                "perdu sur une machine.",
            cout: "Gratuit",
            detail:
                "Trois depots prives sur le compte Figueroy : wikiaction-frontend (le site), wikiaction-backend (l'API), " +
                "hermes-sync (synchronisation de l'assistant). Les depots prives sont gratuits et illimites.",
            lien: "https://github.com/Figueroy",
        },
        {
            id: "railway",
            nom: "Railway",
            categorie: "Le cerveau",
            icone: "🧠",
            role:
                "Il heberge la partie vivante du site : l'API (Node/Express) qui enregistre les projets, les engagements " +
                "et les comptes, et la base PostgreSQL ou sont stockees toutes les donnees, dans le meme projet.",
            pourquoi_compte:
                "Une page statique ne peut rien enregistrer. Il faut un programme toujours allume et une base de " +
                "donnees : c'est exactement ce que loue Railway, en une seule offre.",
            cout: "Payant (a l'usage)",
            detail:
                "Backend en region Montreal (en-tete 'railway-hikari'). L'offre Hobby demarre autour de 5 $ par mois et " +
                "inclut une part d'usage ; au-dela, c'est facture a la consommation (temps de calcul, base). " +
                "PLAFOND NON LU AUTOMATIQUEMENT : mon jeton Railway est refuse (403), donc le montant exact se lit " +
                "dans ton espace Railway > Billing.",
            lien: "https://railway.app",
        },
        {
            id: "brevo",
            nom: "Brevo",
            categorie: "Courrier sortant",
            icone: "✉️",
            role:
                "Il envoie les courriels du site : codes de connexion, confirmations d'engagement, alertes de seuil " +
                "atteint — toujours depuis noreply@wikiaction.org.",
            pourquoi_compte:
                "Envoyer des courriels en masse depuis son propre serveur fait classer les messages en indesirables. " +
                "Un service specialise comme Brevo est reconnu par les boites de reception.",
            cout: "Gratuit (300 courriels/jour)",
            detail:
                "Compte andre.michelet@gmail.com, offre gratuite, 300 courriels par jour. Largement suffisant pour " +
                "l'usage actuel. Attention : Brevo refuse les appels venant d'une adresse IP non autorisee.",
            lien: "https://app.brevo.com",
        },
        {
            id: "hover",
            nom: "Hover (registraire Tucows)",
            categorie: "Noms de domaine",
            icone: "🏷️",
            role: "C'est le service ou les noms wikiaction.org et khawa.org sont officiellement loues pour un an, renouvelables.",
            pourquoi_compte:
                "Sans registraire, le domaine n'existe pas : personne ne peut le reserver ni le renouveler. " +
                "C'est la seule piece que tu possedes vraiment — tout le reste s'y accroche.",
            cout: "Payant (renouvellement annuel)",
            detail:
                "wikiaction.org : cree en 2014, paye jusqu'au 1er aout 2028. " +
                "khawa.org : cree en novembre 2024, EXPIRE LE 14 NOVEMBRE 2026 — a renouveler, sinon le miroir disparait. " +
                "Compte chez Hover (registraire du groupe Tucows).",
            lien: "https://www.hover.com",
        },
        {
            id: "cdn",
            nom: "CDN de bibliotheques (jsDelivr, unpkg)",
            categorie: "Bibliotheques",
            icone: "📚",
            role: "Ils fournissent deux briques pretes a l'emploi : Leaflet (les cartes) et une bibliotheque de QR codes.",
            pourquoi_compte: "Aucun : on appelle simplement leurs adresses publiques.",
            cout: "Gratuit",
            detail: "Aucun compte, aucune facture. Si l'un disparaissait, seules les cartes et les QR codes seraient touches.",
            lien: null,
        },
        {
            id: "hermes",
            nom: "Hermes (sur tes machines)",
            categorie: "Outils internes",
            icone: "🤖",
            role:
                "L'assistant qui travaille sur tout ca : il developpe et deploie le site, lit la base pour te faire des " +
                "comptes rendus, envoie les alertes d'inscription et surveille les seuils.",
            pourquoi_compte: "C'est ton installation sur Gaia et Fedora, pas un service loue.",
            cout: "Ton materiel (electricite)",
            detail:
                "Ce n'est pas un service de Wikiaction : il tourne chez toi et n'est pas public. S'il s'arrete, le site " +
                "continue de fonctionner — tu perds seulement les alertes et les mises a jour automatiques.",
            lien: null,
        },
    ],
    flux: [
        { de: "Visiteur", vers: "Cloudflare", quoi: "Demande une page : Cloudflare repond avec un fichier deja pret (site statique)." },
        { de: "Visiteur", vers: "Railway", quoi: "Des qu'il agit (s'inscrire, s'engager, creer un projet), la page appelle l'API : elle lit et ecrit dans la base." },
        { de: "Railway", vers: "Brevo", quoi: "Pour chaque action qui doit prevenir quelqu'un, l'API demande a Brevo d'envoyer le courriel." },
        { de: "Brevo", vers: "Boites des membres", quoi: "Le courriel part depuis noreply@wikiaction.org vers l'adresse du membre." },
        { de: "Vers toi", vers: "Cloudflare", quoi: "Quelqu'un ecrit a contact@ ou privacy@ : Cloudflare recoit et transfere vers andre.michelet@protonmail.com." },
        { de: "Toi (ou Hermes)", vers: "GitHub", quoi: "Une modification du code est envoyee dans le depot." },
        { de: "GitHub", vers: "Railway", quoi: "Detecte la modification de l'API et reconstruit le backend tout seul." },
        { de: "GitHub", vers: "Cloudflare", quoi: "Le site, lui, est publie par une commande (wrangler) — pas automatiquement." },
    ],
    si_tombe: [
        { service: "Cloudflare", consequence: "Le domaine ne repond plus : site inaccessible et courrier entrant perdu. C'est la panne la plus visible." },
        { service: "Railway", consequence: "Le site s'affiche encore, mais plus aucune action ne marche (inscription, projet, engagement) : l'API et la base sont la." },
        { service: "Brevo", consequence: "Plus aucun courriel : ni codes de connexion, ni confirmations, ni alertes." },
        { service: "GitHub", consequence: "Rien ne casse en ligne — mais plus aucune mise a jour possible, et l'historique du code devient inaccessible." },
        { service: "Hover / domaine", consequence: "Le plus grave : si khawa.org n'est pas renouvelle avant le 14 novembre 2026, le domaine tombe et tout le reste devient sans objet." },
    ],
    couts: {
        gratuits: ["Cloudflare (DNS, hebergement, courrier entrant)", "GitHub (3 depots prives)", "Brevo (300 courriels/jour)", "CDN des bibliotheques"],
        payants: ["Noms de domaine (renouvellement annuel, chez Hover)", "Railway (backend + base, a l'usage)"],
        note:
            "Aucun service payant n'est facture par Wikiaction lui-meme : les seuls frais sont l'infrastructure " +
            "(domaines + Railway). Les montants exacts se lisent dans l'espace de facturation de Hover et de Railway.",
    },
};

function stack(req, res) {
    res.json(STACK);
}

module.exports = { stack };

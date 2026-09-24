// Wikiaction — planificateur de maintien en vie et de vidage de la file d'emails.
//
// POURQUOI CE WORKER EXISTE
//  1. Maintien en vie : Railway endort le backend apres ~5 min sans trafic, et le premier
//     visiteur suivant recoit une erreur 522 de Cloudflare. Un appel toutes les 3 minutes
//     supprime cette panne — c'est le mode de defaillance n°1 d'un site a faible trafic.
//  2. Vidage des courriels : la file (plafond quotidien + etalement) a besoin d'un
//     declencheur regulier. Le planificateur interne de Hermes ne tourne pas, et aucun
//     service n'appelait le cron existant du backend.
//
// Cout : quelques centaines d'invocations par jour, tres en dessous du palier gratuit.

const BACKEND = "https://wikiaction-backend-production.up.railway.app";

async function tic(env) {
    const resultat = { moment: new Date().toISOString() };

    try {
        const sante = await fetch(BACKEND + "/health", { headers: { "x-keepalive": "cron" } });
        resultat.sante = sante.status;
        const corps = await sante.json();
        resultat.uptime = corps.uptime;
        resultat.pings = corps.keepalive_pings;
    } catch (e) {
        resultat.sante = "erreur: " + e.message;
    }

    try {
        const vidage = await fetch(BACKEND + "/cronjob/flushEmails", {
            method: "POST",
            headers: { "x-admin-key": env.ADMIN_KEY, "Content-Type": "application/json" },
        });
        resultat.vidage = vidage.status;
        const corps = await vidage.json();
        resultat.courriels = {
            envoyes: corps.sent,
            echecs: corps.failed,
            envoyesAujourdhui: corps.dailySent,
            plafond: corps.cap,
            enAttente: corps.remaining,
            raison: corps.reason,
        };
    } catch (e) {
        resultat.vidage = "erreur: " + e.message;
    }

    return resultat;
}

export default {
    async scheduled(event, env, ctx) {
        ctx.waitUntil(
            tic(env).then((r) => console.log("keepalive " + JSON.stringify(r)))
        );
    },

    // Appel manuel de verification : exige la cle d'administration, sinon 404.
    async fetch(request, env) {
        const url = new URL(request.url);
        const cle = url.searchParams.get("key") || request.headers.get("x-admin-key") || "";
        if (!env.ADMIN_KEY || cle !== env.ADMIN_KEY) {
            return new Response("Not found", { status: 404 });
        }
        const r = await tic(env);
        return new Response(JSON.stringify(r, null, 1), {
            headers: { "content-type": "application/json; charset=utf-8" },
        });
    },
};

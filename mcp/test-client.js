#!/usr/bin/env node
// Client MCP de test : lance le serveur, parle JSON-RPC et vérifie les réponses.
const { spawn } = require("child_process");

const srv = spawn(process.execPath, [__dirname + "/wikiaction-mcp.js"], { stdio: ["pipe", "pipe", "inherit"] });
let tampon = "";
const attentes = new Map();

srv.stdout.setEncoding("utf8");
srv.stdout.on("data", (b) => {
    tampon += b;
    let i;
    while ((i = tampon.indexOf("\n")) >= 0) {
        const ligne = tampon.slice(0, i).trim();
        tampon = tampon.slice(i + 1);
        if (!ligne) continue;
        const msg = JSON.parse(ligne);
        if (attentes.has(msg.id)) { attentes.get(msg.id)(msg); attentes.delete(msg.id); }
    }
});

let prochain = 1;
function appel(method, params) {
    const id = prochain++;
    return new Promise((resolve, reject) => {
        attentes.set(id, resolve);
        srv.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
        setTimeout(() => reject(new Error("pas de réponse pour " + method)), 30000);
    });
}

(async () => {
    const init = await appel("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    console.log("initialize :", init.result.serverInfo.name, init.result.protocolVersion);

    const liste = await appel("tools/list", {});
    console.log("outils :", liste.result.tools.map((t) => t.name).join(", "));

    const projets = await appel("tools/call", { name: "wikiaction_lister_projets", arguments: { limite: 3 } });
    const pj = JSON.parse(projets.result.content[0].text);
    console.log("lister_projets :", pj.total_avant_limite, "projets, ex.", pj.projets.map((p) => p.titre.slice(0, 40) + " (" + p.engage + "/" + p.seuil + ")"));

    const recherche = await appel("tools/call", { name: "wikiaction_chercher_actions", arguments: { recherche: "traduire", limite: 3 } });
    const ra = JSON.parse(recherche.result.content[0].text);
    console.log("chercher_actions:", ra.total_avant_limite, "actions, ex.", ra.actions.map((a) => a.titre.slice(0, 45) + " [" + a.politiqueAgents + "]"));

    const id = pj.projets[0].id;
    const lire = await appel("tools/call", { name: "wikiaction_lire_projet", arguments: { idProjet: id } });
    const lp = JSON.parse(lire.result.content[0].text);
    console.log("lire_projet    :", lp.titre.slice(0, 50), "|", lp.actions.length, "actions | avancement:", JSON.stringify(lp.avancement));

    const av = await appel("tools/call", { name: "wikiaction_avancement_projet", arguments: { idProjet: id } });
    console.log("avancement     :", av.result.content[0].text.replace(/\s+/g, " "));

    const faux = await appel("tools/call", { name: "wikiaction_lire_projet", arguments: { idProjet: "pas-un-uuid" } });
    console.log("cas d'erreur   :", faux.result.isError === true ? "erreur propre ✓" : "PAS D'ERREUR ✗", "-", faux.result.content[0].text.slice(0, 80));

    srv.stdin.end();
    process.exit(0);
})().catch((e) => { console.error("ECHEC :", e.message); srv.kill(); process.exit(1); });

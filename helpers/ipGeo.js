"use strict";

// Localisation des adresses IP vues dans LoginEvents.
// Deux services gratuits sans cle : ipwho.is (HTTPS) puis ip-api.com (francais).
// Le resultat est mis en cache dans la table IpGeo : on n'interroge le service
// qu'une fois par adresse.

const PRIVE = [
    /^10\./, /^127\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./,
    /^::1$/, /^fc/i, /^fd/i, /^fe80/i, /^0\.0\.0\.0$/,
];

function normaliser(ip) {
    const s = String(ip || "").trim();
    // adresse IPv4 encapsulee dans IPv6 (::ffff:1.2.3.4)
    return s.replace(/^::ffff:/i, "");
}

function estLocale(ip) {
    const s = normaliser(ip);
    if (!s) return true;
    return PRIVE.some((m) => m.test(s));
}

async function avecDelai(url, ms) {
    const ctrl = new AbortController();
    const minuteur = setTimeout(() => ctrl.abort(), ms);
    try {
        const r = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "wikiaction-admin" } });
        if (!r.ok) throw new Error("http " + r.status);
        return await r.json();
    } finally {
        clearTimeout(minuteur);
    }
}

async function interrogerServices(ip) {
    // 1. ipwho.is (HTTPS)
    try {
        const d = await avecDelai("https://ipwho.is/" + encodeURIComponent(ip), 6000);
        if (d && d.success && (d.city || d.country)) {
            return {
                ville: d.city || null,
                region: d.region || null,
                pays: d.country || null,
                paysCode: d.country_code || null,
                source: "ipwho.is",
            };
        }
    } catch (e) { /* on essaie le suivant */ }
    // 2. ip-api.com (francais, http)
    try {
        const d = await avecDelai("http://ip-api.com/json/" + encodeURIComponent(ip) + "?lang=fr&fields=status,city,regionName,country,countryCode", 6000);
        if (d && d.status === "success") {
            return {
                ville: d.city || null,
                region: d.regionName || null,
                pays: d.country || null,
                paysCode: d.countryCode || null,
                source: "ip-api.com",
            };
        }
    } catch (e) { /* rien de plus a faire */ }
    return null;
}

// Renvoie une carte { ip: {ville, region, pays, local, inconnue} }.
// Ne resout au maximum que `maximum` adresses par appel, pour rester rapide.
async function carte(sequelize, ips, maximum) {
    const liste = [...new Set(ips.map(normaliser).filter(Boolean))];
    const resultat = {};
    const aResoudre = [];
    const limite = maximum || 15;

    liste.forEach((ip) => {
        if (estLocale(ip)) {
            resultat[ip] = { local: true, ville: "Réseau local", region: null, pays: null };
        }
    });

    const publiques = liste.filter((ip) => !estLocale(ip));
    if (publiques.length) {
        const connues = await sequelize.query(
            'select ip, ville, region, pays from "IpGeo" where ip in (:ips)',
            { replacements: { ips: publiques }, type: "SELECT" }
        );
        connues.forEach((l) => {
            resultat[l.ip] = { local: false, ville: l.ville, region: l.region, pays: l.pays };
        });
        publiques.filter((ip) => !resultat[ip]).forEach((ip) => aResoudre.push(ip));
    }

    for (const ip of aResoudre.slice(0, limite)) {
        const g = await interrogerServices(ip);
        if (g) {
            await sequelize.query(
                `insert into "IpGeo" (ip, ville, region, pays, "paysCode", local, source, resolue_le)
                 values (:ip, :ville, :region, :pays, :paysCode, false, :source, now())
                 on conflict (ip) do update set ville = :ville, region = :region, pays = :pays,
                     "paysCode" = :paysCode, source = :source, resolue_le = now()`,
                {
                    replacements: {
                        ip, ville: g.ville, region: g.region, pays: g.pays,
                        paysCode: g.paysCode, source: g.source,
                    },
                    type: "INSERT",
                }
            );
            resultat[ip] = { local: false, ville: g.ville, region: g.region, pays: g.pays };
        } else {
            resultat[ip] = { local: false, ville: null, region: null, pays: null, inconnue: true };
        }
    }
    aResoudre.slice(limite).forEach((ip) => {
        resultat[ip] = { local: false, ville: null, region: null, pays: null, inconnue: true };
    });

    return resultat;
}

module.exports = { carte, estLocale, normaliser };
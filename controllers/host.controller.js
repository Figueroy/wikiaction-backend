"use strict";

// Diagnostic de l'hote qui execute le backend : c'est Railway qui loue cette
// machine, donc les limites du conteneur renseignent sur l'offre souscrite.
// Aucune valeur sensible n'est renvoyee (pas de jeton, pas d'identifiant secret).

const fs = require("fs");
const os = require("os");

function lire(chemin) {
    try {
        return fs.readFileSync(chemin, "utf8").trim();
    } catch (e) {
        return null;
    }
}

function octets(valeur) {
    const n = Number(valeur);
    return Number.isFinite(n) && n > 0 && n < 9007199254740991 ? n : null;
}

function giga(valeur) {
    const n = octets(valeur);
    return n ? Math.round((n / 1024 / 1024 / 1024) * 100) / 100 : null;
}

function disque() {
    try {
        const s = fs.statfsSync("/");
        return {
            total_go: Math.round((s.blocks * s.bsize) / 1024 / 1024 / 1024),
            libre_go: Math.round((s.bavail * s.bsize) / 1024 / 1024 / 1024),
        };
    } catch (e) {
        return null;
    }
}

function hostInfo(req, res) {
    // cgroup v2 puis v1 : la limite reelle du conteneur
    const limiteV2 = lire("/sys/fs/cgroup/memory.max");
    const limiteV1 = lire("/sys/fs/cgroup/memory/memory.limit_in_bytes");
    const cpuMaxV2 = lire("/sys/fs/cgroup/cpu.max");        // "quota periode"
    const quotaV1 = lire("/sys/fs/cgroup/cpu/cpu.cfs_quota_us");
    const periodeV1 = lire("/sys/fs/cgroup/cpu/cpu.cfs_period_us");

    let cpu_limite = null;
    if (cpuMaxV2 && cpuMaxV2 !== "max") {
        const [q, p] = cpuMaxV2.split(/\s+/);
        if (Number(q) > 0 && Number(p) > 0) cpu_limite = Math.round((Number(q) / Number(p)) * 100) / 100;
    } else if (quotaV1 && periodeV1 && Number(quotaV1) > 0 && Number(periodeV1) > 0) {
        cpu_limite = Math.round((Number(quotaV1) / Number(periodeV1)) * 100) / 100;
    }

    const railway = {};
    Object.keys(process.env)
        .filter((k) => k.startsWith("RAILWAY_"))
        .sort()
        .forEach((k) => {
            const v = process.env[k] || "";
            // on masque tout ce qui ressemble a un identifiant long
            railway[k] = /^https?:/.test(v) ? v : v.length > 40 ? "(masque)" : v;
        });

    res.json({
        lu_le: new Date().toISOString(),
        noeud: process.version,
        conteneur: {
            memoire_limite_go: giga(limiteV2 && limiteV2 !== "max" ? limiteV2 : limiteV1),
            memoire_limite_brut: limiteV2 && limiteV2 !== "max" ? limiteV2 : limiteV1,
            cpu_limite: cpu_limite,
            disque: disque(),
        },
        machine_vue: {
            cpu: os.cpus().length,
            memoire_totale_go: Math.round((os.totalmem() / 1024 / 1024 / 1024) * 100) / 100,
            memoire_libre_go: Math.round((os.freemem() / 1024 / 1024 / 1024) * 100) / 100,
            plateforme: os.platform() + " " + os.release(),
        },
        processus: {
            memoire_utilisee_mo: Math.round(process.memoryUsage().rss / 1024 / 1024),
            depuis_s: Math.round(process.uptime()),
        },
        railway: railway,
    });
}

module.exports = { hostInfo };

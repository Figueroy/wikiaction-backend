#!/usr/bin/env node
// translate_batch1.js — Translate batch 1 (8 international Wikiaction projects) into 4 target languages
// Uses Google Translate unofficial API for translations; updates via localhost:4000 API.

const http = require("http");
const https = require("https");
const jwt = require("jsonwebtoken");

const API_BASE = "http://localhost:4000";
const JWT_SECRET = "wikiaction-secret-key-2025";

// Project IDs and their original languages
const PROJECTS = [
  { id: "dc0a2ca3-4d0b-4317-969c-658c6bb7f085", origLang: "fr", name: "FR Couchsurfing" },
  { id: "45df0c49-e1c3-47c1-aa3a-0757a3426301", origLang: "en", name: "EN Corridors" },
  { id: "88cedf6d-b93e-4e7a-95e8-ff0c5d5e97ad", origLang: "es", name: "ES Corredores" },
  { id: "b9cc9085-4e40-4f9d-bcf6-90b95c4721f6", origLang: "it", name: "IT Corridoi" },
  { id: "45a4aa77-7986-4680-bc5e-a5f7aeccc985", origLang: "en", name: "Film Library" },
  { id: "423173d1-b018-418d-ab14-637b43c0d6e7", origLang: "en", name: "Nextcloud" },
  { id: "dd1b911f-9965-44aa-94a8-cfc67f1e1610", origLang: "en", name: "Free Dating" },
  { id: "d1420b59-a5f9-4264-af3c-192738ae7a14", origLang: "en", name: "Free AI" },
];

const ALL_LANGS = ["en", "fr", "es", "it", "hi"];
const LANG_NAMES = { en: "English", fr: "French", es: "Spanish", it: "Italian", hi: "Hindi" };
const GT_CODES = { en: "en", fr: "fr", es: "es", it: "it", hi: "hi" };

function targetLangs(origLang) {
  return ALL_LANGS.filter(l => l !== origLang);
}

function apiRequest(method, path, body, authToken) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, API_BASE);
    const options = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers: {
        "Content-Type": "application/json",
        "Authorization": "Bearer " + authToken
      }
    };
    const req = http.request(options, (res) => {
      let data = "";
      res.on("data", chunk => data += chunk);
      res.on("end", () => {
        try {
          const json = JSON.parse(data);
          resolve({ status: res.statusCode, data: json });
        } catch (e) {
          resolve({ status: res.statusCode, data: data });
        }
      });
    });
    req.on("error", reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

function generateToken() {
  return jwt.sign(
    { id: 1, email: "andre.michelet@gmail.com" },
    JWT_SECRET,
    { expiresIn: "24h" }
  );
}

function googleTranslate(text, fromLang, toLang) {
  return new Promise((resolve, reject) => {
    if (!text || text.trim().length === 0) {
      resolve("");
      return;
    }
    const encoded = encodeURIComponent(text);
    const url = "https://translate.googleapis.com/translate_a/single?client=gtx&sl=" +
      GT_CODES[fromLang] + "&tl=" + GT_CODES[toLang] + "&dt=t&q=" + encoded;

    https.get(url, (res) => {
      let data = "";
      res.on("data", chunk => data += chunk);
      res.on("end", () => {
        try {
          const parsed = JSON.parse(data);
          if (parsed && parsed[0] && Array.isArray(parsed[0])) {
            const translated = parsed[0].map(seg => seg[0]).join("");
            resolve(translated);
          } else {
            console.warn("  [warn] Unexpected translate response:", JSON.stringify(parsed).slice(0, 100));
            resolve(text);
          }
        } catch (e) {
          console.error("  Parse error for:", text.slice(0, 60), e.message);
          resolve(text);
        }
      });
    }).on("error", (e) => {
      console.error("  HTTP error:", e.message);
      resolve(text);
    });
  });
}

// Translate a batch of texts with delay between each
async function translateBatch(texts, fromLang, toLang) {
  const results = [];
  for (let i = 0; i < texts.length; i++) {
    const text = texts[i];
    if (!text || text.trim().length === 0) {
      results.push("");
      continue;
    }
    const translated = await googleTranslate(text, fromLang, toLang);
    results.push(translated);
    if (i < texts.length - 1) {
      await new Promise(r => setTimeout(r, 200));
    }
    if ((i + 1) % 20 === 0) {
      process.stdout.write(" [" + (i + 1) + "/" + texts.length + "] ");
    }
  }
  return results;
}

async function processProject(project, authToken) {
  const { id, origLang, name } = project;
  const tl = targetLangs(origLang);

  console.log("\n=== " + name + " (" + id.slice(0, 8) + "...) [" + origLang.toUpperCase() + " -> " + tl.join(",") + "] ===");

  // 1. Fetch project
  const readRes = await apiRequest("GET", "/project/readOneProjectById/" + id, null, authToken);
  if (readRes.status !== 200 || !readRes.data.project) {
    console.error("  ERROR fetching project:", JSON.stringify(readRes.data).slice(0, 200));
    return { id, success: false, error: "fetch failed" };
  }

  const proj = readRes.data.project;
  const actions = proj.Actions || [];
  console.log("  Title: \"" + proj.title.slice(0, 80) + "...\"");
  console.log("  Actions: " + actions.length + " | existing translations: " + Object.keys(proj.translations || {}).length + " langs");

  // Check if already fully translated
  if (Object.keys(proj.translations || {}).length >= 4) {
    const allActionsTranslated = actions.every(a => Object.keys(a.translations || {}).length >= 4);
    if (allActionsTranslated) {
      console.log("  SKIP: already fully translated.");
      return { id, success: true, skipped: true };
    }
  }

  // 2. Collect all texts to translate
  const projectFields = ["title", "description", "solution", "mobilization"];
  let allTexts = [];
  let textMap = [];

  for (const field of projectFields) {
    allTexts.push(proj[field] || "");
    textMap.push({ type: "project", field });
  }

  for (let i = 0; i < actions.length; i++) {
    const a = actions[i];
    allTexts.push(a.title || "");
    textMap.push({ type: "action", idx: i, field: "title" });
    allTexts.push(a.contains || "");
    textMap.push({ type: "action", idx: i, field: "contains" });
  }

  console.log("  Total texts to translate: " + allTexts.length +
    " (" + projectFields.length + " project + " + (actions.length * 2) + " actions)");

  // 3. Build translations for each target language
  const projectTranslations = {};
  const actionTranslations = actions.map(() => ({}));

  for (const lang of tl) {
    console.log("  Translating to " + LANG_NAMES[lang] + " (" + lang + ")...");
    const translatedTexts = await translateBatch(allTexts, origLang, lang);

    let textIdx = 0;

    // Project fields
    const projTrans = {};
    for (const field of projectFields) {
      projTrans[field] = translatedTexts[textIdx++];
    }
    projectTranslations[lang] = projTrans;

    // Action fields
    for (let i = 0; i < actions.length; i++) {
      if (!actionTranslations[i][lang]) actionTranslations[i][lang] = {};
      actionTranslations[i][lang].title = translatedTexts[textIdx++];
      actionTranslations[i][lang].contains = translatedTexts[textIdx++];
    }

    console.log("    Done " + lang + " (" + allTexts.length + " texts)");
    // Brief pause between languages
    await new Promise(r => setTimeout(r, 500));
  }

  // 4. Update project via API
  console.log("  Sending update to API...");

  const updateBody = {
    title: proj.title,
    description: proj.description,
    solution: proj.solution,
    mobilization: proj.mobilization,
    translations: projectTranslations,
    actions: actions.map((a, i) => ({
      id: a.id,
      translations: actionTranslations[i]
    }))
  };

  const updateRes = await apiRequest("POST", "/project/updateProject/" + id, updateBody, authToken);
  if (updateRes.status === 200) {
    console.log("  ✅ UPDATED! (" + Object.keys(projectTranslations).length + " project langs, " + actions.length + " actions)");
    return { id, success: true };
  } else {
    console.error("  ❌ Update failed (" + updateRes.status + "): " + JSON.stringify(updateRes.data).slice(0, 300));
    return { id, success: false, error: updateRes.data.message || JSON.stringify(updateRes.data) };
  }
}

async function main() {
  console.log("╔══════════════════════════════════════════╗");
  console.log("║  Wikiaction Batch 1 Translation Script  ║");
  console.log("║  8 projects → 4 languages each          ║");
  console.log("╚══════════════════════════════════════════╝\n");

  const authToken = generateToken();
  console.log("JWT Token generated: " + authToken.slice(0, 30) + "...\n");

  const results = [];
  const startTime = Date.now();

  for (let i = 0; i < PROJECTS.length; i++) {
    const proj = PROJECTS[i];
    console.log("\n[" + (i + 1) + "/" + PROJECTS.length + "] Processing " + proj.name + "...");
    const result = await processProject(proj, authToken);
    results.push(result);
    // Pause between projects
    if (i < PROJECTS.length - 1) {
      await new Promise(r => setTimeout(r, 1000));
    }
  }

  const elapsed = ((Date.now() - startTime) / 1000 / 60).toFixed(1);

  console.log("\n╔══════════════════════════════════════════╗");
  console.log("║  BATCH 1 TRANSLATION COMPLETE           ║");
  console.log("╚══════════════════════════════════════════╝");
  console.log("Time elapsed: " + elapsed + " minutes\n");

  let success = 0, skipped = 0, failed = 0;
  for (const r of results) {
    if (r.skipped) skipped++;
    else if (r.success) success++;
    else failed++;
  }
  console.log("Results: " + success + " updated | " + skipped + " skipped | " + failed + " failed");

  if (failed > 0) {
    console.log("\nFailed projects:");
    results.filter(r => !r.success && !r.skipped).forEach(r =>
      console.log("  " + r.id + ": " + r.error)
    );
  }

  process.exit(failed > 0 ? 1 : 0);
}

main().catch(err => {
  console.error("FATAL ERROR:", err);
  process.exit(1);
});
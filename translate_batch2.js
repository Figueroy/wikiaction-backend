#!/usr/bin/env node
/**
 * Batch 2 Translation Script — Wikiaction Global Projects (environnement/causes)
 * Translates project fields + actions into FR, ES, IT, HI
 * Uses Google Translate free endpoint for translations
 * Updates projects via local API (localhost:4000)
 */

const jwt = require('jsonwebtoken');

// ============ CONFIG ============
const API_BASE = 'http://localhost:4000';
const JWT_SECRET = 'wikiaction-secret-key-2025';
const JWT_PAYLOAD = { id: 1, username: 'André Michelet', email: 'andre.michelet@gmail.com' };
const TOKEN = jwt.sign(JWT_PAYLOAD, JWT_SECRET, { expiresIn: '30d' });

const TARGET_LANGS = ['fr', 'es', 'it', 'hi'];

// Project IDs for Batch 2
const PROJECT_IDS = [
  '5b262025-d2fd-4215-bb12-dd8bb6fae8e3',  // Free Carpooling
  '969c2774-f044-4f7e-89d6-7fee96a79198',  // Wikiaction Global Platform
  '228f7871-5749-4f66-9076-843f6714385d',  // Wikiaction Beta
  '98f98982-15cc-49cc-baae-c8af467388fe',  // Global Library of Free Knowledge
  'c5f258e5-ae7f-4027-bfff-0be3633a1c65',  // Global Reforestation
  'e2139cf8-66b8-4ac9-9c89-79ef37baf853',  // Global Seed Bank Network
  '7f3a3304-5801-4ef4-a6ff-f89b3e5e5c67',  // Living Archives
  '8a1d715d-fc0f-467e-9069-f9119f30ff5a',  // Citizen Climate Observatory
];

// ============ HELPERS ============

/** Delay helper for rate limiting */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/** Translate a single text via Google Translate */
async function translateText(text, targetLang) {
  if (!text || text.trim().length === 0) return '';
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=${targetLang}&dt=t&q=${encodeURIComponent(text)}`;
  try {
    const resp = await fetch(url);
    const data = await resp.json();
    if (data && data[0] && Array.isArray(data[0])) {
      return data[0].map(seg => seg[0]).join('');
    }
    return text;
  } catch (e) {
    console.error(`  ❌ Translation failed for ${targetLang}: ${e.message}`);
    return text;
  }
}

// ============ MAIN ============

async function main() {
  console.log('=== Wikiaction Batch 2 Translation ===');
  console.log(`Projects: ${PROJECT_IDS.length}`);
  console.log(`Languages: ${TARGET_LANGS.join(', ')}`);
  console.log('');

  let totalSuccess = 0;
  let totalFailed = 0;

  for (let pidx = 0; pidx < PROJECT_IDS.length; pidx++) {
    const projectId = PROJECT_IDS[pidx];
    console.log(`[${pidx + 1}/${PROJECT_IDS.length}] Processing project: ${projectId}`);

    try {
      // --- 1. FETCH project ---
      const fetchResp = await fetch(`${API_BASE}/project/readOneProjectById/${projectId}`);
      if (!fetchResp.ok) {
        console.log(`  ⚠️  Failed to fetch project (${fetchResp.status}), skipping`);
        totalFailed++;
        continue;
      }
      const fetchData = await fetchResp.json();
      const project = fetchData.project;
      const actions = project.Actions || [];

      console.log(`  Title: "${project.title.substring(0, 60)}..."`);
      console.log(`  Actions: ${actions.length}`);

      // --- 2. Build project translations JSONB (preserve existing) ---
      const projectTranslations = (typeof project.translations === 'object' && project.translations && !Array.isArray(project.translations)) ? { ...project.translations } : {};
      if (!projectTranslations['en']) {
        projectTranslations['en'] = {
          title: project.title || '',
          description: project.description || '',
          solution: project.solution || '',
          mobilization: project.mobilization || '',
        };
      }

      // --- Build action translations map (preserve existing) ---
      const actionTranslationsMap = {};
      for (const action of actions) {
        const existing = (typeof action.translations === 'object' && action.translations && !Array.isArray(action.translations)) ? { ...action.translations } : {};
        if (!existing['en']) {
          existing['en'] = {
            title: action.title || '',
            contains: action.contains || '',
          };
        }
        actionTranslationsMap[action.id] = existing;
      }

      // --- 3. Translate for each target language ---
      for (const lang of TARGET_LANGS) {
        console.log(`  Translating to ${lang}...`);

        // Translate project fields (title, description, solution, mobilization)
        const fields = [project.title, project.description, project.solution, project.mobilization];
        const translatedFields = [];
        for (let i = 0; i < fields.length; i++) {
          const f = fields[i];
          if (f && f.trim().length > 0) {
            if (i > 0) await sleep(120);
            translatedFields.push(await translateText(f, lang));
          } else {
            translatedFields.push('');
          }
        }

        projectTranslations[lang] = {
          title: translatedFields[0],
          description: translatedFields[1],
          solution: translatedFields[2],
          mobilization: translatedFields[3],
        };

        // Translate action titles + contains
        for (const action of actions) {
          const entry = actionTranslationsMap[action.id];
          if (!entry[lang]) entry[lang] = {};

          if (action.title && action.title.trim().length > 0) {
            await sleep(120);
            entry[lang].title = await translateText(action.title, lang);
          }
          if (action.contains && action.contains.trim().length > 0) {
            await sleep(120);
            entry[lang].contains = await translateText(action.contains, lang);
          }
        }
      }

      // --- 4. Prepare update payload ---
      const updatePayload = {
        title: project.title,
        description: project.description,
        solution: project.solution,
        mobilization: project.mobilization,
        start: project.start,
        end: project.end,
        scope: project.scope,
        collection: project.collection,
        location: project.location,
        translations: projectTranslations,
        actions: actions.map(a => ({
          id: a.id,
          title: a.title,
          contains: a.contains,
          peopleNeeded: a.peopleNeeded,
          actionType: a.actionType,
          actionLocation: a.actionLocation,
          actionAddress: a.actionAddress,
          actionDays: a.actionDays,
          start: a.start,
          end: a.end,
          actB4Threshold: a.actB4Threshold,
          actionDependance: a.actionDependance,
          deadlineValue: a.deadlineValue || 0,
          deadlineUnit: a.deadlineUnit || 'days',
          workDurationValue: a.workDurationValue || 0,
          workDurationUnit: a.workDurationUnit || 'days',
          allowExtraSigners: a.allowExtraSigners,
          tags: a.tags || [],
          isPaid: a.isPaid,
          payDescription: a.payDescription,
          translations: actionTranslationsMap[a.id],
        })),
      };

      // --- 5. UPDATE project ---
      const updateResp = await fetch(`${API_BASE}/project/updateProject/${projectId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${TOKEN}`,
        },
        body: JSON.stringify(updatePayload),
      });

      if (updateResp.ok) {
        console.log(`  ✅ Project updated with ${TARGET_LANGS.join('/')} translations`);
        totalSuccess++;
      } else {
        const errText = await updateResp.text();
        console.log(`  ❌ Update failed (${updateResp.status}): ${errText.substring(0, 300)}`);
        totalFailed++;
      }

    } catch (e) {
      console.log(`  ❌ Error processing project: ${e.message}`);
      totalFailed++;
    }

    console.log('');
  }

  console.log('=== DONE ===');
  console.log(`Success: ${totalSuccess}/${PROJECT_IDS.length}`);
  console.log(`Failed: ${totalFailed}/${PROJECT_IDS.length}`);
}

main().catch(e => {
  console.error('Fatal error:', e.message);
  process.exit(1);
});
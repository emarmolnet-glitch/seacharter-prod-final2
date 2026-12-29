#!/usr/bin/env node
/**
 * scripts/sync-fr-translations.mjs
 * SeaCharter Core PRO - Definitive Static French Synchronization & Build Script
 *
 * Compiles and synchronizes:
 *   - src/i18n/frDict.mjs
 *   - src/i18n/frRuntimeData.mjs
 *   - public/js_translations/fr.js
 *   - dist/js_translations/fr.js
 *   - dist/public/js_translations/fr.js
 *   - dist/src/i18n/frDict.mjs
 *   - dist/src/i18n/frRuntimeData.mjs
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const SRC_FR_DICT = path.join(REPO_ROOT, 'src/i18n/frDict.mjs');
const SRC_FR_RUNTIME = path.join(REPO_ROOT, 'src/i18n/frRuntimeData.mjs');
const PUBLIC_FR_JS = path.join(REPO_ROOT, 'public/js_translations/fr.js');

export async function syncFrTranslations() {
  if (!existsSync(SRC_FR_DICT)) {
    throw new Error(`Missing ${SRC_FR_DICT}`);
  }
  if (!existsSync(SRC_FR_RUNTIME)) {
    throw new Error(`Missing ${SRC_FR_RUNTIME}`);
  }

  const { FR_DICT } = await import(SRC_FR_DICT);
  const frDictCount = Object.keys(FR_DICT).length;

  // 1. Generate / Synchronize public/js_translations/fr.js
  const publicDir = path.dirname(PUBLIC_FR_JS);
  if (!existsSync(publicDir)) {
    mkdirSync(publicDir, { recursive: true });
  }

  const jsContent = `/**
 * SeaCharter Core PRO - Native Static French Dictionary
 * Auto-generated and synchronized by scripts/sync-fr-translations.mjs
 */
(function (root) {
  var dict = ${JSON.stringify(FR_DICT, null, 2)};

  if (typeof window !== 'undefined') {
    window.SEACHARTER_FR_DICT = dict;
    window.__SEACHARTER_FR_DICT__ = dict;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.SEACHARTER_FR_DICT = dict;
    globalThis.__SEACHARTER_FR_DICT__ = dict;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = dict;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
`;

  writeFileSync(PUBLIC_FR_JS, jsContent, 'utf8');
  console.log(`[i18n:fr:sync] Wrote ${frDictCount} keys to ${PUBLIC_FR_JS}`);

  // 2. Synchronize dist/ targets if dist/ exists
  const distRoot = path.join(REPO_ROOT, 'dist');
  if (existsSync(distRoot)) {
    const distTargets = [
      { path: path.join(distRoot, 'js_translations/fr.js'), content: jsContent },
      { path: path.join(distRoot, 'public/js_translations/fr.js'), content: jsContent },
      { path: path.join(distRoot, 'src/i18n/frDict.mjs'), content: readFileSync(SRC_FR_DICT, 'utf8') },
      { path: path.join(distRoot, 'src/i18n/frRuntimeData.mjs'), content: readFileSync(SRC_FR_RUNTIME, 'utf8') },
    ];

    for (const target of distTargets) {
      const parentDir = path.dirname(target.path);
      if (!existsSync(parentDir)) {
        mkdirSync(parentDir, { recursive: true });
      }
      writeFileSync(target.path, target.content, 'utf8');
      console.log(`[i18n:fr:sync]   -> ${target.path}`);
    }
  }

  console.log('[i18n:fr:sync] Synchronization to dist/ and public/ completed successfully.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  syncFrTranslations().catch(err => {
    console.error('[i18n:fr:sync] Error:', err);
    process.exit(1);
  });
}

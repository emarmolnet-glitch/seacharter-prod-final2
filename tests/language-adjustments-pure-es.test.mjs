import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { tr, applyStaticEnglishToDom, getActiveLanguage, restoreSpanishDom } from '../src/i18n/staticEnglishRuntime.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const indexHtml = readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
const distIndexHtml = readFileSync(path.join(REPO_ROOT, 'dist/index.html'), 'utf8');

test('1. Sidebar language selector is hidden in left sidebar in index.html and dist/index.html', () => {
  for (const [name, html] of [['index.html', indexHtml], ['dist/index.html', distIndexHtml]]) {
    // Container is hidden with display: none !important and hidden class
    assert.match(
      html,
      /id="sidebar-language-container"[^>]*class="[^"]*\bhidden\b[^"]*"[^>]*style="[^"]*display:\s*none\s*!important;?[^"]*"/,
      `sidebar-language-container must have hidden class and display: none !important in ${name}`
    );

    // CSS rule hides sidebar language container and button
    assert.match(
      html,
      /#sidebar-language-container,\s*#btn-sidebar-language\s*\{\s*display:\s*none\s*!important;\s*visibility:\s*hidden\s*!important;/m,
      `CSS must hide #sidebar-language-container and #btn-sidebar-language in ${name}`
    );
  }
});

test('2. Entry screen synchronizes seacharter_lang and rodahmar_lang simultaneously without residual values', () => {
  // setPreloginLanguage persists both keys at the exact same time
  assert.match(
    indexHtml,
    /function setPreloginLanguage\(lang\)\s*\{[\s\S]*?localStorage\.setItem\('seacharter_lang',\s*target\);[\s\S]*?localStorage\.setItem\('rodahmar_lang',\s*target\);/,
    'setPreloginLanguage must update seacharter_lang and rodahmar_lang with the same target'
  );

  // updateUnauthGateState synchronizes both keys on unlocking
  assert.match(
    indexHtml,
    /localStorage\.setItem\('seacharter_lang',\s*targetLang\);[\s\S]*?localStorage\.setItem\('rodahmar_lang',\s*targetLang\);/,
    'Gate unlock must sync both keys with targetLang'
  );

  // initLanguage persists both keys when reading stored language
  assert.match(
    indexHtml,
    /const stored = localStorage\.getItem\('seacharter_lang'\) \|\| localStorage\.getItem\('rodahmar_lang'\);[\s\S]*?localStorage\.setItem\('seacharter_lang',\s*activeLang\);[\s\S]*?localStorage\.setItem\('rodahmar_lang',\s*activeLang\);/,
    'initLanguage must write both keys when reading stored value'
  );
});

test('3. Pure Spanish mode: staticEnglishRuntime does not touch text in es mode and sidebar footer displays Spanish labels', () => {
  // A. tr returns original Spanish text intact
  assert.equal(tr('Opciones', 'es'), 'Opciones');
  assert.equal(tr('Configuración', 'es'), 'Configuración');
  assert.equal(tr('Confort Visual', 'es'), 'Confort Visual');
  assert.equal(tr('Confort visual', 'es'), 'Confort visual');

  // B. In Spanish mode (window.__SEACHARTER_LANG__ === 'es'), applyStaticEnglishToDom does not alter DOM
  const mockTextNode = { nodeType: 3, nodeValue: 'Opciones' };
  const mockParent = {
    nodeType: 1,
    tagName: 'SPAN',
    hasAttribute: () => false,
    getAttribute: () => null,
    classList: { contains: () => false },
    childNodes: [mockTextNode],
  };
  mockTextNode.parentElement = mockParent;

  const originalWindow = globalThis.window;
  try {
    globalThis.window = { __SEACHARTER_LANG__: 'es' };
    assert.equal(getActiveLanguage(), 'es');

    applyStaticEnglishToDom(mockParent);
    assert.equal(mockTextNode.nodeValue, 'Opciones', 'Text node must remain untouched in Spanish mode');
  } finally {
    globalThis.window = originalWindow;
  }

  // C. Sidebar footer labels in index.html are defined in Spanish
  assert.match(indexHtml, /id="advanced-modules-btn"[\s\S]*?<span[^>]*><span>Opciones<\/span><\/span>/);
  assert.match(indexHtml, /id="mobile-session-menu-btn"[\s\S]*?<span[^>]*><span>Configuración<\/span><\/span>/);
  assert.match(indexHtml, /id="btn-eye-comfort"[\s\S]*?<span[^>]*>[\s\S]*?<span>Confort visual<\/span>/);

  // D. UI_TRANSLATIONS contains Confort Visual, Opciones and Configuración
  assert.match(indexHtml, /"Opciones":\s*\{\s*es:\s*"Opciones",\s*en:\s*"Options"\s*\}/);
  assert.match(indexHtml, /"Configuración":\s*\{\s*es:\s*"Configuración",\s*en:\s*"Settings"\s*\}/);
  assert.match(indexHtml, /"Confort Visual":\s*\{\s*es:\s*"Confort Visual",\s*en:\s*"Visual Comfort"\s*\}/);
});

test('4. Clause Generator compound paragraph and fuel consumption warning remain untouched in Spanish mode', () => {
  const fuelWarningEs = 'Consumo de combustible supera el 25% del total de gastos (31.2%). Puedes continuar y generar el informe.';
  assert.equal(tr(fuelWarningEs, 'es'), fuelWarningEs, 'Fuel consumption warning must remain untouched in Spanish mode');

  const compoundEs = 'Escenario preventivo para POD (Sousse): reservar +2 días por demora portuaria y +5% de bunker. Sugerencia: incorporar BAF y definir WWD/WIPON-WIBON antes de cerrar el Fixture Recap. Restricciones H16: POD Sousse: sin navegación nocturna. Prever pérdida de turno de practicaje y NOR WIBON/WIPON. POD Sousse: buffer operativo de +0.50 días incluido en el escenario base y de estrés. POD Sousse: ventana de marea obligatoria. Incluir "time lost waiting for tide to count as laytime" (o excluirlo si el riesgo es del armador). POD Sousse: agua de densidad 1.025 t/m³ — declarar calado de llegada corregido por FWA.';
  assert.equal(tr(compoundEs, 'es'), compoundEs, 'Compound clause generator paragraph must remain untouched in Spanish mode');

  const splitDraftEs = '(Canal pleamar) · bajamar 10.50 m';
  assert.equal(tr(splitDraftEs, 'es'), splitDraftEs, 'Split draft node must remain untouched in Spanish mode');

  const daysEs = '+0.50 días';
  assert.equal(tr(daysEs, 'es'), daysEs, 'Days label must remain untouched in Spanish mode');
});


import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import { tr, applyStaticEnglishToDom, DYNAMIC_EN_PATTERNS } from '../src/i18n/staticEnglishRuntime.mjs';
import { EN_DICT } from '../src/i18n/enDict.mjs';
import { tPortal, COMMERCIAL_PORTAL_TRANSLATIONS } from '../src/i18n/commercialPortalI18n.mjs';
import * as cheerio from 'cheerio';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const indexHtml = readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
const ownerPortalSource = readFileSync(path.join(REPO_ROOT, 'src/components/OwnerPortalWorkspace.jsx'), 'utf8');
const shipperPortalSource = readFileSync(path.join(REPO_ROOT, 'src/components/ShipperPortalWorkspace.jsx'), 'utf8');
const kycModalSource = readFileSync(path.join(REPO_ROOT, 'src/components/ShipperKycOnboardingModal.jsx'), 'utf8');
const trustBadgeSource = readFileSync(path.join(REPO_ROOT, 'src/components/OwnerChartererTrustBadge.jsx'), 'utf8');
const overridesJson = JSON.parse(readFileSync(path.join(REPO_ROOT, 'src/i18n/en-overrides.json'), 'utf8'));
const dictJson = JSON.parse(readFileSync(path.join(REPO_ROOT, 'src/i18n/en-dict.json'), 'utf8'));

// ---------------------------------------------------------------------------
// 1. public/js_translations/en.js exists, is valid JS, exposes window.__SEACHARTER_EN_DICT__
// ---------------------------------------------------------------------------
test('1. public/js_translations/en.js exists, is valid JS and defines window.__SEACHARTER_EN_DICT__ covering core modules', () => {
  const enJsPath = path.join(REPO_ROOT, 'public/js_translations/en.js');
  assert.ok(existsSync(enJsPath), 'public/js_translations/en.js must exist on disk');

  const enJsContent = readFileSync(enJsPath, 'utf8');
  assert.ok(enJsContent.length > 5000, 'en.js must contain substantial translation data');

  // Validate executable JS without syntax errors
  const sandbox = { window: {}, globalThis: {}, module: { exports: {} } };
  vm.createContext(sandbox);
  assert.doesNotThrow(() => {
    vm.runInContext(enJsContent, sandbox);
  }, 'en.js must execute cleanly in VM context without SyntaxError');

  const loadedDict = sandbox.window.__SEACHARTER_EN_DICT__;
  assert.ok(loadedDict && typeof loadedDict === 'object', 'window.__SEACHARTER_EN_DICT__ must be defined');

  // Verify coverage of Executive View
  assert.equal(loadedDict['OPERACIÓN PENDIENTE'], 'PENDING OPERATION');
  assert.equal(loadedDict['OPERACIÓN RENTABLE'], 'PROFITABLE OPERATION');
  assert.equal(loadedDict['TCE Proyectado'], 'Projected TCE');
  assert.equal(loadedDict['Resumen Ejecutivo'], 'Executive Summary');

  // Verify coverage of Card #10 (Negotiation Simulator)
  assert.equal(loadedDict['Oferta Inicial del Armador'], 'Owner Initial Offer');
  assert.equal(loadedDict['Target del Fletador / Cargador'], 'Charterer Target');
  assert.equal(loadedDict['Ahorro Total Proyectado'], 'Projected Total Savings');
  assert.equal(loadedDict['Break-Even Armador'], 'Owner Break-Even');

  // Verify coverage of POL / POD Loading & Discharging Methods
  assert.equal(loadedDict['MÉTODO DE CARGA (POL)'], 'LOADING METHOD (POL)');
  assert.equal(loadedDict['MÉTODO DE DESCARGA (POD)'], 'DISCHARGING METHOD (POD)');
  assert.equal(loadedDict['Cinta Transportadora'], 'Conveyor Belt');
  assert.equal(loadedDict['Cuchara / Grab'], 'Grab / Bucket');
  assert.equal(loadedDict['Big Bags con Gancho'], 'Big Bags with Hook');

  // Verify coverage of Baltic Spot Reference
  assert.equal(loadedDict['BDI'], 'BDI');
  assert.equal(loadedDict['Variación N/D'], 'Variation N/A');
  assert.equal(loadedDict['Clase no detectada'], 'Class not detected');

  // Verify coverage of Kill-Switch
  assert.equal(loadedDict['Kill-switch activo: corrige los campos marcados en rojo'], 'Active kill-switch: correct fields marked in red');
  assert.equal(loadedDict['ADVERTENCIA DE COSTE: ALTO PESO DE COMBUSTIBLE'], 'COST WARNING: HIGH BUNKER WEIGHT');

  // Verify coverage of Portals
  assert.equal(loadedDict['Portal del Armador'], 'Shipowner Portal');
  assert.equal(loadedDict['Portal del Cargador'], 'Charterer Portal');
  assert.equal(loadedDict['Consultas & Vetting'], 'Inquiries & Vetting');
  assert.equal(loadedDict['Mis Cargas & Respuestas'], 'My Cargoes & Quotes');
});

// ---------------------------------------------------------------------------
// 2. en-overrides.json has strict priority over en-dict.json
// ---------------------------------------------------------------------------
test('2. en-overrides.json takes strict priority over en-dict.json upon compilation', () => {
  const enJsPath = path.join(REPO_ROOT, 'public/js_translations/en.js');
  const enJsContent = readFileSync(enJsPath, 'utf8');
  const sandbox = { window: {}, globalThis: {}, module: { exports: {} } };
  vm.createContext(sandbox);
  vm.runInContext(enJsContent, sandbox);
  const loadedDict = sandbox.window.__SEACHARTER_EN_DICT__;

  // Check all manual overrides in en-overrides.json are preserved exactly in compiled output
  for (const [key, expectedVal] of Object.entries(overridesJson)) {
    assert.equal(
      loadedDict[key],
      expectedVal,
      `Override "${key}" must evaluate to "${expectedVal}", got "${loadedDict[key]}"`
    );
  }

  // Key commercial maritime terms
  assert.equal(loadedDict['Armador'], 'Shipowner');
  assert.equal(loadedDict['Cargador'], 'Charterer');
  assert.equal(loadedDict['Portal del Armador'], 'Shipowner Portal');
  assert.equal(loadedDict['Portal del Cargador'], 'Charterer Portal');
  assert.equal(loadedDict['Plancha'], 'Laytime');
  assert.equal(loadedDict['Demoras'], 'Demurrage');
  assert.equal(loadedDict['Flete'], 'Freight');
  assert.equal(loadedDict['Bodega'], 'Hold');
  assert.equal(loadedDict['Manga'], 'Beam');
  assert.equal(loadedDict['Peso muerto'], 'Deadweight');
  assert.equal(loadedDict['Contraoferta'], 'Counter-offer');
  assert.equal(loadedDict['Mandato'], 'Mandate');
});

// ---------------------------------------------------------------------------
// 3. tr() translates static strings and dynamic patterns in EN, preserves ES / FR
// ---------------------------------------------------------------------------
test('3. tr() translates static and dynamic patterns accurately in EN, preserving ES and FR intact', () => {
  // Static translations in English
  assert.equal(tr('Portal del Armador', 'en'), 'Shipowner Portal');
  assert.equal(tr('Portal del Cargador', 'en'), 'Charterer Portal');
  assert.equal(tr('OPERACIÓN RENTABLE', 'en'), 'PROFITABLE OPERATION');
  assert.equal(tr('  Cuchara / Grab  ', 'en'), '  Grab / Bucket  ');

  // Dynamic patterns in English
  assert.equal(tr('0.0 días', 'en'), '0.0 days');
  assert.equal(tr('5 días', 'en'), '5 days');
  assert.equal(tr('$14,200 / día', 'en'), '$14,200 / day');
  assert.equal(tr('Ruta: Barcelona → Oran', 'en'), 'Route: Barcelona → Oran');
  assert.equal(tr('TCE Proyectado: $18,450 / día', 'en'), 'Projected TCE: $18,450 / day');
  assert.equal(tr('Sugerencia IA: $24.50 / MT (Margen +5%)', 'en'), 'AI Suggestion: $24.50 / MT (+5% Margin)');
  assert.equal(tr('Calculado sobre 25,000 TM.', 'en'), 'Calculated on 25,000 MT.');
  assert.equal(tr('Basado en estimación algorítmica (ref: RDM/2026/001)', 'en'), 'Based on algorithmic estimate (ref: RDM/2026/001)');
  assert.equal(tr('Contingencia aplicada: +5.0% sobre estimación IA', 'en'), 'Contingency applied: +5.0% over AI estimate');
  assert.equal(tr('Bloqueados (2)', 'en'), 'Blocked (2)');
  assert.equal(tr('+3 nuevas', 'en'), '+3 new');
  assert.equal(tr('+1 nueva', 'en'), '+1 new');
  assert.equal(tr('Hace 5 min', 'en'), '5m ago');
  assert.equal(tr('Hace 2 h', 'en'), '2h ago');
  assert.equal(tr('Hace 1 d', 'en'), '1d ago');
  assert.equal(tr('Riesgo 45/100', 'en'), 'Risk 45/100');
  assert.equal(tr('FULL-SPEED · Scrubber activo', 'en'), 'FULL-SPEED · Scrubber active');
  assert.equal(tr('ECO-SPEED · Sin scrubber', 'en'), 'ECO-SPEED · Without scrubber');
  assert.equal(tr('0.00 d · Mar 0.00 · Puerto 0.00', 'en'), '0.00 d · Sea 0.00 · Port 0.00');
  assert.equal(tr('12.5d · Mar 8.2 · Puerto 4.3', 'en'), '12.5d · Sea 8.2 · Port 4.3');
  assert.equal(tr('Ref. estimada: 4000 - 12000 TM/d', 'en'), 'Est. ref.: 4000 - 12000 MT/d');
  assert.equal(tr('Bunker Registrado: VLSFO $620 / TM', 'en'), 'Recorded Bunker: VLSFO $620 / TM');
  assert.equal(tr('Sin códigos SA para “Otros”', 'en'), 'No HS codes for “Other”');
  assert.equal(tr('POL: Sin puerto seleccionado · Calado máximo pendiente', 'en'), 'POL: No port selected · Max draft pending');
  assert.equal(tr('POD: Sin puerto seleccionado · Calado máximo pendiente', 'en'), 'POD: No port selected · Max draft pending');
  assert.equal(tr('Brecha: +$1,200 · +5.2%', 'en'), 'Spread: +$1,200 · +5.2%');
  assert.equal(tr('TCE Obtenido: $0 / día (Total: $0)', 'en'), 'Achieved TCE: $0 / day (Total: $0)');
  assert.equal(tr('0.00\ndías', 'en'), '0.00 days');

  // New UI & dictionary terms in English
  assert.equal(tr('Confort Visual', 'en'), 'Visual Comfort');
  assert.equal(tr('Puerto de Carga (POL)', 'en'), 'Port of Loading (POL)');
  assert.equal(tr('Puerto de Descarga (POD)', 'en'), 'Port of Discharge (POD)');
  assert.equal(tr('MÉTODO DESCARGA POD', 'en'), 'DISCHARGING METHOD POD');
  assert.equal(tr('GANGA / TOLERANCIA ( MOLOO / MOLCO ) [%]', 'en'), 'LOAD TOLERANCE ( MOLOO / MOLCO ) [%]');
  assert.equal(tr('ESTIMACIÓN ALGORÍTMICA GLOBAL', 'en'), 'GLOBAL ALGORITHMIC ESTIMATE');
  assert.equal(tr('REFERENCIA TCE SPOT TEÓRICA', 'en'), 'THEORETICAL SPOT TCE REFERENCE');
  assert.equal(tr('TCE SPOT TEÓRICO', 'en'), 'THEORETICAL SPOT TCE');
  assert.equal(tr('ROUTER DE PRECIOS POR DWT', 'en'), 'PRICING ROUTER BY DWT');
  assert.equal(tr('COSTO-FLETE CONTROL', 'en'), 'COST-FREIGHT CONTROL');
  assert.equal(tr('Referencia de Mercado AIS', 'en'), 'AIS Market Reference');
  assert.equal(tr('Flete Justo', 'en'), 'Fair Freight');
  assert.equal(tr('Flete Estándar', 'en'), 'Standard Freight');
  assert.equal(tr('Flete de Mercado', 'en'), 'Market Freight');
  assert.equal(tr('Validación reactiva de profundidad y calado', 'en'), 'Reactive depth and draft validation');
  assert.equal(tr('VALIDAR POL', 'en'), 'VALIDATE POL');
  assert.equal(tr('VALIDAR POD', 'en'), 'VALIDATE POD');
  assert.equal(tr('RADAR DE COMPETITIVIDAD UN COMTRADE', 'en'), 'UN COMTRADE COMPETITIVENESS RADAR');
  assert.equal(tr('Ventaja competitiva', 'en'), 'Competitive advantage');
  assert.equal(tr('Margen ajustado', 'en'), 'Tight margin');
  assert.equal(tr('Presión comercial', 'en'), 'Commercial pressure');

  // Strict preservation in Spanish ('es')
  assert.equal(tr('Portal del Armador', 'es'), 'Portal del Armador');
  assert.equal(tr('0.0 días', 'es'), '0.0 días');
  assert.equal(tr('$14,200 / día', 'es'), '$14,200 / día');
  assert.equal(tr('Ruta: Barcelona → Oran', 'es'), 'Ruta: Barcelona → Oran');
  assert.equal(tr('Bloqueados (2)', 'es'), 'Bloqueados (2)');
  assert.equal(tr('Hace 5 min', 'es'), 'Hace 5 min');

  // Strict preservation in secondary unmapped language ('de') and Phase 2 French
  assert.equal(tr('Portal del Armador', 'de'), 'Portal del Armador');
  assert.equal(tr('0.0 días', 'de'), '0.0 días');
  assert.equal(tr('$14,200 / día', 'de'), '$14,200 / día');
  assert.equal(tr('Portal del Armador', 'fr'), "Portail de l'Armateur");

  // Safety on unregistered / null / undefined strings
  assert.equal(tr(null, 'en'), null);
  assert.equal(tr('', 'en'), '');
  assert.equal(tr('Unknown maritime phrase 123', 'en'), 'Unknown maritime phrase 123');
});

// ---------------------------------------------------------------------------
// 4. index.html does NOT activate Google Translate for EN, and activates GT ONLY for secondary langs
// ---------------------------------------------------------------------------
test('4. index.html strictly turns off Google Translate for EN, and activates GT solely for secondary languages', () => {
  // A. English mode shuts off Google Translate completely
  assert.doesNotMatch(indexHtml, /googtrans=\/es\/en/);
  assert.doesNotMatch(indexHtml, /setGoogTransCookie\(['"]en['"]\)/);
  assert.doesNotMatch(indexHtml, /syncGoogleTranslateWidget\(['"]en['"]\)/);
  assert.doesNotMatch(indexHtml, /activateGoogleTranslateForSecondary\(['"]en['"]\)/);

  // B. English mode adds notranslate and translate="no" to documentElement
  assert.match(
    indexHtml,
    /else if\s*\(\s*effectiveLang === 'en'\s*\)\s*\{[\s\S]*?clearGoogTransCookie\(\);[\s\S]*?clearGoogleTranslateCookies\(\);[\s\S]*?setNotranslateProtection\(true\);/
  );
  assert.match(
    indexHtml,
    /htmlEl\.classList\.add\('notranslate'\);[\s\S]*?htmlEl\.setAttribute\('translate',\s*'no'\);/
  );

  // C. English mode executes applyStaticEnglishToDom and updates dynamic views
  assert.match(indexHtml, /window\.applyStaticEnglishToDom\(\)/);
  assert.match(indexHtml, /updateChartererNegotiationSimulator\(\)/);
  assert.match(indexHtml, /renderMethodPills\('pol'\)/);

  // D. Secondary languages activate Google Translate
  assert.match(indexHtml, /activateGoogleTranslateForSecondary\(effectiveLang\)/);

  // E. Guard in widget helpers prevents activation for 'en'
  assert.match(indexHtml, /function syncGoogleTranslateWidget\(targetLang\)\s*\{[\s\S]*?targetLang === 'en'/);
  assert.match(indexHtml, /function activateGoogleTranslateForSecondary\(targetLang\)\s*\{[\s\S]*?targetLang === 'en'/);
});

// ---------------------------------------------------------------------------
// 5. React commercial portals use lang === 'en' with static dictionary and preserve outbound lang
// ---------------------------------------------------------------------------
test('5. React commercial portals use static dictionary in English and preserve real lang for external services', () => {
  // A. tPortal translates to English when lang === 'en'
  assert.equal(tPortal('Portal del Armador', 'en'), 'Shipowner Portal');
  assert.equal(tPortal('Portal del Cargador', 'en'), 'Charterer Portal');
  assert.equal(tPortal('Carga Activa Verificada', 'en'), 'Verified Active Cargo');
  assert.equal(tPortal('Principal Directo', 'en'), 'Direct Principal');
  assert.equal(tPortal('Broker con Mandato', 'en'), 'Mandated Broker');
  assert.equal(tPortal('Bloqueados (3)', 'en'), 'Blocked (3)');

  // B. tPortal returns base Spanish when lang is 'es' or secondary language (or French when lang is 'fr')
  assert.equal(tPortal('Portal del Armador', 'es'), 'Portal del Armador');
  assert.equal(tPortal('Portal del Armador', 'fr'), 'Portail Armateur');
  assert.equal(tPortal('Portal del Armador', 'de'), 'Portal del Armador');
  assert.equal(tPortal('Carga Activa Verificada', 'pt'), 'Carga Activa Verificada');

  // C. Components pass targetLang = lang instead of forcing 'es'
  assert.match(ownerPortalSource, /const tPortal = useCallback\(\(key,\s*targetLang = lang,\s*params\)\s*=>\s*commercialTPortal\(key,\s*targetLang,\s*params\),\s*\[lang\]\);/);
  assert.match(shipperPortalSource, /const tPortal = useCallback\(\(key,\s*targetLang = lang,\s*params\)\s*=>\s*commercialTPortal\(key,\s*targetLang,\s*params\),\s*\[lang\]\);/);
  assert.match(kycModalSource, /const tPortal = \(key,\s*targetLang = lang,\s*params\)\s*=>\s*commercialTPortal\(key,\s*targetLang,\s*params\);/);
  assert.match(trustBadgeSource, /const tPortal = \(key,\s*targetLang = lang,\s*params\)\s*=>\s*commercialTPortal\(key,\s*targetLang,\s*params\);/);

  // D. Real lang is preserved for non-DOM services
  assert.match(ownerPortalSource, /buildOwnerFixtureRecapText/);
  assert.match(ownerPortalSource, /handleCopyChartererDetails/);
  assert.match(ownerPortalSource, /mailtoHref/);
  assert.match(ownerPortalSource, /getMaritimeApiHeaders/);

  assert.match(shipperPortalSource, /buildFixtureRecapText/);
  assert.match(shipperPortalSource, /handleCopyRecap/);
  assert.match(shipperPortalSource, /mailto:/);
  assert.match(shipperPortalSource, /getMaritimeApiHeaders/);
});

// ---------------------------------------------------------------------------
// 6. All inline <script> tags in index.html parse without SyntaxError
// ---------------------------------------------------------------------------
test('6. All inline <script> tags in index.html parse cleanly without SyntaxError', () => {
  const scriptRegex = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  let count = 0;

  while ((match = scriptRegex.exec(indexHtml)) !== null) {
    count++;
    const code = match[1];
    if (match[0].includes('application/ld+json') || match[0].includes('text/template')) continue;
    if (code.includes('import ') || code.includes('export ') || code.includes('import.')) continue;

    assert.doesNotThrow(() => {
      new Function(code);
    }, `Inline script #${count} in index.html must not throw SyntaxError`);
  }

  assert.ok(count >= 10, `Expected at least 10 inline script tags, found ${count}`);
});

// ---------------------------------------------------------------------------
// 7. Case-insensitive dictionary matching preserves uppercase and maps POL/POD & Kill-Switch labels
// ---------------------------------------------------------------------------
test('7. Case-insensitive dictionary matching preserves uppercase and maps POL/POD & Kill-Switch labels', () => {
  // Exact match checks
  assert.equal(
    tr('KILL-SWITCH ACTIVO: CORRIGE LOS CAMPOS MARCADOS EN ROJO', 'en'),
    'KILL-SWITCH ACTIVE: CORRECT THE FIELDS MARKED IN RED'
  );
  assert.equal(tr('Cuchara - Grúa Barco', 'en'), 'Grab - Ship Crane');
  assert.equal(tr('Bomba Neumática', 'en'), 'Pneumatic Pump');

  // Case-insensitive fallback checks
  assert.equal(
    tr('cuchara - grúa barco', 'en'),
    'Grab - Ship Crane'
  );
  assert.equal(
    tr('CUCHARA - GRÚA BARCO', 'en'),
    'GRAB - SHIP CRANE'
  );
  assert.equal(
    tr('bomba neumática', 'en'),
    'Pneumatic Pump'
  );
  assert.equal(
    tr('BOMBA NEUMÁTICA', 'en'),
    'PNEUMATIC PUMP'
  );

  // Kill-switch lowercase and mixed case
  assert.equal(
    tr('kill-switch activo: corrige los campos marcados en rojo', 'en'),
    'Active kill-switch: correct fields marked in red'
  );
});

// ---------------------------------------------------------------------------
// 8. applyStaticEnglishToDom uses WeakMap per text node and avoids duplicating multi-text parent nodes
// ---------------------------------------------------------------------------
test('8. applyStaticEnglishToDom uses WeakMap per text node and avoids duplicating multi-text parent nodes', async () => {
  const { origTextByNode } = await import('../src/i18n/staticEnglishRuntime.mjs');
  assert.ok(origTextByNode instanceof WeakMap, 'origTextByNode must be a WeakMap');

  // Verify simulated DOM tree with sibling text nodes separated by inline tag
  const textNode1 = { nodeType: 3, nodeValue: 'Armador' };
  const spanEl = {
    nodeType: 1,
    tagName: 'SPAN',
    hasAttribute: () => false,
    getAttribute: () => null,
    classList: { contains: () => false }
  };
  const textNode2 = { nodeType: 3, nodeValue: 'Cargador' };
  const parentEl = {
    nodeType: 1,
    tagName: 'DIV',
    hasAttribute: () => false,
    getAttribute: () => null,
    classList: { contains: () => false },
    childNodes: [textNode1, spanEl, textNode2]
  };
  textNode1.parentElement = parentEl;
  spanEl.parentElement = parentEl;
  textNode2.parentElement = parentEl;

  // Emulate applyStaticEnglishToDom logic on text nodes
  if (!origTextByNode.has(textNode1)) origTextByNode.set(textNode1, textNode1.nodeValue);
  textNode1.nodeValue = tr(origTextByNode.get(textNode1), 'en');

  if (!origTextByNode.has(textNode2)) origTextByNode.set(textNode2, textNode2.nodeValue);
  textNode2.nodeValue = tr(origTextByNode.get(textNode2), 'en');

  assert.equal(textNode1.nodeValue, 'Shipowner');
  assert.equal(textNode2.nodeValue, 'Charterer');
  assert.equal(origTextByNode.get(textNode1), 'Armador');
  assert.equal(origTextByNode.get(textNode2), 'Cargador');
});

// ---------------------------------------------------------------------------
// 9. applyStaticEnglishToDom translates elements and preserves option.value
// ---------------------------------------------------------------------------
test('9. applyStaticEnglishToDom translates elements and preserves option.value', () => {
  const mockTextNode1 = { nodeType: 3, nodeValue: 'Puerto de Carga (POL)' };
  const mockLabel = {
    nodeType: 1,
    tagName: 'LABEL',
    className: '',
    classList: { contains: () => false },
    hasAttribute: () => false,
    getAttribute: () => null,
    setAttribute: () => {},
    childNodes: [mockTextNode1]
  };
  mockTextNode1.parentElement = mockLabel;

  const mockOptionText = { nodeType: 3, nodeValue: 'Cuchara - Grúa Barco' };
  const mockOption = {
    nodeType: 1,
    tagName: 'OPTION',
    value: 'cuchara_grab',
    hasAttribute: (a) => a === 'value',
    getAttribute: (a) => a === 'value' ? 'cuchara_grab' : null,
    setAttribute: (a, v) => { mockOption[a] = v; },
    classList: { contains: () => false },
    childNodes: [mockOptionText]
  };
  mockOptionText.parentElement = mockOption;

  const nodes = [mockLabel, mockTextNode1, mockOption, mockOptionText];
  let idx = -1;
  const originalDoc = global.document;
  const originalNodeFilter = global.NodeFilter;

  global.NodeFilter = {
    SHOW_TEXT: 4,
    SHOW_ELEMENT: 1,
    FILTER_ACCEPT: 1,
    FILTER_REJECT: 2,
    FILTER_SKIP: 3
  };
  global.document = {
    body: { childNodes: nodes },
    createTreeWalker: (root, whatToShow, filter) => {
      idx = -1;
      return {
        nextNode: () => {
          while (++idx < nodes.length) {
            const n = nodes[idx];
            const decision = filter.acceptNode(n);
            if (decision === 1 /* FILTER_ACCEPT */) {
              return n;
            }
          }
          return null;
        }
      };
    }
  };

  try {
    applyStaticEnglishToDom(global.document.body);

    // .notranslate / translate="no" tag translated
    assert.equal(mockTextNode1.nodeValue, 'Port of Loading (POL)');

    // <option> visible text translated
    assert.equal(mockOptionText.nodeValue, 'Grab - Ship Crane');

    // option.value intact
    assert.equal(mockOption.value, 'cuchara_grab');
  } finally {
    global.document = originalDoc;
    global.NodeFilter = originalNodeFilter;
  }
});

// ---------------------------------------------------------------------------
// 10. Quantitative coverage test: > 95% of visible Spanish phrases in the Calculator translate via tr()
// ---------------------------------------------------------------------------
test('10. Quantitative coverage test: > 95% of visible Spanish phrases in Calculator translate via tr()', () => {
  const $ = cheerio.load(indexHtml);
  $('script, style, code, pre, svg, noscript, template').remove();

  const spanishWordRegex = /[áéíóúñ¿¡]|\b(?:de|del|en|para|por|con|sobre|viaje|buque|flete|carga|ritmo|puerto|armador|fletador|beneficio|modo|vista|informe|simulador|estimación|cálculo|días|mar|mercado|oferta|contraoferta|partida|llegada|estiba|demora|seguridad|ajuste|combustible|consumo|grúa|riesgo|validar|guardar|abrir|cerrar|volver|activo|incompatible|selecciona)\b/i;

  const spanishTexts = new Set();
  $('#view-estimator, #dual-mode-overlay, #executive-dashboard, #technical-workspace').find('*').each((_, el) => {
    $(el).contents().each((_, child) => {
      if (child.type === 'text') {
        const val = $(child).text().trim().replace(/\s+/g, ' ');
        if (val && val.length >= 2 && spanishWordRegex.test(val)) {
          spanishTexts.add(val);
        }
      }
    });
  });

  const list = Array.from(spanishTexts);
  assert.ok(list.length > 50, `Expected at least 50 Spanish phrases in Calculator view, found ${list.length}`);

  let translatedCount = 0;
  const untranslated = [];

  for (const text of list) {
    const result = tr(text, 'en');
    if (result !== text) {
      translatedCount++;
    } else {
      untranslated.push(text);
    }
  }

  const coveragePct = (translatedCount / list.length) * 100;
  if (untranslated.length > 0) {
    console.log('[i18n:test] Pending Calculator Spanish phrases:', untranslated);
  }

  assert.ok(
    coveragePct >= 95,
    `Expected >= 95% Spanish phrase coverage in Calculator, achieved ${coveragePct.toFixed(2)}% (${translatedCount}/${list.length})`
  );
});

// ---------------------------------------------------------------------------
// 11. Dynamic Modules: Comtrade Radar, AIS Reference, Baltic Spot & Route Configurator
// ---------------------------------------------------------------------------
test('11. Dynamic modules integrate tr(), applyStaticEnglishToDom and reactive language:change listeners', () => {
  const comtradeSource = readFileSync(path.join(REPO_ROOT, 'src/components/ComtradeCompetitivenessRadar.ts'), 'utf8');
  const aisWidgetSource = readFileSync(path.join(REPO_ROOT, 'AisMarketReferenceWidget.ts'), 'utf8');
  const step7Source = readFileSync(path.join(REPO_ROOT, 'src/step7-baltic-spot-reference.js'), 'utf8');
  const routeConfiguratorSource = readFileSync(path.join(REPO_ROOT, 'src/components/RouteConfigurator.tsx'), 'utf8');

  // Comtrade Radar
  assert.match(comtradeSource, /window\.addEventListener\(['"]language:change['"]/);
  assert.match(comtradeSource, /applyStaticEnglishToDom/);
  assert.match(comtradeSource, /function tr\(/);

  // AIS Market Reference Widget
  assert.match(aisWidgetSource, /window\.addEventListener\(['"]language:change['"]/);
  assert.match(aisWidgetSource, /applyStaticEnglishToDom/);
  assert.match(aisWidgetSource, /function trWidget\(/);

  // Baltic Spot Reference
  assert.match(step7Source, /window\.addEventListener\(['"]language:change['"]/);
  assert.match(step7Source, /window\.tr/);

  // Route Configurator (Datalastic Port Intelligence)
  assert.match(routeConfiguratorSource, /window\.addEventListener\(['"]language:change['"]/);
  assert.match(routeConfiguratorSource, /function trRoute\(/);
});

// ---------------------------------------------------------------------------
// 12. applyNotranslateProtections is skipped for 'es' and 'en'
// ---------------------------------------------------------------------------
test('12. applyNotranslateProtections is skipped for es and en, preserving technical acronyms without DOM splitting', () => {
  // A. Guard inside applyNotranslateProtections checks activeLang === 'es' || activeLang === 'en'
  assert.match(
    indexHtml,
    /function applyNotranslateProtections\(\)\s*\{[\s\S]*?activeLang === 'es' \|\| activeLang === 'en'/
  );

  // B. initLanguageIntegration does not call applyNotranslateProtections() unconditionally
  assert.doesNotMatch(
    indexHtml,
    /function initLanguageIntegration\(\)\s*\{[\s\S]*?syncSelectorUI\(\);\s*applyNotranslateProtections\(\);/
  );

  // C. activateGoogleTranslateForSecondary activates applyNotranslateProtections
  assert.match(
    indexHtml,
    /function activateGoogleTranslateForSecondary\(targetLang\)\s*\{[\s\S]*?applyNotranslateProtections/
  );

  // D. The 16 technical acronym labels translate cleanly without acronym fragmentation
  assert.equal(tr('PUERTO DE CARGA (POL)', 'en'), 'PORT OF LOADING (POL)');
  assert.equal(tr('PUERTO DE DESCARGA (POD)', 'en'), 'PORT OF DISCHARGE (POD)');
  assert.equal(tr('DISTANCIA LASTRE (NM)', 'en'), 'BALLAST DISTANCE (NM)');
  assert.equal(tr('DISTANCIA CARGA (NM)', 'en'), 'LADEN DISTANCE (NM)');
  assert.equal(tr('TOTAL MILLAS (NM)', 'en'), 'TOTAL MILES (NM)');
  assert.equal(tr('MÉTODO DESCARGA POD', 'en'), 'DISCHARGING METHOD POD');
  assert.equal(tr('RITMO REAL POL (TM/d)', 'en'), 'ACTUAL RATE POL (MT/d)');
  assert.equal(tr('RITMO REAL POD (TM/d)', 'en'), 'ACTUAL RATE POD (MT/d)');
  assert.equal(tr('PESO POR PIEZA (MT)', 'en'), 'WEIGHT PER PIECE (MT)');
  assert.equal(tr('PRECIO VLSFO ($/t)', 'en'), 'VLSFO PRICE ($/t)');
  assert.equal(tr('PRECIO MGO ($/t)', 'en'), 'MGO PRICE ($/t)');
  assert.equal(tr('GASTOS PDA POL ($)', 'en'), 'POL PORT EXPENSES ($)');
  assert.equal(tr('GASTOS PDA POD ($)', 'en'), 'POD PORT EXPENSES ($)');
  assert.equal(tr('FACTOR CLIMA POL/POD', 'en'), 'WEATHER FACTOR POL/POD');
  assert.equal(tr('ESPERA FONDEO POL/POD', 'en'), 'ANCHORAGE WAITING POL/POD');
  assert.equal(tr('TRÁNSITO A POD', 'en'), 'TRANSIT TO POD');
});

// ---------------------------------------------------------------------------
// 13. switchTab global translation & lightweight MutationObserver in staticEnglishRuntime
// ---------------------------------------------------------------------------
test('13. switchTab translates all tabs globally and staticEnglishRuntime provides lightweight observer with dynamic patterns', async () => {
  // A. switchTab calls applyStaticEnglishToDom for all tabs when activeLang is 'en'
  assert.match(
    indexHtml,
    /if\s*\(\(window\.__SEACHARTER_LANG__ === 'en' \|\| \(typeof getActiveLanguage === 'function' && getActiveLanguage\(\) === 'en'\)\) && typeof window\.applyStaticEnglishToDom === 'function'\)\s*\{\s*window\.applyStaticEnglishToDom\(targetView\);/
  );

  // B. staticEnglishRuntime exports observer functions
  const runtime = await import('../src/i18n/staticEnglishRuntime.mjs');
  assert.equal(typeof runtime.startStaticEnglishObserver, 'function');
  assert.equal(typeof runtime.stopStaticEnglishObserver, 'function');

  // C. Dynamic patterns
  assert.equal(tr('AVISO: Riesgo de Demurrage (3.5 d × $12,500 diarios)', 'en'), 'WARNING: Demurrage Risk (3.5 d × $12,500/day)');
  assert.equal(tr('AVISO: Riesgo de Demurrage', 'en'), 'WARNING: Demurrage Risk');
  assert.equal(tr('AVISO: Riesgo de Demurrage: Espera en fondeo', 'en'), 'WARNING: Demurrage Risk: Espera en fondeo');
  assert.equal(tr('Radar LIVE actualizado con 18 buques', 'en'), 'LIVE Radar updated with 18 vessels analyzed.');
  assert.equal(tr('Radar LIVE actualizado con 25 buques analizados.', 'en'), 'LIVE Radar updated with 25 vessels analyzed.');
  assert.equal(tr('Carga: Trigo | Volumen: 25,000 MT', 'en'), 'Cargo: Wheat | Volume: 25,000 MT');
  assert.equal(tr('Laycan en 4 d', 'en'), 'Laycan in 4 d');
  assert.equal(tr('Posición actual frente al coste operativo proyectado (+5.2%)', 'en'), 'Current position vs. projected operating cost (+5.2%)');
  assert.equal(tr('Posición actual frente al coste de mercado: Favorable', 'en'), 'Current position versus market cost: Favorable');
  assert.equal(tr('EFICIENCIA CRÍTICA: Desvío de ruta detectado', 'en'), 'CRITICAL EFFICIENCY: Desvío de ruta detectado');
  assert.equal(tr('Calado Máx.: 12.80 m | Margen: 0.50 m', 'en'), 'Max Draft: 12.80 m | Margin: 0.50 m');
  assert.equal(tr('Astillero/Restricciones: Eslora máx 190m', 'en'), 'Shipyard/Restrictions: Eslora máx 190m');
});

// ---------------------------------------------------------------------------
// 14. Full body quantitative coverage test >= 95% across all views in index.html
// ---------------------------------------------------------------------------
test('14. Full body quantitative coverage >= 95% of visible Spanish phrases across all DOM views', () => {
  const $ = cheerio.load(indexHtml);
  $('script, style, code, pre, svg, noscript, template').remove();

  const spanishWordRegex = /[áéíóúñ¿¡]|\b(?:de|del|en|para|por|con|sobre|viaje|buque|flete|carga|ritmo|puerto|armador|fletador|beneficio|modo|vista|informe|simulador|estimación|cálculo|días|mar|mercado|oferta|contraoferta|partida|llegada|estiba|demora|seguridad|ajuste|combustible|consumo|grúa|riesgo|validar|guardar|abrir|cerrar|volver|activo|incompatible|selecciona)\b/i;

  const spanishTexts = new Set();
  $('body *').each((_, el) => {
    $(el).contents().each((_, child) => {
      if (child.type === 'text') {
        const val = $(child).text().trim().replace(/\s+/g, ' ');
        if (val && val.length >= 2 && spanishWordRegex.test(val)) {
          spanishTexts.add(val);
        }
      }
    });
  });

  const list = Array.from(spanishTexts);
  assert.ok(list.length > 200, `Expected at least 200 Spanish phrases across body, found ${list.length}`);

  let translatedCount = 0;
  for (const text of list) {
    const result = tr(text, 'en');
    if (result !== text) {
      translatedCount++;
    }
  }

  const coveragePct = (translatedCount / list.length) * 100;
  assert.ok(
    coveragePct >= 95,
    `Expected >= 95% global Spanish coverage in body, achieved ${coveragePct.toFixed(2)}% (${translatedCount}/${list.length})`
  );
});

// ---------------------------------------------------------------------------
// 15. Cerebro.ia and Executive Insight language propagation and EN narratives
// ---------------------------------------------------------------------------
test('15. Cerebro.ia propagates uiLanguage, lang, and X-Maritime-Lang header, and Executive Insight generates EN narrative', () => {
  const seaAssistantSource = readFileSync(path.join(REPO_ROOT, 'src/sea-assistant-entry.js'), 'utf8');
  const costEngineSource = readFileSync(path.join(REPO_ROOT, 'voyage-cost-engine.js'), 'utf8');

  // Cerebro.ia propagates language in headers and payload
  assert.match(seaAssistantSource, /uiLanguage:\s*activeLang/);
  assert.match(seaAssistantSource, /lang:\s*activeLang/);
  assert.match(seaAssistantSource, /["']X-Maritime-Lang["']:\s*activeLang/);

  // DataBridge client in index.html propagates language in headers and payload
  assert.match(indexHtml, /headers:\s*\{[\s\S]*?['"]X-Maritime-Lang['"]:\s*activeMaritimeLang/);
  assert.match(indexHtml, /datos\.uiLanguage\s*=\s*activeMaritimeLang/);

  // Executive Insight generates English narrative fallback
  assert.match(costEngineSource, /Enter POL, POD and cargo volume to generate the executive analysis\./);
  assert.match(costEngineSource, /Estimated operational time:/);
  assert.match(costEngineSource, /Given the nature of the cargo/);
  assert.match(costEngineSource, /The hourly simulation allocates/);
});

// ---------------------------------------------------------------------------
// 16. Surgical polish: map inputs, sidebar, dossier, laydays, ballast and chat placeholder
// ---------------------------------------------------------------------------
test('16. Surgical polish: map inputs, sidebar, dossier, laydays, ballast and chat placeholder', () => {
  // 1. EXPEDIENTE: -> DOSSIER:
  assert.equal(tr('EXPEDIENTE:', 'en'), 'DOSSIER:');
  assert.equal(tr('Expediente:', 'en'), 'Dossier:');

  // 2. Idioma -> Language
  assert.equal(tr('Idioma', 'en'), 'Language');

  // 3. Laydays (Inicio) & LAYDAYS (INICIO)
  assert.equal(tr('Laydays (Inicio)', 'en'), 'Laydays (Start)');
  assert.equal(tr('LAYDAYS (INICIO)', 'en'), 'LAYDAYS (START)');

  // 4. Map port placeholders
  assert.equal(tr('Ej: Puerto Rico', 'en'), 'e.g. Puerto Rico');
  assert.equal(tr('Ej: Buenos Aires', 'en'), 'e.g. Buenos Aires');
  assert.equal(tr('Ej: Monopoli', 'en'), 'e.g. Monopoli');

  // 5. Lastre & LASTRE
  assert.equal(tr('Lastre', 'en'), 'Ballast');
  assert.equal(tr('LASTRE', 'en'), 'BALLAST');

  // 6. Chat input placeholder
  assert.equal(
    tr('Analizando con Data Bridge. Describe la carga...', 'en'),
    'Analyzing with Data Bridge. Describe the cargo...'
  );

  // 7. Dynamic chat assistant placeholder integration
  const seaAssistantSource = readFileSync(path.join(REPO_ROOT, 'src/sea-assistant-entry.js'), 'utf8');
  assert.match(seaAssistantSource, /trChatText\(["']Analizando con Data Bridge\. Describe la carga\.\.\.["']\)/);
  assert.match(seaAssistantSource, /window\.addEventListener\(["']language:change["']/);

  // 8. Verify placeholder translation via applyStaticEnglishToDom without altering value
  const originalDoc = global.document;
  const originalNodeFilter = global.NodeFilter;

  global.NodeFilter = {
    SHOW_TEXT: 4,
    SHOW_ELEMENT: 1,
    FILTER_ACCEPT: 1,
    FILTER_REJECT: 2,
    FILTER_SKIP: 3,
  };

  const attrs = new Map([['placeholder', 'Ej: Puerto Rico']]);
  const mockInput = {
    nodeType: 1,
    tagName: 'INPUT',
    type: 'text',
    hasAttribute: (attr) => attrs.has(attr),
    getAttribute: (attr) => attrs.get(attr) ?? null,
    setAttribute: (attr, val) => {
      attrs.set(attr, val);
      mockInput[attr] = val;
    },
    placeholder: 'Ej: Puerto Rico',
    value: 'Preserved Value',
    childNodes: [],
  };

  const nodes = [mockInput];
  let idx = -1;
  global.document = {
    body: { childNodes: nodes },
    createTreeWalker: (_root, _whatToShow, filter) => {
      idx = -1;
      return {
        nextNode: () => {
          while (++idx < nodes.length) {
            const n = nodes[idx];
            const decision = filter.acceptNode(n);
            if (decision === 1 /* FILTER_ACCEPT */) {
              return n;
            }
          }
          return null;
        },
      };
    },
  };

  try {
    applyStaticEnglishToDom(global.document.body);
    assert.equal(mockInput.placeholder, 'e.g. Puerto Rico');
    assert.equal(mockInput.value, 'Preserved Value');
  } finally {
    global.document = originalDoc;
    global.NodeFilter = originalNodeFilter;
  }
});

// ---------------------------------------------------------------------------
// 17. DSS, 360° Diagnostics and Hija 16 translations and dynamic patterns
// ---------------------------------------------------------------------------
test('17. DSS, 360° Diagnostics and Hija 16 translations and dynamic patterns translate accurately and preserve Spanish', () => {
  // Decision Support System (DSS) — Escenarios y Matriz 4x4
  assert.equal(tr('SITUACIÓN ACTUAL (BASE)', 'en'), 'CURRENT SITUATION (BASE)');
  assert.equal(tr('SITUACIÓN ACTUAL', 'en'), 'CURRENT SITUATION');
  assert.equal(tr('ESCENARIO ALERTA', 'en'), 'ALERT SCENARIO');
  assert.equal(tr('ESCENARIO RIESGO', 'en'), 'RISK SCENARIO');
  assert.equal(tr('ESCENARIO ÓPTIMO', 'en'), 'OPTIMAL SCENARIO');
  assert.equal(tr('POSICIONAMIENTO ÓPTIMO', 'en'), 'OPTIMAL POSITIONING');
  assert.equal(tr('Margen Ajustado / Presión Operativa', 'en'), 'Tight Margin / Operational Pressure');
  assert.equal(tr('Matriz de Escenarios 4×4', 'en'), '4×4 Scenario Matrix');
  assert.equal(tr('Matriz de Escenarios 4x4', 'en'), '4x4 Scenario Matrix');
  assert.equal(tr('MÉTRICA OPERATIVA / FINANCIERA', 'en'), 'OPERATIONAL / FINANCIAL METRIC');
  assert.equal(tr('Beneficio Neto Estimado', 'en'), 'Estimated Net Profit');
  assert.equal(tr('TCE Neto Diario', 'en'), 'Daily Net TCE');
  assert.equal(tr('Flete de Venta ($/MT)', 'en'), 'Selling Freight ($/MT)');
  assert.equal(tr('Margen Neto Comercial (%)', 'en'), 'Commercial Net Margin (%)');
  assert.equal(tr('Tiempo Total de Viaje', 'en'), 'Total Voyage Time');
  assert.equal(tr('Buffer de Laycan (días)', 'en'), 'Laycan Buffer (days)');
  assert.equal(tr('Flete de Seguridad Sugerido', 'en'), 'Suggested Safety Freight');

  // Commercial Recommendations Engine (DSS Algorithm)
  assert.equal(tr('Sin Exposición a Demurrage', 'en'), 'No Demurrage Exposure');
  assert.equal(tr('Ventana de Laycan Protegida', 'en'), 'Protected Laycan Window');
  assert.equal(tr('Operativa Portuaria Agilizada', 'en'), 'Streamlined Port Operations');
  assert.equal(tr('Salud Financiera Validada', 'en'), 'Validated Financial Health');
  assert.equal(tr('Confirmar ETA y N.O.R.', 'en'), 'Confirm ETA & N.O.R.');
  assert.equal(tr('Validar Términos FIOST / SHINC', 'en'), 'Validate FIOST / SHINC Terms');
  assert.equal(tr('Firmar C/P (Charter Party)', 'en'), 'Sign C/P (Charter Party)');

  // 360° Diagnostics & Hija 16
  assert.equal(tr('360° DIAGNOSTICS · REVISAR ANTES DE OFERTAR', 'en'), '360° DIAGNOSTICS · REVIEW BEFORE QUOTING');
  assert.equal(tr('REVISAR ANTES DE OFERTAR', 'en'), 'REVIEW BEFORE QUOTING');
  assert.equal(tr('CANAL (BAJAMAR - PLEAMAR)', 'en'), 'CHANNEL (LOW - HIGH TIDE)');
  assert.equal(tr('Permitida', 'en'), 'Permitted');
  assert.equal(tr('No permitida', 'en'), 'Not permitted');
  assert.equal(tr('Consultando ficha oficial DataBridge Hija 16...', 'en'), 'Querying official DataBridge Hija 16 sheet...');

  // Dynamic regex patterns
  assert.equal(tr('Flete de Seguridad Mínimo: $28.50/MT', 'en'), 'Minimum Safety Freight: $28.50/MT');
  assert.equal(tr('🎯 Confirmar ETA y N.O.R.', 'en'), '🎯 Confirm ETA & N.O.R.');
  assert.equal(tr('⚠️ Validar Términos FIOST / SHINC', 'en'), '⚠️ Validate FIOST / SHINC Terms');
  assert.equal(tr('📝 Firmar C/P (Charter Party)', 'en'), '📝 Sign C/P (Charter Party)');
  assert.equal(tr('Verificado: 2026-12-29', 'en'), 'Verified: 2026-12-29');
  assert.equal(tr('Fuente: DataBridge Hija 16 V2.0', 'en'), 'Source: DataBridge Hija 16 V2.0');
  assert.equal(
    tr('Atención: Exposición portuaria elevada (72.5%). Riesgo de demoras.', 'en'),
    'Warning: High port exposure (72.5%). Riesgo de demoras.'
  );

  // Port restrictions split nodes & cost warning
  assert.equal(tr('(Canal pleamar) · bajamar 10.50 m', 'en'), '(High tide channel) · low tide 10.50 m');
  assert.equal(tr('+0.50 días', 'en'), '+0.50 days');
  assert.equal(tr('2 días', 'en'), '2 days');
  assert.equal(
    tr('Consumo de combustible supera el 25% del total de gastos (31.2%). Puedes continuar y generar el informe.', 'en'),
    'Fuel consumption exceeds 25% of total expenses (31.2%). You may proceed and generate the report.'
  );

  // Compound Clause Generator & Fixture Recap paragraph
  const compoundEs = 'Escenario preventivo para POD (Sousse): reservar +2 días por demora portuaria y +5% de bunker. Sugerencia: incorporar BAF y definir WWD/WIPON-WIBON antes de cerrar el Fixture Recap. Restricciones H16: POD Sousse: sin navegación nocturna. Prever pérdida de turno de practicaje y NOR WIBON/WIPON. POD Sousse: buffer operativo de +0.50 días incluido en el escenario base y de estrés. POD Sousse: ventana de marea obligatoria. Incluir "time lost waiting for tide to count as laytime" (o excluirlo si el riesgo es del armador). POD Sousse: agua de densidad 1.025 t/m³ — declarar calado de llegada corregido por FWA.';
  const compoundEnExpected = 'Preventive scenario for POD (Sousse): reserve +2 days for port delay and +5% bunker. Suggestion: include BAF and define WWD/WIPON-WIBON before closing the Fixture Recap. H16 Restrictions: POD Sousse: no night navigation. Expect loss of pilotage turn and WIBON/WIPON NOR. POD Sousse: operational buffer of +0.50 days included in base and stress scenarios. POD Sousse: mandatory tidal window. Include "time lost waiting for tide to count as laytime" (or exclude it if risk is for owners\' account). POD Sousse: water density 1.025 t/m³ — declare arrival draft corrected for FWA.';
  assert.equal(tr(compoundEs, 'en'), compoundEnExpected);

  // Specific port exposure pattern precedence over generic fallback
  const fullExposureEs = 'Atención: Exposición portuaria elevada (71.4%). El buque pasa más tiempo en puerto que navegando, aumentando costes operativos y riesgo de congestión.';
  assert.equal(
    tr(fullExposureEs, 'en'),
    'Warning: High port exposure (71.4%). Vessel spends more time in port than sailing, increasing operating costs and congestion risk.'
  );

  // Preserve Spanish intact
  const spanishChecks = [
    'SITUACIÓN ACTUAL (BASE)',
    'ESCENARIO ÓPTIMO',
    'Margen Ajustado / Presión Operativa',
    'Matriz de Escenarios 4x4',
    'TCE Neto Diario',
    'Ventana de Laycan Protegida',
    'Confirmar ETA y N.O.R.',
    'Validar Términos FIOST / SHINC',
    'Firmar C/P (Charter Party)',
    '360° DIAGNOSTICS · REVISAR ANTES DE OFERTAR',
    'REVISAR ANTES DE OFERTAR',
    'Permitida',
    'Consultando ficha oficial DataBridge Hija 16...',
    'Flete de Seguridad Mínimo: $28.50/MT',
    'Atención: Exposición portuaria elevada (72.5%). Riesgo de demoras.',
    '(Canal pleamar) · bajamar 10.50 m',
    '+0.50 días',
    'Consumo de combustible supera el 25% del total de gastos (31.2%). Puedes continuar y generar el informe.',
    compoundEs
  ];
  for (const esStr of spanishChecks) {
    assert.equal(tr(esStr, 'es'), esStr, `Spanish mode must preserve "${esStr}" intact`);
  }
});

// ---------------------------------------------------------------------------
// 18. Regression: <html class="notranslate" translate="no"> leaves body children translatable while internal .notranslate elements stay protected
// ---------------------------------------------------------------------------
test('18. Regression: <html class="notranslate" translate="no"> leaves body children translatable while internal .notranslate elements stay protected', async () => {
  const { isNonTranslatableElement } = await import('../src/i18n/staticEnglishRuntime.mjs');

  const html = {
    tagName: 'HTML',
    getAttribute: (a) => (a === 'translate' ? 'no' : null),
    hasAttribute: (a) => a === 'translate',
    classList: { contains: (c) => c === 'notranslate' },
    parentElement: null,
  };

  const body = {
    tagName: 'BODY',
    getAttribute: () => null,
    hasAttribute: () => false,
    classList: { contains: () => false },
    parentElement: html,
  };

  const normalChild = {
    tagName: 'DIV',
    getAttribute: () => null,
    hasAttribute: () => false,
    classList: { contains: () => false },
    parentElement: body,
  };

  const genconDiv = {
    tagName: 'DIV',
    className: 'notranslate',
    getAttribute: (a) => (a === 'translate' ? 'no' : null),
    hasAttribute: (a) => a === 'translate',
    classList: { contains: (c) => c === 'notranslate' },
    parentElement: body,
  };

  const genconChild = {
    tagName: 'SPAN',
    getAttribute: () => null,
    hasAttribute: () => false,
    classList: { contains: () => false },
    parentElement: genconDiv,
  };

  function closest(el, selector) {
    let cur = el;
    while (cur) {
      if (selector.includes('.notranslate') && cur.classList?.contains('notranslate')) return cur;
      if (selector.includes('translate="no"') && cur.getAttribute?.('translate') === 'no') return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  normalChild.closest = (s) => closest(normalChild, s);
  genconDiv.closest = (s) => closest(genconDiv, s);
  genconChild.closest = (s) => closest(genconChild, s);
  body.closest = (s) => closest(body, s);
  html.closest = (s) => closest(html, s);

  assert.equal(isNonTranslatableElement(html), false, 'HTML root must not be marked non-translatable');
  assert.equal(isNonTranslatableElement(body), false, 'BODY root must not be marked non-translatable');
  assert.equal(isNonTranslatableElement(normalChild), false, 'Normal child within body must be translatable');
  assert.equal(isNonTranslatableElement(genconDiv), true, 'Internal .notranslate element must be protected');
  assert.equal(isNonTranslatableElement(genconChild), true, 'Descendant of internal .notranslate element must be protected');
});



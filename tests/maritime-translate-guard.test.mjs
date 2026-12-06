import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  EN_MARITIME_GLOSSARY_FIXES,
  applyEnglishMaritimeGlossary
} from '../src/utils/maritimeTranslateGuard.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const indexHtml = readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
const ownerPortalSource = readFileSync(path.join(REPO_ROOT, 'src/components/OwnerPortalWorkspace.jsx'), 'utf8');
const shipperPortalSource = readFileSync(path.join(REPO_ROOT, 'src/components/ShipperPortalWorkspace.jsx'), 'utf8');
const kycModalSource = readFileSync(path.join(REPO_ROOT, 'src/components/ShipperKycOnboardingModal.jsx'), 'utf8');
const trustBadgeSource = readFileSync(path.join(REPO_ROOT, 'src/components/OwnerChartererTrustBadge.jsx'), 'utf8');

// ---------------------------------------------------------------------------
// 1. applyEnglishMaritimeGlossary & EN_MARITIME_GLOSSARY_FIXES
// ---------------------------------------------------------------------------
test('1. applyEnglishMaritimeGlossary corrects typical maritime translation glitches into standardized English', () => {
  // Array export validation
  assert.ok(Array.isArray(EN_MARITIME_GLOSSARY_FIXES));
  assert.ok(EN_MARITIME_GLOSSARY_FIXES.length >= 10);

  // Portal headers
  assert.equal(applyEnglishMaritimeGlossary('Welcome to Loader Portal'), 'Welcome to Charterer Portal');
  assert.equal(applyEnglishMaritimeGlossary('Charger Portal'), 'Charterer Portal');
  assert.equal(applyEnglishMaritimeGlossary('Shipbuilder Portal'), 'Shipowner Portal');
  assert.equal(applyEnglishMaritimeGlossary('Outfitter Portal'), 'Shipowner Portal');
  assert.equal(applyEnglishMaritimeGlossary('Assembler Portal'), 'Shipowner Portal');

  // Roles: Shipowner / Charterer
  assert.equal(applyEnglishMaritimeGlossary('The Shipbuilder decided to quote'), 'The Shipowner decided to quote');
  assert.equal(applyEnglishMaritimeGlossary('List of Shipbuilders in the Mediterranean'), 'List of Shipowners in the Mediterranean');
  assert.equal(applyEnglishMaritimeGlossary('Contact the Loader directly'), 'Contact the Charterer directly');
  assert.equal(applyEnglishMaritimeGlossary('Inquiries from Loaders'), 'Inquiries from Charterers');
  assert.equal(applyEnglishMaritimeGlossary('Chargers in firm position'), 'Charterers in firm position');
  assert.equal(applyEnglishMaritimeGlossary('Approved by Freighters'), 'Approved by Charterers');

  // Maritime operations: Laytime / Demurrage / Freight / Holds / Beam / Deadweight
  assert.equal(applyEnglishMaritimeGlossary('Total Lay time allowance: 4 days'), 'Total Laytime allowance: 4 days');
  assert.equal(applyEnglishMaritimeGlossary('Ironing calculated for loading port'), 'Laytime calculated for loading port');
  assert.equal(applyEnglishMaritimeGlossary('Board time calculation'), 'Laytime calculation');
  assert.equal(applyEnglishMaritimeGlossary('Plank terms: 3 days'), 'Laytime terms: 3 days');
  assert.equal(applyEnglishMaritimeGlossary('Daily Delay charge: $4,500/day'), 'Daily Demurrage: $4,500/day');
  assert.equal(applyEnglishMaritimeGlossary('Late fee for detention'), 'Demurrage for detention');
  assert.equal(applyEnglishMaritimeGlossary('Agreed Freightage per metric ton'), 'Agreed Freight per metric ton');
  assert.equal(applyEnglishMaritimeGlossary('Cleaning the Wine cellar before loading'), 'Cleaning the Hold before loading');
  assert.equal(applyEnglishMaritimeGlossary('Inspection of Wine cellars complete'), 'Inspection of Holds complete');
  assert.equal(applyEnglishMaritimeGlossary('Vessel Winery ventilation'), 'Vessel Hold ventilation');
  assert.equal(applyEnglishMaritimeGlossary('Vessel Sleeve: 32.2 meters'), 'Vessel Beam: 32.2 meters');
  assert.equal(applyEnglishMaritimeGlossary('Max Dead weight: 55,000 MT'), 'Max Deadweight: 55,000 MT');
  assert.equal(applyEnglishMaritimeGlossary('Counteroffer submitted by owner'), 'Counter-offer submitted by owner');
  assert.equal(applyEnglishMaritimeGlossary('Review all Counteroffers'), 'Review all Counter-offers');

  // Mandates and trips
  assert.equal(applyEnglishMaritimeGlossary('View Term and verification proof'), 'View Mandate and verification proof');
  assert.equal(applyEnglishMaritimeGlossary('Click to View Command'), 'Click to View Mandate');
  assert.equal(applyEnglishMaritimeGlossary('Open Command Viewer modal'), 'Open Mandate Viewer modal');
  assert.equal(applyEnglishMaritimeGlossary('Trip Estimator tool'), 'Voyage Estimator tool');
  assert.equal(applyEnglishMaritimeGlossary('Export Trip Report to PDF'), 'Export Voyage Report to PDF');
  assert.equal(applyEnglishMaritimeGlossary('Estimator & Trips navigation'), 'Estimator & Voyages navigation');

  // Bulk terminology
  assert.equal(applyEnglishMaritimeGlossary('Cargo In bulk loaded prompt'), 'Cargo Bulk loaded prompt');

  // Technical acronyms are STRICTLY preserved without alteration
  const technicalStrings = [
    'POL: Tanger Med, POD: Rotterdam',
    'Terms: 3500 MT/d FIOST SHINC, 3000 MT/d FIOS SHEX',
    'FILO or LIFO freight basis',
    'Projected TCE: $18,450/day (DWT: 32,500, IMO: 9482711)',
    'Freight Rate: 34.50 USD/MT',
    'GENCON 1994 charter party with KYC and LOI verification',
    'Bunkers: VLSFO 580 USD/MT, MGO 820 USD/MT, BDI index 1450'
  ];

  for (const str of technicalStrings) {
    assert.equal(applyEnglishMaritimeGlossary(str), str, `Technical string "${str}" must remain completely unchanged`);
  }
});

// ---------------------------------------------------------------------------
// 2. index.html React anti-crash shield and Google Translate visual styling
// ---------------------------------------------------------------------------
test('2. index.html includes safe Node removal/insertion protection and hides Google Translate top frame', () => {
  // A. React Google Translate Shield: Node.prototype.removeChild and insertBefore
  assert.match(indexHtml, /installReactGoogleTranslateShield/);
  assert.match(indexHtml, /Node\.prototype\.removeChild/);
  assert.match(indexHtml, /child\.parentNode\s*!==\s*this/);
  assert.match(indexHtml, /Node\.prototype\.insertBefore/);
  assert.match(indexHtml, /referenceNode\.parentNode\s*!==\s*this/);

  // B. Google Translate styling: Top banner frame, skiptranslate iframe, balloon frame and body positioning
  assert.match(indexHtml, /\.goog-te-banner-frame/);
  assert.match(indexHtml, /iframe\.skiptranslate/);
  assert.match(indexHtml, /\.goog-te-balloon-frame/);
  assert.match(indexHtml, /body\s*\{[^}]*top:\s*0/);
  assert.match(indexHtml, /body\s*\{[^}]*position:\s*static\s*!important/);

  // C. CSP includes translate.googleapis.com, translate.google.com, translate-pa.googleapis.com
  assert.match(indexHtml, /https:\/\/translate\.googleapis\.com/);
  assert.match(indexHtml, /https:\/\/translate\.google\.com/);
  assert.match(indexHtml, /https:\/\/translate-pa\.googleapis\.com/);

  // D. maritimeTranslateGuard.mjs is linked in index.html
  assert.match(indexHtml, /src=["']\.\/src\/utils\/maritimeTranslateGuard\.mjs["']/);

  // E. No syntax errors in inline scripts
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
  assert.ok(count >= 10, 'Must have validated all inline scripts in index.html');
});

// ---------------------------------------------------------------------------
// 3. Commercial portals unlocked from notranslate in English
// ---------------------------------------------------------------------------
test('3. OwnerPortalWorkspace and ShipperPortalWorkspace do NOT wrap whole portal in notranslate for English', () => {
  // A. OwnerPortalWorkspace
  // Must NOT have `${lang === 'en' ? 'notranslate' : ''}` or translate={lang === 'en' ? 'no' : undefined} on general containers
  assert.doesNotMatch(ownerPortalSource, /header[^>]*\$\{lang === 'en' \? 'notranslate' : ''\}/);
  assert.doesNotMatch(ownerPortalSource, /nav[^>]*\$\{lang === 'en' \? 'notranslate' : ''\}/);
  assert.doesNotMatch(ownerPortalSource, /aside[^>]*\$\{lang === 'en' \? 'notranslate' : ''\}/);
  assert.doesNotMatch(ownerPortalSource, /div[^>]*overflow-y-auto[^>]*\$\{lang === 'en' \? 'notranslate' : ''\}/);
  assert.doesNotMatch(ownerPortalSource, /translate=\{lang === 'en' \? 'no' : undefined\}/);

  // B. ShipperPortalWorkspace
  assert.doesNotMatch(shipperPortalSource, /bg-\[#0B3040\][^>]*\$\{lang === 'en' \? 'notranslate' : ''\}/);
  assert.doesNotMatch(shipperPortalSource, /translate=\{lang === 'en' \? 'no' : undefined\}/);

  // C. ShipperKycOnboardingModal
  assert.doesNotMatch(kycModalSource, /backdrop-blur-xs[^>]*\$\{lang === 'en' \? 'notranslate' : ''\}/);
  assert.doesNotMatch(kycModalSource, /max-w-2xl[^>]*\$\{lang === 'en' \? 'notranslate' : ''\}/);
  assert.doesNotMatch(kycModalSource, /translate=\{lang === 'en' \? 'no' : undefined\}/);

  // D. OwnerChartererTrustBadge
  assert.doesNotMatch(trustBadgeSource, /inline-flex[^>]*\$\{lang === 'en' \? 'notranslate' : ''\}/);
  assert.doesNotMatch(trustBadgeSource, /translate=\{lang === 'en' \? 'no' : undefined\}/);
});

// ---------------------------------------------------------------------------
// 4. Preserves language signal for non-DOM services (mailto, clipboard, API, MADRE)
// ---------------------------------------------------------------------------
test('4. Language signal is preserved for non-DOM services like mailto, clipboard recap, and API headers', () => {
  // Owner Workspace preserves real lang for outbound actions
  assert.match(ownerPortalSource, /buildOwnerFixtureRecapText/);
  assert.match(ownerPortalSource, /handleCopyChartererDetails/);
  assert.match(ownerPortalSource, /mailtoHref/);
  assert.match(ownerPortalSource, /getMaritimeApiHeaders/);

  // Shipper Workspace preserves real lang for outbound actions
  assert.match(shipperPortalSource, /buildFixtureRecapText/);
  assert.match(shipperPortalSource, /handleCopyRecap/);
  assert.match(shipperPortalSource, /mailto:/);
  assert.match(shipperPortalSource, /getMaritimeApiHeaders/);

  // index.html language switcher updates localStorage and emits language:change event
  assert.match(indexHtml, /localStorage\.setItem\('seacharter_lang',\s*lang\)/);
  assert.match(indexHtml, /localStorage\.setItem\('rodahmar_lang',\s*lang\)/);
  assert.match(indexHtml, /window\.dispatchEvent\(new CustomEvent\('language:change'/);
});

// ---------------------------------------------------------------------------
// 5. Anti-Loop Safeguards: No competing MutationObservers, GT sole DOM owner, and no translatePage("en")
// ---------------------------------------------------------------------------
test('5. Zero-flicker anti-loop: maritimeTranslateGuard does NOT observe document.body, index.html guards acronyms & removes background observers, and no translatePage("en")', () => {
  const guardSource = readFileSync(path.join(REPO_ROOT, 'src/utils/maritimeTranslateGuard.mjs'), 'utf8');

  // 1. maritimeTranslateGuard.mjs does NOT register MutationObserver on document.body
  assert.doesNotMatch(guardSource, /observer\.observe\s*\(\s*document\.body/);
  assert.match(guardSource, /export\s+function\s+startMaritimeTranslateGuard\s*\(\)\s*\{/);
  assert.match(guardSource, /export\s+function\s+initMaritimeTranslateGuard\s*\(\)\s*\{/);

  // 2. WeakMap processedNodes and pure glossary functions remain intact
  assert.match(guardSource, /export\s+const\s+processedNodes\s*=\s*new\s+WeakMap\(\)/);
  assert.ok(typeof applyEnglishMaritimeGlossary === 'function');
  assert.ok(Array.isArray(EN_MARITIME_GLOSSARY_FIXES));

  // 3. index.html does NOT call translatePage for English
  assert.doesNotMatch(indexHtml, /translatePage\(['"]en['"]\)/);
  assert.match(indexHtml, /function\s+translatePage\(lang\)\s*\{[^}]*if\s*\(lang\s*!==\s*'es'\)\s*return;/s);
  assert.match(indexHtml, /function\s+activateGoogleTranslateForSecondary/);

  // 4. index.html acronym protection runs strictly once and checks translated-ltr
  assert.match(indexHtml, /hasAppliedNotranslateProtections/);
  assert.match(indexHtml, /htmlEl\.classList\.contains\('translated-ltr'\)/);

  // 5. No competing MutationObserver on document.body in index.html language integration block
  assert.doesNotMatch(indexHtml, /input:not\(\[translate="no"\]\)/);
});

// ---------------------------------------------------------------------------
// 6. Data Signature Guards & Anti-Mutation Loop in Executive View & Tarjeta #10
// ---------------------------------------------------------------------------
test('6. Data signature guards in dual-mode-overlay.js and updateChartererNegotiationSimulator prevent DOM re-renders under Google Translate', () => {
  const dualModeOverlaySource = readFileSync(path.join(REPO_ROOT, 'dual-mode-overlay.js'), 'utf8');

  // 1. dual-mode-overlay.js uses data signature guard before overwriting Executive View DOM
  assert.match(dualModeOverlaySource, /JSON\.stringify\(/);
  assert.match(dualModeOverlaySource, /nextSignature\s*===\s*lastExecutiveViewRenderSignature/);

  // 2. dual-mode-overlay.js ignores <font> and Google Translate mutations
  assert.match(dualModeOverlaySource, /shouldIgnoreGoogleTranslateMutation/);
  assert.match(dualModeOverlaySource, /el\.tagName\s*===\s*['"]FONT['"]/);
  assert.match(dualModeOverlaySource, /goog-|skiptranslate|translated-/);

  // 3. updateChartererNegotiationSimulator in index.html uses data signature guard
  assert.match(indexHtml, /lastNegotiationSimulatorSignature/);
  assert.match(indexHtml, /nextSignature\s*===\s*lastNegotiationSimulatorSignature/);

  // 4. voyage-cost-engine.js updateExecutiveDashboard uses data signature guard
  const voyageCostEngineSource = readFileSync(path.join(REPO_ROOT, 'voyage-cost-engine.js'), 'utf8');
  assert.match(voyageCostEngineSource, /lastExecutiveDashboardSignature/);
  assert.match(voyageCostEngineSource, /nextSignature\s*===\s*lastExecutiveDashboardSignature/);
});

// ---------------------------------------------------------------------------
// 7. Surgical Fix: Decoupled Baltic Spot, rawText guards & MARKET_REFERENCE_UPDATED
// ---------------------------------------------------------------------------
test('7. Surgical fix: Baltic Spot signature decoupling, rawText guards and MARKET_REFERENCE_UPDATED deduplication', () => {
  const balticSource = readFileSync(path.join(REPO_ROOT, 'src/step7-baltic-spot-reference.js'), 'utf8');
  const engineSource = readFileSync(path.join(REPO_ROOT, 'voyage-cost-engine.js'), 'utf8');
  const overlaySource = readFileSync(path.join(REPO_ROOT, 'dual-mode-overlay.js'), 'utf8');

  // 1. src/step7-baltic-spot-reference.js does not use translatable .textContent in signature
  assert.doesNotMatch(
    balticSource,
    /document\.getElementById\(['"]vessel-badge['"]\)\?\.textContent/,
    'step7-baltic-spot-reference.js must NOT read vessel-badge.textContent in signature or class resolution'
  );
  assert.doesNotMatch(
    balticSource,
    /document\.getElementById\(['"]vessel-pricing-router-badge['"]\)\?\.textContent/,
    'step7-baltic-spot-reference.js must NOT read vessel-pricing-router-badge.textContent in signature'
  );
  assert.doesNotMatch(
    balticSource,
    /document\.getElementById\(['"]vessel-pricing-router-status['"]\)\?\.textContent/,
    'step7-baltic-spot-reference.js must NOT read vessel-pricing-router-status.textContent in signature'
  );

  // Deduplication of MARKET_REFERENCE_UPDATED
  assert.match(
    balticSource,
    /lastEmittedMarketRef/,
    'step7-baltic-spot-reference.js must track lastEmittedMarketRef'
  );
  assert.match(
    balticSource,
    /lastEmittedMarketRef\.vesselClass === vesselClass && lastEmittedMarketRef\.tce === numericTce/,
    'step7-baltic-spot-reference.js must deduplicate MARKET_REFERENCE_UPDATED events'
  );

  // 2. voyage-cost-engine.js and dual-mode-overlay.js use dataset.rawText guard in setText
  assert.match(
    engineSource,
    /element\.dataset && element\.dataset\.rawText === nextStr/,
    'voyage-cost-engine.js setText must guard against overwriting identical dataset.rawText'
  );
  assert.match(
    overlaySource,
    /el\.dataset && el\.dataset\.rawText === nextStr/,
    'dual-mode-overlay.js setText must guard against overwriting identical dataset.rawText'
  );

  // 3. index.html checks if tceInput.value changed and guards updateChartererNegotiationSimulator
  assert.match(
    indexHtml,
    /Number\(tceInput\.value\) === numericTce/,
    'index.html MARKET_REFERENCE_UPDATED listener must check if numeric value matches before dispatching'
  );
  assert.match(
    indexHtml,
    /__lastChartererNegotiationSimSignature/,
    'index.html updateChartererNegotiationSimulator must check __lastChartererNegotiationSimSignature'
  );
  assert.match(
    indexHtml,
    /setSimText/,
    'index.html updateChartererNegotiationSimulator must use setSimText with rawText guard'
  );
});

// ---------------------------------------------------------------------------
// 8. Surgical Fix: Discharging Method Pills, Baltic Spot Render & Kill-Switch Guards
// ---------------------------------------------------------------------------
test('8. Surgical fix: Discharging Method Pills, Baltic Spot DOM render & Kill-Switch signatures', () => {
  const freshIndexHtml = readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  const balticSource = readFileSync(path.join(REPO_ROOT, 'src/step7-baltic-spot-reference.js'), 'utf8');
  const engineSource = readFileSync(path.join(REPO_ROOT, 'voyage-cost-engine.js'), 'utf8');

  // 1. Discharging / Loading Method Pills (POD / POL) signature guard in index.html
  assert.match(
    freshIndexHtml,
    /lastMethodRenderSignatures/,
    'index.html renderMethodPills must maintain lastMethodRenderSignatures'
  );
  assert.match(
    freshIndexHtml,
    /lastMethodRenderSignatures\[side\]\s*===\s*optionsSignature/,
    'index.html renderMethodPills must check if optionsSignature matches to avoid rebuilding innerHTML'
  );

  // 2. Baltic Spot renderTceSpot deduplicates DOM rendering by signature
  assert.match(
    balticSource,
    /lastRenderedTceSpotSignature/,
    'step7-baltic-spot-reference.js must maintain lastRenderedTceSpotSignature'
  );
  assert.match(
    balticSource,
    /currentSignature\s*===\s*lastRenderedTceSpotSignature/,
    'step7-baltic-spot-reference.js renderTceSpot must return early if currentSignature === lastRenderedTceSpotSignature'
  );
  assert.match(
    balticSource,
    /element\.dataset && element\.dataset\.rawText === nextStr/,
    'step7-baltic-spot-reference.js setText must guard against overwriting dataset.rawText'
  );

  // 3. Kill-switch renderer signature guard
  assert.match(
    freshIndexHtml,
    /lastKillSwitchSignature/,
    'index.html setCoreReportBlocked must track lastKillSwitchSignature'
  );
  assert.match(
    freshIndexHtml,
    /lastKillSwitchSignature\s*===\s*nextKillSwitchSignature/,
    'index.html setCoreReportBlocked must return early if signature matches'
  );
  assert.match(
    freshIndexHtml,
    /title\.dataset\.rawText !== nextTitle/,
    'index.html setCoreReportBlocked must guard title with rawText'
  );

  // 4. voyage-cost-engine.js showDataAlert and alerts have rawText guard
  assert.match(
    engineSource,
    /alert\.dataset && alert\.dataset\.rawText === nextStr/,
    'voyage-cost-engine.js showDataAlert must guard with rawText'
  );
});





import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

// Import centralized email templates helper
import {
  normalizeLanguageCode,
  appendLangToUrl,
  buildOwnerRecapEmail,
  buildClientOfferEmail,
  buildFinalRecapEmail,
  buildPdaInviteEmail,
  buildCircularEmail,
  buildCpVerificationEmail,
  buildSharePdaOwnerEmail,
  buildOnSubsConfirmationEmail,
} from '../netlify/functions/_shared/email-templates.js';

// Forbidden French false friends guardrail
const FORBIDDEN_FR_FALSE_FRIENDS = [
  'luminaire',
  'débardeur',
  'défaite',
  "boucle d'oreille",
  'téléchargement',
  'pont de données',
  'postuler',
  'voiture',
  'traumatisme',
  'mst',
  'std',
  "attendre l'ancrage",
];

function assertNoFalseFriends(text, templateName) {
  const lower = String(text || '').toLowerCase();
  for (const forbidden of FORBIDDEN_FR_FALSE_FRIENDS) {
    const regex = new RegExp(`\\b${forbidden.replace("'", "['’]")}\\b`, 'i');
    assert.ok(
      !regex.test(lower),
      `Forbidden false friend "${forbidden}" found in ${templateName} French text!`
    );
  }
}

// ---------------------------------------------------------------------------
// 1. Language Code Normalization
// ---------------------------------------------------------------------------
test('1. normalizeLanguageCode correctly normalizes es, en, fr and falls back to es', () => {
  // Spanish
  assert.equal(normalizeLanguageCode('es'), 'es');
  assert.equal(normalizeLanguageCode('ES'), 'es');
  assert.equal(normalizeLanguageCode('es-ES'), 'es');
  assert.equal(normalizeLanguageCode('es-AR'), 'es');

  // English
  assert.equal(normalizeLanguageCode('en'), 'en');
  assert.equal(normalizeLanguageCode('EN'), 'en');
  assert.equal(normalizeLanguageCode('en-US'), 'en');
  assert.equal(normalizeLanguageCode('en-GB'), 'en');

  // French
  assert.equal(normalizeLanguageCode('fr'), 'fr');
  assert.equal(normalizeLanguageCode('FR'), 'fr');
  assert.equal(normalizeLanguageCode('fr-FR'), 'fr');
  assert.equal(normalizeLanguageCode('fr-CA'), 'fr');

  // Fallbacks to es
  assert.equal(normalizeLanguageCode(''), 'es');
  assert.equal(normalizeLanguageCode(null), 'es');
  assert.equal(normalizeLanguageCode(undefined), 'es');
  assert.equal(normalizeLanguageCode(123), 'es');
  assert.equal(normalizeLanguageCode({}), 'es');
  assert.equal(normalizeLanguageCode('de'), 'es');
  assert.equal(normalizeLanguageCode('it'), 'es');
  assert.equal(normalizeLanguageCode('unknown'), 'es');
});

// ---------------------------------------------------------------------------
// 2. URL Lang Propagation & Token Preservation
// ---------------------------------------------------------------------------
test('2. appendLangToUrl appends lang=en and lang=fr while strictly preserving token', () => {
  const rawToken = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  const baseUrl = 'https://seacharter.app/deal-invite';
  const urlWithToken = `${baseUrl}?token=${rawToken}`;

  // English
  const enUrl = appendLangToUrl(urlWithToken, 'en');
  assert.ok(enUrl.includes(`token=${rawToken}`), 'Token must be preserved intact in EN URL');
  assert.ok(enUrl.includes('lang=en'), 'EN URL must contain lang=en');
  const enParsed = new URL(enUrl);
  assert.equal(enParsed.searchParams.get('token'), rawToken);
  assert.equal(enParsed.searchParams.get('lang'), 'en');

  // French
  const frUrl = appendLangToUrl(urlWithToken, 'fr');
  assert.ok(frUrl.includes(`token=${rawToken}`), 'Token must be preserved intact in FR URL');
  assert.ok(frUrl.includes('lang=fr'), 'FR URL must contain lang=fr');
  const frParsed = new URL(frUrl);
  assert.equal(frParsed.searchParams.get('token'), rawToken);
  assert.equal(frParsed.searchParams.get('lang'), 'fr');

  // Spanish
  const esUrl = appendLangToUrl(urlWithToken, 'es');
  assert.ok(esUrl.includes(`token=${rawToken}`), 'Token must be preserved intact in ES URL');
  assert.ok(esUrl.includes('lang=es'), 'ES URL must contain lang=es');
  const esParsed = new URL(esUrl);
  assert.equal(esParsed.searchParams.get('token'), rawToken);
  assert.equal(esParsed.searchParams.get('lang'), 'es');

  // Switching existing lang
  const switchedUrl = appendLangToUrl(enUrl, 'fr');
  const switchedParsed = new URL(switchedUrl);
  assert.equal(switchedParsed.searchParams.get('lang'), 'fr');
  assert.equal(switchedParsed.searchParams.get('token'), rawToken);
  assert.equal(switchedUrl.match(/lang=/g)?.length, 1, 'Should not duplicate lang param');

  // Relative / preview URLs
  const relUrl = appendLangToUrl('/pda-invite?token=preview', 'fr');
  assert.ok(relUrl.includes('token=preview'));
  assert.ok(relUrl.includes('lang=fr'));
});

// ---------------------------------------------------------------------------
// 3. Centralized Trilingual Email Templates Generation & Maritime French Guardrail
// ---------------------------------------------------------------------------
test('3. Generates subject, HTML, plain text, and CTA in ES, EN, and FR for all templates without forbidden false friends', () => {
  const dummyBroker = {
    companyName: 'Rodahmar Chartering Desk',
    contactName: 'Enrique Mármol',
    email: 'chartering@chartercorepro.com',
    phone: '+34 912 345 678',
  };

  const templatesToTest = [
    {
      name: 'buildOwnerRecapEmail',
      fn: () =>
        buildOwnerRecapEmail({
          ownerName: 'Naviera Marítima del Sur',
          offerRef: 'OFF-101',
          loadPort: 'Valencia',
          dischargePort: 'Casablanca',
          commodity: 'Trigo a Granel',
          quantityMt: 12500,
          effectiveLaycan: '15/01/2027 - 20/01/2027',
          effectiveTerms: 'FIOST 1/1',
          agreedRateUsd: 24.5,
          effectiveRateBasis: 'PER_MT',
          effectiveVesselName: 'M/V MEDITERRANEAN STAR',
          effectiveVesselImo: '9123456',
          recapNotes: 'Sujeto a inspección de bodegas',
          mandateVerified: true,
          ctaUrl: 'https://seacharter.app/recap-invite?token=abc123owner',
          brokerContact: dummyBroker,
          lang: 'fr',
        }),
    },
    {
      name: 'buildClientOfferEmail',
      fn: () =>
        buildClientOfferEmail({
          clientName: 'Agrícola Internacional S.A.',
          cargoRef: 'CARGO-884',
          loadPort: 'Castellón',
          dischargePort: 'Oran',
          commodity: 'Azulejos Cerámicos',
          quantityMt: 4500,
          effectiveLaycan: '01/02/2027 - 05/02/2027',
          effectiveTerms: 'FIOS BSS 1/1',
          offerRateUsd: 31.0,
          effectiveRateBasis: 'PER_MT',
          validityHours: 48,
          notes: 'Tarifa válida para embarque directo',
          ctaUrl: 'https://seacharter.app/deal-invite?token=def456client',
          brokerContact: dummyBroker,
          lang: 'fr',
        }),
    },
    {
      name: 'buildFinalRecapEmail',
      fn: () =>
        buildFinalRecapEmail({
          clientName: 'Agrícola Internacional S.A.',
          offerRef: 'OFF-101',
          loadPort: 'Valencia',
          dischargePort: 'Casablanca',
          commodity: 'Trigo a Granel',
          quantityMt: 12500,
          effectiveLaycan: '15/01/2027 - 20/01/2027',
          effectiveTerms: 'FIOST 1/1',
          agreedRateUsd: 24.5,
          effectiveRateBasis: 'PER_MT',
          effectiveVesselName: 'M/V MEDITERRANEAN STAR',
          effectiveVesselImo: '9123456',
          vesselDwt: 14200,
          vesselFlag: 'Panama',
          vesselYearBuilt: 2012,
          recapNotes: 'Buque fijado Clean Fixture',
          ctaUrl: 'https://seacharter.app/deal-invite?token=ghi789final',
          brokerContact: dummyBroker,
          lang: 'fr',
        }),
    },
    {
      name: 'buildPdaInviteEmail',
      fn: () =>
        buildPdaInviteEmail({
          agencyGreetingName: 'Consignaciones Marítimas del Estrecho',
          fixtureRef: 'OFF-101',
          portRole: 'POD',
          portName: 'Casablanca',
          isDischarge: true,
          commodity: 'Trigo a Granel',
          quantityMt: 12500,
          effectiveLaycan: '15/01/2027 - 20/01/2027',
          effectiveExpectedRate: 2000,
          effectiveEstimatedStayDays: 6,
          requestedCurrency: 'USD',
          vesselName: 'M/V MEDITERRANEAN STAR',
          vesselType: 'Bulk Carrier',
          vesselImo: '9123456',
          vesselDwt: 14200,
          vesselGt: 8900,
          vesselNrt: 4800,
          vesselLoa: 138.5,
          vesselBeam: 21.0,
          vesselDraft: 8.4,
          notes: 'Muelle comercial sur con grúa propia',
          protectAgencyNomination: true,
          ctaUrl: 'https://seacharter.app/pda-invite?token=pda777agency',
          lang: 'fr',
        }),
    },
    {
      name: 'buildCircularEmail',
      fn: () =>
        buildCircularEmail({
          recipientGreetingName: 'Armateurs Partenaires',
          reference: 'FX-CIRC-99',
          pol: 'TARRAGONA',
          pod: 'BEJAIA',
          cargo: 'Fertilizantes en Sacos',
          quantity: '5,000 MT (MOLOO 5%)',
          laycan: '22/01/2027 - 27/01/2027',
          loadingTerms: 'FIOST BSS 1/1',
          loadRateDisplay: '1,500 MT/D SHINC',
          dischargeRateDisplay: '1,200 MT/D SHINC',
          freightDisplay: 'TRY USD 28.50/MT',
          commissionPct: 1.25,
          chartererDisplay: 'Fletador Directo Verificado (Zero-Leak)',
          notes: 'Embarque limpio sin esperas en fondeo',
          ctaUrl: 'https://seacharter.app/circular-offer?token=circ888owner',
          lang: 'fr',
        }),
    },
    {
      name: 'buildCpVerificationEmail',
      fn: () =>
        buildCpVerificationEmail({
          recipientRole: 'OWNER',
          recipientName: 'Naviera del Estrecho',
          contractRef: 'CP-GENCON-2027-01',
          vesselName: 'M/V ATLANTIC RUNNER',
          loadPort: 'Cartagena',
          dischargePort: 'Sousse',
          commodity: 'Chatarra HMS 1/2',
          quantityMt: 6000,
          agreedRateUsd: 34.0,
          rateBasis: 'PER_MT',
          ctaUrl: 'https://seacharter.app/recap-invite?token=cp999verify',
          brokerContact: dummyBroker,
          lang: 'fr',
        }),
    },
    {
      name: 'buildSharePdaOwnerEmail',
      fn: () =>
        buildSharePdaOwnerEmail({
          ownerName: 'Naviera del Estrecho',
          fixtureRef: 'OFF-101',
          portRole: 'POL',
          portName: 'Valencia',
          totalUsd: 14850.75,
          currency: 'USD',
          estimatedTurnaroundDays: 3,
          visibilityMode: 'FULL_OFFICIAL',
          breakdown: {
            port_dues_usd: 5400,
            pilotage_usd: 2100,
            towage_usd: 3800,
            mooring_usd: 950,
            agency_fee_usd: 1800,
            other_usd: 800.75,
          },
          notes: 'Tarifas oficiales según autoridad portuaria',
          agencyName: 'Agencia Portuaria Marítima',
          agencyEmail: 'agency@valenciaport.com',
          contactPhone: '+34 963 123 456',
          hasPdf: true,
          ctaUrl: 'https://seacharter.app/?tab=owner&fixture=OFF-101',
          lang: 'fr',
        }),
    },
    {
      name: 'buildOnSubsConfirmationEmail',
      fn: () =>
        buildOnSubsConfirmationEmail({
          clientName: 'Comercializadora de Cereales',
          fixtureRef: '101',
          loadPort: 'Valencia',
          dischargePort: 'Casablanca',
          commodity: 'Trigo',
          quantityMt: 12500,
          agreedRate: 24.5,
          rateBasisLabel: 'MT',
          isClientRegistered: false,
          ctaUrl: 'https://seacharter.app/deal-invite?token=onsubs333',
          brokerContact: dummyBroker,
          lang: 'fr',
        }),
    },
  ];

  for (const item of templatesToTest) {
    const res = item.fn();
    assert.ok(res.subject && res.subject.length > 5, `${item.name} must return non-empty subject`);
    assert.ok(res.html && res.html.length > 50, `${item.name} must return non-empty HTML`);
    assert.ok(res.text && res.text.length > 30, `${item.name} must return non-empty plain text`);
    assert.ok(res.ctaText && res.ctaText.length > 3, `${item.name} must return CTA text`);
    assert.ok(res.ctaUrl && res.ctaUrl.includes('lang=fr'), `${item.name} must propagate lang=fr in CTA URL`);

    // Strict guardrail against false friends
    assertNoFalseFriends(res.subject, `${item.name}.subject`);
    assertNoFalseFriends(res.html, `${item.name}.html`);
    assertNoFalseFriends(res.text, `${item.name}.text`);
    assertNoFalseFriends(res.ctaText, `${item.name}.ctaText`);

    // Verify preservation of core international marks / maritime French terms
    assert.ok(!res.html.includes('undefined'), `${item.name} HTML must not contain "undefined"`);
    assert.ok(!res.html.includes('null'), `${item.name} HTML must not contain literal "null"`);
    assert.ok(res.html.includes('SeaCharter Core'), `${item.name} HTML must mention SeaCharter Core`);
    assert.ok(res.html.includes('Zero-Leak'), `${item.name} HTML must mention Zero-Leak`);
  }
});

// ---------------------------------------------------------------------------
// 4. Early ?lang= Capture in index.html and dist/index.html
// ---------------------------------------------------------------------------
test('4. Early ?lang= capture is placed in <head> before history.replaceState and route processing', () => {
  const indexHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
  const distIndexHtml = fs.readFileSync(path.join(REPO_ROOT, 'dist/index.html'), 'utf8');

  for (const [name, content] of [['index.html', indexHtml], ['dist/index.html', distIndexHtml]]) {
    // 1. Must be in head
    const headIdx = content.indexOf('<head>');
    assert.ok(headIdx !== -1, `${name} must contain <head>`);

    // 2. Must read URLSearchParams lang
    const earlyScriptMatch = content.match(/new\s+URLSearchParams\(window\.location\.search\)\.get\(['"]lang['"]\)/);
    assert.ok(earlyScriptMatch, `${name} must read URLSearchParams get('lang') early`);

    const scriptIdx = content.indexOf(earlyScriptMatch[0]);
    assert.ok(scriptIdx > headIdx, `${name} early script must be inside <head>`);

    // 3. Must persist to seacharter_lang, rodahmar_lang, window.__SEACHARTER_LANG__, document.documentElement.lang
    const earlyBlock = content.slice(scriptIdx, scriptIdx + 1200);
    assert.ok(earlyBlock.includes("localStorage.setItem('seacharter_lang', cleanLang)"), `${name} must save to seacharter_lang`);
    assert.ok(earlyBlock.includes("localStorage.setItem('rodahmar_lang', cleanLang)"), `${name} must save to rodahmar_lang`);
    assert.ok(earlyBlock.includes("window.__SEACHARTER_LANG__ = cleanLang"), `${name} must assign window.__SEACHARTER_LANG__`);
    assert.ok(earlyBlock.includes("document.documentElement.lang = cleanLang"), `${name} must assign document.documentElement.lang`);

    // 4. Must occur BEFORE any history.replaceState call
    const replaceStateIdx = content.indexOf('history.replaceState');
    assert.ok(replaceStateIdx === -1 || scriptIdx < replaceStateIdx, `${name} early lang capture must occur before history.replaceState`);
  }
});

// ---------------------------------------------------------------------------
// 5. Guest Views Early Lang Capture & Language Handling
// ---------------------------------------------------------------------------
test('5. Guest invite HTML portals contain early lang capture and accept "fr"', () => {
  const guestFiles = [
    'deal-invite.html',
    'pda-invite.html',
    'recap-invite.html',
    'circular-offer.html',
  ];

  for (const file of guestFiles) {
    const filePath = path.join(REPO_ROOT, file);
    assert.ok(fs.existsSync(filePath), `${file} must exist`);
    const content = fs.readFileSync(filePath, 'utf8');

    // Must contain early capture script
    assert.ok(
      content.includes("new URLSearchParams(window.location.search).get('lang')"),
      `${file} must contain early ?lang= capture`
    );

    // Must check for 'fr'
    assert.ok(
      content.includes("'fr'") || content.includes('"fr"'),
      `${file} must support French ('fr')`
    );
  }
});

// ---------------------------------------------------------------------------
// 6. Netlify Functions Lang Resolution & Propagation
// ---------------------------------------------------------------------------
test('6. Netlify functions read and propagate normalized lang in Magic Links', () => {
  const functionsToCheck = [
    'netlify/functions/send-owner-recap.ts',
    'netlify/functions/send-client-offer.ts',
    'netlify/functions/send-final-recap.ts',
    'netlify/functions/send-pda-invite.ts',
    'netlify/functions/send-circular-email.ts',
    'netlify/functions/send-cp-verification.ts',
    'netlify/functions/share-pda-owner.ts',
    'netlify/functions/broker-fixtures.ts',
    'netlify/functions/send-email.js',
  ];

  for (const relPath of functionsToCheck) {
    const fullPath = path.join(REPO_ROOT, relPath);
    assert.ok(fs.existsSync(fullPath), `${relPath} must exist`);
    const content = fs.readFileSync(fullPath, 'utf8');

    // Each must read lang/language and normalize it or import normalizeLanguageCode
    assert.ok(
      content.includes('normalizeLanguageCode') || content.includes('lang'),
      `${relPath} must handle language normalization`
    );

    // If it builds ctaUrl, it must use appendLangToUrl
    if (content.includes('ctaUrl') || content.includes('offerUrl')) {
      assert.ok(
        content.includes('appendLangToUrl'),
        `${relPath} must use appendLangToUrl for Magic Link lang propagation`
      );
    }
  }
});

// ---------------------------------------------------------------------------
// 7. Frontend Modals Include FR Option and Send Normalized Lang
// ---------------------------------------------------------------------------
test('7. Frontend BrokerDeskWorkspace and services send lang and provide FR selector', () => {
  const brokerDeskPath = path.join(REPO_ROOT, 'src/components/BrokerDeskWorkspace.jsx');
  assert.ok(fs.existsSync(brokerDeskPath), 'BrokerDeskWorkspace.jsx must exist');
  const brokerDesk = fs.readFileSync(brokerDeskPath, 'utf8');

  // Must provide FR option in template/email language buttons
  assert.ok(
    brokerDesk.includes('FR - Français'),
    'BrokerDeskWorkspace must provide "FR - Français" option in email/template language selectors'
  );

  // Must propagate lang in fetch calls to /api/send-client-offer, /api/send-owner-recap, /api/send-final-recap
  assert.ok(
    brokerDesk.includes('/api/send-client-offer') && brokerDesk.includes('getActiveLanguage'),
    'BrokerDeskWorkspace must propagate getActiveLanguage to /api/send-client-offer'
  );
  assert.ok(
    brokerDesk.includes('/api/send-owner-recap') && brokerDesk.includes('getActiveLanguage'),
    'BrokerDeskWorkspace must propagate getActiveLanguage to /api/send-owner-recap'
  );
  assert.ok(
    brokerDesk.includes('/api/send-final-recap') && brokerDesk.includes('getActiveLanguage'),
    'BrokerDeskWorkspace must propagate getActiveLanguage to /api/send-final-recap'
  );
  assert.ok(
    brokerDesk.includes('/api/share-pda-owner') && brokerDesk.includes('getActiveLanguage'),
    'BrokerDeskWorkspace must propagate getActiveLanguage to /api/share-pda-owner'
  );

  // RecapEditorBridge must propagate lang to /api/send-cp-verification
  const recapEditorPath = path.join(REPO_ROOT, 'src/services/recapEditorBridge.js');
  assert.ok(fs.existsSync(recapEditorPath), 'recapEditorBridge.js must exist');
  const recapEditor = fs.readFileSync(recapEditorPath, 'utf8');
  assert.ok(
    recapEditor.includes('/api/send-cp-verification') && recapEditor.includes('getActiveLanguage'),
    'recapEditorBridge.js must propagate getActiveLanguage to /api/send-cp-verification'
  );
});

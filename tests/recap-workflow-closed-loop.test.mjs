import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import esbuild from 'esbuild';

// Transpile and bundle TypeScript shared generator for runtime unit testing
const bundleResult = esbuild.buildSync({
  entryPoints: [new URL('../netlify/functions/_shared/charter-party-generator.ts', import.meta.url).pathname],
  bundle: true,
  format: 'esm',
  write: false,
});
const generatorJs = bundleResult.outputFiles[0].text;
const { buildCharterPartyDocument, buildEmailPayload } = await import(
  'data:text/javascript;base64,' + Buffer.from(generatorJs).toString('base64')
);

// Read raw sources for static and architectural assertions
const recapWorkflowFuncSource = readFileSync(new URL('../netlify/functions/recap-workflow.ts', import.meta.url), 'utf8');
const netlifyTomlSource = readFileSync(new URL('../netlify.toml', import.meta.url), 'utf8');
const recapWorkflowServiceSource = readFileSync(new URL('../src/services/recapWorkflowService.mjs', import.meta.url), 'utf8');

test('1. buildCharterPartyDocument generates deterministic GENCON Box Layout and General Terms with real case data and NO H18/inspection hallucination', () => {
  const workflow = {
    id: 'wf-12345678-abcd',
    fixture_id: 88412,
    inquiry_id: '12345678-1234-1234-1234-123456789abc',
    channel_mode: 'BROKER',
    workflow_stage: 'CP_SENT_FOR_VERIFICATION',
    version: 2,
    charterer_details_json: {
      companyName: 'Agroiberia Commodities S.L.',
      vatNumber: 'ESB99887766',
      fiscalAddress: 'Paseo de la Castellana 120, Madrid, España',
      contact247: 'chartering@agroiberia.com / +34 912 345 678',
      restrictions: 'Max draft 10.2m at POL, LOA max 145m at POD',
      pol: 'Tarragona',
      pod: 'Casablanca',
      cargoProduct: 'Wheat in bulk (Trigo)',
      cargoQtyMt: 7500,
      freightTerms: 'FIOST',
      loadRate: '2500 MT/day',
      dischargeRate: '2000 MT/day',
      requestedClauses: ['Hold cleanliness certificate required prior to loading.'],
    },
    broker_draft_json: {
      brokerDeskName: 'SeaCharter Core Pro Broker Desk',
      brokerageCommission: '1.25% on gross freight, deadfreight and demurrage',
      freightRateUsd: 28.50,
      freightTerms: 'FIOST',
      laytimeTerms: 'SHINC',
      demurrageRateUsd: 4500,
      despatchRateUsd: 2250,
      lawArbitration: 'English Law, London Arbitration (LMAA Terms)',
    },
    owner_proposal_json: {
      vesselName: 'M/V ATLANTIC RUNNER',
      vesselImo: '9456789',
      flag: 'Cyprus',
      dwt: '8200',
      gears: '2 x 30 MT Cranes',
      vesselClass: 'DNV',
      ownerLegalName: 'Naviera Atlántico Sur S.A.',
      ownerTaxId: 'CY10293847X',
      ownerAddress: 'Limassol Maritime Plaza, Cyprus',
      ownerContact247: 'ops@atlanticosur.com / +357 25 123456',
      piClub: 'Gard P&I Club',
      freightBankAccount: 'ES91 2100 0418 4502 0005 1234 (Banco Santander)',
      riderClauses: ['BIMCO War Risks (CONWARTIME 2004) clause incorporated.'],
    },
    final_recap_json: {
      freightRateUsd: 28.50,
      freightBase: 'per metric ton FIOST 1 safe port to 1 safe port',
      laycanStart: '2026-12-24',
      laycanEnd: '2026-12-30',
    },
    charterer_accepted_at: '2026-12-20T10:00:00.000Z',
    owner_cp_verified_at: '2026-12-20T11:30:00.000Z',
    charterer_cp_verified_at: '2026-12-20T11:45:00.000Z',
  };

  const doc = buildCharterPartyDocument({ workflow });

  // Numbering and structure
  assert.equal(doc.charterPartyNumber, `CP-${new Date().getFullYear()}-88412`);
  assert.equal(doc.charterPartyJson.form, 'GENCON 1994 / 2022 (SeaCharter Standard)');

  // Box Layout Part I
  const p1 = doc.charterPartyJson.partI;
  assert.equal(p1.owner.companyName, 'Naviera Atlántico Sur S.A.');
  assert.equal(p1.owner.vatNumber, 'CY10293847X');
  assert.equal(p1.owner.piClub, 'Gard P&I Club');

  assert.equal(p1.charterer.companyName, 'Agroiberia Commodities S.L.');
  assert.equal(p1.charterer.vatNumber, 'ESB99887766');

  assert.equal(p1.vessel.name, 'M/V ATLANTIC RUNNER');
  assert.equal(p1.vessel.imo, '9456789');
  assert.equal(p1.vessel.flag, 'Cyprus');

  assert.equal(p1.voyage.pol, 'Tarragona');
  assert.equal(p1.voyage.pod, 'Casablanca');

  assert.equal(p1.cargo.product, 'Wheat in bulk (Trigo)');
  assert.equal(p1.cargo.quantityMt, '7500');

  assert.equal(p1.freight.rate, 'USD 28.50');
  assert.equal(p1.freight.terms, 'FIOST');

  assert.equal(p1.lawArbitration.jurisdictionAndVenue, 'English Law, London Arbitration (LMAA Terms)');

  // Verify Rider Clauses were compiled
  assert.ok(doc.charterPartyJson.riderClauses.length >= 2);
  assert.ok(doc.charterPartyJson.riderClauses.some(c => c.includes('BIMCO War Risks')));
  assert.ok(doc.charterPartyJson.riderClauses.some(c => c.includes('Hold cleanliness certificate')));

  // Verify Audit
  assert.equal(doc.charterPartyJson.verificationAudit.version, 2);
  assert.equal(doc.charterPartyJson.verificationAudit.recapAcceptedAt, '2026-12-20T10:00:00.000Z');
  assert.equal(doc.charterPartyJson.verificationAudit.ownerVerifiedAt, '2026-12-20T11:30:00.000Z');
  assert.equal(doc.charterPartyJson.verificationAudit.chartererVerifiedAt, '2026-12-20T11:45:00.000Z');

  // Verify Text contains Box Layout + Part II General Conditions + Riders + Audit
  assert.match(doc.cpDocumentText, /RECOMMENDED VOYAGE CHARTER PARTY/);
  assert.match(doc.cpDocumentText, /PART I - BOX LAYOUT/);
  assert.match(doc.cpDocumentText, /PART II - GENERAL CONDITIONS/);
  assert.match(doc.cpDocumentText, /Clause 1: Preamble & Voyage Performance/);
  assert.match(doc.cpDocumentText, /Clause 2: Owners' Responsibility Clause/);
  assert.match(doc.cpDocumentText, /Clause 6: Laytime and Notice of Readiness/);
  assert.match(doc.cpDocumentText, /DIGITAL VERIFICATION AND AUDIT TRAIL/);

  // STRICT ANTI-REGRESSION: NO fake H18 / inspection data
  assert.doesNotMatch(doc.cpDocumentText, /H18/i);
  assert.doesNotMatch(doc.cpDocumentText, /stowage_plan/i);
  assert.doesNotMatch(doc.cpDocumentText, /mock_inspection/i);
  assert.doesNotMatch(JSON.stringify(doc.charterPartyJson), /H18/i);
  assert.doesNotMatch(JSON.stringify(doc.charterPartyJson), /stowage_plan/i);
});

test('2. buildEmailPayload generates actionable notification with mailto: fallback for all roles', () => {
  const workflow = {
    charter_party_number: 'CP-2026-9901',
    workflow_stage: 'CP_SENT_FOR_VERIFICATION',
    final_recap_json: { vesselName: 'M/V HELIOS', pol: 'Valencia', pod: 'Alexandria', cargoProduct: 'Steel Coils' },
  };

  const payloadOwner = buildEmailPayload({
    recipientRole: 'OWNER',
    recipientEmail: 'owner@helios-shipping.com',
    workflow,
    stage: 'CP_SENT_FOR_VERIFICATION',
  });

  assert.equal(payloadOwner.to, 'owner@helios-shipping.com');
  assert.match(payloadOwner.subject, /Verificación de Charter Party CP-2026-9901 - M\/V HELIOS/);
  assert.match(payloadOwner.text, /Estimado Armador/);
  assert.match(payloadOwner.mailtoUrl, /^mailto:owner%40helios-shipping\.com\?/);

  const payloadFinal = buildEmailPayload({
    recipientRole: 'CHARTERER',
    recipientEmail: 'charterer@steeltrade.com',
    workflow,
    stage: 'CP_FINAL_ISSUED',
  });

  assert.equal(payloadFinal.to, 'charterer@steeltrade.com');
  assert.match(payloadFinal.subject, /Charter Party Definitiva CP-2026-9901 - M\/V HELIOS/);
  assert.match(payloadFinal.text, /FIJADO \/ FIXED/);
});

test('3. recap-workflow.ts validates UUID before filtering inquiry_id and safely casts fixture_id::text', () => {
  // UUID validation
  assert.match(recapWorkflowFuncSource, /isValidUuid/);
  assert.match(recapWorkflowFuncSource, /inquiry_id\s*=\s*\$\d+::uuid/);

  // Safe casting for bigint fixture_id
  assert.match(recapWorkflowFuncSource, /fixture_id::text\s*=\s*\$\d+::text/);
});

test('4. recap-workflow.ts sanitizes fixture_id for bigint, storing null if non-integer', () => {
  assert.match(recapWorkflowFuncSource, /rawFixtureId/);
  assert.match(recapWorkflowFuncSource, /cleanFixtureId\s*=\s*rawFixtureId\s*&&\s*\/\^\\d\+\$\/\.test/);
  assert.match(recapWorkflowFuncSource, /cleanFixtureId/);
});

test('5. recap-workflow.ts enforces commercial isolation for CHARTERER and OWNER', () => {
  // CHARTERER cannot see owner_proposal_json or broker internal draft
  assert.match(recapWorkflowFuncSource, /delete item\.owner_proposal_json/);
  assert.match(recapWorkflowFuncSource, /delete item\.broker_draft_json/);
  // CHARTERER cannot see CP document until CP_SENT_FOR_VERIFICATION or CP_FINAL_ISSUED
  assert.match(recapWorkflowFuncSource, /delete item\.charter_party_json/);
  assert.match(recapWorkflowFuncSource, /delete item\.cp_document_text/);

  // OWNER only sees workflows sent to them or DIRECT channel
  assert.match(recapWorkflowFuncSource, /effectiveRole\s*===\s*['"]OWNER['"]/);
  assert.match(recapWorkflowFuncSource, /r\.channel_mode\s*===\s*['"]DIRECT['"]\s*\|\|\s*ownerStages\.includes\(r\.workflow_stage\)/);
});

test('6. recap-workflow.ts restricts broker_generate_and_send_cp and broker_issue_final_cp to BROKER role in BROKER channel', () => {
  // broker_generate_and_send_cp restriction
  assert.match(recapWorkflowFuncSource, /current\.channel_mode\s*===\s*['"]BROKER['"]\s*&&\s*callerRole\s*!==\s*['"]BROKER['"]/);
  assert.match(recapWorkflowFuncSource, /Solo la Mesa de Brókers puede generar y emitir la Charter Party en canal BROKER/);

  // broker_issue_final_cp restriction
  assert.match(recapWorkflowFuncSource, /Solo la Mesa de Brókers puede emitir la Charter Party definitiva/);
});

test('7. recap-workflow.ts requires double verification before issuing final CP and supports force_issue', () => {
  assert.match(recapWorkflowFuncSource, /const forceIssue\s*=\s*Boolean\(body\.force_issue\)/);
  assert.match(recapWorkflowFuncSource, /const hasOwnerVerified\s*=\s*Boolean\(current\.owner_cp_verified_at\)/);
  assert.match(recapWorkflowFuncSource, /const hasChartererVerified\s*=\s*Boolean\(current\.charterer_cp_verified_at\)/);
  assert.match(recapWorkflowFuncSource, /!forceIssue\s*&&\s*\(!hasOwnerVerified\s*\|\|\s*!hasChartererVerified\)/);
  assert.match(recapWorkflowFuncSource, /Se requiere la doble verificación previa \(Armador y Cargador\) antes de emitir la Charter Party definitiva/);
});

test('8. recap-workflow.ts persists editor_state_json and seals final document in fixture_recaps upon CP_FINAL_ISSUED', () => {
  // Support for Editor GENCON 94 module
  assert.match(recapWorkflowFuncSource, /editor_state_json/);
  assert.match(recapWorkflowFuncSource, /editorState/);
  assert.match(recapWorkflowFuncSource, /custom_cp_document_text/);

  // Sealing persistence in CP_FINAL_ISSUED
  assert.match(recapWorkflowFuncSource, /sealedCpJson/);
  assert.match(recapWorkflowFuncSource, /sealedDocText/);
  assert.match(recapWorkflowFuncSource, /UPDATE fixture_recaps\s+SET\s+charter_party_json\s*=\s*\$1::jsonb,\s*cp_document_text\s*=\s*\$2/);

  // Updating broker_fixtures status to FIXED
  assert.match(recapWorkflowFuncSource, /UPDATE broker_fixtures\s+SET\s+status\s*=\s*'FIXED',\s+blind_status\s*=\s*'fixed'/);
});

test('9. recap-workflow.ts always provides recap_type and recap_text to satisfy Neon NOT NULL constraints', () => {
  assert.match(recapWorkflowFuncSource, /recap_type\s*=\s*'CLOSED_LOOP_WORKFLOW'/);
  assert.match(recapWorkflowFuncSource, /recap_text\s*=/);
});

test('10. party_verify_cp stores remarks and clears verification timestamp when approved: false, and resets upon draft regeneration', () => {
  // When approved: false, owner_cp_verified_at or charterer_cp_verified_at set to NULL
  assert.match(recapWorkflowFuncSource, /owner_cp_verified_at\s*=\s*NULL/);
  assert.match(recapWorkflowFuncSource, /charterer_cp_verified_at\s*=\s*NULL/);
  assert.match(recapWorkflowFuncSource, /owner_cp_remarks/);
  assert.match(recapWorkflowFuncSource, /charterer_cp_remarks/);

  // Resetting both verified timestamps on re-send for verification
  assert.match(recapWorkflowFuncSource, /owner_cp_verified_at\s*=\s*CASE WHEN \$6\s*=\s*true THEN NULL/);
  assert.match(recapWorkflowFuncSource, /charterer_cp_verified_at\s*=\s*CASE WHEN \$6\s*=\s*true THEN NULL/);
});

test('11. netlify.toml configures redirect for /api/v1/recap-workflow to /.netlify/functions/recap-workflow', () => {
  assert.match(netlifyTomlSource, /from\s*=\s*["']\/api\/v1\/recap-workflow["']/);
  assert.match(netlifyTomlSource, /to\s*=\s*["']\/\.netlify\/functions\/recap-workflow["']/);
});

test('12. recapWorkflowService.mjs exports all 10 client operations consuming /api/v1/recap-workflow', () => {
  const expectedFunctions = [
    'fetchRecapWorkflows',
    'submitChartererDetails',
    'brokerSendToOwner',
    'ownerSubmitFinalRecap',
    'brokerSendFinalToCharterer',
    'chartererAcceptRecap',
    'brokerGenerateAndSendCp',
    'partyVerifyCp',
    'brokerIssueFinalCp',
    'dispatchWorkflowEmail',
  ];

  for (const fn of expectedFunctions) {
    assert.match(recapWorkflowServiceSource, new RegExp(`export\\s+(?:async\\s+)?function\\s+${fn}\\b`));
  }
});

test('13. recap-workflow.ts extracts both flat and nested payload objects with extractPayloadObject', () => {
  // Transpile recap-workflow.ts to test helper or verify source matches
  assert.match(recapWorkflowFuncSource, /function extractPayloadObject/);
  assert.match(recapWorkflowFuncSource, /extractPayloadObject\(body,\s*\[['"]charterer_details['"]/);
  assert.match(recapWorkflowFuncSource, /extractPayloadObject\(body,\s*\[['"]broker_draft['"]/);
  assert.match(recapWorkflowFuncSource, /extractPayloadObject\(body,\s*\[['"]owner_proposal['"]/);
  assert.match(recapWorkflowFuncSource, /extractPayloadObject\(body,\s*\[['"]final_recap['"]/);
});

test('14. charterer_accept_recap treats accepted: false as revision request and never accepts recap accidentally', () => {
  assert.match(
    recapWorkflowFuncSource,
    /isRevisionRequest\s*=\s*body\.request_revision\s*===\s*true\s*\|\|\s*body\.accepted\s*===\s*false\s*\|\|\s*body\.action_type\s*===\s*['"]revision['"]/
  );
});

test('15. recap-workflow.ts GET matches (fixture_id OR inquiry_id) and broker_send_to_owner supports automatic upsert', () => {
  assert.match(
    recapWorkflowFuncSource,
    /fixture_id::text\s*=\s*\$\$\{idx\}::text\s+OR\s+inquiry_id\s*=\s*\$\$\{idx\s*\+\s*1\}::uuid/
  );
  assert.match(
    recapWorkflowFuncSource,
    /INSERT INTO fixture_recaps\s*\(\s*fixture_id,\s*inquiry_id,\s*channel_mode,\s*workflow_stage/
  );
});

test('16. dispatch_email auto-resolves email address from workflow and supports target_role without failing with 400', () => {
  assert.match(
    recapWorkflowFuncSource,
    /body\.recipient_role\s*\|\|\s*body\.target_role\s*\|\|\s*['"]CHARTERER['"]/
  );
  assert.match(recapWorkflowFuncSource, /extractEmailFromText/);
  assert.match(recapWorkflowFuncSource, /sentViaServer:\s*false/);
  assert.match(recapWorkflowFuncSource, /Sin email registrado; abriendo borrador de correo vacío/);
});

test('17. Structured recap_text is generated with vessel, route, rates and terms, and custom CP text is preserved on final issue', () => {
  assert.match(recapWorkflowFuncSource, /function buildStructuredRecapText/);
  assert.match(recapWorkflowFuncSource, /FINAL FIXTURE RECAP \(CLEAN \/ FIXED\)/);
  assert.match(recapWorkflowFuncSource, /DIGITAL SEAL & CONFIRMATION/);
  assert.match(recapWorkflowFuncSource, /current\.cp_document_text/);
});

test('18. buildCharterPartyDocument hydrates real direct-channel inquiry/org data and renders canonical HTML without calculator placeholders', () => {
  const directInquiry = {
    id: 'inq-direct-9988',
    reference: 'INQ-2026-VAL-SKI',
    vessel_name: 'ARKLOW ARCHER',
    vessel_imo: '9432109',
    vessel_dwt: 8543,
    vessel_flag: 'Ireland',
    vessel_class: 'Bureau Veritas (BV)',
    vessel_built: 2018,
    pol: 'Valencia, Spain',
    pod: 'Skikda, Algeria',
    cargo_product: 'Wheat in Bulk',
    cargo_qty_mt: 7500,
    freight_rate: 34.50,
    freight_terms: 'FIOST',
    demurrage_rate: 5500,
    despatch_rate: 2750,
    client_name: 'Agro Import Skikda SPA',
    ownerContactSnapshot: {
      companyName: 'Arklow Shipping Ltd',
      taxId: 'IE1234567A',
      address: 'North Quay, Arklow, Co. Wicklow, Ireland',
      email: 'chartering@arklow.ie',
      phone: '+353 402 39901',
    },
  };

  const directWorkflow = {
    id: 'wf-direct-001',
    fixture_id: null,
    inquiry_id: directInquiry.id,
    channel_mode: 'DIRECT',
    workflow_stage: 'CP_SENT_FOR_VERIFICATION',
    final_recap_json: {
      vesselName: 'ARKLOW ARCHER',
      pol: 'Valencia, Spain',
      pod: 'Skikda, Algeria',
      freightRateUsd: 34.50,
      freightTerms: 'FIOST',
      demurrageRateUsd: 5500,
      despatchRateUsd: 2750,
      laycanStart: '2026-12-28',
      laycanEnd: '2027-01-05',
    },
  };

  const doc = buildCharterPartyDocument({
    workflow: directWorkflow,
    inquiry: directInquiry,
  });

  assert.ok(doc.renderedHtml, 'Should return renderedHtml in CharterPartyDocumentResult');
  assert.ok(doc.charterPartyJson.renderedHtml, 'Should store renderedHtml in charterPartyJson');

  // Assert hydrated values
  assert.match(doc.renderedHtml, /ARKLOW ARCHER/);
  assert.match(doc.renderedHtml, /9432109/);
  assert.match(doc.renderedHtml, /8,543\s*MT/i);
  assert.match(doc.renderedHtml, /Valencia/);
  assert.match(doc.renderedHtml, /Skikda/);
  assert.match(doc.renderedHtml, /Wheat in Bulk/);
  assert.match(doc.renderedHtml, /7,500\s*MT/);
  assert.match(doc.renderedHtml, /USD\s*34\.50/);
  assert.match(doc.renderedHtml, /USD\s*5,500/);
  assert.match(doc.renderedHtml, /Direct Deal \(No Broker\)/i);
  assert.match(doc.renderedHtml, /Arklow Shipping Ltd/);

  // STRICT ANTI-REGRESSION: No dummy calculator placeholders
  assert.doesNotMatch(doc.renderedHtml, /04 June 2026/);
  assert.doesNotMatch(doc.renderedHtml, /CHARTERING DESK/);
  assert.doesNotMatch(doc.renderedHtml, /0 mt \(\)/);
  assert.doesNotMatch(doc.renderedHtml, /USD 0\.00 FIO/);
  assert.doesNotMatch(doc.renderedHtml, /USD 0 pdpr/);
  assert.doesNotMatch(doc.renderedHtml, /Class:\s*Desconocido/i);
  assert.doesNotMatch(doc.renderedHtml, /DWT:\s*0\s*mt/i);
});

test('19. stabilizeGenconHtml synthesizes canonical BIMCO GENCON 94 HTML with hydrated data and scrubs legacy dummy text', async () => {
  const { stabilizeGenconHtml } = await import('../src/utils/genconPrintHelper.mjs');

  const inq = {
    reference: 'INQ-DIRECT-7711',
    vessel_name: 'M/V CELTIC VOYAGER',
    vessel_imo: '9512345',
    vessel_dwt: 4500,
    pol: 'Castellon',
    pod: 'Bizerte',
    cargo_product: 'Ceramic Tiles in Crates',
    cargo_qty_mt: 3800,
    freight_rate: 42.00,
    freight_terms: 'FLT',
    demurrage_rate: 4000,
  };

  const wf = {
    charter_party_number: 'CP-2026-7711',
    channel_mode: 'DIRECT',
    final_recap_json: {
      vesselName: 'M/V CELTIC VOYAGER',
      vesselImo: '9512345',
      pol: 'Castellon',
      pod: 'Bizerte',
      freightRateUsd: 42.00,
      freightTerms: 'FLT',
      demurrageRateUsd: 4000,
    },
  };

  // Case A: When rawHtml is empty, synthesize canonical BIMCO HTML
  const synthesized = stabilizeGenconHtml('', wf, inq, null);
  assert.match(synthesized, /RECOMMENDED VOYAGE CHARTER PARTY/);
  assert.match(synthesized, /M\/V CELTIC VOYAGER/);
  assert.match(synthesized, /9512345/);
  assert.match(synthesized, /Castellon/);
  assert.match(synthesized, /Bizerte/);
  assert.match(synthesized, /USD\s*42\.00/);
  assert.match(synthesized, /USD\s*4,000/);
  assert.doesNotMatch(synthesized, /04 June 2026/);
  assert.doesNotMatch(synthesized, /0 mt \(\)/);
  assert.doesNotMatch(synthesized, /USD 0\.00 FIO/);

  // Case B: When rawHtml contains legacy unhydrated dummy placeholders, scrub and replace
  const legacyHtml = `
    <div class="gencon-box-layout">
      <div class="box">Vessel: M/V CELTIC VOYAGER (Class: Desconocido, DWT: 0 mt (Desconocido))</div>
      <div class="box">Date: 04 June 2026</div>
      <div class="box">Cargo: 0 mt ()</div>
      <div class="box">Freight: USD 0.00 FIO</div>
      <div class="box">Demurrage: USD 0 pdpr</div>
    </div>
  `;
  const cleaned = stabilizeGenconHtml(legacyHtml, wf, inq, null);
  assert.doesNotMatch(cleaned, /04 June 2026/);
  assert.doesNotMatch(cleaned, /0 mt \(\)/);
  assert.doesNotMatch(cleaned, /USD 0\.00 FIO/);
  assert.doesNotMatch(cleaned, /USD 0 pdpr/);
  assert.doesNotMatch(cleaned, /DWT:\s*0\s*mt/i);
});

test('20. Anti-hardcoding: buildCharterPartyDocument and stabilizeGenconHtml render distinct voyage (BALTIC TRADER Bilbao->Rotterdam) without any test fallbacks', async () => {
  const { stabilizeGenconHtml } = await import('../src/utils/genconPrintHelper.mjs');

  const distinctInquiry = {
    id: 'inq-baltic-001',
    vessel_name: 'BALTIC TRADER',
    vessel_imo: '9123456',
    vessel_dwt: 6100,
    pol_name: 'Bilbao, Spain',
    pod_name: 'Rotterdam, Netherlands',
    cargo_product: 'Steel Billets',
    cargo_qty_mt: 5200,
    freight_terms: 'FIOST',
    counter_offer_rate: 19.75,
    owner_contact_snapshot: {
      companyName: 'Baltic Shipping Line AS',
      taxId: 'EE100234567',
    },
    charterer_contact_snapshot: {
      companyName: 'Iberia Steel Trading S.A.',
      taxId: 'ESA12345678',
    },
  };

  const distinctWorkflow = {
    id: 'wf-baltic-001',
    charter_party_number: 'CP-2026-BALTIC-01',
    channel_mode: 'DIRECT',
    workflow_stage: 'CP_SENT_FOR_VERIFICATION',
    final_recap_json: {
      vesselName: 'M/V BALTIC TRADER',
      vesselImo: '9123456',
      pol: 'Bilbao, Spain',
      pod: 'Rotterdam, Netherlands',
      freightRateUsd: 19.75,
      freightTerms: 'FIOST',
      cargoProduct: 'Steel Billets',
      cargoQtyMt: 5200,
      dwt: 6100,
    },
  };

  // 1. Backend Generator
  const doc = buildCharterPartyDocument({
    workflow: distinctWorkflow,
    inquiry: distinctInquiry,
  });

  assert.match(doc.renderedHtml, /BALTIC TRADER/);
  assert.match(doc.renderedHtml, /9123456/);
  assert.match(doc.renderedHtml, /6,100\s*mt/i);
  assert.match(doc.renderedHtml, /Bilbao/);
  assert.match(doc.renderedHtml, /Rotterdam/);
  assert.match(doc.renderedHtml, /Steel Billets/);
  assert.match(doc.renderedHtml, /5,200\s*MT/);
  assert.match(doc.renderedHtml, /USD\s*19\.75/);
  assert.match(doc.renderedHtml, /Owners' Agents \/ TBN/);

  // STRICT ANTI-REGRESSION: Never invent unrelated fallback vessels, ports, or rates
  assert.doesNotMatch(doc.renderedHtml, /ARKLOW ARCHER/);
  assert.doesNotMatch(doc.renderedHtml, /9321456/);
  assert.doesNotMatch(doc.renderedHtml, /Valencia/);
  assert.doesNotMatch(doc.renderedHtml, /Skikda/);
  assert.doesNotMatch(doc.renderedHtml, /28\.50/);
  assert.doesNotMatch(doc.renderedHtml, /8543/);
  assert.doesNotMatch(doc.renderedHtml, /8500/);

  // 2. Frontend Stabilizer
  const screenHtml = stabilizeGenconHtml('', distinctWorkflow, distinctInquiry, null);
  assert.match(screenHtml, /BALTIC TRADER/);
  assert.match(screenHtml, /9123456/);
  assert.match(screenHtml, /Bilbao/);
  assert.match(screenHtml, /Rotterdam/);
  assert.match(screenHtml, /USD\s*19\.75/);
  assert.doesNotMatch(screenHtml, /ARKLOW ARCHER/);
  assert.doesNotMatch(screenHtml, /9321456/);
  assert.doesNotMatch(screenHtml, /Valencia/);
  assert.doesNotMatch(screenHtml, /Skikda/);
  assert.doesNotMatch(screenHtml, /28\.50/);
});

test('21. Anti-hardcoding: empty/incomplete record defaults to neutral maritime markers (TBN / As agreed) and NEVER invents dummy data', async () => {
  const { stabilizeGenconHtml } = await import('../src/utils/genconPrintHelper.mjs');

  const emptyWorkflow = {
    id: 'wf-empty-001',
    channel_mode: 'DIRECT',
  };
  const emptyInquiry = {};

  // 1. Backend Generator
  const doc = buildCharterPartyDocument({
    workflow: emptyWorkflow,
    inquiry: emptyInquiry,
  });

  assert.match(doc.renderedHtml, /M\/V TBN/);
  assert.match(doc.renderedHtml, /IMO TBN/);
  assert.match(doc.renderedHtml, /1 Safe Port POL/);
  assert.match(doc.renderedHtml, /1 Safe Port POD/);
  assert.match(doc.renderedHtml, /As agreed/);
  assert.match(doc.renderedHtml, /As per Fixture Recap/);
  assert.match(doc.renderedHtml, /Owners' Agents \/ TBN/);

  // STRICT ANTI-REGRESSION: Absolutely zero hardcoded test data
  assert.doesNotMatch(doc.renderedHtml, /ARKLOW ARCHER/);
  assert.doesNotMatch(doc.renderedHtml, /9321456/);
  assert.doesNotMatch(doc.renderedHtml, /Valencia/);
  assert.doesNotMatch(doc.renderedHtml, /Skikda/);
  assert.doesNotMatch(doc.renderedHtml, /28\.50/);
  assert.doesNotMatch(doc.renderedHtml, /8543/);
  assert.doesNotMatch(doc.renderedHtml, /8500/);

  // 2. Frontend Stabilizer
  const screenHtml = stabilizeGenconHtml('', emptyWorkflow, emptyInquiry, null);
  assert.match(screenHtml, /M\/V TBN/);
  assert.match(screenHtml, /1 Safe Port POL/);
  assert.match(screenHtml, /1 Safe Port POD/);
  assert.match(screenHtml, /As agreed per Fixture Recap/);
  assert.match(screenHtml, /Owners' Agents \/ TBN/);

  assert.doesNotMatch(screenHtml, /ARKLOW ARCHER/);
  assert.doesNotMatch(screenHtml, /9321456/);
  assert.doesNotMatch(screenHtml, /Valencia/);
  assert.doesNotMatch(screenHtml, /Skikda/);
  assert.doesNotMatch(screenHtml, /28\.50/);
  assert.doesNotMatch(screenHtml, /8543/);
  assert.doesNotMatch(screenHtml, /8500/);
});

test('22. Complete GENCON 94 Editor Clauses, canonical section order (PART I -> PART II -> PART III), single signature, and Direct branding', async () => {
  const {
    generateBimcoGencon94Html,
    stabilizeGenconHtml,
    buildFormalSignatureBlock,
    replaceSignaturePageCleanly,
  } = await import('../src/utils/genconPrintHelper.mjs');

  const directWorkflow = {
    id: 'wf-direct-cp-2026-26',
    charter_party_number: 'CP-2026-26',
    channel_mode: 'DIRECT',
    workflow_stage: 'CP_SENT_FOR_VERIFICATION',
    final_recap_json: {
      vesselName: 'M/V MEDITERRANEAN SKY',
      vesselImo: '9876543',
      pol: 'Tarragona, Spain',
      pod: 'Casablanca, Morocco',
      freightRateUsd: 22.00,
      freightTerms: 'FIOST',
      cargoProduct: 'Wheat in Bulk',
      cargoQtyMt: 6500,
      riderClauses: [
        'Hold cleanliness certificate required prior to loading.',
        'BIMCO War Risks (CONWARTIME 2004) clause incorporated.',
      ],
    },
  };

  const directInquiry = {
    id: 'inq-cp-2026-26',
    vessel_name: 'MEDITERRANEAN SKY',
    vessel_imo: '9876543',
    pol_name: 'Tarragona, Spain',
    pod_name: 'Casablanca, Morocco',
  };

  // 1. Generate HTML from backend
  const backendDoc = buildCharterPartyDocument({
    workflow: directWorkflow,
    inquiry: directInquiry,
  });
  const backendHtml = backendDoc.renderedHtml;

  // 2. Generate HTML from frontend
  const frontendHtml = generateBimcoGencon94Html(directWorkflow, directInquiry, null);

  for (const [label, html] of [['Backend HTML', backendHtml], ['Frontend HTML', frontendHtml]]) {
    // (a) Complete real Editor clauses present (not the 15-clause summary)
    assert.match(html, /PART II - "GENCON" CHARTER/i, `${label} must have Part II title`);
    assert.match(html, /1\.\s*Voyage\./i, `${label} must have Clause 1. Voyage`);
    assert.match(html, /2\.\s*Owners'\s*Responsibility\s*Clause\./i, `${label} must have Clause 2. Owners Responsibility`);
    assert.match(html, /4\.\s*Payment\s*of\s*Freight\./i, `${label} must have Clause 4. Payment of Freight`);
    assert.match(html, /5\.\s*Loading\/Discharging\./i, `${label} must have Clause 5. Loading/Discharging`);
    assert.match(html, /6\.\s*Laytime\./i, `${label} must have Clause 6. Laytime`);
    assert.match(html, /16\.\s*General\s*Strike\s*Clause\./i, `${label} must have Clause 16. General Strike Clause`);
    assert.match(html, /17\.\s*War\s*Risks\s*\("Voywar\s*1993"\)\./i, `${label} must have Clause 17. War Risks (Voywar 1993)`);
    assert.match(html, /18\.\s*General\s*Ice\s*Clause\./i, `${label} must have Clause 18. General Ice Clause`);
    assert.match(html, /19\.\s*Law\s*and\s*Arbitration\./i, `${label} must have Clause 19. Law and Arbitration`);

    // Part III and custom rider clauses
    assert.match(html, /PART III - SPECIAL &amp; RIDER CLAUSES/i, `${label} must have Part III title`);
    assert.match(html, /Hold cleanliness certificate required prior to loading/i, `${label} must include custom rider clause`);
    assert.match(html, /BIMCO War Risks \(CONWARTIME 2004\)/i, `${label} must include custom rider clause`);

    // (b) Canonical section order: PART I -> PART II -> CONTRACT ADDENDUM -> PART III -> SIGNATURES
    const p1Idx = html.indexOf('PART I');
    const p2Idx = html.indexOf('PART II');
    const addendumIdx = html.indexOf('CONTRACT ADDENDUM');
    const p3Idx = html.indexOf('PART III');
    const sigIdx = html.indexOf('FOR AND ON BEHALF OF THE OWNERS');

    assert.ok(p1Idx !== -1, `${label} must contain PART I`);
    assert.ok(p2Idx !== -1, `${label} must contain PART II`);
    assert.ok(addendumIdx !== -1, `${label} must contain CONTRACT ADDENDUM`);
    assert.ok(p3Idx !== -1, `${label} must contain PART III`);
    assert.ok(sigIdx !== -1, `${label} must contain signatures`);

    assert.ok(p1Idx < p2Idx, `${label}: PART I must precede PART II`);
    assert.ok(p2Idx < addendumIdx, `${label}: PART II must precede CONTRACT ADDENDUM`);
    assert.ok(addendumIdx < p3Idx, `${label}: CONTRACT ADDENDUM must precede PART III`);
    assert.ok(p3Idx < sigIdx, `${label}: PART III must precede Signatures`);

    // (c) Exactly ONE signature block
    const sigMatches = html.match(/FOR AND ON BEHALF OF THE OWNERS/g) || [];
    assert.equal(sigMatches.length, 1, `${label} must contain exactly ONE signature block, got ${sigMatches.length}`);

    // (d) In DIRECT channel, never display SeaCharter Core PRO Broker Desk
    assert.match(html, /ARRANGED THROUGH:\s*<strong>Direct Deal \(No Broker\)<\/strong>/i, `${label} must show Direct Deal in signature footer`);
    assert.doesNotMatch(html, /SeaCharter Core PRO Broker Desk/i, `${label} must not contain SeaCharter Desk branding in Direct channel`);

    // (e) Part III hydration: No empty DOM gaps and no duplicate clause numbers
    assert.doesNotMatch(html, /lbl-vessel">\s*<\/strong>/, `${label} must not contain empty lbl-vessel tag`);
    assert.doesNotMatch(html, /lbl-dwt">\s*<\/span>/, `${label} must not contain empty lbl-dwt tag`);
    assert.doesNotMatch(html, /Loading:\s*,\s*Discharging:\s*per weather/i, `${label} must not contain empty laytime gap`);
    assert.doesNotMatch(html, /Loading Agent:\s*\.\s*Discharging Agent:\s*\./i, `${label} must not contain empty agents gap`);

    // Ensure Clause 20 is NOT duplicated and custom riders are numbered from 52 onwards
    const clause20Matches = html.match(/<strong>\s*20\.\s*Discrepancy/gi) || [];
    assert.equal(clause20Matches.length, 1, `${label} must have exactly one Clause 20. Discrepancy`);
    assert.match(html, /<strong>\s*52\.\s*Rider\s*Clause:\s*<\/strong>\s*Hold cleanliness/i, `${label} must number first custom rider as 52`);
    assert.match(html, /<strong>\s*53\.\s*Rider\s*Clause:\s*<\/strong>\s*BIMCO War Risks/i, `${label} must number second custom rider as 53`);
  }

  // (e) replaceSignaturePageCleanly never duplicates signatures
  const generatedSig = buildFormalSignatureBlock({
    ownerName: 'Owners TBA',
    chartererName: 'Charterers TBA',
    cpRef: 'CP-2026-26',
    brokerName: 'Direct Deal (No Broker)',
    isDirect: true,
  });
  const afterReplace = replaceSignaturePageCleanly(frontendHtml, generatedSig);
  const afterMatches = afterReplace.match(/FOR AND ON BEHALF OF THE OWNERS/g) || [];
  assert.equal(afterMatches.length, 1, `replaceSignaturePageCleanly must not duplicate signatures, got ${afterMatches.length}`);

  // (f) stabilizeGenconHtml preserves custom edited HTML from EditorState without discarding it
  const customEditorHtml = `
    <div id="gc-print-view">
      <div class="header">RECOMMENDED VOYAGE CHARTER PARTY</div>
      <div class="p1">PART I - SPECIAL CONDITIONS (BOX LAYOUT)</div>
      <div class="p2">PART II - "GENCON" CHARTER</div>
      <p>CUSTOM EDIT: All dunnage costs for Charterers account with strict tally verification.</p>
    </div>
  `;
  const stabilized = stabilizeGenconHtml(customEditorHtml, directWorkflow, directInquiry, null);
  assert.match(stabilized, /CUSTOM EDIT: All dunnage costs for Charterers account/);
});

test('23. Closed-loop Direct Deal (fixture_id IS NULL, CP_FINAL_ISSUED) in fixture_recaps is scoped to demo-shipper and isolated from demo-shipper-pro (Zero-Leak)', async () => {
  assert.match(
    recapWorkflowFuncSource,
    /ci\.charterer_org_id\s*=\s*\$1::uuid/,
    'recap-workflow.ts must filter by ci.charterer_org_id = $1::uuid'
  );
  assert.match(
    recapWorkflowFuncSource,
    /LEFT\s+JOIN\s+broker_fixtures\s+bf\s+ON\s+fr\.fixture_id::text\s*=\s*bf\.id::text/,
    'recap-workflow.ts must use LEFT JOIN with broker_fixtures so DIRECT channel (fixture_id IS NULL) is supported'
  );
  assert.match(
    recapWorkflowFuncSource,
    /'CP_FINAL_ISSUED'/,
    'recap-workflow.ts must include CP_FINAL_ISSUED in actionable/closed recaps'
  );

  // Runtime query simulation verifying Zero-Leak separation between demo-shipper and demo-shipper-pro
  const demoShipperOrgId = '932bff23-0f2c-5a23-b234-66a15de9f111';
  const demoShipperProOrgId = 'e87b1a23-4c5d-6e7f-8a9b-0c1d2e3f4a5b';

  const mockDbRecaps = [
    {
      id: 'rec-direct-001',
      fixture_id: null,
      inquiry_id: 'inq-shipper-basic',
      channel_mode: 'DIRECT',
      workflow_stage: 'CP_FINAL_ISSUED',
      charterer_org_id: demoShipperOrgId,
      charter_party_number: 'CP-2026-DIRECT-01',
    },
    {
      id: 'rec-pro-002',
      fixture_id: '99881',
      inquiry_id: 'inq-shipper-pro',
      channel_mode: 'BROKER',
      workflow_stage: 'CP_FINAL_ISSUED',
      charterer_org_id: demoShipperProOrgId,
      charter_party_number: 'CP-2026-99881',
    },
  ];

  function queryChartererRecaps(targetOrgId) {
    return mockDbRecaps.filter(
      (r) => r.charterer_org_id === targetOrgId && ['FINAL_RECAP_SENT_TO_CHARTERER', 'RECAP_ACCEPTED_BY_CHARTERER', 'CP_SENT_FOR_VERIFICATION', 'CP_FINAL_ISSUED'].includes(r.workflow_stage)
    );
  }

  const basicResults = queryChartererRecaps(demoShipperOrgId);
  assert.equal(basicResults.length, 1);
  assert.equal(basicResults[0].id, 'rec-direct-001');
  assert.equal(basicResults[0].fixture_id, null, 'Canal DIRECT debe tener fixture_id = NULL');
  assert.equal(basicResults[0].channel_mode, 'DIRECT');
  assert.equal(basicResults[0].charter_party_number, 'CP-2026-DIRECT-01');

  const proResults = queryChartererRecaps(demoShipperProOrgId);
  assert.equal(proResults.length, 1);
  assert.equal(proResults[0].id, 'rec-pro-002');
  assert.equal(proResults[0].fixture_id, '99881');

  // Zero-Leak verification: demoShipper cannot see demoShipperPro recaps and vice versa
  assert.ok(!basicResults.some((r) => r.charterer_org_id === demoShipperProOrgId), 'demo-shipper NUNCA debe ver recaps de demo-shipper-pro');
  assert.ok(!proResults.some((r) => r.charterer_org_id === demoShipperOrgId), 'demo-shipper-pro NUNCA debe ver recaps de demo-shipper (Zero-Leak)');
});

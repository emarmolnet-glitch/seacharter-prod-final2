import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import esbuild from 'esbuild';

// Transpile TypeScript shared generator for runtime unit testing
const generatorTsSource = readFileSync(new URL('../netlify/functions/_shared/charter-party-generator.ts', import.meta.url), 'utf8');
const generatorJs = esbuild.transformSync(generatorTsSource, { loader: 'ts', format: 'esm' }).code;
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

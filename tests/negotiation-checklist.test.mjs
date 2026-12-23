import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildNegotiationChecklist,
  normalizeChecklistRole,
} from '../src/utils/negotiationChecklist.mjs';

test('Negotiation Checklist: Role normalization supports BROKER, OWNER, SHIPPER and CHARTERER alias', () => {
  assert.equal(normalizeChecklistRole('BROKER'), 'BROKER');
  assert.equal(normalizeChecklistRole('broker'), 'BROKER');
  assert.equal(normalizeChecklistRole('OWNER'), 'OWNER');
  assert.equal(normalizeChecklistRole('owner'), 'OWNER');
  assert.equal(normalizeChecklistRole('SHIPPER'), 'SHIPPER');
  assert.equal(normalizeChecklistRole('shipper'), 'SHIPPER');
  assert.equal(normalizeChecklistRole('CHARTERER'), 'SHIPPER');
  assert.equal(normalizeChecklistRole('charterer'), 'SHIPPER');
  assert.equal(normalizeChecklistRole(null), 'BROKER');
});

test('Negotiation Checklist: Full progression from Step 1 to Step 6 across BROKER, OWNER, SHIPPER', () => {
  const mandateProof = {
    hasMandate: true,
    status: 'VERIFIED_BY_BROKER',
    isOriginalUnlocked: false,
  };

  // Step 1: Initial Inquiry (Pending quote)
  const step1Inquiry = { id: 'inq-1', status: 'PENDING' };
  const chk1Broker = buildNegotiationChecklist({ role: 'BROKER', inquiry: step1Inquiry, mandateProof });
  const chk1Owner = buildNegotiationChecklist({ role: 'OWNER', inquiry: step1Inquiry, mandateProof });
  const chk1Shipper = buildNegotiationChecklist({ role: 'SHIPPER', inquiry: step1Inquiry, mandateProof });

  assert.equal(chk1Broker.currentStepNumber, 1);
  assert.equal(chk1Broker.steps[0].status, 'COMPLETED');
  assert.equal(chk1Broker.steps[1].status, 'IN_PROGRESS');
  assert.equal(chk1Owner.isUserTurn, true, 'In Step 1, Owner must quote -> isUserTurn = true');
  assert.equal(chk1Broker.isUserTurn, false);
  assert.equal(chk1Shipper.isUserTurn, false);
  assert.equal(chk1Owner.mandateUnlocked, false);

  // Step 2: Owner Quoted
  const step2Inquiry = { id: 'inq-1', status: 'QUOTED', quotedFreightRate: 32.5 };
  const chk2Broker = buildNegotiationChecklist({ role: 'BROKER', inquiry: step2Inquiry, mandateProof });
  const chk2Owner = buildNegotiationChecklist({ role: 'OWNER', inquiry: step2Inquiry, mandateProof });
  const chk2Shipper = buildNegotiationChecklist({ role: 'SHIPPER', inquiry: step2Inquiry, mandateProof });

  assert.equal(chk2Broker.currentStepNumber, 2);
  assert.equal(chk2Broker.steps[0].status, 'COMPLETED');
  assert.equal(chk2Broker.steps[1].status, 'COMPLETED');
  assert.equal(chk2Broker.steps[2].status, 'IN_PROGRESS');
  assert.equal(chk2Broker.isUserTurn, true, 'In Step 2, Broker must emit blind offer -> isUserTurn = true');
  assert.equal(chk2Owner.isUserTurn, false);
  assert.equal(chk2Shipper.isUserTurn, false);

  // Step 3: Blind Offer Sent
  const step3Fixture = { id: 'fix-1', blind_status: 'sent_blind', status: 'FIRM_OFFER' };
  const chk3Broker = buildNegotiationChecklist({ role: 'BROKER', inquiry: step2Inquiry, fixture: step3Fixture, mandateProof });
  const chk3Owner = buildNegotiationChecklist({ role: 'OWNER', inquiry: step2Inquiry, fixture: step3Fixture, mandateProof });
  const chk3Shipper = buildNegotiationChecklist({ role: 'SHIPPER', inquiry: step2Inquiry, fixture: step3Fixture, mandateProof });

  assert.equal(chk3Shipper.currentStepNumber, 3);
  assert.equal(chk3Shipper.steps[2].status, 'COMPLETED');
  assert.equal(chk3Shipper.steps[3].status, 'IN_PROGRESS');
  assert.equal(chk3Shipper.isUserTurn, true, 'In Step 3, Shipper must accept -> isUserTurn = true');
  assert.equal(chk3Broker.isUserTurn, false);
  assert.equal(chk3Owner.isUserTurn, false);

  // Step 4: Acceptance & NDA Unlocked (ON_SUBS)
  const step4Fixture = { id: 'fix-1', blind_status: 'accepted_by_charterer', status: 'ON_SUBS', nda_unlocked_at: '2026-12-21T10:00:00Z' };
  const chk4Broker = buildNegotiationChecklist({ role: 'BROKER', fixture: step4Fixture, mandateProof });
  const chk4Owner = buildNegotiationChecklist({ role: 'OWNER', fixture: step4Fixture, mandateProof });
  const chk4Shipper = buildNegotiationChecklist({ role: 'SHIPPER', fixture: step4Fixture, mandateProof });

  assert.equal(chk4Broker.currentStepNumber, 4);
  assert.equal(chk4Broker.steps[3].status, 'COMPLETED');
  assert.equal(chk4Broker.isUserTurn, true, 'In Step 4, Broker confirms NDA / initiates recap draft');
  assert.equal(chk4Owner.isUserTurn, false);
  assert.equal(chk4Shipper.isUserTurn, false);

  // Step 5: Recap Sent to Owner for Nomination
  const step5Workflow = { workflow_stage: 'SENT_TO_OWNER_FOR_RECAP', sent_to_owner_at: '2026-12-21T11:00:00Z' };
  const chk5Owner = buildNegotiationChecklist({ role: 'OWNER', fixture: step4Fixture, workflow: step5Workflow, mandateProof });
  const chk5Broker = buildNegotiationChecklist({ role: 'BROKER', fixture: step4Fixture, workflow: step5Workflow, mandateProof });
  const chk5Shipper = buildNegotiationChecklist({ role: 'SHIPPER', fixture: step4Fixture, workflow: step5Workflow, mandateProof });

  assert.equal(chk5Owner.currentStepNumber, 5);
  assert.equal(chk5Owner.steps[4].status, 'IN_PROGRESS');
  assert.equal(chk5Owner.isUserTurn, true, 'In Step 5 with SENT_TO_OWNER_FOR_RECAP, Owner must nominate -> isUserTurn = true');
  assert.equal(chk5Broker.isUserTurn, false);
  assert.equal(chk5Shipper.isUserTurn, false);
  assert.equal(chk5Owner.steps[5].status, 'LOCKED_ZERO_LEAK');

  // Verify Step 4 remains 'Aceptada · Pendiente NDA' in Step 5 if nda_unlocked_at is not yet set
  const chk5PendingNda = buildNegotiationChecklist({
    role: 'BROKER',
    fixture: { id: 'fix-recap-pending-nda', blind_status: 'charterer_accepted', client_response_status: 'ACCEPTED_ON_SUBS' },
    workflow: step5Workflow,
    mandateProof,
  });
  assert.equal(chk5PendingNda.steps[3].badge, 'Aceptada · Pendiente NDA', 'Paso 4 no debe marcarse Desbloqueado solo por maxLevel >= 5 si falta nda_unlocked_at');
  assert.equal(chk5PendingNda.steps[3].status, 'IN_PROGRESS');

  // Step 6: CP_FINAL_ISSUED / FIXED
  const step6Workflow = { workflow_stage: 'CP_FINAL_ISSUED', cp_final_issued_at: '2026-12-21T12:00:00Z' };
  const chk6Owner = buildNegotiationChecklist({ role: 'OWNER', workflow: step6Workflow, mandateProof });
  const chk6Broker = buildNegotiationChecklist({ role: 'BROKER', workflow: step6Workflow, mandateProof });
  const chk6Shipper = buildNegotiationChecklist({ role: 'SHIPPER', workflow: step6Workflow, mandateProof });

  assert.equal(chk6Owner.currentStepNumber, 6);
  assert.equal(chk6Owner.completedCount, 6);
  assert.equal(chk6Owner.isUserTurn, false, 'In Step 6 FIXED, isUserTurn must be false');
  assert.equal(chk6Owner.mandateUnlocked, true, 'Owner mandate must be unlocked upon definitive recap');
  assert.equal(chk6Owner.steps[5].status, 'COMPLETED');
  assert.ok(chk6Owner.steps[5].detail.includes('Mandato Original Desbloqueado'));
  assert.equal(chk6Broker.completedCount, 6);
  assert.equal(chk6Shipper.completedCount, 6);
});

test('Negotiation Checklist: Monotonicity guarantee when cargo_inquiries.status is lagging at PENDING', () => {
  // Real world case: workflow reached definitive recap (CP_FINAL_ISSUED), but inquiry row remained in PENDING
  const laggingInquiry = {
    id: 'inq-lag-999',
    status: 'PENDING',
  };

  const finalizedWorkflow = {
    workflow_stage: 'CP_FINAL_ISSUED',
    cp_final_issued_at: '2026-12-21T14:00:00.000Z',
  };

  const mandateProof = {
    hasMandate: true,
    status: 'VERIFIED_BY_BROKER',
  };

  const ownerChecklist = buildNegotiationChecklist({
    role: 'OWNER',
    inquiry: laggingInquiry,
    workflow: finalizedWorkflow,
    mandateProof,
  });

  assert.equal(ownerChecklist.currentStepNumber, 6);
  assert.equal(ownerChecklist.completedCount, 6);
  assert.equal(ownerChecklist.mandateUnlocked, true);
  assert.equal(ownerChecklist.isUserTurn, false);

  // All 6 steps must be marked COMPLETED
  for (let i = 0; i < 6; i++) {
    assert.equal(ownerChecklist.steps[i].status, 'COMPLETED', `Step ${i + 1} must be COMPLETED monotonically`);
    assert.equal(ownerChecklist.steps[i].isCompleted, true);
  }
});

test('Negotiation Checklist: Strict Zero-Leak text isolation for OWNER in steps 1 to 5', () => {
  const confidentialInquiry = {
    id: 'inq-confidential-777',
    status: 'PENDING',
    charterer_name: 'Confidential Cargill Grain SA',
    charterer_email: 'chartering@cargillgrain.com',
    mandate_proof_name: 'MANDATO_ESTRICTO_CONFIDENCIAL_2026.pdf',
    mandate_proof_data: 'data:application/pdf;base64,JVBERi0xL...',
  };

  const priorStages = ['PENDING', 'QUOTED', 'COUNTER_OFFER', 'ON_SUBS', 'SENT_TO_OWNER_FOR_RECAP'];

  for (const stage of priorStages) {
    const chk = buildNegotiationChecklist({
      role: 'OWNER',
      inquiry: confidentialInquiry,
      workflow: { workflow_stage: stage },
    });

    assert.equal(chk.mandateUnlocked, false);
    assert.equal(chk.steps[5].status, 'LOCKED_ZERO_LEAK');
    assert.equal(chk.steps[5].detail, 'Bloqueado Zero-Leak hasta C/P Definitiva');

    const serialized = JSON.stringify(chk);
    assert.ok(!serialized.includes('MANDATO_ESTRICTO_CONFIDENCIAL'), `Leaked file name in stage ${stage}`);
    assert.ok(!serialized.includes('Confidential Cargill Grain'), `Leaked charterer name in stage ${stage}`);
    assert.ok(!serialized.includes('chartering@cargillgrain.com'), `Leaked email in stage ${stage}`);
    assert.ok(!serialized.includes('/proof'), `Leaked /proof route in stage ${stage}`);
  }
});

test('Negotiation Checklist: Handles missing mandate gracefully without blocking steps 2-6', () => {
  const inquiryNoMandate = {
    id: 'inq-nomandate-123',
    status: 'QUOTED',
  };

  const chk = buildNegotiationChecklist({
    role: 'BROKER',
    inquiry: inquiryNoMandate,
    fixture: { ownerQuote: { rate: 25.0 } },
    mandateProof: { hasMandate: false },
  });

  // Step 1 is marked MISSING
  assert.equal(chk.steps[0].status, 'MISSING');
  assert.equal(chk.steps[0].isCompleted, false);

  // Step 2 is still properly evaluated as completed
  assert.equal(chk.steps[1].status, 'COMPLETED');
  assert.equal(chk.currentStepNumber, 2);
  assert.equal(chk.completedCount, 1);
});

test('Negotiation Checklist: Correct turn calculation in Step 5 sub-stages', () => {
  // Scenario A: Draft sent to owner for vessel nomination
  const wfOwnerTurn = { workflow_stage: 'SENT_TO_OWNER_FOR_RECAP' };
  const chkOwner = buildNegotiationChecklist({ role: 'OWNER', workflow: wfOwnerTurn });
  const chkBroker = buildNegotiationChecklist({ role: 'BROKER', workflow: wfOwnerTurn });
  const chkShipper = buildNegotiationChecklist({ role: 'SHIPPER', workflow: wfOwnerTurn });

  assert.equal(chkOwner.isUserTurn, true);
  assert.equal(chkBroker.isUserTurn, false);
  assert.equal(chkShipper.isUserTurn, false);

  // Scenario B: Recap sent to charterer for approval
  const wfShipperTurn = { workflow_stage: 'FINAL_RECAP_SENT_TO_CHARTERER' };
  const chkOwnerB = buildNegotiationChecklist({ role: 'OWNER', workflow: wfShipperTurn });
  const chkBrokerB = buildNegotiationChecklist({ role: 'BROKER', workflow: wfShipperTurn });
  const chkShipperB = buildNegotiationChecklist({ role: 'SHIPPER', workflow: wfShipperTurn });

  assert.equal(chkShipperB.isUserTurn, true);
  assert.equal(chkShipperB.nextActionLabel, 'Revisar y aceptar el Fixture Recap definitivo');
  assert.equal(chkOwnerB.isUserTurn, false);
  assert.equal(chkBrokerB.isUserTurn, false);

  // Scenario C: SENT_TO_CHARTERER and RECAP_SENT_TO_CHARTERER give turn to SHIPPER
  for (const stg of ['SENT_TO_CHARTERER', 'RECAP_SENT_TO_CHARTERER']) {
    const chk = buildNegotiationChecklist({ role: 'SHIPPER', workflow: { workflow_stage: stg } });
    assert.equal(chk.isUserTurn, true, `${stg} must give isUserTurn to SHIPPER`);
    assert.equal(chk.nextActionLabel, 'Revisar y aceptar el Fixture Recap definitivo');
  }

  // Comprehensive check across all real Step 5 sub-stages:
  const subStages = [
    { stage: 'SENT_TO_CHARTERER', expectedTurn: 'SHIPPER' },
    { stage: 'RECAP_SENT_TO_CHARTERER', expectedTurn: 'SHIPPER' },
    { stage: 'FINAL_RECAP_SENT_TO_CHARTERER', expectedTurn: 'SHIPPER' },
    { stage: 'SENT_TO_OWNER_FOR_RECAP', expectedTurn: 'OWNER' },
    { stage: 'CP_SENT_FOR_VERIFICATION', ownerVerified: false, chartererVerified: false, expectedTurn: 'OWNER' },
    { stage: 'CP_SENT_FOR_VERIFICATION', ownerVerified: true, chartererVerified: false, expectedTurn: 'SHIPPER' },
    { stage: 'CP_SENT_FOR_VERIFICATION', ownerVerified: true, chartererVerified: true, expectedTurn: 'BROKER' },
    { stage: 'CHARTERER_DETAILS_SUBMITTED', expectedTurn: 'BROKER' },
    { stage: 'OWNER_RECAP_PROPOSED', expectedTurn: 'BROKER' },
    { stage: 'OWNER_PROPOSED', expectedTurn: 'BROKER' },
    { stage: 'RECAP_ACCEPTED_BY_CHARTERER', expectedTurn: 'BROKER' },
    { stage: 'CHARTERER_ACCEPTED', expectedTurn: 'BROKER' },
    { stage: 'RECAP_REVISION_REQUESTED', expectedTurn: 'BROKER' },
    { stage: 'CP_DRAFT_READY', expectedTurn: 'BROKER' },
    { stage: 'CP_DRAFT_GENERATED', expectedTurn: 'BROKER' },
  ];

  for (const s of subStages) {
    const wf = {
      workflow_stage: s.stage,
      owner_cp_verified_at: s.ownerVerified ? '2026-12-21T10:00:00Z' : null,
      charterer_cp_verified_at: s.chartererVerified ? '2026-12-21T11:00:00Z' : null,
    };

    const o = buildNegotiationChecklist({ role: 'OWNER', workflow: wf });
    const b = buildNegotiationChecklist({ role: 'BROKER', workflow: wf });
    const sh = buildNegotiationChecklist({ role: 'SHIPPER', workflow: wf });

    const activeTurnsCount = (o.isUserTurn ? 1 : 0) + (b.isUserTurn ? 1 : 0) + (sh.isUserTurn ? 1 : 0);
    assert.equal(activeTurnsCount, 1, `Stage ${s.stage} must have exactly one role with isUserTurn: true`);

    if (s.expectedTurn === 'SHIPPER') assert.equal(sh.isUserTurn, true);
    if (s.expectedTurn === 'OWNER') assert.equal(o.isUserTurn, true);
    if (s.expectedTurn === 'BROKER') assert.equal(b.isUserTurn, true);
  }
});

test('Negotiation Checklist: Integration verification in BrokerDesk, OwnerPortal, and ShipperPortal', () => {
  const brokerCode = readFileSync('src/components/BrokerDeskWorkspace.jsx', 'utf8');
  const ownerCode = readFileSync('src/components/OwnerPortalWorkspace.jsx', 'utf8');
  const shipperCode = readFileSync('src/components/ShipperPortalWorkspace.jsx', 'utf8');
  const compCode = readFileSync('src/components/NegotiationStatusChecklist.jsx', 'utf8');

  // Verify component exports default and has high-contrast light theme classes
  assert.ok(compCode.includes('export default function NegotiationStatusChecklist'));
  assert.ok(compCode.includes('TU TURNO'));
  assert.ok(compCode.includes('ESPERANDO CONTRAPARTE'));

  // Micro-polish checks:
  assert.ok(compCode.includes('CERRADO · FIXED'), 'Component must render CERRADO · FIXED badge on final step');
  assert.ok(compCode.includes('resolveExpedienteReference(fixture, inquiry, workflow)'), 'resolveExpedienteReference must accept workflow');
  assert.ok(compCode.includes('workflow?.charter_party_number'), 'Must prioritize charter_party_number');
  assert.ok(compCode.includes("isOwnerRole ? step.id === 6 : step.id === 1"), 'Must isolate mandate download to step 6 for OWNER and step 1 for others');

  // Verify BrokerDeskWorkspace includes Drawer and Checklist & Decision integrations
  assert.ok(brokerCode.includes('<NegotiationStatusChecklist'));
  assert.ok(brokerCode.includes('role="BROKER"'));
  assert.ok(brokerCode.includes('role={checklistRole}'));
  assert.ok(brokerCode.includes('mandateProof={f.mandateProof || linkedCargoInq?.mandateProof}'), 'BrokerDeskWorkspace must pass mandateProof to Drawer NegotiationStatusChecklist');
  assert.ok(brokerCode.includes('handleDownloadBrokerMandate({ id: f.charterer_cargo_id || linkedCargoInq?.id })'), 'BrokerDeskWorkspace must wire onDownloadMandate in Drawer NegotiationStatusChecklist');
  assert.ok(brokerCode.includes('combinedCargoes?.find'), 'BrokerDeskWorkspace must search combinedCargoes for linkedCargoInq in Drawer');

  // Verify OwnerPortalWorkspace includes integration
  assert.ok(ownerCode.includes('<NegotiationStatusChecklist'));
  assert.ok(ownerCode.includes('role="OWNER"'));
  assert.ok(ownerCode.includes('handleDownloadOwnerMandate'));

  // Verify ShipperPortalWorkspace includes integration
  assert.ok(shipperCode.includes('<NegotiationStatusChecklist'));
  assert.ok(shipperCode.includes('role="SHIPPER"'));
});

test('Negotiation Checklist: resolveExpedienteReference prioritizes charter_party_number', () => {
  const compCode = readFileSync('src/components/NegotiationStatusChecklist.jsx', 'utf8');
  const funcMatch = compCode.match(/function resolveExpedienteReference\([^)]*\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(funcMatch, 'resolveExpedienteReference must be defined in NegotiationStatusChecklist.jsx');

  const resolveExpedienteReference = new Function('fixture', 'inquiry', 'workflow', funcMatch[1]);

  // Scenario 1: workflow has charter_party_number
  const ref1 = resolveExpedienteReference(
    { id: '123456', cp_reference: 'CP-OLD' },
    { id: 'inq-1' },
    { charter_party_number: 'GENCON-2026-0088' }
  );
  assert.equal(ref1, 'GENCON-2026-0088');

  // Scenario 2: no charter_party_number, falls back to cp_reference
  const ref2 = resolveExpedienteReference(
    { id: '123456', cp_reference: 'CP-9999' },
    { id: 'inq-1' },
    {}
  );
  assert.equal(ref2, 'CP-9999');

  // Scenario 3: fixture.id fallback
  const ref3 = resolveExpedienteReference(
    { id: 'fix-987654' },
    { id: 'inq-1' },
    null
  );
  assert.equal(ref3, 'CP-987654');
});

test('Negotiation Checklist: Fixture FIXED with f.mandateProof.hasMandate === true resolves 6 of 6 completed steps even with inquiry null', () => {
  const fixedFixture = {
    id: 'fix-closed-999',
    status: 'FIXED',
    charterer_cargo_id: 'cargo-123',
    mandateProof: {
      hasMandate: true,
      status: 'VERIFIED_BY_BROKER',
      isOriginalUnlocked: true,
      custodyHash: 'a1b2c3d4e5f6',
      documentType: 'Mandato de Carga / Prueba Documental',
    },
  };

  // 1. Pass fixture directly with f.mandateProof and inquiry: null
  const chkFromFixture = buildNegotiationChecklist({
    role: 'BROKER',
    fixture: fixedFixture,
    inquiry: null,
  });

  assert.equal(chkFromFixture.completedCount, 6, 'Debe resolver 6 de 6 hitos completados con inquiry null');
  assert.equal(chkFromFixture.totalSteps, 6);
  assert.equal(chkFromFixture.currentStepNumber, 6);
  assert.equal(chkFromFixture.steps[0].id, 1);
  assert.equal(chkFromFixture.steps[0].status, 'COMPLETED', 'Paso 1 debe ser COMPLETED');
  assert.equal(chkFromFixture.steps[0].isCompleted, true);

  for (let i = 0; i < 6; i++) {
    assert.equal(chkFromFixture.steps[i].status, 'COMPLETED', `Paso ${i + 1} debe estar COMPLETED`);
    assert.equal(chkFromFixture.steps[i].isCompleted, true);
  }

  // 2. Also test when mandateProof is explicitly passed as prop
  const chkExplicitProp = buildNegotiationChecklist({
    role: 'BROKER',
    fixture: fixedFixture,
    inquiry: null,
    mandateProof: fixedFixture.mandateProof,
  });

  assert.equal(chkExplicitProp.completedCount, 6, 'Debe resolver 6 de 6 hitos completados pasando mandateProof explícito');
  assert.equal(chkExplicitProp.steps[0].status, 'COMPLETED', 'Paso 1 debe ser COMPLETED');
  assert.equal(chkExplicitProp.steps[0].isCompleted, true);
});

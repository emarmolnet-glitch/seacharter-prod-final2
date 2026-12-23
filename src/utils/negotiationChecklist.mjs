/**
 * SeaCharter Core PRO - Negotiation Checklist Engine
 * Pure, isolated utility for deterministic commercial workflow tracking across
 * Broker, Owner and Shipper/Charterer portals.
 */

import {
  buildSanitizedMandateProof,
  isDefinitiveRecapFinalized,
} from './mandateProofZeroLeak.mjs';

/**
 * Normalizes role to canonical values: 'BROKER' | 'OWNER' | 'SHIPPER'
 *
 * @param {string} role
 * @returns {'BROKER' | 'OWNER' | 'SHIPPER'}
 */
export function normalizeChecklistRole(role) {
  const r = String(role || 'BROKER').trim().toUpperCase();
  if (r === 'OWNER') return 'OWNER';
  if (r === 'SHIPPER' || r === 'CHARTERER') return 'SHIPPER';
  return 'BROKER';
}

/**
 * Helper to test if a status matches a set of normalized values
 */
function isOneOf(value, list) {
  if (!value || typeof value !== 'string') return false;
  const norm = value.trim().toUpperCase();
  return list.some((item) => item.toUpperCase() === norm);
}

/**
 * Builds a deterministic negotiation checklist for the given role and operation context.
 *
 * @param {Object} params
 * @param {string} params.role - 'BROKER' | 'OWNER' | 'SHIPPER' | 'CHARTERER'
 * @param {Object|null} [params.inquiry] - Cargo inquiry or commercial posting
 * @param {Object|null} [params.fixture] - Broker fixture record
 * @param {Object|null} [params.workflow] - Circuit workflow state / recap record
 * @param {Object|null} [params.mandateProof] - Pre-sanitized mandate proof object
 * @returns {Object} checklist summary and steps array
 */
export function buildNegotiationChecklist({
  role = 'BROKER',
  inquiry = null,
  fixture = null,
  workflow = null,
  mandateProof = null,
} = {}) {
  const normalizedRole = normalizeChecklistRole(role);

  // 1. Resolve Mandate Proof
  const resolvedMandateProof =
    mandateProof ||
    inquiry?.mandateProof ||
    inquiry?.mandate_proof ||
    fixture?.mandateProof ||
    fixture?.mandate_proof ||
    buildSanitizedMandateProof({
      cargoMandate: inquiry || fixture,
      viewerRole: normalizedRole,
      workflowStage: workflow?.workflow_stage || fixture?.status || inquiry?.status,
      routeScope: inquiry || fixture,
    });

  const hasMandate = Boolean(resolvedMandateProof?.hasMandate);
  const isMandateVerified = resolvedMandateProof?.status === 'VERIFIED_BY_BROKER';

  // 2. Monotonic Level Detection (cross-checking all sources)
  const workflowStage = String(workflow?.workflow_stage || '').trim().toUpperCase();
  const fixtureStatus = String(fixture?.status || '').trim().toUpperCase();
  const inquiryStatus = String(inquiry?.status || '').trim().toUpperCase();
  const blindStatus = String(fixture?.blind_status || '').trim().toLowerCase();
  const chartererResponseStatus = String(inquiry?.chartererResponseStatus || '').trim().toUpperCase();
  const chartererRecapStatus = String(fixture?.charterer_recap_status || '').trim().toUpperCase();

  // Step 6: FIXED / Definitive C/P
  const isStep6Fixed =
    isDefinitiveRecapFinalized(workflowStage) ||
    isDefinitiveRecapFinalized(fixtureStatus) ||
    isDefinitiveRecapFinalized(inquiryStatus) ||
    Boolean(workflow?.cp_final_issued_at) ||
    Boolean(workflow?.cpFinalIssuedAt) ||
    blindStatus === 'fixed' ||
    fixtureStatus === 'FIXED' ||
    fixtureStatus === 'CLEAN_FIXTURE' ||
    workflowStage === 'CP_FINAL_ISSUED' ||
    workflowStage === 'CLEAN_FIXTURE' ||
    workflowStage === 'RECAP_ACCEPTED_BY_CHARTERER' ||
    chartererRecapStatus === 'CHARTERER_CONFIRMED';

  // Step 5: RECAP / Nomination
  const isStep5Recap =
    isStep6Fixed ||
    chartererRecapStatus === 'PENDING' ||
    chartererRecapStatus === 'AMENDMENT_REQUESTED' ||
    Boolean(fixture?.final_recap_sent_at) ||
    isOneOf(workflowStage, [
      'SENT_TO_OWNER_FOR_RECAP',
      'OWNER_PROPOSED',
      'OWNER_RECAP_PROPOSED',
      'SENT_TO_CHARTERER',
      'RECAP_SENT_TO_CHARTERER',
      'FINAL_RECAP_SENT_TO_CHARTERER',
      'CHARTERER_ACCEPTED',
      'RECAP_ACCEPTED_BY_CHARTERER',
      'RECAP_REVISION_REQUESTED',
      'CP_DRAFT_READY',
      'CP_DRAFT_GENERATED',
      'CP_SENT_FOR_VERIFICATION',
      'CHARTERER_DETAILS_SUBMITTED',
      'CHARTERER_DETAILS_REQUIRED',
    ]) ||
    Boolean(workflow?.sent_to_owner_at) ||
    Boolean(workflow?.cp_draft_generated_at) ||
    Boolean(workflow?.owner_cp_verified_at) ||
    Boolean(workflow?.charterer_cp_verified_at) ||
    Boolean(workflow?.recap_id || fixture?.recap_id);

  // Step 4: ACCEPTANCE_NDA / On Subs / Contact Unlocked
  const isStep4Acceptance =
    isStep5Recap ||
    isOneOf(inquiryStatus, ['ON_SUBS', 'CONTACT_UNLOCKED', 'ACCEPTED_PENDING_OWNER']) ||
    isOneOf(fixtureStatus, ['ON_SUBS', 'CONTACT_UNLOCKED', 'ACCEPTED_PENDING_OWNER']) ||
    isOneOf(chartererResponseStatus, ['ON_SUBS', 'CONTACT_UNLOCKED', 'ACCEPTED_PENDING_OWNER']) ||
    blindStatus === 'accepted_by_charterer' ||
    blindStatus === 'charterer_accepted' ||
    blindStatus === 'broker_identified_unlocked' ||
    blindStatus === 'in_subs' ||
    fixture?.client_response_status === 'ACCEPTED_ON_SUBS' ||
    Boolean(fixture?.nda_unlocked_at) ||
    Boolean(inquiry?.contact_unlocked_at) ||
    Boolean(inquiry?.accepted_by_charterer_at) ||
    Boolean(inquiry?.contactUnlockedAt);

  // Step 3: BLIND_OFFER
  // If cargo_source === 'GUEST_INVITE', step 3 is ONLY reached if client_offer_sent_at is present.
  const isGuestWithoutClientSent =
    fixture?.cargo_source === 'GUEST_INVITE' && !fixture?.client_offer_sent_at;

  const isStep3BlindOffer =
    isStep4Acceptance ||
    (!isGuestWithoutClientSent && (
      blindStatus === 'sent_blind' ||
      blindStatus === 'sent_to_charterer' ||
      Boolean(fixture?.client_offer_sent_at) ||
      (fixture?.cargo_source !== 'GUEST_INVITE' && (
        fixtureStatus === 'FIRM_OFFER' ||
        Boolean(inquiry?.isBrokerOffer) ||
        Boolean(fixture?.blind_rate_usd != null) ||
        Boolean(fixture?.charterer_quote_usd != null) ||
        Boolean(fixture?.sent_to_charterer_at)
      ))
    ));

  // Step 2: OWNER_QUOTE
  const ownerQuoteObj = fixture?.ownerQuote || fixture?.owner_quote;
  const hasVettingOwnerDecision =
    inquiry?.vettingSnapshot?.ownerDecision?.decision === 'QUOTED_TO_BROKER' ||
    inquiry?.vettingSnapshot?.ownerDecision?.quoteFreightUsd != null;

  const isStep2OwnerQuote =
    isStep3BlindOffer ||
    fixture?.cargo_source === 'GUEST_INVITE' ||
    inquiryStatus === 'QUOTED' ||
    inquiryStatus === 'COUNTER_OFFER' ||
    hasVettingOwnerDecision ||
    blindStatus === 'owner_quoted' ||
    Boolean(ownerQuoteObj) ||
    fixture?.owner_quoted_rate_usd != null ||
    fixture?.owner_quoted_freight != null ||
    inquiry?.counterOfferRate != null ||
    inquiry?.quotedFreightRate != null ||
    inquiry?.ownerResponse?.quoteFreightUsd != null;

  // Determine highest monotonic level reached
  let maxLevel = 1;
  if (isStep6Fixed) maxLevel = 6;
  else if (isStep5Recap) maxLevel = 5;
  else if (isStep4Acceptance) maxLevel = 4;
  else if (isStep3BlindOffer) maxLevel = 3;
  else if (isStep2OwnerQuote) maxLevel = 2;

  // 3. Mandate unlock state
  // Broker and Shipper have immediate access to their own mandate proofs.
  // Owner is STRICTLY locked until definitive recap (Step 6 / FIXED).
  const mandateUnlocked =
    normalizedRole === 'OWNER'
      ? Boolean(isStep6Fixed && hasMandate)
      : Boolean(hasMandate);

  // 4. Determine Current Step & Turn
  // Steps progression:
  // Level 1: Mandate exists/missing -> Next: Owner needs to quote. (Step 2 in progress)
  // Level 2: Owner quoted -> Next: Broker needs to issue blind offer. (Step 3 in progress)
  // Level 3: Blind offer sent -> Next: Shipper needs to accept/review. (Step 4 in progress)
  // Level 4: Offer accepted/On subs -> Next: Broker needs to verify NDA / emit recap draft. (Step 5 in progress)
  // Level 5: Recap/Nomination -> Sub-stage dictates turn:
  //          - If with Owner (SENT_TO_OWNER_FOR_RECAP, OWNER_PROPOSED, or CP_SENT_FOR_VERIFICATION pending owner): OWNER
  //          - If with Shipper (SENT_TO_CHARTERER, FINAL_RECAP_SENT_TO_CHARTERER, or verification pending charterer): SHIPPER
  //          - If with Broker (CHARTERER_ACCEPTED, CP_DRAFT_GENERATED): BROKER
  // Level 6: FIXED -> Operation finalized, isUserTurn: false.
  let currentStepNumber = maxLevel;
  let isUserTurn = false;
  let currentStageLabel = '';
  let nextActionLabel = '';

  if (maxLevel === 6) {
    currentStepNumber = 6;
    isUserTurn = false;
    currentStageLabel = 'C/P Definitiva Cerrada (Fixed)';
    nextActionLabel = 'Operación cerrada y formalizada bajo Charter Party definitiva.';
  } else if (maxLevel === 5) {
    currentStepNumber = 5;
    currentStageLabel = 'Recap Contractual & Nominación';

    const isRecapSentToCharterer =
      workflowStage === 'SENT_TO_CHARTERER' ||
      workflowStage === 'FINAL_RECAP_SENT_TO_CHARTERER' ||
      workflowStage === 'RECAP_SENT_TO_CHARTERER';

    const isPendingOwnerRecap =
      workflowStage === 'SENT_TO_OWNER_FOR_RECAP' ||
      (workflowStage === 'CP_SENT_FOR_VERIFICATION' && !workflow?.owner_cp_verified_at);

    const isPendingChartererCpVerification =
      workflowStage === 'CP_SENT_FOR_VERIFICATION' &&
      Boolean(workflow?.owner_cp_verified_at) &&
      !workflow?.charterer_cp_verified_at;

    const isChartererDetailsRequired =
      workflowStage === 'CHARTERER_DETAILS_REQUIRED';

    if (isRecapSentToCharterer) {
      isUserTurn = normalizedRole === 'SHIPPER';
      if (normalizedRole === 'SHIPPER') {
        nextActionLabel = 'Revisar y aceptar el Fixture Recap definitivo';
      } else if (normalizedRole === 'BROKER') {
        nextActionLabel = 'Esperando revisión y aceptación del Fixture Recap por el cargador';
      } else {
        nextActionLabel = 'Cargador revisando el Fixture Recap definitivo';
      }
    } else if (isPendingOwnerRecap) {
      isUserTurn = normalizedRole === 'OWNER';
      if (normalizedRole === 'OWNER') {
        nextActionLabel =
          workflowStage === 'CP_SENT_FOR_VERIFICATION'
            ? 'Verificar y dar conformidad a la Charter Party (GENCON 94)'
            : 'Revisar borrador y confirmar nominación de buque';
      } else if (normalizedRole === 'BROKER') {
        nextActionLabel = 'Esperando confirmación y nominación del armador';
      } else {
        nextActionLabel = 'Armador revisando términos y nominación de buque';
      }
    } else if (isPendingChartererCpVerification) {
      isUserTurn = normalizedRole === 'SHIPPER';
      if (normalizedRole === 'SHIPPER') {
        nextActionLabel = 'Verificar y aprobar términos de Charter Party';
      } else if (normalizedRole === 'BROKER') {
        nextActionLabel = 'Esperando aprobación final del cargador';
      } else {
        nextActionLabel = 'Cargador verificando borrador de Charter Party';
      }
    } else if (isChartererDetailsRequired) {
      isUserTurn = normalizedRole === 'SHIPPER';
      if (normalizedRole === 'SHIPPER') {
        nextActionLabel = 'Transmitir detalles operativos y legales de C/P al bróker';
      } else if (normalizedRole === 'BROKER') {
        nextActionLabel = 'Esperando detalles operativos del cargador';
      } else {
        nextActionLabel = 'Esperando detalles operativos del cargador';
      }
    } else {
      // It is with the BROKER:
      // - CHARTERER_DETAILS_SUBMITTED (broker prepares draft for owner)
      // - OWNER_RECAP_PROPOSED / OWNER_PROPOSED (broker consolidates recap)
      // - RECAP_ACCEPTED_BY_CHARTERER / CHARTERER_ACCEPTED (broker creates CP)
      // - RECAP_REVISION_REQUESTED (broker adjusts recap)
      // - CP_DRAFT_READY / CP_DRAFT_GENERATED (broker issues CP)
      // - Both verified in CP_SENT_FOR_VERIFICATION (broker issues final CP)
      // - Any general fallback in Step 5
      isUserTurn = normalizedRole === 'BROKER';
      if (normalizedRole === 'BROKER') {
        if (workflowStage === 'RECAP_ACCEPTED_BY_CHARTERER' || workflowStage === 'CHARTERER_ACCEPTED') {
          nextActionLabel = 'Redactar y emitir Charter Party GENCON 94 para verificación';
        } else if (workflowStage === 'RECAP_REVISION_REQUESTED') {
          nextActionLabel = 'Atender solicitud de ajuste del cargador y emitir nuevo borrador';
        } else if (workflowStage === 'OWNER_RECAP_PROPOSED' || workflowStage === 'OWNER_PROPOSED') {
          nextActionLabel = 'Consolidar y transmitir Fixture Recap definitivo al cargador';
        } else if (workflowStage === 'CHARTERER_DETAILS_SUBMITTED') {
          nextActionLabel = 'Preparar borrador de Recap y remitir al armador';
        } else if (workflowStage === 'CP_SENT_FOR_VERIFICATION' && workflow?.owner_cp_verified_at && workflow?.charterer_cp_verified_at) {
          nextActionLabel = 'Emitir y sellar Charter Party Definitiva (Fixed)';
        } else {
          nextActionLabel = 'Emitir borrador de C/P y coordinar firmas bilaterales';
        }
      } else if (normalizedRole === 'OWNER') {
        nextActionLabel = 'Bróker formalizando emisión de Charter Party';
      } else {
        nextActionLabel = 'Bróker formalizando emisión de Charter Party';
      }
    }
  } else if (maxLevel === 4) {
    currentStepNumber = 4;
    currentStageLabel = fixture?.client_response_status === 'ACCEPTED_ON_SUBS'
      ? 'Cliente Aceptó (On Subs) · Bóveda NDA'
      : 'Oferta Aceptada · Bóveda NDA';
    // Broker needs to unlock NDA and initiate recap
    isUserTurn = normalizedRole === 'BROKER';
    if (normalizedRole === 'BROKER') {
      nextActionLabel = 'Confirmar NDA, identificarse e iniciar borrador de Recap';
    } else if (normalizedRole === 'OWNER') {
      nextActionLabel = 'Bróker tramitando apertura de NDA y borrador de recap';
    } else {
      nextActionLabel = 'Bróker formalizando apertura bilateral de contactos';
    }
  } else if (maxLevel === 3) {
    currentStepNumber = 3;
    if (fixture?.client_response_status === 'COUNTER_OFFER') {
      currentStageLabel = `Contraoferta del Cliente ($${Number(fixture.client_counter_rate_usd || 0).toFixed(2)}/MT)`;
      isUserTurn = normalizedRole === 'BROKER';
      nextActionLabel = 'Evaluar contraoferta del cliente y renegociar con armador';
    } else if (fixture?.client_response_status === 'DECLINED') {
      currentStageLabel = 'Oferta Declinada por Cliente';
      isUserTurn = false;
      nextActionLabel = 'El cliente declinó la propuesta de flete';
    } else {
      currentStageLabel = 'Oferta Ciega Enviada';
      // Shipper needs to accept / negotiate
      isUserTurn = normalizedRole === 'SHIPPER';
      if (normalizedRole === 'SHIPPER') {
        nextActionLabel = 'Revisar y aceptar oferta ciega para abrir canal';
      } else if (normalizedRole === 'BROKER') {
        nextActionLabel = 'Esperando respuesta o aceptación del cargador';
      } else {
        nextActionLabel = 'Cargador evaluando propuesta comercial del bróker';
      }
    }
  } else if (maxLevel === 2) {
    currentStepNumber = 2;
    currentStageLabel = (fixture?.cargo_source === 'GUEST_INVITE' && !fixture?.client_offer_sent_at)
      ? 'Cotización del Armador recibida · Pendiente de envío al cliente'
      : 'Cotizado por Armador';
    // Broker needs to issue blind offer to shipper
    isUserTurn = normalizedRole === 'BROKER';
    if (normalizedRole === 'BROKER') {
      nextActionLabel = (fixture?.cargo_source === 'GUEST_INVITE' && !fixture?.client_offer_sent_at)
        ? 'Enviar oferta ciega al cliente (Email automático)'
        : 'Emitir oferta ciega al cargador con buque vinculado';
    } else if (normalizedRole === 'OWNER') {
      nextActionLabel = 'Esperando emisión de oferta ciega por el bróker';
    } else {
      nextActionLabel = 'Bróker preparando propuesta comercial verificada';
    }
  } else {
    // Level 1: Mandate uploaded/missing, awaiting Owner Quote
    currentStepNumber = 1;
    currentStageLabel = 'Pendiente de Cotización';
    isUserTurn = normalizedRole === 'OWNER';
    if (normalizedRole === 'OWNER') {
      nextActionLabel = 'Revisar vetting y cotizar flete en firme al bróker';
    } else if (normalizedRole === 'BROKER') {
      nextActionLabel = 'Esperando cotización en firme del armador';
    } else {
      nextActionLabel = 'Esperando cotización de armadores verificados';
    }
  }

  // 5. Build Steps Array (6 items)
  const steps = [
    // Step 1: Mandate Proof
    buildStep1({
      role: normalizedRole,
      hasMandate,
      isVerified: isMandateVerified,
      maxLevel,
    }),
    // Step 2: Owner Quote
    buildStep2({
      role: normalizedRole,
      maxLevel,
    }),
    // Step 3: Blind Offer
    buildStep3({
      role: normalizedRole,
      maxLevel,
    }),
    // Step 4: Acceptance & NDA
    buildStep4({
      role: normalizedRole,
      maxLevel,
      fixture,
      inquiry,
    }),
    // Step 5: Recap & Nomination
    buildStep5({
      role: normalizedRole,
      maxLevel,
      workflowStage,
    }),
    // Step 6: Fixed & Definitive C/P
    buildStep6({
      role: normalizedRole,
      maxLevel,
      mandateUnlocked,
    }),
  ];

  // Count strictly completed steps
  const completedCount = steps.filter((s) => s.status === 'COMPLETED').length;

  const result = {
    currentStepNumber,
    totalSteps: 6,
    completedCount,
    currentStageLabel,
    nextActionLabel,
    isUserTurn,
    mandateUnlocked,
    steps,
  };

  // 6. Strict Zero-Leak Sanitization for Owner role prior to definitive recap
  if (normalizedRole === 'OWNER' && !mandateUnlocked) {
    return sanitizeOwnerChecklist(result, inquiry, fixture);
  }

  return result;
}

// -----------------------------------------------------------------------------
// STEP BUILDERS
// -----------------------------------------------------------------------------

function buildStep1({ role, hasMandate, isVerified, maxLevel }) {
  if (!hasMandate) {
    return {
      id: 1,
      key: 'MANDATE',
      title: 'Mandato de Carga / Bóveda',
      status: 'MISSING',
      label: role === 'OWNER' ? 'Acreditación de Mandato' : 'Mandato de Carga',
      detail:
        role === 'OWNER'
          ? 'Aviso: Sin mandato de carga adjunto en Bóveda'
          : 'Aviso: Carga sin prueba documental registrada',
      badge: 'Sin Mandato',
      isCompleted: false,
      isCurrent: maxLevel === 1,
      isLocked: false,
    };
  }

  const detailByRole = {
    BROKER: isVerified
      ? 'Mandato de carga verificado y custodiado por el bróker'
      : 'Mandato de carga adjunto · Pendiente de validación',
    OWNER: 'Mandato de carga verificado en custodia Zero-Leak',
    SHIPPER: 'Prueba documental de carga registrada en Bóveda',
  };

  return {
    id: 1,
    key: 'MANDATE',
    title: 'Mandato de Carga / Bóveda',
    status: 'COMPLETED',
    label: role === 'OWNER' ? 'Acreditación de Mandato (Zero-Leak)' : 'Mandato de Carga',
    detail: detailByRole[role] || detailByRole.BROKER,
    badge: isVerified ? 'Verificado' : 'Custodiado',
    isCompleted: true,
    isCurrent: maxLevel === 1,
    isLocked: false,
  };
}

function buildStep2({ role, maxLevel }) {
  const isCompleted = maxLevel >= 2;
  const isCurrent = maxLevel === 1;

  let detail = '';
  if (isCompleted) {
    if (role === 'OWNER') detail = 'Cotización formal de flete remitida al bróker';
    else if (role === 'BROKER') detail = 'Armador cotizó tarifa y condiciones de flete';
    else detail = 'Flete cotizado por armador verificado';
  } else if (isCurrent) {
    if (role === 'OWNER') detail = 'Pendiente de enviar cotización de flete al bróker';
    else if (role === 'BROKER') detail = 'Esperando cotización en firme del armador';
    else detail = 'Esperando propuesta de flete del armador';
  } else {
    detail = 'Cotización en firme de flete y laycan por el armador';
  }

  return {
    id: 2,
    key: 'OWNER_QUOTE',
    title: 'Cotización de Flete (Armador)',
    status: isCompleted ? 'COMPLETED' : isCurrent ? 'IN_PROGRESS' : 'PENDING',
    label: 'Cotización del Armador',
    detail,
    badge: isCompleted ? 'Cotizado' : isCurrent ? 'En Espera' : 'Pendiente',
    isCompleted,
    isCurrent,
    isLocked: false,
  };
}

function buildStep3({ role, maxLevel }) {
  const isCompleted = maxLevel >= 3;
  const isCurrent = maxLevel === 2;

  let detail = '';
  if (isCompleted) {
    if (role === 'BROKER') detail = 'Oferta ciega enviada al cargador con buque vinculado';
    else if (role === 'OWNER') detail = 'Propuesta presentada al fletador bajo doble ciego';
    else detail = 'Oferta de flete recibida con buque pre-nominado';
  } else if (isCurrent) {
    if (role === 'BROKER') detail = 'Pendiente de emitir oferta ciega con buque vinculado';
    else if (role === 'OWNER') detail = 'Bróker preparando emisión de oferta ciega';
    else detail = 'Bróker estructurando propuesta comercial ciega';
  } else {
    detail = 'Emisión de propuesta comercial ciega al cargador';
  }

  return {
    id: 3,
    key: 'BLIND_OFFER',
    title: 'Oferta Ciega (Bróker a Cargador)',
    status: isCompleted ? 'COMPLETED' : isCurrent ? 'IN_PROGRESS' : 'PENDING',
    label: 'Oferta Ciega de Flete',
    detail,
    badge: isCompleted ? 'Enviada' : isCurrent ? 'En Curso' : 'Pendiente',
    isCompleted,
    isCurrent,
    isLocked: false,
  };
}

function buildStep4({ role, maxLevel, fixture, inquiry }) {
  const isUnlocked =
    Boolean(fixture?.nda_unlocked_at) ||
    fixture?.blind_status === 'broker_identified_unlocked' ||
    inquiry?.blind_status === 'broker_identified_unlocked' ||
    Boolean(inquiry?.contact_unlocked_at) ||
    Boolean(inquiry?.contactUnlockedAt) ||
    maxLevel >= 6;

  const isCompleted = maxLevel >= 4 && isUnlocked;
  const isCurrent = maxLevel === 3 || (maxLevel >= 4 && !isUnlocked);

  let badge = 'Pendiente';
  if (maxLevel >= 4) {
    badge = isUnlocked ? 'Desbloqueado' : 'Aceptada · Pendiente NDA';
  } else if (isCurrent) {
    badge = 'En Espera';
  }

  let detail = '';
  if (maxLevel >= 4) {
    if (isUnlocked) {
      if (role === 'BROKER') detail = 'Oferta aceptada y Bóveda NDA desbloqueada bilateralmente';
      else if (role === 'OWNER') detail = 'Fletador aceptó propuesta comercial · Sujeto a recap';
      else detail = 'Oferta aceptada · Contacto y canal bilateral abierto';
    } else {
      if (role === 'BROKER') detail = 'Cliente aceptó propuesta comercial · Pendiente de desbloquear NDA';
      else if (role === 'OWNER') detail = 'Fletador aceptó propuesta comercial · Sujeto a apertura bilateral';
      else detail = 'Oferta aceptada · Pendiente de identificación y apertura de contactos';
    }
  } else if (isCurrent) {
    if (role === 'SHIPPER') detail = 'Pendiente de aceptar oferta ciega para abrir canal';
    else if (role === 'BROKER') detail = 'Esperando aceptación del cargador y desbloqueo NDA';
    else detail = 'Cargador evaluando propuesta comercial';
  } else {
    detail = 'Aceptación formal del flete y apertura de condiciones';
  }

  return {
    id: 4,
    key: 'ACCEPTANCE_NDA',
    title: 'Aceptación & Desbloqueo NDA',
    status: isCompleted ? 'COMPLETED' : isCurrent ? 'IN_PROGRESS' : 'PENDING',
    label: 'Aceptación & Bóveda NDA',
    detail,
    badge,
    isCompleted,
    isCurrent,
    isLocked: false,
  };
}

function buildStep5({ role, maxLevel, workflowStage }) {
  const isCompleted = maxLevel >= 6;
  const isCurrent = maxLevel >= 4 && maxLevel < 6;

  let detail = '';
  if (isCompleted) {
    if (role === 'BROKER') detail = 'Recap contractual acordado y buque formalmente nominado';
    else if (role === 'OWNER') detail = 'Términos de recap acordados y buque nominado en C/P';
    else detail = 'Recap formal confirmado y buque verificado';
  } else if (isCurrent) {
    if (role === 'OWNER') detail = 'Revisión de borrador de recap y nominación de buque';
    else if (role === 'SHIPPER') detail = 'Verificación de borrador de recap y términos de C/P';
    else detail = 'Formalización de recap y verificación de C/P en curso';
  } else {
    detail = 'Generación de borrador contractual y nominación de flota';
  }

  return {
    id: 5,
    key: 'RECAP',
    title: 'Recap Contractual & Nominación',
    status: isCompleted ? 'COMPLETED' : isCurrent ? 'IN_PROGRESS' : 'PENDING',
    label: 'Recap & Nominación',
    detail,
    badge: isCompleted ? 'Cerrado' : isCurrent ? 'En Proceso' : 'Pendiente',
    isCompleted,
    isCurrent,
    isLocked: false,
  };
}

function buildStep6({ role, maxLevel, mandateUnlocked }) {
  const isCompleted = maxLevel >= 6;

  // Strict rule: For OWNER, step 6 is LOCKED_ZERO_LEAK in steps 1-5, and COMPLETED in step 6.
  if (role === 'OWNER') {
    if (isCompleted && mandateUnlocked) {
      return {
        id: 6,
        key: 'FIXED',
        title: 'C/P Definitiva & Mandato Original',
        status: 'COMPLETED',
        label: 'C/P Definitiva & Mandato Desbloqueado',
        detail: 'C/P Definitiva Cerrada · Mandato Original Desbloqueado',
        badge: 'Desbloqueado',
        isCompleted: true,
        isCurrent: true,
        isLocked: false,
      };
    }

    return {
      id: 6,
      key: 'FIXED',
      title: 'C/P Definitiva & Mandato Original',
      status: 'LOCKED_ZERO_LEAK',
      label: 'C/P Definitiva & Mandato Original',
      detail: 'Bloqueado Zero-Leak hasta C/P Definitiva',
      badge: 'Zero-Leak 🔒',
      isCompleted: false,
      isCurrent: false,
      isLocked: true,
    };
  }

  // Broker and Shipper
  return {
    id: 6,
    key: 'FIXED',
    title: 'C/P Definitiva & Cierre',
    status: isCompleted ? 'COMPLETED' : 'PENDING',
    label: 'C/P Definitiva & Cierre',
    detail: isCompleted
      ? 'C/P Definitiva Cerrada · Expediente formalizado'
      : 'Emisión de Charter Party definitiva y cierre de expediente',
    badge: isCompleted ? 'Fixed' : 'Pendiente',
    isCompleted,
    isCurrent: isCompleted,
    isLocked: false,
  };
}

// -----------------------------------------------------------------------------
// ZERO-LEAK SANITIZER (Strict mathematical guarantee for OWNER prior to Step 6)
// -----------------------------------------------------------------------------

function sanitizeOwnerChecklist(checklistObj, inquiry, fixture) {
  const forbiddenSubstrings = [
    '/proof',
    inquiry?.mandate_proof_name,
    inquiry?.mandateProofName,
    fixture?.mandate_proof_name,
    fixture?.mandateProofName,
    inquiry?.charterer_name,
    inquiry?.chartererName,
    inquiry?.charterer_email,
    inquiry?.chartererEmail,
    inquiry?.contact_email,
    inquiry?.contactEmail,
  ]
    .filter(Boolean)
    .map((s) => String(s).trim())
    .filter((s) => s.length >= 3);

  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;

  function cleanString(val) {
    if (typeof val !== 'string') return val;
    let s = val;
    for (const forbidden of forbiddenSubstrings) {
      if (s.includes(forbidden)) {
        s = s.split(forbidden).join('[Confidencial Zero-Leak]');
      }
    }
    s = s.replace(emailRegex, '[Email Custodiado]');
    return s;
  }

  const sanitizedSteps = checklistObj.steps.map((st) => ({
    ...st,
    label: cleanString(st.label),
    detail: cleanString(st.detail),
    badge: cleanString(st.badge),
  }));

  return {
    ...checklistObj,
    currentStageLabel: cleanString(checklistObj.currentStageLabel),
    nextActionLabel: cleanString(checklistObj.nextActionLabel),
    steps: sanitizedSteps,
  };
}

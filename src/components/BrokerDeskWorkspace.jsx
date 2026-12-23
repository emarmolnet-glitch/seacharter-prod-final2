import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  fetchBrokerMatch,
  getBrokerMatch,
  getBrokerFixtures,
  createBrokerFixture,
  createLinkedBlindOffer,
  identifyAndUnlockFixture,
  updateLinkedVessel,
  updateBrokerFixture,
  deleteBrokerFixture,
  getBrokerContacts,
  upsertBrokerContact,
  updateBrokerContact,
  deleteBrokerContact,
  getLocalBrokerOrders,
  saveLocalBrokerOrder,
  deleteLocalBrokerOrder,
  fetchBrokerPrivateOrders,
  createBrokerPrivateOrder,
  updateBrokerPrivateOrder,
  deleteBrokerPrivateOrder,
  archiveBrokerPrivateOrder,
  restoreBrokerPrivateOrder,
  getBrokerArchivedCargoIds,
  addBrokerArchivedCargoId,
  removeBrokerArchivedCargoId,
  getBrokerArchivedFixtureIds,
  addBrokerArchivedFixtureId,
  removeBrokerArchivedFixtureId,
  fetchBrokerOpenPositions,
  createBrokerOpenPosition,
  deleteBrokerOpenPosition,
  enrichBrokerOpenPositionAis,
  computeBallastEstimateToPol,
  parsePositionListText,
  getLocalBrokerOpenPositions,
  saveLocalBrokerOpenPosition,
  deleteLocalBrokerOpenPosition,
  getActiveBrokerUserId,
  getActiveBrokerCorporateEmail,
  resolveDataBridgeOrigin,
  normalizePortText,
  KNOWN_PORT_MAP,
  suggestCorridorFromCountry,
  resolvePortCountrySync,
  searchPortCatalogWithCountry,
  saveBrokerFixtureRecap,
  getLocalBrokerRecaps,
} from '../services/dataBridgeBrokerService.mjs';
import {
  resolvePortCountryIso,
  filterAndRankSuggestedFleet,
  rankBrokerShipowners,
} from '../utils/brokerMatchingRanker.mjs';
import {
  fetchRecapWorkflows,
  brokerSendToOwner,
  brokerSendFinalToCharterer,
  brokerGenerateAndSendCp,
  brokerIssueFinalCp,
  dispatchWorkflowEmail,
} from '../services/recapWorkflowService.mjs';
import {
  openWorkflowInGenconEditor,
  getActiveCpWorkflow,
} from '../services/recapEditorBridge.js';
import { printCleanGenconDocument, downloadCpDraftEmlOrPdf, stabilizeGenconHtml } from '../utils/genconPrintHelper.mjs';
import { buildSanitizedMandateProof } from '../utils/mandateProofZeroLeak.mjs';
import NegotiationStatusChecklist from './NegotiationStatusChecklist.jsx';
import { notifyApp, confirmApp } from '../utils/appNotifier.mjs';
import { useCommercialPortalLang } from '../i18n/commercialPortalI18n.mjs';
import { resolveMaritimeLegGeometry } from '../services/maritimeRoutingService.mjs';
import {
  normalizeCargoRef,
  isCargoMatchingFixture,
  getOffersForCargo,
  formatOfferBadgeLabel,
} from '../utils/cargoOfferMatchingHelper.mjs';
export {
  resolveMaritimeLegGeometry,
  normalizeCargoRef,
  isCargoMatchingFixture,
  getOffersForCargo,
  formatOfferBadgeLabel,
};

export function formatSafeDateTime(dateValue) {
  if (!dateValue) return '';
  try {
    const d = new Date(dateValue);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
  } catch (_) {
    return '';
  }
}

export function formatAisRelativeTime(dateString) {
  if (!dateString) return '';
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return '';
  const diffMs = Date.now() - date.getTime();
  if (diffMs < 0) return 'recién';
  const diffMinutes = Math.floor(diffMs / (1000 * 60));
  if (diffMinutes < 1) return 'hace <1m';
  if (diffMinutes < 60) return `hace ${diffMinutes}m`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `hace ${diffHours}h`;
  const diffDays = Math.floor(diffHours / 24);
  return `hace ${diffDays}d`;
}

export function resolvePortCoordinates(query) {
  if (!query || typeof query !== 'string') return null;
  const norm = normalizePortText(query);
  if (!norm) return null;

  if (typeof window !== 'undefined' && window.PORT_DB) {
    for (const [key, data] of Object.entries(window.PORT_DB)) {
      const normKey = normalizePortText(key);
      if (normKey === norm || normKey.includes(norm) || norm.includes(normKey)) {
        if (data && data.lat != null && data.lon != null) {
          return { lat: Number(data.lat), lon: Number(data.lon), name: key, label: key };
        }
      }
    }
  }

  if (typeof window !== 'undefined' && window.PORT_INTELLIGENCE_DB) {
    for (const [key, data] of Object.entries(window.PORT_INTELLIGENCE_DB)) {
      const normKey = normalizePortText(key);
      if (normKey === norm || normKey.includes(norm) || norm.includes(normKey)) {
        const baseName = normKey.split(' ')[0];
        const match = KNOWN_PORT_MAP[norm] || KNOWN_PORT_MAP[baseName];
        if (match && match.lat != null && match.lon != null) {
          return { lat: Number(match.lat), lon: Number(match.lon), name: key, label: key };
        }
        if (data && data.lat != null && data.lon != null) {
          return { lat: Number(data.lat), lon: Number(data.lon), name: key, label: key };
        }
      }
    }
  }

  for (const [key, item] of Object.entries(KNOWN_PORT_MAP)) {
    if (norm === key || norm.includes(key) || key.includes(norm)) {
      if (item && item.lat != null && item.lon != null) {
        return { lat: Number(item.lat), lon: Number(item.lon), name: item.placeName || item.label || key, label: item.label || key };
      }
    }
  }

  return null;
}

export function computeKpisFromFixtures(fixturesList, archivedIds = []) {
  const list = Array.isArray(fixturesList) ? fixturesList : [];
  let activeCount = 0;
  let fixedCount = 0;
  let expiringSoonCount = 0;
  let pipelineCommUsd = 0;
  let fixedCommUsd = 0;

  const now = Date.now();

  list.forEach((f) => {
    if (!f) return;
    const qty = Number(f.quantity_mt || f.cargo_qty_mt || 0);
    const rate = Number(f.freight_rate_usd || f.owner_quoted_rate || f.owner_quoted_rate_usd || f.owner_quoted_freight || 0);
    const pct = Number(f.commission_pct) > 0 ? Number(f.commission_pct) : 1.25;
    
    // Cálculo primario dinámico cuando qty > 0 y rate > 0 (ignora valores corruptos como estimated_comm_usd = 4)
    const computedGrossCommission = (qty > 0 && rate > 0)
      ? +(qty * rate * (pct / 100)).toFixed(2)
      : Number(f.gross_commission_usd || f.commission_usd || f.estimated_comm_usd || 0);
    const commUsd = computedGrossCommission;

    const status = String(f.status || '').toUpperCase();
    const strId = String(f.id);
    const isArchived = Boolean(
      f.archived ||
      (Array.isArray(archivedIds) && (archivedIds.includes(strId) || archivedIds.includes(f.id)))
    );

    if (status === 'FIXED') {
      fixedCount += 1;
      fixedCommUsd += commUsd;
    } else if (status !== 'FAILED' && status !== 'CLOSED' && !isArchived) {
      activeCount += 1;
      pipelineCommUsd += commUsd;

      if (f.offer_expires_at) {
        const target = new Date(f.offer_expires_at).getTime();
        const diffHours = (target - now) / (1000 * 60 * 60);
        if (diffHours > 0 && diffHours <= 24) {
          expiringSoonCount += 1;
        }
      }
    }
  });

  return {
    activeCount,
    fixedCount,
    expiringSoonCount,
    pipelineCommUsd,
    fixedCommUsd,
  };
}

export const calculatePipelineKpis = computeKpisFromFixtures;

export function getFixtureStatusBadge(status) {
  switch (String(status || '').toUpperCase()) {
    case 'INDICATION':
      return { id: 'INDICATION', label: 'Indicación', style: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'FIRM_OFFER':
      return { id: 'FIRM_OFFER', label: 'Oferta Firme', style: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'COUNTER':
      return { id: 'COUNTER', label: 'Contraoferta', style: 'bg-purple-50 text-purple-700 border-purple-200' };
    case 'ON_SUBS':
      return { id: 'ON_SUBS', label: 'On Subs', style: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
    case 'FIXED':
      return { id: 'FIXED', label: 'Fixed', style: 'bg-emerald-50 text-emerald-800 border-emerald-300' };
    case 'FAILED':
      return { id: 'FAILED', label: 'Failed', style: 'bg-rose-50 text-rose-700 border-rose-200' };
    default:
      return { id: status || 'PENDING', label: status || 'Pendiente', style: 'bg-slate-50 text-slate-700 border-slate-200' };
  }
}

export function buildMaritimeCircularText(data = {}, brokerUserId = '') {
  const chartererDisplay = data.isBlindOffer
    ? 'FIRST CLASS DIRECT PRINCIPALS (ACCOUNT FULLY DISCLOSED ON FIRM OFFER - BLIND OFFER)'
    : ((data.chartererName && data.chartererName.trim()) || 'CHARTERER ON FILE');

  let baseTerms = (data.loadingTerms && data.loadingTerms.trim()) || 'FIOS BSS 1/1';
  baseTerms = baseTerms.replace(/\s*-\s*[\d.,]+\s*MT\/D[\s\S]*/i, '').trim();

  const lr = Number(data.loadRateMtDay) || 0;
  const dr = Number(data.dischargeRateMtDay) || 0;
  const lPol = (data.laytimePol || 'SHINC').trim().toUpperCase();
  const lPod = (data.laytimePod || 'SHINC').trim().toUpperCase();

  let termsDisplay = baseTerms;
  if (lr > 0 && dr > 0) {
    termsDisplay = `${baseTerms} - ${lr.toLocaleString('en-US')} MT/D ${lPol} LOAD / ${dr.toLocaleString('en-US')} MT/D ${lPod} DISCH`;
  } else if (lr > 0) {
    termsDisplay = `${baseTerms} - ${lr.toLocaleString('en-US')} MT/D ${lPol} LOAD`;
  } else if (dr > 0) {
    termsDisplay = `${baseTerms} - ${dr.toLocaleString('en-US')} MT/D ${lPod} DISCH`;
  } else if (!termsDisplay.includes('REVERSIBLE')) {
    termsDisplay = `${termsDisplay} - REVERSIBLE LAYTIME`;
  }

  const qtyNum = Number(data.quantityMt) || 0;
  const qtyDisplay = qtyNum > 0 ? `${qtyNum.toLocaleString('en-US')} MT (MOLOO 5%)` : 'TBN MT';
  const commPct = data.commissionPct != null && !isNaN(Number(data.commissionPct)) ? data.commissionPct : 1.25;

  const pol = (data.loadPort || '1 SP MED').toUpperCase();
  const pod = (data.dischargePort || '1 SP SPAIN MED').toUpperCase();
  const corridor = (data.corridor || 'MED').toUpperCase();
  const ref = (data.reference || (data.linkedFixtureId ? `FX-${data.linkedFixtureId}` : 'SC-CIRCULAR')).toUpperCase();

  // Freight formatting: Con Indicación (TRY USD XX.XX/MT o USD XX.XX/MT FIRM) vs Invite Owners' Best
  let freightDisplay = 'INVITE OWNERS\' BEST';
  const isInviteMode = data.freightMode === 'INVITE_BEST';

  if (isInviteMode) {
    freightDisplay = 'INVITE OWNERS\' BEST';
  } else {
    const raw = data.freightIndication != null ? String(data.freightIndication).trim() : '';
    const num = parseFloat(raw.replace(',', '.').replace(/[^0-9.]/g, ''));
    if (Number.isFinite(num) && num > 0) {
      const formattedRate = num.toFixed(2);
      if (data.currentStatus === 'FIRM_OFFER') {
        freightDisplay = `USD ${formattedRate}/MT FIRM`;
      } else {
        freightDisplay = `TRY USD ${formattedRate}/MT`;
      }
    } else if (raw && !/invite owners/i.test(raw) && !/ideas invited/i.test(raw)) {
      if (data.currentStatus === 'FIRM_OFFER') {
        freightDisplay = `${raw.toUpperCase()} FIRM`;
      } else {
        freightDisplay = raw.toUpperCase().startsWith('TRY') ? raw.toUpperCase() : `TRY ${raw.toUpperCase()}`;
      }
    } else {
      freightDisplay = 'INVITE OWNERS\' BEST';
    }
  }

  const laycanDisplay = (data.laycan || 'PROMPT / PPT').toUpperCase();

  // Destinatario formatting
  const rawRecipientCompany = String(data.recipientCompany || '').trim();
  const rawRecipientEmail = String(data.recipientEmail || '').trim();

  const isBccOrMulti = Boolean(
    data.isMultiBcc ||
    data.isNeutral ||
    data.isMulti ||
    (Array.isArray(data.bccEmails) && data.bccEmails.length > 1) ||
    (Array.isArray(data.bccEmails) && data.bccEmails.length > 0 && !rawRecipientEmail) ||
    /\b(bcc|cco)\b/i.test(rawRecipientCompany) ||
    /\d+\s*armador/i.test(rawRecipientCompany) ||
    /contrapartes/i.test(rawRecipientCompany)
  );

  const isDefaultOrGeneric = !rawRecipientEmail && (
    !rawRecipientCompany ||
    /^(armador(\s*\/\s*destinatario)?|destinatario|selected shipowners.*)$/i.test(rawRecipientCompany) ||
    Boolean(data.isBlindOffer)
  );

  let recipientDisplay = '';
  if (isBccOrMulti || isDefaultOrGeneric) {
    recipientDisplay = 'SELECTED SHIPOWNERS / TONNAGE PROVIDERS (BLIND OFFER - CHARTERER PROTECTED)';
  } else if (rawRecipientEmail) {
    const cleanCompany = rawRecipientCompany
      .replace(/\s*\([^)]*\b(bcc|cco|id|uuid|[0-9a-f]{8,})\b[^)]*\)/gi, '')
      .trim()
      .toUpperCase() || 'ARMADOR';
    const blindTag = data.isBlindOffer ? ' (BLIND OFFER - CHARTERER PROTECTED)' : '';
    recipientDisplay = `${cleanCompany} <${rawRecipientEmail}>${blindTag}`;
  } else {
    const cleanCompany = rawRecipientCompany
      .replace(/\s*\([^)]*\b(bcc|cco|id|uuid|[0-9a-f]{8,})\b[^)]*\)/gi, '')
      .trim()
      .toUpperCase() || 'ARMADOR';
    const blindTag = data.isBlindOffer ? ' (BLIND OFFER - CHARTERER PROTECTED)' : '';
    recipientDisplay = `${cleanCompany}${blindTag}`;
  }

  // Contact formatting (No internal IDs, default or corporate email)
  const rawBrokerEmail =
    (data.brokerCorporateEmail && String(data.brokerCorporateEmail).trim()) ||
    (data.brokerCompanyEmail && String(data.brokerCompanyEmail).trim()) ||
    (data.corporateEmail && String(data.corporateEmail).trim()) ||
    (data.companyEmail && String(data.companyEmail).trim()) ||
    (data.brokerEmail && String(data.brokerEmail).trim()) ||
    (typeof brokerUserId === 'string' && brokerUserId.includes('@') ? brokerUserId.trim() : '') ||
    getActiveBrokerCorporateEmail();

  let cleanBrokerEmail = '';
  if (rawBrokerEmail) {
    const emailMatch = rawBrokerEmail.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (emailMatch) {
      cleanBrokerEmail = emailMatch[0];
    }
  }

  const defaultContactEmail = 'chartering@chartercorepro.com';
  const effectiveContactEmail = cleanBrokerEmail || defaultContactEmail;
  const contactDisplay = `SeaCharter Core PRO Broker Desk <${effectiveContactEmail}>`;

  const laytimeLine = (lr > 0 || dr > 0)
    ? `${lr > 0 ? `${lr.toLocaleString('en-US')} MT/D ${lPol}` : lPol} LOAD / ${dr > 0 ? `${dr.toLocaleString('en-US')} MT/D ${lPod}` : lPod} DISCH`
    : `${lPol} LOAD / ${lPod} DISCH`;

  return `ORDER / CARGO CIRCULAR - BROKER DESK
==================================================
REF / EXPEDIENTE : ${ref}
CORRIDOR         : ${corridor}
ROUTE            : ${pol} -> ${pod}
DESTINATARIO     : ${recipientDisplay}
STATUS           : FIRM INQUIRY / OPEN ORDER
CHARTERER        : ${chartererDisplay.toUpperCase()}
CARGO            : ${(data.cargoType || 'DRY BULK').toUpperCase()}, ${qtyDisplay}
LOAD PORT (POL)  : ${pol}
DISCH PORT (POD) : ${pod}
LAYTIME POL/POD  : ${laytimeLine}
LAYCAN           : ${laycanDisplay}
LOADING TERMS    : ${termsDisplay.toUpperCase()}
FREIGHT BASIS    : ${freightDisplay}
COMMISSION       : ${commPct}% BROKERAGE COMMISSION HERE
CONTACT          : ${contactDisplay}
==================================================
PLEASE PROPOSE SUITABLE TONNAGE RATED FIRM.`;
}

export function buildPdaRequestTemplateText(data = {}) {
  const lang = (data.lang || 'EN').toUpperCase();
  const isEs = lang === 'ES';
  const port = (data.portName || data.port || 'PORT').trim();
  const opRaw = String(data.operation || 'LOADING').trim().toUpperCase();
  const isLoad = opRaw === 'LOADING' || opRaw === 'LOAD' || opRaw === 'CARGA';
  const operation = isEs ? (isLoad ? 'CARGA' : 'DESCARGA') : (isLoad ? 'LOADING' : 'DISCHARGING');

  const qty = Number(data.quantityMt) || 0;
  const qtyStr = qty > 0 ? `${qty.toLocaleString('en-US')} MT` : 'TBN MT';
  const cargo = (data.cargoType || (isEs ? 'Granel Seco' : 'Dry Bulk')).trim();
  const vessel = (data.vesselName || 'M/V TBN').trim();
  const imo = data.vesselImo ? String(data.vesselImo).trim() : '';
  const vesselDisplay = imo ? `${vessel} (IMO: ${imo})` : vessel;
  const agent = (data.agentName || (isEs ? 'Equipo de Consignación' : 'Port Agency Team')).trim();

  const rate = Number(data.rateMtDay) || 0;
  const rateStr = rate > 0
    ? `${rate.toLocaleString('en-US')} ${isEs ? 'MT/día' : 'MT/day'}`
    : (isEs ? 'CQD / Ritmo habitual' : 'Customary Quick Despatch (CQD)');

  const estDays = data.estimatedPortDays != null && data.estimatedPortDays !== ''
    ? data.estimatedPortDays
    : (qty > 0 && rate > 0 ? +(qty / rate).toFixed(1) : (isEs ? '2-3 días' : '2-3 days'));

  const laycan = (data.laycan || (isEs ? 'Pronto / Prompt' : 'Prompt / PPT')).trim();
  const currency = (data.currency || 'USD').toUpperCase();

  const dwt = data.vesselDwt ? `${Number(data.vesselDwt).toLocaleString('en-US')} MT` : 'TBN';
  const gt = data.vesselGt ? String(data.vesselGt) : 'TBN';
  const nrt = data.vesselNrt ? String(data.vesselNrt) : 'TBN';
  const loa = data.vesselLoa ? `${data.vesselLoa} m` : 'TBN';
  const beam = data.vesselBeam ? `${data.vesselBeam} m` : '';
  const draft = data.vesselDraft ? `${data.vesselDraft} m` : 'TBN';

  if (isEs) {
    return [
      `ASUNTO: Solicitud de PDA - ${port} - ${qtyStr} ${cargo} - ${vesselDisplay}`,
      ``,
      `Estimado equipo de ${agent}:`,
      ``,
      `Agradeceremos nos faciliten su Proforma de Gastos Portuarios (PDA) e información operativa para la siguiente escala prevista:`,
      ``,
      `--- DATOS DE LA ESCALA ---`,
      `• Puerto de Escala: ${port}`,
      `• Operación: ${operation} (${qtyStr} ${cargo})`,
      `• Ritmo Previsto: ${rateStr}`,
      `• Estancia Estimada en Puerto: ${estDays} días`,
      `• Laycan / ETA Estimada: ${laycan}`,
      `• Moneda Solicitada: ${currency}`,
      ``,
      `--- DATOS TÉCNICOS ESTIMADOS DEL BUQUE (TBN) ---`,
      `• Buque: ${vesselDisplay}`,
      `• DWT / Calado Máx.: ${dwt} / ${draft}`,
      `• GT / NRT: ${gt} / ${nrt}`,
      `• Eslora (LOA): ${loa}${beam ? ` · Manga (Beam): ${beam}` : ''}`,
      ``,
      `--- DESGLOSE REQUERIDO DE COSTES (PDA) ---`,
      `Agradecemos desglose detallado de las siguientes partidas:`,
      `1. Pilotage (Practicaje de entrada, salida y enmiendas)`,
      `2. Towage (Remolque portuario y asistencia de remolcadores)`,
      `3. Mooring / Unmooring (Amarre y desamarre)`,
      `4. Port & Harbour Dues (Tasas portuarias T0, T1, T2, T3 o tasas de tonelaje)`,
      `5. Lighthouse / Channel Dues (Señalización marítima y tarifas de canal)`,
      `6. Agency Fee (Honorarios oficiales de agencia consignataria)`,
      `7. ISPS & Customs / Clearance Charges (Seguridad portuaria, aduana y despacho)`,
      `8. Tasas MARPOL y sanitarias obligatorias`,
      ``,
      `Asimismo, rogamos confirmen:`,
      `- Calado máximo admisible, eslora y manga autorizadas en muelle y canal.`,
      `- Horarios ordinarios de estiba, turnos y recargos por horas extraordinarias.`,
      `- Tiempo de espera medio o congestión actual en rada/muelle.`,
      ``,
      `Quedamos a la espera de su proforma.`,
      ``,
      `Atentamente,`,
      `SeaCharter Broker Desk`
    ].join('\n');
  }

  return [
    `SUBJECT: PDA Request - ${port} - ${qtyStr} ${cargo} - ${vesselDisplay}`,
    ``,
    `Dear ${agent},`,
    ``,
    `Good day.`,
    ``,
    `Please provide your official Proforma Disbursement Account (PDA) and operational port advice for the following prospective call:`,
    ``,
    `--- CALL PARTICULARS ---`,
    `• Port of Call: ${port}`,
    `• Operation: ${operation} (${qtyStr} ${cargo})`,
    `• Expected Loading/Discharge Rate: ${rateStr}`,
    `• Estimated Laytime / Port Stay: ${estDays} days`,
    `• Laycan / Estimated ETA: ${laycan}`,
    `• Requested Currency: ${currency}`,
    ``,
    `--- VESSEL PARTICULARS (APPROX / TBN) ---`,
    `• Vessel Name: ${vesselDisplay}`,
    `• DWT / Max Draft: ${dwt} / ${draft}`,
    `• GT / NRT: ${gt} / ${nrt}`,
    `• LOA: ${loa}${beam ? ` · Beam: ${beam}` : ''}`,
    ``,
    `--- REQUIRED COST BREAKDOWN (PDA) ---`,
    `Please provide an itemized breakdown covering the following items:`,
    `1. Pilotage (Inward, outward and shifting)`,
    `2. Towage (Tugboat assistance and standby)`,
    `3. Mooring and Unmooring services`,
    `4. Port / Harbour Dues & Tonnage Taxes`,
    `5. Lighthouse & Channel / Fairway Dues`,
    `6. Agency Fee (Standard Agency Fee)`,
    `7. ISPS, Security, Customs & Clearance Charges`,
    `8. Mandatory Port Waste/Garbage (MARPOL) and sanitary dues`,
    ``,
    `Additionally, please advise:`,
    `- Current draft / LOA / beam restrictions at berth and approach channel.`,
    `- Normal working hours, shifts, and overtime tariffs.`,
    `- Expected port lineup, lineup waiting time, or congestion at anchorage.`,
    ``,
    `Thank you in advance for your prompt assistance.`,
    ``,
    `Best regards,`,
    `SeaCharter Broker Desk`
  ].join('\n');
}

export function resolveVesselHydratedSpecs(query = {}, sessionCache = null) {
  const result = {
    name: query.name || query.vessel_name || query.vesselName || '',
    imo: String(query.imo || query.vessel_imo || query.vesselImo || query.imo_number || '').replace(/\D/g, ''),
    dwt: query.dwt || query.vessel_dwt || query.vesselDwt || query.deadweight || '',
    gt: query.gt || query.gross_tonnage || query.vessel_gt || query.vesselGt || '',
    nrt: query.nrt || query.net_tonnage || query.vessel_nrt || query.vesselNrt || '',
    loa: query.loa || query.loa_m || query.loaM || query.length_overall || query.lengthOverall || query.loa_meters || query.vessel_loa || query.vesselLoa || query.dimension_loa || '',
    beam: query.beam || query.beam_m || query.beamM || query.breadth || query.breadth_extreme || query.breadthExtreme || query.beam_meters || query.vessel_beam || query.vesselBeam || query.dimension_beam || query.manga || '',
    draft: query.draft || query.draft_meters || query.vessel_draft || query.vesselDraft || query.max_draft || query.draft_m || query.draftM || '',
  };

  const cleanImo = result.imo;
  const cleanName = String(result.name || '').trim().toUpperCase();

  const pullFromRecord = (rec) => {
    if (!rec) return;
    if (!result.name && (rec.vessel_name || rec.vesselName || rec.name)) {
      result.name = rec.vessel_name || rec.vesselName || rec.name;
    }
    if (!result.imo && (rec.imo || rec.imo_number || rec.vessel_imo || rec.vesselImo)) {
      result.imo = String(rec.imo || rec.imo_number || rec.vessel_imo || rec.vesselImo).replace(/\D/g, '');
    }
    if (!result.dwt && (rec.dwt || rec.vessel_dwt || rec.vesselDwt || rec.deadweight)) {
      result.dwt = rec.dwt || rec.vessel_dwt || rec.vesselDwt || rec.deadweight;
    }
    if (!result.gt && (rec.gt || rec.gross_tonnage || rec.vessel_gt || rec.vesselGt)) {
      result.gt = rec.gt || rec.gross_tonnage || rec.vessel_gt || rec.vesselGt;
    }
    if (!result.nrt && (rec.nrt || rec.net_tonnage || rec.vessel_nrt || rec.vesselNrt)) {
      result.nrt = rec.nrt || rec.net_tonnage || rec.vessel_nrt || rec.vesselNrt;
    }
    if (!result.loa) {
      result.loa = rec.loa || rec.loa_m || rec.loaM || rec.length_overall || rec.lengthOverall || rec.loa_meters || rec.vessel_loa || rec.vesselLoa || rec.dimension_loa || '';
    }
    if (!result.beam) {
      result.beam = rec.beam || rec.beam_m || rec.beamM || rec.breadth || rec.breadth_extreme || rec.breadthExtreme || rec.beam_meters || rec.vessel_beam || rec.vesselBeam || rec.dimension_beam || rec.manga || '';
    }
    if (!result.draft) {
      result.draft = rec.draft || rec.draft_meters || rec.vessel_draft || rec.vesselDraft || rec.max_draft || rec.draft_m || rec.draftM || '';
    }
  };

  const matchesRecord = (rec) => {
    if (!rec) return false;
    const rImo = String(rec.imo || rec.imo_number || rec.vessel_imo || rec.vesselImo || '').replace(/\D/g, '');
    if (cleanImo && rImo && cleanImo === rImo) return true;
    const rName = String(rec.vessel_name || rec.vesselName || rec.name || '').trim().toUpperCase();
    if (cleanName && rName && (cleanName === rName || cleanName.includes(rName) || rName.includes(cleanName))) {
      return true;
    }
    return false;
  };

  // 1. Session Cache si se pasa
  if (sessionCache instanceof Map && cleanImo) {
    pullFromRecord(sessionCache.get(cleanImo));
  }

  // 2. Estado de la Calculadora (window.State / SeaCharterStore / DOM)
  if (typeof window !== 'undefined') {
    const s = window.State || {};
    const scStore = typeof window.SeaCharterStore?.getState === 'function' ? window.SeaCharterStore.getState() : {};
    const calcVesselName = String(s.vessel || scStore.vessel || '').trim().toUpperCase();
    const calcVesselImo = String(s.imo || scStore.imo || '').replace(/\D/g, '');

    const isCalcMatch =
      (cleanImo && calcVesselImo && cleanImo === calcVesselImo) ||
      (cleanName && calcVesselName && (cleanName === calcVesselName || cleanName.includes(calcVesselName) || calcVesselName.includes(cleanName))) ||
      (!cleanImo && (!cleanName || cleanName === 'M/V TBN' || cleanName === 'TBN'));

    if (isCalcMatch) {
      pullFromRecord({
        vessel_name: s.vessel || scStore.vessel,
        imo: s.imo || scStore.imo,
        dwt: s.dwt || scStore.dwt,
        gt: s.gt || scStore.gt,
        nrt: s.nrt || scStore.nrt,
        loa: s.loa || scStore.loa || s.vesselLoa,
        beam: s.beam || scStore.beam || s.vesselBeam,
        draft: s.draft || scStore.draft || s.vesselDraft,
      });

      if (typeof document !== 'undefined') {
        const domVal = (id) => {
          const el = document.getElementById(id);
          return el ? String(el.value != null ? el.value : (el.innerText || '')).trim() : '';
        };

        if (!result.name) result.name = domVal('nombre-buque-calculadora') || domVal('vessel-name') || domVal('vessel-search');
        if (!result.imo) result.imo = domVal('vessel-identity-imo').replace(/\D/g, '');
        if (!result.dwt) result.dwt = domVal('vessel-identity-dwt') || domVal('vessel-dwt');
        if (!result.gt) result.gt = domVal('vessel-identity-gt') || domVal('vessel-gt');
        if (!result.nrt) result.nrt = domVal('vessel-identity-nrt');
        if (!result.loa) result.loa = domVal('vessel-identity-loa') || domVal('vessel-loa');
        if (!result.beam) result.beam = domVal('vessel-identity-beam') || domVal('vessel-beam');
        if (!result.draft) result.draft = domVal('vessel-draft') || domVal('vessel-identity-draft');
      }
    }

    // 3. In-memory pools en window
    const pools = [
      ...(Array.isArray(window.vesselsMaster) ? window.vesselsMaster : []),
      ...(Array.isArray(window.aisVesselsCache) ? window.aisVesselsCache : []),
      ...(window.vesselCache instanceof Map ? Array.from(window.vesselCache.values()) : []),
      ...(Array.isArray(window.vesselCache) ? window.vesselCache : [])
    ];
    for (const rec of pools) {
      if (matchesRecord(rec)) {
        pullFromRecord(rec);
        break;
      }
    }

    // 4. LocalStorage de sesión
    try {
      if (window.localStorage) {
        const rawLocalCache = window.localStorage.getItem('seacharter_vessel_cache') || window.localStorage.getItem('seacharter_ais_cache');
        if (rawLocalCache) {
          const parsed = JSON.parse(rawLocalCache);
          const list = Array.isArray(parsed) ? parsed : Object.values(parsed);
          for (const rec of list) {
            if (matchesRecord(rec)) {
              pullFromRecord(rec);
              break;
            }
          }
        }
      }
    } catch (_) {}
  }

  // Fallbacks calculados si faltan GT o NRT
  if (result.dwt && !result.gt) {
    result.gt = Math.round(Number(result.dwt) * 0.6);
  }
  if (result.gt && !result.nrt) {
    result.nrt = Math.round(Number(result.gt) * 0.6);
  }

  return result;
}

export const FIXTURE_PDAS_STORAGE_PREFIX = 'seacharter_broker_fixture_pdas_';

export function getFixturePdasStorageKey(userId) {
  return `${FIXTURE_PDAS_STORAGE_PREFIX}${userId || 'anonymous'}`;
}

export function loadAllFixturePdas(userId) {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(getFixturePdasStorageKey(userId));
    return raw ? JSON.parse(raw) : {};
  } catch (err) {
    console.warn('[BrokerDesk] Error reading fixture PDAs from localStorage:', err);
    return {};
  }
}

export function saveAllFixturePdas(userId, data) {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(getFixturePdasStorageKey(userId), JSON.stringify(data));
  } catch (err) {
    console.warn('[BrokerDesk] Error saving fixture PDAs to localStorage:', err);
  }
}

export function getPdasForFixture(fixtureId, userId) {
  const all = loadAllFixturePdas(userId);
  const fixtureData = all[String(fixtureId)] || all[Number(fixtureId)] || {};
  return {
    pdas: Array.isArray(fixtureData.pdas) ? fixtureData.pdas : [],
    overrides: fixtureData.overrides || {
      pol: null,
      pod: null,
      previousAlgoPdaTotal: null,
      polAlgoUsd: null,
      podAlgoUsd: null,
    }
  };
}

export function parsePdaAmount(raw) {
  if (raw == null) return 0;
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.max(0, raw) : 0;
  let str = String(raw).trim();
  if (!str) return 0;
  str = str.replace(/[^\d.,\-+]/g, '');
  if (!str) return 0;

  const hasDot = str.includes('.');
  const hasComma = str.includes(',');

  if (hasDot && hasComma) {
    const lastDot = str.lastIndexOf('.');
    const lastComma = str.lastIndexOf(',');
    if (lastDot < lastComma) {
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      str = str.replace(/,/g, '');
    }
  } else if (hasDot && !hasComma) {
    if (/\.\d{3}$/.test(str)) {
      str = str.replace(/\./g, '');
    }
  } else if (hasComma && !hasDot) {
    if (/,\d{3}$/.test(str)) {
      str = str.replace(/,/g, '');
    } else {
      str = str.replace(',', '.');
    }
  }

  const val = parseFloat(str);
  return Number.isFinite(val) ? Math.max(0, val) : 0;
}

export function updateFixturePdaStatus(fixtureId, leg, status, meta = {}, userId) {
  const all = loadAllFixturePdas(userId);
  const fixKey = String(fixtureId);
  const fixtureData = all[fixKey] || { pdas: [], overrides: {} };
  const tracking = fixtureData.tracking || fixtureData.status || {};

  const updatedTracking = {
    ...tracking,
    [leg]: {
      status,
      updatedAt: new Date().toISOString(),
      agentName: meta.agentName || tracking[leg]?.agentName || '',
      date: meta.date || new Date().toISOString(),
      ...meta,
    }
  };

  all[fixKey] = {
    ...fixtureData,
    tracking: updatedTracking,
    status: {
      ...(fixtureData.status || {}),
      [leg]: status,
    }
  };
  saveAllFixturePdas(userId, all);
  return all[fixKey];
}

export function getFixturePdaStatus(fixtureId, leg, userId) {
  const all = loadAllFixturePdas(userId);
  const fixKey = String(fixtureId);
  const fixtureData = all[fixKey] || { pdas: [], overrides: {} };
  const legKey = leg === 'ORIGIN' ? 'pol' : 'pod';

  if (fixtureData.overrides?.[legKey]?.appliedPdaId || fixtureData.pdas?.some((p) => p.leg === leg && p.appliedToCalc)) {
    return 'APPLIED';
  }
  if (fixtureData.pdas?.some((p) => p.leg === leg)) {
    return 'RECEIVED';
  }
  const explicitStatus = fixtureData.tracking?.[leg]?.status || fixtureData.status?.[leg];
  if (explicitStatus === 'REQUESTED') {
    return 'REQUESTED';
  }
  return 'PENDING';
}

export function saveFixturePda(fixtureId, pdaData, userId) {
  const all = loadAllFixturePdas(userId);
  const fixKey = String(fixtureId);
  const fixtureData = all[fixKey] || { pdas: [], overrides: {} };
  const existingPdas = Array.isArray(fixtureData.pdas) ? fixtureData.pdas : [];

  const pdaId = pdaData.id || `pda_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const leg = (pdaData.leg || 'ORIGIN').toUpperCase();
  const agentKey = pdaData.agentKey || `${leg}_${String(pdaData.agentName || 'agent').toLowerCase().replace(/\s+/g, '_')}`;

  const newPda = {
    id: pdaId,
    fixtureId: String(fixtureId),
    leg,
    agentKey,
    agentName: pdaData.agentName || 'Agente Consignatario',
    agentEmail: pdaData.agentEmail || '',
    amount: parsePdaAmount(pdaData.amount),
    currency: (pdaData.currency || 'USD').toUpperCase(),
    source: (pdaData.source || 'EMAIL').toUpperCase(),
    fileName: pdaData.fileName || '',
    fileMime: pdaData.fileMime || '',
    fileSize: Number(pdaData.fileSize) || 0,
    fileData: pdaData.fileData || '',
    receivedAt: pdaData.receivedAt || new Date().toISOString(),
    notes: pdaData.notes || '',
    appliedToCalc: Boolean(pdaData.appliedToCalc),
  };

  const index = existingPdas.findIndex((p) => p.id === pdaId);
  let updatedPdas;
  if (index >= 0) {
    updatedPdas = [...existingPdas];
    updatedPdas[index] = newPda;
  } else {
    updatedPdas = [newPda, ...existingPdas];
  }

  all[fixKey] = {
    ...fixtureData,
    pdas: updatedPdas,
    status: {
      ...(fixtureData.status || {}),
      [leg]: newPda.appliedToCalc ? 'APPLIED' : (fixtureData.status?.[leg] === 'APPLIED' ? 'APPLIED' : 'RECEIVED'),
    },
    tracking: {
      ...(fixtureData.tracking || {}),
      [leg]: {
        status: newPda.appliedToCalc ? 'APPLIED' : (fixtureData.status?.[leg] === 'APPLIED' ? 'APPLIED' : 'RECEIVED'),
        agentName: newPda.agentName,
        date: new Date().toISOString(),
      }
    }
  };
  saveAllFixturePdas(userId, all);
  return { fixtureData: all[fixKey], savedPda: newPda };
}

export function deleteFixturePda(fixtureId, pdaId, userId) {
  const all = loadAllFixturePdas(userId);
  const fixKey = String(fixtureId);
  const fixtureData = all[fixKey] || { pdas: [], overrides: {} };
  const existingPdas = Array.isArray(fixtureData.pdas) ? fixtureData.pdas : [];

  const target = existingPdas.find((p) => p.id === pdaId);
  const updatedPdas = existingPdas.filter((p) => p.id !== pdaId);

  let updatedOverrides = { ...(fixtureData.overrides || {}) };
  if (target && target.appliedToCalc) {
    const legKey = target.leg === 'ORIGIN' ? 'pol' : 'pod';
    updatedOverrides[legKey] = null;
  }

  all[fixKey] = {
    ...fixtureData,
    pdas: updatedPdas,
    overrides: updatedOverrides,
  };
  saveAllFixturePdas(userId, all);

  if (target && target.appliedToCalc) {
    const remainingApplied = updatedPdas.find((p) => p.appliedToCalc);
    if (!remainingApplied) {
      updateCalculatorPdaBadgeInDom('✨ Auto', 'AUTO');
    } else {
      updateCalculatorPdaBadgeInDom(`PDA Agente · ${remainingApplied.fileName || remainingApplied.agentName}`, 'PDA_AGENT');
    }
  }

  return all[fixKey];
}

export function applyFixturePdaToCalculator(fixtureId, pda, userId) {
  const all = loadAllFixturePdas(userId);
  const fixKey = String(fixtureId);
  const fixtureData = all[fixKey] || { pdas: [], overrides: {} };
  const pdas = Array.isArray(fixtureData.pdas) ? fixtureData.pdas : [];

  const legKey = pda.leg === 'ORIGIN' ? 'pol' : 'pod';

  const s = (typeof window !== 'undefined' && window.State) ? window.State : {};
  const currentPolDom = typeof document !== 'undefined' ? parseFloat(document.getElementById('pda-pol')?.value) : 0;
  const currentPodDom = typeof document !== 'undefined' ? parseFloat(document.getElementById('pda-pod')?.value) : 0;

  const currentPol = Number.isFinite(currentPolDom) && currentPolDom > 0 ? currentPolDom : (Number(s.pdaPol) || 0);
  const currentPod = Number.isFinite(currentPodDom) && currentPodDom > 0 ? currentPodDom : (Number(s.pdaPod) || 0);

  const prevPolAlgo = fixtureData.overrides?.polAlgoUsd ?? s.previousAlgoPdaPol ?? currentPol;
  const prevPodAlgo = fixtureData.overrides?.podAlgoUsd ?? s.previousAlgoPdaPod ?? currentPod;
  const prevTotalAlgo = fixtureData.overrides?.previousAlgoPdaTotal ?? (prevPolAlgo + prevPodAlgo);

  if (s) {
    if (s.previousAlgoPdaPol == null) s.previousAlgoPdaPol = prevPolAlgo;
    if (s.previousAlgoPdaPod == null) s.previousAlgoPdaPod = prevPodAlgo;
    if (s.previousAlgoPdaTotal == null) s.previousAlgoPdaTotal = prevTotalAlgo;
  }

  const amt = parsePdaAmount(pda.amount);

  const updatedPdas = pdas.map((item) => {
    if (item.id === pda.id) {
      return { ...item, appliedToCalc: true };
    }
    if (item.leg === pda.leg) {
      return { ...item, appliedToCalc: false };
    }
    return item;
  });

  const updatedOverrides = {
    ...fixtureData.overrides,
    previousAlgoPdaTotal: prevTotalAlgo,
    polAlgoUsd: prevPolAlgo,
    podAlgoUsd: prevPodAlgo,
    pdaPolManualOverride: legKey === 'pol' ? true : Boolean(fixtureData.overrides?.pdaPolManualOverride),
    pdaPodManualOverride: legKey === 'pod' ? true : Boolean(fixtureData.overrides?.pdaPodManualOverride),
    [legKey]: {
      appliedPdaId: pda.id,
      amountUsd: amt,
      source: 'PDA_AGENT',
      sourceLabel: `PDA Agente · ${pda.fileName || pda.agentName || 'Cotización'}`,
      fileName: pda.fileName || '',
      agentName: pda.agentName || '',
    }
  };

  all[fixKey] = {
    pdas: updatedPdas,
    overrides: updatedOverrides,
    status: {
      ...(fixtureData.status || {}),
      [pda.leg]: 'APPLIED',
    },
    tracking: {
      ...(fixtureData.tracking || {}),
      [pda.leg]: {
        status: 'APPLIED',
        agentName: pda.agentName || '',
        date: new Date().toISOString(),
      }
    }
  };
  saveAllFixturePdas(userId, all);

  if (typeof document !== 'undefined') {
    const targetInput = document.getElementById(legKey === 'pol' ? 'pda-pol' : 'pda-pod');
    if (targetInput) {
      targetInput.value = amt;
      targetInput.dataset.manualOverride = 'true';
      targetInput.dataset.pdaManualOverride = 'true';
      try {
        targetInput.dispatchEvent(new Event('input', { bubbles: true }));
        targetInput.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (_) {}
    }
  }

  if (s) {
    if (legKey === 'pol') {
      s.pdaPolManualOverride = true;
      s.pdaPolOverrideValue = amt;
      s.pdaPol = amt;
    }
    if (legKey === 'pod') {
      s.pdaPodManualOverride = true;
      s.pdaPodOverrideValue = amt;
      s.pdaPod = amt;
    }
    const finalPol = Number(s.pdaPol || 0);
    const finalPod = Number(s.pdaPod || 0);
    const newTotal = finalPol + finalPod;
    s.costPda = newTotal;

    if (typeof document !== 'undefined') {
      const resCostPda = document.getElementById('res-cost-pda');
      if (resCostPda) {
        resCostPda.innerText = `$${Math.round(newTotal).toLocaleString('en-US')}`;
      }
    }

    if (typeof window.getPortPdaBreakdown === 'function') {
      window.getPortPdaBreakdown('pol', finalPol);
      window.getPortPdaBreakdown('pod', finalPod);
    }
    if (typeof window.runEngine === 'function') {
      window.runEngine();
    }

    // Post-runEngine reconciliation para garantizar cuadre exacto al dólar
    const reconciledPol = s.pdaPolManualOverride && s.pdaPolOverrideValue != null ? s.pdaPolOverrideValue : Number(s.pdaPol || 0);
    const reconciledPod = s.pdaPodManualOverride && s.pdaPodOverrideValue != null ? s.pdaPodOverrideValue : Number(s.pdaPod || 0);
    s.pdaPol = reconciledPol;
    s.pdaPod = reconciledPod;
    s.costPda = reconciledPol + reconciledPod;

    if (typeof document !== 'undefined') {
      const polEl = document.getElementById('pda-pol');
      const podEl = document.getElementById('pda-pod');
      if (polEl && s.pdaPolManualOverride && s.pdaPolOverrideValue != null) polEl.value = s.pdaPolOverrideValue;
      if (podEl && s.pdaPodManualOverride && s.pdaPodOverrideValue != null) podEl.value = s.pdaPodOverrideValue;
      const resCostPda = document.getElementById('res-cost-pda');
      if (resCostPda) {
        resCostPda.innerText = `$${Math.round(s.costPda).toLocaleString('en-US')}`;
      }
    }
  }

  const badgeLabel = `PDA Agente · ${pda.fileName || pda.agentName || 'Cotización'}`;
  updateCalculatorPdaBadgeInDom(badgeLabel, 'PDA_AGENT');

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('calculator:state-updated'));
      window.dispatchEvent(new CustomEvent('voyage-params:updated'));
    } catch (_) {}
  }

  return all[fixKey];
}

export function revertFixturePdaToEstimation(fixtureId, userId) {
  const all = loadAllFixturePdas(userId);
  const fixKey = String(fixtureId);
  const fixtureData = all[fixKey] || { pdas: [], overrides: {} };
  const pdas = Array.isArray(fixtureData.pdas) ? fixtureData.pdas : [];

  const s = (typeof window !== 'undefined' && window.State) ? window.State : {};
  const polAlgo = fixtureData.overrides?.polAlgoUsd ?? s.previousAlgoPdaPol ?? 0;
  const podAlgo = fixtureData.overrides?.podAlgoUsd ?? s.previousAlgoPdaPod ?? 0;
  const totalAlgo = fixtureData.overrides?.previousAlgoPdaTotal ?? (polAlgo + podAlgo);

  const updatedPdas = pdas.map((item) => ({ ...item, appliedToCalc: false }));
  const updatedOverrides = {
    previousAlgoPdaTotal: totalAlgo,
    polAlgoUsd: polAlgo,
    podAlgoUsd: podAlgo,
    pdaPolManualOverride: false,
    pdaPodManualOverride: false,
    pol: null,
    pod: null,
  };

  const hasOriginPdas = updatedPdas.some((p) => p.leg === 'ORIGIN');
  const hasDestPdas = updatedPdas.some((p) => p.leg === 'DESTINATION');

  all[fixKey] = {
    pdas: updatedPdas,
    overrides: updatedOverrides,
    status: {
      ...(fixtureData.status || {}),
      ORIGIN: hasOriginPdas ? 'RECEIVED' : (fixtureData.status?.ORIGIN === 'REQUESTED' ? 'REQUESTED' : 'PENDING'),
      DESTINATION: hasDestPdas ? 'RECEIVED' : (fixtureData.status?.DESTINATION === 'REQUESTED' ? 'REQUESTED' : 'PENDING'),
    },
    tracking: {
      ...(fixtureData.tracking || {}),
      ORIGIN: {
        ...(fixtureData.tracking?.ORIGIN || {}),
        status: hasOriginPdas ? 'RECEIVED' : (fixtureData.tracking?.ORIGIN?.status === 'REQUESTED' ? 'REQUESTED' : 'PENDING'),
      },
      DESTINATION: {
        ...(fixtureData.tracking?.DESTINATION || {}),
        status: hasDestPdas ? 'RECEIVED' : (fixtureData.tracking?.DESTINATION?.status === 'REQUESTED' ? 'REQUESTED' : 'PENDING'),
      }
    }
  };
  saveAllFixturePdas(userId, all);

  if (typeof document !== 'undefined') {
    const polEl = document.getElementById('pda-pol');
    const podEl = document.getElementById('pda-pod');
    if (polEl) {
      polEl.dataset.manualOverride = 'false';
      delete polEl.dataset.pdaManualOverride;
      if (polAlgo > 0) {
        polEl.value = polAlgo;
        try {
          polEl.dispatchEvent(new Event('input', { bubbles: true }));
        } catch (_) {}
      }
    }
    if (podEl) {
      podEl.dataset.manualOverride = 'false';
      delete podEl.dataset.pdaManualOverride;
      if (podAlgo > 0) {
        podEl.value = podAlgo;
        try {
          podEl.dispatchEvent(new Event('input', { bubbles: true }));
        } catch (_) {}
      }
    }
  }

  if (s) {
    s.pdaPolManualOverride = false;
    s.pdaPodManualOverride = false;
    delete s.pdaPolOverrideValue;
    delete s.pdaPodOverrideValue;

    if (polAlgo > 0) s.pdaPol = polAlgo;
    if (podAlgo > 0) s.pdaPod = podAlgo;
    const finalPol = Number(s.pdaPol || 0);
    const finalPod = Number(s.pdaPod || 0);
    const newTotal = finalPol + finalPod;
    s.costPda = newTotal;

    if (typeof document !== 'undefined') {
      const resCostPda = document.getElementById('res-cost-pda');
      if (resCostPda) {
        resCostPda.innerText = `$${Math.round(newTotal).toLocaleString('en-US')}`;
      }
    }

    if (typeof window.getPortPdaBreakdown === 'function') {
      window.getPortPdaBreakdown('pol', finalPol);
      window.getPortPdaBreakdown('pod', finalPod);
    }
    if (typeof window.runEngine === 'function') {
      window.runEngine();
    }

    // Post-runEngine reconciliation
    const postPol = Number(s.pdaPol || 0);
    const postPod = Number(s.pdaPod || 0);
    s.costPda = postPol + postPod;
    if (typeof document !== 'undefined') {
      const resCostPda = document.getElementById('res-cost-pda');
      if (resCostPda) {
        resCostPda.innerText = `$${Math.round(s.costPda).toLocaleString('en-US')}`;
      }
    }
  }

  updateCalculatorPdaBadgeInDom('✨ Auto', 'AUTO');

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('calculator:state-updated'));
      window.dispatchEvent(new CustomEvent('voyage-params:updated'));
    } catch (_) {}
  }

  return all[fixKey];
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function updateCalculatorPdaBadgeInDom(label, mode = 'AUTO') {
  if (typeof document === 'undefined') return;
  const container = document.getElementById('label-pda-cost-basis');
  if (!container) return;

  const existingBtn = container.querySelector('button');
  if (mode === 'PDA_AGENT') {
    if (existingBtn) {
      existingBtn.className = 'inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 px-1.5 py-0.5 rounded shadow-xs transition cursor-pointer';
      existingBtn.title = 'PDA de Agente aplicada a la Calculadora. Clic para editar';
      existingBtn.innerHTML = `<i class="fa-solid fa-file-invoice-dollar text-emerald-600"></i> ${escapeHtml(label)}`;
    }
  } else if (mode === 'MANUAL') {
    if (existingBtn) {
      existingBtn.className = 'inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded shadow-xs transition cursor-pointer';
      existingBtn.title = 'PDA modificada manualmente. Clic para editar';
      existingBtn.innerHTML = `<i class="fa-solid fa-pen text-amber-600"></i> Manual`;
    }
  } else {
    if (existingBtn) {
      existingBtn.className = 'inline-flex items-center gap-0.5 text-[10px] font-extrabold text-sky-600 bg-sky-50 hover:bg-sky-100 border border-sky-200 px-1.5 py-0.5 rounded shadow-sm transition cursor-pointer';
      existingBtn.title = 'Calculado algorítmicamente a partir de GT y LOA. Clic para editar costes';
      existingBtn.innerHTML = '✨ Auto';
    }
  }
}

function getFileIcon(filename = '') {
  const ext = filename.split('.').pop()?.toLowerCase();
  if (ext === 'pdf') return 'fa-solid fa-file-pdf text-rose-600';
  if (['xlsx', 'xls', 'csv'].includes(ext)) return 'fa-solid fa-file-excel text-emerald-600';
  if (['png', 'jpg', 'jpeg'].includes(ext)) return 'fa-solid fa-file-image text-indigo-600';
  return 'fa-solid fa-file text-slate-500';
}

function formatFileSize(bytes = 0) {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export {
  normalizePortText,
  KNOWN_PORT_MAP,
  suggestCorridorFromCountry,
  resolvePortCountrySync,
  searchPortCatalogWithCountry,
  computeBallastEstimateToPol
};

const CORRIDORS = [
  { value: 'ALL', label: 'Todos los Corredores' },
  { value: 'MED', label: 'Mediterráneo (MED)' },
  { value: 'WEST_AFRICA', label: 'África Occidental (WEST_AFRICA)' },
  { value: 'NORTH_EUROPE', label: 'Norte de Europa (NORTH_EUROPE)' },
  { value: 'AMERICAS', label: 'Américas (AMERICAS)' },
  { value: 'ASIA_ME', label: 'Asia & Oriente Medio (ASIA_ME)' },
];

export function isFixtureOwnerConfirmed(f) {
  if (!f) return false;
  if (f.owner_recap_status === 'OWNER_CONFIRMED') return true;
  if (f.owner_confirmed === true || f.owner_confirmed === 'true' || f.owner_confirmed === 1) return true;
  if (f.owner_confirmation_status === 'OWNER_QUOTED' || f.owner_confirmation_status === 'CONFIRMED') return true;
  if (f.owner_confirmation_at || f.owner_confirmed_at || f.owner_quoted_at) return true;
  if (f.blind_status === 'owner_quoted') return true;
  if (Boolean(f.owner_quoted_rate_usd || f.owner_quoted_freight)) return true;
  if (f.status === 'FIXED' || f.status === 'QUOTED_TO_BROKER') return true;
  if (typeof f.notes === 'string' && (f.notes.includes('[OWNER_CONFIRMED') || f.notes.includes('[ARMADOR_CONFIRMADO'))) return true;
  return false;
}

export function formatVesselDisplayName(rawName) {
  if (!rawName) return '';
  const clean = String(rawName).trim();
  if (!clean) return '';
  if (/^TBN(\b|$)/i.test(clean)) {
    return clean;
  }
  if (/^(M\/V|MV\s|M\.V\.|MT\s|M\/T)/i.test(clean)) {
    return clean;
  }
  return `M/V ${clean}`;
}

export function buildBrokerFixtureRecapText(f = {}, options = {}) {
  const mode = (typeof options === 'string' ? options : options?.mode) || 'on_subs';
  const isFinal = mode === 'final';

  const chartererName =
    (f.charterer_company_name && !f.charterer_company_name.includes('Confidencial') && f.charterer_company_name) ||
    (f.counterparty_name && !f.counterparty_name.includes('Confidencial') && f.counterparty_name) ||
    f.charterer_real_name ||
    'Cargador Directo Verificado';
  const chartererContact = f.charterer_contact_name || f.counterparty_contact_name || f.contact_name || '';
  const chartererEmail = f.charterer_email || f.counterparty_email || f.contact_email || '';
  const chartererPhone = f.charterer_phone || f.counterparty_phone || f.contact_phone || '';

  const ownerName = f.linked_owner_name || f.owner_name || f.shipowner_name || 'Armador Verificado';
  const rawVesselName = f.linked_vessel_name || f.vessel_name;
  const isTbn = Boolean(f.is_tbn || !rawVesselName || String(rawVesselName).trim().toUpperCase() === 'TBN');

  let vesselName = isTbn
    ? (isFinal ? 'M/V TBN [ADVERTENCIA: Buque pendiente de nominación definitiva por el armador]' : 'M/V TBN (A designar por el armador / bróker)')
    : (rawVesselName || 'Buque Nominado');
  const imoNumber = (!isTbn && (f.linked_vessel_imo || f.vessel_imo)) ? String(f.linked_vessel_imo || f.vessel_imo) : null;
  const vesselDisplay = imoNumber ? `${vesselName} (IMO ${imoNumber})` : vesselName;

  const pol = f.load_port || 'POL';
  const pod = f.discharge_port || 'POD';
  const cargo = f.cargo_type || 'Granel / Carga Seca';
  const qty = Number(f.quantity_mt || 0).toLocaleString();
  const freight = f.freight_rate_usd != null && f.freight_rate_usd !== '' ? f.freight_rate_usd : (f.freight_rate || 0);
  const basis = f.rate_basis || 'USD/MT';
  const freightTerms = f.freight_terms || 'FIOST bss 1/1';
  const commPct = f.commission_pct || 1.25;
  const laycanStart = f.laycan_start ? String(f.laycan_start).slice(0, 10) : '';
  const laycanEnd = f.laycan_end ? String(f.laycan_end).slice(0, 10) : '';
  const laycanStr = laycanStart && laycanEnd ? `${laycanStart} / ${laycanEnd}` : (laycanStart || laycanEnd || 'Prompt / A convenir');
  const dateStr = new Date().toISOString().slice(0, 10);

  const titleHeader = isFinal
    ? `FINAL RECAP (FIXED / CLEAN) — SEACHARTER CORE PRO · BROKER DESK\nRef: FIXTURE-${f.id || 'FIXED'} | Fecha: ${dateStr}`
    : `FIXTURE RECAP (ON SUBS) — SEACHARTER CORE PRO · BROKER DESK\nRef: FIXTURE-${f.id || 'ON_SUBS'} | Fecha: ${dateStr}`;

  const commissionSection = isFinal
    ? `6. BROKERAGE COMMISSION & ADDRESS CONFIRMATION:
   - COMMISSION: ${commPct}% total address/brokerage commission confirmed and payable by Owners on gross amount of freight, deadfreight and demurrage.
   - ADDRESS & REMITTANCE: Deductible from freight payment or remitted directly to SeaCharter Core PRO broker account upon B/L release.`
    : `6. BROKERAGE COMMISSION:
   - COMMISSION: ${commPct}% total address/brokerage commission payable by Owners on gross amount of freight, deadfreight and demurrage.`;

  const subjectsSection = isFinal
    ? `8. SUBJECTS STATUS:
   - Subjects lifted / Confirmed clean. All subjects lifted with full approval from Owners and Charterers.
   - Clean and binding fixture agreement as per agreed terms and proforma charter party.`
    : `8. SUBJECTS (24 HOURS):
   - Subject to Recap / Stem / Owners' & Charterers' Approval 24h
   - Subject to stem confirmation and shippers' / receivers' approval
   - Subject to Owners' and Charterers' board/management approval within 24 hours of recap`;

  const footerText = isFinal
    ? `======================================================================
End of Final Recap — Clean and fully fixed operation.
======================================================================`
    : `======================================================================
End of Fixture Recap — Please confirm acceptance of above terms.
======================================================================`;

  return `======================================================================
${titleHeader}
======================================================================

1. MAIN TERMS & PARTIES:
   - CHARTERERS: ${chartererName}${chartererContact ? ` (Attn: ${chartererContact})` : ''}${chartererEmail ? ` | Email: ${chartererEmail}` : ''}${chartererPhone ? ` | Tel: ${chartererPhone}` : ''}
   - OWNERS / DISPONENT OWNERS: ${ownerName}
   - BROKER: Mesa Bróker SeaCharter Core PRO (Intermediación Neutral Verificada)

2. VESSEL NOMINATION:
   - VESSEL: ${vesselDisplay}
   - BUILT / FLAG / CLASS: Built as per Q88 / Fully Classed IACS
   - ITINERARY / POSITION: Open prompt on position

3. CARGO & QUANTITY:
   - COMMODITY: ${cargo}
   - QUANTITY: ${qty} MT (5% MOLOO at Owners' option)

4. ROUTE & LAYCAN:
   - PORT OF LOADING (POL): 1 Safe Berth, 1 Safe Port ${pol}
   - PORT OF DISCHARGE (POD): 1 Safe Berth, 1 Safe Port ${pod}
   - LAYCAN: ${laycanStr}

5. COMMERCIAL TERMS & FREIGHT:
   - FREIGHT RATE: USD $${freight} per MT
   - FREIGHT BASIS & TERMS: ${freightTerms}
   - FREIGHT PAYMENT: 100% within 3 banking days after signing/releasing Bs/L, marked "Freight payable as per Charter Party"
   - DEMURRAGE / DESPATCH: USD PDPR / half despatch (as per proforma C/P)

${commissionSection}

7. PROFORMA C/P & GOVERNING LAW:
   - Proforma Charter Party: GENCON 1994 with standard logical amendments / English Law & London Arbitration.

${subjectsSection}

${footerText}`;
}

export const LAYTIME_OPTIONS = [
  'SHINC',
  'SHEX',
  'SHEX UU',
  'SHEX EIU',
  'FHINC',
  'FHEX',
  'SSHEX',
  'SSHINC',
  'CQD',
];

const FIXTURE_STATUSES = [
  { id: 'ALL', label: 'Todos', color: 'bg-slate-100 text-slate-700 border-slate-200' },
  { id: 'INDICATION', label: 'Indicación', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  { id: 'FIRM_OFFER', label: 'Oferta Firme', color: 'bg-amber-50 text-amber-700 border-amber-200' },
  { id: 'COUNTER', label: 'Contraoferta', color: 'bg-purple-50 text-purple-700 border-purple-200' },
  { id: 'ON_SUBS', label: 'On Subs', color: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  { id: 'FIXED', label: 'Fixed', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { id: 'FAILED', label: 'Failed', color: 'bg-rose-50 text-rose-700 border-rose-200' },
  { id: 'ARCHIVED', label: 'Archivados', color: 'bg-slate-100 text-slate-700 border-slate-200' },
];

const CONTACT_ROLES = [
  { id: 'ALL', label: 'Todos' },
  { id: 'SHIPOWNER', label: 'Armadores' },
  { id: 'CHARTERER', label: 'Cargadores' },
  { id: 'AGENT_ORIGIN', label: 'Agentes Origen' },
  { id: 'AGENT_DESTINATION', label: 'Agentes Destino' },
];

function formatCurrency(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '$0.00';
  return `$${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function isExpiringSoon(isoDate) {
  if (!isoDate) return false;
  const target = new Date(isoDate).getTime();
  const now = Date.now();
  const diffHours = (target - now) / (1000 * 60 * 60);
  return diffHours > 0 && diffHours <= 24;
}

function isExpired(isoDate) {
  if (!isoDate) return false;
  return new Date(isoDate).getTime() <= Date.now();
}

function getExpiryLabel(isoDate) {
  if (!isoDate) return null;
  const target = new Date(isoDate).getTime();
  const now = Date.now();
  const diffHours = Math.round((target - now) / (1000 * 60 * 60));
  if (diffHours <= 0) return 'Expirada';
  if (diffHours === 1) return 'Expira en 1h';
  if (diffHours <= 24) return `Expira en ${diffHours}h`;
  const diffDays = Math.round(diffHours / 24);
  return `Expira en ${diffDays}d`;
}

function getCountdownLabel(isoDate) {
  if (!isoDate) return '24h restante';
  const target = new Date(isoDate).getTime();
  const diffMs = target - Date.now();
  if (diffMs <= 0) return 'Caducada';
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));
  if (diffHours < 1) return `${diffMins}m restantes`;
  return `${diffHours}h ${diffMins}m restantes`;
}

function formatWorkflowStageLabel(stage) {
  switch (stage) {
    case 'CP_FINAL_ISSUED': return 'C/P Final Emitida';
    case 'CP_DRAFT_READY': return 'Borrador C/P Listo';
    case 'CP_SENT_FOR_VERIFICATION': return 'C/P En Verificación';
    case 'RECAP_ACCEPTED_BY_CHARTERER': return 'Recap Aceptado';
    case 'FINAL_RECAP_SENT_TO_CHARTERER': return 'Recap a Cargador';
    case 'OWNER_RECAP_PROPOSED': return 'Propuesta Armador';
    case 'SENT_TO_OWNER_FOR_RECAP': return 'Enviado a Armador';
    case 'CHARTERER_DETAILS_SUBMITTED': return 'Detalles Cargador';
    case 'RECAP_ISSUED': return 'Recap Emitido';
    default: return String(stage || '').replace(/_/g, ' ');
  }
}

function getRoleBadge(role) {
  switch (role) {
    case 'SHIPOWNER':
    case 'OWNER':
      return { label: 'Armador', style: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'CHARTERER':
      return { label: 'Cargador', style: 'bg-amber-50 text-amber-700 border-amber-200' };
    case 'AGENT_ORIGIN':
    case 'LOAD_AGENT':
      return { label: 'Agente Origen', style: 'bg-purple-50 text-purple-700 border-purple-200' };
    case 'AGENT_DESTINATION':
    case 'DISCHARGE_AGENT':
      return { label: 'Agente Destino', style: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
    case 'PORT_AGENT':
      return { label: 'Agente Portuario', style: 'bg-purple-50 text-purple-700 border-purple-200' };
    case 'CO_BROKER':
      return { label: 'Co-Broker', style: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
    default:
      return { label: role || 'Contacto', style: 'bg-slate-50 text-slate-700 border-slate-200' };
  }
}

// =========================================================================
// HELPER: LECTURA REACTIVA DEL ESTADO DEL ESTIMADOR / MOTOR DE CÁLCULO
// =========================================================================
function readLiveEstimationState() {
  if (typeof window === 'undefined') {
    return {
      pol: '',
      pod: '',
      distLaden: 0,
      distTotal: 0,
      portBallast: '',
      distBallast: 0,
      vesselName: '',
      dwt: 0,
      spdLaden: 0,
      spdBallast: 0,
      consSea: 0,
      consPort: 0,
      isDataBridge: false,
      pdaPol: 0,
      pdaPod: 0,
      totalPortExpenses: 0,
      priceSea: 0,
      pricePort: 0,
      cargoQty: 0,
      cargoType: '',
      charterPartyStandard: 'GENCON',
      loadRate: 0,
      dischRate: 0,
      laydays: '',
      cancelling: '',
      laydaysFree: 0,
      demurrageRate: 0,
      freightRate: 0,
      freightSell: 0,
      commPct: 0,
      breakEven: 0,
      sugOwner: 0,
      sugCharterer: 0,
      totalDays: 0,
      daysLaden: 0,
      daysBallast: 0,
      daysPort: 0,
      marginDays: 0,
      tceDaily: 0,
      tceTarget: 13000,
      tceSpread: 0,
      effectiveBuyRate: 0,
      effectiveSellRate: 0,
      brokerCommUsd: 0,
      grossSpreadPerMt: 0,
      commPerMt: 0,
      netMarginPerMt: 0,
      netProfitCharterer: 0,
      netProfitOwner: 0,
      hasWeatherRisk: false,
      hasDemurrageRisk: false,
      hasBallastRisk: false,
      activeReference: 'VY-SPOT'
    };
  }

  const s = window.State || {};
  const scStore = typeof window.SeaCharterStore?.getState === 'function' ? window.SeaCharterStore.getState() : {};
  const ler = window.lastEstimationResult || {};

  const num = (v) => {
    if (v == null || v === '') return 0;
    const n = typeof v === 'string' ? parseFloat(v.replace(/[^0-9.-]/g, '')) : Number(v);
    return Number.isFinite(n) ? n : 0;
  };

  const domVal = (id) => {
    const el = document.getElementById(id);
    if (!el) return '';
    return String(el.value != null ? el.value : (el.innerText || el.textContent || '')).trim();
  };

  const domNum = (id) => num(domVal(id));

  // 1. Ruta y Lastre
  const pol = s.pol || scStore.pol || domVal('port-pol') || '';
  const pod = s.pod || scStore.pod || domVal('port-pod') || '';
  const distLaden = num(s.distLaden) || num(scStore.distLaden) || domNum('dist-laden') || 0;
  const distTotal = num(s.totalMiles) || num(scStore.totalMiles) || domNum('dist-total') || distLaden;
  const portBallast = s.portBallast || scStore.portBallast || domVal('port-ballast') || '';
  const distBallast = num(s.distBallast) || num(scStore.distBallast) || domNum('dist-ballast') || 0;

  // 2. Buque
  const vesselName = s.vessel || scStore.vessel || domVal('vessel-search') || domVal('vessel-name') || '';
  const dwt = num(s.dwt) || num(scStore.dwt) || domNum('vessel-dwt') || domNum('vessel-identity-dwt') || 0;
  const spdLaden = num(s.spdLaden) || num(scStore.spdLaden) || domNum('spd-laden') || 0;
  const spdBallast = num(s.spdBallast) || num(scStore.spdBallast) || domNum('spd-ballast') || 0;
  const consSea = num(s.consSea) || num(scStore.consSea) || domNum('cons-sea') || 0;
  const consPort = num(s.consPort) || num(scStore.consPort) || domNum('cons-port') || 0;
  const isDataBridge = Boolean(
    s.nplDataOrigin === 'DataBridge' ||
    s.dataBridgeVessel ||
    domVal('cons-sea-source-label').toLowerCase().includes('databridge') ||
    domVal('vessel-badge').toLowerCase().includes('live') ||
    domVal('vessel-badge').toLowerCase().includes('databridge')
  );

  // 3. Costes Portuarios y Búnker
  const pdaPol = num(s.pdaPol) || num(scStore.pdaPol) || domNum('pda-pol') || 0;
  const pdaPod = num(s.pdaPod) || num(scStore.pdaPod) || domNum('pda-pod') || 0;
  const totalPortExpenses = num(s.costPda) || num(s.gastos_puerto?.totalPortCost) || domNum('res-cost-pda') || (pdaPol + pdaPod);
  const priceSea = num(s.priceSea) || num(scStore.priceSea) || domNum('price-sea') || num(s.priceIfo) || domNum('price-ifo') || 0;
  const pricePort = num(s.pricePort) || num(scStore.pricePort) || domNum('price-port') || 0;

  // 4. Condiciones Comerciales
  const cargoQty = num(s.cargo) || num(s.cargoQuantity) || num(scStore.cargo) || domNum('cargo-qty') || 0;
  const cargoType = s.cargoType || scStore.cargoType || domVal('cargo-type') || '';
  const charterPartyStandard = s.charterPartyStandard || scStore.charterPartyStandard || domVal('charter-party-standard') || 'GENCON';
  const loadRate = num(s.loadRate) || num(scStore.loadRate) || domNum('rate-load') || 0;
  const dischRate = num(s.dischRate) || num(s.dischargeRate) || num(scStore.dischRate) || domNum('rate-disch') || 0;
  const laydays = s.laydays || s.laycanDate || domVal('gc-laycan-date') || domVal('asb-laycan-date') || '';
  const cancelling = s.cancelling || s.cancellingDate || domVal('gc-cancel-date') || domVal('asb-cancel-date') || '';
  const laydaysFree = domNum('laycan-dias-libres') || 0;
  const demurrageRate = num(s.demurrage) || num(scStore.demurrage) || domNum('demurrage-rate') || 0;
  const freightRate = num(s.freightRate) || num(scStore.freightRate) || domNum('freight-rate') || 0;
  const freightSell = num(s.freightSell) || num(scStore.freightSell) || domNum('freight-sell') || 0;
  const commPct = num(s.commPct) || num(scStore.commPct) || domNum('comm-pct') || 0;

  // Resultados de Motor
  const breakEven = num(ler.breakEven) || num(s.breakEven) || num(s.breakEvenArmador) || domNum('res-breakeven') || domNum('res-cost-base-break-even') || 0;
  const sugOwner = num(ler.sugOwner) || num(s.sugOwner) || domNum('res-sug-owner') || freightRate;
  const sugCharterer = num(ler.sugCharterer) || num(s.sugCharterer) || domNum('res-sug-charterer') || freightSell;

  // Días
  const totalDays = num(s.totalDays) || domNum('res-days-total') || 0;
  const daysLaden = domNum('res-days-laden') || (distLaden > 0 && spdLaden > 0 ? distLaden / (spdLaden * 24) : 0);
  const daysBallast = domNum('res-days-ballast') || (distBallast > 0 && spdBallast > 0 ? distBallast / (spdBallast * 24) : 0);
  const daysPort = domNum('res-days-port') || 0;
  const marginDays = num(s.daysMargin) || domNum('res-days-margin') || 0;

  // TCE
  let tceDaily = num(s.tceOwner) || 0;
  if (!tceDaily) {
    const tceLabelText = domVal('res-tce-label');
    const match = tceLabelText.match(/TCE Obtenido:\s*\$?([0-9,]+)/i);
    if (match) tceDaily = num(match[1]);
  }
  const tceTarget = domNum('inverse-tce-target') || 13000;
  const tceSpread = tceDaily > 0 ? (tceDaily - tceTarget) : 0;

  // Precios y Arbitraje
  const effectiveBuyRate = freightRate > 0 ? freightRate : (sugOwner > 0 ? sugOwner : breakEven);
  const effectiveSellRate = freightSell > 0 ? freightSell : (sugCharterer > 0 ? sugCharterer : effectiveBuyRate);
  const effectiveVolume = cargoQty > 0 ? cargoQty : (dwt > 0 ? dwt : 1);
  const brokerCommUsd = (effectiveSellRate * effectiveVolume * (commPct / 100));
  const grossSpreadPerMt = effectiveSellRate - effectiveBuyRate;
  const commPerMt = effectiveSellRate * (commPct / 100);
  const netMarginPerMt = grossSpreadPerMt - commPerMt;
  const netProfitCharterer = num(s.netProfitCharterer) || domNum('res-net-profit') || (netMarginPerMt * effectiveVolume);
  const netProfitOwner = num(s.netProfitOwner) || domNum('res-net-profit-owner') || 0;

  // Alertas
  const hasWeatherRisk = marginDays > 0 || domNum('factor-clima') > 0 || domNum('factor-clima-pod') > 0;
  const demurrageAlertEl = typeof document !== 'undefined' ? document.getElementById('demurrage-exposure-alert') : null;
  const hasDemurrageRisk = Boolean(demurrageAlertEl && !demurrageAlertEl.classList.contains('hidden'));
  const hasBallastRisk = distBallast > 0 && distLaden > 0 && (distBallast > distLaden * 0.4);

  return {
    pol,
    pod,
    distLaden,
    distTotal,
    portBallast,
    distBallast,
    vesselName,
    dwt,
    spdLaden,
    spdBallast,
    consSea,
    consPort,
    isDataBridge,
    pdaPol,
    pdaPod,
    totalPortExpenses,
    priceSea,
    pricePort,
    cargoQty,
    cargoType,
    charterPartyStandard,
    loadRate,
    dischRate,
    laydays,
    cancelling,
    laydaysFree,
    demurrageRate,
    freightRate,
    freightSell,
    commPct,
    breakEven,
    sugOwner,
    sugCharterer,
    totalDays,
    daysLaden,
    daysBallast,
    daysPort,
    marginDays,
    tceDaily,
    tceTarget,
    tceSpread,
    effectiveBuyRate,
    effectiveSellRate,
    brokerCommUsd,
    grossSpreadPerMt,
    commPerMt,
    netMarginPerMt,
    netProfitCharterer,
    netProfitOwner,
    hasWeatherRisk,
    hasDemurrageRisk,
    hasBallastRisk,
    activeReference: s.activeReference || domVal('active-voyage-ref') || 'VY-SPOT'
  };
}

function jumpToEstimator(targetElementId) {
  if (typeof window !== 'undefined') {
    if (typeof window.switchTab === 'function') {
      window.switchTab('estimator');
    }
    if (targetElementId && typeof document !== 'undefined') {
      setTimeout(() => {
        const el = document.getElementById(targetElementId);
        if (el) {
          // Detecta si el elemento destino está dentro de un .collapsible-section plegado y lo abre automáticamente
          const collapsibleSection = el.closest('.collapsible-section, [data-collapsible-section]');
          if (collapsibleSection) {
            const isCollapsed = collapsibleSection.classList.contains('is-collapsed') ||
              collapsibleSection.dataset.defaultOpen === 'false' ||
              Boolean(collapsibleSection.querySelector('.collapsible-section__collapse.is-collapsed'));

            if (isCollapsed) {
              if (collapsibleSection.__collapsibleSection) {
                collapsibleSection.__collapsibleSection.isOpen = true;
                collapsibleSection.__collapsibleSection.update();
              } else {
                const toggleBtn = collapsibleSection.querySelector('.collapsible-section__toggle, .collapsible-section__header, .collapsible-section-header');
                if (toggleBtn) {
                  toggleBtn.click();
                } else {
                  collapsibleSection.classList.remove('is-collapsed');
                  const collapse = collapsibleSection.querySelector('.collapsible-section__collapse');
                  collapse?.classList.remove('is-collapsed');
                  collapse?.setAttribute('aria-hidden', 'false');
                  const toggle = collapsibleSection.querySelector('.collapsible-section__toggle');
                  toggle?.setAttribute('aria-expanded', 'true');
                }
              }
            }
          }

          setTimeout(() => {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.focus?.();
            el.classList.add('ring-2', 'ring-sky-500', 'ring-offset-2');
            setTimeout(() => {
              el.classList.remove('ring-2', 'ring-sky-500', 'ring-offset-2');
            }, 2500);
          }, 80);
        }
      }, 150);
    }
  }
}

function getInitialDecisionRole() {
  if (typeof window !== 'undefined') {
    const roleLock = sessionStorage.getItem('seacharter_account_role') || window.getAccountRoleLock?.() || '';
    if (String(roleLock).toLowerCase().includes('charter')) return 'charterer';
  }
  return 'owner';
}

export default function BrokerDeskWorkspace() {
  const { lang } = useCommercialPortalLang();

  // State: User ID & Bridge connection
  const [brokerUserId, setBrokerUserId] = useState(() => getActiveBrokerUserId());
  const [dataBridgeOrigin] = useState(() => resolveDataBridgeOrigin());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [actionNotice, setActionNotice] = useState(null);

  // State: KPIs & Fixtures
  const [kpis, setKpis] = useState({
    activeCount: 0,
    fixedCount: 0,
    expiringSoonCount: 0,
    pipelineCommUsd: 0,
    fixedCommUsd: 0,
  });
  const [fixtures, setFixtures] = useState([]);
  const [archivedFixtureIds, setArchivedFixtureIds] = useState(() => getBrokerArchivedFixtureIds(getActiveBrokerUserId()));
  const liveKpis = useMemo(() => computeKpisFromFixtures(fixtures, archivedFixtureIds), [fixtures, archivedFixtureIds]);
  const [fixtureStatusFilter, setFixtureStatusFilter] = useState('ALL');
  const [isLoadingFixtures, setIsLoadingFixtures] = useState(false);
  const pdaVesselHydrationCache = useRef(new Map());
  const brokerMandateFileInputRef = useRef(null);
  const [mandateUploadFixture, setMandateUploadFixture] = useState(null);
  const [isUploadingBrokerMandate, setIsUploadingBrokerMandate] = useState(false);

  // Auto-colapso suave del menú lateral al abrir Mesa Bróker en desktop (window.innerWidth >= 1024)
  useEffect(() => {
    if (typeof window === 'undefined' || window.innerWidth < 1024) return;
    try {
      const sidebar = document.getElementById('app-navigation-sidebar');
      if (sidebar && sidebar.classList.contains('is-expanded')) {
        const toggleBtn = document.getElementById('btn-toggle-sidebar') ||
          document.querySelector('.sidebar-collapse-edge-btn') ||
          document.querySelector('.sidebar-toggle-btn');
        if (toggleBtn) {
          toggleBtn.click();
        } else {
          sidebar.classList.remove('is-expanded');
          sidebar.classList.add('is-compact');
        }
      }
    } catch (err) {
      console.warn('[BrokerDesk] Sidebar auto-collapse ignored:', err);
    }
  }, []);

  // State: Panel Checklist & Decisión
  const [isChecklistDecisionOpen, setIsChecklistDecisionOpen] = useState(false);
  const [decisionRole, setDecisionRole] = useState(() => getInitialDecisionRole());
  const [copySuccess, setCopySuccess] = useState(false);
  const [estimationSnapshot, setEstimationSnapshot] = useState(() => readLiveEstimationState());

  const refreshEstimationSnapshot = useCallback(() => {
    setEstimationSnapshot(readLiveEstimationState());
  }, []);

  useEffect(() => {
    refreshEstimationSnapshot();

    let unsubscribeStore = null;
    if (typeof window !== 'undefined' && window.SeaCharterStore?.subscribe) {
      unsubscribeStore = window.SeaCharterStore.subscribe(() => {
        refreshEstimationSnapshot();
      });
    }

    const handleStateChange = () => refreshEstimationSnapshot();
    window.addEventListener('storage', handleStateChange);
    window.addEventListener('calculator:state-updated', handleStateChange);
    window.addEventListener('voyage-params:updated', handleStateChange);

    const interval = setInterval(() => {
      refreshEstimationSnapshot();
    }, 1500);

    return () => {
      if (unsubscribeStore) unsubscribeStore();
      window.removeEventListener('storage', handleStateChange);
      window.removeEventListener('calculator:state-updated', handleStateChange);
      window.removeEventListener('voyage-params:updated', handleStateChange);
      clearInterval(interval);
    };
  }, [refreshEstimationSnapshot]);

  const checklistItems = useMemo(() => {
    const s = estimationSnapshot;
    return [
      {
        id: 'route',
        title: 'Ruta Base (POL & POD)',
        icon: 'fa-location-dot',
        isOk: Boolean(s.pol && s.pod),
        detail: s.pol && s.pod ? `${s.pol} ➔ ${s.pod}` : 'POL o POD sin seleccionar',
        jumpId: s.pol ? 'port-pod' : 'port-pol'
      },
      {
        id: 'distance',
        title: 'Distancia Náutica & Lastre',
        icon: 'fa-route',
        isOk: Boolean(s.distLaden > 0 || s.distTotal > 0),
        detail: (s.distLaden > 0 || s.distTotal > 0)
          ? `${Math.round(s.distLaden || s.distTotal).toLocaleString()} NM carga${s.distBallast > 0 ? ` · Lastre: ${Math.round(s.distBallast).toLocaleString()} NM` : ' · Sin lastre'}`
          : 'Distancia náutica no calculada (0 NM)',
        jumpId: (s.distLaden > 0 || s.distTotal > 0) ? 'dist-ballast' : 'dist-laden'
      },
      {
        id: 'vessel',
        title: 'Buque Asignado & DWT',
        icon: 'fa-ship',
        isOk: Boolean(s.vesselName || s.dwt > 0),
        detail: s.vesselName
          ? `${s.vesselName} (${s.dwt > 0 ? s.dwt.toLocaleString() + ' DWT' : 'DWT pend.'})`
          : (s.dwt > 0 ? `Buque sin nombre (${s.dwt.toLocaleString()} DWT)` : 'Buque no asignado'),
        jumpId: 'vessel-dwt'
      },
      {
        id: 'speed_cons',
        title: 'Velocidad y Consumos',
        icon: 'fa-gauge-high',
        isOk: Boolean((s.spdLaden > 0 || s.spdBallast > 0) && s.consSea > 0),
        detail: (s.spdLaden > 0 && s.consSea > 0)
          ? `${s.spdLaden} kn · ${s.consSea} MT/d mar (${s.isDataBridge ? 'DataBridge Live' : 'Estimación estándar'})`
          : 'Velocidad o consumo en mar no definidos',
        jumpId: 'spd-laden'
      },
      {
        id: 'port_pdas',
        title: 'Costes Portuarios (PDAs)',
        icon: 'fa-anchor',
        isOk: Boolean(s.pdaPol > 0 && s.pdaPod > 0),
        detail: (s.pdaPol > 0 && s.pdaPod > 0)
          ? `POL: $${Math.round(s.pdaPol).toLocaleString()} · POD: $${Math.round(s.pdaPod).toLocaleString()} ($${Math.round(s.totalPortExpenses).toLocaleString()} total)`
          : (s.pdaPol > 0 ? `POL: $${Math.round(s.pdaPol).toLocaleString()} · POD pendiente` : (s.pdaPod > 0 ? `POL pendiente · POD: $${Math.round(s.pdaPod).toLocaleString()}` : 'PDAs sin calcular ($0)')),
        jumpId: s.pdaPol <= 0 ? 'pda-pol' : 'pda-pod'
      },
      {
        id: 'bunkers',
        title: 'Precio de Búnkeres',
        icon: 'fa-gas-pump',
        isOk: Boolean(s.priceSea > 0 || s.pricePort > 0),
        detail: (s.priceSea > 0 || s.pricePort > 0)
          ? `VLSFO/IFO: $${Math.round(s.priceSea)}/MT · MGO: $${Math.round(s.pricePort)}/MT`
          : 'Precios de combustible no cotizados ($0)',
        jumpId: 'price-sea'
      },
      {
        id: 'laycan_rates',
        title: 'Laycan & Ritmos de Estiba',
        icon: 'fa-calendar-check',
        isOk: Boolean((s.loadRate > 0 || s.dischRate > 0) && (s.laydays || s.cancelling || s.laydaysFree > 0)),
        detail: (() => {
          const hasRates = s.loadRate > 0 || s.dischRate > 0;
          const hasLaydays = Boolean(s.laydays || s.cancelling || s.laydaysFree > 0);
          if (hasRates && !hasLaydays) {
            return `Carga: ${s.loadRate.toLocaleString()} MT/d · Desc.: ${s.dischRate.toLocaleString()} MT/d · Falta fecha Laycan`;
          }
          if (hasRates) {
            return `Carga: ${s.loadRate.toLocaleString()} MT/d · Desc.: ${s.dischRate.toLocaleString()} MT/d${s.laydays ? ` · Laycan: ${s.laydays}` : ''}`;
          }
          return 'Ritmos de carga/descarga o fechas laycan pendientes';
        })(),
        jumpId: (() => {
          const hasRates = s.loadRate > 0 || s.dischRate > 0;
          const hasLaydays = Boolean(s.laydays || s.cancelling || s.laydaysFree > 0);
          if (hasRates && !hasLaydays) {
            const isAsba = String(s.charterPartyStandard || '').toUpperCase() === 'ASBATANKVOY' ||
              String(s.cargoType || '').toLowerCase().includes('líquido') ||
              String(s.cargoType || '').toLowerCase().includes('liquid') ||
              String(s.cargoType || '').toLowerCase().includes('crude');
            return isAsba ? 'asb-laycan-date' : 'gc-laycan-date';
          }
          return 'rate-load';
        })()
      },
      {
        id: 'freight_demurrage',
        title: 'Condiciones de Flete & Demurrage',
        icon: 'fa-coins',
        isOk: Boolean(s.demurrageRate > 0 && (s.freightRate > 0 || s.freightSell > 0 || s.sugOwner > 0)),
        detail: (s.freightRate > 0 || s.freightSell > 0 || s.sugOwner > 0)
          ? `Flete: $${(s.freightRate || s.sugOwner).toFixed(2)}/MT · Demurrage: $${Math.round(s.demurrageRate).toLocaleString()}/día`
          : 'Flete comercial o demurrage no informados',
        jumpId: 'freight-rate'
      }
    ];
  }, [estimationSnapshot]);

  const checklistPassedCount = useMemo(() => checklistItems.filter(i => i.isOk).length, [checklistItems]);
  const checklistTotalCount = checklistItems.length;

  const handleCopySummary = useCallback(async () => {
    const isOwner = decisionRole === 'owner';
    const lines = [];
    const dateStr = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const refStr = estimationSnapshot.activeReference || 'VY-SPOT';

    if (isOwner) {
      lines.push(`========================================================`);
      lines.push(`SEACHARTER PRO — RESUMEN EJECUTIVO (VISTA ARMADOR)`);
      lines.push(`========================================================`);
      lines.push(`Fecha: ${dateStr} | Ref: ${refStr}`);
      lines.push(`Ruta: ${estimationSnapshot.pol || 'POL'} ➔ ${estimationSnapshot.pod || 'POD'}`);
      lines.push(`Buque: ${estimationSnapshot.vesselName || 'Buque'} (${estimationSnapshot.dwt ? estimationSnapshot.dwt.toLocaleString() + ' DWT' : 'DWT N/D'})`);
      lines.push(``);
      lines.push(`MÉTRICAS CLAVE ARMADOR:`);
      lines.push(`• Break-Even del Viaje: $${estimationSnapshot.breakEven.toFixed(2)} /MT`);
      lines.push(`• Flete Propuesto/Compra: $${estimationSnapshot.effectiveBuyRate.toFixed(2)} /MT`);
      lines.push(`• Spread vs Break-Even: ${estimationSnapshot.effectiveBuyRate >= estimationSnapshot.breakEven ? '+' : ''}$${(estimationSnapshot.effectiveBuyRate - estimationSnapshot.breakEven).toFixed(2)} /MT`);
      lines.push(`• TCE Diario Estimado: $${Math.round(estimationSnapshot.tceDaily).toLocaleString()} USD/día`);
      lines.push(`  (Objetivo: $${Math.round(estimationSnapshot.tceTarget).toLocaleString()} USD/día | Diferencial: ${estimationSnapshot.tceSpread >= 0 ? '+' : ''}$${Math.round(estimationSnapshot.tceSpread).toLocaleString()} USD/día)`);
      lines.push(`• Duración Total: ${estimationSnapshot.totalDays.toFixed(2)} días (Mar: ${estimationSnapshot.daysLaden.toFixed(1)}d, Puerto: ${estimationSnapshot.daysPort.toFixed(1)}d, Lastre: ${estimationSnapshot.daysBallast.toFixed(1)}d)`);
      lines.push(``);
      lines.push(`EVALUACIÓN DE RIESGOS:`);
      lines.push(`• Clima / Meteoceánico: ${estimationSnapshot.hasWeatherRisk ? `Margen de ${estimationSnapshot.marginDays.toFixed(1)} días aplicado` : 'Condiciones normales / sin recargo'}`);
      lines.push(`• Demoras & Congestión: ${estimationSnapshot.hasDemurrageRisk ? 'Exposición potencial a demoras en puerto' : 'Dentro de tiempos operativos estándar'}`);
      lines.push(`• Tramo de Lastre: ${estimationSnapshot.distBallast > 0 ? `${Math.round(estimationSnapshot.distBallast).toLocaleString()} NM (${estimationSnapshot.daysBallast.toFixed(1)} d)` : 'Ruta directa (0 NM lastre)'}`);
      lines.push(`========================================================`);
    } else {
      lines.push(`========================================================`);
      lines.push(`SEACHARTER PRO — RESUMEN EJECUTIVO (VISTA FLETADOR)`);
      lines.push(`========================================================`);
      lines.push(`Fecha: ${dateStr} | Ref: ${refStr}`);
      lines.push(`Ruta: ${estimationSnapshot.pol || 'POL'} ➔ ${estimationSnapshot.pod || 'POD'}`);
      lines.push(`Carga: ${estimationSnapshot.cargoQty ? estimationSnapshot.cargoQty.toLocaleString() + ' MT' : 'Volumen Spot'} (${estimationSnapshot.cargoType || 'Granel'})`);
      lines.push(``);
      lines.push(`MÉTRICAS CLAVE FLETADOR:`);
      lines.push(`• Flete Compra (Armador): $${estimationSnapshot.effectiveBuyRate.toFixed(2)} /MT`);
      lines.push(`• Flete Venta (Cliente): $${estimationSnapshot.effectiveSellRate.toFixed(2)} /MT`);
      lines.push(`• Spread Bruto: +$${estimationSnapshot.grossSpreadPerMt.toFixed(2)} /MT`);
      lines.push(`• Comisión Broker: ${estimationSnapshot.commPct}% ($${Math.round(estimationSnapshot.brokerCommUsd).toLocaleString()} USD)`);
      lines.push(`• Arbitraje / Margen Neto: $${estimationSnapshot.netMarginPerMt.toFixed(2)} /MT ($${Math.round(estimationSnapshot.netProfitCharterer).toLocaleString()} USD Total)`);
      lines.push(``);
      lines.push(`PUNTOS CRÍTICOS DE NEGOCIACIÓN:`);
      lines.push(`• Laytime & Días Puerto: ${estimationSnapshot.daysPort.toFixed(2)} días (Carga: ${estimationSnapshot.loadRate ? estimationSnapshot.loadRate.toLocaleString() + ' MT/d' : 'N/D'} | Desc.: ${estimationSnapshot.dischRate ? estimationSnapshot.dischRate.toLocaleString() + ' MT/d' : 'N/D'})`);
      lines.push(`• Demurrage Acordado: $${Math.round(estimationSnapshot.demurrageRate).toLocaleString()} USD/día`);
      lines.push(`• Margen de Seguridad: ${estimationSnapshot.marginDays > 0 ? `${estimationSnapshot.marginDays.toFixed(1)} días de colchón meteorológico` : 'Sin colchón adicional'}`);
      lines.push(`• Ventana Laycan: ${estimationSnapshot.laydays || 'Fecha abierta'} al ${estimationSnapshot.cancelling || 'Fecha límite'}`);
      lines.push(`========================================================`);
    }

    const textToCopy = lines.join('\n');
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = textToCopy;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2500);
    } catch (err) {
      console.error('[BrokerDesk] Error al copiar resumen:', err);
    }
  }, [decisionRole, estimationSnapshot]);

  // State: Columna 1 Pestañas ('market' | 'contacts')
  const [col1ActiveTab, setCol1ActiveTab] = useState('market');

  // State: Navegación Principal Mesa Bróker (2 Pestañas de Trabajo)
  const [workspaceTab, setWorkspaceTab] = useState('market_matching'); // 'market_matching' | 'pipeline'
  const [highlightedFixtureId, setHighlightedFixtureId] = useState(null);
  const [isMarketFiltersDropdownOpen, setIsMarketFiltersDropdownOpen] = useState(false);
  const [drawerFixtureId, setDrawerFixtureId] = useState(null);
  const [drawerNotes, setDrawerNotes] = useState('');
  const [isSavingDrawerNotes, setIsSavingDrawerNotes] = useState(false);

  // Salto directo a la oferta en Pipeline Fixtures con foco visual temporal y apertura del Drawer
  const handleJumpToOffers = useCallback((targetOffers) => {
    if (!targetOffers || targetOffers.length === 0) return;
    const targetFixture = targetOffers[0];
    if (!targetFixture) return;

    setHighlightedFixtureId(targetFixture.id);
    setDrawerFixtureId(targetFixture.id);
    setDrawerNotes(targetFixture.notes || '');
    setFixtureStatusFilter('ALL');
    setWorkspaceTab('pipeline');

    setTimeout(() => {
      const rowEl = document.querySelector(`[data-fixture-id="${targetFixture.id}"]`);
      if (rowEl) {
        rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 120);

    setTimeout(() => {
      setHighlightedFixtureId((curr) => (curr === targetFixture.id ? null : curr));
    }, 3200);
  }, []);

  // Fixture activo en el Drawer derecho
  const drawerFixture = useMemo(() => {
    if (!drawerFixtureId) return null;
    return fixtures.find((f) => String(f.id) === String(drawerFixtureId)) || null;
  }, [drawerFixtureId, fixtures]);

  // Sincronizar notas cuando cambia el fixture en el Drawer
  useEffect(() => {
    if (drawerFixture) {
      setDrawerNotes(drawerFixture.notes || '');

      // Solo actualiza el badge EXPEDIENTE del header cuando el usuario abra explícitamente una operación concreta con referencia en BD
      const rawRef =
        drawerFixture.charter_party_number ||
        drawerFixture.fixture_ref ||
        drawerFixture.fixture_reference ||
        drawerFixture.ref_code ||
        drawerFixture.reference ||
        drawerFixture.cp_reference ||
        drawerFixture.contract_ref ||
        drawerFixture.project_ref ||
        null;
      if (rawRef) {
        const opRef = String(rawRef).trim().toUpperCase();
        if (opRef && opRef !== '—' && opRef !== '-' && typeof window !== 'undefined') {
          const cur = (typeof window.ContractRefManager?.getCurrentReference === 'function' ? window.ContractRefManager.getCurrentReference() : '') || window.currentFixtureRef || window.activeProjectRef || '';
          if (cur !== opRef) {
            window.currentFixtureRef = opRef;
            window.ContractRefManager?.setActiveContractRef?.(opRef);
            if (typeof window.setActiveProjectRef === 'function') {
              window.setActiveProjectRef(opRef);
            }
          }
        }
      }
    }
  }, [drawerFixture?.id]);

  // Bóveda de PDAs en el Drawer
  const [drawerPdasList, setDrawerPdasList] = useState([]);
  const [drawerPdaOverrides, setDrawerPdaOverrides] = useState({});
  const [activePdaLeg, setActivePdaLeg] = useState('ORIGIN'); // 'ORIGIN' | 'DESTINATION'
  const [isAddingPda, setIsAddingPda] = useState(false);
  const [pdaFormAgentName, setPdaFormAgentName] = useState('');
  const [pdaFormAgentEmail, setPdaFormAgentEmail] = useState('');
  const [pdaFormAmount, setPdaFormAmount] = useState('');
  const [pdaFormCurrency, setPdaFormCurrency] = useState('USD');
  const [pdaFormSource, setPdaFormSource] = useState('EMAIL');
  const [pdaFormNotes, setPdaFormNotes] = useState('');
  const [pdaFormFile, setPdaFormFile] = useState(null);
  const [pdaFileError, setPdaFileError] = useState('');

  // Estado para Envío de Oferta Ciega al Cliente por Email Automático (Resend)
  const [clientOfferRate, setClientOfferRate] = useState('');
  const [clientOfferEmail, setClientOfferEmail] = useState('');
  const [clientOfferNotes, setClientOfferNotes] = useState('');
  const [isSendingClientOffer, setIsSendingClientOffer] = useState(false);
  const [clientOfferResult, setClientOfferResult] = useState(null);
  const [isClientOfferFormOpen, setIsClientOfferFormOpen] = useState(false);
  const [copiedDealUrl, setCopiedDealUrl] = useState(false);

  // Carga y sincronización de PDAs para el fixture activo en el Drawer
  useEffect(() => {
    if (drawerFixture?.id) {
      const data = getPdasForFixture(drawerFixture.id, brokerUserId);
      setDrawerPdasList(data.pdas || []);
      setDrawerPdaOverrides(data.overrides || {});
      setIsAddingPda(false);
      setPdaFileError('');
      setPdaFormAgentName('');
      setPdaFormAgentEmail('');
      setPdaFormAmount('');
      setPdaFormNotes('');
      setPdaFormFile(null);
    } else {
      setDrawerPdasList([]);
      setDrawerPdaOverrides({});
    }
  }, [drawerFixture?.id, brokerUserId]);

  // Mejora no destructiva de window.openPdaManualEditModal para trazabilidad y separación POL/POD
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const originalOpenPda = window.openPdaManualEditModal;

    window.openPdaManualEditModal = function enhancedOpenPdaManualEditModal() {
      const s = window.State || {};
      const currentPol = parseFloat(document.getElementById('pda-pol')?.value) || s.pdaPol || 0;
      const currentPod = parseFloat(document.getElementById('pda-pod')?.value) || s.pdaPod || 0;
      const currentTotal = currentPol + currentPod;

      if (s.previousAlgoPdaPol == null) s.previousAlgoPdaPol = currentPol;
      if (s.previousAlgoPdaPod == null) s.previousAlgoPdaPod = currentPod;
      if (s.previousAlgoPdaTotal == null) s.previousAlgoPdaTotal = currentTotal;

      const portPolName = document.getElementById('port-pol')?.value || 'POL (Carga)';
      const portPodName = document.getElementById('port-pod')?.value || 'POD (Descarga)';

      const promptMessage =
        `Estimación Algorítmica de Gastos Portuarios (PDA) basada en GT y LOA.\n\n` +
        `POL (${portPolName}): $${Math.round(currentPol).toLocaleString('en-US')}\n` +
        `POD (${portPodName}): $${Math.round(currentPod).toLocaleString('en-US')}\n` +
        `Total PDAs Actual: $${Math.round(currentTotal).toLocaleString('en-US')}\n\n` +
        `Opciones:\n` +
        `• Introduce el nuevo montante total de PDAs ($) para prorratear.\n` +
        `• O introduce "POL, POD" (ej: "12000, 15000") para separar el override por tramo.\n` +
        `• O escribe "auto" para Revertir a estimación algorítmica ($${Math.round(s.previousAlgoPdaTotal || currentTotal).toLocaleString('en-US')}).`;

      const promptVal = prompt(promptMessage, Math.round(currentTotal));
      if (promptVal === null) return;
      const trimmed = promptVal.trim().toLowerCase();

      if (trimmed === 'auto' || trimmed === 'revert' || trimmed === 'revertir') {
        const polAlgo = s.previousAlgoPdaPol || currentPol;
        const podAlgo = s.previousAlgoPdaPod || currentPod;
        const pdaPolEl = document.getElementById('pda-pol');
        const pdaPodEl = document.getElementById('pda-pod');
        if (pdaPolEl) {
          pdaPolEl.value = polAlgo;
          pdaPolEl.dataset.manualOverride = 'false';
          delete pdaPolEl.dataset.pdaManualOverride;
        }
        if (pdaPodEl) {
          pdaPodEl.value = podAlgo;
          pdaPodEl.dataset.manualOverride = 'false';
          delete pdaPodEl.dataset.pdaManualOverride;
        }
        s.pdaPolManualOverride = false;
        s.pdaPodManualOverride = false;
        delete s.pdaPolOverrideValue;
        delete s.pdaPodOverrideValue;
        s.pdaPol = polAlgo;
        s.pdaPod = podAlgo;
        s.costPda = polAlgo + podAlgo;
        updateCalculatorPdaBadgeInDom('✨ Auto', 'AUTO');
        if (typeof window.getPortPdaBreakdown === 'function') {
          window.getPortPdaBreakdown('pol', polAlgo);
          window.getPortPdaBreakdown('pod', podAlgo);
        }
        if (typeof window.runEngine === 'function') window.runEngine();

        // Reconciliación exacta tras runEngine
        s.costPda = Number(s.pdaPol || 0) + Number(s.pdaPod || 0);
        const resCostPda = document.getElementById('res-cost-pda');
        if (resCostPda) {
          resCostPda.innerText = `$${Math.round(s.costPda).toLocaleString('en-US')}`;
        }

        if (typeof window.showToast === 'function') {
          window.showToast(`✨ Revertido a estimación algorítmica ($${Math.round(s.costPda).toLocaleString('en-US')})`);
        }
        try {
          window.dispatchEvent(new CustomEvent('calculator:state-updated'));
        } catch (_) {}
        return;
      }

      if (trimmed !== '') {
        let newPol = currentPol;
        let newPod = currentPod;

        if (trimmed.includes(',')) {
          const parts = trimmed.split(',').map((p) => parsePdaAmount(p));
          if (!isNaN(parts[0]) && parts[0] >= 0) newPol = Math.round(parts[0]);
          if (!isNaN(parts[1]) && parts[1] >= 0) newPod = Math.round(parts[1]);
        } else {
          const newTotal = parsePdaAmount(trimmed);
          if (!isNaN(newTotal) && newTotal >= 0) {
            const polRatio = currentTotal > 0 ? (currentPol / currentTotal) : 0.45;
            newPol = Math.round(newTotal * polRatio);
            newPod = Math.round(newTotal - newPol);
          } else {
            return;
          }
        }

        const pdaPolEl = document.getElementById('pda-pol');
        const pdaPodEl = document.getElementById('pda-pod');
        if (pdaPolEl) {
          pdaPolEl.value = newPol;
          pdaPolEl.dataset.manualOverride = 'true';
          pdaPolEl.dataset.pdaManualOverride = 'true';
        }
        if (pdaPodEl) {
          pdaPodEl.value = newPod;
          pdaPodEl.dataset.manualOverride = 'true';
          pdaPodEl.dataset.pdaManualOverride = 'true';
        }
        s.pdaPolManualOverride = true;
        s.pdaPolOverrideValue = newPol;
        s.pdaPodManualOverride = true;
        s.pdaPodOverrideValue = newPod;
        s.pdaPol = newPol;
        s.pdaPod = newPod;
        s.costPda = newPol + newPod;

        updateCalculatorPdaBadgeInDom('Manual', 'MANUAL');

        if (typeof window.getPortPdaBreakdown === 'function') {
          window.getPortPdaBreakdown('pol', newPol);
          window.getPortPdaBreakdown('pod', newPod);
        }
        if (typeof window.runEngine === 'function') window.runEngine();

        // Reconciliación exacta tras runEngine para cuadre al dólar
        if (s.pdaPolManualOverride && s.pdaPolOverrideValue != null) {
          s.pdaPol = s.pdaPolOverrideValue;
          if (pdaPolEl) pdaPolEl.value = s.pdaPolOverrideValue;
        }
        if (s.pdaPodManualOverride && s.pdaPodOverrideValue != null) {
          s.pdaPod = s.pdaPodOverrideValue;
          if (pdaPodEl) pdaPodEl.value = s.pdaPodOverrideValue;
        }
        s.costPda = Number(s.pdaPol || 0) + Number(s.pdaPod || 0);
        const resCostPda = document.getElementById('res-cost-pda');
        if (resCostPda) {
          resCostPda.innerText = `$${Math.round(s.costPda).toLocaleString('en-US')}`;
        }

        if (typeof window.showToast === 'function') {
          window.showToast(`✨ Costes de puerto actualizados manualmente a $${Math.round(s.costPda).toLocaleString('en-US')}`);
        }
        try {
          window.dispatchEvent(new CustomEvent('calculator:state-updated'));
        } catch (_) {}
      }
    };

    return () => {
      window.openPdaManualEditModal = originalOpenPda;
    };
  }, []);

  // Hook global de runEngine y neutralización de duplicado de remolcadores sobre PDAs
  useEffect(() => {
    if (typeof window === 'undefined') return;

    window.SeaCharterVoyageCostEngine = window.SeaCharterVoyageCostEngine || {};
    if (!window.SeaCharterVoyageCostEngine.inferTugCostByDwt) {
      window.SeaCharterVoyageCostEngine.inferTugCostByDwt = (dwt, manualRate) => {
        const rate = Number(manualRate) || 0;
        return {
          tugs_por_maniobra: rate > 0 ? 1 : 0,
          tarifa_base_ud: rate,
          tarifa_efectiva_ud: rate,
          total_usos_remolcador: rate > 0 ? 4 : 0,
          coste_total_tugs: rate * 4,
          inferred: false,
        };
      };
    }

    const originalRunEngine = window.runEngine;
    if (typeof originalRunEngine === 'function' && !originalRunEngine._pdaHooked) {
      const hookedRunEngine = function (...args) {
        const s = window.State || {};
        const polInput = typeof document !== 'undefined' ? document.getElementById('pda-pol') : null;
        const podInput = typeof document !== 'undefined' ? document.getElementById('pda-pod') : null;

        if (s.pdaPolManualOverride && s.pdaPolOverrideValue != null && polInput) {
          polInput.value = s.pdaPolOverrideValue;
        }
        if (s.pdaPodManualOverride && s.pdaPodOverrideValue != null && podInput) {
          podInput.value = s.pdaPodOverrideValue;
        }

        const res = originalRunEngine.apply(this, args);

        if (s.pdaPolManualOverride && s.pdaPolOverrideValue != null) {
          s.pdaPol = s.pdaPolOverrideValue;
          if (polInput) polInput.value = s.pdaPolOverrideValue;
        }
        if (s.pdaPodManualOverride && s.pdaPodOverrideValue != null) {
          s.pdaPod = s.pdaPodOverrideValue;
          if (podInput) podInput.value = s.pdaPodOverrideValue;
        }

        const polVal = polInput ? (parseFloat(polInput.value) || 0) : Number(s.pdaPol || 0);
        const podVal = podInput ? (parseFloat(podInput.value) || 0) : Number(s.pdaPod || 0);
        const exactTotal = polVal + podVal;
        s.pdaPol = polVal;
        s.pdaPod = podVal;
        s.costPda = exactTotal;

        const resCostPda = typeof document !== 'undefined' ? document.getElementById('res-cost-pda') : null;
        if (resCostPda) {
          resCostPda.innerText = `$${Math.round(exactTotal).toLocaleString('en-US')}`;
        }

        return res;
      };
      hookedRunEngine._pdaHooked = true;
      window.runEngine = hookedRunEngine;
    }
  }, []);

  // Sincronizar workflow del circuito cerrado para el fixture activo en el Drawer
  const fetchWorkflowForDrawerFixture = useCallback(async (fixture) => {
    if (!fixture?.id) return;
    try {
      const res = await fetchRecapWorkflows({
        fixture_id: fixture.id,
        inquiry_id: fixture.charterer_cargo_id || undefined,
        role: 'BROKER',
      });
      if (res?.workflows && res.workflows.length > 0) {
        setPipelineWorkflowsMap((prev) => ({
          ...prev,
          [fixture.id]: res.workflows[0],
        }));
      }
    } catch (err) {
      console.warn('[BrokerDesk] fetchRecapWorkflows warning:', err);
    }
  }, []);

  useEffect(() => {
    if (drawerFixture?.id) {
      fetchWorkflowForDrawerFixture(drawerFixture);
    }
  }, [drawerFixture?.id, drawerFixture?.charterer_cargo_id, fetchWorkflowForDrawerFixture]);

  // Sincronización en tiempo real del workflow ante eventos de cambio o foco
  useEffect(() => {
    const handleWorkflowUpdated = (e) => {
      const updatedWf = e.detail;
      if (!updatedWf) return;
      setPipelineWorkflowsMap((prev) => {
        const nextMap = { ...prev };
        if (updatedWf.fixture_id) nextMap[updatedWf.fixture_id] = updatedWf;
        if (updatedWf.inquiry_id) nextMap[updatedWf.inquiry_id] = updatedWf;
        if (updatedWf.id) nextMap[updatedWf.id] = updatedWf;
        return nextMap;
      });
      if (drawerFixture) {
        fetchWorkflowForDrawerFixture(drawerFixture);
      }
    };
    window.addEventListener('seacharter:recap-workflow-updated', handleWorkflowUpdated);
    const handleFocus = () => {
      if (drawerFixture) {
        fetchWorkflowForDrawerFixture(drawerFixture);
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('seacharter:recap-workflow-updated', handleWorkflowUpdated);
      window.removeEventListener('focus', handleFocus);
    };
  }, [drawerFixture, fetchWorkflowForDrawerFixture]);

  // Guardar notas privadas desde el Drawer
  const handleSaveDrawerNotes = async (fixtureId) => {
    if (!fixtureId) return;
    setIsSavingDrawerNotes(true);
    try {
      const res = await updateBrokerFixture({
        id: fixtureId,
        broker_user_id: brokerUserId,
        notes: drawerNotes,
      });
      if (res?.success) {
        showNotice('Notas privadas guardadas');
        loadFixturesData();
      } else {
        showNotice(res?.error || 'Error al guardar notas', 'error');
      }
    } catch (err) {
      console.error('[BrokerDesk] Error saving drawer notes:', err);
      showNotice(err.message || 'Error al guardar notas', 'error');
    } finally {
      setIsSavingDrawerNotes(false);
    }
  };

  // State: Open Cargoes & Market Filters
  const [openCargoes, setOpenCargoes] = useState([]);
  const [brokerOrders, setBrokerOrders] = useState(() => getLocalBrokerOrders(getActiveBrokerUserId()));
  const [cargoQuickFilter, setCargoQuickFilter] = useState('ALL'); // 'ALL' | 'DIRECT' | 'PRIVATE' | 'ARCHIVED'
  const [archivedCargoIds, setArchivedCargoIds] = useState(() => getBrokerArchivedCargoIds(getActiveBrokerUserId()));
  const [hideTerminalCargoes, setHideTerminalCargoes] = useState(true);
  const [selectedCargo, setSelectedCargo] = useState(null);
  const selectedCargoRef = useRef(selectedCargo);
  useEffect(() => {
    selectedCargoRef.current = selectedCargo;
  }, [selectedCargo]);
  const [isLoadingCargoes, setIsLoadingCargoes] = useState(false);
  const [corridor, setCorridor] = useState('ALL');
  const [loadCountry, setLoadCountry] = useState('');
  const [dischargeCountry, setDischargeCountry] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // State: Modal Expediente Técnico PRO (Fotos y Estiba H18)
  const [dossierModalOpen, setDossierModalOpen] = useState(false);
  const [dossierCargo, setDossierCargo] = useState(null);

  // State: Modal Oferta Ciega Vinculada al Armador (+ A Pipeline)
  const [linkedBlindModalOpen, setLinkedBlindModalOpen] = useState(false);
  const [linkedBlindFormData, setLinkedBlindFormData] = useState({
    activeCargo: null,
    ownerName: '',
    ownerCompanyId: null,
    vesselName: '',
    vesselImo: '',
    isTbn: true,
    freightRateUsd: '',
    commissionPct: 1.25,
    validityHours: 24,
    notes: '',
  });

  // State: Modal Revisar Oferta / Buque antes de desbloquear
  const [reviewVesselModalOpen, setReviewVesselModalOpen] = useState(false);
  const [reviewVesselFixture, setReviewVesselFixture] = useState(null);
  const [reviewVesselFormData, setReviewVesselFormData] = useState({
    vesselName: '',
    vesselImo: '',
    isTbn: false,
    ownerName: '',
    freightRateUsd: '',
    commissionPct: 1.25,
    offerExpiresAt: '',
    notes: '',
  });

  // State: Modal Identificarme y Desbloquear NDA
  const [unlockNdaModalOpen, setUnlockNdaModalOpen] = useState(false);
  const [unlockNdaFixture, setUnlockNdaFixture] = useState(null);
  const [unlockNdaForm, setUnlockNdaForm] = useState({
    broker_name: '',
    broker_contact_name: '',
    broker_email: '',
    broker_phone: '',
  });
  const [unlockNdaError, setUnlockNdaError] = useState('');

  // State: Modal Fixture Recap (On Subs / Final Clean)
  const [recapModalOpen, setRecapModalOpen] = useState(false);
  const [recapModalFixture, setRecapModalFixture] = useState(null);
  const [recapModalText, setRecapModalText] = useState('');
  const [recapModalMode, setRecapModalMode] = useState('on_subs'); // 'on_subs' | 'final'
  const [recapModalRecipient, setRecapModalRecipient] = useState('charterer'); // 'charterer' | 'owner'
  const [copiedRecapModal, setCopiedRecapModal] = useState(false);

  // State: Circuito Cerrado Fixture Recap & Charter Party
  const [pipelineWorkflowsMap, setPipelineWorkflowsMap] = useState({});
  const [brokerDraftRecapModalOpen, setBrokerDraftRecapModalOpen] = useState(false);
  const [brokerDraftFormData, setBrokerDraftFormData] = useState({
    freightRateUsd: '',
    freightTerms: 'FIOST',
    laytimeTerms: 'SHINC',
    demurrageRateUsd: 4500,
    despatchRateUsd: 2250,
    loadRate: '',
    dischargeRate: '',
    lawArbitration: 'English Law, London Arbitration (LMAA Terms)',
    brokerageCommission: '1.25% on gross freight, deadfreight and demurrage',
    notes: '',
  });
  const [brokerConsolidateModalOpen, setBrokerConsolidateModalOpen] = useState(false);
  const [brokerConsolidateFormData, setBrokerConsolidateFormData] = useState({
    vesselName: '',
    vesselImo: '',
    flag: '',
    dwt: '',
    gears: '',
    vesselClass: '',
    freightRateUsd: '',
    freightBase: 'per metric ton FIOST 1 safe port to 1 safe port',
    laycanStart: '',
    laycanEnd: '',
    brokerageCommission: '1.25% on gross freight, deadfreight and demurrage',
    notes: '',
  });
  const [brokerCpViewModalOpen, setBrokerCpViewModalOpen] = useState(false);
  const [forceIssueChecked, setForceIssueChecked] = useState(false);
  const [isDispatchingWorkflow, setIsDispatchingWorkflow] = useState(false);

  // State: Enviar Borrador de Recap al Armador vía Resend / Magic Link
  const [ownerRecapEmailOverrides, setOwnerRecapEmailOverrides] = useState({});
  const [ownerRecapNotesMap, setOwnerRecapNotesMap] = useState({});
  const [isSendingOwnerRecapMap, setIsSendingOwnerRecapMap] = useState({});
  const [ownerRecapResultMap, setOwnerRecapResultMap] = useState({});
  const [copiedOwnerRecapMap, setCopiedOwnerRecapMap] = useState({});

  // State: Enviar Fixture Recap Definitivo al Cargador vía Resend / Deal Room
  const [finalRecapEmailOverrides, setFinalRecapEmailOverrides] = useState({});
  const [finalRecapNotesMap, setFinalRecapNotesMap] = useState({});
  const [isSendingFinalRecapMap, setIsSendingFinalRecapMap] = useState({});
  const [finalRecapResultMap, setFinalRecapResultMap] = useState({});
  const [copiedFinalRecapMap, setCopiedFinalRecapMap] = useState({});

  // State: Enviar Solicitud de PDA a Consignatario vía Resend / Magic Link
  const [pdaInvitePortRoleMap, setPdaInvitePortRoleMap] = useState({});
  const [pdaInviteAgencyNameMap, setPdaInviteAgencyNameMap] = useState({});
  const [pdaInviteAgencyEmailMap, setPdaInviteAgencyEmailMap] = useState({});
  const [pdaInviteProtectMap, setPdaInviteProtectMap] = useState({});
  const [isSendingPdaInviteMap, setIsSendingPdaInviteMap] = useState({});
  const [pdaInviteResultMap, setPdaInviteResultMap] = useState({});
  const [copiedPdaInviteMap, setCopiedPdaInviteMap] = useState({});

  // State: Modal Nueva / Editar Orden Privada
  const [brokerOrderModalOpen, setBrokerOrderModalOpen] = useState(false);
  const [isEditingBrokerOrder, setIsEditingBrokerOrder] = useState(false);
  const [brokerOrderFormData, setBrokerOrderFormData] = useState({
    id: null,
    polName: '',
    polCountry: '',
    podName: '',
    podCountry: '',
    corridor: 'MED',
    cargoProduct: '',
    cargoQtyMt: 5000,
    loadRateMtDay: '',
    dischargeRateMtDay: '',
    laytimePol: 'SHINC',
    laytimePod: 'SHINC',
    laydaysStartAt: '',
    cancellingAt: '',
    loadingTerms: 'FIOS BSS 1/1',
    freightTarget: '',
    commissionPct: 1.25,
    chartererName: '',
    notes: '',
    mandateType: 'EXCLUSIVE_MANDATE',
    mandateDocBase64: '',
    mandateDocFilename: '',
    mandateDocSize: null,
  });

  // State: Sugerencias automáticas de puertos POL / POD y corredor manual
  const [polSuggestions, setPolSuggestions] = useState([]);
  const [podSuggestions, setPodSuggestions] = useState([]);
  const [corridorManuallySet, setCorridorManuallySet] = useState(false);
  const polDebounceRef = useRef(null);
  const podDebounceRef = useRef(null);

  // State: Barcos Open / Position Lists
  const [openPositions, setOpenPositions] = useState(() => getLocalBrokerOpenPositions(getActiveBrokerUserId()));
  const [isLoadingOpenPositions, setIsLoadingOpenPositions] = useState(false);
  const [openCorridor, setOpenCorridor] = useState('ALL');
  const [openCountry, setOpenCountry] = useState('');
  const [openMinDwt, setOpenMinDwt] = useState('');
  const [openMaxDwt, setOpenMaxDwt] = useState('');
  const [openDateFrom, setOpenDateFrom] = useState('');
  const [openDateTo, setOpenDateTo] = useState('');
  const [openSearchQuery, setOpenSearchQuery] = useState('');
  const [enrichingAisId, setEnrichingAisId] = useState(null);

  // State: Modales de Barcos Open
  const [openPositionModalOpen, setOpenPositionModalOpen] = useState(false);
  const [openPositionFormData, setOpenPositionFormData] = useState({
    id: null,
    vessel_name: '',
    imo: '',
    dwt: '',
    vessel_type: 'General Cargo',
    open_port: '',
    open_country: '',
    corridor: 'MED',
    open_date_from: '',
    open_date_to: '',
    shipowner_name: '',
    notes: '',
  });

  const [importPositionListModalOpen, setImportPositionListModalOpen] = useState(false);
  const [rawPositionListText, setRawPositionListText] = useState('');
  const [isImportingPositionList, setIsImportingPositionList] = useState(false);

  // Manejo de tecla Escape para cerrar cualquier modal abierto
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setCircularModalOpen(false);
        setPipelineModalOpen(false);
        setEditFixtureModalOpen(false);
        setBrokerOrderModalOpen(false);
        setContactModalOpen(false);
        setOpenPositionModalOpen(false);
        setImportPositionListModalOpen(false);
        setReviewVesselModalOpen(false);
        setRecapModalOpen(false);
        setPolSuggestions([]);
        setPodSuggestions([]);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Handlers para autocompletado y detección de país ISO en POL y POD
  const handlePolChange = (val) => {
    const autoIso = resolvePortCountrySync(val);
    setBrokerOrderFormData((prev) => {
      const next = { ...prev, polName: val };
      if (autoIso) {
        next.polCountry = autoIso;
        if (!corridorManuallySet) {
          const sug = suggestCorridorFromCountry(autoIso);
          if (sug) next.corridor = sug;
        }
      }
      return next;
    });

    if (polDebounceRef.current) clearTimeout(polDebounceRef.current);
    if (val.trim().length >= 2) {
      polDebounceRef.current = setTimeout(async () => {
        const suggestions = await searchPortCatalogWithCountry(val);
        setPolSuggestions(suggestions);
      }, 250);
    } else {
      setPolSuggestions([]);
    }
  };

  const handleSelectPolSuggestion = (s) => {
    setBrokerOrderFormData((prev) => {
      const next = { ...prev, polName: s.name, polCountry: s.countryCode };
      if (!corridorManuallySet && s.countryCode) {
        const sug = suggestCorridorFromCountry(s.countryCode);
        if (sug) next.corridor = sug;
      }
      return next;
    });
    setPolSuggestions([]);
  };

  const handlePolBlur = () => {
    setTimeout(() => {
      setPolSuggestions([]);
      const autoIso = resolvePortCountrySync(brokerOrderFormData.polName);
      if (autoIso && !brokerOrderFormData.polCountry) {
        setBrokerOrderFormData((prev) => {
          const next = { ...prev, polCountry: autoIso };
          if (!corridorManuallySet) {
            const sug = suggestCorridorFromCountry(autoIso);
            if (sug) next.corridor = sug;
          }
          return next;
        });
      }
    }, 250);
  };

  const handlePodChange = (val) => {
    const autoIso = resolvePortCountrySync(val);
    setBrokerOrderFormData((prev) => {
      const next = { ...prev, podName: val };
      if (autoIso) {
        next.podCountry = autoIso;
        if (!corridorManuallySet) {
          const sug = suggestCorridorFromCountry(autoIso);
          if (sug) next.corridor = sug;
        }
      }
      return next;
    });

    if (podDebounceRef.current) clearTimeout(podDebounceRef.current);
    if (val.trim().length >= 2) {
      podDebounceRef.current = setTimeout(async () => {
        const suggestions = await searchPortCatalogWithCountry(val);
        setPodSuggestions(suggestions);
      }, 250);
    } else {
      setPodSuggestions([]);
    }
  };

  const handleSelectPodSuggestion = (s) => {
    setBrokerOrderFormData((prev) => {
      const next = { ...prev, podName: s.name, podCountry: s.countryCode };
      if (!corridorManuallySet && s.countryCode) {
        const sug = suggestCorridorFromCountry(s.countryCode);
        if (sug) next.corridor = sug;
      }
      return next;
    });
    setPodSuggestions([]);
  };

  const handlePodBlur = () => {
    setTimeout(() => {
      setPodSuggestions([]);
      const autoIso = resolvePortCountrySync(brokerOrderFormData.podName);
      if (autoIso && !brokerOrderFormData.podCountry) {
        setBrokerOrderFormData((prev) => {
          const next = { ...prev, podCountry: autoIso };
          if (!corridorManuallySet) {
            const sug = suggestCorridorFromCountry(autoIso);
            if (sug) next.corridor = sug;
          }
          return next;
        });
      }
    }, 250);
  };

  // State: Mi Cartera (Contacts)
  const [contacts, setContacts] = useState([]);
  const [contactsCounts, setContactsCounts] = useState({
    total: 0,
    favorites: 0,
    shipowners: 0,
    charterers: 0,
    portAgents: 0,
    coBrokers: 0,
  });

  // Candado in-flight por contacto (bloqueo de doble clic y peticiones paralelas)
  const inFlightIdsRef = useRef(new Set());
  const [pendingIds, setPendingIds] = useState(() => new Set());

  // Deduplicación de GET /api/broker-contacts y freno de ráfagas
  const inFlightFetchContactsRef = useRef(null);
  const contactsCooldownUntilRef = useRef(0);

  // Set memoizado con los company_id favoritos de contacts para Agentes Origen/Destino y Armadores
  const favoriteCompanyIds = useMemo(() => {
    const ids = new Set();
    if (Array.isArray(contacts)) {
      contacts.forEach((c) => {
        if (c.is_favorite && c.company_id != null) {
          ids.add(Number(c.company_id));
        }
      });
    }
    return ids;
  }, [contacts]);
  const [contactRoleFilter, setContactRoleFilter] = useState('ALL');
  const [contactSearchQuery, setContactSearchQuery] = useState('');
  const [isLoadingContacts, setIsLoadingContacts] = useState(false);
  const [contactPage, setContactPage] = useState(1);
  const CONTACTS_PER_PAGE = 10;

  const getRoleCount = useCallback((roleId) => {
    if (roleId === 'ALL') return contactsCounts.total || contacts.length;
    if (roleId === 'FAVORITES') return contactsCounts.favorites || contacts.filter((c) => c.is_favorite).length;
    if (roleId === 'SHIPOWNER') return contactsCounts.shipowners || contacts.filter((c) => c.contact_role === 'SHIPOWNER' || c.contact_role === 'OWNER').length;
    if (roleId === 'CHARTERER') return contactsCounts.charterers || contacts.filter((c) => c.contact_role === 'CHARTERER').length;
    if (roleId === 'AGENT_ORIGIN') {
      const orig = contacts.filter((c) => ['PORT_AGENT', 'AGENT_ORIGIN', 'LOAD_AGENT'].includes(c.contact_role));
      return orig.length || contactsCounts.portAgents;
    }
    if (roleId === 'AGENT_DESTINATION') {
      const dest = contacts.filter((c) => ['AGENT_DESTINATION', 'DISCHARGE_AGENT'].includes(c.contact_role) || (c.contact_role === 'PORT_AGENT' && /dest|pod|disch/i.test(Array.isArray(c.tags) ? c.tags.join(' ') : String(c.tags || ''))));
      return dest.length || contactsCounts.portAgents;
    }
    if (roleId === 'CO_BROKER') return contactsCounts.coBrokers || contacts.filter((c) => c.contact_role === 'CO_BROKER').length;
    return 0;
  }, [contacts, contactsCounts]);

  const filteredContacts = useMemo(() => {
    let list = Array.isArray(contacts) ? contacts : [];

    if (contactRoleFilter === 'FAVORITES') {
      list = list.filter((c) => Boolean(c.is_favorite));
    } else if (contactRoleFilter === 'SHIPOWNER') {
      list = list.filter((c) => c.contact_role === 'SHIPOWNER' || c.contact_role === 'OWNER');
    } else if (contactRoleFilter === 'CHARTERER') {
      list = list.filter((c) => c.contact_role === 'CHARTERER');
    } else if (contactRoleFilter === 'AGENT_ORIGIN') {
      list = list.filter((c) => ['PORT_AGENT', 'AGENT_ORIGIN', 'LOAD_AGENT'].includes(c.contact_role));
    } else if (contactRoleFilter === 'AGENT_DESTINATION') {
      const destMatches = list.filter((c) => ['AGENT_DESTINATION', 'DISCHARGE_AGENT'].includes(c.contact_role) || (c.contact_role === 'PORT_AGENT' && /dest|pod|disch/i.test(Array.isArray(c.tags) ? c.tags.join(' ') : String(c.tags || ''))));
      list = destMatches.length > 0 ? destMatches : list.filter((c) => ['PORT_AGENT', 'AGENT_ORIGIN', 'AGENT_DESTINATION'].includes(c.contact_role));
    } else if (contactRoleFilter !== 'ALL') {
      list = list.filter((c) => c.contact_role === contactRoleFilter);
    }

    if (contactSearchQuery && contactSearchQuery.trim()) {
      const q = contactSearchQuery.trim().toLowerCase();
      list = list.filter((c) => {
        const name = String(c.custom_name || '').toLowerCase();
        const email = String(c.resolved_email || c.email || '').toLowerCase();
        const country = String(c.country_code || '').toLowerCase();
        const phone = String(c.phone_whatsapp || '').toLowerCase();
        const tags = Array.isArray(c.tags) ? c.tags.join(' ').toLowerCase() : String(c.tags || '').toLowerCase();
        const notes = String(c.private_notes || '').toLowerCase();
        return name.includes(q) || email.includes(q) || country.includes(q) || phone.includes(q) || tags.includes(q) || notes.includes(q);
      });
    }

    return list;
  }, [contacts, contactRoleFilter, contactSearchQuery]);

  const totalContactsCount = filteredContacts.length;
  const totalContactPages = Math.max(1, Math.ceil(totalContactsCount / CONTACTS_PER_PAGE));
  const safeContactPage = Math.min(contactPage, totalContactPages);
  const contactStartIndex = (safeContactPage - 1) * CONTACTS_PER_PAGE;
  const paginatedContacts = filteredContacts.slice(contactStartIndex, contactStartIndex + CONTACTS_PER_PAGE);

  // State: Matching (Columna 2)
  const [matchingResults, setMatchingResults] = useState({
    counts: { shipowners: 0, loadAgents: 0, dischargeAgents: 0 },
    shipowners: [],
    loadAgents: [],
    dischargeAgents: [],
    matchMeta: null,
  });
  const [matchingActiveSubTab, setMatchingActiveSubTab] = useState('shipowners');
  const isLoadAgentSubTab = matchingActiveSubTab === 'loadAgents' || matchingActiveSubTab === 'load_agents';
  const isDischargeAgentSubTab = matchingActiveSubTab === 'dischargeAgents' || matchingActiveSubTab === 'discharge_agents';
  const isAgentSubTab = isLoadAgentSubTab || isDischargeAgentSubTab;
  const [isLoadingMatching, setIsLoadingMatching] = useState(false);
  const [selectedMatchingParties, setSelectedMatchingParties] = useState([]);
  const [selectedVesselByOwner, setSelectedVesselByOwner] = useState({});

  // Subtítulo de criterio de matching (matchMeta o flota objetivo de la carga activa)
  const matchingSubtitle = useMemo(() => {
    const activeOrder = selectedCargo || brokerOrders[0] || null;
    const meta = matchingResults.matchMeta;
    if (!meta && !activeOrder) return null;

    if (typeof meta === 'string' && meta.trim()) return meta.trim();
    if (meta && typeof meta.criterion === 'string' && meta.criterion.trim()) return meta.criterion.trim();
    if (meta && typeof meta.summary === 'string' && meta.summary.trim()) return meta.summary.trim();
    if (meta && typeof meta.subtitle === 'string' && meta.subtitle.trim()) return meta.subtitle.trim();

    const minDwt = meta?.targetDwtMin ?? meta?.target_dwt_min ?? meta?.matching_dwt_min ?? meta?.dwt_min;
    const maxDwt = meta?.targetDwtIdealMax ?? meta?.target_dwt_max ?? meta?.matching_dwt_max ?? meta?.dwt_max;

    const cargoProd = meta?.cargo_product || meta?.cargoProduct || activeOrder?.cargoProduct || activeOrder?.cargoType || '';
    const cargoQty = meta?.cargo_qty_mt || meta?.cargoQtyMt || activeOrder?.cargoQtyMt;

    const formatNum = (n) => Number(n).toLocaleString('de-DE');

    let dwtStr = '';
    if (minDwt && maxDwt) {
      dwtStr = `Objetivo flota: ${formatNum(minDwt)}–${formatNum(maxDwt)} DWT`;
    } else if (cargoQty && Number(cargoQty) > 0) {
      const q = Number(cargoQty);
      const approxMin = Math.round((q * 1.05) / 100) * 100;
      const approxMax = Math.round((q * 1.35) / 100) * 100;
      dwtStr = `Objetivo flota: ${formatNum(approxMin)}–${formatNum(approxMax)} DWT`;
    }

    const parts = [];
    if (dwtStr) parts.push(dwtStr);
    if (cargoProd) {
      const category = meta?.cargo_category ? `${meta.cargo_category} / ` : '';
      parts.push(`${category}${cargoProd}`);
    }

    return parts.length > 0 ? parts.join(' · ') : null;
  }, [matchingResults.matchMeta, selectedCargo, brokerOrders]);

  // State: Modals
  const [pipelineModalOpen, setPipelineModalOpen] = useState(false);
  const [pipelineFormData, setPipelineFormData] = useState({
    counterparty_name: '',
    counterparty_email: '',
    company_id: null,
    load_port: '',
    discharge_port: '',
    vessel_name: '',
    vessel_imo: '',
    cargo_type: '',
    quantity_mt: 5000,
    load_rate_mt_day: '',
    discharge_rate_mt_day: '',
    laytime_pol: 'SHINC',
    laytime_pod: 'SHINC',
    laycan_start: '',
    laycan_end: '',
    freight_rate_usd: '',
    rate_basis: 'PER_MT',
    commission_pct: 1.25,
    status: 'INDICATION',
    is_blind_offer: false,
    offer_expires_at: '',
    notes: '',
  });

  const [editFixtureModalOpen, setEditFixtureModalOpen] = useState(false);
  const [editingFixture, setEditingFixture] = useState(null);

  // State: Modal Solicitud de PDA (Costes Portuarios)
  const [pdaRequestModalOpen, setPdaRequestModalOpen] = useState(false);
  const [pdaRequestData, setPdaRequestData] = useState({
    portName: '',
    operation: 'LOADING',
    cargoType: '',
    quantityMt: 5000,
    rateMtDay: 2500,
    estimatedPortDays: 2.5,
    laycan: '',
    vesselName: 'M/V TBN',
    vesselImo: '',
    vesselGt: '',
    vesselNrt: '',
    vesselDwt: '',
    vesselLoa: '',
    vesselBeam: '',
    vesselDraft: '',
    selectedVesselRef: 'MANUAL',
    agentName: '',
    agentEmail: '',
    bccEmails: [],
    currency: 'USD',
    lang: 'EN',
    isMultiBcc: false,
  });
  const [pdaRequestText, setPdaRequestText] = useState('');
  const [pdaCopyFeedback, setPdaCopyFeedback] = useState('');

  const [circularModalOpen, setCircularModalOpen] = useState(false);
  const [circularData, setCircularData] = useState({
    recipientCompany: '',
    recipientEmail: '',
    bccEmails: [],
    isMultiBcc: false,
    loadPort: '',
    dischargePort: '',
    cargoType: '',
    quantityMt: 5000,
    loadRateMtDay: '',
    dischargeRateMtDay: '',
    laytimePol: 'SHINC',
    laytimePod: 'SHINC',
    laycan: '',
    loadingTerms: 'FIOS BSS 1/1 - REVERSIBLE LAYTIME',
    freightIndication: '',
    freightMode: 'INVITE_BEST',
    commissionPct: 1.25,
    chartererName: '',
    isBlindOffer: false,
    corridor: 'MED',
    reference: '',
    linkedFixtureId: null,
    currentStatus: 'INDICATION',
    vesselName: 'TBN',
  });
  const [circularText, setCircularText] = useState('');
  const [copyFeedback, setCopyFeedback] = useState('');
  const [isSavingPipelineStatus, setIsSavingPipelineStatus] = useState(false);

  // State: Contact Modal (Create / Edit)
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [isEditingContact, setIsEditingContact] = useState(false);
  const [contactFormData, setContactFormData] = useState({
    id: null,
    company_id: null,
    custom_name: '',
    contact_role: 'SHIPOWNER',
    country_code: '',
    email: '',
    phone_whatsapp: '',
    tags: '',
    private_notes: '',
    is_favorite: false,
  });

  // Flash notice helper
  const showNotice = useCallback((text, type = 'success') => {
    setActionNotice({ text, type });
    const cleanText = String(text ?? '');
    notifyApp({
      type,
      message: cleanText,
      title:
        type === 'error'
          ? 'Error en Mesa Bróker'
          : type === 'warning'
          ? 'Aviso Bróker'
          : type === 'info'
          ? 'Información Bróker'
          : 'Operación Bróker'
    });
    setTimeout(() => {
      setActionNotice(null);
    }, 4500);
  }, []);

  // Fetch Fixtures & KPIs
  const loadFixturesData = useCallback(async (userIdOverride) => {
    setIsLoadingFixtures(true);
    try {
      let loadedFixtures = [];
      try {
        const localRes = await fetch(`/api/broker-fixtures?brokerUserId=${encodeURIComponent(userIdOverride || brokerUserId)}`, {
          headers: { Accept: 'application/json', 'x-role': 'BROKER' }
        });
        if (localRes.ok) {
          const localData = await localRes.json();
          if (localData?.success && Array.isArray(localData.fixtures)) {
            loadedFixtures = localData.fixtures;
          }
        }
      } catch (_) {}

      if (loadedFixtures.length === 0) {
        const res = await getBrokerFixtures(userIdOverride || brokerUserId);
        if (res?.success) {
          loadedFixtures = Array.isArray(res.fixtures) ? res.fixtures : [];
        }
      }

      setFixtures(loadedFixtures);
      setKpis(computeKpisFromFixtures(loadedFixtures));
    } catch (err) {
      console.warn('[BrokerDesk] Notice fetching fixtures:', err);
    } finally {
      setIsLoadingFixtures(false);
    }
  }, [brokerUserId]);

  // Fetch Contacts (Mi Cartera) con deduplicación in-flight y freno de ráfagas
  const loadContactsData = useCallback(async (overrideParams = {}) => {
    const isManual = Boolean(overrideParams.isManual);
    const now = Date.now();

    // Si está en cooldown tras error 5xx/red y no es reintento manual explícito del usuario, omitir recarga automática
    if (!isManual && contactsCooldownUntilRef.current > now) {
      return;
    }

    // Si ya existe una promesa de GET /api/broker-contacts en curso, reutilizarla para evitar peticiones paralelas
    if (inFlightFetchContactsRef.current) {
      return inFlightFetchContactsRef.current;
    }

    const fetchPromise = (async () => {
      setIsLoadingContacts(true);
      try {
        const roleParam = overrideParams.role !== undefined ? overrideParams.role : contactRoleFilter;
        const searchParam = overrideParams.search !== undefined ? overrideParams.search : contactSearchQuery;

        let apiRole = roleParam;
        if (roleParam === 'ALL' || roleParam === 'FAVORITES') {
          apiRole = undefined;
        } else if (roleParam === 'AGENT_ORIGIN' || roleParam === 'AGENT_DESTINATION') {
          apiRole = 'PORT_AGENT';
        }

        const params = {
          brokerUserId,
          role: apiRole,
          favoriteOnly: roleParam === 'FAVORITES' ? true : undefined,
          search: searchParam || undefined,
        };

        const res = await getBrokerContacts(params);
        if (res?.success) {
          contactsCooldownUntilRef.current = 0; // Limpiar cooldown al recibir respuesta exitosa
          setContacts(Array.isArray(res.contacts) ? res.contacts : []);
          if (res.counts) {
            setContactsCounts({
              total: res.counts.total ?? 0,
              favorites: res.counts.favorites ?? 0,
              shipowners: res.counts.shipowners ?? 0,
              charterers: res.counts.charterers ?? 0,
              portAgents: res.counts.portAgents ?? 0,
              coBrokers: res.counts.coBrokers ?? 0,
            });
          }
        }
        return res;
      } catch (err) {
        // En caso de fallo de red o 5xx, aplicar cooldown de 20s para frenar ráfagas automáticas en segundo plano
        contactsCooldownUntilRef.current = Date.now() + 20_000;
        console.warn('[BrokerDesk] Notice fetching contacts:', err);
        return null;
      } finally {
        setIsLoadingContacts(false);
        inFlightFetchContactsRef.current = null;
      }
    })();

    inFlightFetchContactsRef.current = fetchPromise;
    return fetchPromise;
  }, [brokerUserId, contactRoleFilter, contactSearchQuery]);

  // Fetch Open Cargoes from platform (/api/v1/owner/inquiries or state)
  const loadOpenCargoes = useCallback(async () => {
    setIsLoadingCargoes(true);
    try {
      const res = await fetch(`/api/v1/owner/inquiries?viewer=broker&channel=broker&_ts=${Date.now()}`, {
        headers: { Accept: 'application/json', 'x-role': 'BROKER' },
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.success && Array.isArray(data.inquiries)) {
          setOpenCargoes(data.inquiries);
        }
      }
    } catch (err) {
      console.warn('[BrokerDesk] Inquiries API notice:', err);
    } finally {
      setIsLoadingCargoes(false);
    }
  }, []);

  // Fetch Broker Matching
  const triggerBrokerMatch = useCallback(async (overrideFilters = {}) => {
    setIsLoadingMatching(true);
    try {
      const activeOrder = selectedCargo || brokerOrders[0] || null;

      const effectivePolName = overrideFilters.polName !== undefined
        ? overrideFilters.polName
        : (activeOrder?.polName || activeOrder?.load_port || activeOrder?.loadPort || '');

      const effectivePodName = overrideFilters.podName !== undefined
        ? overrideFilters.podName
        : (activeOrder?.podName || activeOrder?.discharge_port || activeOrder?.dischargePort || '');

      const rawLoadCountry = overrideFilters.loadCountry !== undefined
        ? overrideFilters.loadCountry
        : (overrideFilters.polCountry || loadCountry || activeOrder?.polCountry || activeOrder?.loadCountry || '');

      const rawDischargeCountry = overrideFilters.dischargeCountry !== undefined
        ? overrideFilters.dischargeCountry
        : (overrideFilters.podCountry || dischargeCountry || activeOrder?.podCountry || activeOrder?.dischargeCountry || '');

      const effectiveLoadCountry = resolvePortCountryIso(rawLoadCountry || effectivePolName);
      const effectiveDischargeCountry = resolvePortCountryIso(rawDischargeCountry || effectivePodName);

      const effectiveCorridor = overrideFilters.corridor !== undefined
        ? overrideFilters.corridor
        : (corridor !== 'ALL' ? corridor : (activeOrder?.corridor || 'ALL'));

      const effectiveCargoProduct = overrideFilters.cargoProduct !== undefined
        ? overrideFilters.cargoProduct
        : (activeOrder?.cargoProduct || activeOrder?.cargoType || activeOrder?.cargo_type || '');

      const effectiveCargoQtyMt = overrideFilters.cargoQtyMt !== undefined
        ? overrideFilters.cargoQtyMt
        : (activeOrder?.cargoQtyMt ?? activeOrder?.quantity_mt ?? activeOrder?.quantity ?? null);

      let effectivePolLat = overrideFilters.polLat !== undefined
        ? overrideFilters.polLat
        : (activeOrder?.polLat ?? activeOrder?.pol_lat ?? activeOrder?.pol_latitude ?? activeOrder?.latitude);

      let effectivePolLon = overrideFilters.polLon !== undefined
        ? overrideFilters.polLon
        : (activeOrder?.polLon ?? activeOrder?.pol_lon ?? activeOrder?.pol_longitude ?? activeOrder?.longitude);

      if ((effectivePolLat == null || effectivePolLon == null || !Number.isFinite(Number(effectivePolLat)) || !Number.isFinite(Number(effectivePolLon))) && effectivePolName) {
        const resolved = resolvePortCoordinates(effectivePolName);
        if (resolved && Number.isFinite(resolved.lat) && Number.isFinite(resolved.lon)) {
          effectivePolLat = resolved.lat;
          effectivePolLon = resolved.lon;
        }
      }

      const params = {
        brokerUserId,
        loadCountry: effectiveLoadCountry || undefined,
        dischargeCountry: effectiveDischargeCountry || undefined,
        polCountry: effectiveLoadCountry || undefined,
        podCountry: effectiveDischargeCountry || undefined,
        corridor: effectiveCorridor,
        search: overrideFilters.search !== undefined ? overrideFilters.search : searchQuery,
        cargoProduct: effectiveCargoProduct || undefined,
        cargoQtyMt: effectiveCargoQtyMt != null && effectiveCargoQtyMt !== '' ? Number(effectiveCargoQtyMt) : undefined,
        polName: effectivePolName || undefined,
        podName: effectivePodName || undefined,
        polLat: (effectivePolLat != null && effectivePolLat !== '' && Number.isFinite(Number(effectivePolLat))) ? Number(effectivePolLat) : undefined,
        polLon: (effectivePolLon != null && effectivePolLon !== '' && Number.isFinite(Number(effectivePolLon))) ? Number(effectivePolLon) : undefined,
        limit: 40,
      };

      // Desacople de Armadores vs Agentes:
      // Agentes usan siempre los códigos ISO de POL/POD derivados de la carga activa o filtros explícitos.
      // Armadores solo se filtran por país si el usuario lo tecleó manualmente en FILTROS DE MERCADO.
      const isManualCountryFilter = Boolean((loadCountry || dischargeCountry || overrideFilters.isManualCountryFilter) && (overrideFilters.loadCountry !== '' || overrideFilters.dischargeCountry !== ''));

      let res;
      if (!isManualCountryFilter && (effectiveLoadCountry || effectiveDischargeCountry)) {
        const [ownersRes, agentsRes] = await Promise.all([
          fetchBrokerMatch({
            ...params,
            loadCountry: undefined,
            dischargeCountry: undefined,
            polCountry: undefined,
            podCountry: undefined,
          }),
          fetchBrokerMatch(params),
        ]);

        res = {
          success: Boolean(ownersRes?.success || agentsRes?.success),
          shipowners: Array.isArray(ownersRes?.shipowners) ? ownersRes.shipowners : [],
          loadAgents: Array.isArray(agentsRes?.loadAgents) ? agentsRes.loadAgents : [],
          dischargeAgents: Array.isArray(agentsRes?.dischargeAgents) ? agentsRes.dischargeAgents : [],
          counts: {
            shipowners: ownersRes?.shipowners?.length || ownersRes?.counts?.shipowners || 0,
            loadAgents: agentsRes?.loadAgents?.length || agentsRes?.counts?.loadAgents || 0,
            dischargeAgents: agentsRes?.dischargeAgents?.length || agentsRes?.counts?.dischargeAgents || 0,
          },
          matchMeta: ownersRes?.matchMeta || agentsRes?.matchMeta || null,
        };
      } else {
        res = await fetchBrokerMatch(params);
      }
      if (res?.success) {
        let shipowners = Array.isArray(res.shipowners) ? res.shipowners : [];
        if (effectiveCargoQtyMt && Number(effectiveCargoQtyMt) > 0) {
          shipowners = rankBrokerShipowners(shipowners, {
            cargoQtyMt: Number(effectiveCargoQtyMt),
            cargoProduct: effectiveCargoProduct,
            polLat: effectivePolLat,
            polLon: effectivePolLon,
            minDwt: res.matchMeta?.targetDwtMin,
            maxDwt: res.matchMeta?.targetDwtIdealMax,
            idealDwt: res.matchMeta?.targetDwtIdeal,
            matchMeta: res.matchMeta,
          });
        }
        setMatchingResults({
          counts: res.counts || { shipowners: 0, loadAgents: 0, dischargeAgents: 0 },
          shipowners,
          loadAgents: Array.isArray(res.loadAgents) ? res.loadAgents : [],
          dischargeAgents: Array.isArray(res.dischargeAgents) ? res.dischargeAgents : [],
          matchMeta: res.matchMeta || null,
        });
      }
    } catch (err) {
      console.warn('[BrokerDesk] Notice fetching matching:', err);
      showNotice(err.message || 'Error al conectar con Matching de DataBridge', 'error');
    } finally {
      setIsLoadingMatching(false);
    }
  }, [brokerUserId, loadCountry, dischargeCountry, corridor, searchQuery, selectedCargo, brokerOrders, showNotice]);

  // Fetch Local & Neon Broker Orders (Private Orders)
  const loadBrokerOrdersData = useCallback(async (userIdOverride) => {
    const effectiveUserId = userIdOverride || brokerUserId;
    // 1. Cargar local primero para render inmediato sin parpadeo
    const localList = getLocalBrokerOrders(effectiveUserId);
    setBrokerOrders(localList);

    // 2. Sincronizar con Neon vía DataBridge (Neon es la fuente de verdad)
    try {
      const res = await fetchBrokerPrivateOrders(effectiveUserId);
      if (res && (res.success === true || Array.isArray(res.orders) || Array.isArray(res))) {
        const rawOrders = Array.isArray(res.orders) ? res.orders : (Array.isArray(res) ? res : (Array.isArray(res.data) ? res.data : []));
        const normalizedOrders = rawOrders.map((ro) => ({
          id: ro.id ? String(ro.id) : `brk_ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          isPrivate: true,
          status: ro.status || ro.order_status || ro.orderStatus || 'OPEN',
          order_status: ro.status || ro.order_status || ro.orderStatus || 'OPEN',
          polName: ro.pol_name || ro.polName || '',
          polCountry: ro.pol_country || ro.polCountry || '',
          podName: ro.pod_name || ro.podName || '',
          podCountry: ro.pod_country || ro.podCountry || '',
          corridor: ro.corridor || 'MED',
          cargoProduct: ro.cargo_product || ro.cargoProduct || '',
          cargoQtyMt: ro.cargo_qty_mt != null ? Number(ro.cargo_qty_mt) : (ro.cargoQtyMt != null ? Number(ro.cargoQtyMt) : 0),
          loadRateMtDay: ro.load_rate_mt_day != null ? Number(ro.load_rate_mt_day) : (ro.loadRateMtDay != null ? Number(ro.loadRateMtDay) : ''),
          dischargeRateMtDay: ro.discharge_rate_mt_day != null ? Number(ro.discharge_rate_mt_day) : (ro.dischargeRateMtDay != null ? Number(ro.dischargeRateMtDay) : ''),
          laytimePol: ro.laytime_pol || ro.laytimePol || 'SHINC',
          laytimePod: ro.laytime_pod || ro.laytimePod || 'SHINC',
          laydaysStartAt: ro.laydays_start_at || ro.laydaysStartAt || '',
          cancellingAt: ro.cancelling_at || ro.cancellingAt || '',
          loadingTerms: ro.loading_terms || ro.loadingTerms || 'FIOS BSS 1/1',
          freightTarget: ro.freight_target ?? ro.freightTarget ?? '',
          commissionPct: ro.commission_pct ?? ro.commissionPct ?? 1.25,
          chartererName: ro.charterer_name || ro.chartererName || '',
          notes: ro.notes || '',
          updatedAt: ro.updated_at || ro.updatedAt || new Date().toISOString(),
        }));

        // Sincronizar estado y caché local con lo que realmente existe en Neon
        setBrokerOrders(normalizedOrders);
        try {
          const storage = typeof window !== 'undefined' && window.localStorage ? window.localStorage : (typeof globalThis !== 'undefined' ? globalThis.localStorage : null);
          if (storage) {
            storage.setItem(`seacharter_broker_orders_${effectiveUserId}`, JSON.stringify(normalizedOrders));
          }
        } catch (_) {}

        // Re-disparar el matching al hidratar las órdenes privadas desde Neon sin sobreescribir inputs manuales
        if (normalizedOrders.length > 0 && !selectedCargoRef.current) {
          const firstOrder = normalizedOrders[0];
          setSelectedCargo(firstOrder);
          if (firstOrder.corridor) setCorridor(firstOrder.corridor);
          triggerBrokerMatch({
            polCountry: firstOrder.polCountry || '',
            podCountry: firstOrder.podCountry || '',
            corridor: firstOrder.corridor || 'ALL',
            cargoProduct: firstOrder.cargoProduct || '',
            cargoQtyMt: firstOrder.cargoQtyMt || '',
            polName: firstOrder.polName || '',
            podName: firstOrder.podName || '',
          });
        }
      }
    } catch (err) {
      console.warn('[BrokerDesk] Notice fetching remote broker orders:', err.message);
    }
  }, [brokerUserId]);

  // Fetch Local & Neon Open Positions (Position Lists)
  const loadOpenPositionsData = useCallback(async (paramsOverride = {}) => {
    setIsLoadingOpenPositions(true);
    const effectiveUserId = paramsOverride.brokerUserId || brokerUserId;
    const localList = getLocalBrokerOpenPositions(effectiveUserId);
    setOpenPositions(localList);

    try {
      const res = await fetchBrokerOpenPositions({
        brokerUserId: effectiveUserId,
        corridor: paramsOverride.corridor !== undefined ? paramsOverride.corridor : openCorridor,
        openCountry: paramsOverride.openCountry !== undefined ? paramsOverride.openCountry : openCountry,
        minDwt: paramsOverride.minDwt !== undefined ? paramsOverride.minDwt : openMinDwt,
        maxDwt: paramsOverride.maxDwt !== undefined ? paramsOverride.maxDwt : openMaxDwt,
        from: paramsOverride.from !== undefined ? paramsOverride.from : openDateFrom,
        to: paramsOverride.to !== undefined ? paramsOverride.to : openDateTo,
        search: paramsOverride.search !== undefined ? paramsOverride.search : openSearchQuery,
      });

      if (res && (res.success === true || Array.isArray(res.positions) || Array.isArray(res))) {
        const rawPositions = Array.isArray(res.positions) ? res.positions : (Array.isArray(res) ? res : (Array.isArray(res.data) ? res.data : []));
        const normalizedPositions = rawPositions.map((rp) => ({
          id: rp.id ? String(rp.id) : `open_pos_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          vessel_name: rp.vessel_name || rp.vesselName || '',
          vesselName: rp.vessel_name || rp.vesselName || '',
          imo: String(rp.imo_number || rp.imo || rp.imoNumber || '').replace(/\D/g, ''),
          dwt: rp.dwt != null && rp.dwt !== '' ? Number(rp.dwt) : null,
          vessel_type: rp.vessel_type || rp.vesselType || 'General Cargo',
          vesselType: rp.vessel_type || rp.vesselType || 'General Cargo',
          open_port: rp.open_port || rp.openPort || '',
          openPort: rp.open_port || rp.openPort || '',
          open_country: rp.open_country || rp.openCountry || '',
          openCountry: rp.open_country || rp.openCountry || '',
          corridor: rp.corridor || 'MED',
          open_date_from: (rp.open_date_from || rp.openDateFrom) ? String(rp.open_date_from || rp.openDateFrom).slice(0, 10) : '',
          openDateFrom: (rp.open_date_from || rp.openDateFrom) ? String(rp.open_date_from || rp.openDateFrom).slice(0, 10) : '',
          open_date_to: (rp.open_date_to || rp.openDateTo) ? String(rp.open_date_to || rp.openDateTo).slice(0, 10) : '',
          openDateTo: (rp.open_date_to || rp.openDateTo) ? String(rp.open_date_to || rp.openDateTo).slice(0, 10) : '',
          shipowner_name: rp.owner_name || rp.shipowner_name || rp.ownerName || rp.shipownerName || rp.armador || '',
          shipownerName: rp.owner_name || rp.shipowner_name || rp.ownerName || rp.shipownerName || rp.armador || '',
          owner_company_id: rp.owner_company_id ?? null,
          owner_desk_email: rp.owner_desk_email || '',
          owner_fallback_email: rp.owner_fallback_email || '',
          contact_email: rp.owner_desk_email || rp.owner_fallback_email || '',
          notes: rp.notes || '',
          updatedAt: rp.updated_at || rp.updatedAt || new Date().toISOString(),
          ais_lat: rp.ais_lat !== undefined && rp.ais_lat !== null && rp.ais_lat !== '' ? Number(rp.ais_lat) : (rp.aisLat !== undefined && rp.aisLat !== null && rp.aisLat !== '' ? Number(rp.aisLat) : null),
          ais_lon: rp.ais_lon !== undefined && rp.ais_lon !== null && rp.ais_lon !== '' ? Number(rp.ais_lon) : (rp.aisLon !== undefined && rp.aisLon !== null && rp.aisLon !== '' ? Number(rp.aisLon) : null),
          ais_speed_knots: rp.ais_speed_knots !== undefined && rp.ais_speed_knots !== null && rp.ais_speed_knots !== '' ? Number(rp.ais_speed_knots) : (rp.aisSpeedKnots !== undefined && rp.aisSpeedKnots !== null && rp.aisSpeedKnots !== '' ? Number(rp.aisSpeedKnots) : null),
          ais_heading: rp.ais_heading !== undefined && rp.ais_heading !== null && rp.ais_heading !== '' ? Number(rp.ais_heading) : (rp.aisHeading !== undefined && rp.aisHeading !== null && rp.aisHeading !== '' ? Number(rp.aisHeading) : null),
          ais_status: rp.ais_status || rp.aisStatus || null,
          ais_updated_at: rp.ais_updated_at || rp.aisUpdatedAt || null,
        }));

        // Sincronizar estado y caché local con lo que realmente existe en Neon
        setOpenPositions(normalizedPositions);
        try {
          const storage = typeof window !== 'undefined' && window.localStorage ? window.localStorage : (typeof globalThis !== 'undefined' ? globalThis.localStorage : null);
          if (storage) {
            storage.setItem(`seacharter_broker_open_positions_${effectiveUserId}`, JSON.stringify(normalizedPositions));
          }
        } catch (_) {}
      }
    } catch (err) {
      console.warn('[BrokerDesk] Notice fetching remote open positions:', err.message);
    } finally {
      setIsLoadingOpenPositions(false);
    }
  }, [brokerUserId, openCorridor, openCountry, openMinDwt, openMaxDwt, openDateFrom, openDateTo, openSearchQuery]);

  // Initial Data Load (solo al montar el componente o cuando cambie brokerUserId)
  useEffect(() => {
    setArchivedCargoIds(getBrokerArchivedCargoIds(brokerUserId));
    setArchivedFixtureIds(getBrokerArchivedFixtureIds(brokerUserId));
    loadFixturesData();
    loadOpenCargoes();
    triggerBrokerMatch();
    loadContactsData();
    loadBrokerOrdersData();
    loadOpenPositionsData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brokerUserId]);

  // Handle Refresh All
  const handleRefreshAll = async () => {
    setIsRefreshing(true);
    const activeOrder = selectedCargo || brokerOrders[0] || null;
    if (drawerFixture) {
      fetchWorkflowForDrawerFixture(drawerFixture).catch(() => {});
    }
    await Promise.allSettled([
      loadFixturesData(),
      loadOpenCargoes(),
      triggerBrokerMatch({
        loadCountry: loadCountry || activeOrder?.polCountry || activeOrder?.loadCountry || '',
        dischargeCountry: dischargeCountry || activeOrder?.podCountry || activeOrder?.dischargeCountry || '',
        corridor: corridor !== 'ALL' ? corridor : (activeOrder?.corridor || 'ALL'),
        search: searchQuery || '',
        cargoProduct: activeOrder?.cargoProduct || activeOrder?.cargoType || activeOrder?.cargo_type || '',
        cargoQtyMt: activeOrder?.cargoQtyMt ?? activeOrder?.quantity_mt ?? activeOrder?.quantity ?? null,
        polName: activeOrder?.polName || activeOrder?.load_port || '',
        podName: activeOrder?.podName || activeOrder?.discharge_port || '',
      }),
      loadContactsData(),
      loadOpenPositionsData(),
    ]);
    loadBrokerOrdersData();
    setIsRefreshing(false);
    showNotice('Datos de la Mesa de Operaciones actualizados');
  };

  // Cargas Combinadas y Filtradas con Ordenación Prioritaria PRO
  const combinedCargoes = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);

    const isCargoArchived = (c) => {
      const strId = String(c.id || '');
      return Boolean(
        archivedCargoIds.includes(strId) ||
        c.status === 'ARCHIVED' ||
        c.order_status === 'ARCHIVED'
      );
    };

    const isCargoTerminalOrExpired = (c) => {
      const isPastCancelling = (c.cancellingAt && String(c.cancellingAt).slice(0, 10) < todayStr) ||
                               (c.cancelling_at && String(c.cancelling_at).slice(0, 10) < todayStr);
      const isTerminalStatus = [c.status, c.order_status, c.inquiry_status].some(
        (s) => s && ['FIXED', 'CLOSED', 'CANCELLED', 'EXPIRED'].includes(String(s).toUpperCase())
      );
      return isPastCancelling || isTerminalStatus || Boolean(c.is_fixed);
    };

    const directList = (openCargoes || []).map((c) => {
      const isPro = c.shipper_plan_tier === 'pro' || c.plan_tier === 'pro' || c.is_pro || c.vetting_snapshot_json?.planTier === 'pro';
      return {
        ...c,
        cargo_source: c.cargo_source || 'charterer_portal',
        shipper_plan_tier: isPro ? 'pro' : 'basic',
        isPrivateOrder: false,
      };
    });

    const privateList = (brokerOrders || []).map((o) => ({
      ...o,
      cargo_source: o.cargo_source || 'broker_private',
      shipper_plan_tier: o.shipper_plan_tier || 'private',
      isPrivateOrder: true,
    }));

    let list = [];
    if (cargoQuickFilter === 'ARCHIVED') {
      list = [...directList, ...privateList].filter(isCargoArchived);
    } else {
      let sourceList = [];
      if (cargoQuickFilter === 'DIRECT') {
        sourceList = directList;
      } else if (cargoQuickFilter === 'PRIVATE') {
        sourceList = privateList;
      } else {
        sourceList = [...directList, ...privateList];
      }

      // Excluir archivadas
      list = sourceList.filter((c) => !isCargoArchived(c));

      // Si toggle hideTerminalCargoes está activo, ocultar terminales/canceladas/fijadas/expiradas
      if (hideTerminalCargoes) {
        list = list.filter((c) => !isCargoTerminalOrExpired(c));
      }
    }

    // Ordenación estricta: 'pro' arriba del todo
    return [...list].sort((a, b) => {
      const aIsPro = a.cargo_source === 'charterer_portal' && a.shipper_plan_tier === 'pro' ? 1 : 0;
      const bIsPro = b.cargo_source === 'charterer_portal' && b.shipper_plan_tier === 'pro' ? 1 : 0;
      if (aIsPro !== bIsPro) return bIsPro - aIsPro;
      const aDate = new Date(a.created_at || a.laydaysStartAt || 0).getTime();
      const bDate = new Date(b.created_at || b.laydaysStartAt || 0).getTime();
      return bDate - aDate;
    });
  }, [openCargoes, brokerOrders, cargoQuickFilter, archivedCargoIds, hideTerminalCargoes]);

  // Sincronizar campos de oferta ciega al cliente para el fixture activo en el Drawer
  useEffect(() => {
    if (drawerFixture?.id) {
      const defaultRate = drawerFixture.client_offer_rate_usd || drawerFixture.freight_rate_usd || drawerFixture.freight_rate || '';
      setClientOfferRate(defaultRate ? String(defaultRate) : '');

      const fRef = normalizeCargoRef(drawerFixture.charterer_cargo_id || drawerFixture.expediente_id || drawerFixture.id);
      const linkedCargo = (openCargoes || []).find((c) => {
        const cRef = normalizeCargoRef(c.id || c.broker_fixture_id || c.brokerFixtureId);
        return (cRef && fRef && cRef === fRef) ||
               String(c.broker_fixture_id || c.brokerFixtureId) === String(drawerFixture.id) ||
               String(c.id) === String(drawerFixture.charterer_cargo_id || drawerFixture.expediente_id);
      }) || (combinedCargoes || []).find((c) => {
        const cRef = normalizeCargoRef(c.id || c.broker_fixture_id || c.brokerFixtureId);
        return (cRef && fRef && cRef === fRef) ||
               String(c.broker_fixture_id || c.brokerFixtureId) === String(drawerFixture.id) ||
               String(c.id) === String(drawerFixture.charterer_cargo_id || drawerFixture.expediente_id);
      });
      const resolvedClientEmail = drawerFixture.client_email || linkedCargo?.email || linkedCargo?.contact_email || linkedCargo?.charterer_email || '';

      setClientOfferEmail(drawerFixture.client_email || resolvedClientEmail || '');
      setClientOfferNotes(drawerFixture.client_offer_notes || '');
      setClientOfferResult(null);
      setIsClientOfferFormOpen(!drawerFixture.client_offer_sent_at);
      setCopiedDealUrl(false);
    } else {
      setClientOfferRate('');
      setClientOfferEmail('');
      setClientOfferNotes('');
      setClientOfferResult(null);
      setIsClientOfferFormOpen(false);
      setCopiedDealUrl(false);
    }
  }, [drawerFixture?.id, drawerFixture?.client_email, openCargoes, combinedCargoes]);

  // Contadores reactivos para pestañas de Cargas Disponibles y Limpieza
  const cargoCounts = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);

    const isCargoArchived = (c) => {
      const strId = String(c.id || '');
      return Boolean(
        archivedCargoIds.includes(strId) ||
        c.status === 'ARCHIVED' ||
        c.order_status === 'ARCHIVED'
      );
    };

    const isCargoTerminal = (c) => {
      const isPastCancelling = (c.cancellingAt && String(c.cancellingAt).slice(0, 10) < todayStr) ||
                               (c.cancelling_at && String(c.cancelling_at).slice(0, 10) < todayStr);
      const isTerminalStatus = [c.status, c.order_status, c.inquiry_status].some(
        (s) => s && ['FIXED', 'CLOSED', 'CANCELLED', 'EXPIRED'].includes(String(s).toUpperCase())
      );
      return isPastCancelling || isTerminalStatus || Boolean(c.is_fixed);
    };

    const directList = openCargoes || [];
    const privateList = brokerOrders || [];

    const activeDirect = directList.filter((c) => !isCargoArchived(c) && (!hideTerminalCargoes || !isCargoTerminal(c)));
    const activePrivate = privateList.filter((c) => !isCargoArchived(c) && (!hideTerminalCargoes || !isCargoTerminal(c)));
    const allActive = activeDirect.length + activePrivate.length;

    const archivedDirect = directList.filter(isCargoArchived);
    const archivedPrivate = privateList.filter(isCargoArchived);
    const allArchived = archivedDirect.length + archivedPrivate.length;

    const expiredCandidates = [...directList, ...privateList].filter(
      (c) => !isCargoArchived(c) && isCargoTerminal(c)
    );

    return {
      all: allActive,
      direct: activeDirect.length,
      private: activePrivate.length,
      archived: allArchived,
      expired: expiredCandidates.length,
    };
  }, [openCargoes, brokerOrders, archivedCargoIds, hideTerminalCargoes]);

  // Helper para resolver buque real priorizando fuentes confirmadas antes de caer a M/V TBN
  const resolveFixtureVesselName = useCallback((f, currentWorkflow) => {
    if (!f) return 'TBN';
    const candidate = (
      f.owner_quoted_vessel ||
      currentWorkflow?.charter_party_json?.editorState?.vessel ||
      currentWorkflow?.owner_proposal_json?.vesselName ||
      f.linked_vessel_name ||
      f.vessel_name ||
      ''
    ).trim();

    if (candidate && candidate.toUpperCase() !== 'TBN' && candidate.toUpperCase() !== 'M/V TBN') {
      return candidate.replace(/^M\/V\s+/i, '');
    }
    if (f.is_tbn) return 'TBN';
    return 'TBN';
  }, []);

  // Helper para determinar si un fixture está archivado
  const isFixtureArchived = useCallback((f) => {
    if (!f) return false;
    const strId = String(f.id);
    return archivedFixtureIds.includes(strId) || Boolean(f.archived);
  }, [archivedFixtureIds]);

  // Handlers para Archivar y Restaurar Fixtures
  const handleArchiveFixture = useCallback((fixtureId, e) => {
    if (e?.stopPropagation) e.stopPropagation();
    const updated = addBrokerArchivedFixtureId(fixtureId, brokerUserId);
    setArchivedFixtureIds(updated);
    if (drawerFixtureId === fixtureId) {
      setDrawerFixtureId(null);
    }
    showNotice(`Fixture #${fixtureId} archivado`);
  }, [brokerUserId, drawerFixtureId]);

  const handleRestoreFixture = useCallback((fixtureId, e) => {
    if (e?.stopPropagation) e.stopPropagation();
    const updated = removeBrokerArchivedFixtureId(fixtureId, brokerUserId);
    setArchivedFixtureIds(updated);
    showNotice(`Fixture #${fixtureId} restaurado a Pipeline activo`);
  }, [brokerUserId]);

  const handleBatchArchiveClosedOrExpired = useCallback(() => {
    const candidatesToArchive = fixtures.filter((f) => {
      if (isFixtureArchived(f)) return false;
      const st = String(f.status || '').toUpperCase();
      const expired = isExpired(f.offer_expires_at);
      return st === 'FIXED' || st === 'FAILED' || expired;
    });

    if (candidatesToArchive.length === 0) {
      showNotice('No hay fixtures cerrados o expirados pendientes de archivar', 'info');
      return;
    }

    let updatedArchived = [...archivedFixtureIds];
    candidatesToArchive.forEach((f) => {
      updatedArchived = addBrokerArchivedFixtureId(f.id, brokerUserId);
    });
    setArchivedFixtureIds(updatedArchived);

    if (drawerFixtureId && candidatesToArchive.some((f) => String(f.id) === String(drawerFixtureId))) {
      setDrawerFixtureId(null);
    }

    showNotice(`${candidatesToArchive.length} expedientes archivados correctamente`);
  }, [fixtures, isFixtureArchived, archivedFixtureIds, brokerUserId, drawerFixtureId]);

  // Filtered Fixtures (con ofertas aceptadas por cargador destacadas arriba del todo)
  const filteredFixtures = useMemo(() => {
    let list = fixtures;
    if (fixtureStatusFilter === 'ARCHIVED') {
      list = fixtures.filter((f) => isFixtureArchived(f));
    } else {
      // En 'ALL' y en fases activas, excluir los fixtures archivados
      list = fixtures.filter((f) => !isFixtureArchived(f));

      if (fixtureStatusFilter !== 'ALL') {
        list = list.filter((f) => {
          if (fixtureStatusFilter === 'ON_SUBS' && f.blind_status === 'broker_identified_unlocked') return true;
          if (fixtureStatusFilter === 'FIRM_OFFER' && (f.blind_status === 'sent_blind' || f.blind_status === 'accepted_by_charterer')) return true;
          return f.status === fixtureStatusFilter;
        });
      }
    }

    return [...list].sort((a, b) => {
      const aAccepted = a.blind_status === 'accepted_by_charterer' ? 1 : 0;
      const bAccepted = b.blind_status === 'accepted_by_charterer' ? 1 : 0;
      if (aAccepted !== bAccepted) return bAccepted - aAccepted;
      return (new Date(b.created_at || b.updated_at || 0).getTime()) - (new Date(a.created_at || a.updated_at || 0).getTime());
    });
  }, [fixtures, fixtureStatusFilter, isFixtureArchived]);

  // Bug 1 Fix: When clicking an open cargo, do NOT send cargoProduct / cargoType in `search`
  const handleSelectCargo = useCallback((cargo, forceSelect = false) => {
    if (!cargo) return;
    if (!forceSelect && selectedCargo?.id === cargo.id) {
      setSelectedCargo(null);
      const fallbackOrder = brokerOrders[0] || null;
      const fPolName = fallbackOrder?.polName || '';
      const fPodName = fallbackOrder?.podName || '';
      const fPolCountry = resolvePortCountryIso(fallbackOrder?.polCountry || fallbackOrder?.loadCountry || fPolName);
      const fPodCountry = resolvePortCountryIso(fallbackOrder?.podCountry || fallbackOrder?.dischargeCountry || fPodName);
      const fCorridor = fallbackOrder?.corridor || 'ALL';
      const fCargoProduct = fallbackOrder?.cargoProduct || '';
      const fCargoQtyMt = fallbackOrder?.cargoQtyMt ?? null;

      setCorridor(fCorridor);

      triggerBrokerMatch({
        loadCountry: fPolCountry,
        dischargeCountry: fPodCountry,
        polCountry: fPolCountry,
        podCountry: fPodCountry,
        corridor: fCorridor,
        search: searchQuery || '',
        cargoProduct: fCargoProduct,
        cargoQtyMt: fCargoQtyMt,
        polName: fPolName,
        podName: fPodName,
      });
      return;
    }
    setSelectedCargo(cargo);

    const polName = cargo.polName || cargo.load_port || cargo.loadPort || '';
    const podName = cargo.podName || cargo.discharge_port || cargo.dischargePort || '';

    // Derive ISO-2 country codes using resolvePortCountryIso sin sobreescribir filtros manuales de usuario
    const lCountry = resolvePortCountryIso(cargo.polCountry || cargo.loadCountry || polName);
    const dCountry = resolvePortCountryIso(cargo.podCountry || cargo.dischargeCountry || podName);

    if (cargo.corridor) setCorridor(cargo.corridor);

    const cargoProd = cargo.cargoProduct || cargo.cargoType || cargo.cargo_type || '';
    const cargoQty = cargo.cargoQtyMt ?? cargo.quantity_mt ?? cargo.quantity ?? null;
    const resolvedPol = resolvePortCoordinates(polName);

    triggerBrokerMatch({
      loadCountry: lCountry || loadCountry,
      dischargeCountry: dCountry || dischargeCountry,
      polCountry: lCountry || loadCountry,
      podCountry: dCountry || dischargeCountry,
      corridor: cargo.corridor || corridor,
      search: searchQuery || '',
      cargoProduct: cargoProd,
      cargoQtyMt: cargoQty,
      polName,
      podName,
      polLat: cargo.polLat ?? cargo.pol_lat ?? resolvedPol?.lat,
      polLon: cargo.polLon ?? cargo.pol_lon ?? resolvedPol?.lon,
    });
  }, [selectedCargo, brokerOrders, searchQuery, loadCountry, dischargeCountry, corridor, triggerBrokerMatch]);

  // Auto-selección de carga activa en pestañas activas (Task 1)
  useEffect(() => {
    if (cargoQuickFilter === 'ARCHIVED') return;
    if (!combinedCargoes || combinedCargoes.length === 0) return;

    const currentId = selectedCargo ? String(selectedCargo.id) : null;
    const existsInCombined = currentId && combinedCargoes.some((c) => String(c.id) === currentId);

    if (!currentId || !existsInCombined) {
      const topCargo = combinedCargoes[0];
      handleSelectCargo(topCargo, true);
    }
  }, [combinedCargoes, cargoQuickFilter, selectedCargo, handleSelectCargo]);

  // Clear active cargo
  const handleClearSelectedCargo = () => {
    setSelectedCargo(null);
    setLoadCountry('');
    setDischargeCountry('');
    setCorridor('ALL');
    setSearchQuery('');
    triggerBrokerMatch({
      loadCountry: '',
      dischargeCountry: '',
      polCountry: '',
      podCountry: '',
      corridor: 'ALL',
      search: '',
      cargoProduct: '',
      cargoQtyMt: null,
      polName: '',
      podName: '',
    });
  };

  // Modal Handlers: Órdenes Privadas del Broker
  const handleOpenNewBrokerOrderModal = () => {
    setIsEditingBrokerOrder(false);
    setBrokerOrderFormData({
      id: null,
      polName: '',
      polCountry: loadCountry || '',
      podName: '',
      podCountry: dischargeCountry || '',
      corridor: corridor !== 'ALL' ? corridor : 'MED',
      cargoProduct: '',
      cargoQtyMt: 5000,
      loadRateMtDay: '',
      dischargeRateMtDay: '',
      laytimePol: 'SHINC',
      laytimePod: 'SHINC',
      laydaysStartAt: '',
      cancellingAt: '',
      loadingTerms: 'FIOS BSS 1/1',
      freightTarget: '',
      commissionPct: 1.25,
      chartererName: '',
      notes: '',
      mandateType: 'EXCLUSIVE_MANDATE',
      mandateDocBase64: '',
      mandateDocFilename: '',
      mandateDocSize: null,
    });
    setPolSuggestions([]);
    setPodSuggestions([]);
    setCorridorManuallySet(false);
    setBrokerOrderModalOpen(true);
  };

  const handleOpenEditBrokerOrder = (order) => {
    setIsEditingBrokerOrder(true);
    setBrokerOrderFormData({
      id: order.id,
      polName: order.polName || '',
      polCountry: order.polCountry || '',
      podName: order.podName || '',
      podCountry: order.podCountry || '',
      corridor: order.corridor || 'MED',
      cargoProduct: order.cargoProduct || '',
      cargoQtyMt: order.cargoQtyMt != null ? Number(order.cargoQtyMt) : 5000,
      loadRateMtDay: order.loadRateMtDay != null ? order.loadRateMtDay : '',
      dischargeRateMtDay: order.dischargeRateMtDay != null ? order.dischargeRateMtDay : '',
      laytimePol: order.laytimePol || 'SHINC',
      laytimePod: order.laytimePod || 'SHINC',
      laydaysStartAt: order.laydaysStartAt ? String(order.laydaysStartAt).slice(0, 10) : '',
      cancellingAt: order.cancellingAt ? String(order.cancellingAt).slice(0, 10) : '',
      loadingTerms: order.loadingTerms || 'FIOS BSS 1/1',
      freightTarget: order.freightTarget != null ? order.freightTarget : '',
      commissionPct: order.commissionPct != null ? Number(order.commissionPct) : 1.25,
      chartererName: order.chartererName || '',
      notes: order.notes || '',
      mandateType: order.mandateType || order.mandate_type || 'EXCLUSIVE_MANDATE',
      mandateDocBase64: order.mandateDocBase64 || order.mandate_doc_base64 || '',
      mandateDocFilename: order.mandateDocFilename || order.mandate_doc_filename || (order.mandate_doc_sha256 ? `mandato_sha256_${order.mandate_doc_sha256.slice(0, 8)}.pdf` : ''),
      mandateDocSize: order.mandateDocSize || order.mandate_doc_size || null,
    });
    setPolSuggestions([]);
    setPodSuggestions([]);
    setCorridorManuallySet(true);
    setBrokerOrderModalOpen(true);
  };

  const handleMandateFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Máximo 5 MB
    const MAX_SIZE = 5 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      showNotice('El archivo excede el tamaño máximo permitido de 5 MB', 'error');
      e.target.value = '';
      return;
    }

    const validExtensions = ['.pdf', '.png', '.jpg', '.jpeg'];
    const fileName = file.name.toLowerCase();
    const hasValidExt = validExtensions.some((ext) => fileName.endsWith(ext));
    if (!hasValidExt) {
      showNotice('Formato no permitido. Solo se aceptan archivos .pdf, .png, .jpg, .jpeg', 'error');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setBrokerOrderFormData((prev) => ({
        ...prev,
        mandateDocBase64: reader.result,
        mandateDocFilename: file.name,
        mandateDocSize: file.size,
      }));
    };
    reader.onerror = () => {
      showNotice('Error al leer el archivo documental del mandato', 'error');
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveMandateFile = () => {
    setBrokerOrderFormData((prev) => ({
      ...prev,
      mandateDocBase64: '',
      mandateDocFilename: '',
      mandateDocSize: null,
    }));
  };

  const handleOpenBrokerMandateUpload = (fixture) => {
    setMandateUploadFixture(fixture);
    if (brokerMandateFileInputRef.current) {
      brokerMandateFileInputRef.current.value = '';
      brokerMandateFileInputRef.current.click();
    }
  };

  const handleBrokerMandateFileChange = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file || !mandateUploadFixture) return;

    const allowedMimes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
    if (!allowedMimes.includes(file.type)) {
      showNotice('Tipo de archivo no permitido. Solo se aceptan PDF o imágenes PNG, JPEG, WEBP.', 'error');
      return;
    }

    if (file.size > 4 * 1024 * 1024) {
      showNotice('El archivo supera el límite máximo permitido de 4 MB.', 'error');
      return;
    }

    setIsUploadingBrokerMandate(true);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await fetch('/api/broker-fixtures', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'x-role': 'BROKER',
          },
          body: JSON.stringify({
            id: mandateUploadFixture.id,
            action: 'UPLOAD_MANDATE',
            file_name: file.name,
            mime_type: file.type,
            data_url: reader.result,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || (!data.ok && !data.success)) {
          showNotice(data.error || 'Error al subir mandato a la bóveda', 'error');
          return;
        }

        showNotice('Mandato comercial verificado y custodiado en bóveda (SHA-256)', 'success');

        // Actualizar estado local del fixture a mandate_verified: true
        setFixtures((prev) =>
          prev.map((item) =>
            String(item.id) === String(mandateUploadFixture.id)
              ? { ...item, mandate_verified: true }
              : item
          )
        );
      } catch (err) {
        console.error('[BrokerDeskWorkspace] Error uploading mandate:', err);
        showNotice('Error de conexión al subir mandato a bóveda', 'error');
      } finally {
        setIsUploadingBrokerMandate(false);
        setMandateUploadFixture(null);
      }
    };
    reader.onerror = () => {
      setIsUploadingBrokerMandate(false);
      showNotice('Error al leer archivo en navegador', 'error');
    };
    reader.readAsDataURL(file);
  };

  const isBrokerLicenseActive = (() => {
    if (typeof window === 'undefined') return true;
    const u = window.currentUser || window.session?.user || window.session || {};
    const subStatus = String(u.subscription_status || u.subscriptionStatus || '').toUpperCase();
    const vetStatus = String(u.vetting_status || u.vettingStatus || u.kyc_status || u.kycStatus || '').toUpperCase();
    const kycLvl = Number(u.kyc_level ?? u.kycLevel ?? 0);
    const plan = String(u.plan || u.planTier || u.tier || '').toLowerCase();

    if (u.id || u.email || u.subscription_status || u.vetting_status || u.role) {
      const hasActiveSub = subStatus === 'ACTIVE' || plan.includes('broker') || plan.includes('pro') || u.role === 'SUPER_ADMIN';
      const hasVerifiedVetting = vetStatus === 'VERIFIED' || kycLvl >= 1 || u.role === 'SUPER_ADMIN';
      return Boolean(hasActiveSub && hasVerifiedVetting);
    }
    return true;
  })();

  const handleSubmitBrokerOrder = async (e) => {
    e.preventDefault();
    if (!brokerOrderFormData.polName?.trim() || !brokerOrderFormData.podName?.trim()) {
      showNotice('Puerto de Carga (POL) y Puerto de Descarga (POD) son obligatorios', 'error');
      return;
    }

    try {
      const polCountry = brokerOrderFormData.polCountry
        ? brokerOrderFormData.polCountry.trim().slice(0, 2).toUpperCase()
        : resolvePortCountrySync(brokerOrderFormData.polName);
      const podCountry = brokerOrderFormData.podCountry
        ? brokerOrderFormData.podCountry.trim().slice(0, 2).toUpperCase()
        : resolvePortCountrySync(brokerOrderFormData.podName);
      const corridorVal = brokerOrderFormData.corridor || 'MED';

      const orderPayload = {
        ...brokerOrderFormData,
        polCountry,
        podCountry,
        corridor: corridorVal,
        brokerUserId,
      };

      let saved = null;
      let savedInNeon = false;

      // 1. Intentar PRIMERO guardar en Neon PostgreSQL
      try {
        if (isEditingBrokerOrder && brokerOrderFormData.id) {
          const remoteRes = await updateBrokerPrivateOrder(orderPayload);
          const remoteOrder = remoteRes?.order || remoteRes?.data || remoteRes;
          const realId = remoteOrder?.id || brokerOrderFormData.id;
          saved = saveLocalBrokerOrder(brokerUserId, { ...orderPayload, id: realId });
          savedInNeon = true;
        } else {
          const remoteRes = await createBrokerPrivateOrder(orderPayload);
          const remoteOrder = remoteRes?.order || remoteRes?.data || remoteRes;
          const realId = remoteOrder?.id || (remoteRes?.id ? remoteRes.id : null);
          saved = saveLocalBrokerOrder(brokerUserId, { ...orderPayload, id: realId || undefined });
          savedInNeon = true;
        }
      } catch (remoteErr) {
        console.warn('[BrokerDesk] Error guardando en Neon (fallback local):', remoteErr.message);
        // Fallback local SOLO si falla la red
        saved = saveLocalBrokerOrder(brokerUserId, orderPayload);
        savedInNeon = false;
      }

      await loadBrokerOrdersData();
      setPolSuggestions([]);
      setPodSuggestions([]);
      setBrokerOrderModalOpen(false);

      // Selección automática como selectedCargo y triggerBrokerMatch (sin sobreescribir inputs manuales)
      setSelectedCargo(saved);
      if (corridorVal) setCorridor(corridorVal);

      const resolvedPol = resolvePortCoordinates(saved.polName);
      triggerBrokerMatch({
        loadCountry: polCountry || loadCountry,
        dischargeCountry: podCountry || dischargeCountry,
        corridor: corridorVal || corridor,
        search: searchQuery || '',
        cargoProduct: saved.cargoProduct || '',
        cargoQtyMt: saved.cargoQtyMt != null ? Number(saved.cargoQtyMt) : null,
        polName: saved.polName || '',
        podName: saved.podName || '',
        polLat: saved.polLat ?? saved.pol_lat ?? resolvedPol?.lat,
        polLon: saved.polLon ?? saved.pol_lon ?? resolvedPol?.lon,
      });

      if (savedInNeon) {
        showNotice(
          isEditingBrokerOrder
            ? `Orden privada "${saved.polName} → ${saved.podName}" actualizada en Neon y Mesa`
            : `Nueva orden privada "${saved.polName} → ${saved.podName}" guardada en Neon y Mesa`
        );
      } else {
        showNotice(
          `Aviso: La orden privada se guardó únicamente en local (sin conexión a Neon)`,
          'warning'
        );
      }
    } catch (err) {
      console.error('[BrokerDesk] Error saving broker order:', err);
      showNotice('Error al guardar la orden privada', 'error');
    }
  };

  const handleArchiveCargo = async (cargo) => {
    if (!cargo?.id) return;
    const isDirect = cargo.cargo_source === 'charterer_portal' || !cargo.isPrivateOrder;
    const strId = String(cargo.id);

    // 1. Si es directa de cargador: guardar ID en lista de descartadas del bróker
    if (isDirect) {
      const updatedArchived = addBrokerArchivedCargoId(strId, brokerUserId);
      setArchivedCargoIds(updatedArchived);
      showNotice(`Carga "${cargo.polName || cargo.loadPort} → ${cargo.podName || cargo.dischargePort}" archivada de tu mesa`);
    } else {
      // 2. Si es orden privada del bróker: marcar status = 'ARCHIVED'
      const updatedArchived = addBrokerArchivedCargoId(strId, brokerUserId);
      setArchivedCargoIds(updatedArchived);

      // Actualizar en caché local
      const currentOrders = getLocalBrokerOrders(brokerUserId);
      const targetOrder = currentOrders.find((o) => String(o.id) === strId);
      if (targetOrder) {
        saveLocalBrokerOrder(brokerUserId, { ...targetOrder, status: 'ARCHIVED' });
      }
      setBrokerOrders((prev) =>
        prev.map((o) => (String(o.id) === strId ? { ...o, status: 'ARCHIVED', order_status: 'ARCHIVED' } : o))
      );

      // Persistir en backend Neon vía DataBridge
      try {
        await archiveBrokerPrivateOrder(strId, brokerUserId);
      } catch (remoteErr) {
        console.warn('[BrokerDesk] Remote archive notice:', remoteErr.message);
      }
      showNotice(`Orden privada "${cargo.polName} → ${cargo.podName}" archivada`);
    }

    // 3. Si la carga archivada estaba ACTIVA, seleccionar la siguiente visible o limpiar
    if (selectedCargo?.id === cargo.id) {
      const remaining = combinedCargoes.filter((c) => String(c.id) !== strId);
      if (remaining.length > 0) {
        handleSelectCargo(remaining[0], true);
      } else {
        handleClearSelectedCargo();
      }
    }
  };

  const handleRestoreCargo = async (cargo) => {
    if (!cargo?.id) return;
    const isDirect = cargo.cargo_source === 'charterer_portal' || !cargo.isPrivateOrder;
    const strId = String(cargo.id);

    // 1. Quitar ID de lista de descartadas
    const updatedArchived = removeBrokerArchivedCargoId(strId, brokerUserId);
    setArchivedCargoIds(updatedArchived);

    // 2. Si es orden privada, restaurar status = 'OPEN'
    if (!isDirect) {
      const currentOrders = getLocalBrokerOrders(brokerUserId);
      const targetOrder = currentOrders.find((o) => String(o.id) === strId);
      if (targetOrder) {
        saveLocalBrokerOrder(brokerUserId, { ...targetOrder, status: 'OPEN' });
      }
      setBrokerOrders((prev) =>
        prev.map((o) => (String(o.id) === strId ? { ...o, status: 'OPEN', order_status: 'OPEN' } : o))
      );

      try {
        await restoreBrokerPrivateOrder(strId, brokerUserId);
      } catch (remoteErr) {
        console.warn('[BrokerDesk] Remote restore notice:', remoteErr.message);
      }
    }

    showNotice(`Carga "${cargo.polName || cargo.loadPort} → ${cargo.podName || cargo.dischargePort}" restaurada a disponibles`);
  };

  const handleCleanExpiredCargoes = async () => {
    const todayStr = new Date().toISOString().slice(0, 10);

    const isCargoArchived = (c) => {
      const strId = String(c.id || '');
      return Boolean(
        archivedCargoIds.includes(strId) ||
        c.status === 'ARCHIVED' ||
        c.order_status === 'ARCHIVED'
      );
    };

    const isCargoTerminalOrExpired = (c) => {
      const isPastCancelling = (c.cancellingAt && String(c.cancellingAt).slice(0, 10) < todayStr) ||
                               (c.cancelling_at && String(c.cancelling_at).slice(0, 10) < todayStr);
      const isTerminalStatus = [
        c.status,
        c.order_status,
        c.inquiry_status
      ].some((s) => s && ['FIXED', 'CLOSED', 'CANCELLED', 'EXPIRED'].includes(String(s).toUpperCase()));
      return isPastCancelling || isTerminalStatus || Boolean(c.is_fixed);
    };

    const directList = (openCargoes || []).map((c) => ({
      ...c,
      cargo_source: c.cargo_source || 'charterer_portal',
      isPrivateOrder: false,
    }));

    const privateList = (brokerOrders || []).map((o) => ({
      ...o,
      cargo_source: o.cargo_source || 'broker_private',
      isPrivateOrder: true,
    }));

    const candidateList = [...directList, ...privateList].filter(
      (c) => !isCargoArchived(c) && isCargoTerminalOrExpired(c)
    );

    if (candidateList.length === 0) {
      showNotice('No hay cargas caducadas o cerradas para limpiar', 'info');
      return;
    }

    let count = 0;
    let newArchivedIds = [...archivedCargoIds];
    const cleanedPrivateOrderIds = new Set();

    for (const cargo of candidateList) {
      const strId = String(cargo.id);
      if (!newArchivedIds.includes(strId)) {
        newArchivedIds.push(strId);
      }
      if (cargo.isPrivateOrder) {
        cleanedPrivateOrderIds.add(strId);
        const currentOrders = getLocalBrokerOrders(brokerUserId);
        const targetOrder = currentOrders.find((o) => String(o.id) === strId);
        if (targetOrder) {
          saveLocalBrokerOrder(brokerUserId, { ...targetOrder, status: 'ARCHIVED' });
        }
        archiveBrokerPrivateOrder(strId, brokerUserId).catch(() => {});
      }
      count++;
    }

    if (cleanedPrivateOrderIds.size > 0) {
      setBrokerOrders((prev) =>
        prev.map((o) =>
          cleanedPrivateOrderIds.has(String(o.id))
            ? { ...o, status: 'ARCHIVED', order_status: 'ARCHIVED' }
            : o
        )
      );
    }

    setArchivedCargoIds(newArchivedIds);
    try {
      const storage = typeof window !== 'undefined' && window.localStorage ? window.localStorage : (typeof globalThis !== 'undefined' ? globalThis.localStorage : null);
      if (storage) {
        storage.setItem(`seacharter_broker_archived_cargoes_${brokerUserId}`, JSON.stringify(newArchivedIds));
      }
    } catch (_) {}

    if (selectedCargo && candidateList.some((c) => String(c.id) === String(selectedCargo.id))) {
      const remaining = combinedCargoes.filter((c) => !candidateList.some((cand) => String(cand.id) === String(c.id)));
      if (remaining.length > 0) {
        handleSelectCargo(remaining[0], true);
      } else {
        handleClearSelectedCargo();
      }
    }

    showNotice(`${count} carga(s) caducada(s) archivada(s) de la mesa`);
  };

  const handleDeleteBrokerOrder = async (order) => {
    if (order.cargo_source === 'charterer_portal' || !order.isPrivateOrder) {
      showNotice('Las cargas de cargadores directos no se pueden eliminar de la base de datos, solo archivar/ocultar.', 'warning');
      return;
    }
    const ok = await confirmApp({
      title: 'Eliminar orden privada',
      message: `¿Seguro que deseas eliminar la orden privada "${order.polName} → ${order.podName}"?`,
      confirmText: 'Eliminar',
      variant: 'danger'
    });
    if (!ok) return;

    const targetId = String(order.id);

    // 1. Borrar de caché local y de lista de archivadas si estuviera
    deleteLocalBrokerOrder(brokerUserId, targetId);
    removeBrokerArchivedCargoId(targetId, brokerUserId);
    setArchivedCargoIds((prev) => prev.filter((id) => id !== targetId));

    if (selectedCargo?.id === order.id) {
      const remaining = combinedCargoes.filter((c) => String(c.id) !== targetId);
      if (remaining.length > 0) {
        handleSelectCargo(remaining[0], true);
      } else {
        handleClearSelectedCargo();
      }
    }
    setBrokerOrders((prev) => prev.filter((o) => String(o.id) !== targetId));

    // 2. Borrar de Neon PostgreSQL vía DataBridge
    try {
      await deleteBrokerPrivateOrder(order.id, brokerUserId);
    } catch (remoteErr) {
      console.warn('[BrokerDesk] Remote Neon private order delete notice:', remoteErr.message);
    }

    await loadBrokerOrdersData();
    showNotice(`Orden privada "${order.polName} → ${order.podName}" eliminada de Neon y Mesa`);
  };

  // Handlers para Barcos Open / Position Lists
  const handleSyncOpenFiltersWithActiveCargo = () => {
    const activeOrder = selectedCargo || brokerOrders[0] || null;
    if (!activeOrder) {
      showNotice('No hay carga activa seleccionada para sincronizar', 'info');
      return;
    }

    const cCountry = activeOrder.polCountry || activeOrder.loadCountry || resolvePortCountrySync(activeOrder.polName || activeOrder.loadPort);
    const cCorridor = activeOrder.corridor && activeOrder.corridor !== 'ALL'
      ? activeOrder.corridor
      : (cCountry ? (suggestCorridorFromCountry(cCountry) || 'MED') : 'MED');

    const qty = Number(activeOrder.cargoQtyMt ?? activeOrder.quantity_mt ?? activeOrder.quantity) || 0;
    let minD = '';
    let maxD = '';
    if (qty > 0) {
      minD = String(Math.max(1000, Math.floor(qty * 0.85)));
      maxD = String(Math.ceil(qty * 1.35));
    }

    const dFrom = activeOrder.laydaysStartAt ? String(activeOrder.laydaysStartAt).slice(0, 10) : '';
    const dTo = activeOrder.cancellingAt ? String(activeOrder.cancellingAt).slice(0, 10) : '';

    setOpenCorridor(cCorridor);
    if (cCountry) setOpenCountry(cCountry);
    if (minD) setOpenMinDwt(minD);
    if (maxD) setOpenMaxDwt(maxD);
    if (dFrom) setOpenDateFrom(dFrom);
    if (dTo) setOpenDateTo(dTo);

    loadOpenPositionsData({
      corridor: cCorridor,
      openCountry: cCountry,
      minDwt: minD,
      maxDwt: maxD,
      from: dFrom,
      to: dTo,
    });

    showNotice(`Filtros de Barcos Open sincronizados con ${activeOrder.polName || 'POL'} → ${activeOrder.podName || 'POD'}`);
  };

  const handleOpenNewOpenPositionModal = () => {
    const activeOrder = selectedCargo || brokerOrders[0] || null;
    const activeCountry = activeOrder?.polCountry || '';
    const todayIso = new Date().toISOString().slice(0, 10);
    setOpenPositionFormData({
      id: null,
      vessel_name: '',
      imo: '',
      dwt: '',
      vessel_type: 'General Cargo',
      open_port: activeOrder?.polName || '',
      open_country: activeCountry,
      corridor: activeOrder?.corridor || 'MED',
      open_date_from: activeOrder?.laydaysStartAt ? String(activeOrder.laydaysStartAt).slice(0, 10) : todayIso,
      open_date_to: activeOrder?.cancellingAt ? String(activeOrder.cancellingAt).slice(0, 10) : '',
      shipowner_name: '',
      notes: '',
    });
    setOpenPositionModalOpen(true);
  };

  const handleSubmitOpenPosition = async (e) => {
    e.preventDefault();
    if (!openPositionFormData.vessel_name?.trim()) {
      showNotice('El nombre del buque es obligatorio', 'error');
      return;
    }
    if (!openPositionFormData.open_port?.trim()) {
      showNotice('El puerto Open es obligatorio', 'error');
      return;
    }

    try {
      const openCountry = openPositionFormData.open_country?.trim()
        ? openPositionFormData.open_country.trim().slice(0, 2).toUpperCase()
        : resolvePortCountrySync(openPositionFormData.open_port);
      const corridorVal = openPositionFormData.corridor || (openCountry ? (suggestCorridorFromCountry(openCountry) || 'MED') : 'MED');

      const todayIso = new Date().toISOString().slice(0, 10);
      const dateFrom = openPositionFormData.open_date_from ? String(openPositionFormData.open_date_from).trim() : todayIso;

      const posData = {
        ...openPositionFormData,
        open_country: openCountry,
        openCountry,
        corridor: corridorVal,
        open_date_from: dateFrom,
        openDateFrom: dateFrom,
        imo_number: openPositionFormData.imo ? String(openPositionFormData.imo).replace(/\D/g, '') : '',
        owner_name: openPositionFormData.shipowner_name || '',
        brokerUserId,
      };

      let saved = null;
      let savedInNeon = false;

      // 1. Intentar PRIMERO guardar en Neon PostgreSQL
      try {
        const remoteRes = await createBrokerOpenPosition(posData);
        const remotePos = remoteRes?.position || remoteRes?.data || remoteRes;
        const realId = remotePos?.id || (remoteRes?.id ? remoteRes.id : null);
        saved = saveLocalBrokerOpenPosition(brokerUserId, { ...posData, id: realId || undefined });
        savedInNeon = true;
      } catch (remoteErr) {
        console.warn('[BrokerDesk] Error guardando barco open en Neon (fallback local):', remoteErr.message);
        saved = saveLocalBrokerOpenPosition(brokerUserId, posData);
        savedInNeon = false;
      }

      await loadOpenPositionsData();
      triggerBrokerMatch();
      setOpenPositionModalOpen(false);

      if (savedInNeon) {
        showNotice(`Barco Open "${saved.vessel_name}" guardado en Neon y Mesa`);
      } else {
        showNotice(`Aviso: Barco Open "${saved.vessel_name}" guardado únicamente en local (sin conexión a Neon)`, 'warning');
      }
    } catch (err) {
      console.error('[BrokerDesk] Error saving open position:', err);
      showNotice('Error al guardar el barco open', 'error');
    }
  };

  const handleDeleteOpenPosition = async (pos) => {
    const ok = await confirmApp({
      title: 'Eliminar posición open',
      message: `¿Seguro que deseas eliminar la posición de "${pos.vessel_name || pos.vesselName}"?`,
      confirmText: 'Eliminar',
      variant: 'danger'
    });
    if (!ok) return;

    deleteLocalBrokerOpenPosition(brokerUserId, pos.id);
    setOpenPositions((prev) => prev.filter((p) => String(p.id) !== String(pos.id)));

    try {
      await deleteBrokerOpenPosition(pos.id, brokerUserId);
    } catch (remoteErr) {
      console.warn('[BrokerDesk] Remote Neon open position delete notice:', remoteErr.message);
    }

    await loadOpenPositionsData();
    triggerBrokerMatch();
    showNotice(`Posición de "${pos.vessel_name || pos.vesselName}" eliminada`);
  };

  const handleEnrichOpenPositionAis = async (pos) => {
    if (!pos || !pos.id) return;
    setEnrichingAisId(pos.id);
    try {
      const res = await enrichBrokerOpenPositionAis(pos.id, brokerUserId);
      if (res && res.position) {
        const pData = res.position;
        const updatedPos = {
          ...pos,
          ...pData,
          ais_lat: pData.ais_lat !== undefined && pData.ais_lat !== null && pData.ais_lat !== '' ? Number(pData.ais_lat) : (pData.aisLat != null ? Number(pData.aisLat) : null),
          ais_lon: pData.ais_lon !== undefined && pData.ais_lon !== null && pData.ais_lon !== '' ? Number(pData.ais_lon) : (pData.aisLon != null ? Number(pData.aisLon) : null),
          ais_speed_knots: pData.ais_speed_knots !== undefined && pData.ais_speed_knots !== null && pData.ais_speed_knots !== '' ? Number(pData.ais_speed_knots) : (pData.aisSpeedKnots != null ? Number(pData.aisSpeedKnots) : null),
          ais_heading: pData.ais_heading !== undefined && pData.ais_heading !== null && pData.ais_heading !== '' ? Number(pData.ais_heading) : (pData.aisHeading != null ? Number(pData.aisHeading) : null),
          ais_status: pData.ais_status || pData.aisStatus || null,
          ais_updated_at: pData.ais_updated_at || pData.aisUpdatedAt || new Date().toISOString(),
        };

        setOpenPositions((prev) => {
          const next = prev.map((p) => (String(p.id) === String(pos.id) ? updatedPos : p));
          try {
            const storage = typeof window !== 'undefined' && window.localStorage ? window.localStorage : (typeof globalThis !== 'undefined' ? globalThis.localStorage : null);
            if (storage) {
              storage.setItem(`seacharter_broker_open_positions_${brokerUserId}`, JSON.stringify(next));
            }
          } catch (_) {}
          return next;
        });

        const isLive = res.source === 'live' || res.cached === false;
        const sourceNotice = isLive ? 'AIS actualizado en vivo' : 'AIS actualizado desde caché';
        showNotice(`${sourceNotice} (${updatedPos.vessel_name || updatedPos.vesselName || 'Buque'})`, 'success');
      } else if (res?.code === 'AIS_NOT_FOUND' || res?.status === 'AIS_NOT_FOUND' || res?.error === 'AIS_NOT_FOUND' || res?.found === false) {
        showNotice(`Sin señal AIS reciente para "${pos.vessel_name || pos.vesselName || 'Buque'}"`, 'info');
      } else if (res?.error) {
        showNotice(`Aviso AIS: ${res.error}`, 'info');
      } else {
        showNotice(`Consulta AIS completada para "${pos.vessel_name || pos.vesselName || 'Buque'}"`, 'info');
      }
    } catch (err) {
      console.warn('[BrokerDesk] Error enriching open position AIS:', err);
      if (err.message && err.message.includes('AIS_NOT_FOUND')) {
        showNotice(`Sin señal AIS reciente para "${pos.vessel_name || pos.vesselName || 'Buque'}"`, 'info');
      } else {
        showNotice(`Aviso AIS: ${err.message || 'No se pudo consultar el servicio AIS'}`, 'info');
      }
    } finally {
      setEnrichingAisId(null);
    }
  };

  const handleSubmitImportPositionList = async (e) => {
    e.preventDefault();
    if (!rawPositionListText.trim()) {
      showNotice('Pega al menos una línea de Position List para importar', 'error');
      return;
    }

    setIsImportingPositionList(true);
    let savedInNeon = false;
    let importedCount = 0;

    try {
      // 1. Enviar primero a Neon con rawText para que DataBridge ejecute su parser y matching con vessels_master
      const remoteRes = await createBrokerOpenPosition({
        brokerUserId,
        broker_user_id: brokerUserId,
        rawText: rawPositionListText,
      });

      const remotePositions = remoteRes?.positions || (Array.isArray(remoteRes) ? remoteRes : (remoteRes?.data || []));
      if (Array.isArray(remotePositions) && remotePositions.length > 0) {
        remotePositions.forEach((rp) => saveLocalBrokerOpenPosition(brokerUserId, rp));
        importedCount = remotePositions.length;
      } else {
        const parsed = parsePositionListText(rawPositionListText);
        parsed.forEach((p) => saveLocalBrokerOpenPosition(brokerUserId, p));
        importedCount = parsed.length;
      }
      savedInNeon = true;
    } catch (remoteErr) {
      console.warn('[BrokerDesk] Error importando en Neon (fallback local):', remoteErr.message);
      const parsed = parsePositionListText(rawPositionListText);
      if (parsed && parsed.length > 0) {
        parsed.forEach((p) => saveLocalBrokerOpenPosition(brokerUserId, p));
        importedCount = parsed.length;
      }
      savedInNeon = false;
    } finally {
      setIsImportingPositionList(false);
    }

    await loadOpenPositionsData();
    triggerBrokerMatch();
    setRawPositionListText('');
    setImportPositionListModalOpen(false);

    if (savedInNeon) {
      showNotice(`Lote importado con éxito: ${importedCount} buque(s) incorporado(s) en Neon y Mesa`);
    } else {
      showNotice(`Aviso: Lote importado únicamente en local (${importedCount} buques, sin conexión a Neon)`, 'warning');
    }
  };

  // Helper para comparar buques por IMO normalizado o nombre en mayúsculas
  const normalizeImo = (val) => {
    if (!val) return '';
    const digits = String(val).replace(/\D/g, '');
    return digits || '';
  };

  const normalizeVesselName = (name) => {
    if (!name) return '';
    return String(name)
      .trim()
      .toUpperCase()
      .replace(/^(M\/V|MV|M\/T|MT|S\/S|SS)\s+/i, '')
      .replace(/\s+/g, ' ');
  };

  const isSameVessel = (v1, v2) => {
    if (!v1 || !v2) return false;
    const imo1 = normalizeImo(v1.imo || v1.vessel_imo || v1.vesselImo || v1.imo_number);
    const imo2 = normalizeImo(v2.imo || v2.vessel_imo || v2.vesselImo || v2.imo_number);
    if (imo1 && imo2) {
      return imo1 === imo2;
    }
    const name1 = normalizeVesselName(v1.name || v1.vessel_name || v1.vesselName);
    const name2 = normalizeVesselName(v2.name || v2.vessel_name || v2.vesselName);
    return Boolean(name1 && name2 && name1 === name2);
  };

  // Orden activa y POL para cómputo de lastre hacia Barcos Open
  const activeOrderForOpen = selectedCargo || brokerOrders[0] || null;
  const activeOrderPolName = activeOrderForOpen?.polName || activeOrderForOpen?.loadPort || activeOrderForOpen?.load_port || '';
  const activeOrderPolCoords = useMemo(() => {
    if (activeOrderForOpen && activeOrderForOpen.polLat != null && activeOrderForOpen.polLon != null) {
      return { lat: Number(activeOrderForOpen.polLat), lon: Number(activeOrderForOpen.polLon), name: activeOrderPolName };
    }
    return resolvePortCoordinates(activeOrderPolName);
  }, [activeOrderForOpen, activeOrderPolName]);

  const handleSimulateWithOpenPosition = (pos) => {
    const active = selectedCargo || brokerOrders[0] || null;
    const vName = pos.vessel_name || pos.vesselName || 'TBN';
    const vImo = pos.imo || '';
    const vDwt = pos.dwt || 0;
    const ballastEstimate = computeBallastEstimateToPol(pos, activeOrderPolCoords);
    const ballastDist = ballastEstimate?.distanceNm
      || (pos.ais_distance_nm != null ? Number(pos.ais_distance_nm) : undefined)
      || (pos.distance_nm != null ? Number(pos.distance_nm) : undefined);
    const ballastSpeed = (pos.ballast_speed != null && Number(pos.ballast_speed) > 0)
      ? Number(pos.ballast_speed)
      : ((pos.spd_ballast != null && Number(pos.spd_ballast) > 0)
        ? Number(pos.spd_ballast)
        : ((pos.speed_ballast != null && Number(pos.speed_ballast) > 0)
          ? Number(pos.speed_ballast)
          : ((pos.ais_speed_knots != null && Number(pos.ais_speed_knots) > 5)
            ? Number(pos.ais_speed_knots)
            : 11.5)));

    handleSimularViaje({
      vessel_name: vName,
      vesselName: vName,
      imo: vImo,
      dwt: vDwt,
      vessel_type: pos.vessel_type || pos.vesselType || 'General Cargo',
      load_port: active?.polName || active?.loadPort || pos.open_port || '1 SP Med',
      discharge_port: active?.podName || active?.dischargePort || '1 SP Spain Med',
      cargo_type: active?.cargoProduct || active?.cargoType || 'Dry Bulk',
      quantity_mt: active?.cargoQtyMt || active?.quantity || (vDwt ? Math.min(vDwt * 0.95, 12000) : 5000),
      load_rate_mt_day: active?.loadRateMtDay || '',
      discharge_rate_mt_day: active?.dischargeRateMtDay || '',
      laytime_pol: active?.laytimePol || 'SHINC',
      laytime_pod: active?.laytimePod || 'SHINC',
      commission_pct: active?.commissionPct || 1.25,
      freight_rate_usd: active?.freightTarget || '',
      ballast_distance_nm: ballastDist,
      ballast_speed_knots: ballastSpeed,
      ballast_port_name: pos.open_port || '',
      ballast_vessel_label: vName,
      ballast_origin: pos.open_port || '',
      ballast_lat: pos.ais_lat != null ? Number(pos.ais_lat) : undefined,
      ballast_lng: pos.ais_lon != null ? Number(pos.ais_lon) : (pos.ais_lng != null ? Number(pos.ais_lng) : undefined),
    });

    showNotice(`Simulando viaje con ${vName} (${vDwt ? `${Number(vDwt).toLocaleString()} DWT` : 'DWT N/D'}) en Calculadora`);
  };

  // Filtrado reactivo de Barcos Open
  const filteredOpenPositions = useMemo(() => {
    return openPositions.filter((p) => {
      if (openCorridor !== 'ALL' && p.corridor && p.corridor !== openCorridor) return false;
      if (openCountry && p.open_country && !p.open_country.toUpperCase().includes(openCountry.toUpperCase())) return false;
      if (openMinDwt && Number(p.dwt) < Number(openMinDwt)) return false;
      if (openMaxDwt && Number(p.dwt) > Number(openMaxDwt)) return false;

      // Filtro de fechas open
      if (openDateFrom) {
        const rawDateTo = p.open_date_to || p.open_date_from || '';
        const pDateTo = rawDateTo ? String(rawDateTo).slice(0, 10) : '';
        if (pDateTo && pDateTo < openDateFrom) return false;
      }
      if (openDateTo) {
        const rawDateFrom = p.open_date_from || p.open_date_to || '';
        const pDateFrom = rawDateFrom ? String(rawDateFrom).slice(0, 10) : '';
        if (pDateFrom && pDateFrom > openDateTo) return false;
      }

      if (openSearchQuery) {
        const q = openSearchQuery.toLowerCase();
        const haystack = `${p.vessel_name || ''} ${p.open_port || ''} ${p.shipowner_name || ''} ${p.notes || ''}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [openPositions, openCorridor, openCountry, openMinDwt, openMaxDwt, openDateFrom, openDateTo, openSearchQuery]);

  // Action: Simular Viaje (Loads into Estimator, resolves real DataBridge ports, triggers route & Cerebro.ia)
  const handleSimularViaje = async (targetData = {}) => {
    // 1. Cambia primero a la pestaña del estimador mediante window.switchTab('estimator')
    if (typeof window !== 'undefined' && typeof window.switchTab === 'function') {
      window.switchTab('estimator');
    }

    // 2. Esperar al siguiente ciclo de render (requestAnimationFrame) para asegurar montaje y visibilidad
    await new Promise((resolve) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => resolve());
      } else {
        setTimeout(resolve, 50);
      }
    });

    if (typeof document === 'undefined') return;

    // Activar Modo Técnico para dejar el formulario operativo visible mientras se hidrata
    if (typeof window !== 'undefined' && typeof window.setCalculatorMode === 'function') {
      window.setCalculatorMode('tech');
    } else {
      const btnTech = document.getElementById('btn-mode-tech');
      if (btnTech) btnTech.click();
    }

    const activeFixture = fixtures.find((f) => !['FIXED', 'FAILED'].includes(f.status));

    // Prioridad: 1. targetData -> 2. selectedCargo -> 3. primer fixture activo
    const rawPol = targetData.load_port || targetData.loadPort || targetData.polName
      || selectedCargo?.polName || selectedCargo?.loadPort || selectedCargo?.load_port
      || activeFixture?.load_port || activeFixture?.loadPort || '';

    const rawPod = targetData.discharge_port || targetData.dischargePort || targetData.podName
      || selectedCargo?.podName || selectedCargo?.dischargePort || selectedCargo?.discharge_port
      || activeFixture?.discharge_port || activeFixture?.dischargePort || '';

    const pol = String(rawPol || '').trim();
    const pod = String(rawPod || '').trim();

    const rawQty = targetData.quantity_mt ?? targetData.quantityMt ?? targetData.cargoQtyMt ?? targetData.quantity
      ?? selectedCargo?.cargoQtyMt ?? selectedCargo?.quantityMt ?? selectedCargo?.quantity ?? selectedCargo?.quantity_mt
      ?? activeFixture?.quantity_mt
      ?? '';
    const qty = rawQty !== '' ? Number(rawQty) : '';

    const rawCargoProd = targetData.cargo_type || targetData.cargoType || targetData.cargoProduct
      || selectedCargo?.cargoProduct || selectedCargo?.cargoType || selectedCargo?.cargo_type
      || activeFixture?.cargo_type || '';
    const cargoProd = String(rawCargoProd || '').trim();

    // Prioridad ritmos y laytime: 1. targetData -> 2. selectedCargo -> 3. primer fixture activo (incluyendo respaldo en notes)
    const rawLoadRate = targetData.load_rate_mt_day ?? targetData.loadRateMtDay ?? targetData.rateLoad ?? targetData.rate_load
      ?? selectedCargo?.loadRateMtDay ?? selectedCargo?.load_rate_mt_day ?? selectedCargo?.rateLoad
      ?? activeFixture?.load_rate_mt_day ?? activeFixture?.loadRateMtDay ?? '';
    let resolvedLoadRate = rawLoadRate !== '' && !isNaN(Number(rawLoadRate)) && Number(rawLoadRate) > 0 ? Number(rawLoadRate) : '';

    const rawDischargeRate = targetData.discharge_rate_mt_day ?? targetData.dischargeRateMtDay ?? targetData.rateDisch ?? targetData.rate_disch
      ?? selectedCargo?.dischargeRateMtDay ?? selectedCargo?.discharge_rate_mt_day ?? selectedCargo?.rateDisch
      ?? activeFixture?.discharge_rate_mt_day ?? activeFixture?.dischargeRateMtDay ?? '';
    let resolvedDischargeRate = rawDischargeRate !== '' && !isNaN(Number(rawDischargeRate)) && Number(rawDischargeRate) > 0 ? Number(rawDischargeRate) : '';

    let resolvedLaytimePol = targetData.laytime_pol || targetData.laytimePol
      || selectedCargo?.laytimePol || selectedCargo?.laytime_pol
      || activeFixture?.laytime_pol || activeFixture?.laytimePol || '';

    let resolvedLaytimePod = targetData.laytime_pod || targetData.laytimePod
      || selectedCargo?.laytimePod || selectedCargo?.laytime_pod
      || activeFixture?.laytime_pod || activeFixture?.laytimePod || '';

    if ((!resolvedLoadRate || !resolvedDischargeRate) && activeFixture?.notes) {
      const match = activeFixture.notes.match(/\[LAYTIME:\s*([\d.,]+|-)?\s*(?:MT\/D)?\s*([A-Z\s]+)?\s*LOAD\s*\/\s*([\d.,]+|-)?\s*(?:MT\/D)?\s*([A-Z\s]+)?\s*DISCH\]/i);
      if (match) {
        if (!resolvedLoadRate && match[1] && match[1] !== '-') resolvedLoadRate = Number(match[1].replace(/,/g, '')) || '';
        if (!resolvedLaytimePol && match[2]) resolvedLaytimePol = match[2].trim().toUpperCase();
        if (!resolvedDischargeRate && match[3] && match[3] !== '-') resolvedDischargeRate = Number(match[3].replace(/,/g, '')) || '';
        if (!resolvedLaytimePod && match[4]) resolvedLaytimePod = match[4].trim().toUpperCase();
      }
    }
    if (!resolvedLaytimePol) resolvedLaytimePol = 'SHINC';
    if (!resolvedLaytimePod) resolvedLaytimePod = 'SHINC';

    const comm = targetData.commission_pct ?? targetData.commissionPct
      ?? selectedCargo?.commissionPct ?? selectedCargo?.commission_pct
      ?? activeFixture?.commission_pct ?? activeFixture?.commissionPct
      ?? 1.25;

    const rawTargetFreight = targetData.freight_rate_usd ?? targetData.freightRate ?? targetData.targetFreight
      ?? selectedCargo?.freightTarget ?? selectedCargo?.targetFreight
      ?? activeFixture?.freight_rate_usd
      ?? '';
    const targetFreight = rawTargetFreight !== '' ? Number(rawTargetFreight) : '';

    const rawVesselName = targetData.vessel_name || targetData.vesselName
      || selectedCargo?.vesselName || selectedCargo?.vessel_name
      || activeFixture?.vessel_name || activeFixture?.vesselName || '';
    const vesselName = String(rawVesselName || '').trim();

    const rawImo = targetData.imo || targetData.imoNumber || selectedCargo?.imoNumber || selectedCargo?.imo || activeFixture?.imo || '';
    const imoNumber = String(rawImo || '').replace(/\D/g, '');

    const rawDwt = targetData.dwt || targetData.vesselDwt || selectedCargo?.dwt || activeFixture?.dwt || '';
    const initialDwt = rawDwt !== '' ? Number(rawDwt) : 0;

    // Helper para disparar eventos input y change con bubbles: true
    const dispatchInputAndChange = (el) => {
      if (!el) return;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };

    // Helper para limpiar el nombre del puerto para la búsqueda (ej. "BEJAIA (DZ)" -> "Bejaia", "Aveiro (PT)" -> "Aveiro")
    const cleanPortSearchName = (p) => {
      const cleaned = String(p || '')
        .replace(/\s*\([A-Za-z]{2,3}\)\s*$/g, '')
        .replace(/\s*\([^)]*\)/g, '')
        .trim();
      if (!cleaned) return '';
      return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    };

    // Helper para extraer código ISO de país (ej. "BEJAIA (DZ)" -> "DZ")
    const extractCountryCode = (portStr, fallbackCountry) => {
      if (fallbackCountry && String(fallbackCountry).trim()) {
        return String(fallbackCountry).trim().slice(0, 2).toUpperCase();
      }
      const match = String(portStr || '').match(/\(([A-Za-z]{2})\)/);
      return match ? match[1].toUpperCase() : '';
    };

    const polClean = cleanPortSearchName(pol);
    const podClean = cleanPortSearchName(pod);
    const polCountryCode = extractCountryCode(rawPol || pol, targetData.polCountry || selectedCargo?.polCountry);
    const podCountryCode = extractCountryCode(rawPod || pod, targetData.podCountry || selectedCargo?.podCountry);

    const removePortWarning = (inputId) => {
      const warning = document.getElementById(`${inputId}-nlp-port-warning`);
      if (warning) warning.remove();
      const input = document.getElementById(inputId);
      if (input) {
        input.classList.remove('border-amber-400', 'bg-amber-50');
        input.removeAttribute('aria-invalid');
      }
    };

    const resolvePortCandidate = (query) => {
      if (!query) return null;
      const norm = normalizePortText(query);
      if (!norm) return null;

      // 1. Catálogo PORT_DB de index.html si está disponible
      if (typeof window !== 'undefined' && window.PORT_DB) {
        for (const [key, data] of Object.entries(window.PORT_DB)) {
          const normKey = normalizePortText(key);
          if (normKey === norm || normKey.includes(norm) || norm.includes(normKey)) {
            return {
              label: key,
              placeName: String(key).replace(/\s*\([A-Za-z]{2,3}\)\s*$/, '').trim(),
              countryCode: data.countryCode || '',
              lat: Number(data.lat),
              lon: Number(data.lon),
              unlocode: data.unlocode || '',
              maxDraft: Number(data.maxOperationalDraftMeters) || 12.0,
              ...data,
            };
          }
        }
      }

      // 2. PORT_INTELLIGENCE_DB de index.html
      if (typeof window !== 'undefined' && window.PORT_INTELLIGENCE_DB) {
        for (const key of Object.keys(window.PORT_INTELLIGENCE_DB)) {
          const normKey = normalizePortText(key);
          if (normKey === norm || normKey.includes(norm) || norm.includes(normKey)) {
            const baseName = normKey.split(' ')[0];
            const match = KNOWN_PORT_MAP[norm] || KNOWN_PORT_MAP[baseName];
            if (match) return { ...match, label: key };
            return {
              label: key,
              name: key,
              unlocode: '',
              maxDraft: 12.0,
              ...window.PORT_INTELLIGENCE_DB[key]
            };
          }
        }
      }

      // 3. Catálogo de respaldo común
      for (const [key, item] of Object.entries(KNOWN_PORT_MAP)) {
        if (norm === key || norm.includes(key) || key.includes(norm)) {
          return item;
        }
      }

      return null;
    };

    // Pre-resolución de puertos candidatos para poblar PORT_DB y estado global
    const resolvedPol = resolvePortCandidate(polClean || pol);
    const polLabel = resolvedPol?.label || pol;
    const resolvedPod = resolvePortCandidate(podClean || pod);
    const podLabel = resolvedPod?.label || pod;

    // Poblar PORT_DB inmediatamente para ambos puertos
    if (typeof window !== 'undefined' && window.PORT_DB) {
      if (resolvedPol && Number.isFinite(resolvedPol.lat)) {
        window.PORT_DB[polLabel] = {
          ...(window.PORT_DB[polLabel] || {}),
          lat: resolvedPol.lat,
          lon: resolvedPol.lon,
          countryCode: resolvedPol.countryCode || polCountryCode || '',
          unlocode: resolvedPol.unlocode || '',
          maxOperationalDraftMeters: resolvedPol.maxDraft || 12.0,
        };
      }
      if (resolvedPod && Number.isFinite(resolvedPod.lat)) {
        window.PORT_DB[podLabel] = {
          ...(window.PORT_DB[podLabel] || {}),
          lat: resolvedPod.lat,
          lon: resolvedPod.lon,
          countryCode: resolvedPod.countryCode || podCountryCode || '',
          unlocode: resolvedPod.unlocode || '',
          maxOperationalDraftMeters: resolvedPod.maxDraft || 14.5,
        };
      }
    }

    // Inicializar estado global de la ruta en State y SeaCharterStore simultáneamente
    if (typeof window !== 'undefined') {
      const polCoords = resolvedPol && Number.isFinite(resolvedPol.lat) ? { lat: resolvedPol.lat, lon: resolvedPol.lon } : null;
      const podCoords = resolvedPod && Number.isFinite(resolvedPod.lat) ? { lat: resolvedPod.lat, lon: resolvedPod.lon } : null;
      if (window.State) {
        window.State.pol = polLabel;
        window.State.pod = podLabel;
        if (polCoords) {
          window.State.polCoordinates = polCoords;
          window.State.pol_coordinates = polCoords;
        }
        if (podCoords) {
          window.State.podCoordinates = podCoords;
          window.State.pod_coordinates = podCoords;
        }
      }
      if (window.SeaCharterStore?.set) {
        window.SeaCharterStore.set({
          pol: polLabel,
          pod: podLabel,
          polCoordinates: polCoords,
          podCoordinates: podCoords,
          pol_coordinates: polCoords,
          pod_coordinates: podCoords,
        });
      }
      if (window.GlobalStore) {
        window.GlobalStore.pol = polLabel;
        window.GlobalStore.pod = podLabel;
        if (polCoords) window.GlobalStore.polCoordinates = polCoords;
        if (podCoords) window.GlobalStore.podCoordinates = podCoords;
      }
    }

    // Helper para seleccionar un puerto mediante búsqueda limpia, clic real en el desplegable y cierre garantizado
    const selectPortByRealClick = async (inputId, portName, countryCode) => {
      if (!portName || typeof document === 'undefined') return null;
      const input = document.getElementById(inputId);
      if (!input) return null;

      // 1. Limpiar nombre quitando códigos entre paréntesis (ej. "BEJAIA (DZ)" -> "Bejaia")
      const cleanName = cleanPortSearchName(portName);
      if (!cleanName) return null;
      const country = countryCode ? String(countryCode).trim().toUpperCase() : '';

      // Vincular autocompletado si aún no estaba vinculado
      if (typeof window !== 'undefined' && typeof window.bindUniversalPortAutocomplete === 'function') {
        window.bindUniversalPortAutocomplete(input);
      }

      // Fijar valor limpio en input, enfocar y disparar evento input para abrir la búsqueda real del catálogo
      input.value = cleanName;
      input.focus();
      input.dispatchEvent(new Event('input', { bubbles: true }));

      // Si existe la función directa de búsqueda, llamarla de inmediato para no esperar el timer debounce
      if (typeof window !== 'undefined' && typeof window.runUniversalPortSearch === 'function') {
        try {
          await window.runUniversalPortSearch(input);
        } catch (_) {}
      }

      // 2. Esperar con polling corto a que el desplegable pinte al menos una sugerencia clicable real
      const startTime = Date.now();
      const timeoutMs = 3000;
      let clicked = false;

      while (Date.now() - startTime < timeoutMs) {
        const anchor = input.closest('.port-autocomplete-anchor');
        const menu = anchor?.querySelector('.port-autocomplete-menu');
        const options = menu ? Array.from(menu.querySelectorAll('.port-autocomplete-option')) : [];

        if (options.length > 0) {
          // 3. Buscar ítem que coincida con countryCode o cleanName, o el primero válido y hacer click real
          let targetOption = options[0];
          if (country) {
            const countryMatch = options.find((opt) => {
              const cSpan = opt.querySelector('.port-autocomplete-country');
              return cSpan && cSpan.textContent.trim().toUpperCase() === country;
            });
            if (countryMatch) targetOption = countryMatch;
          }
          targetOption.click();
          clicked = true;
          break;
        }

        await new Promise((r) => setTimeout(r, 80));
      }

      // Fallback si la búsqueda externa no devolvió opciones a tiempo (e.g. en tests o sin red)
      if (!clicked) {
        if (typeof window !== 'undefined' && typeof window.selectFirstWpiAutocompleteMatch === 'function') {
          try {
            await window.selectFirstWpiAutocompleteMatch(input, cleanName);
            clicked = true;
          } catch (_) {}
        }
        if (!clicked) {
          const fallback = resolvePortCandidate(cleanName) || resolvePortCandidate(portName);
          if (fallback && typeof window !== 'undefined' && typeof window.selectUniversalPortSuggestion === 'function') {
            window.selectUniversalPortSuggestion(input, fallback);
          } else if (fallback) {
            input.value = fallback.label;
            input.dataset.selectedPortLabel = fallback.label;
            input.dataset.selectedLatitude = String(fallback.lat);
            input.dataset.selectedLongitude = String(fallback.lon);
            if (fallback.countryCode) input.dataset.selectedCountryCode = fallback.countryCode;
            if (fallback.unlocode) input.dataset.selectedPortUnlocode = fallback.unlocode;
            if (fallback.maxDraft) input.dataset.selectedPortDraft = String(fallback.maxDraft);
            input.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }
      }

      // 4. Garantía final: cerrar y ocultar explícitamente el desplegable y hacer blur (jamás dejar "Buscando puertos...")
      if (typeof window !== 'undefined') {
        if (typeof window.closePortAutocomplete === 'function') {
          window.closePortAutocomplete(input);
        }
        if (typeof window.setPortSearchState === 'function') {
          window.setPortSearchState(input, false);
        }
      }
      const anchor = input.closest('.port-autocomplete-anchor');
      const menu = anchor?.querySelector('.port-autocomplete-menu');
      if (menu) menu.hidden = true;
      input.blur();

      removePortWarning(inputId);
      return input.dataset.selectedPortLabel || input.value;
    };

    // A. Seleccionar POL mediante búsqueda limpia + clic real en el desplegable
    await selectPortByRealClick('port-pol', rawPol || pol, polCountryCode);

    // B. Seleccionar POD mediante búsqueda limpia + clic real en el desplegable (en secuencia tras POL)
    await selectPortByRealClick('port-pod', rawPod || pod, podCountryCode);

    // Sincronizar inputs de mapa y etiquetas de cabecera sin volver a disparar 'input' sobre port-pol/port-pod
    const polInput = document.getElementById('port-pol');
    const podInput = document.getElementById('port-pod');
    const mapPolInput = document.getElementById('map-port-pol');
    const mapPodInput = document.getElementById('map-port-pod');
    const syncPolLabel = document.getElementById('sync-pol-label');
    const syncPodLabel = document.getElementById('sync-pod-label');

    if (mapPolInput && polInput) {
      mapPolInput.value = polInput.value;
      if (polInput.dataset.selectedPortLabel) mapPolInput.dataset.selectedPortLabel = polInput.dataset.selectedPortLabel;
      if (polInput.dataset.selectedLatitude) mapPolInput.dataset.selectedLatitude = polInput.dataset.selectedLatitude;
      if (polInput.dataset.selectedLongitude) mapPolInput.dataset.selectedLongitude = polInput.dataset.selectedLongitude;
      if (polInput.dataset.selectedCountryCode) mapPolInput.dataset.selectedCountryCode = polInput.dataset.selectedCountryCode;
      if (polInput.dataset.selectedPortUnlocode) mapPolInput.dataset.selectedPortUnlocode = polInput.dataset.selectedPortUnlocode;
      if (polInput.dataset.selectedPortDraft) mapPolInput.dataset.selectedPortDraft = polInput.dataset.selectedPortDraft;
      mapPolInput.dispatchEvent(new Event('change', { bubbles: true }));
      removePortWarning('map-port-pol');
    }
    if (mapPodInput && podInput) {
      mapPodInput.value = podInput.value;
      if (podInput.dataset.selectedPortLabel) mapPodInput.dataset.selectedPortLabel = podInput.dataset.selectedPortLabel;
      if (podInput.dataset.selectedLatitude) mapPodInput.dataset.selectedLatitude = podInput.dataset.selectedLatitude;
      if (podInput.dataset.selectedLongitude) mapPodInput.dataset.selectedLongitude = podInput.dataset.selectedLongitude;
      if (podInput.dataset.selectedCountryCode) mapPodInput.dataset.selectedCountryCode = podInput.dataset.selectedCountryCode;
      if (podInput.dataset.selectedPortUnlocode) mapPodInput.dataset.selectedPortUnlocode = podInput.dataset.selectedPortUnlocode;
      if (podInput.dataset.selectedPortDraft) mapPodInput.dataset.selectedPortDraft = podInput.dataset.selectedPortDraft;
      mapPodInput.dispatchEvent(new Event('change', { bubbles: true }));
      removePortWarning('map-port-pod');
    }
    if (syncPolLabel && polInput) syncPolLabel.textContent = polInput.value;
    if (syncPodLabel && podInput) syncPodLabel.textContent = podInput.value;

    const finalPolLabel = polInput?.value || polLabel;
    const finalPodLabel = podInput?.value || podLabel;

    if (typeof window !== 'undefined') {
      if (typeof window.syncSelectedRoutePort === 'function') {
        window.syncSelectedRoutePort('POL', finalPolLabel);
        window.syncSelectedRoutePort('POD', finalPodLabel);
      }
      if (typeof window.syncGlobalStateToForms === 'function') {
        window.syncGlobalStateToForms();
      }
      window.dispatchEvent(new CustomEvent('route:port-coordinates-updated', {
        detail: {
          role: 'POL',
          portName: finalPolLabel,
          coordinates: { lat: Number(polInput?.dataset.selectedLatitude), lon: Number(polInput?.dataset.selectedLongitude) }
        }
      }));
      window.dispatchEvent(new CustomEvent('route:port-coordinates-updated', {
        detail: {
          role: 'POD',
          portName: finalPodLabel,
          coordinates: { lat: Number(podInput?.dataset.selectedLatitude), lon: Number(podInput?.dataset.selectedLongitude) }
        }
      }));
      window.dispatchEvent(new CustomEvent('port:suggestion-selected', {
        detail: { role: 'POL', inputId: 'port-pol', label: finalPolLabel }
      }));
      window.dispatchEvent(new CustomEvent('port:suggestion-selected', {
        detail: { role: 'POD', inputId: 'port-pod', label: finalPodLabel }
      }));
    }

    // C. Rellenar cantidad (MT) en cargo-qty
    const qtyInput = document.getElementById('cargo-qty');
    if (qtyInput && qty) {
      qtyInput.value = String(qty);
      dispatchInputAndChange(qtyInput);
    }

    // D. Rellenar producto específico y categoría (evitando que quede en "Selecciona una mercancía")
    const cargoInput = document.getElementById('cargo-product');
    const cargoTypeInput = document.getElementById('cargo-type');
    const cargoTypeManual = document.getElementById('cargo-type-manual');

    // Mapeo exhaustivo de mercancía a categoría y producto oficial de la taxonomía marítima
    const mapCargoToDictionary = (prod) => {
      const p = String(prod || '').trim();
      if (!p) return { category: 'Minerales y Construcción', product: 'Clínker' };
      const lower = p.toLowerCase();
      if (lower.includes('clinker') || lower.includes('clínker')) {
        return { category: 'Minerales y Construcción', product: 'Clínker' };
      }
      if (lower.includes('cemento') || lower.includes('cement')) {
        if (lower.includes('bag') || lower.includes('saco') || lower.includes('jumbo') || lower.includes('ensacado')) {
          return { category: 'Carga Unitizada / Envasada', product: 'Big Bags (Minerales/Cemento)' };
        }
        return { category: 'Minerales y Construcción', product: 'Cemento a granel' };
      }
      if (lower.includes('yeso') || lower.includes('gypsum')) {
        return { category: 'Minerales y Construcción', product: 'Yeso' };
      }
      if (lower.includes('biomasa') || lower.includes('grignon') || lower.includes('pellet') || lower.includes('astilla')) {
        return { category: 'Biomasa y Combustibles Sólidos', product: 'Biomasa (Grignon, Astillas, Pellets)' };
      }
      if (lower.includes('carbon') || lower.includes('carbón') || lower.includes('coal')) {
        return { category: 'Biomasa y Combustibles Sólidos', product: 'Carbón mineral' };
      }
      if (lower.includes('bobina') || lower.includes('coil') || lower.includes('steel coil')) {
        return { category: 'Carga Siderúrgica y Metales', product: 'Bobinas de Acero (Steel Coils)' };
      }
      if (lower.includes('tubo') || lower.includes('pipe')) {
        return { category: 'Carga Siderúrgica y Metales', product: 'Tubos de Acero (Steel Pipes)' };
      }
      if (lower.includes('hierro') || lower.includes('chatarra') || lower.includes('scrap') || lower.includes('metal')) {
        return { category: 'Carga Siderúrgica y Metales', product: 'Hierro / Chatarra' };
      }
      if (lower.includes('palet') || lower.includes('pallet')) {
        return { category: 'Carga Unitizada / Envasada', product: 'Carga Paletizada' };
      }
      if (lower.includes('bag') || lower.includes('saco') || lower.includes('jumbo')) {
        return { category: 'Carga Unitizada / Envasada', product: 'Big Bags (Minerales/Cemento)' };
      }
      if (lower.includes('proyecto') || lower.includes('project') || lower.includes('breakbulk') || lower.includes('pieza') || lower.includes('maquinaria')) {
        return { category: 'Carga de Proyecto (Breakbulk)', product: 'Piezas Especiales / Maquinaria' };
      }
      return { category: 'Minerales y Construcción', product: 'Clínker' };
    };

    if (cargoProd) {
      const { category: resolvedCat, product: resolvedProd } = mapCargoToDictionary(cargoProd);

      if (typeof window !== 'undefined' && typeof window.restoreCargoSelection === 'function') {
        window.restoreCargoSelection(resolvedCat, resolvedProd);
      }
      if (cargoTypeInput) {
        cargoTypeInput.value = resolvedCat;
        dispatchInputAndChange(cargoTypeInput);
      }
      if (typeof window !== 'undefined' && typeof window.populateCargoProducts === 'function') {
        window.populateCargoProducts(resolvedProd);
      }
      if (cargoInput) {
        let matchingOption = Array.from(cargoInput.options).find((opt) =>
          opt.value === resolvedProd ||
          opt.value.toLowerCase() === resolvedProd.toLowerCase() ||
          opt.value.toLowerCase().includes(resolvedProd.toLowerCase())
        );
        if (matchingOption) {
          cargoInput.value = matchingOption.value;
        } else {
          cargoInput.value = resolvedProd;
        }
        dispatchInputAndChange(cargoInput);
        if (typeof window.applySelectedCargoProduct === 'function') {
          window.applySelectedCargoProduct(true);
        }
      }
      if (cargoTypeManual) {
        cargoTypeManual.value = resolvedProd;
        dispatchInputAndChange(cargoTypeManual);
      }
    }

    // E. Inyección de Ritmos Reales (POL/POD) y Laytime en los controles oficiales del Módulo 2
    // DESPUÉS de applySelectedCargoProduct(true) para no ser sobreescritos por los defaults del producto
    // y ANTES del cálculo maestro oficial y Cerebro IA.
    const rateLoadInput = document.getElementById('rate-load');
    const rateDischInput = document.getElementById('rate-disch');
    const laytimePolSelect = document.getElementById('laytime-load-condition');
    const laytimePodSelect = document.getElementById('laytime-disch-condition');

    if (resolvedLoadRate && rateLoadInput) {
      if (typeof window !== 'undefined' && typeof window.setRitmoMode === 'function') {
        window.setRitmoMode('manual', 'pol', { commit: true, deferCalculations: true });
      }
      rateLoadInput.readOnly = false;
      rateLoadInput.removeAttribute('readonly');
      rateLoadInput.value = String(resolvedLoadRate);
      dispatchInputAndChange(rateLoadInput);
    }

    if (resolvedDischargeRate && rateDischInput) {
      if (typeof window !== 'undefined' && typeof window.setRitmoMode === 'function') {
        window.setRitmoMode('manual', 'pod', { commit: true, deferCalculations: true });
      }
      rateDischInput.readOnly = false;
      rateDischInput.removeAttribute('readonly');
      rateDischInput.value = String(resolvedDischargeRate);
      dispatchInputAndChange(rateDischInput);
    }

    if (laytimePolSelect && resolvedLaytimePol) {
      laytimePolSelect.value = resolvedLaytimePol;
      dispatchInputAndChange(laytimePolSelect);
      if (typeof window !== 'undefined' && typeof window.updateSection2LocalState === 'function') {
        window.updateSection2LocalState('laytime-load-condition', resolvedLaytimePol);
      }
    }

    if (laytimePodSelect && resolvedLaytimePod) {
      laytimePodSelect.value = resolvedLaytimePod;
      dispatchInputAndChange(laytimePodSelect);
      if (typeof window !== 'undefined' && typeof window.updateSection2LocalState === 'function') {
        window.updateSection2LocalState('laytime-disch-condition', resolvedLaytimePod);
      }
    }

    // Sincronizar selectores Gencon (gc-laytime-load-cond / gc-laytime-disch-cond)
    const gcLaytimePolSelect = document.getElementById('gc-laytime-load-cond');
    if (gcLaytimePolSelect && resolvedLaytimePol) {
      gcLaytimePolSelect.value = resolvedLaytimePol;
      dispatchInputAndChange(gcLaytimePolSelect);
    }
    const gcLaytimePodSelect = document.getElementById('gc-laytime-disch-cond');
    if (gcLaytimePodSelect && resolvedLaytimePod) {
      gcLaytimePodSelect.value = resolvedLaytimePod;
      dispatchInputAndChange(gcLaytimePodSelect);
    }
    if (typeof window !== 'undefined' && typeof window.syncSharedCharterTerm === 'function') {
      try {
        window.syncSharedCharterTerm('laytime-load-condition', ['gc-laytime-load-cond']);
        window.syncSharedCharterTerm('laytime-disch-condition', ['gc-laytime-disch-cond']);
      } catch (_) {}
    }

    if (typeof window !== 'undefined' && window.State) {
      if (resolvedLoadRate) {
        window.State.ritmoRealPol = Number(resolvedLoadRate);
        window.State.rateLoad = Number(resolvedLoadRate);
        window.State.ritmoMode_pol = 'manual';
        window.State.ritmoMode = 'manual';
      }
      if (resolvedDischargeRate) {
        window.State.ritmoRealPod = Number(resolvedDischargeRate);
        window.State.rateDisch = Number(resolvedDischargeRate);
        window.State.ritmoMode_pod = 'manual';
        window.State.podCalcMode = 'manual';
      }
      if (resolvedLaytimePol) window.State.laytimeLoadCondition = resolvedLaytimePol;
      if (resolvedLaytimePod) window.State.laytimeDischargeCondition = resolvedLaytimePod;
    }

    // F. Rellenar comisión de broker (default 1.25)
    const commInput = document.getElementById('brokerage-commission-pct');
    if (commInput) {
      commInput.value = String(comm);
      dispatchInputAndChange(commInput);
    }

    // F. Flete objetivo si está disponible
    if (targetFreight) {
      const freightInput = document.getElementById('freight-rate');
      if (freightInput) {
        freightInput.value = String(targetFreight);
        dispatchInputAndChange(freightInput);
      }
    }

    // G. Hidratación completa oficial de buque (DataBridge / Neon)
    const hasConcreteVessel = Boolean(
      (imoNumber && /^\d{7}$/.test(imoNumber)) ||
      (vesselName && vesselName.trim().toUpperCase() !== 'TBN')
    );

    let hydratedVessel = null;
    if (hasConcreteVessel) {
      const vesselLookupQuery = (imoNumber && /^\d{7}$/.test(imoNumber)) ? imoNumber : vesselName;
      try {
        const lookupImo = String(vesselLookupQuery || '').replace(/\D/g, '');
        const lookupUrl = lookupImo.length === 7
          ? `/api/vessel/${encodeURIComponent(lookupImo)}`
          : `/api/databridge-vessel-search`;
        let res = null;
        if (lookupImo.length === 7) {
          res = await fetch(lookupUrl);
        } else {
          res = await fetch(lookupUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ q: vesselLookupQuery })
          });
        }
        const payload = await res?.json().catch(() => ({}));
        if (payload?.success && payload?.vessel) {
          hydratedVessel = payload.vessel;
        }
      } catch (vhErr) {
        console.warn('[BrokerDesk] Aviso al buscar ficha del buque en DataBridge:', vhErr.message);
      }

      if (hydratedVessel && typeof window !== 'undefined' && typeof window.applyDataBridgeHydrationToCalculator === 'function') {
        try {
          window.applyDataBridgeHydrationToCalculator(hydratedVessel, {
            imo: hydratedVessel.imo || imoNumber,
            imo_number: hydratedVessel.imo || imoNumber,
            vessel_name: hydratedVessel.vessel_name || vesselName
          });
        } catch (_) {}
      }
    }

    // Poblar de forma explícita y exhaustiva todos los campos de ficha de buque
    const finalVesselName = hydratedVessel?.vessel_name || hydratedVessel?.vesselName || vesselName;
    if (finalVesselName) {
      const vesselNameInput = document.getElementById('nombre-buque-calculadora') || document.getElementById('vessel-name');
      if (vesselNameInput) {
        vesselNameInput.value = finalVesselName;
        dispatchInputAndChange(vesselNameInput);
      }
    }

    const finalImo = hydratedVessel?.imo || hydratedVessel?.imo_number || imoNumber;
    if (finalImo) {
      const imoInput = document.getElementById('vessel-identity-imo');
      if (imoInput) {
        imoInput.value = String(finalImo);
        dispatchInputAndChange(imoInput);
      }
    }

    const finalDwtVal = hydratedVessel?.dwt != null ? Number(hydratedVessel.dwt) : (initialDwt > 0 ? initialDwt : null);
    if (finalDwtVal && finalDwtVal > 0) {
      const dwtInput = document.getElementById('vessel-dwt');
      if (dwtInput) {
        dwtInput.value = String(finalDwtVal);
        dispatchInputAndChange(dwtInput);
      }
      const idDwtInput = document.getElementById('vessel-identity-dwt');
      if (idDwtInput) {
        idDwtInput.value = String(finalDwtVal);
        dispatchInputAndChange(idDwtInput);
      }
    }

    const finalGtVal = hydratedVessel?.gt || hydratedVessel?.gross_tonnage || targetData.gt || targetData.gross_tonnage;
    if (finalGtVal) {
      const gtInput = document.getElementById('vessel-identity-gt');
      if (gtInput) {
        gtInput.value = String(finalGtVal);
        dispatchInputAndChange(gtInput);
      }
    }

    const finalLoaVal = hydratedVessel?.loa || hydratedVessel?.loa_meters || targetData.loa || targetData.loa_meters;
    if (finalLoaVal) {
      const loaInput = document.getElementById('vessel-loa') || document.getElementById('vessel-identity-loa');
      if (loaInput) {
        loaInput.value = String(finalLoaVal);
        dispatchInputAndChange(loaInput);
      }
      const idLoaInput = document.getElementById('vessel-identity-loa');
      if (idLoaInput) {
        idLoaInput.value = String(finalLoaVal);
        dispatchInputAndChange(idLoaInput);
      }
    }

    const finalBeamVal = hydratedVessel?.beam || hydratedVessel?.beam_meters || targetData.beam || targetData.beam_meters;
    if (finalBeamVal) {
      const beamInput = document.getElementById('vessel-identity-beam');
      if (beamInput) {
        beamInput.value = String(finalBeamVal);
        dispatchInputAndChange(beamInput);
      }
    }

    const finalYearVal = hydratedVessel?.year_built || targetData.year || targetData.year_built;
    if (finalYearVal) {
      const yearInput = document.getElementById('vessel-identity-year');
      if (yearInput) {
        yearInput.value = String(finalYearVal);
        dispatchInputAndChange(yearInput);
      }
    }

    const finalDraftVal = hydratedVessel?.draft || hydratedVessel?.draft_meters || targetData.draft || targetData.draft_meters;
    if (finalDraftVal) {
      const draftInput = document.getElementById('vessel-draft');
      if (draftInput) {
        draftInput.value = String(finalDraftVal);
        dispatchInputAndChange(draftInput);
      }
    }

    // Tipo de buque real: sobrescribir cualquier valor residual previo (como CEMENT CARRIER)
    const finalVesselType = hydratedVessel?.vessel_type || hydratedVessel?.vessel_class
      || targetData.vessel_type || targetData.vesselType
      || (hasConcreteVessel ? 'General Cargo' : '');
    if (finalVesselType) {
      const specialtyInput = document.getElementById('gc-add-specialty');
      if (specialtyInput) {
        specialtyInput.value = finalVesselType;
        dispatchInputAndChange(specialtyInput);
      }
      const purposeInput = document.getElementById('gc-add-purpose');
      if (purposeInput) {
        purposeInput.value = finalVesselType;
        dispatchInputAndChange(purposeInput);
      }
      const classBadge = document.getElementById('vessel-badge');
      if (classBadge) classBadge.textContent = finalVesselType;
      const execType = document.getElementById('exec-vessel-type');
      if (execType) execType.textContent = finalVesselType;
      const displayEl = document.getElementById('cargo-vessel-class-display');
      if (displayEl) displayEl.textContent = finalVesselType;
      if (typeof window !== 'undefined' && window.State) {
        window.State.class = finalVesselType;
        window.State.vesselType = finalVesselType;
      }
    }

    // Señalizar salto desde la Mesa Broker y actualizar visibilidad de botones de retorno
    if (typeof window !== 'undefined') {
      window.lastJumpedFromBrokerDesk = true;
      if (typeof window.updateBrokerReturnButtonsVisibility === 'function') {
        window.updateBrokerReturnButtonsVisibility();
      }
    }

    // H. Ejecutar en orden: 1. Cálculo real de ruta (Módulo 1) mediante .click() real en botón de ruta (sin duplicar llamadas a runOnDemandMapRouteWorkflow)
    const routeBtn = document.getElementById('btn-map-locate-route') || document.getElementById('btn-locate-route');
    if (routeBtn) {
      routeBtn.click();
    } else if (typeof window !== 'undefined' && typeof window.runOnDemandMapRouteWorkflow === 'function') {
      try {
        await window.runOnDemandMapRouteWorkflow();
      } catch (routeErr) {
        console.warn('[BrokerDesk] Error ejecutando runOnDemandMapRouteWorkflow:', routeErr);
      }
    } else if (typeof window !== 'undefined' && typeof window.calculateVoyageRouteService === 'function') {
      try {
        await window.calculateVoyageRouteService({ pol: polClean || pol, pod: podClean || pod, geocode: true });
      } catch (svcErr) {
        console.warn('[BrokerDesk] Error en calculateVoyageRouteService:', svcErr);
      }
    }

    // Inyección de parámetros de lastre (Ballast Leg) si provienen de Matching / Barco Open
    if (targetData.ballast_distance_nm && Number(targetData.ballast_distance_nm) > 0) {
      const bDist = Number(targetData.ballast_distance_nm);
      const distBallastInput = document.getElementById('dist-ballast');
      if (distBallastInput) {
        distBallastInput.value = String(bDist);
        dispatchInputAndChange(distBallastInput);
      }
      if (typeof window !== 'undefined' && window.VoyageDraftStore?.setState) {
        window.VoyageDraftStore.setState((prev) => ({
          ...prev,
          draft: {
            ...(prev?.draft || {}),
            ballastDistanceNm: bDist,
            ballastDistanceSource: 'broker_matching'
          }
        }));
      } else if (typeof window !== 'undefined' && window.VoyageDraftStore?.getState) {
        const currentDraft = window.VoyageDraftStore.getState()?.draft || {};
        currentDraft.ballastDistanceNm = bDist;
        currentDraft.ballastDistanceSource = 'broker_matching';
      }
      if (typeof window !== 'undefined' && window.State) {
        window.State.distBallast = bDist;
      }

      if (targetData.ballast_speed_knots && Number(targetData.ballast_speed_knots) > 0) {
        const bSpeed = Number(targetData.ballast_speed_knots);
        const spdBallastInput = document.getElementById('spd-ballast');
        if (spdBallastInput) {
          spdBallastInput.value = String(bSpeed);
          dispatchInputAndChange(spdBallastInput);
        }
        if (typeof window !== 'undefined' && window.State) {
          window.State.spdBallast = bSpeed;
        }
      }

      const consBallastInput = document.getElementById('cons-ballast');
      if (consBallastInput) {
        if (targetData.cons_ballast && Number(targetData.cons_ballast) > 0) {
          consBallastInput.value = String(targetData.cons_ballast);
        } else if (typeof window !== 'undefined' && window.State?.activeVesselRealConsumptions) {
          const isFull = window.State?.navigationStrategy === 'full';
          const r = window.State.activeVesselRealConsumptions;
          const rBal = isFull ? (r.ballastFullMt ?? r.ballastEcoMt) : (r.ballastEcoMt ?? r.ballastFullMt);
          if (rBal != null) consBallastInput.value = String(rBal);
        } else {
          const consSeaVal = Number(document.getElementById('cons-sea')?.value) || 0;
          if (consSeaVal > 0) {
            consBallastInput.value = (consSeaVal * 0.88).toFixed(1);
          }
        }
        dispatchInputAndChange(consBallastInput);
      }

      // Puerto de Lastre: SOLO escribir si es un puerto real reconocido, NUNCA nombre de buque
      const portBallastInput = document.getElementById('port-ballast');
      const mapPortBallastInput = document.getElementById('map-port-ballast');
      const realBallastPort = (targetData.ballast_port_name && String(targetData.ballast_port_name).trim()) ? String(targetData.ballast_port_name).trim() : '';
      if (portBallastInput) {
        portBallastInput.value = realBallastPort;
        dispatchInputAndChange(portBallastInput);
      }
      if (mapPortBallastInput) {
        mapPortBallastInput.value = realBallastPort;
      }
      if (typeof window !== 'undefined' && window.State) {
        window.State.portBallast = realBallastPort;
      }
    } else {
      // RESETEAR LASTRE si no hay distancia de lastre para evitar arrastrar simulaciones previas
      const distBallastInput = document.getElementById('dist-ballast');
      if (distBallastInput) {
        distBallastInput.value = '0';
        dispatchInputAndChange(distBallastInput);
      }
      const consBallastInput = document.getElementById('cons-ballast');
      if (consBallastInput) {
        consBallastInput.value = '';
        dispatchInputAndChange(consBallastInput);
      }
      const portBallastInput = document.getElementById('port-ballast');
      if (portBallastInput) {
        portBallastInput.value = '';
        dispatchInputAndChange(portBallastInput);
      }
      const mapPortBallastInput = document.getElementById('map-port-ballast');
      if (mapPortBallastInput) {
        mapPortBallastInput.value = '';
      }
      if (typeof window !== 'undefined') {
        if (window.VoyageDraftStore?.setState) {
          window.VoyageDraftStore.setState((prev) => ({
            ...prev,
            draft: {
              ...(prev?.draft || {}),
              ballastDistanceNm: 0,
              ballastDistanceSource: ''
            }
          }));
        } else if (window.VoyageDraftStore?.getState) {
          const currentDraft = window.VoyageDraftStore.getState()?.draft || {};
          currentDraft.ballastDistanceNm = 0;
          currentDraft.ballastDistanceSource = '';
        }
        if (window.State) {
          window.State.distBallast = 0;
          window.State.portBallast = '';
        }
      }
    }

    // Cálculo Haversine de respaldo para asegurar distancias si aún no se han rellenado
    let effectiveDistanceNm = Number(document.getElementById('dist-laden')?.value) || 0;
    if (resolvedPol && resolvedPod && Number.isFinite(resolvedPol.lat) && Number.isFinite(resolvedPod.lat)) {
      const distInput = document.getElementById('dist-laden');
      const currentDist = Number(distInput?.value) || 0;
      if (currentDist === 0) {
        const rad = Math.PI / 180;
        const dLat = (resolvedPod.lat - resolvedPol.lat) * rad;
        const dLon = (resolvedPod.lon - resolvedPol.lon) * rad;
        const a = Math.sin(dLat / 2) ** 2 +
          Math.cos(resolvedPol.lat * rad) * Math.cos(resolvedPod.lat * rad) * Math.sin(dLon / 2) ** 2;
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const nm = Math.round(3440.065 * c);
        if (nm > 0 && distInput) {
          effectiveDistanceNm = nm;
          distInput.value = String(nm);
          dispatchInputAndChange(distInput);
          const distTotal = document.getElementById('dist-total');
          if (distTotal) {
            const ballastDist = Number(document.getElementById('dist-ballast')?.value) || 0;
            distTotal.value = String(ballastDist + nm);
          }
        }
      } else {
        effectiveDistanceNm = currentDist;
      }
    }

    // Sincronización explícita del tramo y derrota navegada para el Globo 3D
    if (resolvedPol && resolvedPod && Number.isFinite(resolvedPol.lat) && Number.isFinite(resolvedPod.lat)) {
      const finalDistNm = effectiveDistanceNm || Number(document.getElementById('dist-laden')?.value) || 972;
      const hasBallastLeg = (targetData.ballast_lat != null && targetData.ballast_lng != null);
      const realBallastPort = (targetData.ballast_port_name && String(targetData.ballast_port_name).trim()) ? String(targetData.ballast_port_name).trim() : '';
      const ballastMarkerLabel = realBallastPort || targetData.ballast_vessel_label || targetData.vessel_name || 'Posición Buque';
      // Preservar o resolver la derrota marítima real para no sobrescribir con líneas rectas de 2 puntos
      const existingStateRoutes = (typeof window !== 'undefined' && window.State?.routeGeometry?.routes) ? window.State.routeGeometry.routes : null;
      const existingBallastCoords = existingStateRoutes?.ballast?.coordinates;
      const existingLadenCoords = existingStateRoutes?.laden?.coordinates;

      let realBallastRoute = (Array.isArray(existingBallastCoords) && existingBallastCoords.length > 2)
        ? existingStateRoutes.ballast
        : null;
      let realLadenRoute = (Array.isArray(existingLadenCoords) && existingLadenCoords.length > 2)
        ? existingStateRoutes.laden
        : null;

      if (!realLadenRoute) {
        realLadenRoute = await resolveMaritimeLegGeometry(resolvedPol, resolvedPod).catch(() => null);
      }
      if (hasBallastLeg && !realBallastRoute) {
        realBallastRoute = await resolveMaritimeLegGeometry(
          { lat: Number(targetData.ballast_lat), lon: Number(targetData.ballast_lng), name: ballastMarkerLabel },
          resolvedPol
        ).catch(() => null);
      }

      const ballastCoords = realBallastRoute?.coordinates?.length > 2
        ? realBallastRoute.coordinates
        : (hasBallastLeg ? [[Number(targetData.ballast_lat), Number(targetData.ballast_lng)], [resolvedPol.lat, resolvedPol.lon]] : null);

      const ladenCoords = realLadenRoute?.coordinates?.length > 2
        ? realLadenRoute.coordinates
        : [[resolvedPol.lat, resolvedPol.lon], [resolvedPod.lat, resolvedPod.lon]];

      const ballastDistFinal = (realBallastRoute?.distanceNm && realBallastRoute.distanceNm > 0)
        ? realBallastRoute.distanceNm
        : ((hasBallastLeg && targetData.ballast_distance_nm > 0) ? Math.round(targetData.ballast_distance_nm) : 0);

      const ladenDistFinal = (realLadenRoute?.distanceNm && realLadenRoute.distanceNm > 0)
        ? realLadenRoute.distanceNm
        : finalDistNm;

      const simulatedRoute = {
        pol: finalPolLabel,
        pod: finalPodLabel,
        portBallast: realBallastPort,
        coordinates: {
          ballast: hasBallastLeg ? {
            lat: Number(targetData.ballast_lat),
            lon: Number(targetData.ballast_lng),
            name: ballastMarkerLabel
          } : null,
          pol: { lat: resolvedPol.lat, lon: resolvedPol.lon, name: finalPolLabel },
          pod: { lat: resolvedPod.lat, lon: resolvedPod.lon, name: finalPodLabel }
        },
        distBallast: ballastDistFinal,
        distLaden: ladenDistFinal,
        totalMiles: ballastDistFinal + ladenDistFinal,
        routes: {
          ballast: hasBallastLeg ? {
            distanceNm: ballastDistFinal,
            coordinates: ballastCoords
          } : null,
          laden: {
            distanceNm: ladenDistFinal,
            coordinates: ladenCoords
          }
        }
      };

      if (typeof window !== 'undefined') {
        if (!window.State) window.State = {};
        window.State.routeGeometry = simulatedRoute;
        window.State.distLaden = ladenDistFinal;
        window.State.totalMiles = (Number(document.getElementById('dist-ballast')?.value) || 0) + ladenDistFinal;
        window.State.pol = finalPolLabel;
        window.State.pod = finalPodLabel;
        window.State.polLat = resolvedPol.lat;
        window.State.polLon = resolvedPol.lon;
        window.State.podLat = resolvedPod.lat;
        window.State.podLon = resolvedPod.lon;

        const ballastPathPoints = (hasBallastLeg && ballastCoords)
          ? ballastCoords.map(pt => Array.isArray(pt) ? { lat: Number(pt[0]), lng: Number(pt[1]) } : { lat: Number(pt.lat), lng: Number(pt.lng ?? pt.lon) })
          : [];
        const ladenPathPoints = ladenCoords.map(pt => Array.isArray(pt) ? { lat: Number(pt[0]), lng: Number(pt[1]) } : { lat: Number(pt.lat), lng: Number(pt.lng ?? pt.lon) });

        if (!window.GlobalStore) window.GlobalStore = {};
        window.GlobalStore.globeRouteState = {
          ports: {
            ballast: hasBallastLeg ? {
              lat: Number(targetData.ballast_lat),
              lon: Number(targetData.ballast_lng),
              name: ballastMarkerLabel
            } : null,
            pol: { lat: resolvedPol.lat, lon: resolvedPol.lon, name: finalPolLabel },
            pod: { lat: resolvedPod.lat, lon: resolvedPod.lon, name: finalPodLabel }
          },
          ballastPortName: ballastMarkerLabel,
          routeTypes: hasBallastLeg ? ['ballast', 'laden'] : ['laden'],
          paths: [
            ...(hasBallastLeg && ballastPathPoints.length > 0 ? [ballastPathPoints] : []),
            ladenPathPoints
          ]
        };

        if (typeof window.applyRouteServiceResult === 'function') {
          try { window.applyRouteServiceResult(simulatedRoute); } catch (_) {}
        }
        if (typeof window.updateRouteSummary === 'function') {
          try { window.updateRouteSummary(); } catch (_) {}
        }
        if (typeof window.renderMasterRouteMap === 'function') {
          try { window.renderMasterRouteMap(simulatedRoute); } catch (_) {}
        }
        if (window.GlobalFleetGlobe && typeof window.GlobalFleetGlobe.setRouteResult === 'function') {
          try {
            window.GlobalFleetGlobe.setRouteResult(simulatedRoute, 'main', { focus: true });
            window.GlobalFleetGlobe.setRouteResult(simulatedRoute, 'density', { focus: false });
          } catch (_) {}
        }
      }
    }

    // I. Asignación de buque y calado (reales o heurística provisional para habilitar RouteConfigurator)
    const currentVesselDwt = Number(document.getElementById('vessel-dwt')?.value) || 0;
    const currentVesselName = (document.getElementById('vessel-name')?.value || document.getElementById('nombre-buque-calculadora')?.value || '').trim();
    const hasVessel = (currentVesselDwt > 0 || (currentVesselName && currentVesselName.toUpperCase() !== 'TBN')) && (initialDwt > 0 || vesselName.length > 0);

    let effectiveDwt = currentVesselDwt > 0 ? currentVesselDwt : initialDwt;
    const requiredMinDwt = Math.ceil((qty || 5000) * 1.1);
    // Corregir DWT provisional si no hay buque asignado y el DWT por defecto es inferior a la carga
    if (!hasVessel && (effectiveDwt <= 0 || effectiveDwt < requiredMinDwt)) {
      effectiveDwt = Math.round((qty || 5000) * 1.15); // Heurística provisional (e.g. 11.500 DWT para 10.000 MT)
      const dwtInput = document.getElementById('vessel-dwt');
      if (dwtInput) {
        dwtInput.value = String(effectiveDwt);
        dwtInput.dataset.isProvisional = 'true';
        dispatchInputAndChange(dwtInput);
      }
    } else if (effectiveDwt <= 0) {
      effectiveDwt = Math.round((qty || 5000) * 1.15);
      const dwtInput = document.getElementById('vessel-dwt');
      if (dwtInput) {
        dwtInput.value = String(effectiveDwt);
        dwtInput.dataset.isProvisional = 'true';
        dispatchInputAndChange(dwtInput);
      }
    }

    // Asegurar calado en vessel-draft para activar la validación reactiva en RouteConfigurator
    const draftInput = document.getElementById('vessel-draft');
    const currentDraftVal = Number(draftInput?.value) || 0;
    const provisionalDraft = (qty || 5000) <= 6000 ? '6.5' : (qty || 5000) <= 15000 ? '8.2' : '10.5';
    if (currentDraftVal <= 0 && draftInput) {
      draftInput.value = provisionalDraft;
      draftInput.dataset.isProvisional = 'true';
      dispatchInputAndChange(draftInput);
    }

    if (typeof window !== 'undefined') {
      if (window.State) {
        window.State.dwt = effectiveDwt;
        if (!window.State.draft) window.State.draft = Number(draftInput?.value || provisionalDraft);
      }
      if (window.SeaCharterStore?.set) {
        window.SeaCharterStore.set({
          dwt: effectiveDwt,
          draft: Number(draftInput?.value || provisionalDraft)
        });
      }
      if (typeof window.handleDWTChange === 'function') {
        try { window.handleDWTChange(false, false); } catch (_) {}
      }
    }

    // Validación de calado en RouteConfigurator mediante .click() real si está disponible
    const draftValidationBtn = Array.from(document.querySelectorAll('#route-configurator-root button')).find(btn =>
      btn.textContent && (btn.textContent.includes('VALIDAR POL') || btn.textContent.includes('VALIDAR POD') || btn.textContent.includes('VALIDAR')) && !btn.disabled
    ) || document.querySelector('#route-configurator-root button:not([disabled])');
    if (draftValidationBtn && !draftValidationBtn.disabled) {
      try {
        draftValidationBtn.click();
      } catch (dErr) {
        console.warn('[BrokerDesk] Aviso al pulsar validación de calado:', dErr);
      }
    }

    // J. Ejecutar en orden: 2. Disparo real del cálculo de estimación oficial dando prioridad al botón visible en Modo Técnico
    try {
      const calcBtn = document.getElementById('btn-validate-section2')
        || document.getElementById('btn-validate-section2-executive')
        || document.querySelector('[data-master-validation-action]');
      if (calcBtn) {
        calcBtn.click();
      } else if (typeof window !== 'undefined' && typeof window.handleMasterValidationAndCalculate === 'function') {
        await window.handleMasterValidationAndCalculate();
      } else if (typeof window !== 'undefined' && typeof window.runEngine === 'function') {
        window.runEngine();
      }

      // Breve pausa para asentar el recálculo base antes del análisis de viabilidad
      await new Promise((r) => setTimeout(r, 120));

      // Disparo real sobre #btn-viability-ai (ANALIZAR VIABILIDAD IA)
      const viabilityBtn = document.getElementById('btn-viability-ai');
      if (viabilityBtn && !viabilityBtn.disabled) {
        viabilityBtn.click();
      } else if (typeof window !== 'undefined' && typeof window.analyzeViabilityAI === 'function') {
        try {
          await window.analyzeViabilityAI();
        } catch (vErr) {
          console.warn('[BrokerDesk] Aviso al ejecutar analyzeViabilityAI:', vErr);
        }
      }

      // Petición HTTP real hacia cerebro-ia: priorizar endpoint relativo local /.netlify/functions/cerebro-ia para evitar errores CORS cross-origin en previews y dominios
      const remoteDataBridgeOrigin = (typeof window !== 'undefined' && (window.DATA_BRIDGE_API_URL || window.SeaCharterDataBridgeAIEndpoint))
        || (typeof import.meta !== 'undefined' && import.meta.env && (import.meta.env.VITE_DATA_BRIDGE_API_URL || import.meta.env.DATA_BRIDGE_API_URL))
        || 'https://calm-shortbread-55bcfc.netlify.app';

      const isCrossDomainEnv = typeof window !== 'undefined' && window.location && window.location.hostname && (
        window.location.hostname.includes('netlify.app') ||
        window.location.hostname.includes('localhost') ||
        window.location.hostname.includes('127.0.0.1')
      );
      const directDataBridgeUrl = isCrossDomainEnv
        ? '/.netlify/functions/cerebro-ia'
        : (String(remoteDataBridgeOrigin).trim().replace(/\/+$/, '').endsWith('cerebro-ia')
            ? String(remoteDataBridgeOrigin).trim()
            : `${String(remoteDataBridgeOrigin).trim().replace(/\/+$/, '')}/.netlify/functions/cerebro-ia`);

      let promptMsg = `Transportar ${qty || 5000} MT de ${cargoProd || 'Carga'} de ${polClean || pol} a ${podClean || pod}`;
      if (resolvedLoadRate || resolvedDischargeRate) {
        promptMsg += ` - Ritmos: Carga ${resolvedLoadRate || 'Auto'} MT/d (${resolvedLaytimePol}), Descarga ${resolvedDischargeRate || 'Auto'} MT/d (${resolvedLaytimePod})`;
      }
      const requestPayload = {
        mensaje: promptMsg,
        UserContext: promptMsg,
        activeVessel: {
          vesselName: currentVesselName || (hasVessel ? 'Buque' : 'TBN (Provisional)'),
          dwt: effectiveDwt,
          imo: imoNumber
        },
        sessionVessel: {
          vesselName: currentVesselName || (hasVessel ? 'Buque' : 'TBN (Provisional)'),
          dwt: effectiveDwt,
          imo: imoNumber
        },
        loadRateMtDay: resolvedLoadRate || undefined,
        dischargeRateMtDay: resolvedDischargeRate || undefined,
        laytimePol: resolvedLaytimePol || undefined,
        laytimePod: resolvedLaytimePod || undefined,
        source: 'BrokerDesk'
      };

      let cerebroRes = await fetch(directDataBridgeUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(requestPayload)
      }).catch(() => null);

      if (!cerebroRes || !cerebroRes.ok) {
        const fallbackUrl = String(remoteDataBridgeOrigin).trim().replace(/\/+$/, '').endsWith('cerebro-ia')
          ? String(remoteDataBridgeOrigin).trim()
          : `${String(remoteDataBridgeOrigin).trim().replace(/\/+$/, '')}/.netlify/functions/cerebro-ia`;
        if (fallbackUrl !== directDataBridgeUrl) {
          cerebroRes = await fetch(fallbackUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
            body: JSON.stringify(requestPayload)
          }).catch(() => null);
        }
      }

      if (cerebroRes && cerebroRes.ok) {
        const cerebroData = await cerebroRes.json().catch(() => null);
        const actionToExecute = cerebroData?.action || cerebroData?.data?.action;
        if (actionToExecute && typeof window !== 'undefined' && typeof window.executeActionableAiAction === 'function') {
          await window.executeActionableAiAction(actionToExecute);
        }
      }
    } catch (calcError) {
      console.warn('[BrokerDesk] Aviso en ejecución de cálculo oficial y cerebro-ia:', calcError);
      if (typeof window !== 'undefined' && typeof window.runEngine === 'function') {
        window.runEngine();
      }
    }

    // K. Indicador visible en Estimator sobre estado de la estimación (definitiva vs provisional)
    const statusBanner = document.getElementById('estimator-simulation-status-banner');
    const brokerModeFeedback = document.getElementById('broker-mode-results-feedback');

    if (!hasVessel) {
      // Activar banner de cálculo provisional en Estimador
      if (statusBanner) {
        statusBanner.classList.remove('hidden');
        statusBanner.style.display = 'flex';
        const titleEl = document.getElementById('estimator-simulation-status-title');
        const pillEl = document.getElementById('estimator-simulation-status-pill');
        const descEl = document.getElementById('estimator-simulation-status-desc');
        if (titleEl) titleEl.textContent = 'Cálculo Provisional Activo (Estimación y Cerebro IA)';
        if (pillEl) {
          pillEl.textContent = 'Validación Pendiente';
          pillEl.className = 'px-2 py-0.5 rounded-full bg-amber-200 text-amber-800 text-[10px] uppercase font-bold tracking-wider';
        }
        if (descEl) {
          descEl.innerHTML = `Ruta, costes y viabilidad calculados con Cerebro IA para <strong>${(qty || 5000).toLocaleString()} MT de ${cargoProd || 'Carga'} (${polLabel} &rarr; ${podLabel})</strong>.<br/>Para cálculo definitivo: <strong>1) Asigna un buque específico</strong> (DWT / calado real) y <strong>2) Confirma la auditoría de calado</strong> en <strong>VALIDAR POL</strong> y <strong>VALIDAR POD</strong>.`;
        }
      }
      if (brokerModeFeedback) {
        brokerModeFeedback.classList.remove('hidden');
        brokerModeFeedback.style.display = 'flex';
        const msgEl = brokerModeFeedback.querySelector('.broker-mode-feedback-message') || brokerModeFeedback;
        msgEl.textContent = `Cálculo provisional completado: ${(qty || 5000).toLocaleString()} MT de ${cargoProd || 'Carga'} (${polLabel} → ${podLabel}). Selecciona buque y valida calado para cálculo definitivo.`;
      }

      // Dejar puertos, ruta y carga resueltos, enfocar buscador de buque de Módulo 2 y alertar
      const vesselSearchInput = document.getElementById('nombre-buque-calculadora')
        || document.getElementById('vessel-name')
        || document.getElementById('vessel-identity-imo');
      if (vesselSearchInput) {
        vesselSearchInput.focus();
      }
      showNotice('Ruta y carga cargadas: selecciona un buque para lanzar el cálculo con Cerebro IA', 'info');
      if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
        window.showToast('Ruta y carga cargadas: selecciona un buque para lanzar el cálculo con Cerebro IA', 'info');
      }
    } else {
      if (statusBanner) {
        statusBanner.classList.remove('hidden');
        statusBanner.style.display = 'flex';
        statusBanner.className = 'mb-4 rounded-xl border border-emerald-300 bg-emerald-50/95 p-3.5 text-xs text-emerald-900 shadow-sm flex items-start justify-between gap-3 transition';
        const titleEl = document.getElementById('estimator-simulation-status-title');
        const pillEl = document.getElementById('estimator-simulation-status-pill');
        const descEl = document.getElementById('estimator-simulation-status-desc');
        if (titleEl) titleEl.textContent = 'Cálculo Definitivo Completado (Estimación y Cerebro IA)';
        if (pillEl) {
          pillEl.textContent = 'Buque Confirmado';
          pillEl.className = 'px-2 py-0.5 rounded-full bg-emerald-200 text-emerald-800 text-[10px] uppercase font-bold tracking-wider';
        }
        if (descEl) {
          descEl.innerHTML = `Operación calculada con buque <strong>${currentVesselName}</strong> (${effectiveDwt.toLocaleString()} DWT). Valida calados con <strong>VALIDAR POL</strong> y <strong>VALIDAR POD</strong> para auditoría final.`;
        }
      }
      if (brokerModeFeedback) {
        brokerModeFeedback.classList.remove('hidden');
        brokerModeFeedback.style.display = 'flex';
        const msgEl = brokerModeFeedback.querySelector('.broker-mode-feedback-message') || brokerModeFeedback;
        msgEl.textContent = `Operación calculada con buque confirmado: ${currentVesselName} (${effectiveDwt.toLocaleString()} DWT). Valida calado POL/POD si sigue pendiente.`;
      }
    }

    if (typeof window !== 'undefined' && typeof window.updateBrokerReturnButtonsVisibility === 'function') {
      window.updateBrokerReturnButtonsVisibility();
    }
    if (typeof window !== 'undefined' && typeof window.runEngine === 'function') {
      window.runEngine();
    }
  };

  // Cache en memoria para almacenar las coordenadas AIS recuperadas on-demand y no repetir peticiones
  const vesselAisCoordinatesCache = useRef(new Map());

  // Resolver coordenadas AIS en vivo/caché on-demand para buques seleccionados
  const resolveVesselLiveAisCoords = useCallback(async (vesselIdentifier, imo) => {
    const cleanImo = String(imo || '').replace(/\D/g, '');
    const cleanName = String(vesselIdentifier || '').trim();
    const cacheKey = (cleanImo && cleanImo.length === 7) ? `imo_${cleanImo}` : `name_${cleanName.toUpperCase()}`;

    if (vesselAisCoordinatesCache.current.has(cacheKey)) {
      return vesselAisCoordinatesCache.current.get(cacheKey);
    }

    const query = (cleanImo && cleanImo.length === 7) ? cleanImo : cleanName;
    if (!query) return null;

    const dataBridgeOrigin = resolveDataBridgeOrigin();

    // 1. Endpoint AIS / Live Profile de buques (/api/v1/vessel/live-profile)
    try {
      const liveProfileRes = await fetch(`/api/v1/vessel/live-profile?q=${encodeURIComponent(query)}`);
      if (liveProfileRes.ok) {
        const payload = await liveProfileRes.json().catch(() => ({}));
        const v = payload?.vessel;
        const vLat = v?.lat ?? v?.latitude ?? v?.position?.lat ?? v?.position?.latitude;
        const vLon = v?.lon ?? v?.lng ?? v?.longitude ?? v?.position?.lon ?? v?.position?.lng ?? v?.position?.longitude;
        if (vLat != null && vLon != null && !isNaN(Number(vLat)) && !isNaN(Number(vLon))) {
          const result = { lat: Number(vLat), lon: Number(vLon), lng: Number(vLon), source: '/api/v1/vessel/live-profile' };
          vesselAisCoordinatesCache.current.set(cacheKey, result);
          if (cleanName) vesselAisCoordinatesCache.current.set(`name_${cleanName.toUpperCase()}`, result);
          if (cleanImo) vesselAisCoordinatesCache.current.set(`imo_${cleanImo}`, result);
          return result;
        }
      }
    } catch (_) {}

    // 2. Buscador de buques de DataBridge (remoto y local: /api/databridge-vessel-search)
    const searchEndpoints = [
      `${dataBridgeOrigin}/api/databridge-vessel-search?q=${encodeURIComponent(query)}`,
      `/api/databridge-vessel-search?q=${encodeURIComponent(query)}`,
    ];

    for (const endpoint of searchEndpoints) {
      try {
        const searchRes = await fetch(endpoint, {
          headers: buildDataBridgeHeaders(),
        });
        if (searchRes.ok) {
          const payload = await searchRes.json().catch(() => ({}));
          const rawList = Array.isArray(payload?.data) ? payload.data : (Array.isArray(payload?.vessels) ? payload.vessels : (payload?.vessel ? [payload.vessel] : []));
          const matched = rawList.find(item => {
            const itemImo = String(item.imo || item.imo_number || '').replace(/\D/g, '');
            const itemName = String(item.vesselName || item.vessel_name || item.name || '').toUpperCase().trim();
            if (cleanImo && itemImo === cleanImo) return true;
            if (cleanName && itemName === cleanName.toUpperCase()) return true;
            return false;
          }) || rawList[0];

          if (matched) {
            const mLat = matched.lat ?? matched.latitude ?? matched.position?.lat ?? matched.ais_lat;
            const mLon = matched.lon ?? matched.lng ?? matched.longitude ?? matched.position?.lon ?? matched.position?.lng ?? matched.ais_lon;
            if (mLat != null && mLon != null && !isNaN(Number(mLat)) && !isNaN(Number(mLon))) {
              const result = { lat: Number(mLat), lon: Number(mLon), lng: Number(mLon), source: '/api/databridge-vessel-search' };
              vesselAisCoordinatesCache.current.set(cacheKey, result);
              if (cleanName) vesselAisCoordinatesCache.current.set(`name_${cleanName.toUpperCase()}`, result);
              if (cleanImo) vesselAisCoordinatesCache.current.set(`imo_${cleanImo}`, result);
              return result;
            }
          }
        }
      } catch (_) {}
    }

    // 3. Ficha de buque por IMO (/api/vessel/{imo})
    if (cleanImo && cleanImo.length === 7) {
      try {
        const imoRes = await fetch(`/api/vessel/${encodeURIComponent(cleanImo)}`);
        if (imoRes.ok) {
          const payload = await imoRes.json().catch(() => ({}));
          const v = payload?.vessel;
          const vLat = v?.lat ?? v?.latitude ?? v?.position?.lat;
          const vLon = v?.lon ?? v?.lng ?? v?.longitude ?? v?.position?.lon ?? v?.position?.lng;
          if (vLat != null && vLon != null && !isNaN(Number(vLat)) && !isNaN(Number(vLon))) {
            const result = { lat: Number(vLat), lon: Number(vLon), lng: Number(vLon), source: `/api/vessel/${cleanImo}` };
            vesselAisCoordinatesCache.current.set(cacheKey, result);
            if (cleanName) vesselAisCoordinatesCache.current.set(`name_${cleanName.toUpperCase()}`, result);
            if (cleanImo) vesselAisCoordinatesCache.current.set(`imo_${cleanImo}`, result);
            return result;
          }
        }
      } catch (_) {}
    }

    return null;
  }, []);

  // Handler para localizar buques en el visor cartográfico (Mapa) y trazar derrota ballast -> POL -> POD
  const handleLocateVesselOnMap = async (vesselPayload = {}) => {
    let {
      vesselName,
      imo,
      lat,
      lng,
      openPort,
      polName,
      podName,
      polCoords,
      podCoords,
      hasAis
    } = vesselPayload;

    let hasVesselCoords = lat != null && lng != null && !isNaN(Number(lat)) && !isNaN(Number(lng)) && (Number(lat) !== 0 || Number(lng) !== 0);

    // Si no tiene coordenadas directas pero viene marcado con AIS o tiene nombre/IMO, resolver on-demand
    if (!hasVesselCoords && (hasAis || imo || vesselName)) {
      showNotice(`Consultando telemetría AIS para ${vesselName || 'el buque'}...`, 'info');
      const resolvedAis = await resolveVesselLiveAisCoords(vesselName, imo);
      if (resolvedAis && resolvedAis.lat != null && resolvedAis.lon != null && (Number(resolvedAis.lat) !== 0 || Number(resolvedAis.lon) !== 0)) {
        lat = resolvedAis.lat;
        lng = resolvedAis.lon;
        hasVesselCoords = true;
      }
    }

    // Regla estricta: NUNCA asignar coordenadas fallback del POL (ej. Bejaia) a buques sin señal AIS
    if (!hasVesselCoords) {
      showNotice(`Posición AIS pendiente para "${vesselName || imo || 'el buque'}"`, 'warning');
      return;
    }

    const numLat = Number(lat);
    const numLng = Number(lng);
    const cleanImo = String(imo || '').replace(/\D/g, '');

    const activeOrder = selectedCargo || brokerOrders[0] || null;
    const effectivePolName = polName || activeOrder?.polName || activeOrder?.loadPort || activeOrder?.load_port || '';
    const effectivePodName = podName || activeOrder?.podName || activeOrder?.dischargePort || activeOrder?.discharge_port || '';

    let effectivePolCoords = polCoords;
    if (!effectivePolCoords && effectivePolName) {
      const resolvedPol = resolvePortCoordinates(effectivePolName);
      if (resolvedPol && resolvedPol.lat != null && resolvedPol.lon != null) {
        effectivePolCoords = { lat: Number(resolvedPol.lat), lng: Number(resolvedPol.lon), lon: Number(resolvedPol.lon), name: effectivePolName };
      }
    }

    let effectivePodCoords = podCoords;
    if (!effectivePodCoords && effectivePodName) {
      const resolvedPod = resolvePortCoordinates(effectivePodName);
      if (resolvedPod && resolvedPod.lat != null && resolvedPod.lon != null) {
        effectivePodCoords = { lat: Number(resolvedPod.lat), lng: Number(resolvedPod.lon), lon: Number(resolvedPod.lon), name: effectivePodName };
      }
    }

    const vLabel = vesselName || 'Buque';
    const vesselMarker = {
      name: vLabel,
      vesselName: vLabel,
      imo: cleanImo || '',
      lat: numLat,
      lon: numLng,
      lng: numLng,
      latitude: numLat,
      longitude: numLng,
      speed: vesselPayload.speed ?? null,
      destination: vesselPayload.destination ?? (effectivePodName || ''),
      openPort: openPort || '',
      vesselType: vesselPayload.vesselType || vesselPayload.vessel_type || 'General Cargo',
      has_ais: true
    };

    if (typeof window !== 'undefined') {
      window.lastLocatedFromBrokerDesk = true;
      window.lastJumpedFromBrokerDesk = true;
      window.lastLocatedVessel = vesselMarker;
      window.localizedBrokerVessel = vesselMarker;
      if (window.GlobalStore) {
        window.GlobalStore.activeVessel = vesselMarker;
        window.GlobalStore.localizedBrokerVessel = vesselMarker;
      }
      if (typeof window.switchTab === 'function') {
        window.switchTab('map');
      }
      if (typeof window.updateBrokerReturnButtonsVisibility === 'function') {
        window.updateBrokerReturnButtonsVisibility();
      }
    }

    await new Promise((resolve) => {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => setTimeout(resolve, 80));
      } else {
        setTimeout(resolve, 100);
      }
    });

    if (effectivePolCoords) {
      const portsConfig = {
        ballast: { lat: numLat, lng: numLng, lon: numLng, name: vLabel },
        pol: effectivePolCoords,
        pod: effectivePodCoords || null
      };

      // Cálculo en paralelo de las derrotas marítimas reales (evitando cruzar tierra y pasando por estrechos)
      let ballastRoute = null;
      let ladenRoute = null;
      try {
        [ballastRoute, ladenRoute] = await Promise.all([
          resolveMaritimeLegGeometry(
            { lat: numLat, lon: numLng, name: vLabel },
            effectivePolCoords
          ).catch((e) => {
            console.warn('[BrokerDesk] Aviso al resolver derrota ballast:', e);
            return null;
          }),
          effectivePodCoords ? resolveMaritimeLegGeometry(
            effectivePolCoords,
            effectivePodCoords
          ).catch((e) => {
            console.warn('[BrokerDesk] Aviso al resolver derrota laden:', e);
            return null;
          }) : Promise.resolve(null)
        ]);
      } catch (routingErr) {
        console.warn('[BrokerDesk] Aviso al calcular derrotas marítimas:', routingErr);
      }

      if (window.GlobalFleetGlobe) {
        try {
          if (typeof window.GlobalFleetGlobe.setRouteSegments === 'function') {
            window.GlobalFleetGlobe.setRouteSegments(
              portsConfig,
              undefined,
              { ballastPortName: vLabel, focus: true },
              { ballast: ballastRoute, laden: ladenRoute }
            );
          }
          if (typeof window.GlobalFleetGlobe.updateVessels === 'function') {
            window.GlobalFleetGlobe.updateVessels([vesselMarker], 'main');
            if (window.GlobalFleetGlobe.getInstance('density')) {
              window.GlobalFleetGlobe.updateVessels([vesselMarker], 'density');
            }
          }
          if (typeof window.GlobalFleetGlobe.focusActiveVessel === 'function') {
            window.GlobalFleetGlobe.focusActiveVessel(vesselMarker, 'main');
          }
          if (typeof window.GlobalFleetGlobe.selectVessel === 'function') {
            window.GlobalFleetGlobe.selectVessel(vesselMarker);
          }
        } catch (globeErr) {
          console.warn('[BrokerDesk] Aviso al trazar ruta en el globo:', globeErr);
        }
      }
    } else {
      if (window.GlobalFleetGlobe && typeof window.GlobalFleetGlobe.focusCoordinates === 'function') {
        window.GlobalFleetGlobe.focusCoordinates(numLat, numLng, undefined, 0.04, 700, { isVesselFocus: true });
        window.GlobalFleetGlobe.selectVessel(vesselMarker);
      }
    }

    showNotice(`Localizando buque ${vLabel} (IMO: ${cleanImo || 'N/D'}) en el mapa`, 'info');
  };

  // Helper para resolver datos de carga candidatos para la Circular Marítima
  const resolveCandidateCargoData = useCallback(() => {
    if (selectedCargo) {
      const pol = selectedCargo.polName || selectedCargo.loadPort || selectedCargo.load_port || '1 SP Med';
      const pod = selectedCargo.podName || selectedCargo.dischargePort || selectedCargo.discharge_port || '1 SP Spain Med';
      const cargo = selectedCargo.cargoProduct || selectedCargo.cargoType || 'Dry Bulk';
      const qty = selectedCargo.cargoQtyMt || selectedCargo.quantity || 5000;
      const laycan = selectedCargo.laydaysStartAt
        ? `${selectedCargo.laydaysStartAt.slice(0, 10)} / ${selectedCargo.cancellingAt?.slice(0, 10) || 'Prompt'}`
        : 'Prompt / PPT';
      const terms = selectedCargo.loadingTerms || 'FIOS BSS 1/1';
      const freight = selectedCargo.freightTarget
        ? `USD ${selectedCargo.freightTarget} / MT FIOST`
        : 'IDEAS INVITED / BEST OFFERS';
      const comm = selectedCargo.commissionPct != null ? Number(selectedCargo.commissionPct) : 1.25;
      const charterer = selectedCargo.chartererName || selectedCargo.shipperName || '';
      const loadRate = selectedCargo.loadRateMtDay || '';
      const dischargeRate = selectedCargo.dischargeRateMtDay || '';
      const laytimePol = selectedCargo.laytimePol || 'SHINC';
      const laytimePod = selectedCargo.laytimePod || 'SHINC';
      const corridor = selectedCargo.corridor || 'MED';
      const reference = selectedCargo.id ? `ORD-${selectedCargo.id}` : '';
      return { pol, pod, cargo, qty, laycan, terms, freight, freightRaw: selectedCargo.freightTarget, comm, charterer, loadRate, dischargeRate, laytimePol, laytimePod, corridor, reference };
    }

    const activeFixture = fixtures.find((f) => !['FIXED', 'FAILED'].includes(f.status));
    if (activeFixture) {
      const pol = activeFixture.load_port || activeFixture.loadPort || '1 SP Med';
      const pod = activeFixture.discharge_port || activeFixture.dischargePort || '1 SP Spain Med';
      const cargo = activeFixture.cargo_type || activeFixture.cargoType || 'Dry Bulk';
      const qty = activeFixture.quantity_mt || 5000;
      const laycan = activeFixture.laycan_start
        ? `${activeFixture.laycan_start.slice(0, 10)} / ${activeFixture.laycan_end?.slice(0, 10) || 'Prompt'}`
        : 'Prompt / PPT';
      const terms = activeFixture.loadingTerms || (activeFixture.notes?.includes('FIOS') ? activeFixture.notes : 'FIOS BSS 1/1');
      const freight = activeFixture.freight_rate_usd
        ? `USD ${activeFixture.freight_rate_usd} / MT FIOST`
        : 'IDEAS INVITED / BEST OFFERS';
      const comm = activeFixture.commission_pct != null ? Number(activeFixture.commission_pct) : 1.25;
      const charterer = activeFixture.counterparty_name || '';
      const corridor = activeFixture.corridor || 'MED';
      const reference = activeFixture.id ? `FX-${activeFixture.id}` : '';

      let loadRate = activeFixture.load_rate_mt_day ?? activeFixture.loadRateMtDay ?? '';
      let dischargeRate = activeFixture.discharge_rate_mt_day ?? activeFixture.dischargeRateMtDay ?? '';
      let laytimePol = activeFixture.laytime_pol || activeFixture.laytimePol || 'SHINC';
      let laytimePod = activeFixture.laytime_pod || activeFixture.laytimePod || 'SHINC';
      if ((!loadRate || !dischargeRate) && activeFixture.notes) {
        const match = activeFixture.notes.match(/\[LAYTIME:\s*([\d.,]+|-)?\s*(?:MT\/D)?\s*([A-Z\s]+)?\s*LOAD\s*\/\s*([\d.,]+|-)?\s*(?:MT\/D)?\s*([A-Z\s]+)?\s*DISCH\]/i);
        if (match) {
          if (!loadRate && match[1] && match[1] !== '-') loadRate = match[1].replace(/,/g, '');
          if (laytimePol === 'SHINC' && match[2]) laytimePol = match[2].trim().toUpperCase();
          if (!dischargeRate && match[3] && match[3] !== '-') dischargeRate = match[3].replace(/,/g, '');
          if (laytimePod === 'SHINC' && match[4]) laytimePod = match[4].trim().toUpperCase();
        }
      }
      return { pol, pod, cargo, qty, laycan, terms, freight, freightRaw: activeFixture.freight_rate_usd, comm, charterer, loadRate, dischargeRate, laytimePol, laytimePod, corridor, reference };
    }

    return {
      pol: '1 SP Med',
      pod: '1 SP Spain Med',
      cargo: 'Dry Bulk',
      qty: 5000,
      laycan: 'Prompt / PPT',
      terms: 'FIOS BSS 1/1',
      freight: 'IDEAS INVITED / BEST OFFERS',
      freightRaw: '',
      comm: 1.25,
      charterer: '',
      loadRate: '',
      dischargeRate: '',
      laytimePol: 'SHINC',
      laytimePod: 'SHINC',
      corridor: 'MED',
      reference: '',
    };
  }, [selectedCargo, fixtures]);

  // Build standard maritime circular template text
  const buildTemplateCircularText = useCallback((data) => {
    return buildMaritimeCircularText(data, brokerUserId);
  }, [brokerUserId]);

  // Helper para resolver flete comercial precargado (Sección 8 -> Sección 7 -> freightTarget orden activa)
  // NUNCA toma break-even. Redondea a cuartos estándar (0.25). Si no hay tarifa > 0 -> INVITE_BEST.
  const resolvePreloadedCommercialFreight = useCallback((candidate = {}, party = {}) => {
    const num = (v) => {
      if (v == null || v === '') return 0;
      const n = typeof v === 'string' ? parseFloat(v.replace(/[^0-9.-]/g, '')) : Number(v);
      return Number.isFinite(n) && n > 0 ? n : 0;
    };

    const s = (typeof window !== 'undefined' ? window.State : null) || {};
    const ler = (typeof window !== 'undefined' ? window.lastEstimationResult : null) || {};
    const scStore = (typeof window !== 'undefined' && typeof window.SeaCharterStore?.getState === 'function')
      ? window.SeaCharterStore.getState()
      : {};

    const domVal = (id) => {
      if (typeof document === 'undefined') return 0;
      const el = document.getElementById(id);
      if (!el) return 0;
      return num(el.value || el.innerText || el.textContent);
    };

    // 1. freight-rate (Flete Compra Armador configurado en Sección 8) si es > 0
    const fRate8 = domVal('freight-rate') || num(s.freightRate) || num(scStore.freightRate) || num(estimationSnapshot.freightRate);
    if (fRate8 > 0) {
      const rounded = Math.round(fRate8 * 4) / 4;
      return {
        rate: rounded,
        rateStr: rounded.toFixed(2),
        mode: 'WITH_INDICATION'
      };
    }

    // 2. sugOwner (Flete Sugerido Armador calculado en Sección 7) si es > 0
    const sugOwner7 = num(ler.sugOwner)
      || num(ler.precioObjetivoArmador)
      || num(s.sugOwner)
      || num(s.precioObjetivoArmador)
      || num(scStore.sugOwner)
      || num(estimationSnapshot.sugOwner)
      || domVal('res-sug-owner');
    if (sugOwner7 > 0) {
      const rounded = Math.round(sugOwner7 * 4) / 4;
      return {
        rate: rounded,
        rateStr: rounded.toFixed(2),
        mode: 'WITH_INDICATION'
      };
    }

    // 3. freightTarget de la orden de carga activa si es > 0
    const fTarget = num(selectedCargo?.freightTarget)
      || num(candidate?.freightRaw)
      || num(party?.freight_rate_usd)
      || num(party?.freightTarget);
    if (fTarget > 0) {
      const rounded = Math.round(fTarget * 4) / 4;
      return {
        rate: rounded,
        rateStr: rounded.toFixed(2),
        mode: 'WITH_INDICATION'
      };
    }

    // Si no existe ninguna tarifa comercial > 0, selecciona automáticamente el modo abierto (INVITE OWNERS' BEST)
    return {
      rate: 0,
      rateStr: '',
      mode: 'INVITE_BEST'
    };
  }, [selectedCargo, estimationSnapshot]);

  // Actualización del modo de flete: Con Indicación vs Invite Owners' Best
  const handleUpdateFreightMode = useCallback((mode) => {
    setCircularData((prev) => {
      let nextIndication = prev.freightIndication;
      if (mode === 'WITH_INDICATION' && (!nextIndication || Number(nextIndication) <= 0)) {
        const comm = resolvePreloadedCommercialFreight(selectedCargo, {}, prev);
        if (comm.rateStr) nextIndication = comm.rateStr;
      }
      const next = { ...prev, freightMode: mode, freightIndication: nextIndication };
      setCircularText(buildTemplateCircularText(next));
      return next;
    });
  }, [selectedCargo, resolvePreloadedCommercialFreight, buildTemplateCircularText]);

  // Helper para leer métricas en memoria de la última simulación / Cerebro IA (break-even y flete sugerido)
  const getActiveEstimationRates = useCallback(() => {
    if (typeof window === 'undefined') {
      return { breakEven: 0, suggestedOwnerFreight: 0, suggestedChartererFreight: 0, suggestedFreight: 0 };
    }
    const s = window.State || {};
    const ler = window.lastEstimationResult || {};
    const scStore = typeof window.SeaCharterStore?.getState === 'function' ? window.SeaCharterStore.getState() : {};

    const num = (v) => {
      if (v == null || v === '') return 0;
      const n = typeof v === 'string' ? parseFloat(v.replace(/[^0-9.-]/g, '')) : Number(v);
      return Number.isFinite(n) && n > 0 ? n : 0;
    };

    const domVal = (id) => {
      const el = document.getElementById(id);
      if (!el) return 0;
      return num(el.value || el.innerText || el.textContent);
    };

    const breakEven = num(ler.breakEven)
      || num(ler.break_even)
      || num(s.breakEven)
      || num(s.breakEvenArmador)
      || num(s.breakEvenUnitario)
      || num(scStore.breakEven)
      || domVal('res-breakeven')
      || domVal('res-cost-base-break-even')
      || 0;

    const suggestedOwnerFreight = num(ler.sugOwner)
      || num(ler.precioObjetivoArmador)
      || num(s.sugOwner)
      || num(s.precioObjetivoArmador)
      || num(scStore.sugOwner)
      || domVal('res-sug-owner')
      || domVal('freight-rate')
      || 0;

    const suggestedChartererFreight = num(ler.sugCharterer)
      || num(ler.precioObjetivoFletador)
      || num(s.sugCharterer)
      || num(s.precioObjetivoFletador)
      || num(scStore.sugCharterer)
      || domVal('res-sug-charterer')
      || domVal('freight-sell')
      || 0;

    const suggestedFreight = suggestedOwnerFreight || suggestedChartererFreight;

    return { breakEven, suggestedOwnerFreight, suggestedChartererFreight, suggestedFreight };
  }, []);

  // Action: Open "+ A Pipeline" Modal pre-filled
  const handleOpenAddToPipeline = (party = {}) => {
    const defaultExpiry = new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString().slice(0, 16);

    // Prioridad para resolver la carga activa:
    // 1. selectedCargo (si hay una carga seleccionada)
    // 2. Primera orden privada activa (brokerOrders[0], si existe)
    // 3. Primera carga abierta (openCargoes[0]) o primer fixture activo no cerrado
    const activeCargo = selectedCargo ||
      (Array.isArray(brokerOrders) && brokerOrders.length > 0 ? brokerOrders[0] : null) ||
      (Array.isArray(openCargoes) && openCargoes.length > 0 ? openCargoes[0] : null) ||
      (Array.isArray(fixtures) ? fixtures.find((f) => f && f.status !== 'FAILED' && f.status !== 'CLOSED') : null) ||
      null;

    const pol = party.load_port || party.loadPort || activeCargo?.polName || activeCargo?.loadPort || activeCargo?.load_port || '';
    const pod = party.discharge_port || party.dischargePort || activeCargo?.podName || activeCargo?.dischargePort || activeCargo?.discharge_port || '';
    const cargoType = activeCargo?.cargoProduct || activeCargo?.cargoType || activeCargo?.cargo_type || '';
    const qty = activeCargo?.cargoQtyMt != null
      ? Number(activeCargo.cargoQtyMt)
      : (activeCargo?.quantity != null
        ? Number(activeCargo.quantity)
        : (activeCargo?.quantity_mt != null ? Number(activeCargo.quantity_mt) : 5000));

    // Jerarquía real para Flete / Tarifa (USD):
    // 1.ª prioridad — Flete Objetivo de la orden activa (activeCargo?.freightTarget): si es un número > 0, precárgalo.
    // 2.ª prioridad — Flete Sugerido Armador (suggestedOwnerFreight) de la última simulación en Calculadora (o suggestedFreight/break-even si > 0).
    // 3.ª prioridad — Vacío ('') si no hay ni objetivo ni simulación (nunca inventar 25).
    const rawTargetFreight = activeCargo?.freightTarget != null && activeCargo?.freightTarget !== ''
      ? Number(activeCargo.freightTarget)
      : (activeCargo?.freight_rate_usd != null && activeCargo?.freight_rate_usd !== '' ? Number(activeCargo.freight_rate_usd) : 0);

    const { breakEven: calcBreakEven, suggestedOwnerFreight, suggestedFreight: calcSuggestedFreight } = getActiveEstimationRates();

    let freight = '';
    if (rawTargetFreight > 0) {
      freight = rawTargetFreight;
    } else if (suggestedOwnerFreight > 0) {
      freight = Number(suggestedOwnerFreight.toFixed(2));
    } else if (calcSuggestedFreight > 0) {
      freight = Number(calcSuggestedFreight.toFixed(2));
    } else if (calcBreakEven > 0) {
      freight = Number(calcBreakEven.toFixed(2));
    } else {
      freight = '';
    }

    const comm = activeCargo?.commissionPct != null && !isNaN(Number(activeCargo.commissionPct))
      ? Number(activeCargo.commissionPct)
      : 1.25;
    const lr = activeCargo?.loadRateMtDay != null
      ? activeCargo.loadRateMtDay
      : (activeCargo?.load_rate_mt_day != null ? activeCargo.load_rate_mt_day : '');
    const dr = activeCargo?.dischargeRateMtDay != null
      ? activeCargo.dischargeRateMtDay
      : (activeCargo?.discharge_rate_mt_day != null ? activeCargo.discharge_rate_mt_day : '');
    const layPol = activeCargo?.laytimePol || activeCargo?.laytime_pol || 'SHINC';
    const layPod = activeCargo?.laytimePod || activeCargo?.laytime_pod || 'SHINC';
    const layStart = activeCargo?.laydaysStartAt
      ? String(activeCargo.laydaysStartAt).slice(0, 10)
      : (activeCargo?.laycan_start ? String(activeCargo.laycan_start).slice(0, 10) : '');
    const layEnd = activeCargo?.cancellingAt
      ? String(activeCargo.cancellingAt).slice(0, 10)
      : (activeCargo?.laycan_end ? String(activeCargo.laycan_end).slice(0, 10) : '');

    // Resolución de EMAIL DE CONTACTO:
    // Prioridad: party.contact_email || party.effective_email || party.desk_email || party.owner_desk_email || party.email || party.counterparty_email || ''
    // Si aún viene vacío pero existe company_id o company_name, fallback al effective_email del armador en matchingShipowners
    let counterpartyEmail = party.contact_email || party.effective_email || party.desk_email || party.owner_desk_email || party.email || party.counterparty_email || '';
    if (!counterpartyEmail && (party.company_id || party.company_name || party.counterparty_name)) {
      const matchingShipowners = matchingResults?.shipowners || [];
      const matchOwner = matchingShipowners.find((s) =>
        (party.company_id && (s.company_id === party.company_id || s.id === party.company_id)) ||
        (party.company_name && s.company_name && String(s.company_name).trim().toLowerCase() === String(party.company_name).trim().toLowerCase()) ||
        (party.counterparty_name && s.company_name && String(s.company_name).trim().toLowerCase() === String(party.counterparty_name).trim().toLowerCase())
      );
      if (matchOwner) {
        counterpartyEmail = matchOwner.effective_email || matchOwner.desk_email || matchOwner.owner_desk_email || matchOwner.email || '';
      }
    }

    const isChartererPortalCargo = Boolean(
      activeCargo &&
      (activeCargo.cargo_source === 'charterer_portal' ||
       (!activeCargo.isPrivateOrder && !activeCargo.is_private && !activeCargo.chartererName))
    );

    if (isChartererPortalCargo) {
      const isTbnDefault = !Boolean(party.vessel_name || party.vesselName);
      const initialVesselName = party.vessel_name || party.vesselName || '';
      const initialVesselImo = party.vessel_imo || party.vesselImo || party.imo || '';
      const initialOwnerName = party.company_name || party.custom_name || party.counterparty_name || 'Armador Vinculado';

      setLinkedBlindFormData({
        activeCargo,
        ownerName: initialOwnerName,
        ownerCompanyId: party.company_id || null,
        vesselName: isTbnDefault ? 'TBN' : initialVesselName,
        vesselImo: isTbnDefault ? '' : initialVesselImo,
        isTbn: isTbnDefault,
        freightRateUsd: freight !== '' ? String(freight) : '',
        commissionPct: comm != null ? Number(comm) : 1.25,
        validityHours: 24,
        mandateType: activeCargo?.mandateType || activeCargo?.mandate_type || 'EXCLUSIVE_MANDATE',
        mandate_type: activeCargo?.mandateType || activeCargo?.mandate_type || 'EXCLUSIVE_MANDATE',
        mandateDocBase64: activeCargo?.mandateDocBase64 || activeCargo?.mandate_doc_base64 || null,
        mandate_doc_base64: activeCargo?.mandateDocBase64 || activeCargo?.mandate_doc_base64 || null,
        mandateDocFilename: activeCargo?.mandateDocFilename || activeCargo?.mandate_doc_filename || null,
        mandate_doc_filename: activeCargo?.mandateDocFilename || activeCargo?.mandate_doc_filename || null,
        notes: `Oferta Ciega vinculada a ${initialOwnerName}`,
      });
      setLinkedBlindModalOpen(true);
      return;
    }

    setPipelineFormData({
      counterparty_name: party.company_name || party.custom_name || party.counterparty_name || '',
      counterparty_email: counterpartyEmail,
      company_id: party.company_id || null,
      load_port: pol,
      discharge_port: pod,
      vessel_name: party.vessel_name || party.vesselName || '',
      vessel_imo: party.vessel_imo || party.vesselImo || party.imo || '',
      cargo_type: cargoType,
      quantity_mt: qty,
      load_rate_mt_day: lr,
      discharge_rate_mt_day: dr,
      laytime_pol: layPol,
      laytime_pod: layPod,
      laycan_start: layStart,
      laycan_end: layEnd,
      freight_rate_usd: freight,
      rate_basis: 'PER_MT',
      commission_pct: comm,
      status: 'INDICATION',
      is_blind_offer: false,
      offer_expires_at: defaultExpiry,
      mandate_type: activeCargo?.mandateType || activeCargo?.mandate_type || 'EXCLUSIVE_MANDATE',
      mandateType: activeCargo?.mandateType || activeCargo?.mandate_type || 'EXCLUSIVE_MANDATE',
      mandate_doc_base64: activeCargo?.mandateDocBase64 || activeCargo?.mandate_doc_base64 || null,
      mandateDocBase64: activeCargo?.mandateDocBase64 || activeCargo?.mandate_doc_base64 || null,
      mandate_doc_filename: activeCargo?.mandateDocFilename || activeCargo?.mandate_doc_filename || null,
      mandateDocFilename: activeCargo?.mandateDocFilename || activeCargo?.mandate_doc_filename || null,
      notes: party.company_name || party.custom_name
        ? `Origen: Broker Desk (${party.company_name || party.custom_name})`
        : (activeCargo?.notes ? `Origen: ${activeCargo.notes}` : 'Origen: Broker Desk'),
    });
    setPipelineModalOpen(true);
  };

  // Bug 2 Fix: Normalize date with new Date(...).toISOString() in handleSubmitPipelineForm
  const handleSubmitPipelineForm = async (e) => {
    e.preventDefault();
    if (!pipelineFormData.counterparty_name || !pipelineFormData.load_port || !pipelineFormData.discharge_port) {
      showNotice('Contraparte, Puerto de Carga y Puerto de Descarga son obligatorios', 'error');
      return;
    }

    try {
      const offerExpiresAtIso = pipelineFormData.offer_expires_at
        ? new Date(pipelineFormData.offer_expires_at).toISOString()
        : null;

      const lr = pipelineFormData.load_rate_mt_day;
      const dr = pipelineFormData.discharge_rate_mt_day;
      const lPol = pipelineFormData.laytime_pol || 'SHINC';
      const lPod = pipelineFormData.laytime_pod || 'SHINC';
      let notesWithLaytime = pipelineFormData.notes ? String(pipelineFormData.notes).trim() : '';
      if ((lr && Number(lr) > 0) || (dr && Number(dr) > 0)) {
        const laytimeTag = `[LAYTIME: ${lr ? `${Number(lr).toLocaleString('en-US')} MT/D` : '-'} ${lPol} LOAD / ${dr ? `${Number(dr).toLocaleString('en-US')} MT/D` : '-'} ${lPod} DISCH]`;
        if (!notesWithLaytime.includes('[LAYTIME:')) {
          notesWithLaytime = notesWithLaytime ? `${notesWithLaytime} | ${laytimeTag}` : laytimeTag;
        }
      }

      const res = await createBrokerFixture({
        ...pipelineFormData,
        broker_user_id: brokerUserId,
        offer_expires_at: offerExpiresAtIso,
        notes: notesWithLaytime,
      });

      if (res?.success) {
        showNotice(`Fixture #${res.fixture?.id || ''} añadido al Pipeline con éxito`);
        setPipelineModalOpen(false);
        if (res.fixture) {
          setFixtures((prev) => {
            const updated = [res.fixture, ...prev];
            setKpis(computeKpisFromFixtures(updated));
            return updated;
          });
        }
        loadFixturesData();
      }
    } catch (err) {
      console.error('[BrokerDesk] Error creating fixture:', err);
      showNotice(err.message || 'Error al guardar el fixture en DataBridge', 'error');
    }
  };

  // Disparar envío formal de Oferta Ciega al Portal Cargador
  const handleSendBlindOfferToCharterer = async (fixture) => {
    if (!fixture || !fixture.id) return;
    setIsLoadingFixtures(true);
    try {
      const validityHours = Number(fixture.validity_hours) || 24;
      const expiryDateIso = new Date(Date.now() + validityHours * 60 * 60 * 1000).toISOString();

      const res = await updateBrokerFixture({
        id: fixture.id,
        broker_user_id: brokerUserId,
        blind_status: 'sent_blind',
        status: 'FIRM_OFFER',
        offer_expires_at: expiryDateIso,
      });

      showNotice(`Oferta Ciega #${fixture.id} enviada al Portal Cargador con éxito (blind_status: sent_blind)`);
      setFixtures((prev) =>
        prev.map((item) =>
          item.id === fixture.id
            ? { ...item, blind_status: 'sent_blind', status: 'FIRM_OFFER', offer_expires_at: expiryDateIso }
            : item
        )
      );
      await loadFixturesData();
    } catch (err) {
      console.error('[BrokerDesk] Error sending blind offer to charterer:', err);
      showNotice(err.message || 'Error al enviar oferta ciega', 'error');
    } finally {
      setIsLoadingFixtures(false);
    }
  };

  // Disparar envío formal de Oferta Ciega al Cliente por Email Automático (Resend) y generar Deal Room
  const handleSendClientOffer = async (fixture, fallbackEmail = '') => {
    if (!fixture || !fixture.id) return;
    const rate = Number(clientOfferRate || fixture.client_offer_rate_usd || fixture.freight_rate_usd || fixture.freight_rate || 0);
    if (!rate || rate <= 0) {
      showNotice('Por favor indique una tarifa de flete ciega válida mayor a 0 USD/MT', 'error');
      return;
    }
    const targetEmail = (clientOfferEmail || fallbackEmail || fixture.client_email || '').trim();
    if (!targetEmail) {
      showNotice('Por favor indique el email del cliente destinatario', 'error');
      return;
    }

    setIsSendingClientOffer(true);
    setClientOfferResult(null);

    try {
      const res = await fetch('/api/send-client-offer', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-role': 'BROKER',
          'x-user-id': brokerUserId || 'broker',
        },
        body: JSON.stringify({
          fixtureId: fixture.id,
          offerRateUsd: rate,
          rateBasis: fixture.rate_basis || 'PER_MT',
          terms: 'FIOST 1/1',
          validityHours: 48,
          notes: clientOfferNotes || '',
          recipientEmailOverride: targetEmail,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.ok) {
        showNotice(data.error || 'Error al procesar el envío de la oferta al cliente', 'error');
        setIsSendingClientOffer(false);
        return;
      }

      setClientOfferResult(data);
      if (data.email_sent) {
        showNotice(`Oferta ciega enviada con éxito a ${data.client_email} vía Resend`, 'success');
      } else {
        showNotice(`Oferta registrada en base de datos. ${data.email_error ? 'Aviso Resend: ' + data.email_error : 'Email no enviado'}. Enlace directo generado disponible.`, 'info');
      }

      // Actualizar estado reactivo de fixtures
      setFixtures((prev) =>
        prev.map((item) =>
          item.id === fixture.id
            ? {
                ...item,
                client_offer_sent_at: new Date().toISOString(),
                client_offer_rate_usd: rate,
                client_offer_notes: clientOfferNotes || '',
                client_email: data.client_email || targetEmail,
                client_name: data.client_name || item.client_name,
                client_is_registered: data.is_registered,
                client_response_status: 'PENDING',
                blind_status: 'sent_to_charterer',
              }
            : item
        )
      );

      await loadFixturesData();
    } catch (err) {
      console.error('[BrokerDesk] Error sending client offer:', err);
      showNotice('Error de conexión al enviar la oferta al cliente', 'error');
    } finally {
      setIsSendingClientOffer(false);
    }
  };

  // Enviar Borrador de Recap al Armador vía Resend / Magic Link
  const handleSendOwnerRecapEmail = async (fixture) => {
    if (!fixture) return;
    const fixId = fixture.id;
    const targetEmail = (
      ownerRecapEmailOverrides[fixId] !== undefined
        ? ownerRecapEmailOverrides[fixId]
        : (fixture.recap_owner_email || fixture.counterparty_email || fixture.owner_email || '')
    ).trim();

    if (!targetEmail) {
      showNotice('Por favor indique el email del armador destinatario', 'error');
      return;
    }

    setIsSendingOwnerRecapMap((prev) => ({ ...prev, [fixId]: true }));
    setOwnerRecapResultMap((prev) => ({ ...prev, [fixId]: null }));

    try {
      const activeWf = pipelineWorkflowsMap[fixId];
      const br = activeWf?.broker_draft_json || {};

      const res = await fetch('/api/send-owner-recap', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-role': 'BROKER',
          'x-user-id': brokerUserId || 'broker',
        },
        body: JSON.stringify({
          fixtureId: fixId,
          ownerEmailOverride: targetEmail,
          recapNotes: ownerRecapNotesMap[fixId] || br.notes || '',
          vesselName: fixture.vessel_name || fixture.linked_vessel_name || '',
          vesselImo: fixture.vessel_imo || fixture.linked_vessel_imo || '',
          laycan: fixture.laycan_start && fixture.laycan_end ? `${fixture.laycan_start} - ${fixture.laycan_end}` : undefined,
          terms: br.freightTerms || fixture.rate_basis || 'FIOST',
          rateUsd: br.freightRateUsd ?? fixture.owner_quoted_rate_usd ?? fixture.freight_rate_usd,
          rateBasis: fixture.rate_basis || 'PER_MT',
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.ok) {
        showNotice(data.error || 'Error al enviar el borrador de recap al armador', 'error');
        setIsSendingOwnerRecapMap((prev) => ({ ...prev, [fixId]: false }));
        return;
      }

      setOwnerRecapResultMap((prev) => ({ ...prev, [fixId]: data }));
      if (data.email_sent) {
        showNotice(`Borrador de Recap enviado con éxito a ${data.owner_email} vía Resend`, 'success');
      } else {
        showNotice(`Borrador de Recap registrado. ${data.email_error ? 'Aviso Resend: ' + data.email_error : 'Email no enviado'}. Enlace disponible.`, 'info');
      }

      // Actualizar reactivamente el listado de fixtures
      setFixtures((prev) =>
        prev.map((item) =>
          item.id === fixId
            ? {
                ...item,
                recap_owner_sent_at: new Date().toISOString(),
                recap_owner_email: data.owner_email || targetEmail,
                owner_recap_status: 'PENDING',
              }
            : item
        )
      );

      await loadFixturesData();
      if (fixId) {
        setDrawerFixtureId(fixId);
      }
    } catch (err) {
      console.error('[BrokerDesk] Error sending owner recap:', err);
      showNotice('Error de conexión al enviar borrador de recap', 'error');
    } finally {
      setIsSendingOwnerRecapMap((prev) => ({ ...prev, [fixId]: false }));
    }
  };

  // Enviar Fixture Recap Definitivo al Cargador vía Resend / Deal Room
  const handleSendFinalRecapEmail = async (fixture) => {
    if (!fixture) return;
    const fixId = fixture.id;
    const targetEmail = (
      finalRecapEmailOverrides[fixId] !== undefined
        ? finalRecapEmailOverrides[fixId]
        : (fixture.final_recap_email || fixture.client_email || '')
    ).trim();

    if (!targetEmail) {
      showNotice('Por favor indique el email del cargador destinatario', 'error');
      return;
    }

    setIsSendingFinalRecapMap((prev) => ({ ...prev, [fixId]: true }));
    setFinalRecapResultMap((prev) => ({ ...prev, [fixId]: null }));

    try {
      const activeWf = pipelineWorkflowsMap[fixId];
      const br = activeWf?.broker_draft_json || activeWf?.final_recap_json || {};

      const res = await fetch('/api/send-final-recap', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-role': 'BROKER',
          'x-user-id': brokerUserId || 'broker',
        },
        body: JSON.stringify({
          fixtureId: fixId,
          clientEmailOverride: targetEmail,
          recapNotes: finalRecapNotesMap[fixId] || '',
          terms: br.freightTerms || fixture.terms || 'FIOST 1/1',
          rateUsd: fixture.client_offer_rate_usd ?? fixture.freight_rate_usd,
          rateBasis: fixture.rate_basis || 'PER_MT',
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.ok) {
        showNotice(data.error || 'Error al enviar el Fixture Recap Definitivo al cargador', 'error');
        setIsSendingFinalRecapMap((prev) => ({ ...prev, [fixId]: false }));
        return;
      }

      setFinalRecapResultMap((prev) => ({ ...prev, [fixId]: data }));
      if (data.email_sent) {
        showNotice(`Fixture Recap Definitivo enviado con éxito a ${data.client_email} vía Resend`, 'success');
      } else {
        showNotice(`Fixture Recap Definitivo registrado. ${data.email_error ? 'Aviso Resend: ' + data.email_error : 'Email no enviado'}. Enlace disponible.`, 'info');
      }

      // Actualizar reactivamente el listado de fixtures
      setFixtures((prev) =>
        prev.map((item) =>
          item.id === fixId
            ? {
                ...item,
                final_recap_sent_at: new Date().toISOString(),
                final_recap_email: data.client_email || targetEmail,
                charterer_recap_status: 'PENDING',
              }
            : item
        )
      );

      await loadFixturesData();
      if (fixId) {
        setDrawerFixtureId(fixId);
      }
    } catch (err) {
      console.error('[BrokerDesk] Error sending final recap:', err);
      showNotice('Error de conexión al enviar Fixture Recap Definitivo', 'error');
    } finally {
      setIsSendingFinalRecapMap((prev) => ({ ...prev, [fixId]: false }));
    }
  };

  // Enviar Solicitud de PDA a Consignatario vía Resend / Magic Link
  const handleSendPdaInvite = async (fixture) => {
    if (!fixture) return;
    const fixId = fixture.id;
    const portRole = pdaInvitePortRoleMap[fixId] || 'POL';
    const portName = portRole === 'POL' ? fixture.load_port : fixture.discharge_port;
    const agencyEmail = (pdaInviteAgencyEmailMap[fixId] || '').trim();
    const agencyName = (pdaInviteAgencyNameMap[fixId] || '').trim();
    const protectAgencyNomination = Boolean(pdaInviteProtectMap[fixId]);

    if (!agencyEmail) {
      showNotice('Por favor indique el email de la agencia consignataria', 'error');
      return;
    }

    setIsSendingPdaInviteMap((prev) => ({ ...prev, [fixId]: true }));
    setPdaInviteResultMap((prev) => ({ ...prev, [fixId]: null }));

    try {
      const res = await fetch('/api/send-pda-invite', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-role': 'BROKER',
          'x-user-id': brokerUserId || 'broker',
        },
        body: JSON.stringify({
          fixtureId: fixId,
          portRole,
          portName,
          agencyName: agencyName || 'Agencia Consignataria',
          agencyEmail,
          protectAgencyNomination,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.ok) {
        showNotice(data.error || 'Error al enviar la solicitud de PDA al consignatario', 'error');
        setIsSendingPdaInviteMap((prev) => ({ ...prev, [fixId]: false }));
        return;
      }

      setPdaInviteResultMap((prev) => ({ ...prev, [fixId]: data }));
      if (data.email_sent) {
        showNotice(`Solicitud de PDA enviada con éxito a ${agencyEmail} vía Resend`, 'success');
      } else {
        showNotice(`Solicitud de PDA registrada. ${data.email_error ? 'Aviso Resend: ' + data.email_error : 'Email no enviado'}. Enlace disponible.`, 'info');
      }

      await loadFixturesData();
    } catch (err) {
      console.error('[BrokerDesk] Error sending PDA invite:', err);
      showNotice('Error de conexión al enviar la solicitud de PDA', 'error');
    } finally {
      setIsSendingPdaInviteMap((prev) => ({ ...prev, [fixId]: false }));
    }
  };

  // Submit Linked Blind Offer to Charterer Portal
  const handleSubmitLinkedBlindOffer = async (e) => {
    e.preventDefault();
    if (!linkedBlindFormData.freightRateUsd || Number(linkedBlindFormData.freightRateUsd) <= 0) {
      showNotice('Por favor introduce un flete ofertado válido mayor que 0 USD/MT', 'error');
      return;
    }

    try {
      setIsLoadingFixtures(true);
      const c = linkedBlindFormData.activeCargo;
      const validityHours = Number(linkedBlindFormData.validityHours) || 24;
      const expiryDateIso = new Date(Date.now() + validityHours * 60 * 60 * 1000).toISOString();

      const isTbn = Boolean(linkedBlindFormData.isTbn);
      const vesselName = isTbn ? 'TBN' : (linkedBlindFormData.vesselName || 'TBN');
      const vesselImo = isTbn ? null : (linkedBlindFormData.vesselImo || null);
      const brokerName =
        (typeof window !== 'undefined' && (
          window.brokerCompanyName ||
          window.brokerName ||
          window.currentUser?.company_name ||
          window.currentUser?.org_name ||
          window.session?.orgName ||
          window.session?.company_name ||
          window.localStorage?.getItem('seacharter_broker_company') ||
          window.localStorage?.getItem('seacharter_broker_name')
        )) || 'Mesa Bróker Verificada';

      const payload = {
        broker_user_id: brokerUserId,
        broker_display_name: brokerName,
        cargo_inquiry_id: c?.id || null,
        cargo_route_id: c?.cargo_route_id || c?.route_id || null,
        counterparty_name: c?.shipper_plan_tier === 'pro'
          ? 'CARGADOR PRO (Confidencial)'
          : 'CARGADOR DIRECTO (Confidencial)',
        load_port: c?.polName || c?.loadPort || c?.load_port || 'POL',
        discharge_port: c?.podName || c?.dischargePort || c?.discharge_port || 'POD',
        cargo_type: c?.cargoProduct || c?.cargoType || 'Granel',
        quantity_mt: Number(c?.cargoQtyMt || c?.quantity_mt || 5000),
        laycan_start: c?.laydaysStartAt ? String(c.laydaysStartAt).slice(0, 10) : (c?.laycan_start ? String(c.laycan_start).slice(0, 10) : null),
        laycan_end: c?.cancellingAt ? String(c.cancellingAt).slice(0, 10) : (c?.laycan_end ? String(c.laycan_end).slice(0, 10) : null),
        freight_rate_usd: Number(linkedBlindFormData.freightRateUsd),
        rate_basis: 'PER_MT',
        commission_pct: Number(linkedBlindFormData.commissionPct) || 1.25,
        offer_expires_at: expiryDateIso,
        validity_hours: validityHours,
        vessel_name: vesselName,
        vessel_imo: vesselImo,
        owner_name: linkedBlindFormData.ownerName,
        company_id: linkedBlindFormData.ownerCompanyId || null,
        is_tbn: isTbn,
        is_blind_offer: true,
        blind_status: 'awaiting_owner_quote',
        owner_confirmation_status: 'PENDING_OWNER_QUOTE',
        sourceType: 'BROKER_RFQ',
        status: 'INDICATION',
        shipper_plan_tier: c?.shipper_plan_tier || 'pro',
        cargo_source: 'charterer_portal',
        mandate_type: linkedBlindFormData.mandateType || c?.mandateType || c?.mandate_type || 'EXCLUSIVE_MANDATE',
        mandateType: linkedBlindFormData.mandateType || c?.mandateType || c?.mandate_type || 'EXCLUSIVE_MANDATE',
        mandate_doc_base64: linkedBlindFormData.mandateDocBase64 || c?.mandateDocBase64 || c?.mandate_doc_base64 || null,
        mandateDocBase64: linkedBlindFormData.mandateDocBase64 || c?.mandateDocBase64 || c?.mandate_doc_base64 || null,
        mandate_doc_filename: linkedBlindFormData.mandateDocFilename || c?.mandateDocFilename || c?.mandate_doc_filename || null,
        mandateDocFilename: linkedBlindFormData.mandateDocFilename || c?.mandateDocFilename || c?.mandate_doc_filename || null,
        notes: linkedBlindFormData.notes || `Consulta RFQ vinculada a ${linkedBlindFormData.ownerName} (Doble Ciego)`,
      };

      const res = await createLinkedBlindOffer(payload);
      const createdFixture = res?.fixture || { ...payload, id: `FX-${Date.now().toString().slice(-4)}` };

      // Registrar la solicitud vinculada en el Portal Armador (solo si DataBridge no creó ya la fila)
      if (c?.id && !createdFixture?.owner_inquiry_id) {
        try {
          await fetch(`/api/v1/owner/inquiries/${c.id}/action`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'link_broker_rfq',
              sourceType: 'BROKER_RFQ',
              brokerFixtureId: createdFixture.id,
              brokerUserId,
              brokerName,
              owner_org_id: linkedBlindFormData.ownerCompanyId || null,
              vessel_imo: vesselImo || null,
              privateOrderId: c?.isPrivateOrder ? c.id : undefined,
              mandateType: linkedBlindFormData.mandateType || c?.mandateType || c?.mandate_type || 'EXCLUSIVE_MANDATE',
              mandateDocBase64: linkedBlindFormData.mandateDocBase64 || c?.mandateDocBase64 || c?.mandate_doc_base64 || null,
              mandateDocFilename: linkedBlindFormData.mandateDocFilename || c?.mandateDocFilename || c?.mandate_doc_filename || null,
            }),
          });
        } catch (linkErr) {
          console.warn('[BrokerDesk] Error linking inquiry to broker RFQ:', linkErr);
        }
      }

      showNotice(`Consulta de cotización #${createdFixture.id} enviada al Armador con éxito (blind_status: awaiting_owner_quote)`);
      setLinkedBlindModalOpen(false);

      setFixtures((prev) => {
        const updated = [createdFixture, ...prev];
        setKpis(computeKpisFromFixtures(updated));
        return updated;
      });
      loadFixturesData();
    } catch (err) {
      console.error('[BrokerDesk] Error sending linked blind offer:', err);
      showNotice(err.message || 'Error al enviar consulta al armador', 'error');
    } finally {
      setIsLoadingFixtures(false);
    }
  };

  const getInitialBrokerProfile = (bId) => {
    let saved = {};
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const raw = window.localStorage.getItem(`seacharter_broker_profile_${bId || 'default'}`);
        if (raw) saved = JSON.parse(raw);
      } catch (_) {}
    }
    const name = (typeof window !== 'undefined' && (
      saved.broker_name ||
      window.brokerCompanyName ||
      window.currentUser?.company_name ||
      window.currentUser?.org_name ||
      window.session?.orgName ||
      window.session?.company_name ||
      window.session?.user?.company_name ||
      window.localStorage?.getItem('seacharter_broker_company') ||
      window.localStorage?.getItem('broker_company_name')
    )) || '';

    const contact = (typeof window !== 'undefined' && (
      saved.broker_contact_name ||
      window.brokerContactName ||
      window.currentUser?.full_name ||
      window.currentUser?.name ||
      window.session?.fullName ||
      window.session?.user?.full_name ||
      window.session?.user?.name ||
      window.localStorage?.getItem('seacharter_broker_contact_name') ||
      window.localStorage?.getItem('broker_contact_name')
    )) || '';

    const email = (typeof window !== 'undefined' && (
      saved.broker_email ||
      getActiveBrokerCorporateEmail() ||
      window.currentUser?.email ||
      window.session?.email ||
      window.session?.user?.email
    )) || '';

    const phone = (typeof window !== 'undefined' && (
      saved.broker_phone ||
      window.brokerPhone ||
      window.currentUser?.phone ||
      window.currentUser?.contact_phone ||
      window.session?.phone ||
      window.session?.user?.phone ||
      window.localStorage?.getItem('seacharter_broker_phone') ||
      window.localStorage?.getItem('broker_phone')
    )) || '';

    return {
      broker_name: String(name || '').trim(),
      broker_contact_name: String(contact || '').trim(),
      broker_email: String(email || '').trim(),
      broker_phone: String(phone || '').trim(),
    };
  };

  const handleOpenUnlockNdaModal = (fixture) => {
    if (!fixture?.id) return;
    const initialProfile = getInitialBrokerProfile(brokerUserId);
    setUnlockNdaFixture(fixture);
    setUnlockNdaForm(initialProfile);
    setUnlockNdaError('');
    setUnlockNdaModalOpen(true);
  };

  // Identify and Unlock Fixture (NDA confirmed, reveal real contacts)
  const handleIdentifyAndUnlock = async (fixture, formOverrides = null) => {
    const targetFixture = fixture || unlockNdaFixture;
    if (!targetFixture?.id) return;

    if (!formOverrides && !unlockNdaModalOpen) {
      handleOpenUnlockNdaModal(targetFixture);
      return;
    }

    const currentForm = formOverrides || unlockNdaForm;
    const activeBrokerName = (currentForm.broker_name || '').trim();
    const activeBrokerContactName = (currentForm.broker_contact_name || '').trim();
    const activeBrokerEmail = (currentForm.broker_email || '').trim();
    const activeBrokerPhone = (currentForm.broker_phone || '').trim();

    if (!activeBrokerName) {
      setUnlockNdaError('Debe indicar el nombre de su empresa/mesa bróker.');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!activeBrokerEmail || !emailRegex.test(activeBrokerEmail)) {
      setUnlockNdaError('Debe indicar un email corporativo válido.');
      return;
    }

    setUnlockNdaError('');

    try {
      setIsLoadingFixtures(true);

      const res = await identifyAndUnlockFixture(targetFixture.id, {
        broker_user_id: brokerUserId || 'broker',
        broker_name: activeBrokerName,
        broker_contact_name: activeBrokerContactName,
        broker_email: activeBrokerEmail,
        broker_phone: activeBrokerPhone,
        nda_confirmed: true,
      });

      // Save confirmed profile in localStorage
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          const profileKey = `seacharter_broker_profile_${brokerUserId || 'default'}`;
          window.localStorage.setItem(profileKey, JSON.stringify({
            broker_name: activeBrokerName,
            broker_contact_name: activeBrokerContactName,
            broker_email: activeBrokerEmail,
            broker_phone: activeBrokerPhone,
          }));
          window.localStorage.setItem('seacharter_broker_company', activeBrokerName);
          if (activeBrokerContactName) window.localStorage.setItem('seacharter_broker_contact_name', activeBrokerContactName);
          window.localStorage.setItem('seacharter_broker_email', activeBrokerEmail);
          if (activeBrokerPhone) window.localStorage.setItem('seacharter_broker_phone', activeBrokerPhone);
        } catch (_) {}
      }

      setUnlockNdaModalOpen(false);
      setUnlockNdaFixture(null);

      const chartererMutual = res?.mutual_contacts?.charterer || {};
      const ownerMutual = res?.mutual_contacts?.owner || {};

      const resolvedName =
        chartererMutual.company_name ||
        chartererMutual.name ||
        res?.fixture?.client_name ||
        res?.fixture?.charterer_company_name ||
        res?.fixture?.counterparty_name ||
        res?.counterparty_name ||
        fixture.client_name ||
        fixture.charterer_company_name ||
        fixture.charterer_real_name ||
        (fixture.cargo_source === 'GUEST_INVITE' ? 'Cargador Directo' : fixture.counterparty_name) ||
        'Cargador Directo';
      const resolvedContactName =
        chartererMutual.contact_name ||
        res?.fixture?.charterer_contact_name ||
        res?.fixture?.counterparty_contact_name ||
        res?.counterparty_contact_name ||
        fixture.charterer_contact_name ||
        fixture.counterparty_contact_name ||
        null;
      const resolvedEmail =
        chartererMutual.contact_email ||
        chartererMutual.email ||
        res?.fixture?.client_email ||
        res?.fixture?.charterer_email ||
        res?.fixture?.counterparty_email ||
        res?.counterparty_email ||
        fixture.client_email ||
        fixture.charterer_email ||
        fixture.charterer_real_email ||
        'charterer@direct.com';
      const resolvedPhone =
        chartererMutual.contact_phone ||
        chartererMutual.phone ||
        res?.fixture?.charterer_phone ||
        res?.fixture?.counterparty_phone ||
        res?.counterparty_phone ||
        fixture.charterer_phone ||
        fixture.charterer_real_phone ||
        fixture.counterparty_phone ||
        null;

      const resolvedOwnerName =
        ownerMutual.company_name ||
        res?.fixture?.linked_owner_name ||
        res?.fixture?.owner_name ||
        fixture.linked_owner_name ||
        fixture.owner_name ||
        (fixture.cargo_source === 'GUEST_INVITE' ? fixture.counterparty_name : 'Armador');

      const resolvedOwnerEmail =
        ownerMutual.contact_email ||
        ownerMutual.email ||
        (fixture.cargo_source === 'GUEST_INVITE' ? fixture.counterparty_email : null);

      const resolvedVesselName =
        ownerMutual.vessel_name ||
        res?.fixture?.linked_vessel_name ||
        res?.fixture?.vessel_name ||
        fixture.linked_vessel_name ||
        fixture.vessel_name ||
        'TBN';

      const resolvedVesselImo =
        ownerMutual.vessel_imo ||
        res?.fixture?.linked_vessel_imo ||
        res?.fixture?.vessel_imo ||
        fixture.linked_vessel_imo ||
        fixture.vessel_imo ||
        null;

      const ndaUnlockedAt = res?.fixture?.nda_unlocked_at || res?.nda_unlocked_at || new Date().toISOString();

      setFixtures((prev) => {
        const updated = prev.map((item) => {
          if (item.id === fixture.id) {
            return {
              ...item,
              ...(res?.fixture || {}),
              blind_status: 'broker_identified_unlocked',
              status: 'ON_SUBS',
              nda_unlocked_at: ndaUnlockedAt,
              counterparty_name: fixture.cargo_source === 'GUEST_INVITE' ? (resolvedOwnerName || item.counterparty_name) : resolvedName,
              counterparty_contact_name: resolvedContactName,
              counterparty_email: fixture.cargo_source === 'GUEST_INVITE' ? (resolvedOwnerEmail || item.counterparty_email) : resolvedEmail,
              counterparty_phone: resolvedPhone,
              charterer_company_name: resolvedName,
              charterer_contact_name: resolvedContactName,
              charterer_email: resolvedEmail,
              charterer_phone: resolvedPhone,
              client_name: resolvedName,
              client_email: resolvedEmail,
              linked_owner_name: resolvedOwnerName,
              owner_name: resolvedOwnerName,
              linked_vessel_name: resolvedVesselName,
              vessel_name: resolvedVesselName,
              linked_vessel_imo: resolvedVesselImo,
              vessel_imo: resolvedVesselImo,
              mutual_contacts: res?.mutual_contacts || {
                charterer: {
                  company_name: resolvedName,
                  contact_name: resolvedContactName,
                  contact_email: resolvedEmail,
                  contact_phone: resolvedPhone,
                },
                owner: {
                  company_name: resolvedOwnerName,
                  contact_email: resolvedOwnerEmail,
                  vessel_name: resolvedVesselName,
                  vessel_imo: resolvedVesselImo,
                }
              },
            };
          }
          return item;
        });
        setKpis(computeKpisFromFixtures(updated));
        return updated;
      });

      const emailNotice = res?.email_sent
        ? ' Correo de confirmación enviado al cliente vía Resend.'
        : (res?.email_error ? ` (Aviso Resend: ${res.email_error})` : '');

      showNotice(`Doble ciego desbloqueado con éxito para Fixture #${fixture.id}. Contacto real disponible.${emailNotice}`);
      loadFixturesData();
    } catch (err) {
      console.error('[BrokerDesk] Error identifying fixture:', err);
      showNotice(err.message || 'Error al desbloquear el fixture', 'error');
    } finally {
      setIsLoadingFixtures(false);
    }
  };

  // Open Modal to Review Linked Vessel
  const handleOpenReviewVesselModal = (fixture) => {
    setReviewVesselFixture(fixture);
    const initialOwnerName = fixture.linked_owner_name || fixture.owner_name || fixture.shipowner_name || '';
    const rawVesselName = fixture.linked_vessel_name || fixture.vessel_name || '';
    const initialVesselName = rawVesselName === 'TBN' ? '' : rawVesselName;
    const initialVesselImo = fixture.linked_vessel_imo || fixture.vessel_imo || '';
    const isTbn = Boolean(fixture.is_tbn || rawVesselName === 'TBN' || !rawVesselName);

    setReviewVesselFormData({
      vesselName: initialVesselName,
      vesselImo: initialVesselImo,
      isTbn,
      ownerName: initialOwnerName,
      freightRateUsd: fixture.freight_rate_usd != null ? String(fixture.freight_rate_usd) : (fixture.freight_rate != null ? String(fixture.freight_rate) : ''),
      commissionPct: fixture.commission_pct != null ? Number(fixture.commission_pct) : 1.25,
      offerExpiresAt: fixture.offer_expires_at ? new Date(fixture.offer_expires_at).toISOString().slice(0, 16) : '',
      notes: fixture.notes || '',
    });
    setReviewVesselModalOpen(true);
  };

  // Save changes to linked vessel / offer
  const handleSaveReviewVessel = async (e) => {
    e.preventDefault();
    if (!reviewVesselFixture?.id) return;

    try {
      setIsLoadingFixtures(true);
      const isTbn = Boolean(reviewVesselFormData.isTbn);
      const vName = isTbn ? 'TBN' : (reviewVesselFormData.vesselName || 'TBN');
      const vImo = isTbn ? null : (reviewVesselFormData.vesselImo || null);

      const res = await updateLinkedVessel(reviewVesselFixture.id, {
        broker_user_id: brokerUserId,
        vessel_name: vName,
        vessel_imo: vImo,
        owner_name: reviewVesselFormData.ownerName || '',
        is_tbn: isTbn,
        freight_rate_usd: Number(reviewVesselFormData.freightRateUsd),
        commission_pct: Number(reviewVesselFormData.commissionPct),
        offer_expires_at: reviewVesselFormData.offerExpiresAt ? new Date(reviewVesselFormData.offerExpiresAt).toISOString() : undefined,
        notes: reviewVesselFormData.notes,
      });

      setFixtures((prev) => {
        const updated = prev.map((item) => {
          if (item.id === reviewVesselFixture.id) {
            return {
              ...item,
              ...(res?.fixture || {}),
              vessel_name: vName,
              vessel_imo: vImo,
              is_tbn: isTbn,
              owner_name: reviewVesselFormData.ownerName,
              freight_rate_usd: Number(reviewVesselFormData.freightRateUsd),
              commission_pct: Number(reviewVesselFormData.commissionPct),
            };
          }
          return item;
        });
        setKpis(computeKpisFromFixtures(updated));
        return updated;
      });

      showNotice(`Buque y términos del Fixture #${reviewVesselFixture.id} revisados con éxito`);
      setReviewVesselModalOpen(false);
      setReviewVesselFixture(null);
      loadFixturesData();
    } catch (err) {
      console.error('[BrokerDesk] Error updating linked vessel:', err);
      showNotice(err.message || 'Error al actualizar buque vinculado', 'error');
    } finally {
      setIsLoadingFixtures(false);
    }
  };

  // Open Dossier Modal for PRO cargo (Photos / Stowage H18)
  const [isDownloadingMandate, setIsDownloadingMandate] = useState(false);
  const [isValidatingMandate, setIsValidatingMandate] = useState(false);

  const handleDownloadBrokerMandate = async (cargo) => {
    if (!cargo?.id && !cargo?.chartererCargoId) return;
    const inqId = cargo.id || cargo.chartererCargoId;
    setIsDownloadingMandate(true);
    try {
      const res = await fetch(`/api/v1/owner/inquiries/${inqId}/proof?viewer=broker`, {
        headers: { Accept: 'application/json', 'x-role': 'BROKER' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.dataUrl) {
        throw new Error(data?.error || 'No se pudo obtener el documento de mandato');
      }
      const a = document.createElement('a');
      a.href = data.dataUrl;
      a.download = data.fileName || 'Mandato_Verificado.pdf';
      a.target = '_blank';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showNotice('Mandato original abierto/descargado correctamente', 'success');
    } catch (err) {
      console.error('[BrokerDesk] Error downloading mandate:', err);
      showNotice(err.message || 'Error al descargar mandato original', 'error');
    } finally {
      setIsDownloadingMandate(false);
    }
  };

  const handleValidateMandateByBroker = async (cargo) => {
    if (!cargo?.id && !cargo?.chartererCargoId) return;
    const inqId = cargo.id || cargo.chartererCargoId;
    setIsValidatingMandate(true);
    try {
      const res = await fetch(`/api/v1/owner/inquiries/${inqId}?viewer=broker`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-role': 'BROKER' },
        body: JSON.stringify({ action: 'validate_mandate' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Error al validar mandato');
      }
      showNotice('Mandato validado para armadores exitosamente', 'success');
      if (dossierCargo && (dossierCargo.id === inqId || dossierCargo.chartererCargoId === inqId)) {
        setDossierCargo((prev) => ({
          ...prev,
          mandate_status: 'VERIFIED_BY_BROKER',
          mandateStatus: 'VERIFIED_BY_BROKER',
          mandateProof: {
            ...(prev?.mandateProof || {}),
            status: 'VERIFIED_BY_BROKER',
          },
        }));
      }
      setOpenCargoes((prev) => prev.map((c) => {
        if (c.id === inqId || c.chartererCargoId === inqId) {
          return {
            ...c,
            mandate_status: 'VERIFIED_BY_BROKER',
            mandateStatus: 'VERIFIED_BY_BROKER',
            mandateProof: {
              ...(c?.mandateProof || {}),
              status: 'VERIFIED_BY_BROKER',
            },
          };
        }
        return c;
      }));
    } catch (err) {
      console.error('[BrokerDesk] Error validating mandate:', err);
      showNotice(err.message || 'Error al validar mandato', 'error');
    } finally {
      setIsValidatingMandate(false);
    }
  };

  const handleOpenDossierModal = (cargo) => {
    setDossierCargo(cargo);
    setDossierModalOpen(true);
  };

  // Open Modal to Emit Fixture Recap (On Subs / Final Clean)
  const handleOpenFixtureRecapModal = (fixture, initialMode = 'on_subs') => {
    if (!fixture) return;
    setRecapModalFixture(fixture);
    const mode = initialMode || 'on_subs';
    setRecapModalMode(mode);
    setRecapModalRecipient('charterer');
    setRecapModalText(buildBrokerFixtureRecapText(fixture, { mode }));
    setCopiedRecapModal(false);
    setRecapModalOpen(true);
  };

  const handleSwitchRecapMode = (mode) => {
    setRecapModalMode(mode);
    if (recapModalFixture) {
      setRecapModalText(buildBrokerFixtureRecapText(recapModalFixture, { mode }));
    }
  };

  const handleCopyRecapModalText = () => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(recapModalText);
      setCopiedRecapModal(true);
      setTimeout(() => setCopiedRecapModal(false), 2500);
      showNotice('Fixture Recap copiado al portapapeles con éxito');
    }
    handlePersistRecap('copy');
  };

  // Persistir Recap en historial DataBridge con fallback local
  const handlePersistRecap = async (triggerType = 'copy') => {
    if (!recapModalFixture) return;
    try {
      const modalChartererEmail = (
        recapModalFixture.charterer_email ||
        recapModalFixture.counterparty_email ||
        recapModalFixture.contact_email ||
        ''
      );
      const modalMatchedOwner = Array.isArray(contacts)
        ? contacts.find(
            (c) =>
              c.company_name &&
              (c.company_name.toLowerCase() ===
                (recapModalFixture.linked_owner_name || recapModalFixture.owner_name || '').toLowerCase())
          )
        : null;
      const modalOwnerEmail = (
        recapModalFixture.linked_owner_email ||
        recapModalFixture.owner_email ||
        recapModalFixture.shipowner_email ||
        modalMatchedOwner?.contact_email ||
        modalMatchedOwner?.email ||
        ''
      );
      const selectedEmail = recapModalRecipient === 'charterer' ? modalChartererEmail : modalOwnerEmail;

      const recapEntry = {
        id: `recap_${recapModalFixture.id}_${Date.now()}`,
        fixture_id: recapModalFixture.id,
        mode: recapModalMode,
        recipient_role: recapModalRecipient,
        recipient_email: selectedEmail || '',
        recap_text: recapModalText,
        created_at: new Date().toISOString(),
        trigger_type: triggerType,
        load_port: recapModalFixture.load_port,
        discharge_port: recapModalFixture.discharge_port,
        cargo_type: recapModalFixture.cargo_type,
        quantity_mt: Number(recapModalFixture.quantity_mt) || 0,
        freight_rate_usd: recapModalFixture.freight_rate_usd,
        rate_basis: recapModalFixture.rate_basis || 'USD/MT',
        freight_terms: recapModalFixture.freight_terms || 'FIOST bss 1/1',
        commission_pct: recapModalFixture.commission_pct || 1.25,
        charterer_cargo_id: recapModalFixture.charterer_cargo_id || recapModalFixture.cargo_inquiry_id,
        charterer_company_name: (recapModalFixture.charterer_company_name && !recapModalFixture.charterer_company_name.includes('Confidencial') && recapModalFixture.charterer_company_name) || recapModalFixture.counterparty_name,
        charterer_email: modalChartererEmail,
        owner_name: recapModalFixture.linked_owner_name || recapModalFixture.owner_name || recapModalFixture.shipowner_name,
        owner_email: modalOwnerEmail,
        vessel_name: recapModalFixture.linked_vessel_name || recapModalFixture.vessel_name,
        vessel_imo: recapModalFixture.linked_vessel_imo || recapModalFixture.vessel_imo,
        is_tbn: recapModalFixture.is_tbn,
        owner_confirmed: isFixtureOwnerConfirmed(recapModalFixture),
        owner_confirmed_at: recapModalFixture.owner_confirmation_at || recapModalFixture.owner_confirmed_at || null,
        created_by_broker_user_id: brokerUserId,
        broker_user_id: brokerUserId,
      };

      await saveBrokerFixtureRecap(recapEntry);
    } catch (err) {
      if (err?.requiresOwnerConfirmation || err?.status === 409) {
        showNotice('Pre-requisito pendiente: El servidor requiere confirmación previa del armador para registrar el Final Recap.', 'warning');
        return;
      }
      console.warn('[BrokerDesk] Fallback al persistir recap en historial:', err);
    }
  };

  // Toggle/confirm owner offer and nomination
  const handleToggleOwnerConfirmation = async (fixture) => {
    if (!fixture) return;
    const currentlyConfirmed = isFixtureOwnerConfirmed(fixture);
    const nextConfirmed = !currentlyConfirmed;
    const nowIso = nextConfirmed ? new Date().toISOString() : null;

    let nextNotes = fixture.notes ? String(fixture.notes) : '';
    if (nextConfirmed) {
      if (!nextNotes.includes('[OWNER_CONFIRMED')) {
        nextNotes = nextNotes ? `${nextNotes} | [OWNER_CONFIRMED: ${nowIso.slice(0, 16)}]` : `[OWNER_CONFIRMED: ${nowIso.slice(0, 16)}]`;
      }
    } else {
      nextNotes = nextNotes.replace(/\s*\|\s*\[OWNER_CONFIRMED:[^\]]+\]/g, '').replace(/\[OWNER_CONFIRMED:[^\]]+\]/g, '').trim();
    }

    // Actualización optimista de fixtures
    setFixtures((prev) =>
      prev.map((f) =>
        f.id === fixture.id
          ? {
              ...f,
              owner_confirmed: nextConfirmed,
              owner_confirmation_at: nowIso,
              notes: nextNotes,
            }
          : f
      )
    );

    // Si el modal de recap está abierto en este fixture, sincronizarlo
    if (recapModalFixture && recapModalFixture.id === fixture.id) {
      const updatedFixture = {
        ...recapModalFixture,
        owner_confirmed: nextConfirmed,
        owner_confirmation_at: nowIso,
        notes: nextNotes,
      };
      setRecapModalFixture(updatedFixture);
      setRecapModalText(buildBrokerFixtureRecapText(updatedFixture, { mode: recapModalMode }));
    }

    try {
      await updateBrokerFixture({
        id: fixture.id,
        broker_user_id: brokerUserId,
        owner_confirmed: nextConfirmed,
        owner_confirmation_at: nowIso,
        notes: nextNotes,
      });
      showNotice(
        nextConfirmed
          ? 'Confirmación del armador registrada en el expediente'
          : 'Confirmación del armador revocada'
      );
      loadFixturesData();
    } catch (err) {
      console.error('[BrokerDesk] Error toggling owner confirmation:', err);
      showNotice(err.message || 'Error al actualizar confirmación del armador', 'error');
      loadFixturesData();
    }
  };

  // Quick Change Status on Fixture Card
  const handleQuickStatusChange = async (fixtureId, newStatus) => {
    // Actualización optimista de fixtures y KPIs
    setFixtures((prev) => {
      const updated = prev.map((f) => (f.id === fixtureId ? { ...f, status: newStatus } : f));
      setKpis(computeKpisFromFixtures(updated));
      return updated;
    });

    try {
      const res = await updateBrokerFixture({
        id: fixtureId,
        broker_user_id: brokerUserId,
        status: newStatus,
      });
      if (res?.success) {
        const statusObj = FIXTURE_STATUSES.find((s) => s.id === newStatus);
        const statusLabel = statusObj?.label || newStatus;
        showNotice(`Estado de Fixture actualizado a ${statusLabel}`);
        loadFixturesData();
      }
    } catch (err) {
      console.error('[BrokerDesk] Error updating status:', err);
      showNotice(err.message || 'Error al actualizar el estado', 'error');
      loadFixturesData();
    }
  };

  const handleOpenRecapModal = (fixture) => handleOpenFixtureRecapModal(fixture);

  // Closed-loop Fixture Recap & Charter Party handlers
  const handleOpenBrokerDraftModal = (fixture, workflow) => {
    if (!fixture) return;
    const ch = workflow?.charterer_details_json || {};
    const br = workflow?.broker_draft_json || {};
    setBrokerDraftFormData({
      freightRateUsd: br.freightRateUsd ?? ch.freightRateUsd ?? fixture.freight_rate_usd ?? '',
      freightTerms: br.freightTerms || ch.freightTerms || fixture.rate_basis || 'FIOST',
      laytimeTerms: br.laytimeTerms || ch.laytimeTerms || 'SHINC',
      demurrageRateUsd: br.demurrageRateUsd || 4500,
      despatchRateUsd: br.despatchRateUsd || 2250,
      loadRate: br.loadRate || ch.loadRate || (fixture.load_rate_mt_day ? `${fixture.load_rate_mt_day} MT/day` : (fixture.load_laytime_terms || '')),
      dischargeRate: br.dischargeRate || ch.dischargeRate || (fixture.discharge_rate_mt_day ? `${fixture.discharge_rate_mt_day} MT/day` : (fixture.discharge_laytime_terms || '')),
      lawArbitration: br.lawArbitration || 'English Law, London Arbitration (LMAA Terms)',
      brokerageCommission: br.brokerageCommission || `${fixture.commission_pct || 1.25}% on gross freight, deadfreight and demurrage`,
      notes: br.notes || '',
    });
    setBrokerDraftRecapModalOpen(true);
  };

  const handleSubmitBrokerDraftToOwner = async (e) => {
    if (e) e.preventDefault();
    if (!drawerFixture) return;
    const activeWf = pipelineWorkflowsMap[drawerFixture.id];
    setIsDispatchingWorkflow(true);
    try {
      const res = await brokerSendToOwner({
        workflow_id: activeWf?.id,
        fixture_id: drawerFixture.id,
        inquiry_id: drawerFixture.charterer_cargo_id || activeWf?.inquiry_id,
        ...brokerDraftFormData,
        broker_draft: { ...brokerDraftFormData },
        broker_draft_json: { ...brokerDraftFormData },
        role: 'BROKER',
      });
      if (res?.workflow) {
        setPipelineWorkflowsMap((prev) => ({
          ...prev,
          [drawerFixture.id]: res.workflow,
        }));
      }
      setBrokerDraftRecapModalOpen(false);
      showNotice('Borrador de Recap enviado al Armador (Sistema) con éxito');
    } catch (err) {
      console.error('[BrokerDesk] Error sending draft to owner:', err);
      showNotice(err.message || 'Error al enviar borrador al armador', 'error');
    } finally {
      setIsDispatchingWorkflow(false);
    }
  };

  const handleOpenBrokerConsolidateModal = (fixture, workflow) => {
    if (!fixture) return;
    const ow = workflow?.owner_proposal_json || {};
    const br = workflow?.broker_draft_json || {};
    const ch = workflow?.charterer_details_json || {};
    const fn = workflow?.final_recap_json || {};
    setBrokerConsolidateFormData({
      vesselName: ow.vesselName || fixture.linked_vessel_name || 'M/V ',
      vesselImo: ow.vesselImo || fixture.linked_vessel_imo || '',
      flag: ow.flag || 'Liberia',
      dwt: ow.dwt || fixture.quantity_mt || '',
      gears: ow.gears || 'Gearless',
      vesselClass: ow.vesselClass || 'DNV / LR',
      freightRateUsd: fn.freightRateUsd ?? br.freightRateUsd ?? fixture.freight_rate_usd ?? '',
      freightBase: fn.freightBase || 'per metric ton FIOST 1 safe port to 1 safe port',
      laycanStart: fn.laycanStart || fixture.laydays_start_at || '',
      laycanEnd: fn.laycanEnd || fixture.cancelling_at || '',
      brokerageCommission: br.brokerageCommission || `${fixture.commission_pct || 1.25}% on gross freight, deadfreight and demurrage`,
      notes: fn.notes || '',
    });
    setBrokerConsolidateModalOpen(true);
  };

  const handleSubmitBrokerConsolidateFinal = async (e) => {
    if (e) e.preventDefault();
    if (!drawerFixture) return;
    const activeWf = pipelineWorkflowsMap[drawerFixture.id];
    setIsDispatchingWorkflow(true);
    try {
      const res = await brokerSendFinalToCharterer({
        workflow_id: activeWf?.id,
        fixture_id: drawerFixture.id,
        inquiry_id: drawerFixture.charterer_cargo_id || activeWf?.inquiry_id,
        ...brokerConsolidateFormData,
        final_recap: { ...brokerConsolidateFormData },
        final_recap_json: { ...brokerConsolidateFormData },
        role: 'BROKER',
      });
      if (res?.workflow) {
        setPipelineWorkflowsMap((prev) => ({
          ...prev,
          [drawerFixture.id]: res.workflow,
        }));
      }
      setBrokerConsolidateModalOpen(false);
      showNotice('Fixture Recap Definitivo transmitido al Cargador con éxito');
    } catch (err) {
      console.error('[BrokerDesk] Error sending final recap to charterer:', err);
      showNotice(err.message || 'Error al enviar recap definitivo al cargador', 'error');
    } finally {
      setIsDispatchingWorkflow(false);
    }
  };

  const handleBrokerOpenEditor = (workflow, fixture = drawerFixture) => {
    if (!workflow) return;
    const fixtureContext = fixture ? {
      linked_vessel_name: fixture.linked_vessel_name || fixture.vessel_name,
      linked_vessel_imo: fixture.linked_vessel_imo || fixture.vessel_imo,
      linked_owner_name: fixture.linked_owner_name || fixture.owner_name,
      freight_rate_usd: fixture.freight_rate_usd || fixture.owner_quoted_rate || fixture.owner_quoted_rate_usd,
      quantity_mt: fixture.quantity_mt,
      laydays_start_at: fixture.laydays_start_at,
      cancelling_at: fixture.cancelling_at,
      dwt: fixture.dwt,
    } : null;
    const enrichedWorkflow = fixtureContext ? { ...workflow, fixtureContext } : workflow;
    openWorkflowInGenconEditor(enrichedWorkflow);
    showNotice('Navegando al Editor GENCON 94 con el expediente cargado');
  };

  const handleBrokerIssueFinalCpDirect = async (workflow) => {
    if (!workflow?.id) return;
    const hasOwner = Boolean(workflow.owner_cp_verified_at);
    const hasCharterer = Boolean(workflow.charterer_cp_verified_at);
    if (!hasOwner || !hasCharterer) {
      if (!forceIssueChecked) {
        showNotice('Se requiere verificación previa de ambas partes o marcar confirmación explícita', 'error');
        return;
      }
    }
    setIsDispatchingWorkflow(true);
    try {
      const res = await brokerIssueFinalCp({
        workflow_id: workflow.id,
        force_issue: forceIssueChecked,
        role: 'BROKER',
      });
      if (res?.workflow) {
        setPipelineWorkflowsMap((prev) => ({
          ...prev,
          [workflow.fixture_id || drawerFixture?.id]: res.workflow,
        }));
      }
      showNotice('🎉 ¡Charter Party Definitiva emitida formalmente (FIXED)!');
    } catch (err) {
      console.error('[BrokerDesk] Error issuing final CP:', err);
      showNotice(err.message || 'Error al emitir Charter Party definitiva', 'error');
    } finally {
      setIsDispatchingWorkflow(false);
    }
  };

  const handleDispatchEmailToParty = async (workflowId, role) => {
    try {
      const res = await dispatchWorkflowEmail({
        workflow_id: workflowId,
        target_role: role,
      });
      if (res?.sentViaServer) {
        showNotice(`Email formal transmitido con éxito al ${role === 'OWNER' ? 'Armador' : 'Cargador'} (con PDF adjunto)`);
      } else {
        const currentWorkflow = Object.values(pipelineWorkflowsMap).find((w) => w?.id === workflowId);
        downloadCpDraftEmlOrPdf({
          filename: res?.pdfFilename || `CP-${workflowId?.slice(0, 8) || 'FINAL'}.pdf`,
          text: currentWorkflow?.cp_document_text || '',
          to: res?.payload?.to,
          subject: res?.payload?.subject,
          body: res?.payload?.text,
          pdfBase64: res?.pdfBase64,
          fallbackMailto: res?.fallbackMailto,
        });
      }
    } catch (err) {
      console.error('[BrokerDesk] Error dispatching email:', err);
      showNotice(err.message || 'Error al enviar email', 'error');
    }
  };

  // Open Edit Modal for a Fixture
  const handleOpenEditFixture = (fixture) => {
    let parsedLoadRate = fixture.load_rate_mt_day ?? fixture.loadRateMtDay ?? '';
    let parsedDischargeRate = fixture.discharge_rate_mt_day ?? fixture.dischargeRateMtDay ?? '';
    let parsedLaytimePol = fixture.laytime_pol || fixture.laytimePol || 'SHINC';
    let parsedLaytimePod = fixture.laytime_pod || fixture.laytimePod || 'SHINC';

    if ((!parsedLoadRate || !parsedDischargeRate) && fixture.notes) {
      const match = fixture.notes.match(/\[LAYTIME:\s*([\d.,]+|-)?\s*(?:MT\/D)?\s*([A-Z\s]+)?\s*LOAD\s*\/\s*([\d.,]+|-)?\s*(?:MT\/D)?\s*([A-Z\s]+)?\s*DISCH\]/i);
      if (match) {
        if (!parsedLoadRate && match[1] && match[1] !== '-') parsedLoadRate = match[1].replace(/,/g, '');
        if (parsedLaytimePol === 'SHINC' && match[2]) parsedLaytimePol = match[2].trim().toUpperCase();
        if (!parsedDischargeRate && match[3] && match[3] !== '-') parsedDischargeRate = match[3].replace(/,/g, '');
        if (parsedLaytimePod === 'SHINC' && match[4]) parsedLaytimePod = match[4].trim().toUpperCase();
      }
    }

    setEditingFixture({
      ...fixture,
      quantity_mt: Number(fixture.quantity_mt) || 0,
      freight_rate_usd: Number(fixture.freight_rate_usd) || 0,
      commission_pct: Number(fixture.commission_pct) || 1.25,
      load_rate_mt_day: parsedLoadRate,
      discharge_rate_mt_day: parsedDischargeRate,
      laytime_pol: parsedLaytimePol,
      laytime_pod: parsedLaytimePod,
      offer_expires_at: fixture.offer_expires_at ? new Date(fixture.offer_expires_at).toISOString().slice(0, 16) : '',
    });
    setEditFixtureModalOpen(true);
  };

  // Submit Fixture Edit
  const handleSubmitEditFixture = async (e) => {
    e.preventDefault();
    if (!editingFixture) return;

    try {
      const lr = editingFixture.load_rate_mt_day;
      const dr = editingFixture.discharge_rate_mt_day;
      const lPol = editingFixture.laytime_pol || 'SHINC';
      const lPod = editingFixture.laytime_pod || 'SHINC';
      let notesWithLaytime = editingFixture.notes ? String(editingFixture.notes).trim() : '';
      if ((lr && Number(lr) > 0) || (dr && Number(dr) > 0)) {
        const laytimeTag = `[LAYTIME: ${lr ? `${Number(lr).toLocaleString('en-US')} MT/D` : '-'} ${lPol} LOAD / ${dr ? `${Number(dr).toLocaleString('en-US')} MT/D` : '-'} ${lPod} DISCH]`;
        if (notesWithLaytime.includes('[LAYTIME:')) {
          notesWithLaytime = notesWithLaytime.replace(/\[LAYTIME:[^\]]+\]/, laytimeTag);
        } else {
          notesWithLaytime = notesWithLaytime ? `${notesWithLaytime} | ${laytimeTag}` : laytimeTag;
        }
      }

      const res = await updateBrokerFixture({
        id: editingFixture.id,
        broker_user_id: brokerUserId,
        status: editingFixture.status,
        freight_rate_usd: editingFixture.freight_rate_usd,
        commission_pct: editingFixture.commission_pct,
        quantity_mt: editingFixture.quantity_mt,
        vessel_name: editingFixture.vessel_name,
        load_rate_mt_day: lr,
        discharge_rate_mt_day: dr,
        laytime_pol: lPol,
        laytime_pod: lPod,
        offer_expires_at: editingFixture.offer_expires_at ? new Date(editingFixture.offer_expires_at).toISOString() : null,
        notes: notesWithLaytime,
      });

      if (res?.success) {
        showNotice(`Fixture #${editingFixture.id} actualizado con éxito`);
        setEditFixtureModalOpen(false);
        setEditingFixture(null);
        setFixtures((prev) => {
          const updated = prev.map((f) => {
            if (f.id === editingFixture.id) {
              const q = Number(editingFixture.quantity_mt) || 0;
              const rate = Number(editingFixture.freight_rate_usd) || 0;
              const comm = Number(editingFixture.commission_pct) || 1.25;
              return {
                ...f,
                ...editingFixture,
                estimated_comm_usd: q * rate * (comm / 100),
              };
            }
            return f;
          });
          setKpis(computeKpisFromFixtures(updated));
          return updated;
        });
        loadFixturesData();
      }
    } catch (err) {
      console.error('[BrokerDesk] Error editing fixture:', err);
      showNotice(err.message || 'Error al actualizar el fixture', 'error');
    }
  };

  // Delete Fixture with confirm
  const handleDeleteFixture = async (fixture) => {
    if (fixture.status === 'FIXED') {
      showNotice('No está permitido eliminar físicamente un fixture en estado FIXED. Puedes archivarlo.', 'error');
      return;
    }

    const ok = await confirmApp({
      title: 'Eliminar Fixture',
      message: `¿Seguro que deseas eliminar el Fixture #${fixture.id} (${fixture.counterparty_name})?`,
      confirmText: 'Eliminar',
      variant: 'danger'
    });
    if (!ok) return;

    try {
      const res = await deleteBrokerFixture(fixture.id, brokerUserId);
      if (res?.success) {
        showNotice(`Fixture #${fixture.id} eliminado`);
        setFixtures((prev) => {
          const updated = prev.filter((f) => f.id !== fixture.id);
          setKpis(computeKpisFromFixtures(updated));
          return updated;
        });
        loadFixturesData();
      }
    } catch (err) {
      console.error('[BrokerDesk] Error deleting fixture:', err);
      showNotice(err.message || 'Error al eliminar el fixture', 'error');
    }
  };

  // Action: Open Circular Modal (Single from Contact or Pipeline Fixture)
  const handleOpenCircular = (party = {}) => {
    const candidate = resolveCandidateCargoData();
    const company = party.counterparty_name || party.company_name || party.custom_name || candidate.charterer || 'Armador';
    const email = party.counterparty_email || party.contact_email || party.effective_email || party.resolved_email || party.email || '';

    const pol = party.load_port || party.loadPort || candidate.pol;
    const pod = party.discharge_port || party.dischargePort || candidate.pod;
    const cargo = party.cargo_type || party.cargoType || candidate.cargo;
    const qty = (party.quantity_mt != null && party.quantity_mt !== '')
      ? Number(party.quantity_mt)
      : candidate.qty;
    const corridor = party.corridor || candidate.corridor || 'MED';
    const ref = party.id
      ? `FX-${party.id}`
      : (candidate.reference || `SC-BRK-${Date.now().toString().slice(-4)}`);

    const commFreight = resolvePreloadedCommercialFreight(candidate, party);

    const comm = (party.commission_pct != null && party.commission_pct !== '')
      ? Number(party.commission_pct)
      : candidate.comm;

    let laycan = 'Prompt / PPT';
    if (party.laycan_start || party.laydays_start_at) {
      const start = String(party.laycan_start || party.laydays_start_at).slice(0, 10);
      const end = (party.laycan_end || party.cancelling_at)
        ? String(party.laycan_end || party.cancelling_at).slice(0, 10)
        : '';
      laycan = end ? `${start} - ${end}` : start;
    } else if (candidate.laycan) {
      laycan = candidate.laycan;
    }

    const lr = party.load_rate_mt_day ?? party.loadRateMtDay ?? candidate.loadRate ?? '';
    const dr = party.discharge_rate_mt_day ?? party.dischargeRateMtDay ?? candidate.dischargeRate ?? '';
    const layPol = party.laytime_pol || party.laytimePol || candidate.laytimePol || 'SHINC';
    const layPod = party.laytime_pod || party.laytimePod || candidate.laytimePod || 'SHINC';
    const terms = party.loading_terms || party.loadingTerms || candidate.terms || 'FIOS BSS 1/1';
    const isBlind = Boolean(party.is_blind_offer);
    const charterer = party.charterer_name || candidate.charterer || '';
    const linkedFixtureId = party.id && (party.counterparty_name || party.status) ? party.id : null;
    const vesselName = party.vessel_name || 'TBN';

    const initial = {
      recipientCompany: company,
      recipientEmail: email,
      bccEmails: email ? [email] : [],
      isMultiBcc: false,
      loadPort: pol,
      dischargePort: pod,
      cargoType: cargo,
      quantityMt: qty,
      loadRateMtDay: lr,
      dischargeRateMtDay: dr,
      laytimePol: layPol,
      laytimePod: layPod,
      laycan,
      loadingTerms: terms,
      freightIndication: commFreight.rateStr,
      freightMode: commFreight.mode,
      commissionPct: comm,
      chartererName: charterer,
      isBlindOffer: isBlind,
      corridor,
      reference: ref,
      linkedFixtureId,
      currentStatus: party.status || 'INDICATION',
      vesselName,
    };

    setCircularData(initial);
    setCircularText(buildTemplateCircularText(initial));
    setCopyFeedback('');
    setCircularModalOpen(true);
  };

  // Actualizar o registrar en Pipeline desde la Circular
  const handleSetPipelineStatusFromCircular = async (newStatus) => {
    setIsSavingPipelineStatus(true);
    try {
      if (circularData.linkedFixtureId) {
        const res = await updateBrokerFixture({
          id: circularData.linkedFixtureId,
          broker_user_id: brokerUserId,
          status: newStatus,
        });
        if (res?.success) {
          const statusObj = FIXTURE_STATUSES.find((s) => s.id === newStatus);
          const statusLabel = statusObj?.label || newStatus;
          showNotice(`Fixture #${circularData.linkedFixtureId} actualizado a ${statusLabel} en Pipeline`);
          setCircularData((prev) => {
            const next = { ...prev, currentStatus: newStatus };
            setCircularText(buildTemplateCircularText(next));
            return next;
          });
          setFixtures((prev) => {
            const updated = prev.map((f) => (f.id === circularData.linkedFixtureId ? { ...f, status: newStatus } : f));
            setKpis(computeKpisFromFixtures(updated));
            return updated;
          });
          loadFixturesData();
        }
      } else {
        const freightNum = parseFloat(String(circularData.freightIndication).replace(/[^0-9.]/g, '')) || 0;
        const res = await createBrokerFixture({
          broker_user_id: brokerUserId,
          counterparty_name: circularData.recipientCompany || 'Armador',
          counterparty_email: circularData.recipientEmail || '',
          load_port: circularData.loadPort || '1 SP Med',
          discharge_port: circularData.dischargePort || '1 SP Spain Med',
          vessel_name: circularData.vesselName || 'TBN',
          cargo_type: circularData.cargoType || 'Dry Bulk',
          quantity_mt: Number(circularData.quantityMt) || 5000,
          rate_basis: 'PER_MT',
          freight_rate_usd: freightNum,
          commission_pct: Number(circularData.commissionPct) || 1.25,
          load_rate_mt_day: circularData.loadRateMtDay || null,
          discharge_rate_mt_day: circularData.dischargeRateMtDay || null,
          laytime_pol: circularData.laytimePol || 'SHINC',
          laytime_pod: circularData.laytimePod || 'SHINC',
          status: newStatus,
          is_blind_offer: circularData.isBlindOffer,
          notes: `Circular enviada: ${circularData.loadPort} -> ${circularData.dischargePort} | ${newStatus}`,
        });
        if (res?.success && res.fixture) {
          const statusObj = FIXTURE_STATUSES.find((s) => s.id === newStatus);
          const statusLabel = statusObj?.label || newStatus;
          showNotice(`Operación registrada en Pipeline como ${statusLabel} (Fixture #${res.fixture.id})`);
          setCircularData((prev) => {
            const next = {
              ...prev,
              linkedFixtureId: res.fixture.id,
              currentStatus: newStatus,
            };
            setCircularText(buildTemplateCircularText(next));
            return next;
          });
          setFixtures((prev) => {
            const updated = [res.fixture, ...prev];
            setKpis(computeKpisFromFixtures(updated));
            return updated;
          });
          loadFixturesData();
        }
      }
    } catch (err) {
      console.error('[BrokerDesk] Error saving pipeline status from circular:', err);
      showNotice(err.message || 'Error al actualizar estado en Pipeline', 'error');
    } finally {
      setIsSavingPipelineStatus(false);
    }
  };

  // Action: Open Multi Circular (BCC)
  const handleOpenMultiCircular = () => {
    const candidate = resolveCandidateCargoData();
    const bccList = selectedMatchingParties
      .map((p) => p.effective_email || p.email)
      .filter(Boolean);

    const commFreight = resolvePreloadedCommercialFreight(candidate, {});

    const initial = {
      recipientCompany: 'SELECTED SHIPOWNERS / TONNAGE PROVIDERS (BLIND OFFER - CHARTERER PROTECTED)',
      recipientEmail: '',
      bccEmails: bccList,
      isMultiBcc: true,
      loadPort: candidate.pol,
      dischargePort: candidate.pod,
      cargoType: candidate.cargo,
      quantityMt: candidate.qty,
      loadRateMtDay: candidate.loadRate || '',
      dischargeRateMtDay: candidate.dischargeRate || '',
      laytimePol: candidate.laytimePol || 'SHINC',
      laytimePod: candidate.laytimePod || 'SHINC',
      laycan: candidate.laycan,
      loadingTerms: candidate.terms,
      freightIndication: commFreight.rateStr,
      freightMode: commFreight.mode,
      commissionPct: candidate.comm,
      chartererName: candidate.charterer,
      isBlindOffer: false,
      corridor: candidate.corridor || 'MED',
      reference: candidate.reference || `REF-${Date.now().toString().slice(-6)}`,
      linkedFixtureId: null,
      currentStatus: 'INDICATION',
      vesselName: 'TBN',
    };

    setCircularData(initial);
    setCircularText(buildTemplateCircularText(initial));
    setCopyFeedback('');
    setCircularModalOpen(true);
  };

  // Actualización reactiva de campos editables de la circular
  const handleUpdateCircularField = (field, value) => {
    setCircularData((prev) => {
      const next = { ...prev, [field]: value };
      setCircularText(buildTemplateCircularText(next));
      return next;
    });
  };

  // Restaurar plantilla original basada en los campos superiores actuales y flete comercial precargado
  const handleRestoreCircularTemplate = () => {
    const candidate = resolveCandidateCargoData();
    const commFreight = resolvePreloadedCommercialFreight(candidate, circularData);
    const updated = {
      ...circularData,
      freightIndication: commFreight.rateStr || circularData.freightIndication || '',
      freightMode: commFreight.mode
    };
    setCircularData(updated);
    setCircularText(buildTemplateCircularText(updated));
    setCopyFeedback('Plantilla restaurada');
    setTimeout(() => setCopyFeedback(''), 2500);
  };

  // Helper de texto de circular vivo
  const generateCircularText = () => {
    return circularText || buildTemplateCircularText(circularData);
  };

  const handleCopyCircular = async (format = 'Portapapeles') => {
    const text = circularText || buildTemplateCircularText(circularData);
    try {
      await navigator.clipboard.writeText(text);
      if (format === 'Portapapeles' || format === 'General') {
        setCopyFeedback('Copiada al portapapeles');
      } else {
        setCopyFeedback(`¡Copiado para ${format}! Listo para pegar`);
      }
      setTimeout(() => setCopyFeedback(''), 3000);
      showNotice('Circular copiada al portapapeles');
    } catch (_) {
      setCopyFeedback('No se pudo copiar automáticamente');
    }
  };

  const handleCopyBccEmails = async () => {
    if (!circularData.bccEmails?.length) return;
    try {
      await navigator.clipboard.writeText(circularData.bccEmails.join(', '));
      setCopyFeedback('¡Lista de correos BCC copiada al portapapeles!');
      setTimeout(() => setCopyFeedback(''), 3000);
    } catch (_) {
      setCopyFeedback('No se pudo copiar');
    }
  };

  const handleMailtoCircular = () => {
    const text = circularText || buildTemplateCircularText(circularData);
    const subject = encodeURIComponent(`ORDER: ${circularData.quantityMt || 5000} MT ${circularData.cargoType || 'CARGO'} | ${circularData.loadPort || 'POL'} -> ${circularData.dischargePort || 'POD'}`);
    const body = encodeURIComponent(text);

    if (circularData.isMultiBcc && circularData.bccEmails?.length > 0) {
      const bccStr = encodeURIComponent(circularData.bccEmails.join(','));
      window.location.href = `mailto:?bcc=${bccStr}&subject=${subject}&body=${body}`;
    } else {
      const to = encodeURIComponent(circularData.recipientEmail || '');
      window.location.href = `mailto:${to}?subject=${subject}&body=${body}`;
    }
  };

  // Opciones de buques de referencia para auto-relleno en Solicitud de PDA
  const referenceVesselOptions = useMemo(() => {
    const list = [];
    const seenKeys = new Set();

    const addVessel = (v, sourceLabel) => {
      if (!v) return;
      const specs = resolveVesselHydratedSpecs(v, pdaVesselHydrationCache.current);
      const name = specs.name || (v.vessel_name || v.vesselName || v.name || '').trim();
      const imo = specs.imo || String(v.imo || v.vessel_imo || v.vesselImo || v.imo_number || '').trim();
      if (!name && !imo) return;

      const key = `${name.toUpperCase()}_${imo}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);

      list.push({
        id: key,
        name: name || `IMO ${imo}`,
        imo,
        dwt: specs.dwt,
        gt: specs.gt,
        nrt: specs.nrt,
        loa: specs.loa,
        beam: specs.beam,
        draft: specs.draft,
        sourceLabel,
      });
    };

    // 1. Buques nominados/vinculados en fixtures y workflows
    (fixtures || []).forEach((f) => {
      const wf = pipelineWorkflowsMap?.[f.id];
      const ow = wf?.owner_proposal_json || {};
      if (ow.vesselName || ow.vesselImo) {
        addVessel(
          {
            vessel_name: ow.vesselName,
            imo: ow.vesselImo,
            dwt: ow.dwt || ow.vesselDwt || f.quantity_mt,
            gt: ow.gt || ow.vesselGt,
            nrt: ow.nrt || ow.vesselNrt,
            loa: ow.loa || ow.loa_m || ow.length_overall || ow.loa_meters || ow.vesselLoa,
            beam: ow.beam || ow.beam_m || ow.breadth || ow.breadth_extreme || ow.beam_meters || ow.vesselBeam,
            draft: ow.draft || ow.draft_meters || ow.vesselDraft,
          },
          `Expediente #${f.id} (Nominado)`
        );
      }
      if (f.vessel_name || f.linked_vessel_name || f.vessel_imo || f.linked_vessel_imo) {
        addVessel(
          {
            vessel_name: f.linked_vessel_name || f.vessel_name,
            imo: f.linked_vessel_imo || f.vessel_imo,
            dwt: f.vessel_dwt || f.dwt || f.quantity_mt,
            gt: f.vessel_gt || f.gt,
            nrt: f.vessel_nrt || f.nrt,
            loa: f.vessel_loa || f.loa || f.loa_m || f.length_overall,
            beam: f.vessel_beam || f.beam || f.beam_m || f.breadth || f.breadth_extreme,
            draft: f.vessel_draft || f.draft || f.draft_meters,
          },
          `Expediente #${f.id}`
        );
      }
    });

    // 2. Barcos disponibles en matchingResults.shipowners / selectedVesselByOwner
    (matchingResults?.shipowners || []).forEach((owner, idx) => {
      const ownerKey = owner.company_name || owner.id || `owner_${idx}`;
      const selectedV = selectedVesselByOwner?.[ownerKey];
      if (selectedV) {
        addVessel(selectedV, `${owner.company_name || 'Armador'} (Seleccionado)`);
      }
      if (owner.ais_nearest_vessel) {
        addVessel(owner.ais_nearest_vessel, `${owner.company_name || 'Armador'} (AIS)`);
      }
      (owner.selectable_vessels || owner.sample_vessels || []).forEach((v) => {
        addVessel(v, owner.company_name || 'Armador');
      });
    });

    // 3. Flota / Posiciones cargadas en el workspace (openPositions)
    (openPositions || []).forEach((pos) => {
      addVessel(pos, 'Barco Open / Posición');
    });

    // 4. Buque activo en Calculadora / State
    const s = (typeof window !== 'undefined' && window.State) ? window.State : {};
    if (s.vessel || s.dwt) {
      addVessel(
        {
          vessel_name: s.vessel,
          dwt: s.dwt,
          gt: s.gt,
          nrt: s.nrt,
          loa: s.loa || s.vesselLoa,
          beam: s.beam || s.vesselBeam,
          draft: s.draft || s.vesselDraft,
        },
        'Calculadora Activa'
      );
    }

    return list;
  }, [fixtures, pipelineWorkflowsMap, matchingResults?.shipowners, selectedVesselByOwner, openPositions]);

  const handleSelectReferenceVesselForPda = async (vesselId) => {
    if (!vesselId || vesselId === 'MANUAL') {
      handleUpdatePdaRequestField('selectedVesselRef', 'MANUAL');
      return;
    }
    const found = referenceVesselOptions.find((v) => v.id === vesselId);
    if (!found) return;

    const specs = resolveVesselHydratedSpecs(found, pdaVesselHydrationCache.current);
    const cleanImo = specs.imo;

    const next = {
      ...pdaRequestData,
      selectedVesselRef: vesselId,
      vesselName: specs.name || found.name || pdaRequestData.vesselName || 'M/V TBN',
      vesselImo: specs.imo || found.imo || pdaRequestData.vesselImo || '',
      vesselDwt: specs.dwt || pdaRequestData.vesselDwt || '',
      vesselGt: specs.gt || pdaRequestData.vesselGt || '',
      vesselNrt: specs.nrt || pdaRequestData.vesselNrt || '',
      vesselLoa: specs.loa || pdaRequestData.vesselLoa || '',
      vesselBeam: specs.beam || pdaRequestData.vesselBeam || '',
      vesselDraft: specs.draft || pdaRequestData.vesselDraft || '',
    };

    setPdaRequestData(next);
    setPdaRequestText(buildPdaRequestTemplateText(next));

    // Si aún faltan LOA o BEAM y tenemos un IMO válido de 7 dígitos, hacer consulta ligera en background sin bloquear
    if ((!specs.loa || !specs.beam) && cleanImo && cleanImo.length === 7) {
      try {
        const cleanOrigin = resolveDataBridgeOrigin();
        const headers = buildDataBridgeHeaders(brokerUserId);
        const res = await fetch(`${cleanOrigin}/api/ais-vessels?imo=${cleanImo}`, { headers }).catch(() => null);
        if (res && res.ok) {
          const payload = await res.json().catch(() => ({}));
          const vData = payload?.vessel || payload?.data;
          if (vData) {
            pdaVesselHydrationCache.current?.set(cleanImo, vData);
            const resolvedLoa = vData.loa || vData.loa_m || vData.length_overall || vData.loa_meters || '';
            const resolvedBeam = vData.beam || vData.beam_m || vData.breadth || vData.breadth_extreme || vData.beam_meters || '';
            const resolvedDraft = vData.draft || vData.draft_meters || '';
            const resolvedGt = vData.gt || vData.gross_tonnage || '';

            setPdaRequestData((current) => {
              if (current.selectedVesselRef !== vesselId) return current;
              const asyncNext = {
                ...current,
                vesselLoa: current.vesselLoa || resolvedLoa,
                vesselBeam: current.vesselBeam || resolvedBeam,
                vesselDraft: current.vesselDraft || resolvedDraft,
                vesselGt: current.vesselGt || resolvedGt,
              };
              setPdaRequestText(buildPdaRequestTemplateText(asyncNext));
              return asyncNext;
            });
          }
        }
      } catch (bgErr) {
        console.warn('[BrokerDesk] Consulta ligera de buque en segundo plano:', bgErr.message);
      }
    }
  };

  // Handlers: Solicitud de PDA (Costes Portuarios) para Agentes Consignatarios
  const handleOpenPdaRequestModal = (party = {}, isMulti = false) => {
    const candidate = resolveCandidateCargoData();
    const isDest = isDischargeAgentSubTab;
    const port = isDest
      ? (party.port_name || candidate.pod || selectedCargo?.dischargePort || selectedCargo?.pod || 'POD')
      : (party.port_name || candidate.pol || selectedCargo?.loadPort || selectedCargo?.pol || 'POL');
    const operation = isDest ? 'DISCHARGING' : 'LOADING';
    const cargo = candidate.cargo || selectedCargo?.cargo_type || selectedCargo?.cargoType || 'Dry Bulk';
    const qty = candidate.qty || selectedCargo?.quantity_mt || selectedCargo?.quantity || 5000;
    const rate = isDest
      ? (candidate.dischargeRate || selectedCargo?.discharge_rate_mt_day || 2000)
      : (candidate.loadRate || selectedCargo?.load_rate_mt_day || 2500);
    const estDays = (Number(qty) > 0 && Number(rate) > 0)
      ? +(Number(qty) / Number(rate)).toFixed(1)
      : 2.5;

    let laycan = 'Prompt / PPT';
    if (selectedCargo?.laycan_start || selectedCargo?.laydays_start_at) {
      const start = String(selectedCargo.laycan_start || selectedCargo.laydays_start_at).slice(0, 10);
      const end = (selectedCargo.laycan_end || selectedCargo.cancelling_at)
        ? String(selectedCargo.laycan_end || selectedCargo.cancelling_at).slice(0, 10)
        : '';
      laycan = end ? `${start} - ${end}` : start;
    } else if (candidate.laycan) {
      laycan = candidate.laycan;
    }

    // Hidratar especificaciones del buque inicial buscando en el objeto, calculadora o caché
    const initialSpecs = resolveVesselHydratedSpecs({
      name: party.vessel_name || party.vesselName || candidate.vessel,
      imo: party.vessel_imo || party.vesselImo || party.imo,
      dwt: party.dwt || candidate.dwt,
      loa: party.loa || party.loa_m || candidate.loa,
      beam: party.beam || party.beam_m || candidate.beam,
      draft: party.draft || party.draft_meters || candidate.draft,
    }, pdaVesselHydrationCache.current);

    // Auto-match reference vessel if available in referenceVesselOptions
    const matchedRef = referenceVesselOptions.find(
      (opt) => (initialSpecs.imo && opt.imo === initialSpecs.imo) ||
        (initialSpecs.name && initialSpecs.name !== 'M/V TBN' && opt.name.toUpperCase() === initialSpecs.name.toUpperCase())
    );

    const vName = matchedRef?.name || initialSpecs.name || 'M/V TBN';
    const vImo = matchedRef?.imo || initialSpecs.imo || '';
    const vDwt = matchedRef?.dwt || initialSpecs.dwt || '';
    const vGt = matchedRef?.gt || initialSpecs.gt || (vDwt ? Math.round(Number(vDwt) * 0.6) : '');
    const vNrt = matchedRef?.nrt || initialSpecs.nrt || (vGt ? Math.round(Number(vGt) * 0.6) : '');
    const vLoa = matchedRef?.loa != null && matchedRef?.loa !== '' ? matchedRef.loa : initialSpecs.loa;
    const vBeam = matchedRef?.beam != null && matchedRef?.beam !== '' ? matchedRef.beam : initialSpecs.beam;
    const vDraft = matchedRef?.draft != null && matchedRef?.draft !== '' ? matchedRef.draft : initialSpecs.draft;
    const selectedRef = matchedRef?.id || (vImo || vName !== 'M/V TBN' ? `MANUAL_${vName}` : 'MANUAL');

    const agentCompany = party.company_name || party.custom_name || party.counterparty_name || 'Port Agency';
    const agentEmail = party.counterparty_email || party.contact_email || party.effective_email || party.resolved_email || party.email || '';

    let bccEmails = [];
    if (isMulti) {
      bccEmails = selectedMatchingParties
        .map((p) => p.counterparty_email || p.contact_email || p.effective_email || p.resolved_email || p.email)
        .filter(Boolean);
    } else if (agentEmail) {
      bccEmails = [agentEmail];
    }

    const initial = {
      portName: port,
      operation,
      cargoType: cargo,
      quantityMt: qty,
      rateMtDay: rate,
      estimatedPortDays: estDays,
      laycan,
      vesselName: vName,
      vesselImo: vImo,
      vesselGt: vGt,
      vesselNrt: vNrt,
      vesselDwt: vDwt,
      vesselLoa: vLoa,
      vesselBeam: vBeam,
      vesselDraft: vDraft,
      selectedVesselRef: selectedRef,
      agentName: isMulti ? 'Port Agents' : agentCompany,
      agentEmail: isMulti ? (bccEmails[0] || '') : agentEmail,
      bccEmails,
      currency: 'USD',
      lang: 'EN',
      isMultiBcc: isMulti,
    };

    setPdaRequestData(initial);
    setPdaRequestText(buildPdaRequestTemplateText(initial));
    setPdaCopyFeedback('');
    setPdaRequestModalOpen(true);
  };

  const handleOpenMultiPdaRequest = () => {
    if (selectedMatchingParties.length === 0) return;
    handleOpenPdaRequestModal(selectedMatchingParties[0] || {}, true);
  };

  const handleUpdatePdaRequestField = (field, value) => {
    setPdaRequestData((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'quantityMt' || field === 'rateMtDay') {
        const q = Number(field === 'quantityMt' ? value : next.quantityMt);
        const r = Number(field === 'rateMtDay' ? value : next.rateMtDay);
        if (q > 0 && r > 0) {
          next.estimatedPortDays = +(q / r).toFixed(1);
        }
      }
      setPdaRequestText(buildPdaRequestTemplateText(next));
      return next;
    });
  };

  const handleMarkPdaRequested = () => {
    const fixId = drawerFixture?.id || selectedCargo?.fixture_id || selectedCargo?.id;
    const leg = (pdaRequestData.operation === 'DISCHARGING' || isDischargeAgentSubTab) ? 'DESTINATION' : 'ORIGIN';
    const agentName = pdaRequestData.agentName || 'Port Agent';
    if (fixId) {
      updateFixturePdaStatus(fixId, leg, 'REQUESTED', {
        agentName,
        date: new Date().toISOString(),
      }, brokerUserId);
    }
  };

  const handleCopyPdaRequest = async () => {
    try {
      await navigator.clipboard.writeText(pdaRequestText);
      handleMarkPdaRequested();
      setPdaCopyFeedback('¡Solicitud de PDA copiada al portapapeles!');
      setTimeout(() => setPdaCopyFeedback(''), 3000);
      showNotice('Solicitud de PDA copiada al portapapeles y tramo marcado como Solicitada');
    } catch (_) {
      setPdaCopyFeedback('No se pudo copiar automáticamente');
    }
  };

  const handleCopyPdaRequestWhatsApp = async () => {
    try {
      await navigator.clipboard.writeText(pdaRequestText);
      handleMarkPdaRequested();
      setPdaCopyFeedback('¡Copiado para WhatsApp!');
      setTimeout(() => setPdaCopyFeedback(''), 3000);
      showNotice('Solicitud de PDA copiada para WhatsApp y tramo marcado como Solicitada');
    } catch (_) {
      setPdaCopyFeedback('No se pudo copiar para WhatsApp');
    }
  };

  const handleSendPdaRequestEmail = () => {
    handleMarkPdaRequested();
    const to = (pdaRequestData.agentEmail || '').trim();
    const port = pdaRequestData.portName || 'Port';
    const qty = pdaRequestData.quantityMt ? `${Number(pdaRequestData.quantityMt).toLocaleString()} MT` : '';
    const cargo = pdaRequestData.cargoType || 'Cargo';
    const vessel = pdaRequestData.vesselName || 'TBN';
    const subject = `PDA Request - ${port}${qty ? ` - ${qty}` : ''} ${cargo} - ${vessel}`;
    let bccParam = '';
    if (pdaRequestData.isMultiBcc && pdaRequestData.bccEmails?.length > 1) {
      bccParam = `&bcc=${encodeURIComponent(pdaRequestData.bccEmails.join(','))}`;
    }
    const mailto = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}${bccParam}&body=${encodeURIComponent(pdaRequestText)}`;
    window.location.href = mailto;
  };

  // Handlers para Bóveda de PDAs en el Drawer
  const handleFileChangeForPda = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPdaFileError('');
    const maxBytes = 5 * 1024 * 1024; // 5 MB
    if (file.size > maxBytes) {
      setPdaFileError('El archivo excede el tamaño máximo permitido de 5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (evt) => {
      setPdaFormFile({
        name: file.name,
        mime: file.type || 'application/octet-stream',
        size: file.size,
        data: evt.target.result,
      });
    };
    reader.onerror = () => {
      setPdaFileError('Error al leer el archivo seleccionado.');
    };
    reader.readAsDataURL(file);
  };

  const handleSavePdaFromDrawer = () => {
    if (!drawerFixture?.id) return;
    if (!pdaFormAgentName.trim()) {
      showNotice('Indica el nombre del agente consignatario', 'error');
      return;
    }
    const amountNum = parsePdaAmount(pdaFormAmount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      showNotice('Introduce un importe válido para la cotización de PDA', 'error');
      return;
    }

    const saved = saveFixturePda(
      drawerFixture.id,
      {
        leg: activePdaLeg,
        agentName: pdaFormAgentName.trim(),
        agentEmail: pdaFormAgentEmail.trim(),
        amount: amountNum,
        currency: pdaFormCurrency,
        source: pdaFormSource,
        fileName: pdaFormFile?.name || '',
        fileMime: pdaFormFile?.mime || '',
        fileSize: pdaFormFile?.size || 0,
        fileData: pdaFormFile?.data || '',
        notes: pdaFormNotes.trim(),
        appliedToCalc: false,
      },
      brokerUserId
    );

    setDrawerPdasList(saved.fixtureData.pdas || []);
    setDrawerPdaOverrides(saved.fixtureData.overrides || {});
    setIsAddingPda(false);
    setPdaFormAgentName('');
    setPdaFormAgentEmail('');
    setPdaFormAmount('');
    setPdaFormNotes('');
    setPdaFormFile(null);
    setPdaFileError('');
    showNotice(`PDA de ${pdaFormAgentName} ($${amountNum.toLocaleString('en-US')} ${pdaFormCurrency}) guardada en el expediente`, 'success');
  };

  const handleDeletePdaFromDrawer = (pdaId) => {
    if (!drawerFixture?.id) return;
    const updated = deleteFixturePda(drawerFixture.id, pdaId, brokerUserId);
    setDrawerPdasList(updated.pdas || []);
    setDrawerPdaOverrides(updated.overrides || {});
    showNotice('Cotización de PDA eliminada del expediente');
  };

  const handleApplyPdaFromDrawer = (pda) => {
    if (!drawerFixture?.id) return;
    const updated = applyFixturePdaToCalculator(drawerFixture.id, pda, brokerUserId);
    setDrawerPdasList(updated.pdas || []);
    setDrawerPdaOverrides(updated.overrides || {});
    showNotice(
      `PDA de ${pda.agentName} ($${parsePdaAmount(pda.amount).toLocaleString('en-US')} ${pda.currency}) aplicada a la Calculadora (${pda.leg === 'ORIGIN' ? 'POL' : 'POD'})`,
      'success'
    );
  };

  const handleRevertPdaFromDrawer = () => {
    if (!drawerFixture?.id) return;
    const updated = revertFixturePdaToEstimation(drawerFixture.id, brokerUserId);
    setDrawerPdasList(updated.pdas || []);
    setDrawerPdaOverrides(updated.overrides || {});
    showNotice('Costes de puerto revertidos a la estimación algorítmica original', 'success');
  };

  // Toggle favorite on a matching card (Candado in-flight + Optimistic + Rollback en error + Upsert DataBridge)
  const handleToggleFavoriteMatching = async (item) => {
    const key = String(item.company_id || item.id || item.company_name || '');
    if (!key || inFlightIdsRef.current.has(key)) {
      return; // Bloqueo de doble clic y llamadas paralelas
    }

    inFlightIdsRef.current.add(key);
    setPendingIds((prev) => new Set(prev).add(key));

    const isFavEffective = Boolean(
      item.is_favorite || (item.company_id != null && favoriteCompanyIds.has(Number(item.company_id)))
    );
    const newFav = !isFavEffective;

    // Optimistic local update
    setMatchingResults((prev) => {
      const list = prev[matchingActiveSubTab] || [];
      const updated = list.map((p) => {
        const matches = (p.company_id && p.company_id === item.company_id) || (p.id && p.id === item.id) || p.company_name === item.company_name;
        return matches ? { ...p, is_favorite: newFav } : p;
      });
      return { ...prev, [matchingActiveSubTab]: updated };
    });

    try {
      await upsertBrokerContact({
        broker_user_id: brokerUserId,
        company_id: item.company_id || null,
        custom_name: item.company_name,
        contact_role: item.company_role === 'PORT_AGENT' ? 'PORT_AGENT' : 'SHIPOWNER',
        country_code: item.country_code || null,
        is_favorite: newFav,
      });
      showNotice(newFav ? `★ ${item.company_name} añadido a Favoritos` : `${item.company_name} eliminado de Favoritos`);
      loadContactsData();
    } catch (err) {
      // Rollback limpio del estado optimista
      setMatchingResults((prev) => {
        const list = prev[matchingActiveSubTab] || [];
        const updated = list.map((p) => {
          const matches = (p.company_id && p.company_id === item.company_id) || (p.id && p.id === item.id) || p.company_name === item.company_name;
          return matches ? { ...p, is_favorite: isFavEffective } : p;
        });
        return { ...prev, [matchingActiveSubTab]: updated };
      });
      console.warn('[BrokerDesk] Error toggling favorite:', err);
      showNotice('No se pudo actualizar el favorito en DataBridge', 'error');
    } finally {
      inFlightIdsRef.current.delete(key);
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  // Toggle selection for Multi-Circular
  const handleTogglePartySelection = (party) => {
    const partyId = party.company_id || party.id || party.company_name;
    setSelectedMatchingParties((prev) => {
      const exists = prev.some((p) => (p.company_id || p.id || p.company_name) === partyId);
      if (exists) {
        return prev.filter((p) => (p.company_id || p.id || p.company_name) !== partyId);
      }
      return [...prev, party];
    });
  };

  // Contact Favorite Toggle in "Mi Cartera" (Candado in-flight + Optimistic + Rollback en error)
  const handleToggleFavoriteContact = async (contact) => {
    const key = String(contact.id || contact.company_id || contact.custom_name || '');
    if (!key || inFlightIdsRef.current.has(key)) {
      return; // Bloqueo de doble clic y llamadas paralelas
    }

    inFlightIdsRef.current.add(key);
    setPendingIds((prev) => new Set(prev).add(key));

    const oldFav = Boolean(contact.is_favorite);
    const newFav = !oldFav;

    // Optimistic update
    setContacts((prev) =>
      prev.map((c) => (c.id === contact.id ? { ...c, is_favorite: newFav } : c))
    );

    try {
      await updateBrokerContact({
        id: contact.id,
        broker_user_id: brokerUserId,
        is_favorite: newFav,
      });
      showNotice(newFav ? `★ ${contact.custom_name} marcado como favorito` : `${contact.custom_name} desmarcado de favoritos`);
      loadContactsData();
    } catch (err) {
      // Rollback limpio del estado optimista
      setContacts((prev) =>
        prev.map((c) => (c.id === contact.id ? { ...c, is_favorite: oldFav } : c))
      );
      console.warn('[BrokerDesk] Error toggling contact favorite:', err);
      showNotice('No se pudo actualizar el estado de favorito', 'error');
    } finally {
      inFlightIdsRef.current.delete(key);
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  // Open Modal: New Contact
  const handleOpenNewContactModal = () => {
    setIsEditingContact(false);
    setContactFormData({
      id: null,
      company_id: null,
      custom_name: '',
      contact_role: 'SHIPOWNER',
      country_code: '',
      email: '',
      phone_whatsapp: '',
      tags: '',
      private_notes: '',
      is_favorite: false,
    });
    setContactModalOpen(true);
  };

  // Open Modal: Edit Contact
  const handleOpenEditContactModal = (contact) => {
    setIsEditingContact(true);
    setContactFormData({
      id: contact.id,
      company_id: contact.company_id || null,
      custom_name: contact.custom_name || '',
      contact_role: contact.contact_role || 'SHIPOWNER',
      country_code: contact.country_code || '',
      email: contact.email || contact.resolved_email || '',
      phone_whatsapp: contact.phone_whatsapp || '',
      tags: Array.isArray(contact.tags) ? contact.tags.join(', ') : contact.tags || '',
      private_notes: contact.private_notes || '',
      is_favorite: Boolean(contact.is_favorite),
    });
    setContactModalOpen(true);
  };

  // Submit Contact Form (Create or Update) con candado in-flight
  const handleSubmitContactForm = async (e) => {
    e.preventDefault();
    if (!contactFormData.custom_name?.trim()) {
      showNotice('El nombre del contacto es obligatorio', 'error');
      return;
    }

    const formKey = contactFormData.id
      ? String(contactFormData.id)
      : String(contactFormData.company_id || contactFormData.custom_name?.trim() || 'new_contact');

    if (inFlightIdsRef.current.has(formKey)) {
      return;
    }

    inFlightIdsRef.current.add(formKey);
    setPendingIds((prev) => new Set(prev).add(formKey));

    try {
      const tagsArray = typeof contactFormData.tags === 'string'
        ? contactFormData.tags.split(',').map((t) => t.trim()).filter(Boolean)
        : contactFormData.tags || [];

      if (isEditingContact && contactFormData.id) {
        await updateBrokerContact({
          id: contactFormData.id,
          company_id: contactFormData.company_id,
          broker_user_id: brokerUserId,
          custom_name: contactFormData.custom_name.trim(),
          contact_role: contactFormData.contact_role,
          country_code: contactFormData.country_code?.trim().slice(0, 2).toUpperCase() || null,
          email: contactFormData.email?.trim() || null,
          phone_whatsapp: contactFormData.phone_whatsapp?.trim() || null,
          tags: tagsArray,
          private_notes: contactFormData.private_notes?.trim() || '',
          is_favorite: Boolean(contactFormData.is_favorite),
        });
        showNotice(`Contacto "${contactFormData.custom_name}" actualizado`);
      } else {
        await upsertBrokerContact({
          broker_user_id: brokerUserId,
          company_id: contactFormData.company_id || null,
          custom_name: contactFormData.custom_name.trim(),
          contact_role: contactFormData.contact_role,
          country_code: contactFormData.country_code?.trim().slice(0, 2).toUpperCase() || null,
          email: contactFormData.email?.trim() || null,
          phone_whatsapp: contactFormData.phone_whatsapp?.trim() || null,
          tags: tagsArray,
          private_notes: contactFormData.private_notes?.trim() || '',
          is_favorite: Boolean(contactFormData.is_favorite),
        });
        showNotice(`Contacto "${contactFormData.custom_name}" guardado en Mi Cartera`);
      }

      setContactModalOpen(false);
      loadContactsData();
    } catch (err) {
      console.warn('[BrokerDesk] Error saving contact:', err);
      showNotice(err.message || 'Error al guardar el contacto en DataBridge', 'error');
    } finally {
      inFlightIdsRef.current.delete(formKey);
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(formKey);
        return next;
      });
    }
  };

  // Delete Contact con candado in-flight
  const handleDeleteContact = async (contact) => {
    const key = String(contact.id || contact.company_id || contact.custom_name || '');
    if (!key || inFlightIdsRef.current.has(key)) {
      return;
    }

    const ok = await confirmApp({
      title: 'Eliminar contacto',
      message: `¿Seguro que deseas eliminar a "${contact.custom_name}" de Mi Cartera?`,
      confirmText: 'Eliminar',
      variant: 'danger'
    });
    if (!ok) return;

    inFlightIdsRef.current.add(key);
    setPendingIds((prev) => new Set(prev).add(key));

    try {
      await deleteBrokerContact({ id: contact.id, brokerUserId });
      showNotice(`Contacto "${contact.custom_name}" eliminado`);
      loadContactsData();
    } catch (err) {
      console.warn('[BrokerDesk] Error deleting contact:', err);
      showNotice(err.message || 'Error al eliminar el contacto', 'error');
    } finally {
      inFlightIdsRef.current.delete(key);
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  return (
    <div className="w-full h-full flex flex-col bg-slate-100 text-slate-800 text-xs overflow-hidden select-text">
      {/* =========================================================================
          NOTIFICACIÓN FLASH SUPERIOR
          ========================================================================= */}
      {actionNotice && (
        <div
          className={`px-4 py-2 text-xs font-bold flex items-center justify-between border-b shadow-xs transition-all ${
            actionNotice.type === 'error'
              ? 'bg-rose-50 text-rose-800 border-rose-300'
              : actionNotice.type === 'info'
              ? 'bg-sky-50 text-sky-800 border-sky-300'
              : 'bg-emerald-50 text-emerald-800 border-emerald-300'
          }`}
        >
          <div className="flex items-center gap-2">
            <i
              className={
                actionNotice.type === 'error'
                  ? 'fa-solid fa-triangle-exclamation'
                  : actionNotice.type === 'info'
                  ? 'fa-solid fa-circle-info text-sky-600'
                  : 'fa-solid fa-circle-check'
              }
            ></i>
            <span>{actionNotice.text}</span>
          </div>
          <button type="button" onClick={() => setActionNotice(null)} className="text-slate-500 hover:text-slate-800">
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>
      )}

      {/* =========================================================================
          CABECERA & BARRA SUPERIOR DE KPIS COMPACTA (1 SOLA FRANJA)
          ========================================================================= */}
      <header className="shrink-0 bg-white border-b border-slate-200 px-2 xl:px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 shadow-2xs" aria-label="Cabecera y KPIs del Broker">
        {/* Lado Izquierdo: Branding & Selector de 2 Pestañas de Trabajo */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="w-7 h-7 rounded-lg bg-sky-700 text-white flex items-center justify-center font-black text-xs shadow-xs shrink-0">
            <i className="fa-solid fa-compass"></i>
          </div>
          <div className="flex items-center gap-1.5">
            <h1 className="font-black text-xs sm:text-sm text-slate-900 tracking-tight whitespace-nowrap shrink-0">Broker Desk</h1>
            <span className="hidden md:inline-flex px-1.5 py-0.2 rounded-full text-[9px] font-mono bg-emerald-50 text-emerald-700 border border-emerald-200 items-center gap-1 whitespace-nowrap shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
              <span>DataBridge Live</span>
            </span>
          </div>

          {/* Navegación en 2 Pestañas de Trabajo */}
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200 shadow-2xs ml-1 sm:ml-2 shrink-0">
            <button
              type="button"
              onClick={() => setWorkspaceTab('market_matching')}
              className={`px-2 xl:px-2.5 py-1 text-xs font-bold rounded-md transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                workspaceTab === 'market_matching'
                  ? 'bg-sky-700 text-white shadow-xs font-black'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Pestaña de Trabajo 1: Mercado & Matching (2 Columnas Holgadas)"
            >
              <i className="fa-solid fa-boxes-stacked text-[10px]"></i>
              <span>Mercado & Matching</span>
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceTab('pipeline')}
              className={`px-2 xl:px-2.5 py-1 text-xs font-bold rounded-md transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                workspaceTab === 'pipeline'
                  ? 'bg-indigo-700 text-white shadow-xs font-black'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="Pestaña de Trabajo 2: Pipeline de Fixtures"
            >
              <i className="fa-solid fa-timeline text-[10px]"></i>
              <span>Pipeline Fixtures</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[9px] font-mono font-bold ${
                  workspaceTab === 'pipeline'
                    ? 'bg-indigo-900 text-indigo-100'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {filteredFixtures.length}
              </span>
            </button>
          </div>
        </div>

        {/* Centro: KPIs Compactos en Franja Estilizada */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 overflow-x-auto py-0.5" aria-label="KPIs del Broker">
          {/* KPI 1: Operaciones Activas */}
          <div className="flex items-center gap-1.5 px-2 xl:px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 shrink-0 shadow-2xs" title="Operaciones en negociación activa">
            <div className="w-5 h-5 rounded-md bg-blue-100 text-blue-700 flex items-center justify-center text-[10px]">
              <i className="fa-solid fa-handshake"></i>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Operaciones Activas:</span>
              <span className="text-xs font-black text-slate-900 font-mono">{liveKpis.activeCount}</span>
            </div>
          </div>

          {/* KPI 2: Por Caducar (<24h) */}
          <div
            className={`flex items-center gap-1.5 px-2 xl:px-2.5 py-1 rounded-lg border shrink-0 shadow-2xs transition-all ${
              liveKpis.expiringSoonCount > 0
                ? 'bg-amber-50/90 border-amber-300 text-amber-900'
                : 'bg-slate-50 border-slate-200 text-slate-700'
            }`}
            title={liveKpis.expiringSoonCount > 0 ? 'Ofertas que requieren contraoferta urgente (<24h)' : 'Sin ofertas en riesgo'}
          >
            <div
              className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] ${
                liveKpis.expiringSoonCount > 0 ? 'bg-amber-200 text-amber-800 animate-pulse' : 'bg-slate-200 text-slate-600'
              }`}
            >
              <i className="fa-solid fa-clock"></i>
            </div>
            <div className="flex items-baseline gap-1">
              <span className={`text-[10px] font-black uppercase tracking-wider ${
                liveKpis.expiringSoonCount > 0 ? 'text-amber-800' : 'text-slate-500'
              }`}>
                Por Caducar (&lt;24h):
              </span>
              <span
                className={`text-xs font-black font-mono ${
                  liveKpis.expiringSoonCount > 0 ? 'text-amber-700' : 'text-slate-900'
                }`}
              >
                {liveKpis.expiringSoonCount}
              </span>
            </div>
          </div>

          {/* KPI 3: Comisión en Pipeline */}
          <div className="flex items-center gap-1.5 px-2 xl:px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 shrink-0 shadow-2xs" title="Comisión bruta estimada en Pipeline">
            <div className="w-5 h-5 rounded-md bg-sky-100 text-sky-700 flex items-center justify-center text-[10px]">
              <i className="fa-solid fa-file-invoice-dollar"></i>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Comisión en Pipeline:</span>
              <span className="text-xs font-black text-sky-700 font-mono">{formatCurrency(liveKpis.pipelineCommUsd)}</span>
            </div>
          </div>

          {/* KPI 4: Comisión Cerrada (Fixed) */}
          <div className="flex items-center gap-1.5 px-2 xl:px-2.5 py-1 rounded-lg bg-emerald-50/80 border border-emerald-200 text-emerald-900 shrink-0 shadow-2xs" title="Total consolidado de comisiones cerradas">
            <div className="w-5 h-5 rounded-md bg-emerald-200 text-emerald-800 flex items-center justify-center text-[10px]">
              <i className="fa-solid fa-award"></i>
            </div>
            <div className="flex items-baseline gap-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-800">Comisión Cerrada:</span>
              <span className="text-xs font-black text-emerald-700 font-mono">{formatCurrency(liveKpis.fixedCommUsd)}</span>
              <span className="px-1 py-0.2 rounded bg-emerald-200 text-emerald-900 text-[8px] font-bold font-mono">
                {liveKpis.fixedCount} Fixed
              </span>
            </div>
          </div>
        </div>

        {/* Lado Derecho: Checklist & Decisión y Refrescar */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Botón Checklist & Decisión */}
          <button
            type="button"
            onClick={() => setIsChecklistDecisionOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-2 xl:px-2.5 py-1 rounded-lg border font-bold text-xs transition shadow-2xs cursor-pointer whitespace-nowrap shrink-0 ${
              isChecklistDecisionOpen
                ? 'border-sky-500 bg-sky-50 text-sky-800'
                : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
            }`}
            title="Desplegar/Plegar Checklist Operativo y Resumen de Decisión"
          >
            <i className="fa-solid fa-clipboard-check text-sky-600 text-[11px]"></i>
            <span className="hidden sm:inline">Checklist & Decisión</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[9px] font-black border ${
                checklistPassedCount === checklistTotalCount
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                  : 'bg-amber-100 text-amber-800 border-amber-300'
              }`}
            >
              {checklistPassedCount}/{checklistTotalCount} OK
            </span>
            <i
              className={`fa-solid fa-chevron-${
                isChecklistDecisionOpen ? 'up' : 'down'
              } text-[9px] text-slate-400`}
            ></i>
          </button>

          {/* Botón Refrescar */}
          <button
            type="button"
            onClick={handleRefreshAll}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1 px-2 xl:px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs transition shadow-2xs cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            title="Refrescar datos de DataBridge"
          >
            <i className={`fa-solid fa-arrows-rotate text-[11px] text-sky-600 ${isRefreshing ? 'animate-spin' : ''}`}></i>
            <span className="hidden sm:inline">Refrescar</span>
          </button>
        </div>
      </header>

      {/* WRAPPER SCROLLABLE VERTICAL DE CONTENIDO (HEADER PERMANECE FIJO) */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col">

      {/* =========================================================================
          PANEL INLINE: CHECKLIST OPERATIVO & RESUMEN DE DECISIÓN (LIGHT UI)
          ========================================================================= */}
      {isChecklistDecisionOpen && (
        <section
          className="shrink-0 bg-white border-b border-slate-200 shadow-sm"
          aria-label="Panel de Checklist Operativo y Resumen de Decisión"
        >
          {/* Subcabecera del Panel */}
          <div className="bg-slate-50 border-b border-slate-200 px-4 py-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-sky-500"></span>
              <h2 className="text-xs font-black uppercase tracking-wider text-slate-800">
                Checklist Operativo & Toma de Decisión
              </h2>
              <span className="text-[11px] text-slate-500 font-mono">
                ({estimationSnapshot.pol || 'POL'} ➔ {estimationSnapshot.pod || 'POD'})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={refreshEstimationSnapshot}
                className="text-slate-500 hover:text-slate-800 text-xs px-2 py-0.5 rounded hover:bg-slate-200/60 transition flex items-center gap-1 cursor-pointer"
                title="Actualizar datos desde el Estimador"
              >
                <i className="fa-solid fa-arrows-rotate text-[10px]"></i>
                <span>Sincronizar</span>
              </button>
              <button
                type="button"
                onClick={() => setIsChecklistDecisionOpen(false)}
                className="text-slate-400 hover:text-slate-700 text-sm px-2 py-0.5 rounded hover:bg-slate-200/60 transition cursor-pointer"
                title="Plegar panel"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
          </div>

          {/* Dos bloques lado a lado */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 p-4">
            {/* -------------------------------------------------------------------
                BLOQUE IZQUIERDO: CHECKLIST OPERATIVO & COMERCIAL
                ------------------------------------------------------------------- */}
            <div className="flex flex-col bg-slate-50/60 border border-slate-200 rounded-xl p-3.5 shadow-2xs">
              <div className="flex items-center justify-between pb-2.5 mb-3 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-lg bg-sky-100 text-sky-700 flex items-center justify-center text-xs">
                    <i className="fa-solid fa-list-check"></i>
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-slate-900">Checklist Operativo & Comercial</h3>
                    <p className="text-[10px] text-slate-500">Reactivo al estado actual de la estimación activa</p>
                  </div>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${
                    checklistPassedCount === checklistTotalCount
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                      : 'bg-amber-100 text-amber-800 border-amber-300'
                  }`}
                >
                  {checklistPassedCount}/{checklistTotalCount} OK
                </span>
              </div>

              {/* Lista de 8 Items */}
              <div className="space-y-2">
                {checklistItems.map((item) => (
                  <div
                    key={item.id}
                    className={`p-2.5 rounded-lg border transition-all flex items-center justify-between gap-3 ${
                      item.isOk
                        ? 'bg-white border-slate-200 hover:border-slate-300'
                        : 'bg-amber-50/40 border-amber-200 hover:border-amber-300'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div
                        className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 text-xs mt-0.5 ${
                          item.isOk ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        <i className={`fa-solid ${item.icon}`}></i>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-slate-900">{item.title}</span>
                        </div>
                        <p
                          className={`text-[11px] truncate mt-0.5 ${
                            item.isOk ? 'text-slate-600 font-mono' : 'text-amber-800 font-medium'
                          }`}
                          title={item.detail}
                        >
                          {item.detail}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {item.isOk ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                          <i className="fa-solid fa-check text-[9px]"></i>
                          <span>OK</span>
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                          <i className="fa-solid fa-triangle-exclamation text-[9px] text-amber-600"></i>
                          <span>Pendiente / Revisar</span>
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => jumpToEstimator(item.jumpId)}
                        className="px-2 py-1 rounded bg-slate-100 hover:bg-sky-50 text-slate-600 hover:text-sky-700 font-bold text-[10px] border border-slate-200 hover:border-sky-300 transition flex items-center gap-1 cursor-pointer"
                        title="Saltar a la sección correspondiente del Estimador"
                      >
                        <span>Revisar</span>
                        <i className="fa-solid fa-arrow-up-right-from-square text-[9px]"></i>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* -------------------------------------------------------------------
                BLOQUE DERECHO: RESUMEN DE TOMA DE DECISIÓN (ARMADOR VS FLETADOR)
                ------------------------------------------------------------------- */}
            <div className="flex flex-col bg-slate-50/60 border border-slate-200 rounded-xl p-3.5 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-3 border-b border-slate-200">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center text-xs">
                    <i className="fa-solid fa-scale-balanced"></i>
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-slate-900">Resumen de Toma de Decisión</h3>
                    <p className="text-[10px] text-slate-500">Exclusivo sobre datos calculados por el motor</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {/* Selector de Enfoque */}
                  <div className="inline-flex rounded-lg bg-white p-0.5 border border-slate-200 shadow-2xs">
                    <button
                      type="button"
                      onClick={() => setDecisionRole('owner')}
                      className={`px-2.5 py-1 text-xs font-bold rounded-md transition flex items-center gap-1.5 cursor-pointer ${
                        decisionRole === 'owner'
                          ? 'bg-sky-700 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <i className="fa-solid fa-ship text-[10px]"></i>
                      <span>Vista Armador</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDecisionRole('charterer')}
                      className={`px-2.5 py-1 text-xs font-bold rounded-md transition flex items-center gap-1.5 cursor-pointer ${
                        decisionRole === 'charterer'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <i className="fa-solid fa-boxes-packing text-[10px]"></i>
                      <span>Vista Fletador</span>
                    </button>
                  </div>

                  {/* Botón Copiar Resumen */}
                  <button
                    type="button"
                    onClick={handleCopySummary}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold border transition shadow-2xs cursor-pointer ${
                      copySuccess
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                    }`}
                    title="Copiar informe ejecutivo al portapapeles"
                  >
                    <i className={`fa-solid ${copySuccess ? 'fa-check' : 'fa-copy text-sky-600'}`}></i>
                    <span>{copySuccess ? '¡Copiado!' : 'Copiar Resumen'}</span>
                  </button>
                </div>
              </div>

              {/* VISTA ARMADOR */}
              {decisionRole === 'owner' && (
                <div className="space-y-3 flex-1">
                  {/* Métricas Principales Armador */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="bg-white border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                      <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Break-Even del Viaje</p>
                      <div className="flex items-baseline gap-1 mt-0.5">
                        <span className="text-lg font-black font-mono text-slate-900">
                          ${estimationSnapshot.breakEven.toFixed(2)}
                        </span>
                        <span className="text-[10px] font-bold text-slate-400">/MT</span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-0.5">Coste unitario mínimo de cobertura</p>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                      <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Flete Propuesto / Compra</p>
                      <div className="flex items-baseline gap-1 mt-0.5">
                        <span className="text-lg font-black font-mono text-sky-700">
                          ${estimationSnapshot.effectiveBuyRate.toFixed(2)}
                        </span>
                        <span className="text-[10px] font-bold text-slate-400">/MT</span>
                      </div>
                      <p className="text-[10px] text-emerald-700 font-bold mt-0.5">
                        Spread: {estimationSnapshot.effectiveBuyRate >= estimationSnapshot.breakEven ? '+' : ''}$
                        {(estimationSnapshot.effectiveBuyRate - estimationSnapshot.breakEven).toFixed(2)} /MT
                      </p>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">TCE Diario Estimado</p>
                        <span className="text-[9px] font-mono text-slate-400">Obj: ${Math.round(estimationSnapshot.tceTarget).toLocaleString()}</span>
                      </div>
                      <div className="flex items-baseline gap-1 mt-0.5">
                        <span className="text-lg font-black font-mono text-indigo-700">
                          ${Math.round(estimationSnapshot.tceDaily).toLocaleString()}
                        </span>
                        <span className="text-[10px] font-bold text-slate-400">USD/d</span>
                      </div>
                      <p
                        className={`text-[10px] font-bold mt-0.5 ${
                          estimationSnapshot.tceSpread >= 0 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {estimationSnapshot.tceSpread >= 0 ? '▲ +' : '▼ '}
                        ${Math.round(estimationSnapshot.tceSpread).toLocaleString()} USD/d vs objetivo
                      </p>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                      <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Días Totales del Viaje</p>
                      <div className="flex items-baseline gap-1 mt-0.5">
                        <span className="text-lg font-black font-mono text-slate-900">
                          {estimationSnapshot.totalDays.toFixed(1)}
                        </span>
                        <span className="text-[10px] font-bold text-slate-400">días</span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-0.5 font-mono">
                        Mar: {estimationSnapshot.daysLaden.toFixed(1)}d · Pto: {estimationSnapshot.daysPort.toFixed(1)}d · Lastre: {estimationSnapshot.daysBallast.toFixed(1)}d
                      </p>
                    </div>
                  </div>

                  {/* Alertas de Riesgo Operacional Armador */}
                  <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2 shadow-2xs">
                    <h4 className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <i className="fa-solid fa-triangle-exclamation text-amber-500"></i>
                      <span>Alertas de Riesgo Operacional (Armador)</span>
                    </h4>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                      {/* Clima */}
                      <div
                        className={`p-2 rounded-lg border text-[11px] ${
                          estimationSnapshot.hasWeatherRisk
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                        }`}
                      >
                        <div className="font-bold flex items-center gap-1 mb-0.5">
                          <i className="fa-solid fa-cloud-sun-rain"></i>
                          <span>Factor Clima</span>
                        </div>
                        <p className="text-[10px] leading-tight">
                          {estimationSnapshot.hasWeatherRisk
                            ? `Margen activo (+${estimationSnapshot.marginDays.toFixed(1)} días de colchón meteorológico).`
                            : 'Sin penalización climática en la ruta.'}
                        </p>
                      </div>

                      {/* Demoras */}
                      <div
                        className={`p-2 rounded-lg border text-[11px] ${
                          estimationSnapshot.hasDemurrageRisk
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                        }`}
                      >
                        <div className="font-bold flex items-center gap-1 mb-0.5">
                          <i className="fa-solid fa-hourglass-half"></i>
                          <span>Demoras en Puerto</span>
                        </div>
                        <p className="text-[10px] leading-tight">
                          {estimationSnapshot.hasDemurrageRisk
                            ? 'Riesgo de sobrepasar laytime por cadencia de carga/descarga.'
                            : 'Tiempos portuarios dentro del rango seguro.'}
                        </p>
                      </div>

                      {/* Lastre */}
                      <div
                        className={`p-2 rounded-lg border text-[11px] ${
                          estimationSnapshot.distBallast > 0
                            ? 'bg-blue-50 border-blue-200 text-blue-900'
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        <div className="font-bold flex items-center gap-1 mb-0.5">
                          <i className="fa-solid fa-route"></i>
                          <span>Tramo de Lastre</span>
                        </div>
                        <p className="text-[10px] leading-tight font-mono">
                          {estimationSnapshot.distBallast > 0
                            ? `${Math.round(estimationSnapshot.distBallast).toLocaleString()} NM (${estimationSnapshot.daysBallast.toFixed(1)}d) computados en viaje.`
                            : 'Ruta directa sin reposicionamiento.'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* VISTA FLETADOR */}
              {decisionRole === 'charterer' && (
                <div className="space-y-3 flex-1">
                  {/* Métricas Principales Fletador */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="bg-white border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                      <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Flete Compra vs. Venta</p>
                      <div className="flex items-baseline gap-1 mt-0.5">
                        <span className="text-base font-black font-mono text-slate-800">
                          ${estimationSnapshot.effectiveBuyRate.toFixed(2)}
                        </span>
                        <span className="text-xs text-slate-400">/</span>
                        <span className="text-lg font-black font-mono text-amber-700">
                          ${estimationSnapshot.effectiveSellRate.toFixed(2)}
                        </span>
                        <span className="text-[10px] font-bold text-slate-400">/MT</span>
                      </div>
                      <p className="text-[10px] text-amber-800 font-bold mt-0.5">
                        Spread Bruto: +${estimationSnapshot.grossSpreadPerMt.toFixed(2)} /MT
                      </p>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                      <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Comisión Broker</p>
                      <div className="flex items-baseline gap-1 mt-0.5">
                        <span className="text-lg font-black font-mono text-indigo-700">
                          {estimationSnapshot.commPct}%
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">
                          (${Math.round(estimationSnapshot.brokerCommUsd).toLocaleString()} USD)
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-0.5">Base calculada sobre flete de venta</p>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                      <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Arbitraje / Margen Neto</p>
                      <div className="flex items-baseline gap-1 mt-0.5">
                        <span className="text-lg font-black font-mono text-emerald-700">
                          ${estimationSnapshot.netMarginPerMt.toFixed(2)}
                        </span>
                        <span className="text-[10px] font-bold text-slate-400">/MT</span>
                      </div>
                      <p className="text-[10px] text-emerald-700 font-bold mt-0.5">
                        Total: ${Math.round(estimationSnapshot.netProfitCharterer).toLocaleString()} USD neto
                      </p>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                      <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Estancia Portuaria</p>
                      <div className="flex items-baseline gap-1 mt-0.5">
                        <span className="text-lg font-black font-mono text-slate-900">
                          {estimationSnapshot.daysPort.toFixed(1)}
                        </span>
                        <span className="text-[10px] font-bold text-slate-400">días puerto</span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-0.5 font-mono">
                        Carga: {estimationSnapshot.loadRate.toLocaleString()} · Desc: {estimationSnapshot.dischRate.toLocaleString()} MT/d
                      </p>
                    </div>
                  </div>

                  {/* Puntos Críticos de Negociación */}
                  <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2 shadow-2xs">
                    <h4 className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <i className="fa-solid fa-handshake-angle text-indigo-500"></i>
                      <span>Puntos Críticos de Negociación (Fletador)</span>
                    </h4>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                      {/* Laytime */}
                      <div className="p-2 rounded-lg border bg-slate-50 border-slate-200 text-[11px]">
                        <div className="font-bold text-slate-800 flex items-center gap-1 mb-0.5">
                          <i className="fa-solid fa-calendar-days text-sky-600"></i>
                          <span>Laytime & Ventana</span>
                        </div>
                        <p className="text-[10px] text-slate-600 leading-tight">
                          {estimationSnapshot.laydays || estimationSnapshot.cancelling
                            ? `${estimationSnapshot.laydays || 'Abierto'} al ${estimationSnapshot.cancelling || 'Límite'}`
                            : 'Ventana laycan sin fijar en contrato.'}
                        </p>
                      </div>

                      {/* Demurrage */}
                      <div className="p-2 rounded-lg border bg-slate-50 border-slate-200 text-[11px]">
                        <div className="font-bold text-slate-800 flex items-center gap-1 mb-0.5">
                          <i className="fa-solid fa-coins text-amber-600"></i>
                          <span>Tarifa Demurrage</span>
                        </div>
                        <p className="text-[10px] text-slate-600 leading-tight font-mono">
                          ${Math.round(estimationSnapshot.demurrageRate).toLocaleString()} USD/día acordados.
                        </p>
                      </div>

                      {/* Margen de Seguridad */}
                      <div className="p-2 rounded-lg border bg-slate-50 border-slate-200 text-[11px]">
                        <div className="font-bold text-slate-800 flex items-center gap-1 mb-0.5">
                          <i className="fa-solid fa-shield-halved text-emerald-600"></i>
                          <span>Margen de Seguridad</span>
                        </div>
                        <p className="text-[10px] text-slate-600 leading-tight">
                          {estimationSnapshot.marginDays > 0
                            ? `Colchón de ${estimationSnapshot.marginDays.toFixed(1)} días integrado.`
                            : 'Sin margen de contingencia adicional.'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* CHECKLIST DETERMINISTA DE ESTADO DEL EXPEDIENTE (SINCRONIZADO CON VISTA ARMADOR / FLETADOR) */}
          <div className="px-4 pb-4">
            {(() => {
              const activeFixture = drawerFixture || (selectedCargo ? fixtures.find(
                (f) => String(f.charterer_cargo_id || f.cargo_inquiry_id) === String(selectedCargo.id) ||
                       String(f.id) === String(selectedCargo.broker_fixture_id || selectedCargo.brokerFixtureId)
              ) : null);

              const activeInquiry = selectedCargo || (activeFixture ? (combinedCargoes?.find(
                (c) => String(c.broker_fixture_id || c.brokerFixtureId) === String(activeFixture.id) ||
                       String(c.id) === String(activeFixture.charterer_cargo_id || activeFixture.cargo_inquiry_id)
              ) || openCargoes?.find(
                (c) => String(c.broker_fixture_id || c.brokerFixtureId) === String(activeFixture.id) ||
                       String(c.id) === String(activeFixture.charterer_cargo_id || activeFixture.cargo_inquiry_id)
              )) : null);

              const activeWorkflow = activeFixture ? pipelineWorkflowsMap[activeFixture.id] : null;
              const checklistRole = decisionRole === 'owner' ? 'OWNER' : (decisionRole === 'charterer' ? 'SHIPPER' : 'BROKER');

              if (!activeFixture && !activeInquiry) {
                return (
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                    <i className="fa-solid fa-circle-info text-slate-400"></i>
                    <span>
                      Seleccione una carga en el Mercado o un expediente en el Pipeline para visualizar el estado exacto de la negociación comercial en tiempo real.
                    </span>
                  </div>
                );
              }

              return (
                <NegotiationStatusChecklist
                  role={checklistRole}
                  fixture={activeFixture}
                  inquiry={activeInquiry}
                  workflow={activeWorkflow}
                  compact={false}
                />
              );
            })()}
          </div>
        </section>
      )}

      {/* =========================================================================
          PESTAÑA 1: MERCADO & MATCHING (LAYOUT HÍBRIDO AUTO: ESTADO A 42%/58% Y ESTADO B CARTERA 100%)
          ========================================================================= */}
      {workspaceTab === 'market_matching' && (
        <main
          className={`flex-1 min-h-[680px] lg:min-h-[720px] gap-3 p-3 overflow-hidden w-full ${
            col1ActiveTab === 'contacts'
              ? 'flex flex-col'
              : 'grid grid-cols-1 lg:grid-cols-[42%_minmax(0,1fr)]'
          }`}
        >
          {/* -----------------------------------------------------------------------
              COLUMNA 1 (IZQUIERDA, lg:w-[360px] xl:w-[390px] shrink-0 migrado a lg:grid-cols-[42%_minmax(0,1fr)] y 100% en Mi Cartera): MERCADO & CARGAS O MI CARTERA
              ----------------------------------------------------------------------- */}
          <section
            className={`w-full min-w-0 flex flex-col bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden min-h-0 ${
              col1ActiveTab === 'contacts' ? 'flex-1' : ''
            }`}
            aria-label="Cargas, Filtros y Cartera de Contactos"
          >
          {/* Pestañas Superiores de Columna 1 */}
          <div className="flex border-b border-slate-200 bg-slate-50 shrink-0">
            <button
              type="button"
              onClick={() => setCol1ActiveTab('market')}
              className={`flex-1 py-2 px-1.5 text-center text-xs font-bold transition border-b-2 cursor-pointer flex items-center justify-center gap-1 ${
                col1ActiveTab === 'market'
                  ? 'border-sky-600 text-sky-800 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <i className="fa-solid fa-boxes-stacked text-[11px] text-sky-700"></i>
              <span>Mercado & Cargas</span>
            </button>
            <button
              type="button"
              onClick={() => setCol1ActiveTab('open_positions')}
              className={`flex-1 py-2 px-1.5 text-center text-xs font-bold transition border-b-2 cursor-pointer flex items-center justify-center gap-1 ${
                col1ActiveTab === 'open_positions'
                  ? 'border-teal-600 text-teal-800 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <i className="fa-solid fa-ship text-[11px] text-teal-700"></i>
              <span>Barcos Open</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  col1ActiveTab === 'open_positions' ? 'bg-teal-100 text-teal-900 border border-teal-300' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {openPositions.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setCol1ActiveTab('contacts')}
              className={`flex-1 py-2 px-1.5 text-center text-xs font-bold transition border-b-2 cursor-pointer flex items-center justify-center gap-1 ${
                col1ActiveTab === 'contacts'
                  ? 'border-sky-600 text-sky-800 bg-white'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <i className="fa-solid fa-address-book text-[11px] text-indigo-700"></i>
              <span>Mi Cartera</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  col1ActiveTab === 'contacts' ? 'bg-sky-100 text-sky-900 border border-sky-300' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {contactsCounts.total}
              </span>
            </button>
          </div>

          {/* VISTA 1A: MERCADO & CARGAS ABIERTAS */}
          {col1ActiveTab === 'market' && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {/* Barra Superior de Mercado: Buscador, Desplegable Filtros y + Nueva Orden */}
              <div className="p-2.5 border-b border-slate-200 bg-white shrink-0 space-y-2">
                <div className="flex items-center gap-1.5">
                  {/* Buscador Visible */}
                  <div className="relative flex-1">
                    <input
                      type="text"
                      placeholder="Buscar empresa, puerto..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && triggerBrokerMatch()}
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg pl-7 pr-2 py-1 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500 font-medium"
                    />
                    <i className="fa-solid fa-magnifying-glass absolute left-2.5 top-2 text-slate-400 text-[10px]"></i>
                  </div>

                  {/* Botón Buscar */}
                  <button
                    type="button"
                    onClick={() => triggerBrokerMatch()}
                    className="px-2.5 py-1 bg-sky-700 hover:bg-sky-800 text-white rounded-lg text-xs font-bold transition shadow-2xs cursor-pointer shrink-0"
                    title="Filtrar Mercado"
                  >
                    <i className="fa-solid fa-magnifying-glass"></i>
                  </button>

                  {/* Desplegable Filtros (Corredor Marítimo, País Carga, País Descarga) */}
                  <button
                    type="button"
                    onClick={() => setIsMarketFiltersDropdownOpen((prev) => !prev)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-bold transition shadow-2xs cursor-pointer shrink-0 ${
                      isMarketFiltersDropdownOpen || corridor !== 'ALL' || loadCountry || dischargeCountry
                        ? 'border-sky-500 bg-sky-50 text-sky-800'
                        : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
                    }`}
                    title="Desplegar/Plegar filtros avanzados"
                  >
                    <i className="fa-solid fa-sliders text-sky-600 text-[10px]"></i>
                    <span>Filtros</span>
                    {(corridor !== 'ALL' || loadCountry || dischargeCountry) && (
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-600"></span>
                    )}
                    <i
                      className={`fa-solid fa-chevron-${
                        isMarketFiltersDropdownOpen ? 'up' : 'down'
                      } text-[8px] text-slate-400`}
                    ></i>
                  </button>

                  {/* Nueva Orden Visible */}
                  <button
                    type="button"
                    onClick={handleOpenNewBrokerOrderModal}
                    className="px-2.5 py-1 bg-indigo-700 hover:bg-indigo-800 text-white rounded-lg text-xs font-bold transition shadow-2xs cursor-pointer flex items-center gap-1 shrink-0"
                    title="Registrar nueva orden privada de cliente"
                  >
                    <i className="fa-solid fa-plus text-[10px]"></i>
                    <span>Nueva Orden</span>
                  </button>
                </div>

                {/* Desplegable de Filtros */}
                {isMarketFiltersDropdownOpen && (
                  <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                        Filtros de Mercado
                      </span>
                      {(corridor !== 'ALL' || loadCountry || dischargeCountry || selectedCargo) && (
                        <button
                          type="button"
                          onClick={() => {
                            setCorridor('ALL');
                            setLoadCountry('');
                            setDischargeCountry('');
                            handleClearSelectedCargo();
                            triggerBrokerMatch({ corridor: 'ALL' });
                          }}
                          className="text-[10px] text-rose-600 hover:text-rose-800 font-bold underline cursor-pointer"
                        >
                          Limpiar Filtros
                        </button>
                      )}
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                        Corredor Marítimo
                      </label>
                      <select
                        value={corridor}
                        onChange={(e) => {
                          setCorridor(e.target.value);
                          triggerBrokerMatch({ corridor: e.target.value });
                        }}
                        className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500"
                      >
                        {CORRIDORS.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          País Carga (ISO)
                        </label>
                        <input
                          type="text"
                          placeholder="ej. DZ, ES"
                          maxLength={2}
                          value={loadCountry}
                          onChange={(e) => setLoadCountry(e.target.value.toUpperCase())}
                          onBlur={() => triggerBrokerMatch()}
                          className="w-full bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 uppercase focus:outline-none focus:ring-1 focus:ring-sky-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          País Descarga (ISO)
                        </label>
                        <input
                          type="text"
                          placeholder="ej. ES, IT"
                          maxLength={2}
                          value={dischargeCountry}
                          onChange={(e) => setDischargeCountry(e.target.value.toUpperCase())}
                          onBlur={() => triggerBrokerMatch()}
                          className="w-full bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 uppercase focus:outline-none focus:ring-1 focus:ring-sky-500"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Pestañas de Filtro Rápido: Todas | Cargadores Directos | Mis Órdenes | Archivadas */}
              <div className="flex border-b border-slate-200 bg-slate-50/80 shrink-0 px-2.5 pt-1.5 gap-1 text-[11px] font-bold overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setCargoQuickFilter('ALL')}
                  className={`px-2 py-1.5 rounded-t-lg transition border-b-2 flex items-center gap-1 cursor-pointer shrink-0 ${
                    cargoQuickFilter === 'ALL'
                      ? 'border-indigo-600 text-indigo-700 bg-white shadow-2xs font-black'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <span>Todas</span>
                  <span className="px-1 py-0.2 rounded text-[9px] bg-slate-200 text-slate-700 font-mono">
                    {cargoCounts.all}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setCargoQuickFilter('DIRECT')}
                  className={`px-2 py-1.5 rounded-t-lg transition border-b-2 flex items-center gap-1 cursor-pointer shrink-0 ${
                    cargoQuickFilter === 'DIRECT'
                      ? 'border-emerald-600 text-emerald-800 bg-white shadow-2xs font-black'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                  title="Cargas del Portal Cargador con verificación KYC"
                >
                  <i className="fa-solid fa-shield-check text-[10px] text-emerald-600"></i>
                  <span>Cargadores Directos</span>
                  <span className="px-1 py-0.2 rounded text-[9px] bg-emerald-100 text-emerald-800 font-mono font-bold">
                    {cargoCounts.direct}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setCargoQuickFilter('PRIVATE')}
                  className={`px-2 py-1.5 rounded-t-lg transition border-b-2 flex items-center gap-1 cursor-pointer shrink-0 ${
                    cargoQuickFilter === 'PRIVATE'
                      ? 'border-indigo-600 text-indigo-700 bg-white shadow-2xs font-black'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                  title="Órdenes Privadas del Bróker"
                >
                  <i className="fa-solid fa-lock text-[9px] text-slate-400"></i>
                  <span>Mis Órdenes</span>
                  <span className="px-1 py-0.2 rounded text-[9px] bg-indigo-100 text-indigo-800 font-mono font-bold">
                    {cargoCounts.private}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setCargoQuickFilter('ARCHIVED')}
                  className={`px-2 py-1.5 rounded-t-lg transition border-b-2 flex items-center gap-1 cursor-pointer shrink-0 ${
                    cargoQuickFilter === 'ARCHIVED'
                      ? 'border-amber-600 text-amber-800 bg-white shadow-2xs font-black'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                  title="Cargas y órdenes archivadas / descartadas de mi mesa"
                >
                  <i className="fa-solid fa-box-archive text-[9px] text-amber-600"></i>
                  <span>Archivadas</span>
                  <span className="px-1 py-0.2 rounded text-[9px] bg-amber-100 text-amber-800 font-mono font-bold">
                    {cargoCounts.archived}
                  </span>
                </button>
              </div>

              {/* Lista de Cargas Abiertas en la Plataforma y Órdenes Privadas */}
              <div className="flex-1 min-h-0 flex flex-col p-3 overflow-y-auto">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                    {cargoQuickFilter === 'ARCHIVED' ? 'Cargas Archivadas' : 'Cargas Disponibles'} ({combinedCargoes.length})
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap justify-end">
                    {cargoQuickFilter !== 'ARCHIVED' && (
                      <button
                        type="button"
                        onClick={handleCleanExpiredCargoes}
                        className="px-2 py-0.5 bg-slate-100 hover:bg-amber-100 text-slate-600 hover:text-amber-800 border border-slate-200 hover:border-amber-300 rounded-lg text-[10px] font-bold transition shadow-2xs cursor-pointer flex items-center gap-1"
                        title="Archivar de golpe cargas con fecha cancelling pasada o estado cerrado/fijado"
                      >
                        <i className="fa-solid fa-broom text-[9px]"></i>
                        <span>Limpiar caducadas{cargoCounts.expired > 0 ? ` (${cargoCounts.expired})` : ''}</span>
                      </button>
                    )}
                    {cargoQuickFilter !== 'ARCHIVED' && (
                      <button
                        type="button"
                        onClick={() => setHideTerminalCargoes((prev) => !prev)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border transition flex items-center gap-1 cursor-pointer ${
                          hideTerminalCargoes
                            ? 'bg-slate-100 text-slate-700 border-slate-300'
                            : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                        }`}
                        title={hideTerminalCargoes ? 'Ocultando fijadas/canceladas (clic para ver todas)' : 'Mostrando todas las cargas (clic para ocultar fijadas/canceladas)'}
                      >
                        <i className={`fa-solid ${hideTerminalCargoes ? 'fa-filter' : 'fa-filter-circle-xmark'} text-[9px]`}></i>
                        <span>{hideTerminalCargoes ? 'Solo Activas' : 'Ver Todas'}</span>
                      </button>
                    )}
                    {isLoadingCargoes && <span className="text-[10px] text-sky-600 font-bold">Cargando...</span>}
                  </div>
                </div>

                {combinedCargoes.length === 0 ? (
                  <div className="p-4 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50 text-slate-400">
                    <i className={`fa-solid ${cargoQuickFilter === 'ARCHIVED' ? 'fa-box-archive' : 'fa-ship'} text-2xl mb-2 text-slate-300`}></i>
                    <p className="font-semibold text-xs">
                      {cargoQuickFilter === 'ARCHIVED'
                        ? 'No hay cargas archivadas en tu mesa'
                        : 'Sin cargas disponibles en este filtro'}
                    </p>
                    <p className="text-[10px] mt-1 text-slate-500">
                      {cargoQuickFilter === 'ARCHIVED'
                        ? 'Las cargas u órdenes que archives u ocultes de tu mesa aparecerán aquí y podrás restaurarlas en cualquier momento.'
                        : 'Usa las pestañas superiores o pulsa “Nueva Orden” para registrar cargas privadas.'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {combinedCargoes.map((cargo) => {
                      const isSelected = selectedCargo?.id === cargo.id;
                      const isGuest = cargo.cargo_source === 'GUEST_INVITE';
                      const isDirect = cargo.cargo_source === 'charterer_portal' || isGuest;
                      const isPro = isDirect && !isGuest && cargo.shipper_plan_tier === 'pro';

                      const hasPhotos = Boolean(
                        cargo.has_photos ||
                        cargo.hasPhotos ||
                        (Array.isArray(cargo.photos) && cargo.photos.length > 0) ||
                        (Array.isArray(cargo.cargo_photos) && cargo.cargo_photos.length > 0) ||
                        cargo.vetting_snapshot_json?.hasPhotos ||
                        cargo.vetting_snapshot_json?.has_photos ||
                        cargo.vetting_snapshot_json?.photosCount > 0
                      );

                      const hasStowageH18 = Boolean(
                        cargo.has_h18 ||
                        cargo.hasH18 ||
                        cargo.has_stowage_h18 ||
                        cargo.hasStowageH18 ||
                        cargo.has_stowage_plan ||
                        cargo.hasStowagePlan ||
                        cargo.stowage_h18 ||
                        cargo.vetting_snapshot_json?.hasH18 ||
                        cargo.vetting_snapshot_json?.has_h18 ||
                        cargo.vetting_snapshot_json?.hasStowageH18 ||
                        cargo.vetting_snapshot_json?.has_stowage_h18 ||
                        cargo.vetting_snapshot_json?.hasStowagePlan ||
                        cargo.vetting_snapshot_json?.stowageH18
                      );

                      return (
                        <div
                          key={cargo.id || `${cargo.polName}-${cargo.podName}-${Math.random()}`}
                          onClick={() => handleSelectCargo(cargo)}
                          className={`p-2.5 rounded-xl border transition cursor-pointer ${
                            isSelected
                              ? 'border-indigo-500 bg-indigo-50/80 ring-1 ring-indigo-400 shadow-xs'
                              : isPro
                              ? 'border-amber-300 bg-amber-50/20 hover:border-amber-400 hover:bg-amber-50/40 shadow-2xs'
                              : isGuest
                              ? 'border-violet-200 bg-violet-50/20 hover:border-violet-300 hover:bg-violet-50/40'
                              : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {/* Micro-Línea con Chapa y Mini-Indicadores */}
                          <div className="flex items-center justify-between gap-1 mb-1.5 flex-wrap">
                            <div className="flex items-center gap-1 flex-wrap">
                              {isGuest ? (
                                <>
                                  <span
                                    className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-violet-100 text-violet-800 border border-violet-300 flex items-center gap-1 shadow-2xs"
                                    title="Carga de Invitado mediante Magic Link (GUEST_INVITE) · Aislamiento BROKERS_ONLY"
                                  >
                                    <i className="fa-solid fa-wand-magic-sparkles text-[8px] text-violet-600"></i>
                                    <span>Invitado · Magic Link</span>
                                  </span>
                                  {cargo.protect_agency_nomination && (
                                    <span
                                      className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-indigo-100 text-indigo-800 border border-indigo-300 flex items-center gap-1 shadow-2xs"
                                      title="Nominación de Agencia Marítima Protegida"
                                    >
                                      <i className="fa-solid fa-anchor text-[8px] text-indigo-600"></i>
                                      <span>Agencia Protegida</span>
                                    </span>
                                  )}
                                </>
                              ) : isDirect ? (
                                isPro ? (
                                  <>
                                    <span
                                      className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1 shadow-2xs"
                                      title="Cargador Verificado Nivel PRO — Máxima Prioridad de Asignación"
                                    >
                                      <i className="fa-solid fa-crown text-[8px] text-amber-700"></i>
                                      <span>CARGADOR PRO · PRIORITARIA</span>
                                    </span>
                                    {hasPhotos && (
                                      <span
                                        className="px-1 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[8px] font-bold flex items-center gap-0.5"
                                        title="Inspección visual / Fotos adjuntas en expediente"
                                      >
                                        <i className="fa-solid fa-camera text-[7px]"></i>
                                        <span>Fotos</span>
                                      </span>
                                    )}
                                    {hasStowageH18 && (
                                      <span
                                        className="px-1 py-0.2 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[8px] font-bold flex items-center gap-0.5"
                                        title="Cálculo técnico y plano Estiba H18 validado"
                                      >
                                        <i className="fa-solid fa-cubes-stacked text-[7px]"></i>
                                        <span>Estiba H18</span>
                                      </span>
                                    )}
                                  </>
                                ) : (
                                  <span
                                    className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1 shadow-2xs"
                                    title="Cargador Directo con Verificación KYC Completada"
                                  >
                                    <i className="fa-solid fa-shield-check text-[8px] text-emerald-600"></i>
                                    <span>CARGADOR DIRECTO · KYC OK</span>
                                  </span>
                                )
                              ) : (
                                <span
                                  className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-300 flex items-center gap-1"
                                  title="Orden Privada registrada por el Bróker"
                                >
                                  <i className="fa-solid fa-lock text-[8px] text-slate-500"></i>
                                  <span>ORDEN PRIVADA</span>
                                </span>
                              )}
                              {cargo?.mandateProof?.hasMandate ? (
                                cargo.mandateProof.status === 'VERIFIED_BY_BROKER' ? (
                                  <span
                                    className="px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-900 border border-emerald-300 text-[8px] font-black uppercase flex items-center gap-0.5"
                                    title={`Mandato Verificado para Armadores · Hash: ${cargo.mandateProof.custodyHash || ''}`}
                                  >
                                    <i className="fa-solid fa-stamp text-[7px] text-emerald-700"></i>
                                    <span>Mandato Validado</span>
                                  </span>
                                ) : (
                                  <span
                                    className="px-1.5 py-0.2 rounded bg-blue-100 text-blue-900 border border-blue-300 text-[8px] font-black uppercase flex items-center gap-0.5"
                                    title="Mandato de Carga Adjunto · Pendiente de validación"
                                  >
                                    <i className="fa-solid fa-file-shield text-[7px] text-blue-700"></i>
                                    <span>Mandato Adjunto</span>
                                  </span>
                                )
                              ) : null}
                              {cargoQuickFilter === 'ARCHIVED' && (
                                <span
                                  className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1"
                                  title="Carga u orden archivada / descartada de la mesa"
                                >
                                  <i className="fa-solid fa-box-archive text-[8px] text-amber-700"></i>
                                  <span>ARCHIVADA</span>
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {isSelected && (
                                <span className="px-1.5 py-0.2 rounded bg-sky-600 text-white text-[9px] font-black uppercase">
                                  Activa
                                </span>
                              )}
                              {cargoQuickFilter === 'ARCHIVED' ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleRestoreCargo(cargo);
                                    }}
                                    className="px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold shadow-xs transition cursor-pointer flex items-center gap-1"
                                    title="Restaurar a Cargas Disponibles"
                                  >
                                    <i className="fa-solid fa-rotate-left text-[9px]"></i>
                                    <span>Restaurar</span>
                                  </button>
                                  {!isDirect && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDeleteBrokerOrder(cargo);
                                      }}
                                      className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-slate-100 transition cursor-pointer"
                                      title="Eliminar orden privada"
                                    >
                                      <i className="fa-solid fa-trash-can text-[11px]"></i>
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleSimularViaje(cargo);
                                    }}
                                    className={isSelected
                                      ? "px-2 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10px] font-bold shadow-xs transition cursor-pointer flex items-center gap-1"
                                      : "p-1 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100 transition cursor-pointer"
                                    }
                                    title="Simular viaje en el Estimador"
                                  >
                                    <i className="fa-solid fa-play text-[9px]"></i>
                                    {isSelected && <span>Simular</span>}
                                  </button>
                                </>
                              ) : (
                                <>
                                  {(isPro || cargo?.mandateProof?.hasMandate) && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleOpenDossierModal(cargo);
                                      }}
                                      className={isSelected
                                        ? "px-1.5 py-0.5 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 text-[9px] font-bold transition flex items-center gap-0.5 cursor-pointer"
                                        : "p-1 text-amber-600 hover:text-amber-800 rounded hover:bg-amber-50 transition cursor-pointer"
                                      }
                                      title={cargo?.mandateProof?.hasMandate ? "Ver expediente y mandato de carga" : "Ver expediente del cargador PRO (Fotos / Estiba H18)"}
                                    >
                                      <i className="fa-solid fa-folder-open text-[8px]"></i>
                                      {isSelected && <span>{cargo?.mandateProof?.hasMandate ? "Expediente / Mandato" : "Expediente"}</span>}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const order = cargo;
                                      handleSimularViaje(order);
                                    }}
                                    className={isSelected
                                      ? "px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold shadow-xs transition cursor-pointer flex items-center gap-1"
                                      : "p-1 text-slate-400 hover:text-emerald-700 rounded hover:bg-slate-100 transition cursor-pointer"
                                    }
                                    title="Simular viaje en el Estimador"
                                  >
                                    <i className="fa-solid fa-play text-[9px]"></i>
                                    {isSelected && <span>Simular</span>}
                                  </button>
                                  {isDirect ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleArchiveCargo(cargo);
                                      }}
                                      className="p-1 text-slate-400 hover:text-amber-600 rounded hover:bg-slate-100 transition cursor-pointer"
                                      title="Ocultar / Archivar de mi mesa"
                                    >
                                      <i className="fa-solid fa-box-archive text-[11px]"></i>
                                    </button>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleArchiveCargo(cargo);
                                        }}
                                        className="p-1 text-slate-400 hover:text-amber-600 rounded hover:bg-slate-100 transition cursor-pointer"
                                        title="Archivar orden privada"
                                      >
                                        <i className="fa-solid fa-box-archive text-[11px]"></i>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleOpenEditBrokerOrder(cargo);
                                        }}
                                        className="p-1 text-slate-400 hover:text-indigo-600 rounded hover:bg-slate-100 transition cursor-pointer"
                                        title="Editar orden privada"
                                      >
                                        <i className="fa-regular fa-pen-to-square text-[11px]"></i>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleDeleteBrokerOrder(cargo);
                                        }}
                                        className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-slate-100 transition cursor-pointer"
                                        title="Eliminar orden privada"
                                      >
                                        <i className="fa-solid fa-trash-can text-[11px]"></i>
                                      </button>
                                    </>
                                  )}
                                </>
                              )}
                            </div>
                          </div>

                          {/* Ruta y Producto */}
                          <div className="font-black text-xs text-slate-900 leading-snug">
                            {cargo.polName || cargo.loadPort || 'POL'} &rarr; {cargo.podName || cargo.dischargePort || 'POD'}
                          </div>

                          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-600">
                            <span className="font-semibold truncate max-w-[140px] text-slate-700">
                              {cargo.cargoProduct || cargo.cargoType || 'Granel'}
                            </span>
                            <span className="font-bold text-indigo-800 font-mono">
                              {Number(cargo.cargoQtyMt || cargo.quantity_mt || 0).toLocaleString()} MT
                            </span>
                          </div>

                          {cargo.laydaysStartAt && (
                            <div className="mt-1 text-[10px] text-slate-500 flex items-center gap-1">
                              <i className="fa-regular fa-calendar text-[9px]"></i>
                              <span>
                                {cargo.laydaysStartAt.slice(0, 10)} &rarr; {cargo.cancellingAt?.slice(0, 10) || 'Prompt'}
                              </span>
                            </div>
                          )}

                          {/* Cliente solo si es orden privada o invitado */}
                          {isGuest && cargo.chartererName && (
                            <div className="mt-1 text-[10px] text-violet-700 truncate" title={cargo.chartererName}>
                              <span className="font-semibold text-violet-800">Invitado:</span> {cargo.chartererName}
                            </div>
                          )}
                          {!isDirect && cargo.chartererName && (
                            <div className="mt-1 text-[10px] text-slate-500 truncate" title={cargo.chartererName}>
                              <span className="font-semibold text-slate-600">Cliente:</span> {cargo.chartererName}
                            </div>
                          )}

                          {/* Plancha si existe */}
                          {(() => {
                            const lr = Number(cargo.loadRateMtDay) || 0;
                            const dr = Number(cargo.dischargeRateMtDay) || 0;
                            if (lr > 0 || dr > 0) {
                              const qty = Number(cargo.cargoQtyMt) || 0;
                              let estDaysStr = '';
                              if (qty > 0 && lr > 0 && dr > 0) {
                                const estDays = (qty / lr) + (qty / dr);
                                estDaysStr = ` · ${estDays.toFixed(2).replace('.', ',')} d`;
                              }
                              const lrDisplay = lr > 0 ? lr.toLocaleString('es-ES') : '-';
                              const drDisplay = dr > 0 ? dr.toLocaleString('es-ES') : '-';
                              const lPol = cargo.laytimePol || 'SHINC';
                              const lPod = cargo.laytimePod || 'SHINC';
                              return (
                                <div className="mt-1 text-[10px] font-medium text-indigo-700 bg-indigo-50/70 border border-indigo-100 rounded px-1.5 py-0.5 flex items-center justify-between">
                                  <span>{lrDisplay} / {drDisplay} MT/d · {lPol}/{lPod}{estDaysStr}</span>
                                  <span className="text-[9px] text-indigo-400 uppercase font-bold">Plancha</span>
                                </div>
                              );
                            }
                            return null;
                          })()}

                          {/* Pastilla / Aviso Clicable de Ofertas Recibidas en broker_fixtures */}
                          {(() => {
                            const cargoOffers = getOffersForCargo(cargo, fixtures);
                            const badgeLabel = formatOfferBadgeLabel(cargoOffers);
                            if (!badgeLabel || cargoOffers.length === 0) return null;
                            return (
                              <div className="mt-2 pt-1.5 border-t border-emerald-100/80">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleJumpToOffers(cargoOffers);
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[10px] shadow-xs hover:shadow-sm transition flex items-center justify-between gap-1.5 cursor-pointer group"
                                  title="Ver oferta(s) recibida(s) en Pipeline Fixtures"
                                >
                                  <span className="flex items-center gap-1.5 truncate">
                                    <span className="w-2 h-2 rounded-full bg-emerald-200 animate-ping shrink-0"></span>
                                    <span className="truncate">{badgeLabel}</span>
                                  </span>
                                  <i className="fa-solid fa-arrow-right text-[10px] opacity-80 group-hover:translate-x-0.5 transition-transform shrink-0"></i>
                                </button>
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* VISTA 1C: BARCOS OPEN / POSITION LISTS */}
          {col1ActiveTab === 'open_positions' && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {/* Filtros rápidos y acciones de Barcos Open */}
              <div className="p-2.5 border-b border-slate-200 bg-white shrink-0 space-y-2">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1">
                    <i className="fa-solid fa-ship text-teal-700"></i>
                    <span>Position Lists ({filteredOpenPositions.length})</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleSyncOpenFiltersWithActiveCargo}
                    className="px-2 py-0.5 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded text-[10px] font-bold transition flex items-center gap-1 cursor-pointer"
                    title="Sincronizar filtros de Barcos Open con la carga activa seleccionada"
                  >
                    <i className="fa-solid fa-crosshairs text-[9px]"></i>
                    <span>Sincronizar Carga</span>
                  </button>
                </div>

                {/* Grid de Filtros Rápidos */}
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  <div className="min-w-0">
                    <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">Corredor</label>
                    <select
                      value={openCorridor}
                      onChange={(e) => setOpenCorridor(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded px-1.5 py-1 text-[11px] text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-500 font-medium"
                    >
                      {CORRIDORS.map((c) => (
                        <option key={c.value} value={c.value}>{c.label}</option>
                      ))}
                    </select>
                  </div>

                  <div className="min-w-0">
                    <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">País Open (ISO)</label>
                    <input
                      type="text"
                      placeholder="Ej. DZ, ES, MA"
                      maxLength={2}
                      value={openCountry}
                      onChange={(e) => setOpenCountry(e.target.value.toUpperCase())}
                      className="w-full bg-slate-50 border border-slate-200 rounded px-1.5 py-1 text-[11px] text-slate-800 font-mono uppercase focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                  </div>

                  <div className="min-w-0">
                    <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">DWT Mín / Máx</label>
                    <div className="flex items-center gap-1 min-w-0">
                      <input
                        type="number"
                        placeholder="Mín"
                        value={openMinDwt}
                        onChange={(e) => setOpenMinDwt(e.target.value)}
                        className="w-1/2 bg-slate-50 border border-slate-200 rounded px-1.5 py-1 text-[11px] text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-500 min-w-0"
                      />
                      <span className="text-slate-400 text-[10px]">-</span>
                      <input
                        type="number"
                        placeholder="Máx"
                        value={openMaxDwt}
                        onChange={(e) => setOpenMaxDwt(e.target.value)}
                        className="w-1/2 bg-slate-50 border border-slate-200 rounded px-1.5 py-1 text-[11px] text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-500 min-w-0"
                      />
                    </div>
                  </div>

                  <div className="col-span-2 min-w-0">
                    <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">Fecha Open (Desde / Hasta)</label>
                    <div className="grid grid-cols-2 gap-1.5 min-w-0">
                      <input
                        type="date"
                        value={openDateFrom}
                        onChange={(e) => setOpenDateFrom(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded px-1 py-1 text-[10px] text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-500 min-w-0"
                      />
                      <input
                        type="date"
                        value={openDateTo}
                        onChange={(e) => setOpenDateTo(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded px-1 py-1 text-[10px] text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-500 min-w-0"
                      />
                    </div>
                  </div>
                </div>

                {/* Barra de Búsqueda y Botones de Alta / Importar */}
                <div className="space-y-1.5 pt-1">
                  <div className="relative w-full">
                    <input
                      type="text"
                      placeholder="Buscar buque, puerto open o armador..."
                      value={openSearchQuery}
                      onChange={(e) => setOpenSearchQuery(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg pl-7 pr-2 py-1 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-teal-500"
                    />
                    <i className="fa-solid fa-magnifying-glass absolute left-2.5 top-2 text-[10px] text-slate-400"></i>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={handleOpenNewOpenPositionModal}
                      className="w-full px-2 py-1 bg-teal-700 hover:bg-teal-800 text-white rounded-lg text-xs font-bold transition shadow-2xs cursor-pointer flex items-center justify-center gap-1"
                      title="Alta rápida de Barco Open"
                    >
                      <i className="fa-solid fa-plus text-[10px]"></i>
                      <span>Alta Barco</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setImportPositionListModalOpen(true)}
                      className="w-full px-2 py-1 bg-indigo-700 hover:bg-indigo-800 text-white rounded-lg text-xs font-bold transition shadow-2xs cursor-pointer flex items-center justify-center gap-1"
                      title="Pegar / Importar Position List"
                    >
                      <i className="fa-solid fa-file-import text-[10px]"></i>
                      <span>Pegar List</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Lista de Barcos Open */}
              <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 p-2 space-y-2">
                {isLoadingOpenPositions ? (
                  <div className="p-8 text-center text-slate-500 text-xs flex flex-col items-center justify-center gap-2">
                    <i className="fa-solid fa-circle-notch fa-spin text-teal-600 text-lg"></i>
                    <span>Consultando Position Lists en Neon...</span>
                  </div>
                ) : filteredOpenPositions.length === 0 ? (
                  <div className="p-8 text-center text-slate-500 text-xs flex flex-col items-center justify-center gap-2">
                    <i className="fa-solid fa-ship text-slate-300 text-3xl"></i>
                    <span className="font-bold text-slate-700">No hay barcos open que coincidan</span>
                    <p className="text-[11px] text-slate-400 max-w-xs">
                      Usa "Alta Barco" o "Pegar List" para incorporar buques disponibles o ajusta los filtros rápidos.
                    </p>
                  </div>
                ) : (
                  filteredOpenPositions.map((pos) => {
                    const vName = pos.vessel_name || pos.vesselName || 'TBN';
                    const vDwt = pos.dwt != null && Number(pos.dwt) > 0 ? Number(pos.dwt) : null;
                    const openP = pos.open_port || pos.openPort || 'Puerto N/D';
                    const openC = pos.open_country || pos.openCountry || '';
                    const dateFromNorm = pos.open_date_from ? String(pos.open_date_from).slice(0, 10) : '';
                    const dateToNorm = pos.open_date_to ? String(pos.open_date_to).slice(0, 10) : '';
                    const rawDates = pos.open_dates || pos.openDates;
                    const dates = rawDates
                      ? (String(rawDates).includes('T') ? String(rawDates).slice(0, 10) : String(rawDates))
                      : (dateFromNorm ? `${dateFromNorm}${dateToNorm ? ` · ${dateToNorm}` : ''}` : '');
                    const owner = pos.shipowner_name || pos.shipownerName || '';
                    const ballastEstimate = computeBallastEstimateToPol(pos, activeOrderPolCoords);

                    return (
                      <div
                        key={pos.id}
                        className="p-2.5 rounded-xl border border-slate-200 bg-white hover:border-teal-300 hover:shadow-xs transition space-y-2"
                      >
                        {/* Cabecera del Buque */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-black text-xs text-slate-900 tracking-tight">
                                {vName}
                              </span>
                              {vDwt && (
                                <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-800 font-bold text-[10px] border border-slate-200">
                                  {vDwt.toLocaleString()} DWT
                                </span>
                              )}
                              <span className="px-1.5 py-0.2 rounded bg-teal-50 text-teal-800 font-bold text-[10px] border border-teal-200">
                                {pos.vessel_type || pos.vesselType || 'General Cargo'}
                              </span>
                            </div>
                            {pos.imo && (
                              <span className="text-[10px] font-mono text-slate-400">
                                IMO {pos.imo}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleDeleteOpenPosition(pos)}
                              className="p-1 text-slate-400 hover:text-rose-600 rounded hover:bg-rose-50 transition cursor-pointer"
                              title="Eliminar posición open"
                            >
                              <i className="fa-regular fa-trash-can text-xs"></i>
                            </button>
                          </div>
                        </div>

                        {/* Ubicación y Fechas Open */}
                        <div className="flex items-center justify-between text-[11px] bg-slate-50 p-1.5 rounded-lg border border-slate-200">
                          <div className="flex items-center gap-1 font-semibold text-slate-800">
                            <i className="fa-solid fa-location-dot text-teal-600 text-[10px]"></i>
                            <span>Open {openP}</span>
                            {openC && (
                              <span className="px-1 py-0.2 rounded bg-white border border-slate-300 font-mono text-[9px] font-bold text-slate-700">
                                {openC}
                              </span>
                            )}
                          </div>
                          {dates && (
                            <span className="font-bold text-teal-800 text-[10px] flex items-center gap-1">
                              <i className="fa-regular fa-calendar text-[10px]"></i>
                              <span>{dates}</span>
                            </span>
                          )}
                        </div>

                        {/* Franja AIS Compacta (tema claro, sin bg-slate-800/900) */}
                        {pos.ais_lat != null && pos.ais_lon != null ? (
                          <div className="flex items-center justify-between flex-wrap gap-1.5 text-[10px] bg-emerald-50/70 border border-emerald-200/80 px-2 py-1 rounded-lg text-emerald-900">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800 font-bold text-[9px] border border-emerald-300">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                                <span>{pos.ais_status || 'AIS Live'}</span>
                              </span>
                              {pos.ais_speed_knots != null && !isNaN(Number(pos.ais_speed_knots)) && (
                                <span className="font-semibold text-emerald-950">
                                  {Number(pos.ais_speed_knots).toFixed(1)} kn
                                </span>
                              )}
                              {pos.ais_updated_at && (
                                <span className="text-emerald-700 text-[9px]">
                                  {formatAisRelativeTime(pos.ais_updated_at)}
                                </span>
                              )}
                            </div>
                            {ballastEstimate && (
                              <div className="text-[10px] font-medium text-emerald-800 flex items-center gap-1 ml-auto">
                                <i className="fa-solid fa-route text-[9px] text-emerald-600"></i>
                                <span>
                                  ~{ballastEstimate.distanceNm.toLocaleString()} NM a {activeOrderPolName || 'POL'} · ~{ballastEstimate.ballastDays} d lastre
                                </span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 text-[10px] text-slate-400 italic px-1 py-0.5">
                            <i className="fa-solid fa-satellite-dish text-[9px] text-slate-300"></i>
                            <span>Sin señal AIS registrada</span>
                          </div>
                        )}

                        {/* Armador & Notas */}
                        {(owner || pos.notes) && (
                          <div className="text-[11px] text-slate-600 space-y-0.5">
                            {owner && (
                              <div className="flex items-center gap-1 text-slate-700 font-medium">
                                <i className="fa-solid fa-building text-[10px] text-slate-400"></i>
                                <span>Armador: {owner}</span>
                              </div>
                            )}
                            {pos.notes && (
                              <p className="text-[10px] text-slate-500 italic truncate" title={pos.notes}>
                                {pos.notes}
                              </p>
                            )}
                          </div>
                        )}

                        {/* Acciones del Buque Open */}
                        <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => handleSimulateWithOpenPosition(pos)}
                            className="flex-1 py-1 px-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold text-[11px] transition shadow-2xs flex items-center justify-center gap-1 cursor-pointer"
                            title="Simular viaje en la Calculadora combinando la carga activa con este buque"
                          >
                            <i className="fa-solid fa-calculator text-[10px]"></i>
                            <span>Simular con este barco</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              handleLocateVesselOnMap({
                                vesselName: vName,
                                imo: pos.imo,
                                lat: pos.ais_lat,
                                lng: pos.ais_lon != null ? pos.ais_lon : pos.ais_lng,
                                openPort: pos.open_port,
                                polName: activeOrderPolName,
                                polCoords: activeOrderPolCoords
                              });
                            }}
                            className="py-1 px-2 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-bold text-[11px] transition flex items-center gap-1 cursor-pointer shadow-2xs"
                            title="Localizar buque en el Mapa y trazar derrota hasta POL"
                          >
                            <i className="fa-solid fa-location-crosshairs text-sky-600 text-[10px]"></i>
                            <span>Localizar</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleEnrichOpenPositionAis(pos)}
                            disabled={enrichingAisId === pos.id}
                            className="py-1 px-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-[11px] transition flex items-center gap-1 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shrink-0"
                            title="Consultar y enriquecer posición AIS en vivo o caché"
                          >
                            <i className={`fa-solid fa-satellite-dish ${enrichingAisId === pos.id ? 'fa-spin text-emerald-600' : ''} text-[10px]`}></i>
                            <span>AIS</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              handleOpenAddToPipeline({
                                vessel_name: vName,
                                vessel_imo: pos.imo || '',
                                dwt: vDwt,
                                company_name: owner || '',
                                counterparty_name: owner || '',
                                company_id: pos.owner_company_id || null,
                                contact_email: pos.contact_email || pos.owner_desk_email || pos.owner_fallback_email || '',
                                load_port: openP,
                              });
                            }}
                            className="py-1 px-2 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold text-[11px] transition flex items-center gap-1 cursor-pointer"
                            title="Circular o abrir Pipeline con este buque precargado"
                          >
                            <i className="fa-solid fa-paper-plane text-[10px]"></i>
                            <span>Pipeline</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* VISTA 1B: MI CARTERA (TABLA CRM A ANCHO COMPLETO 100%) */}
          {col1ActiveTab === 'contacts' && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-white">
              {/* Barra de Filtros y Búsqueda Superior */}
              <div className="p-3 border-b border-slate-200 bg-white shrink-0 space-y-2.5">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                  {/* Buscador Visible */}
                  <div className="relative flex-1 max-w-md">
                    <input
                      type="text"
                      placeholder="Buscar por empresa, email, país, etiquetas..."
                      value={contactSearchQuery}
                      onChange={(e) => {
                        setContactSearchQuery(e.target.value);
                        setContactPage(1);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          setContactPage(1);
                          loadContactsData();
                        }
                      }}
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-sky-500 font-medium"
                    />
                    <i className="fa-solid fa-magnifying-glass absolute left-2.5 top-2.5 text-xs text-slate-400"></i>
                    {contactSearchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setContactSearchQuery('');
                          setContactPage(1);
                        }}
                        className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                      >
                        <i className="fa-solid fa-xmark"></i>
                      </button>
                    )}
                  </div>

                  {/* Acciones y Botón + Nuevo Contacto */}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setContactPage(1);
                        loadContactsData({ isManual: true });
                      }}
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 hover:text-slate-900 transition cursor-pointer text-xs"
                      title="Refrescar contactos"
                    >
                      <i className={`fa-solid fa-rotate ${isLoadingContacts ? 'animate-spin text-sky-600' : ''}`}></i>
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenNewContactModal}
                      className="px-3 py-1.5 bg-indigo-700 hover:bg-indigo-800 text-white rounded-lg text-xs font-bold transition shadow-2xs cursor-pointer flex items-center gap-1.5 shrink-0"
                      title="Añadir nuevo contacto a Mi Cartera"
                    >
                      <i className="fa-solid fa-user-plus text-[11px]"></i>
                      <span>+ Nuevo Contacto</span>
                    </button>
                  </div>
                </div>

                {/* Filtros por Rol sin abreviaturas recortadas */}
                <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                  {CONTACT_ROLES.map((r) => {
                    const isSelected = contactRoleFilter === r.id;
                    const countVal = getRoleCount(r.id);

                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setContactRoleFilter(r.id);
                          setContactPage(1);
                          loadContactsData({ role: r.id });
                        }}
                        className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap transition cursor-pointer border flex items-center gap-1.5 ${
                          isSelected
                            ? 'bg-indigo-700 text-white border-indigo-700 shadow-2xs'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <span>{r.label}</span>
                        <span
                          className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                            isSelected ? 'bg-indigo-900 text-white' : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {countVal}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Contenedor de la Tabla CRM */}
              <div className="flex-1 min-h-0 overflow-y-auto overflow-x-auto">
                {isLoadingContacts ? (
                  <div className="p-12 text-center text-slate-500">
                    <i className="fa-solid fa-spinner animate-spin text-3xl mb-3 text-indigo-600"></i>
                    <p className="font-semibold text-xs">Cargando cartera de contactos...</p>
                  </div>
                ) : filteredContacts.length === 0 ? (
                  <div className="m-6 p-8 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50 text-slate-400">
                    <i className="fa-solid fa-address-book text-3xl mb-2.5 text-slate-300"></i>
                    <p className="font-semibold text-xs text-slate-700">Sin contactos en esta vista</p>
                    <p className="text-[11px] mt-1 text-slate-500 max-w-md mx-auto">
                      {contactSearchQuery
                        ? 'No se encontraron contactos que coincidan con la búsqueda.'
                        : 'No hay contactos registrados con este filtro. Pulsa "+ Nuevo Contacto" para registrar armadores, cargadores o agentes.'}
                    </p>
                    {contactSearchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setContactSearchQuery('');
                          setContactRoleFilter('ALL');
                          setContactPage(1);
                        }}
                        className="mt-3 px-3 py-1 bg-white border border-slate-200 rounded-lg text-xs font-bold text-sky-700 hover:text-sky-900 shadow-2xs cursor-pointer"
                      >
                        Limpiar Búsqueda
                      </button>
                    )}
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-700 text-[11px] font-black uppercase tracking-wider sticky top-0 z-10">
                      <tr>
                        <th className="py-2.5 px-3">Empresa</th>
                        <th className="py-2.5 px-3 text-center w-16">País</th>
                        <th className="py-2.5 px-3 w-36">Rol</th>
                        <th className="py-2.5 px-3 min-w-[200px]">Contacto / Email</th>
                        <th className="py-2.5 px-3 min-w-[180px]">Flota / Perfil</th>
                        <th className="py-2.5 px-3 text-right min-w-[230px]">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {paginatedContacts.map((contact) => {
                        const roleInfo = getRoleBadge(contact.contact_role);
                        const cleanPhone = (contact.phone_whatsapp || '').replace(/[^0-9+]/g, '');
                        const isDesk = contact.email_tier === 'DESK';
                        const effectiveEmail = contact.resolved_email || contact.email || '';
                        const isPending = pendingIds.has(String(contact.id || contact.company_id || contact.custom_name));

                        return (
                          <tr
                            key={contact.id || contact.custom_name}
                            className="hover:bg-slate-50/80 transition-colors group"
                          >
                            {/* Columna 1: Empresa */}
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={isPending}
                                  onClick={() => handleToggleFavoriteContact(contact)}
                                  className={`p-1 rounded hover:bg-slate-100 transition shrink-0 ${
                                    isPending ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                                  }`}
                                  title={contact.is_favorite ? 'Quitar de Favoritos' : 'Marcar como Favorito'}
                                >
                                  <i
                                    className={`${
                                      contact.is_favorite
                                        ? 'fa-solid fa-star text-amber-500'
                                        : 'fa-regular fa-star text-slate-300 hover:text-amber-500'
                                    } text-xs`}
                                  ></i>
                                </button>
                                <div>
                                  <span className="font-bold text-xs text-slate-900 group-hover:text-indigo-900 transition-colors block">
                                    {contact.custom_name}
                                  </span>
                                  {contact.private_notes && (
                                    <div
                                      className="text-[10px] text-amber-700 italic flex items-center gap-1 mt-0.5 max-w-xs truncate"
                                      title={contact.private_notes}
                                    >
                                      <i className="fa-regular fa-note-sticky text-amber-600 text-[9px] shrink-0"></i>
                                      <span className="truncate">&ldquo;{contact.private_notes}&rdquo;</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>

                            {/* Columna 2: País */}
                            <td className="py-2.5 px-3 text-center">
                              {contact.country_code ? (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono font-bold text-[10px] border border-slate-200 uppercase">
                                  {contact.country_code}
                                </span>
                              ) : (
                                <span className="text-slate-300 text-[10px] font-mono">—</span>
                              )}
                            </td>

                            {/* Columna 3: Rol */}
                            <td className="py-2.5 px-3">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold border inline-flex items-center gap-1 ${roleInfo.style}`}>
                                {roleInfo.label}
                              </span>
                            </td>

                            {/* Columna 4: Contacto / Email */}
                            <td className="py-2.5 px-3">
                              <div className="flex flex-col gap-0.5">
                                {effectiveEmail ? (
                                  <div className="flex items-center gap-1.5">
                                    <a
                                      href={`mailto:${effectiveEmail}`}
                                      className="text-sky-700 hover:text-sky-900 font-semibold flex items-center gap-1 truncate max-w-[220px]"
                                      title={effectiveEmail}
                                    >
                                      <i className="fa-regular fa-envelope text-[10px] text-sky-600 shrink-0"></i>
                                      <span className="truncate">{effectiveEmail}</span>
                                    </a>
                                    {isDesk && (
                                      <span className="px-1 py-0.1 rounded text-[8px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300 shrink-0">
                                        DESK
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-slate-400 italic text-[10px]">Sin correo registrado</span>
                                )}

                                {contact.phone_whatsapp && (
                                  <div className="flex items-center gap-1 text-[10px]">
                                    <a
                                      href={`https://wa.me/${cleanPhone.replace('+', '')}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-emerald-700 hover:text-emerald-900 font-bold flex items-center gap-1"
                                      title="Abrir WhatsApp"
                                    >
                                      <i className="fa-brands fa-whatsapp text-emerald-600 text-[11px]"></i>
                                      <span>{contact.phone_whatsapp}</span>
                                    </a>
                                  </div>
                                )}
                              </div>
                            </td>

                            {/* Columna 5: Flota / Perfil */}
                            <td className="py-2.5 px-3">
                              <div className="space-y-1">
                                {contact.linked_imos && Array.isArray(contact.linked_imos) && contact.linked_imos.length > 0 ? (
                                  <div className="flex items-center gap-1 text-slate-700">
                                    <i className="fa-solid fa-ship text-[10px] text-slate-500"></i>
                                    <span className="font-semibold text-[11px]">
                                      {contact.linked_imos.length} buque{contact.linked_imos.length > 1 ? 's' : ''} en flota
                                    </span>
                                  </div>
                                ) : (
                                  <div className="text-[11px] text-slate-600">
                                    {contact.contact_role === 'SHIPOWNER' || contact.contact_role === 'OWNER'
                                      ? 'Armador / Operador Flota'
                                      : contact.contact_role === 'CHARTERER'
                                      ? 'Cargador / Fletador Comercial'
                                      : contact.contact_role === 'AGENT_ORIGIN' || contact.contact_role === 'PORT_AGENT'
                                      ? 'Agencia Portuaria Origen & PDA'
                                      : contact.contact_role === 'AGENT_DESTINATION'
                                      ? 'Agencia Portuaria Destino & PDA'
                                      : contact.profile_summary || 'Operativa Marítima'}
                                  </div>
                                )}

                                {/* Chips de Etiquetas */}
                                {contact.tags && (Array.isArray(contact.tags) ? contact.tags.length > 0 : String(contact.tags).trim()) && (
                                  <div className="flex items-center gap-1 flex-wrap">
                                    {(Array.isArray(contact.tags) ? contact.tags : String(contact.tags).split(',')).map((tag, idx) => {
                                      const tClean = String(tag).trim();
                                      if (!tClean) return null;
                                      return (
                                        <span
                                          key={idx}
                                          className="px-1.5 py-0.2 rounded bg-slate-100 border border-slate-200 text-slate-600 text-[9px] font-medium"
                                        >
                                          #{tClean}
                                        </span>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            </td>

                            {/* Columna 6: Acciones */}
                            <td className="py-2.5 px-3 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenAddToPipeline({
                                    company_name: contact.custom_name,
                                    effective_email: effectiveEmail,
                                    company_id: contact.company_id,
                                  })}
                                  className="px-2 py-1 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold text-[11px] transition shadow-2xs cursor-pointer flex items-center gap-1"
                                  title="Añadir a Pipeline"
                                >
                                  <i className="fa-solid fa-paper-plane text-[9px]"></i>
                                  <span>+ Pipeline</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenCircular({
                                    company_name: contact.custom_name,
                                    effective_email: effectiveEmail,
                                  })}
                                  className="px-2 py-1 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold text-[11px] transition cursor-pointer flex items-center gap-1"
                                  title="Generar circular para este contacto"
                                >
                                  <i className="fa-solid fa-envelope-open-text text-[9px]"></i>
                                  <span>Circular</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditContactModal(contact)}
                                  className="px-2 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-[11px] transition cursor-pointer flex items-center gap-1"
                                  title="Editar contacto"
                                >
                                  <i className="fa-regular fa-pen-to-square text-[10px]"></i>
                                  <span>Editar</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isPending}
                                  onClick={() => handleDeleteContact(contact)}
                                  className={`px-2 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[11px] transition flex items-center gap-1 ${
                                    isPending ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'
                                  }`}
                                  title="Eliminar contacto"
                                >
                                  <i className="fa-regular fa-trash-can text-[10px]"></i>
                                  <span>Borrar</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Paginación */}
              {totalContactPages > 1 && (
                <div className="p-2.5 px-4 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between text-xs text-slate-600 shrink-0">
                  <div className="font-medium">
                    Mostrando <span className="font-bold text-slate-900">{contactStartIndex + 1}</span> a{' '}
                    <span className="font-bold text-slate-900">
                      {Math.min(contactStartIndex + CONTACTS_PER_PAGE, totalContactsCount)}
                    </span>{' '}
                    de <span className="font-bold text-slate-900">{totalContactsCount}</span> contactos
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={safeContactPage === 1}
                      onClick={() => setContactPage((p) => Math.max(1, p - 1))}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer flex items-center gap-1"
                    >
                      <i className="fa-solid fa-chevron-left text-[9px]"></i>
                      <span>Anterior</span>
                    </button>
                    <span className="px-2.5 py-1 text-xs font-bold text-slate-700 bg-white border border-slate-200 rounded-lg">
                      {safeContactPage} / {totalContactPages}
                    </span>
                    <button
                      type="button"
                      disabled={safeContactPage >= totalContactPages}
                      onClick={() => setContactPage((p) => Math.min(totalContactPages, p + 1))}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer flex items-center gap-1"
                    >
                      <span>Siguiente</span>
                      <i className="fa-solid fa-chevron-right text-[9px]"></i>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {/* -----------------------------------------------------------------------
            COLUMNA 2 (DERECHA, ~58% minmax(0,1fr)): MOTOR DE MATCHING & ACCIONES
            ----------------------------------------------------------------------- */}
        {col1ActiveTab !== 'contacts' && (
          <section
            className="w-full min-w-0 flex flex-col bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden min-h-0"
            aria-label="Motor de Matching y Acciones Rápidas"
          >
          {/* Header Columna 2 */}
          <div className="p-3 border-b border-slate-200 bg-slate-50/70 shrink-0">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <i className="fa-solid fa-radar text-emerald-700"></i>
                <h2 className="font-black text-xs text-slate-900 uppercase tracking-wider">Motor de Matching</h2>
              </div>
              <span className="text-[10px] text-slate-500 font-medium">
                {corridor !== 'ALL' ? `Corredor: ${corridor}` : 'Todos los Corredores'}
                {loadCountry ? ` · POL: ${loadCountry}` : ''}
                {dischargeCountry ? ` · POD: ${dischargeCountry}` : ''}
              </span>
            </div>

            {/* Subtítulo compacto con el criterio aplicado (matchMeta o flota objetivo de carga activa) */}
            {matchingSubtitle && (
              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-600 font-medium">
                <i className="fa-solid fa-crosshairs text-[10px] text-emerald-600 shrink-0"></i>
                <span className="truncate">{matchingSubtitle}</span>
              </div>
            )}

            {/* Banner si hay carga seleccionada */}
            {selectedCargo && (() => {
              const isPortalCargo = selectedCargo.cargo_source === 'charterer_portal' || (!selectedCargo.isPrivateOrder && !selectedCargo.is_private && !selectedCargo.chartererName);
              const isProCargo = isPortalCargo && (selectedCargo.shipper_plan_tier === 'pro' || selectedCargo.is_pro || selectedCargo.plan_tier === 'pro');
              const activeCargoOffers = getOffersForCargo(selectedCargo, fixtures);
              const activeCargoBadgeLabel = formatOfferBadgeLabel(activeCargoOffers);
              return (
                <div className="mt-2 p-2 rounded-lg bg-sky-50 border border-sky-200 flex flex-col gap-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2 h-2 rounded-full bg-sky-500 animate-ping shrink-0"></span>
                      <span className="font-bold text-sky-900 truncate">
                        Carga Activa: {selectedCargo.polName || selectedCargo.loadPort || 'POL'} &rarr; {selectedCargo.podName || selectedCargo.dischargePort || 'POD'} (
                        {Number(selectedCargo.cargoQtyMt || selectedCargo.quantity_mt || 0).toLocaleString()} MT {selectedCargo.cargoProduct || selectedCargo.cargoType || ''})
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                      {activeCargoBadgeLabel && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleJumpToOffers(activeCargoOffers);
                          }}
                          className="px-2.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[10px] transition shadow-2xs flex items-center gap-1.5 cursor-pointer"
                          title="Abrir oferta(s) recibida(s) de esta carga en Pipeline Fixtures"
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-200 animate-ping shrink-0"></span>
                          <span>{activeCargoBadgeLabel}</span>
                        </button>
                      )}
                      {isProCargo && (
                        <button
                          type="button"
                          onClick={() => handleOpenDossierModal(selectedCargo)}
                          className="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-black text-[10px] transition shadow-2xs flex items-center gap-1 cursor-pointer"
                          title="Acceso rápido al expediente técnico: Fotos de muestreo y cálculo de Estiba H18"
                        >
                          <i className="fa-solid fa-folder-open text-[9px]"></i>
                          <span>Fotos / Estiba H18</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSimularViaje()}
                        className="px-2 py-0.5 rounded bg-sky-700 hover:bg-sky-800 text-white font-bold text-[10px] transition cursor-pointer"
                        title="Calcular en Estimador"
                      >
                        Simular Viaje &rarr;
                      </button>
                    </div>
                  </div>

                  {/* Aviso Compacto de Doble Ciego si es del Portal Cargador */}
                  {isPortalCargo && (
                    <div className="px-2 py-1 rounded bg-amber-50 border border-amber-200 text-[10px] text-amber-900 flex items-center gap-1.5 font-semibold">
                      <i className="fa-solid fa-user-secret text-amber-700 text-[11px] shrink-0"></i>
                      <span>DOBLE CIEGO ACTIVO — Identidad del cargador confidencial hasta aceptación y confirmación mutua</span>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Sub-Pestañas: Armadores / Agentes Origen / Agentes Destino */}
          <div className="flex border-b border-slate-200 bg-white shrink-0">
            <button
              type="button"
              onClick={() => setMatchingActiveSubTab('shipowners')}
              className={`flex-1 py-2.5 px-3 text-center text-xs font-bold transition border-b-2 cursor-pointer flex items-center justify-center gap-1.5 ${
                matchingActiveSubTab === 'shipowners'
                  ? 'border-sky-600 text-sky-700 bg-sky-50/40'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Armadores</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  matchingActiveSubTab === 'shipowners'
                    ? 'bg-sky-200 text-sky-900'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {matchingResults.counts?.shipowners ?? matchingResults.shipowners.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMatchingActiveSubTab('loadAgents')}
              className={`flex-1 py-2.5 px-3 text-center text-xs font-bold transition border-b-2 cursor-pointer flex items-center justify-center gap-1.5 ${
                matchingActiveSubTab === 'loadAgents'
                  ? 'border-sky-600 text-sky-700 bg-sky-50/40'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Agentes Origen</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  matchingActiveSubTab === 'loadAgents'
                    ? 'bg-sky-200 text-sky-900'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {matchingResults.counts?.loadAgents ?? matchingResults.loadAgents.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setMatchingActiveSubTab('dischargeAgents')}
              className={`flex-1 py-2.5 px-3 text-center text-xs font-bold transition border-b-2 cursor-pointer flex items-center justify-center gap-1.5 ${
                matchingActiveSubTab === 'dischargeAgents'
                  ? 'border-sky-600 text-sky-700 bg-sky-50/40'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Agentes Destino</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  matchingActiveSubTab === 'dischargeAgents'
                    ? 'bg-sky-200 text-sky-900'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {matchingResults.counts?.dischargeAgents ?? matchingResults.dischargeAgents.length}
              </span>
            </button>
          </div>

          {/* Barra Compacta de Selección Múltiple (BCC) */}
          {selectedMatchingParties.length >= 1 && (
            <div className="px-3 py-1.5 bg-sky-50 border-b border-sky-200 flex items-center justify-between text-xs shrink-0">
              <div className="flex items-center gap-2">
                <span className="font-bold text-sky-900">
                  {selectedMatchingParties.length} seleccionados
                </span>
                <span className="text-slate-400">·</span>
                <button
                  type="button"
                  onClick={isAgentSubTab ? handleOpenMultiPdaRequest : handleOpenMultiCircular}
                  className="px-2.5 py-1 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold text-[10px] transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                >
                  <i className={`fa-solid ${isAgentSubTab ? 'fa-file-invoice-dollar' : 'fa-bullhorn'} text-[9px]`}></i>
                  <span>{isAgentSubTab ? 'Solicitar PDA (BCC)' : 'Generar Circular (BCC)'}</span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMatchingParties([])}
                className="text-[10px] text-slate-500 hover:text-slate-800 font-bold underline cursor-pointer"
              >
                Limpiar
              </button>
            </div>
          )}

          {/* Contenido de la Sub-Pestaña Activa */}
          <div className="flex-1 min-h-0 p-3 overflow-y-auto space-y-2.5">
            {isLoadingMatching ? (
              <div className="p-8 text-center text-slate-500">
                <i className="fa-solid fa-spinner animate-spin text-2xl mb-2 text-sky-600"></i>
                <p className="font-semibold text-xs">Consultando matching en DataBridge...</p>
              </div>
            ) : (
              (() => {
                const currentList = matchingResults[matchingActiveSubTab] || [];
                if (currentList.length === 0) {
                  return (
                    <div className="p-8 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50 text-slate-400">
                      <i className="fa-solid fa-building text-2xl mb-2 text-slate-300"></i>
                      <p className="font-semibold text-xs">No se encontraron contrapartes con los filtros actuales</p>
                      <p className="text-[10px] mt-1 text-slate-500">
                        Prueba ampliando el corredor o limpiando los países de origen/destino.
                      </p>
                    </div>
                  );
                }

                return currentList.map((item, idx) => {
                  const isDesk = (item.email_tier || item.tier || '').toUpperCase() === 'DESK';
                  const isSelectedForBcc = selectedMatchingParties.some(
                    (p) => (p.company_id && p.company_id === item.company_id) || p.company_name === item.company_name
                  );
                  // Estrella sincronizada en Agentes Origen/Destino y Armadores con respaldo en favoriteCompanyIds
                  const isFavorite = Boolean(
                    item.is_favorite || (item.company_id != null && favoriteCompanyIds.has(Number(item.company_id)))
                  );

                  return (
                    <div
                      key={item.company_id || item.id || idx}
                      className="p-3 rounded-xl border border-slate-200 bg-white hover:border-slate-300 shadow-2xs transition-all flex flex-col justify-between gap-2.5"
                    >
                      {/* Fila Superior: Checkbox BCC, Nombre, País, Insignia y Botón Estrella */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
                          {/* Checkbox discreto para multi-selección (BCC) */}
                          <input
                            type="checkbox"
                            checked={isSelectedForBcc}
                            onChange={() => handleTogglePartySelection(item)}
                            disabled={!item.effective_email}
                            title={item.effective_email ? 'Seleccionar para circular múltiple (BCC)' : 'Sin correo registrado'}
                            className="w-3.5 h-3.5 rounded text-sky-600 border-slate-300 cursor-pointer disabled:opacity-30 shrink-0"
                          />

                          <h3 className="font-black text-xs text-slate-900 leading-snug">
                            {item.company_name}
                          </h3>

                          {/* Insignia de afinidad {owner.match_score}% Match */}
                          {matchingActiveSubTab === 'shipowners' && item.match_score != null && (
                            <span
                              className={`px-1.5 py-0.2 rounded text-[10px] font-black tracking-tight border ${
                                Number(item.match_score) >= 75
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                  : Number(item.match_score) >= 50
                                  ? 'bg-sky-50 text-sky-800 border-sky-300'
                                  : 'bg-slate-100 text-slate-600 border-slate-300'
                              }`}
                            >
                              {item.match_score}% Match
                            </span>
                          )}

                          {/* Insignia Barco Open en Zona (Prioriza shipowner.open_vessels del backend con fallback a openPositions) */}
                          {matchingActiveSubTab === 'shipowners' && (() => {
                            let backendOpen = null;
                            if (Array.isArray(item.open_vessels) && item.open_vessels.length > 0) {
                              backendOpen = item.open_vessels[0];
                            } else if (item.open_vessels && !Array.isArray(item.open_vessels) && typeof item.open_vessels === 'object') {
                              backendOpen = item.open_vessels;
                            }

                            const matchedFallback = (!backendOpen && (item.open_position || openPositions.find((op) => {
                              const opOwner = (op.shipowner_name || op.shipownerName || '').toLowerCase().trim();
                              const cName = (item.company_name || item.name || '').toLowerCase().trim();
                              return opOwner && cName && (opOwner.includes(cName) || cName.includes(opOwner));
                            }))) || null;

                            const activeOpen = backendOpen || matchedFallback;
                            const hasOpen = Boolean(activeOpen || item.has_open_position || item.open_position_text);
                            if (!hasOpen) return null;

                            const vName = activeOpen?.vessel_name || activeOpen?.vesselName || activeOpen?.name || '';
                            const oPort = activeOpen?.open_port || activeOpen?.openPort || activeOpen?.port || item.open_port || '';
                            const rawODate = activeOpen?.open_date_from || activeOpen?.openDateFrom || activeOpen?.open_date || activeOpen?.openDate || activeOpen?.open_dates || item.open_date || '';

                            const formatCompactDate = (dStr) => {
                              if (!dStr) return '';
                              const str = String(dStr).trim();
                              if (/^[A-Za-z]{3,}$/i.test(str) || /^\d{1,2}\s+[A-Za-z]{3,}/i.test(str)) return str;
                              try {
                                const d = new Date(str.includes('T') ? str : `${str.slice(0, 10)}T12:00:00Z`);
                                if (!isNaN(d.getTime())) {
                                  const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
                                  return `${d.getUTCDate()} ${months[d.getUTCMonth()]}`;
                                }
                              } catch (_) {}
                              return str.slice(0, 10);
                            };

                            const oDate = formatCompactDate(rawODate);
                            const labelText = item.open_position_text || (
                              oPort || oDate
                                ? `Open ${oPort || 'en zona'}${oDate ? ` · ${oDate}` : ''}`
                                : 'Barco Open en zona'
                            );

                            return (
                              <span
                                className="px-1.5 py-0.2 rounded text-[10px] font-black uppercase tracking-tight bg-teal-50 text-teal-800 border border-teal-300 flex items-center gap-1 shadow-2xs whitespace-nowrap"
                                title={vName ? `Buque: ${vName}` : (item.open_position_text || 'Buque Open en la zona')}
                              >
                                <i className="fa-solid fa-anchor text-[9px] text-teal-600"></i>
                                <span>{labelText}</span>
                              </span>
                            );
                          })()}

                          {/* Insignia Proximidad AIS (Discreta, tema claro, buque y distancia o Rumbo a POL con tooltip last_seen_at) */}
                          {matchingActiveSubTab === 'shipowners' && (() => {
                            const aisVessel = item.ais_nearest_vessel;
                            if (!aisVessel || typeof aisVessel !== 'object') return null;

                            const vName = aisVessel.vessel_name || aisVessel.vesselName || aisVessel.name || '';
                            const distNm = aisVessel.distance_nm ?? aisVessel.distanceNm ?? aisVessel.distance;
                            const activeOrder = selectedCargo || brokerOrders[0] || null;
                            const polClean = String(activeOrder?.polName || activeOrder?.load_port || '').trim().toUpperCase();

                            const isHeadingToPol = Boolean(
                              aisVessel.destination_matches_pol ||
                              aisVessel.heading_to_pol ||
                              aisVessel.is_heading_to_pol ||
                              (aisVessel.destination && polClean && String(aisVessel.destination).toUpperCase().includes(polClean))
                            );

                            let distLabel = '';
                            if (distNm != null && !isNaN(Number(distNm))) {
                              distLabel = `${Math.round(Number(distNm))} NM`;
                            } else if (isHeadingToPol) {
                              distLabel = 'Rumbo a POL';
                            } else if (aisVessel.status || aisVessel.navigational_status) {
                              distLabel = String(aisVessel.status || aisVessel.navigational_status);
                            } else {
                              distLabel = 'En zona';
                            }

                            const aisLabel = `AIS: ${vName ? `${vName} · ` : ''}${distLabel}`;
                            const lastSeenRaw = aisVessel.last_seen_at || aisVessel.lastSeenAt || aisVessel.updated_at || '';
                            const relTime = formatAisRelativeTime(lastSeenRaw);
                            let aisTooltip = `Posición AIS: ${vName || 'Buque cercano'}`;
                            if (distLabel) aisTooltip += ` · ${distLabel}`;
                            if (relTime) aisTooltip += ` · Visto ${relTime}`;
                            if (lastSeenRaw && !isNaN(new Date(lastSeenRaw).getTime())) {
                              aisTooltip += ` (${new Date(lastSeenRaw).toISOString().replace('T', ' ').slice(0, 16)} UTC)`;
                            }

                            return (
                              <span
                                className="px-1.5 py-0.2 rounded text-[10px] font-bold tracking-tight bg-sky-50 text-sky-800 border border-sky-300 flex items-center gap-1 shadow-2xs whitespace-nowrap"
                                title={aisTooltip}
                              >
                                <i className="fa-solid fa-satellite-dish text-[9px] text-sky-600"></i>
                                <span>{aisLabel}</span>
                              </span>
                            );
                          })()}

                          {item.country_code && (
                            <span className="px-1.5 py-0.2 rounded bg-slate-100 border border-slate-200 text-slate-700 font-mono font-bold text-[10px]">
                              {item.country_code}
                            </span>
                          )}

                          {isDesk ? (
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                              <span>DESK</span>
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 border border-slate-300">
                              FALLBACK
                            </span>
                          )}
                        </div>

                        {/* Botón Estrella Interactivo (Toggle Favorite sincronizado) */}
                        <button
                          type="button"
                          disabled={pendingIds.has(String(item.company_id || item.id || item.company_name))}
                          aria-busy={pendingIds.has(String(item.company_id || item.id || item.company_name)) ? 'true' : undefined}
                          onClick={() => handleToggleFavoriteMatching({ ...item, is_favorite: isFavorite })}
                          className={`p-1 rounded hover:bg-slate-100 transition shrink-0 ${
                            pendingIds.has(String(item.company_id || item.id || item.company_name))
                              ? 'opacity-50 cursor-not-allowed'
                              : 'cursor-pointer'
                          }`}
                          title={isFavorite ? 'Quitar de Favoritos' : 'Marcar como Favorito (añade a Mi Cartera)'}
                        >
                          <i
                            className={`${
                              isFavorite
                                ? 'fa-solid fa-star text-amber-500'
                                : 'fa-regular fa-star text-slate-300 hover:text-amber-500'
                            } text-xs transition-colors`}
                          ></i>
                        </button>
                      </div>

                      {/* Contacto: Email & Web */}
                      <div className="flex items-center justify-between text-[11px] text-slate-500 flex-wrap gap-2">
                        {item.effective_email ? (
                          <a
                            href={`mailto:${item.effective_email}`}
                            className="text-sky-700 hover:text-sky-900 font-semibold flex items-center gap-1 truncate max-w-[210px]"
                            title={item.effective_email}
                          >
                            <i className="fa-regular fa-envelope text-[10px]"></i>
                            <span className="truncate">{item.effective_email}</span>
                          </a>
                        ) : (
                          <span className="text-slate-400 italic">Sin correo directo</span>
                        )}

                        {item.website_url && (
                          <a
                            href={item.website_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-slate-500 hover:text-slate-800 flex items-center gap-1 text-[10px]"
                          >
                            <i className="fa-solid fa-globe"></i>
                            <span>Web</span>
                          </a>
                        )}
                      </div>

                      {/* Notas Privadas si existen en resultado */}
                      {item.private_notes && (
                        <div
                          className="flex items-center gap-1 text-[10px] text-amber-800 bg-amber-50/80 border border-amber-200/80 rounded px-2 py-0.5 truncate"
                          title={item.private_notes}
                        >
                          <i className="fa-regular fa-note-sticky text-amber-600 shrink-0"></i>
                          <span className="truncate italic">&ldquo;{item.private_notes}&rdquo;</span>
                        </div>
                      )}

                      {/* Flota Compatible, Match Reasons y Buques Ejemplo (Armadores) */}
                      {matchingActiveSubTab === 'shipowners' && (() => {
                        const ownerKey = item.company_name || item.id || `owner_${idx}`;
                        const rawSampleVessels = Array.isArray(item.sample_vessels) ? item.sample_vessels : [];
                        const aisV = item.ais_nearest_vessel;

                        const activeQ = Number(selectedCargo?.cargoQtyMt ?? selectedCargo?.quantity_mt ?? selectedCargo?.quantity ?? 0);
                        const minDwt = matchingResults.matchMeta?.targetDwtMin ?? (activeQ > 0 ? Math.round(activeQ * 1.05) : null);
                        const maxDwt = matchingResults.matchMeta?.targetDwtIdealMax ?? (activeQ > 0 ? Math.round(activeQ * 1.80) : null);
                        const idealDwt = activeQ > 0 ? Math.round(activeQ * 1.15) : null;

                        // Flota sugerida con corte estricto [minDwt, maxDwt] y ordenación DWT óptimo + AIS
                        const selectableVessels = item.selectable_vessels || filterAndRankSuggestedFleet(
                          [...(aisV ? [aisV] : []), ...rawSampleVessels],
                          {
                            cargoQtyMt: activeQ,
                            minDwt,
                            maxDwt,
                            idealDwt,
                          }
                        );

                        // Sincronizar buque activo: el primer buque compatible / AIS o el seleccionado explícitamente
                        const activeSelectedVessel = (
                          selectedVesselByOwner[ownerKey] &&
                          selectableVessels.some((v) => isSameVessel(v, selectedVesselByOwner[ownerKey]))
                        ) ? selectedVesselByOwner[ownerKey] : (selectableVessels[0] || (aisV ? {
                          ...aisV,
                          name: aisV.vessel_name || aisV.vesselName || aisV.name,
                          vessel_name: aisV.vessel_name || aisV.vesselName || aisV.name,
                          imo: aisV.imo || aisV.imo_number || '',
                          dwt: aisV.dwt || 0,
                          has_ais: true,
                          lat: aisV.lat ?? aisV.latitude ?? aisV.ais_lat ?? aisV.last_lat ?? aisV.position?.lat,
                          lng: aisV.lon ?? aisV.lng ?? aisV.longitude ?? aisV.ais_lon ?? aisV.ais_lng ?? aisV.last_lon ?? aisV.position?.lon,
                          lon: aisV.lon ?? aisV.lng ?? aisV.longitude ?? aisV.ais_lon ?? aisV.ais_lng ?? aisV.last_lon ?? aisV.position?.lon,
                          latitude: aisV.lat ?? aisV.latitude ?? aisV.ais_lat ?? aisV.last_lat ?? aisV.position?.lat,
                          longitude: aisV.lon ?? aisV.lng ?? aisV.longitude ?? aisV.ais_lon ?? aisV.ais_lng ?? aisV.last_lon ?? aisV.position?.lon,
                        } : null));

                        if (selectableVessels.length === 0 && Number(item.matching_vessels_count) <= 0) {
                          return null;
                        }

                        return (
                          <div className="flex flex-col gap-1.5 p-2 rounded-lg bg-slate-50/90 border border-slate-200/80 text-[11px]">
                            <div className="flex items-center gap-1.5 text-slate-800 font-bold flex-wrap">
                              <i className="fa-solid fa-ship text-sky-700 text-[10px] shrink-0"></i>
                              <span>
                                {item.matching_vessels_count ? `${item.matching_vessels_count} ${Number(item.matching_vessels_count) === 1 ? 'buque compatible' : 'buques compatibles'}` : 'Flota disponible'}
                                {(item.matching_dwt_min || item.matching_dwt_max) && (
                                  <span className="font-semibold text-slate-600">
                                    {' · '}
                                    {item.matching_dwt_min && item.matching_dwt_max
                                      ? `${Number(item.matching_dwt_min).toLocaleString('de-DE')}–${Number(item.matching_dwt_max).toLocaleString('de-DE')} DWT`
                                      : `${Number(item.matching_dwt_min || item.matching_dwt_max).toLocaleString('de-DE')} DWT`}
                                  </span>
                                )}
                              </span>

                              {Array.isArray(item.match_reasons) && item.match_reasons.length > 0 && (
                                <div className="flex items-center gap-1 flex-wrap ml-1">
                                  {item.match_reasons.map((reason, rIdx) => (
                                    <span
                                      key={rIdx}
                                      className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-white text-slate-600 border border-slate-200"
                                    >
                                      {reason}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Chips Compactos y Clicables de Sample Vessels / Flota Sugerida */}
                            {selectableVessels.length > 0 && (
                              <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-slate-200/60">
                                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Flota sugerida:</span>
                                {selectableVessels.map((vessel, vIdx) => {
                                  const vName = vessel.name || vessel.vessel_name || vessel.vesselName || 'M/V BUQUE';
                                  const vDwt = vessel.dwt || vessel.vessel_dwt || vessel.vesselDwt;
                                  const vImo = vessel.imo || vessel.vessel_imo || vessel.imo_number || '';
                                  const isSelected = Boolean(activeSelectedVessel && isSameVessel(vessel, activeSelectedVessel));
                                  const hasAisSignal = Boolean(vessel.has_ais || (aisV && isSameVessel(vessel, aisV)));
                                  const chipLabel = `${vName}${vDwt ? ` · ${Number(vDwt).toLocaleString('de-DE')} DWT` : ''}`;

                                  return (
                                    <button
                                      key={vessel.imo || vessel.id || vIdx}
                                      type="button"
                                      onClick={() => {
                                        setSelectedVesselByOwner((prev) => ({
                                          ...prev,
                                          [ownerKey]: vessel
                                        }));
                                      }}
                                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10px] font-semibold transition cursor-pointer shadow-2xs ${
                                        isSelected
                                          ? 'bg-indigo-50 border-indigo-400 text-indigo-900 font-bold shadow-xs ring-1 ring-indigo-300'
                                          : 'bg-white hover:bg-slate-50 text-slate-700 hover:text-slate-900 border-slate-200 hover:border-slate-300'
                                      }`}
                                      title={`Seleccionar ${vName}${vImo ? ` (IMO ${vImo})` : ''} para operaciones`}
                                    >
                                      {isSelected ? (
                                        <i className="fa-solid fa-check text-[9px] text-indigo-600"></i>
                                      ) : (
                                        <i className="fa-solid fa-anchor text-[9px] text-slate-400"></i>
                                      )}
                                      <span>{chipLabel}</span>
                                      {hasAisSignal && (
                                        <span className="px-1 py-0.2 rounded text-[8px] font-black bg-sky-100 text-sky-800 border border-sky-300 uppercase tracking-wider ml-0.5">
                                          AIS
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Botones de Acción en 1 Clic */}
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-1.5 flex-wrap">

                        {matchingActiveSubTab === 'shipowners' && (() => {
                          const ownerKey = item.company_name || item.id || `owner_${idx}`;
                          const rawSampleVessels = Array.isArray(item.sample_vessels) ? item.sample_vessels : [];
                          const aisV = item.ais_nearest_vessel;
                          const activeQ = Number(selectedCargo?.cargoQtyMt ?? selectedCargo?.quantity_mt ?? selectedCargo?.quantity ?? 0);
                          const minDwt = matchingResults.matchMeta?.targetDwtMin ?? (activeQ > 0 ? Math.round(activeQ * 1.05) : null);
                          const maxDwt = matchingResults.matchMeta?.targetDwtIdealMax ?? (activeQ > 0 ? Math.round(activeQ * 1.80) : null);
                          const idealDwt = activeQ > 0 ? Math.round(activeQ * 1.15) : null;
                          const selectableVessels = item.selectable_vessels || filterAndRankSuggestedFleet(
                            [...(aisV ? [aisV] : []), ...rawSampleVessels],
                            { cargoQtyMt: activeQ, minDwt, maxDwt, idealDwt }
                          );

                          const selectedV = (
                            selectedVesselByOwner[ownerKey] &&
                            selectableVessels.some((v) => isSameVessel(v, selectedVesselByOwner[ownerKey]))
                          ) ? selectedVesselByOwner[ownerKey] : (selectableVessels[0] || (aisV ? {
                            ...aisV,
                            name: aisV.vessel_name || aisV.vesselName || aisV.name,
                            vessel_name: aisV.vessel_name || aisV.vesselName || aisV.name,
                            imo: aisV.imo || aisV.imo_number || '',
                            dwt: aisV.dwt || 0,
                            has_ais: true,
                          } : (rawSampleVessels[0] || null)));

                          const matchesAis = Boolean(item.ais_nearest_vessel && selectedV && isSameVessel(selectedV, item.ais_nearest_vessel));
                          const aisSource = matchesAis ? item.ais_nearest_vessel : null;

                          const lat = selectedV ? (selectedV.lat ?? selectedV.latitude ?? selectedV.ais_lat ?? selectedV.last_lat ?? selectedV.position?.lat
                            ?? aisSource?.lat ?? aisSource?.latitude ?? aisSource?.ais_lat ?? aisSource?.last_lat ?? aisSource?.position?.lat) : undefined;
                          const lng = selectedV ? (selectedV.lon ?? selectedV.lng ?? selectedV.longitude ?? selectedV.ais_lon ?? selectedV.ais_lng ?? selectedV.last_lon ?? selectedV.position?.lon
                            ?? aisSource?.lon ?? aisSource?.lng ?? aisSource?.longitude ?? aisSource?.ais_lon ?? aisSource?.ais_lng ?? aisSource?.last_lon ?? aisSource?.position?.lon) : undefined;
                          const openPort = selectedV ? (selectedV.open_port || selectedV.openPort || '') : '';

                          const hasCoords = lat != null && lng != null && !isNaN(Number(lat)) && !isNaN(Number(lng)) && (Number(lat) !== 0 || Number(lng) !== 0);
                          const isLocatable = hasCoords || Boolean(openPort) || Boolean(selectedV?.has_ais) || matchesAis;

                          return (
                            <button
                              type="button"
                              onClick={() => {
                                if (!selectedV) {
                                  showNotice('No hay ningún buque seleccionado para este armador', 'warning');
                                  return;
                                }
                                const vName = selectedV.name || selectedV.vessel_name || selectedV.vesselName || 'Buque';
                                const vImo = selectedV.imo || selectedV.vessel_imo || selectedV.vesselImo || selectedV.imo_number;

                                if (!isLocatable) {
                                  showNotice(`Posición AIS pendiente para "${vName}"`, 'warning');
                                  return;
                                }

                                const activeOrder = selectedCargo || brokerOrders[0] || {};
                                handleLocateVesselOnMap({
                                  vesselName: vName,
                                  imo: vImo,
                                  lat,
                                  lng,
                                  openPort,
                                  hasAis: Boolean(selectedV?.has_ais || matchesAis),
                                  polName: activeOrder.polName || activeOrder.load_port || activeOrder.loadPort,
                                  podName: activeOrder.podName || activeOrder.discharge_port || activeOrder.dischargePort,
                                });
                              }}
                              className={`px-2 py-1 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 font-bold text-[10px] transition cursor-pointer flex items-center gap-1 shadow-2xs ${
                                isLocatable ? 'opacity-100' : 'opacity-50'
                              }`}
                              title={isLocatable ? 'Localizar buque en el Mapa y trazar derrota hasta POL' : 'Este buque no tiene señal AIS registrada'}
                            >
                              <i className="fa-solid fa-location-crosshairs text-sky-600 text-[10px]"></i>
                              <span>Localizar</span>
                            </button>
                          );
                        })()}

                        {!isAgentSubTab && (
                          <button
                            type="button"
                            onClick={() => {
                              const activeOrder = selectedCargo || brokerOrders[0] || {};
                              const ownerKey = item.company_name || item.id || `owner_${idx}`;
                              const rawSampleVessels = Array.isArray(item.sample_vessels) ? item.sample_vessels : [];
                              const aisV = item.ais_nearest_vessel;
                              const activeQ = Number(selectedCargo?.cargoQtyMt ?? selectedCargo?.quantity_mt ?? selectedCargo?.quantity ?? 0);
                              const minDwt = matchingResults.matchMeta?.targetDwtMin ?? (activeQ > 0 ? Math.round(activeQ * 1.05) : null);
                              const maxDwt = matchingResults.matchMeta?.targetDwtIdealMax ?? (activeQ > 0 ? Math.round(activeQ * 1.80) : null);
                              const idealDwt = activeQ > 0 ? Math.round(activeQ * 1.15) : null;
                              const selectableVessels = item.selectable_vessels || filterAndRankSuggestedFleet(
                                [...(aisV ? [aisV] : []), ...rawSampleVessels],
                                { cargoQtyMt: activeQ, minDwt, maxDwt, idealDwt }
                              );

                              const selectedV = (
                                selectedVesselByOwner[ownerKey] &&
                                selectableVessels.some((v) => isSameVessel(v, selectedVesselByOwner[ownerKey]))
                              ) ? selectedVesselByOwner[ownerKey] : (selectableVessels[0] || (aisV ? {
                                ...aisV,
                                name: aisV.vessel_name || aisV.vesselName || aisV.name,
                                vessel_name: aisV.vessel_name || aisV.vesselName || aisV.name,
                                imo: aisV.imo || aisV.imo_number || '',
                                dwt: aisV.dwt || 0,
                                has_ais: true,
                              } : (rawSampleVessels[0] || null)));

                              const vName = selectedV ? (selectedV.name || selectedV.vessel_name || selectedV.vesselName || 'TBN') : 'TBN';
                              const vImo = selectedV ? (selectedV.imo || selectedV.vessel_imo || selectedV.vesselImo || selectedV.imo_number || '') : '';
                              const vDwt = selectedV ? (selectedV.dwt || selectedV.vessel_dwt || selectedV.vesselDwt || 0) : 0;

                              const matchesAis = Boolean(selectedV && item.ais_nearest_vessel && isSameVessel(selectedV, item.ais_nearest_vessel));
                              const aisSource = matchesAis ? item.ais_nearest_vessel : null;

                              const ownDist = selectedV?.distance_nm ?? selectedV?.distanceNm ?? selectedV?.ballast_distance_nm;
                              const aisDist = aisSource?.distance_nm ?? aisSource?.distanceNm ?? aisSource?.distance;
                              const effectiveDist = (ownDist != null && !isNaN(Number(ownDist)) && Number(ownDist) > 0)
                                ? Number(ownDist)
                                : ((aisDist != null && !isNaN(Number(aisDist)) && Number(aisDist) > 0) ? Number(aisDist) : 0);

                              const ownSpeed = selectedV?.speed_knots ?? selectedV?.ballast_speed;
                              const aisSpeed = Number(aisSource?.speed_knots);
                              const effectiveSpeed = (ownSpeed != null && Number(ownSpeed) > 0)
                                ? Number(ownSpeed)
                                : ((aisSpeed > 5) ? aisSpeed : 11.5);

                              const effectiveLat = selectedV?.lat ?? selectedV?.latitude ?? aisSource?.lat ?? aisSource?.latitude;
                              const effectiveLng = selectedV?.lon ?? selectedV?.lng ?? selectedV?.longitude ?? aisSource?.lon ?? aisSource?.lng ?? aisSource?.longitude;

                              handleSimularViaje({
                                ...activeOrder,
                                counterparty: item.company_name,
                                vessel_name: vName,
                                imo: vImo,
                                dwt: vDwt,
                                ballast_distance_nm: effectiveDist > 0 ? effectiveDist : 0,
                                ...(effectiveDist > 0 ? {
                                  ballast_speed_knots: effectiveSpeed,
                                  ballast_vessel_label: vName,
                                  ballast_port_name: selectedV?.open_port || selectedV?.openPort || '',
                                  ballast_lat: effectiveLat != null ? Number(effectiveLat) : undefined,
                                  ballast_lng: effectiveLng != null ? Number(effectiveLng) : undefined,
                                } : {
                                  ballast_port_name: '',
                                  ballast_vessel_label: vName,
                                })
                              });
                            }}
                            className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-[10px] transition cursor-pointer flex items-center gap-1"
                            title="Precargar puertos y tonelaje en el Estimador con el buque seleccionado"
                          >
                            <i className="fa-solid fa-calculator text-slate-500"></i>
                            <span>Simular Viaje</span>
                          </button>
                        )}

                        {isAgentSubTab ? (
                          <button
                            type="button"
                            onClick={() => handleOpenPdaRequestModal(item)}
                            className="px-3 py-1.5 rounded-lg border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-900 font-bold text-xs transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
                            title="Solicitar proforma de costes portuarios (PDA) a este agente consignatario"
                          >
                            <i className="fa-solid fa-file-invoice-dollar text-teal-700 text-xs"></i>
                            <span>Solicitar PDA</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              const ownerKey = item.company_name || item.id || `owner_${idx}`;
                              const rawSampleVessels = Array.isArray(item.sample_vessels) ? item.sample_vessels : [];
                              const aisV = item.ais_nearest_vessel;
                              const activeQ = Number(selectedCargo?.cargoQtyMt ?? selectedCargo?.quantity_mt ?? selectedCargo?.quantity ?? 0);
                              const minDwt = matchingResults.matchMeta?.targetDwtMin ?? (activeQ > 0 ? Math.round(activeQ * 1.05) : null);
                              const maxDwt = matchingResults.matchMeta?.targetDwtIdealMax ?? (activeQ > 0 ? Math.round(activeQ * 1.80) : null);
                              const idealDwt = activeQ > 0 ? Math.round(activeQ * 1.15) : null;
                              const selectableVessels = item.selectable_vessels || filterAndRankSuggestedFleet(
                                [...(aisV ? [aisV] : []), ...rawSampleVessels],
                                { cargoQtyMt: activeQ, minDwt, maxDwt, idealDwt }
                              );
                              const selectedV = (
                                selectedVesselByOwner[ownerKey] &&
                                selectableVessels.some((v) => isSameVessel(v, selectedVesselByOwner[ownerKey]))
                              ) ? selectedVesselByOwner[ownerKey] : (selectableVessels[0] || (aisV ? {
                                ...aisV,
                                name: aisV.vessel_name || aisV.vesselName || aisV.name,
                                vessel_name: aisV.vessel_name || aisV.vesselName || aisV.name,
                                imo: aisV.imo || aisV.imo_number || '',
                                dwt: aisV.dwt || 0,
                                has_ais: true,
                              } : (rawSampleVessels[0] || null)));

                              handleOpenCircular({
                                ...item,
                                vessel_name: selectedV?.name || selectedV?.vessel_name,
                                vessel_imo: selectedV?.imo || selectedV?.vessel_imo,
                                dwt: selectedV?.dwt,
                              });
                            }}
                            className="px-2 py-1 rounded-lg border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 font-bold text-[10px] transition cursor-pointer flex items-center gap-1"
                            title="Generar circular marítima para copiar o enviar"
                          >
                            <i className="fa-solid fa-bullhorn text-teal-600"></i>
                            <span>Generar Circular</span>
                          </button>
                        )}

                        {!isAgentSubTab && (
                          <button
                            type="button"
                            onClick={() => {
                              const ownerKey = item.company_name || item.id || `owner_${idx}`;
                              const rawSampleVessels = Array.isArray(item.sample_vessels) ? item.sample_vessels : [];
                              const aisV = item.ais_nearest_vessel;
                              const activeQ = Number(selectedCargo?.cargoQtyMt ?? selectedCargo?.quantity_mt ?? selectedCargo?.quantity ?? 0);
                              const minDwt = matchingResults.matchMeta?.targetDwtMin ?? (activeQ > 0 ? Math.round(activeQ * 1.05) : null);
                              const maxDwt = matchingResults.matchMeta?.targetDwtIdealMax ?? (activeQ > 0 ? Math.round(activeQ * 1.80) : null);
                              const idealDwt = activeQ > 0 ? Math.round(activeQ * 1.15) : null;
                              const selectableVessels = item.selectable_vessels || filterAndRankSuggestedFleet(
                                [...(aisV ? [aisV] : []), ...rawSampleVessels],
                                { cargoQtyMt: activeQ, minDwt, maxDwt, idealDwt }
                              );
                              const selectedV = (
                                selectedVesselByOwner[ownerKey] &&
                                selectableVessels.some((v) => isSameVessel(v, selectedVesselByOwner[ownerKey]))
                              ) ? selectedVesselByOwner[ownerKey] : (selectableVessels[0] || (aisV ? {
                                ...aisV,
                                name: aisV.vessel_name || aisV.vesselName || aisV.name,
                                vessel_name: aisV.vessel_name || aisV.vesselName || aisV.name,
                                imo: aisV.imo || aisV.imo_number || '',
                                dwt: aisV.dwt || 0,
                                has_ais: true,
                              } : (rawSampleVessels[0] || null)));

                              handleOpenAddToPipeline({
                                ...item,
                                vessel_name: selectedV?.name || selectedV?.vessel_name,
                                vessel_imo: selectedV?.imo || selectedV?.vessel_imo,
                                dwt: selectedV?.dwt,
                              });
                            }}
                            className="px-2 py-1 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold text-[10px] transition shadow-2xs cursor-pointer flex items-center gap-1"
                            title="Añadir a Pipeline de Fixtures"
                          >
                            <i className="fa-solid fa-plus"></i>
                            <span>A Pipeline</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                });
              })()
            )}
          </div>
        </section>
        )}

        </main>
      )}

      {/* =========================================================================
          PESTAÑA 2: PIPELINE FIXTURES (TABLA LIMPIA 1 FILA = 1 FIXTURE + DRAWER)
          ========================================================================= */}
      {workspaceTab === 'pipeline' && (
        <main className="flex-1 min-h-[680px] lg:min-h-[720px] flex flex-col gap-3 p-3 overflow-hidden w-full">
          {/* SECCIÓN IZQUIERDA / CENTRAL: TABLA LIMPIA DEL PIPELINE (100% DE ANCHO CUANDO DRAWER CERRADO) */}
          {!drawerFixture && (
            <section
              className="w-full flex-1 min-w-0 flex flex-col bg-white border border-slate-200 rounded-xl shadow-2xs overflow-hidden min-h-0"
              aria-label="Pipeline de Fixtures y Negociaciones"
            >
              {/* Header de Pipeline */}
              <div className="p-3 border-b border-slate-200 bg-slate-50/80 shrink-0 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-md bg-indigo-100 text-indigo-700 flex items-center justify-center text-xs">
                    <i className="fa-solid fa-timeline"></i>
                  </div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-black text-xs text-slate-900 uppercase tracking-wider">Pipeline Fixtures</h2>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-100 text-indigo-800">
                      {filteredFixtures.length} operaciones
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleBatchArchiveClosedOrExpired}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                    title="Archivar en bloque fixtures fijados (FIXED), fallidos (FAILED) o expirados"
                  >
                    <i className="fa-solid fa-box-archive text-slate-500 text-[10px]"></i>
                    <span>Archivar cerrados / expirados</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenAddToPipeline({})}
                    className="px-2.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold text-xs transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                    title="Añadir nuevo fixture manualmente"
                  >
                    <i className="fa-solid fa-plus text-[10px]"></i>
                    <span>Nuevo Fixture</span>
                  </button>
                </div>
              </div>

              {/* Filtros Rápidos de Estado */}
              <div className="p-2 border-b border-slate-200 bg-white shrink-0 overflow-x-auto flex items-center gap-1">
                {FIXTURE_STATUSES.map((st) => {
                  const isSelected = fixtureStatusFilter === st.id;
                  const countForStatus = st.id === 'ALL'
                    ? fixtures.filter((fx) => !isFixtureArchived(fx)).length
                    : st.id === 'ARCHIVED'
                    ? fixtures.filter((fx) => isFixtureArchived(fx)).length
                    : fixtures.filter((fx) => !isFixtureArchived(fx) && fx.status === st.id).length;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setFixtureStatusFilter(st.id)}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold whitespace-nowrap transition cursor-pointer border flex items-center gap-1.5 ${
                        isSelected
                          ? 'bg-indigo-700 text-white border-indigo-700 shadow-2xs'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <span>{st.label}</span>
                      <span
                        className={`px-1 py-0.2 rounded-full text-[9px] font-mono ${
                          isSelected ? 'bg-indigo-900 text-indigo-100' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {countForStatus}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Aviso en barra superior de Pipeline sobre PDAs pendientes */}
              {(() => {
                const activeAlertFixtures = fixtures.filter((fx) => {
                  if (isFixtureArchived(fx)) return false;
                  const polSt = getFixturePdaStatus(fx.id, 'ORIGIN', brokerUserId);
                  const podSt = getFixturePdaStatus(fx.id, 'DESTINATION', brokerUserId);
                  return polSt === 'REQUESTED' || podSt === 'REQUESTED' || polSt === 'RECEIVED' || podSt === 'RECEIVED';
                });
                if (activeAlertFixtures.length === 0) return null;
                const requestedCount = activeAlertFixtures.filter((fx) => {
                  const polSt = getFixturePdaStatus(fx.id, 'ORIGIN', brokerUserId);
                  const podSt = getFixturePdaStatus(fx.id, 'DESTINATION', brokerUserId);
                  return polSt === 'REQUESTED' || podSt === 'REQUESTED';
                }).length;
                const receivedCount = activeAlertFixtures.filter((fx) => {
                  const polSt = getFixturePdaStatus(fx.id, 'ORIGIN', brokerUserId);
                  const podSt = getFixturePdaStatus(fx.id, 'DESTINATION', brokerUserId);
                  return polSt === 'RECEIVED' || podSt === 'RECEIVED';
                }).length;

                return (
                  <div className="mx-3 my-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center justify-between gap-2 shadow-2xs animate-in fade-in">
                    <div className="flex items-center gap-2">
                      <i className="fa-solid fa-bell text-amber-600 animate-bounce"></i>
                      <span>
                        Avisos de PDA en Pipeline: {activeAlertFixtures.length} expediente(s) con cotizaciones{' '}
                        {requestedCount > 0 ? `${requestedCount} solicitada(s) pendiente(s) de recibir` : ''}
                        {requestedCount > 0 && receivedCount > 0 ? ' y ' : ''}
                        {receivedCount > 0 ? `${receivedCount} recibida(s) pendiente(s) de aplicar a la Calculadora` : ''}.
                      </span>
                    </div>
                    <span className="text-[10px] uppercase tracking-wider font-mono font-black text-amber-800 bg-amber-100 px-2 py-0.5 rounded border border-amber-300">
                      PDA Alert
                    </span>
                  </div>
                );
              })()}

              {/* Tabla Limpia: 1 fila = 1 fixture */}
              <div className="flex-1 min-h-0 overflow-auto">
                {isLoadingFixtures ? (
                  <div className="p-12 text-center text-slate-500">
                    <i className="fa-solid fa-spinner animate-spin text-2xl mb-2 text-indigo-600"></i>
                    <p className="font-semibold text-xs">Cargando negociaciones del Pipeline...</p>
                  </div>
                ) : filteredFixtures.length === 0 ? (
                  <div className="p-12 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50 text-slate-400 m-4">
                    <i className="fa-solid fa-folder-open text-2xl mb-2 text-slate-300"></i>
                    <p className="font-semibold text-xs">
                      {fixtureStatusFilter === 'ARCHIVED' ? 'No hay fixtures archivados' : 'No hay fixtures en esta fase'}
                    </p>
                    <p className="text-[10px] mt-1 text-slate-500">
                      {fixtureStatusFilter === 'ARCHIVED'
                        ? 'Los expedientes cerrados o expirados que archives aparecerán aquí para consulta o restauración.'
                        : 'Haz clic en “+ A Pipeline” desde una contraparte o pulsa “Nuevo Fixture” arriba.'}
                    </p>
                  </div>
                ) : (
                  <table className="w-full table-auto text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[10px] font-black uppercase tracking-wider text-slate-500 sticky top-0 z-10 shadow-2xs">
                        <th className="py-2.5 px-3">Ruta / Carga</th>
                        <th className="py-2.5 px-3">Laycan / Ventana</th>
                        <th className="py-2.5 px-3">Contraparte (Doble Ciego)</th>
                        <th className="py-2.5 px-3">Armador</th>
                        <th className="py-2.5 px-3">Buque / DWT</th>
                        <th className="py-2.5 px-3">Fase & Circuito</th>
                        <th className="py-2.5 px-3 text-right">Flete Total & Comisión</th>
                        <th className="py-2.5 px-3 text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredFixtures.map((f) => {
                        const isClosedOrFailed = f.status === 'FIXED' || f.status === 'FAILED';
                        const expiring = !isClosedOrFailed && isExpiringSoon(f.offer_expires_at);
                        const expired = !isClosedOrFailed && isExpired(f.offer_expires_at);
                        const expiryLabel = !isClosedOrFailed ? getExpiryLabel(f.offer_expires_at) : null;

                        const isAcceptedByCharterer =
                          f.blind_status === 'accepted_by_charterer' ||
                          f.blind_status === 'charterer_accepted' ||
                          f.client_response_status === 'ACCEPTED_ON_SUBS' ||
                          f.status === 'ON_SUBS';
                        const isClientCounter = f.client_response_status === 'COUNTER_OFFER' || f.status === 'COUNTER';
                        const isClientDeclined = f.client_response_status === 'DECLINED';
                        const isSentBlind =
                          f.blind_status === 'sent_blind' ||
                          f.blind_status === 'sent_to_charterer' ||
                          Boolean(f.client_offer_sent_at);
                        const isUnlocked = Boolean(f.nda_unlocked_at) ||
                          ['broker_identified_unlocked', 'in_subs', 'fixed'].includes(f.blind_status) ||
                          f.blind_status === 'broker_identified_unlocked' ||
                          (f.status === 'ON_SUBS' && !f.is_blind_offer && f.counterparty_email);
                        const isBlindProtected = Boolean(f.is_blind_offer && !isUnlocked);

                        const linkedCargoInq = openCargoes?.find(
                          (c) => String(c.broker_fixture_id || c.brokerFixtureId) === String(f.id) ||
                                 String(c.id) === String(f.charterer_cargo_id || f.cargo_inquiry_id)
                        );
                        const ownerQuoteObj = f.ownerQuote || f.owner_quote || (
                          (linkedCargoInq?.status === 'QUOTED_TO_BROKER' || linkedCargoInq?.vettingSnapshot?.ownerDecision?.decision === 'QUOTED_TO_BROKER' || linkedCargoInq?.counterOfferRate != null) ? {
                            rate: linkedCargoInq.quotedFreightRate ?? linkedCargoInq.counterOfferRate ?? linkedCargoInq.vettingSnapshot?.ownerDecision?.quoteFreightUsd,
                            vesselName: linkedCargoInq.vessel?.vesselName || linkedCargoInq.vettingSnapshot?.ownerDecision?.vesselName || f.linked_vessel_name || f.vessel_name || 'TBN',
                            vesselImo: linkedCargoInq.vessel?.imoNumber || linkedCargoInq.vettingSnapshot?.ownerDecision?.selectedImo || f.linked_vessel_imo || f.vessel_imo || null,
                            notes: linkedCargoInq.counterOfferNotes || linkedCargoInq.vettingSnapshot?.ownerDecision?.notes || '',
                            quotedAt: linkedCargoInq.counterOfferAt || linkedCargoInq.vettingSnapshot?.ownerDecision?.decidedAt || null,
                            status: 'QUOTED_TO_BROKER',
                          } : null
                        );

                        const hasOwnerQuoted = f.blind_status === 'owner_quoted' || Boolean(
                          ownerQuoteObj ||
                          f.owner_confirmation_status === 'OWNER_QUOTED' ||
                          f.status === 'QUOTED_TO_BROKER' ||
                          f.owner_quoted_rate_usd ||
                          f.owner_quoted_freight ||
                          f.owner_quoted_at
                        );

                        const isShipperPro = f.shipper_plan_tier === 'pro';
                        const shipperBadgeText = isShipperPro ? 'PRO · KYC OK' : 'DIRECTO · KYC OK';
                        const shipperBadgeStyle = isShipperPro
                          ? 'bg-amber-100 text-amber-900 border-amber-300'
                          : 'bg-emerald-100 text-emerald-800 border-emerald-300';

                        const linkedOwnerDisplay = f.linked_owner_name || f.owner_name || f.shipowner_name || 'Armador Vinculado';
                        const linkedVesselDisplay = f.is_tbn ? 'TBN' : (f.linked_vessel_name || f.vessel_name || 'TBN');
                        const linkedImoDisplay = (f.linked_vessel_imo || f.vessel_imo);
                        const isOwnerConfirmed = isFixtureOwnerConfirmed(f);

                        const currentWorkflow = pipelineWorkflowsMap[f.id];
                        const resolvedVessel = resolveFixtureVesselName(f, currentWorkflow);
                        const isTbn = resolvedVessel === 'TBN';
                        const vesselDisplay = isTbn ? `M/V ${linkedVesselDisplay}` : `M/V ${resolvedVessel}`;
                        const vesselImo = linkedImoDisplay || currentWorkflow?.owner_proposal_json?.vesselImo;
                        const vesselDwt = f.linked_vessel_dwt || f.vessel_dwt || currentWorkflow?.owner_proposal_json?.vesselDwt;

                        const qty = Number(f.quantity_mt || f.cargo_qty_mt || 0);
                        const rate = Number(f.freight_rate_usd || f.owner_quoted_rate || f.owner_quoted_rate_usd || f.owner_quoted_freight || 0);
                        const pct = Number(f.commission_pct) > 0 ? Number(f.commission_pct) : 1.25;
                        // const computedGrossCommission = Number(f.gross_commission_usd || f.commission_usd || f.estimated_comm_usd || 0) || (qty > 0 && rate > 0 ? +(qty * rate * (pct / 100)).toFixed(2) : 0);
                        const computedGrossCommission = (qty > 0 && rate > 0)
                          ? +(qty * rate * (pct / 100)).toFixed(2)
                          : Number(f.gross_commission_usd || f.commission_usd || f.estimated_comm_usd || 0);
                        const commUsd = computedGrossCommission;
                        const totalFreightUsd = qty > 0 && rate > 0 ? +(qty * rate).toFixed(2) : 0;

                        const statusBadge = getFixtureStatusBadge(f.status);
                        const isSelectedInDrawer = drawerFixtureId === f.id;
                        const isArchived = isFixtureArchived(f);

                        return (
                          <tr
                            key={f.id}
                            data-fixture-id={f.id}
                            onClick={() => {
                              setDrawerFixtureId(f.id);
                              setDrawerNotes(f.notes || '');
                            }}
                            className={`transition cursor-pointer hover:bg-slate-50/80 ${
                              highlightedFixtureId === f.id
                                ? 'bg-emerald-50/90 ring-2 ring-emerald-500 border-emerald-400 font-bold shadow-md'
                                : isSelectedInDrawer
                                ? 'bg-indigo-50/70 ring-1 ring-inset ring-indigo-300 font-medium'
                                : isAcceptedByCharterer
                                ? 'bg-emerald-50/30'
                                : isSentBlind
                                ? 'bg-amber-50/20'
                                : ''
                            }`}
                          >
                            {/* Columna 1: Ruta / Carga */}
                            <td className="py-2.5 px-3 align-top min-w-[160px]">
                              <div className="font-black text-xs text-slate-900 flex items-center gap-1.5 flex-wrap">
                                <span>{f.load_port || 'POL'}</span>
                                <i className="fa-solid fa-arrow-right text-[9px] text-slate-400"></i>
                                <span>{f.discharge_port || 'POD'}</span>
                              </div>
                              <div className="text-[11px] text-slate-600 mt-0.5">
                                {f.cargo_type ? `${f.cargo_type} · ` : ''}
                                <span className="font-bold text-slate-800">{Number(qty).toLocaleString()} MT</span>
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                Flete: ${rate} {f.rate_basis || 'USD/MT'}
                              </div>
                              {/* Badges de Seguimiento PDA POL / POD */}
                              <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                                {(() => {
                                  const polStatus = getFixturePdaStatus(f.id, 'ORIGIN', brokerUserId);
                                  const podStatus = getFixturePdaStatus(f.id, 'DESTINATION', brokerUserId);
                                  const getBadgeConfig = (status, label) => {
                                    if (status === 'REQUESTED') {
                                      return { style: 'bg-amber-100 text-amber-800 border-amber-300', text: 'Solicitada', icon: 'fa-paper-plane' };
                                    }
                                    if (status === 'RECEIVED') {
                                      return { style: 'bg-sky-100 text-sky-800 border-sky-300', text: 'Recibida', icon: 'fa-file-invoice-dollar' };
                                    }
                                    if (status === 'APPLIED') {
                                      return { style: 'bg-emerald-100 text-emerald-800 border-emerald-300', text: 'Aplicada', icon: 'fa-circle-check' };
                                    }
                                    return { style: 'bg-slate-100 text-slate-500 border-slate-200', text: 'Pendiente', icon: 'fa-clock' };
                                  };
                                  const polCfg = getBadgeConfig(polStatus, 'POL');
                                  const podCfg = getBadgeConfig(podStatus, 'POD');
                                  return (
                                    <>
                                      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold border ${polCfg.style}`} title={`PDA POL: ${polCfg.text}`}>
                                        <i className={`fa-solid ${polCfg.icon} text-[7px]`}></i>
                                        <span>POL: {polCfg.text}</span>
                                      </span>
                                      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold border ${podCfg.style}`} title={`PDA POD: ${podCfg.text}`}>
                                        <i className={`fa-solid ${podCfg.icon} text-[7px]`}></i>
                                        <span>POD: {podCfg.text}</span>
                                      </span>
                                    </>
                                  );
                                })()}
                              </div>
                            </td>

                            {/* Columna 2: Laycan / Ventana */}
                            <td className="py-2.5 px-3 align-top whitespace-nowrap">
                              <div className="text-xs font-semibold text-slate-800 flex items-center gap-1">
                                <i className="fa-regular fa-calendar text-[10px] text-indigo-500"></i>
                                <span>
                                  {f.laycan_start && f.laycan_end
                                    ? `${String(f.laycan_start).slice(0, 10)} – ${String(f.laycan_end).slice(0, 10)}`
                                    : (f.laycan_window || f.laycan || 'Prompt')}
                                </span>
                              </div>
                              {f.rate_basis && (
                                <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                  Términos: {f.rate_basis}
                                </div>
                              )}
                            </td>

                            {/* Columna 3: Contraparte (estado doble ciego) */}
                            <td className="py-2.5 px-3 align-top min-w-[200px]">
                              {f.cargo_source === 'GUEST_INVITE' && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-violet-100 text-violet-800 border border-violet-300 mb-1 shadow-2xs">
                                  <i className="fa-solid fa-wand-magic-sparkles text-violet-600 text-[8px]"></i>
                                  <span>Invitado · Magic Link</span>
                                </span>
                              )}
                              {hasOwnerQuoted && ['awaiting_owner_quote', 'owner_quoted'].includes(f.blind_status) && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 mb-1">
                                  <i className="fa-solid fa-circle-check text-emerald-600 text-[8px]"></i>
                                  <span>🟢 Armador Cotizó · ${f.owner_quoted_rate_usd ?? f.owner_quoted_freight ?? f.freight_rate_usd}/MT</span>
                                </span>
                              )}
                              {f.blind_status === 'awaiting_owner_quote' && !hasOwnerQuoted && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-300 mb-1">
                                  <i className="fa-solid fa-clock text-amber-600 text-[8px]"></i>
                                  <span>⏳ Esperando Cotización Armador</span>
                                </span>
                              )}
                              {f.status === 'FIXED' || currentWorkflow?.workflow_stage === 'CP_FINAL_ISSUED' ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 mb-1">
                                  <i className="fa-solid fa-file-contract text-emerald-600 text-[8px]"></i>
                                  <span>OPERACIÓN FIJADA · CHARTER PARTY EMITIDA</span>
                                </span>
                              ) : isAcceptedByCharterer ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 mb-1">
                                  <i className="fa-solid fa-circle-check text-emerald-600 text-[8px] animate-pulse"></i>
                                  <span>OFERTA ACEPTADA POR CARGADOR · Acción Requerida</span>
                                </span>
                              ) : isClientCounter ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-300 mb-1">
                                  <i className="fa-solid fa-scale-balanced text-amber-600 text-[8px]"></i>
                                  <span>CONTRAOFERTA CLIENTE: ${Number(f.client_counter_rate_usd || 0).toFixed(2)}/MT</span>
                                </span>
                              ) : isClientDeclined ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-300 mb-1">
                                  <i className="fa-solid fa-ban text-red-500 text-[8px]"></i>
                                  <span>OFERTA DECLINADA POR CLIENTE</span>
                                </span>
                              ) : isSentBlind ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-300 mb-1">
                                  <i className="fa-solid fa-paper-plane text-amber-600 text-[8px]"></i>
                                  <span>OFERTA ENVIADA (Pendiente de Cargador)</span>
                                </span>
                              ) : isUnlocked ? (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-indigo-100 text-indigo-800 border border-indigo-300 mb-1">
                                  <i className="fa-solid fa-lock-open text-indigo-600 text-[8px]"></i>
                                  <span>DOBLE CIEGO DESBLOQUEADO · EN SUBS</span>
                                </span>
                              ) : null}

                              {isBlindProtected ? (
                                <div className="flex items-center gap-1 text-[11px] font-bold text-slate-700">
                                  <i className="fa-solid fa-lock text-slate-400 text-[9px]"></i>
                                  <span className="italic text-slate-600">
                                    {f.counterparty_name && !f.counterparty_name.includes('Confidencial')
                                      ? f.counterparty_name
                                      : '[Identidad Protegida por Doble Ciego]'}
                                  </span>
                                </div>
                              ) : (
                                <div className="space-y-0.5">
                                  <div className="font-bold text-slate-900 text-xs flex items-center gap-1">
                                    <i className="fa-solid fa-lock-open text-emerald-600 text-[9px]"></i>
                                    <span>
                                      {(f.charterer_company_name && !f.charterer_company_name.includes('Confidencial') && f.charterer_company_name) ||
                                        (f.counterparty_name && !f.counterparty_name.includes('Confidencial') && f.counterparty_name) ||
                                        f.charterer_real_name ||
                                        'Cargador Directo Verificado'}
                                    </span>
                                  </div>
                                  {(f.charterer_email || f.counterparty_email || f.contact_email) && (
                                    <div className="text-[10px] text-indigo-600 font-mono">
                                      {f.charterer_email || f.counterparty_email || f.contact_email}
                                    </div>
                                  )}
                                </div>
                              )}

                              <div className="flex items-center gap-1 mt-1">
                                <span className={`px-1.5 py-0.2 rounded text-[8px] font-black uppercase tracking-wider border ${shipperBadgeStyle}`}>
                                  {shipperBadgeText}
                                </span>
                                {f.is_blind_offer && (
                                  <span className="px-1 py-0.2 rounded text-[8px] font-black uppercase tracking-wider bg-teal-100 text-teal-800 border border-teal-300">
                                    BLIND
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Columna 4: Armador */}
                            <td className="py-2.5 px-3 align-top min-w-[150px]">
                              <div className="text-xs font-bold text-slate-900">
                                {linkedOwnerDisplay}
                              </div>
                              <div className="mt-1">
                                {isOwnerConfirmed ? (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[8px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300">
                                    <i className="fa-solid fa-circle-check text-[7px] text-emerald-600"></i>
                                    <span>Armador Confirmado</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[8px] font-bold uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200">
                                    <i className="fa-solid fa-clock text-[7px] text-amber-600"></i>
                                    <span>Pendiente Confirmación Armador</span>
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Columna 5: Buque / DWT */}
                            <td className="py-2.5 px-3 align-top min-w-[160px]">
                              <div className="text-xs">
                                <span className="font-mono text-indigo-800 font-bold bg-indigo-50 px-1 py-0.2 rounded border border-indigo-200 inline-block">
                                  {isTbn ? `M/V ${linkedVesselDisplay}` : vesselDisplay}
                                </span>
                              </div>
                              {(vesselImo || vesselDwt) && !isTbn && (
                                <div className="text-[10px] text-slate-500 font-mono mt-0.5">
                                  {vesselImo ? `IMO ${vesselImo}` : ''}
                                  {vesselImo && vesselDwt ? ' · ' : ''}
                                  {vesselDwt ? `${Number(vesselDwt).toLocaleString()} DWT` : ''}
                                </div>
                              )}
                            </td>

                            {/* Columna 6: Fase & Circuito */}
                            <td className="py-2.5 px-3 align-top whitespace-nowrap">
                              <div className="flex flex-col gap-1 items-start">
                                <span className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${statusBadge.style}`}>
                                  {statusBadge.label}
                                </span>
                                {currentWorkflow?.workflow_stage && (
                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[8px] font-bold uppercase tracking-wider bg-purple-50 text-purple-800 border border-purple-200">
                                    <i className="fa-solid fa-arrows-spin text-[7px] text-purple-600"></i>
                                    <span>{formatWorkflowStageLabel(currentWorkflow.workflow_stage)}</span>
                                  </span>
                                )}
                                {!isClosedOrFailed && expiryLabel && (
                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.2 rounded text-[8px] font-bold uppercase tracking-wider ${
                                      expired
                                        ? 'bg-rose-100 text-rose-800'
                                        : expiring
                                        ? 'bg-amber-100 text-amber-900 animate-pulse'
                                        : 'bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    <i className="fa-regular fa-clock text-[7px]"></i>
                                    <span>{expiryLabel}</span>
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Columna 7: Flete Total & Comisión */}
                            <td className="py-2.5 px-3 align-top text-right whitespace-nowrap">
                              <div className="font-mono font-black text-xs text-slate-900">
                                {formatCurrency(totalFreightUsd)}
                              </div>
                              <div className="font-mono font-bold text-xs text-emerald-700 mt-0.5">
                                {formatCurrency(commUsd)}
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono">
                                {pct}% Comisión
                              </div>
                            </td>

                            {/* Columna 8: Acciones */}
                            <td className="py-2.5 px-3 align-top text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5 justify-end">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setDrawerFixtureId(f.id);
                                    setDrawerNotes(f.notes || '');
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold text-xs transition cursor-pointer shadow-2xs ${
                                    isSelectedInDrawer
                                      ? 'bg-indigo-700 text-white shadow-xs'
                                      : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200'
                                  }`}
                                  title="Abrir panel de gestión de este fixture"
                                >
                                  <span>Gestionar &rarr;</span>
                                </button>
                                {isArchived ? (
                                  <button
                                    type="button"
                                    onClick={(e) => handleRestoreFixture(f.id, e)}
                                    className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-indigo-700 font-bold text-xs transition cursor-pointer shadow-2xs flex items-center gap-1"
                                    title="Restaurar expediente a Pipeline activo"
                                  >
                                    <i className="fa-solid fa-rotate-left text-[10px]"></i>
                                    <span className="hidden sm:inline text-[10px]">Restaurar</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => handleArchiveFixture(f.id, e)}
                                    className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-500 hover:text-amber-700 text-xs transition cursor-pointer shadow-2xs"
                                    title="Archivar expediente"
                                  >
                                    <i className="fa-solid fa-box-archive text-[11px]"></i>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </section>
          )}

          {/* SECCIÓN DERECHA: DRAWER DE GESTIÓN DE FIXTURE (EXPANDIDO AL 100% DE ANCHO) */}
          {drawerFixture && (() => {
            const f = drawerFixture;
            const currentWorkflow = pipelineWorkflowsMap[f.id];
            const isClosedOrFailed = f.status === 'FIXED' || f.status === 'FAILED';
            const expiring = !isClosedOrFailed && isExpiringSoon(f.offer_expires_at);
            const expired = !isClosedOrFailed && isExpired(f.offer_expires_at);
            const countdownLabel = !isClosedOrFailed ? getCountdownLabel(f.offer_expires_at) : null;

            const isAcceptedByCharterer =
              f.blind_status === 'accepted_by_charterer' ||
              f.blind_status === 'charterer_accepted' ||
              f.client_response_status === 'ACCEPTED_ON_SUBS' ||
              f.status === 'ON_SUBS';
            const isClientCounter = f.client_response_status === 'COUNTER_OFFER' || f.status === 'COUNTER';
            const isClientDeclined = f.client_response_status === 'DECLINED';
            const isSentBlind =
              f.blind_status === 'sent_blind' ||
              f.blind_status === 'sent_to_charterer' ||
              Boolean(f.client_offer_sent_at);
            const isUnlocked = Boolean(f.nda_unlocked_at) ||
              ['broker_identified_unlocked', 'in_subs', 'fixed'].includes(f.blind_status) ||
              f.blind_status === 'broker_identified_unlocked' ||
              (f.status === 'ON_SUBS' && !f.is_blind_offer && f.counterparty_email);
            const isBlindProtected = Boolean(f.is_blind_offer && !isUnlocked);
            const linkedCargoInq = openCargoes?.find(
              (c) => String(c.broker_fixture_id || c.brokerFixtureId) === String(f.id) ||
                     String(c.id) === String(f.charterer_cargo_id || f.cargo_inquiry_id)
            ) || combinedCargoes?.find(
              (c) => String(c.broker_fixture_id || c.brokerFixtureId) === String(f.id) ||
                     String(c.id) === String(f.charterer_cargo_id || f.cargo_inquiry_id)
            );
            const resolvedClientEmail = f.client_email || linkedCargoInq?.email || linkedCargoInq?.contact_email || linkedCargoInq?.charterer_email || '';

            const ownerQuoteObj = f.ownerQuote || f.owner_quote || (
              (linkedCargoInq?.status === 'QUOTED_TO_BROKER' || linkedCargoInq?.vettingSnapshot?.ownerDecision?.decision === 'QUOTED_TO_BROKER' || linkedCargoInq?.counterOfferRate != null) ? {
                rate: linkedCargoInq.quotedFreightRate ?? linkedCargoInq.counterOfferRate ?? linkedCargoInq.vettingSnapshot?.ownerDecision?.quoteFreightUsd,
                vesselName: linkedCargoInq.vessel?.vesselName || linkedCargoInq.vettingSnapshot?.ownerDecision?.vesselName || f.linked_vessel_name || f.vessel_name || 'TBN',
                vesselImo: linkedCargoInq.vessel?.imoNumber || linkedCargoInq.vettingSnapshot?.ownerDecision?.selectedImo || f.linked_vessel_imo || f.vessel_imo || null,
                notes: linkedCargoInq.counterOfferNotes || linkedCargoInq.vettingSnapshot?.ownerDecision?.notes || '',
                quotedAt: linkedCargoInq.counterOfferAt || linkedCargoInq.vettingSnapshot?.ownerDecision?.decidedAt || null,
                status: 'QUOTED_TO_BROKER',
              } : null
            );

            const hasOwnerQuoted = f.blind_status === 'owner_quoted' || Boolean(
              ownerQuoteObj ||
              f.owner_confirmation_status === 'OWNER_QUOTED' ||
              f.status === 'QUOTED_TO_BROKER' ||
              f.owner_quoted_rate_usd ||
              f.owner_quoted_freight ||
              f.owner_quoted_at
            );
            const ownerQuotedRate = ownerQuoteObj?.rate ?? f.owner_quoted_rate_usd ?? f.owner_quoted_freight ?? f.freight_rate_usd;
            const ownerQuotedVessel = ownerQuoteObj?.vesselName || f.linked_vessel_name || f.owner_quoted_vessel || f.vessel_name || 'TBN';
            const ownerQuotedImo = ownerQuoteObj?.vesselImo || f.linked_vessel_imo || f.vessel_imo || null;
            const ownerQuotedNotes = ownerQuoteObj?.notes || f.owner_quote_notes || f.owner_quoted_notes || '';
            const ownerQuotedAt = ownerQuoteObj?.quotedAt || f.owner_quoted_at || null;

            const linkedOwnerDisplay = f.linked_owner_name || f.owner_name || f.shipowner_name || 'Armador Vinculado';
            const resolvedDrawerVessel = resolveFixtureVesselName(f, currentWorkflow);
            const isDrawerTbn = resolvedDrawerVessel === 'TBN';
            const linkedVesselDisplay = isDrawerTbn ? (f.is_tbn ? 'TBN' : (f.linked_vessel_name || f.vessel_name || 'TBN')) : resolvedDrawerVessel;
            const linkedImoDisplay = (f.linked_vessel_imo || f.vessel_imo || currentWorkflow?.owner_proposal_json?.vesselImo);
            const isOwnerConfirmed = isFixtureOwnerConfirmed(f);

            const qty = Number(f.quantity_mt || f.cargo_qty_mt || 0);
            const rate = Number(f.freight_rate_usd || f.owner_quoted_rate || f.owner_quoted_rate_usd || f.owner_quoted_freight || ownerQuotedRate || 0);
            const pct = Number(f.commission_pct) > 0 ? Number(f.commission_pct) : 1.25;
            const computedGrossCommission = (qty > 0 && rate > 0)
              ? +(qty * rate * (pct / 100)).toFixed(2)
              : Number(f.gross_commission_usd || f.commission_usd || f.estimated_comm_usd || 0);
            const commUsd = computedGrossCommission;

            const statusBadge = getFixtureStatusBadge(f.status);

            return (
              <aside
                className="relative w-full max-w-none flex-1 min-w-0 flex flex-col bg-white border border-slate-200 rounded-xl shadow-lg shrink-0 z-20 min-h-full overflow-x-hidden"
                data-drawer-spec="w-full max-w-4xl lg:max-w-5xl"
                aria-label="Panel de Gestión de Fixture"
              >
                {/* Cabecera del Drawer */}
                <div className="p-3 px-4 md:px-6 border-b border-slate-200 bg-slate-50/90 shrink-0 flex items-center justify-between">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-6 h-6 rounded-md bg-indigo-700 text-white flex items-center justify-center text-xs shrink-0 font-bold">
                      <i className="fa-solid fa-sliders"></i>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h3 className="font-black text-xs text-slate-900 truncate">
                          Gestionar Fixture
                        </h3>
                        <span className="font-mono text-[10px] text-slate-500 font-bold">
                          #{f.id}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 truncate font-semibold">
                        {f.load_port} ➔ {f.discharge_port}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {isFixtureArchived(f) ? (
                      <button
                        type="button"
                        onClick={(e) => handleRestoreFixture(f.id, e)}
                        className="px-2.5 py-1 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-bold text-xs transition cursor-pointer flex items-center gap-1 shadow-2xs whitespace-nowrap"
                        title="Restaurar este fixture al Pipeline activo"
                      >
                        <i className="fa-solid fa-rotate-left text-[10px]"></i>
                        <span>Restaurar</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => handleArchiveFixture(f.id, e)}
                        className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition cursor-pointer flex items-center gap-1 shadow-2xs whitespace-nowrap"
                        title="Archivar este expediente"
                      >
                        <i className="fa-solid fa-box-archive text-[10px] text-slate-500"></i>
                        <span>Archivar</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDrawerFixtureId(null)}
                      className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition cursor-pointer flex items-center gap-1 shadow-2xs whitespace-nowrap"
                      title="Volver a tabla Pipeline"
                    >
                      <span>← Volver a tabla Pipeline</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrawerFixtureId(null)}
                      className="w-6 h-6 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition flex items-center justify-center cursor-pointer text-xs"
                      title="Cerrar panel de gestión"
                    >
                      <i className="fa-solid fa-xmark"></i>
                    </button>
                  </div>
                </div>

                {/* Cuerpo del Drawer (Scrollable en 2 columnas en desktop) */}
                <div className="flex-1 min-h-0 overflow-y-auto p-4 md:p-6">
                  {/* Checklist de Estado del Expediente Comercial (Doble Ciego & C/P) */}
                  <NegotiationStatusChecklist
                    role="BROKER"
                    fixture={f}
                    inquiry={linkedCargoInq}
                    workflow={currentWorkflow}
                    mandateProof={f.mandateProof || linkedCargoInq?.mandateProof}
                    onDownloadMandate={() => handleDownloadBrokerMandate({ id: f.charterer_cargo_id || linkedCargoInq?.id })}
                    compact={true}
                    className="mb-4"
                  />

                  <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
                    {/* Columna Izquierda (xl:col-span-5 space-y-4): Banners, Resumen Comercial, Armador & Buque, Cambio de Fase, Acciones Operativas, Notas Privadas */}
                    <div className="xl:col-span-5 space-y-4">
                  {/* Banners de Doble Ciego y Respuestas del Cliente */}
                  {isAcceptedByCharterer && !isUnlocked && (
                    <div className="p-2.5 rounded-lg bg-emerald-500 text-white shadow-2xs space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 font-black text-xs uppercase tracking-wider">
                          <i className="fa-solid fa-circle-check animate-pulse"></i>
                          <span>OFERTA ACEPTADA POR CARGADOR · Acción Requerida</span>
                        </div>
                        <span className="text-[9px] font-bold bg-emerald-700 px-1.5 py-0.2 rounded">Cliente Aceptó (On Subs)</span>
                      </div>
                      <p className="text-[10px] leading-tight text-emerald-100">
                        El cargador ha aceptado la oferta ciega. Debes confirmar el NDA e identificarte para desbloquear los datos de contacto mutuos.
                      </p>
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => handleOpenUnlockNdaModal(f)}
                          className="flex-1 py-1.5 px-2 rounded-lg bg-white text-emerald-900 hover:bg-emerald-50 font-black text-xs transition shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <i className="fa-solid fa-lock-open text-xs"></i>
                          <span>Identificarme y Desbloquear</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenReviewVesselModal(f)}
                          className="py-1.5 px-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition flex items-center gap-1 cursor-pointer"
                          title="Revisar o cambiar buque"
                        >
                          <i className="fa-solid fa-ship text-[10px]"></i>
                          <span>Revisar Oferta / Buque</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Banner: Contraoferta del Cliente */}
                  {isClientCounter && !isAcceptedByCharterer && (
                    <div className="p-3 rounded-xl bg-gradient-to-br from-amber-50 to-orange-50 border-2 border-amber-400 text-amber-950 shadow-xs space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 font-black text-xs uppercase tracking-wider text-amber-900">
                          <i className="fa-solid fa-scale-balanced text-amber-600"></i>
                          <span>Contraoferta del Cliente Recibida</span>
                        </div>
                        <span className="text-[10px] font-black font-mono bg-amber-200 text-amber-900 px-2 py-0.5 rounded">
                          ${Number(f.client_counter_rate_usd || 0).toFixed(2)}/MT
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-700">
                        El cliente solicita una tarifa objetivo de <strong>${Number(f.client_counter_rate_usd || 0).toFixed(2)}/MT</strong>
                        {f.client_counter_notes ? ` con la nota: "${f.client_counter_notes}"` : '.'}
                      </p>
                    </div>
                  )}

                  {/* Banner: Oferta Declinada por el Cliente */}
                  {isClientDeclined && (
                    <div className="p-3 rounded-xl bg-slate-100 border border-slate-300 text-slate-800 space-y-1">
                      <div className="flex items-center gap-1.5 font-black text-xs uppercase tracking-wider text-slate-700">
                        <i className="fa-solid fa-ban text-red-500"></i>
                        <span>Oferta Ciega Declinada por el Cliente</span>
                      </div>
                      <p className="text-[10px] text-slate-600">
                        El cliente ha declinado esta propuesta comercial.
                      </p>
                    </div>
                  )}

                  {/* TARJETA OPERATIVA: ENVIAR OFERTA CIEGA AL CLIENTE (EMAIL AUTOMÁTICO VIA RESEND) */}
                  <div className={`p-3.5 rounded-xl border shadow-xs space-y-3 ${
                    f.client_offer_sent_at
                      ? 'bg-slate-50/90 border-slate-200'
                      : 'bg-gradient-to-br from-indigo-50/90 to-blue-50/70 border-indigo-300 ring-2 ring-indigo-400/30'
                  }`}>
                    <div className="flex items-center justify-between flex-wrap gap-1.5">
                      <div className="flex items-center gap-2">
                        <div className={`w-6 h-6 rounded-md flex items-center justify-center text-xs font-bold text-white shadow-2xs ${
                          f.client_offer_sent_at ? 'bg-indigo-600' : 'bg-indigo-700'
                        }`}>
                          <i className="fa-solid fa-paper-plane"></i>
                        </div>
                        <div>
                          <h4 className="font-black text-xs text-slate-900 uppercase tracking-wide">
                            {f.client_offer_sent_at ? 'Oferta Ciega Enviada al Cliente' : 'Enviar Oferta Ciega al Cliente (Email Automático)'}
                          </h4>
                          <p className="text-[10px] text-slate-500 font-medium">
                            {f.client_offer_sent_at
                              ? `Enviada: ${new Date(f.client_offer_sent_at).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}`
                              : 'Paso 2/6 completado · Cotización del Armador recibida · Pendiente de envío al cliente'}
                          </p>
                        </div>
                      </div>

                      {(() => {
                        let badgeText = 'Paso 2/6 · Pendiente Envío';
                        let badgeStyle = 'bg-amber-100 text-amber-900 border-amber-300';
                        if (f.client_response_status === 'ACCEPTED_ON_SUBS') {
                          badgeText = 'Paso 4/6 · Aceptada (On Subs)';
                          badgeStyle = 'bg-emerald-100 text-emerald-900 border-emerald-300';
                        } else if (f.client_response_status === 'COUNTER_OFFER') {
                          badgeText = 'Paso 3/6 · Contraoferta';
                          badgeStyle = 'bg-amber-100 text-amber-900 border-amber-300';
                        } else if (f.client_response_status === 'DECLINED') {
                          badgeText = 'Paso 3/6 · Declinada';
                          badgeStyle = 'bg-rose-100 text-rose-900 border-rose-300';
                        } else if (f.client_offer_sent_at) {
                          badgeText = 'Paso 3/6 · Enviada';
                          badgeStyle = 'bg-indigo-100 text-indigo-900 border-indigo-200';
                        }
                        return (
                          <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider border ${badgeStyle}`}>
                            {badgeText}
                          </span>
                        );
                      })()}
                    </div>

                    {/* Resumen de envío previo cuando ya está enviada */}
                    {f.client_offer_sent_at && !isClientOfferFormOpen && (
                      <div className="p-2.5 bg-white rounded-lg border border-slate-200 text-xs space-y-2">
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div>
                            <span className="text-slate-400 text-[10px] font-semibold uppercase block">Tarifa Ofrecida:</span>
                            <span className="font-black text-emerald-700 font-mono text-sm">
                              ${Number(f.client_offer_rate_usd || f.freight_rate_usd || 0).toFixed(2)} <span className="text-[10px] text-slate-600">/ MT</span>
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-400 text-[10px] font-semibold uppercase block">Destinatario:</span>
                            <span className="font-bold text-slate-800 truncate block" title={f.client_email}>
                              {f.client_email || resolvedClientEmail || 'Cliente'}
                            </span>
                            <span className="text-[9px] font-bold text-indigo-700">
                              {f.client_is_registered ? 'Usuario Registrado' : 'Invitado (Magic Link)'}
                            </span>
                          </div>
                        </div>

                        {f.client_offer_notes && (
                          <div className="text-[10px] text-slate-600 italic border-t border-slate-100 pt-1">
                            "{f.client_offer_notes}"
                          </div>
                        )}

                        <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => setIsClientOfferFormOpen(true)}
                            className="text-[11px] font-bold text-indigo-700 hover:text-indigo-900 cursor-pointer flex items-center gap-1"
                          >
                            <i className="fa-solid fa-pen-to-square text-[10px]"></i>
                            <span>Reenviar / Ajustar Tarifa</span>
                          </button>

                          {clientOfferResult?.cta_url && (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(clientOfferResult.cta_url);
                                setCopiedDealUrl(true);
                                setTimeout(() => setCopiedDealUrl(false), 2500);
                              }}
                              className="text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer flex items-center gap-1"
                              title="Copiar enlace del Deal Room"
                            >
                              <i className={`fa-solid ${copiedDealUrl ? 'fa-check text-emerald-600' : 'fa-copy'}`}></i>
                              <span>{copiedDealUrl ? 'Copiado!' : 'Copiar Enlace'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Formulario para enviar / ajustar oferta ciega */}
                    {(!f.client_offer_sent_at || isClientOfferFormOpen) && (
                      <div className="p-3 bg-white rounded-lg border border-indigo-200 text-xs space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">
                              Tarifa Ciega Cliente ($/MT) *
                            </label>
                            <div className="relative">
                              <span className="absolute left-2.5 top-1.5 text-slate-400 font-bold text-xs">$</span>
                              <input
                                type="number"
                                step="0.01"
                                min="0.01"
                                value={clientOfferRate}
                                onChange={(e) => setClientOfferRate(e.target.value)}
                                className="w-full pl-6 pr-2 py-1.5 rounded-lg border border-slate-300 text-slate-900 font-mono text-xs focus:ring-1 focus:ring-indigo-500"
                                placeholder={ownerQuotedRate || f.freight_rate_usd || '25.00'}
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">
                              Email del Cliente *
                            </label>
                            <input
                              type="email"
                              value={clientOfferEmail}
                              onChange={(e) => setClientOfferEmail(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-900 text-xs focus:ring-1 focus:ring-indigo-500"
                              placeholder="cliente@empresa.com"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 uppercase mb-0.5">
                            Nota Comercial Ciega (sin datos del armador)
                          </label>
                          <input
                            type="text"
                            value={clientOfferNotes}
                            onChange={(e) => setClientOfferNotes(e.target.value)}
                            maxLength={200}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-slate-900 text-xs focus:ring-1 focus:ring-indigo-500"
                            placeholder="ej. Oferta en firme sujeta a recap y laycan confirmado"
                          />
                        </div>

                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            disabled={isSendingClientOffer}
                            onClick={() => handleSendClientOffer(f, resolvedClientEmail)}
                            className="flex-1 py-2 px-3 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 text-white font-black text-xs transition shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <i className={`fa-solid ${isSendingClientOffer ? 'fa-spinner fa-spin' : 'fa-paper-plane'}`}></i>
                            <span>{isSendingClientOffer ? 'Enviando vía Resend...' : 'Enviar Oferta Ciega al Cliente (Email Automático)'}</span>
                          </button>

                          {f.client_offer_sent_at && (
                            <button
                              type="button"
                              onClick={() => setIsClientOfferFormOpen(false)}
                              className="py-2 px-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 font-bold text-xs"
                            >
                              Cancelar
                            </button>
                          )}
                        </div>

                        {/* Resultado de envío con botón para copiar enlace */}
                        {clientOfferResult && (
                          <div className={`p-2.5 rounded-lg text-xs space-y-1.5 ${
                            clientOfferResult.email_sent ? 'bg-emerald-50 border border-emerald-300 text-emerald-900' : 'bg-amber-50 border border-amber-300 text-amber-900'
                          }`}>
                            <div className="flex items-center justify-between">
                              <span className="font-bold flex items-center gap-1">
                                <i className={`fa-solid ${clientOfferResult.email_sent ? 'fa-circle-check text-emerald-600' : 'fa-triangle-exclamation text-amber-600'}`}></i>
                                <span>{clientOfferResult.email_sent ? 'Correo entregado por Resend' : 'Oferta registrada (Aviso de envío)'}</span>
                              </span>
                              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-white border border-slate-200">
                                {clientOfferResult.is_registered ? 'Usuario Registrado' : 'Invitado Deal Room'}
                              </span>
                            </div>

                            {clientOfferResult.cta_url && (
                              <div className="pt-1 flex items-center justify-between gap-2">
                                <span className="text-[10px] text-slate-600 font-mono truncate">
                                  {clientOfferResult.cta_url}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(clientOfferResult.cta_url);
                                    setCopiedDealUrl(true);
                                    setTimeout(() => setCopiedDealUrl(false), 2500);
                                  }}
                                  className="px-2 py-1 rounded bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold text-[10px] shrink-0 cursor-pointer flex items-center gap-1"
                                >
                                  <i className={`fa-solid ${copiedDealUrl ? 'fa-check text-emerald-600' : 'fa-copy'}`}></i>
                                  <span>{copiedDealUrl ? 'Copiado' : 'Copiar Enlace'}</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Banner: Consulta enviada al Armador / Cotización del Armador */}
                  {hasOwnerQuoted ? (
                    <div className="p-3.5 rounded-xl bg-gradient-to-br from-emerald-50 to-teal-50 border-2 border-emerald-400 shadow-xs space-y-2.5">
                      <div className="flex items-center justify-between flex-wrap gap-1.5">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-md bg-emerald-600 text-white flex items-center justify-center text-xs shadow-2xs">
                            <i className="fa-solid fa-handshake"></i>
                          </div>
                          <div>
                            <h4 className="font-black text-xs text-emerald-950 uppercase tracking-wide">
                              OFERTA RECIBIDA DEL ARMADOR
                            </h4>
                            <p className="text-[10px] text-emerald-800 font-medium">
                              Cotización formal emitida bajo doble ciego en SeaCharter
                            </p>
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-emerald-200 text-emerald-900 border border-emerald-300">
                          QUOTED_TO_BROKER
                        </span>
                      </div>

                      <div className="p-2.5 bg-white/90 rounded-lg border border-emerald-200 text-xs space-y-1.5">
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div>
                            <span className="text-slate-500 block text-[10px] font-semibold uppercase">Flete Ofertado:</span>
                            <span className="text-base font-black text-emerald-700 font-mono block">
                              ${Number(ownerQuotedRate || 0).toFixed(2)} <span className="text-xs text-slate-600 font-bold">/ MT</span>
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block text-[10px] font-semibold uppercase">Buque Propuesto:</span>
                            <span className="font-black text-slate-900 text-xs block truncate" title={ownerQuotedVessel}>
                              M/V {ownerQuotedVessel}
                            </span>
                            {ownerQuotedImo && (
                              <span className="text-[10px] text-slate-500 font-mono font-bold block">
                                IMO {ownerQuotedImo}
                              </span>
                            )}
                          </div>
                        </div>

                        {ownerQuotedNotes && (
                          <div className="pt-1.5 border-t border-slate-100 text-[11px]">
                            <span className="text-slate-500 block text-[10px] font-semibold uppercase">Condiciones / Notas:</span>
                            <p className="text-slate-700 italic">{ownerQuotedNotes}</p>
                          </div>
                        )}

                        {ownerQuotedAt && (
                          <div className="text-[10px] text-slate-400 text-right">
                            Recibida: {new Date(ownerQuotedAt).toLocaleString()}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 flex-wrap pt-1">
                        {ownerQuotedRate && Number(ownerQuotedRate) > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              handleQuickUpdateFreightRate(f.id, ownerQuotedRate);
                              showNotice(`Tarifa del armador ($${Number(ownerQuotedRate).toFixed(2)}/MT) aplicada al fixture`, 'success');
                            }}
                            className="py-1.5 px-2.5 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-900 font-bold text-[11px] border border-emerald-300 transition cursor-pointer flex items-center gap-1 shadow-2xs"
                          >
                            <i className="fa-solid fa-check text-[10px] text-emerald-700"></i>
                            <span>Aplicar Tarifa (${Number(ownerQuotedRate).toFixed(2)}/MT)</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleSendBlindOfferToCharterer(f)}
                          className="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <i className="fa-solid fa-paper-plane text-xs"></i>
                          <span>Enviar Oferta Ciega al Cargador</span>
                        </button>
                      </div>
                    </div>
                  ) : ['awaiting_owner_quote', 'owner_quoted'].includes(f.blind_status) && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 font-black text-xs text-amber-900 uppercase">
                          <i className="fa-solid fa-clock text-amber-600"></i>
                          <span>Consulta Enviada al Armador</span>
                        </div>
                        <span className="text-[9px] font-bold bg-amber-200 text-amber-900 px-1.5 py-0.5 rounded">
                          {hasOwnerQuoted ? 'Cotización Recibida' : 'Pendiente Cotización'}
                        </span>
                      </div>
                      {hasOwnerQuoted ? (
                        <div className="p-2 bg-emerald-50 border border-emerald-300 rounded-lg text-emerald-900 font-bold text-xs space-y-1">
                          <div className="flex items-center gap-1.5">
                            <i className="fa-solid fa-circle-check text-emerald-600"></i>
                            <span>🟢 Armador Cotizó · ${ownerQuotedRate}/MT · M/V {ownerQuotedVessel}</span>
                          </div>
                          {ownerQuotedNotes && (
                            <p className="text-[10px] text-slate-600 italic pl-5">{ownerQuotedNotes}</p>
                          )}
                        </div>
                      ) : (
                        <p className="text-[10px] text-amber-800 leading-tight">
                          El armador ha recibido esta solicitud bajo doble ciego. Puedes esperar su respuesta o disparar la oferta ciega hacia el cargador.
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSendBlindOfferToCharterer(f)}
                        className="w-full py-2 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-black text-xs transition shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <i className="fa-solid fa-paper-plane text-xs"></i>
                        <span>Enviar Oferta Ciega al Cargador</span>
                      </button>
                    </div>
                  )}

                  {!isClosedOrFailed && isSentBlind && !isAcceptedByCharterer && (
                    <div className="p-2.5 rounded-lg bg-amber-500 text-white shadow-2xs flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-black text-xs uppercase tracking-wider">
                        <i className="fa-solid fa-paper-plane text-xs"></i>
                        <span>OFERTA ENVIADA (Pendiente de Cargador)</span>
                      </div>
                      <span className="text-[10px] font-mono font-bold bg-amber-600 px-2 py-0.5 rounded">
                        {countdownLabel}
                      </span>
                    </div>
                  )}

                  {f.status === 'FIXED' || currentWorkflow?.workflow_stage === 'CP_FINAL_ISSUED' ? (
                    <div className="p-2.5 rounded-lg bg-emerald-600 text-white shadow-2xs flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-black text-xs uppercase tracking-wider">
                        <i className="fa-solid fa-file-contract text-xs"></i>
                        <span>OPERACIÓN FIJADA · CHARTER PARTY EMITIDA</span>
                      </div>
                      <span className="text-[10px] font-bold bg-emerald-700 px-2 py-0.5 rounded">
                        Fixed
                      </span>
                    </div>
                  ) : isUnlocked && !isAcceptedByCharterer ? (
                    <div className="p-2.5 rounded-lg bg-indigo-600 text-white shadow-2xs flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-black text-xs uppercase tracking-wider">
                        <i className="fa-solid fa-lock-open text-xs"></i>
                        <span>DOBLE CIEGO DESBLOQUEADO · EN SUBS</span>
                      </div>
                      <span className="text-[10px] font-bold bg-indigo-700 px-2 py-0.5 rounded">
                        NDA Confirmado
                      </span>
                    </div>
                  ) : null}

                  {/* Banner de Aviso de Ausencia de Mandato Verificado */}
                  {f.mandate_verified === false && (
                    <div className="p-2.5 bg-amber-50 rounded-xl border border-amber-300 text-amber-900 text-xs flex flex-col gap-2 shadow-2xs">
                      <div className="flex items-start gap-2">
                        <i className="fa-solid fa-triangle-exclamation text-amber-600 mt-0.5 shrink-0 text-sm"></i>
                        <div className="leading-snug">
                          <span className="font-bold block text-[11px] text-amber-950 uppercase tracking-wide">
                            Aviso de Mandato
                          </span>
                          <span>
                            Sin mandato de carga verificado: avanzar en esta operación es decisión exclusiva de quien solicitó la cotización. El armador podrá rechazar la operativa o el acuerdo incluso en el último momento.
                          </span>
                        </div>
                      </div>
                      <div className="pt-0.5 flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => handleOpenBrokerMandateUpload(f)}
                          disabled={isUploadingBrokerMandate}
                          className="px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-bold text-[11px] flex items-center gap-1.5 transition shadow-2xs cursor-pointer disabled:opacity-50"
                        >
                          <i className="fa-solid fa-file-arrow-up text-xs"></i>
                          <span>{isUploadingBrokerMandate && mandateUploadFixture?.id === f.id ? 'Subiendo...' : 'Subir Mandato a Bóveda'}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Ficha de Contactos Mutuos Desbloqueados (Bóveda NDA) */}
                  {isUnlocked && (
                    <div className="p-3 rounded-xl bg-gradient-to-br from-indigo-50 to-emerald-50 border border-indigo-200 shadow-2xs space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 font-black text-xs uppercase tracking-wide text-indigo-950">
                          <i className="fa-solid fa-lock-open text-emerald-600 text-xs"></i>
                          <span>Contactos Mutuos Desbloqueados (NDA)</span>
                        </div>
                        <span className="text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 px-1.5 py-0.2 rounded">
                          Bóveda Abierta
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs pt-0.5">
                        <div className="p-2 bg-white/95 rounded-lg border border-indigo-100 space-y-0.5">
                          <span className="text-[10px] font-bold text-indigo-600 uppercase block">Cargador Directo:</span>
                          <p className="font-bold text-slate-900 truncate">
                            {f.client_name || f.charterer_company_name || (f.cargo_source === 'GUEST_INVITE' ? 'Cargador Directo' : f.counterparty_name)}
                          </p>
                          {(f.client_email || f.charterer_email || (f.cargo_source !== 'GUEST_INVITE' && f.counterparty_email)) && (
                            <p className="text-[10px] text-indigo-700 font-mono font-semibold truncate">
                              {f.client_email || f.charterer_email || f.counterparty_email}
                            </p>
                          )}
                          {(f.charterer_phone || f.counterparty_phone) && (
                            <p className="text-[10px] text-slate-500 font-mono">
                              {f.charterer_phone || f.counterparty_phone}
                            </p>
                          )}
                        </div>
                        <div className="p-2 bg-white/95 rounded-lg border border-indigo-100 space-y-0.5">
                          <span className="text-[10px] font-bold text-indigo-600 uppercase block">Armador & Buque:</span>
                          <p className="font-bold text-slate-900 truncate">
                            {f.linked_owner_name || f.owner_name || (f.cargo_source === 'GUEST_INVITE' ? f.counterparty_name : 'Armador')}
                          </p>
                          <p className="text-[10px] text-indigo-800 font-mono font-bold truncate">
                            {formatVesselDisplayName(f.linked_vessel_name || f.vessel_name || 'TBN')}
                            {(f.linked_vessel_imo || f.vessel_imo) && !f.is_tbn ? ` (IMO ${f.linked_vessel_imo || f.vessel_imo})` : ''}
                          </p>
                          {(f.owner_email || (f.cargo_source === 'GUEST_INVITE' && f.counterparty_email)) && (
                            <p className="text-[10px] text-slate-600 font-mono truncate">
                              {f.owner_email || f.counterparty_email}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Ficha Resumen de la Operación */}
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                        Resumen Comercial
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border ${statusBadge.style}`}>
                        {statusBadge.label}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold block">Mercancía</span>
                        <span className="font-bold text-slate-900">{f.cargo_type || 'N/D'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold block">Cantidad</span>
                        <span className="font-mono font-bold text-slate-900">{Number(f.quantity_mt || 0).toLocaleString()} MT</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold block">Tarifa Flete</span>
                        <span className="font-mono font-bold text-sky-800">${rate > 0 ? rate : (f.freight_rate_usd || ownerQuotedRate || 0)} {f.rate_basis || 'USD/MT'}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-slate-400 font-bold block">Comisión Bruta ({pct}%)</span>
                        <span className="font-mono font-black text-emerald-700">{formatCurrency(commUsd)}</span>
                      </div>
                    </div>
                  </div>

                  {/* Ficha Armador / Buque Vinculado */}
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                        Armador & Buque Nominado
                      </span>
                      {isOwnerConfirmed ? (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                          <i className="fa-solid fa-circle-check text-[8px] text-emerald-600"></i>
                          <span>Armador Confirmado</span>
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200 flex items-center gap-1">
                          <i className="fa-solid fa-clock text-[8px] text-amber-600"></i>
                          <span>Pendiente Confirmación Armador</span>
                        </span>
                      )}
                    </div>

                    <div className="space-y-1 text-xs">
                      <div>
                        <span className="text-slate-500 text-[10px] uppercase font-bold">Armador:</span>{' '}
                        <span className="font-bold text-slate-900">{linkedOwnerDisplay}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 text-[10px] uppercase font-bold">Buque:</span>{' '}
                        <span className="font-mono text-indigo-800 font-bold bg-indigo-50 px-1 py-0.2 rounded border border-indigo-200">
                          {formatVesselDisplayName(linkedVesselDisplay) /* M/V {linkedVesselDisplay} */}{linkedImoDisplay && !f.is_tbn ? ` (IMO ${linkedImoDisplay})` : ''}
                        </span>
                      </div>
                      {hasOwnerQuoted && (
                        <div className="p-1.5 bg-emerald-50 border border-emerald-200 rounded text-emerald-900 font-bold text-[11px] flex items-center gap-1">
                          <i className="fa-solid fa-circle-check text-emerald-600 text-[10px]"></i>
                          <span>🟢 Armador Cotizó · ${ownerQuotedRate}/MT · M/V {ownerQuotedVessel}</span>
                        </div>
                      )}
                    </div>

                    {/* Botón Acción Rápida: Confirmar Armador (Oculto si ya está confirmado) */}
                    {!isOwnerConfirmed && (
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={() => handleToggleOwnerConfirmation(f)}
                          className="w-full py-1.5 px-2.5 rounded-lg font-bold text-xs transition border flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs bg-amber-500 hover:bg-amber-600 text-white border-amber-600 font-black shadow-xs"
                          title="Confirmar formalmente oferta con el armador"
                        >
                          <i className="fa-solid fa-circle-check"></i>
                          <span>Confirmar Armador</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Cambio de Fase del Pipeline */}
                  <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-2 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-600">
                        Cambio de Fase
                      </span>
                      <span className="text-[10px] text-slate-400 font-semibold">Estado actual: {statusBadge.label}</span>
                    </div>

                    {/* Selector de Fase */}
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold text-slate-500">Fase:</span>
                      <select
                        value={f.status}
                        onChange={(e) => handleQuickStatusChange(f.id, e.target.value)}
                        className="flex-1 bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
                      >
                        {FIXTURE_STATUSES.filter((s) => s.id !== 'ALL' && s.id !== 'ARCHIVED').map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Botones de Transición Rápida */}
                    <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                      {f.status === 'INDICATION' && (
                        <button
                          type="button"
                          onClick={() => handleQuickStatusChange(f.id, 'FIRM_OFFER')}
                          className="flex-1 py-1 px-2 rounded-lg text-xs font-bold bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200 cursor-pointer transition flex items-center justify-center gap-1"
                          title="Avanzar a Oferta Firme"
                        >
                          <span>&rarr; Firme</span>
                        </button>
                      )}

                      {f.status === 'FIRM_OFFER' && f.blind_status !== 'sent_blind' && (
                        <button
                          type="button"
                          onClick={() => handleQuickStatusChange(f.id, 'ON_SUBS')}
                          className="flex-1 py-1 px-2 rounded-lg text-xs font-bold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200 cursor-pointer transition flex items-center justify-center gap-1"
                          title="Avanzar a On Subs"
                        >
                          <span>&rarr; On Subs</span>
                        </button>
                      )}

                      {(f.status === 'ON_SUBS' || f.status === 'COUNTER') && (
                        <button
                          type="button"
                          onClick={() => handleQuickStatusChange(f.id, 'FIXED')}
                          className="flex-1 py-1 px-2 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-300 cursor-pointer transition flex items-center justify-center gap-1"
                          title="Marcar como Fixed (Operación cerrada)"
                        >
                          <i className="fa-solid fa-check text-[9px]"></i>
                          <span>Fixed</span>
                        </button>
                      )}

                      {isUnlocked && f.status !== 'FIXED' && (
                        currentWorkflow && currentWorkflow.workflow_stage !== 'CP_FINAL_ISSUED' ? (
                          <div className="w-full mt-1 p-2 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 text-[10px] leading-tight flex items-center gap-1.5">
                            <i className="fa-solid fa-shield-halved text-indigo-600 text-xs shrink-0"></i>
                            <span>El cierre en FIXED se ejecuta desde "Emitir Charter Party Definitiva (Sistema)" en Circuito Cerrado</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleQuickStatusChange(f.id, 'FIXED')}
                            className="py-1 px-2 rounded-lg text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs cursor-pointer transition flex items-center gap-1"
                            title="Confirmar Fixture y fijar operación"
                          >
                            <i className="fa-solid fa-check text-[9px]"></i>
                            <span>Confirmar Fixture</span>
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  {/* Acciones del Fixture: Recap, Circular, Editar, Eliminar */}
                  <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-2 shadow-2xs">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                      Acciones Operativas
                    </span>

                    <div className="grid grid-cols-2 gap-2">
                      {/* Fixture Recap */}
                      <button
                        type="button"
                        onClick={() => handleOpenRecapModal(f)}
                        className="py-1.5 px-2 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs"
                        title="Abrir y emitir Fixture Recap (On Subs / Final Clean)"
                      >
                        <i className="fa-solid fa-file-contract text-indigo-600"></i>
                        <span>Fixture Recap</span>
                      </button>

                      {/* Circular */}
                      <button
                        type="button"
                        onClick={() => handleOpenCircular(f)}
                        className="py-1.5 px-2 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs"
                        title="Generar circular marítima desde este fixture"
                      >
                        <i className="fa-solid fa-bullhorn text-teal-600"></i>
                        <span>Circular</span>
                      </button>

                      {/* Editar */}
                      <button
                        type="button"
                        onClick={() => handleOpenEditFixture(f)}
                        className="py-1.5 px-2 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs"
                        title="Editar detalles de la orden"
                      >
                        <i className="fa-regular fa-pen-to-square text-slate-600"></i>
                        <span>Editar</span>
                      </button>

                      {/* Eliminar o Archivar si es FIXED */}
                      {f.status === 'FIXED' ? (
                        <button
                          type="button"
                          onClick={(e) => isFixtureArchived(f) ? handleRestoreFixture(f.id, e) : handleArchiveFixture(f.id, e)}
                          className="py-1.5 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs"
                          title={isFixtureArchived(f) ? "Restaurar expediente a Pipeline activo" : "Archivar expediente"}
                        >
                          <i className={`fa-solid ${isFixtureArchived(f) ? 'fa-rotate-left text-indigo-600' : 'fa-box-archive text-slate-600'}`}></i>
                          <span>{isFixtureArchived(f) ? 'Restaurar' : 'Archivar'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleDeleteFixture(f)}
                          className="py-1.5 px-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-xs transition cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs"
                          title="Eliminar fixture"
                        >
                          <i className="fa-regular fa-trash-can text-rose-600"></i>
                          <span>Eliminar</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Notas Privadas del Broker */}
                  <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-2 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1">
                        <i className="fa-solid fa-note-sticky text-amber-500"></i>
                        <span>Notas Privadas (Seguimiento)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSaveDrawerNotes(f.id)}
                        disabled={isSavingDrawerNotes}
                        className="text-[10px] font-bold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 px-2 py-0.5 rounded border border-indigo-200 transition cursor-pointer disabled:opacity-50"
                      >
                        {isSavingDrawerNotes ? 'Guardando...' : 'Guardar Notas'}
                      </button>
                    </div>
                    <textarea
                      rows={3}
                      value={drawerNotes}
                      onChange={(e) => setDrawerNotes(e.target.value)}
                      placeholder="Escribe notas de negociación privadas, acuerdos telefónicos, subjects..."
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>

                  {/* TARJETA COMPACTA: COSTES PORTUARIOS / PDAS (ORIGEN & DESTINO) */}
                  <div className="p-3.5 bg-white rounded-xl border border-slate-200 space-y-3 shadow-2xs">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-md bg-sky-700 text-white flex items-center justify-center text-xs font-bold">
                          <i className="fa-solid fa-file-invoice-dollar"></i>
                        </div>
                        <div>
                          <h4 className="font-black text-xs text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                            <span>Costes Portuarios / PDAs (Origen & Destino)</span>
                            <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-slate-100 text-slate-700">
                              {drawerPdasList.length}
                            </span>
                          </h4>
                          <p className="text-[10px] text-slate-500 font-medium">
                            Bóveda de cotizaciones por agente y conexión directa a la Calculadora
                          </p>
                        </div>
                      </div>

                      {(drawerPdaOverrides?.pol || drawerPdaOverrides?.pod) && (
                        <button
                          type="button"
                          onClick={handleRevertPdaFromDrawer}
                          className="px-2 py-1 rounded-md text-[10px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 transition shadow-2xs cursor-pointer flex items-center gap-1"
                          title="Revertir la Calculadora a la estimación algorítmica sin borrar los PDFs del expediente"
                        >
                          <i className="fa-solid fa-rotate-left text-amber-600 text-[9px]"></i>
                          <span>Revertir a estimación</span>
                        </button>
                      )}
                    </div>

                    {/* Selector de Tramo: Origen (POL) vs Destino (POD) */}
                    <div className="flex border-b border-slate-200 bg-slate-50/50 rounded-lg p-0.5">
                      <button
                        type="button"
                        onClick={() => setActivePdaLeg('ORIGIN')}
                        className={`flex-1 py-1.5 px-2 rounded-md text-center text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                          activePdaLeg === 'ORIGIN'
                            ? 'bg-white text-sky-800 shadow-2xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <i className="fa-solid fa-anchor text-[10px] text-sky-600"></i>
                        <span>Origen · POL ({f.load_port || 'POL'})</span>
                        <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-slate-200 text-slate-700">
                          {drawerPdasList.filter((p) => p.leg === 'ORIGIN').length}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActivePdaLeg('DESTINATION')}
                        className={`flex-1 py-1.5 px-2 rounded-md text-center text-xs font-bold transition cursor-pointer flex items-center justify-center gap-1.5 ${
                          activePdaLeg === 'DESTINATION'
                            ? 'bg-white text-sky-800 shadow-2xs border border-slate-200'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <i className="fa-solid fa-anchor text-[10px] text-teal-600"></i>
                        <span>Destino · POD ({f.discharge_port || 'POD'})</span>
                        <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-slate-200 text-slate-700">
                          {drawerPdasList.filter((p) => p.leg === 'DESTINATION').length}
                        </span>
                      </button>
                    </div>

                    {/* Cabecera del Tramo Activo & Botón Añadir */}
                    <div className="flex items-center justify-between text-xs flex-wrap gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-bold text-slate-700">
                          {activePdaLeg === 'ORIGIN' ? 'Tramo de Carga (POL)' : 'Tramo de Descarga (POD)'}:
                        </span>
                        {(() => {
                          const legStatus = getFixturePdaStatus(f.id, activePdaLeg, brokerUserId);
                          let badgeStyle = 'bg-slate-100 text-slate-600 border-slate-200';
                          let badgeText = 'Pendiente';
                          if (legStatus === 'REQUESTED') {
                            badgeStyle = 'bg-amber-100 text-amber-800 border-amber-300';
                            badgeText = 'Solicitada';
                          } else if (legStatus === 'RECEIVED') {
                            badgeStyle = 'bg-sky-100 text-sky-800 border-sky-300';
                            badgeText = 'Recibida';
                          } else if (legStatus === 'APPLIED') {
                            badgeStyle = 'bg-emerald-100 text-emerald-800 border-emerald-300';
                            badgeText = 'Aplicada';
                          }
                          return (
                            <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold border ${badgeStyle}`}>
                              {badgeText}
                            </span>
                          );
                        })()}
                        {(() => {
                          const legKey = activePdaLeg === 'ORIGIN' ? 'pol' : 'pod';
                          const override = drawerPdaOverrides?.[legKey];
                          if (override && override.appliedPdaId) {
                            return (
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                Override: ${parsePdaAmount(override.amountUsd).toLocaleString('en-US')} ({override.sourceLabel || 'PDA Agente'})
                              </span>
                            );
                          }
                          return (
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-slate-100 text-slate-600 border border-slate-200">
                              Estimación algorítmica activa
                            </span>
                          );
                        })()}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {(() => {
                          const legStatus = getFixturePdaStatus(f.id, activePdaLeg, brokerUserId);
                          if (legStatus === 'PENDING') {
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  updateFixturePdaStatus(f.id, activePdaLeg, 'REQUESTED', { agentName: 'Agente Portuario', date: new Date().toISOString() }, brokerUserId);
                                  setDrawerPdasList((prev) => [...prev]);
                                  showNotice(`Tramo ${activePdaLeg === 'ORIGIN' ? 'POL' : 'POD'} marcado como SOLICITADA`, 'success');
                                }}
                                className="px-2 py-1 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold text-[10px] transition cursor-pointer flex items-center gap-1 shadow-2xs"
                                title="Marcar manualmente como Solicitada a agentes"
                              >
                                <i className="fa-solid fa-paper-plane text-[9px] text-amber-600"></i>
                                <span>Marcar Solicitada</span>
                              </button>
                            );
                          }
                          if (legStatus === 'REQUESTED') {
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  updateFixturePdaStatus(f.id, activePdaLeg, 'PENDING', {}, brokerUserId);
                                  setDrawerPdasList((prev) => [...prev]);
                                  showNotice(`Tramo ${activePdaLeg === 'ORIGIN' ? 'POL' : 'POD'} marcado como PENDIENTE`, 'success');
                                }}
                                className="px-2 py-1 rounded-md bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 font-bold text-[10px] transition cursor-pointer flex items-center gap-1 shadow-2xs"
                                title="Revertir a Pendiente"
                              >
                                <i className="fa-solid fa-rotate-left text-[9px]"></i>
                                <span>Marcar Pendiente</span>
                              </button>
                            );
                          }
                          return null;
                        })()}

                        {!isAddingPda && (
                          <button
                            type="button"
                            onClick={() => setIsAddingPda(true)}
                            className="px-2 py-1 rounded-md bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 font-bold text-[11px] transition cursor-pointer flex items-center gap-1 shadow-2xs"
                          >
                            <i className="fa-solid fa-plus text-[9px]"></i>
                            <span>Añadir PDA</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Formulario Añadir PDA */}
                    {isAddingPda && (
                      <div className="p-3 bg-sky-50/50 rounded-xl border border-sky-200 space-y-2.5 text-xs animate-in fade-in">
                        <div className="flex items-center justify-between border-b border-sky-200 pb-1.5">
                          <span className="font-bold text-sky-900 text-[11px] flex items-center gap-1">
                            <i className="fa-solid fa-file-circle-plus text-sky-600"></i>
                            Nueva Cotización PDA ({activePdaLeg === 'ORIGIN' ? 'Origen / POL' : 'Destino / POD'})
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setIsAddingPda(false);
                              setPdaFileError('');
                            }}
                            className="text-[10px] text-slate-500 hover:text-slate-800 font-bold underline cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Nombre del Agente *</label>
                            <input
                              type="text"
                              value={pdaFormAgentName}
                              onChange={(e) => setPdaFormAgentName(e.target.value)}
                              placeholder="Ej: Marmedsa Valencia Agency"
                              className="w-full bg-white border border-slate-300 rounded-md p-1.5 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Email del Agente</label>
                            <input
                              type="email"
                              value={pdaFormAgentEmail}
                              onChange={(e) => setPdaFormAgentEmail(e.target.value)}
                              placeholder="agency@example.com"
                              className="w-full bg-white border border-slate-300 rounded-md p-1.5 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Importe Total PDA *</label>
                            <input
                              type="number"
                              value={pdaFormAmount}
                              onChange={(e) => setPdaFormAmount(e.target.value)}
                              placeholder="Ej: 14500"
                              className="w-full bg-white border border-slate-300 rounded-md p-1.5 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-sky-500"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Moneda</label>
                              <select
                                value={pdaFormCurrency}
                                onChange={(e) => setPdaFormCurrency(e.target.value)}
                                className="w-full bg-white border border-slate-300 rounded-md p-1.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer"
                              >
                                <option value="USD">USD ($)</option>
                                <option value="EUR">EUR (€)</option>
                              </select>
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Canal</label>
                              <select
                                value={pdaFormSource}
                                onChange={(e) => setPdaFormSource(e.target.value)}
                                className="w-full bg-white border border-slate-300 rounded-md p-1.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer"
                              >
                                <option value="EMAIL">Email</option>
                                <option value="PORTAL">Portal</option>
                              </select>
                            </div>
                          </div>
                        </div>

                        {/* Adjuntar Archivo */}
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                            Archivo Adjunto (PDF, Excel, Imagen · Máx. 5 MB)
                          </label>
                          <input
                            type="file"
                            accept=".pdf,.xlsx,.xls,.csv,.png,.jpg,.jpeg"
                            onChange={handleFileChangeForPda}
                            className="w-full bg-white border border-slate-300 rounded-md p-1 text-[11px] text-slate-700 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[10px] file:font-bold file:bg-sky-100 file:text-sky-800 cursor-pointer"
                          />
                          {pdaFormFile && (
                            <div className="mt-1 text-[10px] text-emerald-700 font-medium flex items-center gap-1">
                              <i className="fa-solid fa-circle-check"></i>
                              <span>{pdaFormFile.name} ({formatFileSize(pdaFormFile.size)})</span>
                            </div>
                          )}
                          {pdaFileError && (
                            <div className="mt-1 text-[10px] text-rose-600 font-bold">
                              {pdaFileError}
                            </div>
                          )}
                        </div>

                        {/* Notas */}
                        <div>
                          <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Notas / Desglose de Gastos</label>
                          <textarea
                            rows={2}
                            value={pdaFormNotes}
                            onChange={(e) => setPdaFormNotes(e.target.value)}
                            placeholder="Desglose: Prácticos, remolques, amarre, agency fee, recargo nocturno..."
                            className="w-full bg-white border border-slate-300 rounded-md p-1.5 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500"
                          />
                        </div>

                        <div className="flex items-center justify-end gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              setIsAddingPda(false);
                              setPdaFileError('');
                            }}
                            className="px-2.5 py-1 rounded-md border border-slate-300 bg-white text-slate-700 font-bold text-[11px] hover:bg-slate-100 transition cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            onClick={handleSavePdaFromDrawer}
                            className="px-3 py-1 rounded-md bg-sky-700 hover:bg-sky-800 text-white font-bold text-[11px] transition shadow-2xs cursor-pointer flex items-center gap-1"
                          >
                            <i className="fa-solid fa-floppy-disk text-[10px]"></i>
                            <span>Guardar PDA</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Lista de PDAs Guardadas para este Tramo */}
                    <div className="space-y-2">
                      {(() => {
                        const legPdas = drawerPdasList.filter((p) => p.leg === activePdaLeg);
                        if (legPdas.length === 0) {
                          return (
                            <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-center text-slate-500 text-[11px]">
                              No hay cotizaciones de PDA archivadas para este tramo.
                            </div>
                          );
                        }

                        return legPdas.map((pda) => {
                          const isApplied = Boolean(pda.appliedToCalc);
                          return (
                            <div
                              key={pda.id}
                              className={`p-2.5 rounded-lg border text-xs transition space-y-1.5 ${
                                isApplied
                                  ? 'bg-emerald-50/70 border-emerald-300 shadow-2xs'
                                  : 'bg-white border-slate-200 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-black text-slate-900 text-xs">
                                    {pda.agentName}
                                  </span>
                                  <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                    {pda.source}
                                  </span>
                                  {pda.agentEmail && (
                                    <span className="text-[10px] text-slate-500 font-mono">
                                      {pda.agentEmail}
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-black text-xs text-sky-900 bg-sky-50 border border-sky-200 px-2 py-0.5 rounded">
                                    ${Number(pda.amount).toLocaleString()} {pda.currency}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleDeletePdaFromDrawer(pda.id)}
                                    className="text-slate-400 hover:text-rose-600 transition p-0.5 cursor-pointer"
                                    title="Eliminar cotización"
                                  >
                                    <i className="fa-regular fa-trash-can text-[11px]"></i>
                                  </button>
                                </div>
                              </div>

                              {/* Archivo y Notas */}
                              <div className="flex items-center justify-between text-[11px] text-slate-600 gap-2 flex-wrap">
                                {pda.fileName ? (
                                  <a
                                    href={pda.fileData || '#'}
                                    download={pda.fileName}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-bold text-sky-700 hover:text-sky-900 underline flex items-center gap-1"
                                    title="Descargar o previsualizar archivo adjunto"
                                  >
                                    <i className={getFileIcon(pda.fileName)}></i>
                                    <span>{pda.fileName}</span>
                                    <span className="text-[10px] text-slate-400">
                                      ({formatFileSize(pda.fileSize)})
                                    </span>
                                  </a>
                                ) : (
                                  <span className="text-slate-400 italic">Sin archivo adjunto</span>
                                )}

                                <span className="text-[10px] text-slate-400">
                                  {pda.receivedAt ? String(pda.receivedAt).slice(0, 10) : ''}
                                </span>
                              </div>

                              {pda.notes && (
                                <p className="text-[10px] text-slate-600 bg-slate-50/80 p-1.5 rounded border border-slate-200">
                                  {pda.notes}
                                </p>
                              )}

                              {/* Botón de Aplicar / Estado */}
                              <div className="pt-1 flex items-center justify-end">
                                {isApplied ? (
                                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1 shadow-2xs">
                                    <i className="fa-solid fa-check text-[9px]"></i>
                                    <span>Aplicado a Calculadora</span>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleApplyPdaFromDrawer(pda)}
                                    className="px-2.5 py-1 rounded-md text-[10px] font-bold bg-sky-700 hover:bg-sky-800 text-white transition shadow-2xs cursor-pointer flex items-center gap-1"
                                    title="Inyectar este importe en la Calculadora de viaje"
                                  >
                                    <i className="fa-solid fa-calculator text-[9px]"></i>
                                    <span>Aplicar a Calculadora</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  </div>
                    </div>

                    {/* Columna Derecha (xl:col-span-7 space-y-4): Sección Circuito Cerrado */}
                    <div className="xl:col-span-7 space-y-4">                  {/* SECCIÓN CIRCUITO CERRADO: FIXTURE RECAP & CHARTER PARTY */}
                  {(() => {
                    const stage = currentWorkflow?.workflow_stage || 'PENDING';
                    const isStep1to2 = stage === 'CHARTERER_DETAILS_SUBMITTED';
                    const isStep2WaitingOwner = stage === 'SENT_TO_OWNER_FOR_RECAP';
                    const isStep3to4 = stage === 'OWNER_RECAP_PROPOSED';
                    const isStep4WaitingCharterer = stage === 'FINAL_RECAP_SENT_TO_CHARTERER';
                    const isStep5to6 = ['RECAP_ACCEPTED_BY_CHARTERER', 'CP_DRAFT_READY', 'CP_SENT_FOR_VERIFICATION'].includes(stage);
                    const isStep7Final = stage === 'CP_FINAL_ISSUED';

                    const ownerVerified = Boolean(currentWorkflow?.owner_cp_verified_at);
                    const chartererVerified = Boolean(currentWorkflow?.charterer_cp_verified_at);
                    const ownerRemarks = currentWorkflow?.owner_cp_remarks;
                    const chartererRemarks = currentWorkflow?.charterer_cp_remarks;

                    return (
                      <div className="p-4 bg-gradient-to-br from-indigo-50/60 to-white rounded-xl border border-indigo-200/90 space-y-3 shadow-xs">
                        <div className="flex items-center justify-between border-b border-indigo-100 pb-2.5">
                          <div className="flex items-center gap-2">
                            <div className="w-6 h-6 rounded-md bg-indigo-700 text-white flex items-center justify-center text-xs font-bold">
                              <i className="fa-solid fa-file-signature"></i>
                            </div>
                            <div>
                              <h4 className="font-black text-xs text-slate-900 uppercase tracking-wider">
                                Circuito Cerrado: Fixture Recap & Charter Party
                              </h4>
                              <p className="text-[10px] text-slate-500 font-medium">
                                Flujo formal y seguro entre Bróker, Armador y Cargador
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {currentWorkflow && (
                              <button
                                type="button"
                                onClick={() => handleBrokerOpenEditor(currentWorkflow, f)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[10px] font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 transition shadow-2xs cursor-pointer border border-amber-600/30"
                                title="Abrir y redactar en el Editor GENCON 94 oficial"
                              >
                                <span>📝 Abrir en Editor GENCON 94</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => fetchWorkflowForDrawerFixture(f)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition shadow-2xs cursor-pointer"
                              title="Actualizar estado del expediente en tiempo real"
                            >
                              <i className="fa-solid fa-arrows-rotate text-[9px] text-indigo-600"></i>
                              <span>↻ Actualizar</span>
                            </button>
                            {currentWorkflow && (
                              <span className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-indigo-100 text-indigo-900 border border-indigo-300">
                                {stage} · v{currentWorkflow.version || 1}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* BANNERS DE ESTADO DEL ARMADOR */}
                        {f.owner_recap_status === 'OWNER_CONFIRMED' && (
                          <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-300 space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-emerald-900 text-xs flex items-center gap-1.5">
                                <i className="fa-solid fa-circle-check text-emerald-600"></i>
                                Armador Confirmó Recap y Nominó Buque
                              </span>
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-200 text-emerald-900 uppercase">
                                Nominación Confirmada
                              </span>
                            </div>
                            <p className="text-xs text-emerald-800">
                              Buque Nominado: <strong className="font-mono text-emerald-950">{f.vessel_name || f.linked_vessel_name || 'Buque Confirmado'}</strong> {f.vessel_imo || f.linked_vessel_imo ? `(IMO ${f.vessel_imo || f.linked_vessel_imo})` : ''}
                            </p>
                            {f.owner_recap_notes && (
                              <p className="text-[11px] text-emerald-700 italic">Notas del Armador: {f.owner_recap_notes}</p>
                            )}
                          </div>
                        )}

                        {f.owner_recap_status === 'AMENDMENT_REQUESTED' && (
                          <div className="p-3 bg-amber-50 rounded-lg border border-amber-300 space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-amber-900 text-xs flex items-center gap-1.5">
                                <i className="fa-solid fa-pen-to-square text-amber-600"></i>
                                Armador Solicitó Enmiendas al Borrador de Recap
                              </span>
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 uppercase">
                                Enmiendas Solicitadas
                              </span>
                            </div>
                            <p className="text-xs text-amber-900">
                              Comentarios del Armador: <span className="italic">{f.owner_recap_notes || 'Sin notas'}</span>
                            </p>
                          </div>
                        )}

                        {/* BLOQUE COMPACTO: ENVIAR / REENVIAR BORRADOR DE RECAP AL ARMADOR (EMAIL AUTOMÁTICO VÍA RESEND) */}
                        <div className="p-3 bg-white rounded-lg border border-indigo-200 space-y-2.5 shadow-2xs">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-indigo-950 text-xs flex items-center gap-1.5">
                              <i className="fa-solid fa-paper-plane text-indigo-600"></i>
                              Enviar / Reenviar Borrador de Recap al Armador (Email Automático)
                            </span>
                            {f.recap_owner_sent_at && (
                              <span className="text-[9px] font-mono text-slate-500">
                                Enviado: {formatSafeDateTime(f.recap_owner_sent_at)}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Email del Armador / Operador *</label>
                              <input
                                type="email"
                                value={ownerRecapEmailOverrides[f.id] !== undefined ? ownerRecapEmailOverrides[f.id] : (f.recap_owner_email || f.counterparty_email || f.owner_email || '')}
                                onChange={(e) => setOwnerRecapEmailOverrides({ ...ownerRecapEmailOverrides, [f.id]: e.target.value })}
                                placeholder="armador@naviera.com"
                                className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 text-xs text-slate-900 focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Nota Opcional para el Correo</label>
                              <input
                                type="text"
                                value={ownerRecapNotesMap[f.id] || ''}
                                onChange={(e) => setOwnerRecapNotesMap({ ...ownerRecapNotesMap, [f.id]: e.target.value })}
                                placeholder="ej. Favor nominar buque con ETA 15-Ene..."
                                className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 text-xs text-slate-900 focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
                              />
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              onClick={() => handleSendOwnerRecapEmail(f)}
                              disabled={isSendingOwnerRecapMap[f.id]}
                              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white transition shadow-2xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <i className={`fa-solid ${isSendingOwnerRecapMap[f.id] ? 'fa-spinner fa-spin' : 'fa-envelope'}`}></i>
                              <span>{isSendingOwnerRecapMap[f.id] ? 'Enviando...' : (f.recap_owner_sent_at ? 'Reenviar Borrador al Armador' : 'Enviar Borrador de Recap')}</span>
                            </button>
                          </div>

                          {/* Resultado del Envío */}
                          {ownerRecapResultMap[f.id] && (
                            <div className={`p-2.5 rounded-md text-xs space-y-1.5 ${ownerRecapResultMap[f.id].email_sent ? 'bg-emerald-50 border border-emerald-200 text-emerald-900' : 'bg-amber-50 border border-amber-200 text-amber-900'}`}>
                              <div className="flex items-center justify-between">
                                <span className="font-bold flex items-center gap-1">
                                  <i className={`fa-solid ${ownerRecapResultMap[f.id].email_sent ? 'fa-circle-check text-emerald-600' : 'fa-triangle-exclamation text-amber-600'}`}></i>
                                  {ownerRecapResultMap[f.id].email_sent ? 'Correo entregado vía Resend' : 'Borrador Registrado'}
                                </span>
                                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-white/80 border border-slate-200">
                                  {ownerRecapResultMap[f.id].is_registered ? 'Usuario Registrado' : 'Invitado Recap'}
                                </span>
                              </div>
                              {ownerRecapResultMap[f.id].email_error && (
                                <p className="text-[11px] text-amber-800 font-mono">{ownerRecapResultMap[f.id].email_error}</p>
                              )}
                              {ownerRecapResultMap[f.id].cta_url && (
                                <div className="flex items-center gap-2 pt-1">
                                  <input
                                    type="text"
                                    readOnly
                                    value={ownerRecapResultMap[f.id].cta_url}
                                    className="flex-1 px-2 py-1 rounded bg-white border border-slate-300 text-[10px] font-mono text-slate-700 select-all"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(ownerRecapResultMap[f.id].cta_url);
                                      setCopiedOwnerRecapMap((prev) => ({ ...prev, [f.id]: true }));
                                      setTimeout(() => setCopiedOwnerRecapMap((prev) => ({ ...prev, [f.id]: false })), 2500);
                                    }}
                                    className="px-2.5 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                  >
                                    <i className={`fa-solid ${copiedOwnerRecapMap[f.id] ? 'fa-check text-emerald-600' : 'fa-copy'}`}></i>
                                    <span>{copiedOwnerRecapMap[f.id] ? '¡Copiado!' : 'Copiar Enlace Recap Armador'}</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* BANNERS DE ESTADO RECAP DEFINITIVO DEL CARGADOR */}
                        {f.charterer_recap_status === 'CHARTERER_CONFIRMED' && (
                          <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-300 space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-emerald-900 text-xs flex items-center gap-1.5">
                                <i className="fa-solid fa-circle-check text-emerald-600"></i>
                                Fixture Recap Definitivo Confirmado por el Cargador (Clean Fixture)
                              </span>
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-200 text-emerald-900 uppercase">
                                Clean Fixture Acordado
                              </span>
                            </div>
                            <p className="text-xs text-emerald-800">
                              Confirmado: {formatSafeDateTime(f.charterer_recap_responded_at)} {f.charterer_recap_notes ? `· Notas: "${f.charterer_recap_notes}"` : ''}
                            </p>
                          </div>
                        )}

                        {f.charterer_recap_status === 'AMENDMENT_REQUESTED' && (
                          <div className="p-3 bg-amber-50 rounded-lg border border-amber-300 space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-amber-900 text-xs flex items-center gap-1.5">
                                <i className="fa-solid fa-triangle-exclamation text-amber-600"></i>
                                Cargador Solicitó Enmiendas al Fixture Recap Definitivo
                              </span>
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-200 text-amber-900 uppercase">
                                Enmiendas Solicitadas
                              </span>
                            </div>
                            <p className="text-xs text-amber-900">
                              Solicitado: {formatSafeDateTime(f.charterer_recap_responded_at)} · Notas del Cargador: <span className="italic font-semibold">{f.charterer_recap_notes || 'Sin notas'}</span>
                            </p>
                          </div>
                        )}

                        {/* BLOQUE COMPACTO: PASO 4 · ENVIAR / REENVIAR FIXTURE RECAP DEFINITIVO AL CARGADOR (EMAIL AUTOMÁTICO VÍA RESEND) */}
                        <div className="p-3 bg-white rounded-lg border border-emerald-300 space-y-2.5 shadow-2xs">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-emerald-950 text-xs flex items-center gap-1.5">
                              <i className="fa-solid fa-paper-plane text-emerald-600"></i>
                              Paso 4 · Enviar / Reenviar Fixture Recap Definitivo al Cargador
                            </span>
                            {f.final_recap_sent_at && (
                              <span className="text-[9px] font-mono text-slate-500">
                                Enviado: {formatSafeDateTime(f.final_recap_sent_at)}
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Email del Cargador / Fletador *</label>
                              <input
                                type="email"
                                value={finalRecapEmailOverrides[f.id] !== undefined ? finalRecapEmailOverrides[f.id] : (f.final_recap_email || f.client_email || '')}
                                onChange={(e) => setFinalRecapEmailOverrides({ ...finalRecapEmailOverrides, [f.id]: e.target.value })}
                                placeholder="cargador@empresa.com"
                                className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 text-xs text-slate-900 focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Nota Opcional para el Correo</label>
                              <input
                                type="text"
                                value={finalRecapNotesMap[f.id] || ''}
                                onChange={(e) => setFinalRecapNotesMap({ ...finalRecapNotesMap, [f.id]: e.target.value })}
                                placeholder="ej. Adjunto Recap Definitivo con MV nominado para su confirmación..."
                                className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 text-xs text-slate-900 focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500"
                              />
                            </div>
                          </div>

                          <div className="flex items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              onClick={() => handleSendFinalRecapEmail(f)}
                              disabled={isSendingFinalRecapMap[f.id]}
                              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white transition shadow-2xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <i className={`fa-solid ${isSendingFinalRecapMap[f.id] ? 'fa-spinner fa-spin' : 'fa-envelope'}`}></i>
                              <span>{isSendingFinalRecapMap[f.id] ? 'Enviando...' : (f.final_recap_sent_at ? 'Reenviar Recap Definitivo al Cargador' : 'Enviar Recap Definitivo al Cargador')}</span>
                            </button>
                          </div>

                          {/* Resultado del Envío */}
                          {finalRecapResultMap[f.id] && (
                            <div className={`p-2.5 rounded-md text-xs space-y-1.5 ${finalRecapResultMap[f.id].email_sent ? 'bg-emerald-50 border border-emerald-200 text-emerald-900' : 'bg-amber-50 border border-amber-200 text-amber-900'}`}>
                              <div className="flex items-center justify-between">
                                <span className="font-bold flex items-center gap-1">
                                  <i className={`fa-solid ${finalRecapResultMap[f.id].email_sent ? 'fa-circle-check text-emerald-600' : 'fa-triangle-exclamation text-amber-600'}`}></i>
                                  {finalRecapResultMap[f.id].email_sent ? 'Correo entregado vía Resend' : 'Recap Definitivo Registrado'}
                                </span>
                                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-white/80 border border-slate-200">
                                  {finalRecapResultMap[f.id].is_registered ? 'Usuario Registrado' : 'Invitado Deal Room'}
                                </span>
                              </div>
                              {finalRecapResultMap[f.id].email_error && (
                                <p className="text-[11px] text-amber-800 font-mono">{finalRecapResultMap[f.id].email_error}</p>
                              )}
                              {finalRecapResultMap[f.id].cta_url && (
                                <div className="flex items-center gap-2 pt-1">
                                  <input
                                    type="text"
                                    readOnly
                                    value={finalRecapResultMap[f.id].cta_url}
                                    className="flex-1 px-2 py-1 rounded bg-white border border-slate-300 text-[10px] font-mono text-slate-700 select-all"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      navigator.clipboard.writeText(finalRecapResultMap[f.id].cta_url);
                                      setCopiedFinalRecapMap((prev) => ({ ...prev, [f.id]: true }));
                                      setTimeout(() => setCopiedFinalRecapMap((prev) => ({ ...prev, [f.id]: false })), 2500);
                                    }}
                                    className="px-2.5 py-1 rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                                  >
                                    <i className={`fa-solid ${copiedFinalRecapMap[f.id] ? 'fa-check text-emerald-600' : 'fa-copy'}`}></i>
                                    <span>{copiedFinalRecapMap[f.id] ? '¡Copiado!' : 'Copiar Enlace Deal Room Cargador'}</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* BLOQUE: SOLICITUD DE PDA A CONSIGNATARIO + PDAS RECIBIDAS */}
                        {(() => {
                          let timelineEvents = [];
                          try {
                            timelineEvents = Array.isArray(f.timeline_events_json)
                              ? f.timeline_events_json
                              : (typeof f.timeline_events_json === 'string' ? JSON.parse(f.timeline_events_json || '[]') : []);
                          } catch (_) {}

                          const pdaQuotesReceived = timelineEvents.filter((ev) => ev.type === 'PDA_QUOTE_SUBMITTED');

                          return (
                            <div className="p-3 bg-white rounded-lg border border-blue-300 space-y-3 shadow-2xs">
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-blue-950 text-xs flex items-center gap-1.5">
                                  <i className="fa-solid fa-file-invoice-dollar text-blue-600"></i>
                                  Costes Portuarios y Solicitud de PDA (Consignatario)
                                </span>
                                {pdaQuotesReceived.length > 0 && (
                                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                                    {pdaQuotesReceived.length} PDA(s) Recibida(s)
                                  </span>
                                )}
                              </div>

                              {/* Formulario Ligero de Envío de Solicitud de PDA */}
                              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
                                <div>
                                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Puerto / Escala *</label>
                                  <select
                                    value={pdaInvitePortRoleMap[f.id] || 'POL'}
                                    onChange={(e) => setPdaInvitePortRoleMap({ ...pdaInvitePortRoleMap, [f.id]: e.target.value })}
                                    className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 text-xs text-slate-900 bg-slate-50 font-bold focus:ring-1 focus:ring-blue-500"
                                  >
                                    <option value="POL">POL: {f.load_port || 'Origen'}</option>
                                    <option value="POD">POD: {f.discharge_port || 'Destino'}</option>
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Nombre Agencia</label>
                                  <input
                                    type="text"
                                    value={pdaInviteAgencyNameMap[f.id] || ''}
                                    onChange={(e) => setPdaInviteAgencyNameMap({ ...pdaInviteAgencyNameMap, [f.id]: e.target.value })}
                                    placeholder="ej. Marítima Portuaria"
                                    className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 text-xs text-slate-900 focus:ring-1 focus:ring-blue-500"
                                  />
                                </div>
                                <div className="sm:col-span-2">
                                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Email Consignatario *</label>
                                  <input
                                    type="email"
                                    value={pdaInviteAgencyEmailMap[f.id] || ''}
                                    onChange={(e) => setPdaInviteAgencyEmailMap({ ...pdaInviteAgencyEmailMap, [f.id]: e.target.value })}
                                    placeholder="agencia@puerto.com"
                                    className="w-full px-2.5 py-1.5 rounded-md border border-slate-300 text-xs text-slate-900 focus:ring-1 focus:ring-blue-500"
                                  />
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                                <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(pdaInviteProtectMap[f.id])}
                                    onChange={(e) => setPdaInviteProtectMap({ ...pdaInviteProtectMap, [f.id]: e.target.checked })}
                                    className="rounded text-blue-600 focus:ring-blue-500 w-3.5 h-3.5"
                                  />
                                  <span className="text-[11px] font-medium text-slate-600">Proteger nominación de agencia en CP</span>
                                </label>

                                <button
                                  type="button"
                                  onClick={() => handleSendPdaInvite(f)}
                                  disabled={isSendingPdaInviteMap[f.id]}
                                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition shadow-2xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                >
                                  <i className={`fa-solid ${isSendingPdaInviteMap[f.id] ? 'fa-spinner fa-spin' : 'fa-paper-plane'}`}></i>
                                  <span>{isSendingPdaInviteMap[f.id] ? 'Enviando...' : 'Solicitar PDA (Consignatario)'}</span>
                                </button>
                              </div>

                              {/* Resultado del Envío de Solicitud de PDA */}
                              {pdaInviteResultMap[f.id] && (
                                <div className={`p-2.5 rounded-md text-xs space-y-1.5 ${pdaInviteResultMap[f.id].email_sent ? 'bg-emerald-50 border border-emerald-200 text-emerald-900' : 'bg-amber-50 border border-amber-200 text-amber-900'}`}>
                                  <div className="flex items-center justify-between">
                                    <span className="font-bold flex items-center gap-1">
                                      <i className={`fa-solid ${pdaInviteResultMap[f.id].email_sent ? 'fa-circle-check text-emerald-600' : 'fa-triangle-exclamation text-amber-600'}`}></i>
                                      {pdaInviteResultMap[f.id].email_sent ? 'Solicitud PDA enviada vía Resend' : 'Solicitud Registrada'}
                                    </span>
                                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-white/80 border border-slate-200">
                                      Token Activo
                                    </span>
                                  </div>
                                  {pdaInviteResultMap[f.id].email_error && (
                                    <p className="text-[11px] text-amber-800 font-mono">{pdaInviteResultMap[f.id].email_error}</p>
                                  )}
                                  {pdaInviteResultMap[f.id].pda_cta_url && (
                                    <div className="flex items-center gap-2 pt-1">
                                      <input
                                        type="text"
                                        readOnly
                                        value={pdaInviteResultMap[f.id].pda_cta_url}
                                        className="flex-1 px-2 py-1 rounded bg-white border border-slate-300 text-[10px] font-mono text-slate-700 select-all"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          navigator.clipboard.writeText(pdaInviteResultMap[f.id].pda_cta_url);
                                          setCopiedPdaInviteMap((prev) => ({ ...prev, [f.id]: true }));
                                          setTimeout(() => setCopiedPdaInviteMap((prev) => ({ ...prev, [f.id]: false })), 2500);
                                        }}
                                        className="px-2.5 py-1 rounded bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0"
                                      >
                                        <i className={`fa-solid ${copiedPdaInviteMap[f.id] ? 'fa-check text-emerald-600' : 'fa-copy'}`}></i>
                                        <span>{copiedPdaInviteMap[f.id] ? '¡Copiado!' : 'Copiar Enlace Solicitud PDA'}</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* LISTADO DE PDAS RECIBIDAS EN EL EXPEDIENTE */}
                              {pdaQuotesReceived.length > 0 && (
                                <div className="space-y-2 pt-1 border-t border-slate-200">
                                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                                    <i className="fa-solid fa-file-invoice text-emerald-600"></i>
                                    <span>Proformas de Escala Recibidas ({pdaQuotesReceived.length})</span>
                                  </span>
                                  <div className="grid grid-cols-1 gap-2">
                                    {pdaQuotesReceived.map((pda, idx) => (
                                      <div key={pda.submitted_at || idx} className="p-2.5 rounded-lg bg-emerald-50/60 border border-emerald-200 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                        <div className="space-y-0.5">
                                          <div className="flex items-center gap-2">
                                            <span className="font-bold text-slate-900">{pda.agency_name || 'Agencia'}</span>
                                            {pda.databridge_trust_rating != null && (
                                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                                ★ {Number(pda.databridge_trust_rating).toFixed(1)}/5
                                              </span>
                                            )}
                                            <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-blue-100 text-blue-800 uppercase">
                                              {pda.port_role}: {pda.port}
                                            </span>
                                            {pda.response_hours != null && (
                                              <span className="text-[10px] text-slate-500 font-mono">
                                                ⏱ {pda.response_hours}h resp.
                                              </span>
                                            )}
                                          </div>
                                          <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                                            <span>Email: <strong className="text-slate-800">{pda.agency_email}</strong></span>
                                            {pda.contact_phone && <span>Tel: <span className="font-mono">{pda.contact_phone}</span></span>}
                                            {pda.estimated_turnaround_days && <span>Días en muelle: <strong className="font-mono">{pda.estimated_turnaround_days} d</strong></span>}
                                          </div>
                                          {pda.notes && (
                                            <p className="text-[10px] text-slate-500 italic">Notas: {pda.notes}</p>
                                          )}
                                        </div>
                                        <div className="flex sm:flex-col items-end justify-between sm:justify-center shrink-0 gap-1 text-right">
                                          <span className="font-mono font-black text-emerald-800 text-sm">
                                            ${Number(pda.total_pda_usd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {pda.currency || 'USD'}
                                          </span>
                                          {pda.has_pdf && pda.pdf_data_url && (
                                            <a
                                              href={pda.pdf_data_url}
                                              download={pda.pdf_file_name || `PDA_${pda.agency_name || 'Agencia'}.pdf`}
                                              target="_blank"
                                              rel="noopener noreferrer"
                                              className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:text-blue-900 underline"
                                            >
                                              <i className="fa-solid fa-file-pdf text-red-600"></i>
                                              <span>{pda.pdf_file_name || 'Descargar Proforma'}</span>
                                            </a>
                                          )}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {!currentWorkflow ? (
                          <div className="p-3 bg-white rounded-lg border border-slate-200 text-center space-y-2 text-xs">
                            <p className="text-[11px] text-slate-600">
                              No hay expediente formal de Recap/CP activo aún para este fixture.
                            </p>
                            <button
                              type="button"
                              onClick={() => handleOpenBrokerDraftModal(f, null)}
                              data-solid-action="true" style={{ color: "#ffffff", backgroundColor: "#4f46e5", borderColor: "#4338ca" }} className="sc-btn-solid-indigo px-3 py-1.5 rounded-lg text-white font-bold text-xs transition shadow-2xs cursor-pointer inline-flex items-center gap-1.5"
                            >
                              <i className="fa-solid fa-plus text-[10px]"></i>
                              <span>Iniciar Borrador de Recap para Armador</span>
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-3 text-xs">
                            {/* PASO 1 -> 2: CHARTERER_DETAILS_SUBMITTED */}
                            {isStep1to2 && (
                              <div className="p-3 bg-amber-50/80 rounded-lg border border-amber-300 space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="font-bold text-amber-900 text-[11px] uppercase flex items-center gap-1">
                                    <i className="fa-solid fa-inbox text-amber-600"></i>
                                    Paso 1: Detalles Operativos del Cargador Recibidos
                                  </span>
                                  <span className="text-[9px] font-bold bg-amber-200 text-amber-900 px-1.5 py-0.2 rounded">
                                    Acción Requerida Bróker
                                  </span>
                                </div>
                                <div className="bg-white p-2.5 rounded border border-amber-200 text-[11px] text-slate-700 space-y-1">
                                  <p><strong>Cargador:</strong> {currentWorkflow.charterer_details_json?.companyName} ({currentWorkflow.charterer_details_json?.vatNumber || 'Sin NIF'})</p>
                                  <p><strong>Restricciones POL/POD:</strong> {currentWorkflow.charterer_details_json?.restrictions || 'Sin restricciones declaradas'}</p>
                                  <p><strong>Ritmos Solicitados:</strong> L: {currentWorkflow.charterer_details_json?.loadRate || '2500 MT/d'} / D: {currentWorkflow.charterer_details_json?.dischargeRate || '2000 MT/d'} {currentWorkflow.charterer_details_json?.freightTerms || 'FIOST'}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleOpenBrokerDraftModal(f, currentWorkflow)}
                                  data-solid-action="true" style={{ color: "#ffffff", backgroundColor: "#4338ca", borderColor: "#3730a3" }} className="sc-btn-solid-indigo w-full py-2 px-3 rounded-lg text-white font-bold text-xs transition shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                                >
                                  <i className="fa-solid fa-paper-plane text-xs"></i>
                                  <span>Enviar Borrador de Recap al Armador (Sistema)</span>
                                </button>
                              </div>
                            )}

                            {/* PASO 2 EN ESPERA: SENT_TO_OWNER_FOR_RECAP */}
                            {isStep2WaitingOwner && (
                              <div className="p-3 bg-blue-50 rounded-lg border border-blue-200 space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="font-bold text-blue-900 text-[11px] flex items-center gap-1">
                                    <i className="fa-solid fa-clock text-blue-600"></i>
                                    Paso 2: Borrador Transmitido al Armador
                                  </span>
                                  <span className="text-[9px] font-bold bg-blue-200 text-blue-900 px-1.5 py-0.2 rounded">
                                    En espera de Nominación
                                  </span>
                                </div>
                                <p className="text-[11px] text-blue-800">
                                  El armador ha recibido los términos del bróker. Está nominando buque formal y condiciones para el recap final.
                                </p>
                              </div>
                            )}

                            {/* PASO 3 -> 4: OWNER_RECAP_PROPOSED */}
                            {isStep3to4 && (
                              <div className="p-3 bg-purple-50 rounded-lg border border-purple-300 space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="font-bold text-purple-900 text-[11px] uppercase flex items-center gap-1">
                                    <i className="fa-solid fa-ship text-purple-700"></i>
                                    Paso 3: Propuesta & Buque Nominado por el Armador
                                  </span>
                                  <span className="text-[9px] font-bold bg-purple-200 text-purple-900 px-1.5 py-0.2 rounded">
                                    Nominación Recibida
                                  </span>
                                </div>
                                <div className="bg-white p-2.5 rounded border border-purple-200 text-[11px] text-slate-700 space-y-1">
                                  <p className="font-black text-indigo-900">
                                    Buque Nominado: {currentWorkflow.owner_proposal_json?.vesselName} (IMO {currentWorkflow.owner_proposal_json?.vesselImo || 'N/D'}) · {currentWorkflow.owner_proposal_json?.flag} · {currentWorkflow.owner_proposal_json?.dwt} MT DWT
                                  </p>
                                  <p><strong>Razón Social Armador:</strong> {currentWorkflow.owner_proposal_json?.ownerLegalName} ({currentWorkflow.owner_proposal_json?.ownerTaxId || 'N/D'})</p>
                                  <p><strong>P&I Club:</strong> {currentWorkflow.owner_proposal_json?.piClub || 'Auditado'}</p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleOpenBrokerConsolidateModal(f, currentWorkflow)}
                                  data-solid-action="true" style={{ color: "#ffffff", backgroundColor: "#7e22ce", borderColor: "#6b21a8" }} className="sc-btn-solid-purple w-full py-2 px-3 rounded-lg text-white font-bold text-xs transition shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                                >
                                  <i className="fa-solid fa-check-double text-xs"></i>
                                  <span>Enviar Fixture Recap Definitivo al Cargador</span>
                                </button>
                              </div>
                            )}

                            {/* PASO 4 EN ESPERA: FINAL_RECAP_SENT_TO_CHARTERER */}
                            {isStep4WaitingCharterer && (
                              <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className="font-bold text-amber-900 text-[11px] flex items-center gap-1">
                                    <i className="fa-solid fa-hourglass-half text-amber-600"></i>
                                    Paso 4: Fixture Recap Definitivo Enviado al Cargador
                                  </span>
                                  <span className="text-[9px] font-bold bg-amber-200 text-amber-900 px-1.5 py-0.2 rounded">
                                    Pendiente Aceptación
                                  </span>
                                </div>
                                <p className="text-[11px] text-amber-800">
                                  El cargador está revisando el Fixture Recap Definitivo con el buque {currentWorkflow.owner_proposal_json?.vesselName || 'nominado'}.
                                </p>
                              </div>
                            )}

                            {/* PASO 5 -> 6: RECAP ACEPTADO / CP EN VERIFICACIÓN */}
                            {isStep5to6 && (
                              <div className="p-3 bg-white rounded-lg border border-indigo-200 space-y-3">
                                <div className="flex items-center justify-between">
                                  <span className="font-bold text-indigo-900 text-[11px] uppercase flex items-center gap-1">
                                    <i className="fa-solid fa-file-contract text-indigo-600"></i>
                                    Paso 5 & 6: Redacción y Doble Verificación C/P
                                  </span>
                                  <span className="text-[9px] font-bold bg-indigo-100 text-indigo-800 px-1.5 py-0.2 rounded">
                                    Recap Aceptado OK
                                  </span>
                                </div>

                                {/* Botón principal al Editor */}
                                <button
                                  type="button"
                                  onClick={() => handleBrokerOpenEditor(currentWorkflow, f)}
                                  data-solid-action="true" style={{ color: "#ffffff", backgroundColor: "#2563eb", borderColor: "#1d4ed8" }} className="sc-btn-solid-blue w-full py-2.5 px-3 rounded-lg text-white font-black text-xs transition shadow-sm flex items-center justify-center gap-2 cursor-pointer"
                                >
                                  <i className="fa-solid fa-pen-ruler text-xs"></i>
                                  <span>Abrir y Redactar C/P en Editor GENCON 94</span>
                                </button>

                                {/* Tarjeta de Doble Verificación */}
                                <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
                                  <span className="text-[10px] uppercase font-bold text-slate-500 block">
                                    Tarjeta de Doble Verificación de Charter Party
                                  </span>
                                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                                    <div className={`p-2 rounded border ${
                                      ownerVerified
                                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                        : ownerRemarks
                                        ? 'bg-rose-50 border-rose-300 text-rose-900 animate-pulse'
                                        : 'bg-slate-100 border-slate-300 text-slate-600'
                                    }`}>
                                      <div className="flex items-center gap-1 font-bold">
                                        <i className={`fa-solid ${ownerVerified ? 'fa-check text-emerald-600' : ownerRemarks ? 'fa-triangle-exclamation text-rose-600' : 'fa-clock text-slate-400'}`}></i>
                                        <span>Armador: {ownerVerified ? 'Verificado' : ownerRemarks ? 'Ajustes Pedidos' : 'Pendiente'}</span>
                                      </div>
                                      {ownerRemarks && (
                                        <p className="text-[10px] mt-1 font-normal text-rose-800 italic">
                                          "{ownerRemarks}"
                                        </p>
                                      )}
                                    </div>

                                    <div className={`p-2 rounded border ${
                                      chartererVerified
                                        ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                        : chartererRemarks
                                        ? 'bg-rose-50 border-rose-300 text-rose-900 animate-pulse'
                                        : 'bg-slate-100 border-slate-300 text-slate-600'
                                    }`}>
                                      <div className="flex items-center gap-1 font-bold">
                                        <i className={`fa-solid ${chartererVerified ? 'fa-check text-emerald-600' : chartererRemarks ? 'fa-triangle-exclamation text-rose-600' : 'fa-clock text-slate-400'}`}></i>
                                        <span>Cargador: {chartererVerified ? 'Verificado' : chartererRemarks ? 'Ajustes Pedidos' : 'Pendiente'}</span>
                                      </div>
                                      {chartererRemarks && (
                                        <p className="text-[10px] mt-1 font-normal text-rose-800 italic">
                                          "{chartererRemarks}"
                                        </p>
                                      )}
                                    </div>
                                  </div>

                                  {(ownerRemarks || chartererRemarks) && (
                                    <p className="text-[10px] text-amber-800 bg-amber-50 p-2 rounded border border-amber-200">
                                      ⚠️ Una de las partes solicitó correcciones. Puedes pulsar "Abrir y Redactar C/P en Editor GENCON 94" para ajustar el contrato y reenviar versión.
                                    </p>
                                  )}
                                </div>

                                {/* Emisión Definitiva */}
                                <div className="pt-1 space-y-2">
                                  {(!ownerVerified || !chartererVerified) && (
                                    <label className="flex items-center gap-2 text-[10px] text-slate-600 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={forceIssueChecked}
                                        onChange={(e) => setForceIssueChecked(e.target.checked)}
                                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                      />
                                      <span>Confirmar emisión definitiva bajo responsabilidad de Bróker (force_issue)</span>
                                    </label>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => handleBrokerIssueFinalCpDirect(currentWorkflow)}
                                    disabled={isDispatchingWorkflow || (!ownerVerified || !chartererVerified ? !forceIssueChecked : false)}
                                    data-solid-action="true"
                                    style={{ color: '#ffffff', backgroundColor: ((ownerVerified && chartererVerified) || forceIssueChecked) ? '#059669' : '#94a3b8', borderColor: '#047857' }}
                                    className={`sc-btn-solid-emerald w-full py-2.5 px-3 rounded-lg font-black text-xs transition shadow-xs flex items-center justify-center gap-2 cursor-pointer ${
                                      (ownerVerified && chartererVerified) || forceIssueChecked
                                        ? '!bg-emerald-600 hover:!bg-emerald-700 !text-white'
                                        : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                                    }`}
                                  >
                                    <i className="fa-solid fa-certificate"></i>
                                    <span className="!text-white" style={{ color: '#ffffff' }}>Emitir Charter Party Definitiva (Sistema)</span>
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* PASO 7: CP_FINAL_ISSUED */}
                            {isStep7Final && (
                              <div className="p-3.5 bg-emerald-50 rounded-lg border border-emerald-300 space-y-2.5">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-1.5 font-black text-xs text-emerald-950 uppercase">
                                    <i className="fa-solid fa-circle-check text-emerald-600"></i>
                                    <span>FIXED · Charter Party Definitiva Emitida</span>
                                  </div>
                                  <span className="text-[10px] font-mono font-bold bg-emerald-200 text-emerald-900 px-2 py-0.5 rounded">
                                    {currentWorkflow.charter_party_number || 'C/P Sellada'}
                                  </span>
                                </div>
                                <p className="text-[11px] text-emerald-900 leading-tight">
                                  Póliza GENCON 1994 formalmente sellada y emitida bajo doble verificación legal. Operación cerrada.
                                </p>

                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRecapModalFixture(f);
                                      setBrokerCpViewModalOpen(true);
                                    }}
                                    className="flex-1 py-1.5 px-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                                  >
                                    <i className="fa-solid fa-file-pdf"></i>
                                    <span>Ver / Imprimir PDF</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDispatchEmailToParty(currentWorkflow.id, 'OWNER')}
                                    className="py-1.5 px-2 rounded-lg bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold text-xs transition flex items-center gap-1 cursor-pointer"
                                    title="Enviar copia formal de la C/P al Armador"
                                  >
                                    <i className="fa-regular fa-envelope"></i>
                                    <span>📧 Enviar C/P por Email al Armador</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDispatchEmailToParty(currentWorkflow.id, 'CHARTERER')}
                                    className="py-1.5 px-2 rounded-lg bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold text-xs transition flex items-center gap-1 cursor-pointer"
                                    title="Enviar copia formal de la C/P al Cargador"
                                  >
                                    <i className="fa-regular fa-envelope"></i>
                                    <span>📧 Enviar C/P por Email al Cargador</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                    </div>
                  </div>
                </div>
              </aside>
            );
          })()}
        </main>
      )}
      </div> {/* Fin WRAPPER SCROLLABLE VERTICAL DE CONTENIDO */}

      {/* =========================================================================
          MODAL: EXPEDIENTE TÉCNICO PRO (FOTOS Y ESTIBA H18)
          ========================================================================= */}
      {dossierModalOpen && dossierCargo && (() => {
        const isKycVerified = Boolean(
          (dossierCargo.kyc_status && dossierCargo.kyc_status !== 'UNVERIFIED' && dossierCargo.kyc_status !== 'PENDING') ||
          (dossierCargo.verification_status === 'VERIFIED') ||
          dossierCargo.is_kyc_verified
        );
        const hasRealPhotos = Boolean(
          (dossierCargo.has_photos || dossierCargo.hasPhotos) &&
          Array.isArray(dossierCargo.photos) &&
          dossierCargo.photos.length > 0
        );
        const hasRealH18 = Boolean(
          (dossierCargo.has_h18 || dossierCargo.hasH18) &&
          (dossierCargo.h18_plan || dossierCargo.h18_details || dossierCargo.stowage_plan_h18)
        );

        return (
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-20 pb-4 px-3"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDossierModalOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[calc(100vh-116px)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <header data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-gradient-to-r from-amber-50 to-slate-50 flex items-center justify-between w-full shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center text-sm shadow-2xs">
                  <i className="fa-solid fa-crown text-amber-700"></i>
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-black text-sm text-slate-900">Expediente Técnico de Carga</h3>
                    {isKycVerified ? (
                      <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-900 border border-emerald-300">
                        CARGADOR PRO · KYC Peritado OK
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-300">
                        CONSULTA DE CARGA · KYC PENDIENTE
                      </span>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-600 font-medium mt-0.5">
                    {isKycVerified
                      ? 'Inspección visual y plano Estiba H18 verificados en Bóveda Zero-Leak DataBridge'
                      : 'Expediente técnico registrado por el cargador en SeaCharter Core PRO'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDossierModalOpen(false)}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </header>

            <div className="p-6 overflow-y-auto flex-1 text-xs">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Columna Izquierda (lg:col-span-6): Parámetros de la Carga y Doble Ciego */}
                <div className="lg:col-span-6 space-y-4">
                  {/* Aviso Doble Ciego */}
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start gap-2.5 text-xs text-slate-700">
                    <i className="fa-solid fa-user-secret text-indigo-600 text-lg shrink-0 mt-0.5"></i>
                    <div>
                      <strong className="text-slate-900">Identidad del Cargador Confidencial (Doble Ciego):</strong> Toda la información técnica y fotográfica ha sido auditada sin revelar la identidad corporativa hasta confirmación de oferta firme.
                    </div>
                  </div>

                  {/* Tarjeta Independiente: Mandato / Prueba Documental del Cargador */}
                  {(() => {
                    const mandateProof = dossierCargo?.mandateProof || dossierCargo?.mandate_proof || buildSanitizedMandateProof({
                      cargoMandate: dossierCargo,
                      viewerRole: 'BROKER',
                      routeScope: dossierCargo,
                    });
                    const hasMandate = Boolean(mandateProof?.hasMandate);
                    const isValidated = mandateProof?.status === 'VERIFIED_BY_BROKER';

                    return (
                      <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3 shadow-2xs">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center text-xs">
                              <i className="fa-solid fa-file-contract"></i>
                            </div>
                            <div>
                              <h4 className="font-black text-xs text-slate-900 uppercase tracking-wide">
                                Mandato / Prueba Documental del Cargador
                              </h4>
                              <p className="text-[10px] text-slate-500 font-medium">
                                Custodia Zero-Leak en SeaCharter · Acreditación documental del cargador
                              </p>
                            </div>
                          </div>

                          <div>
                            {isValidated ? (
                              <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-900 border border-emerald-300 flex items-center gap-1">
                                <i className="fa-solid fa-stamp text-emerald-700 text-[9px]"></i>
                                <span>Validado para Armadores</span>
                              </span>
                            ) : hasMandate ? (
                              <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-900 border border-blue-300 flex items-center gap-1">
                                <i className="fa-solid fa-file-shield text-blue-700 text-[9px]"></i>
                                <span>Mandato Adjunto</span>
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-600 border border-slate-300">
                                Sin Mandato
                              </span>
                            )}
                          </div>
                        </div>

                        {hasMandate ? (
                          <div className="space-y-2.5">
                            <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 p-2.5 rounded-lg border border-slate-200/80">
                              <div>
                                <span className="text-slate-400 block font-semibold text-[10px] uppercase">Alcance Verificado:</span>
                                <span className="font-black text-slate-900 font-mono truncate block">
                                  {mandateProof.verifiedScope || `${dossierCargo?.polName || 'POL'} → ${dossierCargo?.podName || 'POD'} · ${Number(dossierCargo?.cargoQtyMt || 0).toLocaleString()} MT`}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block font-semibold text-[10px] uppercase">Hash Custodia (SHA-256):</span>
                                <span className="font-bold text-indigo-700 font-mono block">
                                  {mandateProof.custodyHash ? `sha256:${mandateProof.custodyHash}` : 'Custodia Activa'}
                                </span>
                              </div>
                              {mandateProof.uploadedAt && (
                                <div>
                                  <span className="text-slate-400 block font-semibold text-[10px] uppercase">Fecha de Carga:</span>
                                  <span className="font-bold text-slate-700 font-mono block">
                                    {new Date(mandateProof.uploadedAt).toLocaleString()}
                                  </span>
                                </div>
                              )}
                              <div>
                                <span className="text-slate-400 block font-semibold text-[10px] uppercase">Política de Desbloqueo:</span>
                                <span className="font-bold text-slate-700 block">
                                  Armadores: Recap Definitivo
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 flex-wrap pt-1">
                              <button
                                type="button"
                                onClick={() => handleDownloadBrokerMandate(dossierCargo)}
                                disabled={isDownloadingMandate}
                                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs transition flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50"
                              >
                                <i className="fa-solid fa-download text-[11px]"></i>
                                <span>Ver / Descargar Mandato Original</span>
                              </button>

                              {!isValidated && (
                                <button
                                  type="button"
                                  onClick={() => handleValidateMandateByBroker(dossierCargo)}
                                  disabled={isValidatingMandate}
                                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50"
                                >
                                  <i className="fa-solid fa-stamp text-[11px]"></i>
                                  <span>{isValidatingMandate ? 'Validando...' : 'Validar Mandato para Armadores'}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-slate-500 text-[11px]">
                            <p>El cargador no ha adjuntado prueba documental o mandato de carga a esta solicitud comercial.</p>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Parámetros de la Carga */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-500 block">Ruta Marítima</span>
                      <span className="font-black text-slate-900 text-xs mt-0.5 block truncate">
                        {dossierCargo.polName || 'POL'} &rarr; {dossierCargo.podName || 'POD'}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-500 block">Mercancía</span>
                      <span className="font-black text-slate-900 text-xs mt-0.5 block truncate">
                        {dossierCargo.cargoProduct || dossierCargo.cargoType || 'Granel'}
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-500 block">Tonelaje</span>
                      <span className="font-black text-indigo-800 font-mono text-xs mt-0.5 block">
                        {Number(dossierCargo.cargoQtyMt || dossierCargo.quantity_mt || 5000).toLocaleString()} MT
                      </span>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-[10px] uppercase font-bold text-slate-500 block">Ventana Laycan</span>
                      <span className="font-bold text-slate-700 text-xs mt-0.5 block truncate">
                        {dossierCargo.laydaysStartAt?.slice(0, 10) || dossierCargo.laycan_start?.slice(0, 10) || 'Prompt'}
                      </span>
                    </div>
                  </div>

                  {/* Especificaciones Técnicas */}
                  <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block">
                      Condiciones Operativas Solicitadas
                    </span>
                    <div className="grid grid-cols-2 gap-2 text-slate-700 text-[11px]">
                      <div>
                        <span className="text-slate-400 block font-semibold">Términos Flete:</span>
                        <span className="font-bold text-slate-900 font-mono">{dossierCargo.freightTerms || dossierCargo.freight_terms || 'FIOST'}</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block font-semibold">Ritmo Carga (POL):</span>
                        <span className="font-bold text-slate-900 font-mono">{dossierCargo.loadRateMtDay || dossierCargo.load_rate_mt_day || 2500} MT/d</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block font-semibold">Ritmo Descarga (POD):</span>
                        <span className="font-bold text-slate-900 font-mono">{dossierCargo.dischargeRateMtDay || dossierCargo.discharge_rate_mt_day || 2000} MT/d</span>
                      </div>
                      <div>
                        <span className="text-slate-400 block font-semibold">Factor de Estiba (SF):</span>
                        <span className="font-bold text-slate-900 font-mono">{dossierCargo.stowage_factor || dossierCargo.sf || 'Declarado en expediente'}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Columna Derecha (lg:col-span-6): Inspección Visual & Estiba H18 Real o Estado Sobrio */}
                <div className="lg:col-span-6 space-y-4">
                  {hasRealPhotos ? (
                    <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-black text-xs text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                          <i className="fa-solid fa-camera text-sky-600"></i>
                          <span>Inspección Visual de la Carga ({dossierCargo.photos.length} Fotos)</span>
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                          Adjuntos Reales
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {dossierCargo.photos.map((photo, idx) => (
                          <div key={idx} className="p-2 rounded-lg border border-slate-200 bg-slate-50">
                            {photo.url ? (
                              <img src={photo.url} alt={photo.label || `Foto #${idx + 1}`} className="w-full h-24 object-cover rounded mb-1" />
                            ) : (
                              <div className="w-full h-20 rounded bg-slate-200 flex items-center justify-center text-slate-400">
                                <i className="fa-solid fa-image text-2xl"></i>
                              </div>
                            )}
                            <p className="font-bold text-[10px] text-slate-800">{photo.label || `Foto #${idx + 1}`}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {hasRealH18 ? (
                    <div className="p-4 rounded-xl border border-slate-200 bg-white space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-black text-xs text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                          <i className="fa-solid fa-cubes-stacked text-indigo-600"></i>
                          <span>Certificación Técnica Estiba H18</span>
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                          Plano H18 Adjunto
                        </span>
                      </div>
                      <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-xs space-y-1">
                        <p><strong>Factor de Estiba:</strong> {dossierCargo.h18_plan?.sf || dossierCargo.stowage_factor || 'Validado'}</p>
                        <p><strong>Código IMSBC:</strong> {dossierCargo.h18_plan?.imsbc_code || 'Auditado'}</p>
                      </div>
                    </div>
                  ) : null}

                  {!hasRealPhotos && !hasRealH18 ? (
                    <div className="p-8 rounded-2xl border border-slate-200 bg-slate-50 text-center space-y-3 flex flex-col items-center justify-center min-h-[220px]">
                      <div className="w-12 h-12 rounded-full bg-slate-200 text-slate-500 flex items-center justify-center text-lg">
                        <i className="fa-solid fa-file-circle-question"></i>
                      </div>
                      <div className="space-y-1">
                        <h4 className="text-sm font-bold text-slate-800">
                          Sin inspección visual ni plano de estiba H18 adjuntos por el cargador
                        </h4>
                        <p className="text-xs text-slate-500 max-w-md mx-auto">
                          El cargador no ha subido fotografías de acopio en muelle ni cálculos de estiba certificados para este requerimiento.
                        </p>
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            <footer className="shrink-0 px-6 py-3.5 border-t border-slate-200 bg-slate-50/90 flex items-center justify-between">
              <span className="text-[10px] text-slate-500 font-medium">
                Expediente confidencial auditado en SeaCharter Core PRO
              </span>
              <button
                type="button"
                onClick={() => setDossierModalOpen(false)}
                className="px-4 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-800 text-white font-bold text-xs transition cursor-pointer"
              >
                Cerrar Expediente
              </button>
            </footer>
          </div>
        </div>
        );
      })()}

      {/* =========================================================================
          MODAL: OFERTA CIEGA VINCULADA AL ARMADOR (+ A PIPELINE)
          ========================================================================= */}
      {linkedBlindModalOpen && (
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-20 pb-4 px-3"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLinkedBlindModalOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[calc(100vh-116px)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <header data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-gradient-to-r from-amber-50 to-slate-50 flex items-center justify-between w-full shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center text-sm shadow-2xs">
                  <i className="fa-solid fa-user-secret text-amber-700"></i>
                </div>
                <div>
                  <h3 className="font-black text-sm text-slate-900">Solicitar Cotización al Armador (Doble Ciego)</h3>
                  <p className="text-[10px] text-amber-900 font-semibold">
                    Doble Ciego Activo: Identidad de armador y buque protegida ante el cargador
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLinkedBlindModalOpen(false)}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </header>

            <form onSubmit={handleSubmitLinkedBlindOffer} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="p-6 overflow-y-auto space-y-4 flex-1 min-h-0 text-xs">
              {/* Resumen de la Carga Activa */}
              {linkedBlindFormData.activeCargo && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-black text-slate-900">
                      {linkedBlindFormData.activeCargo.polName || 'POL'} &rarr; {linkedBlindFormData.activeCargo.podName || 'POD'}
                    </span>
                    <span className="font-mono font-bold text-sky-800">
                      {Number(linkedBlindFormData.activeCargo.cargoQtyMt || linkedBlindFormData.activeCargo.quantity_mt || 5000).toLocaleString()} MT
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 flex items-center justify-between">
                    <span>Mercancía: {linkedBlindFormData.activeCargo.cargoProduct || linkedBlindFormData.activeCargo.cargoType || 'Granel'}</span>
                    <span className="font-bold text-amber-900">
                      {linkedBlindFormData.activeCargo.shipper_plan_tier === 'pro'
                        ? 'CARGADOR PRO · PRIORITARIA'
                        : 'CARGADOR DIRECTO · KYC OK'}
                    </span>
                  </div>
                </div>
              )}

              {/* Armador y Buque Vinculados */}
              <div className="p-3 bg-indigo-50/50 border border-indigo-100 rounded-xl space-y-2">
                <div className="font-black text-[10px] uppercase tracking-wider text-indigo-900 flex items-center gap-1.5">
                  <i className="fa-solid fa-ship text-indigo-700"></i>
                  <span>Armador & Buque Vinculados (Protegidos)</span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                      Armador Seleccionado
                    </label>
                    <input
                      type="text"
                      value={linkedBlindFormData.ownerName}
                      onChange={(e) => setLinkedBlindFormData({ ...linkedBlindFormData, ownerName: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-bold text-slate-800"
                      required
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[10px] font-bold uppercase text-slate-600">
                        Nominación Buque
                      </label>
                      <label className="flex items-center gap-1 text-[10px] font-bold text-indigo-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={linkedBlindFormData.isTbn}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setLinkedBlindFormData({
                              ...linkedBlindFormData,
                              isTbn: checked,
                              vesselName: checked ? 'TBN' : (linkedBlindFormData.vesselName === 'TBN' ? '' : linkedBlindFormData.vesselName),
                              vesselImo: checked ? '' : linkedBlindFormData.vesselImo,
                            });
                          }}
                          className="rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                        <span>TBN (A Designar)</span>
                      </label>
                    </div>

                    <input
                      type="text"
                      disabled={linkedBlindFormData.isTbn}
                      placeholder={linkedBlindFormData.isTbn ? 'TBN (Buque a designar)' : 'Nombre del buque'}
                      value={linkedBlindFormData.isTbn ? 'TBN' : linkedBlindFormData.vesselName}
                      onChange={(e) => setLinkedBlindFormData({ ...linkedBlindFormData, vesselName: e.target.value })}
                      className={`w-full border rounded-lg p-2 text-xs font-mono font-bold ${
                        linkedBlindFormData.isTbn
                          ? 'bg-slate-100 text-slate-500 border-slate-200 cursor-not-allowed'
                          : 'bg-white text-slate-800 border-slate-300'
                      }`}
                    />
                  </div>
                </div>
              </div>

              {/* Flete Ofertado y Comisión */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Flete Ofertado ($/MT) *
                  </label>
                  <div className="relative">
                    <span className="absolute left-2.5 top-2 text-slate-400 font-bold">$</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      placeholder="ej. 24.50"
                      value={linkedBlindFormData.freightRateUsd}
                      onChange={(e) => setLinkedBlindFormData({ ...linkedBlindFormData, freightRateUsd: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 pl-6 text-xs font-mono font-bold text-slate-900 focus:bg-white focus:ring-1 focus:ring-sky-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Comisión del Bróker (%)
                  </label>
                  <div className="relative">
                    <input
                      type="number"
                      step="0.25"
                      min="0"
                      max="15"
                      value={linkedBlindFormData.commissionPct}
                      onChange={(e) => setLinkedBlindFormData({ ...linkedBlindFormData, commissionPct: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 pr-6 text-xs font-mono font-bold text-slate-900 focus:bg-white focus:ring-1 focus:ring-sky-500"
                    />
                    <span className="absolute right-2.5 top-2 text-slate-400 font-bold">%</span>
                  </div>
                </div>
              </div>

              {/* Cálculo Automático de Comisión USD */}
              {(() => {
                const qty = Number(linkedBlindFormData.activeCargo?.cargoQtyMt || linkedBlindFormData.activeCargo?.quantity_mt || 5000);
                const rate = Number(linkedBlindFormData.freightRateUsd) || 0;
                const pct = Number(linkedBlindFormData.commissionPct) || 1.25;
                const estUsd = qty * rate * (pct / 100);
                return (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between text-xs">
                    <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">
                      Comisión Bruta Estimada:
                    </span>
                    <span className="font-mono font-black text-emerald-800 text-sm">
                      ${estUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
                    </span>
                  </div>
                );
              })()}

              {/* Validez de Oferta */}
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  Validez de Oferta (Caducidad)
                </label>
                <div className="flex items-center gap-2">
                  {[24, 48, 72].map((hours) => (
                    <button
                      key={hours}
                      type="button"
                      onClick={() => setLinkedBlindFormData({ ...linkedBlindFormData, validityHours: hours })}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${
                        Number(linkedBlindFormData.validityHours) === hours
                          ? 'bg-amber-100 text-amber-900 border-amber-400 font-black shadow-2xs'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {hours} Horas
                    </button>
                  ))}
                </div>
              </div>

              </div>

              <footer className="shrink-0 border-t border-slate-200 bg-slate-50/90 px-6 py-3.5 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setLinkedBlindModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg text-slate-600 hover:bg-slate-100 text-xs font-bold transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isLoadingFixtures}
                  className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-black text-xs transition shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <i className="fa-solid fa-paper-plane text-[11px]"></i>
                  <span>Solicitar Cotización al Armador</span>
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: IDENTIFICARME Y DESBLOQUEAR (NDA CONFIRMATION)
          ========================================================================= */}
      {unlockNdaModalOpen && unlockNdaFixture && (
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-16 pb-4 px-3"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setUnlockNdaModalOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <header data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between w-full shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-sm shadow-2xs">
                  <i className="fa-solid fa-lock-open"></i>
                </div>
                <div>
                  <h3 className="font-black text-sm text-slate-900">Identificación y Acuerdo NDA</h3>
                  <p className="text-[10px] text-slate-500 font-medium">
                    Fixture #{unlockNdaFixture.id} · {unlockNdaFixture.load_port} &rarr; {unlockNdaFixture.discharge_port}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setUnlockNdaModalOpen(false)}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </header>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleIdentifyAndUnlock(unlockNdaFixture, unlockNdaForm);
              }}
              className="p-5 space-y-4 text-xs"
            >
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-emerald-900 text-xs leading-relaxed space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-emerald-800">
                  <i className="fa-solid fa-shield-halved text-xs"></i>
                  <span>Protocolo de Confidencialidad (NDA)</span>
                </div>
                <p className="text-[11px] text-emerald-800">
                  Al confirmar la identificación, sus datos profesionales serán comunicados al cargador para avanzar a fase <strong>En Subs</strong> y emitir el Recap. Se desvelarán los contactos mutuos bajo estricto acuerdo NDA.
                </p>
              </div>

              {unlockNdaError && (
                <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 text-xs font-semibold flex items-center gap-2">
                  <i className="fa-solid fa-circle-exclamation text-rose-600"></i>
                  <span>{unlockNdaError}</span>
                </div>
              )}

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Empresa / Mesa Bróker *
                  </label>
                  <input
                    type="text"
                    required
                    value={unlockNdaForm.broker_name}
                    onChange={(e) => setUnlockNdaForm({ ...unlockNdaForm, broker_name: e.target.value })}
                    placeholder="ej. Atlantic Chartering Desk S.L."
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Persona de Contacto
                  </label>
                  <input
                    type="text"
                    value={unlockNdaForm.broker_contact_name}
                    onChange={(e) => setUnlockNdaForm({ ...unlockNdaForm, broker_contact_name: e.target.value })}
                    placeholder="ej. Juan Pérez (Opcional)"
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Email Corporativo *
                  </label>
                  <input
                    type="email"
                    required
                    value={unlockNdaForm.broker_email}
                    onChange={(e) => setUnlockNdaForm({ ...unlockNdaForm, broker_email: e.target.value })}
                    placeholder="ej. chartering@empresa.com"
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:bg-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Teléfono
                  </label>
                  <input
                    type="tel"
                    value={unlockNdaForm.broker_phone}
                    onChange={(e) => setUnlockNdaForm({ ...unlockNdaForm, broker_phone: e.target.value })}
                    placeholder="ej. +34 912 34 56 78 (Opcional)"
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-xs text-slate-900 focus:ring-2 focus:ring-emerald-500 focus:bg-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setUnlockNdaModalOpen(false)}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isLoadingFixtures}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <i className="fa-solid fa-lock-open text-xs"></i>
                  <span>Aceptar NDA y Desvelar</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: REVISAR OFERTA / BUQUE ANTES DE DESBLOQUEAR
          ========================================================================= */}
      {reviewVesselModalOpen && reviewVesselFixture && (
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-20 pb-4 px-3"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setReviewVesselModalOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-[95vw] max-w-7xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            style={{ maxHeight: '92vh' }}
          >
            <header data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between w-full shrink-0">
              <div className="flex items-center gap-2">
                <i className="fa-solid fa-ship text-indigo-700"></i>
                <div>
                  <h3 className="font-black text-sm text-slate-900">Revisar Oferta y Buque Vinculado</h3>
                  <p className="text-[10px] text-slate-500 font-medium">
                    Fixture #{reviewVesselFixture.id} · {reviewVesselFixture.load_port} &rarr; {reviewVesselFixture.discharge_port}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReviewVesselModalOpen(false)}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </header>

            <form onSubmit={handleSaveReviewVessel} className="p-5 overflow-y-auto space-y-3.5 flex-1 text-xs">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  Armador Vinculado
                </label>
                <input
                  type="text"
                  value={reviewVesselFormData.ownerName}
                  onChange={(e) => setReviewVesselFormData({ ...reviewVesselFormData, ownerName: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold"
                  required
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[10px] font-bold uppercase text-slate-600">
                    Nominación Buque
                  </label>
                  <label className="flex items-center gap-1 text-[10px] font-bold text-indigo-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={reviewVesselFormData.isTbn}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setReviewVesselFormData({
                          ...reviewVesselFormData,
                          isTbn: checked,
                          vesselName: checked ? 'TBN' : (reviewVesselFormData.vesselName === 'TBN' ? '' : reviewVesselFormData.vesselName),
                          vesselImo: checked ? '' : reviewVesselFormData.vesselImo,
                        });
                      }}
                      className="rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                    />
                    <span>TBN (A Designar)</span>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    disabled={reviewVesselFormData.isTbn}
                    placeholder={reviewVesselFormData.isTbn ? 'TBN' : 'Nombre del buque'}
                    value={reviewVesselFormData.isTbn ? 'TBN' : reviewVesselFormData.vesselName}
                    onChange={(e) => setReviewVesselFormData({ ...reviewVesselFormData, vesselName: e.target.value })}
                    className={`w-full border rounded-lg p-2 text-xs font-mono font-bold ${
                      reviewVesselFormData.isTbn
                        ? 'bg-slate-100 text-slate-500 border-slate-200 cursor-not-allowed'
                        : 'bg-white text-slate-800 border-slate-300'
                    }`}
                  />
                  <input
                    type="text"
                    disabled={reviewVesselFormData.isTbn}
                    placeholder="IMO (opcional)"
                    value={reviewVesselFormData.isTbn ? '' : reviewVesselFormData.vesselImo}
                    onChange={(e) => setReviewVesselFormData({ ...reviewVesselFormData, vesselImo: e.target.value })}
                    className={`w-full border rounded-lg p-2 text-xs font-mono ${
                      reviewVesselFormData.isTbn
                        ? 'bg-slate-100 text-slate-500 border-slate-200 cursor-not-allowed'
                        : 'bg-white text-slate-800 border-slate-300'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Flete Ofertado ($/MT)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={reviewVesselFormData.freightRateUsd}
                    onChange={(e) => setReviewVesselFormData({ ...reviewVesselFormData, freightRateUsd: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Comisión (%)
                  </label>
                  <input
                    type="number"
                    step="0.25"
                    min="0"
                    max="15"
                    value={reviewVesselFormData.commissionPct}
                    onChange={(e) => setReviewVesselFormData({ ...reviewVesselFormData, commissionPct: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setReviewVesselModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-slate-600 hover:bg-slate-100 text-xs font-bold transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isLoadingFixtures}
                  className="px-4 py-2 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold text-xs transition shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <i className="fa-solid fa-check text-[11px]"></i>
                  <span>Guardar Cambios</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: AÑADIR FIXTURE AL PIPELINE (+ A PIPELINE)
          ========================================================================= */}
      {pipelineModalOpen && (
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-20 pb-4 px-3"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPipelineModalOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[calc(100vh-116px)] max-h-[calc(100vh-7rem)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <header data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between w-full shrink-0">
              <div className="flex items-center gap-2">
                <i className="fa-solid fa-plus text-sky-700"></i>
                <h3 className="font-black text-sm text-slate-900">Añadir Operación a Pipeline</h3>
              </div>
              <button
                type="button"
                onClick={() => setPipelineModalOpen(false)}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </header>

            <form onSubmit={handleSubmitPipelineForm} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="p-6 overflow-y-auto space-y-4 flex-1 min-h-0 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Contraparte (Armador / Fletador) *
                  </label>
                  <input
                    type="text"
                    required
                    value={pipelineFormData.counterparty_name}
                    onChange={(e) =>
                      setPipelineFormData({ ...pipelineFormData, counterparty_name: e.target.value })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Email de Contacto
                  </label>
                  <input
                    type="email"
                    value={pipelineFormData.counterparty_email}
                    onChange={(e) =>
                      setPipelineFormData({ ...pipelineFormData, counterparty_email: e.target.value })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Puerto de Carga (POL) *
                  </label>
                  <input
                    type="text"
                    required
                    value={pipelineFormData.load_port}
                    onChange={(e) => setPipelineFormData({ ...pipelineFormData, load_port: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Puerto de Descarga (POD) *
                  </label>
                  <input
                    type="text"
                    required
                    value={pipelineFormData.discharge_port}
                    onChange={(e) =>
                      setPipelineFormData({ ...pipelineFormData, discharge_port: e.target.value })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Tipo de Carga
                  </label>
                  <input
                    type="text"
                    value={pipelineFormData.cargo_type}
                    onChange={(e) => setPipelineFormData({ ...pipelineFormData, cargo_type: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Cantidad (MT)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={pipelineFormData.quantity_mt}
                    onChange={(e) =>
                      setPipelineFormData({ ...pipelineFormData, quantity_mt: Number(e.target.value) })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Buque (Nombre o TBN)
                  </label>
                  <input
                    type="text"
                    placeholder="TBN"
                    value={pipelineFormData.vessel_name}
                    onChange={(e) => setPipelineFormData({ ...pipelineFormData, vessel_name: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs"
                  />
                </div>
              </div>

              {/* Ritmos y Laytime POL / POD */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <label className="block text-[9px] font-bold uppercase text-slate-600 mb-1 whitespace-nowrap">
                    Ritmo Carga (MT/d)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="ej. 2500"
                    value={pipelineFormData.load_rate_mt_day ?? ''}
                    onChange={(e) =>
                      setPipelineFormData({
                        ...pipelineFormData,
                        load_rate_mt_day: e.target.value !== '' ? Number(e.target.value) : ''
                      })
                    }
                    className="w-full h-8 bg-white border border-slate-300 rounded-lg px-2 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase text-slate-600 mb-1 whitespace-nowrap">
                    Laytime POL
                  </label>
                  <select
                    value={pipelineFormData.laytime_pol || 'SHINC'}
                    onChange={(e) =>
                      setPipelineFormData({ ...pipelineFormData, laytime_pol: e.target.value })
                    }
                    className="w-full h-8 bg-white border border-slate-300 rounded-lg px-2 text-xs font-bold"
                  >
                    {LAYTIME_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase text-slate-600 mb-1 whitespace-nowrap">
                    Ritmo Desc. (MT/d)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="ej. 3000"
                    value={pipelineFormData.discharge_rate_mt_day ?? ''}
                    onChange={(e) =>
                      setPipelineFormData({
                        ...pipelineFormData,
                        discharge_rate_mt_day: e.target.value !== '' ? Number(e.target.value) : ''
                      })
                    }
                    className="w-full h-8 bg-white border border-slate-300 rounded-lg px-2 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase text-slate-600 mb-1 whitespace-nowrap">
                    Laytime POD
                  </label>
                  <select
                    value={pipelineFormData.laytime_pod || 'SHINC'}
                    onChange={(e) =>
                      setPipelineFormData({ ...pipelineFormData, laytime_pod: e.target.value })
                    }
                    className="w-full h-8 bg-white border border-slate-300 rounded-lg px-2 text-xs font-bold"
                  >
                    {LAYTIME_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Flete / Tarifa (USD)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={pipelineFormData.freight_rate_usd}
                    onChange={(e) =>
                      setPipelineFormData({
                        ...pipelineFormData,
                        freight_rate_usd: e.target.value === '' ? '' : Number(e.target.value),
                      })
                    }
                    placeholder="Ideas invited"
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold font-mono"
                  />
                  {(() => {
                    const { breakEven: calcBreakEven, suggestedOwnerFreight, suggestedFreight: calcSuggestedFreight } = getActiveEstimationRates();
                    const ownerRate = suggestedOwnerFreight || calcSuggestedFreight;
                    const currentFreight = Number(pipelineFormData.freight_rate_usd);
                    const isBelowBreakEven = pipelineFormData.rate_basis === 'PER_MT' && currentFreight > 0 && calcBreakEven > 0 && currentFreight < calcBreakEven;
                    return (
                      <>
                        {(calcBreakEven > 0 || ownerRate > 0) && (
                          <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                            {calcBreakEven > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPipelineFormData({
                                    ...pipelineFormData,
                                    freight_rate_usd: Number(calcBreakEven.toFixed(2)),
                                  })
                                }
                                className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 transition cursor-pointer"
                              >
                                Usar Break-even (${Number(calcBreakEven).toFixed(2)})
                              </button>
                            )}
                            {ownerRate > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPipelineFormData({
                                    ...pipelineFormData,
                                    freight_rate_usd: Number(ownerRate.toFixed(2)),
                                  })
                                }
                                className="px-2 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition cursor-pointer"
                              >
                                Usar Sug. Armador (${Number(ownerRate).toFixed(2)})
                              </button>
                            )}
                          </div>
                        )}
                        {isBelowBreakEven && (
                          <div className="mt-1.5 px-2 py-1 rounded bg-amber-50 border border-amber-300 text-amber-800 text-[10px] font-medium leading-tight">
                            ⚠️ Por debajo del break-even calculado (${Number(calcBreakEven).toFixed(2)}/MT) · Diferencia: -${(calcBreakEven - currentFreight).toFixed(2)}/MT
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Base de Tarifa
                  </label>
                  <select
                    value={pipelineFormData.rate_basis}
                    onChange={(e) => setPipelineFormData({ ...pipelineFormData, rate_basis: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold"
                  >
                    <option value="PER_MT">PER_MT (Por Tonelada)</option>
                    <option value="LUMPSUM">LUMPSUM (Suma Global)</option>
                    <option value="TCE_DAY">TCE_DAY (Diario)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-sky-800 mb-1">
                    Comisión Broker (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={pipelineFormData.commission_pct}
                    onChange={(e) =>
                      setPipelineFormData({ ...pipelineFormData, commission_pct: Number(e.target.value) })
                    }
                    className="w-full bg-sky-50 border border-sky-300 rounded-lg p-2 text-xs font-bold font-mono text-sky-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Fase Inicial
                  </label>
                  <select
                    value={pipelineFormData.status}
                    onChange={(e) => setPipelineFormData({ ...pipelineFormData, status: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold"
                  >
                    {FIXTURE_STATUSES.filter((s) => s.id !== 'ALL' && s.id !== 'ARCHIVED').map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Expiración de Oferta
                  </label>
                  <input
                    type="datetime-local"
                    value={pipelineFormData.offer_expires_at}
                    onChange={(e) =>
                      setPipelineFormData({ ...pipelineFormData, offer_expires_at: e.target.value })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-1.5 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="flex items-center gap-2 cursor-pointer p-2 rounded-lg bg-slate-50 border border-slate-200">
                  <input
                    type="checkbox"
                    checked={pipelineFormData.is_blind_offer}
                    onChange={(e) =>
                      setPipelineFormData({ ...pipelineFormData, is_blind_offer: e.target.checked })
                    }
                    className="w-4 h-4 text-sky-600 rounded"
                  />
                  <div>
                    <span className="font-bold text-xs text-slate-800">
                      Oferta Blind (Ocultar identidad del cargador)
                    </span>
                    <p className="text-[10px] text-slate-500">
                      Protege la identidad del cliente principal ante armadores durante la fase de indicación.
                    </p>
                  </div>
                </label>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  Notas de Negociación
                </label>
                <textarea
                  rows={2}
                  value={pipelineFormData.notes}
                  onChange={(e) => setPipelineFormData({ ...pipelineFormData, notes: e.target.value })}
                  placeholder="Observaciones de flete, restricciones de calado, etc."
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs"
                />
              </div>

              </div>

              <footer className="shrink-0 border-t border-slate-200 bg-slate-50/90 px-6 py-3.5 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setPipelineModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold transition shadow-xs cursor-pointer"
                >
                  Guardar Fixture en Neon
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: EDICIÓN RÁPIDA DE FIXTURE
          ========================================================================= */}
      {editFixtureModalOpen && editingFixture && (
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-20 pb-4 px-3"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditFixtureModalOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[calc(100vh-116px)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <header data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between w-full shrink-0">
              <div>
                <h3 className="font-black text-sm text-slate-900">
                  Editar Fixture #{editingFixture.id}
                </h3>
                <p className="text-[10px] text-slate-500">
                  {editingFixture.load_port} &rarr; {editingFixture.discharge_port} ({editingFixture.counterparty_name})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditFixtureModalOpen(false)}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </header>

            <form onSubmit={handleSubmitEditFixture} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="p-6 overflow-y-auto space-y-4 flex-1 min-h-0 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Fase / Estado
                  </label>
                  <select
                    value={editingFixture.status}
                    onChange={(e) => setEditingFixture({ ...editingFixture, status: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold"
                  >
                    {FIXTURE_STATUSES.filter((s) => s.id !== 'ALL' && s.id !== 'ARCHIVED').map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Buque Asignado
                  </label>
                  <input
                    type="text"
                    value={editingFixture.vessel_name || ''}
                    onChange={(e) => setEditingFixture({ ...editingFixture, vessel_name: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Cantidad (MT)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={editingFixture.quantity_mt}
                    onChange={(e) =>
                      setEditingFixture({ ...editingFixture, quantity_mt: Number(e.target.value) })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Tarifa Flete (USD)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editingFixture.freight_rate_usd}
                    onChange={(e) =>
                      setEditingFixture({ ...editingFixture, freight_rate_usd: Number(e.target.value) })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold font-mono text-sky-800"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    % Comisión
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={editingFixture.commission_pct}
                    onChange={(e) =>
                      setEditingFixture({ ...editingFixture, commission_pct: Number(e.target.value) })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold font-mono text-indigo-800"
                  />
                </div>
              </div>

              {/* Ritmos y Laytime POL / POD */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <label className="block text-[9px] font-bold uppercase text-slate-600 mb-1 whitespace-nowrap">
                    Ritmo Carga (MT/d)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="ej. 2500"
                    value={editingFixture.load_rate_mt_day ?? ''}
                    onChange={(e) =>
                      setEditingFixture({
                        ...editingFixture,
                        load_rate_mt_day: e.target.value !== '' ? Number(e.target.value) : ''
                      })
                    }
                    className="w-full h-8 bg-white border border-slate-300 rounded-lg px-2 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase text-slate-600 mb-1 whitespace-nowrap">
                    Laytime POL
                  </label>
                  <select
                    value={editingFixture.laytime_pol || 'SHINC'}
                    onChange={(e) =>
                      setEditingFixture({ ...editingFixture, laytime_pol: e.target.value })
                    }
                    className="w-full h-8 bg-white border border-slate-300 rounded-lg px-2 text-xs font-bold"
                  >
                    {LAYTIME_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase text-slate-600 mb-1 whitespace-nowrap">
                    Ritmo Desc. (MT/d)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="ej. 3000"
                    value={editingFixture.discharge_rate_mt_day ?? ''}
                    onChange={(e) =>
                      setEditingFixture({
                        ...editingFixture,
                        discharge_rate_mt_day: e.target.value !== '' ? Number(e.target.value) : ''
                      })
                    }
                    className="w-full h-8 bg-white border border-slate-300 rounded-lg px-2 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase text-slate-600 mb-1 whitespace-nowrap">
                    Laytime POD
                  </label>
                  <select
                    value={editingFixture.laytime_pod || 'SHINC'}
                    onChange={(e) =>
                      setEditingFixture({ ...editingFixture, laytime_pod: e.target.value })
                    }
                    className="w-full h-8 bg-white border border-slate-300 rounded-lg px-2 text-xs font-bold"
                  >
                    {LAYTIME_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
              </div>

              {Number(editingFixture.quantity_mt) > 0 &&
               Number(editingFixture.load_rate_mt_day) > 0 &&
               Number(editingFixture.discharge_rate_mt_day) > 0 && (() => {
                const qty = Number(editingFixture.quantity_mt);
                const lRate = Number(editingFixture.load_rate_mt_day);
                const dRate = Number(editingFixture.discharge_rate_mt_day);
                const loadDays = qty / lRate;
                const dischDays = qty / dRate;
                const totalDays = loadDays + dischDays;
                return (
                  <div className="p-2 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] text-indigo-900 flex items-center justify-between">
                    <span>
                      <strong>Plancha ref:</strong> {loadDays.toFixed(2)}d POL + {dischDays.toFixed(2)}d POD = <strong>{totalDays.toFixed(2)}d</strong> ({(totalDays * 24).toFixed(1)}h)
                    </span>
                    <span className="text-[10px] text-indigo-600 font-semibold">Cálculo oficial vía Cerebro IA</span>
                  </div>
                );
              })()}

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  Expiración de Oferta
                </label>
                <input
                  type="datetime-local"
                  value={editingFixture.offer_expires_at}
                  onChange={(e) => setEditingFixture({ ...editingFixture, offer_expires_at: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-1.5 text-xs"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  Notas de Seguimiento
                </label>
                <textarea
                  rows={3}
                  value={editingFixture.notes || ''}
                  onChange={(e) => setEditingFixture({ ...editingFixture, notes: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs"
                />
              </div>

              </div>

              <footer className="shrink-0 border-t border-slate-200 bg-slate-50/90 px-6 py-3.5 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditFixtureModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold transition shadow-xs cursor-pointer"
                >
                  Guardar Cambios
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: NUEVA / EDITAR ORDEN PRIVADA (COLUMNA 1)
          ========================================================================= */}
      {brokerOrderModalOpen && (
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-20 pb-4 px-3"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setBrokerOrderModalOpen(false);
              setPolSuggestions([]);
              setPodSuggestions([]);
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[calc(100vh-116px)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <header data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between w-full shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-md bg-indigo-700 text-white flex items-center justify-center text-xs font-bold">
                  <i className="fa-solid fa-file-signature"></i>
                </div>
                <h3 className="font-black text-sm text-slate-900">
                  {isEditingBrokerOrder ? 'Editar Orden Privada' : 'Nueva Orden Privada de Carga'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setBrokerOrderModalOpen(false);
                  setPolSuggestions([]);
                  setPodSuggestions([]);
                }}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </header>

            <form onSubmit={handleSubmitBrokerOrder} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-4 text-xs">
              {/* Fila 1: POL y País POL */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2 relative">
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Puerto de Carga (POL) *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="ej. Arzew, Valencia, Santos..."
                    value={brokerOrderFormData.polName}
                    onChange={(e) => handlePolChange(e.target.value)}
                    onBlur={handlePolBlur}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold"
                  />
                  {polSuggestions.length > 0 && (
                    <div className="absolute top-full left-0 right-0 z-30 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg max-h-40 overflow-y-auto py-1 text-xs">
                      {polSuggestions.map((s, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onMouseDown={() => handleSelectPolSuggestion(s)}
                          className="w-full text-left px-3 py-1.5 hover:bg-sky-50 flex items-center justify-between text-slate-800 cursor-pointer"
                        >
                          <span className="font-semibold">{s.name}</span>
                          <span className="font-mono text-[10px] font-bold text-sky-700 bg-sky-100 px-1.5 py-0.5 rounded">
                            {s.countryCode}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    País POL (ISO)
                  </label>
                  <input
                    type="text"
                    maxLength={2}
                    placeholder="DZ"
                    value={brokerOrderFormData.polCountry}
                    onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, polCountry: e.target.value.toUpperCase() })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold uppercase"
                  />
                </div>
              </div>

              {/* Fila 2: POD y País POD */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="col-span-2 relative">
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Puerto de Descarga (POD) *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="ej. Rotterdam, Barcelona, Dakar..."
                    value={brokerOrderFormData.podName}
                    onChange={(e) => handlePodChange(e.target.value)}
                    onBlur={handlePodBlur}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold"
                  />
                  {podSuggestions.length > 0 && (
                    <div className="absolute top-full left-0 right-0 z-30 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg max-h-40 overflow-y-auto py-1 text-xs">
                      {podSuggestions.map((s, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onMouseDown={() => handleSelectPodSuggestion(s)}
                          className="w-full text-left px-3 py-1.5 hover:bg-sky-50 flex items-center justify-between text-slate-800 cursor-pointer"
                        >
                          <span className="font-semibold">{s.name}</span>
                          <span className="font-mono text-[10px] font-bold text-sky-700 bg-sky-100 px-1.5 py-0.5 rounded">
                            {s.countryCode}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    País POD (ISO)
                  </label>
                  <input
                    type="text"
                    maxLength={2}
                    placeholder="ES"
                    value={brokerOrderFormData.podCountry}
                    onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, podCountry: e.target.value.toUpperCase() })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold uppercase"
                  />
                </div>
              </div>

              {/* Fila 3: Corredor y Producto */}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Corredor Marítimo
                  </label>
                  <select
                    value={brokerOrderFormData.corridor}
                    onChange={(e) => {
                      setBrokerOrderFormData({ ...brokerOrderFormData, corridor: e.target.value });
                      setCorridorManuallySet(true);
                    }}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold"
                  >
                    <option value="MED">Mediterráneo (MED)</option>
                    <option value="WEST_AFRICA">África Occidental (WEST_AFRICA)</option>
                    <option value="NORTH_EUROPE">Norte de Europa (NORTH_EUROPE)</option>
                    <option value="AMERICAS">Américas (AMERICAS)</option>
                    <option value="ASIA_ME">Asia & Oriente Medio (ASIA_ME)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Producto / Carga
                  </label>
                  <input
                    type="text"
                    placeholder="ej. Trigo a granel, Clinker, Fertilizantes..."
                    value={brokerOrderFormData.cargoProduct}
                    onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, cargoProduct: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-semibold"
                  />
                </div>
              </div>

              {/* Fila 4: Cantidad MT, Laydays Start y Cancelling */}
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Cantidad (MT)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="5000"
                    value={brokerOrderFormData.cargoQtyMt}
                    onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, cargoQtyMt: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Laydays Inicio
                  </label>
                  <input
                    type="date"
                    value={brokerOrderFormData.laydaysStartAt}
                    onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, laydaysStartAt: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Cancelling
                  </label>
                  <input
                    type="date"
                    value={brokerOrderFormData.cancellingAt}
                    onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, cancellingAt: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs"
                  />
                </div>
              </div>

              {/* Fila 5: Términos, Target Flete y % Comisión */}
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Términos de Carga
                  </label>
                  <input
                    type="text"
                    placeholder="FIOS BSS 1/1"
                    value={brokerOrderFormData.loadingTerms}
                    onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, loadingTerms: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Target Flete (USD/MT)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="25.00"
                    value={brokerOrderFormData.freightTarget}
                    onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, freightTarget: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold text-sky-800"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-indigo-800 mb-1">
                    % Comisión
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="1.25"
                    value={brokerOrderFormData.commissionPct}
                    onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, commissionPct: e.target.value })}
                    className="w-full bg-indigo-50 border border-indigo-300 rounded-lg p-2 text-xs font-mono font-bold text-indigo-900"
                  />
                </div>
              </div>

              {/* Fila Ritmos y Laytime POL / POD */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div>
                  <label className="block text-[9px] font-bold uppercase text-slate-600 mb-1 whitespace-nowrap">
                    Ritmo Carga (MT/d)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="ej. 2500"
                    value={brokerOrderFormData.loadRateMtDay}
                    onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, loadRateMtDay: e.target.value })}
                    className="w-full h-8 bg-white border border-slate-300 rounded-lg px-2 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase text-slate-600 mb-1 whitespace-nowrap">
                    Laytime POL
                  </label>
                  <select
                    value={brokerOrderFormData.laytimePol || 'SHINC'}
                    onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, laytimePol: e.target.value })}
                    className="w-full h-8 bg-white border border-slate-300 rounded-lg px-2 text-xs font-bold"
                  >
                    {LAYTIME_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase text-slate-600 mb-1 whitespace-nowrap">
                    Ritmo Desc. (MT/d)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="ej. 3000"
                    value={brokerOrderFormData.dischargeRateMtDay}
                    onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, dischargeRateMtDay: e.target.value })}
                    className="w-full h-8 bg-white border border-slate-300 rounded-lg px-2 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[9px] font-bold uppercase text-slate-600 mb-1 whitespace-nowrap">
                    Laytime POD
                  </label>
                  <select
                    value={brokerOrderFormData.laytimePod || 'SHINC'}
                    onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, laytimePod: e.target.value })}
                    className="w-full h-8 bg-white border border-slate-300 rounded-lg px-2 text-xs font-bold"
                  >
                    {LAYTIME_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Banda de referencia rápida de plancha */}
              {Number(brokerOrderFormData.cargoQtyMt) > 0 &&
               Number(brokerOrderFormData.loadRateMtDay) > 0 &&
               Number(brokerOrderFormData.dischargeRateMtDay) > 0 && (() => {
                const qty = Number(brokerOrderFormData.cargoQtyMt);
                const lRate = Number(brokerOrderFormData.loadRateMtDay);
                const dRate = Number(brokerOrderFormData.dischargeRateMtDay);
                const loadDays = qty / lRate;
                const dischDays = qty / dRate;
                const totalDays = loadDays + dischDays;
                const totalHours = totalDays * 24;
                return (
                  <div className="p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-950 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <i className="fa-solid fa-stopwatch text-indigo-600"></i>
                      <span>
                        <strong>Plancha estimada:</strong> {loadDays.toFixed(2)} d carga ({brokerOrderFormData.laytimePol}) + {dischDays.toFixed(2)} d desc. ({brokerOrderFormData.laytimePod}) = <span className="font-mono font-bold text-indigo-900">{totalDays.toFixed(2)} días</span> ({totalHours.toFixed(1)} h)
                      </span>
                    </div>
                    <span className="text-[10px] text-indigo-700 bg-white/80 px-2 py-0.5 rounded border border-indigo-100 font-semibold">
                      Ref. orientativa &middot; Cálculo oficial vía <strong>Cerebro IA</strong>
                    </span>
                  </div>
                );
              })()}

              {/* Fila 6: Nombre Fletador / Cliente */}
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  Cargador / Fletador Cliente (Privado)
                </label>
                <input
                  type="text"
                  placeholder="ej. Cargill, Dreyfus, Exportadora Marítima S.A."
                  value={brokerOrderFormData.chartererName}
                  onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, chartererName: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-semibold"
                />
              </div>

              {/* Fila 7: Notas */}
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  Notas Privadas / Requisitos Operativos
                </label>
                <textarea
                  rows={2}
                  placeholder="Recibido por WhatsApp/Email. Restricción de eslora 120m, max draft 7.2m..."
                  value={brokerOrderFormData.notes}
                  onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, notes: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs"
                />
              </div>

              {/* Bloque Mandato Zero-Leak */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-black uppercase text-indigo-950 flex items-center gap-1.5">
                    <i className="fa-solid fa-shield-halved text-indigo-600"></i>
                    <span>Vínculo Comercial & Mandato Zero-Leak</span>
                  </label>
                  {/* Badge informativo de sesión bróker */}
                  {isBrokerLicenseActive ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                      <i className="fa-solid fa-circle-check text-[9px] text-emerald-600"></i>
                      <span>Licencia SeaCharter Broker PRO Activa</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                      <i className="fa-solid fa-clock text-[9px] text-amber-600"></i>
                      <span>KYC Pendiente</span>
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                      Tipo de vínculo comercial
                    </label>
                    <select
                      value={brokerOrderFormData.mandateType || 'EXCLUSIVE_MANDATE'}
                      onChange={(e) => setBrokerOrderFormData({ ...brokerOrderFormData, mandateType: e.target.value })}
                      className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-bold text-slate-800 focus:ring-2 focus:ring-indigo-500 outline-hidden"
                    >
                      <option value="EXCLUSIVE_MANDATE">Mandato Exclusivo / Directo del Fletador</option>
                      <option value="DIRECT_ORDER">Orden Directa del Principal (Email / LOI)</option>
                      <option value="MARKET_INQUIRY">Sondeo de Mercado / Co-Brokering</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                      Prueba Documental de Mandato (Bóveda Zero-Leak, opcional)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg"
                        onChange={handleMandateFileChange}
                        className="w-full text-xs text-slate-500 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-[11px] file:font-bold file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 cursor-pointer"
                      />
                      {brokerOrderFormData.mandateDocFilename && (
                        <button
                          type="button"
                          onClick={handleRemoveMandateFile}
                          className="text-rose-600 hover:text-rose-800 p-1 text-xs shrink-0 cursor-pointer"
                          title="Quitar archivo adjunto"
                        >
                          <i className="fa-solid fa-trash-can"></i>
                        </button>
                      )}
                    </div>
                    {brokerOrderFormData.mandateDocFilename && (
                      <p className="text-[10px] text-emerald-700 font-mono font-semibold mt-1 truncate">
                        ✓ {brokerOrderFormData.mandateDocFilename} ({brokerOrderFormData.mandateDocSize ? `${(brokerOrderFormData.mandateDocSize / 1024).toFixed(0)} KB` : 'Adjunto'})
                      </p>
                    )}
                  </div>
                </div>

                <p className="text-[10px] text-slate-500 italic leading-tight">
                  Custodia cifrada en SeaCharter. El Armador verá el sello de Mandato Custodiado sin acceder al archivo ni al nombre de tu cliente.
                </p>
              </div>

              </div>

              <footer className="shrink-0 border-t border-slate-200 bg-slate-50/90 px-6 py-3.5 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setBrokerOrderModalOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold transition shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <i className="fa-solid fa-check"></i>
                  <span>{isEditingBrokerOrder ? 'Guardar Cambios' : 'Guardar Orden Privada'}</span>
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: GENERADOR DE CIRCULAR MARÍTIMA
          ========================================================================= */}
      {circularModalOpen && (
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-20 pb-4 px-3"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCircularModalOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[calc(100vh-7rem)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <header data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between w-full shrink-0">
              <div>
                <h3 className="font-black text-sm text-slate-900 flex items-center gap-2">
                  <i className="fa-solid fa-bullhorn text-teal-700"></i>
                  <span>Generador de Circular Marítima</span>
                </h3>
                <p className="text-[10px] text-slate-500">
                  {circularData.isMultiBcc
                    ? `Difusión simultánea (BCC) a ${circularData.bccEmails?.length || 0} contrapartes`
                    : `Formato estándar para difusión comercial hacia ${circularData.recipientCompany}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCircularModalOpen(false)}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </header>

            <div className="p-5 overflow-y-auto space-y-3.5 flex-1 text-xs">
              {/* Interruptor Oferta Blind */}
              <div className="p-2.5 rounded-xl bg-teal-50/60 border border-teal-200 flex items-center justify-between">
                <div>
                  <span className="font-black text-xs text-teal-900">
                    Oferta Blind (Ocultar identidad del cargador)
                  </span>
                  <p className="text-[10px] text-teal-700">
                    Sustituye el nombre del cliente por &ldquo;FIRST CLASS DIRECT PRINCIPALS&rdquo;
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={circularData.isBlindOffer}
                    onChange={(e) => handleUpdateCircularField('isBlindOffer', e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-teal-600"></div>
                </label>
              </div>

              {/* Registro / Actualización en Pipeline */}
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-6 h-6 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center text-xs">
                    <i className="fa-solid fa-timeline"></i>
                  </div>
                  <div>
                    <span className="text-[11px] font-bold text-slate-800">
                      {circularData.linkedFixtureId
                        ? `Operación en Pipeline (#${circularData.linkedFixtureId}):`
                        : 'Seguimiento en Pipeline:'}
                    </span>
                    <p className="text-[10px] text-slate-500">
                      {circularData.linkedFixtureId
                        ? 'Actualiza el estado de la negociación vinculada'
                        : 'Registra esta circular como una nueva negociación en el Pipeline'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isSavingPipelineStatus}
                    onClick={() => handleSetPipelineStatusFromCircular('INDICATION')}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer flex items-center gap-1 shadow-2xs ${
                      circularData.currentStatus === 'INDICATION'
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white hover:bg-blue-50 text-blue-700 border-blue-200'
                    }`}
                    title="Registrar o actualizar como fase Indicación"
                  >
                    <i className="fa-solid fa-circle-dot text-[8px]"></i>
                    <span>Indicación</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSavingPipelineStatus}
                    onClick={() => handleSetPipelineStatusFromCircular('FIRM_OFFER')}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer flex items-center gap-1 shadow-2xs ${
                      circularData.currentStatus === 'FIRM_OFFER'
                        ? 'bg-amber-600 text-white border-amber-600'
                        : 'bg-white hover:bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                    title="Registrar o actualizar como Oferta Firme"
                  >
                    <i className="fa-solid fa-bolt text-[8px]"></i>
                    <span>Oferta Firme</span>
                  </button>
                </div>
              </div>

              {/* Detalle Destinatarios BCC si aplica */}
              {circularData.isMultiBcc && circularData.bccEmails?.length > 0 && (
                <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-700 truncate max-w-[340px]">
                    <i className="fa-solid fa-users text-teal-600 mr-1.5"></i>
                    BCC ({circularData.bccEmails.length}): {circularData.bccEmails.join(', ')}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyBccEmails}
                    className="px-2 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-[10px] cursor-pointer"
                  >
                    Copiar Correos
                  </button>
                </div>
              )}

              {/* Campos Editables de la Circular (Grid Compacto de 2-3 Columnas) */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-600">
                    Parámetros Comerciales de la Circular
                  </span>
                  <span className="text-[10px] text-slate-400">Edición en tiempo real</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 items-end">
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">Puerto Carga (POL)</label>
                    <input
                      type="text"
                      value={circularData.loadPort}
                      onChange={(e) => handleUpdateCircularField('loadPort', e.target.value)}
                      className="w-full h-7 bg-white border border-slate-300 rounded px-2 text-xs font-semibold text-slate-800"
                      placeholder="1 SP Med"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">Puerto Descarga (POD)</label>
                    <input
                      type="text"
                      value={circularData.dischargePort}
                      onChange={(e) => handleUpdateCircularField('dischargePort', e.target.value)}
                      className="w-full h-7 bg-white border border-slate-300 rounded px-2 text-xs font-semibold text-slate-800"
                      placeholder="1 SP Spain Med"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">Tipo de Carga</label>
                    <input
                      type="text"
                      value={circularData.cargoType}
                      onChange={(e) => handleUpdateCircularField('cargoType', e.target.value)}
                      className="w-full h-7 bg-white border border-slate-300 rounded px-2 text-xs font-semibold text-slate-800"
                      placeholder="Dry Bulk"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">Cantidad (MT)</label>
                    <input
                      type="number"
                      value={circularData.quantityMt}
                      onChange={(e) => handleUpdateCircularField('quantityMt', e.target.value)}
                      className="w-full h-7 bg-white border border-slate-300 rounded px-2 text-xs font-bold font-mono text-slate-800"
                      placeholder="5000"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">Laycan</label>
                    <input
                      type="text"
                      value={circularData.laycan}
                      onChange={(e) => handleUpdateCircularField('laycan', e.target.value)}
                      className="w-full h-7 bg-white border border-slate-300 rounded px-2 text-xs font-semibold text-slate-800"
                      placeholder="Prompt / PPT"
                    />
                  </div>
                  <div>
                    <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">Términos de Carga</label>
                    <input
                      type="text"
                      value={circularData.loadingTerms}
                      onChange={(e) => handleUpdateCircularField('loadingTerms', e.target.value)}
                      className="w-full h-7 bg-white border border-slate-300 rounded px-2 text-xs font-semibold text-slate-800"
                      placeholder="FIOS BSS 1/1"
                    />
                  </div>

                  {/* BLOQUE INDICACIÓN FLETE (sm:col-span-2) */}
                  <div className="col-span-2 sm:col-span-2">
                    <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">Indicación Flete</label>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1 sm:w-32 sm:flex-initial">
                        <input
                          type="text"
                          value={circularData.freightIndication}
                          onChange={(e) => {
                            const val = e.target.value;
                            handleUpdateCircularField('freightIndication', val);
                            setCircularData((prev) => {
                              const next = { ...prev, freightIndication: val, freightMode: 'WITH_INDICATION' };
                              setCircularText(buildTemplateCircularText(next));
                              return next;
                            });
                          }}
                          disabled={circularData.freightMode === 'INVITE_BEST'}
                          className={`w-full h-7 border rounded px-2 text-xs font-mono font-bold transition ${
                            circularData.freightMode === 'INVITE_BEST'
                              ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
                              : 'bg-white text-slate-900 border-slate-300 focus:ring-1 focus:ring-indigo-500'
                          }`}
                          placeholder={circularData.freightMode === 'INVITE_BEST' ? "INVITE OWNERS' BEST" : "Ej: 27.25"}
                        />
                        {circularData.freightMode !== 'INVITE_BEST' && circularData.freightIndication && (
                          <span className="absolute right-2 top-1.5 text-[10px] text-slate-400 font-semibold pointer-events-none">
                            USD/MT
                          </span>
                        )}
                      </div>

                      {/* Selector tipo segmented control */}
                      <div className="h-7 shrink-0 inline-flex items-center rounded-md p-0.5 bg-slate-200 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => handleUpdateFreightMode('WITH_INDICATION')}
                          className={`h-full px-2.5 py-0.5 rounded transition cursor-pointer whitespace-nowrap flex items-center ${
                            circularData.freightMode !== 'INVITE_BEST'
                              ? 'bg-white text-indigo-900 shadow-2xs font-black'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                          title="Cotizar con tarifa numérica indicada"
                        >
                          Con Indicación
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUpdateFreightMode('INVITE_BEST')}
                          className={`h-full px-2.5 py-0.5 rounded transition cursor-pointer whitespace-nowrap flex items-center ${
                            circularData.freightMode === 'INVITE_BEST'
                              ? 'bg-white text-indigo-900 shadow-2xs font-black'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                          title="Escribir INVITE OWNERS' BEST en FREIGHT BASIS"
                        >
                          Invite Owners' Best
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* % COMISIÓN (sm:col-span-1) */}
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">% Comisión</label>
                    <input
                      type="number"
                      step="0.01"
                      value={circularData.commissionPct}
                      onChange={(e) => handleUpdateCircularField('commissionPct', e.target.value)}
                      className="w-full h-7 bg-white border border-slate-300 rounded px-2 text-xs font-bold font-mono text-indigo-800"
                      placeholder="1.25"
                    />
                  </div>

                  {/* 4 CAMPOS DE TIEMPOS PORTUARIOS DEBAJO EN FILA EQUILIBRADA */}
                  <div className="col-span-full grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
                    <div>
                      <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5 whitespace-nowrap">Ritmo Carga (MT/d)</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={circularData.loadRateMtDay || ''}
                        onChange={(e) => handleUpdateCircularField('loadRateMtDay', e.target.value)}
                        className="w-full h-7 bg-white border border-slate-300 rounded px-2 text-xs font-mono font-bold text-slate-800"
                        placeholder="2500"
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5 whitespace-nowrap">Laytime POL</label>
                      <select
                        value={circularData.laytimePol || 'SHINC'}
                        onChange={(e) => handleUpdateCircularField('laytimePol', e.target.value)}
                        className="w-full h-7 bg-white border border-slate-300 rounded px-2 text-xs font-bold text-slate-800"
                      >
                        {LAYTIME_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5 whitespace-nowrap">Ritmo Desc. (MT/d)</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={circularData.dischargeRateMtDay || ''}
                        onChange={(e) => handleUpdateCircularField('dischargeRateMtDay', e.target.value)}
                        className="w-full h-7 bg-white border border-slate-300 rounded px-2 text-xs font-mono font-bold text-slate-800"
                        placeholder="3000"
                      />
                    </div>
                    <div>
                      <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5 whitespace-nowrap">Laytime POD</label>
                      <select
                        value={circularData.laytimePod || 'SHINC'}
                        onChange={(e) => handleUpdateCircularField('laytimePod', e.target.value)}
                        className="w-full h-7 bg-white border border-slate-300 rounded px-2 text-xs font-bold text-slate-800"
                      >
                        {LAYTIME_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>{opt}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {!circularData.isBlindOffer && (
                    <div className="col-span-full sm:col-span-1">
                      <label className="block text-[9px] font-bold uppercase text-slate-500 mb-0.5">Cargador / Fletador</label>
                      <input
                        type="text"
                        value={circularData.chartererName}
                        onChange={(e) => handleUpdateCircularField('chartererName', e.target.value)}
                        className="w-full h-7 bg-white border border-slate-300 rounded px-2 text-xs font-semibold text-slate-800"
                        placeholder="Nombre del Cliente"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* =========================================================================
                  BANDA DE REFERENCIA PRIVADA PARA EL BRÓKER (NO SE COPIA EN LA CIRCULAR)
                  ========================================================================= */}
              {(() => {
                const s = estimationSnapshot || {};
                const cargoQty = Number(circularData.quantityMt) || s.cargoQty || 5000;
                const breakEven = Number(s.breakEven) || 0;
                const buyRateBase = Number(s.effectiveBuyRate) || breakEven || 0;
                const tceBase = Number(s.tceDaily) || 0;
                const totalDays = Number(s.totalDays) || 0;

                const rawRate = String(circularData.freightIndication || '').replace(',', '.').replace(/[^0-9.]/g, '');
                const circularRate = parseFloat(rawRate) || 0;
                const isWithIndication = circularData.freightMode !== 'INVITE_BEST' && circularRate > 0;

                const isBelowOrAtBreakEven = isWithIndication && breakEven > 0 && circularRate <= breakEven;
                const isAboveBreakEven = isWithIndication && breakEven > 0 && circularRate > breakEven;

                const spreadPerMt = isWithIndication && breakEven > 0 ? (circularRate - breakEven) : 0;
                const spreadPct = breakEven > 0 ? (spreadPerMt / breakEven) * 100 : 0;
                const netVoyageProfit = isWithIndication && breakEven > 0 ? (spreadPerMt * cargoQty) : 0;

                let estimatedTce = 0;
                if (isWithIndication && totalDays > 0) {
                  if (tceBase > 0) {
                    estimatedTce = tceBase + ((circularRate - buyRateBase) * cargoQty / totalDays);
                  } else if (breakEven > 0) {
                    const realOpex = (typeof window !== 'undefined' && Number(window.State?.opex))
                      || (typeof document !== 'undefined' && Number(document.getElementById('opex-daily')?.value))
                      || 5000;
                    estimatedTce = realOpex + ((circularRate - breakEven) * cargoQty / totalDays);
                  }
                } else if (tceBase > 0) {
                  estimatedTce = tceBase;
                }

                const containerClasses = isBelowOrAtBreakEven
                  ? 'bg-amber-50/90 border-amber-300 text-amber-900'
                  : isAboveBreakEven
                  ? 'bg-emerald-50/80 border-emerald-300 text-emerald-950'
                  : 'bg-slate-50 border-slate-200 text-slate-800';

                return (
                  <div className={`p-3 rounded-xl border shadow-2xs space-y-2 transition-colors duration-150 ${containerClasses}`}>
                    <div className="flex items-center justify-between flex-wrap gap-1 border-b border-black/5 pb-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-indigo-500"></span>
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1">
                          <i className="fa-solid fa-lock text-[9px] text-slate-400"></i>
                          <span>Referencia interna para negociación (no se incluye al copiar)</span>
                        </span>
                      </div>
                      <span className="text-[9px] font-mono text-slate-500">
                        Base: {cargoQty.toLocaleString()} MT · {totalDays > 0 ? `${totalDays.toFixed(1)}d viaje` : 'Ruta activa'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center">
                      {/* Métrica 1: Break-Even Interno */}
                      <div className="bg-white/80 rounded-lg p-2 border border-black/5">
                        <span className="text-[9px] font-bold uppercase text-slate-500 block">Break-Even interno</span>
                        <div className="flex items-baseline gap-1 mt-0.5">
                          <span className="text-sm font-black font-mono text-slate-800">
                            ${breakEven > 0 ? breakEven.toFixed(2) : '0.00'}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-500">/MT</span>
                        </div>
                        <span className="text-[9px] text-slate-500">Coste operativo base</span>
                      </div>

                      {/* Métrica 2: Margen estimado Armador */}
                      <div className="bg-white/80 rounded-lg p-2 border border-black/5">
                        <span className="text-[9px] font-bold uppercase text-slate-500 block">Margen estimado Armador</span>
                        {isWithIndication ? (
                          <div>
                            <div className="flex items-baseline gap-1 mt-0.5">
                              <span className={`text-sm font-black font-mono ${spreadPerMt < 0 ? 'text-rose-600' : spreadPerMt === 0 ? 'text-amber-600' : 'text-emerald-700'}`}>
                                {spreadPerMt >= 0 ? '+' : ''}${spreadPerMt.toFixed(2)}
                              </span>
                              <span className="text-[10px] font-semibold text-slate-500">/MT</span>
                              <span className={`text-[10px] font-bold ml-1 ${spreadPct < 0 ? 'text-rose-600' : spreadPct === 0 ? 'text-amber-600' : 'text-emerald-700'}`}>
                                ({spreadPct >= 0 ? '+' : ''}{spreadPct.toFixed(1)}%)
                              </span>
                            </div>
                            <span className={`text-[9px] font-semibold block truncate ${netVoyageProfit < 0 ? 'text-rose-600' : 'text-slate-600'}`}>
                              Beneficio neto viaje: {netVoyageProfit >= 0 ? '+' : ''}${Math.round(netVoyageProfit).toLocaleString()} USD
                            </span>
                          </div>
                        ) : (
                          <div>
                            <span className="text-xs font-bold text-slate-600 mt-0.5 block">Modo abierto</span>
                            <span className="text-[9px] text-slate-500">Se esperan mejores ofertas</span>
                          </div>
                        )}
                      </div>

                      {/* Métrica 3: TCE diario estimado */}
                      <div className="bg-white/80 rounded-lg p-2 border border-black/5">
                        <span className="text-[9px] font-bold uppercase text-slate-500 block">TCE diario estimado</span>
                        {isWithIndication && estimatedTce > 0 ? (
                          <div>
                            <div className="flex items-baseline gap-1 mt-0.5">
                              <span className={`text-sm font-black font-mono ${estimatedTce < (s.tceTarget || 13000) ? 'text-amber-700' : 'text-indigo-700'}`}>
                                ${Math.round(estimatedTce).toLocaleString()}
                              </span>
                              <span className="text-[10px] font-semibold text-slate-500">USD/día</span>
                            </div>
                            <span className="text-[9px] text-slate-500">
                              A tarifa de ${circularRate.toFixed(2)}/MT
                            </span>
                          </div>
                        ) : (
                          <div>
                            <span className="text-xs font-black font-mono text-slate-700 mt-0.5 block">
                              ${tceBase > 0 ? Math.round(tceBase).toLocaleString() : 'N/D'} USD/d
                            </span>
                            <span className="text-[9px] text-slate-500">TCE base del viaje</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Alerta de seguridad si la tarifa está en o por debajo de break-even */}
                    {isBelowOrAtBreakEven && (
                      <div className="p-2 rounded-lg bg-amber-100/90 border border-amber-300 text-amber-950 flex items-center gap-2 text-[10px] font-bold">
                        <i className="fa-solid fa-triangle-exclamation text-amber-600 text-xs shrink-0"></i>
                        <span>
                          Tarifa en o por debajo del break-even: el armador no obtiene margen positivo
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Vista Previa del Texto de la Circular */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] font-bold uppercase text-slate-600">
                    Texto Marítimo Listo para Difusión (WhatsApp / Outlook)
                  </label>
                  <div className="flex items-center gap-2">
                    {copyFeedback && (
                      <span className="text-[10px] font-bold text-emerald-600 animate-bounce">
                        {copyFeedback}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={handleRestoreCircularTemplate}
                      className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 font-bold text-[10px] cursor-pointer flex items-center gap-1 transition"
                      title="Restaurar plantilla original basada en los campos superiores"
                    >
                      <i className="fa-solid fa-rotate-left text-[9px]"></i>
                      <span>Restaurar plantilla</span>
                    </button>
                  </div>
                </div>
                <textarea
                  rows={10}
                  value={circularText}
                  onChange={(e) => setCircularText(e.target.value)}
                  className="w-full bg-white text-slate-800 font-mono text-[11px] p-3 rounded-xl border border-slate-300 shadow-inner focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  placeholder="Escribe o retoca aquí el texto de la circular..."
                />
              </div>

              {/* Botones de Copiar y Enviar */}
              <div className="pt-2 flex items-center justify-end gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setCircularModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer text-xs"
                >
                  Cerrar
                </button>

                <button
                  type="button"
                  onClick={() => handleCopyCircular('Portapapeles')}
                  className="px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-bold transition shadow-2xs cursor-pointer flex items-center gap-1.5 text-xs"
                  title="Copiar circular estructurada al portapapeles"
                >
                  <i className="fa-regular fa-copy"></i>
                  <span>Copiar Circular</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleCopyCircular('WhatsApp')}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                >
                  <i className="fa-brands fa-whatsapp"></i>
                  <span>Copiar WhatsApp</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleCopyCircular('Outlook')}
                  className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                >
                  <i className="fa-regular fa-envelope"></i>
                  <span>Copiar Outlook</span>
                </button>

                <button
                  type="button"
                  onClick={handleMailtoCircular}
                  className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold transition shadow-2xs cursor-pointer flex items-center gap-1.5 text-xs"
                  title="Abrir cliente de correo pre-rellenando to, subject y body"
                >
                  <i className="fa-solid fa-paper-plane"></i>
                  <span>{circularData.isMultiBcc ? 'Abrir en Correo (mailto: BCC)' : 'Abrir en Correo (mailto:)'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: SOLICITUD DE PDA (COSTES PORTUARIOS)
          ========================================================================= */}
      {pdaRequestModalOpen && (
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPdaRequestModalOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden animate-in fade-in duration-150"
          >
            {/* Cabecera Clara Coherente con SeaCharter */}
            <div className="px-5 py-3 border-b border-slate-200 bg-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center text-sm font-black shadow-2xs">
                  <i className="fa-solid fa-file-invoice-dollar"></i>
                </div>
                <div>
                  <h3 className="font-black text-sm text-slate-900 tracking-wide flex items-center gap-2">
                    <span>Solicitud de PDA (Costes Portuarios)</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-sky-50 text-sky-800 border border-sky-200">
                      {pdaRequestData.portName || 'PUERTO'} · {pdaRequestData.operation}
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium">
                    Petición formal de proforma de gastos y restricciones operativas al agente consignatario
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPdaRequestModalOpen(false)}
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition flex items-center justify-center text-sm font-bold cursor-pointer"
                title="Cerrar ventana"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            {/* Cuerpo con Scroll */}
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3 text-xs">
              {/* Barra de Idioma y Moneda */}
              <div className="flex items-center justify-between bg-slate-50 p-2 rounded-lg border border-slate-200 flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-700 text-[11px]">Idioma Plantilla:</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs">
                    <button
                      type="button"
                      onClick={() => handleUpdatePdaRequestField('lang', 'EN')}
                      className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                        pdaRequestData.lang === 'EN'
                          ? 'bg-sky-700 text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      English (Standard)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleUpdatePdaRequestField('lang', 'ES')}
                      className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                        pdaRequestData.lang === 'ES'
                          ? 'bg-sky-700 text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Español
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-700 text-[11px]">Moneda Solicitada:</span>
                  <select
                    value={pdaRequestData.currency}
                    onChange={(e) => handleUpdatePdaRequestField('currency', e.target.value)}
                    className="bg-white border border-slate-300 rounded-md px-2 py-0.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer"
                  >
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                  </select>
                </div>
              </div>

              {/* 1. Parámetros de Escala y Operación */}
              <div className="p-2.5 bg-slate-50/70 rounded-xl border border-slate-200 space-y-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                  1. Parámetros de la Escala y Operación
                </span>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Puerto de Escala</label>
                    <input
                      type="text"
                      value={pdaRequestData.portName}
                      onChange={(e) => handleUpdatePdaRequestField('portName', e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-bold focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Operación</label>
                    <select
                      value={pdaRequestData.operation}
                      onChange={(e) => handleUpdatePdaRequestField('operation', e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-bold focus:ring-1 focus:ring-sky-500 focus:outline-none cursor-pointer"
                    >
                      <option value="LOADING">LOADING (Carga)</option>
                      <option value="DISCHARGING">DISCHARGING (Descarga)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Mercancía</label>
                    <input
                      type="text"
                      value={pdaRequestData.cargoType}
                      onChange={(e) => handleUpdatePdaRequestField('cargoType', e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Cantidad (MT)</label>
                    <input
                      type="number"
                      value={pdaRequestData.quantityMt}
                      onChange={(e) => handleUpdatePdaRequestField('quantityMt', e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono font-bold focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Ritmo Previsto (MT/d)</label>
                    <input
                      type="number"
                      value={pdaRequestData.rateMtDay}
                      onChange={(e) => handleUpdatePdaRequestField('rateMtDay', e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Estancia Est. (días)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={pdaRequestData.estimatedPortDays}
                      onChange={(e) => handleUpdatePdaRequestField('estimatedPortDays', e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Laycan / ETA Estimada</label>
                    <input
                      type="text"
                      value={pdaRequestData.laycan}
                      onChange={(e) => handleUpdatePdaRequestField('laycan', e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Email del Agente</label>
                    <input
                      type="email"
                      value={pdaRequestData.agentEmail}
                      onChange={(e) => handleUpdatePdaRequestField('agentEmail', e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* 2. Particulars del Buque con Selector de Referencia */}
              <div className="p-2.5 bg-slate-50/70 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-1">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                    2. Particulars del Buque (Opcional, para PDA exacta)
                  </span>
                  <span className="text-[10px] text-slate-400 font-medium">
                    Auto-rellena dimensiones eligiendo un buque vinculado
                  </span>
                </div>

                {/* Selector de Buque de Referencia */}
                <div>
                  <label className="block text-[10px] font-bold text-sky-900 mb-0.5 flex items-center gap-1">
                    <i className="fa-solid fa-ship text-sky-600"></i>
                    <span>Buque de referencia:</span>
                  </label>
                  <select
                    value={pdaRequestData.selectedVesselRef || 'MANUAL'}
                    onChange={(e) => handleSelectReferenceVesselForPda(e.target.value)}
                    className="w-full bg-white border border-sky-300 rounded-md px-2 py-1 text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer shadow-2xs"
                  >
                    <option value="MANUAL">TBN / Introducir a mano</option>
                    {referenceVesselOptions.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}{v.imo ? ` (IMO ${v.imo})` : ''}{v.dwt ? ` · ${Number(v.dwt).toLocaleString()} DWT` : ''}{v.loa ? ` · LOA ${v.loa}m` : ''} — {v.sourceLabel}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Cuadrícula densa de particulars */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-2 pt-0.5">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Nombre / TBN</label>
                    <input
                      type="text"
                      value={pdaRequestData.vesselName}
                      onChange={(e) => handleUpdatePdaRequestField('vesselName', e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-bold focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">IMO</label>
                    <input
                      type="text"
                      value={pdaRequestData.vesselImo || ''}
                      onChange={(e) => handleUpdatePdaRequestField('vesselImo', e.target.value)}
                      placeholder="Ej: 9452012"
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">GT</label>
                    <input
                      type="text"
                      value={pdaRequestData.vesselGt}
                      onChange={(e) => handleUpdatePdaRequestField('vesselGt', e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">NRT</label>
                    <input
                      type="text"
                      value={pdaRequestData.vesselNrt}
                      onChange={(e) => handleUpdatePdaRequestField('vesselNrt', e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">DWT</label>
                    <input
                      type="text"
                      value={pdaRequestData.vesselDwt}
                      onChange={(e) => handleUpdatePdaRequestField('vesselDwt', e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">LOA (m)</label>
                    <input
                      type="text"
                      value={pdaRequestData.vesselLoa || ''}
                      onChange={(e) => handleUpdatePdaRequestField('vesselLoa', e.target.value)}
                      placeholder="Ej: 118"
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">BEAM (m)</label>
                    <input
                      type="text"
                      value={pdaRequestData.vesselBeam || ''}
                      onChange={(e) => handleUpdatePdaRequestField('vesselBeam', e.target.value)}
                      placeholder="Ej: 16.5"
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Draft (m)</label>
                    <input
                      type="text"
                      value={pdaRequestData.vesselDraft || ''}
                      onChange={(e) => handleUpdatePdaRequestField('vesselDraft', e.target.value)}
                      placeholder="Ej: 7.2"
                      className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* Vista previa editable de la Solicitud */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <i className="fa-solid fa-pen-to-square text-sky-600"></i>
                    <span>Cuerpo del Mensaje (100% Editable)</span>
                  </span>
                  {pdaCopyFeedback && (
                    <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded animate-in fade-in">
                      {pdaCopyFeedback}
                    </span>
                  )}
                </div>
                <textarea
                  rows={5}
                  value={pdaRequestText}
                  onChange={(e) => setPdaRequestText(e.target.value)}
                  className="w-full min-h-[120px] max-h-[180px] bg-slate-950 text-teal-300 font-mono text-xs rounded-lg p-2.5 border border-slate-700 focus:ring-1 focus:ring-sky-500 focus:outline-none leading-relaxed resize-y"
                />
              </div>
            </div>

            {/* Pie de Acciones Fijo */}
            <div className="shrink-0 bg-slate-50 border-t border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPdaRequestModalOpen(false)}
                className="mr-auto px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition cursor-pointer"
              >
                Cerrar
              </button>

              <button
                type="button"
                onClick={handleCopyPdaRequest}
                className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs transition shadow-2xs flex items-center gap-1.5 cursor-pointer"
              >
                <i className="fa-solid fa-copy text-teal-200"></i>
                <span>Copiar Solicitud PDA</span>
              </button>

              <button
                type="button"
                onClick={handleCopyPdaRequestWhatsApp}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition shadow-2xs flex items-center gap-1.5 cursor-pointer"
              >
                <i className="fa-brands fa-whatsapp text-white"></i>
                <span>Copiar para WhatsApp</span>
              </button>

              <button
                type="button"
                onClick={handleSendPdaRequestEmail}
                className="px-3.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-bold text-xs transition shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <i className="fa-solid fa-envelope text-white"></i>
                <span>Enviar por Email (mailto / Outlook)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: NUEVO / EDITAR CONTACTO PRIVADO (MI CARTERA)
          ========================================================================= */}
      {contactModalOpen && (
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-20 pb-4 px-3"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setContactModalOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[calc(100vh-7rem)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            style={{ maxHeight: '92vh' }}
          >
            <header data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between w-full shrink-0">
              <div className="flex items-center gap-2">
                <i className="fa-solid fa-address-book text-indigo-700"></i>
                <h3 className="font-black text-sm text-slate-900">
                  {isEditingContact ? 'Editar Contacto Privado' : 'Nuevo Contacto en Mi Cartera'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setContactModalOpen(false)}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </header>

            <form onSubmit={handleSubmitContactForm} className="p-5 overflow-y-auto space-y-3 flex-1 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Nombre Empresa / Contacto *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="ej. Marítima del Sur S.L."
                    value={contactFormData.custom_name}
                    onChange={(e) =>
                      setContactFormData({ ...contactFormData, custom_name: e.target.value })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Rol Comercial
                  </label>
                  <select
                    value={contactFormData.contact_role}
                    onChange={(e) =>
                      setContactFormData({ ...contactFormData, contact_role: e.target.value })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-bold"
                  >
                    <option value="SHIPOWNER">Armador (Shipowner)</option>
                    <option value="CHARTERER">Cargador / Fletador (Charterer)</option>
                    <option value="AGENT_ORIGIN">Agente Origen (Port Agent - Carga)</option>
                    <option value="AGENT_DESTINATION">Agente Destino (Port Agent - Descarga)</option>
                    <option value="PORT_AGENT">Agente Portuario General</option>
                    <option value="CO_BROKER">Co-Broker</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    País (ISO-2)
                  </label>
                  <input
                    type="text"
                    maxLength={2}
                    placeholder="ES"
                    value={contactFormData.country_code}
                    onChange={(e) =>
                      setContactFormData({ ...contactFormData, country_code: e.target.value.toUpperCase() })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold uppercase"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Email Directo
                  </label>
                  <input
                    type="email"
                    placeholder="chartering@empresa.com"
                    value={contactFormData.email}
                    onChange={(e) =>
                      setContactFormData({ ...contactFormData, email: e.target.value })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Teléfono / WhatsApp
                  </label>
                  <input
                    type="tel"
                    placeholder="+34 600 000 000"
                    value={contactFormData.phone_whatsapp}
                    onChange={(e) =>
                      setContactFormData({ ...contactFormData, phone_whatsapp: e.target.value })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Etiquetas (separadas por coma)
                  </label>
                  <input
                    type="text"
                    placeholder="bulk, handy, med"
                    value={contactFormData.tags}
                    onChange={(e) =>
                      setContactFormData({ ...contactFormData, tags: e.target.value })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="flex items-center gap-2 cursor-pointer p-2 rounded-lg bg-slate-50 border border-slate-200">
                  <input
                    type="checkbox"
                    checked={contactFormData.is_favorite}
                    onChange={(e) =>
                      setContactFormData({ ...contactFormData, is_favorite: e.target.checked })
                    }
                    className="w-4 h-4 text-amber-500 rounded"
                  />
                  <span className="font-bold text-xs text-slate-800">
                    Marcar como Contacto Favorito ★
                  </span>
                </label>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                  Notas Privadas de Corretaje
                </label>
                <textarea
                  rows={3}
                  value={contactFormData.private_notes}
                  onChange={(e) =>
                    setContactFormData({ ...contactFormData, private_notes: e.target.value })
                  }
                  placeholder="Información interna confidencial (flota, solvencia, preferencias de pago...)"
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg p-2 text-xs"
                />
              </div>

              <footer className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setContactModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={pendingIds.size > 0 && inFlightIdsRef.current.has(contactFormData.id ? String(contactFormData.id) : String(contactFormData.company_id || contactFormData.custom_name?.trim() || 'new_contact'))}
                  aria-busy={pendingIds.has(contactFormData.id ? String(contactFormData.id) : String(contactFormData.company_id || contactFormData.custom_name?.trim() || 'new_contact')) ? 'true' : undefined}
                  className="px-4 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold transition shadow-xs cursor-pointer"
                >
                  {isEditingContact ? 'Guardar Cambios' : 'Guardar Contacto'}
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL ALTA DE BARCO OPEN / POSITION LIST
          ========================================================================= */}
      {openPositionModalOpen && (
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-20 pb-4 px-3"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setOpenPositionModalOpen(false);
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[calc(100vh-116px)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <div data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between w-full shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-teal-100 text-teal-800 flex items-center justify-center text-sm font-black">
                  <i className="fa-solid fa-ship"></i>
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 tracking-tight">Alta de Barco Open / Position List</h3>
                  <p className="text-[11px] text-slate-500 font-medium">Persistencia en Neon PostgreSQL y motor de matching</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpenPositionModalOpen(false)}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </div>

            <form onSubmit={handleSubmitOpenPosition} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Nombre del Buque <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. M/V ADAROSE"
                    required
                    value={openPositionFormData.vessel_name}
                    onChange={(e) => setOpenPositionFormData((prev) => ({ ...prev, vessel_name: e.target.value }))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500 font-bold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    IMO
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. 9312456"
                    maxLength={7}
                    value={openPositionFormData.imo}
                    onChange={(e) => setOpenPositionFormData((prev) => ({ ...prev, imo: e.target.value.replace(/\D/g, '') }))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    DWT (Toneladas de Peso Muerto)
                  </label>
                  <input
                    type="number"
                    placeholder="Ej. 12497"
                    value={openPositionFormData.dwt}
                    onChange={(e) => setOpenPositionFormData((prev) => ({ ...prev, dwt: e.target.value }))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500 font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Tipo de Buque
                  </label>
                  <select
                    value={openPositionFormData.vessel_type}
                    onChange={(e) => setOpenPositionFormData((prev) => ({ ...prev, vessel_type: e.target.value }))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  >
                    <option value="General Cargo">General Cargo</option>
                    <option value="Geared General Cargo">Geared General Cargo</option>
                    <option value="Bulk Carrier">Bulk Carrier</option>
                    <option value="MPP / Heavy Lift">MPP / Heavy Lift</option>
                    <option value="Container">Container</option>
                    <option value="Tanker">Tanker</option>
                  </select>
                </div>

                <div className="relative">
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Puerto Open <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. Bejaia, Valencia, Casablanca"
                    required
                    value={openPositionFormData.open_port}
                    onChange={(e) => {
                      const val = e.target.value;
                      setOpenPositionFormData((prev) => ({ ...prev, open_port: val }));
                      const resolvedC = resolvePortCountrySync(val);
                      if (resolvedC) {
                        setOpenPositionFormData((prev) => ({
                          ...prev,
                          open_country: resolvedC,
                          corridor: suggestCorridorFromCountry(resolvedC) || prev.corridor || 'MED',
                        }));
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    País Open (ISO-2)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. DZ, ES, MA"
                    maxLength={2}
                    value={openPositionFormData.open_country}
                    onChange={(e) => {
                      const cc = e.target.value.toUpperCase();
                      setOpenPositionFormData((prev) => ({
                        ...prev,
                        open_country: cc,
                        corridor: suggestCorridorFromCountry(cc) || prev.corridor || 'MED',
                      }));
                    }}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-mono uppercase focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Fecha Open Desde <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="date"
                    required
                    value={openPositionFormData.open_date_from}
                    onChange={(e) => setOpenPositionFormData((prev) => ({ ...prev, open_date_from: e.target.value }))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Fecha Open Hasta
                  </label>
                  <input
                    type="date"
                    value={openPositionFormData.open_date_to}
                    onChange={(e) => setOpenPositionFormData((prev) => ({ ...prev, open_date_to: e.target.value }))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Armador / Operador
                  </label>
                  <input
                    type="text"
                    placeholder="Ej. Atlas Maritime Co."
                    value={openPositionFormData.shipowner_name}
                    onChange={(e) => setOpenPositionFormData((prev) => ({ ...prev, shipowner_name: e.target.value }))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Notas Operativas
                  </label>
                  <textarea
                    rows={2}
                    placeholder="Ej. Geared 2x30t, Singledecker, Box shaped, Open Bejaia 15-18 Dec"
                    value={openPositionFormData.notes}
                    onChange={(e) => setOpenPositionFormData((prev) => ({ ...prev, notes: e.target.value }))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500"
                  ></textarea>
                </div>
              </div>

              </div>

              <footer className="shrink-0 border-t border-slate-200 bg-slate-50/90 px-6 py-3.5 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setOpenPositionModalOpen(false)}
                  className="px-3.5 py-1.5 border border-slate-300 hover:bg-slate-100 rounded-lg text-xs font-bold text-slate-700 transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <i className="fa-solid fa-floppy-disk text-[11px]"></i>
                  <span>Guardar Barco Open</span>
                </button>
              </footer>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL PEGAR / IMPORTAR POSITION LIST
          ========================================================================= */}
      {importPositionListModalOpen && (
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-20 pb-4 px-3"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setImportPositionListModalOpen(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl max-h-[calc(100vh-7rem)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            style={{ maxHeight: '92vh' }}
          >
            <div data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between w-full shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-800 flex items-center justify-center text-sm font-black">
                  <i className="fa-solid fa-file-import"></i>
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 tracking-tight">Pegar / Importar Position List</h3>
                  <p className="text-[11px] text-slate-500 font-medium">Parsea y carga lotes de buques directamente a Neon PostgreSQL</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImportPositionListModalOpen(false)}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <i className="fa-solid fa-xmark text-sm"></i>
              </button>
            </div>

            <form onSubmit={handleSubmitImportPositionList} className="flex-1 min-h-0 overflow-y-auto p-5 space-y-3.5">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-800">
                  Líneas de Position List
                </label>
                <p className="text-[11px] text-slate-500">
                  Pega el texto de tus circulares recibidas por email, WhatsApp o chat de brokers (una línea por buque).
                </p>
                <textarea
                  rows={8}
                  placeholder={`Ejemplo:\nM/V ADAROSE - 12,497 DWT - OPEN BEJAIA 15-18 DEC\nMV NORDIC STAR / 8,500 DWT / OPEN CASABLANCA 12-16 DEC / OWNERS: MED BULK\nM/V SEA PIONEER - 15000 DWT - OPEN VALENCIA PPT`}
                  value={rawPositionListText}
                  onChange={(e) => setRawPositionListText(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-xs text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-teal-500 leading-relaxed"
                ></textarea>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200">
                <span className="text-[11px] text-slate-500 font-medium">
                  Formato: Nombre Buque · DWT · Puerto Open · Fechas
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setImportPositionListModalOpen(false)}
                    className="px-3.5 py-1.5 border border-slate-300 hover:bg-slate-100 rounded-lg text-xs font-bold text-slate-700 transition cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isImportingPositionList || !rawPositionListText.trim()}
                    className="px-4 py-1.5 bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white rounded-lg text-xs font-bold transition shadow-xs cursor-pointer flex items-center gap-1.5"
                  >
                    {isImportingPositionList ? (
                      <>
                        <i className="fa-solid fa-circle-notch fa-spin text-[11px]"></i>
                        <span>Importando...</span>
                      </>
                    ) : (
                      <>
                        <i className="fa-solid fa-cloud-arrow-up text-[11px]"></i>
                        <span>Importar Lote</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* =========================================================================
          MODAL: FIXTURE RECAP (ON SUBS / FINAL RECAP CLEAN)
          ========================================================================= */}
      {recapModalOpen && recapModalFixture && (() => {
        const modalIsOwnerConfirmed = isFixtureOwnerConfirmed(recapModalFixture);
        const modalChartererEmail = (
          recapModalFixture.charterer_email ||
          recapModalFixture.counterparty_email ||
          recapModalFixture.contact_email ||
          ''
        );
        const modalMatchedOwner = Array.isArray(contacts)
          ? contacts.find(
              (c) =>
                c.company_name &&
                (c.company_name.toLowerCase() ===
                  (recapModalFixture.linked_owner_name || recapModalFixture.owner_name || '').toLowerCase())
            )
          : null;
        const modalOwnerEmail = (
          recapModalFixture.linked_owner_email ||
          recapModalFixture.owner_email ||
          recapModalFixture.shipowner_email ||
          modalMatchedOwner?.contact_email ||
          modalMatchedOwner?.email ||
          ''
        );
        const selectedRecipientEmail = recapModalRecipient === 'charterer' ? modalChartererEmail : modalOwnerEmail;
        const emailSubject = recapModalMode === 'final'
          ? `[SeaCharter Core PRO] FINAL RECAP (FIXED / CLEAN) - Ref #${recapModalFixture.id} - ${recapModalFixture.load_port} / ${recapModalFixture.discharge_port}`
          : `[SeaCharter Core PRO] FIXTURE RECAP (ON SUBS) - Ref #${recapModalFixture.id} - ${recapModalFixture.load_port} / ${recapModalFixture.discharge_port}`;

        return (
          <div
            data-modal-backdrop="true"
            className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-20 pb-4 px-3"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setRecapModalOpen(false);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-[95vw] max-w-7xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            style={{ maxHeight: '92vh' }}
            >
              <header data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between w-full shrink-0">
                <div className="flex items-center gap-2">
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs ${
                    recapModalMode === 'final' ? 'bg-emerald-100 text-emerald-800' : 'bg-indigo-100 text-indigo-800'
                  }`}>
                    <i className={`fa-solid ${recapModalMode === 'final' ? 'fa-certificate' : 'fa-file-contract'}`}></i>
                  </div>
                  <div>
                    <h3 className="font-black text-sm text-slate-900">
                      {recapModalMode === 'final' ? 'Borrador Final Recap (Clean / Fixed)' : 'Borrador Fixture Recap (On Subs)'}
                    </h3>
                    <p className="text-[10px] text-slate-500 font-medium">
                      Ref #{recapModalFixture.id} · {recapModalFixture.load_port} &rarr; {recapModalFixture.discharge_port} · {Number(recapModalFixture.quantity_mt || 0).toLocaleString()} MT
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setRecapModalOpen(false)}
                  className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 cursor-pointer p-1"
                  title="Cerrar modal"
                >
                  <i className="fa-solid fa-xmark text-sm"></i>
                </button>
              </header>

              <div className="p-4 overflow-y-auto space-y-3 flex-1 text-xs">
                {/* Selector de Modo: On Subs vs Final Recap */}
                <div className="flex items-center justify-between gap-2 p-1 bg-slate-100 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => handleSwitchRecapMode('on_subs')}
                    className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      recapModalMode === 'on_subs'
                        ? 'bg-white text-indigo-900 shadow-xs border border-slate-200'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <i className="fa-solid fa-hourglass-half text-[10px]"></i>
                    <span>On Subs</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchRecapMode('final')}
                    className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      recapModalMode === 'final'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <i className="fa-solid fa-circle-check text-[10px]"></i>
                    <span>Final Recap (Clean)</span>
                  </button>
                </div>

                {/* Banner Informativo o Bloqueo / Advertencia según modo y confirmación de armador */}
                {recapModalMode === 'final' ? (
                  !modalIsOwnerConfirmed ? (
                    <div className="bg-rose-50 border border-rose-200 rounded-lg p-2.5 text-[11px] text-rose-900 flex items-start gap-2 animate-in fade-in duration-150">
                      <i className="fa-solid fa-triangle-exclamation text-rose-600 mt-0.5 shrink-0"></i>
                      <div className="flex-1">
                        <div className="font-bold flex items-center gap-1.5">
                          <span>Confirmación del Armador Pendiente</span>
                          <span className="px-1.5 py-0.2 rounded text-[9px] bg-rose-200 text-rose-800 font-bold uppercase">Pre-requisito Final Recap</span>
                        </div>
                        <p className="mt-0.5 text-[10px] text-rose-800">
                          El armador aún no ha confirmado formalmente esta oferta/nominación. Para emitir el <strong>Final Recap (Clean / Fixed)</strong> oficial y vincular la operación, debes registrar primero la confirmación del armador.
                        </p>
                        <div className="mt-2 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleOwnerConfirmation(recapModalFixture)}
                            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] cursor-pointer transition shadow-2xs flex items-center gap-1"
                          >
                            <i className="fa-solid fa-user-check text-[9px]"></i>
                            <span>Confirmar Armador Ahora</span>
                          </button>
                          <span className="text-[10px] text-slate-500 italic">
                            (Modo solo vista previa mientras falte la confirmación)
                          </span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 text-[11px] text-emerald-900 flex items-center gap-2">
                      <i className="fa-solid fa-circle-check text-emerald-600 shrink-0"></i>
                      <span>
                        <strong>Armador confirmado.</strong> Este borrador formaliza el <strong>FINAL RECAP (FIXED / CLEAN)</strong> con subjects levantados y nominación confirmada.
                      </span>
                    </div>
                  )
                ) : (
                  <div className="bg-amber-50 border border-amber-200 rounded-lg p-2.5 text-[11px] text-amber-900 flex items-center gap-2">
                    <i className="fa-solid fa-circle-info text-amber-600 shrink-0"></i>
                    <span>
                      Borrador oficial para formalizar los <strong>Main Terms</strong> de la operación con cargador y armador antes de levantar <em>subjects</em>.
                    </span>
                  </div>
                )}

                {/* Selector de Destinatario Separado (Doble Ciego) */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold uppercase text-slate-600">Destinatario Email:</span>
                      <span className="text-[9px] text-slate-400 italic">(Doble Ciego: Envíos 100% independientes)</span>
                    </div>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-[11px] shadow-2xs">
                      <button
                        type="button"
                        onClick={() => setRecapModalRecipient('charterer')}
                        className={`px-3 py-1 rounded-md font-bold transition cursor-pointer flex items-center gap-1.5 ${
                          recapModalRecipient === 'charterer'
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <i className="fa-solid fa-user-tie text-[9px]"></i>
                        <span>Solo Cargador</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRecapModalRecipient('owner')}
                        className={`px-3 py-1 rounded-md font-bold transition cursor-pointer flex items-center gap-1.5 ${
                          recapModalRecipient === 'owner'
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <i className="fa-solid fa-ship text-[9px]"></i>
                        <span>Solo Armador</span>
                      </button>
                    </div>
                  </div>

                  {/* Dirección o Advertencia si falta el email */}
                  {selectedRecipientEmail ? (
                    <div className="text-[10px] text-slate-600 flex items-center gap-1.5 pl-1">
                      <i className="fa-regular fa-envelope text-indigo-600 text-[10px]"></i>
                      <span>Enviar a:</span>
                      <span className="font-mono font-bold text-slate-800">{selectedRecipientEmail}</span>
                      <span className="text-slate-400 text-[9px]">
                        ({recapModalRecipient === 'charterer' ? 'Cargador' : 'Armador'})
                      </span>
                    </div>
                  ) : (
                    <div className="bg-amber-50 border border-amber-200 rounded-lg p-2 text-[11px] text-amber-900 flex items-center gap-2">
                      <i className="fa-solid fa-circle-exclamation text-amber-600 shrink-0"></i>
                      <span>
                        <strong>Aviso:</strong> Falta el email registrado de {recapModalRecipient === 'charterer' ? 'este cargador' : 'este armador'}. Puedes copiar el texto o ingresar la dirección directamente en tu gestor de correo.
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                    Texto del Recap (100% Editable)
                  </label>
                  <textarea
                    rows={12}
                    value={recapModalText}
                    onChange={(e) => setRecapModalText(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-[11px] font-mono leading-relaxed text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 resize-none shadow-inner"
                    spellCheck={false}
                  />
                </div>
              </div>

              <footer className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setRecapModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-slate-600 hover:bg-slate-200/70 text-xs font-bold transition cursor-pointer"
                >
                  Cerrar
                </button>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyRecapModalText}
                    className="px-3.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-800 font-bold text-xs border border-slate-300 transition shadow-2xs cursor-pointer flex items-center gap-1.5"
                    title="Copiar texto del Recap al portapapeles"
                  >
                    <i className={`fa-solid ${copiedRecapModal ? 'fa-check text-emerald-600' : 'fa-copy'}`}></i>
                    <span>{copiedRecapModal ? '✓ Copiado' : 'Copiar Recap'}</span>
                  </button>

                  {recapModalMode === 'final' && !modalIsOwnerConfirmed ? (
                    <button
                      type="button"
                      onClick={() => showNotice('Debes registrar la confirmación del armador antes de emitir y enviar el Final Recap', 'warning')}
                      className="px-4 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-600 font-bold text-xs transition cursor-pointer flex items-center gap-1.5 border border-slate-300"
                      title="Bloqueado: Se requiere confirmación previa del armador para emitir el Final Recap"
                    >
                      <i className="fa-solid fa-lock text-[11px] text-rose-500"></i>
                      <span>Bloqueado (Confirmar Armador Requerido)</span>
                    </button>
                  ) : (
                    <a
                      href={`mailto:${selectedRecipientEmail || ''}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(recapModalText)}`}
                      onClick={() => handlePersistRecap('mailto')}
                      className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition shadow-xs cursor-pointer flex items-center gap-1.5"
                      title={`Abrir cliente de correo para enviar a ${recapModalRecipient === 'charterer' ? 'Solo Cargador' : 'Solo Armador'}`}
                    >
                      <i className="fa-regular fa-envelope text-[11px]"></i>
                      <span>Enviar Recap por Email ({recapModalRecipient === 'charterer' ? 'Solo Cargador' : 'Solo Armador'})</span>
                    </a>
                  )}
                </div>
              </footer>
            </div>
          </div>
        );
      })()}

      {/* =========================================================================
          MODAL: ENVIAR BORRADOR DE RECAP AL ARMADOR (PASO 1 -> 2)
          ========================================================================= */}
      {brokerDraftRecapModalOpen && drawerFixture && (() => {
        const activeWf = pipelineWorkflowsMap[drawerFixture.id];
        const ch = activeWf?.charterer_details_json || {};

        return (
          <div
            data-modal-backdrop="true"
            className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-20 pb-4 px-3"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setBrokerDraftRecapModalOpen(false);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-[95vw] max-w-7xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            style={{ maxHeight: '92vh' }}
            >
              <header data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-gradient-to-r from-indigo-50 to-slate-50 flex items-center justify-between w-full shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center text-sm font-bold shadow-2xs">
                    <i className="fa-solid fa-paper-plane text-indigo-600"></i>
                  </div>
                  <div>
                    <h3 className="font-black text-sm text-slate-900">
                      Enviar Borrador de Recap al Armador (Sistema)
                    </h3>
                    <p className="text-[11px] text-slate-500 font-medium">
                      Paso 2: Transmitir requerimiento operativo y oferta preliminar de flete al Armador
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBrokerDraftRecapModalOpen(false)}
                  className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 cursor-pointer p-1"
                >
                  <i className="fa-solid fa-xmark text-sm"></i>
                </button>
              </header>

              <form onSubmit={handleSubmitBrokerDraftToOwner} className="flex-1 overflow-y-auto p-6 flex flex-col">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1">
                  {/* Columna Izquierda (lg:col-span-7): Formulario Términos */}
                  <div className="lg:col-span-7 space-y-4">
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                        Términos Comerciales & Flete Propuesto
                      </span>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Tarifa de Flete ($/MT) *
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            required
                            value={brokerDraftFormData.freightRateUsd}
                            onChange={(e) => setBrokerDraftFormData({ ...brokerDraftFormData, freightRateUsd: e.target.value })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold text-slate-900"
                            placeholder="ej. 28.50"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Términos de Flete
                          </label>
                          <input
                            type="text"
                            value={brokerDraftFormData.freightTerms}
                            onChange={(e) => setBrokerDraftFormData({ ...brokerDraftFormData, freightTerms: e.target.value })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-bold text-slate-800"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Ritmo de Carga (MT/día)
                          </label>
                          <input
                            type="text"
                            value={brokerDraftFormData.loadRate}
                            onChange={(e) => setBrokerDraftFormData({ ...brokerDraftFormData, loadRate: e.target.value })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-800 font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Ritmo de Descarga (MT/día)
                          </label>
                          <input
                            type="text"
                            value={brokerDraftFormData.dischargeRate}
                            onChange={(e) => setBrokerDraftFormData({ ...brokerDraftFormData, dischargeRate: e.target.value })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-800 font-mono"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Demoras ($/día)
                          </label>
                          <input
                            type="number"
                            value={brokerDraftFormData.demurrageRateUsd}
                            onChange={(e) => setBrokerDraftFormData({ ...brokerDraftFormData, demurrageRateUsd: Number(e.target.value) })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono text-slate-800"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Despacho ($/día)
                          </label>
                          <input
                            type="number"
                            value={brokerDraftFormData.despatchRateUsd}
                            onChange={(e) => setBrokerDraftFormData({ ...brokerDraftFormData, despatchRateUsd: Number(e.target.value) })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono text-slate-800"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Comisión de Bróker & Dirección
                        </label>
                        <input
                          type="text"
                          value={brokerDraftFormData.brokerageCommission}
                          onChange={(e) => setBrokerDraftFormData({ ...brokerDraftFormData, brokerageCommission: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-800"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Ley y Arbitraje
                        </label>
                        <input
                          type="text"
                          value={brokerDraftFormData.lawArbitration}
                          onChange={(e) => setBrokerDraftFormData({ ...brokerDraftFormData, lawArbitration: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-800"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Notas y Observaciones para el Armador
                        </label>
                        <textarea
                          rows={3}
                          value={brokerDraftFormData.notes}
                          onChange={(e) => setBrokerDraftFormData({ ...brokerDraftFormData, notes: e.target.value })}
                          placeholder="Indica condiciones particulares, sujetos de stem o requerimientos del buque..."
                          className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-800"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Columna Derecha (lg:col-span-5): Resumen Cargador & Requerimientos */}
                  <div className="lg:col-span-5 space-y-4">
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                        Requerimiento Oficial del Cargador
                      </span>

                      <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2 text-xs">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-slate-500 font-semibold">Ruta:</span>
                          <span className="font-bold text-slate-900">{drawerFixture.load_port} &rarr; {drawerFixture.discharge_port}</span>
                        </div>
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-slate-500 font-semibold">Mercancía:</span>
                          <span className="font-bold text-slate-900">{drawerFixture.cargo_type || ch.cargoProduct || 'Granel'}</span>
                        </div>
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-slate-500 font-semibold">Cantidad:</span>
                          <span className="font-mono font-bold text-indigo-700">{Number(drawerFixture.quantity_mt || ch.cargoQtyMt || 0).toLocaleString()} MT</span>
                        </div>
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-slate-500 font-semibold">Armador Vinculado:</span>
                          <span className="font-bold text-slate-900">{drawerFixture.linked_owner_name || drawerFixture.owner_name || 'Armador Asignado'}</span>
                        </div>
                      </div>

                      {ch.restrictions && (
                        <div className="p-3 bg-amber-50 rounded-lg border border-amber-200 text-xs text-amber-900 space-y-1">
                          <span className="font-bold text-[10px] uppercase block text-amber-800">Restricciones de Calado / Terminal:</span>
                          <p className="text-[11px]">{ch.restrictions}</p>
                        </div>
                      )}

                      {Array.isArray(ch.requestedClauses) && ch.requestedClauses.length > 0 && (
                        <div className="p-3 bg-blue-50 rounded-lg border border-blue-200 text-xs text-blue-900 space-y-1">
                          <span className="font-bold text-[10px] uppercase block text-blue-800">Cláusulas Solicitadas por Cargador:</span>
                          <ul className="list-disc pl-4 text-[11px] space-y-0.5">
                            {ch.requestedClauses.map((c, i) => (
                              <li key={i}>{c}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <footer className="pt-4 mt-4 border-t border-slate-200 flex items-center justify-between shrink-0">
                  <button
                    type="button"
                    onClick={() => setBrokerDraftRecapModalOpen(false)}
                    className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 text-xs font-bold transition cursor-pointer"
                  >
                    Cancelar
                  </button>

                  <button
                    type="submit"
                    disabled={isDispatchingWorkflow}
                    className="px-5 py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 text-white font-black text-xs transition shadow-xs cursor-pointer flex items-center gap-2"
                  >
                    {isDispatchingWorkflow ? (
                      <>
                        <i className="fa-solid fa-spinner fa-spin"></i>
                        <span>Transmitiendo al Armador...</span>
                      </>
                    ) : (
                      <>
                        <i className="fa-solid fa-paper-plane text-xs"></i>
                        <span>Enviar Borrador de Recap al Armador (Sistema)</span>
                      </>
                    )}
                  </button>
                </footer>
              </form>
            </div>
          </div>
        );
      })()}

      {/* =========================================================================
          MODAL: CONSOLIDAR RECAP FINAL AL CARGADOR (PASO 3 -> 4)
          ========================================================================= */}
      {brokerConsolidateModalOpen && drawerFixture && (() => {
        const activeWf = pipelineWorkflowsMap[drawerFixture.id];
        const ow = activeWf?.owner_proposal_json || {};

        return (
          <div
            data-modal-backdrop="true"
            className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-20 pb-4 px-3"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setBrokerConsolidateModalOpen(false);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-[95vw] max-w-7xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            style={{ maxHeight: '92vh' }}
            >
              <header data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-gradient-to-r from-purple-50 to-slate-50 flex items-center justify-between w-full shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center text-sm font-bold shadow-2xs">
                    <i className="fa-solid fa-ship text-purple-700"></i>
                  </div>
                  <div>
                    <h3 className="font-black text-sm text-slate-900">
                      Consolidar y Enviar Fixture Recap Definitivo al Cargador
                    </h3>
                    <p className="text-[11px] text-slate-500 font-medium">
                      Paso 4: Buque nominado por Armador formalizado · Confirmación de flete y comisión protegida
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setBrokerConsolidateModalOpen(false)}
                  className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 cursor-pointer p-1"
                >
                  <i className="fa-solid fa-xmark text-sm"></i>
                </button>
              </header>

              <form onSubmit={handleSubmitBrokerConsolidateFinal} className="flex-1 overflow-y-auto p-6 flex flex-col">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1">
                  {/* Columna Izquierda (lg:col-span-7): Buque Nominado & Condiciones */}
                  <div className="lg:col-span-7 space-y-4">
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                      <span className="text-[10px] font-black uppercase tracking-wider text-purple-900 block">
                        Buque Nominado por el Armador (Sustituyendo TBN)
                      </span>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Nombre del Buque *
                          </label>
                          <input
                            type="text"
                            required
                            value={brokerConsolidateFormData.vesselName}
                            onChange={(e) => setBrokerConsolidateFormData({ ...brokerConsolidateFormData, vesselName: e.target.value })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono font-black text-indigo-950"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Número IMO *
                          </label>
                          <input
                            type="text"
                            required
                            value={brokerConsolidateFormData.vesselImo}
                            onChange={(e) => setBrokerConsolidateFormData({ ...brokerConsolidateFormData, vesselImo: e.target.value })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono font-bold text-slate-800"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Bandera
                          </label>
                          <input
                            type="text"
                            value={brokerConsolidateFormData.flag}
                            onChange={(e) => setBrokerConsolidateFormData({ ...brokerConsolidateFormData, flag: e.target.value })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-800"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            DWT (MT)
                          </label>
                          <input
                            type="text"
                            value={brokerConsolidateFormData.dwt}
                            onChange={(e) => setBrokerConsolidateFormData({ ...brokerConsolidateFormData, dwt: e.target.value })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono text-slate-800"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Clase / Grúas
                          </label>
                          <input
                            type="text"
                            value={brokerConsolidateFormData.gears}
                            onChange={(e) => setBrokerConsolidateFormData({ ...brokerConsolidateFormData, gears: e.target.value })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-800"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Flete Definitivo ($/MT) *
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            required
                            value={brokerConsolidateFormData.freightRateUsd}
                            onChange={(e) => setBrokerConsolidateFormData({ ...brokerConsolidateFormData, freightRateUsd: e.target.value })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs font-mono font-black text-sky-900"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Base de Flete
                          </label>
                          <input
                            type="text"
                            value={brokerConsolidateFormData.freightBase}
                            onChange={(e) => setBrokerConsolidateFormData({ ...brokerConsolidateFormData, freightBase: e.target.value })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-800"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Ventana Laycan Inicio
                          </label>
                          <input
                            type="date"
                            value={brokerConsolidateFormData.laycanStart?.slice(0, 10)}
                            onChange={(e) => setBrokerConsolidateFormData({ ...brokerConsolidateFormData, laycanStart: e.target.value })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-800"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                            Ventana Laycan Cancelación
                          </label>
                          <input
                            type="date"
                            value={brokerConsolidateFormData.laycanEnd?.slice(0, 10)}
                            onChange={(e) => setBrokerConsolidateFormData({ ...brokerConsolidateFormData, laycanEnd: e.target.value })}
                            className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-800"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Comisión Comercial Protegida
                        </label>
                        <input
                          type="text"
                          value={brokerConsolidateFormData.brokerageCommission}
                          onChange={(e) => setBrokerConsolidateFormData({ ...brokerConsolidateFormData, brokerageCommission: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-lg p-2 text-xs text-slate-800 font-bold"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Columna Derecha (lg:col-span-5): Datos Propuesta Armador */}
                  <div className="lg:col-span-5 space-y-4">
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                        Detalles Transmitidos por el Armador
                      </span>

                      <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2 text-xs">
                        <div>
                          <span className="text-slate-400 block text-[10px] uppercase font-bold">Razón Social Armador:</span>
                          <span className="font-bold text-slate-900">{ow.ownerLegalName} ({ow.ownerTaxId || 'N/D'})</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[10px] uppercase font-bold">Club P&I:</span>
                          <span className="font-bold text-slate-800">{ow.piClub || 'Auditado'}</span>
                        </div>
                        <div>
                          <span className="text-slate-400 block text-[10px] uppercase font-bold">Cuenta de Flete:</span>
                          <span className="font-mono text-slate-800 text-[11px]">{ow.freightBankAccount || 'Registrada en expediente'}</span>
                        </div>
                      </div>

                      {Array.isArray(ow.riderClauses) && ow.riderClauses.length > 0 && (
                        <div className="p-3 bg-purple-50 rounded-lg border border-purple-200 text-xs text-purple-900 space-y-1">
                          <span className="font-bold text-[10px] uppercase block text-purple-800">Rider Clauses del Armador:</span>
                          <ul className="list-disc pl-4 text-[11px] space-y-0.5">
                            {ow.riderClauses.map((c, i) => (
                              <li key={i}>{c}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <footer className="pt-4 mt-4 border-t border-slate-200 flex items-center justify-between shrink-0">
                  <button
                    type="button"
                    onClick={() => setBrokerConsolidateModalOpen(false)}
                    className="px-4 py-2 rounded-lg text-slate-600 hover:bg-slate-100 text-xs font-bold transition cursor-pointer"
                  >
                    Cancelar
                  </button>

                  <button
                    type="submit"
                    disabled={isDispatchingWorkflow}
                    className="px-5 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white font-black text-xs transition shadow-xs cursor-pointer flex items-center gap-2"
                  >
                    {isDispatchingWorkflow ? (
                      <>
                        <i className="fa-solid fa-spinner fa-spin"></i>
                        <span>Transmitiendo al Cargador...</span>
                      </>
                    ) : (
                      <>
                        <i className="fa-solid fa-check-double text-xs"></i>
                        <span>Enviar Fixture Recap Definitivo al Cargador</span>
                      </>
                    )}
                  </button>
                </footer>
              </form>
            </div>
          </div>
        );
      })()}

      {/* =========================================================================
          MODAL: VISOR DE CHARTER PARTY (GENCON 94)
          ========================================================================= */}
      {brokerCpViewModalOpen && drawerFixture && (() => {
        const activeWf = pipelineWorkflowsMap[drawerFixture.id];
        const cpDoc = activeWf?.cp_document_text || 'Documento no generado aún.';
        const cpNumber = activeWf?.charter_party_number || `CP-${drawerFixture.id}`;
        const ownerVerified = Boolean(activeWf?.owner_cp_verified_at);
        const chartererVerified = Boolean(activeWf?.charterer_cp_verified_at);

        return (
          <div
            data-modal-backdrop="true"
            className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-20 pb-4 px-3"
            role="dialog"
            aria-modal="true"
            onClick={(e) => {
              if (e.target === e.currentTarget) setBrokerCpViewModalOpen(false);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-[95vw] max-w-7xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
            style={{ maxHeight: '92vh' }}
            >
              <header data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between w-full shrink-0">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center text-sm font-bold shadow-2xs">
                    <i className="fa-solid fa-file-contract text-blue-700"></i>
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-black text-sm text-slate-900">
                        Visor de Charter Party — GENCON 1994
                      </h3>
                      <span className="font-mono text-[10px] font-bold bg-blue-100 text-blue-900 px-2 py-0.5 rounded">
                        {cpNumber}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                      Póliza oficial SeaCharter Standard · Expediente #{drawerFixture.id}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 ml-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      const renderedHtml = activeWf?.charter_party_json?.editorState?.renderedHtml || activeWf?.charter_party_json?.renderedHtml;
                      printCleanGenconDocument({
                        html: renderedHtml,
                        text: cpDoc,
                        title: `SeaCharter Core PRO - Charter Party ${cpNumber}`,
                        sealInfo: activeWf?.workflow_stage === 'CP_FINAL_ISSUED' ? {
                          isFinal: true,
                          cpNumber: activeWf.charter_party_number,
                          issuedAt: activeWf.cp_final_issued_at,
                          ownerVerifiedAt: activeWf.owner_cp_verified_at,
                          chartererVerifiedAt: activeWf.charterer_cp_verified_at,
                        } : null,
                      });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    <i className="fa-solid fa-print"></i>
                    <span>PDF / Imprimir</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setBrokerCpViewModalOpen(false)}
                    className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 cursor-pointer p-1"
                  >
                    <i className="fa-solid fa-xmark text-sm"></i>
                  </button>
                </div>
              </header>

              <div className="flex-1 overflow-y-auto p-6 flex flex-col">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1">
                  {/* Columna Izquierda (lg:col-span-4): Estado y Acciones */}
                  <div className="lg:col-span-4 space-y-4">
                    <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                        Estado de Verificación C/P
                      </span>

                      <div className="space-y-2 text-xs">
                        <div className={`p-2.5 rounded-lg border flex items-center justify-between ${
                          ownerVerified ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-slate-100 border-slate-300 text-slate-600'
                        }`}>
                          <span className="font-bold">Armador:</span>
                          <span className="font-mono text-[10px]">{ownerVerified ? 'Verificado OK' : 'Pendiente'}</span>
                        </div>

                        <div className={`p-2.5 rounded-lg border flex items-center justify-between ${
                          chartererVerified ? 'bg-emerald-50 border-emerald-300 text-emerald-900' : 'bg-slate-100 border-slate-300 text-slate-600'
                        }`}>
                          <span className="font-bold">Cargador:</span>
                          <span className="font-mono text-[10px]">{chartererVerified ? 'Verificado OK' : 'Pendiente'}</span>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-200 space-y-2">
                        <button
                          type="button"
                          onClick={() => {
                            setBrokerCpViewModalOpen(false);
                            handleBrokerOpenEditor(activeWf);
                          }}
                          className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs transition flex items-center justify-center gap-2 cursor-pointer shadow-2xs"
                        >
                          <i className="fa-solid fa-pen-ruler text-xs"></i>
                          <span>Abrir y Redactar C/P en Editor GENCON 94</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDispatchEmailToParty(activeWf?.id, 'OWNER')}
                          className="w-full py-2 px-3 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <i className="fa-regular fa-envelope"></i>
                          <span>📧 Enviar C/P por Email al Armador</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDispatchEmailToParty(activeWf?.id, 'CHARTERER')}
                          className="w-full py-2 px-3 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 font-bold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <i className="fa-regular fa-envelope"></i>
                          <span>📧 Enviar C/P por Email al Cargador</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Columna Derecha (lg:col-span-8): Documento Formal */}
                  <div className="lg:col-span-8 flex flex-col min-h-0">
                    {activeWf?.charter_party_json?.editorState?.renderedHtml || activeWf?.charter_party_json?.renderedHtml ? (
                      <div className="p-4 bg-white text-slate-900 border border-slate-300 rounded-xl overflow-y-auto max-h-[540px] shadow-inner flex-1 text-xs">
                        <div
                          className="gencon-rendered-container w-full notranslate"
                          translate="no"
                          dangerouslySetInnerHTML={{
                            __html: stabilizeGenconHtml(activeWf?.charter_party_json?.editorState?.renderedHtml || activeWf?.charter_party_json?.renderedHtml, activeWf, drawerFixture)
                          }}
                        />
                      </div>
                    ) : (
                      <pre className="p-4 bg-slate-900 text-slate-100 rounded-xl text-[11px] font-mono leading-relaxed whitespace-pre-wrap overflow-y-auto max-h-[540px] shadow-inner flex-1">
                        {cpDoc}
                      </pre>
                    )}
                  </div>
                </div>
              </div>

              <footer className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setBrokerCpViewModalOpen(false)}
                  className="px-4 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-800 text-white font-bold text-xs transition cursor-pointer"
                >
                  Cerrar
                </button>
              </footer>
            </div>
          </div>
        );
      })()}
      <input
        type="file"
        ref={brokerMandateFileInputRef}
        onChange={handleBrokerMandateFileChange}
        accept=".pdf,.png,.jpg,.jpeg,.webp"
        className="hidden"
      />
    </div>
  );
}

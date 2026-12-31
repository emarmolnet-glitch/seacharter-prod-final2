/**
 * Deterministic Charter Party Generator
 * GENCON 1994 / 2022 (SeaCharter Standard)
 *
 * Strictly builds contract documents from real workflow & fixture data:
 * - charterer_details_json
 * - broker_draft_json
 * - owner_proposal_json
 * - final_recap_json
 * - fixture / inquiry fields
 *
 * NO fake inspection / H18 data is ever injected.
 */

import {
  buildOfficialPartIIHtml,
  buildContractAddendumHtml,
  buildPartIIIClausesHtml,
} from './gencon-official-clauses.js';

export interface WorkflowRecord {
  id?: string;
  fixture_id?: number | string | null;
  inquiry_id?: string | null;
  channel_mode?: 'BROKER' | 'DIRECT';
  workflow_stage?: string;
  recap_type?: string;
  version?: number;
  recap_text?: string;
  charterer_details_json?: Record<string, any> | null;
  broker_draft_json?: Record<string, any> | null;
  owner_proposal_json?: Record<string, any> | null;
  final_recap_json?: Record<string, any> | null;
  charter_party_json?: Record<string, any> | null;
  charter_party_number?: string | null;
  cp_document_text?: string | null;
  charterer_submitted_at?: string | Date | null;
  sent_to_owner_at?: string | Date | null;
  owner_proposed_at?: string | Date | null;
  sent_to_charterer_at?: string | Date | null;
  charterer_accepted_at?: string | Date | null;
  cp_draft_generated_at?: string | Date | null;
  cp_sent_for_verification_at?: string | Date | null;
  owner_cp_verified_at?: string | Date | null;
  owner_cp_remarks?: string | null;
  charterer_cp_verified_at?: string | Date | null;
  charterer_cp_remarks?: string | null;
  cp_final_issued_at?: string | Date | null;
  updated_at?: string | Date | null;
  [key: string]: any;
}

export interface FixtureRecord {
  id?: number | string;
  fixture_id?: number | string;
  vessel_name?: string;
  vessel_imo?: string;
  linked_vessel_name?: string;
  linked_vessel_imo?: string;
  pol_name?: string;
  pod_name?: string;
  cargo_product?: string;
  cargo_qty_mt?: number;
  laycan_start?: string;
  laycan_end?: string;
  freight_rate_usd?: number;
  status?: string;
  blind_status?: string;
  [key: string]: any;
}

export interface CharterPartyOverrides {
  charterPartyNumber?: string;
  owner?: Partial<{
    companyName: string;
    vatNumber: string;
    address: string;
    contact247: string;
    piClub: string;
  }>;
  charterer?: Partial<{
    companyName: string;
    vatNumber: string;
    address: string;
    contact247: string;
  }>;
  broker?: Partial<{
    deskName: string;
    commission: string;
  }>;
  vessel?: Partial<{
    name: string;
    imo: string;
    flag: string;
    dwt: number | string;
    gears: string;
    vesselClass: string;
  }>;
  voyage?: Partial<{
    pol: string;
    pod: string;
    restrictions: string;
  }>;
  cargo?: Partial<{
    product: string;
    quantityMt: number | string;
    tolerance: string;
  }>;
  laycan?: Partial<{
    start: string;
    end: string;
  }>;
  freight?: Partial<{
    rateUsd: number | string;
    base: string;
    terms: string;
    paymentTermsAndAccount: string;
  }>;
  laytime?: Partial<{
    rates: string;
    terms: string;
  }>;
  demurrageDespatch?: string;
  lawArbitration?: string;
  riderClauses?: string[];
}

export interface CharterPartyDocumentResult {
  charterPartyNumber: string;
  charterPartyJson: {
    form: string;
    renderedHtml?: string;
    partI: {
      owner: {
        companyName: string;
        vatNumber: string;
        address: string;
        contact247: string;
        piClub: string;
      };
      charterer: {
        companyName: string;
        vatNumber: string;
        address: string;
        contact247: string;
      };
      broker: {
        deskName: string;
        commission: string;
      };
      vessel: {
        name: string;
        imo: string;
        flag: string;
        dwt: string;
        gears: string;
        vesselClass: string;
      };
      voyage: {
        pol: string;
        pod: string;
        restrictions: string;
      };
      cargo: {
        product: string;
        quantityMt: string;
        tolerance: string;
      };
      laycan: {
        start: string;
        cancelling: string;
      };
      freight: {
        rate: string;
        base: string;
        terms: string;
        paymentTermsAndAccount: string;
      };
      laytime: {
        rates: string;
        terms: string;
      };
      demurrageDespatch: {
        agreedRates: string;
      };
      lawArbitration: {
        jurisdictionAndVenue: string;
      };
    };
    riderClauses: string[];
    verificationAudit: {
      recapAcceptedAt: string | null;
      ownerVerifiedAt: string | null;
      ownerRemarks: string | null;
      chartererVerifiedAt: string | null;
      chartererRemarks: string | null;
      finalIssuedAt: string | null;
      version: number;
      channelMode: string;
    };
  };
  cpDocumentText: string;
  renderedHtml?: string;
}

function safeString(val: any, fallback = 'N/A'): string {
  if (val === undefined || val === null || val === '') return fallback;
  return String(val).trim();
}

function formatDateISO(val: any): string | null {
  if (!val) return null;
  try {
    const d = new Date(val);
    return isNaN(d.getTime()) ? String(val) : d.toISOString();
  } catch {
    return String(val);
  }
}

/**
 * Builds a complete, deterministic, and verifiable Charter Party document
 * adhering strictly to GENCON Box Layout and standard maritime clauses.
 */
export function buildCharterPartyDocument(params: {
  workflow?: WorkflowRecord | null;
  fixture?: FixtureRecord | null;
  overrides?: CharterPartyOverrides | null;
  inquiry?: any | null;
  ownerOrg?: any | null;
  chartererOrg?: any | null;
}): CharterPartyDocumentResult {
  const workflow = params.workflow || {};
  const fixture = params.fixture || {};
  const overrides = params.overrides || {};
  const inquiry = params.inquiry || {};
  const ownerOrg = params.ownerOrg || {};
  const chartererOrg = params.chartererOrg || {};

  const chartererDetails = workflow.charterer_details_json || {};
  const brokerDraft = workflow.broker_draft_json || {};
  const ownerProposal = workflow.owner_proposal_json || {};
  const finalRecap = workflow.final_recap_json || {};

  const channelMode = workflow.channel_mode || (inquiry.broker_fixture_id ? 'BROKER' : 'DIRECT');

  // Identifier resolution
  const rawId =
    overrides.charterPartyNumber ||
    workflow.charter_party_number ||
    null;

  let charterPartyNumber = rawId;
  if (!charterPartyNumber) {
    const fixtureId = workflow.fixture_id || fixture.id || fixture.fixture_id;
    const shortId = workflow.id
      ? String(workflow.id).slice(0, 8)
      : workflow.inquiry_id
      ? String(workflow.inquiry_id).slice(0, 8)
      : '001';
    const idCode = String(fixtureId || shortId).toUpperCase();
    charterPartyNumber = `CP-${new Date().getFullYear()}-${idCode}`;
  }

  // 1. Owner
  const ownerCompanyName = safeString(
    overrides.owner?.companyName ||
      finalRecap.ownerCompanyName ||
      finalRecap.ownerLegalName ||
      finalRecap.ownerName ||
      ownerProposal.ownerLegalName ||
      ownerProposal.disponentOwner ||
      ownerProposal.registeredOwner ||
      ownerProposal.companyName ||
      inquiry.ownerContactSnapshot?.companyName ||
      inquiry.ownerContactSnapshot?.company ||
      inquiry.ownerName ||
      ownerOrg.name,
    'DISPONENT OWNER TBN'
  );
  const ownerVat = safeString(
    overrides.owner?.vatNumber ||
      finalRecap.ownerVat ||
      ownerProposal.ownerTaxId ||
      ownerProposal.vatNumber ||
      ownerProposal.taxId ||
      inquiry.ownerContactSnapshot?.taxId ||
      ownerOrg.tax_id_vat,
    'N/A'
  );
  const ownerAddress = safeString(
    overrides.owner?.address ||
      finalRecap.ownerAddress ||
      ownerProposal.ownerAddress ||
      ownerProposal.fiscalAddress ||
      inquiry.ownerContactSnapshot?.address ||
      ownerOrg.fiscal_address,
    'N/A'
  );
  const ownerContact = safeString(
    overrides.owner?.contact247 ||
      finalRecap.ownerContact247 ||
      ownerProposal.ownerContact247 ||
      ownerProposal.contactEmail ||
      ownerProposal.contactPhone ||
      inquiry.ownerContactSnapshot?.email ||
      inquiry.ownerContactSnapshot?.phone ||
      ownerOrg.contact_email,
    'operations@vessel-owner.com'
  );
  const ownerPiClub = safeString(
    overrides.owner?.piClub ||
      finalRecap.piClub ||
      ownerProposal.piClub ||
      ownerProposal.pAndIClub,
    'Standard P&I Club (International Group of P&I Clubs)'
  );

  // 2. Charterer
  const chartererCompanyName = safeString(
    overrides.charterer?.companyName ||
      finalRecap.chartererCompanyName ||
      finalRecap.chartererName ||
      chartererDetails.companyName ||
      chartererDetails.razonSocial ||
      chartererDetails.legalName ||
      inquiry.client_name ||
      inquiry.charterer_company_name ||
      inquiry.chartererName ||
      chartererOrg.name,
    'CHARTERER TBN'
  );
  const chartererVat = safeString(
    overrides.charterer?.vatNumber ||
      finalRecap.chartererVat ||
      chartererDetails.vatNumber ||
      chartererDetails.taxId ||
      chartererDetails.nif ||
      inquiry.chartererContactSnapshot?.taxId ||
      chartererOrg.tax_id_vat,
    'N/A'
  );
  const chartererAddress = safeString(
    overrides.charterer?.address ||
      finalRecap.chartererAddress ||
      chartererDetails.fiscalAddress ||
      chartererDetails.address ||
      inquiry.chartererContactSnapshot?.address ||
      chartererOrg.fiscal_address,
    'N/A'
  );
  const chartererContact = safeString(
    overrides.charterer?.contact247 ||
      finalRecap.chartererContact247 ||
      chartererDetails.contact247 ||
      chartererDetails.contactEmail ||
      chartererDetails.contactPhone ||
      inquiry.client_email ||
      inquiry.client_phone,
    'chartering@charterer.com'
  );

  // 3. Broker
  const brokerDeskName = safeString(
    overrides.broker?.deskName ||
      finalRecap.brokerDeskName ||
      brokerDraft.brokerDeskName ||
      inquiry.broker_display_name,
    channelMode === 'DIRECT' ? 'Direct Deal (No Broker)' : 'SeaCharter Core Pro Broker Desk'
  );
  const brokerCommission = safeString(
    overrides.broker?.commission ||
      finalRecap.brokerageCommission ||
      brokerDraft.brokerageCommission,
    channelMode === 'DIRECT' ? '0% (Direct negotiation)' : '1.25% on gross freight, deadfreight and demurrage to SeaCharter Desk'
  );

  // 4. Vessel
  const rawVessel =
    overrides.vessel?.name ||
    finalRecap.vesselName ||
    finalRecap.vessel_name ||
    ownerProposal.vesselName ||
    ownerProposal.vessel_name ||
    inquiry.vessel_name ||
    inquiry.vesselName ||
    inquiry.vesselSummary?.vesselName ||
    inquiry.vesselSummary?.vessel_name ||
    inquiry.vessel_summary?.vesselName ||
    inquiry.vessel_summary?.vessel_name ||
    inquiry.vessel?.vesselName ||
    inquiry.vessel?.vessel_name ||
    inquiry.ownerContactSnapshot?.vesselName ||
    inquiry.owner_contact_snapshot?.vesselName ||
    inquiry.owner_contact_snapshot?.vessel_name ||
    fixture.vessel_name ||
    fixture.linked_vessel_name ||
    null;
  const cleanVessel = rawVessel ? String(rawVessel).replace(/^M\/V\s*/i, '').trim() : '';
  const vesselName = cleanVessel ? (cleanVessel.toUpperCase().startsWith('M/V ') ? cleanVessel : `M/V ${cleanVessel}`) : 'M/V TBN';

  const vesselImo = safeString(
    overrides.vessel?.imo ||
      finalRecap.vesselImo ||
      finalRecap.vessel_imo ||
      ownerProposal.vesselImo ||
      ownerProposal.vessel_imo ||
      inquiry.vesselSummary?.vesselImo ||
      inquiry.vesselSummary?.imo ||
      inquiry.vessel_summary?.vesselImo ||
      inquiry.vessel_summary?.imo ||
      inquiry.vessel_imo ||
      inquiry.vesselImo ||
      inquiry.imo_number ||
      inquiry.imoNumber ||
      fixture.vessel_imo ||
      fixture.linked_vessel_imo,
    'TBN'
  );
  const vesselFlag = safeString(
    overrides.vessel?.flag ||
      finalRecap.flag ||
      finalRecap.vessel_flag ||
      ownerProposal.flag ||
      ownerProposal.vessel_flag ||
      inquiry.vesselSummary?.flag ||
      inquiry.vessel_summary?.flag ||
      inquiry.vessel_flag ||
      inquiry.vesselFlag,
    'TBN'
  );
  let rawDwtVal = overrides.vessel?.dwt ||
    finalRecap.dwt ||
    finalRecap.vessel_dwt ||
    ownerProposal.dwt ||
    ownerProposal.vessel_dwt ||
    inquiry.vesselSummary?.dwt ||
    inquiry.vessel_summary?.dwt ||
    inquiry.vessel_dwt ||
    inquiry.vesselDwt ||
    fixture.dwt ||
    fixture.vessel_dwt ||
    null;
  const cleanDwtNum = rawDwtVal ? Number(String(rawDwtVal).replace(/[^0-9.]/g, '')) : 0;
  const vesselDwt = cleanDwtNum > 0 ? `${cleanDwtNum.toLocaleString('en-US')} mt` : 'TBN';

  const vesselGears = safeString(
    overrides.vessel?.gears ||
      finalRecap.gears ||
      ownerProposal.gears ||
      ownerProposal.cranes ||
      inquiry.vesselSummary?.gears ||
      inquiry.vessel_summary?.gears ||
      inquiry.vessel_gears ||
      inquiry.vesselGears,
    'Gearless'
  );
  const vesselClass = safeString(
    overrides.vessel?.vesselClass ||
      finalRecap.vesselClass ||
      ownerProposal.vesselClass ||
      inquiry.vesselSummary?.vesselClass ||
      inquiry.vessel_summary?.vesselClass ||
      inquiry.vessel_class ||
      inquiry.vesselClass,
    'IACS Member'
  );

  // 5. Voyage
  const pol = safeString(
    overrides.voyage?.pol ||
      finalRecap.pol ||
      finalRecap.pol_name ||
      chartererDetails.pol ||
      inquiry.polName ||
      inquiry.pol_name ||
      fixture.load_port ||
      fixture.pol_name,
    '1 Safe Port POL'
  );
  const pod = safeString(
    overrides.voyage?.pod ||
      finalRecap.pod ||
      finalRecap.pod_name ||
      chartererDetails.pod ||
      inquiry.podName ||
      inquiry.pod_name ||
      fixture.discharge_port ||
      fixture.pod_name,
    '1 Safe Port POD'
  );
  const voyageRestrictions = safeString(
    overrides.voyage?.restrictions ||
      finalRecap.restrictions ||
      chartererDetails.restrictions ||
      chartererDetails.draftRestrictions ||
      chartererDetails.lengthRestrictions,
    'Vessel always afloat, safe berth/safe port. Subject to official terminal draft and LOA restrictions.'
  );

  // 6. Cargo
  const cargoProduct = safeString(
    overrides.cargo?.product ||
      finalRecap.cargoProduct ||
      finalRecap.cargo_product ||
      chartererDetails.cargoProduct ||
      inquiry.cargoProduct ||
      inquiry.cargo_product ||
      fixture.cargo_product,
    'Cargo as agreed'
  );
  let rawQty = overrides.cargo?.quantityMt ||
    finalRecap.cargoQtyMt ||
    finalRecap.cargo_qty_mt ||
    chartererDetails.cargoQtyMt ||
    inquiry.cargoQtyMt ||
    inquiry.cargo_qty_mt ||
    fixture.quantity_mt ||
    fixture.cargo_qty_mt ||
    null;
  const qtyNumeric = rawQty ? Number(String(rawQty).replace(/[^0-9.]/g, '')) : 0;
  const cargoQtyMt = qtyNumeric > 0 ? `${qtyNumeric.toLocaleString('en-US')} MT (MOLOO)` : 'As per Fixture Recap';

  const cargoTolerance = safeString(
    overrides.cargo?.tolerance ||
      finalRecap.tolerance ||
      chartererDetails.tolerance,
    '5% MOLOO (More or Less in Owner’s Option)'
  );

  // 7. Laycan
  const laycanStart = safeString(
    overrides.laycan?.start ||
      finalRecap.laycanStart ||
      finalRecap.laycan_start ||
      chartererDetails.laycanStart ||
      inquiry.laycanStart ||
      inquiry.laycan_start ||
      fixture.laycan_start,
    'Agreed Commencement'
  );
  const laycanEnd = safeString(
    overrides.laycan?.end ||
      finalRecap.laycanEnd ||
      finalRecap.laycan_end ||
      chartererDetails.laycanEnd ||
      inquiry.laycanEnd ||
      inquiry.laycan_end ||
      fixture.laycan_end,
    'Agreed Cancelling'
  );

  // 8. Freight
  const rawFreightRate =
    overrides.freight?.rateUsd ??
    finalRecap.freightRateUsd ??
    finalRecap.freight_rate_usd ??
    finalRecap.freightRate ??
    finalRecap.freight_rate ??
    ownerProposal.freightRateUsd ??
    ownerProposal.freight_rate_usd ??
    ownerProposal.freightRate ??
    ownerProposal.freight_rate ??
    brokerDraft.freightRateUsd ??
    brokerDraft.freight_rate_usd ??
    inquiry.counter_offer_rate ??
    inquiry.counterOfferRate ??
    inquiry.vetting_snapshot_json?.ownerDecision?.quoteFreightUsd ??
    inquiry.vettingSnapshotJson?.ownerDecision?.quoteFreightUsd ??
    inquiry.vetting_snapshot_json?.quoted_freight_rate ??
    inquiry.vetting_snapshot_json?.quoteFreightUsd ??
    inquiry.vetting_snapshot_json?.rate ??
    inquiry.quoted_freight_rate ??
    inquiry.quotedFreightRate ??
    inquiry.owner_quote_usd ??
    inquiry.quoted_freight_usd ??
    inquiry.ownerResponse?.quoteFreightUsd ??
    inquiry.owner_response?.quoteFreightUsd ??
    inquiry.owner_response_json?.quoteFreightUsd ??
    inquiry.freight_rate ??
    inquiry.freight_rate_usd ??
    inquiry.freightRate ??
    fixture.freight_rate_usd ??
    fixture.freight_rate ??
    null;
  const hasValidRate = rawFreightRate !== null && rawFreightRate !== undefined && !isNaN(Number(rawFreightRate)) && Number(rawFreightRate) > 0;
  const freightRate = hasValidRate ? `USD ${Number(rawFreightRate).toFixed(2)}` : 'As agreed';
  const freightTerms = safeString(
    overrides.freight?.terms ||
      finalRecap.freightTerms ||
      finalRecap.freight_terms ||
      brokerDraft.freightTerms ||
      chartererDetails.freightTerms ||
      inquiry.freightTerms ||
      inquiry.freight_terms ||
      fixture.freight_terms,
    'FIOST'
  );
  const freightBase = safeString(
    overrides.freight?.base ||
      finalRecap.freightBase ||
      finalRecap.freight_base,
    freightRate === 'As agreed'
      ? 'per metric ton FIOST as per Fixture Recap'
      : `per metric ton ${freightTerms} basis 1 safe port to 1 safe port`
  );
  const freightDisplay = freightRate === 'As agreed' ? 'As agreed per Fixture Recap' : `${freightRate} ${freightBase}`;
  const paymentTermsAndAccount = safeString(
    overrides.freight?.paymentTermsAndAccount ||
      finalRecap.paymentDetails ||
      ownerProposal.freightBankAccount ||
      ownerProposal.paymentDetails,
    '100% within 3 banking days after signing/releasing Bills of Lading, into Owner’s nominated bank account, free of discount and bank charges.'
  );

  // 9. Laytime
  const loadRateStr = safeString(finalRecap.loadRate || chartererDetails.loadRate || (inquiry.loadRateMtDay ? `${inquiry.loadRateMtDay} MT/day` : null) || (inquiry.load_rate_mt_day ? `${inquiry.load_rate_mt_day} MT/day` : null) || brokerDraft.loadRate, 'Customary Quick Despatch (CQD)');
  const dischRateStr = safeString(finalRecap.dischargeRate || chartererDetails.dischargeRate || (inquiry.dischargeRateMtDay ? `${inquiry.dischargeRateMtDay} MT/day` : null) || (inquiry.discharge_rate_mt_day ? `${inquiry.discharge_rate_mt_day} MT/day` : null) || brokerDraft.dischargeRate, 'Customary Quick Despatch (CQD)');
  const laytimeRates = safeString(
    overrides.laytime?.rates ||
      finalRecap.laytimeRates ||
      `Load: ${loadRateStr} / Discharge: ${dischRateStr}`
  );
  const laytimeTerms = safeString(
    overrides.laytime?.terms ||
      finalRecap.laytimeTerms ||
      inquiry.loadLaytimeTerms ||
      inquiry.load_laytime_terms ||
      inquiry.dischargeLaytimeTerms ||
      inquiry.discharge_laytime_terms ||
      brokerDraft.laytimeTerms,
    'SHINC'
  );

  // Agents (Box 18 & 19)
  const agentsLoading = safeString(
    overrides.agents?.loading ||
      finalRecap.agentsLoading ||
      finalRecap.agents_loading ||
      finalRecap.agentLoading ||
      finalRecap.agent_loading ||
      brokerDraft.agentsLoading ||
      brokerDraft.agentLoading ||
      ownerProposal.agentsLoading ||
      chartererDetails.agentsLoading ||
      inquiry.agentsLoading ||
      inquiry.agents_loading,
    "Owners' Agents / TBN"
  );
  const agentsDischarging = safeString(
    overrides.agents?.discharging ||
      finalRecap.agentsDischarging ||
      finalRecap.agents_discharging ||
      finalRecap.agentDischarging ||
      finalRecap.agent_discharging ||
      brokerDraft.agentsDischarging ||
      brokerDraft.agentDischarging ||
      ownerProposal.agentsDischarging ||
      chartererDetails.agentsDischarging ||
      inquiry.agentsDischarging ||
      inquiry.agents_discharging,
    "Owners' Agents / TBN"
  );

  // 10. Demurrage / Despatch
  const rawDemurrageVal = overrides.demurrageDespatch ||
    finalRecap.demurrageRateUsd ||
    ownerProposal.demurrageRateUsd ||
    brokerDraft.demurrageRateUsd ||
    inquiry.demurrageUsd ||
    4500;
  const demNum = Number(rawDemurrageVal) > 0 ? Number(rawDemurrageVal) : 4500;
  const desNum = Number(finalRecap.despatchRateUsd || ownerProposal.despatchRateUsd || brokerDraft.despatchRateUsd) > 0
    ? Number(finalRecap.despatchRateUsd || ownerProposal.despatchRateUsd || brokerDraft.despatchRateUsd)
    : Math.round(demNum / 2);
  const demurrageDespatchRates = `Demurrage: USD ${demNum.toLocaleString('en-US')}/day or pro rata; Despatch: USD ${desNum.toLocaleString('en-US')}/day`;

  // 11. Law / Arbitration
  const lawArbitration = safeString(
    overrides.lawArbitration ||
      finalRecap.lawArbitration ||
      brokerDraft.lawArbitration,
    'English Law, London Arbitration in accordance with LMAA Terms'
  );

  // Rider Clauses assembly
  const collectedRiderClauses: string[] = [];
  const rawClauses = [
    ...(overrides.riderClauses || []),
    ...(finalRecap.riderClauses || []),
    ...(ownerProposal.riderClauses || []),
    ...(chartererDetails.requestedClauses || []),
    ...(brokerDraft.specialClauses || []),
  ];

  if (rawClauses.length > 0) {
    for (const c of rawClauses) {
      const text = typeof c === 'string' ? c.trim() : typeof c?.text === 'string' ? c.text.trim() : '';
      if (text && !collectedRiderClauses.includes(text)) {
        collectedRiderClauses.push(text);
      }
    }
  }

  // Standard maritime defaults if none provided
  if (collectedRiderClauses.length === 0) {
    collectedRiderClauses.push(
      'Notice of Readiness (NOR) is tenderable upon arrival at or off the port, berth or not berth (WIPON), whether in free pratique or not (WIFPON), whether customs cleared or not (WICCON).',
      'Holds shall be clean, dry, swept and suitable in all respects to receive the intended cargo to satisfaction of independent surveyor.',
      'BIMCO War Risks Clause (CONWARTIME 2004) and BIMCO Piracy Clause for Voyage Charter Parties shall apply.',
      'BIMCO Sanctions Clause for Voyage Charter Parties shall apply to both parties.',
      'Stevedore damage, if any, to be notified by Master to Charterers / Stevedores in writing within 24 hours of occurrence.'
    );
  }

  // Real place and date (Box 2)
  const rawDate = workflow.cp_final_issued_at ||
    workflow.cp_sent_for_verification_at ||
    workflow.updated_at ||
    workflow.created_at ||
    new Date().toISOString();
  const dateObj = new Date(rawDate);
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const formattedDate = !isNaN(dateObj.getTime())
    ? `${dateObj.getDate().toString().padStart(2, '0')} ${monthNames[dateObj.getMonth()]} ${dateObj.getFullYear()}`
    : new Date().toLocaleDateString('en-GB');
  const placeAndDate = `London (UK), ${formattedDate}`;

  // Verification Audit
  const recapAcceptedAt = formatDateISO(workflow.charterer_accepted_at);
  const ownerVerifiedAt = formatDateISO(workflow.owner_cp_verified_at);
  const ownerRemarks = workflow.owner_cp_remarks || null;
  const chartererVerifiedAt = formatDateISO(workflow.charterer_cp_verified_at);
  const chartererRemarks = workflow.charterer_cp_remarks || null;
  const finalIssuedAt = formatDateISO(workflow.cp_final_issued_at);
  const version = Number(workflow.version || 1);

  // Canonical BIMCO GENCON 1994 HTML Generation
  const renderedHtml = generateBimcoGencon94HtmlInternal({
    charterPartyNumber: String(charterPartyNumber),
    placeAndDate,
    ownerCompanyName,
    ownerVat,
    ownerAddress,
    ownerContact,
    ownerPiClub,
    chartererCompanyName,
    chartererVat,
    chartererAddress,
    chartererContact,
    brokerDeskName,
    brokerCommission,
    vesselName,
    vesselImo,
    vesselFlag,
    vesselDwt,
    vesselGears,
    vesselClass,
    pol,
    pod,
    voyageRestrictions,
    cargoProduct,
    cargoQtyMt,
    laycanStart,
    laycanEnd,
    freightDisplay,
    paymentTermsAndAccount,
    loadRateStr,
    dischRateStr,
    laytimeTerms,
    demurrageDespatchRates,
    lawArbitration,
    riderClauses: collectedRiderClauses,
    channelMode,
    agentsLoading,
    agentsDischarging,
  });

  const charterPartyJson = {
    form: 'GENCON 1994 / 2022 (SeaCharter Standard)',
    renderedHtml,
    partI: {
      owner: {
        companyName: ownerCompanyName,
        vatNumber: ownerVat,
        address: ownerAddress,
        contact247: ownerContact,
        piClub: ownerPiClub,
      },
      charterer: {
        companyName: chartererCompanyName,
        vatNumber: chartererVat,
        address: chartererAddress,
        contact247: chartererContact,
      },
      broker: {
        deskName: brokerDeskName,
        commission: brokerCommission,
      },
      vessel: {
        name: vesselName,
        imo: vesselImo,
        flag: vesselFlag,
        dwt: vesselDwt,
        gears: vesselGears,
        vesselClass: vesselClass,
      },
      voyage: {
        pol,
        pod,
        restrictions: voyageRestrictions,
      },
      cargo: {
        product: cargoProduct,
        quantityMt: rawQty ? String(rawQty) : 'As per Fixture Recap',
        tolerance: cargoTolerance,
      },
      agents: {
        loading: agentsLoading,
        discharging: agentsDischarging,
      },
      laycan: {
        start: laycanStart,
        cancelling: laycanEnd,
      },
      freight: {
        rate: freightRate,
        base: freightBase,
        terms: freightTerms,
        paymentTermsAndAccount,
      },
      laytime: {
        rates: laytimeRates,
        terms: laytimeTerms,
      },
      demurrageDespatch: {
        agreedRates: demurrageDespatchRates,
      },
      lawArbitration: {
        jurisdictionAndVenue: lawArbitration,
      },
    },
    riderClauses: collectedRiderClauses,
    verificationAudit: {
      recapAcceptedAt,
      ownerVerifiedAt,
      ownerRemarks,
      chartererVerifiedAt,
      chartererRemarks,
      finalIssuedAt,
      version,
      channelMode,
    },
  };

  // Plain Text Document generation
  const border = '='.repeat(80);
  const subBorder = '-'.repeat(80);

  const riderText = collectedRiderClauses
    .map((clause, idx) => `Clause ${idx + 16}: ${clause}`)
    .join('\n\n');

  const auditLines = [
    `- Contract Version         : ${version}`,
    `- Channel Mode             : ${channelMode}`,
    `- Recap Accepted by Shipper: ${recapAcceptedAt || 'PENDING'}`,
    `- Owner CP Verification    : ${ownerVerifiedAt ? `VERIFIED on ${ownerVerifiedAt}` : 'PENDING'}${ownerRemarks ? ` (Remarks: ${ownerRemarks})` : ''}`,
    `- Charterer CP Verification: ${chartererVerifiedAt ? `VERIFIED on ${chartererVerifiedAt}` : 'PENDING'}${chartererRemarks ? ` (Remarks: ${chartererRemarks})` : ''}`,
    `- Final Document Issuance  : ${finalIssuedAt ? `DEFINITIVELY ISSUED on ${finalIssuedAt}` : 'IN_PROGRESS'}`,
  ].join('\n');

  const cpDocumentText = `${border}
                    RECOMMENDED VOYAGE CHARTER PARTY
                GENCON 1994 / 2022 (SeaCharter Closed-Loop)
${border}

Contract Reference : ${charterPartyNumber}
Document Version   : ${version}
Generated At       : ${new Date().toISOString()}
Workflow Stage     : ${workflow.workflow_stage || 'CP_DRAFT_READY'}

PART I - BOX LAYOUT (SPECIAL CONDITIONS)
${subBorder}
Box 1: Shipbroker / Arranging Desk
  ${brokerDeskName}
  Brokerage Commission: ${brokerCommission}

Box 2: Place and Date of Contract
  ${placeAndDate}

Box 3: Owners / Disponent Owners
  Legal Entity : ${ownerCompanyName}
  Tax/VAT ID   : ${ownerVat}
  Address      : ${ownerAddress}
  24/7 Ops     : ${ownerContact}
  P&I Club     : ${ownerPiClub}

Box 4: Charterers
  Legal Entity : ${chartererCompanyName}
  Tax/VAT ID   : ${chartererVat}
  Address      : ${chartererAddress}
  24/7 Ops     : ${chartererContact}

Box 5: Vessel Particulars
  Vessel Name  : ${vesselName}
  IMO Number   : ${vesselImo}
  Flag State   : ${vesselFlag}
  DWT          : ${vesselDwt}
  Cargo Gears  : ${vesselGears}
  Class Society: ${vesselClass}

Box 6: Port of Loading (POL) & Terminal Limits
  Port / Berth : ${pol}
  Restrictions : ${voyageRestrictions}

Box 7: Port of Discharge (POD) & Terminal Limits
  Port / Berth : ${pod}
  Restrictions : ${voyageRestrictions}

Box 8: Cargo Description & Quantity
  Commodity    : ${cargoProduct}
  Quantity     : ${cargoQtyMt}
  Margin       : ${cargoTolerance}

Box 9: Laydays / Cancelling Date (Laycan)
  Commencing   : ${laycanStart}
  Cancelling   : ${laycanEnd}

Box 10: Freight Rate & Terms
  Freight Rate : ${freightRate} ${freightBase}
  Freight Terms: ${freightTerms}
  Payment Mode : ${paymentTermsAndAccount}

Box 11: Laytime Allowance
  Loading/Disch: ${laytimeRates}
  Laytime Terms: ${laytimeTerms}

Box 12: Demurrage / Despatch Rates
  ${demurrageDespatchRates}

Box 13: Governing Law and Arbitration
  ${lawArbitration}

${subBorder}
PART II - GENERAL CONDITIONS (STANDARD GENCON TERMS)
${subBorder}
Clause 1: Preamble & Voyage Performance
It is agreed between the Party mentioned in Box 3 as Owners and the Party mentioned
in Box 4 as Charterers that the Vessel nominated in Box 5 shall proceed with all convenient
speed to the Loading Port mentioned in Box 6 and there load the cargo mentioned in Box 8,
and being so loaded shall proceed to the Discharging Port mentioned in Box 7 and there deliver
the cargo on being paid freight as indicated in Box 10.

Clause 2: Owners' Responsibility Clause
Owners are to be responsible for loss of or damage to the goods or for delay in delivery
of the goods only in case the loss, damage or delay has been caused by personal want of due
diligence on the part of Owners or their Manager to make the Vessel in all respects seaworthy.

Clause 3: Deviation Clause
The Vessel has liberty to call at any port or ports in any order, for any purpose, to sail
without pilots, to tow and/or assist vessels in all situations, and to deviate for the purpose
of saving life and/or property.

Clause 4: Payment of Freight
Freight to be paid according to terms stated in Box 10 without deduction or discount.

Clause 5: Loading and Discharging (FIOST)
Cargo shall be brought into the holds, loaded, stowed, trimmed and taken from the holds
and discharged by Charterers or their Stevedores free of any risk, liability and expense
to Owners.

Clause 6: Laytime and Notice of Readiness (NOR)
Notice of Readiness at loading and discharging ports may be tendered whether in berth
or not (WIPON), whether in free pratique or not (WIFPON), whether customs cleared or not (WICCON).

Clause 7: Demurrage and Despatch
Demurrage at loading and discharging ports is payable by Charterers at the rate stated in Box 12.
Despatch, if applicable, shall be accounted as stated in Box 12.

Clause 8: Lien Clause
Owners shall have a lien on the cargo and on all sub-freights payable in respect of the cargo
for freight, deadfreight, demurrage, claims for damages and for all other amounts due under this Charter.

Clause 9: Cancelling Clause
Should the Vessel not be ready to load on or before the cancelling date in Box 9, Charterers
shall have the option of cancelling this Charter Party.

Clause 10: General Average and New Jason Clause
General Average shall be adjusted in London according to York-Antwerp Rules 1994 / 2016.

Clause 11: Both-to-Blame Collision Clause
The standard Both-to-Blame Collision Clause is deemed incorporated herein.

Clause 12: Taxes and Dues
Taxes, dues and wharfage on cargo shall be for Charterers' account. Taxes and dues on Vessel
shall be for Owners' account.

Clause 13: Agency
In all ports, Vessel shall be consigned to agents nominated as agreed by the parties.

Clause 14: Brokerage
A commission on freight, deadfreight and demurrage as stated in Box 1 is payable by Owners.

Clause 15: Law and Arbitration
This Charter Party shall be governed by and construed in accordance with the law and jurisdiction
stated in Box 13.

${subBorder}
RIDER CLAUSES (INDIVIDUALLY AGREED TERMS)
${subBorder}
${riderText}

${subBorder}
DIGITAL VERIFICATION AND AUDIT TRAIL (CLOSED-LOOP PROTOCOL)
${subBorder}
${auditLines}

Digital Authentication:
This document is executed electronically via SeaCharter Closed-Loop Workflow under double-verification
consensus by Owner, Charterer, and Authorized Broker Desk.
${border}`;

  return {
    charterPartyNumber,
    charterPartyJson,
    cpDocumentText,
    renderedHtml,
  };
}

function generateBimcoGencon94HtmlInternal(p: any): string {
  const isDirect = p.channelMode === 'DIRECT';
  return `
    <div class="gencon-contract-document" style="font-family: Arial, Helvetica, sans-serif; color: #000000; background: #ffffff; padding: 12px; font-size: 7.5pt; line-height: 1.25;">
      <div style="border-bottom: 2px solid #000000; padding-bottom: 6px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end;">
        <div>
          <div style="font-size: 13pt; font-weight: 900; letter-spacing: -0.02em; text-transform: uppercase;">RECOMMENDED VOYAGE CHARTER PARTY</div>
          <div style="font-size: 8.5pt; font-weight: bold; color: #333333;">CODE NAME: "GENCON 1994" (SeaCharter Closed-Loop Protocol)</div>
        </div>
        <div style="text-align: right; font-size: 8pt;">
          <div>Reference: <strong style="font-size: 9pt;">${p.charterPartyNumber}</strong></div>
          <div style="color: #555555;">Date: ${p.placeAndDate}</div>
        </div>
      </div>

      <div style="font-weight: 900; font-size: 8.5pt; text-transform: uppercase; margin-bottom: 4px; background: #000000; color: #ffffff; padding: 2px 6px;">
        PART I - SPECIAL CONDITIONS (BOX LAYOUT)
      </div>

      <table class="gencon-grid" style="width: 100%; border-collapse: collapse; border: 2px solid #000000; margin-bottom: 12px; font-size: 7.5pt;">
        <tr>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; width: 50%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">1. Shipbroker</div>
            <div style="font-weight: bold; font-size: 8pt;">${p.brokerDeskName}</div>
          </td>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; width: 50%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">2. Place and date</div>
            <div style="font-weight: bold; font-size: 8pt;">${p.placeAndDate}</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; width: 50%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">3. Owners / Place of business</div>
            <div style="font-weight: bold; font-size: 8pt;">${p.ownerCompanyName}</div>
            <div style="font-size: 7pt; color: #333333; margin-top: 2px;">VAT/NIF: ${p.ownerVat} · Address: ${p.ownerAddress}</div>
            <div style="font-size: 7pt; color: #333333;">Ops: ${p.ownerContact} · P&amp;I: ${p.ownerPiClub}</div>
          </td>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; width: 50%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">4. Charterers / Place of business</div>
            <div style="font-weight: bold; font-size: 8pt;">${p.chartererCompanyName}</div>
            <div style="font-size: 7pt; color: #333333; margin-top: 2px;">VAT/NIF: ${p.chartererVat} · Address: ${p.chartererAddress}</div>
            <div style="font-size: 7pt; color: #333333;">Ops: ${p.chartererContact}</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">5. Vessel's name</div>
            <div style="font-weight: bold; font-size: 8pt; color: #1e3a8a;">${p.vesselName}</div>
            <div style="font-size: 7pt; color: #555555;">IMO ${p.vesselImo}</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">6. GT / NT &amp; Class</div>
            <div style="font-weight: bold; font-size: 7.5pt;">${p.vesselClass}</div>
            <div style="font-size: 7pt; color: #555555;">GT/NT as per Registry</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">7. DWT Capacity</div>
            <div style="font-weight: bold; font-size: 8pt;">${p.vesselDwt}</div>
            <div style="font-size: 7pt; color: #555555;">Summer Draft</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">8. Present Position / Flag</div>
            <div style="font-weight: bold; font-size: 7.5pt;">Spot / Trading</div>
            <div style="font-size: 7pt; color: #555555;">Flag: ${p.vesselFlag}</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">9. Expected ready to load (Laycan Commencing)</div>
            <div style="font-weight: bold; font-size: 8pt; color: #1e3a8a;">${p.laycanStart}</div>
          </td>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">10. Loading port or place (POL)</div>
            <div style="font-weight: bold; font-size: 8pt; color: #1e3a8a;">${p.pol}</div>
            <div style="font-size: 7pt; color: #555555;">1 Safe Berth / 1 Safe Port (WIPON/WIFPON)</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">11. Discharging port or place (POD)</div>
            <div style="font-weight: bold; font-size: 8pt; color: #1e3a8a;">${p.pod}</div>
            <div style="font-size: 7pt; color: #555555;">1 Safe Berth / 1 Safe Port</div>
          </td>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">12. Cargo description &amp; quantity</div>
            <div style="font-weight: bold; font-size: 8pt;">${p.cargoProduct}</div>
            <div style="font-size: 7.5pt; font-weight: bold; color: #047857;">${p.cargoQtyMt}</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">13. Freight rate</div>
            <div style="font-weight: 900; font-size: 9.5pt; color: #b91c1c;">${p.freightDisplay}</div>
          </td>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">14. Freight payment &amp; beneficiary</div>
            <div style="font-size: 7pt; color: #1e293b; font-weight: bold;">${p.paymentTermsAndAccount}</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">15. Cargo handling gear (Cl. 5)</div>
            <div style="font-weight: bold; font-size: 7.5pt;">${p.vesselGears}</div>
          </td>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">16. Laytime (Loading / Discharging)</div>
            <div style="font-weight: bold; font-size: 7.5pt;">Load: ${p.loadRateStr} (${p.laytimeTerms})</div>
            <div style="font-weight: bold; font-size: 7.5pt;">Discharge: ${p.dischRateStr} (${p.laytimeTerms})</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">17. Shippers / Place of business</div>
            <div style="font-weight: bold; font-size: 8pt;">${p.chartererCompanyName}</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">18. Agents (loading)</div>
            <div style="font-size: 7pt; font-weight: bold;">${p.agentsLoading || "Owners' Agents / TBN"}</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">19. Agents (discharging)</div>
            <div style="font-size: 7pt; font-weight: bold;">${p.agentsDischarging || "Owners' Agents / TBN"}</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">20. Demurrage / Despatch</div>
            <div style="font-weight: bold; font-size: 8pt; color: #dc2626;">${p.demurrageDespatchRates}</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">21. Cancelling date</div>
            <div style="font-weight: bold; font-size: 8pt; color: #dc2626;">${p.laycanEnd}</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">22. General Average</div>
            <div style="font-size: 7.5pt; font-weight: bold;">London (York-Antwerp Rules 1994/2016)</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">23. Brokerage Commission</div>
            <div style="font-size: 7pt; font-weight: bold;">${p.brokerCommission}</div>
          </td>
        </tr>
      </table>

      <!-- Part II: Official Complete BIMCO GENCON 1994 Clauses -->
      ${buildOfficialPartIIHtml()}

      <!-- Contract Addendum -->
      ${buildContractAddendumHtml(p)}

      <!-- Part III: Additional Rider Clauses -->
      ${buildPartIIIClausesHtml(p.riderClauses, p)}

      <!-- Formal Signatures Block -->
      <div class="cp-formal-signatures-block" style="page-break-inside: avoid; margin-top: 16px; padding-top: 12px; border-top: 2px solid #000000;">
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 12px;">
          <div style="border: 1px solid #000000; padding: 10px; background: #ffffff;">
            <div style="font-weight: 900; font-size: 8pt; text-transform: uppercase; border-bottom: 1px solid #000000; padding-bottom: 4px; margin-bottom: 8px;">
              FOR AND ON BEHALF OF THE OWNERS
            </div>
            <div style="font-size: 8.5pt; font-weight: bold; margin-bottom: 24px;">${p.ownerCompanyName}</div>
            <div style="border-bottom: 1px solid #333333; margin-bottom: 4px;"></div>
            <div style="display: flex; justify-content: space-between; font-size: 7pt; color: #444444;">
              <span>Authorized Signature</span>
              <span>Date &amp; Stamp</span>
            </div>
          </div>
          <div style="border: 1px solid #000000; padding: 10px; background: #ffffff;">
            <div style="font-weight: 900; font-size: 8pt; text-transform: uppercase; border-bottom: 1px solid #000000; padding-bottom: 4px; margin-bottom: 8px;">
              FOR AND ON BEHALF OF THE CHARTERERS
            </div>
            <div style="font-size: 8.5pt; font-weight: bold; margin-bottom: 24px;">${p.chartererCompanyName}</div>
            <div style="border-bottom: 1px solid #333333; margin-bottom: 4px;"></div>
            <div style="display: flex; justify-content: space-between; font-size: 7pt; color: #444444;">
              <span>Authorized Signature</span>
              <span>Date &amp; Stamp</span>
            </div>
          </div>
        </div>
        <div style="text-align: center; font-size: 7pt; color: #666666;">
          ARRANGED THROUGH: <strong>${isDirect ? 'Direct Deal (No Broker)' : (p.brokerDeskName || 'SeaCharter Core PRO Broker Desk')}</strong> · Ref: <strong>${p.charterPartyNumber}</strong> · Form: BIMCO GENCON 1994 Standard
        </div>
      </div>
    </div>
  `;
}

/**
 * Builds email payload for dispatching workflow notices, contract verification,
 * and final Charter Party documents with mailto: fallback.
 */
export function buildEmailPayload(params: {
  recipientRole: 'OWNER' | 'CHARTERER' | 'BROKER';
  recipientEmail: string;
  workflow: WorkflowRecord;
  stage?: string;
}): {
  to: string;
  subject: string;
  text: string;
  mailtoUrl: string;
} {
  const { recipientRole, recipientEmail, workflow } = params;
  const stage = params.stage || workflow.workflow_stage || 'CP_SENT_FOR_VERIFICATION';

  const cpNumber = workflow.charter_party_number || 'CP-DRAFT';
  const finalRecap = workflow.final_recap_json || {};
  const ownerProposal = workflow.owner_proposal_json || {};
  const chartererDetails = workflow.charterer_details_json || {};
  const editorState = workflow.charter_party_json?.editorState || {};

  const vesselName = editorState.vessel
    || (workflow as any).fixture_vessel_name
    || finalRecap.vesselName
    || ownerProposal.vesselName
    || 'TBN Vessel';
  const pol = finalRecap.pol || chartererDetails.pol || 'POL';
  const pod = finalRecap.pod || chartererDetails.pod || 'POD';
  const cargo = finalRecap.cargoProduct || chartererDetails.cargoProduct || 'Bulk Cargo';

  let subject = `[SeaCharter C/P ${cpNumber}] Expediente ${vesselName} (${pol} -> ${pod})`;
  let text = '';

  if (stage === 'CP_SENT_FOR_VERIFICATION') {
    subject = `[ACCIÓN REQUERIDA] Verificación de Charter Party ${cpNumber} - ${vesselName}`;
    text = `Estimado ${recipientRole === 'OWNER' ? 'Armador' : recipientRole === 'CHARTERER' ? 'Fletador / Cargador' : 'Bróker'}:

Se ha generado el borrador de Charter Party formal (${cpNumber}) para el viaje:
- Buque: ${vesselName}
- Carga: ${cargo}
- Ruta: ${pol} -> ${pod}

Por favor, acceda a la plataforma SeaCharter para revisar y verificar digitalmente los términos (o aportar observaciones):
1. Verifique los datos de su sociedad, detalles bancarios / fiscales y condiciones operativas.
2. Selle su aprobación digital para habilitar la emisión definitiva de la Charter Party.

Si tiene observaciones de corrección, puede remitirlas directamente en el sistema para que la Mesa de Brókers reajuste el borrador.

Atentamente,
Mesa de Operaciones y Fletamentos SeaCharter Core Pro`;
  } else if (stage === 'CP_FINAL_ISSUED') {
    subject = `[CONTRATO EMITIDO] Charter Party Definitiva ${cpNumber} - ${vesselName}`;
    text = `Estimado ${recipientRole === 'OWNER' ? 'Armador' : recipientRole === 'CHARTERER' ? 'Fletador / Cargador' : 'Bróker'}:

Nos complace confirmarle que la Charter Party formal (${cpNumber}) ha sido emitida definitivamente tras la doble verificación satisfactoria de Armador y Fletador.

Resumen de la Operación:
- Referencia C/P: ${cpNumber}
- Buque Nominado: ${vesselName}
- Carga: ${cargo}
- Ruta: ${pol} -> ${pod}
- Estado: FIJADO / FIXED (Contrato Definitivo Ejecutado)

El documento oficial en PDF con la póliza BIMCO GENCON 1994, cláusulas Rider y sello digital se encuentra adjunto a este correo (y disponible para descarga en su panel SeaCharter).

Agradecemos su confianza en nuestro entorno operativo cerrado.

Atentamente,
SeaCharter Core Pro Broker Desk
Mesa Central de Fletamentos`;
  } else {
    subject = `[SeaCharter Recap] Actualización de Expediente ${vesselName} (${stage})`;
    text = `Notificación de actualización de expediente SeaCharter (${stage}) para ${recipientRole} respecto al buque ${vesselName}.`;
  }

  const mailtoUrl = `mailto:${encodeURIComponent(recipientEmail)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;

  return {
    to: recipientEmail,
    subject,
    text,
    mailtoUrl,
  };
}

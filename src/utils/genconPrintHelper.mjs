/**
 * Clean BIMCO GENCON 94 Document Printer & HTML Generator
 * Provides isolated, clean printouts without app UI chrome, MADRE, or blank pages.
 */
import { notifyInfo } from './appNotifier.mjs';
import {
  buildOfficialPartIIHtml,
  buildContractAddendumHtml,
  buildPartIIIClausesHtml,
} from './genconOfficialClauses.mjs';

export function formatMaritimeDate(rawDate) {
  if (!rawDate) return '';
  const ymd = normalizeDateToYMD(rawDate);
  if (!ymd) return '';
  const [y, m, d] = ymd.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthName = months[parseInt(m, 10) - 1] || m;
  return `${parseInt(d, 10)} ${monthName} ${y}`;
}

export function normalizeDateToYMD(rawDate) {
  if (!rawDate) return '';
  if (typeof rawDate === 'string') {
    const trimmed = rawDate.trim();
    // Match YYYY-MM-DD
    const isoMatch = trimmed.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    if (isoMatch) {
      const y = isoMatch[1];
      const m = String(isoMatch[2]).padStart(2, '0');
      const d = String(isoMatch[3]).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    // Match DD/MM/YYYY or DD-MM-YYYY
    const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (dmyMatch) {
      const d = String(dmyMatch[1]).padStart(2, '0');
      const m = String(dmyMatch[2]).padStart(2, '0');
      const y = dmyMatch[3];
      return `${y}-${m}-${d}`;
    }

    // Check if string lacks a 4-digit year (e.g. 'Wed Dec 23', 'Sun Dec 27', '23 Dec')
    const hasYear = /\b(19\d{2}|20\d{2})\b/.test(trimmed);
    let dateStrToParse = trimmed;
    if (!hasYear) {
      const currentYear = new Date().getFullYear();
      dateStrToParse = `${trimmed} ${currentYear}`;
    }

    const parsed = new Date(dateStrToParse);
    if (!isNaN(parsed.getTime())) {
      let y = parsed.getFullYear();
      if (y < 2020) {
        y = new Date().getFullYear();
      }
      const m = String(parsed.getMonth() + 1).padStart(2, '0');
      const d = String(parsed.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
  }
  const parsed = new Date(rawDate);
  if (!isNaN(parsed.getTime())) {
    let y = parsed.getFullYear();
    if (y < 2020) {
      y = new Date().getFullYear();
    }
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return '';
}

/**
 * Resolves all real Charter Party fields with hierarchical fallback:
 * final_recap_json -> owner_proposal_json -> broker_draft_json -> charterer_details_json -> cargo_inquiries
 */
export function resolveCharterPartyData(workflow = {}, inquiry = {}, overrides = {}) {
  const cd = workflow?.charterer_details_json || {};
  const bd = workflow?.broker_draft_json || {};
  const op = workflow?.owner_proposal_json || {};
  const fn = workflow?.final_recap_json || {};
  const es = workflow?.charter_party_json?.editorState || {};
  const inq = inquiry || {};
  const snap = inq.ownerContactSnapshot || inq.owner_contact_snapshot || {};
  const charSnap = inq.chartererContactSnapshot || inq.charterer_contact_snapshot || {};
  const vs = inq.vesselSummary || inq.vessel_summary || inq.vetting_snapshot_json?.vesselParticulars || inq.vetting_snapshot_json?.vesselSummary || {};
  const vObj = inq.vessel || {};
  const resp = inq.ownerResponse || inq.owner_response || inq.owner_response_json || inq.vetting_snapshot_json?.ownerDecision || {};

  const channelMode = workflow?.channel_mode || (inq.broker_fixture_id ? 'BROKER' : 'DIRECT');
  const isDirect = channelMode === 'DIRECT';

  // 1. Reference / C/P Number
  const cpNumber = overrides.charterPartyNumber ||
    workflow?.charter_party_number ||
    es.ref ||
    `CP-${new Date().getFullYear()}-${String(workflow?.fixture_id || workflow?.id || inq.id || '01').slice(0, 8).toUpperCase()}`;

  // 2. Real date and place (Box 2)
  const rawDate = workflow?.cp_final_issued_at ||
    workflow?.cp_sent_for_verification_at ||
    workflow?.updated_at ||
    workflow?.created_at ||
    new Date().toISOString();
  const dateFormatted = formatMaritimeDate(rawDate) || new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const place = overrides.place || 'London (UK)';
  const placeAndDate = `${place}, ${dateFormatted}`;

  // 3. Owner (Box 3)
  const ownerName = overrides.ownerName ||
    fn.ownerLegalName ||
    fn.ownerCompanyName ||
    fn.ownerName ||
    op.ownerLegalName ||
    op.companyName ||
    snap.companyName ||
    snap.company ||
    inq.ownerName ||
    'Naviera Verificada';
  const ownerVat = fn.ownerVat || op.ownerTaxId || snap.taxId || snap.vat || 'N/A';
  const ownerAddress = fn.ownerAddress || op.ownerAddress || snap.address || snap.fiscalAddress || 'N/A';
  const ownerContact = fn.ownerContact247 || op.ownerContact247 || op.contactEmail || snap.email || snap.phone || 'operations@vessel-owner.com';
  const ownerPiClub = fn.piClub || op.piClub || 'Standard P&I Club (International Group of P&I Clubs)';

  // 4. Charterer (Box 4 & Box 17)
  const chartererName = overrides.chartererName ||
    fn.chartererCompanyName ||
    fn.chartererName ||
    cd.companyName ||
    cd.razonSocial ||
    charSnap.companyName ||
    inq.client_name ||
    inq.charterer_company_name ||
    inq.chartererName ||
    'Cargador Verificado';
  const chartererVat = fn.chartererVat || cd.vatNumber || cd.taxId || charSnap.taxId || 'N/A';
  const chartererAddress = fn.chartererAddress || cd.fiscalAddress || cd.address || charSnap.address || 'N/A';
  const chartererContact = fn.chartererContact247 || cd.contact247 || cd.contactEmail || charSnap.email || inq.client_email || inq.client_phone || 'chartering@charterer.com';

  // 5. Broker (Box 1 & Box 23)
  const brokerName = isDirect
    ? 'Direct Deal (No Broker)'
    : (fn.brokerDeskName || bd.brokerDeskName || inq.broker_display_name || 'SeaCharter Core PRO Broker Desk');
  const brokerComm = isDirect
    ? '0% (Direct Deal)'
    : (fn.brokerageCommission || bd.brokerageCommission || '1.25% on gross freight, deadfreight and demurrage');

  // 6. Vessel & technical dimensions (Box 5 / 6 / 7 / 8)
  const rawVesselName = overrides.vesselName ||
    fn.vesselName ||
    fn.vessel_name ||
    op.vesselName ||
    op.vessel_name ||
    vs.vesselName ||
    vs.vessel_name ||
    vObj.vesselName ||
    vObj.vessel_name ||
    snap.vesselName ||
    snap.vessel_name ||
    inq.vessel_name ||
    inq.vesselName ||
    null;
  const cleanVessel = rawVesselName ? String(rawVesselName).replace(/^M\/V\s*/i, '').trim() : '';
  const vesselName = cleanVessel || 'TBN';
  const vesselFullName = cleanVessel ? (cleanVessel.toUpperCase().startsWith('M/V ') ? cleanVessel : `M/V ${cleanVessel}`) : 'M/V TBN';

  const vesselImo = overrides.vesselImo ||
    fn.vesselImo ||
    fn.vessel_imo ||
    op.vesselImo ||
    op.vessel_imo ||
    vs.vesselImo ||
    vs.vessel_imo ||
    vs.imo ||
    vObj.imoNumber ||
    vObj.imo ||
    inq.vessel_imo ||
    inq.vesselImo ||
    inq.imo_number ||
    inq.imoNumber ||
    'TBN';
  const flag = overrides.flag || fn.flag || fn.vessel_flag || op.flag || op.vessel_flag || vs.flag || vs.vessel_flag || inq.vessel_flag || inq.vesselFlag || 'TBN';
  const vesselClass = overrides.vesselClass || fn.vesselClass || op.vesselClass || vs.vesselClass || inq.vessel_class || inq.vesselClass || 'IACS Member';
  const gears = overrides.gears || fn.gears || op.gears || vs.gears || inq.vessel_gears || inq.vesselGears || 'Gearless';

  // Real DWT (never 0 mt, neutral fallback 'TBN')
  let rawDwt = overrides.dwt || fn.dwt || fn.vessel_dwt || op.dwt || op.vessel_dwt || vs.dwt || vs.vessel_dwt || vObj.dwt || inq.vessel_dwt || inq.vesselDwt || null;
  const dwtNum = rawDwt ? Number(String(rawDwt).replace(/[^0-9.]/g, '')) : 0;
  const dwtFormatted = dwtNum > 0 ? `${dwtNum.toLocaleString('en-US')} mt` : 'TBN';

  // 7. Ports & Route (Box 10 / 11)
  const pol = overrides.pol || fn.pol || fn.pol_name || cd.pol || inq.polName || inq.pol_name || '1 Safe Port POL';
  const pod = overrides.pod || fn.pod || fn.pod_name || cd.pod || inq.podName || inq.pod_name || '1 Safe Port POD';

  // 8. Cargo (Box 12)
  const cargoProduct = overrides.cargoProduct || fn.cargoProduct || fn.cargo_product || cd.cargoProduct || inq.cargoProduct || inq.cargo_product || 'Cargo as agreed';
  let rawQty = overrides.cargoQtyMt || fn.cargoQtyMt || fn.cargo_qty_mt || cd.cargoQtyMt || inq.cargoQtyMt || inq.cargo_qty_mt || null;
  const qtyNum = rawQty ? Number(String(rawQty).replace(/[^0-9.]/g, '')) : 0;
  const cargoQtyDisplay = qtyNum > 0 ? `${qtyNum.toLocaleString('en-US')} MT (MOLOO)` : 'As per Fixture Recap';

  // 9. Laycan (Box 9 / 21)
  const laycanStart = overrides.laycanStart || fn.laycanStart || fn.laycan_start || cd.laycanStart || inq.laycanStart || inq.laycan_start || 'Prompt';
  const laycanEnd = overrides.laycanEnd || fn.laycanEnd || fn.laycan_end || cd.laycanEnd || inq.laycanEnd || inq.laycan_end || 'Open';

  // 10. Freight (Box 13 / 14)
  const freightVal = overrides.freightRateUsd ??
    fn.freightRateUsd ??
    fn.freight_rate_usd ??
    fn.freightRate ??
    fn.freight_rate ??
    op.freightRateUsd ??
    op.freight_rate_usd ??
    op.freightRate ??
    op.freight_rate ??
    bd.freightRateUsd ??
    bd.freight_rate_usd ??
    inq.counter_offer_rate ??
    inq.counterOfferRate ??
    resp.quoteFreightUsd ??
    resp.quote_freight_usd ??
    resp.quoted_freight_rate ??
    resp.quotedFreightRate ??
    inq.quoted_freight_rate ??
    inq.quotedFreightRate ??
    inq.owner_quote_usd ??
    inq.quoted_freight_usd ??
    inq.quoteFreightUsd ??
    inq.freight_rate ??
    inq.freight_rate_usd ??
    inq.freightRate;
  const hasValidFreight = freightVal !== null && freightVal !== undefined && !isNaN(Number(freightVal)) && Number(freightVal) > 0;
  const freightNum = hasValidFreight ? Number(freightVal).toFixed(2) : null;
  const freightTerms = fn.freightTerms || fn.freight_terms || fn.freightBase || inq.freightTerms || inq.freight_terms || 'FIOST';
  const freightDisplay = hasValidFreight ? `USD ${freightNum} / MT ${freightTerms}` : 'As agreed per Fixture Recap';
  const bankAccount = fn.paymentDetails || op.freightBankAccount || '100% within 3 banking days against signed B/Ls to Owner nominated account.';

  // Agents (Box 18 & Box 19)
  const agentsLoading = overrides.agentsLoading ||
    fn.agentsLoading ||
    fn.agents_loading ||
    fn.agentLoading ||
    fn.agent_loading ||
    bd.agentsLoading ||
    bd.agentLoading ||
    op.agentsLoading ||
    cd.agentsLoading ||
    inq.agentsLoading ||
    inq.agents_loading ||
    "Owners' Agents / TBN";

  const agentsDischarging = overrides.agentsDischarging ||
    fn.agentsDischarging ||
    fn.agents_discharging ||
    fn.agentDischarging ||
    fn.agent_discharging ||
    bd.agentsDischarging ||
    bd.agentDischarging ||
    op.agentsDischarging ||
    cd.agentsDischarging ||
    inq.agentsDischarging ||
    inq.agents_discharging ||
    "Owners' Agents / TBN";

  // 11. Laytime & Rates (Box 15 / 16)
  const loadRate = fn.loadRate || cd.loadRate || (inq.loadRateMtDay ? `${Number(inq.loadRateMtDay).toLocaleString('en-US')} MT/day` : '2,500 MT/day');
  const dischargeRate = fn.dischargeRate || cd.dischargeRate || (inq.dischargeRateMtDay ? `${Number(inq.dischargeRateMtDay).toLocaleString('en-US')} MT/day` : '2,000 MT/day');
  const laytimeTerms = inq.loadLaytimeTerms || inq.dischargeLaytimeTerms || inq.load_laytime_terms || 'SHINC';

  // 12. Demurrage & Despatch (Box 20)
  const demVal = fn.demurrageRateUsd || op.demurrageRateUsd || bd.demurrageRateUsd || inq.demurrageUsd || 4500;
  const demNum = Number(demVal) > 0 ? Number(demVal) : 4500;
  const desVal = fn.despatchRateUsd || op.despatchRateUsd || bd.despatchRateUsd || Math.round(demNum / 2);
  const desNum = Number(desVal) > 0 ? Number(desVal) : 2250;
  const demurrageDisplay = `USD ${demNum.toLocaleString('en-US')} pdpr`;
  const despatchDisplay = `USD ${desNum.toLocaleString('en-US')} pdpr`;

  // 13. Rider Clauses
  const rawRiders = [
    ...(fn.riderClauses || []),
    ...(op.riderClauses || []),
    ...(cd.requestedClauses || []),
    ...(bd.specialClauses || []),
  ];
  const riderClauses = [];
  for (const r of rawRiders) {
    const txt = typeof r === 'string' ? r.trim() : typeof r?.text === 'string' ? r.text.trim() : '';
    if (txt && !riderClauses.includes(txt)) {
      riderClauses.push(txt);
    }
  }
  if (riderClauses.length === 0) {
    riderClauses.push(
      'Notice of Readiness (NOR) is tenderable upon arrival at or off the port, berth or not berth (WIPON), whether in free pratique or not (WIFPON), whether customs cleared or not (WICCON).',
      'Holds shall be clean, dry, swept and suitable in all respects to receive the intended cargo to satisfaction of independent surveyor.',
      'BIMCO War Risks Clause (CONWARTIME 2004) and BIMCO Piracy Clause for Voyage Charter Parties shall apply.',
      'BIMCO Sanctions Clause for Voyage Charter Parties shall apply to both parties.',
      'Stevedore damage, if any, to be notified by Master to Charterers / Stevedores in writing within 24 hours of occurrence.'
    );
  }

  return {
    cpNumber,
    place,
    dateFormatted,
    placeAndDate,
    ownerName,
    ownerVat,
    ownerAddress,
    ownerContact,
    ownerPiClub,
    chartererName,
    chartererVat,
    chartererAddress,
    chartererContact,
    brokerName,
    brokerComm,
    vesselName,
    vesselFullName,
    vesselImo,
    flag,
    vesselClass,
    dwtFormatted,
    dwtNum,
    gears,
    pol,
    pod,
    cargoProduct,
    cargoQtyDisplay,
    qtyNum,
    laycanStart,
    laycanEnd,
    freightDisplay,
    freightNum,
    freightTerms,
    bankAccount,
    loadRate,
    dischargeRate,
    laytimeTerms,
    demurrageDisplay,
    despatchDisplay,
    demNum,
    desNum,
    riderClauses,
    channelMode,
    isDirect,
    agentsLoading,
    agentsDischarging,
  };
}

/**
 * Generates official BIMCO GENCON 1994 HTML matching the Part I Box Layout,
 * Contract Addendum, Part II General Conditions, and Signatures block.
 */
export function generateBimcoGencon94Html(workflow = {}, inquiry = {}, sealInfo = null, overrides = {}) {
  const d = resolveCharterPartyData(workflow, inquiry, overrides);

  let sealHtml = '';
  const isFinal = sealInfo?.isFinal || workflow?.workflow_stage === 'CP_FINAL_ISSUED';
  if (isFinal) {
    const cpNumber = sealInfo?.cpNumber || d.cpNumber || 'CP-SEALED';
    const issuedDate = sealInfo?.issuedAt ? new Date(sealInfo.issuedAt).toLocaleString('es-ES') : new Date().toLocaleString('es-ES');
    const ownerDate = sealInfo?.ownerVerifiedAt ? new Date(sealInfo.ownerVerifiedAt).toLocaleString('es-ES') : 'VALIDADO';
    const chartererDate = sealInfo?.chartererVerifiedAt ? new Date(sealInfo.chartererVerifiedAt).toLocaleString('es-ES') : 'VALIDADO';

    sealHtml = `
      <div class="digital-seal-block" style="border: 2px solid #059669; background: #f0fdf4; padding: 12px 16px; border-radius: 8px; margin-bottom: 16px; font-family: monospace; font-size: 8pt; color: #065f46; page-break-inside: avoid;">
        <div style="font-weight: 900; font-size: 9.5pt; text-transform: uppercase; margin-bottom: 4px; display: flex; align-items: center; justify-content: space-between;">
          <span>SELLO DIGITAL DE CONFORMIDAD · FIXTURE & CHARTER PARTY FIXED</span>
          <span style="font-size: 8pt; background: #d1fae5; padding: 2px 8px; border-radius: 4px; border: 1px solid #a7f3d0;">OFICIAL BIMCO 1994</span>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 6px;">
          <div><strong>REFERENCIA C/P:</strong> ${cpNumber}</div>
          <div><strong>FECHA EMISIÓN:</strong> ${issuedDate}</div>
          <div><strong>VERIFICACIÓN ARMADOR:</strong> CONFORME (${ownerDate})</div>
          <div><strong>VERIFICACIÓN CARGADOR:</strong> CONFORME (${chartererDate})</div>
        </div>
      </div>
    `;
  }

  return `
    <div class="gencon-contract-document" style="font-family: Arial, Helvetica, sans-serif; color: #000000; background: #ffffff; padding: 12px; font-size: 7.5pt; line-height: 1.25;">
      ${sealHtml}

      <div style="border-bottom: 2px solid #000000; padding-bottom: 6px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: flex-end;">
        <div>
          <div style="font-size: 13pt; font-weight: 900; letter-spacing: -0.02em; text-transform: uppercase;">RECOMMENDED VOYAGE CHARTER PARTY</div>
          <div style="font-size: 8.5pt; font-weight: bold; color: #333333;">CODE NAME: "GENCON 1994" (SeaCharter Closed-Loop Protocol)</div>
        </div>
        <div style="text-align: right; font-size: 8pt;">
          <div>Reference: <strong style="font-size: 9pt;">${d.cpNumber}</strong></div>
          <div style="color: #555555;">Date: ${d.placeAndDate}</div>
        </div>
      </div>

      <div style="font-weight: 900; font-size: 8.5pt; text-transform: uppercase; margin-bottom: 4px; background: #000000; color: #ffffff; padding: 2px 6px;">
        PART I - SPECIAL CONDITIONS (BOX LAYOUT)
      </div>

      <table class="gencon-grid" style="width: 100%; border-collapse: collapse; border: 2px solid #000000; margin-bottom: 12px; font-size: 7.5pt;">
        <tr>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; width: 50%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">1. Shipbroker</div>
            <div style="font-weight: bold; font-size: 8pt;">${d.brokerName}</div>
          </td>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; width: 50%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">2. Place and date</div>
            <div style="font-weight: bold; font-size: 8pt;">${d.placeAndDate}</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; width: 50%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">3. Owners / Place of business</div>
            <div style="font-weight: bold; font-size: 8pt;">${d.ownerName}</div>
            <div style="font-size: 7pt; color: #333333; margin-top: 2px;">VAT/NIF: ${d.ownerVat} · Address: ${d.ownerAddress}</div>
            <div style="font-size: 7pt; color: #333333;">Ops: ${d.ownerContact} · P&amp;I: ${d.ownerPiClub}</div>
          </td>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; width: 50%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">4. Charterers / Place of business</div>
            <div style="font-weight: bold; font-size: 8pt;">${d.chartererName}</div>
            <div style="font-size: 7pt; color: #333333; margin-top: 2px;">VAT/NIF: ${d.chartererVat} · Address: ${d.chartererAddress}</div>
            <div style="font-size: 7pt; color: #333333;">Ops: ${d.chartererContact}</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">5. Vessel's name</div>
            <div style="font-weight: bold; font-size: 8pt; color: #1e3a8a;">${d.vesselFullName}</div>
            <div style="font-size: 7pt; color: #555555;">IMO ${d.vesselImo}</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">6. GT / NT &amp; Class</div>
            <div style="font-weight: bold; font-size: 7.5pt;">${d.vesselClass}</div>
            <div style="font-size: 7pt; color: #555555;">GT/NT as per Registry</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">7. DWT Capacity</div>
            <div style="font-weight: bold; font-size: 8pt;">${d.dwtFormatted}</div>
            <div style="font-size: 7pt; color: #555555;">Summer Draft</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">8. Present Position / Flag</div>
            <div style="font-weight: bold; font-size: 7.5pt;">Spot / Trading</div>
            <div style="font-size: 7pt; color: #555555;">Flag: ${d.flag}</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">9. Expected ready to load (Laycan Commencing)</div>
            <div style="font-weight: bold; font-size: 8pt; color: #1e3a8a;">${d.laycanStart}</div>
          </td>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">10. Loading port or place (POL)</div>
            <div style="font-weight: bold; font-size: 8pt; color: #1e3a8a;">${d.pol}</div>
            <div style="font-size: 7pt; color: #555555;">1 Safe Berth / 1 Safe Port (WIPON/WIFPON)</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">11. Discharging port or place (POD)</div>
            <div style="font-weight: bold; font-size: 8pt; color: #1e3a8a;">${d.pod}</div>
            <div style="font-size: 7pt; color: #555555;">1 Safe Berth / 1 Safe Port</div>
          </td>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">12. Cargo description &amp; quantity</div>
            <div style="font-weight: bold; font-size: 8pt;">${d.cargoProduct}</div>
            <div style="font-size: 7.5pt; font-weight: bold; color: #047857;">${d.cargoQtyDisplay}</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">13. Freight rate</div>
            <div style="font-weight: 900; font-size: 9.5pt; color: #b91c1c;">${d.freightDisplay}</div>
          </td>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">14. Freight payment &amp; beneficiary</div>
            <div style="font-size: 7pt; color: #1e293b; font-weight: bold;">${d.bankAccount}</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">15. Cargo handling gear (Cl. 5)</div>
            <div style="font-weight: bold; font-size: 7.5pt;">${d.gears}</div>
          </td>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">16. Laytime (Loading / Discharging)</div>
            <div style="font-weight: bold; font-size: 7.5pt;">Load: ${d.loadRate} (${d.laytimeTerms})</div>
            <div style="font-weight: bold; font-size: 7.5pt;">Discharge: ${d.dischargeRate} (${d.laytimeTerms})</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" colspan="2" style="border: 1px solid #000000; padding: 4px 6px; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">17. Shippers / Place of business</div>
            <div style="font-weight: bold; font-size: 8pt;">${d.chartererName}</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">18. Agents (loading)</div>
            <div style="font-size: 7pt; font-weight: bold;">${d.agentsLoading}</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">19. Agents (discharging)</div>
            <div style="font-size: 7pt; font-weight: bold;">${d.agentsDischarging}</div>
          </td>
        </tr>
        <tr>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">20. Demurrage / Despatch</div>
            <div style="font-weight: bold; font-size: 8pt; color: #dc2626;">${d.demurrageDisplay}</div>
            <div style="font-size: 7pt; color: #15803d; font-weight: bold;">${d.despatchDisplay}</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">21. Cancelling date</div>
            <div style="font-weight: bold; font-size: 8pt; color: #dc2626;">${d.laycanEnd}</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">22. General Average</div>
            <div style="font-size: 7.5pt; font-weight: bold;">London (York-Antwerp Rules 1994/2016)</div>
          </td>
          <td class="gencon-box" style="border: 1px solid #000000; padding: 4px 6px; width: 25%; vertical-align: top;">
            <div class="gencon-box-title" style="font-weight: bold; font-size: 6.5pt; text-transform: uppercase; color: #555555; border-bottom: 1px solid #cccccc; margin-bottom: 2px;">23. Brokerage Commission</div>
            <div style="font-size: 7pt; font-weight: bold;">${d.brokerComm}</div>
          </td>
        </tr>
      </table>

      <!-- Part II: Official Complete BIMCO GENCON 1994 Clauses -->
      ${buildOfficialPartIIHtml()}

      <!-- Contract Addendum -->
      ${buildContractAddendumHtml(d)}

      <!-- Part III: Additional Rider Clauses -->
      ${buildPartIIIClausesHtml(d.riderClauses, d)}

      <!-- Formal Signatures Block -->
      <div class="cp-formal-signatures-block" style="page-break-inside: avoid; margin-top: 16px; padding-top: 12px; border-top: 2px solid #000000;">
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 12px;">
          <div style="border: 1px solid #000000; padding: 10px; background: #ffffff;">
            <div style="font-weight: 900; font-size: 8pt; text-transform: uppercase; border-bottom: 1px solid #000000; padding-bottom: 4px; margin-bottom: 8px;">
              FOR AND ON BEHALF OF THE OWNERS
            </div>
            <div style="font-size: 8.5pt; font-weight: bold; margin-bottom: 24px;">${d.ownerName}</div>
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
            <div style="font-size: 8.5pt; font-weight: bold; margin-bottom: 24px;">${d.chartererName}</div>
            <div style="border-bottom: 1px solid #333333; margin-bottom: 4px;"></div>
            <div style="display: flex; justify-content: space-between; font-size: 7pt; color: #444444;">
              <span>Authorized Signature</span>
              <span>Date &amp; Stamp</span>
            </div>
          </div>
        </div>
        <div style="text-align: center; font-size: 7pt; color: #666666;">
          ARRANGED THROUGH: <strong>${d.isDirect ? 'Direct Deal (No Broker)' : (d.brokerName || 'SeaCharter Core PRO Broker Desk')}</strong> · Ref: <strong>${d.cpNumber}</strong> · Form: BIMCO GENCON 1994 Standard
        </div>
      </div>
    </div>
  `;
}

/**
 * Stabilizes, cleans, and completes GENCON 94 HTML.
 * If rawHtml is missing or plain text, synthesizes canonical HTML using resolved real data.
 */
export function stabilizeGenconHtml(rawHtml, workflow = {}, inquiry = {}, sealInfo = null) {
  const hasEditorHtml = Boolean(
    rawHtml &&
    typeof rawHtml === 'string' &&
    rawHtml.trim().length >= 100 &&
    (
      rawHtml.includes('gencon-grid') ||
      rawHtml.includes('gc-print-view') ||
      rawHtml.includes('PART I') ||
      rawHtml.includes('PART II') ||
      rawHtml.includes('CONTRACT ADDENDUM') ||
      rawHtml.includes('UNIFORM GENERAL CHARTER') ||
      rawHtml.includes('RECOMMENDED VOYAGE CHARTER PARTY')
    )
  );

  if (!hasEditorHtml) {
    return generateBimcoGencon94Html(workflow, inquiry, sealInfo);
  }

  const d = resolveCharterPartyData(workflow, inquiry);
  let html = rawHtml;

  // Replace legacy Madrid / hardcoded dates with real place and date
  html = html.replace(/Madrid\s*\((España|Spain)\)/gi, 'London (UK)');
  html = html.replace(/04\s+June\s+2026/gi, d.dateFormatted);
  html = html.replace(/CHARTERING\s+DESK/gi, d.brokerName);

  // Replace Charterers TBA / Owners TBA with resolved real entities
  if (d.chartererName && d.chartererName !== 'Charterers TBA') {
    html = html.replace(/Charterers\s+TBA/g, d.chartererName);
  }
  if (d.ownerName && d.ownerName !== 'Owners TBA') {
    html = html.replace(/Owners\s+TBA/g, d.ownerName);
  }

  // Replace dummy DWT / Class placeholders
  html = html.replace(/Class:\s*Desconocido/gi, `Class: ${d.vesselClass}`);
  html = html.replace(/\b0\s*mt\s*\(\s*\)/gi, d.dwtFormatted);
  html = html.replace(/DWT:\s*0\s*mt\s*\([^)]*\)/gi, `DWT: ${d.dwtFormatted} (${d.vesselClass})`);
  html = html.replace(/USD\s*0(?:\.00)?\s*FIO\w*/gi, d.freightDisplay);
  html = html.replace(/USD\s*0\s*pdpr/gi, d.demurrageDisplay);

  // Prepend digital seal if final and missing
  const isFinal = sealInfo?.isFinal || workflow?.workflow_stage === 'CP_FINAL_ISSUED';
  if (isFinal && !html.includes('digital-seal-block')) {
    const cpNumber = sealInfo?.cpNumber || d.cpNumber || 'CP-SEALED';
    const issuedDate = sealInfo?.issuedAt ? new Date(sealInfo.issuedAt).toLocaleString('es-ES') : new Date().toLocaleString('es-ES');
    const ownerDate = sealInfo?.ownerVerifiedAt ? new Date(sealInfo.ownerVerifiedAt).toLocaleString('es-ES') : 'VALIDADO';
    const chartererDate = sealInfo?.chartererVerifiedAt ? new Date(sealInfo.chartererVerifiedAt).toLocaleString('es-ES') : 'VALIDADO';

    const sealHtml = `
      <div class="digital-seal-block" style="border: 2px solid #059669; background: #f0fdf4; padding: 12px 16px; border-radius: 8px; margin-bottom: 16px; font-family: monospace; font-size: 8pt; color: #065f46; page-break-inside: avoid;">
        <div style="font-weight: 900; font-size: 9.5pt; text-transform: uppercase; margin-bottom: 4px; display: flex; align-items: center; justify-content: space-between;">
          <span>SELLO DIGITAL DE CONFORMIDAD · FIXTURE & CHARTER PARTY FIXED</span>
          <span style="font-size: 8pt; background: #d1fae5; padding: 2px 8px; border-radius: 4px; border: 1px solid #a7f3d0;">OFICIAL BIMCO 1994</span>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 6px;">
          <div><strong>REFERENCIA C/P:</strong> ${cpNumber}</div>
          <div><strong>FECHA EMISIÓN:</strong> ${issuedDate}</div>
          <div><strong>VERIFICACIÓN ARMADOR:</strong> CONFORME (${ownerDate})</div>
          <div><strong>VERIFICACIÓN CARGADOR:</strong> CONFORME (${chartererDate})</div>
        </div>
      </div>
    `;
    html = sealHtml + html;
  }

  return html;
}

export function buildFormalSignatureBlock({ ownerName = 'Owners TBA', chartererName = 'Charterers TBA', cpRef = 'CP-STANDARD', brokerName = '', isDirect = false } = {}) {
  const arrangedText = isDirect
    ? 'Direct Deal (No Broker)'
    : (brokerName || 'SeaCharter Core PRO Broker Desk');
  return `
    <div class="cp-formal-signatures-block" style="page-break-inside: avoid; margin-top: 24px; padding-top: 16px; border-top: 2px solid #000000; font-family: Arial, Helvetica, sans-serif; font-size: 8pt; color: #000000;">
      <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 16px;">
        <div style="border: 1px solid #000000; padding: 12px; background: #ffffff;">
          <div style="font-weight: 900; font-size: 8pt; text-transform: uppercase; border-bottom: 1px solid #000000; padding-bottom: 4px; margin-bottom: 8px;">
            FOR AND ON BEHALF OF THE OWNERS
          </div>
          <div style="font-size: 8.5pt; font-weight: bold; margin-bottom: 28px; min-height: 20px;">
            ${ownerName}
          </div>
          <div style="border-bottom: 1px solid #333333; margin-bottom: 6px;"></div>
          <div style="display: flex; justify-content: space-between; font-size: 7pt; color: #333333;">
            <span>Authorized Signature</span>
            <span>Date & Stamp</span>
          </div>
          <div style="margin-top: 6px; font-size: 7.5pt;">
            Name & Title: ___________________________
          </div>
        </div>

        <div style="border: 1px solid #000000; padding: 12px; background: #ffffff;">
          <div style="font-weight: 900; font-size: 8pt; text-transform: uppercase; border-bottom: 1px solid #000000; padding-bottom: 4px; margin-bottom: 8px;">
            FOR AND ON BEHALF OF THE CHARTERERS
          </div>
          <div style="font-size: 8.5pt; font-weight: bold; margin-bottom: 28px; min-height: 20px;">
            ${chartererName}
          </div>
          <div style="border-bottom: 1px solid #333333; margin-bottom: 6px;"></div>
          <div style="display: flex; justify-content: space-between; font-size: 7pt; color: #333333;">
            <span>Authorized Signature</span>
            <span>Date & Stamp</span>
          </div>
          <div style="margin-top: 6px; font-size: 7.5pt;">
            Name & Title: ___________________________
          </div>
        </div>
      </div>

      <div style="text-align: center; border-top: 1px solid #cccccc; padding-top: 6px; font-size: 7.5pt; color: #555555;">
        <strong>ARRANGED THROUGH:</strong> <strong>${arrangedText}</strong> · Ref: <strong>${cpRef}</strong> · Governing Form: BIMCO GENCON 1994 Standard
      </div>
    </div>
  `;
}

export function replaceSignaturePageCleanly(html, sigBlock) {
  if (!html) return sigBlock;

  // Si ya tiene firmas formales (.cp-formal-signatures-block o FOR AND ON BEHALF OF THE OWNERS), NO duplicar jamás
  if (html.includes('cp-formal-signatures-block') || html.includes('FOR AND ON BEHALF OF THE OWNERS')) {
    return html;
  }

  const hadPart2 = html.includes('PART II');
  const hadAddendum = html.includes('CONTRACT ADDENDUM');

  let result = html;

  if (result.includes('SIGNATURE PAGE')) {
    const sigIdx = result.indexOf('SIGNATURE PAGE');
    if (sigIdx !== -1) {
      const beforeSig = result.slice(0, sigIdx);
      const lastDivIdx = beforeSig.lastIndexOf('<div');
      const afterSig = result.slice(sigIdx);
      const firstClose = afterSig.indexOf('</div>');
      const secondClose = firstClose !== -1 ? afterSig.indexOf('</div>', firstClose + 6) : -1;

      if (lastDivIdx !== -1 && secondClose !== -1) {
        const replaceStart = lastDivIdx;
        const replaceEnd = sigIdx + secondClose + 6;
        const candidate = result.slice(0, replaceStart) + sigBlock + result.slice(replaceEnd);

        const safePart2 = !hadPart2 || candidate.includes('PART II');
        const safeAddendum = !hadAddendum || candidate.includes('CONTRACT ADDENDUM');
        if (safePart2 && safeAddendum) {
          result = candidate;
        }
      }
    }
  } else if (!result.includes('cp-formal-signatures-block')) {
    result = result + sigBlock;
  }

  if (hadPart2 && !result.includes('PART II')) {
    result = html + sigBlock;
  }
  if (hadAddendum && !result.includes('CONTRACT ADDENDUM')) {
    result = html + sigBlock;
  }

  return result;
}

export function printCleanGenconDocument({ html = '', text = '', title = 'BIMCO GENCON 94 Charter Party', sealInfo = null, ownerName = '', chartererName = '', cpRef = '', workflow = null, inquiry = null } = {}) {
  const d = resolveCharterPartyData(workflow || sealInfo?.workflow || {}, inquiry || {});

  let docHtml = stabilizeGenconHtml(
    html,
    workflow || sealInfo?.workflow || {},
    inquiry || {},
    sealInfo
  );

  const resolvedOwner = ownerName || d.ownerName || 'Owners TBA';
  const resolvedCharterer = chartererName || d.chartererName || 'Charterers TBA';
  const resolvedRef = cpRef || sealInfo?.cpNumber || d.cpNumber || 'CP-STANDARD';
  const resolvedBroker = d.brokerName || (d.isDirect ? 'Direct Deal (No Broker)' : 'SeaCharter Core PRO Broker Desk');

  const sigBlock = buildFormalSignatureBlock({
    ownerName: resolvedOwner,
    chartererName: resolvedCharterer,
    cpRef: resolvedRef,
    brokerName: resolvedBroker,
    isDirect: d.isDirect,
  });
  docHtml = replaceSignaturePageCleanly(docHtml, sigBlock);

  docHtml = docHtml.replace(/class="page-break pt-8 print:pt-4"/gi, 'class="pt-4" style="margin-top: 16px; page-break-inside: avoid;"');

  const fullHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${title}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 10mm 11mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #000000;
      font-family: Arial, Helvetica, sans-serif;
      font-size: 7.5pt;
      line-height: 1.28;
    }
    .gencon-grid {
      border: 2px solid #000000 !important;
      border-collapse: collapse !important;
      width: 100% !important;
      max-width: 100% !important;
      table-layout: fixed !important;
      margin-bottom: 12px;
      page-break-inside: avoid;
    }
    .gencon-box {
      border: 1px solid #000000;
      padding: 3.5px 5px;
      vertical-align: top;
      font-size: 7.5pt;
      background: #ffffff;
      color: #000000;
      word-wrap: break-word !important;
      overflow-wrap: break-word !important;
    }
    .gencon-box-title {
      font-weight: bold;
      font-size: 6.5pt;
      text-transform: uppercase;
      border-bottom: 1px solid #cccccc;
      margin-bottom: 2px;
      padding-bottom: 2px;
      color: #444444;
    }
    table {
      width: 100% !important;
      max-width: 100% !important;
      table-layout: fixed !important;
      border-collapse: collapse !important;
      page-break-inside: avoid;
    }
    .avoid-break {
      page-break-inside: avoid;
    }
    .page-break {
      page-break-before: always;
    }
    h1, h2, h3, h4 {
      margin: 4px 0;
      color: #000000;
    }
    @media screen {
      body {
        padding: 24px;
        max-width: 920px;
        margin: 0 auto;
        box-shadow: 0 0 20px rgba(0,0,0,0.1);
      }
    }
  </style>
</head>
<body>
  ${docHtml}
</body>
</html>`;

  if (typeof window !== 'undefined') {
    const printWindow = window.open('', '_blank');
    if (printWindow) {
      printWindow.document.open();
      printWindow.document.write(fullHtml);
      printWindow.document.close();
      printWindow.focus();
      setTimeout(() => {
        try {
          printWindow.print();
        } catch (e) {
          console.warn('[printCleanGenconDocument] print warning:', e);
        }
      }, 250);
      return printWindow;
    }
  }
}

export function downloadCpDraftEmlOrPdf({
  html = '',
  text = '',
  filename = 'CP-FINAL.pdf',
  to = '',
  subject = '',
  body = '',
  pdfBase64 = null,
  fallbackMailto = '',
} = {}) {
  const cleanFilename = String(filename || 'CP-FINAL').replace(/\.pdf$/i, '');
  const pdfName = `${cleanFilename}.pdf`;
  const emlName = `${cleanFilename}.eml`;

  let base64 = pdfBase64;

  if (!base64 && typeof window !== 'undefined') {
    try {
      const { jsPDF } = window.jspdf || {};
      if (typeof jsPDF === 'function') {
        const doc = new jsPDF({ unit: 'pt', format: 'a4' });
        doc.setFontSize(14);
        doc.setFont('helvetica', 'bold');
        doc.text('RECOMMENDED BIMCO GENCON 1994 CHARTER PARTY', 40, 40);
        doc.setFontSize(9);
        doc.setFont('helvetica', 'normal');
        const cleanText = text || document.getElementById('gc-print-view')?.innerText || 'GENCON 1994 Charter Party Contract Document';
        const lines = doc.splitTextToSize(cleanText, 515);
        let y = 60;
        for (let i = 0; i < lines.length; i++) {
          if (y > 800) {
            doc.addPage();
            y = 40;
          }
          doc.text(lines[i], 40, y);
          y += 11;
        }
        const ab = doc.output('arraybuffer');
        base64 = btoa(String.fromCharCode(...new Uint8Array(ab)));
      }
    } catch (e) {
      console.warn('[genconPrintHelper] jsPDF client generation warning:', e);
    }
  }

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    if (base64) {
      try {
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const pdfBlob = new Blob([bytes], { type: 'application/pdf' });
        const pdfUrl = URL.createObjectURL(pdfBlob);
        const pdfLink = document.createElement('a');
        pdfLink.href = pdfUrl;
        pdfLink.download = pdfName;
        document.body.appendChild(pdfLink);
        pdfLink.click();
        setTimeout(() => {
          pdfLink.remove();
          URL.revokeObjectURL(pdfUrl);
        }, 1000);
      } catch (e) {
        console.warn('[genconPrintHelper] Error triggering PDF download:', e);
      }
    }

    if (base64) {
      try {
        const boundary = `SEALED_CP_MIME_${Date.now()}`;
        const emlContent = [
          'X-Unsent: 1',
          `To: ${to || ''}`,
          `Subject: ${subject || 'BIMCO GENCON 94 Charter Party'}`,
          'MIME-Version: 1.0',
          `Content-Type: multipart/mixed; boundary="${boundary}"`,
          '',
          `--${boundary}`,
          'Content-Type: text/plain; charset="utf-8"',
          'Content-Transfer-Encoding: 8bit',
          '',
          body || '',
          '',
          `--${boundary}`,
          `Content-Type: application/pdf; name="${pdfName}"`,
          `Content-Disposition: attachment; filename="${pdfName}"`,
          'Content-Transfer-Encoding: base64',
          '',
          base64,
          '',
          `--${boundary}--`,
        ].join('\r\n');

        const emlBlob = new Blob([emlContent], { type: 'message/rfc822' });
        const emlUrl = URL.createObjectURL(emlBlob);
        const emlLink = document.createElement('a');
        emlLink.href = emlUrl;
        emlLink.download = emlName;
        document.body.appendChild(emlLink);
        emlLink.click();
        setTimeout(() => {
          emlLink.remove();
          URL.revokeObjectURL(emlUrl);
        }, 1000);
      } catch (e) {
        console.warn('[genconPrintHelper] Error generating .eml draft:', e);
      }
    }

    notifyInfo(`Correo preparado en tu cliente local. Como el enlace mailto: no permite adjuntar archivos automáticamente, se ha descargado ${pdfName} en tu equipo para adjuntarlo al instante.`, 'Correo Preparado');

    if (fallbackMailto) {
      window.location.href = fallbackMailto;
    }
  }

  return {
    filename: pdfName,
    emlFilename: emlName,
    pdfBase64: base64,
  };
}

/**
 * SeaCharter Core PRO — Recap & Charter Party Editor Bridge
 * Connects the closed-loop workflow with the native GENCON 94 Editor module.
 */

import {
  brokerGenerateAndSendCp,
  brokerIssueFinalCp,
  fetchRecapWorkflows,
  dispatchWorkflowEmail,
} from './recapWorkflowService.mjs';
import {
  printCleanGenconDocument,
  buildFormalSignatureBlock,
  replaceSignaturePageCleanly,
  formatMaritimeDate,
  normalizeDateToYMD,
  downloadCpDraftEmlOrPdf,
} from '../utils/genconPrintHelper.mjs';
import {
  notifySuccess,
  notifyError,
  notifyWarning,
  notifyInfo,
  confirmApp
} from '../utils/appNotifier.mjs';
import '../components/AppNotificationHost.jsx';

function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export {
  printCleanGenconDocument,
  buildFormalSignatureBlock,
  replaceSignaturePageCleanly,
  formatMaritimeDate,
  normalizeDateToYMD,
  downloadCpDraftEmlOrPdf,
};

export function ensureGenconLayoutStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('seacharter-gencon-layout-fix')) return;

  const styleEl = document.createElement('style');
  styleEl.id = 'seacharter-gencon-layout-fix';
  styleEl.textContent = `
    #gc-print-view {
      width: 100% !important;
      max-width: 920px !important;
      margin: 0 auto !important;
      background: #ffffff !important;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08) !important;
      box-sizing: border-box !important;
    }
    #gc-print-view table,
    #gc-print-view .gencon-grid,
    .gencon-rendered-container table,
    .gencon-rendered-container .gencon-grid {
      width: 100% !important;
      max-width: 100% !important;
      table-layout: fixed !important;
      border-collapse: collapse !important;
    }
    #gc-print-view .gencon-box,
    .gencon-rendered-container .gencon-box {
      word-wrap: break-word !important;
      overflow-wrap: break-word !important;
    }
    .gencon-rendered-container {
      width: 100% !important;
      max-width: 920px !important;
      margin: 0 auto !important;
      background: #ffffff !important;
    }
  `;
  document.head.appendChild(styleEl);
}

const STORAGE_KEY = 'seacharter_active_cp_workflow';
const BAR_CONTAINER_ID = 'broker-cp-workflow-bar';

export function getActiveCpWorkflow() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.warn('[RecapEditorBridge] Error reading active workflow from sessionStorage:', err);
    return null;
  }
}

export function setActiveCpWorkflow(workflow) {
  if (typeof window === 'undefined') return;
  try {
    if (!workflow) {
      sessionStorage.removeItem(STORAGE_KEY);
    } else {
      const current = getActiveCpWorkflow();
      if (!workflow.fixtureContext && current?.fixtureContext) {
        workflow.fixtureContext = current.fixtureContext;
      }
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(workflow));
    }
  } catch (err) {
    console.warn('[RecapEditorBridge] Error saving active workflow to sessionStorage:', err);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('seacharter:active-cp-workflow-changed', {
      detail: workflow || null,
    }));
  }

  renderBrokerCpTopBar();
}

export function clearActiveCpWorkflow() {
  setActiveCpWorkflow(null);
  removeBrokerCpTopBar();
}

/**
 * Extracts current DOM form values and State variables from the GENCON editor
 */
export function extractEditorState() {
  if (typeof document === 'undefined') return {};
  const getVal = (id) => document.getElementById(id)?.value ?? '';

  const state = typeof window !== 'undefined' && window.State ? { ...window.State } : {};

  return {
    ref: getVal('gc-ref'),
    date: getVal('gc-date'),
    place: getVal('gc-place'),
    ownerName: getVal('gc-owner-name'),
    ownerAddr: getVal('gc-owner-addr'),
    chartName: getVal('gc-chart-name'),
    chartAddr: getVal('gc-chart-addr'),
    laycanDate: getVal('gc-laycan-date'),
    cancelDate: getVal('gc-cancel-date'),
    laycanTime: getVal('gc-laycan-time'),
    cancelTime: getVal('gc-cancel-time'),
    freightVal: getVal('gc-freight-val'),
    freightTerm: getVal('gc-freight-term'),
    surchargeVal: getVal('gc-surcharge-val'),
    laytimeLoadVal: getVal('gc-laytime-load-val'),
    laytimeLoadUnit: getVal('gc-laytime-load-unit'),
    laytimeLoadCond: getVal('gc-laytime-load-cond'),
    laytimeLoadNor: getVal('gc-laytime-load-nor'),
    laytimeDischVal: getVal('gc-laytime-disch-val'),
    laytimeDischUnit: getVal('gc-laytime-disch-unit'),
    laytimeDischCond: getVal('gc-laytime-disch-cond'),
    laytimeDischNor: getVal('gc-laytime-disch-nor'),
    agentLoad: getVal('gc-agent-load'),
    agentDisch: getVal('gc-agent-disch'),
    paymentTerm: getVal('gc-payment-term'),
    bank: getVal('gc-bank'),
    addCargo: getVal('gc-add-cargo'),
    addNotes: getVal('gc-add-notes'),
    vessel: state.vessel || '',
    dwt: state.dwt || '',
    vesselClass: state.class || '',
    pol: state.pol || '',
    pod: state.pod || '',
    cargo: state.cargo || '',
    demurrage: state.demurrage || '',
  };
}

export function getCustomCpDocumentText() {
  if (typeof document === 'undefined') return '';
  const printEl = document.getElementById('gc-print-view');
  if (printEl && printEl.innerText) {
    return printEl.innerText.trim();
  }
  return '';
}

export function getCustomCpDocumentHtml(workflow = null) {
  if (typeof document === 'undefined') return '';
  if (typeof window !== 'undefined' && typeof window.syncGencon === 'function') {
    try { window.syncGencon(); } catch (e) {}
  }
  const el = document.getElementById('gc-print-view');
  if (!el) return '';
  const clone = el.cloneNode(true);
  clone.querySelectorAll('script, .no-print, button').forEach((n) => n.remove());

  const wf = workflow || getActiveCpWorkflow() || {};
  const ow = wf.owner_proposal_json || {};
  const ch = wf.charterer_details_json || {};
  const fn = wf.final_recap_json || {};
  const fc = wf.fixtureContext || {};

  const ownerName =
    ow.ownerLegalName ||
    ow.owner_company_name ||
    fn.ownerCompanyName ||
    fn.ownerLegalName ||
    fn.ownerName ||
    wf.owner_company_name ||
    wf.owner_name ||
    fc.linked_owner_name ||
    fc.owner_name ||
    clone.querySelector('.lbl-own-name')?.textContent?.trim() ||
    'Owners TBA';

  const chartererName =
    ch.companyName ||
    ch.charterer_company_name ||
    fn.chartererCompanyName ||
    fn.chartererName ||
    wf.charterer_company_name ||
    wf.charterer_name ||
    fc.charterer_name ||
    fc.chartererName ||
    fc.company_name ||
    wf.inquiry?.chartererName ||
    wf.inquiry?.charterer_name ||
    clone.querySelector('.lbl-chr-name')?.textContent?.trim() ||
    'Charterers TBA';

  const cpRef = wf.charter_party_number || clone.querySelector('.lbl-ref')?.textContent || 'CP-STANDARD';

  const sigBlock = buildFormalSignatureBlock({ ownerName, chartererName, cpRef });
  let html = clone.innerHTML;
  html = replaceSignaturePageCleanly(html, sigBlock);
  html = html.replace(/class="page-break pt-8 print:pt-4"/gi, 'class="pt-4" style="margin-top: 16px; page-break-inside: avoid;"');

  return html.trim();
}

/**
 * Autocompletes GENCON 94 Main Terms and Rider Clauses with real workflow data
 */
export function populateGenconEditorFromWorkflow(workflow, options = {}) {
  if (typeof document === 'undefined' || !workflow) return;
  ensureGenconLayoutStyles();
  const ignoreSavedState = Boolean(options.ignoreSavedState);

  const setVal = (id, val, emitEvents = true) => {
    const el = document.getElementById(id);
    if (el && val !== undefined && val !== null) {
      el.value = String(val);
      if (emitEvents) {
        try {
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        } catch (_) {}
      }
    }
  };

  const chDetails = workflow.charterer_details_json || {};
  const brDraft = workflow.broker_draft_json || {};
  const owProp = workflow.owner_proposal_json || {};
  const finalRecap = workflow.final_recap_json || {};
  const fc = workflow.fixtureContext || {};
  const savedState = !ignoreSavedState ? workflow.charter_party_json?.editorState : null;

  const rawLaycan = finalRecap.laycanStart || brDraft.laycanStart || chDetails.laycanStart || workflow.fixture_laycan_start || fc.laydays_start_at || fc.laydays;
  const rawCancel = finalRecap.laycanEnd || brDraft.laycanEnd || chDetails.laycanEnd || workflow.fixture_laycan_end || fc.cancelling_at || fc.cancelling;
  const ymdLaycan = normalizeDateToYMD(rawLaycan);
  const ymdCancel = normalizeDateToYMD(rawCancel);
  const fmtLaycan = formatMaritimeDate(rawLaycan);
  const fmtCancel = formatMaritimeDate(rawCancel);

  if (savedState && typeof savedState === 'object') {
    // Restore exact saved draft state
    const savedRef = savedState.ref || workflow.charter_party_number
      || (workflow.fixture_id ? `CP-${new Date().getFullYear()}-${workflow.fixture_id}` : `CP-${workflow.id?.slice(0, 8)}`);
    setVal('gc-ref', savedRef, false);
    if (typeof document !== 'undefined') {
      document.querySelectorAll('#gc-print-view .lbl-ref').forEach((el) => {
        el.textContent = savedRef;
      });
    }
    setVal('gc-date', savedState.date);
    setVal('gc-place', savedState.place);
    setVal('gc-owner-name', savedState.ownerName);
    setVal('gc-owner-addr', savedState.ownerAddr);
    setVal('gc-chart-name', savedState.chartName);
    setVal('gc-chart-addr', savedState.chartAddr);
    setVal('gc-laycan-date', normalizeDateToYMD(savedState.laycanDate) || ymdLaycan);
    setVal('gc-cancel-date', normalizeDateToYMD(savedState.cancelDate) || ymdCancel);
    setVal('gc-laycan-time', savedState.laycanTime);
    setVal('gc-cancel-time', savedState.cancelTime);
    setVal('gc-freight-val', savedState.freightVal);
    setVal('gc-freight-term', savedState.freightTerm);
    setVal('gc-surcharge-val', savedState.surchargeVal);
    setVal('gc-laytime-load-val', savedState.laytimeLoadVal);
    setVal('gc-laytime-load-unit', savedState.laytimeLoadUnit);
    setVal('gc-laytime-load-cond', savedState.laytimeLoadCond);
    setVal('gc-laytime-load-nor', savedState.laytimeLoadNor);
    setVal('gc-laytime-disch-val', savedState.laytimeDischVal);
    setVal('gc-laytime-disch-unit', savedState.laytimeDischUnit);
    setVal('gc-laytime-disch-cond', savedState.laytimeDischCond);
    setVal('gc-laytime-disch-nor', savedState.laytimeDischNor);
    setVal('gc-agent-load', savedState.agentLoad);
    setVal('gc-agent-disch', savedState.agentDisch);
    setVal('gc-payment-term', savedState.paymentTerm);
    setVal('gc-bank', savedState.bank);
    setVal('gc-add-cargo', savedState.addCargo);
    setVal('gc-add-notes', savedState.addNotes);

    if (typeof window !== 'undefined' && window.State) {
      if (savedState.vessel) window.State.vessel = savedState.vessel;
      if (savedState.dwt) window.State.dwt = savedState.dwt;
      if (savedState.vesselClass) window.State.class = savedState.vesselClass;
      if (savedState.pol) window.State.pol = savedState.pol;
      if (savedState.pod) window.State.pod = savedState.pod;
      if (savedState.cargo) window.State.cargo = savedState.cargo;
      if (savedState.demurrage) window.State.demurrage = savedState.demurrage;
      window.State.laycanDate = normalizeDateToYMD(savedState.laycanDate) || ymdLaycan;
      window.State.cancellingDate = normalizeDateToYMD(savedState.cancelDate) || ymdCancel;
    }
  } else {
    // Populate fresh from workflow data
    const cpRef = workflow.charter_party_number
      || (workflow.fixture_id ? `CP-${new Date().getFullYear()}-${workflow.fixture_id}` : `CP-${workflow.id?.slice(0, 8)}`);
    setVal('gc-ref', cpRef, false);
    if (typeof document !== 'undefined') {
      document.querySelectorAll('#gc-print-view .lbl-ref').forEach((el) => {
        el.textContent = cpRef;
      });
    }

    // Date & Place: Always English BIMCO London standard by default
    const todayStr = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }).format(new Date());
    setVal('gc-date', todayStr);
    setVal('gc-place', brDraft.place || savedState?.place || (brDraft.lawArbitration?.includes('Madrid') ? 'Madrid (Spain)' : 'London (UK)'));

    // Owners (Box 3)
    const ownerName =
      owProp.ownerLegalName ||
      owProp.owner_company_name ||
      finalRecap.ownerCompanyName ||
      finalRecap.ownerLegalName ||
      finalRecap.ownerName ||
      workflow.owner_company_name ||
      workflow.owner_name ||
      workflow.ownerName ||
      fc.linked_owner_name ||
      fc.owner_name ||
      'Owners TBA';
    const ownerDetails = [
      owProp.ownerAddress || '',
      owProp.ownerTaxId ? `VAT: ${owProp.ownerTaxId}` : '',
      owProp.ownerContact247 ? `24/7 Ops: ${owProp.ownerContact247}` : '',
      owProp.piClub ? `P&I Club: ${owProp.piClub}` : '',
    ].filter(Boolean).join('\n');
    setVal('gc-owner-name', ownerName);
    setVal('gc-owner-addr', ownerDetails);

    // Charterers (Box 4)
    const chartName =
      chDetails.companyName ||
      chDetails.charterer_company_name ||
      finalRecap.chartererCompanyName ||
      finalRecap.chartererName ||
      workflow.charterer_company_name ||
      workflow.charterer_name ||
      workflow.chartererName ||
      fc.charterer_name ||
      fc.chartererName ||
      fc.company_name ||
      workflow.inquiry?.chartererName ||
      workflow.inquiry?.charterer_name ||
      'Charterers TBA';
    const chartDetails = [
      chDetails.fiscalAddress || chDetails.address || '',
      chDetails.vatNumber ? `VAT/Tax ID: ${chDetails.vatNumber}` : '',
      chDetails.contact247 ? `24/7 Contact: ${chDetails.contact247}` : '',
    ].filter(Boolean).join('\n');
    setVal('gc-chart-name', chartName);
    setVal('gc-chart-addr', chartDetails);

    // Laycan & Cancelling (Box 9 y 21)
    if (ymdLaycan) {
      setVal('gc-laycan-date', ymdLaycan);
      if (typeof window !== 'undefined' && window.State) {
        window.State.laycanDate = ymdLaycan;
      }
    }
    if (ymdCancel) {
      setVal('gc-cancel-date', ymdCancel);
      if (typeof window !== 'undefined' && window.State) {
        window.State.cancellingDate = ymdCancel;
      }
    }

    // Freight & Terms (Box 13)
    const freightRate = finalRecap.freightRateUsd ?? fc.freight_rate_usd ?? brDraft.freightRateUsd ?? chDetails.freightRateUsd ?? '';
    const rawFreightTerms = finalRecap.freightTerms || brDraft.freightTerms || chDetails.freightTerms || 'FIOST';
    if (freightRate) setVal('gc-freight-val', freightRate);

    // Seleccionar o inyectar FIOST en el select del DOM
    const termSelect = document.getElementById('gc-freight-term');
    if (termSelect) {
      const isFiost = rawFreightTerms.toUpperCase().includes('FIOST');
      if (isFiost && !Array.from(termSelect.options).some(o => o.value === 'FIOST')) {
        const opt = document.createElement('option');
        opt.value = 'FIOST';
        opt.text = 'FIOST (Free In, Out, Stowed & Trimmed)';
        termSelect.appendChild(opt);
      }
      const matchedOpt = Array.from(termSelect.options).find(o =>
        o.value.toUpperCase() === rawFreightTerms.toUpperCase() ||
        o.text.toUpperCase().includes(rawFreightTerms.toUpperCase())
      );
      if (matchedOpt) {
        termSelect.value = matchedOpt.value;
      } else {
        termSelect.value = isFiost ? 'FIOST' : 'FIOS';
      }
    }

    // Laytime & Demurrage
    const loadRate = finalRecap.loadRate || brDraft.loadRate || chDetails.loadRate || '2500';
    const loadRateNum = String(loadRate).replace(/[^\d.]/g, '') || '2500';
    setVal('gc-laytime-load-val', loadRateNum);

    const dischRate = finalRecap.dischargeRate || brDraft.dischargeRate || chDetails.dischargeRate || '2000';
    const dischRateNum = String(dischRate).replace(/[^\d.]/g, '') || '2000';
    setVal('gc-laytime-disch-val', dischRateNum);

    // Demurrage (Box 20 and Contract Addendum)
    const demurrageVal = finalRecap.demurrageRateUsd ?? owProp.demurrageRateUsd ?? brDraft.demurrageRateUsd ?? 4500;
    if (typeof window !== 'undefined' && window.State) {
      window.State.demurrage = demurrageVal;
    }
    setVal('demurrage-rate', demurrageVal);
    setVal('gc-add-demurrage', demurrageVal);
    setVal('res-demurrage', demurrageVal);

    // Bank Details
    if (owProp.freightBankAccount) {
      setVal('gc-bank', owProp.freightBankAccount);
    }

    // Cargo & Vessel State
    if (typeof window !== 'undefined' && window.State) {
      const cQty = chDetails.cargoQtyMt || fc.quantity_mt || finalRecap.cargoQtyMt || workflow.fixture_quantity_mt;
      if (cQty) {
        window.State.cargo = Number(cQty);
      }
      if (chDetails.cargoProduct) {
        window.State.cargoTypeManual = chDetails.cargoProduct;
        setVal('gc-add-cargo', chDetails.cargoProduct);
      }

      let vName = owProp.vesselName || owProp.vessel_name || fc.linked_vessel_name || workflow.fixture_vessel_name || finalRecap.vesselName || '';
      let vImo = owProp.vesselImo || owProp.imo_number || owProp.imo || fc.linked_vessel_imo || workflow.fixture_vessel_imo || finalRecap.vesselImo || '';
      let vDwt = owProp.dwt || fc.dwt || workflow.fixture_dwt || finalRecap.dwt || '';

      // If proposed vessel DWT is insufficient for cargo quantity or vessel is incompatible, fallback to confirmed fixture vessel
      const cargoNum = Number(cQty) || 0;
      const proposedDwt = Number(vDwt) || 0;
      if (cargoNum > 0 && proposedDwt > 0 && proposedDwt < cargoNum) {
        if (workflow.fixture_vessel_name || fc.linked_vessel_name) {
          vName = workflow.fixture_vessel_name || fc.linked_vessel_name || vName;
          vImo = workflow.fixture_vessel_imo || fc.linked_vessel_imo || vImo;
          vDwt = workflow.fixture_dwt || fc.dwt || (String(vName).toUpperCase().includes('PAWNEE') ? 10700 : '') || '';
        }
      }

      if (vName) {
        window.State.vessel = vName;
        setVal('gc-vessel-name', vName);
      }
      if (vImo) {
        window.State.imo = vImo;
        window.State.vesselImo = vImo;
        setVal('gc-vessel-imo', vImo);
      }
      if (vDwt) {
        window.State.dwt = Number(vDwt);
      } else if (proposedDwt < cargoNum) {
        window.State.dwt = Number(workflow.fixture_dwt || fc.dwt || 0);
      }
      if (owProp.vesselClass) window.State.class = owProp.vesselClass;
      if (chDetails.pol || finalRecap.pol) window.State.pol = chDetails.pol || finalRecap.pol;
      if (chDetails.pod || finalRecap.pod) window.State.pod = chDetails.pod || finalRecap.pod;
    }

    // Rider Clauses & Special Terms
    const riderParts = [];
    if (chDetails.restrictions) {
      riderParts.push(`Port & Berth Restrictions: ${chDetails.restrictions}`);
    }
    if (Array.isArray(chDetails.requestedClauses) && chDetails.requestedClauses.length > 0) {
      riderParts.push('Charterers Requested Terms:\n' + chDetails.requestedClauses.map((c) => `- ${c}`).join('\n'));
    }
    if (Array.isArray(owProp.riderClauses) && owProp.riderClauses.length > 0) {
      riderParts.push("Owners' Rider Clauses:\n" + owProp.riderClauses.map((c) => `- ${c}`).join('\n'));
    }
    if (brDraft.lawArbitration) {
      riderParts.push(`Law & Arbitration: ${brDraft.lawArbitration}`);
    }
    if (brDraft.brokerageCommission) {
      riderParts.push(`Brokerage: ${brDraft.brokerageCommission}`);
    }

    if (riderParts.length > 0) {
      setVal('gc-add-notes', riderParts.join('\n\n'));
    }
  }

  // Trigger DOM updates on the contract
  if (typeof window !== 'undefined') {
    if (typeof window.captureGenconDateState === 'function') {
      try { window.captureGenconDateState(); } catch (_) {}
    }
    if (typeof window.syncGencon === 'function') {
      try { window.syncGencon(); } catch (_) {}
    }
  }

  // Post-sync patcher to guarantee 100% clean BIMCO contract rendering
  if (typeof document !== 'undefined') {
    document.querySelectorAll('#gc-print-view .lbl-laycan').forEach((el) => {
      if (!el.textContent || el.textContent.includes('TBA')) {
        if (fmtLaycan) el.textContent = fmtLaycan;
      }
    });

    document.querySelectorAll('#gc-print-view .lbl-cancel').forEach((el) => {
      if (!el.textContent || el.textContent.includes('TBA')) {
        if (fmtCancel) el.textContent = fmtCancel;
      }
    });

    // Box 13 FIOST enforcement
    const rawTerms = finalRecap.freightTerms || brDraft.freightTerms || chDetails.freightTerms || 'FIOST';
    if (String(rawTerms).toUpperCase().includes('FIOST')) {
      document.querySelectorAll('#gc-print-view .lbl-freight').forEach((el) => {
        if (el.textContent && el.textContent.includes('FIOS') && !el.textContent.includes('FIOST')) {
          el.textContent = el.textContent.replace(/\bFIOS\b/g, 'FIOST');
        }
      });
    }

    // Demurrage enforcement
    const demVal = finalRecap.demurrageRateUsd ?? owProp.demurrageRateUsd ?? brDraft.demurrageRateUsd ?? 4500;
    const demStr = `USD ${Number(demVal).toLocaleString('en-US')} / day (pro rata)`;
    document.querySelectorAll('#gc-print-view .lbl-dem').forEach((el) => {
      if (!el.textContent || el.textContent.includes('TBA') || el.textContent.includes('undefined') || el.textContent === 'USD 0 pdpr') {
        el.textContent = demStr;
      }
    });

    // Scan #gc-print-view for any raw TBA mentions in Addendum / Rider
    const printEl = document.getElementById('gc-print-view');
    if (printEl && printEl.innerHTML) {
      if (fmtLaycan && fmtCancel) {
        printEl.innerHTML = printEl.innerHTML.replace(/Laycan:\s*TBA/gi, `Laycan: ${fmtLaycan} - ${fmtCancel}`);
      }
      printEl.innerHTML = printEl.innerHTML.replace(/Demurrage Rate:\s*TBA/gi, `Demurrage Rate: ${demStr}`);
    }

    // Box 6 GT / NT clean
    document.querySelectorAll('#gc-print-view td.gencon-box').forEach((td) => {
      if (td.textContent.includes('GT / NT') || td.textContent.includes('6. GT')) {
        if (td.textContent.includes('0 / 0') || td.textContent.includes('0/0')) {
          td.innerHTML = '<div class="gencon-box-title">6. GT / NT</div><div class="font-bold text-[7pt]">As per Vessel\'s Certificate of Registry</div>';
        }
      }
    });
  }
}

/**
 * Opens a workflow in the GENCON 94 Editor and prepares the top control bar
 */
export function openWorkflowInGenconEditor(workflow) {
  if (!workflow) return;
  setActiveCpWorkflow(workflow);

  if (typeof window !== 'undefined') {
    // 1. Activar pestaña del Editor GENCON 94 con fallback seguro
    if (typeof window.switchTab === 'function') {
      window.switchTab('gencon');
    } else {
      const tabBtn = document.getElementById('nav-tab-gencon') || document.querySelector('[data-tab="gencon"]') || document.querySelector('button[onclick*="gencon"]');
      if (tabBtn) tabBtn.click();
    }

    // 2. Esperar un tick para garantizar que el DOM de #view-gencon esté visible y montado
    setTimeout(() => {
      populateGenconEditorFromWorkflow(workflow);
      if (typeof window.syncGencon === 'function') {
        window.syncGencon();
      }
      renderBrokerCpTopBar();
    }, 60);
  }
}

/**
 * Renders or refreshes the top sticky control bar in #view-gencon for the active workflow
 */
export function renderBrokerCpTopBar() {
  if (typeof document === 'undefined') return;

  const activeWorkflow = getActiveCpWorkflow();
  const existingBar = document.getElementById(BAR_CONTAINER_ID);

  if (!activeWorkflow) {
    if (existingBar) existingBar.remove();
    return;
  }

  const viewGencon = document.getElementById('view-gencon');
  if (!viewGencon) return;

  let bar = existingBar;
  if (!bar) {
    bar = document.createElement('div');
    bar.id = BAR_CONTAINER_ID;
    bar.className = 'w-full mb-4 bg-white border border-indigo-200 rounded-xl shadow-md p-4 text-slate-800 transition-all';
    // Insert at the beginning of the inner wrapper in view-gencon
    const innerWrapper = viewGencon.firstElementChild;
    if (innerWrapper) {
      innerWrapper.insertBefore(bar, innerWrapper.firstElementChild);
    } else {
      viewGencon.prepend(bar);
    }
  }

  const wf = activeWorkflow;
  ensureGenconLayoutStyles();

  // Ocultar botón redundante legacy mientras haya un expediente de workflow activo
  const legacyAcceptBtn = document.getElementById('btn-accept-contract-gencon');
  if (legacyAcceptBtn) {
    legacyAcceptBtn.style.display = 'none';
  }

  const isOwnerVerified = Boolean(wf.owner_cp_verified_at);
  const isChartererVerified = Boolean(wf.charterer_cp_verified_at);
  const ownerRemarks = wf.owner_cp_remarks;
  const chartererRemarks = wf.charterer_cp_remarks;
  const hasRemarks = Boolean((!isOwnerVerified && ownerRemarks) || (!isChartererVerified && chartererRemarks));
  const isFinalIssued = wf.workflow_stage === 'CP_FINAL_ISSUED';
  const isVerificationStage = wf.workflow_stage === 'CP_SENT_FOR_VERIFICATION';

  const chDetails = wf.charterer_details_json || {};
  const owProp = wf.owner_proposal_json || {};
  const finalRecap = wf.final_recap_json || {};
  const fc = wf.fixtureContext || {};

  const cargoQtyNum = Number(chDetails.cargoQtyMt || fc.quantity_mt || finalRecap.cargoQtyMt || wf.fixture_quantity_mt || (typeof window !== 'undefined' ? window.State?.cargo : 0) || 0);
  const stateDwt = typeof window !== 'undefined' ? Number(window.State?.dwt || 0) : 0;
  const resolvedFixtureDwt = Number(wf.fixture_dwt || fc.dwt || 0);

  let dwtNum = 0;
  if (stateDwt > 0) {
    dwtNum = stateDwt;
  } else if (resolvedFixtureDwt > 0) {
    dwtNum = resolvedFixtureDwt;
  } else {
    dwtNum = Number(owProp.dwt || finalRecap.dwt || 0);
  }
  const isCapacityExceeded = Boolean(dwtNum > 0 && cargoQtyNum > 0 && cargoQtyNum > dwtNum);

  const cpRef = wf.charter_party_number
    || (wf.fixture_id ? `CP-${new Date().getFullYear()}-${wf.fixture_id}` : `CP-${wf.id?.slice(0, 8)}`);

  bar.innerHTML = `
    <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
      <div class="flex flex-wrap items-center gap-2">
        <div class="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center text-sm font-bold shrink-0">
          <i class="fa-solid fa-file-signature"></i>
        </div>
        <div>
          <div class="flex items-center gap-2">
            <span class="font-black text-sm text-slate-900">Expediente C/P: ${cpRef}</span>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
              v${wf.version || 1}
            </span>
            <span class="px-2 py-0.5 rounded text-[10px] font-bold ${
              isFinalIssued
                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                : isVerificationStage
                ? 'bg-amber-100 text-amber-900 border border-amber-300'
                : 'bg-blue-100 text-blue-800 border border-blue-200'
            }">
              ${isFinalIssued ? 'FIXED · DEFINITIVA' : isVerificationStage ? 'EN VERIFICACIÓN' : 'BORRADOR BRÓKER'}
            </span>
          </div>
          <p class="text-[11px] text-slate-500 font-medium mt-0.5">
            Mesa de Brókers · Redacción oficial Póliza GENCON 1994 (SeaCharter Standard)
          </p>
        </div>
      </div>

      <!-- Verification Badges -->
      <div class="flex flex-wrap items-center gap-2">
        <!-- Armador Status -->
        <span class="px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border ${
          isOwnerVerified
            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
            : ownerRemarks
            ? 'bg-rose-50 text-rose-800 border-rose-300 animate-pulse'
            : 'bg-slate-100 text-slate-600 border-slate-300'
        }" title="${ownerRemarks ? `Observaciones Armador: ${ownerRemarks}` : ''}">
          <i class="fa-solid ${isOwnerVerified ? 'fa-check text-emerald-600' : ownerRemarks ? 'fa-triangle-exclamation text-rose-600' : 'fa-clock text-slate-400'}"></i>
          <span>Armador: ${isOwnerVerified ? 'Verificado' : ownerRemarks ? 'Observaciones' : 'Pendiente'}</span>
        </span>

        <!-- Cargador Status -->
        <span class="px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1.5 border ${
          isChartererVerified
            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
            : chartererRemarks
            ? 'bg-rose-50 text-rose-800 border-rose-300 animate-pulse'
            : 'bg-slate-100 text-slate-600 border-slate-300'
        }" title="${chartererRemarks ? `Observaciones Cargador: ${chartererRemarks}` : ''}">
          <i class="fa-solid ${isChartererVerified ? 'fa-check text-emerald-600' : chartererRemarks ? 'fa-triangle-exclamation text-rose-600' : 'fa-clock text-slate-400'}"></i>
          <span>Cargador: ${isChartererVerified ? 'Verificado' : chartererRemarks ? 'Observaciones' : 'Pendiente'}</span>
        </span>

        ${(!isOwnerVerified && ownerRemarks) ? `
          <div class="w-full text-[11px] text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md flex items-center gap-1.5">
            <i class="fa-solid fa-triangle-exclamation text-amber-600"></i>
            <span><strong>Armador (Observaciones):</strong> ${escapeHtml(ownerRemarks)}</span>
          </div>` : ''}
        ${(!isChartererVerified && chartererRemarks) ? `
          <div class="w-full text-[11px] text-amber-900 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-md flex items-center gap-1.5">
            <i class="fa-solid fa-triangle-exclamation text-amber-600"></i>
            <span><strong>Cargador (Observaciones):</strong> ${escapeHtml(chartererRemarks)}</span>
          </div>` : ''}
      </div>

      <!-- Actions -->
      <div class="flex flex-wrap items-center gap-2">
        ${isFinalIssued ? `
          <span class="px-2.5 py-1 rounded-lg text-[11px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
            FIXED · C/P DEFINITIVA EMITIDA
          </span>
          <button
            type="button"
            id="btn-cp-email-owner"
            data-solid-action="true"
            style="background-color: #2563eb; color: #ffffff; border: 1px solid #1d4ed8;"
            class="px-3 py-1.5 rounded-lg font-bold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-xs"
            title="Enviar copia formal de la C/P Definitiva por email al Armador"
          >
            <i class="fa-regular fa-envelope"></i>
            <span>📧 Email al Armador</span>
          </button>
          <button
            type="button"
            id="btn-cp-email-charterer"
            data-solid-action="true"
            style="background-color: #4f46e5; color: #ffffff; border: 1px solid #4338ca;"
            class="px-3 py-1.5 rounded-lg font-bold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-xs"
            title="Enviar copia formal de la C/P Definitiva por email al Cargador"
          >
            <i class="fa-regular fa-envelope"></i>
            <span>📧 Email al Cargador</span>
          </button>
          <button
            type="button"
            id="btn-cp-print-final"
            data-solid-action="true"
            style="background-color: #059669; color: #ffffff; border: 1px solid #047857;"
            class="px-3 py-1.5 rounded-lg font-bold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-xs"
            title="Imprimir Póliza BIMCO GENCON 94 Definitiva en A4 Limpio"
          >
            <i class="fa-solid fa-print"></i>
            <span>🖨️ Imprimir PDF Definitivo</span>
          </button>
        ` : `
          <button
            type="button"
            id="btn-cp-save-draft"
            style="background-color: #334155; color: #ffffff; border: 1px solid #1e293b;"
            class="px-3 py-1.5 rounded-lg font-bold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-xs hover:bg-slate-800"
            title="Guardar borrador actual sin enviar a las partes"
          >
            <i class="fa-regular fa-floppy-disk text-slate-200"></i>
            <span>Guardar Borrador C/P</span>
          </button>

          <button
            type="button"
            id="btn-cp-send-verification"
            data-solid-action="true"
            style="background-color: #2563eb; color: #ffffff; border: 1px solid #1d4ed8;"
            class="px-3 py-1.5 rounded-lg font-bold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-xs"
            title="Enviar borrador a doble verificación (Armador y Cargador)"
          >
            <i class="fa-solid fa-paper-plane text-xs"></i>
            <span>Enviar Borrador C/P a Verificación (Armador y Cargador)</span>
          </button>

          ${isVerificationStage || (isOwnerVerified && isChartererVerified) ? `
            <button
              type="button"
              id="btn-cp-issue-final"
              data-solid-action="true"
              style="background-color: #059669; color: #ffffff; border: 1px solid #047857;"
              class="px-3 py-1.5 rounded-lg font-black text-xs transition flex items-center gap-1.5 cursor-pointer shadow-xs ${
                isOwnerVerified && isChartererVerified ? 'animate-pulse' : ''
              }"
              title="Emitir Charter Party Definitiva"
            >
              <i class="fa-solid fa-certificate"></i>
              <span>Emitir C/P Definitiva</span>
            </button>
          ` : ''}
        `}

        <button
          type="button"
          id="btn-cp-resync-workflow"
          style="background-color: #334155; color: #ffffff; border: 1px solid #1e293b;"
          class="px-2.5 py-1.5 rounded-lg font-bold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-xs hover:bg-slate-800"
          title="Forzar actualización de campos del Editor con los datos vigentes del expediente"
        >
          <i class="fa-solid fa-rotate text-slate-200"></i>
          <span>↻ Resincronizar desde Expediente</span>
        </button>

        <button
          type="button"
          id="btn-cp-return-broker"
          class="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs transition flex items-center gap-1 cursor-pointer border border-indigo-200"
          title="Volver a la Mesa de Brókers"
        >
          <span>Volver a Mesa Bróker &rarr;</span>
        </button>

        <button
          type="button"
          id="btn-cp-close-session"
          class="px-2 py-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
          title="Cerrar vinculación de expediente (Modo Libre)"
        >
          <i class="fa-solid fa-xmark"></i>
        </button>
      </div>
    </div>

    ${isCapacityExceeded ? `
      <div class="mt-2.5 p-2.5 rounded-lg bg-rose-50 border border-rose-300 text-rose-900 text-xs flex items-center justify-between gap-2 animate-in fade-in">
        <div class="flex items-center gap-2">
          <i class="fa-solid fa-triangle-exclamation text-rose-600 text-sm shrink-0"></i>
          <span class="font-bold">
            ⚠️ ALERTA DE CAPACIDAD: La carga (${cargoQtyNum.toLocaleString()} MT) excede el DWT del buque nominado (${dwtNum.toLocaleString()} MT). Revisa o resincroniza el buque.
          </span>
        </div>
        <button
          type="button"
          id="btn-cp-resync-capacity"
          class="px-2.5 py-1 rounded bg-white hover:bg-rose-100 text-rose-800 font-bold text-[11px] border border-rose-300 cursor-pointer shadow-2xs transition"
        >
          ↻ Resincronizar Buque
        </button>
      </div>
    ` : ''}

    ${hasRemarks ? `
      <div class="mt-2.5 p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 text-xs flex items-start gap-2">
        <i class="fa-solid fa-circle-exclamation text-amber-600 mt-0.5 shrink-0"></i>
        <div class="space-y-1">
          <span class="font-bold">Observaciones de Corrección Recibidas:</span>
          ${ownerRemarks ? `<p class="text-[11px]"><strong class="text-amber-950">Armador:</strong> ${ownerRemarks}</p>` : ''}
          ${chartererRemarks ? `<p class="text-[11px]"><strong class="text-amber-950">Cargador:</strong> ${chartererRemarks}</p>` : ''}
        </div>
      </div>
    ` : ''}
  `;

  // Attach event handlers
  const saveBtn = bar.querySelector('#btn-cp-save-draft');
  if (saveBtn) {
    saveBtn.onclick = async () => {
      saveBtn.disabled = true;
      saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Guardando...';
      try {
        const editorState = extractEditorState();
        const customText = getCustomCpDocumentText();
        const customHtml = getCustomCpDocumentHtml();
        editorState.renderedHtml = customHtml;
        const res = await brokerGenerateAndSendCp({
          workflow_id: wf.id,
          send_for_verification: false,
          editor_state_json: editorState,
          custom_cp_document_text: customText,
        });
        if (res.workflow) {
          setActiveCpWorkflow(res.workflow);
        }
        notifySuccess('Borrador de Charter Party guardado con éxito.', 'Borrador Guardado');
      } catch (err) {
        console.error('[RecapEditorBridge] Error saving CP draft:', err);
        notifyError('Error al guardar borrador de C/P: ' + (err.message || 'Error desconocido'), 'Error de Guardado');
      } finally {
        saveBtn.disabled = false;
        saveBtn.innerHTML = '<i class="fa-regular fa-floppy-disk text-slate-600"></i> <span>Guardar Borrador C/P</span>';
      }
    };
  }

  const sendBtn = bar.querySelector('#btn-cp-send-verification');
  if (sendBtn) {
    sendBtn.onclick = async () => {
      const ok = await confirmApp({
        title: 'Enviar C/P a Verificación',
        message: '¿Confirmas el envío de este borrador de Charter Party a doble verificación simultánea del Armador y Cargador?',
        confirmText: 'Enviar a Verificación',
        variant: 'primary'
      });
      if (!ok) {
        return;
      }
      sendBtn.disabled = true;
      sendBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Transmitiendo...';
      try {
        const editorState = extractEditorState();
        const customText = getCustomCpDocumentText();
        const customHtml = getCustomCpDocumentHtml();
        editorState.renderedHtml = customHtml;
        const res = await brokerGenerateAndSendCp({
          workflow_id: wf.id,
          send_for_verification: true,
          editor_state_json: editorState,
          custom_cp_document_text: customText,
        });

        let cpVerificationRes = null;
        try {
          const resp = await fetch('/api/send-cp-verification', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-role': 'BROKER',
            },
            body: JSON.stringify({
              fixtureId: wf.fixture_id || wf.fixtureContext?.id,
              recapId: wf.id,
              target: 'BOTH',
              custom_cp_document_text: customText,
              editor_state_json: editorState,
              lang: (typeof window !== 'undefined' && typeof window.getActiveLanguage === 'function') ? window.getActiveLanguage() : 'es',
            }),
          });
          if (resp.ok) {
            cpVerificationRes = await resp.json();
          }
        } catch (vErr) {
          console.warn('[RecapEditorBridge] Note calling /api/send-cp-verification:', vErr);
        }

        if (res.workflow) {
          setActiveCpWorkflow(res.workflow);
        }

        if (cpVerificationRes?.ok) {
          const oStat = cpVerificationRes.owner_email_sent ? 'Armador: Enviado ✅' : (cpVerificationRes.owner_email_error ? `Armador: ${cpVerificationRes.owner_email_error}` : 'Armador: Pendiente');
          const cStat = cpVerificationRes.client_email_sent ? 'Cargador: Enviado ✅' : (cpVerificationRes.client_email_error ? `Cargador: ${cpVerificationRes.client_email_error}` : 'Cargador: Pendiente');
          notifySuccess(`Borrador C/P enviado a verificación bilateral. ${oStat} | ${cStat}`, 'C/P Transmitida');

          let linksPanel = bar.querySelector('#cp-verification-links-panel');
          if (!linksPanel) {
            linksPanel = document.createElement('div');
            linksPanel.id = 'cp-verification-links-panel';
            linksPanel.className = 'w-full mt-2.5 p-2.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs flex flex-wrap items-center justify-between gap-2';
            bar.appendChild(linksPanel);
          }
          linksPanel.innerHTML = `
            <div class="flex items-center gap-2">
              <i class="fa-solid fa-link text-indigo-600"></i>
              <span class="font-bold">Enlaces de Verificación C/P:</span>
            </div>
            <div class="flex items-center gap-2">
              ${cpVerificationRes.owner_cta_url ? `
                <button type="button" id="btn-copy-owner-link" class="px-2.5 py-1 rounded bg-white hover:bg-indigo-100 text-indigo-800 font-bold text-[11px] border border-indigo-300 cursor-pointer transition flex items-center gap-1">
                  <i class="fa-regular fa-copy"></i>
                  <span>Copiar Enlace Armador</span>
                </button>
              ` : ''}
              ${cpVerificationRes.client_cta_url ? `
                <button type="button" id="btn-copy-client-link" class="px-2.5 py-1 rounded bg-white hover:bg-indigo-100 text-indigo-800 font-bold text-[11px] border border-indigo-300 cursor-pointer transition flex items-center gap-1">
                  <i class="fa-regular fa-copy"></i>
                  <span>Copiar Enlace Cargador</span>
                </button>
              ` : ''}
            </div>
          `;
          const copyOwnerBtn = linksPanel.querySelector('#btn-copy-owner-link');
          if (copyOwnerBtn && cpVerificationRes.owner_cta_url) {
            copyOwnerBtn.onclick = () => {
              navigator.clipboard.writeText(cpVerificationRes.owner_cta_url);
              notifySuccess('Enlace de verificación del Armador copiado al portapapeles.', 'Enlace Copiado');
            };
          }
          const copyClientBtn = linksPanel.querySelector('#btn-copy-client-link');
          if (copyClientBtn && cpVerificationRes.client_cta_url) {
            copyClientBtn.onclick = () => {
              navigator.clipboard.writeText(cpVerificationRes.client_cta_url);
              notifySuccess('Enlace de verificación del Cargador copiado al portapapeles.', 'Enlace Copiado');
            };
          }
        } else {
          notifySuccess('Borrador formal C/P emitido y transmitido a verificación del Armador y Cargador.', 'C/P Transmitida');
        }
      } catch (err) {
        console.error('[RecapEditorBridge] Error sending CP for verification:', err);
        notifyError('Error al enviar C/P a verificación: ' + (err.message || 'Error desconocido'), 'Error de Envío');
      } finally {
        sendBtn.disabled = false;
        sendBtn.innerHTML = '<i class="fa-solid fa-paper-plane text-xs"></i> <span>Enviar Borrador C/P a Verificación (Armador y Cargador)</span>';
      }
    };
  }

  const emailOwnerBtn = bar.querySelector('#btn-cp-email-owner');
  if (emailOwnerBtn) {
    emailOwnerBtn.onclick = async () => {
      emailOwnerBtn.disabled = true;
      try {
        const res = await dispatchWorkflowEmail({
          workflow_id: wf.id,
          target_role: 'OWNER',
        });
        if (res.sentViaServer) {
          notifySuccess('Email formal con C/P Definitiva transmitido al Armador (con PDF adjunto).', 'Email Transmitido');
        } else {
          downloadCpDraftEmlOrPdf({
            html: wf.charter_party_json?.editorState?.renderedHtml || getCustomCpDocumentHtml(),
            text: wf.cp_document_text || getCustomCpDocumentText(),
            filename: res.pdfFilename || `${wf.charter_party_number || 'CP-FINAL'}.pdf`,
            to: res.payload?.to,
            subject: res.payload?.subject,
            body: res.payload?.text,
            pdfBase64: res.pdfBase64,
            fallbackMailto: res.fallbackMailto,
          });
        }
      } catch (err) {
        notifyError('Error al enviar email: ' + (err.message || 'Error desconocido'), 'Error de Envío');
      } finally {
        emailOwnerBtn.disabled = false;
      }
    };
  }

  const emailChartererBtn = bar.querySelector('#btn-cp-email-charterer');
  if (emailChartererBtn) {
    emailChartererBtn.onclick = async () => {
      emailChartererBtn.disabled = true;
      try {
        const res = await dispatchWorkflowEmail({
          workflow_id: wf.id,
          target_role: 'CHARTERER',
        });
        if (res.sentViaServer) {
          notifySuccess('Email formal con C/P Definitiva transmitido al Cargador (con PDF adjunto).', 'Email Transmitido');
        } else {
          downloadCpDraftEmlOrPdf({
            html: wf.charter_party_json?.editorState?.renderedHtml || getCustomCpDocumentHtml(),
            text: wf.cp_document_text || getCustomCpDocumentText(),
            filename: res.pdfFilename || `${wf.charter_party_number || 'CP-FINAL'}.pdf`,
            to: res.payload?.to,
            subject: res.payload?.subject,
            body: res.payload?.text,
            pdfBase64: res.pdfBase64,
            fallbackMailto: res.fallbackMailto,
          });
        }
      } catch (err) {
        notifyError('Error al enviar email: ' + (err.message || 'Error desconocido'), 'Error de Envío');
      } finally {
        emailChartererBtn.disabled = false;
      }
    };
  }

  const printFinalBtn = bar.querySelector('#btn-cp-print-final');
  if (printFinalBtn) {
    printFinalBtn.onclick = () => {
      const renderedHtml = wf.charter_party_json?.editorState?.renderedHtml || wf.charter_party_json?.renderedHtml || getCustomCpDocumentHtml();
      printCleanGenconDocument({
        html: renderedHtml,
        text: wf.cp_document_text,
        title: `SeaCharter Core PRO - Charter Party Definitiva ${wf.charter_party_number || ''}`,
        sealInfo: {
          isFinal: true,
          cpNumber: wf.charter_party_number,
          issuedAt: wf.cp_final_issued_at,
          ownerVerifiedAt: wf.owner_cp_verified_at,
          chartererVerifiedAt: wf.charterer_cp_verified_at,
        },
      });
    };
  }

  const issueBtn = bar.querySelector('#btn-cp-issue-final');
  if (issueBtn) {
    issueBtn.onclick = async () => {
      const bothVerified = isOwnerVerified && isChartererVerified;
      const confirmPrompt = bothVerified
        ? 'Ambas partes (Armador y Cargador) han verificado y aceptado la Charter Party. ¿Deseas emitir formalmente la C/P Definitiva?'
        : 'Atención: Falta la verificación de una de las partes. Como Bróker, ¿confirmas la emisión definitiva bajo tu responsabilidad (force_issue)?';

      const ok = await confirmApp({
        title: 'Emitir C/P Definitiva',
        message: confirmPrompt,
        confirmText: 'Emitir C/P Definitiva',
        variant: bothVerified ? 'primary' : 'danger'
      });
      if (!ok) return;

      issueBtn.disabled = true;
      issueBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sellando C/P...';
      try {
        const freshHtml = getCustomCpDocumentHtml(wf);
        const editorState = { ...extractEditorState(), renderedHtml: freshHtml };
        const res = await brokerIssueFinalCp({
          workflow_id: wf.id,
          force_issue: !bothVerified,
          rendered_html: freshHtml,
          editor_state_json: editorState,
        });
        if (res.workflow) {
          setActiveCpWorkflow(res.workflow);
        }
        notifySuccess('¡Charter Party Definitiva emitida formalmente! Operación cerrada (FIXED).', 'Operación Cerrada');
      } catch (err) {
        console.error('[RecapEditorBridge] Error issuing final CP:', err);
        notifyError('Error al emitir C/P Definitiva: ' + (err.message || 'Error desconocido'), 'Error al Emitir');
      } finally {
        issueBtn.disabled = false;
        issueBtn.innerHTML = '<i class="fa-solid fa-certificate"></i> <span>Emitir C/P Definitiva</span>';
      }
    };
  }

  const resyncBtn = bar.querySelector('#btn-cp-resync-workflow');
  if (resyncBtn) {
    resyncBtn.onclick = () => {
      populateGenconEditorFromWorkflow(wf, { ignoreSavedState: true });
      renderBrokerCpTopBar();
      notifySuccess('Editor GENCON 94 resincronizado con los datos vigentes del expediente.', 'Resincronización OK');
    };
  }

  const resyncCapBtn = bar.querySelector('#btn-cp-resync-capacity');
  if (resyncCapBtn) {
    resyncCapBtn.onclick = () => {
      populateGenconEditorFromWorkflow(wf, { ignoreSavedState: true });
      renderBrokerCpTopBar();
      notifySuccess('Buque y datos del contrato resincronizados con el expediente.', 'Resincronización OK');
    };
  }

  const returnBtn = bar.querySelector('#btn-cp-return-broker');
  if (returnBtn) {
    returnBtn.onclick = () => {
      if (typeof window !== 'undefined' && typeof window.switchTab === 'function') {
        const switched = window.switchTab('BROKER');
        if (switched === false) {
          window.switchTab('broker');
        }
      }
    };
  }

  const closeBtn = bar.querySelector('#btn-cp-close-session');
  if (closeBtn) {
    closeBtn.onclick = async () => {
      const ok = await confirmApp({
        title: 'Cerrar Vinculación',
        message: '¿Cerrar vinculación del expediente actual y regresar al modo libre del Editor?',
        confirmText: 'Cerrar Vinculación',
        variant: 'primary'
      });
      if (ok) {
        clearActiveCpWorkflow();
      }
    };
  }
}

export function removeBrokerCpTopBar() {
  if (typeof document === 'undefined') return;
  const existing = document.getElementById(BAR_CONTAINER_ID);
  if (existing) existing.remove();
  const legacyAcceptBtn = document.getElementById('btn-accept-contract-gencon');
  if (legacyAcceptBtn) {
    legacyAcceptBtn.style.display = '';
  }
}

export async function refreshActiveCpWorkflow() {
  const current = getActiveCpWorkflow();
  if (!current?.id) return;
  try {
    const res = await fetchRecapWorkflows({ id: current.id, role: 'BROKER' });
    if (res?.workflows && res.workflows.length > 0) {
      const updated = res.workflows[0];
      if (!updated.fixtureContext && current.fixtureContext) {
        updated.fixtureContext = current.fixtureContext;
      }
      setActiveCpWorkflow(updated);
    }
  } catch (err) {
    console.warn('[RecapEditorBridge] Error refreshing active workflow:', err);
  }
}

/**
 * Initializes listeners for active workflow changes and tab switching
 */
export function initRecapEditorBridge() {
  if (typeof window === 'undefined') return;

  window.addEventListener('seacharter:active-cp-workflow-changed', () => {
    renderBrokerCpTopBar();
  });

  // Interceptar botón de 'Contrato Aceptado por Cliente'
  const acceptBtn = document.getElementById('btn-accept-contract-gencon');
  if (acceptBtn && !acceptBtn.__recapHooked) {
    acceptBtn.__recapHooked = true;
    acceptBtn.addEventListener('click', async (e) => {
      const activeWf = getActiveCpWorkflow();
      if (!activeWf?.id) return;
      const bothVerified = Boolean(activeWf.owner_cp_verified_at && activeWf.charterer_cp_verified_at);
      const confirmPrompt = bothVerified
        ? 'Ambas partes (Armador y Cargador) han verificado la Charter Party. ¿Confirmas la emisión definitiva formal?'
        : 'Atención: Falta la verificación previa de una de las partes. Como Bróker, ¿confirmas la emisión definitiva bajo tu responsabilidad (force_issue)?';
      const ok = await confirmApp({
        title: 'Confirmar Emisión Definitiva',
        message: confirmPrompt,
        confirmText: 'Emitir Definitiva',
        variant: bothVerified ? 'primary' : 'danger'
      });
      if (!ok) return;
      try {
        const freshHtml = getCustomCpDocumentHtml(activeWf);
        const editorState = { ...extractEditorState(), renderedHtml: freshHtml };
        const res = await brokerIssueFinalCp({
          workflow_id: activeWf.id,
          force_issue: !bothVerified,
          rendered_html: freshHtml,
          editor_state_json: editorState,
        });
        if (res.workflow) {
          setActiveCpWorkflow(res.workflow);
          notifySuccess('¡Charter Party Definitiva emitida formalmente! Operación cerrada (FIXED).', 'Operación Cerrada');
        }
      } catch (err) {
        console.error('[RecapEditorBridge] Error on accept contract:', err);
        notifyError('Error al emitir C/P Definitiva: ' + (err.message || 'Error desconocido'), 'Error al Emitir');
      }
    }, true);
  }

  // Interceptar impresión para generar PDF limpio sin interfaz de SeaCharter
  const origPrintOnly = window.printContractOnly;
  window.printContractOnly = function () {
    const isGcActive = document.getElementById('view-gencon')?.classList.contains('active-block');
    if (isGcActive || !document.getElementById('view-asbatankvoy')?.classList.contains('active-block')) {
      const activeWf = getActiveCpWorkflow();
      const sealInfo = activeWf?.workflow_stage === 'CP_FINAL_ISSUED' ? {
        isFinal: true,
        cpNumber: activeWf.charter_party_number,
        issuedAt: activeWf.cp_final_issued_at,
        ownerVerifiedAt: activeWf.owner_cp_verified_at,
        chartererVerifiedAt: activeWf.charterer_cp_verified_at,
      } : null;
      printCleanGenconDocument({
        html: getCustomCpDocumentHtml(),
        text: getCustomCpDocumentText(),
        title: `SeaCharter Core PRO - GENCON 94 (${activeWf?.charter_party_number || 'Clean Print'})`,
        sealInfo,
      });
      return;
    }
    if (typeof origPrintOnly === 'function') {
      origPrintOnly();
    }
  };

  // Re-render and refresh when switching to the gencon tab
  const origSwitchTab = window.switchTab;
  if (typeof origSwitchTab === 'function' && !window.__recapEditorBridgeHooked) {
    window.__recapEditorBridgeHooked = true;
    window.switchTab = function (tabId) {
      const res = origSwitchTab.apply(this, arguments);
      if (tabId === 'gencon') {
        setTimeout(async () => {
          await refreshActiveCpWorkflow();
          renderBrokerCpTopBar();
        }, 60);
      }
      return res;
    };
  }

  // Initial check on DOMContentLoaded / script load
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      const wf = getActiveCpWorkflow();
      if (wf) renderBrokerCpTopBar();
    });
  } else {
    const wf = getActiveCpWorkflow();
    if (wf) renderBrokerCpTopBar();
  }
}

// Auto-initialize in browser context
if (typeof window !== 'undefined') {
  window.RecapEditorBridge = {
    getActiveCpWorkflow,
    setActiveCpWorkflow,
    clearActiveCpWorkflow,
    openWorkflowInGenconEditor,
    populateGenconEditorFromWorkflow,
    extractEditorState,
    renderBrokerCpTopBar,
    removeBrokerCpTopBar,
    getCustomCpDocumentHtml,
    printCleanGenconDocument,
    refreshActiveCpWorkflow,
  };
  initRecapEditorBridge();
}

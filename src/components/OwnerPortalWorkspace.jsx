import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { isAuthEventAuthenticated } from '../utils/sessionGuard.mjs';
import { createPortal } from 'react-dom';
import { ensureGlobalFleetGlobeLoaded, destroyGlobalFleetGlobe } from '../map-cartography-loader.js';
import { getStipulatedClauses } from '../dry-bulk-clause-matrix.js';
import OwnerChartererTrustBadge from './OwnerChartererTrustBadge.jsx';
import ShipperKycOnboardingModal from './ShipperKycOnboardingModal.jsx';
import LiveNegotiationDrawer from './LiveNegotiationDrawer.jsx';
import PostFixtureLaytimeDrawer from './PostFixtureLaytimeDrawer.jsx';
import BlindAlertsBell from './BlindAlertsBell.jsx';
import { notifyError, notifySuccess, notifyWarning, notifyInfo } from '../utils/appNotifier.mjs';
import { maritimeAlert, maritimeConfirm } from '../utils/maritimeDialogs.mjs';
import { useCommercialPortalLang, tPortal as commercialTPortal, getMaritimeApiHeaders } from '../i18n/commercialPortalI18n.mjs';
import { applyStaticEnglishToDom } from '../i18n/staticEnglishRuntime.mjs';
import {
  initOwnerSeenMapIfNeeded,
  getOwnerSeenMap,
  buildInquiryEventSignature,
  getOwnerInquiryAlerts,
  markOwnerInquirySeen,
  markAllOwnerInquiriesSeen,
  formatRelativeTime
} from '../utils/ownerInquiryAlerts.mjs';
import { formatFleetOpenDate } from '../utils/ownerFleetDateHelper.mjs';
import { getLocalBrokerRecaps, filterRecapForRole, updateBrokerFixture } from '../services/dataBridgeBrokerService.mjs';
import {
  fetchRecapWorkflows,
  ownerSubmitFinalRecap,
  partyVerifyCp,
  dispatchWorkflowEmail,
  brokerGenerateAndSendCp,
  brokerIssueFinalCp,
} from '../services/recapWorkflowService.mjs';
import { printCleanGenconDocument, downloadCpDraftEmlOrPdf, stabilizeGenconHtml } from '../utils/genconPrintHelper.mjs';
import { buildSanitizedMandateProof, isDefinitiveRecapFinalized } from '../utils/mandateProofZeroLeak.mjs';
import NegotiationStatusChecklist from './NegotiationStatusChecklist.jsx';
import { buildNegotiationChecklist } from '../utils/negotiationChecklist.mjs';
import PortAgentsAndPdasModal from './pda/PortAgentsAndPdasModal.jsx';
import { mostrarAvisoCabeceraMadre, mostrarGloboProactivo, lanzarAlertaProactivaMadre } from '../utils/madreProactiveBridge.js';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

if (typeof window !== 'undefined' && pdfjsLib?.GlobalWorkerOptions) {
  try {
    pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  } catch (_) {}
}

const OWNER_GLOBE_KEY = 'owner';

// Parses numbers formatted with Spanish or English thousands / decimal conventions (e.g. "$288.589" -> 288589, "$38.350" -> 38350)
export const parseFormattedNumber = (raw) => {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'number') return isNaN(raw) ? 0 : raw;
  let str = String(raw).trim();
  if (!str) return 0;

  // Preserve digits, dots, commas, minus sign
  str = str.replace(/[^0-9.,-]/g, '');
  if (!str) return 0;

  const hasComma = str.includes(',');
  const hasDot = str.includes('.');

  if (hasComma && hasDot) {
    const lastComma = str.lastIndexOf(',');
    const lastDot = str.lastIndexOf('.');
    if (lastComma > lastDot) {
      // Spanish/European format: e.g. 1.234.567,89 -> remove dots, comma to dot
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      // English format: e.g. 1,234,567.89 -> remove commas
      str = str.replace(/,/g, '');
    }
  } else if (hasDot) {
    const parts = str.split('.');
    if (parts.length > 2) {
      // Multiple dots: Spanish thousands separators e.g. 1.234.567
      str = parts.join('');
    } else if (parts.length === 2) {
      // Exactly one dot: if 3 digits after dot and not leading zero (e.g. 288.589 or 38.350), it is a Spanish thousands separator
      if (parts[1].length === 3 && parts[0] !== '0' && parts[0] !== '') {
        str = parts[0] + parts[1];
      }
    }
  } else if (hasComma) {
    const parts = str.split(',');
    if (parts.length > 2) {
      // Multiple commas: English thousands separators e.g. 1,234,567
      str = parts.join('');
    } else if (parts.length === 2) {
      if (parts[1].length === 3 && parts[0] !== '0' && parts[0] !== '') {
        str = parts[0] + parts[1];
      } else {
        str = parts[0] + '.' + parts[1];
      }
    }
  }

  const val = parseFloat(str);
  return isNaN(val) ? 0 : Math.abs(val);
};

export const parseDomNumber = (idOrEl) => {
  if (typeof document === 'undefined' || !idOrEl) return 0;
  const el = typeof idOrEl === 'string' ? document.getElementById(idOrEl) : idOrEl;
  if (!el) return 0;
  const raw = el.value !== undefined && el.value !== '' ? el.value : (el.textContent || el.innerText || '');
  return parseFormattedNumber(raw);
};

// Evaluación de verificación de cargador y mandato para consultas de armador
export function evaluateInquiryVerification(inq) {
  if (!inq) {
    return {
      isNativeVerifiedShipper: false,
      isBrokerChanneled: false,
      hasApprovedMandate: false,
      isVerifiedProof: false,
      mandateVerificationState: 'UNVERIFIED',
      brokerLicenseVerified: false,
      mandateDocSha256Short: null,
    };
  }

  // 1. Prioridad absoluta a los valores calculados 100% en backend (servidor)
  const serverState = inq.mandateVerificationState || inq.mandate_verification_state || null;
  const serverBrokerLicenseVerified = inq.brokerLicenseVerified ?? inq.broker_license_verified ?? null;
  const mandateDocSha256 = inq.mandateDocSha256 || inq.mandate_doc_sha256 || inq.mandate_doc_sha256_short || null;
  const mandateDocSha256Short = inq.mandateDocSha256Short || inq.mandate_doc_sha256_short || (mandateDocSha256 ? String(mandateDocSha256).slice(0, 12) : null);

  const vetting = inq.vettingSnapshot || {};
  const kycLvl = Number(inq.kycLevel ?? inq.kyc_level ?? vetting.kycLevel ?? vetting.kyc_level ?? 0);
  const vettingStat = String(
    inq.chartererVettingStatus ||
    inq.vettingStatus ||
    inq.vetting_status ||
    vetting.vettingStatus ||
    vetting.vetting_status ||
    ''
  ).toUpperCase();

  const snapshotStr = (typeof vetting === 'object' ? JSON.stringify(vetting) : '').toLowerCase();
  const chartererNameStr = String(inq.chartererName || inq.charterer_name || '').toLowerCase();

  // Endurecimiento: se eliminan las comprobaciones vulnerables por texto libre:
  // chartererNameStr.includes('verificado') y snapshotStr.includes('auditado')
  // para que nadie pueda suplantar verificación escribiendo "Verificado" en su empresa o razón social.
  const isNativeVerifiedShipper =
    serverState === 'PLATFORM_VERIFIED_SHIPPER' ||
    kycLvl >= 1 ||
    vettingStat === 'VERIFIED' ||
    Boolean(vetting.isVerifiedEntity || vetting.is_verified_entity) ||
    snapshotStr.includes('cargador verificado');

  const isBrokerChanneled = Boolean(
    inq.isBrokerRfq ||
    inq.is_broker_rfq ||
    inq.brokerFixtureId ||
    inq.broker_fixture_id ||
    inq.sourceType === 'BROKER_RFQ' ||
    inq.source_type === 'BROKER_RFQ' ||
    inq.channel_mode === 'BROKER_DOUBLE_BLIND' ||
    chartererNameStr.includes('doble ciego')
  );

  const hasApprovedMandate = Boolean(
    serverState === 'BROKER_MANDATE_CUSTODIED' ||
    Boolean(mandateDocSha256) ||
    inq.verificationStatus === 'PROOF_ATTACHED' ||
    inq.verification_status === 'PROOF_ATTACHED' ||
    inq.verificationStatus === 'VERIFIED_PENDING_REVIEW' ||
    inq.verification_status === 'VERIFIED_PENDING_REVIEW' ||
    inq.hasMandateProof ||
    inq.has_mandate_proof
  );

  const isVerifiedProof = hasApprovedMandate;

  // Resolución del estado semáforo (4 valores)
  let mandateVerificationState = serverState;
  if (!mandateVerificationState) {
    if (isNativeVerifiedShipper && (!isBrokerChanneled || isNativeVerifiedShipper)) {
      mandateVerificationState = 'PLATFORM_VERIFIED_SHIPPER';
    } else if (isBrokerChanneled && serverBrokerLicenseVerified && hasApprovedMandate) {
      mandateVerificationState = 'BROKER_MANDATE_CUSTODIED';
    } else if (isBrokerChanneled && serverBrokerLicenseVerified) {
      mandateVerificationState = 'BROKER_LICENSED_NO_DOC';
    } else {
      mandateVerificationState = 'UNVERIFIED';
    }
  }

  const brokerLicenseVerified = Boolean(
    serverBrokerLicenseVerified ||
    (serverState === 'BROKER_MANDATE_CUSTODIED' && serverBrokerLicenseVerified !== false) ||
    (serverState === 'BROKER_LICENSED_NO_DOC') ||
    (serverState === 'PLATFORM_VERIFIED_SHIPPER' && Boolean(serverBrokerLicenseVerified))
  );

  return {
    isNativeVerifiedShipper,
    isBrokerChanneled,
    hasApprovedMandate,
    isVerifiedProof,
    mandateVerificationState,
    brokerLicenseVerified,
    mandateDocSha256Short,
  };
}

// High-fidelity Protected PDF Viewer without iframe/object plugin blocking
export function ProtectedPdfViewer({ dataUrl, lang, tPortal }) {
  const [pageImages, setPageImages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [renderError, setRenderError] = useState('');
  const pdfRef = useRef(null);

  useEffect(() => {
    let isCancelled = false;

    async function renderPdf() {
      if (!dataUrl) {
        setRenderError(tPortal('El documento PDF está vacío o no es válido.', lang));
        setLoading(false);
        return;
      }

      setLoading(true);
      setRenderError('');
      setPageImages([]);

      try {
        if (pdfjsLib?.GlobalWorkerOptions && !pdfjsLib.GlobalWorkerOptions.workerSrc) {
          pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        }

        // Decode Base64 cleaning all whitespaces
        const parts = dataUrl.split(',');
        const base64Str = parts[1] || parts[0] || '';
        const cleanBase64 = base64Str.replace(/\s+/g, '');
        if (!cleanBase64) {
          throw new Error('Data URL Base64 está vacío');
        }

        const binaryStr = atob(cleanBase64);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }

        const loadingTask = pdfjsLib.getDocument({ data: bytes });
        const pdf = await loadingTask.promise;
        if (isCancelled) {
          try {
            if (typeof pdf.destroy === 'function') pdf.destroy();
          } catch (_) {}
          return;
        }
        pdfRef.current = pdf;

        const numPages = pdf.numPages || 1;
        const rendered = [];

        for (let pageNum = 1; pageNum <= numPages; pageNum++) {
          if (isCancelled) break;
          const page = await pdf.getPage(pageNum);
          const viewport = page.getViewport({ scale: 1.5 });

          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const ctx = canvas.getContext('2d');

          await page.render({ canvasContext: ctx, viewport }).promise;

          const imgDataUrl = canvas.toDataURL('image/png');
          rendered.push({ pageNum, dataUrl: imgDataUrl });

          // Release canvas memory immediately
          canvas.width = 0;
          canvas.height = 0;
        }

        if (!isCancelled) {
          setPageImages(rendered);
          setLoading(false);
        }
      } catch (err) {
        console.error('[ProtectedPdfViewer]', err);
        if (!isCancelled) {
          setRenderError(err?.message || (lang === 'en' ? 'Error rendering protected PDF document' : 'Error al renderizar el documento protegido'));
          setLoading(false);
        }
      }
    }

    renderPdf();

    return () => {
      isCancelled = true;
      if (pdfRef.current) {
        try {
          if (typeof pdfRef.current.destroy === 'function') {
            pdfRef.current.destroy();
          }
        } catch (_) {}
        pdfRef.current = null;
      }
    };
  }, [dataUrl, lang]);

  return (
    <div className="relative w-full h-full flex flex-col items-center justify-start select-none" onContextMenu={(e) => e.preventDefault()}>
      {loading && (
        <div className="flex flex-col items-center justify-center gap-3 py-16 text-slate-600 z-10">
          <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-bold">{tPortal('Procesando páginas del documento protegido...', lang)}</span>
        </div>
      )}

      {!loading && renderError && (
        <div className="max-w-lg w-full bg-rose-50 border border-rose-200 rounded-2xl p-5 text-center text-rose-800 space-y-2 z-10 shadow-xs my-6">
          <span className="text-2xl">⚠️</span>
          <p className="text-xs font-bold">{tPortal('Error al cargar el documento protegido', lang)}</p>
          <p className="text-[11px] text-rose-600 font-mono break-all">{renderError}</p>
        </div>
      )}

      {!loading && !renderError && pageImages.length > 0 && (
        <div className="w-full max-h-[68vh] overflow-y-auto px-2 py-4 flex flex-col items-start gap-4 select-none">
          {pageImages.map((img) => (
            <img
              key={img.pageNum}
              src={img.dataUrl}
              alt={`Página ${img.pageNum}`}
              draggable={false}
              onContextMenu={(e) => e.preventDefault()}
              className="w-full max-w-none mx-auto rounded-xl shadow-md select-none pointer-events-none bg-white block"
            />
          ))}
        </div>
      )}
    </div>
  );
}

// =========================================================================
// HELPER: COLORES DE PINES GIS SEGÚN TELEMETRÍA AIS (FASE 3)
// =========================================================================
export function getVesselMapColor(v) {
  const intel = v?.aisIntelligence;
  if (!intel || intel.operationalState === 'UNKNOWN') {
    return '#64748b'; // Gris pizarra (Sin telemetría)
  }
  if (intel.operationalState === 'MOORED') {
    return '#4f46e5'; // Índigo (Atracado)
  }
  if (intel.operationalState === 'ANCHORED') {
    return '#f59e0b'; // Ámbar (Fondeado)
  }
  if (intel.loadCondition === 'BALLAST') {
    return '#2563eb'; // Azul (En lastre)
  }
  if (intel.loadCondition === 'LADEN' || intel.loadCondition === 'PART_LADEN') {
    return '#10b981'; // Verde esmeralda (Cargado)
  }
  return '#64748b';
}

export function mapVesselsForGlobe(list = []) {
  if (!Array.isArray(list)) return [];
  return list.map((v) => {
    const intel = v?.aisIntelligence;
    const color = getVesselMapColor(v);
    const dest = intel?.isForOrders
      ? 'FOR ORDERS'
      : (intel?.cleanDestination || v.current_destination || v.destination || '');
    const sog = typeof intel?.sog === 'number' ? intel.sog : (v.speed != null ? Number(v.speed) : null);
    const currentDraught = typeof intel?.currentDraught === 'number' ? intel.currentDraught : (v.current_draught_m ?? v.draftMeters);
    const maxDraft = typeof intel?.maxDraft === 'number' ? intel.maxDraft : v.draftMeters;

    const isConfirmed = Boolean(v?.isOpenConfirmed);
    const resolvedOpenPort = isConfirmed ? (v.openPort || v.open_port || '') : '';
    const resolvedOpenDate = isConfirmed ? (v.openDate || v.open_date || '') : '';

    return {
      ...v,
      openPort: resolvedOpenPort,
      open_port: resolvedOpenPort,
      openDate: resolvedOpenDate,
      open_date: resolvedOpenDate,
      markerColor: color,
      pinColor: color,
      destination: dest,
      current_destination: dest,
      speed: sog,
      sog: sog,
      currentDraught,
      current_draught_m: currentDraught,
      draftMeters: maxDraft,
      draft_meters: maxDraft,
      is_ballast: intel?.loadCondition === 'BALLAST',
      loadCondition: intel?.loadCondition || v.loadCondition,
      load_condition: intel?.loadCondition || v.load_condition,
      statusCategory: intel?.statusLabel || v.statusCategory,
    };
  });
}

// =========================================================================
// HELPER: LECTURA REACTIVA DEL ESTADO DEL ESTIMADOR / MOTOR (VISTA ARMADOR)
// =========================================================================
function readLiveEstimationStateOwner(fleet = []) {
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
      imo: '',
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
      loadRate: 0,
      dischRate: 0,
      laydays: '',
      cancelling: '',
      laydaysFree: 0,
      demurrageRate: 0,
      freightRate: 0,
      breakEven: 0,
      sugOwner: 0,
      totalDays: 0,
      daysLaden: 0,
      daysBallast: 0,
      daysPort: 0,
      marginDays: 0,
      tceDaily: 0,
      tceTarget: 13000,
      tceSpread: 0,
      effectiveBuyRate: 0,
      dailyOpex: 0,
      etsCost: 0,
      hasWeatherRisk: false,
      hasDemurrageRisk: false,
      hasBallastRisk: false,
      isDraftOversized: false,
      hasDraftRisk: false,
      draftRiskMessage: '',
      cargoExceedsDwt: false,
      activeReference: 'VY-SPOT',
      vesselDraft: 0,
      polDraftLimit: 0,
      podDraftLimit: 0
    };
  }

  const s = window.State || {};
  const scStore = typeof window.SeaCharterStore?.getState === 'function' ? window.SeaCharterStore.getState() : {};
  const ler = window.lastEstimationResult || {};
  const lastDraftValidation = window.__lastDraftValidation || null;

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

  // 2. Buque Evaluado (en orden de lectura especificado)
  const vesselName = (
    s.vessel ||
    s.vesselName ||
    scStore.vessel ||
    scStore.vesselName ||
    domVal('nombre-buque-calculadora') ||
    domVal('vessel-search') ||
    domVal('vessel-name') ||
    ''
  ).trim();

  let imo = (
    s.imo ||
    s.imoNumber ||
    scStore.imo ||
    scStore.imoNumber ||
    domVal('vessel-identity-imo') ||
    domVal('vessel-imo') ||
    ''
  ).trim();

  let dwt = num(s.dwt) || num(scStore.dwt) || domNum('vessel-dwt') || domNum('vessel-identity-dwt') || 0;

  // Si no hay DWT o IMO, intentar enriquecer cruzando con la flota del Armador
  if (Array.isArray(fleet) && fleet.length > 0 && vesselName) {
    const matchedVessel = fleet.find(
      (v) => (v.vesselName && v.vesselName.toLowerCase() === vesselName.toLowerCase()) ||
             (v.name && v.name.toLowerCase() === vesselName.toLowerCase()) ||
             (imo && String(v.imoNumber || v.imo) === imo)
    );
    if (matchedVessel) {
      if (!dwt && (matchedVessel.dwt || matchedVessel.deadweight)) dwt = num(matchedVessel.dwt || matchedVessel.deadweight);
      if (!imo && (matchedVessel.imoNumber || matchedVessel.imo)) imo = String(matchedVessel.imoNumber || matchedVessel.imo).trim();
    }
  }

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

  // 3. Viabilidad Física (Calados y Carga)
  const cargoQty = num(s.cargo) || num(s.cargoQuantity) || num(scStore.cargo) || domNum('cargo-qty') || 0;
  const cargoType = s.cargoType || scStore.cargoType || domVal('cargo-type') || '';
  const vesselDraft = num(s.draft) || num(s.vesselDraft) || num(scStore.draft) || domNum('vessel-draft') || domNum('vessel-max-draft') || 0;
  const polDraftLimit = domNum('port-pol-draft');
  const podDraftLimit = domNum('port-pod-draft');

  const isDraftOversized = lastDraftValidation?.status === 'OVERSIZED';
  const hasDraftLimitExceeded = (polDraftLimit > 0 && vesselDraft > polDraftLimit) || (podDraftLimit > 0 && vesselDraft > podDraftLimit);
  const hasDraftRisk = isDraftOversized || hasDraftLimitExceeded;
  const draftRiskMessage = lastDraftValidation?.message || (hasDraftLimitExceeded ? `Calado del buque (${vesselDraft.toFixed(2)}m) supera cota máx admisible en puerto` : '');
  const cargoExceedsDwt = Boolean(dwt > 0 && cargoQty > 0 && cargoQty > dwt);

  // 4. Costes Portuarios y Búnker
  const pdaPol = num(s.pdaPol) || num(scStore.pdaPol) || domNum('pda-pol') || 0;
  const pdaPod = num(s.pdaPod) || num(scStore.pdaPod) || domNum('pda-pod') || 0;
  const totalPortExpenses = num(s.costPda) || num(s.gastos_puerto?.totalPortCost) || domNum('res-cost-pda') || (pdaPol + pdaPod);
  const priceSea = num(s.priceSea) || num(scStore.priceSea) || domNum('price-sea') || num(s.priceIfo) || domNum('price-ifo') || 0;
  const pricePort = num(s.pricePort) || num(scStore.pricePort) || domNum('price-port') || 0;

  // 5. Laytime y Ritmos de Carga
  const loadRate = num(s.loadRate) || num(scStore.loadRate) || domNum('rate-load') || 0;
  const dischRate = num(s.dischRate) || num(s.dischargeRate) || num(scStore.dischRate) || domNum('rate-disch') || 0;
  const laydays = s.laydays || s.laycanDate || domVal('gc-laycan-date') || domVal('asb-laycan-date') || '';
  const cancelling = s.cancelling || s.cancellingDate || domVal('gc-cancel-date') || domVal('asb-cancel-date') || '';
  const laydaysFree = domNum('laycan-dias-libres') || 0;
  const demurrageRate = num(s.demurrage) || num(scStore.demurrage) || domNum('demurrage-rate') || 0;

  // 6. Flete y Rentabilidad Armador (sin datos de cargador/fletador)
  const freightRate = num(s.freightRate) || num(scStore.freightRate) || domNum('freight-rate') || 0;
  const breakEven = num(ler.breakEven) || num(s.breakEven) || num(s.breakEvenArmador) || domNum('res-breakeven') || domNum('res-cost-base-break-even') || 0;
  const sugOwner = num(ler.sugOwner) || num(s.sugOwner) || domNum('res-sug-owner') || freightRate;
  const effectiveBuyRate = freightRate > 0 ? freightRate : (sugOwner > 0 ? sugOwner : breakEven);

  // Días de navegación
  const hasVesselAndSpeed = Boolean(dwt > 0 && (spdLaden > 0 || spdBallast > 0));
  const rawTotalDays = num(s.totalDays) || domNum('res-days-total') || 0;

  let daysLaden = 0;
  let daysBallast = 0;
  let daysPort = 0;
  let totalDays = 0;

  if (hasVesselAndSpeed) {
    daysLaden = domNum('res-days-laden') || (distLaden > 0 && spdLaden > 0 ? distLaden / (spdLaden * 24) : 0);
    daysBallast = domNum('res-days-ballast') || (distBallast > 0 && spdBallast > 0 ? distBallast / (spdBallast * 24) : 0);
    daysPort = domNum('res-days-port') || 0;

    const sumLegs = daysLaden + daysPort + daysBallast;
    if (rawTotalDays <= 0 && sumLegs > 0) {
      totalDays = sumLegs;
    } else if (rawTotalDays > 0 && sumLegs > 0) {
      totalDays = Math.max(rawTotalDays, sumLegs);
    } else {
      totalDays = rawTotalDays;
    }
  } else {
    daysLaden = 0;
    daysBallast = 0;
    daysPort = 0;
    totalDays = 0;
  }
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

  // OPEX diario y ETS
  const dailyOpex = num(s.opex) || num(s.dailyOpex) || num(scStore.opex) || domNum('opex-daily') || domNum('cost-plus-daily-opex') || 0;
  const etsCost = num(s.etsCost) || num(scStore.etsCost) || 0;

  // Alertas de Riesgo Operacional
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
    imo,
    spdLaden,
    spdBallast,
    consSea,
    consPort,
    isDataBridge,
    cargoQty,
    cargoType,
    vesselDraft,
    polDraftLimit,
    podDraftLimit,
    isDraftOversized,
    hasDraftRisk,
    draftRiskMessage,
    cargoExceedsDwt,
    pdaPol,
    pdaPod,
    totalPortExpenses,
    priceSea,
    pricePort,
    loadRate,
    dischRate,
    laydays,
    cancelling,
    laydaysFree,
    demurrageRate,
    freightRate,
    breakEven,
    sugOwner,
    effectiveBuyRate,
    dailyOpex,
    etsCost,
    totalDays,
    daysLaden,
    daysBallast,
    daysPort,
    marginDays,
    tceDaily,
    tceTarget,
    tceSpread,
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
            el.classList.add('ring-2', 'ring-blue-500', 'ring-offset-2');
            setTimeout(() => {
              el.classList.remove('ring-2', 'ring-blue-500', 'ring-offset-2');
            }, 2500);
          }, 80);
        }
      }, 150);
    }
  }
}

export { formatFleetOpenDate };

/**
 * Auto-selección inteligente de pestaña inicial en el detalle de expediente del Portal Armador:
 * - Si el expediente está FIXED, ON_SUBS, CP_FINAL_ISSUED, CP_SENT_FOR_VERIFICATION, RECAP_SENT_TO_OWNER o aceptado -> 'recap_cp'
 * - Si tiene PDAs nuevas compartidas pendientes de revisar y aún no está en Recap -> 'pdas_vetting'
 * - En el resto de casos (nueva consulta / pendiente de cotizar) -> 'quote'
 *
 * @param {Object|null} inquiry
 * @param {Object|null} workflow
 * @returns {'recap_cp' | 'pdas_vetting' | 'quote'}
 */
export function computeInitialOwnerInquiryTab(inquiry, workflow) {
  if (!inquiry && !workflow) return 'quote';

  const stage = String(workflow?.workflow_stage || workflow?.stage || '').trim().toUpperCase();
  const status = String(inquiry?.status || '').trim().toUpperCase();
  const chartererResp = String(inquiry?.chartererResponseStatus || inquiry?.charterer_response_status || '').trim().toUpperCase();

  const isFixedOrRecap =
    status === 'FIXED' ||
    status === 'ON_SUBS' ||
    status === 'CP_FINAL_ISSUED' ||
    status === 'CP_SENT_FOR_VERIFICATION' ||
    status === 'RECAP_SENT_TO_OWNER' ||
    status === 'SENT_TO_OWNER_FOR_RECAP' ||
    status === 'ACCEPTED' ||
    status === 'ACCEPTED_BY_CHARTERER' ||
    status === 'ACCEPTED_PENDING_OWNER' ||
    status === 'CONTACT_UNLOCKED' ||
    stage === 'FIXED' ||
    stage === 'ON_SUBS' ||
    stage === 'CP_FINAL_ISSUED' ||
    stage === 'CP_SENT_FOR_VERIFICATION' ||
    stage === 'RECAP_SENT_TO_OWNER' ||
    stage === 'SENT_TO_OWNER_FOR_RECAP' ||
    Boolean(workflow?.is_fixed) ||
    Boolean(inquiry?.acceptedByChartererAt) ||
    Boolean(inquiry?.contactUnlockedAt) ||
    chartererResp === 'ACCEPTED_PENDING_OWNER' ||
    chartererResp === 'CONTACT_UNLOCKED';

  if (isFixedOrRecap) {
    return 'recap_cp';
  }

  const hasPdas =
    Boolean(inquiry?.hasSharedPdas) ||
    Boolean(inquiry?.pendingPdaReview) ||
    (Array.isArray(inquiry?.sharedPdas) && inquiry.sharedPdas.length > 0) ||
    (Array.isArray(inquiry?.shared_pdas) && inquiry.shared_pdas.length > 0) ||
    Boolean(workflow?.has_shared_pdas) ||
    Boolean(workflow?.has_pdas);

  if (hasPdas) {
    return 'pdas_vetting';
  }

  return 'quote';
}

/**
 * Resuelve y cruza datos reales de contratos FIXED para Estimador & Viajes e Historial de Recaps:
 * Prioriza el buque nominado real de la C/P y resuelve el IMO desde fleet si es necesario.
 *
 * @param {Object} entry - Workflow, recap o consulta comercial
 * @param {Array} [inquiries=[]] - Lista de consultas para cruce de datos
 * @param {Array} [fleet=[]] - Flota del armador para resolver IMO por nombre
 * @returns {Object|null} Objeto normalizado de contrato/viaje
 */
export function resolveFixedVoyageEntry(entry, inquiries = [], fleet = []) {
  if (!entry) return null;

  const cpJson = entry.charter_party_json || {};
  const recapJson = entry.recap_json || {};
  const nominationJson = entry.owner_nomination_json || {};

  const ref = String(
    entry.charter_party_number ||
    cpJson.charter_party_number ||
    cpJson.editorState?.ref ||
    recapJson.recap_reference ||
    entry.contract_reference ||
    entry.contract_ref ||
    entry.fixture_reference ||
    entry.reference ||
    (entry.id ? `CP-${String(entry.id).slice(-6).toUpperCase()}` : '')
  ).trim();

  if (!ref) return null;

  const linkedInqId = entry.inquiry_id || entry.inquiryId || entry.id;
  const linkedFixId = entry.broker_fixture_id || entry.brokerFixtureId || entry.fixture_id;
  const linkedInq =
    (inquiries || []).find((i) => String(i.id) === String(linkedInqId)) ||
    (linkedFixId ? (inquiries || []).find((i) => String(i.brokerFixtureId || i.broker_fixture_id || i.fixture_id) === String(linkedFixId)) : null) ||
    null;

  const cleanFirstLine = (val) => {
    if (!val) return '';
    if (typeof val !== 'string') return String(val).trim();
    const first = val.split('\n').map((s) => s.trim()).find(Boolean) || '';
    return first.trim();
  };

  const cleanVesselName = (val) => {
    const raw = cleanFirstLine(val);
    if (!raw) return '';
    const norm = raw.replace(/^M\/V\s+/i, '').trim().toUpperCase();
    if (norm === 'TBN' || norm === 'BUQUE TBN' || norm === 'VESSEL TBN' || norm === 'T.B.N.' || norm === 'T B N') {
      return '';
    }
    return raw;
  };

  const extractImoFromText = (val) => {
    if (!val) return '';
    if (typeof val === 'number') return String(val);
    const m = String(val).match(/\b(?:IMO\s*[:#-]?\s*)?(\d{7})\b/i);
    return m ? m[1] : '';
  };

  const extractVesselFromRenderedHtml = (html) => {
    if (!html || typeof html !== 'string') return '';
    const m = html.match(/(?:5\.\s*Vessel['’]s\s*name|Box\s*5)[^<]*<\/t[dh]>\s*<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/i)
      || html.match(/(?:5\.\s*Vessel['’]s\s*name|Box\s*5)[\s\S]*?<div[^>]*>([\s\S]*?)<\/div>/i);
    if (m && m[1]) {
      const stripped = m[1].replace(/<[^>]+>/g, ' ').trim();
      return cleanFirstLine(stripped);
    }
    return '';
  };

  // 1. Prioridad estricta al buque real de la Charter Party GENCON / Nominación del armador
  const rawVesselName =
    cleanVesselName(cpJson.boxes?.vessel_name) ||
    cleanVesselName(cpJson.boxes?.box5) ||
    cleanVesselName(cpJson.editorState?.boxes?.box5) ||
    cleanVesselName(cpJson.editorState?.fields?.vessel_name) ||
    cleanVesselName(cpJson.vessel_name) ||
    cleanVesselName(cpJson.editorState?.vesselName) ||
    cleanVesselName(nominationJson.vessel_name) ||
    cleanVesselName(entry.owner_nomination_json?.vessel_name) ||
    cleanVesselName(entry.owner_vessel_name) ||
    cleanVesselName(entry.nominated_vessel_name) ||
    cleanVesselName(entry.vessel_name) ||
    cleanVesselName(extractVesselFromRenderedHtml(cpJson.editorState?.renderedHtml || cpJson.renderedHtml || entry.cp_document_text)) ||
    cleanVesselName(recapJson.nominated_vessel_name) ||
    cleanVesselName(recapJson.vessel_name) ||
    cleanVesselName(entry.vessel?.name) ||
    cleanVesselName(entry.vessel?.vesselName) ||
    // 2. Fallback secundario: buque de la consulta previa (solo si no hay nominación ni C/P)
    cleanVesselName(linkedInq?.quotedVesselName) ||
    cleanVesselName(linkedInq?.selectedVesselName) ||
    cleanVesselName(linkedInq?.vesselName) ||
    cleanVesselName(linkedInq?.vessel?.vesselName) ||
    cleanVesselName(linkedInq?.vessel?.name) ||
    '';

  const vesselName = rawVesselName || 'M/V TBN';

  // 1. IMO desde la Charter Party o nominación del armador
  let imoNumber =
    entry.vessel_imo ||
    entry.imo_number ||
    entry.imo ||
    nominationJson.vessel_imo ||
    nominationJson.imo_number ||
    nominationJson.imo ||
    cpJson.boxes?.vessel_imo ||
    cpJson.boxes?.imo ||
    cpJson.editorState?.fields?.vessel_imo ||
    cpJson.vessel_imo ||
    cpJson.editorState?.vesselImo ||
    recapJson.vessel_imo ||
    recapJson.imo_number ||
    entry.vessel?.imoNumber ||
    entry.vessel?.imo ||
    extractImoFromText(cpJson.boxes?.box5 || cpJson.editorState?.boxes?.box5) ||
    extractImoFromText(cpJson.editorState?.renderedHtml || cpJson.renderedHtml || entry.cp_document_text) ||
    '';

  // 2. Si no hay IMO directo en C/P/nominación, buscar coincidencia por nombre en fleet
  if (!imoNumber && vesselName && vesselName !== 'M/V TBN' && Array.isArray(fleet) && fleet.length > 0) {
    const cleanVName = vesselName.replace(/^M\/V\s+/i, '').toLowerCase().trim();
    const matchedFleetVessel = fleet.find((v) => {
      const fName = String(v.vesselName || v.name || '').replace(/^M\/V\s+/i, '').toLowerCase().trim();
      return fName && (fName === cleanVName || fName.includes(cleanVName) || cleanVName.includes(fName));
    });
    if (matchedFleetVessel) {
      imoNumber = matchedFleetVessel.imoNumber || matchedFleetVessel.imo || '';
    }
  }

  // 3. Fallback a la consulta vinculada solo si el buque coincide o no hubo nominación específica
  if (!imoNumber && linkedInq) {
    const inqVName = cleanFirstLine(linkedInq.vesselName || linkedInq.vessel?.vesselName || linkedInq.vessel?.name);
    const cleanInqName = inqVName.replace(/^M\/V\s+/i, '').toLowerCase().trim();
    const cleanVName = vesselName.replace(/^M\/V\s+/i, '').toLowerCase().trim();
    if (!vesselName || vesselName === 'M/V TBN' || !cleanInqName || cleanInqName === cleanVName) {
      imoNumber =
        linkedInq.quotedVesselImo ||
        linkedInq.selectedVesselImo ||
        linkedInq.imoNumber ||
        linkedInq.vessel?.imoNumber ||
        linkedInq.vessel?.imo ||
        '';
    }
  }

  imoNumber = imoNumber ? String(imoNumber) : 'N/D';

  const polName =
    entry.load_port ||
    entry.pol_name ||
    entry.polName ||
    cpJson.boxes?.load_port ||
    cpJson.boxes?.box10 ||
    cpJson.load_port ||
    cpJson.editorState?.polName ||
    recapJson.load_port ||
    linkedInq?.polName ||
    linkedInq?.load_port ||
    'POL';

  const podName =
    entry.discharge_port ||
    entry.pod_name ||
    entry.podName ||
    cpJson.boxes?.discharge_port ||
    cpJson.boxes?.box11 ||
    cpJson.discharge_port ||
    cpJson.editorState?.podName ||
    recapJson.discharge_port ||
    linkedInq?.podName ||
    linkedInq?.discharge_port ||
    'POD';

  const cargoName =
    entry.cargo_type ||
    entry.cargo_name ||
    entry.cargoProduct ||
    cpJson.boxes?.cargo_type ||
    cpJson.boxes?.box7 ||
    cpJson.cargo_type ||
    cpJson.editorState?.cargoProduct ||
    recapJson.cargo_type ||
    linkedInq?.cargoProduct ||
    linkedInq?.cargo_type ||
    'Carga General';

  const cargoQty = Number(
    entry.quantity_mt ||
    entry.cargo_quantity_mt ||
    entry.cargoQtyMt ||
    cpJson.boxes?.quantity_mt ||
    cpJson.quantity_mt ||
    cpJson.editorState?.cargoQtyMt ||
    recapJson.quantity_mt ||
    linkedInq?.cargoQtyMt ||
    linkedInq?.quantity_mt ||
    0
  );

  return {
    id: entry.id || `voy-${ref.toUpperCase()}`,
    contract_ref: entry.charter_party_number || cpJson.charter_party_number || entry.contract_reference || entry.contract_ref || entry.fixture_reference || entry.reference || ref,
    vessel_name: vesselName,
    imo_number: imoNumber,
    pol_name: polName,
    pod_name: podName,
    cargo_name: cargoName,
    cargo_quantity_mt: cargoQty,
    route_progress_pct: entry.route_progress_pct != null ? Number(entry.route_progress_pct) : 100,
    demurrage_usd: Number(entry.demurrage_usd || cpJson.demurrage_rate_usd || recapJson.demurrage_rate_usd || 0),
    inquiry_id: entry.inquiry_id || entry.inquiryId || (entry.status ? entry.id : linkedInq?.id || null),
    workflow: entry.workflow_stage ? entry : null,
    is_fixed_contract: true,
  };
}

export function OwnerPortalWorkspace() {
  const { lang } = useCommercialPortalLang();
  // Diccionario unificado estático: tPortal traduce a EN si lang === 'en', y preserva ES base para español y lenguajes secundarios.
  const tPortal = useCallback((key, targetLang = lang, params) => commercialTPortal(key, targetLang, params), [lang]);
  const [activeTab, setActiveTab] = useState('control'); // 'control' | 'vetting' | 'voyages' | 'recaps'
  const [ownerRecapsList, setOwnerRecapsList] = useState([]);
  const [copiedOwnerRecapId, setCopiedOwnerRecapId] = useState(null);
  const [negotiationCargo, setNegotiationCargo] = useState(null);
  const [postFixtureCargo, setPostFixtureCargo] = useState(null);
  const [postFixtureViewMode, setPostFixtureViewMode] = useState('drawer');
  const [fleet, setFleet] = useState([]);
  const [voyages, setVoyages] = useState([]);
  const [inquiries, setInquiries] = useState([]);
  const [selectedVesselPositions, setSelectedVesselPositions] = useState({});
  const [session, setSession] = useState(null);
  const sessionRef = useRef(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  const isInternalAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(String(session?.role || session?.user?.role || session?.session?.role || '').toUpperCase()) || Boolean(session?.isSuperAdmin);
  const isOwnerAccount = ['OWNER', 'SHIPOWNER'].includes(String(session?.role || session?.user?.role || session?.session?.role || '').toUpperCase()) || (!isInternalAdmin);
  const canAccessRadarPol = isInternalAdmin || isOwnerAccount;
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [authRequired, setAuthRequired] = useState(false);
  const authBlockedRef = useRef(false);

  const handleOpenOwnerLogin = useCallback((tab = 'login') => {
    if (typeof window !== 'undefined') {
      if (typeof window.openRegisterModal === 'function') {
        window.openRegisterModal({ role: 'OWNER' });
        if (typeof window.switchAuthTab === 'function') {
          window.switchAuthTab(tab);
        }
      } else {
        window.dispatchEvent(new CustomEvent('seacharter:open-auth-modal', { detail: { role: 'OWNER', tab } }));
      }
    }
  }, []);
  const [filterCategory, setFilterCategory] = useState('ALL'); // 'ALL' | 'OPEN' | 'EN_OPERATIVA'
  const [fleetAisFilter, setFleetAisFilter] = useState('ALL'); // 'ALL' | 'LADEN' | 'BALLAST' | 'ANCHORED_MOORED'
  const [fleetSearchQuery, setFleetSearchQuery] = useState('');

  const fleetAisCounts = useMemo(() => {
    let laden = 0;
    let ballast = 0;
    let anchored = 0;
    let moored = 0;
    let unknown = 0;

    for (const v of fleet) {
      const intel = v.aisIntelligence;
      if (intel) {
        if (intel.operationalState === 'MOORED') {
          moored++;
        } else if (intel.operationalState === 'ANCHORED') {
          anchored++;
        }

        if (intel.loadCondition === 'LADEN' || intel.loadCondition === 'PART_LADEN') {
          laden++;
        } else if (intel.loadCondition === 'BALLAST') {
          ballast++;
        }

        if (intel.operationalState === 'UNKNOWN') {
          unknown++;
        }
      } else {
        unknown++;
      }
    }

    return {
      total: fleet.length,
      laden,
      ballast,
      anchored,
      moored,
      anchoredMoored: anchored + moored,
      unknown,
    };
  }, [fleet]);

  // Commercial status counts for filter toggle buttons
  const fleetStatusCounts = useMemo(() => {
    let openCount = 0;
    let operationalCount = 0;
    for (const v of fleet) {
      if (v.isOpenConfirmed) {
        openCount++;
      } else if (v.statusCategory === 'EN_OPERATIVA' || v.commercialAvailability === 'EN_OPERATIVA') {
        operationalCount++;
      }
    }
    return {
      total: fleet.length,
      openCount,
      operationalCount,
    };
  }, [fleet]);

  // Filtered fleet: commercial status + AIS draft/operational filter + search query (declared before any effect/handler)
  const displayedFleet = useMemo(() => {
    return fleet.filter((v) => {
      // 1. Commercial status category: 'OPEN' filters strictly confirmed open vessels
      if (filterCategory === 'OPEN' && (!v.isOpenConfirmed || v.statusCategory !== 'OPEN')) return false;
      if (filterCategory === 'EN_OPERATIVA' && v.statusCategory !== 'EN_OPERATIVA') return false;

      // 2. AIS Draft & Kinematic operational filter
      if (fleetAisFilter === 'LADEN') {
        const cond = v.aisIntelligence?.loadCondition;
        if (cond !== 'LADEN' && cond !== 'PART_LADEN') return false;
      } else if (fleetAisFilter === 'BALLAST') {
        if (v.aisIntelligence?.loadCondition !== 'BALLAST') return false;
      } else if (fleetAisFilter === 'ANCHORED_MOORED') {
        const op = v.aisIntelligence?.operationalState;
        if (op !== 'ANCHORED' && op !== 'MOORED') return false;
      } else if (fleetAisFilter === 'UNDERWAY') {
        const op = v.aisIntelligence?.operationalState;
        const spd = Number(v.aisIntelligence?.speedKts || v.speed || 0);
        if (op !== 'UNDERWAY' && spd <= 0.5) return false;
      } else if (fleetAisFilter === 'IN_PORT') {
        const op = v.aisIntelligence?.operationalState;
        if (op !== 'MOORED' && op !== 'IN_PORT' && op !== 'BERTHED') return false;
      } else if (fleetAisFilter === 'ANCHORED') {
        const op = v.aisIntelligence?.operationalState;
        if (op !== 'ANCHORED') return false;
      } else if (fleetAisFilter === 'NO_SIGNAL') {
        if (v.aisIntelligence && (v.aisIntelligence?.isRealtime || v.aisIntelligence?.lastUpdatedMs)) {
          if (!v.aisIntelligence?.isStale && v.aisIntelligence?.status !== 'LOST') return false;
        }
      }

      // 3. Search query
      if (fleetSearchQuery && fleetSearchQuery.trim()) {
        const q = fleetSearchQuery.trim().toLowerCase();
        const vName = (v.vesselName || '').toLowerCase();
        const imo = String(v.imoNumber || v.imo || '').toLowerCase();
        const port = (v.openPort || '').toLowerCase();
        const cleanDest = (v.aisIntelligence?.cleanDestination || '').toLowerCase();
        const rawDest = (v.aisIntelligence?.rawDestination || '').toLowerCase();
        if (!vName.includes(q) && !imo.includes(q) && !port.includes(q) && !cleanDest.includes(q) && !rawDest.includes(q)) {
          return false;
        }
      }

      return true;
    });
  }, [fleet, filterCategory, fleetAisFilter, fleetSearchQuery]);
  const [inquiryFilter, setInquiryFilter] = useState('ALL'); // 'ALL' | 'PENDING' | 'QUOTED' | 'REJECTED' | 'BLOCKED'
  const [selectedInquiryId, setSelectedInquiryId] = useState(null);
  const selectedInquiry = useMemo(() => {
    if (!selectedInquiryId) return null;
    return inquiries.find((i) => String(i.id) === String(selectedInquiryId)) || null;
  }, [inquiries, selectedInquiryId]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && selectedInquiryId) {
        setSelectedInquiryId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedInquiryId]);

  const [activeRequoteInquiryId, setActiveRequoteInquiryId] = useState(null);
  const [requoteFreightRate, setRequoteFreightRate] = useState('');
  const [requoteNotes, setRequoteNotes] = useState('');
  const [actionInProgressId, setActionInProgressId] = useState(null);
  const [copiedChartererId, setCopiedChartererId] = useState(null);

  // Detalle de Expediente: Acordeón de checklist y 3 pestañas clicables
  const [ownerInquiryActiveTab, setOwnerInquiryActiveTab] = useState('quote');
  const [isOwnerChecklistExpanded, setIsOwnerChecklistExpanded] = useState(false);

  // State: Modal de Agentes & PDAs (POL / POD)
  const [isPortAgentsModalOpen, setIsPortAgentsModalOpen] = useState(false);

  // State: Circuito Cerrado Fixture Recap & Charter Party
  const [ownerWorkflowsMap, setOwnerWorkflowsMap] = useState({});

  // Auto-selección inteligente de pestaña y reseteo de acordeón al abrir un expediente
  useEffect(() => {
    if (selectedInquiry) {
      const currentWf = ownerWorkflowsMap[selectedInquiry.id];
      setOwnerInquiryActiveTab(computeInitialOwnerInquiryTab(selectedInquiry, currentWf));
      setIsOwnerChecklistExpanded(false);
    }
  }, [selectedInquiry?.id]);

  // Sincronización reactiva de viajes y contratos activos (incluyendo contratos FIXED y CP_FINAL_ISSUED)
  const mergedVoyages = useMemo(() => {
    const list = Array.isArray(voyages) ? [...voyages] : [];
    const seenRefs = new Set(list.map((v) => String(v.contract_ref || v.fixture_id || v.id || '').trim().toUpperCase()));

    const addFixedEntry = (entry) => {
      if (!entry) return;
      const voy = resolveFixedVoyageEntry(entry, inquiries, fleet);
      if (!voy || !voy.contract_ref) return;
      const cleanRef = voy.contract_ref.trim().toUpperCase();
      if (seenRefs.has(cleanRef)) return;
      seenRefs.add(cleanRef);

      if (!voy.workflow && voy.inquiry_id) {
        voy.workflow = ownerWorkflowsMap?.[voy.inquiry_id] || null;
      }
      list.push(voy);
    };

    // 1. Workflows en estado FIXED o CP_FINAL_ISSUED
    Object.values(ownerWorkflowsMap || {}).forEach((wf) => {
      const stage = String(wf?.workflow_stage || '').toUpperCase();
      if (stage === 'FIXED' || stage === 'CP_FINAL_ISSUED' || wf?.charter_party_number) {
        addFixedEntry(wf);
      }
    });

    // 2. Recaps del armador en estado FIXED o con C/P emitida
    (ownerRecapsList || []).forEach((recap) => {
      const stage = String(recap?.workflow_stage || recap?.status || '').toUpperCase();
      if (stage === 'FIXED' || stage === 'CP_FINAL_ISSUED' || recap?.charter_party_number) {
        addFixedEntry(recap);
      }
    });

    // 3. Consultas en estado FIXED o con workflow vinculado FIXED
    (inquiries || []).forEach((inq) => {
      const st = String(inq?.status || '').toUpperCase();
      const currentWf = ownerWorkflowsMap?.[inq.id];
      const wfStage = String(currentWf?.workflow_stage || '').toUpperCase();
      if (st === 'FIXED' || st === 'CP_FINAL_ISSUED' || wfStage === 'FIXED' || wfStage === 'CP_FINAL_ISSUED') {
        addFixedEntry({
          ...inq,
          ...(currentWf || {}),
          id: currentWf?.id || inq.id,
          inquiry_id: inq.id,
        });
      }
    });

    return list;
  }, [voyages, ownerWorkflowsMap, ownerRecapsList, inquiries, fleet]);

  // Sincronización reactiva del Historial de Recaps con los expedientes formalizados
  const mergedOwnerRecaps = useMemo(() => {
    const list = Array.isArray(ownerRecapsList) ? [...ownerRecapsList] : [];
    const seenRefs = new Set(list.map((r) => String(r.fixture_id || r.id || r.reference || r.charter_party_number || '').trim().toUpperCase()));

    const addFixedRecap = (entry) => {
      if (!entry) return;
      const voyData = resolveFixedVoyageEntry(entry, inquiries, fleet) || {};
      const ref = String(
        entry.charter_party_number ||
        entry.charter_party_json?.charter_party_number ||
        entry.recap_json?.recap_reference ||
        entry.contract_reference ||
        entry.contract_ref ||
        entry.fixture_reference ||
        entry.reference ||
        voyData.contract_ref ||
        (entry.id ? `CP-${String(entry.id).slice(-6).toUpperCase()}` : '')
      ).trim();
      if (!ref || seenRefs.has(ref.toUpperCase())) return;
      seenRefs.add(ref.toUpperCase());

      const stage = String(entry.workflow_stage || entry.status || 'FIXED').toUpperCase();
      const isFinal = stage === 'FIXED' || stage === 'CP_FINAL_ISSUED';

      const linkedInq = (inquiries || []).find((i) => String(i.id) === String(entry.inquiry_id || entry.id || voyData.inquiry_id));

      const rawFreight =
        entry.freight_rate_usd != null && entry.freight_rate_usd !== '-' && entry.freight_rate_usd !== '' ? entry.freight_rate_usd :
        entry.agreed_freight_usd != null ? entry.agreed_freight_usd :
        entry.charter_party_json?.freight_rate_usd != null ? entry.charter_party_json?.freight_rate_usd :
        entry.charter_party_json?.boxes?.freight_rate != null ? entry.charter_party_json?.boxes?.freight_rate :
        entry.charter_party_json?.editorState?.fields?.freight_rate != null ? entry.charter_party_json?.editorState?.fields?.freight_rate :
        entry.recap_json?.freight_rate_usd != null ? entry.recap_json?.freight_rate_usd :
        linkedInq?.quotedFreightUsdMt != null ? linkedInq?.quotedFreightUsdMt :
        linkedInq?.freightRateUsd != null ? linkedInq?.freightRateUsd :
        linkedInq?.agreedFreightUsd != null ? linkedInq?.agreedFreightUsd :
        null;

      list.push({
        id: entry.id || `recap-${ref.toUpperCase()}`,
        fixture_id: ref,
        reference: ref,
        charter_party_number: entry.charter_party_number || ref,
        mode: isFinal ? 'final' : 'on_subs',
        status_label: isFinal ? 'FIXED' : 'ON SUBS',
        load_port: voyData.pol_name || entry.load_port || entry.pol_name || 'POL',
        discharge_port: voyData.pod_name || entry.discharge_port || entry.pod_name || 'POD',
        vessel_name: voyData.vessel_name || entry.vessel_name || 'M/V TBN',
        vessel_imo: voyData.imo_number !== 'N/D' ? voyData.imo_number : (entry.vessel_imo || ''),
        cargo_type: voyData.cargo_name || entry.cargo_type || 'Carga General',
        quantity_mt: voyData.cargo_quantity_mt || entry.quantity_mt || 0,
        freight_rate_usd: rawFreight != null && rawFreight !== '-' && rawFreight !== '' ? rawFreight : null,
        rate_basis: entry.rate_basis || 'USD/MT',
        freight_terms: entry.freight_terms || entry.charter_party_json?.freight_terms || 'FIOST',
        created_at: entry.created_at || entry.updated_at || new Date().toISOString(),
        recap_text: entry.recap_text || entry.cp_document_text || (entry.charter_party_json?.editorState?.renderedHtml ? 'C/P formalizada y sellada en SeaCharter Core PRO.' : 'Expediente cerrado con Charter Party.'),
        inquiry_id: voyData.inquiry_id || entry.inquiry_id || entry.id,
        workflow: entry.workflow_stage ? entry : (ownerWorkflowsMap?.[entry.id] || null),
      });
    };

    // 1. Workflows en estado FIXED, CP_FINAL_ISSUED o ON_SUBS
    Object.values(ownerWorkflowsMap || {}).forEach((wf) => {
      const stage = String(wf?.workflow_stage || '').toUpperCase();
      if (stage === 'FIXED' || stage === 'CP_FINAL_ISSUED' || stage === 'ON_SUBS' || wf?.charter_party_number) {
        addFixedRecap(wf);
      }
    });

    // 2. Consultas en estado ON_SUBS, FIXED o CP_FINAL_ISSUED
    (inquiries || []).forEach((inq) => {
      const st = String(inq?.status || '').toUpperCase();
      const currentWf = ownerWorkflowsMap?.[inq.id];
      const wfStage = String(currentWf?.workflow_stage || '').toUpperCase();
      if (st === 'FIXED' || st === 'CP_FINAL_ISSUED' || st === 'ON_SUBS' || wfStage === 'FIXED' || wfStage === 'CP_FINAL_ISSUED' || wfStage === 'ON_SUBS') {
        addFixedRecap({
          ...inq,
          ...(currentWf || {}),
          id: currentWf?.id || inq.id,
          inquiry_id: inq.id,
        });
      }
    });

    return list;
  }, [ownerRecapsList, ownerWorkflowsMap, inquiries, fleet]);
  const [nominateVesselModalOpen, setNominateVesselModalOpen] = useState(false);
  const [nominateFormData, setNominateFormData] = useState({
    vesselName: '',
    vesselImo: '',
    flag: '',
    dwt: '',
    gears: '',
    vesselClass: '',
    ownerLegalName: '',
    ownerTaxId: '',
    ownerAddress: '',
    ownerContact247: '',
    piClub: '',
    freightBankAccount: '',
    demurrageRateUsd: 4500,
    despatchRateUsd: 2250,
    riderClauses: '',
    notes: '',
  });
  const [ownerCorrectionModalOpen, setOwnerCorrectionModalOpen] = useState(false);
  const [ownerCorrectionRemarks, setOwnerCorrectionRemarks] = useState('');
  const [isSubmittingOwnerAction, setIsSubmittingOwnerAction] = useState(false);

  // Estado para PDAs compartidas por el Bróker con el Armador
  const [sharedPdas, setSharedPdas] = useState([]);
  const [isLoadingSharedPdas, setIsLoadingSharedPdas] = useState(false);
  const [appliedPdaId, setAppliedPdaId] = useState(null);
  const [appliedPdaByLeg, setAppliedPdaByLeg] = useState({ POL: null, POD: null });

  const fetchSharedPdasForInquiry = useCallback(async (inq) => {
    if (!inq) {
      setSharedPdas([]);
      return;
    }
    const fixId = inq.brokerFixtureId || inq.broker_fixture_id || inq.fixture_id || inq.id;
    const ownerEmail = inq.ownerEmail || session?.user?.email || '';
    const polName = inq.polName || '';
    const podName = inq.podName || '';

    setIsLoadingSharedPdas(true);
    try {
      const params = new URLSearchParams();
      if (fixId) params.append('fixture_id', String(fixId));
      if (ownerEmail) params.append('owner_email', String(ownerEmail));
      if (polName) params.append('pol_name', String(polName));
      if (podName) params.append('pod_name', String(podName));

      const res = await fetch(`/api/share-pda-owner?${params.toString()}`);
      const data = await res.json();
      if (data.ok && Array.isArray(data.shares)) {
        const targetPorts = [polName, podName].map((p) => String(p || '').trim().toLowerCase()).filter(Boolean);
        const filtered = data.shares.filter((s) => {
          if (fixId && String(s.fixture_id) === String(fixId)) return true;
          const pName = String(s.port_name || s.payload_json?.port_name || '').trim().toLowerCase();
          return targetPorts.length > 0 && targetPorts.includes(pName);
        });
        setSharedPdas(filtered);
      } else {
        setSharedPdas([]);
      }
    } catch (err) {
      console.warn('[OwnerPortal] fetchSharedPdas error:', err);
      setSharedPdas([]);
    } finally {
      setIsLoadingSharedPdas(false);
    }
  }, [session]);

  useEffect(() => {
    if (selectedInquiry) {
      fetchSharedPdasForInquiry(selectedInquiry);
    } else {
      setSharedPdas([]);
    }
  }, [selectedInquiry, fetchSharedPdasForInquiry]);

  const fetchWorkflowForOwnerInquiry = useCallback(async (inqOrId) => {
    const inquiryId = typeof inqOrId === 'object' && inqOrId !== null ? inqOrId.id : inqOrId;
    if (!inquiryId) return;
    const inq = typeof inqOrId === 'object' && inqOrId !== null ? inqOrId : inquiries.find((i) => String(i.id) === String(inquiryId));
    try {
      const res = await fetchRecapWorkflows({
        fixture_id: inq?.brokerFixtureId || inq?.broker_fixture_id || undefined,
        inquiry_id: inq?.id || inquiryId,
        role: 'OWNER',
      });
      if (res?.workflows && res.workflows.length > 0) {
        setOwnerWorkflowsMap((prev) => ({
          ...prev,
          [inquiryId]: res.workflows[0],
        }));
      }
    } catch (err) {
      console.warn('[OwnerPortal] fetchRecapWorkflows error:', err);
    }
  }, [inquiries]);

  useEffect(() => {
    if (selectedInquiryId) {
      const inq = inquiries.find((i) => String(i.id) === String(selectedInquiryId));
      fetchWorkflowForOwnerInquiry(inq || selectedInquiryId);
    }
  }, [selectedInquiryId, inquiries, fetchWorkflowForOwnerInquiry]);

  // Sincronizar badge EXPEDIENTE con la referencia real del expediente abierto si difiere
  useEffect(() => {
    if (!selectedInquiry) return;
    const currentWf = ownerWorkflowsMap?.[selectedInquiry.id] || selectedInquiry.workflow;
    const rawRef =
      currentWf?.charter_party_number ||
      currentWf?.charter_party_json?.editorState?.ref ||
      selectedInquiry.charter_party_number ||
      selectedInquiry.fixture_ref ||
      selectedInquiry.fixture_reference ||
      selectedInquiry.ref_code ||
      selectedInquiry.reference ||
      selectedInquiry.cp_reference ||
      selectedInquiry.contract_ref ||
      selectedInquiry.project_ref ||
      null;
    if (!rawRef) return;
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
  }, [selectedInquiry, ownerWorkflowsMap]);

  // Al volver a la vista Armador, mantener sincronizado el header con el expediente si sigue abierto
  useEffect(() => {
    const handleNavSync = (e) => {
      const view = e?.detail?.view || window.currentView || '';
      if ((view === 'OWNER' || view === 'owner' || view === 'portal-armador') && selectedInquiry) {
        const currentWf = ownerWorkflowsMap?.[selectedInquiry.id] || selectedInquiry.workflow;
        const rawRef =
          currentWf?.charter_party_number ||
          currentWf?.charter_party_json?.editorState?.ref ||
          selectedInquiry.charter_party_number ||
          selectedInquiry.fixture_ref ||
          selectedInquiry.fixture_reference ||
          selectedInquiry.ref_code ||
          selectedInquiry.reference ||
          selectedInquiry.cp_reference ||
          selectedInquiry.contract_ref ||
          selectedInquiry.project_ref ||
          null;
        if (!rawRef) return;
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
    };
    window.addEventListener('navigation:view-change', handleNavSync);
    window.addEventListener('globalviewmodechange', handleNavSync);
    return () => {
      window.removeEventListener('navigation:view-change', handleNavSync);
      window.removeEventListener('globalviewmodechange', handleNavSync);
    };
  }, [selectedInquiry, ownerWorkflowsMap]);

  useEffect(() => {
    if (activeTab === 'recaps' || activeTab === 'vetting') {
      (async () => {
        try {
          const res = await fetchRecapWorkflows({ role: 'OWNER' });
          if (res?.workflows) {
            const map = {};
            for (const wf of res.workflows) {
              if (wf.inquiry_id) map[wf.inquiry_id] = wf;
            }
            setOwnerWorkflowsMap((prev) => ({ ...prev, ...map }));
          }
        } catch (err) {
          console.warn('[OwnerPortal] error loading owner recaps:', err);
        }
      })();
    }
  }, [activeTab]);

  // Sincronización en tiempo real del workflow ante eventos de cambio o foco
  useEffect(() => {
    const handleWorkflowUpdated = (e) => {
      const updatedWf = e.detail;
      if (!updatedWf) return;
      setOwnerWorkflowsMap((prev) => {
        const nextMap = { ...prev };
        if (updatedWf.inquiry_id) nextMap[updatedWf.inquiry_id] = updatedWf;
        if (updatedWf.id) nextMap[updatedWf.id] = updatedWf;
        return nextMap;
      });
      if (selectedInquiryId) {
        const inq = inquiries.find((i) => String(i.id) === String(selectedInquiryId));
        fetchWorkflowForOwnerInquiry(inq || selectedInquiryId);
      }
    };
    window.addEventListener('seacharter:recap-workflow-updated', handleWorkflowUpdated);
    const handleFocus = () => {
      if (selectedInquiryId) {
        const inq = inquiries.find((i) => String(i.id) === String(selectedInquiryId));
        fetchWorkflowForOwnerInquiry(inq || selectedInquiryId);
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('seacharter:recap-workflow-updated', handleWorkflowUpdated);
      window.removeEventListener('focus', handleFocus);
    };
  }, [selectedInquiryId, inquiries, fetchWorkflowForOwnerInquiry]);

  // Radar Real de Proximidad al POL state
  const [controlMode, setControlMode] = useState('MY_FLEET'); // 'RADAR_POL' | 'MY_FLEET'
  const [hasSetInitialMode, setHasSetInitialMode] = useState(false);
  const [polQuery, setPolQuery] = useState('');
  const [polSuggestions, setPolSuggestions] = useState([]);
  const [isSearchingPorts, setIsSearchingPorts] = useState(false);
  const [selectedPol, setSelectedPol] = useState(null);
  const [radarRadius, setRadarRadius] = useState(350); // 150 | 350 | 600 | 1000 NM
  const [radarMinDwt, setRadarMinDwt] = useState('');
  const [radarMaxDwt, setRadarMaxDwt] = useState('');
  const [radarMaxDraft, setRadarMaxDraft] = useState('');
  const [radarOnlyAnchored, setRadarOnlyAnchored] = useState(false);
  const [radarOnlyBallast, setRadarOnlyBallast] = useState(false);
  const [radarVessels, setRadarVessels] = useState([]);
  const [radarSummary, setRadarSummary] = useState(null);
  const [isRadarLoading, setIsRadarLoading] = useState(false);
  const [activeContactVessel, setActiveContactVessel] = useState(null);
  const [contactTemplateLang, setContactTemplateLang] = useState('en');
  const [contactMessageBody, setContactMessageBody] = useState('');
  const [contactSubject, setContactSubject] = useState('');
  const [contactCopied, setContactCopied] = useState(false);
  const [radarNotice, setRadarNotice] = useState('');
  const prevPolRef = useRef(null);
  const prevControlModeRef = useRef(null);
  const focusedImoRef = useRef(null);

  const generateContactTemplate = useCallback((vessel, pol, templateLang = 'en') => {
    if (!vessel) return { subject: '', body: '', whatsapp: '' };
    const polName = pol?.name || 'POL';
    const imoStr = vessel.imo_number ? ` (IMO ${vessel.imo_number})` : (vessel.mmsi ? ` (MMSI ${vessel.mmsi})` : '');
    const ownerName = vessel.owner_company_name || vessel.owner_name || vessel.owner_manager || '';
    const dist = vessel.distance_nm ?? 'N/A';
    const days = vessel.ballast_days ?? 'N/A';
    const speed = vessel.speed_knots || 11.5;

    if (templateLang === 'en') {
      const subject = `[SeaCharter] Availability Inquiry - M/V ${vessel.vessel_name}${imoStr} - ${polName}`;
      const body = `Dear Chartering Desk (${ownerName || 'Owners'}),\n\nWe have identified M/V ${vessel.vessel_name} via SeaCharter AIS Radar positioned approximately ${dist} NM off ${polName} (~${days} days ballast steaming at ${speed} knots).\n\nCould you please advise her prompt open position, earliest laycan, and freight ideas for loading at ${polName}?\n\nLooking forward to your reply.\n\nBest regards,\nChartering & Operations Desk`;
      const whatsapp = `Hello, contacting from SeaCharter regarding availability of M/V ${vessel.vessel_name}${imoStr} currently ~${dist} NM from ${polName}. Could you please advise her prompt open status?`;
      return { subject, body, whatsapp };
    } else {
      const subject = `[SeaCharter] Consulta Disponibilidad M/V ${vessel.vessel_name}${imoStr} - Puerto ${polName}`;
      const body = `Estimados señores de ${ownerName || 'Armadores'},\n\nHemos detectado a través del Radar AIS de SeaCharter a su buque ${vessel.vessel_name} navegando a aproximadamente ${dist} NM del puerto de ${polName} (~${days} días de navegación estimada a ${speed} nudos).\n\nLes escribimos para consultar disponibilidad para embarque de carga en ${polName} en las próximas fechas.\n\nQuedamos a la espera de su confirmación o cotización de flete.\n\nAtentamente,\nEquipo de Operaciones & Fletamentos SeaCharter`;
      const whatsapp = `Hola, nos ponemos en contacto de SeaCharter para consultar disponibilidad de su buque ${vessel.vessel_name}${imoStr} a ${dist} NM de ${polName}.`;
      return { subject, body, whatsapp };
    }
  }, []);

  const handleOpenContactModal = useCallback((vessel) => {
    setActiveContactVessel(vessel);
    setContactTemplateLang('en');
    setContactCopied(false);
    const tmpl = generateContactTemplate(vessel, selectedPol, 'en');
    setContactSubject(tmpl.subject);
    setContactMessageBody(tmpl.body);
  }, [generateContactTemplate, selectedPol]);

  const handleTemplateLangChange = useCallback((newLang) => {
    setContactTemplateLang(newLang);
    const tmpl = generateContactTemplate(activeContactVessel, selectedPol, newLang);
    setContactSubject(tmpl.subject);
    setContactMessageBody(tmpl.body);
  }, [activeContactVessel, selectedPol, generateContactTemplate]);

  const handleOpenDataBridgeForVessel = useCallback((v, e) => {
    e?.stopPropagation?.();
    if (!isInternalAdmin) return;
    if (!v?.imo_number) return;
    const cleanImo = String(v.imo_number).replace(/\D/g, '');
    if (!cleanImo) return;

    // Guarda window.__pendingDataBridgeImo antes de abrir DataBridge para evitar carreras si el panel aún no está montado
    if (typeof window !== 'undefined') {
      window.__pendingDataBridgeImo = cleanImo;
    }

    // Copiado al portapapeles como respaldo silencioso (navigator.clipboard + fallback)
    try {
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(cleanImo).catch(() => {});
      } else if (typeof document !== 'undefined') {
        const textarea = document.createElement('textarea');
        textarea.value = cleanImo;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        try {
          document.execCommand('copy');
        } catch (_) {}
        document.body.removeChild(textarea);
      }
    } catch (_) {}

    // Aviso en pantalla actualizado
    setRadarNotice(`Abriendo ficha del IMO ${cleanImo} en DataBridge...`);
    setTimeout(() => {
      setRadarNotice('');
    }, 4500);

    if (typeof window === 'undefined') return;

    // Caso B: Si abre un componente/panel interno en este mismo repo
    try {
      window.dispatchEvent(new CustomEvent('databridge:search-imo', { detail: { imo: cleanImo } }));
    } catch (_) {}

    const sidebarBtn = typeof document !== 'undefined' ? document.getElementById('btn-toggle-databridge') : null;
    const iframe = typeof document !== 'undefined'
      ? (document.getElementById('web-databridge-iframe') || document.querySelector('iframe[src*="databridge"]'))
      : null;
    const modal = typeof document !== 'undefined' ? document.getElementById('web-databridge-modal') : null;

    // Caso A — Si #btn-toggle-databridge abre un <iframe>:
    const opensIframe = Boolean(
      (sidebarBtn && (sidebarBtn.dataset?.opens === 'iframe' || sidebarBtn.getAttribute('data-target') === 'iframe')) ||
      (iframe && modal && sidebarBtn?.tagName === 'BUTTON')
    );

    if (opensIframe && iframe) {
      // Abre el panel si está cerrado (sin cerrarlo si ya estaba visible)
      if (modal) {
        modal.classList.remove('opacity-0', 'pointer-events-none');
        const container = document.getElementById('web-databridge-container');
        if (container) {
          container.classList.remove('scale-95');
          container.classList.add('scale-100');
        }
      }
      if (typeof window.openWebDataBridge === 'function' && modal?.classList.contains('pointer-events-none')) {
        window.openWebDataBridge();
      }

      const currentSrc = iframe.getAttribute('src') || '';
      const iframeOrigin = (() => {
        try {
          return new URL(currentSrc, window.location.href).origin;
        } catch (_) {
          return '*';
        }
      })();

      const sendPostMessage = () => {
        try {
          iframe.contentWindow?.postMessage(
            { type: 'DATABRIDGE_SEARCH_IMO', imo: cleanImo },
            iframeOrigin === 'null' ? '*' : iframeOrigin
          );
        } catch (_) {}
      };

      if (!currentSrc || currentSrc === 'about:blank' || !currentSrc.includes('imo=')) {
        let baseIframeUrl = currentSrc || './public/databridge.html';
        try {
          const u = new URL(baseIframeUrl, window.location.href);
          u.searchParams.set('imo', cleanImo);
          u.searchParams.set('autoSearch', '1');
          iframe.setAttribute('src', u.toString());
        } catch (_) {
          const sep = baseIframeUrl.includes('?') ? '&' : '?';
          iframe.setAttribute('src', `${baseIframeUrl}${sep}imo=${encodeURIComponent(cleanImo)}&autoSearch=1`);
        }
        iframe.addEventListener('load', sendPostMessage, { once: true });
      } else {
        sendPostMessage();
        iframe.addEventListener('load', sendPostMessage, { once: true });
      }
      return;
    }

    // Caso C — Si abre pestaña nueva (window.open):
    // #btn-toggle-databridge en el repositorio es un <a target="_blank" href="https://calm-shortbread-55bcfc.netlify.app/">
    const baseHref = sidebarBtn?.getAttribute('href') || 'https://calm-shortbread-55bcfc.netlify.app/';
    let targetUrl;
    try {
      const urlObj = new URL(baseHref, window.location.origin);
      urlObj.searchParams.set('imo', cleanImo);
      urlObj.searchParams.set('autoSearch', '1');
      targetUrl = urlObj.toString();
    } catch (_) {
      const sep = baseHref.includes('?') ? '&' : '?';
      targetUrl = `${baseHref}${sep}imo=${encodeURIComponent(cleanImo)}&autoSearch=1`;
    }

    if (sidebarBtn) {
      try {
        sidebarBtn.setAttribute('href', targetUrl);
      } catch (_) {}
    }

    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  }, [isInternalAdmin]);

  // Blocked shippers management (persisted in localStorage under seacharter_owner_blocked_shippers)
  const BLOCKED_SHIPPERS_STORAGE_KEY = 'seacharter_owner_blocked_shippers';
  const [blockedShippers, setBlockedShippers] = useState(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = localStorage.getItem('seacharter_owner_blocked_shippers');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  const isChartererBlocked = useCallback((inq) => {
    if (!inq) return false;
    const currentOwnerOrg = session?.organizationId || inq.ownerOrgId || 'DEFAULT';
    const cId = inq.chartererOrgId;
    const cName = inq.chartererName;
    return blockedShippers.some((b) => {
      if (typeof b === 'string') {
        return b === cId || b === cName || b === `${currentOwnerOrg}:${cId}` || b === `${currentOwnerOrg}:${cName}`;
      }
      if (b && typeof b === 'object') {
        return (b.chartererOrgId === cId || b.chartererName === cName) && (!b.ownerOrgId || b.ownerOrgId === currentOwnerOrg);
      }
      return false;
    });
  }, [blockedShippers, session?.organizationId]);

  // Unread Alerts, Bell Dropdown & Realtime Toast State
  const [ownerSeenMap, setOwnerSeenMap] = useState(() => (typeof window !== 'undefined' ? getOwnerSeenMap() : null));
  const [isBellOpen, setIsBellOpen] = useState(false);
  const [toastNotification, setToastNotification] = useState(null);
  const prevUnreadIdsRef = useRef(null);

  const markInquirySeenHandler = useCallback((inquiryId, inqOverride = null) => {
    if (!inquiryId) return;
    const inq = inqOverride || inquiries.find((i) => i.id === inquiryId);
    const updated = markOwnerInquirySeen(inquiryId, inq);
    setOwnerSeenMap({ ...(updated || {}) });
  }, [inquiries]);

  const markAllSeenHandler = useCallback(() => {
    const unblocked = inquiries.filter((i) => !isChartererBlocked(i));
    const updated = markAllOwnerInquiriesSeen(unblocked);
    setOwnerSeenMap({ ...(updated || {}) });
  }, [inquiries, isChartererBlocked]);

  const alertsData = useMemo(() => {
    const unblocked = inquiries.filter((i) => !isChartererBlocked(i));
    return getOwnerInquiryAlerts(unblocked, ownerSeenMap);
  }, [inquiries, ownerSeenMap, isChartererBlocked]);
  const { alerts, unreadCount, unreadIds, filterUnreadCounts } = alertsData;

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('seacharter:owner-unread-count', {
        detail: { count: unreadCount }
      }));
    }
  }, [unreadCount]);

  const handleAlertClick = (al) => {
    setActiveTab('vetting');
    if (al.filterId) {
      setInquiryFilter(al.filterId);
    }
    if (al.inquiryId) {
      setSelectedInquiryId(al.inquiryId);
    }
    if (al.type === 'PDA_RECEIVED') {
      setIsPortAgentsModalOpen(true);
    }
    markInquirySeenHandler(al.inquiryId);
    setIsBellOpen(false);
    setTimeout(() => {
      const el = document.getElementById(`owner-inquiry-card-${al.inquiryId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 150);
  };

  const handleToastClick = () => {
    if (toastNotification?.latest) {
      handleAlertClick(toastNotification.latest);
    } else {
      setActiveTab('vetting');
      setIsBellOpen(true);
    }
    setToastNotification(null);
  };

  // Protected Mandate Viewer State
  const [activeMandateInquiry, setActiveMandateInquiry] = useState(null);
  const [mandateViewerLoading, setMandateViewerLoading] = useState(false);
  const [mandateViewerError, setMandateViewerError] = useState('');
  const [mandateDocData, setMandateDocData] = useState(null);
  const [mandateBlobUrl, setMandateBlobUrl] = useState(null);

  const handleOpenMandateViewer = async (inq) => {
    if (inq?.id) {
      markInquirySeenHandler(inq.id);
    }
    setActiveMandateInquiry(inq);
    setMandateViewerLoading(true);
    setMandateViewerError('');
    setMandateDocData(null);
    if (mandateBlobUrl) {
      URL.revokeObjectURL(mandateBlobUrl);
      setMandateBlobUrl(null);
    }

    try {
      const apiHeaders = typeof getMaritimeApiHeaders === 'function' ? getMaritimeApiHeaders() : {};
      const res = await fetch(`/api/v1/owner/inquiries/${inq.id}/proof?_ts=${Date.now()}`, {
        credentials: 'include',
        cache: 'no-store',
        headers: {
          ...apiHeaders,
          ...(session?.userId || session?.user?.id ? { 'x-user-id': session?.userId || session?.user?.id } : {}),
          ...(session?.organizationId || session?.organization?.id ? { 'x-organization-id': session?.organizationId || session?.organization?.id } : {}),
          ...(session?.user?.role || session?.role ? { 'x-role': session?.user?.role || session?.role } : { 'x-role': 'OWNER' }),
        },
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || (lang === 'en' ? 'Could not load mandate proof.' : 'No se pudo cargar la prueba de mandato.'));
      }

      setMandateDocData(data);

      if (data.mimeType === 'application/pdf' && data.dataUrl) {
        try {
          const parts = data.dataUrl.split(',');
          const base64Str = parts[1] || '';
          const binaryStr = atob(base64Str);
          const bytes = new Uint8Array(binaryStr.length);
          for (let i = 0; i < binaryStr.length; i++) {
            bytes[i] = binaryStr.charCodeAt(i);
          }
          const blob = new Blob([bytes], { type: 'application/pdf' });
          const blobUrl = URL.createObjectURL(blob);
          setMandateBlobUrl(blobUrl);
        } catch (pdfErr) {
          console.warn('[OwnerPortalWorkspace] Error creating PDF ObjectURL:', pdfErr);
        }
      }
    } catch (err) {
      console.error('[OwnerPortalWorkspace] Error fetching mandate proof:', err);
      setMandateViewerError(err.message || (lang === 'en' ? 'Error loading protected document' : 'Error al cargar el documento protegido'));
    } finally {
      setMandateViewerLoading(false);
    }
  };

  const handleCloseMandateViewer = () => {
    if (mandateBlobUrl) {
      URL.revokeObjectURL(mandateBlobUrl);
      setMandateBlobUrl(null);
    }
    setActiveMandateInquiry(null);
    setMandateViewerLoading(false);
    setMandateViewerError('');
    setMandateDocData(null);
  };

  useEffect(() => {
    return () => {
      if (mandateBlobUrl) {
        URL.revokeObjectURL(mandateBlobUrl);
      }
    };
  }, [mandateBlobUrl]);

  const handleBlockShipper = async (inq) => {
    const name = inq.chartererName || 'este cargador';
    const confirmed = await maritimeConfirm(`¿Bloquear permanentemente a ${name}? Dejarás de ver sus solicitudes actuales y futuras, y este cargador no volverá a recibir cotizaciones tuyas.`);
    if (!confirmed) return;

    const currentOwnerOrg = session?.organizationId || inq.ownerOrgId || 'DEFAULT';
    const newEntry = {
      ownerOrgId: currentOwnerOrg,
      chartererOrgId: inq.chartererOrgId,
      chartererName: inq.chartererName,
      blockedAt: new Date().toISOString(),
    };

    const updated = [
      ...blockedShippers.filter((b) => {
        if (typeof b === 'string') return b !== inq.chartererOrgId && b !== inq.chartererName && b !== `${currentOwnerOrg}:${inq.chartererOrgId}`;
        return (b.chartererOrgId !== inq.chartererOrgId && b.chartererName !== inq.chartererName) || (b.ownerOrgId && b.ownerOrgId !== currentOwnerOrg);
      }),
      newEntry
    ];

    setBlockedShippers(updated);
    try {
      localStorage.setItem('seacharter_owner_blocked_shippers', JSON.stringify(updated));
    } catch (err) {
      console.error('Error guardando bloqueo:', err);
    }
  };

  const handleUnblockShipper = (inq) => {
    const currentOwnerOrg = session?.organizationId || inq.ownerOrgId || 'DEFAULT';
    const updated = blockedShippers.filter((b) => {
      if (typeof b === 'string') return b !== inq.chartererOrgId && b !== inq.chartererName && b !== `${currentOwnerOrg}:${inq.chartererOrgId}`;
      if (b && typeof b === 'object') {
        if (b.ownerOrgId && b.ownerOrgId !== currentOwnerOrg) return true;
        return b.chartererOrgId !== inq.chartererOrgId && b.chartererName !== inq.chartererName;
      }
      return true;
    });

    setBlockedShippers(updated);
    try {
      localStorage.setItem('seacharter_owner_blocked_shippers', JSON.stringify(updated));
    } catch (err) {
      console.error('Error actualizando bloqueo:', err);
    }
  };

  // Modals & form state
  const [showAddVesselModal, setShowAddVesselModal] = useState(false);
  const [newVesselImo, setNewVesselImo] = useState('');
  const [newVesselPort, setNewVesselPort] = useState('');
  const [newVesselDate, setNewVesselDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newVesselStatus, setNewVesselStatus] = useState('OPEN');
  const [newVesselNotes, setNewVesselNotes] = useState('');
  const [isSubmittingVessel, setIsSubmittingVessel] = useState(false);

  // Selected vetting modal
  const [selectedVettingInquiry, setSelectedVettingInquiry] = useState(null);
  const vettingModalRef = useRef(null);

  useEffect(() => {
    if (selectedVettingInquiry && (lang === 'fr' || lang === 'en')) {
      const frameId = window.requestAnimationFrame(() => {
        if (vettingModalRef.current && typeof applyStaticEnglishToDom === 'function') {
          applyStaticEnglishToDom(vettingModalRef.current);
        }
      });
      return () => window.cancelAnimationFrame(frameId);
    }
  }, [selectedVettingInquiry, lang]);
  const [showKycOnboardingModal, setShowKycOnboardingModal] = useState(false);
  const [isSyncingLiveTrust, setIsSyncingLiveTrust] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');

  // Cerebro.ia DataBridge estimation state for cargo inquiries
  const [calculatingInquiryId, setCalculatingInquiryId] = useState(null);
  const [inquiryEstimations, setInquiryEstimations] = useState({});
  const [activeEstimationModal, setActiveEstimationModal] = useState(null);
  const [calculationError, setCalculationError] = useState('');

  // Selected quick edit position
  const [editingPosId, setEditingPosId] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Selected focused vessel IMO on globe
  const [focusedImo, setFocusedImo] = useState(null);

  // =========================================================================
  // State & Effects: Panel Checklist & Decisión del Armador
  // =========================================================================
  const [isChecklistDecisionOpen, setIsChecklistDecisionOpen] = useState(false);
  const [isInfoCollapsed, setIsInfoCollapsed] = useState(true);
  const handleToggleInfoCollapsed = useCallback(() => {
    setIsInfoCollapsed((prev) => !prev);
  }, []);
  const [copySuccess, setCopySuccess] = useState(false);
  const [estimationSnapshot, setEstimationSnapshot] = useState(() => readLiveEstimationStateOwner(fleet));

  const refreshEstimationSnapshot = useCallback(() => {
    setEstimationSnapshot(readLiveEstimationStateOwner(fleet));
  }, [fleet]);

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
      if (!authBlockedRef.current && !authRequired) {
        refreshEstimationSnapshot();
      }
    }, 1500);

    return () => {
      if (unsubscribeStore) unsubscribeStore();
      window.removeEventListener('storage', handleStateChange);
      window.removeEventListener('calculator:state-updated', handleStateChange);
      window.removeEventListener('voyage-params:updated', handleStateChange);
      clearInterval(interval);
    };
  }, [refreshEstimationSnapshot, authRequired]);

  const activeVesselDisplay = useMemo(() => {
    const s = estimationSnapshot;
    const name = s.vesselName?.trim();
    if (!name) return tPortal('Buque sin asignar', lang);

    const parts = [`🚢 ${name.toUpperCase()}`];
    if (s.dwt > 0) {
      parts.push(`${s.dwt.toLocaleString()} DWT`);
    }
    if (s.imo) {
      parts.push(`IMO ${s.imo}`);
    }
    return parts.join(' · ');
  }, [estimationSnapshot, lang, tPortal]);

  const checklistItems = useMemo(() => {
    const s = estimationSnapshot;
    return [
      // 1. Buque & DWT
      {
        id: 'vessel_dwt',
        title: tPortal('Buque & DWT', lang),
        icon: 'fa-ship',
        isOk: Boolean(s.vesselName && s.dwt > 0),
        detail: s.vesselName
          ? `${s.vesselName} (${s.dwt > 0 ? `${s.dwt.toLocaleString()} DWT` : tPortal('DWT pendiente', lang)}${s.imo ? ` · IMO ${s.imo}` : ''})`
          : (s.dwt > 0 ? `${tPortal('Buque sin asignar', lang)} (${s.dwt.toLocaleString()} DWT)` : tPortal('Buque y DWT pendientes de asignar', lang)),
        jumpId: 'nombre-buque-calculadora'
      },
      // 2. Viabilidad Física (Calado POL/POD & Carga)
      {
        id: 'physical_draft_cargo',
        title: tPortal('Viabilidad Física (Calado & Carga)', lang),
        icon: 'fa-ruler-combined',
        isOk: Boolean(!s.hasDraftRisk && !s.cargoExceedsDwt && s.dwt > 0 && s.cargoQty > 0),
        detail: (() => {
          if (s.isDraftOversized) {
            return `OVERSIZED: ${s.draftRiskMessage || tPortal('Calado superior a cota portuaria', lang)}`;
          }
          if (s.hasDraftRisk) {
            return s.draftRiskMessage || tPortal('Alerta de calado en terminal portuaria', lang);
          }
          if (s.cargoExceedsDwt) {
            return `${tPortal('Carga', lang)} (${s.cargoQty.toLocaleString()} MT) > DWT (${s.dwt.toLocaleString()} DWT)`;
          }
          if (s.cargoQty > 0 && s.dwt > 0) {
            return `${s.cargoQty.toLocaleString()} MT ≤ ${s.dwt.toLocaleString()} DWT · ${tPortal('Calado seguro', lang)}${s.vesselDraft > 0 ? ` (${s.vesselDraft.toFixed(2)}m)` : ''}`;
          }
          return tPortal('Pendiente de definir volumen de carga o calado de puertos', lang);
        })(),
        jumpId: (() => {
          if (s.cargoExceedsDwt) return 'cargo-qty';
          if (s.hasDraftRisk) {
            const isPodOversized = String(s.draftRiskMessage || '').toUpperCase().includes('POD') ||
              (typeof window !== 'undefined' && String(window.__lastDraftValidation?.port || window.__lastDraftValidation?.terminal || window.__lastDraftValidation?.message || '').toUpperCase().includes('POD'));
            return isPodOversized ? 'port-pod' : 'vessel-draft';
          }
          return 'cargo-qty';
        })()
      },
      // 3. Ruta & Tramo de Lastre
      {
        id: 'route_ballast',
        title: tPortal('Ruta & Tramo de Lastre', lang),
        icon: 'fa-route',
        isOk: Boolean(s.pol && s.pod && s.distLaden > 0),
        detail: (() => {
          if (!s.pol || !s.pod) {
            return tPortal('POL / POD no seleccionados o distancia 0 NM', lang);
          }
          if (s.distLaden > 0) {
            const ballastPct = Math.round((s.distBallast / s.distLaden) * 100);
            const ballastTxt = s.distBallast > 0
              ? ` · ${tPortal('Lastre', lang)}: ${Math.round(s.distBallast).toLocaleString()} NM (${ballastPct}%)`
              : ` · ${tPortal('Sin lastre', lang)}`;
            const riskTxt = s.hasBallastRisk ? ` ⚠️ ${tPortal('(Lastre >40%)', lang)}` : '';
            return `${Math.round(s.distLaden).toLocaleString()} NM ${tPortal('carga', lang)}${ballastTxt}${riskTxt}`;
          }
          if (s.distBallast > 0) {
            return `Distancia en carga pendiente (0 NM) · ${tPortal('Lastre', lang)}: ${Math.round(s.distBallast).toLocaleString()} NM`;
          }
          return tPortal('Distancia en carga pendiente (0 NM)', lang);
        })(),
        jumpId: s.pol ? (s.distLaden > 0 ? 'dist-ballast' : 'dist-laden') : 'port-pol'
      },
      // 4. Velocidades & Consumos
      {
        id: 'speed_cons',
        title: tPortal('Velocidades & Consumos', lang),
        icon: 'fa-gauge-high',
        isOk: Boolean((s.spdLaden > 0 || s.spdBallast > 0) && s.consSea > 0),
        detail: ((s.spdLaden > 0 || s.spdBallast > 0) && s.consSea > 0)
          ? `${s.spdLaden || s.spdBallast} kn · ${s.consSea} MT/d ${tPortal('mar', lang)} (${s.isDataBridge ? 'DataBridge Live' : tPortal('Estimación estándar', lang)})`
          : tPortal('Velocidad o consumo en mar no definidos (0 kn / 0 MT)', lang),
        jumpId: s.spdLaden <= 0 ? 'spd-laden' : 'cons-sea'
      },
      // 5. Búnkeres & Costes Portuarios (PDAs)
      {
        id: 'bunkers_pdas',
        title: tPortal('Búnkeres & Costes Portuarios (PDAs)', lang),
        icon: 'fa-gas-pump',
        isOk: Boolean((s.priceSea > 0 || s.pricePort > 0) && s.pdaPol > 0 && s.pdaPod > 0),
        detail: ((s.priceSea > 0 || s.pricePort > 0) && s.pdaPol > 0 && s.pdaPod > 0)
          ? `IFO/VLSFO: $${Math.round(s.priceSea)}/MT · PDAs: $${Math.round(s.pdaPol).toLocaleString()} + $${Math.round(s.pdaPod).toLocaleString()} ($${Math.round(s.totalPortExpenses).toLocaleString()})`
          : ((s.priceSea <= 0 && s.pricePort <= 0)
            ? tPortal('Precios de combustible sin cotizar ($0)', lang)
            : `PDAs pendientes (POL: $${Math.round(s.pdaPol).toLocaleString()} · POD: $${Math.round(s.pdaPod).toLocaleString()})`),
        jumpId: (s.priceSea <= 0 && s.pricePort <= 0) ? 'price-sea' : (s.pdaPol <= 0 ? 'pda-pol' : 'pda-pod')
      },
      // 6. Laytime & Condiciones de Estiba / Demurrage
      {
        id: 'laytime_demurrage',
        title: tPortal('Laytime & Condiciones de Estiba', lang),
        icon: 'fa-calendar-check',
        isOk: Boolean(
          (s.loadRate > 0 || s.dischRate > 0) &&
          (s.demurrageRate > 0 || s.laydaysFree > 0 || s.laydays) &&
          !(s.demurrageRate > 0 && s.dailyOpex > 0 && s.demurrageRate < s.dailyOpex)
        ),
        detail: (() => {
          const hasRates = s.loadRate > 0 || s.dischRate > 0;
          const hasTerms = Boolean(s.demurrageRate > 0 || s.laydaysFree > 0 || s.laydays);
          const isDemBelowOpex = s.demurrageRate > 0 && s.dailyOpex > 0 && s.demurrageRate < s.dailyOpex;

          if (hasRates && hasTerms) {
            const baseTxt = `Carga: ${s.loadRate.toLocaleString()} MT/d · Desc: ${s.dischRate.toLocaleString()} MT/d${s.demurrageRate > 0 ? ` · Demurrage: $${Math.round(s.demurrageRate).toLocaleString()}/d` : ''}${s.laydays ? ` · Laycan: ${s.laydays}` : ''}`;
            if (isDemBelowOpex) {
              return `${baseTxt} ⚠️ Demurrage ($${Math.round(s.demurrageRate).toLocaleString()}/d) < OPEX ($${Math.round(s.dailyOpex).toLocaleString()}/d)`;
            }
            return baseTxt;
          }
          return tPortal('Ritmos de carga/descarga o demurrage pendientes de informar', lang);
        })(),
        jumpId: (s.loadRate <= 0 && s.dischRate <= 0) ? 'rate-load' : 'demurrage-rate'
      },
      // 7. Flete Mínimo / Break-Even & Rentabilidad Armador
      {
        id: 'breakeven_tce',
        title: tPortal('Flete Mínimo / Break-Even & TCE', lang),
        icon: 'fa-coins',
        isOk: Boolean(s.breakEven > 0 && (s.effectiveBuyRate > 0 || s.tceDaily > 0)),
        detail: (s.breakEven > 0 && (s.effectiveBuyRate > 0 || s.tceDaily > 0))
          ? `Break-even: $${s.breakEven.toFixed(2)}/MT · TCE: $${Math.round(s.tceDaily).toLocaleString()} USD/d${s.effectiveBuyRate > s.breakEven ? ` (+$${(s.effectiveBuyRate - s.breakEven).toFixed(2)}/MT)` : ''}`
          : tPortal('Break-even o rendimiento TCE pendiente de cálculo por motor', lang),
        jumpId: s.breakEven <= 0 ? 'res-breakeven' : 'freight-rate'
      }
    ];
  }, [estimationSnapshot, lang, tPortal]);

  const checklistPassedCount = useMemo(() => checklistItems.filter((i) => i.isOk).length, [checklistItems]);
  const checklistTotalCount = checklistItems.length;

  const executiveVerdict = useMemo(() => {
    const s = estimationSnapshot;
    const freight = s.effectiveBuyRate || s.freightRate || 0;
    const be = s.breakEven || 0;
    const tce = s.tceDaily || 0;
    const opex = s.dailyOpex || 0;

    if (be <= 0 || freight <= 0) {
      return {
        status: 'PENDING',
        label: lang === 'en' ? 'PENDING EVALUATION' : (lang === 'fr' ? "EN ATTENTE D'ÉVALUATION" : 'PENDIENTE EVALUACIÓN'),
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
        dotClass: 'bg-slate-400'
      };
    }

    // Rojo: flete <= break-even o (si hay OPEX > 0 y TCE > 0) TCE diario <= OPEX diario
    if (freight <= be || (opex > 0 && tce > 0 && tce <= opex)) {
      return {
        status: 'RED',
        label: lang === 'en' ? 'NO VIABLE / BELOW COST' : (lang === 'fr' ? 'NON VIABLE / SOUS LE COÛT' : 'NO VIABLE / BAJO COSTE'),
        badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
        dotClass: 'bg-rose-600'
      };
    }

    // Margen % sobre break-even: (freight - be) / be
    const marginPct = be > 0 ? ((freight - be) / be) * 100 : 0;
    const hasAnyRisk = Boolean(s.hasBallastRisk || s.hasDemurrageRisk || s.hasDraftRisk || s.cargoExceedsDwt);

    // Ámbar: flete > break-even con margen < 5% o alertas activas de lastre/demora/calado
    if (marginPct < 5 || hasAnyRisk) {
      return {
        status: 'AMBER',
        label: lang === 'en' ? 'TIGHT / NEGOTIATE' : (lang === 'fr' ? 'SERRÉ / NÉGOCIER' : 'AJUSTADO / NEGOCIAR'),
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-300',
        dotClass: 'bg-amber-500'
      };
    }

    // Verde: flete > break-even y (si hay OPEX > 0) TCE diario > OPEX diario
    return {
      status: 'GREEN',
      label: lang === 'en' ? 'VIABLE / PROFITABLE' : (lang === 'fr' ? 'VIABLE / RENTABLE' : 'VIABLE / RENTABLE'),
      badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
      dotClass: 'bg-emerald-500'
    };
  }, [estimationSnapshot, lang]);

  const handleCopySummary = useCallback(async () => {
    const lines = [];
    const dateStr = new Date().toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const refStr = estimationSnapshot.activeReference || 'VY-SPOT';

    lines.push(`========================================================`);
    lines.push(`RESUMEN EJECUTIVO DE ESTIMACIÓN — VISTA ARMADOR`);
    lines.push(`Referencia: ${refStr} · Fecha: ${dateStr}`);
    lines.push(`Veredicto:  ${executiveVerdict.label}`);
    lines.push(`========================================================`);
    lines.push(`BUQUE: ${activeVesselDisplay}`);
    lines.push(`RUTA: ${estimationSnapshot.pol || 'POL'} ➔ ${estimationSnapshot.pod || 'POD'}`);
    lines.push(`DISTANCIA: ${Math.round(estimationSnapshot.distLaden || estimationSnapshot.distTotal).toLocaleString()} NM carga${estimationSnapshot.distBallast > 0 ? ` + ${Math.round(estimationSnapshot.distBallast).toLocaleString()} NM lastre` : ''}`);
    lines.push(`DÍAS VIAJE: ${estimationSnapshot.totalDays.toFixed(1)} días (Mar: ${estimationSnapshot.daysLaden.toFixed(1)}d | Puerto: ${estimationSnapshot.daysPort.toFixed(1)}d | Lastre: ${estimationSnapshot.daysBallast.toFixed(1)}d)`);
    lines.push(``);
    lines.push(`--- VIABILIDAD FÍSICA & CARGA ---`);
    lines.push(`Carga a transportar: ${estimationSnapshot.cargoQty > 0 ? `${estimationSnapshot.cargoQty.toLocaleString()} MT` : 'No definida'}`);
    lines.push(`Compatibilidad DWT:   ${estimationSnapshot.dwt > 0 && estimationSnapshot.cargoQty > 0 ? (estimationSnapshot.cargoQty <= estimationSnapshot.dwt ? 'OK (Dentro de capacidad)' : 'EXCEDIDO') : 'Pendiente'}`);
    lines.push(`Calado Operativo:    ${estimationSnapshot.isDraftOversized ? 'ALERTA OVERSIZED' : (estimationSnapshot.hasDraftRisk ? 'Riesgo cota puerto' : 'Compatible')}`);
    lines.push(``);
    lines.push(`--- RESULTADOS ECONÓMICOS DEL ARMADOR ---`);
    lines.push(`Break-Even Armador:   $${estimationSnapshot.breakEven.toFixed(2)}/MT`);
    lines.push(`Flete Propuesto:      $${estimationSnapshot.effectiveBuyRate.toFixed(2)}/MT (Margen: $${(estimationSnapshot.effectiveBuyRate - estimationSnapshot.breakEven).toFixed(2)}/MT)`);
    lines.push(`TCE Diario Estimado:  $${Math.round(estimationSnapshot.tceDaily).toLocaleString()} USD/d${estimationSnapshot.dwt > 0 && estimationSnapshot.dwt < 15000 ? ` (vs OPEX: $${Math.round(estimationSnapshot.dailyOpex).toLocaleString()}/d)` : ` (Objetivo: $${Math.round(estimationSnapshot.tceTarget).toLocaleString()} USD/d)`}`);
    if (estimationSnapshot.dailyOpex > 0) {
      lines.push(`OPEX Diario:          $${Math.round(estimationSnapshot.dailyOpex).toLocaleString()} USD/d`);
      lines.push(`Caja Neta Diaria:     $${Math.round((estimationSnapshot.tceDaily || 0) - estimationSnapshot.dailyOpex).toLocaleString()} USD/d (TCE - OPEX)`);
    }
    if (estimationSnapshot.demurrageRate > 0) {
      lines.push(`Demurrage acordado:   $${Math.round(estimationSnapshot.demurrageRate).toLocaleString()}/día${estimationSnapshot.dailyOpex > 0 && estimationSnapshot.demurrageRate < estimationSnapshot.dailyOpex ? ' [ALERTA: Demurrage < OPEX]' : ''}`);
    }
    lines.push(``);
    lines.push(`--- RIESGOS OPERACIONALES ---`);
    lines.push(`Clima:   ${estimationSnapshot.hasWeatherRisk ? `Alerta climática (+${estimationSnapshot.marginDays.toFixed(1)} días de margen)` : 'Ruta meteorológicamente favorable'}`);
    lines.push(`Demoras: ${estimationSnapshot.hasDemurrageRisk ? 'Exposición a demoras en puerto' : 'Tiempos portuarios dentro del rango seguro'}`);
    lines.push(`Lastre:  ${estimationSnapshot.hasBallastRisk ? 'Alerta: Tramo de lastre superior al 40% de carga' : (estimationSnapshot.distBallast > 0 ? 'Lastre dentro de parámetros tolerables' : 'Sin navegación en lastre')}`);
    lines.push(`========================================================`);
    lines.push(`SeaCharter CorePro · Torre de Control del Armador`);

    const textToCopy = lines.join('\n');
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = textToCopy;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2500);
    } catch (err) {
      console.warn('Error al copiar al portapapeles:', err);
    }
  }, [estimationSnapshot, activeVesselDisplay, executiveVerdict]);

  // Safe fetch helper verifying content-type and res.ok before parsing JSON
  const fetchJsonSafe = async (url, options = {}) => {
    // Circuit breaker: si la sesión está bloqueada por 401 previo, no emitir peticiones a owner API
    if (authBlockedRef.current && typeof url === 'string' && url.includes('/api/v1/owner/')) {
      const err = new Error('HTTP 401: Sesión no verificada. Autenticación requerida.');
      err.status = 401;
      err.isAuthBlocked = true;
      throw err;
    }

    const isCrossOrigin = typeof url === 'string' && /^https?:\/\//i.test(url) && (typeof window !== 'undefined' ? !url.startsWith(window.location.origin) : true);
    const apiHeaders = (!isCrossOrigin && typeof getMaritimeApiHeaders === 'function') ? getMaritimeApiHeaders() : {};
    let storedUserId = '';
    let storedUserRole = '';
    if (typeof window !== 'undefined') {
      storedUserId = window.currentUser?.id || window.currentUser?.userId || '';
      storedUserRole = String(window.currentUser?.role || '').toUpperCase();
      if (!storedUserId) {
        try {
          storedUserId = sessionStorage?.getItem('seacharter_user_id') || localStorage?.getItem('seacharter_user_id') || sessionStorage?.getItem('userId') || localStorage?.getItem('userId') || '';
        } catch (_) {}
      }
      if (!storedUserRole) {
        try {
          storedUserRole = String(
            sessionStorage?.getItem('seacharter_user_role') ||
            localStorage?.getItem('seacharter_user_role') ||
            sessionStorage?.getItem('role') ||
            localStorage?.getItem('role') ||
            ''
          ).toUpperCase();
        } catch (_) {}
      }
    }

    const accountRole = String(
      (typeof window !== 'undefined' ? (sessionStorage?.getItem('seacharter_account_role') || localStorage?.getItem('seacharter_account_role')) : '') || ''
    ).toLowerCase();

    let isSuperAdmin = Boolean(
      (typeof window !== 'undefined' && (
        window.currentUser?.role === 'SUPER_ADMIN' ||
        window.currentUser?.role === 'ADMIN' ||
        window.currentUser?.isSuperAdmin ||
        sessionStorage?.getItem('seacharter_is_superadmin') === 'true' ||
        localStorage?.getItem('seacharter_is_superadmin') === 'true' ||
        sessionStorage?.getItem('seacharter_account_role') === 'super_admin' ||
        localStorage?.getItem('seacharter_account_role') === 'super_admin' ||
        (typeof window.getAccountRoleLock === 'function' && window.getAccountRoleLock() === 'super_admin') ||
        ['SUPER_ADMIN', 'ADMIN'].includes(String(sessionStorage?.getItem('seacharter_user_role') || localStorage?.getItem('seacharter_user_role') || '').toUpperCase())
      ))
    );

    if (accountRole === 'owner') {
      isSuperAdmin = false;
    }

    const hasRealOwnerOrAdminSession = isSuperAdmin || (storedUserRole === 'OWNER' && storedUserId && storedUserId !== '11111111-1111-1111-1111-111111111111');

    const activeSession = sessionRef.current || session;
    const sessionUserId = activeSession?.user?.id || activeSession?.session?.userId || activeSession?.userId || activeSession?.id || '';
    let activeUserId = (hasRealOwnerOrAdminSession && (storedUserId || sessionUserId)) ? (storedUserId || sessionUserId) : '';

    if (accountRole === 'owner' && activeUserId === '11111111-1111-1111-1111-111111111111') {
      activeUserId = '';
    }

    let authHeaders = {};
    if (!isCrossOrigin) {
      if (hasRealOwnerOrAdminSession && activeUserId) {
        authHeaders = {
          'x-user-id': activeUserId,
          'Authorization': `Bearer ${activeUserId}`,
          'x-role': isSuperAdmin ? 'SUPER_ADMIN' : 'OWNER',
        };
      } else {
        authHeaders = {
          'x-role': isSuperAdmin ? 'SUPER_ADMIN' : 'OWNER',
        };
      }
    }
    const res = await fetch(url, {
      credentials: options.credentials || 'include',
      ...options,
      headers: {
        Accept: 'application/json',
        ...apiHeaders,
        ...authHeaders,
        ...(options.headers || {}),
      },
    });

    // CIRCUIT BREAKER PARA HTTP 401: Bloqueo inmediato de ráfagas
    if (res.status === 401) {
      authBlockedRef.current = true;
      setAuthRequired(true);

      if (typeof window !== 'undefined') {
        try {
          const storedRole = String(
            sessionStorage?.getItem('seacharter_user_role') ||
            localStorage?.getItem('seacharter_user_role') ||
            sessionStorage?.getItem('role') ||
            localStorage?.getItem('role') ||
            ''
          ).toUpperCase();

          // Si el rol en storage era OWNER (sesión de armador caducada o inexistente en esta BD),
          // limpiar seacharter_user_id obsoleto de storage SIN borrar sesiones válidas de BROKER
          if (storedRole === 'OWNER') {
            sessionStorage?.removeItem('seacharter_user_id');
            localStorage?.removeItem('seacharter_user_id');
            sessionStorage?.removeItem('userId');
            localStorage?.removeItem('userId');
            try {
              document.cookie = 'seacharter_user_id=; path=/; max-age=0; SameSite=Lax';
            } catch (_) {}
          }
        } catch (_) {}
      }

      const contentType = res.headers.get('content-type') || '';
      let errMsg = 'HTTP 401: Sesión no verificada. Inicie sesión con su cuenta de Armador.';
      if (contentType.includes('application/json')) {
        const errData = await res.json().catch(() => null);
        if (errData?.error) errMsg = `HTTP 401: ${errData.error}`;
      }
      const err = new Error(errMsg);
      err.status = 401;
      err.isAuthBlocked = true;
      throw err;
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      const text = await res.text().catch(() => '');
      const err = new Error(`HTTP ${res.status}: Respuesta del servidor no es JSON (${contentType || 'sin formato'}). ${text.slice(0, 100)}`);
      err.status = res.status;
      throw err;
    }

    const data = await res.json().catch((e) => {
      throw new Error(`HTTP ${res.status}: Error al decodificar JSON (${e.message})`);
    });

    if (!res.ok) {
      const msg = data?.error || res.statusText || 'Error en la petición';
      const err = new Error(`HTTP ${res.status}: ${msg}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }

    return data;
  };

  // Real POL Radar Loader
  const loadPolRadar = useCallback(async (
    targetPol = selectedPol,
    radius = radarRadius,
    minDwt = radarMinDwt,
    maxDwt = radarMaxDwt,
    maxDraft = radarMaxDraft,
    onlyAnchored = radarOnlyAnchored,
    onlyBallast = radarOnlyBallast
  ) => {
    if (authBlockedRef.current || authRequired) return;
    if (!targetPol || !targetPol.lat || !targetPol.lon) return;
    setIsRadarLoading(true);
    try {
      const params = new URLSearchParams({
        lat: String(targetPol.lat),
        lon: String(targetPol.lon),
        polLat: String(targetPol.lat),
        polLon: String(targetPol.lon),
        radiusNm: String(radius || 350),
        _ts: String(Date.now())
      });
      if (targetPol.unlocode) {
        params.set('pol', targetPol.unlocode);
        params.set('polUnlocode', targetPol.unlocode);
      } else if (targetPol.name) {
        params.set('pol', targetPol.name);
        params.set('polName', targetPol.name);
      }
      if (minDwt) params.set('minDwt', String(minDwt));
      if (maxDwt) params.set('maxDwt', String(maxDwt));
      if (maxDraft) params.set('maxDraft', String(maxDraft));
      if (onlyAnchored) params.set('onlyAnchored', '1');
      if (onlyBallast) params.set('onlyBallast', '1');

      const res = await fetchJsonSafe(`/api/v1/owner/pol-radar?${params.toString()}`);
      if (res?.success) {
        const mapped = (res.vessels || []).map((v) => {
          let pinColor = '#94a3b8'; // UNLINKED (gray)
          if (v.dispatch_readiness === 'PORTAL_OWNER') {
            pinColor = '#10b981'; // emerald
          } else if (v.dispatch_readiness === 'CRM_EMAIL_READY') {
            pinColor = '#2563eb'; // blue
          } else if (v.dispatch_readiness === 'CRM_OWNER_NO_EMAIL') {
            pinColor = '#f59e0b'; // amber
          }

          const isAnchored = Boolean(
            v.is_anchored ||
            (Number(v.current_speed_knots) === 0 && /ANCH|FONDEAD/i.test(String(v.current_destination || '')))
          );

          return {
            ...v,
            lat: Number(v.latitude),
            lng: Number(v.longitude),
            latitude: Number(v.latitude),
            longitude: Number(v.longitude),
            vesselName: v.vessel_name,
            imoNumber: v.imo_number,
            markerColor: pinColor,
            pinColor,
            portAnchored: isAnchored,
            statusCategory: isAnchored ? 'FONDEADO' : 'OPEN',
            search_ring: v.search_ring,
            nearest_port_name: v.nearest_port_name,
            nearest_port_country: v.nearest_port_country,
            distance_nm_to_pol: v.distance_nm_to_pol ?? v.distance_nm,
            estimated_ballast_days: v.estimated_ballast_days ?? v.ballast_days,
          };
        });
        setRadarVessels(mapped);
        setRadarSummary({
          ...(res.summary || {}),
          expanded_search: res.expanded_search ?? res.summary?.expanded_search ?? false,
          effective_radius_nm: res.effective_radius_nm ?? res.summary?.effective_radius_nm ?? radius,
          search_ring: res.search_ring ?? res.summary?.search_ring ?? 1,
          nearby_ports_summary: res.nearby_ports_summary ?? res.summary?.nearby_ports_summary ?? [],
        });

        // Update globe if currently in RADAR_POL mode
        if (controlMode === 'RADAR_POL' && window.GlobalFleetGlobe?.updateVessels) {
          window.GlobalFleetGlobe.updateVessels(mapped, OWNER_GLOBE_KEY);
          if (targetPol.lat && targetPol.lon && !focusedImoRef.current) {
            window.GlobalFleetGlobe.focusCoordinates?.(Number(targetPol.lat), Number(targetPol.lon), OWNER_GLOBE_KEY, 1.6, 1200);
          }
        }
      }
    } catch (err) {
      console.warn('[OwnerPortal] Error al cargar Radar POL:', err);
    } finally {
      setIsRadarLoading(false);
    }
  }, [selectedPol, radarRadius, radarMinDwt, radarMaxDwt, radarMaxDraft, radarOnlyAnchored, radarOnlyBallast, controlMode, authRequired]);

  const handlePolQueryChange = async (val) => {
    setPolQuery(val);
    if (!val || val.trim().length < 2) {
      setPolSuggestions([]);
      return;
    }
    setIsSearchingPorts(true);
    try {
      const res = await fetchJsonSafe(`/api/v1/owner/pol-radar?portsQuery=${encodeURIComponent(val.trim())}&_ts=${Date.now()}`);
      if (res?.success && Array.isArray(res.ports)) {
        setPolSuggestions(res.ports);
      }
    } catch (err) {
      console.warn('Error fetching port suggestions:', err);
    } finally {
      setIsSearchingPorts(false);
    }
  };

  const handleSelectPort = (port) => {
    const nextPol = {
      name: port.name || port.port_name,
      unlocode: port.unlocode,
      lat: Number(port.lat),
      lon: Number(port.lon),
      country_code: port.country_code,
      berth_draft_m: port.berth_draft_m
    };
    setFocusedImo(null);
    focusedImoRef.current = null;
    setSelectedPol(nextPol);
    setPolQuery('');
    setPolSuggestions([]);
    loadPolRadar(nextPol, radarRadius, radarMinDwt, radarMaxDwt, radarMaxDraft);
  };

  // Fetch session & initial / manual refresh data
  const loadPortalData = useCallback(async (isManualRefresh = false) => {
    if (typeof document !== 'undefined' && document.body?.classList?.contains('seacharter-unauth-locked')) {
      setIsLoading(false);
      setIsRefreshing(false);
      return;
    }

    // 0. Si el circuit breaker de autenticación está activo y no es una recarga forzada, salir de inmediato
    if (authBlockedRef.current && !isManualRefresh) {
      return;
    }

    if (isManualRefresh) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setErrorMsg('');
    try {
      const ts = Date.now();
      const antiCacheParam = `_ts=${ts}`;

      // 1. Fetch current session / auth
      let authData = null;
      try {
        authData = await fetchJsonSafe(`/api/v1/owner/auth/me?${antiCacheParam}`, { cache: 'no-store' });
      } catch (authErr) {
        if (authErr?.status === 401 || authErr?.isAuthBlocked) {
          authBlockedRef.current = true;
          setAuthRequired(true);
          setErrorMsg(''); // Silenciar el banner rojo técnico de HTTP 401
          setIsLoading(false);
          setIsRefreshing(false);
          return;
        }
        throw authErr;
      }

      if (!authData?.success) {
        authBlockedRef.current = true;
        setAuthRequired(true);
        setErrorMsg('');
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      sessionRef.current = authData;
      setSession(authData);
      setAuthRequired(false);
      authBlockedRef.current = false;

      // 2. Fetch fleet & voyages
      const fleetData = await fetchJsonSafe(`/api/v1/owner/fleet?${antiCacheParam}`, { cache: 'no-store' });
      const currentFleet = fleetData?.success ? (fleetData.fleet || []) : [];
      if (fleetData?.success) {
        setFleet(currentFleet);
        setVoyages(fleetData.voyages || []);
      }

      // Determine initial mode: SuperAdmin or empty fleet defaults to RADAR_POL only if internal admin
      const accountRole = String((typeof window !== 'undefined' ? (sessionStorage?.getItem('seacharter_account_role') || localStorage?.getItem('seacharter_account_role')) : '') || '').toLowerCase();
      const isAuthAdmin = accountRole !== 'owner' && (
        ['SUPER_ADMIN', 'ADMIN'].includes(String(authData?.role || authData?.user?.role || authData?.session?.role || '').toUpperCase()) ||
        Boolean(authData?.isSuperAdmin)
      );
      if (!isAuthAdmin || accountRole === 'owner') {
        setControlMode('MY_FLEET');
        setHasSetInitialMode(true);
      } else {
        if (!hasSetInitialMode) {
          setControlMode('RADAR_POL');
          setHasSetInitialMode(true);
        }
        loadPolRadar();
      }

      // 3. Fetch inquiries & vetting
      const inqData = await fetchJsonSafe(`/api/v1/owner/inquiries?${antiCacheParam}`, { cache: 'no-store' });
      if (inqData?.success) {
        const nextInqs = inqData.inquiries || [];
        setInquiries(nextInqs);
        const seen = initOwnerSeenMapIfNeeded(nextInqs);
        setOwnerSeenMap(seen);
        const unblockedInqs = nextInqs.filter((i) => !isChartererBlocked(i));
        const { alerts: initialAlerts } = getOwnerInquiryAlerts(unblockedInqs, seen);
        prevUnreadIdsRef.current = new Set(initialAlerts.map((a) => `${a.inquiryId}:${a.currentSignature}`));

        // Sincronización de Recaps desde API o fallback local (Zero-Leak)
        const hasApiRecaps = Array.isArray(inqData.recaps);
        const sourceRecaps = hasApiRecaps
          ? inqData.recaps
          : getLocalBrokerRecaps().map((r) => filterRecapForRole(r, 'owner'));
        const mergedRecapsMap = new Map();
        sourceRecaps.forEach((r) => {
          if (r && r.id && !mergedRecapsMap.has(r.id)) {
            mergedRecapsMap.set(r.id, filterRecapForRole(r, 'owner'));
          }
        });
        setOwnerRecapsList(Array.from(mergedRecapsMap.values()));
      }
    } catch (err) {
      if (err?.status === 401 || err?.isAuthBlocked) {
        authBlockedRef.current = true;
        setAuthRequired(true);
        setErrorMsg('');
      } else {
        console.error('[OwnerPortal] Error loading data:', err);
        setErrorMsg(err.message || 'Error de conexión con el servidor del portal.');
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [isChartererBlocked, loadPolRadar]);

  // Recarga silenciosa anti-caché de solicitudes
  const reloadInquiriesSilently = useCallback(async () => {
    if (authBlockedRef.current || authRequired) {
      return;
    }
    if (typeof document !== 'undefined') {
      if (document.hidden || document.visibilityState !== 'visible') return;
      if (document.body?.classList?.contains('seacharter-unauth-locked')) return;
      const ownerSection = document.getElementById('view-owner');
      if (ownerSection && (ownerSection.classList.contains('hidden') || ownerSection.style.display === 'none')) {
        return;
      }
    }
    try {
      const ts = Date.now();
      const inqData = await fetchJsonSafe(`/api/v1/owner/inquiries?_ts=${ts}`, { cache: 'no-store' });
      if (inqData?.success) {
        const nextInquiries = inqData.inquiries || [];
        const seen = getOwnerSeenMap() || {};
        const unblockedInquiries = nextInquiries.filter((i) => !isChartererBlocked(i));
        const { alerts: currentAlerts } = getOwnerInquiryAlerts(unblockedInquiries, seen);
        const currentUnreadKeys = new Set(currentAlerts.map((a) => `${a.inquiryId}:${a.currentSignature}`));

        if (prevUnreadIdsRef.current !== null) {
          const brandNewAlerts = currentAlerts.filter((a) => !prevUnreadIdsRef.current.has(`${a.inquiryId}:${a.currentSignature}`));
          if (brandNewAlerts.length > 0) {
            setToastNotification({
              count: brandNewAlerts.length,
              latest: brandNewAlerts[0],
              timestamp: Date.now(),
            });
          }
        }
        prevUnreadIdsRef.current = currentUnreadKeys;
        setInquiries(nextInquiries);

        // Sincronización de Recaps en recarga silenciosa
        const hasApiRecapsSilently = Array.isArray(inqData.recaps);
        const sourceRecapsSilently = hasApiRecapsSilently
          ? inqData.recaps
          : getLocalBrokerRecaps().map((r) => filterRecapForRole(r, 'owner'));
        const mergedRecapsMap = new Map();
        sourceRecapsSilently.forEach((r) => {
          if (r && r.id && !mergedRecapsMap.has(r.id)) {
            mergedRecapsMap.set(r.id, filterRecapForRole(r, 'owner'));
          }
        });
        setOwnerRecapsList(Array.from(mergedRecapsMap.values()));
      }
    } catch (err) {
      if (err?.status === 401 || err?.isAuthBlocked) {
        authBlockedRef.current = true;
        setAuthRequired(true);
        return;
      }
      console.warn('[OwnerPortal] Error en recarga silenciosa de consultas:', err);
    }
  }, [isChartererBlocked, authRequired]);

  // Sondeo silencioso ligero solo con pestaña visible, autenticado y en portal armador
  useEffect(() => {
    const pollInterval = setInterval(() => {
      const isUnauthLocked = typeof document !== 'undefined' && document.body?.classList?.contains('seacharter-unauth-locked');
      const isVisible = typeof document !== 'undefined' && !document.hidden && document.visibilityState === 'visible';
      const ownerSection = typeof document !== 'undefined' ? document.getElementById('view-owner') : null;
      const isOwnerViewActive = ownerSection ? (!ownerSection.classList.contains('hidden') && ownerSection.style.display !== 'none') : false;

      if (!isUnauthLocked && isVisible && isOwnerViewActive && !authBlockedRef.current && !authRequired) {
        reloadInquiriesSilently();
      }
    }, 45000);

    return () => {
      clearInterval(pollInterval);
    };
  }, [reloadInquiriesSilently, authRequired]);

  // Toast automático de 7 segundos
  useEffect(() => {
    if (!toastNotification) return;
    const t = setTimeout(() => {
      setToastNotification(null);
    }, 7000);
    return () => clearTimeout(t);
  }, [toastNotification]);

  useEffect(() => {
    loadPortalData();
  }, [loadPortalData]);

  // Sincronización automática de consultas entre Portal Cargador y Portal Armador
  useEffect(() => {
    const handleInquiriesUpdated = () => {
      if (!authBlockedRef.current && !authRequired) {
        reloadInquiriesSilently();
      }
    };

    window.addEventListener('seacharter:inquiries-updated', handleInquiriesUpdated);

    let channel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel('seacharter_inquiries_sync');
        channel.onmessage = () => {
          if (!authBlockedRef.current && !authRequired) {
            reloadInquiriesSilently();
          }
        };
      }
    } catch (bcErr) {
      console.warn('[OwnerPortal] BroadcastChannel sync notice:', bcErr);
    }

    const handleNavViewChange = (e) => {
      const view = e?.detail?.view || e?.detail;
      if (view === 'OWNER' || view === 'owner' || view === 'portal-armador') {
        if (authBlockedRef.current || authRequired) {
          loadPortalData(true);
        } else {
          reloadInquiriesSilently();
        }
      }
    };
    window.addEventListener('navigation:view-change', handleNavViewChange);

    const handleModeChange = (e) => {
      const mode = e?.detail?.mode || e?.detail;
      if (mode === 'owner') {
        if (authBlockedRef.current || authRequired) {
          loadPortalData(true);
        } else {
          reloadInquiriesSilently();
        }
      }
    };
    window.addEventListener('globalviewmodechange', handleModeChange);

    const handleVisibilityChange = () => {
      if (!authBlockedRef.current && !authRequired && typeof document !== 'undefined' && document.visibilityState === 'visible') {
        reloadInquiriesSilently();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    // Escucha de reset de sesión global para limpiar flota, naviera y capas de inmediato
    const handleSessionReset = () => {
      setFleet([]);
      setVoyages([]);
      setSession(null);
      sessionRef.current = null;
      setInquiries([]);
      setSelectedInquiryId(null);
      setSelectedVettingInquiry(null);
      setOwnerRecapsList([]);
      setControlMode('MY_FLEET');
      setHasSetInitialMode(false);
      setRadarVessels([]);
      setRadarSummary(null);
      setFocusedImo(null);
      focusedImoRef.current = null;
      setAuthRequired(true);
      authBlockedRef.current = true;
      setIsLoading(false);
      setIsRefreshing(false);
      if (typeof window !== 'undefined' && window.GlobalFleetGlobe) {
        try {
          if (typeof window.GlobalFleetGlobe.clearRoute === 'function') {
            window.GlobalFleetGlobe.clearRoute(OWNER_GLOBE_KEY);
          }
          if (typeof window.GlobalFleetGlobe.setRouteSegments === 'function') {
            window.GlobalFleetGlobe.setRouteSegments(null, OWNER_GLOBE_KEY, { persist: false });
          }
          if (typeof window.GlobalFleetGlobe.updateVessels === 'function') {
            window.GlobalFleetGlobe.updateVessels([], OWNER_GLOBE_KEY);
          }
        } catch (_) {}
      }
    };
    window.addEventListener('seacharter:session-reset', handleSessionReset);

    const handleAuthChanged = (e) => {
      const isAuthenticated = typeof window !== 'undefined' && typeof window.isAuthEventAuthenticated === 'function'
        ? window.isAuthEventAuthenticated(e)
        : isAuthEventAuthenticated(e);
      if (!isAuthenticated) {
        handleSessionReset();
      } else {
        const newUser = e?.detail?.user;
        const currentUserId = sessionRef.current?.user?.id || sessionRef.current?.userId || '';
        const newUserId = newUser?.id || newUser?.userId || '';
        if (currentUserId && newUserId && currentUserId !== newUserId) {
          handleSessionReset();
        }
      }
    };
    window.addEventListener('seacharter:auth-changed', handleAuthChanged);

    return () => {
      window.removeEventListener('seacharter:session-reset', handleSessionReset);
      window.removeEventListener('seacharter:auth-changed', handleAuthChanged);
      window.removeEventListener('seacharter:inquiries-updated', handleInquiriesUpdated);
      window.removeEventListener('navigation:view-change', handleNavViewChange);
      window.removeEventListener('globalviewmodechange', handleModeChange);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (channel) {
        channel.close();
      }
    };
  }, [reloadInquiriesSilently, authRequired]);

  // Listener para re-hidratar sesión al dispararse auth-changed o login
  useEffect(() => {
    const handleAuthChanged = (e) => {
      const isAuthenticated = typeof window !== 'undefined' && typeof window.isAuthEventAuthenticated === 'function'
        ? window.isAuthEventAuthenticated(e)
        : isAuthEventAuthenticated(e);
      if (!isAuthenticated) {
        authBlockedRef.current = true;
        setAuthRequired(true);
        sessionRef.current = null;
        setSession(null);
        setFleet([]);
        setVoyages([]);
        setInquiries([]);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }
      authBlockedRef.current = false;
      setAuthRequired(false);
      sessionRef.current = null;
      loadPortalData(true);
    };
    window.addEventListener('seacharter:auth-changed', handleAuthChanged);
    if (typeof window !== 'undefined') {
      window.refreshOwnerPortalFleet = () => {
        authBlockedRef.current = false;
        setAuthRequired(false);
        sessionRef.current = null;
        loadPortalData(true);
      };
    }
    return () => {
      window.removeEventListener('seacharter:auth-changed', handleAuthChanged);
      if (typeof window !== 'undefined' && window.refreshOwnerPortalFleet) {
        delete window.refreshOwnerPortalFleet;
      }
    };
  }, [loadPortalData]);

  // Recarga silenciosa anti-caché al cambiar a la pestaña 'vetting'
  useEffect(() => {
    if (activeTab === 'vetting' && !authBlockedRef.current && !authRequired) {
      reloadInquiriesSilently();
    }
  }, [activeTab, reloadInquiriesSilently, authRequired]);

  // 3D Globe Lifecycle: GlobalFleetGlobe + Zoom to berths & docks
  useEffect(() => {
    if (activeTab !== 'control' || isLoading || authRequired) return;

    let isSubscribed = true;
    let resizeObserver = null;
    let mountTimerId = null;

    const scheduleResize = () => {
      if (window.GlobalFleetGlobe?.resize) {
        window.GlobalFleetGlobe.resize(OWNER_GLOBE_KEY);
      }
    };

    ensureGlobalFleetGlobeLoaded()
      .then((globeApi) => {
        if (!isSubscribed) return;

        mountTimerId = window.setTimeout(() => {
          if (!isSubscribed) return;
          const container = document.getElementById('owner-fleet-globe-container');
          if (!container) return;

          // Mount Globe instance under 'owner' key without restoring calculator's active route
          if (!globeApi.getInstance?.(OWNER_GLOBE_KEY)) {
            globeApi.mount?.({
              containerId: 'owner-fleet-globe-container',
              key: OWNER_GLOBE_KEY,
              focusActiveVesselOnMount: false,
              restoreRouteState: false,
            });
          }

          // Initial route clearance to prevent inherited calculator route paths
          globeApi.setRouteSegments?.(null, OWNER_GLOBE_KEY, { persist: false });
          if (typeof globeApi.clearRoute === 'function') {
            globeApi.clearRoute(OWNER_GLOBE_KEY);
          }

          // Update with radar vessels or shipowner fleet depending on control mode
          if (controlMode === 'RADAR_POL' && radarVessels.length > 0) {
            globeApi.updateVessels?.(radarVessels, OWNER_GLOBE_KEY);
            if (selectedPol?.lat && selectedPol?.lon) {
              globeApi.focusCoordinates?.(
                Number(selectedPol.lat),
                Number(selectedPol.lon),
                OWNER_GLOBE_KEY,
                1.6,
                1200
              );
            }
          } else if (fleet && fleet.length > 0) {
            const globeFleet = mapVesselsForGlobe(displayedFleet.length > 0 ? displayedFleet : fleet);
            globeApi.updateVessels?.(globeFleet, OWNER_GLOBE_KEY);

            // Focus on first vessel or center camera
            const firstValid = globeFleet.find((v) => Number(v.latitude) && Number(v.longitude));
            if (firstValid) {
              globeApi.focusCoordinates?.(
                Number(firstValid.latitude),
                Number(firstValid.longitude),
                OWNER_GLOBE_KEY,
                1.3,
                1200
              );
            }
          }

          scheduleResize();

          // Setup ResizeObserver
          if (typeof ResizeObserver !== 'undefined' && container) {
            resizeObserver = new ResizeObserver(scheduleResize);
            resizeObserver.observe(container);
          }
        }, 60);
      })
      .catch((err) => {
        console.error('[OwnerPortalWorkspace] No se pudo inicializar el globo 3D:', err);
      });

    // Listen to vessel selection on globe
    const handleGlobeVesselSelected = (e) => {
      const selectedVessel = e?.detail?.vessel;
      if (selectedVessel) {
        const imo = selectedVessel.imoNumber || selectedVessel.imo || selectedVessel.imo_number;
        setFocusedImo(imo);
        focusedImoRef.current = imo;
      }
    };
    window.addEventListener('owner-vessel:selected', handleGlobeVesselSelected);

    // Listen to tab view changes
    const handleNavChange = (e) => {
      const view = e?.detail?.view || e?.detail;
      if (view === 'OWNER' || view === 'owner') {
        setTimeout(scheduleResize, 100);
      }
    };
    window.addEventListener('navigation:view-change', handleNavChange);

    return () => {
      isSubscribed = false;
      if (mountTimerId) window.clearTimeout(mountTimerId);
      window.removeEventListener('owner-vessel:selected', handleGlobeVesselSelected);
      window.removeEventListener('navigation:view-change', handleNavChange);
      resizeObserver?.disconnect();
      destroyGlobalFleetGlobe(OWNER_GLOBE_KEY);
    };
  }, [activeTab, fleet, isLoading, authRequired]);

  // Dynamic Globe Synchronization between Radar POL, Selected Inquiry and My Fleet
  useEffect(() => {
    if (activeTab !== 'control' || authRequired || typeof window === 'undefined' || !window.GlobalFleetGlobe?.updateVessels) return;

    const polKey = `${selectedPol?.unlocode || ''}_${selectedPol?.lat || ''}_${selectedPol?.lon || ''}`;
    const polChanged = prevPolRef.current !== null && prevPolRef.current !== polKey;
    const modeChanged = prevControlModeRef.current !== null && prevControlModeRef.current !== controlMode;
    const isFirstRun = prevPolRef.current === null && prevControlModeRef.current === null;

    prevPolRef.current = polKey;
    prevControlModeRef.current = controlMode;

    const activeInq = selectedInquiry || selectedVettingInquiry;
    const hasExplicitInquiryPol = Boolean(
      activeInq && (
        activeInq.pol_coordinates ||
        (activeInq.pol_latitude && activeInq.pol_longitude) ||
        (activeInq.load_port_lat && activeInq.load_port_lon)
      )
    );

    if (controlMode === 'RADAR_POL') {
      window.GlobalFleetGlobe.updateVessels(radarVessels, OWNER_GLOBE_KEY);
      if (selectedPol?.lat && selectedPol?.lon && (polChanged || (isFirstRun && !focusedImoRef.current))) {
        window.GlobalFleetGlobe.focusCoordinates?.(Number(selectedPol.lat), Number(selectedPol.lon), OWNER_GLOBE_KEY, 1.6, 1200);
      }
    } else if (hasExplicitInquiryPol) {
      // Dibujar ruta POL -> POD y líneas de aproximación ÚNICAMENTE cuando hay consulta explícita
      const inqPol = activeInq.pol_coordinates || {
        lat: Number(activeInq.pol_latitude || activeInq.load_port_lat),
        lng: Number(activeInq.pol_longitude || activeInq.load_port_lon),
        name: activeInq.polName || activeInq.pol_name || activeInq.load_port || 'POL'
      };
      const inqPod = activeInq.pod_coordinates || (activeInq.pod_latitude ? {
        lat: Number(activeInq.pod_latitude || activeInq.discharge_port_lat),
        lng: Number(activeInq.pod_longitude || activeInq.discharge_port_lon),
        name: activeInq.podName || activeInq.pod_name || activeInq.discharge_port || 'POD'
      } : null);

      if (window.GlobalFleetGlobe?.setRouteSegments) {
        window.GlobalFleetGlobe.setRouteSegments({ pol: inqPol, pod: inqPod }, OWNER_GLOBE_KEY, { persist: false });
      }
      const globeFleet = mapVesselsForGlobe(displayedFleet);
      window.GlobalFleetGlobe.updateVessels(globeFleet, OWNER_GLOBE_KEY);
    } else {
      // Modo Mi Flota sin consulta seleccionada: 100% virgen de rutas o vectores hacia puertos ajenos
      if (window.GlobalFleetGlobe?.setRouteSegments) {
        window.GlobalFleetGlobe.setRouteSegments(null, OWNER_GLOBE_KEY, { persist: false });
      }
      if (typeof window.GlobalFleetGlobe?.clearRoute === 'function') {
        window.GlobalFleetGlobe.clearRoute(OWNER_GLOBE_KEY);
      }
      const globeFleet = mapVesselsForGlobe(displayedFleet);
      window.GlobalFleetGlobe.updateVessels(globeFleet, OWNER_GLOBE_KEY);
      if (modeChanged || (isFirstRun && !focusedImoRef.current)) {
        const firstValid = globeFleet.find((v) => Number(v.latitude) && Number(v.longitude));
        if (firstValid && !focusedImoRef.current) {
          window.GlobalFleetGlobe.focusCoordinates?.(Number(firstValid.latitude), Number(firstValid.longitude), OWNER_GLOBE_KEY, 1.3, 1200);
        }
      }
    }
  }, [controlMode, radarVessels, displayedFleet, activeTab, selectedPol, selectedInquiry, selectedVettingInquiry]);

  // Focus a specific vessel camera on globe down to berth level
  const handleFocusVessel = (v) => {
    const lat = Number(v.latitude ?? v.lat);
    const lon = Number(v.longitude ?? v.lng);
    const imo = v.imoNumber || v.imo || v.imo_number;
    setFocusedImo(imo);
    focusedImoRef.current = imo;
    if (!isNaN(lat) && !isNaN(lon)) {
      if (activeTab !== 'control') {
        setActiveTab('control');
      }

      const performFocus = () => {
        const globeApi = window.GlobalFleetGlobe;
        if (globeApi) {
          const mappedV = mapVesselsForGlobe([v])[0] || v;
          globeApi.selectVessel?.(mappedV, OWNER_GLOBE_KEY);
          globeApi.focusCoordinates?.(lat, lon, OWNER_GLOBE_KEY, 0.04, 700, { isVesselFocus: true });
        }
      };

      if (activeTab !== 'control') {
        setTimeout(performFocus, 100);
      } else {
        performFocus();
      }
    }
  };

  // Dynamic enrichment of Map Vessel Popup with aisIntelligence
  useEffect(() => {
    if (!focusedImo || typeof document === 'undefined' || activeTab !== 'control') return;
    const vessel = fleet.find((v) => String(v.imoNumber || v.imo || v.imo_number) === String(focusedImo));
    if (!vessel) return;

    const timer = setTimeout(() => {
      const container = document.getElementById('owner-fleet-globe-container');
      if (!container) return;
      const cleanImo = String(focusedImo).replace(/\D/g, '');
      const anchor = container.querySelector(`[data-vessel-imo="${cleanImo}"]`);
      if (!anchor) return;

      const tooltip = anchor.querySelector('.globe-radar-tooltip');
      if (!tooltip) return;

      const intel = vessel.aisIntelligence;
      if (!intel) return;

      // 1. Status badge with honest commercial / AIS status
      const headerRow = tooltip.firstElementChild;
      if (headerRow) {
        let badge = headerRow.querySelector('span');
        if (!badge) {
          badge = document.createElement('span');
          headerRow.appendChild(badge);
        }
        let bg = '#f8fafc', color = '#64748b', border = '#cbd5e1', text = 'Sin confirmar';
        if (vessel.isOpenConfirmed) {
          text = '● OPEN';
          bg = '#ecfdf5'; color = '#047857'; border = '#a7f3d0';
        } else if (vessel.commercialAvailability === 'IN_VOYAGE_AIS') {
          text = 'En viaje (AIS)';
          bg = '#f1f5f9'; color = '#334155'; border = '#cbd5e1';
        } else if (vessel.commercialAvailability === 'CANDIDATE_OPEN_AIS') {
          text = 'Posible Open (AIS)';
          bg = '#ecfeff'; color = '#0e7490'; border = '#a5f3fc';
        } else if (vessel.commercialAvailability === 'EN_OPERATIVA' || vessel.statusCategory === 'EN_OPERATIVA') {
          text = '▲ EN OPERATIVA';
          bg = '#fffbeb'; color = '#b45309'; border = '#fde68a';
        } else if (vessel.commercialAvailability === 'UNCONFIRMED') {
          text = 'Sin confirmar';
          bg = '#f8fafc'; color = '#64748b'; border = '#e2e8f0';
        } else {
          text = intel.statusLabel || 'Sin confirmar';
          if (intel.operationalState === 'MOORED') {
            bg = '#eef2ff'; color = '#4338ca'; border = '#c7d2fe';
          } else if (intel.operationalState === 'ANCHORED') {
            bg = '#fffbeb'; color = '#b45309'; border = '#fde68a';
          } else if (intel.loadCondition === 'BALLAST') {
            bg = '#eff6ff'; color = '#1d4ed8'; border = '#bfdbfe';
          }
        }
        badge.textContent = text;
        badge.style.cssText = `display:inline-block;padding:2px 8px;border-radius:4px;background:${bg};color:${color};font-size:12px;font-weight:700;border:1px solid ${border};`;
      }

      // 2. Draft / Calado, Speed / Velocidad, Destination / Destino, Puerto Open / Disponibilidad
      const rows = tooltip.querySelectorAll('.globe-tooltip-row');
      rows.forEach((row) => {
        const txt = row.textContent || '';
        if (txt.includes('Puerto Open:') || txt.includes('Open Port:') || txt.includes('Port Open :')) {
          if (!vessel.isOpenConfirmed) {
            row.innerHTML = `<b style="color:#67e8f9;font-weight:700;">${lang === 'en' ? 'Availability:' : (lang === 'fr' ? 'Disponibilité :' : 'Disponibilidad:')}</b> <span>${lang === 'en' ? 'Unconfirmed by owner' : (lang === 'fr' ? "Non confirmée par l'armateur" : 'Sin confirmar por armador')}</span>`;
          } else if (vessel.openPort) {
            const dateStr = vessel.openDate ? ` (${vessel.openDate})` : '';
            row.innerHTML = `<b style="color:#67e8f9;font-weight:700;">${lang === 'en' ? 'Open Port:' : (lang === 'fr' ? 'Port Open :' : 'Puerto Open:')}</b> <span>${vessel.openPort}${dateStr}</span>`;
          }
        }
        if (txt.includes('Calado:') || txt.includes('Draft:') || txt.includes("Tirant d'eau :")) {
          const draftText = typeof intel.draftPct === 'number' && intel.currentDraught && intel.maxDraft
            ? `${intel.currentDraught}m / ${intel.maxDraft}m (${intel.draftPct}%)`
            : `Max ${intel.maxDraft || vessel.draftMeters || (lang === 'en' ? 'N/A' : 'N/D')}m (AIS ${lang === 'en' ? 'n/a' : 'n/d'})`;
          row.innerHTML = `<b style="color:#67e8f9;font-weight:700;">${lang === 'en' ? 'Draft:' : (lang === 'fr' ? "Tirant d'eau :" : 'Calado:')}</b> <span>${draftText}</span>`;
        }
        if (txt.includes('Velocidad:') || txt.includes('Speed:') || txt.includes('Vitesse :')) {
          if (typeof intel.sog === 'number') {
            row.innerHTML = `<b style="color:#67e8f9;font-weight:700;">${lang === 'en' ? 'Speed:' : (lang === 'fr' ? 'Vitesse :' : 'Velocidad:')}</b> <span>${intel.sog} kn</span>`;
          }
        }
        if (txt.includes('Destino:') || txt.includes('Destination:')) {
          const dest = intel.isForOrders ? 'FOR ORDERS' : (intel.cleanDestination || (lang === 'en' ? 'N/A' : 'N/D'));
          row.innerHTML = `<b style="color:#67e8f9;font-weight:700;">${lang === 'en' ? 'Destination:' : (lang === 'fr' ? 'Destination :' : 'Destino:')}</b> <span>${dest}</span>`;
        }
        if (txt.includes('Tipo:') || txt.includes('Type:')) {
          const val = row.querySelector('span')?.textContent || vessel.vesselType || '';
          row.innerHTML = `<b style="color:#67e8f9;font-weight:700;">${lang === 'en' ? 'Type:' : (lang === 'fr' ? 'Type :' : 'Tipo:')}</b> <span>${val}</span>`;
        }
        if (txt.includes('Posición:') || txt.includes('Position:')) {
          const val = row.querySelector('code')?.textContent || row.querySelector('span')?.textContent || '';
          row.innerHTML = `<b style="color:#67e8f9;font-weight:700;">${lang === 'en' ? 'Position:' : (lang === 'fr' ? 'Position :' : 'Posición:')}</b> <code style="color:#f8fafc;font-size:13px;">${val}</code>`;
        }
      });

      // 3. Ballast badge inside tooltip
      if (lang === 'fr') {
        const badges = tooltip.querySelectorAll('span');
        badges.forEach((b) => {
          if (b.textContent && (b.textContent.includes('In Ballast') || b.textContent.includes('En lastre'))) {
            b.textContent = 'Sur lest (est. AIS)';
          }
        });
      }
    }, 100);

    return () => clearTimeout(timer);
  }, [focusedImo, fleet, lang, activeTab]);

  // Real navigation helper connecting to Tracking / Executive Dashboard & Laytime
  const navigateToTrackingVoyage = (contractRef, tab = 'executive') => {
    if (typeof window !== 'undefined') {
      const shouldScrollSof = tab === 'sof';
      const actualTab = shouldScrollSof ? 'executive' : tab;
      if (typeof window.openTrackingVoyage === 'function') {
        window.openTrackingVoyage(contractRef, actualTab);
        if (shouldScrollSof) {
          setTimeout(() => {
            const el = document.getElementById('section-laytime-sof-audit');
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 300);
        }
        return;
      }
      if (contractRef) {
        try {
          localStorage.setItem('active_contract_ref', contractRef);
          sessionStorage.setItem('active_contract_ref', contractRef);
          if (window.State) window.State.active_contract_ref = contractRef;
        } catch (_) {}
      }
      if (typeof window.openTrackingLive === 'function') {
        window.openTrackingLive();
        if (contractRef) {
          const input = document.getElementById('tracking-live-contract-ref');
          if (input) {
            input.value = contractRef;
            const form = document.getElementById('tracking-reference-search-form');
            form?.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
          }
        }
        const targetTabBtn = document.querySelector(`[data-tracking-tab="${actualTab === 'gis' ? 'gis' : 'executive'}"]`);
        targetTabBtn?.click();
        if (shouldScrollSof) {
          setTimeout(() => {
            const el = document.getElementById('section-laytime-sof-audit');
            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 300);
        }
        return;
      }
      if (typeof window.switchTab === 'function') {
        window.switchTab(actualTab === 'executive' ? 'estimator' : 'dossiers');
      }
    }
  };

  // Helper para abrir Dashboard Ejecutivo & Plancha hidratando TrackingStore y transmitiendo el contrato
  const handleOpenTrackingForVoyage = (voy, tab = 'executive') => {
    if (!voy) return;

    // Preservar integración bajo flag para abrir el cajón de Post-Fixture 4B en Vista Ejecutiva
    const USE_POST_FIXTURE_4B_FOR_VOYAGE_DASHBOARD = true;
    if (USE_POST_FIXTURE_4B_FOR_VOYAGE_DASHBOARD) {
      const cleanImo = String(voy.imo_number || '').replace(/\D/g, '');
      const cleanVName = String(voy.vessel_name || '').replace(/^M\/V\s+/i, '').toLowerCase().trim();

      const fleetVessel = (fleet || []).find((v) => {
        const fImo = String(v.imoNumber || v.imo || v.imo_number || '').replace(/\D/g, '');
        if (cleanImo && fImo && cleanImo === fImo) return true;
        const fName = String(v.vesselName || v.name || '').replace(/^M\/V\s+/i, '').toLowerCase().trim();
        return cleanVName && fName && (cleanVName === fName || cleanVName.includes(fName) || fName.includes(cleanVName));
      });

      const resolvedImo = fleetVessel?.imoNumber || fleetVessel?.imo || cleanImo || '';
      const resolvedName = fleetVessel?.vesselName || fleetVessel?.name || voy.vessel_name || (resolvedImo ? `M/V IMO ${resolvedImo}` : 'M/V TBN');

      const mappedCargo = {
        id: voy.id || voy.contract_ref || voy.voyage_id,
        reference: voy.contract_ref,
        cargo_reference: voy.contract_ref,
        order_id: voy.contract_ref,
        contractRef: voy.contract_ref,
        contract_ref: voy.contract_ref,
        vesselName: resolvedName,
        vessel_name: resolvedName,
        vessel: resolvedName,
        vesselImo: resolvedImo || null,
        imo: resolvedImo || null,
        vessel_imo: resolvedImo || null,
        mmsi: fleetVessel?.mmsi || voy.mmsi || null,
        vesselMmsi: fleetVessel?.mmsi || voy.mmsi || null,
        polName: voy.pol_name || voy.pol || 'POL',
        pol_name: voy.pol_name || voy.pol || 'POL',
        loadPort: voy.pol_name || voy.pol || 'POL',
        load_port: voy.pol_name || voy.pol || 'POL',
        pol: voy.pol_name || voy.pol || 'POL',
        podName: voy.pod_name || voy.pod || 'POD',
        pod_name: voy.pod_name || voy.pod || 'POD',
        dischargePort: voy.pod_name || voy.pod || 'POD',
        discharge_port: voy.pod_name || voy.pod || 'POD',
        pod: voy.pod_name || voy.pod || 'POD',
        cargoProduct: voy.cargo_name || voy.cargo_product || 'Bulk Cargo',
        cargo_name: voy.cargo_name || voy.cargo_product || 'Bulk Cargo',
        commodity: voy.cargo_name,
        cargoType: voy.cargo_name,
        cargoQtyMt: voy.cargo_quantity_mt || voy.cargo_quantity || voy.quantity_mt || 0,
        quantity_mt: voy.cargo_quantity_mt || 0,
        quantityMt: voy.cargo_quantity_mt || 0,
        quantity: voy.cargo_quantity_mt || 0,
        loadRateMtDay: voy.load_rate_mt_day || voy.load_rate || voy.rateLoad || 10000,
        dischargeRateMtDay: voy.discharge_rate_mt_day || voy.discharge_rate || voy.rateDischarge || 10000,
        laytimeClause: voy.laytime_clause || 'SSHEX',
        turnTimeHours: voy.turn_time_hours != null ? voy.turn_time_hours : 6,
        demurrageRateDay: voy.demurrage_rate_day || 5000,
        despatchRateDay: voy.despatch_rate_day || 2500,
        status: voy.status || 'FIXED',
        voyage: voy,
      };

      setPostFixtureViewMode('executive');
      setPostFixtureCargo(mappedCargo);
      return;
    }

    if (typeof window !== 'undefined') {
      // 1. Buscar buque en fleet por IMO o por nombre normalizado
      const cleanImo = String(voy.imo_number || '').replace(/\D/g, '');
      const cleanVName = String(voy.vessel_name || '').replace(/^M\/V\s+/i, '').toLowerCase().trim();

      const fleetVessel = (fleet || []).find((v) => {
        const fImo = String(v.imoNumber || v.imo || v.imo_number || '').replace(/\D/g, '');
        if (cleanImo && fImo && cleanImo === fImo) return true;
        const fName = String(v.vesselName || v.name || '').replace(/^M\/V\s+/i, '').toLowerCase().trim();
        return cleanVName && fName && (cleanVName === fName || cleanVName.includes(fName) || fName.includes(cleanVName));
      });

      const resolvedImo = fleetVessel?.imoNumber || fleetVessel?.imo || cleanImo || '';
      const resolvedName = fleetVessel?.vesselName || fleetVessel?.name || voy.vessel_name || (resolvedImo ? `M/V IMO ${resolvedImo}` : 'M/V TBN');

      // 2. Construir vesselIdentity y contractPayload estructurados
      const vesselIdentity = {
        imo: resolvedImo || null,
        imoNumber: resolvedImo || null,
        name: resolvedName,
        vesselName: resolvedName,
        vesselType: fleetVessel?.vesselType || fleetVessel?.type || 'Bulk Carrier',
        dwt: fleetVessel?.dwt || null,
        flag: fleetVessel?.flag || '',
        mmsi: fleetVessel?.mmsi || null,
        latitude: fleetVessel?.latitude != null ? Number(fleetVessel.latitude) : null,
        longitude: fleetVessel?.longitude != null ? Number(fleetVessel.longitude) : null,
        speed: fleetVessel?.speed != null ? Number(fleetVessel.speed) : null,
        heading: fleetVessel?.heading != null ? Number(fleetVessel.heading) : null,
        lastSeenAt: fleetVessel?.lastSeenAt || null,
        openPort: fleetVessel?.openPort || voy.pol_name || '',
        contractRef: voy.contract_ref,
        statusCategory: fleetVessel?.statusCategory || 'EN_OPERATIVA',
        loadPort: voy.pol_name || '',
        pol: voy.pol_name || '',
        dischargePort: voy.pod_name || '',
        pod: voy.pod_name || '',
        cargoQty: voy.cargo_quantity_mt || null,
        cargoQuantityMt: voy.cargo_quantity_mt || null,
        cargoType: voy.cargo_name || '',
      };

      const contractPayload = {
        contract: {
          reference: voy.contract_ref,
          contractRef: voy.contract_ref,
          vesselName: resolvedName,
          vesselImo: resolvedImo || null,
          polName: voy.pol_name || 'POL',
          podName: voy.pod_name || 'POD',
          pol: { name: voy.pol_name || 'POL', id: voy.pol_name || 'POL' },
          pod: { name: voy.pod_name || 'POD', id: voy.pod_name || 'POD' },
          cargoName: voy.cargo_name || 'Carga General',
          cargoType: voy.cargo_name || 'Carga General',
          cargoQuantityMt: voy.cargo_quantity_mt || 0,
          cargoQtyMt: voy.cargo_quantity_mt || 0,
          status: 'FIXED',
        },
        vessel: vesselIdentity,
        live: {
          status: 'EN_RUTA',
          progressPct: voy.route_progress_pct != null ? Number(voy.route_progress_pct) : 50,
        },
      };

      // 3. Persistir en session y localStorage
      try {
        sessionStorage.setItem('seacharter:active-tracking-contract', JSON.stringify(contractPayload));
        if (voy.contract_ref) {
          sessionStorage.setItem('active_contract_ref', voy.contract_ref);
          localStorage.setItem('active_contract_ref', voy.contract_ref);
        }
      } catch (_) {}

      // 4. Hidratar TrackingStore con setVessel y hydrateContract (o fallback setState)
      if (window.TrackingStore?.getState) {
        try {
          const store = window.TrackingStore.getState();
          if (typeof store.setVessel === 'function') {
            store.setVessel(vesselIdentity);
          }
          if (typeof store.hydrateContract === 'function') {
            store.hydrateContract(contractPayload);
          }
          if (typeof window.TrackingStore.setState === 'function') {
            window.TrackingStore.setState({
              vessel: vesselIdentity,
              contractPayload,
              referenceValidated: true,
              validatedReference: voy.contract_ref,
            });
          }
        } catch (_) {}
      }

      if (window.TrackingState) {
        try {
          window.TrackingState.selectedVessel = vesselIdentity;
          window.TrackingState.basicVessel = vesselIdentity;
          window.TrackingState.contractRef = voy.contract_ref;
          window.TrackingState.data = contractPayload;
        } catch (_) {}
      }

      if (window.trackingState) {
        try {
          window.trackingState.selectedVessel = vesselIdentity;
          window.trackingState.contractRef = voy.contract_ref;
          window.trackingState.data = contractPayload;
        } catch (_) {}
      }

      try {
        window.dispatchEvent(new CustomEvent('seacharter:load-tracking-contract', {
          detail: contractPayload,
        }));
      } catch (_) {}

      // 5. Navegación: si existe openTrackingVesselOperativa, invocarla directamente con la identidad
      if (typeof window.openTrackingVesselOperativa === 'function') {
        window.openTrackingVesselOperativa(vesselIdentity);
        return;
      }

      navigateToTrackingVoyage(voy.contract_ref, tab);
    }
  };

  // Direct access to Dashboard Ejecutivo & Laytime with full vessel identity & live telemetry
  const handleOpenOperativa = (vessel) => {
    if (!vessel) return;

    const USE_POST_FIXTURE_4B_FOR_VOYAGE_DASHBOARD = true;
    if (USE_POST_FIXTURE_4B_FOR_VOYAGE_DASHBOARD && vessel?.activeVoyage?.contractRef) {
      const voy = {
        contract_ref: vessel.activeVoyage.contractRef,
        vessel_name: vessel.vesselName || vessel.name,
        imo_number: vessel.imoNumber || vessel.imo,
        mmsi: vessel.mmsi,
        pol_name: vessel.activeVoyage.polName || vessel.openPort,
        pod_name: vessel.activeVoyage.podName,
        cargo_name: vessel.activeVoyage.cargoName,
        cargo_quantity_mt: vessel.activeVoyage.cargoQuantityMt,
      };
      handleOpenTrackingForVoyage(voy, 'executive');
      return;
    }
    const vesselIdentity = {
      imo: vessel.imoNumber || vessel.imo,
      mmsi: vessel.mmsi,
      name: vessel.vesselName || vessel.name,
      vesselName: vessel.vesselName || vessel.name,
      vesselType: vessel.vesselType || 'Bulk Carrier',
      dwt: vessel.dwt,
      latitude: vessel.latitude,
      longitude: vessel.longitude,
      speed: vessel.speed,
      heading: vessel.heading,
      lastSeenAt: vessel.lastSeenAt,
      openPort: vessel.openPort,
      contractRef: vessel.activeVoyage?.contractRef || null,
      statusCategory: vessel.statusCategory,
    };

    if (typeof window !== 'undefined') {
      if (typeof window.openTrackingVesselOperativa === 'function') {
        window.openTrackingVesselOperativa(vesselIdentity);
        return;
      }
      if (typeof window.openTrackingVoyage === 'function') {
        window.openTrackingVoyage(vesselIdentity, 'executive');
        return;
      }
      if (typeof window.openTrackingLive === 'function') {
        window.openTrackingLive();
        const targetTabBtn = document.querySelector('[data-tracking-tab="executive"]');
        targetTabBtn?.click();
      }
    }
  };

  // Handle Add Vessel (POST /api/v1/owner/positions)
  const handleAddVessel = async (e) => {
    e.preventDefault();
    if (!newVesselImo || !newVesselPort) return;
    setIsSubmittingVessel(true);
    try {
      await fetchJsonSafe('/api/v1/owner/positions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          imo_number: newVesselImo,
          open_port: newVesselPort,
          open_date: newVesselDate,
          commercial_status: newVesselStatus,
          notes: newVesselNotes,
        }),
      });
      setShowAddVesselModal(false);
      setNewVesselImo('');
      setNewVesselPort('');
      setNewVesselNotes('');
      await loadPortalData();
    } catch (err) {
      maritimeAlert('Error: ' + (err.message || 'No se pudo guardar la posición.'));
    } finally {
      setIsSubmittingVessel(false);
    }
  };

  // Handle Quick Edit Save (PATCH /api/v1/owner/positions/:id)
  const handleSaveEdit = async (posId) => {
    setIsSavingEdit(true);
    try {
      await fetchJsonSafe(`/api/v1/owner/positions/${posId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(editForm),
      });
      setEditingPosId(null);
      await loadPortalData();
    } catch (err) {
      maritimeAlert('Error al actualizar posición: ' + (err.message || 'Error desconocido'));
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Handle Adjust Open Suggestion: open Quick Edit prefilling openPort and openDate from AIS
  const handleAdjustOpenSuggestion = (v, e) => {
    if (e) e.stopPropagation();
    setEditingPosId(v.id);
    setEditForm({
      open_port: v.openSuggestion?.suggestedPort || v.openPort || '',
      open_date: v.openSuggestion?.suggestedDate || v.openDate || new Date().toISOString().slice(0, 10),
      commercial_status: 'OPEN',
      public_zone_label: v.publicZoneLabel,
      dwt_range_label: v.dwtRangeLabel,
      notes: v.notes,
    });
  };

  // Handle 1-Click Confirm Open from AIS suggestion
  const handleConfirmOpenSuggestion = async (v, e) => {
    if (e) e.stopPropagation();
    const suggestedPort = v.openSuggestion?.suggestedPort;
    const suggestedDate = v.openSuggestion?.suggestedDate || new Date().toISOString().slice(0, 10);

    // If no suggestedPort available, open quick edit for manual port entry
    if (!suggestedPort) {
      handleAdjustOpenSuggestion(v, e);
      return;
    }

    try {
      // Optimistic instant local state update
      setFleet((prev) =>
        prev.map((item) =>
          item.id === v.id
            ? {
                ...item,
                isOpenConfirmed: true,
                commercialAvailability: 'OPEN_CONFIRMED',
                statusCategory: 'OPEN',
                commercialStatus: 'OPEN',
                openPort: suggestedPort,
                openDate: suggestedDate,
                openSuggestion: null,
              }
            : item
        )
      );

      await fetchJsonSafe(`/api/v1/owner/positions/${v.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          commercial_status: 'OPEN',
          open_port: suggestedPort,
          open_date: suggestedDate,
        }),
      });

      await loadPortalData();
    } catch (err) {
      maritimeAlert('Error al confirmar apertura: ' + (err.message || 'Error desconocido'));
      await loadPortalData();
    }
  };

  // Handle Inquiry Decision (POST /api/v1/owner/inquiries/:id/decision)
  const handleInquiryDecision = async (inquiryId, decision, quoteData = {}) => {
    try {
      const inqObj = inquiries.find((i) => i.id === inquiryId);
      if ((decision === 'QUOTED' || decision === 'QUOTED_TO_BROKER') && inqObj?.vettingSnapshot?.sanctionsStatus === 'BLOCKED') {
        maritimeAlert('Acción bloqueada: No está permitido cotizar a una entidad sujeta a sanciones internacionales.');
        return;
      }

      const chosenPosId = quoteData.selectedPositionId || quoteData.position_id || selectedVesselPositions[inquiryId];
      const chosenVessel = fleet.find(v => String(v.positionId || v.id) === String(chosenPosId))
        || fleet.find(v => String(v.imoNumber || v.imo) === String(chosenPosId));
      const chosenImo = chosenVessel?.imoNumber || quoteData.selectedImo || quoteData.imo_number;

      const res = await fetchJsonSafe(`/api/v1/owner/inquiries/${inquiryId}/decision`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          decision,
          quote_freight_usd: quoteData.freightUsd != null ? quoteData.freightUsd : null,
          notes: quoteData.notes || (decision === 'QUOTED_TO_BROKER' ? 'Cotizado exclusivamente a Mesa Bróker (Doble Ciego)' : (decision === 'QUOTED' ? 'Cotizado vía SeaCharter TCE Estimator' : 'Rechazado por armador')),
          selected_position_id: chosenPosId || undefined,
          position_id: chosenPosId || undefined,
          selected_imo: chosenImo || undefined,
          imo_number: chosenImo || undefined,
          vessel_name: quoteData.vesselName || undefined,
          linked_vessel_name: quoteData.vesselName || undefined,
          linked_vessel_imo: chosenImo || undefined,
          owner_quoted_rate_usd: quoteData.owner_quoted_rate_usd ?? quoteData.freightUsd ?? undefined,
          owner_quote_notes: quoteData.owner_quote_notes ?? quoteData.notes ?? undefined,
          broker_fixture_id: quoteData.brokerFixtureId || inqObj?.brokerFixtureId || inqObj?.broker_fixture_id || undefined,
        }),
      });
      if (res?.inquiry) {
        markInquirySeenHandler(inquiryId, res.inquiry);
      } else {
        markInquirySeenHandler(inquiryId);
      }
      await loadPortalData();
      if (selectedVettingInquiry && selectedVettingInquiry.id === inquiryId) {
        setSelectedVettingInquiry(null);
      }
    } catch (err) {
      maritimeAlert('Error en decisión: ' + (err.message || 'Error al procesar'));
    }
  };

  const emitOwnerInquiriesSync = (inquiryId) => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('seacharter:inquiries-updated', { detail: { inquiryId } }));
      try {
        const ch = new BroadcastChannel('seacharter_inquiries_sync');
        ch.postMessage({ type: 'inquiries-updated', inquiryId, timestamp: Date.now() });
        ch.close();
      } catch (_) {}
    }
  };

  const handleUnlockContact = async (inqOrId) => {
    const inq = typeof inqOrId === 'object' && inqOrId !== null ? inqOrId : { id: inqOrId };
    const inqId = inq.id;
    const promptText = lang === 'en'
      ? "Authorize mutual direct contact? Both parties will immediately unlock full company names, email addresses, phone numbers, and fixture recap dossiers."
      : "¿Confirmar autorización de contacto directo? Ambas partes recibirán acceso inmediato a sus datos de contacto reales y expedientes de fixture.";
    if (!(await maritimeConfirm(promptText, {
      title: lang === 'en' ? 'Authorize Direct Contact' : 'Confirmar autorización de contacto',
      confirmText: lang === 'en' ? 'Authorize and Unlock' : 'Autorizar y desbloquear',
      cancelText: lang === 'en' ? 'Cancel' : 'Cancelar',
      variant: 'success'
    }))) return;

    setActionInProgressId(inqId);
    try {
      const res = await fetchJsonSafe(`/api/v1/owner/inquiries/${inqId}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'unlock_contact' }),
      });
      if (res?.success) {
        if (res?.inquiry) {
          markInquirySeenHandler(inqId, res.inquiry);
        } else {
          markInquirySeenHandler(inqId);
        }
        emitOwnerInquiriesSync(inqId);
        await loadPortalData();
        maritimeAlert(lang === 'en' ? 'Direct contact unlocked successfully! Contact details are now available.' : '¡Contacto directo desbloqueado exitosamente! Los datos ya están visibles.');
      } else {
        maritimeAlert(res?.error || 'Error al desbloquear contacto.');
      }
    } catch (err) {
      maritimeAlert('Error de conexión al desbloquear contacto: ' + (err.message || 'Error desconocido'));
    } finally {
      setActionInProgressId(null);
    }
  };


  const handleOpenRequote = (inqOrId, defaultRate) => {
    const inq = typeof inqOrId === 'object' && inqOrId !== null ? inqOrId : { id: inqOrId };
    setActiveRequoteInquiryId(inq.id);
    const existingQuote = defaultRate || inq.counterOfferRate || inq.quotedFreightRate || inq.vettingSnapshot?.ownerDecision?.quoteFreightUsd;
    setRequoteFreightRate(existingQuote ? String(existingQuote) : '');
    setRequoteNotes('');
  };

  const handleSendRequote = async (inqOrId) => {
    const inq = typeof inqOrId === 'object' && inqOrId !== null ? inqOrId : { id: inqOrId };
    const inqId = inq.id;
    const rateNum = parseFloat(requoteFreightRate);
    if (!rateNum || isNaN(rateNum) || rateNum <= 0) {
      maritimeAlert(lang === 'en' ? 'Please enter a valid freight rate greater than 0 USD.' : 'Por favor, introduce una tarifa de flete válida mayor a 0 USD.');
      return;
    }

    setActionInProgressId(inqId);
    try {
      const res = await fetchJsonSafe(`/api/v1/owner/inquiries/${inqId}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'requote_counter',
          quote_freight_usd: rateNum,
          notes: requoteNotes.trim().slice(0, 500) || 'Nueva cotización firme tras contraoferta del cargador',
        }),
      });
      if (res?.success) {
        if (res?.inquiry) {
          markInquirySeenHandler(inqId, res.inquiry);
        } else {
          markInquirySeenHandler(inqId);
        }
        setActiveRequoteInquiryId(null);
        setRequoteFreightRate('');
        setRequoteNotes('');
        emitOwnerInquiriesSync(inqId);
        await loadPortalData();
        maritimeAlert(lang === 'en' ? 'New quotation successfully sent to the charterer.' : 'Nueva cotización enviada al cargador con éxito.');
      } else {
        maritimeAlert(res?.error || 'Error al enviar nueva cotización.');
      }
    } catch (err) {
      maritimeAlert('Error de conexión al recotizar: ' + (err.message || 'Error desconocido'));
    } finally {
      setActionInProgressId(null);
    }
  };


  const handleRejectAfterResponse = async (inqOrId) => {
    const inq = typeof inqOrId === 'object' && inqOrId !== null ? inqOrId : { id: inqOrId };
    const inqId = inq.id;
    const promptText = lang === 'en'
      ? "Reject this inquiry without revealing your contact details?"
      : "¿Rechazar esta solicitud sin revelar tus datos de contacto?";
    if (!(await maritimeConfirm(promptText))) return;

    setActionInProgressId(inqId);
    try {
      const res = await fetchJsonSafe(`/api/v1/owner/inquiries/${inqId}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reject_after_response' }),
      });
      if (res?.success) {
        if (res?.inquiry) {
          markInquirySeenHandler(inqId, res.inquiry);
        } else {
          markInquirySeenHandler(inqId);
        }
        emitOwnerInquiriesSync(inqId);
        await loadPortalData();
      } else {
        maritimeAlert(res?.error || 'Error al rechazar solicitud.');
      }
    } catch (err) {
      maritimeAlert('Error al rechazar: ' + (err.message || 'Error desconocido'));
    } finally {
      setActionInProgressId(null);
    }
  };

  const handleOpenNominateVesselModal = (inq, workflow) => {
    if (!inq) return;
    markInquirySeenHandler(inq.id);

    // 1. Resuelve el buque exactamente seleccionado en el desplegable 'Buque de la Flota' de esa consulta
    const chosenPosId = selectedVesselPositions[inq.id] || inq.positionId || inq.position_id;
    let chosenVessel = null;
    if (chosenPosId) {
      chosenVessel = fleet.find((v) =>
        String(v.positionId || v.id) === String(chosenPosId) ||
        String(v.imoNumber || v.imo_number || v.imo) === String(chosenPosId) ||
        String(v.vesselName || v.vessel_name || v.name).toUpperCase() === String(chosenPosId).toUpperCase()
      );
    }
    if (!chosenVessel && inq) {
      chosenVessel = getEffectiveVesselForInquiry(inq, fleet, selectedVesselPositions);
    }
    if (!chosenVessel || Object.keys(chosenVessel).length === 0) {
      const compatList = getFleetCompatibilityList(inq.cargoProduct, inq.cargoQtyMt, fleet);
      if (compatList.length > 0) {
        const best = compatList.find((c) => c.tier <= 2) || compatList[0];
        chosenVessel = best?.vessel;
      }
    }
    if (!chosenVessel || Object.keys(chosenVessel).length === 0) {
      chosenVessel = (Array.isArray(fleet) && fleet.length > 0) ? fleet[0] : null;
    }

    const ow = workflow?.owner_proposal_json || {};
    const br = workflow?.broker_draft_json || {};
    const org = session?.organization || {};
    const user = session?.user || {};
    const snap = inq.ownerContactSnapshot || inq.owner_contact_snapshot || {};
    const meta = user.user_metadata || {};

    const v = chosenVessel || {};
    const vesselName = ow.vesselName || v.vessel_name || v.vesselName || v.name || inq.vesselSummary?.vesselName || inq.vessel?.vesselName || inq.vettingSnapshot?.ownerDecision?.vesselName || (v.vessel_name ? `M/V ${v.vessel_name}` : 'M/V TBN');
    const rawImo = v.imo_number || v.imoNumber || v.imo || inq.imoNumber || inq.imo_number || inq.vesselSummary?.vesselImo || inq.vesselSummary?.imo || inq.vessel?.imoNumber || inq.vettingSnapshot?.ownerDecision?.selectedImo || inq.vettingSnapshot?.ownerDecision?.imoNumber || '';
    const vesselImo = rawImo ? String(rawImo).trim() : '';
    const flag = ow.flag || v.flag || v.flag_country || v.flagCountry || v.flagState || inq.vesselSummary?.flag || 'Internacional';
    const dwt = ow.dwt || v.dwt || v.dwt_mt || v.deadweight || inq.vesselSummary?.dwt || inq.cargoQtyMt || '';
    const gears = ow.gears || v.gears || v.cranes || v.gear_details || inq.vesselSummary?.gears || 'Gearless';
    const vesselClass = ow.vesselClass || v.classification_society || v.class_society || v.vesselClass || 'IACS Member';

    const ownerLegalName = ow.ownerLegalName || org.name || snap.companyName || snap.company_name || meta.company_name || 'Armador Verificado';
    const ownerTaxId = ow.ownerTaxId || org.taxIdVat || org.tax_id_vat || org.vat || org.nif || snap.taxId || snap.tax_id || snap.vat || meta.vat || meta.taxId || (org.name ? 'B98765432' : '');
    const ownerAddress = ow.ownerAddress || org.fiscalAddress || org.fiscal_address || org.address || snap.fiscalAddress || snap.address || meta.address || (org.name ? 'Paseo del Muelle 12, Santander, España' : '');
    const ownerContact247 = ow.ownerContact247 || snap.email || org.contactEmail || org.contact_email || user.email || snap.phone || '';
    const piClub = ow.piClub || v.pi_club || v.piClub || org.piClub || org.pi_club || 'P&I Club IACS Conforme';
    const freightBankAccount = ow.freightBankAccount || org.freightBankAccount || org.freight_bank_account || '';

    setNominateFormData({
      vesselName,
      vesselImo,
      flag,
      dwt,
      gears,
      vesselClass,
      ownerLegalName,
      ownerTaxId,
      ownerAddress,
      ownerContact247,
      piClub,
      freightBankAccount,
      demurrageRateUsd: ow.demurrageRateUsd ?? br.demurrageRateUsd ?? 4500,
      despatchRateUsd: ow.despatchRateUsd ?? br.despatchRateUsd ?? 2250,
      riderClauses: Array.isArray(ow.riderClauses) ? ow.riderClauses.join('\n') : (ow.riderClauses || 'BIMCO War Risks (CONWARTIME 2004) clause incorporated.\nBIMCO Sanctions Clause for Voyage Charter Parties deemed incorporated.'),
      notes: ow.notes || '',
    });
    setNominateVesselModalOpen(true);
  };

  const handleSubmitNominateForm = async (e) => {
    if (e) e.preventDefault();
    if (!selectedInquiry) return;
    const currentWf = ownerWorkflowsMap[selectedInquiry.id];
    setIsSubmittingOwnerAction(true);
    try {
      const riderArr = nominateFormData.riderClauses
        ? nominateFormData.riderClauses.split('\n').map((s) => s.trim()).filter(Boolean)
        : [];
      const proposalPayload = {
        ...nominateFormData,
        riderClauses: riderArr,
      };
      const inqId = selectedInquiry.id;
      const res = await ownerSubmitFinalRecap({
        workflow_id: currentWf?.id,
        inquiry_id: inqId,
        fixture_id: selectedInquiry?.brokerFixtureId || selectedInquiry?.broker_fixture_id || currentWf?.fixture_id || undefined,
        ...proposalPayload,
        owner_proposal: proposalPayload,
        owner_proposal_json: proposalPayload,
        role: 'OWNER',
      });
      if (res?.workflow) {
        const wf = res.workflow;
        setOwnerWorkflowsMap((prev) => ({
          ...prev,
          [inqId]: wf,
          ...(wf.inquiry_id ? { [wf.inquiry_id]: wf } : {}),
          ...(wf.id ? { [wf.id]: wf } : {}),
        }));
      }
      setNominateVesselModalOpen(false);
      const isDirect = currentWf?.channel_mode === 'DIRECT' || (!selectedInquiry?.broker_fixture_id && !selectedInquiry?.brokerFixtureId && currentWf?.channel_mode !== 'BROKER');
      maritimeAlert(isDirect ? '✅ Buque nominado y Fixture Recap definitivo transmitido al Cargador.' : '✅ Buque nominado y propuesta de Fixture Final transmitida al Bróker.');
    } catch (err) {
      console.error('[OwnerPortal] Error submitting owner proposal:', err);
      maritimeAlert('❌ Error al nominar buque: ' + (err.message || 'Error desconocido'));
    } finally {
      setIsSubmittingOwnerAction(false);
    }
  };

  const handleOwnerVerifyCp = async (workflowId, approved, remarks = '') => {
    setIsSubmittingOwnerAction(true);
    try {
      const res = await partyVerifyCp({
        workflow_id: workflowId,
        party: 'OWNER',
        approved,
        remarks: remarks || undefined,
        role: 'OWNER',
      });
      if (res?.workflow && selectedInquiryId) {
        setOwnerWorkflowsMap((prev) => ({
          ...prev,
          [selectedInquiryId]: res.workflow,
        }));
      }
      if (approved) {
        maritimeAlert('✅ Conformidad con Charter Party (GENCON 94) sellada formalmente por el Armador.');
      } else {
        setOwnerCorrectionModalOpen(false);
        const currentWf = ownerWorkflowsMap[selectedInquiryId];
        const isDirect = currentWf?.channel_mode === 'DIRECT' || (!selectedInquiry?.broker_fixture_id && !selectedInquiry?.brokerFixtureId && currentWf?.channel_mode !== 'BROKER');
        maritimeAlert(isDirect ? '✏️ Observaciones de corrección transmitidas al Cargador.' : '✏️ Observaciones de corrección transmitidas al Bróker.');
      }
    } catch (err) {
      console.error('[OwnerPortal] Error verifying CP:', err);
      maritimeAlert('❌ Error al verificar Charter Party: ' + err.message);
    } finally {
      setIsSubmittingOwnerAction(false);
    }
  };

  const handleOwnerGenerateAndSendCp = async (workflowId) => {
    setIsSubmittingOwnerAction(true);
    try {
      const res = await brokerGenerateAndSendCp({
        workflow_id: workflowId,
        send_for_verification: true,
        role: 'OWNER',
      });
      if (res?.workflow && selectedInquiryId) {
        setOwnerWorkflowsMap((prev) => ({
          ...prev,
          [selectedInquiryId]: res.workflow,
          ...(res.workflow.inquiry_id ? { [res.workflow.inquiry_id]: res.workflow } : {}),
          ...(res.workflow.id ? { [res.workflow.id]: res.workflow } : {}),
        }));
      }
      maritimeAlert('✅ Borrador oficial de Charter Party GENCON 94 generado y transmitido al Cargador para verificación.');
    } catch (err) {
      console.error('[OwnerPortal] Error generating CP in direct channel:', err);
      maritimeAlert('❌ Error al generar Charter Party: ' + (err.message || 'Error desconocido'));
    } finally {
      setIsSubmittingOwnerAction(false);
    }
  };

  const handleOwnerIssueFinalCp = async (workflowId) => {
    setIsSubmittingOwnerAction(true);
    try {
      const res = await brokerIssueFinalCp({
        workflow_id: workflowId,
        role: 'OWNER',
      });
      if (res?.workflow && selectedInquiryId) {
        setOwnerWorkflowsMap((prev) => ({
          ...prev,
          [selectedInquiryId]: res.workflow,
          ...(res.workflow.inquiry_id ? { [res.workflow.inquiry_id]: res.workflow } : {}),
          ...(res.workflow.id ? { [res.workflow.id]: res.workflow } : {}),
        }));
      }
      maritimeAlert('✅ Charter Party Definitiva formalizada y sellada digitalmente. Operación cerrada.');
    } catch (err) {
      console.error('[OwnerPortal] Error issuing final CP in direct channel:', err);
      maritimeAlert('❌ Error al emitir Charter Party definitiva: ' + (err.message || 'Error desconocido'));
    } finally {
      setIsSubmittingOwnerAction(false);
    }
  };

  const handleDispatchEmailOwner = async (workflowId) => {
    try {
      const res = await dispatchWorkflowEmail({
        workflow_id: workflowId,
        target_role: 'OWNER',
      });
      if (res?.sentViaServer) {
        maritimeAlert('📧 Copia formal de la Charter Party enviada a tu email registrado (con PDF adjunto).');
      } else {
        const currentWorkflow = Object.values(ownerWorkflowsMap).find((w) => w?.id === workflowId);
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
      console.error('[OwnerPortal] Error dispatching email:', err);
      maritimeAlert('Error al enviar email: ' + err.message);
    }
  };

  const buildOwnerFixtureRecapText = (inq) => {
    const isEn = lang === 'en';
    const chartSnap = inq.chartererContactSnapshot || {};
    const vessel = inq.vessel?.vesselName || inq.vessel?.dwtRangeLabel || (isEn ? 'Nominated Commercial Vessel' : 'Buque Comercial Designado');
    const freightVal = inq.quotedFreightRate != null
      ? inq.quotedFreightRate
      : (inq.vettingSnapshot?.ownerDecision?.quoteFreightUsd != null
        ? inq.vettingSnapshot.ownerDecision.quoteFreightUsd
        : (inq.counterOfferRate || (isEn ? 'Agreed Freight' : 'Flete Acordado')));
    if (isEn) {
      return `[SeaCharter Core PRO] FIXTURE RECAP / FIXTURE CONFIRMATION
--------------------------------------------------
Vessel: ${vessel} (IMO: ${inq.vessel?.imoNumber || 'N/A'})
Owner: ${session?.organization?.name || 'Armador pendiente de asignar'}
Charterer / Shipper: ${chartSnap.companyName || inq.chartererName}
Charterer Contact: ${chartSnap.contactName || 'N/A'} | ${chartSnap.email || 'N/A'} | ${chartSnap.phone || 'N/A'}
Cargo: ${inq.cargoProduct} (${Number(inq.cargoQtyMt).toLocaleString()} MT)
Route: ${inq.polName} ➔ ${inq.podName}
Agreed Freight: $${freightVal} USD/MT (${inq.freightTerms || 'FIOST'})
Laycan: ${inq.laycanStart || 'Prompt'} to ${inq.laycanEnd || 'Open'}
Loading Rate (POL): ${Number(inq.loadRateMtDay || 1500).toLocaleString()} MT/d (${inq.loadLaytimeTerms || 'SHINC'})
Discharge Rate (POD): ${Number(inq.dischargeRateMtDay || 2000).toLocaleString()} MT/d (${inq.dischargeLaytimeTerms || 'SHINC'})
Terms: Subject to stem / Recap confirmation
Issue Date: ${new Date().toISOString().slice(0, 10)}
--------------------------------------------------`;
    }
    return `[SeaCharter Core PRO] FIXTURE RECAP / CONFIRMACIÓN DE OPERACIÓN
--------------------------------------------------
Buque: ${vessel} (IMO: ${inq.vessel?.imoNumber || 'N/D'})
Armador: ${session?.organization?.name || 'Armador pendiente de asignar'}
Cargador / Fletador: ${chartSnap.companyName || inq.chartererName}
Contacto Fletador: ${chartSnap.contactName || 'N/D'} | ${chartSnap.email || 'N/D'} | ${chartSnap.phone || 'N/D'}
Mercancía: ${inq.cargoProduct} (${Number(inq.cargoQtyMt).toLocaleString()} MT)
Ruta: ${inq.polName} ➔ ${inq.podName}
Flete Acordado: $${freightVal} USD/MT (${inq.freightTerms || 'FIOST'})
Laycan: ${inq.laycanStart || 'Inmediato'} a ${inq.laycanEnd || 'Abierto'}
Ritmo Carga (POL): ${Number(inq.loadRateMtDay || 1500).toLocaleString()} MT/d (${inq.loadLaytimeTerms || 'SHINC'})
Ritmo Descarga (POD): ${Number(inq.dischargeRateMtDay || 2000).toLocaleString()} MT/d (${inq.dischargeLaytimeTerms || 'SHINC'})
Condición: Subject to stem / Recap confirmation
Fecha de Emisión: ${new Date().toISOString().slice(0, 10)}
--------------------------------------------------`;
  };

  const handleCopyChartererDetails = (inq) => {
    if (inq?.id) {
      markInquirySeenHandler(inq.id);
    }
    const text = buildOwnerFixtureRecapText(inq);
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text);
      setCopiedChartererId(inq.id);
      setTimeout(() => setCopiedChartererId(null), 2500);
    }
  };

  // Live Trust sync with DataBridge Zero-Leak endpoint
  const handleSyncLiveTrust = async (inquiryId) => {
    if (!inquiryId) return;
    setIsSyncingLiveTrust(true);
    setSyncNotice('');
    try {
      const res = await fetchJsonSafe(`/api/v1/owner/inquiries/${inquiryId}/trust`);
      if (res?.success && res.synced && res.trust) {
        const trust = res.trust;
        setSyncNotice('');
        setSelectedVettingInquiry((prev) => {
          if (!prev || prev.id !== inquiryId) return prev;
          return {
            ...prev,
            chartererName: trust.legal_name || prev.chartererName,
            countryCode: trust.country_code || prev.countryCode,
            kycLevel: trust.kyc_level,
            kycStatus: trust.kyc_status,
            kycValidUntil: trust.valid_until,
            vettingSnapshot: {
              ...(prev.vettingSnapshot || {}),
              source: 'DATABRIDGE_KYC_5_PILLARS',
              syncedAt: new Date().toISOString(),
              chartererName: trust.legal_name || prev.chartererName,
              countryCode: trust.country_code || prev.countryCode,
              incorporationDate: trust.incorporation_date,
              validUntil: trust.valid_until,
              isVerifiedEntity: trust.is_verified_entity,
              sanctionsStatus: trust.sanctions_status,
              riskScore: trust.risk_score,
              riskLevel: trust.risk_level,
              commercialVerdict: trust.commercial_verdict,
              verifiedBadges: trust.verified_badges || [],
            },
          };
        });

        setInquiries((prevList) =>
          prevList.map((item) => {
            if (item.id !== inquiryId) return item;
            return {
              ...item,
              chartererName: trust.legal_name || item.chartererName,
              countryCode: trust.country_code || item.countryCode,
              kycLevel: trust.kyc_level,
              kycStatus: trust.kyc_status,
              kycValidUntil: trust.valid_until,
              vettingSnapshot: {
                ...(item.vettingSnapshot || {}),
                source: 'DATABRIDGE_KYC_5_PILLARS',
                syncedAt: new Date().toISOString(),
                chartererName: trust.legal_name || item.chartererName,
                countryCode: trust.country_code || item.countryCode,
                incorporationDate: trust.incorporation_date,
                validUntil: trust.valid_until,
                isVerifiedEntity: trust.is_verified_entity,
                sanctionsStatus: trust.sanctions_status,
                riskScore: trust.risk_score,
                riskLevel: trust.risk_level,
                commercialVerdict: trust.commercial_verdict,
                verifiedBadges: trust.verified_badges || [],
              },
            };
          })
        );
      } else if (res?.success && res.synced === false) {
        setSyncNotice('Esta empresa aún no dispone de expediente en la Bóveda KYC de DataBridge');
      }
    } catch (err) {
      console.warn('[OwnerPortal] Error al sincronizar Vetting Live DataBridge:', err);
      setSyncNotice('No se pudo sincronizar con DataBridge en este momento');
    } finally {
      setIsSyncingLiveTrust(false);
    }
  };

  const [isDownloadingOwnerMandate, setIsDownloadingOwnerMandate] = useState(false);

  const handleDownloadOwnerMandate = async (inq) => {
    if (!inq?.id) return;
    setIsDownloadingOwnerMandate(true);
    try {
      const res = await fetch(`/api/v1/owner/inquiries/${inq.id}/proof`, {
        headers: { Accept: 'application/json', 'x-role': 'OWNER' },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.dataUrl) {
        throw new Error(data?.error || tPortal('No se pudo obtener el documento de mandato original.', lang));
      }
      const a = document.createElement('a');
      a.href = data.dataUrl;
      a.download = data.fileName || 'Mandato_Verificado.pdf';
      a.target = '_blank';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      console.error('[OwnerPortal] Error downloading mandate proof:', err);
      notifyError(err.message || tPortal('Error al descargar mandato original', lang), tPortal('Error de descarga', lang));
    } finally {
      setIsDownloadingOwnerMandate(false);
    }
  };

  const handleKycCreated = async () => {
    setShowKycOnboardingModal(false);
    try {
      const inqData = await fetchJsonSafe('/api/v1/owner/inquiries');
      if (inqData?.inquiries) {
        setInquiries(inqData.inquiries);
      }
    } catch (err) {
      console.warn('[OwnerPortal] Error al recargar consultas tras alta KYC:', err);
    }
  };

  // Normalizes port text by stripping country names in parentheses e.g. "Tema (Ghana)" -> "Tema"
  const cleanPortName = (p) => String(p || '').replace(/\s*\([^)]*\)/g, '').trim();

  // Remove NLP warning and styles if present
  const removePortWarning = (inputId) => {
    if (typeof document === 'undefined') return;
    const warning = document.getElementById(`${inputId}-nlp-port-warning`);
    if (warning) warning.remove();
    const input = document.getElementById(inputId);
    if (input) {
      input.classList.remove('border-amber-400', 'bg-amber-50');
      input.removeAttribute('aria-invalid');
    }
  };

  // Check if cargo commodity is liquid
  const isLiquidCargo = (productName) => {
    if (!productName) return false;
    const p = String(productName).toLowerCase();
    const pattern = /\b(crude?|crudo|petr[oó]leo|petroleum|gasoline|gasolina|gasoil|diesel|fuel|lubricant|chemicals?|acids?|biofuel|bitumen|asphalt|asfalto|naphtha|nafta|gas|lng|lpg|condensate|sludge|bunkers?|cpp|dpp|liquids?|l[ií]quidos?|hidrocarburos?|qu[ií]mic[ao]s?|metanol|ethanol)\b|\boil\b/i;
    return pattern.test(p);
  };

  const parseDwtFromLabel = (dwtLabel) => {
    if (!dwtLabel) return 0;
    const matchK = String(dwtLabel).match(/(\d+(?:\.\d+)?)\s*k/i);
    if (matchK) return parseFloat(matchK[1]) * 1000;
    const matchNum = String(dwtLabel).match(/(\d[\d,\.]+)\s*(?:mt|dwt)/i);
    if (matchNum) return parseFloat(matchNum[1].replace(/,/g, ''));
    return 0;
  };

  const isVesselTypeCompatible = (cargoIsLiquid, vesselType, dwtLabel = '', notes = '') => {
    const combined = `${vesselType || ''} ${dwtLabel || ''} ${notes || ''}`.toLowerCase();
    const isTanker = /tanker|chemical|oil|bunker|crude|cpp|dpp/i.test(combined);
    const isBulkerOrGeneral = /bulk|general cargo|mini-bulker|mini bulker|multipurpose|mpp|cement|coaster|box hold/i.test(combined);

    if (cargoIsLiquid) {
      if (!isTanker && isBulkerOrGeneral) {
        return { compatible: false, reason: 'Buque de carga seca no apto para graneles líquidos o químicos' };
      }
      return { compatible: true };
    } else {
      if (isTanker) {
        return { compatible: false, reason: 'Tanker no apto para carga seca' };
      }
      return { compatible: true };
    }
  };

  const getFleetCompatibilityList = (cargoProduct, cargoQtyMt, fleetList = []) => {
    const isLiquid = isLiquidCargo(cargoProduct);
    const qty = Number(cargoQtyMt) || 0;

    return fleetList.map((v) => {
      const vDwt = Number(v.dwt) || parseDwtFromLabel(v.dwtRangeLabel) || 0;
      const vType = v.vesselType || 'Bulk Carrier';
      const typeCompat = isVesselTypeCompatible(isLiquid, vType, v.dwtRangeLabel, v.notes);
      const requiredDwt = qty * 1.05;
      const hasSufficientDwt = vDwt > 0 ? (vDwt >= requiredDwt || vDwt >= qty) : true;
      const isOpen = (v.commercialStatus === 'OPEN' || v.statusCategory === 'OPEN');

      let tier = 3;
      let statusBadge = 'INCOMPATIBLE';
      let badgeColor = 'rose';
      let label = 'Incompatible';
      let reason = '';

      if (!typeCompat.compatible) {
        reason = typeCompat.reason || (isLiquid ? 'No apto para carga líquida' : 'Tanker no apto para carga seca');
        label = `Incompatible (${reason})`;
      } else if (!hasSufficientDwt) {
        reason = `DWT insuficiente (${vDwt ? vDwt.toLocaleString() + ' MT' : 'N/D'} < ${Math.round(requiredDwt).toLocaleString()} MT)`;
        label = 'Incompatible (DWT insuficiente)';
      } else if (isOpen) {
        tier = 1;
        statusBadge = 'COMPATIBLE';
        badgeColor = 'emerald';
        label = 'Compatible';
      } else {
        tier = 2;
        statusBadge = 'COMPATIBLE_OPERATIONAL';
        badgeColor = 'amber';
        label = `Compatible · En operativa (${v.openPort || 'Puerto N/D'}, ${v.openDate || 'Fecha N/D'})`;
      }

      return {
        vessel: v,
        positionId: v.positionId || v.id,
        imoNumber: v.imoNumber,
        vesselName: v.vesselName,
        openPort: v.openPort,
        openDate: v.openDate,
        dwt: vDwt,
        vesselType: vType,
        commercialStatus: v.commercialStatus,
        statusCategory: v.statusCategory,
        tier,
        statusBadge,
        badgeColor,
        label,
        reason,
      };
    }).sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (a.tier <= 2 && a.dwt > 0 && b.dwt > 0) return a.dwt - b.dwt;
      return 0;
    });
  };

  const getEffectiveVesselForInquiry = (inq, fleetList = fleet, selectedPositions = selectedVesselPositions) => {
    if (!inq) return {};
    const chosenPosId = selectedPositions[inq.id];
    if (chosenPosId) {
      const found = fleetList.find((v) => String(v.positionId || v.id) === String(chosenPosId) || String(v.imoNumber) === String(chosenPosId));
      if (found) return found;
    }
    const compatList = getFleetCompatibilityList(inq.cargoProduct, inq.cargoQtyMt, fleetList);
    if (compatList.length > 0) {
      const existingInFleet = fleetList.find((v) => String(v.positionId || v.id) === String(inq.positionId) || (inq.vessel?.imoNumber && String(v.imoNumber) === String(inq.vessel.imoNumber)));
      if (existingInFleet) {
        const match = compatList.find((c) => c.vessel === existingInFleet);
        if (match && match.tier <= 2) {
          return existingInFleet;
        }
      }
      const best = compatList.find((c) => c.tier === 1) || compatList.find((c) => c.tier === 2) || compatList[0];
      if (best) return best.vessel;
    }
    return inq.vessel || {};
  };

  const applyVesselToTechnicalState = (selectedVessel, inq) => {
    if (!selectedVessel || typeof window === 'undefined') return;
    const vDwt = Number(selectedVessel.dwt) || parseDwtFromLabel(selectedVessel.dwtRangeLabel) || 0;
    if (!window.State) window.State = {};
    if (vDwt > 0) {
      window.State.dwt = vDwt;
      const dwtEl = document.getElementById('vessel-dwt');
      if (dwtEl) {
        dwtEl.value = String(vDwt);
        dwtEl.dispatchEvent(new Event('input', { bubbles: true }));
        dwtEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    if (inq?.cargoQtyMt) {
      window.State.cargo = Number(inq.cargoQtyMt);
      const cargoEl = document.getElementById('cargo-qty');
      if (cargoEl) {
        cargoEl.value = String(inq.cargoQtyMt);
        cargoEl.dispatchEvent(new Event('input', { bubbles: true }));
        cargoEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    if (selectedVessel.vesselName) {
      window.State.vessel = selectedVessel.vesselName;
      const nameEl = document.getElementById('nombre-buque-calculadora') || document.getElementById('vessel-name');
      if (nameEl) {
        nameEl.value = selectedVessel.vesselName;
        nameEl.dispatchEvent(new Event('input', { bubbles: true }));
        nameEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    if (selectedVessel.imoNumber) {
      window.State.imo = selectedVessel.imoNumber;
      const imoEl = document.getElementById('vessel-identity-imo');
      if (imoEl) {
        imoEl.value = String(selectedVessel.imoNumber);
        imoEl.dispatchEvent(new Event('input', { bubbles: true }));
        imoEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    if (selectedVessel.openPort) {
      window.State.portBallast = selectedVessel.openPort;
      const ballastEl = document.getElementById('port-ballast');
      if (ballastEl) {
        ballastEl.value = selectedVessel.openPort;
        ballastEl.dispatchEvent(new Event('input', { bubbles: true }));
        ballastEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    if (typeof window.n0 === 'function') {
      try {
        window.n0();
      } catch (_) {}
    }
  };

  // Hydrate technical calculator state (window.State and DOM inputs)
  const hydrateCalculatorInputs = (inq, explicitVessel = null) => {
    if (typeof window === 'undefined' || !inq) return;
    const vessel = explicitVessel || getEffectiveVesselForInquiry(inq, fleet, selectedVesselPositions);
    const vetting = inq.vettingSnapshot || {};
    const loadRate = Number(inq.loadRateMtDay || inq.loadRate || inq.loadingRate || vetting.loadRate || vetting.loadingRate || vetting.loading_rate || 1500);
    const dischargeRate = Number(inq.dischargeRateMtDay || inq.dischargeRate || inq.dischRate || vetting.dischargeRate || vetting.dischRate || vetting.discharge_rate || 2000);

    const polClean = cleanPortName(inq.polName);
    const podClean = cleanPortName(inq.podName);
    const ballastClean = cleanPortName(vessel.openPort || inq.polName);

    // Active session vessel registration for Cerebro.ia and technical modules
    if (vessel.imoNumber) {
      window.__ACTIVE_SESSION_VESSEL__ = {
        imo: String(vessel.imoNumber).replace(/\D/g, ''),
        imoNumber: vessel.imoNumber,
        vesselName: vessel.vesselName || `M/V IMO ${vessel.imoNumber}`,
        openPort: vessel.openPort || '',
        openDate: vessel.openDate || '',
        source: 'OwnerPortal'
      };
    }

    if (!window.State) window.State = {};
    window.State.pol = polClean || inq.polName || '';
    window.State.pod = podClean || inq.podName || '';
    window.State.portBallast = ballastClean || '';
    window.State.cargo = Number(inq.cargoQtyMt) || 0;
    window.State.cargoQty = Number(inq.cargoQtyMt) || 0;
    window.State.cargoVolume = Number(inq.cargoQtyMt) || 0;
    window.State.cargoProduct = inq.cargoProduct || '';
    window.State.cargoType = inq.cargoProduct || '';
    window.State.vessel = vessel.vesselName || `M/V IMO ${vessel.imoNumber || ''}`;
    window.State.imo = vessel.imoNumber || '';
    const vDwt = Number(vessel.dwt) || parseDwtFromLabel(vessel.dwtRangeLabel) || 0;
    if (vDwt > 0) {
      window.State.dwt = vDwt;
    }
    window.State.loadRate = loadRate;
    window.State.ratePOL = loadRate;
    window.State.dischargeRate = dischargeRate;
    window.State.dischRate = dischargeRate;
    window.State.ratePOD = dischargeRate;
    if (inq.laycanStart) window.State.laydays = inq.laycanStart;
    if (inq.laycanEnd) window.State.cancelling = inq.laycanEnd;

    const setDomVal = (id, val) => {
      const el = document.getElementById(id);
      if (el && val !== undefined && val !== null) {
        el.value = String(val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };
    setDomVal('port-pol', polClean || inq.polName);
    setDomVal('port-pod', podClean || inq.podName);
    setDomVal('port-ballast', ballastClean);
    setDomVal('cargo-qty', inq.cargoQtyMt);
    setDomVal('cargo-product', inq.cargoProduct);
    setDomVal('cargo-name', inq.cargoProduct);
    setDomVal('rate-load', loadRate);
    setDomVal('rate-disch', dischargeRate);
    if (vDwt > 0) setDomVal('vessel-dwt', vDwt);
    if (vessel.imoNumber) setDomVal('vessel-identity-imo', vessel.imoNumber);
    if (vessel.vesselName) setDomVal('nombre-buque-calculadora', vessel.vesselName);

    removePortWarning('port-ballast');
    removePortWarning('port-pol');
    removePortWarning('port-pod');

    if (typeof window.injectVoyageScenario === 'function') {
      try {
        window.injectVoyageScenario({
          pol: polClean || inq.polName,
          pod: podClean || inq.podName,
          cargo_qty: Number(inq.cargoQtyMt),
          cargo_product: inq.cargoProduct,
          laydays: inq.laycanStart,
          cancelling: inq.laycanEnd,
          ratePOL: loadRate,
          ratePOD: dischargeRate,
          vessel: vessel.vesselName,
          imo: vessel.imoNumber,
        }, { deferFinalActions: true });
      } catch (e) {
        console.warn('[OwnerPortal] injectVoyageScenario warning:', e);
      }
    }

    if (typeof window.recalcularDiasPuerto === 'function') {
      window.recalcularDiasPuerto();
    }
    if (typeof window.runEngine === 'function') {
      window.runEngine();
    }
  };

  // Calculate inquiry with Cerebro.ia ➔ DataBridge (cerebro-ia.js)
  const handleCalculateWithCerebro = async (inq) => {
    if (!inq || calculatingInquiryId) return;
    setCalculatingInquiryId(inq.id);
    setCalculationError('');
    setErrorMsg('');

    const abortController = new AbortController();
    let timeoutTimer = null;

    // Timeout ampliado de 10.000 ms (TIMEOUT_10S / 10000 ms) a 28.000 ms para viaje completo + lastre + IA
    const CEREBRO_TIMEOUT_MS = 28000;
    const timeoutPromise = new Promise((_, reject) => {
      timeoutTimer = setTimeout(() => {
        try { abortController.abort(); } catch (_) {}
        reject(new Error('TIMEOUT_28S'));
      }, CEREBRO_TIMEOUT_MS);
    });

    const calculationTask = async () => {
      const vessel = getEffectiveVesselForInquiry(inq, fleet, selectedVesselPositions);
      applyVesselToTechnicalState(vessel, inq);
      const vetting = inq.vettingSnapshot || {};
      const loadRate = Number(inq.loadRateMtDay || inq.loadRate || inq.loadingRate || vetting.loadRate || vetting.loadingRate || vetting.loading_rate || 1500);
      const dischargeRate = Number(inq.dischargeRateMtDay || inq.dischargeRate || inq.dischRate || vetting.dischargeRate || vetting.dischRate || vetting.discharge_rate || 2000);
      const loadLaytimeTerms = inq.loadLaytimeTerms || 'SHINC';
      const dischargeLaytimeTerms = inq.dischargeLaytimeTerms || 'SHINC';
      const freightTerms = inq.freightTerms || 'FIOST';

      // 1. Reset residual results from previous calculations in window.State & DOM
      if (typeof window !== 'undefined' && window.State) {
        window.State.distBallast = 0;
        window.State.distLaden = 0;
        window.State.totalMiles = 0;
        window.State.seaDays = 0;
        window.State.portDays = 0;
        window.State.totalDays = 0;
        window.State.costBunkers = 0;
        window.State.costPda = 0;
        window.State.costTotal = 0;
        window.State.tceOwner = 0;
        window.State.tceOwnerTotal = 0;
        window.State.freightSell = 0;
        window.State.sugOwner = 0;
        window.State.breakEven = 0;
        window.State.netProfitOwner = 0;
        window.State.demurrage = 0;
        window.State.demurrageExposure = null;
        window.State.routeGeometry = null;
      }

      // 2. Hydrate technical calculator state and inputs
      hydrateCalculatorInputs(inq, vessel);

      // Disparar automáticamente la carga completa del buque por IMO (igual que pulsar Enter en #vessel-identity-imo)
      const targetImo = String(vessel.imoNumber || inq.imoNumber || inq.vessel?.imoNumber || '').replace(/\D/g, '');
      if (targetImo && /^\d{7}$/.test(targetImo)) {
        const imoInput = typeof document !== 'undefined' ? document.getElementById('vessel-identity-imo') : null;
        if (imoInput) {
          imoInput.value = targetImo;
          imoInput.dispatchEvent(new Event('input', { bubbles: true }));
          imoInput.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (typeof window !== 'undefined' && typeof window.fetchVesselByImo === 'function') {
          try {
            await window.fetchVesselByImo(targetImo);
          } catch (imoErr) {
            console.warn('[OwnerPortal] Error al buscar buque por IMO:', imoErr);
          }
        } else if (imoInput) {
          imoInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          imoInput.blur();
        }
      }
      if (vessel.dwt && typeof window !== 'undefined') {
        const dwtVal = Number(vessel.dwt);
        if (dwtVal > 0) {
          if (!window.State?.dwt) window.State = { ...window.State, dwt: dwtVal };
          const dwtEl = document.getElementById('vessel-dwt');
          if (dwtEl && (!dwtEl.value || Number(dwtEl.value) <= 0)) {
            dwtEl.value = String(dwtVal);
          }
        }
      }

      // 3. Resolve and validate WPI ports from catalog
      const polClean = cleanPortName(inq.polName);
      const podClean = cleanPortName(inq.podName);
      const ballastClean = cleanPortName(vessel.openPort || inq.polName);

      if (typeof window !== 'undefined' && typeof window.selectFirstWpiAutocompleteMatch === 'function') {
        try {
          if (ballastClean) await window.selectFirstWpiAutocompleteMatch('port-ballast', ballastClean);
          if (polClean) await window.selectFirstWpiAutocompleteMatch('port-pol', polClean);
          if (podClean) await window.selectFirstWpiAutocompleteMatch('port-pod', podClean);
        } catch (wpiErr) {
          console.warn('[OwnerPortal] Error al resolver autocompletado WPI:', wpiErr);
        }
      }
      removePortWarning('port-ballast');
      removePortWarning('port-pol');
      removePortWarning('port-pod');

      // Construct structured and textual query for Cerebro.ia
      const vesselLabel = vessel.vesselName || `Buque IMO ${vessel.imoNumber || 'N/A'}`;
      let promptText = `Transportar ${Number(inq.cargoQtyMt || 0).toLocaleString('en-US')} MT de ${inq.cargoProduct || 'Carga General'} desde ${polClean || inq.polName} hasta ${podClean || inq.podName}`;
      if (vessel.vesselName || vessel.imoNumber) {
        promptText += ` con buque ${vesselLabel}`;
        if (vessel.imoNumber) promptText += ` (IMO ${vessel.imoNumber})`;
      }
      if (ballastClean) {
        promptText += ` abierto en ${ballastClean}${vessel.openDate ? ` el ${vessel.openDate}` : ''}`;
      }
      if (inq.laycanStart || inq.laycanEnd) {
        promptText += `. Laycan: ${inq.laycanStart || 'Inmediato'} a ${inq.laycanEnd || 'Abierto'}`;
      }
      promptText += `. Condiciones ${freightTerms}, Ritmo POL ${loadRate.toLocaleString('en-US')} MT/día ${loadLaytimeTerms}, Ritmo POD ${dischargeRate.toLocaleString('en-US')} MT/día ${dischargeLaytimeTerms}. Cotizar viaje para armador, calcular flete sugerido USD/MT, TCE diario, costes bunker y PDA, plancha laytime, demoras y cláusulas protectoras.`;

      const requestPayload = {
        mensaje: promptText,
        UserContext: promptText,
        activeVessel: {
          imo: String(vessel.imoNumber || '').replace(/\D/g, ''),
          imoNumber: vessel.imoNumber,
          vesselName: vessel.vesselName,
          openPort: ballastClean,
          openDate: vessel.openDate,
          source: 'OwnerPortal'
        },
        sessionVessel: {
          imo: String(vessel.imoNumber || '').replace(/\D/g, ''),
          imoNumber: vessel.imoNumber,
          vesselName: vessel.vesselName,
          openPort: ballastClean,
          openDate: vessel.openDate,
          source: 'OwnerPortal'
        },
        CalculationData: {
          route: {
            pol: polClean || inq.polName,
            pod: podClean || inq.podName,
            ballastPort: ballastClean,
            laycanStart: inq.laycanStart,
            laycanEnd: inq.laycanEnd
          },
          cargo: {
            tonnes: Number(inq.cargoQtyMt),
            type: inq.cargoProduct
          },
          operations: {
            loadingRateTonnesDay: loadRate,
            dischargeRateTonnesDay: dischargeRate,
            loadLaytimeTerms,
            dischargeLaytimeTerms,
            freightTerms
          }
        },
        contexto: {
          pol: polClean || inq.polName,
          pod: podClean || inq.podName,
          cargoQty: Number(inq.cargoQtyMt),
          cargoProduct: inq.cargoProduct,
          commodity: inq.cargoProduct,
          imo: vessel.imoNumber,
          vesselName: vessel.vesselName,
          openPort: ballastClean,
          openDate: vessel.openDate,
          loadRate,
          dischargeRate,
          loadLaytimeTerms,
          dischargeLaytimeTerms,
          freightTerms,
          laycanStart: inq.laycanStart,
          laycanEnd: inq.laycanEnd,
          inquiryId: inq.id
        },
        contexto_ui: {
          pol: polClean || inq.polName,
          pod: podClean || inq.podName,
          cargoQty: Number(inq.cargoQtyMt),
          commodity: inq.cargoProduct,
          loadRate,
          dischargeRate,
          loadLaytimeTerms,
          dischargeLaytimeTerms,
          freightTerms,
          allInRateGross: 0
        },
        uiLanguage: 'es-ES'
      };

      // TAREA 1: Desbloqueo de audio en el gesto del usuario
      try {
        if (typeof window !== 'undefined' && typeof window.desbloquearAudioProactivoMadre === 'function') {
          window.desbloquearAudioProactivoMadre();
        }
      } catch (_) {}

      // Prioritize local proxy /.netlify/functions/cerebro-ia (same origin = 0 CORS errors in previews or domains)
      const remoteDataBridgeOrigin = (typeof window !== 'undefined' && (window.DATA_BRIDGE_API_URL || window.SeaCharterDataBridgeAIEndpoint))
        || (typeof import.meta !== 'undefined' && import.meta.env && (import.meta.env.VITE_DATA_BRIDGE_API_URL || import.meta.env.DATA_BRIDGE_API_URL))
        || 'https://calm-shortbread-55bcfc.netlify.app';

      const directDataBridgeUrl = String(remoteDataBridgeOrigin).trim().replace(/\/+$/, '').endsWith('cerebro-ia')
        ? String(remoteDataBridgeOrigin).trim()
        : `${String(remoteDataBridgeOrigin).trim().replace(/\/+$/, '')}/.netlify/functions/cerebro-ia`;

      let cerebroData = null;
      let proxyErrorMessage = '';

      // 1. Primario: llamada al proxy local /.netlify/functions/cerebro-ia (mismo origen, 0 errores CORS con timeout)
      try {
        const proxyRes = await fetch('/.netlify/functions/cerebro-ia', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
          },
          body: JSON.stringify(requestPayload),
          signal: abortController.signal,
        });

        const rawText = await proxyRes.text().catch(() => '');
        let parsedProxyData = null;
        if (rawText && rawText.trim()) {
          try {
            parsedProxyData = JSON.parse(rawText);
          } catch (jsonErr) {
            console.warn('[OwnerPortal] Respuesta de proxy local no es JSON válido:', rawText.slice(0, 100));
          }
        }

        if (proxyRes.ok && parsedProxyData && parsedProxyData.ok !== false && parsedProxyData.success !== false) {
          cerebroData = parsedProxyData;
        } else if (parsedProxyData && (parsedProxyData.payload || parsedProxyData.fleteUnitario || parsedProxyData.freightUsdMt)) {
          cerebroData = parsedProxyData;
        } else {
          proxyErrorMessage = parsedProxyData?.error || parsedProxyData?.details || (rawText ? rawText.slice(0, 120) : `HTTP ${proxyRes.status}`);
          throw new Error(`Proxy cerebro-ia HTTP ${proxyRes.status}: ${proxyErrorMessage}`);
        }
      } catch (proxyErr) {
        if (abortController.signal.aborted) {
          throw proxyErr;
        }
        proxyErrorMessage = proxyErr?.message || 'Proxy local cerebro-ia no disponible';
        console.warn(`[OwnerPortal] Proxy local no disponible (${proxyErrorMessage}). Se continuará con el cálculo técnico local sin disparar llamadas CORS.`);
      }

      // Si el proxy de Cerebro.ia no devolvió datos, se informa con un aviso suave sin bloquear la operativa
      if (!cerebroData) {
        const fallbackNotice = tPortal('Nota: Cerebro.ia no respondió, pero el viaje fue calculado con el motor técnico de precisión local. Puedes revisarlo en "Ver en Calculadora (Modo Técnico)".', lang);
        setCalculationError(fallbackNotice);
      }

      // Execute actionable AI action if returned by Cerebro.ia
      const actionToExecute = cerebroData?.action || cerebroData?.data?.action;
      if (actionToExecute && typeof window !== 'undefined' && typeof window.executeActionableAiAction === 'function') {
        try {
          await window.executeActionableAiAction(actionToExecute);
        } catch (actErr) {
          console.warn('[OwnerPortal] Error al ejecutar executeActionableAiAction:', actErr);
        }
      }

      // 4. Calculate real nautical distances and sea days
      if (typeof window !== 'undefined') {
        if (typeof window.calculateVoyageRouteService === 'function' && !abortController.signal.aborted) {
          try {
            const routeResult = await window.calculateVoyageRouteService({
              portBallast: ballastClean,
              pol: polClean || inq.polName,
              pod: podClean || inq.podName,
              geocode: true
            });
            if (routeResult) {
              const applyFn = typeof window.applyRouteServiceResult === 'function' ? window.applyRouteServiceResult : null;
              if (applyFn) {
                applyFn(routeResult);
              } else {
                // Apply directly to inputs and State
                const setInputValue = (id, val) => {
                  const el = document.getElementById(id);
                  if (el && val !== undefined && val !== null) {
                    el.value = String(val);
                    el.dispatchEvent(new Event('input', { bubbles: true }));
                    el.dispatchEvent(new Event('change', { bubbles: true }));
                  }
                };
                setInputValue('dist-ballast', routeResult.distBallast || 0);
                setInputValue('dist-laden', routeResult.distLaden || 0);
                setInputValue('dist-total', routeResult.totalMiles || 0);
                if (window.State) {
                  window.State.distBallast = routeResult.distBallast || 0;
                  window.State.distLaden = routeResult.distLaden || 0;
                  window.State.totalMiles = routeResult.totalMiles || 0;
                  window.State.routeGeometry = routeResult;
                }
              }
            }
          } catch (routeErr) {
            console.warn('[OwnerPortal] calculateVoyageRouteService error:', routeErr);
          }
        }

        // Clean any remaining warning and recompute days and costs
        removePortWarning('port-ballast');
        removePortWarning('port-pol');
        removePortWarning('port-pod');

        // Secuencia sincronizada de cálculo:
        // 1) Recálculo inicial de días de puerto y corrida del motor base
        if (typeof window.recalcularDiasPuerto === 'function') window.recalcularDiasPuerto();
        if (typeof window.runEngine === 'function') window.runEngine();

        // 2) Aplicación automática de tarifas en Negociación Comercial (FLETE COMPRA ARMADOR y FLETE VENTA FLETADOR)
        const btnOwnerFreight = document.getElementById('btn-calc-owner-freight');
        if (btnOwnerFreight && typeof btnOwnerFreight.click === 'function') {
          btnOwnerFreight.click();
        } else if (typeof window.handleFreightMasterTrigger === 'function') {
          window.handleFreightMasterTrigger('owner');
        } else if (typeof window.useAlgorithmicFreight === 'function') {
          window.useAlgorithmicFreight('owner');
        }

        const btnCharterFreight = document.getElementById('btn-calc-charter-freight');
        if (btnCharterFreight && typeof btnCharterFreight.click === 'function') {
          btnCharterFreight.click();
        } else if (typeof window.handleFreightMasterTrigger === 'function') {
          window.handleFreightMasterTrigger('charterer');
        } else if (typeof window.useAlgorithmicFreight === 'function') {
          window.useAlgorithmicFreight('charterer');
        }

        // Pasada intermedia de runEngine() para fijar el TCE con las tarifas comerciales negociadas
        if (typeof window.runEngine === 'function') window.runEngine();

        // 3) Cálculo y actualización automática de Demurrage (Módulo 8 #demurrage-rate y botón #btn-estimate-demurrage)
        const demurrageBtn = document.getElementById('btn-estimate-demurrage');
        if (demurrageBtn && typeof demurrageBtn.click === 'function') {
          demurrageBtn.click();
        } else if (typeof window.sugerirDemoraAutomatica === 'function') {
          window.sugerirDemoraAutomatica(false);
        }

        const demurrageInput = document.getElementById('demurrage-rate');
        let currentDemurrage = parseDomNumber(demurrageInput) || Number(window.State?.demurrage) || 0;
        if (currentDemurrage <= 0) {
          const tceCurrent = Number(window.State?.tceOwner || window.State?.tceOwnerTotal || 0);
          if (tceCurrent > 0) {
            currentDemurrage = Math.round(tceCurrent * 1.10);
          }
        }
        if (demurrageInput && currentDemurrage > 0) {
          demurrageInput.value = String(currentDemurrage);
          demurrageInput.dispatchEvent(new Event('input', { bubbles: true }));
          demurrageInput.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (window.State && currentDemurrage > 0) {
          window.State.demurrage = currentDemurrage;
          if (window.SeaCharterState) window.SeaCharterState.demurrage = currentDemurrage;
        }

        // 4) Actualizar Demurrage Recomendado (Módulo 7) y Exposición a Demurrage (Módulos 8 y 10)
        if (typeof window.updateDemurrageExposureAlert === 'function') {
          window.updateDemurrageExposureAlert();
        }
        if (typeof window.calculateInverseTce === 'function') {
          window.calculateInverseTce();
        }
        if (typeof window.updateChartererNegotiationSimulator === 'function') {
          window.updateChartererNegotiationSimulator();
        }

        // 5) Pasada final de runEngine()
        if (typeof window.runEngine === 'function') window.runEngine();

        // Tick asíncrono para asentar el DOM y callbacks
        await new Promise((resolve) => setTimeout(resolve, 50));
        if (typeof window.updateChartererNegotiationSimulator === 'function') {
          window.updateChartererNegotiationSimulator();
        }

        // TAREA 2: Evaluador local ligero proactivo tras terminar calculateVoyageRouteService (seaDays y portDays actualizados)
        try {
          if (typeof window !== 'undefined' && typeof window.evaluarAlertaProactivaMadre === 'function') {
            window.evaluarAlertaProactivaMadre(cerebroData, window.State);
          }
        } catch (_) {}
      }

      const st = (typeof window !== 'undefined' && window.State) || {};
      const recap = cerebroData?.modificaciones_recap || cerebroData?.data?.modificaciones_recap || {};
      const canonical = (typeof window !== 'undefined' && typeof window.getCanonicalVoyageFinancials === 'function')
        ? window.getCanonicalVoyageFinancials(st)
        : null;

      // Flete Armador USD/MT desde la Calculadora (Módulo 8 #freight-rate, State.freightRate, State.sugOwner o breakEvenArmador canónico)
      const domFreightRate = parseDomNumber('freight-rate');
      const freightVal = Number(
        recap.flete || recap.fleteUnitario || domFreightRate || st.freightRate || st.sugOwner || canonical?.breakEvenArmador || canonical?.breakEvenFreight || 0
      );
      const freightUsdMt = freightVal > 0 ? Number(freightVal.toFixed(2)) : null;
      const freightTotalUsd = freightUsdMt && Number(inq.cargoQtyMt) > 0 ? Math.round(freightUsdMt * Number(inq.cargoQtyMt)) : null;

      // Real TCE daily projected desde Módulo 8 (#res-tce-label o State.tceOwner)
      let tceVal = 0;
      if (typeof document !== 'undefined') {
        const tceLabelText = document.getElementById('res-tce-label')?.textContent || '';
        const tceMatch = tceLabelText.match(/TCE\s+Obtenido:\s*\$?([\d,.]+)/i);
        if (tceMatch) {
          tceVal = parseFormattedNumber(tceMatch[1]);
        }
      }
      if (!tceVal || isNaN(tceVal) || tceVal <= 0) {
        tceVal = Number(st.tceOwner || st.tceOwnerTotal || (st.totalDays > 0 && st.netProfitOwner ? st.netProfitOwner / st.totalDays : 0));
      }
      const tceDailyUsd = tceVal > 0 ? Math.round(tceVal) : null;

      // Bunkers: primero desde valores numéricos puros de canonical / window.State, luego DOM
      const stateBunker = Number(
        st.costBunkers ||
        st.totalBunkers ||
        st.costBreakdown?.bunkers ||
        0
      );
      const domBunker = parseDomNumber('res-cost-bunker');
      const bunkerCostUsd = stateBunker > 0
        ? Math.round(stateBunker)
        : (domBunker > 0 ? Math.round(domBunker) : null);

      // PDAs / Costes portuarios: primero desde valores numéricos puros de canonical / window.State (costPda, adjustedCostPda, portExpenses, pdaPol + pdaPod), luego DOM
      const rawPdaPol = Number(st.pdaPol ?? (typeof document !== 'undefined' ? document.getElementById('pda-pol')?.value : 0)) || 0;
      const rawPdaPod = Number(st.pdaPod ?? (typeof document !== 'undefined' ? document.getElementById('pda-pod')?.value : 0)) || 0;
      const sumPdaPolPod = (rawPdaPol + rawPdaPod) > 0 ? (rawPdaPol + rawPdaPod) : 0;

      const statePda = Number(
        st.costPda ||
        st.adjustedCostPda ||
        st.portExpenses ||
        st.costBreakdown?.pda ||
        sumPdaPolPod ||
        0
      );
      const domPda = parseDomNumber('res-cost-pda');
      const pdaCostUsd = statePda > 0
        ? Math.round(statePda)
        : (domPda > 0 ? Math.round(domPda) : null);

      // Costes Totales del Viaje: canonical / window.State primero, luego DOM
      const stateTotalCost = Number(
        canonical?.totalVoyageCost ||
        st.costTotal ||
        st.totalCosts ||
        st.costBreakdown?.total ||
        st.voyageFinancials?.totalVoyageCost ||
        0
      );
      const domTotalCost = parseDomNumber('res-cost-total');
      const totalVoyageCostsUsd = stateTotalCost > 0
        ? Math.round(stateTotalCost)
        : (domTotalCost > 0
          ? Math.round(domTotalCost)
          : ((bunkerCostUsd || 0) + (pdaCostUsd || 0) > 0 ? (bunkerCostUsd || 0) + (pdaCostUsd || 0) : null));

      // Real Laytime & Demurrage desde Módulos 7, 8 y 10 (#res-days-port, #demurrage-rate, #negotiation-demurrage-summary)
      const loadDays = loadRate > 0 && Number(inq.cargoQtyMt) > 0 ? Number(inq.cargoQtyMt) / loadRate : null;
      const dischDays = dischargeRate > 0 && Number(inq.cargoQtyMt) > 0 ? Number(inq.cargoQtyMt) / dischargeRate : null;
      const domPortDays = parseDomNumber('res-days-port');
      const portDaysVal = domPortDays > 0 ? domPortDays : Number(st.totalPortDays || st.portDays || (loadDays && dischDays ? loadDays + dischDays : 0));
      const laytimeDays = portDaysVal > 0 ? Number(portDaysVal.toFixed(1)) : null;

      // Tarifa Demurrage ($/día): input #demurrage-rate o State.demurrage
      const domDemurrage = parseDomNumber('demurrage-rate');
      const demurrageRateUsdDay = domDemurrage > 0
        ? Math.round(domDemurrage)
        : (Number(st.demurrage) > 0 ? Math.round(Number(st.demurrage)) : null);

      // Exposición a demoras (Módulo 10 y State)
      const stateExposureCost = Number(st.demurrageExposure?.financialExposure ?? st.costBreakdown?.demurrageExposure ?? 0);
      let domExposureCost = 0;
      if (typeof document !== 'undefined') {
        const mod10Summary = document.getElementById('negotiation-demurrage-summary')?.textContent || '';
        const matchCost = mod10Summary.match(/\$\s*([\d.,]+)/);
        if (matchCost) {
          domExposureCost = parseFormattedNumber(matchCost[1]);
        }
      }
      const demurrageExposureUsd = stateExposureCost > 0
        ? Math.round(stateExposureCost)
        : (domExposureCost > 0 ? Math.round(domExposureCost) : 0);

      // Real Distances and Navigation Days
      const domDistBallast = parseDomNumber('dist-ballast');
      const domDistLaden = parseDomNumber('dist-laden');
      const domDistTotal = parseDomNumber('dist-total');
      const distBallastNm = domDistBallast > 0 ? Math.round(domDistBallast) : (Number(st.distBallast) > 0 ? Math.round(Number(st.distBallast)) : 0);
      const distLadenNm = domDistLaden > 0 ? Math.round(domDistLaden) : (Number(st.distLaden) > 0 ? Math.round(Number(st.distLaden)) : 0);
      const totalMilesNm = domDistTotal > 0 ? Math.round(domDistTotal) : (Number(st.totalMiles) > 0 ? Math.round(Number(st.totalMiles)) : (distBallastNm + distLadenNm));
      const domSeaDays = parseDomNumber('res-days-sea') || parseDomNumber('res-days-laden');
      const seaDaysVal = domSeaDays > 0 ? Number(domSeaDays.toFixed(1)) : (Number(st.seaDays || st.tSea) > 0 ? Number((st.seaDays || st.tSea).toFixed(1)) : null);

      // Real Recommended Clauses: from AI/recap or populated from SeaCharter dry bulk matrix & contract
      const rawClauses = recap.clausulas || cerebroData?.clausulas || cerebroData?.data?.clausulas || [];
      let clauses = Array.isArray(rawClauses)
        ? rawClauses.filter(Boolean)
        : (typeof rawClauses === 'string' && rawClauses.trim() ? rawClauses.split(/\s*-\s*|\s*;\s*|\n/).map((s) => s.trim()).filter(Boolean) : []);

      if (clauses.length === 0) {
        // 1. Matriz real de cláusulas dry-bulk para armador
        try {
          const matrixRes = getStipulatedClauses(inq.cargoProduct || st.cargoProduct || st.cargoType || 'Carga General', 'owner');
          if (matrixRes && Array.isArray(matrixRes.clauses) && matrixRes.clauses.length > 0) {
            clauses = [...matrixRes.clauses];
          }
        } catch (matErr) {
          console.warn('[OwnerPortal] Error al resolver cláusulas de matriz dry-bulk:', matErr);
        }

        // 2. Póliza estándar de fletamento seleccionada
        const cpStandard = st.charterPartyStandard
          || (typeof document !== 'undefined' && document.getElementById('charter-party-standard')?.value)
          || (st.cargoType === 'Granel Líquido (Liquid Bulk)' ? 'ASBATANKVOY' : 'GENCON');
        clauses.unshift(`Póliza Estándar de Fletamento: ${cpStandard} (Términos Generales de Fletamento).`);

        // 3. Cláusula de Despacho (Despatch Clause)
        const dispatchEl = typeof document !== 'undefined' ? (document.getElementById('dispatch-clause-active') || document.getElementById('check-despatch')) : null;
        const isDispatchActive = dispatchEl ? dispatchEl.checked : Boolean(st.dispatchClauseActive ?? true);
        const dispatchPct = typeof document !== 'undefined' ? (document.getElementById('dispatch-pct')?.value || '50') : '50';
        if (isDispatchActive) {
          clauses.push(`Cláusula Despacho: Despacho a abonar al ${dispatchPct}% de la tarifa de demoras (DHD - Despatch Half Demurrage) por tiempo de plancha salvado.`);
        } else {
          clauses.push('Cláusula Demoras y Despacho: Demoras según tarifa acordada; Libre de Despacho (Free Despatch para armador).');
        }
      }

      const verdict = cerebroData?.veredicto_general || cerebroData?.data?.veredicto_general || 'Análisis completado';
      const reportText = cerebroData?.reporte_estrategico || cerebroData?.respuesta || cerebroData?.reply || cerebroData?.message || '';

      const estimation = {
        inquiryId: inq.id,
        inquiry: inq,
        calculatedAt: new Date().toISOString(),
        chartererName: inq.chartererName,
        cargoProduct: inq.cargoProduct,
        cargoQtyMt: Number(inq.cargoQtyMt),
        polName: polClean || inq.polName,
        podName: podClean || inq.podName,
        ballastPort: ballastClean,
        vesselName: vessel.vesselName || `M/V IMO ${vessel.imoNumber}`,
        imoNumber: vessel.imoNumber,
        freightUsdMt,
        freightTotalUsd,
        tceDailyUsd,
        bunkerCostUsd,
        pdaCostUsd,
        totalVoyageCostsUsd,
        distBallastNm,
        distLadenNm,
        totalMilesNm,
        seaDaysVal,
        laytimeDays,
        loadDays: loadDays !== null ? Number(loadDays.toFixed(1)) : null,
        dischDays: dischDays !== null ? Number(dischDays.toFixed(1)) : null,
        demurrageRateUsdDay,
        demurrageExposureUsd,
        clauses,
        verdict,
        reportText,
        rawResponse: cerebroData,
        sanctionsStatus: inq.vettingSnapshot?.sanctionsStatus,
        selectedPositionId: vessel.positionId || vessel.id,
        selectedImo: vessel.imoNumber,
        selectedVesselName: vessel.vesselName,
        selectedDwt: Number(vessel.dwt) || parseDwtFromLabel(vessel.dwtRangeLabel) || 0,
      };

      setInquiryEstimations((prev) => ({ ...prev, [inq.id]: estimation }));
      if (abortController.signal.aborted) return;
      setActiveEstimationModal(estimation);
    };

    try {
      await Promise.race([calculationTask(), timeoutPromise]);
    } catch (err) {
      console.warn('[OwnerPortal] Aviso en cálculo con Cerebro.ia:', err);
      const isTimeout = err?.message === 'TIMEOUT_28S' || err?.message === 'TIMEOUT_10S' || err?.name === 'AbortError' || abortController.signal.aborted;
      const notice = isTimeout
        ? (lang === 'en'
            ? 'Voyage calculation timed out (28s). You can enter your quote manually or verify port names.'
            : 'El cálculo con Cerebro.ia ha superado el tiempo de espera (28s). Puedes cotizar manualmente o verificar los puertos.')
        : (lang === 'en'
            ? `Aviso de cálculo: ${err?.message || 'Servicio de cálculo no disponible'}. Los controles de cotización manual permanecen activos.`
            : `Aviso de cálculo: ${err?.message || 'Servicio de cálculo no disponible'}. Los controles de cotización manual permanecen activos.`);
      setCalculationError(notice);
      // Nunca bloqueamos los controles de cotización ni disparamos maritimeAlert modal
    } finally {
      if (timeoutTimer) clearTimeout(timeoutTimer);
      setCalculatingInquiryId(null);
    }
  };

  // Open inquiry parameters directly in technical Calculator view without resetting or overwriting calculated state
  const handleOpenInCalculator = (inq) => {
    if (!inq) return;
    // If not yet estimated, hydrate initial parameters into calculator
    if (!inquiryEstimations[inq.id]) {
      hydrateCalculatorInputs(inq);
    }
    if (typeof window !== 'undefined') {
      if (typeof window.runEngine === 'function') {
        window.runEngine();
      }
      if (typeof window.switchTab === 'function') {
        window.switchTab('estimator');
      }
    }
  };

  // Volcar PDA compartida por el Bróker a la Calculadora del Armador (POL o POD)
  const handleApplySharedPdaToCalculator = (share) => {
    if (!share) return;
    const p = share.payload_json || {};
    const role = String(share.port_role || p.port_role || 'POL').toUpperCase();
    const amountVal = Number(p.total_pda_usd || share.total_pda_usd || 0);
    if (!amountVal || amountVal <= 0) return;

    const inputId = role === 'POL' ? 'pda-pol' : 'pda-pod';
    const targetInput = document.getElementById(inputId);
    if (targetInput) {
      targetInput.value = String(amountVal);
      targetInput.dataset.manualOverride = 'true';
      targetInput.dataset.pdaManualOverride = 'true';
      try {
        targetInput.dispatchEvent(new Event('input', { bubbles: true }));
        targetInput.dispatchEvent(new Event('change', { bubbles: true }));
      } catch (_) {}
    }

    if (typeof window !== 'undefined' && window.State) {
      if (role === 'POL') {
        window.State.pdaPolManualOverride = true;
        window.State.pdaPolOverrideValue = amountVal;
        window.State.pdaPol = amountVal;
      } else {
        window.State.pdaPodManualOverride = true;
        window.State.pdaPodOverrideValue = amountVal;
        window.State.pdaPod = amountVal;
      }
      const finalPol = Number(window.State.pdaPol || 0);
      const finalPod = Number(window.State.pdaPod || 0);
      const newTotal = finalPol + finalPod;
      window.State.costPda = newTotal;

      const resCostPda = document.getElementById('res-cost-pda');
      if (resCostPda) {
        resCostPda.innerText = `$${Math.round(newTotal).toLocaleString('en-US')}`;
      }

      if (typeof window.getPortPdaBreakdown === 'function') {
        window.getPortPdaBreakdown(role === 'POL' ? 'pol' : 'pod', amountVal);
      }
      if (typeof window.recalcularDiasPuerto === 'function') {
        window.recalcularDiasPuerto();
      }
      if (typeof window.runEngine === 'function') {
        window.runEngine();
      }
    }

    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('calculator:state-updated'));
        window.dispatchEvent(new CustomEvent('voyage-params:updated'));
      } catch (_) {}
    }

    setAppliedPdaId(share.id);
    setAppliedPdaByLeg((prev) => ({ ...prev, [role]: share.id }));
    if (typeof window.showToast === 'function') {
      window.showToast(`✨ PDA de ${share.port_name || role} ($${amountVal.toLocaleString()}) aplicada a ${role} en la Calculadora`);
    }
  };

  // Confirm quotation and persist decision (POST /api/v1/owner/inquiries/:id/decision)
  const handleConfirmAndQuote = async (est) => {
    if (!est) return;
    const freightText = est.freightUsdMt != null ? `$${est.freightUsdMt.toFixed(2)} USD/MT` : 'Flete N/D';
    const tceText = est.tceDailyUsd != null ? `TCE: $${est.tceDailyUsd.toLocaleString()}/día` : 'TCE: N/D';
    const clausesText = Array.isArray(est.clauses) && est.clauses.length > 0 ? ` Cláusulas: ${est.clauses.slice(0, 3).join('; ')}` : '';
    const chosenPosId = est.selectedPositionId || selectedVesselPositions[est.inquiryId];
    const chosenVessel = fleet.find((v) => String(v.positionId || v.id) === String(chosenPosId)) || fleet.find((v) => String(v.imoNumber || v.imo) === String(est.selectedImo));
    const targetInq = est.inquiry || inquiries.find((i) => i.id === est.inquiryId);
    const isBrokerRfq = targetInq?.sourceType === 'BROKER_RFQ' || Boolean(targetInq?.brokerFixtureId) || Boolean(est.brokerFixtureId);
    const linkedFixtureId = targetInq?.brokerFixtureId || targetInq?.broker_fixture_id || est.brokerFixtureId;

    if (isBrokerRfq && linkedFixtureId) {
      const nowIso = new Date().toISOString();
      const numericRate = est.freightUsdMt != null ? Number(est.freightUsdMt) : 0;
      const nominatedVesselName = chosenVessel?.vesselName || (est.selectedImo ? `M/V IMO ${est.selectedImo}` : 'TBN');
      const nominatedVesselImo = chosenVessel?.imoNumber || est.selectedImo || null;
      const quoteNotes = `Cotización formal enviada al Bróker: ${freightText} (${tceText}).${clausesText}`;

      try {
        await updateBrokerFixture({
          id: linkedFixtureId,
          // Columnas exactas de Neon
          owner_quoted_rate_usd: numericRate,
          owner_quote_notes: quoteNotes,
          owner_quoted_at: nowIso,
          owner_confirmed_at: nowIso,
          linked_vessel_name: nominatedVesselName,
          linked_vessel_imo: nominatedVesselImo,
          owner_inquiry_id: est.inquiryId,
          blind_status: 'owner_quoted',
          // Alias de compatibilidad
          freight_rate_usd: numericRate,
          vessel_name: nominatedVesselName,
          vessel_imo: nominatedVesselImo,
          is_tbn: !chosenVessel && !est.selectedImo,
          owner_confirmed: true,
          owner_confirmation_status: 'OWNER_QUOTED',
          owner_quoted_freight: numericRate,
          owner_quoted_vessel: nominatedVesselName,
          owner_quoted_notes: quoteNotes,
          notes: quoteNotes,
        });
      } catch (bfErr) {
        console.warn('[OwnerPortal] Notice updating broker fixture:', bfErr);
      }

      await handleInquiryDecision(est.inquiryId, 'QUOTED_TO_BROKER', {
        freightUsd: numericRate,
        owner_quoted_rate_usd: numericRate,
        owner_quote_notes: quoteNotes,
        notes: quoteNotes,
        selectedPositionId: chosenPosId,
        selectedImo: nominatedVesselImo,
        vesselName: nominatedVesselName,
        brokerFixtureId: linkedFixtureId,
      });

      maritimeAlert(lang === 'en'
        ? 'Quotation sent exclusively to the Broker Desk (Double Blind protected).'
        : 'Cotización enviada exclusivamente a la Mesa Bróker con éxito (Doble Ciego protegido).');
      setActiveEstimationModal(null);
      await loadPortalData();
      return;
    }

    await handleInquiryDecision(est.inquiryId, 'QUOTED', {
      freightUsd: est.freightUsdMt != null ? est.freightUsdMt : 0,
      notes: `Cotización formal calculada con Cerebro.ia (DataBridge): ${freightText} (${tceText}).${clausesText}`,
      selectedPositionId: chosenPosId,
      selectedImo: chosenVessel?.imoNumber || est.selectedImo,
    });
    setActiveEstimationModal(null);
  };

  // Legacy / Direct Transfer inquiry to SeaCharter Calculator & Estimator
  const handleTransferToEstimator = (inq) => {
    handleOpenInCalculator(inq);
    handleInquiryDecision(inq.id, 'QUOTED', { notes: 'Cotización iniciada en Estimador de Viajes SeaCharter' });
  };

  // Switch Role / Session toggle helper (for demo and admin access)
  const handleRoleToggle = async () => {
    const nextRole = session?.user?.role === 'SUPER_ADMIN' ? 'OWNER' : 'SUPER_ADMIN';
    try {
      const switchRes = await fetchJsonSafe('/api/v1/owner/auth/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: nextRole }),
      });
      if (switchRes?.session) {
        const switched = switchRes.session;
        const newUserId = switched.userId || switched.token;
        const updated = {
          success: true,
          user: {
            id: newUserId,
            email: switched.email,
            fullName: switched.fullName,
            role: switched.role,
          },
          organization: {
            id: switched.organizationId,
            name: switched.orgName,
            orgType: switched.orgType || switched.role,
            subscriptionStatus: switched.subscriptionStatus,
            trialEndsAt: switched.trialEndsAt || null,
            vettingStatus: switched.vettingStatus || 'VERIFIED',
          },
          role: switched.role,
          userId: newUserId,
          organizationId: switched.organizationId,
          session: switched,
        };
        sessionRef.current = updated;
        setSession(updated);
      }
      await loadPortalData();
    } catch (e) {
      console.warn('Role switch failed:', e);
    }
  };

  // Filtered inquiries with blocked shippers isolation
  const displayedInquiries = inquiries.filter((inq) => {
    const targetCh = inq.targetChannel || inq.target_channel || inq.vettingSnapshot?.targetChannel || inq.vettingSnapshot?.target_channel || 'BOTH';
    const isBrokerRfq = inq.sourceType === 'BROKER_RFQ' || Boolean(inq.brokerFixtureId);
    if (targetCh === 'BROKERS_ONLY' && !isBrokerRfq) {
      return false;
    }

    const isBlocked = isChartererBlocked(inq);
    if (inquiryFilter === 'BLOCKED') {
      return isBlocked;
    }
    if (isBlocked) return false;
    if (inquiryFilter !== 'ALL') {
      const st = inq.status;
      const cr = inq.chartererResponseStatus || inq.charterer_response_status;
      const currentWf = ownerWorkflowsMap[inq.id];
      const wfStage = String(currentWf?.workflow_stage || '').toUpperCase();

      if (inquiryFilter === 'PENDING') {
        return st === 'PENDING' || cr === 'PENDING';
      }
      if (inquiryFilter === 'NEGOTIATING') {
        return (
          st === 'QUOTED' ||
          st === 'QUOTED_BY_OWNER' ||
          st === 'QUOTED_TO_BROKER' ||
          st === 'ACCEPTED_PENDING_OWNER' ||
          st === 'COUNTER_OFFER' ||
          st === 'ON_SUBS' ||
          st === 'RECAP_SENT_TO_OWNER' ||
          cr === 'ACCEPTED_PENDING_OWNER' ||
          cr === 'COUNTER_OFFER' ||
          wfStage === 'SENT_TO_OWNER_FOR_RECAP' ||
          wfStage === 'CP_SENT_FOR_VERIFICATION' ||
          wfStage === 'ON_SUBS'
        );
      }
      if (inquiryFilter === 'FIXED') {
        return (
          st === 'FIXED' ||
          st === 'CP_FINAL_ISSUED' ||
          st === 'CONTACT_UNLOCKED' ||
          cr === 'CONTACT_UNLOCKED' ||
          wfStage === 'FIXED' ||
          wfStage === 'CP_FINAL_ISSUED'
        );
      }
      if (inquiryFilter === 'QUOTED') {
        return st === 'QUOTED' || st === 'QUOTED_BY_OWNER' || st === 'QUOTED_TO_BROKER' || cr === 'QUOTED';
      }
      return st === inquiryFilter || cr === inquiryFilter;
    }
    return true;
  });

  const filterCounts = useMemo(() => {
    const counts = {
      ALL: 0,
      PENDING: 0,
      NEGOTIATING: 0,
      FIXED: 0,
      QUOTED: 0,
      ACCEPTED_PENDING_OWNER: 0,
      COUNTER_OFFER: 0,
      CONTACT_UNLOCKED: 0,
      DECLINED: 0,
      REJECTED: 0,
      BLOCKED: 0,
    };
    (inquiries || []).forEach((inq) => {
      const targetCh = inq.targetChannel || inq.target_channel || inq.vettingSnapshot?.targetChannel || inq.vettingSnapshot?.target_channel || 'BOTH';
      const isBrokerRfq = inq.sourceType === 'BROKER_RFQ' || Boolean(inq.brokerFixtureId);
      if (targetCh === 'BROKERS_ONLY' && !isBrokerRfq) {
        return;
      }

      const isBlocked = isChartererBlocked(inq);
      if (isBlocked) {
        counts.BLOCKED += 1;
        return;
      }
      counts.ALL += 1;
      const st = inq.status;
      const cr = inq.chartererResponseStatus || inq.charterer_response_status;
      const currentWf = ownerWorkflowsMap[inq.id];
      const wfStage = String(currentWf?.workflow_stage || '').toUpperCase();

      if (st === 'PENDING' || cr === 'PENDING') counts.PENDING += 1;
      if (st === 'QUOTED' || cr === 'QUOTED' || st === 'QUOTED_TO_BROKER' || st === 'QUOTED_BY_OWNER') counts.QUOTED += 1;
      if (st === 'ACCEPTED_PENDING_OWNER' || cr === 'ACCEPTED_PENDING_OWNER') counts.ACCEPTED_PENDING_OWNER += 1;
      if (st === 'COUNTER_OFFER' || cr === 'COUNTER_OFFER') counts.COUNTER_OFFER += 1;
      if (st === 'CONTACT_UNLOCKED' || cr === 'CONTACT_UNLOCKED') counts.CONTACT_UNLOCKED += 1;
      if (st === 'DECLINED' || cr === 'DECLINED') counts.DECLINED += 1;
      if (st === 'REJECTED' || cr === 'REJECTED') counts.REJECTED += 1;

      const isNegotiating =
        st === 'QUOTED' ||
        st === 'QUOTED_BY_OWNER' ||
        st === 'QUOTED_TO_BROKER' ||
        st === 'ACCEPTED_PENDING_OWNER' ||
        st === 'COUNTER_OFFER' ||
        st === 'ON_SUBS' ||
        st === 'RECAP_SENT_TO_OWNER' ||
        cr === 'ACCEPTED_PENDING_OWNER' ||
        cr === 'COUNTER_OFFER' ||
        wfStage === 'SENT_TO_OWNER_FOR_RECAP' ||
        wfStage === 'CP_SENT_FOR_VERIFICATION' ||
        wfStage === 'ON_SUBS';

      if (isNegotiating) {
        counts.NEGOTIATING += 1;
      }

      const isFixedOp =
        st === 'FIXED' ||
        st === 'CP_FINAL_ISSUED' ||
        st === 'CONTACT_UNLOCKED' ||
        cr === 'CONTACT_UNLOCKED' ||
        wfStage === 'FIXED' ||
        wfStage === 'CP_FINAL_ISSUED';

      if (isFixedOp) {
        counts.FIXED += 1;
      }
    });
    return counts;
  }, [inquiries, isChartererBlocked, ownerWorkflowsMap]);

  const blockedCount = filterCounts.BLOCKED;

  // Sincronización reactiva con la Barra Lateral Izquierda (Single Sidebar Architecture)
  useEffect(() => {
    const handleSectionChange = (e) => {
      const targetSec = e.detail?.section;
      if (targetSec && ['control', 'vetting', 'voyages', 'recaps'].includes(targetSec)) {
        setActiveTab(targetSec);
        if (targetSec === 'vetting') {
          setInquiryFilter((prev) => (prev === 'BLOCKED' || prev === 'CONTACT_UNLOCKED' ? 'ALL' : (prev || 'ALL')));
        }
      }
    };
    window.addEventListener('seacharter:owner-section-change', handleSectionChange);
    return () => window.removeEventListener('seacharter:owner-section-change', handleSectionChange);
  }, []);

  useEffect(() => {
    if (window.OwnerPortalBridge) {
      window.OwnerPortalBridge.currentSection = activeTab;
      window.OwnerPortalBridge.updateActiveItem();
    }
  }, [activeTab]);

  useEffect(() => {
    const pendingCount = (inquiries || []).filter((i) => i.status === 'PENDING').length;
    const badgesData = {
      fleetCount: fleet.length,
      unreadInquiriesCount: unreadCount,
      pendingInquiriesCount: pendingCount,
      voyagesCount: mergedVoyages.length,
      recapsCount: mergedOwnerRecaps.length,
    };
    if (window.OwnerPortalBridge) {
      window.OwnerPortalBridge.updateBadges(badgesData);
    }
    try {
      window.dispatchEvent(new CustomEvent('seacharter:owner-badges-sync', { detail: badgesData }));
    } catch (_) {}
  }, [fleet.length, unreadCount, inquiries, mergedVoyages.length, mergedOwnerRecaps.length]);

  // Abre el expediente de una alerta ciega reutilizando los cajones existentes
  const handleOpenAlertTarget = useCallback((alert) => {
    if (!alert) return;
    const targetCargoId = alert.cargo_id || alert.metadata_json?.cargo_id;
    const targetRef = alert.reference_code || alert.metadata_json?.reference_code;
    if (!targetCargoId && !targetRef) return;

    // Prioriza la coincidencia por id de carga sobre la de referencia
    const findByKeys = (list, keys) => {
      for (const target of [targetCargoId, targetRef]) {
        if (!target) continue;
        const hit = (Array.isArray(list) ? list : []).find((item) => item && keys.some((k) => item[k] && String(item[k]) === String(target)));
        if (hit) return hit;
      }
      return null;
    };

    let targetCargo = findByKeys(inquiries, ['id', 'cargo_id', 'cargoId', 'reference', 'reference_code', 'referenceCode', 'cargo_reference']);
    if (!targetCargo && alert.module === 'POST_FIXTURE') {
      const voy = findByKeys(voyages, ['id', 'voyage_id', 'contract_ref']);
      if (voy) {
        targetCargo = {
          id: voy.id || voy.contract_ref || voy.voyage_id,
          reference: voy.contract_ref || targetRef || targetCargoId,
          referenceCode: voy.contract_ref || targetRef || targetCargoId,
          vessel_name: voy.vessel_name,
          pol_name: voy.pol_name,
          pod_name: voy.pod_name,
          cargo_quantity_mt: voy.cargo_quantity_mt,
          quantity_mt: voy.cargo_quantity_mt,
        };
      }
    }
    if (!targetCargo) {
      targetCargo = { id: targetCargoId || targetRef, reference: targetRef || targetCargoId, referenceCode: targetRef || targetCargoId };
    } else if (targetCargoId && String(targetCargo.id) !== String(targetCargoId)) {
      // Los cajones consultan por cargo_id: conservar el de la alerta si la coincidencia fue por otro campo
      targetCargo = { ...targetCargo, id: targetCargoId };
    }

    if (alert.module === 'NEGOTIATION') {
      setPostFixtureCargo(null);
      setNegotiationCargo(targetCargo);
    } else if (alert.module === 'POST_FIXTURE') {
      setNegotiationCargo(null);
      setPostFixtureViewMode('drawer');
      setPostFixtureCargo(targetCargo);
    }
  }, [inquiries, voyages]);

  return (
    <div className="w-full h-full flex-1 min-h-0 flex flex-col font-sans select-none overflow-hidden" style={{ backgroundColor: activeTab === 'control' ? '#f8fafc' : '#0B3040' }}>
      {/* ========================================================================= */}
      {/* CABECERA INTERNA SUPERIOR: IDENTIDAD, CHECKLIST, PROTECCIÓN Y ALERTAS     */}
      {/* ========================================================================= */}
      <div className="shrink-0 bg-white border-b border-slate-200 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 z-20 shadow-xs">
        {/* Identidad del Armador y Organización */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center text-xs shrink-0">
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="5" r="3"></circle>
              <line x1="12" y1="22" x2="12" y2="8"></line>
              <path d="M5 12H2a10 10 0 0 0 20 0h-3"></path>
            </svg>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-900 uppercase truncate">
                {session?.organization?.name
                  ? session.organization.name.replace(/rodahmar/gi, 'SeaCharter Fleet')
                  : tPortal('PORTAL DEL ARMADOR', lang)}
              </span>
              {session?.organization?.subscriptionStatus && (
                <span className="inline-flex items-center gap-1 px-2 py-0.2 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                  <span>{session.organization.subscriptionStatus === 'ACTIVE' ? tPortal('Suscripción Activa', lang) : tPortal('Trial Vigente', lang)}</span>
                </span>
              )}
            </div>
            <p className="text-[10px] text-slate-500 truncate">
              {session?.user?.fullName?.replace(/rodahmar/gi, 'SeaCharter') || session?.user?.email || (session ? tPortal('Sesión activa', lang) : tPortal('Sin sesión activa', lang))}
            </p>
          </div>
        </div>

        {/* Píldoras y Desplegables de Cabecera */}
        <div className="flex items-center justify-end flex-wrap gap-2 shrink-0 max-w-full">
          <BlindAlertsBell userRole="OWNER" onSelectAlert={handleOpenAlertTarget} />

          {/* Píldora Checklist & Decisión */}
          <button
            type="button"
            data-testid="owner-checklist-decision-btn"
            onClick={() => setIsChecklistDecisionOpen((prev) => !prev)}
            className={`px-2.5 py-1 rounded-lg border text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs ${
              isChecklistDecisionOpen
                ? 'border-blue-500 bg-blue-50 text-blue-800'
                : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
            }`}
            title={tPortal('Desplegar/Plegar Checklist de Viabilidad y Decisión del Armador', lang)}
          >
            <i className="fa-solid fa-clipboard-check text-blue-600 text-[11px]"></i>
            <span className="hidden sm:inline">{tPortal('Checklist & Decisión', lang)}</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-black border ${
                checklistPassedCount === checklistTotalCount
                  ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                  : 'bg-amber-100 text-amber-800 border-amber-300'
              }`}
            >
              {checklistPassedCount}/{checklistTotalCount} OK
            </span>
          </button>

          {/* Desplegable Control y Protección */}
          <div className="relative">
            <button
              type="button"
              onClick={handleToggleInfoCollapsed}
              className={`px-2.5 py-1 rounded-lg border text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs ${
                !isInfoCollapsed
                  ? 'border-blue-500 bg-blue-50 text-blue-800'
                  : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
              }`}
              title={isInfoCollapsed ? tPortal('Mostrar Control y Protección del Armador', lang) : tPortal('Ocultar Control y Protección del Armador', lang)}
            >
              <span className="text-xs">🛡️</span>
              <span className="hidden md:inline">{tPortal('Protección Armador', lang)}</span>
              <i className={`fa-solid fa-chevron-${isInfoCollapsed ? 'down' : 'up'} text-[10px] text-slate-400`}></i>
            </button>

            {!isInfoCollapsed && (
              <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl p-4 z-50 space-y-3 text-xs animate-in fade-in slide-in-from-top-1 duration-150">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <span>🛡️</span> {tPortal('Control y Protección del Armador', lang)}
                  </span>
                  <button
                    type="button"
                    onClick={handleToggleInfoCollapsed}
                    className="text-slate-400 hover:text-slate-600 text-xs p-1 rounded-md cursor-pointer"
                  >
                    ✕
                  </button>
                </div>
                <div className="space-y-2">
                  <h4 className="text-[11px] font-extrabold text-slate-900 uppercase">
                    {tPortal('CONTROL DE CARGAS REALES', lang)}
                  </h4>
                  <ul className="space-y-1 text-[10px] font-semibold text-slate-600 uppercase leading-relaxed">
                    <li>1. {tPortal('CADA SOLICITUD INDICA SI EL CARGADOR ES PRINCIPAL DIRECTO O BROKER CON MANDATO Y SI HA ADJUNTADO PRUEBA DOCUMENTAL.', lang)}</li>
                    <li>2. {tPortal('LAS PUBLICACIONES SIN RESPALDO ENTRAN SEÑALADAS CON ALARMA DE PUBLICACIÓN SIN VERIFICAR.', lang)}</li>
                  </ul>
                </div>
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <h4 className="text-[11px] font-extrabold text-slate-900 uppercase">
                    {tPortal('PROTECCIÓN FRENTE A TANTEOS DE PRECIO', lang)}
                  </h4>
                  <ul className="space-y-1 text-[10px] font-semibold text-slate-600 uppercase leading-relaxed">
                    <li>1. {tPortal('PUEDES BLOQUEAR DE FORMA PERMANENTE A CUALQUIER CARGADOR SIN PRUEBA O REINCIDENTE PARA NO VOLVER A VER SUS SOLICITUDES.', lang)}</li>
                    <li>2. {tPortal('TUS COSTES INTERNOS, OPEX, BREAK-EVEN Y COTIZACIONES OPERAN BAJO AISLAMIENTO ESTRICTO DE CUENTA.', lang)}</li>
                  </ul>
                </div>
              </div>
            )}
          </div>

          {/* Campana de Novedades */}
          <div className="relative">
            <button
              type="button"
              data-testid="owner-bell-btn"
              onClick={() => setIsBellOpen((prev) => !prev)}
              className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-300 bg-white transition cursor-pointer relative shadow-2xs"
              title={tPortal('Novedades', lang)}
              aria-label={tPortal('Novedades', lang)}
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
              {unreadCount > 0 && (
                <span
                  data-solid-action="true"
                  className="sc-btn-solid-rose absolute -top-1 -right-1 px-1 py-0.2 rounded-full text-[9px] font-bold !text-white flex items-center justify-center min-w-[15px] h-[15px] shadow-xs"
                  style={{ color: '#ffffff', backgroundColor: '#e11d48' }}
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
          </div>

          {/* Botón de Refresco */}
          <button
            type="button"
            onClick={() => loadPortalData(true)}
            disabled={isRefreshing}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 border border-slate-300 bg-white transition cursor-pointer disabled:opacity-50 shadow-2xs"
            title="Recargar datos de flota y consultas"
            data-testid="owner-refresh-btn"
          >
            <svg className={`w-3.5 h-3.5 ${(isLoading || isRefreshing) ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* ZONA 1: ÁREA PRINCIPAL (flex-1 min-w-0 / 100% ANCHO)                       */}
      {/* ========================================================================= */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden" style={{ backgroundColor: activeTab === 'control' ? '#f8fafc' : '#0B3040' }}>
        {/* WRAPPER SCROLLABLE VERTICAL DE CONTENIDO */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col">

        {/* =========================================================================
            PANEL INLINE: CHECKLIST DE VIABILIDAD & TOMA DE DECISIÓN (LIGHT UI ARMADOR)
            ========================================================================= */}
        {isChecklistDecisionOpen && (
          <section
            className="shrink-0 bg-white border-b border-slate-200 shadow-sm"
            aria-label={tPortal('Panel de Checklist de Viabilidad y Toma de Decisión del Armador', lang)}
          >
            {/* Subcabecera del Panel */}
            <div className="bg-slate-50 border-b border-slate-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-600 animate-pulse"></span>
                <h2 className="text-xs font-black uppercase tracking-wider text-slate-800">
                  {lang === 'fr'
                    ? 'CHECKLIST DE VIABILITÉ & PRISE DE DÉCISION — ARMATEUR'
                    : tPortal('Checklist de Viabilidad & Toma de Decisión — Armador', lang)}
                </h2>

                {/* Chip/Badge Buque Activo Evaluado */}
                <div
                  data-testid="owner-active-vessel-badge"
                  className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white border border-slate-300 shadow-2xs text-xs font-bold text-slate-800"
                >
                  <span className="text-blue-700 font-black">
                    {activeVesselDisplay}
                  </span>
                  <span className="text-slate-300">|</span>
                  <span className="text-slate-600 font-mono text-[11px] flex items-center gap-1">
                    <i className="fa-solid fa-route text-slate-400"></i>
                    <span>{estimationSnapshot.pol || 'POL'} ➔ {estimationSnapshot.pod || 'POD'}</span>
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={refreshEstimationSnapshot}
                  className="text-slate-600 hover:text-slate-900 text-xs px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-slate-300 transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                  title={tPortal('Actualizar datos desde el Estimador en vivo', lang)}
                >
                  <i className="fa-solid fa-arrows-rotate text-[10px] text-blue-600"></i>
                  <span>{tPortal('Sincronizar', lang)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsChecklistDecisionOpen(false)}
                  className="text-slate-400 hover:text-slate-700 text-sm p-1 rounded-lg hover:bg-slate-200/60 transition cursor-pointer"
                  title={tPortal('Plegar panel', lang)}
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>
            </div>

            {/* Dos bloques lado a lado */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 p-4 lg:p-6 bg-slate-50/50">
              {/* -------------------------------------------------------------------
                  BLOQUE IZQUIERDO: CHECKLIST DE VIABILIDAD DEL ARMADOR (7 CONTROLES)
                  ------------------------------------------------------------------- */}
              <div className="flex flex-col bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
                <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center text-xs">
                      <i className="fa-solid fa-list-check"></i>
                    </div>
                    <div>
                      <h3 className="text-xs font-black text-slate-900">
                        {tPortal('Checklist de Viabilidad del Armador (7 Controles)', lang)}
                      </h3>
                      <p className="text-[10px] text-slate-500">
                        {tPortal('Validación operativa, física y económica en vivo', lang)}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-black border ${
                      checklistPassedCount === checklistTotalCount
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        : 'bg-amber-100 text-amber-800 border-amber-300'
                    }`}
                  >
                    {checklistPassedCount}/{checklistTotalCount} OK
                  </span>
                </div>

                {/* Lista de 7 Items */}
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
                            <span>{lang === 'fr' ? 'En attente' : tPortal('Pendiente', lang)}</span>
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => jumpToEstimator(item.jumpId)}
                          className="px-2 py-1 rounded bg-slate-50 hover:bg-blue-50 text-slate-600 hover:text-blue-700 font-bold text-[10px] border border-slate-200 hover:border-blue-300 transition flex items-center gap-1 cursor-pointer"
                          title={tPortal('Saltar a la sección correspondiente del Estimador', lang)}
                        >
                          <span>{lang === 'fr' ? 'Examiner' : tPortal('Revisar', lang)}</span>
                          <i className="fa-solid fa-arrow-up-right-from-square text-[9px]"></i>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* -------------------------------------------------------------------
                  BLOQUE DERECHO: RESUMEN DE TOMA DE DECISIÓN (EXCLUSIVO ARMADOR)
                  ------------------------------------------------------------------- */}
              <div className="flex flex-col bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center text-xs">
                      <i className="fa-solid fa-scale-balanced"></i>
                    </div>
                    <div>
                      <h3 className="text-xs font-black text-slate-900">
                        {tPortal('Resumen de Decisión (Enfoque Armador)', lang)}
                      </h3>
                      <p className="text-[10px] text-slate-500">
                        {tPortal('Costes de cobertura, flete armador y exposición al riesgo', lang)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Badge Semáforo Go/No-Go Veredicto Ejecutivo */}
                    <span
                      data-testid="owner-verdict-badge"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black border tracking-wide uppercase ${executiveVerdict.badgeClass}`}
                      title={tPortal('Veredicto comercial y operativo sobre costes y OPEX diario', lang)}
                    >
                      <span className={`w-2 h-2 rounded-full ${executiveVerdict.dotClass} animate-pulse`}></span>
                      <span>{executiveVerdict.label}</span>
                    </span>

                    {/* Botón Copiar Resumen */}
                    <button
                      type="button"
                      onClick={handleCopySummary}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition shadow-2xs cursor-pointer ${
                        copySuccess
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                      }`}
                      title={tPortal('Copiar informe ejecutivo del armador al portapapeles', lang)}
                    >
                      <i className={`fa-solid ${copySuccess ? 'fa-check' : 'fa-copy text-blue-600'}`}></i>
                      <span>{copySuccess ? (lang === 'fr' ? 'Copié !' : tPortal('¡Copiado!', lang)) : (lang === 'fr' ? 'Copier le Résumé' : tPortal('Copiar Resumen', lang))}</span>
                    </button>
                  </div>
                </div>

                {/* Métricas Principales Armador */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                      {tPortal('Break-Even del Viaje', lang)}
                    </p>
                    <div className="flex items-baseline gap-1 mt-0.5">
                      <span className="text-lg font-black font-mono text-slate-900">
                        ${estimationSnapshot.breakEven.toFixed(2)}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">/MT</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      {tPortal('Coste unitario mínimo de cobertura', lang)}
                    </p>
                  </div>

                  <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                      {tPortal('Flete Sugerido / Armador', lang)}
                    </p>
                    <div className="flex items-baseline gap-1 mt-0.5">
                      <span className="text-lg font-black font-mono text-blue-700">
                        ${estimationSnapshot.effectiveBuyRate.toFixed(2)}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">/MT</span>
                    </div>
                    <p className="text-[10px] text-emerald-700 font-bold mt-0.5">
                      {lang === 'en' ? 'Margin:' : (lang === 'fr' ? 'Marge :' : 'Margen:')} {estimationSnapshot.effectiveBuyRate >= estimationSnapshot.breakEven ? '+' : ''}$
                      {(estimationSnapshot.effectiveBuyRate - estimationSnapshot.breakEven).toFixed(2)} /MT
                    </p>
                  </div>

                  <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                        {tPortal('TCE Diario Estimado', lang)}
                      </p>
                      {estimationSnapshot.dwt > 0 && estimationSnapshot.dwt < 15000 ? (
                        <span className="text-[9px] font-mono text-slate-500 font-bold" title="OPEX diario de referencia (Cost-Plus)">
                          OPEX: ${Math.round(estimationSnapshot.dailyOpex).toLocaleString()}/{lang === 'en' ? 'd' : (lang === 'fr' ? 'j' : 'd')}
                        </span>
                      ) : (
                        <span className="text-[9px] font-mono text-slate-400">
                          {lang === 'en' ? 'Target:' : (lang === 'fr' ? 'Obj :' : 'Obj:')} ${Math.round(estimationSnapshot.tceTarget).toLocaleString()}
                        </span>
                      )}
                    </div>
                    <div className="flex items-baseline gap-1 mt-0.5">
                      <span className="text-lg font-black font-mono text-indigo-700">
                        ${Math.round(estimationSnapshot.tceDaily).toLocaleString()}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">{lang === 'en' ? 'USD/d' : (lang === 'fr' ? 'USD/j' : 'USD/d')}</span>
                    </div>
                    {estimationSnapshot.tceDaily <= 0 ? (
                      <p className="text-[10px] font-semibold text-slate-400 mt-0.5">
                        {tPortal('Sin cálculo de TCE activo', lang)}
                      </p>
                    ) : estimationSnapshot.dwt > 0 && estimationSnapshot.dwt < 15000 ? (
                      (() => {
                        const netCash = (estimationSnapshot.tceDaily || 0) - (estimationSnapshot.dailyOpex || 0);
                        const isPos = netCash >= 0;
                        return (
                          <p className={`text-[10px] font-bold mt-0.5 ${isPos ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {isPos ? '▲ +' : '▼ -'}${Math.round(Math.abs(netCash)).toLocaleString()} {lang === 'en' ? 'USD/d' : (lang === 'fr' ? 'USD/j' : 'USD/d')} {tPortal('caja neta (TCE - OPEX)', lang)}
                          </p>
                        );
                      })()
                    ) : (
                      <p
                        className={`text-[10px] font-bold mt-0.5 ${
                          estimationSnapshot.tceSpread >= 0 ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {estimationSnapshot.tceSpread >= 0 ? '▲ +' : '▼ '}
                        ${Math.round(estimationSnapshot.tceSpread).toLocaleString()} {lang === 'en' ? 'USD/d' : (lang === 'fr' ? 'USD/j' : 'USD/d')} {lang === 'en' ? 'vs target' : (lang === 'fr' ? 'vs objectif' : 'vs objetivo')}
                      </p>
                    )}
                  </div>

                  <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                      {tPortal('Días Totales del Viaje', lang)}
                    </p>
                    <div className="flex items-baseline gap-1 mt-0.5">
                      <span className="text-lg font-black font-mono text-slate-900">
                        {estimationSnapshot.totalDays.toFixed(1)}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">{lang === 'en' ? 'days' : (lang === 'fr' ? 'jours' : 'días')}</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5 font-mono">
                      {lang === 'en'
                        ? `Sea: ${estimationSnapshot.daysLaden.toFixed(1)}d · Port: ${estimationSnapshot.daysPort.toFixed(1)}d · Ballast: ${estimationSnapshot.daysBallast.toFixed(1)}d`
                        : (lang === 'fr'
                          ? `Mer : ${estimationSnapshot.daysLaden.toFixed(1)}j · Port : ${estimationSnapshot.daysPort.toFixed(1)}j · Lest : ${estimationSnapshot.daysBallast.toFixed(1)}j`
                          : `Mar: ${estimationSnapshot.daysLaden.toFixed(1)}d · Pto: ${estimationSnapshot.daysPort.toFixed(1)}d · Lastre: ${estimationSnapshot.daysBallast.toFixed(1)}d`)}
                    </p>
                  </div>
                </div>

                {/* Alerta de Viabilidad Física si existe conflicto */}
                {(estimationSnapshot.hasDraftRisk || estimationSnapshot.cargoExceedsDwt) && (
                  <div className="bg-rose-50 border border-rose-200 rounded-lg p-2.5 flex items-start gap-2.5 text-rose-900 text-xs">
                    <i className="fa-solid fa-triangle-exclamation text-rose-600 mt-0.5"></i>
                    <div>
                      <p className="font-bold text-[11px]">
                        {tPortal('Advertencia de Navegabilidad Física', lang)}
                      </p>
                      <p className="text-[10px] text-rose-700 mt-0.5">
                        {estimationSnapshot.cargoExceedsDwt
                          ? tPortal('El volumen de carga excede la capacidad de peso muerto (DWT) del buque.', lang)
                          : (estimationSnapshot.draftRiskMessage || tPortal('El calado del buque sobrepasa las cotas máximas admisibles en los puertos de la ruta.', lang))}
                      </p>
                    </div>
                  </div>
                )}

                {/* Alertas de Riesgo Operacional Armador */}
                <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-3 space-y-2 shadow-2xs">
                  <h4 className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <i className="fa-solid fa-triangle-exclamation text-amber-500"></i>
                    <span>{tPortal('Alertas de Riesgo Operacional (Armador)', lang)}</span>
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
                        <span>{tPortal('Factor Clima', lang)}</span>
                      </div>
                      <p className="text-[10px] leading-tight">
                        {estimationSnapshot.hasWeatherRisk
                          ? (lang === 'en'
                            ? `Active weather buffer (+${estimationSnapshot.marginDays.toFixed(1)} days contingency).`
                            : `Margen activo (+${estimationSnapshot.marginDays.toFixed(1)} días de colchón meteorológico).`)
                          : tPortal('Sin penalización climática en la ruta.', lang)}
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
                        <span>{tPortal('Demoras en Puerto', lang)}</span>
                      </div>
                      <p className="text-[10px] leading-tight">
                        {estimationSnapshot.hasDemurrageRisk
                          ? tPortal('Riesgo de sobrepasar laytime por cadencia de carga/descarga.', lang)
                          : tPortal('Tiempos portuarios dentro del rango seguro.', lang)}
                      </p>
                    </div>

                    {/* Lastre */}
                    <div
                      className={`p-2 rounded-lg border text-[11px] ${
                        estimationSnapshot.hasBallastRisk
                          ? 'bg-amber-50 border-amber-200 text-amber-900'
                          : (estimationSnapshot.distBallast > 0
                            ? 'bg-blue-50 border-blue-200 text-blue-900'
                            : 'bg-slate-50 border-slate-200 text-slate-700')
                      }`}
                    >
                      <div className="font-bold flex items-center gap-1 mb-0.5">
                        <i className="fa-solid fa-route"></i>
                        <span>{tPortal('Tramo de Lastre', lang)}</span>
                      </div>
                      <p className="text-[10px] leading-tight font-mono">
                        {estimationSnapshot.distBallast > 0
                          ? `${Math.round(estimationSnapshot.distBallast).toLocaleString()} NM (${estimationSnapshot.daysBallast.toFixed(1)}${lang === 'en' ? 'd' : (lang === 'fr' ? 'j' : 'd')}) ${estimationSnapshot.hasBallastRisk ? '⚠️' : ''}`
                          : tPortal('Ruta directa sin reposicionamiento.', lang)}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

      {/* Live Toast Notification */}
      {toastNotification && (
        <div className="fixed top-20 right-6 z-50 bg-white border border-slate-200 rounded-2xl shadow-xl p-4 flex items-center gap-3 animate-in fade-in slide-in-from-right-4 duration-200 max-w-sm">
          <div className="w-8 h-8 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-bold text-slate-800 truncate">
              {tPortal('Nuevas novedades comerciales detectadas', lang)}
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {toastNotification.count} {tPortal(toastNotification.count === 1 ? 'nueva alerta' : 'nuevas alertas', lang)}
            </p>
          </div>
          <button
            type="button"
            data-solid-action="true"
            onClick={handleToastClick}
            className="sc-btn-solid-blue px-3 py-1.5 rounded-lg text-xs font-bold !text-white cursor-pointer transition shadow-2xs shrink-0"
            style={{ color: '#ffffff', backgroundColor: '#2563eb' }}
          >
            {tPortal('Ver ahora', lang)}
          </button>
          <button
            type="button"
            onClick={() => setToastNotification(null)}
            className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
          >
            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" stroke="currentColor" fill="none">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      {/* Error notification banner */}
      {errorMsg && (
        <div className="bg-rose-50 border-b border-rose-200 text-rose-700 px-6 py-2.5 text-xs font-semibold flex items-center justify-between z-10">
          <div className="flex items-center gap-2">
            <span>⚠️</span>
            <span>{errorMsg}</span>
          </div>
          <button type="button" onClick={() => setErrorMsg('')} className="text-rose-500 hover:text-rose-700 font-bold">✕</button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* CONTENIDO PRINCIPAL: 3 PESTAÑAS O TARJETA DE ACCESO REQUERIDO              */}
      {/* ========================================================================= */}
      {authRequired ? (
        <div className="flex-1 flex items-center justify-center p-6 bg-slate-50 overflow-y-auto min-h-[600px]">
          <div className="max-w-xl w-full bg-white border border-slate-200 rounded-3xl p-8 sm:p-10 shadow-lg text-center flex flex-col items-center animate-in fade-in zoom-in-95 duration-200 my-auto">
            {/* Maritime Icon Badge */}
            <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center text-2xl mb-6 shadow-sm">
              <i className="fa-solid fa-anchor"></i>
            </div>

            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-blue-50 text-blue-700 border border-blue-200 mb-3">
              <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse"></span>
              {tPortal('Portal del Armador & Torre de Control', lang)}
            </span>

            <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight mb-3">
              {tPortal('Inicia sesión con tu cuenta de Armador para acceder a tu flota y Torre de Control', lang)}
            </h2>

            <p className="text-xs sm:text-sm text-slate-600 max-w-md leading-relaxed mb-6">
              {tPortal(
                'Acceso reservado a armadores, operadores marítimos y gestores de flota para monitorizar buques Open, evaluar fletes y gestionar recaps comerciales en entorno seguro.',
                lang
              )}
            </p>

            {/* Aviso contextual si se conmutó desde bróker */}
            {typeof window !== 'undefined' && String(window.currentUser?.role || localStorage?.getItem('seacharter_user_role') || '').toUpperCase() === 'BROKER' && (
              <div className="w-full bg-amber-50 border border-amber-200 rounded-xl p-3 mb-6 text-left flex items-start gap-2.5 text-xs text-amber-800">
                <i className="fa-solid fa-circle-info text-amber-600 mt-0.5 text-sm shrink-0"></i>
                <div className="flex-1 leading-normal">
                  <span className="font-bold">{tPortal('Sesión de Bróker detectada:', lang)} </span>
                  {tPortal('Has conmutado al Portal Armador con una cuenta de corretaje activa. Para ver tu flota y recibir ofertas directas, inicia sesión o regístrate como Armador.', lang)}
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="w-full flex flex-col sm:flex-row items-center justify-center gap-3 mb-8">
              <button
                type="button"
                onClick={() => handleOpenOwnerLogin('login')}
                className="w-full sm:w-auto px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs tracking-wide transition shadow-md shadow-blue-600/20 flex items-center justify-center gap-2 cursor-pointer"
              >
                <i className="fa-solid fa-right-to-bracket text-xs"></i>
                <span>{tPortal('Iniciar Sesión como Armador', lang)}</span>
              </button>

              <button
                type="button"
                onClick={() => handleOpenOwnerLogin('register')}
                className="w-full sm:w-auto px-6 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold text-xs tracking-wide transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <i className="fa-solid fa-user-plus text-xs text-slate-500"></i>
                <span>{tPortal('Crear Cuenta de Armador (Trial 15 días)', lang)}</span>
              </button>
            </div>

            {/* Feature Highlights Grid */}
            <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-6 border-t border-slate-200 text-left">
              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-blue-600 font-bold text-xs flex items-center gap-1.5 mb-1">
                  <i className="fa-solid fa-ship text-[11px]"></i>
                  <span>{tPortal('Flota en Tiempo Real', lang)}</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  {tPortal('Seguimiento AIS 3D de buques Open, en operativa y fondeados.', lang)}
                </p>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-emerald-600 font-bold text-xs flex items-center gap-1.5 mb-1">
                  <i className="fa-solid fa-tower-broadcast text-[11px]"></i>
                  <span>{tPortal('Radar POL & Fletes', lang)}</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  {tPortal('Detección inteligente de cargas compatibles en radio portuario.', lang)}
                </p>
              </div>

              <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-indigo-600 font-bold text-xs flex items-center gap-1.5 mb-1">
                  <i className="fa-solid fa-shield-halved text-[11px]"></i>
                  <span>{tPortal('Doble Ciego Comercial', lang)}</span>
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">
                  {tPortal('Cero fugas de información sensible e intermediación blindada.', lang)}
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className={`owner-control-tower-wrapper flex-1 min-h-0 flex ${activeTab === 'control' ? 'min-h-[700px]' : ''}`}>
        {/* ----------------------------------------------------------------------- */}
        {/* PESTAÑA 1: TORRE DE CONTROL (GLOBO 3D + FLOTA OPEN / EN OPERATIVA)      */}
        {/* ----------------------------------------------------------------------- */}
        {activeTab === 'control' && (
          <div className="owner-control-tower-layout flex-1 flex flex-col lg:flex-row overflow-hidden">
            {/* 3D Globe Stage (Left Column) */}
            <div className="owner-globe-stage flex-1 h-full relative bg-slate-950 border-r border-slate-200 flex flex-col">
              {/* Radar Floating Pill: GIS Armador vs Radar POL */}
              {canAccessRadarPol && controlMode === 'RADAR_POL' ? (
                <div className="owner-radar-pill-bar absolute top-4 left-4 z-20 flex flex-wrap items-center gap-2 bg-white/95 backdrop-blur border border-slate-200 text-slate-700 shadow-sm px-3 py-1.5 rounded-xl pointer-events-auto">
                  <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse"></span>
                    {tPortal('Radar POL:', lang)} {selectedPol?.name || 'Algeciras'} ({radarRadius} NM)
                  </span>
                  <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200" title={lang === 'en' ? "Shipowners with active account in Shipowner Portal" : (lang === 'fr' ? "Armateurs avec compte actif sur le Portail Armateur" : "Armadores con cuenta activa en Portal del Armador")}>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
                    {tPortal('Portal', lang)} ({radarSummary?.portal_owner_count ?? 0})
                  </span>
                  <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200" title={lang === 'en' ? "Contacts in CRM with verified corporate email" : (lang === 'fr' ? "Contacts dans le CRM avec e-mail d'entreprise vérifié" : "Contactos en CRM con email corporativo verificado")}>
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
                    {tPortal('CRM Email', lang)} ({radarSummary?.crm_email_ready_count ?? 0})
                  </span>
                  <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200" title={lang === 'en' ? "Companies in CRM without registered email" : (lang === 'fr' ? "Entreprises dans le CRM sans e-mail enregistré" : "Empresas en CRM sin email registrado")}>
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                    {tPortal('Sin Email', lang)} ({radarSummary?.crm_owner_no_email_count ?? 0})
                  </span>
                  <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200" title={lang === 'en' ? "Vessels without associated shipowner in database" : (lang === 'fr' ? "Navires sans armateur associé dans la base de données" : "Buques sin empresa armadora asociada en base de datos")}>
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
                    {tPortal('Sin Vincular', lang)} ({radarSummary?.unlinked_count ?? 0})
                  </span>
                </div>
              ) : (
                <div className="owner-radar-pill-bar absolute top-4 left-4 z-20 flex flex-wrap items-center gap-1.5 bg-white/95 backdrop-blur border border-slate-200 text-slate-700 shadow-sm px-3 py-1.5 rounded-xl pointer-events-auto max-w-[calc(100%-2rem)]">
                  <span className="text-xs font-bold text-slate-700 mr-1">{tPortal('Radar GIS Armador:', lang)}</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                    Total: {fleetAisCounts.total}
                  </span>
                  <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200" title={lang === 'en' ? 'Laden vessels' : (lang === 'fr' ? 'Navires en charge' : 'Buques cargados')}>
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#10b981' }}></span>
                    {tPortal('Cargados', lang)} ({fleetAisCounts.laden})
                  </span>
                  <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-800 border border-blue-200" title={lang === 'en' ? 'Vessels in ballast' : (lang === 'fr' ? 'Navires sur lest' : 'Buques en lastre')}>
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#2563eb' }}></span>
                    {tPortal('En lastre', lang)} ({fleetAisCounts.ballast})
                  </span>
                  <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200" title={lang === 'en' ? 'Anchored vessels' : (lang === 'fr' ? 'Navires en rade' : 'Buques fondeados')}>
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#f59e0b' }}></span>
                    {tPortal('Fondeados', lang)} ({fleetAisCounts.anchored})
                  </span>
                  <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200" title={lang === 'en' ? 'Moored vessels' : (lang === 'fr' ? 'Navires à quai' : 'Buques atracados')}>
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#4f46e5' }}></span>
                    {tPortal('Atracados', lang)} ({fleetAisCounts.moored})
                  </span>
                  {fleetAisCounts.unknown > 0 && (
                    <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200" title={lang === 'en' ? 'Vessels without AIS' : (lang === 'fr' ? 'Navires sans AIS' : 'Buques sin telemetría AIS')}>
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: '#64748b' }}></span>
                      {tPortal('Sin AIS', lang)} ({fleetAisCounts.unknown})
                    </span>
                  )}
                </div>
              )}

              {/* Native SeaCharter 3D Globe Canvas Container */}
              <div
                id="owner-fleet-globe-container"
                className="w-full h-full min-h-[350px] relative bg-slate-950 overflow-hidden"
              ></div>
            </div>

            {/* Fleet Cards & Management (Right Column) */}
            <div className="owner-fleet-panel w-full lg:w-[540px] xl:w-[580px] h-full flex flex-col bg-white border-l border-slate-200 overflow-y-auto">
              {/* Mode Switcher: Radar POL vs Mi Flota */}
              {canAccessRadarPol && (
                <div className="p-3 border-b border-slate-200 bg-slate-50/95 sticky top-0 z-20">
                  <div className="inline-flex rounded-xl border border-slate-200 p-1 bg-white shadow-xs w-full gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setControlMode('RADAR_POL');
                        setFocusedImo(null);
                        const targetPol = selectedPol || {
                          name: 'Algeciras',
                          unlocode: 'ESALG',
                          lat: 36.13,
                          lon: -5.44,
                          country_code: 'ES',
                          berth_draft_m: 14.5
                        };
                        if (!selectedPol) setSelectedPol(targetPol);
                        if (radarVessels.length > 0 && window.GlobalFleetGlobe?.updateVessels) {
                          window.GlobalFleetGlobe.updateVessels(radarVessels, OWNER_GLOBE_KEY);
                          window.GlobalFleetGlobe.focusCoordinates?.(Number(targetPol.lat), Number(targetPol.lon), OWNER_GLOBE_KEY, 1.6, 1200);
                        } else {
                          loadPolRadar(targetPol);
                        }
                      }}
                      className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                        controlMode === 'RADAR_POL'
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      <span>📡</span>
                      <span>{tPortal('Radar POL · Armadores', lang)}</span>
                      {radarSummary?.total_candidates !== undefined && (
                        <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                          controlMode === 'RADAR_POL' ? 'bg-blue-700 text-blue-100' : 'bg-slate-200 text-slate-700'
                        }`}>
                          {radarSummary.total_candidates}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setControlMode('MY_FLEET');
                        setFocusedImo(null);
                        if (window.GlobalFleetGlobe?.setRouteSegments) {
                          window.GlobalFleetGlobe.setRouteSegments(null, OWNER_GLOBE_KEY, { persist: false });
                        }
                        if (window.GlobalFleetGlobe?.updateVessels) {
                          const globeFleet = mapVesselsForGlobe(displayedFleet);
                          window.GlobalFleetGlobe.updateVessels(globeFleet, OWNER_GLOBE_KEY);
                          const firstValid = globeFleet.find((v) => Number(v.latitude) && Number(v.longitude));
                          if (firstValid) {
                            window.GlobalFleetGlobe.focusCoordinates?.(Number(firstValid.latitude), Number(firstValid.longitude), OWNER_GLOBE_KEY, 1.3, 1200);
                          }
                        }
                      }}
                      className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                        controlMode === 'MY_FLEET'
                          ? 'bg-blue-600 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                      }`}
                    >
                      <span>🚢</span>
                      <span>{tPortal('Mi Flota', lang)} ({fleet.length})</span>
                    </button>
                  </div>
                </div>
              )}

              {canAccessRadarPol && controlMode === 'RADAR_POL' ? (
                <>
                  {/* Radar POL Controls & Filters */}
                  <div className="p-4 border-b border-slate-200 bg-slate-50/50 space-y-3">
                    {/* Search Port Input */}
                    <div className="relative">
                      <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                        {tPortal('Puerto de Carga (POL) Objetivo', lang)}
                      </label>
                      <div className="relative">
                        <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
                          🔍
                        </span>
                        <input
                          type="text"
                          value={polQuery}
                          onChange={(e) => handlePolQueryChange(e.target.value)}
                          placeholder={selectedPol ? `${selectedPol.name} (${selectedPol.country_code || selectedPol.unlocode || ''}) - ${tPortal('Buscar otro puerto...', lang)}` : (lang === 'fr' ? 'Rechercher port POL (ex : Algésiras, Rotterdam)...' : tPortal('Buscar puerto POL (ej: Algeciras, Rotterdam)...', lang))}
                          className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 font-semibold placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-2xs"
                        />
                        {isSearchingPorts && (
                          <span className="absolute inset-y-0 right-0 pr-3 flex items-center text-xs text-blue-600 animate-spin">
                            ⏳
                          </span>
                        )}
                      </div>

                      {/* Autocomplete Suggestions Dropdown */}
                      {polSuggestions.length > 0 && (
                        <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-30 max-h-56 overflow-y-auto divide-y divide-slate-100">
                          {polSuggestions.map((p) => (
                            <button
                              key={`${p.unlocode}-${p.id}`}
                              type="button"
                              onClick={() => handleSelectPort(p)}
                              className="w-full text-left px-3 py-2 hover:bg-blue-50/80 transition flex items-center justify-between text-xs cursor-pointer"
                            >
                              <div>
                                <span className="font-bold text-slate-900">{p.port_name || p.name}</span>
                                <span className="ml-1.5 text-xs font-mono text-slate-500">[{p.unlocode}]</span>
                                {p.country_code && (
                                  <span className="ml-1 text-xs text-slate-400">· {p.country_code}</span>
                                )}
                              </div>
                              {p.berth_draft_m && (
                                <span className="text-xs font-mono text-emerald-600 font-semibold">
                                  {tPortal('Calado', lang)}: {p.berth_draft_m}m
                                </span>
                              )}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Selected POL Active Tag */}
                    {selectedPol && (
                      <div className="flex items-center justify-between px-3 py-2 bg-blue-50 border border-blue-200 rounded-lg text-xs sm:text-sm">
                        <div className="flex items-center gap-1.5 text-blue-900 font-semibold truncate">
                          <span>⚓</span>
                          <span className="font-bold">{selectedPol.name}</span>
                          <span className="text-xs font-mono text-blue-700">[{selectedPol.unlocode || 'N/A'}]</span>
                          <span className="text-xs text-blue-600">
                            ({Number(selectedPol.lat).toFixed(2)}°, {Number(selectedPol.lon).toFixed(2)}°)
                          </span>
                        </div>
                        {selectedPol.berth_draft_m && (
                          <span className="text-xs font-mono bg-blue-100 text-blue-800 px-2 py-0.5 rounded font-bold shrink-0">
                            {tPortal('Máx', lang)}: {selectedPol.berth_draft_m}m
                          </span>
                        )}
                      </div>
                    )}

                    {/* Radius Filter Pills */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-bold text-slate-500 uppercase">{tPortal('Radio de Proximidad', lang)}</span>
                        <span className="text-xs sm:text-sm font-mono text-blue-600 font-bold">{radarRadius} NM</span>
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        {[150, 350, 600, 1000].map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => {
                              setRadarRadius(r);
                              loadPolRadar(selectedPol, r, radarMinDwt, radarMaxDwt, radarMaxDraft);
                            }}
                            className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-bold transition cursor-pointer text-center ${
                              radarRadius === r
                                ? 'bg-blue-600 text-white shadow-2xs'
                                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            {r} NM
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Optional Filters: DWT & Draft */}
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase">Min DWT</label>
                        <input
                          type="number"
                          placeholder={lang === 'en' ? 'e.g. 20000' : (lang === 'fr' ? 'Ex : 20000' : 'Ej: 20000')}
                          value={radarMinDwt}
                          onChange={(e) => setRadarMinDwt(e.target.value)}
                          className="w-full mt-0.5 px-2 py-1.5 bg-white border border-slate-200 rounded text-xs text-slate-900 placeholder:text-slate-400 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase">Max DWT</label>
                        <input
                          type="number"
                          placeholder={lang === 'en' ? 'e.g. 80000' : (lang === 'fr' ? 'Ex : 80000' : 'Ej: 80000')}
                          value={radarMaxDwt}
                          onChange={(e) => setRadarMaxDwt(e.target.value)}
                          className="w-full mt-0.5 px-2 py-1.5 bg-white border border-slate-200 rounded text-xs text-slate-900 placeholder:text-slate-400 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 uppercase">{tPortal('Calado Máx (m)', lang)}</label>
                        <input
                          type="number"
                          step="0.1"
                          placeholder={lang === 'en' ? 'e.g. 13.5' : (lang === 'fr' ? 'Ex : 13.5' : 'Ej: 13.5')}
                          value={radarMaxDraft}
                          onChange={(e) => setRadarMaxDraft(e.target.value)}
                          className="w-full mt-0.5 px-2 py-1.5 bg-white border border-slate-200 rounded text-xs text-slate-900 placeholder:text-slate-400 font-mono"
                        />
                      </div>
                    </div>

                    {/* Operational Toggles: Anchored & Ballast */}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          const next = !radarOnlyAnchored;
                          setRadarOnlyAnchored(next);
                          loadPolRadar(selectedPol, radarRadius, radarMinDwt, radarMaxDwt, radarMaxDraft, next, radarOnlyBallast);
                        }}
                        className={`flex-1 py-2 px-3 rounded-lg text-xs sm:text-sm font-bold border transition flex items-center justify-center gap-1.5 cursor-pointer ${
                          radarOnlyAnchored
                            ? 'bg-purple-50 text-purple-700 border-purple-300 shadow-2xs'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <span>⚓</span>
                        <span>{tPortal('Solo fondeados', lang)}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const next = !radarOnlyBallast;
                          setRadarOnlyBallast(next);
                          loadPolRadar(selectedPol, radarRadius, radarMinDwt, radarMaxDwt, radarMaxDraft, radarOnlyAnchored, next);
                        }}
                        className={`flex-1 py-2 px-3 rounded-lg text-xs sm:text-sm font-bold border transition flex items-center justify-center gap-1.5 cursor-pointer ${
                          radarOnlyBallast
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300 shadow-2xs'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <span>📦</span>
                        <span>{tPortal('Solo en lastre', lang)}</span>
                      </button>
                    </div>

                    {/* Filter Trigger Button */}
                    <button
                      type="button"
                      onClick={() => loadPolRadar(selectedPol, radarRadius, radarMinDwt, radarMaxDwt, radarMaxDraft, radarOnlyAnchored, radarOnlyBallast)}
                      disabled={isRadarLoading}
                      className="w-full py-2 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold transition flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50"
                    >
                      {isRadarLoading ? (
                        <>
                          <span className="animate-spin text-xs">⏳</span>
                          <span>{tPortal('Explorando AIS & Armadores...', lang)}</span>
                        </>
                      ) : (
                        <>
                          <span>🎯</span>
                          <span>{tPortal('Actualizar Radar POL', lang)}</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Radar Summary Counters */}
                  <div className="p-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-1.5 text-xs">
                    <span className="font-bold text-slate-700">
                      {radarVessels.length} {tPortal('buques candidatos', lang)}
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold border border-emerald-200 text-xs" title={lang === 'en' ? "Shipowner with active account in Portal" : "Armador con cuenta activa en Portal"}>
                        ● {tPortal('Portal', lang)}: {radarSummary?.portal_owner_count ?? 0}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-bold border border-blue-200 text-xs" title={lang === 'en' ? "Shipowner with verified email in CRM" : "Armador con email verificado en CRM"}>
                        ● {tPortal('CRM Email', lang)}: {radarSummary?.crm_email_ready_count ?? 0}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-700 font-bold border border-amber-200 text-xs" title={lang === 'en' ? "Shipowner in CRM without email" : "Armador en CRM sin email"}>
                        ▲ {tPortal('Sin Email', lang)}: {radarSummary?.crm_owner_no_email_count ?? 0}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 font-bold border border-slate-200 text-xs" title={lang === 'en' ? "Vessel without linked owner" : "Sin armador vinculado"}>
                        ○ {tPortal('Sin Vincular', lang)}: {radarSummary?.unlinked_count ?? 0}
                      </span>
                      {(radarSummary?.ballast_count != null || radarSummary?.ballastCount != null) && (
                        <span className="px-2 py-0.5 rounded bg-teal-50 text-teal-700 font-bold border border-teal-200 text-xs" title={lang === 'en' ? "Estimated in ballast via AIS" : "En lastre estimado AIS"}>
                          📦 {tPortal('Lastre', lang)}: {radarSummary?.ballast_count ?? radarSummary?.ballastCount ?? 0}
                        </span>
                      )}
                      {(radarSummary?.anchored_count != null || radarSummary?.anchoredCount != null) && (
                        <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-700 font-bold border border-purple-200 text-xs" title={lang === 'en' ? "Anchored vessels" : "Fondeados"}>
                          ⚓ {tPortal('Fondeados', lang)}: {radarSummary?.anchored_count ?? radarSummary?.anchoredCount ?? 0}
                        </span>
                      )}
                    </div>
                  </div>

                  {radarNotice && (
                    <div className="mx-4 mt-3 p-3 bg-sky-50 border border-sky-200 text-sky-800 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <span>ℹ️</span>
                        <span>{radarNotice}</span>
                      </span>
                      <button type="button" onClick={() => setRadarNotice('')} className="text-sky-500 hover:text-sky-700 font-bold ml-2 cursor-pointer">✕</button>
                    </div>
                  )}

                  {/* Banner de Expansión Automática por Anillos */}
                  {radarSummary?.expanded_search && (
                    <div className="mx-4 mt-3 p-3.5 bg-amber-50 border border-amber-300 text-amber-900 rounded-xl text-xs sm:text-sm font-semibold flex items-start gap-2.5 shadow-sm">
                      <span className="text-lg">⚠️</span>
                      <div className="flex-1 space-y-1">
                        <p>
                          {lang === 'en'
                            ? `No suitable vessels within <150 NM of ${selectedPol?.name || 'POL'}. Search expanded to zone (${radarSummary?.effective_radius_nm || 350} NM): ${radarVessels.length} candidates found in nearby ports${
                                radarSummary?.nearby_ports_summary?.length
                                  ? ` (${radarSummary.nearby_ports_summary.map((p) => `${p.port_name}: ${p.vessel_count} ${p.vessel_count === 1 ? 'vessel' : 'vessels'} ~${p.min_ballast_days}d`).join(', ')})`
                                  : ''
                              }.`
                            : `Sin buques aptos a <150 MN de ${selectedPol?.name || 'POL'}. Búsqueda ampliada a zona (${radarSummary?.effective_radius_nm || 350} MN): ${radarVessels.length} candidatos encontrados en puertos cercanos${
                                radarSummary?.nearby_ports_summary?.length
                                  ? ` (${radarSummary.nearby_ports_summary.map((p) => `${p.port_name}: ${p.vessel_count} ${p.vessel_count === 1 ? 'buque' : 'buques'} ~${p.min_ballast_days}d`).join(', ')})`
                                  : ''
                              }.`}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Candidates Vessel Cards List */}
                  <div className="p-4 space-y-3 flex-1">
                    {isRadarLoading && radarVessels.length === 0 ? (
                      <div className="p-8 text-center text-slate-400 space-y-2">
                        <div className="animate-spin text-2xl">📡</div>
                        <p className="text-xs font-semibold">{tPortal('Calculando distancias y lastres al POL...', lang)}</p>
                      </div>
                    ) : radarVessels.length === 0 ? (
                      <div className="p-8 text-center border-2 border-dashed border-slate-200 rounded-xl text-slate-400 space-y-1">
                        <p className="text-sm font-semibold text-slate-600">{lang === 'en' ? `No vessels detected within ${radarRadius} NM` : (lang === 'fr' ? `Aucun navire détecté dans un rayon de ${radarRadius} NM` : `No se detectaron buques en ${radarRadius} NM`)}</p>
                        <p className="text-xs text-slate-400">{tPortal('Pruebe a ampliar el radio a 600 o 1000 NM, o cambiar los filtros de DWT.', lang)}</p>
                      </div>
                    ) : (
                      radarVessels.map((v) => {
                        const isFocused = focusedImo && String(focusedImo) === String(v.imo_number);
                        const isPortalOwner = v.dispatch_readiness === 'PORTAL_OWNER';
                        const isCrmReady = v.dispatch_readiness === 'CRM_EMAIL_READY';
                        const isCrmNoEmail = v.dispatch_readiness === 'CRM_OWNER_NO_EMAIL';
                        const isUnlinked = v.dispatch_readiness === 'UNLINKED';

                        return (
                          <div
                            key={v.id || v.imo_number}
                            onClick={() => handleFocusVessel(v)}
                            className={`p-4 rounded-xl border transition-all cursor-pointer ${
                              isFocused
                                ? 'border-blue-500 bg-blue-50/40 shadow-md ring-2 ring-blue-300'
                                : 'border-slate-200 bg-white hover:border-slate-300 shadow-sm'
                            }`}
                          >
                            {/* Header: Vessel Name, IMO, Flag */}
                            <div className="flex items-start justify-between gap-3 mb-2">
                              <div>
                                <div className="flex items-center gap-2">
                                  <h3 className="text-base font-extrabold text-slate-900 uppercase">
                                    {v.vessel_name}
                                  </h3>
                                  <span className="text-xs sm:text-sm font-mono text-slate-500 font-semibold">
                                    {v.imo_number ? `IMO ${v.imo_number}` : `MMSI ${v.mmsi || 'N/D'}`}
                                  </span>
                                </div>
                                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                                  {v.vessel_type} · {v.dwt ? `${Number(v.dwt).toLocaleString('es-ES')} DWT` : 'DWT N/D'}
                                  {v.flag ? ` · ${tPortal('Pabellón', lang)} ${v.flag}` : ''}
                                </p>
                              </div>

                              {/* Readiness Badge */}
                              <div className="shrink-0 flex flex-col items-end gap-1">
                                {v.search_ring === 1 && (
                                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 inline-flex items-center gap-1">
                                    <span>🟢</span>
                                    <span>{tPortal('Prompt en POL', lang)}</span>
                                  </span>
                                )}
                                {(v.search_ring === 2 || v.search_ring === 3) && (
                                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300 inline-flex items-center gap-1">
                                    <span>🟡</span>
                                    <span>
                                      {tPortal('Zona / Lastre', lang)}
                                      {v.nearest_port_name ? ` · ${tPortal('cerca de', lang)} ${v.nearest_port_name}` : ''}
                                      {(v.estimated_ballast_days != null || v.ballast_days != null) ? ` (~${v.estimated_ballast_days ?? v.ballast_days} ${tPortal('días', lang)})` : ''}
                                    </span>
                                  </span>
                                )}
                                {isPortalOwner && (
                                  <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-300">
                                    ● {tPortal('ARMADOR EN PORTAL', lang)}
                                  </span>
                                )}
                                {isCrmReady && (
                                  <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-blue-300">
                                    ● {tPortal('CRM CON EMAIL', lang)}
                                  </span>
                                )}
                                {isCrmNoEmail && (
                                  <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-300">
                                    ▲ {tPortal('CRM SIN EMAIL', lang)}
                                  </span>
                                )}
                                {isUnlinked && (
                                  <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600 border border-slate-300">
                                    ○ {tPortal('SIN VINCULAR', lang)}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Metrics Grid */}
                            <div className="grid grid-cols-2 gap-2 text-xs py-2 border-y border-slate-100 bg-slate-50/60 rounded-lg px-2.5 my-2">
                              <div>
                                <span className="text-[11px] font-bold text-slate-500 uppercase block tracking-wider">{tPortal('DISTANCIA POL', lang)}</span>
                                <span className="font-mono font-bold text-blue-700 text-sm">
                                  {v.distance_nm} NM
                                </span>
                              </div>
                              <div>
                                <span className="text-[11px] font-bold text-slate-500 uppercase block tracking-wider">{tPortal('LASTRE ESTIMADO', lang)}</span>
                                <span className="font-mono font-bold text-slate-800 text-sm">
                                  ~{v.ballast_days} {tPortal('días', lang)} <span className="text-xs font-normal text-slate-500">({v.speed_knots || 11.5} kn)</span>
                                </span>
                              </div>
                              <div>
                                <span className="text-[11px] font-bold text-slate-500 uppercase block tracking-wider">{tPortal('CALADO ACTUAL', lang)}</span>
                                <span className="font-mono text-slate-800 font-bold text-sm">
                                  {v.current_draught_m != null
                                    ? `AIS ${v.current_draught_m} m / ${tPortal('Máx', lang)} ${v.draft_meters || (lang === 'en' ? 'N/A' : 'N/D')} m`
                                    : (v.draft_meters ? `${v.draft_meters} m` : (lang === 'en' ? 'N/A' : 'N/D'))}
                                </span>
                              </div>
                              <div>
                                <span className="text-[11px] font-bold text-slate-500 uppercase block tracking-wider">{tPortal('ARMADOR / GESTOR', lang)}</span>
                                <span className="font-bold text-slate-800 text-sm truncate block" title={v.owner_name || v.owner_company_name || v.owner_manager || ''}>
                                  {v.owner_name || v.owner_company_name || v.owner_manager || tPortal('Sin registrar', lang)}
                                </span>
                              </div>
                            </div>

                            {/* Destination / Last seen info */}
                            <div className="text-xs sm:text-sm text-slate-600 flex items-center justify-between pb-2 flex-wrap gap-1.5">
                              <span className="flex items-center gap-1.5 flex-wrap">
                                {v.current_destination && (
                                  <span><strong>{tPortal('Destino AIS', lang)}:</strong> {v.current_destination}</span>
                                )}
                                {Boolean(v.is_anchored) && (
                                  <span className="inline-flex items-center gap-0.5 px-2 py-1 rounded text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200">
                                    {tPortal('⚓ Fondeado', lang)}
                                  </span>
                                )}
                                {v.load_condition === 'BALLAST' && (
                                  <span className="inline-flex items-center gap-0.5 px-2 py-1 rounded text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    {tPortal('📦 En lastre (est. AIS)', lang)}
                                  </span>
                                )}
                                {v.load_condition === 'PARTIAL' && (
                                  <span className="inline-flex items-center gap-0.5 px-2 py-1 rounded text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                    {tPortal('⚖ Carga parcial (est.)', lang)}
                                  </span>
                                )}
                                {v.load_condition === 'LADEN' && (
                                  <span className="inline-flex items-center gap-0.5 px-2 py-1 rounded text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                    {tPortal('🚢 Cargado (est. AIS)', lang)}{Boolean(v.is_anchored) ? ` · ${tPortal('En rada (posible descarga)', lang)}` : ''}
                                  </span>
                                )}
                              </span>
                              {v.status && (
                                <span className="font-mono text-xs text-slate-400">
                                  {tPortal('Estado', lang)}: {v.status}
                                </span>
                              )}
                            </div>

                            {/* Action Buttons: Ver en Globo + DataBridge + WhatsApp + Avisar Armador */}
                            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 flex-wrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleFocusVessel(v);
                                }}
                                className="py-2 px-3 text-xs sm:text-sm font-bold text-slate-700 hover:text-blue-600 rounded-lg border border-slate-200 hover:bg-slate-50 transition flex items-center gap-1 cursor-pointer"
                                title={lang === 'en' ? "Focus vessel on 3D Globe" : "Centrar buque en el Globo 3D"}
                              >
                                <span>🌍</span>
                                <span>{tPortal('Ver en Globo', lang)}</span>
                              </button>

                              <div className="flex items-center gap-1.5 flex-wrap">
                                {isInternalAdmin && v.imo_number && (
                                  <button
                                    type="button"
                                    onClick={(e) => handleOpenDataBridgeForVessel(v, e)}
                                    className="py-2 px-3 text-xs sm:text-sm font-bold bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-300 rounded-lg transition flex items-center gap-1 shadow-2xs cursor-pointer"
                                    title={`Abrir DataBridge para IMO ${v.imo_number}`}
                                  >
                                    <span>📊 DataBridge</span>
                                  </button>
                                )}

                                {/* WhatsApp button if phone exists */}
                                {(v.contact_phone || v.whatsapp_phone) && (
                                  <a
                                    href={`https://wa.me/${String(v.whatsapp_phone || v.contact_phone).replace(/\D/g, '')}?text=${encodeURIComponent(generateContactTemplate(v, selectedPol, contactTemplateLang).whatsapp)}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="py-2 px-3 rounded-lg text-xs sm:text-sm font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition flex items-center gap-1 shadow-2xs"
                                    title={lang === 'en' ? 'Send WhatsApp message' : 'Enviar mensaje de WhatsApp'}
                                  >
                                    <span>💬</span>
                                    <span>WhatsApp</span>
                                  </a>
                                )}

                                {/* Avisar Armador main button */}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleOpenContactModal(v);
                                  }}
                                  className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer ${
                                    isPortalOwner || isCrmReady
                                      ? 'bg-blue-600 hover:bg-blue-700 text-white'
                                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                                  }`}
                                >
                                  <span>📨</span>
                                  <span>{isPortalOwner ? tPortal('Avisar Armador (Portal)', lang) : isCrmReady ? tPortal('Avisar Armador (Email)', lang) : tPortal('Datos de Contacto', lang)}</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              ) : (
                <>
                  {/* Fleet Toolbar - Consolidada en una sola fila y 2 filas compactas balanceadas */}
                  <div className="p-3 border-b border-slate-200 bg-white sticky top-0 z-10 flex flex-col gap-2.5 shadow-xs">
                    {/* Fila 1: Buscador ancho completo + Alta Buque */}
                    <div className="flex items-center gap-2 w-full">
                      <div className="relative flex-1 min-w-0">
                        <span className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
                          🔍
                        </span>
                        <input
                          type="text"
                          value={fleetSearchQuery}
                          onChange={(e) => setFleetSearchQuery(e.target.value)}
                          placeholder={lang === 'fr' ? 'Rechercher navire, IMO, port ou destination...' : tPortal('Buscar buque, IMO, puerto o destino...', lang)}
                          className="w-full pl-8 pr-7 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-xs text-slate-900 font-medium placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-2xs"
                        />
                        {fleetSearchQuery && (
                          <button
                            type="button"
                            onClick={() => setFleetSearchQuery('')}
                            className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-xs text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            ✕
                          </button>
                        )}
                      </div>

                      {/* Alta Buque (IMO) */}
                      <button
                        type="button"
                        onClick={() => setShowAddVesselModal(true)}
                        style={{ backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' }}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold !bg-blue-600 hover:!bg-blue-700 !text-white transition flex items-center gap-1.5 shadow-xs cursor-pointer shrink-0"
                      >
                        <span>+</span>
                        <span>{lang === 'fr' ? '+ Ajouter Navire (IMO)' : tPortal('Alta Buque (IMO)', lang)}</span>
                      </button>
                    </div>

                    {/* Fila 2: Selector compacto AIS (izquierda) + 3 píldoras rápidas (derecha) */}
                    <div className="flex items-center justify-between gap-2 w-full flex-wrap text-xs">
                      {/* Selector compacto de estado AIS: Todos / Navegando / En Puerto / Fondeado / Sin Señal */}
                      <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1 text-xs">
                        <span className="text-[11px] font-bold text-slate-500">AIS:</span>
                        <select
                          value={fleetAisFilter}
                          onChange={(e) => setFleetAisFilter(e.target.value)}
                          className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none cursor-pointer"
                        >
                          <option value="ALL">{tPortal('Todos', lang)}</option>
                          <option value="UNDERWAY">{tPortal('Navegando', lang)}</option>
                          <option value="IN_PORT">{tPortal('En Puerto', lang)}</option>
                          <option value="ANCHORED">{tPortal('Fondeado', lang)}</option>
                          <option value="NO_SIGNAL">{tPortal('Sin Señal', lang)}</option>
                        </select>
                      </div>

                      {/* 3 píldoras rápidas: Todos, Open, En Lastre */}
                      <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setFilterCategory('ALL');
                            if (fleetAisFilter === 'BALLAST') setFleetAisFilter('ALL');
                          }}
                          className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition text-[11px] ${
                            filterCategory === 'ALL' && fleetAisFilter !== 'BALLAST'
                              ? 'bg-white text-slate-900 shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {tPortal('Todos', lang)} ({fleet.length})
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setFilterCategory('OPEN');
                            if (fleetAisFilter === 'BALLAST') setFleetAisFilter('ALL');
                          }}
                          className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition text-[11px] ${
                            filterCategory === 'OPEN'
                              ? 'bg-emerald-600 text-white shadow-2xs'
                              : 'text-emerald-700 hover:text-emerald-900'
                          }`}
                        >
                          Open ({fleetStatusCounts.openCount})
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setFilterCategory('ALL');
                            setFleetAisFilter('BALLAST');
                          }}
                          className={`px-2.5 py-1 rounded-md font-bold cursor-pointer transition text-[11px] ${
                            fleetAisFilter === 'BALLAST'
                              ? 'bg-blue-600 text-white shadow-2xs'
                              : 'text-blue-700 hover:text-blue-900'
                          }`}
                        >
                          {tPortal('En Lastre', lang)} ({fleetAisCounts.ballast})
                        </button>
                      </div>
                    </div>
                  </div>

              {/* Fleet List */}
              <div className="p-4 space-y-3 flex-1">
                {displayedFleet.length === 0 ? (
                  <div className="p-8 text-center border-2 border-dashed border-slate-200 rounded-xl text-slate-400">
                    <p className="text-sm font-semibold">{tPortal('No hay buques en esta categoría o filtro.', lang)}</p>
                  </div>
                ) : (
                  displayedFleet.map((v) => {
                    const isEditing = editingPosId === v.id;
                    const isOpen = v.statusCategory === 'OPEN';
                    const isFocused = focusedImo && String(focusedImo) === String(v.imoNumber || v.imo);

                    return (
                      <div
                        key={v.id}
                        onClick={() => handleFocusVessel(v)}
                        className={`p-4 rounded-xl border transition-all cursor-pointer ${
                          isFocused
                            ? 'border-blue-500 bg-blue-50/40 shadow-md ring-2 ring-blue-300'
                            : 'border-slate-200 bg-white hover:border-slate-300 shadow-sm'
                        }`}
                      >
                        {/* Header */}
                        <div className="flex items-start justify-between gap-3 mb-2.5">
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-sm font-bold text-slate-900 uppercase">{v.vesselName}</h3>
                              <span className="text-[10px] font-mono text-slate-500 font-semibold">IMO {v.imoNumber}</span>
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5">
                              {v.dwtRangeLabel} · {v.vesselType} · {v.flag ? `${lang === 'en' ? 'Flag' : (lang === 'fr' ? 'Pavillon' : 'Pabellón')} ${v.flag}` : (lang === 'en' ? 'International Flag' : (lang === 'fr' ? 'Pavillon International' : 'Pabellón Internacional'))}
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 flex-wrap justify-end">
                            {/* AIS Telemetry Condition Badge */}
                            {(() => {
                              const intel = v.aisIntelligence;
                              if (!intel || intel.operationalState === 'UNKNOWN') {
                                return (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-500 border border-slate-200 inline-flex items-center gap-1">
                                    <span>○</span>
                                    <span>{lang === 'en' ? 'NO AIS' : (lang === 'fr' ? 'SANS AIS' : 'Sin AIS')}</span>
                                  </span>
                                );
                              }
                              let colorClass = 'bg-slate-100 text-slate-600 border-slate-200';
                              let dotIcon = '●';
                              if (intel.operationalState === 'MOORED') {
                                colorClass = 'bg-indigo-50 text-indigo-700 border-indigo-200';
                                dotIcon = '🏢';
                              } else if (intel.operationalState === 'ANCHORED') {
                                colorClass = 'bg-amber-50 text-amber-800 border-amber-200';
                                dotIcon = '⚓';
                              } else if (intel.loadCondition === 'BALLAST') {
                                colorClass = 'bg-blue-50 text-blue-700 border-blue-200';
                                dotIcon = '🔵';
                              } else if (intel.loadCondition === 'LADEN' || intel.loadCondition === 'PART_LADEN') {
                                colorClass = 'bg-emerald-50 text-emerald-800 border-emerald-200';
                                dotIcon = '🟢';
                              }
                              const statusLabelDisplay = lang === 'fr'
                                ? (intel.operationalState === 'MOORED' ? 'À QUAI' : (intel.operationalState === 'ANCHORED' ? 'EN RADE' : (intel.loadCondition === 'BALLAST' ? 'SUR LEST' : (intel.loadCondition === 'LADEN' || intel.loadCondition === 'PART_LADEN' ? 'EN CHARGE' : 'EN MER'))))
                                : intel.statusLabel;
                              return (
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border inline-flex items-center gap-1 ${colorClass}`}>
                                  <span>{dotIcon}</span>
                                  <span>{statusLabelDisplay}</span>
                                </span>
                              );
                            })()}

                            {/* Honest Commercial Status Badge */}
                            {(() => {
                              if (v.isOpenConfirmed) {
                                return (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    ● OPEN
                                  </span>
                                );
                              }
                              if (v.commercialAvailability === 'IN_VOYAGE_AIS') {
                                return (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-700 border border-slate-300">
                                    {lang === 'en' ? 'In voyage (AIS)' : (lang === 'fr' ? 'EN MER' : 'En viaje (AIS)')}
                                  </span>
                                );
                              }
                              if (v.commercialAvailability === 'CANDIDATE_OPEN_AIS') {
                                return (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-cyan-50 text-cyan-800 border border-cyan-200">
                                    {lang === 'en' ? 'Candidate Open (AIS)' : (lang === 'fr' ? 'CANDIDAT OPEN' : 'Posible Open (AIS)')}
                                  </span>
                                );
                              }
                              if (v.commercialAvailability === 'EN_OPERATIVA' || v.statusCategory === 'EN_OPERATIVA') {
                                return (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-50 text-amber-700 border border-amber-200">
                                    ▲ {lang === 'en' ? 'OPERATIONAL' : (lang === 'fr' ? 'EN OPÉRATION' : 'EN OPERATIVA')}
                                  </span>
                                );
                              }
                              return (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-slate-100 text-slate-500 border border-slate-200">
                                  {lang === 'en' ? 'Unconfirmed' : (lang === 'fr' ? 'NON CONFIRMÉ' : 'Sin confirmar')}
                                </span>
                              );
                            })()}
                          </div>
                        </div>

                        {/* Bloque compacto de Telemetría AIS */}
                        <div className="my-2 p-2.5 rounded-lg bg-slate-50/80 border border-slate-200/80 space-y-2 text-xs">
                          {/* Calado real: barra fina de progreso + texto 8.1m / 9.5m (85%) */}
                          <div>
                            <div className="flex items-center justify-between text-xs mb-1">
                              <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                                {lang === 'fr' ? "TIRANT D'EAU AIS" : tPortal('Calado AIS', lang)}
                              </span>
                              {typeof v.aisIntelligence?.draftPct === 'number' && v.aisIntelligence?.currentDraught && v.aisIntelligence?.maxDraft ? (
                                <span className="font-mono font-bold text-slate-800 text-[11px]">
                                  {v.aisIntelligence.currentDraught}m / {v.aisIntelligence.maxDraft}m ({v.aisIntelligence.draftPct}%)
                                </span>
                              ) : (
                                <span className="text-slate-400 italic text-[11px]">
                                  {lang === 'en' ? 'AIS draft n/a' : (lang === 'fr' ? "Tirant d'eau AIS n/d" : 'Calado AIS n/d')}
                                </span>
                              )}
                            </div>
                            {typeof v.aisIntelligence?.draftPct === 'number' && (
                              <div className="w-full bg-slate-200/70 h-1.5 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    v.aisIntelligence.loadCondition === 'LADEN'
                                      ? 'bg-emerald-600'
                                      : v.aisIntelligence.loadCondition === 'PART_LADEN'
                                      ? 'bg-amber-500'
                                      : 'bg-blue-600'
                                  }`}
                                  style={{ width: `${v.aisIntelligence.draftPct}%` }}
                                />
                              </div>
                            )}
                          </div>

                          {/* Destino real AIS + velocidad + ETA + frescura */}
                          <div className="flex items-center justify-between gap-1.5 flex-wrap pt-0.5 border-t border-slate-200/60">
                            <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                              {v.aisIntelligence?.cleanDestination ? (
                                <span
                                  className="font-bold text-slate-800 flex items-center gap-1"
                                  title={
                                    v.aisIntelligence.rawDestination && v.aisIntelligence.rawDestination !== v.aisIntelligence.cleanDestination
                                      ? `AIS original: ${v.aisIntelligence.rawDestination}`
                                      : undefined
                                  }
                                >
                                  <span className="text-blue-600">➔</span>
                                  <span>{v.aisIntelligence.cleanDestination}</span>
                                </span>
                              ) : (
                                <span className="text-slate-400 italic">
                                  {lang === 'en' ? 'Destination n/a' : (lang === 'fr' ? 'Destination n/d' : 'Destino n/d')}
                                </span>
                              )}

                              {v.aisIntelligence?.isForOrders && (
                                <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                  FOR ORDERS
                                </span>
                              )}

                              {typeof v.aisIntelligence?.sog === 'number' && (
                                <span className="font-mono text-slate-600 font-bold">
                                  {v.aisIntelligence.sog} kn
                                </span>
                              )}

                              {v.aisIntelligence?.eta && (
                                <span className="text-slate-500 font-mono text-[10px]">
                                  ETA: {String(v.aisIntelligence.eta).slice(0, 10)}
                                </span>
                              )}
                            </div>

                            {/* Indicador de frescura */}
                            {(v.aisIntelligence?.isStale || !v.aisIntelligence?.aisUpdatedAt) && (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-slate-100 text-slate-500 border border-slate-200">
                                {v.aisIntelligence?.aisAgeMinutes && v.aisIntelligence.aisAgeMinutes > 1440
                                  ? 'AIS >24h'
                                  : (lang === 'en' ? 'No recent AIS' : (lang === 'fr' ? 'Sans AIS récent' : 'Sin AIS reciente'))}
                              </span>
                            )}
                          </div>

                          {/* Panel de detalle ampliado cuando el buque está enfocado / seleccionado */}
                          {isFocused && (
                            <div className="pt-2 border-t border-blue-200 text-[11px] text-slate-600 space-y-1 bg-blue-50/50 -mx-2.5 -mb-2.5 p-2.5 rounded-b-lg">
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-blue-900">{tPortal('Posición Telemetría', lang)}:</span>
                                <span className="font-mono text-slate-800">
                                  {v.latitude && v.longitude ? `${Number(v.latitude).toFixed(3)}°, ${Number(v.longitude).toFixed(3)}°` : 'N/D'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="font-semibold text-blue-900">{tPortal('Estado AIS Bruto', lang)}:</span>
                                <span className="font-mono text-slate-700">{v.aisIntelligence?.navStatus ?? 'N/D'}</span>
                              </div>
                              {v.aisIntelligence?.rawDestination && v.aisIntelligence.rawDestination !== v.aisIntelligence.cleanDestination && (
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold text-blue-900">{tPortal('Texto Destino AIS', lang)}:</span>
                                  <span className="font-mono text-slate-700 truncate max-w-[200px]" title={v.aisIntelligence.rawDestination}>
                                    {v.aisIntelligence.rawDestination}
                                  </span>
                                </div>
                              )}
                              {v.aisIntelligence?.aisAgeMinutes !== null && v.aisIntelligence?.aisAgeMinutes !== undefined && (
                                <div className="flex items-center justify-between">
                                  <span className="font-semibold text-blue-900">{tPortal('Última señal recibida', lang)}:</span>
                                  <span className="text-slate-700">
                                    {v.aisIntelligence.aisAgeMinutes < 60
                                      ? `${v.aisIntelligence.aisAgeMinutes} min`
                                      : `${Math.round(v.aisIntelligence.aisAgeMinutes / 60)} h`}
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Banner compacto de Sugerencia AIS en 1 clic */}
                        {v.openSuggestion && !v.isOpenConfirmed && !isEditing && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="my-2 p-2.5 rounded-lg border text-xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2"
                            style={{ backgroundColor: '#f0f9ff', borderColor: '#bae6fd', color: '#0c4a6e' }}
                          >
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sky-600 font-bold">💡</span>
                              <span className="font-semibold text-slate-900">
                                Sugerencia AIS: ¿Declarar Open en{' '}
                                <strong className="text-sky-950 font-bold">
                                  {v.openSuggestion.suggestedPort || 'puerto a indicar'}
                                </strong>
                                {v.openSuggestion.suggestedDate ? ` para el ${v.openSuggestion.suggestedDate}` : ''}?
                              </span>
                              {v.openSuggestion.reason && (
                                <span className="text-[10px] text-sky-700 block sm:inline w-full sm:w-auto">
                                  ({v.openSuggestion.reason})
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                              <button
                                type="button"
                                onClick={(e) => handleAdjustOpenSuggestion(v, e)}
                                className="px-2 py-1 text-[11px] font-semibold rounded border border-sky-200 bg-white hover:bg-sky-50 text-sky-800 transition cursor-pointer shadow-2xs"
                              >
                                Ajustar
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleConfirmOpenSuggestion(v, e)}
                                className="px-2.5 py-1 text-[11px] font-bold rounded bg-sky-600 hover:bg-sky-700 text-white transition cursor-pointer shadow-2xs flex items-center gap-1"
                              >
                                <span>✓</span>
                                <span>Confirmar Open</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Quick Edit Mode vs Read Mode */}
                        {isEditing ? (
                          <div className="space-y-2.5 pt-2 border-t border-slate-100" onClick={(e) => e.stopPropagation()}>
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div>
                                <label className="block text-[10px] font-bold text-slate-500 uppercase">{lang === 'fr' ? 'PORT OPEN' : tPortal('Puerto Open', lang)}</label>
                                <input
                                  type="text"
                                  value={editForm.open_port ?? v.openPort}
                                  onChange={(e) => setEditForm({ ...editForm, open_port: e.target.value })}
                                  className="w-full mt-1 bg-white border border-slate-300 rounded px-2 py-1 text-slate-900 font-medium focus:ring-1 focus:ring-blue-500"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-500 uppercase">{lang === 'fr' ? 'DATE OPEN' : tPortal('Fecha Open', lang)}</label>
                                <input
                                  type="date"
                                  value={editForm.open_date ?? v.openDate}
                                  onChange={(e) => setEditForm({ ...editForm, open_date: e.target.value })}
                                  className="w-full mt-1 bg-white border border-slate-300 rounded px-2 py-1 text-slate-900 font-medium focus:ring-1 focus:ring-blue-500"
                                />
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div>
                                <label className="block text-[10px] font-bold text-slate-500 uppercase">{lang === 'fr' ? 'STATUT COMMERCIAL' : tPortal('Estado Comercial', lang)}</label>
                                <select
                                  value={editForm.commercial_status ?? v.commercialStatus}
                                  onChange={(e) => setEditForm({ ...editForm, commercial_status: e.target.value })}
                                  className="w-full mt-1 bg-white border border-slate-300 rounded px-2 py-1 text-slate-900 font-medium focus:ring-1 focus:ring-blue-500"
                                >
                                  <option value="OPEN">OPEN</option>
                                  <option value="ON_SUBS">ON_SUBS</option>
                                  <option value="FIXED">FIXED</option>
                                  <option value="IN_PORT">IN_PORT</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[10px] font-bold text-slate-500 uppercase">{lang === 'fr' ? 'ZONE PUBLIQUE' : tPortal('Zona Pública', lang)}</label>
                                <input
                                  type="text"
                                  placeholder={lang === 'en' ? 'Chartering Zone' : (lang === 'fr' ? 'Zone Affrètement' : 'Zona Fletamento')}
                                  value={editForm.public_zone_label ?? v.publicZoneLabel}
                                  onChange={(e) => setEditForm({ ...editForm, public_zone_label: e.target.value })}
                                  className="w-full mt-1 bg-white border border-slate-300 rounded px-2 py-1 text-slate-900 font-medium focus:ring-1 focus:ring-blue-500"
                                />
                              </div>
                            </div>

                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 uppercase">{lang === 'fr' ? 'NOTES OPÉRATIONNELLES' : tPortal('Notas Operativas', lang)}</label>
                              <textarea
                                rows={2}
                                value={editForm.notes ?? v.notes}
                                onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                                className="w-full mt-1 bg-white border border-slate-300 rounded px-2 py-1 text-slate-900 text-xs focus:ring-1 focus:ring-blue-500"
                              />
                            </div>

                            <div className="flex items-center justify-end gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => setEditingPosId(null)}
                                className="px-2.5 py-1 text-xs rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                              >
                                {lang === 'en' ? 'Cancel' : (lang === 'fr' ? 'Annuler' : 'Cancelar')}
                              </button>
                              <button
                                type="button"
                                disabled={isSavingEdit}
                                onClick={() => handleSaveEdit(v.id)}
                                style={{ backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' }}
                                className="px-3 py-1 text-xs rounded font-bold !bg-blue-600 hover:!bg-blue-700 !text-white cursor-pointer shadow-xs"
                              >
                                {isSavingEdit
                                  ? (lang === 'en' ? 'Saving…' : (lang === 'fr' ? 'Enregistrement...' : 'Guardando…'))
                                  : (lang === 'en' ? 'Save Changes' : (lang === 'fr' ? 'Enregistrer' : 'Guardar Cambios'))}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-2 pt-2 border-t border-slate-100 text-xs">
                            {v.isOpenConfirmed ? (
                              <div className="flex items-center justify-between text-slate-600">
                                <span><strong>{lang === 'en' ? 'Opening:' : (lang === 'fr' ? 'Ouverture :' : 'Apertura:')}</strong> {v.openPort}</span>
                                <span className="font-mono text-slate-900 font-bold">{formatFleetOpenDate(v.openDate, lang) || (lang === 'en' ? 'Available' : 'Disponible')}</span>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between text-slate-500">
                                <span><strong>{lang === 'en' ? 'Availability:' : (lang === 'fr' ? 'Disponibilité :' : 'Disponibilidad:')}</strong> {lang === 'en' ? 'Unconfirmed by owner' : (lang === 'fr' ? "Non confirmée par l'armateur" : 'Sin confirmar por armador')}</span>
                                <span className="font-mono text-slate-400 text-[11px] italic">{lang === 'en' ? 'Awaiting confirmation' : (lang === 'fr' ? 'En attente de confirmation' : 'Pendiente confirmación')}</span>
                              </div>
                            )}

                            {v.notes && (
                              <p className="text-[11px] text-slate-600 italic bg-slate-50 p-2 rounded border border-slate-200/80">
                                "{v.notes}"
                              </p>
                            )}

                            {/* Active Voyage Card if operating */}
                            {v.activeVoyage && (
                              <div className="bg-blue-50/60 p-3 rounded-xl border border-blue-200/80 space-y-2" onClick={(e) => e.stopPropagation()}>
                                <div className="flex items-center justify-between">
                                  <span className="text-blue-700 font-mono font-bold text-[11px]">
                                    Contrato: {v.activeVoyage.contractRef}
                                  </span>
                                  <span className="text-[10px] font-semibold text-slate-500">
                                    Fase {v.activeVoyage.currentPhase || 1} / 6
                                  </span>
                                </div>
                                <div className="text-slate-700 text-[11px] flex items-center justify-between">
                                  <span>{v.activeVoyage.polName} ➔ {v.activeVoyage.podName}</span>
                                  <span className="font-bold text-slate-900">{v.activeVoyage.cargoQuantityMt} MT</span>
                                </div>
                                {/* Progress bar */}
                                <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
                                  <div
                                    className="bg-blue-600 h-full rounded-full transition-all"
                                    style={{ width: `${Math.min(100, Math.max(5, v.activeVoyage.routeProgressPct || 0))}%` }}
                                  ></div>
                                </div>

                                {/* Direct access to Laytime / SOF and Executive Dashboard */}
                                <div className="flex items-center gap-2 pt-1">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenOperativa(v)}
                                    className="flex-1 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-800 text-[10px] font-bold text-center border border-slate-200 transition cursor-pointer shadow-2xs"
                                  >
                                    📊 Dashboard Ejecutivo
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleOpenOperativa(v)}
                                    className="flex-1 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-amber-800 text-[10px] font-bold text-center border border-amber-200 transition cursor-pointer shadow-2xs"
                                  >
                                    ⏱️ Laytime / SOF
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Card actions */}
                            <div className="flex items-center justify-between pt-1">
                              <span className="text-[10px] text-slate-400">
                                {lang === 'en' ? 'Updated:' : (lang === 'fr' ? 'Mis à jour :' : 'Actualizado:')} {v.updatedAt ? new Date(v.updatedAt).toLocaleDateString(lang === 'en' ? 'en-US' : (lang === 'fr' ? 'fr-FR' : 'es-ES')) : tPortal('Hoy', lang)}
                              </span>
                              <div className="flex items-center gap-2">
                                {v.statusCategory === 'EN_OPERATIVA' && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleOpenOperativa(v);
                                    }}
                                    style={{ backgroundColor: '#d97706', color: '#ffffff', borderColor: '#d97706' }}
                                    className="px-2.5 py-1 rounded-lg text-xs font-bold !bg-amber-600 hover:!bg-amber-700 !text-white flex items-center gap-1.5 cursor-pointer shadow-xs transition"
                                    title="Ver Operativa y Laytime en vivo"
                                  >
                                    <span>⚡</span>
                                    <span>Ver Operativa</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleFocusVessel(v);
                                  }}
                                  className="text-slate-600 hover:text-blue-600 font-bold text-xs flex items-center gap-1 cursor-pointer"
                                  title={lang === 'en' ? "Focus on 3D Globe with berth zoom" : (lang === 'fr' ? "Centrer sur le Globe 3D avec zoom aux quais" : "Enfocar en Globo 3D con zoom a muelles")}
                                >
                                  <span>🌍</span>
                                  <span>{lang === 'en' ? 'Focus on Globe' : (lang === 'fr' ? 'Voir sur le Globe' : 'Ver en Globo')}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingPosId(v.id);
                                    setEditForm({
                                      open_port: v.openPort,
                                      open_date: v.openDate,
                                      commercial_status: v.commercialStatus,
                                      public_zone_label: v.publicZoneLabel,
                                      notes: v.notes,
                                    });
                                  }}
                                  className="text-blue-600 hover:text-blue-700 font-bold text-xs flex items-center gap-1 cursor-pointer"
                                >
                                  <span>✏️</span>
                                  <span>{lang === 'en' ? 'Quick Edit' : (lang === 'fr' ? 'Édition Rapide' : 'Edición Rápida')}</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      </div>
    )}

        {/* ----------------------------------------------------------------------- */}
        {/* PESTAÑA 2: Consultas & Vetting / CONSULTAS & VETTING (MADRE)            */}
        {/* ----------------------------------------------------------------------- */}
        {activeTab === 'vetting' && (
          <div
            className="flex-1 overflow-y-auto min-h-0"
            style={{ backgroundColor: '#0B3040', paddingBottom: '8rem' }}
          >
            {!selectedInquiry ? (
              <div className="w-full max-w-none p-6 px-4 lg:px-6 space-y-6 min-w-0">
                {/* Header info & filters */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                <div>
                  <h2 className="text-base font-bold text-slate-900 uppercase flex items-center gap-2">
                    <span>🛡️ {tPortal('SOLICITUDES DE CARGA & VETTING MADRE', lang)}</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    {tPortal('Consultas comerciales recibidas de fletadores internacionales. Cada solicitud incluye un informe de Due Diligence automatizado.', lang)}
                  </p>
                </div>

                {/* Actions & Filters */}
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowKycOnboardingModal(true)}
                    className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <span>🛡️</span>
                    <span>{tPortal('+ Alta KYC Cargador / Nueva Carga', lang)}</span>
                  </button>

                  {/* Status Filter: 4 Píldoras Claras: Pendientes de cotizar, En negociación / Subs, Fijadas, Todas */}
                  <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs flex-wrap">
                    {[
                      {
                        id: 'PENDING',
                        label: 'Pendientes de cotizar',
                        count: filterCounts.PENDING,
                        dot: (filterCounts.PENDING > 0 || (filterUnreadCounts?.PENDING > 0)) ? 'bg-blue-500' : null,
                      },
                      {
                        id: 'NEGOTIATING',
                        label: 'En negociación / Subs',
                        count: filterCounts.NEGOTIATING,
                        dot: (filterCounts.ACCEPTED_PENDING_OWNER > 0 || (filterUnreadCounts?.ACCEPTED_PENDING_OWNER > 0))
                          ? 'bg-purple-500'
                          : (filterCounts.COUNTER_OFFER > 0 || (filterUnreadCounts?.COUNTER_OFFER > 0))
                          ? 'bg-amber-500'
                          : null,
                      },
                      {
                        id: 'FIXED',
                        label: 'Fijadas',
                        count: filterCounts.FIXED,
                        dot: filterCounts.FIXED > 0 ? 'bg-emerald-500' : null,
                      },
                      {
                        id: 'ALL',
                        label: 'Todas',
                        count: filterCounts.ALL,
                      },
                    ].map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setInquiryFilter(st.id)}
                        data-solid-action={inquiryFilter === st.id ? "true" : undefined}
                        style={inquiryFilter === st.id ? { backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' } : {}}
                        className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition flex items-center gap-1.5 ${
                          inquiryFilter === st.id ? 'sc-btn-solid-blue !bg-blue-600 !text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {st.dot && (
                          <span className={`w-2 h-2 rounded-full shrink-0 ${st.dot}`} />
                        )}
                        <span>{tPortal(st.label, lang)} ({st.count})</span>
                      </button>
                    ))}

                    {blockedCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setInquiryFilter('BLOCKED')}
                        data-solid-action={inquiryFilter === 'BLOCKED' ? "true" : undefined}
                        style={inquiryFilter === 'BLOCKED' ? { backgroundColor: '#dc2626', color: '#ffffff', borderColor: '#dc2626' } : {}}
                        className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer transition flex items-center gap-1.5 ${
                          inquiryFilter === 'BLOCKED'
                            ? 'sc-btn-solid-rose !bg-red-600 !text-white shadow-xs'
                            : 'text-rose-700 hover:text-rose-900 hover:bg-rose-50'
                        }`}
                      >
                        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>
                        <span>{tPortal('Bloqueados', lang)} ({blockedCount})</span>
                      </button>
                    )}
                  </div>

                  {/* Botón discreto Marcar todo como leído */}
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      data-action="owner-mark-all-read"
                      onClick={markAllSeenHandler}
                      className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs shadow-2xs transition cursor-pointer flex items-center gap-1.5"
                      title={tPortal('Marcar todas las consultas como leídas', lang)}
                    >
                      <i className="fa-solid fa-check-double text-blue-600"></i>
                      <span>{tPortal('Marcar todo como leído', lang)}</span>
                      <span className="bg-blue-100 text-blue-800 text-[10px] font-mono font-bold px-1.5 py-0.2 rounded-full">
                        {unreadCount}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Inquiries Table / Escaneable List */}
              {displayedInquiries.length === 0 ? (
                <div className="p-12 text-center border-2 border-dashed border-slate-300/40 rounded-2xl text-slate-300 bg-white/5">
                  <p className="text-base font-semibold">{tPortal('No hay consultas de carga en esta bandeja.', lang)}</p>
                </div>
              ) : (
                <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden pb-12">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs text-slate-600 border-collapse">
                      <thead>
                        <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                          <th className="py-3.5 px-4">{tPortal('Cargador & Vetting', lang)}</th>
                          <th className="py-3.5 px-4">{tPortal('Ruta & Carga', lang)}</th>
                          <th className="py-3.5 px-4">{tPortal('Buque compatible', lang)}</th>
                          <th className="py-3.5 px-4">{tPortal('Estado', lang)}</th>
                          <th className="py-3.5 px-4 text-right">{tPortal('Acción', lang)}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {displayedInquiries.map((inq) => {
                          const vetting = inq.vettingSnapshot || {};
                          const isPending = inq.status === 'PENDING';
                          const isQuoted = inq.status === 'QUOTED' || inq.status === 'QUOTED_BY_OWNER' || inq.status === 'QUOTED_TO_BROKER';
                          const isAcceptedPendingOwner = inq.status === 'ACCEPTED_PENDING_OWNER' || inq.chartererResponseStatus === 'ACCEPTED_PENDING_OWNER';
                          const isCounterOffer = inq.status === 'COUNTER_OFFER' || inq.chartererResponseStatus === 'COUNTER_OFFER';
                          const isContactUnlocked = inq.status === 'CONTACT_UNLOCKED' || inq.chartererResponseStatus === 'CONTACT_UNLOCKED';
                          const isDeclined = inq.status === 'DECLINED' || inq.chartererResponseStatus === 'DECLINED';
                          const verificationEval = evaluateInquiryVerification(inq);
                          const isVerifiedProof = verificationEval.isVerifiedProof;
                          const isNativeVerifiedShipper = verificationEval.isNativeVerifiedShipper;
                          const isBrokerChanneled = verificationEval.isBrokerChanneled;
                          const roleLabel = inq.shipperRole === 'BROKER_MANDATE' || inq.shipper_role === 'BROKER_MANDATE' ? 'Broker con Mandato' : 'Principal Directo';
                          const isBlocked = isChartererBlocked(inq);
                          const hasUnread = unreadIds?.has(inq.id);

                          const compatList = getFleetCompatibilityList(inq.cargoProduct, inq.cargoQtyMt, fleet);
                          const effectiveVessel = getEffectiveVesselForInquiry(inq, fleet, selectedVesselPositions);
                          const currentPosId = effectiveVessel.positionId || effectiveVessel.id || inq.positionId;
                          const activeCompat = compatList.find((c) => String(c.positionId) === String(currentPosId))
                            || compatList.find((c) => String(c.imoNumber) === String(effectiveVessel.imoNumber))
                            || compatList[0];

                          const kycLevel = Number(inq.kycLevel ?? vetting.kycLevel ?? 0);
                          const kycLabel = kycLevel === 2
                            ? 'KYC L2 (Auditado)'
                            : kycLevel === 1
                            ? 'KYC L1'
                            : 'Sin KYC';

                          return (
                            <tr
                              key={inq.id}
                              id={`owner-inquiry-card-${inq.id}`}
                              onClick={() => {
                                setSelectedInquiryId(inq.id);
                                if (hasUnread) markInquirySeenHandler(inq.id);
                              }}
                              className={`hover:bg-blue-50/40 transition cursor-pointer ${
                                selectedInquiryId === inq.id ? 'bg-blue-50/70' : hasUnread ? 'bg-blue-50/20' : 'bg-white'
                              }`}
                            >
                              {/* 1. Cargador & Vetting */}
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-2">
                                  {hasUnread && (
                                    <span
                                      title={tPortal('Novedad sin leer', lang)}
                                      className="w-2 h-2 rounded-full bg-blue-600 shrink-0 animate-pulse"
                                    />
                                  )}
                                  <div>
                                    <div className="font-bold text-slate-900 text-xs flex items-center gap-1.5 flex-wrap">
                                      <span>{inq.isBrokerRfq || inq.sourceType === 'BROKER_RFQ' || inq.brokerFixtureId ? (lang === 'en' ? 'Verified Charterer · Double Blind' : (lang === 'fr' ? 'Affréteur Vérifié · Double Aveugle' : 'Cargador Verificado · Doble Ciego')) : inq.chartererName}</span>
                                      {(inq.isBrokerRfq || inq.sourceType === 'BROKER_RFQ' || inq.brokerFixtureId) && (
                                        <span className="text-[9px] px-1.5 py-0.2 rounded font-black bg-indigo-100 text-indigo-900 border border-indigo-200">
                                          Solicitud de Bróker · Doble Ciego
                                        </span>
                                      )}
                                      {isBlocked && (
                                        <span className="text-[9px] px-1 py-0.2 rounded font-bold bg-rose-100 text-rose-800">
                                          🚫 {tPortal('Bloqueado', lang)}
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                                      <span className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                                        kycLevel === 2 ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-600'
                                      }`}>
                                        {kycLabel}
                                      </span>
                                      {isBrokerChanneled && isNativeVerifiedShipper ? (
                                        <span className="text-[10px] text-blue-700 font-bold" title={tPortal('Carga de Cargador Verificado · Canalizada por Bróker', lang)}>
                                          ✓ {tPortal('Verificado · Doble Ciego', lang)}
                                        </span>
                                      ) : (isVerifiedProof || isNativeVerifiedShipper) ? (
                                        <span className="text-[10px] text-emerald-600 font-bold" title={tPortal('Carga Activa Verificada', lang)}>
                                          ✓ {tPortal(roleLabel, lang)}
                                        </span>
                                      ) : (
                                        <span className="text-[10px] text-rose-600 font-bold" title={tPortal('Sin prueba documental', lang)}>
                                          🚨 {tPortal('Sin verificar', lang)}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              </td>

                              {/* 2. Ruta & Carga */}
                              <td className="py-3 px-4">
                                <div className="font-bold text-slate-900 text-xs flex items-center gap-1">
                                  <span>{inq.polName}</span>
                                  <span className="text-slate-400">➔</span>
                                  <span>{inq.podName}</span>
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2">
                                  <span className="font-semibold text-slate-700">{inq.cargoProduct}</span>
                                  <span className="text-blue-600 font-mono font-bold">
                                    {Number(inq.cargoQtyMt).toLocaleString()} MT
                                  </span>
                                  <span className="text-slate-400 font-mono text-[10px]">
                                    ({inq.laycanStart || tPortal('Inmediato', lang)} {lang === 'fr' ? 'à' : (lang === 'en' ? 'to' : 'a')} {inq.laycanEnd || tPortal('Abierto', lang)})
                                  </span>
                                </div>
                              </td>

                              {/* 3. Buque compatible */}
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-1.5">
                                  <span className={`w-2 h-2 rounded-full shrink-0 ${
                                    activeCompat?.statusBadge === 'COMPATIBLE'
                                      ? 'bg-emerald-500'
                                      : activeCompat?.statusBadge === 'COMPATIBLE_OPERATIONAL'
                                      ? 'bg-amber-500'
                                      : 'bg-rose-500'
                                  }`} />
                                  <div>
                                    <span className="font-bold text-slate-800 text-xs block">
                                      {activeCompat?.vesselName || inq.vessel?.vesselName || tPortal('Sin asignar', lang)}
                                    </span>
                                    <span className="text-[10px] text-slate-500 font-mono block">
                                      {activeCompat?.label || tPortal('Evaluando', lang)}
                                    </span>
                                  </div>
                                </div>
                              </td>

                              {/* 4. Estado */}
                              <td className="py-3 px-4">
                                <span
                                  className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                                    isPending
                                      ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                      : isQuoted
                                      ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                      : isAcceptedPendingOwner
                                      ? 'bg-purple-100 text-purple-800 border border-purple-300 font-extrabold animate-pulse'
                                      : isCounterOffer
                                      ? 'bg-amber-100 text-amber-900 border border-amber-300 font-extrabold'
                                      : isContactUnlocked
                                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 font-extrabold'
                                      : isDeclined
                                      ? 'bg-slate-100 text-slate-600 border border-slate-300'
                                      : 'bg-rose-50 text-rose-700 border border-rose-200'
                                  }`}
                                >
                                  {isAcceptedPendingOwner
                                    ? tPortal('Aceptada', lang)
                                    : isCounterOffer
                                    ? tPortal('Contraoferta', lang)
                                    : isContactUnlocked
                                    ? tPortal('Contacto Abierto', lang)
                                    : isDeclined
                                    ? tPortal('Descartada', lang)
                                    : isPending
                                    ? tPortal('Pendiente', lang)
                                    : isQuoted
                                    ? (inq.status === 'QUOTED_BY_OWNER' ? tPortal('Cotizada por Armador', lang) : tPortal('Cotizada', lang))
                                    : inq.status}
                                </span>
                              </td>

                              {/* 5. Acción */}
                              <td className="py-3 px-4 text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setNegotiationCargo(inq);
                                    }}
                                    className="px-2.5 py-1 rounded-lg text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-600 hover:text-white border border-emerald-200 transition cursor-pointer shadow-2xs whitespace-nowrap flex items-center gap-1"
                                    title={tPortal('⏱️ Negociación Viva con Reloj', lang)}
                                  >
                                    <span>⏱️</span>
                                    <span>{tPortal('Negociación Viva', lang)}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setPostFixtureCargo(inq);
                                    }}
                                    className="px-2.5 py-1 rounded-lg text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-600 hover:text-white border border-blue-200 transition cursor-pointer shadow-2xs whitespace-nowrap flex items-center gap-1"
                                    title={tPortal('📋 Post-Fixture · NOR/SOF', lang)}
                                  >
                                    <span>📋</span>
                                    <span>{tPortal('Post-Fixture · NOR/SOF', lang)}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedInquiryId(inq.id);
                                      if (hasUnread) markInquirySeenHandler(inq.id);
                                    }}
                                    className="px-3 py-1.5 rounded-lg text-xs font-bold text-blue-600 hover:text-white bg-blue-50 hover:bg-blue-600 border border-blue-200 transition cursor-pointer shadow-2xs whitespace-nowrap"
                                  >
                                    {tPortal('Ver detalle →', lang)}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              </div>
            ) : (
              (() => {
                const inq = selectedInquiry;
                if (!inq) return null;

                const currentWf = (inq.id && ownerWorkflowsMap?.[inq.id]) || inq.workflow || null;
                const stage = String(currentWf?.workflow_stage || currentWf?.stage || inq.status || 'PENDING').toUpperCase();
                const isFixed = inq.status === 'FIXED' || stage === 'FIXED' || inq.status === 'CP_FINAL_ISSUED' || stage === 'CP_FINAL_ISSUED';
                const isOnSubs = inq.status === 'ON_SUBS' || stage === 'ON_SUBS';
                const isCpSentVerification = stage === 'CP_SENT_FOR_VERIFICATION';
                const isCpFinalIssued = stage === 'CP_FINAL_ISSUED' || isFixed;
                const isNominationRequired = stage === 'SENT_TO_OWNER_FOR_RECAP' || (stage === 'CHARTERER_DETAILS_SUBMITTED' && inq.channel_mode === 'DIRECT');
                const isOwnerVerified = Boolean(currentWf?.owner_cp_verified_at);
                const isContactUnlocked = inq.status === 'CONTACT_UNLOCKED' || inq.chartererResponseStatus === 'CONTACT_UNLOCKED' || isFixed || isOnSubs || isCpFinalIssued;

                const vetting = inq.vettingSnapshot || {};
                const isPending = inq.status === 'PENDING';
                const isQuoted = inq.status === 'QUOTED' || inq.status === 'QUOTED_BY_OWNER' || inq.status === 'QUOTED_TO_BROKER';
                const isAcceptedPendingOwner = inq.status === 'ACCEPTED_PENDING_OWNER' || inq.chartererResponseStatus === 'ACCEPTED_PENDING_OWNER';
                const isCounterOffer = inq.status === 'COUNTER_OFFER' || inq.chartererResponseStatus === 'COUNTER_OFFER';
                const isDeclined = inq.status === 'DECLINED' || inq.chartererResponseStatus === 'DECLINED';
                const isRejected = inq.status === 'REJECTED' || inq.chartererResponseStatus === 'REJECTED';
                const verificationEval = evaluateInquiryVerification(inq) || {};
                const isVerifiedProof = Boolean(verificationEval.isVerifiedProof);
                const isNativeVerifiedShipper = Boolean(verificationEval.isNativeVerifiedShipper);
                const isBrokerChanneled = Boolean(verificationEval.isBrokerChanneled);
                const roleLabel = inq.shipperRole === 'BROKER_MANDATE' || inq.shipper_role === 'BROKER_MANDATE' ? 'Broker con Mandato' : 'Principal Directo';
                const isBlocked = isChartererBlocked(inq);

                const safeSharedPdas = Array.isArray(sharedPdas) ? sharedPdas : [];
                const mp = inq.mandateProof || inq.mandate_proof || buildSanitizedMandateProof({
                  cargoMandate: inq,
                  viewerRole: 'OWNER',
                  workflowStage: currentWf?.workflow_stage || inq.status,
                  routeScope: inq,
                });
                const chk = buildNegotiationChecklist({
                  role: 'OWNER',
                  inquiry: inq,
                  workflow: currentWf,
                  mandateProof: mp,
                });

                return (
                  <div className="relative w-full min-h-full min-w-0 overflow-x-hidden px-4 md:px-6 py-4">
                    {/* Panel de Detalle en Flujo dentro del Workspace */}
                    <div className="w-full bg-white rounded-2xl shadow-xl border border-slate-200 flex flex-col overflow-hidden">
                      {/* Cabecera Fija Siempre Visible */}
                      <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-4 shrink-0">
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() => setSelectedInquiryId(null)}
                            className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition cursor-pointer flex items-center gap-1.5 shadow-2xs whitespace-nowrap shrink-0"
                            title={tPortal('Volver a la lista', lang)}
                          >
                            <span>←</span>
                            <span>{tPortal('Volver a la lista', lang)}</span>
                          </button>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-base font-black text-slate-900 truncate">
                                {inq.isBrokerRfq || inq.sourceType === 'BROKER_RFQ' || inq.brokerFixtureId ? (lang === 'en' ? 'Verified Charterer · Double Blind' : (lang === 'fr' ? 'Affréteur Vérifié · Double Aveugle' : 'Cargador Verificado · Doble Ciego')) : inq.chartererName}
                              </h3>
                              {(inq.isBrokerRfq || inq.sourceType === 'BROKER_RFQ' || inq.brokerFixtureId) && (
                                <span className="text-[10px] px-2 py-0.5 rounded font-black bg-indigo-100 text-indigo-900 border border-indigo-200 shrink-0">
                                  Solicitud de Bróker · Doble Ciego
                                </span>
                              )}
                              {unreadIds?.has(inq.id) && (
                                <span
                                  data-solid-action="true"
                                  className="sc-btn-solid-blue px-2 py-0.5 rounded-full text-[10px] font-bold !text-white shrink-0"
                                  style={{ color: '#ffffff', backgroundColor: '#2563eb' }}
                                >
                                  {(!ownerSeenMap || !ownerSeenMap[inq.id]) ? tPortal('NUEVO', lang) : tPortal('ACTUALIZADO', lang)}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 font-mono truncate mt-0.5">
                              {inq.polName} ➔ {inq.podName} · {Number(inq.cargoQtyMt).toLocaleString()} MT · {inq.cargoProduct}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <span
                            className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
                              isFixed || isCpFinalIssued
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 font-extrabold'
                                : isPending
                                ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                : isQuoted
                                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                : isAcceptedPendingOwner
                                ? 'bg-purple-100 text-purple-800 border border-purple-300 font-extrabold animate-pulse'
                                : isCounterOffer
                                ? 'bg-amber-100 text-amber-900 border border-amber-300 font-extrabold'
                                : isContactUnlocked
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 font-extrabold'
                                : isDeclined
                                ? 'bg-slate-100 text-slate-600 border border-slate-300'
                                : 'bg-rose-50 text-rose-700 border border-rose-200'
                            }`}
                          >
                            {isFixed || isCpFinalIssued
                              ? tPortal('FIXED · C/P EMITIDA', lang)
                              : isAcceptedPendingOwner
                              ? tPortal('OFERTA ACEPTADA · DESBLOQUEAR CONTACTO', lang)
                              : isCounterOffer
                              ? tPortal('CONTRAOFERTA RECIBIDA', lang)
                              : isContactUnlocked
                              ? tPortal('CONTACTO DESBLOQUEADO', lang)
                              : isDeclined
                              ? tPortal('DESCARTADA POR CARGADOR', lang)
                              : isPending
                              ? tPortal('PENDIENTE', lang)
                              : isQuoted
                              ? (inq.status === 'QUOTED_BY_OWNER' ? tPortal('COTIZADA POR ARMADOR', lang) : tPortal('COTIZADA', lang))
                              : inq.status}
                          </span>

                          <button
                            type="button"
                            onClick={() => setNegotiationCargo(inq)}
                            className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-300 font-bold text-xs transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                            title={tPortal('⏱️ Negociación Viva con Reloj', lang)}
                          >
                            <span>⏱️</span>
                            <span>{tPortal('Negociación Viva', lang)}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setPostFixtureViewMode('drawer');
                              setPostFixtureCargo(inq);
                            }}
                            className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-300 font-bold text-xs transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                            title={tPortal('📋 Post-Fixture · NOR/SOF', lang)}
                          >
                            <span>📋</span>
                            <span>{tPortal('Post-Fixture · NOR/SOF', lang)}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setSelectedInquiryId(null)}
                            className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition cursor-pointer flex items-center gap-1 shadow-2xs"
                            title={tPortal('Cerrar', lang)}
                          >
                            <span>✕</span>
                            <span>{tPortal('Cerrar', lang)}</span>
                          </button>
                        </div>
                      </div>

                      {/* Cuerpo en 2 Columnas con Scroll Natural */}
                      <div className="p-6 space-y-5">
                        {/* Checklist de Estado del Expediente Comercial (Armador) */}
                        {(() => {
                          const stepNumber = chk?.currentStepNumber || (isFixed ? 6 : (isOnSubs ? 4 : 1));
                          const stepLabel = `Paso ${stepNumber}/6`;
                          const stageLabel = chk?.currentStageLabel || (
                            isFixed ? 'FIXED · Operación Cerrada' :
                            isOnSubs ? 'On Subs' :
                            isAcceptedPendingOwner ? 'Oferta Aceptada por Cargador' :
                            isCounterOffer ? 'Contraoferta Recibida' :
                            isPending ? 'Pendiente de cotizar' :
                            isQuoted ? 'Cotizada' : inq.status
                          );

                          return (
                            <div className="bg-slate-50 rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
                              <div className="px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap bg-white">
                                <div className="flex items-center gap-2.5 text-xs font-bold text-slate-800">
                                  <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-900 text-[11px] font-mono font-bold">
                                    {stepLabel}
                                  </span>
                                  <span className="text-slate-900 font-extrabold">
                                    {stageLabel}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setIsOwnerChecklistExpanded(!isOwnerChecklistExpanded)}
                                  className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer transition px-2.5 py-1 rounded-lg hover:bg-blue-50"
                                >
                                  <span>{isOwnerChecklistExpanded ? 'Ocultar progreso ▲' : 'Ver progreso completo ▼'}</span>
                                </button>
                              </div>
                              {isOwnerChecklistExpanded && (
                                <div className="p-4 border-t border-slate-200 bg-slate-50/70">
                                  <NegotiationStatusChecklist
                                    role="OWNER"
                                    inquiry={inq}
                                    workflow={currentWf}
                                    mandateProof={mp}
                                    onDownloadMandate={() => handleDownloadOwnerMandate(inq)}
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* 3 pestañas clicables con estilo unificado de alto contraste */}
                        <div className="flex items-center gap-2 border-b border-slate-200 pb-3 flex-wrap">
                          {[
                            { id: 'quote', label: tPortal('1. Operativa & Cotización', lang), icon: '🚢' },
                            { id: 'pdas_vetting', label: tPortal('2. PDAs & Vetting', lang), icon: '🛡️', count: safeSharedPdas.length > 0 ? safeSharedPdas.length : null },
                            { id: 'recap_cp', label: tPortal('3. Recap & Charter Party', lang), icon: '📜', badge: isFixed ? 'FIXED' : (isOnSubs ? 'ON SUBS' : null) },
                          ].map((tab) => {
                            const active = ownerInquiryActiveTab === tab.id;
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setOwnerInquiryActiveTab(tab.id)}
                                data-solid-action={active ? "true" : undefined}
                                style={active ? { backgroundColor: '#4338ca', color: '#ffffff', borderColor: '#3730a3' } : undefined}
                                className={`px-4 py-2 rounded-xl font-bold text-xs transition flex items-center gap-2 cursor-pointer shadow-2xs ${
                                  active
                                    ? 'sc-btn-solid-indigo !bg-indigo-700 !text-white'
                                    : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                                }`}
                              >
                                <span>{tab.icon}</span>
                                <span style={active ? { color: '#ffffff' } : undefined}>{tab.label}</span>
                                {tab.count != null && (
                                  <span
                                    style={active ? { color: '#ffffff' } : undefined}
                                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                                      active ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-800'
                                    }`}
                                  >
                                    {tab.count}
                                  </span>
                                )}
                                {tab.badge && (
                                  <span
                                    style={active ? { color: '#ffffff' } : undefined}
                                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                                      active ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800'
                                    }`}
                                  >
                                    {tab.badge}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {/* PESTAÑA 1: 1. Operativa & Cotización */}
                        {ownerInquiryActiveTab === 'quote' && (
                          <div className="space-y-5">
                            {/* 1. Operativa y Buque */}
                            <div className="space-y-3">
                              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                                <h4 className="text-xs font-black uppercase text-slate-800 tracking-wider flex items-center gap-1.5">
                                  <span>🚢</span>
                                  <span>{tPortal('1. Operativa y Buque', lang)}</span>
                                </h4>
                              </div>

                              {/* Cargo parameters */}
                              <div className="grid grid-cols-2 gap-3 text-xs">
                                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80">
                                  <span className="block text-[10px] font-bold text-slate-500 uppercase">{tPortal('Mercancía & Volumen', lang)}</span>
                                  <span className="block text-slate-900 font-bold mt-0.5">{inq.cargoProduct}</span>
                                  <span className="block text-blue-600 font-mono font-bold mt-0.5">
                                    {Number(inq.cargoQtyMt).toLocaleString()} MT
                                  </span>
                                </div>

                                <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80">
                                  <span className="block text-[10px] font-bold text-slate-500 uppercase">{tPortal('Ruta POL ➔ POD', lang)}</span>
                                  <span className="block text-slate-900 font-bold mt-0.5">{inq.polName}</span>
                                  <span className="block text-slate-500 mt-0.5">➔ {inq.podName}</span>
                                </div>
                              </div>

                              {/* Operational terms badge */}
                              <div className="bg-blue-50/70 border border-blue-200/80 rounded-xl px-3 py-2 text-xs text-blue-900 flex flex-wrap items-center justify-between gap-1 font-medium">
                                <span>
                                  {tPortal('Condiciones:', lang)} <strong className="font-bold text-blue-950 font-mono">{inq.freightTerms || 'FIOST'}</strong>
                                </span>
                                <span className="text-slate-600 text-[11px]">
                                  POL: <strong className="text-slate-900 font-mono">{(Number(inq.loadRateMtDay) || 1500).toLocaleString()} MT/d</strong> {inq.loadLaytimeTerms || 'SHINC'}
                                </span>
                                <span className="text-slate-600 text-[11px]">
                                  POD: <strong className="text-slate-900 font-mono">{(Number(inq.dischargeRateMtDay) || 2000).toLocaleString()} MT/d</strong> {inq.dischargeLaytimeTerms || 'SHINC'}
                                </span>
                              </div>

                              {/* Selector de Buque de la Flota & Matriz de Compatibilidad */}
                              {(() => {
                                const compatList = getFleetCompatibilityList(inq.cargoProduct, inq.cargoQtyMt, fleet);
                                const effectiveVessel = getEffectiveVesselForInquiry(inq, fleet, selectedVesselPositions);
                                const currentPosId = effectiveVessel.positionId || effectiveVessel.id || inq.positionId;
                                const activeCompat = compatList.find((c) => String(c.positionId) === String(currentPosId))
                                  || compatList.find((c) => String(c.imoNumber) === String(effectiveVessel.imoNumber))
                                  || compatList[0];
                                const warningObj = inq.vettingSnapshot?.compatibilityWarning || inq.vettingSnapshot?.compatibility_warning;

                                return (
                                  <div className="bg-slate-50/90 border border-slate-200/90 rounded-xl p-3 space-y-2">
                                    {warningObj?.hasWarning && (
                                      <div className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 text-[11px] font-medium flex items-start gap-1.5">
                                        <span className="text-rose-600 font-bold shrink-0">⚠️</span>
                                        <span>
                                          <strong>{tPortal('Aviso de Compatibilidad:', lang)}</strong> {warningObj.reason} {tPortal('Selecciona manualmente el buque que prefieras cotizar.', lang)}
                                        </span>
                                      </div>
                                    )}

                                    <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                                      <span className="font-bold text-slate-800 flex items-center gap-1.5">
                                        <span>🚢</span>
                                        <span>{tPortal('Buque de la Flota:', lang)}</span>
                                      </span>
                                      {activeCompat && (
                                        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                                          activeCompat.statusBadge === 'COMPATIBLE'
                                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                            : activeCompat.statusBadge === 'COMPATIBLE_OPERATIONAL'
                                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                            : 'bg-rose-100 text-rose-800 border border-rose-300'
                                        }`}>
                                          <span className={`w-1.5 h-1.5 rounded-full ${
                                            activeCompat.statusBadge === 'COMPATIBLE'
                                              ? 'bg-emerald-500'
                                              : activeCompat.statusBadge === 'COMPATIBLE_OPERATIONAL'
                                              ? 'bg-amber-500'
                                              : 'bg-rose-500'
                                          }`}></span>
                                          {activeCompat.label}
                                        </span>
                                      )}
                                    </div>

                                    <div>
                                      <select
                                        value={currentPosId || ''}
                                        onChange={(e) => {
                                          const nextPosId = e.target.value;
                                          setSelectedVesselPositions((prev) => ({ ...prev, [inq.id]: nextPosId }));
                                          const chosen = fleet.find((v) => String(v.positionId || v.id) === String(nextPosId) || String(v.imoNumber) === String(nextPosId));
                                          if (chosen) {
                                            applyVesselToTechnicalState(chosen, inq);
                                          }
                                        }}
                                        className="w-full bg-white border border-slate-300 hover:border-slate-400 rounded-lg text-xs font-semibold px-2.5 py-1.5 text-slate-800 focus:ring-2 focus:ring-blue-500 outline-hidden shadow-2xs cursor-pointer"
                                        title={tPortal('Seleccionar buque de la flota para cotizar este viaje', lang)}
                                      >
                                        {compatList.length === 0 ? (
                                          <option value="">{inq.vessel?.vesselName || tPortal('Sin buques en flota', lang)}</option>
                                        ) : (
                                          compatList.map((item) => (
                                            <option key={item.positionId || item.imoNumber} value={item.positionId || item.imoNumber}>
                                              {item.statusBadge === 'COMPATIBLE' ? '🟢 ' : item.statusBadge === 'COMPATIBLE_OPERATIONAL' ? '🟡 ' : '🔴 '}
                                              {item.vesselName} (IMO {item.imoNumber || 'N/D'} · {item.dwt ? `${item.dwt.toLocaleString()} MT` : item.vessel.dwtRangeLabel || 'DWT N/D'}) — {item.label}
                                            </option>
                                          ))
                                        )}
                                      </select>
                                    </div>

                                    <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1 border-t border-slate-200/60">
                                      <span>
                                        <strong>{tPortal('Laycan:', lang)}</strong> {inq.laycanStart || tPortal('Inmediato', lang)} {lang === 'fr' ? 'à' : (lang === 'en' ? 'to' : 'a')} {inq.laycanEnd || tPortal('Abierto', lang)}
                                      </span>
                                      {activeCompat?.openPort && (
                                        <span>
                                          Open: <strong className="text-slate-700">{activeCompat.openPort}</strong> {activeCompat.openDate ? `(${activeCompat.openDate})` : ''}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })()}

                              {/* Comercial Actions: Aceptada, Contraoferta */}
                              {isAcceptedPendingOwner && !isFixed && !isCpFinalIssued && !isContactUnlocked && (
                                <div className="bg-gradient-to-r from-purple-50 to-indigo-50 border-2 border-purple-300 rounded-xl p-3.5 text-xs shadow-xs">
                                  <div className="flex items-center gap-2 mb-2">
                                    <span className="text-base">🎉</span>
                                    <strong className="text-purple-950 font-bold text-xs uppercase tracking-wide">
                                      {tPortal('¡OFERTA ACEPTADA POR EL CARGADOR! · Pendiente de tu confirmación para desbloquear contacto directo', lang)}
                                    </strong>
                                  </div>
                                  <div className="grid grid-cols-2 gap-2 text-[11px] mb-2.5">
                                    <div className="bg-white/90 p-2 rounded-lg border border-purple-200">
                                      <span className="block text-[10px] text-slate-500 uppercase">{tPortal('Flete Acordado', lang)}</span>
                                      <span className="font-mono font-bold text-purple-900 text-xs">
                                        ${inq.quotedFreightRate != null ? Number(inq.quotedFreightRate).toFixed(2) : (inq.cargoQtyMt ? 'Cotizado' : 'N/D')} USD/MT
                                      </span>
                                    </div>
                                    <div className="bg-white/90 p-2 rounded-lg border border-purple-200">
                                      <span className="block text-[10px] text-slate-500 uppercase">{tPortal('Aceptación Registrada', lang)}</span>
                                      <span className="font-mono text-slate-700 text-[11px]">
                                        {inq.acceptedByChartererAt ? new Date(inq.acceptedByChartererAt).toLocaleString() : 'Reciente'}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 text-[11px] text-purple-900 mb-3 bg-purple-100/70 px-2.5 py-1.5 rounded-lg border border-purple-200">
                                    <span className="text-emerald-600 font-bold">✓</span>
                                    <span>{tPortal('Cargador verificado con KYC en regla y solicitud vinculada a recap marítimo.', lang)}</span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={actionInProgressId === inq.id}
                                      onClick={() => handleUnlockContact(inq)}
                                      data-solid-action="true"
                                      style={{ color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' }}
                                      className="sc-btn-solid-emerald flex-1 py-2 px-3 !bg-emerald-600 hover:!bg-emerald-700 !text-white rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60 whitespace-nowrap"
                                    >
                                      <span className="!text-white" style={{ color: '#ffffff' }}>{actionInProgressId === inq.id ? tPortal('Autorizando...', lang) : tPortal('Autorizar contacto directo', lang)}</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={actionInProgressId === inq.id}
                                      onClick={() => handleRejectAfterResponse(inq)}
                                      className="py-2 px-3 bg-white border border-rose-300 text-rose-700 hover:bg-rose-50 rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                                    >
                                      {tPortal('Rechazar sin revelar contacto', lang)}
                                    </button>
                                  </div>
                                </div>
                              )}

                              {isCounterOffer && !isFixed && !isCpFinalIssued && !isContactUnlocked && (
                                <div className="bg-amber-50/90 border-2 border-amber-300 rounded-xl p-3.5 text-xs shadow-xs">
                                  <div className="flex items-center justify-between mb-2">
                                    <span className="font-bold text-amber-950 flex items-center gap-1.5 text-xs">
                                      <span>⚖️</span>
                                      <span>{tPortal('CONTRAOFERTA RECIBIDA', lang)}</span>
                                    </span>
                                    {inq.counterOfferAt && (
                                      <span className="text-[10px] text-amber-800 font-mono">
                                        {new Date(inq.counterOfferAt).toLocaleDateString()}
                                      </span>
                                    )}
                                  </div>

                                  <div className="grid grid-cols-2 gap-2 text-[11px] mb-2.5">
                                    <div className="bg-white/90 p-2 rounded-lg border border-amber-200">
                                      <span className="block text-[10px] text-slate-500 uppercase">{tPortal('Tu oferta', lang)}</span>
                                      <span className="font-mono font-bold text-slate-800">
                                        ${inq.quotedFreightRate != null ? Number(inq.quotedFreightRate).toFixed(2) : '-'} USD/MT
                                      </span>
                                    </div>
                                    <div className="bg-white/90 p-2 rounded-lg border border-amber-300 ring-1 ring-amber-300">
                                      <span className="block text-[10px] text-amber-800 uppercase font-bold">{tPortal('Target del cargador', lang)}</span>
                                      <span className="font-mono font-bold text-amber-700 text-sm">
                                        ${inq.counterOfferRate != null ? Number(inq.counterOfferRate).toFixed(2) : '-'} USD/MT
                                      </span>
                                    </div>
                                  </div>

                                  {inq.counterOfferNotes && (
                                    <div className="bg-white/80 p-2 rounded-lg border border-amber-200 text-slate-700 text-[11px] mb-3">
                                      <span className="font-bold text-slate-900 block text-[10px] uppercase">{tPortal('Condiciones / Laycan / Notas', lang)}:</span>
                                      <p className="mt-0.5 italic whitespace-pre-wrap">{inq.counterOfferNotes}</p>
                                    </div>
                                  )}

                                  {activeRequoteInquiryId === inq.id ? (
                                    <div className="bg-white p-3 rounded-lg border border-blue-300 mb-2.5 space-y-2">
                                      <span className="block text-[11px] font-bold text-blue-900 uppercase">{tPortal('Nueva tarifa firme (USD/MT):', lang)}</span>
                                      <div className="flex gap-2">
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0.01"
                                          value={requoteFreightRate}
                                          onChange={(e) => setRequoteFreightRate(e.target.value)}
                                          placeholder="Ej. 28.50"
                                          className="w-32 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-mono font-bold text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden"
                                        />
                                        <input
                                          type="text"
                                          maxLength={500}
                                          value={requoteNotes}
                                          onChange={(e) => setRequoteNotes(e.target.value)}
                                          placeholder={tPortal('Condiciones / Laycan / Notas', lang)}
                                          className="flex-1 px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs text-slate-900 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-hidden"
                                        />
                                      </div>
                                      <div className="flex items-center justify-end gap-2 pt-1">
                                        <button
                                          type="button"
                                          onClick={() => setActiveRequoteInquiryId(null)}
                                          className="px-2.5 py-1 text-xs text-slate-600 hover:text-slate-900 font-semibold cursor-pointer"
                                        >
                                          {tPortal('Cancelar', lang)}
                                        </button>
                                        <button
                                          type="button"
                                          disabled={actionInProgressId === inq.id}
                                          onClick={() => handleSendRequote(inq)}
                                          data-solid-action="true"
                                          style={{ color: '#ffffff', backgroundColor: '#2563eb', borderColor: '#1d4ed8' }}
                                          className="sc-btn-solid-blue px-3 py-1 !bg-blue-600 hover:!bg-blue-700 !text-white text-xs font-bold rounded-lg cursor-pointer transition disabled:opacity-60 whitespace-nowrap"
                                        >
                                          <span className="!text-white" style={{ color: '#ffffff' }}>{actionInProgressId === inq.id ? tPortal('Enviando...', lang) : tPortal('Enviar Nueva Cotización', lang)}</span>
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={actionInProgressId === inq.id}
                                        onClick={() => handleUnlockContact(inq)}
                                        data-solid-action="true"
                                        style={{ color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' }}
                                        className="sc-btn-solid-emerald flex-1 py-1.5 px-2.5 !bg-emerald-600 hover:!bg-emerald-700 !text-white rounded-lg text-[11px] font-bold transition flex items-center justify-center gap-1 shadow-2xs cursor-pointer disabled:opacity-60 whitespace-nowrap"
                                      >
                                        <span className="!text-white" style={{ color: '#ffffff' }}>{tPortal('Aceptar target y desbloquear contacto', lang)}</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={actionInProgressId === inq.id}
                                        onClick={() => handleOpenRequote(inq)}
                                        className="py-1.5 px-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-300 rounded-lg text-[11px] font-bold transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                                      >
                                        <span>{tPortal('Recotizar nueva tarifa', lang)}</span>
                                      </button>
                                      <button
                                        type="button"
                                        disabled={actionInProgressId === inq.id}
                                        onClick={() => handleRejectAfterResponse(inq)}
                                        className="py-1.5 px-2 bg-white border border-rose-300 text-rose-700 hover:bg-rose-50 rounded-lg text-[11px] font-semibold transition cursor-pointer disabled:opacity-60"
                                        title={tPortal('Rechazar sin revelar contacto', lang)}
                                      >
                                        <span>✕</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Cerebro.ia Estimation summary badge if already calculated */}
                              {inquiryEstimations[inq.id] && (
                                <div className="bg-indigo-50/90 border border-indigo-200 rounded-xl p-3 text-xs shadow-2xs">
                                  <div className="flex items-center justify-between mb-1.5">
                                    <span className="font-bold text-indigo-950 flex items-center gap-1.5 text-[11px]">
                                      <span>🧠 {tPortal('🧠 Estimación Cerebro.ia:', lang)}</span>
                                    </span>
                                    <span className="font-mono font-bold text-indigo-700 bg-white px-2 py-0.5 rounded border border-indigo-200 text-xs shadow-2xs">
                                      {inquiryEstimations[inq.id].freightUsdMt ? `$${inquiryEstimations[inq.id].freightUsdMt.toFixed(2)} USD/MT` : 'Pendiente / N/D'}
                                    </span>
                                  </div>
                                  <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-600 mb-2">
                                    <div className="bg-white/80 p-1.5 rounded-lg border border-indigo-100">
                                      <span className="block text-[10px] text-slate-500 uppercase font-medium">{tPortal('TCE Proyectado', lang)}</span>
                                      <strong className="text-emerald-700 font-mono">
                                        {inquiryEstimations[inq.id].tceDailyUsd ? `$${inquiryEstimations[inq.id].tceDailyUsd.toLocaleString()}/d` : 'Pendiente / N/D'}
                                      </strong>
                                    </div>
                                    <div className="bg-white/80 p-1.5 rounded-lg border border-indigo-100">
                                      <span className="block text-[10px] text-slate-500 uppercase font-medium">{tPortal('Plancha Laytime', lang)}</span>
                                      <strong className="text-slate-900 font-mono">
                                        {inquiryEstimations[inq.id].laytimeDays ? `${inquiryEstimations[inq.id].laytimeDays} ${lang === 'en' ? 'days' : 'días'}` : 'Pendiente / N/D'}
                                      </strong>
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      data-solid-action="true"
                                      onClick={() => setActiveEstimationModal(inquiryEstimations[inq.id])}
                                      style={{ backgroundColor: '#059669', color: '#ffffff', borderColor: '#047857' }}
                                      className="flex-1 py-2 px-3 sc-btn-solid-emerald bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-[11px] transition cursor-pointer shadow-xs whitespace-nowrap text-center flex items-center justify-center gap-1.5 border border-emerald-700"
                                      title={tPortal(isFixed ? 'Ver Resultado de Estimación' : 'Ver Resultado y Ofertar', lang)}
                                    >
                                      <span style={{ color: '#ffffff' }} className="text-white font-bold flex items-center gap-1.5">
                                        <span>📋</span>
                                        <span>{tPortal(isFixed ? 'Ver Resultado de Estimación' : 'Ver Resultado y Ofertar', lang)}</span>
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleOpenInCalculator(inq)}
                                      className="py-2 px-2.5 bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shadow-2xs"
                                      title="Abrir en Calculadora Técnica (Modo Técnico)"
                                    >
                                      {tPortal('Modo Técnico ➔', lang)}
                                    </button>
                                  </div>
                                </div>
                              )}

                              {/* Botón Agentes & PDAs (POL / POD) */}
                              <div className="pt-2">
                                <button
                                  type="button"
                                  onClick={() => setIsPortAgentsModalOpen(true)}
                                  className="w-full px-3 py-2 text-xs rounded-xl font-bold transition flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-300"
                                >
                                  <i className="fa-solid fa-file-invoice-dollar text-sky-600"></i>
                                  <span>{tPortal('Agentes & PDAs (POL / POD)', lang)}</span>
                                  {safeSharedPdas.length > 0 && (
                                    <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-emerald-600 text-white shadow-2xs">
                                      {safeSharedPdas.length}
                                    </span>
                                  )}
                                </button>
                              </div>

                              {/* Acción Calcular con Cerebro.ia */}
                              {inq.status !== 'REJECTED' && !isDeclined && (
                                <div className="pt-2">
                                  <button
                                    type="button"
                                    disabled={calculatingInquiryId === inq.id || inq.vettingSnapshot?.sanctionsStatus === 'BLOCKED'}
                                    onClick={() => handleCalculateWithCerebro(inq)}
                                    style={isFixed || inquiryEstimations[inq.id] ? undefined : { backgroundColor: '#4f46e5', color: '#ffffff', borderColor: '#4f46e5' }}
                                    className={`w-full px-3 py-2 text-xs rounded-xl whitespace-nowrap font-bold transition flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                                      isFixed || inquiryEstimations[inq.id]
                                        ? 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300'
                                        : '!bg-indigo-600 hover:!bg-indigo-700 !text-white'
                                    }`}
                                  >
                                    {calculatingInquiryId === inq.id ? (
                                      <>
                                        <svg className="animate-spin h-3.5 w-3.5 text-white" fill="none" viewBox="0 0 24 24">
                                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                                        </svg>
                                        <span>{tPortal('Calculando viaje con Cerebro.ia...', lang)}</span>
                                      </>
                                    ) : (
                                      <>
                                        <span>🧠</span>
                                        <span>
                                          {isFixed
                                            ? tPortal('Recalcular con Cerebro.ia (Opcional)', lang)
                                            : tPortal(inquiryEstimations[inq.id] || inq.status === 'QUOTED' ? 'Recalcular con Cerebro.ia' : 'Calcular con Cerebro.ia', lang)}
                                        </span>
                                      </>
                                    )}
                                  </button>

                                  {calculatingInquiryId === inq.id && (
                                    <div className="p-2.5 bg-indigo-50/90 border border-indigo-200 rounded-xl text-indigo-900 text-[11px] font-medium flex items-center gap-2 mt-2 w-full animate-pulse">
                                      <svg className="animate-spin h-3.5 w-3.5 text-indigo-600 shrink-0" fill="none" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                                      </svg>
                                      <span className="leading-snug">{tPortal('Calculando viaje con Cerebro.ia (puede demorar hasta 28s)...', lang)}</span>
                                    </div>
                                  )}

                                  {calculationError && (
                                    <div className="p-2.5 bg-amber-50/90 border border-amber-200 rounded-xl text-amber-900 text-[11px] font-medium flex items-center gap-1.5 mt-2 w-full">
                                      <span className="shrink-0 text-sm">⚠️</span>
                                      <span className="leading-snug">{calculationError}</span>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* PESTAÑA 2: 2. PDAs & Vetting */}
                        {ownerInquiryActiveTab === 'pdas_vetting' && (
                          <div className="space-y-5">
                            {/* 2. Vetting MADRE & Evaluación */}
                            <div className="space-y-3">
                              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                                <h4 className="text-xs font-black uppercase text-slate-800 tracking-wider flex items-center gap-1.5">
                                  <span>🛡️</span>
                                  <span>{tPortal('2. Vetting MADRE & Evaluación', lang)}</span>
                                </h4>
                              </div>

                              {/* Píldora verde destacada de Mandato Zero-Leak si mandateProof?.hasMandate */}
                              {(() => {
                                const mp = inq.mandateProof || inq.mandate_proof || buildSanitizedMandateProof({
                                  cargoMandate: inq,
                                  viewerRole: 'OWNER',
                                  workflowStage: currentWf?.workflow_stage || inq.status,
                                  routeScope: inq,
                                });

                                if (!mp?.hasMandate) return null;

                                return (
                                  <div className="p-2.5 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-950 text-xs shadow-2xs space-y-1">
                                    <div className="flex items-center justify-between gap-1 flex-wrap">
                                      <span className="font-black text-emerald-900 flex items-center gap-1.5 text-[11px] uppercase tracking-wide">
                                        <i className="fa-solid fa-stamp text-emerald-600 text-sm"></i>
                                        <span>Mandato de Carga Verificado · Carga Real (Zero-Leak)</span>
                                      </span>
                                      {mp.custodyHash && (
                                        <span className="font-mono text-[10px] font-bold bg-white text-emerald-900 px-2 py-0.5 rounded border border-emerald-200 shadow-2xs">
                                          Hash: sha256:{mp.custodyHash}
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center justify-between text-[11px] text-emerald-800 font-medium">
                                      <span>{tPortal('Alcance:', lang)} <strong className="font-bold text-emerald-950 font-mono">{mp.verifiedScope || `${inq.polName} → ${inq.podName} · ${Number(inq.cargoQtyMt || 0).toLocaleString()} MT`}</strong></span>
                                      {mp.uploadedAt && (
                                        <span className="text-[10px] text-emerald-700">{tPortal('Fecha:', lang)} {new Date(mp.uploadedAt).toLocaleDateString()}</span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })()}

                              {/* Semáforo de 4 estados de verificación */}
                              {(() => {
                                const vState = verificationEval.mandateVerificationState;
                                const shortSha = inq.mandateDocSha256Short || verificationEval.mandateDocSha256Short;

                                if (vState === 'PLATFORM_VERIFIED_SHIPPER' || (isBrokerChanneled && isNativeVerifiedShipper)) {
                                  return (
                                    <div className="p-3 bg-blue-50/90 border border-blue-200 rounded-xl text-blue-900 text-xs font-bold flex items-center gap-2">
                                      <span className="text-base shrink-0">ℹ️</span>
                                      <span className="leading-snug">
                                        {verificationEval.brokerLicenseVerified
                                          ? tPortal('✓ Bróker con Licencia SeaCharter · Carga de Cargador Verificado en Plataforma (Doble Ciego)', lang)
                                          : tPortal('Carga de Cargador Verificado en SeaCharter · Canalizada por Bróker (Doble Ciego)', lang)}
                                      </span>
                                    </div>
                                  );
                                }

                                if (vState === 'BROKER_MANDATE_CUSTODIED') {
                                  return (
                                    <div className="p-2.5 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-800 text-xs font-bold flex items-center justify-between gap-2 flex-wrap">
                                      <div className="flex items-center gap-2">
                                        <span className="text-emerald-600 font-bold text-sm">✓</span>
                                        <span>{tPortal('✓ Bróker con Licencia Verificado · Mandato Custodiado en Bóveda Zero-Leak', lang)}</span>
                                      </div>
                                      {shortSha && (
                                        <span className="font-mono text-[10px] bg-emerald-100 text-emerald-900 px-2 py-0.5 rounded border border-emerald-200 font-semibold">
                                          SHA-256: {shortSha}
                                        </span>
                                      )}
                                    </div>
                                  );
                                }

                                if (!isBrokerChanneled && isVerifiedProof) {
                                  return (
                                    <div className="p-2.5 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-800 text-xs font-bold flex items-center gap-2">
                                      <span className="text-emerald-600 font-bold">✓</span>
                                      <span>{tPortal('Carga Activa Verificada · Principal Directo', lang)}</span>
                                    </div>
                                  );
                                }

                                if (vState === 'BROKER_LICENSED_NO_DOC') {
                                  return (
                                    <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xl text-amber-900 text-xs font-bold flex items-center gap-2">
                                      <span className="text-amber-600 text-sm">⚖️</span>
                                      <span>{tPortal('Bróker con Licencia Verificado · Orden en Sondeo (Sin mandato adjunto)', lang)}</span>
                                    </div>
                                  );
                                }

                                if (isNativeVerifiedShipper) {
                                  return (
                                    <div className="p-2.5 bg-emerald-50 border border-emerald-300 rounded-xl text-emerald-800 text-xs font-bold flex items-center gap-2">
                                      <span className="text-emerald-600 font-bold">✓</span>
                                      <span>{tPortal('Carga de Cargador Verificado en SeaCharter ·', lang)} {tPortal(roleLabel, lang)}</span>
                                    </div>
                                  );
                                }

                                return (
                                  <div className="p-3 bg-rose-50/90 border border-rose-300 rounded-xl text-rose-900 text-xs font-bold flex items-center gap-2">
                                    <span className="text-base shrink-0">🚨</span>
                                    <span className="leading-snug">
                                      {tPortal('ALARMA: PUBLICACIÓN SIN VERIFICAR — Sin prueba de Principal ni mandato de Broker. Riesgo de tanteo de precio.', lang)}
                                    </span>
                                  </div>
                                );
                              })()}

                              {/* OwnerChartererTrustBadge DataBridge 5-Pillars */}
                              <OwnerChartererTrustBadge inquiry={inq} />

                              {/* UN ÚNICO bloque limpio para el Mandato de Carga */}
                              {(() => {
                                const mp = inq.mandateProof || inq.mandate_proof || buildSanitizedMandateProof({
                                  cargoMandate: inq,
                                  viewerRole: 'OWNER',
                                  workflowStage: currentWf?.workflow_stage || inq.status,
                                  routeScope: inq,
                                });

                                const hasMandate = inq.hasMandateProof === true || Boolean(mp?.hasMandate) || Boolean(inq.mandate_proof);
                                if (!hasMandate) return null;

                                return (
                                  <div className="p-3.5 bg-emerald-50/90 border-2 border-emerald-300 rounded-xl text-xs space-y-2.5 shadow-xs">
                                    <div className="flex items-center justify-between flex-wrap gap-2">
                                      <div className="flex items-center gap-2">
                                        <div className="w-6 h-6 rounded-md bg-emerald-700 text-white flex items-center justify-center text-xs">
                                          <i className="fa-solid fa-file-shield"></i>
                                        </div>
                                        <div>
                                          <h5 className="font-bold text-xs text-emerald-950 uppercase tracking-wide">
                                            {tPortal('Mandato de Carga Verificado · Zero-Leak', lang)}
                                          </h5>
                                          <p className="text-[10px] text-emerald-800">
                                            {tPortal('Prueba documental de fletamento con custodia criptográfica en Bóveda SeaCharter', lang)}
                                          </p>
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => (inq.hasMandateProof ? handleOpenMandateViewer(inq) : handleDownloadOwnerMandate(inq))}
                                        disabled={isDownloadingOwnerMandate}
                                        className="px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50"
                                      >
                                        <i className="fa-solid fa-download text-[11px]"></i>
                                        <span>{tPortal('Ver / Descargar Mandato', lang)}</span>
                                      </button>
                                    </div>
                                    {mp?.custodyHash && (
                                      <div className="flex items-center justify-between text-[11px] text-emerald-900 bg-white/80 px-2.5 py-1 rounded-lg border border-emerald-200 font-mono">
                                        <span>Hash SHA-256:</span>
                                        <span className="font-bold">{mp.custodyHash}</span>
                                      </div>
                                    )}
                                  </div>
                                );
                              })()}

                              {/* BLOQUE: PDAS PORTUARIAS COMPARTIDAS POR EL BRÓKER CON CONTROL MANUAL */}
                              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-2">
                                    <div className="w-6 h-6 rounded-md bg-indigo-700 text-white flex items-center justify-center text-xs">
                                      <i className="fa-solid fa-file-invoice-dollar"></i>
                                    </div>
                                    <div>
                                      <h4 className="font-bold text-xs text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
                                        <span>{tPortal('Costes Portuarios / PDAs Compartidas por el Bróker', lang)}</span>
                                        {safeSharedPdas.length > 0 && (
                                          <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                                            {safeSharedPdas.length}
                                          </span>
                                        )}
                                      </h4>
                                      <p className="text-[10px] text-slate-500">
                                        {tPortal('Proformas oficiales o estimaciones Zero-Leak compartidas directamente desde el Broker Desk', lang)}
                                      </p>
                                    </div>
                                  </div>
                                  {isLoadingSharedPdas && (
                                    <span className="text-[10px] text-indigo-600 flex items-center gap-1">
                                      <i className="fa-solid fa-spinner fa-spin"></i>
                                      <span>{tPortal('Consultando...', lang)}</span>
                                    </span>
                                  )}
                                </div>

                                {safeSharedPdas.length === 0 ? (
                                  <div className="p-3 bg-white rounded-lg border border-slate-200 text-center text-slate-500 text-[11px]">
                                    {tPortal('No hay proformas de PDA compartidas por el Bróker para este expediente todavía.', lang)}
                                  </div>
                                ) : (
                                  <div className="space-y-2.5">
                                    {safeSharedPdas.map((share) => {
                                      const p = share.payload_json || {};
                                      const isBlind = share.visibility_mode === 'BLIND_ZERO_LEAK';
                                      const role = share.port_role || p.port_role || 'POL';
                                      const portName = share.port_name || p.port_name || (role === 'POL' ? inq.polName : inq.podName);
                                      const totalUsd = Number(p.total_pda_usd || share.total_pda_usd || 0);
                                      const currency = p.currency || 'USD';
                                      const breakdown = p.breakdown || {};
                                      const isApplied = appliedPdaByLeg?.[role] === share.id || appliedPdaId === share.id;

                                      return (
                                        <div
                                          key={share.id}
                                          className={`p-3 rounded-lg border text-xs space-y-2 transition ${
                                            isApplied ? 'bg-emerald-50/70 border-emerald-300 shadow-2xs' : 'bg-white border-slate-200 hover:border-slate-300'
                                          }`}
                                        >
                                          <div className="flex items-center justify-between flex-wrap gap-2">
                                            <div className="flex items-center gap-2 flex-wrap">
                                              <span className="font-bold text-slate-900 text-xs">
                                                {portName}
                                              </span>
                                              <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-blue-100 text-blue-800 uppercase">
                                                {role}
                                              </span>
                                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold border flex items-center gap-1 ${
                                                isBlind
                                                  ? 'bg-sky-50 text-sky-800 border-sky-300'
                                                  : 'bg-purple-50 text-purple-800 border-purple-300'
                                              }`}>
                                                <i className={`fa-solid ${isBlind ? 'fa-shield-halved text-sky-600' : 'fa-building-circle-check text-purple-600'}`}></i>
                                                <span>{isBlind ? 'Modo Ciego Zero-Leak · Solo Cifras' : 'Proforma Oficial'}</span>
                                              </span>
                                              {p.estimated_turnaround_days != null && (
                                                <span className="text-[10px] text-slate-500 font-mono">
                                                  ⏱ {p.estimated_turnaround_days} d de escala
                                                </span>
                                              )}
                                            </div>

                                            <div className="flex items-center gap-2">
                                              <span className="font-mono font-black text-sm text-emerald-800">
                                                ${Number(totalUsd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}
                                              </span>
                                              <button
                                                type="button"
                                                data-solid-action="true"
                                                onClick={() => handleApplySharedPdaToCalculator(share)}
                                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition shadow-2xs cursor-pointer flex items-center gap-1.5 !text-white ${
                                                  isApplied
                                                    ? 'bg-emerald-600 hover:bg-emerald-700 !bg-emerald-600'
                                                    : 'bg-indigo-600 hover:bg-indigo-700 !bg-indigo-600'
                                                }`}
                                                style={{ color: '#ffffff' }}
                                                title={`Volcar $${totalUsd.toLocaleString()} a los gastos portuarios de ${role} en la Calculadora`}
                                              >
                                                <i className={`fa-solid ${isApplied ? 'fa-check' : 'fa-calculator'} text-[10px]`}></i>
                                                <span>{isApplied ? '✓ Aplicada a mi Calculadora' : 'Aplicar a mi Calculadora'}</span>
                                              </button>
                                            </div>
                                          </div>

                                          {/* Desglose Numérico de Partidas */}
                                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-1.5 bg-slate-50/70 p-2 rounded border border-slate-100 text-[11px]">
                                            <div>
                                              <span className="text-[9px] text-slate-400 font-bold uppercase block">Tasas Pto.</span>
                                              <span className="font-mono font-bold text-slate-800">{breakdown.port_dues_usd != null ? `$${Number(breakdown.port_dues_usd).toLocaleString()}` : '—'}</span>
                                            </div>
                                            <div>
                                              <span className="text-[9px] text-slate-400 font-bold uppercase block">Practicaje</span>
                                              <span className="font-mono font-bold text-slate-800">{breakdown.pilotage_usd != null ? `$${Number(breakdown.pilotage_usd).toLocaleString()}` : '—'}</span>
                                            </div>
                                            <div>
                                              <span className="text-[9px] text-slate-400 font-bold uppercase block">Remolque</span>
                                              <span className="font-mono font-bold text-slate-800">{breakdown.towage_usd != null ? `$${Number(breakdown.towage_usd).toLocaleString()}` : '—'}</span>
                                            </div>
                                            <div>
                                              <span className="text-[9px] text-slate-400 font-bold uppercase block">Amarre</span>
                                              <span className="font-mono font-bold text-slate-800">{breakdown.mooring_usd != null ? `$${Number(breakdown.mooring_usd).toLocaleString()}` : '—'}</span>
                                            </div>
                                            <div>
                                              <span className="text-[9px] text-slate-400 font-bold uppercase block">Agencia</span>
                                              <span className="font-mono font-bold text-slate-800">{breakdown.agency_fee_usd != null ? `$${Number(breakdown.agency_fee_usd).toLocaleString()}` : '—'}</span>
                                            </div>
                                            <div>
                                              <span className="text-[9px] text-slate-400 font-bold uppercase block">Otros</span>
                                              <span className="font-mono font-bold text-slate-800">{breakdown.other_usd != null ? `$${Number(breakdown.other_usd).toLocaleString()}` : '—'}</span>
                                            </div>
                                          </div>

                                          {/* Datos adicionales de la PDA respetando Zero-Leak */}
                                          <div className="flex items-center justify-between text-[11px] text-slate-600 flex-wrap gap-2 pt-0.5">
                                            {!isBlind && p.agency_name ? (
                                              <div className="flex items-center gap-2">
                                                <span>Consignatario: <strong className="text-slate-800">{p.agency_name}</strong></span>
                                                {p.agency_email && <span className="font-mono text-slate-500">({p.agency_email})</span>}
                                                {p.contact_phone && <span className="font-mono text-slate-500">Tel: {p.contact_phone}</span>}
                                                {p.has_pdf && p.pdf_data_url && (
                                                  <a
                                                    href={p.pdf_data_url}
                                                    download={p.pdf_file_name || `PDA_${p.agency_name}.pdf`}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="inline-flex items-center gap-1 font-bold text-blue-700 hover:text-blue-900 underline ml-2"
                                                  >
                                                    <i className="fa-solid fa-file-pdf text-red-600"></i>
                                                    <span>{p.pdf_file_name || 'Descargar Proforma'}</span>
                                                  </a>
                                                )}
                                              </div>
                                            ) : (
                                              <span className="text-[10px] text-slate-400 italic">
                                                🔒 Datos de contacto y archivo oficial custodiados por el Bróker (Zero-Leak).
                                              </span>
                                            )}

                                            {p.notes && (
                                              <span className="text-[11px] text-slate-500 italic">
                                                Notas: {p.notes}
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>

                              {/* Botón Ver Informe Vetting */}
                              <div className="pt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedVettingInquiry(inq);
                                    setSyncNotice('');
                                  }}
                                  className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs"
                                >
                                  <span>🔍</span>
                                  <span>{tPortal('Ver Informe Vetting Completo', lang)}</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* PESTAÑA 3: 3. Recap & Charter Party */}
                        {ownerInquiryActiveTab === 'recap_cp' && (
                          <div className="space-y-5">
                            {/* PANEL DE CIRCUITO CERRADO: NOMINACIÓN Y CHARTER PARTY (OWNER) */}
                            {(() => {
                              const currentWorkflow = currentWf || ownerWorkflowsMap?.[inq.id] || null;
                              if (!currentWorkflow && !inq.isBrokerRfq && !inq.brokerFixtureId) return null;
                              const wfStage = currentWorkflow?.workflow_stage || stage || 'PENDING';
                              const isNominationReq = wfStage === 'SENT_TO_OWNER_FOR_RECAP' || (wfStage === 'CHARTERER_DETAILS_SUBMITTED' && inq.channel_mode === 'DIRECT');
                              const isCpSentVerif = wfStage === 'CP_SENT_FOR_VERIFICATION';
                              const isCpFinal = wfStage === 'CP_FINAL_ISSUED' || isFixed;
                              const isOwnerVerif = Boolean(currentWorkflow?.owner_cp_verified_at);

                              return (
                                <div className="p-4 bg-gradient-to-br from-blue-50/60 to-white rounded-2xl border border-blue-200 shadow-xs space-y-3">
                                  <div className="flex items-center justify-between border-b border-blue-100 pb-2 flex-wrap gap-2">
                                    <div className="flex items-center gap-2">
                                      <div className="w-6 h-6 rounded-md bg-blue-700 text-white flex items-center justify-center text-xs font-bold shrink-0">
                                        <i className="fa-solid fa-ship"></i>
                                      </div>
                                      <div>
                                        <h5 className="font-black text-xs text-slate-900 uppercase tracking-wider">
                                          Circuito Cerrado: Nominación de Buque & Charter Party
                                        </h5>
                                        <p className="text-[10px] text-slate-500 font-medium">
                                          Formalización legal y nominación de flota en SeaCharter
                                        </p>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => fetchWorkflowForOwnerInquiry(inq)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition shadow-2xs cursor-pointer"
                                        title="Actualizar estado del expediente en tiempo real"
                                      >
                                        <i className="fa-solid fa-arrows-rotate text-[9px] text-blue-600"></i>
                                        <span>↻ Actualizar</span>
                                      </button>
                                      {currentWorkflow && (
                                        <span className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-blue-100 text-blue-900 border border-blue-300">
                                          {stage} · v{currentWorkflow.version || 1}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {/* FASE: NOMINACIÓN REQUERIDA */}
                                  {isNominationRequired && (
                                    <div className="p-3.5 bg-amber-50 rounded-xl border border-amber-300 space-y-2.5">
                                      <div className="flex items-center justify-between">
                                        <span className="font-black text-xs text-amber-950 uppercase flex items-center gap-1.5">
                                          <i className="fa-solid fa-bell text-amber-600"></i>
                                          <span>Acción Requerida: Nominación Formal de Buque</span>
                                        </span>
                                        <span className="text-[9px] font-bold bg-amber-200 text-amber-900 px-2 py-0.5 rounded">
                                          Borrador Bróker Recibido
                                        </span>
                                      </div>
                                      <p className="text-[11px] text-amber-900 leading-tight">
                                        El bróker ha remitido los términos de la carga. Para proceder con el Fixture Recap definitivo, debes nominar el buque definitivo y confirmar tus datos societarios y bancarios.
                                      </p>

                                      <button
                                        type="button"
                                        onClick={() => handleOpenNominateVesselModal(inq, currentWorkflow)}
                                        data-solid-action="true"
                                        style={{ color: '#ffffff', backgroundColor: '#2563eb', borderColor: '#1d4ed8' }}
                                        className="sc-btn-solid-blue w-full py-2.5 px-3 rounded-xl !bg-blue-600 hover:!bg-blue-700 !text-white font-black text-xs transition shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                                      >
                                        <i className="fa-solid fa-ship"></i>
                                        <span className="!text-white" style={{ color: '#ffffff' }}>Nominar Buque y Proponer Fixture Final</span>
                                      </button>
                                    </div>
                                  )}

                                  {/* FASE: CP_SENT_FOR_VERIFICATION */}
                                  {isCpSentVerification && (() => {
                                    const isDirect = currentWorkflow?.channel_mode === 'DIRECT' || (!inq.broker_fixture_id && !inq.brokerFixtureId && currentWorkflow?.channel_mode !== 'BROKER');
                                    const bothVerified = Boolean(currentWorkflow?.owner_cp_verified_at && currentWorkflow?.charterer_cp_verified_at);

                                    return (
                                      <div className="p-3.5 bg-white rounded-xl border border-blue-200 space-y-3">
                                        <div className="flex items-center justify-between">
                                          <span className="font-black text-xs text-blue-900 uppercase flex items-center gap-1.5">
                                            <i className="fa-solid fa-file-contract text-blue-600"></i>
                                            <span>{isDirect ? tPortal('Charter Party (GENCON 94) Emitida para Verificación', lang) : tPortal('Charter Party (GENCON 94) Emitida por el Bróker', lang)}</span>
                                          </span>
                                          <span className="text-[9px] font-bold bg-blue-100 text-blue-800 px-2 py-0.5 rounded">
                                            {isOwnerVerified ? 'Verificado por Armador OK' : 'Pendiente tu Verificación'}
                                          </span>
                                        </div>

                                        {/* Visor amplio BIMCO GENCON 94 oficial - Idéntico en Pantalla e Impresión */}
                                        <div className="p-3.5 bg-white text-slate-900 border border-slate-300 rounded-xl max-h-[540px] overflow-y-auto shadow-inner text-xs">
                                          <div
                                            className="gencon-rendered-container w-full notranslate"
                                            translate="no"
                                            dangerouslySetInnerHTML={{
                                              __html: stabilizeGenconHtml(
                                                currentWorkflow?.charter_party_json?.editorState?.renderedHtml || currentWorkflow?.charter_party_json?.renderedHtml || '',
                                                currentWorkflow,
                                                inq,
                                                null
                                              )
                                            }}
                                          />
                                        </div>

                                        <div className="flex flex-wrap items-center gap-2 pt-1">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              const renderedHtml = currentWorkflow?.charter_party_json?.editorState?.renderedHtml || currentWorkflow?.charter_party_json?.renderedHtml;
                                              printCleanGenconDocument({
                                                html: renderedHtml,
                                                text: currentWorkflow?.cp_document_text,
                                                workflow: currentWorkflow,
                                                inquiry: inq,
                                                title: `SeaCharter Core PRO - Charter Party ${currentWorkflow?.charter_party_number || ''}`,
                                                sealInfo: isCpFinalIssued ? {
                                                  isFinal: true,
                                                  cpNumber: currentWorkflow?.charter_party_number,
                                                  issuedAt: currentWorkflow?.cp_final_issued_at,
                                                  ownerVerifiedAt: currentWorkflow?.owner_cp_verified_at,
                                                  chartererVerifiedAt: currentWorkflow?.charterer_cp_verified_at,
                                                } : null,
                                              });
                                            }}
                                            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs border border-slate-300 transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                                          >
                                            <i className="fa-solid fa-print text-slate-600"></i>
                                            <span>PDF / Imprimir</span>
                                          </button>

                                          <button
                                            type="button"
                                            onClick={() => handleOwnerVerifyCp(currentWorkflow?.id, true)}
                                            disabled={isSubmittingOwnerAction || isOwnerVerified}
                                            data-solid-action="true"
                                            style={{ color: '#ffffff', backgroundColor: isOwnerVerified ? '#047857' : '#059669', borderColor: '#047857' }}
                                            className={`sc-btn-solid-emerald flex-1 py-2 px-3 rounded-xl font-black text-xs transition shadow-xs flex items-center justify-center gap-2 cursor-pointer ${
                                              isOwnerVerified
                                                ? '!bg-emerald-700 !text-white'
                                                : '!bg-emerald-600 hover:!bg-emerald-700 !text-white'
                                            }`}
                                          >
                                            <i className="fa-solid fa-certificate"></i>
                                            <span className="!text-white" style={{ color: '#ffffff' }}>{isOwnerVerified ? '✓ Conforme Sellado' : '✅ Conforme con Charter Party'}</span>
                                          </button>

                                          <button
                                            type="button"
                                            onClick={() => {
                                              setOwnerCorrectionRemarks('');
                                              setOwnerCorrectionModalOpen(true);
                                            }}
                                            className="py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-bold text-xs transition flex items-center gap-1.5 cursor-pointer"
                                          >
                                            <i className="fa-solid fa-pen-to-square text-rose-600"></i>
                                            <span>✏️ Solicitar corrección</span>
                                          </button>
                                        </div>

                                        {/* Emisión final C/P directa por el armador si ambas partes han sellado su verificación */}
                                        {isDirect && bothVerified && !isCpFinalIssued && (
                                          <div className="pt-2 border-t border-blue-200">
                                            <button
                                              type="button"
                                              onClick={() => handleOwnerIssueFinalCp(currentWorkflow.id)}
                                              disabled={isSubmittingOwnerAction}
                                              data-solid-action="true"
                                              style={{ color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' }}
                                              className="sc-btn-solid-emerald w-full py-2.5 px-3 rounded-xl !bg-emerald-600 hover:!bg-emerald-700 !text-white font-black text-xs transition shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                                            >
                                              <i className="fa-solid fa-stamp"></i>
                                              <span className="!text-white" style={{ color: '#ffffff' }}>Emitir y Sellar Charter Party Definitiva (Cierre de Operación) →</span>
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })()}

                                  {/* FASE: CP_FINAL_ISSUED */}
                                  {isCpFinalIssued && (
                                    <div className="p-3.5 bg-emerald-50 rounded-xl border border-emerald-300 space-y-3">
                                      <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                          <div className="w-6 h-6 rounded-md bg-emerald-600 text-white flex items-center justify-center text-xs">
                                            <i className="fa-solid fa-circle-check"></i>
                                          </div>
                                          <div>
                                            <h6 className="font-black text-xs text-emerald-950 uppercase">
                                              FIXED · Charter Party Definitiva
                                            </h6>
                                            <span className="font-mono text-[10px] text-emerald-800 font-bold">
                                              {currentWorkflow?.charter_party_number || inq.reference || 'CP Cerrada'}
                                            </span>
                                          </div>
                                        </div>
                                        <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-emerald-200 text-emerald-900">
                                          Operación Cerrada
                                        </span>
                                      </div>

                                      {/* Visor amplio oficial BIMCO GENCON 94 Sellado Definitivo */}
                                      <div className="p-3.5 bg-white text-slate-900 border border-slate-300 rounded-xl max-h-[540px] overflow-y-auto shadow-inner text-xs">
                                        <div
                                          className="gencon-rendered-container w-full notranslate"
                                          translate="no"
                                          dangerouslySetInnerHTML={{
                                            __html: stabilizeGenconHtml(
                                              currentWorkflow?.charter_party_json?.editorState?.renderedHtml || currentWorkflow?.charter_party_json?.renderedHtml || '',
                                              currentWorkflow,
                                              inq,
                                              {
                                                isFinal: true,
                                                cpNumber: currentWorkflow?.charter_party_number,
                                                issuedAt: currentWorkflow?.cp_final_issued_at,
                                                ownerVerifiedAt: currentWorkflow?.owner_cp_verified_at,
                                                chartererVerifiedAt: currentWorkflow?.charterer_cp_verified_at,
                                              }
                                            )
                                          }}
                                        />
                                      </div>

                                      <div className="flex flex-wrap items-center gap-2 pt-1">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            const renderedHtml = currentWorkflow?.charter_party_json?.editorState?.renderedHtml || currentWorkflow?.charter_party_json?.renderedHtml;
                                            printCleanGenconDocument({
                                              html: renderedHtml,
                                              text: currentWorkflow?.cp_document_text,
                                              workflow: currentWorkflow,
                                              inquiry: inq,
                                              title: `SeaCharter Core PRO - Charter Party Definitiva ${currentWorkflow?.charter_party_number || ''}`,
                                              sealInfo: {
                                                isFinal: true,
                                                cpNumber: currentWorkflow?.charter_party_number,
                                                issuedAt: currentWorkflow?.cp_final_issued_at,
                                                ownerVerifiedAt: currentWorkflow?.owner_cp_verified_at,
                                                chartererVerifiedAt: currentWorkflow?.charterer_cp_verified_at,
                                              },
                                            });
                                          }}
                                          className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs transition flex items-center gap-2 cursor-pointer shadow-sm"
                                        >
                                          <i className="fa-solid fa-print"></i>
                                          <span>Ver / Imprimir Charter Party</span>
                                        </button>

                                        {currentWorkflow?.id && (
                                          <button
                                            type="button"
                                            onClick={() => handleDispatchEmailOwner(currentWorkflow.id)}
                                            className="px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold text-xs transition flex items-center gap-1.5 cursor-pointer"
                                          >
                                            <i className="fa-regular fa-envelope text-emerald-700"></i>
                                            <span>📧 Enviar copia por Email</span>
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  )}

                                  {/* ESTADO INTERMEDIO O EN ESPERA CUANDO NO HAY ACCIÓN DIRECTA */}
                                  {!isNominationRequired && !isCpSentVerification && !isCpFinalIssued && (() => {
                                    const isDirect = currentWorkflow?.channel_mode === 'DIRECT' || (!inq.broker_fixture_id && !inq.brokerFixtureId && currentWorkflow?.channel_mode !== 'BROKER');

                                    if (isDirect && (wfStage === 'RECAP_ACCEPTED_BY_CHARTERER' || wfStage === 'CP_DRAFT_READY')) {
                                      return (
                                        <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-300 space-y-2.5">
                                          <div className="flex items-center justify-between">
                                            <span className="font-black text-xs text-emerald-950 uppercase flex items-center gap-1.5">
                                              <i className="fa-solid fa-file-signature text-emerald-700"></i>
                                              <span>Paso 6/6 · El Cargador ha Aceptado el Fixture Recap</span>
                                            </span>
                                            <span className="text-[9px] font-bold bg-emerald-200 text-emerald-900 px-2 py-0.5 rounded">
                                              Recap Confirmado Clean
                                            </span>
                                          </div>
                                          <p className="text-[11px] text-emerald-900 leading-relaxed">
                                            El cargador ha aceptado formalmente el Fixture Recap definitivo. Como armador directo, genera y emite el borrador de Charter Party (GENCON 94) para la doble verificación digital.
                                          </p>
                                          <button
                                            type="button"
                                            onClick={() => handleOwnerGenerateAndSendCp(currentWorkflow.id)}
                                            disabled={isSubmittingOwnerAction}
                                            data-solid-action="true"
                                            style={{ color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' }}
                                            className="sc-btn-solid-emerald w-full py-2.5 px-3 rounded-xl !bg-emerald-600 hover:!bg-emerald-700 !text-white font-black text-xs transition shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                                          >
                                            <i className="fa-solid fa-file-contract"></i>
                                            <span className="!text-white" style={{ color: '#ffffff' }}>Generar y Enviar Borrador Charter Party (GENCON 94) →</span>
                                          </button>
                                        </div>
                                      );
                                    }

                                    return (!currentWorkflow || stage === 'PENDING' || stage === 'CHARTERER_DETAILS_SUBMITTED') ? (
                                      (inq.status === 'PENDING' && !currentWorkflow) ? (
                                        <div className="p-3.5 bg-amber-50/80 rounded-xl border border-amber-200 text-xs text-amber-900 space-y-1.5">
                                          <div className="flex items-center gap-1.5 font-bold">
                                            <i className="fa-solid fa-hourglass-start text-amber-600"></i>
                                            <span>{tPortal('Pendiente de cotización del Armador', lang)}</span>
                                          </div>
                                          <p className="text-[11px] text-amber-800 leading-relaxed">
                                            {tPortal('Solicitud recibida. Remite tu cotización o propuesta comercial para activar la tramitación del Fixture Recap con el Bróker.', lang)}
                                          </p>
                                        </div>
                                      ) : (
                                        <div className="p-3.5 bg-blue-50/80 rounded-xl border border-blue-200 text-xs text-blue-900 space-y-1.5">
                                          <div className="flex items-center gap-1.5 font-bold">
                                            <i className="fa-solid fa-clock text-blue-600"></i>
                                            <span>{tPortal('Cotización en Tramitación', lang)}</span>
                                          </div>
                                          <p className="text-[11px] text-blue-800 leading-relaxed">
                                            {tPortal('⏳ Cotización remitida al Bróker. Esperando que el Bróker envíe el borrador de Fixture Recap para proceder con la nominación formal del buque.', lang)}
                                          </p>
                                        </div>
                                      )
                                    ) : (
                                      <div className="p-3.5 bg-purple-50/80 rounded-xl border border-purple-200 text-xs text-purple-900 space-y-1.5">
                                        <div className="flex items-center gap-1.5 font-bold">
                                          <i className="fa-solid fa-circle-check text-purple-600"></i>
                                          <span>{tPortal('Nominación y Propuesta Transmitidas', lang)}</span>
                                        </div>
                                        <p className="text-[11px] text-purple-800 leading-relaxed">
                                          {isDirect
                                            ? tPortal('✓ Propuesta y buque nominado enviados al Cargador. Esperando borrador de Charter Party (GENCON 94) para verificación.', lang)
                                            : tPortal('✓ Propuesta y buque nominado enviados al Bróker. Esperando borrador de Charter Party (GENCON 94) para verificación.', lang)}
                                        </p>
                                      </div>
                                    );
                                  })()}
                                </div>
                              );
                            })()}

                            {/* 3. Contacto Directo del Cargador */}
                            <div className="space-y-3">
                              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                                <h4 className="text-xs font-black uppercase text-slate-800 tracking-wider flex items-center gap-1.5">
                                  <span>🤝</span>
                                  <span>{tPortal('3. Contacto Directo del Cargador', lang)}</span>
                                </h4>
                              </div>

                              {isContactUnlocked ? (
                                (() => {
                                  const charContact = inq.chartererContactSnapshot || {};
                                  const companyName = charContact.companyName || inq.charterer_company_name || inq.client_name || inq.chartererName || currentWf?.charterer_legal_name || currentWf?.charterer_company_name;
                                  const contactName = charContact.contactName || inq.chartererContactName || inq.client_contact_name || currentWf?.charterer_contact_name;
                                  const contactEmail = charContact.email || inq.chartererEmail || inq.client_email || currentWf?.charterer_email || '';
                                  const contactPhone = charContact.phone || inq.chartererPhone || inq.client_phone || currentWf?.charterer_phone || '';
                                  const mailtoSubject = encodeURIComponent(`Fixture Recap: ${inq.cargoProduct || 'Cargo'} ${inq.cargoQtyMt || ''} MT ${inq.polName || ''} - ${inq.podName || ''}`);
                                  const mailtoBody = encodeURIComponent(buildOwnerFixtureRecapText(inq));
                                  const mailtoHref = contactEmail ? `mailto:${contactEmail}?subject=${mailtoSubject}&body=${mailtoBody}` : '#';
                                  const hasDirectInfo = Boolean(companyName || contactEmail || contactPhone || contactName);

                                  return (
                                    <div className="bg-emerald-50/90 border-2 border-emerald-300 rounded-xl p-4 text-xs shadow-xs space-y-3">
                                      <div className="flex items-center justify-between">
                                        <span className="font-extrabold text-emerald-950 flex items-center gap-1.5 text-xs">
                                          <span>🤝</span>
                                          <span>{tPortal('Contacto Directo del Cargador', lang)}</span>
                                        </span>
                                        <span
                                          data-solid-action="true"
                                          style={{ color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' }}
                                          className="sc-btn-solid-emerald px-2 py-0.5 rounded-full text-[10px] font-bold !bg-emerald-600 !text-white border border-emerald-700 uppercase tracking-wider"
                                        >
                                          <span className="!text-white" style={{ color: '#ffffff' }}>{tPortal('Contacto Desbloqueado (NDA)', lang)}</span>
                                        </span>
                                      </div>

                                      {hasDirectInfo ? (
                                        <div className="bg-white/90 p-3 rounded-lg border border-emerald-200 text-slate-800 space-y-1.5">
                                          <div className="font-bold text-slate-900 text-sm flex items-center justify-between">
                                            <span>{companyName || 'Cargador Principal'}</span>
                                            <span className="text-[10px] font-normal text-slate-500 font-mono">
                                              {inq.contactUnlockedAt ? new Date(inq.contactUnlockedAt).toLocaleDateString() : ''}
                                            </span>
                                          </div>
                                          {contactName && (
                                            <div className="text-xs text-slate-600 flex items-center gap-1.5">
                                              <span>👤 {contactName}</span>
                                            </div>
                                          )}
                                          <div className="text-xs flex flex-wrap items-center gap-3 pt-1 border-t border-slate-100">
                                            {contactEmail && (
                                              <a
                                                href={mailtoHref}
                                                className="text-blue-600 hover:text-blue-800 underline font-medium flex items-center gap-1"
                                              >
                                                <span>✉️</span>
                                                <span>{contactEmail}</span>
                                              </a>
                                            )}
                                            {contactPhone && (
                                              <a
                                                href={`tel:${contactPhone}`}
                                                className="text-emerald-700 hover:text-emerald-900 font-medium flex items-center gap-1"
                                              >
                                                <span>📞</span>
                                                <span>{contactPhone}</span>
                                              </a>
                                            )}
                                          </div>
                                        </div>
                                      ) : (
                                        <div className="bg-white/90 p-3 rounded-lg border border-emerald-200 text-slate-700 italic text-[11px]">
                                          {tPortal('Contacto desbloqueado · Pendiente de completar ficha por contraparte', lang)}
                                        </div>
                                      )}

                                      {(() => {
                                        const currentWorkflow = currentWf || ownerWorkflowsMap?.[inq.id] || null;
                                        const isRecapIssued = Boolean(
                                          isFixed ||
                                          isOnSubs ||
                                          (currentWorkflow && [
                                            'OWNER_RECAP_PROPOSED',
                                            'SENT_TO_CHARTERER',
                                            'RECAP_SENT_TO_CHARTERER',
                                            'FINAL_RECAP_SENT_TO_CHARTERER',
                                            'RECAP_ACCEPTED_BY_CHARTERER',
                                            'CP_DRAFT_READY',
                                            'CP_DRAFT_GENERATED',
                                            'CP_SENT_FOR_VERIFICATION',
                                            'CP_FINAL_ISSUED'
                                          ].includes(currentWorkflow.workflow_stage)) ||
                                          Boolean(currentWorkflow?.recap_text) ||
                                          Boolean(currentWorkflow?.owner_proposal_json) ||
                                          Boolean(currentWorkflow?.owner_recap_submitted_at) ||
                                          Boolean(inq.recapText || inq.recap_text)
                                        );

                                        return (
                                          <div className="space-y-2 w-full">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setOwnerInquiryActiveTab('recap_cp');
                                                if (!isRecapIssued) {
                                                  handleOpenNominateVesselModal(inq, currentWorkflow);
                                                }
                                              }}
                                              data-solid-action="true"
                                              style={{ color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' }}
                                              className="sc-btn-solid-emerald w-full py-2.5 px-4 rounded-xl !bg-emerald-600 hover:!bg-emerald-700 !text-white font-black text-xs transition shadow-xs flex items-center justify-center gap-2 cursor-pointer text-center whitespace-nowrap"
                                            >
                                              <i className="fa-solid fa-file-signature text-xs"></i>
                                              <span className="!text-white" style={{ color: '#ffffff' }}>
                                                {isRecapIssued
                                                  ? tPortal('Ver Fixture Recap Emitido →', lang)
                                                  : tPortal('Emitir y Enviar Fixture Recap →', lang)}
                                              </span>
                                            </button>

                                            <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                              {contactEmail ? (
                                                <a
                                                  href={`mailto:${contactEmail}?subject=${encodeURIComponent(`[SeaCharter Core PRO] ${inq.cargoProduct || 'Cargo'} - ${inq.polName || ''} / ${inq.podName || ''}`)}`}
                                                  className="flex-1 min-w-[120px] px-3 py-1.5 rounded-lg text-xs font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap text-center"
                                                  title={tPortal('Escribir email', lang)}
                                                >
                                                  <i className="fa-regular fa-envelope text-slate-500"></i>
                                                  <span>{tPortal('Escribir email', lang)}</span>
                                                </a>
                                              ) : null}

                                              <button
                                                type="button"
                                                onClick={() => handleCopyChartererDetails(inq)}
                                                className="flex-1 min-w-[120px] px-3 py-1.5 rounded-lg text-xs font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 transition flex items-center justify-center gap-1 cursor-pointer shadow-2xs whitespace-nowrap"
                                              >
                                                {copiedChartererId === inq.id && <span>✓ </span>}
                                                <span>
                                                  {copiedChartererId === inq.id
                                                    ? tPortal('✓ Copiado', lang)
                                                    : tPortal('Copiar resumen', lang)}
                                                </span>
                                              </button>
                                            </div>
                                          </div>
                                        );
                                      })()}
                                    </div>
                                  );
                                })()
                              ) : (
                                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-500">
                                  <p>{tPortal('El contacto directo se desbloqueará una vez que ambas partes acepten la cotización.', lang)}</p>
                                </div>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Barra de Control Discreta al Pie */}
                        <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2 mt-4">
                          <div className="flex items-center gap-2">
                            {unreadIds?.has(inq.id) && (
                              <button
                                type="button"
                                onClick={() => markInquirySeenHandler(inq.id)}
                                className="text-xs font-bold text-slate-600 hover:text-slate-900 px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 transition cursor-pointer border border-slate-200"
                              >
                                ✓ {tPortal('Marcar visto', lang)}
                              </button>
                            )}
                            {isPending && (
                              <button
                                type="button"
                                onClick={() => handleInquiryDecision(inq.id, 'REJECTED')}
                                className="px-2.5 py-1 text-xs rounded-lg whitespace-nowrap leading-none bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold transition cursor-pointer"
                              >
                                {tPortal('✕ Rechazar', lang)}
                              </button>
                            )}
                          </div>

                          <div>
                            {isBlocked ? (
                              <button
                                type="button"
                                onClick={() => handleUnblockShipper(inq)}
                                className="px-2.5 py-1 text-xs rounded-lg whitespace-nowrap leading-none bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                                title="Desbloquear a este cargador para volver a ver sus solicitudes"
                              >
                                <span>🔓</span>
                                <span>{tPortal('Desbloquear', lang)}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleBlockShipper(inq)}
                                className="px-2.5 py-1 text-xs rounded-lg whitespace-nowrap leading-none bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 font-semibold transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                                title="Bloquear permanentemente a este cargador"
                              >
                                <span>🚫</span>
                                <span>{tPortal('Bloquear cargador', lang)}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        )}

        {/* ----------------------------------------------------------------------- */}
        {/* PESTAÑA 3: Estimador & Viajes / ESTIMADOR & VIAJES                     */}
        {/* ----------------------------------------------------------------------- */}
        {activeTab === 'voyages' && (
          <div className="flex-1 overflow-y-auto p-6 min-h-0 pb-32" style={{ backgroundColor: '#0B3040', paddingBottom: '8rem' }}>
            <div className="w-full max-w-none px-4 lg:px-6 space-y-6">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                <div>
                  <h2 className="text-base font-bold text-slate-900 uppercase flex items-center gap-2">
                    <span>{tPortal('⏱️ Expedientes de Viajes & Seguimiento de Plancha', lang)}</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    {tPortal('Contratos de fletamento activos de %s. Cálculo de demoras, liquidación de laytime y estado de ruta.', lang, session?.organization?.name || (lang === 'en' ? 'your shipping line' : 'su naviera'))}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined' && typeof window.switchTab === 'function') {
                      window.switchTab('estimator');
                    }
                  }}
                  style={{ backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' }}
                  className="px-4 py-2 rounded-xl text-xs font-bold !bg-blue-600 hover:!bg-blue-700 !text-white transition flex items-center gap-2 shadow-xs cursor-pointer"
                >
                  <span>{tPortal('➕ Abrir Estimador TCE', lang)}</span>
                </button>
              </div>

              {/* Voyages Table (Full 100% Width) */}
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-sm w-full">
                <div className="w-full overflow-x-auto">
                  <table
                    style={{ width: '100%', minWidth: '100%', display: 'table', tableLayout: 'auto' }}
                    className="w-full text-left border-collapse text-xs"
                  >
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-bold text-[10px] tracking-wider">
                      <tr>
                        <th className="p-4 w-[16%]">Contrato / Ref</th>
                        <th className="p-4 w-[16%]">Buque / IMO</th>
                        <th className="p-4 w-[18%]">Ruta (POL ➔ POD)</th>
                        <th className="p-4 w-[16%]">Mercancía (MT)</th>
                        <th className="p-4 w-[12%]">Progreso</th>
                        <th className="p-4 w-[10%]">Demurrage</th>
                        <th className="p-4 w-[12%] text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {mergedVoyages.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-slate-400 font-semibold">
                            No hay contratos registrados para esta organización.
                          </td>
                        </tr>
                      ) : (
                        mergedVoyages.map((voy) => (
                          <tr key={voy.id} className="hover:bg-slate-50/80 transition">
                            <td className="p-4 font-mono font-bold text-blue-600">{voy.contract_ref}</td>
                            <td className="p-4">
                              <div className="font-bold text-slate-900 uppercase">{voy.vessel_name}</div>
                              <div className="text-[10px] font-mono text-slate-400">IMO {voy.imo_number}</div>
                            </td>
                            <td className="p-4">
                              <div className="text-slate-900 font-semibold">{voy.pol_name}</div>
                              <div className="text-slate-500">➔ {voy.pod_name}</div>
                            </td>
                            <td className="p-4">
                              <div className="text-slate-800 font-medium">{voy.cargo_name}</div>
                              <div className="font-mono text-slate-400">{Number(voy.cargo_quantity_mt).toLocaleString()} MT</div>
                            </td>
                            <td className="p-4">
                              <div className="flex items-center gap-2">
                                <div className="w-20 bg-slate-200 h-2 rounded-full overflow-hidden">
                                  <div
                                    className="bg-blue-600 h-full rounded-full"
                                    style={{ width: `${Math.min(100, Math.max(5, voy.route_progress_pct || 0))}%` }}
                                  ></div>
                                </div>
                                <span className="font-mono text-[11px] text-slate-600">
                                  {Math.round(voy.route_progress_pct || 0)}%
                                </span>
                              </div>
                            </td>
                            <td className="p-4 font-mono font-bold text-slate-900">
                              ${Number(voy.demurrage_usd || 0).toLocaleString()} USD
                            </td>
                            <td className="p-4 text-right">
                              <div className="flex items-center justify-end gap-2">
                                {voy.inquiry_id && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveTab('vetting');
                                      setSelectedInquiryId(voy.inquiry_id);
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold transition cursor-pointer text-[11px] shadow-2xs whitespace-nowrap"
                                  >
                                    Abrir Expediente
                                  </button>
                                )}
                                {voy.workflow && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const wf = voy.workflow;
                                      const renderedHtml = wf.charter_party_json?.editorState?.renderedHtml || wf.charter_party_json?.renderedHtml;
                                      printCleanGenconDocument({
                                        html: renderedHtml,
                                        text: wf.cp_document_text,
                                        title: `SeaCharter Core PRO - Charter Party ${wf.charter_party_number || voy.contract_ref}`,
                                        sealInfo: {
                                          isFinal: true,
                                          cpNumber: wf.charter_party_number || voy.contract_ref,
                                          issuedAt: wf.cp_final_issued_at,
                                          ownerVerifiedAt: wf.owner_cp_verified_at,
                                          chartererVerifiedAt: wf.charterer_cp_verified_at,
                                        },
                                      });
                                    }}
                                    className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold transition cursor-pointer text-[11px] shadow-2xs whitespace-nowrap"
                                  >
                                    Ver C/P PDF
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleOpenTrackingForVoyage(voy, 'executive')}
                                  className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-800 hover:text-blue-700 border border-slate-200 font-bold transition cursor-pointer text-[11px] shadow-2xs whitespace-nowrap"
                                >
                                  Dashboard &amp; Plancha
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ----------------------------------------------------------------------- */}
        {/* PESTAÑA 4: HISTORIAL DE RECAPS (SOLO LECTURA / ZERO-LEAK)               */}
        {/* ----------------------------------------------------------------------- */}
        {activeTab === 'recaps' && (
          <div className="flex-1 overflow-y-auto p-6 min-h-0 pb-32" style={{ backgroundColor: '#0B3040', paddingBottom: '8rem' }}>
            <div className="w-full max-w-none px-4 lg:px-6 space-y-6">
              <header className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex items-center justify-between flex-wrap gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 flex items-center justify-center text-lg">
                    <i className="fa-solid fa-file-contract"></i>
                  </div>
                  <div>
                    <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                      <span>{tPortal('Historial de Recaps de Fletamento', lang)}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-100 text-slate-600 border border-slate-200 font-mono">
                        {mergedOwnerRecaps.length}
                      </span>
                    </h2>
                    <p className="text-xs text-slate-500">
                      {tPortal('Copia oficial de términos acordados para tus buques bajo intermediación de bróker (On Subs & Final Recaps).', lang)}
                    </p>
                  </div>
                </div>
                <div className="text-[11px] text-slate-500 font-medium bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200 flex items-center gap-2">
                  <i className="fa-solid fa-shield-halved text-blue-600"></i>
                  <span>{tPortal('Zero-Leak: Vista confidencial filtrada para el armador', lang)}</span>
                </div>
              </header>

              {mergedOwnerRecaps.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-3 shadow-xs">
                  <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 mx-auto flex items-center justify-center text-xl">
                    <i className="fa-regular fa-folder-open"></i>
                  </div>
                  <h3 className="font-bold text-sm text-slate-800">
                    {tPortal('No hay recapitulativos registrados todavía', lang)}
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    {tPortal('Cuando el bróker formalice un Fixture Recap (On Subs) o un Final Recap (Clean) asociado a tus buques, se archivará aquí de forma automática.', lang)}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {mergedOwnerRecaps.map((recap) => {
                    const isFinal = recap.mode === 'final';
                    const dateLabel = recap.created_at ? new Date(recap.created_at).toLocaleString() : 'Fecha N/D';

                    return (
                      <article
                        key={recap.id}
                        className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-4 hover:border-slate-300 transition"
                      >
                        <div className="flex items-center justify-between gap-3 flex-wrap border-b border-slate-100 pb-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 ${
                                isFinal
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                  : 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                              }`}
                            >
                              <i className={`fa-solid ${isFinal ? 'fa-certificate' : 'fa-hourglass-half'}`}></i>
                              <span>{isFinal ? 'FINAL RECAP (FIXED / CLEAN)' : 'FIXTURE RECAP (ON SUBS)'}</span>
                            </span>

                            <span className="text-xs font-mono font-bold text-slate-800">
                              Ref #{recap.fixture_id || recap.id}
                            </span>

                            <span className="text-slate-300">·</span>

                            <span className="text-xs font-black text-slate-900">
                              {recap.load_port} &rarr; {recap.discharge_port}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            {recap.inquiry_id && (
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveTab('vetting');
                                  setSelectedInquiryId(recap.inquiry_id);
                                }}
                                className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border border-blue-200"
                              >
                                <span>Abrir Expediente</span>
                              </button>
                            )}
                            {(recap.workflow || recap.charter_party_number) && (
                              <button
                                type="button"
                                onClick={() => {
                                  const wf = recap.workflow || ownerWorkflowsMap?.[recap.inquiry_id];
                                  const renderedHtml = wf?.charter_party_json?.editorState?.renderedHtml || wf?.charter_party_json?.renderedHtml;
                                  printCleanGenconDocument({
                                    html: renderedHtml,
                                    text: wf?.cp_document_text || recap.recap_text,
                                    title: `SeaCharter Core PRO - Charter Party ${wf?.charter_party_number || recap.charter_party_number || recap.reference}`,
                                    sealInfo: {
                                      isFinal: true,
                                      cpNumber: wf?.charter_party_number || recap.charter_party_number || recap.reference,
                                      issuedAt: wf?.cp_final_issued_at,
                                      ownerVerifiedAt: wf?.owner_cp_verified_at,
                                      chartererVerifiedAt: wf?.charterer_cp_verified_at,
                                    },
                                  });
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border border-emerald-200"
                              >
                                <span>Ver C/P PDF</span>
                              </button>
                            )}
                            <span className="text-[11px] text-slate-400 font-medium">
                              {dateLabel}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                if (navigator?.clipboard?.writeText) {
                                  navigator.clipboard.writeText(recap.recap_text);
                                  setCopiedOwnerRecapId(recap.id);
                                  setTimeout(() => setCopiedOwnerRecapId(null), 2500);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border border-slate-200"
                              title={tPortal('Copiar texto de este recap', lang)}
                            >
                              <i className={`fa-solid ${copiedOwnerRecapId === recap.id ? 'fa-check text-emerald-600' : 'fa-copy'}`}></i>
                              <span>{copiedOwnerRecapId === recap.id ? tPortal('Copiado', lang) : tPortal('Copiar', lang)}</span>
                            </button>
                          </div>
                        </div>

                        {/* Resumen de Términos Operativos */}
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-slate-50 rounded-xl p-3 border border-slate-100 text-xs">
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">{tPortal('Buque Nominado', lang)}</span>
                            <span className="font-bold text-blue-900 font-mono">
                              {recap.is_tbn ? 'M/V TBN' : `M/V ${recap.vessel_name || 'Nominado'}${recap.vessel_imo ? ` (IMO ${recap.vessel_imo})` : ''}`}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">{tPortal('Mercancía / Cantidad', lang)}</span>
                            <span className="font-bold text-slate-800">
                              {recap.cargo_type || 'Granel'} · {Number(recap.quantity_mt || 0).toLocaleString()} MT
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">{tPortal('Flete Acordado', lang)}</span>
                            <span className="font-bold text-emerald-700 font-mono">
                              {Number.isFinite(Number(recap.freight_rate_usd)) && Number(recap.freight_rate_usd) > 0
                                ? `$${Number(recap.freight_rate_usd).toFixed(2)} ${recap.rate_basis || 'USD/MT'}`
                                : 'Según C/P'}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">{tPortal('Términos de Flete', lang)}</span>
                            <span className="font-bold text-slate-800">{recap.freight_terms || 'FIOST'}</span>
                          </div>
                        </div>

                        {/* Visor de Texto del Recap (Solo Lectura) */}
                        <div>
                          <div className="flex items-center justify-between text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                            <span>{tPortal('Copia Oficial (Solo Lectura · Sin datos sensibles)', lang)}</span>
                          </div>
                          <pre className="p-3 bg-slate-900 text-slate-200 rounded-xl text-[11px] font-mono leading-relaxed overflow-x-auto whitespace-pre-wrap max-h-72 overflow-y-auto border border-slate-800">
                            {recap.recap_text}
                          </pre>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      )}
      {/* FIN WRAPPER SCROLLABLE VERTICAL DE CONTENIDO */}
      </div>
      </div>

      {/* ------------------------------------------------------------------- */}
      {/* POPOVER FLOTANTE DE NOVEDADES (FIXED Z-[9999] SIN RECORTE)          */}
      {/* ------------------------------------------------------------------- */}
      {isBellOpen && (
        <>
          {/* Backdrop para cerrar al hacer clic fuera */}
          <div
            className="fixed inset-0 z-[9998] bg-transparent"
            onClick={() => setIsBellOpen(false)}
            aria-hidden="true"
          />

          {/* Panel Desplegable */}
          <div
            className="fixed top-16 sm:top-20 right-4 sm:right-6 w-80 sm:w-96 max-w-[calc(100vw-2rem)] bg-white rounded-2xl shadow-2xl border border-slate-200 z-[9999] overflow-hidden text-left animate-in fade-in slide-in-from-top-2 duration-150"
          >
            <div className="p-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-800">{tPortal('Novedades', lang)}</span>
                {unreadCount > 0 && (
                  <span
                    data-solid-action="true"
                    className="sc-btn-solid-blue px-2 py-0.2 rounded-full text-[10px] font-bold !text-white"
                    style={{ color: '#ffffff', backgroundColor: '#2563eb' }}
                  >
                    {unreadCount}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllSeenHandler}
                    className="text-[11px] font-bold text-blue-600 hover:text-blue-800 transition cursor-pointer"
                  >
                    {tPortal('Marcar todo como visto', lang)}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsBellOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded-lg hover:bg-slate-200 transition cursor-pointer text-xs font-bold leading-none"
                  title={tPortal('Cerrar notificaciones', lang)}
                  aria-label="Cerrar notificaciones"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
              {alerts.length === 0 ? (
                <div className="p-6 text-center text-slate-400 text-xs">
                  <svg className="w-8 h-8 mx-auto mb-2 text-slate-300" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M5 13l4 4L19 7" />
                  </svg>
                  <p className="font-semibold">{tPortal('Sin novedades pendientes', lang)}</p>
                </div>
              ) : (
                alerts.map((al) => (
                  <div
                    key={al.inquiryId}
                    onClick={() => handleAlertClick(al)}
                    className="p-3 hover:bg-slate-50 transition cursor-pointer flex flex-col gap-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 truncate">{al.company || al.cargo}</span>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {formatRelativeTime(al.timestamp, lang)}
                      </span>
                    </div>
                    <p className="text-[11px] font-semibold text-blue-700">
                      {typeof al.title === 'object' ? (al.title[lang] || al.title.es) : al.title}
                    </p>
                    <p className="text-[11px] text-slate-500 line-clamp-2">
                      {typeof al.description === 'object' ? (al.description[lang] || al.description.es) : al.description}
                    </p>
                    <div className="flex items-center justify-between text-[10px] text-slate-400 mt-0.5">
                      <span className="truncate">{al.route}</span>
                      <span className="font-semibold text-slate-600 uppercase text-[9px] px-1.5 py-0.2 rounded bg-slate-100">
                        {al.filterId}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ALTA DE BUQUE (IMO)                                                */}
      {/* ========================================================================= */}
      {showAddVesselModal && typeof document !== 'undefined' && createPortal(
        <div data-modal-backdrop="true" className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4 pt-20 pb-6 backdrop-blur-xs overflow-y-auto" style={{ backgroundColor: 'rgba(15, 23, 42, 0.65)' }}>
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-4xl p-6 shadow-2xl space-y-4 max-h-[85vh] max-h-[calc(100vh-116px)] flex flex-col overflow-hidden">
            <div data-modal-header="true" className="sc-modal-header flex items-center justify-between border-b border-slate-100 pb-3 w-full shrink-0">
              <h3 className="text-sm font-bold text-slate-900 uppercase flex items-center gap-2">
                <span>⚓ Alta de Buque por IMO</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAddVesselModal(false)}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-600 font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddVessel} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="flex-1 min-h-0 overflow-y-auto space-y-3.5 text-xs pr-1">
              <div>
                <label className="block text-slate-700 font-semibold mb-1">Número IMO (7 dígitos)</label>
                <input
                  type="text"
                  required
                  placeholder="ej. 9187928"
                  value={newVesselImo}
                  onChange={(e) => setNewVesselImo(e.target.value.replace(/\D/g, ''))}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono text-sm focus:ring-1 focus:ring-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">Puerto Open</label>
                  <input
                    type="text"
                    required
                    placeholder="ej. Santander"
                    value={newVesselPort}
                    onChange={(e) => setNewVesselPort(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">Fecha Open</label>
                  <input
                    type="date"
                    required
                    value={newVesselDate}
                    onChange={(e) => setNewVesselDate(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:ring-1 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">Estado Comercial</label>
                <select
                  value={newVesselStatus}
                  onChange={(e) => setNewVesselStatus(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 focus:ring-1 focus:ring-blue-500"
                >
                  <option value="OPEN">OPEN (Disponible)</option>
                  <option value="ON_SUBS">ON_SUBS (En negociación)</option>
                  <option value="FIXED">FIXED (Fijado / Contratado)</option>
                  <option value="IN_PORT">IN_PORT (En puerto)</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-700 font-semibold mb-1">Notas operativas (grúas, bodegas, etc.)</label>
                <textarea
                  rows={2}
                  placeholder="ej. Bodegas limpias tras fertilizantes, grúas 2x25t operativas..."
                  value={newVesselNotes}
                  onChange={(e) => setNewVesselNotes(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 text-xs focus:ring-1 focus:ring-blue-500"
                />
              </div>
              </div>

              <div className="shrink-0 flex items-center justify-end gap-2 pt-3 border-t border-slate-100 bg-slate-50/90">
                <button
                  type="button"
                  onClick={() => setShowAddVesselModal(false)}
                  className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-medium cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingVessel}
                  style={{ backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#2563eb' }}
                  className="px-5 py-2 rounded-xl !bg-blue-600 hover:!bg-blue-700 !text-white font-bold shadow-xs cursor-pointer"
                >
                  {isSubmittingVessel ? 'Registrando…' : 'Dar de Alta Buque'}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* MODAL: INFORME VETTING MADRE COMPLETO (DATABRIDGE ZERO-LEAK)              */}
      {/* ========================================================================= */}
      {selectedVettingInquiry && typeof document !== 'undefined' && createPortal(
        <div data-modal-backdrop="true" ref={vettingModalRef} className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4 pt-20 pb-6 backdrop-blur-xs overflow-y-auto" style={{ backgroundColor: 'rgba(15, 23, 42, 0.65)' }}>
          <div className="bg-white border border-slate-200 rounded-3xl w-full max-w-xl p-6 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 uppercase flex items-center gap-2">
                  <span>🛡️ {tPortal('Auditoría de Vetting MADRE · Zero-Leak', lang)}</span>
                </h3>
                <p className="text-xs text-slate-500">
                  {tPortal('Fletador:', lang)} <strong>{selectedVettingInquiry.chartererName}</strong>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isSyncingLiveTrust}
                  onClick={() => handleSyncLiveTrust(selectedVettingInquiry.id)}
                  className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50"
                  title="Consultar en tiempo real el estado de verificación en DataBridge"
                >
                  <span className={isSyncingLiveTrust ? 'animate-spin' : ''}>🔄</span>
                  <span>{isSyncingLiveTrust ? tPortal('Sincronizando...', lang) : tPortal('Sincronizar Vetting Live (DataBridge)', lang)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedVettingInquiry(null);
                    setSyncNotice('');
                  }}
                  className="text-slate-400 hover:text-slate-600 font-bold p-1 rounded-lg transition cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="space-y-3 text-xs">
              {/* Trust Badge Zero-Leak */}
              <OwnerChartererTrustBadge inquiry={selectedVettingInquiry} />

              {/* Aviso discreto si DataBridge aún no dispone de expediente */}
              {syncNotice && (
                <div className="p-3 bg-amber-50 border border-amber-200/90 rounded-2xl text-amber-900 text-xs font-medium flex items-center gap-2">
                  <span className="text-base">ℹ️</span>
                  <span>{syncNotice}</span>
                </div>
              )}

              {/* Sanctions Critical Alert if Blocked */}
              {(selectedVettingInquiry.vettingSnapshot?.sanctionsStatus === 'BLOCKED' ||
                selectedVettingInquiry.vettingSnapshot?.checksDetail?.sanctions?.status === 'BLOCKED') && (
                <div className="p-3 bg-red-100 border border-red-300 rounded-2xl text-red-900 text-xs font-bold flex items-center gap-2 animate-pulse">
                  <span className="text-lg">🛑</span>
                  <div>
                    <span className="block uppercase tracking-wider text-[10px]">Alerta Crítica de Cumplimiento</span>
                    <span>Empresa incluida en listas internacionales de sanciones. Operativa estrictamente bloqueada.</span>
                  </div>
                </div>
              )}

              {/* Detalle Corporativo Zero-Leak */}
              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-2">
                <h4 className="font-bold text-slate-900 uppercase text-[10px] tracking-wider">
                  {tPortal('Verificación de Identidad Corporativa (5 Pilares DataBridge)', lang)}
                </h4>
                <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-700">
                  <div><strong>{tPortal('Razón Social:', lang)}</strong> {selectedVettingInquiry.chartererName}</div>
                  <div><strong>{tPortal('País / Jurisdicción:', lang)}</strong> {selectedVettingInquiry.countryCode || selectedVettingInquiry.vettingSnapshot?.countryCode || '—'}</div>
                  <div><strong>{tPortal('Nivel KYC:', lang)}</strong> {selectedVettingInquiry.kycLevel === 2 ? tPortal('Nivel 2 (Auditado formal)', lang) : selectedVettingInquiry.kycLevel === 1 ? tPortal('Nivel 1 (Estándar)', lang) : tPortal('Nivel 0 (Sin Bóveda / Pendiente)', lang)}</div>
                  <div>
                    <strong>{tPortal('Estado Sanciones:', lang)}</strong>{' '}
                    <span className={
                      selectedVettingInquiry.vettingSnapshot?.sanctionsStatus === 'BLOCKED'
                        ? 'text-rose-700 font-bold'
                        : selectedVettingInquiry.vettingSnapshot?.sanctionsStatus === 'CLEAR'
                        ? 'text-emerald-700 font-bold'
                        : 'text-amber-700 font-bold'
                    }>
                      {selectedVettingInquiry.vettingSnapshot?.sanctionsStatus || 'UNCHECKED'}
                    </span>
                  </div>
                  <div><strong>{tPortal('Vigencia Documental:', lang)}</strong> {selectedVettingInquiry.kycValidUntil || selectedVettingInquiry.vettingSnapshot?.validUntil || '—'}</div>
                  <div><strong>{tPortal('Veredicto Comercial:', lang)}</strong> {selectedVettingInquiry.vettingSnapshot?.commercialVerdict ? tPortal(selectedVettingInquiry.vettingSnapshot.commercialVerdict, lang) : tPortal('Pendiente de sincronización', lang)}</div>
                </div>

                {/* Verified badges chips */}
                {Array.isArray(selectedVettingInquiry.vettingSnapshot?.verifiedBadges) && selectedVettingInquiry.vettingSnapshot.verifiedBadges.length > 0 && (
                  <div className="pt-2 border-t border-slate-200/60 flex flex-wrap gap-1.5">
                    {selectedVettingInquiry.vettingSnapshot.verifiedBadges.map((badge, idx) => (
                      <span key={idx} className="px-2 py-0.5 bg-white border border-blue-200 text-blue-800 rounded text-[10px] font-mono font-bold">
                        ✓ {badge}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Aviso de Confidencialidad Zero-Leak */}
              <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-2xl text-emerald-900 text-[11px] space-y-0.5">
                <p className="font-bold flex items-center gap-1.5">
                  <span>🔒 {tPortal('Custodia Documental Zero-Leak', lang)}</span>
                </p>
                <p>
                  {tPortal('Entidad mercantil validada mediante Bóveda KYC DataBridge. Escrituras, balances y datos bancarios custodiados bajo confidencialidad estricta (Zero-Leak).', lang)}
                </p>
              </div>

              {/* Acreditación de Mandato de Carga (Zero-Leak) */}
              {(() => {
                const currentWf = ownerWorkflowsMap[selectedVettingInquiry.id];
                const stage = currentWf?.workflow_stage || selectedVettingInquiry.mandateProof?.workflowStage || selectedVettingInquiry.status;
                const mp = selectedVettingInquiry.mandateProof || selectedVettingInquiry.mandate_proof || buildSanitizedMandateProof({
                  cargoMandate: selectedVettingInquiry,
                  viewerRole: 'OWNER',
                  workflowStage: stage,
                  routeScope: selectedVettingInquiry,
                });

                const isUnlocked = mp?.isOriginalUnlocked || isDefinitiveRecapFinalized(stage);

                if (!mp?.hasMandate) {
                  return (
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl text-slate-500 text-[11px] space-y-0.5">
                      <p className="font-bold text-slate-700 uppercase text-[10px] tracking-wider flex items-center gap-1.5">
                        <span>📜 {tPortal('Acreditación de Mandato de Carga', lang)}</span>
                      </p>
                      <p>{tPortal('No se ha registrado prueba documental ni mandato adjunto para esta consulta comercial.', lang)}</p>
                    </div>
                  );
                }

                return (
                  <div className="p-3.5 bg-emerald-50/80 border border-emerald-300 rounded-2xl text-emerald-950 text-xs space-y-2.5 shadow-2xs">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-emerald-700 text-sm">🛡️</span>
                        <h4 className="font-black text-xs text-emerald-950 uppercase tracking-wider">
                          {tPortal('Acreditación de Mandato de Carga (Zero-Leak)', lang)}
                        </h4>
                      </div>
                      <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-emerald-200 text-emerald-900 border border-emerald-300">
                        {mp.status === 'VERIFIED_BY_BROKER' ? tPortal('Validado por Bróker', lang) : tPortal('Mandato Verificado OK', lang)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[11px] bg-white/90 p-2.5 rounded-xl border border-emerald-200/80">
                      <div>
                        <span className="text-slate-500 block text-[10px] font-semibold uppercase">{tPortal('Estado:', lang)}</span>
                        <span className="font-bold text-emerald-900 block">
                          {mp.status === 'VERIFIED_BY_BROKER' ? tPortal('Verificado por Bróker', lang) : tPortal('Depositado y Custodiado', lang)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px] font-semibold uppercase">{tPortal('Hash de Custodia:', lang)}</span>
                        <span className="font-mono font-bold text-indigo-800 block">
                          {mp.custodyHash ? `sha256:${mp.custodyHash}` : 'sha256:verificado'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px] font-semibold uppercase">{tPortal('Alcance Operativo:', lang)}</span>
                        <span className="font-bold text-slate-800 font-mono block truncate">
                          {mp.verifiedScope || `${selectedVettingInquiry.polName} → ${selectedVettingInquiry.podName} · ${Number(selectedVettingInquiry.cargoQtyMt || 0).toLocaleString()} MT`}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block text-[10px] font-semibold uppercase">{tPortal('Fecha Registro:', lang)}</span>
                        <span className="font-bold text-slate-800 block">
                          {mp.uploadedAt ? new Date(mp.uploadedAt).toLocaleDateString() : tPortal('Activa en plataforma', lang)}
                        </span>
                      </div>
                    </div>

                    {!isUnlocked ? (
                      <div className="p-2.5 bg-amber-50/90 border border-amber-200 rounded-xl text-amber-900 text-[11px] font-medium leading-snug flex items-start gap-2">
                        <span className="text-amber-600 text-sm shrink-0">🔒</span>
                        <span>
                          {tPortal('Mandato firmado depositado bajo protocolo Zero-Leak. El documento original se desbloqueará automáticamente al finalizar el Recap definitivo.', lang)}
                        </span>
                      </div>
                    ) : (
                      <div className="pt-1 flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] text-emerald-900 font-bold flex items-center gap-1">
                          <i className="fa-solid fa-unlock text-emerald-600"></i>
                          <span>{tPortal('Recap Definitivo Finalizado · Documento Original Desbloqueado', lang)}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDownloadOwnerMandate(selectedVettingInquiry)}
                          disabled={isDownloadingOwnerMandate}
                          className="px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition flex items-center gap-1.5 shadow-2xs cursor-pointer disabled:opacity-50"
                        >
                          <i className="fa-solid fa-download text-[11px]"></i>
                          <span>{tPortal('Ver / Descargar Mandato Original', lang)}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Parámetros de Carga */}
              <div>
                <h4 className="font-bold text-slate-700 uppercase text-[10px] tracking-wider mb-1.5">
                  {tPortal('Parámetros de la Consulta Comercial', lang)}
                </h4>
                <div className="grid grid-cols-2 gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-200 text-slate-700 text-xs">
                  <div><strong>{tPortal('Mercancía:', lang)}</strong> {selectedVettingInquiry.cargoProduct}</div>
                  <div><strong>{tPortal('Volumen:', lang)}</strong> {Number(selectedVettingInquiry.cargoQtyMt).toLocaleString()} MT</div>
                  <div><strong>POL:</strong> {selectedVettingInquiry.polName}</div>
                  <div><strong>POD:</strong> {selectedVettingInquiry.podName}</div>
                  <div><strong>{tPortal('Condiciones Flete:', lang)}</strong> <span className="font-mono font-bold text-blue-700">{selectedVettingInquiry.freightTerms || 'FIOST'}</span></div>
                  <div><strong>{tPortal('Laycan:', lang)}</strong> {selectedVettingInquiry.laycanStart && selectedVettingInquiry.laycanEnd ? `${selectedVettingInquiry.laycanStart} - ${selectedVettingInquiry.laycanEnd}` : tPortal('Inmediato - Abierto', lang)}</div>
                  <div><strong>{tPortal('Ritmo POL:', lang)}</strong> <span className="font-mono font-medium">{(Number(selectedVettingInquiry.loadRateMtDay) || 1500).toLocaleString()} {tPortal('MT/día', lang)}</span> ({selectedVettingInquiry.loadLaytimeTerms || 'SHINC'})</div>
                  <div><strong>{tPortal('Ritmo POD:', lang)}</strong> <span className="font-mono font-medium">{(Number(selectedVettingInquiry.dischargeRateMtDay) || 2000).toLocaleString()} {tPortal('MT/día', lang)}</span> ({selectedVettingInquiry.dischargeLaytimeTerms || 'SHINC'})</div>
                </div>
              </div>

              {/* Buque de Flota Asignado en Vetting */}
              {(() => {
                const inq = selectedVettingInquiry;
                const compatList = getFleetCompatibilityList(inq.cargoProduct, inq.cargoQtyMt, fleet);
                const effectiveVessel = getEffectiveVesselForInquiry(inq, fleet, selectedVesselPositions);
                const currentPosId = effectiveVessel.positionId || effectiveVessel.id || inq.positionId;
                const activeCompat = compatList.find((c) => String(c.positionId) === String(currentPosId))
                  || compatList.find((c) => String(c.imoNumber) === String(effectiveVessel.imoNumber))
                  || compatList[0];

                return (
                  <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-700 uppercase text-[10px] tracking-wider flex items-center gap-1.5">
                        <span>🚢</span>
                        <span>{tPortal('Buque de Flota Designado:', lang)}</span>
                      </span>
                      {activeCompat && (
                        <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          activeCompat.statusBadge === 'COMPATIBLE'
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            : activeCompat.statusBadge === 'COMPATIBLE_OPERATIONAL'
                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                            : 'bg-rose-100 text-rose-800 border border-rose-300'
                        }`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${
                            activeCompat.statusBadge === 'COMPATIBLE'
                              ? 'bg-emerald-500'
                              : activeCompat.statusBadge === 'COMPATIBLE_OPERATIONAL'
                              ? 'bg-amber-500'
                              : 'bg-rose-500'
                          }`}></span>
                          {activeCompat.label}
                        </span>
                      )}
                    </div>

                    <select
                      value={currentPosId || ''}
                      onChange={(e) => {
                        const nextPosId = e.target.value;
                        setSelectedVesselPositions((prev) => ({ ...prev, [inq.id]: nextPosId }));
                        const chosen = fleet.find((v) => String(v.positionId || v.id) === String(nextPosId) || String(v.imoNumber) === String(nextPosId));
                        if (chosen) {
                          applyVesselToTechnicalState(chosen, inq);
                        }
                      }}
                      className="w-full bg-white border border-slate-300 hover:border-slate-400 rounded-lg text-xs font-semibold px-2.5 py-1.5 text-slate-800 focus:ring-2 focus:ring-blue-500 outline-hidden shadow-2xs cursor-pointer"
                    >
                      {compatList.map((item) => (
                        <option key={item.positionId || item.imoNumber} value={item.positionId || item.imoNumber}>
                          {item.statusBadge === 'COMPATIBLE' ? '🟢 ' : item.statusBadge === 'COMPATIBLE_OPERATIONAL' ? '🟡 ' : '🔴 '}
                          {item.vesselName} (IMO {item.imoNumber || 'N/D'} · {item.dwt ? `${item.dwt.toLocaleString()} MT` : item.vessel.dwtRangeLabel || 'DWT N/D'}) — {item.label}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              })()}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setSelectedVettingInquiry(null);
                  setSyncNotice('');
                }}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-medium cursor-pointer"
              >
                {tPortal('Cerrar', lang)}
              </button>
              {selectedVettingInquiry.status === 'PENDING' && (
                <>
                  {inquiryEstimations[selectedVettingInquiry.id] && (
                    <button
                      type="button"
                      onClick={() => setActiveEstimationModal(inquiryEstimations[selectedVettingInquiry.id])}
                      className="px-4 py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold hover:bg-indigo-100 transition cursor-pointer"
                    >
                      {tPortal('Ver Estimación Cerebro.ia', lang)}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={
                      calculatingInquiryId === selectedVettingInquiry.id ||
                      selectedVettingInquiry.vettingSnapshot?.sanctionsStatus === 'BLOCKED'
                    }
                    onClick={() => handleCalculateWithCerebro(selectedVettingInquiry)}
                    style={{ backgroundColor: '#4f46e5', color: '#ffffff', borderColor: '#4f46e5' }}
                    className="px-5 py-2 rounded-xl !bg-indigo-600 hover:!bg-indigo-700 !text-white text-xs font-bold shadow-xs cursor-pointer flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {calculatingInquiryId === selectedVettingInquiry.id ? (
                      <>
                        <svg className="animate-spin h-3.5 w-3.5 text-white" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                        </svg>
                        <span>{tPortal('Calculando viaje con Cerebro.ia...', lang)}</span>
                      </>
                    ) : (
                      <>
                        <span>🧠</span>
                        <span>{inquiryEstimations[selectedVettingInquiry.id] ? tPortal('Recalcular con Cerebro.ia', lang) : tPortal('Calcular con Cerebro.ia', lang)}</span>
                      </>
                    )}
                  </button>
                  {calculatingInquiryId === selectedVettingInquiry.id && (
                    <div className="p-2.5 bg-indigo-50/90 border border-indigo-200 rounded-xl text-indigo-900 text-[11px] font-medium flex items-center gap-2 mt-2 w-full animate-pulse">
                      <svg className="animate-spin h-3.5 w-3.5 text-indigo-600 shrink-0" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path>
                      </svg>
                      <span className="leading-snug">{tPortal('Calculando viaje con Cerebro.ia (puede demorar hasta 28s)...', lang)}</span>
                    </div>
                  )}
                  {calculationError && (
                    <div className="p-2.5 bg-amber-50/90 border border-amber-200 rounded-xl text-amber-900 text-[11px] font-medium flex items-center gap-1.5 mt-2 w-full">
                      <span className="shrink-0 text-sm">⚠️</span>
                      <span className="leading-snug">{calculationError}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ----------------------------------------------------------------------- */}
      {/* MODAL: RESULTADO COMPLETO DE ESTIMACIÓN CON CEREBRO.IA                   */}
      {/* ----------------------------------------------------------------------- */}
      {activeEstimationModal && typeof document !== 'undefined' && createPortal(
        <div data-modal-backdrop="true" className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4 pt-20 pb-6 backdrop-blur-xs overflow-y-auto" style={{ backgroundColor: 'rgba(15, 23, 42, 0.65)' }}>
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-4xl w-full overflow-hidden flex flex-col max-h-[85vh] max-h-[calc(100vh-116px)]">
            {/* Header */}
            <div data-modal-header="true" className="sc-modal-header p-5 border-b border-slate-100 flex items-start justify-between bg-gradient-to-r from-indigo-50/70 via-slate-50 to-white w-full shrink-0">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[10px] font-bold text-indigo-700 bg-indigo-100/80 px-2 py-0.5 rounded-full uppercase tracking-wider">
                    🧠 Cerebro.ia · DataBridge Pipeline
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    {activeEstimationModal.vesselName} (IMO {activeEstimationModal.imoNumber || 'N/A'})
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900">
                  Estimación de Viaje & Análisis de Fletes
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {activeEstimationModal.chartererName} · {activeEstimationModal.cargoProduct} ({activeEstimationModal.cargoQtyMt.toLocaleString()} MT) · {activeEstimationModal.polName} ➔ {activeEstimationModal.podName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveEstimationModal(null)}
                className="sc-modal-close-btn ml-auto shrink-0 p-1.5 text-slate-400 hover:text-slate-600 rounded-lg transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Content Body */}
            <div className="p-6 overflow-y-auto space-y-4 text-xs flex-1 min-h-0">
              {/* Veredicto Banner */}
              <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl flex items-center justify-between">
                <div>
                  <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Veredicto Operativo & Riesgo</span>
                  <span className="font-bold text-slate-900 text-sm mt-0.5 block">{activeEstimationModal.verdict}</span>
                </div>
                <div className="text-right">
                  <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider">Flete Total Proyectado</span>
                  <span className="font-mono font-bold text-indigo-600 text-base">
                    {activeEstimationModal.freightTotalUsd ? `$${activeEstimationModal.freightTotalUsd.toLocaleString()} USD` : 'Pendiente / N/D'}
                  </span>
                </div>
              </div>

              {/* 4 KPI Grid Cards */}
              <div className="grid grid-cols-2 gap-3">
                {/* 1. Flete */}
                <div className="bg-gradient-to-br from-indigo-50/50 to-white p-3.5 rounded-xl border border-indigo-100 shadow-2xs">
                  <span className="block text-[10px] font-bold text-indigo-600 uppercase">Flete Estimado Unitario</span>
                  <div className="flex items-baseline gap-1 mt-1">
                    <span className="text-2xl font-black font-mono text-slate-900">
                      {activeEstimationModal.freightUsdMt ? `$${activeEstimationModal.freightUsdMt.toFixed(2)}` : 'Pendiente / N/D'}
                    </span>
                    {activeEstimationModal.freightUsdMt && <span className="text-xs font-semibold text-slate-500">USD / MT</span>}
                  </div>
                  <span className="block text-[11px] text-slate-500 mt-1">
                    Ingreso Bruto: <strong>{activeEstimationModal.freightTotalUsd ? `$${activeEstimationModal.freightTotalUsd.toLocaleString()} USD` : 'Pendiente / N/D'}</strong>
                  </span>
                </div>

                {/* 2. TCE Diario */}
                <div className="bg-gradient-to-br from-emerald-50/50 to-white p-3.5 rounded-xl border border-emerald-100 shadow-2xs">
                  <span className="block text-[10px] font-bold text-emerald-600 uppercase">TCE Diario Proyectado</span>
                  <div className="flex items-baseline gap-1 mt-1">
                    <span className="text-2xl font-black font-mono text-emerald-700">
                      {activeEstimationModal.tceDailyUsd ? `$${activeEstimationModal.tceDailyUsd.toLocaleString()}` : 'Pendiente / N/D'}
                    </span>
                    {activeEstimationModal.tceDailyUsd && <span className="text-xs font-semibold text-emerald-600">USD / día</span>}
                  </div>
                  <span className="block text-[11px] text-slate-500 mt-1">
                    Rendimiento neto de operación para armador
                  </span>
                </div>

                {/* 3. Costes Totales del Viaje */}
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                  <span className="block text-[10px] font-bold text-slate-500 uppercase">Costes Totales del Viaje</span>
                  <div className="flex items-baseline gap-1 mt-1">
                    <span className="text-lg font-bold font-mono text-slate-900">
                      {activeEstimationModal.totalVoyageCostsUsd ? `$${activeEstimationModal.totalVoyageCostsUsd.toLocaleString()}` : 'Pendiente / N/D'}
                    </span>
                    {activeEstimationModal.totalVoyageCostsUsd && <span className="text-xs text-slate-500">USD total</span>}
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[10px] text-slate-500 mt-1.5 pt-1.5 border-t border-slate-200/60 font-mono">
                    <div>Bunkers: {activeEstimationModal.bunkerCostUsd ? `$${activeEstimationModal.bunkerCostUsd.toLocaleString()}` : 'Pendiente / N/D'}</div>
                    <div>PDA Puertos: {activeEstimationModal.pdaCostUsd ? `$${activeEstimationModal.pdaCostUsd.toLocaleString()}` : 'Pendiente / N/D'}</div>
                  </div>
                </div>

                {/* 4. Plancha & Demoras */}
                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 shadow-2xs">
                  <span className="block text-[10px] font-bold text-slate-500 uppercase">Plancha (Laytime) & Demoras</span>
                  <div className="flex items-baseline gap-1 mt-1">
                    <span className="text-lg font-bold font-mono text-slate-900">
                      {activeEstimationModal.laytimeDays ? `${activeEstimationModal.laytimeDays} días` : 'Pendiente / N/D'}
                    </span>
                    {activeEstimationModal.loadDays !== null && activeEstimationModal.dischDays !== null && (
                      <span className="text-[11px] text-slate-500">
                        ({activeEstimationModal.loadDays}d carga / {activeEstimationModal.dischDays}d descarga)
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1.5 pt-1.5 border-t border-slate-200/60 font-mono">
                    Demurrage: {activeEstimationModal.demurrageRateUsdDay ? `$${activeEstimationModal.demurrageRateUsdDay.toLocaleString()} USD/d` : 'Pendiente / N/D'}
                    {activeEstimationModal.demurrageExposureUsd > 0 && (
                      <span className="text-rose-600 ml-1">(Exp: ${activeEstimationModal.demurrageExposureUsd.toLocaleString()})</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Cláusulas Aplicables */}
              <div>
                <h4 className="font-bold text-slate-700 uppercase text-[10px] tracking-wider mb-2 flex items-center gap-1.5">
                  <span>📜 Cláusulas Aplicables Recomendadas por Cerebro.ia</span>
                </h4>
                {activeEstimationModal.clauses && activeEstimationModal.clauses.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {activeEstimationModal.clauses.map((clause, idx) => (
                      <span
                        key={idx}
                        className="px-2.5 py-1 bg-indigo-50/70 border border-indigo-200 text-indigo-900 rounded-lg text-[11px] font-mono flex items-center gap-1"
                      >
                        <span>✓</span>
                        <span>{clause}</span>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-slate-400 italic text-[11px]">No especificadas por Cerebro.ia para esta consulta.</p>
                )}
              </div>

              {/* Narrative report */}
              {activeEstimationModal.reportText && (
                <div>
                  <h4 className="font-bold text-slate-700 uppercase text-[10px] tracking-wider mb-1.5">
                    Análisis Estratégico & Recomendaciones Técnicas
                  </h4>
                  <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 text-slate-700 leading-relaxed text-[11px] whitespace-pre-wrap max-h-48 overflow-y-auto">
                    {activeEstimationModal.reportText}
                  </div>
                </div>
              )}
            </div>

            {/* Modal Actions */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setActiveEstimationModal(null)}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-600 font-medium text-xs transition cursor-pointer w-full sm:w-auto"
              >
                ✕ Descartar
              </button>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => {
                    handleOpenInCalculator(activeEstimationModal.inquiry);
                    setActiveEstimationModal(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-xs transition flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer flex-1 sm:flex-initial"
                >
                  <span>📈 Ver en Calculadora (Modo Técnico)</span>
                </button>

                <button
                  type="button"
                  disabled={
                    !activeEstimationModal.freightUsdMt ||
                    activeEstimationModal.sanctionsStatus === 'BLOCKED' ||
                    activeEstimationModal.inquiry?.vettingSnapshot?.sanctionsStatus === 'BLOCKED'
                  }
                  onClick={() => handleConfirmAndQuote(activeEstimationModal)}
                  style={{ backgroundColor: '#059669', color: '#ffffff', borderColor: '#059669' }}
                  className="px-5 py-2 rounded-xl !bg-emerald-600 hover:!bg-emerald-700 !text-white font-bold text-xs transition flex items-center justify-center gap-1.5 shadow-xs cursor-pointer flex-1 sm:flex-initial disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span>
                    {(activeEstimationModal.inquiry?.sourceType === 'BROKER_RFQ' || Boolean(activeEstimationModal.inquiry?.brokerFixtureId) || Boolean(activeEstimationModal.brokerFixtureId))
                      ? '📤 Enviar Cotización al Bróker'
                      : '✅ Confirmar y Cotizar (QUOTED)'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* MODAL: VISOR PROTEGIDO DE MANDATO / PRUEBA DOCUMENTAL (NIVEL 1)           */}
      {/* ========================================================================= */}
      {activeMandateInquiry && typeof document !== 'undefined' && createPortal(
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-3xl w-[95vw] max-w-7xl shadow-2xl flex flex-col max-h-[92vh] overflow-hidden">
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-slate-50 via-white to-blue-50/40">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-blue-100/80 text-blue-700 flex items-center justify-center font-bold text-lg shrink-0">
                  📄
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-extrabold text-slate-900 truncate">
                      {mandateDocData?.fileName || (lang === 'en' ? 'Mandate / Documentary Proof' : 'Mandato / Prueba Documental')}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 shrink-0">
                      Nivel 1 Zero-Leak
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 truncate">
                    {tPortal('Documento confidencial con marca de agua dinámica', lang)} · {activeMandateInquiry.cargoProduct || ''} ({activeMandateInquiry.polName} ➔ {activeMandateInquiry.podName})
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCloseMandateViewer}
                className="px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition cursor-pointer shadow-2xs ml-3 shrink-0"
              >
                ✕ {tPortal('Cerrar', lang)}
              </button>
            </div>

            {/* Document Viewer Area with Diagonal Dynamic Watermark */}
            <div
              className="relative flex-1 overflow-auto bg-slate-900/5 p-4 sm:p-6 flex items-center justify-center min-h-[420px] max-h-[75vh] select-none"
              onContextMenu={(e) => e.preventDefault()}
            >
              {/* Dynamic Watermark Grid Overlay */}
              {(() => {
                const ownerOrgName = session?.organization?.name || (lang === 'en' ? 'Verified Shipowner' : 'Armador Verificado');
                const nowWatermark = new Date().toISOString().slice(0, 16).replace('T', ' ');
                const watermarkText = lang === 'en'
                  ? `VERIFICATION ONLY · SEACHARTER CORE PRO · ${ownerOrgName} · ${nowWatermark}`
                  : `SOLO VERIFICACIÓN · SEACHARTER CORE PRO · ${ownerOrgName} · ${nowWatermark}`;

                return (
                  <>
                    <div
                      className="absolute inset-0 pointer-events-none select-none z-30"
                      style={{
                        backgroundImage: `url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='520' height='220' transform='rotate(-25)'><text x='20' y='110' fill='%23475569' opacity='0.20' font-size='12' font-family='monospace' font-weight='bold' letter-spacing='1'>${encodeURIComponent(watermarkText)}</text></svg>")`,
                        backgroundRepeat: 'repeat',
                      }}
                      aria-hidden="true"
                    />
                    <div className="absolute inset-0 pointer-events-none select-none z-30 flex items-center justify-center p-6" aria-hidden="true">
                      <div className="transform -rotate-25 text-slate-700/15 font-mono font-black text-lg sm:text-2xl tracking-widest text-center whitespace-pre-wrap select-none leading-relaxed max-w-xl">
                        {watermarkText}
                      </div>
                    </div>
                  </>
                );
              })()}

              {/* Content states */}
              {mandateViewerLoading && (
                <div className="flex flex-col items-center justify-center gap-3 py-16 text-slate-600 z-10">
                  <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
                  <span className="text-xs font-bold">{tPortal('Cargando documento protegido...', lang)}</span>
                </div>
              )}

              {!mandateViewerLoading && mandateViewerError && (
                <div className="max-w-md w-full bg-rose-50 border border-rose-200 rounded-2xl p-5 text-center text-rose-800 space-y-2 z-10 shadow-sm">
                  <span className="text-2xl">⚠️</span>
                  <p className="text-xs font-bold">{tPortal('Error al cargar el documento protegido', lang)}</p>
                  <p className="text-[11px] text-rose-600 font-mono">{mandateViewerError}</p>
                </div>
              )}

              {!mandateViewerLoading && !mandateViewerError && mandateDocData && (
                <div className="relative w-full h-full flex items-center justify-center z-10">
                  {mandateDocData.mimeType === 'application/pdf' ? (
                    <ProtectedPdfViewer
                      dataUrl={mandateDocData.dataUrl}
                      lang={lang}
                      tPortal={tPortal}
                    />
                  ) : (mandateDocData.mimeType === 'image/jpeg' || mandateDocData.mimeType === 'image/png') ? (
                    <img
                      src={mandateDocData.dataUrl}
                      alt="Mandate Proof"
                      draggable={false}
                      onContextMenu={(e) => e.preventDefault()}
                      className="max-w-full max-h-[68vh] object-contain rounded-2xl shadow-md select-none bg-white p-1"
                    />
                  ) : (
                    <div className="bg-slate-100 rounded-2xl p-6 text-center text-slate-600 text-xs">
                      {tPortal('Formato de documento no soportado en el visor', lang)}: {mandateDocData.mimeType}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-slate-500 text-[11px]">
                <span>🛡️</span>
                <span>{tPortal('Solo para validación de carga real · Prohibida su copia o redistribución', lang)}</span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCloseMandateViewer}
                  data-solid-action="true"
                  style={{ backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#1d4ed8' }}
                  className="sc-btn-solid-blue px-4 py-2 rounded-xl !bg-blue-600 hover:!bg-blue-700 !text-white font-bold text-xs transition shadow-xs cursor-pointer"
                >
                  <span className="!text-white" style={{ color: '#ffffff' }}>{tPortal('Cerrar', lang)}</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* MODAL: AVISO A ARMADOR · RADAR PROXIMIDAD AL POL                          */}
      {/* ========================================================================= */}
      {activeContactVessel && typeof document !== 'undefined' && createPortal(
        <div data-modal-backdrop="true" className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4 pt-20 pb-6 backdrop-blur-xs overflow-y-auto" style={{ backgroundColor: 'rgba(15, 23, 42, 0.65)' }}>
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-4xl p-6 shadow-2xl space-y-4 max-h-[90vh] max-h-[calc(100vh-116px)] flex flex-col overflow-hidden">
            <div data-modal-header="true" className="sc-modal-header flex items-center justify-between border-b border-slate-100 pb-3 w-full shrink-0">
              <div>
                <h3 className="text-lg font-black text-slate-900 uppercase flex items-center gap-2">
                  <span>📡 {tPortal('AVISO DE CARGA / DISPONIBILIDAD A ARMADOR', lang)}</span>
                </h3>
                <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                  {tPortal('Proximidad al POL', lang)}: <strong>{selectedPol?.name}</strong> ({activeContactVessel.distance_nm} NM · ~{activeContactVessel.ballast_days} {tPortal('días', lang)})
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveContactVessel(null);
                  setContactCopied(false);
                }}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-600 font-bold p-1 rounded-lg transition cursor-pointer text-lg"
              >
                ✕
              </button>
            </div>

            {/* Vessel Specs Card */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-extrabold text-slate-900 uppercase text-base">
                    {activeContactVessel.vessel_name}
                  </span>
                  <span className="ml-2 font-mono text-xs sm:text-sm text-slate-500">
                    {activeContactVessel.imo_number ? `IMO ${activeContactVessel.imo_number}` : `MMSI ${activeContactVessel.mmsi || 'N/D'}`}
                  </span>
                </div>
                <span className="text-xs sm:text-sm font-semibold text-slate-600">
                  {activeContactVessel.vessel_type || 'Bulk Carrier'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs sm:text-sm text-slate-600 pt-2 border-t border-slate-200/60">
                <div><strong>DWT:</strong> {activeContactVessel.dwt ? `${Number(activeContactVessel.dwt).toLocaleString()} MT` : (lang === 'en' ? 'N/A' : 'N/D')}</div>
                <div><strong>{tPortal('Calado', lang)}:</strong> {activeContactVessel.draft_meters ? `${activeContactVessel.draft_meters} m` : (lang === 'en' ? 'N/A' : 'N/D')}</div>
                <div><strong>{tPortal('Velocidad', lang)}:</strong> {activeContactVessel.speed_knots || 11.5} kn</div>
              </div>
            </div>

            {/* Detected Owner & CRM Readiness */}
            <div className="p-4 bg-blue-50/60 border border-blue-200 rounded-xl space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-blue-900 uppercase">{tPortal('ARMADOR / GESTOR REGISTRADO', lang)}</span>
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                  activeContactVessel.dispatch_readiness === 'PORTAL_OWNER'
                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                    : activeContactVessel.dispatch_readiness === 'CRM_EMAIL_READY'
                    ? 'bg-blue-100 text-blue-800 border border-blue-300'
                    : activeContactVessel.dispatch_readiness === 'CRM_OWNER_NO_EMAIL'
                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                    : 'bg-slate-100 text-slate-600 border border-slate-300'
                }`}>
                  {activeContactVessel.dispatch_readiness === 'PORTAL_OWNER' && `● ${tPortal('ARMADOR EN PORTAL', lang)}`}
                  {activeContactVessel.dispatch_readiness === 'CRM_EMAIL_READY' && `● ${tPortal('CRM CON EMAIL', lang)}`}
                  {activeContactVessel.dispatch_readiness === 'CRM_OWNER_NO_EMAIL' && `▲ ${tPortal('CRM SIN EMAIL', lang)}`}
                  {activeContactVessel.dispatch_readiness === 'UNLINKED' && `○ ${tPortal('SIN VINCULAR', lang)}`}
                </span>
              </div>
              <p className="font-bold text-slate-900 text-base">
                {activeContactVessel.owner_name || activeContactVessel.owner_company_name || activeContactVessel.owner_manager || tPortal('Sin armador registrado', lang)}
              </p>
              <div className="grid grid-cols-2 gap-2 text-sm text-slate-700">
                <div>
                  <strong>Email:</strong> {(activeContactVessel.contact_email || activeContactVessel.desk_email || activeContactVessel.fallback_email) ? (
                    <span className="font-mono text-blue-700 font-semibold">{activeContactVessel.contact_email || activeContactVessel.desk_email || activeContactVessel.fallback_email}</span>
                  ) : (
                    <span className="text-amber-700 italic">{tPortal('No registrado', lang)}</span>
                  )}
                </div>
                <div>
                  <strong>{lang === 'en' ? 'Phone / WA:' : 'Teléfono / WA:'}</strong> {(activeContactVessel.contact_phone || activeContactVessel.whatsapp_phone || activeContactVessel.phone) ? (
                    <span className="font-mono">{activeContactVessel.contact_phone || activeContactVessel.whatsapp_phone || activeContactVessel.phone}</span>
                  ) : (
                    <span className="text-slate-400">{tPortal('No registrado', lang)}</span>
                  )}
                </div>
              </div>
            </div>

            {/* Pre-formatted Message Brief */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-bold text-slate-500 uppercase">
                    {tPortal('PLANTILLA DE CONSULTA RÁPIDA', lang)}
                  </label>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold">
                    <button
                      type="button"
                      onClick={() => handleTemplateLangChange('en')}
                      className={`px-2 py-0.5 rounded-md transition cursor-pointer ${
                        contactTemplateLang === 'en'
                          ? 'bg-blue-600 text-white shadow-2xs font-bold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      EN
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTemplateLangChange('es')}
                      className={`px-2 py-0.5 rounded-md transition cursor-pointer ${
                        contactTemplateLang === 'es'
                          ? 'bg-blue-600 text-white shadow-2xs font-bold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      ES
                    </button>
                  </div>
                </div>
                {contactCopied && (
                  <span className="text-xs font-bold text-emerald-600">
                    {tPortal('✓ Copiado al portapapeles', lang)}
                  </span>
                )}
              </div>
              <div className="text-xs font-mono bg-slate-100 p-2.5 rounded-xl border border-slate-200 text-slate-700 flex items-center gap-2">
                <span className="font-bold text-slate-500">{contactTemplateLang === 'en' ? 'Subject:' : 'Asunto:'}</span>
                <span className="font-semibold text-slate-900 select-all truncate">{contactSubject}</span>
              </div>
              <textarea
                rows={8}
                className="w-full min-h-[200px] p-3.5 bg-white border border-slate-200 rounded-xl text-sm leading-relaxed font-mono text-slate-800 select-all focus:outline-none focus:ring-2 focus:ring-blue-500"
                value={contactMessageBody}
                onChange={(e) => setContactMessageBody(e.target.value)}
              />
            </div>

            {/* Actions */}
            <div className="flex items-center justify-between pt-3 border-t border-slate-100 flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const text = `${contactTemplateLang === 'en' ? 'Subject:' : 'Asunto:'} ${contactSubject}\n\n${contactMessageBody}`;
                  navigator?.clipboard?.writeText?.(text);
                  setContactCopied(true);
                  setTimeout(() => setContactCopied(false), 2500);
                }}
                className="py-2.5 px-5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-bold transition flex items-center gap-2 cursor-pointer shadow-2xs"
              >
                <span>📋</span>
                <span>{tPortal('Copiar Plantilla', lang)}</span>
              </button>

              <div className="flex items-center gap-2.5 flex-wrap">
                {(activeContactVessel.contact_phone || activeContactVessel.whatsapp_phone) && (
                  <a
                    href={`https://wa.me/${String(activeContactVessel.whatsapp_phone || activeContactVessel.contact_phone).replace(/\D/g, '')}?text=${encodeURIComponent(generateContactTemplate(activeContactVessel, selectedPol, contactTemplateLang).whatsapp)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-2.5 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition flex items-center gap-2 shadow-2xs"
                  >
                    <span>💬</span>
                    <span>{tPortal('Enviar WhatsApp', lang)}</span>
                  </a>
                )}

                {activeContactVessel.contact_email ? (
                  <a
                    href={`mailto:${activeContactVessel.contact_email}?subject=${encodeURIComponent(contactSubject)}&body=${encodeURIComponent(contactMessageBody)}`}
                    className="py-2.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold transition flex items-center gap-2 shadow-2xs"
                  >
                    <span>📧</span>
                    <span>{tPortal('Abrir en Cliente de Correo', lang)}</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveContactVessel(null);
                    }}
                    className="py-2.5 px-5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-bold transition cursor-pointer"
                  >
                    {tPortal('Cerrar', lang)}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Modal de Alta KYC de Cargador y Documentación (DataBridge) */}
      <ShipperKycOnboardingModal
        isOpen={showKycOnboardingModal}
        onClose={() => setShowKycOnboardingModal(false)}
        onCreated={handleKycCreated}
      />

      {/* Modal de Agentes & PDAs (POL / POD) sin salir a DataBridge */}
      <PortAgentsAndPdasModal
        isOpen={isPortAgentsModalOpen}
        onClose={() => setIsPortAgentsModalOpen(false)}
        inquiry={selectedInquiry}
        fleet={fleet}
        ownerEmail={session?.user?.email || ''}
        ownerOrgId={session?.user?.organizationId || session?.organizationId || selectedInquiry?.ownerOrgId}
        onApplyPdaToCalculator={handleApplySharedPdaToCalculator}
        appliedPdaId={appliedPdaId}
        appliedPdaByLeg={appliedPdaByLeg}
        t={tPortal}
        lang={lang}
        onPdaReceivedNotification={(pdaNotice) => {
          if (!pdaNotice) return;
          const port = pdaNotice.port || 'Puerto';
          const leg = pdaNotice.port_role || 'POL';
          const agent = pdaNotice.agency_name || 'Agente';
          const amount = pdaNotice.total_pda_usd ? `$${Number(pdaNotice.total_pda_usd).toLocaleString()} USD` : '';
          const noticeText = `Nueva PDA recibida · ${port} (${leg}) · ${agent}: ${amount}`;
          try {
            mostrarAvisoCabeceraMadre(noticeText, noticeText);
            mostrarGloboProactivo(noticeText, noticeText);
            lanzarAlertaProactivaMadre('pda_recibida', {
              port,
              port_role: leg,
              agency_name: agent,
              total_pda_usd: pdaNotice.total_pda_usd,
              inquiry_id: pdaNotice.inquiry_id || selectedInquiry?.id,
            });
          } catch (_) {}
          notifySuccess(noticeText, 'MADRE · Proforma PDA Recibida');
          if (selectedInquiry) {
            fetchSharedPdasForInquiry(selectedInquiry);
          }
        }}
      />

      {/* ========================================================================= */}
      {/* MODAL: NOMINAR BUQUE Y PROPONER FIXTURE FINAL (OWNER)                     */}
      {/* ========================================================================= */}
      {nominateVesselModalOpen && selectedInquiry && typeof document !== 'undefined' && createPortal(
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div style={{ width: '94vw', maxWidth: '1850px', maxHeight: '92vh' }} className="bg-white border border-slate-200 rounded-3xl w-[95vw] max-w-7xl max-h-[92vh] shadow-2xl flex flex-col overflow-hidden text-slate-800 animate-in fade-in zoom-in-95 duration-150">
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-blue-50 via-white to-indigo-50/40 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-blue-100 text-blue-800 flex items-center justify-center font-bold text-lg shrink-0">
                  <i className="fa-solid fa-ship"></i>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-black text-slate-900 truncate">
                      Nominar Buque y Proponer Fixture Final
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 shrink-0">
                      Entorno Cerrado
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 truncate">
                    Asignación formal de buque definitivo, datos de armador y cuenta bancaria de flete
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNominateVesselModalOpen(false)}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-700 flex items-center justify-center transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Body en 2 Columnas */}
            <form onSubmit={handleSubmitNominateForm} className="flex-1 overflow-y-auto p-6 flex flex-col">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1">
                {/* Columna Izquierda (lg:col-span-7): Buque, Armador y Cuenta Bancaria */}
                <div className="lg:col-span-7 space-y-4">
                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] font-black uppercase tracking-wider text-blue-900 block">
                        1. Particularidades del Buque Definitivo (Sustituyendo TBN)
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <i className="fa-solid fa-circle-check text-emerald-600"></i>
                        <span>✓ Datos del buque compatible seleccionado y perfil de armador autocompletados</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Nombre del Buque Nominado *
                        </label>
                        <input
                          type="text"
                          required
                          value={nominateFormData.vesselName}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, vesselName: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-mono font-black text-slate-900"
                          placeholder="M/V ATLANTIC RUNNER"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Número IMO *
                        </label>
                        <input
                          type="text"
                          required
                          value={nominateFormData.vesselImo}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, vesselImo: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-mono font-bold text-slate-900"
                          placeholder="9456789"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Pabellón / Bandera
                        </label>
                        <input
                          type="text"
                          value={nominateFormData.flag}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, flag: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900"
                          placeholder="Cyprus / Malta / Panama"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          DWT (MT)
                        </label>
                        <input
                          type="text"
                          value={nominateFormData.dwt}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, dwt: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-mono text-slate-900"
                          placeholder="8200"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Grúas / Equipamiento
                        </label>
                        <input
                          type="text"
                          value={nominateFormData.gears}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, gears: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900"
                          placeholder="2 x 30 MT Cranes / Gearless"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Sociedad de Clasificación
                        </label>
                        <input
                          type="text"
                          value={nominateFormData.vesselClass}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, vesselClass: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900"
                          placeholder="DNV / Lloyds Register"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                      2. Identidad del Armador, P&I Club y Cuenta de Flete
                    </span>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Razón Social del Armador *
                        </label>
                        <input
                          type="text"
                          required
                          value={nominateFormData.ownerLegalName}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, ownerLegalName: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-bold text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          NIF / VAT Armador *
                        </label>
                        <input
                          type="text"
                          required
                          value={nominateFormData.ownerTaxId}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, ownerTaxId: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-mono font-bold text-slate-900"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Domicilio Fiscal
                        </label>
                        <input
                          type="text"
                          value={nominateFormData.ownerAddress}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, ownerAddress: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Contacto 24/7 Operativo
                        </label>
                        <input
                          type="text"
                          value={nominateFormData.ownerContact247}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, ownerContact247: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-mono text-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Club P&I
                        </label>
                        <input
                          type="text"
                          value={nominateFormData.piClub}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, piClub: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-bold text-slate-900"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Cuenta Bancaria de Flete (IBAN / SWIFT / Banco)
                        </label>
                        <input
                          type="text"
                          value={nominateFormData.freightBankAccount}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, freightBankAccount: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-mono text-slate-900"
                          placeholder="ES91 2100 0418 4502 0005 1234 (Banco Santander)"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Columna Derecha (lg:col-span-5): Demurrage & Rider Clauses */}
                <div className="lg:col-span-5 space-y-4">
                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                      3. Estadías & Rider Clauses del Armador
                    </span>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Demurrage ($/día)
                        </label>
                        <input
                          type="number"
                          value={nominateFormData.demurrageRateUsd}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, demurrageRateUsd: Number(e.target.value) })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2 text-xs font-mono font-bold text-slate-800"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Despatch ($/día)
                        </label>
                        <input
                          type="number"
                          value={nominateFormData.despatchRateUsd}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, despatchRateUsd: Number(e.target.value) })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2 text-xs font-mono font-bold text-slate-800"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Rider Clauses (Cláusulas Especiales)
                        </label>
                        <textarea
                          rows={6}
                          value={nominateFormData.riderClauses}
                          onChange={(e) => setNominateFormData({ ...nominateFormData, riderClauses: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-mono text-slate-800"
                          placeholder="Introduce una rider clause por línea (ej. BIMCO War Risks, BIMCO Sanctions)..."
                        />
                      </div>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-blue-50/70 border border-blue-200 text-xs text-blue-900 space-y-1">
                    <span className="font-bold block">Requerimiento Asociado:</span>
                    <p className="text-[11px]">
                      {selectedInquiry.polName} &rarr; {selectedInquiry.podName} · {Number(selectedInquiry.cargoQtyMt).toLocaleString()} MT {selectedInquiry.cargoProduct}
                    </p>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="pt-4 mt-4 border-t border-slate-200 flex items-center justify-between shrink-0">
                <button
                  type="button"
                  onClick={() => setNominateVesselModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 text-xs font-bold transition cursor-pointer"
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  disabled={isSubmittingOwnerAction}
                  data-solid-action="true"
                  style={{ color: '#ffffff', backgroundColor: '#2563eb', borderColor: '#1d4ed8' }}
                  className="sc-btn-solid-blue px-6 py-2.5 rounded-xl !bg-blue-600 hover:!bg-blue-700 !text-white font-black text-xs transition shadow-xs flex items-center gap-2 cursor-pointer"
                >
                  {isSubmittingOwnerAction ? (
                    <>
                      <i className="fa-solid fa-spinner fa-spin"></i>
                      <span className="!text-white" style={{ color: '#ffffff' }}>Transmitiendo Propuesta...</span>
                    </>
                  ) : (
                    <>
                      <i className="fa-solid fa-check"></i>
                      <span className="!text-white" style={{ color: '#ffffff' }}>Nominar Buque y Proponer Fixture Final</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* MODAL: SOLICITAR CORRECCIÓN EN CHARTER PARTY (OWNER)                       */}
      {/* ========================================================================= */}
      {ownerCorrectionModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg p-6 space-y-4 text-slate-800 animate-in fade-in zoom-in-95 duration-150">
            <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <span>✏️</span>
              <span>{(() => {
                const currentWf = ownerWorkflowsMap[selectedInquiryId];
                const inq = selectedInquiry;
                const isDirect = currentWf?.channel_mode === 'DIRECT' || (!inq?.broker_fixture_id && !inq?.brokerFixtureId && currentWf?.channel_mode !== 'BROKER');
                return isDirect ? tPortal('Solicitar Corrección en Charter Party al Cargador', lang) : tPortal('Solicitar Corrección en Charter Party al Bróker', lang);
              })()}</span>
            </h4>
            <p className="text-xs text-slate-600">
              {(() => {
                const currentWf = ownerWorkflowsMap[selectedInquiryId];
                const inq = selectedInquiry;
                const isDirect = currentWf?.channel_mode === 'DIRECT' || (!inq?.broker_fixture_id && !inq?.brokerFixtureId && currentWf?.channel_mode !== 'BROKER');
                return isDirect
                  ? 'Detalla qué cláusulas o términos del borrador C/P (GENCON 94) requieren modificación por parte de la contraparte.'
                  : 'Detalla qué cláusulas o términos del borrador C/P (GENCON 94) requieren modificación por parte del Bróker.';
              })()}
            </p>
            <textarea
              rows={4}
              required
              value={ownerCorrectionRemarks}
              onChange={(e) => setOwnerCorrectionRemarks(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-xs text-slate-900 focus:bg-white"
              placeholder="Detalla las enmiendas requeridas..."
            />
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setOwnerCorrectionModalOpen(false)}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const currentWf = ownerWorkflowsMap[selectedInquiryId];
                  if (currentWf) {
                    handleOwnerVerifyCp(currentWf.id, false, ownerCorrectionRemarks);
                  }
                }}
                disabled={isSubmittingOwnerAction}
                className="px-4 py-2 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white transition shadow-xs cursor-pointer"
              >
                {(() => {
                  const currentWf = ownerWorkflowsMap[selectedInquiryId];
                  const inq = selectedInquiry;
                  const isDirect = currentWf?.channel_mode === 'DIRECT' || (!inq?.broker_fixture_id && !inq?.brokerFixtureId && currentWf?.channel_mode !== 'BROKER');
                  return isDirect ? tPortal('Enviar Observaciones al Cargador', lang) : tPortal('Enviar Observaciones al Bróker', lang);
                })()}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      <LiveNegotiationDrawer
        isOpen={Boolean(negotiationCargo)}
        onClose={() => setNegotiationCargo(null)}
        cargo={negotiationCargo}
        userRole="OWNER"
      />
      <PostFixtureLaytimeDrawer
        isOpen={Boolean(postFixtureCargo)}
        onClose={() => {
          setPostFixtureCargo(null);
          setPostFixtureViewMode('drawer');
        }}
        cargo={postFixtureCargo}
        initialViewMode={postFixtureViewMode}
        userRole="OWNER"
      />
    </div>
  );
}

export default OwnerPortalWorkspace;

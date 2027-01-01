import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import ShipperKycOnboardingModal from './ShipperKycOnboardingModal.jsx';
import OwnerChartererTrustBadge from './OwnerChartererTrustBadge.jsx';
import LiveNegotiationDrawer from './LiveNegotiationDrawer.jsx';
import PostFixtureLaytimeDrawer from './PostFixtureLaytimeDrawer.jsx';
import BlindAlertsBell from './BlindAlertsBell.jsx';
import { notifySuccess, notifyError, notifyWarning, notifyInfo, confirmApp } from '../utils/appNotifier.mjs';
import { maritimeAlert, maritimeConfirm } from '../utils/maritimeDialogs.mjs';
import { useCommercialPortalLang, tPortal as commercialTPortal, getMaritimeApiHeaders } from '../i18n/commercialPortalI18n.mjs';
import {
  initShipperSeenMapIfNeeded,
  getShipperSeenMap,
  buildShipperInquirySignature,
  getShipperInquiryAlerts,
  markShipperInquirySeen,
  markAllShipperInquiriesSeen,
  formatRelativeTime
} from '../utils/shipperInquiryAlerts.mjs';
import { getLocalBrokerRecaps, filterRecapForRole } from '../services/dataBridgeBrokerService.mjs';
import {
  fetchRecapWorkflows,
  submitChartererDetails,
  chartererAcceptRecap,
  partyVerifyCp,
  dispatchWorkflowEmail,
} from '../services/recapWorkflowService.mjs';
import { printCleanGenconDocument, downloadCpDraftEmlOrPdf, stabilizeGenconHtml } from '../utils/genconPrintHelper.mjs';
import { buildSanitizedMandateProof } from '../utils/mandateProofZeroLeak.mjs';
import NegotiationStatusChecklist from './NegotiationStatusChecklist.jsx';
import { buildNegotiationChecklist } from '../utils/negotiationChecklist.mjs';
import { formatFleetOpenDate, formatLaycanRange } from '../utils/ownerFleetDateHelper.mjs';
import {
  evaluarPublicacionCargaSinMandato,
  desbloquearAudioProactivoMadre
} from '../utils/madreProactiveBridge.js';

export const ALLOWED_LAYTIME_TERMS = ['SHINC', 'SHEX', 'SHEX UU', 'SHEX EIU', 'FHEX', 'FHEX UU', 'WWD SHINC', 'WWD SHEX'];
export const ALLOWED_FREIGHT_TERMS = ['FIOS', 'FIOST', 'FIO', 'FILO', 'LIFO', 'LINER'];

function readLiveEstimationStateCharterer() {
  if (typeof window === 'undefined') {
    return {
      cargoQty: 0,
      cargoType: '',
      pol: '',
      pod: '',
      distLaden: 0,
      dwt: 0,
      vesselDraft: 0,
      polDraftLimit: 0,
      podDraftLimit: 0,
      isDraftOversized: false,
      hasDraftRisk: false,
      draftRiskMessage: '',
      cargoExceedsDwt: false,
      loadRate: 0,
      dischRate: 0,
      laydays: '',
      cancelling: '',
      laydaysFree: 0,
      commercialFreight: 0,
      totalFreightDisbursement: 0,
      demurrageRate: 0,
      daysPort: 0,
      daysLaden: 0,
      marginDays: 0,
      hasWeatherRisk: false,
      hasDemurrageRisk: false,
      charterPartyStandard: 'GENCON'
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

  // 1. Mercancía & Volumen (MT)
  const cargoQty = num(s.cargo) || num(s.cargoQuantity) || num(scStore.cargo) || domNum('cargo-qty') || 0;
  const cargoType = s.cargoType || scStore.cargoType || domVal('cargo-type') || '';

  // 2. Ruta POL / POD & Distancia
  const pol = s.pol || scStore.pol || domVal('port-pol') || '';
  const pod = s.pod || scStore.pod || domVal('port-pod') || '';
  const distLaden = num(s.distLaden) || num(scStore.distLaden) || domNum('dist-laden') || 0;

  // 3. Aptitud en Terminales (Calado & Capacidad)
  const dwt = num(s.dwt) || num(scStore.dwt) || domNum('vessel-dwt') || domNum('vessel-identity-dwt') || 0;
  const vesselDraft = num(s.draft) || num(s.vesselDraft) || num(scStore.draft) || domNum('vessel-draft') || domNum('vessel-max-draft') || 0;
  const polDraftLimit = domNum('port-pol-draft');
  const podDraftLimit = domNum('port-pod-draft');

  const isDraftOversized = lastDraftValidation?.status === 'OVERSIZED';
  const hasDraftLimitExceeded = (polDraftLimit > 0 && vesselDraft > polDraftLimit) || (podDraftLimit > 0 && vesselDraft > podDraftLimit);
  const hasDraftRisk = isDraftOversized || hasDraftLimitExceeded;
  const draftRiskMessage = lastDraftValidation?.message || (hasDraftLimitExceeded ? 'Calado del buque supera cota máx admisible en puerto' : '');
  const cargoExceedsDwt = Boolean(dwt > 0 && cargoQty > 0 && cargoQty > dwt);

  // 4. Ventana Laycan & Ritmos de Estiba
  const charterPartyStandard = s.charterPartyStandard || scStore.charterPartyStandard || domVal('charter-party-standard') || 'GENCON';
  const loadRate = num(s.loadRate) || num(scStore.loadRate) || domNum('rate-load') || 0;
  const dischRate = num(s.dischRate) || num(s.dischargeRate) || num(scStore.dischRate) || domNum('rate-disch') || 0;
  const laydays = s.laydays || s.laycanDate || domVal('gc-laycan-date') || domVal('asb-laycan-date') || '';
  const cancelling = s.cancelling || s.cancellingDate || domVal('gc-cancel-date') || domVal('asb-cancel-date') || '';
  const laydaysFree = domNum('laycan-dias-libres') || 0;

  // 5. Tarifa de Flete Comercial (PROHIBIDO break-even)
  const freightSell = num(s.freightSell) || num(scStore.freightSell) || domNum('freight-sell') || 0;
  const sugCharterer = num(ler.sugCharterer) || num(s.sugCharterer) || domNum('res-sug-charterer') || 0;
  const freightRate = num(s.freightRate) || num(scStore.freightRate) || domNum('freight-rate') || 0;
  const commercialFreight = freightSell > 0 ? freightSell : (sugCharterer > 0 ? sugCharterer : (freightRate > 0 ? freightRate : 0));
  const totalFreightDisbursement = commercialFreight * cargoQty;

  // 6. Cláusula de Demurrage
  const demurrageRate = num(s.demurrage) || num(scStore.demurrage) || domNum('demurrage-rate') || 0;

  // Tiempos / Días y Alertas
  const spdLaden = num(s.spdLaden) || num(scStore.spdLaden) || domNum('spd-laden') || 0;
  const hasVesselOrCargo = Boolean(cargoQty > 0 || dwt > 0);
  const daysPort = hasVesselOrCargo ? (domNum('res-days-port') || num(s.daysPort) || 0) : 0;
  const daysLaden = (spdLaden > 0 && distLaden > 0) ? (domNum('res-days-laden') || (distLaden / (spdLaden * 24))) : 0;
  const marginDays = num(s.daysMargin) || domNum('res-days-margin') || 0;
  const hasWeatherRisk = marginDays > 0 || domNum('factor-clima') > 0 || domNum('factor-clima-pod') > 0;
  const demurrageAlertEl = typeof document !== 'undefined' ? document.getElementById('demurrage-exposure-alert') : null;
  const hasDemurrageRisk = Boolean(demurrageAlertEl && !demurrageAlertEl.classList.contains('hidden'));

  return {
    cargoQty,
    cargoType,
    pol,
    pod,
    distLaden,
    dwt,
    vesselDraft,
    polDraftLimit,
    podDraftLimit,
    isDraftOversized,
    hasDraftRisk,
    draftRiskMessage,
    cargoExceedsDwt,
    charterPartyStandard,
    loadRate,
    dischRate,
    laydays,
    cancelling,
    laydaysFree,
    commercialFreight,
    totalFreightDisbursement,
    demurrageRate,
    daysPort,
    daysLaden,
    marginDays,
    hasWeatherRisk,
    hasDemurrageRisk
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

/**
 * Auto-selección inteligente de pestaña para el detalle de carga del Portal Cargador:
 * - FIXED, ON_SUBS, CP_FINAL_ISSUED, CP_SENT_FOR_VERIFICATION, RECAP_SENT_TO_CHARTERER -> 'recap_cp'
 * - Tiene ofertas recibidas, contraoferta o contacto desbloqueado sin estar aún en C/P -> 'offers'
 * - Resto de casos (carga nueva / pendiente sin ofertas) -> 'cargo'
 */
export function computeInitialChartererCargoTab(cargo, workflow) {
  const stage = String(workflow?.workflow_stage || '').toUpperCase();
  const status = String(cargo?.status || '').toUpperCase();

  // 1. FIXED, ON_SUBS, CP_FINAL_ISSUED, CP_SENT_FOR_VERIFICATION, RECAP_SENT_TO_CHARTERER -> 'recap_cp'
  if (
    status === 'FIXED' ||
    status === 'ON_SUBS' ||
    status === 'CP_FINAL_ISSUED' ||
    status === 'ACCEPTED' ||
    stage === 'FIXED' ||
    stage === 'ON_SUBS' ||
    stage === 'CP_FINAL_ISSUED' ||
    stage === 'CP_SENT_FOR_VERIFICATION' ||
    stage === 'RECAP_SENT_TO_CHARTERER' ||
    stage === 'FINAL_RECAP_SENT_TO_CHARTERER' ||
    stage === 'SENT_TO_CHARTERER' ||
    stage === 'RECAP_ACCEPTED_BY_CHARTERER' ||
    stage === 'CP_DRAFT_READY' ||
    stage === 'CP_DRAFT_GENERATED' ||
    stage === 'OWNER_RECAP_PROPOSED' ||
    stage === 'SENT_TO_OWNER_FOR_RECAP' ||
    stage === 'CHARTERER_DETAILS_SUBMITTED'
  ) {
    return 'recap_cp';
  }

  // 2. Tiene ofertas recibidas, contraoferta o contacto desbloqueado sin estar aún en C/P -> 'offers'
  const hasOffers =
    status === 'QUOTED' ||
    status === 'COUNTER_OFFER' ||
    status === 'ACCEPTED_PENDING_OWNER' ||
    status === 'CONTACT_UNLOCKED' ||
    Boolean(cargo?.ownerResponse?.quoteFreightUsd) ||
    Boolean(cargo?.quotedFreightRate) ||
    (Array.isArray(cargo?.offers) && cargo.offers.length > 0);

  if (hasOffers) {
    return 'offers';
  }

  // 3. Resto de casos (carga nueva / pendiente sin ofertas) -> 'cargo'
  return 'cargo';
}

export default function ShipperPortalWorkspace() {
  const { lang } = useCommercialPortalLang();
  // Diccionario unificado estático: tPortal traduce a EN si lang === 'en', y preserva ES base para español y lenguajes secundarios.
  const tPortal = useCallback((key, targetLang = lang, params) => commercialTPortal(key, targetLang, params), [lang]);
  const [profile, setProfile] = useState(null);
  const [session, setSession] = useState(null);
  const sessionRef = useRef(null);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  const [inquiries, setInquiries] = useState([]);
  const [stats, setStats] = useState({ total: 0, pending: 0, quoted: 0, rejected: 0 });
  const [activeTab, setActiveTab] = useState('inquiries'); // 'inquiries' | 'kyc' | 'radar' | 'recaps'
  const [recapsList, setRecapsList] = useState([]);
  const [inquiryFilter, setInquiryFilter] = useState('ALL'); // 'ALL' | 'PENDING' | 'QUOTED' | 'REJECTED'
  const [selectedShipperInquiryId, setSelectedShipperInquiryId] = useState(null);
  const [negotiationCargo, setNegotiationCargo] = useState(null);
  const [postFixtureCargo, setPostFixtureCargo] = useState(null);
  const selectedShipperInquiry = useMemo(() => {
    if (!selectedShipperInquiryId) return null;
    return inquiries.find((i) => String(i.id) === String(selectedShipperInquiryId)) || null;
  }, [inquiries, selectedShipperInquiryId]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && selectedShipperInquiryId) {
        setSelectedShipperInquiryId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedShipperInquiryId]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncingKyc, setIsSyncingKyc] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [authRequired, setAuthRequired] = useState(false);
  const authBlockedRef = useRef(false);
  const silentReloadFailuresRef = useRef(0);
  const silentPollingPausedRef = useRef(false);

  // Helper reforzado para verificar si la vista del Portal Cargador está visible y activa en pantalla
  const isChartererViewActive = useCallback(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return false;

    // 1. Comprobar que #view-owner y #view-broker no sean la vista activa
    const viewOwnerEl = document.getElementById('view-owner') || document.getElementById('view-OWNER');
    if (viewOwnerEl && !viewOwnerEl.classList.contains('hidden') && viewOwnerEl.offsetParent !== null && viewOwnerEl.style.display !== 'none') {
      return false;
    }

    const viewBrokerEl = document.getElementById('view-broker') || document.getElementById('view-BROKER');
    if (viewBrokerEl && !viewBrokerEl.classList.contains('hidden') && viewBrokerEl.offsetParent !== null && viewBrokerEl.style.display !== 'none') {
      return false;
    }

    // 2. Comprobar elemento DOM del Portal Cargador: debe estar realmente visible en pantalla (offsetParent !== null y sin clase hidden)
    const viewShipperEl = document.getElementById('view-shipper') || document.getElementById('view-SHIPPER');
    if (!viewShipperEl) return false;

    const isShipperVisible = !viewShipperEl.classList.contains('hidden') &&
      viewShipperEl.style.display !== 'none' &&
      viewShipperEl.offsetParent !== null;

    if (!isShipperVisible) return false;

    // 3. Comprobar variables de navegación
    const currentView = String(window.currentView || '').toUpperCase();
    if (currentView && currentView !== 'SHIPPER' && currentView !== 'PORTAL-CARGADOR') {
      return false;
    }

    const globalMode = String(typeof window.getGlobalViewMode === 'function' ? window.getGlobalViewMode() : (window.globalViewMode || '')).toLowerCase();
    if (globalMode && globalMode !== 'charterer' && globalMode !== 'shipper') {
      return false;
    }

    return true;
  }, []);
  const [activeCounterOfferInquiryId, setActiveCounterOfferInquiryId] = useState(null);
  const [counterOfferRate, setCounterOfferRate] = useState('');
  const [counterOfferNotes, setCounterOfferNotes] = useState('');
  const [actionInProgressId, setActionInProgressId] = useState(null);
  const [copiedRecapId, setCopiedRecapId] = useState(null);

  // Mode 60 state (syncs with window.isCharterer60Mode)
  const [isMode60Active, setIsMode60Active] = useState(() => {
    if (typeof window !== 'undefined' && typeof window.isCharterer60Mode === 'function') {
      return window.isCharterer60Mode();
    }
    return false;
  });

  // Selected charterer org for pre-VPS testing / multi-org switching
  const [selectedOrgId, setSelectedOrgId] = useState('');
  const [availableOrgs, setAvailableOrgs] = useState([]);

  // Unread Alerts, Bell Dropdown & Realtime Toast State
  const [shipperSeenMap, setShipperSeenMap] = useState(null);
  const [isBellOpen, setIsBellOpen] = useState(false);
  const [toastNotification, setToastNotification] = useState(null);
  const prevUnreadIdsRef = useRef(null);

  // Modals & Refs
  const modalProofInputRef = useRef(null);
  const cardProofInputRef = useRef(null);
  const [targetInquiryIdForProof, setTargetInquiryIdForProof] = useState(null);
  const [showUnverifiedWarning, setShowUnverifiedWarning] = useState(false);

  const [isNewCargoModalOpen, setIsNewCargoModalOpen] = useState(false);
  const [isKycModalOpen, setIsKycModalOpen] = useState(false);
  const [upgradeModal, setUpgradeModal] = useState({
    isOpen: false,
    moduleLabel: 'Módulo de SeaCharter',
    feedbackMessage: '',
  });

  // Radar POL state
  const [polSearchQuery, setPolSearchQuery] = useState('Algeciras');
  const [selectedPol, setSelectedPol] = useState({
    port_name: 'Algeciras',
    unlocode: 'ESALG',
    lat: 36.1408,
    lon: -5.4562,
  });
  const [polSuggestions, setPolSuggestions] = useState([]);
  const [isSearchingPorts, setIsSearchingPorts] = useState(false);
  const [radarRadius, setRadarRadius] = useState(350); // 150 | 350 | 600 | 1000
  const [filterMinDwt, setFilterMinDwt] = useState('');
  const [filterMaxDwt, setFilterMaxDwt] = useState('');
  const [filterMaxDraft, setFilterMaxDraft] = useState('');
  const [filterVesselType, setFilterVesselType] = useState('COMMERCIAL'); // 'COMMERCIAL' (por defecto) | 'BULK_GENERAL' | 'CEMENT' | 'REEFER' | 'TANKER' | 'RORO' | 'ALL'
  const [radarOnlyAnchored, setRadarOnlyAnchored] = useState(false);
  const [radarOnlyBallast, setRadarOnlyBallast] = useState(false);
  const [radarResults, setRadarResults] = useState(null);
  const [isRadarLoading, setIsRadarLoading] = useState(false);
  const [radarError, setRadarError] = useState('');
  const [radarSubscriptionRequired, setRadarSubscriptionRequired] = useState(false);
  const [activeBlindSpecVessel, setActiveBlindSpecVessel] = useState(null);
  const hasTriggeredInitialRadar = useRef(false);

  // Detalle de Carga: Acordeón de checklist y 3 pestañas clicables
  const [chartererCargoActiveTab, setChartererCargoActiveTab] = useState('cargo'); // 'cargo' | 'offers' | 'recap_cp'
  const [isChartererChecklistExpanded, setIsChartererChecklistExpanded] = useState(false);

  // Historial de Recaps: Filtros y tarjetas plegadas
  const [recapsSearchQuery, setRecapsSearchQuery] = useState('');
  const [recapsModeFilter, setRecapsModeFilter] = useState('ALL'); // 'ALL' | 'FINAL' | 'ON_SUBS'
  const [showDraftHistory, setShowDraftHistory] = useState(false);
  const [expandedRecapIds, setExpandedRecapIds] = useState(() => new Set());

  // =========================================================================
  // State & Effects: Panel Checklist & Decisión del Cargador
  // =========================================================================
  const [isChecklistDecisionOpen, setIsChecklistDecisionOpen] = useState(false);

  // State: Circuito Cerrado Fixture Recap & Charter Party
  const [inquiryWorkflowsMap, setInquiryWorkflowsMap] = useState({});

  // Auto-selección inteligente de pestaña y reseteo de acordeón al abrir un expediente
  useEffect(() => {
    if (selectedShipperInquiry) {
      const currentWf = inquiryWorkflowsMap[selectedShipperInquiry.id];
      setChartererCargoActiveTab(computeInitialChartererCargoTab(selectedShipperInquiry, currentWf));
      setIsChartererChecklistExpanded(false);
    }
  }, [selectedShipperInquiryId]);
  const [chartererDetailsModalOpen, setChartererDetailsModalOpen] = useState(false);
  const [detailsFormData, setDetailsFormData] = useState({
    companyName: '',
    vatNumber: '',
    fiscalAddress: '',
    contact247: '',
    restrictions: '',
    requestedClauses: '',
    freightTerms: 'FIOST',
    loadRate: '',
    dischargeRate: '',
  });
  const [recapAdjustModalOpen, setRecapAdjustModalOpen] = useState(false);
  const [recapAdjustmentRemarks, setRecapAdjustmentRemarks] = useState('');
  const [cpCorrectionModalOpen, setCpCorrectionModalOpen] = useState(false);
  const [cpCorrectionRemarks, setCpCorrectionRemarks] = useState('');
  const [isSubmittingWorkflowAction, setIsSubmittingWorkflowAction] = useState(false);

  const fetchWorkflowForInquiry = useCallback(async (inquiryId) => {
    if (!inquiryId) return;
    try {
      const res = await fetchRecapWorkflows({
        inquiry_id: inquiryId,
        role: 'CHARTERER',
      });
      if (res?.workflows && res.workflows.length > 0) {
        setInquiryWorkflowsMap((prev) => ({
          ...prev,
          [inquiryId]: res.workflows[0],
        }));
      }
    } catch (err) {
      console.warn('[ShipperPortal] fetchRecapWorkflows warning:', err);
    }
  }, []);

  useEffect(() => {
    if (selectedShipperInquiryId) {
      fetchWorkflowForInquiry(selectedShipperInquiryId);
    }
  }, [selectedShipperInquiryId, fetchWorkflowForInquiry]);

  // Sincronizar badge EXPEDIENTE con la referencia real del expediente abierto si difiere
  useEffect(() => {
    if (!selectedShipperInquiry) return;
    const currentWf = inquiryWorkflowsMap?.[selectedShipperInquiry.id] || selectedShipperInquiry.workflow;
    const rawRef =
      currentWf?.charter_party_number ||
      currentWf?.charter_party_json?.editorState?.ref ||
      selectedShipperInquiry.charter_party_number ||
      selectedShipperInquiry.fixture_ref ||
      selectedShipperInquiry.fixture_reference ||
      selectedShipperInquiry.ref_code ||
      selectedShipperInquiry.reference ||
      selectedShipperInquiry.cp_reference ||
      selectedShipperInquiry.contract_ref ||
      selectedShipperInquiry.project_ref ||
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
  }, [selectedShipperInquiry, inquiryWorkflowsMap]);

  // Al volver a la vista Cargador, mantener sincronizado el header con el expediente si sigue abierto
  useEffect(() => {
    const handleNavSync = (e) => {
      const view = e?.detail?.view || window.currentView || '';
      if ((view === 'SHIPPER' || view === 'shipper' || view === 'portal-cargador') && selectedShipperInquiry) {
        const currentWf = inquiryWorkflowsMap?.[selectedShipperInquiry.id] || selectedShipperInquiry.workflow;
        const rawRef =
          currentWf?.charter_party_number ||
          currentWf?.charter_party_json?.editorState?.ref ||
          selectedShipperInquiry.charter_party_number ||
          selectedShipperInquiry.fixture_ref ||
          selectedShipperInquiry.fixture_reference ||
          selectedShipperInquiry.ref_code ||
          selectedShipperInquiry.reference ||
          selectedShipperInquiry.cp_reference ||
          selectedShipperInquiry.contract_ref ||
          selectedShipperInquiry.project_ref ||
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
  }, [selectedShipperInquiry, inquiryWorkflowsMap]);

  // Sincronización en tiempo real del workflow ante eventos de cambio o foco
  useEffect(() => {
    const handleWorkflowUpdated = (e) => {
      const updatedWf = e.detail;
      if (!updatedWf) return;
      setInquiryWorkflowsMap((prev) => {
        const nextMap = { ...prev };
        if (updatedWf.inquiry_id) nextMap[updatedWf.inquiry_id] = updatedWf;
        if (updatedWf.id) nextMap[updatedWf.id] = updatedWf;
        return nextMap;
      });
      if (selectedShipperInquiryId) {
        fetchWorkflowForInquiry(selectedShipperInquiryId);
      }
    };
    window.addEventListener('seacharter:recap-workflow-updated', handleWorkflowUpdated);
    const handleFocus = () => {
      if (selectedShipperInquiryId) {
        fetchWorkflowForInquiry(selectedShipperInquiryId);
      }
    };
    window.addEventListener('focus', handleFocus);
    return () => {
      window.removeEventListener('seacharter:recap-workflow-updated', handleWorkflowUpdated);
      window.removeEventListener('focus', handleFocus);
    };
  }, [selectedShipperInquiryId, fetchWorkflowForInquiry]);

  const refreshRecapsList = useCallback(async () => {
    try {
      const orgParam = selectedOrgId ? `?organization_id=${encodeURIComponent(selectedOrgId)}&_ts=${Date.now()}` : `?_ts=${Date.now()}`;
      const [inqData, wfRes] = await Promise.all([
        fetchJsonSafe(`/api/v1/charterer/inquiries${orgParam}`, { cache: 'no-store' }).catch(() => null),
        fetchRecapWorkflows({ role: 'CHARTERER', ...(selectedOrgId ? { organizationId: selectedOrgId } : {}) }).catch(() => null),
      ]);

      const mergedRecapsMap = new Map();

      const registerRecap = (item) => {
        if (!item || !item.id) return;
        const ch = String(item.channel_mode || (item.fixture_id ? 'BROKER' : 'DIRECT')).trim().toUpperCase();
        const dedupeKey = item.workflow_id
          ? `wf:${item.workflow_id}:${ch}`
          : (item.fixture_id ? `fix:${item.fixture_id}:${ch}` : `id:${item.id}`);

        if (!mergedRecapsMap.has(dedupeKey)) {
          mergedRecapsMap.set(dedupeKey, item);
        } else {
          const existing = mergedRecapsMap.get(dedupeKey);
          const isNewFinal = item.mode === 'final' || item.workflow_stage === 'CP_FINAL_ISSUED';
          const isExistingFinal = existing?.mode === 'final' || existing?.workflow_stage === 'CP_FINAL_ISSUED';

          if (isNewFinal && !isExistingFinal) {
            mergedRecapsMap.set(dedupeKey, item);
          } else if (item.created_at && existing?.created_at && new Date(item.created_at) > new Date(existing.created_at)) {
            if (!isExistingFinal || isNewFinal) {
              mergedRecapsMap.set(dedupeKey, item);
            }
          }
        }
      };

      // 1. Direct workflows from recap-workflow API
      if (wfRes?.workflows && Array.isArray(wfRes.workflows)) {
        const map = {};
        for (const wf of wfRes.workflows) {
          if (wf && wf.id) {
            if (wf.inquiry_id) map[wf.inquiry_id] = wf;
            const isFinalStage = wf.workflow_stage === 'CP_FINAL_ISSUED';
            const chMode = wf.channel_mode || (wf.fixture_id ? 'BROKER' : 'DIRECT');
            const cpNum = wf.charter_party_number || (chMode === 'DIRECT' ? `CP-${String(wf.id).slice(0, 8).toUpperCase()}` : (wf.fixture_id ? `CP-${new Date().getFullYear()}-${wf.fixture_id}` : null));
            const vName = wf.final_recap_json?.vesselName || wf.owner_proposal_json?.vesselName || wf.linked_vessel_name || (wf.charter_party_json?.vesselName) || 'M/V TBN';
            const vImo = wf.final_recap_json?.vesselImo || wf.owner_proposal_json?.vesselImo || wf.linked_vessel_imo || null;

            const mapped = {
              id: wf.id,
              workflow_id: wf.id,
              fixture_id: wf.fixture_id || null,
              charter_party_number: cpNum,
              channel_mode: chMode,
              workflow_stage: wf.workflow_stage,
              mode: isFinalStage ? 'final' : 'on_subs',
              is_fixed: isFinalStage,
              status: isFinalStage ? 'FIXED' : 'ON_SUBS',
              vessel_name: vName,
              vessel_imo: vImo,
              is_tbn: !vName || vName === 'M/V TBN',
              load_port: wf.charterer_details_json?.pol || wf.pol_name || wf.final_recap_json?.pol || '',
              discharge_port: wf.charterer_details_json?.pod || wf.pod_name || wf.final_recap_json?.pod || '',
              cargo_type: wf.charterer_details_json?.cargoProduct || wf.cargo_product || wf.final_recap_json?.cargo || 'Granel',
              quantity_mt: Number(wf.charterer_details_json?.cargoQtyMt || wf.cargo_qty_mt || wf.final_recap_json?.quantity) || 0,
              freight_rate_usd: wf.final_recap_json?.freightRateUsd ?? wf.owner_proposal_json?.freightRateUsd ?? wf.broker_draft_json?.freightRateUsd ?? '-',
              rate_basis: wf.final_recap_json?.freightBase || 'USD/MT',
              freight_terms: wf.freight_terms || wf.final_recap_json?.freightTerms || wf.broker_draft_json?.freightTerms || 'FIOST',
              recap_text: wf.recap_text || '',
              cp_document_text: wf.cp_document_text || '',
              charter_party_json: wf.charter_party_json || null,
              created_at: wf.created_at || wf.updated_at || new Date().toISOString(),
            };
            registerRecap(mapped);
          }
        }
        setInquiryWorkflowsMap((prev) => ({ ...prev, ...map }));
      }

      // 2. Inquiries API recaps
      const apiRecaps = inqData?.recaps && Array.isArray(inqData.recaps) ? inqData.recaps : [];
      apiRecaps.forEach((r) => {
        if (r && r.id) {
          registerRecap(r);
        }
      });

      setRecapsList(Array.from(mergedRecapsMap.values()));
    } catch (err) {
      console.warn('[ShipperPortal] Error refreshing recaps list:', err);
    }
  }, [selectedOrgId]);

  useEffect(() => {
    if (activeTab === 'recaps') {
      refreshRecapsList();
    }
  }, [activeTab, refreshRecapsList]);

  // Detección automática de cierre CP_FINAL_ISSUED en la carga activa
  const currentActiveWf = selectedShipperInquiryId ? inquiryWorkflowsMap[selectedShipperInquiryId] : null;
  const currentActiveWfStage = currentActiveWf?.workflow_stage;
  useEffect(() => {
    if (currentActiveWfStage === 'CP_FINAL_ISSUED') {
      refreshRecapsList();
    }
  }, [currentActiveWfStage, refreshRecapsList]);

  const [isInfoCollapsed, setIsInfoCollapsed] = useState(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = localStorage.getItem('seacharter_shipper_info_collapsed');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const handleToggleInfoCollapsed = useCallback(() => {
    setIsInfoCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('seacharter_shipper_info_collapsed', String(next));
      } catch {}
      return next;
    });
  }, []);
  const [copySuccess, setCopySuccess] = useState(false);
  const [estimationSnapshot, setEstimationSnapshot] = useState(() => readLiveEstimationStateCharterer());

  const refreshEstimationSnapshot = useCallback(() => {
    setEstimationSnapshot(readLiveEstimationStateCharterer());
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
      if (isChartererViewActive()) {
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
  }, [refreshEstimationSnapshot]);

  const activeCargoDisplay = useMemo(() => {
    const s = estimationSnapshot;
    const hasCargoQty = s.cargoQty > 0;
    const hasCargoType = Boolean(s.cargoType && s.cargoType.trim());
    const hasPol = Boolean(s.pol && s.pol.trim());
    const hasPod = Boolean(s.pod && s.pod.trim());

    if (!hasCargoQty && !hasCargoType) {
      return tPortal('Carga sin asignar', lang);
    }

    const cargoParts = [];
    if (hasCargoQty) {
      cargoParts.push(`${s.cargoQty.toLocaleString()} MT`);
    }
    if (hasCargoType) {
      cargoParts.push(s.cargoType.trim());
    }

    const cargoStr = `📦 ${cargoParts.join(' · ')}`;
    if (hasPol || hasPod) {
      return `${cargoStr} | ${s.pol || 'POL'} ➔ ${s.pod || 'POD'}`;
    }
    return cargoStr;
  }, [estimationSnapshot, lang, tPortal]);

  const checklistItems = useMemo(() => {
    const s = estimationSnapshot;
    return [
      // 1. Mercancía & Volumen (MT)
      {
        id: 'cargo_volume',
        title: tPortal('Mercancía & Volumen (MT)', lang),
        icon: 'fa-box-open',
        isOk: Boolean(s.cargoType && s.cargoQty > 0),
        detail: (s.cargoType && s.cargoQty > 0)
          ? `${s.cargoQty.toLocaleString()} MT · ${s.cargoType}`
          : (s.cargoQty > 0
            ? `${s.cargoQty.toLocaleString()} MT (${tPortal('Tipo de mercancía pendiente', lang)})`
            : (s.cargoType
              ? `${s.cargoType} (${tPortal('Volumen pendiente', lang)})`
              : tPortal('Mercancía y volumen pendientes de definir', lang))),
        jumpId: 'cargo-qty'
      },
      // 2. Ruta POL / POD & Distancia
      {
        id: 'route_distance',
        title: tPortal('Ruta POL / POD & Distancia', lang),
        icon: 'fa-route',
        isOk: Boolean(s.pol && s.pod && s.distLaden > 0),
        detail: (s.pol && s.pod && s.distLaden > 0)
          ? `${s.pol} ➔ ${s.pod} (${Math.round(s.distLaden).toLocaleString()} NM)`
          : (s.pol && s.pod
            ? `${s.pol} ➔ ${s.pod} (${tPortal('Distancia en carga pendiente', lang)})`
            : (s.pol
              ? `${s.pol} ➔ POD (${tPortal('pendiente', lang)})`
              : tPortal('POL / POD y distancia no seleccionados', lang))),
        jumpId: s.pol ? 'dist-laden' : 'port-pol'
      },
      // 3. Aptitud en Terminales (Calado & Capacidad)
      {
        id: 'terminal_aptitude',
        title: tPortal('Aptitud en Terminales (Calado & Capacidad)', lang),
        icon: 'fa-ruler-combined',
        isOk: Boolean(!s.isDraftOversized && !s.hasDraftRisk && (!s.dwt || s.cargoQty <= s.dwt) && (s.cargoQty > 0 || s.vesselDraft > 0)),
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
          if (s.vesselDraft > 0) {
            return `${tPortal('Calado admisible en terminales', lang)} (${s.vesselDraft.toFixed(2)}m)`;
          }
          return tPortal('Pendiente de definir calado o capacidad DWT', lang);
        })(),
        jumpId: (() => {
          const isPodConflict = String(s.draftRiskMessage || '').toUpperCase().includes('POD') ||
            (typeof window !== 'undefined' && String(window.__lastDraftValidation?.port || window.__lastDraftValidation?.terminal || window.__lastDraftValidation?.message || '').toUpperCase().includes('POD'));
          return isPodConflict ? 'port-pod' : 'vessel-draft';
        })()
      },
      // 4. Ventana Laycan & Ritmos de Estiba
      {
        id: 'laycan_rates',
        title: tPortal('Ventana Laycan & Ritmos de Estiba', lang),
        icon: 'fa-calendar-check',
        isOk: Boolean((s.loadRate > 0 || s.dischRate > 0) && (s.laydays || s.cancelling || s.laydaysFree > 0)),
        detail: (() => {
          const hasRates = s.loadRate > 0 || s.dischRate > 0;
          const hasLaydays = Boolean(s.laydays || s.cancelling || s.laydaysFree > 0);
          if (hasRates && hasLaydays) {
            return `Carga: ${s.loadRate.toLocaleString()} MT/d · Desc: ${s.dischRate.toLocaleString()} MT/d${s.laydays ? ` · Laycan: ${s.laydays}` : ''}`;
          }
          if (hasRates && !hasLaydays) {
            return `Carga: ${s.loadRate.toLocaleString()} MT/d · Desc: ${s.dischRate.toLocaleString()} MT/d · ${tPortal('Fecha Laycan pendiente', lang)}`;
          }
          if (!hasRates && hasLaydays) {
            return `Laycan: ${s.laydays || s.cancelling} · ${tPortal('Ritmos de estiba pendientes', lang)}`;
          }
          return tPortal('Ritmos de carga/descarga y fecha laycan pendientes', lang);
        })(),
        jumpId: (() => {
          const hasRates = s.loadRate > 0 || s.dischRate > 0;
          const hasLaydays = Boolean(s.laydays || s.cancelling || s.laydaysFree > 0);
          if (hasRates && !hasLaydays) {
            const isAsba = String(s.charterPartyStandard || '').toUpperCase() === 'ASBATANKVOY' ||
              String(s.cargoType || '').toLowerCase().includes('líquido') ||
              String(s.cargoType || '').toLowerCase().includes('liquid') ||
              String(s.cargoType || '').toLowerCase().includes('oil');
            return isAsba ? 'asb-laycan-date' : 'gc-laycan-date';
          }
          return 'rate-load';
        })()
      },
      // 5. Tarifa de Flete Comercial
      {
        id: 'commercial_freight',
        title: tPortal('Tarifa de Flete Comercial', lang),
        icon: 'fa-file-invoice-dollar',
        isOk: Boolean(s.commercialFreight > 0),
        detail: s.commercialFreight > 0
          ? `$${s.commercialFreight.toFixed(2)} /MT · ${tPortal('Desembolso total', lang)}: $${Math.round(s.totalFreightDisbursement).toLocaleString()} USD`
          : tPortal('Tarifa comercial pendiente de cotizar ($0.00 /MT)', lang),
        jumpId: 'freight-sell'
      },
      // 6. Cláusula de Demurrage
      {
        id: 'demurrage_clause',
        title: tPortal('Cláusula de Demurrage', lang),
        icon: 'fa-hourglass-half',
        isOk: Boolean(s.demurrageRate > 0),
        detail: s.demurrageRate > 0
          ? `$${Math.round(s.demurrageRate).toLocaleString()} USD/día ${tPortal('estipulado', lang)}`
          : tPortal('Tarifa de demora no estipulada ($0 USD/día)', lang),
        jumpId: 'demurrage-rate'
      }
    ];
  }, [estimationSnapshot, lang, tPortal]);

  const checklistPassedCount = checklistItems.filter((i) => i.isOk).length;
  const checklistTotalCount = checklistItems.length;

  const executiveVerdict = useMemo(() => {
    const s = estimationSnapshot;

    // 1. Rojo (BLOQUEO OPERATIVO): Existe alerta de calado OVERSIZED o la carga excede el DWT del buque
    if (s.isDraftOversized || (s.dwt > 0 && s.cargoQty > 0 && s.cargoQty > s.dwt)) {
      return {
        key: 'RED',
        label: tPortal('BLOQUEO OPERATIVO', lang),
        badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
        dotClass: 'bg-rose-600',
        description: tPortal('Restricción crítica de calado físico en terminal o sobrecarga de capacidad DWT.', lang)
      };
    }

    // 2. Gris (PENDIENTE EVALUACIÓN): Sin carga o sin tarifa de flete comercial > 0
    if (s.cargoQty <= 0 || s.commercialFreight <= 0) {
      return {
        key: 'GRAY',
        label: tPortal('PENDIENTE EVALUACIÓN', lang),
        badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
        dotClass: 'bg-slate-500',
        description: tPortal('Faltan datos de volumen de carga o cotización de tarifa de flete comercial para emitir veredicto.', lang)
      };
    }

    // 3. Ámbar (REVISAR CONDICIONES): Falta ventana laycan/demurrage o existe riesgo activo de demoras en puerto o margen climático elevado
    const missingLaycanOrDemurrage = !s.demurrageRate || (!s.laydays && !s.cancelling && !s.laydaysFree) || (s.loadRate <= 0 && s.dischRate <= 0);
    if (missingLaycanOrDemurrage || s.hasDemurrageRisk || s.hasWeatherRisk || s.hasDraftRisk) {
      return {
        key: 'AMBER',
        label: tPortal('REVISAR CONDICIONES', lang),
        badgeClass: 'bg-amber-100 text-amber-800 border-amber-300',
        dotClass: 'bg-amber-600',
        description: tPortal('Revisar cláusulas de demurrage/laycan o mitigar riesgos de congestión portuaria / clima antes de contratar.', lang)
      };
    }

    // 4. Verde (LISTO PARA CONTRATAR): Flete informado, aptitud física OK y condiciones portuarias completas sin alertas críticas
    return {
      key: 'GREEN',
      label: tPortal('LISTO PARA CONTRATAR', lang),
      badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300',
      dotClass: 'bg-emerald-600',
      description: tPortal('Flete acordado, terminales compatibles y condiciones contractuales cerradas para fletamento.', lang)
    };
  }, [estimationSnapshot, lang, tPortal]);

  const handleCopySummary = useCallback(() => {
    const s = estimationSnapshot;
    const terminalStatusText = s.isDraftOversized
      ? `OVERSIZED (${s.draftRiskMessage || 'Calado superior a cota'})`
      : (s.cargoExceedsDwt
        ? `Carga excede DWT (${s.cargoQty.toLocaleString()} MT > ${s.dwt.toLocaleString()} DWT)`
        : (s.hasDraftRisk
          ? `Alerta calado (${s.draftRiskMessage || 'Margen ajustado'})`
          : 'Calados admisibles y tonelaje compatible'));

    const demurrageRiskText = s.hasDemurrageRisk
      ? `Alerta de congestión en terminal (Coste: $${Math.round(s.demurrageRate).toLocaleString()} USD/día)`
      : `Sin congestión reportada ($${Math.round(s.demurrageRate).toLocaleString()} USD/día estipulado)`;

    const weatherCalendarText = `Laycan: ${s.laydays || s.cancelling || 'Pendiente'} | Colchón clima: ${s.marginDays > 0 ? `${s.marginDays.toFixed(1)} días` : '0.0 días'}`;

    const lines = [
      '======================================================',
      'FICHA EJECUTIVA DE CONTRATACIÓN — CARGADOR / FLETADOR',
      'SeaCharter Core PRO · Decisión de Fletamento Comercial',
      '======================================================',
      '',
      '📦 CARGA & RUTA EVALUADA:',
      `- Mercancía: ${s.cargoType || 'No especificada'}`,
      `- Volumen: ${s.cargoQty > 0 ? `${s.cargoQty.toLocaleString()} MT` : 'Pendiente'}`,
      `- Ruta: ${s.pol || 'POL'} ➔ ${s.pod || 'POD'}`,
      `- Distancia en Carga: ${Math.round(s.distLaden).toLocaleString()} NM`,
      '',
      '💰 CONDICIONES COMERCIALES DE FLETE:',
      `- Flete Unitario Comercial: $${s.commercialFreight.toFixed(2)} /MT`,
      `- Desembolso Total Estimado: $${Math.round(s.totalFreightDisbursement).toLocaleString()} USD`,
      '',
      '⏱️ TIEMPO EN PUERTO & RITMOS (LAYTIME):',
      `- Estancia Portuaria Estimada: ${s.daysPort > 0 ? s.daysPort.toFixed(1) : '0.0'} días`,
      `- Ritmo de Carga: ${s.loadRate > 0 ? `${s.loadRate.toLocaleString()} MT/día` : 'No informado'}`,
      `- Ritmo de Descarga: ${s.dischRate > 0 ? `${s.dischRate.toLocaleString()} MT/día` : 'No informado'}`,
      `- Cláusula Demurrage: $${Math.round(s.demurrageRate).toLocaleString()} USD/día`,
      `- Días de Tránsito en Carga: ${s.daysLaden > 0 ? `${s.daysLaden.toFixed(1)} días` : '0.0 días'}`,
      '',
      '🛡️ EVALUACIÓN DE RIESGO & APTITUD:',
      `- Veredicto Operativo: ${executiveVerdict.label}`,
      `- Aptitud en Terminales: ${terminalStatusText}`,
      `- Exposición a Demoras: ${demurrageRiskText}`,
      `- Calendario & Clima: ${weatherCalendarText}`,
      '',
      '======================================================',
      'Documento generado exclusivamente para uso interno de compras y logística del cargador.',
      'Confidencial · SeaCharter Core PRO'
    ];

    const textToCopy = lines.join('\n');
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(textToCopy).then(() => {
        setCopySuccess(true);
        setTimeout(() => setCopySuccess(false), 2500);
      }).catch(() => {});
    }
  }, [estimationSnapshot, executiveVerdict]);

  // New Cargo Form
  const [newCargoForm, setNewCargoForm] = useState({
    cargo_product: '',
    cargo_qty_mt: '',
    pol_name: '',
    pod_name: '',
    laycan_start: '',
    laycan_end: '',
    load_rate_mt_day: '1500',
    load_laytime_terms: 'SHINC',
    discharge_rate_mt_day: '2000',
    discharge_laytime_terms: 'SHINC',
    freight_terms: 'FIOST',
    targetChannel: 'BOTH',
    isActiveCargo: false,
    shipperRole: 'PRINCIPAL', // 'PRINCIPAL' | 'BROKER_MANDATE'
    mandateProofFile: null,
    mandateProofName: '',
    mandateProofData: null,
    mandateProofMime: null,
    mandateProofSize: null,
    technicalNotes: '',
  });
  const [isSubmittingCargo, setIsSubmittingCargo] = useState(false);
  const [cargoSubmitError, setCargoSubmitError] = useState('');

  // Safe fetch helper verifying content-type and res.ok before parsing JSON
  const fetchJsonSafe = async (url, options = {}) => {
    // Circuit breaker: si la sesión está bloqueada por 401 previo, no emitir peticiones
    if (authBlockedRef.current && typeof url === 'string' && (url.includes('/api/v1/charterer/') || url.includes('/api/v1/owner/'))) {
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

    if (accountRole === 'charterer') {
      isSuperAdmin = false;
    }

    const isChartererRole = ['CHARTERER', 'SHIPPER', 'AGENT', 'PORT_AGENT'].includes(storedUserRole) || accountRole === 'charterer';
    const hasRealChartererOrAdminSession = isSuperAdmin || Boolean(storedUserId && storedUserId !== '11111111-1111-1111-1111-111111111111');

    const activeSession = sessionRef.current || session;
    const sessionUserId = activeSession?.user?.id || activeSession?.session?.userId || activeSession?.userId || activeSession?.id || '';
    let activeUserId = (storedUserId || sessionUserId) !== '11111111-1111-1111-1111-111111111111' ? (storedUserId || sessionUserId) : (isSuperAdmin ? '11111111-1111-1111-1111-111111111111' : '');

    if (accountRole === 'charterer' && activeUserId === '11111111-1111-1111-1111-111111111111') {
      activeUserId = '';
    }

    let authHeaders = {};
    if (!isCrossOrigin) {
      if (activeUserId) {
        authHeaders = {
          'x-user-id': activeUserId,
          'Authorization': `Bearer ${activeUserId}`,
          'x-role': isSuperAdmin ? 'SUPER_ADMIN' : (storedUserRole || 'CHARTERER'),
        };
      } else {
        authHeaders = {
          'x-role': isSuperAdmin ? 'SUPER_ADMIN' : (storedUserRole || 'CHARTERER'),
        };
      }
      if (selectedOrgId) {
        authHeaders['x-organization-id'] = selectedOrgId;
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

    if (res.status === 401) {
      authBlockedRef.current = true;
      setAuthRequired(true);
      setErrorMsg('');

      const contentType = res.headers.get('content-type') || '';
      let errMsg = 'HTTP 401: Sesión no verificada. Inicie sesión con su cuenta de Cargador.';
      if (contentType.includes('application/json')) {
        const errData = await res.json().catch(() => null);
        if (errData?.error) errMsg = `HTTP 401: ${errData.error}`;
      }
      const err = new Error(errMsg);
      err.status = 401;
      err.isAuthBlocked = true;
      throw err;
    }

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      const err = new Error(errJson.error || `Error ${res.status}: ${res.statusText}`);
      err.status = res.status;
      err.code = errJson.code;
      err.data = errJson;
      throw err;
    }
    return res.json();
  };

  // Load portal data (profile + inquiries)
  const loadPortalData = useCallback(async (arg1 = false, arg2 = '') => {
    const isManualRefresh = typeof arg1 === 'boolean' ? arg1 : false;
    const orgIdOverride = typeof arg1 === 'string' ? arg1 : (typeof arg2 === 'string' ? arg2 : '');

    // Si la vista de Cargador no está activa/visible y no es una recarga manual, no realizar peticiones
    if (!isChartererViewActive() && !isManualRefresh) {
      setIsLoading(false);
      return;
    }

    // Reanudar sondeo silencioso en recargas explícitas
    silentReloadFailuresRef.current = 0;
    silentPollingPausedRef.current = false;

    if (authBlockedRef.current && !isManualRefresh) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setErrorMsg('');
    let safetyTimer = null;
    try {
      safetyTimer = setTimeout(() => {
        setIsLoading(false);
      }, 10000);

      // 0. Auth / Session
      try {
        const authData = await fetchJsonSafe(`/api/v1/owner/auth/me?_ts=${Date.now()}`, { cache: 'no-store' });
        if (authData?.success) {
          sessionRef.current = authData;
          setSession(authData);
          setAuthRequired(false);
          authBlockedRef.current = false;
        }
      } catch (authErr) {
        if (authErr?.status === 401 || authErr?.isAuthBlocked) {
          authBlockedRef.current = true;
          setAuthRequired(true);
          setErrorMsg('');
          setIsLoading(false);
          return;
        }
        console.warn('[ShipperPortal] Notice fetching session:', authErr);
      }

      const orgParam = orgIdOverride || selectedOrgId ? `?organization_id=${encodeURIComponent(orgIdOverride || selectedOrgId)}` : '';
      
      // 1. Profile
      const profData = await fetchJsonSafe(`/api/v1/charterer/profile${orgParam}`);
      if (profData?.success) {
        setProfile(profData);
        if (Array.isArray(profData.availableChartererOrgs)) {
          setAvailableOrgs(profData.availableChartererOrgs);
        }
        const pTier = profData.organization?.planTier || profData.organization?.plan_tier || profData.company?.planTier || profData.company?.plan_tier;
        const activeUserRole = String(profData?.user?.role || (typeof window !== 'undefined' && window.currentUser?.role) || '').toUpperCase();
        const activeUserEmail = String(profData?.user?.email || (typeof window !== 'undefined' && window.currentUser?.email) || '').toLowerCase();
        const isChartererAccount = activeUserRole === 'CHARTERER' || String(profData?.organization?.orgType || '').toUpperCase() === 'CHARTERER';
        const isRealSuperOrBroker = !isChartererAccount && (function() {
          try {
            if (typeof window === 'undefined') return false;
            if (typeof window.isRealSuperAdmin === 'function' && window.isRealSuperAdmin()) return true;
            if (activeUserRole === 'SUPER_ADMIN' || activeUserRole === 'BROKER') return true;
            if (activeUserEmail === 'chartering@chartercorepro.com') return true;
            const uRole = String(sessionStorage.getItem('seacharter_user_role') || '').toUpperCase();
            if (uRole === 'SUPER_ADMIN' || uRole === 'BROKER') return true;
            const aRole = String(sessionStorage.getItem('seacharter_account_role') || '').toLowerCase();
            if (aRole === 'super_admin' || aRole === 'broker') return true;
          } catch (_) {}
          return false;
        })();
        if (!isRealSuperOrBroker && typeof window !== 'undefined' && typeof window.syncChartererPlanState === 'function') {
          window.syncChartererPlanState(pTier, 'CHARTERER', 'CHARTERER');
        }
        setAuthRequired(false);
        authBlockedRef.current = false;
      }

      // 2. Inquiries
      const inqData = await fetchJsonSafe(`/api/v1/charterer/inquiries${orgParam}`, { cache: 'no-store' });
      if (inqData?.success) {
        const nextInqs = inqData.inquiries || [];
        setInquiries(nextInqs);
        if (inqData.stats) {
          setStats(inqData.stats);
        }
        // Sincronización de Recaps desde API o fallback local (Zero-Leak)
        const apiRecaps = Array.isArray(inqData.recaps) ? inqData.recaps : [];
        const localRecaps = getLocalBrokerRecaps().map((r) => filterRecapForRole(r, 'charterer'));
        const mergedRecapsMap = new Map();
        [...apiRecaps, ...localRecaps].forEach((r) => {
          if (r && r.id && !mergedRecapsMap.has(r.id)) {
            mergedRecapsMap.set(r.id, filterRecapForRole(r, 'charterer'));
          }
        });
        setRecapsList(Array.from(mergedRecapsMap.values()));
        const orgKey = orgIdOverride || selectedOrgId || profData?.organization?.id || 'default';
        const seen = initShipperSeenMapIfNeeded(orgKey, nextInqs);
        setShipperSeenMap(seen);
        const { alerts: initialAlerts } = getShipperInquiryAlerts(orgKey, nextInqs, seen);
        prevUnreadIdsRef.current = new Set(initialAlerts.map((a) => `${a.inquiryId}:${a.currentSignature}`));
      }
    } catch (err) {
      if (err?.status === 401 || err?.isAuthBlocked) {
        authBlockedRef.current = true;
        setAuthRequired(true);
        setErrorMsg('');
        return;
      }
      console.error('[ShipperPortal] Error cargando datos:', err);
      setErrorMsg(err.message || 'No se pudieron recuperar los datos del portal.');
    } finally {
      if (safetyTimer) clearTimeout(safetyTimer);
      setIsLoading(false);
    }
  }, [selectedOrgId, isChartererViewActive]);

  // Recarga silenciosa anti-caché de cargas
  const reloadInquiriesSilently = useCallback(async () => {
    if (silentPollingPausedRef.current || authBlockedRef.current || authRequired || !isChartererViewActive()) {
      return;
    }
    try {
      const orgKey = selectedOrgId || profile?.organization?.id || 'default';
      const orgParam = selectedOrgId ? `?organization_id=${encodeURIComponent(selectedOrgId)}&_ts=${Date.now()}` : `?_ts=${Date.now()}`;
      const inqData = await fetchJsonSafe(`/api/v1/charterer/inquiries${orgParam}`, { cache: 'no-store' });
      if (inqData?.success) {
        silentReloadFailuresRef.current = 0;
        silentPollingPausedRef.current = false;
        const nextInquiries = inqData.inquiries || [];
        const seen = getShipperSeenMap(orgKey) || {};
        const { alerts: currentAlerts } = getShipperInquiryAlerts(orgKey, nextInquiries, seen);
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
        if (inqData.stats) {
          setStats(inqData.stats);
        }
        // Sincronización de Recaps en recarga silenciosa
        const apiRecaps = Array.isArray(inqData.recaps) ? inqData.recaps : [];
        const localRecaps = getLocalBrokerRecaps().map((r) => filterRecapForRole(r, 'charterer'));
        const mergedRecapsMap = new Map();
        [...apiRecaps, ...localRecaps].forEach((r) => {
          if (r && r.id && !mergedRecapsMap.has(r.id)) {
            mergedRecapsMap.set(r.id, filterRecapForRole(r, 'charterer'));
          }
        });
        setRecapsList(Array.from(mergedRecapsMap.values()));
      }
    } catch (err) {
      if (err?.status === 401 || err?.isAuthBlocked) {
        authBlockedRef.current = true;
        setAuthRequired(true);
        setErrorMsg('');
        return;
      }
      if (err?.status === 404 || (err?.status >= 500 && err?.status < 600)) {
        silentReloadFailuresRef.current += 1;
        if (silentReloadFailuresRef.current >= 2) {
          silentPollingPausedRef.current = true;
          console.warn(`[ShipperPortal] Sondeo silencioso pausado tras ${silentReloadFailuresRef.current} fallos repetidos (HTTP ${err?.status}). Se reanudará al recargar o entrar a la vista.`);
          return;
        }
      }
      console.warn('[ShipperPortal] Error en recarga silenciosa de cargas:', err);
    }
  }, [selectedOrgId, profile?.organization?.id, authRequired, isChartererViewActive]);

  // Sondeo ligero cada 25 segundos solo con pestaña visible y vista activa
  useEffect(() => {
    const pollInterval = setInterval(() => {
      if (!silentPollingPausedRef.current && !authBlockedRef.current && !authRequired && isChartererViewActive() && typeof document !== 'undefined' && document.visibilityState === 'visible') {
        reloadInquiriesSilently();
      }
    }, 25000);

    return () => {
      clearInterval(pollInterval);
    };
  }, [reloadInquiriesSilently, authRequired, isChartererViewActive]);

  // Toast automático de 7 segundos
  useEffect(() => {
    if (!toastNotification) return;
    const t = setTimeout(() => {
      setToastNotification(null);
    }, 7000);
    return () => clearTimeout(t);
  }, [toastNotification]);

  // Initial load
  useEffect(() => {
    if (isChartererViewActive()) {
      loadPortalData();
    } else {
      setIsLoading(false);
    }
  }, [loadPortalData, isChartererViewActive]);

  // Sincronización reactiva automática con Portal Armador (CustomEvent + BroadcastChannel)
  useEffect(() => {
    const handleInquiriesUpdated = () => {
      if (!authBlockedRef.current && !authRequired && isChartererViewActive()) {
        reloadInquiriesSilently();
      }
    };

    window.addEventListener('seacharter:inquiries-updated', handleInquiriesUpdated);

    let channel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel('seacharter_inquiries_sync');
        channel.onmessage = () => {
          if (!authBlockedRef.current && !authRequired && isChartererViewActive()) {
            reloadInquiriesSilently();
          }
        };
      }
    } catch (bcErr) {
      console.warn('[ShipperPortal] BroadcastChannel sync notice:', bcErr);
    }

    const handleVisibilityChange = () => {
      if (!authBlockedRef.current && !authRequired && isChartererViewActive() && typeof document !== 'undefined' && document.visibilityState === 'visible') {
        reloadInquiriesSilently();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    const handleNavViewChange = (e) => {
      const view = e?.detail?.view || e?.detail;
      if (view === 'SHIPPER' || view === 'shipper' || view === 'portal-cargador') {
        silentReloadFailuresRef.current = 0;
        silentPollingPausedRef.current = false;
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
      if (mode === 'charterer') {
        silentReloadFailuresRef.current = 0;
        silentPollingPausedRef.current = false;
        if (authBlockedRef.current || authRequired) {
          loadPortalData(true);
        } else {
          reloadInquiriesSilently();
        }
      }
    };
    window.addEventListener('globalviewmodechange', handleModeChange);

    return () => {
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
  }, [reloadInquiriesSilently, loadPortalData, authRequired, isChartererViewActive]);

  // Listener para re-armar sesión al dispararse auth-changed o login
  useEffect(() => {
    const handleAuthChanged = () => {
      authBlockedRef.current = false;
      setAuthRequired(false);
      silentReloadFailuresRef.current = 0;
      silentPollingPausedRef.current = false;
      sessionRef.current = null;
      if (isChartererViewActive()) {
        loadPortalData(true);
      }
    };
    window.addEventListener('seacharter:auth-changed', handleAuthChanged);
    if (typeof window !== 'undefined') {
      window.refreshChartererPortal = () => {
        authBlockedRef.current = false;
        setAuthRequired(false);
        silentReloadFailuresRef.current = 0;
        silentPollingPausedRef.current = false;
        sessionRef.current = null;
        loadPortalData(true);
      };
    }
    return () => {
      window.removeEventListener('seacharter:auth-changed', handleAuthChanged);
      if (typeof window !== 'undefined' && window.refreshChartererPortal) {
        delete window.refreshChartererPortal;
      }
    };
  }, [loadPortalData, isChartererViewActive]);

  const currentOrgKey = selectedOrgId || profile?.organization?.id || 'default';

  const markInquirySeenHandler = useCallback((inquiryId, inqOverride = null) => {
    if (!inquiryId) return;
    const inq = inqOverride || inquiries.find((i) => i.id === inquiryId);
    const updated = markShipperInquirySeen(currentOrgKey, inquiryId, inq);
    setShipperSeenMap({ ...(updated || {}) });
  }, [inquiries, currentOrgKey]);

  const markAllSeenHandler = useCallback(() => {
    const updated = markAllShipperInquiriesSeen(currentOrgKey, inquiries);
    setShipperSeenMap({ ...(updated || {}) });
  }, [inquiries, currentOrgKey]);

  const alertsData = useMemo(() => getShipperInquiryAlerts(currentOrgKey, inquiries, shipperSeenMap), [currentOrgKey, inquiries, shipperSeenMap]);
  const { alerts, unreadCount, unreadIds, filterUnreadCounts } = alertsData;

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('seacharter:shipper-unread-count', {
        detail: { count: unreadCount }
      }));
    }
  }, [unreadCount]);

  const handleAlertClick = (al) => {
    setActiveTab('inquiries');
    if (al.filterId) {
      setInquiryFilter(al.filterId);
    }
    if (al.inquiryId) {
      setSelectedShipperInquiryId(al.inquiryId);
    }
    markInquirySeenHandler(al.inquiryId);
    setIsBellOpen(false);
    setTimeout(() => {
      const el = document.getElementById(`shipper-inquiry-card-${al.inquiryId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 150);
  };

  const handleToastClick = () => {
    if (toastNotification?.latest) {
      handleAlertClick(toastNotification.latest);
    } else {
      setActiveTab('inquiries');
      setIsBellOpen(true);
    }
    setToastNotification(null);
  };

  // Sync mode 60 with window events
  useEffect(() => {
    const handleModeChange = (e) => {
      const mode = e.detail?.mode;
      setIsMode60Active(mode === 'CHARTERER_60');
    };

    const handleUpgradeRequired = (e) => {
      const moduleLabel = e.detail?.moduleLabel || 'Módulo Avanzado';
      setUpgradeModal({
        isOpen: true,
        moduleLabel,
        feedbackMessage: '',
      });
    };

    window.addEventListener('seacharter:access-mode-change', handleModeChange);
    window.addEventListener('shipper:plan-upgrade-required', handleUpgradeRequired);

    return () => {
      window.removeEventListener('seacharter:access-mode-change', handleModeChange);
      window.removeEventListener('shipper:plan-upgrade-required', handleUpgradeRequired);
    };
  }, []);

  // Toggle Mode 60
  const handleToggleMode60 = (enabled) => {
    if (typeof window !== 'undefined' && typeof window.setCharterer60Mode === 'function') {
      window.setCharterer60Mode(enabled);
      setIsMode60Active(enabled);
    }
  };

  // Sync KYC Live with DataBridge
  const handleSyncKyc = async () => {
    setIsSyncingKyc(true);
    setSyncNotice('');
    let safetyTimer = null;
    try {
      safetyTimer = setTimeout(() => {
        setIsSyncingKyc(false);
      }, 10000);
      const orgParam = selectedOrgId ? `&organization_id=${encodeURIComponent(selectedOrgId)}` : '';
      const res = await fetchJsonSafe(`/api/v1/charterer/profile?refreshKyc=1${orgParam}`);
      if (res?.success) {
        setProfile(res);
        const pTier = res.organization?.planTier || res.organization?.plan_tier || res.company?.planTier || res.company?.plan_tier;
        const activeUserRole = String(res?.user?.role || (typeof window !== 'undefined' && window.currentUser?.role) || '').toUpperCase();
        const activeUserEmail = String(res?.user?.email || (typeof window !== 'undefined' && window.currentUser?.email) || '').toLowerCase();
        const isChartererAccount = activeUserRole === 'CHARTERER' || String(res?.organization?.orgType || '').toUpperCase() === 'CHARTERER';
        const isRealSuperOrBroker = !isChartererAccount && (function() {
          try {
            if (typeof window === 'undefined') return false;
            if (typeof window.isRealSuperAdmin === 'function' && window.isRealSuperAdmin()) return true;
            if (activeUserRole === 'SUPER_ADMIN' || activeUserRole === 'BROKER') return true;
            if (activeUserEmail === 'chartering@chartercorepro.com') return true;
            const uRole = String(sessionStorage.getItem('seacharter_user_role') || '').toUpperCase();
            if (uRole === 'SUPER_ADMIN' || uRole === 'BROKER') return true;
            const aRole = String(sessionStorage.getItem('seacharter_account_role') || '').toLowerCase();
            if (aRole === 'super_admin' || aRole === 'broker') return true;
          } catch (_) {}
          return false;
        })();
        if (!isRealSuperOrBroker && typeof window !== 'undefined' && typeof window.syncChartererPlanState === 'function') {
          window.syncChartererPlanState(pTier, 'CHARTERER', 'CHARTERER');
        }
        const noticeMsg = res.synced
          ? '✅ Expediente KYC sincronizado exitosamente con Bóveda DataBridge.'
          : 'ℹ️ Datos locales conservados. DataBridge aún no tiene una ficha validada para esta entidad.';
        setSyncNotice(noticeMsg);
        if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
          window.showToast(noticeMsg, false, res.synced ? 'success' : 'info');
        }
        await loadPortalData(true);
      } else {
        const noticeMsg = 'ℹ️ Estado KYC verificado.';
        setSyncNotice(noticeMsg);
        if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
          window.showToast(noticeMsg, false, 'info');
        }
      }
    } catch (err) {
      const errorText = `⚠️ Error en sincronización: ${err.message || 'Fallo de conexión'}`;
      setSyncNotice(errorText);
      if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
        window.showToast(errorText, false, 'error');
      }
    } finally {
      if (safetyTimer) clearTimeout(safetyTimer);
      setIsSyncingKyc(false);
    }
  };

  // Radar POL functions
  const handlePolSearchChange = async (val) => {
    setPolSearchQuery(val);
    if (!val || val.trim().length < 2) {
      setPolSuggestions([]);
      return;
    }
    setIsSearchingPorts(true);
    try {
      const activeSession = sessionRef.current || session;
      const activeUserId = activeSession?.user?.id || activeSession?.session?.userId || activeSession?.userId || activeSession?.id || '';
      const headers = activeUserId ? {
        'x-user-id': activeUserId,
        'Authorization': `Bearer ${activeUserId}`,
      } : {};
      const res = await fetchJsonSafe(`/api/v1/owner/pol-radar?portsQuery=${encodeURIComponent(val.trim())}&blind=1&_ts=${Date.now()}`, {
        credentials: 'include',
        headers,
      });
      if (res?.success && Array.isArray(res.ports)) {
        setPolSuggestions(res.ports);
      }
    } catch (err) {
      console.warn('[ShipperPortal] Error searching ports:', err);
    } finally {
      setIsSearchingPorts(false);
    }
  };

  const handleSelectPortSuggestion = (port) => {
    setSelectedPol(port);
    setPolSearchQuery(port.port_name || port.unlocode || '');
    setPolSuggestions([]);
    executeRadarSearch(port);
  };

  const executeRadarSearch = useCallback(async (targetPort = null) => {
    const port = targetPort || selectedPol;
    const portName = port?.port_name || polSearchQuery?.trim();
    if (!portName && !port?.lat) {
      return;
    }

    setIsRadarLoading(true);
    setRadarError('');
    setRadarSubscriptionRequired(false);

    try {
      const params = new URLSearchParams();
      if (port?.unlocode) {
        params.set('pol', port.unlocode);
      } else if (portName) {
        params.set('pol', portName);
      }
      if (port?.lat != null && port?.lon != null) {
        params.set('lat', String(port.lat));
        params.set('lon', String(port.lon));
      }
      params.set('radiusNm', String(radarRadius || 350));
      if (filterMinDwt) params.set('minDwt', String(filterMinDwt));
      if (filterMaxDwt) params.set('maxDwt', String(filterMaxDwt));
      if (filterMaxDraft) params.set('maxDraft', String(filterMaxDraft));
      if (filterVesselType && filterVesselType !== 'COMMERCIAL' && filterVesselType !== 'ALL') {
        params.set('vesselType', String(filterVesselType));
      }
      if (radarOnlyAnchored) params.set('onlyAnchored', '1');
      if (radarOnlyBallast) params.set('onlyBallast', '1');
      params.set('blind', '1');
      params.set('_ts', String(Date.now()));

      const activeSession = sessionRef.current || session;
      const activeUserId = activeSession?.user?.id || activeSession?.session?.userId || activeSession?.userId || activeSession?.id || '';
      const headers = activeUserId ? {
        'x-user-id': activeUserId,
        'Authorization': `Bearer ${activeUserId}`,
      } : {};

      const res = await fetchJsonSafe(`/api/v1/owner/pol-radar?${params.toString()}`, {
        credentials: 'include',
        headers,
      });

      if (res?.success) {
        setRadarResults(res);
        setRadarSubscriptionRequired(false);
      }
    } catch (err) {
      console.error('[ShipperPortal] Error en Radar POL:', err);
      if (err.status === 403 && (err.code === 'SUBSCRIPTION_REQUIRED' || err.data?.code === 'SUBSCRIPTION_REQUIRED' || String(err.message).includes('SUBSCRIPTION_REQUIRED'))) {
        setRadarSubscriptionRequired(true);
        setRadarResults(null);
      } else {
        setRadarError(err.message || 'Error al consultar radar de tonelaje.');
      }
    } finally {
      setIsRadarLoading(false);
    }
  }, [selectedPol, polSearchQuery, radarRadius, filterMinDwt, filterMaxDwt, filterMaxDraft, filterVesselType, radarOnlyAnchored, radarOnlyBallast, session]);

  useEffect(() => {
    if (activeTab === 'radar' && !hasTriggeredInitialRadar.current) {
      hasTriggeredInitialRadar.current = true;
      executeRadarSearch();
    }
  }, [activeTab, executeRadarSearch]);

  // Filtrado reactivo de buques en el Radar de Tonelaje (Solo en Lastre + Tipo de Buque)
  const filteredRadarVessels = useMemo(() => {
    const raw = radarResults?.vessels;
    if (!Array.isArray(raw)) return [];

    return raw.filter((v) => {
      const type = String(v.vessel_type || '').toUpperCase();
      const isPassenger =
        type.includes('PASSENGER') ||
        type.includes('FERRY') ||
        type.includes('CRUISE') ||
        type.includes('PLEASURE') ||
        type.includes('YACHT');

      // 1. Filtro de Tipo de Buque (por defecto 'COMMERCIAL' excluye pasaje/ferry/crucero/recreo)
      if (filterVesselType === 'COMMERCIAL' || !filterVesselType) {
        if (isPassenger) return false;
      } else if (filterVesselType === 'BULK_GENERAL') {
        if (!type.includes('BULK') && !type.includes('GENERAL') && !type.includes('CARGO')) return false;
      } else if (filterVesselType === 'CEMENT') {
        if (!type.includes('CEMENT') && !type.includes('SILO')) return false;
      } else if (filterVesselType === 'REEFER') {
        if (!type.includes('REEFER') && !type.includes('REFRIGERATED')) return false;
      } else if (filterVesselType === 'TANKER') {
        if (!type.includes('TANKER') && !type.includes('OIL') && !type.includes('CHEMICAL')) return false;
      } else if (filterVesselType === 'RORO') {
        if (!type.includes('RO-RO') && !type.includes('RORO') && !type.includes('VEHICLE')) return false;
      } else if (filterVesselType === 'ALL') {
        // Todos (incl. Pasaje) -> sin filtro de tipo
      }

      // 2. Filtro de Lastre: solo en estado real de lastre (excluyendo buques cargados, parciales o sin confirmación de lastre y pasaje)
      if (radarOnlyBallast) {
        if (v.load_condition !== 'BALLAST') return false;
        if (isPassenger) return false;
      }

      // 3. Filtro de Fondeo
      if (radarOnlyAnchored) {
        if (!v.is_anchored) return false;
      }

      return true;
    });
  }, [radarResults?.vessels, radarOnlyBallast, radarOnlyAnchored, filterVesselType]);

  const handleRequestQuoteFromVessel = (vessel) => {
    const polLabel = radarResults?.pol?.unlocode || radarResults?.pol?.port_name || selectedPol?.unlocode || selectedPol?.port_name || polSearchQuery || '';
    const dwtLabel = vessel.dwt ? `${vessel.dwt}` : '';
    const distLabel = vessel.distance_nm != null ? `${vessel.distance_nm}` : '';
    const isEn = lang === 'en';
    const ballastLabel = isEn
      ? (vessel.load_condition === 'BALLAST' ? 'in ballast est.' : 'available')
      : (vessel.load_condition === 'BALLAST' ? 'en lastre est.' : 'disponible');
    const candidateRef = isEn
      ? `Interest in verified tonnage ~${dwtLabel} DWT (${ballastLabel}) at ${distLabel} NM from ${polLabel}`
      : `Interés en tonelaje verificado ~${dwtLabel} DWT (${ballastLabel}) a ${distLabel} NM de ${polLabel}`;

    setNewCargoForm((prev) => ({
      ...prev,
      pol_name: polLabel,
      technicalNotes: candidateRef,
    }));
    setIsNewCargoModalOpen(true);
  };

  // Quick Submit Cargo
  const handleQuickPublishSubmit = async (e, bypassUnverified = false) => {
    if (e && e.preventDefault) e.preventDefault();
    setCargoSubmitError('');

    // Aviso preventivo al cargador sin mandato o con perfil incompleto (100% preventivo y NO bloqueante)
    try {
      const tieneMandato = Boolean(newCargoForm.mandateProofFile || newCargoForm.mandateProofName);
      const perfilEmpresaCompleto = Boolean(company?.name && (company?.taxIdVat || company?.contactEmail));
      evaluarPublicacionCargaSinMandato({
        tieneMandato,
        perfilEmpresaCompleto,
        pol: newCargoForm.pol_name,
        pod: newCargoForm.pod_name,
        cargoQty: Number(newCargoForm.cargo_qty_mt) || 0
      });
    } catch (_) {}

    if (!newCargoForm.cargo_product || !newCargoForm.cargo_qty_mt || !newCargoForm.pol_name || !newCargoForm.pod_name) {
      setCargoSubmitError('Por favor complete los campos obligatorios (*).');
      return;
    }
    const loadRate = Number(newCargoForm.load_rate_mt_day);
    if (!loadRate || loadRate <= 0) {
      setCargoSubmitError('El ritmo de carga en POL debe ser mayor a 0 MT/día.');
      return;
    }
    const dischRate = Number(newCargoForm.discharge_rate_mt_day);
    if (!dischRate || dischRate <= 0) {
      setCargoSubmitError('El ritmo de descarga en POD debe ser mayor a 0 MT/día.');
      return;
    }

    // 1. Verificación obligatoria de Carga Activa en firme
    if (!newCargoForm.isActiveCargo) {
      setCargoSubmitError('Debes confirmar que se trata de una Carga Activa en firme para poder publicar a la bolsa de armadores.');
      return;
    }

    // 2. Si es activa pero no tiene prueba documental y no ha aceptado el riesgo previo, interceptar
    if (!newCargoForm.mandateProofFile && !newCargoForm.mandateProofName && !bypassUnverified) {
      setShowUnverifiedWarning(true);
      return;
    }

    const verificationStatus = (newCargoForm.mandateProofFile || newCargoForm.mandateProofName)
      ? 'PROOF_ATTACHED'
      : 'UNVERIFIED';

    setIsSubmittingCargo(true);
    try {
      const orgPayload = selectedOrgId ? { charterer_org_id: selectedOrgId } : {};
      const res = await fetchJsonSafe('/api/v1/charterer/inquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cargo_product: newCargoForm.cargo_product,
          cargo_qty_mt: Number(newCargoForm.cargo_qty_mt),
          pol_name: newCargoForm.pol_name,
          pod_name: newCargoForm.pod_name,
          laycan_start: newCargoForm.laycan_start || null,
          laycan_end: newCargoForm.laycan_end || null,
          load_rate_mt_day: loadRate,
          load_laytime_terms: newCargoForm.load_laytime_terms,
          discharge_rate_mt_day: dischRate,
          discharge_laytime_terms: newCargoForm.discharge_laytime_terms,
          freight_terms: newCargoForm.freight_terms,
          target_channel: newCargoForm.targetChannel || 'BOTH',
          targetChannel: newCargoForm.targetChannel || 'BOTH',
          is_active_cargo: true,
          shipper_role: newCargoForm.shipperRole,
          verification_status: verificationStatus,
          mandate_proof_name: newCargoForm.mandateProofName || null,
          mandate_proof_data: newCargoForm.mandateProofData || null,
          mandate_proof_mime: newCargoForm.mandateProofMime || null,
          mandate_proof_size: newCargoForm.mandateProofSize || null,
          technical_notes: newCargoForm.technicalNotes || null,
          ...orgPayload,
        }),
      });

      if (res?.success) {
        setIsNewCargoModalOpen(false);
        setShowUnverifiedWarning(false);
        setNewCargoForm({
          cargo_product: '',
          cargo_qty_mt: '',
          pol_name: '',
          pod_name: '',
          laycan_start: '',
          laycan_end: '',
          load_rate_mt_day: '1500',
          load_laytime_terms: 'SHINC',
          discharge_rate_mt_day: '2000',
          discharge_laytime_terms: 'SHINC',
          freight_terms: 'FIOST',
          targetChannel: 'BOTH',
          isActiveCargo: false,
          shipperRole: 'PRINCIPAL',
          mandateProofFile: null,
          mandateProofName: '',
          mandateProofData: null,
          mandateProofMime: null,
          mandateProofSize: null,
          technicalNotes: '',
        });

        // Sincronización automática con Portal Armador (CustomEvent + BroadcastChannel)
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('seacharter:inquiries-updated', {
            detail: { source: 'charterer-portal', ts: Date.now() }
          }));

          try {
            if (typeof BroadcastChannel !== 'undefined') {
              const syncChannel = new BroadcastChannel('seacharter_inquiries_sync');
              syncChannel.postMessage({ source: 'charterer-portal', ts: Date.now() });
              syncChannel.close();
            }
          } catch (bcErr) {
            console.warn('[ShipperPortal] BroadcastChannel sync notice:', bcErr);
          }
        }

        await loadPortalData();
        setActiveTab('inquiries');
      }
    } catch (err) {
      setCargoSubmitError(err.message || 'Error al publicar la carga.');
    } finally {
      setIsSubmittingCargo(false);
    }
  };

  // Modal proof file change handler
  const handleModalProofChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      setCargoSubmitError(lang === 'en' ? 'File exceeds maximum 3 MB limit.' : 'El archivo excede el tamaño máximo permitido de 3 MB.');
      return;
    }
    const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowed.includes(file.type)) {
      setCargoSubmitError(lang === 'en' ? 'Only PDF, JPG, and PNG files are allowed.' : 'Solo se admiten archivos PDF, JPG y PNG.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setNewCargoForm((prev) => ({
        ...prev,
        mandateProofFile: file,
        mandateProofName: file.name,
        mandateProofData: reader.result,
        mandateProofMime: file.type,
        mandateProofSize: file.size,
      }));
      setShowUnverifiedWarning(false);
      setCargoSubmitError('');
    };
    reader.onerror = () => {
      setCargoSubmitError(lang === 'en' ? 'Error reading file in browser.' : 'Error al leer el archivo en el navegador.');
    };
    reader.readAsDataURL(file);
  };

  // Attach proof to existing card
  const handleTriggerAttachProof = (inquiryId) => {
    setTargetInquiryIdForProof(inquiryId);
    if (cardProofInputRef.current) {
      cardProofInputRef.current.value = '';
      cardProofInputRef.current.click();
    }
  };

  const handleCardProofSelected = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !targetInquiryIdForProof) return;
    if (file.size > 3 * 1024 * 1024) {
      maritimeAlert(lang === 'en' ? 'File exceeds maximum 3 MB limit.' : 'El archivo excede el límite máximo de 3 MB.');
      return;
    }
    const allowed = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowed.includes(file.type)) {
      maritimeAlert(lang === 'en' ? 'Only PDF, JPG, and PNG files are allowed.' : 'Solo se admiten archivos PDF, JPG y PNG.');
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await fetchJsonSafe(`/api/v1/charterer/inquiries/${targetInquiryIdForProof}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mandate_proof_data: reader.result,
            mandate_proof_mime: file.type,
            mandate_proof_name: file.name,
            mandate_proof_size: file.size,
            verification_status: 'PROOF_ATTACHED',
          }),
        });
        if (res?.success) {
          markInquirySeenHandler(targetInquiryIdForProof);
          setInquiries((prev) =>
            prev.map((item) =>
              item.id === targetInquiryIdForProof
                ? {
                    ...item,
                    hasMandateProof: true,
                    mandateProofName: file.name,
                    mandate_proof_name: file.name,
                    mandateProofMime: file.type,
                    verificationStatus: 'PROOF_ATTACHED',
                    verification_status: 'PROOF_ATTACHED',
                  }
                : item
            )
          );

          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('seacharter:inquiries-updated', {
              detail: { source: 'charterer-portal', ts: Date.now() }
            }));

            try {
              if (typeof BroadcastChannel !== 'undefined') {
                const syncChannel = new BroadcastChannel('seacharter_inquiries_sync');
                syncChannel.postMessage({ source: 'charterer-portal', ts: Date.now() });
                syncChannel.close();
              }
            } catch (bcErr) {
              console.warn('[ShipperPortal] BroadcastChannel sync notice:', bcErr);
            }
          }
        }
      } catch (err) {
        console.error('Error subiendo prueba:', err);
        maritimeAlert('Error al adjuntar la prueba documental: ' + (err.message || 'Error de conexión'));
      } finally {
        setTargetInquiryIdForProof(null);
        if (cardProofInputRef.current) cardProofInputRef.current.value = '';
      }
    };
    reader.onerror = () => {
      maritimeAlert(lang === 'en' ? 'Error reading file in browser.' : 'Error al leer el archivo en el navegador.');
      setTargetInquiryIdForProof(null);
      if (cardProofInputRef.current) cardProofInputRef.current.value = '';
    };
    reader.readAsDataURL(file);
  };

  // Toggle active cargo from card
  const handleToggleActiveCargo = async (inq) => {
    markInquirySeenHandler(inq.id);
    const newActive = inq.isActiveCargo === false ? true : false;
    setInquiries((prev) =>
      prev.map((item) =>
        item.id === inq.id
          ? { ...item, isActiveCargo: newActive, is_active_cargo: newActive }
          : item
      )
    );

    try {
      await fetchJsonSafe(`/api/v1/charterer/inquiries/${inq.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          is_active_cargo: newActive,
        }),
      });
    } catch (err) {
      console.error('Error actualizando estado de carga:', err);
      setInquiries((prev) =>
        prev.map((item) =>
          item.id === inq.id
            ? { ...item, isActiveCargo: inq.isActiveCargo !== false, is_active_cargo: inq.isActiveCargo !== false }
            : item
        )
      );
    }
  };

  // Handle Organization Change in test bar
  const handleOrgChange = (newOrgId) => {
    setSelectedOrgId(newOrgId);
    loadPortalData(newOrgId);
  };

  // Emit sync event and broadcast channel message
  const emitInquiriesSync = (inquiryId) => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('seacharter:inquiries-updated', { detail: { inquiryId } }));
      try {
        const ch = new BroadcastChannel('seacharter_inquiries_sync');
        ch.postMessage({ type: 'inquiries-updated', inquiryId, timestamp: Date.now() });
        ch.close();
      } catch (_) {}
    }
  };

  // Charterer Commercial Actions
  const handleAcceptQuote = async (inq) => {
    const isBroker = Boolean(inq.isBrokerOffer || inq.is_broker_offer || inq.ownerResponse?.isBrokerOffer);
    const promptText = isBroker
      ? (lang === 'en'
          ? "Confirm offer acceptance under 'Subject to Recap / Stem'? The broker will be notified and will identify and unlock direct contacts upon confirmation."
          : "¿Confirmar aceptación de la oferta bajo 'Subject to Recap / Stem'? El bróker recibirá notificación inmediata y al confirmar desbloqueará los datos de contacto directo.")
      : (lang === 'en'
          ? "Confirm offer acceptance under 'Subject to Recap / Stem'? The shipowner will receive an immediate notification and direct contact will be unlocked upon their confirmation."
          : "¿Confirmar aceptación de la oferta bajo 'Subject to Recap / Stem'? El armador recibirá notificación inmediata y al confirmar desbloqueará los datos de contacto directo.");
    if (!(await maritimeConfirm(promptText, {
      title: lang === 'en' ? 'Confirm offer acceptance' : 'Confirmar aceptación',
      confirmText: lang === 'en' ? 'Confirm acceptance' : 'Confirmar aceptación',
      cancelText: lang === 'en' ? 'Cancel' : 'Cancelar',
      variant: 'success'
    }))) return;

    setActionInProgressId(inq.id);
    try {
      const data = await fetchJsonSafe(`/api/v1/charterer/inquiries/${inq.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(selectedOrgId ? { 'x-organization-id': selectedOrgId } : {}),
        },
        body: JSON.stringify({
          action: 'accept_quote',
          broker_fixture_id: inq.ownerResponse?.brokerFixtureId || inq.brokerFixtureId || inq.broker_fixture_id,
          is_broker_offer: Boolean(inq.isBrokerOffer || inq.is_broker_offer || inq.ownerResponse?.isBrokerOffer),
        }),
      });
      if (!data?.success) {
        if (!isBroker) {
          maritimeAlert(data?.error || 'Error al aceptar la cotización.');
        } else {
          console.warn('[ShipperPortal] Error al aceptar oferta de bróker:', data?.error);
        }
        return;
      }
      if (data.inquiry) {
        markInquirySeenHandler(inq.id, data.inquiry);
      } else {
        markInquirySeenHandler(inq.id);
      }
      // Confirmación silenciosa en el estado de la tarjeta ('Oferta Aceptada' / banner interno)
      // sin ninguna alerta bloqueante residual tras el fetch
      setInquiries((prev) =>
        prev.map((item) =>
          item.id === inq.id
            ? {
                ...item,
                status: 'ACCEPTED_PENDING_OWNER',
                chartererResponseStatus: 'ACCEPTED_PENDING_OWNER',
                acceptedByChartererAt: data.inquiry?.acceptedByChartererAt || new Date().toISOString(),
                ...(data.inquiry || {}),
              }
            : item
        )
      );
      emitInquiriesSync(inq.id);
      await loadPortalData();
    } catch (err) {
      if (!isBroker) {
        maritimeAlert(err?.data?.error || err?.message || 'Error de conexión al aceptar la oferta.');
      } else {
        console.warn('[ShipperPortal] Error de conexión al aceptar oferta de bróker:', err);
      }
    } finally {
      setActionInProgressId(null);
    }
  };

  const handleOpenCounterOffer = (inq) => {
    setActiveCounterOfferInquiryId(inq.id);
    const existingQuote = inq.ownerResponse?.quoteFreightUsd;
    setCounterOfferRate(existingQuote ? String(existingQuote) : '');
    setCounterOfferNotes('');
  };

  const handleSendCounterOffer = async (inq) => {
    const rateNum = parseFloat(counterOfferRate);
    if (!rateNum || isNaN(rateNum) || rateNum <= 0) {
      maritimeAlert(lang === 'en' ? 'Target freight must be a valid number greater than 0 USD/MT.' : 'El flete target debe ser un número válido mayor a 0 USD/MT.');
      return;
    }

    setActionInProgressId(inq.id);
    try {
      const data = await fetchJsonSafe(`/api/v1/charterer/inquiries/${inq.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(selectedOrgId ? { 'x-organization-id': selectedOrgId } : {}),
        },
        body: JSON.stringify({
          action: 'counter_offer',
          counter_offer_rate: rateNum,
          counter_offer_notes: counterOfferNotes.trim().slice(0, 500),
        }),
      });
      if (!data?.success) {
        maritimeAlert(data?.error || 'Error al enviar contraoferta.');
        return;
      }
      if (data.inquiry) {
        markInquirySeenHandler(inq.id, data.inquiry);
      } else {
        markInquirySeenHandler(inq.id);
      }
      setActiveCounterOfferInquiryId(null);
      setCounterOfferRate('');
      setCounterOfferNotes('');
      emitInquiriesSync(inq.id);
      await loadPortalData();
    } catch (err) {
      maritimeAlert(err?.data?.error || err?.message || 'Error de conexión al enviar contraoferta.');
    } finally {
      setActionInProgressId(null);
    }
  };

  const handleDeclineQuote = async (inq) => {
    const promptText = lang === 'en'
      ? "Are you sure you want to decline this quote?"
      : "¿Seguro que deseas descartar esta cotización?";
    if (!(await maritimeConfirm(promptText))) return;

    setActionInProgressId(inq.id);
    try {
      const data = await fetchJsonSafe(`/api/v1/charterer/inquiries/${inq.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(selectedOrgId ? { 'x-organization-id': selectedOrgId } : {}),
        },
        body: JSON.stringify({ action: 'decline_quote' }),
      });
      if (!data?.success) {
        maritimeAlert(data?.error || 'Error al descartar la cotización.');
        return;
      }
      if (data.inquiry) {
        markInquirySeenHandler(inq.id, data.inquiry);
      } else {
        markInquirySeenHandler(inq.id);
      }
      emitInquiriesSync(inq.id);
      await loadPortalData();
    } catch (err) {
      maritimeAlert(err?.data?.error || err?.message || 'Error de conexión al descartar cotización.');
    } finally {
      setActionInProgressId(null);
    }
  };

  const buildFixtureRecapText = (inq) => {
    const isEn = lang === 'en';
    const ownerSnap = inq.ownerContactSnapshot || {};
    const vessel = ownerSnap.vesselName || inq.vesselSummary?.dwtRangeLabel || (isEn ? 'Nominated Commercial Vessel' : 'Buque Comercial Designado');
    const freightVal = inq.quotedFreightRate != null
      ? inq.quotedFreightRate
      : (inq.ownerResponse?.quoteFreightUsd != null
        ? inq.ownerResponse.quoteFreightUsd
        : (inq.counterOfferRate || (isEn ? 'To be agreed' : 'A convenir')));
    if (isEn) {
      return `[SeaCharter Core PRO] FIXTURE RECAP
--------------------------------------------------
Route: ${inq.polName} ➔ ${inq.podName}
Cargo: ${inq.cargoProduct} (${Number(inq.cargoQtyMt).toLocaleString()} MT)
Agreed Freight: $${freightVal} USD/MT (${inq.freightTerms || 'FIOST'})
Nominated Vessel: ${vessel}
Owner / Carrier: ${ownerSnap.companyName || inq.ownerName || 'Verified Shipowner'}
Owner Contact: ${ownerSnap.contactName || 'Chartering Dept'} | ${ownerSnap.email || 'N/A'} | ${ownerSnap.phone || 'N/A'}
Laycan: ${inq.laycanStart || 'Prompt'} to ${inq.laycanEnd || 'Open'}
Loading Rate (POL): ${Number(inq.loadRateMtDay || 1500).toLocaleString()} MT/d (${inq.loadLaytimeTerms || 'SHINC'})
Discharge Rate (POD): ${Number(inq.dischargeRateMtDay || 2000).toLocaleString()} MT/d (${inq.dischargeLaytimeTerms || 'SHINC'})
Terms: Subject to stem / Recap confirmation
Date: ${new Date().toISOString().slice(0, 10)}
--------------------------------------------------`;
    }
    return `[SeaCharter Core PRO] FIXTURE RECAP
--------------------------------------------------
Ruta: ${inq.polName} ➔ ${inq.podName}
Mercancía: ${inq.cargoProduct} (${Number(inq.cargoQtyMt).toLocaleString()} MT)
Flete Acordado: $${freightVal} USD/MT (${inq.freightTerms || 'FIOST'})
Buque Asignado: ${vessel}
Armador / Naviera: ${ownerSnap.companyName || inq.ownerName || 'Armador Verificado'}
Contacto Armador: ${ownerSnap.contactName || 'Dpto. Armamento'} | ${ownerSnap.email || 'N/D'} | ${ownerSnap.phone || 'N/D'}
Laycan: ${inq.laycanStart || 'Inmediato'} a ${inq.laycanEnd || 'Abierto'}
Ritmo Carga (POL): ${Number(inq.loadRateMtDay || 1500).toLocaleString()} MT/d (${inq.loadLaytimeTerms || 'SHINC'})
Ritmo Descarga (POD): ${Number(inq.dischargeRateMtDay || 2000).toLocaleString()} MT/d (${inq.dischargeLaytimeTerms || 'SHINC'})
Condición: Subject to stem / Recap confirmation
Fecha: ${new Date().toISOString().slice(0, 10)}
--------------------------------------------------`;
  };

  const buildBrokerCargoDetailsEmailText = (inq) => {
    const isEn = lang === 'en';
    const brokerSnap = inq.ownerContactSnapshot || {};
    const vessel = brokerSnap.vesselName || inq.vesselSummary?.vesselName || (isEn ? 'M/V TBN (Pending broker nomination)' : 'M/V TBN (Pendiente de nominación final por el bróker)');
    const freightVal = inq.quotedFreightRate != null
      ? inq.quotedFreightRate
      : (inq.ownerResponse?.quoteFreightUsd != null
        ? inq.ownerResponse.quoteFreightUsd
        : (inq.counterOfferRate || (isEn ? 'Agreed Rate' : 'Tarifa acordada')));

    if (isEn) {
      return `[SeaCharter Core PRO] OPERATIONAL CARGO DETAILS & CHARTER PARTY TERMS
----------------------------------------------------------------------
Ref: Cargo Inquiry #${inq.id}
Broker Desk: ${brokerSnap.companyName || inq.ownerName || 'Verified Broker'}

Dear Broker,

Following our agreed commercial quotation:
- Commodity: ${inq.cargoProduct} (${Number(inq.cargoQtyMt).toLocaleString()} MT)
- Route: ${inq.polName} ➔ ${inq.podName}
- Agreed Freight: $${freightVal} USD/MT (${inq.freightTerms || 'FIOST'})
- Nominated Vessel / Status: ${vessel}
- Laycan: ${inq.laycanStart || 'Prompt'} to ${inq.laycanEnd || 'Open'}

Please find our operational details to formalize the C/P with Owners:
1. Charterer Full Legal Style / C/P Party: [Company Name, VAT/Tax ID, Registered Address]
2. Operational PIC & 24/7 Contact: [Name, Direct Email, Phone]
3. Terminal & Draft Restrictions:
   - POL (${inq.polName}): [Max draft, max LOA, loading rate: ${Number(inq.loadRateMtDay || 1500).toLocaleString()} MT/d ${inq.loadLaytimeTerms || 'SHINC'}]
   - POD (${inq.podName}): [Max draft, max LOA, discharge rate: ${Number(inq.dischargeRateMtDay || 2000).toLocaleString()} MT/d ${inq.dischargeLaytimeTerms || 'SHINC'}]
4. Preferred Proforma C/P: Gencon 1994 with standard logical amendments
5. Operational Subjects:
   - Stem approval
   - Shippers' / Receivers' approval
   - Recap confirmation (24h)

Awaiting your formal Fixture Recap to lift subjects.

Best regards,
Chartering Operations
----------------------------------------------------------------------`;
    }

    return `[SeaCharter Core PRO] DETALLES OPERATIVOS DE CARGA Y CONDICIONES C/P
----------------------------------------------------------------------
Ref: Requerimiento de Carga #${inq.id}
Mesa Bróker: ${brokerSnap.companyName || inq.ownerName || 'Bróker Verificado'}

Estimado Bróker,

En referencia a la cotización comercial acordada:
- Mercancía: ${inq.cargoProduct} (${Number(inq.cargoQtyMt).toLocaleString()} MT)
- Ruta: ${inq.polName} ➔ ${inq.podName}
- Flete Acordado: $${freightVal} USD/MT (${inq.freightTerms || 'FIOST'})
- Buque Acordado / Estado: ${vessel}
- Laycan: ${inq.laycanStart || 'Inmediato'} a ${inq.laycanEnd || 'Abierto'}

Compartimos los detalles operativos de la carga para formalizar la C/P con el armador:
1. Razón Social Completa del Fletador / C/P Party: [Razón Social, NIF/VAT, Domicilio Fiscal]
2. Persona de Contacto Operativa 24/7: [Nombre, Email Directo, Teléfono]
3. Restricciones de Terminal y Calado Máximo:
   - POL (${inq.polName}): [Calado máx., eslora máx., ritmo de carga: ${Number(inq.loadRateMtDay || 1500).toLocaleString()} MT/d ${inq.loadLaytimeTerms || 'SHINC'}]
   - POD (${inq.podName}): [Calado máx., eslora máx., ritmo de descarga: ${Number(inq.dischargeRateMtDay || 2000).toLocaleString()} MT/d ${inq.dischargeLaytimeTerms || 'SHINC'}]
4. Proforma C/P Preferida: Gencon 1994 con enmiendas lógicas habituales
5. Subjects Operativos Requeridos:
   - Stem approval
   - Shippers' / Receivers' approval
   - Re-cap confirmation (24h)

Quedamos a la espera del Fixture Recap oficial para levantar subs.

Atentamente,
Departamento de Fletamentos
----------------------------------------------------------------------`;
  };

  const handleCopyRecap = (inq) => {
    markInquirySeenHandler(inq.id);
    const text = inq.isBrokerOffer ? buildBrokerCargoDetailsEmailText(inq) : buildFixtureRecapText(inq);
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text);
      setCopiedRecapId(inq.id);
      setTimeout(() => setCopiedRecapId(null), 2500);
    }
  };

  const handleOpenChartererDetailsModal = (inq) => {
    if (!inq) return;
    markInquirySeenHandler(inq.id);
    const comp = profile?.company || {};
    const org = profile?.organization || {};
    const contactSnap = inq.chartererContactSnapshot || {};
    const activeSession = sessionRef?.current || session;

    // Resolve real shipper KYC data without mock fallbacks
    const resolvedCompanyName = comp.name || org.name || inq.chartererName || activeSession?.user?.organizationName || 'Cargador Directo Verificado';
    const resolvedVatNumber = comp.taxIdVat || contactSnap.taxId || contactSnap.vat || '';
    const resolvedFiscalAddress = comp.fiscalAddress || contactSnap.address || '';
    const resolvedContact247 = comp.contactEmail || contactSnap.email || inq.contactEmail || activeSession?.user?.email || '';

    // Real operational rates from inquiry without fake 2500 / 2000 fallbacks
    const resolvedLoadRate = inq.loadRateMtDay
      ? `${inq.loadRateMtDay} MT/day (${inq.loadLaytimeTerms || 'SHINC'})`
      : (inq.loadLaytimeTerms ? String(inq.loadLaytimeTerms) : '');
    const resolvedDischRate = inq.dischargeRateMtDay
      ? `${inq.dischargeRateMtDay} MT/day (${inq.dischargeLaytimeTerms || 'SHINC'})`
      : (inq.dischargeLaytimeTerms ? String(inq.dischargeLaytimeTerms) : '');

    setDetailsFormData({
      companyName: resolvedCompanyName,
      vatNumber: resolvedVatNumber,
      fiscalAddress: resolvedFiscalAddress,
      contact247: resolvedContact247,
      restrictions: inq.restrictions || (inq.polDraftLimit ? `Max draft POL: ${inq.polDraftLimit}m, POD: ${inq.podDraftLimit}m` : ''),
      requestedClauses: Array.isArray(inq.requestedClauses) ? inq.requestedClauses.join('\n') : (inq.requestedClauses || ''),
      freightTerms: inq.freightTerms || 'FIOST',
      loadRate: resolvedLoadRate,
      dischargeRate: resolvedDischRate,
    });
    setChartererDetailsModalOpen(true);
  };

  const handleSubmitChartererDetailsForm = async (e) => {
    if (e) e.preventDefault();
    if (!selectedShipperInquiry) return;
    setIsSubmittingWorkflowAction(true);
    try {
      const clausesArr = detailsFormData.requestedClauses
        ? detailsFormData.requestedClauses.split('\n').map((s) => s.trim()).filter(Boolean)
        : [];
      const detailsPayload = {
        ...detailsFormData,
        requestedClauses: clausesArr,
        pol: selectedShipperInquiry.polName,
        pod: selectedShipperInquiry.podName,
        cargoProduct: selectedShipperInquiry.cargoProduct,
        cargoQtyMt: selectedShipperInquiry.cargoQtyMt,
        laycanStart: selectedShipperInquiry.laycanStart || selectedShipperInquiry.laycan_start || undefined,
        laycanEnd: selectedShipperInquiry.laycanEnd || selectedShipperInquiry.laycan_end || undefined,
      };
      const res = await submitChartererDetails({
        inquiry_id: selectedShipperInquiry.id,
        fixture_id: selectedShipperInquiry.brokerFixtureId || selectedShipperInquiry.fixtureId || undefined,
        channel_mode: selectedShipperInquiry.isBrokerOffer ? 'BROKER' : 'DIRECT',
        ...detailsPayload,
        charterer_details: detailsPayload,
        charterer_details_json: detailsPayload,
        role: 'CHARTERER',
      });
      if (res?.workflow) {
        setInquiryWorkflowsMap((prev) => ({
          ...prev,
          [selectedShipperInquiry.id]: res.workflow,
        }));
      }
      setChartererDetailsModalOpen(false);
      notifySuccess('Detalles operativos y C/P transmitidos formalmente a la Mesa de Brókers.', 'Detalles Transmitidos');
    } catch (err) {
      console.error('[ShipperPortal] Error submitting charterer details:', err);
      notifyError('Error al enviar detalles: ' + (err.message || 'Error desconocido'), 'Error en Detalles');
    } finally {
      setIsSubmittingWorkflowAction(false);
    }
  };

  const handleChartererAcceptRecap = async (workflowId) => {
    const ok = await confirmApp({
      title: 'Aceptar Fixture Recap',
      message: '¿Confirmas la aceptación formal y vinculante del Fixture Recap acordado?',
      confirmText: 'Aceptar Recap',
      variant: 'success'
    });
    if (!ok) return;
    setIsSubmittingWorkflowAction(true);
    try {
      const res = await chartererAcceptRecap({
        workflow_id: workflowId,
        accepted: true,
        role: 'CHARTERER',
      });
      if (res?.workflow && selectedShipperInquiryId) {
        setInquiryWorkflowsMap((prev) => ({
          ...prev,
          [selectedShipperInquiryId]: res.workflow,
        }));
      }
      const inq = selectedShipperInquiry;
      const isDirect = res?.workflow?.channel_mode === 'DIRECT' || (!inq?.broker_fixture_id && !inq?.brokerFixtureId && res?.workflow?.channel_mode !== 'BROKER');
      const party = isDirect ? 'El Armador' : 'El bróker';
      notifySuccess(`Fixture Recap aceptado con éxito. ${party} procederá con la emisión de la Charter Party GENCON 94.`, 'Recap Aceptado');
      refreshRecapsList();
    } catch (err) {
      console.error('[ShipperPortal] Error accepting recap:', err);
      notifyError('Error al aceptar recap: ' + err.message, 'Error en Recap');
    } finally {
      setIsSubmittingWorkflowAction(false);
    }
  };

  const handleChartererSubmitAdjustment = async (e) => {
    if (e) e.preventDefault();
    const currentWf = inquiryWorkflowsMap[selectedShipperInquiryId];
    if (!currentWf) return;
    if (!recapAdjustmentRemarks.trim()) {
      notifyWarning('Por favor indica las observaciones o términos a ajustar.', 'Observaciones requeridas');
      return;
    }
    setIsSubmittingWorkflowAction(true);
    try {
      const res = await chartererAcceptRecap({
        workflow_id: currentWf.id,
        request_revision: true,
        accepted: false,
        action_type: 'revision',
        remarks: recapAdjustmentRemarks.trim(),
        role: 'CHARTERER',
      });
      if (res?.workflow) {
        setInquiryWorkflowsMap((prev) => ({
          ...prev,
          [selectedShipperInquiryId]: res.workflow,
        }));
      }
      setRecapAdjustModalOpen(false);
      notifySuccess('Solicitud de ajuste transmitida a la Mesa de Brókers.', 'Ajuste Solicitado');
    } catch (err) {
      console.error('[ShipperPortal] Error submitting recap adjustment:', err);
      notifyError('Error al solicitar ajuste: ' + err.message, 'Error en Ajuste');
    } finally {
      setIsSubmittingWorkflowAction(false);
    }
  };

  const handleChartererVerifyCp = async (workflowId, approved, remarks = '') => {
    setIsSubmittingWorkflowAction(true);
    try {
      const res = await partyVerifyCp({
        workflow_id: workflowId,
        party: 'CHARTERER',
        approved,
        remarks: remarks || undefined,
        role: 'CHARTERER',
      });
      if (res?.workflow && selectedShipperInquiryId) {
        setInquiryWorkflowsMap((prev) => ({
          ...prev,
          [selectedShipperInquiryId]: res.workflow,
        }));
      }
      if (approved) {
        notifySuccess('Conformidad con Charter Party sellada digitalmente.', 'Charter Party Verificada');
      } else {
        setCpCorrectionModalOpen(false);
        notifySuccess('Observaciones de corrección transmitidas a la Mesa de Brókers.', 'Correcciones transmitidas');
      }
      refreshRecapsList();
    } catch (err) {
      console.error('[ShipperPortal] Error verifying CP:', err);
      notifyError('Error al verificar Charter Party: ' + err.message, 'Error en Charter Party');
    } finally {
      setIsSubmittingWorkflowAction(false);
    }
  };

  const handleDispatchEmailCharterer = async (workflowId) => {
    try {
      const res = await dispatchWorkflowEmail({
        workflow_id: workflowId,
        target_role: 'CHARTERER',
      });
      if (res?.sentViaServer) {
        notifySuccess('Copia formal de la Charter Party enviada a tu email registrado (con PDF adjunto).', 'Email Enviado');
      } else {
        const currentWorkflow = Object.values(inquiryWorkflowsMap).find((w) => w?.id === workflowId);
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
      console.error('[ShipperPortal] Error dispatching email:', err);
      notifyError('Error al enviar email: ' + err.message, 'Error de Envío');
    }
  };

  // Contadores por estado de filtro calculados reactivamente
  const filterCounts = useMemo(() => {
    const counts = {
      ALL: inquiries.length,
      PENDING: 0,
      QUOTED: 0,
      COUNTER_OFFER: 0,
      ACCEPTED_PENDING_OWNER: 0,
      CONTACT_UNLOCKED: 0,
      REJECTED: 0,
    };
    for (const inq of inquiries) {
      if (inq.status === 'PENDING') counts.PENDING++;
      else if (inq.status === 'QUOTED') counts.QUOTED++;
      else if (inq.status === 'COUNTER_OFFER') counts.COUNTER_OFFER++;
      else if (inq.status === 'ACCEPTED_PENDING_OWNER') counts.ACCEPTED_PENDING_OWNER++;
      else if (inq.status === 'CONTACT_UNLOCKED') counts.CONTACT_UNLOCKED++;
      else if (inq.status === 'REJECTED' || inq.status === 'DECLINED') counts.REJECTED++;
    }
    return counts;
  }, [inquiries]);

  // Filtered Inquiries
  const displayedInquiries = inquiries.filter((inq) => {
    if (inquiryFilter === 'ALL') return true;
    if (inquiryFilter === 'REJECTED') return inq.status === 'REJECTED' || inq.status === 'DECLINED';
    return inq.status === inquiryFilter;
  });

  const isMode60 = Boolean(
    isMode60Active ||
    (typeof window !== 'undefined' && typeof window.isCharterer60Mode === 'function' && window.isCharterer60Mode())
  );
  const company = profile?.company || {
    kycLevel: typeof sessionStorage !== 'undefined' && sessionStorage.getItem('seacharter_kyc_level') ? Number(sessionStorage.getItem('seacharter_kyc_level')) : (typeof localStorage !== 'undefined' && localStorage.getItem('seacharter_kyc_level') ? Number(localStorage.getItem('seacharter_kyc_level')) : 0),
    kycStatus: typeof sessionStorage !== 'undefined' && sessionStorage.getItem('seacharter_kyc_status') ? sessionStorage.getItem('seacharter_kyc_status') : (typeof localStorage !== 'undefined' && localStorage.getItem('seacharter_kyc_status') ? localStorage.getItem('seacharter_kyc_status') : ''),
  };
  const capabilities = profile?.capabilities || {};
  const profilePlanTier = String(profile?.organization?.planTier || profile?.organization?.plan_tier || profile?.company?.planTier || profile?.company?.plan_tier || '').toUpperCase();
  const isChartererPro = !isMode60 && (
    profilePlanTier === 'CHARTERER_PRO' ||
    capabilities.planCode === 'CHARTERER_PRO' ||
    capabilities.planCode === 'CHARTERER_ENTERPRISE' ||
    (Boolean(capabilities.canAccessCalculator) && Boolean(capabilities.canAccessDataBridge)) ||
    (typeof window !== 'undefined' && (
      window.__seacharter_plan_tier === 'CHARTERER_PRO' &&
      typeof sessionStorage !== 'undefined' &&
      sessionStorage.getItem('seacharter_plan_tier') === 'CHARTERER_PRO'
    ))
  );

  const planLabel = isMode60
    ? tPortal('Cargador Básico (60€)', lang)
    : (isChartererPro
      ? tPortal('Cargador PRO (350€)', lang)
      : tPortal('Plan Publicación de Cargas', lang));

  // Sincronización reactiva con la Barra Lateral Izquierda (Single Sidebar Architecture)
  useEffect(() => {
    const handleSectionChange = (e) => {
      const targetSec = e.detail?.section;
      if (targetSec === 'radar') {
        setActiveTab('radar');
      } else if (targetSec && ['inquiries', 'kyc', 'radar', 'recaps'].includes(targetSec)) {
        setActiveTab(targetSec);
      }
    };
    window.addEventListener('seacharter:shipper-section-change', handleSectionChange);
    return () => window.removeEventListener('seacharter:shipper-section-change', handleSectionChange);
  }, []);

  useEffect(() => {
    if (window.ShipperPortalBridge) {
      window.ShipperPortalBridge.currentSection = activeTab;
      window.ShipperPortalBridge.updateActiveItem();
    }
  }, [activeTab]);

  // KPI: Operaciones en Marcha sincronizado con Recaps y Workflows FIXED / ON_SUBS
  const activeOperationsCount = useMemo(() => {
    const activeRefs = new Set();

    inquiries.forEach((inq) => {
      const wf = inquiryWorkflowsMap[inq.id];
      const stage = String(wf?.workflow_stage || '').toUpperCase();
      const status = String(inq.status || '').toUpperCase();
      const isWfActive = stage === 'ON_SUBS' || stage === 'FIXED' || stage === 'CP_FINAL_ISSUED' || stage === 'CP_SENT_FOR_VERIFICATION';
      const isInqActive = status === 'ON_SUBS' || status === 'FIXED' || status === 'CP_FINAL_ISSUED' || status === 'CONTACT_UNLOCKED';
      if (isWfActive || isInqActive) {
        const refKey = wf?.charter_party_number || inq.reference || inq.id;
        activeRefs.add(String(refKey));
      }
    });

    recapsList.forEach((r) => {
      const isRecapActive = r.mode === 'final' || r.mode === 'on_subs' || r.is_fixed || r.status === 'FIXED' || r.status === 'ON_SUBS';
      if (isRecapActive) {
        const refKey = r.fixture_id || r.reference || r.charter_party_number || r.id;
        activeRefs.add(String(refKey));
      }
    });

    return activeRefs.size;
  }, [inquiries, inquiryWorkflowsMap, recapsList]);

  useEffect(() => {
    const resolvedKycLvl = Number(
      company.kycLevel !== undefined && company.kycLevel !== null
        ? company.kycLevel
        : (company.kycStatus === 'VERIFIED_L2' ? 2 : (company.kycStatus === 'VERIFIED_L1' ? 1 : 0))
    );
    const resolvedKycStatus = company.kycStatus || (resolvedKycLvl >= 2 ? 'VERIFIED_L2' : (resolvedKycLvl === 1 ? 'VERIFIED_L1' : ''));

    const badgesData = {
      totalInquiriesCount: stats.total,
      unreadInquiriesCount: unreadCount,
      kycLevel: resolvedKycLvl,
      kycStatus: resolvedKycStatus,
      recapsCount: recapsList.length,
      activeOperationsCount,
    };
    if (window.ShipperPortalBridge) {
      window.ShipperPortalBridge.updateBadges(badgesData);
    }
    try {
      window.dispatchEvent(new CustomEvent('seacharter:shipper-badges-sync', { detail: badgesData }));
    } catch (_) {}
  }, [stats.total, unreadCount, company.kycLevel, recapsList.length, activeOperationsCount]);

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
      setPostFixtureCargo(targetCargo);
    }
  }, [inquiries]);

  return (
    <div
      className="w-full h-full flex-1 min-h-0 flex flex-col font-sans select-none overflow-hidden bg-[#0B3040]"
      style={{ backgroundColor: '#0B3040' }}
    >
      {/* ========================================================================= */}
      {/* CABECERA INTERNA SUPERIOR: IDENTIDAD, ACCIONES Y PROTOCOLO ZERO-LEAK      */}
      {/* ========================================================================= */}
      <div className="shrink-0 bg-white border-b border-slate-200 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 z-20 shadow-xs">
        {/* Identidad del Cargador y Organización */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center text-xs shrink-0">
            <span>📦</span>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-900 uppercase truncate">
                {company.name || tPortal('PORTAL DEL CARGADOR', lang)}
              </span>
              <span className={`inline-flex items-center gap-1 px-2 py-0.2 rounded text-[10px] font-semibold ${
                isChartererPro
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-blue-50 text-blue-700 border border-blue-200'
              }`}>
                <span className={`w-1.5 h-1.5 rounded-full ${isChartererPro ? 'bg-emerald-500' : 'bg-blue-500'}`}></span>
                <span>{planLabel}</span>
              </span>
            </div>
            {company.countryCode && (
              <p className="text-[10px] text-slate-500 font-mono truncate">
                {company.countryCode} {company.taxIdVat ? `· ${company.taxIdVat}` : ''}
              </p>
            )}
          </div>
        </div>

        {/* Acciones y Píldoras de Cabecera */}
        <div className="flex items-center justify-end flex-wrap gap-2 shrink-0 max-w-full">
          <BlindAlertsBell userRole="CHARTERER" onSelectAlert={handleOpenAlertTarget} />

          {/* Botón CTA: + Publicar Nueva Carga */}
          <button
            type="button"
            data-testid="shipper-new-cargo-btn"
            onClick={() => setIsNewCargoModalOpen(true)}
            data-solid-action="true"
            style={{ backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#1d4ed8' }}
            className="sc-btn-solid-blue px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <span className="!text-white" style={{ color: '#ffffff' }}>+ Publicar Nueva Carga</span>
          </button>

          {/* Píldora Checklist & Decisión */}
          <button
            type="button"
            data-testid="shipper-checklist-decision-btn"
            onClick={() => setIsChecklistDecisionOpen((prev) => !prev)}
            className={`px-2.5 py-1 rounded-lg border text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs ${
              isChecklistDecisionOpen
                ? 'border-blue-500 bg-blue-50 text-blue-800'
                : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
            }`}
            title={tPortal('Desplegar/Plegar Checklist de Contratación y Toma de Decisión del Cargador', lang)}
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

          {/* Desplegable Protocolo Zero-Leak */}
          <div className="relative">
            <button
              type="button"
              data-testid="shipper-zero-leak-btn"
              onClick={handleToggleInfoCollapsed}
              className={`px-2.5 py-1 rounded-lg border text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-2xs ${
                !isInfoCollapsed
                  ? 'border-blue-500 bg-blue-50 text-blue-800'
                  : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
              }`}
              title={isInfoCollapsed ? tPortal('Mostrar Información y Protocolo Zero-Leak', lang) : tPortal('Ocultar Información y Protocolo Zero-Leak', lang)}
            >
              <span className="text-xs">🛡️</span>
              <span className="hidden md:inline">{tPortal('Protocolo Zero-Leak', lang)}</span>
              <i className={`fa-solid fa-chevron-${isInfoCollapsed ? 'down' : 'up'} text-[10px] text-slate-400`}></i>
            </button>

            {!isInfoCollapsed && (
              <div className="absolute right-0 top-full mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl p-4 z-50 space-y-3 text-xs animate-in fade-in slide-in-from-top-1 duration-150">
                <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <span>🛡️</span> {tPortal('Protocolo Zero-Leak · Prueba Confidencial', lang)}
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
                    {tPortal('PROTOCOLO ZERO-LEAK · PRUEBA CONFIDENCIAL', lang)}
                  </h4>
                  <ul className="space-y-1.5 text-[10px] font-semibold text-slate-700 uppercase tracking-wide leading-relaxed">
                    <li className="flex items-start gap-1.5">
                      <span className="text-blue-600 font-bold shrink-0">1.</span>
                      <span>{tPortal('PUEDES TACHAR PRECIOS Y DATOS DE TU COMPRADOR ANTES DE ADJUNTAR EL DOCUMENTO.', lang)}</span>
                    </li>
                    <li className="flex items-start gap-1.5">
                      <span className="text-blue-600 font-bold shrink-0">2.</span>
                      <span>{tPortal('LOS ARMADORES VERIFICADOS SOLO PUEDEN INSPECCIONAR TU DOCUMENTO CENSURADO DENTRO DE UN VISOR PROTEGIDO CON MARCA DE AGUA Y SIN DESCARGA DIRECTA, ÚNICAMENTE PARA VALIDAR QUE LA CARGA ES REAL.', lang)}</span>
                    </li>
                    <li className="flex items-start gap-1.5">
                      <span className="text-blue-600 font-bold shrink-0">3.</span>
                      <span>{tPortal('ESTE FILTRO JUEGA A TU FAVOR: CON LA BOLSA LIBRE DE CURIOSOS, LOS ARMADORES PRIORIZAN TU SOLICITUD Y RESPONDEN ANTES CON MEJORES FLETES.', lang)}</span>
                    </li>
                  </ul>
                </div>
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <h4 className="text-[11px] font-extrabold text-slate-900 uppercase">
                    {tPortal('TU OPERACIÓN NO SE QUEMA EN EL MERCADO', lang)}
                  </h4>
                  <ul className="space-y-1.5 text-[10px] font-semibold text-slate-700 uppercase tracking-wide leading-relaxed">
                    <li className="flex items-start gap-1.5">
                      <span className="text-emerald-600 font-bold shrink-0">1.</span>
                      <span>{tPortal('ESTO NO ES UN TABLÓN PÚBLICO ABIERTO: TUS SOLICITUDES CIRCULAN SOLO EN UN ENTORNO CERRADO DE ARMADORES VERIFICADOS.', lang)}</span>
                    </li>
                    <li className="flex items-start gap-1.5">
                      <span className="text-emerald-600 font-bold shrink-0">2.</span>
                      <span>{tPortal('TUS RUTAS, HISTORIAL Y DOCUMENTACIÓN OPERAN BAJO AISLAMIENTO ESTRICTO DE CUENTA Y TRAZABILIDAD REAL DE SEGURIDAD.', lang)}</span>
                    </li>
                  </ul>
                </div>
              </div>
            )}
          </div>

          {/* Campana de Novedades */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsBellOpen(!isBellOpen)}
              className="p-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-300 bg-white transition cursor-pointer relative shadow-2xs"
              title={lang === 'en' ? 'Commercial updates' : 'Novedades comerciales'}
              aria-label="Notificaciones"
              data-testid="shipper-bell-btn"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
              </svg>
              {unreadCount > 0 && (
                <span
                  data-solid-action="true"
                  style={{ color: '#ffffff', backgroundColor: '#e11d48', borderColor: '#be123c' }}
                  className="sc-btn-solid-rose absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 text-[9px] font-extrabold !text-white rounded-full flex items-center justify-center border shadow-xs animate-pulse"
                >
                  <span className="!text-white" style={{ color: '#ffffff' }}>
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                </span>
              )}
            </button>
          </div>

          {/* Botón de Refresco */}
          <button
            type="button"
            data-allow-charterer-60="true"
            onClick={() => loadPortalData(true)}
            disabled={isLoading}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 border border-slate-300 bg-white transition cursor-pointer disabled:opacity-50 shadow-2xs"
            title={tPortal('Actualizar datos', lang) || 'Actualizar Datos'}
            aria-label={tPortal('Actualizar datos', lang) || 'Actualizar Datos'}
            data-testid="shipper-refresh-btn"
          >
            <svg className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
          </button>
        </div>
      </div>
        {/* 1. BARRA SUPERIOR DE PRUEBAS PRE-VPS (MODO CHARTERER 60 €)           */}
        <div className="hidden bg-slate-900 text-slate-200 px-6 py-2 text-xs flex flex-wrap items-center justify-between border-b border-slate-800 z-30 shrink-0 gap-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span className="font-bold text-white uppercase tracking-wider text-[11px]">
                Portal del Cargador · SeaCharter Core PRO
              </span>
            </div>

            <div className="h-4 w-px bg-slate-700 hidden sm:block"></div>

            {/* Interruptor Modo Cargador 60 € */}
            <div className="flex items-center gap-2 bg-slate-800/80 px-2.5 py-1 rounded-lg border border-slate-700">
              <span className="text-[11px] font-semibold text-slate-300">
                🧪 Modo Bloqueo Plan 60 €/mes:
              </span>
              <button
                type="button"
                data-allow-charterer-60="true"
                onClick={() => handleToggleMode60(!isMode60Active)}
                className={`px-2 py-0.5 rounded text-[10px] font-bold transition flex items-center gap-1 cursor-pointer ${
                  isMode60Active
                    ? 'bg-amber-500 text-slate-950 shadow-xs'
                    : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                }`}
              >
                <span>{isMode60Active ? '🔒 ACTIVADO (Bloquea otros módulos)' : '🔓 DESACTIVADO'}</span>
              </button>
            </div>
          </div>

          {/* Selector de Organización Cargadora (modo pruebas antes del VPS) */}
          {availableOrgs.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-slate-400 text-[11px]">Empresa de pruebas:</span>
              <select
                value={selectedOrgId || company.id || ''}
                onChange={(e) => handleOrgChange(e.target.value)}
                className="bg-slate-800 text-white text-xs rounded border border-slate-700 px-2 py-1 font-mono focus:outline-none focus:ring-1 focus:ring-blue-400"
              >
                {availableOrgs.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name} ({org.country_code || 'INT'})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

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

        {/* Banner de error si existe */}
        {errorMsg && !authRequired && (
          <div className="bg-rose-50 border-b border-rose-200 text-rose-700 px-6 py-2.5 text-xs font-semibold flex items-center justify-between z-10 shrink-0">
            <div className="flex items-center gap-2">
              <span>⚠️</span>
              <span>{errorMsg}</span>
            </div>
            <button type="button" onClick={() => setErrorMsg('')} className="text-rose-500 hover:text-rose-700 font-bold">
              ✕
            </button>
          </div>
        )}

        {/* ------------------------------------------------------------------- */}
        {/* CONTENEDOR PRINCIPAL CON SCROLL VERTICAL FLUIDO O ACCESO REQUERIDO */}
        {/* ------------------------------------------------------------------- */}
        {authRequired ? (
          <div className="flex-1 flex items-center justify-center p-6 bg-slate-50 overflow-y-auto min-h-[600px]">
            <div className="max-w-xl w-full bg-white border border-slate-200 rounded-3xl p-8 sm:p-10 shadow-lg text-center flex flex-col items-center animate-in fade-in zoom-in-95 duration-200 my-auto">
              {/* Maritime Cargo Icon Badge */}
              <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center text-2xl mb-6 shadow-sm">
                <i className="fa-solid fa-boxes-stacked"></i>
              </div>

              <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-emerald-50 text-emerald-700 border border-emerald-200 mb-3">
                <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse"></span>
                {tPortal ? tPortal('Portal del Cargador & Cargas Activas', lang) : 'Portal del Cargador & Cargas Activas'}
              </span>

              <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight mb-3">
                {tPortal ? tPortal('Inicia sesión con tu cuenta de Cargador para gestionar tus ofertas y cargas', lang) : 'Inicia sesión con tu cuenta de Cargador para gestionar tus ofertas y cargas'}
              </h2>

              <p className="text-xs sm:text-sm text-slate-600 max-w-md leading-relaxed mb-6">
                {tPortal ? tPortal('Acceso reservado a fletadores, exportadores y operadores de carga para publicar requerimientos, evaluar armadores y formalizar recaps.', lang) : 'Acceso reservado a fletadores, exportadores y operadores de carga para publicar requerimientos, evaluar armadores y formalizar recaps.'}
              </p>

              {/* Action Buttons */}
              <div className="w-full flex flex-col sm:flex-row items-center justify-center gap-3 mb-8">
                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined') {
                      if (typeof window.openRegisterModal === 'function') {
                        window.openRegisterModal({ role: 'CHARTERER' });
                        if (typeof window.switchAuthTab === 'function') window.switchAuthTab('login');
                      } else {
                        window.dispatchEvent(new CustomEvent('seacharter:open-auth-modal', { detail: { role: 'CHARTERER', tab: 'login' } }));
                      }
                    }
                  }}
                  className="w-full sm:w-auto px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs tracking-wide transition shadow-md shadow-emerald-600/20 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <i className="fa-solid fa-right-to-bracket text-xs"></i>
                  <span>{tPortal ? tPortal('Iniciar Sesión como Cargador', lang) : 'Iniciar Sesión como Cargador'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (typeof window !== 'undefined') {
                      if (typeof window.openRegisterModal === 'function') {
                        window.openRegisterModal({ role: 'CHARTERER' });
                        if (typeof window.switchAuthTab === 'function') window.switchAuthTab('register');
                      } else {
                        window.dispatchEvent(new CustomEvent('seacharter:open-auth-modal', { detail: { role: 'CHARTERER', tab: 'register' } }));
                      }
                    }
                  }}
                  className="w-full sm:w-auto px-6 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold text-xs tracking-wide transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <i className="fa-solid fa-user-plus text-xs text-slate-500"></i>
                  <span>{tPortal ? tPortal('Crear Cuenta de Cargador', lang) : 'Crear Cuenta de Cargador'}</span>
                </button>
              </div>

              {/* Feature Highlights Grid */}
              <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-6 border-t border-slate-200 text-left">
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-emerald-600 font-bold text-xs flex items-center gap-1.5 mb-1">
                    <i className="fa-solid fa-box-open text-[11px]"></i>
                    <span>{tPortal ? tPortal('Publicación Inmediata', lang) : 'Publicación Inmediata'}</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    {tPortal ? tPortal('Distribución instantánea a red de armadores y brokers.', lang) : 'Distribución instantánea a red de armadores y brokers.'}
                  </p>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-blue-600 font-bold text-xs flex items-center gap-1.5 mb-1">
                    <i className="fa-solid fa-certificate text-[11px]"></i>
                    <span>{tPortal ? tPortal('KYC Verificado', lang) : 'KYC Verificado'}</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    {tPortal ? tPortal('Acreditación VIES y cumplimiento normativo internacional.', lang) : 'Acreditación VIES y cumplimiento normativo internacional.'}
                  </p>
                </div>

                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-indigo-600 font-bold text-xs flex items-center gap-1.5 mb-1">
                    <i className="fa-solid fa-handshake text-[11px]"></i>
                    <span>{tPortal ? tPortal('Ofertas en Tiempo Real', lang) : 'Ofertas en Tiempo Real'}</span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-snug">
                    {tPortal ? tPortal('Negociación directa y formalización rápida de fletes.', lang) : 'Negociación directa y formalización rápida de fletes.'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col bg-[#0B3040]" style={{ backgroundColor: '#0B3040' }}>
        {/* =========================================================================
            PANEL INLINE: CHECKLIST DE CONTRATACIÓN & DECISIÓN (LIGHT UI CARGADOR)
            ========================================================================= */}
        {isChecklistDecisionOpen && (
          <section
            className="shrink-0 bg-white border-b border-slate-200 shadow-sm"
            aria-label={tPortal('Panel de Checklist de Contratación y Toma de Decisión del Cargador', lang)}
          >
            {/* Subcabecera del Panel */}
            <div className="bg-slate-50 border-b border-slate-200 px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-600 animate-pulse"></span>
                <h2 className="text-xs font-black uppercase tracking-wider text-slate-800">
                  {tPortal('Checklist de Contratación & Toma de Decisión — Cargador', lang)}
                </h2>

                {/* Chip/Badge Carga y Ruta Activa Evaluada */}
                <div
                  data-testid="shipper-active-cargo-badge"
                  className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white border border-slate-300 shadow-2xs text-xs font-bold text-slate-800"
                >
                  <span className="text-blue-700 font-black">
                    {activeCargoDisplay}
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
                  BLOQUE IZQUIERDO: CHECKLIST DE CONTRATACIÓN (6 CONTROLES)
                  ------------------------------------------------------------------- */}
              <div className="flex flex-col bg-white border border-slate-200 rounded-xl p-4 shadow-2xs">
                <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center text-xs">
                      <i className="fa-solid fa-list-check"></i>
                    </div>
                    <div>
                      <h3 className="text-xs font-black text-slate-900">
                        {tPortal('Checklist de Contratación del Cargador (6 Controles)', lang)}
                      </h3>
                      <p className="text-[10px] text-slate-500">
                        {tPortal('Validación de mercancía, ruta, flete comercial y condiciones de fletamento', lang)}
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

                {/* Lista de 6 Items */}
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
                            <span>{tPortal('Pendiente', lang)}</span>
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => jumpToEstimator(item.jumpId)}
                          className="px-2 py-1 rounded bg-slate-50 hover:bg-blue-50 text-slate-600 hover:text-blue-700 font-bold text-[10px] border border-slate-200 hover:border-blue-300 transition flex items-center gap-1 cursor-pointer"
                          title={tPortal('Saltar a la sección correspondiente del Estimador', lang)}
                        >
                          <span>{tPortal('Revisar', lang)}</span>
                          <i className="fa-solid fa-arrow-up-right-from-square text-[9px]"></i>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* -------------------------------------------------------------------
                  BLOQUE DERECHO: RESUMEN DE DECISIÓN DEL CARGADOR (GO / NO-GO)
                  ------------------------------------------------------------------- */}
              <div className="flex flex-col bg-white border border-slate-200 rounded-xl p-4 shadow-2xs space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center text-xs">
                      <i className="fa-solid fa-scale-balanced"></i>
                    </div>
                    <div>
                      <h3 className="text-xs font-black text-slate-900">
                        {tPortal('Resumen de Decisión (Enfoque Cargador)', lang)}
                      </h3>
                      <p className="text-[10px] text-slate-500">
                        {tPortal('Flete unitario comercial, desembolso total y mitigación de riesgos', lang)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Badge Semáforo Go/No-Go Veredicto Ejecutivo */}
                    <span
                      data-testid="shipper-verdict-badge"
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black border tracking-wide uppercase ${executiveVerdict.badgeClass}`}
                      title={tPortal('Veredicto comercial y operativo para contratación de fletamento', lang)}
                    >
                      <span className={`w-2 h-2 rounded-full ${executiveVerdict.dotClass} animate-pulse`}></span>
                      <span>{executiveVerdict.label}</span>
                    </span>

                    {/* Botón Copiar Resumen */}
                    <button
                      type="button"
                      data-testid="shipper-copy-summary-btn"
                      onClick={handleCopySummary}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition shadow-2xs cursor-pointer ${
                        copySuccess
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                      }`}
                      title={tPortal('Copiar informe ejecutivo del cargador al portapapeles', lang)}
                    >
                      <i className={`fa-solid ${copySuccess ? 'fa-check' : 'fa-copy text-blue-600'}`}></i>
                      <span>{copySuccess ? tPortal('¡Copiado!', lang) : tPortal('Copiar Resumen', lang)}</span>
                    </button>
                  </div>
                </div>

                {/* 4 Tarjetas KPI Exclusivas del Cargador */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                      {tPortal('Flete Unitario (Coste/MT)', lang)}
                    </p>
                    <div className="flex items-baseline gap-1 mt-0.5">
                      <span className="text-lg font-black font-mono text-blue-700">
                        ${estimationSnapshot.commercialFreight.toFixed(2)}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">/MT</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                      {estimationSnapshot.commercialFreight > 0 ? tPortal('Tarifa comercial cotizada', lang) : tPortal('Pendiente de cotización', lang)}
                    </p>
                  </div>

                  <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                      {tPortal('Desembolso Total de Flete', lang)}
                    </p>
                    <div className="flex items-baseline gap-1 mt-0.5">
                      <span className="text-lg font-black font-mono text-slate-900">
                        ${Math.round(estimationSnapshot.commercialFreight * estimationSnapshot.cargoQty).toLocaleString()}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">USD</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                      {estimationSnapshot.cargoQty > 0
                        ? `${tPortal('Total para', lang)} ${estimationSnapshot.cargoQty.toLocaleString()} MT`
                        : tPortal('Volumen de carga pendiente', lang)}
                    </p>
                  </div>

                  <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                      {tPortal('Estancia Portuaria (Laytime)', lang)}
                    </p>
                    <div className="flex items-baseline gap-1 mt-0.5">
                      <span className="text-lg font-black font-mono text-slate-900">
                        {estimationSnapshot.daysPort > 0 ? estimationSnapshot.daysPort.toFixed(1) : '0.0'}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">{tPortal('días', lang)}</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                      {`Carga: ${estimationSnapshot.loadRate > 0 ? `${estimationSnapshot.loadRate.toLocaleString()} MT/d` : '—'} · Desc: ${estimationSnapshot.dischRate > 0 ? `${estimationSnapshot.dischRate.toLocaleString()} MT/d` : '—'}`}
                    </p>
                  </div>

                  <div className="bg-slate-50/70 border border-slate-200 rounded-lg p-2.5 shadow-2xs">
                    <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                      {tPortal('Tarifa de Demurrage & Tránsito', lang)}
                    </p>
                    <div className="flex items-baseline gap-1 mt-0.5">
                      <span className="text-lg font-black font-mono text-slate-900">
                        ${Math.round(estimationSnapshot.demurrageRate).toLocaleString()}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">USD/{tPortal('día', lang)}</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5 truncate">
                      {`${estimationSnapshot.daysLaden > 0 ? `${estimationSnapshot.daysLaden.toFixed(1)} días` : '0.0 días'} ${tPortal('navegación', lang)} (${Math.round(estimationSnapshot.distLaden).toLocaleString()} NM)`}
                    </p>
                  </div>
                </div>

                {/* Alertas de Riesgo para el Cargador (3 bloques compactos) */}
                <div className="space-y-2 pt-1">
                  {/* 1. Exposición a Demoras */}
                  <div className={`p-2.5 rounded-lg border text-xs flex items-start gap-2.5 ${
                    estimationSnapshot.hasDemurrageRisk
                      ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                      : 'bg-slate-50/70 border-slate-200 text-slate-700'
                  }`}>
                    <i className={`fa-solid ${
                      estimationSnapshot.hasDemurrageRisk ? 'fa-triangle-exclamation text-rose-600' : 'fa-circle-check text-emerald-600'
                    } mt-0.5 shrink-0 text-xs`}></i>
                    <div className="flex-1 min-w-0">
                      <span className="font-bold block text-[11px] uppercase tracking-wider text-slate-800">
                        {tPortal('Exposición a Demoras en Puerto', lang)}
                      </span>
                      <p className="text-[11px] mt-0.5">
                        {estimationSnapshot.hasDemurrageRisk
                          ? `${tPortal('Alerta activa de congestión en terminal portuaria. Coste por día de demora', lang)}: $${Math.round(estimationSnapshot.demurrageRate).toLocaleString()} USD/día.`
                          : `${tPortal('Sin alertas críticas de congestión portuaria. Cláusula de demora estipulada en', lang)} $${Math.round(estimationSnapshot.demurrageRate).toLocaleString()} USD/día.`}
                      </p>
                    </div>
                  </div>

                  {/* 2. Aptitud en Terminales */}
                  <div className={`p-2.5 rounded-lg border text-xs flex items-start gap-2.5 ${
                    (estimationSnapshot.isDraftOversized || estimationSnapshot.cargoExceedsDwt)
                      ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                      : (estimationSnapshot.hasDraftRisk
                        ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                        : 'bg-slate-50/70 border-slate-200 text-slate-700')
                  }`}>
                    <i className={`fa-solid ${
                      (estimationSnapshot.isDraftOversized || estimationSnapshot.cargoExceedsDwt)
                        ? 'fa-circle-xmark text-rose-600'
                        : (estimationSnapshot.hasDraftRisk ? 'fa-triangle-exclamation text-amber-600' : 'fa-anchor text-blue-600')
                    } mt-0.5 shrink-0 text-xs`}></i>
                    <div className="flex-1 min-w-0">
                      <span className="font-bold block text-[11px] uppercase tracking-wider text-slate-800">
                        {tPortal('Aptitud en Terminales (Calado & Capacidad)', lang)}
                      </span>
                      <p className="text-[11px] mt-0.5">
                        {estimationSnapshot.isDraftOversized
                          ? `OVERSIZED: ${estimationSnapshot.draftRiskMessage || tPortal('Calado superior a cota admisible en terminal', lang)}.`
                          : (estimationSnapshot.cargoExceedsDwt
                            ? `${tPortal('Capacidad excedida: Volumen de carga', lang)} (${estimationSnapshot.cargoQty.toLocaleString()} MT) > DWT (${estimationSnapshot.dwt.toLocaleString()} DWT).`
                            : (estimationSnapshot.hasDraftRisk
                              ? (estimationSnapshot.draftRiskMessage || tPortal('Margen de calado ajustado en terminales portuarias.', lang))
                              : tPortal('Calados en POL y POD admisibles. Tonelaje compatible con terminales operativas.', lang)))}
                      </p>
                    </div>
                  </div>

                  {/* 3. Calendario & Clima */}
                  <div className={`p-2.5 rounded-lg border text-xs flex items-start gap-2.5 ${
                    estimationSnapshot.hasWeatherRisk
                      ? 'bg-amber-50/70 border-amber-200 text-amber-900'
                      : 'bg-slate-50/70 border-slate-200 text-slate-700'
                  }`}>
                    <i className={`fa-solid ${
                      estimationSnapshot.hasWeatherRisk ? 'fa-cloud-showers-heavy text-amber-600' : 'fa-calendar-days text-slate-600'
                    } mt-0.5 shrink-0 text-xs`}></i>
                    <div className="flex-1 min-w-0">
                      <span className="font-bold block text-[11px] uppercase tracking-wider text-slate-800">
                        {tPortal('Calendario Laycan & Clima en Navegación', lang)}
                      </span>
                      <p className="text-[11px] mt-0.5">
                        {`Ventana Laycan: ${estimationSnapshot.laydays ? estimationSnapshot.laydays : (estimationSnapshot.cancelling ? `Cancelling ${estimationSnapshot.cancelling}` : tPortal('Pendiente de fijar', lang))} · Colchón meteorológico: ${estimationSnapshot.marginDays > 0 ? `${estimationSnapshot.marginDays.toFixed(1)} ${tPortal('días estimados', lang)}` : `0.0 ${tPortal('días sin retraso meteorológico previsto', lang)}`}.`}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* ------------------------------------------------------------------- */}
        {/* 3. CONTENIDO PRINCIPAL POR PESTAÑAS                                 */}
        {/* ------------------------------------------------------------------- */}
        <div className="p-6 pb-32" style={{ paddingBottom: '8rem' }}>
        {/* =============================================================== */}
        {/* PESTAÑA 1: MIS CARGAS & RESPUESTAS                              */}
        {/* =============================================================== */}
        {activeTab === 'inquiries' && (
          <div className="w-full max-w-none px-4 lg:px-6 space-y-6 min-w-0" aria-label={tPortal('Mis Cargas & Respuestas', lang)}>
            {!selectedShipperInquiry ? (
              <>
                {/* 4 KPIs Resumen Compactos */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="bg-white px-4 py-3 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="text-xl">📦</span>
                    <div>
                      <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                        {tPortal('Cargas Publicadas', lang)}
                      </span>
                      <span className="text-lg font-black text-slate-900 leading-tight block">
                        {stats.total}
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] text-slate-400 hidden xl:inline font-medium">
                    {tPortal('Total histórico de requerimientos', lang)}
                  </span>
                </div>

                <div className="bg-white px-4 py-3 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="text-xl">⏳</span>
                    <div>
                      <span className="text-[10px] font-bold text-amber-700 uppercase tracking-wider block">
                        {tPortal('Esperando Oferta', lang)}
                      </span>
                      <span className="text-lg font-black text-amber-700 leading-tight block">
                        {stats.pending}
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] text-slate-400 hidden xl:inline font-medium">
                    {tPortal('Activas en la bandeja de armadores', lang)}
                  </span>
                </div>

                <div className="bg-white px-4 py-3 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="text-xl">🤝</span>
                    <div>
                      <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider block">
                        {tPortal('Cotizaciones Recibidas', lang)}
                      </span>
                      <span className="text-lg font-black text-emerald-700 leading-tight block">
                        {stats.quoted}
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] text-slate-400 hidden xl:inline font-medium">
                    {tPortal('Ofertas de flete remitidas por armadores', lang)}
                  </span>
                </div>

                <div className="bg-white px-4 py-3 rounded-xl border border-slate-200/90 shadow-2xs flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span className="text-xl">📜</span>
                    <div>
                      <span className="text-[10px] font-bold text-indigo-700 uppercase tracking-wider block">
                        {tPortal('Operaciones en Marcha', lang)}
                      </span>
                      <span className="text-lg font-black text-indigo-700 leading-tight block">
                        {activeOperationsCount}
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] text-slate-400 hidden xl:inline font-medium">
                    {tPortal('Fijadas, On Subs o con C/P emitida', lang)}
                  </span>
                </div>
              </div>

              {/* Filtros & Barra de Acciones */}
              <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs flex-wrap">
                  {[
                    { id: 'ALL', label: 'Todas', count: filterCounts.ALL, isPrimary: true },
                    { id: 'PENDING', label: 'Pendientes', count: filterCounts.PENDING, isPrimary: true },
                    { id: 'QUOTED', label: 'Cotizadas', count: filterCounts.QUOTED, isPrimary: true, hasDot: filterCounts.QUOTED > 0 || (filterUnreadCounts?.QUOTED || 0) > 0, dotColor: 'bg-blue-500' },
                    { id: 'COUNTER_OFFER', label: 'Contraoferta', count: filterCounts.COUNTER_OFFER },
                    { id: 'ACCEPTED_PENDING_OWNER', label: 'Oferta Aceptada', count: filterCounts.ACCEPTED_PENDING_OWNER },
                    { id: 'CONTACT_UNLOCKED', label: 'Contacto Abierto', count: filterCounts.CONTACT_UNLOCKED, isPrimary: true, hasDot: filterCounts.CONTACT_UNLOCKED > 0 || (filterUnreadCounts?.CONTACT_UNLOCKED || 0) > 0, dotColor: 'bg-emerald-500' },
                    { id: 'REJECTED', label: 'Rechazadas', count: filterCounts.REJECTED },
                  ].filter((filter) => filter.isPrimary || filter.count > 0 || inquiryFilter === filter.id).map((filter) => {
                    const isSelected = inquiryFilter === filter.id;
                    const unreadInFilter = filterUnreadCounts?.[filter.id] || 0;
                    return (
                      <button
                        key={filter.id}
                        type="button"
                        onClick={() => setInquiryFilter(filter.id)}
                        className={`px-3 py-1.5 rounded-lg font-bold transition flex items-center gap-1.5 cursor-pointer ${
                          isSelected
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {filter.hasDot && (
                          <span className={`w-1.5 h-1.5 rounded-full ${filter.dotColor} ${unreadInFilter > 0 ? 'animate-ping' : ''}`} />
                        )}
                        <span>{tPortal(filter.label, lang)}</span>
                        <span className={`text-[11px] font-mono px-1 rounded ${
                          isSelected ? 'bg-blue-700/60 text-white' : 'bg-slate-200/80 text-slate-600'
                        }`}>
                          ({filter.count})
                        </span>
                        {unreadInFilter > 0 && !isSelected && (
                          <span
                            data-solid-action="true"
                            style={{ color: '#ffffff', backgroundColor: '#e11d48' }}
                            className="sc-btn-solid-rose text-[9px] font-bold px-1 rounded-full !text-white"
                          >
                            +{unreadInFilter}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => loadPortalData()}
                    disabled={isLoading}
                    className="px-3 py-1.5 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 font-bold text-xs rounded-xl shadow-2xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <span className={isLoading ? 'animate-spin' : ''}>🔄</span>
                    <span>{tPortal('Actualizar', lang)}</span>
                  </button>
                </div>
              </div>

              {/* Listado de Cargas en Tabla Escaneable */}
              {displayedInquiries.length === 0 ? (
                <div className="bg-white border-2 border-dashed border-slate-200 rounded-2xl p-12 text-center text-slate-500">
                  <div className="text-3xl mb-2">📦</div>
                  <h3 className="text-sm font-bold text-slate-800">{tPortal('No hay cargas en esta bandeja', lang)}</h3>
                  <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                    {inquiryFilter === 'ALL'
                      ? tPortal('Aún no has publicado requerimientos de carga. Haz clic en "+ Publicar Nueva Carga" para emitir tu primera solicitud a la bolsa de armadores.', lang)
                      : `${tPortal('No se encontraron cargas con estado', lang)} "${inquiryFilter}".`}
                  </p>
                  {inquiryFilter === 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setIsNewCargoModalOpen(true)}
                      className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer"
                    >
                      + {tPortal('Publicar Carga Ahora', lang)}
                    </button>
                  )}
                </div>
              ) : (
                <div className="w-full bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden pb-12">
                  <div className="w-full overflow-x-auto">
                    <table className="w-full text-left text-xs text-slate-600 border-collapse">
                      <thead>
                        <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[10px]">
                          <th className="py-3.5 px-4">{tPortal('Ruta & Mercancía', lang)}</th>
                          <th className="py-3.5 px-4">{tPortal('Laycan & Condiciones', lang)}</th>
                          <th className="py-3.5 px-4">{tPortal('Verificación', lang)}</th>
                          <th className="py-3.5 px-4">{tPortal('Estado', lang)}</th>
                          <th className="py-3.5 px-4 text-right">{tPortal('Acción', lang)}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {displayedInquiries.map((inq) => {
                          const isUnread = unreadIds.has(inq.id);
                          const isQuoted = inq.status === 'QUOTED';
                          const isPending = inq.status === 'PENDING';
                          const isCounterOffer = inq.status === 'COUNTER_OFFER';
                          const isAcceptedPendingOwner = inq.status === 'ACCEPTED_PENDING_OWNER';
                          const isContactUnlocked = inq.status === 'CONTACT_UNLOCKED';
                          const isDeclined = inq.status === 'DECLINED';
                          const hasProof = inq.verificationStatus === 'PROOF_ATTACHED' || inq.verification_status === 'PROOF_ATTACHED' || inq.mandateProofName || inq.mandate_proof_name;

                          const statusBadgeLabel = isQuoted
                            ? tPortal('Cotizada', lang)
                            : isPending
                            ? tPortal('Pendiente', lang)
                            : isCounterOffer
                            ? tPortal('Contraoferta', lang)
                            : isAcceptedPendingOwner
                            ? tPortal('Oferta Aceptada', lang)
                            : isContactUnlocked
                            ? tPortal('Contacto Abierto', lang)
                            : isDeclined
                            ? tPortal('Descartada', lang)
                            : tPortal('Rechazada', lang);

                          const statusBadgeColor = isQuoted
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : isPending
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : isCounterOffer
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : isAcceptedPendingOwner
                            ? 'bg-purple-50 text-purple-700 border-purple-200'
                            : isContactUnlocked
                            ? '!bg-emerald-600 !text-white border-emerald-700 shadow-2xs'
                            : isDeclined
                            ? 'bg-slate-100 text-slate-700 border-slate-300'
                            : 'bg-rose-50 text-rose-700 border-rose-200';

                          return (
                            <tr
                              key={inq.id}
                              id={`shipper-inquiry-card-${inq.id}`}
                              onClick={() => {
                                setSelectedShipperInquiryId(inq.id);
                                if (isUnread) markInquirySeenHandler(inq.id);
                              }}
                              className={`hover:bg-blue-50/40 transition cursor-pointer ${
                                selectedShipperInquiryId === inq.id ? 'bg-blue-50/70' : isUnread ? 'bg-blue-50/20' : 'bg-white'
                              }`}
                            >
                              {/* 1. Ruta & Mercancía */}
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
                                </div>
                              </td>

                              {/* 2. Laycan & Condiciones */}
                              <td className="py-3 px-4">
                                <div className="text-slate-800 font-medium text-xs">
                                  <span className="font-mono text-[11px]">
                                    {formatLaycanRange(inq.laycanStart || inq.laycan_start, inq.laycanEnd || inq.laycan_end, lang)}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2">
                                  <span className="px-1.5 py-0.2 rounded bg-slate-100 font-mono font-bold text-slate-700 text-[10px]">
                                    {inq.freightTerms || 'FIOST'}
                                  </span>
                                  <span className="text-[10px]">
                                    POL {Number(inq.loadRateMtDay || 1500).toLocaleString()} MT/d · POD {Number(inq.dischargeRateMtDay || 2000).toLocaleString()} MT/d
                                  </span>
                                </div>
                              </td>

                              {/* 3. Verificación */}
                              <td className="py-3 px-4">
                                {hasProof ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    <span>🛡️</span>
                                    <span>{tPortal('Prueba Adjunta', lang)}</span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                    <span>⚠️</span>
                                    <span>{tPortal('Sin prueba', lang)}</span>
                                  </span>
                                )}
                              </td>

                              {/* 4. Estado */}
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-1.5">
                                  {isUnread && (
                                    <span
                                      title={tPortal('Novedad sin leer', lang)}
                                      className="w-2 h-2 rounded-full bg-rose-600 shrink-0 animate-ping"
                                    />
                                  )}
                                  <span
                                    data-solid-action={isContactUnlocked ? "true" : undefined}
                                    style={isContactUnlocked ? { color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' } : {}}
                                    className={`inline-block px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${isContactUnlocked ? 'sc-btn-solid-emerald !bg-emerald-600 !text-white border-emerald-700 shadow-2xs' : statusBadgeColor}`}
                                  >
                                    <span style={isContactUnlocked ? { color: '#ffffff' } : {}} className={isContactUnlocked ? '!text-white' : ''}>
                                      {statusBadgeLabel}
                                    </span>
                                  </span>
                                </div>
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
                                      setSelectedShipperInquiryId(inq.id);
                                      if (isUnread) markInquirySeenHandler(inq.id);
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
            </>
          ) : (
            (() => {
              const inq = selectedShipperInquiry;
              const currentWf = inquiryWorkflowsMap[inq.id] || null;
              const isFixed = inq.status === 'FIXED' || currentWf?.workflow_stage === 'FIXED' || currentWf?.workflow_stage === 'CP_FINAL_ISSUED';
              const isOnSubs = inq.status === 'ON_SUBS' || currentWf?.workflow_stage === 'ON_SUBS';
              const isContactUnlocked = inq.status === 'CONTACT_UNLOCKED';
              const isQuoted = inq.status === 'QUOTED';
              const isPending = inq.status === 'PENDING';
              const isCounterOffer = inq.status === 'COUNTER_OFFER';
              const isAcceptedPendingOwner = inq.status === 'ACCEPTED_PENDING_OWNER';
              const isDeclined = inq.status === 'DECLINED';
              const isRejected = inq.status === 'REJECTED';
              const isUnread = unreadIds.has(inq.id);
              const resp = inq.ownerResponse || null;
              const offers = inq.offers || (resp?.quoteFreightUsd ? [resp] : []);
              const mp = inq.mandateProof || inq.mandate_proof || buildSanitizedMandateProof({
                cargoMandate: inq,
                viewerRole: 'SHIPPER',
                workflowStage: currentWf?.workflow_stage || inq.status,
                routeScope: inq,
              });
              const chk = buildNegotiationChecklist({
                role: 'SHIPPER',
                inquiry: inq,
                workflow: currentWf,
                mandateProof: mp,
              });

              const statusBadgeLabel = isFixed
                ? 'FIXED · OPERACIÓN CERRADA'
                : isOnSubs
                ? 'ON SUBS'
                : isQuoted
                ? tPortal('Cotizadas', lang).toUpperCase()
                : isPending
                ? tPortal('Pendientes', lang).toUpperCase()
                : isCounterOffer
                ? tPortal('Contraoferta', lang).toUpperCase()
                : isAcceptedPendingOwner
                ? tPortal('Oferta Aceptada', lang).toUpperCase()
                : isContactUnlocked
                ? tPortal('Contacto Abierto', lang).toUpperCase()
                : isDeclined
                ? tPortal('Descartada', lang).toUpperCase()
                : tPortal('Rechazadas', lang).toUpperCase();

              const statusBadgeColor = isFixed
                ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                : isOnSubs
                ? 'bg-indigo-100 text-indigo-800 border-indigo-300'
                : isQuoted
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : isPending
                ? 'bg-amber-50 text-amber-700 border-amber-200'
                : isCounterOffer
                ? 'bg-blue-50 text-blue-700 border-blue-200'
                : isAcceptedPendingOwner
                ? 'bg-purple-50 text-purple-700 border-purple-200'
                : isContactUnlocked
                ? '!bg-emerald-600 !text-white border-emerald-700 shadow-2xs'
                : isDeclined
                ? 'bg-slate-100 text-slate-700 border-slate-300'
                : 'bg-rose-50 text-rose-700 border-rose-200';

              return (
                <div className="relative w-full min-h-full min-w-0 overflow-x-hidden px-4 md:px-6 py-4">
                  {/* Panel de Detalle en Flujo dentro del Workspace */}
                  <div className="w-full bg-white rounded-2xl shadow-xl border border-slate-200 flex flex-col overflow-hidden">
                    {/* Cabecera Fija Siempre Visible */}
                      <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/90 flex flex-wrap items-center justify-between gap-4 shrink-0">
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            type="button"
                            onClick={() => setSelectedShipperInquiryId(null)}
                            className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition cursor-pointer flex items-center gap-1.5 shadow-2xs whitespace-nowrap shrink-0"
                            title={tPortal('Volver a la lista', lang)}
                          >
                            <span>←</span>
                            <span>{tPortal('Volver a la lista', lang)}</span>
                          </button>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <h3 className="text-base font-black text-slate-900 truncate">{inq.cargoProduct}</h3>
                              {isUnread && (
                                <span
                                  data-solid-action="true"
                                  style={{ color: '#ffffff', backgroundColor: '#e11d48', borderColor: '#be123c' }}
                                  className="sc-btn-solid-rose px-2 py-0.5 rounded-md text-[10px] font-extrabold !text-white uppercase tracking-wider shadow-2xs flex items-center gap-1 animate-pulse shrink-0"
                                >
                                  <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping"></span>
                                  <span className="!text-white" style={{ color: '#ffffff' }}>
                                    {(inq.status === 'PENDING' && !inq.ownerResponse?.quoteFreightUsd) ? (lang === 'en' ? 'NEW' : 'NUEVO') : (lang === 'en' ? 'UPDATED' : 'ACTUALIZADO')}
                                  </span>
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
                            data-solid-action={isContactUnlocked ? "true" : undefined}
                            style={isContactUnlocked ? { color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' } : {}}
                            className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${isContactUnlocked ? 'sc-btn-solid-emerald !bg-emerald-600 !text-white border-emerald-700 shadow-2xs' : statusBadgeColor} ${isContactUnlocked ? '!text-white' : ''}`}
                          >
                            <span style={isContactUnlocked ? { color: '#ffffff' } : {}} className={isContactUnlocked ? '!text-white' : ''}>
                              {statusBadgeLabel}
                            </span>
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
                            onClick={() => setPostFixtureCargo(inq)}
                            className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-300 font-bold text-xs transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                            title={tPortal('📋 Post-Fixture · NOR/SOF', lang)}
                          >
                            <span>📋</span>
                            <span>{tPortal('Post-Fixture · NOR/SOF', lang)}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setSelectedShipperInquiryId(null)}
                            className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition cursor-pointer flex items-center gap-1 shadow-2xs"
                            title={tPortal('Cerrar', lang)}
                          >
                            <span>✕</span>
                            <span>{tPortal('Cerrar', lang)}</span>
                          </button>
                        </div>
                      </div>

                      {/* Cuerpo en Detalle Compacto: Acordeón + 3 Pestañas */}
                      <div className="p-6 space-y-5">
                        {/* Checklist de Estado del Expediente Comercial (Cargador / Fletador) - Acordeón Colapsado por Defecto */}
                        {(() => {
                          const stepNumber = chk?.currentStepNumber || (isFixed ? 6 : (isOnSubs ? 4 : (isQuoted ? 2 : 1)));
                          const stepLabel = `Paso ${stepNumber}/6`;
                          const stageLabel = chk?.currentStageLabel || (
                            isFixed ? 'FIXED · Operación Cerrada' :
                            isOnSubs ? 'On Subs' :
                            isAcceptedPendingOwner ? 'Oferta Aceptada por Cargador' :
                            isCounterOffer ? 'Contraoferta' :
                            isContactUnlocked ? 'Contacto Abierto' :
                            isQuoted ? 'Con Ofertas' :
                            isPending ? 'Pendiente de Cotización' : inq.status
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
                                  onClick={() => setIsChartererChecklistExpanded(!isChartererChecklistExpanded)}
                                  className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer transition px-2.5 py-1 rounded-lg hover:bg-blue-50"
                                >
                                  <span>{isChartererChecklistExpanded ? 'Ocultar progreso ▲' : 'Ver progreso completo ▼'}</span>
                                </button>
                              </div>
                              {isChartererChecklistExpanded && (
                                <div className="p-4 border-t border-slate-200 bg-slate-50/70">
                                  <NegotiationStatusChecklist
                                    role="SHIPPER"
                                    inquiry={inq}
                                    workflow={currentWf}
                                    mandateProof={mp}
                                    onDownloadMandate={
                                      inq.mandate_proof_data || inq.mandateProofData
                                        ? () => {
                                            const dataUrl = inq.mandate_proof_data || inq.mandateProofData;
                                            const a = document.createElement('a');
                                            a.href = dataUrl;
                                            a.download = inq.mandate_proof_name || inq.mandateProofName || 'Mandato_Carga.pdf';
                                            document.body.appendChild(a);
                                            a.click();
                                            document.body.removeChild(a);
                                          }
                                        : null
                                    }
                                  />
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* 3 pestañas clicables con estilo unificado de alto contraste */}
                        <div className="flex items-center gap-2 border-b border-slate-200 pb-3 flex-wrap">
                          {[
                            { id: 'cargo', label: tPortal('1. Datos & Mandato', lang), icon: '📦' },
                            {
                              id: 'offers',
                              label: tPortal('2. Ofertas & Contacto', lang),
                              icon: '🤝',
                              badge: isContactUnlocked ? 'NDA' : (isQuoted ? '1 Oferta' : (isCounterOffer ? 'Target' : null)),
                              count: isQuoted ? 1 : null,
                            },
                            {
                              id: 'recap_cp',
                              label: tPortal('3. Recap & Charter Party', lang),
                              icon: '📜',
                              badge: isFixed ? 'FIXED' : (isOnSubs ? 'ON SUBS' : (currentWf ? currentWf.workflow_stage : null)),
                            },
                          ].map((tab) => {
                            const active = chartererCargoActiveTab === tab.id;
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setChartererCargoActiveTab(tab.id)}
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

                        {/* =============================================================== */}
                        {/* PESTAÑA 1: 1. DATOS & MANDATO                                    */}
                        {/* =============================================================== */}
                        {chartererCargoActiveTab === 'cargo' && (
                          <div className="space-y-5">
                            {/* BLOQUE 1: Datos de Carga & Prueba Documental */}
                            <div className="space-y-3">
                              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                                <h4 className="text-xs font-black uppercase text-slate-800 tracking-wider flex items-center gap-1.5">
                                  <span>📦</span>
                                  <span>{tPortal('1. Datos de Carga & Prueba Documental', lang)}</span>
                                </h4>
                              </div>

                              {/* Barra de Verificación de Carga Activa y Mandato */}
                              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200/80 text-xs">
                                <div className="flex items-center gap-2">
                                  {(inq.verificationStatus === 'PROOF_ATTACHED' || inq.verification_status === 'PROOF_ATTACHED' || inq.mandateProofName || inq.mandate_proof_name) ? (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-300">
                                      <span>🛡️</span>
                                      <span>{tPortal('Carga Activa · Prueba Adjunta', lang)}</span>
                                    </span>
                                  ) : (
                                    <div className="flex items-center gap-1.5">
                                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-300">
                                        <span>⚠️</span>
                                        <span>{tPortal('Sin verificar · Riesgo de bloqueo', lang)}</span>
                                      </span>
                                      <button
                                        type="button"
                                        data-allow-charterer-60="true"
                                        onClick={() => handleTriggerAttachProof(inq.id)}
                                        className="px-2 py-1 rounded-lg text-[10px] font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-2xs transition flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                      >
                                        <span>📎</span>
                                        <span>{tPortal('Adjuntar prueba', lang)}</span>
                                      </button>
                                    </div>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  data-allow-charterer-60="true"
                                  onClick={() => handleToggleActiveCargo(inq)}
                                  title={inq.isActiveCargo !== false ? (lang === 'en' ? 'Firm active cargo. Click to pause or toggle status.' : 'Carga activa en firme. Haz clic para pausar o alternar estado.') : (lang === 'en' ? 'Inactive / paused cargo. Click to reactivate.' : 'Carga inactiva / pausada. Haz clic para reactivar.')}
                                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1.5 transition border cursor-pointer whitespace-nowrap ${
                                    inq.isActiveCargo !== false
                                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                                      : 'bg-slate-100 text-slate-600 border-slate-300 hover:bg-slate-200'
                                  }`}
                                >
                                  <span className={`w-2 h-2 rounded-full ${inq.isActiveCargo !== false ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`}></span>
                                  <span>{inq.isActiveCargo !== false ? tPortal('Carga Activa', lang) : tPortal('Carga Inactiva', lang)}</span>
                                </button>
                              </div>

                              {/* Parámetros Operativos */}
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                                  <span className="block text-[10px] font-bold text-slate-500 uppercase">
                                    {tPortal('Mercancía & Volumen', lang)}
                                  </span>
                                  <span className="block text-blue-600 font-mono font-bold mt-1 text-base">
                                    {Number(inq.cargoQtyMt).toLocaleString()} MT
                                  </span>
                                  <span className="block text-slate-700 font-semibold mt-0.5 text-xs">
                                    {inq.cargoProduct}
                                  </span>
                                </div>

                                <div className="bg-slate-50 p-3 rounded-xl border border-slate-200/80">
                                  <span className="block text-[10px] font-bold text-slate-500 uppercase">
                                    {tPortal('Ruta POL ➔ POD', lang)}
                                  </span>
                                  <span className="block text-slate-900 font-bold mt-1 text-sm truncate">
                                    {inq.polName}
                                  </span>
                                  <span className="block text-slate-600 mt-0.5 text-xs truncate">
                                    ➔ {inq.podName}
                                  </span>
                                </div>
                              </div>

                              <div className="bg-white p-3 rounded-xl border border-slate-200 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
                                <span>
                                  {inq.isBrokerOffer ? (
                                    <span><strong>{lang === 'en' ? 'Source:' : 'Origen:'}</strong> {inq.ownerName || 'Bróker Verificado'}</span>
                                  ) : (
                                    <span><strong>{lang === 'en' ? 'Shipowner:' : 'Armador:'}</strong> {inq.ownerName}</span>
                                  )}
                                </span>
                                <span>
                                  <strong>{tPortal('Laycan:', lang)}</strong> {formatLaycanRange(inq.laycanStart || inq.laycan_start, inq.laycanEnd || inq.laycan_end, lang)}
                                </span>
                              </div>

                              {/* Condiciones Operativas y de Plancha */}
                              <div className="bg-slate-50 px-3.5 py-2.5 rounded-xl border border-slate-200/80 text-[11px] text-slate-700 flex flex-wrap items-center justify-between gap-2">
                                <span className="font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded border border-blue-200 font-mono">
                                  {inq.freightTerms || 'FIOST'}
                                </span>
                                <span className="text-slate-600">
                                  <strong>POL:</strong> {Number(inq.loadRateMtDay || 1500).toLocaleString()} MT/d <span className="font-semibold text-slate-800">{inq.loadLaytimeTerms || 'SHINC'}</span>
                                </span>
                                <span className="text-slate-600">
                                  <strong>POD:</strong> {Number(inq.dischargeRateMtDay || 2000).toLocaleString()} MT/d <span className="font-semibold text-slate-800">{inq.dischargeLaytimeTerms || 'SHINC'}</span>
                                </span>
                              </div>
                            </div>

                            {/* BLOQUE 3: Seguimiento */}
                            <div className="space-y-3">
                              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                                <h4 className="text-xs font-black uppercase text-slate-800 tracking-wider flex items-center gap-1.5">
                                  <span>📋</span>
                                  <span>{tPortal('3. Seguimiento', lang)}</span>
                                </h4>
                              </div>

                              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs space-y-3">
                                <div className="flex items-center justify-between text-slate-600 text-[11px]">
                                  <span>{tPortal('Publicada:', lang)} <strong>{new Date(inq.createdAt).toLocaleDateString()}</strong></span>
                                  <span className="font-mono text-slate-400">ID: {inq.id.slice(0, 12)}</span>
                                </div>

                                <div className="flex items-center justify-between pt-2 border-t border-slate-200/80">
                                  {isUnread && (
                                    <button
                                      type="button"
                                      onClick={() => markInquirySeenHandler(inq.id)}
                                      className="px-2.5 py-1 rounded-lg text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition cursor-pointer"
                                    >
                                      ✓ {lang === 'en' ? 'Mark read' : 'Marcar visto'}
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedShipperInquiryId(null);
                                      setActiveTab('recaps');
                                    }}
                                    className="ml-auto px-2.5 py-1 rounded-lg text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 transition cursor-pointer flex items-center gap-1"
                                  >
                                    <span>📜</span>
                                    <span>{tPortal('Ver en Historial de Recaps', lang)} ➔</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        )}

                        {/* =============================================================== */}
                        {/* PESTAÑA 2: 2. OFERTAS & CONTACTO                                 */}
                        {/* =============================================================== */}
                        {chartererCargoActiveTab === 'offers' && (
                          <div className="space-y-4">
                            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                              <h4 className="text-xs font-black uppercase text-slate-800 tracking-wider flex items-center gap-1.5">
                                <span>🤝</span>
                                <span>{tPortal('2. Respuestas / Contacto Directo', lang)}</span>
                              </h4>
                            </div>

                            {/* Renderizar según estado comercial */}
                            {isQuoted && resp ? (
                              <div className="bg-emerald-50/90 border border-emerald-200 rounded-xl p-4 text-xs space-y-3">
                                <div className="flex items-center justify-between">
                                  <span className="font-bold text-emerald-950 flex items-center gap-1.5 text-[11px]">
                                    {inq.isBrokerOffer ? (
                                      <span>🤝 {tPortal('Oferta Ciega de Bróker Verificado', lang)}:</span>
                                    ) : (
                                      <span>🤝 {tPortal('Oferta Formal del Armador', lang)}:</span>
                                    )}
                                  </span>
                                  <span className="font-mono font-bold text-emerald-800 bg-white px-2.5 py-1 rounded-lg border border-emerald-300 text-xs shadow-2xs">
                                    {resp.quoteFreightUsd
                                      ? (() => {
                                          const val = Number(resp.quoteFreightUsd);
                                          const formatted = Number.isFinite(val)
                                            ? val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                                            : resp.quoteFreightUsd;
                                          const basis = String(resp.rateBasis || resp.rate_basis || inq.rateBasis || inq.rate_basis || '').toUpperCase();
                                          const unit = basis.includes('LUMP') ? 'USD (Lumpsum)' : 'USD/MT';
                                          return `$${formatted} ${unit}`;
                                        })()
                                      : (lang === 'en' ? 'Firm quotation registered' : 'Cotización en firme registrada')}
                                  </span>
                                </div>
                                {resp.notes && (
                                  <p className="text-[11px] text-emerald-800 bg-white/70 p-2.5 rounded-lg border border-emerald-100">
                                    <strong>{tPortal('Condiciones:', lang)}</strong> {resp.notes}
                                  </p>
                                )}
                                <div className="text-[10px] text-emerald-700/80 flex justify-between">
                                  <span>{tPortal('Buque asignado:', lang)} {inq.vesselSummary?.dwtRangeLabel || 'Mini-Bulker / Handysize'}</span>
                                  {resp.decidedAt && (
                                    <span>{tPortal('Cotizado:', lang)} {new Date(resp.decidedAt).toLocaleDateString()}</span>
                                  )}
                                </div>

                                {/* 3 Botones de Cierre Comercial en QUOTED */}
                                <div className="pt-2.5 border-t border-emerald-200/80 flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleAcceptQuote(inq)}
                                    disabled={actionInProgressId === inq.id}
                                    data-solid-action="true"
                                    style={{ color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' }}
                                    className="sc-btn-solid-emerald flex-1 min-w-[150px] px-3 py-1.5 rounded-lg text-[11px] font-bold !bg-emerald-600 hover:!bg-emerald-700 !text-white shadow-2xs transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <span className="!text-white" style={{ color: '#ffffff' }}>{tPortal('Aceptar oferta y solicitar contacto', lang)}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleOpenCounterOffer(inq)}
                                    disabled={actionInProgressId === inq.id}
                                    data-solid-action="true"
                                    style={{ color: '#ffffff', backgroundColor: '#2563eb', borderColor: '#1d4ed8' }}
                                    className="sc-btn-solid-blue px-3 py-1.5 rounded-lg text-[11px] font-bold !bg-blue-600 hover:!bg-blue-700 !text-white shadow-2xs transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <span className="!text-white" style={{ color: '#ffffff' }}>{tPortal('Enviar contraoferta', lang)}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeclineQuote(inq)}
                                    disabled={actionInProgressId === inq.id}
                                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white hover:bg-rose-50 text-rose-700 border border-rose-300 transition flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                  >
                                    <span>✕</span>
                                    <span>{tPortal('Descartar oferta', lang)}</span>
                                  </button>
                                </div>

                                {/* Mini-formulario inline de contraoferta */}
                                {activeCounterOfferInquiryId === inq.id && (
                                  <div className="p-3 bg-white border border-blue-200 rounded-xl shadow-xs space-y-2">
                                    <div className="text-[11px] font-bold text-blue-900 flex items-center gap-1.5">
                                      <span>💬</span>
                                      <span>{tPortal('Proponer Flete Target / Contraoferta', lang)}</span>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                      <div>
                                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                                          {tPortal('Flete target (USD/MT)', lang)} *
                                        </label>
                                        <input
                                          type="number"
                                          step="0.01"
                                          min="0.1"
                                          value={counterOfferRate}
                                          onChange={(e) => setCounterOfferRate(e.target.value)}
                                          placeholder="ej. 32.50"
                                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono font-bold"
                                        />
                                      </div>
                                      <div>
                                        <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                                          {tPortal('Condiciones / Laycan / Notas', lang)}
                                        </label>
                                        <input
                                          type="text"
                                          maxLength={500}
                                          value={counterOfferNotes}
                                          onChange={(e) => setCounterOfferNotes(e.target.value)}
                                          placeholder="ej. Laycan 22-26 dic, 2.500 MT/d POL..."
                                          className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-blue-500"
                                        />
                                      </div>
                                    </div>
                                    <div className="flex items-center justify-end gap-2 pt-1">
                                      <button
                                        type="button"
                                        onClick={() => setActiveCounterOfferInquiryId(null)}
                                        className="px-2.5 py-1 text-xs text-slate-600 hover:text-slate-800 rounded-lg cursor-pointer"
                                      >
                                        {tPortal('Cancelar', lang)}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleSendCounterOffer(inq)}
                                        disabled={actionInProgressId === inq.id}
                                        data-solid-action="true"
                                        style={{ color: '#ffffff', backgroundColor: '#2563eb', borderColor: '#1d4ed8' }}
                                        className="sc-btn-solid-blue px-3 py-1 !bg-blue-600 hover:!bg-blue-700 !text-white text-xs font-bold rounded-lg shadow-2xs transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                      >
                                        <span className="!text-white" style={{ color: '#ffffff' }}>
                                          {actionInProgressId === inq.id ? tPortal('Enviando...', lang) : tPortal('Enviar Contraoferta', lang)}
                                        </span>
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            ) : isAcceptedPendingOwner ? (
                              <div className="bg-amber-50/90 border border-amber-300 rounded-xl p-3.5 text-xs text-amber-900">
                                <div className="flex items-center gap-2">
                                  <span className="text-base">⏳</span>
                                  <div>
                                    <span className="font-bold block text-[11px]">
                                      {inq.isBrokerOffer
                                        ? tPortal('Oferta aceptada · Pendiente de confirmación del bróker para desbloquear contacto directo', lang)
                                        : tPortal('Oferta aceptada · Pendiente de confirmación del armador para desbloquear contacto directo', lang)}
                                    </span>
                                    <span className="text-[10px] text-amber-700 block mt-0.5">
                                      {inq.isBrokerOffer
                                        ? (lang === 'en' ? 'Subject to Recap / Stem · Direct contact details will appear here as soon as the broker confirms and identifies.' : 'Operación sujeta a Recap / Stem · Los datos de contacto directo aparecerán aquí tan pronto el bróker confirme e identifique.')
                                        : (lang === 'en' ? 'Subject to Recap / Stem · Direct contact details will appear here as soon as the shipowner approves.' : 'Operación sujeta a Recap / Stem · Los datos de contacto directo aparecerán aquí tan pronto el armador confirme.')}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            ) : isCounterOffer ? (
                              <div className="bg-blue-50/90 border border-blue-200 rounded-xl p-3.5 text-xs text-blue-900">
                                <div className="flex items-center justify-between mb-1">
                                  <span className="font-bold text-[11px] flex items-center gap-1.5">
                                    <span>💬</span>
                                    <span>{tPortal('Contraoferta enviada · Esperando respuesta del armador', lang)}</span>
                                  </span>
                                  {inq.counterOfferRate && (
                                    <span className="font-mono font-bold text-blue-700 bg-white px-2 py-0.5 rounded border border-blue-300 shadow-2xs">
                                      Target: ${Number(inq.counterOfferRate).toLocaleString()} USD/MT
                                    </span>
                                  )}
                                </div>
                                {inq.counterOfferNotes && (
                                  <p className="text-[10px] text-blue-800 bg-white/70 p-1.5 rounded-lg border border-blue-100 mt-1">
                                    <strong>{tPortal('Notas:', lang)}</strong> {inq.counterOfferNotes}
                                  </p>
                                )}
                              </div>
                            ) : isContactUnlocked ? (
                              <div className="bg-emerald-50 border-2 border-emerald-400 rounded-xl p-4 text-xs text-emerald-950 shadow-xs space-y-3">
                                <div className="flex items-center justify-between pb-2 border-b border-emerald-200">
                                  <span className="font-extrabold text-[12px] flex items-center gap-1.5 text-emerald-900">
                                    <span>🔓</span>
                                    <span>
                                      {inq.isBrokerOffer
                                        ? tPortal('Contacto Directo del Bróker', lang)
                                        : tPortal('Contacto Directo del Armador', lang)}
                                    </span>
                                  </span>
                                  <span
                                    data-solid-action="true"
                                    style={{ color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' }}
                                    className="sc-btn-solid-emerald px-2 py-0.5 rounded-full text-[10px] font-bold !bg-emerald-600 !text-white uppercase tracking-wider"
                                  >
                                    <span className="!text-white" style={{ color: '#ffffff' }}>
                                      {inq.isBrokerOffer
                                        ? tPortal('CONFIRMADO POR BRÓKER', lang)
                                        : tPortal('Confirmado por Armador', lang)}
                                    </span>
                                  </span>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                                  <div>
                                    <span className="block text-[10px] font-bold text-emerald-800/80 uppercase">
                                      {inq.isBrokerOffer
                                        ? tPortal('BRÓKER / MESA VERIFICADA', lang)
                                        : tPortal('Naviera / Armador', lang)}:
                                    </span>
                                    <strong className="text-slate-900">{inq.ownerContactSnapshot?.companyName || inq.ownerName}</strong>
                                  </div>
                                  <div>
                                    <span className="block text-[10px] font-bold text-emerald-800/80 uppercase">{tPortal('Contacto Operativo', lang)}:</span>
                                    <strong className="text-slate-900">
                                      {inq.isBrokerOffer
                                        ? (inq.ownerContactSnapshot?.contactName || tPortal('Mesa de Operaciones Verificada', lang))
                                        : (inq.ownerContactSnapshot?.contactName || tPortal('Pendiente de asignar', lang))}
                                    </strong>
                                  </div>
                                  <div>
                                    <span className="block text-[10px] font-bold text-emerald-800/80 uppercase">{tPortal('Email Directo', lang)}:</span>
                                    {inq.ownerContactSnapshot?.email ? (
                                      <a href={`mailto:${inq.ownerContactSnapshot.email}`} className="text-blue-600 underline font-mono font-bold">
                                        {inq.ownerContactSnapshot.email}
                                      </a>
                                    ) : (
                                      <span className="text-slate-500 font-mono">
                                        {inq.isBrokerOffer ? tPortal('Pendiente de confirmar por email', lang) : tPortal('Pendiente de asignar', lang)}
                                      </span>
                                    )}
                                  </div>
                                  <div>
                                    <span className="block text-[10px] font-bold text-emerald-800/80 uppercase">{tPortal('Teléfono', lang)}:</span>
                                    {inq.ownerContactSnapshot?.phone ? (
                                      <a href={`tel:${inq.ownerContactSnapshot.phone}`} className="text-slate-800 font-mono font-bold">
                                        {inq.ownerContactSnapshot.phone}
                                      </a>
                                    ) : (
                                      <span className="text-slate-500 font-mono">
                                        {inq.isBrokerOffer ? tPortal('Pendiente de confirmar por email', lang) : tPortal('Pendiente de asignar', lang)}
                                      </span>
                                    )}
                                  </div>
                                  <div className="col-span-1 sm:col-span-2">
                                    <span className="block text-[10px] font-bold text-emerald-800/80 uppercase">{tPortal('Buque / Referencia', lang)}:</span>
                                    <span className="font-mono text-slate-800 font-bold">
                                      {inq.isBrokerOffer
                                        ? (inq.ownerContactSnapshot?.vesselName || inq.vesselSummary?.vesselName || 'M/V TBN (Pendiente de nominación final por el bróker)')
                                        : (inq.ownerContactSnapshot?.vesselName || inq.vesselSummary?.vesselName || inq.vesselSummary?.dwtRangeLabel || 'Buque Comercial')}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex flex-col gap-2 pt-2 border-t border-emerald-200 w-full">
                                  {inq.isBrokerOffer ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenChartererDetailsModal(inq)}
                                        data-solid-action="true"
                                        data-plan-gate-exempt="true"
                                        data-allow-charterer-60="true"
                                        style={{ width: '100%', color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857', whiteSpace: 'nowrap' }}
                                        className="sc-btn-solid-emerald w-full px-4 py-2.5 rounded-xl text-xs font-black !bg-emerald-600 hover:!bg-emerald-700 !text-white shadow-xs transition flex items-center justify-center gap-2 cursor-pointer text-center"
                                        title="Contactar Bróker / Enviar Detalles de Carga"
                                      >
                                        <i className="fa-solid fa-file-signature text-xs"></i>
                                        <span className="!text-white" style={{ color: '#ffffff' }}>
                                          {tPortal('Contactar Bróker / Enviar Detalles de Carga', lang)}
                                        </span>
                                      </button>

                                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full">
                                        <a
                                          href={`mailto:${inq.ownerContactSnapshot?.email || ''}?subject=${encodeURIComponent(`[SeaCharter Core PRO] Detalles de Carga y C/P - ${inq.polName} / ${inq.podName} - ${inq.cargoQtyMt} MT`)}&body=${encodeURIComponent(buildBrokerCargoDetailsEmailText(inq))}`}
                                          className="w-full px-3 py-2 rounded-xl text-xs font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 transition flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shadow-2xs text-center"
                                          title={tPortal('Enviar también copia por Email', lang)}
                                        >
                                          <i className="fa-regular fa-envelope text-slate-500"></i>
                                          <span>{tPortal('Enviar también copia por Email', lang)}</span>
                                        </a>

                                        <button
                                          type="button"
                                          onClick={() => handleCopyRecap(inq)}
                                          className="w-full px-3 py-2 rounded-xl text-xs font-bold bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap text-center"
                                        >
                                          {copiedRecapId === inq.id && <span>✓</span>}
                                          <span>
                                            {copiedRecapId === inq.id
                                              ? tPortal('✓ Copiado', lang)
                                              : tPortal('Copiar Detalles de Carga', lang)}
                                          </span>
                                        </button>
                                      </div>
                                    </>
                                  ) : (
                                    (() => {
                                      const isRecapIssuedByOwner = Boolean(
                                        isFixed ||
                                        isOnSubs ||
                                        (currentWf && [
                                          'OWNER_RECAP_PROPOSED',
                                          'SENT_TO_CHARTERER',
                                          'RECAP_SENT_TO_CHARTERER',
                                          'FINAL_RECAP_SENT_TO_CHARTERER',
                                          'RECAP_ACCEPTED_BY_CHARTERER',
                                          'CP_DRAFT_READY',
                                          'CP_DRAFT_GENERATED',
                                          'CP_SENT_FOR_VERIFICATION',
                                          'CP_FINAL_ISSUED'
                                        ].includes(currentWf.workflow_stage)) ||
                                        Boolean(currentWf?.recap_text) ||
                                        Boolean(currentWf?.owner_proposal_json) ||
                                        Boolean(currentWf?.owner_recap_submitted_at) ||
                                        Boolean(inq.recapText || inq.recap_text)
                                      );

                                      return (
                                        <div className="space-y-2 w-full">
                                          <button
                                            type="button"
                                            onClick={() => setChartererCargoActiveTab('recap_cp')}
                                            data-solid-action="true"
                                            style={{
                                              color: '#ffffff',
                                              backgroundColor: isRecapIssuedByOwner ? '#059669' : '#4338ca',
                                              borderColor: isRecapIssuedByOwner ? '#047857' : '#3730a3',
                                            }}
                                            className={`w-full py-2 px-3 rounded-xl font-black text-xs transition shadow-xs flex items-center justify-center gap-1.5 cursor-pointer text-center ${
                                              isRecapIssuedByOwner
                                                ? 'sc-btn-solid-emerald !bg-emerald-600 hover:!bg-emerald-700 !text-white'
                                                : 'sc-btn-solid-indigo !bg-indigo-700 hover:!bg-indigo-800 !text-white'
                                            }`}
                                          >
                                            <i className={`fa-solid ${isRecapIssuedByOwner ? 'fa-file-signature' : 'fa-arrow-right'} text-xs`}></i>
                                            <span className="!text-white" style={{ color: '#ffffff' }}>
                                              {isRecapIssuedByOwner
                                                ? tPortal('Revisar y Confirmar Fixture Recap →', lang)
                                                : tPortal('Ver estado en Recap & Charter Party →', lang)}
                                            </span>
                                          </button>

                                          {!isRecapIssuedByOwner && (
                                            <p className="text-[10px] text-slate-500 italic px-1 leading-normal">
                                              {tPortal('El Armador emitirá el Fixture Recap oficial desde su portal; podrás revisarlo y confirmarlo en la pestaña 3. Recap & Charter Party.', lang)}
                                            </p>
                                          )}

                                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                            <a
                                              href={`mailto:${inq.ownerContactSnapshot?.email || ''}?subject=${encodeURIComponent(`[SeaCharter Core PRO] ${inq.polName || ''} / ${inq.podName || ''} - ${inq.cargoQtyMt || ''} MT`)}`}
                                              className="flex-1 min-w-[120px] px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap text-center"
                                              title={tPortal('Escribir email', lang)}
                                            >
                                              <i className="fa-regular fa-envelope text-slate-500"></i>
                                              <span>{tPortal('Escribir email', lang)}</span>
                                            </a>

                                            <button
                                              type="button"
                                              onClick={() => handleCopyRecap(inq)}
                                              className="flex-1 min-w-[120px] px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 transition flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs whitespace-nowrap"
                                            >
                                              {copiedRecapId === inq.id && <span>✓</span>}
                                              <span>
                                                {copiedRecapId === inq.id
                                                  ? tPortal('✓ Copiado', lang)
                                                  : tPortal('Copiar resumen', lang)}
                                              </span>
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })()
                                  )}
                                </div>
                              </div>
                            ) : isDeclined ? (
                              <div className="bg-slate-100 border border-slate-300 rounded-xl p-3.5 text-xs text-slate-700">
                                <span className="font-bold block text-[11px]">
                                  {tPortal('✕ Oferta descartada por el cargador', lang)}
                                </span>
                                <span className="text-[10px] text-slate-500 mt-0.5 block">
                                  {lang === 'en' ? 'You declined this offer. You can post a new requirement anytime.' : 'Descartaste esta oferta. Puedes publicar un nuevo requerimiento en cualquier momento.'}
                                </span>
                              </div>
                            ) : isPending ? (() => {
                              const targetCh = inq.targetChannel || inq.target_channel || inq.vettingSnapshot?.targetChannel || inq.vetting_snapshot_json?.targetChannel || 'BOTH';
                              const pendingTitle = targetCh === 'BROKERS_ONLY'
                                ? tPortal('Activa en la mesa de brókers verificados', lang)
                                : targetCh === 'BOTH'
                                ? tPortal('Activa en bolsa de armadores y mesa de brókers', lang)
                                : tPortal('Activa en la bolsa de armadores', lang);
                              const pendingSubtext = targetCh === 'BROKERS_ONLY'
                                ? tPortal('Tu requerimiento está disponible para brókers marítimos verificados. Recibirás su oferta aquí en cuanto sea emitida.', lang)
                                : targetCh === 'BOTH'
                                ? tPortal('Tu requerimiento está disponible para armadores y brókers verificados. Recibirás su oferta aquí en cuanto sea emitida.', lang)
                                : tPortal('Tu requerimiento está disponible para los armadores asociados. Recibirás su oferta aquí en cuanto sea emitida.', lang);

                              return (
                                <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3.5 text-xs text-amber-800 flex items-center gap-2">
                                  <span className="text-base">⏳</span>
                                  <div>
                                    <span className="font-bold block text-[11px]">
                                      {pendingTitle}
                                    </span>
                                    <span className="text-[10px] text-amber-700">
                                      {pendingSubtext}
                                    </span>
                                  </div>
                                </div>
                              );
                            })() : (
                              <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3.5 text-xs text-rose-800">
                                <span className="font-bold block text-[11px]">
                                  {tPortal('✕ Solicitud declinada por el armador', lang)}
                                </span>
                                {resp?.notes && (
                                  <p className="text-[10px] text-rose-700 mt-0.5">
                                    {tPortal('Motivo:', lang)} {resp.notes}
                                  </p>
                                )}
                              </div>
                            )}
                          </div>
                        )}

                        {/* =============================================================== */}
                        {/* PESTAÑA 3: 3. RECAP & CHARTER PARTY                             */}
                        {/* =============================================================== */}
                        {chartererCargoActiveTab === 'recap_cp' && (
                          <div className="space-y-4">
                            {(() => {
                              const activeStages = [
                                'SENT_TO_CHARTERER',
                                'RECAP_SENT_TO_CHARTERER',
                                'FINAL_RECAP_SENT_TO_CHARTERER',
                                'CHARTERER_DETAILS_REQUIRED',
                                'CHARTERER_DETAILS_SUBMITTED',
                                'SENT_TO_OWNER_FOR_RECAP',
                                'OWNER_RECAP_PROPOSED',
                                'RECAP_ACCEPTED_BY_CHARTERER',
                                'CP_DRAFT_READY',
                                'CP_DRAFT_GENERATED',
                                'CP_SENT_FOR_VERIFICATION',
                                'CP_FINAL_ISSUED'
                              ];
                              const hasActiveWorkflow = Boolean(
                                currentWf &&
                                  (activeStages.includes(currentWf?.workflow_stage) || currentWf?.workflow_stage)
                              );

                              if (!hasActiveWorkflow && !inq.isBrokerOffer) {
                                return (
                                  <div className="p-6 bg-slate-50 border border-slate-200 rounded-2xl text-center space-y-3">
                                    <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center text-xl mx-auto shadow-2xs">
                                      <i className="fa-solid fa-file-contract"></i>
                                    </div>
                                    <h5 className="text-sm font-black text-slate-800">
                                      {tPortal('Circuito de Formalización: Fixture Recap & Charter Party', lang)}
                                    </h5>
                                    <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                                      {tPortal('En cuanto aceptes una cotización o se abra contacto directo con el bróker o armador, se generará aquí el borrador de Fixture Recap y la póliza oficial GENCON 94 para tu verificación digital.', lang)}
                                    </p>
                                    <button
                                      type="button"
                                      onClick={() => setChartererCargoActiveTab('offers')}
                                      className="px-4 py-2 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition cursor-pointer"
                                    >
                                      {tPortal('← Ir a Ofertas & Contacto', lang)}
                                    </button>
                                  </div>
                                );
                              }

                              const stage = currentWf?.workflow_stage || 'PENDING';
                              const isFinalRecapSent =
                                stage === 'FINAL_RECAP_SENT_TO_CHARTERER' ||
                                stage === 'RECAP_SENT_TO_CHARTERER' ||
                                stage === 'SENT_TO_CHARTERER';
                              const isCpSentVerification =
                                stage === 'CP_SENT_FOR_VERIFICATION' ||
                                stage === 'CP_DRAFT_GENERATED' ||
                                stage === 'CP_DRAFT_READY';
                              const isCpFinalIssued = stage === 'CP_FINAL_ISSUED';
                              const isChartererVerified = Boolean(currentWf?.charterer_cp_verified_at);
                              const isDetailsRequired = !currentWf || stage === 'CHARTERER_DETAILS_REQUIRED';

                              return (
                                <div className="p-4 bg-gradient-to-br from-indigo-50/60 to-white rounded-2xl border border-indigo-200 shadow-xs space-y-3">
                                  <div className="flex items-center justify-between border-b border-indigo-100 pb-2 flex-wrap gap-2">
                                    <div className="flex items-center gap-2">
                                      <div className="w-6 h-6 rounded-md bg-indigo-700 text-white flex items-center justify-center text-xs font-bold shrink-0">
                                        <i className="fa-solid fa-file-contract"></i>
                                      </div>
                                      <div>
                                        <h5 className="font-black text-xs text-slate-900 uppercase tracking-wider">
                                          Circuito Cerrado: Fixture Recap & Charter Party
                                        </h5>
                                        <p className="text-[10px] text-slate-500 font-medium">
                                          Seguimiento contractual formal verificado en SeaCharter
                                        </p>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => fetchWorkflowForInquiry(inq.id)}
                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 transition shadow-2xs cursor-pointer"
                                        title="Actualizar estado del expediente en tiempo real"
                                      >
                                        <i className="fa-solid fa-arrows-rotate text-[9px] text-indigo-600"></i>
                                        <span>↻ Actualizar</span>
                                      </button>
                                      {currentWf && (
                                        <span className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-indigo-100 text-indigo-900 border border-indigo-300">
                                          {stage} · v{currentWf.version || 1}
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {isDetailsRequired ? (
                                    <div className="p-3 bg-white rounded-xl border border-slate-200 text-xs text-slate-600 flex items-center justify-between gap-3">
                                      <span>Inicia el circuito formal transmitiendo tus datos operativos y de empresa al bróker.</span>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenChartererDetailsModal(inq)}
                                        data-solid-action="true"
                                        data-plan-gate-exempt="true"
                                        data-allow-charterer-60="true"
                                        style={{ color: '#ffffff', backgroundColor: '#4f46e5', borderColor: '#4338ca' }}
                                        className="sc-btn-solid-indigo px-3 py-1.5 rounded-lg text-white font-bold text-xs transition cursor-pointer shrink-0"
                                      >
                                        Enviar Detalles C/P (Sistema)
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="space-y-3 text-xs">
                                      {/* FASE INTERMEDIA: CHARTERER_DETAILS_SUBMITTED */}
                                      {stage === 'CHARTERER_DETAILS_SUBMITTED' && (
                                        <div className="p-3.5 bg-blue-50/80 rounded-xl border border-blue-200 text-xs text-blue-900 space-y-1.5">
                                          <div className="flex items-center justify-between">
                                            <span className="font-bold flex items-center gap-1.5">
                                              <i className="fa-solid fa-clock text-blue-600"></i>
                                              <span>Detalles Operativos Transmitidos al Bróker</span>
                                            </span>
                                            <span className="text-[10px] font-mono bg-blue-100 text-blue-800 px-2 py-0.5 rounded font-bold">Paso 1</span>
                                          </div>
                                          <p className="text-[11px] text-blue-800 leading-relaxed">
                                            Tus datos de empresa, calado, restricciones y cláusulas solicitadas han sido registrados con éxito. La Mesa de Brókers está preparando el borrador de Recap preliminar para negociar con el Armador.
                                          </p>
                                        </div>
                                      )}

                                      {/* FASE INTERMEDIA: SENT_TO_OWNER_FOR_RECAP */}
                                      {stage === 'SENT_TO_OWNER_FOR_RECAP' && (
                                        <div className="p-3.5 bg-amber-50/80 rounded-xl border border-amber-200 text-xs text-amber-900 space-y-1.5">
                                          <div className="flex items-center justify-between">
                                            <span className="font-bold flex items-center gap-1.5">
                                              <i className="fa-solid fa-ship text-amber-600"></i>
                                              <span>En Negociación con el Armador</span>
                                            </span>
                                            <span className="text-[10px] font-mono bg-amber-100 text-amber-800 px-2 py-0.5 rounded font-bold">Paso 2</span>
                                          </div>
                                          <p className="text-[11px] text-amber-800 leading-relaxed">
                                            El Bróker ha transmitido el borrador de términos al Armador para proceder con la nominación definitiva del buque (sustituyendo TBN) y fijación de flete.
                                          </p>
                                        </div>
                                      )}

                                      {/* FASE INTERMEDIA: OWNER_RECAP_PROPOSED */}
                                      {stage === 'OWNER_RECAP_PROPOSED' && (
                                        <div className="p-3.5 bg-purple-50/80 rounded-xl border border-purple-200 text-xs text-purple-900 space-y-1.5">
                                          <div className="flex items-center justify-between">
                                            <span className="font-bold flex items-center gap-1.5">
                                              <i className="fa-solid fa-user-check text-purple-600"></i>
                                              <span>Nominación Recibida · Consolidando Recap</span>
                                            </span>
                                            <span className="text-[10px] font-mono bg-purple-100 text-purple-800 px-2 py-0.5 rounded font-bold">Paso 3</span>
                                          </div>
                                          <p className="text-[11px] text-purple-800 leading-relaxed">
                                            El Armador ha remitido su propuesta y buque nominado. La Mesa de Brókers está consolidando el Fixture Recap Definitivo para enviártelo a revisión y aceptación formal.
                                          </p>
                                        </div>
                                      )}

                                      {/* FASE INTERMEDIA: RECAP_ACCEPTED_BY_CHARTERER o CP_DRAFT_READY */}
                                      {(stage === 'RECAP_ACCEPTED_BY_CHARTERER' || stage === 'CP_DRAFT_READY') && (() => {
                                        const isDirect = currentWf?.channel_mode === 'DIRECT' || (!inq?.broker_fixture_id && !inq?.brokerFixtureId && currentWf?.channel_mode !== 'BROKER');
                                        return (
                                          <div className="p-3.5 bg-indigo-50/80 rounded-xl border border-indigo-200 text-xs text-indigo-900 space-y-1.5">
                                            <div className="flex items-center justify-between">
                                              <span className="font-bold flex items-center gap-1.5">
                                                <i className="fa-solid fa-pen-ruler text-indigo-600"></i>
                                                <span>Fixture Recap Aceptado · Redactando Charter Party</span>
                                              </span>
                                              <span className="text-[10px] font-mono bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded font-bold">Paso 5</span>
                                            </div>
                                            <p className="text-[11px] text-indigo-800 leading-relaxed">
                                              {isDirect
                                                ? 'Has aceptado el Fixture Recap. El Armador está redactando la Póliza oficial GENCON 1994. En cuanto sea emitida, aparecerá aquí para tu verificación digital.'
                                                : 'Has aceptado el Fixture Recap. El Bróker está redactando la Póliza oficial GENCON 1994 en el módulo Editor. En cuanto sea emitida, aparecerá aquí para tu verificación digital.'}
                                            </p>
                                          </div>
                                        );
                                      })()}

                                      {/* FASE: FINAL_RECAP_SENT_TO_CHARTERER / RECAP_SENT_TO_CHARTERER / SENT_TO_CHARTERER */}
                                      {isFinalRecapSent && (() => {
                                        const isDirectChannel = currentWf.channel_mode === 'DIRECT' || (!inq.broker_fixture_id && !inq.brokerFixtureId && currentWf.channel_mode !== 'BROKER');
                                        const titleText = isDirectChannel
                                          ? tPortal('Fixture Recap Definitivo Emitido por el Armador', lang)
                                          : tPortal('Fixture Recap Definitivo Transmitido por el Bróker', lang);

                                        const finalRecap = currentWf.final_recap_json || {};
                                        const ownerProposal = currentWf.owner_proposal_json || {};
                                        const chartererDetails = currentWf.charterer_details_json || {};
                                        const brokerDraft = currentWf.broker_draft_json || {};

                                        // Resolución de campos clave con fallback jerárquico
                                        const vesselName = finalRecap.vesselName || ownerProposal.vesselName || inq.vesselSummary?.vesselName || inq.vessel?.vesselName || inq.ownerContactSnapshot?.vesselName || 'M/V TBN';
                                        const vesselImo = finalRecap.vesselImo || ownerProposal.vesselImo || inq.vesselSummary?.vesselImo || inq.vesselSummary?.imo || inq.vessel?.imoNumber || inq.imoNumber || 'TBN';
                                        const flag = finalRecap.flag || ownerProposal.flag || inq.vesselSummary?.flag || 'Internacional';
                                        const dwt = finalRecap.dwt || ownerProposal.dwt || inq.vesselSummary?.dwt || inq.cargoQtyMt || 'TBA';
                                        const vesselClass = ownerProposal.vesselClass || 'IACS Member';
                                        const gears = ownerProposal.gears || inq.vesselSummary?.gears || 'Gearless';

                                        const freightRate = finalRecap.freightRateUsd ?? ownerProposal.freightRateUsd ?? inq.ownerResponse?.quoteFreightUsd ?? brokerDraft.freightRateUsd;
                                        const freightTerms = finalRecap.freightTerms || finalRecap.freightBase || inq.freightTerms || inq.ownerResponse?.freightTerms || 'FIOST';
                                        const freightDisplay = freightRate ? `$${Number(freightRate).toLocaleString()} USD/MT (${freightTerms})` : 'A convenir';

                                        const pol = chartererDetails.pol || inq.polName || 'POL TBA';
                                        const pod = chartererDetails.pod || inq.podName || 'POD TBA';
                                        const cargoProduct = chartererDetails.cargoProduct || inq.cargoProduct || 'Granel Limpio';
                                        const cargoQty = chartererDetails.cargoQtyMt || inq.cargoQtyMt || 0;

                                        const laycanStart = finalRecap.laycanStart || chartererDetails.laycanStart || inq.laycanStart || 'Inmediato';
                                        const laycanEnd = finalRecap.laycanEnd || chartererDetails.laycanEnd || inq.laycanEnd || 'Abierto';

                                        const loadRate = finalRecap.loadRate || chartererDetails.loadRate || (inq.loadRateMtDay ? `${inq.loadRateMtDay} MT/d` : (brokerDraft.loadRate || '1500 MT/d'));
                                        const dischargeRate = finalRecap.dischargeRate || chartererDetails.dischargeRate || (inq.dischargeRateMtDay ? `${inq.dischargeRateMtDay} MT/d` : (brokerDraft.dischargeRate || '2000 MT/d'));
                                        const laytimeTerms = inq.loadLaytimeTerms || inq.dischargeLaytimeTerms || brokerDraft.laytimeTerms || 'SHINC';

                                        const demRate = finalRecap.demurrageRateUsd || ownerProposal.demurrageRateUsd || brokerDraft.demurrageRateUsd || 4500;
                                        const desRate = finalRecap.despatchRateUsd || ownerProposal.despatchRateUsd || brokerDraft.despatchRateUsd || Math.round(demRate / 2);

                                        const riderClauses = Array.isArray(ownerProposal.riderClauses)
                                          ? ownerProposal.riderClauses
                                          : (ownerProposal.riderClauses ? [ownerProposal.riderClauses] : []);
                                        const bankAccount = ownerProposal.freightBankAccount || finalRecap.freightBankAccount || '';

                                        // Limpieza y estructuración del texto del recap
                                        let rawText = (currentWf.recap_text || '').trim();
                                        if (rawText.includes('[OWNER_RECAP_PROPOSED]')) {
                                          rawText = rawText
                                            .replace(/^\[OWNER_RECAP_PROPOSED\]\s*Armador presentó propuesta de buque y condiciones de Recap al Bróker:\s*/i, '')
                                            .replace(/^\[OWNER_RECAP_PROPOSED\][^:\n]*:\s*/i, '')
                                            .trim();
                                        }

                                        // Si no contiene el formato canónico estructurado completo, sintetizarlo
                                        const hasCompleteStructure = rawText.includes('================') || rawText.includes('VESSEL PARTICULARS') || rawText.includes('1. BUQUE') || rawText.includes('1. VESSEL');

                                        const fullRecapText = hasCompleteStructure && rawText ? rawText : [
                                          `========================================================================`,
                                          isDirectChannel
                                            ? `               FIXTURE RECAP DEFINITIVO (EMITIDO POR ARMADOR)           `
                                            : `               FIXTURE RECAP DEFINITIVO (TRANSMITIDO POR BRÓKER)        `,
                                          `========================================================================`,
                                          `FECHA: ${new Date().toISOString().slice(0, 10)}`,
                                          `FLETADOR: ${chartererDetails.companyName || inq.client_name || inq.charterer_company_name || inq.chartererName || 'Fletador Verificado'}`,
                                          `ARMADOR: ${ownerProposal.ownerLegalName || inq.ownerContactSnapshot?.companyName || inq.ownerName || 'Armador Verificado'}`,
                                          ...(!isDirectChannel && brokerDraft.brokerDeskName ? [`BRÓKER: ${brokerDraft.brokerDeskName}`] : []),
                                          ``,
                                          `1. BUQUE NOMINADO / VESSEL PARTICULARS:`,
                                          `   - Buque: ${vesselName}`,
                                          `   - IMO: ${vesselImo} | Bandera: ${flag} | DWT: ${Number(dwt).toLocaleString()} MT`,
                                          `   - Sociedad Clasificación: ${vesselClass} | Grúas: ${gears}`,
                                          ``,
                                          `2. MERCANCÍA & VOLUMEN:`,
                                          `   - Mercancía: ${cargoProduct}`,
                                          `   - Cantidad: ${Number(cargoQty).toLocaleString()} MT (MOLOO)`,
                                          ``,
                                          `3. RUTA Y PUERTOS:`,
                                          `   - Carga (POL): ${pol}`,
                                          `   - Descarga (POD): ${pod}`,
                                          ``,
                                          `4. VENTANA LAYCAN:`,
                                          `   - Laycan: ${laycanStart} a ${laycanEnd}`,
                                          ``,
                                          `5. FLETE Y CONDICIONES COMERCIALES:`,
                                          `   - Flete Acordado: ${freightDisplay}`,
                                          ...(bankAccount ? [`   - Cuenta Bancaria Flete: ${bankAccount}`] : []),
                                          ``,
                                          `6. RITMOS DE PLANCHA Y DEMORAS / DESPACHO:`,
                                          `   - Ritmo de Carga: ${loadRate} (${laytimeTerms})`,
                                          `   - Ritmo de Descarga: ${dischargeRate} (${laytimeTerms})`,
                                          `   - Demoras: USD $${Number(demRate).toLocaleString()} / día (pdpr)`,
                                          `   - Despacho: USD $${Number(desRate).toLocaleString()} / día (pdpr)`,
                                          ``,
                                          `7. DERECHO Y PÓLIZA:`,
                                          `   - Póliza Proforma: GENCON 1994 / 2022 (SeaCharter Standard)`,
                                          `   - Jurisdicción & Arbitraje: English Law, London Arbitration (LMAA)`,
                                          ``,
                                          ...(riderClauses.length > 0 ? [
                                            `8. CLÁUSULAS ADICIONALES (RIDER CLAUSES):`,
                                            ...riderClauses.map((c, i) => `   8.${i + 1}. ${c}`),
                                            ``,
                                          ] : []),
                                          `ESTADO: Confirmado On Subs / En proceso de formalización digital C/P.`,
                                          `========================================================================`,
                                        ].join('\n');

                                        return (
                                          <div className="p-4 bg-white rounded-2xl border border-purple-200 shadow-xs space-y-3.5">
                                            <div className="flex items-center justify-between border-b border-purple-100 pb-2.5 flex-wrap gap-2">
                                              <span className="font-black text-xs text-purple-900 uppercase flex items-center gap-1.5 tracking-wide">
                                                <i className="fa-solid fa-file-signature text-purple-700 text-sm"></i>
                                                <span>{titleText}</span>
                                              </span>
                                              <span className="text-[10px] font-bold bg-purple-100 text-purple-800 px-2.5 py-0.5 rounded-full border border-purple-200">
                                                {tPortal('Revisión y Aceptación', lang)}
                                              </span>
                                            </div>

                                            {/* Grid Resumen Estructurado del Recap */}
                                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs bg-purple-50/50 p-3 rounded-xl border border-purple-100">
                                              <div>
                                                <span className="text-[10px] font-bold text-purple-900/80 uppercase block">{tPortal('Buque Nominado', lang)}</span>
                                                <span className="font-bold text-slate-900 block truncate" title={vesselName}>{vesselName}</span>
                                                <span className="text-[10px] text-slate-500 font-mono block">IMO {vesselImo} · {flag}</span>
                                              </div>
                                              <div>
                                                <span className="text-[10px] font-bold text-purple-900/80 uppercase block">{tPortal('Flete Acordado', lang)}</span>
                                                <span className="font-bold text-emerald-700 block truncate">{freightDisplay}</span>
                                                <span className="text-[10px] text-slate-500 font-mono block">{Number(cargoQty).toLocaleString()} MT</span>
                                              </div>
                                              <div>
                                                <span className="text-[10px] font-bold text-purple-900/80 uppercase block">{tPortal('Laycan & Ruta', lang)}</span>
                                                <span className="font-bold text-slate-800 block truncate" title={`${pol} ➔ ${pod}`}>{pol} ➔ {pod}</span>
                                                <span className="text-[10px] text-slate-500 font-mono block">{laycanStart} a {laycanEnd}</span>
                                              </div>
                                              <div>
                                                <span className="text-[10px] font-bold text-purple-900/80 uppercase block">{tPortal('Plancha & Demora', lang)}</span>
                                                <span className="font-bold text-slate-800 block truncate">{loadRate} / {dischargeRate}</span>
                                                <span className="text-[10px] text-slate-500 font-mono block">${Number(demRate).toLocaleString()}/d ({laytimeTerms})</span>
                                              </div>
                                            </div>

                                            {/* Visor Extendido del Documento de Recap: whitespace-pre-wrap, break-words y sin recortes */}
                                            <pre className="p-3.5 bg-slate-900 text-slate-100 rounded-xl text-[11px] font-mono leading-relaxed whitespace-pre-wrap break-words max-h-80 overflow-y-auto shadow-inner border border-slate-800 select-text">
                                              {fullRecapText}
                                            </pre>

                                            <div className="flex flex-wrap items-center gap-2 pt-1">
                                              <button
                                                type="button"
                                                onClick={() => handleChartererAcceptRecap(currentWf.id)}
                                                disabled={isSubmittingWorkflowAction}
                                                data-solid-action="true"
                                                data-plan-gate-exempt="true"
                                                data-allow-charterer-60="true"
                                                data-recap-action="accept"
                                                style={{ color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' }}
                                                className="sc-btn-solid-emerald flex-1 py-2 px-3.5 rounded-xl !bg-emerald-600 hover:!bg-emerald-700 !text-white font-black text-xs transition shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                                              >
                                                <i className="fa-solid fa-circle-check"></i>
                                                <span className="!text-white" style={{ color: '#ffffff' }}>✅ {tPortal('Aceptar Fixture Recap', lang)}</span>
                                              </button>

                                              <button
                                                type="button"
                                                onClick={() => {
                                                  setRecapAdjustmentRemarks('');
                                                  setRecapAdjustModalOpen(true);
                                                }}
                                                data-plan-gate-exempt="true"
                                                data-allow-charterer-60="true"
                                                data-recap-action="adjust"
                                                className="py-2 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 font-bold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                                              >
                                                <i className="fa-solid fa-pen text-slate-500"></i>
                                                <span>✏️ {tPortal('Solicitar ajuste', lang)}</span>
                                              </button>
                                            </div>
                                          </div>
                                        );
                                      })()}

                                      {/* FASE: CP_SENT_FOR_VERIFICATION / CP_DRAFT_GENERATED */}
                                      {isCpSentVerification && (
                                        <div className="p-3.5 bg-white rounded-xl border border-indigo-200 space-y-3">
                                          <div className="flex items-center justify-between">
                                            <span className="font-black text-xs text-indigo-900 uppercase flex items-center gap-1.5">
                                              <i className="fa-solid fa-file-contract text-indigo-600"></i>
                                              <span>Charter Party (GENCON 94) Emitida para Verificación</span>
                                            </span>
                                            <span className="text-[9px] font-bold bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded">
                                              {isChartererVerified ? 'Verificado por Cargador OK' : 'Pendiente tu Verificación'}
                                            </span>
                                          </div>

                                          {/* Visor amplio de la Charter Party */}
                                          {(() => {
                                            const renderedHtml = stabilizeGenconHtml(
                                              currentWf.charter_party_json?.editorState?.renderedHtml || currentWf.charter_party_json?.renderedHtml || '',
                                              currentWf,
                                              inq,
                                              null
                                            );
                                            return (
                                              <>
                                                <div className="p-3.5 bg-white text-slate-900 border border-slate-300 rounded-xl max-h-[540px] overflow-y-auto shadow-inner text-xs">
                                                  <div
                                                    className="gencon-rendered-container w-full notranslate"
                                                    translate="no"
                                                    dangerouslySetInnerHTML={{ __html: renderedHtml }}
                                                  />
                                                </div>

                                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      printCleanGenconDocument({
                                                        html: renderedHtml,
                                                        title: `SeaCharter Core PRO - Charter Party ${currentWf.charter_party_number || ''}`,
                                                        sealInfo: null,
                                                        workflow: currentWf,
                                                        inquiry: inq,
                                                      });
                                                    }}
                                                    className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs border border-slate-300 transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                                                  >
                                                    <i className="fa-solid fa-print text-slate-600"></i>
                                                    <span>PDF / Imprimir</span>
                                                  </button>

                                                  <button
                                                    type="button"
                                                    onClick={() => handleChartererVerifyCp(currentWf.id, true)}
                                                    disabled={isSubmittingWorkflowAction || isChartererVerified}
                                                    data-solid-action="true"
                                                    data-plan-gate-exempt="true"
                                                    data-allow-charterer-60="true"
                                                    data-cp-action="verify"
                                                    style={{ color: '#ffffff', backgroundColor: isChartererVerified ? '#047857' : '#059669', borderColor: '#047857' }}
                                                    className={`sc-btn-solid-emerald flex-1 py-2 px-3 rounded-xl font-black text-xs transition shadow-xs flex items-center justify-center gap-2 cursor-pointer ${
                                                      isChartererVerified
                                                        ? '!bg-emerald-700 !text-white'
                                                        : '!bg-emerald-600 hover:!bg-emerald-700 !text-white'
                                                    }`}
                                                  >
                                                    <i className="fa-solid fa-certificate"></i>
                                                    <span className="!text-white" style={{ color: '#ffffff' }}>{isChartererVerified ? '✓ Conforme Sellado' : '✅ Conforme con Charter Party'}</span>
                                                  </button>

                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      setCpCorrectionRemarks('');
                                                      setCpCorrectionModalOpen(true);
                                                    }}
                                                    data-plan-gate-exempt="true"
                                                    data-allow-charterer-60="true"
                                                    data-cp-action="correct"
                                                    className="py-2 px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-bold text-xs transition flex items-center gap-1.5 cursor-pointer"
                                                  >
                                                    <i className="fa-solid fa-pen-to-square text-rose-600"></i>
                                                    <span>✏️ Solicitar corrección</span>
                                                  </button>
                                                </div>
                                              </>
                                            );
                                          })()}
                                        </div>
                                      )}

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
                                                  {currentWf.charter_party_number || 'CP Cerrada'}
                                                </span>
                                              </div>
                                            </div>
                                            <span className="px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wider bg-emerald-200 text-emerald-900">
                                              Operación Cerrada
                                            </span>
                                          </div>

                                          {/* Visor Completo */}
                                          {(() => {
                                            const sealInfo = {
                                              isFinal: true,
                                              cpNumber: currentWf.charter_party_number,
                                              issuedAt: currentWf.cp_final_issued_at,
                                              ownerVerifiedAt: currentWf.owner_cp_verified_at,
                                              chartererVerifiedAt: currentWf.charterer_cp_verified_at,
                                            };
                                            const renderedHtml = stabilizeGenconHtml(
                                              currentWf.charter_party_json?.editorState?.renderedHtml || currentWf.charter_party_json?.renderedHtml || '',
                                              currentWf,
                                              inq,
                                              sealInfo
                                            );
                                            return (
                                              <>
                                                <div className="p-3.5 bg-white text-slate-900 border border-slate-300 rounded-xl max-h-[540px] overflow-y-auto shadow-inner text-xs">
                                                  <div
                                                    className="gencon-rendered-container w-full notranslate"
                                                    translate="no"
                                                    dangerouslySetInnerHTML={{ __html: renderedHtml }}
                                                  />
                                                </div>

                                                <div className="flex flex-wrap items-center gap-2 pt-1">
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      printCleanGenconDocument({
                                                        html: renderedHtml,
                                                        title: `SeaCharter Core PRO - Charter Party Definitiva ${currentWf.charter_party_number || ''}`,
                                                        sealInfo,
                                                        workflow: currentWf,
                                                        inquiry: inq,
                                                      });
                                                    }}
                                                    className="px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                                                  >
                                                    <i className="fa-solid fa-print"></i>
                                                    <span>PDF / Imprimir</span>
                                                  </button>

                                                  <button
                                                    type="button"
                                                    onClick={() => handleDispatchEmailCharterer(currentWf.id)}
                                                    className="px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold text-xs transition flex items-center gap-1.5 cursor-pointer"
                                                  >
                                                    <i className="fa-regular fa-envelope text-emerald-700"></i>
                                                    <span>📧 Enviar copia por Email</span>
                                                  </button>
                                                </div>
                                              </>
                                            );
                                          })()}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        )}

        {/* =============================================================== */}
        {/* PESTAÑA 2: MI EXPEDIENTE KYC                                    */}
        {/* =============================================================== */}
        {activeTab === 'kyc' && (
          <div className="w-full max-w-none px-4 lg:px-6 space-y-6" aria-label={tPortal('Mi Expediente KYC', lang)}>
              {/* Notificación de Sync si existe */}
              {syncNotice && (
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs flex items-center justify-between">
                  <span>{syncNotice}</span>
                  <button type="button" onClick={() => setSyncNotice('')} className="font-bold text-blue-600 hover:text-blue-900">✕</button>
                </div>
              )}

              {/* Sello de Confianza DataBridge */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs space-y-4">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div>
                    <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                      {tPortal('Estado Oficial de Cumplimiento', lang)}
                    </span>
                    <h2 className="text-base font-bold text-slate-900 mt-1">
                      {tPortal('Bóveda KYC & Verificación DataBridge', lang)}
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {tPortal('Sello de verificación mercantil emitido a través de la integración Zero-Leak con DataBridge Hub.', lang)}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-allow-charterer-60="true"
                      onClick={handleSyncKyc}
                      disabled={isSyncingKyc}
                      className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs rounded-xl shadow-2xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <span className={isSyncingKyc ? 'animate-spin' : ''}>🔄</span>
                      <span>{tPortal('Sincronizar Estado KYC', lang)}</span>
                    </button>

                    <button
                      type="button"
                      data-allow-charterer-60="true"
                      onClick={() => setIsKycModalOpen(true)}
                      className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>📄</span>
                      <span>{tPortal('Subir / Actualizar Documentación', lang)}</span>
                    </button>
                  </div>
                </div>

                {/* Badge Visual 5-Pillars */}
                <div className="pt-2">
                  <OwnerChartererTrustBadge
                    inquiry={{
                      kycLevel: company.kycLevel,
                      kycStatus: company.kycStatus,
                      kycValidUntil: company.kycValidUntil,
                      taxIdVat: company.taxIdVat,
                      countryCode: company.countryCode,
                      vettingSnapshot: {
                        source: 'DATABRIDGE_KYC_5_PILLARS',
                        kycLevel: company.kycLevel,
                        kycStatus: company.kycStatus,
                        riskScore: company.kycLevel >= 2 ? 0 : company.kycLevel === 1 ? 15 : null,
                        sanctionsStatus: company.kycLevel > 0 ? 'CLEAR' : 'UNCHECKED',
                        validUntil: company.kycValidUntil,
                      }
                    }}
                  />
                </div>
              </div>

              {/* Ficha Mercantil Registrada */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-xs">
                <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-4">
                  {tPortal('Datos Corporativos Verificados', lang)}
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase">Razón Social</span>
                    <strong className="block text-slate-900 font-bold mt-1">{company.name}</strong>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase">NIF / CIF / VAT</span>
                    <strong className="block text-slate-900 font-mono font-bold mt-1">{company.taxIdVat || tPortal('No especificado', lang)}</strong>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase">País de Registro</span>
                    <strong className="block text-slate-900 font-bold mt-1">{company.countryCode || 'INT'}</strong>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase">Domicilio Fiscal</span>
                    <span className="block text-slate-700 mt-1">{company.fiscalAddress || tPortal('Registrado en expediente', lang)}</span>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase">Email Corporativo</span>
                    <span className="block text-slate-700 mt-1">{company.contactEmail || tPortal('No informado', lang)}</span>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase">Vigencia Documental</span>
                    <span className="block text-slate-700 mt-1">{company.kycValidUntil || tPortal('Pendiente de auditoría', lang)}</span>
                  </div>
                </div>
              </div>

              {/* Aviso de Confidencialidad Zero-Leak */}
              <div className="p-4 rounded-2xl bg-slate-100 border border-slate-200 text-xs text-slate-600 flex items-start gap-3">
                <span className="text-xl">🔒</span>
                <div>
                  <h4 className="font-bold text-slate-900 text-xs">{tPortal('Garantía de Privacidad Zero-Leak', lang)}</h4>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {tPortal('Sus escrituras constitutivas, balances contables y documentos oficiales permanecen encriptados en la Bóveda Segura de DataBridge. Los armadores de buques únicamente pueden ver el sello de validación mercantil y el nivel de solvencia otorgado, protegiendo totalmente la confidencialidad de su empresa.', lang)}
                  </p>
                </div>
              </div>
            </div>
          )}

        {/* =============================================================== */}
        {/* PESTAÑA 3: RADAR DE TONELAJE (POL)                              */}
        {/* =============================================================== */}
        {activeTab === 'radar' && (
          <div className="w-full max-w-none px-4 lg:px-6 space-y-6">
            {radarSubscriptionRequired ? (
              <div className="bg-slate-900 border border-slate-700/80 rounded-3xl p-8 md:p-10 shadow-2xl text-white relative overflow-hidden">
                <div className="absolute top-0 right-0 w-96 h-96 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
                
                <div className="relative z-10 space-y-6">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-black tracking-wider uppercase bg-amber-500/20 text-amber-300 border border-amber-500/30">
                    <span>🔒</span>
                    <span>{tPortal('ACCESO RESTRINGIDO · SUSCRIPCIÓN REQUERIDA', lang)}</span>
                  </div>

                  <div>
                    <h2 className="text-2xl md:text-3xl font-black text-white tracking-tight flex items-center gap-3">
                      <span>📡</span>
                      <span>{tPortal('Radar de Tonelaje (POL) en Tiempo Real', lang)}</span>
                    </h2>
                    <p className="text-slate-300 text-sm mt-2 max-w-2xl leading-relaxed">
                      {tPortal('El Radar de Tonelaje en tiempo real requiere una suscripción activa o un periodo de prueba vigente en SeaCharter. Localiza de forma anónima y sin intermediarios la disponibilidad de flota verificada en torno a tu puerto de embarque.', lang)}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                    <div className="p-4 rounded-2xl bg-slate-800/60 border border-slate-700 flex items-start gap-3">
                      <span className="text-2xl">🚢</span>
                      <div>
                        <h4 className="text-xs font-bold text-white uppercase tracking-wide">
                          {tPortal('Buques disponibles cerca del POL', lang)}
                        </h4>
                        <p className="text-[11px] text-slate-300 mt-1 leading-snug">
                          {tPortal('Visualiza candidatos en tiempo real en un radio de hasta 1.000 NM de tu puerto de carga.', lang)}
                        </p>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-800/60 border border-slate-700 flex items-start gap-3">
                      <span className="text-2xl">⏱️</span>
                      <div>
                        <h4 className="text-xs font-bold text-white uppercase tracking-wide">
                          {tPortal('Días de lastre estimados', lang)}
                        </h4>
                        <p className="text-[11px] text-slate-300 mt-1 leading-snug">
                          {tPortal('Calcula el tiempo de aproximación al muelle según la velocidad operativa de cada candidato.', lang)}
                        </p>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-800/60 border border-slate-700 flex items-start gap-3">
                      <span className="text-2xl">📏</span>
                      <div>
                        <h4 className="text-xs font-bold text-white uppercase tracking-wide">
                          {tPortal('Compatibilidad de calado', lang)}
                        </h4>
                        <p className="text-[11px] text-slate-300 mt-1 leading-snug">
                          {tPortal('Filtra y verifica qué buques cumplen con las restricciones de calado del atraque.', lang)}
                        </p>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl bg-slate-800/60 border border-slate-700 flex items-start gap-3">
                      <span className="text-2xl">🤝</span>
                      <div>
                        <h4 className="text-xs font-bold text-white uppercase tracking-wide">
                          {tPortal('Solicitud directa sin intermediarios bajo Double Opt-In', lang)}
                        </h4>
                        <p className="text-[11px] text-slate-300 mt-1 leading-snug">
                          {tPortal('Solicita cotizaciones instantáneas y conecta con armadores verificados sin intermediarios ni fugas de información mercantil.', lang)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      data-allow-charterer-60="true"
                      data-upgrade-hook="charterer-plan-upgrade"
                      onClick={() => setUpgradeModal({
                        isOpen: true,
                        moduleLabel: 'Radar de Tonelaje POL (Tiempo Real)',
                        feedbackMessage: '',
                      })}
                      className="px-6 py-3 rounded-xl bg-linear-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-xs uppercase tracking-wider shadow-lg shadow-blue-500/25 transition cursor-pointer flex items-center gap-2"
                    >
                      <span>🚀</span>
                      <span>{tPortal('Activar Suscripción / Ver Planes', lang)}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('inquiries')}
                      className="px-4 py-3 rounded-xl border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800 text-xs font-bold transition cursor-pointer"
                    >
                      {tPortal('← Volver a Mis Cargas', lang)}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {/* Panel de Búsqueda y Filtros */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <div>
                      <h3 className="text-sm font-black text-slate-900 uppercase flex items-center gap-2">
                        <span>📡</span>
                        <span>{tPortal('Radar Ciego de Tonelaje (POL)', lang)}</span>
                      </h3>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {tPortal('Consulta buques verificados disponibles en torno al puerto de carga sin exposición de datos privados.', lang)}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        <span>{tPortal('MODO CIEGO PROTEGIDO (ANTI-BYPASS)', lang)}</span>
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    {/* Buscador de Puerto POL con Autocompletado */}
                    <div className="md:col-span-4 relative">
                      <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                        {tPortal('Puerto de Carga (POL) *', lang)}
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          value={polSearchQuery}
                          onChange={(e) => handlePolSearchChange(e.target.value)}
                          placeholder={lang === 'en' ? 'Search port (e.g. Algeciras, ESALG)' : 'Buscar puerto (ej. Algeciras, ESALG)'}
                          className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                        {isSearchingPorts && (
                          <div className="absolute right-3 top-2.5 text-xs text-slate-400 animate-spin">
                            ⏳
                          </div>
                        )}
                      </div>

                      {/* Dropdown de Sugerencias */}
                      {polSuggestions.length > 0 && (
                        <div className="absolute z-50 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl max-h-56 overflow-y-auto">
                          {polSuggestions.map((p) => (
                            <button
                              key={p.id || p.unlocode || p.port_name}
                              type="button"
                              onClick={() => handleSelectPortSuggestion(p)}
                              className="w-full text-left px-3 py-2 text-xs hover:bg-blue-50 border-b border-slate-100 last:border-0 flex items-center justify-between cursor-pointer"
                            >
                              <span className="font-bold text-slate-900">{p.port_name}</span>
                              <span className="font-mono text-[10px] text-slate-500 font-bold bg-slate-100 px-1.5 py-0.5 rounded">
                                {p.unlocode || p.country_code || 'PORT'}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Selector de Radio NM */}
                    <div className="md:col-span-3">
                      <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                        {tPortal('Radio de Búsqueda', lang)}
                      </label>
                      <div className="grid grid-cols-4 gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
                        {[150, 350, 600, 1000].map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setRadarRadius(r)}
                            className={`py-1 rounded-lg text-[11px] font-bold transition text-center cursor-pointer ${
                              radarRadius === r
                                ? 'bg-white text-blue-700 shadow-xs border border-slate-200'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {r} NM
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Min DWT */}
                    <div className="md:col-span-1">
                      <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                        Min DWT
                      </label>
                      <input
                        type="number"
                        value={filterMinDwt}
                        onChange={(e) => setFilterMinDwt(e.target.value)}
                        placeholder="0"
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                      />
                    </div>

                    {/* Max DWT */}
                    <div className="md:col-span-1">
                      <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                        Max DWT
                      </label>
                      <input
                        type="number"
                        value={filterMaxDwt}
                        onChange={(e) => setFilterMaxDwt(e.target.value)}
                        placeholder="80000"
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                      />
                    </div>

                    {/* Calado Máx */}
                    <div className="md:col-span-1">
                      <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1" title="Calado Máximo (m)">
                        {tPortal('Calado (m)', lang)}
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        value={filterMaxDraft}
                        onChange={(e) => setFilterMaxDraft(e.target.value)}
                        placeholder="12.0"
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                      />
                    </div>

                    {/* Selector de Tipo de Buque */}
                    <div className="md:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                        {tPortal('Tipo de Buque', lang)}
                      </label>
                      <select
                        value={filterVesselType}
                        onChange={(e) => setFilterVesselType(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold"
                      >
                        <option value="COMMERCIAL">{tPortal('Carga Comercial (Sin Pasaje)', lang)}</option>
                        <option value="BULK_GENERAL">{tPortal('Bulk / General Cargo', lang)}</option>
                        <option value="CEMENT">{tPortal('Cement / Silo', lang)}</option>
                        <option value="REEFER">{tPortal('Reefer', lang)}</option>
                        <option value="TANKER">{tPortal('Tanker', lang)}</option>
                        <option value="RORO">{tPortal('Ro-Ro', lang)}</option>
                        <option value="ALL">{tPortal('Todos (incl. Pasaje)', lang)}</option>
                      </select>
                    </div>

                    {/* Botón de Actualizar Radar */}
                    <div className="md:col-span-2">
                      <button
                        type="button"
                        onClick={() => executeRadarSearch()}
                        disabled={isRadarLoading}
                        className="w-full py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isRadarLoading ? (
                          <>
                            <span className="animate-spin">⏳</span>
                            <span>{tPortal('Buscando...', lang)}</span>
                          </>
                        ) : (
                          <>
                            <span>🔍</span>
                            <span>{tPortal('Actualizar Radar', lang)}</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* Filtros Operacionales: Fondeados y En Lastre */}
                    <div className="flex items-center gap-2 pt-1 md:col-span-12">
                      <button
                        type="button"
                        onClick={() => setRadarOnlyAnchored(!radarOnlyAnchored)}
                        className={`py-1.5 px-3 rounded-xl text-xs font-semibold border transition flex items-center gap-1.5 cursor-pointer ${
                          radarOnlyAnchored
                            ? 'bg-purple-50 text-purple-700 border-purple-300 font-bold shadow-2xs'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-white'
                        }`}
                      >
                        <span>⚓</span>
                        <span>{tPortal('Solo fondeados', lang)}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setRadarOnlyBallast(!radarOnlyBallast)}
                        className={`py-1.5 px-3 rounded-xl text-xs font-semibold border transition flex items-center gap-1.5 cursor-pointer ${
                          radarOnlyBallast
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300 font-bold shadow-2xs'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-white'
                        }`}
                      >
                        <span>📦</span>
                        <span>{tPortal('Solo en lastre', lang)}</span>
                      </button>
                    </div>
                  </div>

                  {radarError && (
                    <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs font-semibold">
                      {radarError}
                    </div>
                  )}
                </div>

                {/* Resumen de Oferta Detectada */}
                {radarResults && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-lg">
                        🚢
                      </div>
                      <div>
                        <div className="text-xl font-black text-slate-900 font-mono">
                          {radarResults?.summary?.total_candidates ?? radarResults?.vessels?.length ?? 0}
                        </div>
                        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                          {tPortal('Candidatos Detectados', lang)}
                        </div>
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-lg">
                        ⚡
                      </div>
                      <div>
                        <div className="text-xl font-black text-emerald-600 font-mono">
                          {(radarResults?.summary?.crm_email_ready_count || 0) + (radarResults?.summary?.portal_owner_count || 0)}
                        </div>
                        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                          {tPortal('Listos en Red SeaCharter', lang)}
                        </div>
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-lg">
                        📦
                      </div>
                      <div>
                        <div className="text-xl font-black text-teal-600 font-mono">
                          {radarResults?.summary?.ballast_count ?? (radarResults?.vessels || []).filter((v) => v.load_condition === 'BALLAST').length}
                        </div>
                        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                          {tPortal('En Lastre (est. AIS)', lang)}
                        </div>
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-lg">
                        ⚓
                      </div>
                      <div>
                        <div className="text-xl font-black text-amber-600 font-mono">
                          {radarResults?.summary?.anchored_count ?? (radarResults?.vessels || []).filter((v) => v.is_anchored).length}
                        </div>
                        <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                          {tPortal('Fondeados en Zona', lang)}
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Listado de Tarjetas Anónimas */}
                {radarResults?.vessels && (
                  <div className="space-y-3">
                    {/* Banner de Expansión Automática por Anillos */}
                    {radarResults?.expanded_search && (
                      <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 text-amber-900 shadow-sm flex items-start gap-3">
                        <span className="text-xl">⚠️</span>
                        <div className="text-xs sm:text-sm space-y-1">
                          <p className="font-bold">
                            {lang === 'en'
                              ? `No suitable vessels within <150 NM of ${radarResults.pol?.port_name || selectedPol?.name || 'POL'}. Search expanded to zone (${radarResults.effective_radius_nm || 350} NM): ${radarResults.vessels?.length || 0} candidates found in nearby ports${
                                  radarResults.nearby_ports_summary?.length
                                    ? ` (${radarResults.nearby_ports_summary.map((p) => `${p.port_name}: ${p.vessel_count} ${p.vessel_count === 1 ? 'vessel' : 'vessels'} ~${p.min_ballast_days}d`).join(', ')})`
                                    : ''
                                }.`
                              : `Sin buques aptos a <150 MN de ${radarResults.pol?.port_name || selectedPol?.name || 'POL'}. Búsqueda ampliada a zona (${radarResults.effective_radius_nm || 350} MN): ${radarResults.vessels?.length || 0} candidatos encontrados en puertos cercanos${
                                  radarResults.nearby_ports_summary?.length
                                    ? ` (${radarResults.nearby_ports_summary.map((p) => `${p.port_name}: ${p.vessel_count} ${p.vessel_count === 1 ? 'buque' : 'buques'} ~${p.min_ballast_days}d`).join(', ')})`
                                    : ''
                                }.`}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between text-xs text-white font-semibold px-1">
                      <span>
                        {tPortal('Mostrando buques ordenados por proximidad al POL', lang)} ({filteredRadarVessels.length} {tPortal('candidatos visibles', lang)}{radarResults.vessels?.length && radarResults.vessels.length !== filteredRadarVessels.length ? ` ${tPortal('de', lang)} ${radarResults.vessels.length} ${tPortal('detectados', lang)}` : ''})
                      </span>
                      {radarResults.pol && (
                        <span className="font-mono text-[11px]">
                          POL: {radarResults.pol.port_name} {radarResults.pol.unlocode ? `(${radarResults.pol.unlocode})` : ''} · {radarRadius} NM
                        </span>
                      )}
                    </div>

                    {filteredRadarVessels.length === 0 ? (
                      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-slate-500">
                        <p className="text-sm font-semibold">
                          {tPortal('No se encontraron buques con los filtros seleccionados.', lang)}
                        </p>
                        <p className="text-xs text-slate-400 mt-1">
                          {tPortal('Prueba relajando los filtros de DWT, Tipo de Buque o estado de lastre.', lang)}
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                        {filteredRadarVessels.map((v, idx) => {
                          const isAnchored = Boolean(v.is_anchored);
                          const rawReadiness = v.readiness_label || (
                            v.dispatch_readiness === 'PORTAL_OWNER'
                              ? 'Armador en Portal'
                              : v.dispatch_readiness === 'CRM_EMAIL_READY'
                              ? 'Red Directa SeaCharter'
                              : 'Mercado AIS'
                          );
                          const readinessLabel = tPortal(rawReadiness, lang);

                          return (
                            <div
                              key={v.id || idx}
                              className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm hover:shadow-md transition flex flex-col justify-between space-y-3"
                            >
                              <div className="space-y-2">
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <h4 className="text-base font-black text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
                                      <span>🚢</span>
                                      <span>{tPortal(v.vessel_name || `Buque Verificado #${idx + 1}`, lang)}</span>
                                    </h4>
                                    <span className="text-xs sm:text-sm text-slate-500 font-medium">
                                      {v.vessel_type || 'General Cargo / Bulk'}
                                    </span>
                                  </div>

                                  <div className="flex flex-col items-end gap-1">
                                    {v.search_ring === 1 && (
                                      <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                                        <span>🟢</span>
                                        <span>{tPortal('Prompt en POL', lang)}</span>
                                      </span>
                                    )}
                                    {(v.search_ring === 2 || v.search_ring === 3) && (
                                      <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300 flex items-center gap-1">
                                        <span>🟡</span>
                                        <span>
                                          {tPortal('Zona / Lastre', lang)}
                                          {v.nearest_port_name ? ` · ${tPortal('cerca de', lang)} ${v.nearest_port_name}` : ''}
                                          {(v.estimated_ballast_days != null || v.ballast_days != null) ? ` (~${v.estimated_ballast_days ?? v.ballast_days} ${tPortal('días', lang)})` : ''}
                                        </span>
                                      </span>
                                    )}
                                    <span
                                      className={`px-2.5 py-1 rounded-md text-xs font-bold ${
                                        v.dispatch_readiness === 'PORTAL_OWNER'
                                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                          : v.dispatch_readiness === 'CRM_EMAIL_READY'
                                          ? 'bg-blue-100 text-blue-800 border border-blue-300'
                                          : 'bg-slate-100 text-slate-700 border border-slate-200'
                                      }`}
                                    >
                                      {readinessLabel}
                                    </span>
                                    {isAnchored && (
                                      <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                        {tPortal('⚓ Fondeado', lang)}
                                      </span>
                                    )}
                                    {v.load_condition === 'BALLAST' && (
                                      <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                        {tPortal('📦 En lastre (est. AIS)', lang)}
                                      </span>
                                    )}
                                    {v.load_condition === 'PARTIAL' && (
                                      <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
                                        {tPortal('⚖ Carga parcial (est.)', lang)}
                                      </span>
                                    )}
                                    {v.load_condition === 'LADEN' && (
                                      <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                        {tPortal('🚢 Cargado (est. AIS)', lang)}{isAnchored ? ` · ${lang === 'en' ? 'At anchorage' : 'En rada'}` : ''}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                                  <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                                    <span className="text-xs font-bold uppercase text-slate-400 block">DWT</span>
                                    <span className="font-mono font-bold text-slate-800 text-sm sm:text-base">
                                      {v.dwt ? `${Number(v.dwt).toLocaleString()} MT` : '—'}
                                    </span>
                                  </div>

                                  <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                                    <span className="text-xs font-bold uppercase text-slate-400 block">{tPortal('Calado Máx', lang)}</span>
                                    <span className="font-mono font-bold text-slate-800 text-sm sm:text-base">
                                      {v.draft_meters != null ? `${v.draft_meters} m` : '—'}
                                    </span>
                                  </div>

                                  <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                                    <span className="text-xs font-bold uppercase text-slate-400 block">{tPortal('Distancia POL', lang)}</span>
                                    <span className="font-mono font-bold text-blue-700 text-sm sm:text-base">
                                      {v.distance_nm != null ? `${v.distance_nm} NM` : '—'}
                                    </span>
                                  </div>

                                  <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                                    <span className="text-xs font-bold uppercase text-slate-400 block">{tPortal('Lastre Estimado', lang)}</span>
                                    <span className="font-mono font-bold text-slate-800 text-sm sm:text-base">
                                      {v.ballast_days != null ? `~${v.ballast_days} ${tPortal('días', lang)}` : '—'}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="grid grid-cols-2 gap-2 mt-2">
                                <button
                                  type="button"
                                  onClick={() => setActiveBlindSpecVessel({ vessel: v, idx })}
                                  className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm transition flex items-center justify-center gap-1.5 cursor-pointer border border-slate-200"
                                >
                                  <span>📋</span>
                                  <span>{tPortal('Ver Ficha Técnica', lang)}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRequestQuoteFromVessel(v)}
                                  className="py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                  <span>✉️</span>
                                  <span>{tPortal('Solicitar Cotización', lang)}</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* =============================================================== */}
        {/* PESTAÑA 4: HISTORIAL DE RECAPS (SOLO LECTURA / DOBLE CIEGO)    */}
        {/* =============================================================== */}
        {activeTab === 'recaps' && (() => {
          const toggleRecapExpanded = (id) => {
            setExpandedRecapIds((prev) => {
              const next = new Set(prev);
              if (next.has(id)) {
                next.delete(id);
              } else {
                next.add(id);
              }
              return next;
            });
          };

          let list = [...recapsList];

          // 1. Consolidación de versiones: un mismo workflow_id o fixture_id + channel_mode muestra solo la más reciente/final
          if (!showDraftHistory) {
            const byFixture = new Map();
            list.forEach((r) => {
              const ch = String(r.channel_mode || (r.fixture_id ? 'BROKER' : 'DIRECT')).trim().toUpperCase();
              const key = r.workflow_id
                ? `wf:${r.workflow_id}:${ch}`
                : (r.fixture_id ? `fix:${r.fixture_id}:${ch}` : `id:${r.id}`);
              if (!byFixture.has(key)) {
                byFixture.set(key, r);
              } else {
                const existing = byFixture.get(key);
                if (r.mode === 'final' && existing.mode !== 'final') {
                  byFixture.set(key, r);
                } else if (r.created_at && existing.created_at && new Date(r.created_at) > new Date(existing.created_at)) {
                  if (existing.mode !== 'final' || r.mode === 'final') {
                    byFixture.set(key, r);
                  }
                }
              }
            });
            list = Array.from(byFixture.values());
          }

          // 2. Filtro de modo: Todos, FINAL / FIXED, ON SUBS
          if (recapsModeFilter === 'FINAL') {
            list = list.filter((r) => r.mode === 'final' || r.is_fixed || r.status === 'FIXED');
          } else if (recapsModeFilter === 'ON_SUBS') {
            list = list.filter((r) => r.mode !== 'final' && !r.is_fixed && r.status !== 'FIXED');
          }

          // 3. Buscador por referencia, puerto o mercancía
          if (recapsSearchQuery.trim()) {
            const q = recapsSearchQuery.trim().toLowerCase();
            list = list.filter((r) => {
              const ref = String(r.fixture_id || r.reference || r.id || '').toLowerCase();
              const lp = String(r.load_port || '').toLowerCase();
              const dp = String(r.discharge_port || '').toLowerCase();
              const cargo = String(r.cargo_type || '').toLowerCase();
              const v = String(r.vessel_name || '').toLowerCase();
              return ref.includes(q) || lp.includes(q) || dp.includes(q) || cargo.includes(q) || v.includes(q);
            });
          }

          const visibleRecaps = list;

          return (
            <div className="w-full max-w-none px-4 lg:px-6 space-y-6">
              <header className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex items-center justify-between flex-wrap gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center text-lg">
                    <i className="fa-solid fa-file-contract"></i>
                  </div>
                  <div>
                    <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                      <span>{tPortal('Historial de Recaps Oficiales', lang)}</span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-100 text-slate-600 border border-slate-200 font-mono">
                        {visibleRecaps.length}{visibleRecaps.length !== recapsList.length ? ` / ${recapsList.length}` : ''}
                      </span>
                    </h2>
                    <p className="text-xs text-slate-500">
                      {tPortal('Copia formal de términos acordados para tus cargas bajo intermediación de bróker verificado (On Subs & Final Recaps).', lang)}
                    </p>
                  </div>
                </div>
                <div className="text-[11px] text-slate-500 font-medium bg-slate-50 px-3 py-1.5 rounded-lg border border-slate-200 flex items-center gap-2">
                  <i className="fa-solid fa-user-secret text-indigo-600"></i>
                  <span>{tPortal('Doble Ciego Activo: Vista confidencial filtrada para el cargador', lang)}</span>
                </div>
              </header>

              {/* Barra de Búsqueda y Filtros Rápidos */}
              <div className="bg-white p-3.5 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-1 min-w-[260px] flex-wrap sm:flex-nowrap">
                  <div className="relative flex-1 min-w-[180px]">
                    <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400 text-xs">
                      🔍
                    </span>
                    <input
                      type="text"
                      value={recapsSearchQuery}
                      onChange={(e) => setRecapsSearchQuery(e.target.value)}
                      placeholder={tPortal('Buscar por referencia, puerto o mercancía...', lang)}
                      className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium"
                    />
                    {recapsSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setRecapsSearchQuery('')}
                        className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-400 hover:text-slate-600 text-xs cursor-pointer"
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs shrink-0">
                    {[
                      { id: 'ALL', label: 'Todos' },
                      { id: 'FINAL', label: 'FINAL / FIXED' },
                      { id: 'ON_SUBS', label: 'ON SUBS' },
                    ].map((pill) => {
                      const isSelected = recapsModeFilter === pill.id;
                      return (
                        <button
                          key={pill.id}
                          type="button"
                          onClick={() => setRecapsModeFilter(pill.id)}
                          data-solid-action={isSelected ? "true" : undefined}
                          style={isSelected ? { backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#1d4ed8' } : undefined}
                          className={`px-2.5 py-1 rounded-lg font-bold transition cursor-pointer text-xs ${
                            isSelected
                              ? 'bg-blue-600 text-white shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <span style={isSelected ? { color: '#ffffff' } : undefined}>{tPortal(pill.label, lang)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Toggle: Mostrar historial de borradores */}
                <label className="flex items-center gap-2 text-xs font-bold text-slate-600 cursor-pointer select-none shrink-0">
                  <input
                    type="checkbox"
                    checked={showDraftHistory}
                    onChange={(e) => setShowDraftHistory(e.target.checked)}
                    className="rounded text-blue-600 focus:ring-blue-500 w-3.5 h-3.5 cursor-pointer"
                  />
                  <span>{tPortal('Mostrar historial de borradores', lang)}</span>
                </label>
              </div>

              {visibleRecaps.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center space-y-3 shadow-xs">
                  <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 mx-auto flex items-center justify-center text-xl">
                    <i className="fa-regular fa-folder-open"></i>
                  </div>
                  <h3 className="font-bold text-sm text-slate-800">
                    {tPortal('No hay recapitulativos que coincidan con la búsqueda', lang)}
                  </h3>
                  <p className="text-xs text-slate-500 max-w-md mx-auto">
                    {tPortal('Prueba relajando los filtros o desmarcando el filtro de estado.', lang)}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {visibleRecaps.map((recap) => {
                    const isFinal = recap.mode === 'final' || recap.is_fixed || recap.status === 'FIXED' || recap.workflow_stage === 'CP_FINAL_ISSUED';
                    const dateLabel = recap.created_at ? new Date(recap.created_at).toLocaleString() : 'Fecha N/D';
                    const isExpanded = expandedRecapIds.has(recap.id);

                    const cpReference = recap.charter_party_number || recap.contract_ref || (recap.channel_mode === 'DIRECT' ? `CP-${String(recap.id).slice(0, 8).toUpperCase()}` : (recap.fixture_id ? `CP-${new Date().getFullYear()}-${recap.fixture_id}` : `REF-${String(recap.id).slice(0, 8)}`));
                    const isDirect = recap.channel_mode === 'DIRECT' || (!recap.fixture_id && recap.channel_mode !== 'BROKER');
                    const channelLabel = isDirect ? tPortal('Directo', lang) : tPortal('Bróker', lang);

                    const stage = recap.workflow_stage || (isFinal ? 'CP_FINAL_ISSUED' : 'FINAL_RECAP_SENT_TO_CHARTERER');
                    let stageLabel = tPortal('Recap Pendiente', lang);
                    let stageBadgeClass = 'bg-amber-100 text-amber-800 border-amber-300';

                    if (stage === 'CP_FINAL_ISSUED' || isFinal) {
                      stageLabel = tPortal('FIXED · C/P Definitiva', lang);
                      stageBadgeClass = 'bg-emerald-100 text-emerald-800 border-emerald-300';
                    } else if (stage === 'RECAP_ACCEPTED_BY_CHARTERER') {
                      stageLabel = tPortal('Recap Aceptado', lang);
                      stageBadgeClass = 'bg-blue-100 text-blue-800 border-blue-300';
                    } else if (stage === 'CP_SENT_FOR_VERIFICATION') {
                      stageLabel = tPortal('En Verificación', lang);
                      stageBadgeClass = 'bg-indigo-100 text-indigo-800 border-indigo-300';
                    }

                    const formattedFreight = (() => {
                      const raw = recap.freight_rate_usd;
                      if (raw != null && raw !== '' && raw !== '-') {
                        const val = Number(raw);
                        const displayVal = Number.isFinite(val)
                          ? val.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                          : raw;
                        return `$${displayVal} ${recap.rate_basis || 'USD/MT'}`;
                      }
                      return tPortal('Pendiente / N/D', lang);
                    })();

                    const vesselDisplay = recap.vessel_name && recap.vessel_name !== 'M/V TBN'
                      ? (recap.vessel_name.startsWith('M/V ') ? recap.vessel_name : `M/V ${recap.vessel_name}`) + (recap.vessel_imo ? ` (IMO ${recap.vessel_imo})` : '')
                      : 'M/V TBN (Nominación)';

                    const renderedCpGenconHtml = (recap.charter_party_json?.editorState?.renderedHtml || recap.charter_party_json?.renderedHtml)
                      ? stabilizeGenconHtml(
                          recap.charter_party_json?.editorState?.renderedHtml || recap.charter_party_json?.renderedHtml,
                          recap,
                          null,
                          null
                        )
                      : '';

                    return (
                      <article
                        key={recap.id}
                        className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3 hover:border-slate-300 transition"
                      >
                        {/* Cabecera Limpia de la Tarjeta */}
                        <div className="flex items-center justify-between gap-3 flex-wrap border-b border-slate-100 pb-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            {/* Badge Estado */}
                            <span
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 border ${stageBadgeClass}`}
                            >
                              <i className={`fa-solid ${isFinal ? 'fa-certificate' : (stage === 'RECAP_ACCEPTED_BY_CHARTERER' ? 'fa-check-double' : 'fa-hourglass-half')}`}></i>
                              <span>{stageLabel}</span>
                            </span>

                            {/* Badge Canal: Directo / Bróker */}
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${
                                isDirect ? 'bg-teal-50 text-teal-700 border-teal-200' : 'bg-purple-50 text-purple-700 border-purple-200'
                              }`}
                            >
                              {channelLabel}
                            </span>

                            {/* Referencia C/P */}
                            <span className="text-xs font-mono font-bold text-slate-800">
                              {cpReference}
                            </span>

                            <span className="text-slate-300">·</span>

                            {/* Ruta POL -> POD */}
                            <span className="text-xs font-black text-slate-900">
                              {recap.load_port || 'POL'} &rarr; {recap.discharge_port || 'POD'}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="text-[11px] text-slate-400 font-medium hidden sm:inline">
                              {dateLabel}
                            </span>

                            {/* Botón Ver Charter Party / Recap */}
                            <button
                              type="button"
                              data-plan-gate-exempt="true"
                              data-allow-charterer-60="true"
                              onClick={() => toggleRecapExpanded(recap.id)}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition flex items-center gap-1 cursor-pointer border border-slate-200"
                            >
                              <i className={`fa-solid ${isExpanded ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                              <span>{isExpanded ? tPortal('Ocultar Documento ▲', lang) : tPortal('Ver Charter Party / Recap', lang)}</span>
                            </button>

                            {/* Botón Copiar */}
                            <button
                              type="button"
                              data-plan-gate-exempt="true"
                              data-allow-charterer-60="true"
                              onClick={() => {
                                const textToCopy = recap.cp_document_text || recap.recap_text || '';
                                if (navigator?.clipboard?.writeText) {
                                  navigator.clipboard.writeText(textToCopy);
                                  setCopiedRecapId(recap.id);
                                  setTimeout(() => setCopiedRecapId(null), 2500);
                                }
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border border-slate-200"
                              title={tPortal('Copiar texto de este recap', lang)}
                            >
                              <i className={`fa-solid ${copiedRecapId === recap.id ? 'fa-check text-emerald-600' : 'fa-copy'}`}></i>
                              <span>{copiedRecapId === recap.id ? tPortal('Copiado', lang) : tPortal('Copiar', lang)}</span>
                            </button>

                            {/* Botón PDF / Imprimir */}
                            <button
                              type="button"
                              data-plan-gate-exempt="true"
                              data-allow-charterer-60="true"
                              onClick={() => {
                                printCleanGenconDocument({
                                  html: renderedCpGenconHtml || undefined,
                                  text: recap.cp_document_text || recap.recap_text || '',
                                  title: `SeaCharter Core PRO - ${cpReference}`,
                                  workflow: recap,
                                });
                              }}
                              className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border border-indigo-200 shadow-2xs"
                              title={tPortal('Imprimir o guardar en PDF', lang)}
                            >
                              <i className="fa-solid fa-print"></i>
                              <span>PDF / Imprimir</span>
                            </button>
                          </div>
                        </div>

                        {/* Resumen de Términos Operativos */}
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 bg-slate-50 rounded-xl p-3 border border-slate-100 text-xs">
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">{tPortal('Mercancía / Cantidad', lang)}</span>
                            <span className="font-bold text-slate-800">
                              {recap.cargo_type || 'Granel'} · {Number(recap.quantity_mt || 0).toLocaleString()} MT
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">{tPortal('Flete Acordado', lang)}</span>
                            <span className="font-bold text-emerald-700 font-mono">
                              {formattedFreight}
                            </span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">{tPortal('Términos de Flete', lang)}</span>
                            <span className="font-bold text-slate-800">{recap.freight_terms || 'FIOST'}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 font-bold uppercase block">{tPortal('Buque Asignado', lang)}</span>
                            <span className="font-bold text-indigo-900 font-mono">
                              {vesselDisplay}
                            </span>
                          </div>
                        </div>

                        {/* Visor de Texto del Recap / Charter Party */}
                        {isExpanded && (
                          <div className="pt-2 animate-in fade-in duration-150">
                            <div className="flex items-center justify-between text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                              <span>{tPortal('Documento Contractual (Solo Lectura · Sin datos sensibles)', lang)}</span>
                              <span className="font-mono text-slate-500">{cpReference}</span>
                            </div>
                            {renderedCpGenconHtml ? (
                              <div className="p-3 bg-white text-slate-900 border border-slate-300 rounded-xl max-h-80 overflow-y-auto shadow-inner text-xs">
                                <div
                                  className="gencon-rendered-container w-full notranslate"
                                  translate="no"
                                  dangerouslySetInnerHTML={{ __html: renderedCpGenconHtml }}
                                />
                              </div>
                            ) : (
                              <pre className="p-3 bg-slate-900 text-slate-200 rounded-xl text-[11px] font-mono leading-relaxed overflow-x-auto whitespace-pre-wrap max-h-72 overflow-y-auto border border-slate-800">
                                {recap.cp_document_text || recap.recap_text}
                              </pre>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}
        </div>
      </div>
      )}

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
            className="fixed top-14 right-4 sm:right-8 w-80 sm:w-96 max-w-[calc(100vw-2rem)] bg-white border border-slate-200 rounded-2xl shadow-2xl z-[9999] overflow-hidden text-slate-800 animate-in fade-in slide-in-from-top-2 duration-150"
          >
            <div className="p-3 border-b border-slate-100 flex items-center justify-between bg-slate-50">
              <div className="flex items-center gap-2">
                <span className="font-bold text-xs text-slate-800">{tPortal('Novedades Comerciales', lang)}</span>
                {unreadCount > 0 && (
                  <span
                    data-solid-action="true"
                    style={{ color: '#ffffff', backgroundColor: '#2563eb' }}
                    className="sc-btn-solid-blue px-2 py-0.2 rounded-full text-[10px] font-bold !text-white"
                  >
                    <span className="!text-white" style={{ color: '#ffffff' }}>{unreadCount}</span>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllSeenHandler}
                    className="text-[11px] font-bold text-blue-600 hover:text-blue-800 cursor-pointer"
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
                  <svg className="w-8 h-8 mx-auto mb-2 opacity-50 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                  </svg>
                  <p className="font-medium">{tPortal('No hay novedades pendientes', lang)}</p>
                  <p className="text-[10px] text-slate-400 mt-0.5">{tPortal('Todas las cargas y respuestas están al día', lang)}</p>
                </div>
              ) : (
                alerts.map((al) => (
                  <div
                    key={al.inquiryId}
                    onClick={() => handleAlertClick(al)}
                    className="p-3 hover:bg-slate-50 transition cursor-pointer flex flex-col gap-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 truncate">{al.cargo || al.company}</span>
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

      {/* ------------------------------------------------------------------- */}
      {/* 4. MODAL RÁPIDO: PUBLICAR NUEVA CARGA                               */}
      {/* ------------------------------------------------------------------- */}
      {isNewCargoModalOpen && (
        <div
          data-allow-charterer-60="true"
          data-plan-gate-exempt="true"
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[99980] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div
            data-allow-charterer-60="true"
            data-plan-gate-exempt="true"
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[88vh] max-h-[calc(100vh-116px)] flex flex-col overflow-hidden"
          >
            <div data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-100 flex items-center justify-between w-full shrink-0">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 uppercase">
                  📦 {tPortal('PUBLICAR REQUERIMIENTO DE CARGA', lang)}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {tPortal('Esta solicitud será visible de inmediato en la bandeja del Portal del Armador.', lang)}
                </p>
              </div>
              <button
                type="button"
                data-allow-charterer-60="true"
                onClick={() => setIsNewCargoModalOpen(false)}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 font-bold text-base cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleQuickPublishSubmit} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="p-6 space-y-4 text-sm overflow-y-auto flex-1 min-h-0">
                {cargoSubmitError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl font-semibold text-xs sm:text-sm">
                    {cargoSubmitError}
                  </div>
                )}

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  {tPortal('Mercancía / Tipo de Producto *', lang)}
                </label>
                <input
                  type="text"
                  required
                  value={newCargoForm.cargo_product}
                  onChange={(e) => setNewCargoForm({ ...newCargoForm, cargo_product: e.target.value })}
                  placeholder={lang === 'en' ? 'e.g. Wheat bulk, Fertilizer, Clinker' : 'Ej. Trigo a granel (Wheat bulk), Fertilizante, Clinker'}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  {tPortal('Volumen / Toneladas Métricas (MT) *', lang)}
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  value={newCargoForm.cargo_qty_mt}
                  onChange={(e) => setNewCargoForm({ ...newCargoForm, cargo_qty_mt: e.target.value })}
                  placeholder="Ej. 5000"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Puerto de Carga (POL) *', lang)}
                  </label>
                  <input
                    type="text"
                    required
                    value={newCargoForm.pol_name}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, pol_name: e.target.value })}
                    placeholder="Ej. Santander"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Puerto de Descarga (POD) *', lang)}
                  </label>
                  <input
                    type="text"
                    required
                    value={newCargoForm.pod_name}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, pod_name: e.target.value })}
                    placeholder="Ej. Casablanca"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Laycan Inicio (Recomendado para carga activa)', lang)}
                  </label>
                  <input
                    type="date"
                    value={newCargoForm.laycan_start}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, laycan_start: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Laycan Fin (Recomendado para carga activa)', lang)}
                  </label>
                  <input
                    type="date"
                    value={newCargoForm.laycan_end}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, laycan_end: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Fila 1: Ritmo y Plancha POL */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Ritmo Carga POL (MT/día) *', lang)}
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={newCargoForm.load_rate_mt_day}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, load_rate_mt_day: e.target.value })}
                    placeholder="1500"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Plancha POL', lang)}
                  </label>
                  <select
                    value={newCargoForm.load_laytime_terms}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, load_laytime_terms: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                  >
                    {ALLOWED_LAYTIME_TERMS.map((term) => (
                      <option key={term} value={term}>{term}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Fila 2: Ritmo y Plancha POD */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Ritmo Descarga POD (MT/día) *', lang)}
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={newCargoForm.discharge_rate_mt_day}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, discharge_rate_mt_day: e.target.value })}
                    placeholder="2000"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Plancha POD', lang)}
                  </label>
                  <select
                    value={newCargoForm.discharge_laytime_terms}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, discharge_laytime_terms: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                  >
                    {ALLOWED_LAYTIME_TERMS.map((term) => (
                      <option key={term} value={term}>{term}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Fila 3: Condiciones FIO */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  {tPortal('Condiciones de Flete / Estiba', lang)}
                </label>
                <select
                  value={newCargoForm.freight_terms}
                  onChange={(e) => setNewCargoForm({ ...newCargoForm, freight_terms: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                >
                  {ALLOWED_FREIGHT_TERMS.map((term) => (
                    <option key={term} value={term}>{term}</option>
                  ))}
                </select>
              </div>

              {/* Canal de Distribución / Destinatarios */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  {tPortal('Canal de Distribución / Destinatarios *', lang)}
                </label>
                <select
                  data-allow-charterer-60="true"
                  value={newCargoForm.targetChannel}
                  onChange={(e) => setNewCargoForm({ ...newCargoForm, targetChannel: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                >
                  <option value="BOTH">{tPortal('Mercado Completo: Armadores y Brókers', lang)}</option>
                  <option value="DIRECT_OWNERS">{tPortal('Solo Armadores Directos', lang)}</option>
                  <option value="BROKERS_ONLY">{tPortal('Solo Brókers Verificados', lang)}</option>
                </select>
                <p className="text-[10px] text-slate-500 mt-1">
                  {newCargoForm.targetChannel === 'BROKERS_ONLY'
                    ? tPortal('Tu carga se publicará para brókers verificados y permanecerá oculta para armadores directos (hasta que un bróker emita una solicitud).', lang)
                    : newCargoForm.targetChannel === 'DIRECT_OWNERS'
                    ? tPortal('Tu carga será remitida directamente a la bolsa de armadores directos.', lang)
                    : tPortal('Visibilidad en la bolsa de armadores directos y en la mesa de brókers verificados.', lang)}
                </p>
              </div>

              {/* Notas Técnicas / Observaciones Operativas */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  {tPortal('Notas Técnicas / Observaciones Operativas', lang)}
                </label>
                <textarea
                  rows={4}
                  value={newCargoForm.technicalNotes}
                  onChange={(e) => setNewCargoForm({ ...newCargoForm, technicalNotes: e.target.value })}
                  placeholder={lang === 'en' ? 'Operational instructions, draft restrictions, candidate reference...' : 'Instrucciones operativas, restricciones de calado, referencia de candidato...'}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                />
              </div>

              {/* Bloque: Declaración de Carga Activa y Mandato */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                  {tPortal('Declaración de Carga Activa y Mandato', lang)}
                </span>

                {/* Checkbox obligatorio isActiveCargo */}
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    data-allow-charterer-60="true"
                    checked={newCargoForm.isActiveCargo}
                    onChange={(e) => {
                      setNewCargoForm({ ...newCargoForm, isActiveCargo: e.target.checked });
                      setCargoSubmitError('');
                    }}
                    className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-4 w-4"
                  />
                  <div>
                    <span className="font-bold text-slate-900 text-xs block">
                      {tPortal('Confirmo que esta es una Carga Activa en firme (no un tanteo de precio)', lang)} *
                    </span>
                    <span className="text-[11px] text-slate-500 block mt-0.5">
                      {tPortal('Los tanteos de mercado deben hacerse en la Calculadora.', lang)}
                    </span>
                  </div>
                </label>

                {/* Selector de rol shipperRole */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Rol del Cargador / Fletador *', lang)}
                  </label>
                  <select
                    data-allow-charterer-60="true"
                    value={newCargoForm.shipperRole}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, shipperRole: e.target.value })}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold"
                  >
                    <option value="PRINCIPAL">{tPortal('Principal Directo (Comprador / Vendedor)', lang)}</option>
                    <option value="BROKER_MANDATE">{tPortal('Broker con Mandato Directo', lang)}</option>
                  </select>
                </div>

                {/* Adjunto de prueba documental confidencial */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Prueba Documental Confidencial (Mandato / Cargo Document)', lang)}
                  </label>
                  <input
                    ref={modalProofInputRef}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png"
                    onChange={handleModalProofChange}
                    className="hidden"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      data-allow-charterer-60="true"
                      onClick={() => modalProofInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <span>📎</span>
                      <span>{newCargoForm.mandateProofName ? tPortal('Cambiar archivo', lang) : tPortal('Adjuntar prueba (.pdf, .jpg, .png)', lang)}</span>
                    </button>
                    {newCargoForm.mandateProofName && (
                      <div className="flex items-center gap-1.5 text-xs text-slate-700 font-mono bg-white px-2.5 py-1 rounded-xl border border-slate-200">
                        <span className="truncate max-w-[200px]">{newCargoForm.mandateProofName}</span>
                        <button
                          type="button"
                          data-allow-charterer-60="true"
                          onClick={() => setNewCargoForm({ ...newCargoForm, mandateProofFile: null, mandateProofName: '' })}
                          className="text-slate-400 hover:text-rose-600 font-bold ml-1 cursor-pointer"
                          title="Eliminar archivo"
                        >
                          ✕
                        </button>
                      </div>
                    )}
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">
                    {tPortal('Sube mandato, contrato de venta o LOI (PDF/JPG/PNG, máx. 3 MB). Puedes tachar precios FOB/CIF, datos bancarios o teléfonos; deja visibles ruta, tonelaje, laycan y firma/sello para validar la carga.', lang)}
                  </p>
                </div>

                {/* Cuadro de alerta destacado si se intentó publicar sin prueba */}
                {showUnverifiedWarning && (
                  <div className="p-3.5 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-900 space-y-2.5">
                    <p className="text-xs font-semibold leading-relaxed">
                      {tPortal('⚠️ PUBLICACIÓN SIN VERIFICAR: No has adjuntado prueba documental de Principal directo ni de Broker con mandato. Si publicas sin esta prueba, los armadores recibirán una alarma de publicación sin verificar, rechazarán cotizar tu solicitud y podrán bloquearte de forma permanente, impidiéndote recibir futuras ofertas de armadores de confianza.', lang)}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        data-allow-charterer-60="true"
                        onClick={() => modalProofInputRef.current?.click()}
                        className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                      >
                        <span>📎</span>
                        <span>{tPortal('Adjuntar prueba ahora', lang)}</span>
                      </button>
                      <button
                        type="button"
                        data-allow-charterer-60="true"
                        onClick={() => {
                          try { desbloquearAudioProactivoMadre(); } catch (_) {}
                          handleQuickPublishSubmit(null, true);
                        }}
                        className="px-3.5 py-1.5 rounded-xl bg-white hover:bg-amber-100 text-amber-800 border border-amber-300 font-bold text-xs transition cursor-pointer"
                      >
                        <span>{tPortal('Publicar sin verificar bajo mi responsabilidad', lang)}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Botones de pie siempre visibles */}
            <div className="shrink-0 px-6 py-3.5 border-t border-slate-200 bg-slate-50/90 flex items-center justify-between gap-3 text-xs">
              <button
                type="button"
                data-allow-charterer-60="true"
                onClick={() => {
                  setIsNewCargoModalOpen(false);
                  setIsKycModalOpen(true);
                }}
                className="text-blue-600 hover:text-blue-800 text-[11px] leading-tight text-left font-bold cursor-pointer"
              >
                {tPortal('¿No has subido tu expediente KYC? Pulsa aquí', lang)}
              </button>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-allow-charterer-60="true"
                  onClick={() => setIsNewCargoModalOpen(false)}
                  className="px-3 py-1.5 text-xs rounded-lg whitespace-nowrap shrink-0 border border-slate-300 text-slate-600 font-bold hover:bg-slate-50 cursor-pointer"
                >
                  {tPortal('Cancelar', lang)}
                </button>

                <button
                  type="submit"
                  data-allow-charterer-60="true"
                  data-solid-action="true"
                  disabled={isSubmittingCargo}
                  onClick={() => {
                    try { desbloquearAudioProactivoMadre(); } catch (_) {}
                  }}
                  style={{ backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#1d4ed8' }}
                  className="sc-btn-solid-blue px-3 py-1.5 text-xs rounded-lg whitespace-nowrap shrink-0 bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-xs disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                >
                  <span className="!text-white" style={{ color: '#ffffff' }}>
                    {isSubmittingCargo ? tPortal('Publicando...', lang) : tPortal('Publicar Carga', lang)}
                  </span>
                </button>
              </div>
            </div>
            </form>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------------- */}
      {/* 5. MODAL ONBOARDING KYC (REUTILIZADO)                                */}
      {/* ------------------------------------------------------------------- */}
      {isKycModalOpen && (
        <ShipperKycOnboardingModal
          isOpen={isKycModalOpen}
          initialData={company}
          onClose={() => setIsKycModalOpen(false)}
          onCreated={() => {
            setIsKycModalOpen(false);
            loadPortalData(true);
          }}
        />
      )}

      {/* ------------------------------------------------------------------- */}
      {/* 6. MODAL GLOBAL "MEJORA TU PLAN" (PLAN 60 €) VIA CREATEPORTAL       */}
      {/* ------------------------------------------------------------------- */}
      {upgradeModal.isOpen && typeof document !== 'undefined' && createPortal(
        <div
          id="plan-upgrade-modal-root"
          data-modal-backdrop="true"
          data-allow-charterer-60="true"
          data-plan-gate-exempt="true"
          className="sc-modal-backdrop fixed inset-0 z-100 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs select-none"
        >
          <div
            data-allow-charterer-60="true"
            data-plan-gate-exempt="true"
            className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden flex flex-col text-slate-800"
          >
            {/* Header del Modal */}
            <div className="p-6 bg-linear-to-r from-blue-900 to-indigo-900 text-white flex items-start justify-between">
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-400 text-slate-950">
                  <span>🔒</span>
                  <span>FUNCIÓN NO INCLUIDA</span>
                </span>
                <h3 className="text-lg font-black tracking-tight mt-1">
                  Mejora tu suscripción a SeaCharter
                </h3>
                <p className="text-xs text-blue-200">
                  El módulo <strong className="text-white">"{upgradeModal.moduleLabel}"</strong> requiere un plan superior.
                </p>
              </div>

              <button
                type="button"
                data-allow-charterer-60="true"
                onClick={() => setUpgradeModal({ ...upgradeModal, isOpen: false, feedbackMessage: '' })}
                className="text-blue-300 hover:text-white font-bold text-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Cuerpo Comparativo */}
            <div className="p-6 space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3">
                {/* Plan actual */}
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Tu Plan Actual</span>
                  <strong className="block text-slate-900 font-bold text-sm">{tPortal('Plan Publicación de Cargas', lang)}</strong>
                  <ul className="space-y-1.5 text-[11px] text-slate-600">
                    <li className="flex items-center gap-1.5 text-emerald-700">
                      <span>✓</span>
                      <span>Publicación de cargas a armadores</span>
                    </li>
                    <li className="flex items-center gap-1.5 text-emerald-700">
                      <span>✓</span>
                      <span>Recepción de ofertas de flete</span>
                    </li>
                    <li className="flex items-center gap-1.5 text-emerald-700">
                      <span>✓</span>
                      <span>Bóveda KYC y sello en DataBridge</span>
                    </li>
                    <li className="flex items-center gap-1.5 text-slate-400 line-through">
                      <span>✕</span>
                      <span>Calculadora de viajes / TCE</span>
                    </li>
                    <li className="flex items-center gap-1.5 text-slate-400 line-through">
                      <span>✕</span>
                      <span>DataBridge Hub y LandCharter</span>
                    </li>
                  </ul>
                </div>

                {/* Planes Superiores */}
                <div className="p-3.5 rounded-2xl bg-blue-50/60 border border-blue-200 space-y-2">
                  <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider block">Planes Recomendados</span>
                  <strong className="block text-blue-950 font-bold text-sm">Fletador Básico / PRO</strong>
                  <ul className="space-y-1.5 text-[11px] text-blue-900">
                    <li className="flex items-center gap-1.5 font-semibold">
                      <span>⭐</span>
                      <span>Calculadora de fletes, TCE y bunker</span>
                    </li>
                    <li className="flex items-center gap-1.5 font-semibold">
                      <span>⭐</span>
                      <span>Acceso directo a DataBridge Hub</span>
                    </li>
                    <li className="flex items-center gap-1.5 font-semibold">
                      <span>⭐</span>
                      <span>Tránsito terrestre multimodal LandCharter</span>
                    </li>
                    <li className="flex items-center gap-1.5 font-semibold">
                      <span>⭐</span>
                      <span>Simulación de estiba y planos H18</span>
                    </li>
                  </ul>
                </div>
              </div>

              {/* Mensaje de Feedback al pulsar botón */}
              {upgradeModal.feedbackMessage ? (
                <div className="p-3 bg-emerald-50 border border-emerald-300 text-emerald-800 rounded-xl text-xs font-semibold">
                  {upgradeModal.feedbackMessage}
                </div>
              ) : (
                <p className="text-[11px] text-slate-500 text-center">
                  Al actualizar tu cuenta, desbloquearás de inmediato todos los motores analíticos de SeaCharter Core PRO.
                </p>
              )}
            </div>

            {/* Pie de Acciones */}
            <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
              <button
                type="button"
                data-allow-charterer-60="true"
                onClick={() => {
                  setUpgradeModal({ ...upgradeModal, isOpen: false, feedbackMessage: '' });
                  setActiveTab('inquiries');
                }}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-100 transition text-xs cursor-pointer"
              >
                ← Volver a Mis Cargas
              </button>

              <button
                type="button"
                data-allow-charterer-60="true"
                data-upgrade-hook="charterer-plan-upgrade"
                onClick={() => {
                  setUpgradeModal({
                    ...upgradeModal,
                    feedbackMessage: '🚀 Solicitud de mejora recibida. Cuando el VPS esté activo, se abrirá la pasarela de suscripción para completar la activación instantánea.',
                  });
                }}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-xs transition text-xs flex items-center gap-2 cursor-pointer"
              >
                <span>🚀</span>
                <span>Mejorar mi plan</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ------------------------------------------------------------------- */}
      {/* MODAL CIEGO DE FICHA TÉCNICA DEL BUQUE (ANTI-BYPASS)                */}
      {/* ------------------------------------------------------------------- */}
      {activeBlindSpecVessel && typeof document !== 'undefined' && createPortal(
        <div
          data-allow-charterer-60="true"
          data-plan-gate-exempt="true"
          data-modal-backdrop="true"
          className="sc-modal-backdrop fixed inset-0 z-[99990] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div
            data-allow-charterer-60="true"
            data-plan-gate-exempt="true"
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[calc(100vh-116px)] flex flex-col overflow-hidden text-sm sm:text-base text-slate-800"
          >
            {/* Cabecera */}
            <div data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-100 bg-slate-50 flex items-start justify-between gap-3 w-full shrink-0">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base sm:text-lg font-black text-slate-900 uppercase tracking-wide flex items-center gap-1.5">
                    <span>🚢</span>
                    <span>
                      {tPortal(
                        activeBlindSpecVessel.vessel?.vessel_name ||
                          `Buque Verificado #${(activeBlindSpecVessel.idx ?? 0) + 1}`,
                        lang
                      )}
                    </span>
                  </h3>
                  <span
                    className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${
                      activeBlindSpecVessel.vessel?.dispatch_readiness === 'PORTAL_OWNER'
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                        : activeBlindSpecVessel.vessel?.dispatch_readiness === 'CRM_EMAIL_READY'
                        ? 'bg-blue-100 text-blue-800 border border-blue-300'
                        : 'bg-slate-100 text-slate-700 border border-slate-200'
                    }`}
                  >
                    {tPortal(
                      activeBlindSpecVessel.vessel?.readiness_label ||
                        (activeBlindSpecVessel.vessel?.dispatch_readiness === 'PORTAL_OWNER'
                          ? 'Armador en Portal'
                          : activeBlindSpecVessel.vessel?.dispatch_readiness === 'CRM_EMAIL_READY'
                          ? 'Red Directa SeaCharter'
                          : 'Mercado AIS'),
                      lang
                    )}
                  </span>
                  <span className="px-2 py-0.5 rounded-md text-xs font-bold bg-amber-100 text-amber-900 border border-amber-300">
                    🔒 {tPortal('MODO CIEGO PROTEGIDO (ANTI-BYPASS)', lang)}
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-slate-500 font-medium">
                  {activeBlindSpecVessel.vessel?.vessel_type || 'General Cargo / Bulk'}
                </p>
              </div>
              <button
                type="button"
                data-allow-charterer-60="true"
                onClick={() => setActiveBlindSpecVessel(null)}
                className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-700 font-bold text-lg cursor-pointer p-1"
              >
                ✕
              </button>
            </div>

            {/* Contenido con scroll */}
            <div className="p-6 space-y-5 overflow-y-auto flex-1">
              {/* BLOQUE 1 - Posición y Estado Operativo */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3 flex items-center gap-1.5">
                  <span>📍</span>
                  <span>{tPortal('Posición y Estado Operativo', lang)}</span>
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                  <div>
                    <span className="text-xs text-slate-500 block">{tPortal('Distancia POL', lang)}</span>
                    <span className="font-mono font-bold text-blue-700">
                      {activeBlindSpecVessel.vessel?.distance_nm != null
                        ? `${activeBlindSpecVessel.vessel.distance_nm} NM`
                        : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">{tPortal('Lastre Estimado', lang)}</span>
                    <span className="font-mono font-bold text-slate-800">
                      {activeBlindSpecVessel.vessel?.ballast_days != null
                        ? `~${activeBlindSpecVessel.vessel.ballast_days} ${tPortal('días', lang)}`
                        : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">{tPortal('Estado', lang)}</span>
                    <span className="font-bold text-slate-800">
                      {activeBlindSpecVessel.vessel?.load_condition === 'BALLAST'
                        ? tPortal('📦 En lastre (est. AIS)', lang)
                        : activeBlindSpecVessel.vessel?.load_condition === 'PARTIAL'
                        ? tPortal('⚖ Carga parcial (est.)', lang)
                        : activeBlindSpecVessel.vessel?.load_condition === 'LADEN'
                        ? tPortal('🚢 Cargado (est. AIS)', lang)
                        : tPortal('Operativo', lang)}
                      {activeBlindSpecVessel.vessel?.is_anchored ? ` · ${tPortal('⚓ Fondeado', lang)}` : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">{tPortal('Calado actual AIS / Máx', lang)}</span>
                    <span className="font-mono font-bold text-slate-800">
                      {activeBlindSpecVessel.vessel?.blind_specs?.current_draught_m != null
                        ? `${activeBlindSpecVessel.vessel.blind_specs.current_draught_m} m`
                        : tPortal('No reportado', lang)}{' '}
                      /{' '}
                      {activeBlindSpecVessel.vessel?.blind_specs?.draft_max_m != null
                        ? `${activeBlindSpecVessel.vessel.blind_specs.draft_max_m} m`
                        : activeBlindSpecVessel.vessel?.draft_meters != null
                        ? `${activeBlindSpecVessel.vessel.draft_meters} m`
                        : '—'}
                    </span>
                  </div>
                </div>
              </div>

              {/* BLOQUE 2 - Dimensiones de Muelle (aprox.) */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3 flex items-center gap-1.5">
                  <span>📐</span>
                  <span>{tPortal('Dimensiones de Muelle (aprox.)', lang)}</span>
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                  <div>
                    <span className="text-xs text-slate-500 block">DWT</span>
                    <span className="font-mono font-bold text-slate-800">
                      {activeBlindSpecVessel.vessel?.dwt
                        ? `${Number(activeBlindSpecVessel.vessel.dwt).toLocaleString()} MT`
                        : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">{tPortal('Calado Máx', lang)}</span>
                    <span className="font-mono font-bold text-slate-800">
                      {activeBlindSpecVessel.vessel?.blind_specs?.draft_max_m != null
                        ? `${activeBlindSpecVessel.vessel.blind_specs.draft_max_m} m`
                        : activeBlindSpecVessel.vessel?.draft_meters != null
                        ? `${activeBlindSpecVessel.vessel.draft_meters} m`
                        : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">{tPortal('Eslora aprox. (LOA)', lang)}</span>
                    <span className="font-mono font-bold text-slate-800">
                      {activeBlindSpecVessel.vessel?.blind_specs?.loa_approx_m != null
                        ? `~${activeBlindSpecVessel.vessel.blind_specs.loa_approx_m} m`
                        : tPortal('Consultar en oferta', lang)}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">{tPortal('Manga aprox. (Beam)', lang)}</span>
                    <span className="font-mono font-bold text-slate-800">
                      {activeBlindSpecVessel.vessel?.blind_specs?.beam_approx_m != null
                        ? `~${activeBlindSpecVessel.vessel.blind_specs.beam_approx_m} m`
                        : tPortal('Consultar en oferta', lang)}
                    </span>
                  </div>
                </div>
              </div>

              {/* BLOQUE 3 - Equipo y Capacidad de Carga */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3 flex items-center gap-1.5">
                  <span>🏗️</span>
                  <span>{tPortal('Equipo y Capacidad de Carga', lang)}</span>
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                  <div>
                    <span className="text-xs text-slate-500 block">{tPortal('Grúas / Gear', lang)}</span>
                    <span className="font-bold text-slate-800">
                      {activeBlindSpecVessel.vessel?.blind_specs?.gear_summary
                        ? tPortal(activeBlindSpecVessel.vessel.blind_specs.gear_summary, lang)
                        : activeBlindSpecVessel.vessel?.blind_specs?.geared === false
                        ? tPortal('Gearless', lang)
                        : activeBlindSpecVessel.vessel?.blind_specs?.geared === true
                        ? tPortal('Geared', lang)
                        : tPortal('Consultar en oferta', lang)}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">{tPortal('Bodegas / Escotillas', lang)}</span>
                    <span className="font-mono font-bold text-slate-800">
                      {activeBlindSpecVessel.vessel?.blind_specs?.holds_count != null ||
                      activeBlindSpecVessel.vessel?.blind_specs?.hatches_count != null
                        ? `${activeBlindSpecVessel.vessel?.blind_specs?.holds_count ?? '—'} / ${activeBlindSpecVessel.vessel?.blind_specs?.hatches_count ?? '—'}`
                        : activeBlindSpecVessel.vessel?.blind_specs?.box_shaped
                        ? tPortal('Bodega Box / Abierta', lang)
                        : tPortal('Consultar en oferta', lang)}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">{tPortal('Capacidad Grain aprox.', lang)}</span>
                    <span className="font-mono font-bold text-slate-800">
                      {activeBlindSpecVessel.vessel?.blind_specs?.grain_cbm_approx != null
                        ? `~${Number(activeBlindSpecVessel.vessel.blind_specs.grain_cbm_approx).toLocaleString()} m³`
                        : tPortal('Consultar en oferta', lang)}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">{tPortal('Capacidad Bale aprox.', lang)}</span>
                    <span className="font-mono font-bold text-slate-800">
                      {activeBlindSpecVessel.vessel?.blind_specs?.bale_cbm_approx != null
                        ? `~${Number(activeBlindSpecVessel.vessel.blind_specs.bale_cbm_approx).toLocaleString()} m³`
                        : tPortal('Consultar en oferta', lang)}
                    </span>
                  </div>
                </div>
              </div>

              {/* BLOQUE 4 - Perfil de Seguro y Vetting */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3 flex items-center gap-1.5">
                  <span>🛡️</span>
                  <span>{tPortal('Perfil de Seguro y Vetting', lang)}</span>
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
                  <div>
                    <span className="text-xs text-slate-500 block">{tPortal('Tramo de Edad', lang)}</span>
                    <span className="font-bold text-slate-800">
                      {activeBlindSpecVessel.vessel?.blind_specs?.age_bracket
                        ? tPortal(
                            activeBlindSpecVessel.vessel.blind_specs.age_bracket === '< 10'
                              ? '< 10 años'
                              : activeBlindSpecVessel.vessel.blind_specs.age_bracket === '10-15'
                              ? '10–15 años'
                              : activeBlindSpecVessel.vessel.blind_specs.age_bracket === '15-20'
                              ? '15–20 años'
                              : '> 20 años',
                            lang
                          )
                        : tPortal('Consultar en oferta', lang)}
                    </span>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 block">{tPortal('Clasificación', lang)}</span>
                    <span className="font-bold text-slate-800">
                      {activeBlindSpecVessel.vessel?.blind_specs?.iacs_classed === true
                        ? tPortal('IACS Verificada', lang)
                        : activeBlindSpecVessel.vessel?.blind_specs?.iacs_classed === false
                        ? tPortal('No IACS / En revisión', lang)
                        : tPortal('Por confirmar', lang)}
                    </span>
                  </div>
                  {activeBlindSpecVessel.vessel?.blind_specs?.box_shaped && (
                    <div>
                      <span className="text-xs text-slate-500 block">{tPortal('Diseño de Bodega', lang)}</span>
                      <span className="font-bold text-slate-800">{tPortal('Bodega Box-Shaped', lang)}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* AVISO DE CONFIDENCIALIDAD */}
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-3">
                <span className="text-lg">🔒</span>
                <p className="text-xs sm:text-sm text-amber-900 leading-relaxed">
                  {tPortal(
                    'El nombre del buque, matrícula oficial, pabellón y datos de contacto del armador permanecen protegidos y se revelan únicamente tras la aceptación mutua de la cotización (Double Opt-In).',
                    lang
                  )}
                </p>
              </div>
            </div>

            {/* PIE DEL MODAL */}
            <div className="shrink-0 px-6 py-3.5 border-t border-slate-200 bg-slate-50/90 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setActiveBlindSpecVessel(null)}
                className="py-2.5 px-4 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-sm transition cursor-pointer"
              >
                {tPortal('Cerrar', lang)}
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetVessel = activeBlindSpecVessel.vessel;
                  setActiveBlindSpecVessel(null);
                  handleRequestQuoteFromVessel(targetVessel);
                }}
                className="py-2.5 px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-xs transition flex items-center gap-2 cursor-pointer"
              >
                <span>✉️</span>
                <span>{tPortal('Solicitar Cotización para este Buque', lang)}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Input oculto para adjuntar prueba documental a posteriori desde las tarjetas */}
      <input
        ref={cardProofInputRef}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png"
        onChange={handleCardProofSelected}
        className="hidden"
      />

      {/* ========================================================================= */}
      {/* MODAL: ENVIAR DETALLES OPERATIVOS Y C/P (SISTEMA)                         */}
      {/* ========================================================================= */}
      {chartererDetailsModalOpen && selectedShipperInquiry && typeof document !== 'undefined' && createPortal(
        <div
          data-modal-backdrop="true"
          data-allow-charterer-60="true"
          data-plan-gate-exempt="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 backdrop-blur-xs overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div
            data-allow-charterer-60="true"
            data-plan-gate-exempt="true"
            style={{ width: '94vw', maxWidth: '1850px', maxHeight: '92vh' }}
            className="bg-white border border-slate-200 rounded-3xl w-[95vw] max-w-7xl max-h-[92vh] shadow-2xl flex flex-col overflow-hidden text-slate-800 animate-in fade-in zoom-in-95 duration-150"
          >
            {/* Header */}
            <div data-modal-header="true" className="sc-modal-header px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-emerald-50 via-white to-indigo-50/40 w-full shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-lg shrink-0">
                  <i className="fa-solid fa-file-contract"></i>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-black text-slate-900 truncate">
                      Enviar Detalles Operativos y C/P (Sistema)
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 shrink-0">
                      Entorno Cerrado
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 truncate">
                    Formalización de términos y datos de fletador para emisión de Fixture Recap & Charter Party GENCON 94
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setChartererDetailsModalOpen(false)}
                className="sc-modal-close-btn ml-auto shrink-0 w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-700 flex items-center justify-center transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Body en 2 Columnas */}
            <form onSubmit={handleSubmitChartererDetailsForm} className="flex-1 overflow-y-auto p-6 flex flex-col">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 flex-1">
                {/* Columna Izquierda (lg:col-span-7): Datos de Empresa y Restricciones */}
                <div className="lg:col-span-7 space-y-4">
                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                        1. Identidad Legal del Fletador (Charterer)
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <i className="fa-solid fa-circle-check text-emerald-600"></i>
                        <span>✓ Datos de empresa y carga autocompletados desde tu perfil inscrito</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="col-span-2 sm:col-span-1">
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Razón Social / C/P Party *
                        </label>
                        <input
                          type="text"
                          required
                          value={detailsFormData.companyName}
                          onChange={(e) => setDetailsFormData({ ...detailsFormData, companyName: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-bold text-slate-900"
                          placeholder="Nombre formal de tu empresa"
                        />
                      </div>
                      <div className="col-span-2 sm:col-span-1">
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          NIF / VAT / Tax ID *
                        </label>
                        <input
                          type="text"
                          required
                          value={detailsFormData.vatNumber}
                          onChange={(e) => setDetailsFormData({ ...detailsFormData, vatNumber: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-mono font-bold text-slate-900"
                          placeholder="ej. ESB99887766"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Domicilio Fiscal Completo
                        </label>
                        <input
                          type="text"
                          value={detailsFormData.fiscalAddress}
                          onChange={(e) => setDetailsFormData({ ...detailsFormData, fiscalAddress: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900"
                          placeholder="Calle, número, CP, Ciudad y País"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Contacto Operativo 24/7 (Email & Teléfono)
                        </label>
                        <input
                          type="text"
                          value={detailsFormData.contact247}
                          onChange={(e) => setDetailsFormData({ ...detailsFormData, contact247: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-mono text-slate-900"
                          placeholder="ops@empresa.com / +34 912 345 678"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                      2. Restricciones Portuarias & Cláusulas Solicitadas
                    </span>

                    <div className="space-y-3 text-xs">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Restricciones de Calado, Eslora y Terminal (POL y POD)
                        </label>
                        <textarea
                          rows={2}
                          value={detailsFormData.restrictions}
                          onChange={(e) => setDetailsFormData({ ...detailsFormData, restrictions: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900"
                          placeholder="ej. Calado máx. 10.5m en POL Muelle Sur; LOA máx. 140m en POD."
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Cláusulas Solicitadas (Rider Clauses del Cargador)
                        </label>
                        <textarea
                          rows={3}
                          value={detailsFormData.requestedClauses}
                          onChange={(e) => setDetailsFormData({ ...detailsFormData, requestedClauses: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs text-slate-900 font-mono"
                          placeholder="Introduce una cláusula por línea (ej. Certificado de limpieza de bodegas previo al embarque)..."
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Columna Derecha (lg:col-span-5): Resumen de la Carga & Términos */}
                <div className="lg:col-span-5 space-y-4">
                  <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                      3. Resumen de la Operación en Firme
                    </span>

                    <div className="p-3.5 bg-white rounded-xl border border-slate-200 space-y-2 text-xs">
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500 font-semibold">Ruta:</span>
                        <span className="font-bold text-slate-900">{selectedShipperInquiry.polName} &rarr; {selectedShipperInquiry.podName}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500 font-semibold">Mercancía:</span>
                        <span className="font-bold text-slate-900">{selectedShipperInquiry.cargoProduct}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500 font-semibold">Cantidad:</span>
                        <span className="font-mono font-bold text-indigo-700">{Number(selectedShipperInquiry.cargoQtyMt).toLocaleString()} MT</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-slate-500 font-semibold">Tarifa Acordada:</span>
                        <span className="font-mono font-bold text-emerald-700">${selectedShipperInquiry.ownerResponse?.quoteFreightUsd || selectedShipperInquiry.quotedFreightRate || 0} USD/MT</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Términos Flete
                        </label>
                        <input
                          type="text"
                          value={detailsFormData.freightTerms}
                          onChange={(e) => setDetailsFormData({ ...detailsFormData, freightTerms: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2 text-xs font-bold text-slate-800"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Ritmo Carga POL
                        </label>
                        <input
                          type="text"
                          value={detailsFormData.loadRate}
                          onChange={(e) => setDetailsFormData({ ...detailsFormData, loadRate: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2 text-xs font-mono text-slate-800"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] font-bold uppercase text-slate-600 mb-1">
                          Ritmo Descarga POD
                        </label>
                        <input
                          type="text"
                          value={detailsFormData.dischargeRate}
                          onChange={(e) => setDetailsFormData({ ...detailsFormData, dischargeRate: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl p-2 text-xs font-mono text-slate-800"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-200 text-xs text-indigo-900 space-y-1.5">
                    <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                      <i className="fa-solid fa-shield-halved text-indigo-700"></i>
                      <span>Garantía de Circuito Cerrado SeaCharter</span>
                    </div>
                    <p className="text-[11px] leading-relaxed">
                      Al enviar estos detalles, el Bróker preparará el borrador formal de Recap y solicitará la nominación definitiva del buque al Armador sin intermediarios no auditados.
                    </p>
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="pt-4 mt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <a
                  href={`mailto:${selectedShipperInquiry.ownerContactSnapshot?.email || ''}?subject=${encodeURIComponent(`[SeaCharter Core PRO] Detalles de Carga y C/P - ${selectedShipperInquiry.polName} / ${selectedShipperInquiry.podName} - ${selectedShipperInquiry.cargoQtyMt} MT`)}&body=${encodeURIComponent(buildBrokerCargoDetailsEmailText(selectedShipperInquiry))}`}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  title="Enviar también copia por Email (Opcional)"
                >
                  <i className="fa-regular fa-envelope text-slate-500"></i>
                  <span>Enviar también copia por Email</span>
                </a>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setChartererDetailsModalOpen(false)}
                    className="px-4 py-2 rounded-xl text-slate-600 hover:bg-slate-100 text-xs font-bold transition cursor-pointer"
                  >
                    Cancelar
                  </button>

                  <button
                    type="submit"
                    disabled={isSubmittingWorkflowAction}
                    className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs transition shadow-xs flex items-center gap-2 cursor-pointer"
                  >
                    {isSubmittingWorkflowAction ? (
                      <>
                        <i className="fa-solid fa-spinner fa-spin"></i>
                        <span>Transmitiendo al Sistema...</span>
                      </>
                    ) : (
                      <>
                        <i className="fa-solid fa-check"></i>
                        <span>Enviar Detalles Operativos y C/P (Sistema)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* MODAL: SOLICITAR AJUSTE EN RECAP                                          */}
      {/* ========================================================================= */}
      {recapAdjustModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          data-modal-backdrop="true"
          data-allow-charterer-60="true"
          data-plan-gate-exempt="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div
            data-allow-charterer-60="true"
            data-plan-gate-exempt="true"
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg p-6 space-y-4 text-slate-800 animate-in fade-in zoom-in-95 duration-150"
          >
            <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <span>✏️</span>
              <span>Solicitar Ajuste en Fixture Recap</span>
            </h4>
            <p className="text-xs text-slate-600">
              Indica qué cláusulas, ritmos o términos necesitas que el bróker ajuste antes de aceptar el Recap.
            </p>
            <textarea
              rows={4}
              required
              value={recapAdjustmentRemarks}
              onChange={(e) => setRecapAdjustmentRemarks(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-xs text-slate-900 focus:bg-white"
              placeholder="Detalla las modificaciones requeridas..."
            />
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setRecapAdjustModalOpen(false)}
                data-plan-gate-exempt="true"
                data-allow-charterer-60="true"
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleChartererSubmitAdjustment}
                disabled={isSubmittingWorkflowAction}
                data-plan-gate-exempt="true"
                data-allow-charterer-60="true"
                className="px-4 py-2 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 text-white transition shadow-xs cursor-pointer"
              >
                Enviar Solicitud de Ajuste
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* ========================================================================= */}
      {/* MODAL: SOLICITAR CORRECCIÓN EN CHARTER PARTY                              */}
      {/* ========================================================================= */}
      {cpCorrectionModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          data-modal-backdrop="true"
          data-allow-charterer-60="true"
          data-plan-gate-exempt="true"
          className="sc-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div
            data-allow-charterer-60="true"
            data-plan-gate-exempt="true"
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg p-6 space-y-4 text-slate-800 animate-in fade-in zoom-in-95 duration-150"
          >
            <h4 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <span>✏️</span>
              <span>Solicitar Corrección en Charter Party (GENCON 94)</span>
            </h4>
            <p className="text-xs text-slate-600">
              {(() => {
                const currentWf = inquiryWorkflowsMap[selectedShipperInquiryId];
                const inq = selectedShipperInquiry;
                const isDirect = currentWf?.channel_mode === 'DIRECT' || (!inq?.broker_fixture_id && !inq?.brokerFixtureId && currentWf?.channel_mode !== 'BROKER');
                return isDirect
                  ? 'Describe los puntos o enmiendas que el armador debe corregir en la póliza contractual.'
                  : 'Describe los puntos o enmiendas que el bróker debe corregir en la póliza contractual.';
              })()}
            </p>
            <textarea
              rows={4}
              required
              value={cpCorrectionRemarks}
              onChange={(e) => setCpCorrectionRemarks(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 text-xs text-slate-900 focus:bg-white"
              placeholder="Detalla las cláusulas a corregir..."
            />
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setCpCorrectionModalOpen(false)}
                data-plan-gate-exempt="true"
                data-allow-charterer-60="true"
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => {
                  const currentWf = inquiryWorkflowsMap[selectedShipperInquiryId];
                  if (currentWf) {
                    handleChartererVerifyCp(currentWf.id, false, cpCorrectionRemarks);
                  }
                }}
                disabled={isSubmittingWorkflowAction}
                data-plan-gate-exempt="true"
                data-allow-charterer-60="true"
                className="px-4 py-2 rounded-xl text-xs font-black bg-rose-600 hover:bg-rose-700 text-white transition shadow-xs cursor-pointer"
              >
                {(() => {
                  const currentWf = inquiryWorkflowsMap[selectedShipperInquiryId];
                  const inq = selectedShipperInquiry;
                  const isDirect = currentWf?.channel_mode === 'DIRECT' || (!inq?.broker_fixture_id && !inq?.brokerFixtureId && currentWf?.channel_mode !== 'BROKER');
                  return isDirect ? tPortal('Enviar Observaciones al Armador', lang) : tPortal('Enviar Observaciones al Bróker', lang);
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
        userRole="CHARTERER"
      />
      <PostFixtureLaytimeDrawer
        isOpen={Boolean(postFixtureCargo)}
        onClose={() => setPostFixtureCargo(null)}
        cargo={postFixtureCargo}
        userRole="CHARTERER"
      />
    </div>
  );
}

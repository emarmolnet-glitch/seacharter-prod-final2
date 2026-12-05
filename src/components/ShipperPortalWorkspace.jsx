import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import ShipperKycOnboardingModal from './ShipperKycOnboardingModal.jsx';
import OwnerChartererTrustBadge from './OwnerChartererTrustBadge.jsx';
import { maritimeAlert, maritimeConfirm } from '../utils/maritimeDialogs.mjs';
import { useCommercialPortalLang, tPortal, getMaritimeApiHeaders } from '../i18n/commercialPortalI18n.mjs';

export const ALLOWED_LAYTIME_TERMS = ['SHINC', 'SHEX', 'SHEX UU', 'SHEX EIU', 'FHEX', 'FHEX UU', 'WWD SHINC', 'WWD SHEX'];
export const ALLOWED_FREIGHT_TERMS = ['FIOS', 'FIOST', 'FIO', 'FILO', 'LIFO', 'LINER'];

export default function ShipperPortalWorkspace() {
  const { lang } = useCommercialPortalLang();
  const [profile, setProfile] = useState(null);
  const [inquiries, setInquiries] = useState([]);
  const [stats, setStats] = useState({ total: 0, pending: 0, quoted: 0, rejected: 0 });
  const [activeTab, setActiveTab] = useState('inquiries'); // 'inquiries' | 'kyc'
  const [inquiryFilter, setInquiryFilter] = useState('ALL'); // 'ALL' | 'PENDING' | 'QUOTED' | 'REJECTED'
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncingKyc, setIsSyncingKyc] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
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
    isActiveCargo: false,
    shipperRole: 'PRINCIPAL', // 'PRINCIPAL' | 'BROKER_MANDATE'
    mandateProofFile: null,
    mandateProofName: '',
    mandateProofData: null,
    mandateProofMime: null,
    mandateProofSize: null,
  });
  const [isSubmittingCargo, setIsSubmittingCargo] = useState(false);
  const [cargoSubmitError, setCargoSubmitError] = useState('');

  // Safe fetch helper
  const fetchJsonSafe = async (url, options = {}) => {
    const isCrossOrigin = typeof url === 'string' && /^https?:\/\//i.test(url) && (typeof window !== 'undefined' ? !url.startsWith(window.location.origin) : true);
    const apiHeaders = (!isCrossOrigin && typeof getMaritimeApiHeaders === 'function') ? getMaritimeApiHeaders() : {};
    const res = await fetch(url, {
      ...options,
      headers: {
        Accept: 'application/json',
        ...apiHeaders,
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || `Error ${res.status}: ${res.statusText}`);
    }
    return res.json();
  };

  // Load portal data (profile + inquiries)
  const loadPortalData = useCallback(async (orgIdOverride = '') => {
    setIsLoading(true);
    setErrorMsg('');
    try {
      const orgParam = orgIdOverride || selectedOrgId ? `?organization_id=${encodeURIComponent(orgIdOverride || selectedOrgId)}` : '';
      
      // 1. Profile
      const profData = await fetchJsonSafe(`/api/v1/charterer/profile${orgParam}`);
      if (profData?.success) {
        setProfile(profData);
        if (Array.isArray(profData.availableChartererOrgs)) {
          setAvailableOrgs(profData.availableChartererOrgs);
        }
      }

      // 2. Inquiries
      const inqData = await fetchJsonSafe(`/api/v1/charterer/inquiries${orgParam}`);
      if (inqData?.success) {
        setInquiries(inqData.inquiries || []);
        if (inqData.stats) {
          setStats(inqData.stats);
        }
      }
    } catch (err) {
      console.error('[ShipperPortal] Error cargando datos:', err);
      setErrorMsg(err.message || 'No se pudieron recuperar los datos del portal.');
    } finally {
      setIsLoading(false);
    }
  }, [selectedOrgId]);

  // Initial load
  useEffect(() => {
    loadPortalData();
  }, [loadPortalData]);

  // Sincronización reactiva automática con Portal Armador (CustomEvent + BroadcastChannel)
  useEffect(() => {
    const handleInquiriesUpdated = () => {
      loadPortalData();
    };

    window.addEventListener('seacharter:inquiries-updated', handleInquiriesUpdated);

    let channel = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel('seacharter_inquiries_sync');
        channel.onmessage = () => {
          loadPortalData();
        };
      }
    } catch (bcErr) {
      console.warn('[ShipperPortal] BroadcastChannel sync notice:', bcErr);
    }

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        loadPortalData();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      window.removeEventListener('seacharter:inquiries-updated', handleInquiriesUpdated);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (channel) {
        channel.close();
      }
    };
  }, [loadPortalData]);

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
    try {
      const orgParam = selectedOrgId ? `&organization_id=${encodeURIComponent(selectedOrgId)}` : '';
      const res = await fetchJsonSafe(`/api/v1/charterer/profile?refreshKyc=1${orgParam}`);
      if (res?.success) {
        setProfile(res);
        if (res.synced) {
          setSyncNotice('✅ Expediente KYC sincronizado exitosamente con Bóveda DataBridge.');
        } else {
          setSyncNotice('ℹ️ Datos locales conservados. DataBridge aún no tiene una ficha validada para esta entidad.');
        }
      }
    } catch (err) {
      setSyncNotice(`⚠️ Error en sincronización: ${err.message || 'Fallo de conexión'}`);
    } finally {
      setIsSyncingKyc(false);
    }
  };

  // Quick Submit Cargo
  const handleQuickPublishSubmit = async (e, bypassUnverified = false) => {
    if (e && e.preventDefault) e.preventDefault();
    setCargoSubmitError('');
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
          is_active_cargo: true,
          shipper_role: newCargoForm.shipperRole,
          verification_status: verificationStatus,
          mandate_proof_name: newCargoForm.mandateProofName || null,
          mandate_proof_data: newCargoForm.mandateProofData || null,
          mandate_proof_mime: newCargoForm.mandateProofMime || null,
          mandate_proof_size: newCargoForm.mandateProofSize || null,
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
          isActiveCargo: false,
          shipperRole: 'PRINCIPAL',
          mandateProofFile: null,
          mandateProofName: '',
          mandateProofData: null,
          mandateProofMime: null,
          mandateProofSize: null,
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
    const promptText = lang === 'en'
      ? "Confirm offer acceptance under 'Subject to Recap / Stem'? The shipowner will receive an immediate notification and direct contact will be unlocked upon their confirmation."
      : "¿Confirmar aceptación de la oferta bajo 'Subject to Recap / Stem'? El armador recibirá notificación inmediata y al confirmar desbloqueará los datos de contacto directo.";
    if (!maritimeConfirm(promptText)) return;

    setActionInProgressId(inq.id);
    try {
      const res = await fetch(`/api/v1/charterer/inquiries/${inq.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getMaritimeApiHeaders(),
          ...(selectedOrgId ? { 'x-organization-id': selectedOrgId } : {}),
        },
        body: JSON.stringify({ action: 'accept_quote' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        maritimeAlert(data.error || 'Error al aceptar la cotización.');
        return;
      }
      emitInquiriesSync(inq.id);
      await loadPortalData();
    } catch (err) {
      maritimeAlert('Error de conexión al aceptar la oferta.');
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
      const res = await fetch(`/api/v1/charterer/inquiries/${inq.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getMaritimeApiHeaders(),
          ...(selectedOrgId ? { 'x-organization-id': selectedOrgId } : {}),
        },
        body: JSON.stringify({
          action: 'counter_offer',
          counter_offer_rate: rateNum,
          counter_offer_notes: counterOfferNotes.trim().slice(0, 500),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        maritimeAlert(data.error || 'Error al enviar contraoferta.');
        return;
      }
      setActiveCounterOfferInquiryId(null);
      setCounterOfferRate('');
      setCounterOfferNotes('');
      emitInquiriesSync(inq.id);
      await loadPortalData();
    } catch (err) {
      maritimeAlert('Error de conexión al enviar contraoferta.');
    } finally {
      setActionInProgressId(null);
    }
  };

  const handleDeclineQuote = async (inq) => {
    const promptText = lang === 'en'
      ? "Are you sure you want to decline this quote?"
      : "¿Seguro que deseas descartar esta cotización?";
    if (!maritimeConfirm(promptText)) return;

    setActionInProgressId(inq.id);
    try {
      const res = await fetch(`/api/v1/charterer/inquiries/${inq.id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getMaritimeApiHeaders(),
          ...(selectedOrgId ? { 'x-organization-id': selectedOrgId } : {}),
        },
        body: JSON.stringify({ action: 'decline_quote' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        maritimeAlert(data.error || 'Error al descartar la cotización.');
        return;
      }
      emitInquiriesSync(inq.id);
      await loadPortalData();
    } catch (err) {
      maritimeAlert('Error de conexión al descartar cotización.');
    } finally {
      setActionInProgressId(null);
    }
  };

  const buildFixtureRecapText = (inq) => {
    const ownerSnap = inq.ownerContactSnapshot || {};
    const vessel = ownerSnap.vesselName || inq.vesselSummary?.dwtRangeLabel || 'Buque Comercial Designado';
    const freightVal = inq.quotedFreightRate != null
      ? inq.quotedFreightRate
      : (inq.ownerResponse?.quoteFreightUsd != null
        ? inq.ownerResponse.quoteFreightUsd
        : (inq.counterOfferRate || 'A convenir'));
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

  const handleCopyRecap = (inq) => {
    const text = buildFixtureRecapText(inq);
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(text);
      setCopiedRecapId(inq.id);
      setTimeout(() => setCopiedRecapId(null), 2500);
    }
  };

  // Filtered Inquiries
  const displayedInquiries = inquiries.filter((inq) => {
    if (inquiryFilter === 'ALL') return true;
    if (inquiryFilter === 'REJECTED') return inq.status === 'REJECTED' || inq.status === 'DECLINED';
    return inq.status === inquiryFilter;
  });

  const company = profile?.company || {};
  const capabilities = profile?.capabilities || {};
  const planLabel = capabilities.planLabel || 'Plan Publicación de Cargas (60 €/mes)';

  return (
    <div
      className={`w-full h-full flex flex-col font-sans select-none overflow-hidden bg-[#0B3040] ${lang === 'en' ? 'notranslate' : ''}`}
      translate={lang === 'en' ? 'no' : undefined}
      style={{ backgroundColor: '#0B3040' }}
    >
      {/* ------------------------------------------------------------------- */}
      {/* 1. BARRA SUPERIOR DE PRUEBAS PRE-VPS (MODO CHARTERER 60 €)           */}
      {/* ------------------------------------------------------------------- */}
      <div className="bg-slate-900 text-slate-200 px-6 py-2 text-xs flex flex-wrap items-center justify-between border-b border-slate-800 z-30 shrink-0 gap-3">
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

      {/* ------------------------------------------------------------------- */}
      {/* 2. CABECERA PRINCIPAL DEL WORKSPACE                                  */}
      {/* ------------------------------------------------------------------- */}
      <header className="h-16 shrink-0 bg-white border-b border-slate-200 px-6 flex items-center justify-between shadow-xs z-20">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 font-black text-lg">
            📦
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-slate-900 uppercase">
                {company.name || 'Cargador Internacional'}
              </h1>
              {company.countryCode && (
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                  {company.countryCode} {company.taxIdVat ? `· ${company.taxIdVat}` : ''}
                </span>
              )}
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                <span>🏷️</span>
                <span>{planLabel}</span>
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Gestión comercial de requerimientos de carga y trazabilidad de ofertas recibidas de armadores.
            </p>
          </div>
        </div>

        {/* Pestañas de Navegación del Portal */}
        <div className="flex items-center gap-3">
          <nav className="flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200 gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('inquiries')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
                activeTab === 'inquiries'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>{tPortal('📦 Mis Cargas & Respuestas', lang)}</span>
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-blue-100 text-blue-800 font-bold">
                {stats.total}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('kyc')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
                activeTab === 'kyc'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>{tPortal('🛡️ Mi Expediente KYC', lang)}</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                company.kycLevel >= 2
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                  : company.kycLevel === 1
                  ? 'bg-sky-100 text-sky-800 border border-sky-300'
                  : 'bg-amber-100 text-amber-800 border border-amber-300'
              }`}>
                {company.kycLevel >= 1 ? `${lang === 'en' ? 'Level' : 'Nivel'} ${company.kycLevel}` : tPortal('Pendiente', lang)}
              </span>
            </button>
          </nav>

          {/* Botón Principal Publicar Carga */}
          <button
            type="button"
            onClick={() => setIsNewCargoModalOpen(true)}
            data-solid-action="true"
            style={{ backgroundColor: '#2563eb', color: '#ffffff', borderColor: '#1d4ed8' }}
            className="sc-btn-solid-blue px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs flex items-center gap-2 transition cursor-pointer"
          >
            <span className="!text-white" style={{ color: '#ffffff' }}>{tPortal('+ Publicar Nueva Carga', lang)}</span>
          </button>
        </div>
      </header>

      {/* Banner de error si existe */}
      {errorMsg && (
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
      {/* 3. CONTENIDO PRINCIPAL POR PESTAÑAS                                 */}
      {/* ------------------------------------------------------------------- */}
      <div className="flex-1 overflow-y-auto p-6 min-h-full bg-[#0B3040]" style={{ backgroundColor: '#0B3040' }}>
        {/* =============================================================== */}
        {/* PESTAÑA 1: MIS CARGAS & RESPUESTAS                              */}
        {/* =============================================================== */}
        {activeTab === 'inquiries' && (
          <div className="w-full max-w-[1800px] mx-auto grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-[260px_minmax(0,1fr)_260px] gap-6 items-start">
            {/* Panel Izquierdo de Confianza */}
            <aside className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm 2xl:sticky 2xl:top-6 order-2 md:order-2 2xl:order-1 2xl:col-span-1 space-y-3">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <span className="text-base">🛡️</span>
                <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                  {tPortal('PROTOCOLO ZERO-LEAK · PRUEBA CONFIDENCIAL', lang)}
                </h3>
              </div>
              <ul className="space-y-2.5 text-[11px] font-semibold text-slate-700 uppercase tracking-wide leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="text-blue-600 font-bold shrink-0">1.</span>
                  <span>{tPortal('PUEDES TACHAR PRECIOS Y DATOS DE TU COMPRADOR ANTES DE ADJUNTAR EL DOCUMENTO.', lang)}</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-blue-600 font-bold shrink-0">2.</span>
                  <span>{tPortal('LOS ARMADORES VERIFICADOS SOLO PUEDEN INSPECCIONAR TU DOCUMENTO CENSURADO DENTRO DE UN VISOR PROTEGIDO CON MARCA DE AGUA Y SIN DESCARGA DIRECTA, ÚNICAMENTE PARA VALIDAR QUE LA CARGA ES REAL.', lang)}</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-blue-600 font-bold shrink-0">3.</span>
                  <span>{tPortal('ESTE FILTRO JUEGA A TU FAVOR: CON LA BOLSA LIBRE DE CURIOSOS, LOS ARMADORES PRIORIZAN TU SOLICITUD Y RESPONDEN ANTES CON MEJORES FLETES.', lang)}</span>
                </li>
              </ul>
            </aside>

            {/* Contenido Central: KPIs, Filtros, Listado de Cargas */}
            <div className="col-span-1 md:col-span-2 2xl:col-span-1 space-y-6 order-1 2xl:order-2 min-w-0">
              {/* 3 KPIs Resumen */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider block">
                      {tPortal('Cargas Publicadas', lang)}
                    </span>
                    <span className="text-2xl font-black text-slate-900 mt-1 block">
                      {stats.total}
                    </span>
                    <span className="text-[11px] text-slate-400 mt-0.5 block">
                      {tPortal('Total histórico de requerimientos', lang)}
                    </span>
                  </div>
                  <div className="w-12 h-12 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-center text-slate-700 text-xl font-bold">
                    📦
                  </div>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-amber-700 uppercase tracking-wider block">
                      {tPortal('Esperando Oferta', lang)}
                    </span>
                    <span className="text-2xl font-black text-amber-700 mt-1 block">
                      {stats.pending}
                    </span>
                    <span className="text-[11px] text-slate-400 mt-0.5 block">
                      {tPortal('Activas en la bandeja de armadores', lang)}
                    </span>
                  </div>
                  <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700 text-xl font-bold">
                    ⏳
                  </div>
                </div>

                <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-bold text-emerald-700 uppercase tracking-wider block">
                      {tPortal('Cotizaciones Recibidas', lang)}
                    </span>
                    <span className="text-2xl font-black text-emerald-700 mt-1 block">
                      {stats.quoted}
                    </span>
                    <span className="text-[11px] text-slate-400 mt-0.5 block">
                      {tPortal('Ofertas de flete remitidas por armadores', lang)}
                    </span>
                  </div>
                  <div className="w-12 h-12 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 text-xl font-bold">
                    🤝
                  </div>
                </div>
              </div>

              {/* Filtros & Barra de Acciones */}
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs flex-wrap">
                  {[
                    { id: 'ALL', label: 'Todas' },
                    { id: 'PENDING', label: 'Pendientes' },
                    { id: 'QUOTED', label: 'Cotizadas' },
                    { id: 'COUNTER_OFFER', label: 'Contraoferta' },
                    { id: 'ACCEPTED_PENDING_OWNER', label: 'Oferta Aceptada' },
                    { id: 'CONTACT_UNLOCKED', label: 'Contacto Abierto' },
                    { id: 'REJECTED', label: 'Rechazadas' },
                  ].map((filter) => (
                    <button
                      key={filter.id}
                      type="button"
                      onClick={() => setInquiryFilter(filter.id)}
                      className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                        inquiryFilter === filter.id
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tPortal(filter.label, lang)}
                    </button>
                  ))}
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

              {/* Listado de Cargas */}
              {displayedInquiries.length === 0 ? (
                <div className="bg-white border-2 border-dashed border-slate-200 rounded-2xl p-12 text-center text-slate-500">
                  <div className="text-3xl mb-2">📦</div>
                  <h3 className="text-sm font-bold text-slate-800">No hay cargas en esta bandeja</h3>
                  <p className="text-xs text-slate-400 mt-1 max-w-md mx-auto">
                    {inquiryFilter === 'ALL'
                      ? 'Aún no has publicado requerimientos de carga. Haz clic en "+ Publicar Nueva Carga" para emitir tu primera solicitud a la bolsa de armadores.'
                      : `No se encontraron cargas con estado "${inquiryFilter}".`}
                  </p>
                  {inquiryFilter === 'ALL' && (
                    <button
                      type="button"
                      onClick={() => setIsNewCargoModalOpen(true)}
                      className="mt-4 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs transition"
                    >
                      + Publicar Carga Ahora
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {displayedInquiries.map((inq) => {
                    const isQuoted = inq.status === 'QUOTED';
                    const isPending = inq.status === 'PENDING';
                    const isCounterOffer = inq.status === 'COUNTER_OFFER';
                    const isAcceptedPendingOwner = inq.status === 'ACCEPTED_PENDING_OWNER';
                    const isContactUnlocked = inq.status === 'CONTACT_UNLOCKED';
                    const isDeclined = inq.status === 'DECLINED';
                    const isRejected = inq.status === 'REJECTED';
                    const resp = inq.ownerResponse;

                    const statusBadgeLabel = isQuoted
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
                      <div
                        key={inq.id}
                        className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col justify-between hover:border-slate-300 transition"
                      >
                        <div>
                          {/* Cabecera Tarjeta: Mercancía + Estado */}
                          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3 mb-3">
                            <div>
                              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                                {tPortal('Requerimiento de Carga', lang)}
                              </span>
                              <h3 className="text-sm font-bold text-slate-900 mt-0.5">
                                {inq.cargoProduct}
                              </h3>
                            </div>

                            <span
                              data-solid-action={isContactUnlocked ? "true" : undefined}
                              style={isContactUnlocked ? { color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' } : {}}
                              className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${isContactUnlocked ? 'sc-btn-solid-emerald !bg-emerald-600 !text-white border-emerald-700 shadow-2xs' : statusBadgeColor} ${isContactUnlocked ? '!text-white' : ''}`}
                            >
                              <span style={isContactUnlocked ? { color: '#ffffff' } : {}} className={isContactUnlocked ? '!text-white' : ''}>
                                {statusBadgeLabel}
                              </span>
                            </span>
                          </div>

                          {/* Barra de Verificación de Carga Activa y Mandato */}
                          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-2.5 rounded-xl border border-slate-200/80 mb-3 text-xs">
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
                                    className="px-2 py-1 rounded-lg text-[10px] font-bold bg-amber-600 hover:bg-amber-700 text-white shadow-2xs transition flex items-center gap-1 cursor-pointer"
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
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1.5 transition border cursor-pointer ${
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
                          <div className="grid grid-cols-2 gap-3 text-xs mb-4">
                            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80">
                              <span className="block text-[10px] font-bold text-slate-500 uppercase">
                                {tPortal('Mercancía & Volumen', lang)}
                              </span>
                              <span className="block text-blue-600 font-mono font-bold mt-0.5 text-sm">
                                {Number(inq.cargoQtyMt).toLocaleString()} MT
                              </span>
                            </div>

                            <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200/80">
                              <span className="block text-[10px] font-bold text-slate-500 uppercase">
                                {tPortal('Ruta POL ➔ POD', lang)}
                              </span>
                              <span className="block text-slate-900 font-bold mt-0.5 truncate">
                                {inq.polName}
                              </span>
                              <span className="block text-slate-500 mt-0.5 truncate">
                                ➔ {inq.podName}
                              </span>
                            </div>
                          </div>

                          <div className="text-xs text-slate-500 flex items-center justify-between mb-4">
                            <span>
                              <strong>{lang === 'en' ? 'Shipowner:' : 'Armador:'}</strong> {inq.ownerName}
                            </span>
                            <span>
                              <strong>{tPortal('Laycan:', lang)}</strong> {inq.laycanStart || tPortal('Inmediato', lang)} a {inq.laycanEnd || tPortal('Abierto', lang)}
                            </span>
                          </div>

                          {/* Condiciones Operativas y de Plancha */}
                          <div className="bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/80 text-[11px] text-slate-700 flex flex-wrap items-center justify-between gap-2 mb-4">
                            <span className="font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200 font-mono">
                              {inq.freightTerms || 'FIOST'}
                            </span>
                            <span className="text-slate-600">
                              <strong>POL:</strong> {Number(inq.loadRateMtDay || 1500).toLocaleString()} MT/d <span className="font-semibold text-slate-800">{inq.loadLaytimeTerms || 'SHINC'}</span>
                            </span>
                            <span className="text-slate-600">
                              <strong>POD:</strong> {Number(inq.dischargeRateMtDay || 2000).toLocaleString()} MT/d <span className="font-semibold text-slate-800">{inq.dischargeLaytimeTerms || 'SHINC'}</span>
                            </span>
                          </div>

                          {/* Bloque de Respuesta del Armador y Acciones Comerciales */}
                          <div className="mt-2">
                            {isQuoted && resp ? (
                              <div className="bg-emerald-50/90 border border-emerald-200 rounded-xl p-3 text-xs">
                                <div className="flex items-center justify-between mb-1.5">
                                  <span className="font-bold text-emerald-950 flex items-center gap-1.5 text-[11px]">
                                    <span>🤝 {tPortal('Oferta Formal del Armador', lang)}:</span>
                                  </span>
                                  <span className="font-mono font-bold text-emerald-800 bg-white px-2 py-0.5 rounded border border-emerald-300 text-xs shadow-2xs">
                                    {resp.quoteFreightUsd
                                      ? `$${Number(resp.quoteFreightUsd).toLocaleString()} USD`
                                      : (lang === 'en' ? 'Firm quotation registered' : 'Cotización en firme registrada')}
                                  </span>
                                </div>
                                {resp.notes && (
                                  <p className="text-[11px] text-emerald-800 bg-white/70 p-2 rounded-lg border border-emerald-100 mt-1">
                                    <strong>{tPortal('Condiciones:', lang)}</strong> {resp.notes}
                                  </p>
                                )}
                                <div className="text-[10px] text-emerald-700/80 mt-1 flex justify-between">
                                  <span>{tPortal('Buque asignado:', lang)} {inq.vesselSummary?.dwtRangeLabel || 'Mini-Bulker / Handysize'}</span>
                                  {resp.decidedAt && (
                                    <span>{tPortal('Cotizado:', lang)} {new Date(resp.decidedAt).toLocaleDateString()}</span>
                                  )}
                                </div>

                                {/* 3 Botones de Cierre Comercial en QUOTED */}
                                <div className="mt-3 pt-2.5 border-t border-emerald-200/80 flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleAcceptQuote(inq)}
                                    disabled={actionInProgressId === inq.id}
                                    data-solid-action="true"
                                    style={{ color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' }}
                                    className="sc-btn-solid-emerald flex-1 min-w-[150px] px-3 py-1.5 rounded-lg text-[11px] font-bold !bg-emerald-600 hover:!bg-emerald-700 !text-white shadow-2xs transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                                  >
                                    <span className="!text-white" style={{ color: '#ffffff' }}>{tPortal('Aceptar oferta y solicitar contacto', lang)}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleOpenCounterOffer(inq)}
                                    disabled={actionInProgressId === inq.id}
                                    data-solid-action="true"
                                    style={{ color: '#ffffff', backgroundColor: '#2563eb', borderColor: '#1d4ed8' }}
                                    className="sc-btn-solid-blue px-3 py-1.5 rounded-lg text-[11px] font-bold !bg-blue-600 hover:!bg-blue-700 !text-white shadow-2xs transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                                  >
                                    <span className="!text-white" style={{ color: '#ffffff' }}>{tPortal('Enviar contraoferta', lang)}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => handleDeclineQuote(inq)}
                                    disabled={actionInProgressId === inq.id}
                                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white hover:bg-rose-50 text-rose-700 border border-rose-300 transition flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <span>✕</span>
                                    <span>{tPortal('Descartar oferta', lang)}</span>
                                  </button>
                                </div>

                                {/* Mini-formulario inline de contraoferta */}
                                {activeCounterOfferInquiryId === inq.id && (
                                  <div className="mt-3 p-3 bg-white border border-blue-200 rounded-xl shadow-xs">
                                    <div className="text-[11px] font-bold text-blue-900 mb-2 flex items-center gap-1.5">
                                      <span>💬</span>
                                      <span>{tPortal('Proponer Flete Target / Contraoferta', lang)}</span>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs mb-2">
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
                                    <div className="flex items-center justify-end gap-2">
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
                                        className="sc-btn-solid-blue px-3 py-1 !bg-blue-600 hover:!bg-blue-700 !text-white text-xs font-bold rounded-lg shadow-2xs transition cursor-pointer disabled:opacity-50"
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
                              <div className="bg-amber-50/90 border border-amber-300 rounded-xl p-3 text-xs text-amber-900">
                                <div className="flex items-center gap-2">
                                  <span className="text-base">⏳</span>
                                  <div>
                                    <span className="font-bold block text-[11px]">
                                      {tPortal('Oferta aceptada · Pendiente de confirmación del armador para desbloquear contacto directo', lang)}
                                    </span>
                                    <span className="text-[10px] text-amber-700 block mt-0.5">
                                      {lang === 'en' ? 'Subject to Recap / Stem · Direct contact details will appear here as soon as the shipowner approves.' : 'Operación sujeta a Recap / Stem · Los datos de contacto directo aparecerán aquí tan pronto el armador confirme.'}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            ) : isCounterOffer ? (
                              <div className="bg-blue-50/90 border border-blue-200 rounded-xl p-3 text-xs text-blue-900">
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
                              <div className="bg-emerald-50 border-2 border-emerald-400 rounded-xl p-4 text-xs text-emerald-950 shadow-xs">
                                <div className="flex items-center justify-between mb-2 pb-2 border-b border-emerald-200">
                                  <span className="font-extrabold text-[12px] flex items-center gap-1.5 text-emerald-900">
                                    <span>🔓</span>
                                    <span>{tPortal('Contacto Directo del Armador', lang)}</span>
                                  </span>
                                  <span
                                    data-solid-action="true"
                                    style={{ color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' }}
                                    className="sc-btn-solid-emerald px-2 py-0.5 rounded-full text-[10px] font-bold !bg-emerald-600 !text-white uppercase tracking-wider"
                                  >
                                    <span className="!text-white" style={{ color: '#ffffff' }}>{tPortal('Confirmado por Armador', lang)}</span>
                                  </span>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] mb-3">
                                  <div>
                                    <span className="block text-[10px] font-bold text-emerald-800/80 uppercase">{tPortal('Naviera / Armador', lang)}:</span>
                                    <strong className="text-slate-900">{inq.ownerContactSnapshot?.companyName || inq.ownerName}</strong>
                                  </div>
                                  <div>
                                    <span className="block text-[10px] font-bold text-emerald-800/80 uppercase">{tPortal('Contacto Operativo', lang)}:</span>
                                    <strong className="text-slate-900">{inq.ownerContactSnapshot?.contactName || 'Cap. Fernando Morales'}</strong>
                                  </div>
                                  <div>
                                    <span className="block text-[10px] font-bold text-emerald-800/80 uppercase">{tPortal('Email Directo', lang)}:</span>
                                    <a href={`mailto:${inq.ownerContactSnapshot?.email || ''}`} className="text-blue-600 underline font-mono font-bold">
                                      {inq.ownerContactSnapshot?.email || 'owner@atlanticosur.com'}
                                    </a>
                                  </div>
                                  <div>
                                    <span className="block text-[10px] font-bold text-emerald-800/80 uppercase">{tPortal('Teléfono', lang)}:</span>
                                    <a href={`tel:${inq.ownerContactSnapshot?.phone || ''}`} className="text-slate-800 font-mono font-bold">
                                      {inq.ownerContactSnapshot?.phone || '+34 942 21 00 90'}
                                    </a>
                                  </div>
                                  <div className="col-span-1 sm:col-span-2">
                                    <span className="block text-[10px] font-bold text-emerald-800/80 uppercase">{tPortal('Buque / Referencia', lang)}:</span>
                                    <span className="font-mono text-slate-800">{inq.ownerContactSnapshot?.vesselName || inq.vesselSummary?.dwtRangeLabel || 'Buque Comercial'}</span>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-emerald-200">
                                  <a
                                    href={`mailto:${inq.ownerContactSnapshot?.email || ''}?subject=${encodeURIComponent(`[SeaCharter Core PRO] Fixture Recap - ${inq.polName} / ${inq.podName} - ${inq.cargoQtyMt} MT`)}&body=${encodeURIComponent(buildFixtureRecapText(inq))}`}
                                    data-solid-action="true"
                                    style={{ color: '#ffffff', backgroundColor: '#059669', borderColor: '#047857' }}
                                    className="sc-btn-solid-emerald flex-1 min-w-[160px] px-3 py-1.5 rounded-lg text-[11px] font-bold !bg-emerald-600 hover:!bg-emerald-700 !text-white shadow-2xs transition flex items-center justify-center gap-1.5 cursor-pointer text-center"
                                  >
                                    <span className="!text-white" style={{ color: '#ffffff' }}>{tPortal('Preparar Email / Fixture Recap', lang)}</span>
                                  </a>

                                  <button
                                    type="button"
                                    onClick={() => handleCopyRecap(inq)}
                                    className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 transition flex items-center gap-1.5 cursor-pointer shadow-2xs"
                                  >
                                    {copiedRecapId === inq.id && <span>✓</span>}
                                    <span>{copiedRecapId === inq.id ? tPortal('✓ Copiado', lang) : tPortal('Copiar resumen', lang)}</span>
                                  </button>
                                </div>
                              </div>
                            ) : isDeclined ? (
                              <div className="bg-slate-100 border border-slate-300 rounded-xl p-3 text-xs text-slate-700">
                                <span className="font-bold block text-[11px]">
                                  {tPortal('✕ Oferta descartada por el cargador', lang)}
                                </span>
                                <span className="text-[10px] text-slate-500 mt-0.5 block">
                                  {lang === 'en' ? 'You declined this offer. You can post a new requirement anytime.' : 'Descartaste esta oferta. Puedes publicar un nuevo requerimiento en cualquier momento.'}
                                </span>
                              </div>
                            ) : isPending ? (
                              <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 text-xs text-amber-800 flex items-center gap-2">
                                <span className="text-base">⏳</span>
                                <div>
                                  <span className="font-bold block text-[11px]">
                                    {tPortal('Activa en la bolsa de armadores', lang)}
                                  </span>
                                  <span className="text-[10px] text-amber-700">
                                    {tPortal('Tu requerimiento está disponible para los armadores asociados. Recibirás su oferta aquí en cuanto sea emitida.', lang)}
                                  </span>
                                </div>
                              </div>
                            ) : (
                              <div className="bg-rose-50/70 border border-rose-200 rounded-xl p-3 text-xs text-rose-800">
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
                        </div>

                        {/* Pie de Tarjeta */}
                        <div className="pt-3 border-t border-slate-100 mt-4 flex items-center justify-between text-[10px] text-slate-400">
                          <span>{tPortal('Publicada:', lang)} {new Date(inq.createdAt).toLocaleDateString()}</span>
                          <span>ID: {inq.id.slice(0, 8)}...</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Panel Derecho de Confianza */}
            <aside className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm 2xl:sticky 2xl:top-6 order-3 md:order-3 2xl:order-3 2xl:col-span-1 space-y-3">
              <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                <span className="text-base">🔒</span>
                <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                  {tPortal('TU OPERACIÓN NO SE QUEMA EN EL MERCADO', lang)}
                </h3>
              </div>
              <ul className="space-y-2.5 text-[11px] font-semibold text-slate-700 uppercase tracking-wide leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="text-emerald-600 font-bold shrink-0">1.</span>
                  <span>{tPortal('ESTO NO ES UN TABLÓN PÚBLICO ABIERTO: TUS SOLICITUDES CIRCULAN SOLO EN UN ENTORNO CERRADO DE ARMADORES VERIFICADOS.', lang)}</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-emerald-600 font-bold shrink-0">2.</span>
                  <span>{tPortal('TUS RUTAS, HISTORIAL Y DOCUMENTACIÓN OPERAN BAJO AISLAMIENTO ESTRICTO DE CUENTA Y TRAZABILIDAD REAL DE SEGURIDAD.', lang)}</span>
                </li>
              </ul>
            </aside>
          </div>
        )}

        {/* =============================================================== */}
        {/* PESTAÑA 2: MI EXPEDIENTE KYC                                    */}
        {/* =============================================================== */}
        {activeTab === 'kyc' && (
          <div className="max-w-5xl mx-auto w-full space-y-6">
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
                      Estado Oficial de Cumplimiento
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
                      onClick={handleSyncKyc}
                      disabled={isSyncingKyc}
                      className="px-3.5 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold text-xs rounded-xl shadow-2xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <span className={isSyncingKyc ? 'animate-spin' : ''}>🔄</span>
                      <span>Sincronizar Estado KYC</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsKycModalOpen(true)}
                      className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>📄</span>
                      <span>Subir / Actualizar Documentación</span>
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
                  Datos Corporativos Verificados
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase">Razón Social</span>
                    <strong className="block text-slate-900 font-bold mt-1">{company.name}</strong>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase">NIF / CIF / VAT</span>
                    <strong className="block text-slate-900 font-mono font-bold mt-1">{company.taxIdVat || 'No especificado'}</strong>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase">País de Registro</span>
                    <strong className="block text-slate-900 font-bold mt-1">{company.countryCode || 'INT'}</strong>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase">Domicilio Fiscal</span>
                    <span className="block text-slate-700 mt-1">{company.fiscalAddress || 'Registrado en expediente'}</span>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase">Email Corporativo</span>
                    <span className="block text-slate-700 mt-1">{company.contactEmail || 'No informado'}</span>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                    <span className="block text-[10px] font-bold text-slate-500 uppercase">Vigencia Documental</span>
                    <span className="block text-slate-700 mt-1">{company.kycValidUntil || 'Pendiente de auditoría'}</span>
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
      </div>

      {/* ------------------------------------------------------------------- */}
      {/* 4. MODAL RÁPIDO: PUBLICAR NUEVA CARGA                               */}
      {/* ------------------------------------------------------------------- */}
      {isNewCargoModalOpen && (
        <div
          data-allow-charterer-60="true"
          className="fixed inset-0 z-[99980] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs"
        >
          <div
            data-allow-charterer-60="true"
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg max-h-[88vh] flex flex-col overflow-hidden"
          >
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-bold text-slate-900 uppercase">
                  📦 {tPortal('PUBLICAR REQUERIMIENTO DE CARGA', lang)}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {tPortal('Esta solicitud será visible de inmediato en la bandeja del Portal del Armador.', lang)}
                </p>
              </div>
              <button
                type="button"
                data-allow-charterer-60="true"
                onClick={() => setIsNewCargoModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 font-bold text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleQuickPublishSubmit} className="flex flex-col flex-1 overflow-hidden">
              <div className="p-6 space-y-4 text-xs overflow-y-auto flex-1">
                {cargoSubmitError && (
                  <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl font-semibold">
                    {cargoSubmitError}
                  </div>
                )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  {tPortal('Mercancía / Tipo de Producto *', lang)}
                </label>
                <input
                  type="text"
                  required
                  value={newCargoForm.cargo_product}
                  onChange={(e) => setNewCargoForm({ ...newCargoForm, cargo_product: e.target.value })}
                  placeholder={lang === 'en' ? 'e.g. Wheat bulk, Fertilizer, Clinker' : 'Ej. Trigo a granel (Wheat bulk), Fertilizante, Clinker'}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  {tPortal('Volumen / Toneladas Métricas (MT) *', lang)}
                </label>
                <input
                  type="number"
                  required
                  min="1"
                  value={newCargoForm.cargo_qty_mt}
                  onChange={(e) => setNewCargoForm({ ...newCargoForm, cargo_qty_mt: e.target.value })}
                  placeholder="Ej. 5000"
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Puerto de Carga (POL) *', lang)}
                  </label>
                  <input
                    type="text"
                    required
                    value={newCargoForm.pol_name}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, pol_name: e.target.value })}
                    placeholder="Ej. Santander"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Puerto de Descarga (POD) *', lang)}
                  </label>
                  <input
                    type="text"
                    required
                    value={newCargoForm.pod_name}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, pod_name: e.target.value })}
                    placeholder="Ej. Casablanca"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Laycan Inicio (Recomendado para carga activa)', lang)}
                  </label>
                  <input
                    type="date"
                    value={newCargoForm.laycan_start}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, laycan_start: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Laycan Fin (Recomendado para carga activa)', lang)}
                  </label>
                  <input
                    type="date"
                    value={newCargoForm.laycan_end}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, laycan_end: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              {/* Fila 1: Ritmo y Plancha POL */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Ritmo Carga POL (MT/día) *', lang)}
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={newCargoForm.load_rate_mt_day}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, load_rate_mt_day: e.target.value })}
                    placeholder="1500"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Plancha POL', lang)}
                  </label>
                  <select
                    value={newCargoForm.load_laytime_terms}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, load_laytime_terms: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold"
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
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Ritmo Descarga POD (MT/día) *', lang)}
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={newCargoForm.discharge_rate_mt_day}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, discharge_rate_mt_day: e.target.value })}
                    placeholder="2000"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    {tPortal('Plancha POD', lang)}
                  </label>
                  <select
                    value={newCargoForm.discharge_laytime_terms}
                    onChange={(e) => setNewCargoForm({ ...newCargoForm, discharge_laytime_terms: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                  >
                    {ALLOWED_LAYTIME_TERMS.map((term) => (
                      <option key={term} value={term}>{term}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Fila 3: Condiciones FIO */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  {tPortal('Condiciones de Flete / Estiba', lang)}
                </label>
                <select
                  value={newCargoForm.freight_terms}
                  onChange={(e) => setNewCargoForm({ ...newCargoForm, freight_terms: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                >
                  {ALLOWED_FREIGHT_TERMS.map((term) => (
                    <option key={term} value={term}>{term}</option>
                  ))}
                </select>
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
                        onClick={() => handleQuickPublishSubmit(null, true)}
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
            <div className="px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between gap-3 text-xs shrink-0">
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
          onClose={() => setIsKycModalOpen(false)}
          onCreated={() => {
            setIsKycModalOpen(false);
            loadPortalData();
          }}
        />
      )}

      {/* ------------------------------------------------------------------- */}
      {/* 6. MODAL GLOBAL "MEJORA TU PLAN" (PLAN 60 €) VIA CREATEPORTAL       */}
      {/* ------------------------------------------------------------------- */}
      {upgradeModal.isOpen && typeof document !== 'undefined' && createPortal(
        <div id="plan-upgrade-modal-root" className="fixed inset-0 z-100 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs select-none">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden flex flex-col text-slate-800">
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
                  <strong className="block text-slate-900 font-bold text-sm">Plan Publicación (60 €/mes)</strong>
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

      {/* Input oculto para adjuntar prueba documental a posteriori desde las tarjetas */}
      <input
        ref={cardProofInputRef}
        type="file"
        accept=".pdf,.jpg,.jpeg,.png"
        onChange={handleCardProofSelected}
        className="hidden"
      />
    </div>
  );
}

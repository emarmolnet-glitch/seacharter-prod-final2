import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import PdaRequestModal from './PdaRequestModal.jsx';
import { buildPdaRequestTemplateText } from './pdaTemplateHelper.mjs';
import { fetchBrokerMatch } from '../../services/dataBridgeBrokerService.mjs';
import { resolvePortCountryIso } from '../../utils/brokerMatchingRanker.mjs';
import { notifySuccess } from '../../utils/appNotifier.mjs';

/**
 * PortAgentsAndPdasModal
 * Ventana emergente en Portal Armador (sin salir a DataBridge) con pestañas:
 * 1. Agentes POL · {inq.polName}
 * 2. Agentes POD · {inq.podName}
 * 3. PDAs Recibidas ({count})
 *
 * Permite solicitar PDAs mediante el modal idéntico de Bróker,
 * comparar ofertas, desglosar PDFs, subir/parsear PDFs externos y aplicar a la Calculadora (Cerebro.ia).
 */
export default function PortAgentsAndPdasModal({
  isOpen,
  onClose,
  inquiry,
  fleet = [],
  ownerEmail = '',
  ownerOrgId = '',
  onApplyPdaToCalculator,
  appliedPdaByLeg = null,
  appliedPdaId = null,
  t = (k) => k,
  lang = 'es',
  onPdaReceivedNotification,
}) {
  const [activeTab, setActiveTab] = useState('pol_agents'); // 'pol_agents' | 'pod_agents' | 'received_pdas'
  const [polSearch, setPolSearch] = useState('');
  const [podSearch, setPodSearch] = useState('');

  // Estados de agentes cargados
  const [polAgents, setPolAgents] = useState([]);
  const [podAgents, setPodAgents] = useState([]);
  const [isLoadingAgents, setIsLoadingAgents] = useState(false);
  const [agentsError, setAgentsError] = useState('');

  // Estados de PDAs recibidas
  const [receivedPdas, setReceivedPdas] = useState([]);
  const [isLoadingPdas, setIsLoadingPdas] = useState(false);

  // Modal interno de Solicitud de PDA
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [pdaRequestData, setPdaRequestData] = useState({});
  const [pdaRequestText, setPdaRequestText] = useState('');
  const [showHtmlPreview, setShowHtmlPreview] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [isSendingResend, setIsSendingResend] = useState(false);
  const [sendResult, setSendResult] = useState(null);
  const [copyFeedback, setCopyFeedback] = useState('');

  // Agente manual
  const [isManualAgentFormOpen, setIsManualAgentFormOpen] = useState(false);
  const [manualAgentName, setManualAgentName] = useState('');
  const [manualAgentEmail, setManualAgentEmail] = useState('');

  // Subir / Analizar PDF de PDA
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);
  const [uploadPdfError, setUploadPdfError] = useState('');
  const [isPdfFormOpen, setIsPdfFormOpen] = useState(false);
  const [pdfAgentName, setPdfAgentName] = useState('');
  const [pdfPortRole, setPdfPortRole] = useState('POL');
  const [pdfTotalAmount, setPdfTotalAmount] = useState('');
  const [pdfCurrency, setPdfCurrency] = useState('USD');
  const [pdfNotes, setPdfNotes] = useState('');
  const [pdfBreakdown, setPdfBreakdown] = useState({
    port_dues_usd: null,
    pilotage_usd: null,
    towage_usd: null,
    mooring_usd: null,
    agency_fee_usd: null,
    other_usd: null,
  });

  const polName = inquiry?.polName || inquiry?.pol || 'POL';
  const podName = inquiry?.podName || inquiry?.pod || 'POD';
  const inquiryId = inquiry?.id || null;
  const polCountry = inquiry?.polCountry || inquiry?.pol_country_code || '';
  const podCountry = inquiry?.podCountry || inquiry?.pod_country_code || '';

  const [requestedAgentEmails, setRequestedAgentEmails] = useState(() => new Set());
  const lastFetchedKeyRef = useRef('');

  // Carga automática de agentes para POL y POD usando el servicio compartido fetchBrokerMatch
  const fetchAgents = useCallback(async () => {
    if (!polName && !podName) return;
    const fetchKey = `${inquiryId || ''}|${polName}|${podName}|${polCountry}|${podCountry}`;
    if (lastFetchedKeyRef.current === fetchKey && polAgents.length > 0) {
      return;
    }

    setIsLoadingAgents(true);
    setAgentsError('');
    try {
      const loadCountry = resolvePortCountryIso(polCountry || polName);
      const dischCountry = resolvePortCountryIso(podCountry || podName);

      const matchParams = {
        polName: polName !== 'POL' ? polName : undefined,
        podName: podName !== 'POD' ? podName : undefined,
        loadCountry: loadCountry || undefined,
        dischargeCountry: dischCountry || undefined,
        polCountry: loadCountry || undefined,
        podCountry: dischCountry || undefined,
        limit: 50,
      };

      const res = await fetchBrokerMatch(matchParams);
      if (res?.success) {
        const rawLoad = Array.isArray(res.loadAgents) ? res.loadAgents : [];
        const rawDisch = Array.isArray(res.dischargeAgents) ? res.dischargeAgents : [];
        setPolAgents(rawLoad.map((a) => ({ ...a, port_name: a.port_name || polName, country_code: a.country_code || loadCountry || '' })));
        setPodAgents(rawDisch.map((a) => ({ ...a, port_name: a.port_name || podName, country_code: a.country_code || dischCountry || '' })));
        lastFetchedKeyRef.current = fetchKey;
      } else {
        const msg = res?.error || 'No se pudieron recuperar agentes para los puertos especificados.';
        setAgentsError(msg);
        console.error('[PortAgentsAndPdasModal] fetchBrokerMatch non-ok response:', msg);
      }
    } catch (err) {
      const msg = err?.message || 'Error de conexión al cargar agentes portuarios.';
      setAgentsError(msg);
      console.error('[PortAgentsAndPdasModal] Error loading agents:', err);
    } finally {
      setIsLoadingAgents(false);
    }
  }, [polName, podName, polCountry, podCountry]);

  // Carga de PDAs recibidas para este inquiry
  const fetchReceivedPdas = useCallback(async () => {
    if (!inquiryId && !inquiry?.brokerFixtureId) return;
    setIsLoadingPdas(true);
    try {
      const params = new URLSearchParams();
      if (inquiryId) params.append('inquiry_id', String(inquiryId));
      if (inquiry?.brokerFixtureId) params.append('fixture_id', String(inquiry.brokerFixtureId));
      if (ownerEmail) params.append('owner_email', String(ownerEmail));
      if (polName) params.append('pol_name', String(polName));
      if (podName) params.append('pod_name', String(podName));

      const headers = {
        'x-role': 'OWNER',
      };
      if (ownerOrgId) headers['x-organization-id'] = ownerOrgId;

      const res = await fetch(`/api/share-pda-owner?${params.toString()}`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (data.ok && Array.isArray(data.shares)) {
          setReceivedPdas(data.shares);
        } else {
          setReceivedPdas([]);
        }
      }
    } catch (err) {
      console.warn('[PortAgentsAndPdasModal] Error loading PDAs:', err);
    } finally {
      setIsLoadingPdas(false);
    }
  }, [inquiryId, inquiry?.brokerFixtureId, ownerEmail, polName, podName, ownerOrgId]);

  useEffect(() => {
    if (isOpen) {
      fetchAgents();
      fetchReceivedPdas();
    }
  }, [isOpen, fetchAgents, fetchReceivedPdas]);

  // Flota de referencia para el desplegable del buque
  const referenceVesselOptions = useMemo(() => {
    return (fleet || []).map((v) => ({
      id: v.positionId || v.id || v.imoNumber || v.vesselName,
      name: v.vesselName || v.name || 'M/V TBN',
      vesselName: v.vesselName || v.name || 'M/V TBN',
      imo: v.imoNumber || v.imo || '',
      vesselImo: v.imoNumber || v.imo || '',
      dwt: v.dwt || v.deadweight || '',
      gt: v.grossTonnage || v.gt || '',
      nrt: v.netTonnage || v.nrt || '',
      loa: v.loaMeters || v.loa || '',
      beam: v.beamMeters || v.beam || '',
      draft: v.draftMeters || v.draft || '',
      sourceLabel: 'Mi Flota',
    }));
  }, [fleet]);

  // Pre-seleccionar buque vinculado si la consulta tiene uno nominado
  const nominatedVessel = useMemo(() => {
    if (!inquiry) return null;
    const inqImo = inquiry.vesselImo || inquiry.nominatedVesselImo || inquiry.imo;
    const inqName = inquiry.vesselName || inquiry.nominatedVesselName;
    if (inqImo) {
      const found = referenceVesselOptions.find((v) => String(v.imo) === String(inqImo));
      if (found) return found;
    }
    if (inqName) {
      const found = referenceVesselOptions.find((v) => v.name?.toUpperCase() === inqName?.toUpperCase());
      if (found) return found;
    }
    return referenceVesselOptions[0] || null;
  }, [inquiry, referenceVesselOptions]);

  // Abrir modal de Solicitud de PDA
  const handleOpenRequestModal = (agent = {}, portRole = 'POL') => {
    const isPol = portRole === 'POL';
    const targetPort = isPol ? polName : podName;
    const operation = isPol ? 'LOADING' : 'DISCHARGING';
    const cargo = inquiry?.cargoProduct || inquiry?.cargoType || 'Dry Bulk';
    const qty = Number(inquiry?.cargoQtyMt || inquiry?.quantityMt) || 5000;
    const rate = isPol
      ? (Number(inquiry?.loadRateMtDay) || 2500)
      : (Number(inquiry?.dischargeRateMtDay) || 2000);
    const estDays = (qty > 0 && rate > 0) ? +(qty / rate).toFixed(1) : 2.5;

    let laycan = 'Prompt / PPT';
    if (inquiry?.laycanStart) {
      laycan = inquiry.laycanEnd ? `${inquiry.laycanStart} - ${inquiry.laycanEnd}` : inquiry.laycanStart;
    }

    const initialVessel = nominatedVessel || {
      id: 'MANUAL',
      name: 'M/V TBN',
      imo: '',
      dwt: '',
      gt: '',
      nrt: '',
      loa: '',
      beam: '',
      draft: '',
    };

    const isTestEmail = Boolean(
      ownerEmail &&
      (ownerEmail.endsWith('.local') ||
        ownerEmail.endsWith('.test') ||
        ownerEmail.endsWith('.invalid') ||
        ownerEmail.endsWith('.example') ||
        ownerEmail.includes('@localhost'))
    );
    const safeOwnerEmail = isTestEmail ? '' : (ownerEmail || '');
    const safeSendCopyToOwner = isTestEmail ? false : true;

    const initialData = {
      portName: targetPort,
      portRole,
      operation,
      cargoType: cargo,
      quantityMt: qty,
      rateMtDay: rate,
      estimatedPortDays: estDays,
      laycan,
      agentName: agent.company_name || agent.custom_name || agent.name || 'Port Agency Team',
      agentEmail: agent.effective_email || agent.resolved_email || agent.counterparty_email || agent.email || '',
      currency: 'USD',
      lang: lang === 'es' ? 'es' : (lang === 'fr' ? 'fr' : 'en'),
      protectAgencyNomination: true,
      selectedVesselRef: initialVessel.id,
      vesselName: initialVessel.name,
      vesselImo: initialVessel.imo,
      vesselGt: initialVessel.gt,
      vesselNrt: initialVessel.nrt,
      vesselDwt: initialVessel.dwt,
      vesselLoa: initialVessel.loa,
      vesselBeam: initialVessel.beam,
      vesselDraft: initialVessel.draft,
      sendCopyToOwner: safeSendCopyToOwner,
      sendCopyToBroker: false,
      ownerEmail: safeOwnerEmail,
      brokerEmail: '',
      role: 'OWNER',
      deskName: 'SeaCharter Owner Portal',
    };

    setPdaRequestData(initialData);
    setPdaRequestText(buildPdaRequestTemplateText(initialData));
    setShowHtmlPreview(false);
    setPreviewHtml('');
    setSendResult(null);
    setCopyFeedback('');
    setIsRequestModalOpen(true);
  };

  const handleUpdateField = (field, val) => {
    if (field === 'agentEmail') {
      setSendResult(null);
    }
    setPdaRequestData((prev) => {
      const next = { ...prev, [field]: val };
      if (field === 'quantityMt' || field === 'rateMtDay') {
        const q = Number(field === 'quantityMt' ? val : next.quantityMt);
        const r = Number(field === 'rateMtDay' ? val : next.rateMtDay);
        if (q > 0 && r > 0) {
          next.estimatedPortDays = +(q / r).toFixed(1);
        }
      }
      setPdaRequestText(buildPdaRequestTemplateText(next));
      return next;
    });
    setPreviewHtml('');
  };

  const handleSelectReferenceVessel = (vesselOrId) => {
    if (vesselOrId === 'MANUAL') {
      handleUpdateField('selectedVesselRef', 'MANUAL');
      return;
    }
    const target = typeof vesselOrId === 'object' && vesselOrId !== null
      ? vesselOrId
      : referenceVesselOptions.find((v) => String(v.id) === String(vesselOrId));

    if (target) {
      setPdaRequestData((prev) => {
        const next = {
          ...prev,
          selectedVesselRef: target.id,
          vesselName: target.name || target.vesselName || 'M/V TBN',
          vesselImo: target.imo || '',
          vesselGt: target.gt || '',
          vesselNrt: target.nrt || '',
          vesselDwt: target.dwt || '',
          vesselLoa: target.loa || '',
          vesselBeam: target.beam || '',
          vesselDraft: target.draft || '',
        };
        setPdaRequestText(buildPdaRequestTemplateText(next));
        return next;
      });
      setPreviewHtml('');
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(pdaRequestText);
      setCopyFeedback('¡Solicitud de PDA copiada al portapapeles!');
      setTimeout(() => setCopyFeedback(''), 3000);
    } catch (_) {
      setCopyFeedback('No se pudo copiar automáticamente');
    }
  };

  const handleCopyWhatsApp = async () => {
    try {
      await navigator.clipboard.writeText(pdaRequestText);
      setCopyFeedback('¡Copiado para WhatsApp!');
      setTimeout(() => setCopyFeedback(''), 3000);
    } catch (_) {
      setCopyFeedback('No se pudo copiar para WhatsApp');
    }
  };

  const handleToggleHtmlPreview = async () => {
    if (showHtmlPreview) {
      setShowHtmlPreview(false);
      return;
    }
    setShowHtmlPreview(true);
    if (previewHtml) return;

    setIsLoadingPreview(true);
    try {
      const headers = {
        'Content-Type': 'application/json',
        'x-role': 'OWNER',
      };
      if (ownerOrgId) headers['x-organization-id'] = ownerOrgId;

      const res = await fetch('/api/send-pda-invite', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          inquiry_id: inquiryId || undefined,
          fixture_id: inquiry?.brokerFixtureId || undefined,
          port_role: pdaRequestData.portRole || 'POL',
          port_name: pdaRequestData.portName,
          agency_name: pdaRequestData.agentName || 'Agencia Consignataria',
          agency_email: pdaRequestData.agentEmail || 'preview@port.com',
          protect_agency_nomination: Boolean(pdaRequestData.protectAgencyNomination),
          cargo_type: pdaRequestData.cargoType,
          quantity_mt: pdaRequestData.quantityMt,
          laycan: pdaRequestData.laycan || '',
          expected_rate: pdaRequestData.rateMtDay,
          estimated_stay_days: pdaRequestData.estimatedPortDays,
          currency: pdaRequestData.currency || 'USD',
          lang: pdaRequestData.lang || 'en',
          vessel_name: pdaRequestData.vesselName,
          vessel_imo: pdaRequestData.vesselImo,
          vessel_specs: {
            dwt: pdaRequestData.vesselDwt,
            gt: pdaRequestData.vesselGt,
            nrt: pdaRequestData.vesselNrt,
            loa: pdaRequestData.vesselLoa,
            beam: pdaRequestData.vesselBeam,
            draft: pdaRequestData.vesselDraft,
          },
          send_email: false,
          preview_only: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.email_html) {
        setPreviewHtml(data.email_html);
      }
    } catch (err) {
      console.warn('[PortAgentsAndPdasModal] Error generating preview:', err);
    } finally {
      setIsLoadingPreview(false);
    }
  };

  const handleSendResend = async () => {
    const agencyEmail = (pdaRequestData.agentEmail || '').trim();
    if (!agencyEmail) {
      alert('Por favor indique el email de la agencia consignataria');
      return;
    }

    setIsSendingResend(true);
    setSendResult(null);

    try {
      const headers = {
        'Content-Type': 'application/json',
        'x-role': 'OWNER',
      };
      if (ownerOrgId) headers['x-organization-id'] = ownerOrgId;

      const res = await fetch('/api/send-pda-invite', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          inquiry_id: inquiryId || undefined,
          fixture_id: inquiry?.brokerFixtureId || undefined,
          port_role: pdaRequestData.portRole || 'POL',
          port_name: pdaRequestData.portName,
          agency_name: pdaRequestData.agentName || 'Agencia Consignataria',
          agency_email: agencyEmail,
          bcc_emails: pdaRequestData.sendCopyToOwner && (pdaRequestData.ownerEmail || ownerEmail) ? [pdaRequestData.ownerEmail || ownerEmail] : [],
          protect_agency_nomination: Boolean(pdaRequestData.protectAgencyNomination),
          cargo_type: pdaRequestData.cargoType,
          quantity_mt: pdaRequestData.quantityMt,
          laycan: pdaRequestData.laycan || '',
          expected_rate: pdaRequestData.rateMtDay,
          estimated_stay_days: pdaRequestData.estimatedPortDays,
          currency: pdaRequestData.currency || 'USD',
          lang: pdaRequestData.lang || 'en',
          vessel_name: pdaRequestData.vesselName,
          vessel_imo: pdaRequestData.vesselImo,
          vessel_specs: {
            dwt: pdaRequestData.vesselDwt,
            gt: pdaRequestData.vesselGt,
            nrt: pdaRequestData.vesselNrt,
            loa: pdaRequestData.vesselLoa,
            beam: pdaRequestData.vesselBeam,
            draft: pdaRequestData.vesselDraft,
          },
          send_email: true,
          preview_only: false,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        alert(data.error || 'Error al enviar la solicitud de PDA al consignatario');
        setIsSendingResend(false);
        return;
      }

      setSendResult(data);
      if (data.email_sent) {
        setRequestedAgentEmails((prev) => new Set(prev).add(agencyEmail.toLowerCase().trim()));
        if (typeof window !== 'undefined') {
          if (typeof window.showToast === 'function') {
            window.showToast(`✅ Invitación Portal PDA enviada con éxito a ${agencyEmail} vía Resend`);
          } else {
            notifySuccess(`Invitación Portal PDA enviada con éxito a ${agencyEmail} vía Resend`, 'Portal PDA');
          }
        }
      }
      fetchReceivedPdas();
    } catch (err) {
      alert('Error de conexión al enviar la invitación');
    } finally {
      setIsSendingResend(false);
    }
  };

  // Subir / Analizar PDF de PDA
  const handleUploadAndParsePdf = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadPdfError('');
    setIsUploadingPdf(true);

    try {
      const reader = new FileReader();
      reader.onload = async (evt) => {
        const base64DataUrl = evt.target.result;

        const headers = {
          'Content-Type': 'application/json',
          'x-role': 'OWNER',
        };
        if (ownerOrgId) headers['x-organization-id'] = ownerOrgId;

        const manualAmt = Number(pdfTotalAmount);
        const totalPdaUsdToSend = Number.isFinite(manualAmt) && manualAmt > 0 ? manualAmt : null;

        const res = await fetch('/api/share-pda-owner', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            action: 'PARSE_PDF',
            inquiry_id: inquiryId || undefined,
            fixture_id: inquiry?.brokerFixtureId || `INQ-${inquiryId}`,
            port_role: pdfPortRole,
            port_name: pdfPortRole === 'POL' ? polName : podName,
            agency_name: pdfAgentName.trim() || 'Agencia Consignataria',
            owner_email: ownerEmail || undefined,
            send_email: false,
            total_pda_usd: totalPdaUsdToSend,
            currency: pdfCurrency,
            notes: pdfNotes.trim(),
            has_pdf: true,
            pdf_file_name: file.name,
            pdf_data_url: base64DataUrl,
            breakdown: pdfBreakdown,
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          setUploadPdfError(data.error || 'Error al analizar el PDF de PDA. Por favor introduzca el importe manualmente.');
          setIsUploadingPdf(false);
          return;
        }

        setIsPdfFormOpen(false);
        setPdfAgentName('');
        setPdfTotalAmount('');
        setPdfNotes('');
        setIsUploadingPdf(false);
        fetchReceivedPdas();

        const returnedTotal = data.share?.payload_json?.total_pda_usd ?? (totalPdaUsdToSend || 0);
        const returnedAgency = data.share?.payload_json?.agency_name || pdfAgentName.trim() || 'Agencia Consignataria';

        if (typeof onPdaReceivedNotification === 'function') {
          onPdaReceivedNotification({
            port: pdfPortRole === 'POL' ? polName : podName,
            port_role: pdfPortRole,
            agency_name: returnedAgency,
            total_pda_usd: returnedTotal,
            inquiry_id: inquiryId,
          });
        }
      };
      reader.readAsDataURL(file);
    } catch (err) {
      setUploadPdfError('Error al leer el archivo PDF.');
      setIsUploadingPdf(false);
    }
  };

  if (!isOpen) return null;

  const filteredPol = polAgents.filter((a) => {
    if (!polSearch) return true;
    const q = polSearch.toLowerCase();
    return (a.company_name || a.name || '').toLowerCase().includes(q) || (a.email || '').toLowerCase().includes(q);
  });

  const filteredPod = podAgents.filter((a) => {
    if (!podSearch) return true;
    const q = podSearch.toLowerCase();
    return (a.company_name || a.name || '').toLowerCase().includes(q) || (a.email || '').toLowerCase().includes(q);
  });

  const pdaCount = receivedPdas.length;

  return (
    <>
      <div
        data-modal-backdrop="true"
        className="sc-modal-backdrop fixed inset-0 z-[9990] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-14 pb-4 px-3"
        role="dialog"
        aria-modal="true"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[calc(100vh-4rem)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        >
          {/* Cabecera Principal */}
          <div className="shrink-0 px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center text-sm font-black shadow-2xs">
                <i className="fa-solid fa-file-invoice-dollar"></i>
              </div>
              <div>
                <h3 className="font-black text-sm text-slate-900 tracking-wide flex items-center gap-2">
                  <span>Agentes Portuarios & PDAs (Costes de Escala)</span>
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-100 text-indigo-900 border border-indigo-200">
                    {polName} ➔ {podName}
                  </span>
                </h3>
                <p className="text-[11px] text-slate-500 font-medium">
                  Solicita cotizaciones oficiales con protocolo Zero-Leak, compara proformas de consignatarios y aplica a Cerebro.ia
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 transition flex items-center justify-center text-sm font-bold cursor-pointer"
              title="Cerrar"
            >
              <i className="fa-solid fa-xmark"></i>
            </button>
          </div>

          {/* Barra de Pestañas */}
          <div className="shrink-0 px-5 py-2 bg-slate-100/70 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-1.5 bg-slate-200/80 p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setActiveTab('pol_agents')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'pol_agents'
                    ? 'bg-white text-indigo-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <i className="fa-solid fa-anchor text-sky-600 text-[11px]"></i>
                <span>Agentes POL · {polName}</span>
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-slate-100 text-slate-700">
                  {polAgents.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('pod_agents')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'pod_agents'
                    ? 'bg-white text-indigo-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <i className="fa-solid fa-anchor text-teal-600 text-[11px]"></i>
                <span>Agentes POD · {podName}</span>
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-slate-100 text-slate-700">
                  {podAgents.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('received_pdas')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'received_pdas'
                    ? 'bg-white text-emerald-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <i className="fa-solid fa-receipt text-emerald-600 text-[11px]"></i>
                <span>PDAs Recibidas</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                  pdaCount > 0 ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'
                }`}>
                  {pdaCount}
                </span>
              </button>
            </div>

            {/* Acción de Subir / Analizar PDF */}
            <button
              type="button"
              onClick={() => setIsPdfFormOpen((prev) => !prev)}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <i className="fa-solid fa-file-pdf"></i>
              <span>Subir / Analizar PDF de PDA</span>
            </button>
          </div>

          {/* Formulario Emergente para Subir/Analizar PDF */}
          {isPdfFormOpen && (
            <div className="shrink-0 p-4 bg-emerald-50/80 border-b border-emerald-200 text-xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-bold text-xs text-emerald-950 uppercase flex items-center gap-1.5">
                  <i className="fa-solid fa-cloud-arrow-up text-emerald-700"></i>
                  <span>Subir y Desglosar Proforma PDF de Agente Externo</span>
                </span>
                <button
                  type="button"
                  onClick={() => setIsPdfFormOpen(false)}
                  className="text-slate-400 hover:text-slate-700 text-xs font-bold"
                >
                  ✕
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Agencia Consignataria *</label>
                  <input
                    type="text"
                    value={pdfAgentName}
                    onChange={(e) => setPdfAgentName(e.target.value)}
                    placeholder="ej. Marmedsa Algeciras"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Puerto / Tramo *</label>
                  <select
                    value={pdfPortRole}
                    onChange={(e) => setPdfPortRole(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white text-slate-900 font-bold"
                  >
                    <option value="POL">POL (Carga) · {polName}</option>
                    <option value="POD">POD (Descarga) · {podName}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Importe Total ($ USD) *</label>
                  <input
                    type="number"
                    step="0.01"
                    value={pdfTotalAmount}
                    onChange={(e) => setPdfTotalAmount(e.target.value)}
                    placeholder="12500"
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-mono bg-white text-slate-900 font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Seleccionar Archivo PDF *</label>
                  <input
                    type="file"
                    accept=".pdf,application/pdf"
                    onChange={handleUploadAndParsePdf}
                    disabled={isUploadingPdf}
                    className="w-full text-[10px] text-slate-600 file:mr-2 file:py-1 file:px-2 file:rounded-md file:border-0 file:text-[11px] file:font-bold file:bg-emerald-100 file:text-emerald-800 hover:file:bg-emerald-200"
                  />
                </div>
              </div>

              {uploadPdfError && (
                <p className="text-xs text-rose-600 font-bold">{uploadPdfError}</p>
              )}
            </div>
          )}

          {/* Cuerpo Principal con Scroll */}
          <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-4 text-xs">
            {/* PESTAÑA 1: AGENTES POL */}
            {activeTab === 'pol_agents' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="relative flex-1 min-w-[220px]">
                    <i className="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-slate-400 text-xs"></i>
                    <input
                      type="text"
                      placeholder={`Buscar consignatario en ${polName}...`}
                      value={polSearch}
                      onChange={(e) => setPolSearch(e.target.value)}
                      className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => handleOpenRequestModal({}, 'POL')}
                    className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                  >
                    <i className="fa-solid fa-plus text-[11px]"></i>
                    <span>Solicitud a agente manual</span>
                  </button>
                </div>

                {agentsError && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <i className="fa-solid fa-triangle-exclamation text-amber-600"></i>
                      <span>{agentsError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={fetchAgents}
                      className="px-2 py-1 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold text-[10px]"
                    >
                      Reintentar
                    </button>
                  </div>
                )}

                {isLoadingAgents ? (
                  <div className="p-8 text-center text-slate-400 space-y-2">
                    <i className="fa-solid fa-spinner fa-spin text-lg text-indigo-600"></i>
                    <p className="font-semibold text-xs">Cargando agentes de {polName} desde Neon Database...</p>
                  </div>
                ) : filteredPol.length === 0 ? (
                  <div className="p-8 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200 space-y-2">
                    <p className="font-semibold text-xs">No se encontraron agencias consignatarias en {polName}.</p>
                    <button
                      type="button"
                      onClick={() => handleOpenRequestModal({}, 'POL')}
                      className="px-3 py-1 rounded-lg bg-indigo-50 text-indigo-700 font-bold text-xs hover:bg-indigo-100"
                    >
                      Introducir email de agente manualmente
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs">
                    {filteredPol.map((ag, idx) => {
                      const agEmail = ag.effective_email || ag.resolved_email || ag.counterparty_email || ag.email || '';
                      const isRequested = Boolean(agEmail && requestedAgentEmails.has(agEmail.toLowerCase().trim()));

                      return (
                      <div
                        key={ag.company_id || ag.id || idx}
                        className="p-3.5 hover:bg-slate-50 flex items-center justify-between gap-3 transition"
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-extrabold text-slate-900 text-xs truncate">
                              {ag.company_name || ag.custom_name || ag.name}
                            </span>
                            {ag.country_code && (
                              <span className="px-1.5 py-0.2 rounded bg-slate-100 border border-slate-200 text-slate-700 font-mono font-bold text-[10px]">
                                {ag.country_code}
                              </span>
                            )}
                            {(ag.email_tier === 'DESK' || ag.tier === 'DESK') && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-black bg-indigo-100 text-indigo-900 border border-indigo-200">
                                DESK
                              </span>
                            )}
                            {ag.databridge_trust_rating != null && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                ★ {Number(ag.databridge_trust_rating).toFixed(1)}/5
                              </span>
                            )}
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-sky-50 text-sky-800 border border-sky-200">
                              POL · {polName}
                            </span>
                            {isRequested && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                                ✓ PDA Solicitada
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3 text-[11px] text-slate-500 font-mono flex-wrap">
                            <span className="truncate">
                              {agEmail || 'Sin email registrado'}
                            </span>
                            {ag.website && (
                              <a
                                href={ag.website}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-blue-600 hover:text-blue-800 underline font-sans font-bold flex items-center gap-1"
                                title="Sitio web oficial"
                              >
                                <i className="fa-solid fa-globe text-[10px]"></i>
                                <span>Web</span>
                              </a>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleOpenRequestModal(ag, 'POL')}
                          className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs transition shadow-2xs flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          <i className="fa-solid fa-paper-plane text-[10px]"></i>
                          <span>Solicitar PDA</span>
                        </button>
                      </div>
                    );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* PESTAÑA 2: AGENTES POD */}
            {activeTab === 'pod_agents' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="relative flex-1 min-w-[220px]">
                    <i className="fa-solid fa-magnifying-glass absolute left-3 top-2.5 text-slate-400 text-xs"></i>
                    <input
                      type="text"
                      placeholder={`Buscar consignatario en ${podName}...`}
                      value={podSearch}
                      onChange={(e) => setPodSearch(e.target.value)}
                      className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-300 text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => handleOpenRequestModal({}, 'POD')}
                    className="px-3.5 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                  >
                    <i className="fa-solid fa-plus text-[11px]"></i>
                    <span>Solicitud a agente manual</span>
                  </button>
                </div>

                {agentsError && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <i className="fa-solid fa-triangle-exclamation text-amber-600"></i>
                      <span>{agentsError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={fetchAgents}
                      className="px-2 py-1 rounded bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold text-[10px]"
                    >
                      Reintentar
                    </button>
                  </div>
                )}

                {isLoadingAgents ? (
                  <div className="p-8 text-center text-slate-400 space-y-2">
                    <i className="fa-solid fa-spinner fa-spin text-lg text-teal-600"></i>
                    <p className="font-semibold text-xs">Cargando agentes de {podName} desde Neon Database...</p>
                  </div>
                ) : filteredPod.length === 0 ? (
                  <div className="p-8 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200 space-y-2">
                    <p className="font-semibold text-xs">No se encontraron agencias consignatarias en {podName}.</p>
                    <button
                      type="button"
                      onClick={() => handleOpenRequestModal({}, 'POD')}
                      className="px-3 py-1 rounded-lg bg-teal-50 text-teal-700 font-bold text-xs hover:bg-teal-100"
                    >
                      Introducir email de agente manualmente
                    </button>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden bg-white shadow-2xs">
                    {filteredPod.map((ag, idx) => {
                      const agEmail = ag.effective_email || ag.resolved_email || ag.counterparty_email || ag.email || '';
                      const isRequested = Boolean(agEmail && requestedAgentEmails.has(agEmail.toLowerCase().trim()));

                      return (
                      <div
                        key={ag.company_id || ag.id || idx}
                        className="p-3.5 hover:bg-slate-50 flex items-center justify-between gap-3 transition"
                      >
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-extrabold text-slate-900 text-xs truncate">
                              {ag.company_name || ag.custom_name || ag.name}
                            </span>
                            {ag.country_code && (
                              <span className="px-1.5 py-0.2 rounded bg-slate-100 border border-slate-200 text-slate-700 font-mono font-bold text-[10px]">
                                {ag.country_code}
                              </span>
                            )}
                            {(ag.email_tier === 'DESK' || ag.tier === 'DESK') && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-black bg-teal-100 text-teal-900 border border-teal-200">
                                DESK
                              </span>
                            )}
                            {ag.databridge_trust_rating != null && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                ★ {Number(ag.databridge_trust_rating).toFixed(1)}/5
                              </span>
                            )}
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-mono bg-teal-50 text-teal-800 border border-teal-200">
                              POD · {podName}
                            </span>
                            {isRequested && (
                              <span className="px-1.5 py-0.2 rounded text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                                ✓ PDA Solicitada
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3 text-[11px] text-slate-500 font-mono flex-wrap">
                            <span className="truncate">
                              {agEmail || 'Sin email registrado'}
                            </span>
                            {ag.website && (
                              <a
                                href={ag.website}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-teal-600 hover:text-teal-800 underline font-sans font-bold flex items-center gap-1"
                                title="Sitio web oficial"
                              >
                                <i className="fa-solid fa-globe text-[10px]"></i>
                                <span>Web</span>
                              </a>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleOpenRequestModal(ag, 'POD')}
                          className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs transition shadow-2xs flex items-center gap-1.5 cursor-pointer shrink-0"
                        >
                          <i className="fa-solid fa-paper-plane text-[10px]"></i>
                          <span>Solicitar PDA</span>
                        </button>
                      </div>
                    );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* PESTAÑA 3: PDAS RECIBIDAS */}
            {activeTab === 'received_pdas' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-xs text-slate-800 uppercase tracking-wide flex items-center gap-1.5">
                    <i className="fa-solid fa-scale-balanced text-emerald-600"></i>
                    <span>Comparador de Proformas Recibidas ({receivedPdas.length})</span>
                  </h4>
                  {isLoadingPdas && (
                    <span className="text-[10px] text-indigo-600 flex items-center gap-1 font-bold">
                      <i className="fa-solid fa-spinner fa-spin"></i>
                      <span>Sincronizando...</span>
                    </span>
                  )}
                </div>

                {receivedPdas.length === 0 ? (
                  <div className="p-10 text-center text-slate-400 bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-2">
                    <i className="fa-solid fa-receipt text-2xl text-slate-300"></i>
                    <p className="font-semibold text-xs">No se han recibido cotizaciones de PDA todavía para este viaje.</p>
                    <p className="text-[11px] text-slate-500">
                      Usa las pestañas de Agentes POL / POD para solicitar una proforma oficial o sube un PDF directamente.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3">
                    {receivedPdas.map((pda, idx) => {
                      const p = pda.payload_json || {};
                      const role = String(pda.port_role || p.port_role || 'POL').toUpperCase();
                      const pPort = pda.port_name || p.port_name || (role === 'POL' ? polName : podName);
                      const totalUsd = Number(p.total_pda_usd || pda.total_pda_usd || 0);
                      const currency = p.currency || 'USD';
                      const breakdown = p.breakdown || {};
                      const hasPdf = Boolean(p.has_pdf || p.pdf_data_url || pda.pdf_data_url);
                      const pdfUrl = p.pdf_data_url || pda.pdf_data_url;
                      const pdfName = p.pdf_file_name || pda.pdf_file_name || 'PDA_Oficial.pdf';
                      const isApplied = appliedPdaByLeg
                        ? appliedPdaByLeg[role] === pda.id
                        : appliedPdaId === pda.id || Boolean(p.appliedToCalc);

                      return (
                        <div
                          key={pda.id || idx}
                          className={`p-4 rounded-xl border text-xs space-y-3 transition ${
                            isApplied ? 'bg-emerald-50/70 border-emerald-300 ring-1 ring-emerald-300 shadow-2xs' : 'bg-white border-slate-200 hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-100 pb-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-black text-slate-900 text-sm">
                                {p.agency_name || pda.agency_name || 'Agencia Consignataria'}
                              </span>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                role === 'POL' ? 'bg-sky-100 text-sky-800' : 'bg-teal-100 text-teal-800'
                              }`}>
                                {role}: {pPort}
                              </span>
                              {isApplied && (
                                <span className="px-2 py-0.5 rounded text-[10px] font-black bg-emerald-600 text-white shadow-2xs flex items-center gap-1">
                                  <i className="fa-solid fa-check text-[9px]"></i>
                                  <span>✓ Aplicada en Calculadora</span>
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-3">
                              <span className="font-mono font-black text-emerald-800 text-base">
                                ${totalUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {currency}
                              </span>
                            </div>
                          </div>

                          {/* Desglose estructurado por partidas */}
                          <div className="p-2.5 bg-slate-50 rounded-lg border border-slate-100">
                            <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 block mb-1.5">
                              Desglose Estructurado de Gastos Portuarios
                            </span>
                            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 text-[11px]">
                              <div>
                                <span className="text-slate-400 block text-[9px] uppercase font-bold">Port Dues</span>
                                <span className="font-mono font-bold text-slate-800">
                                  {breakdown.port_dues_usd != null ? `$${Number(breakdown.port_dues_usd).toLocaleString()}` : '—'}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[9px] uppercase font-bold">Pilotage</span>
                                <span className="font-mono font-bold text-slate-800">
                                  {breakdown.pilotage_usd != null ? `$${Number(breakdown.pilotage_usd).toLocaleString()}` : '—'}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[9px] uppercase font-bold">Towage</span>
                                <span className="font-mono font-bold text-slate-800">
                                  {breakdown.towage_usd != null ? `$${Number(breakdown.towage_usd).toLocaleString()}` : '—'}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[9px] uppercase font-bold">Mooring</span>
                                <span className="font-mono font-bold text-slate-800">
                                  {breakdown.mooring_usd != null ? `$${Number(breakdown.mooring_usd).toLocaleString()}` : '—'}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[9px] uppercase font-bold">Agency Fee</span>
                                <span className="font-mono font-bold text-slate-800">
                                  {breakdown.agency_fee_usd != null ? `$${Number(breakdown.agency_fee_usd).toLocaleString()}` : '—'}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[9px] uppercase font-bold">Taxes / Other</span>
                                <span className="font-mono font-bold text-slate-800">
                                  {breakdown.other_usd != null ? `$${Number(breakdown.other_usd).toLocaleString()}` : '—'}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* Pie de acciones del item */}
                          <div className="flex items-center justify-between flex-wrap gap-2 pt-1">
                            <div className="flex items-center gap-2">
                              {hasPdf && pdfUrl && (
                                <a
                                  href={pdfUrl}
                                  download={pdfName}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-800 border border-red-200 text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer"
                                >
                                  <i className="fa-solid fa-file-pdf text-red-600"></i>
                                  <span>Ver / Descargar PDF</span>
                                </a>
                              )}
                              {p.notes && (
                                <span className="text-slate-500 italic text-[11px] truncate max-w-xs">
                                  Notas: {p.notes}
                                </span>
                              )}
                            </div>

                            <div>
                              {isApplied ? (
                                <span className="px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-800 font-bold text-xs border border-emerald-300 flex items-center gap-1 shadow-2xs">
                                  <i className="fa-solid fa-check text-[10px]"></i>
                                  <span>✓ Aplicada a Calculadora</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onApplyPdaToCalculator(pda)}
                                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs transition shadow-2xs flex items-center gap-1.5 cursor-pointer"
                                >
                                  <i className="fa-solid fa-calculator text-[10px]"></i>
                                  <span>Aplicar a Calculadora</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Pie Fijo del Modal */}
          <div className="shrink-0 px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
            <span className="text-[11px] text-slate-500">
              Zero-Leak Maritime Protocol: los agentes reciben únicamente requerimientos técnicos del buque.
            </span>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold text-xs transition cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>

      {/* Modal Idéntico de Solicitud de PDA (Bróker Reutilizado) */}
      <PdaRequestModal
        isOpen={isRequestModalOpen}
        onClose={() => setIsRequestModalOpen(false)}
        pdaRequestData={pdaRequestData}
        onUpdateField={handleUpdateField}
        pdaRequestText={pdaRequestText}
        onChangeText={setPdaRequestText}
        referenceVesselOptions={referenceVesselOptions}
        onSelectReferenceVessel={handleSelectReferenceVessel}
        onCopy={handleCopy}
        onCopyWhatsApp={handleCopyWhatsApp}
        onToggleHtmlPreview={handleToggleHtmlPreview}
        showHtmlPreview={showHtmlPreview}
        previewHtml={previewHtml}
        isLoadingPreview={isLoadingPreview}
        onSendResend={handleSendResend}
        isSending={isSendingResend}
        sendResult={sendResult}
        copyFeedback={copyFeedback}
        userRole="OWNER"
        userEmail={ownerEmail}
      />
    </>
  );
}

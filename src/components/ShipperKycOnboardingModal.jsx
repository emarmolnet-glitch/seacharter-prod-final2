import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useCommercialPortalLang, tPortal as commercialTPortal, getMaritimeApiHeaders } from '../i18n/commercialPortalI18n.mjs';

const MAX_FILE_SIZE_BYTES = 3 * 1024 * 1024; // 3 MB per file
const ALLOWED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];

export default function ShipperKycOnboardingModal({ isOpen, onClose, onCreated, initialData = null }) {
  const { lang } = useCommercialPortalLang();
  // Diccionario unificado estático: tPortal traduce a EN si lang === 'en', y preserva ES base para español y lenguajes secundarios.
  const tPortal = (key, targetLang = lang, params) => commercialTPortal(key, targetLang, params);
  const [step, setStep] = useState(1); // 1: Datos Corporativos, 2: Documentación KYC, 3: Solicitud de Carga
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successResult, setSuccessResult] = useState(null);

  // Paso 1: Datos Corporativos
  const [corporateData, setCorporateData] = useState({
    legal_name: initialData?.name || initialData?.legal_name || '',
    tax_id_vat: initialData?.taxIdVat || initialData?.tax_id_vat || '',
    country_code: initialData?.countryCode || initialData?.country_code || 'ES',
    fiscal_address: initialData?.fiscalAddress || initialData?.fiscal_address || '',
    incorporation_date: '',
    legal_representative_name: '',
    domain: initialData?.domain || '',
    contact_email: initialData?.email || initialData?.contact_email || '',
  });

  useEffect(() => {
    if (isOpen && initialData) {
      setCorporateData((prev) => ({
        ...prev,
        legal_name: initialData.name || initialData.legal_name || prev.legal_name || '',
        tax_id_vat: initialData.taxIdVat || initialData.tax_id_vat || prev.tax_id_vat || '',
        country_code: initialData.countryCode || initialData.country_code || prev.country_code || 'ES',
        fiscal_address: initialData.fiscalAddress || initialData.fiscal_address || prev.fiscal_address || '',
        contact_email: initialData.email || initialData.contact_email || prev.contact_email || '',
      }));
    }
  }, [isOpen, initialData]);

  // Búsqueda rápida con debounce (lookup)
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupResults, setLookupResults] = useState([]);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const lookupTimerRef = useRef(null);

  // Paso 2: Documentación KYC
  const [solvencyOption, setSolvencyOption] = useState('LEVEL_2'); // 'LEVEL_2' (Auditado) o 'LEVEL_1' (Alternativas)
  const [documents, setDocuments] = useState({
    INCORPORATION_DEED: null,
    TAX_ID_CERT: null,
    LEGAL_REP_ID: null,
    AUDITED_FINANCIALS: null,
    PROVISIONAL_BALANCE: null,
    RECENT_TAX_RETURN: null,
    BANK_REFERENCE: null,
  });

  // Paso 3: Solicitud de Carga Opcional
  const [includeInquiry, setIncludeInquiry] = useState(true);
  const [inquiryData, setInquiryData] = useState({
    cargo_product: 'Trigo a granel (Wheat bulk)',
    cargo_qty_mt: 7500,
    pol_name: 'Bilbao',
    pod_name: 'Casablanca',
    laycan_start: new Date(Date.now() + 86400000 * 5).toISOString().slice(0, 10),
    laycan_end: new Date(Date.now() + 86400000 * 12).toISOString().slice(0, 10),
    load_rate_mt_day: 1500,
    load_laytime_terms: 'SHINC',
    discharge_rate_mt_day: 2000,
    discharge_laytime_terms: 'SHINC',
    freight_terms: 'FIOST',
  });

  // Handle lookup debounce
  useEffect(() => {
    if (!lookupQuery.trim() || lookupQuery.length < 3) {
      setLookupResults([]);
      return;
    }

    if (lookupTimerRef.current) clearTimeout(lookupTimerRef.current);

    lookupTimerRef.current = setTimeout(async () => {
      setIsLookingUp(true);
      try {
        const res = await fetch(`/api/databridge/kyc/lookup?q=${encodeURIComponent(lookupQuery)}`);
        if (res.ok) {
          const data = await res.json();
          const rows = data.data || data.companies || data.results || data.matches || [];
          setLookupResults(rows);
        } else {
          setLookupResults([]);
        }
      } catch (err) {
        console.warn('Error en lookup DataBridge:', err);
        setLookupResults([]);
      } finally {
        setIsLookingUp(false);
      }
    }, 350);

    return () => {
      if (lookupTimerRef.current) clearTimeout(lookupTimerRef.current);
    };
  }, [lookupQuery]);

  const selectLookupCompany = (comp) => {
    setCorporateData((prev) => ({
      ...prev,
      legal_name: comp.company_name || comp.legal_name || comp.name || prev.legal_name,
      tax_id_vat: comp.tax_id_vat || comp.vat || comp.nif || prev.tax_id_vat,
      country_code: comp.country_code || prev.country_code,
      fiscal_address: comp.fiscal_address || comp.address || prev.fiscal_address,
      domain: comp.domain || comp.website || prev.domain,
      contact_email: comp.contact_email || comp.desk_email || comp.fallback_email || comp.email || prev.contact_email,
    }));
    setLookupResults([]);
    setLookupQuery('');
  };

  const handleFileChange = (docType, file) => {
    setErrorMessage('');
    if (!file) {
      setDocuments((prev) => ({ ...prev, [docType]: null }));
      return;
    }

    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      setErrorMessage(lang === 'en' ? `File for ${docType} must be PDF, JPG or PNG.` : `El archivo para ${docType} debe ser PDF, JPG o PNG.`);
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setErrorMessage(lang === 'en' ? `File for ${docType} exceeds 3 MB limit.` : `El archivo para ${docType} excede el límite máximo de 3 MB.`);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setDocuments((prev) => ({
        ...prev,
        [docType]: {
          file_name: file.name,
          mime_type: file.type,
          base64: reader.result,
        },
      }));
    };
    reader.onerror = () => {
      setErrorMessage(lang === 'en' ? 'Error reading file in browser.' : 'Error al leer el archivo en el navegador.');
    };
    reader.readAsDataURL(file);
  };

  const handleValidateStep1 = () => {
    setErrorMessage('');
    if (!corporateData.legal_name.trim()) {
      setErrorMessage(lang === 'en' ? 'Company legal name is required.' : 'La razón social o nombre de empresa es obligatorio.');
      return false;
    }
    if (!corporateData.tax_id_vat.trim()) {
      setErrorMessage(lang === 'en' ? 'Tax ID / VAT number is required.' : 'El NIF / CIF / Tax ID / VAT es obligatorio.');
      return false;
    }
    if (!corporateData.country_code || corporateData.country_code.length !== 2) {
      setErrorMessage(lang === 'en' ? 'Enter a 2-character ISO-2 country code (e.g. ES, NL, GB).' : 'Introduce un código de país ISO-2 de 2 caracteres (ej. ES, NL, GB).');
      return false;
    }
    if (!corporateData.contact_email || !corporateData.contact_email.includes('@')) {
      setErrorMessage(lang === 'en' ? 'Enter a valid corporate contact email.' : 'Introduce un correo electrónico corporativo válido.');
      return false;
    }
    setStep(2);
    return true;
  };

  const handleValidateStep2 = () => {
    setErrorMessage('');
    // Validar identidad obligatoria
    if (!documents.INCORPORATION_DEED) {
      setErrorMessage(lang === 'en' ? 'Certificate of Incorporation is required (INCORPORATION_DEED).' : 'Falta la Escritura de Constitución (INCORPORATION_DEED).');
      return false;
    }
    if (!documents.TAX_ID_CERT) {
      setErrorMessage(lang === 'en' ? 'Tax ID Certificate is required (TAX_ID_CERT).' : 'Falta el Certificado NIF / Tax ID (TAX_ID_CERT).');
      return false;
    }
    if (!documents.LEGAL_REP_ID) {
      setErrorMessage(lang === 'en' ? 'Legal Representative ID document is required (LEGAL_REP_ID).' : 'Falta el Documento de Identidad del Representante Legal (LEGAL_REP_ID).');
      return false;
    }

    // Validar solvencia
    if (solvencyOption === 'LEVEL_2') {
      if (!documents.AUDITED_FINANCIALS) {
        setErrorMessage(lang === 'en' ? 'For Level 2 (Audited), Audited Financial Statements are required.' : 'Para Nivel 2 (Auditado) se requiere adjuntar los Estados Financieros Auditados.');
        return false;
      }
    } else {
      if (!documents.PROVISIONAL_BALANCE && !documents.RECENT_TAX_RETURN && !documents.BANK_REFERENCE) {
        setErrorMessage(lang === 'en' ? 'For Level 1, at least one solvency document is required (Balance, Tax Return or Bank Reference).' : 'Para Nivel 1 se requiere adjuntar al menos un documento de solvencia (Balance, Impuestos o Certificado Bancario).');
        return false;
      }
    }

    setStep(3);
    return true;
  };

  const handleSubmitOnboarding = async () => {
    setErrorMessage('');
    setIsSubmitting(true);

    try {
      // Filtrar y preparar documentos
      const docsArray = [];
      Object.entries(documents).forEach(([type, item]) => {
        if (item && item.base64) {
          docsArray.push({
            document_type: type,
            file_name: item.file_name,
            mime_type: item.mime_type,
            base64: item.base64,
          });
        }
      });

      const payload = {
        legal_name: corporateData.legal_name.trim(),
        tax_id_vat: corporateData.tax_id_vat.trim().toUpperCase(),
        country_code: corporateData.country_code.trim().toUpperCase(),
        fiscal_address: corporateData.fiscal_address.trim(),
        incorporation_date: corporateData.incorporation_date || null,
        legal_representative_name: corporateData.legal_representative_name.trim(),
        domain: corporateData.domain.trim(),
        contact_email: corporateData.contact_email.trim().toLowerCase(),
        documents: docsArray,
        inquiry: includeInquiry ? inquiryData : null,
        lang,
        uiLanguage: lang,
      };

      const apiHeaders = typeof getMaritimeApiHeaders === 'function' ? getMaritimeApiHeaders() : {};
      const res = await fetch('/api/v1/charterer/kyc-onboarding', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...apiHeaders,
        },
        body: JSON.stringify(payload),
      });

      const result = await res.json();

      if (!res.ok || !result.success) {
        throw new Error(result.error || `Error del servidor (${res.status})`);
      }

      setSuccessResult(result);

      // Notificar actualización de consultas y sincronizar con Portal Armador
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
          console.warn('[ShipperKycOnboardingModal] BroadcastChannel sync notice:', bcErr);
        }
      }

      if (typeof onCreated === 'function') {
        onCreated(result);
      }
    } catch (err) {
      console.error('Error al enviar onboarding KYC:', err);
      setErrorMessage(err.message || 'Error inesperado al conectar con el servidor.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const modalContent = (
    <div
      data-allow-charterer-60="true"
      data-plan-gate-exempt="true"
      data-modal-backdrop="true"
      className="sc-modal-backdrop fixed inset-0 z-[12000] flex items-center justify-center p-4 backdrop-blur-xs overflow-y-auto"
    >
      <div
        data-allow-charterer-60="true"
        data-plan-gate-exempt="true"
        className="bg-white border border-slate-200 rounded-3xl w-full max-w-4xl max-h-[calc(100vh-116px)] shadow-2xl overflow-hidden flex flex-col"
      >
        {/* Cabecera Modal */}
        <div data-modal-header="true" className="sc-modal-header bg-slate-50 border-b border-slate-200 px-6 py-4 flex items-center justify-between w-full shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xl">🛡️</span>
              <h2 className="text-base font-black text-slate-900 tracking-tight">
                {tPortal('Alta KYC Cargador / Bóveda Documental', lang)}
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {tPortal('Conexión Zero-Leak con DataBridge Core PRO · Motor 5 Pilares', lang)}
            </p>
          </div>
          <button
            type="button"
            data-allow-charterer-60="true"
            onClick={onClose}
            className="sc-modal-close-btn ml-auto shrink-0 text-slate-400 hover:text-slate-600 font-bold p-1 rounded-lg transition cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Barra de progreso de pasos */}
        <div className="grid grid-cols-3 border-b border-slate-100 bg-slate-50/50 text-center text-xs font-bold text-slate-500">
          <div className={`py-2.5 border-b-2 transition ${step === 1 ? 'border-blue-600 text-blue-700 bg-white' : 'border-transparent'}`}>
            {tPortal('1. Datos Corporativos', lang)}
          </div>
          <div className={`py-2.5 border-b-2 transition ${step === 2 ? 'border-blue-600 text-blue-700 bg-white' : 'border-transparent'}`}>
            {tPortal('2. Bóveda Documental KYC', lang)}
          </div>
          <div className={`py-2.5 border-b-2 transition ${step === 3 ? 'border-blue-600 text-blue-700 bg-white' : 'border-transparent'}`}>
            {tPortal('3. Solicitud de Carga (Opcional)', lang)}
          </div>
        </div>

        {/* Mensaje de error global si existe */}
        {errorMessage && (
          <div className="mx-6 mt-4 p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-medium flex items-center gap-2">
            <span>⚠️</span>
            <span>{errorMessage}</span>
          </div>
        )}

        {/* CUERPO DEL MODAL */}
        <div className="p-6 overflow-y-auto space-y-4 text-xs text-slate-700 flex-1 min-h-0">
          {successResult ? (
            /* Vista de Éxito */
            <div className="text-center py-8 space-y-4">
              <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center text-3xl mx-auto shadow-xs">
                ✓
              </div>
              <h3 className="text-lg font-black text-slate-900">
                {tPortal('¡Alta KYC Completada con Éxito!', lang)}
              </h3>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                {lang === 'en'
                  ? `The company has been linked with DataBridge Document Vault and its KYC level registered as `
                  : `La empresa ha sido vinculada con la Bóveda Documental de DataBridge y su nivel KYC ha sido registrado como `}
                <strong className={
                  String(successResult.company?.kycStatus || 'PENDING_REVIEW').includes('VERIFIED')
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }>
                  {successResult.company?.kycStatus || 'PENDING_REVIEW'}
                </strong>.
              </p>
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 max-w-md mx-auto text-left space-y-1 text-xs">
                <div><strong>{tPortal('Razón Social de la Empresa', lang)}:</strong> {successResult.company?.name}</div>
                <div><strong>{tPortal('NIF / CIF / VAT Number', lang)}:</strong> {successResult.company?.taxIdVat}</div>
                <div><strong>ID DataBridge:</strong> #{successResult.company?.databridgeCompanyId}</div>
                {successResult.inquiryId && (
                  <div className="text-blue-700 font-bold mt-2 pt-2 border-t border-slate-200">
                    {lang === 'en' ? '✓ Cargo inquiry created in Shipowner Control Tower.' : '✓ Consulta de carga creada en la Torre del Armador.'}
                  </div>
                )}
              </div>
              <button
                type="button"
                data-allow-charterer-60="true"
                onClick={onClose}
                className="mt-4 px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold shadow-xs transition cursor-pointer"
              >
                {tPortal('Cerrar y Ver Solicitudes', lang)}
              </button>
            </div>
          ) : (
            <>
              {/* PASO 1: DATOS CORPORATIVOS */}
              {step === 1 && (
                <div className="space-y-4">
                  {/* Buscador de autocompletado en DataBridge */}
                  <div className="bg-blue-50/60 border border-blue-200/80 rounded-2xl p-3.5 space-y-2">
                    <label className="block text-[11px] font-bold text-blue-900 uppercase">
                      {lang === 'fr'
                        ? "AUTO-COMPLÉTER DEPUIS DATABRIDGE LOOKUP (OPTIONNEL)"
                        : tPortal('🔍 Autocompletar desde DataBridge Lookup (Opcional)', lang)}
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        value={lookupQuery}
                        onChange={(e) => setLookupQuery(e.target.value)}
                        placeholder={tPortal('Escribe el nombre o CIF para buscar en DataBridge...', lang)}
                        className="w-full bg-white border border-blue-300 rounded-xl px-3 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      {isLookingUp && (
                        <span className="absolute right-3 top-2.5 text-xs text-slate-400">{tPortal('Buscando...', lang)}</span>
                      )}
                    </div>
                    {lookupResults.length > 0 && (
                      <div className="bg-white border border-blue-200 rounded-xl shadow-lg max-h-40 overflow-y-auto divide-y divide-slate-100">
                        {lookupResults.map((c) => (
                          <button
                            key={c.id || c.tax_id_vat || c.taxIdVat || c.company_name || c.legal_name}
                            type="button"
                            onClick={() => selectLookupCompany(c)}
                            className="w-full text-left p-2.5 hover:bg-blue-50 text-xs flex justify-between items-center transition cursor-pointer"
                          >
                            <div className="flex flex-col pr-2">
                              <span className="font-bold text-slate-800">{c.company_name || c.legal_name || c.name}</span>
                              {(c.domain || c.desk_email || c.fallback_email || c.contact_email) && (
                                <span className="text-[10px] text-slate-400">
                                  {c.domain ? `${c.domain} · ` : ''}{c.desk_email || c.fallback_email || c.contact_email}
                                </span>
                              )}
                            </div>
                            <span className="text-[10px] font-mono text-slate-500 font-bold whitespace-nowrap">{c.tax_id_vat || c.taxIdVat || c.country_code}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Formulario Corporativo */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        {lang === 'fr'
                          ? "RAISON SOCIALE / NOM LÉGAL *"
                          : `${tPortal('Razón Social de la Empresa', lang)} / ${tPortal('Razón Social / Nombre Legal *', lang)}`}
                      </label>
                      <input
                        type="text"
                        value={corporateData.legal_name}
                        onChange={(e) => setCorporateData({ ...corporateData, legal_name: e.target.value })}
                        placeholder={lang === 'fr' ? "Ex. Glencore Agriculture B.V." : "Ej. Glencore Agriculture B.V."}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        {lang === 'fr'
                          ? "NIF / CIF / N° TVA / TAX ID *"
                          : `${tPortal('NIF / CIF / VAT Number', lang)} / ${tPortal('NIF / CIF / Tax ID (VAT) *', lang)}`}
                      </label>
                      <input
                        type="text"
                        value={corporateData.tax_id_vat}
                        onChange={(e) => setCorporateData({ ...corporateData, tax_id_vat: e.target.value.toUpperCase() })}
                        placeholder={lang === 'fr' ? "Ex. NL807212345B01" : "Ej. NL807212345B01"}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        {lang === 'fr'
                          ? "PAYS D'ENREGISTREMENT / ISO-2 *"
                          : `${tPortal('País de Registro', lang)} / ${tPortal('País ISO-2 *', lang)}`}
                      </label>
                      <input
                        type="text"
                        maxLength={2}
                        value={corporateData.country_code}
                        onChange={(e) => setCorporateData({ ...corporateData, country_code: e.target.value.toUpperCase() })}
                        placeholder={lang === 'fr' ? "FR, NL, BE..." : "ES, NL, GB..."}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono uppercase text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        {lang === 'fr'
                          ? "ADRESSE FISCALE"
                          : tPortal('Dirección Fiscal', lang)}
                      </label>
                      <input
                        type="text"
                        value={corporateData.fiscal_address}
                        onChange={(e) => setCorporateData({ ...corporateData, fiscal_address: e.target.value })}
                        placeholder={lang === 'fr' ? "Rue, Numéro, Code Postal, Ville" : "Calle, Número, Código Postal, Ciudad"}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        {lang === 'fr'
                          ? "E-MAIL OPÉRATIONNEL / CONTACT *"
                          : `${tPortal('Email Operativo', lang)} / ${tPortal('Email Corporativo de Contacto *', lang)}`}
                      </label>
                      <input
                        type="email"
                        value={corporateData.contact_email}
                        onChange={(e) => setCorporateData({ ...corporateData, contact_email: e.target.value })}
                        placeholder="chartering@empresa.com"
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        {lang === 'fr'
                          ? "DATE DE CONSTITUTION"
                          : tPortal('Fecha de Constitución', lang)}
                      </label>
                      <input
                        type="date"
                        value={corporateData.incorporation_date}
                        onChange={(e) => setCorporateData({ ...corporateData, incorporation_date: e.target.value })}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        {lang === 'fr'
                          ? "PERSONNE DE CONTACT / REPRÉSENTANT LÉGAL"
                          : `${tPortal('Persona de Contacto', lang)} / ${tPortal('Representante Legal', lang)}`}
                      </label>
                      <input
                        type="text"
                        value={corporateData.legal_representative_name}
                        onChange={(e) => setCorporateData({ ...corporateData, legal_representative_name: e.target.value })}
                        placeholder={lang === 'fr' ? "Nom et Prénom du Représentant Légal" : "Nombre y Apellidos del Apoderado"}
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                        {lang === 'fr'
                          ? "DOMAINE WEB CORPORATIF"
                          : tPortal('Dominio Web Corporativo', lang)}
                      </label>
                      <input
                        type="text"
                        value={corporateData.domain}
                        onChange={(e) => setCorporateData({ ...corporateData, domain: e.target.value })}
                        placeholder="empresa.com"
                        className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* PASO 2: DOCUMENTACIÓN PARA BÓVEDA KYC */}
              {step === 2 && (
                <div className="space-y-4">
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 text-xs text-slate-600 space-y-1">
                    <p className="font-bold text-slate-800 flex items-center gap-1.5">
                      <span>{tPortal('🔒 Custodia de Máxima Seguridad (Zero-Leak)', lang)}</span>
                    </p>
                    <p>
                      {tPortal('Los documentos se envían cifrados directamente a la Bóveda Documental de DataBridge. Los armadores solo ven el estado de verificación y el nivel de solvencia; los archivos no se filtran al navegador.', lang)}
                    </p>
                    <p className="text-[11px] text-blue-700 font-semibold pt-1">
                      ℹ️ Facturación aplazada (PENDING_BILLING) hasta validación formal de la documentación.
                    </p>
                  </div>

                  {/* Bloque Identidad (Obligatorio) */}
                  <div className="border border-slate-200 rounded-2xl p-4 bg-white space-y-3">
                    <h4 className="font-bold text-slate-900 uppercase text-[11px] tracking-wider">
                      {tPortal('1. Bloque de Identidad Jurídica (3 Archivos Obligatorios)', lang)}
                    </h4>
                    
                    <div className="space-y-2">
                      <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                        <div>
                          <span className="block font-bold text-slate-800">{tPortal('Escritura de Constitución *', lang)}</span>
                          <span className="text-[10px] text-slate-500">INCORPORATION_DEED (PDF/JPG/PNG máx 1.5MB)</span>
                        </div>
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png"
                          onChange={(e) => handleFileChange('INCORPORATION_DEED', e.target.files?.[0])}
                          className="text-xs text-slate-600 max-w-[200px]"
                        />
                      </div>

                      <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                        <div>
                          <span className="block font-bold text-slate-800">{tPortal('Certificado NIF / Tax ID *', lang)}</span>
                          <span className="text-[10px] text-slate-500">TAX_ID_CERT (PDF/JPG/PNG máx 1.5MB)</span>
                        </div>
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png"
                          onChange={(e) => handleFileChange('TAX_ID_CERT', e.target.files?.[0])}
                          className="text-xs text-slate-600 max-w-[200px]"
                        />
                      </div>

                      <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                        <div>
                          <span className="block font-bold text-slate-800">{tPortal('ID del Representante Legal *', lang)}</span>
                          <span className="text-[10px] text-slate-500">LEGAL_REP_ID (DNI/Pasaporte máx 1.5MB)</span>
                        </div>
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png"
                          onChange={(e) => handleFileChange('LEGAL_REP_ID', e.target.files?.[0])}
                          className="text-xs text-slate-600 max-w-[200px]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Selector de Nivel de Solvencia */}
                  <div className="border border-slate-200 rounded-2xl p-4 bg-white space-y-3">
                    <h4 className="font-bold text-slate-900 uppercase text-[11px] tracking-wider">
                      {tPortal('2. Bloque de Solvencia Financiera', lang)}
                    </h4>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setSolvencyOption('LEVEL_2')}
                        className={`p-3 rounded-xl border text-left transition ${
                          solvencyOption === 'LEVEL_2'
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-900 shadow-2xs'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <strong className="block text-xs">{tPortal('Opción A · Nivel 2 (Auditado)', lang)}</strong>
                        <span className="text-[10px] block mt-0.5">Auditado formal (&lt; 15 meses). Acceso preferente y máxima confianza.</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSolvencyOption('LEVEL_1')}
                        className={`p-3 rounded-xl border text-left transition ${
                          solvencyOption === 'LEVEL_1'
                            ? 'bg-sky-50 border-sky-300 text-sky-900 shadow-2xs'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        <strong className="block text-xs">{tPortal('Opción B · Nivel 1 (Estándar)', lang)}</strong>
                        <span className="text-[10px] block mt-0.5">Balance provisional, impuestos o referencia bancaria sin auditor.</span>
                      </button>
                    </div>

                    {solvencyOption === 'LEVEL_2' ? (
                      <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-xl space-y-2">
                        <div className="flex items-center justify-between">
                          <div>
                            <span className="block font-bold text-slate-800">{tPortal('Estados Financieros Auditados *', lang)}</span>
                            <span className="text-[10px] text-slate-500">AUDITED_FINANCIALS (PDF máx 1.5MB)</span>
                          </div>
                          <input
                            type="file"
                            accept=".pdf"
                            onChange={(e) => handleFileChange('AUDITED_FINANCIALS', e.target.files?.[0])}
                            className="text-xs text-slate-600 max-w-[200px]"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                          <div>
                            <span className="block font-bold text-slate-800">{tPortal('Balance Provisional Firmado', lang)}</span>
                            <span className="text-[10px] text-slate-500">PROVISIONAL_BALANCE (PDF máx 1.5MB)</span>
                          </div>
                          <input
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png"
                            onChange={(e) => handleFileChange('PROVISIONAL_BALANCE', e.target.files?.[0])}
                            className="text-xs text-slate-600 max-w-[200px]"
                          />
                        </div>

                        <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                          <div>
                            <span className="block font-bold text-slate-800">{tPortal('Declaración de Impuestos Reciente', lang)}</span>
                            <span className="text-[10px] text-slate-500">RECENT_TAX_RETURN (PDF máx 1.5MB)</span>
                          </div>
                          <input
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png"
                            onChange={(e) => handleFileChange('RECENT_TAX_RETURN', e.target.files?.[0])}
                            className="text-xs text-slate-600 max-w-[200px]"
                          />
                        </div>

                        <div className="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl border border-slate-200">
                          <div>
                            <span className="block font-bold text-slate-800">{tPortal('Referencia / Titularidad Bancaria', lang)}</span>
                            <span className="text-[10px] text-slate-500">BANK_REFERENCE (PDF máx 1.5MB)</span>
                          </div>
                          <input
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png"
                            onChange={(e) => handleFileChange('BANK_REFERENCE', e.target.files?.[0])}
                            className="text-xs text-slate-600 max-w-[200px]"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* PASO 3: SOLICITUD DE CARGA OPCIONAL */}
              {step === 3 && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between p-4 bg-slate-50 border border-slate-200 rounded-2xl">
                    <div>
                      <strong className="block text-slate-900 text-xs">
                        {tPortal('¿Enviar también una solicitud de carga al Modo Armador?', lang)}
                      </strong>
                      <span className="text-[11px] text-slate-500">
                        {tPortal('La carga aparecerá en la bandeja del armador con su Due Diligence y badge KYC activo.', lang)}
                      </span>
                    </div>
                    <input
                      type="checkbox"
                      checked={includeInquiry}
                      onChange={(e) => setIncludeInquiry(e.target.checked)}
                      className="w-5 h-5 rounded text-blue-600 cursor-pointer"
                    />
                  </div>

                  {includeInquiry && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border border-slate-200 rounded-2xl p-4 bg-white">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          {tPortal('Mercancía / Producto *', lang)}
                        </label>
                        <input
                          type="text"
                          value={inquiryData.cargo_product}
                          onChange={(e) => setInquiryData({ ...inquiryData, cargo_product: e.target.value })}
                          placeholder="Ej. Trigo a granel"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          {tPortal('Volumen en Toneladas Métricas (MT) *', lang)}
                        </label>
                        <input
                          type="number"
                          value={inquiryData.cargo_qty_mt}
                          onChange={(e) => setInquiryData({ ...inquiryData, cargo_qty_mt: Number(e.target.value) })}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          {tPortal('Puerto de Carga (POL) *', lang)}
                        </label>
                        <input
                          type="text"
                          value={inquiryData.pol_name}
                          onChange={(e) => setInquiryData({ ...inquiryData, pol_name: e.target.value })}
                          placeholder="Ej. Bilbao"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          {tPortal('Puerto de Descarga (POD) *', lang)}
                        </label>
                        <input
                          type="text"
                          value={inquiryData.pod_name}
                          onChange={(e) => setInquiryData({ ...inquiryData, pod_name: e.target.value })}
                          placeholder="Ej. Casablanca"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          {tPortal('Laycan Inicio', lang)}
                        </label>
                        <input
                          type="date"
                          value={inquiryData.laycan_start}
                          onChange={(e) => setInquiryData({ ...inquiryData, laycan_start: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          {tPortal('Laycan Fin', lang)}
                        </label>
                        <input
                          type="date"
                          value={inquiryData.laycan_end}
                          onChange={(e) => setInquiryData({ ...inquiryData, laycan_end: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>

                      {/* Ritmo y Plancha POL */}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          {tPortal('Ritmo Carga POL (MT/día) *', lang)}
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={inquiryData.load_rate_mt_day}
                          onChange={(e) => setInquiryData({ ...inquiryData, load_rate_mt_day: Number(e.target.value) })}
                          placeholder="1500"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          {tPortal('Plancha POL', lang)}
                        </label>
                        <select
                          value={inquiryData.load_laytime_terms}
                          onChange={(e) => setInquiryData({ ...inquiryData, load_laytime_terms: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                        >
                          {['SHINC', 'SHEX', 'SHEX UU', 'SHEX EIU', 'FHEX', 'FHEX UU', 'WWD SHINC', 'WWD SHEX'].map((term) => (
                            <option key={term} value={term}>{term}</option>
                          ))}
                        </select>
                      </div>

                      {/* Ritmo y Plancha POD */}
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          {tPortal('Ritmo Descarga POD (MT/día) *', lang)}
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={inquiryData.discharge_rate_mt_day}
                          onChange={(e) => setInquiryData({ ...inquiryData, discharge_rate_mt_day: Number(e.target.value) })}
                          placeholder="2000"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          {tPortal('Plancha POD', lang)}
                        </label>
                        <select
                          value={inquiryData.discharge_laytime_terms}
                          onChange={(e) => setInquiryData({ ...inquiryData, discharge_laytime_terms: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                        >
                          {['SHINC', 'SHEX', 'SHEX UU', 'SHEX EIU', 'FHEX', 'FHEX UU', 'WWD SHINC', 'WWD SHEX'].map((term) => (
                            <option key={term} value={term}>{term}</option>
                          ))}
                        </select>
                      </div>

                      {/* Condiciones FIO */}
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-bold text-slate-600 uppercase mb-1">
                          {tPortal('Condiciones de Flete / Estiba', lang)}
                        </label>
                        <select
                          value={inquiryData.freight_terms}
                          onChange={(e) => setInquiryData({ ...inquiryData, freight_terms: e.target.value })}
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 font-bold"
                        >
                          {['FIOST', 'FIOS', 'FIO', 'FILO', 'LIFO', 'LINER'].map((term) => (
                            <option key={term} value={term}>{term}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* PIE DE ACCIONES DEL MODAL */}
        {!successResult && (
          <div className="shrink-0 bg-slate-50/90 border-t border-slate-200 px-6 py-3.5 flex items-center justify-between">
            {step > 1 ? (
              <button
                type="button"
                data-allow-charterer-60="true"
                onClick={() => { setErrorMessage(''); setStep(step - 1); }}
                className="px-4 py-2 bg-white border border-slate-300 rounded-xl text-slate-700 font-bold hover:bg-slate-100 transition shadow-2xs cursor-pointer"
              >
                {tPortal('← Anterior', lang)}
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                data-allow-charterer-60="true"
                onClick={onClose}
                className="px-4 py-2 bg-white border border-slate-300 rounded-xl text-slate-600 font-bold hover:bg-slate-100 transition shadow-2xs cursor-pointer"
              >
                {tPortal('Cancelar', lang)}
              </button>

              {step === 1 && (
                <button
                  type="button"
                  data-allow-charterer-60="true"
                  onClick={handleValidateStep1}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold shadow-xs transition cursor-pointer"
                >
                  {tPortal('Siguiente: Documentación →', lang)}
                </button>
              )}

              {step === 2 && (
                <button
                  type="button"
                  data-allow-charterer-60="true"
                  onClick={handleValidateStep2}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold shadow-xs transition cursor-pointer"
                >
                  {tPortal('Siguiente: Carga / Finalizar →', lang)}
                </button>
              )}

              {step === 3 && (
                <button
                  type="button"
                  data-allow-charterer-60="true"
                  disabled={isSubmitting}
                  onClick={handleSubmitOnboarding}
                  className="px-6 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold shadow-xs transition flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <span className="animate-spin text-sm">⏳</span>
                      <span>{tPortal('Enviando a Bóveda...', lang)}</span>
                    </>
                  ) : (
                    <>
                      <span>🛡️</span>
                      <span>{tPortal('Confirmar Alta y Enviar Documentación', lang)}</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : null;
}

import React, { useState, useEffect } from 'react';

export default function CircularOfferPortal({ initialToken = '' }) {
  const [token, setToken] = useState(() => {
    if (initialToken) return initialToken;
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      return params.get('token') || '';
    }
    return '';
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lang, setLang] = useState('en');
  const [circular, setCircular] = useState(null);
  const [shipowner, setShipowner] = useState(null);
  const [status, setStatus] = useState('INVITED');

  // Form fields
  const [vesselName, setVesselName] = useState('');
  const [vesselImo, setVesselImo] = useState('');
  const [vesselDwt, setVesselDwt] = useState('');
  const [freightRate, setFreightRate] = useState('');
  const [freightBasis, setFreightBasis] = useState('USD_MT');
  const [proposedLaycan, setProposedLaycan] = useState('');
  const [offerValidity, setOfferValidity] = useState('');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [submittedOffer, setSubmittedOffer] = useState(null);
  const [isEditMode, setIsEditMode] = useState(false);

  useEffect(() => {
    if (!token) {
      setLoading(false);
      setError(lang === 'en' ? 'No access token provided.' : 'No se proporcionó ningún token de acceso.');
      return;
    }

    if (token === 'preview') {
      setLoading(false);
      setLang('en');
      setCircular({
        ref: 'PREVIEW-REF-2026',
        pol: '1 SP MED',
        pod: '1 SP SPAIN MED',
        corridor: 'MED',
        cargo: 'Dry Bulk Cargo',
        quantityStr: '5,000 MT (MOLOO 5%)',
        laycan: 'Prompt / PPT',
        terms: 'FIOS BSS 1/1 - REVERSIBLE LAYTIME',
        loadRateStr: '2,500 MT/day SHINC',
        dischargeRateStr: '3,000 MT/day SHINC',
        freightDisplay: "Invite Owners' Best",
        commissionPct: 1.25,
        chartererDisplay: 'Verified Direct Charterer (Zero-Leak Protected)',
        notes: 'Geared vessel preferred. Clean holds required.',
      });
      setShipowner({ name: 'Shipowner Operations', email: 'shipowner@naviera.com' });
      return;
    }

    let isMounted = true;
    setLoading(true);
    fetch(`/api/guest-circular-offer?token=${encodeURIComponent(token.trim())}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        return { status: res.status, data };
      })
      .then(({ status: httpStatus, data }) => {
        if (!isMounted) return;
        setLoading(false);

        if (httpStatus === 410) {
          setError(data.error || (lang === 'en' ? 'This circular link has expired.' : 'Este enlace de circular ha caducado.'));
          return;
        }

        if (httpStatus !== 200 || !data.ok) {
          setError(data.error || (lang === 'en' ? 'Invalid or non-existent circular link.' : 'Enlace de circular inválido o no encontrado.'));
          return;
        }

        setCircular(data.circular);
        setShipowner(data.shipowner);
        setStatus(data.status);
        if (data.lang && (data.lang === 'en' || data.lang === 'es')) {
          setLang(data.lang);
        }

        if (data.existing_offer) {
          const ex = data.existing_offer;
          setSubmittedOffer(ex);
          setVesselName(ex.vessel_name || '');
          setVesselImo(ex.vessel_imo || '');
          setVesselDwt(ex.vessel_dwt != null ? String(ex.vessel_dwt) : '');
          setFreightRate(ex.freight_rate != null ? String(ex.freight_rate) : '');
          setFreightBasis(ex.freight_basis || 'USD_MT');
          setProposedLaycan(ex.proposed_laycan || '');
          setOfferValidity(ex.offer_validity || '');
          setNotes(ex.shipowner_notes || '');
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        setLoading(false);
        setError(err.message || (lang === 'en' ? 'Network error validating circular link.' : 'Error de red al validar enlace.'));
      });

    return () => {
      isMounted = false;
    };
  }, [token]);

  const handleSubmitOffer = async (e) => {
    if (e) e.preventDefault();
    setFormError('');

    const cleanName = vesselName.trim();
    if (!cleanName) {
      setFormError(lang === 'en' ? 'Please provide the vessel name.' : 'Por favor indique el nombre del buque.');
      return;
    }

    const rateNum = parseFloat(String(freightRate).replace(',', '.'));
    if (!Number.isFinite(rateNum) || rateNum <= 0) {
      setFormError(lang === 'en' ? 'Please provide a valid freight rate greater than 0.' : 'Por favor introduzca una tarifa de flete mayor a 0.');
      return;
    }

    if (token === 'preview') {
      setSubmittedOffer({
        vessel_name: cleanName,
        vessel_imo: vesselImo.trim() || null,
        vessel_dwt: vesselDwt ? Number(vesselDwt) : null,
        freight_rate: rateNum,
        freight_basis: freightBasis,
        proposed_laycan: proposedLaycan.trim() || null,
        offer_validity: offerValidity.trim() || null,
        shipowner_notes: notes.trim() || null,
        submitted_at: new Date().toISOString(),
      });
      setIsEditMode(false);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/guest-circular-offer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: token.trim(),
          vesselName: cleanName,
          vesselImo: vesselImo.trim() || undefined,
          vesselDwt: vesselDwt ? Number(vesselDwt) : undefined,
          freightRate: rateNum,
          freightBasis,
          proposedLaycan: proposedLaycan.trim() || undefined,
          offerValidity: offerValidity.trim() || undefined,
          notes: notes.trim() || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setSubmittedOffer(data.offer || {
          vessel_name: cleanName,
          freight_rate: rateNum,
          freight_basis: freightBasis,
        });
        setStatus('SUBMITTED');
        setIsEditMode(false);
      } else {
        setFormError(data.error || (lang === 'en' ? 'Error submitting offer.' : 'Error al registrar la oferta.'));
      }
    } catch (err) {
      setFormError(err.message || (lang === 'en' ? 'Connection error submitting offer.' : 'Error de conexión al enviar oferta.'));
    } finally {
      setSubmitting(false);
    }
  };

  const suiteCaptureUrl = `/?register=1&role=OWNER&trial=15${
    shipowner?.email ? `&email=${encodeURIComponent(shipowner.email)}` : ''
  }${
    shipowner?.name ? `&company=${encodeURIComponent(shipowner.name)}` : ''
  }${
    circular?.ref ? `&ref=${encodeURIComponent(circular.ref)}` : ''
  }`;

  return (
    <div className="min-h-screen bg-[#071324] text-slate-900 flex flex-col justify-between antialiased selection:bg-blue-600 selection:text-white relative font-sans">
      {/* Ambient background halos */}
      <div className="fixed inset-0 pointer-events-none -z-10 overflow-hidden" aria-hidden="true">
        <div className="absolute top-[10%] left-1/2 -translate-x-1/2 w-[800px] h-[450px] bg-blue-600/15 rounded-full blur-[130px]"></div>
        <div className="absolute top-[30%] left-1/3 w-[500px] h-[350px] bg-sky-500/10 rounded-full blur-[100px]"></div>
      </div>

      {/* Header #0B1F3A (Idéntico a pda-invite.html) */}
      <header className="app-header bg-[#0B1F3A] border-b border-[#1E293B] sticky top-0 z-50 shadow-md h-14 shrink-0 flex items-center" role="banner" aria-label="Cabecera principal de navegación">
        <div className="w-full max-w-none px-4 sm:px-6 py-2 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 shrink-0">
            <h1 className="text-sm md:text-base font-semibold text-white tracking-tight flex items-center gap-2 m-0 p-0">
              <span>SeaCharter Core</span>
              <span className="bg-white text-[#0B1F3A] font-extrabold text-[10px] px-1.5 py-0.5 rounded-full uppercase leading-none">
                PRO
              </span>
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <div className="inline-flex rounded-lg border border-blue-900/60 bg-blue-950/80 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2 py-0.5 rounded text-[11px] font-bold transition cursor-pointer ${
                  lang === 'en' ? 'bg-sky-600 text-white shadow-2xs' : 'text-slate-300 hover:text-white'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('es')}
                className={`px-2 py-0.5 rounded text-[11px] font-bold transition cursor-pointer ${
                  lang === 'es' ? 'bg-sky-600 text-white shadow-2xs' : 'text-slate-300 hover:text-white'
                }`}
              >
                ES
              </button>
            </div>
            <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-blue-950/80 text-blue-200 border border-blue-700/60">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse"></span>
              {lang === 'en' ? 'Shipowner Portal · Quick Vessel Offer' : 'Portal Armador · Oferta Rápida de Buque'}
            </span>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-8">
        {/* Loading state */}
        {loading && (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <div className="w-12 h-12 border-4 border-blue-400/20 border-t-cyan-400 rounded-full animate-spin mb-4 shadow-lg shadow-cyan-500/20"></div>
            <p className="text-slate-100 font-medium">
              {lang === 'en' ? 'Validating magic link & loading cargo order...' : 'Validando enlace y cargando orden de carga...'}
            </p>
            <p className="text-xs text-slate-400 mt-1 font-mono">
              {lang === 'en' ? 'Zero-Leak Protocol · Secure Shipowner Gateway' : 'Protocolo Zero-Leak · Acceso Seguro Armador'}
            </p>
          </div>
        )}

        {/* Error state */}
        {!loading && error && (
          <div className="bg-white/95 backdrop-blur-xl border border-white/30 rounded-2xl p-8 max-w-xl mx-auto text-center shadow-2xl">
            <div className="w-16 h-16 rounded-2xl bg-red-50 text-red-600 border border-red-200 flex items-center justify-center mx-auto mb-4 text-2xl shadow-inner">
              <i className="fa-solid fa-triangle-exclamation"></i>
            </div>
            <h2 className="text-xl font-bold text-slate-900 mb-2">
              {lang === 'en' ? 'Link Unavailable' : 'Enlace No Disponible'}
            </h2>
            <p className="text-sm text-slate-600 mb-6 leading-relaxed">{error}</p>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 text-left">
              <p className="font-semibold text-slate-800 mb-1">
                {lang === 'en' ? 'Need to submit an offer for this inquiry?' : '¿Desea enviar una propuesta para esta carga?'}
              </p>
              <p>
                {lang === 'en'
                  ? 'Please contact the chartering desk at chartering@chartercorepro.com to request an active quotation link.'
                  : 'Póngase en contacto con la mesa de fletamentos en chartering@chartercorepro.com para requerir un nuevo enlace activo.'}
              </p>
            </div>
          </div>
        )}

        {/* Active Flow: Submitted Offer Confirmation Screen */}
        {!loading && !error && submittedOffer && !isEditMode && (
          <div className="bg-white/95 backdrop-blur-xl border border-white/30 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6 animate-in fade-in duration-150">
            <div className="text-center space-y-2">
              <div className="w-16 h-16 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center mx-auto text-3xl shadow-inner">
                <i className="fa-solid fa-circle-check"></i>
              </div>
              <h2 className="text-2xl font-black text-slate-900 tracking-tight">
                {lang === 'en' ? 'Firm Vessel Offer Registered Successfully' : 'Oferta Firme de Buque Registrada con Éxito'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 max-w-lg mx-auto">
                {lang === 'en'
                  ? 'Your vessel proposal and freight rate have been securely transmitted to the Chartering Desk.'
                  : 'Su propuesta de buque y cotización de flete han sido transmitidas de forma segura a la mesa de fletamentos.'}
              </p>
            </div>

            {/* Offer Summary Card */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <span className="text-slate-500 font-bold uppercase">{lang === 'en' ? 'Inquiry Reference:' : 'Referencia Orden:'}</span>
                <span className="font-mono font-bold text-slate-900 text-sm">{circular?.ref || '--'}</span>
              </div>
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <span className="text-slate-500 font-bold uppercase">{lang === 'en' ? 'Offered Vessel:' : 'Buque Ofertado:'}</span>
                <span className="font-bold text-slate-800 text-sm">
                  {submittedOffer.vessel_name}
                  {submittedOffer.vessel_imo ? ` (IMO: ${submittedOffer.vessel_imo})` : ''}
                  {submittedOffer.vessel_dwt ? ` · ${Number(submittedOffer.vessel_dwt).toLocaleString()} DWT` : ''}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                <span className="text-slate-500 font-bold uppercase">{lang === 'en' ? 'Freight Rate:' : 'Tarifa de Flete:'}</span>
                <span className="font-mono font-black text-emerald-700 text-base">
                  {submittedOffer.freight_basis === 'LUMPSUM'
                    ? `USD ${Number(submittedOffer.freight_rate).toLocaleString('en-US', { minimumFractionDigits: 2 })} Lumpsum`
                    : `USD ${Number(submittedOffer.freight_rate).toFixed(2)}/MT`}
                </span>
              </div>
              {submittedOffer.proposed_laycan && (
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <span className="text-slate-500 font-bold uppercase">{lang === 'en' ? 'Proposed Laycan:' : 'Laycan Propuesto:'}</span>
                  <span className="font-semibold text-slate-800">{submittedOffer.proposed_laycan}</span>
                </div>
              )}
              {submittedOffer.offer_validity && (
                <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                  <span className="text-slate-500 font-bold uppercase">{lang === 'en' ? 'Offer Validity:' : 'Validez de Oferta:'}</span>
                  <span className="font-semibold text-slate-800">{submittedOffer.offer_validity}</span>
                </div>
              )}
              {submittedOffer.shipowner_notes && (
                <div className="pt-1">
                  <span className="text-slate-500 font-bold uppercase block mb-1">{lang === 'en' ? 'Comments:' : 'Comentarios:'}</span>
                  <p className="text-slate-700 italic bg-white p-2.5 rounded border border-slate-200">
                    {submittedOffer.shipowner_notes}
                  </p>
                </div>
              )}
            </div>

            {/* Action to Edit Offer */}
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setIsEditMode(true)}
                className="px-4 py-2 text-xs font-bold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition border border-slate-300 flex items-center gap-2 cursor-pointer"
              >
                <i className="fa-solid fa-pen-to-square"></i>
                <span>{lang === 'en' ? 'Update / Modify My Offer' : 'Modificar / Actualizar Mi Oferta'}</span>
              </button>
            </div>

            {/* Tarjeta Oscura de Captación para Armadores (Idéntica a Consignatarios) */}
            <div className="p-5 rounded-2xl bg-gradient-to-r from-slate-900 via-[#0B1F3A] to-blue-950 text-white border border-blue-500/30 shadow-xl space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-600/40 border border-blue-400/40 flex items-center justify-center text-blue-300 text-base shrink-0">
                    <i className="fa-solid fa-ship"></i>
                  </div>
                  <div>
                    <h4 className="font-black text-sm text-white uppercase tracking-wider">
                      {lang === 'en' ? 'SHIPOWNER PORTAL' : 'PORTAL PARA ARMADORES'}
                    </h4>
                    <p className="text-[11px] text-blue-200/80">
                      {lang === 'en' ? '15-day free trial · Manage your fixtures & direct cargoes' : '15 días de prueba gratis · Gestiona tus ofertas y cargas directas'}
                    </p>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[10px] font-mono font-bold bg-blue-500/20 text-blue-300 border border-blue-400/30 shrink-0">
                  {lang === 'en' ? '✦ 15 DAYS FREE' : '✦ 15 DÍAS GRATIS'}
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {lang === 'en'
                  ? 'Receive verified direct cargo inquiries compatible with your fleet, track negotiations, and access the Shipowner Portal free for 15 days.'
                  : 'Recibe solicitudes directas de carga verificadas compatibles con tu flota, sigue tus negociaciones y accede gratis durante 15 días al Portal Armador.'}
              </p>
              <div className="pt-1">
                <a
                  href={suiteCaptureUrl}
                  className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs transition duration-150 shadow-md hover:shadow-blue-500/20"
                >
                  <i className="fa-solid fa-key"></i>
                  <span>{lang === 'en' ? 'Activate Shipowner Portal →' : 'Activar Portal Armador →'}</span>
                </a>
              </div>
            </div>
          </div>
        )}

        {/* Active Flow: Form View */}
        {!loading && !error && (!submittedOffer || isEditMode) && circular && (
          <div className="bg-white/95 backdrop-blur-xl border border-white/30 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-6">
            {/* Greeting & Intro */}
            <div className="border-b border-slate-200 pb-4">
              <p className="text-sm font-bold text-slate-800">
                {lang === 'en'
                  ? `Dear ${shipowner?.name || 'Shipowners & Commercial Operators'},`
                  : `Estimados/as Sres./Sras. de ${shipowner?.name || 'Armadores y Operadores'},`}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                {lang === 'en'
                  ? 'Please review the firm cargo inquiry below and submit your rated vessel proposal in seconds:'
                  : 'A continuación se detalla la orden de carga firme. Indique su propuesta de buque cotizada en firme:'}
              </p>
            </div>

            {/* Circular Order Commercial Summary (Strict Zero-Leak) */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2 border-b border-slate-200 pb-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded text-[10px] font-black bg-blue-100 text-blue-800 uppercase">
                    FIRM CARGO INQUIRY
                  </span>
                  <span className="font-mono font-bold text-xs text-slate-700">Ref: {circular.ref}</span>
                </div>
                <span className="text-xs font-black text-sky-700">
                  {circular.pol} &rarr; {circular.pod} {circular.corridor ? `(${circular.corridor})` : ''}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 font-bold uppercase text-[10px] block">{lang === 'en' ? 'Commodity' : 'Mercancía'}</span>
                  <span className="font-bold text-slate-900">{circular.cargo}</span>
                </div>
                <div>
                  <span className="text-slate-500 font-bold uppercase text-[10px] block">{lang === 'en' ? 'Quantity' : 'Cantidad'}</span>
                  <span className="font-mono font-bold text-slate-900">{circular.quantityStr}</span>
                </div>
                <div>
                  <span className="text-slate-500 font-bold uppercase text-[10px] block">{lang === 'en' ? 'Laycan Window' : 'Ventana Laycan'}</span>
                  <span className="font-bold text-slate-900">{circular.laycan}</span>
                </div>
                <div>
                  <span className="text-slate-500 font-bold uppercase text-[10px] block">{lang === 'en' ? 'Loading Terms' : 'Términos'}</span>
                  <span className="font-semibold text-slate-800">{circular.terms}</span>
                </div>
                <div>
                  <span className="text-slate-500 font-bold uppercase text-[10px] block">{lang === 'en' ? 'Load Rate POL' : 'Ritmo Carga'}</span>
                  <span className="font-semibold text-slate-800">{circular.loadRateStr}</span>
                </div>
                <div>
                  <span className="text-slate-500 font-bold uppercase text-[10px] block">{lang === 'en' ? 'Discharge Rate POD' : 'Ritmo Descarga'}</span>
                  <span className="font-semibold text-slate-800">{circular.dischargeRateStr}</span>
                </div>
                <div>
                  <span className="text-slate-500 font-bold uppercase text-[10px] block">{lang === 'en' ? 'Freight Indication' : 'Indicación Flete'}</span>
                  <span className="font-black text-sky-700">{circular.freightDisplay}</span>
                </div>
                <div>
                  <span className="text-slate-500 font-bold uppercase text-[10px] block">{lang === 'en' ? 'Commission' : 'Comisión'}</span>
                  <span className="font-semibold text-slate-800">{circular.commissionPct}% Brokerage</span>
                </div>
                <div>
                  <span className="text-slate-500 font-bold uppercase text-[10px] block">{lang === 'en' ? 'Charterer Account' : 'Fletador'}</span>
                  <span className="font-bold text-slate-900 block">{circular.chartererDisplay}</span>
                </div>
              </div>

              {circular.notes && (
                <div className="pt-1 border-t border-slate-200">
                  <span className="text-[10px] font-bold text-slate-500 uppercase block mb-0.5">
                    {lang === 'en' ? 'Instructions & Remarks:' : 'Instrucciones & Notas:'}
                  </span>
                  <p className="text-xs text-slate-700 italic">{circular.notes}</p>
                </div>
              )}
            </div>

            {/* Quick Offer Form */}
            <form onSubmit={handleSubmitOffer} className="space-y-4">
              <div className="border-b border-slate-200 pb-2">
                <h3 className="font-black text-sm text-slate-900 flex items-center gap-2">
                  <i className="fa-solid fa-ship text-sky-600"></i>
                  <span>{lang === 'en' ? 'Your Rated Vessel Proposal' : 'Su Propuesta de Buque Cotizada'}</span>
                </h3>
                <p className="text-xs text-slate-500">
                  {lang === 'en'
                    ? 'Fill out your vessel name and freight rate to submit directly to the broker desk (15–20 seconds).'
                    : 'Indique nombre del buque y flete para transmitirlo directamente a la mesa de fletamentos.'}
                </p>
              </div>

              {formError && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs font-bold flex items-center gap-2">
                  <i className="fa-solid fa-triangle-exclamation"></i>
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* Vessel Name (Mandatory) */}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {lang === 'en' ? 'Vessel Name *' : 'Nombre del Buque *'}
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. M/V ATLANTIC VOYAGER"
                    value={vesselName}
                    onChange={(e) => setVesselName(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                {/* Vessel IMO (Optional) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {lang === 'en' ? 'IMO Number (Optional)' : 'Número IMO (Opcional)'}
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 9412345"
                    value={vesselImo}
                    onChange={(e) => setVesselImo(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                {/* Vessel DWT (Optional) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {lang === 'en' ? 'DWT (MT)' : 'DWT (MT)'}
                  </label>
                  <input
                    type="number"
                    placeholder="e.g. 8200"
                    value={vesselDwt}
                    onChange={(e) => setVesselDwt(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                {/* Freight Rate (Mandatory) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {lang === 'en' ? 'Offered Freight Rate *' : 'Flete Ofertado *'}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder="e.g. 28.50"
                    value={freightRate}
                    onChange={(e) => setFreightRate(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs font-mono font-black text-sky-700 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                {/* Freight Basis (USD/MT vs Lumpsum) */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {lang === 'en' ? 'Freight Basis' : 'Base de Flete'}
                  </label>
                  <select
                    value={freightBasis}
                    onChange={(e) => setFreightBasis(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs font-bold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="USD_MT">USD / MT</option>
                    <option value="LUMPSUM">Lumpsum (Total USD)</option>
                  </select>
                </div>

                {/* Proposed Laycan */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {lang === 'en' ? 'Proposed Laycan / Open Port' : 'Laycan Propuesto / Puerto Open'}
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 15-20 Jan / Open Bejaia"
                    value={proposedLaycan}
                    onChange={(e) => setProposedLaycan(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                {/* Offer Validity */}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {lang === 'en' ? 'Offer Validity' : 'Validez de la Oferta'}
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Firm for 24h / Firm till 18:00 CET"
                    value={offerValidity}
                    onChange={(e) => setOfferValidity(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>

                {/* Comments / Conditions */}
                <div className="col-span-full">
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {lang === 'en' ? 'Vessel Specifics & Conditions' : 'Especificaciones & Condiciones del Buque'}
                  </label>
                  <textarea
                    rows={2}
                    placeholder="e.g. Geared 2x30t, Singledecker, Box shaped, Hold cleanliness guaranteed..."
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full p-2.5 rounded-lg border border-slate-300 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
                {isEditMode && (
                  <button
                    type="button"
                    onClick={() => setIsEditMode(false)}
                    className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    {lang === 'en' ? 'Cancel' : 'Cancelar'}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-6 py-2.5 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-xs font-black transition shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <i className="fa-solid fa-spinner fa-spin"></i>
                      <span>{lang === 'en' ? 'Transmitting Offer...' : 'Transmitiendo Oferta...'}</span>
                    </>
                  ) : (
                    <>
                      <i className="fa-solid fa-paper-plane"></i>
                      <span>{lang === 'en' ? 'Submit Firm Vessel Offer' : 'Enviar Oferta Firme de Buque'}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        )}
      </main>
    </div>
  );
}

import React, { useState, useRef, useEffect } from 'react';

/**
 * Reusable SeaCharter PDA Request Modal ("Solicitud de PDA (Costes Portuarios)")
 * Shared by BrokerDeskWorkspace and OwnerPortalWorkspace.
 */
export default function PdaRequestModal({
  isOpen,
  onClose,
  pdaRequestData,
  onUpdateField,
  pdaRequestText,
  onChangeText,
  referenceVesselOptions = [],
  onSelectReferenceVessel,
  onCopy,
  onCopyWhatsApp,
  onToggleHtmlPreview,
  showHtmlPreview = false,
  previewHtml = '',
  isLoadingPreview = false,
  onSendResend,
  isSending = false,
  sendResult = null,
  copyFeedback = '',
  userRole = 'BROKER', // 'BROKER' | 'OWNER'
  userEmail = '',
}) {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const dropdownRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(e) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    }
    if (dropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [dropdownOpen]);

  if (!isOpen) return null;

  const currentRefId = pdaRequestData.selectedVesselRef || 'MANUAL';
  const selectedVessel = referenceVesselOptions.find((v) => String(v.id) === String(currentRefId));

  return (
    <div
      data-modal-backdrop="true"
      className="sc-modal-backdrop fixed inset-0 z-[10000] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs pt-16 pb-4 px-3"
      role="dialog"
      aria-modal="true"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[calc(100vh-5rem)] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Cabecera Fija */}
        <div className="shrink-0 px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center text-sm font-black shadow-2xs">
              <i className="fa-solid fa-file-invoice-dollar"></i>
            </div>
            <div>
              <h3 className="font-black text-sm text-slate-900 tracking-wide flex items-center gap-2">
                <span>Solicitud de PDA (Costes Portuarios)</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-sky-50 text-sky-800 border border-sky-200">
                  {pdaRequestData.portName || 'PUERTO'} · {pdaRequestData.operation || 'LOADING'}
                </span>
              </h3>
              <p className="text-[11px] text-slate-500 font-medium">
                Petición formal de proforma de gastos y restricciones operativas al agente consignatario
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition flex items-center justify-center text-sm font-bold cursor-pointer"
            title="Cerrar ventana"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>
        </div>

        {/* Banner Superior Fijo de Resultado de Envío (Inmediatamente visible sin scroll) */}
        {sendResult && (
          <div className="shrink-0 px-4 py-2.5 bg-slate-50 border-b border-slate-200">
            <div
              className={`p-3 rounded-xl text-xs space-y-2 border shadow-xs animate-in fade-in ${
                sendResult.email_sent ? 'bg-emerald-50 border-emerald-300 text-emerald-950' : 'bg-amber-50 border-amber-300 text-amber-950'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-bold flex items-center gap-1.5 text-xs">
                  <i className={`fa-solid ${sendResult.email_sent ? 'fa-circle-check text-emerald-600' : 'fa-triangle-exclamation text-amber-600'}`}></i>
                  <span>
                    {sendResult.email_sent
                      ? `✅ Invitación Portal PDA enviada a ${pdaRequestData.agentEmail || sendResult.recipient_email || 'agente'} vía Resend`
                      : 'Solicitud de PDA Registrada en Expediente'}
                  </span>
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/90 border border-slate-200 font-bold text-slate-800">
                  Portal PDA Activo
                </span>
              </div>

              {sendResult.email_error && (
                <p className="text-[11px] text-amber-800 font-mono">
                  Aviso de envío: {sendResult.email_error}
                </p>
              )}

              {sendResult.bcc_skipped_reason && (
                <p className="text-[10px] text-slate-500 italic">
                  Nota BCC: {sendResult.bcc_skipped_reason}
                </p>
              )}

              {Boolean(sendResult.invite_url || sendResult.pda_cta_url) && (() => {
                const shareUrl = sendResult.invite_url || sendResult.pda_cta_url;
                const port = pdaRequestData.portName || 'PUERTO';
                const op = pdaRequestData.operation || 'LOADING';
                const waMsg = `Estimados Sres., solicitamos su proforma de costes portuarios (PDA) para la escala en ${port} (${op}) a través del enlace seguro de SeaCharter Core PRO: ${shareUrl}`;

                return (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={shareUrl}
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-[11px] font-mono text-slate-800 select-all"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(shareUrl);
                          setCopiedLink(true);
                          setTimeout(() => setCopiedLink(false), 2500);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-blue-100 hover:bg-blue-200 text-blue-900 border border-blue-300 text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <i className={`fa-solid ${copiedLink ? 'fa-check text-emerald-600' : 'fa-copy'}`}></i>
                        <span>{copiedLink ? '¡Copiado!' : 'Copiar Enlace'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(waMsg)}`, '_blank');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs"
                      >
                        <i className="fa-brands fa-whatsapp"></i>
                        <span>Enviar por WhatsApp</span>
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* Cuerpo con Scroll */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3 text-xs">
          {/* Barra de Idioma y Moneda */}
          <div className="flex items-center justify-between bg-slate-50 p-2 rounded-lg border border-slate-200 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-700 text-[11px]">Idioma Plantilla:</span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-2xs">
                <button
                  type="button"
                  onClick={() => onUpdateField('lang', 'en')}
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                    String(pdaRequestData.lang || 'en').toLowerCase() === 'en'
                      ? 'bg-sky-700 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  English (Default)
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateField('lang', 'es')}
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                    String(pdaRequestData.lang || 'en').toLowerCase() === 'es'
                      ? 'bg-sky-700 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Español
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateField('lang', 'fr')}
                  className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                    String(pdaRequestData.lang || 'en').toLowerCase() === 'fr'
                      ? 'bg-sky-700 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  FR - Français
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-700 text-[11px]">Moneda Solicitada:</span>
              <select
                value={pdaRequestData.currency || 'USD'}
                onChange={(e) => onUpdateField('currency', e.target.value)}
                className="bg-white border border-slate-300 rounded-md px-2 py-0.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-sky-500 cursor-pointer"
              >
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
              </select>
            </div>
          </div>

          {/* 1. Parámetros de la Escala y Operación */}
          <div className="p-2.5 bg-slate-50/70 rounded-xl border border-slate-200 space-y-2">
            <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
              1. Parámetros de la Escala y Operación
            </span>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Puerto de Escala</label>
                <input
                  type="text"
                  value={pdaRequestData.portName || ''}
                  onChange={(e) => onUpdateField('portName', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-bold focus:ring-1 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Operación</label>
                <select
                  value={pdaRequestData.operation || 'LOADING'}
                  onChange={(e) => onUpdateField('operation', e.target.value)}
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
                  value={pdaRequestData.cargoType || ''}
                  onChange={(e) => onUpdateField('cargoType', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 focus:ring-1 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Cantidad (MT)</label>
                <input
                  type="number"
                  value={pdaRequestData.quantityMt ?? ''}
                  onChange={(e) => onUpdateField('quantityMt', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono font-bold focus:ring-1 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Ritmo Previsto (MT/d)</label>
                <input
                  type="number"
                  value={pdaRequestData.rateMtDay ?? ''}
                  onChange={(e) => onUpdateField('rateMtDay', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Estancia Est. (días)</label>
                <input
                  type="number"
                  step="0.1"
                  value={pdaRequestData.estimatedPortDays ?? ''}
                  onChange={(e) => onUpdateField('estimatedPortDays', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Laycan / ETA Estimada</label>
                <input
                  type="text"
                  value={pdaRequestData.laycan || ''}
                  onChange={(e) => onUpdateField('laycan', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 focus:ring-1 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Email del Agente</label>
                <input
                  type="email"
                  value={pdaRequestData.agentEmail || ''}
                  onChange={(e) => onUpdateField('agentEmail', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 focus:ring-1 focus:ring-sky-500 focus:outline-none"
                  placeholder="agency@port.com"
                />
              </div>
            </div>
          </div>

          {/* 2. PARTICULARES DEL BUQUE con Selector de Referencia */}
          <div className="p-2.5 bg-slate-50/70 rounded-xl border border-slate-200 space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-1">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                2. PARTICULARES DEL BUQUE (Opcional, para PDA exacta)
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

              <div className="relative" ref={dropdownRef}>
                <button
                  type="button"
                  onClick={() => setDropdownOpen((o) => !o)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs font-bold transition cursor-pointer text-left ${
                    selectedVessel
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-950 ring-1 ring-emerald-200'
                      : 'bg-white border-slate-300 text-slate-800 hover:border-slate-400'
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    <i className={`fa-solid fa-ship ${selectedVessel ? 'text-emerald-700' : 'text-slate-400'} text-xs shrink-0`}></i>
                    <span className="truncate">
                      {selectedVessel ? (
                        <>
                          <span className="text-emerald-950 font-black">{selectedVessel.name || selectedVessel.vesselName}</span>
                          {selectedVessel.imo ? ` (IMO ${selectedVessel.imo})` : ''}
                          {selectedVessel.dwt ? ` · ${Number(selectedVessel.dwt).toLocaleString('de-DE')} DWT` : ''}
                          {selectedVessel.loa ? ` · LOA ${selectedVessel.loa}m` : ''}
                          {selectedVessel.draft ? ` · Calado ${selectedVessel.draft}m` : ''}
                        </>
                      ) : (
                        <span className="text-slate-700 font-semibold">TBN / Introducir a mano</span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {selectedVessel && (
                      <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                        {selectedVessel.sourceLabel || 'Vinculado'}
                      </span>
                    )}
                    <i className="fa-solid fa-chevron-down text-slate-400 text-[10px]"></i>
                  </div>
                </button>

                {dropdownOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1 z-50 bg-white border border-slate-300 rounded-lg shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100 text-xs animate-in fade-in duration-100">
                    {/* Opción Manual: TBN */}
                    <button
                      type="button"
                      onClick={() => {
                        onSelectReferenceVessel('MANUAL');
                        setDropdownOpen(false);
                      }}
                      className={`w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between gap-2 transition cursor-pointer ${
                        currentRefId === 'MANUAL' ? 'bg-sky-50 text-sky-900 font-bold' : 'text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <i className="fa-solid fa-pen text-slate-400 text-xs"></i>
                        <span>TBN / Introducir a mano</span>
                      </div>
                      <span className="text-[10px] text-slate-400">Manual</span>
                    </button>

                    {/* Buques de la flota / Opciones disponibles */}
                    {referenceVesselOptions.map((v) => (
                      <button
                        key={v.id || v.imo || v.name}
                        type="button"
                        onClick={() => {
                          onSelectReferenceVessel(v);
                          setDropdownOpen(false);
                        }}
                        className={`w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between gap-2 transition cursor-pointer ${
                          String(currentRefId) === String(v.id) ? 'bg-sky-50 text-sky-900 font-bold' : 'text-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2 truncate">
                          <i className="fa-solid fa-ship text-slate-400 text-xs shrink-0"></i>
                          <span className="truncate">
                            {v.name || v.vesselName}
                            {v.imo ? ` (IMO ${v.imo})` : ''}
                            {v.dwt ? ` · ${Number(v.dwt).toLocaleString('de-DE')} DWT` : ''}
                            {v.loa ? ` · LOA ${v.loa}m` : ''}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-400 shrink-0">{v.sourceLabel || (userRole === 'OWNER' ? 'Mi Flota' : 'Sugerido')}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Cuadrícula de particulars */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Nombre / TBN</label>
                <input
                  type="text"
                  value={pdaRequestData.vesselName || ''}
                  onChange={(e) => onUpdateField('vesselName', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-bold focus:ring-1 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">IMO</label>
                <input
                  type="text"
                  value={pdaRequestData.vesselImo || ''}
                  onChange={(e) => onUpdateField('vesselImo', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                  placeholder="ej. 9876543"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">GT</label>
                <input
                  type="number"
                  value={pdaRequestData.vesselGt ?? ''}
                  onChange={(e) => onUpdateField('vesselGt', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">NT</label>
                <input
                  type="number"
                  value={pdaRequestData.vesselNrt ?? ''}
                  onChange={(e) => onUpdateField('vesselNrt', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">DWT</label>
                <input
                  type="number"
                  value={pdaRequestData.vesselDwt ?? ''}
                  onChange={(e) => onUpdateField('vesselDwt', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono font-bold focus:ring-1 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">LOA (m)</label>
                <input
                  type="number"
                  step="0.1"
                  value={pdaRequestData.vesselLoa ?? ''}
                  onChange={(e) => onUpdateField('vesselLoa', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">BEAM (m)</label>
                <input
                  type="number"
                  step="0.1"
                  value={pdaRequestData.vesselBeam ?? ''}
                  onChange={(e) => onUpdateField('vesselBeam', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-600 mb-0.5">Draft (m)</label>
                <input
                  type="number"
                  step="0.01"
                  value={pdaRequestData.vesselDraft ?? ''}
                  onChange={(e) => onUpdateField('vesselDraft', e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-md px-2 py-1 text-xs text-slate-800 font-mono focus:ring-1 focus:ring-sky-500 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Checkbox: Proteger nominación de agencia en Charter Party */}
          <div className="p-2.5 bg-blue-50/70 rounded-xl border border-blue-200">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(pdaRequestData.protectAgencyNomination)}
                onChange={(e) => onUpdateField('protectAgencyNomination', e.target.checked)}
                className="rounded text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
              />
              <span className="font-bold text-slate-800 text-xs">
                Proteger nominación de agencia en Charter Party (Protocolo Zero-Leak)
              </span>
            </label>
          </div>

          {/* Cuerpo del Mensaje (100% Editable) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                CUERPO DEL MENSAJE (100% EDITABLE)
              </span>
              {copyFeedback && (
                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded animate-in fade-in">
                  {copyFeedback}
                </span>
              )}
            </div>
            <textarea
              rows={8}
              value={pdaRequestText || ''}
              onChange={(e) => onChangeText(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl p-3 font-mono text-[11px] text-slate-800 leading-relaxed focus:bg-white focus:ring-1 focus:ring-sky-500 focus:outline-none"
            />
          </div>

          {/* Vista Previa HTML si está activada */}
          {showHtmlPreview && (
            <div className="p-3 bg-slate-100 rounded-xl border border-slate-300 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-black text-xs text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <i className="fa-solid fa-envelope-open-text text-sky-700"></i>
                  <span>Vista Previa del Correo HTML Corporativo</span>
                </span>
                {isLoadingPreview && (
                  <span className="text-[10px] text-sky-700 font-bold flex items-center gap-1">
                    <i className="fa-solid fa-spinner fa-spin"></i>
                    <span>Generando plantilla HTML...</span>
                  </span>
                )}
              </div>

              {previewHtml ? (
                <div
                  className="bg-white rounded-lg p-3 border border-slate-200 shadow-inner max-h-72 overflow-y-auto text-xs"
                  dangerouslySetInnerHTML={{ __html: previewHtml }}
                />
              ) : !isLoadingPreview && (
                <div className="bg-white rounded-lg p-3 text-center text-slate-400 text-xs">
                  Haga clic en Mostrar Vista Previa HTML para renderizar el diseño del correo.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Control Compacto de Copia (BCC) */}
        <div className="shrink-0 bg-slate-100/90 border-t border-slate-200 px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
          <label className="flex items-center gap-2 cursor-pointer select-none text-slate-700 font-semibold text-xs">
            <input
              type="checkbox"
              checked={userRole === 'OWNER' ? Boolean(pdaRequestData.sendCopyToOwner ?? true) : Boolean(pdaRequestData.sendCopyToBroker ?? true)}
              onChange={(e) => {
                const checked = e.target.checked;
                if (userRole === 'OWNER') {
                  onUpdateField('sendCopyToOwner', checked);
                  onUpdateField('sendCopyToBroker', false);
                } else {
                  onUpdateField('sendCopyToBroker', checked);
                  onUpdateField('sendCopyToOwner', false);
                }
              }}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
            />
            <span>Enviarme copia de confirmación (BCC)</span>
          </label>

          <div className="flex items-center gap-2 flex-1 max-w-sm">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider shrink-0">EMAIL COPIA:</span>
            <input
              type="email"
              placeholder={userRole === 'OWNER' ? 'owner@naviera.com' : 'tu-email@empresa.com'}
              value={pdaRequestData.brokerEmail || pdaRequestData.ownerEmail || userEmail || ''}
              onChange={(e) => {
                const val = e.target.value;
                onUpdateField('brokerEmail', val);
                onUpdateField('ownerEmail', val);
              }}
              className="w-full px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        {/* Pie de Acciones Fijo */}
        <div className="shrink-0 bg-slate-50 border-t border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="mr-auto px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition cursor-pointer"
          >
            Cerrar
          </button>

          <button
            type="button"
            onClick={onCopy}
            className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs transition shadow-2xs flex items-center gap-1.5 cursor-pointer"
          >
            <i className="fa-solid fa-copy text-teal-200"></i>
            <span>Copiar Solicitud PDA</span>
          </button>

          <button
            type="button"
            onClick={onCopyWhatsApp}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition shadow-2xs flex items-center gap-1.5 cursor-pointer"
          >
            <i className="fa-brands fa-whatsapp text-white"></i>
            <span>Copiar para WhatsApp</span>
          </button>

          <button
            type="button"
            onClick={onToggleHtmlPreview}
            className="px-3 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-xs transition shadow-2xs flex items-center gap-1.5 cursor-pointer"
          >
            <i className={`fa-solid ${showHtmlPreview ? 'fa-eye-slash text-slate-600' : 'fa-eye text-sky-700'}`}></i>
            <span>{showHtmlPreview ? 'Ocultar Vista Previa' : 'Mostrar Vista Previa HTML'}</span>
          </button>

          <button
            type="button"
            onClick={onSendResend}
            disabled={isSending}
            className={`px-3.5 py-1.5 rounded-lg text-white font-bold text-xs transition shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
              sendResult?.email_sent
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            <i className={`fa-solid ${isSending ? 'fa-spinner fa-spin' : sendResult?.email_sent ? 'fa-circle-check' : 'fa-paper-plane'} text-white`}></i>
            <span>{isSending ? 'Enviando...' : sendResult?.email_sent ? '✓ Invitación Enviada (Reenviar)' : 'Enviar Invitación Portal PDA (Resend)'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

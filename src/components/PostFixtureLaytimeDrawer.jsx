import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useCommercialPortalLang, tPortal } from '../i18n/commercialPortalI18n.mjs';
import {
  fetchPostFixture,
  savePostFixtureDossier,
  addSofEvent,
  deleteSofEvent,
  updatePostFixtureStatus,
} from '../services/postFixtureService.mjs';
import { calculateLaytimeStatement, formatHoursToDHM } from '../utils/laytimeCalculator.mjs';

const SOF_PRESETS = [
  { id: 'commence', labelKey: 'Inicio Operaciones (100%)', eventType: 'COMMENCE_LAYTIME', factor: 1 },
  { id: 'rain', labelKey: 'Lluvia / Mal Tiempo (0%)', eventType: 'RAIN', factor: 0 },
  { id: 'breakdown', labelKey: 'Avería Grúa / Terminal (0%)', eventType: 'BREAKDOWN', factor: 0 },
  { id: 'weekend', labelKey: 'Fin de Semana / Festivo (0%)', eventType: 'WEEKEND', factor: 0 },
  { id: 'half', labelKey: 'Media Plancha (50%)', eventType: 'HALF_RATE', factor: 0.5 },
  { id: 'completed', labelKey: 'Fin Operaciones (0%)', eventType: 'END_OPERATIONS', factor: 0 },
];

/**
 * Safely converts any value (string, number, object) into a safe text string for JSX rendering
 */
export function safeText(val, fallback = '') {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object') {
          return safeText(parsed, fallback);
        }
      } catch (_) {}
    }
    return trimmed || fallback;
  }
  if (typeof val === 'number') return String(val);
  if (typeof val === 'object') {
    return safeText(
      val.vesselName ||
      val.vessel_name ||
      val.name ||
      val.label ||
      val.portName ||
      val.port_name ||
      val.cargo_name ||
      val.cargoProduct ||
      val.cargoType ||
      val.commodity ||
      val.cargo_type ||
      val.reference ||
      val.referenceCode ||
      val.reference_code ||
      val.code ||
      val.title,
      fallback
    );
  }
  return String(val);
}

class PostFixtureErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[PostFixtureErrorBoundary] Caught error:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          id="post-fixture-drawer-root"
          onClick={this.props.onClose}
          className="fixed inset-0 flex justify-end backdrop-blur-xs"
          style={{ zIndex: 99999, backgroundColor: 'rgba(15, 23, 42, 0.35)' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white h-full p-6 flex flex-col justify-between shadow-2xl border-l border-slate-200 text-slate-800"
          >
            <div>
              <div className="flex items-center justify-between border-b border-slate-200 pb-4 mb-4">
                <h3 className="text-base font-black text-rose-800 flex items-center gap-2">
                  <span>⚠️</span> Error en Post-Fixture Drawer
                </h3>
                <button
                  type="button"
                  onClick={this.props.onClose}
                  className="px-3 py-1 bg-slate-200 hover:bg-slate-300 text-xs font-bold rounded cursor-pointer"
                >
                  ✕ Cerrar
                </button>
              </div>
              <p className="text-xs text-slate-600 mb-3">
                Ocurrió una excepción al procesar los datos de esta carga. La pantalla de Mesa Bróker se mantiene activa y protegida.
              </p>
              <pre className="p-3 bg-rose-50 border border-rose-200 text-rose-900 text-xs rounded overflow-auto max-h-48 font-mono">
                {String(this.state.error?.message || this.state.error || 'Error inesperado')}
              </pre>
            </div>
            <div className="flex justify-end gap-2 pt-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, error: null })}
                className="px-4 py-2 bg-blue-600 text-white rounded font-bold text-xs cursor-pointer"
              >
                Reintentar
              </button>
              <button
                type="button"
                onClick={this.props.onClose}
                className="px-4 py-2 bg-slate-200 text-slate-800 rounded font-bold text-xs cursor-pointer"
              >
                Cerrar Cajón
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function toLocalDatetimeString(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const hours = pad(d.getHours());
  const mins = pad(d.getMinutes());
  return `${year}-${month}-${day}T${hours}:${mins}`;
}

function PostFixtureLaytimeDrawerContent({
  isOpen,
  onClose,
  cargo,
  initialViewMode = 'drawer',
  userRole = 'BROKER',
}) {
  const { lang } = useCommercialPortalLang();

  // Navigation & View States
  const [viewMode, setViewMode] = useState(initialViewMode || 'drawer');
  const [portSide, setPortSide] = useState('POL');
  const [activeTab, setActiveTab] = useState('terms');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (isOpen) {
      setViewMode(initialViewMode || 'drawer');
    }
  }, [isOpen, initialViewMode]);

  // Loaded dossier & events
  const [dossier, setDossier] = useState(null);
  const [events, setEvents] = useState([]);
  const [remoteCalculation, setRemoteCalculation] = useState(null);

  // Terms & NOR Form
  const [cargoQtyMt, setCargoQtyMt] = useState('');
  const [rateMtDay, setRateMtDay] = useState('');
  const [allowedHoursOverride, setAllowedHoursOverride] = useState('');
  const [laytimeClause, setLaytimeClause] = useState('SSHEX');
  const [turnTimeHours, setTurnTimeHours] = useState('6');
  const [norTenderedAt, setNorTenderedAt] = useState('');
  const [norAcceptedAt, setNorAcceptedAt] = useState('');
  const [demurrageRateDay, setDemurrageRateDay] = useState('5000');
  const [despatchRateDay, setDespatchRateDay] = useState('2500');
  const [onceOnDemurrage, setOnceOnDemurrage] = useState(true);
  const [termsNotes, setTermsNotes] = useState('');

  // SOF Add Event Form
  const [sofLabel, setSofLabel] = useState('');
  const [sofEventType, setSofEventType] = useState('OPERATIONS');
  const [sofStartAt, setSofStartAt] = useState('');
  const [sofEndAt, setSofEndAt] = useState('');
  const [sofCountFactor, setSofCountFactor] = useState(1);
  const [sofRemarks, setSofRemarks] = useState('');

  // Synchronize form fields from current dossier or cargo props
  const syncFormFromDossier = useCallback((loadedDossier, currentCargo) => {
    if (loadedDossier) {
      setCargoQtyMt(loadedDossier.cargo_qty_mt ? String(loadedDossier.cargo_qty_mt) : '');
      setRateMtDay(loadedDossier.rate_mt_day ? String(loadedDossier.rate_mt_day) : '');
      setAllowedHoursOverride(loadedDossier.allowed_hours_override ? String(loadedDossier.allowed_hours_override) : '');
      setLaytimeClause(loadedDossier.laytime_clause || 'SSHEX');
      setTurnTimeHours(
        loadedDossier.turn_time_hours !== null &&
        loadedDossier.turn_time_hours !== undefined &&
        loadedDossier.turn_time_hours !== ''
          ? String(loadedDossier.turn_time_hours)
          : '6'
      );
      setNorTenderedAt(toLocalDatetimeString(loadedDossier.nor_tendered_at));
      setNorAcceptedAt(toLocalDatetimeString(loadedDossier.nor_accepted_at));
      setDemurrageRateDay(loadedDossier.demurrage_rate_day ? String(loadedDossier.demurrage_rate_day) : '5000');
      setDespatchRateDay(loadedDossier.despatch_rate_day ? String(loadedDossier.despatch_rate_day) : '2500');
      setOnceOnDemurrage(loadedDossier.once_on_demurrage !== false);
      setTermsNotes(loadedDossier.notes || '');
    } else {
      const defaultQty =
        currentCargo?.cargoQtyMt ??
        currentCargo?.quantity_mt ??
        currentCargo?.quantity ??
        currentCargo?.quantityMt ??
        currentCargo?.cargo_qty_mt ??
        '';
      const defaultRate =
        currentCargo?.loadRateMtDay ??
        currentCargo?.load_rate_mt_day ??
        currentCargo?.rateLoad ??
        currentCargo?.rate ??
        currentCargo?.load_rate ??
        '10000';
      setCargoQtyMt(defaultQty ? String(defaultQty) : '');
      setRateMtDay(defaultRate ? String(defaultRate) : '');
      setAllowedHoursOverride('');
      setLaytimeClause('SSHEX');
      setTurnTimeHours('6');
      setNorTenderedAt('');
      setNorAcceptedAt('');
      setDemurrageRateDay('5000');
      setDespatchRateDay('2500');
      setOnceOnDemurrage(true);
      setTermsNotes('');
    }
  }, []);

  // Fetch dossier from backend
  const loadDossierData = useCallback(async () => {
    if (!cargo?.id) return;
    setLoading(true);
    setFeedback(null);
    try {
      const data = await fetchPostFixture({ cargoId: String(cargo.id), portSide, role: userRole });
      if (data.success) {
        setDossier(data.dossier);
        setEvents(data.events || []);
        setRemoteCalculation(data.calculation);
        syncFormFromDossier(data.dossier, cargo);
      }
    } catch (err) {
      console.error('Error fetching post fixture dossier:', err);
      setFeedback({ type: 'error', text: err.message || tPortal('Error al cargar expediente Post-Fixture', lang) });
    } finally {
      setLoading(false);
    }
  }, [cargo, portSide, userRole, lang, syncFormFromDossier]);

  useEffect(() => {
    if (isOpen && cargo?.id) {
      loadDossierData();
    }
  }, [isOpen, cargo?.id, portSide, loadDossierData]);

  // Triple Close: Escape Key Listener
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Local calculation engine (always reactive to current form state & events)
  const calculation = useMemo(() => {
    return calculateLaytimeStatement({
      cargoQtyMt: Number(cargoQtyMt) || 0,
      loadDischargeRateMtDay: Number(rateMtDay) || 0,
      allowedHoursOverride: Number(allowedHoursOverride) || 0,
      turnTimeHours: turnTimeHours !== '' && turnTimeHours !== null && turnTimeHours !== undefined ? Number(turnTimeHours) : 6,
      norAcceptedAt: norAcceptedAt ? new Date(norAcceptedAt).toISOString() : null,
      demurrageRateDay: Number(demurrageRateDay) || 5000,
      despatchRateDay: Number(despatchRateDay) || 2500,
      onceOnDemurrageAlways: onceOnDemurrage,
      events,
    });
  }, [
    cargoQtyMt,
    rateMtDay,
    allowedHoursOverride,
    turnTimeHours,
    norAcceptedAt,
    demurrageRateDay,
    despatchRateDay,
    onceOnDemurrage,
    events,
  ]);

  // Preset Selection for SOF form
  const applyPreset = useCallback((preset) => {
    setSofLabel(tPortal(preset.labelKey, lang));
    setSofEventType(preset.eventType);
    setSofCountFactor(preset.factor);
    if (!sofStartAt) {
      setSofStartAt(toLocalDatetimeString(new Date()));
    }
  }, [lang, sofStartAt]);

  // Handle Save Terms & NOR
  const handleSaveTerms = useCallback(async (e) => {
    if (e) e.preventDefault();
    if (!cargo?.id) return;
    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        cargo_id: String(cargo.id),
        reference_code: safeText(cargo.reference || cargo.cargo_reference || `PF-${String(cargo.id).slice(0, 8).toUpperCase()}`),
        port_side: portSide,
        port_name: safeText(portSide === 'POL' ? (cargo.pol_name || cargo.load_port || 'POL') : (cargo.pod_name || cargo.discharge_port || 'POD')),
        vessel_name: safeText(cargo.vessel_name || cargo.vessel || 'TBN'),
        cargo_qty_mt: cargoQtyMt ? Number(cargoQtyMt) : null,
        rate_mt_day: rateMtDay ? Number(rateMtDay) : null,
        allowed_hours_override: allowedHoursOverride ? Number(allowedHoursOverride) : null,
        laytime_clause: laytimeClause,
        turn_time_hours: turnTimeHours !== '' && turnTimeHours !== null && turnTimeHours !== undefined ? Number(turnTimeHours) : 6,
        nor_tendered_at: norTenderedAt ? new Date(norTenderedAt).toISOString() : null,
        nor_accepted_at: norAcceptedAt ? new Date(norAcceptedAt).toISOString() : null,
        demurrage_rate_day: demurrageRateDay ? Number(demurrageRateDay) : 5000,
        despatch_rate_day: despatchRateDay ? Number(despatchRateDay) : 2500,
        once_on_demurrage: onceOnDemurrage,
        notes: termsNotes,
      };

      const res = await savePostFixtureDossier(payload, { role: userRole });
      if (res.success) {
        setDossier(res.dossier);
        setEvents(res.events || []);
        setRemoteCalculation(res.calculation);
        setFeedback({ type: 'success', text: tPortal('Términos C/P y NOR guardados exitosamente', lang) });
      }
    } catch (err) {
      console.error('Error saving terms:', err);
      setFeedback({ type: 'error', text: err.message || tPortal('Error al guardar términos', lang) });
    } finally {
      setSaving(false);
    }
  }, [
    cargo,
    portSide,
    cargoQtyMt,
    rateMtDay,
    allowedHoursOverride,
    laytimeClause,
    turnTimeHours,
    norTenderedAt,
    norAcceptedAt,
    demurrageRateDay,
    despatchRateDay,
    onceOnDemurrage,
    termsNotes,
    userRole,
    lang,
  ]);

  // Handle Add SOF Event
  const handleAddEvent = useCallback(async (e) => {
    if (e) e.preventDefault();
    if (!cargo?.id || !sofStartAt) {
      setFeedback({ type: 'error', text: tPortal('Indique al menos la fecha de inicio del evento', lang) });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const payload = {
        cargo_id: String(cargo.id),
        port_side: portSide,
        dossier_id: dossier?.id,
        reference_code: safeText(cargo.reference || cargo.cargo_reference),
        port_name: safeText(portSide === 'POL' ? (cargo.pol_name || cargo.load_port) : (cargo.pod_name || cargo.discharge_port)),
        vessel_name: safeText(cargo.vessel_name || cargo.vessel),
        cargo_qty_mt: Number(cargoQtyMt) || 0,
        rate_mt_day: Number(rateMtDay) || 0,
        event_type: sofEventType,
        label: sofLabel || tPortal('Entrada SOF', lang),
        start_at: new Date(sofStartAt).toISOString(),
        end_at: sofEndAt ? new Date(sofEndAt).toISOString() : new Date(sofStartAt).toISOString(),
        count_factor: Number(sofCountFactor),
        remarks: sofRemarks,
      };

      const res = await addSofEvent(payload, { role: userRole });
      if (res.success) {
        setDossier(res.dossier);
        setEvents(res.events || []);
        setRemoteCalculation(res.calculation);
        setSofLabel('');
        setSofStartAt('');
        setSofEndAt('');
        setSofRemarks('');
        setFeedback({ type: 'success', text: tPortal('Evento SOF registrado exitosamente', lang) });
      }
    } catch (err) {
      console.error('Error adding SOF event:', err);
      setFeedback({ type: 'error', text: err.message || tPortal('Error al registrar evento SOF', lang) });
    } finally {
      setSaving(false);
    }
  }, [
    cargo,
    portSide,
    dossier?.id,
    cargoQtyMt,
    rateMtDay,
    sofEventType,
    sofLabel,
    sofStartAt,
    sofEndAt,
    sofCountFactor,
    sofRemarks,
    userRole,
    lang,
  ]);

  // Handle Delete SOF Event
  const handleDeleteEvent = useCallback(async (eventId) => {
    if (!eventId) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await deleteSofEvent({ dossierId: dossier?.id, eventId }, { role: userRole });
      if (res.success) {
        setEvents(res.events || []);
        setRemoteCalculation(res.calculation);
        setFeedback({ type: 'success', text: tPortal('Evento SOF eliminado', lang) });
      }
    } catch (err) {
      console.error('Error deleting SOF event:', err);
      setFeedback({ type: 'error', text: err.message || tPortal('Error al eliminar evento SOF', lang) });
    } finally {
      setSaving(false);
    }
  }, [dossier?.id, userRole, lang]);

  // Handle Change Dossier Status
  const handleUpdateStatus = useCallback(async (newStatus) => {
    if (!dossier?.id) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await updatePostFixtureStatus({ dossierId: dossier.id, status: newStatus }, { role: userRole });
      if (res.success) {
        setDossier(res.dossier);
        setFeedback({ type: 'success', text: `${tPortal('Estado actualizado a', lang)} ${newStatus}` });
      }
    } catch (err) {
      console.error('Error updating status:', err);
      setFeedback({ type: 'error', text: err.message || tPortal('Error al actualizar estado', lang) });
    } finally {
      setSaving(false);
    }
  }, [dossier?.id, userRole, lang]);

  // Clean HTML Print Window Generator
  const handlePrintStatement = useCallback(() => {
    const printWindow = window.open('', '_blank', 'width=900,height=750');
    if (!printWindow) return;

    const ref = safeText(dossier?.reference_code || cargo?.reference || cargo?.cargo_reference || cargo?.order_id || cargo?.id, 'EXP-LAYTIME');
    const vessel = safeText(dossier?.vessel_name || cargo?.vesselName || cargo?.vessel_name || cargo?.vessel, 'M/V TBN');
    const polName = safeText(cargo?.polName || cargo?.pol_name || cargo?.loadPort || cargo?.load_port || cargo?.pol || dossier?.port_name, 'POL');
    const podName = safeText(cargo?.podName || cargo?.pod_name || cargo?.dischargePort || cargo?.discharge_port || cargo?.pod, 'POD');
    const imo = safeText(cargo?.imo || cargo?.vesselImo || cargo?.vessel_imo || dossier?.imo, '');
    const qty = cargoQtyMt || dossier?.cargo_qty_mt || cargo?.quantity_mt || cargo?.quantityMt || cargo?.cargoQtyMt || cargo?.quantity || '';
    const clause = laytimeClause || dossier?.laytime_clause || 'SSHEX';
    const port = safeText(
      dossier?.port_name || (portSide === 'POL' ? polName : podName),
      portSide
    );
    const isDem = calculation.status === 'DEMURRAGE';
    const isDesp = calculation.status === 'DESPATCH';

    const rowsHtml = (calculation.breakdown || []).map((b, idx) => `
      <tr style="border-bottom: 1px solid #e2e8f0; font-size: 11px;">
        <td style="padding: 6px 8px;">${idx + 1}</td>
        <td style="padding: 6px 8px; font-weight: bold;">${b.label || ''} ${b.remarks ? `<div style="font-size: 9px; color: #64748b;">${b.remarks}</div>` : ''}</td>
        <td style="padding: 6px 8px;">${b.start_at ? new Date(b.start_at).toLocaleString() : '-'}</td>
        <td style="padding: 6px 8px;">${b.end_at ? new Date(b.end_at).toLocaleString() : '-'}</td>
        <td style="padding: 6px 8px; text-align: right;">${b.durationHours}h</td>
        <td style="padding: 6px 8px; text-align: right;">${Math.round(b.count_factor * 100)}%</td>
        <td style="padding: 6px 8px; text-align: right; font-weight: bold;">${b.countedHours}h</td>
        <td style="padding: 6px 8px; text-align: right; color: #64748b;">${b.accumulatedUsedHours}h</td>
      </tr>
    `).join('');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Laytime Statement - ${ref}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; color: #0f172a; margin: 24px; padding: 0; }
            h1 { font-size: 18px; margin: 0 0 4px 0; text-transform: uppercase; }
            .header-meta { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; font-size: 12px; }
            .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px; }
            .kpi-card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 12px; }
            .kpi-title { font-size: 10px; font-weight: bold; text-transform: uppercase; color: #64748b; margin-bottom: 4px; }
            .kpi-value { font-size: 16px; font-weight: bold; }
            .banner { padding: 12px 16px; border-radius: 6px; margin-bottom: 20px; font-size: 14px; font-weight: bold; }
            .banner-dem { background: #fee2e2; color: #991b1b; border: 1px solid #f87171; }
            .banner-desp { background: #dcfce7; color: #166534; border: 1px solid #4ade80; }
            .banner-even { background: #f1f5f9; color: #334155; border: 1px solid #cbd5e1; }
            table { width: 100%; border-collapse: collapse; text-align: left; }
            th { background: #f8fafc; padding: 8px; font-size: 10px; text-transform: uppercase; color: #475569; border-bottom: 2px solid #cbd5e1; }
            @media print { body { margin: 0; } }
          </style>
        </head>
        <body>
          <div class="header-meta">
            <div>
              <h1>Laytime & SOF Statement</h1>
              <div style="font-size: 13px; font-weight: bold; margin: 4px 0; color: #1e3a8a;">
                ${polName} ➔ ${podName} ${qty ? `• ${Number(qty).toLocaleString()} MT` : ''}
              </div>
              <div><strong>Vessel:</strong> ${vessel}${imo ? ` (IMO: ${imo})` : ''} | <strong>Port:</strong> ${port} (${portSide})</div>
              <div><strong>Clause:</strong> ${clause} | <strong>Turn Time:</strong> ${turnTimeHours}h</div>
            </div>
            <div style="text-align: right;">
              <div><strong>Ref:</strong> ${ref}</div>
              <div><strong>Date:</strong> ${new Date().toLocaleDateString()}</div>
              <div><strong>Status:</strong> ${dossier?.status || 'OPEN'}</div>
            </div>
          </div>

          <div class="kpi-grid">
            <div class="kpi-card">
              <div class="kpi-title">${tPortal('Tiempo Permitido', lang)}</div>
              <div class="kpi-value">${formatHoursToDHM(calculation.allowedHours)}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-title">${tPortal('Tiempo Usado', lang)}</div>
              <div class="kpi-value">${formatHoursToDHM(calculation.usedHours)}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-title">${tPortal('Tiempo Excluido', lang)}</div>
              <div class="kpi-value">${formatHoursToDHM(calculation.excludedHours)}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-title">${tPortal('Saldo Final', lang)}</div>
              <div class="kpi-value">${formatHoursToDHM(calculation.netDiffHours)}</div>
            </div>
          </div>

          <div class="banner ${isDem ? 'banner-dem' : isDesp ? 'banner-desp' : 'banner-even'}">
            ${isDem ? `⚠️ DEMURRAGE: $${calculation.amountUsd.toLocaleString()} USD (${calculation.daysDecimal} días @ $${calculation.dailyRateApplied}/d)` : ''}
            ${isDesp ? `✅ DESPATCH: $${calculation.amountUsd.toLocaleString()} USD (${calculation.daysDecimal} días @ $${calculation.dailyRateApplied}/d)` : ''}
            ${!isDem && !isDesp ? `⚖️ EVEN: 0.00 USD (Plancha exacta)` : ''}
          </div>

          <table>
            <thead>
              <tr>
                <th style="width: 24px;">#</th>
                <th>${tPortal('Descripción / Evento SOF', lang)}</th>
                <th>${tPortal('Inicio', lang)}</th>
                <th>${tPortal('Fin', lang)}</th>
                <th style="text-align: right;">${tPortal('Bruto', lang)}</th>
                <th style="text-align: right;">%</th>
                <th style="text-align: right;">${tPortal('Computable', lang)}</th>
                <th style="text-align: right;">${tPortal('Acumulado', lang)}</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>

          <div style="margin-top: 32px; display: flex; justify-content: space-between; font-size: 11px; color: #475569;">
            <div>____________________________<br/>Master / Agent Signature</div>
            <div>____________________________<br/>Charterer / Receiver Signature</div>
            <div>____________________________<br/>Broker / Operator Verification</div>
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
    }, 250);
  }, [dossier, cargo, portSide, calculation, turnTimeHours, cargoQtyMt, laytimeClause, lang]);

  // ALL HOOKS ABOVE. DO NOT RETURN BEFORE HOOKS.
  if (!isOpen) return null;

  const currentRef = safeText(dossier?.reference_code || cargo?.reference || cargo?.cargo_reference || cargo?.order_id || cargo?.id, 'EXP-LAYTIME');
  const currentVessel = safeText(dossier?.vessel_name || cargo?.vesselName || cargo?.vessel_name || cargo?.vessel, 'TBN');
  const cargoName = safeText(cargo?.cargoProduct || cargo?.cargoType || cargo?.cargo_name || cargo?.commodity || cargo?.cargo_type, 'Bulk Cargo');
  const polDisplay = safeText(cargo?.polName || cargo?.pol_name || cargo?.loadPort || cargo?.load_port || cargo?.pol, tPortal('Carga', lang));
  const podDisplay = safeText(cargo?.podName || cargo?.pod_name || cargo?.dischargePort || cargo?.discharge_port || cargo?.pod, tPortal('Descarga', lang));
  const execImo = safeText(cargo?.imo || cargo?.vesselImo || cargo?.vessel_imo || dossier?.imo, '');
  const execMmsi = safeText(cargo?.mmsi || cargo?.vesselMmsi || cargo?.vessel_mmsi || dossier?.mmsi, '');
  const execQty = cargoQtyMt || dossier?.cargo_qty_mt || cargo?.quantity_mt || cargo?.quantityMt || cargo?.cargoQtyMt || cargo?.quantity || '';

  const isDem = calculation.status === 'DEMURRAGE';
  const isDesp = calculation.status === 'DESPATCH';

  return createPortal(
    <div
      id="post-fixture-drawer-root"
      onClick={onClose}
      className={`fixed inset-0 flex transition-opacity animate-fade-in ${
        viewMode === 'executive'
          ? 'justify-center items-stretch lg:items-center p-0 lg:p-4'
          : 'justify-end'
      } backdrop-blur-xs`}
      style={{ zIndex: 99999, backgroundColor: 'rgba(15, 23, 42, 0.35)' }}
    >
      <style>{`
        html body #post-fixture-drawer-root button.pf-cta-blue,
        html body #post-fixture-drawer-root .pf-cta-blue,
        html body.theme-light #post-fixture-drawer-root button.pf-cta-blue,
        html body.theme-light #post-fixture-drawer-root .pf-cta-blue,
        [data-theme="light"] #post-fixture-drawer-root button.pf-cta-blue,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-blue {
          background: #eff6ff !important;
          background-color: #eff6ff !important;
          background-image: none !important;
          border: 2px solid #2563eb !important;
          color: #1d4ed8 !important;
        }
        html body #post-fixture-drawer-root button.pf-cta-blue:hover,
        html body #post-fixture-drawer-root .pf-cta-blue:hover,
        html body.theme-light #post-fixture-drawer-root button.pf-cta-blue:hover,
        html body.theme-light #post-fixture-drawer-root .pf-cta-blue:hover,
        [data-theme="light"] #post-fixture-drawer-root button.pf-cta-blue:hover,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-blue:hover {
          background: #dbeafe !important;
          background-color: #dbeafe !important;
          background-image: none !important;
          border: 2px solid #1d4ed8 !important;
          color: #1d4ed8 !important;
        }
        html body #post-fixture-drawer-root .pf-cta-blue *,
        html body #post-fixture-drawer-root .pf-cta-blue span,
        html body #post-fixture-drawer-root .pf-cta-blue i,
        html body #post-fixture-drawer-root .pf-cta-blue svg,
        html body.theme-light #post-fixture-drawer-root .pf-cta-blue *,
        html body.theme-light #post-fixture-drawer-root .pf-cta-blue span,
        html body.theme-light #post-fixture-drawer-root .pf-cta-blue i,
        html body.theme-light #post-fixture-drawer-root .pf-cta-blue svg,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-blue *,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-blue span,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-blue i,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-blue svg {
          color: #1d4ed8 !important;
        }

        html body #post-fixture-drawer-root button.pf-cta-emerald,
        html body #post-fixture-drawer-root .pf-cta-emerald,
        html body.theme-light #post-fixture-drawer-root button.pf-cta-emerald,
        html body.theme-light #post-fixture-drawer-root .pf-cta-emerald,
        [data-theme="light"] #post-fixture-drawer-root button.pf-cta-emerald,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-emerald {
          background: #ecfdf5 !important;
          background-color: #ecfdf5 !important;
          background-image: none !important;
          border: 2px solid #059669 !important;
          color: #047857 !important;
        }
        html body #post-fixture-drawer-root button.pf-cta-emerald:hover,
        html body #post-fixture-drawer-root .pf-cta-emerald:hover,
        html body.theme-light #post-fixture-drawer-root button.pf-cta-emerald:hover,
        html body.theme-light #post-fixture-drawer-root .pf-cta-emerald:hover,
        [data-theme="light"] #post-fixture-drawer-root button.pf-cta-emerald:hover,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-emerald:hover {
          background: #d1fae5 !important;
          background-color: #d1fae5 !important;
          background-image: none !important;
          border: 2px solid #047857 !important;
          color: #047857 !important;
        }
        html body #post-fixture-drawer-root .pf-cta-emerald *,
        html body #post-fixture-drawer-root .pf-cta-emerald span,
        html body #post-fixture-drawer-root .pf-cta-emerald i,
        html body #post-fixture-drawer-root .pf-cta-emerald svg,
        html body.theme-light #post-fixture-drawer-root .pf-cta-emerald *,
        html body.theme-light #post-fixture-drawer-root .pf-cta-emerald span,
        html body.theme-light #post-fixture-drawer-root .pf-cta-emerald i,
        html body.theme-light #post-fixture-drawer-root .pf-cta-emerald svg,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-emerald *,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-emerald span,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-emerald i,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-emerald svg {
          color: #047857 !important;
        }

        html body #post-fixture-drawer-root button.pf-cta-amber,
        html body #post-fixture-drawer-root .pf-cta-amber,
        html body.theme-light #post-fixture-drawer-root button.pf-cta-amber,
        html body.theme-light #post-fixture-drawer-root .pf-cta-amber,
        [data-theme="light"] #post-fixture-drawer-root button.pf-cta-amber,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-amber {
          background: #fffbeb !important;
          background-color: #fffbeb !important;
          background-image: none !important;
          border: 2px solid #d97706 !important;
          color: #b45309 !important;
        }
        html body #post-fixture-drawer-root button.pf-cta-amber:hover,
        html body #post-fixture-drawer-root .pf-cta-amber:hover,
        html body.theme-light #post-fixture-drawer-root button.pf-cta-amber:hover,
        html body.theme-light #post-fixture-drawer-root .pf-cta-amber:hover,
        [data-theme="light"] #post-fixture-drawer-root button.pf-cta-amber:hover,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-amber:hover {
          background: #fef3c7 !important;
          background-color: #fef3c7 !important;
          background-image: none !important;
          border: 2px solid #b45309 !important;
          color: #b45309 !important;
        }
        html body #post-fixture-drawer-root .pf-cta-amber *,
        html body #post-fixture-drawer-root .pf-cta-amber span,
        html body #post-fixture-drawer-root .pf-cta-amber i,
        html body #post-fixture-drawer-root .pf-cta-amber svg,
        html body.theme-light #post-fixture-drawer-root .pf-cta-amber *,
        html body.theme-light #post-fixture-drawer-root .pf-cta-amber span,
        html body.theme-light #post-fixture-drawer-root .pf-cta-amber i,
        html body.theme-light #post-fixture-drawer-root .pf-cta-amber svg,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-amber *,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-amber span,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-amber i,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-amber svg {
          color: #b45309 !important;
        }

        html body #post-fixture-drawer-root button.pf-cta-purple,
        html body #post-fixture-drawer-root .pf-cta-purple,
        html body.theme-light #post-fixture-drawer-root button.pf-cta-purple,
        html body.theme-light #post-fixture-drawer-root .pf-cta-purple,
        [data-theme="light"] #post-fixture-drawer-root button.pf-cta-purple,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-purple {
          background: #faf5ff !important;
          background-color: #faf5ff !important;
          background-image: none !important;
          border: 2px solid #9333ea !important;
          color: #7e22ce !important;
        }
        html body #post-fixture-drawer-root button.pf-cta-purple:hover,
        html body #post-fixture-drawer-root .pf-cta-purple:hover,
        html body.theme-light #post-fixture-drawer-root button.pf-cta-purple:hover,
        html body.theme-light #post-fixture-drawer-root .pf-cta-purple:hover,
        [data-theme="light"] #post-fixture-drawer-root button.pf-cta-purple:hover,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-purple:hover {
          background: #f3e8ff !important;
          background-color: #f3e8ff !important;
          background-image: none !important;
          border: 2px solid #7e22ce !important;
          color: #7e22ce !important;
        }
        html body #post-fixture-drawer-root .pf-cta-purple *,
        html body #post-fixture-drawer-root .pf-cta-purple span,
        html body #post-fixture-drawer-root .pf-cta-purple i,
        html body #post-fixture-drawer-root .pf-cta-purple svg,
        html body.theme-light #post-fixture-drawer-root .pf-cta-purple *,
        html body.theme-light #post-fixture-drawer-root .pf-cta-purple span,
        html body.theme-light #post-fixture-drawer-root .pf-cta-purple i,
        html body.theme-light #post-fixture-drawer-root .pf-cta-purple svg,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-purple *,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-purple span,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-purple i,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-purple svg {
          color: #7e22ce !important;
        }

        html body #post-fixture-drawer-root button.pf-cta-rose,
        html body #post-fixture-drawer-root .pf-cta-rose,
        html body.theme-light #post-fixture-drawer-root button.pf-cta-rose,
        html body.theme-light #post-fixture-drawer-root .pf-cta-rose,
        [data-theme="light"] #post-fixture-drawer-root button.pf-cta-rose,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-rose {
          background: #fff1f2 !important;
          background-color: #fff1f2 !important;
          background-image: none !important;
          border: 2px solid #e11d48 !important;
          color: #be123c !important;
        }
        html body #post-fixture-drawer-root button.pf-cta-rose:hover,
        html body #post-fixture-drawer-root .pf-cta-rose:hover,
        html body.theme-light #post-fixture-drawer-root button.pf-cta-rose:hover,
        html body.theme-light #post-fixture-drawer-root .pf-cta-rose:hover,
        [data-theme="light"] #post-fixture-drawer-root button.pf-cta-rose:hover,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-rose:hover {
          background: #ffe4e6 !important;
          background-color: #ffe4e6 !important;
          background-image: none !important;
          border: 2px solid #be123c !important;
          color: #be123c !important;
        }
        html body #post-fixture-drawer-root .pf-cta-rose *,
        html body #post-fixture-drawer-root .pf-cta-rose span,
        html body #post-fixture-drawer-root .pf-cta-rose i,
        html body #post-fixture-drawer-root .pf-cta-rose svg,
        html body.theme-light #post-fixture-drawer-root .pf-cta-rose *,
        html body.theme-light #post-fixture-drawer-root .pf-cta-rose span,
        html body.theme-light #post-fixture-drawer-root .pf-cta-rose i,
        html body.theme-light #post-fixture-drawer-root .pf-cta-rose svg,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-rose *,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-rose span,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-rose i,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-rose svg {
          color: #be123c !important;
        }

        html body #post-fixture-drawer-root button.pf-cta-slate,
        html body #post-fixture-drawer-root .pf-cta-slate,
        html body.theme-light #post-fixture-drawer-root button.pf-cta-slate,
        html body.theme-light #post-fixture-drawer-root .pf-cta-slate,
        [data-theme="light"] #post-fixture-drawer-root button.pf-cta-slate,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-slate {
          background: #f1f5f9 !important;
          background-color: #f1f5f9 !important;
          background-image: none !important;
          border: 2px solid #334155 !important;
          color: #0f172a !important;
        }
        html body #post-fixture-drawer-root button.pf-cta-slate:hover,
        html body #post-fixture-drawer-root .pf-cta-slate:hover,
        html body.theme-light #post-fixture-drawer-root button.pf-cta-slate:hover,
        html body.theme-light #post-fixture-drawer-root .pf-cta-slate:hover,
        [data-theme="light"] #post-fixture-drawer-root button.pf-cta-slate:hover,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-slate:hover {
          background: #e2e8f0 !important;
          background-color: #e2e8f0 !important;
          background-image: none !important;
          border: 2px solid #0f172a !important;
          color: #0f172a !important;
        }
        html body #post-fixture-drawer-root .pf-cta-slate *,
        html body #post-fixture-drawer-root .pf-cta-slate span,
        html body #post-fixture-drawer-root .pf-cta-slate i,
        html body #post-fixture-drawer-root .pf-cta-slate svg,
        html body.theme-light #post-fixture-drawer-root .pf-cta-slate *,
        html body.theme-light #post-fixture-drawer-root .pf-cta-slate span,
        html body.theme-light #post-fixture-drawer-root .pf-cta-slate i,
        html body.theme-light #post-fixture-drawer-root .pf-cta-slate svg,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-slate *,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-slate span,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-slate i,
        [data-theme="light"] #post-fixture-drawer-root .pf-cta-slate svg {
          color: #0f172a !important;
        }
      `}</style>

      {/* Main Drawer Container */}
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${
          viewMode === 'executive'
            ? 'max-w-[96vw] xl:max-w-6xl h-full lg:h-[94vh] rounded-none lg:rounded-2xl border border-slate-300'
            : 'max-w-3xl h-full border-l border-slate-200'
        } bg-white shadow-2xl flex flex-col overflow-hidden text-slate-800 transition-all duration-200`}
      >
        {/* Header (shrink-0) */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-4 shrink-0 flex-wrap">
          <div className="flex items-center gap-3">
            <span className="text-2xl">📋</span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-black text-slate-900">
                  {tPortal('Motor Post-Fixture · NOR & Laytime', lang)}
                </h2>
                <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                  {currentRef}
                </span>
                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded ${
                  dossier?.status === 'AGREED' ? 'bg-emerald-100 text-emerald-800' :
                  dossier?.status === 'SUBMITTED' ? 'bg-blue-100 text-blue-800' :
                  'bg-amber-100 text-amber-800'
                }`}>
                  {dossier?.status || 'OPEN'}
                </span>
              </div>
              <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                <span><strong>{tPortal('Buque', lang)}:</strong> {currentVessel}</span>
                <span>•</span>
                <span><strong>{tPortal('Carga', lang)}:</strong> {cargoName}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* View Mode Switcher */}
            <button
              type="button"
              onClick={() => setViewMode((prev) => (prev === 'executive' ? 'drawer' : 'executive'))}
              className="px-3 py-1.5 text-xs font-bold rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 shadow-2xs transition cursor-pointer flex items-center gap-1.5"
              title={viewMode === 'executive' ? tPortal('Vista Compacta', lang) : tPortal('Vista Ejecutiva', lang)}
            >
              {viewMode === 'executive' ? (
                <>
                  <span>◧</span>
                  <span>{tPortal('Vista Compacta', lang)}</span>
                </>
              ) : (
                <>
                  <span>📊</span>
                  <span>{tPortal('Vista Ejecutiva', lang)}</span>
                </>
              )}
            </button>

            {/* Quick Port Switcher */}
            <div className="flex bg-slate-200 p-0.5 rounded-lg border border-slate-300">
              <button
                type="button"
                onClick={() => setPortSide('POL')}
                className={`px-3 py-1 text-xs font-black rounded-md transition cursor-pointer ${
                  portSide === 'POL' ? 'pf-cta-blue shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>POL ({polDisplay})</span>
              </button>
              <button
                type="button"
                onClick={() => setPortSide('POD')}
                className={`px-3 py-1 text-xs font-black rounded-md transition cursor-pointer ${
                  portSide === 'POD' ? 'pf-cta-blue shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>POD ({podDisplay})</span>
              </button>
            </div>

            {/* Explicit Close Button */}
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1 text-xs font-bold rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 transition cursor-pointer"
            >
              ✕ {tPortal('Cerrar', lang)}
            </button>
          </div>
        </div>

        {/* Banda Ejecutiva de Viaje & Telemetría (solo lectura en viewMode === 'executive') */}
        {viewMode === 'executive' && (
          <div className="bg-slate-900 text-white px-6 py-3 border-b border-slate-800 shrink-0 shadow-inner">
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
              {/* Ruta visual y datos de buque */}
              <div className="flex items-center flex-wrap gap-x-4 gap-y-1.5 text-xs">
                <div className="flex items-center gap-2 font-mono font-bold text-sky-400 bg-slate-800 px-2.5 py-1 rounded-md border border-slate-700">
                  <span>{polDisplay}</span>
                  <span className="text-slate-400">━━━🚢━━━▶</span>
                  <span>{podDisplay}</span>
                </div>
                <div className="flex items-center gap-2 text-slate-300">
                  <span className="font-bold text-white">{currentVessel}</span>
                  {execImo && <span className="text-slate-400 text-[11px]">IMO: {execImo}</span>}
                  {execMmsi && <span className="text-slate-400 text-[11px]">MMSI: {execMmsi}</span>}
                  {execQty && (
                    <span className="bg-slate-800 text-amber-300 px-2 py-0.5 rounded text-[11px] font-bold border border-slate-700">
                      {Number(execQty).toLocaleString()} MT
                    </span>
                  )}
                  <span className="bg-slate-800 text-emerald-300 px-2 py-0.5 rounded text-[11px] font-bold border border-slate-700">
                    {safeText(laytimeClause || dossier?.laytime_clause || 'SSHEX')}
                  </span>
                  <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded ${
                    dossier?.status === 'AGREED' ? 'bg-emerald-900 text-emerald-200 border border-emerald-700' :
                    dossier?.status === 'SUBMITTED' ? 'bg-blue-900 text-blue-200 border border-blue-700' :
                    'bg-amber-900 text-amber-200 border border-amber-700'
                  }`}>
                    {dossier?.status || 'OPEN'}
                  </span>
                </div>
              </div>

              {/* Botón directo Exportar Laytime PDF */}
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handlePrintStatement}
                  className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-300 font-bold text-xs transition cursor-pointer shadow-xs flex items-center gap-1.5"
                  title={tPortal('Exportar Laytime PDF', lang)}
                >
                  <span>🖨️</span>
                  <span>{tPortal('Exportar Laytime PDF', lang)}</span>
                </button>
              </div>
            </div>

            {/* Barra compacta de los 4 KPIs de plancha + Importe USD */}
            <div className="mt-2.5 pt-2.5 border-t border-slate-800 grid grid-cols-2 sm:grid-cols-5 gap-2 items-center text-xs">
              <div className="bg-slate-800/80 px-2.5 py-1.5 rounded border border-slate-700/60">
                <span className="block text-[10px] uppercase font-bold text-slate-400">{tPortal('Tiempo Permitido', lang)}</span>
                <span className="font-mono font-bold text-white text-sm">{formatHoursToDHM(calculation.allowedHours)}</span>
              </div>
              <div className="bg-slate-800/80 px-2.5 py-1.5 rounded border border-slate-700/60">
                <span className="block text-[10px] uppercase font-bold text-slate-400">{tPortal('Tiempo Usado', lang)}</span>
                <span className="font-mono font-bold text-white text-sm">{formatHoursToDHM(calculation.usedHours)}</span>
              </div>
              <div className="bg-slate-800/80 px-2.5 py-1.5 rounded border border-slate-700/60">
                <span className="block text-[10px] uppercase font-bold text-slate-400">{tPortal('Tiempo Excluido', lang)}</span>
                <span className="font-mono font-bold text-white text-sm">{formatHoursToDHM(calculation.excludedHours)}</span>
              </div>
              <div className="bg-slate-800/80 px-2.5 py-1.5 rounded border border-slate-700/60">
                <span className="block text-[10px] uppercase font-bold text-slate-400">{tPortal('Saldo Final', lang)}</span>
                <span className={`font-mono font-bold text-sm ${calculation.netDiffHours > 0 ? 'text-rose-700' : calculation.netDiffHours < 0 ? 'text-emerald-700' : 'text-slate-700'}`}>
                  {formatHoursToDHM(calculation.netDiffHours)}
                </span>
              </div>
              <div className={`col-span-2 sm:col-span-1 px-2.5 py-1.5 rounded border ${
                isDem ? 'bg-rose-950/80 border-rose-700/80 text-rose-200' :
                isDesp ? 'bg-emerald-950/80 border-emerald-700/80 text-emerald-200' :
                'bg-slate-800/80 border-slate-700/60 text-slate-300'
              }`}>
                <span className="block text-[10px] uppercase font-bold opacity-80">
                  {isDem ? 'Demurrage USD' : isDesp ? 'Despatch USD' : 'Saldo USD'}
                </span>
                <span className="font-mono font-black text-sm">
                  {isDem ? `-$${calculation.amountUsd.toLocaleString()}` : isDesp ? `+$${calculation.amountUsd.toLocaleString()}` : '$0.00'}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Tab Navigation */}
        <div className="flex border-b border-slate-200 bg-slate-100 px-6 gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('terms')}
            className={`py-3 px-4 text-xs font-black border-b-2 cursor-pointer transition flex items-center gap-2 ${
              activeTab === 'terms'
                ? 'border-blue-600 text-blue-700 bg-white rounded-t-lg'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>📜</span>
            <span>{tPortal('1. NOR & Términos C/P', lang)}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('sof')}
            className={`py-3 px-4 text-xs font-black border-b-2 cursor-pointer transition flex items-center gap-2 ${
              activeTab === 'sof'
                ? 'border-blue-600 text-blue-700 bg-white rounded-t-lg'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>⏱️</span>
            <span>{tPortal('2. Statement of Facts (SOF)', lang)}</span>
            <span className="text-[10px] px-1.5 py-0.2 bg-slate-200 rounded-full font-bold">
              {events.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('statement')}
            className={`py-3 px-4 text-xs font-black border-b-2 cursor-pointer transition flex items-center gap-2 ${
              activeTab === 'statement'
                ? 'border-blue-600 text-blue-700 bg-white rounded-t-lg'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>📊</span>
            <span>{tPortal('3. Liquidación Laytime', lang)}</span>
            {isDem && <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse"></span>}
            {isDesp && <span className="w-2 h-2 rounded-full bg-emerald-500"></span>}
          </button>
        </div>

        {/* Feedback Alert */}
        {feedback && (
          <div className={`px-6 py-2 text-xs font-bold flex items-center justify-between shrink-0 ${
            feedback.type === 'success' ? 'bg-emerald-50 text-emerald-800 border-b border-emerald-200' : 'bg-rose-50 text-rose-800 border-b border-rose-200'
          }`}>
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer text-slate-400 hover:text-slate-700">✕</button>
          </div>
        )}

        {/* Body Content (scrollable) */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">

          {/* TAB 1: NOR & Términos C/P */}
          {activeTab === 'terms' && (
            <form onSubmit={handleSaveTerms} className="space-y-6">
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-4">
                <h3 className="text-xs font-black uppercase text-slate-900 flex items-center gap-2">
                  <span>⚓</span>
                  <span>{tPortal('Notice of Readiness (NOR) en Puerto', lang)} ({portSide})</span>
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {tPortal('NOR Tendered / Entregada', lang)}
                    </label>
                    <input
                      type="datetime-local"
                      value={norTenderedAt}
                      onChange={(e) => setNorTenderedAt(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {tPortal('NOR Accepted / Aceptada', lang)}
                    </label>
                    <input
                      type="datetime-local"
                      value={norAcceptedAt}
                      onChange={(e) => setNorAcceptedAt(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {tPortal('Turn Time (Horas pre-plancha)', lang)}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={turnTimeHours}
                      onChange={(e) => setTurnTimeHours(e.target.value)}
                      placeholder="6"
                      className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                    />
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-4">
                <h3 className="text-xs font-black uppercase text-slate-900 flex items-center gap-2">
                  <span>📐</span>
                  <span>{tPortal('Parámetros de Plancha (Charter Party Terms)', lang)}</span>
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {tPortal('Cantidad Carga (MT)', lang)}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={cargoQtyMt}
                      onChange={(e) => setCargoQtyMt(e.target.value)}
                      placeholder="50000"
                      className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {tPortal('Ritmo Carga/Descarga (MT/Día)', lang)}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={rateMtDay}
                      onChange={(e) => setRateMtDay(e.target.value)}
                      placeholder="10000"
                      className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {tPortal('Horas Permitidas (Override)', lang)}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={allowedHoursOverride}
                      onChange={(e) => setAllowedHoursOverride(e.target.value)}
                      placeholder={tPortal('Opcional (fija horas)', lang)}
                      className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {tPortal('Cláusula de Plancha', lang)}
                    </label>
                    <select
                      value={laytimeClause}
                      onChange={(e) => setLaytimeClause(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800 font-bold"
                    >
                      <option value="SSHEX">SSHEX (Saturdays, Sundays, Holidays Excluded)</option>
                      <option value="SHINC">SHINC (Sundays, Holidays Included)</option>
                      <option value="SHEX">SHEX (Sundays, Holidays Excluded)</option>
                      <option value="FHEX">FHEX (Fridays, Holidays Excluded)</option>
                      <option value="FHINC">FHINC (Fridays, Holidays Included)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {tPortal('Tarifa Demurrage ($ USD/Día)', lang)}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={demurrageRateDay}
                      onChange={(e) => setDemurrageRateDay(e.target.value)}
                      placeholder="5000"
                      className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800 font-bold text-rose-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {tPortal('Tarifa Despatch ($ USD/Día)', lang)}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={despatchRateDay}
                      onChange={(e) => setDespatchRateDay(e.target.value)}
                      placeholder="2500"
                      className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800 font-bold text-emerald-700"
                    />
                  </div>
                </div>

                <div className="pt-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={onceOnDemurrage}
                      onChange={(e) => setOnceOnDemurrage(e.target.checked)}
                      className="w-4 h-4 rounded text-blue-600"
                    />
                    <span className="text-xs font-bold text-slate-800">
                      {tPortal('Once on Demurrage, Always on Demurrage', lang)}
                    </span>
                    <span className="text-[10px] text-slate-500">
                      ({tPortal('Al vencer la plancha permitida, todo el tiempo posterior computa al 100%', lang)})
                    </span>
                  </label>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                    {tPortal('Notas Adicionales / Cláusulas Particulares', lang)}
                  </label>
                  <textarea
                    rows={2}
                    value={termsNotes}
                    onChange={(e) => setTermsNotes(e.target.value)}
                    placeholder={tPortal('Observaciones del Charter Party...', lang)}
                    className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                  />
                </div>
              </div>

              <div className="flex justify-between items-center pt-2">
                <div className="text-xs text-slate-500">
                  {calculation.allowedHours > 0 && (
                    <span>
                      {tPortal('Plancha total permitida calculada', lang)}: <strong>{formatHoursToDHM(calculation.allowedHours)}</strong> ({calculation.allowedHours}h)
                    </span>
                  )}
                </div>
                <button
                  type="submit"
                  disabled={saving}
                  className="pf-cta-blue px-5 py-2 rounded-lg text-xs font-black shadow-xs transition cursor-pointer flex items-center gap-2 disabled:opacity-60"
                >
                  <span>{saving ? tPortal('Guardando...', lang) : tPortal('Guardar Términos & NOR', lang)}</span>
                  <i className="fa-solid fa-floppy-disk text-[11px]"></i>
                </button>
              </div>
            </form>
          )}

          {/* TAB 2: Statement of Facts (SOF) */}
          {activeTab === 'sof' && (
            <div className="space-y-6">
              {/* Add SOF Event Form */}
              <form onSubmit={handleAddEvent} className="p-4 rounded-xl border border-blue-200 bg-blue-50/50 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-black uppercase text-blue-900 flex items-center gap-2">
                    <span>⚡</span>
                    <span>{tPortal('Añadir Evento al Statement of Facts', lang)}</span>
                  </h3>
                  <span className="text-[10px] font-bold text-blue-700 bg-blue-100 px-2 py-0.5 rounded">
                    {portSide} · {dossier?.port_name || portSide}
                  </span>
                </div>

                {/* Quick Presets */}
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1.5">
                    {tPortal('Presets Rápidos de Operación', lang)}:
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {SOF_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyPreset(p)}
                        className={`px-2.5 py-1.5 rounded text-[11px] font-bold border transition text-left cursor-pointer flex items-center justify-between ${
                          sofEventType === p.eventType
                            ? 'pf-cta-blue shadow-2xs'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        <span className="truncate">{tPortal(p.labelKey, lang)}</span>
                        <span className={`text-[9px] px-1 py-0.2 rounded font-mono ${
                          sofEventType === p.eventType ? 'bg-blue-800 text-white' : 'bg-slate-100 text-slate-600'
                        }`}>
                          {p.factor * 100}%
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="md:col-span-2">
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {tPortal('Descripción / Rótulo del Evento', lang)}
                    </label>
                    <input
                      type="text"
                      value={sofLabel}
                      onChange={(e) => setSofLabel(e.target.value)}
                      placeholder={tPortal('ej. Inicio de carga bodega 1, Lluvia intensa...', lang)}
                      className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {tPortal('Factor de Cómputo', lang)}
                    </label>
                    <select
                      value={sofCountFactor}
                      onChange={(e) => setSofCountFactor(Number(e.target.value))}
                      className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800 font-bold"
                    >
                      <option value="1">100% ({tPortal('Computa Plancha Completa', lang)})</option>
                      <option value="0.5">50% ({tPortal('Media Plancha / Operación Parcial', lang)})</option>
                      <option value="0">0% ({tPortal('Excluido de Plancha / Stop', lang)})</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {tPortal('Fecha & Hora Inicio', lang)}
                    </label>
                    <input
                      type="datetime-local"
                      value={sofStartAt}
                      onChange={(e) => setSofStartAt(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                      {tPortal('Fecha & Hora Fin (o hito puntual)', lang)}
                    </label>
                    <input
                      type="datetime-local"
                      value={sofEndAt}
                      onChange={(e) => setSofEndAt(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 uppercase mb-1">
                    {tPortal('Observaciones / Log del Capitán o Agente', lang)}
                  </label>
                  <input
                    type="text"
                    value={sofRemarks}
                    onChange={(e) => setSofRemarks(e.target.value)}
                    placeholder={tPortal('Causa de parada, escotillas cerradas, etc.', lang)}
                    className="w-full p-2 border border-slate-300 rounded bg-white text-xs text-slate-800"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="pf-cta-emerald px-4 py-2 rounded-lg text-xs font-black shadow-xs transition cursor-pointer flex items-center gap-2 disabled:opacity-60"
                  >
                    <span>{saving ? tPortal('Añadiendo...', lang) : tPortal('Registrar en SOF', lang)}</span>
                    <i className="fa-solid fa-plus text-[11px]"></i>
                  </button>
                </div>
              </form>

              {/* Chronological SOF Table */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-black uppercase text-slate-900 flex items-center gap-2">
                    <span>📑</span>
                    <span>{tPortal('Eventos Registrados en SOF', lang)} ({events.length})</span>
                  </h3>
                </div>

                {events.length === 0 ? (
                  <div className="text-center p-8 bg-slate-50 border border-slate-200 rounded-xl text-slate-500 text-xs">
                    {tPortal('No hay eventos registrados en este SOF todavía. Utilice el formulario superior para añadir hitos e intervalos.', lang)}
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-xl shadow-2xs">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-100 text-slate-600 uppercase font-bold text-[10px] border-b border-slate-200">
                        <tr>
                          <th className="p-2.5">#</th>
                          <th className="p-2.5">{tPortal('Evento / Hito', lang)}</th>
                          <th className="p-2.5">{tPortal('Inicio', lang)}</th>
                          <th className="p-2.5">{tPortal('Fin', lang)}</th>
                          <th className="p-2.5 text-right">{tPortal('Duración', lang)}</th>
                          <th className="p-2.5 text-right">%</th>
                          <th className="p-2.5 text-right">{tPortal('Cómputo', lang)}</th>
                          <th className="p-2.5 text-right">{tPortal('Acción', lang)}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(calculation.breakdown || []).map((b, idx) => (
                          <tr key={b.id || idx} className="hover:bg-slate-50 transition">
                            <td className="p-2.5 font-mono text-slate-400">{idx + 1}</td>
                            <td className="p-2.5">
                              <div className="font-bold text-slate-900">{b.label}</div>
                              {b.remarks && <div className="text-[10px] text-slate-500">{b.remarks}</div>}
                            </td>
                            <td className="p-2.5 font-mono text-[11px] text-slate-700">
                              {b.start_at ? new Date(b.start_at).toLocaleString() : '-'}
                            </td>
                            <td className="p-2.5 font-mono text-[11px] text-slate-700">
                              {b.end_at ? new Date(b.end_at).toLocaleString() : '-'}
                            </td>
                            <td className="p-2.5 text-right font-mono font-bold text-slate-800">
                              {b.durationHours}h
                            </td>
                            <td className="p-2.5 text-right font-mono">
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                b.count_factor === 1 ? 'bg-emerald-100 text-emerald-800' :
                                b.count_factor === 0 ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                              }`}>
                                {Math.round(b.count_factor * 100)}%
                              </span>
                            </td>
                            <td className="p-2.5 text-right font-mono font-black text-slate-900">
                              {b.countedHours}h
                            </td>
                            <td className="p-2.5 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteEvent(b.id)}
                                className="text-rose-600 hover:text-rose-800 font-bold text-xs p-1 cursor-pointer"
                                title={tPortal('Eliminar Evento', lang)}
                              >
                                ✕
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: Liquidación Laytime */}
          {activeTab === 'statement' && (
            <div className="space-y-6">
              {/* 4 KPI Cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">
                    {tPortal('Tiempo Permitido', lang)}
                  </div>
                  <div className="text-base font-black text-slate-900">
                    {formatHoursToDHM(calculation.allowedHours)}
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                    {calculation.allowedHours} hrs
                  </div>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">
                    {tPortal('Tiempo Usado', lang)}
                  </div>
                  <div className="text-base font-black text-blue-700">
                    {formatHoursToDHM(calculation.usedHours)}
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                    {calculation.usedHours} hrs
                  </div>
                </div>

                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                  <div className="text-[10px] font-bold uppercase text-slate-500 mb-1">
                    {tPortal('Tiempo Excluido', lang)}
                  </div>
                  <div className="text-base font-black text-amber-700">
                    {formatHoursToDHM(calculation.excludedHours)}
                  </div>
                  <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                    {calculation.excludedHours} hrs
                  </div>
                </div>

                <div className={`p-3.5 rounded-xl border ${
                  isDem ? 'bg-rose-50 border-rose-200 text-rose-900' :
                  isDesp ? 'bg-emerald-50 border-emerald-200 text-emerald-900' :
                  'bg-slate-50 border-slate-200 text-slate-900'
                }`}>
                  <div className="text-[10px] font-bold uppercase mb-1 opacity-80">
                    {tPortal('Saldo Final', lang)}
                  </div>
                  <div className="text-base font-black">
                    {formatHoursToDHM(calculation.netDiffHours)}
                  </div>
                  <div className="text-[10px] font-mono mt-0.5 opacity-70">
                    {calculation.netDiffHours > 0 ? `+${calculation.netDiffHours}` : calculation.netDiffHours} hrs
                  </div>
                </div>
              </div>

              {/* Settlement Banner */}
              <div className={`p-5 rounded-xl border flex flex-col md:flex-row items-center justify-between gap-4 ${
                isDem ? 'bg-rose-50 border-rose-300 text-rose-900' :
                isDesp ? 'bg-emerald-50 border-emerald-300 text-emerald-900' :
                'bg-slate-100 border-slate-300 text-slate-800'
              }`}>
                <div className="flex items-center gap-3">
                  <span className="text-3xl">{isDem ? '⚠️' : isDesp ? '🎉' : '⚖️'}</span>
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wide">
                      {isDem ? tPortal('Liquidación Demurrage a favor del Armador', lang) :
                       isDesp ? tPortal('Liquidación Despatch a favor del Fletador', lang) :
                       tPortal('Plancha Equilibrada (Even)', lang)}
                    </div>
                    <div className="text-2xl font-black">
                      ${calculation.amountUsd.toLocaleString()} USD
                    </div>
                    <div className="text-[11px] opacity-80">
                      {calculation.daysDecimal} {tPortal('días computables', lang)} @ ${calculation.dailyRateApplied.toLocaleString()} USD/{tPortal('día', lang)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrintStatement}
                    className="pf-cta-slate px-4 py-2.5 rounded-lg text-xs font-black shadow-xs transition cursor-pointer flex items-center gap-2"
                  >
                    <span>{tPortal('Imprimir Laytime Statement', lang)}</span>
                    <i className="fa-solid fa-print text-[11px]"></i>
                  </button>
                </div>
              </div>

              {/* Status Workflow Buttons */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between">
                <div>
                  <h4 className="text-xs font-black uppercase text-slate-700">
                    {tPortal('Estado del Expediente Post-Fixture', lang)}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    {tPortal('Comparta el cálculo y acuerde la liquidación final entre partes.', lang)}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleUpdateStatus('OPEN')}
                    className={`px-3 py-1.5 rounded text-xs font-bold border transition cursor-pointer ${
                      dossier?.status === 'OPEN' ? 'pf-cta-slate' : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {tPortal('Borrador (Open)', lang)}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpdateStatus('SUBMITTED')}
                    className={`px-3 py-1.5 rounded text-xs font-bold border transition cursor-pointer ${
                      dossier?.status === 'SUBMITTED' ? 'pf-cta-blue' : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {tPortal('Enviado a Partes (Submitted)', lang)}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUpdateStatus('AGREED')}
                    className={`px-3 py-1.5 rounded text-xs font-bold border transition cursor-pointer ${
                      dossier?.status === 'AGREED' ? 'pf-cta-emerald' : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {tPortal('Conforme / Liquidado (Agreed)', lang)}
                  </button>
                </div>
              </div>

              {/* Detailed Breakdown Table */}
              <div className="space-y-3">
                <h3 className="text-xs font-black uppercase text-slate-900 flex items-center gap-2">
                  <span>📊</span>
                  <span>{tPortal('Desglose Cronológico de Plancha Acumulada', lang)}</span>
                </h3>

                <div className="overflow-x-auto border border-slate-200 rounded-xl shadow-2xs">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-100 text-slate-600 uppercase font-bold text-[10px] border-b border-slate-200">
                      <tr>
                        <th className="p-2.5">#</th>
                        <th className="p-2.5">{tPortal('Descripción / Evento SOF', lang)}</th>
                        <th className="p-2.5">{tPortal('Inicio', lang)}</th>
                        <th className="p-2.5">{tPortal('Fin', lang)}</th>
                        <th className="p-2.5 text-right">{tPortal('Bruto', lang)}</th>
                        <th className="p-2.5 text-right">%</th>
                        <th className="p-2.5 text-right">{tPortal('Computable', lang)}</th>
                        <th className="p-2.5 text-right">{tPortal('Acumulado', lang)}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(calculation.breakdown || []).map((b, idx) => (
                        <tr key={b.id || idx} className="hover:bg-slate-50 transition">
                          <td className="p-2.5 font-mono text-slate-400">{idx + 1}</td>
                          <td className="p-2.5 font-bold text-slate-900">{b.label}</td>
                          <td className="p-2.5 font-mono text-[11px] text-slate-700">
                            {b.start_at ? new Date(b.start_at).toLocaleString() : '-'}
                          </td>
                          <td className="p-2.5 font-mono text-[11px] text-slate-700">
                            {b.end_at ? new Date(b.end_at).toLocaleString() : '-'}
                          </td>
                          <td className="p-2.5 text-right font-mono font-bold text-slate-800">
                            {b.durationHours}h
                          </td>
                          <td className="p-2.5 text-right font-mono">
                            {Math.round(b.count_factor * 100)}%
                          </td>
                          <td className="p-2.5 text-right font-mono font-black text-slate-900">
                            {b.countedHours}h
                          </td>
                          <td className="p-2.5 text-right font-mono font-bold text-slate-700">
                            {b.accumulatedUsedHours}h
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>,
    document.body
  );
}

export default function PostFixtureLaytimeDrawer(props) {
  if (!props?.isOpen) return null;
  return (
    <PostFixtureErrorBoundary onClose={props.onClose}>
      <PostFixtureLaytimeDrawerContent {...props} />
    </PostFixtureErrorBoundary>
  );
}

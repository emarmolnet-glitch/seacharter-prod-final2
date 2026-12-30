import React, { useState, useEffect, useSyncExternalStore } from 'react';
import StatementOfFactsEditor from './StatementOfFactsEditor.jsx';
import { trackingStore } from '../stores/tracking-store.js';

const phaseLabels = {
  APPROACHING_POL: 'Aproximación a puerto de carga',
  AT_POL: 'En puerto de carga',
  LOADING: 'En carga',
  IN_TRANSIT: 'En tránsito',
  AT_POD: 'En puerto de descarga',
  DISCHARGING: 'En descarga',
  COMPLETED: 'Completado'
};

function LoadingLine({ className = '' }) {
  return <span className={`block animate-pulse rounded bg-slate-200 ${className}`} aria-hidden="true" />;
}

function finiteNumber(value, fallback = 0) {
  if (value === null || value === undefined || value === '') return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function formatNumber(value, locale = 'en-US', options = {}) {
  return finiteNumber(value).toLocaleString(locale, options);
}

function displayText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function formatAlertDate(value) {
  const date = new Date(value || '');
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
}

function DashboardLoading() {
  return (
    <div className="min-h-full w-full bg-[#0B3040] p-4 text-slate-100" aria-busy="true" aria-label="Cargando Dashboard Ejecutivo">
      <div className="max-w-7xl mx-auto space-y-3">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <LoadingLine className="h-3 w-48" />
          <LoadingLine className="mt-2 h-7 w-80 max-w-full" />
          <LoadingLine className="mt-2 h-3.5 w-[34rem] max-w-full" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((item) => (
            <div key={item} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <LoadingLine className="h-2.5 w-24" />
              <LoadingLine className="mt-2 h-6 w-32" />
              <LoadingLine className="mt-2 h-2.5 w-20" />
            </div>
          ))}
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <LoadingLine className="h-4 w-64 max-w-full" />
          <LoadingLine className="mt-3 h-16 w-full" />
        </div>
      </div>
    </div>
  );
}

export default function DashboardExecutive({ contractData }) {
  const operationalMetrics = useSyncExternalStore(
    trackingStore.subscribe,
    () => trackingStore.getState().operationalMetrics,
    () => trackingStore.getState().operationalMetrics
  );
  const selectedVessel = contractData?.selectedVessel || null;
  const rawVoyage = contractData?.voyage || null;
  const isLoading = Boolean(contractData?.isLoading);
  const loadError = contractData?.loadError || '';
  const [sofEvents, setSofEvents] = useState([]);

  // Initial fallback from sessionStorage if available
  let sessionContract = null;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = sessionStorage.getItem('seacharter:active-tracking-contract');
      if (raw) sessionContract = JSON.parse(raw);
    }
  } catch (_) {}

  // Formulario editable para parámetros operativos clave en vivo
  const [operationalForm, setOperationalForm] = useState({
    pol: rawVoyage?.loadPort || contractData?.pol?.name || contractData?.contract?.polName || contractData?.contract?.pol?.name || selectedVessel?.loadPort || selectedVessel?.pol || sessionContract?.contract?.polName || sessionContract?.contract?.pol?.name || '',
    pod: rawVoyage?.dischargePort || contractData?.pod?.name || contractData?.contract?.podName || contractData?.contract?.pod?.name || selectedVessel?.dischargePort || selectedVessel?.pod || sessionContract?.contract?.podName || sessionContract?.contract?.pod?.name || '',
    laydaysStartAt: rawVoyage?.laydaysStartAt ? String(rawVoyage.laydaysStartAt).slice(0, 10) : (sessionContract?.contract?.laydaysStartAt ? String(sessionContract.contract.laydaysStartAt).slice(0, 10) : ''),
    cancellingAt: rawVoyage?.cancellingAt ? String(rawVoyage.cancellingAt).slice(0, 10) : (sessionContract?.contract?.cancellingAt ? String(sessionContract.contract.cancellingAt).slice(0, 10) : ''),
    cargoQty: rawVoyage?.cargoQty != null ? String(rawVoyage.cargoQty) : (contractData?.cargo?.quantity ? String(contractData.cargo.quantity).replace(/[^\d.]/g, '') : (contractData?.contract?.cargoQuantityMt != null ? String(contractData.contract.cargoQuantityMt) : (contractData?.contract?.cargoQtyMt != null ? String(contractData.contract.cargoQtyMt) : (selectedVessel?.cargoQty != null ? String(selectedVessel.cargoQty) : (sessionContract?.contract?.cargoQuantityMt != null ? String(sessionContract.contract.cargoQuantityMt) : ''))))),
    cargoType: rawVoyage?.cargoType || contractData?.cargo?.description || contractData?.contract?.cargoName || contractData?.contract?.cargoType || selectedVessel?.cargoType || sessionContract?.contract?.cargoName || 'Granel / General Cargo',
    loadingRateMtDay: rawVoyage?.loadingRateMtDay != null ? String(rawVoyage.loadingRateMtDay) : '',
    dischargeRateMtDay: rawVoyage?.dischargeRateMtDay != null ? String(rawVoyage.dischargeRateMtDay) : '',
    demurrageUsd: rawVoyage?.demurrageUsd != null ? String(rawVoyage.demurrageUsd) : (contractData?.laytime?.demurrageRateUSD != null ? String(contractData.laytime.demurrageRateUSD) : ''),
  });

  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [saveErrorMsg, setSaveErrorMsg] = useState('');

  // Sincronizar campos cuando cambien los datos de viaje recibidos desde Neon o contractData
  useEffect(() => {
    if (rawVoyage || contractData) {
      setOperationalForm((prev) => ({
        pol: prev.pol || rawVoyage?.loadPort || contractData?.pol?.name || contractData?.contract?.polName || contractData?.contract?.pol?.name || selectedVessel?.loadPort || selectedVessel?.pol || '',
        pod: prev.pod || rawVoyage?.dischargePort || contractData?.pod?.name || contractData?.contract?.podName || contractData?.contract?.pod?.name || selectedVessel?.dischargePort || selectedVessel?.pod || '',
        laydaysStartAt: prev.laydaysStartAt || (rawVoyage?.laydaysStartAt ? String(rawVoyage.laydaysStartAt).slice(0, 10) : ''),
        cancellingAt: prev.cancellingAt || (rawVoyage?.cancellingAt ? String(rawVoyage.cancellingAt).slice(0, 10) : ''),
        cargoQty: prev.cargoQty !== '' ? prev.cargoQty : (rawVoyage?.cargoQty != null ? String(rawVoyage.cargoQty) : (contractData?.cargo?.quantity ? String(contractData.cargo.quantity).replace(/[^\d.]/g, '') : (contractData?.contract?.cargoQuantityMt != null ? String(contractData.contract.cargoQuantityMt) : (contractData?.contract?.cargoQtyMt != null ? String(contractData.contract.cargoQtyMt) : (selectedVessel?.cargoQty != null ? String(selectedVessel.cargoQty) : ''))))),
        cargoType: prev.cargoType && prev.cargoType !== 'Granel / General Cargo' ? prev.cargoType : (rawVoyage?.cargoType || contractData?.cargo?.description || contractData?.contract?.cargoName || contractData?.contract?.cargoType || selectedVessel?.cargoType || 'Granel / General Cargo'),
        loadingRateMtDay: prev.loadingRateMtDay !== '' ? prev.loadingRateMtDay : (rawVoyage?.loadingRateMtDay != null ? String(rawVoyage.loadingRateMtDay) : ''),
        dischargeRateMtDay: prev.dischargeRateMtDay !== '' ? prev.dischargeRateMtDay : (rawVoyage?.dischargeRateMtDay != null ? String(rawVoyage.dischargeRateMtDay) : ''),
        demurrageUsd: prev.demurrageUsd !== '' ? prev.demurrageUsd : (rawVoyage?.demurrageUsd != null ? String(rawVoyage.demurrageUsd) : ''),
      }));
    }
  }, [rawVoyage?.reference, rawVoyage?.imo, rawVoyage?.updatedAt, contractData?.reference, contractData?.pol?.name, contractData?.pod?.name]);

  // Escuchar evento personalizado de hidratación de contrato
  useEffect(() => {
    const handleContractEvent = (e) => {
      const payload = e?.detail?.contract || e?.detail;
      if (payload) {
        setOperationalForm((prev) => ({
          ...prev,
          pol: prev.pol || payload.polName || payload.pol?.name || payload.loadPort || '',
          pod: prev.pod || payload.podName || payload.pod?.name || payload.dischargePort || '',
          cargoQty: prev.cargoQty !== '' ? prev.cargoQty : (payload.cargoQuantityMt != null ? String(payload.cargoQuantityMt) : (payload.cargoQty != null ? String(payload.cargoQty) : '')),
          cargoType: prev.cargoType && prev.cargoType !== 'Granel / General Cargo' ? prev.cargoType : (payload.cargoName || payload.cargoType || 'Granel / General Cargo'),
        }));
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('seacharter:load-tracking-contract', handleContractEvent);
      return () => window.removeEventListener('seacharter:load-tracking-contract', handleContractEvent);
    }
  }, []);

  if (isLoading) return <DashboardLoading />;

  // Eliminación de bloqueo: SOLO se muestra pantalla vacía si NO hay viaje ni buque seleccionado
  if (!rawVoyage && !selectedVessel) {
    return (
      <div className="flex min-h-full w-full items-center justify-center bg-[#0B3040] p-4 text-slate-100">
        <div className="w-full max-w-xl rounded-xl border border-slate-200 bg-white p-6 text-center text-slate-900 shadow-lg">
          <h1 className="text-base font-bold">Sin viaje activo</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">El Dashboard Ejecutivo permanece vacío hasta que Neon devuelva un viaje válido o selecciones un buque.</p>
          {loadError && <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">{loadError}</p>}
        </div>
      </div>
    );
  }

  // Objeto de viaje activo (recuperado de Neon o inicializado a partir del buque nominado)
  const voyageData = rawVoyage || {
    reference: `OP-${selectedVessel?.imo || selectedVessel?.imoNumber || 'ACTIVA'}`,
    vesselName: selectedVessel?.name || selectedVessel?.vesselName || '',
    imo: selectedVessel?.imo || selectedVessel?.imoNumber || '',
    mmsi: selectedVessel?.mmsi || '',
    vesselType: selectedVessel?.vesselType || 'Bulk Carrier',
    dwt: selectedVessel?.dwt || null,
    cargoType: operationalForm.cargoType || 'Granel / General Cargo',
    cargoQty: operationalForm.cargoQty ? Number(operationalForm.cargoQty) : null,
    loadPort: operationalForm.pol || '',
    dischargePort: operationalForm.pod || '',
    operationalPhase: 'APPROACHING_POL',
    operationalPhaseLabel: 'Aproximación a puerto de carga',
    routeProgressPct: 0,
    laydaysStartAt: operationalForm.laydaysStartAt || null,
    cancellingAt: operationalForm.cancellingAt || null,
    loadingRateMtDay: operationalForm.loadingRateMtDay ? Number(operationalForm.loadingRateMtDay) : null,
    dischargeRateMtDay: operationalForm.dischargeRateMtDay ? Number(operationalForm.dischargeRateMtDay) : null,
    demurrageUsd: operationalForm.demurrageUsd ? Number(operationalForm.demurrageUsd) : null,
    live: {
      aisUpdatedAt: selectedVessel?.lastSeenAt || null,
      latitude: selectedVessel?.latitude,
      longitude: selectedVessel?.longitude,
      speedKnots: selectedVessel?.speed,
    },
    alerts: [],
  };

  const baseSystemAlerts = Array.isArray(voyageData?.alerts) ? voyageData.alerts : [];

  // Cálculos de Laytime y Exposición Financiera
  const laytime = contractData?.laytime || {};
  const cargoQuantity = Number(operationalForm.cargoQty) || Number(voyageData?.cargoQty) || 0;
  const loadingRate = Number(operationalForm.loadingRateMtDay) || Number(voyageData?.loadingRateMtDay) || 10000;
  const calculatedAllowedHours = cargoQuantity > 0 && loadingRate > 0 ? (cargoQuantity / loadingRate) * 24 : 0;
  const allowedHours = finiteNumber(laytime?.allowedHours) > 0 ? finiteNumber(laytime?.allowedHours) : calculatedAllowedHours;
  const grossUsedHours = finiteNumber(laytime?.usedHours);
  const grossProjectedHours = finiteNumber(laytime?.projectedUsedHours, grossUsedHours);
  const inputDemurrage = Number(operationalForm.demurrageUsd);
  const demurrageRateUSD = Number.isFinite(inputDemurrage) && inputDemurrage > 0 ? inputDemurrage : finiteNumber(laytime?.demurrageRateUSD);
  const rawTerms = String(laytime.laytimeRule || laytime.terms || contractData?.laytimeRule || 'SHINC').toUpperCase();
  const terms = ['SHINC', 'SHEX', 'FHEX'].includes(rawTerms) ? rawTerms : 'SHINC';
  const deductedHours = sofEvents.reduce(
    (sum, event) => event?.status === 'DRAFT' ? sum : sum + finiteNumber(event?.durationHours),
    0
  );
  const netUsedHours = Math.max(0, grossUsedHours - deductedHours);
  const projectedUsedHours = Math.max(0, grossProjectedHours - deductedHours);
  const aggregateProjectedExtraHours = Math.max(0, projectedUsedHours - allowedHours);
  const baseProjectedExtraHours = Math.max(0, finiteNumber(laytime?.projectedExtraHours, aggregateProjectedExtraHours));
  const demurrageHours = Math.max(0, baseProjectedExtraHours - deductedHours);
  const balanceHours = demurrageHours > 0 ? -demurrageHours : allowedHours - projectedUsedHours;
  const baseProjectedDemurrageUSD = Math.max(0, finiteNumber(laytime?.projectedDemurrageUSD));
  const effectiveDemurrageRateUSD = baseProjectedExtraHours > 0 && baseProjectedDemurrageUSD > 0
    ? (baseProjectedDemurrageUSD * 24) / baseProjectedExtraHours
    : demurrageRateUSD;
  const estimatedDemurrageUSD = (demurrageHours / 24) * effectiveDemurrageRateUSD;
  const isDelayed = demurrageHours > 0;
  const vesselName = displayText(voyageData?.vesselName || selectedVessel?.name || selectedVessel?.vesselName);
  const vesselImo = displayText(voyageData?.imo || selectedVessel?.imo || selectedVessel?.imoNumber);
  const vesselMmsi = displayText(voyageData?.mmsi || selectedVessel?.mmsi);
  const vesselType = displayText(voyageData?.vesselType || selectedVessel?.vesselType || 'Bulk Carrier');
  const vesselDwt = voyageData?.dwt || selectedVessel?.dwt || null;
  const loadPort = displayText(operationalForm.pol || voyageData?.loadPort);
  const dischargePort = displayText(operationalForm.pod || voyageData?.dischargePort);
  const cargoType = displayText(operationalForm.cargoType || voyageData?.cargoType);
  const hasVesselData = Boolean(vesselName || vesselImo);
  const hasRouteData = Boolean(loadPort && dischargePort);
  const hasCargoData = Boolean(cargoType || Number.isFinite(Number(cargoQuantity)));
  const cargoQuantityLabel = cargoQuantity > 0
    ? `${formatNumber(cargoQuantity, 'es-ES', { maximumFractionDigits: 2 })} MT`
    : '—';
  const operationalPhase = voyageData?.operationalPhaseLabel || phaseLabels[voyageData?.operationalPhase] || voyageData?.operationalPhase || '—';
  const routeProgress = hasRouteData ? Math.min(100, Math.max(0, finiteNumber(voyageData?.routeProgressPct))) : 0;
  const remainingDistanceNm = finiteNumber(
    operationalMetrics?.totalDistanceNm,
    finiteNumber(voyageData?.live?.remainingDistanceNm, null)
  );
  const speedKnots = finiteNumber(
    operationalMetrics?.aisSpeedKnots,
    finiteNumber(voyageData?.live?.speedKnots, null)
  );
  const dynamicEta = remainingDistanceNm > 0 && speedKnots > 0
    ? new Date(Date.now() + (remainingDistanceNm / speedKnots) * 60 * 60 * 1000)
    : new Date(voyageData?.live?.dynamicEtaAt || '');
  const cancellingDate = operationalForm.cancellingAt ? new Date(operationalForm.cancellingAt) : new Date(voyageData?.cancellingAt || '');
  const hasDynamicEta = !Number.isNaN(dynamicEta.getTime());
  const hasCancellingDate = !Number.isNaN(cancellingDate.getTime());
  const cancellationRisk = hasDynamicEta && hasCancellingDate && dynamicEta.getTime() > cancellingDate.getTime();
  const contractStatus = cancellationRisk ? 'Riesgo de Cancelación' : isDelayed ? 'Riesgo Demora' : 'En Control';
  const contractualCardBorder = cancellationRisk ? 'border-l-rose-500' : isDelayed ? 'border-l-amber-500' : 'border-l-emerald-500';
  const contractualStatusText = cancellationRisk ? 'text-rose-700 font-bold' : isDelayed ? 'text-amber-700 font-bold' : 'text-emerald-700 font-bold';
  const projectedCompletionAt = laytime?.projectedCompletionAt;
  const predictiveAlert = cancellationRisk ? {
    id: 'predictive-cancelling-risk',
    level: 'critical',
    title: 'NOR Tardío · Riesgo de Cancelación',
    source: 'ETA matemática',
    message: `La ETA dinámica ${formatAlertDate(dynamicEta)} supera la fecha de cancelación ${formatAlertDate(cancellingDate)}.`,
    detectedAt: voyageData?.live?.aisUpdatedAt || new Date().toISOString()
  } : null;
  const systemAlerts = predictiveAlert ? [predictiveAlert, ...baseSystemAlerts] : baseSystemAlerts;

  const aisLat = selectedVessel?.latitude ?? voyageData?.live?.latitude ?? null;
  const aisLon = selectedVessel?.longitude ?? voyageData?.live?.longitude ?? null;
  const aisSpeed = speedKnots ?? selectedVessel?.speed ?? null;
  const aisLastSeen = voyageData?.live?.aisUpdatedAt || selectedVessel?.lastSeenAt || null;

  // Persistencia directa en Neon (upsert por IMO)
  const handleUpdateData = async (e) => {
    e?.preventDefault?.();
    const effectiveImo = voyageData?.imo || selectedVessel?.imo || selectedVessel?.imoNumber;
    if (!effectiveImo) {
      setSaveErrorMsg('No se detectó un número IMO de buque válido.');
      return;
    }

    setIsSaving(true);
    setSaveSuccessMsg('');
    setSaveErrorMsg('');

    try {
      const payload = {
        imo: effectiveImo,
        vesselName: voyageData?.vesselName || selectedVessel?.name || selectedVessel?.vesselName,
        mmsi: voyageData?.mmsi || selectedVessel?.mmsi,
        pol: operationalForm.pol,
        pod: operationalForm.pod,
        laydaysStartAt: operationalForm.laydaysStartAt ? new Date(operationalForm.laydaysStartAt).toISOString() : null,
        cancellingAt: operationalForm.cancellingAt ? new Date(operationalForm.cancellingAt).toISOString() : null,
        cargoQuantityMt: operationalForm.cargoQty ? Number(operationalForm.cargoQty) : 0,
        cargoName: operationalForm.cargoType || 'Granel / General Cargo',
        loadingRateMtDay: operationalForm.loadingRateMtDay ? Number(operationalForm.loadingRateMtDay) : null,
        dischargeRateMtDay: operationalForm.dischargeRateMtDay ? Number(operationalForm.dischargeRateMtDay) : null,
        demurrageUsd: operationalForm.demurrageUsd ? Number(operationalForm.demurrageUsd) : 0,
        aisLatitude: selectedVessel?.latitude ?? voyageData?.live?.latitude ?? null,
        aisLongitude: selectedVessel?.longitude ?? voyageData?.live?.longitude ?? null,
      };

      const res = await fetch('/api/v1/owner/voyage-active', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const result = await res.json().catch(() => ({}));
      if (!res.ok || !result.success) {
        throw new Error(result.error || 'Error al persistir operativa en Neon');
      }

      setSaveSuccessMsg(result.message || `Operativa actualizada en Neon con referencia ${result.reference}`);
      setTimeout(() => setSaveSuccessMsg(''), 5000);

      // Notificar al controlador de tracking para refrescar rutas y métricas globales
      if (typeof window !== 'undefined' && typeof window.notifyOperationalDataUpdated === 'function') {
        window.notifyOperationalDataUpdated(result.voyage, result.laytime);
      }
    } catch (err) {
      setSaveErrorMsg(err.message || 'Error al guardar los datos en Neon.');
      setTimeout(() => setSaveErrorMsg(''), 5000);
    } finally {
      setIsSaving(false);
    }
  };

  const handleInjectAlert = (alert) => {
    if (!alert?.draftEvent) return;
    const startTime = new Date(alert.draftEvent.startTime || '');
    const endTime = new Date(alert.draftEvent.endTime || '');
    const durationHours = Number.isFinite(startTime.getTime()) && Number.isFinite(endTime.getTime())
      ? Math.max(0, (endTime - startTime) / (1000 * 60 * 60))
      : 0;

    setSofEvents((currentEvents) => {
      const alreadyInjected = currentEvents.some((event) => event.sourceAlertId === alert.id);
      if (alreadyInjected) return currentEvents;

      return [
        ...currentEvents,
        {
          id: `auto-${alert.id}-${Date.now()}`,
          ...alert.draftEvent,
          detectedAt: alert.detectedAt,
          durationHours,
          status: 'DRAFT',
          isAutoGenerated: true,
          sourceAlertId: alert.id
        }
      ];
    });
  };

  return (
    <div className="min-h-full bg-[#0B3040] text-slate-100 p-4 pb-16 w-full print:h-auto print:min-h-full print:overflow-visible print:block print:bg-white print:p-0 print:pb-0 print:text-black print:[&_button]:hidden">
      <div className="max-w-7xl mx-auto space-y-3">

        {/* Cabecera Principal */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-3 text-slate-900 break-inside-avoid print:rounded-none print:border-slate-300 print:shadow-none print:text-black">
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              id="btn-executive-return-owner-mode"
              onClick={() => {
                if (typeof window !== 'undefined') {
                  if (typeof window.handleReturnToOwnerMode === 'function') {
                    window.handleReturnToOwnerMode();
                  } else {
                    if (typeof window.setGlobalViewMode === 'function') window.setGlobalViewMode('owner');
                    if (typeof window.closeTrackingLive === 'function') window.closeTrackingLive();
                    if (typeof window.switchTab === 'function') window.switchTab('OWNER');
                  }
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 hover:text-blue-700 text-xs font-bold transition shadow-xs cursor-pointer shrink-0 print:hidden"
              title="Volver al Modo Armador"
            >
              <span>← Volver al Modo Armador</span>
            </button>
            <div>
              <span className="text-xs font-semibold tracking-wider text-cyan-600 uppercase">Contrato Marítimo · Control Ejecutivo</span>
              <h1 className="text-lg font-bold text-slate-900 mt-0.5">Dashboard Ejecutivo & Laytime</h1>
              <p className="text-xs sm:text-sm text-slate-600 mt-0.5">Visión consolidada del viaje, la exposición contractual y los hitos de plancha.</p>
            </div>
          </div>
          <div className="flex items-stretch gap-2 print:block">
            <button
              type="button"
              onClick={() => window.print()}
              className="print:hidden inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-slate-800 shadow-sm transition hover:border-slate-400 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-cyan-500 focus:ring-offset-2 active:translate-y-px"
            >
              <span aria-hidden="true">📄</span>
              Exportar PDF
            </button>
            <div className="bg-slate-50 border border-slate-200 px-3.5 py-1.5 rounded-lg text-right print:border-slate-300 print:bg-white">
              <span className="block text-[10px] uppercase tracking-wider text-slate-500 print:text-slate-700">Referencia</span>
              {isLoading ? (
                <LoadingLine className="ml-auto mt-1 h-4 w-28" />
              ) : (
                <span className="text-xs sm:text-sm font-mono font-bold text-cyan-600 print:text-black">{voyageData?.reference || contractData?.reference || '—'}</span>
              )}
            </div>
          </div>
        </div>

        {/* Cabecera del Buque con Telemetría AIS en Tiempo Real y Panel de Edición en Vivo */}
        <section className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm text-slate-900 break-inside-avoid print:border-slate-300 print:shadow-none print:text-black">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-100 pb-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-300 flex items-center justify-center text-amber-600 text-lg shrink-0">
                🚢
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base sm:text-lg font-bold text-slate-900 uppercase">
                    {vesselName || 'Buque Nominado'}
                  </h2>
                  {vesselImo && (
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-xs font-mono font-bold">
                      IMO {vesselImo}
                    </span>
                  )}
                  {vesselMmsi && (
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-600 text-xs font-mono">
                      MMSI {vesselMmsi}
                    </span>
                  )}
                  <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    Telemetría AIS Activa
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {vesselType} · {vesselDwt ? `${formatNumber(vesselDwt)} MT DWT` : 'Capacidad asignada'} · Referencia Operativa: <span className="font-mono font-bold text-cyan-700">{voyageData?.reference || contractData?.reference || '—'}</span>
                </p>
              </div>
            </div>

            {/* Telemetría AIS en vivo */}
            <div className="flex flex-wrap items-center gap-4 text-xs bg-slate-50 p-2.5 rounded-lg border border-slate-200">
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Coordenadas AIS</span>
                <span className="font-mono font-bold text-slate-800">
                  {aisLat != null && aisLon != null ? `${formatNumber(aisLat, 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}°, ${formatNumber(aisLon, 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}°` : 'Señal GPS en curso'}
                </span>
              </div>
              <div className="h-6 w-px bg-slate-200 hidden sm:block"></div>
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Velocidad</span>
                <span className="font-mono font-bold text-cyan-700">
                  {aisSpeed != null ? `${formatNumber(aisSpeed, 'es-ES', { maximumFractionDigits: 1 })} kn` : '—'}
                </span>
              </div>
              <div className="h-6 w-px bg-slate-200 hidden sm:block"></div>
              <div>
                <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">Última Señal AIS</span>
                <span className="font-mono text-slate-600">
                  {aisLastSeen ? formatAlertDate(aisLastSeen) : 'Recibida'}
                </span>
              </div>
            </div>
          </div>

          {/* Panel de Edición Operativa en Vivo */}
          <form onSubmit={handleUpdateData} className="mt-3.5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <span>⚙️</span>
                  <span>Parámetros Operativos del Viaje (Edición en Vivo)</span>
                </h3>
                <p className="text-[11px] text-slate-500">
                  Ajusta los términos operativos y guarda directamente en Neon (upsert por IMO) para recalcular Laytime y alertas.
                </p>
              </div>
              <button
                type="submit"
                disabled={isSaving}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 active:bg-amber-800 px-4 py-2 text-xs font-bold text-white shadow-sm transition cursor-pointer disabled:opacity-50"
              >
                {isSaving ? (
                  <>
                    <span className="animate-spin text-sm">⏳</span>
                    <span>Guardando en Neon…</span>
                  </>
                ) : (
                  <>
                    <span>💾</span>
                    <span>Actualizar datos</span>
                  </>
                )}
              </button>
            </div>

            {/* Notification messages */}
            {saveSuccessMsg && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 flex items-center gap-2">
                <span>✓</span>
                <span>{saveSuccessMsg}</span>
              </div>
            )}
            {saveErrorMsg && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800 flex items-center gap-2">
                <span>⚠️</span>
                <span>{saveErrorMsg}</span>
              </div>
            )}

            {/* Grid de Inputs Operativos */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-9 gap-2.5 pt-1">
              <div className="col-span-1 sm:col-span-1 lg:col-span-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  POL (Carga)
                </label>
                <input
                  type="text"
                  value={operationalForm.pol}
                  onChange={(e) => setOperationalForm({ ...operationalForm, pol: e.target.value })}
                  placeholder="Puerto de carga"
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-semibold focus:bg-white focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
                />
              </div>

              <div className="col-span-1 sm:col-span-1 lg:col-span-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  POD (Descarga)
                </label>
                <input
                  type="text"
                  value={operationalForm.pod}
                  onChange={(e) => setOperationalForm({ ...operationalForm, pod: e.target.value })}
                  placeholder="Puerto de descarga"
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-semibold focus:bg-white focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
                />
              </div>

              <div className="col-span-1 sm:col-span-1 lg:col-span-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Laycan Inicio
                </label>
                <input
                  type="date"
                  value={operationalForm.laydaysStartAt}
                  onChange={(e) => setOperationalForm({ ...operationalForm, laydaysStartAt: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1.5 text-xs text-slate-900 font-medium focus:bg-white focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
                />
              </div>

              <div className="col-span-1 sm:col-span-1 lg:col-span-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Laycan Fin (Canc.)
                </label>
                <input
                  type="date"
                  value={operationalForm.cancellingAt}
                  onChange={(e) => setOperationalForm({ ...operationalForm, cancellingAt: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1.5 text-xs text-slate-900 font-medium focus:bg-white focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
                />
              </div>

              <div className="col-span-1 sm:col-span-1 lg:col-span-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Carga (MT)
                </label>
                <input
                  type="number"
                  value={operationalForm.cargoQty}
                  onChange={(e) => setOperationalForm({ ...operationalForm, cargoQty: e.target.value })}
                  placeholder="Ej: 50000"
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-semibold focus:bg-white focus:ring-1 focus:ring-amber-500 focus:border-amber-500 font-mono"
                />
              </div>

              <div className="col-span-1 sm:col-span-1 lg:col-span-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Tipo Carga
                </label>
                <input
                  type="text"
                  value={operationalForm.cargoType}
                  onChange={(e) => setOperationalForm({ ...operationalForm, cargoType: e.target.value })}
                  placeholder="Granel / General"
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-medium focus:bg-white focus:ring-1 focus:ring-amber-500 focus:border-amber-500"
                />
              </div>

              <div className="col-span-1 sm:col-span-1 lg:col-span-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Ritmo Carga (MT/d)
                </label>
                <input
                  type="number"
                  value={operationalForm.loadingRateMtDay}
                  onChange={(e) => setOperationalForm({ ...operationalForm, loadingRateMtDay: e.target.value })}
                  placeholder="Ej: 12000"
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-medium focus:bg-white focus:ring-1 focus:ring-amber-500 focus:border-amber-500 font-mono"
                />
              </div>

              <div className="col-span-1 sm:col-span-1 lg:col-span-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Ritmo Desc. (MT/d)
                </label>
                <input
                  type="number"
                  value={operationalForm.dischargeRateMtDay}
                  onChange={(e) => setOperationalForm({ ...operationalForm, dischargeRateMtDay: e.target.value })}
                  placeholder="Ej: 10000"
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-medium focus:bg-white focus:ring-1 focus:ring-amber-500 focus:border-amber-500 font-mono"
                />
              </div>

              <div className="col-span-1 sm:col-span-1 lg:col-span-1">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Demurrage ($/d)
                </label>
                <input
                  type="number"
                  value={operationalForm.demurrageUsd}
                  onChange={(e) => setOperationalForm({ ...operationalForm, demurrageUsd: e.target.value })}
                  placeholder="Ej: 18500"
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 font-semibold focus:bg-white focus:ring-1 focus:ring-amber-500 focus:border-amber-500 font-mono"
                />
              </div>
            </div>
          </form>
        </section>

        {/* Grid Superior de Telemetría y Control Contractual */}
        <section className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4 text-slate-900 shadow-sm break-inside-avoid">
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Distancia restante</span>
            <p className="mt-1 text-xl font-bold">{remainingDistanceNm === null ? '—' : `${formatNumber(remainingDistanceNm, 'es-ES', { maximumFractionDigits: 2 })} NM`}</p>
            <span className="text-xs text-slate-500">Cálculo de ruta activo</span>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 text-slate-900 shadow-sm break-inside-avoid">
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Velocidad AIS</span>
            <p className="mt-1 text-xl font-bold">{speedKnots === null ? '—' : `${formatNumber(speedKnots, 'es-ES', { maximumFractionDigits: 2 })} kn`}</p>
            <span className="text-xs text-slate-500">Telemetría viva</span>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 text-slate-900 shadow-sm break-inside-avoid">
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">ETA dinámica</span>
            <p className="mt-1 text-lg font-bold">{hasDynamicEta ? formatAlertDate(dynamicEta) : 'Sin velocidad válida'}</p>
            <span className="text-xs text-slate-500">Distancia ÷ velocidad AIS</span>
          </div>
          <div className={`bg-white border border-slate-200 border-l-4 rounded-xl p-4 text-slate-900 shadow-sm ${contractualCardBorder} break-inside-avoid`} role="status">
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">Control contractual</span>
            <p className={`mt-1 text-lg ${contractualStatusText}`}>{contractStatus}</p>
            <span className="text-xs text-slate-600">Cancelling: {hasCancellingDate ? formatAlertDate(cancellingDate) : '—'}</span>
          </div>
        </section>

        {/* Alertas del Sistema: Telemetría y Automatización */}
        {systemAlerts.length === 0 ? (
          <section className="rounded-xl border border-slate-200 bg-white py-2.5 px-4 text-slate-900 shadow-sm flex items-center justify-between gap-3 break-inside-avoid print:break-inside-avoid print:border-slate-300 print:shadow-none print:text-black">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-xs sm:text-sm font-bold text-slate-900 print:text-black shrink-0">Alertas del Sistema (Telemetría)</h2>
              <span className="text-slate-300 text-xs hidden sm:inline" aria-hidden="true">·</span>
              <span className="text-xs text-slate-500 truncate">Sin alertas activas para este viaje (Datalastic, geofencing y señales IoT operativas)</span>
            </div>
            <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-emerald-700">
              0 activas
            </span>
          </section>
        ) : (
          <section className="rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm break-inside-avoid print:break-inside-avoid print:border-slate-300 print:shadow-none print:text-black">
            <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm sm:text-base font-bold text-slate-900 print:text-black">Alertas del Sistema (Telemetría)</h2>
                <p className="mt-0.5 text-xs text-slate-500 print:text-slate-600">Datalastic, geofencing y señales IoT operativas</p>
              </div>
              <span className={`rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-widest ${cancellationRisk ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>
                {systemAlerts.length} activas
              </span>
            </div>

            <div className="mt-3 grid gap-3">
              {systemAlerts.map((alert, index) => {
                const isCritical = ['critical', 'danger', 'high'].includes(String(alert?.tone || alert?.level || alert?.severity || '').toLowerCase());
                const isWarning = ['warning', 'warn', 'medium'].includes(String(alert?.tone || alert?.level || alert?.severity || '').toLowerCase());
                const isInjected = sofEvents.some((event) => event.sourceAlertId === alert.id);
                const canInject = Boolean(alert?.draftEvent);

                return (
                  <article
                    key={alert?.id || `voyage-alert-${index}`}
                    className={`rounded-lg border p-3.5 break-inside-avoid print:bg-white ${
                      isCritical
                        ? 'border-rose-200 bg-rose-50 print:border-slate-300'
                        : isWarning
                        ? 'border-amber-100 bg-amber-50/50 print:border-slate-300'
                        : 'border-cyan-100 bg-cyan-50/50 print:border-slate-300'
                    }`}
                  >
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                          isCritical
                            ? 'border-rose-200 bg-white text-rose-700 print:text-rose-700'
                            : isWarning
                            ? 'border-amber-200 bg-white text-amber-700 print:text-amber-700'
                            : 'border-cyan-200 bg-white text-cyan-700 print:text-cyan-700'
                        }`}>
                          {isWarning || isCritical ? (
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden="true">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01M10.3 3.7 2.8 17a2 2 0 0 0 1.74 3h14.92A2 2 0 0 0 21.2 17L13.7 3.7a2 2 0 0 0-3.4 0Z" />
                            </svg>
                          ) : (
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4" aria-hidden="true">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M12 21s6-5.1 6-11a6 6 0 1 0-12 0c0 5.9 6 11 6 11Z" />
                              <circle cx="12" cy="10" r="2" />
                            </svg>
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <h3 className={`text-xs sm:text-sm font-bold ${isCritical ? 'text-rose-700' : isWarning ? 'text-amber-700' : 'text-cyan-700'}`}>
                              {alert?.title || alert?.type || 'Aviso operativo'}
                            </h3>
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 print:text-slate-600">{alert?.source || 'Tracking'}</span>
                          </div>
                          <p className="mt-1 text-xs sm:text-sm leading-5 text-slate-700 print:text-black">{alert?.message || alert?.detail || alert?.description || 'Sin detalle adicional.'}</p>
                          <span className="mt-1 block text-[10px] font-mono uppercase tracking-wider text-slate-500 print:text-slate-600">
                            Detectado: {formatAlertDate(alert?.detectedAt || alert?.createdAt || alert?.created_at)} LT
                          </span>
                        </div>
                      </div>
                      {canInject && (
                        <button
                          type="button"
                          onClick={() => handleInjectAlert(alert)}
                          disabled={isInjected}
                          className={`print:hidden inline-flex shrink-0 items-center justify-center rounded-lg border px-3 py-1.5 text-xs font-bold shadow-sm transition focus:outline-none focus:ring-2 focus:ring-slate-400 focus:ring-offset-2 ${
                            isInjected
                              ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 shadow-none'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {isInjected ? 'Borrador inyectado' : '+ Inyectar en SOF'}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {/* Grid de Estado del Buque y Ruta */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">

          {/* Tarjeta Buque */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 text-slate-900 shadow-sm break-inside-avoid print:break-inside-avoid print:border-slate-300 print:shadow-none print:text-black">
            <span className="text-xs text-slate-500 uppercase tracking-wider font-semibold">Buque Nominado</span>
            {isLoading ? (
              <div className="mt-2 space-y-2">
                <LoadingLine className="h-5 w-48" />
                <LoadingLine className="h-5 w-56" />
              </div>
            ) : hasVesselData ? (
              <>
                <h2 className="text-lg font-bold text-slate-900 mt-1">{vesselName || '—'}</h2>
                <span className="inline-block mt-1.5 px-2.5 py-1 bg-cyan-50 border border-cyan-200 text-cyan-700 text-xs rounded font-mono">
                  {vesselImo ? `IMO ${vesselImo}` : 'IMO pendiente'} · Seguimiento AIS activo
                </span>
              </>
            ) : (
              <p className="mt-1 text-sm text-slate-500">Esperando datos del mapa</p>
            )}
          </div>

          {/* Tarjeta Ruta / Progreso */}
          <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-4 text-slate-900 shadow-sm flex flex-col justify-between break-inside-avoid print:border-slate-300 print:shadow-none print:text-black">
            {isLoading ? (
              <div className="mb-2 flex items-center justify-between gap-3">
                <LoadingLine className="h-3.5 w-24" />
                <LoadingLine className="h-3.5 w-32" />
                <LoadingLine className="h-3.5 w-24" />
              </div>
            ) : hasRouteData ? (
              <div className="flex justify-between items-center text-xs text-slate-600 mb-2">
                <span className="font-semibold text-slate-900">{loadPort}</span>
                <span className="text-cyan-600 font-mono font-semibold">{operationalPhase}</span>
                <span className="font-semibold text-slate-900">{dischargePort}</span>
              </div>
            ) : (
              <p className="mb-2 text-center text-sm text-slate-500">Esperando datos del mapa</p>
            )}
            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden border border-slate-200">
              <div className={`bg-cyan-500 h-full rounded-full ${isLoading ? 'w-2/5 animate-pulse' : ''}`} style={isLoading ? undefined : { width: hasRouteData ? `${routeProgress}%` : '0%' }}></div>
            </div>
          </div>

        </div>

        {/* Métricas Clave (KPIs) */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4 text-slate-900 shadow-sm break-inside-avoid print:break-inside-avoid print:border-slate-300 print:shadow-none print:text-black">
            <span className="text-xs text-slate-500 uppercase font-semibold">Carga Contractual</span>
            {isLoading ? (
              <div className="mt-2 space-y-2">
                <LoadingLine className="h-5 w-32" />
                <LoadingLine className="h-3 w-20" />
              </div>
            ) : hasCargoData ? (
              <>
                <p className="text-lg font-bold text-slate-900 mt-1">{cargoType || '—'}</p>
                <span className="text-xs text-slate-500">{cargoQuantityLabel}</span>
              </>
            ) : (
              <p className="mt-1 text-sm text-slate-500">Esperando datos del mapa</p>
            )}
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 text-slate-900 shadow-sm break-inside-avoid print:break-inside-avoid print:border-slate-300 print:shadow-none print:text-black">
            <span className="text-xs text-slate-500 uppercase font-semibold">Fase Operativa</span>
            {isLoading ? (
              <div className="mt-2 space-y-2">
                <LoadingLine className="h-5 w-28" />
                <LoadingLine className="h-3 w-20" />
              </div>
            ) : (
              <>
                <p className="text-lg font-bold text-cyan-600 mt-1">{operationalPhase}</p>
                <span className="text-xs text-slate-500">{hasRouteData ? `Progreso de ruta: ${formatNumber(routeProgress, 'es-ES', { maximumFractionDigits: 0 })}%` : 'Esperando datos del mapa'}</span>
              </>
            )}
          </div>
          <div className={`rounded-xl border bg-white p-4 text-slate-900 shadow-sm break-inside-avoid print:break-inside-avoid print:border-slate-300 print:shadow-none print:text-black ${cancellationRisk ? 'border-rose-300' : 'border-slate-200'}`}>
            <span className="text-xs text-slate-500 uppercase font-semibold">Estado Contractual</span>
            <p className={`text-lg font-bold mt-1 ${cancellationRisk ? 'text-rose-700' : isDelayed ? 'text-amber-600' : 'text-emerald-600'}`}>
              {contractStatus}
            </p>
            <span className="text-xs text-slate-500">{formatNumber(projectedUsedHours, 'es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}h proyectadas de {formatNumber(allowedHours, 'es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}h</span>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 text-slate-900 shadow-sm break-inside-avoid print:break-inside-avoid print:border-slate-300 print:shadow-none print:text-black">
            <span className="text-xs text-slate-500 uppercase font-semibold">Exposición Demurrage</span>
            <p className={`text-lg font-bold mt-1 ${isDelayed ? 'text-rose-600' : 'text-slate-900'}`}>
              ${formatNumber(estimatedDemurrageUSD, 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD
            </p>
            <span className="text-xs text-slate-500">{formatNumber(demurrageHours, 'es-ES', { maximumFractionDigits: 2 })}h extra · tarifa efectiva ${formatNumber(effectiveDemurrageRateUSD)}/día</span>
          </div>
        </div>

        {loadError && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 print:hidden" role="status">
            {loadError}
          </div>
        )}

        {/* Bloque Detallado: Auditoría de Plancha & Demoras (Statement of Facts) */}
        <div id="section-laytime-sof-audit" className="bg-white border border-slate-200 rounded-xl p-4 text-slate-900 shadow-sm space-y-3 break-inside-avoid print:mt-4 print:break-before-auto print:border-slate-300 print:shadow-none print:text-black">
          <div className="flex justify-between items-center border-b border-slate-100 pb-2.5">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">Auditoría de Plancha & Tiempos de Puerto</h2>
              <p className="text-xs text-slate-500">Proyección con ETA viva, tiempos pactados y cálculo de sobreestadías</p>
            </div>
            <span className="px-2.5 py-1 bg-slate-100 border border-slate-200 text-slate-700 text-xs rounded-lg font-mono font-semibold">
              Regla: {terms}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
            <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-lg">
              <span className="text-xs text-slate-500 font-medium uppercase">Tiempo Permitido (Allowed)</span>
              <p className="text-lg font-bold text-slate-900 mt-1">{formatNumber(allowedHours, 'es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Horas</p>
              <span className="text-xs text-slate-600">Agregado desde laytime_statements</span>
            </div>
            <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-lg">
              <span className="text-xs text-slate-500 font-medium uppercase">Tiempo Proyectado (Used)</span>
              <p className="text-lg font-bold text-cyan-600 mt-1">{formatNumber(projectedUsedHours, 'es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Horas</p>
              <span className="text-xs text-slate-600">{formatNumber(netUsedHours, 'es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}h reales · {formatNumber(deductedHours, 'es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}h deducidas</span>
            </div>
            <div className="bg-slate-50 border border-slate-200 p-3.5 rounded-lg">
              <span className="text-xs text-slate-500 font-medium uppercase">Balance de Plancha</span>
              <p className={`text-lg font-bold mt-1 ${balanceHours >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                {formatNumber(balanceHours, 'es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Horas
              </p>
              <span className="text-xs text-slate-600">
                {balanceHours >= 0 ? 'Margen proyectado disponible' : `Exceso proyectado · ${formatAlertDate(projectedCompletionAt)}`}
              </span>
            </div>
          </div>
        </div>

        <div className="print:[&>*]:border-slate-300 print:[&>*]:shadow-none print:[&>*]:text-black">
          <StatementOfFactsEditor events={sofEvents} onEventsChange={setSofEvents} terms={terms} />
        </div>

      </div>
    </div>
  );
}

import React from 'react';
import { useCommercialPortalLang, tPortal as commercialTPortal } from '../i18n/commercialPortalI18n.mjs';

/**
 * OwnerChartererTrustBadge
 * Muestra el estado real Zero-Leak del cargador según los 5 pilares de DataBridge KYC.
 * Polaridad DataBridge: 0 = Riesgo Mínimo (Óptimo) / 100 = Bloqueo Crítico por Sanciones.
 */
export default function OwnerChartererTrustBadge({ inquiry, compact = false }) {
  if (!inquiry) return null;

  const { lang } = useCommercialPortalLang();
  const tPortal = (key, targetLang = lang, params) => commercialTPortal(key, targetLang, params);
  const vetting = inquiry.vettingSnapshot || {};
  const isDataBridgeSource = vetting.source === 'DATABRIDGE_KYC_5_PILLARS';

  // Extraer nivel KYC y estado reales (sin fallbacks ficticios a Nivel 2 o 1)
  const kycLevel = Number(inquiry.kycLevel ?? vetting.kycLevel ?? 0);
  const kycStatus = String(
    inquiry.kycStatus ||
    vetting.kycStatus ||
    (kycLevel > 0 ? (kycLevel === 2 ? 'VERIFIED_L2' : 'VERIFIED_L1') : 'UNVERIFIED')
  ).toUpperCase();

  const sanctionsStatus = String(
    vetting.sanctionsStatus ||
    (vetting.checksDetail?.sanctions?.status ? vetting.checksDetail.sanctions.status : 'UNCHECKED')
  ).toUpperCase();

  // Polaridad del Score:
  // DataBridge: 0 = Mínimo / Óptimo, 100 = Bloqueo
  // Si rawRiskScore es null pero kycLevel >= 2 o kycStatus === 'VERIFIED_L2', el riesgo mercantil DataBridge es Óptimo (0/100)
  const isVerifiedL2 = kycLevel >= 2 || kycStatus === 'VERIFIED_L2';
  const isVerifiedL1 = kycLevel === 1 || kycStatus === 'VERIFIED_L1';
  const hasVerifiedKyc = isVerifiedL2 || isVerifiedL1;

  const closedOpsCount = Number(
    inquiry.closedOperationsCount ??
    inquiry.closedDealsCount ??
    inquiry.completedVoyages ??
    inquiry.operationsCount ??
    inquiry.recapsCount ??
    vetting.closedOperationsCount ??
    vetting.closedDealsCount ??
    vetting.completedVoyages ??
    vetting.operationsCount ??
    0
  );
  const hasCommercialHistory = Boolean(
    closedOpsCount > 0 ||
    inquiry.hasCommercialHistory ||
    vetting.hasCommercialHistory ||
    vetting.historicalTrackRecord
  );
  const hasRealTrackRecord = hasVerifiedKyc || hasCommercialHistory;

  const rawRiskScore = (vetting.riskScore !== undefined && vetting.riskScore !== null)
    ? Number(vetting.riskScore)
    : (isVerifiedL2 ? 0 : (isVerifiedL1 ? 15 : null));

  const rawTrustScore = (vetting.trustScore !== undefined && vetting.trustScore !== null)
    ? Number(vetting.trustScore)
    : (vetting.confidenceScore !== undefined && vetting.confidenceScore !== null)
      ? Number(vetting.confidenceScore)
      : null;

  const isTrustScore = rawTrustScore !== null || (rawRiskScore !== null && !isDataBridgeSource && rawRiskScore > 50);

  // Scoring por defecto: cuando no existan operaciones cerradas, KYC verificado ni historial real,
  // no mostrar un score inflado/positivo por defecto; mostrar estado neutro/pendiente acorde a su nivel real de verificación.
  const effectiveScore = hasRealTrackRecord
    ? (rawTrustScore !== null ? rawTrustScore : rawRiskScore)
    : null;

  let scoreDisplay = tPortal('Pendiente', lang);
  let riskColorClasses = 'bg-slate-100 text-slate-700 border-slate-200';
  let scoreLabel = tPortal('Evaluación Pendiente', lang);
  let metricTitle = isTrustScore ? tPortal('Índice de Confianza:', lang) : tPortal('Índice de Riesgo:', lang);
  let scaleLegend = isTrustScore ? tPortal('(100 = Óptimo, 0 = Riesgo Alto)', lang) : tPortal('(0 = Óptimo, 100 = Bloqueo)', lang);

  if (sanctionsStatus === 'BLOCKED') {
    riskColorClasses = 'bg-rose-50 text-rose-700 border-rose-200 font-bold';
    scoreLabel = tPortal('Riesgo Alto / Bloqueo', lang);
    scoreDisplay = tPortal('Bloqueado', lang);
  } else if (effectiveScore !== null) {
    scoreDisplay = `${effectiveScore} / 100`;

    if (isTrustScore) {
      if (sanctionsStatus === 'BLOCKED' || effectiveScore < 60) {
        riskColorClasses = 'bg-rose-50 text-rose-700 border-rose-200 font-bold';
        scoreLabel = tPortal('Riesgo Alto / Confianza Baja', lang);
      } else if (effectiveScore < 85) {
        riskColorClasses = 'bg-amber-50 text-amber-700 border-amber-200 font-bold';
        scoreLabel = tPortal('Confianza Moderada', lang);
      } else {
        riskColorClasses = 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold';
        scoreLabel = tPortal('Confianza Alta (Óptimo)', lang);
      }
    } else {
      // DataBridge risk polarity (0 = Óptimo, 100 = Bloqueo)
      if (sanctionsStatus === 'BLOCKED' || effectiveScore >= 60) {
        riskColorClasses = 'bg-rose-50 text-rose-700 border-rose-200 font-bold';
        scoreLabel = tPortal('Riesgo Alto / Bloqueo', lang);
      } else if (effectiveScore >= 26) {
        riskColorClasses = 'bg-amber-50 text-amber-700 border-amber-200 font-bold';
        scoreLabel = tPortal('Riesgo Moderado', lang);
      } else {
        riskColorClasses = 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold';
        scoreLabel = tPortal('Riesgo Mínimo (Óptimo)', lang);
      }
    }
  }

  // Determinar sello principal
  let badgeConfig = {
    text: tPortal('○ Sin Expediente KYC (Consulta Externa)', lang),
    classes: 'bg-slate-100 text-slate-700 border-slate-300',
  };

  if (sanctionsStatus === 'BLOCKED') {
    badgeConfig = {
      text: tPortal('🛑 BLOQUEADO POR SANCIONES', lang),
      classes: 'bg-red-600 text-white border-red-700 font-black animate-pulse shadow-xs',
    };
  } else if (kycStatus === 'PENDING_REVIEW') {
    badgeConfig = {
      text: tPortal('⏳ Expediente KYC en Revisión', lang),
      classes: 'bg-amber-50 text-amber-800 border-amber-300 font-bold',
    };
  } else if (kycStatus === 'RENEWAL_DUE') {
    badgeConfig = {
      text: tPortal('⚠️ Renovación KYC Pendiente', lang),
      classes: 'bg-amber-50 text-amber-800 border-amber-300 font-bold',
    };
  } else if (kycStatus === 'EXPIRED' || kycStatus === 'REJECTED') {
    badgeConfig = {
      text: tPortal('✕ Expediente KYC Caducado / Rechazado', lang),
      classes: 'bg-rose-50 text-rose-700 border-rose-300 font-bold',
    };
  } else if (kycLevel === 2 || kycStatus === 'VERIFIED_L2') {
    badgeConfig = {
      text: tPortal('✓ Cargador Verificado · Nivel 2 (Auditado)', lang),
      classes: 'bg-emerald-50 text-emerald-800 border-emerald-300 font-bold shadow-2xs',
    };
  } else if (kycLevel === 1 || kycStatus === 'VERIFIED_L1') {
    badgeConfig = {
      text: tPortal('✓ Cargador Verificado · Nivel 1 (Estándar)', lang),
      classes: 'bg-sky-50 text-sky-800 border-sky-300 font-bold shadow-2xs',
    };
  }

  if (compact) {
    return (
      <div className="inline-flex items-center gap-2">
        <span className={`px-2.5 py-0.5 rounded-full text-[10px] border ${badgeConfig.classes}`}>
          {badgeConfig.text}
        </span>
        <span className={`px-2 py-0.5 rounded text-[10px] border ${riskColorClasses}`}>
          {effectiveScore !== null
            ? `${isTrustScore ? tPortal('Confianza', lang) : tPortal('Riesgo', lang)} ${effectiveScore}/100`
            : tPortal('Riesgo: Pendiente', lang)}
        </span>
      </div>
    );
  }

  return (
    <div className="bg-slate-50/90 border border-slate-200/90 rounded-xl p-3 space-y-2 text-xs select-none">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`px-2.5 py-1 rounded-lg text-[11px] border flex items-center gap-1.5 ${badgeConfig.classes}`}>
          <span>{badgeConfig.text}</span>
        </span>

        <div className="flex items-center gap-1.5">
          <span className={`px-2.5 py-1 rounded-lg text-[11px] border font-mono ${riskColorClasses}`} title={scoreLabel}>
            {metricTitle} <strong>{scoreDisplay}</strong>
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1 border-t border-slate-200/60">
        <div className="flex items-center gap-2">
          <span>{tPortal('País:', lang)} <strong className="text-slate-700 font-mono">{inquiry.countryCode || vetting.countryCode || '—'}</strong></span>
          {inquiry.taxIdVat && (
            <span>· NIF/VAT: <strong className="text-slate-700 font-mono">{inquiry.taxIdVat}</strong></span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span>{tPortal('Vigencia:', lang)} <strong className="text-slate-700">{inquiry.kycValidUntil || vetting.validUntil || '—'}</strong></span>
          {effectiveScore !== null && (
            <span className="text-[10px] text-slate-400 font-medium">{scaleLegend}</span>
          )}
        </div>
      </div>
    </div>
  );
}

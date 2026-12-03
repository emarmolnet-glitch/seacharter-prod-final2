import React from 'react';

/**
 * OwnerChartererTrustBadge
 * Muestra el estado real Zero-Leak del cargador según los 5 pilares de DataBridge KYC.
 * Polaridad DataBridge: 0 = Riesgo Mínimo (Óptimo) / 100 = Bloqueo Crítico por Sanciones.
 */
export default function OwnerChartererTrustBadge({ inquiry, compact = false }) {
  if (!inquiry) return null;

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
  // Si rawRiskScore es null, está pendiente de evaluación
  const rawRiskScore = (vetting.riskScore !== undefined && vetting.riskScore !== null)
    ? Number(vetting.riskScore)
    : null;

  let riskScoreDisplay = 'Pendiente';
  let riskColorClasses = 'bg-slate-100 text-slate-700 border-slate-200';
  let riskLabel = 'Evaluación Pendiente';

  if (rawRiskScore !== null) {
    riskScoreDisplay = `${rawRiskScore} / 100`;
    const isDataBridgePolarity = isDataBridgeSource || rawRiskScore <= 50;

    if (isDataBridgePolarity) {
      if (sanctionsStatus === 'BLOCKED' || rawRiskScore >= 60) {
        riskColorClasses = 'bg-rose-50 text-rose-700 border-rose-200 font-bold';
        riskLabel = 'Riesgo Alto / Bloqueo';
      } else if (rawRiskScore >= 26) {
        riskColorClasses = 'bg-amber-50 text-amber-700 border-amber-200 font-bold';
        riskLabel = 'Riesgo Moderado';
      } else {
        riskColorClasses = 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold';
        riskLabel = 'Riesgo Mínimo (Óptimo)';
      }
    } else {
      // Legacy score
      if (rawRiskScore < 70) {
        riskColorClasses = 'bg-rose-50 text-rose-700 border-rose-200 font-bold';
        riskLabel = 'Riesgo Alto';
      } else if (rawRiskScore < 85) {
        riskColorClasses = 'bg-amber-50 text-amber-700 border-amber-200 font-bold';
        riskLabel = 'Riesgo Moderado';
      } else {
        riskColorClasses = 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold';
        riskLabel = 'Riesgo Mínimo';
      }
    }
  }

  // Determinar sello principal
  let badgeConfig = {
    text: '○ Sin Expediente KYC (Consulta Externa)',
    classes: 'bg-slate-100 text-slate-700 border-slate-300',
  };

  if (sanctionsStatus === 'BLOCKED') {
    badgeConfig = {
      text: '🛑 BLOQUEADO POR SANCIONES',
      classes: 'bg-red-600 text-white border-red-700 font-black animate-pulse shadow-xs',
    };
  } else if (kycStatus === 'PENDING_REVIEW') {
    badgeConfig = {
      text: '⏳ Expediente KYC en Revisión',
      classes: 'bg-amber-50 text-amber-800 border-amber-300 font-bold',
    };
  } else if (kycStatus === 'RENEWAL_DUE') {
    badgeConfig = {
      text: '⚠️ Renovación KYC Pendiente',
      classes: 'bg-amber-50 text-amber-800 border-amber-300 font-bold',
    };
  } else if (kycStatus === 'EXPIRED' || kycStatus === 'REJECTED') {
    badgeConfig = {
      text: '✕ Expediente KYC Caducado / Rechazado',
      classes: 'bg-rose-50 text-rose-700 border-rose-300 font-bold',
    };
  } else if (kycLevel === 2 || kycStatus === 'VERIFIED_L2') {
    badgeConfig = {
      text: '✓ Cargador Verificado · Nivel 2 (Auditado)',
      classes: 'bg-emerald-50 text-emerald-800 border-emerald-300 font-bold shadow-2xs',
    };
  } else if (kycLevel === 1 || kycStatus === 'VERIFIED_L1') {
    badgeConfig = {
      text: '✓ Cargador Verificado · Nivel 1 (Estándar)',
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
          {rawRiskScore !== null ? `Riesgo ${rawRiskScore}/100` : 'Riesgo: Pendiente'}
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
          <span className={`px-2.5 py-1 rounded-lg text-[11px] border font-mono ${riskColorClasses}`}>
            Índice de Riesgo: <strong>{riskScoreDisplay}</strong>
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1 border-t border-slate-200/60">
        <div className="flex items-center gap-2">
          <span>País: <strong className="text-slate-700 font-mono">{inquiry.countryCode || vetting.countryCode || '—'}</strong></span>
          {inquiry.taxIdVat && (
            <span>· NIF/VAT: <strong className="text-slate-700 font-mono">{inquiry.taxIdVat}</strong></span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span>Vigencia: <strong className="text-slate-700">{inquiry.kycValidUntil || vetting.validUntil || '—'}</strong></span>
          {rawRiskScore !== null && (
            <span className="text-[10px] text-slate-400 font-medium">(0 = Óptimo, 100 = Bloqueo)</span>
          )}
        </div>
      </div>
    </div>
  );
}

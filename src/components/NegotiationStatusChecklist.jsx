/**
 * SeaCharter Core PRO - NegotiationStatusChecklist Component
 * High-contrast, light-themed visual checklist for commercial negotiations across
 * Broker, Owner, and Shipper/Charterer workspaces.
 */

import React, { useMemo } from 'react';
import { buildNegotiationChecklist } from '../utils/negotiationChecklist.mjs';
import { useCommercialPortalLang, tPortal } from '../i18n/commercialPortalI18n.mjs';

/**
 * Resolves a clean commercial reference for the dossier header.
 */
export function resolveExpedienteReference(fixture, inquiry, workflow) {
  if (workflow?.charter_party_number) return workflow.charter_party_number;
  if (fixture?.cp_reference) return fixture.cp_reference;
  if (fixture?.fixture_reference) return fixture.fixture_reference;
  if (fixture?.id) return `CP-${String(fixture.id).slice(-6).toUpperCase()}`;
  if (inquiry?.reference) return inquiry.reference;
  if (inquiry?.id) return `EXP-${String(inquiry.id).slice(-6).toUpperCase()}`;
  return null;
}

export default function NegotiationStatusChecklist({
  role = 'BROKER',
  inquiry = null,
  fixture = null,
  workflow = null,
  mandateProof = null,
  compact = false,
  onDownloadMandate = null,
  className = '',
}) {
  const { lang } = useCommercialPortalLang();

  // Compute checklist state deterministically
  const checklist = useMemo(() => {
    return buildNegotiationChecklist({
      role,
      inquiry,
      fixture,
      workflow,
      mandateProof,
    });
  }, [role, inquiry, fixture, workflow, mandateProof]);

  const reference = useMemo(() => {
    return resolveExpedienteReference(fixture, inquiry, workflow);
  }, [fixture, inquiry, workflow]);

  const {
    currentStepNumber,
    totalSteps = 6,
    completedCount,
    currentStageLabel,
    nextActionLabel,
    isUserTurn,
    mandateUnlocked,
    steps = [],
  } = checklist;

  const isClosedFixed =
    (currentStepNumber === 6 && completedCount === totalSteps) ||
    steps[5]?.status === 'COMPLETED';

  // Percentage for progress bar (each step represents 1/6, completed steps fill it)
  const progressPercent = Math.min(100, Math.max(8, Math.round((completedCount / totalSteps) * 100)));

  return (
    <div
      data-testid="negotiation-status-checklist"
      data-role={role}
      data-step={currentStepNumber}
      className={`bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden text-slate-800 ${className}`}
    >
      {/* ---------------------------------------------------------------------
          CABECERA COMPACTA: PASO X/6 + REFERENCIA + ESTADO + TURNO ACTUAL
          --------------------------------------------------------------------- */}
      <div className={`border-b border-slate-200 bg-slate-50/80 ${compact ? 'p-3' : 'p-4'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Lado Izquierdo: Paso X/6 y Nombre del Estado */}
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-indigo-700 text-white flex items-center justify-center text-xs font-black shadow-2xs shrink-0">
              {currentStepNumber}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-black uppercase tracking-wider text-indigo-900 bg-indigo-100/80 px-2 py-0.5 rounded-md border border-indigo-200">
                  {lang === 'fr' ? `ÉTAPE ${currentStepNumber}/${totalSteps}` : `${tPortal('Paso', lang)} ${currentStepNumber}/${totalSteps}`}
                </span>
                {reference && (
                  <span className="font-mono text-[11px] font-black text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-300">
                    {reference}
                  </span>
                )}
              </div>
              <h4 className={`font-black text-slate-900 truncate mt-0.5 ${compact ? 'text-xs' : 'text-sm'}`}>
                {tPortal(currentStageLabel, lang)}
              </h4>
            </div>
          </div>

          {/* Lado Derecho: Píldora de Turno Destacada */}
          <div className="shrink-0">
            {isUserTurn ? (
              <span
                data-testid="turn-badge-user"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-black bg-emerald-700 text-white shadow-xs border border-emerald-800 animate-pulse"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-300 animate-ping"></span>
                <span>{tPortal('TU TURNO', lang)}</span>
              </span>
            ) : isClosedFixed ? (
              <span
                data-testid="turn-badge-fixed"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-black bg-emerald-700 text-white shadow-xs border border-emerald-800"
              >
                <i className="fa-solid fa-check-double text-emerald-200 text-[10px]"></i>
                <span>{tPortal('CERRADO · FIXED', lang)}</span>
              </span>
            ) : (
              <span
                data-testid="turn-badge-waiting"
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold bg-slate-200 text-slate-800 border border-slate-300"
              >
                <i className="fa-regular fa-clock text-slate-500 text-[10px]"></i>
                <span>{tPortal('ESPERANDO CONTRAPARTE', lang)}</span>
              </span>
            )}
          </div>
        </div>

        {/* Barra de Progreso Visual */}
        <div className="mt-3 space-y-1">
          <div className="flex items-center justify-between text-[10px] font-bold text-slate-500">
            <span>{tPortal('Progreso del Expediente', lang)}</span>
            <span>{lang === 'fr' ? `${completedCount} sur ${totalSteps} jalons complétés` : `${completedCount} de ${totalSteps} hitos completados`}</span>
          </div>
          <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
            <div
              className={`h-full transition-all duration-500 rounded-full ${
                completedCount === totalSteps
                  ? 'bg-emerald-600'
                  : isUserTurn
                  ? 'bg-indigo-600'
                  : 'bg-sky-600'
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        {/* Tarjeta de Próxima Acción */}
        {nextActionLabel && (
          <div className="mt-2.5 p-2.5 rounded-xl bg-indigo-50/70 border border-indigo-200/90 flex items-start gap-2 text-xs">
            <i className="fa-solid fa-arrow-right text-indigo-700 mt-0.5 shrink-0 text-[11px]"></i>
            <div className="min-w-0 flex-1">
              <strong className="text-indigo-950 font-black mr-1">{tPortal('Próxima Acción:', lang)}</strong>
              <span className="text-indigo-900 font-medium">{tPortal(nextActionLabel, lang)}</span>
            </div>
          </div>
        )}
      </div>

      {/* ---------------------------------------------------------------------
          LISTA DE LOS 6 HITOS DETERMINISTAS
          --------------------------------------------------------------------- */}
      <div className={`divide-y divide-slate-100 ${compact ? 'p-2 space-y-1' : 'p-3 space-y-1.5'}`}>
        {steps.map((step) => {
          const isDone = step.status === 'COMPLETED';
          const isCurrent = step.status === 'IN_PROGRESS';
          const isMissing = step.status === 'MISSING';
          const isLocked = step.status === 'LOCKED_ZERO_LEAK';

          // Icon styling
          let iconElement = null;
          let rowBg = 'bg-white hover:bg-slate-50/60';
          let borderStyle = 'border-slate-200';

          if (isDone) {
            iconElement = (
              <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-[10px] font-black shrink-0 shadow-2xs">
                ✓
              </span>
            );
            borderStyle = 'border-emerald-200/80';
          } else if (isCurrent) {
            iconElement = (
              <span className="w-5 h-5 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center text-[10px] font-black shrink-0 animate-pulse shadow-2xs">
                ●
              </span>
            );
            rowBg = 'bg-indigo-50/40';
            borderStyle = 'border-indigo-300';
          } else if (isLocked) {
            iconElement = (
              <span className="w-5 h-5 rounded-full bg-teal-100 text-teal-800 flex items-center justify-center text-[10px] font-bold shrink-0">
                🔒
              </span>
            );
            borderStyle = 'border-teal-200';
          } else if (isMissing) {
            iconElement = (
              <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-800 flex items-center justify-center text-[10px] font-black shrink-0">
                ⚠️
              </span>
            );
            rowBg = 'bg-amber-50/30';
            borderStyle = 'border-amber-200';
          } else {
            iconElement = (
              <span className="w-5 h-5 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center text-[10px] font-bold shrink-0">
                ○
              </span>
            );
          }

          return (
            <div
              key={step.id}
              data-step-id={step.id}
              data-step-status={step.status}
              className={`p-2.5 rounded-xl border transition flex items-center justify-between gap-3 ${rowBg} ${borderStyle}`}
            >
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <div className="mt-0.5 shrink-0">{iconElement}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-black text-slate-900">
                      {step.id}. {tPortal(step.label, lang)}
                    </span>
                    {step.badge && (
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${
                          isDone
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            : isCurrent
                            ? 'bg-indigo-100 text-indigo-900 border-indigo-200'
                            : isLocked
                            ? 'bg-teal-50 text-teal-900 border-teal-300'
                            : isMissing
                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {tPortal(step.badge, lang)}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-snug truncate" title={tPortal(step.detail, lang)}>
                    {tPortal(step.detail, lang)}
                  </p>
                </div>
              </div>

              {/* Botón de Descarga de Mandato en el Hito correspondiente si está desbloqueado */}
              {(() => {
                const isOwnerRole = String(role || '').trim().toUpperCase() === 'OWNER';
                const canShowOnStep = isOwnerRole ? step.id === 6 : step.id === 1;
                const hasMandateProof = Boolean(mandateProof?.hasMandate || steps[0]?.status === 'COMPLETED');
                if (!canShowOnStep || !mandateUnlocked || !hasMandateProof || !onDownloadMandate) {
                  return null;
                }

                return (
                  <div className="shrink-0">
                    <button
                      type="button"
                      onClick={onDownloadMandate}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-black bg-emerald-700 hover:bg-emerald-800 text-white transition shadow-2xs cursor-pointer whitespace-nowrap"
                      title="Descargar Mandato Original Verificado"
                    >
                      <i className="fa-solid fa-download text-[10px]"></i>
                      <span className="hidden sm:inline">Descargar Mandato</span>
                    </button>
                  </div>
                );
              })()}
            </div>
          );
        })}
      </div>
    </div>
  );
}

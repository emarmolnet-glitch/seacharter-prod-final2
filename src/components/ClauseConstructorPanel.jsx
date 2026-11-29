import React, { useState, useMemo } from 'react';
import { evaluateContractShielding } from '../clause-rules-engine.mjs';

/**
 * Normaliza la respuesta de auditoría de MADRE (DataBridge) soportando tanto
 * el contrato en inglés unificado como retrocompatibilidad con campos en español.
 */
export function normalizeMadreAuditResponse(raw, isEn = false) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.error) {
    const errMsg =
      (typeof raw.error === 'string' ? raw.error : null) ||
      raw.error?.message ||
      raw.message ||
      'Error de conexión con MADRE DataBridge';
    return {
      error: true,
      message: String(errMsg),
    };
  }

  const overallRisk = String(
    raw.overallRisk ||
    raw.risk_level ||
    (raw.veredicto_general === 'riesgo_critico' ? 'critical' :
     raw.veredicto_general === 'requiere_revision' ? 'warning' :
     raw.veredicto_general === 'aprobado' ? 'low' : 'medium')
  ).toLowerCase();

  const protectionScore = typeof raw.protectionScore === 'number'
    ? raw.protectionScore
    : typeof raw.puntuacion_blindaje === 'number'
      ? raw.puntuacion_blindaje
      : (typeof raw.score === 'number' ? raw.score : null);

  const summary = String(
    raw.summary ||
    raw.resumen_ejecutivo ||
    raw.resumen ||
    raw.respuesta ||
    raw.reply ||
    raw.text ||
    ''
  );

  const rawAlerts = Array.isArray(raw.alerts)
    ? raw.alerts
    : Array.isArray(raw.alertas)
      ? raw.alertas
      : [];

  const alerts = rawAlerts.map((a) => {
    const clauseId = a.clauseId || a.clausulaId || a.id || '';
    const rawSev = String(a.severity || a.tipo || a.nivel || 'warning').toLowerCase();
    const severity = (rawSev.includes('crit') || rawSev.includes('rojo')) ? 'critical'
      : (rawSev.includes('warn') || rawSev.includes('adv') || rawSev.includes('ambar')) ? 'warning'
      : 'info';

    const title = a.title || a.titulo || (severity === 'critical' ? (isEn ? 'Critical Finding' : 'Alerta Crítica') : (isEn ? 'Advisory' : 'Advertencia'));
    const message = a.message || a.mensaje || a.impact || '';
    const recommendation = a.recommendation || a.sugerencia || a.recomendacion || '';

    return { clauseId, severity, title, message, recommendation };
  });

  return {
    error: false,
    overallRisk,
    protectionScore,
    summary,
    alerts,
    timestamp: raw.timestamp || new Date().toISOString(),
  };
}

/**
 * ClauseConstructorPanel
 *
 * Panel interactivo para construcción de cláusulas contractuales con semáforo
 * de riesgo en tiempo real (Capa 1 determinista + Capa 2 auditoría MADRE).
 */
export function ClauseConstructorPanel({
  userRole = 'OWNER',
  onRoleChange = () => {},
  clauses = [],
  onClausesChange = () => {},
  context = {},
  madreAuditResult = null,
  onMadreAudit = () => {},
  isAuditing = false,
  lang = 'es',
}) {
  const isEn = lang === 'en';
  const [editingClauseId, setEditingClauseId] = useState(null);
  const [tempEditText, setTempEditText] = useState('');
  const [showAddRider, setShowAddRider] = useState(false);
  const [riderTitle, setRiderTitle] = useState('');
  const [riderText, setRiderText] = useState('');

  // Normalización de la auditoría de MADRE (Capa 2)
  const normalizedMadre = useMemo(() => {
    return normalizeMadreAuditResponse(madreAuditResult, isEn);
  }, [madreAuditResult, isEn]);

  // Evaluación de blindaje contractual y alertas (Capa 1)
  const evaluation = evaluateContractShielding(clauses, { ...context, userRole });
  const { score, criticalCount, warningCount, protectiveCount, evaluatedClauses } = evaluation;

  // Toggle ON/OFF de cláusula
  const handleToggle = (id) => {
    const updated = clauses.map((c) => (c.id === id ? { ...c, active: !c.active } : c));
    onClausesChange(updated);
  };

  // Cambio de opción predefinida (ej. SHINC vs SHEX)
  const handleOptionSelect = (clauseId, optionId) => {
    const updated = clauses.map((c) => {
      if (c.id === clauseId && Array.isArray(c.options)) {
        const selected = c.options.find((o) => o.id === optionId);
        return {
          ...c,
          selectedOption: optionId,
          text: selected ? selected.text : c.text,
        };
      }
      return c;
    });
    onClausesChange(updated);
  };

  // Iniciar edición inline
  const handleStartEdit = (clause) => {
    setEditingClauseId(clause.id);
    setTempEditText(clause.text);
  };

  // Guardar edición inline
  const handleSaveEdit = (clauseId) => {
    const updated = clauses.map((c) => (c.id === clauseId ? { ...c, text: tempEditText } : c));
    onClausesChange(updated);
    setEditingClauseId(null);
  };

  // Cancelar edición inline
  const handleCancelEdit = () => {
    setEditingClauseId(null);
    setTempEditText('');
  };

  // Restaurar texto original
  const handleResetOriginal = (clauseId) => {
    const updated = clauses.map((c) => {
      if (c.id === clauseId) {
        return { ...c, text: c.defaultText };
      }
      return c;
    });
    onClausesChange(updated);
  };

  // Añadir nuevo Rider personalizado
  const handleAddCustomRider = (e) => {
    e.preventDefault();
    if (!riderTitle.trim() || !riderText.trim()) return;
    const newRider = {
      id: `rider_${Date.now()}`,
      number: clauses.length + 1,
      title: riderTitle.trim(),
      category: 'rider',
      active: true,
      text: riderText.trim(),
      defaultText: riderText.trim(),
      options: null,
      selectedOption: null,
      custom: true,
    };
    onClausesChange([...clauses, newRider]);
    setRiderTitle('');
    setRiderText('');
    setShowAddRider(false);
  };

  // Eliminar Rider personalizado
  const handleDeleteRider = (clauseId) => {
    const updated = clauses.filter((c) => c.id !== clauseId);
    onClausesChange(updated);
  };

  return (
    <div
      id="clause-constructor-panel"
      className="bg-slate-50 border border-slate-300 rounded-2xl p-4 sm:p-5 flex flex-col gap-4 text-xs shadow-md print:hidden"
    >
      {/* 1. Selector de Rol Comercial */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <i className="fa-solid fa-user-tag text-blue-600"></i>
            {isEn ? 'Commercial Perspective / Role:' : 'Perspectiva Contractual / Rol:'}
          </span>
          <span className="text-[10px] text-slate-500 font-mono">
            {userRole === 'OWNER' ? (isEn ? 'Shipowner View' : 'Vista Armador') : (isEn ? 'Charterer View' : 'Vista Fletador')}
          </span>
        </div>
        <div
          role="radiogroup"
          aria-label="Selector de Rol Contractual"
          className="grid grid-cols-2 gap-2 p-1 bg-white rounded-xl border border-slate-200 shadow-inner"
        >
          <button
            type="button"
            id="role-btn-owner"
            aria-pressed={userRole === 'OWNER'}
            onClick={() => onRoleChange('OWNER')}
            className={`py-2 px-3 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 transition-all ${
              userRole === 'OWNER'
                ? 'bg-blue-700 text-white shadow-md ring-2 ring-blue-400'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <i className="fa-solid fa-anchor"></i>
            <span>{isEn ? 'Disponent Owner' : 'Soy Armador / Owner'}</span>
          </button>
          <button
            type="button"
            id="role-btn-charterer"
            aria-pressed={userRole === 'CHARTERER'}
            onClick={() => onRoleChange('CHARTERER')}
            className={`py-2 px-3 rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 transition-all ${
              userRole === 'CHARTERER'
                ? 'bg-indigo-700 text-white shadow-md ring-2 ring-indigo-400'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
            }`}
          >
            <i className="fa-solid fa-file-contract"></i>
            <span>{isEn ? 'Charterer' : 'Soy Fletador / Charterer'}</span>
          </button>
        </div>
      </div>

      {/* 2. Medidor de Blindaje Contractual */}
      <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-base">🛡️</span>
            <div>
              <h4 className="font-black text-slate-900 text-xs uppercase tracking-tight">
                {isEn ? 'Contractual Shielding Level' : 'Blindaje Contractual'}
              </h4>
              <span className="text-[10px] text-slate-500">
                {isEn ? 'Real-time deterministic assessment' : 'Evaluación determinista en tiempo real'}
              </span>
            </div>
          </div>
          <div className="text-right">
            <span
              id="shielding-score-badge"
              className={`text-lg font-black font-mono ${
                score >= 80 ? 'text-emerald-700' : score >= 50 ? 'text-amber-600' : 'text-rose-600'
              }`}
            >
              {score}%
            </span>
          </div>
        </div>

        {/* Barra de progreso */}
        <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
          <div
            className={`h-2 transition-all duration-300 rounded-full ${
              score >= 80 ? 'bg-emerald-600' : score >= 50 ? 'bg-amber-500' : 'bg-rose-600'
            }`}
            style={{ width: `${score}%` }}
          />
        </div>

        {/* Contadores */}
        <div className="flex items-center justify-between text-[10px] font-mono pt-1 text-slate-600">
          <span className="inline-flex items-center gap-1 text-rose-700 font-bold">
            <span className="w-2 h-2 rounded-full bg-rose-600 inline-block"></span>
            {criticalCount} {isEn ? 'Critical' : 'Críticas'}
          </span>
          <span className="inline-flex items-center gap-1 text-amber-700 font-bold">
            <span className="w-2 h-2 rounded-full bg-amber-500 inline-block"></span>
            {warningCount} {isEn ? 'Warnings' : 'Advertencias'}
          </span>
          <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
            <span className="w-2 h-2 rounded-full bg-emerald-600 inline-block"></span>
            {protectiveCount} {isEn ? 'Protective' : 'Te protegen'}
          </span>
        </div>
      </div>

      {/* 3. Acciones Globales: Auditar con MADRE y Añadir Rider */}
      <div className="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          id="btn-audit-clauses-madre"
          onClick={onMadreAudit}
          disabled={isAuditing}
          className={`flex-1 py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition ${
            isAuditing
              ? 'bg-teal-700 text-white opacity-80 cursor-wait'
              : 'bg-teal-600 hover:bg-teal-500 text-white'
          }`}
          title="Audita con IA MADRE en DataBridge buscando contradicciones cruzadas"
        >
          {isAuditing ? (
            <>
              <i className="fa-solid fa-spinner fa-spin"></i>
              <span>{isEn ? 'Auditing with MADRE...' : 'Auditando con MADRE...'}</span>
            </>
          ) : (
            <>
              <span className="text-sm">🛡️</span>
              <span>{isEn ? 'Audit Clauses with MADRE' : 'Auditar paquete final con MADRE'}</span>
            </>
          )}
        </button>

        <button
          type="button"
          id="btn-add-clause-rider"
          onClick={() => setShowAddRider(!showAddRider)}
          className="py-2.5 px-3 rounded-xl font-bold text-xs bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 flex items-center justify-center gap-1.5 transition"
        >
          <i className="fa-solid fa-plus text-blue-600"></i>
          <span>{isEn ? '+ Custom Rider' : '+ Añadir Rider'}</span>
        </button>
      </div>

      {/* Formulario desplegable para nuevo Rider */}
      {showAddRider && (
        <form
          onSubmit={handleAddCustomRider}
          className="bg-white p-3 rounded-xl border border-blue-200 shadow-sm flex flex-col gap-2"
        >
          <h5 className="font-bold text-blue-900 text-[11px] uppercase">
            {isEn ? 'New Custom Rider Clause' : 'Nueva Cláusula Rider Personalizada'}
          </h5>
          <input
            type="text"
            placeholder={isEn ? 'Clause title (e.g. War Risk Exclusion)' : 'Título de la cláusula (ej. Cláusula de Riesgo de Guerra)'}
            value={riderTitle}
            onChange={(e) => setRiderTitle(e.target.value)}
            className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs"
            required
          />
          <textarea
            rows="3"
            placeholder={isEn ? 'Stipulated text...' : 'Texto contractual estipulado...'}
            value={riderText}
            onChange={(e) => setRiderText(e.target.value)}
            className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md text-xs font-mono"
            required
          />
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowAddRider(false)}
              className="px-2.5 py-1 rounded text-slate-600 hover:bg-slate-100"
            >
              {isEn ? 'Cancel' : 'Cancelar'}
            </button>
            <button
              type="submit"
              className="px-3 py-1 bg-blue-600 text-white rounded font-bold hover:bg-blue-500 shadow-xs"
            >
              {isEn ? 'Add Rider' : 'Incorporar'}
            </button>
          </div>
        </form>
      )}

      {/* 4. Resumen Ejecutivo devuelto por MADRE (Capa 2) o Tarjeta de Error */}
      {normalizedMadre?.error && (
        <div
          id="madre-audit-error-card"
          className="bg-rose-50 border-2 border-rose-300 rounded-xl p-3.5 shadow-sm flex items-start gap-2.5 text-rose-900"
        >
          <span className="text-base text-rose-600 shrink-0">⚠️</span>
          <div>
            <span className="font-bold text-xs uppercase block text-rose-950">
              {isEn ? 'MADRE Audit Connection Notice' : 'Aviso de Auditoría MADRE DataBridge'}
            </span>
            <p className="text-[11px] text-rose-800 leading-relaxed mt-0.5">
              {normalizedMadre.message || (isEn ? 'Could not reach MADRE DataBridge. Check network or retry.' : 'No se pudo conectar con MADRE DataBridge. Verifique la conexión o reintente.')}
            </p>
          </div>
        </div>
      )}

      {normalizedMadre && !normalizedMadre.error && (
        <div
          id="madre-clause-audit-card"
          className="bg-gradient-to-br from-teal-50 to-emerald-50 border-2 border-teal-300 rounded-xl p-3.5 shadow-sm flex flex-col gap-2"
        >
          <div className="flex items-center justify-between border-b border-teal-200 pb-2">
            <span className="font-black text-teal-950 text-xs flex items-center gap-1.5 uppercase tracking-wide">
              <span>🛡️</span>
              <span>{isEn ? 'MADRE Strategic Clause Audit' : 'Auditoría Estratégica MADRE (DataBridge)'}</span>
            </span>
            <div className="flex items-center gap-1.5">
              {typeof normalizedMadre.protectionScore === 'number' && (
                <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-300">
                  {normalizedMadre.protectionScore}%
                </span>
              )}
              <span className={`text-[10px] font-bold font-mono px-2 py-0.5 rounded uppercase border ${
                ['critical', 'high'].includes(normalizedMadre.overallRisk)
                  ? 'bg-rose-100 text-rose-900 border-rose-300'
                  : ['warning', 'medium'].includes(normalizedMadre.overallRisk)
                    ? 'bg-amber-100 text-amber-900 border-amber-300'
                    : 'bg-teal-100 text-teal-900 border-teal-300'
              }`}>
                {normalizedMadre.overallRisk.toUpperCase()}
              </span>
            </div>
          </div>
          <p className="text-xs text-teal-950 leading-relaxed whitespace-pre-line font-medium">
            {normalizedMadre.summary}
          </p>
          {Array.isArray(normalizedMadre.alerts) && normalizedMadre.alerts.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <span className="text-[10px] font-black uppercase text-teal-900 block">
                {isEn ? 'Specific Contractual Findings:' : 'Hallazgos Específicos Detectados:'}
              </span>
              {normalizedMadre.alerts.map((al, idx) => (
                <div
                  key={idx}
                  className={`p-2 rounded border text-[11px] flex items-start gap-1.5 ${
                    al.severity === 'critical'
                      ? 'bg-rose-50/90 border-rose-200 text-rose-950'
                      : 'bg-white/80 border-teal-200 text-slate-800'
                  }`}
                >
                  <span className={al.severity === 'critical' ? 'text-rose-600 font-bold' : 'text-amber-600 font-bold'}>
                    {al.severity === 'critical' ? '🛑' : '⚠️'}
                  </span>
                  <div>
                    <strong className={al.severity === 'critical' ? 'text-rose-900' : 'text-teal-900'}>
                      {al.clauseId ? `[${al.clauseId}] ` : ''}
                      {al.title ? `${al.title}: ` : ''}
                    </strong>
                    <span>{al.message}</span>
                    {al.recommendation && (
                      <p className={`text-[10px] font-semibold mt-0.5 ${al.severity === 'critical' ? 'text-rose-800' : 'text-teal-800'}`}>
                        💡 {isEn ? 'Recommendation:' : 'Sugerencia:'} {al.recommendation}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5. Catálogo Modular de Cláusulas */}
      <div className="space-y-3">
        {evaluatedClauses.map((clause, index) => {
          const isEditing = editingClauseId === clause.id;
          const madreAlert = normalizedMadre?.alerts?.find?.((a) => a.clauseId === clause.id);

          return (
            <div
              key={clause.id}
              data-clause-id={clause.id}
              className={`rounded-xl border transition-all ${
                clause.active
                  ? 'bg-white border-slate-300 shadow-xs'
                  : 'bg-slate-100 border-slate-200 opacity-60'
              }`}
            >
              {/* Cabecera de la cláusula */}
              <div className="p-3 border-b border-slate-100 flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  {/* Switch ON/OFF */}
                  <label className="relative inline-flex items-center cursor-pointer mt-0.5">
                    <input
                      type="checkbox"
                      checked={clause.active}
                      onChange={() => handleToggle(clause.id)}
                      className="sr-only peer"
                    />
                    <div className="w-8 h-4 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-3 after:w-3.5 after:transition-all peer-checked:bg-blue-600"></div>
                  </label>

                  <div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-bold text-[10px] text-slate-500">
                        #{index + 1}
                      </span>
                      <h5 className="font-bold text-slate-900 text-xs">
                        {clause.title}
                      </h5>
                      {clause.custom && (
                        <span className="px-1.5 py-0.2 rounded bg-purple-50 text-purple-700 border border-purple-200 text-[9px] font-bold">
                          RIDER
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Acciones de edición */}
                <div className="flex items-center gap-1 shrink-0">
                  {!isEditing && (
                    <button
                      type="button"
                      onClick={() => handleStartEdit(clause)}
                      className="text-slate-500 hover:text-blue-700 p-1"
                      title={isEn ? 'Edit clause text inline' : 'Editar texto de la cláusula inline'}
                    >
                      <i className="fa-solid fa-pen text-[11px]"></i>
                    </button>
                  )}
                  {clause.text !== clause.defaultText && (
                    <button
                      type="button"
                      onClick={() => handleResetOriginal(clause.id)}
                      className="text-slate-500 hover:text-amber-700 p-1"
                      title={isEn ? 'Restore original wording' : 'Restaurar texto original'}
                    >
                      <i className="fa-solid fa-rotate-left text-[11px]"></i>
                    </button>
                  )}
                  {clause.custom && (
                    <button
                      type="button"
                      onClick={() => handleDeleteRider(clause.id)}
                      className="text-slate-400 hover:text-rose-600 p-1"
                      title={isEn ? 'Delete custom rider' : 'Eliminar Rider'}
                    >
                      <i className="fa-solid fa-trash text-[11px]"></i>
                    </button>
                  )}
                </div>
              </div>

              {/* Selector de Opciones Rápidas (si aplica) */}
              {Array.isArray(clause.options) && clause.options.length > 0 && (
                <div className="px-3 pt-2 flex flex-wrap gap-1.5">
                  {clause.options.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleOptionSelect(clause.id, opt.id)}
                      className={`px-2 py-1 rounded text-[10px] font-bold transition border ${
                        clause.selectedOption === opt.id
                          ? 'bg-blue-50 border-blue-400 text-blue-900 shadow-xs'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}

              {/* Tarjeta de Semáforo de Riesgo en Tiempo Real (Capa 1) */}
              <div className="p-3 pt-2">
                <div
                  className={`p-2 rounded-lg border text-[11px] leading-relaxed flex items-start gap-2 ${
                    clause.risk.level === 'verde'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : clause.risk.level === 'ambar'
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : 'bg-rose-50 border-rose-200 text-rose-950'
                  }`}
                >
                  <span className="shrink-0 text-sm">
                    {clause.risk.level === 'verde' ? '🟢' : clause.risk.level === 'ambar' ? '🟡' : '🔴'}
                  </span>
                  <div>
                    <span className="font-bold block uppercase text-[10px]">
                      {clause.risk.label}
                    </span>
                    <span>{clause.risk.impact}</span>
                  </div>
                </div>

                {/* Distintivo de Auditoría MADRE si aplica a esta cláusula */}
                {madreAlert && (
                  <div className={`mt-2 rounded p-2 text-[10px] flex items-start gap-1.5 border ${
                    madreAlert.severity === 'critical'
                      ? 'bg-rose-50 border-rose-300 text-rose-950'
                      : 'bg-teal-50 border-teal-300 text-teal-950'
                  }`}>
                    <span className="font-bold shrink-0">🛡️ {isEn ? '[MADRE Finding]:' : '[Auditoría MADRE]:'}</span>
                    <div>
                      <span>{madreAlert.message}</span>
                      {madreAlert.recommendation && (
                        <p className="font-medium mt-0.5 opacity-90">
                          💡 {madreAlert.recommendation}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Texto de la cláusula (Visualización o Edición Inline) */}
                <div className="mt-2 text-slate-700 font-mono text-[10px] bg-slate-50 p-2.5 rounded-lg border border-slate-200 leading-normal">
                  {isEditing ? (
                    <div className="space-y-2">
                      <textarea
                        rows="3"
                        value={tempEditText}
                        onChange={(e) => setTempEditText(e.target.value)}
                        className="w-full p-2 border border-blue-400 rounded bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-1 focus:ring-blue-500"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={handleCancelEdit}
                          className="px-2 py-1 rounded bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10px] font-bold"
                        >
                          {isEn ? 'Cancel' : 'Cancelar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(clause.id)}
                          className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-bold shadow-xs"
                        >
                          {isEn ? 'Save' : 'Guardar'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <span>{clause.text}</span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default ClauseConstructorPanel;

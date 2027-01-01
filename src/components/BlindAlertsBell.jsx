import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { isAuthEventAuthenticated } from '../utils/sessionGuard.mjs';
import { createPortal } from 'react-dom';
import { useCommercialPortalLang, tPortal } from '../i18n/commercialPortalI18n.mjs';
import {
  fetchBlindAlerts,
  markBlindAlertRead,
  markAllBlindAlertsRead,
} from '../services/blindAlertsService.mjs';

function safeText(val, fallback = '—') {
  if (val === null || val === undefined || val === '') return fallback;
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
    const extracted =
      val.vesselName ||
      val.vessel_name ||
      val.name ||
      val.label ||
      val.portName ||
      val.port_name ||
      val.reference ||
      val.referenceCode ||
      val.reference_code ||
      val.code ||
      val.title ||
      '';
    return extracted ? String(extracted).trim() : fallback;
  }
  return fallback;
}

function formatRelativeTime(dateStr, lang) {
  if (!dateStr) return '—';
  try {
    const d = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return tPortal('Ahora mismo', lang);
    if (diffMins < 60) return `${diffMins}m`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays}d`;
    return d.toLocaleDateString(lang === 'en' ? 'en-US' : lang === 'fr' ? 'fr-FR' : 'es-ES', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export default function BlindAlertsBell({ userRole = 'BROKER', onSelectAlert }) {
  const { lang } = useCommercialPortalLang();

  // State hooks
  const [isOpen, setIsOpen] = useState(false);
  const [filterUnreadOnly, setFilterUnreadOnly] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  // Load alerts callback
  const loadAlerts = useCallback(
    async (unreadOnly = false) => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetchBlindAlerts({ unreadOnly, limit: 40 }, { role: userRole });
        if (res?.success) {
          setAlerts(res.alerts || []);
          setUnreadCount(res.unreadCount || 0);
        } else {
          setErrorMsg(res?.error || tPortal('Error al cargar alertas', lang));
        }
      } catch (err) {
        setErrorMsg(err.message || tPortal('Error al cargar alertas', lang));
      } finally {
        setIsLoading(false);
      }
    },
    [userRole, lang]
  );

  // Initial load on mount & reactive sync with auth
  useEffect(() => {
    loadAlerts(false);
    const handleAuthChanged = (e) => {
      const isAuthenticated = typeof window !== 'undefined' && typeof window.isAuthEventAuthenticated === 'function'
        ? window.isAuthEventAuthenticated(e)
        : isAuthEventAuthenticated(e);
      if (isAuthenticated) {
        loadAlerts(false);
      } else {
        setAlerts([]);
        setUnreadCount(0);
        setErrorMsg(null);
      }
    };
    window.addEventListener('seacharter:auth-changed', handleAuthChanged);
    return () => window.removeEventListener('seacharter:auth-changed', handleAuthChanged);
  }, [userRole, loadAlerts]);

  // Handle open drawer
  const handleOpen = useCallback(() => {
    setIsOpen(true);
    loadAlerts(filterUnreadOnly);
  }, [loadAlerts, filterUnreadOnly]);

  // Handle close drawer
  const handleClose = useCallback(() => {
    setIsOpen(false);
  }, []);

  // Handle ESC key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        handleClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, handleClose]);

  // Mark single alert read
  const handleMarkRead = useCallback(
    async (alertId) => {
      try {
        await markBlindAlertRead(alertId, { role: userRole });
        setAlerts((prev) =>
          prev.map((a) => (a.id === alertId ? { ...a, is_read: true } : a))
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      } catch (err) {
        console.error('[BlindAlertsBell] Mark read error:', err);
      }
    },
    [userRole]
  );

  // Mark all read
  const handleMarkAllRead = useCallback(async () => {
    try {
      setIsLoading(true);
      await markAllBlindAlertsRead({ role: userRole });
      setAlerts((prev) => prev.map((a) => ({ ...a, is_read: true })));
      setUnreadCount(0);
    } catch (err) {
      console.error('[BlindAlertsBell] Mark all read error:', err);
    } finally {
      setIsLoading(false);
    }
  }, [userRole]);

  // Handle click on alert target
  const handleSelectAlert = useCallback(
    async (alert) => {
      if (!alert.is_read) {
        handleMarkRead(alert.id);
      }
      handleClose();
      if (typeof onSelectAlert === 'function') {
        onSelectAlert(alert);
      }
    },
    [handleMarkRead, handleClose, onSelectAlert]
  );

  // Filtered alerts
  const displayAlerts = useMemo(() => {
    if (!filterUnreadOnly) return alerts;
    return alerts.filter((a) => !a.is_read);
  }, [alerts, filterUnreadOnly]);

  // High contrast button style rules
  const stylesCta = `
    html body #blind-alerts-drawer-root button.ba-cta-blue,
    html body.theme-light #blind-alerts-drawer-root button.ba-cta-blue,
    [data-theme="light"] #blind-alerts-drawer-root button.ba-cta-blue {
      background-color: #eff6ff !important;
      border: 2px solid #1d4ed8 !important;
      color: #1d4ed8 !important;
    }
    html body #blind-alerts-drawer-root button.ba-cta-emerald,
    html body.theme-light #blind-alerts-drawer-root button.ba-cta-emerald,
    [data-theme="light"] #blind-alerts-drawer-root button.ba-cta-emerald {
      background-color: #ecfdf5 !important;
      border: 2px solid #047857 !important;
      color: #047857 !important;
    }
    html body #blind-alerts-drawer-root button.ba-cta-amber,
    html body.theme-light #blind-alerts-drawer-root button.ba-cta-amber,
    [data-theme="light"] #blind-alerts-drawer-root button.ba-cta-amber {
      background-color: #fffbeb !important;
      border: 2px solid #b45309 !important;
      color: #b45309 !important;
    }
    html body #blind-alerts-drawer-root button.ba-cta-slate,
    html body.theme-light #blind-alerts-drawer-root button.ba-cta-slate,
    [data-theme="light"] #blind-alerts-drawer-root button.ba-cta-slate {
      background-color: #f8fafc !important;
      border: 2px solid #0f172a !important;
      color: #0f172a !important;
    }
  `;

  return (
    <>
      {/* Bell Trigger Button in Header */}
      <button
        type="button"
        onClick={handleOpen}
        className="relative px-3 py-1.5 text-xs font-bold rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 shadow-2xs transition cursor-pointer flex items-center gap-1.5"
        title={tPortal('Centro de Alertas Ciegas', lang)}
      >
        <span className="text-sm">🔔</span>
        <span className="hidden sm:inline">{tPortal('Alertas', lang)}</span>
        {unreadCount > 0 && (
          <span
            className="inline-flex items-center justify-center font-extrabold text-[11px] px-1.5 py-0.2 rounded-full"
            style={{
              backgroundColor: '#fee2e2',
              color: '#b91c1c',
              border: '1px solid #dc2626',
            }}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* Slide-over Drawer Portaled to Body */}
      {isOpen &&
        createPortal(
          <div
            id="blind-alerts-drawer-root"
            onClick={handleClose}
            className="fixed inset-0 flex justify-end transition-opacity animate-fade-in backdrop-blur-xs"
            style={{ zIndex: 99999, backgroundColor: 'rgba(15, 23, 42, 0.25)' }}
          >
            <style>{stylesCta}</style>

            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md sm:max-w-lg h-full bg-white shadow-2xl flex flex-col border-l border-slate-200 text-slate-800 transition-all duration-200"
            >
              {/* Header */}
              <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-2.5">
                  <span className="text-xl">🔔</span>
                  <div>
                    <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
                      <span>{tPortal('Alertas Comerciales', lang)}</span>
                      {unreadCount > 0 && (
                        <span
                          className="text-[10px] font-bold px-1.5 py-0.5 rounded-full"
                          style={{
                            backgroundColor: '#fee2e2',
                            color: '#b91c1c',
                            border: '1px solid #dc2626',
                          }}
                        >
                          {unreadCount} {tPortal('pendientes', lang)}
                        </span>
                      )}
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      {tPortal('Notificaciones ciegas y cambios de estado', lang)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => loadAlerts(filterUnreadOnly)}
                    disabled={isLoading}
                    className="ba-cta-slate px-2.5 py-1 text-xs font-bold rounded-lg cursor-pointer transition flex items-center gap-1"
                    style={{
                      backgroundColor: '#f8fafc',
                      border: '2px solid #0f172a',
                      color: '#0f172a',
                    }}
                    title={tPortal('Actualizar', lang)}
                  >
                    <span>🔄</span>
                    <span className="hidden sm:inline">{tPortal('Actualizar', lang)}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleClose}
                    className="ba-cta-slate px-2.5 py-1 text-xs font-bold rounded-lg cursor-pointer transition"
                    style={{
                      backgroundColor: '#f8fafc',
                      border: '2px solid #0f172a',
                      color: '#0f172a',
                    }}
                    title={tPortal('Cerrar', lang)}
                  >
                    ✕ {tPortal('Cerrar', lang)}
                  </button>
                </div>
              </div>

              {/* Zero-Leak Security Badge for Charterers */}
              {userRole === 'CHARTERER' && (
                <div
                  className="px-5 py-2 text-xs font-bold flex items-center gap-2 border-b"
                  style={{
                    backgroundColor: '#eff6ff',
                    borderColor: '#bfdbfe',
                    color: '#1d4ed8',
                  }}
                >
                  <span>🔒</span>
                  <span>{tPortal('Modo Zero-Leak Activo: Nombres y contactos de buque blindados hasta On Subs.', lang)}</span>
                </div>
              )}

              {/* Toolbar: Filters & Mark All Read */}
              <div className="px-5 py-2.5 border-b border-slate-200 bg-white flex items-center justify-between gap-2 shrink-0 flex-wrap">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setFilterUnreadOnly(false);
                      loadAlerts(false);
                    }}
                    className="px-2.5 py-1 text-xs font-bold rounded-md cursor-pointer transition"
                    style={
                      !filterUnreadOnly
                        ? {
                            backgroundColor: '#eff6ff',
                            border: '2px solid #1d4ed8',
                            color: '#1d4ed8',
                          }
                        : {
                            backgroundColor: '#f8fafc',
                            border: '1px solid #cbd5e1',
                            color: '#475569',
                          }
                    }
                  >
                    {tPortal('Todas', lang)}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setFilterUnreadOnly(true);
                      loadAlerts(true);
                    }}
                    className="px-2.5 py-1 text-xs font-bold rounded-md cursor-pointer transition"
                    style={
                      filterUnreadOnly
                        ? {
                            backgroundColor: '#eff6ff',
                            border: '2px solid #1d4ed8',
                            color: '#1d4ed8',
                          }
                        : {
                            backgroundColor: '#f8fafc',
                            border: '1px solid #cbd5e1',
                            color: '#475569',
                          }
                    }
                  >
                    {tPortal('No leídas', lang)} {unreadCount > 0 && `(${unreadCount})`}
                  </button>
                </div>

                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    disabled={isLoading}
                    className="ba-cta-emerald px-2.5 py-1 text-xs font-bold rounded-md cursor-pointer transition flex items-center gap-1"
                    style={{
                      backgroundColor: '#ecfdf5',
                      border: '2px solid #047857',
                      color: '#047857',
                    }}
                  >
                    <span>✓</span>
                    <span>{tPortal('Marcar todo leído', lang)}</span>
                  </button>
                )}
              </div>

              {/* Error banner */}
              {errorMsg && (
                <div
                  className="mx-5 my-3 p-2.5 rounded-lg text-xs font-medium border"
                  style={{
                    backgroundColor: '#fff1f2',
                    borderColor: '#fecdd3',
                    color: '#be123c',
                  }}
                >
                  ⚠️ {errorMsg}
                </div>
              )}

              {/* Alerts List */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {isLoading && displayAlerts.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-400">
                    <span className="inline-block animate-spin mr-2">⏳</span>
                    {tPortal('Cargando alertas...', lang)}
                  </div>
                ) : displayAlerts.length === 0 ? (
                  <div className="p-8 text-center text-slate-400 text-xs">
                    <div className="text-3xl mb-2">📭</div>
                    <div className="font-bold text-slate-600 mb-1">
                      {filterUnreadOnly
                        ? tPortal('No hay alertas no leídas', lang)
                        : tPortal('Bandeja de alertas vacía', lang)}
                    </div>
                    <div>{tPortal('Las actualizaciones de ofertas y plancha aparecerán aquí.', lang)}</div>
                  </div>
                ) : (
                  displayAlerts.map((alert) => {
                    const isNeg = alert.module === 'NEGOTIATION';
                    const isUnread = !alert.is_read;

                    return (
                      <div
                        key={alert.id}
                        className={`p-3.5 rounded-xl border transition-all ${
                          isUnread
                            ? 'bg-slate-50/80 border-slate-300 shadow-2xs'
                            : 'bg-white border-slate-200 opacity-90'
                        }`}
                      >
                        {/* Top row: Chip, Ref, Relative Time */}
                        <div className="flex items-center justify-between gap-2 mb-1.5 flex-wrap">
                          <div className="flex items-center gap-1.5">
                            {/* Module Chip */}
                            <span
                              className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full"
                              style={
                                isNeg
                                  ? {
                                      backgroundColor: '#eff6ff',
                                      border: '1px solid #bfdbfe',
                                      color: '#1d4ed8',
                                    }
                                  : {
                                      backgroundColor: '#ecfdf5',
                                      border: '1px solid #a7f3d0',
                                      color: '#047857',
                                    }
                              }
                            >
                              {isNeg
                                ? `⏱️ ${tPortal('Negociación', lang)}`
                                : `📋 ${tPortal('Post-Fixture', lang)}`}
                            </span>

                            {/* Reference code */}
                            <span className="font-mono text-xs font-bold text-slate-700">
                              {safeText(alert.reference_code || alert.cargo_id)}
                            </span>

                            {/* Unread indicator dot */}
                            {isUnread && (
                              <span
                                className="w-2 h-2 rounded-full inline-block"
                                style={{ backgroundColor: '#2563eb' }}
                                title={tPortal('No leída', lang)}
                              />
                            )}
                          </div>

                          <span className="text-[11px] text-slate-400 font-mono">
                            {formatRelativeTime(alert.created_at, lang)}
                          </span>
                        </div>

                        {/* Title */}
                        <h3 className="text-xs font-bold text-slate-900 mb-1">
                          {safeText(alert.title)}
                        </h3>

                        {/* Message */}
                        <p className="text-xs text-slate-600 leading-relaxed mb-2.5">
                          {safeText(alert.message)}
                        </p>

                        {/* Footer CTA */}
                        <div className="flex items-center justify-between pt-2 border-t border-slate-100 gap-2">
                          <button
                            type="button"
                            onClick={() => handleSelectAlert(alert)}
                            className="ba-cta-blue px-2.5 py-1 text-xs font-bold rounded-lg cursor-pointer transition flex items-center gap-1"
                            style={{
                              backgroundColor: '#eff6ff',
                              border: '2px solid #1d4ed8',
                              color: '#1d4ed8',
                            }}
                          >
                            <span>{tPortal('Abrir expediente', lang)}</span>
                            <span>→</span>
                          </button>

                          {isUnread && (
                            <button
                              type="button"
                              onClick={() => handleMarkRead(alert.id)}
                              className="text-[11px] text-slate-400 hover:text-slate-600 underline cursor-pointer"
                            >
                              {tPortal('Marcar como leída', lang)}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}

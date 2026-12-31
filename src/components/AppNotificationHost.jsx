import React, { useEffect, useState, useCallback } from 'react';
import {
  subscribeToasts,
  subscribeConfirm,
  classifyAlertMessage,
  notifyApp
} from '../utils/appNotifier.mjs';

const TYPE_CONFIG = {
  success: {
    borderTop: 'border-t-emerald-600',
    iconBox: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
    iconClass: 'fa-circle-check',
    acceptBtn: 'bg-emerald-600 hover:bg-emerald-700'
  },
  error: {
    borderTop: 'border-t-rose-600',
    iconBox: 'bg-rose-50 text-rose-700 border border-rose-200',
    iconClass: 'fa-triangle-exclamation',
    acceptBtn: 'bg-rose-600 hover:bg-rose-700'
  },
  danger: {
    borderTop: 'border-t-rose-600',
    iconBox: 'bg-rose-50 text-rose-700 border border-rose-200',
    iconClass: 'fa-triangle-exclamation',
    acceptBtn: 'bg-rose-600 hover:bg-rose-700'
  },
  warning: {
    borderTop: 'border-t-amber-500',
    iconBox: 'bg-amber-50 text-amber-800 border border-amber-200',
    iconClass: 'fa-triangle-exclamation',
    acceptBtn: 'bg-amber-600 hover:bg-amber-700'
  },
  info: {
    borderTop: 'border-t-indigo-600',
    iconBox: 'bg-indigo-50 text-indigo-700 border border-indigo-200',
    iconClass: 'fa-circle-info',
    acceptBtn: 'bg-indigo-600 hover:bg-indigo-700'
  },
  confirm: {
    borderTop: 'border-t-indigo-600',
    iconBox: 'bg-indigo-50 text-indigo-700 border border-indigo-200',
    iconClass: 'fa-circle-info',
    acceptBtn: 'bg-indigo-600 hover:bg-indigo-700'
  }
};

export default function AppNotificationHost() {
  const [isPrimaryHost, setIsPrimaryHost] = useState(false);
  const [queue, setQueue] = useState([]);

  // Duplicate host guard & safe window.alert redirection bridge
  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (window.__seacharterNotificationHostActive) {
      return;
    }
    window.__seacharterNotificationHostActive = true;
    setIsPrimaryHost(true);

    if (!window.__seacharterNativeAlert) {
      window.__seacharterNativeAlert = window.alert;
    }

    window.alert = (msg) => {
      const text = String(msg ?? '');
      const type = classifyAlertMessage(text);
      notifyApp({
        type,
        title:
          type === 'error'
            ? 'Error'
            : type === 'success'
            ? 'Éxito'
            : type === 'warning'
            ? 'Aviso'
            : 'Notificación',
        message: text
      });
    };

    return () => {
      window.__seacharterNotificationHostActive = false;
      if (window.__seacharterNativeAlert) {
        window.alert = window.__seacharterNativeAlert;
      }
    };
  }, []);

  // Subscription to toast & confirm events (FIFO queue)
  useEffect(() => {
    if (!isPrimaryHost) return;

    const unsubToasts = subscribeToasts(({ action, toast, id }) => {
      if (action === 'add' && toast) {
        setQueue((prev) => [...prev, { ...toast, isConfirm: false }]);
      } else if (action === 'dismiss' && id) {
        setQueue((prev) => prev.filter((item) => item.id !== id));
      }
    });

    const unsubConfirm = subscribeConfirm(({ action, modal, id }) => {
      if (action === 'open' && modal) {
        setQueue((prev) => [...prev, { ...modal, isConfirm: true }]);
      } else if (action === 'close' && id) {
        setQueue((prev) => prev.filter((item) => item.id !== id));
      }
    });

    return () => {
      unsubToasts();
      unsubConfirm();
    };
  }, [isPrimaryHost]);

  const activeDialog = queue[0];

  const handleAceptar = useCallback(() => {
    if (!activeDialog) return;
    if (activeDialog.isConfirm && typeof activeDialog.resolve === 'function') {
      activeDialog.resolve(true);
    }
    setQueue((prev) => prev.filter((item) => item.id !== activeDialog.id));
  }, [activeDialog]);

  const handleCancelar = useCallback(() => {
    if (!activeDialog) return;
    if (activeDialog.isConfirm && typeof activeDialog.resolve === 'function') {
      activeDialog.resolve(false);
    }
    setQueue((prev) => prev.filter((item) => item.id !== activeDialog.id));
  }, [activeDialog]);

  const handleConfirmar = useCallback(() => {
    if (!activeDialog) return;
    if (activeDialog.isConfirm && typeof activeDialog.resolve === 'function') {
      activeDialog.resolve(true);
    }
    setQueue((prev) => prev.filter((item) => item.id !== activeDialog.id));
  }, [activeDialog]);

  // Keyboard Enter / Escape handling (no auto-close)
  useEffect(() => {
    if (!activeDialog) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (activeDialog.isConfirm) {
          handleCancelar();
        } else {
          handleAceptar();
        }
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (activeDialog.isConfirm) {
          handleConfirmar();
        } else {
          handleAceptar();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeDialog, handleAceptar, handleCancelar, handleConfirmar]);

  if (!isPrimaryHost || !activeDialog) {
    return null;
  }

  const isDanger = activeDialog.variant === 'danger' || activeDialog.type === 'danger' || activeDialog.type === 'error';
  const isSuccess = activeDialog.variant === 'success' || activeDialog.type === 'success';
  const rawType = activeDialog.type || (isDanger ? 'error' : isSuccess ? 'success' : (activeDialog.isConfirm ? 'confirm' : 'info'));
  const config = TYPE_CONFIG[rawType] || TYPE_CONFIG.info;

  return (
    <div
      id="seacharter-modal-overlay"
      data-modal-backdrop="true"
      data-plan-gate-exempt="true"
      data-allow-charterer-60="true"
      className="sc-modal-backdrop fixed inset-0 z-[10000] bg-slate-900/40 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          if (activeDialog.isConfirm) {
            handleCancelar();
          } else {
            handleAceptar();
          }
        }
      }}
    >
      <div
        id="seacharter-modal-card"
        data-plan-gate-exempt="true"
        data-allow-charterer-60="true"
        className={`bg-white border border-slate-200 border-t-4 rounded-2xl shadow-2xl max-w-lg w-full p-6 text-slate-900 space-y-5 ${config.borderTop}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-4">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${config.iconBox}`}
          >
            <i className={`fa-solid ${config.iconClass} text-lg`} aria-hidden="true"></i>
          </div>

          <div className="flex-1 min-w-0">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
              SEACHARTER CORE PRO
            </div>
            <h3
              id="app-modal-title"
              className="text-base font-black text-slate-900 leading-snug mt-0.5"
            >
              {activeDialog.title || (activeDialog.isConfirm ? 'Confirmación requerida' : 'Notificación')}
            </h3>
            <p className="text-sm font-medium text-slate-700 leading-relaxed whitespace-pre-line break-words mt-2">
              {activeDialog.message}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-2">
          {activeDialog.isConfirm ? (
            <>
              <button
                type="button"
                id="btn-confirm-modal-cancel"
                data-plan-gate-exempt="true"
                data-allow-charterer-60="true"
                onClick={handleCancelar}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-semibold cursor-pointer transition-colors"
              >
                {activeDialog.cancelText || 'Cancelar'}
              </button>
              <button
                type="button"
                id="btn-confirm-modal-confirm"
                data-solid-action="true"
                data-plan-gate-exempt="true"
                data-allow-charterer-60="true"
                onClick={handleConfirmar}
                style={{
                  color: '#ffffff',
                  backgroundColor: isDanger ? '#e11d48' : isSuccess ? '#059669' : '#4f46e5'
                }}
                className={`px-4 py-2 rounded-xl text-white text-xs font-bold cursor-pointer transition-colors shadow-xs ${
                  isDanger
                    ? 'sc-btn-solid-rose bg-rose-600 hover:bg-rose-700'
                    : isSuccess
                    ? 'sc-btn-solid-emerald bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {activeDialog.confirmText || (isDanger ? 'Eliminar' : 'Confirmar')}
              </button>
            </>
          ) : (
            <button
              type="button"
              id="btn-modal-accept"
              data-solid-action="true"
              data-plan-gate-exempt="true"
              data-allow-charterer-60="true"
              onClick={handleAceptar}
              style={{
                color: '#ffffff'
              }}
              className={`px-5 py-2.5 rounded-xl text-white text-xs font-bold cursor-pointer transition-colors shadow-xs ${config.acceptBtn}`}
            >
              Aceptar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// Global auto-mount helper for browser environments where App.jsx is not root
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const mountGlobalHostIfNeeded = () => {
    if (window.__seacharterNotificationHostActive) return;
    let rootEl = document.getElementById('seacharter-notification-host-root');
    if (!rootEl) {
      rootEl = document.createElement('div');
      rootEl.id = 'seacharter-notification-host-root';
      rootEl.setAttribute('data-plan-gate-exempt', 'true');
      rootEl.setAttribute('data-allow-charterer-60', 'true');
      document.body.appendChild(rootEl);
    }
    import('react-dom/client')
      .then(({ createRoot }) => {
        if (!window.__seacharterNotificationHostActive && rootEl) {
          try {
            const root = createRoot(rootEl);
            root.render(<AppNotificationHost />);
          } catch (_) {}
        }
      })
      .catch(() => {});
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountGlobalHostIfNeeded, { once: true });
  } else {
    mountGlobalHostIfNeeded();
  }
}

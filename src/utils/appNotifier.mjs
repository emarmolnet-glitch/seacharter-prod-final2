/**
 * SeaCharter Core PRO - Global In-App Notification System
 * Unified corporate toasts and in-app confirmation modal utility.
 */

const DEDUPE_WINDOW_MS = 1500;
const recentToasts = new Map();

const toastListeners = new Set();
const confirmListeners = new Set();

/**
 * Classifies an alert message string into an alert type:
 * - 'error': if it mentions error, fallo, denegado, rechazado, HTTP 4xx-5xx, etc.
 * - 'success': if it mentions enviado, guardado, validado, confirmado, descargado, éxito, etc.
 * - 'warning': if it mentions aviso, pendiente, bloqueado, caducado, advertencia, requiere, etc.
 * - 'info': all other cases.
 */
export function classifyAlertMessage(text) {
  const msg = String(text ?? '').toLowerCase();

  // 1. Error detection
  if (
    msg.includes('error') ||
    msg.includes('fallo') ||
    msg.includes('falló') ||
    msg.includes('denegad') ||
    msg.includes('rechazad') ||
    msg.includes('no permitid') ||
    msg.includes('prohibid') ||
    msg.includes('unauthorized') ||
    msg.includes('forbidden') ||
    msg.includes('failed') ||
    msg.includes('failure') ||
    /\b[45]\d{2}\b/.test(msg)
  ) {
    return 'error';
  }

  // 2. Warning detection (takes precedence over success for phrases like "Aviso: guardado solo en local" or "Confirmación pendiente")
  if (
    msg.includes('aviso') ||
    msg.includes('pendiente') ||
    msg.includes('bloquead') ||
    msg.includes('caducad') ||
    msg.includes('advertencia') ||
    msg.includes('requier') ||
    msg.includes('warning') ||
    msg.includes('caution') ||
    msg.includes('atenci')
  ) {
    return 'warning';
  }

  // 3. Success detection
  if (
    msg.includes('enviad') ||
    msg.includes('guardad') ||
    msg.includes('validad') ||
    msg.includes('confirmad') ||
    msg.includes('descargad') ||
    msg.includes('transmitid') ||
    msg.includes('copiad') ||
    msg.includes('éxito') ||
    msg.includes('exito') ||
    msg.includes('aceptad') ||
    msg.includes('sellad') ||
    msg.includes('actualizad') ||
    msg.includes('incorporad') ||
    msg.includes('cread') ||
    msg.includes('restaurad') ||
    msg.includes('eliminad') ||
    msg.includes('archivad') ||
    msg.includes('completad') ||
    msg.includes('correct') ||
    msg.includes('success')
  ) {
    return 'success';
  }

  // 4. Default
  return 'info';
}

function defaultTitleForType(type) {
  switch (type) {
    case 'success':
      return 'Operación completada';
    case 'error':
      return 'Error en la operación';
    case 'warning':
      return 'Aviso del sistema';
    case 'info':
    default:
      return 'Notificación SeaCharter';
  }
}

/**
 * Emits a corporate toast notification.
 * @param {Object} options
 * @param {'success'|'error'|'warning'|'info'} [options.type='info']
 * @param {string} [options.title]
 * @param {string} options.message
 * @param {number} [options.durationMs]
 * @returns {Object|null} Emitted toast or null if suppressed by deduplication
 */
export function notifyApp(options = {}) {
  let opts = options;
  if (typeof options === 'string') {
    opts = { message: options };
  }

  const rawType = opts?.type || 'info';
  const type = ['success', 'error', 'warning', 'info'].includes(rawType) ? rawType : 'info';
  const message = String(opts?.message ?? '').trim();
  const title = opts?.title || defaultTitleForType(type);

  // Auto-close: 4.5s for success/info, 7s for warning/error
  const defaultDuration = (type === 'warning' || type === 'error') ? 7000 : 4500;
  const durationMs = typeof opts?.durationMs === 'number' && opts.durationMs > 0
    ? opts.durationMs
    : defaultDuration;

  // Deduplication guard (suppress identical message + type within 1.5s)
  const dedupeKey = `${type}:::${message}`;
  const now = Date.now();
  const lastTime = recentToasts.get(dedupeKey);
  if (lastTime && (now - lastTime) < DEDUPE_WINDOW_MS) {
    return null;
  }
  recentToasts.set(dedupeKey, now);

  const toast = {
    id: 'toast_' + Math.random().toString(36).slice(2, 9) + '_' + now,
    type,
    title,
    message,
    durationMs,
    timestamp: now
  };

  toastListeners.forEach((listener) => {
    try {
      listener({ action: 'add', toast });
    } catch (err) {
      console.error('[appNotifier] Toast listener error:', err);
    }
  });

  return toast;
}

export function notifySuccess(messageOrOpts, title, durationMs) {
  if (typeof messageOrOpts === 'object' && messageOrOpts !== null) {
    return notifyApp({ ...messageOrOpts, type: 'success' });
  }
  return notifyApp({ type: 'success', message: messageOrOpts, title, durationMs });
}

export function notifyError(messageOrOpts, title, durationMs) {
  if (typeof messageOrOpts === 'object' && messageOrOpts !== null) {
    return notifyApp({ ...messageOrOpts, type: 'error' });
  }
  return notifyApp({ type: 'error', message: messageOrOpts, title, durationMs });
}

export function notifyWarning(messageOrOpts, title, durationMs) {
  if (typeof messageOrOpts === 'object' && messageOrOpts !== null) {
    return notifyApp({ ...messageOrOpts, type: 'warning' });
  }
  return notifyApp({ type: 'warning', message: messageOrOpts, title, durationMs });
}

export function notifyInfo(messageOrOpts, title, durationMs) {
  if (typeof messageOrOpts === 'object' && messageOrOpts !== null) {
    return notifyApp({ ...messageOrOpts, type: 'info' });
  }
  return notifyApp({ type: 'info', message: messageOrOpts, title, durationMs });
}

/**
 * Dismisses a toast by id.
 */
export function dismissToast(id) {
  toastListeners.forEach((listener) => {
    try {
      listener({ action: 'dismiss', id });
    } catch (err) {
      console.error('[appNotifier] Dismiss listener error:', err);
    }
  });
}

/**
 * Prompts user with an in-app corporate confirmation modal.
 * @param {Object|string} options
 * @param {string} [options.title]
 * @param {string} options.message
 * @param {string} [options.confirmText='Confirmar']
 * @param {string} [options.cancelText='Cancelar']
 * @param {'primary'|'danger'|'success'|'confirm'} [options.variant='primary']
 * @returns {Promise<boolean>}
 */
export function confirmApp(options = {}, maybeOpts = {}) {
  const opts = typeof options === 'string'
    ? { message: options, ...(maybeOpts || {}) }
    : (options || {});

  const isDanger = opts.variant === 'danger' || opts.type === 'danger' || opts.type === 'error';
  const isSuccess = opts.variant === 'success' || opts.type === 'success';

  const defaultTitle = isDanger
    ? 'Confirmar acción'
    : isSuccess
    ? 'Confirmar aceptación'
    : 'Confirmación requerida';

  const defaultConfirmText = isDanger
    ? 'Eliminar'
    : isSuccess
    ? 'Confirmar'
    : 'Confirmar';

  const {
    title = defaultTitle,
    message = '',
    confirmText = defaultConfirmText,
    cancelText = 'Cancelar',
    variant = (isDanger ? 'danger' : isSuccess ? 'success' : 'primary'),
    type = (isDanger ? 'error' : isSuccess ? 'success' : 'confirm')
  } = opts;

  return new Promise((resolve) => {
    const id = 'confirm_' + Math.random().toString(36).slice(2, 9) + '_' + Date.now();
    let settled = false;

    const handleResolve = (result) => {
      if (settled) return;
      settled = true;
      resolve(Boolean(result));
      confirmListeners.forEach((listener) => {
        try {
          listener({ action: 'close', id });
        } catch (_) {}
      });
    };

    const modal = {
      id,
      title,
      message: String(message ?? ''),
      confirmText,
      cancelText,
      variant,
      type,
      resolve: handleResolve
    };

    confirmListeners.forEach((listener) => {
      try {
        listener({ action: 'open', modal });
      } catch (err) {
        console.error('[appNotifier] Confirm listener error:', err);
      }
    });
  });
}

export const showConfirm = confirmApp;
export const appConfirm = confirmApp;

export function subscribeToasts(listener) {
  toastListeners.add(listener);
  return () => toastListeners.delete(listener);
}

export function subscribeConfirm(listener) {
  confirmListeners.add(listener);
  return () => confirmListeners.delete(listener);
}

export function _resetNotifierForTesting() {
  recentToasts.clear();
  toastListeners.clear();
  confirmListeners.clear();
}

// Global browser bridge exposure (NEVER overwrites window.confirm)
if (typeof window !== 'undefined') {
  window.SeaCharterNotify = {
    notify: notifyApp,
    success: notifySuccess,
    error: notifyError,
    warning: notifyWarning,
    info: notifyInfo,
    confirm: confirmApp,
    showConfirm,
    appConfirm
  };
}

export default {
  notifyApp,
  notifySuccess,
  notifyError,
  notifyWarning,
  notifyInfo,
  confirmApp,
  showConfirm,
  appConfirm,
  classifyAlertMessage,
  dismissToast,
  subscribeToasts,
  subscribeConfirm,
  _resetNotifierForTesting
};

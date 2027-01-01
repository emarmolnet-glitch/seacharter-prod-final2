/**
 * Blind Alerts (Zero-Leak) Service
 * Connects commercial bell and broker/owner/charterer workspaces to blind-alerts backend function.
 * Endpoint: /.netlify/functions/blind-alerts
 */

const BLIND_ALERTS_ENDPOINT = '/.netlify/functions/blind-alerts';

function buildBlindAlertsHeaders(options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (options.role) {
    headers['x-role'] = options.role;
  }

  const token =
    options.token ||
    (typeof window !== 'undefined' &&
      (window.session?.token ||
        localStorage?.getItem('seacharter_token') ||
        localStorage?.getItem('token') ||
        sessionStorage?.getItem('seacharter_token') ||
        sessionStorage?.getItem('token')));

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (options.userId) {
    headers['x-user-id'] = options.userId;
  } else if (typeof window !== 'undefined') {
    const activeUid =
      window.currentUser?.id ||
      window.currentUser?.userId ||
      sessionStorage?.getItem('seacharter_user_id') ||
      localStorage?.getItem('seacharter_user_id') ||
      sessionStorage?.getItem('owner_user_id') ||
      localStorage?.getItem('owner_user_id');
    if (activeUid) {
      headers['x-user-id'] = activeUid;
    }
  }

  if (options.organizationId) {
    headers['x-organization-id'] = options.organizationId;
  }

  return headers;
}

async function requestBlindAlerts(method, url, body = null, options = {}) {
  const reqInit = {
    method,
    headers: buildBlindAlertsHeaders(options),
    credentials: 'include',
  };

  if (body && (method === 'POST' || method === 'PATCH' || method === 'PUT')) {
    reqInit.body = JSON.stringify(body);
  }

  const response = await fetch(url, reqInit);

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    const textBody = await response.text().catch(() => '');
    throw new Error(`Respuesta no JSON del servidor (HTTP ${response.status}): ${textBody.substring(0, 120)}`);
  }

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    const errorMsg = data?.error || `Error ${response.status}: ${response.statusText}`;
    const err = new Error(errorMsg);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}

/**
 * Fetch blind alerts filtered by current role & read status
 */
export async function fetchBlindAlerts({ unreadOnly = false, limit = 30 } = {}, options = {}) {
  const params = new URLSearchParams();
  if (unreadOnly) params.set('unreadOnly', 'true');
  if (limit) params.set('limit', String(limit));

  const url = `${BLIND_ALERTS_ENDPOINT}?${params.toString()}`;
  return requestBlindAlerts('GET', url, null, options);
}

/**
 * Mark a single blind alert as read
 */
export async function markBlindAlertRead(alertId, options = {}) {
  return requestBlindAlerts('POST', BLIND_ALERTS_ENDPOINT, { action: 'MARK_READ', alertId }, options);
}

/**
 * Mark all blind alerts as read for current user / role
 */
export async function markAllBlindAlertsRead(options = {}) {
  return requestBlindAlerts('POST', BLIND_ALERTS_ENDPOINT, { action: 'MARK_ALL_READ' }, options);
}

/**
 * Create a new blind alert
 */
export async function createBlindAlert(alertData = {}, options = {}) {
  return requestBlindAlerts('POST', BLIND_ALERTS_ENDPOINT, { action: 'CREATE_ALERT', ...alertData }, options);
}

export default {
  fetchBlindAlerts,
  markBlindAlertRead,
  markAllBlindAlertsRead,
  createBlindAlert,
};

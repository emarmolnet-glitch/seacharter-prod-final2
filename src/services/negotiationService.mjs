/**
 * Live Charter Negotiation Service
 * Connects frontend drawers and broker desk to charter-negotiation backend function.
 * Endpoint: /.netlify/functions/charter-negotiation
 */

const NEGOTIATION_ENDPOINT = '/.netlify/functions/charter-negotiation';

function buildNegotiationHeaders(options = {}) {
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

async function requestNegotiation(method, url, body = null, options = {}) {
  const reqInit = {
    method,
    headers: buildNegotiationHeaders(options),
    credentials: 'include',
  };

  if (body && (method === 'POST' || method === 'PATCH' || method === 'PUT')) {
    reqInit.body = JSON.stringify(body);
  }

  const response = await fetch(url, reqInit);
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
 * Fetch negotiation and all historical rounds for a given cargo or reference code
 */
export async function fetchNegotiation({ cargoId, reference, negotiationId } = {}, options = {}) {
  const params = new URLSearchParams();
  if (negotiationId) params.set('negotiationId', negotiationId);
  else if (reference) params.set('reference', reference);
  else if (cargoId) params.set('cargoId', cargoId);
  else throw new Error('Se requiere cargoId, reference o negotiationId');

  const url = `${NEGOTIATION_ENDPOINT}?${params.toString()}`;
  return requestNegotiation('GET', url, null, options);
}

/**
 * Emit a new Firm Offer with countdown clock
 */
export async function submitFirmOffer(payload, options = {}) {
  return requestNegotiation(
    'POST',
    NEGOTIATION_ENDPOINT,
    {
      action: 'FIRM_OFFER',
      ...payload,
    },
    options
  );
}

/**
 * Submit a Counter Offer incrementing active round and updating clock
 */
export async function submitCounterOffer(payload, options = {}) {
  return requestNegotiation(
    'POST',
    NEGOTIATION_ENDPOINT,
    {
      action: 'COUNTER_OFFER',
      ...payload,
    },
    options
  );
}

/**
 * Accept offer conditions subject to verification (On Subs)
 */
export async function acceptOnSubs(payload, options = {}) {
  return requestNegotiation(
    'POST',
    NEGOTIATION_ENDPOINT,
    {
      action: 'ACCEPT_ON_SUBS',
      ...payload,
    },
    options
  );
}

/**
 * Lift all subjects and seal deal (Clean Fixed)
 */
export async function liftSubjects(payload, options = {}) {
  return requestNegotiation(
    'POST',
    NEGOTIATION_ENDPOINT,
    {
      action: 'LIFT_SUBS',
      ...payload,
    },
    options
  );
}

/**
 * Decline or Withdraw negotiation
 */
export async function closeNegotiation({ negotiationId, action = 'DECLINE', notes = '' } = {}, options = {}) {
  const normalizedAction = action.toUpperCase() === 'WITHDRAW' ? 'WITHDRAW' : 'DECLINE';
  return requestNegotiation(
    'POST',
    NEGOTIATION_ENDPOINT,
    {
      action: normalizedAction,
      negotiationId,
      notes,
    },
    options
  );
}

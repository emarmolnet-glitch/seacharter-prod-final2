/**
 * Post-Fixture & Laytime Service
 * Connects frontend drawers and broker desk to post-fixture-laytime backend function.
 * Endpoint: /.netlify/functions/post-fixture-laytime
 */

const POST_FIXTURE_ENDPOINT = '/.netlify/functions/post-fixture-laytime';

function buildPostFixtureHeaders(options = {}) {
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

async function requestPostFixture(method, url, body = null, options = {}) {
  const reqInit = {
    method,
    headers: buildPostFixtureHeaders(options),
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
 * Fetch post fixture dossier, events and calculation for a cargo & port side
 */
export async function fetchPostFixture({ cargoId, portSide = 'POL', dossierId = null, ...options } = {}) {
  const params = new URLSearchParams();
  if (cargoId) params.set('cargoId', cargoId);
  if (portSide) params.set('portSide', portSide);
  if (dossierId) params.set('dossierId', dossierId);

  const url = `${POST_FIXTURE_ENDPOINT}?${params.toString()}`;
  return requestPostFixture('GET', url, null, options);
}

/**
 * Save / Update post fixture dossier and NOR terms (upsert)
 */
export async function savePostFixtureDossier(payload, options = {}) {
  return requestPostFixture('POST', POST_FIXTURE_ENDPOINT, {
    action: 'SAVE_DOSSIER',
    ...payload,
  }, options);
}

/**
 * Add a Statement of Facts (SOF) event or interval
 */
export async function addSofEvent(payload, options = {}) {
  return requestPostFixture('POST', POST_FIXTURE_ENDPOINT, {
    action: 'ADD_SOF_EVENT',
    ...payload,
  }, options);
}

/**
 * Delete a Statement of Facts (SOF) event by ID
 */
export async function deleteSofEvent({ dossierId, eventId }, options = {}) {
  return requestPostFixture('POST', POST_FIXTURE_ENDPOINT, {
    action: 'DELETE_SOF_EVENT',
    dossierId,
    eventId,
  }, options);
}

/**
 * Update post fixture dossier status (OPEN, SUBMITTED, AGREED)
 */
export async function updatePostFixtureStatus({ dossierId, status }, options = {}) {
  return requestPostFixture('POST', POST_FIXTURE_ENDPOINT, {
    action: 'SET_STATUS',
    dossierId,
    status,
  }, options);
}

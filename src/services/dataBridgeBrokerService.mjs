/**
 * DataBridge Broker Service
 * Connects SeaCharter Core PRO Broker Desk to DataBridge endpoints:
 *   - GET /api/broker-match
 *   - GET /api/broker-fixtures
 *   - POST /api/broker-fixtures
 *   - PATCH /api/broker-fixtures
 *   - DELETE /api/broker-fixtures
 */

export const DEFAULT_DATA_BRIDGE_ORIGIN = 'https://calm-shortbread-55bcfc.netlify.app';

export function extractOrigin(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return DEFAULT_DATA_BRIDGE_ORIGIN;
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return DEFAULT_DATA_BRIDGE_ORIGIN;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.origin && parsed.origin !== 'null') {
      return parsed.origin;
    }
  } catch (_) {}
  return DEFAULT_DATA_BRIDGE_ORIGIN;
}

export function resolveDataBridgeOrigin() {
  if (typeof window !== 'undefined') {
    if (window.DATA_BRIDGE_URL && typeof window.DATA_BRIDGE_URL === 'string' && window.DATA_BRIDGE_URL.trim()) {
      return extractOrigin(window.DATA_BRIDGE_URL);
    }
    if (window.DATA_BRIDGE_API_URL && typeof window.DATA_BRIDGE_API_URL === 'string' && window.DATA_BRIDGE_API_URL.trim()) {
      return extractOrigin(window.DATA_BRIDGE_API_URL);
    }
  }
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    const envUrl = import.meta.env.VITE_DATA_BRIDGE_URL || import.meta.env.VITE_DATA_BRIDGE_API_URL;
    if (envUrl && typeof envUrl === 'string' && envUrl.trim()) {
      return extractOrigin(envUrl);
    }
  }
  return DEFAULT_DATA_BRIDGE_ORIGIN;
}

export function getDataBridgeApiKey() {
  if (typeof window !== 'undefined') {
    if (window.DATA_BRIDGE_API_KEY && typeof window.DATA_BRIDGE_API_KEY === 'string') {
      return window.DATA_BRIDGE_API_KEY.trim();
    }
    try {
      const stored = window.localStorage.getItem('seacharter_databridge_api_key') ||
                     window.localStorage.getItem('databridge_api_key');
      if (stored) return stored.trim();
    } catch (_) {}
  }
  if (typeof import.meta !== 'undefined' && import.meta.env) {
    const envKey = import.meta.env.VITE_DATA_BRIDGE_API_KEY || import.meta.env.DATA_BRIDGE_API_KEY;
    if (envKey && typeof envKey === 'string') {
      return envKey.trim();
    }
  }
  return '';
}

export function getActiveBrokerUserId() {
  if (typeof window !== 'undefined') {
    if (window.currentUser?.id) return String(window.currentUser.id);
    if (window.currentUserId) return String(window.currentUserId);
    if (window.session?.userId) return String(window.session.userId);
    if (window.session?.user?.id) return String(window.session.user.id);
    try {
      const stored = window.localStorage.getItem('broker_user_id') ||
                     window.localStorage.getItem('seacharter_user_id') ||
                     window.sessionStorage.getItem('broker_user_id') ||
                     window.sessionStorage.getItem('seacharter_user_id');
      if (stored) return stored.trim();
    } catch (_) {}
  }
  return '1c8db801b-b053-4847-bbc4-edd7d0abbe0e';
}

export function buildDataBridgeHeaders(additionalHeaders = {}) {
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(additionalHeaders || {})
  };
  const apiKey = getDataBridgeApiKey();
  if (apiKey && !headers['x-api-key']) {
    headers['x-api-key'] = apiKey;
  }
  return headers;
}

/**
 * GET /api/broker-match
 */
export async function getBrokerMatch(params = {}) {
  const origin = resolveDataBridgeOrigin();
  const brokerUserId = params.brokerUserId || getActiveBrokerUserId();
  const query = new URLSearchParams();

  if (brokerUserId) query.set('brokerUserId', brokerUserId);
  if (params.loadCountry) query.set('loadCountry', params.loadCountry);
  if (params.dischargeCountry) query.set('dischargeCountry', params.dischargeCountry);
  if (params.corridor && params.corridor !== 'ALL') query.set('corridor', params.corridor);
  if (params.search) query.set('search', params.search);
  query.set('limit', String(params.limit || 40));

  const url = `${origin}/api/broker-match?${query.toString()}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: buildDataBridgeHeaders(),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error fetching broker matching: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * GET /api/broker-fixtures?brokerUserId=...
 */
export async function getBrokerFixtures(brokerUserIdOverride) {
  const origin = resolveDataBridgeOrigin();
  const brokerUserId = brokerUserIdOverride || getActiveBrokerUserId();
  const url = `${origin}/api/broker-fixtures?brokerUserId=${encodeURIComponent(brokerUserId)}`;

  const response = await fetch(url, {
    method: 'GET',
    headers: buildDataBridgeHeaders(),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error fetching broker fixtures: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * POST /api/broker-fixtures
 * Note: estimated_comm_usd is NOT sent; Neon/DataBridge computes it automatically.
 */
export async function createBrokerFixture(fixtureData = {}) {
  const origin = resolveDataBridgeOrigin();
  const brokerUserId = fixtureData.broker_user_id || getActiveBrokerUserId();

  const payload = {
    broker_user_id: brokerUserId,
    counterparty_name: fixtureData.counterparty_name,
    load_port: fixtureData.load_port,
    discharge_port: fixtureData.discharge_port,
  };

  // Optional fields
  if (fixtureData.cargo_route_id != null) payload.cargo_route_id = fixtureData.cargo_route_id;
  if (fixtureData.company_id != null) payload.company_id = Number(fixtureData.company_id);
  if (fixtureData.counterparty_email) payload.counterparty_email = fixtureData.counterparty_email;
  if (fixtureData.vessel_name) payload.vessel_name = fixtureData.vessel_name;
  if (fixtureData.vessel_imo) payload.vessel_imo = fixtureData.vessel_imo;
  if (fixtureData.cargo_type) payload.cargo_type = fixtureData.cargo_type;
  if (fixtureData.quantity_mt != null && !isNaN(fixtureData.quantity_mt)) payload.quantity_mt = Number(fixtureData.quantity_mt);
  if (fixtureData.laycan_start) payload.laycan_start = fixtureData.laycan_start;
  if (fixtureData.laycan_end) payload.laycan_end = fixtureData.laycan_end;
  if (fixtureData.freight_rate_usd != null && !isNaN(fixtureData.freight_rate_usd)) payload.freight_rate_usd = Number(fixtureData.freight_rate_usd);
  if (fixtureData.rate_basis) payload.rate_basis = fixtureData.rate_basis;
  if (fixtureData.commission_pct != null && !isNaN(fixtureData.commission_pct)) {
    payload.commission_pct = Number(fixtureData.commission_pct);
  } else {
    payload.commission_pct = 1.25;
  }
  if (fixtureData.status) payload.status = fixtureData.status;
  if (fixtureData.is_blind_offer !== undefined) payload.is_blind_offer = Boolean(fixtureData.is_blind_offer);
  if (fixtureData.offer_expires_at) payload.offer_expires_at = fixtureData.offer_expires_at;
  if (fixtureData.notes) payload.notes = fixtureData.notes;

  const url = `${origin}/api/broker-fixtures`;
  const response = await fetch(url, {
    method: 'POST',
    headers: buildDataBridgeHeaders(),
    body: JSON.stringify(payload),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error creating fixture: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * PATCH /api/broker-fixtures
 */
export async function updateBrokerFixture(updateData = {}) {
  const origin = resolveDataBridgeOrigin();
  const brokerUserId = updateData.broker_user_id || getActiveBrokerUserId();

  if (!updateData.id) {
    throw new Error('Fixture ID is required to update');
  }

  const payload = {
    id: String(updateData.id),
    broker_user_id: brokerUserId,
  };

  if (updateData.status) payload.status = updateData.status;
  if (updateData.freight_rate_usd != null && !isNaN(updateData.freight_rate_usd)) payload.freight_rate_usd = Number(updateData.freight_rate_usd);
  if (updateData.commission_pct != null && !isNaN(updateData.commission_pct)) payload.commission_pct = Number(updateData.commission_pct);
  if (updateData.quantity_mt != null && !isNaN(updateData.quantity_mt)) payload.quantity_mt = Number(updateData.quantity_mt);
  if (updateData.vessel_name !== undefined) payload.vessel_name = updateData.vessel_name;
  if (updateData.offer_expires_at !== undefined) payload.offer_expires_at = updateData.offer_expires_at;
  if (updateData.notes !== undefined) payload.notes = updateData.notes;

  const url = `${origin}/api/broker-fixtures`;
  const response = await fetch(url, {
    method: 'PATCH',
    headers: buildDataBridgeHeaders(),
    body: JSON.stringify(payload),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error updating fixture: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * DELETE /api/broker-fixtures?id=...&brokerUserId=...
 */
export async function deleteBrokerFixture(id, brokerUserIdOverride) {
  const origin = resolveDataBridgeOrigin();
  const brokerUserId = brokerUserIdOverride || getActiveBrokerUserId();

  if (!id) throw new Error('Fixture ID is required to delete');

  const url = `${origin}/api/broker-fixtures?id=${encodeURIComponent(id)}&brokerUserId=${encodeURIComponent(brokerUserId)}`;
  const response = await fetch(url, {
    method: 'DELETE',
    headers: buildDataBridgeHeaders(),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error deleting fixture: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * GET /api/broker-contacts?brokerUserId=...
 * Supported query params: role, favoriteOnly, tag, search
 * Returns: { success, count, counts: { total, favorites, shipowners, charterers, portAgents, coBrokers }, contacts }
 */
export async function getBrokerContacts(params = {}) {
  const origin = resolveDataBridgeOrigin();
  const brokerUserId = params.brokerUserId || getActiveBrokerUserId();
  const query = new URLSearchParams();

  if (brokerUserId) query.set('brokerUserId', brokerUserId);
  if (params.role && params.role !== 'ALL') query.set('role', params.role);
  if (params.favoriteOnly) query.set('favoriteOnly', 'true');
  if (params.tag) query.set('tag', params.tag);
  if (params.search) query.set('search', params.search);

  const url = `${origin}/api/broker-contacts?${query.toString()}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: buildDataBridgeHeaders(),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error fetching broker contacts: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * POST /api/broker-contacts
 * Upsert safe contact in Neon via DataBridge
 */
export async function upsertBrokerContact(contactData = {}) {
  const origin = resolveDataBridgeOrigin();
  const brokerUserId = contactData.broker_user_id || getActiveBrokerUserId();

  const payload = {
    broker_user_id: brokerUserId,
    custom_name: contactData.custom_name,
    contact_role: contactData.contact_role || 'SHIPOWNER',
  };

  if (contactData.company_id != null && contactData.company_id !== '') {
    payload.company_id = Number(contactData.company_id);
  }
  if (contactData.country_code != null) {
    payload.country_code = contactData.country_code ? String(contactData.country_code).trim().slice(0, 2).toUpperCase() : null;
  }
  if (contactData.email !== undefined) payload.email = contactData.email ? String(contactData.email).trim() : null;
  if (contactData.phone_whatsapp !== undefined) payload.phone_whatsapp = contactData.phone_whatsapp ? String(contactData.phone_whatsapp).trim() : null;
  if (contactData.is_favorite !== undefined) payload.is_favorite = Boolean(contactData.is_favorite);
  if (contactData.tags !== undefined) {
    payload.tags = Array.isArray(contactData.tags)
      ? contactData.tags
      : typeof contactData.tags === 'string'
      ? contactData.tags.split(',').map((t) => t.trim()).filter(Boolean)
      : [];
  }
  if (contactData.private_notes !== undefined) payload.private_notes = contactData.private_notes || '';

  const url = `${origin}/api/broker-contacts`;
  const response = await fetch(url, {
    method: 'POST',
    headers: buildDataBridgeHeaders(),
    body: JSON.stringify(payload),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error saving broker contact: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * PATCH /api/broker-contacts
 * Partially update a contact
 */
export async function updateBrokerContact(updateData = {}) {
  const origin = resolveDataBridgeOrigin();
  const brokerUserId = updateData.broker_user_id || getActiveBrokerUserId();

  if (!updateData.id && !updateData.company_id) {
    throw new Error('Contact ID or Company ID is required to update');
  }

  const payload = {
    broker_user_id: brokerUserId,
  };
  if (updateData.id) payload.id = String(updateData.id);
  if (updateData.company_id) payload.company_id = Number(updateData.company_id);

  if (updateData.custom_name !== undefined) payload.custom_name = updateData.custom_name;
  if (updateData.contact_role !== undefined) payload.contact_role = updateData.contact_role;
  if (updateData.country_code !== undefined) {
    payload.country_code = updateData.country_code ? String(updateData.country_code).trim().slice(0, 2).toUpperCase() : null;
  }
  if (updateData.email !== undefined) payload.email = updateData.email ? String(updateData.email).trim() : null;
  if (updateData.phone_whatsapp !== undefined) payload.phone_whatsapp = updateData.phone_whatsapp ? String(updateData.phone_whatsapp).trim() : null;
  if (updateData.is_favorite !== undefined) payload.is_favorite = Boolean(updateData.is_favorite);
  if (updateData.tags !== undefined) {
    payload.tags = Array.isArray(updateData.tags)
      ? updateData.tags
      : typeof updateData.tags === 'string'
      ? updateData.tags.split(',').map((t) => t.trim()).filter(Boolean)
      : [];
  }
  if (updateData.private_notes !== undefined) payload.private_notes = updateData.private_notes;

  const url = `${origin}/api/broker-contacts`;
  const response = await fetch(url, {
    method: 'PATCH',
    headers: buildDataBridgeHeaders(),
    body: JSON.stringify(payload),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error updating contact: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * DELETE /api/broker-contacts?brokerUserId=...&(id=...|companyId=...)
 */
export async function deleteBrokerContact(target = {}, maybeBrokerUserId) {
  const origin = resolveDataBridgeOrigin();
  let id;
  let companyId;
  let brokerUserId;

  if (target && typeof target === 'object') {
    id = target.id;
    companyId = target.companyId || target.company_id;
    brokerUserId = target.brokerUserId || target.broker_user_id || getActiveBrokerUserId();
  } else {
    id = target;
    brokerUserId = maybeBrokerUserId || getActiveBrokerUserId();
  }

  if (!id && !companyId) {
    throw new Error('Contact ID or Company ID is required to delete');
  }

  const query = new URLSearchParams();
  if (brokerUserId) query.set('brokerUserId', brokerUserId);
  if (id) query.set('id', String(id));
  if (companyId) query.set('companyId', String(companyId));

  const url = `${origin}/api/broker-contacts?${query.toString()}`;
  const response = await fetch(url, {
    method: 'DELETE',
    headers: buildDataBridgeHeaders(),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error deleting contact: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * Local Broker Orders (Private Orders)
 * Encapsulated storage layer using localStorage with key seacharter_broker_orders_${brokerUserId}.
 * Ready to be connected to Neon Postgres in Phase 2 without changing the UI layer.
 */
const _memoryOrdersMap = new Map();

function getOrdersStorage() {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  return {
    getItem: (key) => (_memoryOrdersMap.has(key) ? _memoryOrdersMap.get(key) : null),
    setItem: (key, val) => _memoryOrdersMap.set(key, String(val)),
    removeItem: (key) => _memoryOrdersMap.delete(key),
  };
}

export function getLocalBrokerOrders(brokerUserId) {
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const storage = getOrdersStorage();
  try {
    const raw = storage.getItem(`seacharter_broker_orders_${effectiveUserId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('[BrokerService] Error reading local broker orders:', err);
    return [];
  }
}

export function saveLocalBrokerOrder(brokerUserId, order = {}) {
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const storage = getOrdersStorage();
  const currentOrders = getLocalBrokerOrders(effectiveUserId);

  const orderId = order.id ? String(order.id) : `brk_ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const polCountryNorm = order.polCountry ? String(order.polCountry).trim().slice(0, 2).toUpperCase() : '';
  const podCountryNorm = order.podCountry ? String(order.podCountry).trim().slice(0, 2).toUpperCase() : '';

  const sanitizedOrder = {
    id: orderId,
    isPrivate: true,
    polName: String(order.polName || '').trim(),
    polCountry: polCountryNorm,
    podName: String(order.podName || '').trim(),
    podCountry: podCountryNorm,
    corridor: order.corridor || 'MED',
    cargoProduct: order.cargoProduct ? String(order.cargoProduct).trim() : '',
    cargoQtyMt: order.cargoQtyMt != null && !isNaN(Number(order.cargoQtyMt)) ? Number(order.cargoQtyMt) : 0,
    laydaysStartAt: order.laydaysStartAt ? String(order.laydaysStartAt).slice(0, 10) : '',
    cancellingAt: order.cancellingAt ? String(order.cancellingAt).slice(0, 10) : '',
    loadingTerms: order.loadingTerms ? String(order.loadingTerms).trim() : 'FIOS BSS 1/1',
    freightTarget: order.freightTarget != null && order.freightTarget !== '' && !isNaN(Number(order.freightTarget))
      ? Number(order.freightTarget)
      : (order.freightTarget || ''),
    commissionPct: order.commissionPct != null && !isNaN(Number(order.commissionPct))
      ? Number(order.commissionPct)
      : 1.25,
    chartererName: order.chartererName ? String(order.chartererName).trim() : '',
    notes: order.notes ? String(order.notes).trim() : '',
    updatedAt: new Date().toISOString(),
  };

  const existingIndex = currentOrders.findIndex((o) => String(o.id) === orderId);
  let updatedOrders;
  if (existingIndex >= 0) {
    updatedOrders = [...currentOrders];
    updatedOrders[existingIndex] = sanitizedOrder;
  } else {
    updatedOrders = [sanitizedOrder, ...currentOrders];
  }

  try {
    storage.setItem(`seacharter_broker_orders_${effectiveUserId}`, JSON.stringify(updatedOrders));
  } catch (err) {
    console.warn('[BrokerService] Error saving local broker order:', err);
  }

  return sanitizedOrder;
}

export function deleteLocalBrokerOrder(brokerUserId, orderId) {
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const storage = getOrdersStorage();
  const currentOrders = getLocalBrokerOrders(effectiveUserId);
  const targetId = String(orderId);

  const filtered = currentOrders.filter((o) => String(o.id) !== targetId);
  try {
    storage.setItem(`seacharter_broker_orders_${effectiveUserId}`, JSON.stringify(filtered));
  } catch (err) {
    console.warn('[BrokerService] Error deleting local broker order:', err);
  }

  return { success: true, deletedId: targetId };
}

export default {
  extractOrigin,
  resolveDataBridgeOrigin,
  getDataBridgeApiKey,
  getActiveBrokerUserId,
  getBrokerMatch,
  getBrokerFixtures,
  createBrokerFixture,
  updateBrokerFixture,
  deleteBrokerFixture,
  getBrokerContacts,
  upsertBrokerContact,
  updateBrokerContact,
  deleteBrokerContact,
  getLocalBrokerOrders,
  saveLocalBrokerOrder,
  deleteLocalBrokerOrder,
};

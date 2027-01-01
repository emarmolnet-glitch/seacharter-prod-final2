/**
 * DataBridge Broker Service
 * Connects SeaCharter Core PRO Broker Desk to DataBridge endpoints:
 *   - GET /api/broker-match
 *   - GET /api/broker-fixtures
 *   - POST /api/broker-fixtures
 *   - PATCH /api/broker-fixtures
 *   - DELETE /api/broker-fixtures
 */

import { hasConfirmedSession } from '../utils/sessionGuard.mjs';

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
    if (!hasConfirmedSession()) {
      return '';
    }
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
    return '';
  }
  return '1c8db801b-b053-4847-bbc4-edd7d0abbe0e';
}

export function getActiveBrokerCorporateEmail() {
  if (typeof window !== 'undefined') {
    if (window.brokerCorporateEmail && typeof window.brokerCorporateEmail === 'string' && window.brokerCorporateEmail.includes('@')) {
      return window.brokerCorporateEmail.trim();
    }
    if (window.brokerCompanyEmail && typeof window.brokerCompanyEmail === 'string' && window.brokerCompanyEmail.includes('@')) {
      return window.brokerCompanyEmail.trim();
    }
    if (window.currentUser?.company_email && typeof window.currentUser.company_email === 'string' && window.currentUser.company_email.includes('@')) {
      return window.currentUser.company_email.trim();
    }
    if (window.currentUser?.corporate_email && typeof window.currentUser.corporate_email === 'string' && window.currentUser.corporate_email.includes('@')) {
      return window.currentUser.corporate_email.trim();
    }
    if (window.currentUser?.email && typeof window.currentUser.email === 'string' && window.currentUser.email.includes('@')) {
      return window.currentUser.email.trim();
    }
    if (window.session?.user?.email && typeof window.session.user.email === 'string' && window.session.user.email.includes('@')) {
      return window.session.user.email.trim();
    }
    try {
      const stored = window.localStorage.getItem('broker_corporate_email') ||
                     window.localStorage.getItem('broker_company_email') ||
                     window.localStorage.getItem('broker_email') ||
                     window.localStorage.getItem('company_email') ||
                     window.localStorage.getItem('seacharter_broker_corporate_email') ||
                     window.localStorage.getItem('seacharter_broker_company_email') ||
                     window.localStorage.getItem('seacharter_broker_email');
      if (stored && stored.includes('@')) return stored.trim();
    } catch (_) {}
  }
  return '';
}

export function buildDataBridgeHeaders(additionalHeaders = {}) {
  let extra = {};
  if (typeof additionalHeaders === 'string' && additionalHeaders.trim()) {
    extra = { 'x-user-id': additionalHeaders.trim() };
  } else if (additionalHeaders && typeof additionalHeaders === 'object' && !Array.isArray(additionalHeaders)) {
    extra = additionalHeaders;
  }

  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...extra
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
export async function fetchBrokerMatch(params = {}) {
  if (typeof window !== 'undefined' && !hasConfirmedSession()) {
    return { success: true, matches: [], vessels: [] };
  }
  const origin = resolveDataBridgeOrigin();
  const brokerUserId = params.brokerUserId || getActiveBrokerUserId();
  const query = new URLSearchParams();

  if (brokerUserId) query.set('brokerUserId', brokerUserId);
  if (params.loadCountry) query.set('loadCountry', params.loadCountry);
  if (params.dischargeCountry) query.set('dischargeCountry', params.dischargeCountry);
  if (params.corridor && params.corridor !== 'ALL') query.set('corridor', params.corridor);
  if (params.search) query.set('search', params.search);
  if (params.scope) query.set('scope', params.scope);
  if (params.manualCountryFilter !== undefined && params.manualCountryFilter !== null && params.manualCountryFilter !== '') {
    query.set('manualCountryFilter', String(params.manualCountryFilter));
  }

  const cargoProduct = params.cargoProduct ?? params.cargo_product;
  if (cargoProduct) query.set('cargoProduct', cargoProduct);

  const cargoQtyMt = params.cargoQtyMt ?? params.cargo_qty_mt;
  if (cargoQtyMt != null && cargoQtyMt !== '' && !isNaN(Number(cargoQtyMt))) {
    query.set('cargoQtyMt', String(cargoQtyMt));
  }

  const polName = params.polName ?? params.pol_name;
  if (polName) query.set('polName', polName);

  const podName = params.podName ?? params.pod_name;
  if (podName) query.set('podName', podName);

  const polLat = params.polLat ?? params.pol_lat;
  if (polLat != null && polLat !== '' && Number.isFinite(Number(polLat))) {
    query.set('polLat', String(Number(polLat)));
  }

  const polLon = params.polLon ?? params.pol_lon;
  if (polLon != null && polLon !== '' && Number.isFinite(Number(polLon))) {
    query.set('polLon', String(Number(polLon)));
  }

  query.set('limit', String(params.limit || 40));

  const signal = params.signal;
  let response = null;
  const localUrl = `/api/broker-match?${query.toString()}`;

  // Intentar primero contra el endpoint local de SeaCharter (mismo origen y con enriquecimiento Neon vessels_master)
  try {
    response = await fetch(localUrl, {
      method: 'GET',
      headers: buildDataBridgeHeaders(brokerUserId ? { 'x-user-id': String(brokerUserId) } : {}),
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      throw err;
    }
    response = null;
  }

  // Si la llamada local devuelve HTTP 401 o 403, retornar inmediatamente sin ejecutar el fallback remoto CORS
  if (response && (response.status === 401 || response.status === 403)) {
    return {
      success: false,
      status: response.status,
      unauthorized: true,
      shipowners: [],
      loadAgents: [],
      dischargeAgents: [],
    };
  }

  // Fallback automático al origen remoto de DataBridge si el endpoint local no responde o falla
  if (!response || !response.ok) {
    const remoteUrl = `${origin}/api/broker-match?${query.toString()}`;
    response = await fetch(remoteUrl, {
      method: 'GET',
      headers: buildDataBridgeHeaders(brokerUserId ? { 'x-user-id': String(brokerUserId) } : {}),
      mode: 'cors',
      ...(signal ? { signal } : {}),
    });
  }

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error fetching broker matching: ${response.status} ${response.statusText}`);
  }

  const data = await response.json();

  if (data?.shipowners && Array.isArray(data.shipowners)) {
    data.shipowners.forEach((item) => {
      if (item?.ais_nearest_vessel) {
        const ais = item.ais_nearest_vessel;
        const latVal = ais.lat ?? ais.latitude ?? ais.ais_lat ?? ais.last_lat ?? ais.position?.lat;
        const lonVal = ais.lon ?? ais.lng ?? ais.longitude ?? ais.ais_lon ?? ais.ais_lng ?? ais.last_lon ?? ais.position?.lon;
        if (latVal != null && lonVal != null && !isNaN(Number(latVal)) && !isNaN(Number(lonVal))) {
          const numLat = Number(latVal);
          const numLon = Number(lonVal);
          ais.lat = numLat;
          ais.lon = numLon;
          ais.latitude = numLat;
          ais.longitude = numLon;
        }
      }
      if (Array.isArray(item?.sample_vessels)) {
        item.sample_vessels.forEach((sv) => {
          const sLat = sv.lat ?? sv.latitude ?? sv.ais_lat ?? sv.last_lat ?? sv.position?.lat;
          const sLon = sv.lon ?? sv.lng ?? sv.longitude ?? sv.ais_lon ?? sv.ais_lng ?? sv.last_lon ?? sv.position?.lon;
          if (sLat != null && sLon != null && !isNaN(Number(sLat)) && !isNaN(Number(sLon))) {
            const numLat = Number(sLat);
            const numLon = Number(sLon);
            sv.lat = numLat;
            sv.lon = numLon;
            sv.latitude = numLat;
            sv.longitude = numLon;
            sv.has_ais = true;
          }
        });
      }
    });
  }

  return data;
}

export const getBrokerMatch = fetchBrokerMatch;

/**
 * GET /api/broker-fixtures?brokerUserId=...
 */
export async function getBrokerFixtures(brokerUserIdOverride) {
  if (typeof window !== 'undefined' && !hasConfirmedSession()) {
    return { success: true, fixtures: [] };
  }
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

  // Optional and canonical DataBridge fields
  const chartererCargoId = fixtureData.charterer_cargo_id ?? fixtureData.cargo_inquiry_id ?? fixtureData.inquiry_id;
  if (chartererCargoId != null) {
    payload.charterer_cargo_id = chartererCargoId;
    payload.cargo_inquiry_id = chartererCargoId;
  }
  if (fixtureData.cargo_route_id != null) payload.cargo_route_id = fixtureData.cargo_route_id;
  if (fixtureData.inquiry_id != null) payload.inquiry_id = fixtureData.inquiry_id;
  if (fixtureData.company_id != null) payload.company_id = Number(fixtureData.company_id);
  if (fixtureData.counterparty_email) payload.counterparty_email = fixtureData.counterparty_email;

  const vName = fixtureData.linked_vessel_name ?? fixtureData.vessel_name;
  if (vName !== undefined) {
    payload.vessel_name = vName;
    payload.linked_vessel_name = vName;
  }

  const vImo = fixtureData.linked_vessel_imo ?? fixtureData.vessel_imo;
  if (vImo !== undefined) {
    payload.vessel_imo = vImo;
    payload.linked_vessel_imo = vImo;
  }

  const oName = fixtureData.linked_owner_name ?? fixtureData.owner_name ?? fixtureData.shipowner_name;
  if (oName !== undefined) {
    payload.owner_name = oName;
    payload.linked_owner_name = oName;
  }

  const oId = fixtureData.linked_owner_id ?? fixtureData.owner_id ?? fixtureData.company_id;
  if (oId !== undefined && oId !== null) {
    payload.owner_id = oId;
    payload.linked_owner_id = oId;
  }

  if (fixtureData.is_tbn !== undefined) payload.is_tbn = Boolean(fixtureData.is_tbn);
  if (fixtureData.cargo_type) payload.cargo_type = fixtureData.cargo_type;
  if (fixtureData.quantity_mt != null && !isNaN(fixtureData.quantity_mt)) payload.quantity_mt = Number(fixtureData.quantity_mt);
  if (fixtureData.laycan_start) payload.laycan_start = fixtureData.laycan_start;
  if (fixtureData.laycan_end) payload.laycan_end = fixtureData.laycan_end;

  const freightRate = fixtureData.freight_rate ?? fixtureData.freight_rate_usd;
  if (freightRate != null && !isNaN(Number(freightRate))) {
    payload.freight_rate_usd = Number(freightRate);
    payload.freight_rate = Number(freightRate);
  }

  if (fixtureData.rate_basis) payload.rate_basis = fixtureData.rate_basis;
  if (fixtureData.commission_pct != null && !isNaN(fixtureData.commission_pct)) {
    payload.commission_pct = Number(fixtureData.commission_pct);
  } else {
    payload.commission_pct = 1.25;
  }

  const qty = Number(payload.quantity_mt) || 0;
  const rateNum = Number(payload.freight_rate_usd) || 0;
  const commPctNum = Number(payload.commission_pct) || 1.25;
  const commEstimated = fixtureData.commission_estimated_usd ?? fixtureData.estimated_comm_usd ?? (qty > 0 && rateNum > 0 ? (qty * rateNum * (commPctNum / 100)) : null);
  if (commEstimated != null && !isNaN(Number(commEstimated))) {
    payload.commission_estimated_usd = Number(Number(commEstimated).toFixed(2));
  }

  if (fixtureData.status) payload.status = fixtureData.status;
  if (fixtureData.is_blind_offer !== undefined) payload.is_blind_offer = Boolean(fixtureData.is_blind_offer);
  if (fixtureData.blind_status !== undefined) payload.blind_status = fixtureData.blind_status;
  if (fixtureData.owner_confirmation_status !== undefined) payload.owner_confirmation_status = fixtureData.owner_confirmation_status;
  if (fixtureData.owner_quoted_freight !== undefined) payload.owner_quoted_freight = fixtureData.owner_quoted_freight;
  if (fixtureData.owner_quoted_vessel !== undefined) payload.owner_quoted_vessel = fixtureData.owner_quoted_vessel;
  if (fixtureData.owner_quoted_notes !== undefined) payload.owner_quoted_notes = fixtureData.owner_quoted_notes;
  if (fixtureData.owner_quoted_rate_usd !== undefined) payload.owner_quoted_rate_usd = Number(fixtureData.owner_quoted_rate_usd);
  if (fixtureData.owner_quote_notes !== undefined) payload.owner_quote_notes = fixtureData.owner_quote_notes;
  if (fixtureData.owner_quoted_at !== undefined) payload.owner_quoted_at = fixtureData.owner_quoted_at;
  if (fixtureData.owner_confirmed_at !== undefined) payload.owner_confirmed_at = fixtureData.owner_confirmed_at;
  if (fixtureData.owner_inquiry_id !== undefined) payload.owner_inquiry_id = fixtureData.owner_inquiry_id;
  if (fixtureData.linked_vessel_name !== undefined) payload.linked_vessel_name = fixtureData.linked_vessel_name;
  if (fixtureData.linked_vessel_imo !== undefined) payload.linked_vessel_imo = fixtureData.linked_vessel_imo;
  if (fixtureData.broker_display_name !== undefined) payload.broker_display_name = fixtureData.broker_display_name;
  if (fixtureData.sourceType !== undefined) payload.sourceType = fixtureData.sourceType;
  if (fixtureData.shipper_plan_tier !== undefined) payload.shipper_plan_tier = fixtureData.shipper_plan_tier;
  if (fixtureData.cargo_source !== undefined) payload.cargo_source = fixtureData.cargo_source;
  if (fixtureData.offer_expires_at) payload.offer_expires_at = fixtureData.offer_expires_at;

  const loadRateMtDay = fixtureData.load_rate_mt_day ?? fixtureData.loadRateMtDay;
  const dischargeRateMtDay = fixtureData.discharge_rate_mt_day ?? fixtureData.dischargeRateMtDay;
  const laytimePol = fixtureData.laytime_pol || fixtureData.laytimePol || 'SHINC';
  const laytimePod = fixtureData.laytime_pod || fixtureData.laytimePod || 'SHINC';

  if (loadRateMtDay != null && loadRateMtDay !== '' && !isNaN(Number(loadRateMtDay)) && Number(loadRateMtDay) > 0) {
    payload.load_rate_mt_day = Number(loadRateMtDay);
  }
  if (dischargeRateMtDay != null && dischargeRateMtDay !== '' && !isNaN(Number(dischargeRateMtDay)) && Number(dischargeRateMtDay) > 0) {
    payload.discharge_rate_mt_day = Number(dischargeRateMtDay);
  }
  if (laytimePol) payload.laytime_pol = String(laytimePol).trim().toUpperCase();
  if (laytimePod) payload.laytime_pod = String(laytimePod).trim().toUpperCase();

  let finalNotes = fixtureData.notes ? String(fixtureData.notes).trim() : '';
  if ((loadRateMtDay && Number(loadRateMtDay) > 0) || (dischargeRateMtDay && Number(dischargeRateMtDay) > 0)) {
    const laytimeTag = `[LAYTIME: ${loadRateMtDay ? `${Number(loadRateMtDay).toLocaleString('en-US')} MT/D` : '-'} ${laytimePol} LOAD / ${dischargeRateMtDay ? `${Number(dischargeRateMtDay).toLocaleString('en-US')} MT/D` : '-'} ${laytimePod} DISCH]`;
    if (!finalNotes.includes('[LAYTIME:')) {
      finalNotes = finalNotes ? `${finalNotes} | ${laytimeTag}` : laytimeTag;
    }
  }
  if (finalNotes) payload.notes = finalNotes;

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
  if (updateData.action) payload.action = updateData.action;
  if (updateData.blind_status) payload.blind_status = updateData.blind_status;
  if (updateData.owner_confirmation_status !== undefined) payload.owner_confirmation_status = updateData.owner_confirmation_status;
  if (updateData.owner_quoted_freight !== undefined) payload.owner_quoted_freight = updateData.owner_quoted_freight;
  if (updateData.owner_quoted_vessel !== undefined) payload.owner_quoted_vessel = updateData.owner_quoted_vessel;
  if (updateData.owner_quoted_notes !== undefined) payload.owner_quoted_notes = updateData.owner_quoted_notes;
  if (updateData.owner_quoted_rate_usd !== undefined) payload.owner_quoted_rate_usd = Number(updateData.owner_quoted_rate_usd);
  if (updateData.owner_quote_notes !== undefined) payload.owner_quote_notes = updateData.owner_quote_notes;
  if (updateData.owner_quoted_at !== undefined) payload.owner_quoted_at = updateData.owner_quoted_at;
  if (updateData.owner_confirmed_at !== undefined) payload.owner_confirmed_at = updateData.owner_confirmed_at;
  if (updateData.owner_inquiry_id !== undefined) payload.owner_inquiry_id = updateData.owner_inquiry_id;
  if (updateData.linked_vessel_name !== undefined) payload.linked_vessel_name = updateData.linked_vessel_name;
  if (updateData.linked_vessel_imo !== undefined) payload.linked_vessel_imo = updateData.linked_vessel_imo;
  if (updateData.broker_display_name !== undefined) payload.broker_display_name = updateData.broker_display_name;
  if (updateData.sourceType !== undefined) payload.sourceType = updateData.sourceType;
  if (updateData.owner_name !== undefined) payload.owner_name = updateData.owner_name;
  if (updateData.vessel_imo !== undefined) payload.vessel_imo = updateData.vessel_imo;
  if (updateData.is_tbn !== undefined) payload.is_tbn = Boolean(updateData.is_tbn);
  if (updateData.is_blind_offer !== undefined) payload.is_blind_offer = Boolean(updateData.is_blind_offer);
  if (updateData.nda_confirmed !== undefined) payload.nda_confirmed = Boolean(updateData.nda_confirmed);
  if (updateData.owner_confirmed !== undefined) payload.owner_confirmed = Boolean(updateData.owner_confirmed);
  if (updateData.owner_confirmation_at !== undefined) payload.owner_confirmation_at = updateData.owner_confirmation_at;
  if (updateData.freight_rate_usd != null && !isNaN(updateData.freight_rate_usd)) payload.freight_rate_usd = Number(updateData.freight_rate_usd);
  if (updateData.commission_pct != null && !isNaN(updateData.commission_pct)) payload.commission_pct = Number(updateData.commission_pct);
  if (updateData.quantity_mt != null && !isNaN(updateData.quantity_mt)) payload.quantity_mt = Number(updateData.quantity_mt);
  if (updateData.vessel_name !== undefined) payload.vessel_name = updateData.vessel_name;
  if (updateData.offer_expires_at !== undefined) payload.offer_expires_at = updateData.offer_expires_at;

  const loadRateMtDay = updateData.load_rate_mt_day ?? updateData.loadRateMtDay;
  const dischargeRateMtDay = updateData.discharge_rate_mt_day ?? updateData.dischargeRateMtDay;
  const laytimePol = updateData.laytime_pol || updateData.laytimePol;
  const laytimePod = updateData.laytime_pod || updateData.laytimePod;

  if (loadRateMtDay !== undefined) {
    if (loadRateMtDay != null && loadRateMtDay !== '' && !isNaN(Number(loadRateMtDay)) && Number(loadRateMtDay) > 0) {
      payload.load_rate_mt_day = Number(loadRateMtDay);
    }
  }
  if (dischargeRateMtDay !== undefined) {
    if (dischargeRateMtDay != null && dischargeRateMtDay !== '' && !isNaN(Number(dischargeRateMtDay)) && Number(dischargeRateMtDay) > 0) {
      payload.discharge_rate_mt_day = Number(dischargeRateMtDay);
    }
  }
  if (laytimePol !== undefined) payload.laytime_pol = String(laytimePol).trim().toUpperCase();
  if (laytimePod !== undefined) payload.laytime_pod = String(laytimePod).trim().toUpperCase();

  let finalNotes = updateData.notes;
  if (finalNotes !== undefined && ((loadRateMtDay && Number(loadRateMtDay) > 0) || (dischargeRateMtDay && Number(dischargeRateMtDay) > 0))) {
    const lPol = laytimePol || 'SHINC';
    const lPod = laytimePod || 'SHINC';
    const laytimeTag = `[LAYTIME: ${loadRateMtDay ? `${Number(loadRateMtDay).toLocaleString('en-US')} MT/D` : '-'} ${lPol} LOAD / ${dischargeRateMtDay ? `${Number(dischargeRateMtDay).toLocaleString('en-US')} MT/D` : '-'} ${lPod} DISCH]`;
    if (!String(finalNotes).includes('[LAYTIME:')) {
      finalNotes = finalNotes ? `${finalNotes} | ${laytimeTag}` : laytimeTag;
    }
  }
  if (finalNotes !== undefined) payload.notes = finalNotes;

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
 * POST /api/broker-fixtures (Blind Offer Linked to Shipowner/Vessel)
 * Sends a blind offer linked to a specific shipowner/vessel with commission and expiration.
 */
export async function createLinkedBlindOffer(payload = {}) {
  const isTbn = Boolean(payload.is_tbn ?? payload.isTbn);
  const vesselName = isTbn ? 'TBN' : (payload.linked_vessel_name || payload.vessel_name || payload.vesselName || 'TBN');
  const vesselImo = isTbn ? null : (payload.linked_vessel_imo || payload.vessel_imo || payload.vesselImo || null);
  const ownerName = payload.linked_owner_name || payload.owner_name || payload.ownerName || payload.shipowner_name || payload.shipownerName || '';
  const ownerId = payload.linked_owner_id ?? payload.owner_id ?? payload.ownerCompanyId ?? payload.company_id ?? null;
  const chartererCargoId = payload.charterer_cargo_id ?? payload.cargo_inquiry_id ?? payload.inquiry_id ?? null;

  const defaultValidityHours = payload.validity_hours != null ? Number(payload.validity_hours) : 24;
  const expiryDate = payload.offer_expires_at || new Date(Date.now() + defaultValidityHours * 60 * 60 * 1000).toISOString();

  const counterpartyName = payload.counterparty_name ||
    (payload.shipper_plan_tier === 'pro' ? 'CARGADOR PRO (Confidencial)' : 'CARGADOR DIRECTO (Confidencial)');

  const rateNum = Number(payload.freight_rate ?? payload.freight_rate_usd) || 0;
  const commPct = payload.commission_pct != null && !isNaN(Number(payload.commission_pct)) ? Number(payload.commission_pct) : 1.25;
  const qty = Number(payload.quantity_mt) || 0;
  const commEstimated = payload.commission_estimated_usd ?? payload.estimated_comm_usd ?? (qty > 0 && rateNum > 0 ? (qty * rateNum * (commPct / 100)) : null);
  const brokerDisplayName = payload.broker_display_name || payload.brokerDisplayName || payload.broker_name || payload.brokerName || undefined;

  const fixtureData = {
    ...payload,
    broker_display_name: brokerDisplayName,
    is_blind_offer: true,
    blind_status: payload.blind_status || 'sent_blind',
    status: payload.status || 'FIRM_OFFER',
    charterer_cargo_id: chartererCargoId,
    cargo_inquiry_id: chartererCargoId,
    vessel_name: vesselName,
    vessel_imo: vesselImo,
    linked_vessel_name: vesselName,
    linked_vessel_imo: vesselImo,
    owner_name: ownerName,
    linked_owner_name: ownerName,
    owner_id: ownerId,
    linked_owner_id: ownerId,
    is_tbn: isTbn,
    counterparty_name: counterpartyName,
    freight_rate: rateNum,
    freight_rate_usd: rateNum,
    commission_pct: commPct,
    commission_estimated_usd: commEstimated != null ? Number(Number(commEstimated).toFixed(2)) : undefined,
    offer_expires_at: expiryDate,
  };

  return createBrokerFixture(fixtureData);
}

/**
 * PATCH /api/broker-fixtures (action: 'identify_unlock')
 * Unlocks real contact and counterparty details after charterer acceptance with NDA confirmation.
 */
export async function identifyAndUnlockFixture(fixtureId, options = {}) {
  const brokerUserId = options.broker_user_id || getActiveBrokerUserId() || 'broker';
  if (!fixtureId) throw new Error('Fixture ID is required to identify and unlock');

  const payload = {
    id: String(fixtureId),
    broker_user_id: brokerUserId,
    action: 'identify_unlock',
    blind_status: 'broker_identified_unlocked',
    status: options.status || 'ON_SUBS',
    nda_confirmed: true,
    broker_name: options.broker_name !== undefined ? options.broker_name : undefined,
    broker_contact_name: options.broker_contact_name !== undefined ? options.broker_contact_name : undefined,
    broker_email: options.broker_email !== undefined ? options.broker_email : undefined,
    broker_phone: options.broker_phone !== undefined ? options.broker_phone : undefined,
    ...options,
  };

  // Enforce same-origin relative endpoint to hit local Netlify function without cross-site redirect
  const url = '/api/broker-fixtures';
  const baseHeaders = buildDataBridgeHeaders();
  const headers = {
    ...baseHeaders,
    'Content-Type': 'application/json',
    'x-role': 'BROKER',
    'x-user-id': brokerUserId,
  };

  const response = await fetch(url, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error unlocking fixture: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * PATCH /api/broker-fixtures
 * Allows reviewing/changing linked shipowner or vessel before unlocking identification.
 */
export async function updateLinkedVessel(fixtureId, vesselPayload = {}) {
  const origin = resolveDataBridgeOrigin();
  const brokerUserId = vesselPayload.broker_user_id || getActiveBrokerUserId();
  if (!fixtureId) throw new Error('Fixture ID is required to update linked vessel');

  const isTbn = vesselPayload.is_tbn !== undefined
    ? Boolean(vesselPayload.is_tbn)
    : (vesselPayload.isTbn !== undefined ? Boolean(vesselPayload.isTbn) : undefined);

  const vName = vesselPayload.linked_vessel_name ?? vesselPayload.vessel_name ?? vesselPayload.vesselName;
  const vImo = vesselPayload.linked_vessel_imo ?? vesselPayload.vessel_imo ?? vesselPayload.vesselImo;
  const oName = vesselPayload.linked_owner_name ?? vesselPayload.owner_name ?? vesselPayload.ownerName;
  const oId = vesselPayload.linked_owner_id ?? vesselPayload.owner_id;

  const payload = {
    id: String(fixtureId),
    broker_user_id: brokerUserId,
    action: 'update_linked_vessel',
  };

  if (vName !== undefined) {
    payload.vessel_name = isTbn ? 'TBN' : vName;
    payload.linked_vessel_name = isTbn ? 'TBN' : vName;
  }
  if (vImo !== undefined) {
    payload.vessel_imo = isTbn ? null : vImo;
    payload.linked_vessel_imo = isTbn ? null : vImo;
  }
  if (oName !== undefined) {
    payload.owner_name = oName;
    payload.linked_owner_name = oName;
  }
  if (oId !== undefined) {
    payload.owner_id = oId;
    payload.linked_owner_id = oId;
  }
  if (isTbn !== undefined) {
    payload.is_tbn = isTbn;
    if (isTbn) {
      payload.vessel_name = 'TBN';
      payload.linked_vessel_name = 'TBN';
      payload.vessel_imo = null;
      payload.linked_vessel_imo = null;
    }
  }
  if (vesselPayload.freight_rate_usd !== undefined || vesselPayload.freight_rate !== undefined) {
    const rate = Number(vesselPayload.freight_rate ?? vesselPayload.freight_rate_usd);
    payload.freight_rate_usd = rate;
    payload.freight_rate = rate;
  }
  if (vesselPayload.commission_pct !== undefined) {
    payload.commission_pct = Number(vesselPayload.commission_pct);
  }
  if (vesselPayload.commission_estimated_usd !== undefined || vesselPayload.estimated_comm_usd !== undefined) {
    payload.commission_estimated_usd = Number(vesselPayload.commission_estimated_usd ?? vesselPayload.estimated_comm_usd);
  }
  if (vesselPayload.offer_expires_at !== undefined) {
    payload.offer_expires_at = vesselPayload.offer_expires_at;
  }
  if (vesselPayload.notes !== undefined) {
    payload.notes = vesselPayload.notes;
  }
  if (vesselPayload.blind_status !== undefined) {
    payload.blind_status = vesselPayload.blind_status;
  }
  if (vesselPayload.status !== undefined) {
    payload.status = vesselPayload.status;
  }

  const url = `${origin}/api/broker-fixtures`;
  const response = await fetch(url, {
    method: 'PATCH',
    headers: buildDataBridgeHeaders(),
    body: JSON.stringify(payload),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error updating linked vessel: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * GET /api/broker-fixtures?chartererCargoId=...&viewer=charterer
 * Fetches broker offers submitted for a charterer cargo requirement.
 */
export async function getChartererBrokerOffers(chartererCargoId) {
  if (!chartererCargoId) return { success: true, fixtures: [], offers: [] };
  const origin = resolveDataBridgeOrigin();
  const url = `${origin}/api/broker-fixtures?chartererCargoId=${encodeURIComponent(chartererCargoId)}&viewer=charterer`;

  const response = await fetch(url, {
    method: 'GET',
    headers: buildDataBridgeHeaders(),
    mode: 'cors',
    signal: AbortSignal.timeout(5000),
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error fetching charterer broker offers: ${response.status} ${response.statusText}`);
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
  if (typeof window !== 'undefined' && !hasConfirmedSession()) {
    return { success: true, contacts: [], counts: { total: 0, favorites: 0, shipowners: 0, charterers: 0, portAgents: 0, coBrokers: 0 } };
  }
  const origin = resolveDataBridgeOrigin();
  const brokerUserId = params.brokerUserId || getActiveBrokerUserId();
  const query = new URLSearchParams();

  if (brokerUserId) query.set('brokerUserId', brokerUserId);
  if (params.role && params.role !== 'ALL') query.set('role', params.role);
  if (params.favoriteOnly) query.set('favoriteOnly', 'true');
  if (params.tag) query.set('tag', params.tag);
  if (params.search) query.set('search', params.search);

  const url = `${origin}/api/broker-contacts?${query.toString()}`;
  const controller = new AbortController();
  const timeoutMs = Number(params.timeoutMs) || 10000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: buildDataBridgeHeaders(),
      mode: 'cors',
      signal: params.signal || controller.signal,
      retries: 0
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || `Error fetching broker contacts: ${response.status} ${response.statusText}`);
    }

    return response.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * POST /api/broker-contacts
 * Upsert safe contact in Neon via DataBridge
 */
export async function upsertBrokerContact(contactData = {}, options = {}) {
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
  const controller = new AbortController();
  const timeoutMs = Number(options.timeoutMs || contactData.timeoutMs) || 10000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: buildDataBridgeHeaders(),
      body: JSON.stringify(payload),
      mode: 'cors',
      signal: options.signal || contactData.signal || controller.signal,
      retries: 0
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || `Error saving broker contact: ${response.status} ${response.statusText}`);
    }

    return response.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * PATCH /api/broker-contacts
 * Partially update a contact
 */
export async function updateBrokerContact(updateData = {}, options = {}) {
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
  const controller = new AbortController();
  const timeoutMs = Number(options.timeoutMs || updateData.timeoutMs) || 10000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'PATCH',
      headers: buildDataBridgeHeaders(),
      body: JSON.stringify(payload),
      mode: 'cors',
      signal: options.signal || updateData.signal || controller.signal,
      retries: 0
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || `Error updating contact: ${response.status} ${response.statusText}`);
    }

    return response.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * DELETE /api/broker-contacts?brokerUserId=...&(id=...|companyId=...)
 */
export async function deleteBrokerContact(target = {}, maybeBrokerUserId, options = {}) {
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
  const controller = new AbortController();
  const timeoutMs = Number(options.timeoutMs || target?.timeoutMs) || 10000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'DELETE',
      headers: buildDataBridgeHeaders(),
      mode: 'cors',
      signal: options.signal || target?.signal || controller.signal,
      retries: 0
    });

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error || `Error deleting contact: ${response.status} ${response.statusText}`);
    }

    return response.json();
  } finally {
    clearTimeout(timer);
  }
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

export function saveLocalBrokerOrder(brokerUserIdOrOrder, maybeOrder) {
  let effectiveUserId;
  let order;
  if (typeof brokerUserIdOrOrder === 'object' && brokerUserIdOrOrder !== null && maybeOrder === undefined) {
    order = brokerUserIdOrOrder;
    effectiveUserId = order.brokerUserId || getActiveBrokerUserId();
  } else {
    effectiveUserId = brokerUserIdOrOrder || getActiveBrokerUserId();
    order = maybeOrder || {};
  }
  const storage = getOrdersStorage();
  const currentOrders = getLocalBrokerOrders(effectiveUserId);

  const orderId = order.id ? String(order.id) : `brk_ord_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const polCountryNorm = order.polCountry ? String(order.polCountry).trim().slice(0, 2).toUpperCase() : '';
  const podCountryNorm = order.podCountry ? String(order.podCountry).trim().slice(0, 2).toUpperCase() : '';

  const loadRateNorm = order.loadRateMtDay != null && order.loadRateMtDay !== '' && !isNaN(Number(order.loadRateMtDay)) && Number(order.loadRateMtDay) > 0
    ? Number(order.loadRateMtDay)
    : '';
  const dischargeRateNorm = order.dischargeRateMtDay != null && order.dischargeRateMtDay !== '' && !isNaN(Number(order.dischargeRateMtDay)) && Number(order.dischargeRateMtDay) > 0
    ? Number(order.dischargeRateMtDay)
    : '';
  const laytimePolNorm = order.laytimePol && String(order.laytimePol).trim()
    ? String(order.laytimePol).trim().toUpperCase()
    : 'SHINC';
  const laytimePodNorm = order.laytimePod && String(order.laytimePod).trim()
    ? String(order.laytimePod).trim().toUpperCase()
    : 'SHINC';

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
    loadRateMtDay: loadRateNorm,
    dischargeRateMtDay: dischargeRateNorm,
    laytimePol: laytimePolNorm,
    laytimePod: laytimePodNorm,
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
    status: order.status || order.order_status || 'OPEN',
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

export function deleteLocalBrokerOrder(brokerUserIdOrOrderId, maybeOrderId) {
  let effectiveUserId;
  let targetId;
  if (maybeOrderId === undefined) {
    effectiveUserId = getActiveBrokerUserId();
    targetId = String(brokerUserIdOrOrderId);
  } else {
    effectiveUserId = brokerUserIdOrOrderId || getActiveBrokerUserId();
    targetId = String(maybeOrderId);
  }
  const storage = getOrdersStorage();
  const currentOrders = getLocalBrokerOrders(effectiveUserId);

  const filtered = currentOrders.filter((o) => String(o.id) !== targetId);
  try {
    storage.setItem(`seacharter_broker_orders_${effectiveUserId}`, JSON.stringify(filtered));
  } catch (err) {
    console.warn('[BrokerService] Error deleting local broker order:', err);
  }

  return { success: true, deletedId: targetId };
}

/**
 * GET /api/broker-private-orders?brokerUserId=...
 * Fetches active private orders from Neon PostgreSQL via DataBridge.
 */
export async function fetchBrokerPrivateOrders(brokerUserId) {
  if (typeof window !== 'undefined' && !hasConfirmedSession()) {
    return { success: true, orders: [] };
  }
  const origin = resolveDataBridgeOrigin();
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const query = new URLSearchParams();
  if (effectiveUserId) query.set('brokerUserId', effectiveUserId);

  const url = `${origin}/api/broker-private-orders?${query.toString()}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: buildDataBridgeHeaders(),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error fetching broker private orders: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * POST /api/broker-private-orders
 * Creates a private order in Neon PostgreSQL via DataBridge.
 */
export async function createBrokerPrivateOrder(orderData = {}) {
  const origin = resolveDataBridgeOrigin();
  const effectiveUserId = orderData.broker_user_id || orderData.brokerUserId || getActiveBrokerUserId();

  const polCountry = orderData.polCountry
    ? String(orderData.polCountry).trim().slice(0, 2).toUpperCase()
    : (orderData.pol_country ? String(orderData.pol_country).trim().slice(0, 2).toUpperCase() : '');
  const podCountry = orderData.podCountry
    ? String(orderData.podCountry).trim().slice(0, 2).toUpperCase()
    : (orderData.pod_country ? String(orderData.pod_country).trim().slice(0, 2).toUpperCase() : '');

  const loadRate = orderData.loadRateMtDay ?? orderData.load_rate_mt_day;
  const dischargeRate = orderData.dischargeRateMtDay ?? orderData.discharge_rate_mt_day;
  const laytimePol = orderData.laytimePol || orderData.laytime_pol || 'SHINC';
  const laytimePod = orderData.laytimePod || orderData.laytime_pod || 'SHINC';

  const payload = {
    id: orderData.id,
    broker_user_id: effectiveUserId,
    brokerUserId: effectiveUserId,
    is_private: true,
    isPrivate: true,
    pol_name: orderData.polName || orderData.pol_name || '',
    polName: orderData.polName || orderData.pol_name || '',
    pol_country: polCountry,
    polCountry: polCountry,
    pod_name: orderData.podName || orderData.pod_name || '',
    podName: orderData.podName || orderData.pod_name || '',
    pod_country: podCountry,
    podCountry: podCountry,
    corridor: orderData.corridor || 'MED',
    cargo_product: orderData.cargoProduct || orderData.cargo_product || '',
    cargoProduct: orderData.cargoProduct || orderData.cargo_product || '',
    cargo_qty_mt: orderData.cargoQtyMt != null && orderData.cargoQtyMt !== '' ? Number(orderData.cargoQtyMt) : (orderData.cargo_qty_mt != null && orderData.cargo_qty_mt !== '' ? Number(orderData.cargo_qty_mt) : null),
    cargoQtyMt: orderData.cargoQtyMt != null && orderData.cargoQtyMt !== '' ? Number(orderData.cargoQtyMt) : (orderData.cargo_qty_mt != null && orderData.cargo_qty_mt !== '' ? Number(orderData.cargo_qty_mt) : null),
    load_rate_mt_day: loadRate != null && loadRate !== '' && !isNaN(Number(loadRate)) ? Number(loadRate) : null,
    loadRateMtDay: loadRate != null && loadRate !== '' && !isNaN(Number(loadRate)) ? Number(loadRate) : null,
    discharge_rate_mt_day: dischargeRate != null && dischargeRate !== '' && !isNaN(Number(dischargeRate)) ? Number(dischargeRate) : null,
    dischargeRateMtDay: dischargeRate != null && dischargeRate !== '' && !isNaN(Number(dischargeRate)) ? Number(dischargeRate) : null,
    laytime_pol: laytimePol ? String(laytimePol).trim().toUpperCase() : 'SHINC',
    laytimePol: laytimePol ? String(laytimePol).trim().toUpperCase() : 'SHINC',
    laytime_pod: laytimePod ? String(laytimePod).trim().toUpperCase() : 'SHINC',
    laytimePod: laytimePod ? String(laytimePod).trim().toUpperCase() : 'SHINC',
    laydays_start_at: orderData.laydaysStartAt || orderData.laydays_start_at || '',
    laydaysStartAt: orderData.laydaysStartAt || orderData.laydays_start_at || '',
    cancelling_at: orderData.cancellingAt || orderData.cancelling_at || '',
    cancellingAt: orderData.cancellingAt || orderData.cancelling_at || '',
    loading_terms: orderData.loadingTerms || orderData.loading_terms || 'FIOS BSS 1/1',
    loadingTerms: orderData.loadingTerms || orderData.loading_terms || 'FIOS BSS 1/1',
    freight_target: orderData.freightTarget != null && orderData.freightTarget !== '' ? Number(orderData.freightTarget) : (orderData.freight_target != null && orderData.freight_target !== '' ? Number(orderData.freight_target) : null),
    freightTarget: orderData.freightTarget != null && orderData.freightTarget !== '' ? Number(orderData.freightTarget) : (orderData.freight_target != null && orderData.freight_target !== '' ? Number(orderData.freight_target) : null),
    commission_pct: orderData.commissionPct != null && !isNaN(Number(orderData.commissionPct)) ? Number(orderData.commissionPct) : (orderData.commission_pct != null && !isNaN(Number(orderData.commission_pct)) ? Number(orderData.commission_pct) : 1.25),
    commissionPct: orderData.commissionPct != null && !isNaN(Number(orderData.commissionPct)) ? Number(orderData.commissionPct) : (orderData.commission_pct != null && !isNaN(Number(orderData.commission_pct)) ? Number(orderData.commission_pct) : 1.25),
    charterer_name: orderData.chartererName || orderData.charterer_name || '',
    chartererName: orderData.chartererName || orderData.charterer_name || '',
    status: orderData.status || orderData.order_status || 'OPEN',
    order_status: orderData.status || orderData.order_status || 'OPEN',
    notes: orderData.notes || '',
    mandate_type: orderData.mandateType || orderData.mandate_type || 'EXCLUSIVE_MANDATE',
    mandateType: orderData.mandateType || orderData.mandate_type || 'EXCLUSIVE_MANDATE',
    mandate_doc_base64: orderData.mandateDocBase64 || orderData.mandate_doc_base64 || null,
    mandateDocBase64: orderData.mandateDocBase64 || orderData.mandate_doc_base64 || null,
    mandate_doc_filename: orderData.mandateDocFilename || orderData.mandate_doc_filename || null,
    mandateDocFilename: orderData.mandateDocFilename || orderData.mandate_doc_filename || null,
    mandate_doc_size: orderData.mandateDocSize != null ? Number(orderData.mandateDocSize) : (orderData.mandate_doc_size != null ? Number(orderData.mandate_doc_size) : null),
    mandateDocSize: orderData.mandateDocSize != null ? Number(orderData.mandateDocSize) : (orderData.mandate_doc_size != null ? Number(orderData.mandate_doc_size) : null),
  };

  const url = `${origin}/api/broker-private-orders`;
  const response = await fetch(url, {
    method: 'POST',
    headers: buildDataBridgeHeaders(),
    body: JSON.stringify(payload),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error creating broker private order: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * PATCH /api/broker-private-orders
 * Updates a private order in Neon PostgreSQL via DataBridge.
 */
export async function updateBrokerPrivateOrder(orderData = {}) {
  const origin = resolveDataBridgeOrigin();
  const effectiveUserId = orderData.broker_user_id || orderData.brokerUserId || getActiveBrokerUserId();

  const polCountry = orderData.polCountry
    ? String(orderData.polCountry).trim().slice(0, 2).toUpperCase()
    : (orderData.pol_country ? String(orderData.pol_country).trim().slice(0, 2).toUpperCase() : '');
  const podCountry = orderData.podCountry
    ? String(orderData.podCountry).trim().slice(0, 2).toUpperCase()
    : (orderData.pod_country ? String(orderData.pod_country).trim().slice(0, 2).toUpperCase() : '');

  const loadRate = orderData.loadRateMtDay ?? orderData.load_rate_mt_day;
  const dischargeRate = orderData.dischargeRateMtDay ?? orderData.discharge_rate_mt_day;
  const laytimePol = orderData.laytimePol || orderData.laytime_pol || 'SHINC';
  const laytimePod = orderData.laytimePod || orderData.laytime_pod || 'SHINC';

  const payload = {
    id: orderData.id,
    broker_user_id: effectiveUserId,
    brokerUserId: effectiveUserId,
    is_private: true,
    isPrivate: true,
    pol_name: orderData.polName || orderData.pol_name || '',
    polName: orderData.polName || orderData.pol_name || '',
    pol_country: polCountry,
    polCountry: polCountry,
    pod_name: orderData.podName || orderData.pod_name || '',
    podName: orderData.podName || orderData.pod_name || '',
    pod_country: podCountry,
    podCountry: podCountry,
    corridor: orderData.corridor || 'MED',
    cargo_product: orderData.cargoProduct || orderData.cargo_product || '',
    cargoProduct: orderData.cargoProduct || orderData.cargo_product || '',
    cargo_qty_mt: orderData.cargoQtyMt != null && orderData.cargoQtyMt !== '' ? Number(orderData.cargoQtyMt) : (orderData.cargo_qty_mt != null && orderData.cargo_qty_mt !== '' ? Number(orderData.cargo_qty_mt) : null),
    cargoQtyMt: orderData.cargoQtyMt != null && orderData.cargoQtyMt !== '' ? Number(orderData.cargoQtyMt) : (orderData.cargo_qty_mt != null && orderData.cargo_qty_mt !== '' ? Number(orderData.cargo_qty_mt) : null),
    load_rate_mt_day: loadRate != null && loadRate !== '' && !isNaN(Number(loadRate)) ? Number(loadRate) : null,
    loadRateMtDay: loadRate != null && loadRate !== '' && !isNaN(Number(loadRate)) ? Number(loadRate) : null,
    discharge_rate_mt_day: dischargeRate != null && dischargeRate !== '' && !isNaN(Number(dischargeRate)) ? Number(dischargeRate) : null,
    dischargeRateMtDay: dischargeRate != null && dischargeRate !== '' && !isNaN(Number(dischargeRate)) ? Number(dischargeRate) : null,
    laytime_pol: laytimePol ? String(laytimePol).trim().toUpperCase() : 'SHINC',
    laytimePol: laytimePol ? String(laytimePol).trim().toUpperCase() : 'SHINC',
    laytime_pod: laytimePod ? String(laytimePod).trim().toUpperCase() : 'SHINC',
    laytimePod: laytimePod ? String(laytimePod).trim().toUpperCase() : 'SHINC',
    laydays_start_at: orderData.laydaysStartAt || orderData.laydays_start_at || '',
    laydaysStartAt: orderData.laydaysStartAt || orderData.laydays_start_at || '',
    cancelling_at: orderData.cancellingAt || orderData.cancelling_at || '',
    cancellingAt: orderData.cancellingAt || orderData.cancelling_at || '',
    loading_terms: orderData.loadingTerms || orderData.loading_terms || 'FIOS BSS 1/1',
    loadingTerms: orderData.loadingTerms || orderData.loading_terms || 'FIOS BSS 1/1',
    freight_target: orderData.freightTarget != null && orderData.freightTarget !== '' ? Number(orderData.freightTarget) : (orderData.freight_target != null && orderData.freight_target !== '' ? Number(orderData.freight_target) : null),
    freightTarget: orderData.freightTarget != null && orderData.freightTarget !== '' ? Number(orderData.freightTarget) : (orderData.freight_target != null && orderData.freight_target !== '' ? Number(orderData.freight_target) : null),
    commission_pct: orderData.commissionPct != null && !isNaN(Number(orderData.commissionPct)) ? Number(orderData.commissionPct) : (orderData.commission_pct != null && !isNaN(Number(orderData.commission_pct)) ? Number(orderData.commission_pct) : 1.25),
    commissionPct: orderData.commissionPct != null && !isNaN(Number(orderData.commissionPct)) ? Number(orderData.commissionPct) : (orderData.commission_pct != null && !isNaN(Number(orderData.commission_pct)) ? Number(orderData.commission_pct) : 1.25),
    charterer_name: orderData.chartererName || orderData.charterer_name || '',
    chartererName: orderData.chartererName || orderData.charterer_name || '',
    status: orderData.status || orderData.order_status || 'OPEN',
    order_status: orderData.status || orderData.order_status || 'OPEN',
    notes: orderData.notes || '',
    mandate_type: orderData.mandateType || orderData.mandate_type || 'EXCLUSIVE_MANDATE',
    mandateType: orderData.mandateType || orderData.mandate_type || 'EXCLUSIVE_MANDATE',
    mandate_doc_base64: orderData.mandateDocBase64 || orderData.mandate_doc_base64 || null,
    mandateDocBase64: orderData.mandateDocBase64 || orderData.mandate_doc_base64 || null,
    mandate_doc_filename: orderData.mandateDocFilename || orderData.mandate_doc_filename || null,
    mandateDocFilename: orderData.mandateDocFilename || orderData.mandate_doc_filename || null,
    mandate_doc_size: orderData.mandateDocSize != null ? Number(orderData.mandateDocSize) : (orderData.mandate_doc_size != null ? Number(orderData.mandate_doc_size) : null),
    mandateDocSize: orderData.mandateDocSize != null ? Number(orderData.mandateDocSize) : (orderData.mandate_doc_size != null ? Number(orderData.mandate_doc_size) : null),
  };

  const url = `${origin}/api/broker-private-orders`;
  const response = await fetch(url, {
    method: 'PATCH',
    headers: buildDataBridgeHeaders(),
    body: JSON.stringify(payload),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error updating broker private order: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * DELETE /api/broker-private-orders?orderId=...&brokerUserId=...
 * Deletes a private order from Neon PostgreSQL via DataBridge.
 */
export async function deleteBrokerPrivateOrder(orderId, brokerUserId) {
  const origin = resolveDataBridgeOrigin();
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const targetId = orderId != null && typeof orderId === 'object' ? (orderId.id || orderId.orderId) : orderId;

  if (!targetId) {
    throw new Error('Order ID is required to delete private order');
  }

  const query = new URLSearchParams();
  if (effectiveUserId) query.set('brokerUserId', effectiveUserId);
  query.set('id', String(targetId));
  query.set('orderId', String(targetId));

  const url = `${origin}/api/broker-private-orders?${query.toString()}`;
  const response = await fetch(url, {
    method: 'DELETE',
    headers: buildDataBridgeHeaders(),
    body: JSON.stringify({ id: targetId, orderId: targetId, brokerUserId: effectiveUserId }),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error deleting broker private order: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * ARCHIVE / RESTORE Broker Private Order
 */
export async function archiveBrokerPrivateOrder(orderId, brokerUserId) {
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const targetId = orderId != null && typeof orderId === 'object' ? (orderId.id || orderId.orderId) : orderId;

  if (!targetId) {
    throw new Error('Order ID is required to archive private order');
  }

  // 1. Actualizar en caché local
  const currentOrders = getLocalBrokerOrders(effectiveUserId);
  const targetOrder = currentOrders.find((o) => String(o.id) === String(targetId));
  if (targetOrder) {
    saveLocalBrokerOrder(effectiveUserId, { ...targetOrder, status: 'ARCHIVED' });
  }

  // 2. Persistir en backend vía PATCH
  return updateBrokerPrivateOrder({
    ...(targetOrder || {}),
    id: targetId,
    brokerUserId: effectiveUserId,
    status: 'ARCHIVED',
    order_status: 'ARCHIVED',
  });
}

export async function restoreBrokerPrivateOrder(orderId, brokerUserId) {
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const targetId = orderId != null && typeof orderId === 'object' ? (orderId.id || orderId.orderId) : orderId;

  if (!targetId) {
    throw new Error('Order ID is required to restore private order');
  }

  // 1. Actualizar en caché local
  const currentOrders = getLocalBrokerOrders(effectiveUserId);
  const targetOrder = currentOrders.find((o) => String(o.id) === String(targetId));
  if (targetOrder) {
    saveLocalBrokerOrder(effectiveUserId, { ...targetOrder, status: 'OPEN' });
  }

  // 2. Persistir en backend vía PATCH
  return updateBrokerPrivateOrder({
    ...(targetOrder || {}),
    id: targetId,
    brokerUserId: effectiveUserId,
    status: 'OPEN',
    order_status: 'OPEN',
  });
}

/**
 * ARCHIVED MARKET CARGOES (Descartadas de Mesa del Broker)
 * Almacenamiento aislado por usuario en localStorage bajo clave seacharter_broker_archived_cargoes_${userId}
 */
export function getBrokerArchivedCargoIds(brokerUserId) {
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const storage = getOrdersStorage();
  try {
    const raw = storage.getItem(`seacharter_broker_archived_cargoes_${effectiveUserId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch (err) {
    console.warn('[BrokerService] Error reading archived cargo IDs:', err);
    return [];
  }
}

export function addBrokerArchivedCargoId(cargoId, brokerUserId) {
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const storage = getOrdersStorage();
  const current = getBrokerArchivedCargoIds(effectiveUserId);
  const strId = String(cargoId);
  if (!current.includes(strId)) {
    const updated = [...current, strId];
    try {
      storage.setItem(`seacharter_broker_archived_cargoes_${effectiveUserId}`, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  }
  return current;
}

export function removeBrokerArchivedCargoId(cargoId, brokerUserId) {
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const storage = getOrdersStorage();
  const current = getBrokerArchivedCargoIds(effectiveUserId);
  const strId = String(cargoId);
  const updated = current.filter((id) => id !== strId);
  try {
    storage.setItem(`seacharter_broker_archived_cargoes_${effectiveUserId}`, JSON.stringify(updated));
  } catch (_) {}
  return updated;
}

/**
 * ARCHIVED PIPELINE FIXTURES (Expedientes archivados de Mesa del Broker)
 * Almacenamiento aislado por usuario en localStorage bajo clave seacharter_broker_archived_fixtures_${userId}
 */
export function getBrokerArchivedFixtureIds(brokerUserId) {
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const storage = getOrdersStorage();
  try {
    const raw = storage.getItem(`seacharter_broker_archived_fixtures_${effectiveUserId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch (err) {
    console.warn('[BrokerService] Error reading archived fixture IDs:', err);
    return [];
  }
}

export function addBrokerArchivedFixtureId(fixtureId, brokerUserId) {
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const storage = getOrdersStorage();
  const current = getBrokerArchivedFixtureIds(effectiveUserId);
  const strId = String(fixtureId);
  if (!current.includes(strId)) {
    const updated = [...current, strId];
    try {
      storage.setItem(`seacharter_broker_archived_fixtures_${effectiveUserId}`, JSON.stringify(updated));
    } catch (_) {}
    return updated;
  }
  return current;
}

export function removeBrokerArchivedFixtureId(fixtureId, brokerUserId) {
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const storage = getOrdersStorage();
  const current = getBrokerArchivedFixtureIds(effectiveUserId);
  const strId = String(fixtureId);
  const updated = current.filter((id) => id !== strId);
  try {
    storage.setItem(`seacharter_broker_archived_fixtures_${effectiveUserId}`, JSON.stringify(updated));
  } catch (_) {}
  return updated;
}

/**
 * GET /api/broker-open-positions?brokerUserId=...&corridor=...&openCountry=...&minDwt=...&maxDwt=...
 * Fetches open vessels (position lists) from Neon PostgreSQL via DataBridge.
 */
export async function fetchBrokerOpenPositions(params = {}) {
  if (typeof window !== 'undefined' && !hasConfirmedSession()) {
    return { success: true, positions: [] };
  }
  const origin = resolveDataBridgeOrigin();
  const effectiveUserId = params.brokerUserId || params.broker_user_id || getActiveBrokerUserId();
  const query = new URLSearchParams();

  if (effectiveUserId) query.set('brokerUserId', effectiveUserId);
  if (params.corridor && params.corridor !== 'ALL') query.set('corridor', params.corridor);
  if (params.openCountry || params.open_country) query.set('openCountry', (params.openCountry || params.open_country).toUpperCase());
  if (params.minDwt != null && params.minDwt !== '') query.set('minDwt', String(params.minDwt));
  if (params.maxDwt != null && params.maxDwt !== '') query.set('maxDwt', String(params.maxDwt));
  if (params.openDateFrom || params.open_date_from || params.from) query.set('from', params.openDateFrom || params.open_date_from || params.from);
  if (params.openDateTo || params.open_date_to || params.to) query.set('to', params.openDateTo || params.open_date_to || params.to);
  if (params.search) query.set('search', params.search);

  const url = `${origin}/api/broker-open-positions?${query.toString()}`;
  const response = await fetch(url, {
    method: 'GET',
    headers: buildDataBridgeHeaders(),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error fetching broker open positions: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * POST /api/broker-open-positions
 * Creates one open vessel position or a batch of positions (or rawText) in Neon PostgreSQL via DataBridge.
 */
export async function createBrokerOpenPosition(positionData = {}) {
  const origin = resolveDataBridgeOrigin();
  const effectiveUserId = positionData.brokerUserId || positionData.broker_user_id || getActiveBrokerUserId();

  let payload;
  if (typeof positionData.rawText === 'string') {
    payload = {
      brokerUserId: effectiveUserId,
      broker_user_id: effectiveUserId,
      rawText: positionData.rawText,
    };
  } else if (Array.isArray(positionData.positions)) {
    payload = {
      brokerUserId: effectiveUserId,
      broker_user_id: effectiveUserId,
      positions: positionData.positions,
    };
  } else {
    const todayIso = new Date().toISOString().slice(0, 10);
    const dateFrom = positionData.open_date_from || positionData.openDateFrom || todayIso;
    const imoNorm = positionData.imo_number ? String(positionData.imo_number).replace(/\D/g, '') : (positionData.imo ? String(positionData.imo).replace(/\D/g, '') : '');
    const ownerNorm = positionData.owner_name || positionData.ownerName || positionData.shipowner_name || positionData.shipownerName || positionData.armador || '';

    payload = {
      id: positionData.id,
      brokerUserId: effectiveUserId,
      broker_user_id: effectiveUserId,
      vessel_name: positionData.vessel_name || positionData.vesselName || '',
      vesselName: positionData.vessel_name || positionData.vesselName || '',
      imo: imoNorm,
      imo_number: imoNorm,
      imoNumber: imoNorm,
      dwt: positionData.dwt != null && positionData.dwt !== '' ? Number(positionData.dwt) : null,
      vessel_type: positionData.vessel_type || positionData.vesselType || 'General Cargo',
      vesselType: positionData.vessel_type || positionData.vesselType || 'General Cargo',
      open_port: positionData.open_port || positionData.openPort || '',
      openPort: positionData.open_port || positionData.openPort || '',
      open_country: positionData.open_country ? String(positionData.open_country).toUpperCase() : (positionData.openCountry ? String(positionData.openCountry).toUpperCase() : ''),
      openCountry: positionData.open_country ? String(positionData.open_country).toUpperCase() : (positionData.openCountry ? String(positionData.openCountry).toUpperCase() : ''),
      open_date_from: dateFrom,
      openDateFrom: dateFrom,
      open_date_to: positionData.open_date_to || positionData.openDateTo || '',
      openDateTo: positionData.open_date_to || positionData.openDateTo || '',
      shipowner_name: ownerNorm,
      shipownerName: ownerNorm,
      owner_name: ownerNorm,
      ownerName: ownerNorm,
      notes: positionData.notes || '',
      corridor: positionData.corridor || 'MED',
    };
  }

  const url = `${origin}/api/broker-open-positions`;
  const response = await fetch(url, {
    method: 'POST',
    headers: buildDataBridgeHeaders(),
    body: JSON.stringify(payload),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error creating broker open position: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * DELETE /api/broker-open-positions?positionId=...&brokerUserId=...
 * Deletes an open vessel position from Neon PostgreSQL via DataBridge.
 */
export async function deleteBrokerOpenPosition(positionId, brokerUserId) {
  const origin = resolveDataBridgeOrigin();
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const targetId = positionId != null && typeof positionId === 'object' ? (positionId.id || positionId.positionId) : positionId;

  if (!targetId) {
    throw new Error('Position ID is required to delete open position');
  }

  const query = new URLSearchParams();
  if (effectiveUserId) query.set('brokerUserId', effectiveUserId);
  query.set('id', String(targetId));
  query.set('positionId', String(targetId));

  const url = `${origin}/api/broker-open-positions?${query.toString()}`;
  const response = await fetch(url, {
    method: 'DELETE',
    headers: buildDataBridgeHeaders(),
    body: JSON.stringify({ id: targetId, positionId: targetId, brokerUserId: effectiveUserId }),
    mode: 'cors'
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error deleting broker open position: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * POST /api/broker-open-positions
 * Action: 'enrich_ais'
 * Enriches an open vessel position with hybrid AIS data (cache or live provider).
 */
export async function enrichBrokerOpenPositionAis(positionId, brokerUserId, { forceRefresh = false } = {}) {
  const origin = resolveDataBridgeOrigin();
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const targetId = positionId != null && typeof positionId === 'object' ? (positionId.id || positionId.positionId) : positionId;

  if (!targetId) {
    throw new Error('Position ID is required to enrich open position with AIS');
  }

  const payload = {
    action: 'enrich_ais',
    id: targetId,
    brokerUserId: effectiveUserId,
    forceRefresh: Boolean(forceRefresh),
  };

  const url = `${origin}/api/broker-open-positions`;
  const response = await fetch(url, {
    method: 'POST',
    headers: buildDataBridgeHeaders(),
    body: JSON.stringify(payload),
    mode: 'cors',
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error || `Error enriching open position with AIS: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

/**
 * Helper to compute ballast distance and estimated days from open vessel AIS position to POL coordinates.
 * Haversine great-circle distance * 1.18 maritime routing factor.
 * Days = distanceNm / (speedKnots * 24) where speedKnots defaults to 10.5 if < 5 knots.
 */
export function computeBallastEstimateToPol(pos, polCoords) {
  if (!pos || pos.ais_lat == null || pos.ais_lon == null) return null;
  const lat1 = Number(pos.ais_lat);
  const lon1 = Number(pos.ais_lon);
  if (!Number.isFinite(lat1) || !Number.isFinite(lon1)) return null;

  let lat2 = null;
  let lon2 = null;
  if (polCoords) {
    if (Array.isArray(polCoords) && polCoords.length >= 2) {
      lat2 = Number(polCoords[0]);
      lon2 = Number(polCoords[1]);
    } else if (typeof polCoords === 'object') {
      lat2 = polCoords.lat != null ? Number(polCoords.lat) : (polCoords.latitude != null ? Number(polCoords.latitude) : null);
      lon2 = polCoords.lon != null ? Number(polCoords.lon) : (polCoords.lng != null ? Number(polCoords.lng) : (polCoords.longitude != null ? Number(polCoords.longitude) : null));
    }
  }
  if (!Number.isFinite(lat2) || !Number.isFinite(lon2)) return null;

  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const greatCircleNm = 3440.065 * c;
  const distanceNm = Math.round(greatCircleNm * 1.18);

  const rawSpeed = Number(pos.ais_speed_knots);
  const speed = (!isNaN(rawSpeed) && rawSpeed >= 5) ? rawSpeed : 10.5;

  const ballastDays = Number((distanceNm / (speed * 24)).toFixed(1));

  return {
    distanceNm,
    speed,
    speedKnots: speed,
    ballastDays,
  };
}

/**
 * Parser for maritime position list text lines
 * Example line: M/V ADAROSE - 12,497 DWT - OPEN BEJAIA 15-18 DEC
 */
export function parsePositionListText(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const results = [];

  for (const line of lines) {
    if (/^(?:good\s+day|please\s+propose|open\s+tonnage|position\s+list|prompt\s+vessels|regards|broker)/i.test(line)) {
      continue;
    }

    // DWT
    let dwt = null;
    const dwtMatch = line.match(/(?:(?:DWT|DWAT)\s*[:=]?\s*(\d{1,3}(?:[.,]\d{3})*|\d+)|\b(\d{1,3}(?:[.,]\d{3})*|\d+)\s*(?:DWT|DWAT|TS\s*DWT|MT\s*DWT)\b)/i);
    if (dwtMatch) {
      const rawNum = dwtMatch[1] || dwtMatch[2];
      dwt = Number(rawNum.replace(/[.,]/g, ''));
    }

    // Open port and dates
    let openPort = '';
    let openDates = '';
    let openDateFrom = '';
    let openDateTo = '';

    const openMatch = line.match(/\b(?:OPEN|OPN)\s+([A-Za-z\s]+?)(?:\s+(\d{1,2}(?:\s*[-–/]\s*\d{1,2})?\s*(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC|ENE|ABR|AGO|DIC|[A-Za-z]{3,})|\d{1,2}\/\d{1,2}(?:\s*[-–]\s*\d{1,2}\/\d{1,2})?|\d{4}-\d{2}-\d{2}|PPT|PROMPT)|\s*[-/,]|\s*$)/i);
    if (openMatch) {
      openPort = openMatch[1].trim();
      if (openMatch[2]) openDates = openMatch[2].trim();
    } else {
      const openSimple = line.match(/\b(?:OPEN|OPN)\s+([A-Za-z\s]+)/i);
      if (openSimple) openPort = openSimple[1].trim();
    }

    // Normalize open port name (remove trailing noise)
    openPort = openPort.replace(/\s+(?:DWT|PPT|PROMPT|OWNERS?|BULK|GEARED).*$/i, '').trim();

    // Vessel name: normalizar y retirar prefijos marítimos antes de dividir la línea por "/"
    const cleanLine = line.replace(/^\s*(?:M\s*[/.]\s*V\.?|MV\b\.?|M\s*[/.]\s*T\.?|MT\b\.?|S\s*[/.]\s*S\.?|SS\b\.?)\s*/i, '').trim();
    let vesselName = '';
    const nameMatch = cleanLine.match(/^([A-Za-z0-9\s.'-]+?)(?:\s*[-/,]\s*|\s+(?:DWT|\d+[\d,.]*\s*DWT|OPEN|OPN))/i);
    if (nameMatch && nameMatch[1]) {
      vesselName = nameMatch[1].replace(/\s*[-/,]\s*$/, '').replace(/\s+(?:DWT|\d+[\d,.]*\s*DWT|OPEN|OPN).*$/i, '').trim();
    } else {
      const parts = cleanLine.split(/[-/,]/);
      if (parts[0]) vesselName = parts[0].trim();
    }

    // Shipowner
    let shipowner = '';
    const ownerMatch = line.match(/\b(?:OWNERS?|OWN|CHRTR?|ACCOUNT)\s*[:=]\s*([^/,;\-]+)/i);
    if (ownerMatch) shipowner = ownerMatch[1].trim();

    // Vessel type
    let vesselType = 'General Cargo';
    if (/\b(?:BULK|BULKER)\b/i.test(line)) vesselType = 'Bulk Carrier';
    else if (/\b(?:CONTAINER|FEEDER)\b/i.test(line)) vesselType = 'Container';
    else if (/\b(?:TANKER|PRODUCT|CHEMICAL)\b/i.test(line)) vesselType = 'Tanker';
    else if (/\b(?:MPP|MULTIPURPOSE)\b/i.test(line)) vesselType = 'MPP / Heavy Lift';
    else if (/\b(?:GEARED)\b/i.test(line)) vesselType = 'Geared General Cargo';

    // Resolve country and corridor from open port
    const openCountry = openPort ? resolvePortCountrySync(openPort) : '';
    const corridor = openCountry ? (suggestCorridorFromCountry(openCountry) || 'MED') : 'MED';

    if (vesselName) {
      results.push({
        id: `open_pos_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        vessel_name: vesselName,
        vesselName,
        imo: '',
        dwt,
        open_port: openPort,
        openPort,
        open_country: openCountry,
        openCountry,
        corridor,
        open_dates: openDates,
        openDates,
        open_date_from: openDateFrom || openDates,
        openDateFrom: openDateFrom || openDates,
        open_date_to: openDateTo,
        openDateTo,
        shipowner_name: shipowner,
        shipownerName: shipowner,
        owner_name: shipowner,
        ownerName: shipowner,
        vessel_type: vesselType,
        vesselType,
        notes: line,
        updatedAt: new Date().toISOString()
      });
    }
  }

  return results;
}

/**
 * Local cache for Open Positions (Position Lists)
 * Devuelve [] si localStorage está vacío (cero datos mock inventados).
 */
export function getLocalBrokerOpenPositions(brokerUserId) {
  const effectiveUserId = brokerUserId || getActiveBrokerUserId();
  const storage = getOrdersStorage();
  try {
    const raw = storage.getItem(`seacharter_broker_open_positions_${effectiveUserId}`);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.warn('[BrokerService] Error reading local broker open positions:', err);
    return [];
  }
}

export function saveLocalBrokerOpenPosition(brokerUserIdOrPos, maybePos) {
  let effectiveUserId;
  let pos;
  if (typeof brokerUserIdOrPos === 'object' && brokerUserIdOrPos !== null && maybePos === undefined) {
    pos = brokerUserIdOrPos;
    effectiveUserId = pos.brokerUserId || getActiveBrokerUserId();
  } else {
    effectiveUserId = brokerUserIdOrPos || getActiveBrokerUserId();
    pos = maybePos || {};
  }
  const storage = getOrdersStorage();
  const currentPositions = getLocalBrokerOpenPositions(effectiveUserId);

  const posId = pos.id ? String(pos.id) : `open_pos_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const openPort = String(pos.open_port || pos.openPort || '').trim();
  const openCountry = pos.open_country
    ? String(pos.open_country).trim().slice(0, 2).toUpperCase()
    : (pos.openCountry ? String(pos.openCountry).trim().slice(0, 2).toUpperCase() : resolvePortCountrySync(openPort));
  const corridor = pos.corridor || (openCountry ? (suggestCorridorFromCountry(openCountry) || 'MED') : 'MED');

  const sanitized = {
    id: posId,
    vessel_name: String(pos.vessel_name || pos.vesselName || '').trim(),
    vesselName: String(pos.vessel_name || pos.vesselName || '').trim(),
    imo: pos.imo ? String(pos.imo).replace(/\D/g, '') : '',
    dwt: pos.dwt != null && pos.dwt !== '' && !isNaN(Number(pos.dwt)) ? Number(pos.dwt) : null,
    vessel_type: pos.vessel_type || pos.vesselType || 'General Cargo',
    vesselType: pos.vessel_type || pos.vesselType || 'General Cargo',
    open_port: openPort,
    openPort,
    open_country: openCountry,
    openCountry,
    corridor,
    open_date_from: pos.open_date_from || pos.openDateFrom || '',
    openDateFrom: pos.open_date_from || pos.openDateFrom || '',
    open_date_to: pos.open_date_to || pos.openDateTo || '',
    openDateTo: pos.open_date_to || pos.openDateTo || '',
    shipowner_name: String(pos.shipowner_name || pos.shipownerName || pos.armador || '').trim(),
    shipownerName: String(pos.shipowner_name || pos.shipownerName || pos.armador || '').trim(),
    notes: String(pos.notes || '').trim(),
    updatedAt: new Date().toISOString(),
    ais_lat: pos.ais_lat !== undefined && pos.ais_lat !== null && pos.ais_lat !== '' ? Number(pos.ais_lat) : (pos.aisLat != null ? Number(pos.aisLat) : null),
    ais_lon: pos.ais_lon !== undefined && pos.ais_lon !== null && pos.ais_lon !== '' ? Number(pos.ais_lon) : (pos.aisLon != null ? Number(pos.aisLon) : null),
    ais_speed_knots: pos.ais_speed_knots !== undefined && pos.ais_speed_knots !== null && pos.ais_speed_knots !== '' ? Number(pos.ais_speed_knots) : (pos.aisSpeedKnots != null ? Number(pos.aisSpeedKnots) : null),
    ais_heading: pos.ais_heading !== undefined && pos.ais_heading !== null && pos.ais_heading !== '' ? Number(pos.ais_heading) : (pos.aisHeading != null ? Number(pos.aisHeading) : null),
    ais_status: pos.ais_status || pos.aisStatus || null,
    ais_updated_at: pos.ais_updated_at || pos.aisUpdatedAt || null,
  };

  const existingIdx = currentPositions.findIndex((p) => String(p.id) === posId);
  let updated;
  if (existingIdx >= 0) {
    updated = [...currentPositions];
    updated[existingIdx] = sanitized;
  } else {
    updated = [sanitized, ...currentPositions];
  }

  try {
    storage.setItem(`seacharter_broker_open_positions_${effectiveUserId}`, JSON.stringify(updated));
  } catch (err) {
    console.warn('[BrokerService] Error saving local open position:', err);
  }

  return sanitized;
}

export function deleteLocalBrokerOpenPosition(brokerUserIdOrPosId, maybePosId) {
  let effectiveUserId;
  let targetId;
  if (maybePosId === undefined) {
    effectiveUserId = getActiveBrokerUserId();
    targetId = String(brokerUserIdOrPosId);
  } else {
    effectiveUserId = brokerUserIdOrPosId || getActiveBrokerUserId();
    targetId = String(maybePosId);
  }
  const storage = getOrdersStorage();
  const currentPositions = getLocalBrokerOpenPositions(effectiveUserId);

  const filtered = currentPositions.filter((p) => String(p.id) !== targetId);
  try {
    storage.setItem(`seacharter_broker_open_positions_${effectiveUserId}`, JSON.stringify(filtered));
  } catch (err) {
    console.warn('[BrokerService] Error deleting local open position:', err);
  }

  return { success: true, deletedId: targetId };
}

// Normalizador de búsqueda de puerto (sin acentos, case-insensitive)
export const normalizePortText = (value) => {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[(),]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

// Catálogo de respaldo ampliado con puertos frecuentes de Med, Europa, África Occidental y Américas
export const KNOWN_PORT_MAP = {
  bejaia: { label: 'Bejaia (DZ)', placeName: 'Bejaia', countryCode: 'DZ', lat: 36.75, lon: 5.083333, unlocode: 'DZBJA', maxDraft: 12.0 },
  skikda: { label: 'Skikda (DZ)', placeName: 'Skikda', countryCode: 'DZ', lat: 36.887, lon: 6.905, unlocode: 'DZSKI', maxDraft: 12.5 },
  algiers: { label: 'Algiers (DZ)', placeName: 'Algiers', countryCode: 'DZ', lat: 36.77, lon: 3.06, unlocode: 'DZALG', maxDraft: 11.5 },
  arzew: { label: 'Arzew (DZ)', placeName: 'Arzew', countryCode: 'DZ', lat: 35.85, lon: -0.31, unlocode: 'DZAZE', maxDraft: 14.0 },
  oran: { label: 'Oran (DZ)', placeName: 'Oran', countryCode: 'DZ', lat: 35.70, lon: -0.64, unlocode: 'DZORN', maxDraft: 12.0 },
  annaba: { label: 'Annaba (DZ)', placeName: 'Annaba', countryCode: 'DZ', lat: 36.90, lon: 7.77, unlocode: 'DZAAE', maxDraft: 12.0 },
  barcelona: { label: 'Barcelona (ES)', placeName: 'Barcelona', countryCode: 'ES', lat: 41.35, lon: 2.166667, unlocode: 'ESBCN', maxDraft: 14.5 },
  valencia: { label: 'Valencia (ES)', placeName: 'Valencia', countryCode: 'ES', lat: 39.46, lon: -0.32, unlocode: 'ESVLC', maxDraft: 16.0 },
  algeciras: { label: 'Algeciras (ES)', placeName: 'Algeciras', countryCode: 'ES', lat: 36.13, lon: -5.44, unlocode: 'ESALG', maxDraft: 17.0 },
  bilbao: { label: 'Bilbao (ES)', placeName: 'Bilbao', countryCode: 'ES', lat: 43.35, lon: -3.05, unlocode: 'ESBIO', maxDraft: 15.0 },
  tarragona: { label: 'Tarragona (ES)', placeName: 'Tarragona', countryCode: 'ES', lat: 41.10, lon: 1.23, unlocode: 'ESTAR', maxDraft: 14.0 },
  cartagena: { label: 'Cartagena (ES)', placeName: 'Cartagena', countryCode: 'ES', lat: 37.59, lon: -0.98, unlocode: 'ESCAR', maxDraft: 12.5 },
  castellon: { label: 'Castellon (ES)', placeName: 'Castellon', countryCode: 'ES', lat: 39.97, lon: 0.02, unlocode: 'ESCAS', maxDraft: 14.0 },
  sevilla: { label: 'Sevilla (ES)', placeName: 'Sevilla', countryCode: 'ES', lat: 37.36, lon: -5.99, unlocode: 'ESSVQ', maxDraft: 7.2 },
  huelva: { label: 'Huelva (ES)', placeName: 'Huelva', countryCode: 'ES', lat: 37.21, lon: -6.93, unlocode: 'ESHUV', maxDraft: 12.5 },
  aveiro: { label: 'Aveiro (PT)', placeName: 'Aveiro', countryCode: 'PT', lat: 40.64, lon: -8.65, unlocode: 'PTAVE', maxDraft: 9.0 },
  lisbon: { label: 'Lisbon (PT)', placeName: 'Lisbon', countryCode: 'PT', lat: 38.71, lon: -9.14, unlocode: 'PTLIS', maxDraft: 14.0 },
  leixoes: { label: 'Leixoes (PT)', placeName: 'Leixoes', countryCode: 'PT', lat: 41.18, lon: -8.70, unlocode: 'PTLEI', maxDraft: 12.0 },
  sines: { label: 'Sines (PT)', placeName: 'Sines', countryCode: 'PT', lat: 37.95, lon: -8.87, unlocode: 'PTSIE', maxDraft: 22.0 },
  rotterdam: { label: 'Rotterdam (NL)', placeName: 'Rotterdam', countryCode: 'NL', lat: 51.92, lon: 4.48, unlocode: 'NLRTM', maxDraft: 18.0 },
  amsterdam: { label: 'Amsterdam (NL)', placeName: 'Amsterdam', countryCode: 'NL', lat: 52.37, lon: 4.89, unlocode: 'NLAMS', maxDraft: 14.0 },
  antwerp: { label: 'Antwerp (BE)', placeName: 'Antwerp', countryCode: 'BE', lat: 51.22, lon: 4.40, unlocode: 'BEANR', maxDraft: 15.5 },
  gent: { label: 'Gent (BE)', placeName: 'Gent', countryCode: 'BE', lat: 51.05, lon: 3.73, unlocode: 'BEGNE', maxDraft: 12.5 },
  hamburg: { label: 'Hamburg (DE)', placeName: 'Hamburg', countryCode: 'DE', lat: 53.55, lon: 9.99, unlocode: 'DEHAM', maxDraft: 14.0 },
  bremen: { label: 'Bremen (DE)', placeName: 'Bremen', countryCode: 'DE', lat: 53.08, lon: 8.80, unlocode: 'DEBRE', maxDraft: 11.5 },
  monopoli: { label: 'Monopoli (IT)', placeName: 'Monopoli', countryCode: 'IT', lat: 40.95, lon: 17.30, unlocode: 'ITMNP', maxDraft: 7.5 },
  genoa: { label: 'Genoa (IT)', placeName: 'Genoa', countryCode: 'IT', lat: 44.41, lon: 8.93, unlocode: 'ITGOA', maxDraft: 14.0 },
  livorno: { label: 'Livorno (IT)', placeName: 'Livorno', countryCode: 'IT', lat: 43.55, lon: 10.31, unlocode: 'ITLIV', maxDraft: 12.0 },
  ravenna: { label: 'Ravenna (IT)', placeName: 'Ravenna', countryCode: 'IT', lat: 44.42, lon: 12.20, unlocode: 'ITRAN', maxDraft: 11.0 },
  trieste: { label: 'Trieste (IT)', placeName: 'Trieste', countryCode: 'IT', lat: 45.65, lon: 13.78, unlocode: 'ITTRS', maxDraft: 16.0 },
  marseille: { label: 'Marseille (FR)', placeName: 'Marseille', countryCode: 'FR', lat: 43.30, lon: 5.37, unlocode: 'FRMRS', maxDraft: 14.0 },
  fos: { label: 'Fos (FR)', placeName: 'Fos', countryCode: 'FR', lat: 43.44, lon: 4.88, unlocode: 'FRFOS', maxDraft: 18.0 },
  lehavre: { label: 'Le Havre (FR)', placeName: 'Le Havre', countryCode: 'FR', lat: 49.49, lon: 0.11, unlocode: 'FRLEH', maxDraft: 15.0 },
  dunkirk: { label: 'Dunkirk (FR)', placeName: 'Dunkirk', countryCode: 'FR', lat: 51.03, lon: 2.37, unlocode: 'FRDKK', maxDraft: 14.0 },
  casablanca: { label: 'Casablanca (MA)', placeName: 'Casablanca', countryCode: 'MA', lat: 33.60, lon: -7.62, unlocode: 'MACAS', maxDraft: 12.0 },
  tangermed: { label: 'Tanger Med (MA)', placeName: 'Tanger Med', countryCode: 'MA', lat: 35.88, lon: -5.50, unlocode: 'MAPTM', maxDraft: 16.0 },
  dakar: { label: 'Dakar (SN)', placeName: 'Dakar', countryCode: 'SN', lat: 14.69, lon: -17.43, unlocode: 'SNDKR', maxDraft: 12.0 },
  douala: { label: 'Douala (CM)', placeName: 'Douala', countryCode: 'CM', lat: 4.05, lon: 9.70, unlocode: 'CMDLA', maxDraft: 8.5 },
  lagos: { label: 'Lagos (NG)', placeName: 'Lagos', countryCode: 'NG', lat: 6.45, lon: 3.40, unlocode: 'NGLOS', maxDraft: 11.5 },
  abidjan: { label: 'Abidjan (CI)', placeName: 'Abidjan', countryCode: 'CI', lat: 5.31, lon: -4.02, unlocode: 'CIABJ', maxDraft: 12.0 },
  tema: { label: 'Tema (GH)', placeName: 'Tema', countryCode: 'GH', lat: 5.63, lon: -0.01, unlocode: 'GHTEM', maxDraft: 12.0 },
  takoradi: { label: 'Takoradi (GH)', placeName: 'Takoradi', countryCode: 'GH', lat: 4.88, lon: -1.75, unlocode: 'GHTKD', maxDraft: 10.5 },
  luanda: { label: 'Luanda (AO)', placeName: 'Luanda', countryCode: 'AO', lat: -8.84, lon: 13.23, unlocode: 'AOLAD', maxDraft: 12.0 },
  santos: { label: 'Santos (BR)', placeName: 'Santos', countryCode: 'BR', lat: -23.95, lon: -46.33, unlocode: 'BRSSZ', maxDraft: 13.5 },
  paranagua: { label: 'Paranagua (BR)', placeName: 'Paranagua', countryCode: 'BR', lat: -25.52, lon: -48.51, unlocode: 'BRPNG', maxDraft: 12.5 },
  riodejaneiro: { label: 'Rio de Janeiro (BR)', placeName: 'Rio de Janeiro', countryCode: 'BR', lat: -22.90, lon: -43.18, unlocode: 'BRRIO', maxDraft: 14.0 },
  buenosaires: { label: 'Buenos Aires (AR)', placeName: 'Buenos Aires', countryCode: 'AR', lat: -34.60, lon: -58.38, unlocode: 'ARBUE', maxDraft: 10.5 },
  houston: { label: 'Houston (US)', placeName: 'Houston', countryCode: 'US', lat: 29.76, lon: -95.36, unlocode: 'USHOU', maxDraft: 13.5 },
  neworleans: { label: 'New Orleans (US)', placeName: 'New Orleans', countryCode: 'US', lat: 29.95, lon: -90.07, unlocode: 'USMSY', maxDraft: 14.0 },
};

// Sugerencia automática de corredor marítimo a partir del código de país ISO-2
export const suggestCorridorFromCountry = (countryCode) => {
  if (!countryCode) return null;
  const cc = String(countryCode).trim().toUpperCase();
  const MED_COUNTRIES = new Set(['ES', 'DZ', 'IT', 'FR', 'GR', 'TR', 'EG', 'MA', 'TN', 'LY', 'HR', 'SI', 'ME', 'AL', 'CY', 'MT', 'LB', 'SY', 'IL']);
  const WAF_COUNTRIES = new Set(['CM', 'SN', 'NG', 'GH', 'CI', 'TG', 'BJ', 'GA', 'GQ', 'CG', 'CD', 'AO', 'MR', 'GM', 'GW', 'GN', 'SL', 'LR', 'CV']);
  const NEU_COUNTRIES = new Set(['NL', 'BE', 'DE', 'UK', 'GB', 'NO', 'SE', 'DK', 'FI', 'PL', 'EE', 'LV', 'LT', 'IE', 'PT', 'RU', 'IS']);
  const AME_COUNTRIES = new Set(['BR', 'US', 'CA', 'MX', 'AR', 'CL', 'CO', 'PE', 'VE', 'UY', 'PA', 'CR', 'EC', 'GT', 'HN', 'NI', 'SV', 'CU', 'DO', 'PR']);
  const ASIA_COUNTRIES = new Set(['CN', 'JP', 'KR', 'SG', 'IN', 'AE', 'SA', 'QA', 'KW', 'OM', 'BH', 'IQ', 'IR', 'MY', 'ID', 'TH', 'VN', 'PH', 'PK', 'BD']);

  if (MED_COUNTRIES.has(cc)) return 'MED';
  if (WAF_COUNTRIES.has(cc)) return 'WEST_AFRICA';
  if (NEU_COUNTRIES.has(cc)) return 'NORTH_EUROPE';
  if (AME_COUNTRIES.has(cc)) return 'AMERICAS';
  if (ASIA_COUNTRIES.has(cc)) return 'ASIA_ME';
  return null;
};

// Resolución síncrona inmediata de país ISO a partir de nombre de puerto
export const resolvePortCountrySync = (query) => {
  if (!query || typeof query !== 'string') return '';
  const qNorm = normalizePortText(query).replace(/\s+/g, '');
  if (!qNorm) return '';

  const parenMatch = query.match(/\(([A-Za-z]{2})\)/);
  if (parenMatch && parenMatch[1]) return parenMatch[1].toUpperCase();

  for (const [key, p] of Object.entries(KNOWN_PORT_MAP)) {
    if (key === qNorm || key.includes(qNorm) || qNorm.includes(key)) {
      return p.countryCode.toUpperCase();
    }
  }

  if (typeof window !== 'undefined' && window.PORT_DB) {
    for (const [k, v] of Object.entries(window.PORT_DB)) {
      const kNorm = normalizePortText(k).replace(/\s+/g, '');
      if (kNorm === qNorm || kNorm.includes(qNorm) || qNorm.includes(kNorm)) {
        const cc = v.countryCode || (k.match(/\(([A-Za-z]{2})\)/) ? k.match(/\(([A-Za-z]{2})\)/)[1] : '');
        if (cc) return String(cc).trim().slice(0, 2).toUpperCase();
      }
    }
  }

  return '';
};

// Búsqueda asíncrona de puertos con país para sugerencias desplegables
export const searchPortCatalogWithCountry = async (query) => {
  if (!query || typeof query !== 'string') return [];
  const qNorm = normalizePortText(query);
  if (qNorm.length < 2) return [];

  const results = [];
  const seenNames = new Set();

  // 1. KNOWN_PORT_MAP
  for (const [key, p] of Object.entries(KNOWN_PORT_MAP)) {
    const keyNorm = normalizePortText(key);
    if (keyNorm.includes(qNorm) || qNorm.includes(keyNorm) || normalizePortText(p.placeName).includes(qNorm)) {
      if (!seenNames.has(p.placeName.toLowerCase())) {
        seenNames.add(p.placeName.toLowerCase());
        results.push({
          name: p.placeName,
          label: `${p.placeName} (${p.countryCode})`,
          countryCode: p.countryCode,
        });
      }
    }
  }

  // 2. PORT_DB local
  if (typeof window !== 'undefined' && window.PORT_DB) {
    for (const [k, v] of Object.entries(window.PORT_DB)) {
      const kNorm = normalizePortText(k);
      if (kNorm.includes(qNorm) || qNorm.includes(kNorm)) {
        const placeName = String(k).replace(/\s*\([A-Za-z]{2,3}\)\s*$/, '').trim();
        if (!seenNames.has(placeName.toLowerCase())) {
          seenNames.add(placeName.toLowerCase());
          const cc = v.countryCode || (k.match(/\(([A-Za-z]{2})\)/) ? k.match(/\(([A-Za-z]{2})\)/)[1] : '');
          results.push({
            name: placeName,
            label: `${placeName}${cc ? ` (${cc.toUpperCase()})` : ''}`,
            countryCode: (cc || '').toUpperCase(),
          });
        }
      }
    }
  }

  // 3. API endpoint real de puertos (/api/v1/ports/search)
  if (typeof window !== 'undefined' && typeof fetch === 'function' && results.length < 3) {
    try {
      const resp = await fetch(`/api/v1/ports/search?q=${encodeURIComponent(query.trim())}`, {
        headers: { Accept: 'application/json' },
      });
      if (resp.ok) {
        const data = await resp.json().catch(() => ({}));
        const items = Array.isArray(data) ? data : (data.items || data.results || data.data || []);
        for (const item of items) {
          const name = item.name || item.port_name || item.placeName;
          if (!name) continue;
          if (!seenNames.has(name.toLowerCase())) {
            seenNames.add(name.toLowerCase());
            const cc = (item.countryCode || item.country || item.country_code || '').slice(0, 2).toUpperCase();
            results.push({
              name,
              label: `${name}${cc ? ` (${cc})` : ''}`,
              countryCode: cc,
            });
          }
        }
      }
    } catch {
      // Fallback silencioso
    }
  }

  return results.slice(0, 8);
};

export function computeKpisFromFixtures(fixturesList, archivedIds = []) {
  const list = Array.isArray(fixturesList) ? fixturesList : [];
  let activeCount = 0;
  let fixedCount = 0;
  let expiringSoonCount = 0;
  let pipelineCommUsd = 0;
  let fixedCommUsd = 0;

  const now = Date.now();

  list.forEach((f) => {
    if (!f) return;
    const qty = Number(f.quantity_mt || f.cargo_qty_mt || 0);
    const rate = Number(f.freight_rate_usd || f.owner_quoted_rate || f.owner_quoted_rate_usd || f.owner_quoted_freight || 0);
    const commPct = f.commission_pct != null && !isNaN(Number(f.commission_pct)) && Number(f.commission_pct) > 0 ? Number(f.commission_pct) : 1.25;
    
    // Prioridad primaria: cálculo dinámico cuando qty > 0 y rate > 0
    const commUsd = (qty > 0 && rate > 0)
      ? +(qty * rate * (commPct / 100)).toFixed(2)
      : Number(f.gross_commission_usd || f.commission_usd || f.estimated_comm_usd || 0);

    const status = String(f.status || '').toUpperCase();
    const strId = String(f.id);
    const isArchived = Boolean(
      f.archived ||
      (Array.isArray(archivedIds) && (archivedIds.includes(strId) || archivedIds.includes(f.id)))
    );

    if (status === 'FIXED') {
      fixedCount += 1;
      fixedCommUsd += commUsd;
    } else if (status !== 'FAILED' && status !== 'CLOSED' && !isArchived) {
      activeCount += 1;
      pipelineCommUsd += commUsd;

      if (f.offer_expires_at) {
        const target = new Date(f.offer_expires_at).getTime();
        const diffHours = (target - now) / (1000 * 60 * 60);
        if (diffHours > 0 && diffHours <= 24) {
          expiringSoonCount += 1;
        }
      }
    }
  });

  return {
    activeCount,
    fixedCount,
    expiringSoonCount,
    pipelineCommUsd,
    fixedCommUsd,
  };
}

export const calculatePipelineKpis = computeKpisFromFixtures;

export function getFixtureStatusBadge(status) {
  switch (String(status || '').toUpperCase()) {
    case 'INDICATION':
      return { id: 'INDICATION', label: 'Indicación', style: 'bg-blue-50 text-blue-700 border-blue-200' };
    case 'FIRM_OFFER':
      return { id: 'FIRM_OFFER', label: 'Oferta Firme', style: 'bg-amber-50 text-amber-800 border-amber-200' };
    case 'COUNTER':
      return { id: 'COUNTER', label: 'Contraoferta', style: 'bg-purple-50 text-purple-700 border-purple-200' };
    case 'ON_SUBS':
      return { id: 'ON_SUBS', label: 'On Subs', style: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
    case 'FIXED':
      return { id: 'FIXED', label: 'Fixed', style: 'bg-emerald-50 text-emerald-800 border-emerald-300' };
    case 'FAILED':
      return { id: 'FAILED', label: 'Failed', style: 'bg-rose-50 text-rose-700 border-rose-200' };
    default:
      return { id: status || 'PENDING', label: status || 'Pendiente', style: 'bg-slate-50 text-slate-700 border-slate-200' };
  }
}

export function buildMaritimeCircularText(data = {}, brokerUserId = '') {
  const chartererDisplay = data.isBlindOffer
    ? 'FIRST CLASS DIRECT PRINCIPALS (ACCOUNT FULLY DISCLOSED ON FIRM OFFER - BLIND OFFER)'
    : ((data.chartererName && data.chartererName.trim()) || 'CHARTERER ON FILE');

  let baseTerms = (data.loadingTerms && data.loadingTerms.trim()) || 'FIOS BSS 1/1';
  baseTerms = baseTerms.replace(/\s*-\s*[\d.,]+\s*MT\/D[\s\S]*/i, '').trim();

  const lr = Number(data.loadRateMtDay) || 0;
  const dr = Number(data.dischargeRateMtDay) || 0;
  const lPol = (data.laytimePol || 'SHINC').trim().toUpperCase();
  const lPod = (data.laytimePod || 'SHINC').trim().toUpperCase();

  let termsDisplay = baseTerms;
  if (lr > 0 && dr > 0) {
    termsDisplay = `${baseTerms} - ${lr.toLocaleString('en-US')} MT/D ${lPol} LOAD / ${dr.toLocaleString('en-US')} MT/D ${lPod} DISCH`;
  } else if (lr > 0) {
    termsDisplay = `${baseTerms} - ${lr.toLocaleString('en-US')} MT/D ${lPol} LOAD`;
  } else if (dr > 0) {
    termsDisplay = `${baseTerms} - ${dr.toLocaleString('en-US')} MT/D ${lPod} DISCH`;
  } else if (!termsDisplay.includes('REVERSIBLE')) {
    termsDisplay = `${termsDisplay} - REVERSIBLE LAYTIME`;
  }

  const qtyNum = Number(data.quantityMt) || 0;
  const qtyDisplay = qtyNum > 0 ? `${qtyNum.toLocaleString('en-US')} MT (MOLOO 5%)` : 'TBN MT';
  const commPct = data.commissionPct != null && !isNaN(Number(data.commissionPct)) ? data.commissionPct : 1.25;

  const pol = (data.loadPort || '1 SP MED').toUpperCase();
  const pod = (data.dischargePort || '1 SP SPAIN MED').toUpperCase();
  const corridor = (data.corridor || 'MED').toUpperCase();
  const ref = (data.reference || (data.linkedFixtureId ? `FX-${data.linkedFixtureId}` : 'SC-CIRCULAR')).toUpperCase();

  // Freight formatting: Con Indicación (TRY USD XX.XX/MT o USD XX.XX/MT FIRM) vs Invite Owners' Best
  let freightDisplay = 'INVITE OWNERS\' BEST';
  const isInviteMode = data.freightMode === 'INVITE_BEST';

  if (isInviteMode) {
    freightDisplay = 'INVITE OWNERS\' BEST';
  } else {
    const raw = data.freightIndication != null ? String(data.freightIndication).trim() : '';
    const num = parseFloat(raw.replace(',', '.').replace(/[^0-9.]/g, ''));
    if (raw && !/invite owners/i.test(raw) && !/ideas invited/i.test(raw)) {
      if (raw.toUpperCase().includes('USD') || raw.toUpperCase().includes('/MT')) {
        freightDisplay = raw.toUpperCase();
      } else if (Number.isFinite(num) && num > 0) {
        const formattedRate = num.toFixed(2);
        if (data.currentStatus === 'FIRM_OFFER') {
          freightDisplay = `USD ${formattedRate}/MT FIRM`;
        } else {
          freightDisplay = `TRY USD ${formattedRate}/MT`;
        }
      } else if (data.currentStatus === 'FIRM_OFFER') {
        freightDisplay = `${raw.toUpperCase()} FIRM`;
      } else {
        freightDisplay = raw.toUpperCase().startsWith('TRY') ? raw.toUpperCase() : `TRY ${raw.toUpperCase()}`;
      }
    } else if (raw && /ideas invited/i.test(raw)) {
      freightDisplay = raw.toUpperCase();
    } else if (!raw) {
      freightDisplay = 'IDEAS INVITED / BEST OFFERS';
    } else {
      freightDisplay = 'INVITE OWNERS\' BEST';
    }
  }

  const laycanDisplay = (data.laycan || 'PROMPT / PPT').toUpperCase();

  // Destinatario formatting
  const rawRecipientCompany = String(data.recipientCompany || '').trim();
  const rawRecipientEmail = String(data.recipientEmail || '').trim();

  const isBccOrMulti = Boolean(
    data.isMultiBcc ||
    data.isNeutral ||
    data.isMulti ||
    (Array.isArray(data.bccEmails) && data.bccEmails.length > 1) ||
    (Array.isArray(data.bccEmails) && data.bccEmails.length > 0 && !rawRecipientEmail) ||
    /\b(bcc|cco)\b/i.test(rawRecipientCompany) ||
    /\d+\s*armador/i.test(rawRecipientCompany) ||
    /contrapartes/i.test(rawRecipientCompany)
  );

  const isDefaultOrGeneric = !rawRecipientEmail && (
    !rawRecipientCompany ||
    /^(armador(\s*\/\s*destinatario)?|destinatario|selected shipowners.*)$/i.test(rawRecipientCompany) ||
    Boolean(data.isBlindOffer)
  );

  let recipientDisplay = '';
  if (isBccOrMulti || isDefaultOrGeneric) {
    recipientDisplay = 'SELECTED SHIPOWNERS / TONNAGE PROVIDERS (BLIND OFFER - CHARTERER PROTECTED)';
  } else if (rawRecipientEmail) {
    const cleanCompany = rawRecipientCompany
      .replace(/\s*\([^)]*\b(bcc|cco|id|uuid|[0-9a-f]{8,})\b[^)]*\)/gi, '')
      .trim()
      .toUpperCase() || 'ARMADOR';
    const blindTag = data.isBlindOffer ? ' (BLIND OFFER - CHARTERER PROTECTED)' : '';
    recipientDisplay = `${cleanCompany} <${rawRecipientEmail}>${blindTag}`;
  } else {
    const cleanCompany = rawRecipientCompany
      .replace(/\s*\([^)]*\b(bcc|cco|id|uuid|[0-9a-f]{8,})\b[^)]*\)/gi, '')
      .trim()
      .toUpperCase() || 'ARMADOR';
    const blindTag = data.isBlindOffer ? ' (BLIND OFFER - CHARTERER PROTECTED)' : '';
    recipientDisplay = `${cleanCompany}${blindTag}`;
  }

  // Contact formatting (No internal IDs, default or corporate email)
  const rawBrokerEmail =
    (data.brokerCorporateEmail && String(data.brokerCorporateEmail).trim()) ||
    (data.brokerCompanyEmail && String(data.brokerCompanyEmail).trim()) ||
    (data.corporateEmail && String(data.corporateEmail).trim()) ||
    (data.companyEmail && String(data.companyEmail).trim()) ||
    (data.brokerEmail && String(data.brokerEmail).trim()) ||
    (typeof brokerUserId === 'string' && brokerUserId.includes('@') ? brokerUserId.trim() : '') ||
    getActiveBrokerCorporateEmail();

  let cleanBrokerEmail = '';
  if (rawBrokerEmail) {
    const emailMatch = rawBrokerEmail.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (emailMatch) {
      cleanBrokerEmail = emailMatch[0];
    }
  }

  const defaultContactEmail = 'chartering@chartercorepro.com';
  const effectiveContactEmail = cleanBrokerEmail || defaultContactEmail;
  const contactDisplay = `SeaCharter Core PRO Broker Desk <${effectiveContactEmail}>`;

  const laytimeLine = (lr > 0 || dr > 0)
    ? `${lr > 0 ? `${lr.toLocaleString('en-US')} MT/D ${lPol}` : lPol} LOAD / ${dr > 0 ? `${dr.toLocaleString('en-US')} MT/D ${lPod}` : lPod} DISCH`
    : `${lPol} LOAD / ${lPod} DISCH`;

  return `ORDER / CARGO CIRCULAR - BROKER DESK
==================================================
REF / EXPEDIENTE : ${ref}
CORRIDOR         : ${corridor}
ROUTE            : ${pol} -> ${pod}
DESTINATARIO     : ${recipientDisplay}
STATUS           : FIRM INQUIRY / OPEN ORDER
CHARTERER        : ${chartererDisplay.toUpperCase()}
CARGO            : ${(data.cargoType || 'DRY BULK').toUpperCase()}, ${qtyDisplay}
LOAD PORT (POL)  : ${pol}
DISCH PORT (POD) : ${pod}
LAYTIME POL/POD  : ${laytimeLine}
LAYCAN           : ${laycanDisplay}
LOADING TERMS    : ${termsDisplay.toUpperCase()}
FREIGHT BASIS    : ${freightDisplay}
COMMISSION       : ${commPct}% BROKERAGE COMMISSION HERE
CONTACT          : ${contactDisplay}
==================================================
PLEASE PROPOSE SUITABLE TONNAGE RATED FIRM.`;
}

export function isFixtureOwnerConfirmed(f) {
  if (!f) return false;
  if (f.owner_confirmed === true || f.owner_confirmed === 'true' || f.owner_confirmed === 1) return true;
  if (f.owner_confirmation_at) return true;
  if (f.status === 'FIXED') return true;
  if (typeof f.notes === 'string' && (f.notes.includes('[OWNER_CONFIRMED') || f.notes.includes('[ARMADOR_CONFIRMADO'))) return true;
  return false;
}

export function buildBrokerFixtureRecapText(f = {}, options = {}) {
  const mode = (typeof options === 'string' ? options : options?.mode) || 'on_subs';
  const isFinal = mode === 'final';

  const chartererName =
    (f.charterer_company_name && !f.charterer_company_name.includes('Confidencial') && f.charterer_company_name) ||
    (f.counterparty_name && !f.counterparty_name.includes('Confidencial') && f.counterparty_name) ||
    f.charterer_real_name ||
    'Cargador Directo Verificado';
  const chartererContact = f.charterer_contact_name || f.counterparty_contact_name || f.contact_name || '';
  const chartererEmail = f.charterer_email || f.counterparty_email || f.contact_email || '';
  const chartererPhone = f.charterer_phone || f.counterparty_phone || f.contact_phone || '';

  const ownerName = f.linked_owner_name || f.owner_name || f.shipowner_name || 'Armador Verificado';
  const rawVesselName = f.linked_vessel_name || f.vessel_name;
  const isTbn = Boolean(f.is_tbn || !rawVesselName || String(rawVesselName).trim().toUpperCase() === 'TBN');

  let vesselName = isTbn
    ? (isFinal ? 'M/V TBN [ADVERTENCIA: Buque pendiente de nominación definitiva por el armador]' : 'M/V TBN (A designar por el armador / bróker)')
    : (rawVesselName || 'Buque Nominado');
  const imoNumber = (!isTbn && (f.linked_vessel_imo || f.vessel_imo)) ? String(f.linked_vessel_imo || f.vessel_imo) : null;
  const vesselDisplay = imoNumber ? `${vesselName} (IMO ${imoNumber})` : vesselName;

  const pol = f.load_port || 'POL';
  const pod = f.discharge_port || 'POD';
  const cargo = f.cargo_type || 'Granel / Carga Seca';
  const qty = Number(f.quantity_mt || 0).toLocaleString();
  const freight = f.freight_rate_usd != null && f.freight_rate_usd !== '' ? f.freight_rate_usd : (f.freight_rate || 0);
  const basis = f.rate_basis || 'USD/MT';
  const freightTerms = f.freight_terms || 'FIOST bss 1/1';
  const commPct = f.commission_pct || 1.25;
  const laycanStart = f.laycan_start ? String(f.laycan_start).slice(0, 10) : '';
  const laycanEnd = f.laycan_end ? String(f.laycan_end).slice(0, 10) : '';
  const laycanStr = laycanStart && laycanEnd ? `${laycanStart} / ${laycanEnd}` : (laycanStart || laycanEnd || 'Prompt / A convenir');
  const dateStr = new Date().toISOString().slice(0, 10);

  const titleHeader = isFinal
    ? `FINAL RECAP (FIXED / CLEAN) — SEACHARTER CORE PRO · BROKER DESK\nRef: FIXTURE-${f.id || 'FIXED'} | Fecha: ${dateStr}`
    : `FIXTURE RECAP (ON SUBS) — SEACHARTER CORE PRO · BROKER DESK\nRef: FIXTURE-${f.id || 'ON_SUBS'} | Fecha: ${dateStr}`;

  const commissionSection = isFinal
    ? `6. BROKERAGE COMMISSION & ADDRESS CONFIRMATION:
   - COMMISSION: ${commPct}% total address/brokerage commission confirmed and payable by Owners on gross amount of freight, deadfreight and demurrage.
   - ADDRESS & REMITTANCE: Deductible from freight payment or remitted directly to SeaCharter Core PRO broker account upon B/L release.`
    : `6. BROKERAGE COMMISSION:
   - COMMISSION: ${commPct}% total address/brokerage commission payable by Owners on gross amount of freight, deadfreight and demurrage.`;

  const subjectsSection = isFinal
    ? `8. SUBJECTS STATUS:
   - Subjects lifted / Confirmed clean. All subjects lifted with full approval from Owners and Charterers.
   - Clean and binding fixture agreement as per agreed terms and proforma charter party.`
    : `8. SUBJECTS (24 HOURS):
   - Subject to Recap / Stem / Owners' & Charterers' Approval 24h
   - Subject to stem confirmation and shippers' / receivers' approval
   - Subject to Owners' and Charterers' board/management approval within 24 hours of recap`;

  const footerText = isFinal
    ? `======================================================================
End of Final Recap — Clean and fully fixed operation.
======================================================================`
    : `======================================================================
End of Fixture Recap — Please confirm acceptance of above terms.
======================================================================`;

  return `======================================================================
${titleHeader}
======================================================================

1. MAIN TERMS & PARTIES:
   - CHARTERERS: ${chartererName}${chartererContact ? ` (Attn: ${chartererContact})` : ''}${chartererEmail ? ` | Email: ${chartererEmail}` : ''}${chartererPhone ? ` | Tel: ${chartererPhone}` : ''}
   - OWNERS / DISPONENT OWNERS: ${ownerName}
   - BROKER: Mesa Bróker SeaCharter Core PRO (Intermediación Neutral Verificada)

2. VESSEL NOMINATION:
   - VESSEL: ${vesselDisplay}
   - BUILT / FLAG / CLASS: Built as per Q88 / Fully Classed IACS
   - ITINERARY / POSITION: Open prompt on position

3. CARGO & QUANTITY:
   - COMMODITY: ${cargo}
   - QUANTITY: ${qty} MT (5% MOLOO at Owners' option)

4. ROUTE & LAYCAN:
   - PORT OF LOADING (POL): 1 Safe Berth, 1 Safe Port ${pol}
   - PORT OF DISCHARGE (POD): 1 Safe Berth, 1 Safe Port ${pod}
   - LAYCAN: ${laycanStr}

5. COMMERCIAL TERMS & FREIGHT:
   - FREIGHT RATE: USD $${freight} per MT
   - FREIGHT BASIS & TERMS: ${freightTerms}
   - FREIGHT PAYMENT: 100% within 3 banking days after signing/releasing Bs/L, marked "Freight payable as per Charter Party"
   - DEMURRAGE / DESPATCH: USD PDPR / half despatch (as per proforma C/P)

${commissionSection}

7. PROFORMA C/P & GOVERNING LAW:
   - Proforma Charter Party: GENCON 1994 with standard logical amendments / English Law & London Arbitration.

${subjectsSection}

${footerText}`;
}

/**
 * Encapsulated storage for Broker Fixture Recaps (with local fallback)
 */
const _memoryRecapsMap = new Map();

function getRecapsStorage() {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
    return globalThis.localStorage;
  }
  return {
    getItem: (key) => (_memoryRecapsMap.has(key) ? _memoryRecapsMap.get(key) : null),
    setItem: (key, val) => _memoryRecapsMap.set(key, String(val)),
    removeItem: (key) => _memoryRecapsMap.delete(key),
  };
}

export function filterRecapTextForRole(rawText, role = 'charterer') {
  if (!rawText || typeof rawText !== 'string') return '';
  let filtered = rawText;

  // 1. Eliminar sección de comisiones y address (Zero-Leak)
  filtered = filtered.replace(
    /\n\s*6\.\s*BROKERAGE\s*COMMISSION[\s\S]*?(?=\n\s*7\.\s*PROFORMA|\n\s*8\.\s*SUBJECTS|$)/i,
    '\n6. BROKERAGE & TERMS:\n   - Commission and brokerage terms as per SeaCharter Core PRO verified broker appointment.\n\n'
  );

  // 2. Eliminar notas privadas del bróker
  filtered = filtered.replace(/\[INTERNAL_NOTE:[^\]]+\]/gi, '');
  filtered = filtered.replace(/\[PRIVATE_BROKER_NOTE:[^\]]+\]/gi, '');

  // 3. Eliminar contactos cruzados según el rol (Doble Ciego)
  if (role === 'charterer') {
    filtered = filtered.replace(/(OWNERS\s*\/\s*DISPONENT OWNERS:\s*[^\n|]+)(?:\|[^\n]+)?/gi, '$1');
  } else if (role === 'owner' || role === 'shipowner') {
    filtered = filtered.replace(/(CHARTERERS:\s*[^\n|(]+)(?:\([^\n)]+\))?(?:\|[^\n]+)?/gi, '$1');
  }

  return filtered.trim();
}

export function filterRecapForRole(recap, role = 'charterer') {
  if (!recap) return null;
  const isCharterer = role === 'charterer';
  const isOwner = role === 'owner' || role === 'shipowner';

  return {
    id: recap.id || `recap_${recap.fixture_id || 'fixture'}_${Date.now()}`,
    fixture_id: recap.fixture_id || recap.fixtureId,
    mode: recap.mode || 'on_subs',
    created_at: recap.created_at || recap.createdAt || new Date().toISOString(),
    trigger_type: recap.trigger_type || recap.triggerType || 'manual',
    load_port: recap.load_port || recap.loadPort,
    discharge_port: recap.discharge_port || recap.dischargePort,
    cargo_type: recap.cargo_type || recap.cargoType,
    quantity_mt: Number(recap.quantity_mt || recap.quantityMt) || 0,
    freight_rate_usd: recap.freight_rate_usd != null ? recap.freight_rate_usd : recap.freightRateUsd,
    rate_basis: recap.rate_basis || recap.rateBasis || 'USD/MT',
    freight_terms: recap.freight_terms || recap.freightTerms,
    vessel_name: recap.vessel_name || recap.vesselName,
    vessel_imo: recap.vessel_imo || recap.vesselImo,
    is_tbn: Boolean(recap.is_tbn || recap.isTbn),
    charterer_cargo_id: recap.charterer_cargo_id || recap.chartererCargoId || recap.cargo_inquiry_id,
    charterer_company_name: isCharterer
      ? (recap.charterer_company_name || recap.chartererCompanyName || 'Cargador Directo Verificado')
      : 'Cargador Directo Verificado',
    owner_name: isOwner
      ? (recap.owner_name || recap.ownerName || 'Armador Verificado')
      : 'Armador Verificado',
    recap_text: filterRecapTextForRole(recap.recap_text || recap.recapText || '', role),
    commission_pct: undefined,
    estimated_comm_usd: undefined,
    notes: undefined,
    broker_private_notes: undefined,
  };
}

export function getLocalBrokerRecaps(options = {}) {
  const storage = getRecapsStorage();
  try {
    const raw = storage.getItem('seacharter_broker_recaps');
    if (!raw) return [];
    let list = JSON.parse(raw);
    if (!Array.isArray(list)) list = [];

    if (options.fixtureId) {
      list = list.filter((r) => String(r.fixture_id || r.fixtureId) === String(options.fixtureId));
    }
    if (options.chartererCargoId) {
      list = list.filter((r) => String(r.charterer_cargo_id || r.chartererCargoId) === String(options.chartererCargoId));
    }
    return list;
  } catch (err) {
    console.warn('[BrokerService] Error reading local broker recaps:', err);
    return [];
  }
}

export function saveLocalBrokerRecap(recapData = {}) {
  const storage = getRecapsStorage();
  try {
    const raw = storage.getItem('seacharter_broker_recaps');
    let list = [];
    try {
      if (raw) list = JSON.parse(raw);
    } catch (_) {}
    if (!Array.isArray(list)) list = [];

    const entryId = recapData.id || `recap_${recapData.fixture_id || 'FX'}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const entry = {
      ...recapData,
      id: entryId,
      created_at: recapData.created_at || new Date().toISOString(),
    };

    const updated = [entry, ...list.filter((r) => r.id !== entryId)];
    storage.setItem('seacharter_broker_recaps', JSON.stringify(updated.slice(0, 100)));
    return entry;
  } catch (err) {
    console.warn('[BrokerService] Error saving local broker recap:', err);
    return recapData;
  }
}

export async function saveBrokerFixtureRecap(recapData = {}) {
  const origin = resolveDataBridgeOrigin();
  const brokerUserId = recapData.created_by_broker_user_id || recapData.broker_user_id || getActiveBrokerUserId();
  const recapType = recapData.recap_type || (recapData.mode === 'final' ? 'final' : 'on_subs');
  const fixtureId = recapData.fixture_id || recapData.fixtureId || recapData.id;

  const payload = {
    action: 'record_recap',
    fixture_id: String(fixtureId),
    recap_type: recapType,
    recap_text: recapData.recap_text || recapData.recapText || '',
    owner_confirmed: Boolean(recapData.owner_confirmed),
    owner_confirmed_at: recapData.owner_confirmed_at || recapData.owner_confirmation_at || null,
    created_by_broker_user_id: brokerUserId,
    load_port: recapData.load_port || recapData.loadPort,
    discharge_port: recapData.discharge_port || recapData.dischargePort,
    cargo_type: recapData.cargo_type || recapData.cargoType,
    quantity_mt: Number(recapData.quantity_mt || recapData.quantityMt) || 0,
    freight_rate_usd: recapData.freight_rate_usd != null ? recapData.freight_rate_usd : recapData.freightRateUsd,
    rate_basis: recapData.rate_basis || recapData.rateBasis || 'USD/MT',
    freight_terms: recapData.freight_terms || recapData.freightTerms,
    vessel_name: recapData.vessel_name || recapData.vesselName,
    vessel_imo: recapData.vessel_imo || recapData.vesselImo,
    is_tbn: Boolean(recapData.is_tbn || recapData.isTbn),
    charterer_cargo_id: recapData.charterer_cargo_id || recapData.chartererCargoId || recapData.cargo_inquiry_id,
    recipient_role: recapData.recipient_role || recapData.recipientRole || 'charterer',
    recipient_email: recapData.recipient_email || recapData.recipientEmail || '',
  };

  // Respaldo local siempre activo
  const localEntry = saveLocalBrokerRecap({
    ...recapData,
    ...payload,
    mode: recapType,
  });

  try {
    const url = `${origin}/api/broker-fixtures`;
    const res = await fetch(url, {
      method: 'POST',
      headers: buildDataBridgeHeaders(),
      body: JSON.stringify(payload),
      mode: 'cors',
      signal: AbortSignal.timeout(3500),
    });

    if (res.status === 409) {
      const errJson = await res.json().catch(() => ({}));
      const err = new Error(errJson.error || errJson.message || 'Se requiere confirmación previa del armador para registrar el Final Recap');
      err.status = 409;
      err.requiresOwnerConfirmation = true;
      throw err;
    }

    if (res.ok) {
      const json = await res.json().catch(() => ({}));
      return { success: true, savedDataBridge: true, recap: json.recap || json.fixture || localEntry };
    }
  } catch (err) {
    if (err?.status === 409 || err?.requiresOwnerConfirmation) {
      throw err;
    }
    console.warn('[BrokerService] Fallback local tras error en DataBridge broker-fixtures:', err);
  }

  return { success: true, savedLocally: true, recap: localEntry };
}

export async function getBrokerFixtureRecaps(options = {}) {
  const origin = resolveDataBridgeOrigin();
  const localList = getLocalBrokerRecaps(options);
  if (typeof window !== 'undefined' && !hasConfirmedSession()) {
    return localList;
  }

  try {
    const url = new URL(`${origin}/api/broker-fixtures`);
    url.searchParams.set('action', 'get_recaps');
    if (options.fixtureId || options.fixture_id) {
      url.searchParams.set('fixture_id', String(options.fixtureId || options.fixture_id));
    }
    if (options.viewer) {
      url.searchParams.set('viewer', String(options.viewer));
    }
    if (options.chartererCargoId || options.charterer_cargo_id) {
      url.searchParams.set('chartererCargoId', String(options.chartererCargoId || options.charterer_cargo_id));
    }

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: buildDataBridgeHeaders(),
      mode: 'cors',
      signal: AbortSignal.timeout(3000),
    });

    if (res.ok) {
      const data = await res.json();
      const serverList = Array.isArray(data.recaps)
        ? data.recaps
        : (Array.isArray(data.recap_history) ? data.recap_history : []);

      const mergedMap = new Map();
      [...serverList, ...localList].forEach((item) => {
        if (item && item.id && !mergedMap.has(item.id)) {
          mergedMap.set(item.id, item);
        }
      });
      return Array.from(mergedMap.values());
    }
  } catch (err) {
    console.warn('[BrokerService] Fallback local para consulta de recaps:', err);
  }

  return localList;
}

/**
 * Fetches open direct shipper market cargoes available for brokers (BROKERS_ONLY and BOTH channels).
 * Strict channel isolation: DIRECT_OWNERS cargoes are excluded.
 */
export async function fetchBrokerMarketCargoes() {
  if (typeof window !== 'undefined' && !hasConfirmedSession()) {
    return [];
  }
  try {
    const res = await fetch(`/api/v1/owner/inquiries?viewer=broker&channel=broker&_ts=${Date.now()}`, {
      headers: { Accept: 'application/json', 'x-role': 'BROKER' },
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.success && Array.isArray(data.inquiries)) {
        return data.inquiries;
      }
    }
    return [];
  } catch (err) {
    console.warn('[BrokerService] Notice fetching broker market cargoes:', err);
    return [];
  }
}

export default {
  extractOrigin,
  resolveDataBridgeOrigin,
  getDataBridgeApiKey,
  getActiveBrokerUserId,
  getActiveBrokerCorporateEmail,
  fetchBrokerMatch,
  getBrokerMatch,
  getBrokerFixtures,
  createBrokerFixture,
  createLinkedBlindOffer,
  identifyAndUnlockFixture,
  updateLinkedVessel,
  getChartererBrokerOffers,
  updateBrokerFixture,
  deleteBrokerFixture,
  getBrokerContacts,
  upsertBrokerContact,
  updateBrokerContact,
  deleteBrokerContact,
  getLocalBrokerOrders,
  saveLocalBrokerOrder,
  deleteLocalBrokerOrder,
  fetchBrokerPrivateOrders,
  createBrokerPrivateOrder,
  updateBrokerPrivateOrder,
  deleteBrokerPrivateOrder,
  archiveBrokerPrivateOrder,
  restoreBrokerPrivateOrder,
  getBrokerArchivedCargoIds,
  addBrokerArchivedCargoId,
  removeBrokerArchivedCargoId,
  getBrokerArchivedFixtureIds,
  addBrokerArchivedFixtureId,
  removeBrokerArchivedFixtureId,
  fetchBrokerOpenPositions,
  createBrokerOpenPosition,
  deleteBrokerOpenPosition,
  enrichBrokerOpenPositionAis,
  computeBallastEstimateToPol,
  parsePositionListText,
  getLocalBrokerOpenPositions,
  saveLocalBrokerOpenPosition,
  deleteLocalBrokerOpenPosition,
  normalizePortText,
  KNOWN_PORT_MAP,
  suggestCorridorFromCountry,
  resolvePortCountrySync,
  searchPortCatalogWithCountry,
  computeKpisFromFixtures,
  calculatePipelineKpis,
  getFixtureStatusBadge,
  buildMaritimeCircularText,
  isFixtureOwnerConfirmed,
  buildBrokerFixtureRecapText,
  filterRecapTextForRole,
  filterRecapForRole,
  getLocalBrokerRecaps,
  saveLocalBrokerRecap,
  saveBrokerFixtureRecap,
  getBrokerFixtureRecaps,
  fetchBrokerMarketCargoes,
};

/**
 * Cliente asíncrono y resiliente para el sistema de reputación de DataBridge.
 *
 * Principios:
 * 1. Resiliencia total: NUNCA bloquea ni rompe una operación de SeaCharter si
 *    DataBridge está caído, responde con error HTTP (404/500) o hay timeout.
 * 2. Zero-Leak estricto: Las consultas de reputación devuelven métricas agregadas
 *    (trust_rating, tier, events_count) sin exponer jamás PII de la contraparte.
 */

declare const process: { env: Record<string, string | undefined> };

export interface ReputationEventPayload {
  event_type: string;
  source_app?: string;
  role?: string;
  expediente_ref?: string | null;
  company_id?: string | number | null;
  email?: string | null;
  company_name?: string | null;
  contact_name?: string | null;
  contact_phone?: string | null;
  office_address?: string | null;
  website?: string | null;
  port_base?: string | null;
  allow_profile_update?: boolean;
  metadata?: Record<string, any> | null;
  [key: string]: any;
}

export interface ReputationEventResult {
  synced: boolean;
  company_id?: string | null;
  trust_rating?: number | null;
  verification_tier?: string | null;
  verified_events_count?: number | null;
}

export interface ReputationSummaryResult {
  trust_rating: number | null;
  verification_tier: string | null;
  verified_events_count: number;
  last_activity_at: string | null;
}

export function getDataBridgeBaseUrl(): string {
  return (
    process.env.DATABRIDGE_API_URL ||
    process.env.DATABRIDGE_ORIGIN ||
    process.env.DATABRIDGE_BASE_URL ||
    process.env.DATA_BRIDGE_API_URL ||
    process.env.DATA_BRIDGE_PROXY_ORIGIN ||
    'https://calm-shortbread-55bcfc.netlify.app'
  ).replace(/\/+$/, '');
}

export function getDataBridgeApiKey(): string {
  return (
    process.env.DATABRIDGE_INTERNAL_API_KEY ||
    process.env.DATA_BRIDGE_API_SECRET ||
    process.env.DATABRIDGE_API_KEY ||
    ''
  ).trim();
}

/**
 * Emite un evento de reputación hacia DataBridge con timeout estricto de 2500 ms.
 * No lanza excepciones; devuelve { synced: false } ante cualquier fallo.
 */
export async function emitReputationEvent(
  payload: ReputationEventPayload
): Promise<ReputationEventResult> {
  try {
    const baseUrl = getDataBridgeBaseUrl();
    const apiKey = getDataBridgeApiKey();

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) {
      headers['x-api-key'] = apiKey;
    }

    const body = JSON.stringify({
      source_app: payload.source_app || 'SEACHARTER',
      ...payload,
    });

    const res = await fetch(`${baseUrl}/api/reputation-events`, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(2500),
    });

    if (res.status === 200 || res.status === 201) {
      const data = await res.json().catch(() => null);
      if (data && (data.ok === true || data.success === true)) {
        const dataObj = data.data || data;
        return {
          synced: true,
          company_id: dataObj.company_id ?? null,
          trust_rating:
            dataObj.trust_rating !== undefined && dataObj.trust_rating !== null
              ? Number(dataObj.trust_rating)
              : null,
          verification_tier: dataObj.verification_tier ?? null,
          verified_events_count:
            dataObj.verified_events_count !== undefined && dataObj.verified_events_count !== null
              ? Number(dataObj.verified_events_count)
              : null,
        };
      }
    }

    console.warn('[databridge-reputation] Upstream responded with non-ok status or payload:', res.status);
    return { synced: false };
  } catch (err: any) {
    console.warn('[databridge-reputation] Error emitting reputation event (non-blocking):', err?.message || err);
    return { synced: false };
  }
}

/**
 * Recupera el resumen numérico de reputación desde DataBridge con timeout estricto de 2000 ms.
 * Devuelve únicamente métricas de confianza (cero PII) o null silenciosamente ante error o 404.
 */
export async function fetchReputationSummary(params: {
  companyId?: string | null;
  email?: string | null;
}): Promise<ReputationSummaryResult | null> {
  const companyId = params?.companyId ? String(params.companyId).trim() : null;
  const email = params?.email ? String(params.email).trim() : null;

  if (!companyId && !email) {
    return null;
  }

  try {
    const baseUrl = getDataBridgeBaseUrl();
    const apiKey = getDataBridgeApiKey();

    const query = new URLSearchParams();
    if (companyId) query.set('company_id', companyId);
    if (email) query.set('email', email);

    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (apiKey) {
      headers['x-api-key'] = apiKey;
    }

    const res = await fetch(`${baseUrl}/api/reputation-summary?${query.toString()}`, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(2000),
    });

    if (!res.ok) {
      return null;
    }

    const data = await res.json().catch(() => null);
    if (!data || (data.ok !== true && data.success !== true)) {
      return null;
    }

    const src = data.summary || data.data || data;
    return {
      trust_rating:
        src.trust_rating !== undefined && src.trust_rating !== null ? Number(src.trust_rating) : null,
      verification_tier: src.verification_tier ? String(src.verification_tier) : null,
      verified_events_count:
        src.verified_events_count !== undefined && src.verified_events_count !== null
          ? Number(src.verified_events_count)
          : 0,
      last_activity_at: src.last_activity_at ? String(src.last_activity_at) : null,
    };
  } catch (_) {
    // Falla silenciosa ante timeout, 404 o error de red
    return null;
  }
}

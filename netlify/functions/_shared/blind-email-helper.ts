import { sanitizeBlindText } from './blind-sanitize.js';

export const ENABLE_BLIND_EMAIL_ALERTS = process.env.ENABLE_BLIND_EMAIL_ALERTS !== 'false';

const RESEND_TIMEOUT_MS = 4500;
const MAX_RECIPIENTS = 5;
const DEFAULT_FROM = 'Chartering Desk · Charter Core PRO <chartering@chartercorepro.com>';
const DEFAULT_SITE_URL = 'https://neon-seachartercorepro-4ce09d.netlify.app';

const EMAIL_PATTERN = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>".]{2,}$/;
const BLOCKED_TLDS = ['local', 'test', 'invalid', 'localhost'];
const BLOCKED_DOMAINS = ['example.com', 'example.org', 'example.net', 'mailinator.com', 'rodahmar-saas.local'];

const HIGH_VALUE_EVENTS = [
  'FIRM_OFFER', 'COUNTER_OFFER', 'ON_SUBS', 'CLEAN_FIXED', 'DECLINED', 'WITHDRAWN',
  'NOR_SAVED', 'LAYTIME_SUBMITTED', 'LAYTIME_AGREED',
];
// charter-negotiation emite el nombre de la acción, no el del estado final.
const EVENT_ALIASES: Record<string, string> = { DECLINE: 'DECLINED', WITHDRAW: 'WITHDRAWN' };

export interface BlindEmailParams {
  targetRole: string;
  targetUserId?: string | null;
  cargoId?: string | null;
  referenceCode?: string | null;
  module: string;
  eventType: string;
  title: string;
  message: string;
  metadata?: Record<string, any>;
  vesselName?: string;
  imo?: string;
  mmsi?: string;
  ownerName?: string;
  recipientEmail?: string | null;
  recipientEmails?: string[];
}

export interface BlindEmailResult {
  sent: boolean;
  provider: 'resend';
  recipientCount: number;
  skippedReason?: string;
  messageId?: string;
}

const normalizeEmail = (email: unknown) => String(email || '').trim().toLowerCase();

function normalizeEvent(eventType: string): string {
  const event = String(eventType || '').toUpperCase();
  return EVENT_ALIASES[event] || event;
}

export function isDemoOrBlockedEmail(email?: string | null): boolean {
  const clean = normalizeEmail(email);
  if (!EMAIL_PATTERN.test(clean)) return true;
  const domain = clean.split('@')[1];
  return (
    BLOCKED_TLDS.includes(domain.split('.').pop() || '') ||
    BLOCKED_DOMAINS.some((blocked) => domain === blocked || domain.endsWith(`.${blocked}`))
  );
}

export function shouldDispatchBlindEmail(eventType: string): boolean {
  const event = normalizeEvent(eventType);
  if (event === 'SOF_UPDATED') return process.env.ENABLE_SOF_EMAIL_ALERTS === 'true';
  return HIGH_VALUE_EVENTS.includes(event);
}

async function safeFirstRow(pool: any, sql: string, values: any[]): Promise<any> {
  try {
    return (await pool.query(sql, values)).rows?.[0] || null;
  } catch (err: any) {
    console.warn('[blind-email-helper] lookup non-blocking error:', err?.code || err?.name || 'Error');
    return null;
  }
}

async function findUserEmail(pool: any, userId?: string | null): Promise<string> {
  if (!userId) return '';
  const row = await safeFirstRow(pool, 'SELECT email FROM users WHERE id::text = $1 AND is_active = true LIMIT 1', [String(userId)]);
  return normalizeEmail(row?.email);
}

// Busca el contacto de cada parte, de la fuente más precisa a la más general.
async function findDealEmails(pool: any, params: BlindEmailParams, roles: string[]): Promise<string[]> {
  const cargoId = String(params.cargoId);
  const found: Record<string, string> = {};
  const missing = () => roles.some((role) => !found[role]);

  const neg = await safeFirstRow(
    pool,
    `SELECT inquiry_id, owner_user_id, charterer_user_id FROM charter_negotiations
     WHERE cargo_id = $1
     ORDER BY (reference_code = $2) DESC, (status IN ('ON_SUBS', 'CLEAN_FIXED')) DESC, updated_at DESC
     LIMIT 1`,
    [cargoId, params.referenceCode || '']
  );
  if (roles.includes('OWNER')) found.OWNER = await findUserEmail(pool, neg?.owner_user_id);
  if (roles.includes('CHARTERER')) found.CHARTERER = await findUserEmail(pool, neg?.charterer_user_id);

  if (missing()) {
    const orgEmail = (orgColumn: string, orgType: string) => `(
      SELECT COALESCE(NULLIF(TRIM(o.contact_email), ''), (
        SELECT u.email FROM users u WHERE u.organization_id = o.id AND u.is_active = true ORDER BY u.created_at LIMIT 1
      )) FROM organizations o WHERE o.id = ci.${orgColumn} AND o.org_type = '${orgType}')`;
    const row = await safeFirstRow(
      pool,
      `SELECT ${orgEmail('owner_org_id', 'OWNER')} AS owner_email, ${orgEmail('charterer_org_id', 'CHARTERER')} AS charterer_email
       FROM cargo_inquiries ci WHERE ci.id::text IN ($1, $2) ORDER BY (ci.id::text = $2) DESC LIMIT 1`,
      [cargoId, neg?.inquiry_id || '']
    );
    found.OWNER ||= normalizeEmail(row?.owner_email);
    found.CHARTERER ||= normalizeEmail(row?.charterer_email);
  }

  if (missing()) {
    // counterparty_email queda fuera a propósito: puede ser de cualquiera de las dos partes.
    const row = await safeFirstRow(
      pool,
      `SELECT recap_owner_email, COALESCE(NULLIF(final_recap_email, ''), client_email) AS charterer_email
       FROM broker_fixtures WHERE id::text = $1 OR charterer_cargo_id::text = $1 OR expediente_id::text = $1
       ORDER BY updated_at DESC LIMIT 1`,
      [cargoId]
    );
    found.OWNER ||= normalizeEmail(row?.recap_owner_email);
    found.CHARTERER ||= normalizeEmail(row?.charterer_email);
  }

  return roles.map((role) => found[role]).filter(Boolean);
}

// broker_user_id puede traer el UUID del usuario, su email o una etiqueta de sistema
// ('GUEST_INVITE', 'DataBridge CRM'...); solo vale si corresponde a un usuario activo.
// Solo roles de mesa: un aviso de supervisión nunca debe llegar a una de las partes ni a un agente.
async function findBrokerUserEmail(pool: any, brokerUserId?: string | null): Promise<string> {
  const id = String(brokerUserId || '').trim();
  if (!id) return '';
  const row = await safeFirstRow(
    pool,
    `SELECT email FROM users
     WHERE (id::text = $1 OR LOWER(email) = LOWER($1)) AND is_active = true AND role IN ('BROKER', 'ADMIN', 'SUPER_ADMIN')
     LIMIT 1`,
    [id]
  );
  const email = normalizeEmail(row?.email);
  return isDemoOrBlockedEmail(email) ? '' : email;
}

async function findDealBrokerEmail(pool: any, params: BlindEmailParams): Promise<string> {
  const cargoId = String(params.cargoId || '').trim();
  const referenceCode = String(params.referenceCode || '').trim();
  if (!cargoId && !referenceCode) return '';

  // La referencia sola no basta si la negociación es de otro cargo: avisaría al bróker equivocado.
  const neg = await safeFirstRow(
    pool,
    `SELECT broker_user_id FROM charter_negotiations
     WHERE COALESCE(broker_user_id, '') <> ''
       AND (($1 <> '' AND cargo_id = $1)
         OR ($2 <> '' AND reference_code = $2 AND ($1 = '' OR COALESCE(cargo_id, '') = '')))
     ORDER BY (reference_code = $2) DESC, (status IN ('ON_SUBS', 'CLEAN_FIXED')) DESC, updated_at DESC
     LIMIT 1`,
    [cargoId, referenceCode]
  );
  const negotiationBroker = await findBrokerUserEmail(pool, neg?.broker_user_id);
  if (negotiationBroker || !cargoId) return negotiationBroker;

  // El id serial va el último: puede coincidir por azar con el número de otro expediente.
  const fixture = await safeFirstRow(
    pool,
    `SELECT broker_user_id FROM broker_fixtures
     WHERE (id::text = $1 OR charterer_cargo_id::text = $1 OR expediente_id::text = $1)
       AND broker_user_id NOT IN ('', 'DataBridge CRM', 'GUEST_INVITE', 'guest_invite', 'system', 'broker')
     ORDER BY (charterer_cargo_id::text = $1 OR expediente_id::text = $1) IS TRUE DESC, updated_at DESC
     LIMIT 1`,
    [cargoId]
  );
  return findBrokerUserEmail(pool, fixture?.broker_user_id);
}

export async function resolveBlindEmailRecipients(
  pool: any,
  params: BlindEmailParams
): Promise<{ recipients: string[]; skippedReason?: string }> {
  let candidates = [params.recipientEmail, ...(params.recipientEmails || [])].map(normalizeEmail).filter(Boolean);

  if (!candidates.length && params.targetUserId) {
    candidates = [await findUserEmail(pool, params.targetUserId)].filter(Boolean);
  }
  if (!candidates.length && !params.targetUserId && params.targetRole === 'BROKER') {
    candidates = [await findDealBrokerEmail(pool, params)].filter(Boolean);
  }
  if (!candidates.length && params.targetRole === 'BROKER') {
    candidates = [normalizeEmail(process.env.BROKER_ALERT_EMAIL || process.env.ADMIN_ALERT_EMAIL)].filter(Boolean);
  }
  if (!candidates.length && params.cargoId && ['OWNER', 'CHARTERER', 'ALL'].includes(params.targetRole)) {
    candidates = await findDealEmails(pool, params, params.targetRole === 'ALL' ? ['OWNER', 'CHARTERER'] : [params.targetRole]);
  }

  if (!candidates.length) return { recipients: [], skippedReason: 'NO_RECIPIENT_EMAIL' };
  const recipients = [...new Set(candidates)].filter((email) => !isDemoOrBlockedEmail(email)).slice(0, MAX_RECIPIENTS);
  return recipients.length ? { recipients } : { recipients: [], skippedReason: 'DEMO_OR_BLOCKED_EMAIL' };
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

export function buildBlindEmailPayload(params: BlindEmailParams): { subject: string; html: string } {
  // El correo sale del portal, así que se enmascara siempre con las reglas más estrictas
  // (fletador antes del cierre), sea cual sea el rol o el hito.
  const blind = (text?: string | null) =>
    sanitizeBlindText(String(text || ''), {
      targetRole: 'CHARTERER',
      vesselName: String(params.vesselName || params.metadata?.vessel_name || '').replace(/^\s*M\/?[VT]\.?\s+/i, ''),
      imo: String(params.imo || params.metadata?.imo || ''),
      mmsi: String(params.mmsi || params.metadata?.mmsi || ''),
      ownerName: String(params.ownerName || params.metadata?.owner_name || ''),
    })
      .replace(/\bIMO[\s:#nº°.-]*\d{7}\b/gi, '[IMO protegido]')
      .replace(/\bMMSI[\s:#nº°.-]*\d{9}\b/gi, '[MMSI protegido]')
      .replace(/\b(?:M\/[VT]|MV)\.?\s+[A-Z0-9][A-Z0-9-]+(?:\s+[A-Z][A-Z0-9-]+)*/g, '[buque protegido]')
      .replace(/\s+/g, ' ')
      .trim();

  const event = normalizeEvent(params.eventType);
  const badge = params.module === 'POST_FIXTURE' ? 'Post-Fixture · Laytime' : 'Negociación Viva';
  const reference = blind(params.referenceCode);
  const title = blind(params.title);
  const subject = (reference && !title.includes(reference) ? `${title} · ${reference}` : title).slice(0, 200);
  const siteUrl = (process.env.PUBLIC_APP_URL || process.env.URL || DEFAULT_SITE_URL).replace(/\/+$/, '');

  // En ON_SUBS el reloj vigente es el de los subjects; tras el cierre ya no corre ninguno.
  const deadline =
    event === 'ON_SUBS' ? params.metadata?.subs_expires_at
    : ['CLEAN_FIXED', 'DECLINED', 'WITHDRAWN'].includes(event) ? null
    : params.metadata?.expires_at;
  const deadlineDate = deadline ? new Date(deadline) : null;
  const deadlineText = deadlineDate && !Number.isNaN(deadlineDate.getTime())
    ? `${deadlineDate.toISOString().slice(0, 16).replace('T', ' ')} UTC`
    : '';

  const html = `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px"><tr><td style="padding:28px">
<span style="display:inline-block;padding:4px 10px;border-radius:4px;background:#0f2a47;color:#ffffff;font-size:12px;font-weight:bold">${badge}</span>
${reference ? `<p style="margin:18px 0 0;font-size:13px;color:#475569">Expediente <strong>${escapeHtml(reference)}</strong></p>` : ''}
<h1 style="margin:10px 0 12px;font-size:20px;line-height:1.3">${escapeHtml(title)}</h1>
<p style="margin:0 0 18px;font-size:15px;line-height:1.6">${escapeHtml(blind(params.message))}</p>
${deadlineText ? `<p style="margin:0 0 18px;padding:12px;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;font-size:14px;color:#92400e">Vence: <strong>${deadlineText}</strong></p>` : ''}
<a href="${escapeHtml(siteUrl)}" style="display:inline-block;padding:12px 20px;border-radius:6px;background:#0369a1;color:#ffffff;font-size:14px;font-weight:bold;text-decoration:none">Abrir el portal</a>
<p style="margin:26px 0 0;padding-top:16px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.5;color:#64748b">Zero-Leak · SeaCharter Core PRO<br>Aviso confidencial. Los datos de la contraparte y del buque solo se consultan dentro del portal.</p>
</td></tr></table></body></html>`;

  return { subject, html };
}

export async function dispatchBlindAlertEmail(pool: any, params: BlindEmailParams): Promise<BlindEmailResult> {
  const skip = (skippedReason: string): BlindEmailResult => ({ sent: false, provider: 'resend', recipientCount: 0, skippedReason });
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    if (!ENABLE_BLIND_EMAIL_ALERTS) return skip('DISABLED_BY_FLAG');
    const apiKey = (process.env.RESEND_API_KEY || '').trim();
    if (!apiKey) return skip('MISSING_RESEND_API_KEY');
    if (!shouldDispatchBlindEmail(params.eventType)) return skip('EVENT_NOT_ELIGIBLE');

    const { recipients, skippedReason } = await resolveBlindEmailRecipients(pool, params);
    if (!recipients.length) return skip(skippedReason || 'NO_RECIPIENT_EMAIL');

    let vesselName = params.vesselName;
    if (!vesselName && params.module === 'POST_FIXTURE' && params.cargoId) {
      const dossier = await safeFirstRow(
        pool,
        `SELECT vessel_name FROM post_fixture_dossiers WHERE cargo_id = $1 AND vessel_name <> '' ORDER BY updated_at DESC LIMIT 1`,
        [String(params.cargoId)]
      );
      vesselName = dossier?.vessel_name || undefined;
    }

    const { subject, html } = buildBlindEmailPayload({ ...params, vesselName });
    const from = (process.env.RESEND_FROM_EMAIL || '').trim() || DEFAULT_FROM;
    const controller = new AbortController();
    timer = setTimeout(() => controller.abort(), RESEND_TIMEOUT_MS);

    // Un correo por destinatario: en un "to" conjunto, armador y fletador verían sus direcciones.
    const results = await Promise.all(
      recipients.map(async (to) => {
        try {
          const res = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({ from, to: [to], subject, html }),
            signal: controller.signal,
          });
          if (!res.ok) return { error: `RESEND_HTTP_${res.status}` };
          const data: any = await res.json().catch(() => ({}));
          return { id: data?.id as string | undefined };
        } catch {
          return { error: controller.signal.aborted ? 'RESEND_TIMEOUT' : 'RESEND_NETWORK_ERROR' };
        }
      })
    );

    const delivered = results.filter((r) => !r.error);
    const error = results.find((r) => r.error)?.error;
    if (error) console.warn('[blind-email-helper] Resend warning:', error);
    return {
      sent: delivered.length > 0,
      provider: 'resend',
      recipientCount: delivered.length,
      ...(error ? { skippedReason: error } : {}),
      ...(delivered[0]?.id ? { messageId: delivered[0].id } : {}),
    };
  } catch (err: any) {
    console.warn('[blind-email-helper] dispatch non-blocking error:', err?.name || 'Error');
    return skip('DISPATCH_ERROR');
  } finally {
    if (timer) clearTimeout(timer);
  }
}

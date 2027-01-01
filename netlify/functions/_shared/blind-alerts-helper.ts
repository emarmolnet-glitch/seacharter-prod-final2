import { sanitizeBlindText, type SanitizeOptions } from './blind-sanitize.js';
import { dispatchBlindAlertEmail } from './blind-email-helper.js';

export { sanitizeBlindText };
export type { SanitizeOptions };
let dbInitialized = false;

export async function ensureBlindAlertsTable(pool: any) {
  if (dbInitialized) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS commercial_blind_alerts (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      target_role TEXT NOT NULL,
      target_user_id TEXT,
      cargo_id TEXT,
      reference_code TEXT,
      module TEXT NOT NULL,
      event_type TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'INFO',
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      metadata_json JSONB DEFAULT '{}'::jsonb,
      zero_leak_masked BOOLEAN DEFAULT TRUE,
      is_read BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_commercial_blind_alerts_role_read_created
      ON commercial_blind_alerts (target_role, is_read, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_commercial_blind_alerts_cargo
      ON commercial_blind_alerts (cargo_id);
  `);
  dbInitialized = true;
}

export interface EmitBlindAlertParams {
  targetRole: 'BROKER' | 'OWNER' | 'CHARTERER' | 'ALL';
  targetUserId?: string | null;
  cargoId?: string | null;
  referenceCode?: string | null;
  module: 'NEGOTIATION' | 'POST_FIXTURE';
  eventType: string;
  severity?: 'INFO' | 'WARNING' | 'URGENT' | 'SUCCESS';
  title: string;
  message: string;
  metadata?: Record<string, any>;
  zeroLeakMasked?: boolean;
  vesselName?: string;
  imo?: string;
  mmsi?: string;
  ownerName?: string;
  recipientEmail?: string | null;
  recipientEmails?: string[];
  skipEmail?: boolean;
}

export async function emitBlindAlert(pool: any, params: EmitBlindAlertParams): Promise<any> {
  try {
    if (!pool) return null;
    await ensureBlindAlertsTable(pool);

    const targetRole = params.targetRole || 'BROKER';
    const eventType = params.eventType || 'INFO';
    const severity = params.severity || 'INFO';
    const zeroLeakMasked = params.zeroLeakMasked ?? true;

    const sanitizeOpts: SanitizeOptions = {
      targetRole,
      eventType,
      vesselName: params.vesselName || params.metadata?.vessel_name || params.metadata?.vesselName,
      imo: params.imo || params.metadata?.imo,
      mmsi: params.mmsi || params.metadata?.mmsi,
      ownerName: params.ownerName || params.metadata?.owner_name || params.metadata?.ownerName,
    };

    const cleanTitle = sanitizeBlindText(params.title, sanitizeOpts);
    const cleanMessage = sanitizeBlindText(params.message, sanitizeOpts);

    let cleanMetadata: Record<string, any> = { ...(params.metadata || {}) };
    const isChartererPreFix =
      targetRole === 'CHARTERER' &&
      !['ON_SUBS', 'CLEAN_FIXED', 'LIFT_SUBS'].includes(eventType);

    if (isChartererPreFix && zeroLeakMasked) {
      if (cleanMetadata.vessel_name) cleanMetadata.vessel_name = '[buque protegido]';
      if (cleanMetadata.vesselName) cleanMetadata.vesselName = '[buque protegido]';
      if (cleanMetadata.imo) cleanMetadata.imo = '[IMO protegido]';
      if (cleanMetadata.mmsi) cleanMetadata.mmsi = '[MMSI protegido]';
      if (cleanMetadata.owner_name) cleanMetadata.owner_name = '[armador protegido]';
      if (cleanMetadata.ownerName) cleanMetadata.ownerName = '[armador protegido]';
      if (cleanMetadata.owner_email) cleanMetadata.owner_email = '[email protegido]';
      if (cleanMetadata.owner_phone) cleanMetadata.owner_phone = '[teléfono protegido]';
    }

    // Mask emails and phones across metadata string values
    for (const key of Object.keys(cleanMetadata)) {
      if (typeof cleanMetadata[key] === 'string') {
        cleanMetadata[key] = sanitizeBlindText(cleanMetadata[key], sanitizeOpts);
      }
    }

    const res = await pool.query(
      `INSERT INTO commercial_blind_alerts (
        target_role,
        target_user_id,
        cargo_id,
        reference_code,
        module,
        event_type,
        severity,
        title,
        message,
        metadata_json,
        zero_leak_masked,
        is_read
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, FALSE)
      RETURNING *`,
      [
        targetRole,
        params.targetUserId || null,
        params.cargoId || null,
        params.referenceCode || null,
        params.module,
        eventType,
        severity,
        cleanTitle,
        cleanMessage,
        JSON.stringify(cleanMetadata),
        zeroLeakMasked,
      ]
    );

    const alert = res.rows?.[0] || null;

    if (alert && !params.skipEmail) {
      try {
        const emailAudit = await dispatchBlindAlertEmail(pool, {
          ...params,
          ...sanitizeOpts,
          targetRole,
          eventType,
          title: cleanTitle,
          message: cleanMessage,
        });
        // Solo el resumen del envío: las direcciones nunca se guardan.
        await pool.query(
          `UPDATE commercial_blind_alerts
           SET metadata_json = COALESCE(metadata_json, '{}'::jsonb) || jsonb_build_object('email_audit', $2::jsonb)
           WHERE id = $1`,
          [
            alert.id,
            JSON.stringify({
              sent: emailAudit.sent,
              skipped_reason: emailAudit.skippedReason || null,
              recipient_count: emailAudit.recipientCount,
              message_id: emailAudit.messageId || null,
              processed_at: new Date().toISOString(),
            }),
          ]
        );
      } catch (emailErr: any) {
        console.warn('[blind-alerts-helper] email non-blocking error:', emailErr?.name || 'Error');
      }
    }

    return alert;
  } catch (err) {
    console.error('[blind-alerts-helper] emitBlindAlert non-blocking error:', err);
    return null;
  }
}

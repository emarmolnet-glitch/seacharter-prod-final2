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

export interface SanitizeOptions {
  targetRole?: string;
  eventType?: string;
  vesselName?: string;
  imo?: string;
  mmsi?: string;
  ownerName?: string;
}

export function sanitizeBlindText(text: string, options: SanitizeOptions = {}): string {
  if (!text || typeof text !== 'string') return '';
  let out = text;

  // Zero-Leak entity masking for Charterers prior to ON_SUBS / CLEAN_FIXED
  const isChartererPreFix =
    options.targetRole === 'CHARTERER' &&
    !['ON_SUBS', 'CLEAN_FIXED', 'LIFT_SUBS'].includes(options.eventType || '');

  if (isChartererPreFix) {
    if (options.vesselName && options.vesselName.trim().length >= 2) {
      const esc = options.vesselName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), '[buque protegido]');
    }
    if (options.imo && options.imo.trim().length >= 4) {
      const esc = options.imo.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), '[IMO protegido]');
    }
    if (options.mmsi && options.mmsi.trim().length >= 4) {
      const esc = options.mmsi.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), '[MMSI protegido]');
    }
    if (options.ownerName && options.ownerName.trim().length >= 2) {
      const esc = options.ownerName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      out = out.replace(new RegExp(esc, 'gi'), '[armador protegido]');
    }
  }

  // Sanitize Emails
  out = out.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi, '[email protegido]');

  // Sanitize Phone numbers
  // Never match reference codes like RDM/2027-1369, CP-2026-26, PF-..., nor dates 2027-01-01 or 2027-1369
  out = out.replace(/(?:(?:\+|00)\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,4}[\s.-]?\d{3,5}\b/g, (match, offset, fullStr) => {
    if (match.includes('protegido')) return match;

    const prefixContext = fullStr.substring(Math.max(0, offset - 10), offset + match.length + 5);
    if (/(?:RDM|CCP|CP|PF)[\/-]\d{4}-\d{2,5}/i.test(prefixContext)) {
      return match;
    }
    if (/20\d{2}-\d{2}-\d{2}/.test(prefixContext)) {
      return match;
    }
    if (/20\d{2}-\d{4}/.test(prefixContext)) {
      return match;
    }

    const digits = match.replace(/\D/g, '');
    const hasIntlPrefix = match.startsWith('+') || match.startsWith('00');

    // Must have intl prefix (+ or 00) with >= 8 digits, OR >= 9 total digits
    if ((hasIntlPrefix && digits.length >= 8 && digits.length <= 15) || (digits.length >= 9 && digits.length <= 15)) {
      return '[teléfono protegido]';
    }

    return match;
  });

  return out;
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

    return res.rows?.[0] || null;
  } catch (err) {
    console.error('[blind-alerts-helper] emitBlindAlert non-blocking error:', err);
    return null;
  }
}

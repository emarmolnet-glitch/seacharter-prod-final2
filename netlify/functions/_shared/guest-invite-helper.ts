import crypto from 'crypto';

export interface GuestInviteRecord {
  id: number;
  token_hash: string;
  invite_type: 'QUOTE_CARGO' | 'SUBMIT_CARGO' | 'DEAL_ROOM' | 'RECAP_OWNER';
  expediente_id: string | null;
  company_id: number | null;
  company_name: string | null;
  invited_role: string | null;
  invited_email: string;
  protect_agency_nomination: boolean;
  max_uses: number;
  use_count: number;
  status: 'SENT' | 'OPENED' | 'SUBMITTED' | 'EXPIRED' | 'REVOKED';
  expires_at: string | Date;
  opened_at: string | Date | null;
  submitted_at: string | Date | null;
  created_by: string | null;
  created_at: string | Date;
}

export interface BlindCargo {
  id: string;
  source_table: 'charter_dossiers' | 'open_cargoes' | 'broker_private_orders';
  reference: string;
  commodity: string;
  tonnage: number | null;
  pol: string;
  pod: string;
  laycan: string | null;
  terms: string;
  load_rate: number | null;
  discharge_rate: number | null;
  technical_requirements: string | null;
}

export interface PortSpecs {
  port_name: string;
  country_code: string;
  unlocode: string | null;
  berth_draft_m: number | null;
  channel_draft_m: number | null;
  max_loa_m: number | null;
  max_beam_m: number | null;
  geared_vessel_required: boolean | null;
  terminales: any | null;
}

/**
 * Validates a guest invite raw token against the guest_invites table.
 * Rejects expired, revoked, exhausted, type-mismatched, or non-existent tokens with HTTP 410/404.
 */
export async function validateGuestInvite(
  client: any,
  rawToken: string | null | undefined,
  expectedType: 'QUOTE_CARGO' | 'SUBMIT_CARGO' | 'DEAL_ROOM' | 'RECAP_OWNER'
): Promise<{ ok: true; invite: GuestInviteRecord } | { ok: false; status: number; error: string }> {
  const cleanToken = String(rawToken || '').trim();
  if (!cleanToken) {
    return { ok: false, status: 404, error: 'Enlace inválido, agotado o caducado' };
  }

  const token_hash = crypto.createHash('sha256').update(cleanToken).digest('hex');

  const res = await client.query(
    `SELECT * FROM guest_invites WHERE token_hash = $1 LIMIT 1;`,
    [token_hash]
  );

  if (!res.rows || res.rows.length === 0) {
    return { ok: false, status: 404, error: 'Enlace inválido, agotado o caducado' };
  }

  const invite: GuestInviteRecord = res.rows[0];

  if (invite.invite_type !== expectedType) {
    return { ok: false, status: 410, error: 'Enlace inválido, agotado o caducado' };
  }

  if (invite.status === 'EXPIRED' || invite.status === 'REVOKED') {
    return { ok: false, status: 410, error: 'Enlace inválido, agotado o caducado' };
  }

  const expiresTime = new Date(invite.expires_at).getTime();
  if (Number.isFinite(expiresTime) && expiresTime <= Date.now()) {
    return { ok: false, status: 410, error: 'Enlace inválido, agotado o caducado' };
  }

  if (invite.use_count >= invite.max_uses) {
    return { ok: false, status: 410, error: 'Enlace inválido, agotado o caducado' };
  }

  return { ok: true, invite };
}

/**
 * Resolves cargo details in a blind manner across charter_dossiers, open_cargoes, and broker_private_orders.
 * GUARANTEE: NEVER returns charterer, charterer_name, company_name, email, phone, or contact_name.
 */
export async function findBlindCargoAcrossTables(
  client: any,
  expedienteId: string | null | undefined
): Promise<BlindCargo | null> {
  const rawId = String(expedienteId || '').trim();
  if (!rawId) return null;

  // 1. Try charter_dossiers (by reference or id::text)
  try {
    const dossierRes = await client.query(
      `SELECT id, reference, pol, pod, cargo_name, cargo_volume, session_payload
       FROM charter_dossiers
       WHERE reference = $1 OR id::text = $1
       LIMIT 1;`,
      [rawId]
    );

    if (dossierRes.rows && dossierRes.rows.length > 0) {
      const row = dossierRes.rows[0];
      const payload = (typeof row.session_payload === 'object' && row.session_payload !== null)
        ? row.session_payload
        : {};

      const laydays = payload.laydaysStartAt || payload.laydays_start_at || payload.laydays;
      const cancelling = payload.cancellingAt || payload.cancelling_at || payload.cancelling;
      let laycan = payload.laycan || null;
      if (laydays && cancelling) {
        laycan = `${laydays} - ${cancelling}`;
      } else if (laydays || cancelling) {
        laycan = String(laydays || cancelling);
      }

      return {
        id: String(row.id),
        source_table: 'charter_dossiers',
        reference: row.reference || `DOS-${row.id}`,
        commodity: row.cargo_name || payload.cargoName || payload.cargo_name || 'Dry Bulk / General Cargo',
        tonnage: row.cargo_volume ? Number(row.cargo_volume) : (payload.cargoQuantityMt ? Number(payload.cargoQuantityMt) : null),
        pol: row.pol || payload.pol_name || payload.pol || payload.load_port || '',
        pod: row.pod || payload.pod_name || payload.pod || payload.discharge_port || '',
        laycan,
        terms: payload.terms || payload.loadingTerms || payload.freight_terms || 'FIOS',
        load_rate: payload.loadingRate ? Number(payload.loadingRate) : (payload.load_rate ? Number(payload.load_rate) : null),
        discharge_rate: payload.dischargeRate ? Number(payload.dischargeRate) : (payload.discharge_rate ? Number(payload.discharge_rate) : null),
        technical_requirements: payload.technicalRequirements || (payload.gearedRequired ? 'Geared required' : null) || null,
      };
    }
  } catch (err) {
    console.warn('[guest-invite-helper] Error querying charter_dossiers:', err);
  }

  // 2. Try open_cargoes (by id::text or normalized reference e.g. OC-12 or CRG-85)
  try {
    const numericId = rawId.replace(/^(OC|CRG)[-_]?/i, '');
    const openRes = await client.query(
      `SELECT id, pol_name, pod_name, tonnage, commodity, load_rate, discharge_rate, terms, geared_required, laycan_from, laycan_to
       FROM open_cargoes
       WHERE id::text = $1 OR id::text = $2
       LIMIT 1;`,
      [rawId, numericId]
    );

    if (openRes.rows && openRes.rows.length > 0) {
      const row = openRes.rows[0];
      let laycan: string | null = null;
      if (row.laycan_from && row.laycan_to) {
        laycan = `${row.laycan_from} - ${row.laycan_to}`;
      } else if (row.laycan_from || row.laycan_to) {
        laycan = String(row.laycan_from || row.laycan_to);
      }

      return {
        id: String(row.id),
        source_table: 'open_cargoes',
        reference: `OC-${row.id}`,
        commodity: row.commodity || 'Dry Bulk / General Cargo',
        tonnage: row.tonnage ? Number(row.tonnage) : null,
        pol: row.pol_name || '',
        pod: row.pod_name || '',
        laycan,
        terms: row.terms || 'FIOS',
        load_rate: row.load_rate ? Number(row.load_rate) : null,
        discharge_rate: row.discharge_rate ? Number(row.discharge_rate) : null,
        technical_requirements: row.geared_required ? 'Geared vessel required' : null,
      };
    }
  } catch (err) {
    console.warn('[guest-invite-helper] Error querying open_cargoes:', err);
  }

  // 3. Try broker_private_orders (by id::text or reference)
  try {
    const cleanBpoId = rawId.replace(/^BPO[-_]?/i, '');
    const bpoRes = await client.query(
      `SELECT id, pol_name, pod_name, cargo_product, cargo_qty_mt, load_rate_mt_day, discharge_rate_mt_day,
              laytime_pol, laytime_pod, laydays_start_at, cancelling_at, loading_terms
       FROM broker_private_orders
       WHERE id::text = $1 OR UPPER(REPLACE(id::text, '-', '')) LIKE UPPER($2) || '%'
       LIMIT 1;`,
      [rawId, cleanBpoId]
    );

    if (bpoRes.rows && bpoRes.rows.length > 0) {
      const row = bpoRes.rows[0];
      let laycan: string | null = null;
      if (row.laydays_start_at && row.cancelling_at) {
        laycan = `${row.laydays_start_at} - ${row.cancelling_at}`;
      } else if (row.laydays_start_at || row.cancelling_at) {
        laycan = String(row.laydays_start_at || row.cancelling_at);
      }

      return {
        id: String(row.id),
        source_table: 'broker_private_orders',
        reference: `BPO-${String(row.id).slice(0, 8).toUpperCase()}`,
        commodity: row.cargo_product || 'General Cargo',
        tonnage: row.cargo_qty_mt ? Number(row.cargo_qty_mt) : null,
        pol: row.pol_name || '',
        pod: row.pod_name || '',
        laycan,
        terms: row.loading_terms || 'FIOS',
        load_rate: row.load_rate_mt_day ? Number(row.load_rate_mt_day) : null,
        discharge_rate: row.discharge_rate_mt_day ? Number(row.discharge_rate_mt_day) : null,
        technical_requirements: null,
      };
    }
  } catch (err) {
    console.warn('[guest-invite-helper] Error querying broker_private_orders:', err);
  }

  return null;
}

/**
 * Resolves port technical specifications from ports_master.
 * If a metric is not available or <= 0, returns null (never false zeroes).
 */
export async function resolvePortSpecs(
  client: any,
  portName: string | null | undefined
): Promise<PortSpecs | null> {
  const query = String(portName || '').trim();
  if (!query) return null;

  const cleanName = query.replace(/\s*\([A-Za-z]{2}\)\s*$/, '').trim();
  const countryMatch = query.match(/\(([A-Za-z]{2})\)$/);
  const countryCode = countryMatch ? countryMatch[1].toUpperCase() : null;

  try {
    const res = await client.query(
      `SELECT port_name, country_code, unlocode, berth_draft_m, channel_draft_high_m, channel_draft_low_m,
              max_loa_m, max_beam_m, geared_vessel_required, terminales_json
       FROM ports_master
       WHERE LOWER(port_name) = LOWER($1)
          OR LOWER(unlocode) = LOWER($1)
          OR LOWER(port_name) LIKE LOWER($1) || '%'
          OR LOWER(port_name) LIKE '%' || LOWER($1) || '%'
       ORDER BY
         CASE
           WHEN LOWER(unlocode) = LOWER($1) THEN 0
           WHEN LOWER(port_name) = LOWER($1) AND ($2::text IS NULL OR country_code = $2) THEN 1
           WHEN LOWER(port_name) = LOWER($1) THEN 2
           WHEN LOWER(port_name) LIKE LOWER($1) || '%' THEN 3
           ELSE 4
         END,
         priority_tier ASC
       LIMIT 1;`,
      [cleanName, countryCode]
    );

    if (res.rows && res.rows.length > 0) {
      const p = res.rows[0];
      const channelDraft = p.channel_draft_high_m ?? p.channel_draft_low_m ?? null;
      return {
        port_name: p.port_name,
        country_code: p.country_code,
        unlocode: p.unlocode || null,
        berth_draft_m: (p.berth_draft_m && Number(p.berth_draft_m) > 0) ? Number(p.berth_draft_m) : null,
        channel_draft_m: (channelDraft && Number(channelDraft) > 0) ? Number(channelDraft) : null,
        max_loa_m: (p.max_loa_m && Number(p.max_loa_m) > 0) ? Number(p.max_loa_m) : null,
        max_beam_m: (p.max_beam_m && Number(p.max_beam_m) > 0) ? Number(p.max_beam_m) : null,
        geared_vessel_required: typeof p.geared_vessel_required === 'boolean' ? p.geared_vessel_required : null,
        terminales: p.terminales_json || null,
      };
    }
  } catch (err) {
    console.warn('[guest-invite-helper] Error resolving ports_master:', err);
  }

  return null;
}

/**
 * Counts active cargoes in SeaCharter distinct from the specified expediente_id.
 * Returns only an integer count without exposing any cargo details.
 */
export async function countOtherActiveCargoes(
  client: any,
  currentExpedienteId: string | null | undefined
): Promise<number> {
  const current = String(currentExpedienteId || '').trim();
  let count = 0;

  try {
    const dRes = await client.query(
      `SELECT COUNT(*)::int as c FROM charter_dossiers
       WHERE status IN ('BORRADOR', 'COTIZADO')
         AND reference != $1 AND id::text != $1;`,
      [current]
    );
    count += (dRes.rows[0]?.c || 0);
  } catch (_) {}

  try {
    const oRes = await client.query(
      `SELECT COUNT(*)::int as c FROM open_cargoes
       WHERE (status IS NULL OR status NOT IN ('COVERED', 'CANCELLED', 'DELETED'))
         AND id::text != $1;`,
      [current]
    );
    count += (oRes.rows[0]?.c || 0);
  } catch (_) {}

  try {
    const bRes = await client.query(
      `SELECT COUNT(*)::int as c FROM broker_private_orders
       WHERE (status IS NULL OR status NOT IN ('DELETED', 'CANCELLED', 'COVERED'))
         AND id::text != $1;`,
      [current]
    );
    count += (bRes.rows[0]?.c || 0);
  } catch (_) {}

  return count;
}

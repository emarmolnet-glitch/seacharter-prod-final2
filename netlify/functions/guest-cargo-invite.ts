import type { Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { validateGuestInvite } from './_shared/guest-invite-helper.js';
import { emitReputationEvent } from './_shared/databridge-reputation.js';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

export default async (request: Request, _context: Context) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: CORS_HEADERS,
    });
  }

  const pool = getPool();
  const url = new URL(request.url);

  // ---------------------------------------------------------------------------
  // GET /api/guest-cargo-invite?token=... [&port_query=...]
  // ---------------------------------------------------------------------------
  if (request.method === 'GET') {
    const rawToken = url.searchParams.get('token');
    const portQuery = url.searchParams.get('port_query');

    const validation = await validateGuestInvite(pool, rawToken, 'SUBMIT_CARGO');
    if (!validation.ok) {
      return Response.json(
        { ok: false, error: validation.error },
        { status: validation.status, headers: CORS_HEADERS }
      );
    }

    const { invite } = validation;

    // Sub-route: Protected port autocomplete
    if (portQuery !== null && portQuery !== undefined) {
      const trimmedQuery = String(portQuery).trim();
      if (!trimmedQuery || trimmedQuery.length < 2) {
        return Response.json({ ok: true, ports: [] }, { status: 200, headers: CORS_HEADERS });
      }

      try {
        const portRes = await pool.query(
          `SELECT id, port_name, country_code, unlocode, berth_draft_m
           FROM ports_master
           WHERE LOWER(port_name) LIKE '%' || LOWER($1) || '%'
              OR LOWER(unlocode) LIKE '%' || LOWER($1) || '%'
           ORDER BY
             CASE
               WHEN LOWER(unlocode) = LOWER($1) THEN 0
               WHEN LOWER(port_name) = LOWER($1) THEN 1
               WHEN LOWER(port_name) LIKE LOWER($1) || '%' THEN 2
               ELSE 3
             END,
             priority_tier ASC
           LIMIT 10;`,
          [trimmedQuery]
        );

        const ports = portRes.rows.map((r: any) => ({
          id: r.id,
          port_name: r.port_name,
          country_code: r.country_code,
          unlocode: r.unlocode || null,
          berth_draft_m: r.berth_draft_m && Number(r.berth_draft_m) > 0 ? Number(r.berth_draft_m) : null,
        }));

        return Response.json({ ok: true, ports }, { status: 200, headers: CORS_HEADERS });
      } catch (portErr) {
        console.warn('[guest-cargo-invite] Error searching ports_master:', portErr);
        return Response.json({ ok: true, ports: [] }, { status: 200, headers: CORS_HEADERS });
      }
    }

    // Main GET: Mark OPENED if SENT
    try {
      await pool.query(
        `UPDATE guest_invites
         SET opened_at = COALESCE(opened_at, NOW()),
             status = CASE WHEN status = 'SENT' THEN 'OPENED' ELSE status END
         WHERE id = $1;`,
        [invite.id]
      );
    } catch (err) {
      console.warn('[guest-cargo-invite] Note updating opened_at:', err);
    }

    return Response.json(
      {
        ok: true,
        invite: {
          company_name: invite.company_name,
          invited_email: invite.invited_email,
          invited_role: invite.invited_role,
          protect_agency_nomination: invite.protect_agency_nomination,
          max_uses: invite.max_uses,
          use_count: invite.use_count,
          remaining_uses: Math.max(0, invite.max_uses - invite.use_count),
          expires_at: invite.expires_at,
        },
      },
      { status: 200, headers: CORS_HEADERS }
    );
  }

  // ---------------------------------------------------------------------------
  // POST /api/guest-cargo-invite
  // ---------------------------------------------------------------------------
  if (request.method === 'POST') {
    let body: any = {};
    try {
      body = await request.json();
    } catch (_) {
      return Response.json(
        { ok: false, error: 'Cuerpo de solicitud inválido' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const {
      token,
      commodity,
      quantity_mt,
      stowage_factor,
      pol_port_id,
      pol_name,
      pod_port_id,
      pod_name,
      laycan_from,
      laycan_to,
      load_rate,
      discharge_rate,
      terms = 'FIOS',
      geared_required = false,
      protect_agency_nomination,
      broker_commission_pct,
      notes,
      contact_email,
    } = body;

    // 1. Validate operative minimums
    const cleanCommodity = String(commodity || '').trim();
    if (!cleanCommodity) {
      return Response.json(
        { ok: false, error: 'La descripción de mercancía es obligatoria' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const numQuantity = Number(quantity_mt);
    if (!Number.isFinite(numQuantity) || numQuantity <= 0) {
      return Response.json(
        { ok: false, error: 'El tonelaje (MT) debe ser un número mayor a cero' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const cleanPol = String(pol_name || '').trim();
    const cleanPod = String(pod_name || '').trim();
    if (!cleanPol || !cleanPod) {
      return Response.json(
        { ok: false, error: 'Los puertos de carga (POL) y descarga (POD) son obligatorios' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 2. Validate token
    const validation = await validateGuestInvite(pool, token, 'SUBMIT_CARGO');
    if (!validation.ok) {
      return Response.json(
        { ok: false, error: validation.error },
        { status: validation.status, headers: CORS_HEADERS }
      );
    }

    const { invite } = validation;

    // 3. Atomic transaction
    const client = typeof pool.connect === 'function' ? await pool.connect() : pool;
    const isDedicatedClient = client !== pool;

    try {
      // Ensure open_cargoes schema compatibility (outside transaction)
      await client.query(`
        ALTER TABLE open_cargoes ADD COLUMN IF NOT EXISTS target_channel text;
        ALTER TABLE open_cargoes ADD COLUMN IF NOT EXISTS charterer_name text;
        ALTER TABLE open_cargoes ADD COLUMN IF NOT EXISTS kyc_status text;
        ALTER TABLE open_cargoes ADD COLUMN IF NOT EXISTS shipper_plan_tier text;
      `).catch(() => {});

      await client.query('BEGIN');

      // Update guest_invites: only status = 'SUBMITTED' if use_count + 1 >= max_uses
      const updateRes = await client.query(
        `UPDATE guest_invites
         SET use_count = use_count + 1,
             submitted_at = NOW(),
             status = CASE WHEN use_count + 1 >= max_uses THEN 'SUBMITTED' ELSE status END
         WHERE id = $1
           AND use_count < max_uses
           AND expires_at > NOW()
           AND status NOT IN ('EXPIRED', 'REVOKED')
         RETURNING id, max_uses, use_count, status;`,
        [invite.id]
      );

      if (!updateRes.rows || updateRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return Response.json(
          { ok: false, error: 'Enlace inválido, agotado o caducado' },
          { status: 410, headers: CORS_HEADERS }
        );
      }

      const updatedInvite = updateRes.rows[0];
      const remainingUses = Math.max(0, updatedInvite.max_uses - updatedInvite.use_count);

      // Determine agency nomination protection
      const finalProtectAgency = typeof protect_agency_nomination === 'boolean'
        ? protect_agency_nomination
        : Boolean(invite.protect_agency_nomination);

      const numComm = broker_commission_pct !== undefined && broker_commission_pct !== null && broker_commission_pct !== ''
        ? Number(broker_commission_pct)
        : null;

      const numStowage = stowage_factor !== undefined && stowage_factor !== null && stowage_factor !== ''
        ? Number(stowage_factor)
        : null;

      const numLoadRate = load_rate ? Number(load_rate) : null;
      const numDischargeRate = discharge_rate ? Number(discharge_rate) : null;

      // Insert cargo into open_cargoes (OPCIÓN A: Directo a Broker Desk con aislamiento BROKERS_ONLY)
      const insertCargoRes = await client.query(
        `INSERT INTO open_cargoes (
           pol_name, pod_name, tonnage, status, created_at, cargo_source, target_channel,
           company_name, charterer_name, email, commodity, stowage_factor, laycan_from, laycan_to,
           load_rate, discharge_rate, terms, geared_required, protect_agency_nomination,
           broker_commission_pct, notes, invite_id, kyc_status
         ) VALUES (
           $1, $2, $3, 'OPEN', NOW(), 'GUEST_INVITE', 'BROKERS_ONLY',
           $4, $5, $6, $7, $8, $9, $10,
           $11, $12, $13, $14, $15,
           $16, $17, $18, $19
         ) RETURNING id;`,
        [
          cleanPol,
          cleanPod,
          numQuantity,
          invite.company_name || 'Guest Shipper / Broker',
          invite.company_name || 'Invitado (Magic Link)',
          contact_email || invite.invited_email,
          cleanCommodity,
          numStowage,
          laycan_from || null,
          laycan_to || null,
          numLoadRate,
          numDischargeRate,
          terms || 'FIOS',
          Boolean(geared_required),
          finalProtectAgency,
          numComm,
          notes ? String(notes).trim() : null,
          invite.id,
          'VERIFIED',
        ]
      );

      const cargoId = insertCargoRes.rows[0]?.id;
      const cargoRef = `CRG-${cargoId}`;

      await client.query('COMMIT');

      // Asynchronous DataBridge reputation event emission (non-blocking)
      try {
        await emitReputationEvent({
          event_type: 'CARGO_SUBMITTED',
          role: 'CHARTERER',
          expediente_ref: cargoRef,
          email: contact_email || invite.invited_email,
          company_name: invite.company_name,
          metadata: {
            commodity: cleanCommodity,
            quantity_mt: numQuantity,
            pol: cleanPol,
            pod: cleanPod,
          },
        });
      } catch (repErr) {
        console.warn('[guest-cargo-invite] Non-blocking reputation event error on cargo submission:', repErr);
      }

      return Response.json(
        {
          ok: true,
          cargo_ref: cargoRef,
          remaining_uses: remainingUses,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (err: any) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {}
      console.error('[guest-cargo-invite] Error in cargo submission transaction:', err);
      return Response.json(
        { ok: false, error: 'Error procesando la publicación de carga' },
        { status: 500, headers: CORS_HEADERS }
      );
    } finally {
      if (isDedicatedClient && typeof client.release === 'function') {
        client.release();
      }
    }
  }

  return Response.json(
    { ok: false, error: 'Método no permitido' },
    { status: 405, headers: CORS_HEADERS }
  );
};

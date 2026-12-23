import type { Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import {
  validateGuestInvite,
  findBlindCargoAcrossTables,
  resolvePortSpecs,
  countOtherActiveCargoes,
} from './_shared/guest-invite-helper.js';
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
  // GET /api/guest-quote-invite?token=...
  // ---------------------------------------------------------------------------
  if (request.method === 'GET') {
    const rawToken = url.searchParams.get('token');
    const validation = await validateGuestInvite(pool, rawToken, 'QUOTE_CARGO');

    if (!validation.ok) {
      return Response.json(
        { ok: false, error: validation.error },
        { status: validation.status, headers: CORS_HEADERS }
      );
    }

    const { invite } = validation;

    // Mark as OPENED if currently SENT
    try {
      await pool.query(
        `UPDATE guest_invites
         SET opened_at = COALESCE(opened_at, NOW()),
             status = CASE WHEN status = 'SENT' THEN 'OPENED' ELSE status END
         WHERE id = $1;`,
        [invite.id]
      );
    } catch (err) {
      console.warn('[guest-quote-invite] Note updating opened_at:', err);
    }

    // Resolve blind cargo
    const cargo = await findBlindCargoAcrossTables(pool, invite.expediente_id);

    // Resolve port intelligence from ports_master
    const polSpecs = cargo?.pol ? await resolvePortSpecs(pool, cargo.pol) : null;
    const podSpecs = cargo?.pod ? await resolvePortSpecs(pool, cargo.pod) : null;

    return Response.json(
      {
        ok: true,
        invite: {
          company_name: invite.company_name,
          invited_email: invite.invited_email,
          invited_role: invite.invited_role,
          expires_at: invite.expires_at,
        },
        cargo,
        pol_specs: polSpecs,
        pod_specs: podSpecs,
      },
      { status: 200, headers: CORS_HEADERS }
    );
  }

  // ---------------------------------------------------------------------------
  // POST /api/guest-quote-invite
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
      vessel_name,
      imo_number,
      freight_rate,
      rate_basis = 'PER_MT',
      currency = 'USD',
      laycan_ready,
      terms = 'FIOS',
      validity_hours = 24,
      remarks,
      respondent_email,
      subject_to_recap_accepted,
    } = body;

    // 1. Validate required fields
    if (!subject_to_recap_accepted) {
      return Response.json(
        { ok: false, error: 'Debe aceptar la cláusula obligatoria Subject to Recap / Stem' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const numFreightRate = Number(freight_rate);
    if (!Number.isFinite(numFreightRate) || numFreightRate <= 0) {
      return Response.json(
        { ok: false, error: 'Tarifa de flete requerida mayor a cero' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const cleanVesselName = String(vessel_name || '').trim();
    const cleanImo = String(imo_number || '').trim();
    if (!cleanVesselName || !cleanImo) {
      return Response.json(
        { ok: false, error: 'Nombre de buque e IMO son obligatorios' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 2. Validate invite token
    const validation = await validateGuestInvite(pool, token, 'QUOTE_CARGO');
    if (!validation.ok) {
      return Response.json(
        { ok: false, error: validation.error },
        { status: validation.status, headers: CORS_HEADERS }
      );
    }

    const { invite } = validation;

    // 3. Perform atomic transaction
    const client = typeof pool.connect === 'function' ? await pool.connect() : pool;
    const isDedicatedClient = client !== pool;

    try {
      await client.query('BEGIN');

      // Atomic check & increment of guest_invites
      const updateInviteRes = await client.query(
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

      if (!updateInviteRes.rows || updateInviteRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return Response.json(
          { ok: false, error: 'Enlace inválido, agotado o caducado' },
          { status: 410, headers: CORS_HEADERS }
        );
      }

      // Fetch cargo to get route and quantity
      const cargo = await findBlindCargoAcrossTables(client, invite.expediente_id);

      const normalizedRateBasis = String(rate_basis).toUpperCase() === 'LUMPSUM' ? 'LUMPSUM' : 'PER_MT';
      const cleanRemarks = remarks ? String(remarks).trim() : '';
      const notes = `[Subject to Recap / Stem] Terms: ${terms} | Laycan: ${laycan_ready || 'Prompt'} | Validity: ${validity_hours}h | Currency: ${currency}${cleanRemarks ? ' | ' + cleanRemarks : ''}`;

      // Homogeneizar charterer_cargo_id para cargas resueltas desde open_cargoes (ej. CRG-86)
      const resolvedChartererCargoId =
        cargo?.source_table === 'open_cargoes' && cargo?.id
          ? `CRG-${cargo.id}`
          : invite.expediente_id;

      // Insert into real quotes table: broker_fixtures
      const insertRes = await client.query(
        `INSERT INTO broker_fixtures (
           broker_user_id, company_id, counterparty_name, counterparty_email,
           vessel_name, vessel_imo, load_port, discharge_port, cargo_type,
           quantity_mt, freight_rate_usd, freight_rate, rate_basis, commission_pct,
           status, is_blind_offer, notes, cargo_source, charterer_cargo_id,
           expediente_id, invite_id, created_at, updated_at
         ) VALUES (
           $1, $2, $3, $4,
           $5, $6, $7, $8, $9,
           $10, $11, $12, $13, $14,
           $15, $16, $17, $18, $19,
           $20, $21, NOW(), NOW()
         ) RETURNING id;`,
        [
          invite.created_by || 'GUEST_INVITE',
          invite.company_id || null,
          invite.company_name || 'Guest Carrier',
          respondent_email || invite.invited_email,
          cleanVesselName,
          cleanImo,
          cargo?.pol || 'TBA',
          cargo?.pod || 'TBA',
          cargo?.commodity || 'Dry Bulk',
          cargo?.tonnage || null,
          numFreightRate,
          numFreightRate,
          normalizedRateBasis,
          0,
          'FIRM_OFFER',
          true,
          notes,
          'GUEST_INVITE',
          resolvedChartererCargoId,
          invite.expediente_id,
          invite.id,
        ]
      );

      const fixtureId = insertRes.rows[0]?.id;
      const offerRef = `OFF-${fixtureId}`;

      // Calculate other active cargoes in SeaCharter
      const otherActiveCargoesCount = await countOtherActiveCargoes(client, invite.expediente_id);

      await client.query('COMMIT');

      // Asynchronous DataBridge reputation event emission (non-blocking)
      try {
        await emitReputationEvent({
          event_type: 'QUOTE_SUBMITTED',
          role: 'OWNER',
          expediente_ref: offerRef,
          email: respondent_email || invite.invited_email,
          company_name: invite.company_name,
          metadata: {
            vessel_name: cleanVesselName,
            vessel_imo: cleanImo,
            freight_rate: numFreightRate,
            rate_basis: normalizedRateBasis,
          },
        });
      } catch (repErr) {
        console.warn('[guest-quote-invite] Non-blocking reputation event error on quote submission:', repErr);
      }

      return Response.json(
        {
          ok: true,
          offer_ref: offerRef,
          other_active_cargoes_count: otherActiveCargoesCount,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (err: any) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {}
      console.error('[guest-quote-invite] Error in quote submission transaction:', err);
      return Response.json(
        { ok: false, error: 'Error procesando la cotización' },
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

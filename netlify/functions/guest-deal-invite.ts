import type { Context } from '@netlify/functions';
import crypto from 'crypto';
import { getPool } from '../../db/index.js';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(String(raw || '').trim()).digest('hex');
}

function formatSafeIsoDate(d: any): string | null {
  if (!d) return null;
  if (typeof d === 'string') {
    const trimmed = d.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
      return trimmed.slice(0, 10);
    }
  }
  try {
    const dateObj = d instanceof Date ? d : new Date(d);
    if (isNaN(dateObj.getTime())) return null;
    return dateObj.toISOString().slice(0, 10);
  } catch (_) {
    return null;
  }
}

function formatLaycanRange(from: any, to: any): string | null {
  const safeFrom = formatSafeIsoDate(from);
  const safeTo = formatSafeIsoDate(to);
  if (safeFrom && safeTo) {
    return `${safeFrom} - ${safeTo}`;
  }
  if (safeFrom) return safeFrom;
  if (safeTo) return safeTo;
  return null;
}

export default async (request: Request, _context: Context) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const pool = getPool();
  const url = new URL(request.url);

  // ---------------------------------------------------------------------------
  // GET /api/guest-deal-invite?token=...
  // ---------------------------------------------------------------------------
  if (request.method === 'GET') {
    const rawToken = url.searchParams.get('token');
    if (!rawToken || !rawToken.trim()) {
      return Response.json(
        { ok: false, error: 'Enlace inválido, agotado o caducado.' },
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const token_hash = hashToken(rawToken);

    try {
      // 1. Validate token in guest_invites with invite_type = 'DEAL_ROOM'
      const invRes = await pool.query(
        `SELECT * FROM guest_invites WHERE token_hash = $1 AND invite_type = 'DEAL_ROOM' LIMIT 1;`,
        [token_hash]
      );

      if (!invRes.rows || invRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Enlace inválido, agotado o caducado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const invite = invRes.rows[0];

      if (invite.status === 'REVOKED' || invite.status === 'EXPIRED') {
        return Response.json(
          { ok: false, error: 'Este enlace ha expirado o ha sido revocado.' },
          { status: 410, headers: CORS_HEADERS }
        );
      }

      const expiresTime = new Date(invite.expires_at).getTime();
      if (Number.isFinite(expiresTime) && expiresTime <= Date.now()) {
        return Response.json(
          { ok: false, error: 'Este enlace ha caducado.' },
          { status: 410, headers: CORS_HEADERS }
        );
      }

      // Mark OPENED if SENT (does not increment use_count)
      try {
        await pool.query(
          `UPDATE guest_invites
           SET opened_at = COALESCE(opened_at, NOW()),
               status = CASE WHEN status = 'SENT' THEN 'OPENED' ELSE status END
           WHERE id = $1;`,
          [invite.id]
        );
      } catch (markErr) {
        console.warn('[guest-deal-invite] Note updating opened_at:', markErr);
      }

      // 2. Resolve fixture from broker_fixtures
      const fixtureId = invite.expediente_id;
      const fixRes = await pool.query(
        `SELECT * FROM broker_fixtures
         WHERE id::text = $1
            OR deal_invite_id = $2
         ORDER BY id DESC LIMIT 1;`,
        [String(fixtureId), invite.id]
      );

      if (!fixRes.rows || fixRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Expediente comercial no encontrado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const fixture = fixRes.rows[0];

      // 3. Resolve linked cargo from open_cargoes or charter_dossiers
      const rawCargoRef = fixture.charterer_cargo_id || fixture.expediente_id || '';
      const cleanCargoNum = String(rawCargoRef).replace(/^CRG-/i, '').trim();
      const cargoRef = cleanCargoNum ? (cleanCargoNum.startsWith('CRG-') ? cleanCargoNum : `CRG-${cleanCargoNum}`) : `CRG-${fixture.id}`;

      let cargoData: any = {
        ref: cargoRef,
        commodity: fixture.cargo_type || 'Carga General',
        tonnage: fixture.quantity_mt != null ? Number(fixture.quantity_mt) : null,
        pol: fixture.load_port || 'POL',
        pod: fixture.discharge_port || 'POD',
        laycan: formatLaycanRange(fixture.laycan_start, fixture.laycan_end),
        terms: 'FIOST 1/1',
        load_rate: null,
        discharge_rate: null,
        created_at: fixture.created_at,
      };

      let parentInviteId: number | null = null;

      try {
        const cargoRes = await pool.query(
          `SELECT * FROM open_cargoes
           WHERE id::text = $1
              OR id::text = $2
              OR invite_id::text = $3
           ORDER BY id DESC LIMIT 1;`,
          [cleanCargoNum || '-1', rawCargoRef || '-1', String(fixture.invite_id || -1)]
        );

        if (cargoRes.rows && cargoRes.rows.length > 0) {
          const cRow = cargoRes.rows[0];
          cargoData = {
            ref: cargoRef,
            commodity: cRow.commodity || cargoData.commodity,
            tonnage: cRow.tonnage != null ? Number(cRow.tonnage) : cargoData.tonnage,
            pol: cRow.pol_name || cargoData.pol,
            pod: cRow.pod_name || cargoData.pod,
            laycan: formatLaycanRange(cRow.laycan_from, cRow.laycan_to) || cargoData.laycan,
            terms: cRow.terms || cargoData.terms,
            load_rate: cRow.load_rate != null ? Number(cRow.load_rate) : null,
            discharge_rate: cRow.discharge_rate != null ? Number(cRow.discharge_rate) : null,
            created_at: cRow.created_at || cargoData.created_at,
          };
          if (cRow.invite_id) {
            parentInviteId = cRow.invite_id;
          }
        }
      } catch (cargoErr) {
        console.warn('[guest-deal-invite] Note resolving open_cargoes:', cargoErr);
      }

      if (!parentInviteId && fixture.invite_id) {
        parentInviteId = fixture.invite_id;
      }

      // 4. Resolve parent invite (SUBMIT_CARGO) opportunities count
      let opportunities = { used: 1, max: 10, remaining: 9 };
      let parentInviteCreatedAt: string | Date = new Date(Date.now() - 3600000);
      let parentInviteRow: any = null;

      if (parentInviteId) {
        try {
          const pInvRes = await pool.query(
            `SELECT id, created_at, max_uses, use_count FROM guest_invites WHERE id = $1 AND invite_type = 'SUBMIT_CARGO' LIMIT 1;`,
            [parentInviteId]
          );
          if (pInvRes.rows && pInvRes.rows.length > 0) {
            parentInviteRow = pInvRes.rows[0];
          }
        } catch (pErr) {
          console.warn('[guest-deal-invite] Note resolving parent invite by id:', pErr);
        }
      }

      if (!parentInviteRow && invite.invited_email) {
        try {
          const fbInvRes = await pool.query(
            `SELECT id, created_at, max_uses, use_count FROM guest_invites WHERE LOWER(invited_email) = LOWER($1) AND invite_type = 'SUBMIT_CARGO' ORDER BY id DESC LIMIT 1;`,
            [invite.invited_email]
          );
          if (fbInvRes.rows && fbInvRes.rows.length > 0) {
            parentInviteRow = fbInvRes.rows[0];
          }
        } catch (fbErr) {
          console.warn('[guest-deal-invite] Note resolving parent invite by email:', fbErr);
        }
      }

      if (parentInviteRow) {
        const max = parentInviteRow.max_uses || 10;
        const used = parentInviteRow.use_count || 1;
        opportunities = {
          used,
          max,
          remaining: Math.max(0, max - used),
        };
        if (parentInviteRow.created_at) {
          parentInviteCreatedAt = parentInviteRow.created_at;
        }
      }

      // 5. Blind offer data (ZERO-LEAK: NEVER return counterparty_name, counterparty_email, vessel_name or vessel_imo)
      const offerData = {
        offer_ref: `OFF-${fixture.id}`,
        rate_usd: fixture.client_offer_rate_usd != null ? Number(fixture.client_offer_rate_usd) : (fixture.freight_rate_usd != null ? Number(fixture.freight_rate_usd) : null),
        rate_basis: fixture.rate_basis || 'PER_MT',
        terms: cargoData.terms || 'FIOST 1/1',
        validity_hours: 48,
        notes: fixture.client_offer_notes || '',
        sent_at: fixture.client_offer_sent_at || fixture.created_at,
        response_status: fixture.client_response_status || 'PENDING',
        counter_rate_usd: fixture.client_counter_rate_usd != null ? Number(fixture.client_counter_rate_usd) : null,
        counter_notes: fixture.client_counter_notes || null,
        responded_at: fixture.client_responded_at || null,
      };

      // 6. Assemble Timeline Milestones
      const timeline: any[] = [];

      // Milestone 1: Invitation Sent
      timeline.push({
        id: 'INVITE_SENT',
        step: 1,
        title: 'Invitación de Cortesía Emitida',
        description: `Invitación de cortesía con saldo de ${opportunities.max} operaciones concedida por SeaCharter Core PRO.`,
        at: parentInviteCreatedAt,
        badge: 'Iniciado',
        status: 'COMPLETED',
      });

      // Milestone 2: Cargo Submitted
      timeline.push({
        id: 'CARGO_SUBMITTED',
        step: 2,
        title: `Mandato Publicado (${cargoRef})`,
        description: `Requerimiento de transporte marítimo ${cargoData.pol} ➔ ${cargoData.pod} (${cargoData.commodity}, ${cargoData.tonnage ? Number(cargoData.tonnage).toLocaleString() + ' MT' : ''}) registrado en Bóveda Comercial.`,
        at: cargoData.created_at,
        badge: 'Publicado',
        status: 'COMPLETED',
      });

      // Milestone 3: Blind Offer Sent
      timeline.push({
        id: 'OFFER_RECEIVED',
        step: 3,
        title: 'Oferta Comercial Recibida',
        description: `El Chartering Desk ha emitido una propuesta en firme bajo protocolo de doble ciego a $${Number(offerData.rate_usd || 0).toFixed(2)} / ${offerData.rate_basis === 'LUMPSUM' ? 'Lumpsum' : 'MT'}.`,
        at: offerData.sent_at,
        badge: 'Oferta Firme',
        status: 'COMPLETED',
      });

      // Milestone 4: Client Response
      if (offerData.response_status === 'ACCEPTED_ON_SUBS') {
        timeline.push({
          id: 'CLIENT_RESPONSE',
          step: 4,
          title: 'Oferta Aceptada (Subject to Recap)',
          description: 'Ha aceptado la propuesta comercial. La operación avanza a fase Bóveda NDA y preparación de Recap contractualmente vinculante.',
          at: offerData.responded_at || new Date().toISOString(),
          badge: 'Aceptado On Subs',
          status: 'COMPLETED',
          action_result: 'ACCEPTED',
        });
      } else if (offerData.response_status === 'COUNTER_OFFER') {
        timeline.push({
          id: 'CLIENT_RESPONSE',
          step: 4,
          title: `Contraoferta Transmitida ($${Number(offerData.counter_rate_usd || 0).toFixed(2)}/MT)`,
          description: `Ha remitido una contraoferta al Chartering Desk: "${offerData.counter_notes || 'Tarifa objetivo ajustada'}". El bróker está negociando con el armador.`,
          at: offerData.responded_at || new Date().toISOString(),
          badge: 'En Negociación',
          status: 'COMPLETED',
          action_result: 'COUNTER',
        });
      } else if (offerData.response_status === 'DECLINED') {
        timeline.push({
          id: 'CLIENT_RESPONSE',
          step: 4,
          title: 'Propuesta Declinada',
          description: 'Ha declinado esta propuesta de flete. Puede solicitar nuevas cotizaciones o publicar nuevos mandatos con su saldo disponible.',
          at: offerData.responded_at || new Date().toISOString(),
          badge: 'Declinada',
          status: 'COMPLETED',
          action_result: 'DECLINED',
        });
      } else {
        timeline.push({
          id: 'CLIENT_RESPONSE',
          step: 4,
          title: 'Pendiente de Decisión del Cliente',
          description: 'Revise las condiciones comerciales y seleccione Aceptar (On Subs), Contraofertar o Declinar.',
          at: null,
          badge: 'Pendiente',
          status: 'IN_PROGRESS',
        });
      }

      // Milestone 5: NDA Unlocked / Broker Identified
      let brokerContact: any = null;
      const isNdaUnlocked = Boolean(fixture.nda_unlocked_at) || fixture.blind_status === 'broker_identified_unlocked';

      if (isNdaUnlocked) {
        let events: any[] = [];
        try {
          events = Array.isArray(fixture.timeline_events_json)
            ? fixture.timeline_events_json
            : (typeof fixture.timeline_events_json === 'string' ? JSON.parse(fixture.timeline_events_json || '[]') : []);
        } catch (_) {}

        const unlockEv = events.slice().reverse().find((e: any) => e.type === 'NDA_UNLOCKED');

        const rawCompany = unlockEv?.broker_name ? String(unlockEv.broker_name).trim() : '';
        const rawContact = unlockEv?.broker_contact_name ? String(unlockEv.broker_contact_name).trim() : '';
        const rawEmail = unlockEv?.broker_email ? String(unlockEv.broker_email).trim() : '';
        const rawPhone = unlockEv?.broker_phone ? String(unlockEv.broker_phone).trim() : '';

        if (rawCompany || rawContact || rawEmail || rawPhone) {
          brokerContact = {
            company_name: rawCompany,
            contact_name: rawContact,
            email: rawEmail,
            phone: rawPhone,
          };
        } else {
          brokerContact = null;
        }

        timeline.push({
          id: 'NDA_UNLOCKED',
          step: 5,
          title: 'Bóveda NDA Desbloqueada · Bróker Identificado',
          description: 'El Chartering Desk ha validado su aceptación On Subs y ha iniciado la fase de Recap y Nominación.',
          at: fixture.nda_unlocked_at || (unlockEv?.at || new Date().toISOString()),
          badge: 'Bóveda Abierta',
          status: 'COMPLETED',
        });
      }

      return Response.json(
        {
          ok: true,
          company_name: invite.company_name,
          client_email: invite.invited_email,
          opportunities,
          cargo: cargoData,
          offer: offerData,
          timeline,
          broker_contact: brokerContact,
          nda_unlocked: Boolean(isNdaUnlocked),
        },
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (err: any) {
      console.error('[guest-deal-invite] GET error:', err);
      return Response.json(
        { ok: false, error: err?.message || 'Error al recuperar los datos del cronograma.' },
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  // ---------------------------------------------------------------------------
  // POST /api/guest-deal-invite
  // ---------------------------------------------------------------------------
  if (request.method === 'POST') {
    let body: any = {};
    try {
      body = await request.json();
    } catch {
      return Response.json(
        { ok: false, error: 'Cuerpo de petición JSON inválido.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const { token, action, counter_rate_usd, counter_notes } = body;

    if (!token || !token.trim()) {
      return Response.json(
        { ok: false, error: 'Token de acceso obligatorio.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (!action || !['ACCEPT', 'COUNTER', 'DECLINE'].includes(action)) {
      return Response.json(
        { ok: false, error: 'Acción no válida. Se requiere ACCEPT, COUNTER o DECLINE.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const token_hash = hashToken(token);

    try {
      const invRes = await pool.query(
        `SELECT * FROM guest_invites WHERE token_hash = $1 AND invite_type = 'DEAL_ROOM' LIMIT 1;`,
        [token_hash]
      );

      if (!invRes.rows || invRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Enlace no válido o expirado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const invite = invRes.rows[0];

      if (invite.status === 'REVOKED' || invite.status === 'EXPIRED') {
        return Response.json(
          { ok: false, error: 'Este enlace ha sido revocado o ha caducado.' },
          { status: 410, headers: CORS_HEADERS }
        );
      }

      // Resolve fixture
      const fixRes = await pool.query(
        `SELECT * FROM broker_fixtures WHERE id::text = $1 OR deal_invite_id = $2 ORDER BY id DESC LIMIT 1;`,
        [String(invite.expediente_id), invite.id]
      );

      if (!fixRes.rows || fixRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Expediente comercial no encontrado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const fixture = fixRes.rows[0];

      let newStatus = fixture.status;
      let newClientResponseStatus = '';
      let newBlindStatus = fixture.blind_status;
      let numericCounterRate: number | null = null;
      let cleanCounterNotes: string | null = null;
      let eventPayload: any = null;

      if (action === 'ACCEPT') {
        // En broker_fixtures.status, usar SOLO los valores permitidos: 'ON_SUBS'
        newStatus = 'ON_SUBS';
        newClientResponseStatus = 'ACCEPTED_ON_SUBS';
        newBlindStatus = 'charterer_accepted';
        eventPayload = {
          type: 'CLIENT_ACCEPTED_ON_SUBS',
          at: new Date().toISOString(),
          client_email: invite.invited_email,
        };
      } else if (action === 'COUNTER') {
        numericCounterRate = Number(counter_rate_usd);
        if (isNaN(numericCounterRate) || numericCounterRate <= 0) {
          return Response.json(
            { ok: false, error: 'Debe especificar una tarifa de contraoferta válida mayor a 0.' },
            { status: 400, headers: CORS_HEADERS }
          );
        }
        cleanCounterNotes = String(counter_notes || '').trim();
        // En broker_fixtures.status, usar SOLO los valores permitidos: 'COUNTER'
        newStatus = 'COUNTER';
        newClientResponseStatus = 'COUNTER_OFFER';
        eventPayload = {
          type: 'CLIENT_COUNTER_OFFER',
          rate_usd: numericCounterRate,
          notes: cleanCounterNotes,
          at: new Date().toISOString(),
          client_email: invite.invited_email,
        };
      } else if (action === 'DECLINE') {
        newClientResponseStatus = 'DECLINED';
        eventPayload = {
          type: 'CLIENT_DECLINED',
          at: new Date().toISOString(),
          client_email: invite.invited_email,
        };
      }

      // Update broker_fixtures without touching or discounting the guest_invites 10 uses!
      await pool.query(
        `UPDATE broker_fixtures
         SET status = $1,
             client_response_status = $2,
             blind_status = COALESCE($3, blind_status),
             client_counter_rate_usd = COALESCE($4, client_counter_rate_usd),
             client_counter_notes = COALESCE($5, client_counter_notes),
             client_responded_at = NOW(),
             timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $6::jsonb,
             updated_at = NOW()
         WHERE id = $7;`,
        [
          newStatus,
          newClientResponseStatus,
          newBlindStatus,
          numericCounterRate,
          cleanCounterNotes,
          JSON.stringify([eventPayload]),
          fixture.id,
        ]
      );

      return Response.json(
        {
          ok: true,
          action,
          client_response_status: newClientResponseStatus,
          responded_at: new Date().toISOString(),
          counter_rate_usd: numericCounterRate,
          counter_notes: cleanCounterNotes,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (postErr: any) {
      console.error('[guest-deal-invite] POST error:', postErr);
      return Response.json(
        { ok: false, error: postErr?.message || 'Error al registrar la respuesta en el expediente.' },
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  return Response.json(
    { ok: false, error: 'Método no soportado.' },
    { status: 405, headers: CORS_HEADERS }
  );
};

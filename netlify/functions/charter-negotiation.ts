import type { Config, Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { extractOwnerSession } from './_shared/owner-auth-helper.js';
import { emitBlindAlert } from './_shared/blind-alerts-helper.js';

let dbInitialized = false;

async function ensureTables(pool: any) {
  if (dbInitialized) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS charter_negotiations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      reference_code TEXT NOT NULL,
      cargo_id TEXT,
      inquiry_id TEXT,
      status TEXT NOT NULL DEFAULT 'FIRM_OFFER',
      active_round INTEGER NOT NULL DEFAULT 1,
      current_turn_role TEXT NOT NULL DEFAULT 'BROKER',
      expires_at TIMESTAMPTZ,
      subs_expires_at TIMESTAMPTZ,
      subjects_json JSONB DEFAULT '[]'::jsonb,
      owner_user_id TEXT,
      charterer_user_id TEXT,
      broker_user_id TEXT,
      zero_leak_locked BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_charter_negotiations_cargo ON charter_negotiations(cargo_id);
    CREATE INDEX IF NOT EXISTS idx_charter_negotiations_ref ON charter_negotiations(reference_code);

    CREATE TABLE IF NOT EXISTS charter_negotiation_rounds (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      negotiation_id UUID NOT NULL REFERENCES charter_negotiations(id) ON DELETE CASCADE,
      round_number INTEGER NOT NULL,
      action_type TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      actor_label TEXT,
      freight_rate NUMERIC,
      freight_basis TEXT DEFAULT 'PMT',
      currency TEXT DEFAULT 'USD',
      demurrage_rate NUMERIC,
      laytime_terms TEXT,
      laycan_text TEXT,
      subjects_text TEXT,
      validity_minutes INTEGER,
      expires_at TIMESTAMPTZ,
      notes TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_negotiation_rounds_neg_id ON charter_negotiation_rounds(negotiation_id);
  `);
  dbInitialized = true;
}

function getCorsHeaders(req: Request) {
  const origin = req.headers.get('origin') || '';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-role, x-user-id, x-organization-id, X-Requested-With',
    Vary: 'Origin',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Credentials'] = 'true';
  } else {
    headers['Access-Control-Allow-Origin'] = '*';
  }
  return headers;
}

function maskZeroLeak(negotiation: any, rounds: any[], userRole: string) {
  if (!negotiation) return { negotiation: null, rounds: [] };
  const isCharterer = userRole === 'CHARTERER';
  const isProtectedStage = !['ON_SUBS', 'CLEAN_FIXED'].includes(negotiation.status);

  if (isCharterer && negotiation.zero_leak_locked && isProtectedStage) {
    const sanitizedRounds = rounds.map((r: any) => {
      const isOwnerActor = r.actor_role === 'OWNER';
      return {
        ...r,
        actor_label: isOwnerActor ? 'Armador Verificado' : r.actor_label,
        notes: r.notes
          ? r.notes
              .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[email protegido]')
              .replace(/\+?\d[\d -]{7,}\d/g, '[teléfono protegido]')
          : r.notes,
      };
    });

    const sanitizedNegotiation = {
      ...negotiation,
      owner_user_id: undefined,
    };

    return { negotiation: sanitizedNegotiation, rounds: sanitizedRounds };
  }

  return { negotiation, rounds };
}

export default async function handler(request: Request, context: Context) {
  const cors = getCorsHeaders(request);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  const session = await extractOwnerSession(request).catch(() => null);
  if (!session) {
    return new Response(
      JSON.stringify({ success: false, error: 'Autenticación requerida. (401 Unauthorized)' }),
      { status: 401, headers: cors }
    );
  }

  const pool = getPool();
  await ensureTables(pool);

  const url = new URL(request.url);
  const headerRole = request.headers.get('x-role')?.toUpperCase();
  const userRole = session.role === 'SUPER_ADMIN' && headerRole ? headerRole : (session.role || 'BROKER');

  if (request.method === 'GET') {
    const cargoId = url.searchParams.get('cargoId');
    const reference = url.searchParams.get('reference');
    const negotiationId = url.searchParams.get('negotiationId') || url.searchParams.get('id');

    if (!cargoId && !reference && !negotiationId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Falta parámetro de búsqueda (cargoId, reference o negotiationId).' }),
        { status: 400, headers: cors }
      );
    }

    let negQuery = 'SELECT * FROM charter_negotiations WHERE ';
    const params: any[] = [];
    if (negotiationId) {
      negQuery += 'id = $1';
      params.push(negotiationId);
    } else if (reference) {
      negQuery += 'reference_code = $1';
      params.push(reference);
    } else {
      negQuery += 'cargo_id = $1 ORDER BY created_at DESC LIMIT 1';
      params.push(cargoId);
    }

    const negRes = await pool.query(negQuery, params);
    if (negRes.rows.length === 0) {
      return new Response(
        JSON.stringify({ success: true, negotiation: null, rounds: [] }),
        { status: 200, headers: cors }
      );
    }

    let negotiation = negRes.rows[0];
    const now = Date.now();

    // Auto-expiry check
    if (
      ['FIRM_OFFER', 'COUNTER_OFFER'].includes(negotiation.status) &&
      negotiation.expires_at &&
      new Date(negotiation.expires_at).getTime() < now
    ) {
      await pool.query("UPDATE charter_negotiations SET status = 'EXPIRED', updated_at = NOW() WHERE id = $1", [
        negotiation.id,
      ]);
      negotiation.status = 'EXPIRED';
    } else if (
      negotiation.status === 'ON_SUBS' &&
      negotiation.subs_expires_at &&
      new Date(negotiation.subs_expires_at).getTime() < now
    ) {
      await pool.query("UPDATE charter_negotiations SET status = 'EXPIRED', updated_at = NOW() WHERE id = $1", [
        negotiation.id,
      ]);
      negotiation.status = 'EXPIRED';
    }

    const roundsRes = await pool.query(
      'SELECT * FROM charter_negotiation_rounds WHERE negotiation_id = $1 ORDER BY round_number ASC, created_at ASC',
      [negotiation.id]
    );

    const result = maskZeroLeak(negotiation, roundsRes.rows, userRole);
    return new Response(
      JSON.stringify({ success: true, negotiation: result.negotiation, rounds: result.rounds }),
      { status: 200, headers: cors }
    );
  }

  if (request.method === 'POST') {
    let body: any = {};
    try {
      body = await request.json();
    } catch {
      return new Response(
        JSON.stringify({ success: false, error: 'JSON payload inválido.' }),
        { status: 400, headers: cors }
      );
    }

    const action = String(body.action || '').toUpperCase();

    if (action === 'FIRM_OFFER') {
      const cargoId = body.cargoId || null;
      const inquiryId = body.inquiryId || null;
      const validityMinutes = Math.max(5, parseInt(body.validityMinutes || '60', 10));
      const expiresAt = new Date(Date.now() + validityMinutes * 60 * 1000).toISOString();
      const referenceCode = body.referenceCode || `RDM/2027-${Math.floor(1000 + Math.random() * 9000)}`;

      const actorRole = session.role === 'SUPER_ADMIN' && body.actorRole ? body.actorRole : userRole;
      const actorLabel = body.actorLabel || session.fullName || session.orgName || (actorRole === 'OWNER' ? 'Armador' : actorRole === 'CHARTERER' ? 'Fletador' : 'Mesa Bróker');
      const currentTurnRole = actorRole === 'OWNER' ? 'CHARTERER' : 'OWNER';

      let brokerUserId = null;
      let ownerUserId = body.ownerUserId || null;
      let chartererUserId = body.chartererUserId || null;

      if (actorRole === 'OWNER') {
        ownerUserId = session.userId;
      } else if (actorRole === 'CHARTERER') {
        chartererUserId = session.userId;
      } else {
        brokerUserId = session.userId;
      }

      const insertNegRes = await pool.query(
        `INSERT INTO charter_negotiations (
          reference_code, cargo_id, inquiry_id, status, active_round,
          current_turn_role, expires_at, subjects_json,
          broker_user_id, owner_user_id, charterer_user_id, zero_leak_locked
        ) VALUES ($1, $2, $3, 'FIRM_OFFER', 1, $4, $5, $6, $7, $8, $9, TRUE)
        RETURNING *`,
        [
          referenceCode,
          cargoId,
          inquiryId,
          currentTurnRole,
          expiresAt,
          JSON.stringify(body.subjects || []),
          brokerUserId,
          ownerUserId,
          chartererUserId,
        ]
      );

      const newNeg = insertNegRes.rows[0];

      const insertRoundRes = await pool.query(
        `INSERT INTO charter_negotiation_rounds (
          negotiation_id, round_number, action_type, actor_role, actor_label,
          freight_rate, freight_basis, currency, demurrage_rate,
          laytime_terms, laycan_text, subjects_text, validity_minutes, expires_at, notes
        ) VALUES ($1, 1, 'FIRM_OFFER', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        RETURNING *`,
        [
          newNeg.id,
          actorRole,
          actorLabel,
          body.freightRate ? Number(body.freightRate) : null,
          body.freightBasis || 'PMT',
          body.currency || 'USD',
          body.demurrageRate ? Number(body.demurrageRate) : null,
          body.laytimeTerms || null,
          body.laycanText || null,
          body.subjectsText || null,
          validityMinutes,
          expiresAt,
          body.notes || null,
        ]
      );

      const result = maskZeroLeak(newNeg, [insertRoundRes.rows[0]], userRole);

      await emitBlindAlert(pool, {
        targetRole: (newNeg.current_turn_role as any) || 'BROKER',
        cargoId: newNeg.cargo_id,
        referenceCode: newNeg.reference_code,
        module: 'NEGOTIATION',
        eventType: 'FIRM_OFFER',
        severity: 'INFO',
        title: `Oferta en Firme: ${newNeg.reference_code}`,
        message: `Nueva oferta en firme recibida por ${body.freightRate || 'N/A'} ${body.currency || 'USD'} / ${body.freightBasis || 'PMT'}.`,
        metadata: {
          freight_rate: body.freightRate,
          currency: body.currency || 'USD',
          freight_basis: body.freightBasis || 'PMT',
          expires_at: expiresAt,
        },
        zeroLeakMasked: true,
      });

      if (['OWNER', 'CHARTERER'].includes(actorRole) && newNeg.current_turn_role !== 'BROKER') {
        await emitBlindAlert(pool, {
          targetRole: 'BROKER',
          cargoId: newNeg.cargo_id,
          referenceCode: newNeg.reference_code,
          module: 'NEGOTIATION',
          eventType: 'FIRM_OFFER',
          severity: 'INFO',
          title: `[Supervisión] Oferta en Firme: ${newNeg.reference_code}`,
          message: `Oferta en firme registrada por ${actorRole} (${newNeg.reference_code}).`,
          metadata: {
            freight_rate: body.freightRate,
            currency: body.currency || 'USD',
            freight_basis: body.freightBasis || 'PMT',
            expires_at: expiresAt,
          },
          zeroLeakMasked: false,
        });
      }

      return new Response(
        JSON.stringify({ success: true, negotiation: result.negotiation, rounds: result.rounds }),
        { status: 201, headers: cors }
      );
    }

    // Actions that operate on an existing negotiation
    const negId = body.negotiationId || body.id;
    if (!negId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Falta negotiationId para esta acción.' }),
        { status: 400, headers: cors }
      );
    }

    const negCheck = await pool.query('SELECT * FROM charter_negotiations WHERE id = $1', [negId]);
    if (negCheck.rows.length === 0) {
      return new Response(
        JSON.stringify({ success: false, error: 'Negociación no encontrada.' }),
        { status: 404, headers: cors }
      );
    }

    let currentNeg = negCheck.rows[0];
    const now = Date.now();
    const actorRole = session.role === 'SUPER_ADMIN' && body.actorRole ? body.actorRole : userRole;

    if (action === 'COUNTER_OFFER') {
      if (!['FIRM_OFFER', 'COUNTER_OFFER'].includes(currentNeg.status)) {
        return new Response(
          JSON.stringify({ success: false, error: 'La negociación no está en estado activo de oferta.' }),
          { status: 400, headers: cors }
        );
      }
      if (currentNeg.expires_at && new Date(currentNeg.expires_at).getTime() < now) {
        await pool.query("UPDATE charter_negotiations SET status = 'EXPIRED', updated_at = NOW() WHERE id = $1", [negId]);
        return new Response(
          JSON.stringify({ success: false, error: 'La oferta vigente ha expirado.' }),
          { status: 400, headers: cors }
        );
      }

      const nextRound = (currentNeg.active_round || 1) + 1;
      const validityMinutes = Math.max(5, parseInt(body.validityMinutes || '60', 10));
      const expiresAt = new Date(Date.now() + validityMinutes * 60 * 1000).toISOString();
      const actorRole = session.role === 'SUPER_ADMIN' && body.actorRole ? body.actorRole : userRole;
      const actorLabel = body.actorLabel || session.fullName || session.orgName || (actorRole === 'OWNER' ? 'Armador' : 'Fletador');

      let nextTurn = 'BROKER';
      if (actorRole === 'OWNER') nextTurn = 'CHARTERER';
      else if (actorRole === 'CHARTERER') nextTurn = 'OWNER';
      else nextTurn = currentNeg.current_turn_role === 'OWNER' ? 'CHARTERER' : 'OWNER';

      const updateRes = await pool.query(
        `UPDATE charter_negotiations
         SET status = 'COUNTER_OFFER', active_round = $1, expires_at = $2, current_turn_role = $3, updated_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [nextRound, expiresAt, nextTurn, negId]
      );
      currentNeg = updateRes.rows[0];

      await pool.query(
        `INSERT INTO charter_negotiation_rounds (
          negotiation_id, round_number, action_type, actor_role, actor_label,
          freight_rate, freight_basis, currency, demurrage_rate,
          laytime_terms, laycan_text, subjects_text, validity_minutes, expires_at, notes
        ) VALUES ($1, $2, 'COUNTER_OFFER', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          negId,
          nextRound,
          actorRole,
          actorLabel,
          body.freightRate ? Number(body.freightRate) : null,
          body.freightBasis || 'PMT',
          body.currency || 'USD',
          body.demurrageRate ? Number(body.demurrageRate) : null,
          body.laytimeTerms || null,
          body.laycanText || null,
          body.subjectsText || null,
          validityMinutes,
          expiresAt,
          body.notes || null,
        ]
      );
    } else if (action === 'ACCEPT_ON_SUBS') {
      if (!['FIRM_OFFER', 'COUNTER_OFFER'].includes(currentNeg.status)) {
        return new Response(
          JSON.stringify({ success: false, error: 'No se puede aceptar On Subs fuera de oferta activa.' }),
          { status: 400, headers: cors }
        );
      }
      if (currentNeg.expires_at && new Date(currentNeg.expires_at).getTime() < now) {
        await pool.query("UPDATE charter_negotiations SET status = 'EXPIRED', updated_at = NOW() WHERE id = $1", [negId]);
        return new Response(
          JSON.stringify({ success: false, error: 'La oferta vigente ha expirado.' }),
          { status: 400, headers: cors }
        );
      }

      const defaultSubs = ['STEM', 'Aprobación Receptores', 'Aprobación Embarcadores', 'KYC / Vetting Limpio'];
      const subjects = Array.isArray(body.subjects) && body.subjects.length > 0 ? body.subjects : defaultSubs;
      const subsHours = Math.max(1, parseInt(body.subsHours || '24', 10));
      const subsExpiresAt = new Date(Date.now() + subsHours * 3600 * 1000).toISOString();
      const nextRound = (currentNeg.active_round || 1) + 1;
      const actorRole = session.role === 'SUPER_ADMIN' && body.actorRole ? body.actorRole : userRole;
      const actorLabel = body.actorLabel || session.fullName || session.orgName || 'Mesa Bróker';

      const updateRes = await pool.query(
        `UPDATE charter_negotiations
         SET status = 'ON_SUBS', active_round = $1, subs_expires_at = $2, subjects_json = $3, updated_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [nextRound, subsExpiresAt, JSON.stringify(subjects), negId]
      );
      currentNeg = updateRes.rows[0];

      await pool.query(
        `INSERT INTO charter_negotiation_rounds (
          negotiation_id, round_number, action_type, actor_role, actor_label,
          freight_rate, freight_basis, currency, demurrage_rate,
          laytime_terms, laycan_text, subjects_text, validity_minutes, expires_at, notes
        ) VALUES ($1, $2, 'ON_SUBS', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          negId,
          nextRound,
          actorRole,
          actorLabel,
          body.freightRate ? Number(body.freightRate) : null,
          body.freightBasis || 'PMT',
          body.currency || 'USD',
          body.demurrageRate ? Number(body.demurrageRate) : null,
          body.laytimeTerms || null,
          body.laycanText || null,
          subjects.join(', '),
          subsHours * 60,
          subsExpiresAt,
          body.notes || 'Aceptado bajo condición de subjects (On Subs).',
        ]
      );
    } else if (action === 'LIFT_SUBS') {
      if (currentNeg.status !== 'ON_SUBS') {
        return new Response(
          JSON.stringify({ success: false, error: 'Solo se pueden levantar subjects en estado ON_SUBS.' }),
          { status: 400, headers: cors }
        );
      }
      if (currentNeg.subs_expires_at && new Date(currentNeg.subs_expires_at).getTime() < now) {
        await pool.query("UPDATE charter_negotiations SET status = 'EXPIRED', updated_at = NOW() WHERE id = $1", [negId]);
        return new Response(
          JSON.stringify({ success: false, error: 'El plazo para levantar subjects ha expirado.' }),
          { status: 400, headers: cors }
        );
      }

      const nextRound = (currentNeg.active_round || 1) + 1;
      const actorRole = session.role === 'SUPER_ADMIN' && body.actorRole ? body.actorRole : userRole;
      const actorLabel = body.actorLabel || session.fullName || session.orgName || (actorRole === 'OWNER' ? 'Armador' : actorRole === 'CHARTERER' ? 'Fletador' : 'Mesa Bróker');

      // Copiar los últimos términos acordados de la ronda anterior
      const lastTermsRes = await pool.query(
        'SELECT * FROM charter_negotiation_rounds WHERE negotiation_id = $1 AND freight_rate IS NOT NULL ORDER BY round_number DESC LIMIT 1',
        [negId]
      );
      const lastTerms = lastTermsRes.rows[0] || {};

      const updateRes = await pool.query(
        `UPDATE charter_negotiations
         SET status = 'CLEAN_FIXED', active_round = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [nextRound, negId]
      );
      currentNeg = updateRes.rows[0];

      await pool.query(
        `INSERT INTO charter_negotiation_rounds (
          negotiation_id, round_number, action_type, actor_role, actor_label,
          freight_rate, freight_basis, currency, demurrage_rate,
          laytime_terms, laycan_text, subjects_text, validity_minutes, expires_at, notes
        ) VALUES ($1, $2, 'LIFT_SUBS', $3, $4, $5, $6, $7, $8, $9, $10, $11, NULL, NULL, $12)`,
        [
          negId,
          nextRound,
          actorRole,
          actorLabel,
          lastTerms.freight_rate ?? null,
          lastTerms.freight_basis ?? 'PMT',
          lastTerms.currency ?? 'USD',
          lastTerms.demurrage_rate ?? null,
          lastTerms.laytime_terms ?? null,
          lastTerms.laycan_text ?? null,
          'Subjects Levantados (Clean Fixed)',
          body.notes || 'Subjects levantados con éxito. Cierre en firme (Clean Fixed).',
        ]
      );
    } else if (action === 'DECLINE' || action === 'WITHDRAW') {
      const finalStatus = action === 'DECLINE' ? 'DECLINED' : 'WITHDRAWN';
      const nextRound = (currentNeg.active_round || 1) + 1;
      const actorRole = session.role === 'SUPER_ADMIN' && body.actorRole ? body.actorRole : userRole;
      const actorLabel = body.actorLabel || session.fullName || session.orgName || 'Mesa Bróker';

      const updateRes = await pool.query(
        `UPDATE charter_negotiations
         SET status = $1, active_round = $2, updated_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [finalStatus, nextRound, negId]
      );
      currentNeg = updateRes.rows[0];

      await pool.query(
        `INSERT INTO charter_negotiation_rounds (
          negotiation_id, round_number, action_type, actor_role, actor_label, notes
        ) VALUES ($1, $2, $3, $4, $5, $6)`,
        [negId, nextRound, finalStatus, actorRole, actorLabel, body.notes || `Negociación ${finalStatus.toLowerCase()}.`]
      );
    } else {
      return new Response(
        JSON.stringify({ success: false, error: `Acción no soportada: ${action}` }),
        { status: 400, headers: cors }
      );
    }

    // Solo COUNTER_OFFER rota el turno; en el resto, la contraparte es la opuesta a quien actúa.
    const counterpartRole =
      action === 'COUNTER_OFFER' ? currentNeg.current_turn_role :
      actorRole === 'OWNER' ? 'CHARTERER' :
      actorRole === 'CHARTERER' ? 'OWNER' : 'ALL';

    const eventSeverity =
      action === 'LIFT_SUBS' ? 'SUCCESS' :
      action === 'ACCEPT_ON_SUBS' ? 'WARNING' :
      action === 'DECLINE' || action === 'WITHDRAW' ? 'URGENT' : 'INFO';

    const eventTitle =
      action === 'COUNTER_OFFER' ? `Contraoferta: ${currentNeg.reference_code}` :
      action === 'ACCEPT_ON_SUBS' ? `Aceptado On Subs: ${currentNeg.reference_code}` :
      action === 'LIFT_SUBS' ? `Clean Fixed: ${currentNeg.reference_code}` :
      action === 'DECLINE' ? `Oferta Declinada: ${currentNeg.reference_code}` :
      `Oferta Retirada: ${currentNeg.reference_code}`;

    const eventMsg =
      action === 'COUNTER_OFFER' ? `Nueva contraoferta de ${body.freightRate || 'N/A'} ${body.currency || 'USD'}/${body.freightBasis || 'PMT'} en ronda ${currentNeg.active_round}.` :
      action === 'ACCEPT_ON_SUBS' ? `Términos aceptados bajo condición de subjects (On Subs).` :
      action === 'LIFT_SUBS' ? `Subjects levantados. Cierre en firme (Clean Fixed).` :
      action === 'DECLINE' ? `La negociación ha sido declinada.` :
      `La oferta ha sido retirada por el emisor.`;

    await emitBlindAlert(pool, {
      targetRole: counterpartRole,
      cargoId: currentNeg.cargo_id,
      referenceCode: currentNeg.reference_code,
      module: 'NEGOTIATION',
      eventType: action === 'LIFT_SUBS' ? 'CLEAN_FIXED' : action === 'ACCEPT_ON_SUBS' ? 'ON_SUBS' : action,
      severity: eventSeverity,
      title: eventTitle,
      message: eventMsg,
      metadata: {
        freight_rate: body.freightRate,
        expires_at: currentNeg.expires_at || currentNeg.subs_expires_at,
        subs_expires_at: currentNeg.subs_expires_at,
        round: currentNeg.active_round,
      },
      zeroLeakMasked: true,
    });

    if (['OWNER', 'CHARTERER'].includes(actorRole) && counterpartRole !== 'BROKER') {
      await emitBlindAlert(pool, {
        targetRole: 'BROKER',
        cargoId: currentNeg.cargo_id,
        referenceCode: currentNeg.reference_code,
        module: 'NEGOTIATION',
        eventType: action === 'LIFT_SUBS' ? 'CLEAN_FIXED' : action === 'ACCEPT_ON_SUBS' ? 'ON_SUBS' : action,
        severity: eventSeverity,
        title: `[Supervisión] ${eventTitle}`,
        message: `${eventMsg} (Emisor: ${actorRole}).`,
        metadata: {
          freight_rate: body.freightRate,
          expires_at: currentNeg.expires_at || currentNeg.subs_expires_at,
          subs_expires_at: currentNeg.subs_expires_at,
          round: currentNeg.active_round,
          actor_role: actorRole,
        },
        zeroLeakMasked: false,
      });
    }

    const roundsRes = await pool.query(
      'SELECT * FROM charter_negotiation_rounds WHERE negotiation_id = $1 ORDER BY round_number ASC, created_at ASC',
      [currentNeg.id]
    );

    const result = maskZeroLeak(currentNeg, roundsRes.rows, userRole);
    return new Response(
      JSON.stringify({ success: true, negotiation: result.negotiation, rounds: result.rounds }),
      { status: 200, headers: cors }
    );
  }

  return new Response(
    JSON.stringify({ success: false, error: 'Método no permitido.' }),
    { status: 405, headers: cors }
  );
}

export const config: Config = {
  path: [
    '/api/v1/charter-negotiation',
    '/api/v1/charter-negotiation/*',
    '/.netlify/functions/charter-negotiation',
  ],
};

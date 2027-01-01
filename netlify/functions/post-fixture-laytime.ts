import type { Config, Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { extractOwnerSession } from './_shared/owner-auth-helper.js';
import { calculateLaytimeStatement } from '../../src/utils/laytimeCalculator.mjs';

let dbInitialized = false;

async function ensureTables(pool: any) {
  if (dbInitialized) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS post_fixture_dossiers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      cargo_id TEXT,
      reference_code TEXT,
      port_side TEXT NOT NULL DEFAULT 'POL',
      port_name TEXT,
      vessel_name TEXT,
      cargo_qty_mt NUMERIC,
      rate_mt_day NUMERIC,
      allowed_hours_override NUMERIC,
      laytime_clause TEXT DEFAULT 'SSHEX',
      turn_time_hours NUMERIC DEFAULT 6,
      nor_tendered_at TIMESTAMPTZ,
      nor_accepted_at TIMESTAMPTZ,
      demurrage_rate_day NUMERIC DEFAULT 5000,
      despatch_rate_day NUMERIC DEFAULT 2500,
      once_on_demurrage BOOLEAN DEFAULT TRUE,
      status TEXT NOT NULL DEFAULT 'OPEN',
      notes TEXT,
      created_by TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_post_fixture_dossiers_cargo_port
      ON post_fixture_dossiers(cargo_id, port_side);

    CREATE INDEX IF NOT EXISTS idx_post_fixture_dossiers_cargo
      ON post_fixture_dossiers(cargo_id);

    CREATE INDEX IF NOT EXISTS idx_post_fixture_dossiers_ref
      ON post_fixture_dossiers(reference_code);

    CREATE TABLE IF NOT EXISTS post_fixture_sof_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      dossier_id UUID NOT NULL REFERENCES post_fixture_dossiers(id) ON DELETE CASCADE,
      event_type TEXT,
      label TEXT,
      start_at TIMESTAMPTZ NOT NULL,
      end_at TIMESTAMPTZ,
      count_factor NUMERIC NOT NULL DEFAULT 1,
      remarks TEXT,
      actor_role TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_post_fixture_sof_dossier
      ON post_fixture_sof_events(dossier_id);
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

async function computeDossierStatement(pool: any, dossier: any) {
  if (!dossier) return { events: [], calculation: null };
  const eventsRes = await pool.query(
    'SELECT * FROM post_fixture_sof_events WHERE dossier_id = $1 ORDER BY start_at ASC, created_at ASC',
    [dossier.id]
  );
  const events = eventsRes.rows || [];

  const calculation = calculateLaytimeStatement({
    cargoQtyMt: Number(dossier.cargo_qty_mt) || 0,
    loadDischargeRateMtDay: Number(dossier.rate_mt_day) || 0,
    allowedHoursOverride: Number(dossier.allowed_hours_override) || 0,
    turnTimeHours: dossier.turn_time_hours !== null && dossier.turn_time_hours !== undefined && dossier.turn_time_hours !== '' ? Number(dossier.turn_time_hours) : 6,
    norAcceptedAt: dossier.nor_accepted_at,
    demurrageRateDay: Number(dossier.demurrage_rate_day) || 5000,
    despatchRateDay: Number(dossier.despatch_rate_day) || 2500,
    onceOnDemurrageAlways: dossier.once_on_demurrage !== false,
    events,
  });

  return { events, calculation };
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

  const headerRole = request.headers.get('x-role')?.toUpperCase();
  const userRole = session.role === 'SUPER_ADMIN' && headerRole ? headerRole : (session.role || 'BROKER');

  const pool = getPool();
  await ensureTables(pool);

  const url = new URL(request.url);

  // --- GET Endpoint ---
  if (request.method === 'GET') {
    const cargoId = url.searchParams.get('cargoId');
    const portSide = (url.searchParams.get('portSide') || 'POL').toUpperCase();
    const dossierId = url.searchParams.get('dossierId');

    if (!cargoId && !dossierId) {
      return new Response(
        JSON.stringify({ success: false, error: 'Parámetro cargoId o dossierId requerido.' }),
        { status: 400, headers: cors }
      );
    }

    let dossierQuery = 'SELECT * FROM post_fixture_dossiers WHERE ';
    const params: any[] = [];
    if (dossierId) {
      dossierQuery += 'id = $1';
      params.push(dossierId);
    } else {
      dossierQuery += 'cargo_id = $1 AND port_side = $2';
      params.push(cargoId, portSide);
    }

    const dosRes = await pool.query(dossierQuery, params);
    if (dosRes.rows.length === 0) {
      return new Response(
        JSON.stringify({ success: true, dossier: null, events: [], calculation: null }),
        { status: 200, headers: cors }
      );
    }

    const dossier = dosRes.rows[0];
    const { events, calculation } = await computeDossierStatement(pool, dossier);

    return new Response(
      JSON.stringify({ success: true, dossier, events, calculation }),
      { status: 200, headers: cors }
    );
  }

  // --- POST Endpoint ---
  if (request.method === 'POST') {
    let body: any = {};
    try {
      body = await request.json();
    } catch {
      return new Response(
        JSON.stringify({ success: false, error: 'Cuerpo JSON inválido.' }),
        { status: 400, headers: cors }
      );
    }

    const { action } = body;

    // 1. SAVE_DOSSIER
    if (action === 'SAVE_DOSSIER') {
      const cargoId = String(body.cargo_id || '');
      const portSide = (body.port_side || 'POL').toUpperCase();

      if (!cargoId) {
        return new Response(
          JSON.stringify({ success: false, error: 'cargo_id es requerido para SAVE_DOSSIER.' }),
          { status: 400, headers: cors }
        );
      }

      const upsertQuery = `
        INSERT INTO post_fixture_dossiers (
          cargo_id, reference_code, port_side, port_name, vessel_name,
          cargo_qty_mt, rate_mt_day, allowed_hours_override, laytime_clause,
          turn_time_hours, nor_tendered_at, nor_accepted_at,
          demurrage_rate_day, despatch_rate_day, once_on_demurrage, notes,
          created_by, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9,
          $10, $11, $12,
          $13, $14, $15, $16,
          $17, NOW()
        )
        ON CONFLICT (cargo_id, port_side) DO UPDATE SET
          reference_code = COALESCE(EXCLUDED.reference_code, post_fixture_dossiers.reference_code),
          port_name = COALESCE(EXCLUDED.port_name, post_fixture_dossiers.port_name),
          vessel_name = COALESCE(EXCLUDED.vessel_name, post_fixture_dossiers.vessel_name),
          cargo_qty_mt = COALESCE(EXCLUDED.cargo_qty_mt, post_fixture_dossiers.cargo_qty_mt),
          rate_mt_day = COALESCE(EXCLUDED.rate_mt_day, post_fixture_dossiers.rate_mt_day),
          allowed_hours_override = EXCLUDED.allowed_hours_override,
          laytime_clause = COALESCE(EXCLUDED.laytime_clause, post_fixture_dossiers.laytime_clause),
          turn_time_hours = COALESCE(EXCLUDED.turn_time_hours, post_fixture_dossiers.turn_time_hours),
          nor_tendered_at = EXCLUDED.nor_tendered_at,
          nor_accepted_at = EXCLUDED.nor_accepted_at,
          demurrage_rate_day = COALESCE(EXCLUDED.demurrage_rate_day, post_fixture_dossiers.demurrage_rate_day),
          despatch_rate_day = COALESCE(EXCLUDED.despatch_rate_day, post_fixture_dossiers.despatch_rate_day),
          once_on_demurrage = COALESCE(EXCLUDED.once_on_demurrage, post_fixture_dossiers.once_on_demurrage),
          notes = COALESCE(EXCLUDED.notes, post_fixture_dossiers.notes),
          updated_at = NOW()
        RETURNING *;
      `;

      const values = [
        cargoId,
        body.reference_code || null,
        portSide,
        body.port_name || null,
        body.vessel_name || null,
        body.cargo_qty_mt !== undefined ? Number(body.cargo_qty_mt) : null,
        body.rate_mt_day !== undefined ? Number(body.rate_mt_day) : null,
        body.allowed_hours_override !== undefined ? Number(body.allowed_hours_override) : null,
        body.laytime_clause || 'SSHEX',
        body.turn_time_hours !== undefined && body.turn_time_hours !== null && body.turn_time_hours !== '' ? Number(body.turn_time_hours) : 6,
        body.nor_tendered_at ? new Date(body.nor_tendered_at).toISOString() : null,
        body.nor_accepted_at ? new Date(body.nor_accepted_at).toISOString() : null,
        body.demurrage_rate_day !== undefined ? Number(body.demurrage_rate_day) : 5000,
        body.despatch_rate_day !== undefined ? Number(body.despatch_rate_day) : 2500,
        body.once_on_demurrage !== undefined ? Boolean(body.once_on_demurrage) : true,
        body.notes || null,
        session.email || session.id || userRole,
      ];

      const savedRes = await pool.query(upsertQuery, values);
      const dossier = savedRes.rows[0];
      const { events, calculation } = await computeDossierStatement(pool, dossier);

      return new Response(
        JSON.stringify({ success: true, dossier, events, calculation }),
        { status: 200, headers: cors }
      );
    }

    // 2. ADD_SOF_EVENT
    if (action === 'ADD_SOF_EVENT') {
      const cargoId = String(body.cargo_id || '');
      const portSide = (body.port_side || 'POL').toUpperCase();
      let dossierId = body.dossier_id;

      if (!dossierId && cargoId) {
        // Ensure dossier exists
        const checkRes = await pool.query(
          'SELECT id FROM post_fixture_dossiers WHERE cargo_id = $1 AND port_side = $2',
          [cargoId, portSide]
        );
        if (checkRes.rows.length > 0) {
          dossierId = checkRes.rows[0].id;
        } else {
          const insertDos = await pool.query(
            `INSERT INTO post_fixture_dossiers (
              cargo_id, reference_code, port_side, port_name, vessel_name,
              cargo_qty_mt, rate_mt_day, status, created_by
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'OPEN', $8) RETURNING id`,
            [
              cargoId,
              body.reference_code || `PF-${Date.now().toString(36).toUpperCase()}`,
              portSide,
              body.port_name || null,
              body.vessel_name || null,
              Number(body.cargo_qty_mt) || 0,
              Number(body.rate_mt_day) || 0,
              session.email || session.id || userRole,
            ]
          );
          dossierId = insertDos.rows[0].id;
        }
      }

      if (!dossierId) {
        return new Response(
          JSON.stringify({ success: false, error: 'dossier_id o cargo_id es requerido para ADD_SOF_EVENT.' }),
          { status: 400, headers: cors }
        );
      }

      const insertEvtQuery = `
        INSERT INTO post_fixture_sof_events (
          dossier_id, event_type, label, start_at, end_at, count_factor, remarks, actor_role
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING *;
      `;

      const evtValues = [
        dossierId,
        body.event_type || 'SOF_INTERVAL',
        body.label || 'Registro SOF',
        body.start_at ? new Date(body.start_at).toISOString() : new Date().toISOString(),
        body.end_at ? new Date(body.end_at).toISOString() : (body.start_at ? new Date(body.start_at).toISOString() : new Date().toISOString()),
        body.count_factor !== undefined ? Number(body.count_factor) : 1,
        body.remarks || null,
        userRole,
      ];

      const insertedEvt = await pool.query(insertEvtQuery, evtValues);

      const dosRes = await pool.query('SELECT * FROM post_fixture_dossiers WHERE id = $1', [dossierId]);
      const dossier = dosRes.rows[0] || null;
      const { events, calculation } = await computeDossierStatement(pool, dossier);

      return new Response(
        JSON.stringify({ success: true, dossier, events, calculation, event: insertedEvt.rows[0] }),
        { status: 200, headers: cors }
      );
    }

    // 3. DELETE_SOF_EVENT
    if (action === 'DELETE_SOF_EVENT') {
      const eventId = body.eventId || body.event_id;
      let dossierId = body.dossierId || body.dossier_id;

      if (!eventId) {
        return new Response(
          JSON.stringify({ success: false, error: 'eventId es requerido para DELETE_SOF_EVENT.' }),
          { status: 400, headers: cors }
        );
      }

      if (!dossierId) {
        const findDos = await pool.query('SELECT dossier_id FROM post_fixture_sof_events WHERE id = $1', [eventId]);
        if (findDos.rows.length > 0) {
          dossierId = findDos.rows[0].dossier_id;
        }
      }

      await pool.query('DELETE FROM post_fixture_sof_events WHERE id = $1', [eventId]);

      const dosRes = dossierId
        ? await pool.query('SELECT * FROM post_fixture_dossiers WHERE id = $1', [dossierId])
        : { rows: [] };
      const dossier = dosRes.rows[0] || null;
      const { events, calculation } = await computeDossierStatement(pool, dossier);

      return new Response(
        JSON.stringify({ success: true, dossier, events, calculation }),
        { status: 200, headers: cors }
      );
    }

    // 4. SET_STATUS
    if (action === 'SET_STATUS') {
      const dossierId = body.dossierId || body.dossier_id;
      const newStatus = (body.status || 'OPEN').toUpperCase();

      if (!dossierId) {
        return new Response(
          JSON.stringify({ success: false, error: 'dossierId es requerido para SET_STATUS.' }),
          { status: 400, headers: cors }
        );
      }

      const updated = await pool.query(
        'UPDATE post_fixture_dossiers SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
        [newStatus, dossierId]
      );

      const dossier = updated.rows[0] || null;
      const { events, calculation } = await computeDossierStatement(pool, dossier);

      return new Response(
        JSON.stringify({ success: true, dossier, events, calculation, status: newStatus }),
        { status: 200, headers: cors }
      );
    }

    return new Response(
      JSON.stringify({ success: false, error: `Acción desconocida: ${action}` }),
      { status: 400, headers: cors }
    );
  }

  return new Response(
    JSON.stringify({ success: false, error: 'Método no permitido.' }),
    { status: 405, headers: cors }
  );
}

export const config: Config = {
  path: [
    '/api/v1/post-fixture-laytime',
    '/api/v1/post-fixture-laytime/*',
    '/.netlify/functions/post-fixture-laytime',
  ],
};

import type { Config, Context } from '@netlify/functions';
import crypto from 'node:crypto';
import { getPool } from '../../db/index.js';
import { authenticateOwnerRequest } from './_shared/owner-auth-helper.js';

export const config: Config = {
  path: ['/api/broker-private-orders', '/.netlify/functions/broker-private-orders'],
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, x-organization-id, x-role, x-api-key',
};

export function computeMandateSha256(cleanBase64: string): string {
  const buffer = Buffer.from(cleanBase64, 'base64');
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function sanitizePrivateOrder(row: any) {
  if (!row) return null;
  const sha256 = row.mandate_doc_sha256 || null;
  const sha256Short = sha256 ? String(sha256).slice(0, 12) : null;

  return {
    id: row.id,
    brokerUserId: row.broker_user_id,
    broker_user_id: row.broker_user_id,
    polName: row.pol_name,
    pol_name: row.pol_name,
    polCountry: row.pol_country,
    pol_country: row.pol_country,
    podName: row.pod_name,
    pod_name: row.pod_name,
    podCountry: row.pod_country,
    pod_country: row.pod_country,
    corridor: row.corridor,
    cargoProduct: row.cargo_product,
    cargo_product: row.cargo_product,
    cargoQtyMt: row.cargo_qty_mt !== null && row.cargo_qty_mt !== undefined ? Number(row.cargo_qty_mt) : null,
    cargo_qty_mt: row.cargo_qty_mt !== null && row.cargo_qty_mt !== undefined ? Number(row.cargo_qty_mt) : null,
    loadRateMtDay: row.load_rate_mt_day !== null && row.load_rate_mt_day !== undefined ? Number(row.load_rate_mt_day) : null,
    load_rate_mt_day: row.load_rate_mt_day !== null && row.load_rate_mt_day !== undefined ? Number(row.load_rate_mt_day) : null,
    dischargeRateMtDay: row.discharge_rate_mt_day !== null && row.discharge_rate_mt_day !== undefined ? Number(row.discharge_rate_mt_day) : null,
    discharge_rate_mt_day: row.discharge_rate_mt_day !== null && row.discharge_rate_mt_day !== undefined ? Number(row.discharge_rate_mt_day) : null,
    laytimePol: row.laytime_pol || 'SHINC',
    laytime_pol: row.laytime_pol || 'SHINC',
    laytimePod: row.laytime_pod || 'SHINC',
    laytime_pod: row.laytime_pod || 'SHINC',
    laydaysStartAt: row.laydays_start_at ? String(row.laydays_start_at).slice(0, 10) : '',
    laydays_start_at: row.laydays_start_at ? String(row.laydays_start_at).slice(0, 10) : '',
    cancellingAt: row.cancelling_at ? String(row.cancelling_at).slice(0, 10) : '',
    cancelling_at: row.cancelling_at ? String(row.cancelling_at).slice(0, 10) : '',
    loadingTerms: row.loading_terms || 'FIOS BSS 1/1',
    loading_terms: row.loading_terms || 'FIOS BSS 1/1',
    freightTarget: row.freight_target !== null && row.freight_target !== undefined ? Number(row.freight_target) : null,
    freight_target: row.freight_target !== null && row.freight_target !== undefined ? Number(row.freight_target) : null,
    commissionPct: row.commission_pct !== null && row.commission_pct !== undefined ? Number(row.commission_pct) : 1.25,
    commission_pct: row.commission_pct !== null && row.commission_pct !== undefined ? Number(row.commission_pct) : 1.25,
    chartererName: row.charterer_name || '',
    charterer_name: row.charterer_name || '',
    status: row.status || 'OPEN',
    order_status: row.status || 'OPEN',
    notes: row.notes || '',
    mandateType: row.mandate_type || 'EXCLUSIVE_MANDATE',
    mandate_type: row.mandate_type || 'EXCLUSIVE_MANDATE',
    mandateDocSha256: sha256,
    mandate_doc_sha256: sha256,
    mandateDocSha256Short: sha256Short,
    mandate_doc_sha256_short: sha256Short,
    mandateStatus: row.mandate_status || (sha256 ? 'CUSTODIED_ZERO_LEAK' : 'UNATTACHED'),
    mandate_status: row.mandate_status || (sha256 ? 'CUSTODIED_ZERO_LEAK' : 'UNATTACHED'),
    mandateDocFilename: row.mandate_doc_name || null,
    mandate_doc_filename: row.mandate_doc_name || null,
    mandateDocSize: row.mandate_doc_size !== null && row.mandate_doc_size !== undefined ? Number(row.mandate_doc_size) : null,
    mandate_doc_size: row.mandate_doc_size !== null && row.mandate_doc_size !== undefined ? Number(row.mandate_doc_size) : null,
    createdAt: row.created_at,
    created_at: row.created_at,
    updatedAt: row.updated_at,
    updated_at: row.updated_at,
  };
}

export default async (request: Request, context: Context) => {
  // CORS Preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: CORS_HEADERS,
    });
  }

  const pool = getPool();
  const url = new URL(request.url);

  // Ensure table columns exist
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "broker_private_orders" (
      "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "broker_user_id" text,
      "pol_name" text,
      "pol_country" character(2),
      "pod_name" text,
      "pod_country" character(2),
      "corridor" text,
      "cargo_product" text,
      "cargo_qty_mt" numeric,
      "load_rate_mt_day" numeric,
      "discharge_rate_mt_day" numeric,
      "laytime_pol" text,
      "laytime_pod" text,
      "laydays_start_at" date,
      "cancelling_at" date,
      "loading_terms" text,
      "freight_target" numeric,
      "commission_pct" numeric,
      "charterer_name" text,
      "notes" text,
      "status" text,
      "mandate_type" text,
      "mandate_doc_sha256" text,
      "mandate_status" text,
      "mandate_doc_data" text,
      "mandate_doc_mime" text,
      "mandate_doc_name" text,
      "mandate_doc_size" integer,
      "created_at" timestamp with time zone DEFAULT now(),
      "updated_at" timestamp with time zone DEFAULT now()
    );
    ALTER TABLE broker_private_orders ADD COLUMN IF NOT EXISTS mandate_type text;
    ALTER TABLE broker_private_orders ADD COLUMN IF NOT EXISTS mandate_doc_sha256 text;
    ALTER TABLE broker_private_orders ADD COLUMN IF NOT EXISTS mandate_status text;
    ALTER TABLE broker_private_orders ADD COLUMN IF NOT EXISTS mandate_doc_data text;
    ALTER TABLE broker_private_orders ADD COLUMN IF NOT EXISTS mandate_doc_mime text;
    ALTER TABLE broker_private_orders ADD COLUMN IF NOT EXISTS mandate_doc_name text;
    ALTER TABLE broker_private_orders ADD COLUMN IF NOT EXISTS mandate_doc_size integer;
  `).catch(() => {});

  // Resolver sesión autenticada o exigir brokerUserId obligatorio
  const auth = await authenticateOwnerRequest(request).catch(() => ({ session: null }));
  const session = auth?.session;
  const isSuperAdmin = session?.role === 'SUPER_ADMIN' || session?.role === 'ADMIN';

  const queryUserId = url.searchParams.get('brokerUserId') ||
    url.searchParams.get('broker_user_id') ||
    request.headers.get('x-user-id') ||
    null;

  const effectiveBrokerUserId = session?.userId || queryUserId;

  if (!effectiveBrokerUserId && !isSuperAdmin) {
    return Response.json({
      success: false,
      error: 'Autenticación requerida: debe proporcionar una sesión válida o brokerUserId (HTTP 401 Unauthorized).'
    }, { status: 401, headers: CORS_HEADERS });
  }

  try {
    // ------------------------------------------------------------------------
    // GET /api/broker-private-orders -> List broker's private orders
    // ------------------------------------------------------------------------
    if (request.method === 'GET') {
      const query = isSuperAdmin && !queryUserId
        ? 'SELECT * FROM broker_private_orders ORDER BY created_at DESC LIMIT 100;'
        : 'SELECT * FROM broker_private_orders WHERE broker_user_id = $1 ORDER BY created_at DESC;';
      const params = isSuperAdmin && !queryUserId ? [] : [effectiveBrokerUserId];

      const res = await pool.query(query, params);
      const orders = res.rows.map(sanitizePrivateOrder);

      return Response.json({
        success: true,
        orders,
      }, {
        headers: CORS_HEADERS,
      });
    }

    // ------------------------------------------------------------------------
    // POST /api/broker-private-orders -> Create private order with SHA-256 custody
    // ------------------------------------------------------------------------
    if (request.method === 'POST') {
      let body: any = {};
      try {
        body = await request.json();
      } catch {
        return Response.json({ success: false, error: 'JSON inválido' }, { status: 400, headers: CORS_HEADERS });
      }

      // SEGURIDAD: Ignorar booleanos de confianza inyectados por el cliente
      delete body.isVerified;
      delete body.is_verified;
      delete body.hasMandate;
      delete body.has_mandate;
      delete body.brokerLicenseVerified;
      delete body.broker_license_verified;
      delete body.mandateVerificationState;
      delete body.mandate_verification_state;

      const orderBrokerUserId = isSuperAdmin && (body.broker_user_id || body.brokerUserId)
        ? (body.broker_user_id || body.brokerUserId)
        : (body.broker_user_id || body.brokerUserId || effectiveBrokerUserId);

      if (!orderBrokerUserId) {
        return Response.json({
          success: false,
          error: 'brokerUserId obligatorio para registrar la orden privada.'
        }, { status: 400, headers: CORS_HEADERS });
      }

      const polName = String(body.pol_name || body.polName || '').trim();
      const podName = String(body.pod_name || body.podName || '').trim();
      const polCountry = String(body.pol_country || body.polCountry || '').trim().slice(0, 2).toUpperCase() || null;
      const podCountry = String(body.pod_country || body.podCountry || '').trim().slice(0, 2).toUpperCase() || null;
      const corridor = String(body.corridor || 'MED').trim();
      const cargoProduct = String(body.cargo_product || body.cargoProduct || '').trim();
      const cargoQtyMt = body.cargo_qty_mt != null && body.cargo_qty_mt !== '' ? Number(body.cargo_qty_mt) : (body.cargoQtyMt != null && body.cargoQtyMt !== '' ? Number(body.cargoQtyMt) : null);
      const loadRateMtDay = body.load_rate_mt_day != null && body.load_rate_mt_day !== '' ? Number(body.load_rate_mt_day) : (body.loadRateMtDay != null && body.loadRateMtDay !== '' ? Number(body.loadRateMtDay) : null);
      const dischargeRateMtDay = body.discharge_rate_mt_day != null && body.discharge_rate_mt_day !== '' ? Number(body.discharge_rate_mt_day) : (body.dischargeRateMtDay != null && body.dischargeRateMtDay !== '' ? Number(body.dischargeRateMtDay) : null);
      const laytimePol = String(body.laytime_pol || body.laytimePol || 'SHINC').trim().toUpperCase();
      const laytimePod = String(body.laytime_pod || body.laytimePod || 'SHINC').trim().toUpperCase();
      const laydaysStartAt = body.laydays_start_at || body.laydaysStartAt || null;
      const cancellingAt = body.cancelling_at || body.cancellingAt || null;
      const loadingTerms = String(body.loading_terms || body.loadingTerms || 'FIOS BSS 1/1').trim();
      const freightTarget = body.freight_target != null && body.freight_target !== '' ? Number(body.freight_target) : (body.freightTarget != null && body.freightTarget !== '' ? Number(body.freightTarget) : null);
      const commissionPct = body.commission_pct != null && body.commission_pct !== '' ? Number(body.commission_pct) : (body.commissionPct != null && body.commissionPct !== '' ? Number(body.commissionPct) : 1.25);
      const chartererName = String(body.charterer_name || body.chartererName || '').trim();
      const status = String(body.status || body.order_status || 'OPEN').trim().toUpperCase();
      const notes = String(body.notes || '').trim();

      // Mandate validation & SHA-256 custody calculation
      const validTypes = ['EXCLUSIVE_MANDATE', 'DIRECT_ORDER', 'MARKET_INQUIRY'];
      const rawMandateType = String(body.mandate_type || body.mandateType || 'EXCLUSIVE_MANDATE').trim().toUpperCase();
      const mandateType = validTypes.includes(rawMandateType) ? rawMandateType : 'EXCLUSIVE_MANDATE';

      const rawDocBase64 = String(body.mandate_doc_base64 || body.mandateDocBase64 || '').trim();
      const docFilename = String(body.mandate_doc_filename || body.mandateDocFilename || '').trim();

      let mandateDocSha256: string | null = null;
      let mandateStatus = 'UNATTACHED';
      let mandateDocData: string | null = null;
      let mandateDocName: string | null = null;
      let mandateDocMime = 'application/pdf';
      let mandateDocSize: number | null = null;

      if (rawDocBase64) {
        // Validate format: accept pdf, png, jpg, jpeg
        const isAllowedName = /\.(pdf|png|jpe?g)$/i.test(docFilename);
        const isAllowedMime = /^data:(application\/pdf|image\/(png|jpe?g));base64,/i.test(rawDocBase64);
        if (!isAllowedName && !isAllowedMime && docFilename) {
          return Response.json({
            success: false,
            error: 'Formato no permitido. Solo se aceptan archivos .pdf, .png, .jpg, .jpeg'
          }, { status: 400, headers: CORS_HEADERS });
        }

        const mimeMatch = rawDocBase64.match(/^data:([^;]+);base64,/i);
        if (mimeMatch) {
          mandateDocMime = mimeMatch[1];
        } else if (/\.png$/i.test(docFilename)) {
          mandateDocMime = 'image/png';
        } else if (/\.jpe?g$/i.test(docFilename)) {
          mandateDocMime = 'image/jpeg';
        }

        const cleanBase64 = rawDocBase64.replace(/^data:[^;]+;base64,/, '').trim();
        const buffer = Buffer.from(cleanBase64, 'base64');
        mandateDocSize = buffer.length;

        // Validate size (max 5 MB)
        if (mandateDocSize > 5 * 1024 * 1024) {
          return Response.json({
            success: false,
            error: 'El archivo excede el tamaño máximo permitido de 5 MB'
          }, { status: 400, headers: CORS_HEADERS });
        }

        // Real SHA-256 calculation 100% server-side
        mandateDocSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
        mandateStatus = 'CUSTODIED_ZERO_LEAK';
        mandateDocData = rawDocBase64;
        mandateDocName = docFilename || `mandato_${mandateDocSha256.slice(0, 8)}.pdf`;
      }

      const insertRes = await pool.query(`
        INSERT INTO broker_private_orders (
          broker_user_id, pol_name, pol_country, pod_name, pod_country,
          corridor, cargo_product, cargo_qty_mt, load_rate_mt_day, discharge_rate_mt_day,
          laytime_pol, laytime_pod, laydays_start_at, cancelling_at, loading_terms,
          freight_target, commission_pct, charterer_name, notes, status,
          mandate_type, mandate_doc_sha256, mandate_status,
          mandate_doc_data, mandate_doc_name, mandate_doc_mime, mandate_doc_size
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9, $10,
          $11, $12, $13, $14, $15,
          $16, $17, $18, $19, $20,
          $21, $22, $23,
          $24, $25, $26, $27
        ) RETURNING *;
      `, [
        orderBrokerUserId, polName, polCountry, podName, podCountry,
        corridor, cargoProduct, cargoQtyMt, loadRateMtDay, dischargeRateMtDay,
        laytimePol, laytimePod, laydaysStartAt, cancellingAt, loadingTerms,
        freightTarget, commissionPct, chartererName, notes, status,
        mandateType, mandateDocSha256, mandateStatus,
        mandateDocData, mandateDocName, mandateDocMime, mandateDocSize
      ]);

      const created = sanitizePrivateOrder(insertRes.rows[0]);
      return Response.json({
        success: true,
        order: created,
        id: created?.id,
      }, {
        status: 201,
        headers: CORS_HEADERS,
      });
    }

    // ------------------------------------------------------------------------
    // PATCH /api/broker-private-orders -> Update private order with IDOR protection
    // ------------------------------------------------------------------------
    if (request.method === 'PATCH') {
      let body: any = {};
      try {
        body = await request.json();
      } catch {
        return Response.json({ success: false, error: 'JSON inválido' }, { status: 400, headers: CORS_HEADERS });
      }

      // SEGURIDAD: Ignorar booleanos de confianza inyectados por el cliente
      delete body.isVerified;
      delete body.is_verified;
      delete body.hasMandate;
      delete body.has_mandate;
      delete body.brokerLicenseVerified;
      delete body.broker_license_verified;
      delete body.mandateVerificationState;
      delete body.mandate_verification_state;

      const orderId = body.id || url.searchParams.get('id');
      if (!orderId) {
        return Response.json({ success: false, error: 'ID de orden requerido' }, { status: 400, headers: CORS_HEADERS });
      }

      const existingRes = await pool.query('SELECT * FROM broker_private_orders WHERE id = $1;', [orderId]);
      if (existingRes.rows.length === 0) {
        return Response.json({ success: false, error: 'Orden privada no encontrada' }, { status: 404, headers: CORS_HEADERS });
      }
      const existing = existingRes.rows[0];

      // Verificación estricta de propiedad contra IDOR
      if (!isSuperAdmin && String(existing.broker_user_id || '') !== String(effectiveBrokerUserId || '')) {
        return Response.json({
          success: false,
          error: 'Acceso denegado: No tiene permisos sobre órdenes privadas de otro bróker (HTTP 403 Forbidden).'
        }, { status: 403, headers: CORS_HEADERS });
      }

      const polName = body.pol_name !== undefined ? String(body.pol_name || body.polName || '').trim() : existing.pol_name;
      const podName = body.pod_name !== undefined ? String(body.pod_name || body.podName || '').trim() : existing.pod_name;
      const polCountry = body.pol_country !== undefined || body.polCountry !== undefined
        ? String(body.pol_country || body.polCountry || '').trim().slice(0, 2).toUpperCase() || null
        : existing.pol_country;
      const podCountry = body.pod_country !== undefined || body.podCountry !== undefined
        ? String(body.pod_country || body.podCountry || '').trim().slice(0, 2).toUpperCase() || null
        : existing.pod_country;
      const corridor = body.corridor !== undefined ? String(body.corridor).trim() : existing.corridor;
      const cargoProduct = body.cargo_product !== undefined || body.cargoProduct !== undefined
        ? String(body.cargo_product || body.cargoProduct || '').trim()
        : existing.cargo_product;
      const cargoQtyMt = body.cargo_qty_mt !== undefined || body.cargoQtyMt !== undefined
        ? (body.cargo_qty_mt != null && body.cargo_qty_mt !== '' ? Number(body.cargo_qty_mt) : (body.cargoQtyMt != null && body.cargoQtyMt !== '' ? Number(body.cargoQtyMt) : null))
        : existing.cargo_qty_mt;
      const loadRateMtDay = body.load_rate_mt_day !== undefined || body.loadRateMtDay !== undefined
        ? (body.load_rate_mt_day != null && body.load_rate_mt_day !== '' ? Number(body.load_rate_mt_day) : (body.loadRateMtDay != null && body.loadRateMtDay !== '' ? Number(body.loadRateMtDay) : null))
        : existing.load_rate_mt_day;
      const dischargeRateMtDay = body.discharge_rate_mt_day !== undefined || body.dischargeRateMtDay !== undefined
        ? (body.discharge_rate_mt_day != null && body.discharge_rate_mt_day !== '' ? Number(body.discharge_rate_mt_day) : (body.dischargeRateMtDay != null && body.dischargeRateMtDay !== '' ? Number(body.dischargeRateMtDay) : null))
        : existing.discharge_rate_mt_day;
      const laytimePol = body.laytime_pol !== undefined || body.laytimePol !== undefined
        ? String(body.laytime_pol || body.laytimePol || 'SHINC').trim().toUpperCase()
        : existing.laytime_pol;
      const laytimePod = body.laytime_pod !== undefined || body.laytimePod !== undefined
        ? String(body.laytime_pod || body.laytimePod || 'SHINC').trim().toUpperCase()
        : existing.laytime_pod;
      const laydaysStartAt = body.laydays_start_at !== undefined || body.laydaysStartAt !== undefined
        ? (body.laydays_start_at || body.laydaysStartAt || null)
        : existing.laydays_start_at;
      const cancellingAt = body.cancelling_at !== undefined || body.cancellingAt !== undefined
        ? (body.cancelling_at || body.cancellingAt || null)
        : existing.cancelling_at;
      const loadingTerms = body.loading_terms !== undefined || body.loadingTerms !== undefined
        ? String(body.loading_terms || body.loadingTerms || 'FIOS BSS 1/1').trim()
        : existing.loading_terms;
      const freightTarget = body.freight_target !== undefined || body.freightTarget !== undefined
        ? (body.freight_target != null && body.freight_target !== '' ? Number(body.freight_target) : (body.freightTarget != null && body.freightTarget !== '' ? Number(body.freightTarget) : null))
        : existing.freight_target;
      const commissionPct = body.commission_pct !== undefined || body.commissionPct !== undefined
        ? (body.commission_pct != null && body.commission_pct !== '' ? Number(body.commission_pct) : (body.commissionPct != null && body.commissionPct !== '' ? Number(body.commissionPct) : 1.25))
        : existing.commission_pct;
      const chartererName = body.charterer_name !== undefined || body.chartererName !== undefined
        ? String(body.charterer_name || body.chartererName || '').trim()
        : existing.charterer_name;
      const status = body.status !== undefined || body.order_status !== undefined
        ? String(body.status || body.order_status || 'OPEN').trim().toUpperCase()
        : existing.status;
      const notes = body.notes !== undefined ? String(body.notes || '').trim() : existing.notes;

      // Mandate
      const validTypes = ['EXCLUSIVE_MANDATE', 'DIRECT_ORDER', 'MARKET_INQUIRY'];
      const rawMandateType = String(body.mandate_type || body.mandateType || existing.mandate_type || 'EXCLUSIVE_MANDATE').trim().toUpperCase();
      const mandateType = validTypes.includes(rawMandateType) ? rawMandateType : 'EXCLUSIVE_MANDATE';

      const rawDocBase64 = body.mandate_doc_base64 !== undefined || body.mandateDocBase64 !== undefined
        ? String(body.mandate_doc_base64 || body.mandateDocBase64 || '').trim()
        : null;
      const docFilename = String(body.mandate_doc_filename || body.mandateDocFilename || existing.mandate_doc_name || '').trim();

      let mandateDocSha256 = existing.mandate_doc_sha256;
      let mandateStatus = existing.mandate_status || (existing.mandate_doc_sha256 ? 'CUSTODIED_ZERO_LEAK' : 'UNATTACHED');
      let mandateDocData = existing.mandate_doc_data;
      let mandateDocName = existing.mandate_doc_name;
      let mandateDocMime = existing.mandate_doc_mime || 'application/pdf';
      let mandateDocSize = existing.mandate_doc_size;

      if (rawDocBase64 !== null) {
        if (rawDocBase64 === '') {
          // Cleared document
          mandateDocSha256 = null;
          mandateStatus = 'UNATTACHED';
          mandateDocData = null;
          mandateDocName = null;
          mandateDocSize = null;
        } else {
          const isAllowedName = /\.(pdf|png|jpe?g)$/i.test(docFilename);
          const isAllowedMime = /^data:(application\/pdf|image\/(png|jpe?g));base64,/i.test(rawDocBase64);
          if (!isAllowedName && !isAllowedMime && docFilename) {
            return Response.json({
              success: false,
              error: 'Formato no permitido. Solo se aceptan archivos .pdf, .png, .jpg, .jpeg'
            }, { status: 400, headers: CORS_HEADERS });
          }

          const cleanBase64 = rawDocBase64.replace(/^data:[^;]+;base64,/, '').trim();
          const buffer = Buffer.from(cleanBase64, 'base64');
          mandateDocSize = buffer.length;

          if (mandateDocSize > 5 * 1024 * 1024) {
            return Response.json({
              success: false,
              error: 'El archivo excede el tamaño máximo permitido de 5 MB'
            }, { status: 400, headers: CORS_HEADERS });
          }

          mandateDocSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
          mandateStatus = 'CUSTODIED_ZERO_LEAK';
          mandateDocData = rawDocBase64;
          mandateDocName = docFilename || `mandato_${mandateDocSha256.slice(0, 8)}.pdf`;
        }
      }

      const updateRes = await pool.query(`
        UPDATE broker_private_orders
        SET
          pol_name = $1, pol_country = $2, pod_name = $3, pod_country = $4,
          corridor = $5, cargo_product = $6, cargo_qty_mt = $7, load_rate_mt_day = $8, discharge_rate_mt_day = $9,
          laytime_pol = $10, laytime_pod = $11, laydays_start_at = $12, cancelling_at = $13, loading_terms = $14,
          freight_target = $15, commission_pct = $16, charterer_name = $17, notes = $18, status = $19,
          mandate_type = $20, mandate_doc_sha256 = $21, mandate_status = $22,
          mandate_doc_data = $23, mandate_doc_name = $24, mandate_doc_mime = $25, mandate_doc_size = $26,
          updated_at = NOW()
        WHERE id = $27
        RETURNING *;
      `, [
        polName, polCountry, podName, podCountry,
        corridor, cargoProduct, cargoQtyMt, loadRateMtDay, dischargeRateMtDay,
        laytimePol, laytimePod, laydaysStartAt, cancellingAt, loadingTerms,
        freightTarget, commissionPct, chartererName, notes, status,
        mandateType, mandateDocSha256, mandateStatus,
        mandateDocData, mandateDocName, mandateDocMime, mandateDocSize,
        orderId
      ]);

      const updated = sanitizePrivateOrder(updateRes.rows[0]);
      return Response.json({
        success: true,
        order: updated,
      }, {
        headers: CORS_HEADERS,
      });
    }

    // ------------------------------------------------------------------------
    // DELETE /api/broker-private-orders -> Delete private order with IDOR protection
    // ------------------------------------------------------------------------
    if (request.method === 'DELETE') {
      let body: any = {};
      try {
        body = await request.json();
      } catch (_) {}

      const orderId = url.searchParams.get('orderId') || url.searchParams.get('id') || body?.id;
      if (!orderId) {
        return Response.json({ success: false, error: 'ID de orden requerido' }, { status: 400, headers: CORS_HEADERS });
      }

      const existingRes = await pool.query('SELECT * FROM broker_private_orders WHERE id = $1;', [orderId]);
      if (existingRes.rows.length === 0) {
        return Response.json({ success: false, error: 'Orden privada no encontrada' }, { status: 404, headers: CORS_HEADERS });
      }
      const existing = existingRes.rows[0];

      // Verificación estricta de propiedad contra IDOR
      if (!isSuperAdmin && String(existing.broker_user_id || '') !== String(effectiveBrokerUserId || '')) {
        return Response.json({
          success: false,
          error: 'Acceso denegado: No tiene permisos sobre órdenes privadas de otro bróker (HTTP 403 Forbidden).'
        }, { status: 403, headers: CORS_HEADERS });
      }

      await pool.query('DELETE FROM broker_private_orders WHERE id = $1;', [orderId]);
      return Response.json({
        success: true,
        id: orderId,
      }, {
        headers: CORS_HEADERS,
      });
    }

    return Response.json({ success: false, error: 'Método no permitido' }, { status: 405, headers: CORS_HEADERS });
  } catch (err: any) {
    console.error('[broker-private-orders] Error:', err);
    return Response.json({
      success: false,
      error: err?.message || 'Error interno del servidor',
    }, {
      status: 500,
      headers: CORS_HEADERS,
    });
  }
};

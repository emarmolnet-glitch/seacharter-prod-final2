import type { Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { authenticateOwnerRequest, checkTenantAccess } from './_shared/owner-auth-helper.js';

export default async (request: Request, context: Context) => {
  // CORS Preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, x-organization-id, x-role',
      },
    });
  }

  const auth = await authenticateOwnerRequest(request);
  if (!auth.session) {
    return Response.json({ success: false, error: auth.error }, { status: auth.status });
  }

  const session = auth.session;
  const pool = getPool();
  const url = new URL(request.url);

  // Extract ID if path is /api/v1/owner/positions/:id
  const pathParts = url.pathname.split('/').filter(Boolean);
  const posIndex = pathParts.indexOf('positions');
  const pathId = posIndex >= 0 && pathParts.length > posIndex + 1 ? pathParts[posIndex + 1] : null;
  const positionId = (context?.params as any)?.id || pathId;

  try {
    // ------------------------------------------------------------------------
    // POST /api/v1/owner/positions -> Create new vessel position
    // ------------------------------------------------------------------------
    if (request.method === 'POST') {
      let body: any = {};
      try {
        body = await request.json();
      } catch {
        return Response.json({ success: false, error: 'Cuerpo de solicitud JSON no válido (HTTP 400)' }, { status: 400 });
      }

      const imoNumber = String(body.imo_number || body.imoNumber || '').trim();
      const openPort = String(body.open_port || body.openPort || '').trim();
      const openDate = String(body.open_date || body.openDate || '').trim();
      const commercialStatus = String(body.commercial_status || body.commercialStatus || 'OPEN').trim().toUpperCase();
      let publicZoneLabel = String(body.public_zone_label || body.publicZoneLabel || '').trim();
      let dwtRangeLabel = String(body.dwt_range_label || body.dwtRangeLabel || '').trim();
      const notes = String(body.notes || '').trim();
      const isPublicAnonymized = body.is_public_anonymized !== undefined ? Boolean(body.is_public_anonymized) : true;

      if (!imoNumber || !/^\d{6,8}$/.test(imoNumber)) {
        return Response.json({ success: false, error: 'El número IMO es obligatorio y debe contener entre 6 y 8 dígitos.' }, { status: 400 });
      }

      if (!openPort) {
        return Response.json({ success: false, error: 'El puerto de apertura (open_port) es obligatorio.' }, { status: 400 });
      }

      if (!openDate || !/^\d{4}-\d{2}-\d{2}/.test(openDate)) {
        return Response.json({ success: false, error: 'La fecha de apertura (open_date) debe tener formato válido YYYY-MM-DD.' }, { status: 400 });
      }

      const validStatuses = ['OPEN', 'ON_SUBS', 'FIXED', 'IN_PORT', 'UNCONFIRMED'];
      if (!validStatuses.includes(commercialStatus)) {
        return Response.json({
          success: false,
          error: `Estado comercial no válido: ${commercialStatus}. Valores permitidos: ${validStatuses.join(', ')}`
        }, { status: 400 });
      }

      // Determine organizationId: strict multi-tenant enforcement
      let targetOrgId = session.organizationId;
      if (session.role === 'SUPER_ADMIN' && body.organization_id) {
        targetOrgId = body.organization_id;
      }

      // Auto-lookup DWT and vessel details if DWT range or public zone is not provided
      if (!dwtRangeLabel || !publicZoneLabel) {
        const vmRes = await pool.query(
          'SELECT dwt, vessel_type, vessel_name FROM vessels_master WHERE imo_number = $1 LIMIT 1;',
          [parseInt(imoNumber, 10)]
        );
        const vm = vmRes.rows[0];
        if (vm) {
          if (!dwtRangeLabel && vm.dwt) {
            const k = Math.round(vm.dwt / 1000);
            dwtRangeLabel = `${k - 2}k-${k + 2}k MT ${vm.vessel_type || 'Bulker'}`;
          }
          if (!publicZoneLabel) {
            publicZoneLabel = `${openPort} / Zona Fletamento`;
          }
        }
      }

      const insertRes = await pool.query(`
        INSERT INTO owner_vessel_positions (
          organization_id,
          imo_number,
          open_port,
          open_date,
          public_zone_label,
          dwt_range_label,
          commercial_status,
          is_public_anonymized,
          notes,
          updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
        RETURNING *;
      `, [
        targetOrgId,
        imoNumber,
        openPort,
        openDate.slice(0, 10),
        publicZoneLabel || null,
        dwtRangeLabel || null,
        commercialStatus,
        isPublicAnonymized,
        notes || null,
      ]);

      const newPosition = insertRes.rows[0];

      return Response.json({
        success: true,
        message: 'Posición de buque dada de alta satisfactoriamente en la flota del armador.',
        position: newPosition,
      }, {
        status: 201,
        headers: { 'Access-Control-Allow-Origin': '*' }
      });
    }

    // ------------------------------------------------------------------------
    // PATCH /api/v1/owner/positions/:id -> Edit position fields
    // ------------------------------------------------------------------------
    if (request.method === 'PATCH') {
      if (!positionId) {
        return Response.json({ success: false, error: 'Debe especificar el ID de la posición a modificar.' }, { status: 400 });
      }

      // Check existing position
      const existingRes = await pool.query(
        'SELECT * FROM owner_vessel_positions WHERE id = $1;',
        [positionId]
      );

      if (existingRes.rows.length === 0) {
        return Response.json({ success: false, error: 'Posición no encontrada (HTTP 404)' }, { status: 404 });
      }

      const existing = existingRes.rows[0];

      // Multi-tenant check: block cross-organization access (403)
      if (!checkTenantAccess(session, existing.organization_id)) {
        return Response.json({
          success: false,
          error: 'Acceso denegado: No tiene permisos para modificar posiciones de otra organización (HTTP 403 Forbidden).'
        }, { status: 403 });
      }

      let body: any = {};
      try {
        body = await request.json();
      } catch {
        return Response.json({ success: false, error: 'Cuerpo de solicitud JSON no válido (HTTP 400)' }, { status: 400 });
      }

      const openPort = body.open_port !== undefined ? String(body.open_port).trim() : existing.open_port;
      const openDate = body.open_date !== undefined ? String(body.open_date).trim().slice(0, 10) : existing.open_date;
      const commercialStatus = body.commercial_status !== undefined
        ? String(body.commercial_status).trim().toUpperCase()
        : existing.commercial_status;
      const publicZoneLabel = body.public_zone_label !== undefined ? String(body.public_zone_label).trim() : existing.public_zone_label;
      const dwtRangeLabel = body.dwt_range_label !== undefined ? String(body.dwt_range_label).trim() : existing.dwt_range_label;
      let notes = body.notes !== undefined ? String(body.notes).trim() : existing.notes;
      const isPublicAnonymized = body.is_public_anonymized !== undefined ? Boolean(body.is_public_anonymized) : existing.is_public_anonymized;

      const validStatuses = ['OPEN', 'ON_SUBS', 'FIXED', 'IN_PORT', 'UNCONFIRMED'];
      if (commercialStatus && !validStatuses.includes(commercialStatus)) {
        return Response.json({
          success: false,
          error: `Estado comercial no válido: ${commercialStatus}. Valores permitidos: ${validStatuses.join(', ')}`
        }, { status: 400 });
      }

      // Limpiar nota de auto-vinculación si se confirma puerto abierto real
      if (commercialStatus === 'OPEN' && openPort && !/^(En Tr[aá]nsito \/ Open|TBN)$/i.test(openPort)) {
        if (notes && /vinculada autom[aá]ticamente|DataBridge/i.test(notes)) {
          if (body.notes === undefined) {
            notes = null;
          }
        }
      }

      const updateRes = await pool.query(`
        UPDATE owner_vessel_positions
        SET
          open_port = $1,
          open_date = $2,
          commercial_status = $3,
          public_zone_label = $4,
          dwt_range_label = $5,
          notes = $6,
          is_public_anonymized = $7,
          updated_at = NOW()
        WHERE id = $8
        RETURNING *;
      `, [
        openPort,
        openDate,
        commercialStatus,
        publicZoneLabel,
        dwtRangeLabel,
        notes,
        isPublicAnonymized,
        positionId,
      ]);

      const updatedPosition = updateRes.rows[0];

      return Response.json({
        success: true,
        message: 'Posición actualizada correctamente.',
        position: updatedPosition,
      }, {
        headers: { 'Access-Control-Allow-Origin': '*' }
      });
    }

    return Response.json({ success: false, error: 'Método no permitido (HTTP 405)' }, { status: 405 });

  } catch (error: any) {
    console.error('[owner-positions] Error handling position:', error);
    return Response.json({
      success: false,
      error: `Error de servidor: ${error?.message || 'Error desconocido'}`
    }, { status: 500 });
  }
};

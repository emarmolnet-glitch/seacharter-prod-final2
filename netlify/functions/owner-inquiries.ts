import type { Config, Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { authenticateOwnerRequest, checkTenantAccess, resolveEffectiveOrgId } from './_shared/owner-auth-helper.js';
import { resolveRequestLang, tBackend } from './_shared/backend-i18n.js';

export default async (request: Request, context: Context) => {
  // CORS Preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, x-organization-id, x-role, x-lang, Accept-Language',
      },
    });
  }

  let lang = resolveRequestLang(request);
  const t = (msg: string) => tBackend(msg, lang);

  const auth = await authenticateOwnerRequest(request);
  if (!auth.session) {
    return Response.json({ success: false, error: t(auth.error) }, { status: auth.status });
  }

  const session = auth.session;
  const pool = getPool();
  const url = new URL(request.url);

  // Parse path: /api/v1/owner/inquiries/:id/decision or /api/v1/owner/inquiries
  const segments = url.pathname.split('/').filter(Boolean);
  const inqIdx = segments.indexOf('inquiries');
  const pathId = inqIdx >= 0 && segments.length > inqIdx + 1 ? segments[inqIdx + 1] : null;
  const inquiryId = (context?.params as any)?.id || pathId;
  const isDecisionAction = url.pathname.endsWith('/decision') || (inqIdx >= 0 && segments.length > inqIdx + 2 && segments[inqIdx + 2] === 'decision');
  const isTrustAction = url.pathname.endsWith('/trust') || (inqIdx >= 0 && segments.length > inqIdx + 2 && segments[inqIdx + 2] === 'trust');

  try {
    // ------------------------------------------------------------------------
    // GET /api/v1/owner/inquiries/:id/trust -> Zero-Leak Live KYC from DataBridge
    // ------------------------------------------------------------------------
    if (request.method === 'GET' && isTrustAction) {
      if (!inquiryId) {
        return Response.json({ success: false, error: t('Debe especificar el ID de la consulta.') }, { status: 400 });
      }

      const existingRes = await pool.query(`
        SELECT 
          ci.*,
          o.name as charterer_name,
          o.databridge_company_id,
          o.tax_id_vat,
          o.country_code,
          o.fiscal_address,
          o.contact_email,
          o.kyc_level,
          o.kyc_status,
          o.kyc_valid_until
        FROM cargo_inquiries ci
        LEFT JOIN organizations o ON ci.charterer_org_id = o.id
        WHERE ci.id = $1;
      `, [inquiryId]);

      if (existingRes.rows.length === 0) {
        return Response.json({ success: false, error: t('Consulta de carga no encontrada.') }, { status: 404 });
      }

      const existing = existingRes.rows[0];

      if (!checkTenantAccess(session, existing.owner_org_id)) {
        return Response.json({ success: false, error: t('Acceso denegado (HTTP 403 Forbidden).') }, { status: 403 });
      }

      const apiOrigin = process.env.DATA_BRIDGE_PROXY_ORIGIN || process.env.DATA_BRIDGE_API_URL || process.env.VITE_DATA_BRIDGE_API_URL || "https://calm-shortbread-55bcfc.netlify.app";
      const apiSecret = process.env.DATA_BRIDGE_API_SECRET || process.env.VITE_DATA_BRIDGE_API_SECRET || "";
      const apiKey = process.env.DATA_BRIDGE_API_KEY || process.env.VITE_DATA_BRIDGE_API_KEY || "";

      let trustView: any = null;
      let isSynced = false;
      try {
        const trustParams = new URLSearchParams();
        if (existing.databridge_company_id) trustParams.set('company_id', String(existing.databridge_company_id));
        if (existing.tax_id_vat) trustParams.set('tax_id_vat', existing.tax_id_vat);
        if (existing.charterer_name) trustParams.set('name', existing.charterer_name);

        const headers: Record<string, string> = { Accept: 'application/json' };
        if (apiSecret) headers['Authorization'] = `Bearer ${apiSecret}`;
        if (apiKey) headers['x-api-key'] = apiKey;

        const upstreamRes = await fetch(`${apiOrigin.replace(/\/+$/, '')}/api/kyc/owner-trust?${trustParams.toString()}`, {
          method: 'GET',
          headers,
          signal: AbortSignal.timeout(6000),
        });

        if (upstreamRes.ok) {
          const upstreamJson = await upstreamRes.json();
          const candidate = upstreamJson.trust || upstreamJson.data || upstreamJson;
          if (candidate && typeof candidate === 'object' && (candidate.kyc_level !== undefined || candidate.kycLevel !== undefined || candidate.legal_name || candidate.legalName)) {
            trustView = candidate;
            isSynced = true;
          }
        }
      } catch (err) {
        console.warn('[owner-inquiries] Error consultando DataBridge owner-trust:', err);
      }

      // Si DataBridge no responde, da 404 o no tiene ficha: NO inventar datos ni sobrescribir BD
      if (!isSynced || !trustView) {
        const existingSnapshot = existing.vetting_snapshot_json || {};
        const fallbackTrust = {
          legal_name: String(existing.charterer_name || ''),
          country_code: existing.country_code ? String(existing.country_code) : '',
          incorporation_date: existingSnapshot.incorporationDate || null,
          kyc_level: Number(existing.kyc_level ?? 0),
          kyc_status: String(existing.kyc_status || 'UNVERIFIED'),
          valid_until: existing.kyc_valid_until || null,
          is_verified_entity: Boolean(Number(existing.kyc_level || 0) > 0 && existing.kyc_status !== 'UNVERIFIED' && existing.kyc_status !== 'PENDING_REVIEW'),
          sanctions_status: String(existingSnapshot.sanctionsStatus || 'UNCHECKED').toUpperCase(),
          risk_score: (existingSnapshot.riskScore !== undefined && existingSnapshot.riskScore !== null) ? Number(existingSnapshot.riskScore) : null,
          risk_level: String(existingSnapshot.riskLevel || 'YELLOW').toUpperCase(),
          commercial_verdict: String(existingSnapshot.commercialVerdict || 'Sin expediente sincronizado en DataBridge'),
          verified_badges: Array.isArray(existingSnapshot.verifiedBadges) ? existingSnapshot.verifiedBadges : [],
        };

        return Response.json({
          success: true,
          synced: false,
          inquiryId,
          trust: fallbackTrust,
        }, {
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
            'Pragma': 'no-cache',
            'Expires': '0',
          }
        });
      }

      // DataBridge respondió con ficha real válida: sanitizar para Zero-Leak estricto
      const rawScore = trustView.risk_score ?? trustView.riskScore;
      const parsedRiskScore = (rawScore !== undefined && rawScore !== null) ? Number(rawScore) : null;

      const sanitizedTrust = {
        legal_name: String(trustView.legal_name || trustView.legalName || existing.charterer_name || ''),
        country_code: String(trustView.country_code || trustView.countryCode || existing.country_code || ''),
        incorporation_date: trustView.incorporation_date || trustView.incorporationDate || null,
        kyc_level: Number(trustView.kyc_level ?? trustView.kycLevel ?? existing.kyc_level ?? 0),
        kyc_status: String(trustView.kyc_status || trustView.kycStatus || existing.kyc_status || 'PENDING_REVIEW'),
        valid_until: trustView.valid_until || trustView.validUntil || existing.kyc_valid_until || null,
        is_verified_entity: Boolean(trustView.is_verified_entity ?? trustView.isVerifiedEntity),
        sanctions_status: String(trustView.sanctions_status || trustView.sanctionsStatus || 'UNCHECKED').toUpperCase(),
        risk_score: parsedRiskScore, // Preservar null si es null (NO convertir a 0 ni a 5)
        risk_level: String(trustView.risk_level || trustView.riskLevel || (parsedRiskScore !== null && parsedRiskScore <= 25 ? 'GREEN' : 'YELLOW')).toUpperCase(),
        commercial_verdict: String(trustView.commercial_verdict || trustView.commercialVerdict || 'Expediente sincronizado con Bóveda DataBridge'),
        verified_badges: Array.isArray(trustView.verified_badges || trustView.verifiedBadges) ? (trustView.verified_badges || trustView.verifiedBadges) : [],
      };

      // Sincronizar en DB local únicamente tras respuesta válida
      try {
        if (existing.charterer_org_id) {
          const orgVettingStatus = (sanitizedTrust.kyc_level >= 1 && sanitizedTrust.kyc_status !== 'PENDING_REVIEW') ? 'VERIFIED' : 'PENDING';
          await pool.query(`
            UPDATE organizations
            SET 
              kyc_level = $1,
              kyc_status = $2,
              kyc_valid_until = $3,
              vetting_status = $4
            WHERE id = $5;
          `, [sanitizedTrust.kyc_level, sanitizedTrust.kyc_status, sanitizedTrust.valid_until, orgVettingStatus, existing.charterer_org_id]);
        }

        const updatedSnapshot = {
          ...(existing.vetting_snapshot_json || {}),
          source: 'DATABRIDGE_KYC_5_PILLARS',
          syncedAt: new Date().toISOString(),
          chartererName: sanitizedTrust.legal_name,
          countryCode: sanitizedTrust.country_code,
          incorporationDate: sanitizedTrust.incorporation_date,
          validUntil: sanitizedTrust.valid_until,
          isVerifiedEntity: sanitizedTrust.is_verified_entity,
          sanctionsStatus: sanitizedTrust.sanctions_status,
          riskScore: sanitizedTrust.risk_score,
          riskLevel: sanitizedTrust.risk_level,
          commercialVerdict: sanitizedTrust.commercial_verdict,
          verifiedBadges: sanitizedTrust.verified_badges,
          summaryFlags: sanitizedTrust.verified_badges.length > 0 ? sanitizedTrust.verified_badges : ['KYC_SYNCED'],
          checksDetail: {
            sanctions: { status: sanitizedTrust.sanctions_status === 'BLOCKED' ? 'BLOCKED' : sanitizedTrust.sanctions_status === 'CLEAR' ? 'CLEAN' : 'UNCHECKED' },
            vies: { isValid: sanitizedTrust.kyc_level > 0, vatNumber: existing.tax_id_vat || 'ACTIVO' },
            financialStability: { grade: sanitizedTrust.kyc_level >= 2 ? 'A+' : sanitizedTrust.kyc_level === 1 ? 'B+' : 'PENDING' },
          },
        };

        await pool.query(`
          UPDATE cargo_inquiries
          SET vetting_snapshot_json = $1::jsonb
          WHERE id = $2;
        `, [JSON.stringify(updatedSnapshot), inquiryId]);
      } catch (dbSyncErr) {
        console.warn('[owner-inquiries] Error sincronizando trust en base de datos:', dbSyncErr);
      }

      return Response.json({
        success: true,
        synced: true,
        inquiryId,
        trust: sanitizedTrust,
      }, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'Pragma': 'no-cache',
          'Expires': '0',
        }
      });
    }

    // ------------------------------------------------------------------------
    // GET /api/v1/owner/inquiries -> List cargo inquiries with vetting snapshots
    // ------------------------------------------------------------------------
    if (request.method === 'GET') {
      const effectiveOrgId = resolveEffectiveOrgId(request, session);

      const inqRes = await pool.query(`
        SELECT 
          ci.id,
          ci.position_id,
          ci.owner_org_id,
          ci.charterer_org_id,
          ci.cargo_product,
          ci.cargo_qty_mt,
          ci.pol_name,
          ci.pod_name,
          ci.laycan_start,
          ci.laycan_end,
          ci.load_rate_mt_day,
          ci.discharge_rate_mt_day,
          ci.load_laytime_terms,
          ci.discharge_laytime_terms,
          ci.freight_terms,
          ci.vetting_snapshot_json,
          ci.status,
          ci.created_at,
          p.imo_number,
          p.open_port,
          p.open_date,
          p.commercial_status,
          p.dwt_range_label,
          o.name as charterer_name,
          o.vetting_status as charterer_vetting_status,
          o.databridge_company_id,
          o.tax_id_vat,
          o.country_code,
          o.fiscal_address,
          o.contact_email,
          o.kyc_level,
          o.kyc_status,
          o.kyc_valid_until
        FROM cargo_inquiries ci
        JOIN owner_vessel_positions p ON ci.position_id = p.id
        LEFT JOIN organizations o ON ci.charterer_org_id = o.id
        WHERE ci.owner_org_id = $1
        ORDER BY ci.created_at DESC;
      `, [effectiveOrgId]);

      // Enrich with vessel name from vessels_master
      const inquiries = await Promise.all(inqRes.rows.map(async (row) => {
        let vesselName = `M/V IMO ${row.imo_number}`;
        const imoInt = parseInt(String(row.imo_number), 10);
        if (!isNaN(imoInt)) {
          const vm = await pool.query('SELECT vessel_name FROM vessels_master WHERE imo_number = $1 LIMIT 1;', [imoInt]);
          if (vm.rows[0]?.vessel_name) {
            vesselName = vm.rows[0].vessel_name;
          }
        }

        const snapshot = { ...(row.vetting_snapshot_json || {}) };
        const isActiveCargo = snapshot.isActiveCargo !== undefined ? Boolean(snapshot.isActiveCargo) : (snapshot.is_active_cargo !== undefined ? Boolean(snapshot.is_active_cargo) : true);
        const shipperRole = snapshot.shipperRole || snapshot.shipper_role || 'PRINCIPAL';
        const verificationStatus = snapshot.verificationStatus || snapshot.verification_status || (snapshot.mandateProofName || snapshot.mandate_proof_name ? 'PROOF_ATTACHED' : 'UNVERIFIED');

        // CRITICAL: Protect confidential proof document from Owner view (Zero-Leak)
        delete snapshot.mandateProofName;
        delete snapshot.mandate_proof_name;
        delete snapshot.mandateProofFile;
        delete snapshot.mandate_proof_file;

        return {
          id: row.id,
          positionId: row.position_id,
          ownerOrgId: row.owner_org_id,
          chartererOrgId: row.charterer_org_id,
          chartererName: row.charterer_name || 'Fletador Internacional',
          chartererVettingStatus: row.charterer_vetting_status || 'VERIFIED',
          databridgeCompanyId: row.databridge_company_id || null,
          taxIdVat: row.tax_id_vat || null,
          countryCode: row.country_code || null,
          fiscalAddress: row.fiscal_address || null,
          contactEmail: row.contact_email || null,
          kycLevel: row.kyc_level !== null && row.kyc_level !== undefined ? Number(row.kyc_level) : 0,
          kycStatus: row.kyc_status || 'UNVERIFIED',
          kycValidUntil: row.kyc_valid_until ? String(row.kyc_valid_until).slice(0, 10) : null,
          cargoProduct: row.cargo_product,
          cargoQtyMt: Number(row.cargo_qty_mt) || 0,
          polName: row.pol_name,
          podName: row.pod_name,
          laycanStart: row.laycan_start ? String(row.laycan_start).slice(0, 10) : null,
          laycanEnd: row.laycan_end ? String(row.laycan_end).slice(0, 10) : null,
          loadRateMtDay: row.load_rate_mt_day !== null && row.load_rate_mt_day !== undefined ? Number(row.load_rate_mt_day) : null,
          dischargeRateMtDay: row.discharge_rate_mt_day !== null && row.discharge_rate_mt_day !== undefined ? Number(row.discharge_rate_mt_day) : null,
          loadLaytimeTerms: row.load_laytime_terms || 'SHINC',
          dischargeLaytimeTerms: row.discharge_laytime_terms || 'SHINC',
          freightTerms: row.freight_terms || 'FIOST',
          isActiveCargo,
          shipperRole,
          verificationStatus,
          is_active_cargo: isActiveCargo,
          shipper_role: shipperRole,
          verification_status: verificationStatus,
          vettingSnapshot: snapshot,
          status: row.status, // 'PENDING' | 'QUOTED' | 'REJECTED'
          createdAt: row.created_at,
          vessel: {
            imoNumber: row.imo_number,
            vesselName,
            openPort: row.open_port,
            openDate: row.open_date ? String(row.open_date).slice(0, 10) : null,
            commercialStatus: row.commercial_status,
            dwtRangeLabel: row.dwt_range_label,
          }
        };
      }));

      return Response.json({
        success: true,
        organizationId: effectiveOrgId,
        inquiries,
        stats: {
          total: inquiries.length,
          pending: inquiries.filter(i => i.status === 'PENDING').length,
          quoted: inquiries.filter(i => i.status === 'QUOTED').length,
          rejected: inquiries.filter(i => i.status === 'REJECTED').length,
        }
      }, {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          'Pragma': 'no-cache',
          'Expires': '0',
          'Access-Control-Allow-Origin': '*',
        }
      });
    }

    // ------------------------------------------------------------------------
    // POST /api/v1/owner/inquiries/:id/decision -> QUOTED or REJECTED
    // ------------------------------------------------------------------------
    if (request.method === 'POST') {
      if (!inquiryId) {
        return Response.json({ success: false, error: t('Debe especificar el ID de la consulta.') }, { status: 400 });
      }

      // Fetch existing inquiry
      const existingRes = await pool.query(
        'SELECT * FROM cargo_inquiries WHERE id = $1;',
        [inquiryId]
      );

      if (existingRes.rows.length === 0) {
        return Response.json({ success: false, error: t('Consulta de carga no encontrada (HTTP 404).') }, { status: 404 });
      }

      const existing = existingRes.rows[0];

      // Multi-tenant check: strict 403 on cross-organization access
      if (!checkTenantAccess(session, existing.owner_org_id)) {
        return Response.json({
          success: false,
          error: t('Acceso denegado: No tiene permisos sobre consultas de otra organización (HTTP 403 Forbidden).')
        }, { status: 403 });
      }

      let body: any = {};
      try {
        body = await request.json();
      } catch {
        return Response.json({ success: false, error: t('Cuerpo de solicitud JSON no válido (HTTP 400)') }, { status: 400 });
      }

      lang = resolveRequestLang(request, body);

      const decision = String(body.decision || body.status || '').trim().toUpperCase();

      if (!['QUOTED', 'REJECTED'].includes(decision)) {
        return Response.json({
          success: false,
          error: t(`Decisión no válida: "${decision}". Se requiere "QUOTED" o "REJECTED".`)
        }, { status: 400 });
      }

      // Update vetting_snapshot_json with decision details if provided
      let currentSnapshot = existing.vetting_snapshot_json || {};
      if (typeof currentSnapshot === 'object') {
        currentSnapshot = {
          ...currentSnapshot,
          ownerDecision: {
            decision,
            decidedAt: new Date().toISOString(),
            decidedByUserId: session.userId,
            decidedByEmail: session.email,
            notes: body.notes || null,
            quoteFreightUsd: body.quote_freight_usd || body.quoteFreightUsd || null,
          }
        };
      }

      const updateRes = await pool.query(`
        UPDATE cargo_inquiries
        SET 
          status = $1,
          vetting_snapshot_json = $2::jsonb
        WHERE id = $3
        RETURNING *;
      `, [decision, JSON.stringify(currentSnapshot), inquiryId]);

      const updated = updateRes.rows[0];

      return Response.json({
        success: true,
        message: decision === 'QUOTED'
          ? t('Consulta de carga marcada como COTIZADA (QUOTED) exitosamente.')
          : t('Consulta de carga RECHAZADA (REJECTED) exitosamente.'),
        inquiry: updated,
      }, {
        headers: { 'Access-Control-Allow-Origin': '*' }
      });
    }

    return Response.json({ success: false, error: t('Método no permitido (HTTP 405)') }, { status: 405 });

  } catch (error: any) {
    console.error('[owner-inquiries] Error handling inquiries:', error);
    return Response.json({
      success: false,
      error: t(`Error de servidor: ${error?.message || 'Error desconocido'}`)
    }, { status: 500 });
  }
};

export const config: Config = {
  path: [
    '/api/v1/owner/inquiries',
    '/api/v1/owner/inquiries/:id/decision',
    '/api/v1/owner/inquiries/:id/trust',
    '/api/v1/owner/inquiries/:id',
  ],
};

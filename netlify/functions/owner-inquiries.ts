import type { Config, Context } from '@netlify/functions';
import crypto from 'node:crypto';
import { getPool } from '../../db/index.js';
import { authenticateOwnerRequest, checkTenantAccess, resolveEffectiveOrgId, requireSessionForEndpoint } from './_shared/owner-auth-helper.js';
import { resolveRequestLang, tBackend } from './_shared/backend-i18n.js';
import { buildSanitizedMandateProof, isDefinitiveRecapFinalized } from './lib/mandateProofZeroLeak.mjs';

// Sanitizador Zero-Leak de Recaps para Portal del Armador
export function sanitizeRecapForPortal(recap: any, role: 'charterer' | 'owner' = 'owner') {
  if (!recap) return null;
  const isCharterer = role === 'charterer';
  const isOwner = role === 'owner';

  let filteredText = String(recap.recap_text || recap.recapText || '');

  // 1. Eliminar sección de comisiones y address (Zero-Leak)
  filteredText = filteredText.replace(
    /\n\s*6\.\s*BROKERAGE\s*COMMISSION[\s\S]*?(?=\n\s*7\.\s*PROFORMA|\n\s*8\.\s*SUBJECTS|$)/i,
    '\n6. BROKERAGE & TERMS:\n   - Commission and brokerage terms as per SeaCharter Core PRO verified broker appointment.\n\n'
  );

  // 2. Eliminar notas privadas del bróker
  filteredText = filteredText.replace(/\[INTERNAL_NOTE:[^\]]+\]/gi, '');
  filteredText = filteredText.replace(/\[PRIVATE_BROKER_NOTE:[^\]]+\]/gi, '');

  // 3. Eliminar contactos cruzados del cargador (Doble Ciego)
  if (isCharterer) {
    filteredText = filteredText.replace(/(OWNERS\s*\/\s*DISPONENT OWNERS:\s*[^\n|]+)(?:\|[^\n]+)?/gi, '$1');
  } else if (isOwner) {
    filteredText = filteredText.replace(/(CHARTERERS:\s*[^\n|(]+)(?:\([^\n)]+\))?(?:\|[^\n]+)?/gi, '$1');
  }

  return {
    id: recap.id || `recap_${recap.fixture_id || 'FX'}_${Date.now()}`,
    fixture_id: recap.fixture_id || recap.fixtureId,
    mode: recap.mode || 'on_subs',
    created_at: recap.created_at || recap.createdAt || new Date().toISOString(),
    trigger_type: recap.trigger_type || recap.triggerType || 'manual',
    load_port: recap.load_port || recap.loadPort,
    discharge_port: recap.discharge_port || recap.dischargePort,
    cargo_type: recap.cargo_type || recap.cargoType,
    quantity_mt: Number(recap.quantity_mt || recap.quantityMt) || 0,
    freight_rate_usd: recap.freight_rate_usd != null ? recap.freight_rate_usd : recap.freightRateUsd,
    rate_basis: recap.rate_basis || recap.rateBasis || 'USD/MT',
    freight_terms: recap.freight_terms || recap.freightTerms,
    vessel_name: recap.vessel_name || recap.vesselName,
    vessel_imo: recap.vessel_imo || recap.vesselImo,
    is_tbn: Boolean(recap.is_tbn || recap.isTbn),
    charterer_cargo_id: recap.charterer_cargo_id || recap.chartererCargoId || recap.cargo_inquiry_id,
    charterer_company_name: 'Cargador Directo Verificado',
    owner_name: recap.owner_name || recap.ownerName || 'Armador Verificado',
    recap_text: filteredText.trim(),
    commission_pct: undefined,
    estimated_comm_usd: undefined,
    notes: undefined,
    broker_private_notes: undefined,
  };
}

// Helper para resolver herencia de mandato desde la carga origen (para filas clonadas o antiguas como CP-2026-248)
async function resolveInheritedMandate(pool: any, row: any, snapshot: any) {
  let proofData = row?.mandate_proof_data || null;
  let proofName = row?.mandate_proof_name || null;
  let proofMime = row?.mandate_proof_mime || null;
  let proofSize = row?.mandate_proof_size != null ? Number(row.mandate_proof_size) : null;
  let docSha256 = row?.mandate_doc_sha256 || null;
  let status = row?.mandate_status || null;
  let mandateType = row?.mandate_type || null;

  let brokerFixId = row?.broker_fixture_id || snapshot?.brokerFixtureId || snapshot?.broker_fixture_id || null;
  let sourceInqId = snapshot?.sourceInquiryId || snapshot?.source_inquiry_id || snapshot?.clonedFromInquiryId || snapshot?.cloned_from_inquiry_id || snapshot?.parentInquiryId || snapshot?.parent_inquiry_id || null;

  if (proofData && (proofName || docSha256)) {
    return { proofData, proofName, proofMime, proofSize, docSha256, status, mandateType, resolvedBrokerFixId: brokerFixId };
  }

  // Resolver siempre desde broker_fixtures por id, owner_inquiry_id o charterer_cargo_id
  if (row?.id || brokerFixId) {
    try {
      const targetQueryVal = String(brokerFixId || row?.id || '');
      const bfRes = await pool.query(`
        SELECT id, charterer_cargo_id, owner_inquiry_id
        FROM broker_fixtures
        WHERE id::text = $1
           OR owner_inquiry_id::text = $1
           OR charterer_cargo_id::text = $1
        ORDER BY id DESC
        LIMIT 1;
      `, [targetQueryVal]);
      if (bfRes.rows.length > 0) {
        const bf = bfRes.rows[0];
        if (!brokerFixId && bf.id) brokerFixId = bf.id;
        const origCargoId = bf.charterer_cargo_id;
        if (origCargoId && String(origCargoId) !== String(row?.id || '')) {
          if (!sourceInqId) sourceInqId = origCargoId;
          const origInqRes = await pool.query(`
            SELECT mandate_proof_data, mandate_proof_name, mandate_proof_mime, mandate_proof_size, mandate_doc_sha256, mandate_status, mandate_type
            FROM cargo_inquiries
            WHERE id::text = $1
            LIMIT 1;
          `, [String(origCargoId)]);
          if (origInqRes.rows.length > 0) {
            const orig = origInqRes.rows[0];
            if (orig.mandate_proof_data || orig.mandate_doc_sha256 || orig.mandate_proof_name) {
              proofData = proofData || orig.mandate_proof_data;
              proofName = proofName || orig.mandate_proof_name;
              proofMime = proofMime || orig.mandate_proof_mime;
              proofSize = proofSize != null ? proofSize : (orig.mandate_proof_size != null ? Number(orig.mandate_proof_size) : null);
              docSha256 = docSha256 || orig.mandate_doc_sha256;
              status = status || orig.mandate_status;
              mandateType = mandateType || orig.mandate_type;
            }
          }
        }
      }
    } catch (_) {}
  }

  // 1. Resolver por sourceInquiryId / clonedFromInquiryId
  if ((!proofData || !docSha256) && sourceInqId) {
    try {
      const srcRes = await pool.query(`
        SELECT mandate_proof_data, mandate_proof_name, mandate_proof_mime, mandate_proof_size, mandate_doc_sha256, mandate_status, mandate_type
        FROM cargo_inquiries
        WHERE id::text = $1
        LIMIT 1;
      `, [String(sourceInqId)]);
      if (srcRes.rows.length > 0) {
        const src = srcRes.rows[0];
        if (src.mandate_proof_data || src.mandate_doc_sha256 || src.mandate_proof_name) {
          proofData = proofData || src.mandate_proof_data;
          proofName = proofName || src.mandate_proof_name;
          proofMime = proofMime || src.mandate_proof_mime;
          proofSize = proofSize != null ? proofSize : (src.mandate_proof_size != null ? Number(src.mandate_proof_size) : null);
          docSha256 = docSha256 || src.mandate_doc_sha256;
          status = status || src.mandate_status;
          mandateType = mandateType || src.mandate_type;
        }
      }
    } catch (_) {}
  }

  // 2. Resolver por broker_fixtures (charterer_cargo_id)
  if ((!proofData || !docSha256) && brokerFixId) {
    try {
      const bfRes = await pool.query(`
        SELECT charterer_cargo_id
        FROM broker_fixtures
        WHERE id::text = $1
        LIMIT 1;
      `, [String(brokerFixId)]);
      if (bfRes.rows.length > 0) {
        const bf = bfRes.rows[0];
        const origCargoId = bf.charterer_cargo_id;
        if (origCargoId && String(origCargoId) !== String(row?.id || '')) {
          const origInqRes = await pool.query(`
            SELECT mandate_proof_data, mandate_proof_name, mandate_proof_mime, mandate_proof_size, mandate_doc_sha256, mandate_status, mandate_type
            FROM cargo_inquiries
            WHERE id::text = $1
            LIMIT 1;
          `, [String(origCargoId)]);
          if (origInqRes.rows.length > 0) {
            const orig = origInqRes.rows[0];
            if (orig.mandate_proof_data || orig.mandate_doc_sha256 || orig.mandate_proof_name) {
              proofData = proofData || orig.mandate_proof_data;
              proofName = proofName || orig.mandate_proof_name;
              proofMime = proofMime || orig.mandate_proof_mime;
              proofSize = proofSize != null ? proofSize : (orig.mandate_proof_size != null ? Number(orig.mandate_proof_size) : null);
              docSha256 = docSha256 || orig.mandate_doc_sha256;
              status = status || orig.mandate_status;
              mandateType = mandateType || orig.mandate_type;
            }
          }
        }
      }
    } catch (_) {}
  }

  // 3. Resolver por broker_fixture_id (en otras filas de cargo_inquiries)
  if ((!proofData || !docSha256) && brokerFixId) {
    try {
      const fixRes = await pool.query(`
        SELECT mandate_proof_data, mandate_proof_name, mandate_proof_mime, mandate_proof_size, mandate_doc_sha256, mandate_status, mandate_type
        FROM cargo_inquiries
        WHERE (broker_fixture_id::text = $1 OR vetting_snapshot_json->>'brokerFixtureId' = $1 OR id::text = $1)
          AND id::text <> $2
          AND (mandate_proof_data IS NOT NULL OR mandate_doc_sha256 IS NOT NULL OR mandate_proof_name IS NOT NULL)
        ORDER BY created_at ASC
        LIMIT 1;
      `, [String(brokerFixId), String(row?.id || '')]);
      if (fixRes.rows.length > 0) {
        const fixInq = fixRes.rows[0];
        proofData = proofData || fixInq.mandate_proof_data;
        proofName = proofName || fixInq.mandate_proof_name;
        proofMime = proofMime || fixInq.mandate_proof_mime;
        proofSize = proofSize != null ? proofSize : (fixInq.mandate_proof_size != null ? Number(fixInq.mandate_proof_size) : null);
        docSha256 = docSha256 || fixInq.mandate_doc_sha256;
        status = status || fixInq.mandate_status;
        mandateType = mandateType || fixInq.mandate_type;
      }
    } catch (_) {}
  }

  // 3. Resolver desde broker_private_orders
  if ((!proofData || !docSha256) && brokerFixId) {
    try {
      const bpoRes = await pool.query(`
        SELECT mandate_doc_data, mandate_doc_name, mandate_doc_mime, mandate_doc_size, mandate_doc_sha256, mandate_status, mandate_type
        FROM broker_private_orders
        WHERE id::text = $1
        LIMIT 1;
      `, [String(brokerFixId)]);
      if (bpoRes.rows.length > 0) {
        const bpo = bpoRes.rows[0];
        proofData = proofData || bpo.mandate_doc_data;
        proofName = proofName || bpo.mandate_doc_name;
        proofMime = proofMime || bpo.mandate_doc_mime;
        proofSize = proofSize != null ? proofSize : (bpo.mandate_doc_size != null ? Number(bpo.mandate_doc_size) : null);
        docSha256 = docSha256 || bpo.mandate_doc_sha256;
        status = status || bpo.mandate_status;
        mandateType = mandateType || bpo.mandate_type;
      }
    } catch (_) {}
  }

  return { proofData, proofName, proofMime, proofSize, docSha256, status, mandateType, resolvedBrokerFixId: brokerFixId };
}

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

  const auth = await requireSessionForEndpoint(request);
  if (!auth.ok) {
    return auth.response!;
  }

  const session = auth.session!;
  const pool = getPool();
  const url = new URL(request.url);

  // Verificación estricta de roles: NUNCA permitir que un OWNER se eleve a BROKER ni SHIPPER
  const isRealSuperUser = session.role === 'SUPER_ADMIN' || (session.role as string) === 'SUPERUSER' || (session.role as string) === 'ADMIN' || session.orgType === 'ADMIN';
  const isRealBroker = session.role === 'BROKER';
  const canActAsBroker = isRealBroker || isRealSuperUser;
  const isRealShipper = (session.role as string) === 'CHARTERER' || (session.role as string) === 'SHIPPER';
  const isOwnerSession = session.role === 'OWNER';

  // Parse path: /api/v1/owner/inquiries/:id/decision or /api/v1/owner/inquiries/:id/proof or /api/v1/owner/inquiries
  const segments = url.pathname.split('/').filter(Boolean);
  const inqIdx = segments.indexOf('inquiries');
  const pathId = inqIdx >= 0 && segments.length > inqIdx + 1 ? segments[inqIdx + 1] : null;
  const isProofAction = url.pathname.endsWith('/proof') ||
    (inqIdx >= 0 && segments.length > inqIdx + 2 && segments[inqIdx + 2] === 'proof') ||
    (url.searchParams.get('action') === 'proof' && Boolean(url.searchParams.get('inquiryId') || url.searchParams.get('inquiry_id') || pathId));
  const inquiryId = (context?.params as any)?.id || pathId || url.searchParams.get('inquiryId') || url.searchParams.get('inquiry_id');
  const isDecisionAction = url.pathname.endsWith('/decision') || (inqIdx >= 0 && segments.length > inqIdx + 2 && segments[inqIdx + 2] === 'decision');
  const isTrustAction = url.pathname.endsWith('/trust') || (inqIdx >= 0 && segments.length > inqIdx + 2 && segments[inqIdx + 2] === 'trust');

  try {
    // ------------------------------------------------------------------------
    // GET /api/v1/owner/inquiries/:id/proof -> On-demand Protected Mandate Proof
    // ------------------------------------------------------------------------
    if (request.method === 'GET' && isProofAction) {
      if (!inquiryId) {
        return Response.json({ success: false, error: t('Debe especificar el ID de la consulta.') }, { status: 400 });
      }

      // NUNCA permitir elevación de rol a un OWNER mediante parámetros de URL o cabeceras
      const canAccessProofDirectly = canActAsBroker || isRealShipper;

      if (!isOwnerSession && !canAccessProofDirectly) {
        return Response.json({
          success: false,
          error: t('Acceso denegado: Rol no autorizado (HTTP 403 Forbidden).')
        }, { status: 403 });
      }

      const existingRes = await pool.query(`
        SELECT 
          ci.*,
          o.name as charterer_name,
          o.vetting_status as charterer_vetting_status,
          o.kyc_status as charterer_kyc_status
        FROM cargo_inquiries ci
        LEFT JOIN organizations o ON ci.charterer_org_id = o.id
        WHERE ci.id = $1;
      `, [inquiryId]);

      if (existingRes.rows.length === 0) {
        return Response.json({ success: false, error: t('Consulta de carga no encontrada.') }, { status: 404 });
      }

      const existing = existingRes.rows[0];

      if (isOwnerSession && !checkTenantAccess(session, existing.owner_org_id)) {
        return Response.json({ success: false, error: t('Acceso denegado (HTTP 403 Forbidden).') }, { status: 403 });
      }

      const isBlocked = existing.charterer_vetting_status === 'BLOCKED' ||
        existing.charterer_kyc_status === 'BLOCKED' ||
        existing.vetting_snapshot_json?.isBlockedByOwner === true;

      if (isBlocked && !isRealSuperUser) {
        return Response.json({
          success: false,
          error: t('Acceso denegado: El cargador asociado a esta solicitud se encuentra bloqueado (HTTP 403 Forbidden).')
        }, { status: 403 });
      }

      // Regla Zero-Leak: Armador bloqueado hasta Recap definitivo cerrado (CP_FINAL_ISSUED / FIXED)
      if (isOwnerSession && !isRealSuperUser) {
        let workflowStage = 'PENDING';
        let resolvedFixtureId: string | null = existing.broker_fixture_id || existing.vetting_snapshot_json?.brokerFixtureId || existing.vetting_snapshot_json?.fixture_id || null;
        let resolvedChartererCargoId: string | null = existing.vetting_snapshot_json?.sourceInquiryId || existing.vetting_snapshot_json?.source_inquiry_id || existing.vetting_snapshot_json?.parentInquiryId || existing.vetting_snapshot_json?.parent_inquiry_id || null;

        try {
          const bfLookup = await pool.query(`
            SELECT id, charterer_cargo_id, owner_inquiry_id
            FROM broker_fixtures
            WHERE id::text = $1
               OR owner_inquiry_id::text = $1
               OR charterer_cargo_id::text = $1
            ORDER BY id DESC
            LIMIT 1;
          `, [String(inquiryId)]);
          if (bfLookup.rows.length > 0) {
            const bf = bfLookup.rows[0];
            if (bf.id) resolvedFixtureId = String(bf.id);
            if (bf.charterer_cargo_id) resolvedChartererCargoId = String(bf.charterer_cargo_id);
          }
        } catch (_) {}

        try {
          const cleanChartererCargoUuid = (resolvedChartererCargoId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resolvedChartererCargoId.trim())) ? resolvedChartererCargoId.trim() : null;
          const cleanFixtureIdText = resolvedFixtureId ? String(resolvedFixtureId) : '';

          const recapsRes = await pool.query(`
            SELECT workflow_stage, cp_final_issued_at
            FROM fixture_recaps
            WHERE inquiry_id = $1::uuid
               OR ($2::uuid IS NOT NULL AND inquiry_id = $2::uuid)
               OR ($3::text <> '' AND fixture_id IS NOT NULL AND fixture_id::text = $3)
            ORDER BY id DESC
            LIMIT 1;
          `, [inquiryId, cleanChartererCargoUuid, cleanFixtureIdText]);
          if (recapsRes.rows.length > 0) {
            const rRow = recapsRes.rows[0];
            workflowStage = (rRow.cp_final_issued_at ? 'CP_FINAL_ISSUED' : (rRow.workflow_stage || 'PENDING'));
          } else if (existing.vetting_snapshot_json?.workflowStage || existing.vetting_snapshot_json?.recapStatus) {
            workflowStage = existing.vetting_snapshot_json.workflowStage || existing.vetting_snapshot_json.recapStatus;
          }
        } catch (recapErr) {
          console.warn('[owner-inquiries] Note querying fixture_recaps in proof endpoint:', recapErr);
          if (existing.vetting_snapshot_json?.workflowStage || existing.vetting_snapshot_json?.recapStatus) {
            workflowStage = existing.vetting_snapshot_json.workflowStage || existing.vetting_snapshot_json.recapStatus;
          }
        }

        if (!isDefinitiveRecapFinalized(workflowStage)) {
          return Response.json({
            success: false,
            error: t('Acceso denegado: El mandato original solo se desbloquea para el armador tras finalizar el Recap definitivo (CP_FINAL_ISSUED / FIXED) bajo protocolo Zero-Leak (HTTP 403 Forbidden).')
          }, { status: 403 });
        }
      }

      let proofData = existing.mandate_proof_data || existing.mandate_doc_data;
      let proofName = existing.mandate_proof_name || existing.mandate_doc_name;
      let proofMime = existing.mandate_proof_mime || existing.mandate_doc_mime;
      let proofSize = existing.mandate_proof_size !== null && existing.mandate_proof_size !== undefined
        ? Number(existing.mandate_proof_size)
        : (existing.mandate_doc_size !== null && existing.mandate_doc_size !== undefined ? Number(existing.mandate_doc_size) : null);

      if (!proofData || typeof proofData !== 'string' || !proofData.trim()) {
        const inherited = await resolveInheritedMandate(pool, existing, existing.vetting_snapshot_json);
        if (inherited.proofData) {
          proofData = inherited.proofData;
          proofName = proofName || inherited.proofName;
          proofMime = proofMime || inherited.proofMime;
          proofSize = proofSize != null ? proofSize : inherited.proofSize;
        }
      }

      if (!proofData || typeof proofData !== 'string' || !proofData.trim()) {
        return Response.json({ success: false, error: t('No existe documento de mandato adjunto a esta solicitud.') }, { status: 404 });
      }

      return Response.json({
        success: true,
        inquiryId: existing.id,
        fileName: proofName || 'mandate_proof.pdf',
        mimeType: proofMime || 'application/pdf',
        fileSize: proofSize,
        dataUrl: proofData,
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
      const isSuperAdmin = isRealSuperUser;
      const wantsBroker = url.searchParams.get('viewer') === 'broker' ||
        url.searchParams.get('channel') === 'broker' ||
        url.searchParams.get('target_channel')?.toLowerCase() === 'broker' ||
        url.searchParams.get('for_broker') === '1' ||
        url.searchParams.get('for_broker') === 'true';

      // Supervisión multi-mesa: solo SUPER_ADMIN puede alternar vista mediante ?viewer=broker / ?channel=broker.
      // Para BROKER, OWNER y CHARTERER la vista sale exclusivamente de session.role (cero escalada).
      const isBrokerViewer = isRealBroker || (isSuperAdmin && wantsBroker);
      const isOwnerViewer = !isBrokerViewer && (isOwnerSession || (isSuperAdmin && !wantsBroker));
      const queryOrg = url.searchParams.get('organization_id')?.trim();
      const hasExplicitOrg = Boolean(queryOrg && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(queryOrg));
      const effectiveOrgId = resolveEffectiveOrgId(request, session);

      await pool.query(`
        ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS target_channel text;
        ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS source_type text;
        ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS broker_fixture_id text;
        ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS broker_user_id text;
        ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS broker_display_name text;
        ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS mandate_type text;
        ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS mandate_doc_sha256 text;
        ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS mandate_status text;
      `).catch(() => {});

      const inqRes = isBrokerViewer
        ? await pool.query(`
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
          ci.charterer_response_status,
          ci.counter_offer_rate,
          ci.counter_offer_notes,
          ci.counter_offer_at,
          ci.accepted_by_charterer_at,
          ci.contact_unlocked_at,
          ci.contact_unlocked_by,
          ci.owner_contact_snapshot,
          ci.charterer_contact_snapshot,
          ci.created_at,
          ci.mandate_proof_name,
          ci.mandate_proof_mime,
          ci.mandate_proof_size,
          ci.target_channel,
          ci.source_type,
          ci.broker_fixture_id,
          ci.broker_user_id,
          ci.broker_display_name,
          ci.mandate_type,
          ci.mandate_doc_sha256,
          ci.mandate_status,
          (ci.mandate_proof_data IS NOT NULL AND ci.mandate_proof_data <> '') AS has_mandate_proof,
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
        LEFT JOIN owner_vessel_positions p ON ci.position_id = p.id
        LEFT JOIN organizations o ON ci.charterer_org_id = o.id
        WHERE COALESCE(ci.source_type, 'DIRECT_SHIPPER') = 'DIRECT_SHIPPER'
          AND COALESCE(ci.target_channel, 'BOTH') IN ('BROKERS_ONLY', 'BOTH')
          AND ci.status = 'PENDING'
        ORDER BY ci.created_at DESC;
      `)
        : (isSuperAdmin && !hasExplicitOrg)
        ? await pool.query(`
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
          ci.charterer_response_status,
          ci.counter_offer_rate,
          ci.counter_offer_notes,
          ci.counter_offer_at,
          ci.accepted_by_charterer_at,
          ci.contact_unlocked_at,
          ci.contact_unlocked_by,
          ci.owner_contact_snapshot,
          ci.charterer_contact_snapshot,
          ci.created_at,
          ci.mandate_proof_name,
          ci.mandate_proof_mime,
          ci.mandate_proof_size,
          ci.target_channel,
          ci.source_type,
          ci.broker_fixture_id,
          ci.broker_user_id,
          ci.broker_display_name,
          ci.mandate_type,
          ci.mandate_doc_sha256,
          ci.mandate_status,
          (ci.mandate_proof_data IS NOT NULL AND ci.mandate_proof_data <> '') AS has_mandate_proof,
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
        ORDER BY ci.created_at DESC;
      `)
        : await pool.query(`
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
          ci.charterer_response_status,
          ci.counter_offer_rate,
          ci.counter_offer_notes,
          ci.counter_offer_at,
          ci.accepted_by_charterer_at,
          ci.contact_unlocked_at,
          ci.contact_unlocked_by,
          ci.owner_contact_snapshot,
          ci.charterer_contact_snapshot,
          ci.created_at,
          ci.mandate_proof_name,
          ci.mandate_proof_mime,
          ci.mandate_proof_size,
          ci.target_channel,
          ci.source_type,
          ci.broker_fixture_id,
          ci.broker_user_id,
          ci.broker_display_name,
          ci.mandate_type,
          ci.mandate_doc_sha256,
          ci.mandate_status,
          (ci.mandate_proof_data IS NOT NULL AND ci.mandate_proof_data <> '') AS has_mandate_proof,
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

      // Enrich with vessel particulars from vessels_master
      const inquiries = await Promise.all(inqRes.rows.map(async (row) => {
        let vesselName = `M/V IMO ${row.imo_number}`;
        let dwt: number | null = null;
        let vesselType = 'Bulk Carrier';
        let draftMeters: number | null = null;
        const imoInt = parseInt(String(row.imo_number), 10);
        if (!isNaN(imoInt)) {
          const vm = await pool.query('SELECT vessel_name, dwt, vessel_type, draft_meters FROM vessels_master WHERE imo_number = $1 LIMIT 1;', [imoInt]);
          if (vm.rows[0]?.vessel_name) {
            vesselName = vm.rows[0].vessel_name;
          }
          if (vm.rows[0]?.dwt != null) {
            dwt = Number(vm.rows[0].dwt);
          }
          if (vm.rows[0]?.vessel_type) {
            vesselType = vm.rows[0].vessel_type;
          }
          if (vm.rows[0]?.draft_meters != null) {
            draftMeters = Number(vm.rows[0].draft_meters);
          }
        }

        const snapshot = { ...(row.vetting_snapshot_json || {}) };
        const isActiveCargo = snapshot.isActiveCargo !== undefined ? Boolean(snapshot.isActiveCargo) : (snapshot.is_active_cargo !== undefined ? Boolean(snapshot.is_active_cargo) : true);
        const shipperRole = snapshot.shipperRole || snapshot.shipper_role || 'PRINCIPAL';
        const verificationStatus = snapshot.verificationStatus || snapshot.verification_status || (snapshot.mandateProofName || snapshot.mandate_proof_name ? 'PROOF_ATTACHED' : 'UNVERIFIED');

        // Resolver herencia de mandato si la fila está vacía pero tiene carga origen vinculada
        const inherited = await resolveInheritedMandate(pool, row, snapshot);
        const effectiveProofData = row.mandate_proof_data || inherited.proofData || null;
        const effectiveProofName = row.mandate_proof_name || inherited.proofName || null;
        const effectiveProofMime = row.mandate_proof_mime || inherited.proofMime || null;
        const effectiveProofSize = row.mandate_proof_size !== null && row.mandate_proof_size !== undefined ? Number(row.mandate_proof_size) : inherited.proofSize;

        // CRITICAL: Protect confidential proof document from Owner view (Zero-Leak)
        delete snapshot.mandateProofName;
        delete snapshot.mandate_proof_name;
        delete snapshot.mandateDocName;
        delete snapshot.mandate_doc_name;
        delete snapshot.mandateProofFile;
        delete snapshot.mandate_proof_file;
        delete snapshot.mandateProofData;
        delete snapshot.mandate_proof_data;

        const isContactUnlocked = row.status === 'CONTACT_UNLOCKED' || row.charterer_response_status === 'CONTACT_UNLOCKED';
        const hasMandateProof = Boolean(row.has_mandate_proof || effectiveProofData || effectiveProofName || inherited.proofData || inherited.docSha256);

        const targetChannel = row.target_channel || snapshot.targetChannel || snapshot.target_channel || 'BOTH';
        const sourceType = row.source_type || snapshot.sourceType || snapshot.source_type || 'DIRECT_SHIPPER';
        const brokerFixtureId = row.broker_fixture_id || snapshot.brokerFixtureId || snapshot.broker_fixture_id || null;
        const brokerUserId = row.broker_user_id || snapshot.brokerUserId || snapshot.broker_user_id || null;
        const brokerName = row.broker_display_name || snapshot.brokerName || snapshot.broker_name || (brokerFixtureId ? 'Mesa Bróker Verificada' : null);
        const isBrokerRfq = sourceType === 'BROKER_RFQ' || Boolean(brokerFixtureId);

        // Aislamiento estricto de canales:
        if (isBrokerViewer) {
          // DIRECT_OWNERS NUNCA debe aparecer en Mesa Bróker
          if (targetChannel === 'DIRECT_OWNERS') {
            return null;
          }
        } else {
          // Si es BROKERS_ONLY y no es BROKER_RFQ, no debe mostrarse al Armador
          if (targetChannel === 'BROKERS_ONLY' && !isBrokerRfq) {
            return null;
          }
        }

        // 100% Server-side resolution: broker license from organizations table
        let brokerLicenseVerified = false;
        let brokerLicenseMeta = {
          countryCode: null as string | null,
          vettingStatus: 'UNVERIFIED',
          subscriptionStatus: 'NONE',
        };

        if (brokerUserId) {
          try {
            const bRes = await pool.query(`
              SELECT o.id, o.name, o.org_type, o.subscription_status, o.vetting_status, o.country_code
              FROM organizations o
              LEFT JOIN users u ON u.organization_id = o.id
              WHERE u.id::text = $1 OR o.id::text = $1 OR LOWER(u.email) = LOWER($1)
              LIMIT 1;
            `, [String(brokerUserId)]);
            if (bRes.rows.length > 0) {
              const bOrg = bRes.rows[0];
              const subStat = String(bOrg.subscription_status || '').toUpperCase();
              const vetStat = String(bOrg.vetting_status || '').toUpperCase();
              brokerLicenseVerified = (subStat === 'ACTIVE' || bOrg.org_type === 'ADMIN') && vetStat === 'VERIFIED';
              brokerLicenseMeta = {
                countryCode: bOrg.country_code || null,
                vettingStatus: vetStat || 'PENDING',
                subscriptionStatus: subStat || 'TRIAL',
              };
            }
          } catch (bErr) {
            console.warn('[owner-inquiries] Error resolving broker organization:', bErr);
          }
        }

        // Resolving SHA-256 custody:
        let mandateDocSha256: string | null = row.mandate_doc_sha256 || inherited.docSha256 || snapshot.mandateDocSha256 || snapshot.mandate_doc_sha256 || null;
        if (!mandateDocSha256 && effectiveProofData) {
          try {
            const clean = String(effectiveProofData).replace(/^data:[^;]+;base64,/, '').trim();
            if (clean) {
              mandateDocSha256 = crypto.createHash('sha256').update(Buffer.from(clean, 'base64')).digest('hex');
            }
          } catch (_) {}
        }
        if (!mandateDocSha256 && brokerFixtureId) {
          try {
            const bpoRes = await pool.query('SELECT mandate_doc_sha256 FROM broker_private_orders WHERE id::text = $1 LIMIT 1;', [String(brokerFixtureId)]);
            if (bpoRes.rows[0]?.mandate_doc_sha256) {
              mandateDocSha256 = bpoRes.rows[0].mandate_doc_sha256;
            }
          } catch (_) {}
        }

        const mandateDocSha256Short = mandateDocSha256 ? String(mandateDocSha256).slice(0, 12) : null;

        // Mandate Verification State (100% computed on server):
        // 1. 'PLATFORM_VERIFIED_SHIPPER': carga nacida de un Cargador verificado en SeaCharter canalizada por bróker.
        // 2. 'BROKER_MANDATE_CUSTODIED': orden privada de bróker con documento custodiado en Bóveda Zero-Leak (mandate_doc_sha256 presente).
        // 3. 'BROKER_LICENSED_NO_DOC': orden privada de bróker con licencia verificada pero sin documento adjunto (sondeo).
        // 4. 'UNVERIFIED': emisor sin licencia/KYC verificado y sin mandato.
        let mandateVerificationState: 'PLATFORM_VERIFIED_SHIPPER' | 'BROKER_MANDATE_CUSTODIED' | 'BROKER_LICENSED_NO_DOC' | 'UNVERIFIED' = 'UNVERIFIED';

        const isPlatformVerifiedShipper = Boolean(row.charterer_org_id) &&
          (row.charterer_vetting_status === 'VERIFIED' || Number(row.kyc_level ?? 0) >= 1);

        if (isPlatformVerifiedShipper) {
          mandateVerificationState = 'PLATFORM_VERIFIED_SHIPPER';
        } else if (isBrokerRfq && brokerLicenseVerified && mandateDocSha256) {
          mandateVerificationState = 'BROKER_MANDATE_CUSTODIED';
        } else if (isBrokerRfq && brokerLicenseVerified) {
          mandateVerificationState = 'BROKER_LICENSED_NO_DOC';
        } else {
          mandateVerificationState = 'UNVERIFIED';
        }

        const isPro = Number(row.kyc_level ?? 0) >= 2 || snapshot.planTier === 'pro' || snapshot.shipperPlanTier === 'pro';

        const effectiveStatus = (row.status === 'QUOTED_TO_BROKER' || snapshot.ownerDecision?.decision === 'QUOTED_TO_BROKER')
          ? 'QUOTED_TO_BROKER'
          : row.status;

        const effectiveChartererName = isBrokerRfq
          ? 'Cargador Verificado · Doble Ciego'
          : (row.charterer_name || 'Fletador Internacional');

        const effectiveContactEmail = isBrokerRfq ? null : (row.contact_email || null);
        const effectiveTaxIdVat = isBrokerRfq ? null : (row.tax_id_vat || null);
        const effectiveFiscalAddress = isBrokerRfq ? null : (row.fiscal_address || null);

        let resolvedFixtureId: string | null = row.broker_fixture_id || snapshot.brokerFixtureId || snapshot.fixture_id || inherited.resolvedBrokerFixId || null;
        let resolvedChartererCargoId: string | null = snapshot.sourceInquiryId || snapshot.source_inquiry_id || snapshot.parentInquiryId || snapshot.parent_inquiry_id || null;

        try {
          const bfLookup = await pool.query(`
            SELECT id, charterer_cargo_id, owner_inquiry_id
            FROM broker_fixtures
            WHERE id::text = $1
               OR owner_inquiry_id::text = $1
               OR charterer_cargo_id::text = $1
            ORDER BY id DESC
            LIMIT 1;
          `, [String(row.id)]);
          if (bfLookup.rows.length > 0) {
            const bf = bfLookup.rows[0];
            if (bf.id) resolvedFixtureId = String(bf.id);
            if (bf.charterer_cargo_id) resolvedChartererCargoId = String(bf.charterer_cargo_id);
          }
        } catch (_) {}

        let inquiryWorkflowStage = snapshot.workflowStage || snapshot.recapStatus || null;
        try {
          const cleanChartererCargoUuid = (resolvedChartererCargoId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(resolvedChartererCargoId.trim())) ? resolvedChartererCargoId.trim() : null;
          const cleanFixtureIdText = resolvedFixtureId ? String(resolvedFixtureId) : '';

          const frRes = await pool.query(`
            SELECT workflow_stage, cp_final_issued_at
            FROM fixture_recaps
            WHERE inquiry_id = $1::uuid
               OR ($2::uuid IS NOT NULL AND inquiry_id = $2::uuid)
               OR ($3::text <> '' AND fixture_id IS NOT NULL AND fixture_id::text = $3)
            ORDER BY id DESC
            LIMIT 1;
          `, [row.id, cleanChartererCargoUuid, cleanFixtureIdText]);
          if (frRes.rows.length > 0) {
            const frRow = frRes.rows[0];
            inquiryWorkflowStage = (frRow.cp_final_issued_at ? 'CP_FINAL_ISSUED' : (frRow.workflow_stage || inquiryWorkflowStage));
          }
        } catch (frErr) {
          console.warn('[owner-inquiries] Note querying fixture_recaps in inquiries list:', frErr);
        }

        const mandateProof = buildSanitizedMandateProof({
          cargoMandate: {
            ...row,
            id: row.id,
            mandate_proof_data: effectiveProofData,
            mandate_proof_name: effectiveProofName,
            mandate_proof_mime: effectiveProofMime,
            mandate_proof_size: effectiveProofSize,
            mandate_doc_sha256: mandateDocSha256,
            mandate_status: row.mandate_status || inherited.status || (snapshot.mandateValidatedByBroker ? 'VERIFIED_BY_BROKER' : (mandateDocSha256 ? 'CUSTODIED_ZERO_LEAK' : 'UPLOADED')),
            mandateValidatedByBroker: Boolean(snapshot.mandateValidatedByBroker || snapshot.mandate_validated_by_broker || row.mandate_status === 'VERIFIED_BY_BROKER' || inherited.status === 'VERIFIED_BY_BROKER'),
            uploadedAt: row.created_at,
          },
          viewerRole: isBrokerViewer ? 'BROKER' : (isRealSuperUser ? 'SUPER_ADMIN' : 'OWNER'),
          workflowStage: inquiryWorkflowStage,
          routeScope: {
            polName: row.pol_name,
            podName: row.pod_name,
            cargoQtyMt: row.cargo_qty_mt,
          }
        });

        const isOriginalUnlocked = mandateProof.isOriginalUnlocked;
        const returnedProofName = isOriginalUnlocked ? effectiveProofName : null;
        const returnedProofMime = isOriginalUnlocked ? effectiveProofMime : null;
        const returnedProofSize = isOriginalUnlocked ? effectiveProofSize : null;

        const mandateProofName = returnedProofName;
        const mandateProofMime = returnedProofMime;
        const mandateProofSize = returnedProofSize;

        return {
          id: row.id,
          charterer_cargo_id: row.id,
          chartererCargoId: row.id,
          cargo_source: 'charterer_portal',
          cargoSource: 'charterer_portal',
          shipper_plan_tier: isPro ? 'pro' : 'basic',
          shipperPlanTier: isPro ? 'pro' : 'basic',
          positionId: row.position_id,
          ownerOrgId: row.owner_org_id,
          chartererOrgId: row.charterer_org_id,
          chartererName: effectiveChartererName,
          chartererVettingStatus: row.charterer_vetting_status || 'VERIFIED',
          databridgeCompanyId: row.databridge_company_id || null,
          taxIdVat: effectiveTaxIdVat,
          countryCode: row.country_code || null,
          fiscalAddress: effectiveFiscalAddress,
          contactEmail: effectiveContactEmail,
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
          targetChannel,
          sourceType: isBrokerRfq ? 'BROKER_RFQ' : 'DIRECT_SHIPPER',
          brokerFixtureId,
          brokerUserId,
          brokerName,
          isBrokerRfq,
          hasMandateProof,
          is_active_cargo: isActiveCargo,
          shipper_role: shipperRole,
          verification_status: verificationStatus,
          target_channel: targetChannel,
          source_type: isBrokerRfq ? 'BROKER_RFQ' : 'DIRECT_SHIPPER',
          broker_fixture_id: brokerFixtureId,
          broker_user_id: brokerUserId,
          broker_name: brokerName,
          brokerLicenseVerified,
          broker_license_verified: brokerLicenseVerified,
          brokerLicenseMeta,
          broker_license_meta: brokerLicenseMeta,
          mandateVerificationState,
          mandate_verification_state: mandateVerificationState,
          mandateDocSha256Short,
          mandate_doc_sha256_short: mandateDocSha256Short,
          mandateType: row.mandate_type || inherited.mandateType || snapshot.mandateType || 'EXCLUSIVE_MANDATE',
          mandate_type: row.mandate_type || inherited.mandateType || snapshot.mandateType || 'EXCLUSIVE_MANDATE',
          mandateStatus: row.mandate_status || inherited.status || (mandateDocSha256 ? 'CUSTODIED_ZERO_LEAK' : 'UNATTACHED'),
          mandate_status: row.mandate_status || inherited.status || (mandateDocSha256 ? 'CUSTODIED_ZERO_LEAK' : 'UNATTACHED'),
          mandateProofName: returnedProofName,
          mandate_proof_name: returnedProofName,
          mandateDocName: returnedProofName,
          mandate_doc_name: returnedProofName,
          mandateProofMime: returnedProofMime,
          mandate_proof_mime: returnedProofMime,
          mandateProofSize: returnedProofSize,
          mandate_proof_size: returnedProofSize,
          mandateProofData: null,
          mandate_proof_data: null,
          mandateProof,
          mandate_proof: mandateProof,
          vettingSnapshot: snapshot,
          status: effectiveStatus, // 'PENDING' | 'QUOTED' | 'QUOTED_TO_BROKER' | 'COUNTER_OFFER' | 'ACCEPTED_PENDING_OWNER' | 'CONTACT_UNLOCKED' | 'DECLINED' | 'REJECTED'
          chartererResponseStatus: row.charterer_response_status || row.status,
          counterOfferRate: row.counter_offer_rate !== null && row.counter_offer_rate !== undefined ? Number(row.counter_offer_rate) : null,
          counterOfferNotes: row.counter_offer_notes || null,
          counterOfferAt: row.counter_offer_at || null,
          acceptedByChartererAt: row.accepted_by_charterer_at || null,
          contactUnlockedAt: isContactUnlocked ? (row.contact_unlocked_at || null) : null,
          contactUnlockedBy: isContactUnlocked ? (row.contact_unlocked_by || null) : null,
          ownerContactSnapshot: isContactUnlocked ? (row.owner_contact_snapshot || null) : null,
          chartererContactSnapshot: isContactUnlocked ? (row.charterer_contact_snapshot || null) : null,
          quotedFreightRate: snapshot.ownerDecision?.quoteFreightUsd ?? null,
          createdAt: row.created_at,
          vessel: {
            positionId: row.position_id,
            imoNumber: row.imo_number,
            vesselName,
            openPort: row.open_port,
            openDate: row.open_date ? String(row.open_date).slice(0, 10) : null,
            commercialStatus: row.commercial_status,
            dwtRangeLabel: row.dwt_range_label,
            dwt,
            vesselType,
            draftMeters,
          }
        };
      })).then((list) => list.filter(Boolean));

      // ------------------------------------------------------------------------
      // Integración Broker Desk (OPCIÓN A): Cargas de Invitados (GUEST_INVITE)
      // con aislamiento estricto BROKERS_ONLY. NUNCA se devuelven al Portal Armador.
      // ------------------------------------------------------------------------
      let guestInquiries: any[] = [];
      if (isBrokerViewer) {
        try {
          await pool.query(`
            CREATE TABLE IF NOT EXISTS open_cargoes (
              id serial PRIMARY KEY,
              pol_name text,
              pod_name text,
              tonnage numeric,
              status text,
              created_at timestamptz DEFAULT NOW(),
              cargo_source text,
              kyc_status text,
              shipper_plan_tier text,
              has_photos boolean,
              has_h18 boolean,
              company_name text,
              charterer_name text,
              email text,
              phone text,
              contact_name text,
              vat_id text,
              target_channel text,
              commodity text,
              stowage_factor numeric,
              laycan_from date,
              laycan_to date,
              load_rate numeric,
              discharge_rate numeric,
              terms text,
              geared_required boolean,
              protect_agency_nomination boolean,
              broker_commission_pct numeric,
              notes text,
              invite_id integer
            );
            ALTER TABLE open_cargoes ADD COLUMN IF NOT EXISTS target_channel text;
            ALTER TABLE open_cargoes ADD COLUMN IF NOT EXISTS cargo_source text;
            ALTER TABLE open_cargoes ADD COLUMN IF NOT EXISTS charterer_name text;
            ALTER TABLE open_cargoes ADD COLUMN IF NOT EXISTS company_name text;
            ALTER TABLE open_cargoes ADD COLUMN IF NOT EXISTS kyc_status text;
            ALTER TABLE open_cargoes ADD COLUMN IF NOT EXISTS shipper_plan_tier text;
            ALTER TABLE open_cargoes ADD COLUMN IF NOT EXISTS protect_agency_nomination boolean;
            ALTER TABLE open_cargoes ADD COLUMN IF NOT EXISTS broker_commission_pct numeric;
          `).catch(() => {});

          const openCargoRes = await pool.query(`
            SELECT 
              id,
              pol_name,
              pod_name,
              tonnage,
              commodity,
              stowage_factor,
              laycan_from,
              laycan_to,
              load_rate,
              discharge_rate,
              terms,
              geared_required,
              protect_agency_nomination,
              broker_commission_pct,
              notes,
              company_name,
              email,
              phone,
              contact_name,
              status,
              target_channel,
              charterer_name,
              kyc_status,
              shipper_plan_tier,
              cargo_source,
              created_at
            FROM open_cargoes
            WHERE cargo_source = 'GUEST_INVITE'
              AND status = 'OPEN'
              AND COALESCE(target_channel, 'BROKERS_ONLY') IN ('BROKERS_ONLY', 'BOTH')
            ORDER BY created_at DESC;
          `);

          const toIsoDate = (v: any) => !v ? null : (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));

          guestInquiries = (openCargoRes.rows || []).map((row: any) => {
            const rawId = String(row.id);
            const refId = rawId.startsWith('CRG-') ? rawId : `CRG-${rawId}`;
            const effectiveChartererName = row.charterer_name || row.company_name || 'Invitado (Magic Link)';
            const startIso = toIsoDate(row.laycan_from);
            const endIso = toIsoDate(row.laycan_to);

            return {
              id: refId,
              rawId: row.id,
              charterer_cargo_id: refId,
              chartererCargoId: refId,
              cargo_source: 'GUEST_INVITE',
              cargoSource: 'GUEST_INVITE',
              shipper_plan_tier: row.shipper_plan_tier || null,
              shipperPlanTier: row.shipper_plan_tier || null,
              positionId: null,
              ownerOrgId: null,
              chartererOrgId: null,
              chartererName: effectiveChartererName,
              chartererVettingStatus: row.kyc_status || 'VERIFIED',
              databridgeCompanyId: null,
              taxIdVat: null,
              countryCode: null,
              fiscalAddress: null,
              contactEmail: row.email || null,
              contactName: row.contact_name || null,
              phone: row.phone || null,
              kycLevel: row.kyc_status === 'VERIFIED' ? 1 : 0,
              kyc_level: row.kyc_status === 'VERIFIED' ? 1 : 0,
              kycStatus: row.kyc_status || 'VERIFIED',
              kyc_status: row.kyc_status || 'VERIFIED',
              kycValidUntil: null,
              cargoProduct: row.commodity || 'Granel',
              cargoQtyMt: Number(row.tonnage) || 0,
              polName: row.pol_name,
              podName: row.pod_name,
              laycanStart: startIso,
              laycanEnd: endIso,
              laydaysStartAt: startIso,
              cancellingAt: endIso,
              loadRateMtDay: row.load_rate !== null && row.load_rate !== undefined ? Number(row.load_rate) : null,
              dischargeRateMtDay: row.discharge_rate !== null && row.discharge_rate !== undefined ? Number(row.discharge_rate) : null,
              loadLaytimeTerms: row.terms || 'FIOS',
              dischargeLaytimeTerms: row.terms || 'FIOS',
              freightTerms: row.terms || 'FIOS',
              isActiveCargo: true,
              shipperRole: 'GUEST_SHIPPER',
              verificationStatus: 'GUEST_INVITE',
              targetChannel: row.target_channel || 'BROKERS_ONLY',
              target_channel: row.target_channel || 'BROKERS_ONLY',
              sourceType: 'GUEST_INVITE',
              source_type: 'GUEST_INVITE',
              brokerFixtureId: null,
              brokerUserId: null,
              brokerName: null,
              isBrokerRfq: false,
              hasMandateProof: false,
              is_active_cargo: true,
              shipper_role: 'GUEST_SHIPPER',
              verification_status: 'GUEST_INVITE',
              protect_agency_nomination: Boolean(row.protect_agency_nomination),
              protectAgencyNomination: Boolean(row.protect_agency_nomination),
              broker_commission_pct: row.broker_commission_pct !== null && row.broker_commission_pct !== undefined ? Number(row.broker_commission_pct) : null,
              stowage_factor: row.stowage_factor !== null && row.stowage_factor !== undefined ? Number(row.stowage_factor) : null,
              geared_required: Boolean(row.geared_required),
              notes: row.notes || null,
              vettingSnapshot: {},
              status: 'OPEN',
              chartererResponseStatus: 'OPEN',
              createdAt: row.created_at,
              created_at: row.created_at,
              vessel: null,
            };
          });
        } catch (ocErr) {
          console.warn('[owner-inquiries] Note querying open_cargoes for broker:', ocErr);
        }
      }

      const combinedInquiries = [...inquiries, ...guestInquiries];
      combinedInquiries.sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

      // Conteo real de PDAs recibidas por consulta (pdasCount)
      try {
        const inqIds = combinedInquiries.map((i: any) => String(i.id)).filter(Boolean);
        const fixIds = combinedInquiries.map((i: any) => String(i.brokerFixtureId || i.broker_fixture_id || '')).filter(Boolean);
        const allTargets = Array.from(new Set([
          ...inqIds,
          ...inqIds.map((id) => `INQ-${id}`),
          ...fixIds,
        ]));

        if (allTargets.length > 0) {
          const pdaCountRes = await pool.query(`
            SELECT fixture_id, COUNT(*)::int AS cnt
            FROM pda_owner_shares
            WHERE fixture_id = ANY($1)
            GROUP BY fixture_id;
          `, [allTargets]);

          const rowCounts: Record<string, number> = {};
          for (const r of pdaCountRes.rows) {
            rowCounts[String(r.fixture_id)] = Number(r.cnt || 0);
          }

          for (const inq of combinedInquiries) {
            const idStr = String(inq.id);
            const inqKey = `INQ-${idStr}`;
            const fixKey = String(inq.brokerFixtureId || inq.broker_fixture_id || '');
            const count = (rowCounts[idStr] || 0) + (rowCounts[inqKey] || 0) + (fixKey ? (rowCounts[fixKey] || 0) : 0);
            inq.pdasCount = count;
            inq.pdas_count = count;
          }
        } else {
          for (const inq of combinedInquiries) {
            inq.pdasCount = 0;
            inq.pdas_count = 0;
          }
        }
      } catch (pdaCntErr) {
        console.warn('[owner-inquiries] Note computing pdasCount:', pdaCntErr);
        for (const inq of combinedInquiries) {
          if (inq.pdasCount === undefined) {
            inq.pdasCount = 0;
            inq.pdas_count = 0;
          }
        }
      }

      // Sincronización de Historial de Recaps para Armador (Multi-Tenant & Zero-Leak)
      let portalRecaps: any[] = [];
      try {
        if (effectiveOrgId) {
          // 1. Fixture recaps vinculados a consultas pertenecientes a esta organización armadora
          const frRes = await pool.query(`
            SELECT fr.*, ci.pol_name, ci.pod_name, ci.cargo_product, ci.cargo_qty_mt, ci.freight_terms
            FROM fixture_recaps fr
            JOIN cargo_inquiries ci ON fr.inquiry_id = ci.id
            WHERE ci.owner_org_id = $1
            ORDER BY fr.updated_at DESC, fr.id DESC
            LIMIT 50;
          `, [effectiveOrgId]);

          // 2. Broker fixtures vinculados a consultas de esta organización con circuito de recap
          const bfRes = await pool.query(`
            SELECT bf.*
            FROM broker_fixtures bf
            JOIN cargo_inquiries ci ON (bf.charterer_cargo_id = ci.id::text OR bf.id::text = ci.broker_fixture_id::text)
            WHERE ci.owner_org_id = $1
              AND (bf.owner_recap_status IS NOT NULL OR bf.final_recap_sent_at IS NOT NULL)
            ORDER BY bf.updated_at DESC
            LIMIT 50;
          `, [effectiveOrgId]);

          const combinedRaw = [...(frRes.rows || []), ...(bfRes.rows || [])];
          const seenIds = new Set<string>();
          for (const raw of combinedRaw) {
            const sanitized = sanitizeRecapForPortal(raw, 'owner');
            if (sanitized && sanitized.id && !seenIds.has(String(sanitized.id))) {
              seenIds.add(String(sanitized.id));
              portalRecaps.push(sanitized);
            }
          }
        }
      } catch (err) {
        console.warn('[owner-inquiries] Note querying owner-scoped recaps:', err);
        portalRecaps = [];
      }

      return Response.json({
        success: true,
        organizationId: effectiveOrgId,
        inquiries: combinedInquiries,
        recaps: portalRecaps,
        stats: {
          total: combinedInquiries.length,
          pending: combinedInquiries.filter((i: any) => i.status === 'PENDING' || i.status === 'OPEN').length,
          quoted: combinedInquiries.filter((i: any) => i.status === 'QUOTED').length,
          counterOffer: combinedInquiries.filter((i: any) => i.status === 'COUNTER_OFFER').length,
          acceptedPendingOwner: combinedInquiries.filter((i: any) => i.status === 'ACCEPTED_PENDING_OWNER').length,
          contactUnlocked: combinedInquiries.filter((i: any) => i.status === 'CONTACT_UNLOCKED').length,
          declined: combinedInquiries.filter((i: any) => i.status === 'DECLINED').length,
          rejected: combinedInquiries.filter((i: any) => i.status === 'REJECTED').length,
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

      // Multi-tenant check: strict 403 on cross-organization access (exempting verified brokers/admins on broker actions)
      if (!canActAsBroker && !checkTenantAccess(session, existing.owner_org_id)) {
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

      const action = String(body.action || body.commercial_action || '').trim().toLowerCase();
      const decision = String(body.decision || body.status || '').trim().toUpperCase();

      // Action: validate_mandate / verify_mandate (Broker validates mandate for owners)
      if (action === 'validate_mandate' || action === 'verify_mandate' || action === 'validate_mandate_proof') {
        if (!canActAsBroker) {
          return Response.json({
            success: false,
            error: t('Acceso denegado: Solo el Bróker o Administrador puede validar mandatos de carga (HTTP 403 Forbidden).')
          }, { status: 403 });
        }

        const updatedSnapshot = {
          ...(existing.vetting_snapshot_json || {}),
          mandateValidatedByBroker: true,
          mandateValidatedAt: new Date().toISOString(),
          mandateValidatedByUserId: session.userId || null,
        };

        const updateRes = await pool.query(`
          UPDATE cargo_inquiries
          SET mandate_status = 'VERIFIED_BY_BROKER',
              vetting_snapshot_json = $2::jsonb
          WHERE id = $1
          RETURNING *;
        `, [inquiryId, JSON.stringify(updatedSnapshot)]);

        const fixId = existing.broker_fixture_id || existing.vetting_snapshot_json?.brokerFixtureId;
        const srcInqId = existing.vetting_snapshot_json?.sourceInquiryId || existing.vetting_snapshot_json?.clonedFromInquiryId || existing.vetting_snapshot_json?.parentInquiryId;

        // Synchronize source inquiry and all linked armador inquiries
        try {
          if (srcInqId) {
            await pool.query(`
              UPDATE cargo_inquiries
              SET mandate_status = 'VERIFIED_BY_BROKER',
                  vetting_snapshot_json = jsonb_set(COALESCE(vetting_snapshot_json, '{}'::jsonb), '{mandateValidatedByBroker}', 'true'::jsonb, true)
              WHERE id::text = $1;
            `, [String(srcInqId)]);
          }

          await pool.query(`
            UPDATE cargo_inquiries
            SET mandate_status = 'VERIFIED_BY_BROKER',
                vetting_snapshot_json = jsonb_set(COALESCE(vetting_snapshot_json, '{}'::jsonb), '{mandateValidatedByBroker}', 'true'::jsonb, true)
            WHERE (broker_fixture_id::text = $1 AND $1 <> '')
               OR vetting_snapshot_json->>'brokerFixtureId' = $1
               OR vetting_snapshot_json->>'sourceInquiryId' = $2
               OR vetting_snapshot_json->>'clonedFromInquiryId' = $2
               OR vetting_snapshot_json->>'parentInquiryId' = $2
               OR id::text = $2;
          `, [String(fixId || ''), String(srcInqId || inquiryId)]);

          if (fixId) {
            await pool.query(`
              UPDATE broker_private_orders
              SET mandate_status = 'VERIFIED_BY_BROKER'
              WHERE id::text = $1;
            `, [String(fixId)]);
          }
        } catch (syncErr) {
          console.warn('[owner-inquiries] Notice syncing mandate validation across linked inquiries:', syncErr);
        }

        return Response.json({
          success: true,
          message: t('Mandato de carga validado para armadores exitosamente.'),
          inquiry: updateRes.rows[0],
        }, {
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store',
          }
        });
      }

      // Action: link_broker_rfq -> Clona datos técnicos e inserta nueva fila independiente para este armador
      if (action === 'link_broker_rfq') {
        if (!canActAsBroker) {
          return Response.json({
            success: false,
            error: t('Acceso denegado: Solo el Bróker o Administrador puede vincular solicitudes a la flota (HTTP 403 Forbidden).')
          }, { status: 403 });
        }
        const brokerFixId = body.brokerFixtureId || body.broker_fixture_id;
        const brokerUserId = body.brokerUserId || body.broker_user_id || session.userId || null;
        const brokerDisplayName = body.brokerName || body.broker_name || body.brokerDisplayName || body.broker_display_name || 'Mesa Bróker Verificada';
        const targetPosId = body.position_id || body.positionId || existing.position_id;
        const targetOwnerOrgId = body.owner_org_id || body.ownerOrgId || existing.owner_org_id;

        // 1. Evitar duplicados si ya existe una fila con ese mismo broker_fixture_id
        if (brokerFixId) {
          const dupRes = await pool.query(`
            SELECT * FROM cargo_inquiries 
            WHERE broker_fixture_id::text = $1 OR vetting_snapshot_json->>'brokerFixtureId' = $1
            LIMIT 1;
          `, [String(brokerFixId)]);
          if (dupRes.rows.length > 0) {
            return Response.json({
              success: true,
              message: t('Solicitud vinculada a Mesa Bróker ya existente.'),
              inquiry: dupRes.rows[0],
            }, {
              headers: {
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'no-store',
              }
            });
          }
        }

        // Mandate document processing & SHA-256 custody calculation
        const rawMandateBase64 = String(body.mandateDocBase64 || body.mandate_doc_base64 || body.mandateProofData || body.mandate_proof_data || '').trim();
        const mandateFilename = String(body.mandateDocFilename || body.mandate_doc_filename || body.mandateProofName || body.mandate_proof_name || existing.mandate_proof_name || 'mandate.pdf').trim();
        let mandateType = String(body.mandateType || body.mandate_type || existing.mandate_type || 'EXCLUSIVE_MANDATE').trim().toUpperCase();

        let mandateDocSha256: string | null = existing.mandate_doc_sha256 || null;
        let mandateStatus = existing.mandate_status || (existing.mandate_doc_sha256 ? 'CUSTODIED_ZERO_LEAK' : 'UNATTACHED');
        let mandateProofData: string | null = existing.mandate_proof_data || null;
        let mandateProofName: string | null = existing.mandate_proof_name || null;
        let mandateProofMime: string | null = existing.mandate_proof_mime || 'application/pdf';
        let mandateProofSize: number | null = existing.mandate_proof_size != null ? Number(existing.mandate_proof_size) : null;

        const privateOrderId = body.privateOrderId || body.private_order_id;
        if ((!mandateProofData || !mandateDocSha256) && privateOrderId) {
          try {
            const bpoRes = await pool.query(
              `SELECT mandate_type, mandate_doc_sha256, mandate_status, mandate_doc_name, mandate_doc_mime, mandate_doc_size FROM broker_private_orders WHERE id::text = $1 AND broker_user_id::text = $2 LIMIT 1;`,
              [String(privateOrderId), String(brokerUserId)]
            );
            if (bpoRes.rows.length > 0) {
              const bpo = bpoRes.rows[0];
              if (bpo.mandate_doc_sha256) {
                mandateDocSha256 = bpo.mandate_doc_sha256;
                mandateStatus = bpo.mandate_status || 'CUSTODIED_ZERO_LEAK';
                if (bpo.mandate_type) mandateType = bpo.mandate_type;
                if (bpo.mandate_doc_name) mandateProofName = bpo.mandate_doc_name;
                if (bpo.mandate_doc_mime) mandateProofMime = bpo.mandate_doc_mime;
                if (bpo.mandate_doc_size != null) mandateProofSize = Number(bpo.mandate_doc_size);
              }
              try {
                const bpoDataRes = await pool.query('SELECT mandate_doc_data FROM broker_private_orders WHERE id::text = $1 LIMIT 1;', [String(privateOrderId)]);
                if (bpoDataRes.rows[0]?.mandate_doc_data) {
                  mandateProofData = bpoDataRes.rows[0].mandate_doc_data;
                }
              } catch (_) {}
            }
          } catch (bpoErr) {
            console.warn('[owner-inquiries] Error resolving private order mandate proof:', bpoErr);
          }
        }

        // Resolver desde carga origen si la actual tenía el mandato vacío pero enlazado
        if (!mandateProofData && !mandateDocSha256) {
          const inherited = await resolveInheritedMandate(pool, existing, existing.vetting_snapshot_json);
          if (inherited.proofData || inherited.docSha256) {
            mandateProofData = inherited.proofData;
            mandateProofName = inherited.proofName;
            mandateProofMime = inherited.proofMime;
            mandateProofSize = inherited.proofSize;
            mandateDocSha256 = inherited.docSha256;
            mandateStatus = inherited.status || mandateStatus;
            mandateType = inherited.mandateType || mandateType;
          }
        }

        if (rawMandateBase64) {
          const isAllowedName = /\.(pdf|png|jpe?g)$/i.test(mandateFilename);
          const isAllowedMime = /^data:(application\/pdf|image\/(png|jpe?g));base64,/i.test(rawMandateBase64);
          if (isAllowedName || isAllowedMime || !mandateFilename) {
            const cleanBase64 = rawMandateBase64.replace(/^data:[^;]+;base64,/, '').trim();
            const buf = Buffer.from(cleanBase64, 'base64');
            if (buf.length <= 5 * 1024 * 1024) {
              mandateDocSha256 = crypto.createHash('sha256').update(buf).digest('hex');
              mandateStatus = 'CUSTODIED_ZERO_LEAK';
              mandateProofData = rawMandateBase64;
              mandateProofName = mandateFilename || `mandato_${mandateDocSha256.slice(0, 8)}.pdf`;
              mandateProofSize = buf.length;
              if (/\.png$/i.test(mandateFilename)) mandateProofMime = 'image/png';
              else if (/\.jpe?g$/i.test(mandateFilename)) mandateProofMime = 'image/jpeg';
              else mandateProofMime = 'application/pdf';
            }
          }
        }

        if (!mandateDocSha256 && mandateProofData) {
          try {
            const clean = String(mandateProofData).replace(/^data:[^;]+;base64,/, '').trim();
            if (clean) {
              mandateDocSha256 = crypto.createHash('sha256').update(Buffer.from(clean, 'base64')).digest('hex');
            }
          } catch (_) {}
        }

        // 2. Clonar snapshot y datos técnicos con trazabilidad completa de carga origen
        let currentSnapshot = existing.vetting_snapshot_json || {};
        if (typeof currentSnapshot !== 'object') currentSnapshot = {};
        const clonedSnapshot = {
          ...currentSnapshot,
          sourceType: 'BROKER_RFQ',
          source_type: 'BROKER_RFQ',
          sourceInquiryId: existing.id,
          source_inquiry_id: existing.id,
          parentInquiryId: existing.id,
          parent_inquiry_id: existing.id,
          clonedFromInquiryId: existing.id,
          cloned_from_inquiry_id: existing.id,
          brokerFixtureId: brokerFixId,
          broker_fixture_id: brokerFixId,
          brokerUserId,
          broker_user_id: brokerUserId,
          brokerName: brokerDisplayName,
          broker_name: brokerDisplayName,
          brokerDisplayName,
          broker_display_name: brokerDisplayName,
          mandateType,
          mandateDocSha256,
          mandateStatus,
          linkedAt: new Date().toISOString(),
        };

        const targetCh = existing.target_channel || currentSnapshot.targetChannel || 'BROKERS_ONLY';

        const insertRes = await pool.query(`
          INSERT INTO cargo_inquiries (
            position_id, owner_org_id, charterer_org_id, cargo_product, cargo_qty_mt,
            pol_name, pod_name, laycan_start, laycan_end,
            load_rate_mt_day, discharge_rate_mt_day, load_laytime_terms, discharge_laytime_terms, freight_terms,
            mandate_proof_data, mandate_proof_mime, mandate_proof_name, mandate_proof_size,
            vetting_snapshot_json, status, target_channel, source_type,
            broker_fixture_id, broker_user_id, broker_display_name,
            mandate_type, mandate_doc_sha256, mandate_status
          ) VALUES (
            $1, $2, $3, $4, $5,
            $6, $7, $8, $9,
            $10, $11, $12, $13, $14,
            $15, $16, $17, $18,
            $19::jsonb, 'PENDING', $20, 'BROKER_RFQ',
            $21, $22, $23,
            $24, $25, $26
          ) RETURNING *;
        `, [
          targetPosId,
          targetOwnerOrgId,
          existing.charterer_org_id,
          existing.cargo_product,
          existing.cargo_qty_mt,
          existing.pol_name,
          existing.pod_name,
          existing.laycan_start,
          existing.laycan_end,
          existing.load_rate_mt_day,
          existing.discharge_rate_mt_day,
          existing.load_laytime_terms,
          existing.discharge_laytime_terms,
          existing.freight_terms,
          mandateProofData,
          mandateProofMime,
          mandateProofName,
          mandateProofSize,
          JSON.stringify(clonedSnapshot),
          targetCh,
          brokerFixId,
          brokerUserId,
          brokerDisplayName,
          mandateType,
          mandateDocSha256,
          mandateStatus
        ]);

        return Response.json({
          success: true,
          message: t('Solicitud vinculada a Mesa Bróker creada exitosamente.'),
          inquiry: insertRes.rows[0],
        }, {
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store',
          }
        });
      }

      // Action: quote_to_broker / decision: QUOTED_TO_BROKER
      if (action === 'quote_to_broker' || decision === 'QUOTED_TO_BROKER') {
        const rawQuote = body.quote_freight_usd ?? body.quoteFreightUsd ?? body.quoted_freight_rate ?? body.quotedFreightRate ?? body.freight_rate ?? body.freightRate ?? body.rate ?? body.owner_quoted_rate_usd;
        const quoteFreightUsd = rawQuote !== undefined && rawQuote !== null && !isNaN(Number(rawQuote)) ? Number(rawQuote) : null;
        const brokerFixId = body.brokerFixtureId || body.broker_fixture_id || existing.broker_fixture_id || existing.vetting_snapshot_json?.brokerFixtureId;
        const notes = body.owner_quote_notes || body.owner_quoted_notes || body.notes || 'Cotización formal enviada exclusivamente al Bróker (Doble Ciego)';
        const vesselName = body.linked_vessel_name || body.vessel_name || body.vesselName || body.selected_vessel_name || null;
        const vesselImo = body.linked_vessel_imo || body.vessel_imo || body.vesselImo || body.selected_imo || null;

        let currentSnapshot = existing.vetting_snapshot_json || {};
        if (typeof currentSnapshot !== 'object') currentSnapshot = {};
        currentSnapshot = {
          ...currentSnapshot,
          ownerDecision: {
            decision: 'QUOTED_TO_BROKER',
            decidedAt: new Date().toISOString(),
            decidedByUserId: session.userId,
            decidedByEmail: session.email,
            notes,
            quoteFreightUsd,
            brokerFixtureId: brokerFixId,
            selectedPositionId: body.selected_position_id || body.selectedPositionId || existing.position_id,
            selectedImo: vesselImo || undefined,
            vesselName: vesselName || undefined,
          }
        };

        const updateRes = await pool.query(`
          UPDATE cargo_inquiries
          SET 
            status = 'QUOTED',
            counter_offer_rate = COALESCE($1, counter_offer_rate),
            counter_offer_notes = $2,
            counter_offer_at = NOW(),
            vetting_snapshot_json = $3::jsonb
          WHERE id = $4
          RETURNING *;
        `, [quoteFreightUsd, notes, JSON.stringify(currentSnapshot), inquiryId]);

        let brokerFixtureUpdated = false;
        const targetFixId = brokerFixId || existing.broker_fixture_id || existing.vetting_snapshot_json?.brokerFixtureId;
        if (targetFixId || inquiryId) {
          try {
            const bfRes = await pool.query(`
              UPDATE broker_fixtures
              SET 
                owner_quoted_rate_usd = $1,
                owner_quote_notes = $2,
                owner_quoted_at = NOW(),
                owner_confirmed_at = NOW(),
                linked_vessel_name = COALESCE($3, linked_vessel_name),
                linked_vessel_imo = COALESCE($4, linked_vessel_imo),
                vessel_name = COALESCE($3, vessel_name),
                vessel_imo = COALESCE($4, vessel_imo),
                blind_status = 'owner_quoted',
                status = 'QUOTED_TO_BROKER'
              WHERE id::text = $5::text
                 OR owner_inquiry_id::text = $6::text
                 OR charterer_cargo_id::text = $6::text;
            `, [quoteFreightUsd, notes, vesselName, vesselImo, String(targetFixId || ''), String(inquiryId)]);
            if (bfRes.rowCount && bfRes.rowCount > 0) {
              brokerFixtureUpdated = true;
            }
          } catch (bfErr: any) {
            console.warn('[owner-inquiries] Note updating broker_fixtures in pool:', bfErr?.message || bfErr);
          }

          // Upstream DataBridge synchronization
          try {
            const apiOrigin = process.env.DATABRIDGE_API_URL || process.env.DATABRIDGE_ORIGIN || process.env.DATA_BRIDGE_PROXY_ORIGIN || 'https://calm-shortbread-55bcfc.netlify.app';
            const apiKey = process.env.DATABRIDGE_API_KEY || '';
            const bridgeHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
            if (apiKey) bridgeHeaders['x-api-key'] = apiKey;

            if (targetFixId) {
              await fetch(`${apiOrigin}/api/broker-fixtures`, {
                method: 'PATCH',
                headers: bridgeHeaders,
                body: JSON.stringify({
                  id: targetFixId,
                  owner_quoted_rate_usd: quoteFreightUsd,
                  owner_quote_notes: notes,
                  linked_vessel_name: vesselName,
                  linked_vessel_imo: vesselImo,
                  vessel_name: vesselName,
                  vessel_imo: vesselImo,
                  blind_status: 'owner_quoted',
                  status: 'QUOTED_TO_BROKER',
                }),
                signal: AbortSignal.timeout(2500),
              }).catch(() => null);
            }
          } catch (_) {}
        }

        return Response.json({
          success: true,
          message: t('Cotización enviada exclusivamente al Bróker (Doble Ciego).'),
          inquiry: {
            ...updateRes.rows[0],
            status: 'QUOTED_TO_BROKER',
          },
          brokerFixtureUpdated,
        }, {
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store',
          }
        });
      }

      // 1. Action: unlock_contact
      if (action === 'unlock_contact' || decision === 'UNLOCK_CONTACT') {
        if (existing.status !== 'ACCEPTED_PENDING_OWNER' && existing.status !== 'COUNTER_OFFER' && existing.status !== 'CONTACT_UNLOCKED') {
          return Response.json({
            success: false,
            error: t('Solo se puede desbloquear contacto si la oferta fue aceptada por el cargador o se acepta una contraoferta.')
          }, { status: 400 });
        }

        // Build real owner contact snapshot
        const ownerOrgRes = await pool.query('SELECT name, contact_email FROM organizations WHERE id = $1;', [existing.owner_org_id]);
        const ownerUserRes = await pool.query('SELECT full_name, email FROM users WHERE organization_id = $1 LIMIT 1;', [existing.owner_org_id]);
        let vesselName = `M/V IMO ${existing.imo_number || ''}`.trim();
        const posRes = await pool.query('SELECT imo_number FROM owner_vessel_positions WHERE id = $1;', [existing.position_id]);
        const imoNum = posRes.rows[0]?.imo_number || existing.imo_number;
        if (imoNum) {
          const vm = await pool.query('SELECT vessel_name FROM vessels_master WHERE imo_number = $1 LIMIT 1;', [parseInt(String(imoNum), 10)]);
          if (vm.rows[0]?.vessel_name) vesselName = vm.rows[0].vessel_name;
        }

        const ownerContactSnapshot = {
          companyName: ownerOrgRes.rows[0]?.name || session.orgName || 'Armador pendiente de asignar',
          contactName: ownerUserRes.rows[0]?.full_name || session.fullName || 'Responsable de Flota',
          email: ownerUserRes.rows[0]?.email || ownerOrgRes.rows[0]?.contact_email || session.email || 'Sin contacto registrado',
          phone: ownerOrgRes.rows[0]?.contact_phone || 'Sin teléfono registrado',
          vesselName,
        };

        // Build real charterer contact snapshot
        const chartOrgRes = await pool.query('SELECT name, contact_email FROM organizations WHERE id = $1;', [existing.charterer_org_id]);
        const chartUserRes = await pool.query('SELECT full_name, email FROM users WHERE organization_id = $1 LIMIT 1;', [existing.charterer_org_id]);

        const chartererContactSnapshot = {
          companyName: chartOrgRes.rows[0]?.name || 'Fletador verificado',
          contactName: chartUserRes.rows[0]?.full_name || 'Departamento de Fletamento',
          email: chartUserRes.rows[0]?.email || chartOrgRes.rows[0]?.contact_email || 'Sin contacto registrado',
          phone: chartOrgRes.rows[0]?.contact_phone || 'Sin teléfono registrado',
        };

        let currentSnapshot = existing.vetting_snapshot_json || {};
        if (typeof currentSnapshot !== 'object') currentSnapshot = {};
        currentSnapshot = {
          ...currentSnapshot,
          ownerDecision: {
            decision: 'CONTACT_UNLOCKED',
            decidedAt: new Date().toISOString(),
            decidedByUserId: session.userId,
            decidedByEmail: session.email,
            notes: body.notes || 'Contacto directo autorizado por armador tras aceptación de oferta/contraoferta.',
            quoteFreightUsd: (existing.status === 'COUNTER_OFFER' && existing.counter_offer_rate != null)
              ? Number(existing.counter_offer_rate)
              : (currentSnapshot.ownerDecision?.quoteFreightUsd != null
                ? Number(currentSnapshot.ownerDecision.quoteFreightUsd)
                : (existing.counter_offer_rate != null ? Number(existing.counter_offer_rate) : null)),
          }
        };

        const updateRes = await pool.query(`
          UPDATE cargo_inquiries
          SET 
            status = 'CONTACT_UNLOCKED',
            charterer_response_status = 'CONTACT_UNLOCKED',
            contact_unlocked_at = NOW(),
            contact_unlocked_by = $1,
            owner_contact_snapshot = $2::jsonb,
            charterer_contact_snapshot = $3::jsonb,
            vetting_snapshot_json = $4::jsonb
          WHERE id = $5
          RETURNING *;
        `, [
          session.userId || session.email || 'Armador',
          JSON.stringify(ownerContactSnapshot),
          JSON.stringify(chartererContactSnapshot),
          JSON.stringify(currentSnapshot),
          inquiryId
        ]);

        const updated = {
          ...updateRes.rows[0],
          contactUnlockedAt: updateRes.rows[0].contact_unlocked_at,
          contactUnlockedBy: updateRes.rows[0].contact_unlocked_by,
          chartererContactSnapshot: updateRes.rows[0].charterer_contact_snapshot,
          ownerContactSnapshot: updateRes.rows[0].owner_contact_snapshot,
          quotedFreightRate: currentSnapshot.ownerDecision?.quoteFreightUsd ?? null,
          quoted_freight_rate: currentSnapshot.ownerDecision?.quoteFreightUsd ?? null,
        };

        return Response.json({
          success: true,
          message: t('Contacto directo desbloqueado exitosamente. Datos de contacto mutuos habilitados.'),
          inquiry: updated,
          ownerContactSnapshot,
          chartererContactSnapshot,
        }, {
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          }
        });
      }

      // 2. Action: requote_counter
      if (action === 'requote_counter' || decision === 'REQUOTE_COUNTER') {
        if (existing.status !== 'COUNTER_OFFER') {
          return Response.json({
            success: false,
            error: t('Solo se puede recotizar sobre solicitudes en estado CONTRAOFERTA (COUNTER_OFFER).')
          }, { status: 400 });
        }

        const rawQuote = body.quote_freight_usd ?? body.quoteFreightUsd ?? body.freight_rate ?? body.freightRate ?? body.quoted_freight_rate ?? body.quotedFreightRate ?? body.rate;
        const quoteFreightUsd = Number(rawQuote);
        if (rawQuote === undefined || rawQuote === null || isNaN(quoteFreightUsd) || !isFinite(quoteFreightUsd) || quoteFreightUsd <= 0) {
          return Response.json({
            success: false,
            error: t('El flete de la nueva cotización debe ser un número mayor a 0 USD.')
          }, { status: 400 });
        }

        let currentSnapshot = existing.vetting_snapshot_json || {};
        if (typeof currentSnapshot !== 'object') currentSnapshot = {};
        currentSnapshot = {
          ...currentSnapshot,
          ownerDecision: {
            decision: 'QUOTED',
            decidedAt: new Date().toISOString(),
            decidedByUserId: session.userId,
            decidedByEmail: session.email,
            notes: body.notes || 'Nueva cotización firme tras contraoferta del cargador',
            quoteFreightUsd,
          }
        };

        const updateRes = await pool.query(`
          UPDATE cargo_inquiries
          SET 
            status = 'QUOTED',
            charterer_response_status = 'QUOTED',
            vetting_snapshot_json = $1::jsonb
          WHERE id = $2
          RETURNING *;
        `, [JSON.stringify(currentSnapshot), inquiryId]);

        const updated = {
          ...updateRes.rows[0],
          contactUnlockedAt: updateRes.rows[0].contact_unlocked_at,
          contactUnlockedBy: updateRes.rows[0].contact_unlocked_by,
          chartererContactSnapshot: updateRes.rows[0].charterer_contact_snapshot,
          ownerContactSnapshot: updateRes.rows[0].owner_contact_snapshot,
          quotedFreightRate: currentSnapshot.ownerDecision?.quoteFreightUsd ?? null,
          quoted_freight_rate: currentSnapshot.ownerDecision?.quoteFreightUsd ?? null,
        };

        return Response.json({
          success: true,
          message: t('Nueva cotización enviada al cargador con éxito.'),
          inquiry: updated,
        }, {
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          }
        });
      }

      // 3. Action: reject_after_response
      if (action === 'reject_after_response' || decision === 'REJECT_AFTER_RESPONSE') {
        let currentSnapshot = existing.vetting_snapshot_json || {};
        if (typeof currentSnapshot !== 'object') currentSnapshot = {};
        currentSnapshot = {
          ...currentSnapshot,
          ownerDecision: {
            decision: 'REJECTED',
            decidedAt: new Date().toISOString(),
            decidedByUserId: session.userId,
            decidedByEmail: session.email,
            notes: body.notes || 'Rechazado por el armador tras respuesta del cargador.',
          }
        };

        const updateRes = await pool.query(`
          UPDATE cargo_inquiries
          SET 
            status = 'REJECTED',
            charterer_response_status = 'REJECTED',
            vetting_snapshot_json = $1::jsonb
          WHERE id = $2
          RETURNING *;
        `, [JSON.stringify(currentSnapshot), inquiryId]);

        const updated = {
          ...updateRes.rows[0],
          contactUnlockedAt: updateRes.rows[0].contact_unlocked_at,
          contactUnlockedBy: updateRes.rows[0].contact_unlocked_by,
          chartererContactSnapshot: updateRes.rows[0].charterer_contact_snapshot,
          ownerContactSnapshot: updateRes.rows[0].owner_contact_snapshot,
          quotedFreightRate: currentSnapshot.ownerDecision?.quoteFreightUsd ?? null,
          quoted_freight_rate: currentSnapshot.ownerDecision?.quoteFreightUsd ?? null,
        };

        return Response.json({
          success: true,
          message: t('Solicitud rechazada sin revelar datos de contacto.'),
          inquiry: updated,
        }, {
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          }
        });
      }

      // 4. Standard decision: QUOTED or REJECTED
      if (!['QUOTED', 'REJECTED'].includes(decision)) {
        return Response.json({
          success: false,
          error: t(`Decisión o acción no válida: "${body.action || decision}". Se requiere "QUOTED", "REJECTED", "unlock_contact", "requote_counter" o "reject_after_response".`)
        }, { status: 400 });
      }

      const rawQuote = body.quote_freight_usd ?? body.quoteFreightUsd ?? body.quoted_freight_rate ?? body.quotedFreightRate ?? body.freight_rate ?? body.freightRate ?? body.rate;
      const quoteFreightUsd = rawQuote !== undefined && rawQuote !== null && !isNaN(Number(rawQuote)) ? Number(rawQuote) : null;

      const rawPosId = body.selected_position_id ?? body.selectedPositionId ?? body.position_id ?? body.positionId;
      const rawImo = body.selected_imo ?? body.selectedImo ?? body.imo_number ?? body.imoNumber;

      let resolvedPositionId = existing.position_id;
      let chosenVesselName: string | null = null;
      let chosenDwtLabel: string | null = null;

      if (rawPosId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(rawPosId))) {
        const checkPos = await pool.query(
          'SELECT p.id, p.imo_number, p.dwt_range_label, vm.vessel_name FROM owner_vessel_positions p LEFT JOIN vessels_master vm ON p.imo_number::text = vm.imo_number::text WHERE p.id = $1 AND p.organization_id = $2 LIMIT 1;',
          [rawPosId, existing.owner_org_id]
        );
        if (checkPos.rows.length > 0) {
          resolvedPositionId = checkPos.rows[0].id;
          chosenVesselName = checkPos.rows[0].vessel_name || `M/V IMO ${checkPos.rows[0].imo_number}`;
          chosenDwtLabel = checkPos.rows[0].dwt_range_label;
        }
      } else if (rawImo) {
        const checkImo = await pool.query(
          'SELECT p.id, p.imo_number, p.dwt_range_label, vm.vessel_name FROM owner_vessel_positions p LEFT JOIN vessels_master vm ON p.imo_number::text = vm.imo_number::text WHERE p.imo_number = $1 AND p.organization_id = $2 LIMIT 1;',
          [String(rawImo).trim(), existing.owner_org_id]
        );
        if (checkImo.rows.length > 0) {
          resolvedPositionId = checkImo.rows[0].id;
          chosenVesselName = checkImo.rows[0].vessel_name || `M/V IMO ${checkImo.rows[0].imo_number}`;
          chosenDwtLabel = checkImo.rows[0].dwt_range_label;
        }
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
            quoteFreightUsd,
            selectedPositionId: resolvedPositionId,
            selectedImo: rawImo || undefined,
            vesselName: chosenVesselName || undefined,
            dwtRangeLabel: chosenDwtLabel || undefined,
          }
        };
      }

      const updateRes = await pool.query(`
        UPDATE cargo_inquiries
        SET 
          status = $1,
          charterer_response_status = $1,
          vetting_snapshot_json = $2::jsonb,
          position_id = $3
        WHERE id = $4
        RETURNING *;
      `, [decision, JSON.stringify(currentSnapshot), resolvedPositionId, inquiryId]);

      const updated = updateRes.rows[0];

      return Response.json({
        success: true,
        message: decision === 'QUOTED'
          ? t('Consulta de carga marcada como COTIZADA (QUOTED) exitosamente.')
          : t('Consulta de carga RECHAZADA (REJECTED) exitosamente.'),
        inquiry: updated,
      }, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        }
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
    '/api/v1/owner/inquiries/:id/action',
    '/api/v1/owner/inquiries/:id/trust',
    '/api/v1/owner/inquiries/:id/proof',
    '/api/v1/owner/inquiries/:id',
  ],
};

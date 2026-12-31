import type { Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import {
  extractOwnerSession,
  authenticateOwnerRequest,
  ensureSeedData,
  DEMO_CHARTERER_ORG_ID,
} from './_shared/owner-auth-helper.js';
import { resolveChartererPlanCapabilities, CARGO_PUBLISHER_60 } from './_shared/plan-capabilities.js';
import {
  ALLOWED_LAYTIME_TERMS,
  ALLOWED_FREIGHT_TERMS,
  isValidLaytimeTerms,
  normalizeLaytimeTerms,
  isValidFreightTerms,
  normalizeFreightTerms,
} from './_shared/charter-terms.js';
import { resolveRequestLang, tBackend } from './_shared/backend-i18n.js';

export const ALLOWED_MANDATE_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
export const MAX_MANDATE_PROOF_SIZE_BYTES = 3 * 1024 * 1024; // 3 MB

export function isLiquidCargo(productName: string): boolean {
  if (!productName) return false;
  const p = String(productName).toLowerCase();
  const pattern = /\b(crude?|crudo|petr[oó]leo|petroleum|gasoline|gasolina|gasoil|diesel|fuel|lubricant|chemicals?|acids?|biofuel|bitumen|asphalt|asfalto|naphtha|nafta|gas|lng|lpg|condensate|sludge|bunkers?|cpp|dpp|liquids?|l[ií]quidos?|hidrocarburos?|qu[ií]mic[ao]s?|metanol|ethanol)\b|\boil\b/i;
  return pattern.test(p);
}

export function parseDwtNumber(dwtVal: any, dwtLabel?: string): number {
  if (dwtVal !== undefined && dwtVal !== null) {
    const num = Number(dwtVal);
    if (!isNaN(num) && num > 0) return num;
  }
  if (!dwtLabel) return 0;
  const matchK = String(dwtLabel).match(/(\d+(?:\.\d+)?)\s*k/i);
  if (matchK) return parseFloat(matchK[1]) * 1000;
  const matchNum = String(dwtLabel).match(/(\d[\d,\.]+)\s*(?:mt|dwt)/i);
  if (matchNum) return parseFloat(matchNum[1].replace(/,/g, ''));
  return 0;
}

export function evaluateVesselCompatibility(
  cargoIsLiquid: boolean,
  cargoQty: number,
  vesselType: string,
  dwt: number,
  commercialStatus: string,
  dwtLabel: string = '',
  notes: string = ''
): {
  isTypeCompatible: boolean;
  hasSufficientDwt: boolean;
  isOpen: boolean;
  tier: number;
  incompatibilityReason?: string;
} {
  const combined = `${vesselType || ''} ${dwtLabel || ''} ${notes || ''}`.toLowerCase();
  const isTanker = /tanker|chemical|oil|bunker|crude|cpp|dpp/i.test(combined);
  const isBulkerOrGeneral = /bulk|general cargo|mini-bulker|mini bulker|multipurpose|mpp|cement|coaster|box hold/i.test(combined);

  let isTypeCompatible = true;
  let reason: string | undefined = undefined;

  if (cargoIsLiquid) {
    if (!isTanker && isBulkerOrGeneral) {
      isTypeCompatible = false;
      reason = 'Buque de carga seca no apto para graneles líquidos o químicos';
    }
  } else {
    // Dry cargo (cemento, big bags, trigo, clinker, minerales, etc.)
    if (isTanker) {
      isTypeCompatible = false;
      reason = 'Tanker / Petrolero no apto para carga seca o granel';
    } else if (!isBulkerOrGeneral && combined.includes('tanker')) {
      isTypeCompatible = false;
      reason = 'Tanker no apto para carga seca';
    }
  }

  const requiredDwt = cargoQty * 1.05;
  const hasSufficientDwt = dwt > 0 ? (dwt >= requiredDwt || dwt >= cargoQty) : true;
  if (isTypeCompatible && !hasSufficientDwt) {
    reason = `DWT insuficiente (${dwt ? dwt.toLocaleString() + ' MT' : 'N/D'} < ${Math.round(requiredDwt).toLocaleString()} MT requeridos)`;
  }

  const isOpen = commercialStatus === 'OPEN';

  let tier = 4;
  if (isTypeCompatible && hasSufficientDwt && isOpen) {
    tier = 1;
  } else if (isTypeCompatible && hasSufficientDwt && !isOpen) {
    tier = 2;
  } else if (isTypeCompatible && !hasSufficientDwt) {
    tier = 3;
  } else {
    tier = 4;
  }

  return {
    isTypeCompatible,
    hasSufficientDwt,
    isOpen,
    tier,
    incompatibilityReason: reason
  };
}

export function validateAndParseMandateProof(
  dataUrlRaw: unknown,
  declaredNameRaw?: unknown,
  declaredMimeRaw?: unknown
): {
  valid: boolean;
  dataUrl?: string;
  mime?: string;
  name?: string;
  size?: number;
  error?: string;
  status: number;
} {
  if (!dataUrlRaw || typeof dataUrlRaw !== 'string') {
    return { valid: false, error: 'Formato de archivo inválido. Se requiere Data URL Base64.', status: 400 };
  }

  const match = dataUrlRaw.match(/^data:([^;]+);base64,(.+)$/s);
  if (!match) {
    return { valid: false, error: 'Formato de archivo inválido. Se requiere Data URL Base64.', status: 400 };
  }

  let mime = match[1].toLowerCase().trim();
  if (mime === 'image/jpg') mime = 'image/jpeg';

  if (!ALLOWED_MANDATE_MIME_TYPES.includes(mime)) {
    return {
      valid: false,
      error: `Tipo de archivo no permitido ("${mime}"). Solo se admiten PDF, JPG y PNG.`,
      status: 400,
    };
  }

  const base64Data = match[2];
  let byteLength = 0;
  try {
    byteLength = Buffer.byteLength(base64Data, 'base64');
  } catch {
    return { valid: false, error: 'Codificación base64 no válida.', status: 400 };
  }

  if (byteLength > MAX_MANDATE_PROOF_SIZE_BYTES) {
    return {
      valid: false,
      error: 'El archivo excede el tamaño máximo permitido de 3 MB.',
      status: 413,
    };
  }

  let name = String(declaredNameRaw || 'mandate_proof').trim().replace(/[^a-zA-Z0-9._-]/g, '_');
  if (mime === 'application/pdf' && !name.toLowerCase().endsWith('.pdf')) {
    name += '.pdf';
  } else if (mime === 'image/jpeg' && !name.toLowerCase().endsWith('.jpg') && !name.toLowerCase().endsWith('.jpeg')) {
    name += '.jpg';
  } else if (mime === 'image/png' && !name.toLowerCase().endsWith('.png')) {
    name += '.png';
  }

  return {
    valid: true,
    dataUrl: dataUrlRaw,
    mime,
    name,
    size: byteLength,
    status: 200,
  };
}

declare const process: { env: Record<string, string | undefined> };

function resolveDataBridgeTarget(): { origin: string; secret: string; apiKey: string } {
  const origin = (
    process.env.DATA_BRIDGE_PROXY_ORIGIN ||
    process.env.DATA_BRIDGE_API_URL ||
    process.env.VITE_DATA_BRIDGE_API_URL ||
    'https://calm-shortbread-55bcfc.netlify.app'
  ).replace(/\/+$/, '');

  const secret = (process.env.DATA_BRIDGE_API_SECRET || process.env.VITE_DATA_BRIDGE_API_SECRET || '').trim();
  const apiKey = (process.env.DATA_BRIDGE_API_KEY || process.env.VITE_DATA_BRIDGE_API_KEY || '').trim();

  return { origin, secret, apiKey };
}

// Sanitizador Zero-Leak de Recaps para Portales (Cargador / Armador)
export function sanitizeRecapForPortal(recap: any, role: 'charterer' | 'owner' = 'charterer') {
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

  // 3. Eliminar contactos cruzados según rol (Doble Ciego)
  if (isCharterer) {
    filteredText = filteredText.replace(/(OWNERS\s*\/\s*DISPONENT OWNERS:\s*[^\n|]+)(?:\|[^\n]+)?/gi, '$1');
  } else if (isOwner) {
    filteredText = filteredText.replace(/(CHARTERERS:\s*[^\n|(]+)(?:\([^\n)]+\))?(?:\|[^\n]+)?/gi, '$1');
  }

  const vName = recap.vessel_name || recap.linked_vessel_name || recap.final_recap_json?.vesselName || recap.owner_proposal_json?.vesselName || null;
  const vImo = recap.vessel_imo || recap.linked_vessel_imo || recap.final_recap_json?.vesselImo || recap.owner_proposal_json?.vesselImo || null;
  const isFinalStage = recap.workflow_stage === 'CP_FINAL_ISSUED' || recap.mode === 'final' || recap.is_fixed || recap.status === 'FIXED';
  const chMode = recap.channel_mode || (recap.fixture_id ? 'BROKER' : 'DIRECT');
  const cpNumber = recap.charter_party_number || recap.contract_ref || (chMode === 'DIRECT' ? `CP-${String(recap.id).slice(0, 8).toUpperCase()}` : (recap.fixture_id ? `CP-${new Date().getFullYear()}-${recap.fixture_id}` : null));

  return {
    id: recap.id || `recap_${recap.fixture_id || 'FX'}_${Date.now()}`,
    fixture_id: recap.fixture_id || recap.fixtureId || null,
    charter_party_number: cpNumber,
    channel_mode: chMode,
    workflow_stage: recap.workflow_stage || (isFinalStage ? 'CP_FINAL_ISSUED' : 'FINAL_RECAP_SENT_TO_CHARTERER'),
    mode: isFinalStage ? 'final' : 'on_subs',
    is_fixed: isFinalStage,
    status: isFinalStage ? 'FIXED' : 'ON_SUBS',
    created_at: recap.created_at || recap.createdAt || new Date().toISOString(),
    trigger_type: recap.trigger_type || recap.triggerType || 'manual',
    load_port: recap.load_port || recap.pol_name || recap.charterer_details_json?.pol || recap.final_recap_json?.pol,
    discharge_port: recap.discharge_port || recap.pod_name || recap.charterer_details_json?.pod || recap.final_recap_json?.pod,
    cargo_type: recap.cargo_type || recap.cargo_product || recap.charterer_details_json?.cargoProduct || recap.final_recap_json?.cargo,
    quantity_mt: Number(recap.quantity_mt || recap.cargo_qty_mt || recap.charterer_details_json?.cargoQtyMt || recap.final_recap_json?.quantity) || 0,
    freight_rate_usd: recap.freight_rate_usd != null ? recap.freight_rate_usd : (recap.final_recap_json?.freightRateUsd ?? recap.owner_proposal_json?.freightRateUsd ?? recap.freightRateUsd),
    rate_basis: recap.rate_basis || recap.rateBasis || 'USD/MT',
    freight_terms: recap.freight_terms || recap.final_recap_json?.freightTerms || recap.freightTerms || 'FIOST',
    vessel_name: vName || 'M/V TBN',
    vessel_imo: vImo,
    is_tbn: !vName,
    charterer_cargo_id: recap.charterer_cargo_id || recap.chartererCargoId || recap.cargo_inquiry_id || recap.inquiry_id,
    charterer_company_name: recap.charterer_company_name ||
      recap.chartererCompanyName ||
      recap.client_company ||
      recap.charterer_details_json?.companyName ||
      'Cargador Directo Verificado',
    owner_name: isOwner
      ? (recap.owner_name || recap.ownerName || 'Armador Verificado')
      : 'Armador Verificado',
    recap_text: filteredText.trim(),
    cp_document_text: recap.cp_document_text || '',
    charter_party_json: recap.charter_party_json || null,
    commission_pct: undefined,
    estimated_comm_usd: undefined,
    notes: undefined,
    broker_private_notes: undefined,
  };
}

/**
 * Normaliza un UUID o identificador para comparación insensible a mayúsculas/minúsculas y espacios.
 */
export function normalizeOrgUuid(val: any): string {
  return String(val || '').trim().toLowerCase();
}

/**
 * Resuelve de forma unificada el organizationId del cargador para TODAS las operaciones
 * (GET, POST creación, PATCH/POST acciones comerciales y workflows).
 * Prioriza:
 * 1. session.organizationId (leído directamente de public.users.organization_id)
 * 2. Si es SUPER_ADMIN / ADMIN, permite query/header override
 * 3. Si no hay override de admin, usa session.organizationId
 */
export function resolveChartererOrgId(session: any, request: Request): string {
  const url = new URL(request.url);
  const queryOrg = url.searchParams.get('organization_id')?.trim();
  const headerOrg = request.headers.get('x-organization-id')?.trim();

  const isAdmin = session?.role === 'SUPER_ADMIN' || session?.role === 'ADMIN' || session?.orgType === 'ADMIN';

  if (isAdmin) {
    if (queryOrg && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(queryOrg)) {
      return queryOrg;
    }
    if (headerOrg && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(headerOrg)) {
      return headerOrg;
    }
  }

  return session?.organizationId || '';
}

export default async (request: Request, _context: Context) => {
  // CORS Preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, x-organization-id, x-role, x-lang, Accept-Language',
      },
    });
  }

  let lang = resolveRequestLang(request);
  const t = (msg: string) => tBackend(msg, lang);

  const pool = getPool();
  await ensureSeedData(pool);
  const url = new URL(request.url);

  // Authenticate session
  const auth = await authenticateOwnerRequest(request);
  if (!auth.session) {
    return Response.json({ success: false, error: t(auth.error) }, { status: auth.status });
  }

  const session = auth.session;
  const queryOrg = url.searchParams.get('organization_id')?.trim();
  const headerOrg = request.headers.get('x-organization-id')?.trim();

  const isAdmin = session.role === 'SUPER_ADMIN' || (session.role as string) === 'ADMIN' || session.orgType === 'ADMIN';
  const isSuperOrOwner = isAdmin || session.role === 'OWNER';

  // Multi-Tenant validation:
  // If user is CHARTERER, AGENT or PORT_AGENT, they can ONLY access their own organization.
  if (!isAdmin && (session.role === 'CHARTERER' || session.role === 'AGENT' || session.role === 'PORT_AGENT')) {
    if (queryOrg && normalizeOrgUuid(queryOrg) !== normalizeOrgUuid(session.organizationId)) {
      return Response.json({
        success: false,
        error: t('Acceso denegado: Un usuario fletador/cargador solo puede acceder a su propia organización (HTTP 403 Forbidden).')
      }, { status: 403 });
    }
    if (headerOrg && normalizeOrgUuid(headerOrg) !== normalizeOrgUuid(session.organizationId)) {
      return Response.json({
        success: false,
        error: t('Acceso denegado: No tiene permisos sobre organizaciones ajenas (HTTP 403 Forbidden).')
      }, { status: 403 });
    }
  }

  // Resolve target charterer org ID
  let targetChartererOrgId = resolveChartererOrgId(session, request);

  if (isAdmin) {
    if (queryOrg && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(queryOrg)) {
      targetChartererOrgId = queryOrg;
    } else if (headerOrg && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(headerOrg)) {
      targetChartererOrgId = headerOrg;
    } else {
      // Admin browsing charterer portal: fallback to default charterer org if admin org is ADMIN
      if (session.orgType === 'ADMIN') {
        const firstChartRes = await pool.query(`
          SELECT id FROM organizations
          WHERE org_type IN ('CHARTERER', 'SHIPPER', 'FREIGHT_FORWARDER')
          ORDER BY created_at DESC LIMIT 1;
        `);
        targetChartererOrgId = firstChartRes.rows[0]?.id || session.organizationId;
      } else {
        targetChartererOrgId = session.organizationId;
      }
    }
  } else if (session.role === 'OWNER') {
    if (queryOrg && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(queryOrg)) {
      targetChartererOrgId = queryOrg;
    } else if (headerOrg && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(headerOrg)) {
      targetChartererOrgId = headerOrg;
    } else if (session.orgType !== 'CHARTERER') {
      // Default fallback for owner browsing charterer portal: demo charterer or most recent charterer
      const latestChartRes = await pool.query(`
        SELECT id FROM organizations
        WHERE org_type IN ('CHARTERER', 'SHIPPER', 'FREIGHT_FORWARDER', 'AGENT', 'PORT_AGENT')
        ORDER BY created_at DESC
        LIMIT 1;
      `);
      targetChartererOrgId = latestChartRes.rows[0]?.id || DEMO_CHARTERER_ORG_ID;
    }
  }

  const isAuthMe = url.pathname.endsWith('/auth/me') || url.pathname.endsWith('/auth/me/');
  const isProfile = url.pathname.endsWith('/profile') || url.pathname.endsWith('/profile/');
  const isInquiries = url.pathname.endsWith('/inquiries') || url.pathname.endsWith('/inquiries/') || url.pathname.endsWith('/cargoes') || url.pathname.endsWith('/cargoes/');
  const segments = url.pathname.split('/').filter(Boolean);
  const inqIdx = segments.indexOf('inquiries') >= 0 ? segments.indexOf('inquiries') : segments.indexOf('cargoes');
  const isChartererInquiriesPath = inqIdx >= 0 && segments[inqIdx - 1] === 'charterer';
  const singleInquiryId = isChartererInquiriesPath && segments.length > inqIdx + 1 ? segments[inqIdx + 1] : null;

  try {
    // ------------------------------------------------------------------------
    // 0. GET /api/v1/charterer/auth/me -> Session context for charterer
    // ------------------------------------------------------------------------
    if (request.method === 'GET' && isAuthMe) {
      const subStatus = session.subscriptionStatus || 'ACTIVE';
      const trialEndsAt = session.trialEndsAt ? new Date(session.trialEndsAt).toISOString() : null;
      const effectivePlanTier = session.planTier || (session.orgType === 'CHARTERER' ? 'CHARTERER_60' : session.orgType);

      return Response.json({
        success: true,
        user: {
          id: session.userId,
          email: session.email,
          fullName: session.fullName,
          role: session.role,
        },
        organization: {
          id: session.organizationId,
          name: session.orgName,
          orgType: session.orgType,
          org_type: session.orgType,
          subscriptionStatus: subStatus,
          subscription_status: subStatus,
          planTier: effectivePlanTier,
          plan_tier: effectivePlanTier,
          trialEndsAt,
          vettingStatus: session.vettingStatus,
        },
        session: {
          userId: session.userId,
          organizationId: session.organizationId,
          role: session.role,
          subscriptionStatus: subStatus,
          subscription_status: subStatus,
          planTier: effectivePlanTier,
          plan_tier: effectivePlanTier,
          trialEndsAt,
        }
      }, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        }
      });
    }
    // ------------------------------------------------------------------------
    // 1. GET /api/v1/charterer/profile -> Charterer company profile, KYC, capabilities
    // ------------------------------------------------------------------------
    if (request.method === 'GET' && isProfile) {
      const orgRes = await pool.query(`
        SELECT 
          id, name, org_type, subscription_status, trial_ends_at,
          databridge_company_id, tax_id_vat, country_code, fiscal_address,
          contact_email, kyc_level, kyc_status, kyc_valid_until, vetting_status,
          plan_tier
        FROM organizations
        WHERE id = $1;
      `, [targetChartererOrgId]);

      if (orgRes.rows.length === 0) {
        if (targetChartererOrgId === DEMO_CHARTERER_ORG_ID || isAdmin || session.role === 'CHARTERER') {
          return Response.json({
            success: true,
            organization: {
              id: DEMO_CHARTERER_ORG_ID,
              name: 'Glencore Agriculture B.V.',
              org_type: 'CHARTERER',
              subscription_status: 'ACTIVE',
              trial_ends_at: null,
              databridge_company_id: 1002,
              tax_id_vat: 'NL807212345B01',
              country_code: 'NL',
              fiscal_address: 'Blaak 31, 3011 GA Rotterdam, Netherlands',
              contact_email: 'chartering@glencore.com',
              kyc_level: 2,
              kyc_status: 'VERIFIED_L2',
              kyc_valid_until: '2028-12-31',
              vetting_status: 'VERIFIED',
            },
            availableChartererOrgs: [],
            isSynced: true,
          }, {
            headers: {
              'Access-Control-Allow-Origin': '*',
              'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
            }
          });
        }
        return Response.json({ success: false, error: t('Organización cargadora no encontrada.') }, { status: 404 });
      }

      const org = orgRes.rows[0];

      // Permite organizaciones cargadoras, shippers, transitarios y agencias portuarias
      const allowedChartererOrgTypes = ['CHARTERER', 'SHIPPER', 'FREIGHT_FORWARDER', 'AGENT', 'PORT_AGENT', 'ADMIN'];
      if (!isAdmin && !allowedChartererOrgTypes.includes(org.org_type)) {
        return Response.json({ success: false, error: t('Organización cargadora no encontrada.') }, { status: 404 });
      }
      let isSynced = false;

      // Optional live sync against DataBridge
      if (url.searchParams.get('refreshKyc') === '1') {
        const { origin: apiOrigin, secret: apiSecret, apiKey } = resolveDataBridgeTarget();
        let trustView: any = null;

        try {
          const trustParams = new URLSearchParams();
          if (org.databridge_company_id) trustParams.set('company_id', String(org.databridge_company_id));
          if (org.tax_id_vat) trustParams.set('tax_id_vat', org.tax_id_vat);
          if (org.name) trustParams.set('name', org.name);

          const headers: Record<string, string> = { Accept: 'application/json' };
          if (apiSecret) headers['Authorization'] = `Bearer ${apiSecret}`;
          if (apiKey) headers['x-api-key'] = apiKey;

          const upstreamRes = await fetch(`${apiOrigin}/api/kyc/owner-trust?${trustParams.toString()}`, {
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
          console.warn('[charterer-portal] Error consultando DataBridge owner-trust:', err);
        }

        // Zero-Fake: Only update DB if valid 200 response received
        if (isSynced && trustView) {
          const kycLevel = Number(trustView.kyc_level ?? trustView.kycLevel ?? org.kyc_level ?? 0);
          const kycStatus = String(trustView.kyc_status || trustView.kycStatus || org.kyc_status || 'UNVERIFIED').toUpperCase();
          const validUntil = trustView.valid_until || trustView.validUntil || org.kyc_valid_until || null;
          const orgVettingStatus = kycLevel > 0 && kycStatus !== 'UNVERIFIED' && kycStatus !== 'PENDING_REVIEW' ? 'VERIFIED' : 'PENDING';

          await pool.query(`
            UPDATE organizations
            SET 
              kyc_level = $1,
              kyc_status = $2,
              kyc_valid_until = $3,
              vetting_status = $4
            WHERE id = $5;
          `, [kycLevel, kycStatus, validUntil, orgVettingStatus, org.id]);

          org.kyc_level = kycLevel;
          org.kyc_status = kycStatus;
          org.kyc_valid_until = validUntil;
          org.vetting_status = orgVettingStatus;
        }
      }

      const capabilities = resolveChartererPlanCapabilities(org);
      const sanitizedCapabilities = {
        ...capabilities,
        planLabel: String(capabilities?.planLabel || '').replace(/\s*\(\d+\s*€\/mes\)/gi, '').trim(),
      };

      let availableChartererOrgs: any[] | undefined = undefined;
      if (isSuperOrOwner) {
        const listRes = await pool.query(`
          SELECT id, name, org_type, tax_id_vat, country_code, kyc_level, kyc_status
          FROM organizations
          WHERE org_type IN ('CHARTERER', 'SHIPPER', 'FREIGHT_FORWARDER', 'AGENT', 'PORT_AGENT')
          ORDER BY created_at DESC;
        `);
        availableChartererOrgs = listRes.rows;
      }

      const rawPlanTier = org.plan_tier ? String(org.plan_tier).trim().toUpperCase() : null;
      const effectivePlanTier = rawPlanTier === 'CHARTERER_PRO' ? 'CHARTERER_PRO' : 'CHARTERER_60';

      return Response.json({
        success: true,
        company: {
          id: org.id,
          name: org.name,
          orgType: org.org_type,
          taxIdVat: org.tax_id_vat,
          countryCode: org.country_code,
          fiscalAddress: org.fiscal_address,
          contactEmail: org.contact_email,
          databridgeCompanyId: org.databridge_company_id,
          kycLevel: Number(org.kyc_level ?? 0),
          kycStatus: org.kyc_status,
          kycValidUntil: org.kyc_valid_until,
          vettingStatus: org.vetting_status,
          subscriptionStatus: org.subscription_status,
          planTier: effectivePlanTier,
          plan_tier: effectivePlanTier,
        },
        organization: {
          id: org.id,
          name: org.name,
          orgType: org.org_type,
          org_type: org.org_type,
          planTier: effectivePlanTier,
          plan_tier: effectivePlanTier,
        },
        capabilities: sanitizedCapabilities,
        synced: isSynced,
        availableChartererOrgs,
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
    // 2. GET /api/v1/charterer/inquiries -> List cargo inquiries submitted by this charterer
    // ------------------------------------------------------------------------
    if (request.method === 'GET' && isInquiries) {
      const inqRes = await pool.query(`
        SELECT 
          ci.id,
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
          ci.status,
          ci.charterer_response_status,
          ci.counter_offer_rate,
          ci.counter_offer_notes,
          ci.counter_offer_at,
          ci.accepted_by_charterer_at,
          ci.contact_unlocked_at,
          ci.contact_unlocked_by,
          ci.owner_contact_snapshot,
          ci.created_at,
          ci.vetting_snapshot_json,
          ci.mandate_proof_name,
          ci.mandate_proof_mime,
          ci.mandate_proof_size,
          (ci.mandate_proof_data IS NOT NULL AND ci.mandate_proof_data <> '') AS has_mandate_proof,
          ci.target_channel,
          ci.source_type,
          o.name as owner_name,
          ovp.dwt_range_label,
          ovp.public_zone_label,
          ovp.imo_number as vessel_imo_number,
          vm.vessel_name as vessel_master_name
        FROM cargo_inquiries ci
        LEFT JOIN organizations o ON ci.owner_org_id = o.id
        LEFT JOIN owner_vessel_positions ovp ON ci.position_id = ovp.id
        LEFT JOIN vessels_master vm ON ovp.imo_number::text = vm.imo_number::text
        WHERE ci.charterer_org_id = $1
          AND (ci.source_type IS NULL OR ci.source_type <> 'BROKER_RFQ')
          AND (ci.status IS NULL OR ci.status <> 'QUOTED_TO_BROKER')
          AND (ci.vetting_snapshot_json->>'sourceType' IS NULL OR ci.vetting_snapshot_json->>'sourceType' <> 'BROKER_RFQ')
        ORDER BY ci.created_at DESC;
      `, [targetChartererOrgId]);

      // Strict sanitization: Zero-Leak from Owner to Charterer
      const inquiries = inqRes.rows.map((row) => {
        const snapshot = row.vetting_snapshot_json || {};
        const ownerDecision = snapshot.ownerDecision;

        const quotedVesselName = ownerDecision?.vesselName || row.vessel_master_name || (row.vessel_imo_number ? `M/V IMO ${row.vessel_imo_number}` : null);
        const quotedImoNumber = ownerDecision?.selectedImo || ownerDecision?.imoNumber || row.vessel_imo_number || null;
        const quotedDwtLabel = ownerDecision?.dwtRangeLabel || row.dwt_range_label || null;

        let ownerResponse: any = null;
        if (ownerDecision && typeof ownerDecision === 'object') {
          ownerResponse = {
            decision: ownerDecision.decision || row.status,
            decidedAt: ownerDecision.decidedAt || null,
            quoteFreightUsd: ownerDecision.quoteFreightUsd !== undefined && ownerDecision.quoteFreightUsd !== null
              ? Number(ownerDecision.quoteFreightUsd)
              : null,
            notes: ownerDecision.notes || null,
            positionId: row.position_id,
            vesselName: quotedVesselName,
            imoNumber: quotedImoNumber,
            dwtRangeLabel: quotedDwtLabel,
          };
        } else if (row.status === 'QUOTED' || row.status === 'REJECTED') {
          ownerResponse = {
            decision: row.status,
            decidedAt: null,
            quoteFreightUsd: null,
            notes: null,
            positionId: row.position_id,
            vesselName: quotedVesselName,
            imoNumber: quotedImoNumber,
            dwtRangeLabel: quotedDwtLabel,
          };
        }

        const isActiveCargo = snapshot.isActiveCargo !== undefined ? Boolean(snapshot.isActiveCargo) : (snapshot.is_active_cargo !== undefined ? Boolean(snapshot.is_active_cargo) : true);
        const shipperRole = snapshot.shipperRole || snapshot.shipper_role || 'PRINCIPAL';
        const hasMandateProof = Boolean(row.has_mandate_proof || row.mandate_proof_name || snapshot.mandateProofName || snapshot.mandate_proof_name);
        const mandateProofName = row.mandate_proof_name || snapshot.mandateProofName || snapshot.mandate_proof_name || null;
        const mandateProofMime = row.mandate_proof_mime || null;
        const mandateProofSize = row.mandate_proof_size !== null && row.mandate_proof_size !== undefined ? Number(row.mandate_proof_size) : null;
        const verificationStatus = snapshot.verificationStatus || snapshot.verification_status || (hasMandateProof ? 'PROOF_ATTACHED' : 'UNVERIFIED');

        const isContactUnlocked = row.status === 'CONTACT_UNLOCKED' || row.charterer_response_status === 'CONTACT_UNLOCKED';
        const isBrokerOffer = Boolean(
          snapshot.isBrokerOffer ||
          snapshot.is_broker_offer ||
          snapshot.isBlindOffer ||
          snapshot.is_blind_offer ||
          snapshot.brokerOffer ||
          snapshot.broker_fixture_id ||
          snapshot.offerSource === 'broker' ||
          (row.owner_name && String(row.owner_name).toLowerCase().includes('broker'))
        );

        const displayedOwnerName = isContactUnlocked && row.owner_contact_snapshot?.companyName
          ? row.owner_contact_snapshot.companyName
          : (isBrokerOffer ? 'Bróker Verificado' : (row.owner_name || 'Armador Verificado'));

        const displayedVesselName = isBrokerOffer
          ? 'Buque en Proceso de Nominación (Doble Ciego)'
          : (quotedVesselName || 'Flota Comercial');

        const displayedImo = isBrokerOffer ? null : quotedImoNumber;

        if (ownerResponse) {
          ownerResponse.vesselName = displayedVesselName;
          ownerResponse.imoNumber = displayedImo;
          ownerResponse.isBrokerOffer = isBrokerOffer;
          ownerResponse.isBlindOffer = isBrokerOffer;
        }

        return {
          id: row.id,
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
          hasMandateProof,
          mandateProofName,
          mandateProofMime,
          mandateProofSize,
          is_active_cargo: isActiveCargo,
          shipper_role: shipperRole,
          verification_status: verificationStatus,
          mandate_proof_name: mandateProofName,
          mandate_proof_mime: mandateProofMime,
          mandate_proof_size: mandateProofSize,
          status: row.status, // 'PENDING' | 'QUOTED' | 'COUNTER_OFFER' | 'ACCEPTED_PENDING_OWNER' | 'CONTACT_UNLOCKED' | 'DECLINED' | 'REJECTED'
          chartererResponseStatus: row.charterer_response_status || row.status,
          quotedFreightRate: ownerResponse?.quoteFreightUsd ?? null,
          counterOfferRate: row.counter_offer_rate !== null && row.counter_offer_rate !== undefined ? Number(row.counter_offer_rate) : null,
          counterOfferNotes: row.counter_offer_notes || null,
          counterOfferAt: row.counter_offer_at || null,
          targetChannel: snapshot.targetChannel || row.target_channel || snapshot.target_channel || 'BOTH',
          target_channel: snapshot.target_channel || row.target_channel || snapshot.targetChannel || 'BOTH',
          acceptedByChartererAt: row.accepted_by_charterer_at || null,
          contactUnlockedAt: isContactUnlocked ? (row.contact_unlocked_at || null) : null,
          contactUnlockedBy: isContactUnlocked ? (row.contact_unlocked_by || null) : null,
          ownerContactSnapshot: isContactUnlocked ? (row.owner_contact_snapshot || null) : null,
          owner_contact_snapshot: isContactUnlocked ? (row.owner_contact_snapshot || null) : null,
          createdAt: row.created_at,
          ownerName: displayedOwnerName,
          isBrokerOffer,
          isBlindOffer: isBrokerOffer,
          vesselSummary: {
            dwtRangeLabel: row.dwt_range_label || 'Flota Comercial',
            publicZoneLabel: row.public_zone_label || null,
            vesselName: displayedVesselName,
            imoNumber: displayedImo,
          },
          ownerResponse,
        };
      });

      // Live sync broker fixtures from DataBridge for charterer's cargo inquiries
      try {
        const { origin: apiOrigin, secret: apiSecret, apiKey } = resolveDataBridgeTarget();
        const bridgeHeaders: Record<string, string> = { Accept: 'application/json' };
        if (apiSecret) bridgeHeaders['Authorization'] = `Bearer ${apiSecret}`;
        if (apiKey) bridgeHeaders['x-api-key'] = apiKey;

        await Promise.allSettled(
          inquiries.map(async (inq) => {
            try {
              const upstreamUrl = `${apiOrigin}/api/broker-fixtures?chartererCargoId=${encodeURIComponent(inq.id)}&viewer=charterer`;
              const res = await fetch(upstreamUrl, {
                method: 'GET',
                headers: bridgeHeaders,
                signal: AbortSignal.timeout(3000),
              });
              if (res.ok) {
                const data = await res.json();
                const fixturesList = Array.isArray(data.fixtures) ? data.fixtures : (Array.isArray(data.offers) ? data.offers : []);
                for (const fix of fixturesList) {
                  const fixFreight = Number(fix.freight_rate ?? fix.freight_rate_usd);
                  const isAccepted = fix.blind_status === 'accepted_by_charterer' || fix.status === 'ACCEPTED_PENDING_OWNER' || fix.status === 'ON_SUBS';
                  const isUnlocked = fix.blind_status === 'broker_identified_unlocked' || ['in_subs', 'fixed'].includes(fix.blind_status) || Boolean(fix.nda_unlocked_at);

                  inq.isBrokerOffer = true;
                  inq.isBlindOffer = true;

                  if (isUnlocked) {
                    const brokerName = fix.broker_contact?.broker_name || 'Bróker Verificado';
                    const brokerContactName = fix.broker_contact?.contact_name || null;
                    const brokerEmail = fix.broker_contact?.email || null;
                    const brokerPhone = fix.broker_contact?.phone || null;
                    const brokerUserId = fix.broker_contact?.broker_user_id || null;

                    const agreedVesselName = fix.is_tbn
                      ? 'M/V TBN (Pendiente de nominación final por el bróker)'
                      : (fix.linked_vessel_name || fix.vessel_name || 'Buque Nominado');
                    const agreedImo = fix.is_tbn ? null : (fix.linked_vessel_imo || fix.vessel_imo || null);

                    inq.ownerName = brokerName;
                    inq.status = 'CONTACT_UNLOCKED';
                    inq.chartererResponseStatus = 'CONTACT_UNLOCKED';

                    const brokerSnapshot = {
                      companyName: brokerName,
                      contactName: brokerContactName,
                      email: brokerEmail,
                      phone: brokerPhone,
                      vesselName: agreedVesselName,
                      imoNumber: agreedImo,
                      isBrokerOffer: true,
                      brokerUserId: brokerUserId,
                    };
                    inq.ownerContactSnapshot = brokerSnapshot;
                    inq.owner_contact_snapshot = brokerSnapshot;

                    if (!isNaN(fixFreight) && fixFreight > 0) {
                      inq.quotedFreightRate = fixFreight;
                      if (!inq.ownerResponse) inq.ownerResponse = {};
                      inq.ownerResponse.decision = 'CONTACT_UNLOCKED';
                      inq.ownerResponse.quoteFreightUsd = fixFreight;
                      inq.ownerResponse.vesselName = agreedVesselName;
                      inq.ownerResponse.imoNumber = agreedImo;
                      inq.ownerResponse.isBrokerOffer = true;
                      inq.ownerResponse.isBlindOffer = true;
                      inq.ownerResponse.brokerFixtureId = fix.id;
                    }
                    inq.vesselSummary = {
                      dwtRangeLabel: inq.vesselSummary?.dwtRangeLabel || 'Flota Comercial',
                      publicZoneLabel: inq.vesselSummary?.publicZoneLabel || null,
                      vesselName: agreedVesselName,
                      imoNumber: agreedImo,
                    };
                  } else {
                    inq.ownerName = 'Bróker Verificado';
                    inq.ownerContactSnapshot = null;
                    inq.owner_contact_snapshot = null;

                    if (!isNaN(fixFreight) && fixFreight > 0) {
                      inq.quotedFreightRate = fixFreight;
                      if (isAccepted) {
                        inq.status = 'ACCEPTED_PENDING_OWNER';
                        inq.chartererResponseStatus = 'ACCEPTED_PENDING_OWNER';
                      } else if (inq.status === 'PENDING') {
                        inq.status = 'QUOTED';
                        inq.chartererResponseStatus = 'QUOTED';
                      }
                      if (!inq.ownerResponse) inq.ownerResponse = {};
                      inq.ownerResponse.decision = inq.status;
                      inq.ownerResponse.quoteFreightUsd = fixFreight;
                      inq.ownerResponse.vesselName = 'Buque en Proceso de Nominación (Doble Ciego)';
                      inq.ownerResponse.imoNumber = null;
                      inq.ownerResponse.isBrokerOffer = true;
                      inq.ownerResponse.isBlindOffer = true;
                      inq.ownerResponse.brokerFixtureId = fix.id;
                    }
                    inq.vesselSummary = {
                      dwtRangeLabel: inq.vesselSummary?.dwtRangeLabel || 'Flota Comercial',
                      publicZoneLabel: inq.vesselSummary?.publicZoneLabel || null,
                      vesselName: 'Buque en Proceso de Nominación (Doble Ciego)',
                      imoNumber: null,
                    };
                  }
                }
              }
            } catch (_) {
              // Silent fallback
            }
          })
        );
      } catch (err) {
        console.warn('[charterer-portal] Fallback silencioso en consulta a DataBridge broker-fixtures:', err);
      }

      // Sincronización de Historial de Recaps para Cargador (Zero-Leak desde PostgreSQL local)
      let portalRecaps: any[] = [];
      if (targetChartererOrgId) {
        try {
          const frRes = await pool.query(`
            SELECT fr.*,
                   ci.pol_name, ci.pod_name, ci.cargo_product, ci.cargo_qty_mt, ci.freight_terms,
                   bf.cargo_route_id, bf.contract_ref, bf.client_company, bf.linked_vessel_name, bf.linked_vessel_imo
            FROM fixture_recaps fr
            JOIN cargo_inquiries ci ON fr.inquiry_id = ci.id
            LEFT JOIN broker_fixtures bf ON fr.fixture_id::text = bf.id::text
            WHERE ci.charterer_org_id = $1
              AND fr.workflow_stage = ANY(ARRAY['FINAL_RECAP_SENT_TO_CHARTERER'::text, 'RECAP_ACCEPTED_BY_CHARTERER'::text, 'CP_SENT_FOR_VERIFICATION'::text, 'CP_FINAL_ISSUED'::text])
            ORDER BY fr.updated_at DESC, fr.id DESC
            LIMIT 50;
          `, [targetChartererOrgId]);

          for (const row of frRes.rows || []) {
            const sanitized = sanitizeRecapForPortal(row, 'charterer');
            if (sanitized && sanitized.id) {
              portalRecaps.push(sanitized);
            }
          }
        } catch (dbErr) {
          console.warn('[charterer-portal] Note querying fixture_recaps for charterer:', dbErr);
        }
      }

      return Response.json({
        success: true,
        chartererOrgId: targetChartererOrgId,
        inquiries,
        recaps: portalRecaps,
        stats: {
          total: inquiries.length,
          pending: inquiries.filter((i) => i.status === 'PENDING').length,
          quoted: inquiries.filter((i) => i.status === 'QUOTED').length,
          counterOffer: inquiries.filter((i) => i.status === 'COUNTER_OFFER').length,
          acceptedPendingOwner: inquiries.filter((i) => i.status === 'ACCEPTED_PENDING_OWNER').length,
          contactUnlocked: inquiries.filter((i) => i.status === 'CONTACT_UNLOCKED').length,
          declined: inquiries.filter((i) => i.status === 'DECLINED').length,
          rejected: inquiries.filter((i) => i.status === 'REJECTED').length,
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
    // 3. POST /api/v1/charterer/inquiries -> Quick publish cargo inquiry
    // ------------------------------------------------------------------------
    if (request.method === 'POST' && isInquiries) {
      let body: any = {};
      try {
        body = await request.json();
      } catch {
        return Response.json({ success: false, error: t('Cuerpo de solicitud JSON no válido (HTTP 400)') }, { status: 400 });
      }

      lang = resolveRequestLang(request, body);

      // Multi-tenant check on payload
      const requestedOrgId = body.charterer_org_id || body.chartererOrgId || body.organization_id || body.organizationId;
      if ((session.role === 'CHARTERER' || session.role === 'AGENT' || session.role === 'PORT_AGENT') && requestedOrgId && requestedOrgId !== session.organizationId) {
        return Response.json({
          success: false,
          error: t('Acceso denegado: No tiene permisos para publicar cargas en nombre de otra organización (HTTP 403 Forbidden).')
        }, { status: 403 });
      }

      const activeOrgId = (isSuperOrOwner && requestedOrgId) ? requestedOrgId : targetChartererOrgId;

      const cargoProduct = String(body.cargo_product || body.cargoProduct || '').trim();
      const cargoQtyMt = Number(body.cargo_qty_mt || body.cargoQtyMt || 0);
      const polName = String(body.pol_name || body.polName || '').trim();
      const podName = String(body.pod_name || body.podName || '').trim();
      const laycanStart = body.laycan_start || body.laycanStart ? String(body.laycan_start || body.laycanStart).slice(0, 10) : null;
      const laycanEnd = body.laycan_end || body.laycanEnd ? String(body.laycan_end || body.laycanEnd).slice(0, 10) : null;

      if (!cargoProduct) {
        return Response.json({ success: false, error: t('El tipo o nombre de mercancía es obligatorio.') }, { status: 400 });
      }
      if (!cargoQtyMt || isNaN(cargoQtyMt) || cargoQtyMt <= 0) {
        return Response.json({ success: false, error: t('El volumen de carga debe ser mayor a 0 MT.') }, { status: 400 });
      }
      if (!polName) {
        return Response.json({ success: false, error: t('El puerto de carga (POL) es obligatorio.') }, { status: 400 });
      }
      if (!podName) {
        return Response.json({ success: false, error: t('El puerto de descarga (POD) es obligatorio.') }, { status: 400 });
      }

      // Operational chartering parameters validation
      const loadRateRaw = body.load_rate_mt_day ?? body.loadRateMtDay;
      const dischargeRateRaw = body.discharge_rate_mt_day ?? body.dischargeRateMtDay;

      if (loadRateRaw === undefined || loadRateRaw === null || loadRateRaw === '') {
        return Response.json({ success: false, error: t('El ritmo de carga en POL (MT/día) es obligatorio.') }, { status: 400 });
      }
      const loadRateMtDay = Number(loadRateRaw);
      if (isNaN(loadRateMtDay) || loadRateMtDay <= 0) {
        return Response.json({ success: false, error: t('El ritmo de carga en POL debe ser un número entero mayor a 0 MT/día.') }, { status: 400 });
      }

      if (dischargeRateRaw === undefined || dischargeRateRaw === null || dischargeRateRaw === '') {
        return Response.json({ success: false, error: t('El ritmo de descarga en POD (MT/día) es obligatorio.') }, { status: 400 });
      }
      const dischargeRateMtDay = Number(dischargeRateRaw);
      if (isNaN(dischargeRateMtDay) || dischargeRateMtDay <= 0) {
        return Response.json({ success: false, error: t('El ritmo de descarga en POD debe ser un número entero mayor a 0 MT/día.') }, { status: 400 });
      }

      const rawLoadLaytime = body.load_laytime_terms ?? body.loadLaytimeTerms;
      if (rawLoadLaytime && !isValidLaytimeTerms(rawLoadLaytime)) {
        return Response.json({
          success: false,
          error: t(`Base de plancha en POL no válida: "${rawLoadLaytime}". Valores admitidos: ${ALLOWED_LAYTIME_TERMS.join(', ')}`)
        }, { status: 400 });
      }
      const loadLaytimeTerms = normalizeLaytimeTerms(rawLoadLaytime, 'SHINC');

      const rawDischargeLaytime = body.discharge_laytime_terms ?? body.dischargeLaytimeTerms;
      if (rawDischargeLaytime && !isValidLaytimeTerms(rawDischargeLaytime)) {
        return Response.json({
          success: false,
          error: t(`Base de plancha en POD no válida: "${rawDischargeLaytime}". Valores admitidos: ${ALLOWED_LAYTIME_TERMS.join(', ')}`)
        }, { status: 400 });
      }
      const dischargeLaytimeTerms = normalizeLaytimeTerms(rawDischargeLaytime, 'SHINC');

      const rawFreightTerms = body.freight_terms ?? body.freightTerms;
      if (rawFreightTerms && !isValidFreightTerms(rawFreightTerms)) {
        return Response.json({
          success: false,
          error: t(`Condiciones de flete / estiba no válidas: "${rawFreightTerms}". Valores admitidos: ${ALLOWED_FREIGHT_TERMS.join(', ')}`)
        }, { status: 400 });
      }
      const freightTerms = normalizeFreightTerms(rawFreightTerms, 'FIOST');

      // Read charterer organization for real KYC inheritance
      const chartOrgRes = await pool.query(`
        SELECT id, name, tax_id_vat, country_code, kyc_level, kyc_status, kyc_valid_until
        FROM organizations
        WHERE id = $1;
      `, [activeOrgId]);

      if (chartOrgRes.rows.length === 0) {
        return Response.json({ success: false, error: t('Organización cargadora no encontrada.') }, { status: 404 });
      }

      const chartOrg = chartOrgRes.rows[0];

      // Find an open vessel position belonging to an armador
      let positionId = body.position_id || body.positionId;
      let ownerOrgId = body.owner_org_id || body.ownerOrgId;

      let compatibilityWarning: any = null;

      if (!positionId) {
        const cargoIsLiquid = isLiquidCargo(cargoProduct);
        const allPositionsRes = await pool.query(`
          SELECT 
            p.id,
            p.organization_id,
            p.imo_number,
            p.open_port,
            p.open_date,
            p.commercial_status,
            p.dwt_range_label,
            p.notes,
            p.updated_at,
            vm.vessel_name,
            vm.vessel_type,
            vm.dwt as master_dwt
          FROM owner_vessel_positions p
          LEFT JOIN vessels_master vm ON p.imo_number::text = vm.imo_number::text
          ORDER BY p.updated_at DESC;
        `);

        if (allPositionsRes.rows.length > 0) {
          const evaluated = allPositionsRes.rows.map((row) => {
            const dwt = parseDwtNumber(row.master_dwt, row.dwt_range_label);
            const evalResult = evaluateVesselCompatibility(
              cargoIsLiquid,
              cargoQtyMt,
              row.vessel_type || '',
              dwt,
              row.commercial_status,
              row.dwt_range_label,
              row.notes
            );
            return {
              ...row,
              dwt,
              ...evalResult,
            };
          });

          // Sort prioritizing:
          // 1. Tier 1 (type + DWT + OPEN)
          // 2. Tier 2 (type + DWT + in operational status)
          // 3. Tier 3 (type compatible, DWT insufficient)
          // 4. Tier 4 (incompatible type)
          evaluated.sort((a, b) => {
            if (a.tier !== b.tier) return a.tier - b.tier;
            if (a.tier <= 2 && a.dwt > 0 && b.dwt > 0) {
              return a.dwt - b.dwt;
            }
            return 0;
          });

          const bestMatch = evaluated[0];
          positionId = bestMatch.id;
          ownerOrgId = bestMatch.organization_id;

          // If no candidate fulfills BOTH type AND sufficient DWT (i.e. best match is Tier 3 or 4)
          if (bestMatch.tier > 2) {
            compatibilityWarning = {
              hasWarning: true,
              reason: bestMatch.incompatibilityReason || 'Ningún buque en la flota cumple simultáneamente compatibilidad de tipo y capacidad DWT suficiente para esta carga.',
              suggestedManualSelection: true,
              assignedVesselName: bestMatch.vessel_name || `M/V IMO ${bestMatch.imo_number}`,
              assignedVesselType: bestMatch.vessel_type || bestMatch.dwt_range_label,
              assignedDwt: bestMatch.dwt,
              cargoProduct,
              cargoQtyMt,
            };
          }
        }
      }

      if (!positionId || !ownerOrgId) {
        return Response.json({
          success: false,
          error: t('No hay posiciones de buque disponibles en la plataforma para asignar esta solicitud comercial.')
        }, { status: 422 });
      }

      // Inherit real KYC state (Zero-Fake)
      const kycLevel = Number(chartOrg.kyc_level ?? 0);
      const kycStatus = String(chartOrg.kyc_status || 'UNVERIFIED');
      const isRealVerified = kycLevel > 0 && kycStatus !== 'UNVERIFIED' && kycStatus !== 'PENDING_REVIEW';

      const rawIsActive = body.is_active_cargo ?? body.isActiveCargo;
      const isActiveCargo = rawIsActive !== undefined ? Boolean(rawIsActive) : true;
      const rawRole = String(body.shipper_role || body.shipperRole || 'PRINCIPAL').trim().toUpperCase();
      const shipperRole = rawRole === 'BROKER_MANDATE' ? 'BROKER_MANDATE' : 'PRINCIPAL';

      const rawTargetChannel = String(body.target_channel || body.targetChannel || 'BOTH').trim().toUpperCase();
      const targetChannel = ['DIRECT_OWNERS', 'BROKERS_ONLY', 'BOTH'].includes(rawTargetChannel)
        ? rawTargetChannel
        : 'BOTH';

      // Mandate proof file validation
      const rawProofData = body.mandate_proof_data || body.mandateProofData;
      let parsedProofData: string | null = null;
      let parsedProofMime: string | null = null;
      let parsedProofName: string | null = null;
      let parsedProofSize: number | null = null;

      if (rawProofData) {
        const valRes = validateAndParseMandateProof(
          rawProofData,
          body.mandate_proof_name || body.mandateProofName,
          body.mandate_proof_mime || body.mandateProofMime
        );
        if (!valRes.valid) {
          return Response.json({ success: false, error: t(valRes.error || 'Archivo no válido') }, { status: valRes.status });
        }
        parsedProofData = valRes.dataUrl!;
        parsedProofMime = valRes.mime!;
        parsedProofName = valRes.name!;
        parsedProofSize = valRes.size!;
      } else if (body.mandate_proof_name || body.mandateProofName) {
        parsedProofName = String(body.mandate_proof_name || body.mandateProofName).trim();
      }

      const rawVerif = String(body.verification_status || body.verificationStatus || '').trim().toUpperCase();
      const verificationStatus = (rawVerif === 'PROOF_ATTACHED' || rawVerif === 'VERIFIED_PENDING_REVIEW')
        ? rawVerif
        : ((parsedProofData || parsedProofName) ? 'PROOF_ATTACHED' : 'UNVERIFIED');

      const vettingSnapshot = {
        source: 'DATABRIDGE_KYC_5_PILLARS',
        chartererName: chartOrg.name,
        countryCode: chartOrg.country_code,
        taxIdVat: chartOrg.tax_id_vat,
        kycLevel,
        kycStatus,
        riskScore: isRealVerified ? (kycLevel >= 2 ? 0 : 15) : null,
        riskLevel: isRealVerified ? 'GREEN' : 'YELLOW',
        sanctionsStatus: isRealVerified ? 'CLEAR' : 'UNCHECKED',
        commercialVerdict: isRealVerified
          ? (kycLevel >= 2 ? 'Cargador Auditado Nivel 2 · Apto para fletamento prioritario' : 'Cargador Estándar Nivel 1')
          : 'Expediente recibido · Pendiente de revisión KYC y cribado de sanciones en DataBridge',
        verifiedBadges: isRealVerified ? [
          'ENTIDAD_MERCANTIL_VERIFICADA',
          'NO_PARTICULAR',
          kycLevel >= 2 ? 'KYC_NIVEL_2' : 'KYC_NIVEL_1',
          'SANCIONES_CLEAR'
        ] : [],
        checksDetail: {
          sanctions: { status: isRealVerified ? 'CLEAN' : 'UNCHECKED', hitCount: 0 },
          vies: { isValid: isRealVerified, vatNumber: chartOrg.tax_id_vat },
          financialStability: { grade: isRealVerified ? (kycLevel >= 2 ? 'A+' : 'B+') : 'PENDING' }
        },
        disclaimer: 'Validado mediante Bóveda KYC DataBridge (Zero-Leak)',
        evaluatedAt: new Date().toISOString(),
        isActiveCargo,
        shipperRole,
        verificationStatus,
        mandateProofName: parsedProofName,
        is_active_cargo: isActiveCargo,
        shipper_role: shipperRole,
        verification_status: verificationStatus,
        mandate_proof_name: parsedProofName,
        targetChannel,
        target_channel: targetChannel,
        compatibilityWarning,
        compatibility_warning: compatibilityWarning,
      };

      await pool.query('ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS source_type text;').catch(() => {});

      const inqInsert = await pool.query(`
        INSERT INTO cargo_inquiries (
          position_id, owner_org_id, charterer_org_id, cargo_product, cargo_qty_mt,
          pol_name, pod_name, laycan_start, laycan_end,
          load_rate_mt_day, discharge_rate_mt_day, load_laytime_terms, discharge_laytime_terms, freight_terms,
          mandate_proof_data, mandate_proof_mime, mandate_proof_name, mandate_proof_size,
          vetting_snapshot_json, status, source_type, target_channel
        ) VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9,
          $10, $11, $12, $13, $14,
          $15, $16, $17, $18,
          $19::jsonb, 'PENDING', 'DIRECT_SHIPPER', $20
        ) RETURNING *;
      `, [
        positionId,
        ownerOrgId,
        activeOrgId,
        cargoProduct,
        cargoQtyMt,
        polName,
        podName,
        laycanStart,
        laycanEnd,
        loadRateMtDay,
        dischargeRateMtDay,
        loadLaytimeTerms,
        dischargeLaytimeTerms,
        freightTerms,
        parsedProofData,
        parsedProofMime,
        parsedProofName,
        parsedProofSize,
        JSON.stringify(vettingSnapshot),
        targetChannel
      ]);

      const inserted = inqInsert.rows[0];

      // Sincronizar publicación BROKERS_ONLY y BOTH hacia open_cargoes para Mesa Bróker
      if (targetChannel === 'BROKERS_ONLY' || targetChannel === 'BOTH') {
        try {
          const isProTier = chartOrg.subscription_status === 'pro' || chartOrg.org_type === 'CHARTERER_PRO';
          await pool.query(`
            INSERT INTO open_cargoes (
              pol_name, pod_name, tonnage, status, cargo_source, target_channel,
              company_name, charterer_name, kyc_status, shipper_plan_tier, created_at
            ) VALUES (
              $1, $2, $3, 'OPEN', 'charterer_portal', $4,
              $5, $6, $7, $8, NOW()
            );
          `, [
            polName,
            podName,
            cargoQtyMt,
            targetChannel,
            chartOrg.name,
            chartOrg.name,
            kycStatus,
            isProTier ? 'pro' : 'basic'
          ]);
        } catch (openCargoErr: any) {
          console.warn('[charterer-portal] Note syncing to open_cargoes:', openCargoErr?.message || openCargoErr);
        }
      }
      const hasMandateProof = Boolean(inserted.mandate_proof_data || inserted.mandate_proof_name || parsedProofData || parsedProofName);

      return Response.json({
        success: true,
        message: t('Requerimiento de carga publicado con éxito en la bolsa de armadores.'),
        inquiryId: inserted.id,
        inquiry: {
          id: inserted.id,
          cargoProduct: inserted.cargo_product,
          cargoQtyMt: Number(inserted.cargo_qty_mt),
          polName: inserted.pol_name,
          podName: inserted.pod_name,
          laycanStart: inserted.laycan_start,
          laycanEnd: inserted.laycan_end,
          loadRateMtDay: Number(inserted.load_rate_mt_day),
          dischargeRateMtDay: Number(inserted.discharge_rate_mt_day),
          loadLaytimeTerms: inserted.load_laytime_terms,
          dischargeLaytimeTerms: inserted.discharge_laytime_terms,
          freightTerms: inserted.freight_terms,
          isActiveCargo,
          shipperRole,
          verificationStatus,
          hasMandateProof,
          mandateProofName: inserted.mandate_proof_name || parsedProofName || null,
          mandateProofMime: inserted.mandate_proof_mime || parsedProofMime || null,
          mandateProofSize: inserted.mandate_proof_size ? Number(inserted.mandate_proof_size) : (parsedProofSize || null),
          is_active_cargo: isActiveCargo,
          shipper_role: shipperRole,
          verification_status: verificationStatus,
          mandate_proof_name: inserted.mandate_proof_name || parsedProofName || null,
          mandate_proof_mime: inserted.mandate_proof_mime || parsedProofMime || null,
          mandate_proof_size: inserted.mandate_proof_size ? Number(inserted.mandate_proof_size) : (parsedProofSize || null),
          targetChannel,
          target_channel: targetChannel,
          status: inserted.status,
          createdAt: inserted.created_at,
          ownerResponse: null,
        }
      }, {
        status: 201,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
        }
      });
    }

    // ------------------------------------------------------------------------
    // 4. PATCH/POST /api/v1/charterer/inquiries/:id -> Commercial closing actions & updates
    // ------------------------------------------------------------------------
    if ((request.method === 'PATCH' || request.method === 'PUT' || (request.method === 'POST' && singleInquiryId)) && isChartererInquiriesPath && singleInquiryId) {
      let body: any = {};
      try {
        body = await request.json();
      } catch {
        return Response.json({ success: false, error: t('JSON no válido (HTTP 400)') }, { status: 400 });
      }

      lang = resolveRequestLang(request, body);
      const action = body.action || body.commercial_action;

      const existingRes = await pool.query(
        'SELECT * FROM cargo_inquiries WHERE id = $1;',
        [singleInquiryId]
      );
      if (existingRes.rows.length === 0) {
        if (action === 'charterer_accept' || action === 'accept_quote' || body.is_broker_offer || body.broker_fixture_id) {
          try {
            const { origin: apiOrigin, secret: apiSecret, apiKey } = resolveDataBridgeTarget();
            let resolvedFixtureId = body.broker_fixture_id || body.fixture_id || body.fixtureId;
            if (!resolvedFixtureId) {
              const upstreamUrl = `${apiOrigin}/api/broker-fixtures?chartererCargoId=${encodeURIComponent(singleInquiryId)}&viewer=charterer`;
              const lookupRes = await fetch(upstreamUrl, {
                method: 'GET',
                headers,
                signal: AbortSignal.timeout(3000),
              }).catch(() => null);
              if (lookupRes && lookupRes.ok) {
                const lookupData = await lookupRes.json().catch(() => ({}));
                const fixturesList = Array.isArray(lookupData.fixtures) ? lookupData.fixtures : (Array.isArray(lookupData.offers) ? lookupData.offers : []);
                if (fixturesList.length > 0 && fixturesList[0].id) {
                  resolvedFixtureId = String(fixturesList[0].id);
                }
              }
            }
            if (!resolvedFixtureId) {
              resolvedFixtureId = singleInquiryId;
            }

            // Extract real charterer details (tables/columns in Neon)
            let fallbackChartComp = session.orgName && session.orgName !== 'Fletador verificado' ? session.orgName : null;
            let fallbackChartContact = session.fullName || null;
            let fallbackChartEmail = session.email || null;
            let fallbackChartPhone: string | null = null;
            const fallbackOrgId = targetChartererOrgId || session.organizationId;
            if (fallbackOrgId) {
              try {
                const [orgRes, userRes] = await Promise.all([
                  pool.query('SELECT name, contact_email FROM organizations WHERE id = $1;', [fallbackOrgId]),
                  pool.query('SELECT full_name, email FROM users WHERE organization_id = $1 ORDER BY created_at ASC LIMIT 1;', [fallbackOrgId])
                ]);
                if (orgRes.rows.length > 0 && orgRes.rows[0].name) fallbackChartComp = orgRes.rows[0].name;
                if (userRes.rows.length > 0) {
                  if (userRes.rows[0].full_name) fallbackChartContact = userRes.rows[0].full_name;
                  if (userRes.rows[0].email) fallbackChartEmail = userRes.rows[0].email;
                }
                if (!fallbackChartEmail && orgRes.rows.length > 0 && orgRes.rows[0].contact_email) {
                  fallbackChartEmail = orgRes.rows[0].contact_email;
                }
              } catch (_) {}
              try {
                const phoneRes = await pool.query(
                  'SELECT phone FROM tenant_profiles WHERE id = $1 OR company_name ILIKE $2 LIMIT 1;',
                  [fallbackOrgId, `%${fallbackChartComp || ''}%`]
                );
                if (phoneRes.rows.length > 0 && phoneRes.rows[0].phone) {
                  fallbackChartPhone = phoneRes.rows[0].phone;
                } else if (fallbackChartComp) {
                  const mcRes = await pool.query(
                    'SELECT phone FROM "Market_Contacts" WHERE company_name ILIKE $1 OR email = $2 LIMIT 1;',
                    [`%${fallbackChartComp}%`, fallbackChartEmail]
                  );
                  if (mcRes.rows.length > 0 && mcRes.rows[0].phone) {
                    fallbackChartPhone = mcRes.rows[0].phone;
                  }
                }
              } catch (_) {}
            }

            const bridgeRes = await fetch(`${apiOrigin}/api/broker-fixtures`, {
              method: 'PATCH',
              headers,
              body: JSON.stringify({
                id: String(resolvedFixtureId),
                charterer_cargo_id: singleInquiryId,
                action: 'charterer_accept',
                blind_status: 'accepted_by_charterer',
                charterer_accepted_at: new Date().toISOString(),
                charterer_company_name: fallbackChartComp || session.orgName || 'Fletador verificado',
                charterer_contact_name: fallbackChartContact || null,
                charterer_email: fallbackChartEmail || null,
                charterer_phone: fallbackChartPhone || null,
              }),
              signal: AbortSignal.timeout(5000),
            });
            if (!bridgeRes.ok) {
              const errBody = await bridgeRes.json().catch(() => ({}));
              console.error('[charterer-portal] DataBridge error on charterer_accept (404 fallback):', bridgeRes.status, errBody);
              return Response.json({
                success: false,
                error: errBody.error || `DataBridge error (${bridgeRes.status}): fallo al notificar aceptación al bróker.`,
              }, { status: bridgeRes.status || 502 });
            }
            const bridgeJson = await bridgeRes.json().catch(() => ({}));

            return Response.json({
              success: true,
              message: t('Oferta aceptada · Esperando confirmación e identificación del bróker'),
              inquiry: {
                id: singleInquiryId,
                status: 'ACCEPTED_PENDING_OWNER',
                chartererResponseStatus: 'ACCEPTED_PENDING_OWNER',
                acceptedByChartererAt: new Date().toISOString(),
                ownerContactSnapshot: null,
                blindStatus: 'accepted_by_charterer',
                isBrokerOffer: true,
                ownerName: 'Bróker Verificado',
                ...(bridgeJson.fixture || {}),
              }
            }, {
              headers: {
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
              }
            });
          } catch (err) {
            console.warn('[charterer-portal] Error forwarding charterer_accept to DataBridge:', err);
          }
        }
        return Response.json({ success: false, error: t('Requerimiento de carga no encontrado (HTTP 404).') }, { status: 404 });
      }
      const existing = existingRes.rows[0];

      const effectiveChartererOrgId = resolveChartererOrgId(session, request);

      if (!isAdmin && (session.role === 'CHARTERER' || session.role === 'AGENT' || session.role === 'PORT_AGENT')) {
        if (normalizeOrgUuid(existing.charterer_org_id) !== normalizeOrgUuid(effectiveChartererOrgId)) {
          return Response.json({
            success: false,
            error: t('Acceso denegado: No tiene permisos sobre requerimientos de otra organización (HTTP 403 Forbidden).')
          }, { status: 403 });
        }
      }

      // Security boundary: A charterer can NEVER force contact unlock directly
      if (body.action === 'unlock_contact' || body.status === 'CONTACT_UNLOCKED' || body.charterer_response_status === 'CONTACT_UNLOCKED') {
        return Response.json({
          success: false,
          error: t('Acceso denegado: El desbloqueo de contacto requiere autorización explícita del armador (HTTP 403 Forbidden).')
        }, { status: 403 });
      }

      let snapshot = existing.vetting_snapshot_json || {};
      if (typeof snapshot !== 'object') snapshot = {};

      // 4A. Action: accept_quote / charterer_accept -> ACCEPTED_PENDING_OWNER
      if (action === 'accept_quote' || action === 'charterer_accept') {
        const isBrokerOffer = Boolean(
          snapshot.isBrokerOffer ||
          snapshot.is_broker_offer ||
          snapshot.isBlindOffer ||
          snapshot.is_blind_offer ||
          snapshot.brokerOffer ||
          snapshot.broker_fixture_id ||
          snapshot.offerSource === 'broker' ||
          action === 'charterer_accept' ||
          body.is_broker_offer
        );

        if (
          existing.status !== 'QUOTED' &&
          existing.status !== 'COUNTER_OFFER' &&
          existing.status !== 'ACCEPTED_PENDING_OWNER' &&
          !(isBrokerOffer && existing.status === 'PENDING')
        ) {
          return Response.json({
            success: false,
            error: t('Solo se pueden aceptar ofertas en estado COTIZADA o CONTRAOFERTA.')
          }, { status: 400 });
        }
        if (existing.status === 'REJECTED' || snapshot.isBlockedByOwner) {
          return Response.json({
            success: false,
            error: t('La oferta está bloqueada o rechazada por el armador.')
          }, { status: 400 });
        }

        if (isBrokerOffer) {
          snapshot.isBrokerOffer = true;
          // Notify DataBridge broker-fixtures endpoint
          try {
            const { origin: apiOrigin, secret: apiSecret, apiKey } = resolveDataBridgeTarget();
            let resolvedFixtureId = snapshot.broker_fixture_id || body.broker_fixture_id || body.fixture_id || body.fixtureId;
            const headers: Record<string, string> = {
              'Content-Type': 'application/json',
              Accept: 'application/json',
            };
            if (apiSecret) headers['Authorization'] = `Bearer ${apiSecret}`;
            if (apiKey) headers['x-api-key'] = apiKey;

            if (!resolvedFixtureId) {
              const upstreamUrl = `${apiOrigin}/api/broker-fixtures?chartererCargoId=${encodeURIComponent(singleInquiryId)}&viewer=charterer`;
              const lookupRes = await fetch(upstreamUrl, {
                method: 'GET',
                headers,
                signal: AbortSignal.timeout(3000),
              }).catch(() => null);
              if (lookupRes && lookupRes.ok) {
                const lookupData = await lookupRes.json().catch(() => ({}));
                const fixturesList = Array.isArray(lookupData.fixtures) ? lookupData.fixtures : (Array.isArray(lookupData.offers) ? lookupData.offers : []);
                if (fixturesList.length > 0 && fixturesList[0].id) {
                  resolvedFixtureId = String(fixturesList[0].id);
                }
              }
            }
            if (!resolvedFixtureId) {
              resolvedFixtureId = singleInquiryId;
            }

            // Extract charterer organization and user details from DB
            let chartererCompanyName = session.orgName && session.orgName !== 'Fletador verificado' ? session.orgName : null;
            let chartererContactName = session.fullName || null;
            let chartererEmail = session.email || null;
            let chartererPhone: string | null = null;
            const targetOrgIdForInquiry = existing.charterer_org_id || targetChartererOrgId || session.organizationId;

            if (targetOrgIdForInquiry) {
              try {
                const [orgRes, userRes] = await Promise.all([
                  pool.query('SELECT name, contact_email FROM organizations WHERE id = $1;', [targetOrgIdForInquiry]),
                  pool.query('SELECT full_name, email FROM users WHERE organization_id = $1 ORDER BY created_at ASC LIMIT 1;', [targetOrgIdForInquiry])
                ]);
                if (orgRes.rows.length > 0 && orgRes.rows[0].name) {
                  chartererCompanyName = orgRes.rows[0].name;
                }
                if (userRes.rows.length > 0) {
                  if (userRes.rows[0].full_name) chartererContactName = userRes.rows[0].full_name;
                  if (userRes.rows[0].email) chartererEmail = userRes.rows[0].email;
                }
                if (!chartererEmail && orgRes.rows.length > 0 && orgRes.rows[0].contact_email) {
                  chartererEmail = orgRes.rows[0].contact_email;
                }
              } catch (_) {}

              try {
                const phoneRes = await pool.query(
                  'SELECT phone FROM tenant_profiles WHERE id = $1 OR company_name ILIKE $2 LIMIT 1;',
                  [targetOrgIdForInquiry, `%${chartererCompanyName || ''}%`]
                );
                if (phoneRes.rows.length > 0 && phoneRes.rows[0].phone) {
                  chartererPhone = phoneRes.rows[0].phone;
                } else if (chartererCompanyName) {
                  const mcRes = await pool.query(
                    'SELECT phone FROM "Market_Contacts" WHERE company_name ILIKE $1 OR email = $2 LIMIT 1;',
                    [`%${chartererCompanyName}%`, chartererEmail]
                  );
                  if (mcRes.rows.length > 0 && mcRes.rows[0].phone) {
                    chartererPhone = mcRes.rows[0].phone;
                  }
                }
              } catch (_) {}
            }

            const bridgeRes = await fetch(`${apiOrigin}/api/broker-fixtures`, {
              method: 'PATCH',
              headers,
              body: JSON.stringify({
                id: String(resolvedFixtureId),
                charterer_cargo_id: singleInquiryId,
                action: 'charterer_accept',
                blind_status: 'accepted_by_charterer',
                charterer_accepted_at: new Date().toISOString(),
                charterer_company_name: chartererCompanyName || session.orgName || 'Fletador verificado',
                charterer_contact_name: chartererContactName || null,
                charterer_email: chartererEmail || null,
                charterer_phone: chartererPhone || null,
              }),
              signal: AbortSignal.timeout(5000),
            });

            if (!bridgeRes.ok) {
              const errBody = await bridgeRes.json().catch(() => ({}));
              console.error('[charterer-portal] DataBridge error on charterer_accept:', bridgeRes.status, errBody);
              return Response.json({
                success: false,
                error: errBody.error || `Error en DataBridge (${bridgeRes.status}): no se pudo registrar la aceptación del fletador.`
              }, { status: bridgeRes.status || 502 });
            }

            snapshot.chartererAccepted = true;
            snapshot.blindStatus = 'accepted_by_charterer';
            snapshot.broker_fixture_id = resolvedFixtureId;
            snapshot.isBrokerOffer = true;
          } catch (err: any) {
            console.error('[charterer-portal] Error contacting DataBridge for charterer_accept:', err);
            return Response.json({
              success: false,
              error: t('Fallo de conexión con DataBridge al registrar la aceptación de la oferta del bróker.')
            }, { status: 502 });
          }
        }

        const updateRes = await pool.query(`
          UPDATE cargo_inquiries
          SET 
            status = 'ACCEPTED_PENDING_OWNER',
            charterer_response_status = 'ACCEPTED_PENDING_OWNER',
            accepted_by_charterer_at = NOW(),
            vetting_snapshot_json = $1
          WHERE id = $2
          RETURNING *;
        `, [JSON.stringify(snapshot), singleInquiryId]);

        const updated = updateRes.rows[0];
        const successMessage = isBrokerOffer
          ? t('Oferta aceptada · Esperando confirmación e identificación del bróker')
          : t('Oferta aceptada con éxito. Pendiente de confirmación del armador para desbloquear contacto directo.');

        return Response.json({
          success: true,
          message: successMessage,
          inquiry: {
            id: updated.id,
            status: updated.status,
            chartererResponseStatus: updated.charterer_response_status,
            acceptedByChartererAt: updated.accepted_by_charterer_at,
            ownerContactSnapshot: null, // Strictly hidden until owner/broker confirms
            blindStatus: isBrokerOffer ? 'accepted_by_charterer' : null,
          }
        }, {
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          }
        });
      }

      // 4B. Action: counter_offer -> COUNTER_OFFER
      if (action === 'counter_offer') {
        const rawRate = body.counter_offer_rate ?? body.counterOfferRate;
        const counterOfferRate = Number(rawRate);
        if (rawRate === undefined || rawRate === null || isNaN(counterOfferRate) || !isFinite(counterOfferRate) || counterOfferRate <= 0) {
          return Response.json({
            success: false,
            error: t('El flete target de la contraoferta debe ser un número finito mayor a 0 USD/MT.')
          }, { status: 400 });
        }

        const rawNotes = body.counter_offer_notes ?? body.counterOfferNotes ?? '';
        const counterOfferNotes = String(rawNotes).trim().slice(0, 500);

        if (existing.status !== 'QUOTED' && existing.status !== 'COUNTER_OFFER') {
          return Response.json({
            success: false,
            error: t('Solo se pueden realizar contraofertas sobre cotizaciones activas.')
          }, { status: 400 });
        }

        const updateRes = await pool.query(`
          UPDATE cargo_inquiries
          SET 
            status = 'COUNTER_OFFER',
            charterer_response_status = 'COUNTER_OFFER',
            counter_offer_rate = $1,
            counter_offer_notes = $2,
            counter_offer_at = NOW()
          WHERE id = $3
          RETURNING *;
        `, [counterOfferRate, counterOfferNotes, singleInquiryId]);

        const updated = updateRes.rows[0];
        return Response.json({
          success: true,
          message: t('Contraoferta registrada y enviada al armador.'),
          inquiry: {
            id: updated.id,
            status: updated.status,
            chartererResponseStatus: updated.charterer_response_status,
            counterOfferRate: Number(updated.counter_offer_rate),
            counterOfferNotes: updated.counter_offer_notes,
            counterOfferAt: updated.counter_offer_at,
            ownerContactSnapshot: null,
          }
        }, {
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          }
        });
      }

      // 4C. Action: decline_quote -> DECLINED
      if (action === 'decline_quote') {
        const updateRes = await pool.query(`
          UPDATE cargo_inquiries
          SET 
            status = 'DECLINED',
            charterer_response_status = 'DECLINED'
          WHERE id = $1
          RETURNING *;
        `, [singleInquiryId]);

        const updated = updateRes.rows[0];
        return Response.json({
          success: true,
          message: t('Oferta descartada por el cargador.'),
          inquiry: {
            id: updated.id,
            status: updated.status,
            chartererResponseStatus: updated.charterer_response_status,
            ownerContactSnapshot: null,
          }
        }, {
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          }
        });
      }

      // 4D. Fallback: Update active cargo or attach proof in snapshot & columns
      if (body.is_active_cargo !== undefined || body.isActiveCargo !== undefined) {
        const val = Boolean(body.is_active_cargo ?? body.isActiveCargo);
        snapshot.isActiveCargo = val;
        snapshot.is_active_cargo = val;
      }
      if (body.shipper_role || body.shipperRole) {
        const rVal = String(body.shipper_role || body.shipperRole).trim().toUpperCase() === 'BROKER_MANDATE' ? 'BROKER_MANDATE' : 'PRINCIPAL';
        snapshot.shipperRole = rVal;
        snapshot.shipper_role = rVal;
      }

      const rawProofData = body.mandate_proof_data || body.mandateProofData;
      let parsedProofData: string | null = null;
      let parsedProofMime: string | null = null;
      let parsedProofName: string | null = null;
      let parsedProofSize: number | null = null;

      if (rawProofData) {
        const valRes = validateAndParseMandateProof(
          rawProofData,
          body.mandate_proof_name || body.mandateProofName,
          body.mandate_proof_mime || body.mandateProofMime
        );
        if (!valRes.valid) {
          return Response.json({ success: false, error: t(valRes.error || 'Archivo no válido') }, { status: valRes.status });
        }
        parsedProofData = valRes.dataUrl!;
        parsedProofMime = valRes.mime!;
        parsedProofName = valRes.name!;
        parsedProofSize = valRes.size!;
        snapshot.mandateProofName = parsedProofName;
        snapshot.mandate_proof_name = parsedProofName;
        snapshot.verificationStatus = 'PROOF_ATTACHED';
        snapshot.verification_status = 'PROOF_ATTACHED';
      } else if (body.mandate_proof_name || body.mandateProofName) {
        parsedProofName = String(body.mandate_proof_name || body.mandateProofName).trim();
        snapshot.mandateProofName = parsedProofName;
        snapshot.mandate_proof_name = parsedProofName;
        snapshot.verificationStatus = 'PROOF_ATTACHED';
        snapshot.verification_status = 'PROOF_ATTACHED';
      }

      if (body.verification_status || body.verificationStatus) {
        const vStatus = String(body.verification_status || body.verificationStatus).trim().toUpperCase();
        snapshot.verificationStatus = vStatus;
        snapshot.verification_status = vStatus;
      }

      // Zero-Leak: Do not duplicate base64 inside jsonb
      delete snapshot.mandateProofData;
      delete snapshot.mandate_proof_data;

      let updateRes;
      if (parsedProofData) {
        updateRes = await pool.query(`
          UPDATE cargo_inquiries
          SET 
            mandate_proof_data = $1,
            mandate_proof_mime = $2,
            mandate_proof_name = $3,
            mandate_proof_size = $4,
            vetting_snapshot_json = $5::jsonb
          WHERE id = $6
          RETURNING *;
        `, [parsedProofData, parsedProofMime, parsedProofName, parsedProofSize, JSON.stringify(snapshot), singleInquiryId]);
      } else if (parsedProofName) {
        updateRes = await pool.query(`
          UPDATE cargo_inquiries
          SET 
            mandate_proof_name = $1,
            vetting_snapshot_json = $2::jsonb
          WHERE id = $3
          RETURNING *;
        `, [parsedProofName, JSON.stringify(snapshot), singleInquiryId]);
      } else {
        updateRes = await pool.query(
          `UPDATE cargo_inquiries SET vetting_snapshot_json = $1::jsonb WHERE id = $2 RETURNING *;`,
          [JSON.stringify(snapshot), singleInquiryId]
        );
      }

      const updated = updateRes.rows[0];
      const updatedSnapshot = updated.vetting_snapshot_json || {};
      const isActiveCargo = updatedSnapshot.isActiveCargo !== undefined ? Boolean(updatedSnapshot.isActiveCargo) : true;
      const shipperRole = updatedSnapshot.shipperRole || 'PRINCIPAL';
      const hasMandateProof = Boolean(updated.mandate_proof_data || updated.mandate_proof_name || updatedSnapshot.mandateProofName);
      const outProofName = updated.mandate_proof_name || updatedSnapshot.mandateProofName || null;
      const outProofMime = updated.mandate_proof_mime || null;
      const outProofSize = updated.mandate_proof_size ? Number(updated.mandate_proof_size) : null;
      const verificationStatus = updatedSnapshot.verificationStatus || (hasMandateProof ? 'PROOF_ATTACHED' : 'UNVERIFIED');

      return Response.json({
        success: true,
        message: t('Requerimiento de carga actualizado correctamente.'),
        inquiry: {
          id: updated.id,
          isActiveCargo,
          shipperRole,
          verificationStatus,
          hasMandateProof,
          mandateProofName: outProofName,
          mandateProofMime: outProofMime,
          mandateProofSize: outProofSize,
          is_active_cargo: isActiveCargo,
          shipper_role: shipperRole,
          verification_status: verificationStatus,
          mandate_proof_name: outProofName,
          mandate_proof_mime: outProofMime,
          mandate_proof_size: outProofSize,
        }
      }, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        }
      });
    }

    return Response.json({ success: false, error: t('Ruta no encontrada o método no permitido (HTTP 404/405)') }, { status: 404 });

  } catch (error: any) {
    console.error('[charterer-portal] Error procesando solicitud:', error);
    return Response.json({
      success: false,
      error: t(`Error interno de servidor: ${error?.message || 'Error desconocido'}`)
    }, { status: 500 });
  }
};

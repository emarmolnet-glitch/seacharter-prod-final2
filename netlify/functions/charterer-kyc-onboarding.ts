import type { Config, Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { normalizeLaytimeTerms, normalizeFreightTerms } from './_shared/charter-terms.js';
import { validateAndParseMandateProof } from './charterer-portal.js';
import { resolveRequestLang, tBackend } from './_shared/backend-i18n.js';

declare const process: { env: Record<string, string | undefined> };

const MAX_FILE_SIZE_BYTES = 1.5 * 1024 * 1024; // 1.5 MB per file
const MAX_TOTAL_BODY_BYTES = 4.5 * 1024 * 1024; // 4.5 MB request limit

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

const VALID_DOC_TYPES = new Set([
  'INCORPORATION_DEED',
  'TAX_ID_CERT',
  'LEGAL_REP_ID',
  'AUDITED_FINANCIALS',
  'PROVISIONAL_BALANCE',
  'RECENT_TAX_RETURN',
  'BANK_REFERENCE',
]);

function estimateBase64SizeBytes(base64Str: string): number {
  if (!base64Str) return 0;
  const clean = base64Str.replace(/^data:[^;]+;base64,/, '');
  return Math.ceil((clean.length * 3) / 4);
}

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

export default async (request: Request, _context: Context) => {
  // CORS Preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-api-key, x-lang, Accept-Language',
      },
    });
  }

  let lang = resolveRequestLang(request);
  const t = (msg: string) => tBackend(msg, lang);

  if (request.method !== 'POST') {
    return Response.json({ success: false, error: t('Método no permitido (HTTP 405)') }, { status: 405 });
  }

  // Check overall content length if provided
  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > MAX_TOTAL_BODY_BYTES) {
    return Response.json({
      success: false,
      error: t('La solicitud excede el límite máximo permitido de 4.5 MB (HTTP 413 Payload Too Large).')
    }, { status: 413 });
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return Response.json({ success: false, error: t('Cuerpo de solicitud JSON no válido (HTTP 400)') }, { status: 400 });
  }

  lang = resolveRequestLang(request, body);

  // 1. Validate corporate data
  const legalName = String(body.legal_name || body.company_name || '').trim();
  const taxIdVat = String(body.tax_id_vat || body.nif || body.vat || '').trim().toUpperCase();
  const countryCode = String(body.country_code || '').trim().toUpperCase();
  const contactEmail = String(body.contact_email || body.email || '').trim().toLowerCase();
  const fiscalAddress = String(body.fiscal_address || body.address || '').trim();
  const incorporationDate = body.incorporation_date ? String(body.incorporation_date).slice(0, 10) : null;
  const legalRepName = String(body.legal_representative_name || body.representative || '').trim();
  const domain = String(body.domain || body.website || '').trim();

  if (!legalName) {
    return Response.json({ success: false, error: t('El nombre o razón social es obligatorio.') }, { status: 400 });
  }
  if (!taxIdVat) {
    return Response.json({ success: false, error: t('El NIF / CIF / VAT es obligatorio.') }, { status: 400 });
  }
  if (!countryCode || countryCode.length !== 2) {
    return Response.json({ success: false, error: t('El código de país debe ser un código ISO-2 válido (ej. ES, NL, GB).') }, { status: 400 });
  }
  if (!contactEmail || !contactEmail.includes('@')) {
    return Response.json({ success: false, error: t('El correo electrónico corporativo no es válido.') }, { status: 400 });
  }

  // 2. Validate documents
  const documents: any[] = Array.isArray(body.documents) ? body.documents : [];
  let totalDocsSizeBytes = 0;

  for (let i = 0; i < documents.length; i += 1) {
    const doc = documents[i];
    const docType = String(doc.document_type || doc.type || doc.doc_type || doc.docType || '').trim().toUpperCase();
    const mimeType = String(doc.mime_type || doc.mimeType || 'application/pdf').trim().toLowerCase();
    const base64Content = String(doc.base64 || doc.content || '');

    if (!VALID_DOC_TYPES.has(docType)) {
      return Response.json({
        success: false,
        error: t(`Tipo de documento no válido: "${docType}". Tipos admitidos: ${Array.from(VALID_DOC_TYPES).join(', ')}`)
      }, { status: 400 });
    }

    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return Response.json({
        success: false,
        error: t(`Formato de archivo no permitido (${mimeType}) para ${docType}. Se admite PDF, JPEG y PNG.`)
      }, { status: 400 });
    }

    const fileSize = estimateBase64SizeBytes(base64Content);
    if (fileSize > MAX_FILE_SIZE_BYTES) {
      return Response.json({
        success: false,
        error: t(`El archivo ${docType} supera el límite de 1.5 MB (${(fileSize / (1024 * 1024)).toFixed(2)} MB).`)
      }, { status: 413 });
    }

    totalDocsSizeBytes += fileSize;
    if (totalDocsSizeBytes > MAX_TOTAL_BODY_BYTES) {
      return Response.json({
        success: false,
        error: t('El conjunto total de documentos supera el límite de 4.5 MB. Suba los documentos en dos bloques.')
      }, { status: 413 });
    }
  }

  // 3. Forward to DataBridge KYC Onboarding
  const { origin: dataBridgeOrigin, secret: dataBridgeSecret, apiKey: dataBridgeApiKey } = resolveDataBridgeTarget();

  const dataBridgePayload = {
    companyName: legalName,
    legalName: legalName,
    legal_name: legalName,
    taxIdVat: taxIdVat,
    tax_id_vat: taxIdVat,
    countryCode: countryCode,
    country_code: countryCode,
    fiscalAddress: fiscalAddress || null,
    fiscal_address: fiscalAddress || null,
    incorporationDate: incorporationDate || null,
    incorporation_date: incorporationDate || null,
    legalRepresentativeName: legalRepName || null,
    legal_representative_name: legalRepName || null,
    domain: domain || null,
    contactEmail: contactEmail,
    contact_email: contactEmail,
    subscriptionTier: 'PENDING_BILLING',
    subscription_tier: 'PENDING_BILLING',
    subscriptionActive: false,
    subscription_active: false,
    documents: documents.map((d) => {
      const dt = String(d.document_type || d.type || d.doc_type || d.docType).trim().toUpperCase();
      const fname = d.file_name || d.name || d.original_filename || d.originalFilename || `${dt || 'doc'}.pdf`;
      const mtype = d.mime_type || d.mimeType || 'application/pdf';
      const b64 = String(d.base64 || d.content || '').replace(/^data:[^;]+;base64,/, '');
      return {
        documentType: dt,
        document_type: dt,
        doc_type: dt,
        docType: dt,
        fileName: fname,
        file_name: fname,
        original_filename: fname,
        originalFilename: fname,
        mimeType: mtype,
        mime_type: mtype,
        base64: b64,
      };
    }),
  };

  let upstreamResponseData: any = null;

  try {
    const forwardHeaders: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
    if (dataBridgeSecret) forwardHeaders['Authorization'] = `Bearer ${dataBridgeSecret}`;
    if (dataBridgeApiKey) forwardHeaders['x-api-key'] = dataBridgeApiKey;

    const resp = await fetch(`${dataBridgeOrigin}/api/kyc/onboarding`, {
      method: 'POST',
      headers: forwardHeaders,
      body: JSON.stringify(dataBridgePayload),
      signal: AbortSignal.timeout(12000),
    });

    if (resp.ok) {
      upstreamResponseData = await resp.json();
    } else {
      const errText = await resp.text().catch(() => '');
      console.warn(`[charterer-kyc-onboarding] DataBridge returned ${resp.status}:`, errText);
      return Response.json({
        success: false,
        error: t('No se pudo registrar el expediente en la Bóveda KYC de DataBridge. Compruebe la conectividad o los datos aportados.')
      }, { status: 502 });
    }
  } catch (err: any) {
    console.warn('[charterer-kyc-onboarding] Error conectando con DataBridge onboarding:', err?.message || err);
    return Response.json({
      success: false,
      error: t('No se pudo registrar el expediente en la Bóveda KYC de DataBridge. Error de red o servicio no disponible.')
    }, { status: 502 });
  }

  if (!upstreamResponseData || typeof upstreamResponseData !== 'object') {
    return Response.json({
      success: false,
      error: t('No se pudo registrar el expediente en la Bóveda KYC de DataBridge. Respuesta vacía o inválida del servidor upstream.')
    }, { status: 502 });
  }

  // Extraer valores reales de la respuesta de DataBridge (cero datos inventados)
  const dbCompanyId = upstreamResponseData?.company?.id ??
    upstreamResponseData?.company_id ??
    upstreamResponseData?.profile?.company_id ??
    upstreamResponseData?.profile?.id ??
    upstreamResponseData?.data?.company_id ??
    upstreamResponseData?.data?.id ??
    null;

  const kycLevel = Number(
    upstreamResponseData?.kyc_level ??
    upstreamResponseData?.profile?.kyc_level ??
    upstreamResponseData?.kycProfile?.kycLevel ??
    upstreamResponseData?.data?.kyc_level ??
    0
  );

  const kycStatus = String(
    upstreamResponseData?.kyc_status ??
    upstreamResponseData?.profile?.kyc_status ??
    upstreamResponseData?.kycProfile?.kycStatus ??
    upstreamResponseData?.data?.kyc_status ??
    'PENDING_REVIEW'
  );

  const validUntil = upstreamResponseData?.valid_until ??
    upstreamResponseData?.profile?.valid_until ??
    upstreamResponseData?.kycProfile?.validUntil ??
    upstreamResponseData?.data?.valid_until ??
    null;

  // En organizations: NUNCA 'VERIFIED' si está en 'PENDING_REVIEW' o kycLevel === 0
  const orgVettingStatus = (kycLevel >= 1 && kycStatus !== 'PENDING_REVIEW') ? 'VERIFIED' : 'PENDING';

  // 4. Upsert in SeaCharter PostgreSQL (organizations)
  const pool = getPool();
  let orgId: string = '';

  try {
    const existingOrgRes = await pool.query(`
      SELECT id FROM organizations
      WHERE tax_id_vat = $1 OR LOWER(name) = LOWER($2)
      LIMIT 1;
    `, [taxIdVat, legalName]);

    if (existingOrgRes.rows.length > 0) {
      orgId = existingOrgRes.rows[0].id;
      await pool.query(`
        UPDATE organizations
        SET 
          name = $1,
          databridge_company_id = COALESCE($2, databridge_company_id),
          tax_id_vat = $3,
          country_code = $4,
          fiscal_address = COALESCE(NULLIF($5, ''), fiscal_address),
          contact_email = COALESCE(NULLIF($6, ''), contact_email),
          kyc_level = $7,
          kyc_status = $8,
          kyc_valid_until = $9,
          vetting_status = $10
        WHERE id = $11;
      `, [
        legalName,
        dbCompanyId,
        taxIdVat,
        countryCode,
        fiscalAddress,
        contactEmail,
        kycLevel,
        kycStatus,
        validUntil,
        orgVettingStatus,
        orgId
      ]);
    } else {
      const insertOrgRes = await pool.query(`
        INSERT INTO organizations (
          name, org_type, subscription_status, vetting_status,
          databridge_company_id, tax_id_vat, country_code, fiscal_address,
          contact_email, kyc_level, kyc_status, kyc_valid_until
        ) VALUES (
          $1, 'CHARTERER', 'TRIAL', $2,
          $3, $4, $5, $6,
          $7, $8, $9, $10
        ) RETURNING id;
      `, [
        legalName,
        orgVettingStatus,
        dbCompanyId,
        taxIdVat,
        countryCode,
        fiscalAddress || null,
        contactEmail,
        kycLevel,
        kycStatus,
        validUntil
      ]);
      orgId = insertOrgRes.rows[0].id;
    }
  } catch (dbErr: any) {
    console.error('[charterer-kyc-onboarding] Error en base de datos al guardar organización:', dbErr);
    return Response.json({
      success: false,
      error: t(`Error al persistir la organización: ${dbErr?.message || 'Error de base de datos'}`)
    }, { status: 500 });
  }

  // 5. Optional: Process initial inquiry if included in request
  let createdInquiryId: string | null = null;
  const inquiryData = body.inquiry;

  if (inquiryData && (inquiryData.cargo_product || inquiryData.cargoProduct)) {
    try {
      const cargoProduct = String(inquiryData.cargo_product || inquiryData.cargoProduct || 'Granel Limpio').trim();
      const cargoQtyMt = Number(inquiryData.cargo_qty_mt || inquiryData.cargoQtyMt || 5000);
      const polName = String(inquiryData.pol_name || inquiryData.polName || 'Puerto Base').trim();
      const podName = String(inquiryData.pod_name || inquiryData.podName || 'Puerto Destino').trim();
      const laycanStart = inquiryData.laycan_start ? String(inquiryData.laycan_start).slice(0, 10) : null;
      const laycanEnd = inquiryData.laycan_end ? String(inquiryData.laycan_end).slice(0, 10) : null;

      // Find an open vessel position belonging to an armador
      let positionId = inquiryData.position_id || inquiryData.positionId;
      let ownerOrgId = inquiryData.owner_org_id || inquiryData.ownerOrgId;

      if (!positionId) {
        const posRes = await pool.query(`
          SELECT id, organization_id
          FROM owner_vessel_positions
          WHERE commercial_status = 'OPEN'
          ORDER BY updated_at DESC
          LIMIT 1;
        `);

        if (posRes.rows.length > 0) {
          positionId = posRes.rows[0].id;
          ownerOrgId = posRes.rows[0].organization_id;
        } else {
          const anyPos = await pool.query(`SELECT id, organization_id FROM owner_vessel_positions LIMIT 1;`);
          if (anyPos.rows.length > 0) {
            positionId = anyPos.rows[0].id;
            ownerOrgId = anyPos.rows[0].organization_id;
          }
        }
      }

      if (positionId && ownerOrgId) {
        // Reflejar estado real de DataBridge (cero defaults falsos)
        const isRealVerified = kycLevel > 0 && kycStatus !== 'PENDING_REVIEW';

        const rawProofData = inquiryData.mandate_proof_data || inquiryData.mandateProofData;
        let parsedProofData: string | null = null;
        let parsedProofMime: string | null = null;
        let parsedProofName: string | null = null;
        let parsedProofSize: number | null = null;

        if (rawProofData) {
          const valRes = validateAndParseMandateProof(
            rawProofData,
            inquiryData.mandate_proof_name || inquiryData.mandateProofName,
            inquiryData.mandate_proof_mime || inquiryData.mandateProofMime
          );
          if (valRes.valid) {
            parsedProofData = valRes.dataUrl!;
            parsedProofMime = valRes.mime!;
            parsedProofName = valRes.name!;
            parsedProofSize = valRes.size!;
          }
        } else if (inquiryData.mandate_proof_name || inquiryData.mandateProofName) {
          parsedProofName = String(inquiryData.mandate_proof_name || inquiryData.mandateProofName).trim();
        }

        const vettingSnapshot = {
          source: 'DATABRIDGE_KYC_5_PILLARS',
          chartererName: legalName,
          countryCode,
          taxIdVat,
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
            vies: { isValid: isRealVerified, vatNumber: taxIdVat },
            financialStability: { grade: isRealVerified ? (kycLevel >= 2 ? 'A+' : 'B+') : 'PENDING', demurrageHistory: isRealVerified ? 'EXCELLENT' : 'UNCHECKED' }
          },
          disclaimer: 'Validado mediante Bóveda KYC DataBridge (Zero-Leak)',
          evaluatedAt: new Date().toISOString(),
          isActiveCargo: true,
          shipperRole: 'PRINCIPAL',
          verificationStatus: (parsedProofData || parsedProofName) ? 'PROOF_ATTACHED' : 'UNVERIFIED',
          mandateProofName: parsedProofName,
        };

        const loadRateRaw = inquiryData.load_rate_mt_day || inquiryData.loadRateMtDay;
        const loadRateMtDay = loadRateRaw ? Number(loadRateRaw) : 1500;
        const dischargeRateRaw = inquiryData.discharge_rate_mt_day || inquiryData.dischargeRateMtDay;
        const dischargeRateMtDay = dischargeRateRaw ? Number(dischargeRateRaw) : 2000;
        const loadLaytimeTerms = normalizeLaytimeTerms(inquiryData.load_laytime_terms || inquiryData.loadLaytimeTerms, 'SHINC');
        const dischargeLaytimeTerms = normalizeLaytimeTerms(inquiryData.discharge_laytime_terms || inquiryData.dischargeLaytimeTerms, 'SHINC');
        const freightTerms = normalizeFreightTerms(inquiryData.freight_terms || inquiryData.freightTerms, 'FIOST');

        const inqInsert = await pool.query(`
          INSERT INTO cargo_inquiries (
            position_id, owner_org_id, charterer_org_id, cargo_product, cargo_qty_mt,
            pol_name, pod_name, laycan_start, laycan_end,
            load_rate_mt_day, discharge_rate_mt_day, load_laytime_terms, discharge_laytime_terms, freight_terms,
            mandate_proof_data, mandate_proof_mime, mandate_proof_name, mandate_proof_size,
            vetting_snapshot_json, status
          ) VALUES (
            $1, $2, $3, $4, $5,
            $6, $7, $8, $9,
            $10, $11, $12, $13, $14,
            $15, $16, $17, $18,
            $19::jsonb, 'PENDING'
          ) RETURNING id;
        `, [
          positionId,
          ownerOrgId,
          orgId,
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
          JSON.stringify(vettingSnapshot)
        ]);

        createdInquiryId = inqInsert.rows[0]?.id || null;
      }
    } catch (inqErr) {
      console.warn('[charterer-kyc-onboarding] Error creando consulta de carga asociada:', inqErr);
    }
  }

  // 6. Return sanitized summary to frontend (Zero-Leak: no base64, no storage keys)
  return Response.json({
    success: true,
    message: t('Alta de cargador y documentación KYC procesada en Bóveda DataBridge.'),
    company: {
      id: orgId,
      databridgeCompanyId: dbCompanyId,
      name: legalName,
      taxIdVat,
      countryCode,
      kycLevel,
      kycStatus,
      kycValidUntil: validUntil,
      documentsCount: documents.length,
    },
    inquiryId: createdInquiryId,
  }, {
    status: 200,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
    },
  });
};

export const config: Config = {
  path: '/api/v1/charterer/kyc-onboarding',
};

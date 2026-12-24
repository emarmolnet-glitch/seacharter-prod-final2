import type { Context } from '@netlify/functions';
import crypto from 'crypto';
import { getPool } from '../../db/index.js';
import { emitReputationEvent } from './_shared/databridge-reputation.js';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, x-organization-id, x-role, x-api-key',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

function escapeHtml(str: any): string {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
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

function formatLaycanRange(from: any, to: any, fallback?: string): string {
  const safeFrom = formatSafeIsoDate(from);
  const safeTo = formatSafeIsoDate(to);
  if (safeFrom && safeTo) {
    return `${safeFrom} - ${safeTo}`;
  }
  if (safeFrom) return safeFrom;
  if (safeTo) return safeTo;
  if (fallback && typeof fallback === 'string' && fallback.trim()) {
    return fallback.trim();
  }
  return 'A convenir';
}

export default async (request: Request, _context: Context) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (request.method !== 'POST') {
    return Response.json(
      { ok: false, error: 'Método no permitido. Utilice POST.' },
      { status: 405, headers: CORS_HEADERS }
    );
  }

  // Role authorization check: BROKER, OWNER, ADMIN, SUPER_ADMIN
  const role = (request.headers.get('x-role') || '').trim().toUpperCase();
  if (role && !['BROKER', 'OWNER', 'ADMIN', 'SUPER_ADMIN'].includes(role)) {
    return Response.json(
      { ok: false, error: 'Acceso no autorizado. Se requiere rol de Bróker, Armador o Administrador.' },
      { status: 403, headers: CORS_HEADERS }
    );
  }

  const pool = getPool();

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return Response.json(
      { ok: false, error: 'Cuerpo de petición JSON inválido.' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const {
    fixtureId,
    fixture_id,
    portRole,
    port_role,
    portName,
    port_name,
    agencyName,
    agency_name,
    agencyEmail,
    agency_email,
    companyId,
    company_id,
    protectAgencyNomination,
    protect_agency_nomination,
    notes = '',
    vesselSpecs = {},
    vessel_specs = {},
    lang: inputLang,
    language: inputLanguage,
  } = body;

  const rawLang = String(inputLang || inputLanguage || 'en').trim().toLowerCase();
  const lang: 'en' | 'es' = rawLang === 'es' ? 'es' : 'en';

  const effectiveFixtureId = fixtureId || fixture_id;
  const normalizedPortRole = String(portRole || port_role || 'POL').trim().toUpperCase();
  if (!['POL', 'POD'].includes(normalizedPortRole)) {
    return Response.json(
      { ok: false, error: 'El campo portRole debe ser "POL" o "POD".' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const normalizedAgencyEmail = String(agencyEmail || agency_email || '').trim().toLowerCase();
  if (!normalizedAgencyEmail || !normalizedAgencyEmail.includes('@')) {
    return Response.json(
      { ok: false, error: 'Se requiere un correo electrónico de agencia válido en agencyEmail.' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const effectiveAgencyName = String(agencyName || agency_name || 'Agencia Consignataria').trim();
  const effectiveProtectAgencyNomination = Boolean(
    protectAgencyNomination != null ? protectAgencyNomination : protect_agency_nomination
  );
  const effectiveVesselSpecs = { ...vesselSpecs, ...vessel_specs };
  const effectiveCompanyId = companyId != null ? companyId : company_id;

  try {
    // 1. Resolve or Draft fixture in broker_fixtures
    let fixture: any = null;

    if (effectiveFixtureId) {
      const fixRes = await pool.query(
        `SELECT * FROM broker_fixtures WHERE id::text = $1 LIMIT 1;`,
        [String(effectiveFixtureId)]
      );
      if (fixRes.rows && fixRes.rows.length > 0) {
        fixture = fixRes.rows[0];
      }
    }

    // If fixture not found or not provided (e.g. opened from an estimation), create lightweight draft
    if (!fixture) {
      const draftBrokerUserId = (request.headers.get('x-user-id') || 'broker').trim();
      const draftPortName = String(portName || port_name || '').trim();
      const draftLoadPort = (normalizedPortRole === 'POL' ? draftPortName : (body.load_port || body.loadPort || 'TBN')).trim() || 'TBN';
      const draftDischargePort = (normalizedPortRole === 'POD' ? draftPortName : (body.discharge_port || body.dischargePort || 'TBN')).trim() || 'TBN';
      const draftCargoType = (body.cargo_type || body.cargoType || 'Dry Bulk').trim() || 'Dry Bulk';
      const draftQuantityMt = Number(body.quantity_mt || body.quantityMt || 0) || null;

      const draftVesselName = (
        effectiveVesselSpecs.vesselName ||
        effectiveVesselSpecs.vessel_name ||
        'M/V TBN'
      ).trim();

      const draftVesselImo = (
        effectiveVesselSpecs.vesselImo ||
        effectiveVesselSpecs.vessel_imo ||
        ''
      ).trim() || null;

      const draftDwt = effectiveVesselSpecs.dwt || effectiveVesselSpecs.vesselDwt || null;
      const draftGt = effectiveVesselSpecs.gt || effectiveVesselSpecs.vesselGt || null;
      const draftNrt = effectiveVesselSpecs.nrt || effectiveVesselSpecs.vesselNrt || null;
      const draftLoa = effectiveVesselSpecs.loa || effectiveVesselSpecs.vesselLoa || null;
      const draftBeam = effectiveVesselSpecs.beam || effectiveVesselSpecs.vesselBeam || null;
      const draftDraft = effectiveVesselSpecs.draft || effectiveVesselSpecs.vesselDraft || null;

      const insertDraftRes = await pool.query(
        `INSERT INTO broker_fixtures (
           broker_user_id,
           company_id,
           counterparty_name,
           counterparty_email,
           load_port,
           discharge_port,
           cargo_type,
           quantity_mt,
           vessel_name,
           vessel_imo,
           vessel_dwt,
           vessel_gt,
           vessel_nrt,
           vessel_loa,
           vessel_beam,
           vessel_draft,
           status,
           timeline_events_json,
           created_at,
           updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, 'INDICATION', '[]'::jsonb, NOW(), NOW()
         ) RETURNING *;`,
        [
          draftBrokerUserId,
          effectiveCompanyId ? Number(effectiveCompanyId) : null,
          effectiveAgencyName,
          normalizedAgencyEmail,
          draftLoadPort,
          draftDischargePort,
          draftCargoType,
          draftQuantityMt,
          draftVesselName,
          draftVesselImo,
          draftDwt && Number(draftDwt) > 0 ? Number(draftDwt) : null,
          draftGt && Number(draftGt) > 0 ? Number(draftGt) : null,
          draftNrt && Number(draftNrt) > 0 ? Number(draftNrt) : null,
          draftLoa && Number(draftLoa) > 0 ? Number(draftLoa) : null,
          draftBeam && Number(draftBeam) > 0 ? Number(draftBeam) : null,
          draftDraft && Number(draftDraft) > 0 ? Number(draftDraft) : null,
        ]
      );
      fixture = insertDraftRes.rows[0];
    }

    // 2. Resolve Port Name & Operation
    const resolvedPortName = String(
      portName || port_name || (normalizedPortRole === 'POL' ? fixture.load_port : fixture.discharge_port) || ''
    ).trim();
    const operationNameEn = normalizedPortRole === 'POL' ? 'Loading' : 'Discharging';
    const operationNameEs = normalizedPortRole === 'POL' ? 'Carga' : 'Descarga';
    const operationName = lang === 'en' ? operationNameEn : operationNameEs;

    // 3. Resolve Vessel Technical Specs (ZERO-LEAK: Only technical characteristics)
    const effectiveVesselName = (
      effectiveVesselSpecs.vesselName ||
      effectiveVesselSpecs.vessel_name ||
      fixture.vessel_name ||
      fixture.linked_vessel_name ||
      ''
    ).trim();
    const isNominated = Boolean(
      effectiveVesselName &&
      !/^TBN$/i.test(effectiveVesselName) &&
      !/M\/V TBN/i.test(effectiveVesselName)
    );

    const effectiveImo = (
      effectiveVesselSpecs.vesselImo ||
      effectiveVesselSpecs.vessel_imo ||
      fixture.vessel_imo ||
      fixture.linked_vessel_imo ||
      ''
    ).trim();

    const rawDwt = effectiveVesselSpecs.dwt || effectiveVesselSpecs.vesselDwt || fixture.vessel_dwt || fixture.dwt || fixture.quantity_mt || null;
    const rawGt = effectiveVesselSpecs.gt || effectiveVesselSpecs.vesselGt || fixture.vessel_gt || fixture.gt || null;
    const rawNrt = effectiveVesselSpecs.nrt || effectiveVesselSpecs.vesselNrt || fixture.vessel_nrt || fixture.nrt || null;
    const rawLoa = effectiveVesselSpecs.loa || effectiveVesselSpecs.vesselLoa || fixture.vessel_loa || fixture.loa || null;
    const rawBeam = effectiveVesselSpecs.beam || effectiveVesselSpecs.vesselBeam || fixture.vessel_beam || fixture.beam || null;
    const rawDraft = effectiveVesselSpecs.draft || effectiveVesselSpecs.vesselDraft || fixture.vessel_draft || fixture.draft || null;

    const technicalSpecs = {
      vesselName: isNominated ? effectiveVesselName : 'M/V TBN',
      vesselImo: isNominated && effectiveImo ? effectiveImo : null,
      dwt: rawDwt && Number(rawDwt) > 0 ? rawDwt : null,
      gt: rawGt && Number(rawGt) > 0 ? rawGt : null,
      nrt: rawNrt && Number(rawNrt) > 0 ? rawNrt : null,
      loa: rawLoa && Number(rawLoa) > 0 ? rawLoa : null,
      beam: rawBeam && Number(rawBeam) > 0 ? rawBeam : null,
      draft: rawDraft && Number(rawDraft) > 0 ? rawDraft : null,
    };

    // 4. Base URL Resolution (Prioritize MAGIC_LINK_BASE_URL if starting with https://)
    let baseUrl = '';
    const magicLinkBase = (process.env.MAGIC_LINK_BASE_URL || '').trim();
    if (magicLinkBase.startsWith('https://')) {
      baseUrl = magicLinkBase.replace(/\/+$/, '');
    } else {
      const origin = request.headers.get('origin') || request.headers.get('referer');
      if (origin) {
        try {
          const u = new URL(origin);
          baseUrl = u.origin;
        } catch (_) {}
      }
      if (!baseUrl) {
        baseUrl = process.env.URL || 'https://neon-seachartercorepro-4ce09d.netlify.app';
      }
    }
    baseUrl = baseUrl.replace(/\/+$/, '');

    // 5. Generate Secure Token in guest_invites (SHA-256, validity 15 days, max_uses = 20)
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');

    const insertInvRes = await pool.query(
      `INSERT INTO guest_invites (
         token_hash,
         invite_type,
         expediente_id,
         company_id,
         company_name,
         invited_email,
         invited_role,
         protect_agency_nomination,
         max_uses,
         use_count,
         status,
         expires_at,
         created_at
       ) VALUES ($1, 'PDA_REQUEST', $2, $3, $4, $5, 'AGENT', $6, 20, 0, 'SENT', NOW() + INTERVAL '15 days', NOW())
       RETURNING id;`,
      [
        tokenHash,
        String(fixture.id),
        effectiveCompanyId ? Number(effectiveCompanyId) : (fixture.company_id || null),
        effectiveAgencyName,
        normalizedAgencyEmail,
        effectiveProtectAgencyNomination,
      ]
    );

    const inviteId = insertInvRes.rows?.[0]?.id || null;
    const ctaUrl = `${baseUrl}/pda-invite?token=${rawToken}`;

    // 5.1 Emit PDA_REQUESTED event to DataBridge (non-blocking)
    try {
      const realFixtureRef =
        String(
          fixture.reference ||
          fixture.fixture_reference ||
          fixture.expediente_ref ||
          fixture.expediente_id ||
          ''
        ).trim() || `FIX-${fixture.id}`;

      await emitReputationEvent({
        source_app: 'SEACHARTER',
        event_type: 'PDA_REQUESTED',
        company_id: effectiveCompanyId ? Number(effectiveCompanyId) : undefined,
        email: normalizedAgencyEmail,
        company_name: effectiveAgencyName,
        port_base: resolvedPortName,
        expediente_ref: realFixtureRef,
        metadata: {
          port: resolvedPortName,
          port_name: resolvedPortName,
          port_role: normalizedPortRole,
          fixture_id: fixture.id,
          invite_id: inviteId,
          protect_agency_nomination: effectiveProtectAgencyNomination,
        },
      });
    } catch (repErr) {
      console.warn('[send-pda-invite] Non-blocking reputation sync notice:', repErr);
    }

    // 6. Record timeline event in broker_fixtures
    const timelineEvent = {
      type: 'PDA_INVITE_SENT',
      at: new Date().toISOString(),
      sent_at: new Date().toISOString(),
      port: resolvedPortName,
      port_role: normalizedPortRole,
      agency_name: effectiveAgencyName,
      agency_email: normalizedAgencyEmail,
      invite_id: inviteId,
      protect_agency_nomination: effectiveProtectAgencyNomination,
      notes: notes || null,
    };

    await pool.query(
      `UPDATE broker_fixtures
       SET timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $1::jsonb,
           updated_at = NOW()
       WHERE id = $2;`,
      [JSON.stringify([timelineEvent]), fixture.id]
    );

    // 7. Dispatch HTML email via Resend (Aesthetic #0f172a, Outlook compatible button, strict Zero-Leak)
    const resendApiKey = process.env.RESEND_API_KEY;
    const resendFromEmail = process.env.RESEND_FROM_EMAIL || 'Chartering Desk · Charter Core PRO <chartering@chartercorepro.com>';

    let emailSent = false;
    let emailError: string | null = null;

    const offerRef = `OFF-${fixture.id}`;
    const commodity = fixture.cargo_type || (lang === 'en' ? 'General Cargo' : 'Carga General');
    const quantityMt = fixture.quantity_mt != null ? Number(fixture.quantity_mt) : null;
    const effectiveLaycan = formatLaycanRange(fixture.laycan_start, fixture.laycan_end, lang === 'en' ? 'TBN / Prompt' : 'A convenir');

    const emailSubject = lang === 'en'
      ? `Charter Core PRO — Port PDA Proforma Request · ${resolvedPortName || 'Port'} (${normalizedPortRole}) · Ref: ${offerRef}`
      : `Charter Core PRO — Solicitud de Proforma PDA · ${resolvedPortName || 'Puerto'} (${normalizedPortRole}) · Ref: ${offerRef}`;

    const logoUrl = process.env.EMAIL_LOGO_URL || 'https://calm-shortbread-55bcfc.netlify.app/assets/logo%20charter%20core%20pro.png';

    const emailHtml = `
<!DOCTYPE html>
<html lang="${lang}">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(emailSubject)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08); border: 1px solid #e2e8f0;">
          <!-- CABECERA #0f172a EN TABLA -->
          <tr>
            <td style="background-color: #0f172a; padding: 24px 28px;">
              <table width="100%" border="0" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="left" valign="middle">
                    <img src="${escapeHtml(logoUrl)}" alt="Charter Core PRO" width="175" border="0" style="display:block;border:0;outline:none;text-decoration:none;max-width:190px;height:auto;color:#ffffff;font-weight:800;" />
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:4px 10px;font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#fef3c7;background-color:#78350f;border:1px solid #b45309;border-radius:9999px;">
                      PDA REQUEST · AGENCY
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- CUERPO PRINCIPAL -->
          <tr>
            <td style="padding: 28px 32px 20px;">
              <p style="font-size: 15px; color: #0f172a; margin: 0 0 14px; font-weight: 600; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                ${lang === 'en' ? `Dear ${escapeHtml(effectiveAgencyName)},` : `Estimados/as Sres./Sras. de ${escapeHtml(effectiveAgencyName)},`}
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 22px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                ${lang === 'en'
                  ? `We kindly request your official Port Disbursement Account (<strong style="color: #0f172a;">PDA</strong>) proforma quotation for the upcoming port call in <strong style="color: #0284c7;">${escapeHtml(resolvedPortName || 'Port of Call')}</strong> (${escapeHtml(operationNameEn)}):`
                  : `Se solicita su proforma de costes de escala (<strong style="color: #0f172a;">Port Disbursement Account - PDA</strong>) para la siguiente escala prevista en <strong style="color: #0284c7;">${escapeHtml(resolvedPortName || 'Puerto de escala')}</strong> (${escapeHtml(operationNameEs)}):`
                }
              </p>

              <!-- TABLA DE DATOS DE ESCALA (ZERO-LEAK) -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; margin-bottom: 24px;">
                <tr>
                  <td colspan="2" style="background-color: #0f172a; padding: 10px 14px; font-size: 13px; font-weight: 800; color: #ffffff; letter-spacing: 0.02em; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Port Call Particulars' : 'Datos de la Escala'}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Reference:' : 'Referencia:'}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(offerRef)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Port / Role:' : 'Puerto / Rol:'}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(resolvedPortName)} (${escapeHtml(normalizedPortRole)} · ${escapeHtml(operationName)})
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Operation:' : 'Operación:'}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(lang === 'en' ? `${operationNameEn} of Cargo` : `${operationNameEs} de Mercancía`)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Commodity:' : 'Mercancía:'}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(commodity)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Cargo Quantity:' : 'Volumen a operar:'}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${quantityMt ? escapeHtml(Number(quantityMt).toLocaleString()) + ' MT' : (lang === 'en' ? 'TBN / As agreed' : 'A convenir')}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Laycan Window:' : 'Ventana Laycan:'}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(effectiveLaycan)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #1e293b; font-weight: 700; text-transform: uppercase; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Vessel / Type:' : 'Buque / Tipo:'}
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(technicalSpecs.vesselName)}${technicalSpecs.vesselImo ? ' (IMO: ' + escapeHtml(technicalSpecs.vesselImo) + ')' : ''}
                  </td>
                </tr>
                ${technicalSpecs.dwt ? `
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Summer DWT:' : 'DWT:'}
                  </td>
                  <td style="padding: 8px 14px; font-size: 12px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(Number(technicalSpecs.dwt).toLocaleString())} MT
                  </td>
                </tr>` : ''}
                ${technicalSpecs.gt ? `
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Gross Tonnage (GT):' : 'GT:'}
                  </td>
                  <td style="padding: 8px 14px; font-size: 12px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(Number(technicalSpecs.gt).toLocaleString())}
                  </td>
                </tr>` : ''}
                ${technicalSpecs.loa ? `
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Length Overall (LOA):' : 'Eslora (LOA):'}
                  </td>
                  <td style="padding: 8px 14px; font-size: 12px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(technicalSpecs.loa)} m
                  </td>
                </tr>` : ''}
                ${technicalSpecs.draft ? `
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${lang === 'en' ? 'Max Draft:' : 'Calado máximo:'}
                  </td>
                  <td style="padding: 8px 14px; font-size: 12px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    ${escapeHtml(technicalSpecs.draft)} m
                  </td>
                </tr>` : ''}
                ${notes ? `
                <tr>
                  <td colspan="2" style="padding: 8px 14px; font-size: 12px; color: #475569; font-style: italic; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    <strong>${lang === 'en' ? 'Port Instructions:' : 'Instrucciones de escala:'}</strong> ${escapeHtml(notes)}
                  </td>
                </tr>` : ''}
              </table>

              ${effectiveProtectAgencyNomination ? `
              <!-- AVISO DE PROTECCIÓN DE NOMINACIÓN -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f0fdf4; border: 1px solid #86efac; border-radius: 8px; margin: 0 auto 20px auto;">
                <tr>
                  <td style="padding: 12px 16px; font-size: 12px; line-height: 1.5; color: #166534; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    <strong>${lang === 'en' ? 'Agency Nomination Protection Active:' : 'Protección de Nominación de Agencia Activa:'}</strong>
                    ${lang === 'en'
                      ? 'Your agency is prioritized for contractual nomination in the Fixture Recap and Charter Party for this port call.'
                      : 'su agencia está priorizada para la nominación contractual en el Fixture Recap y Charter Party correspondiente a esta escala.'
                    }
                  </td>
                </tr>
              </table>` : ''}

              <!-- BOTÓN CTA COMPATIBLE CON OUTLOOK (bgcolor="#0284c7") -->
              <table border="0" cellspacing="0" cellpadding="0" align="center" style="margin: 0 auto;">
                <tr>
                  <td align="center" style="padding: 20px 0 12px 0;">
                    <table border="0" cellspacing="0" cellpadding="0">
                      <tr>
                        <td align="center" bgcolor="#0284c7" style="border-radius: 8px; background-color: #0284c7; padding: 12px 26px;">
                          <a href="${escapeHtml(ctaUrl)}" target="_blank" style="color: #ffffff !important; font-weight: 800; text-decoration: none; display: inline-block; font-size: 14px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; letter-spacing: 0.02em;">
                            ${lang === 'en' ? 'SUBMIT PORT PDA PROFORMA →' : 'COTIZAR PROFORMA PDA →'}
                          </a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              <!-- ENLACE CORTO DE RESPALDO (SIN TOKEN VISIBLE) -->
              <p style="font-size: 12px; line-height: 1.5; color: #64748b; margin: 0 0 16px; text-align: center; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                <a href="${escapeHtml(ctaUrl)}" style="color: #0284c7; font-weight: 600; text-decoration: underline;">
                  ${lang === 'en' ? 'Or open the secure PDA desk link here.' : 'O acceda directamente mediante este enlace seguro de mesa.'}
                </a>
              </p>
            </td>
          </tr>

          <!-- PIE INSTITUCIONAL CORPORATIVO (SIN IMG DUPLICADO) -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 24px 32px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
              <p style="font-size: 13px; font-weight: 800; color: #0f172a; margin: 0 0 4px;">
                Chartering Desk · Charter Core PRO
              </p>
              <p style="font-size: 11px; font-weight: 600; color: #0284c7; margin: 0 0 10px;">
                SeaCharter Core PRO · LandCharter Core PRO · Reefer Charter Core PRO · DataBridge Core PRO
              </p>
              <p style="font-size: 11px; line-height: 1.6; color: #475569; margin: 0 0 4px;">
                Email: <a href="mailto:chartering@chartercorepro.com" style="color:#0284c7;text-decoration:none;font-weight:600;">chartering@chartercorepro.com</a> | Web: <a href="https://chartercorepro.com" style="color:#0284c7;text-decoration:none;font-weight:600;">https://chartercorepro.com</a>
              </p>
              <p style="font-size: 11px; line-height: 1.6; color: #475569; margin: 0 0 4px;">
                Tel: +34 936 33 98 56 | Office: Calle Entença, 95, 3.ª planta, 08015 Barcelona (Spain)
              </p>
              <p style="font-size: 11px; line-height: 1.6; color: #475569; margin: 0 0 14px;">
                Hours: Monday to Friday, 9:00 to 18:00 (CET)
              </p>

              <!-- AVISO ZERO-LEAK EN BLOQUE #f8fafc CON BORDE IZQUIERDO #0284c7 -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border-left: 4px solid #0284c7; border-radius: 0 6px 6px 0;">
                <tr>
                  <td style="padding: 10px 14px; font-size: 11px; line-height: 1.5; color: #334155;">
                    <strong>${lang === 'en' ? 'Zero-Leak Confidentiality Notice:' : 'Aviso breve de confidencialidad Zero-Leak:'}</strong>
                    ${lang === 'en'
                      ? 'This communication contains purely nautical and operational vessel particulars for port proforma calculation purposes. Commercial counterparties, negotiations, and freight rates are strictly shielded under the Charter Core PRO Zero-Leak protocol.'
                      : 'Esta comunicación contiene exclusivamente especificaciones náuticas y operativas del buque para el cálculo de la proforma portuaria. Las contrapartes comerciales, negociaciones y tarifas de flete permanecen estrictamente blindadas bajo el protocolo Zero-Leak de Charter Core PRO.'
                    }
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    const emailText = lang === 'en'
      ? `Charter Core PRO — Port PDA Proforma Request
Ref: ${offerRef}

Dear ${effectiveAgencyName},

We kindly request your official Port Disbursement Account (PDA) proforma quotation for the upcoming port call in ${resolvedPortName || 'Port'} (${normalizedPortRole} · ${operationNameEn}):

PORT CALL PARTICULARS:
- Reference: ${offerRef}
- Port / Role: ${resolvedPortName || 'Port'} (${normalizedPortRole} · ${operationNameEn})
- Operation: ${operationNameEn} of Cargo
- Commodity: ${commodity}
- Cargo Quantity: ${quantityMt ? Number(quantityMt).toLocaleString() + ' MT' : 'TBN / As agreed'}
- Laycan Window: ${effectiveLaycan}
- Vessel / Type: ${technicalSpecs.vesselName}${technicalSpecs.vesselImo ? ` (IMO: ${technicalSpecs.vesselImo})` : ''}
${technicalSpecs.dwt ? `- Summer DWT: ${Number(technicalSpecs.dwt).toLocaleString()} MT\n` : ''}${technicalSpecs.gt ? `- Gross Tonnage (GT): ${Number(technicalSpecs.gt).toLocaleString()}\n` : ''}${technicalSpecs.loa ? `- Length Overall (LOA): ${technicalSpecs.loa} m\n` : ''}${technicalSpecs.draft ? `- Max Draft: ${technicalSpecs.draft} m\n` : ''}${notes ? `- Port Instructions: ${notes}\n` : ''}
${effectiveProtectAgencyNomination ? 'Agency Nomination Protection Active: Your agency is prioritized for contractual nomination in the Fixture Recap and Charter Party for this port call.\n\n' : ''}
Submit Port PDA Proforma:
${ctaUrl}

Or open the secure PDA desk link here:
${ctaUrl}

---
Chartering Desk · Charter Core PRO
SeaCharter Core PRO · LandCharter Core PRO · Reefer Charter Core PRO · DataBridge Core PRO
Email: chartering@chartercorepro.com | Web: https://chartercorepro.com
Tel: +34 936 33 98 56 | Office: Calle Entença, 95, 3.ª planta, 08015 Barcelona (Spain)
Hours: Monday to Friday, 9:00 to 18:00 (CET)

Zero-Leak Confidentiality Notice: This communication contains purely nautical and operational vessel particulars for port proforma calculation purposes. Commercial counterparties, negotiations, and freight rates are strictly shielded under the Charter Core PRO Zero-Leak protocol.`
      : `Charter Core PRO — Solicitud de Proforma PDA
Ref: ${offerRef}

Estimados/as Sres./Sras. de ${effectiveAgencyName},

Se solicita su proforma de costes de escala (Port Disbursement Account - PDA) para la siguiente escala prevista en ${resolvedPortName || 'Puerto'} (${normalizedPortRole} · ${operationNameEs}):

DATOS DE LA ESCALA:
- Referencia: ${offerRef}
- Puerto / Rol: ${resolvedPortName || 'Puerto'} (${normalizedPortRole} · ${operationNameEs})
- Operación: ${operationNameEs} de Mercancía
- Mercancía: ${commodity}
- Volumen a operar: ${quantityMt ? Number(quantityMt).toLocaleString() + ' MT' : 'A convenir'}
- Ventana Laycan: ${effectiveLaycan}
- Buque / Tipo: ${technicalSpecs.vesselName}${technicalSpecs.vesselImo ? ` (IMO: ${technicalSpecs.vesselImo})` : ''}
${technicalSpecs.dwt ? `- DWT: ${Number(technicalSpecs.dwt).toLocaleString()} MT\n` : ''}${technicalSpecs.gt ? `- GT: ${Number(technicalSpecs.gt).toLocaleString()}\n` : ''}${technicalSpecs.loa ? `- Eslora (LOA): ${technicalSpecs.loa} m\n` : ''}${technicalSpecs.draft ? `- Calado máximo: ${technicalSpecs.draft} m\n` : ''}${notes ? `- Instrucciones de escala: ${notes}\n` : ''}
${effectiveProtectAgencyNomination ? 'Protección de Nominación de Agencia Activa: su agencia está priorizada para la nominación contractual en el Fixture Recap y Charter Party correspondiente a esta escala.\n\n' : ''}
Cotizar Proforma PDA:
${ctaUrl}

O acceda directamente mediante este enlace seguro de mesa:
${ctaUrl}

---
Chartering Desk · Charter Core PRO
SeaCharter Core PRO · LandCharter Core PRO · Reefer Charter Core PRO · DataBridge Core PRO
Email: chartering@chartercorepro.com | Web: https://chartercorepro.com
Tel: +34 936 33 98 56 | Office: Calle Entença, 95, 3.ª planta, 08015 Barcelona (Spain)
Hours: Monday to Friday, 9:00 to 18:00 (CET)

Aviso breve de confidencialidad Zero-Leak: Esta comunicación contiene exclusivamente especificaciones náuticas y operativas del buque para el cálculo de la proforma portuaria. Las contrapartes comerciales, negociaciones y tarifas de flete permanecen estrictamente blindadas bajo el protocolo Zero-Leak de Charter Core PRO.`;

    if (resendApiKey) {
      try {
        const emailPayload = {
          from: resendFromEmail,
          to: [normalizedAgencyEmail],
          subject: emailSubject,
          html: emailHtml,
          text: emailText,
        };

        const resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${resendApiKey}`,
          },
          body: JSON.stringify(emailPayload),
        });

        if (resendRes.ok) {
          emailSent = true;
        } else {
          const resendErrData = await resendRes.json().catch(() => ({}));
          emailError = resendErrData.message || `Error HTTP ${resendRes.status} al enviar correo con Resend.`;
          console.warn('[send-pda-invite] Resend dispatch notice:', emailError);
        }
      } catch (e: any) {
        emailError = e.message || 'Excepción de red al conectar con la API de Resend.';
        console.warn('[send-pda-invite] Resend network error:', e);
      }
    } else {
      emailError = 'RESEND_API_KEY no configurada en variables de entorno.';
    }

    return Response.json(
      {
        ok: true,
        invite_url: ctaUrl,
        pda_cta_url: ctaUrl,
        email_sent: emailSent,
        warning: emailError || undefined,
        email_error: emailError,
        invite_id: inviteId,
        fixture_id: fixture.id,
        lang,
      },
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[send-pda-invite] Unexpected error:', err);
    return Response.json(
      { ok: false, error: err.message || 'Error interno al generar solicitud de PDA.' },
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

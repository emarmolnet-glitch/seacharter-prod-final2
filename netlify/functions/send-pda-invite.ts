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
  } = body;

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
    const operationName = normalizedPortRole === 'POL' ? 'Carga' : 'Descarga';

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

    // 4. Base URL Resolution
    const origin = request.headers.get('origin') || request.headers.get('referer');
    let baseUrl = process.env.URL || 'https://neon-seachartercorepro-4ce09d.netlify.app';
    if (origin) {
      try {
        const u = new URL(origin);
        baseUrl = u.origin;
      } catch (_) {}
    }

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

    // 7. Dispatch HTML email via Resend (Aesthetic #0B1F3A, Outlook compatible button, strict Zero-Leak)
    const resendApiKey = process.env.RESEND_API_KEY;
    const resendFromEmail = process.env.RESEND_FROM_EMAIL || 'SeaCharter Core PRO <onboarding@resend.dev>';

    let emailSent = false;
    let emailError: string | null = null;

    const offerRef = `OFF-${fixture.id}`;
    const commodity = fixture.cargo_type || 'Carga General';
    const quantityMt = fixture.quantity_mt != null ? Number(fixture.quantity_mt) : null;
    const effectiveLaycan = formatLaycanRange(fixture.laycan_start, fixture.laycan_end);

    const emailHtml = `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Solicitud de Proforma de Costes Portuarios (PDA) · SeaCharter Core PRO</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F1F5F9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1E293B;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F1F5F9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 14px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08); border: 1px solid #E2E8F0;">
          <!-- CABECERA EDGE-TO-EDGE #0B1F3A -->
          <tr>
            <td style="background-color: #0B1F3A; padding: 26px 32px; text-align: center;">
              <h1 style="color: #FFFFFF; margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.01em;">
                SeaCharter Core <span style="background: #FFFFFF; color: #0B1F3A; font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 9999px; vertical-align: middle; text-transform: uppercase;">PRO</span>
              </h1>
              <p style="color: #94A3B8; margin: 8px 0 0; font-size: 12px; font-weight: 500; letter-spacing: 0.02em;">
                Agency Desk · Solicitud Oficial de Proforma de Costes Portuarios (PDA)
              </p>
            </td>
          </tr>

          <!-- CUERPO PRINCIPAL -->
          <tr>
            <td style="padding: 32px 32px 24px;">
              <p style="font-size: 15px; color: #0F172A; margin: 0 0 14px; font-weight: 600;">
                Estimados/as Sres./Sras. de ${escapeHtml(effectiveAgencyName)},
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 22px;">
                Se solicita su proforma de costes de escala (<strong style="color: #0B1F3A;">Port Disbursement Account - PDA</strong>) para la siguiente escala prevista en <strong style="color: #2563EB;">${escapeHtml(resolvedPortName || 'Puerto de escala')}</strong> (${escapeHtml(operationName)}):
              </p>

              <!-- TARJETA DE DATOS DE ESCALA (ZERO-LEAK) -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 10px; padding: 18px 20px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Referencia:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(offerRef)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Puerto / Rol:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(resolvedPortName)} (${escapeHtml(normalizedPortRole)} · ${escapeHtml(operationName)})</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Operación:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(operationName)} de Mercancía</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Mercancía:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(commodity)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Volumen a operar:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${quantityMt ? escapeHtml(Number(quantityMt).toLocaleString()) + ' MT' : 'A convenir'}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Ventana Laycan:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(effectiveLaycan)}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0 6px; border-top: 1px solid #E2E8F0; font-size: 12px; color: #1E293B; font-weight: 700; text-transform: uppercase;">Buque / Tipo:</td>
                  <td style="padding: 8px 0 6px; border-top: 1px solid #E2E8F0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">
                    ${escapeHtml(technicalSpecs.vesselName)}${technicalSpecs.vesselImo ? ' (IMO: ' + escapeHtml(technicalSpecs.vesselImo) + ')' : ''}
                  </td>
                </tr>
                ${technicalSpecs.dwt ? `
                <tr>
                  <td style="padding: 4px 0; font-size: 12px; color: #64748B; font-weight: 600;">DWT:</td>
                  <td style="padding: 4px 0; font-size: 12px; color: #0F172A; font-weight: 600; text-align: right; font-family: monospace;">${escapeHtml(Number(technicalSpecs.dwt).toLocaleString())} MT</td>
                </tr>` : ''}
                ${technicalSpecs.gt ? `
                <tr>
                  <td style="padding: 4px 0; font-size: 12px; color: #64748B; font-weight: 600;">GT:</td>
                  <td style="padding: 4px 0; font-size: 12px; color: #0F172A; font-weight: 600; text-align: right; font-family: monospace;">${escapeHtml(Number(technicalSpecs.gt).toLocaleString())}</td>
                </tr>` : ''}
                ${technicalSpecs.loa ? `
                <tr>
                  <td style="padding: 4px 0; font-size: 12px; color: #64748B; font-weight: 600;">Eslora (LOA):</td>
                  <td style="padding: 4px 0; font-size: 12px; color: #0F172A; font-weight: 600; text-align: right; font-family: monospace;">${escapeHtml(technicalSpecs.loa)} m</td>
                </tr>` : ''}
                ${technicalSpecs.draft ? `
                <tr>
                  <td style="padding: 4px 0; font-size: 12px; color: #64748B; font-weight: 600;">Calado máximo:</td>
                  <td style="padding: 4px 0; font-size: 12px; color: #0F172A; font-weight: 600; text-align: right; font-family: monospace;">${escapeHtml(technicalSpecs.draft)} m</td>
                </tr>` : ''}
                ${notes ? `
                <tr>
                  <td colspan="2" style="padding-top: 12px; border-top: 1px dashed #CBD5E1; font-size: 12px; color: #475569; font-style: italic;">
                    <strong>Instrucciones de escala:</strong> ${escapeHtml(notes)}
                  </td>
                </tr>` : ''}
              </table>

              ${effectiveProtectAgencyNomination ? `
              <!-- AVISO DE PROTECCIÓN DE NOMINACIÓN -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F0FDF4; border: 1px solid #86EFAC; border-radius: 8px; margin: 0 auto 20px auto;">
                <tr>
                  <td style="padding: 12px 16px; font-size: 12px; line-height: 1.5; color: #166534; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    <strong>Protección de Nominación de Agencia Activa:</strong> su agencia está priorizada para la nominación contractual en el Fixture Recap y Charter Party correspondiente a esta escala.
                  </td>
                </tr>
              </table>` : ''}

              <!-- BOTÓN CTA COMPATIBLE CON OUTLOOK (bgcolor="#2563EB") -->
              <table border="0" cellspacing="0" cellpadding="0" align="center" style="margin: 0 auto 24px auto;">
                <tr>
                  <td align="center" bgcolor="#2563EB" style="background-color:#2563EB; border-radius:8px; padding:14px 28px;">
                    <a href="${escapeHtml(ctaUrl)}" target="_blank" style="color:#FFFFFF; font-weight:700; text-decoration:none; display:inline-block; font-size: 14px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                      Cotizar Proforma de Costes Portuarios (PDA) ➔
                    </a>
                  </td>
                </tr>
              </table>

              <p style="font-size: 12px; line-height: 1.5; color: #64748B; margin: 0 0 12px; text-align: center;">
                O copie y pegue este enlace seguro en su navegador:<br>
                <a href="${escapeHtml(ctaUrl)}" style="color: #2563EB; word-break: break-all; font-size: 11px;">${escapeHtml(ctaUrl)}</a>
              </p>
            </td>
          </tr>

          <!-- PIE INSTITUCIONAL -->
          <tr>
            <td style="background-color: #F8FAFC; border-top: 1px solid #E2E8F0; padding: 20px 32px; text-align: center;">
              <p style="font-size: 11px; color: #64748B; margin: 0 0 4px;">
                Mensaje generado por la Mesa de Fletamentos de <strong>SeaCharter Core PRO</strong>.
              </p>
              <p style="font-size: 10px; color: #94A3B8; margin: 0;">
                Protocolo Zero-Leak: Este correo contiene exclusivamente especificaciones náuticas de la escala sin divulgación de contrapartes comerciales ni tarifas de flete.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `;

    if (resendApiKey) {
      try {
        const emailPayload = {
          from: resendFromEmail,
          to: [normalizedAgencyEmail],
          subject: `Solicitud de Proforma PDA · ${resolvedPortName} (${normalizedPortRole}) · Ref: ${offerRef}`,
          html: emailHtml,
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

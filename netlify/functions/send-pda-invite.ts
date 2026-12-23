import type { Context } from '@netlify/functions';
import crypto from 'crypto';
import { getPool } from '../../db/index.js';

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
    portRole,
    portName,
    agencyName,
    agencyEmail,
    companyId,
    protectAgencyNomination,
    notes = '',
    vesselSpecs = {},
  } = body;

  if (!fixtureId) {
    return Response.json(
      { ok: false, error: 'El campo fixtureId es obligatorio.' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const normalizedPortRole = String(portRole || 'POL').trim().toUpperCase();
  if (!['POL', 'POD'].includes(normalizedPortRole)) {
    return Response.json(
      { ok: false, error: 'El campo portRole debe ser "POL" o "POD".' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const normalizedAgencyEmail = String(agencyEmail || '').trim().toLowerCase();
  if (!normalizedAgencyEmail || !normalizedAgencyEmail.includes('@')) {
    return Response.json(
      { ok: false, error: 'Se requiere un correo electrónico de agencia válido en agencyEmail.' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  try {
    // 1. Resolve fixture in broker_fixtures
    const fixRes = await pool.query(
      `SELECT * FROM broker_fixtures WHERE id::text = $1 LIMIT 1;`,
      [String(fixtureId)]
    );

    if (!fixRes.rows || fixRes.rows.length === 0) {
      return Response.json(
        { ok: false, error: `Fixture con id ${fixtureId} no encontrado.` },
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const fixture = fixRes.rows[0];

    // 2. Resolve Port Name & Operation
    const resolvedPortName = String(
      portName || (normalizedPortRole === 'POL' ? fixture.load_port : fixture.discharge_port) || ''
    ).trim();
    const operationName = normalizedPortRole === 'POL' ? 'Carga' : 'Descarga';

    // 3. Resolve Vessel Technical Specs (ZERO-LEAK: Only technical characteristics)
    const effectiveVesselName = (
      vesselSpecs.vesselName ||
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
      vesselSpecs.vesselImo ||
      fixture.vessel_imo ||
      fixture.linked_vessel_imo ||
      ''
    ).trim();

    const technicalSpecs = {
      vesselName: isNominated ? effectiveVesselName : 'M/V TBN',
      vesselImo: isNominated && effectiveImo ? effectiveImo : null,
      dwt: vesselSpecs.dwt || vesselSpecs.vesselDwt || fixture.vessel_dwt || fixture.dwt || fixture.quantity_mt || null,
      gt: vesselSpecs.gt || vesselSpecs.vesselGt || fixture.vessel_gt || fixture.gt || null,
      nrt: vesselSpecs.nrt || vesselSpecs.vesselNrt || fixture.vessel_nrt || fixture.nrt || null,
      loa: vesselSpecs.loa || vesselSpecs.vesselLoa || fixture.vessel_loa || fixture.loa || null,
      beam: vesselSpecs.beam || vesselSpecs.vesselBeam || fixture.vessel_beam || fixture.beam || null,
      draft: vesselSpecs.draft || vesselSpecs.vesselDraft || fixture.vessel_draft || fixture.draft || null,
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

    const effectiveAgencyName = (agencyName || 'Agencia Consignataria').trim();
    const effectiveProtectAgencyNomination = Boolean(protectAgencyNomination);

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
        companyId ? Number(companyId) : (fixture.company_id || null),
        effectiveAgencyName,
        normalizedAgencyEmail,
        effectiveProtectAgencyNomination,
      ]
    );

    const inviteId = insertInvRes.rows?.[0]?.id || null;
    const ctaUrl = `${baseUrl}/pda-invite?token=${rawToken}`;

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
        pda_cta_url: ctaUrl,
        email_sent: emailSent,
        email_error: emailError,
        invite_id: inviteId,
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

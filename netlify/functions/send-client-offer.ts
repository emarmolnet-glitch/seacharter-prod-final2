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

function appendLangIfEn(url: string, isEn: boolean): string {
  if (!isEn) return url;
  if (/[\?&]lang=/i.test(url)) return url;
  return url.includes('?') ? `${url}&lang=en` : `${url}?lang=en`;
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

  // Authorization check
  const role = (request.headers.get('x-role') || '').trim().toUpperCase();
  if (role && !['BROKER', 'ADMIN', 'SUPER_ADMIN'].includes(role)) {
    return Response.json(
      { ok: false, error: 'Acceso no autorizado. Se requiere rol de Bróker o Administrador.' },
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
    offerRateUsd,
    rateBasis = 'PER_MT',
    terms = 'FIOST 1/1',
    validityHours = 48,
    notes = '',
    recipientEmailOverride,
  } = body;

  const rawLang = String(body.lang || body.language || 'es').trim().toLowerCase();
  const lang: 'en' | 'es' = rawLang === 'en' ? 'en' : 'es';
  const isEn = lang === 'en';

  if (!fixtureId) {
    return Response.json(
      { ok: false, error: 'El campo fixtureId es obligatorio.' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  const numericRate = Number(offerRateUsd);
  if (isNaN(numericRate) || numericRate <= 0) {
    return Response.json(
      { ok: false, error: 'Debe especificar una tarifa de flete válida mayor a 0.' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  try {
    // 1. Resolve fixture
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

    // 2. Resolve linked cargo & client details
    const rawCargoRef = fixture.charterer_cargo_id || fixture.expediente_id || '';
    const cleanCargoNum = String(rawCargoRef).replace(/^CRG-/i, '').trim();
    const cargoRef = cleanCargoNum ? (cleanCargoNum.startsWith('CRG-') ? cleanCargoNum : `CRG-${cleanCargoNum}`) : `CRG-${fixture.id}`;

    let clientEmail = recipientEmailOverride ? String(recipientEmailOverride).trim().toLowerCase() : '';
    let clientName = fixture.client_name || '';
    let parentInviteId: number | null = null;
    let commodity = fixture.cargo_type || '';
    let quantityMt = fixture.quantity_mt != null ? Number(fixture.quantity_mt) : null;
    let loadPort = fixture.load_port || 'POL';
    let dischargePort = fixture.discharge_port || 'POD';

    // Query open_cargoes if available
    try {
      const cargoRes = await pool.query(
        `SELECT * FROM open_cargoes
         WHERE id::text = $1
            OR id::text = $2
            OR invite_id::text = $3
         ORDER BY id DESC LIMIT 1;`,
        [cleanCargoNum || '-1', rawCargoRef || '-1', String(fixture.invite_id || -1)]
      );

      if (cargoRes.rows && cargoRes.rows.length > 0) {
        const cRow = cargoRes.rows[0];
        if (!clientEmail) {
          clientEmail = (cRow.email || '').trim().toLowerCase();
        }
        if (!clientName) {
          clientName = cRow.charterer_name || cRow.company_name || cRow.contact_name || '';
        }
        if (cRow.invite_id) {
          parentInviteId = cRow.invite_id;
        }
        if (!commodity && cRow.commodity) {
          commodity = cRow.commodity;
        }
        if (!quantityMt && cRow.tonnage) {
          quantityMt = Number(cRow.tonnage);
        }
        if (cRow.pol_name) loadPort = cRow.pol_name;
        if (cRow.pod_name) dischargePort = cRow.pod_name;
      }
    } catch (cargoErr) {
      console.warn('[send-client-offer] Note querying open_cargoes:', cargoErr);
    }

    if (!parentInviteId && fixture.invite_id) {
      parentInviteId = fixture.invite_id;
    }

    // Query cargo_inquiries if client email still missing
    if (!clientEmail) {
      try {
        const inqRes = await pool.query(
          `SELECT * FROM cargo_inquiries
           WHERE id::text = $1
              OR broker_fixture_id::text = $2
           ORDER BY created_at DESC LIMIT 1;`,
          [rawCargoRef, String(fixture.id)]
        );
        if (inqRes.rows && inqRes.rows.length > 0) {
          const inqRow = inqRes.rows[0];
          const snap = inqRow.charterer_contact_snapshot || inqRow.vetting_snapshot_json || {};
          clientEmail = (snap.email || snap.contactEmail || snap.chartererEmail || '').trim().toLowerCase();
          if (!clientName) {
            clientName = snap.companyName || snap.chartererName || snap.contactName || '';
          }
        }
      } catch (inqErr) {
        console.warn('[send-client-offer] Note querying cargo_inquiries:', inqErr);
      }
    }

    if (!clientEmail) {
      clientEmail = (fixture.client_email || '').trim().toLowerCase();
    }

    if (!clientEmail) {
      return Response.json(
        { ok: false, error: 'No se pudo determinar el email del cliente. Por favor proporcione recipientEmailOverride.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (!clientName) {
      clientName = 'Cliente';
    }

    // 3. Resolve parent invite details (to know courtesy balance)
    let maxOpportunities = 10;
    let usedOpportunities = 1;
    let remainingOpportunities = 9;
    let parentInviteRow: any = null;

    if (parentInviteId) {
      try {
        const invRes = await pool.query(
          `SELECT id, created_at, max_uses, use_count FROM guest_invites WHERE id = $1 AND invite_type = 'SUBMIT_CARGO' LIMIT 1;`,
          [parentInviteId]
        );
        if (invRes.rows && invRes.rows.length > 0) {
          parentInviteRow = invRes.rows[0];
        }
      } catch (invErr) {
        console.warn('[send-client-offer] Note querying parent guest_invites by id:', invErr);
      }
    }

    if (!parentInviteRow && clientEmail) {
      try {
        const fbInvRes = await pool.query(
          `SELECT id, created_at, max_uses, use_count FROM guest_invites WHERE LOWER(invited_email) = LOWER($1) AND invite_type = 'SUBMIT_CARGO' ORDER BY id DESC LIMIT 1;`,
          [clientEmail]
        );
        if (fbInvRes.rows && fbInvRes.rows.length > 0) {
          parentInviteRow = fbInvRes.rows[0];
        }
      } catch (fbErr) {
        console.warn('[send-client-offer] Note querying parent guest_invites by email:', fbErr);
      }
    }

    if (parentInviteRow) {
      maxOpportunities = parentInviteRow.max_uses || 10;
      usedOpportunities = parentInviteRow.use_count || 1;
      remainingOpportunities = Math.max(0, maxOpportunities - usedOpportunities);
    }

    const baseUrl = (process.env.PUBLIC_APP_URL || 'https://neon-seachartercorepro-4ce09d.netlify.app').replace(/\/+$/, '');

    // 4. Smart detection: Registered User vs Guest Magic Link
    let isRegistered = false;
    let registeredUser: any = null;

    try {
      const userRes = await pool.query(
        `SELECT id, email, full_name FROM users WHERE LOWER(email) = LOWER($1) AND COALESCE(is_active, true) = true LIMIT 1;`,
        [clientEmail]
      );
      if (userRes.rows && userRes.rows.length > 0) {
        isRegistered = true;
        registeredUser = userRes.rows[0];
        if (registeredUser.full_name && clientName === 'Cliente') {
          clientName = registeredUser.full_name;
        }
      }
    } catch (userErr) {
      console.warn('[send-client-offer] Note querying users for client detection:', userErr);
    }

    let ctaUrl = '';
    let dealInviteId: number | null = null;
    let rawDealToken: string | null = null;

    if (isRegistered) {
      // Case A: Registered User
      ctaUrl = `${baseUrl}/?tab=charterer&ref=${encodeURIComponent(cargoRef)}&fixture=${fixture.id}`;
    } else {
      // Case B: Guest Magic Link -> Generate secure DEAL_ROOM token in guest_invites
      rawDealToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawDealToken).digest('hex');

      const insertInvRes = await pool.query(
        `INSERT INTO guest_invites (
           token_hash,
           invite_type,
           expediente_id,
           company_name,
           invited_email,
           invited_role,
           max_uses,
           use_count,
           status,
           expires_at,
           created_at
         ) VALUES ($1, 'DEAL_ROOM', $2, $3, $4, 'CHARTERER', 100, 0, 'SENT', NOW() + INTERVAL '30 days', NOW())
         RETURNING id;`,
        [tokenHash, String(fixture.id), clientName, clientEmail]
      );

      if (insertInvRes.rows && insertInvRes.rows.length > 0) {
        dealInviteId = insertInvRes.rows[0].id;
      }

      ctaUrl = appendLangIfEn(`${baseUrl}/deal-invite?token=${rawDealToken}`, isEn);
    }

    // 5. Update broker_fixtures record
    const timelineEvent = {
      type: 'OFFER_SENT_TO_CLIENT',
      at: new Date().toISOString(),
      rate_usd: numericRate,
      rate_basis: rateBasis,
      terms,
      validity_hours: validityHours,
      notes: notes || '',
      is_registered: isRegistered,
      recipient_email: clientEmail,
    };

    await pool.query(
      `UPDATE broker_fixtures
       SET client_offer_sent_at = NOW(),
           client_offer_rate_usd = $1,
           client_offer_notes = $2,
           client_email = $3,
           client_name = $4,
           client_is_registered = $5,
           client_response_status = 'PENDING',
           deal_invite_id = COALESCE($6, deal_invite_id),
           blind_status = 'sent_to_charterer',
           timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $7::jsonb,
           updated_at = NOW()
       WHERE id = $8;`,
      [
        numericRate,
        notes || null,
        clientEmail,
        clientName,
        isRegistered,
        dealInviteId,
        JSON.stringify([timelineEvent]),
        fixture.id,
      ]
    );

    // 6. Automatic dispatch via Resend
    const resendApiKey = process.env.RESEND_API_KEY;
    const resendFromEmail = process.env.RESEND_FROM_EMAIL || 'SeaCharter Core PRO <onboarding@resend.dev>';

    let emailSent = false;
    let emailError: string | null = null;
    let resendMessageId: string | null = null;

    const rateBasisLabel = rateBasis === 'LUMPSUM' ? 'Lumpsum' : (rateBasis === 'TCE_DAY' ? 'Día' : 'MT');
    const ctaButtonText = isRegistered
      ? 'Abrir Oferta en SeaCharter Core PRO'
      : 'Ver Oferta y Cronograma de Operación';

    // ZERO-LEAK Guarantee: Strictly NO owner name, NO owner email, NO owner IMO/vessel name
    const emailHtml = `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Oferta de Flete Marítimo · SeaCharter Core PRO</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F1F5F9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1E293B;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F1F5F9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 14px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08); border: 1px solid #E2E8F0;">
          <!-- CABECERA EDGE-TO-EDGE -->
          <tr>
            <td style="background-color: #0B1F3A; padding: 26px 32px; text-align: center;">
              <h1 style="color: #FFFFFF; margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.01em;">
                SeaCharter Core <span style="background: #FFFFFF; color: #0B1F3A; font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 9999px; vertical-align: middle; text-transform: uppercase;">PRO</span>
              </h1>
              <p style="color: #94A3B8; margin: 8px 0 0; font-size: 12px; font-weight: 500; letter-spacing: 0.02em;">
                Chartering Desk · Propuesta Comercial Protegida Zero-Leak
              </p>
            </td>
          </tr>

          <!-- CUERPO PRINCIPAL -->
          <tr>
            <td style="padding: 32px 32px 24px;">
              <p style="font-size: 15px; color: #0F172A; margin: 0 0 14px; font-weight: 600;">
                Estimado/a ${clientName},
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 22px;">
                Hemos procesado su requerimiento de transporte marítimo para la carga <strong style="color: #0B1F3A;">${cargoRef}</strong>. A continuación le presentamos la oferta en firme coordinada bajo protocolo de doble ciego por nuestro Chartering Desk:
              </p>

              <!-- TARJETA DE DETALLES CIEGOS -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 10px; padding: 18px 20px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Ruta:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${loadPort} ➔ ${dischargePort}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Mercancía:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${commodity || 'Carga General'}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Volumen:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${quantityMt ? Number(quantityMt).toLocaleString() + ' MT' : 'A convenir'}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0 6px; border-top: 1px solid #E2E8F0; font-size: 12px; color: #1E293B; font-weight: 700; text-transform: uppercase;">Flete Ofertado:</td>
                  <td style="padding: 8px 0 6px; border-top: 1px solid #E2E8F0; font-size: 18px; color: #047857; font-weight: 800; text-align: right; font-family: monospace;">
                    $${numericRate.toFixed(2)} <span style="font-size: 11px; color: #475569; font-weight: 700;">/ ${rateBasisLabel}</span>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Términos:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${terms}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Validez:</td>
                  <td style="padding: 6px 0; font-size: 12px; color: #B45309; font-weight: 700; text-align: right;">${validityHours} horas</td>
                </tr>
                ${notes ? `
                <tr>
                  <td colspan="2" style="padding-top: 12px; border-top: 1px dashed #CBD5E1; font-size: 12px; color: #475569; font-style: italic;">
                    <strong>Notas del Chartering Desk:</strong> ${notes.replace(/</g, '&lt;').replace(/>/g, '&gt;')}
                  </td>
                </tr>` : ''}
              </table>

              <!-- BOTÓN CTA LIMPIO -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 24px;">
                <tr>
                  <td align="center">
                    <a href="${ctaUrl}" style="display: inline-block; background-color: #1E40AF; color: #FFFFFF; font-size: 14px; font-weight: 700; text-decoration: none; padding: 14px 28px; border-radius: 8px; box-shadow: 0 4px 12px rgba(30,64,175,0.3); text-align: center;">
                      ${ctaButtonText} ➔
                    </a>
                  </td>
                </tr>
              </table>

              ${!isRegistered ? `
              <p style="font-size: 11px; color: #64748B; text-align: center; margin: 0 0 16px; background: #F8FAFC; border: 1px solid #E2E8F0; padding: 8px 12px; border-radius: 8px;">
                Acceso de cortesía: Dispone de <strong>${remainingOpportunities} de ${maxOpportunities}</strong> oportunidades de publicación en SeaCharter Core PRO.
              </p>` : ''}

              <div style="border-top: 1px solid #E2E8F0; padding-top: 18px;">
                <p style="font-size: 11px; color: #64748B; line-height: 1.5; margin: 0;">
                  <strong>Seguridad y Confidencialidad:</strong> Esta oferta se emite bajo el protocolo de doble ciego de SeaCharter. La identidad de las partes y los detalles sensibles del buque se encuentran protegidos bajo Bóveda NDA.
                </p>
              </div>
            </td>
          </tr>

          <!-- PIE CORPORATIVO -->
          <tr>
            <td style="background-color: #0B1F3A; padding: 16px 32px; text-align: center; border-top: 1px solid #1E293B;">
              <p style="color: #64748B; font-size: 11px; margin: 0;">
                © SeaCharter Core PRO · Sistema de Inteligencia y Fletamento Marítimo
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
    `.trim();

    if (resendApiKey) {
      try {
        const resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: resendFromEmail,
            to: [clientEmail],
            subject: `Oferta de Flete Marítimo: ${cargoRef} (${loadPort} ➔ ${dischargePort}) · SeaCharter Core PRO`,
            html: emailHtml,
          }),
        });

        if (resendRes.ok) {
          const resendData = await resendRes.json().catch(() => ({}));
          emailSent = true;
          resendMessageId = resendData?.id || null;
        } else {
          const errorText = await resendRes.text().catch(() => 'Error desconocido en Resend');
          emailError = `Resend HTTP ${resendRes.status}: ${errorText}`;
          console.warn('[send-client-offer] Resend API error response:', emailError);
        }
      } catch (sendErr: any) {
        emailError = sendErr?.message || 'Fallo de red al contactar con Resend';
        console.warn('[send-client-offer] Exception calling Resend:', sendErr);
      }
    } else {
      emailError = 'RESEND_API_KEY no está configurada en las variables de entorno';
      console.info('[send-client-offer] Note: RESEND_API_KEY unset. Offer saved and cta_url generated.');
    }

    return Response.json(
      {
        ok: true,
        email_sent: emailSent,
        email_error: emailError,
        email_id: resendMessageId,
        cta_url: ctaUrl,
        is_registered: isRegistered,
        client_email: clientEmail,
        client_name: clientName,
        fixture_id: fixture.id,
        rate_usd: numericRate,
      },
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[send-client-offer] Critical server error:', err);
    return Response.json(
      { ok: false, error: err?.message || 'Error interno del servidor al procesar el envío de la oferta.' },
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

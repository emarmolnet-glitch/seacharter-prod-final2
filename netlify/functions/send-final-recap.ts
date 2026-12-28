import type { Context } from '@netlify/functions';
import crypto from 'crypto';
import { getPool } from '../../db/index.js';
import { formatVesselDisplayName, resolveFixtureMandateVerified } from './lib/mandateProofZeroLeak.mjs';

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

function appendLangIfEn(url: string, isEn: boolean): string {
  if (!isEn) return url;
  if (/[\?&]lang=/i.test(url)) return url;
  return url.includes('?') ? `${url}&lang=en` : `${url}?lang=en`;
}

function formatLaycanRange(from: any, to: any, fallback?: string): string {
  const safeFrom = formatSafeIsoDate(from);
  const safeTo = formatSafeIsoDate(to);
  if (safeFrom && safeTo) {
    return `${safeFrom} - ${safeTo}`;
  }
  if (safeFrom) return safeFrom;
  if (safeTo) return safeTo;
  if (fallback && String(fallback).trim()) return String(fallback).trim();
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

  // Role authorization check: BROKER, ADMIN, SUPER_ADMIN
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
    clientEmailOverride,
    recapNotes = '',
    terms,
    rateUsd,
    rateBasis,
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

    // 2. Resolve client email: clientEmailOverride || fixture.final_recap_email || fixture.client_email
    let clientEmail = (clientEmailOverride || fixture.final_recap_email || fixture.client_email || '').trim().toLowerCase();

    // Fallback: check cargo_inquiries or open_cargoes linked to this fixture if still missing
    if (!clientEmail && fixture.charterer_cargo_id) {
      try {
        const inqRes = await pool.query(
          `SELECT charterer_email, client_email FROM cargo_inquiries WHERE id::text = $1 OR broker_fixture_id::text = $2 ORDER BY created_at DESC LIMIT 1;`,
          [String(fixture.charterer_cargo_id), String(fixture.id)]
        );
        if (inqRes.rows && inqRes.rows.length > 0) {
          clientEmail = (inqRes.rows[0].charterer_email || inqRes.rows[0].client_email || '').trim().toLowerCase();
        }
      } catch (inqErr) {
        console.warn('[send-final-recap] Note querying cargo_inquiries for client email:', inqErr);
      }
    }

    if (!clientEmail) {
      return Response.json(
        { ok: false, error: 'No se pudo determinar el email del cargador. Por favor proporcione clientEmailOverride.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const clientName = fixture.client_name || fixture.charterer_name || 'Cargador / Fletador';

    // 3. Resolve protected charterer rate (PROTECTION: rateUsd || client_offer_rate_usd || freight_rate_usd; NEVER owner_quoted_rate_usd)
    let agreedRateUsd: number | null = null;
    if (rateUsd != null && !isNaN(Number(rateUsd)) && Number(rateUsd) > 0) {
      agreedRateUsd = Number(rateUsd);
    } else if (fixture.client_offer_rate_usd != null && Number(fixture.client_offer_rate_usd) > 0) {
      agreedRateUsd = Number(fixture.client_offer_rate_usd);
    } else if (fixture.freight_rate_usd != null && Number(fixture.freight_rate_usd) > 0) {
      agreedRateUsd = Number(fixture.freight_rate_usd);
    }

    const effectiveRateBasis = rateBasis || fixture.rate_basis || 'PER_MT';
    const effectiveTerms = terms || fixture.terms || 'FIOST 1/1';

    // 4. Resolve laycan fallback: fixture.laycan_start/end -> fixture_recaps.broker_draft_json -> cargo_inquiries -> 'A convenir'
    let resolvedLaycanStart = fixture.laycan_start;
    let resolvedLaycanEnd = fixture.laycan_end;
    let resolvedLaycanFallback: string | undefined = undefined;

    let activeRecapRow: any = null;
    try {
      const frRes = await pool.query(
        `SELECT * FROM fixture_recaps WHERE fixture_id::text = $1 ORDER BY id DESC LIMIT 1;`,
        [String(fixture.id)]
      );
      if (frRes.rows && frRes.rows.length > 0) {
        activeRecapRow = frRes.rows[0];
      }
    } catch (frErr) {
      console.warn('[send-final-recap] Note querying fixture_recaps:', frErr);
    }

    if (!resolvedLaycanStart && !resolvedLaycanEnd && activeRecapRow) {
      const bd = activeRecapRow.broker_draft_json || activeRecapRow.final_recap_json || {};
      if (bd.laycanStart || bd.laycanEnd || bd.laycan_start || bd.laycan_end) {
        resolvedLaycanStart = bd.laycanStart || bd.laycan_start;
        resolvedLaycanEnd = bd.laycanEnd || bd.laycan_end;
      } else if (bd.laycan && typeof bd.laycan === 'string' && bd.laycan.trim()) {
        resolvedLaycanFallback = bd.laycan.trim();
      }
    }

    if (!resolvedLaycanStart && !resolvedLaycanEnd && !resolvedLaycanFallback) {
      try {
        const inqRes = await pool.query(
          `SELECT laycan_start, laycan_end FROM cargo_inquiries WHERE id::text = $1 OR broker_fixture_id::text = $2 ORDER BY created_at DESC LIMIT 1;`,
          [String(fixture.charterer_cargo_id || ''), String(fixture.id)]
        );
        if (inqRes.rows && inqRes.rows.length > 0) {
          resolvedLaycanStart = inqRes.rows[0].laycan_start;
          resolvedLaycanEnd = inqRes.rows[0].laycan_end;
        }
      } catch (inqErr) {
        console.warn('[send-final-recap] Note querying cargo_inquiries for laycan:', inqErr);
      }
    }

    const effectiveLaycan = formatLaycanRange(resolvedLaycanStart, resolvedLaycanEnd, resolvedLaycanFallback);

    // Nominated vessel and IMO
    const realNominatedVesselName =
      fixture.vessel_name ||
      fixture.linked_vessel_name ||
      activeRecapRow?.owner_proposal_json?.vesselName ||
      activeRecapRow?.final_recap_json?.vesselName ||
      null;

    const rawEffectiveVesselName = realNominatedVesselName || 'TBN (Buque Nominado)';
    const effectiveVesselName = formatVesselDisplayName(rawEffectiveVesselName);

    const effectiveVesselImo =
      fixture.vessel_imo ||
      fixture.linked_vessel_imo ||
      activeRecapRow?.owner_proposal_json?.vesselImo ||
      activeRecapRow?.final_recap_json?.vesselImo ||
      '';

    // Check mandate verification status
    let mandateVerified = false;
    try {
      mandateVerified = await resolveFixtureMandateVerified(pool, fixture);
    } catch (mErr) {
      console.warn('[send-final-recap] Error checking mandate verification:', mErr);
    }

    // 5. Resolve broker profile from NDA_UNLOCKED event or users table (NO HARDCODED DATA)
    let brokerContact: { companyName: string | null; contactName: string | null; email: string | null; phone: string | null } = {
      companyName: null,
      contactName: null,
      email: null,
      phone: null,
    };

    let events: any[] = [];
    try {
      events = Array.isArray(fixture.timeline_events_json)
        ? fixture.timeline_events_json
        : (typeof fixture.timeline_events_json === 'string' ? JSON.parse(fixture.timeline_events_json || '[]') : []);
    } catch (_) {}

    const unlockEv = events.slice().reverse().find((e: any) => e.type === 'NDA_UNLOCKED');

    if (unlockEv) {
      brokerContact = {
        companyName: (unlockEv.broker_name || '').trim() || null,
        contactName: (unlockEv.broker_contact_name || '').trim() || null,
        email: (unlockEv.broker_email || '').trim() || null,
        phone: (unlockEv.broker_phone || '').trim() || null,
      };
    }

    if (!brokerContact.email && fixture.broker_user_id) {
      try {
        const uRes = await pool.query(
          `SELECT email, full_name FROM users WHERE id = $1 LIMIT 1;`,
          [String(fixture.broker_user_id)]
        );
        if (uRes.rows && uRes.rows.length > 0) {
          const u = uRes.rows[0];
          brokerContact.contactName = brokerContact.contactName || (u.full_name || '').trim() || null;
          brokerContact.email = (u.email || '').trim() || null;
        }
      } catch (uErr) {
        console.warn('[send-final-recap] Note querying users for broker profile:', uErr);
      }
    }

    // 6. Smart routing: Registered Charterer vs Guest Invite Token (DEAL_ROOM, CHARTERER, max_uses=100)
    const baseUrl = (process.env.PUBLIC_APP_URL || 'https://neon-seachartercorepro-4ce09d.netlify.app').replace(/\/+$/, '');
    let isRegistered = false;

    try {
      const userRes = await pool.query(
        `SELECT id, email, full_name FROM users WHERE LOWER(email) = LOWER($1) AND COALESCE(is_active, true) = true LIMIT 1;`,
        [clientEmail]
      );
      if (userRes.rows && userRes.rows.length > 0) {
        isRegistered = true;
      }
    } catch (userErr) {
      console.warn('[send-final-recap] Note querying users for charterer detection:', userErr);
    }

    let ctaUrl = '';
    let dealInviteId: number | null = null;
    let rawDealToken: string | null = null;

    if (isRegistered) {
      ctaUrl = `${baseUrl}/?tab=charterer&fixture=${fixture.id}`;
    } else {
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

    // 7. Update broker_fixtures
    const timelineEvent = {
      type: 'FINAL_RECAP_SENT_TO_CHARTERER',
      at: new Date().toISOString(),
      client_email: clientEmail,
      is_registered: isRegistered,
      agreed_rate_usd: agreedRateUsd,
      vessel_name: effectiveVesselName,
      vessel_imo: effectiveVesselImo || null,
      notes: recapNotes || null,
      mandate_verified: mandateVerified,
    };

    await pool.query(
      `UPDATE broker_fixtures
       SET final_recap_sent_at = NOW(),
           final_recap_email = $1,
           charterer_recap_status = 'PENDING',
           deal_invite_id = COALESCE($2, deal_invite_id),
           vessel_name = COALESCE(NULLIF(vessel_name, ''), $3, vessel_name),
           vessel_imo = COALESCE(NULLIF(vessel_imo, ''), $4, vessel_imo),
           timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $5::jsonb,
           updated_at = NOW()
       WHERE id = $6;`,
      [
        clientEmail,
        dealInviteId,
        realNominatedVesselName ? formatVesselDisplayName(realNominatedVesselName) : null,
        effectiveVesselImo || null,
        JSON.stringify([timelineEvent]),
        fixture.id,
      ]
    );

    // Synchronize fixture_recaps if existing
    try {
      await pool.query(
        `UPDATE fixture_recaps
         SET workflow_stage = 'FINAL_RECAP_SENT_TO_CHARTERER',
             sent_to_charterer_at = NOW(),
             updated_at = NOW()
         WHERE fixture_id::text = $1;`,
        [String(fixture.id)]
      );
    } catch (frErr) {
      console.warn('[send-final-recap] Note updating fixture_recaps workflow_stage:', frErr);
    }

    // 8. Dispatch HTML email via Resend
    const resendApiKey = process.env.RESEND_API_KEY;
    const resendFromEmail = process.env.RESEND_FROM_EMAIL || 'SeaCharter Core PRO <onboarding@resend.dev>';

    let emailSent = false;
    let emailError: string | null = null;
    let resendMessageId: string | null = null;

    const rateBasisLabel = effectiveRateBasis === 'LUMPSUM' ? 'Lumpsum' : (effectiveRateBasis === 'TCE_DAY' ? 'Día' : 'MT');
    const offerRef = `OFF-${fixture.id}`;
    const loadPort = fixture.load_port || 'POL';
    const dischargePort = fixture.discharge_port || 'POD';
    const commodity = fixture.cargo_type || 'Carga General';
    const quantityMt = fixture.quantity_mt != null ? Number(fixture.quantity_mt) : null;

    // ZERO-LEAK Guarantee: STRICTLY FORBIDDEN to expose counterparty_email, owner_email, direct owner contact or owner_quoted_rate_usd
    const emailHtml = `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Fixture Recap Definitivo · SeaCharter Core PRO</title>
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
                Chartering Desk · Fixture Recap Definitivo y Buque Nominado
              </p>
            </td>
          </tr>

          <!-- CUERPO PRINCIPAL -->
          <tr>
            <td style="padding: 32px;">
              <h2 style="font-size: 17px; font-weight: 700; color: #0F172A; margin: 0 0 8px;">
                Estimado/a ${escapeHtml(clientName)},
              </h2>
              <p style="font-size: 13px; line-height: 1.6; color: #475569; margin: 0 0 20px;">
                Nos complace informarle que la nominación del buque y los términos contractuales han sido formalizados con el armador. A continuación se detallan las condiciones del <strong>Fixture Recap Definitivo</strong> para su revisión y confirmación formal de cierre (Clean Fixture / C/P).
              </p>

              <!-- TARJETA BUQUE NOMINADO -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; margin-bottom: 24px; overflow: hidden;">
                <tr>
                  <td style="padding: 16px; border-bottom: 1px solid #E2E8F0; background-color: #0B1F3A;">
                    <span style="font-size: 11px; font-weight: 700; color: #38BDF8; text-transform: uppercase; letter-spacing: 0.05em; display: block;">
                      BUQUE NOMINADO EN FIRME
                    </span>
                    <span style="font-size: 16px; font-weight: 800; color: #FFFFFF; margin-top: 2px; display: block;">
                      ${escapeHtml(effectiveVesselName)} ${effectiveVesselImo ? `<span style="font-size: 12px; color: #94A3B8; font-weight: 500;">(IMO: ${escapeHtml(effectiveVesselImo)})</span>` : ''}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 18px;">
                    <table width="100%" border="0" cellspacing="0" cellpadding="0" style="font-size: 12px; color: #334155;">
                      <tr>
                        <td style="padding: 6px 0; color: #64748B; width: 40%;">Ruta Comercial:</td>
                        <td style="padding: 6px 0; font-weight: 700; color: #0F172A;">${escapeHtml(loadPort)} ➔ ${escapeHtml(dischargePort)}</td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; color: #64748B;">Mercancía y Volumen:</td>
                        <td style="padding: 6px 0; font-weight: 600; color: #0F172A;">
                          ${escapeHtml(commodity)}${quantityMt ? ` (${quantityMt.toLocaleString('es-ES')} MT)` : ''}
                        </td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; color: #64748B;">Ventana Laycan:</td>
                        <td style="padding: 6px 0; font-weight: 600; color: #0F172A;">${escapeHtml(effectiveLaycan)}</td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; color: #64748B;">Tarifa Acordada:</td>
                        <td style="padding: 6px 0; font-weight: 800; color: #047857; font-size: 14px;">
                          ${agreedRateUsd != null ? `$${agreedRateUsd.toFixed(2)} USD / ${escapeHtml(rateBasisLabel)}` : 'A convenir'}
                        </td>
                      </tr>
                      <tr>
                        <td style="padding: 6px 0; color: #64748B;">Términos de Fletamento:</td>
                        <td style="padding: 6px 0; font-weight: 600; color: #0F172A;">${escapeHtml(effectiveTerms)}</td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>

              ${recapNotes ? `
              <!-- NOTAS DEL BRÓKER -->
              <div style="background-color: #FFFBEB; border-left: 4px solid #F59E0B; padding: 12px 16px; border-radius: 0 8px 8px 0; margin-bottom: 24px;">
                <span style="font-size: 11px; font-weight: 700; color: #B45309; text-transform: uppercase; display: block; margin-bottom: 4px;">
                  Notas del Chartering Desk:
                </span>
                <p style="font-size: 12px; line-height: 1.5; color: #78350F; margin: 0; font-style: italic;">
                  ${escapeHtml(recapNotes)}
                </p>
              </div>
              ` : ''}

              ${!mandateVerified ? `
              <!-- AVISO BILATERAL SIN MANDATO (OUTLOOK COMPATIBLE) -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #FFFBEB; border: 1px solid #F59E0B; border-radius: 8px; margin: 0 auto 20px auto;">
                <tr>
                  <td style="padding: 14px 18px; font-size: 13px; line-height: 1.5; color: #92400E; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    <strong>Aviso — Operación sin mandato de carga verificado:</strong> continuar sin mandato acreditado queda bajo su decisión exclusiva como solicitante de la cotización. Al no constar mandato verificado, el armador podría rechazar la operativa o el acuerdo incluso en el último momento.
                  </td>
                </tr>
              </table>
              ` : ''}

              <!-- BOTÓN CTA COMPATIBLE CON OUTLOOK -->
              <table border="0" cellspacing="0" cellpadding="0" style="margin: 28px auto;">
                <tr>
                  <td align="center" bgcolor="#047857" style="background-color: #047857; border-radius: 8px; padding: 14px 28px;">
                    <a href="${escapeHtml(ctaUrl)}" target="_blank" rel="noopener noreferrer" style="color: #FFFFFF; font-size: 14px; font-weight: 700; text-decoration: none; display: inline-block; letter-spacing: 0.02em;">
                      Revisar Recap Definitivo y Confirmar Cierre &#10148;
                    </a>
                  </td>
                </tr>
              </table>

              <p style="font-size: 11px; line-height: 1.5; color: #94A3B8; text-align: center; margin: 16px 0 24px;">
                Si el botón superior no responde, copie y pegue el siguiente enlace en su navegador:<br>
                <a href="${escapeHtml(ctaUrl)}" target="_blank" rel="noopener noreferrer" style="color: #2563EB; word-break: break-all; text-decoration: underline;">
                  ${escapeHtml(ctaUrl)}
                </a>
              </p>

              <!-- INFORMACIÓN DEL BRÓKER A CARGO (ZERO-LEAK) -->
              ${(brokerContact.companyName || brokerContact.contactName || brokerContact.email || brokerContact.phone) ? `
              <div style="border-top: 1px solid #E2E8F0; padding-top: 20px; font-size: 11px; color: #64748B;">
                <span style="font-weight: 700; color: #0F172A; text-transform: uppercase; display: block; margin-bottom: 6px;">
                  Mesa de Fletamentos / Chartering Desk:
                </span>
                ${brokerContact.companyName ? `<p style="margin: 2px 0; font-weight: 600; color: #1E293B;">${escapeHtml(brokerContact.companyName)}</p>` : ''}
                ${brokerContact.contactName ? `<p style="margin: 2px 0;">${escapeHtml(brokerContact.contactName)}</p>` : ''}
                ${brokerContact.email ? `<p style="margin: 2px 0;"><a href="mailto:${escapeHtml(brokerContact.email)}" style="color: #2563EB; text-decoration: none;">${escapeHtml(brokerContact.email)}</a></p>` : ''}
                ${brokerContact.phone ? `<p style="margin: 2px 0;">Tel: ${escapeHtml(brokerContact.phone)}</p>` : ''}
              </div>
              ` : ''}
            </td>
          </tr>

          <!-- PIE DE PÁGINA -->
          <tr>
            <td style="background-color: #F8FAFC; border-top: 1px solid #E2E8F0; padding: 20px 32px; text-align: center; font-size: 11px; color: #94A3B8;">
              <p style="margin: 0 0 4px;">SeaCharter Core PRO · Protocolo de Fletamento Seguro y Bóveda Comercial</p>
              <p style="margin: 0;">Ref: ${escapeHtml(offerRef)} · Canal Cifrado Zero-Leak</p>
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
        const resendRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${resendApiKey}`,
          },
          body: JSON.stringify({
            from: resendFromEmail,
            to: [clientEmail],
            subject: `Fixture Recap Definitivo · Buque Nominado: ${effectiveVesselName} · ${offerRef} · ${loadPort} ➔ ${dischargePort}`,
            html: emailHtml,
          }),
        });

        if (resendRes.ok) {
          emailSent = true;
          const resendData = await resendRes.json().catch(() => ({}));
          resendMessageId = resendData?.id || null;
        } else {
          const errBody = await resendRes.json().catch(() => ({}));
          emailError = errBody?.message || `Resend HTTP ${resendRes.status}`;
          console.warn('[send-final-recap] Resend dispatch warning:', emailError);
        }
      } catch (rErr: any) {
        emailError = rErr?.message || 'Error de red al conectar con Resend';
        console.warn('[send-final-recap] Resend network error:', emailError);
      }
    } else {
      emailError = 'RESEND_API_KEY no configurada en el entorno';
    }

    return Response.json(
      {
        ok: true,
        email_sent: emailSent,
        email_error: emailError,
        cta_url: ctaUrl,
        is_registered: isRegistered,
        client_email: clientEmail,
        fixture_id: fixture.id,
        resend_message_id: resendMessageId,
        mandate_verified: mandateVerified,
      },
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[send-final-recap] Fatal error:', err);
    return Response.json(
      { ok: false, error: err?.message || 'Error interno al procesar el envío del recap definitivo.' },
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

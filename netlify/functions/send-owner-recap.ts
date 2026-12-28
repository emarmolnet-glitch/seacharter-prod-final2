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
  if (fallback) return fallback;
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
    ownerEmailOverride,
    recapNotes = '',
    vesselName,
    vesselImo,
    laycan,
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

    // 2. Resolve owner email: ownerEmailOverride || fixture.counterparty_email || fixture.owner_email
    let ownerEmail = (ownerEmailOverride || fixture.counterparty_email || fixture.owner_email || '').trim().toLowerCase();

    // Fallback: check cargo_inquiries linked to this fixture
    if (!ownerEmail && fixture.charterer_cargo_id) {
      try {
        const inqRes = await pool.query(
          `SELECT owner_email, counterparty_email FROM cargo_inquiries WHERE id::text = $1 OR broker_fixture_id::text = $2 ORDER BY created_at DESC LIMIT 1;`,
          [String(fixture.charterer_cargo_id), String(fixture.id)]
        );
        if (inqRes.rows && inqRes.rows.length > 0) {
          ownerEmail = (inqRes.rows[0].owner_email || inqRes.rows[0].counterparty_email || '').trim().toLowerCase();
        }
      } catch (inqErr) {
        console.warn('[send-owner-recap] Note querying cargo_inquiries for owner email:', inqErr);
      }
    }

    if (!ownerEmail) {
      return Response.json(
        { ok: false, error: 'No se pudo determinar el email del armador. Por favor proporcione ownerEmailOverride.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const ownerName = fixture.counterparty_name || 'Armador';

    // 3. Resolve agreed owner rate (PROTECTION: strictly owner rate, NEVER client_offer_rate_usd)
    let agreedRateUsd: number | null = null;
    if (rateUsd != null && !isNaN(Number(rateUsd)) && Number(rateUsd) > 0) {
      agreedRateUsd = Number(rateUsd);
    } else if (fixture.owner_quoted_rate_usd != null && Number(fixture.owner_quoted_rate_usd) > 0) {
      agreedRateUsd = Number(fixture.owner_quoted_rate_usd);
    } else if (fixture.freight_rate_usd != null && Number(fixture.freight_rate_usd) > 0) {
      agreedRateUsd = Number(fixture.freight_rate_usd);
    }

    const effectiveRateBasis = rateBasis || fixture.rate_basis || 'PER_MT';
    const effectiveTerms = terms || fixture.terms || 'FIOST 1/1';

    // Resolver laycan: si fixture.laycan_start y fixture.laycan_end son nulos, consultar fixture_recaps o cargo_inquiries
    let resolvedLaycanStart = fixture.laycan_start;
    let resolvedLaycanEnd = fixture.laycan_end;
    let resolvedLaycanFallback: string | undefined = laycan;

    if (!resolvedLaycanStart && !resolvedLaycanEnd) {
      // 1. Intentar resolver desde fixture_recaps.broker_draft_json
      try {
        const frRes = await pool.query(
          `SELECT broker_draft_json FROM fixture_recaps WHERE fixture_id::text = $1 ORDER BY id DESC LIMIT 1;`,
          [String(fixture.id)]
        );
        if (frRes.rows && frRes.rows.length > 0 && frRes.rows[0].broker_draft_json) {
          const bd = frRes.rows[0].broker_draft_json;
          if (bd.laycanStart || bd.laycanEnd || bd.laycan_start || bd.laycan_end) {
            resolvedLaycanStart = bd.laycanStart || bd.laycan_start;
            resolvedLaycanEnd = bd.laycanEnd || bd.laycan_end;
          } else if (bd.laycan && typeof bd.laycan === 'string' && bd.laycan.trim()) {
            resolvedLaycanFallback = resolvedLaycanFallback || bd.laycan.trim();
          }
        }
      } catch (frErr) {
        console.warn('[send-owner-recap] Note querying fixture_recaps for laycan:', frErr);
      }

      // 2. Si aún no hay fechas, intentar resolver desde cargo_inquiries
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
          console.warn('[send-owner-recap] Note querying cargo_inquiries for laycan:', inqErr);
        }
      }
    }

    const effectiveLaycan = formatLaycanRange(resolvedLaycanStart, resolvedLaycanEnd, resolvedLaycanFallback);
    const rawVesselName = vesselName || fixture.vessel_name || fixture.linked_vessel_name || '';
    const effectiveVesselName = formatVesselDisplayName(rawVesselName);
    const effectiveVesselImo = vesselImo || fixture.vessel_imo || fixture.linked_vessel_imo || '';

    // Check mandate verification status (ZERO-LEAK: boolean only)
    let mandateVerified = false;
    try {
      mandateVerified = await resolveFixtureMandateVerified(pool, fixture);
    } catch (mErr) {
      console.warn('[send-owner-recap] Error checking mandate verification:', mErr);
    }

    // 4. Resolve broker profile from NDA_UNLOCKED event or users table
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
        console.warn('[send-owner-recap] Note querying users for broker profile:', uErr);
      }
    }

    // 5. Smart routing: Registered Owner vs Guest Invite Token
    const baseUrl = (process.env.PUBLIC_APP_URL || 'https://neon-seachartercorepro-4ce09d.netlify.app').replace(/\/+$/, '');
    let isRegistered = false;

    try {
      const userRes = await pool.query(
        `SELECT id, email, full_name FROM users WHERE LOWER(email) = LOWER($1) AND COALESCE(is_active, true) = true LIMIT 1;`,
        [ownerEmail]
      );
      if (userRes.rows && userRes.rows.length > 0) {
        isRegistered = true;
      }
    } catch (userErr) {
      console.warn('[send-owner-recap] Note querying users for owner detection:', userErr);
    }

    let ctaUrl = '';
    let recapInviteId: number | null = null;
    let rawRecapToken: string | null = null;

    if (isRegistered) {
      ctaUrl = `${baseUrl}/?tab=owner&fixture=${fixture.id}`;
    } else {
      rawRecapToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawRecapToken).digest('hex');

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
         ) VALUES ($1, 'RECAP_OWNER', $2, $3, $4, 'OWNER', 100, 0, 'SENT', NOW() + INTERVAL '30 days', NOW())
         RETURNING id;`,
        [tokenHash, String(fixture.id), ownerName, ownerEmail]
      );

      if (insertInvRes.rows && insertInvRes.rows.length > 0) {
        recapInviteId = insertInvRes.rows[0].id;
      }

      ctaUrl = appendLangIfEn(`${baseUrl}/recap-invite?token=${rawRecapToken}`, isEn);
    }

    // 6. Update broker_fixtures
    const timelineEvent = {
      type: 'RECAP_SENT_TO_OWNER',
      at: new Date().toISOString(),
      owner_email: ownerEmail,
      is_registered: isRegistered,
      agreed_rate_usd: agreedRateUsd,
      notes: recapNotes || null,
      mandate_verified: mandateVerified,
    };

    await pool.query(
      `UPDATE broker_fixtures
       SET recap_owner_sent_at = NOW(),
           recap_owner_email = $1,
           recap_owner_invite_id = COALESCE($2, recap_owner_invite_id),
           owner_recap_status = 'PENDING',
           timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $3::jsonb,
           updated_at = NOW()
       WHERE id = $4;`,
      [
        ownerEmail,
        recapInviteId,
        JSON.stringify([timelineEvent]),
        fixture.id,
      ]
    );

    // Also update fixture_recaps if existing
    try {
      await pool.query(
        `UPDATE fixture_recaps
         SET workflow_stage = 'SENT_TO_OWNER_FOR_RECAP',
             sent_to_owner_at = NOW(),
             updated_at = NOW()
         WHERE fixture_id::text = $1;`,
        [String(fixture.id)]
      );
    } catch (frErr) {
      console.warn('[send-owner-recap] Note updating fixture_recaps workflow_stage:', frErr);
    }

    // 7. Dispatch HTML email via Resend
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

    // ZERO-LEAK Guarantee: NEVER include client_email, client_phone, charterer_email or direct shipper contact
    const emailHtml = `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Borrador de Fixture Recap · SeaCharter Core PRO</title>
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
                Chartering Desk · Borrador de Fixture Recap para Armador
              </p>
            </td>
          </tr>

          <!-- CUERPO PRINCIPAL -->
          <tr>
            <td style="padding: 32px 32px 24px;">
              <p style="font-size: 15px; color: #0F172A; margin: 0 0 14px; font-weight: 600;">
                Estimado/a ${escapeHtml(ownerName)},
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 22px;">
                Le transmitimos a continuación los términos acordados del borrador de <strong style="color: #0B1F3A;">Fixture Recap (${escapeHtml(offerRef)})</strong> para su revisión formal y nominación del buque designado para la operación:
              </p>

              <!-- TARJETA DE DETALLES DEL RECAP -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 10px; padding: 18px 20px; margin-bottom: 24px;">
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Referencia:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(offerRef)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Ruta:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${escapeHtml(loadPort)} ➔ ${escapeHtml(dischargePort)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Mercancía:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(commodity)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Volumen:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${quantityMt ? escapeHtml(Number(quantityMt).toLocaleString()) + ' MT' : 'A convenir'}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Laycan:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(effectiveLaycan)}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Términos:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(effectiveTerms)}</td>
                </tr>
                ${agreedRateUsd != null ? `
                <tr>
                  <td style="padding: 8px 0 6px; border-top: 1px solid #E2E8F0; font-size: 12px; color: #1E293B; font-weight: 700; text-transform: uppercase;">Tarifa Acordada:</td>
                  <td style="padding: 8px 0 6px; border-top: 1px solid #E2E8F0; font-size: 18px; color: #047857; font-weight: 800; text-align: right; font-family: monospace;">
                    $${escapeHtml(agreedRateUsd.toFixed(2))} <span style="font-size: 11px; color: #475569; font-weight: 700;">/ ${escapeHtml(rateBasisLabel)}</span>
                  </td>
                </tr>` : ''}
                ${(effectiveVesselName || effectiveVesselImo) ? `
                <tr>
                  <td style="padding: 6px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Buque Actual / IMO:</td>
                  <td style="padding: 6px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${escapeHtml(effectiveVesselName || 'TBN')}${effectiveVesselImo ? ' (IMO ' + escapeHtml(effectiveVesselImo) + ')' : ''}</td>
                </tr>` : ''}
                ${recapNotes ? `
                <tr>
                  <td colspan="2" style="padding-top: 12px; border-top: 1px dashed #CBD5E1; font-size: 12px; color: #475569; font-style: italic;">
                    <strong>Notas del Bróker:</strong> ${escapeHtml(recapNotes)}
                  </td>
                </tr>` : ''}
              </table>

              ${!mandateVerified ? `
              <!-- AVISO BILATERAL SIN MANDATO (OUTLOOK COMPATIBLE) -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #FFFBEB; border: 1px solid #F59E0B; border-radius: 8px; margin: 0 auto 20px auto;">
                <tr>
                  <td style="padding: 14px 18px; font-size: 13px; line-height: 1.5; color: #92400E; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    <strong>Aviso — Operación sin mandato adjunto verificado:</strong> la cotización se tramita sin mandato documental acreditado por decisión del solicitante. Como armador, conserva plena facultad para exigir respaldo adicional o rechazar la operativa o el acuerdo incluso en el último momento.
                  </td>
                </tr>
              </table>
              ` : ''}

              <!-- BOTÓN CTA COMPATIBLE CON OUTLOOK -->
              <table border="0" cellspacing="0" cellpadding="0" align="center" style="margin: 0 auto 24px auto;">
                <tr>
                  <td align="center" bgcolor="#1E40AF" style="background-color:#1E40AF; border-radius:8px; padding:14px 28px;">
                    <a href="${ctaUrl}" target="_blank" style="color:#FFFFFF; font-weight:700; text-decoration:none; display:inline-block; font-size: 14px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                      Revisar Borrador de Recap y Nominar Buque ➔
                    </a>
                  </td>
                </tr>
              </table>

              <!-- FICHA REAL DEL BRÓKER A CARGO (OMITE CAMPOS VACÍOS) -->
              ${(brokerContact.companyName || brokerContact.contactName || brokerContact.email || brokerContact.phone) ? `
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 14px 18px; margin-bottom: 20px;">
                <tr>
                  <td colspan="2" style="font-size: 11px; font-weight: 700; color: #1E40AF; text-transform: uppercase; padding-bottom: 6px;">
                    Bróker Marítimo Asignado
                  </td>
                </tr>
                ${brokerContact.companyName ? `
                <tr>
                  <td style="font-size: 12px; color: #64748B; width: 35%; padding: 2px 0;">Compañía:</td>
                  <td style="font-size: 12px; color: #0F172A; font-weight: 600; padding: 2px 0;">${escapeHtml(brokerContact.companyName)}</td>
                </tr>` : ''}
                ${brokerContact.contactName ? `
                <tr>
                  <td style="font-size: 12px; color: #64748B; width: 35%; padding: 2px 0;">Contacto:</td>
                  <td style="font-size: 12px; color: #0F172A; font-weight: 600; padding: 2px 0;">${escapeHtml(brokerContact.contactName)}</td>
                </tr>` : ''}
                ${brokerContact.email ? `
                <tr>
                  <td style="font-size: 12px; color: #64748B; width: 35%; padding: 2px 0;">Email:</td>
                  <td style="font-size: 12px; color: #0F172A; font-weight: 600; padding: 2px 0;"><a href="mailto:${escapeHtml(brokerContact.email)}" style="color: #1E40AF; text-decoration: underline;">${escapeHtml(brokerContact.email)}</a></td>
                </tr>` : ''}
                ${brokerContact.phone ? `
                <tr>
                  <td style="font-size: 12px; color: #64748B; width: 35%; padding: 2px 0;">Teléfono:</td>
                  <td style="font-size: 12px; color: #0F172A; font-weight: 600; padding: 2px 0;">${escapeHtml(brokerContact.phone)}</td>
                </tr>` : ''}
              </table>` : ''}

              <div style="border-top: 1px solid #E2E8F0; padding-top: 18px;">
                <p style="font-size: 11px; color: #64748B; line-height: 1.5; margin: 0;">
                  <strong>Seguridad y Confidencialidad (Zero-Leak):</strong> Los datos del fletador y las condiciones operativas se gestionan bajo estricto protocolo de doble ciego. Todas las comunicaciones y nominaciones se canalizan a través de su Bróker asignado.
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
            to: [ownerEmail],
            subject: `Borrador de Fixture Recap: ${offerRef} (${loadPort} ➔ ${dischargePort}) · SeaCharter Core PRO`,
            html: emailHtml,
          }),
        });

        if (resendRes.ok) {
          const resendData = await resendRes.json().catch(() => ({}));
          emailSent = true;
          resendMessageId = resendData.id || null;
        } else {
          const errText = await resendRes.text();
          emailError = `Resend HTTP ${resendRes.status}: ${errText}`;
          console.warn('[send-owner-recap] Resend API error response:', emailError);
        }
      } catch (resendFetchErr: any) {
        emailError = resendFetchErr.message || 'Error de conexión con Resend';
        console.warn('[send-owner-recap] Resend fetch error:', emailError);
      }
    } else {
      emailError = 'RESEND_API_KEY no configurada en variables de entorno';
    }

    return Response.json(
      {
        ok: true,
        email_sent: emailSent,
        email_error: emailError,
        resend_id: resendMessageId,
        cta_url: ctaUrl,
        is_registered: isRegistered,
        owner_email: ownerEmail,
        fixture_id: fixture.id,
        mandate_verified: mandateVerified,
      },
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[send-owner-recap] Error:', err);
    return Response.json(
      { ok: false, error: err?.message || 'Error interno al enviar el borrador de recap al armador.' },
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

import type { Context } from '@netlify/functions';
import crypto from 'crypto';
import { getPool } from '../../db/index.js';
import { formatVesselDisplayName, resolveFixtureMandateVerified } from './lib/mandateProofZeroLeak.mjs';
import { buildRoleSafeCpDocument, generateCpDraftPdfBuffer } from './lib/cpDocumentBuilder.mjs';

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
    recapId,
    target = 'BOTH',
    ownerEmailOverride,
    clientEmailOverride,
    notes = '',
    custom_cp_document_text,
    cpDocumentText,
    editor_state_json,
    editorState,
  } = body;

  const rawLang = String(body.lang || body.language || 'es').trim().toLowerCase();
  const lang: 'en' | 'es' = rawLang === 'en' ? 'en' : 'es';
  const isEn = lang === 'en';

  const incomingCpText = custom_cp_document_text || cpDocumentText;
  const incomingEditorState = editor_state_json || editorState;

  if (!fixtureId && !recapId) {
    return Response.json(
      { ok: false, error: 'Se requiere fixtureId o recapId.' },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  try {
    // 1. Resolve fixture in broker_fixtures
    let fixture: any = null;
    if (fixtureId) {
      const fixRes = await pool.query(
        `SELECT * FROM broker_fixtures WHERE id::text = $1 LIMIT 1;`,
        [String(fixtureId)]
      );
      if (fixRes.rows && fixRes.rows.length > 0) {
        fixture = fixRes.rows[0];
      }
    }

    // 2. Resolve active recap draft from fixture_recaps
    let activeRecapRow: any = null;
    if (recapId) {
      try {
        const rRes = await pool.query(
          `SELECT * FROM fixture_recaps WHERE id::text = $1 LIMIT 1;`,
          [String(recapId)]
        );
        if (rRes.rows && rRes.rows.length > 0) {
          activeRecapRow = rRes.rows[0];
          if (!fixture && activeRecapRow.fixture_id) {
            const fixRes2 = await pool.query(
              `SELECT * FROM broker_fixtures WHERE id::text = $1 LIMIT 1;`,
              [String(activeRecapRow.fixture_id)]
            );
            if (fixRes2.rows && fixRes2.rows.length > 0) {
              fixture = fixRes2.rows[0];
            }
          }
        }
      } catch (err) {
        console.warn('[send-cp-verification] Note querying fixture_recaps by recapId:', err);
      }
    }

    if (!activeRecapRow && fixture) {
      try {
        const rRes = await pool.query(
          `SELECT * FROM fixture_recaps WHERE fixture_id::text = $1 ORDER BY id DESC LIMIT 1;`,
          [String(fixture.id)]
        );
        if (rRes.rows && rRes.rows.length > 0) {
          activeRecapRow = rRes.rows[0];
        }
      } catch (err) {
        console.warn('[send-cp-verification] Note querying fixture_recaps by fixture_id:', err);
      }
    }

    if (!fixture) {
      return Response.json(
        { ok: false, error: `Fixture ${fixtureId || ''} no encontrado.` },
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const effectiveTarget = (typeof target === 'string' ? target.trim().toUpperCase() : 'BOTH');
    const shouldSendOwner = effectiveTarget === 'BOTH' || effectiveTarget === 'OWNER';
    const shouldSendClient = effectiveTarget === 'BOTH' || effectiveTarget === 'CHARTERER' || effectiveTarget === 'CLIENT';

    // 3. Resolve destination emails
    let ownerEmail = (ownerEmailOverride || fixture.recap_owner_email || fixture.counterparty_email || fixture.owner_email || '').trim().toLowerCase();
    if (!ownerEmail && activeRecapRow?.owner_proposal_json) {
      ownerEmail = (activeRecapRow.owner_proposal_json.ownerEmail || activeRecapRow.owner_proposal_json.email || '').trim().toLowerCase();
    }
    if (!ownerEmail && fixture.charterer_cargo_id) {
      try {
        const inqRes = await pool.query(
          `SELECT owner_email FROM cargo_inquiries WHERE id::text = $1 OR broker_fixture_id::text = $2 ORDER BY created_at DESC LIMIT 1;`,
          [String(fixture.charterer_cargo_id), String(fixture.id)]
        );
        if (inqRes.rows && inqRes.rows.length > 0) {
          ownerEmail = (inqRes.rows[0].owner_email || '').trim().toLowerCase();
        }
      } catch (err) {
        console.warn('[send-cp-verification] Note querying cargo_inquiries for owner email:', err);
      }
    }

    let clientEmail = (clientEmailOverride || fixture.final_recap_email || fixture.client_email || '').trim().toLowerCase();
    if (!clientEmail && activeRecapRow?.charterer_details_json) {
      clientEmail = (activeRecapRow.charterer_details_json.email || activeRecapRow.charterer_details_json.contact247 || '').trim().toLowerCase();
    }
    if (!clientEmail && fixture.charterer_cargo_id) {
      try {
        const inqRes = await pool.query(
          `SELECT charterer_email, client_email FROM cargo_inquiries WHERE id::text = $1 OR broker_fixture_id::text = $2 ORDER BY created_at DESC LIMIT 1;`,
          [String(fixture.charterer_cargo_id), String(fixture.id)]
        );
        if (inqRes.rows && inqRes.rows.length > 0) {
          clientEmail = (inqRes.rows[0].charterer_email || inqRes.rows[0].client_email || '').trim().toLowerCase();
        }
      } catch (err) {
        console.warn('[send-cp-verification] Note querying cargo_inquiries for client email:', err);
      }
    }

    // Email validation per target rules
    if (shouldSendOwner && !shouldSendClient && !ownerEmail) {
      return Response.json(
        { ok: false, error: 'No se pudo determinar el email del armador.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }
    if (shouldSendClient && !shouldSendOwner && !clientEmail) {
      return Response.json(
        { ok: false, error: 'No se pudo determinar el email del cargador.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }
    if (shouldSendOwner && shouldSendClient && !ownerEmail && !clientEmail) {
      return Response.json(
        { ok: false, error: 'No se pudo determinar el email ni del armador ni del cargador.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 4. Resolve contract reference
    const contractRef =
      activeRecapRow?.charter_party_number ||
      `CP-${new Date().getFullYear()}-${fixture.id}`;

    // 5. Nominated vessel and IMO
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

    // 6. Resolve laycan
    let resolvedLaycanStart = fixture.laycan_start;
    let resolvedLaycanEnd = fixture.laycan_end;
    let resolvedLaycanFallback: string | undefined = undefined;

    if (!resolvedLaycanStart && !resolvedLaycanEnd && activeRecapRow) {
      const bd = activeRecapRow.broker_draft_json || activeRecapRow.final_recap_json || {};
      const ed = activeRecapRow.charter_party_json?.editorState || activeRecapRow.charter_party_json?.editor_state_json || incomingEditorState || {};
      if (ed.laycanStart || ed.laycanEnd || ed.laycan_start || ed.laycan_end) {
        resolvedLaycanStart = ed.laycanStart || ed.laycan_start;
        resolvedLaycanEnd = ed.laycanEnd || ed.laycan_end;
      } else if (ed.laycan && typeof ed.laycan === 'string' && ed.laycan.trim()) {
        resolvedLaycanFallback = ed.laycan.trim();
      } else if (bd.laycanStart || bd.laycanEnd || bd.laycan_start || bd.laycan_end) {
        resolvedLaycanStart = bd.laycanStart || bd.laycan_start;
        resolvedLaycanEnd = bd.laycanEnd || bd.laycan_end;
      } else if (bd.laycan && typeof bd.laycan === 'string' && bd.laycan.trim()) {
        resolvedLaycanFallback = bd.laycan.trim();
      }
    }

    if (!resolvedLaycanStart && !resolvedLaycanEnd && !resolvedLaycanFallback) {
      const rawCargoRef = fixture.charterer_cargo_id || fixture.expediente_id || '';
      const cleanCargoNum = String(rawCargoRef).replace(/^CRG-/i, '').trim();
      try {
        const cargoRes = await pool.query(
          `SELECT laycan_from, laycan_to FROM open_cargoes
           WHERE id::text = $1
              OR id::text = $2
              OR invite_id::text = $3
           ORDER BY id DESC LIMIT 1;`,
          [cleanCargoNum || '-1', rawCargoRef || '-1', String(fixture.invite_id || -1)]
        );
        if (cargoRes.rows && cargoRes.rows.length > 0) {
          resolvedLaycanStart = cargoRes.rows[0].laycan_from;
          resolvedLaycanEnd = cargoRes.rows[0].laycan_to;
        }
      } catch (cErr) {
        console.warn('[send-cp-verification] Note querying open_cargoes for laycan:', cErr);
      }
    }

    if (!resolvedLaycanStart && !resolvedLaycanEnd && !resolvedLaycanFallback && fixture.charterer_cargo_id) {
      try {
        const inqRes = await pool.query(
          `SELECT laycan_start, laycan_end FROM cargo_inquiries WHERE id::text = $1 OR broker_fixture_id::text = $2 ORDER BY created_at DESC LIMIT 1;`,
          [String(fixture.charterer_cargo_id), String(fixture.id)]
        );
        if (inqRes.rows && inqRes.rows.length > 0) {
          resolvedLaycanStart = inqRes.rows[0].laycan_start;
          resolvedLaycanEnd = inqRes.rows[0].laycan_end;
        }
      } catch (err) {
        console.warn('[send-cp-verification] Note querying cargo_inquiries for laycan:', err);
      }
    }

    const effectiveLaycan = formatLaycanRange(resolvedLaycanStart, resolvedLaycanEnd, resolvedLaycanFallback);

    // 7. Check mandate verification status
    let mandateVerified = false;
    try {
      mandateVerified = await resolveFixtureMandateVerified(pool, fixture);
    } catch (mErr) {
      console.warn('[send-cp-verification] Error checking mandate verification:', mErr);
    }

    // 8. Resolve broker contact from NDA_UNLOCKED event or users table (NO HARDCODED DATA)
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
        console.warn('[send-cp-verification] Note querying users for broker profile:', uErr);
      }
    }

    // 9. ZERO-LEAK Rates resolution
    // Owner rate: strictly owner quoted rate or broker draft freight rate (NEVER client_offer_rate_usd)
    let ownerRateUsd: number | null = null;
    if (fixture.owner_quoted_rate_usd != null && Number(fixture.owner_quoted_rate_usd) > 0) {
      ownerRateUsd = Number(fixture.owner_quoted_rate_usd);
    } else if (activeRecapRow?.broker_draft_json?.freightRateUsd != null && Number(activeRecapRow.broker_draft_json.freightRateUsd) > 0) {
      ownerRateUsd = Number(activeRecapRow.broker_draft_json.freightRateUsd);
    } else if (fixture.freight_rate_usd != null && Number(fixture.freight_rate_usd) > 0) {
      ownerRateUsd = Number(fixture.freight_rate_usd);
    }

    // Client rate: strictly client offer rate or agreed freight rate (NEVER owner_quoted_rate_usd)
    let clientRateUsd: number | null = null;
    if (fixture.client_offer_rate_usd != null && Number(fixture.client_offer_rate_usd) > 0) {
      clientRateUsd = Number(fixture.client_offer_rate_usd);
    } else if (fixture.freight_rate_usd != null && Number(fixture.freight_rate_usd) > 0) {
      clientRateUsd = Number(fixture.freight_rate_usd);
    } else if (activeRecapRow?.final_recap_json?.freightRateUsd != null && Number(activeRecapRow.final_recap_json.freightRateUsd) > 0) {
      clientRateUsd = Number(activeRecapRow.final_recap_json.freightRateUsd);
    }

    const effectiveRateBasis = fixture.rate_basis || activeRecapRow?.broker_draft_json?.rateBasis || 'PER_MT';
    const rateBasisLabel = effectiveRateBasis === 'LUMPSUM' ? 'Lumpsum' : (effectiveRateBasis === 'TCE_DAY' ? 'Día' : 'MT');
    const loadPort = fixture.load_port || 'POL';
    const dischargePort = fixture.discharge_port || 'POD';
    const commodity = fixture.cargo_type || 'Carga General';
    const quantityMt = fixture.quantity_mt != null ? Number(fixture.quantity_mt) : null;

    const baseUrl = (process.env.PUBLIC_APP_URL || 'https://neon-seachartercorepro-4ce09d.netlify.app').replace(/\/+$/, '');

    // 10. Smart Routing: Armador (RECAP_OWNER token, 30 days) & Cargador (DEAL_ROOM token, max_uses=100, 30 days)
    let ownerCtaUrl: string | null = null;
    let ownerInviteId: number | null = null;
    let isOwnerRegistered = false;

    if (shouldSendOwner && ownerEmail) {
      try {
        const uRes = await pool.query(
          `SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND COALESCE(is_active, true) = true LIMIT 1;`,
          [ownerEmail]
        );
        if (uRes.rows && uRes.rows.length > 0) {
          isOwnerRegistered = true;
        }
      } catch (err) {
        console.warn('[send-cp-verification] Note checking owner registration:', err);
      }

      if (isOwnerRegistered) {
        ownerCtaUrl = `${baseUrl}/?tab=owner&fixture=${fixture.id}`;
      } else {
        const rawOwnerToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(rawOwnerToken).digest('hex');
        const ownerCompanyName = fixture.counterparty_name || fixture.owner_name || 'Armador';

        const invRes = await pool.query(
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
          [tokenHash, String(fixture.id), ownerCompanyName, ownerEmail]
        );
        if (invRes.rows && invRes.rows.length > 0) {
          ownerInviteId = invRes.rows[0].id;
        }
        ownerCtaUrl = appendLangIfEn(`${baseUrl}/recap-invite?token=${rawOwnerToken}`, isEn);
      }
    }

    let clientCtaUrl: string | null = null;
    let clientInviteId: number | null = null;
    let isClientRegistered = false;

    if (shouldSendClient && clientEmail) {
      try {
        const uRes = await pool.query(
          `SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND COALESCE(is_active, true) = true LIMIT 1;`,
          [clientEmail]
        );
        if (uRes.rows && uRes.rows.length > 0) {
          isClientRegistered = true;
        }
      } catch (err) {
        console.warn('[send-cp-verification] Note checking client registration:', err);
      }

      if (isClientRegistered) {
        clientCtaUrl = `${baseUrl}/?tab=charterer&fixture=${fixture.id}`;
      } else {
        const rawClientToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = crypto.createHash('sha256').update(rawClientToken).digest('hex');
        const clientCompanyName = fixture.client_name || fixture.charterer_name || 'Cargador / Fletador';

        const invRes = await pool.query(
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
          [tokenHash, String(fixture.id), clientCompanyName, clientEmail]
        );
        if (invRes.rows && invRes.rows.length > 0) {
          clientInviteId = invRes.rows[0].id;
        }
        clientCtaUrl = appendLangIfEn(`${baseUrl}/deal-invite?token=${rawClientToken}`, isEn);
      }
    }

    // 11. Sincronizar fixture_recaps a CP_SENT_FOR_VERIFICATION y persistir texto/editorState
    try {
      if (activeRecapRow) {
        await pool.query(
          `UPDATE fixture_recaps
           SET workflow_stage = 'CP_SENT_FOR_VERIFICATION',
               cp_sent_for_verification_at = NOW(),
               charter_party_number = COALESCE(charter_party_number, $1),
               cp_document_text = COALESCE(NULLIF($2, ''), cp_document_text),
               updated_at = NOW()
           WHERE id = $3;`,
          [contractRef, incomingCpText || null, activeRecapRow.id]
        );
        if (incomingCpText) {
          activeRecapRow.cp_document_text = incomingCpText;
        }
      } else {
        const insRes = await pool.query(
          `INSERT INTO fixture_recaps (
             fixture_id,
             channel_mode,
             workflow_stage,
             recap_type,
             version,
             charter_party_number,
             cp_document_text,
             cp_sent_for_verification_at,
             recap_text,
             created_at,
             updated_at
           ) VALUES ($1, 'BROKER', 'CP_SENT_FOR_VERIFICATION', 'CLOSED_LOOP_WORKFLOW', 1, $2, $3, NOW(), $4, NOW(), NOW())
           RETURNING *;`,
          [String(fixture.id), contractRef, incomingCpText || null, `[CP_SENT_FOR_VERIFICATION] Borrador C/P ${contractRef} enviado para doble verificación.`]
        );
        if (insRes.rows && insRes.rows.length > 0) {
          activeRecapRow = insRes.rows[0];
        }
      }
    } catch (frErr) {
      console.warn('[send-cp-verification] Note updating fixture_recaps workflow_stage:', frErr);
    }

    // 12. Update broker_fixtures timeline and maintain status (NEVER retroceder status si ya es FIXED)
    const timelineEvent = {
      type: 'CP_SENT_FOR_VERIFICATION',
      at: new Date().toISOString(),
      target: effectiveTarget,
      owner_email: ownerEmail || null,
      client_email: clientEmail || null,
      owner_cta_url: ownerCtaUrl || null,
      client_cta_url: clientCtaUrl || null,
      contract_ref: contractRef,
      vessel_name: effectiveVesselName,
      vessel_imo: effectiveVesselImo || null,
      notes: notes || null,
      mandate_verified: mandateVerified,
    };

    await pool.query(
      `UPDATE broker_fixtures
       SET timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $1::jsonb,
           updated_at = NOW()
       WHERE id = $2;`,
      [
        JSON.stringify([timelineEvent]),
        fixture.id,
      ]
    );

    // 13. Generar documentos C/P y PDFs seguros por rol (Zero-Leak)
    let ownerPdfBuffer: Buffer | null = null;
    let clientPdfBuffer: Buffer | null = null;

    if (shouldSendOwner && ownerEmail) {
      try {
        const ownerDocText = buildRoleSafeCpDocument({
          fixture,
          recapRow: activeRecapRow,
          role: 'OWNER',
          contractRef,
          vesselName: effectiveVesselName,
          vesselImo: effectiveVesselImo,
          laycan: effectiveLaycan,
          rateUsd: ownerRateUsd,
          rateBasis: effectiveRateBasis,
          mandateVerified,
        });
        ownerPdfBuffer = generateCpDraftPdfBuffer(ownerDocText, {
          contractRef,
          vesselName: effectiveVesselName,
          vesselImo: effectiveVesselImo,
          role: 'OWNER',
          mandateVerified,
        });
      } catch (pErr) {
        console.warn('[send-cp-verification] Error building owner CP PDF:', pErr);
      }
    }

    if (shouldSendClient && clientEmail) {
      try {
        const clientDocText = buildRoleSafeCpDocument({
          fixture,
          recapRow: activeRecapRow,
          role: 'CHARTERER',
          contractRef,
          vesselName: effectiveVesselName,
          vesselImo: effectiveVesselImo,
          laycan: effectiveLaycan,
          rateUsd: clientRateUsd,
          rateBasis: effectiveRateBasis,
          mandateVerified,
        });
        clientPdfBuffer = generateCpDraftPdfBuffer(clientDocText, {
          contractRef,
          vesselName: effectiveVesselName,
          vesselImo: effectiveVesselImo,
          role: 'CHARTERER',
          mandateVerified,
        });
      } catch (pErr) {
        console.warn('[send-cp-verification] Error building client CP PDF:', pErr);
      }
    }

    // 14. Resend Email Dispatch
    const resendApiKey = process.env.RESEND_API_KEY;
    const resendFromEmail = process.env.RESEND_FROM_EMAIL || 'SeaCharter Core PRO <onboarding@resend.dev>';

    let ownerEmailSent = false;
    let ownerEmailError: string | null = null;
    let clientEmailSent = false;
    let clientEmailError: string | null = null;

    const ownerAmberBoxHtml = !mandateVerified ? `
              <!-- AVISO BILATERAL SIN MANDATO (OUTLOOK COMPATIBLE) -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" bgcolor="#FFFBEB" style="background-color: #FFFBEB; border: 1px solid #F59E0B; border-radius: 8px; margin: 0 auto 20px auto;">
                <tr>
                  <td style="padding: 14px 18px; font-size: 13px; line-height: 1.5; color: #92400E; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    <strong>Aviso — Operación sin mandato adjunto verificado:</strong> la cotización se tramita sin mandato documental acreditado por decisión del solicitante. Como armador, conserva plena facultad para exigir respaldo adicional o rechazar la operativa o el acuerdo incluso en el último momento.
                  </td>
                </tr>
              </table>
    ` : '';

    const clientAmberBoxHtml = !mandateVerified ? `
              <!-- AVISO BILATERAL SIN MANDATO (OUTLOOK COMPATIBLE) -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" bgcolor="#FFFBEB" style="background-color: #FFFBEB; border: 1px solid #F59E0B; border-radius: 8px; margin: 0 auto 20px auto;">
                <tr>
                  <td style="padding: 14px 18px; font-size: 13px; line-height: 1.5; color: #92400E; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
                    <strong>Aviso — Operación sin mandato de carga verificado:</strong> continuar sin mandato acreditado queda bajo su decisión exclusiva como solicitante de la cotización. Al no constar mandato verificado, el armador podría rechazar la operativa o el acuerdo incluso en el último momento.
                  </td>
                </tr>
              </table>
    ` : '';

    // --- OWNER EMAIL TEMPLATE (ZERO LEAK: Never expose client_email, client phone or client_offer_rate_usd / margins) ---
    if (shouldSendOwner) {
      if (!ownerEmail) {
        ownerEmailError = 'Email de armador no disponible.';
      } else {
        const ownerEmailHtml = `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Verificación de Borrador C/P GENCON 94 · Armador</title>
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
                Chartering Desk · Verificación de Borrador Póliza de Fletamento GENCON 94
              </p>
            </td>
          </tr>

          <!-- CUERPO PRINCIPAL -->
          <tr>
            <td style="padding: 32px;">
              <p style="margin: 0 0 12px; font-size: 14px; font-weight: 600; color: #64748B;">
                Expediente: <span style="color: #0B1F3A; font-family: monospace; font-size: 15px;">${escapeHtml(contractRef)}</span>
              </p>

              <h2 style="margin: 0 0 16px; font-size: 17px; font-weight: 700; color: #0B1F3A; line-height: 1.4;">
                Borrador C/P Emitido para su Verificación y Aprobación
              </h2>

              <p style="margin: 0 0 20px; font-size: 13px; line-height: 1.6; color: #334155;">
                Estimado Armador / Operador Naval,<br/><br/>
                La Mesa de Brókers ha emitido el borrador formal de la Póliza de Fletamento BIMCO GENCON 1994 correspondiente a la operación acordada. Rogamos revise las cláusulas y confirme su conformidad o comunique sus observaciones.
              </p>

              <div style="margin: 0 0 20px; font-size: 12px; line-height: 1.5; color: #1E293B; background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 10px 14px;">
                &#128206; <strong>Documento adjunto:</strong> Se adjunta el borrador formal completo en PDF (<strong>Borrador_CP_GENCON94_${escapeHtml(contractRef)}.pdf</strong>). Puede registrar su aprobación formal o comunicar sus observaciones desde el botón de acceso abajo.
              </div>

              ${ownerAmberBoxHtml}

              <!-- RESUMEN C/P -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; margin-bottom: 24px; font-size: 12px;">
                <tr>
                  <td style="padding: 10px 14px; color: #64748B; font-weight: 600; border-bottom: 1px solid #E2E8F0; width: 35%;">Contrato / Ref</td>
                  <td style="padding: 10px 14px; color: #0B1F3A; font-weight: 700; font-family: monospace; border-bottom: 1px solid #E2E8F0;">${escapeHtml(contractRef)}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; color: #64748B; font-weight: 600; border-bottom: 1px solid #E2E8F0;">Buque Nominado</td>
                  <td style="padding: 10px 14px; color: #0B1F3A; font-weight: 700; border-bottom: 1px solid #E2E8F0;">
                    ${escapeHtml(effectiveVesselName)} ${effectiveVesselImo ? `(IMO: ${escapeHtml(effectiveVesselImo)})` : ''}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; color: #64748B; font-weight: 600; border-bottom: 1px solid #E2E8F0;">Ruta</td>
                  <td style="padding: 10px 14px; color: #0B1F3A; font-weight: 600; border-bottom: 1px solid #E2E8F0;">
                    ${escapeHtml(loadPort)} &rarr; ${escapeHtml(dischargePort)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; color: #64748B; font-weight: 600; border-bottom: 1px solid #E2E8F0;">Mercancía</td>
                  <td style="padding: 10px 14px; color: #0B1F3A; font-weight: 600; border-bottom: 1px solid #E2E8F0;">
                    ${escapeHtml(commodity)} ${quantityMt ? `(${quantityMt.toLocaleString()} MT)` : ''}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; color: #64748B; font-weight: 600; border-bottom: 1px solid #E2E8F0;">Ventana Laycan</td>
                  <td style="padding: 10px 14px; color: #0B1F3A; font-weight: 600; border-bottom: 1px solid #E2E8F0;">
                    ${escapeHtml(effectiveLaycan)}
                  </td>
                </tr>
                ${ownerRateUsd ? `
                <tr>
                  <td style="padding: 10px 14px; color: #64748B; font-weight: 600;">Flete Acordado</td>
                  <td style="padding: 10px 14px; color: #059669; font-weight: 800; font-size: 13px;">
                    $${ownerRateUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / ${escapeHtml(rateBasisLabel)}
                  </td>
                </tr>` : ''}
              </table>

              ${notes ? `
              <div style="background-color: #F8FAFC; border-left: 3px solid #2563EB; padding: 10px 14px; margin-bottom: 24px; font-size: 12px; color: #334155;">
                <strong style="color: #0B1F3A;">Nota del Bróker:</strong> ${escapeHtml(notes)}
              </div>` : ''}

              <!-- BOTÓN OUTLOOK COMPATIBLE -->
              <table border="0" cellspacing="0" cellpadding="0" style="margin: 28px auto 20px;">
                <tr>
                  <td align="center" bgcolor="#2563EB" style="background-color: #2563EB; border-radius: 8px;">
                    <a href="${escapeHtml(ownerCtaUrl)}" target="_blank" style="display: inline-block; padding: 14px 28px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 14px; font-weight: 700; color: #FFFFFF; text-decoration: none; border-radius: 8px; background-color: #2563EB;">
                      Revisar y Verificar Borrador C/P &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <!-- PIE DE CORREO Y BRÓKER ASIGNADO -->
              <div style="margin-top: 28px; padding-top: 20px; border-top: 1px solid #E2E8F0; font-size: 11px; color: #64748B; line-height: 1.5;">
                <strong style="color: #0B1F3A;">Chartering Desk SeaCharter Core PRO</strong><br/>
                ${brokerContact.contactName ? `Bróker a cargo: ${escapeHtml(brokerContact.contactName)}<br/>` : ''}
                ${brokerContact.email ? `Email directo: ${escapeHtml(brokerContact.email)}<br/>` : ''}
                ${brokerContact.phone ? `Tel: ${escapeHtml(brokerContact.phone)}<br/>` : ''}
                <span style="color: #94A3B8;">Acceso seguro con token encriptado SHA-256. Validez de 30 días.</span>
              </div>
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
            const resp = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${resendApiKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                from: resendFromEmail,
                to: [ownerEmail],
                subject: `Verificación Borrador C/P GENCON 94 · ${contractRef} · ${effectiveVesselName}`,
                html: ownerEmailHtml,
                ...(ownerPdfBuffer ? {
                  attachments: [
                    {
                      filename: `Borrador_CP_GENCON94_${contractRef}.pdf`,
                      content: ownerPdfBuffer.toString('base64'),
                    },
                  ],
                } : {}),
              }),
            });
            if (resp.ok) {
              ownerEmailSent = true;
            } else {
              const errBody = await resp.text();
              ownerEmailError = `Resend error: ${resp.status} - ${errBody}`;
            }
          } catch (err: any) {
            ownerEmailError = err?.message || 'Error de conexión con Resend.';
          }
        } else {
          ownerEmailError = 'RESEND_API_KEY no configurado en entorno.';
        }
      }
    }

    // --- CLIENT EMAIL TEMPLATE (ZERO LEAK: Never expose counterparty_email, owner_email, owner phone or owner_quoted_rate_usd / margins) ---
    if (shouldSendClient) {
      if (!clientEmail) {
        clientEmailError = 'Email de cargador no disponible.';
      } else {
        const clientEmailHtml = `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Verificación de Borrador C/P GENCON 94 · Fletador</title>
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
                Chartering Desk · Verificación de Borrador Póliza de Fletamento GENCON 94
              </p>
            </td>
          </tr>

          <!-- CUERPO PRINCIPAL -->
          <tr>
            <td style="padding: 32px;">
              <p style="margin: 0 0 12px; font-size: 14px; font-weight: 600; color: #64748B;">
                Expediente: <span style="color: #0B1F3A; font-family: monospace; font-size: 15px;">${escapeHtml(contractRef)}</span>
              </p>

              <h2 style="margin: 0 0 16px; font-size: 17px; font-weight: 700; color: #0B1F3A; line-height: 1.4;">
                Borrador C/P Emitido para su Verificación y Aprobación
              </h2>

              <p style="margin: 0 0 20px; font-size: 13px; line-height: 1.6; color: #334155;">
                Estimado Cargador / Fletador,<br/><br/>
                La Mesa de Brókers ha emitido el borrador formal de la Póliza de Fletamento BIMCO GENCON 1994 correspondiente a su embarque. Rogamos revise las cláusulas y confirme su conformidad o comunique sus observaciones.
              </p>

              <div style="margin: 0 0 20px; font-size: 12px; line-height: 1.5; color: #1E293B; background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 8px; padding: 10px 14px;">
                &#128206; <strong>Documento adjunto:</strong> Se adjunta el borrador formal completo en PDF (<strong>Borrador_CP_GENCON94_${escapeHtml(contractRef)}.pdf</strong>). Puede registrar su aprobación formal o comunicar sus observaciones desde el botón de acceso abajo.
              </div>

              ${clientAmberBoxHtml}

              <!-- RESUMEN C/P -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 10px; margin-bottom: 24px; font-size: 12px;">
                <tr>
                  <td style="padding: 10px 14px; color: #64748B; font-weight: 600; border-bottom: 1px solid #E2E8F0; width: 35%;">Contrato / Ref</td>
                  <td style="padding: 10px 14px; color: #0B1F3A; font-weight: 700; font-family: monospace; border-bottom: 1px solid #E2E8F0;">${escapeHtml(contractRef)}</td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; color: #64748B; font-weight: 600; border-bottom: 1px solid #E2E8F0;">Buque Nominado</td>
                  <td style="padding: 10px 14px; color: #0B1F3A; font-weight: 700; border-bottom: 1px solid #E2E8F0;">
                    ${escapeHtml(effectiveVesselName)} ${effectiveVesselImo ? `(IMO: ${escapeHtml(effectiveVesselImo)})` : ''}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; color: #64748B; font-weight: 600; border-bottom: 1px solid #E2E8F0;">Ruta</td>
                  <td style="padding: 10px 14px; color: #0B1F3A; font-weight: 600; border-bottom: 1px solid #E2E8F0;">
                    ${escapeHtml(loadPort)} &rarr; ${escapeHtml(dischargePort)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; color: #64748B; font-weight: 600; border-bottom: 1px solid #E2E8F0;">Mercancía</td>
                  <td style="padding: 10px 14px; color: #0B1F3A; font-weight: 600; border-bottom: 1px solid #E2E8F0;">
                    ${escapeHtml(commodity)} ${quantityMt ? `(${quantityMt.toLocaleString()} MT)` : ''}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 10px 14px; color: #64748B; font-weight: 600; border-bottom: 1px solid #E2E8F0;">Ventana Laycan</td>
                  <td style="padding: 10px 14px; color: #0B1F3A; font-weight: 600; border-bottom: 1px solid #E2E8F0;">
                    ${escapeHtml(effectiveLaycan)}
                  </td>
                </tr>
                ${clientRateUsd ? `
                <tr>
                  <td style="padding: 10px 14px; color: #64748B; font-weight: 600;">Tarifa de Flete</td>
                  <td style="padding: 10px 14px; color: #059669; font-weight: 800; font-size: 13px;">
                    $${clientRateUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} / ${escapeHtml(rateBasisLabel)}
                  </td>
                </tr>` : ''}
              </table>

              ${notes ? `
              <div style="background-color: #F8FAFC; border-left: 3px solid #2563EB; padding: 10px 14px; margin-bottom: 24px; font-size: 12px; color: #334155;">
                <strong style="color: #0B1F3A;">Nota del Bróker:</strong> ${escapeHtml(notes)}
              </div>` : ''}

              <!-- BOTÓN OUTLOOK COMPATIBLE -->
              <table border="0" cellspacing="0" cellpadding="0" style="margin: 28px auto 20px;">
                <tr>
                  <td align="center" bgcolor="#2563EB" style="background-color: #2563EB; border-radius: 8px;">
                    <a href="${escapeHtml(clientCtaUrl)}" target="_blank" style="display: inline-block; padding: 14px 28px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; font-size: 14px; font-weight: 700; color: #FFFFFF; text-decoration: none; border-radius: 8px; background-color: #2563EB;">
                      Revisar y Verificar Borrador C/P &rarr;
                    </a>
                  </td>
                </tr>
              </table>

              <!-- PIE DE CORREO Y BRÓKER ASIGNADO -->
              <div style="margin-top: 28px; padding-top: 20px; border-top: 1px solid #E2E8F0; font-size: 11px; color: #64748B; line-height: 1.5;">
                <strong style="color: #0B1F3A;">Chartering Desk SeaCharter Core PRO</strong><br/>
                ${brokerContact.contactName ? `Bróker a cargo: ${escapeHtml(brokerContact.contactName)}<br/>` : ''}
                ${brokerContact.email ? `Email directo: ${escapeHtml(brokerContact.email)}<br/>` : ''}
                ${brokerContact.phone ? `Tel: ${escapeHtml(brokerContact.phone)}<br/>` : ''}
                <span style="color: #94A3B8;">Acceso seguro con token encriptado SHA-256. Validez de 30 días.</span>
              </div>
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
            const resp = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${resendApiKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                from: resendFromEmail,
                to: [clientEmail],
                subject: `Verificación Borrador C/P GENCON 94 · ${contractRef} · ${effectiveVesselName}`,
                html: clientEmailHtml,
                ...(clientPdfBuffer ? {
                  attachments: [
                    {
                      filename: `Borrador_CP_GENCON94_${contractRef}.pdf`,
                      content: clientPdfBuffer.toString('base64'),
                    },
                  ],
                } : {}),
              }),
            });
            if (resp.ok) {
              clientEmailSent = true;
            } else {
              const errBody = await resp.text();
              clientEmailError = `Resend error: ${resp.status} - ${errBody}`;
            }
          } catch (err: any) {
            clientEmailError = err?.message || 'Error de conexión con Resend.';
          }
        } else {
          clientEmailError = 'RESEND_API_KEY no configurado en entorno.';
        }
      }
    }

    // Always 200 OK with delivery summary
    return Response.json(
      {
        ok: true,
        contract_ref: contractRef,
        target: effectiveTarget,
        owner_email_sent: ownerEmailSent,
        owner_email_error: ownerEmailError,
        owner_cta_url: ownerCtaUrl,
        owner_pdf_attached: Boolean(ownerEmailSent && ownerPdfBuffer),
        client_email_sent: clientEmailSent,
        client_email_error: clientEmailError,
        client_cta_url: clientCtaUrl,
        client_pdf_attached: Boolean(clientEmailSent && clientPdfBuffer),
        mandate_verified: Boolean(mandateVerified),
      },
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    console.error('[send-cp-verification] Error:', err);
    return Response.json(
      { ok: false, error: err?.message || 'Error interno al procesar el envío de verificación C/P.' },
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

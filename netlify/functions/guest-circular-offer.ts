import type { Context } from '@netlify/functions';
import crypto from 'crypto';
import { getPool } from '../../db/index.js';
import { ensureCircularOffersTable } from './_shared/circular-offers-db.js';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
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

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(String(rawToken || '').trim()).digest('hex');
}

function resolveEmailLogoUrl(): string {
  const envLogo = (process.env.EMAIL_LOGO_URL || '').trim();
  if (envLogo.startsWith('https://')) {
    try {
      const u = new URL(envLogo);
      if (u.protocol === 'https:') {
        return envLogo;
      }
    } catch (_) {}
  }
  return 'https://calm-shortbread-55bcfc.netlify.app/assets/logo%20charter%20core%20pro.png';
}

function buildBrokerNotificationHtml(opts: {
  shipownerName: string;
  shipownerEmail: string;
  vesselName: string;
  vesselImo?: string | null;
  vesselDwt?: number | string | null;
  freightRate: number;
  freightBasis: string;
  proposedLaycan?: string | null;
  offerValidity?: string | null;
  notes?: string | null;
  circularRef: string;
  pol?: string;
  pod?: string;
  cargo?: string;
  quantityStr?: string;
}): string {
  const {
    shipownerName,
    shipownerEmail,
    vesselName,
    vesselImo,
    vesselDwt,
    freightRate,
    freightBasis,
    proposedLaycan,
    offerValidity,
    notes,
    circularRef,
    pol,
    pod,
    cargo,
    quantityStr,
  } = opts;

  const logoUrl = resolveEmailLogoUrl();
  const formattedRate = freightBasis === 'LUMPSUM'
    ? `USD ${Number(freightRate).toLocaleString('en-US', { minimumFractionDigits: 2 })} Lumpsum`
    : `USD ${Number(freightRate).toFixed(2)}/MT`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Charter Core PRO — New Shipowner Vessel Offer</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <!-- PREHEADER OCULTO -->
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:#f1f5f9;">
    New Vessel Offer from ${escapeHtml(shipownerName)} · ${escapeHtml(vesselName)} · ${escapeHtml(formattedRate)} · Ref: ${escapeHtml(circularRef)}
  </div>
  <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f1f5f9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <!--[if mso]><table role="presentation" align="center" border="0" cellspacing="0" cellpadding="0" width="600"><tr><td width="600"><![endif]-->
        <table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; width: 100%; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0;">
          <!-- CABECERA #0f172a -->
          <tr>
            <td style="background-color: #0f172a; padding: 24px 28px;">
              <table width="100%" border="0" cellspacing="0" cellpadding="0">
                <tr>
                  <td align="left" valign="middle">
                    <img src="${escapeHtml(logoUrl)}" alt="Charter Core PRO" width="175" height="44" border="0" style="display:block;border:0;outline:none;text-decoration:none;width:175px;height:auto;max-width:175px;color:#ffffff;font-weight:800;" />
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:4px 10px;font-size:10px;font-weight:800;letter-spacing:0.06em;text-transform:uppercase;color:#fef3c7;background-color:#78350f;border:1px solid #b45309;border-radius:9999px;">
                      NEW VESSEL OFFER · SHIPOWNER
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- CUERPO PRINCIPAL -->
          <tr>
            <td style="padding: 28px 32px 20px;">
              <p style="font-size: 15px; color: #0f172a; margin: 0 0 12px; font-weight: 700;">
                New Vessel Offer Received via Circular Magic Link
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 20px;">
                Shipowner <strong>${escapeHtml(shipownerName)}</strong> has submitted a firm vessel proposal for your cargo circular:
              </p>

              <!-- TABLA DE OFERTA DE BUQUE Y FLETE -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; overflow: hidden; margin-bottom: 20px;">
                <tr>
                  <td colspan="2" style="background-color: #0f172a; padding: 10px 14px; font-size: 13px; font-weight: 800; color: #ffffff;">
                    Firm Offer Particulars
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0;">
                    Reference / Circular:
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0;">
                    ${escapeHtml(circularRef)}${pol && pod ? ' (' + escapeHtml(pol) + ' → ' + escapeHtml(pod) + ')' : ''}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0;">
                    Shipowner / Provider:
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0;">
                    ${escapeHtml(shipownerName)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0;">
                    Direct Email:
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0284c7; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0;">
                    <a href="mailto:${escapeHtml(shipownerEmail)}" style="color: #0284c7; text-decoration: none;">${escapeHtml(shipownerEmail)}</a>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0;">
                    Offered Vessel:
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 700; text-align: right; border-bottom: 1px solid #e2e8f0;">
                    ${escapeHtml(vesselName)}${vesselImo ? ' (IMO: ' + escapeHtml(vesselImo) + ')' : ''}${vesselDwt ? ' · ' + Number(vesselDwt).toLocaleString('en-US') + ' DWT' : ''}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0;">
                    Offered Freight Rate:
                  </td>
                  <td style="padding: 8px 14px; font-size: 14px; color: #0284c7; font-weight: 800; text-align: right; border-bottom: 1px solid #e2e8f0;">
                    ${escapeHtml(formattedRate)}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0;">
                    Proposed Laycan:
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0;">
                    ${escapeHtml(proposedLaycan || 'Prompt / As per order')}
                  </td>
                </tr>
                <tr>
                  <td style="padding: 8px 14px; font-size: 12px; color: #64748b; font-weight: 600; text-transform: uppercase; border-bottom: 1px solid #e2e8f0;">
                    Offer Validity:
                  </td>
                  <td style="padding: 8px 14px; font-size: 13px; color: #0f172a; font-weight: 600; text-align: right; border-bottom: 1px solid #e2e8f0;">
                    ${escapeHtml(offerValidity || 'Firm (Standard)')}
                  </td>
                </tr>
                ${notes ? `
                <tr>
                  <td colspan="2" style="padding: 8px 14px; font-size: 12px; color: #475569; font-style: italic;">
                    <strong>Shipowner Comments / Terms:</strong> ${escapeHtml(notes)}
                  </td>
                </tr>` : ''}
              </table>

              <!-- BOTÓN CTA: RESPONDER / CONTRAOFERTAR DIRECTAMENTE -->
              <p style="font-size: 12px; line-height: 1.5; color: #64748b; text-align: center; margin: 16px 0 0;">
                Click &ldquo;Reply&rdquo; in Outlook or email client to counter-offer directly to <strong>${escapeHtml(shipownerEmail)}</strong>.
              </p>
            </td>
          </tr>

          <!-- PIE INSTITUCIONAL CORPORATIVO -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 20px 32px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;">
              <p style="font-size: 12px; font-weight: 800; color: #0f172a; margin: 0 0 2px;">
                Charter Core PRO · Broker Notification Hub
              </p>
              <p style="font-size: 11px; color: #64748b; margin: 0;">
                Zero-Leak Circular Magic Link System · Automated Multi-Owner Quoting Circuit
              </p>
            </td>
          </tr>
        </table><!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export default async function handler(req: Request, _context: Context): Promise<Response> {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const pool = getPool();
  await ensureCircularOffersTable(pool);

  const url = new URL(req.url);

  // ---------------------------------------------------------------------------
  // 1. GET /api/guest-circular-offer?scope=broker (requires broker role/auth)
  // ---------------------------------------------------------------------------
  const scope = url.searchParams.get('scope');
  if (req.method === 'GET' && scope === 'broker') {
    const role = (req.headers.get('x-role') || '').trim().toUpperCase();
    const userId = (req.headers.get('x-user-id') || '').trim();
    const authHeader = req.headers.get('authorization') || '';

    // Verify broker authorization
    if (role !== 'BROKER' && !userId && !authHeader) {
      return Response.json(
        { ok: false, error: 'Acceso no autorizado. Se requiere rol de bróker.' },
        { status: 401, headers: CORS_HEADERS }
      );
    }

    try {
      const filterRef = url.searchParams.get('ref');
      const filterCargoId = url.searchParams.get('cargoId');
      const filterFixtureId = url.searchParams.get('fixtureId');
      const includeInvited = url.searchParams.get('includeInvited') === 'true';

      const conditions: string[] = [];
      const values: any[] = [];
      let idx = 1;

      if (!includeInvited) {
        conditions.push(`status != 'INVITED'`);
      }

      if (filterRef) {
        conditions.push(`circular_ref = $${idx++}`);
        values.push(filterRef.trim());
      }

      if (filterCargoId) {
        conditions.push(`cargo_id = $${idx++}`);
        values.push(filterCargoId.trim());
      }

      if (filterFixtureId) {
        conditions.push(`fixture_id = $${idx++}`);
        values.push(filterFixtureId.trim());
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const query = `
        SELECT
          id,
          circular_ref,
          fixture_id,
          cargo_id,
          shipowner_name,
          shipowner_email,
          shipowner_company_id,
          vessel_name,
          vessel_imo,
          vessel_dwt,
          freight_rate,
          freight_basis,
          proposed_laycan,
          offer_validity,
          shipowner_notes,
          source,
          status,
          submitted_at,
          created_at,
          updated_at,
          lang
        FROM circular_offers
        ${whereClause}
        ORDER BY submitted_at DESC NULLS LAST, created_at DESC;
      `;

      const res = await pool.query(query, values);
      return Response.json(
        {
          ok: true,
          offers: res.rows || [],
          total: res.rowCount || 0,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (err: any) {
      console.error('[guest-circular-offer] Error fetching broker offers:', err);
      return Response.json(
        { ok: false, error: err.message || 'Error al consultar ofertas de circular.' },
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  // ---------------------------------------------------------------------------
  // 2. GET /api/guest-circular-offer?token=<rawToken> (public, Zero-Leak)
  // ---------------------------------------------------------------------------
  if (req.method === 'GET') {
    const rawToken = url.searchParams.get('token');
    if (!rawToken || !rawToken.trim()) {
      return Response.json(
        { ok: false, error: 'Enlace inválido o no proporcionado.' },
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const tokenHash = hashToken(rawToken);

    try {
      const res = await pool.query(
        `SELECT * FROM circular_offers WHERE token_hash = $1 LIMIT 1;`,
        [tokenHash]
      );

      if (!res.rows || res.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Enlace de circular marítima inválido o no encontrado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const row = res.rows[0];

      // Expiration check
      const expiresTime = new Date(row.expires_at).getTime();
      if (Number.isFinite(expiresTime) && expiresTime <= Date.now()) {
        return Response.json(
          { ok: false, error: 'Este enlace de circular marítima ha caducado.' },
          { status: 410, headers: CORS_HEADERS }
        );
      }

      // Existing offer if already submitted or updated
      let existingOffer = null;
      if (row.status !== 'INVITED' && row.vessel_name) {
        existingOffer = {
          vessel_name: row.vessel_name,
          vessel_imo: row.vessel_imo,
          vessel_dwt: row.vessel_dwt != null ? Number(row.vessel_dwt) : null,
          freight_rate: row.freight_rate != null ? Number(row.freight_rate) : null,
          freight_basis: row.freight_basis || 'USD_MT',
          proposed_laycan: row.proposed_laycan,
          offer_validity: row.offer_validity,
          shipowner_notes: row.shipowner_notes,
          submitted_at: row.submitted_at,
          status: row.status,
        };
      }

      return Response.json(
        {
          ok: true,
          circular: row.circular_snapshot_json,
          shipowner: {
            name: row.shipowner_name,
            email: row.shipowner_email,
          },
          status: row.status,
          existing_offer: existingOffer,
          lang: row.lang || 'en',
        },
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (err: any) {
      console.error('[guest-circular-offer] Error fetching guest offer:', err);
      return Response.json(
        { ok: false, error: err.message || 'Error al recuperar la circular marítima.' },
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  // ---------------------------------------------------------------------------
  // 3. POST /api/guest-circular-offer (action: MANUAL_REGISTER or SUBMIT_OFFER)
  // ---------------------------------------------------------------------------
  if (req.method === 'POST') {
    let body: any = {};
    try {
      body = await req.json();
    } catch (_) {
      return Response.json(
        { ok: false, error: 'Cuerpo JSON no válido.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // -------------------------------------------------------------------------
    // Operation 3D: MANUAL_REGISTER by broker
    // -------------------------------------------------------------------------
    if (body.action === 'MANUAL_REGISTER') {
      const role = (req.headers.get('x-role') || '').trim().toUpperCase();
      const userId = (req.headers.get('x-user-id') || '').trim();
      if (role !== 'BROKER' && !userId) {
        return Response.json(
          { ok: false, error: 'Acceso no autorizado para registro manual.' },
          { status: 401, headers: CORS_HEADERS }
        );
      }

      const shipownerName = String(body.shipownerName || body.shipowner_name || '').trim();
      const shipownerEmail = String(body.shipownerEmail || body.shipowner_email || '').trim();
      const vesselName = String(body.vesselName || body.vessel_name || '').trim();
      const rawRate = Number(body.freightRate || body.freight_rate);

      if (!shipownerName || !vesselName || !Number.isFinite(rawRate) || rawRate <= 0) {
        return Response.json(
          { ok: false, error: 'Indique armador, nombre de buque y flete válido mayor a 0.' },
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const rawSyntheticToken = 'manual_' + crypto.randomUUID();
      const syntheticTokenHash = hashToken(rawSyntheticToken);
      const circularRef = String(body.circularRef || body.circular_ref || body.ref || 'CIRCULAR-MANUAL').trim();
      const cargoId = body.cargoId || body.cargo_id ? String(body.cargoId || body.cargo_id) : null;
      const fixtureId = body.fixtureId || body.fixture_id ? String(body.fixtureId || body.fixture_id) : null;

      try {
        const insertRes = await pool.query(
          `INSERT INTO circular_offers (
             token_hash,
             circular_ref,
             fixture_id,
             cargo_id,
             broker_user_id,
             broker_email,
             lang,
             shipowner_company_id,
             shipowner_name,
             shipowner_email,
             circular_snapshot_json,
             status,
             vessel_name,
             vessel_imo,
             vessel_dwt,
             freight_rate,
             freight_basis,
             proposed_laycan,
             offer_validity,
             shipowner_notes,
             source,
             submitted_at,
             created_at,
             updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'SUBMITTED',
             $12, $13, $14, $15, $16, $17, $18, $19, 'MANUAL_EMAIL',
             NOW(), NOW(), NOW()
           )
           RETURNING *;`,
          [
            syntheticTokenHash,
            circularRef,
            fixtureId,
            cargoId,
            userId || 'broker',
            body.brokerEmail || 'chartering@chartercorepro.com',
            body.lang || 'en',
            body.shipownerCompanyId || null,
            shipownerName,
            shipownerEmail || 'manual@shipowner.com',
            JSON.stringify(body.circularSnapshot || { ref: circularRef }),
            vesselName,
            body.vesselImo || body.vessel_imo || null,
            body.vesselDwt || body.vessel_dwt ? Number(body.vesselDwt || body.vessel_dwt) : null,
            rawRate,
            body.freightBasis === 'LUMPSUM' ? 'LUMPSUM' : 'USD_MT',
            body.proposedLaycan || body.proposed_laycan || null,
            body.offerValidity || body.offer_validity || null,
            body.notes || body.shipownerNotes || null,
          ]
        );

        // Timeline event if fixture_id present
        if (fixtureId) {
          try {
            const timelineEvent = {
              type: 'CIRCULAR_OFFER_RECEIVED',
              at: new Date().toISOString(),
              shipowner_name: shipownerName,
              shipowner_email: shipownerEmail,
              vessel_name: vesselName,
              vessel_imo: body.vesselImo || null,
              vessel_dwt: body.vesselDwt || null,
              freight_rate: rawRate,
              freight_basis: body.freightBasis || 'USD_MT',
              proposed_laycan: body.proposedLaycan || null,
              source: 'MANUAL_EMAIL',
            };
            await pool.query(
              `UPDATE broker_fixtures
               SET timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $1::jsonb,
                   updated_at = NOW()
               WHERE id::text = $2::text;`,
              [JSON.stringify([timelineEvent]), String(fixtureId)]
            );
          } catch (tlErr) {
            console.warn('[guest-circular-offer] Manual timeline event notice:', tlErr);
          }
        }

        return Response.json(
          {
            ok: true,
            status: 'SUBMITTED',
            offer: insertRes.rows[0],
          },
          { status: 201, headers: CORS_HEADERS }
        );
      } catch (err: any) {
        console.error('[guest-circular-offer] Error registering manual offer:', err);
        return Response.json(
          { ok: false, error: err.message || 'Error al registrar oferta manual.' },
          { status: 500, headers: CORS_HEADERS }
        );
      }
    }

    // -------------------------------------------------------------------------
    // Operation 3B: SUBMIT_OFFER by shipowner via Magic Link (public, no login)
    // -------------------------------------------------------------------------
    const rawToken = String(body.token || '').trim();
    if (!rawToken) {
      return Response.json(
        { ok: false, error: 'Token de acceso no proporcionado.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const vesselName = String(body.vesselName || body.vessel_name || '').trim();
    if (!vesselName) {
      return Response.json(
        { ok: false, error: 'El nombre del buque es obligatorio.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const rawFreightRate = Number(body.freightRate != null ? body.freightRate : body.freight_rate);
    if (!Number.isFinite(rawFreightRate) || rawFreightRate <= 0) {
      return Response.json(
        { ok: false, error: 'Por favor indique una tarifa de flete válida mayor a 0.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const tokenHash = hashToken(rawToken);

    try {
      // 1. Locate row by token_hash
      const checkRes = await pool.query(
        `SELECT * FROM circular_offers WHERE token_hash = $1 LIMIT 1;`,
        [tokenHash]
      );

      if (!checkRes.rows || checkRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Enlace no válido o no encontrado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const row = checkRes.rows[0];

      // Expiration check
      const expiresTime = new Date(row.expires_at).getTime();
      if (Number.isFinite(expiresTime) && expiresTime <= Date.now()) {
        return Response.json(
          { ok: false, error: 'Este enlace ha caducado. Solicite una nueva invitación.' },
          { status: 410, headers: CORS_HEADERS }
        );
      }

      const vesselImo = body.vesselImo || body.vessel_imo ? String(body.vesselImo || body.vessel_imo).trim() : null;
      const rawDwt = Number(body.vesselDwt != null ? body.vesselDwt : body.vessel_dwt);
      const vesselDwt = Number.isFinite(rawDwt) && rawDwt > 0 ? rawDwt : null;
      const freightBasis = String(body.freightBasis || body.freight_basis || 'USD_MT').trim().toUpperCase() === 'LUMPSUM' ? 'LUMPSUM' : 'USD_MT';
      const proposedLaycan = body.proposedLaycan || body.proposed_laycan ? String(body.proposedLaycan || body.proposed_laycan).trim() : null;
      const offerValidity = body.offerValidity || body.offer_validity ? String(body.offerValidity || body.offer_validity).trim() : null;
      const shipownerNotes = body.notes || body.shipownerNotes || body.shipowner_notes ? String(body.notes || body.shipownerNotes || body.shipowner_notes).trim() : null;

      // 2. Update ONLY this token's row
      const updateRes = await pool.query(
        `UPDATE circular_offers
         SET status = 'SUBMITTED',
             source = 'MAGIC_LINK',
             vessel_name = $1,
             vessel_imo = $2,
             vessel_dwt = $3,
             freight_rate = $4,
             freight_basis = $5,
             proposed_laycan = $6,
             offer_validity = $7,
             shipowner_notes = $8,
             submitted_at = NOW(),
             updated_at = NOW()
         WHERE id = $9
         RETURNING *;`,
        [
          vesselName,
          vesselImo,
          vesselDwt,
          rawFreightRate,
          freightBasis,
          proposedLaycan,
          offerValidity,
          shipownerNotes,
          row.id,
        ]
      );

      const updatedRow = updateRes.rows[0];

      // 3. Automated Resend notification to broker (non-blocking in try/catch)
      let brokerNotified = false;
      const resendApiKey = process.env.RESEND_API_KEY;
      const brokerEmail = (row.broker_email || '').trim() || 'chartering@chartercorepro.com';

      if (resendApiKey) {
        try {
          const snapshot = row.circular_snapshot_json || {};
          const formattedRate = freightBasis === 'LUMPSUM'
            ? `USD ${rawFreightRate.toLocaleString('en-US', { minimumFractionDigits: 2 })} Lumpsum`
            : `USD ${rawFreightRate.toFixed(2)}/MT`;

          const emailSubject = `Charter Core PRO — Nueva Oferta de Armador · ${row.shipowner_name} · ${vesselName} · ${formattedRate} · Ref: ${row.circular_ref}`;

          const emailHtml = buildBrokerNotificationHtml({
            shipownerName: row.shipowner_name,
            shipownerEmail: row.shipowner_email,
            vesselName,
            vesselImo,
            vesselDwt,
            freightRate: rawFreightRate,
            freightBasis,
            proposedLaycan,
            offerValidity,
            notes: shipownerNotes,
            circularRef: row.circular_ref,
            pol: snapshot.pol,
            pod: snapshot.pod,
            cargo: snapshot.cargo,
            quantityStr: snapshot.quantityStr,
          });

          const resendFromEmail = (process.env.RESEND_FROM_EMAIL || '').trim() || 'Chartering Desk · Charter Core PRO <chartering@chartercorepro.com>';

          const resendRes = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${resendApiKey}`,
            },
            body: JSON.stringify({
              from: resendFromEmail,
              to: [brokerEmail],
              reply_to: row.shipowner_email,
              subject: emailSubject,
              html: emailHtml,
            }),
          });

          if (resendRes.ok) {
            brokerNotified = true;
          } else {
            const errData = await resendRes.json().catch(() => ({}));
            console.warn('[guest-circular-offer] Resend broker notice warning:', errData);
          }
        } catch (resendErr) {
          console.warn('[guest-circular-offer] Non-blocking Resend dispatch notice:', resendErr);
        }
      }

      // 4. Timeline event on broker_fixtures if fixture_id exists (non-blocking)
      if (row.fixture_id) {
        try {
          const timelineEvent = {
            type: 'CIRCULAR_OFFER_RECEIVED',
            at: new Date().toISOString(),
            shipowner_name: row.shipowner_name,
            shipowner_email: row.shipowner_email,
            vessel_name: vesselName,
            vessel_imo: vesselImo,
            vessel_dwt: vesselDwt,
            freight_rate: rawFreightRate,
            freight_basis: freightBasis,
            proposed_laycan: proposedLaycan,
            offer_validity: offerValidity,
            source: 'MAGIC_LINK',
          };
          await pool.query(
            `UPDATE broker_fixtures
             SET timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $1::jsonb,
                 updated_at = NOW()
             WHERE id::text = $2::text;`,
            [JSON.stringify([timelineEvent]), String(row.fixture_id)]
          );
        } catch (tlErr) {
          console.warn('[guest-circular-offer] Non-blocking timeline event notice:', tlErr);
        }
      }

      return Response.json(
        {
          ok: true,
          status: 'SUBMITTED',
          offer: {
            id: updatedRow.id,
            circular_ref: updatedRow.circular_ref,
            shipowner_name: updatedRow.shipowner_name,
            vessel_name: updatedRow.vessel_name,
            vessel_imo: updatedRow.vessel_imo,
            vessel_dwt: updatedRow.vessel_dwt,
            freight_rate: updatedRow.freight_rate,
            freight_basis: updatedRow.freight_basis,
            proposed_laycan: updatedRow.proposed_laycan,
            offer_validity: updatedRow.offer_validity,
            shipowner_notes: updatedRow.shipowner_notes,
            submitted_at: updatedRow.submitted_at,
          },
          broker_notified: brokerNotified,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (err: any) {
      console.error('[guest-circular-offer] Error submitting shipowner offer:', err);
      return Response.json(
        { ok: false, error: err.message || 'Error al registrar la oferta del armador.' },
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  return Response.json(
    { ok: false, error: 'Método no permitido.' },
    { status: 405, headers: CORS_HEADERS }
  );
}

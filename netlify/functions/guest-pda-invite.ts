import type { Context } from '@netlify/functions';
import crypto from 'crypto';
import { getPool } from '../../db/index.js';
import { emitReputationEvent } from './_shared/databridge-reputation.js';
import { enrichVesselSpecsFromMaster } from './_shared/vessel-pda-specs.js';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, x-organization-id, x-role, x-api-key',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(String(rawToken || '').trim()).digest('hex');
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

function formatLaycanRange(from: any, to: any): string {
  const safeFrom = formatSafeIsoDate(from);
  const safeTo = formatSafeIsoDate(to);
  if (safeFrom && safeTo) {
    return `${safeFrom} - ${safeTo}`;
  }
  if (safeFrom) return safeFrom;
  if (safeTo) return safeTo;
  return 'A convenir';
}

const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
];
const MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 MB

export default async (request: Request, _context: Context) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const pool = getPool();
  const url = new URL(request.url);

  // ---------------------------------------------------------------------------
  // GET /api/guest-pda-invite?token=...
  // ---------------------------------------------------------------------------
  if (request.method === 'GET') {
    const rawToken = url.searchParams.get('token');
    if (!rawToken || !rawToken.trim()) {
      return Response.json(
        { ok: false, error: 'Enlace inválido o no proporcionado.' },
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const token_hash = hashToken(rawToken);

    try {
      // 1. Validate token in guest_invites with invite_type = 'PDA_REQUEST'
      const invRes = await pool.query(
        `SELECT * FROM guest_invites WHERE token_hash = $1 AND invite_type = 'PDA_REQUEST' LIMIT 1;`,
        [token_hash]
      );

      if (!invRes.rows || invRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Enlace de solicitud de PDA inválido o no encontrado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const invite = invRes.rows[0];

      if (invite.status === 'REVOKED') {
        return Response.json(
          { ok: false, error: 'Este enlace ha sido revocado.' },
          { status: 410, headers: CORS_HEADERS }
        );
      }

      const expiresTime = new Date(invite.expires_at).getTime();
      if (Number.isFinite(expiresTime) && expiresTime <= Date.now()) {
        return Response.json(
          { ok: false, error: 'Este enlace ha caducado.' },
          { status: 410, headers: CORS_HEADERS }
        );
      }

      // Mark OPENED if status is 'SENT'
      try {
        await pool.query(
          `UPDATE guest_invites
           SET opened_at = COALESCE(opened_at, NOW()),
               status = CASE WHEN status = 'SENT' THEN 'OPENED' ELSE status END
           WHERE id = $1;`,
          [invite.id]
        );
      } catch (markErr) {
        console.warn('[guest-pda-invite] Note updating opened_at:', markErr);
      }

      // 2. Resolve fixture from broker_fixtures
      const fixRes = await pool.query(
        `SELECT * FROM broker_fixtures WHERE id::text = $1 LIMIT 1;`,
        [String(invite.expediente_id)]
      );

      if (!fixRes.rows || fixRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Expediente comercial asociado no encontrado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const fixture = fixRes.rows[0];

      // Parse timeline events to extract port, port_role, and previous submitted PDA if any
      let events: any[] = [];
      try {
        events = Array.isArray(fixture.timeline_events_json)
          ? fixture.timeline_events_json
          : (typeof fixture.timeline_events_json === 'string' ? JSON.parse(fixture.timeline_events_json || '[]') : []);
      } catch (_) {}

      const inviteEv = events.slice().reverse().find(
        (e: any) => e.type === 'PDA_INVITE_SENT' && (e.invite_id === invite.id || e.agency_email === invite.invited_email)
      ) || {};

      const portRole = inviteEv.port_role || 'POL';
      const portName = inviteEv.port || (portRole === 'POL' ? fixture.load_port : fixture.discharge_port);
      const operation = portRole === 'POL' ? 'Carga' : 'Descarga';

      // Check if a PDA was already submitted for this invite or agency
      const submittedPdas = events.filter(
        (e: any) => e.type === 'PDA_QUOTE_SUBMITTED' && (e.invite_id === invite.id || e.agency_email === invite.invited_email)
      );
      const lastSubmitted = submittedPdas.length > 0 ? submittedPdas[submittedPdas.length - 1] : null;

      // Extract broker contact if available
      const unlockEv = events.slice().reverse().find((e: any) => e.type === 'NDA_UNLOCKED');
      const brokerContact = unlockEv
        ? {
            companyName: unlockEv.broker_name || 'SeaCharter Chartering Desk',
            contactName: unlockEv.broker_contact_name || null,
            email: unlockEv.broker_email || null,
            phone: unlockEv.broker_phone || null,
          }
        : {
            companyName: 'SeaCharter Broker Desk',
            contactName: null,
            email: null,
            phone: null,
          };

      // Technical vessel specs (ZERO-LEAK: technical properties only)
      const inviteSpecs = inviteEv.vessel_specs || inviteEv.technicalSpecs || inviteEv.technical_specs || {};

      const rawVesselName = (
        inviteSpecs.vesselName ||
        inviteSpecs.vessel_name ||
        fixture.vessel_name ||
        fixture.linked_vessel_name ||
        ''
      ).trim();

      const rawVesselImo = (
        inviteSpecs.vesselImo ||
        inviteSpecs.vessel_imo ||
        fixture.vessel_imo ||
        fixture.linked_vessel_imo ||
        ''
      ).trim();

      const rawDwt = inviteSpecs.dwt || fixture.vessel_dwt || fixture.dwt || null;
      const rawGt = inviteSpecs.gt || fixture.vessel_gt || fixture.gt || null;
      const rawNrt = inviteSpecs.nrt || inviteSpecs.nt || fixture.vessel_nrt || fixture.nrt || null;
      const rawLoa = inviteSpecs.loa || fixture.vessel_loa || fixture.loa || null;
      const rawBeam = inviteSpecs.beam || fixture.vessel_beam || fixture.beam || null;
      const rawDraft = inviteSpecs.draft || fixture.vessel_draft || fixture.draft || null;

      const enrichedSpecs = await enrichVesselSpecsFromMaster(pool, {
        vesselName: rawVesselName,
        vesselImo: rawVesselImo,
        dwt: rawDwt,
        gt: rawGt,
        nt: rawNrt,
        nrt: rawNrt,
        loa: rawLoa,
        beam: rawBeam,
        draft: rawDraft,
      });

      const vesselSpecs = {
        vessel_name: enrichedSpecs.vesselName,
        vessel_imo: enrichedSpecs.vesselImo,
        dwt: enrichedSpecs.dwt,
        gt: enrichedSpecs.gt,
        nrt: enrichedSpecs.nt,
        nt: enrichedSpecs.nt,
        loa: enrichedSpecs.loa,
        beam: enrichedSpecs.beam,
        draft: enrichedSpecs.draft,
      };

      // STRICT ZERO-LEAK: NEVER expose owner_quoted_rate_usd, client_offer_rate_usd, freight_rate_usd,
      // margins, client_email, owner_email, counterparty_email, private phones or commercial mandate docs.
      const safeScaleData = {
        ok: true,
        reference: `OFF-${fixture.id}`,
        fixture_id: fixture.id,
        port: portName,
        port_role: portRole,
        operation,
        commodity: fixture.cargo_type || 'Carga General',
        quantity_mt: fixture.quantity_mt ? Number(fixture.quantity_mt) : null,
        laycan_start: formatSafeIsoDate(fixture.laycan_start),
        laycan_end: formatSafeIsoDate(fixture.laycan_end),
        laycan_formatted: formatLaycanRange(fixture.laycan_start, fixture.laycan_end),
        vessel_specs: vesselSpecs,
        notes: inviteEv.notes || null,
        protect_agency_nomination: Boolean(invite.protect_agency_nomination),
        invited_email: invite.invited_email,
        invited_company: invite.company_name || 'Agencia Consignataria',
        invited_role: 'AGENT',
        has_submitted_pda: Boolean(lastSubmitted || invite.status === 'SUBMITTED'),
        submitted_pda: lastSubmitted
          ? {
              total_pda_usd: lastSubmitted.total_pda_usd,
              currency: lastSubmitted.currency || 'USD',
              submitted_at: lastSubmitted.submitted_at,
              has_pdf: Boolean(lastSubmitted.has_pdf),
              pdf_file_name: lastSubmitted.pdf_file_name || null,
            }
          : null,
        broker_contact: brokerContact,
      };

      return Response.json(safeScaleData, { status: 200, headers: CORS_HEADERS });
    } catch (err: any) {
      console.error('[guest-pda-invite] Error in GET:', err);
      return Response.json(
        { ok: false, error: err.message || 'Error al recuperar los datos de escala.' },
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  // ---------------------------------------------------------------------------
  // POST /api/guest-pda-invite (action: 'SUBMIT_PDA')
  // ---------------------------------------------------------------------------
  if (request.method === 'POST') {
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
      token,
      action = 'SUBMIT_PDA',
      agency_name,
      contact_name,
      contact_phone,
      office_address,
      website,
      port_base,
      total_pda_usd,
      currency = 'USD',
      estimated_turnaround_days,
      port_dues_usd,
      pilotage_usd,
      towage_usd,
      mooring_usd,
      agency_fee_usd,
      other_usd,
      notes,
      pdf_file_name,
      pdf_mime_type,
      pdf_data_url,
    } = body;

    if (!token || !String(token).trim()) {
      return Response.json(
        { ok: false, error: 'Se requiere token de autenticación.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (action !== 'SUBMIT_PDA') {
      return Response.json(
        { ok: false, error: 'Acción no reconocida. Use action: "SUBMIT_PDA".' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const token_hash = hashToken(token);

    try {
      // 1. Validate token in guest_invites
      const invRes = await pool.query(
        `SELECT * FROM guest_invites WHERE token_hash = $1 AND invite_type = 'PDA_REQUEST' LIMIT 1;`,
        [token_hash]
      );

      if (!invRes.rows || invRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Enlace de solicitud de PDA inválido o no encontrado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const invite = invRes.rows[0];

      if (invite.status === 'REVOKED') {
        return Response.json(
          { ok: false, error: 'Este enlace ha sido revocado.' },
          { status: 410, headers: CORS_HEADERS }
        );
      }

      const expiresTime = new Date(invite.expires_at).getTime();
      if (Number.isFinite(expiresTime) && expiresTime <= Date.now()) {
        return Response.json(
          { ok: false, error: 'Este enlace ha caducado.' },
          { status: 410, headers: CORS_HEADERS }
        );
      }

      // 2. Validate Required Fields: agency_name and total_pda_usd > 0
      const sanitizedAgencyName = String(agency_name || invite.company_name || '').trim();
      if (!sanitizedAgencyName) {
        return Response.json(
          { ok: false, error: 'El nombre de la agencia consignataria es obligatorio.' },
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const parsedTotalPda = Number(total_pda_usd);
      if (isNaN(parsedTotalPda) || parsedTotalPda <= 0) {
        return Response.json(
          { ok: false, error: 'El importe total de la PDA debe ser un valor numérico mayor a 0.' },
          { status: 400, headers: CORS_HEADERS }
        );
      }

      // 3. Optional Attachment Validation (PDF / Image)
      let hasPdf = false;
      let pdfSha256: string | null = null;
      let safeDataUrl: string | null = null;
      let cleanFileName = String(pdf_file_name || '').trim();

      if (pdf_data_url && String(pdf_data_url).trim()) {
        const rawDataUrl = String(pdf_data_url).trim();
        const mimeMatch = rawDataUrl.match(/^data:([^;]+);base64,(.+)$/);

        if (!mimeMatch) {
          return Response.json(
            { ok: false, error: 'El formato del archivo adjunto debe ser un Data URL base64 válido.' },
            { status: 400, headers: CORS_HEADERS }
          );
        }

        const resolvedMime = (pdf_mime_type || mimeMatch[1] || '').toLowerCase().trim();
        if (!ALLOWED_MIME_TYPES.includes(resolvedMime)) {
          return Response.json(
            {
              ok: false,
              error: `Tipo de archivo no permitido (${resolvedMime}). Solo se aceptan archivos PDF o imágenes (PNG, JPEG, WebP).`,
            },
            { status: 400, headers: CORS_HEADERS }
          );
        }

        const base64Content = mimeMatch[2];
        const fileBuffer = Buffer.from(base64Content, 'base64');

        if (fileBuffer.length > MAX_FILE_BYTES) {
          return Response.json(
            {
              ok: false,
              error: `El archivo supera el límite de 4 MB permitido (tamaño: ${(fileBuffer.length / (1024 * 1024)).toFixed(1)} MB).`,
            },
            { status: 400, headers: CORS_HEADERS }
          );
        }

        hasPdf = true;
        pdfSha256 = crypto.createHash('sha256').update(fileBuffer).digest('hex');
        safeDataUrl = rawDataUrl;
        if (!cleanFileName) {
          cleanFileName = `PDA_${sanitizedAgencyName.replace(/\s+/g, '_')}.pdf`;
        }
      }

      // 4. Calculate Response Hours (rounded to 1 decimal, minimum 0.1)
      const createdMs = new Date(invite.created_at).getTime();
      const rawDiffHours = (Date.now() - createdMs) / (1000 * 60 * 60);
      const roundedHours = Math.round(rawDiffHours * 10) / 10;
      const responseHours = Math.max(0.1, Number.isFinite(roundedHours) ? roundedHours : 0.1);

      // 5. Resolve Fixture
      const fixRes = await pool.query(
        `SELECT * FROM broker_fixtures WHERE id::text = $1 LIMIT 1;`,
        [String(invite.expediente_id)]
      );

      if (!fixRes.rows || fixRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Expediente comercial asociado no encontrado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const fixture = fixRes.rows[0];

      // Retrieve port and role from invite event
      let events: any[] = [];
      try {
        events = Array.isArray(fixture.timeline_events_json)
          ? fixture.timeline_events_json
          : (typeof fixture.timeline_events_json === 'string' ? JSON.parse(fixture.timeline_events_json || '[]') : []);
      } catch (_) {}

      const inviteEv = events.slice().reverse().find(
        (e: any) => e.type === 'PDA_INVITE_SENT' && (e.invite_id === invite.id || e.agency_email === invite.invited_email)
      ) || {};

      const portRole = inviteEv.port_role || 'POL';
      const portName = inviteEv.port || (portRole === 'POL' ? fixture.load_port : fixture.discharge_port);

      // 6. Record PDA_QUOTE_SUBMITTED in timeline_events_json
      const breakdown = {
        port_dues_usd: port_dues_usd != null && !isNaN(Number(port_dues_usd)) ? Number(port_dues_usd) : null,
        pilotage_usd: pilotage_usd != null && !isNaN(Number(pilotage_usd)) ? Number(pilotage_usd) : null,
        towage_usd: towage_usd != null && !isNaN(Number(towage_usd)) ? Number(towage_usd) : null,
        mooring_usd: mooring_usd != null && !isNaN(Number(mooring_usd)) ? Number(mooring_usd) : null,
        agency_fee_usd: agency_fee_usd != null && !isNaN(Number(agency_fee_usd)) ? Number(agency_fee_usd) : null,
        other_usd: other_usd != null && !isNaN(Number(other_usd)) ? Number(other_usd) : null,
      };

      const timelineEvent = {
        type: 'PDA_QUOTE_SUBMITTED',
        at: new Date().toISOString(),
        submitted_at: new Date().toISOString(),
        invite_id: invite.id,
        agency_name: sanitizedAgencyName,
        agency_email: invite.invited_email,
        company_id: invite.company_id || null,
        contact_name: contact_name ? String(contact_name).trim() : null,
        contact_phone: contact_phone ? String(contact_phone).trim() : null,
        office_address: office_address ? String(office_address).trim() : null,
        website: website ? String(website).trim() : null,
        port_base: port_base ? String(port_base).trim() : null,
        port: portName,
        port_role: portRole,
        total_pda_usd: parsedTotalPda,
        currency: String(currency || 'USD').toUpperCase().trim(),
        estimated_turnaround_days: estimated_turnaround_days != null && !isNaN(Number(estimated_turnaround_days)) ? Number(estimated_turnaround_days) : null,
        breakdown,
        notes: notes ? String(notes).trim() : null,
        has_pdf: hasPdf,
        pdf_file_name: hasPdf ? cleanFileName : null,
        pdf_sha256_prefix: pdfSha256 ? pdfSha256.slice(0, 16) : null,
        pdf_sha256: pdfSha256 || null,
        pdf_data_url: safeDataUrl,
        response_hours: responseHours,
      };

      await pool.query(
        `UPDATE broker_fixtures
         SET timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $1::jsonb,
             updated_at = NOW()
         WHERE id = $2;`,
        [JSON.stringify([timelineEvent]), fixture.id]
      );

      // If associated with an owner inquiry, automatically propagate to pda_owner_shares
      if (fixture.owner_inquiry_id) {
        try {
          let realOwnerEmail = '';
          let realOwnerName = '';
          try {
            const ownerLookup = await pool.query(
              `SELECT o.name as org_name, o.contact_email, u.email as user_email, u.full_name
               FROM cargo_inquiries ci
               JOIN organizations o ON o.id = ci.owner_org_id
               LEFT JOIN users u ON u.organization_id = o.id
               WHERE ci.id::text = $1 LIMIT 1;`,
              [String(fixture.owner_inquiry_id)]
            );
            if (ownerLookup.rows.length > 0) {
              const oRow = ownerLookup.rows[0];
              realOwnerEmail = oRow.user_email || oRow.contact_email || '';
              realOwnerName = oRow.full_name || oRow.org_name || '';
            }
          } catch (_) {}

          await pool.query(
            `INSERT INTO pda_owner_shares (
               fixture_id,
               pda_source_id,
               port_role,
               port_name,
               owner_email,
               owner_name,
               visibility_mode,
               payload_json,
               shared_by_user_id,
               email_sent,
               created_at
             ) VALUES ($1, $2, $3, $4, $5, $6, 'FULL_OFFICIAL', $7, 'AGENT_PORTAL', false, NOW());`,
            [
              String(fixture.owner_inquiry_id),
              String(invite.id),
              portRole,
              portName,
              realOwnerEmail,
              realOwnerName,
              JSON.stringify({
                agency_name: sanitizedAgencyName,
                agency_email: invite.invited_email,
                contact_name: contact_name ? String(contact_name).trim() : null,
                contact_phone: contact_phone ? String(contact_phone).trim() : null,
                port_role: portRole,
                port_name: portName,
                total_pda_usd: parsedTotalPda,
                currency: String(currency || 'USD').toUpperCase().trim(),
                estimated_turnaround_days: estimated_turnaround_days != null && !isNaN(Number(estimated_turnaround_days)) ? Number(estimated_turnaround_days) : null,
                breakdown,
                notes: notes ? String(notes).trim() : null,
                has_pdf: hasPdf,
                pdf_file_name: hasPdf ? cleanFileName : null,
                pdf_data_url: safeDataUrl,
              }),
            ]
          );
        } catch (shareErr) {
          console.warn('[guest-pda-invite] Note saving to pda_owner_shares:', shareErr);
        }
      }

      // 7. Mark guest_invites as SUBMITTED
      await pool.query(
        `UPDATE guest_invites
         SET status = 'SUBMITTED',
             submitted_at = NOW(),
             use_count = use_count + 1
         WHERE id = $1;`,
        [invite.id]
      );

      // 8. Asynchronous DataBridge reputation event emission (non-blocking)
      try {
        const realFixtureRef =
          String(
            fixture.reference ||
            fixture.fixture_reference ||
            fixture.expediente_ref ||
            fixture.expediente_id ||
            ''
          ).trim() || `FIX-${fixture.id}`;

        const updated_fields: Record<string, string> = {};
        if (contact_name && String(contact_name).trim()) {
          updated_fields.contact_name = String(contact_name).trim();
        }
        if (contact_phone && String(contact_phone).trim()) {
          updated_fields.contact_phone = String(contact_phone).trim();
        }
        if (port_base && String(port_base).trim()) {
          updated_fields.port_base = String(port_base).trim();
        }
        if (office_address && String(office_address).trim()) {
          updated_fields.office_address = String(office_address).trim();
        }

        const repPayload: any = {
          source_app: 'SEACHARTER',
          event_type: 'PDA_SUBMITTED',
          role: 'AGENT',
          expediente_ref: realFixtureRef,
          company_id: invite.company_id ? Number(invite.company_id) : undefined,
          email: invite.invited_email,
          company_name: sanitizedAgencyName || invite.company_name || undefined,
          allow_profile_update: true,
          metadata: {
            port: portName,
            port_name: portName,
            port_role: portRole,
            total_pda_usd: parsedTotalPda,
            amount: parsedTotalPda,
            has_pdf: hasPdf,
            has_attachment: hasPdf,
            response_hours: responseHours,
            allow_profile_update: true,
            updated_fields,
          },
        };

        if (contact_name && String(contact_name).trim()) {
          repPayload.contact_name = String(contact_name).trim();
        }
        if (contact_phone && String(contact_phone).trim()) {
          repPayload.contact_phone = String(contact_phone).trim();
        }
        if (port_base && String(port_base).trim()) {
          repPayload.port_base = String(port_base).trim();
        }
        if (office_address && String(office_address).trim()) {
          repPayload.office_address = String(office_address).trim();
        }
        if (website && String(website).trim()) {
          repPayload.website = String(website).trim();
        }

        const repRes = await emitReputationEvent(repPayload);

        if (repRes?.synced && (repRes.trust_rating != null || repRes.verification_tier != null)) {
          await pool.query(
            `UPDATE broker_fixtures
             SET timeline_events_json = jsonb_set(
                   jsonb_set(
                     COALESCE(timeline_events_json, '[]'::jsonb),
                     '{-1,databridge_trust_rating}',
                     $1::jsonb,
                     true
                   ),
                   '{-1,databridge_verification_tier}',
                   $2::jsonb,
                   true
                 ),
                 updated_at = NOW()
             WHERE id = $3;`,
            [
              JSON.stringify(repRes.trust_rating ?? null),
              JSON.stringify(repRes.verification_tier ?? null),
              fixture.id,
            ]
          ).catch((upErr) => console.warn('[guest-pda-invite] Note updating databridge ratings in timeline:', upErr));
        }
      } catch (repErr) {
        console.warn('[guest-pda-invite] Non-blocking reputation sync notice:', repErr);
      }

      return Response.json(
        {
          ok: true,
          message: 'Proforma PDA enviada y registrada con éxito.',
          reference: `OFF-${fixture.id}`,
          port: portName,
          port_role: portRole,
          total_pda_usd: parsedTotalPda,
          currency: String(currency || 'USD').toUpperCase().trim(),
          response_hours: responseHours,
          has_pdf: hasPdf,
          pdf_file_name: hasPdf ? cleanFileName : null,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (err: any) {
      console.error('[guest-pda-invite] Error in POST:', err);
      return Response.json(
        { ok: false, error: err.message || 'Error al registrar la cotización de PDA.' },
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  return Response.json(
    { ok: false, error: 'Método no permitido. Utilice GET o POST.' },
    { status: 405, headers: CORS_HEADERS }
  );
};

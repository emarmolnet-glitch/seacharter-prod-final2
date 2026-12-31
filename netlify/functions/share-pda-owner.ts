import type { Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { normalizeLanguageCode, buildSharePdaOwnerEmail } from './_shared/email-templates.js';
import { extractOwnerSession, checkTenantAccess } from './_shared/owner-auth-helper.js';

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

function parseNumOrNull(val: any): number | null {
  if (val == null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function extractBase64Content(dataUrlOrBase64: string): string {
  if (!dataUrlOrBase64) return '';
  const match = dataUrlOrBase64.match(/^data:[^;]+;base64,(.+)$/s);
  return match ? match[1].trim() : dataUrlOrBase64.trim();
}

let tableSchemaEnsured = false;
async function ensurePdaOwnerSharesTable(pool: any) {
  if (tableSchemaEnsured) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS pda_owner_shares (
        id SERIAL PRIMARY KEY,
        fixture_id TEXT NOT NULL,
        pda_source_id TEXT,
        port_role VARCHAR(10) NOT NULL,
        port_name TEXT NOT NULL,
        owner_email TEXT NOT NULL,
        owner_name TEXT,
        visibility_mode VARCHAR(30) NOT NULL DEFAULT 'BLIND_ZERO_LEAK',
        payload_json JSONB NOT NULL,
        shared_by_user_id TEXT,
        email_sent BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_pda_owner_shares_fixture_id ON pda_owner_shares(fixture_id)
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_pda_owner_shares_owner_email ON pda_owner_shares(owner_email)
    `);
    tableSchemaEnsured = true;
  } catch (err) {
    console.warn('[share-pda-owner] Table initialization check:', err);
  }
}

function sanitizeSharedPayload(visibilityMode: string, payload: any): any {
  const isOfficial = String(visibilityMode).toUpperCase() === 'FULL_OFFICIAL';
  const rawBreakdown = payload?.breakdown || {};

  const cleanBreakdown = {
    port_dues_usd: parseNumOrNull(rawBreakdown.port_dues_usd ?? payload.port_dues_usd),
    pilotage_usd: parseNumOrNull(rawBreakdown.pilotage_usd ?? payload.pilotage_usd),
    towage_usd: parseNumOrNull(rawBreakdown.towage_usd ?? payload.towage_usd),
    mooring_usd: parseNumOrNull(rawBreakdown.mooring_usd ?? payload.mooring_usd),
    agency_fee_usd: parseNumOrNull(rawBreakdown.agency_fee_usd ?? payload.agency_fee_usd),
    other_usd: parseNumOrNull(rawBreakdown.other_usd ?? payload.other_usd),
  };

  const clean: any = {
    visibility_mode: isOfficial ? 'FULL_OFFICIAL' : 'BLIND_ZERO_LEAK',
    port_role: String(payload?.port_role || 'POL').toUpperCase().trim(),
    port_name: String(payload?.port_name || payload?.port || '').trim(),
    total_pda_usd: parseNumOrNull(payload?.total_pda_usd ?? payload?.amount) || 0,
    currency: String(payload?.currency || 'USD').toUpperCase().trim(),
    estimated_turnaround_days: parseNumOrNull(payload?.estimated_turnaround_days),
    breakdown: cleanBreakdown,
    notes: payload?.notes ? String(payload.notes).trim() : null,
  };

  if (isOfficial) {
    clean.agency_name = payload?.agency_name ? String(payload.agency_name).trim() : null;
    clean.agency_email = payload?.agency_email ? String(payload.agency_email).trim() : null;
    clean.contact_name = payload?.contact_name ? String(payload.contact_name).trim() : null;
    clean.contact_phone = payload?.contact_phone ? String(payload.contact_phone).trim() : null;
    clean.company_id = payload?.company_id ? String(payload.company_id).trim() : null;
    clean.office_address = payload?.office_address ? String(payload.office_address).trim() : null;
    clean.website = payload?.website ? String(payload.website).trim() : null;
    clean.has_pdf = Boolean(payload?.has_pdf || payload?.pdf_data_url || payload?.fileName || payload?.fileData);
    clean.pdf_file_name = payload?.pdf_file_name || payload?.fileName || (clean.has_pdf ? 'PDA_Oficial.pdf' : null);
    clean.pdf_data_url = payload?.pdf_data_url || payload?.fileData || null;
  }

  return clean;
}

function buildShareSummaryText(params: {
  fixtureRef: string;
  portRole: string;
  portName: string;
  totalUsd: number;
  currency: string;
  turnaroundDays: number | null;
  breakdown: any;
  notes: string | null;
  visibilityMode: string;
  agencyName?: string | null;
}): string {
  const isOfficial = params.visibilityMode === 'FULL_OFFICIAL';
  const lines: string[] = [
    `📋 PROFORMA DE COSTES PORTUARIOS (PDA)`,
    `Expediente: ${params.fixtureRef}`,
    `Escala: ${params.portName} (${params.portRole})`,
    `Total: $${Number(params.totalUsd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${params.currency}`,
  ];

  if (params.turnaroundDays != null && params.turnaroundDays > 0) {
    lines.push(`Estancia estimada: ${params.turnaroundDays} días`);
  }

  lines.push(`\nDesglose de Partidas:`);
  if (params.breakdown?.port_dues_usd != null) lines.push(`- Tasas portuarias: $${Number(params.breakdown.port_dues_usd).toLocaleString('en-US')}`);
  if (params.breakdown?.pilotage_usd != null) lines.push(`- Practicaje: $${Number(params.breakdown.pilotage_usd).toLocaleString('en-US')}`);
  if (params.breakdown?.towage_usd != null) lines.push(`- Remolque: $${Number(params.breakdown.towage_usd).toLocaleString('en-US')}`);
  if (params.breakdown?.mooring_usd != null) lines.push(`- Amarre: $${Number(params.breakdown.mooring_usd).toLocaleString('en-US')}`);
  if (params.breakdown?.agency_fee_usd != null) lines.push(`- Agencia: $${Number(params.breakdown.agency_fee_usd).toLocaleString('en-US')}`);
  if (params.breakdown?.other_usd != null) lines.push(`- Otros: $${Number(params.breakdown.other_usd).toLocaleString('en-US')}`);

  if (params.notes) {
    lines.push(`\nObservaciones: ${params.notes}`);
  }

  if (isOfficial && params.agencyName) {
    lines.push(`\nConsignatario Oficial: ${params.agencyName}`);
  }

  lines.push(`\nModo: ${isOfficial ? 'Oficial Completo' : 'Ciego Zero-Leak (Solo Cifras)'}`);
  lines.push(`Enviado desde SeaCharter Core PRO`);

  return lines.join('\n');
}

function buildHtmlEmail(params: {
  ownerName: string;
  fixtureRef: string;
  portRole: string;
  portName: string;
  totalUsd: number;
  currency: string;
  turnaroundDays: number | null;
  breakdown: any;
  notes: string | null;
  visibilityMode: string;
  agencyName?: string | null;
  agencyEmail?: string | null;
  contactPhone?: string | null;
  hasPdf?: boolean;
}): string {
  const isOfficial = params.visibilityMode === 'FULL_OFFICIAL';
  const totalFormatted = `$${Number(params.totalUsd).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${params.currency}`;

  const rows: { label: string; amount: number | null }[] = [
    { label: 'Tasas Portuarias / Port Dues', amount: params.breakdown?.port_dues_usd },
    { label: 'Practicaje / Pilotage', amount: params.breakdown?.pilotage_usd },
    { label: 'Remolque / Towage', amount: params.breakdown?.towage_usd },
    { label: 'Amarre y Desamarre / Mooring', amount: params.breakdown?.mooring_usd },
    { label: 'Honorarios de Agencia / Agency Fee', amount: params.breakdown?.agency_fee_usd },
    { label: 'Otros Gastos de Escala', amount: params.breakdown?.other_usd },
  ];

  const breakdownRowsHtml = rows
    .filter((r) => r.amount != null && r.amount > 0)
    .map(
      (r) => `
      <tr style="border-bottom: 1px solid #e2e8f0;">
        <td style="padding: 10px 12px; font-size: 13px; color: #334155;">${escapeHtml(r.label)}</td>
        <td style="padding: 10px 12px; font-size: 13px; color: #0f172a; font-weight: bold; text-align: right; font-family: 'Courier New', monospace;">$${Number(r.amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
      </tr>`
    )
    .join('');

  return `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <title>Proforma PDA · ${escapeHtml(params.portName)}</title>
</head>
<body style="margin: 0; padding: 24px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f1f5f9; color: #0f172a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
    <!-- Header Corporativo #0B1F3A -->
    <tr>
      <td style="background-color: #0B1F3A; padding: 24px; text-align: left;">
        <span style="display: inline-block; font-size: 11px; font-weight: 800; color: #38bdf8; text-transform: uppercase; letter-spacing: 0.1em;">SeaCharter Core PRO · Brokerage Desk</span>
        <h1 style="margin: 8px 0 0 0; font-size: 20px; font-weight: 800; color: #ffffff; letter-spacing: -0.02em;">
          Proforma de Costes Portuarios (PDA)
        </h1>
        <p style="margin: 4px 0 0 0; font-size: 12px; color: #94a3b8; font-family: 'Courier New', monospace;">
          Expediente: ${escapeHtml(params.fixtureRef)} · Escala ${escapeHtml(params.portRole)}
        </p>
      </td>
    </tr>

    <!-- Badge de Modo -->
    <tr>
      <td style="padding: 16px 24px 0 24px;">
        <span style="display: inline-block; padding: 4px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; text-transform: uppercase; ${
          isOfficial
            ? 'background-color: #f3e8ff; color: #7e22ce; border: 1px solid #d8b4fe;'
            : 'background-color: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd;'
        }">
          ${isOfficial ? '🛡️ Modo Oficial Completo (Agencia Nominada)' : '🔒 Modo Ciego Zero-Leak (Cifras Operativas)'}
        </span>
      </td>
    </tr>

    <!-- Contenido Principal -->
    <tr>
      <td style="padding: 20px 24px;">
        <p style="margin: 0 0 16px 0; font-size: 14px; line-height: 1.5; color: #334155;">
          Estimado/a <strong>${escapeHtml(params.ownerName || 'Armador')}</strong>,
        </p>
        <p style="margin: 0 0 20px 0; font-size: 13px; line-height: 1.5; color: #475569;">
          Se comparte la estimación proforma de desembolsos portuarios para la escala prevista en <strong>${escapeHtml(params.portName)}</strong> (${escapeHtml(params.portRole)}), con el fin de calibrar los costes de puerto en su calculadora de viaje.
        </p>

        <!-- Tarjeta de Importe Total -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; margin-bottom: 20px;">
          <tr>
            <td style="padding: 16px 20px;">
              <span style="display: block; font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase;">Total Proforma Estimada</span>
              <span style="display: block; font-size: 24px; font-weight: 900; color: #047857; font-family: 'Courier New', monospace; margin-top: 4px;">${totalFormatted}</span>
              ${
                params.turnaroundDays != null && params.turnaroundDays > 0
                  ? `<span style="display: block; font-size: 12px; color: #475569; margin-top: 4px;">Estancia estimada en puerto: <strong>${params.turnaroundDays} días</strong></span>`
                  : ''
              }
            </td>
          </tr>
        </table>

        <!-- Tabla Desglose -->
        <h3 style="margin: 0 0 10px 0; font-size: 13px; font-weight: 800; text-transform: uppercase; color: #1e293b; letter-spacing: 0.05em;">
          Desglose de Partidas Principales
        </h3>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 20px; border: 1px solid #e2e8f0; border-radius: 6px; overflow: hidden;">
          <thead>
            <tr style="background-color: #f1f5f9; border-bottom: 1px solid #cbd5e1;">
              <th style="padding: 8px 12px; font-size: 11px; font-weight: 800; text-transform: uppercase; color: #475569; text-align: left;">Concepto</th>
              <th style="padding: 8px 12px; font-size: 11px; font-weight: 800; text-transform: uppercase; color: #475569; text-align: right;">Importe (USD)</th>
            </tr>
          </thead>
          <tbody>
            ${breakdownRowsHtml || '<tr><td colspan="2" style="padding: 12px; font-size: 12px; color: #64748b; text-align: center;">Tarifa cerrada o desglose global incluido en el total.</td></tr>'}
          </tbody>
        </table>

        ${
          isOfficial && params.agencyName
            ? `
        <!-- Datos de Consignatario Oficial (Solo en FULL_OFFICIAL) -->
        <div style="background-color: #faf5ff; border: 1px solid #e9d5ff; border-radius: 8px; padding: 14px 16px; margin-bottom: 20px;">
          <h4 style="margin: 0 0 8px 0; font-size: 12px; font-weight: 800; color: #6b21a8; text-transform: uppercase;">Consignatario Designado</h4>
          <p style="margin: 0; font-size: 13px; color: #3b0764; font-weight: bold;">${escapeHtml(params.agencyName)}</p>
          ${params.agencyEmail ? `<p style="margin: 4px 0 0 0; font-size: 12px; color: #581c87;">Email: <strong>${escapeHtml(params.agencyEmail)}</strong></p>` : ''}
          ${params.contactPhone ? `<p style="margin: 2px 0 0 0; font-size: 12px; color: #581c87;">Teléfono: <strong>${escapeHtml(params.contactPhone)}</strong></p>` : ''}
          ${params.hasPdf ? `<p style="margin: 6px 0 0 0; font-size: 12px; color: #047857; font-weight: bold;">📎 Proforma oficial adjunta en formato PDF.</p>` : ''}
        </div>`
            : `
        <!-- Blindaje Zero-Leak (en BLIND_ZERO_LEAK) -->
        <div style="background-color: #f8fafc; border-left: 3px solid #0284c7; padding: 10px 14px; margin-bottom: 20px;">
          <p style="margin: 0; font-size: 11px; color: #475569; line-height: 1.4;">
            <strong>Blindaje Zero-Leak Activo:</strong> Los datos de contacto del consignatario y el documento proforma oficial se custodian de forma confidencial. Esta información numérica le permite recalcular su viaje con la máxima exactitud técnica.
          </p>
        </div>`
        }

        ${
          params.notes
            ? `
        <div style="margin-bottom: 20px;">
          <span style="display: block; font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase;">Observaciones Operativas</span>
          <p style="margin: 4px 0 0 0; font-size: 12px; color: #334155; font-style: italic;">
            ${escapeHtml(params.notes)}
          </p>
        </div>`
            : ''
        }
      </td>
    </tr>

    <!-- Footer -->
    <tr>
      <td style="background-color: #f8fafc; padding: 16px 24px; border-top: 1px solid #e2e8f0; text-align: center;">
        <p style="margin: 0; font-size: 11px; color: #94a3b8;">
          SeaCharter Core PRO · Sistema Integral de Fletamentos y Estimación de Viaje
        </p>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
}

export default async (request: Request, context: Context): Promise<Response> => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const pool = getPool();
  await ensurePdaOwnerSharesTable(pool);
  const url = new URL(request.url);

  // Role authorization check: Strictly block CHARTERER from accessing owner PDAs
  const authSession = await extractOwnerSession(request).catch(() => null);
  const headerRole = (request.headers.get('x-role') || '').trim().toUpperCase();
  const effectiveRole = (authSession?.role || headerRole || 'BROKER').toUpperCase();

  if (authSession?.role === 'CHARTERER' || headerRole === 'CHARTERER') {
    return Response.json(
      { ok: false, error: 'Acceso denegado. El rol Fletador (CHARTERER) no tiene acceso a las proformas o PDFs de PDA de los armadores (HTTP 403 Forbidden).' },
      { status: 403, headers: CORS_HEADERS }
    );
  }

  // ---------------------------------------------------------------------------
  // GET /api/share-pda-owner?fixture_id=...&owner_email=...&pol_name=...&pod_name=...
  // ---------------------------------------------------------------------------
  if (request.method === 'GET') {
    const fixtureId = url.searchParams.get('fixture_id');
    const inquiryId = url.searchParams.get('inquiry_id') || url.searchParams.get('inquiryId');
    const ownerEmail = url.searchParams.get('owner_email');
    const polName = url.searchParams.get('pol_name');
    const podName = url.searchParams.get('pod_name');

    if (!fixtureId && !ownerEmail && !inquiryId) {
      return Response.json(
        { ok: false, error: 'Se requiere el parámetro fixture_id, inquiry_id o owner_email.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (inquiryId) {
      const inqRes = await pool.query(`SELECT * FROM cargo_inquiries WHERE id::text = $1 LIMIT 1;`, [inquiryId]);
      if (inqRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Consulta de carga no encontrada.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }
      const inq = inqRes.rows[0];
      if (effectiveRole === 'OWNER') {
        const callerOrgId = (authSession?.organizationId || request.headers.get('x-organization-id') || '').trim();
        const hasAccess = authSession
          ? checkTenantAccess(authSession, String(inq.owner_org_id))
          : Boolean(callerOrgId && String(inq.owner_org_id).toLowerCase() === callerOrgId.toLowerCase());

        if (!hasAccess || !callerOrgId) {
          return Response.json(
            { ok: false, error: 'Acceso denegado. No puede acceder a las PDAs de otro armador (HTTP 403 Forbidden).' },
            { status: 403, headers: CORS_HEADERS }
          );
        }
      }
    }

    try {
      let rows: any[] = [];

      // 1. Si viene fixture_id o inquiry_id, priorizar coincidencia
      if (fixtureId || inquiryId) {
        const queryFix = fixtureId || inquiryId;
        const resFix = await pool.query(
          `SELECT * FROM pda_owner_shares WHERE fixture_id = $1 OR fixture_id = $2 OR fixture_id = ('INQ-' || $2) ORDER BY created_at DESC, id DESC;`,
          [queryFix, inquiryId || fixtureId]
        );
        rows = resFix.rows || [];

        // Integrar también cotizaciones registradas en timeline_events_json de broker_fixtures
        try {
          const bfRes = await pool.query(
            `SELECT timeline_events_json, load_port, discharge_port FROM broker_fixtures WHERE owner_inquiry_id::text = $1 OR id::text = $2;`,
            [inquiryId || '', fixtureId || '']
          );
          for (const bfr of bfRes.rows) {
            let evs = [];
            try {
              evs = Array.isArray(bfr.timeline_events_json) ? bfr.timeline_events_json : JSON.parse(bfr.timeline_events_json || '[]');
            } catch (_) {}
            const pdaEvs = evs.filter((e: any) => e && (e.type === 'PDA_QUOTE_SUBMITTED' || e.event_type === 'PDA_QUOTE_SUBMITTED'));
            for (const pev of pdaEvs) {
              const existingMatch = rows.find((r: any) => r.pda_source_id && String(r.pda_source_id) === String(pev.invite_id || pev.id));
              if (!existingMatch) {
                rows.push({
                  id: pev.id || pev.invite_id || `ev_${pev.submitted_at || Math.random()}`,
                  fixture_id: fixtureId || inquiryId,
                  pda_source_id: pev.invite_id || pev.id,
                  port_role: pev.port_role || 'POL',
                  port_name: pev.port || (pev.port_role === 'POD' ? bfr.discharge_port : bfr.load_port),
                  owner_email: '',
                  owner_name: '',
                  visibility_mode: 'FULL_OFFICIAL',
                  payload_json: {
                    agency_name: pev.agency_name,
                    agency_email: pev.agency_email,
                    total_pda_usd: pev.total_pda_usd || pev.amount,
                    currency: pev.currency || 'USD',
                    breakdown: pev.breakdown || {},
                    notes: pev.notes || '',
                    has_pdf: Boolean(pev.has_pdf || pev.pdf_data_url),
                    pdf_data_url: pev.pdf_data_url,
                    pdf_file_name: pev.pdf_file_name,
                    port_role: pev.port_role || 'POL',
                    port_name: pev.port || (pev.port_role === 'POD' ? bfr.discharge_port : bfr.load_port),
                  },
                  created_at: pev.submitted_at || pev.at || new Date().toISOString(),
                });
              }
            }
          }
        } catch (_) {}
      }

      // 2. Solo usar owner_email como fallback si NO se encontró nada por fixture_id (o si solo viene owner_email)
      if (rows.length === 0 && ownerEmail) {
        let fallbackQuery = `SELECT * FROM pda_owner_shares WHERE owner_email = $1 `;
        const queryParams: any[] = [ownerEmail.toLowerCase().trim()];

        const ports = [polName, podName]
          .map((p) => String(p || '').trim().toLowerCase())
          .filter(Boolean);

        if (ports.length > 0) {
          fallbackQuery += `AND LOWER(port_name) = ANY($2) `;
          queryParams.push(ports);
        }

        fallbackQuery += `ORDER BY created_at DESC, id DESC;`;
        const resEmail = await pool.query(fallbackQuery, queryParams);
        rows = resEmail.rows || [];
      }

      // Server-side enforcement of strict Zero-Leak on output:
      const sanitizedRows = rows.map((r: any) => {
        let rawPayload = r.payload_json;
        if (typeof rawPayload === 'string') {
          try {
            rawPayload = JSON.parse(rawPayload);
          } catch (_) {}
        }
        const cleanPayload = sanitizeSharedPayload(r.visibility_mode, rawPayload);

        return {
          id: r.id,
          fixture_id: r.fixture_id,
          pda_source_id: r.pda_source_id,
          port_role: r.port_role,
          port_name: r.port_name,
          owner_email: r.owner_email,
          owner_name: r.owner_name,
          visibility_mode: r.visibility_mode,
          payload_json: cleanPayload,
          shared_by_user_id: r.shared_by_user_id,
          email_sent: Boolean(r.email_sent),
          created_at: r.created_at,
        };
      });

      return Response.json({ ok: true, shares: sanitizedRows }, { status: 200, headers: CORS_HEADERS });
    } catch (err: any) {
      console.error('[share-pda-owner] GET error:', err);
      return Response.json(
        { ok: false, error: err.message || 'Error al recuperar las PDAs compartidas con el Armador.' },
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  // ---------------------------------------------------------------------------
  // POST /api/share-pda-owner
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

    const lang = normalizeLanguageCode(body.lang || body.language || 'es');
    const inquiryId = body.inquiry_id || body.inquiryId;

    if (inquiryId) {
      const inqRes = await pool.query(`SELECT * FROM cargo_inquiries WHERE id::text = $1 LIMIT 1;`, [String(inquiryId)]);
      if (inqRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Consulta de carga no encontrada.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }
      const inq = inqRes.rows[0];
      if (effectiveRole === 'OWNER') {
        const callerOrgId = (authSession?.organizationId || request.headers.get('x-organization-id') || '').trim();
        const hasAccess = authSession
          ? checkTenantAccess(authSession, String(inq.owner_org_id))
          : Boolean(callerOrgId && String(inq.owner_org_id).toLowerCase() === callerOrgId.toLowerCase());

        if (!hasAccess || !callerOrgId) {
          return Response.json(
            { ok: false, error: 'Acceso denegado. No puede gestionar PDAs de otro armador (HTTP 403 Forbidden).' },
            { status: 403, headers: CORS_HEADERS }
          );
        }
      }
    }
    const {
      fixture_id,
      pda_source_id,
      port_role = 'POL',
      port_name,
      owner_email,
      owner_name,
      visibility_mode = 'BLIND_ZERO_LEAK',
      total_pda_usd,
      currency = 'USD',
      estimated_turnaround_days,
      breakdown,
      notes,
      agency_name,
      agency_email,
      contact_name,
      contact_phone,
      company_id,
      office_address,
      website,
      has_pdf,
      pdf_file_name,
      pdf_data_url,
      shared_by_user_id,
    } = body;

    const effectiveFixtureId = String(fixture_id || inquiryId || '').trim();
    if (!effectiveFixtureId) {
      return Response.json(
        { ok: false, error: 'El identificador del expediente (fixture_id) o consulta (inquiry_id) es obligatorio.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let resolvedOwnerEmail = String(owner_email || body.owner_email || authSession?.email || '').trim().toLowerCase();
    if (!resolvedOwnerEmail && inquiryId) {
      try {
        const orgRes = await pool.query(
          `SELECT o.contact_email, u.email FROM cargo_inquiries ci
           LEFT JOIN organizations o ON o.id = ci.owner_org_id
           LEFT JOIN users u ON u.organization_id = o.id
           WHERE ci.id::text = $1 LIMIT 1;`,
          [String(inquiryId)]
        );
        if (orgRes.rows.length > 0) {
          resolvedOwnerEmail = String(orgRes.rows[0].email || orgRes.rows[0].contact_email || '').trim().toLowerCase();
        }
      } catch (_) {}
    }
    const normalizedOwnerEmail = resolvedOwnerEmail;
    if (!normalizedOwnerEmail || !normalizedOwnerEmail.includes('@')) {
      return Response.json(
        { ok: false, error: 'Se requiere un email válido para el Armador.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    let effectiveBreakdown = breakdown || {};
    let effectiveTotalUsd = parseNumOrNull(total_pda_usd);

    if (has_pdf && pdf_data_url && (body.action === 'PARSE_PDF' || effectiveTotalUsd == null || effectiveTotalUsd <= 0)) {
      try {
        const rawB64 = extractBase64Content(pdf_data_url);
        const buf = Buffer.from(rawB64, 'base64');
        const { PDFParse } = await import('pdf-parse');
        const parser = new PDFParse({ data: new Uint8Array(buf) });
        const textRes = await parser.getText();
        const text = textRes?.text || '';

        const extractAmount = (rx: RegExp): number | null => {
          const m = text.match(rx);
          if (m && m[1]) {
            const clean = m[1].replace(/,/g, '');
            const num = parseFloat(clean);
            return Number.isFinite(num) ? num : null;
          }
          return null;
        };

        const pDues = extractAmount(/(?:port\s*(?:&|and)?\s*harbour\s*dues|harbour\s*dues|tasas?\s*portuarias?)[^\d]*([\d,]+(?:\.\d+)?)/i);
        const pilot = extractAmount(/(?:pilotage|practicaje)[^\d]*([\d,]+(?:\.\d+)?)/i);
        const tow = extractAmount(/(?:towage|remolque)[^\d]*([\d,]+(?:\.\d+)?)/i);
        const moor = extractAmount(/(?:mooring|amarre)[^\d]*([\d,]+(?:\.\d+)?)/i);
        const agency = extractAmount(/(?:agency\s*fee|honorarios?\s*(?:de\s*)?agencia)[^\d]*([\d,]+(?:\.\d+)?)/i);
        const other = extractAmount(/(?:other|marpol|sanitary|varios|otros?)[^\d]*([\d,]+(?:\.\d+)?)/i);
        const tot = extractAmount(/(?:total\s*(?:amount|pda|disbursements?)?|total\s*(?:usd|eur|\$))[^\d]*([\d,]+(?:\.\d+)?)/i);

        effectiveBreakdown = {
          port_dues_usd: pDues ?? effectiveBreakdown.port_dues_usd ?? null,
          pilotage_usd: pilot ?? effectiveBreakdown.pilotage_usd ?? null,
          towage_usd: tow ?? effectiveBreakdown.towage_usd ?? null,
          mooring_usd: moor ?? effectiveBreakdown.mooring_usd ?? null,
          agency_fee_usd: agency ?? effectiveBreakdown.agency_fee_usd ?? null,
          other_usd: other ?? effectiveBreakdown.other_usd ?? null,
        };

        if (tot != null && tot > 0) {
          effectiveTotalUsd = tot;
        }
      } catch (pdfErr) {
        console.warn('[share-pda-owner] PDF parse notice:', pdfErr);
      }
    }

    const parsedTotalUsd = effectiveTotalUsd != null && effectiveTotalUsd > 0 ? effectiveTotalUsd : parseNumOrNull(total_pda_usd);
    if (parsedTotalUsd == null || parsedTotalUsd <= 0) {
      return Response.json(
        { ok: false, error: 'El importe total de la PDA debe ser un número superior a 0.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const normalizedRole = String(port_role || 'POL').toUpperCase().trim();
    if (!['POL', 'POD'].includes(normalizedRole)) {
      return Response.json(
        { ok: false, error: 'El tramo de puerto debe ser "POL" o "POD".' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const normalizedVisibility = String(visibility_mode).toUpperCase().trim() === 'FULL_OFFICIAL'
      ? 'FULL_OFFICIAL'
      : 'BLIND_ZERO_LEAK';

    // 1. Strict Server-Side Sanitization before saving payload_json
    const cleanPayload = sanitizeSharedPayload(normalizedVisibility, {
      port_role: normalizedRole,
      port_name: port_name || normalizedRole,
      total_pda_usd: parsedTotalUsd,
      currency,
      estimated_turnaround_days,
      breakdown: effectiveBreakdown,
      notes,
      agency_name,
      agency_email,
      contact_name,
      contact_phone,
      company_id,
      office_address,
      website,
      has_pdf,
      pdf_file_name,
      pdf_data_url,
    });

    try {
      // 2. Resolve fixture from broker_fixtures (if exists) for reference
      let fixtureRef = `FIX-${fixture_id}`;
      try {
        const fixCheck = await pool.query(
          `SELECT id, reference, fixture_reference, expediente_ref, timeline_events_json FROM broker_fixtures WHERE id::text = $1 LIMIT 1;`,
          [String(fixture_id)]
        );
        if (fixCheck.rows && fixCheck.rows.length > 0) {
          const fRow = fixCheck.rows[0];
          fixtureRef = String(fRow.reference || fRow.fixture_reference || fRow.expediente_ref || `FIX-${fRow.id}`);
        }
      } catch (_) {}

      // 3. Insert record into pda_owner_shares
      const insertRes = await pool.query(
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
          email_sent
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING *;`,
        [
          effectiveFixtureId,
          pda_source_id ? String(pda_source_id) : null,
          normalizedRole,
          String(cleanPayload.port_name || port_name || normalizedRole),
          normalizedOwnerEmail,
          owner_name ? String(owner_name).trim() : null,
          normalizedVisibility,
          JSON.stringify(cleanPayload),
          shared_by_user_id ? String(shared_by_user_id) : null,
          false,
        ]
      );

      const shareRecord = insertRes.rows[0];

      // 4. Update timeline_events_json in broker_fixtures
      try {
        const timelineEvent = {
          type: 'PDA_SHARED_WITH_OWNER',
          at: new Date().toISOString(),
          port_role: normalizedRole,
          port: cleanPayload.port_name,
          owner_email: normalizedOwnerEmail,
          owner_name: owner_name || null,
          visibility_mode: normalizedVisibility,
          total_pda_usd: parsedTotalUsd,
          pda_source_id: pda_source_id || null,
          share_id: shareRecord.id,
        };

        await pool.query(
          `UPDATE broker_fixtures
           SET timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $1::jsonb,
               updated_at = NOW()
           WHERE id::text = $2;`,
          [JSON.stringify([timelineEvent]), String(fixture_id)]
        );
      } catch (timelineErr) {
        console.warn('[share-pda-owner] Note updating timeline_events_json:', timelineErr);
      }

      // 5. Build share summary text (usable for copying and WhatsApp)
      const shareSummaryText = buildShareSummaryText({
        fixtureRef,
        portRole: normalizedRole,
        portName: cleanPayload.port_name,
        totalUsd: parsedTotalUsd,
        currency: cleanPayload.currency,
        turnaroundDays: cleanPayload.estimated_turnaround_days,
        breakdown: cleanPayload.breakdown,
        notes: cleanPayload.notes,
        visibilityMode: normalizedVisibility,
        agencyName: cleanPayload.agency_name,
      });

      // 6. Send Email to Owner via Resend
      const resendApiKey = process.env.RESEND_API_KEY;
      const resendFromEmail = process.env.RESEND_FROM_EMAIL || 'SeaCharter Core PRO <onboarding@resend.dev>';

      let emailSent = false;
      let emailError: string | null = null;

      const emailData = buildSharePdaOwnerEmail({
        ownerName: owner_name || null,
        fixtureRef,
        portRole: normalizedRole,
        portName: cleanPayload.port_name,
        totalUsd: parsedTotalUsd,
        currency: cleanPayload.currency,
        estimatedTurnaroundDays: cleanPayload.estimated_turnaround_days,
        visibilityMode: normalizedVisibility,
        breakdown: cleanPayload.breakdown,
        notes: cleanPayload.notes,
        agencyName: cleanPayload.agency_name,
        agencyEmail: cleanPayload.agency_email,
        contactPhone: cleanPayload.contact_phone,
        hasPdf: cleanPayload.has_pdf,
        lang,
      });

      const emailHtml = emailData.html;
      const emailSubject = emailData.subject;

      const shouldSendEmail = body.action !== 'PARSE_PDF' && body.send_email !== false && body.sendEmail !== false;
      if (resendApiKey && shouldSendEmail) {
        try {
          const resendPayload: any = {
            from: resendFromEmail,
            to: [normalizedOwnerEmail],
            subject: emailSubject,
            html: emailHtml,
          };

          if (normalizedVisibility === 'FULL_OFFICIAL' && cleanPayload.has_pdf && cleanPayload.pdf_data_url) {
            const base64Content = extractBase64Content(cleanPayload.pdf_data_url);
            if (base64Content) {
              resendPayload.attachments = [
                {
                  filename: cleanPayload.pdf_file_name || 'PDA_Oficial.pdf',
                  content: base64Content,
                },
              ];
            }
          }

          const resendRes = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${resendApiKey}`,
            },
            body: JSON.stringify(resendPayload),
          });

          if (resendRes.ok) {
            emailSent = true;
            await pool.query(
              `UPDATE pda_owner_shares SET email_sent = TRUE WHERE id = $1;`,
              [shareRecord.id]
            );
          } else {
            const errData = await resendRes.json().catch(() => ({}));
            emailError = errData.message || `Error HTTP ${resendRes.status} al enviar correo con Resend.`;
            console.warn('[share-pda-owner] Resend error response:', emailError);
          }
        } catch (mailEx: any) {
          emailError = mailEx.message || 'Excepción al conectar con la API de Resend.';
          console.warn('[share-pda-owner] Resend network exception:', mailEx);
        }
      } else {
        emailError = 'RESEND_API_KEY no configurada en variables de entorno.';
      }

      return Response.json(
        {
          ok: true,
          share: {
            id: shareRecord.id,
            fixture_id: shareRecord.fixture_id,
            pda_source_id: shareRecord.pda_source_id,
            port_role: shareRecord.port_role,
            port_name: shareRecord.port_name,
            owner_email: shareRecord.owner_email,
            owner_name: shareRecord.owner_name,
            visibility_mode: shareRecord.visibility_mode,
            payload_json: cleanPayload,
            email_sent: emailSent,
            created_at: shareRecord.created_at,
          },
          email_sent: emailSent,
          email_error: emailError,
          share_summary_text: shareSummaryText,
          wa_url: `https://api.whatsapp.com/send?text=${encodeURIComponent(shareSummaryText)}`,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (dbErr: any) {
      console.error('[share-pda-owner] POST error:', dbErr);
      return Response.json(
        { ok: false, error: dbErr.message || 'Error al registrar el envío de la PDA al Armador.' },
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  return Response.json(
    { ok: false, error: `Método ${request.method} no permitido.` },
    { status: 405, headers: CORS_HEADERS }
  );
};

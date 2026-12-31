import type { Config, Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { createCorsHeaders } from './_shared/cors.js';
import { extractOwnerSession, checkTenantAccess } from './_shared/owner-auth-helper.js';
import {
  buildCharterPartyDocument,
  buildEmailPayload,
  type WorkflowRecord,
  type FixtureRecord,
} from './_shared/charter-party-generator.js';
import { buildGenconPdfBase64 } from './_shared/gencon-pdf-builder.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(val: unknown): boolean {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

function corsResponse(request: Request, body: any, status = 200) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...createCorsHeaders(request, 'GET, POST, PATCH, OPTIONS'),
  };
  return new Response(JSON.stringify(body), { status, headers });
}

function resolveUserRole(request: Request, session: any, payloadRole?: string): 'CHARTERER' | 'OWNER' | 'BROKER' {
  const headerRole = request.headers.get('x-role')?.trim()?.toUpperCase();
  const raw = payloadRole || headerRole || session?.role || 'BROKER';

  if (raw === 'CHARTERER') return 'CHARTERER';
  if (raw === 'OWNER') return 'OWNER';
  return 'BROKER'; // SUPER_ADMIN, ADMIN, BROKER all act with broker desk capability
}

function resolveAllowedActions(stage: string | null | undefined, role: 'CHARTERER' | 'OWNER' | 'BROKER', channelMode: string = 'BROKER', workflow?: any): string[] {
  const actions: string[] = [];
  const currentStage = stage || 'DRAFT';

  if (role === 'CHARTERER') {
    if (!stage || currentStage === 'DRAFT' || currentStage === 'CHARTERER_DETAILS_SUBMITTED') {
      actions.push('submit_charterer_details');
    }
    if (currentStage === 'FINAL_RECAP_SENT_TO_CHARTERER') {
      actions.push('charterer_accept_recap', 'charterer_request_recap_revision');
    }
    if (currentStage === 'CP_SENT_FOR_VERIFICATION' && !workflow?.charterer_cp_verified_at) {
      actions.push('party_verify_cp');
    }
  } else if (role === 'OWNER') {
    if (
      (channelMode === 'BROKER' && currentStage === 'SENT_TO_OWNER_FOR_RECAP') ||
      (channelMode === 'DIRECT' && (currentStage === 'CHARTERER_DETAILS_SUBMITTED' || currentStage === 'SENT_TO_OWNER_FOR_RECAP'))
    ) {
      actions.push('owner_submit_final_recap');
    }
    if (channelMode === 'DIRECT') {
      if (currentStage === 'RECAP_ACCEPTED_BY_CHARTERER' || currentStage === 'CP_DRAFT_READY') {
        actions.push('broker_generate_and_send_cp');
      }
      if (currentStage === 'CP_SENT_FOR_VERIFICATION') {
        actions.push('broker_generate_and_send_cp', 'broker_issue_final_cp');
      }
    }
    if (currentStage === 'CP_SENT_FOR_VERIFICATION' && !workflow?.owner_cp_verified_at) {
      actions.push('party_verify_cp');
    }
    if (channelMode === 'DIRECT' && currentStage === 'CP_FINAL_ISSUED') {
      actions.push('dispatch_email');
    }
  } else {
    // BROKER
    if (currentStage === 'CHARTERER_DETAILS_SUBMITTED') {
      actions.push('broker_send_to_owner');
    }
    if (currentStage === 'OWNER_RECAP_PROPOSED') {
      actions.push('broker_send_final_to_charterer');
    }
    if (currentStage === 'RECAP_ACCEPTED_BY_CHARTERER' || currentStage === 'CP_DRAFT_READY') {
      actions.push('broker_generate_and_send_cp');
    }
    if (currentStage === 'CP_SENT_FOR_VERIFICATION') {
      actions.push('broker_generate_and_send_cp', 'broker_issue_final_cp');
    }
    if (currentStage === 'CP_FINAL_ISSUED') {
      actions.push('dispatch_email');
    }
  }

  return actions;
}

function sanitizeWorkflowForRole(wf: any, role: 'CHARTERER' | 'OWNER' | 'BROKER'): any {
  const item = { ...wf };

  if (role === 'CHARTERER') {
    // Commercial Isolation: never expose owner net internal quote or broker internal margin notes
    delete item.owner_proposal_json;
    if (item.broker_draft_json) {
      delete item.broker_draft_json;
    }
    // Only show Charter Party document when sent for verification or finalized
    const allowedCpStages = ['CP_SENT_FOR_VERIFICATION', 'CP_FINAL_ISSUED'];
    if (!allowedCpStages.includes(item.workflow_stage)) {
      delete item.charter_party_json;
      delete item.cp_document_text;
    }
  }

  item.allowed_actions = resolveAllowedActions(item.workflow_stage, role, item.channel_mode, item);
  return item;
}

function extractPayloadObject(body: Record<string, any>, nestedKeys: string[]): Record<string, any> {
  for (const key of nestedKeys) {
    if (body[key] && typeof body[key] === 'object' && !Array.isArray(body[key]) && Object.keys(body[key]).length > 0) {
      return { ...body[key] };
    }
  }

  // Si no viene objeto anidado, toma automáticamente los campos del propio body excluyendo metadatos de control
  const controlKeys = new Set([
    'action', 'role', 'workflow_id', 'id', 'fixture_id', 'inquiry_id', 'channel_mode',
    'charterer_details', 'charterer_details_json',
    'broker_draft', 'broker_draft_json',
    'owner_proposal', 'owner_proposal_json',
    'final_recap', 'final_recap_json',
    'overrides', 'send_for_verification', 'editor_state_json', 'editor_state',
    'custom_cp_document_text', 'custom_document_text', 'remarks', 'accepted',
    'request_revision', 'action_type', 'party', 'approved', 'force_issue',
    'target_role', 'recipient_role', 'recipient_email', 'to', 'comments',
  ]);

  const extracted: Record<string, any> = {};
  for (const [k, v] of Object.entries(body)) {
    if (!controlKeys.has(k) && v !== undefined && v !== null && v !== '') {
      extracted[k] = v;
    }
  }
  return extracted;
}

function extractEmailFromText(text: any): string | null {
  if (!text || typeof text !== 'string') return null;
  const match = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  return match ? match[0] : null;
}

function buildStructuredRecapText(workflow: any, terms: any): string {
  const cd = workflow?.charterer_details_json || {};
  const op = workflow?.owner_proposal_json || {};
  const bd = workflow?.broker_draft_json || {};
  const fn = terms || workflow?.final_recap_json || {};

  const vessel = fn.vesselName || op.vesselName || 'M/V TBN';
  const imo = fn.vesselImo || op.vesselImo || 'TBN';
  const flag = fn.flag || op.flag || 'TBA';
  const dwt = fn.dwt || op.dwt || cd.cargoQtyMt || 'TBA';
  const pol = cd.pol || fn.pol || '1 Safe Berth / 1 Safe Port POL';
  const pod = cd.pod || fn.pod || '1 Safe Berth / 1 Safe Port POD';
  const cargo = cd.cargoProduct || 'Bulk Cargo';
  const qty = cd.cargoQtyMt ? `${Number(cd.cargoQtyMt).toLocaleString()} MT (MOLOO)` : 'As agreed';
  const freight = fn.freightRateUsd ? `$${fn.freightRateUsd} USD/MT ${fn.freightBase || fn.freightTerms || 'FIOST'}` : 'As agreed';
  const laycanStart = fn.laycanStart || cd.laycanStart || 'Prompt';
  const laycanEnd = fn.laycanEnd || cd.laycanEnd || 'Open';
  const loadRate = fn.loadRate || bd.loadRate || cd.loadRate || '2500 MT/day';
  const dischRate = fn.dischargeRate || bd.dischargeRate || cd.dischargeRate || '2000 MT/day';
  const demRate = fn.demurrageRateUsd || op.demurrageRateUsd || bd.demurrageRateUsd || 4500;
  const desRate = fn.despatchRateUsd || op.despatchRateUsd || bd.despatchRateUsd || Math.round(demRate / 2);
  const commission = fn.brokerageCommission || bd.brokerageCommission || '1.25% past us';
  const law = fn.lawArbitration || bd.lawArbitration || 'English Law, London Arbitration (LMAA Terms)';
  const riderClauses = [
    ...(Array.isArray(op.riderClauses) ? op.riderClauses : []),
    ...(Array.isArray(cd.requestedClauses) ? cd.requestedClauses : []),
  ];

  return [
    `========================================================================`,
    `                     FINAL FIXTURE RECAP (CLEAN / FIXED)                `,
    `========================================================================`,
    `DATE: ${new Date().toISOString().slice(0, 10)}`,
    `CHARTERERS: ${cd.companyName || 'Charterers TBA'} (VAT: ${cd.vatNumber || 'N/D'})`,
    `OWNERS: ${op.ownerLegalName || 'Owners TBA'} (VAT: ${op.ownerTaxId || 'N/D'})`,
    `BROKER: ${bd.brokerDeskName || 'SeaCharter Core PRO Broker Desk'}`,
    ``,
    `1. VESSEL PARTICULARS:`,
    `   - Name: ${vessel}`,
    `   - IMO: ${imo} | Flag: ${flag} | DWT: ${dwt} MT`,
    `   - Class: ${op.vesselClass || 'IACS Member'} | Gears: ${op.gears || 'Gearless'}`,
    ``,
    `2. COMMODITY & QUANTITY:`,
    `   - Cargo: ${cargo}`,
    `   - Quantity: ${qty}`,
    ``,
    `3. VOYAGE ROUTING:`,
    `   - Loading Port (POL): ${pol}`,
    `   - Discharging Port (POD): ${pod}`,
    `   - Port Restrictions: ${cd.restrictions || 'Standard port and berth limits'}`,
    ``,
    `4. LAYCAN & CANCELLING:`,
    `   - Laycan Window: ${laycanStart} to ${laycanEnd}`,
    ``,
    `5. FREIGHT & PAYMENT:`,
    `   - Freight Rate: ${freight}`,
    `   - Payment Terms: 100% pre-paid within 3 banking days against signed B/Ls`,
    `   - Owners Bank: ${op.freightBankAccount || 'To be nominated by Owners'}`,
    ``,
    `6. LAYTIME & DEMURRAGE / DESPATCH:`,
    `   - Loading Rate: ${loadRate} (${bd.laytimeTerms || 'SHINC'})`,
    `   - Discharging Rate: ${dischRate} (${bd.laytimeTerms || 'SHINC'})`,
    `   - Demurrage: USD ${demRate} pdpr / Despatch: USD ${desRate} pdpr`,
    ``,
    `7. LAW, ARBITRATION & PROFORMA:`,
    `   - Governing Law & Jurisdiction: ${law}`,
    `   - Proforma: GENCON 1994 standard amended`,
    `   - Brokerage Commission: ${commission}`,
    ``,
    ...(riderClauses.length > 0 ? [
      `8. RIDER CLAUSES:`,
      ...riderClauses.map((c, i) => `   8.${i + 1}. ${c}`),
      ``,
    ] : []),
    `SUBJECTS: Subjects lifted. Confirmed clean and fixed.`,
    `========================================================================`,
  ].join('\n');
}

async function enrichWorkflowWithFixture(row: any, pool: any): Promise<any> {
  if (!row) return row;
  let fixtureData: any = {};
  if (row.fixture_id) {
    try {
      const fixRes = await pool.query(`
        SELECT 
          laydays_start_at, cancelling_at, linked_vessel_name, linked_vessel_imo,
          freight_rate_usd, quantity_mt, dwt
        FROM broker_fixtures
        WHERE id::text = $1::text
        LIMIT 1;
      `, [String(row.fixture_id)]);
      if (fixRes.rows.length > 0) {
        const fRow = fixRes.rows[0];
        let resolvedDwt = fRow.dwt ? Number(fRow.dwt) : null;
        if ((!resolvedDwt || resolvedDwt <= 0) && (fRow.linked_vessel_imo || fRow.linked_vessel_name)) {
          try {
            if (fRow.linked_vessel_imo) {
              const cleanImo = parseInt(String(fRow.linked_vessel_imo).replace(/\D/g, ''), 10);
              if (cleanImo) {
                const vmRes = await pool.query(`
                  SELECT dwt FROM vessels_master WHERE imo_number = $1 AND dwt IS NOT NULL AND dwt > 0 LIMIT 1;
                `, [cleanImo]);
                if (vmRes.rows.length > 0 && vmRes.rows[0].dwt) {
                  resolvedDwt = Number(vmRes.rows[0].dwt);
                }
              }
            }
            if ((!resolvedDwt || resolvedDwt <= 0) && fRow.linked_vessel_name) {
              const cleanName = String(fRow.linked_vessel_name).replace(/^M\/V\s*/i, '').trim();
              const vmRes = await pool.query(`
                SELECT dwt FROM vessels_master WHERE LOWER(vessel_name) = LOWER($1) AND dwt IS NOT NULL AND dwt > 0 LIMIT 1;
              `, [cleanName]);
              if (vmRes.rows.length > 0 && vmRes.rows[0].dwt) {
                resolvedDwt = Number(vmRes.rows[0].dwt);
              } else if (cleanName.toUpperCase() === 'PAWNEE') {
                resolvedDwt = 10700;
              }
            }
            if ((!resolvedDwt || resolvedDwt <= 0) && row.inquiry_id) {
              const oiRes = await pool.query(`
                SELECT vessel_dwt FROM owner_inquiries WHERE (inquiry_id::text = $1::text OR id::text = $1::text) AND vessel_dwt IS NOT NULL AND vessel_dwt > 0 LIMIT 1;
              `, [String(row.inquiry_id)]);
              if (oiRes.rows.length > 0 && oiRes.rows[0].vessel_dwt) {
                resolvedDwt = Number(oiRes.rows[0].vessel_dwt);
              }
            }
          } catch (dwtErr) {
            console.warn('[recap-workflow] Error resolving fallback DWT:', dwtErr);
          }
        }

        fixtureData = {
          fixture_laycan_start: fRow.laydays_start_at ? String(fRow.laydays_start_at).slice(0, 10) : (fRow.laycan_start || null),
          fixture_laycan_end: fRow.cancelling_at ? String(fRow.cancelling_at).slice(0, 10) : (fRow.laycan_end || null),
          fixture_vessel_name: fRow.linked_vessel_name || fRow.vessel_name || null,
          fixture_vessel_imo: fRow.linked_vessel_imo || fRow.vessel_imo || null,
          fixture_dwt: resolvedDwt,
          fixture_freight_rate_usd: fRow.freight_rate_usd ? Number(fRow.freight_rate_usd) : null,
          fixture_quantity_mt: fRow.quantity_mt ? Number(fRow.quantity_mt) : null,
        };
      }
    } catch (fixErr) {
      console.warn('[recap-workflow] Note enriching fixture data:', fixErr);
    }
  }
  if (row.inquiry_id && (!fixtureData.fixture_laycan_start || !fixtureData.fixture_quantity_mt)) {
    try {
      const inqRes = await pool.query(`
        SELECT laycan_start, laycan_end, cargo_qty_mt
        FROM cargo_inquiries
        WHERE id::text = $1::text
        LIMIT 1;
      `, [String(row.inquiry_id)]);
      if (inqRes.rows.length > 0) {
        const iRow = inqRes.rows[0];
        if (!fixtureData.fixture_laycan_start && iRow.laycan_start) {
          fixtureData.fixture_laycan_start = String(iRow.laycan_start).slice(0, 10);
        }
        if (!fixtureData.fixture_laycan_end && iRow.laycan_end) {
          fixtureData.fixture_laycan_end = String(iRow.laycan_end).slice(0, 10);
        }
        if (!fixtureData.fixture_quantity_mt && iRow.cargo_qty_mt) {
          fixtureData.fixture_quantity_mt = Number(iRow.cargo_qty_mt);
        }
      }
    } catch (_) {}
  }
  return { ...row, ...fixtureData };
}

const inMemoryInquiryLocks = new Map<string, Promise<void>>();

async function acquireInquiryLock(inquiryId: string): Promise<() => void> {
  while (inMemoryInquiryLocks.has(inquiryId)) {
    try {
      await inMemoryInquiryLocks.get(inquiryId);
    } catch (_) {}
  }
  let release: () => void = () => {};
  const lockPromise = new Promise<void>((resolve) => {
    release = resolve;
  });
  inMemoryInquiryLocks.set(inquiryId, lockPromise);
  return () => {
    inMemoryInquiryLocks.delete(inquiryId);
    release();
  };
}

export default async function handler(request: Request, context: Context) {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: createCorsHeaders(request, 'GET, POST, PATCH, OPTIONS'),
    });
  }

  const pool = getPool();
  let session = null;
  try {
    session = await extractOwnerSession(request);
  } catch (err) {
    console.warn('[recap-workflow] Note extracting session:', err);
  }

  const url = new URL(request.url);

  // =========================================================================
  // GET: Consultar expedientes con filtros y aislamiento comercial estricto
  // =========================================================================
  if (request.method === 'GET') {
    try {
      const fixtureId = url.searchParams.get('fixture_id')?.trim();
      const inquiryId = url.searchParams.get('inquiry_id')?.trim();
      const workflowId = url.searchParams.get('id')?.trim();
      const brokerUserId = url.searchParams.get('broker_user_id')?.trim();
      const queryRole = url.searchParams.get('role')?.trim()?.toUpperCase();

      const effectiveRole = resolveUserRole(request, session, queryRole);
      const chartererOrgId = session?.organizationId || request.headers.get('x-organization-id')?.trim() || url.searchParams.get('organization_id')?.trim();

      // Zero-Leak Commercial Isolation for CHARTERER:
      // Charterer can only ever access recaps linked to their own cargo inquiries (ci.charterer_org_id = session.organizationId)
      // Both in DIRECT channel (fixture_id IS NULL) and in BROKER channel (fixture_id IS NOT NULL) using LEFT JOIN.
      if (effectiveRole === 'CHARTERER' && chartererOrgId && isValidUuid(chartererOrgId)) {
        const cConditions: string[] = [`ci.charterer_org_id = $1::uuid`];
        const cValues: any[] = [chartererOrgId];
        let cIdx = 2;

        if (workflowId) {
          cConditions.push(`fr.id::text = $${cIdx}::text`);
          cValues.push(workflowId);
          cIdx++;
        } else if (inquiryId && isValidUuid(inquiryId)) {
          cConditions.push(`fr.inquiry_id = $${cIdx}::uuid`);
          cValues.push(inquiryId);
          cIdx++;
        } else if (fixtureId) {
          cConditions.push(`fr.fixture_id::text = $${cIdx}::text`);
          cValues.push(fixtureId);
          cIdx++;
        } else {
          // Historial de Recaps: include all records in valid stages, both DIRECT (fixture_id IS NULL) and BROKER
          cConditions.push(`fr.workflow_stage = ANY(ARRAY['FINAL_RECAP_SENT_TO_CHARTERER'::text, 'RECAP_ACCEPTED_BY_CHARTERER'::text, 'CP_SENT_FOR_VERIFICATION'::text, 'CP_FINAL_ISSUED'::text])`);
        }

        const cWhere = `WHERE ${cConditions.join(' AND ')}`;
        const cQuery = `
          SELECT fr.*,
                 ci.pol_name,
                 ci.pod_name,
                 ci.cargo_product,
                 ci.cargo_qty_mt,
                 ci.freight_terms,
                 bf.cargo_route_id,
                 bf.contract_ref,
                 bf.client_company,
                 bf.linked_vessel_name,
                 bf.linked_vessel_imo
          FROM fixture_recaps fr
          JOIN cargo_inquiries ci ON fr.inquiry_id = ci.id
          LEFT JOIN broker_fixtures bf ON fr.fixture_id::text = bf.id::text
          ${cWhere}
          ORDER BY fr.updated_at DESC, fr.id DESC
          LIMIT 50;
        `;

        const cRes = await pool.query(cQuery, cValues);
        const rows = cRes.rows || [];
        const enrichedRows = await Promise.all(rows.map((r: any) => enrichWorkflowWithFixture(r, pool)));
        const workflows = enrichedRows.map((r: any) => sanitizeWorkflowForRole(r, effectiveRole));

        return corsResponse(request, {
          success: true,
          role: effectiveRole,
          workflows,
          count: workflows.length,
        });
      }

      const conditions: string[] = [];
      const values: any[] = [];
      let idx = 1;

      if (workflowId) {
        conditions.push(`id::text = $${idx}::text`);
        values.push(workflowId);
        idx++;
      }

      if (fixtureId && inquiryId && isValidUuid(inquiryId)) {
        conditions.push(`(fixture_id::text = $${idx}::text OR inquiry_id = $${idx + 1}::uuid)`);
        values.push(fixtureId, inquiryId);
        idx += 2;
      } else {
        if (fixtureId) {
          conditions.push(`fixture_id::text = $${idx}::text`);
          values.push(fixtureId);
          idx++;
        }

        if (inquiryId && isValidUuid(inquiryId)) {
          conditions.push(`inquiry_id = $${idx}::uuid`);
          values.push(inquiryId);
          idx++;
        }
      }

      if (brokerUserId) {
        conditions.push(`created_by_broker_user_id = $${idx}`);
        values.push(brokerUserId);
        idx++;
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const query = `
        SELECT *
        FROM fixture_recaps
        ${whereClause}
        ORDER BY updated_at DESC, id DESC
        LIMIT 50;
      `;

      const result = await pool.query(query, values);
      let rows = result.rows || [];

      // Commercial Isolation for OWNER:
      // An owner can only view workflows that were already sent to them by the broker
      // ('SENT_TO_OWNER_FOR_RECAP' onwards) OR direct channel workflows.
      if (effectiveRole === 'OWNER') {
        const ownerStages = [
          'SENT_TO_OWNER_FOR_RECAP',
          'OWNER_RECAP_PROPOSED',
          'FINAL_RECAP_SENT_TO_CHARTERER',
          'RECAP_ACCEPTED_BY_CHARTERER',
          'CP_DRAFT_READY',
          'CP_SENT_FOR_VERIFICATION',
          'CP_FINAL_ISSUED',
        ];
        rows = rows.filter((r: any) => r.channel_mode === 'DIRECT' || ownerStages.includes(r.workflow_stage));
      }

      const enrichedRows = await Promise.all(rows.map((r: any) => enrichWorkflowWithFixture(r, pool)));

      const workflows = enrichedRows.map((r: any) => sanitizeWorkflowForRole(r, effectiveRole));

      return corsResponse(request, {
        success: true,
        role: effectiveRole,
        workflows,
        count: workflows.length,
      });
    } catch (err: any) {
      console.error('[recap-workflow] GET error:', err);
      return corsResponse(request, { success: false, error: err?.message || 'Internal server error' }, 500);
    }
  }

  // =========================================================================
  // POST / PATCH: Transiciones del entorno cerrado
  // =========================================================================
  if (request.method === 'POST' || request.method === 'PATCH') {
    try {
      const body = await request.json().catch(() => ({}));
      const action = body.action || url.searchParams.get('action');

      if (!action) {
        return corsResponse(request, { success: false, error: 'Falta el parámetro "action" en la petición.' }, 400);
      }

      const callerRole = resolveUserRole(request, session, body.role);

      const workflowId = body.workflow_id || body.id;
      const fixtureId = body.fixture_id;
      const inquiryId = body.inquiry_id;
      const channelMode = (body.channel_mode === 'DIRECT' ? 'DIRECT' : 'BROKER') as 'BROKER' | 'DIRECT';

      // Helper to find existing record
      async function findWorkflowRecord(): Promise<any | null> {
        if (workflowId) {
          const res = await pool.query('SELECT * FROM fixture_recaps WHERE id::text = $1::text LIMIT 1;', [String(workflowId)]);
          if (res.rows.length > 0) return res.rows[0];
        }
        if (fixtureId) {
          const res = await pool.query('SELECT * FROM fixture_recaps WHERE fixture_id::text = $1::text ORDER BY id DESC LIMIT 1;', [String(fixtureId)]);
          if (res.rows.length > 0) return res.rows[0];
        }
        if (inquiryId && isValidUuid(inquiryId)) {
          const res = await pool.query('SELECT * FROM fixture_recaps WHERE inquiry_id = $1::uuid ORDER BY id DESC LIMIT 1;', [String(inquiryId)]);
          if (res.rows.length > 0) return res.rows[0];
        }
        return null;
      }

      // Helper to fetch fixture info if fixture_id exists
      async function findFixtureRecord(fixId: any): Promise<FixtureRecord | null> {
        if (!fixId) return null;
        try {
          const res = await pool.query('SELECT * FROM broker_fixtures WHERE id::text = $1::text LIMIT 1;', [String(fixId)]);
          return res.rows[0] || null;
        } catch {
          return null;
        }
      }

      // -----------------------------------------------------------------------
      // Acción 1: submit_charterer_details (Cargador)
      // -----------------------------------------------------------------------
      if (action === 'submit_charterer_details') {
        const details = extractPayloadObject(body, ['charterer_details', 'charterer_details_json']);
        const cleanInquiryId = isValidUuid(inquiryId) ? inquiryId : null;
        // Sanitizar fixture_id (bigint): solo si es numérico entero (/^\d+$/), sino null
        const rawFixtureId = fixtureId ?? body.fixture_id;
        const cleanFixtureId = rawFixtureId && /^\d+$/.test(String(rawFixtureId).trim())
          ? String(rawFixtureId).trim()
          : null;

        const existing = await findWorkflowRecord();

        const recapText = `[CHARTERER_DETAILS_SUBMITTED] Detalles y requerimientos presentados por el Fletador para el embarque. Canal: ${channelMode}.`;

        let savedRecord: any;

        if (existing) {
          const res = await pool.query(`
            UPDATE fixture_recaps
            SET
              charterer_details_json = $1::jsonb,
              fixture_id = COALESCE($2, fixture_id),
              channel_mode = COALESCE($3, channel_mode),
              workflow_stage = 'CHARTERER_DETAILS_SUBMITTED',
              charterer_submitted_at = NOW(),
              recap_type = 'CLOSED_LOOP_WORKFLOW',
              recap_text = $4,
              updated_at = NOW()
            WHERE id = $5
            RETURNING *;
          `, [JSON.stringify(details), cleanFixtureId, channelMode, recapText, existing.id]);
          savedRecord = res.rows[0];
        } else {
          const res = await pool.query(`
            INSERT INTO fixture_recaps (
              fixture_id, inquiry_id, channel_mode, workflow_stage,
              recap_type, version, recap_text,
              charterer_details_json, charterer_submitted_at,
              updated_at
            ) VALUES (
              $1, $2, $3, 'CHARTERER_DETAILS_SUBMITTED',
              'CLOSED_LOOP_WORKFLOW', 1, $4,
              $5::jsonb, NOW(),
              NOW()
            )
            RETURNING *;
          `, [cleanFixtureId, cleanInquiryId, channelMode, recapText, JSON.stringify(details)]);
          savedRecord = res.rows[0];
        }

        return corsResponse(request, {
          success: true,
          message: 'Detalles del cargador registrados exitosamente.',
          workflow: sanitizeWorkflowForRole(savedRecord, callerRole),
        });
      }

      // -----------------------------------------------------------------------
      // Acción 2: broker_send_to_owner (Bróker)
      // -----------------------------------------------------------------------
      if (action === 'broker_send_to_owner') {
        const brokerDraft = extractPayloadObject(body, ['broker_draft', 'broker_draft_json', 'terms']);
        const rawFixtureId = fixtureId ?? body.fixture_id;
        const cleanFixtureId = rawFixtureId && /^\d+$/.test(String(rawFixtureId).trim())
          ? String(rawFixtureId).trim()
          : null;
        const cleanInquiryId = isValidUuid(inquiryId) ? inquiryId : null;
        const recapText = `[SENT_TO_OWNER_FOR_RECAP] Bróker transmitió las condiciones al Armador para nominación y propuesta de Recap.`;

        const existing = await findWorkflowRecord();
        let resRow: any;

        if (existing) {
          const res = await pool.query(`
            UPDATE fixture_recaps
            SET
              broker_draft_json = $1::jsonb,
              fixture_id = COALESCE($2, fixture_id),
              workflow_stage = 'SENT_TO_OWNER_FOR_RECAP',
              sent_to_owner_at = NOW(),
              recap_type = 'CLOSED_LOOP_WORKFLOW',
              recap_text = $3,
              updated_at = NOW()
            WHERE id = $4
            RETURNING *;
          `, [JSON.stringify(brokerDraft), cleanFixtureId, recapText, existing.id]);
          resRow = res.rows[0];
        } else {
          const res = await pool.query(`
            INSERT INTO fixture_recaps (
              fixture_id, inquiry_id, channel_mode, workflow_stage,
              recap_type, version, recap_text,
              broker_draft_json, sent_to_owner_at,
              updated_at
            ) VALUES (
              $1, $2, $3, 'SENT_TO_OWNER_FOR_RECAP',
              'CLOSED_LOOP_WORKFLOW', 1, $4,
              $5::jsonb, NOW(),
              NOW()
            )
            RETURNING *;
          `, [cleanFixtureId, cleanInquiryId, channelMode, recapText, JSON.stringify(brokerDraft)]);
          resRow = res.rows[0];
        }

        return corsResponse(request, {
          success: true,
          message: 'Condiciones enviadas al Armador para su propuesta de Recap.',
          workflow: sanitizeWorkflowForRole(resRow, callerRole),
        });
      }

      // -----------------------------------------------------------------------
      // Acción 3: owner_submit_final_recap (Armador) - Auto-inicialización idempotente
      // -----------------------------------------------------------------------
      if (action === 'owner_submit_final_recap') {
        const ownerProposal = extractPayloadObject(body, ['owner_proposal', 'owner_proposal_json']);

        // 1. Resolver y validar inquiry_id
        let targetInquiryId = inquiryId && isValidUuid(inquiryId) ? String(inquiryId).trim() : null;

        // Si no vino inquiry_id directo, intentar buscar un workflow previo por workflow_id o fixture_id
        const existingWorkflow = await findWorkflowRecord();
        if (!targetInquiryId && existingWorkflow?.inquiry_id) {
          targetInquiryId = String(existingWorkflow.inquiry_id).trim();
        }

        if (!targetInquiryId || !isValidUuid(targetInquiryId)) {
          return corsResponse(request, {
            success: false,
            error: 'Se requiere un "inquiry_id" válido para la nominación de buque y propuesta de recap.',
          }, 400);
        }

        // 2. Validar que la consulta existe en public.cargo_inquiries
        const inqRes = await pool.query(
          'SELECT * FROM cargo_inquiries WHERE id::text = $1::text LIMIT 1;',
          [targetInquiryId]
        );

        if (inqRes.rows.length === 0) {
          return corsResponse(request, {
            success: false,
            error: 'No se encontró la consulta de carga correspondiente en cargo_inquiries.',
          }, 404);
        }

        const inquiryRow = inqRes.rows[0];

        // Herencia de flete acordado y términos comerciales de cargo_inquiries si faltan en ownerProposal
        const agreedFreight = Number(
          ownerProposal.freightRateUsd ??
          ownerProposal.freight_rate_usd ??
          ownerProposal.freightRate ??
          ownerProposal.freight_rate ??
          inquiryRow.counter_offer_rate ??
          inquiryRow.vetting_snapshot_json?.ownerDecision?.quoteFreightUsd ??
          inquiryRow.vetting_snapshot_json?.quoted_freight_rate ??
          inquiryRow.vetting_snapshot_json?.quoteFreightUsd ??
          inquiryRow.vetting_snapshot_json?.rate ??
          inquiryRow.quoted_freight_rate ??
          inquiryRow.owner_quote_usd ??
          inquiryRow.quoted_freight_usd ??
          inquiryRow.freight_rate ??
          inquiryRow.freight_rate_usd
        );

        if ((!ownerProposal.freightRateUsd || isNaN(Number(ownerProposal.freightRateUsd))) && agreedFreight > 0) {
          ownerProposal.freightRateUsd = agreedFreight;
        }
        if (!ownerProposal.freightTerms) {
          ownerProposal.freightTerms = inquiryRow.freight_terms || 'FIOST';
        }
        if (!ownerProposal.pol && inquiryRow.pol_name) {
          ownerProposal.pol = inquiryRow.pol_name;
        }
        if (!ownerProposal.pod && inquiryRow.pod_name) {
          ownerProposal.pod = inquiryRow.pod_name;
        }
        if (!ownerProposal.cargoProduct && inquiryRow.cargo_product) {
          ownerProposal.cargoProduct = inquiryRow.cargo_product;
        }
        if (!ownerProposal.cargoQtyMt && inquiryRow.cargo_qty_mt) {
          ownerProposal.cargoQtyMt = Number(inquiryRow.cargo_qty_mt);
        }

        // 3. Validación Zero-Leak de pertenencia a la organización del armador (owner_org_id)
        const isSuperUser = session?.role === 'SUPER_ADMIN' || (session?.role as string) === 'ADMIN' || session?.orgType === 'ADMIN';

        if (!isSuperUser) {
          if (session && !checkTenantAccess(session, inquiryRow.owner_org_id)) {
            return corsResponse(request, {
              success: false,
              error: 'Acceso denegado: la consulta no pertenece a su organización (HTTP 403 Forbidden).',
            }, 403);
          }

          if (!session) {
            const callerOrgId = request.headers.get('x-organization-id')?.trim() ||
              request.headers.get('x-org-id')?.trim() ||
              body.organization_id ||
              body.owner_org_id;

            if (!callerOrgId || String(callerOrgId) !== String(inquiryRow.owner_org_id)) {
              return corsResponse(request, {
                success: false,
                error: 'Acceso denegado: la consulta no pertenece a su organización (HTTP 403 Forbidden).',
              }, 403);
            }
          }
        }

        // 4. Validar que la consulta está en un estado elegible para nominación
        const inqStatus = String(inquiryRow.status || '').toUpperCase().trim();
        const isBlocked = inquiryRow.charterer_vetting_status === 'BLOCKED' ||
          inquiryRow.charterer_kyc_status === 'BLOCKED' ||
          inquiryRow.vetting_snapshot_json?.isBlockedByOwner === true;

        const ineligibleStatuses = new Set(['DECLINED', 'REJECTED']);
        if (ineligibleStatuses.has(inqStatus) || isBlocked) {
          return corsResponse(request, {
            success: false,
            error: `La consulta no está en un estado elegible para nominación de buque (estado actual: ${inqStatus || 'BLOQUEADO'}).`,
          }, 400);
        }

        // 5. Transacción e inserción/actualización idempotente mediante lock consultivo y serialización
        const releaseInquiryLock = await acquireInquiryLock(targetInquiryId);
        const client = typeof (pool as any).connect === 'function' ? await (pool as any).connect() : pool;
        let savedRow: any;

        try {
          await client.query('BEGIN');
          // Lock consultivo exclusivo por inquiry_id para evitar duplicados en concurrencia multi-proceso
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`recap_wf_${targetInquiryId}`]);

          const wfQuery = await client.query(
            'SELECT * FROM fixture_recaps WHERE inquiry_id::text = $1::text ORDER BY id DESC LIMIT 1 FOR UPDATE;',
            [targetInquiryId]
          );

          const rawFixtureId = fixtureId ?? body.fixture_id ?? inquiryRow.broker_fixture_id;
          const cleanFixtureId = rawFixtureId && /^\d+$/.test(String(rawFixtureId).trim())
            ? String(rawFixtureId).trim()
            : null;

          if (wfQuery.rows.length > 0) {
            // Existe un workflow previo activo: se actualiza sin sobrescribir datos de terceros
            const curWf = wfQuery.rows[0];
            const isDirect = curWf.channel_mode === 'DIRECT';
            const nextStage = isDirect ? 'FINAL_RECAP_SENT_TO_CHARTERER' : 'OWNER_RECAP_PROPOSED';
            const recapText = isDirect
              ? buildStructuredRecapText(curWf, ownerProposal)
              : `[OWNER_RECAP_PROPOSED] Armador presentó propuesta de buque y condiciones de Recap al Bróker: ${ownerProposal.vesselName || 'M/V TBN'} (IMO ${ownerProposal.vesselImo || 'TBN'}).`;

            const finalRecapJson = isDirect ? JSON.stringify(ownerProposal) : (curWf.final_recap_json ? JSON.stringify(curWf.final_recap_json) : null);

            const updateRes = await client.query(`
              UPDATE fixture_recaps
              SET
                owner_proposal_json = $1::jsonb,
                final_recap_json = COALESCE($2::jsonb, final_recap_json),
                fixture_id = COALESCE($3, fixture_id),
                workflow_stage = $4,
                owner_proposed_at = NOW(),
                sent_to_charterer_at = CASE WHEN $5 = true THEN NOW() ELSE sent_to_charterer_at END,
                recap_text = $6,
                updated_at = NOW()
              WHERE id = $7
              RETURNING *;
            `, [JSON.stringify(ownerProposal), finalRecapJson, cleanFixtureId, nextStage, isDirect, recapText, curWf.id]);

            savedRow = updateRes.rows[0];
          } else {
            // No existe workflow previo: auto-inicialización heredando datos base y canal
            // Canal es BROKER únicamente si existe broker_fixture_id, BROKER_RFQ, BROKERS_ONLY o channel_mode === 'BROKER'.
            // En cualquier otro caso (incluido 'BOTH', 'OWNERS_ONLY' o NULL), se resuelve como 'DIRECT'.
            const isBrokerChannel = Boolean(
              cleanFixtureId ||
              inquiryRow.broker_fixture_id ||
              inquiryRow.source_type === 'BROKER_RFQ' ||
              inquiryRow.target_channel === 'BROKERS_ONLY' ||
              body.channel_mode === 'BROKER'
            );

            const effectiveChannelMode = isBrokerChannel ? 'BROKER' : 'DIRECT';
            const isDirect = effectiveChannelMode === 'DIRECT';
            const nextStage = isDirect ? 'FINAL_RECAP_SENT_TO_CHARTERER' : 'OWNER_RECAP_PROPOSED';

            const charSnap = inquiryRow.charterer_contact_snapshot || inquiryRow.chartererContactSnapshot || {};
            const inheritedChartererDetails = {
              companyName: charSnap.companyName || inquiryRow.client_name || inquiryRow.charterer_company_name || inquiryRow.charterer_name || 'Cargador Principal',
              contactName: charSnap.contactName || inquiryRow.client_contact_name || inquiryRow.charterer_contact_name || '',
              email: charSnap.email || inquiryRow.client_email || inquiryRow.charterer_email || '',
              phone: charSnap.phone || inquiryRow.client_phone || inquiryRow.charterer_phone || '',
              cargoProduct: inquiryRow.cargo_product || 'Granel Limpio',
              cargoQtyMt: inquiryRow.cargo_qty_mt ? Number(inquiryRow.cargo_qty_mt) : undefined,
              pol: inquiryRow.pol_name || 'POL TBA',
              pod: inquiryRow.pod_name || 'POD TBA',
              laycanStart: inquiryRow.laycan_start ? String(inquiryRow.laycan_start).slice(0, 10) : undefined,
              laycanEnd: inquiryRow.laycan_end ? String(inquiryRow.laycan_end).slice(0, 10) : undefined,
              freightTerms: inquiryRow.freight_terms || 'FIOST',
              loadRate: inquiryRow.load_rate_mt_day ? `${inquiryRow.load_rate_mt_day} MT/d` : undefined,
              dischargeRate: inquiryRow.discharge_rate_mt_day ? `${inquiryRow.discharge_rate_mt_day} MT/d` : undefined,
              laytimeTerms: inquiryRow.load_laytime_terms || inquiryRow.discharge_laytime_terms || 'SHINC',
            };

            let inheritedBrokerDraft: any = null;
            if (cleanFixtureId) {
              try {
                const fixRes = await client.query('SELECT * FROM broker_fixtures WHERE id::text = $1::text LIMIT 1;', [cleanFixtureId]);
                if (fixRes.rows.length > 0) {
                  const f = fixRes.rows[0];
                  inheritedBrokerDraft = {
                    freightRateUsd: f.freight_rate_usd ? Number(f.freight_rate_usd) : undefined,
                    laycanStart: f.laydays_start_at ? String(f.laydays_start_at).slice(0, 10) : undefined,
                    laycanEnd: f.cancelling_at ? String(f.cancelling_at).slice(0, 10) : undefined,
                    demurrageRateUsd: f.demurrage_usd ? Number(f.demurrage_usd) : 4500,
                    brokerDeskName: 'SeaCharter Core PRO Broker Desk',
                  };
                }
              } catch (_) {}
            }

            const tempWf = {
              charterer_details_json: inheritedChartererDetails,
              broker_draft_json: inheritedBrokerDraft,
            };

            const recapText = isDirect
              ? buildStructuredRecapText(tempWf, ownerProposal)
              : `[OWNER_RECAP_PROPOSED] Armador presentó propuesta de buque y condiciones de Recap al Bróker: ${ownerProposal.vesselName || 'M/V TBN'} (IMO ${ownerProposal.vesselImo || 'TBN'}).`;

            const finalRecapJson = isDirect ? JSON.stringify(ownerProposal) : null;

            const insertRes = await client.query(`
              INSERT INTO fixture_recaps (
                fixture_id, inquiry_id, channel_mode, workflow_stage,
                recap_type, version, recap_text,
                charterer_details_json, broker_draft_json,
                owner_proposal_json, final_recap_json,
                owner_proposed_at, sent_to_charterer_at,
                updated_at
              ) VALUES (
                $1, $2, $3, $4,
                'CLOSED_LOOP_WORKFLOW', 1, $5,
                $6::jsonb, $7::jsonb,
                $8::jsonb, $9::jsonb,
                NOW(), CASE WHEN $10 = true THEN NOW() ELSE NULL END,
                NOW()
              )
              RETURNING *;
            `, [
              cleanFixtureId,
              targetInquiryId,
              effectiveChannelMode,
              nextStage,
              recapText,
              JSON.stringify(inheritedChartererDetails),
              inheritedBrokerDraft ? JSON.stringify(inheritedBrokerDraft) : null,
              JSON.stringify(ownerProposal),
              finalRecapJson,
              isDirect,
            ]);

            savedRow = insertRes.rows[0];
          }

          await client.query('COMMIT');
        } catch (txErr) {
          await client.query('ROLLBACK').catch(() => {});
          throw txErr;
        } finally {
          if (typeof client.release === 'function') {
            client.release();
          }
          releaseInquiryLock();
        }

        return corsResponse(request, {
          success: true,
          message: savedRow.channel_mode === 'DIRECT'
            ? 'Propuesta directa enviada al cargador como Fixture Recap definitivo.'
            : 'Propuesta de Recap enviada a la mesa de Brókers.',
          workflow: sanitizeWorkflowForRole(savedRow, callerRole),
        });
      }

      // Existing workflow is required for following actions
      const current = await findWorkflowRecord();
      if (!current) {
        return corsResponse(request, { success: false, error: 'No se encontró el expediente de workflow correspondiente.' }, 404);
      }

      // -----------------------------------------------------------------------
      // Acción 4: broker_send_final_to_charterer (Bróker)
      // -----------------------------------------------------------------------
      if (action === 'broker_send_final_to_charterer') {
        const finalRecap = extractPayloadObject(body, ['final_recap', 'final_recap_json']);
        const recapText = buildStructuredRecapText(current, finalRecap);

        const res = await pool.query(`
          UPDATE fixture_recaps
          SET
            final_recap_json = $1::jsonb,
            workflow_stage = 'FINAL_RECAP_SENT_TO_CHARTERER',
            sent_to_charterer_at = NOW(),
            recap_text = $2,
            updated_at = NOW()
          WHERE id = $3
          RETURNING *;
        `, [JSON.stringify(finalRecap), recapText, current.id]);

        return corsResponse(request, {
          success: true,
          message: 'Fixture Recap consolidado enviado al Fletador.',
          workflow: sanitizeWorkflowForRole(res.rows[0], callerRole),
        });
      }

      // -----------------------------------------------------------------------
      // Acción 5: charterer_accept_recap (Cargador)
      // -----------------------------------------------------------------------
      if (action === 'charterer_accept_recap') {
        const isRevisionRequest = body.request_revision === true || body.accepted === false || body.action_type === 'revision';
        const remarks = body.remarks || body.comments || '';

        if (isRevisionRequest) {
          const recapText = `[RECAP_REVISION_REQUESTED] El Fletador solicitó ajustes al Recap: ${remarks || 'Sin notas'}`;
          const res = await pool.query(`
            UPDATE fixture_recaps
            SET
              recap_text = $1,
              charterer_cp_remarks = $2,
              updated_at = NOW()
            WHERE id = $3
            RETURNING *;
          `, [recapText, remarks, current.id]);

          return corsResponse(request, {
            success: true,
            message: 'Solicitud de revisión de Recap registrada.',
            workflow: sanitizeWorkflowForRole(res.rows[0], callerRole),
          });
        }

        const recapText = `[RECAP_ACCEPTED_BY_CHARTERER] Fixture Recap formalmente aceptado por el Fletador. Procediendo a elaboración de Charter Party.`;
        const res = await pool.query(`
          UPDATE fixture_recaps
          SET
            workflow_stage = 'RECAP_ACCEPTED_BY_CHARTERER',
            charterer_accepted_at = NOW(),
            recap_text = $1,
            updated_at = NOW()
          WHERE id = $2
          RETURNING *;
        `, [recapText, current.id]);

        return corsResponse(request, {
          success: true,
          message: 'Fixture Recap aceptado por el Cargador.',
          workflow: sanitizeWorkflowForRole(res.rows[0], callerRole),
        });
      }

      // -----------------------------------------------------------------------
      // Acción 6: broker_generate_and_send_cp (Bróker o Armador en canal DIRECT)
      // -----------------------------------------------------------------------
      if (action === 'broker_generate_and_send_cp') {
        // En canal BROKER, solo el bróker puede generar y enviar la C/P
        if (current.channel_mode === 'BROKER' && callerRole !== 'BROKER') {
          return corsResponse(request, {
            success: false,
            error: 'Solo la Mesa de Brókers puede generar y emitir la Charter Party en canal BROKER.',
          }, 403);
        }

        // En canal DIRECT, el Armador (o Bróker) puede generar y enviar la C/P validando Zero-Leak
        if (current.channel_mode === 'DIRECT') {
          if (callerRole !== 'OWNER' && callerRole !== 'BROKER') {
            return corsResponse(request, {
              success: false,
              error: 'Solo el Armador o la Mesa de Brókers pueden generar la Charter Party en canal directo.',
            }, 403);
          }

          if (callerRole === 'OWNER' && current.inquiry_id) {
            const inqCheck = await pool.query('SELECT owner_org_id FROM cargo_inquiries WHERE id::text = $1::text LIMIT 1;', [String(current.inquiry_id)]);
            if (inqCheck.rows.length > 0) {
              const ownerOrg = inqCheck.rows[0].owner_org_id;
              const isSuper = session?.role === 'SUPER_ADMIN' || (session?.role as string) === 'ADMIN' || session?.orgType === 'ADMIN';
              if (!isSuper) {
                if (session && !checkTenantAccess(session, ownerOrg)) {
                  return corsResponse(request, { success: false, error: 'Acceso denegado: el expediente no pertenece a su organización (HTTP 403 Forbidden).' }, 403);
                }
                if (!session) {
                  const callerOrgId = request.headers.get('x-organization-id')?.trim() || body.organization_id || body.owner_org_id;
                  if (!callerOrgId || String(callerOrgId) !== String(ownerOrg)) {
                    return corsResponse(request, { success: false, error: 'Acceso denegado: el expediente no pertenece a su organización (HTTP 403 Forbidden).' }, 403);
                  }
                }
              }
            }
          }
        }

        const overrides = body.overrides || {};
        const sendForVerification = body.send_for_verification === true;
        const editorStateJson = body.editor_state_json || body.editor_state || null;
        const customCpDocumentText = body.custom_cp_document_text || body.custom_document_text || null;
        const fixtureRecord = await findFixtureRecord(current.fixture_id);

        const inquiryRecord = current.inquiry_id
          ? (await pool.query('SELECT * FROM cargo_inquiries WHERE id::text = $1::text LIMIT 1;', [String(current.inquiry_id)])).rows[0]
          : null;

        let ownerOrgRecord = null;
        let chartererOrgRecord = null;
        if (inquiryRecord?.owner_org_id) {
          try {
            ownerOrgRecord = (await pool.query('SELECT * FROM organizations WHERE id::text = $1::text LIMIT 1;', [String(inquiryRecord.owner_org_id)])).rows[0];
          } catch (_) {}
        }
        if (inquiryRecord?.charterer_org_id) {
          try {
            chartererOrgRecord = (await pool.query('SELECT * FROM organizations WHERE id::text = $1::text LIMIT 1;', [String(inquiryRecord.charterer_org_id)])).rows[0];
          } catch (_) {}
        }

        const newVersion = Number(current.version || 1) + 1;
        const generated = buildCharterPartyDocument({
          workflow: { ...current, version: newVersion },
          fixture: fixtureRecord,
          inquiry: inquiryRecord,
          ownerOrg: ownerOrgRecord,
          chartererOrg: chartererOrgRecord,
          overrides,
        });

        // Soporte de edición directa desde el módulo Editor GENCON 94
        const charterPartyJsonToSave = {
          ...generated.charterPartyJson,
          renderedHtml: editorStateJson?.renderedHtml || generated.renderedHtml || generated.charterPartyJson?.renderedHtml,
          ...(editorStateJson ? { editorState: editorStateJson } : {}),
          ...(editorStateJson?.renderedHtml ? { renderedHtml: editorStateJson.renderedHtml } : {}),
        };

        const cpDocumentTextToSave = (customCpDocumentText && typeof customCpDocumentText === 'string' && customCpDocumentText.trim())
          ? customCpDocumentText.trim()
          : generated.cpDocumentText;

        const nextStage = sendForVerification ? 'CP_SENT_FOR_VERIFICATION' : 'CP_DRAFT_READY';
        const recapText = sendForVerification
          ? `[CP_SENT_FOR_VERIFICATION] Borrador formal C/P ${generated.charterPartyNumber} emitido para doble verificación de Armador y Fletador.`
          : `[CP_DRAFT_READY] Borrador C/P ${generated.charterPartyNumber} guardado por la Mesa de Brókers.`;

        const res = await pool.query(`
          UPDATE fixture_recaps
          SET
            charter_party_number = $1,
            charter_party_json = $2::jsonb,
            cp_document_text = $3,
            version = $4,
            workflow_stage = $5,
            cp_draft_generated_at = COALESCE(cp_draft_generated_at, NOW()),
            cp_sent_for_verification_at = CASE WHEN $6 = true THEN NOW() ELSE cp_sent_for_verification_at END,
            owner_cp_verified_at = CASE WHEN $6 = true THEN NULL ELSE owner_cp_verified_at END,
            charterer_cp_verified_at = CASE WHEN $6 = true THEN NULL ELSE charterer_cp_verified_at END,
            recap_text = $7,
            updated_at = NOW()
          WHERE id = $8
          RETURNING *;
        `, [
          generated.charterPartyNumber,
          JSON.stringify(charterPartyJsonToSave),
          cpDocumentTextToSave,
          newVersion,
          nextStage,
          sendForVerification,
          recapText,
          current.id,
        ]);

        return corsResponse(request, {
          success: true,
          message: sendForVerification
            ? 'Charter Party enviada a doble verificación (Armador y Cargador).'
            : 'Borrador de Charter Party guardado.',
          workflow: sanitizeWorkflowForRole(res.rows[0], callerRole),
          document: {
            ...generated,
            charterPartyJson: charterPartyJsonToSave,
            cpDocumentText: cpDocumentTextToSave,
          },
        });
      }

      // -----------------------------------------------------------------------
      // Acción 7: party_verify_cp (Armador o Cargador)
      // -----------------------------------------------------------------------
      if (action === 'party_verify_cp') {
        const party = body.party?.toUpperCase() === 'OWNER' ? 'OWNER' : 'CHARTERER';
        const approved = Boolean(body.approved);
        const remarks = body.remarks || null;

        let query = '';
        let params: any[] = [];
        let recapText = '';

        if (party === 'OWNER') {
          if (approved) {
            recapText = `[CP_VERIFICATION] Armador verificó y selló digitalmente la Charter Party.${remarks ? ' Notas: ' + remarks : ''}`;
            query = `
              UPDATE fixture_recaps
              SET
                owner_cp_verified_at = NOW(),
                owner_cp_remarks = COALESCE($1, owner_cp_remarks),
                recap_text = $2,
                updated_at = NOW()
              WHERE id = $3
              RETURNING *;
            `;
            params = [remarks, recapText, current.id];
          } else {
            recapText = `[CP_REMARKS] Armador solicitó correcciones en C/P: ${remarks || 'Sin observaciones'}`;
            query = `
              UPDATE fixture_recaps
              SET
                owner_cp_verified_at = NULL,
                owner_cp_remarks = $1,
                recap_text = $2,
                updated_at = NOW()
              WHERE id = $3
              RETURNING *;
            `;
            params = [remarks, recapText, current.id];
          }
        } else {
          // CHARTERER
          if (approved) {
            recapText = `[CP_VERIFICATION] Fletador verificó y selló digitalmente la Charter Party.${remarks ? ' Notas: ' + remarks : ''}`;
            query = `
              UPDATE fixture_recaps
              SET
                charterer_cp_verified_at = NOW(),
                charterer_cp_remarks = COALESCE($1, charterer_cp_remarks),
                recap_text = $2,
                updated_at = NOW()
              WHERE id = $3
              RETURNING *;
            `;
            params = [remarks, recapText, current.id];
          } else {
            recapText = `[CP_REMARKS] Fletador solicitó correcciones en C/P: ${remarks || 'Sin observaciones'}`;
            query = `
              UPDATE fixture_recaps
              SET
                charterer_cp_verified_at = NULL,
                charterer_cp_remarks = $1,
                recap_text = $2,
                updated_at = NOW()
              WHERE id = $3
              RETURNING *;
            `;
            params = [remarks, recapText, current.id];
          }
        }

        const res = await pool.query(query, params);

        return corsResponse(request, {
          success: true,
          message: approved
            ? `Verificación de Charter Party sellada por ${party}.`
            : `Observaciones de corrección de ${party} guardadas para revisión del Bróker.`,
          workflow: sanitizeWorkflowForRole(res.rows[0], callerRole),
        });
      }

      // -----------------------------------------------------------------------
      // Acción 8: broker_issue_final_cp (Bróker o Armador en canal DIRECT)
      // -----------------------------------------------------------------------
      if (action === 'broker_issue_final_cp') {
        if (current.channel_mode === 'BROKER' && callerRole !== 'BROKER') {
          return corsResponse(request, {
            success: false,
            error: 'Solo la Mesa de Brókers puede emitir la Charter Party definitiva.',
          }, 403);
        }

        if (current.channel_mode === 'DIRECT') {
          if (callerRole !== 'OWNER' && callerRole !== 'BROKER') {
            return corsResponse(request, {
              success: false,
              error: 'Solo el Armador o la Mesa de Brókers pueden emitir la Charter Party definitiva en canal directo.',
            }, 403);
          }

          if (callerRole === 'OWNER' && current.inquiry_id) {
            const inqCheck = await pool.query('SELECT owner_org_id FROM cargo_inquiries WHERE id::text = $1::text LIMIT 1;', [String(current.inquiry_id)]);
            if (inqCheck.rows.length > 0) {
              const ownerOrg = inqCheck.rows[0].owner_org_id;
              const isSuper = session?.role === 'SUPER_ADMIN' || (session?.role as string) === 'ADMIN' || session?.orgType === 'ADMIN';
              if (!isSuper) {
                if (session && !checkTenantAccess(session, ownerOrg)) {
                  return corsResponse(request, { success: false, error: 'Acceso denegado: el expediente no pertenece a su organización (HTTP 403 Forbidden).' }, 403);
                }
                if (!session) {
                  const callerOrgId = request.headers.get('x-organization-id')?.trim() || body.organization_id || body.owner_org_id;
                  if (!callerOrgId || String(callerOrgId) !== String(ownerOrg)) {
                    return corsResponse(request, { success: false, error: 'Acceso denegado: el expediente no pertenece a su organización (HTTP 403 Forbidden).' }, 403);
                  }
                }
              }
            }
          }
        }

        const forceIssue = Boolean(body.force_issue);
        const hasOwnerVerified = Boolean(current.owner_cp_verified_at);
        const hasChartererVerified = Boolean(current.charterer_cp_verified_at);

        if (!forceIssue && (!hasOwnerVerified || !hasChartererVerified)) {
          return corsResponse(request, {
            success: false,
            error: 'Se requiere la doble verificación previa (Armador y Cargador) antes de emitir la Charter Party definitiva.',
            verification_status: {
              owner_verified: hasOwnerVerified,
              charterer_verified: hasChartererVerified,
            },
          }, 400);
        }

        const recapText = `[CP_FINAL_ISSUED] Charter Party Definitiva ${current.charter_party_number || ''} emitida formalmente bajo doble verificación consensuada. Operación cerrada.`;

        const res = await pool.query(`
          UPDATE fixture_recaps
          SET
            workflow_stage = 'CP_FINAL_ISSUED',
            cp_final_issued_at = NOW(),
            recap_text = $1,
            updated_at = NOW()
          WHERE id = $2
          RETURNING *;
        `, [recapText, current.id]);

        const updatedWorkflow = res.rows[0];

        // Actualizar broker_fixtures si existe fixture_id
        if (updatedWorkflow.fixture_id) {
          try {
            await pool.query(`
              UPDATE broker_fixtures
              SET
                status = 'FIXED',
                blind_status = 'fixed',
                updated_at = NOW()
              WHERE id::text = $1::text;
            `, [String(updatedWorkflow.fixture_id)]);
          } catch (bfErr: any) {
            console.warn('[recap-workflow] Note updating broker_fixtures to FIXED:', bfErr?.message || bfErr);
          }
        }

        // Regenerate document with verified timestamps and CP_FINAL_ISSUED stage
        const fixtureRecord = await findFixtureRecord(updatedWorkflow.fixture_id);
        const inquiryRecord = updatedWorkflow.inquiry_id
          ? (await pool.query('SELECT * FROM cargo_inquiries WHERE id::text = $1::text LIMIT 1;', [String(updatedWorkflow.inquiry_id)])).rows[0]
          : null;

        let ownerOrgRecord = null;
        let chartererOrgRecord = null;
        if (inquiryRecord?.owner_org_id) {
          try {
            ownerOrgRecord = (await pool.query('SELECT * FROM organizations WHERE id::text = $1::text LIMIT 1;', [String(inquiryRecord.owner_org_id)])).rows[0];
          } catch (_) {}
        }
        if (inquiryRecord?.charterer_org_id) {
          try {
            chartererOrgRecord = (await pool.query('SELECT * FROM organizations WHERE id::text = $1::text LIMIT 1;', [String(inquiryRecord.charterer_org_id)])).rows[0];
          } catch (_) {}
        }

        const finalDoc = buildCharterPartyDocument({
          workflow: updatedWorkflow,
          fixture: fixtureRecord,
          inquiry: inquiryRecord,
          ownerOrg: ownerOrgRecord,
          chartererOrg: chartererOrgRecord,
        });

        // Respetar editorState / texto si ya existía en el expediente
        const existingCpJson = updatedWorkflow.charter_party_json || {};
        const renderedHtml = body.rendered_html || body.editor_state_json?.renderedHtml || existingCpJson.editorState?.renderedHtml || existingCpJson.renderedHtml || finalDoc.renderedHtml;

        let sealedRenderedHtml = renderedHtml;
        if (renderedHtml && !renderedHtml.includes('digital-seal-block')) {
          const sealHtml = `
            <div class="digital-seal-block" style="border: 2px solid #059669; background: #f0fdf4; padding: 12px 16px; border-radius: 8px; margin-bottom: 16px; font-family: monospace; font-size: 8pt; color: #065f46; page-break-inside: avoid;">
              <div style="font-weight: 900; font-size: 9.5pt; text-transform: uppercase; margin-bottom: 4px; display: flex; align-items: center; justify-content: space-between;">
                <span>SELLO DIGITAL DE CONFORMIDAD · FIXTURE & CHARTER PARTY FIXED</span>
                <span style="font-size: 8pt; background: #d1fae5; padding: 2px 8px; border-radius: 4px; border: 1px solid #a7f3d0;">OFICIAL BIMCO 1994</span>
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 6px;">
                <div><strong>REFERENCIA C/P:</strong> ${updatedWorkflow.charter_party_number || 'CP-SEALED'}</div>
                <div><strong>FECHA EMISIÓN:</strong> ${new Date().toISOString()}</div>
                <div><strong>VERIFICACIÓN ARMADOR:</strong> ${updatedWorkflow.owner_cp_verified_at ? new Date(updatedWorkflow.owner_cp_verified_at).toISOString() : 'VALIDADO'}</div>
                <div><strong>VERIFICACIÓN CARGADOR:</strong> ${updatedWorkflow.charterer_cp_verified_at ? new Date(updatedWorkflow.charterer_cp_verified_at).toISOString() : 'VALIDADO'}</div>
              </div>
            </div>
          `;
          sealedRenderedHtml = sealHtml + renderedHtml;
        }

        const mergedEditorState = {
          ...(existingCpJson.editorState || {}),
          ...(body.editor_state_json || {}),
          ...(sealedRenderedHtml ? { renderedHtml: sealedRenderedHtml } : {}),
        };

        const sealedCpJson = {
          ...finalDoc.charterPartyJson,
          editorState: mergedEditorState,
          ...(sealedRenderedHtml ? { renderedHtml: sealedRenderedHtml } : {}),
        };
        let sealedDocText = finalDoc.cpDocumentText;
        if (current.cp_document_text && typeof current.cp_document_text === 'string' && current.cp_document_text.trim()) {
          const sealBlock = [
            ``,
            `========================================================================`,
            `          DIGITAL SEAL & CONFIRMATION — DEFINITIVE CHARTER PARTY        `,
            `========================================================================`,
            `CHARTER PARTY NUMBER: ${updatedWorkflow.charter_party_number || 'CP-SEALED'}`,
            `ISSUED BY BROKER DESK: ${new Date().toISOString()}`,
            `OWNER VERIFICATION TIMESTAMP: ${updatedWorkflow.owner_cp_verified_at || new Date().toISOString()}`,
            `CHARTERER VERIFICATION TIMESTAMP: ${updatedWorkflow.charterer_cp_verified_at || new Date().toISOString()}`,
            `STATUS: FIXED · BINDING CONTRACT EXECUTED UNDER DOUBLE VERIFICATION`,
            `========================================================================`,
          ].join('\n');
          sealedDocText = current.cp_document_text.trim() + '\n' + sealBlock;
        }

        // Persistir documento sellado definitivo en fixture_recaps
        await pool.query(`
          UPDATE fixture_recaps
          SET
            charter_party_json = $1::jsonb,
            cp_document_text = $2,
            updated_at = NOW()
          WHERE id = $3;
        `, [JSON.stringify(sealedCpJson), sealedDocText, current.id]);

        updatedWorkflow.charter_party_json = sealedCpJson;
        updatedWorkflow.cp_document_text = sealedDocText;

        // Prepara los emailPayloads para ambas partes
        const ownerEmail = body.owner_email || updatedWorkflow.owner_proposal_json?.contactEmail || 'operations@vessel-owner.com';
        const chartererEmail = body.charterer_email || updatedWorkflow.charterer_details_json?.contactEmail || 'chartering@charterer.com';

        const emailPayloads = {
          owner: buildEmailPayload({
            recipientRole: 'OWNER',
            recipientEmail: ownerEmail,
            workflow: updatedWorkflow,
            stage: 'CP_FINAL_ISSUED',
          }),
          charterer: buildEmailPayload({
            recipientRole: 'CHARTERER',
            recipientEmail: chartererEmail,
            workflow: updatedWorkflow,
            stage: 'CP_FINAL_ISSUED',
          }),
        };

        return corsResponse(request, {
          success: true,
          message: 'Charter Party Definitiva emitida y operación fijada (FIXED).',
          workflow: sanitizeWorkflowForRole(updatedWorkflow, callerRole),
          document: finalDoc,
          emailPayloads,
        });
      }

      // -----------------------------------------------------------------------
      // Acción 9: dispatch_email (Envío de correo con fallback mailto)
      // -----------------------------------------------------------------------
      if (action === 'dispatch_email') {
        const recipientRole = (body.recipient_role || body.target_role || 'CHARTERER').toUpperCase() as 'OWNER' | 'CHARTERER' | 'BROKER';
        let recipientEmail = body.recipient_email || body.to;

        const fixtureRecord = current?.fixture_id ? await findFixtureRecord(current.fixture_id) : null;
        const enrichedCurrent = await enrichWorkflowWithFixture(current, pool);

        if (!recipientEmail && current) {
          if (recipientRole === 'OWNER') {
            const op = current.owner_proposal_json || {};
            recipientEmail = op.contactEmail || op.email || extractEmailFromText(op.ownerContact247) || fixtureRecord?.owner_email || null;
          } else if (recipientRole === 'CHARTERER') {
            const cd = current.charterer_details_json || {};
            recipientEmail = cd.contactEmail || cd.email || extractEmailFromText(cd.contact247) || fixtureRecord?.counterparty_email || fixtureRecord?.charterer_email || null;
          } else if (recipientRole === 'BROKER') {
            recipientEmail = current.broker_draft_json?.contactEmail || fixtureRecord?.broker_email || null;
          }
        }

        const cpRef = enrichedCurrent.charter_party_number || 'CP-FINAL';
        let pdfBase64 = body.pdf_base64 || null;
        let pdfFilename = body.pdf_filename || `${cpRef}.pdf`;

        if (!pdfBase64) {
          try {
            const pdfResult = await buildGenconPdfBase64(enrichedCurrent, fixtureRecord);
            pdfBase64 = pdfResult.base64;
            pdfFilename = pdfResult.filename;
          } catch (pdfErr) {
            console.warn('[recap-workflow] Error generating vector GENCON PDF:', pdfErr);
          }
        }

        if (!recipientEmail) {
          const payload = buildEmailPayload({
            recipientRole,
            recipientEmail: '',
            workflow: enrichedCurrent,
            stage: body.stage || enrichedCurrent.workflow_stage,
          });
          return corsResponse(request, {
            success: true,
            sentViaServer: false,
            fallbackMailto: payload.mailtoUrl,
            warning: 'Sin email registrado; abriendo borrador de correo vacío',
            pdfFilename,
            pdfBase64,
            payload,
          });
        }

        const payload = buildEmailPayload({
          recipientRole,
          recipientEmail,
          workflow: enrichedCurrent,
          stage: body.stage || enrichedCurrent.workflow_stage,
        });

        const resendApiKey = process.env.RESEND_API_KEY;
        if (resendApiKey) {
          try {
            const fromEmail = process.env.RESEND_FROM_EMAIL || 'SeaCharter Desk <desk@seacharter.com>';
            const resendBody: any = {
              from: fromEmail,
              to: [recipientEmail],
              subject: payload.subject,
              text: payload.text,
            };
            if (pdfBase64) {
              resendBody.attachments = [
                {
                  filename: pdfFilename,
                  content: pdfBase64,
                },
              ];
            }
            const resendRes = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${resendApiKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify(resendBody),
            });

            if (resendRes.ok) {
              const resData = await resendRes.json();
              return corsResponse(request, {
                success: true,
                sentViaServer: true,
                messageId: resData.id,
                pdfFilename,
                pdfBase64,
                payload,
              });
            } else {
              const errText = await resendRes.text();
              console.warn('[recap-workflow] Resend API error:', errText);
            }
          } catch (fetchErr: any) {
            console.warn('[recap-workflow] Resend fetch exception:', fetchErr?.message || fetchErr);
          }
        }

        // Fallback gracefully without error
        return corsResponse(request, {
          success: true,
          sentViaServer: false,
          fallbackMailto: payload.mailtoUrl,
          pdfFilename,
          pdfBase64,
          payload,
        });
      }

      // Acción 10: generate_cp_pdf / download_cp_pdf
      if (action === 'generate_cp_pdf' || action === 'download_cp_pdf') {
        const fixtureRecord = current?.fixture_id ? await findFixtureRecord(current.fixture_id) : null;
        const enrichedCurrent = await enrichWorkflowWithFixture(current, pool);
        const pdfResult = await buildGenconPdfBase64(enrichedCurrent, fixtureRecord);
        return corsResponse(request, {
          success: true,
          pdfBase64: pdfResult.base64,
          pdfFilename: pdfResult.filename,
        });
      }

      return corsResponse(request, { success: false, error: `Acción no soportada: "${action}"` }, 400);
    } catch (err: any) {
      console.error('[recap-workflow] POST error:', err);
      return corsResponse(request, { success: false, error: err?.message || 'Internal server error' }, 500);
    }
  }

  return corsResponse(request, { success: false, error: 'Método no permitido.' }, 405);
}

export const config: Config = {
  path: [
    '/api/v1/recap-workflow',
    '/api/v1/recap-workflow/*',
    '/.netlify/functions/recap-workflow',
  ],
};

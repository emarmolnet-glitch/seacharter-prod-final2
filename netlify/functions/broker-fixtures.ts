import crypto from 'node:crypto';
import type { Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { buildSanitizedMandateProof, isMandateRowVerified } from './lib/mandateProofZeroLeak.mjs';
import { emitReputationEvent } from './_shared/databridge-reputation.js';

function escapeHtml(str: string | null | undefined): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export default async (request: Request, _context: Context) => {
  // CORS Preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, x-organization-id, x-role, x-api-key, Accept-Language',
      },
    });
  }

  const pool = getPool();
  const url = new URL(request.url);
  const apiOrigin = process.env.DATABRIDGE_API_URL || process.env.DATABRIDGE_ORIGIN || process.env.DATA_BRIDGE_PROXY_ORIGIN || 'https://calm-shortbread-55bcfc.netlify.app';
  const apiKey = process.env.DATABRIDGE_API_KEY || '';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  };
  if (apiKey) headers['x-api-key'] = apiKey;

  // --------------------------------------------------------------------------
  // GET /api/broker-fixtures
  // --------------------------------------------------------------------------
  if (request.method === 'GET') {
    const upstreamUrl = `${apiOrigin}/api/broker-fixtures${url.search}`;
    let upstreamData: any = null;

    try {
      const bridgeRes = await fetch(upstreamUrl, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(3500),
      });
      if (bridgeRes.ok) {
        upstreamData = await bridgeRes.json().catch(() => null);
      }
    } catch (err) {
      console.warn('[broker-fixtures] Notice fetching upstream DataBridge fixtures:', err);
    }

    let fixtures: any[] = [];
    if (upstreamData && Array.isArray(upstreamData.fixtures)) {
      fixtures = upstreamData.fixtures;
    } else if (Array.isArray(upstreamData)) {
      fixtures = upstreamData;
    }

    // Query from local Neon database:
    // For BROKER / ADMIN users or desk query, include broker's own rows PLUS incoming Magic Link guest offers
    // (cargo_source = 'GUEST_INVITE' OR broker_user_id IN ('DataBridge CRM', 'GUEST_INVITE', 'system')).
    // This ensures existing offer id=256 (OFF-256, expediente_id='86', broker_user_id='DataBridge CRM') is returned.
    const brokerUserIdParam =
      url.searchParams.get('brokerUserId') ||
      url.searchParams.get('broker_user_id') ||
      request.headers.get('x-user-id') ||
      '';
    const chartererCargoIdParam = url.searchParams.get('chartererCargoId');

    try {
      let localRes: any = null;
      if (chartererCargoIdParam) {
        localRes = await pool.query(
          `SELECT * FROM broker_fixtures
           WHERE charterer_cargo_id = $1 OR expediente_id = $1 OR id::text = $1
           ORDER BY id DESC LIMIT 100;`,
          [chartererCargoIdParam]
        );
      } else if (brokerUserIdParam) {
        localRes = await pool.query(
          `SELECT * FROM broker_fixtures
           WHERE (
             broker_user_id = $1
             OR cargo_source = 'GUEST_INVITE'
             OR broker_user_id IN ('DataBridge CRM', 'GUEST_INVITE', 'system')
           )
           ORDER BY id DESC LIMIT 200;`,
          [brokerUserIdParam]
        );
      } else {
        localRes = await pool.query(
          `SELECT * FROM broker_fixtures ORDER BY id DESC LIMIT 200;`
        );
      }

      if (localRes?.rows && localRes.rows.length > 0) {
        if (fixtures.length === 0) {
          fixtures = localRes.rows;
        } else {
          const existingIds = new Set(fixtures.map((f: any) => String(f.id)));
          for (const row of localRes.rows) {
            if (!existingIds.has(String(row.id))) {
              fixtures.push(row);
              existingIds.add(String(row.id));
            }
          }
        }
      }
    } catch (err) {
      console.warn('[broker-fixtures] Error querying local broker_fixtures:', err);
    }

    // RESILIENT ENRICHMENT: Reconcile linked cargo_inquiries where owner quoted & propagate charterer mandate proof
    // Guarantees that operations like Fixture #249 display the owner's quote and verified mandate status
    try {
      const enrichedFixtures = await Promise.all(
        fixtures.map(async (f: any) => {
          const fixId = String(f.id || '');
          const chartererCargoId = String(f.charterer_cargo_id || f.cargo_inquiry_id || f.inquiry_id || '');

          let enriched = {
            ...f,
            id: f.id != null ? (isNaN(Number(f.id)) ? f.id : Number(f.id)) : null,
            expediente_id: f.expediente_id ?? null,
            charterer_cargo_id: f.charterer_cargo_id ?? null,
            cargo_route_id: f.cargo_route_id ?? null,
            cargo_source: f.cargo_source ?? null,
            counterparty_name: f.counterparty_name || 'Contraparte',
            vessel_name: f.vessel_name || f.linked_vessel_name || 'TBN',
            vessel_imo: f.vessel_imo || f.linked_vessel_imo || null,
            freight_rate_usd: f.freight_rate_usd != null ? Number(f.freight_rate_usd) : (f.freight_rate != null ? Number(f.freight_rate) : null),
            rate_basis: f.rate_basis || 'PER_MT',
            status: f.status || 'FIRM_OFFER',
            is_blind_offer: f.is_blind_offer !== undefined ? Boolean(f.is_blind_offer) : true,
            invite_id: f.invite_id != null ? Number(f.invite_id) : null,
            client_offer_sent_at: f.client_offer_sent_at ?? null,
            client_offer_rate_usd: f.client_offer_rate_usd != null ? Number(f.client_offer_rate_usd) : null,
            client_offer_notes: f.client_offer_notes ?? null,
            client_email: f.client_email ?? null,
            client_name: f.client_name ?? null,
            client_is_registered: f.client_is_registered !== undefined ? Boolean(f.client_is_registered) : false,
            client_response_status: f.client_response_status ?? null,
            client_counter_rate_usd: f.client_counter_rate_usd != null ? Number(f.client_counter_rate_usd) : null,
            client_counter_notes: f.client_counter_notes ?? null,
            client_responded_at: f.client_responded_at ?? null,
            deal_invite_id: f.deal_invite_id != null ? Number(f.deal_invite_id) : null,
            recap_owner_sent_at: f.recap_owner_sent_at ?? null,
            recap_owner_email: f.recap_owner_email ?? null,
            recap_owner_invite_id: f.recap_owner_invite_id != null ? Number(f.recap_owner_invite_id) : null,
            owner_recap_status: f.owner_recap_status ?? null,
            owner_recap_notes: f.owner_recap_notes ?? null,
            owner_recap_responded_at: f.owner_recap_responded_at ?? null,
            final_recap_sent_at: f.final_recap_sent_at ?? null,
            final_recap_email: f.final_recap_email ?? null,
            charterer_recap_status: f.charterer_recap_status ?? null,
            charterer_recap_notes: f.charterer_recap_notes ?? null,
            charterer_recap_responded_at: f.charterer_recap_responded_at ?? null,
            timeline_events_json: f.timeline_events_json || [],
            created_at: f.created_at || new Date().toISOString(),
          };

          if (!fixId && !chartererCargoId) return enriched;

          // 1. Owner quote reconciliation
          try {
            let inqRes: any = null;
            try {
              inqRes = await pool.query(`
                SELECT 
                  ci.id,
                  ci.status,
                  ci.counter_offer_rate,
                  ci.counter_offer_notes,
                  ci.counter_offer_at,
                  ci.vetting_snapshot_json,
                  p.imo_number,
                  vm.vessel_name
                FROM cargo_inquiries ci
                LEFT JOIN owner_vessel_positions p ON ci.position_id = p.id
                LEFT JOIN vessels_master vm ON p.imo_number = vm.imo_number
                WHERE (ci.broker_fixture_id::text = $1 AND $1 <> '')
                   OR ci.vetting_snapshot_json->>'brokerFixtureId' = $1
                   OR ci.id::text = $1
                   OR (ci.id::text = $2 AND $2 <> '')
                ORDER BY ci.created_at DESC
                LIMIT 1;
              `, [fixId, chartererCargoId]);
            } catch (_) {
              // Fallback query without JOINs if position/master tables are absent in test environments
              inqRes = await pool.query(`
                SELECT 
                  ci.id,
                  ci.status,
                  ci.counter_offer_rate,
                  ci.counter_offer_notes,
                  ci.counter_offer_at,
                  ci.vetting_snapshot_json
                FROM cargo_inquiries ci
                WHERE (ci.broker_fixture_id::text = $1 AND $1 <> '')
                   OR ci.vetting_snapshot_json->>'brokerFixtureId' = $1
                   OR ci.id::text = $1
                   OR (ci.id::text = $2 AND $2 <> '')
                ORDER BY ci.created_at DESC
                LIMIT 1;
              `, [fixId, chartererCargoId]).catch(() => ({ rows: [] }));
            }

            if (inqRes && inqRes.rows && inqRes.rows.length > 0) {
              const inq = inqRes.rows[0];
              const snapshot = inq.vetting_snapshot_json || {};
              const ownerDec = snapshot.ownerDecision || {};

              const isOwnerQuoted =
                inq.status === 'QUOTED_TO_BROKER' ||
                ownerDec.decision === 'QUOTED_TO_BROKER' ||
                inq.counter_offer_rate != null ||
                ownerDec.quoteFreightUsd != null;

              if (isOwnerQuoted) {
                const inqRate = inq.counter_offer_rate ?? ownerDec.quoteFreightUsd ?? null;
                const activeFixRate = (f.freight_rate_usd != null && Number(f.freight_rate_usd) > 0)
                  ? Number(f.freight_rate_usd)
                  : (f.owner_quoted_rate_usd != null && Number(f.owner_quoted_rate_usd) > 0)
                  ? Number(f.owner_quoted_rate_usd)
                  : null;
                const effectiveRate = activeFixRate ?? (inqRate != null ? Number(inqRate) : null);
                const notes = inq.counter_offer_notes || ownerDec.notes || 'Cotización formal recibida del armador.';
                const vesselName = f.vessel_name || f.linked_vessel_name || ownerDec.vesselName || inq.vessel_name || 'TBN';
                const vesselImo = f.vessel_imo || f.linked_vessel_imo || ownerDec.selectedImo || inq.imo_number || null;
                const ownerName = f.owner_name || f.linked_owner_name || null;
                const quotedAt = inq.counter_offer_at || ownerDec.decidedAt || new Date().toISOString();

                enriched = {
                  ...enriched,
                  blind_status: enriched.blind_status || 'owner_quoted',
                  owner_confirmation_status: enriched.owner_confirmation_status || 'OWNER_QUOTED',
                  owner_quoted_rate_usd: effectiveRate,
                  owner_quote_notes: enriched.owner_quote_notes || notes,
                  linked_vessel_name: vesselName,
                  linked_vessel_imo: vesselImo,
                  ownerQuote: {
                    rate: effectiveRate,
                    vesselName,
                    vesselImo,
                    ownerName,
                    notes,
                    quotedAt,
                    status: 'QUOTED_TO_BROKER',
                  },
                };
              }
            }

            if (!enriched.ownerQuote && (f.freight_rate_usd != null && Number(f.freight_rate_usd) > 0)) {
              const fixRate = Number(f.freight_rate_usd);
              enriched.ownerQuote = {
                rate: fixRate,
                vesselName: f.vessel_name || f.linked_vessel_name || 'TBN',
                vesselImo: f.vessel_imo || f.linked_vessel_imo || null,
                ownerName: f.owner_name || f.linked_owner_name || null,
                notes: f.owner_quote_notes || f.notes || '',
                quotedAt: f.updated_at || f.created_at || new Date().toISOString(),
                status: 'QUOTED_TO_BROKER',
              };
            }
          } catch (_) {}

          // 2. Mandate proof reconciliation for charterer_cargo_id
          try {
            let mandateRow: any = null;

            if (chartererCargoId) {
              const cargoInqRes = await pool.query(`
                SELECT 
                  id,
                  (mandate_proof_data IS NOT NULL AND length(mandate_proof_data) > 0) AS has_mandate_proof,
                  mandate_proof_name,
                  mandate_status,
                  mandate_doc_sha256,
                  created_at
                FROM cargo_inquiries
                WHERE id::text = $1
                LIMIT 1;
              `, [chartererCargoId]);
              if (cargoInqRes.rows.length > 0) {
                mandateRow = cargoInqRes.rows[0];
              }
            }

            if (!mandateRow && fixId) {
              const fixInqRes = await pool.query(`
                SELECT 
                  id,
                  (mandate_proof_data IS NOT NULL AND length(mandate_proof_data) > 0) AS has_mandate_proof,
                  mandate_proof_name,
                  mandate_status,
                  mandate_doc_sha256,
                  created_at
                FROM cargo_inquiries
                WHERE (broker_fixture_id::text = $1 OR vetting_snapshot_json->>'brokerFixtureId' = $1)
                  AND (mandate_proof_data IS NOT NULL OR mandate_proof_name IS NOT NULL OR mandate_doc_sha256 IS NOT NULL)
                ORDER BY (mandate_proof_data IS NOT NULL) DESC, created_at DESC
                LIMIT 1;
              `, [fixId]);
              if (fixInqRes.rows.length > 0) {
                mandateRow = fixInqRes.rows[0];
              }
            }

            let mandateVerified = false;
            if (mandateRow) {
              mandateVerified = isMandateRowVerified(mandateRow);
            } else if (enriched.has_mandate_proof || enriched.mandateProof?.hasMandate) {
              const st = String(enriched.mandate_status || enriched.mandateProof?.status || '').toUpperCase();
              mandateVerified = Boolean(enriched.mandate_doc_sha256 || enriched.mandateProof?.custodyHash) ||
                ['VERIFIED', 'APPROVED', 'ATTACHED', 'VALIDATED'].includes(st);
            }

            if (mandateRow) {
              const hasMandateProof = Boolean(mandateRow.has_mandate_proof);
              const mandateStatus = mandateRow.mandate_status || (hasMandateProof ? 'UPLOADED' : null);
              const mandateDocSha256 = mandateRow.mandate_doc_sha256 || null;

              const sanitizedMandateProof = buildSanitizedMandateProof({
                cargoMandate: {
                  id: mandateRow.id || chartererCargoId,
                  has_mandate_proof: hasMandateProof,
                  mandate_proof_name: mandateRow.mandate_proof_name,
                  mandate_status: mandateStatus,
                  mandate_doc_sha256: mandateDocSha256,
                  created_at: mandateRow.created_at,
                  uploadedAt: mandateRow.created_at,
                },
                viewerRole: 'BROKER',
                workflowStage: enriched.status,
                routeScope: {
                  polName: enriched.load_port,
                  podName: enriched.discharge_port,
                  cargoQtyMt: enriched.cargo_quantity_mt,
                },
              });

              enriched = {
                ...enriched,
                has_mandate_proof: hasMandateProof,
                mandate_status: mandateStatus,
                mandate_doc_sha256: mandateDocSha256,
                mandate_verified: mandateVerified,
                mandateProof: sanitizedMandateProof,
              };
            } else if (enriched.mandateProof) {
              enriched = {
                ...enriched,
                has_mandate_proof: enriched.has_mandate_proof ?? Boolean(enriched.mandateProof.hasMandate),
                mandate_status: enriched.mandate_status ?? enriched.mandateProof.status ?? null,
                mandate_doc_sha256: enriched.mandate_doc_sha256 ?? enriched.mandateProof.custodyHash ?? null,
                mandate_verified: mandateVerified,
              };
            } else {
              enriched = {
                ...enriched,
                mandate_verified: mandateVerified,
              };
            }
          } catch (mandateErr) {
            console.warn('[broker-fixtures] Error enriching fixture with mandate proof:', mandateErr);
          }

          return enriched;
        })
      );
      fixtures = enrichedFixtures;
    } catch (enrichErr) {
      console.warn('[broker-fixtures] Error enriching fixtures with owner quotes:', enrichErr);
    }

    return Response.json({
      success: true,
      fixtures,
      count: fixtures.length,
    }, {
      headers: {
        ...headers,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    });
  }

  // --------------------------------------------------------------------------
  // POST / PATCH / DELETE: Proxy to upstream DataBridge & update local table
  // --------------------------------------------------------------------------
  try {
    const rawBody = await request.text();
    let bodyJson: any = {};
    try {
      bodyJson = JSON.parse(rawBody);
    } catch (_) {}

    const upstreamUrl = `${apiOrigin}/api/broker-fixtures${url.search}`;

    // Specialized handler for UPLOAD_MANDATE on broker fixtures
    if (bodyJson.action === 'UPLOAD_MANDATE') {
      const targetId = bodyJson.id || bodyJson.fixture_id || url.searchParams.get('id');
      if (!targetId) {
        return Response.json({ success: false, ok: false, error: 'ID de expediente obligatorio.' }, { status: 400, headers });
      }

      const callerRole = (
        request.headers.get('x-role') ||
        bodyJson.role ||
        bodyJson.user_role ||
        'BROKER'
      ).trim().toUpperCase();

      const allowedRoles = ['BROKER', 'ADMIN', 'SUPER_ADMIN'];
      if (!allowedRoles.includes(callerRole)) {
        return Response.json({
          success: false,
          ok: false,
          error: 'Acceso denegado. Se requiere perfil BROKER o ADMIN.',
        }, {
          status: 403,
          headers,
        });
      }

      // Look up local fixture
      let localFixture: any = null;
      try {
        const fixRes = await pool.query(
          `SELECT * FROM broker_fixtures WHERE id::text = $1::text LIMIT 1;`,
          [String(targetId)]
        );
        if (fixRes.rows && fixRes.rows.length > 0) {
          localFixture = fixRes.rows[0];
        }
      } catch (fErr) {
        console.warn('[broker-fixtures] Error checking local fixture for mandate upload:', fErr);
      }

      if (!localFixture) {
        return Response.json({ success: false, ok: false, error: 'Expediente no encontrado.' }, { status: 404, headers });
      }

      const { file_name, mime_type, data_url } = bodyJson;

      let cleanMime = (mime_type || '').toLowerCase().trim();
      let base64Content = typeof data_url === 'string' ? data_url : '';

      const dataUrlMatch = base64Content.match(/^data:([^;]+);base64,(.+)$/);
      if (dataUrlMatch) {
        cleanMime = dataUrlMatch[1].toLowerCase().trim();
        base64Content = dataUrlMatch[2];
      }

      const allowedMimes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
      if (!base64Content || !allowedMimes.includes(cleanMime)) {
        return Response.json(
          { success: false, ok: false, error: 'Tipo de archivo no permitido. Solo se aceptan documentos PDF o imágenes PNG, JPEG o WEBP.' },
          { status: 400, headers }
        );
      }

      let buffer: Buffer;
      try {
        buffer = Buffer.from(base64Content, 'base64');
      } catch {
        return Response.json(
          { success: false, ok: false, error: 'Codificación base64 de archivo no válida.' },
          { status: 400, headers }
        );
      }

      if (buffer.length === 0 || buffer.length > 4 * 1024 * 1024) {
        return Response.json(
          { success: false, ok: false, error: 'El archivo debe tener un tamaño válido y menor a 4 MB.' },
          { status: 400, headers }
        );
      }

      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      const cleanFileName = String(file_name || 'Mandato_Comercial.pdf')
        .trim()
        .replace(/[^\w\.\-\s]/gi, '_')
        .replace(/\s+/g, '_')
        .slice(0, 100);

      const storedDataUrl = `data:${cleanMime};base64,${buffer.toString('base64')}`;

      // Check if cargo_inquiries row exists
      const inqRes = await pool.query(
        `SELECT id FROM cargo_inquiries
         WHERE ($1::text <> '' AND id::text = $1::text)
            OR ($2::text <> '' AND broker_fixture_id::text = $2::text)
         ORDER BY created_at DESC LIMIT 1;`,
        [String(localFixture.charterer_cargo_id || ''), String(localFixture.id)]
      );

      if (inqRes.rows && inqRes.rows.length > 0) {
        await pool.query(
          `UPDATE cargo_inquiries
           SET mandate_proof_data = $1,
               mandate_proof_name = $2,
               mandate_doc_sha256 = $3,
               mandate_status = 'VERIFIED'
           WHERE id = $4;`,
          [storedDataUrl, cleanFileName, sha256, inqRes.rows[0].id]
        );
      } else {
        const isUuid = (val: any): boolean =>
          typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());

        const targetInquiryId = isUuid(localFixture.charterer_cargo_id)
          ? String(localFixture.charterer_cargo_id).trim()
          : crypto.randomUUID();

        const polName = String(localFixture.load_port || 'POL').trim();
        const podName = String(localFixture.discharge_port || 'POD').trim();
        const cargoProduct = String(localFixture.cargo_type || 'Carga General').trim();
        const cargoQtyMt = localFixture.quantity_mt != null && !isNaN(Number(localFixture.quantity_mt)) && Number(localFixture.quantity_mt) > 0
          ? Number(localFixture.quantity_mt)
          : 5000;
        const clientEmail = localFixture.client_email ? String(localFixture.client_email).trim() : (localFixture.charterer_email ? String(localFixture.charterer_email).trim() : null);

        // Resolver referencias de organizaciones y posiciones si existen en el entorno
        let positionId: string | null = null;
        let ownerOrgId: string | null = null;
        let chartererOrgId: string | null = null;
        try {
          const orgs = await pool.query(`SELECT id FROM organizations LIMIT 2;`);
          if (orgs.rows && orgs.rows.length > 0) {
            ownerOrgId = orgs.rows[0].id;
            chartererOrgId = orgs.rows[1]?.id || orgs.rows[0].id;
          }
          const pos = await pool.query(`SELECT id FROM owner_vessel_positions LIMIT 1;`);
          if (pos.rows && pos.rows.length > 0) {
            positionId = pos.rows[0].id;
          }
        } catch (_) {}

        let insertOk = false;
        if (positionId && ownerOrgId && chartererOrgId) {
          try {
            await pool.query(
              `INSERT INTO cargo_inquiries (
                 id, position_id, owner_org_id, charterer_org_id,
                 broker_fixture_id, pol_name, pod_name, cargo_product, cargo_qty_mt,
                 client_email, status, mandate_status,
                 mandate_proof_data, mandate_proof_name, mandate_doc_sha256
               ) VALUES (
                 $1, $2, $3, $4,
                 $5, $6, $7, $8, $9,
                 $10, 'PENDING', 'VERIFIED',
                 $11, $12, $13
               );`,
              [
                targetInquiryId, positionId, ownerOrgId, chartererOrgId,
                String(localFixture.id), polName, podName, cargoProduct, cargoQtyMt,
                clientEmail, storedDataUrl, cleanFileName, sha256,
              ]
            );
            insertOk = true;
          } catch (_) {}
        }

        if (!insertOk) {
          await pool.query(
            `INSERT INTO cargo_inquiries (
               id, broker_fixture_id, pol_name, pod_name, cargo_product, cargo_qty_mt,
               client_email, status, mandate_status,
               mandate_proof_data, mandate_proof_name, mandate_doc_sha256
             ) VALUES (
               $1, $2, $3, $4, $5, $6,
               $7, 'PENDING', 'VERIFIED',
               $8, $9, $10
             );`,
            [
              targetInquiryId, String(localFixture.id), polName, podName, cargoProduct, cargoQtyMt,
              clientEmail, storedDataUrl, cleanFileName, sha256,
            ]
          );
        }

        if (!localFixture.charterer_cargo_id) {
          await pool.query(
            `UPDATE broker_fixtures SET charterer_cargo_id = $1 WHERE id = $2;`,
            [targetInquiryId, localFixture.id]
          );
        }
      }

      // Timeline event: MANDATE_UPLOADED_TO_VAULT
      const eventPayload = {
        type: 'MANDATE_UPLOADED_TO_VAULT',
        uploaded_by_role: callerRole,
        file_name: cleanFileName,
        sha256_prefix: sha256.slice(0, 12),
        at: new Date().toISOString(),
      };

      await pool.query(
        `UPDATE broker_fixtures
         SET timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $1::jsonb,
             updated_at = NOW()
         WHERE id = $2;`,
        [JSON.stringify([eventPayload]), localFixture.id]
      );

      // Asynchronous DataBridge reputation event (non-blocking)
      try {
        await emitReputationEvent({
          event_type: 'MANDATE_VERIFIED',
          role: 'CHARTERER',
          expediente_ref: `OFF-${localFixture.id}`,
          email: localFixture.client_email || localFixture.charterer_email || null,
          company_name: localFixture.client_name || localFixture.charterer_name || null,
          metadata: {
            mandate_verified: true,
            sha256_prefix: sha256.slice(0, 12),
          },
        });
      } catch (repErr) {
        console.warn('[broker-fixtures] Non-blocking reputation event error on UPLOAD_MANDATE:', repErr);
      }

      return Response.json(
        {
          success: true,
          ok: true,
          sha256,
          sha256_prefix: sha256.slice(0, 12),
          mandate_verified: true,
        },
        { status: 200, headers }
      );
    }

    // Specialized handler for identify_unlock (NDA Unlock) on broker fixtures
    if (request.method === 'PATCH' && (bodyJson.action === 'identify_unlock' || (bodyJson.blind_status === 'broker_identified_unlocked' && bodyJson.nda_confirmed))) {
      if (!bodyJson.id) {
        return Response.json({ success: false, error: 'Fixture ID is required' }, { status: 400, headers });
      }

      const callerRole = (
        request.headers.get('x-role') ||
        bodyJson.role ||
        bodyJson.user_role ||
        'BROKER'
      ).trim().toUpperCase();

      const allowedRoles = ['BROKER', 'ADMIN', 'SUPER_ADMIN'];
      if (!allowedRoles.includes(callerRole)) {
        return Response.json({
          success: false,
          error: 'Fixture not found or access denied',
        }, {
          status: 403,
          headers,
        });
      }

      // Ensure nda_unlocked_at column exists on broker_fixtures table
      try {
        await pool.query(`ALTER TABLE broker_fixtures ADD COLUMN IF NOT EXISTS nda_unlocked_at timestamp with time zone;`);
      } catch (_) {}

      const callerUserId = (
        request.headers.get('x-user-id') ||
        bodyJson.broker_user_id ||
        url.searchParams.get('broker_user_id') ||
        ''
      ).trim();

      // Look up local fixture
      let localFixture: any = null;
      try {
        const fixRes = await pool.query(
          `SELECT * FROM broker_fixtures WHERE id::text = $1::text LIMIT 1;`,
          [String(bodyJson.id)]
        );
        if (fixRes.rows && fixRes.rows.length > 0) {
          localFixture = fixRes.rows[0];
        }
      } catch (fErr) {
        console.warn('[broker-fixtures] Error checking local fixture for unlock:', fErr);
      }

      if (localFixture) {
        // Authorization check:
        // 1. Current broker matches broker_user_id, OR
        // 2. cargo_source === 'GUEST_INVITE', OR
        // 3. broker_user_id is CRM/system source ('DataBridge CRM', 'guest_invite', 'system', NULL, empty), OR
        // 4. Role is ADMIN or SUPER_ADMIN
        const isRoleAdmin = callerRole === 'ADMIN' || callerRole === 'SUPER_ADMIN';
        const isOwnerMatch = Boolean(callerUserId && localFixture.broker_user_id && localFixture.broker_user_id.trim() === callerUserId);
        const isGuestInvite = localFixture.cargo_source === 'GUEST_INVITE';
        const isSystemBroker =
          !localFixture.broker_user_id ||
          ['DataBridge CRM', 'guest_invite', 'system', 'GUEST_INVITE', ''].includes(
            String(localFixture.broker_user_id).trim()
          );

        const isAuthorized = isRoleAdmin || isOwnerMatch || isGuestInvite || isSystemBroker;

        if (!isAuthorized) {
          return Response.json({
            success: false,
            error: 'Fixture not found or access denied',
          }, {
            status: 403,
            headers,
          });
        }

        // Validate charterer acceptance state:
        // Accepted if blind_status IN ('accepted_by_charterer', 'charterer_accepted')
        // OR client_response_status = 'ACCEPTED_ON_SUBS'
        // OR status = 'ON_SUBS'
        // (or already broker_identified_unlocked)
        const isChartererAccepted =
          ['accepted_by_charterer', 'charterer_accepted', 'broker_identified_unlocked'].includes(localFixture.blind_status) ||
          localFixture.client_response_status === 'ACCEPTED_ON_SUBS' ||
          localFixture.status === 'ON_SUBS';

        if (!isChartererAccepted) {
          return Response.json({
            success: false,
            error: 'Offer must be accepted by charterer before unlocking NDA',
          }, {
            status: 400,
            headers,
          });
        }

        const nowIso = new Date().toISOString();

        let activeBrokerName = (typeof bodyJson.broker_name === 'string' ? bodyJson.broker_name : '').trim();
        let activeBrokerContact = (typeof bodyJson.broker_contact_name === 'string' ? bodyJson.broker_contact_name : '').trim();
        let activeBrokerEmail = (typeof bodyJson.broker_email === 'string' ? bodyJson.broker_email : '').trim();
        let activeBrokerPhone = (typeof bodyJson.broker_phone === 'string' ? bodyJson.broker_phone : '').trim();

        // 2) If email or contact name is missing, query users table by callerUserId
        if ((!activeBrokerEmail || !activeBrokerContact) && callerUserId) {
          try {
            const uRes = await pool.query(
              `SELECT email, full_name
               FROM users
               WHERE id::text = $1::text OR LOWER(email) = LOWER($1::text)
               LIMIT 1;`,
              [callerUserId]
            );
            if (uRes.rows && uRes.rows.length > 0) {
              const u = uRes.rows[0];
              if (!activeBrokerContact && u.full_name) activeBrokerContact = String(u.full_name).trim();
              if (!activeBrokerEmail && u.email) activeBrokerEmail = String(u.email).trim();
            }
          } catch (uErr) {
            console.warn('[broker-fixtures] Error resolving broker user from DB:', uErr);
          }
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!activeBrokerName || !activeBrokerEmail || !emailRegex.test(activeBrokerEmail)) {
          return Response.json({
            success: false,
            error: 'Debe indicar el nombre de su empresa/mesa bróker y un email corporativo válido antes de desbloquear el NDA.',
          }, {
            status: 400,
            headers,
          });
        }

        const unlockEvent = {
          type: 'NDA_UNLOCKED',
          at: nowIso,
          broker_user_id: callerUserId || localFixture.broker_user_id,
          broker_name: activeBrokerName,
          broker_contact_name: activeBrokerContact || null,
          broker_email: activeBrokerEmail,
          broker_phone: activeBrokerPhone || null,
        };

        const updateRes = await pool.query(`
          UPDATE broker_fixtures
          SET
            nda_unlocked_at = NOW(),
            blind_status = 'broker_identified_unlocked',
            status = 'ON_SUBS',
            timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $1::jsonb,
            updated_at = NOW()
          WHERE id::text = $2::text
          RETURNING *;
        `, [JSON.stringify([unlockEvent]), String(bodyJson.id)]);

        const updated = updateRes.rows?.[0] || {
          ...localFixture,
          nda_unlocked_at: nowIso,
          blind_status: 'broker_identified_unlocked',
          status: 'ON_SUBS',
        };

        // Fire-and-forget sync to upstream DataBridge
        try {
          fetch(upstreamUrl, {
            method: 'PATCH',
            headers,
            body: rawBody || undefined,
            signal: AbortSignal.timeout(2000),
          }).catch(() => {});
        } catch (_) {}

        const isGuestFixture = updated.cargo_source === 'GUEST_INVITE';
        const chartererCompanyName = isGuestFixture
          ? (updated.client_name || updated.counterparty_name || 'Cargador Directo')
          : (updated.client_name || updated.counterparty_name || 'Cargador Directo');
        const chartererContactEmail = isGuestFixture
          ? (updated.client_email || updated.counterparty_email || 'charterer@direct.com')
          : (updated.client_email || updated.counterparty_email || 'charterer@direct.com');
        const chartererContactName = isGuestFixture
          ? (updated.client_name || updated.counterparty_contact_name || null)
          : (updated.counterparty_contact_name || updated.client_name || null);

        const ownerCompanyName = isGuestFixture
          ? (updated.counterparty_name || updated.linked_owner_name || updated.owner_name || 'Armador')
          : (updated.linked_owner_name || updated.owner_name || 'Armador');
        const ownerContactEmail = isGuestFixture
          ? (updated.counterparty_email || null)
          : null;

        // ---------------------------------------------------------------------
        // Automatic Zero-Leak Email Dispatch via Resend to Client
        // ---------------------------------------------------------------------
        const targetClientEmail = String(updated.client_email || chartererContactEmail || '').trim();
        const targetClientName = String(updated.client_name || chartererContactName || chartererCompanyName || 'Cliente').trim();

        const originUrl = new URL(request.url);
        const baseUrl = process.env.URL || `${originUrl.protocol}//${originUrl.host}`;
        let isClientRegistered = Boolean(updated.client_is_registered);

        if (!isClientRegistered && targetClientEmail) {
          try {
            const uRes = await pool.query(
              `SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND COALESCE(is_active, true) = true LIMIT 1;`,
              [targetClientEmail]
            );
            if (uRes.rows && uRes.rows.length > 0) {
              isClientRegistered = true;
            }
          } catch (_) {}
        }

        let ctaUrl = '';
        let dealInviteId: number | null = updated.deal_invite_id || null;

        if (isClientRegistered) {
          ctaUrl = `${baseUrl}/?tab=charterer&fixture=${updated.id}`;
        } else {
          try {
            const rawDealToken = crypto.randomBytes(32).toString('hex');
            const tokenHash = crypto.createHash('sha256').update(rawDealToken).digest('hex');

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
               ) VALUES ($1, 'DEAL_ROOM', $2, $3, $4, 'CHARTERER', 100, 0, 'OPENED', NOW() + INTERVAL '30 days', NOW())
               RETURNING id;`,
              [tokenHash, String(updated.id), targetClientName, targetClientEmail]
            );
            if (invRes.rows && invRes.rows.length > 0) {
              dealInviteId = invRes.rows[0].id;
              await pool.query(`UPDATE broker_fixtures SET deal_invite_id = $1 WHERE id = $2;`, [dealInviteId, updated.id]);
            }
            ctaUrl = `${baseUrl}/deal-invite?token=${rawDealToken}`;
          } catch (tokErr) {
            console.warn('[broker-fixtures] Error creating guest deal room token:', tokErr);
            ctaUrl = `${baseUrl}/deal-invite`;
          }
        }

        const agreedRate = Number(updated.client_offer_rate_usd || updated.freight_rate_usd || 0);
        const rateBasisLabel = updated.rate_basis === 'LUMPSUM' ? 'Lumpsum' : 'MT';
        const ctaBtnLabel = isClientRegistered
          ? 'Abrir Operación en SeaCharter Core PRO'
          : 'Ver Bóveda NDA y Estado de la Operación';

        // ZERO-LEAK: Strictly NO shipowner name, email or vessel details
        const emailHtml = `
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>Bóveda NDA Desbloqueada · Confirmación On Subs</title>
</head>
<body style="margin: 0; padding: 0; background-color: #F1F5F9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1E293B;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F1F5F9; padding: 32px 16px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #FFFFFF; border-radius: 14px; overflow: hidden; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.08); border: 1px solid #E2E8F0;">
          <tr>
            <td style="background-color: #0B1F3A; padding: 26px 32px; text-align: center;">
              <h1 style="color: #FFFFFF; margin: 0; font-size: 20px; font-weight: 700; letter-spacing: -0.01em;">
                SeaCharter Core <span style="background: #FFFFFF; color: #0B1F3A; font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: 9999px; vertical-align: middle; text-transform: uppercase;">PRO</span>
              </h1>
              <p style="color: #94A3B8; margin: 8px 0 0; font-size: 12px; font-weight: 500; letter-spacing: 0.02em;">
                Bóveda NDA Desbloqueada · Operación Confirmada On Subs
              </p>
            </td>
          </tr>

          <tr>
            <td style="padding: 32px 32px 24px;">
              <p style="font-size: 15px; color: #0F172A; margin: 0 0 14px; font-weight: 600;">
                Estimado/a ${escapeHtml(targetClientName)},
              </p>
              <p style="font-size: 13px; line-height: 1.6; color: #334155; margin: 0 0 20px;">
                El Chartering Desk ha validado formalmente su aceptación de flete en sujeto (<em>On Subs</em>) para la oferta <strong style="color: #0B1F3A;">OFF-${updated.id}</strong>. Conforme al protocolo de confidencialidad, la Bóveda NDA ha sido abierta para avanzar hacia la emisión del borrador de Recap y nominación del buque.
              </p>

              <!-- DETALLES DE LA OPERACIÓN ON SUBS -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #F8FAFC; border: 1px solid #CBD5E1; border-radius: 10px; padding: 16px 20px; margin-bottom: 20px;">
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Referencia:</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0B1F3A; font-weight: 700; text-align: right;">OFF-${updated.id}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Ruta:</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 700; text-align: right;">${updated.load_port || 'POL'} ➔ ${updated.discharge_port || 'POD'}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Mercancía:</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${updated.cargo_type || 'Carga General'}</td>
                </tr>
                <tr>
                  <td style="padding: 5px 0; font-size: 12px; color: #64748B; font-weight: 600; text-transform: uppercase;">Cantidad:</td>
                  <td style="padding: 5px 0; font-size: 13px; color: #0F172A; font-weight: 600; text-align: right;">${updated.quantity_mt ? Number(updated.quantity_mt).toLocaleString() + ' MT' : 'A convenir'}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0 5px; border-top: 1px solid #E2E8F0; font-size: 12px; color: #1E293B; font-weight: 700; text-transform: uppercase;">Tarifa Pactada (On Subs):</td>
                  <td style="padding: 8px 0 5px; border-top: 1px solid #E2E8F0; font-size: 17px; color: #047857; font-weight: 800; text-align: right; font-family: monospace;">
                    $${agreedRate.toFixed(2)} <span style="font-size: 11px; color: #475569; font-weight: 700;">/ ${rateBasisLabel}</span>
                  </td>
                </tr>
              </table>

              <!-- DATOS DEL BRÓKER IDENTIFICADO -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #EEF2FF; border: 1px solid #C7D2FE; border-radius: 10px; padding: 16px 20px; margin-bottom: 24px;">
                <tr>
                  <td colspan="2" style="padding-bottom: 10px; font-size: 12px; color: #312E81; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em;">
                    Bróker de Fletamentos a Cargo:
                  </td>
                </tr>
                <tr>
                  <td style="padding: 4px 0; font-size: 12px; color: #4338CA; font-weight: 600;">Mesa / Empresa:</td>
                  <td style="padding: 4px 0; font-size: 13px; color: #1E1B4B; font-weight: 700; text-align: right;">${escapeHtml(activeBrokerName)}</td>
                </tr>
                ${activeBrokerContact ? `<tr>
                  <td style="padding: 4px 0; font-size: 12px; color: #4338CA; font-weight: 600;">Bróker Designado:</td>
                  <td style="padding: 4px 0; font-size: 13px; color: #1E1B4B; font-weight: 700; text-align: right;">${escapeHtml(activeBrokerContact)}</td>
                </tr>` : ''}
                <tr>
                  <td style="padding: 4px 0; font-size: 12px; color: #4338CA; font-weight: 600;">Email Corporativo:</td>
                  <td style="padding: 4px 0; font-size: 12px; color: #1E40AF; font-weight: 700; text-align: right; font-family: monospace;">
                    <a href="mailto:${escapeHtml(activeBrokerEmail)}" style="color: #1E40AF; text-decoration: underline;">${escapeHtml(activeBrokerEmail)}</a>
                  </td>
                </tr>
                ${activeBrokerPhone ? `<tr>
                  <td style="padding: 4px 0; font-size: 12px; color: #4338CA; font-weight: 600;">Teléfono:</td>
                  <td style="padding: 4px 0; font-size: 12px; color: #1E1B4B; font-weight: 700; text-align: right; font-family: monospace;">${escapeHtml(activeBrokerPhone)}</td>
                </tr>` : ''}
              </table>

              <!-- BOTÓN CTA -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="margin-bottom: 24px;">
                <tr>
                  <td align="center">
                    <a href="${ctaUrl}" style="display: inline-block; background-color: #047857; color: #FFFFFF; font-size: 14px; font-weight: 700; text-decoration: none; padding: 14px 28px; border-radius: 8px; box-shadow: 0 4px 12px rgba(4,120,87,0.3); text-align: center;">
                      ${ctaBtnLabel} ➔
                    </a>
                  </td>
                </tr>
              </table>

              <div style="border-top: 1px solid #E2E8F0; padding-top: 16px;">
                <p style="font-size: 11px; color: #64748B; line-height: 1.5; margin: 0;">
                  <strong>Aviso de Confidencialidad:</strong> La identidad y condiciones comerciales están protegidas bajo el acuerdo de confidencialidad (NDA). Queda estrictamente prohibido el contacto directo no coordinado por la mesa de fletamento autorizada.
                </p>
              </div>
            </td>
          </tr>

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
</html>`.trim();

        const resendApiKey = process.env.RESEND_API_KEY;
        const resendFromEmail = process.env.RESEND_FROM_EMAIL || 'SeaCharter Core PRO <onboarding@resend.dev>';
        let emailSent = false;
        let emailError: string | null = null;
        let resendMessageId: string | null = null;

        if (resendApiKey && targetClientEmail) {
          try {
            const resendRes = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${resendApiKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                from: resendFromEmail,
                to: [targetClientEmail],
                subject: `Bóveda NDA Desbloqueada · Confirmación On Subs: OFF-${updated.id} (${updated.load_port || 'POL'} ➔ ${updated.discharge_port || 'POD'})`,
                html: emailHtml,
              }),
            });

            if (resendRes.ok) {
              const resendData = await resendRes.json().catch(() => ({}));
              emailSent = true;
              resendMessageId = resendData?.id || null;
            } else {
              const errBody = await resendRes.json().catch(() => ({}));
              emailError = errBody?.message || `Resend HTTP ${resendRes.status}`;
              console.warn('[broker-fixtures] Resend API notice:', emailError);
            }
          } catch (emailErr: any) {
            emailError = emailErr?.message || 'Error en conexión con Resend';
            console.warn('[broker-fixtures] Resend fetch error:', emailError);
          }
        }

        return Response.json({
          success: true,
          ok: true,
          fixture: updated,
          nda_unlocked_at: updated.nda_unlocked_at || nowIso,
          email_sent: emailSent,
          email_error: emailError,
          resend_message_id: resendMessageId,
          mutual_contacts: {
            charterer: {
              company_name: chartererCompanyName,
              contact_name: chartererContactName,
              contact_email: chartererContactEmail,
              contact_phone: updated.counterparty_phone || null,
            },
            owner: {
              company_name: ownerCompanyName,
              contact_email: ownerContactEmail,
              vessel_name: updated.linked_vessel_name || updated.vessel_name || 'TBN',
              vessel_imo: updated.linked_vessel_imo || updated.vessel_imo || null,
            },
            broker: {
              name: activeBrokerName,
              contact_name: activeBrokerContact || null,
              email: activeBrokerEmail,
              phone: activeBrokerPhone || null,
            },
          },
        }, {
          status: 200,
          headers: {
            ...headers,
            'Cache-Control': 'no-store',
          },
        });
      }
    }

    const bridgeRes = await fetch(upstreamUrl, {
      method: request.method,
      headers,
      body: rawBody || undefined,
      signal: AbortSignal.timeout(4000),
    });

    const bridgeData = await bridgeRes.json().catch(() => ({ success: bridgeRes.ok }));

    // Sync to local broker_fixtures table if present
    if (bodyJson.id && request.method === 'PATCH') {
      const targetId = String(bodyJson.id).trim();
      const numericId = targetId.replace(/^OFF[-_]?/i, '').replace(/^FIX[-_]?/i, '');

      // Ensure columns exist on broker_fixtures table individually for maximum engine compatibility
      const colsToAdd = [
        'vessel_name text',
        'vessel_imo text',
        'vessel_dwt numeric',
        'linked_vessel_name text',
        'linked_vessel_imo text',
        'owner_name text',
        'linked_owner_name text',
        'freight_rate_usd numeric',
        'rate_basis text',
        'owner_quoted_rate_usd numeric',
        'owner_quote_notes text',
        'blind_status text',
        'status text',
        'notes text',
        'reference text',
        'fixture_reference text',
      ];
      for (const col of colsToAdd) {
        try {
          await pool.query(`ALTER TABLE broker_fixtures ADD COLUMN IF NOT EXISTS ${col};`);
        } catch (_) {}
      }

      const vName = bodyJson.vessel_name ?? bodyJson.linked_vessel_name ?? null;
      const vImo = bodyJson.vessel_imo ?? bodyJson.linked_vessel_imo ?? null;
      const vDwt = bodyJson.vessel_dwt != null && !isNaN(Number(bodyJson.vessel_dwt)) ? Number(bodyJson.vessel_dwt) : null;
      const oName = bodyJson.owner_name ?? bodyJson.linked_owner_name ?? null;
      const fRate = bodyJson.freight_rate_usd != null && !isNaN(Number(bodyJson.freight_rate_usd)) 
        ? Number(bodyJson.freight_rate_usd) 
        : (bodyJson.owner_quoted_rate_usd != null && !isNaN(Number(bodyJson.owner_quoted_rate_usd)) 
            ? Number(bodyJson.owner_quoted_rate_usd) 
            : (bodyJson.freight_rate != null && !isNaN(Number(bodyJson.freight_rate)) ? Number(bodyJson.freight_rate) : null));
      const fBasis = bodyJson.rate_basis ?? null;
      const qNotes = bodyJson.owner_quote_notes ?? bodyJson.notes ?? null;
      const bStatus = bodyJson.blind_status ?? null;
      const fStatus = bodyJson.status ?? null;

      try {
        const updateRes = await pool.query(`
          UPDATE broker_fixtures
          SET 
            vessel_name = COALESCE($1, vessel_name),
            linked_vessel_name = COALESCE($1, linked_vessel_name, vessel_name),
            vessel_imo = COALESCE($2, vessel_imo),
            linked_vessel_imo = COALESCE($2, linked_vessel_imo, vessel_imo),
            linked_owner_name = COALESCE($3, linked_owner_name),
            freight_rate_usd = COALESCE($4, freight_rate_usd),
            owner_quoted_rate_usd = COALESCE($4, owner_quoted_rate_usd, freight_rate_usd),
            rate_basis = COALESCE($5, rate_basis),
            owner_quote_notes = COALESCE($6, owner_quote_notes),
            blind_status = COALESCE($7, blind_status),
            status = COALESCE($8, status),
            updated_at = NOW()
          WHERE id::text = $9::text
             OR id::text = $10::text
          RETURNING *;
        `, [
          vName,
          vImo,
          oName,
          fRate,
          fBasis,
          qNotes,
          bStatus,
          fStatus,
          targetId,
          numericId,
        ]);

        if (updateRes.rows && updateRes.rows.length > 0) {
          // Intentar actualizar columnas opcionales si existen en el esquema sin romper
          if (oName) {
            try {
              await pool.query(`UPDATE broker_fixtures SET owner_name = COALESCE($1, owner_name) WHERE id::text = $2::text OR id::text = $3::text;`, [oName, targetId, numericId]);
            } catch (_) {}
          }
          if (vDwt != null) {
            try {
              await pool.query(`UPDATE broker_fixtures SET vessel_dwt = COALESCE($1, vessel_dwt) WHERE id::text = $2::text OR id::text = $3::text;`, [vDwt, targetId, numericId]);
            } catch (_) {}
          }

          // Fire-and-forget sync to upstream DataBridge
          try {
            fetch(upstreamUrl, {
              method: 'PATCH',
              headers,
              body: rawBody || undefined,
              signal: AbortSignal.timeout(2000),
            }).catch(() => {});
          } catch (_) {}

          return Response.json({
            success: true,
            ok: true,
            fixture: updateRes.rows[0],
          }, {
            status: 200,
            headers: {
              ...headers,
              'Cache-Control': 'no-store',
            },
          });
        }
      } catch (localUpdateErr) {
        console.warn('[broker-fixtures] Error updating local broker_fixtures:', localUpdateErr);
      }
    }

    return Response.json(bridgeData, {
      status: bridgeRes.status || 200,
      headers: {
        ...headers,
        'Cache-Control': 'no-store',
      },
    });
  } catch (proxyErr: any) {
    console.warn('[broker-fixtures] Proxy error:', proxyErr);
    return Response.json({
      success: false,
      error: proxyErr?.message || 'Error communicating with DataBridge broker-fixtures service',
    }, {
      status: 502,
      headers,
    });
  }
};

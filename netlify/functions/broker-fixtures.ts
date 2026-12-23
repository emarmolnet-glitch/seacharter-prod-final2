import type { Config, Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { buildSanitizedMandateProof } from './lib/mandateProofZeroLeak.mjs';

export const config: Config = {
  path: ['/api/broker-fixtures', '/api/broker-fixtures/*'],
};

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
            timeline_events_json: f.timeline_events_json || [],
            created_at: f.created_at || new Date().toISOString(),
          };

          if (!fixId && !chartererCargoId) return enriched;

          // 1. Owner quote reconciliation
          try {
            const inqRes = await pool.query(`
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

            if (inqRes.rows.length > 0) {
              const inq = inqRes.rows[0];
              const snapshot = inq.vetting_snapshot_json || {};
              const ownerDec = snapshot.ownerDecision || {};

              const isOwnerQuoted =
                inq.status === 'QUOTED_TO_BROKER' ||
                ownerDec.decision === 'QUOTED_TO_BROKER' ||
                inq.counter_offer_rate != null ||
                ownerDec.quoteFreightUsd != null;

              if (isOwnerQuoted) {
                const rate = inq.counter_offer_rate ?? ownerDec.quoteFreightUsd ?? null;
                const notes = inq.counter_offer_notes || ownerDec.notes || 'Cotización formal recibida del armador.';
                const vesselName = ownerDec.vesselName || inq.vessel_name || f.linked_vessel_name || f.vessel_name || 'TBN';
                const vesselImo = ownerDec.selectedImo || inq.imo_number || f.linked_vessel_imo || f.vessel_imo || null;
                const quotedAt = inq.counter_offer_at || ownerDec.decidedAt || new Date().toISOString();

                enriched = {
                  ...enriched,
                  blind_status: 'owner_quoted',
                  owner_confirmation_status: 'OWNER_QUOTED',
                  owner_quoted_rate_usd: enriched.owner_quoted_rate_usd ?? (rate != null ? Number(rate) : null),
                  owner_quote_notes: enriched.owner_quote_notes || notes,
                  linked_vessel_name: enriched.linked_vessel_name || vesselName,
                  linked_vessel_imo: enriched.linked_vessel_imo || vesselImo,
                  ownerQuote: {
                    rate: rate != null ? Number(rate) : null,
                    vesselName,
                    vesselImo,
                    notes,
                    quotedAt,
                    status: 'QUOTED_TO_BROKER',
                  },
                };
              }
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
                mandateProof: sanitizedMandateProof,
              };
            } else if (enriched.mandateProof) {
              enriched = {
                ...enriched,
                has_mandate_proof: enriched.has_mandate_proof ?? Boolean(enriched.mandateProof.hasMandate),
                mandate_status: enriched.mandate_status ?? enriched.mandateProof.status ?? null,
                mandate_doc_sha256: enriched.mandate_doc_sha256 ?? enriched.mandateProof.custodyHash ?? null,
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
    const bridgeRes = await fetch(upstreamUrl, {
      method: request.method,
      headers,
      body: rawBody || undefined,
      signal: AbortSignal.timeout(4000),
    });

    const bridgeData = await bridgeRes.json().catch(() => ({ success: bridgeRes.ok }));

    // Sync to local broker_fixtures table if present
    if (bodyJson.id && request.method === 'PATCH') {
      try {
        await pool.query(`
          UPDATE broker_fixtures
          SET 
            owner_quoted_rate_usd = COALESCE($1, owner_quoted_rate_usd),
            owner_quote_notes = COALESCE($2, owner_quote_notes),
            linked_vessel_name = COALESCE($3, linked_vessel_name),
            linked_vessel_imo = COALESCE($4, linked_vessel_imo),
            blind_status = COALESCE($5, blind_status),
            status = COALESCE($6, status)
          WHERE id::text = $7::text;
        `, [
          bodyJson.owner_quoted_rate_usd ?? null,
          bodyJson.owner_quote_notes ?? null,
          bodyJson.linked_vessel_name ?? null,
          bodyJson.linked_vessel_imo ?? null,
          bodyJson.blind_status ?? null,
          bodyJson.status ?? null,
          String(bodyJson.id),
        ]);
      } catch (_) {}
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

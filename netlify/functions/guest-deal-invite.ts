import type { Context } from '@netlify/functions';
import crypto from 'crypto';
import { getPool } from '../../db/index.js';
import { formatVesselDisplayName, resolveFixtureMandateVerified } from './lib/mandateProofZeroLeak.mjs';
import { buildRoleSafeCpDocument } from './lib/cpDocumentBuilder.mjs';
import { emitReputationEvent, fetchReputationSummary } from './_shared/databridge-reputation.js';

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(String(raw || '').trim()).digest('hex');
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

function parseOrPreserveRate(val: any): number | string | null {
  if (val == null || val === '') return null;
  if (typeof val === 'number') return isNaN(val) ? null : val;
  const str = String(val).trim();
  if (!str) return null;
  const num = Number(str);
  if (!isNaN(num)) return num;
  return str;
}

function formatLaycanRange(from: any, to: any): string | null {
  const safeFrom = formatSafeIsoDate(from);
  const safeTo = formatSafeIsoDate(to);
  if (safeFrom && safeTo) {
    return `${safeFrom} - ${safeTo}`;
  }
  if (safeFrom) return safeFrom;
  if (safeTo) return safeTo;
  return null;
}

export default async (request: Request, _context: Context) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const pool = getPool();
  const url = new URL(request.url);

  // ---------------------------------------------------------------------------
  // GET /api/guest-deal-invite?token=...
  // ---------------------------------------------------------------------------
  if (request.method === 'GET') {
    const rawToken = url.searchParams.get('token');
    if (!rawToken || !rawToken.trim()) {
      return Response.json(
        { ok: false, error: 'Enlace inválido, agotado o caducado.' },
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const token_hash = hashToken(rawToken);

    try {
      // 1. Validate token in guest_invites with invite_type = 'DEAL_ROOM'
      const invRes = await pool.query(
        `SELECT * FROM guest_invites WHERE token_hash = $1 AND invite_type = 'DEAL_ROOM' LIMIT 1;`,
        [token_hash]
      );

      if (!invRes.rows || invRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Enlace inválido, agotado o caducado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const invite = invRes.rows[0];

      if (invite.status === 'REVOKED' || invite.status === 'EXPIRED') {
        return Response.json(
          { ok: false, error: 'Este enlace ha expirado o ha sido revocado.' },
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

      // Mark OPENED if SENT (does not increment use_count)
      try {
        await pool.query(
          `UPDATE guest_invites
           SET opened_at = COALESCE(opened_at, NOW()),
               status = CASE WHEN status = 'SENT' THEN 'OPENED' ELSE status END
           WHERE id = $1;`,
          [invite.id]
        );
      } catch (markErr) {
        console.warn('[guest-deal-invite] Note updating opened_at:', markErr);
      }

      // 2. Resolve fixture from broker_fixtures
      const fixtureId = invite.expediente_id;
      const fixRes = await pool.query(
        `SELECT * FROM broker_fixtures
         WHERE id::text = $1
            OR deal_invite_id = $2
         ORDER BY id DESC LIMIT 1;`,
        [String(fixtureId), invite.id]
      );

      if (!fixRes.rows || fixRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Expediente comercial no encontrado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const fixture = fixRes.rows[0];

      // 3. Resolve linked cargo from open_cargoes or charter_dossiers
      const rawCargoRef = fixture.charterer_cargo_id || fixture.expediente_id || '';
      const cleanCargoNum = String(rawCargoRef).replace(/^CRG-/i, '').trim();
      const cargoRef = cleanCargoNum ? (cleanCargoNum.startsWith('CRG-') ? cleanCargoNum : `CRG-${cleanCargoNum}`) : `CRG-${fixture.id}`;

      let cargoData: any = {
        ref: cargoRef,
        commodity: fixture.cargo_type || 'Carga General',
        tonnage: fixture.quantity_mt != null ? Number(fixture.quantity_mt) : null,
        pol: fixture.load_port || 'POL',
        pod: fixture.discharge_port || 'POD',
        laycan: formatLaycanRange(fixture.laycan_start, fixture.laycan_end),
        terms: 'FIOST 1/1',
        load_rate: null,
        discharge_rate: null,
        created_at: fixture.created_at,
      };

      let parentInviteId: number | null = null;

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
          cargoData = {
            ref: cargoRef,
            commodity: cRow.commodity || cargoData.commodity,
            tonnage: cRow.tonnage != null ? Number(cRow.tonnage) : cargoData.tonnage,
            pol: cRow.pol_name || cargoData.pol,
            pod: cRow.pod_name || cargoData.pod,
            laycan: formatLaycanRange(cRow.laycan_from, cRow.laycan_to) || cargoData.laycan,
            terms: cRow.terms || cargoData.terms,
            load_rate: parseOrPreserveRate(cRow.load_rate),
            discharge_rate: parseOrPreserveRate(cRow.discharge_rate),
            created_at: cRow.created_at || cargoData.created_at,
          };
          if (cRow.invite_id) {
            parentInviteId = cRow.invite_id;
          }
        }
      } catch (cargoErr) {
        console.warn('[guest-deal-invite] Note resolving open_cargoes:', cargoErr);
      }

      if (!parentInviteId && fixture.invite_id) {
        parentInviteId = fixture.invite_id;
      }

      // 4. Resolve parent invite (SUBMIT_CARGO) opportunities count
      let opportunities = { used: 1, max: 10, remaining: 9 };
      let parentInviteCreatedAt: string | Date = new Date(Date.now() - 3600000);
      let parentInviteRow: any = null;

      if (parentInviteId) {
        try {
          const pInvRes = await pool.query(
            `SELECT id, created_at, max_uses, use_count FROM guest_invites WHERE id = $1 AND invite_type = 'SUBMIT_CARGO' LIMIT 1;`,
            [parentInviteId]
          );
          if (pInvRes.rows && pInvRes.rows.length > 0) {
            parentInviteRow = pInvRes.rows[0];
          }
        } catch (pErr) {
          console.warn('[guest-deal-invite] Note resolving parent invite by id:', pErr);
        }
      }

      if (!parentInviteRow && invite.invited_email) {
        try {
          const fbInvRes = await pool.query(
            `SELECT id, created_at, max_uses, use_count FROM guest_invites WHERE LOWER(invited_email) = LOWER($1) AND invite_type = 'SUBMIT_CARGO' ORDER BY id DESC LIMIT 1;`,
            [invite.invited_email]
          );
          if (fbInvRes.rows && fbInvRes.rows.length > 0) {
            parentInviteRow = fbInvRes.rows[0];
          }
        } catch (fbErr) {
          console.warn('[guest-deal-invite] Note resolving parent invite by email:', fbErr);
        }
      }

      if (parentInviteRow) {
        const max = parentInviteRow.max_uses || 10;
        const used = parentInviteRow.use_count || 1;
        opportunities = {
          used,
          max,
          remaining: Math.max(0, max - used),
        };
        if (parentInviteRow.created_at) {
          parentInviteCreatedAt = parentInviteRow.created_at;
        }
      }

      // 5. Blind offer data (ZERO-LEAK: NEVER return counterparty_name, counterparty_email, vessel_name or vessel_imo)
      const offerData = {
        offer_ref: `OFF-${fixture.id}`,
        rate_usd: fixture.client_offer_rate_usd != null ? Number(fixture.client_offer_rate_usd) : (fixture.freight_rate_usd != null ? Number(fixture.freight_rate_usd) : null),
        rate_basis: fixture.rate_basis || 'PER_MT',
        terms: cargoData.terms || 'FIOST 1/1',
        validity_hours: 48,
        notes: fixture.client_offer_notes || '',
        sent_at: fixture.client_offer_sent_at || fixture.created_at,
        response_status: fixture.client_response_status || 'PENDING',
        counter_rate_usd: fixture.client_counter_rate_usd != null ? Number(fixture.client_counter_rate_usd) : null,
        counter_notes: fixture.client_counter_notes || null,
        responded_at: fixture.client_responded_at || null,
      };

      // 6. Assemble Timeline Milestones
      const timeline: any[] = [];

      // Milestone 1: Invitation Sent
      timeline.push({
        id: 'INVITE_SENT',
        step: 1,
        title: 'Invitación de Cortesía Emitida',
        description: `Invitación de cortesía con saldo de ${opportunities.max} operaciones concedida por SeaCharter Core PRO.`,
        at: parentInviteCreatedAt,
        badge: 'Iniciado',
        status: 'COMPLETED',
      });

      // Milestone 2: Cargo Submitted
      timeline.push({
        id: 'CARGO_SUBMITTED',
        step: 2,
        title: `Mandato Publicado (${cargoRef})`,
        description: `Requerimiento de transporte marítimo ${cargoData.pol} ➔ ${cargoData.pod} (${cargoData.commodity}, ${cargoData.tonnage ? Number(cargoData.tonnage).toLocaleString() + ' MT' : ''}) registrado en Bóveda Comercial.`,
        at: cargoData.created_at,
        badge: 'Publicado',
        status: 'COMPLETED',
      });

      // Milestone 3: Blind Offer Sent
      timeline.push({
        id: 'OFFER_RECEIVED',
        step: 3,
        title: 'Oferta Comercial Recibida',
        description: `El Chartering Desk ha emitido una propuesta en firme bajo protocolo de doble ciego a $${Number(offerData.rate_usd || 0).toFixed(2)} / ${offerData.rate_basis === 'LUMPSUM' ? 'Lumpsum' : 'MT'}.`,
        at: offerData.sent_at,
        badge: 'Oferta Firme',
        status: 'COMPLETED',
      });

      // Milestone 4: Client Response
      if (offerData.response_status === 'ACCEPTED_ON_SUBS') {
        timeline.push({
          id: 'CLIENT_RESPONSE',
          step: 4,
          title: 'Oferta Aceptada (Subject to Recap)',
          description: 'Ha aceptado la propuesta comercial. La operación avanza a fase Bóveda NDA y preparación de Recap contractualmente vinculante.',
          at: offerData.responded_at || new Date().toISOString(),
          badge: 'Aceptado On Subs',
          status: 'COMPLETED',
          action_result: 'ACCEPTED',
        });
      } else if (offerData.response_status === 'COUNTER_OFFER') {
        timeline.push({
          id: 'CLIENT_RESPONSE',
          step: 4,
          title: `Contraoferta Transmitida ($${Number(offerData.counter_rate_usd || 0).toFixed(2)}/MT)`,
          description: `Ha remitido una contraoferta al Chartering Desk: "${offerData.counter_notes || 'Tarifa objetivo ajustada'}". El bróker está negociando con el armador.`,
          at: offerData.responded_at || new Date().toISOString(),
          badge: 'En Negociación',
          status: 'COMPLETED',
          action_result: 'COUNTER',
        });
      } else if (offerData.response_status === 'DECLINED') {
        timeline.push({
          id: 'CLIENT_RESPONSE',
          step: 4,
          title: 'Propuesta Declinada',
          description: 'Ha declinado esta propuesta de flete. Puede solicitar nuevas cotizaciones o publicar nuevos mandatos con su saldo disponible.',
          at: offerData.responded_at || new Date().toISOString(),
          badge: 'Declinada',
          status: 'COMPLETED',
          action_result: 'DECLINED',
        });
      } else {
        timeline.push({
          id: 'CLIENT_RESPONSE',
          step: 4,
          title: 'Pendiente de Decisión del Cliente',
          description: 'Revise las condiciones comerciales y seleccione Aceptar (On Subs), Contraofertar o Declinar.',
          at: null,
          badge: 'Pendiente',
          status: 'IN_PROGRESS',
        });
      }

      // Milestone 5: NDA Unlocked / Broker Identified
      let brokerContact: any = null;
      const isNdaUnlocked = Boolean(fixture.nda_unlocked_at) || fixture.blind_status === 'broker_identified_unlocked';

      if (isNdaUnlocked) {
        let events: any[] = [];
        try {
          events = Array.isArray(fixture.timeline_events_json)
            ? fixture.timeline_events_json
            : (typeof fixture.timeline_events_json === 'string' ? JSON.parse(fixture.timeline_events_json || '[]') : []);
        } catch (_) {}

        const unlockEv = events.slice().reverse().find((e: any) => e.type === 'NDA_UNLOCKED');

        const rawCompany = unlockEv?.broker_name ? String(unlockEv.broker_name).trim() : '';
        const rawContact = unlockEv?.broker_contact_name ? String(unlockEv.broker_contact_name).trim() : '';
        const rawEmail = unlockEv?.broker_email ? String(unlockEv.broker_email).trim() : '';
        const rawPhone = unlockEv?.broker_phone ? String(unlockEv.broker_phone).trim() : '';

        if (rawCompany || rawContact || rawEmail || rawPhone) {
          brokerContact = {
            company_name: rawCompany,
            contact_name: rawContact,
            email: rawEmail,
            phone: rawPhone,
          };
        } else {
          brokerContact = null;
        }

        timeline.push({
          id: 'NDA_UNLOCKED',
          step: 5,
          title: 'Bóveda NDA Desbloqueada · Bróker Identificado',
          description: 'El Chartering Desk ha validado su aceptación On Subs y ha iniciado la fase de Recap y Nominación.',
          at: fixture.nda_unlocked_at || (unlockEv?.at || new Date().toISOString()),
          badge: 'Bóveda Abierta',
          status: 'COMPLETED',
        });
      }

      // 7. Resolve Final Recap (ZERO-LEAK: Only if NDA is unlocked and Final Recap was sent)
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
        console.warn('[guest-deal-invite] Note querying fixture_recaps:', frErr);
      }

      const hasFinalRecapStage =
        Boolean(fixture.final_recap_sent_at) ||
        (activeRecapRow && [
          'FINAL_RECAP_SENT_TO_CHARTERER',
          'RECAP_ACCEPTED_BY_CHARTERER',
          'CP_DRAFT_READY',
          'CP_SENT_FOR_VERIFICATION',
          'CP_FINAL_ISSUED',
        ].includes(activeRecapRow.workflow_stage));

      let finalRecapData: any = null;

      if (isNdaUnlocked && hasFinalRecapStage) {
        const frJson = activeRecapRow?.final_recap_json || {};
        const opJson = activeRecapRow?.owner_proposal_json || {};
        const bdJson = activeRecapRow?.broker_draft_json || {};

        const effectiveVesselName =
          fixture.vessel_name ||
          fixture.linked_vessel_name ||
          frJson.vesselName ||
          opJson.vesselName ||
          'TBN (Buque Nominado)';

        const effectiveVesselImo =
          fixture.vessel_imo ||
          fixture.linked_vessel_imo ||
          frJson.vesselImo ||
          opJson.vesselImo ||
          null;

        const effectiveEtaPol =
          fixture.eta_pol ||
          frJson.etaPol ||
          opJson.etaPol ||
          null;

        const effectiveLaycan =
          formatLaycanRange(fixture.laycan_start, fixture.laycan_end) ||
          frJson.laycan ||
          bdJson.laycan ||
          cargoData.laycan ||
          'A convenir';

        const effectiveTerms =
          frJson.terms ||
          bdJson.terms ||
          fixture.terms ||
          cargoData.terms ||
          'FIOST 1/1';

        const effectiveLaytimeTerms =
          frJson.laytimeTerms ||
          bdJson.laytimeTerms ||
          'SHINC';

        const rawLoadRate = frJson.loadRate ?? bdJson.loadRate ?? cargoData.load_rate ?? null;
        const effectiveLoadRate = parseOrPreserveRate(rawLoadRate);

        const rawDischRate = frJson.dischargeRate ?? bdJson.dischargeRate ?? cargoData.discharge_rate ?? null;
        const effectiveDischargeRate = parseOrPreserveRate(rawDischRate);

        const effectiveDemurrage =
          frJson.demurrageRateUsd != null ? Number(frJson.demurrageRateUsd) : (bdJson.demurrageRateUsd != null ? Number(bdJson.demurrageRateUsd) : null);

        const effectiveDespatch =
          frJson.despatchRateUsd != null ? Number(frJson.despatchRateUsd) : (bdJson.despatchRateUsd != null ? Number(bdJson.despatchRateUsd) : null);

        const effectiveLawArbitration =
          frJson.lawArbitration ||
          bdJson.lawArbitration ||
          'English Law / LMAA London Arbitration';

        const effectiveRateUsd =
          fixture.client_offer_rate_usd != null
            ? Number(fixture.client_offer_rate_usd)
            : (fixture.freight_rate_usd != null ? Number(fixture.freight_rate_usd) : (frJson.rateUsd != null ? Number(frJson.rateUsd) : null));

        const effectiveRateBasis =
          fixture.rate_basis ||
          frJson.rateBasis ||
          'PER_MT';

        const effectiveBrokerNotes =
          fixture.client_offer_notes ||
          frJson.brokerNotes ||
          frJson.notes ||
          '';

        const effectiveRecapText =
          activeRecapRow?.recap_text ||
          frJson.recapText ||
          null;

        const effectiveSentAt =
          fixture.final_recap_sent_at ||
          activeRecapRow?.sent_to_charterer_at ||
          null;

        finalRecapData = {
          vessel_name: effectiveVesselName,
          vessel_imo: effectiveVesselImo,
          eta_pol: effectiveEtaPol,
          laycan: effectiveLaycan,
          terms: effectiveTerms,
          laytime_terms: effectiveLaytimeTerms,
          load_rate: effectiveLoadRate,
          discharge_rate: effectiveDischargeRate,
          demurrage_rate_usd: effectiveDemurrage,
          despatch_rate_usd: effectiveDespatch,
          law_arbitration: effectiveLawArbitration,
          rate_usd: effectiveRateUsd,
          rate_basis: effectiveRateBasis,
          broker_notes: effectiveBrokerNotes,
          recap_text: effectiveRecapText,
          sent_at: effectiveSentAt,
          charterer_recap_status: fixture.charterer_recap_status || 'PENDING',
          charterer_recap_notes: fixture.charterer_recap_notes || null,
          charterer_recap_responded_at: fixture.charterer_recap_responded_at || null,
        };

        // Add Milestones to timeline
        timeline.push({
          id: 'FINAL_RECAP_SENT',
          step: 6,
          title: 'Fixture Recap Definitivo & Buque Nominado Emitido',
          description: `El Chartering Desk ha emitido el Fixture Recap Definitivo con el buque nominado ${effectiveVesselName}${effectiveVesselImo ? ` (IMO ${effectiveVesselImo})` : ''} para confirmación de cierre C/P.`,
          at: effectiveSentAt || new Date().toISOString(),
          badge: 'Recap Definitivo',
          status: 'COMPLETED',
        });

        if (finalRecapData.charterer_recap_status === 'CHARTERER_CONFIRMED') {
          timeline.push({
            id: 'CHARTERER_RECAP_RESPONSE',
            step: 7,
            title: 'Recap Definitivo Aceptado · Clean Fixture Confirmado',
            description: `Ha confirmado el Fixture Recap Definitivo y la nominación del buque. Expediente cerrado en firme y listo para emisión de Charter Party (C/P).${finalRecapData.charterer_recap_notes ? ` Notas: "${finalRecapData.charterer_recap_notes}"` : ''}`,
            at: finalRecapData.charterer_recap_responded_at || new Date().toISOString(),
            badge: 'Clean Fixture ✅',
            status: 'COMPLETED',
            action_result: 'CONFIRMED',
          });
        } else if (finalRecapData.charterer_recap_status === 'AMENDMENT_REQUESTED') {
          timeline.push({
            id: 'CHARTERER_RECAP_RESPONSE',
            step: 7,
            title: 'Enmiendas al Recap Solicitadas',
            description: `Ha solicitado ajustes al Recap Definitivo: "${finalRecapData.charterer_recap_notes || 'Revisión solicitada'}". El Chartering Desk está coordinando las correcciones.`,
            at: finalRecapData.charterer_recap_responded_at || new Date().toISOString(),
            badge: 'Enmienda Solicitada',
            status: 'COMPLETED',
            action_result: 'AMENDMENT_REQUESTED',
          });
        } else {
          timeline.push({
            id: 'CHARTERER_RECAP_RESPONSE',
            step: 7,
            title: 'Pendiente de Confirmación del Recap Definitivo',
            description: 'Revise el buque nominado y los términos del Fixture Recap Definitivo para confirmar el cierre comercial o solicitar enmiendas.',
            at: null,
            badge: 'Pendiente',
            status: 'IN_PROGRESS',
          });
        }
      }

      // Check mandate verification status
      let mandateVerified = false;
      try {
        mandateVerified = await resolveFixtureMandateVerified(pool, fixture);
      } catch (mErr) {
        console.warn('[guest-deal-invite] Error checking mandate verification:', mErr);
      }

      // 8. Resolve C/P Verification (ZERO-LEAK: Only if NDA is unlocked and stage is CP_SENT_FOR_VERIFICATION or CP_FINAL_ISSUED)
      let cpVerificationData: any = null;
      if (isNdaUnlocked && activeRecapRow && ['CP_SENT_FOR_VERIFICATION', 'CP_FINAL_ISSUED'].includes(activeRecapRow.workflow_stage)) {
        const contractRef = activeRecapRow.charter_party_number || `CP-${new Date().getFullYear()}-${fixture.id}`;
        const rawVessel =
          fixture.vessel_name ||
          fixture.linked_vessel_name ||
          activeRecapRow.final_recap_json?.vesselName ||
          activeRecapRow.owner_proposal_json?.vesselName ||
          'TBN (Buque Nominado)';
        const vName = formatVesselDisplayName(rawVessel);
        const vImo =
          fixture.vessel_imo ||
          fixture.linked_vessel_imo ||
          activeRecapRow.final_recap_json?.vesselImo ||
          activeRecapRow.owner_proposal_json?.vesselImo ||
          null;

        let cpStatus: 'PENDING' | 'VERIFIED' | 'REMARKS' = 'PENDING';
        if (activeRecapRow.charterer_cp_verified_at) {
          cpStatus = 'VERIFIED';
        } else if (activeRecapRow.charterer_cp_remarks) {
          cpStatus = 'REMARKS';
        }

        const cpRespondedAt = activeRecapRow.charterer_cp_verified_at || (activeRecapRow.charterer_cp_remarks ? (activeRecapRow.updated_at || null) : null);
        const bd = activeRecapRow.broker_draft_json || {};
        const frJson = activeRecapRow.final_recap_json || {};
        const cpJson = activeRecapRow.charter_party_json || {};

        // ZERO-LEAK Rate: Strictly charterer rate (client_offer_rate_usd, freight_rate_usd, final_recap_json.freightRateUsd - NEVER owner_quoted_rate_usd!)
        let chartererRateUsd: number | null = null;
        if (fixture.client_offer_rate_usd != null && Number(fixture.client_offer_rate_usd) > 0) {
          chartererRateUsd = Number(fixture.client_offer_rate_usd);
        } else if (fixture.freight_rate_usd != null && Number(fixture.freight_rate_usd) > 0) {
          chartererRateUsd = Number(fixture.freight_rate_usd);
        } else if (frJson.freightRateUsd != null && Number(frJson.freightRateUsd) > 0) {
          chartererRateUsd = Number(frJson.freightRateUsd);
        }

        const effectiveCpLaycan =
          formatLaycanRange(fixture.laycan_start, fixture.laycan_end) ||
          frJson.laycan ||
          bd.laycan ||
          cargoData.laycan ||
          'A convenir';

        const rawDemurrage =
          cpJson.demurrageRateUsd ??
          cpJson.demurrage_rate_usd ??
          cpJson.editorState?.demurrageRateUsd ??
          cpJson.editorState?.demurrage ??
          frJson.demurrageRateUsd ??
          bd.demurrageRateUsd ??
          null;
        const resolvedDemurrage = rawDemurrage != null && !isNaN(Number(rawDemurrage)) ? Number(rawDemurrage) : null;

        const rawDespatch =
          cpJson.despatchRateUsd ??
          cpJson.despatch_rate_usd ??
          cpJson.editorState?.despatchRateUsd ??
          cpJson.editorState?.despatch ??
          frJson.despatchRateUsd ??
          bd.despatchRateUsd ??
          null;
        const resolvedDespatch = rawDespatch != null && !isNaN(Number(rawDespatch)) ? Number(rawDespatch) : null;

        const chartererCpDocText = buildRoleSafeCpDocument({
          fixture,
          recapRow: activeRecapRow,
          role: 'CHARTERER',
          contractRef,
          vesselName: vName,
          vesselImo: vImo,
          laycan: effectiveCpLaycan,
          rateUsd: chartererRateUsd,
          rateBasis: fixture.rate_basis || frJson.rateBasis || bd.rateBasis || 'PER_MT',
          mandateVerified,
        });

        cpVerificationData = {
          contract_ref: contractRef,
          workflow_stage: activeRecapRow.workflow_stage,
          vessel_name: vName,
          vessel_imo: vImo,
          load_port: fixture.load_port || cargoData.pol || 'POL',
          discharge_port: fixture.discharge_port || cargoData.pod || 'POD',
          laycan: effectiveCpLaycan,
          rate_usd: chartererRateUsd,
          rate_basis: fixture.rate_basis || frJson.rateBasis || bd.rateBasis || 'PER_MT',
          terms: frJson.terms || bd.freightTerms || fixture.terms || 'FIOST 1/1',
          laytime_terms: bd.laytimeTerms || 'SHINC',
          demurrage_rate_usd: resolvedDemurrage,
          despatch_rate_usd: resolvedDespatch,
          law_arbitration: bd.lawArbitration || 'English Law, London Arbitration (LMAA Terms)',
          special_clauses: bd.specialClauses || cpJson.special_clauses || [],
          sent_at: activeRecapRow.cp_sent_for_verification_at || activeRecapRow.updated_at || fixture.created_at,
          status: cpStatus,
          remarks: activeRecapRow.charterer_cp_remarks || null,
          responded_at: cpRespondedAt,
          cp_document_text: chartererCpDocText,
        };

        timeline.push({
          id: 'CP_SENT_FOR_VERIFICATION',
          step: 8,
          title: 'Borrador C/P GENCON 94 Emitido para Verificación',
          description: `El Chartering Desk ha emitido el borrador C/P ${contractRef} para su verificación y aprobación bilateral.`,
          at: cpVerificationData.sent_at || new Date().toISOString(),
          badge: 'C/P en Verificación',
          status: 'COMPLETED',
        });

        if (cpStatus === 'VERIFIED') {
          timeline.push({
            id: 'CHARTERER_CP_VERIFICATION_RESPONSE',
            step: 9,
            title: 'Borrador C/P Aprobado por el Fletador',
            description: `Ha verificado y aprobado formalmente el clausulado del borrador C/P.${cpVerificationData.remarks ? ` Notas: "${cpVerificationData.remarks}"` : ''}`,
            at: cpRespondedAt || new Date().toISOString(),
            badge: 'Aprobado ✅',
            status: 'COMPLETED',
            action_result: 'VERIFIED',
          });
        } else if (cpStatus === 'REMARKS') {
          timeline.push({
            id: 'CHARTERER_CP_VERIFICATION_RESPONSE',
            step: 9,
            title: 'Observaciones al Borrador C/P Registradas',
            description: `Ha solicitado correcciones en el borrador C/P: "${cpVerificationData.remarks}". El Chartering Desk coordinará los ajustes necesarios.`,
            at: cpRespondedAt || new Date().toISOString(),
            badge: 'Observaciones ⚠️',
            status: 'COMPLETED',
            action_result: 'REMARKS',
          });
        }
      }

      // Counterparty trust summary (ZERO-LEAK: Only trust_rating, verification_tier, verified_events_count)
      let counterpartyTrust = null;
      const counterpartyEmail = fixture.recap_owner_email || fixture.owner_email || fixture.counterparty_email || null;
      if (counterpartyEmail) {
        try {
          const repSummary = await fetchReputationSummary({ email: counterpartyEmail });
          if (repSummary) {
            counterpartyTrust = {
              trust_rating: repSummary.trust_rating,
              verification_tier: repSummary.verification_tier,
              verified_events_count: repSummary.verified_events_count,
            };
          }
        } catch (repErr) {
          console.warn('[guest-deal-invite] Note fetching counterparty reputation summary:', repErr);
        }
      }

      return Response.json(
        {
          ok: true,
          company_name: invite.company_name,
          client_email: invite.invited_email,
          invited_email: invite.invited_email,
          invited_role: invite.invited_role || 'CHARTERER',
          opportunities,
          cargo: cargoData,
          offer: offerData,
          timeline,
          broker_contact: brokerContact,
          nda_unlocked: Boolean(isNdaUnlocked),
          final_recap: finalRecapData,
          cp_verification: cpVerificationData,
          mandate_verified: Boolean(mandateVerified),
          counterparty_trust: counterpartyTrust,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (err: any) {
      console.error('[guest-deal-invite] GET error:', err);
      return Response.json(
        { ok: false, error: err?.message || 'Error al recuperar los datos del cronograma.' },
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  // ---------------------------------------------------------------------------
  // POST /api/guest-deal-invite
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

    const { token, action, counter_rate_usd, counter_notes, notes, decision } = body;

    if (!token || !token.trim()) {
      return Response.json(
        { ok: false, error: 'Token de acceso obligatorio.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const validActions = ['ACCEPT', 'COUNTER', 'DECLINE', 'ACCEPT_FINAL_RECAP', 'REQUEST_FINAL_RECAP_AMENDMENT', 'VERIFY_CP_CHARTERER', 'UPLOAD_MANDATE'];
    if (!action || !validActions.includes(action)) {
      return Response.json(
        { ok: false, error: 'Acción no válida. Se requiere ACCEPT, COUNTER, DECLINE, ACCEPT_FINAL_RECAP, REQUEST_FINAL_RECAP_AMENDMENT, VERIFY_CP_CHARTERER o UPLOAD_MANDATE.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const token_hash = hashToken(token);

    try {
      const invRes = await pool.query(
        `SELECT * FROM guest_invites WHERE token_hash = $1 AND invite_type = 'DEAL_ROOM' LIMIT 1;`,
        [token_hash]
      );

      if (!invRes.rows || invRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Enlace no válido o expirado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const invite = invRes.rows[0];

      if (invite.status === 'REVOKED' || invite.status === 'EXPIRED') {
        return Response.json(
          { ok: false, error: 'Este enlace ha sido revocado o ha caducado.' },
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

      // Resolve fixture
      const fixRes = await pool.query(
        `SELECT * FROM broker_fixtures WHERE id::text = $1 OR deal_invite_id = $2 ORDER BY id DESC LIMIT 1;`,
        [String(invite.expediente_id), invite.id]
      );

      if (!fixRes.rows || fixRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Expediente comercial no encontrado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const fixture = fixRes.rows[0];

      // Manejo de subida opcional de mandato en bóveda
      if (action === 'UPLOAD_MANDATE') {
        const { file_name, mime_type, data_url } = body;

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
            { ok: false, error: 'Tipo de archivo no permitido. Solo se aceptan documentos PDF o imágenes PNG, JPEG o WEBP.' },
            { status: 400, headers: CORS_HEADERS }
          );
        }

        let buffer: Buffer;
        try {
          buffer = Buffer.from(base64Content, 'base64');
        } catch {
          return Response.json(
            { ok: false, error: 'Codificación base64 de archivo no válida.' },
            { status: 400, headers: CORS_HEADERS }
          );
        }

        if (buffer.length === 0 || buffer.length > 4 * 1024 * 1024) {
          return Response.json(
            { ok: false, error: 'El archivo debe tener un tamaño válido y menor a 4 MB.' },
            { status: 400, headers: CORS_HEADERS }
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
          [String(fixture.charterer_cargo_id || ''), String(fixture.id)]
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

          const targetInquiryId = isUuid(fixture.charterer_cargo_id)
            ? String(fixture.charterer_cargo_id).trim()
            : crypto.randomUUID();

          const polName = String(fixture.load_port || 'POL').trim();
          const podName = String(fixture.discharge_port || 'POD').trim();
          const cargoProduct = String(fixture.cargo_type || 'Carga General').trim();
          const cargoQtyMt = fixture.quantity_mt != null && !isNaN(Number(fixture.quantity_mt)) && Number(fixture.quantity_mt) > 0
            ? Number(fixture.quantity_mt)
            : 5000;
          const clientEmail = fixture.client_email ? String(fixture.client_email).trim() : (fixture.charterer_email ? String(fixture.charterer_email).trim() : (invite.invited_email ? String(invite.invited_email).trim() : null));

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
                  String(fixture.id), polName, podName, cargoProduct, cargoQtyMt,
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
                targetInquiryId, String(fixture.id), polName, podName, cargoProduct, cargoQtyMt,
                clientEmail, storedDataUrl, cleanFileName, sha256,
              ]
            );
          }

          if (!fixture.charterer_cargo_id) {
            await pool.query(
              `UPDATE broker_fixtures SET charterer_cargo_id = $1 WHERE id = $2;`,
              [targetInquiryId, fixture.id]
            );
          }
        }

        // Timeline event: MANDATE_UPLOADED_TO_VAULT
        const eventPayload = {
          type: 'MANDATE_UPLOADED_TO_VAULT',
          uploaded_by_role: 'CHARTERER',
          file_name: cleanFileName,
          sha256_prefix: sha256.slice(0, 12),
          at: new Date().toISOString(),
        };

        await pool.query(
          `UPDATE broker_fixtures
           SET timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $1::jsonb,
               updated_at = NOW()
           WHERE id = $2;`,
          [JSON.stringify([eventPayload]), fixture.id]
        );

        // Asynchronous DataBridge reputation event (non-blocking)
        try {
          await emitReputationEvent({
            event_type: 'MANDATE_VERIFIED',
            role: 'CHARTERER',
            expediente_ref: `OFF-${fixture.id}`,
            email: fixture.client_email || fixture.charterer_email || invite?.invited_email || null,
            company_name: fixture.client_name || fixture.charterer_name || invite?.company_name || null,
            metadata: {
              mandate_verified: true,
              sha256_prefix: sha256.slice(0, 12),
            },
          });
        } catch (repErr) {
          console.warn('[guest-deal-invite] Non-blocking reputation event error on UPLOAD_MANDATE:', repErr);
        }

        return Response.json(
          {
            ok: true,
            success: true,
            sha256,
            sha256_prefix: sha256.slice(0, 12),
            mandate_verified: true,
          },
          { status: 200, headers: CORS_HEADERS }
        );
      }

      // Manejo de acción de verificación C/P
      if (action === 'VERIFY_CP_CHARTERER') {
        const cleanDecision = (decision || body.status || '').toString().trim().toUpperCase();
        if (!['VERIFIED', 'REMARKS'].includes(cleanDecision)) {
          return Response.json(
            { ok: false, error: 'Decisión inválida. Se requiere VERIFIED o REMARKS.' },
            { status: 400, headers: CORS_HEADERS }
          );
        }

        const cleanNotes = notes ? String(notes).trim() : null;
        if (cleanDecision === 'REMARKS' && !cleanNotes) {
          return Response.json(
            { ok: false, error: 'Debe especificar las observaciones o ajustes solicitados en el borrador C/P.' },
            { status: 400, headers: CORS_HEADERS }
          );
        }

        const eventPayload = {
          type: 'CHARTERER_CP_VERIFICATION_RESPONSE',
          at: new Date().toISOString(),
          decision: cleanDecision,
          notes: cleanNotes || null,
          party: 'CHARTERER',
          client_email: invite.invited_email,
        };

        await pool.query(
          `UPDATE broker_fixtures
           SET timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $1::jsonb,
               updated_at = NOW()
           WHERE id = $2;`,
          [
            JSON.stringify([eventPayload]),
            fixture.id,
          ]
        );

        // Sincronizar fixture_recaps
        try {
          if (cleanDecision === 'VERIFIED') {
            await pool.query(
              `UPDATE fixture_recaps
               SET charterer_cp_verified_at = NOW(),
                   charterer_cp_remarks = COALESCE(NULLIF($1, ''), charterer_cp_remarks),
                   recap_text = COALESCE(recap_text, '') || ' [CP_VERIFICATION] Fletador verificó la Charter Party.',
                   updated_at = NOW()
               WHERE fixture_id::text = $2;`,
              [cleanNotes || null, String(fixture.id)]
            );
          } else {
            await pool.query(
              `UPDATE fixture_recaps
               SET charterer_cp_verified_at = NULL,
                   charterer_cp_remarks = $1,
                   recap_text = COALESCE(recap_text, '') || ' [CP_REMARKS] Fletador solicitó correcciones en C/P.',
                   updated_at = NOW()
               WHERE fixture_id::text = $2;`,
              [cleanNotes, String(fixture.id)]
            );
          }
        } catch (frErr) {
          console.warn('[guest-deal-invite] Note updating fixture_recaps on VERIFY_CP_CHARTERER:', frErr);
        }

        await pool.query(
          `UPDATE guest_invites
           SET submitted_at = NOW(),
               use_count = use_count + 1
           WHERE id = $1;`,
          [invite.id]
        );

        if (cleanDecision === 'VERIFIED') {
          try {
            await emitReputationEvent({
              event_type: 'CP_VERIFIED',
              role: 'CHARTERER',
              expediente_ref: `OFF-${fixture.id}`,
              email: invite.invited_email,
              company_name: invite.company_name,
            });
          } catch (repErr) {
            console.warn('[guest-deal-invite] Non-blocking reputation event error on VERIFY_CP_CHARTERER:', repErr);
          }
        }

        return Response.json(
          {
            ok: true,
            action: 'VERIFY_CP_CHARTERER',
            decision: cleanDecision,
            status: cleanDecision,
            notes: cleanNotes,
            message: cleanDecision === 'VERIFIED'
              ? 'Borrador C/P GENCON 94 verificado y aprobado formalmente.'
              : 'Observaciones al borrador C/P registradas exitosamente.',
          },
          { status: 200, headers: CORS_HEADERS }
        );
      }

      // Manejo de acciones sobre Fixture Recap Definitivo
      if (action === 'ACCEPT_FINAL_RECAP') {
        const cleanNotes = notes ? String(notes).trim() : null;
        const eventPayload = {
          type: 'CHARTERER_FINAL_RECAP_CONFIRMED',
          at: new Date().toISOString(),
          client_email: invite.invited_email,
          notes: cleanNotes,
        };

        // Actualizar broker_fixtures con estado cerrado/clean: status = 'FIXED', blind_status = 'fixed'
        await pool.query(
          `UPDATE broker_fixtures
           SET status = 'FIXED',
               blind_status = 'fixed',
               charterer_recap_status = 'CHARTERER_CONFIRMED',
               charterer_recap_notes = $1,
               charterer_recap_responded_at = NOW(),
               timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $2::jsonb,
               updated_at = NOW()
           WHERE id = $3;`,
          [
            cleanNotes,
            JSON.stringify([eventPayload]),
            fixture.id,
          ]
        );

        // Sincronizar fixture_recaps a RECAP_ACCEPTED_BY_CHARTERER
        try {
          await pool.query(
            `UPDATE fixture_recaps
             SET workflow_stage = 'RECAP_ACCEPTED_BY_CHARTERER',
                 charterer_accepted_at = NOW(),
                 recap_text = COALESCE(recap_text, '') || ' [RECAP_ACCEPTED_BY_CHARTERER] Recap confirmado por el cargador.',
                 updated_at = NOW()
             WHERE fixture_id::text = $1;`,
            [String(fixture.id)]
          );
        } catch (frErr) {
          console.warn('[guest-deal-invite] Note updating fixture_recaps on ACCEPT_FINAL_RECAP:', frErr);
        }

        return Response.json(
          {
            ok: true,
            action: 'ACCEPT_FINAL_RECAP',
            charterer_recap_status: 'CHARTERER_CONFIRMED',
            charterer_recap_notes: cleanNotes,
            responded_at: new Date().toISOString(),
          },
          { status: 200, headers: CORS_HEADERS }
        );
      }

      if (action === 'REQUEST_FINAL_RECAP_AMENDMENT') {
        const cleanNotes = notes ? String(notes).trim() : '';
        if (!cleanNotes) {
          return Response.json(
            { ok: false, error: 'Debe especificar las enmiendas u observaciones requeridas al Recap Definitivo.' },
            { status: 400, headers: CORS_HEADERS }
          );
        }

        const eventPayload = {
          type: 'CHARTERER_FINAL_RECAP_AMENDMENT',
          at: new Date().toISOString(),
          client_email: invite.invited_email,
          notes: cleanNotes,
        };

        await pool.query(
          `UPDATE broker_fixtures
           SET charterer_recap_status = 'AMENDMENT_REQUESTED',
               charterer_recap_notes = $1,
               charterer_recap_responded_at = NOW(),
               timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $2::jsonb,
               updated_at = NOW()
           WHERE id = $3;`,
          [
            cleanNotes,
            JSON.stringify([eventPayload]),
            fixture.id,
          ]
        );

        // Sincronizar fixture_recaps
        try {
          await pool.query(
            `UPDATE fixture_recaps
             SET charterer_cp_remarks = $1,
                 recap_text = COALESCE(recap_text, '') || ' [RECAP_REVISION_REQUESTED] ' || $1,
                 updated_at = NOW()
             WHERE fixture_id::text = $2;`,
            [cleanNotes, String(fixture.id)]
          );
        } catch (frErr) {
          console.warn('[guest-deal-invite] Note updating fixture_recaps on REQUEST_FINAL_RECAP_AMENDMENT:', frErr);
        }

        return Response.json(
          {
            ok: true,
            action: 'REQUEST_FINAL_RECAP_AMENDMENT',
            charterer_recap_status: 'AMENDMENT_REQUESTED',
            charterer_recap_notes: cleanNotes,
            responded_at: new Date().toISOString(),
          },
          { status: 200, headers: CORS_HEADERS }
        );
      }

      let newStatus = fixture.status;
      let newClientResponseStatus = '';
      let newBlindStatus = fixture.blind_status;
      let numericCounterRate: number | null = null;
      let cleanCounterNotes: string | null = null;
      let eventPayload: any = null;

      if (action === 'ACCEPT') {
        // En broker_fixtures.status, usar SOLO los valores permitidos: 'ON_SUBS'
        newStatus = 'ON_SUBS';
        newClientResponseStatus = 'ACCEPTED_ON_SUBS';
        newBlindStatus = 'charterer_accepted';
        eventPayload = {
          type: 'CLIENT_ACCEPTED_ON_SUBS',
          at: new Date().toISOString(),
          client_email: invite.invited_email,
        };
      } else if (action === 'COUNTER') {
        numericCounterRate = Number(counter_rate_usd);
        if (isNaN(numericCounterRate) || numericCounterRate <= 0) {
          return Response.json(
            { ok: false, error: 'Debe especificar una tarifa de contraoferta válida mayor a 0.' },
            { status: 400, headers: CORS_HEADERS }
          );
        }
        cleanCounterNotes = String(counter_notes || '').trim();
        // En broker_fixtures.status, usar SOLO los valores permitidos: 'COUNTER'
        newStatus = 'COUNTER';
        newClientResponseStatus = 'COUNTER_OFFER';
        eventPayload = {
          type: 'CLIENT_COUNTER_OFFER',
          rate_usd: numericCounterRate,
          notes: cleanCounterNotes,
          at: new Date().toISOString(),
          client_email: invite.invited_email,
        };
      } else if (action === 'DECLINE') {
        newClientResponseStatus = 'DECLINED';
        eventPayload = {
          type: 'CLIENT_DECLINED',
          at: new Date().toISOString(),
          client_email: invite.invited_email,
        };
      }

      // Update broker_fixtures without touching or discounting the guest_invites 10 uses!
      await pool.query(
        `UPDATE broker_fixtures
         SET status = $1,
             client_response_status = $2,
             blind_status = COALESCE($3, blind_status),
             client_counter_rate_usd = COALESCE($4, client_counter_rate_usd),
             client_counter_notes = COALESCE($5, client_counter_notes),
             client_responded_at = NOW(),
             timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $6::jsonb,
             updated_at = NOW()
         WHERE id = $7;`,
        [
          newStatus,
          newClientResponseStatus,
          newBlindStatus,
          numericCounterRate,
          cleanCounterNotes,
          JSON.stringify([eventPayload]),
          fixture.id,
        ]
      );

      return Response.json(
        {
          ok: true,
          action,
          client_response_status: newClientResponseStatus,
          responded_at: new Date().toISOString(),
          counter_rate_usd: numericCounterRate,
          counter_notes: cleanCounterNotes,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (postErr: any) {
      console.error('[guest-deal-invite] POST error:', postErr);
      return Response.json(
        { ok: false, error: postErr?.message || 'Error al registrar la respuesta en el expediente.' },
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  return Response.json(
    { ok: false, error: 'Método no soportado.' },
    { status: 405, headers: CORS_HEADERS }
  );
};

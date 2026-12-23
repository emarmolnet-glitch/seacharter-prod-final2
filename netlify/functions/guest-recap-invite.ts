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

function formatLaycanRange(from: any, to: any, fallback?: string): string | null {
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

  const pool = getPool();
  const url = new URL(request.url);

  // ---------------------------------------------------------------------------
  // GET /api/guest-recap-invite?token=...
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
      // 1. Validate token in guest_invites with invite_type = 'RECAP_OWNER'
      const invRes = await pool.query(
        `SELECT * FROM guest_invites WHERE token_hash = $1 AND invite_type = 'RECAP_OWNER' LIMIT 1;`,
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
        console.warn('[guest-recap-invite] Note updating opened_at:', markErr);
      }

      // 2. Resolve fixture from broker_fixtures
      const fixRes = await pool.query(
        `SELECT * FROM broker_fixtures
         WHERE id::text = $1
            OR recap_owner_invite_id = $2
         ORDER BY id DESC LIMIT 1;`,
        [String(invite.expediente_id), invite.id]
      );

      if (!fixRes.rows || fixRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Expediente comercial de Recap no encontrado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const fixture = fixRes.rows[0];

      // 3. Resolve active recap draft from fixture_recaps if exists
      let recapDraft: any = null;
      try {
        const frRes = await pool.query(
          `SELECT *
           FROM fixture_recaps
           WHERE fixture_id::text = $1
           ORDER BY id DESC LIMIT 1;`,
          [String(fixture.id)]
        );
        if (frRes.rows && frRes.rows.length > 0) {
          recapDraft = frRes.rows[0];
        }
      } catch (frErr) {
        console.warn('[guest-recap-invite] Note querying fixture_recaps:', frErr);
      }

      // 4. Resolve agreed owner rate (PROTECTION: strictly owner rate, NEVER client_offer_rate_usd)
      let agreedRateUsd: number | null = null;
      if (fixture.owner_quoted_rate_usd != null && Number(fixture.owner_quoted_rate_usd) > 0) {
        agreedRateUsd = Number(fixture.owner_quoted_rate_usd);
      } else if (fixture.freight_rate_usd != null && Number(fixture.freight_rate_usd) > 0) {
        agreedRateUsd = Number(fixture.freight_rate_usd);
      }

      const brokerDraftTerms = recapDraft?.broker_draft_json || {};

      let resolvedLaycanStart = fixture.laycan_start;
      let resolvedLaycanEnd = fixture.laycan_end;
      let resolvedLaycanFallback: string | undefined = undefined;

      if (!resolvedLaycanStart && !resolvedLaycanEnd) {
        if (brokerDraftTerms.laycanStart || brokerDraftTerms.laycanEnd || brokerDraftTerms.laycan_start || brokerDraftTerms.laycan_end) {
          resolvedLaycanStart = brokerDraftTerms.laycanStart || brokerDraftTerms.laycan_start;
          resolvedLaycanEnd = brokerDraftTerms.laycanEnd || brokerDraftTerms.laycan_end;
        } else if (brokerDraftTerms.laycan && typeof brokerDraftTerms.laycan === 'string') {
          resolvedLaycanFallback = brokerDraftTerms.laycan.trim();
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
          } catch (_) {}
        }
      }

      const effectiveLaycan = formatLaycanRange(resolvedLaycanStart, resolvedLaycanEnd, resolvedLaycanFallback);

      const operationData = {
        offer_ref: `OFF-${fixture.id}`,
        load_port: fixture.load_port || 'POL',
        discharge_port: fixture.discharge_port || 'POD',
        commodity: fixture.cargo_type || 'Carga General',
        quantity_mt: fixture.quantity_mt != null ? Number(fixture.quantity_mt) : null,
        laycan: effectiveLaycan,
        terms: brokerDraftTerms.freightTerms || fixture.rate_basis || 'FIOST 1/1',
        rate_usd: agreedRateUsd,
        rate_basis: fixture.rate_basis || 'PER_MT',
        vessel_name: fixture.vessel_name || fixture.linked_vessel_name || '',
        vessel_imo: fixture.vessel_imo || fixture.linked_vessel_imo || '',
        laytime_terms: brokerDraftTerms.laytimeTerms || 'SHINC',
        load_rate: brokerDraftTerms.loadRate || (fixture.load_rate_mt_day ? `${fixture.load_rate_mt_day} MT/día` : null),
        discharge_rate: brokerDraftTerms.dischargeRate || (fixture.discharge_rate_mt_day ? `${fixture.discharge_rate_mt_day} MT/día` : null),
        demurrage_rate_usd: brokerDraftTerms.demurrageRateUsd != null && !isNaN(Number(brokerDraftTerms.demurrageRateUsd)) ? Number(brokerDraftTerms.demurrageRateUsd) : null,
        despatch_rate_usd: brokerDraftTerms.despatchRateUsd != null && !isNaN(Number(brokerDraftTerms.despatchRateUsd)) ? Number(brokerDraftTerms.despatchRateUsd) : null,
        law_arbitration: brokerDraftTerms.lawArbitration || 'English Law, London Arbitration (LMAA Terms)',
        brokerage_commission: brokerDraftTerms.brokerageCommission || '1.25% on gross freight, deadfreight and demurrage',
        broker_notes: brokerDraftTerms.notes || fixture.recap_owner_notes || '',
        recap_text: recapDraft?.recap_text || null,
        recap_version: recapDraft?.version || 1,
        owner_recap_status: fixture.owner_recap_status || 'PENDING',
        owner_recap_notes: fixture.owner_recap_notes || null,
        owner_recap_responded_at: fixture.owner_recap_responded_at || null,
        sent_at: fixture.recap_owner_sent_at || fixture.created_at,
      };

      // 5. Resolve broker contact from NDA_UNLOCKED event or users table (Omit empty rows)
      let brokerContact: any = null;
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
          company_name: rawCompany || null,
          contact_name: rawContact || null,
          email: rawEmail || null,
          phone: rawPhone || null,
        };
      }

      if (!brokerContact?.email && fixture.broker_user_id) {
        try {
          const uRes = await pool.query(
            `SELECT email, full_name FROM users WHERE id = $1 LIMIT 1;`,
            [String(fixture.broker_user_id)]
          );
          if (uRes.rows && uRes.rows.length > 0) {
            const u = uRes.rows[0];
            brokerContact = {
              company_name: brokerContact?.company_name || null,
              contact_name: (u.full_name || '').trim() || null,
              email: (u.email || '').trim() || null,
              phone: brokerContact?.phone || null,
            };
          }
        } catch (uErr) {
          console.warn('[guest-recap-invite] Note querying users for broker profile:', uErr);
        }
      }

      // 6. Assemble Timeline Milestones for the Owner
      const timeline: any[] = [];

      // Milestone 1: Commercial agreement
      timeline.push({
        id: 'COMMERCIAL_TERMS_AGREED',
        step: 1,
        title: 'Términos Comerciales Acordados',
        description: `Condiciones operativas y tarifa de flete coordinadas para la ruta ${operationData.load_port} ➔ ${operationData.discharge_port}.`,
        at: fixture.created_at,
        badge: 'Acordado',
        status: 'COMPLETED',
      });

      // Milestone 2: Recap Draft Dispatched
      timeline.push({
        id: 'RECAP_DRAFT_SENT',
        step: 2,
        title: `Borrador de Recap Transmitido (${operationData.offer_ref})`,
        description: `El Chartering Desk ha remitido el borrador contractual al Armador para revisión y nominación formal de buque.`,
        at: operationData.sent_at,
        badge: 'Borrador Activo',
        status: 'COMPLETED',
      });

      // Milestone 3: Owner Response / Nomination
      if (operationData.owner_recap_status === 'OWNER_CONFIRMED') {
        timeline.push({
          id: 'OWNER_NOMINATION',
          step: 3,
          title: `Recap Confirmado · Buque Nominado: ${operationData.vessel_name}`,
          description: `Ha confirmado las condiciones del Recap y nominado el buque ${operationData.vessel_name}${operationData.vessel_imo ? ' (IMO ' + operationData.vessel_imo + ')' : ''}. La operación avanza a emisión de Charter Party.`,
          at: operationData.owner_recap_responded_at || new Date().toISOString(),
          badge: 'Buque Nominado',
          status: 'COMPLETED',
          action_result: 'CONFIRMED',
        });
      } else if (operationData.owner_recap_status === 'AMENDMENT_REQUESTED') {
        timeline.push({
          id: 'OWNER_NOMINATION',
          step: 3,
          title: 'Enmiendas Contractuales Solicitadas',
          description: `Ha solicitado observaciones/enmiendas al borrador: "${operationData.owner_recap_notes || ''}". Su bróker asignado está revisando las cláusulas.`,
          at: operationData.owner_recap_responded_at || new Date().toISOString(),
          badge: 'En Enmienda',
          status: 'COMPLETED',
          action_result: 'AMENDMENT',
        });
      } else if (operationData.owner_recap_status === 'DECLINED') {
        timeline.push({
          id: 'OWNER_NOMINATION',
          step: 3,
          title: 'Operación Declinada',
          description: 'Ha declinado el borrador de Recap para este embarque.',
          at: operationData.owner_recap_responded_at || new Date().toISOString(),
          badge: 'Declinado',
          status: 'COMPLETED',
          action_result: 'DECLINED',
        });
      } else {
        timeline.push({
          id: 'OWNER_NOMINATION',
          step: 3,
          title: 'Pendiente de Nominación del Buque',
          description: 'Revise las cláusulas del borrador, introduzca los datos del buque designado y confirme el Recap.',
          at: null,
          badge: 'Pendiente Armador',
          status: 'IN_PROGRESS',
        });
      }

      // Check mandate verification status (ZERO-LEAK: boolean only)
      let mandateVerified = false;
      try {
        mandateVerified = await resolveFixtureMandateVerified(pool, fixture);
      } catch (mErr) {
        console.warn('[guest-recap-invite] Error checking mandate verification:', mErr);
      }

      // 6. Check mandate release status for Owner (Controlled Release upon FIXED / CP_FINAL_ISSUED)
      const isExpedienteClosed =
        String(fixture.status || '').trim().toUpperCase() === 'FIXED' ||
        (recapDraft && ['CP_FINAL_ISSUED', 'CP_ISSUED_FINAL'].includes(String(recapDraft.workflow_stage || '').trim().toUpperCase()));

      let mandateRelease: { available: boolean; sha256_prefix?: string | null } = { available: false };

      if (isExpedienteClosed && mandateVerified) {
        let shaPrefix: string | null = null;
        try {
          const sRes = await pool.query(
            `SELECT mandate_doc_sha256 FROM cargo_inquiries
             WHERE ($1::text <> '' AND id::text = $1::text)
                OR ($2::text <> '' AND broker_fixture_id::text = $2::text)
             ORDER BY (mandate_doc_sha256 IS NOT NULL AND length(mandate_doc_sha256) > 0) DESC
             LIMIT 1;`,
            [String(fixture.charterer_cargo_id || ''), String(fixture.id)]
          );
          if (sRes.rows?.[0]?.mandate_doc_sha256) {
            const cleanSha = String(sRes.rows[0].mandate_doc_sha256).trim().replace(/^sha256:/i, '');
            if (cleanSha) shaPrefix = cleanSha.slice(0, 12);
          }
        } catch (_) {}

        mandateRelease = {
          available: true,
          sha256_prefix: shaPrefix,
        };
      }

      // 7. C/P Verification (when stage is CP_SENT_FOR_VERIFICATION or CP_FINAL_ISSUED)
      let cpVerificationData: any = null;
      if (recapDraft && ['CP_SENT_FOR_VERIFICATION', 'CP_FINAL_ISSUED'].includes(recapDraft.workflow_stage)) {
        const contractRef = recapDraft.charter_party_number || `CP-${new Date().getFullYear()}-${fixture.id}`;
        const rawVessel = fixture.vessel_name || fixture.linked_vessel_name || recapDraft.owner_proposal_json?.vesselName || recapDraft.final_recap_json?.vesselName || 'TBN (Buque Nominado)';
        const vName = formatVesselDisplayName(rawVessel);
        const vImo = fixture.vessel_imo || fixture.linked_vessel_imo || recapDraft.owner_proposal_json?.vesselImo || recapDraft.final_recap_json?.vesselImo || null;

        let cpStatus: 'PENDING' | 'VERIFIED' | 'REMARKS' = 'PENDING';
        if (recapDraft.owner_cp_verified_at) {
          cpStatus = 'VERIFIED';
        } else if (recapDraft.owner_cp_remarks) {
          cpStatus = 'REMARKS';
        }

        const cpRespondedAt = recapDraft.owner_cp_verified_at || (recapDraft.owner_cp_remarks ? (recapDraft.updated_at || null) : null);
        const bd = recapDraft.broker_draft_json || {};
        const cpJson = recapDraft.charter_party_json || {};

        const rawDemurrage =
          cpJson.demurrageRateUsd ??
          cpJson.demurrage_rate_usd ??
          cpJson.editorState?.demurrageRateUsd ??
          cpJson.editorState?.demurrage ??
          bd.demurrageRateUsd ??
          null;
        const resolvedDemurrage = rawDemurrage != null && !isNaN(Number(rawDemurrage)) ? Number(rawDemurrage) : null;

        const rawDespatch =
          cpJson.despatchRateUsd ??
          cpJson.despatch_rate_usd ??
          cpJson.editorState?.despatchRateUsd ??
          cpJson.editorState?.despatch ??
          bd.despatchRateUsd ??
          null;
        const resolvedDespatch = rawDespatch != null && !isNaN(Number(rawDespatch)) ? Number(rawDespatch) : null;

        const ownerCpDocText = buildRoleSafeCpDocument({
          fixture,
          recapRow: recapDraft,
          role: 'OWNER',
          contractRef,
          vesselName: vName,
          vesselImo: vImo,
          laycan: effectiveLaycan,
          rateUsd: agreedRateUsd,
          rateBasis: fixture.rate_basis || bd.rateBasis || 'PER_MT',
          mandateVerified,
        });

        cpVerificationData = {
          contract_ref: contractRef,
          workflow_stage: recapDraft.workflow_stage,
          vessel_name: vName,
          vessel_imo: vImo,
          load_port: fixture.load_port || 'POL',
          discharge_port: fixture.discharge_port || 'POD',
          laycan: effectiveLaycan,
          rate_usd: agreedRateUsd,
          rate_basis: fixture.rate_basis || bd.rateBasis || 'PER_MT',
          terms: bd.freightTerms || fixture.terms || fixture.rate_basis || 'FIOST 1/1',
          laytime_terms: bd.laytimeTerms || 'SHINC',
          demurrage_rate_usd: resolvedDemurrage,
          despatch_rate_usd: resolvedDespatch,
          law_arbitration: bd.lawArbitration || 'English Law, London Arbitration (LMAA Terms)',
          special_clauses: bd.specialClauses || cpJson.special_clauses || [],
          sent_at: recapDraft.cp_sent_for_verification_at || recapDraft.updated_at || fixture.created_at,
          status: cpStatus,
          remarks: recapDraft.owner_cp_remarks || null,
          responded_at: cpRespondedAt,
          cp_document_text: ownerCpDocText,
        };

        timeline.push({
          id: 'CP_SENT_FOR_VERIFICATION',
          step: 5,
          title: 'Borrador C/P GENCON 94 Emitido para Verificación',
          description: `La Mesa de Brókers ha emitido el borrador C/P ${contractRef} para su verificación y aprobación bilateral.`,
          at: cpVerificationData.sent_at || new Date().toISOString(),
          badge: 'C/P en Verificación',
          status: 'COMPLETED',
        });

        if (cpStatus === 'VERIFIED') {
          timeline.push({
            id: 'OWNER_CP_VERIFICATION_RESPONSE',
            step: 6,
            title: 'Borrador C/P Aprobado por el Armador',
            description: `Ha verificado y aprobado formalmente el clausulado del borrador C/P.${cpVerificationData.remarks ? ` Notas: "${cpVerificationData.remarks}"` : ''}`,
            at: cpRespondedAt || new Date().toISOString(),
            badge: 'Aprobado ✅',
            status: 'COMPLETED',
            action_result: 'VERIFIED',
          });
        } else if (cpStatus === 'REMARKS') {
          timeline.push({
            id: 'OWNER_CP_VERIFICATION_RESPONSE',
            step: 6,
            title: 'Observaciones al Borrador C/P Registradas',
            description: `Ha solicitado correcciones en el borrador C/P: "${cpVerificationData.remarks}". Su bróker asignado coordinará los ajustes necesarios.`,
            at: cpRespondedAt || new Date().toISOString(),
            badge: 'Observaciones ⚠️',
            status: 'COMPLETED',
            action_result: 'REMARKS',
          });
        }
      }

      // Counterparty trust summary (ZERO-LEAK: Only trust_rating, verification_tier, verified_events_count)
      let counterpartyTrust = null;
      const counterpartyEmail = fixture.client_email || fixture.final_recap_email || fixture.charterer_email || null;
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
          console.warn('[guest-recap-invite] Note fetching counterparty reputation summary:', repErr);
        }
      }

      // ZERO-LEAK Guarantee: Strictly NO client_email, NO client_phone, NO charterer_email
      return Response.json(
        {
          ok: true,
          company_name: invite.company_name,
          owner_email: invite.invited_email,
          invited_email: invite.invited_email,
          invited_role: invite.invited_role || 'OWNER',
          operation: operationData,
          broker_contact: brokerContact,
          timeline,
          mandate_verified: Boolean(mandateVerified),
          mandate_release: mandateRelease,
          cp_verification: cpVerificationData,
          counterparty_trust: counterpartyTrust,
        },
        { status: 200, headers: CORS_HEADERS }
      );
    } catch (err: any) {
      console.error('[guest-recap-invite] GET error:', err);
      return Response.json(
        { ok: false, error: err?.message || 'Error al recuperar los datos del borrador de Recap.' },
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  // ---------------------------------------------------------------------------
  // POST /api/guest-recap-invite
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

    const { token, action, vessel_name, vessel_imo, eta_pol, notes, decision } = body;

    if (!token || !token.trim()) {
      return Response.json(
        { ok: false, error: 'Token de acceso obligatorio.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (!action || !['CONFIRM_NOMINATION', 'REQUEST_AMENDMENT', 'DECLINE', 'VERIFY_CP_OWNER', 'DOWNLOAD_MANDATE_VAULT'].includes(action)) {
      return Response.json(
        { ok: false, error: 'Acción no válida. Se requiere CONFIRM_NOMINATION, REQUEST_AMENDMENT, DECLINE, VERIFY_CP_OWNER o DOWNLOAD_MANDATE_VAULT.' },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const token_hash = hashToken(token);

    try {
      // 1. Validate token in guest_invites with invite_type = 'RECAP_OWNER'
      const invRes = await pool.query(
        `SELECT * FROM guest_invites WHERE token_hash = $1 AND invite_type = 'RECAP_OWNER' LIMIT 1;`,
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

      // 2. Resolve fixture
      const fixRes = await pool.query(
        `SELECT * FROM broker_fixtures WHERE id::text = $1 OR recap_owner_invite_id = $2 ORDER BY id DESC LIMIT 1;`,
        [String(invite.expediente_id), invite.id]
      );

      if (!fixRes.rows || fixRes.rows.length === 0) {
        return Response.json(
          { ok: false, error: 'Expediente comercial de Recap no encontrado.' },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const fixture = fixRes.rows[0];

      // Resolve recap draft if exists
      let recapDraft: any = null;
      try {
        const rcRes = await pool.query(
          `SELECT * FROM fixture_recaps WHERE fixture_id::text = $1 ORDER BY id DESC LIMIT 1;`,
          [String(fixture.id)]
        );
        if (rcRes.rows && rcRes.rows.length > 0) {
          recapDraft = rcRes.rows[0];
        }
      } catch (_) {}

      // Manejo de descarga segura de mandato en bóveda tras el cierre
      if (action === 'DOWNLOAD_MANDATE_VAULT') {
        const isExpedienteClosed =
          String(fixture.status || '').trim().toUpperCase() === 'FIXED' ||
          (recapDraft && ['CP_FINAL_ISSUED', 'CP_ISSUED_FINAL'].includes(String(recapDraft.workflow_stage || '').trim().toUpperCase()));

        if (!isExpedienteClosed) {
          return Response.json(
            { ok: false, error: 'El mandato comercial custodiado solo está disponible para descarga una vez formalmente cerrada la operación (FIXED / CP_FINAL_ISSUED).' },
            { status: 403, headers: CORS_HEADERS }
          );
        }

        // Check mandate in cargo_inquiries
        const inqRes = await pool.query(
          `SELECT mandate_proof_data, mandate_proof_name, mandate_doc_sha256, mandate_status
           FROM cargo_inquiries
           WHERE ($1::text <> '' AND id::text = $1::text)
              OR ($2::text <> '' AND broker_fixture_id::text = $2::text)
           ORDER BY (mandate_proof_data IS NOT NULL AND length(mandate_proof_data) > 0) DESC,
                    (mandate_doc_sha256 IS NOT NULL AND length(mandate_doc_sha256) > 0) DESC,
                    created_at DESC
           LIMIT 1;`,
          [String(fixture.charterer_cargo_id || ''), String(fixture.id)]
        );

        const inqRow = inqRes.rows?.[0];
        if (!inqRow || !inqRow.mandate_proof_data) {
          return Response.json(
            { ok: false, error: 'No existe documento de mandato custodiado en bóveda para este expediente.' },
            { status: 404, headers: CORS_HEADERS }
          );
        }

        const rawSha = (inqRow.mandate_doc_sha256 || '').replace(/^sha256:/i, '');
        const shaPrefix = rawSha ? rawSha.slice(0, 12) : null;

        // Auditable event: MANDATE_ACCESSED_BY_OWNER
        const auditEvent = {
          type: 'MANDATE_ACCESSED_BY_OWNER',
          owner_email: invite.invited_email,
          at: new Date().toISOString(),
          sha256_prefix: shaPrefix,
        };

        await pool.query(
          `UPDATE broker_fixtures
           SET timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $1::jsonb,
               updated_at = NOW()
           WHERE id = $2;`,
          [JSON.stringify([auditEvent]), fixture.id]
        );

        return Response.json(
          {
            ok: true,
            file_name: inqRow.mandate_proof_name || 'Mandato_Comercial_Verificado.pdf',
            data_url: inqRow.mandate_proof_data,
            sha256: inqRow.mandate_doc_sha256 || rawSha,
          },
          { status: 200, headers: CORS_HEADERS }
        );
      }

      // 3. Process actions
      if (action === 'VERIFY_CP_OWNER') {
        const cleanDecision = (decision || body.status || '').toString().trim().toUpperCase();
        if (!['VERIFIED', 'REMARKS'].includes(cleanDecision)) {
          return Response.json(
            { ok: false, error: 'Decisión inválida. Se requiere VERIFIED o REMARKS.' },
            { status: 400, headers: CORS_HEADERS }
          );
        }

        const cleanNotes = String(notes || '').trim();
        if (cleanDecision === 'REMARKS' && !cleanNotes) {
          return Response.json(
            { ok: false, error: 'Debe especificar las observaciones o ajustes solicitados en el borrador C/P.' },
            { status: 400, headers: CORS_HEADERS }
          );
        }

        const eventPayload = {
          type: 'OWNER_CP_VERIFICATION_RESPONSE',
          at: new Date().toISOString(),
          decision: cleanDecision,
          notes: cleanNotes || null,
          party: 'OWNER',
          owner_email: invite.invited_email,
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

        // Actualizar columnas en fixture_recaps
        try {
          if (cleanDecision === 'VERIFIED') {
            await pool.query(
              `UPDATE fixture_recaps
               SET owner_cp_verified_at = NOW(),
                   owner_cp_remarks = COALESCE(NULLIF($1, ''), owner_cp_remarks),
                   recap_text = COALESCE(recap_text, '') || ' [CP_VERIFICATION] Armador verificó la Charter Party.',
                   updated_at = NOW()
               WHERE fixture_id::text = $2;`,
              [cleanNotes || null, String(fixture.id)]
            );
          } else {
            await pool.query(
              `UPDATE fixture_recaps
               SET owner_cp_verified_at = NULL,
                   owner_cp_remarks = $1,
                   recap_text = COALESCE(recap_text, '') || ' [CP_REMARKS] Armador solicitó correcciones en C/P.',
                   updated_at = NOW()
               WHERE fixture_id::text = $2;`,
              [cleanNotes, String(fixture.id)]
            );
          }
        } catch (frErr) {
          console.warn('[guest-recap-invite] Note updating fixture_recaps on VERIFY_CP_OWNER:', frErr);
        }

        await pool.query(
          `UPDATE guest_invites
           SET submitted_at = NOW(),
               use_count = use_count + 1,
               status = 'SUBMITTED'
           WHERE id = $1;`,
          [invite.id]
        );

        if (cleanDecision === 'VERIFIED' || cleanDecision === 'APPROVED') {
          try {
            await emitReputationEvent({
              event_type: 'CP_VERIFIED',
              role: 'OWNER',
              expediente_ref: `OFF-${fixture.id}`,
              email: invite.invited_email,
              company_name: invite.company_name,
            });
          } catch (repErr) {
            console.warn('[guest-recap-invite] Non-blocking reputation event error on VERIFY_CP_OWNER:', repErr);
          }
        }

        return Response.json(
          {
            ok: true,
            action: 'VERIFY_CP_OWNER',
            decision: cleanDecision,
            status: cleanDecision,
            notes: cleanNotes || null,
            message: cleanDecision === 'VERIFIED'
              ? 'Borrador C/P GENCON 94 verificado y aprobado formalmente.'
              : 'Observaciones al borrador C/P registradas exitosamente.',
          },
          { status: 200, headers: CORS_HEADERS }
        );
      }

      if (action === 'CONFIRM_NOMINATION') {
        const cleanVesselName = String(vessel_name || '').trim();
        if (!cleanVesselName) {
          return Response.json(
            { ok: false, error: 'Debe especificar el nombre del buque para confirmar la nominación.' },
            { status: 400, headers: CORS_HEADERS }
          );
        }

        const cleanVesselImo = String(vessel_imo || '').trim();
        const cleanEtaPol = String(eta_pol || '').trim();
        const cleanNotes = String(notes || '').trim();

        const eventPayload = {
          type: 'OWNER_RECAP_CONFIRMED',
          at: new Date().toISOString(),
          vessel_name: cleanVesselName,
          vessel_imo: cleanVesselImo || null,
          eta_pol: cleanEtaPol || null,
          notes: cleanNotes || null,
          owner_email: invite.invited_email,
        };

        await pool.query(
          `UPDATE broker_fixtures
           SET vessel_name = $1,
               linked_vessel_name = $1,
               vessel_imo = $2,
               linked_vessel_imo = $2,
               owner_recap_status = 'OWNER_CONFIRMED',
               owner_recap_notes = $3,
               owner_recap_responded_at = NOW(),
               timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $4::jsonb,
               updated_at = NOW()
           WHERE id = $5;`,
          [
            cleanVesselName,
            cleanVesselImo || null,
            cleanNotes || null,
            JSON.stringify([eventPayload]),
            fixture.id,
          ]
        );

        // Synchronize fixture_recaps if existing
        try {
          const ownerProposal = {
            vesselName: cleanVesselName,
            vesselImo: cleanVesselImo || null,
            etaPol: cleanEtaPol || null,
            notes: cleanNotes || null,
            confirmedAt: new Date().toISOString(),
          };

          await pool.query(
            `UPDATE fixture_recaps
             SET owner_proposal_json = $1::jsonb,
                 workflow_stage = 'OWNER_RECAP_PROPOSED',
                 owner_proposed_at = NOW(),
                 updated_at = NOW()
             WHERE fixture_id::text = $2;`,
            [JSON.stringify(ownerProposal), String(fixture.id)]
          );
        } catch (frErr) {
          console.warn('[guest-recap-invite] Note syncing fixture_recaps on nomination confirmation:', frErr);
        }

        try {
          await emitReputationEvent({
            event_type: 'VESSEL_NOMINATED',
            role: 'OWNER',
            expediente_ref: `OFF-${fixture.id}`,
            email: invite.invited_email,
            company_name: invite.company_name,
          });
        } catch (repErr) {
          console.warn('[guest-recap-invite] Non-blocking reputation event error on CONFIRM_NOMINATION:', repErr);
        }

        return Response.json(
          {
            ok: true,
            owner_recap_status: 'OWNER_CONFIRMED',
            message: `Borrador de Recap confirmado y buque ${cleanVesselName} nominado con éxito.`,
            vessel_name: cleanVesselName,
            vessel_imo: cleanVesselImo || null,
          },
          { status: 200, headers: CORS_HEADERS }
        );
      }

      if (action === 'REQUEST_AMENDMENT') {
        const cleanNotes = String(notes || '').trim();
        if (!cleanNotes) {
          return Response.json(
            { ok: false, error: 'Debe especificar las observaciones o enmiendas solicitadas.' },
            { status: 400, headers: CORS_HEADERS }
          );
        }

        const eventPayload = {
          type: 'OWNER_RECAP_AMENDMENT',
          at: new Date().toISOString(),
          notes: cleanNotes,
          owner_email: invite.invited_email,
        };

        await pool.query(
          `UPDATE broker_fixtures
           SET owner_recap_status = 'AMENDMENT_REQUESTED',
               owner_recap_notes = $1,
               owner_recap_responded_at = NOW(),
               timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $2::jsonb,
               updated_at = NOW()
           WHERE id = $3;`,
          [
            cleanNotes,
            JSON.stringify([eventPayload]),
            fixture.id,
          ]
        );

        return Response.json(
          {
            ok: true,
            owner_recap_status: 'AMENDMENT_REQUESTED',
            message: 'Observaciones transmitidas al Chartering Desk para revisión de cláusulas.',
            notes: cleanNotes,
          },
          { status: 200, headers: CORS_HEADERS }
        );
      }

      if (action === 'DECLINE') {
        const cleanNotes = String(notes || '').trim();

        const eventPayload = {
          type: 'OWNER_RECAP_DECLINED',
          at: new Date().toISOString(),
          notes: cleanNotes || null,
          owner_email: invite.invited_email,
        };

        await pool.query(
          `UPDATE broker_fixtures
           SET owner_recap_status = 'DECLINED',
               owner_recap_notes = $1,
               owner_recap_responded_at = NOW(),
               timeline_events_json = COALESCE(timeline_events_json, '[]'::jsonb) || $2::jsonb,
               updated_at = NOW()
           WHERE id = $3;`,
          [
            cleanNotes || null,
            JSON.stringify([eventPayload]),
            fixture.id,
          ]
        );

        return Response.json(
          {
            ok: true,
            owner_recap_status: 'DECLINED',
            message: 'Borrador de Recap declinado.',
          },
          { status: 200, headers: CORS_HEADERS }
        );
      }

      return Response.json(
        { ok: false, error: 'Acción no reconocida.' },
        { status: 400, headers: CORS_HEADERS }
      );
    } catch (err: any) {
      console.error('[guest-recap-invite] POST error:', err);
      return Response.json(
        { ok: false, error: err?.message || 'Error al procesar la respuesta del armador.' },
        { status: 500, headers: CORS_HEADERS }
      );
    }
  }

  return Response.json(
    { ok: false, error: 'Método no permitido.' },
    { status: 405, headers: CORS_HEADERS }
  );
};

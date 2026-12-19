import type { Config, Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import { createCorsHeaders } from './_shared/cors.js';
import { extractOwnerSession } from './_shared/owner-auth-helper.js';
import {
  buildCharterPartyDocument,
  buildEmailPayload,
  type WorkflowRecord,
  type FixtureRecord,
} from './_shared/charter-party-generator.js';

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
    if (currentStage === 'CP_SENT_FOR_VERIFICATION' && !workflow?.owner_cp_verified_at) {
      actions.push('party_verify_cp');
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

      const conditions: string[] = [];
      const values: any[] = [];
      let idx = 1;

      if (workflowId) {
        conditions.push(`id::text = $${idx}::text`);
        values.push(workflowId);
        idx++;
      }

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

      const workflows = rows.map((r: any) => sanitizeWorkflowForRole(r, effectiveRole));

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
        const details = body.charterer_details || body.charterer_details_json || {};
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

      // Existing workflow is required for following actions
      const current = await findWorkflowRecord();
      if (!current) {
        return corsResponse(request, { success: false, error: 'No se encontró el expediente de workflow correspondiente.' }, 404);
      }

      // -----------------------------------------------------------------------
      // Acción 2: broker_send_to_owner (Bróker)
      // -----------------------------------------------------------------------
      if (action === 'broker_send_to_owner') {
        const brokerDraft = body.broker_draft || body.broker_draft_json || {};
        const recapText = `[SENT_TO_OWNER_FOR_RECAP] Bróker transmitió las condiciones al Armador para nominación y propuesta de Recap.`;

        const res = await pool.query(`
          UPDATE fixture_recaps
          SET
            broker_draft_json = $1::jsonb,
            workflow_stage = 'SENT_TO_OWNER_FOR_RECAP',
            sent_to_owner_at = NOW(),
            recap_text = $2,
            updated_at = NOW()
          WHERE id = $3
          RETURNING *;
        `, [JSON.stringify(brokerDraft), recapText, current.id]);

        return corsResponse(request, {
          success: true,
          message: 'Condiciones enviadas al Armador para su propuesta de Recap.',
          workflow: sanitizeWorkflowForRole(res.rows[0], callerRole),
        });
      }

      // -----------------------------------------------------------------------
      // Acción 3: owner_submit_final_recap (Armador)
      // -----------------------------------------------------------------------
      if (action === 'owner_submit_final_recap') {
        const ownerProposal = body.owner_proposal || body.owner_proposal_json || {};
        const isDirect = current.channel_mode === 'DIRECT';
        const nextStage = isDirect ? 'FINAL_RECAP_SENT_TO_CHARTERER' : 'OWNER_RECAP_PROPOSED';
        const recapText = isDirect
          ? `[FINAL_RECAP_SENT_TO_CHARTERER] Armador remitió propuesta en canal DIRECTO. Fixture Recap disponible para el Fletador.`
          : `[OWNER_RECAP_PROPOSED] Armador presentó propuesta de buque y condiciones de Recap al Bróker.`;

        const finalRecapJson = isDirect ? JSON.stringify(ownerProposal) : (current.final_recap_json ? JSON.stringify(current.final_recap_json) : null);

        const res = await pool.query(`
          UPDATE fixture_recaps
          SET
            owner_proposal_json = $1::jsonb,
            final_recap_json = COALESCE($2::jsonb, final_recap_json),
            workflow_stage = $3,
            owner_proposed_at = NOW(),
            sent_to_charterer_at = CASE WHEN $4 = true THEN NOW() ELSE sent_to_charterer_at END,
            recap_text = $5,
            updated_at = NOW()
          WHERE id = $6
          RETURNING *;
        `, [JSON.stringify(ownerProposal), finalRecapJson, nextStage, isDirect, recapText, current.id]);

        return corsResponse(request, {
          success: true,
          message: isDirect
            ? 'Propuesta directa enviada al cargador como Fixture Recap definitivo.'
            : 'Propuesta de Recap enviada a la mesa de Brókers.',
          workflow: sanitizeWorkflowForRole(res.rows[0], callerRole),
        });
      }

      // -----------------------------------------------------------------------
      // Acción 4: broker_send_final_to_charterer (Bróker)
      // -----------------------------------------------------------------------
      if (action === 'broker_send_final_to_charterer') {
        const finalRecap = body.final_recap || body.final_recap_json || {};
        const recapText = `[FINAL_RECAP_SENT_TO_CHARTERER] Bróker consolidó y transmitió el Fixture Recap definitivo al Fletador para aceptación.`;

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
        const isRevisionRequest = body.request_revision === true || body.action_type === 'revision';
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
      // Acción 6: broker_generate_and_send_cp (Bróker)
      // -----------------------------------------------------------------------
      if (action === 'broker_generate_and_send_cp') {
        // En canal BROKER, solo el bróker puede generar y enviar la C/P
        if (current.channel_mode === 'BROKER' && callerRole !== 'BROKER') {
          return corsResponse(request, {
            success: false,
            error: 'Solo la Mesa de Brókers puede generar y emitir la Charter Party en canal BROKER.',
          }, 403);
        }

        const overrides = body.overrides || {};
        const sendForVerification = body.send_for_verification === true;
        const editorStateJson = body.editor_state_json || body.editor_state || null;
        const customCpDocumentText = body.custom_cp_document_text || body.custom_document_text || null;
        const fixtureRecord = await findFixtureRecord(current.fixture_id);

        const newVersion = Number(current.version || 1) + 1;
        const generated = buildCharterPartyDocument({
          workflow: { ...current, version: newVersion },
          fixture: fixtureRecord,
          overrides,
        });

        // Soporte de edición directa desde el módulo Editor GENCON 94
        const charterPartyJsonToSave = {
          ...generated.charterPartyJson,
          ...(editorStateJson ? { editorState: editorStateJson } : {}),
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
      // Acción 8: broker_issue_final_cp (SOLO Bróker)
      // -----------------------------------------------------------------------
      if (action === 'broker_issue_final_cp') {
        if (current.channel_mode === 'BROKER' && callerRole !== 'BROKER') {
          return corsResponse(request, {
            success: false,
            error: 'Solo la Mesa de Brókers puede emitir la Charter Party definitiva.',
          }, 403);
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
        const finalDoc = buildCharterPartyDocument({
          workflow: updatedWorkflow,
          fixture: fixtureRecord,
        });

        // Respetar editorState / texto si ya existía en el expediente
        const existingCpJson = updatedWorkflow.charter_party_json || {};
        const sealedCpJson = {
          ...finalDoc.charterPartyJson,
          ...(existingCpJson.editorState ? { editorState: existingCpJson.editorState } : {}),
        };
        const sealedDocText = finalDoc.cpDocumentText;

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
        const recipientRole = (body.recipient_role || 'CHARTERER').toUpperCase() as 'OWNER' | 'CHARTERER' | 'BROKER';
        const recipientEmail = body.recipient_email || body.to;

        if (!recipientEmail) {
          return corsResponse(request, { success: false, error: 'Se requiere "recipient_email" para enviar el correo.' }, 400);
        }

        const payload = buildEmailPayload({
          recipientRole,
          recipientEmail,
          workflow: current,
          stage: body.stage || current.workflow_stage,
        });

        const resendApiKey = process.env.RESEND_API_KEY;
        if (resendApiKey) {
          try {
            const fromEmail = process.env.RESEND_FROM_EMAIL || 'SeaCharter Desk <desk@seacharter.com>';
            const resendRes = await fetch('https://api.resend.com/emails', {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${resendApiKey}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                from: fromEmail,
                to: [recipientEmail],
                subject: payload.subject,
                text: payload.text,
              }),
            });

            if (resendRes.ok) {
              const resData = await resendRes.json();
              return corsResponse(request, {
                success: true,
                sentViaServer: true,
                messageId: resData.id,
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
          payload,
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
  path: '/api/v1/recap-workflow',
};

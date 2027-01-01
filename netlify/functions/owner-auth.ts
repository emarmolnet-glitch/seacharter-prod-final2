import crypto from 'node:crypto';
import type { Context } from '@netlify/functions';
import { getPool } from '../../db/index.js';
import {
  authenticateOwnerRequest,
  ensureSeedData,
  extractOwnerSession,
} from './_shared/owner-auth-helper.js';
import {
  buildSignedSessionCookie,
  findSignedSessionToken,
  signSessionToken,
} from './_shared/session-token-helper.js';
import { emitReputationEvent } from './_shared/databridge-reputation.js';
import {
  syncVerifiedOwnerFleet,
  ensureFleetSyncColumns,
  resolveVerifiedCompanyFromInvites,
  normalizeCompanyName,
  PUBLIC_EMAIL_DOMAINS,
  PLATFORM_EMAIL_DOMAINS,
  buildMcSelectCols,
  buildMcNameWhereClause,
} from './_shared/owner-fleet-sync.js';
import { ensureCircularOffersTable } from './_shared/circular-offers-db.js';

function computeTrialEndsAt(trialEndsAt: any, createdAt?: any): string | null {
  if (trialEndsAt) {
    const d = new Date(trialEndsAt);
    if (!isNaN(d.getTime())) return d.toISOString();
  }
  if (createdAt) {
    const created = new Date(createdAt);
    if (!isNaN(created.getTime())) {
      return new Date(created.getTime() + 15 * 24 * 60 * 60 * 1000).toISOString();
    }
  }
  return new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
}

async function ensureAgentConstraint(pool: any) {
  try {
    await pool.query(`ALTER TABLE organizations DROP CONSTRAINT IF EXISTS organizations_org_type_check;`);
    await pool.query(`ALTER TABLE organizations ADD CONSTRAINT organizations_org_type_check CHECK (org_type = ANY (ARRAY['ADMIN'::text, 'OWNER'::text, 'CHARTERER'::text, 'BROKER'::text, 'SHIPPER'::text, 'FREIGHT_FORWARDER'::text, 'AGENT'::text, 'PORT_AGENT'::text]));`);
    await pool.query(`ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;`);
    await pool.query(`ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role = ANY (ARRAY['SUPER_ADMIN'::text, 'ADMIN'::text, 'OWNER'::text, 'CHARTERER'::text, 'BROKER'::text, 'AGENT'::text, 'PORT_AGENT'::text]));`);
  } catch (cErr: any) {
    console.warn('[owner-auth] Note ensuring agent constraints:', cErr?.message || cErr);
  }
}

export default async (request: Request, _context: Context) => {
  // CORS Preflight
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-user-id, x-organization-id, x-role',
      },
    });
  }

  const pool = getPool();
  await ensureSeedData(pool);
  const url = new URL(request.url);

  try {
    // ------------------------------------------------------------------------
    // POST / GET /api/v1/owner/auth/logout -> Clear auth cookies (HttpOnly, Max-Age=0)
    // ------------------------------------------------------------------------
    const isLogoutPath = url.pathname.toLowerCase().endsWith('/logout') ||
      url.searchParams.get('action')?.toLowerCase() === 'logout';
    if (isLogoutPath && (request.method === 'POST' || request.method === 'GET')) {
      const isHttps =
        url.protocol === 'https:' ||
        (request.headers.get('x-forwarded-proto') || '').split(',')[0].trim() === 'https';
      const secureFlag = isHttps ? '; Secure' : '';

      const clearCookie1 = `seacharter_user_id=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax${secureFlag}`;
      const clearCookie2 = `owner_user_id=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax${secureFlag}`;

      const resHeaders = new Headers({
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
      });
      resHeaders.append('Set-Cookie', clearCookie1);
      resHeaders.append('Set-Cookie', clearCookie2);

      return Response.json({
        success: true,
        message: 'Sesión cerrada con éxito.'
      }, {
        status: 200,
        headers: resHeaders,
      });
    }

    // ------------------------------------------------------------------------
    // GET /api/v1/owner/auth/me -> Returns current user, org & subscription
    // ------------------------------------------------------------------------
    if (request.method === 'GET') {
      // Si NO viene una cookie seacharter_user_id válida ni cabecera explícita de sesión autenticada,
      // devolver HTTP 401 { success: false, authenticated: false } y NUNCA hacer fallback silencioso.
      const cookieHeader = request.headers.get('cookie') || '';
      let cookieUserId = '';
      if (cookieHeader) {
        const cookies = Object.fromEntries(
          cookieHeader.split(';').map(c => {
            const [k, v] = c.trim().split('=');
            return [k, decodeURIComponent(v || '')];
          })
        );
        cookieUserId = cookies['seacharter_user_id'] || cookies['owner_user_id'] || '';
      }
      const authHeader = request.headers.get('authorization') || request.headers.get('Authorization') || '';
      const xUserId = request.headers.get('x-user-id')?.trim() || '';
      const xRole = request.headers.get('x-role')?.trim() || '';
      const queryUserId = url.searchParams.get('session_user_id') || url.searchParams.get('user_id') || '';

      if (!cookieUserId && !authHeader && !xUserId && !xRole && !queryUserId) {
        return Response.json({
          success: false,
          authenticated: false,
          error: 'No se pudo verificar la sesión. Proporcione credenciales válidas o inicie sesión (HTTP 401 Unauthorized).'
        }, {
          status: 401,
          headers: { 'Access-Control-Allow-Origin': '*' }
        });
      }

      const auth = await authenticateOwnerRequest(request);
      if (!auth.session) {
        return Response.json({ success: false, authenticated: false, error: auth.error }, { status: auth.status, headers: { 'Access-Control-Allow-Origin': '*' } });
      }

      const isSuperUser = String(auth.session.email || '').toLowerCase() === 'chartering@chartercorepro.com' ||
                          auth.session.role === 'SUPER_ADMIN' ||
                          auth.session.role === 'ADMIN';

      const effectiveRole = isSuperUser ? 'SUPER_ADMIN' : auth.session.role;
      const effectiveSubStatus = isSuperUser ? 'ACTIVE' : (auth.session.subscriptionStatus || 'TRIAL');
      const effectiveOrgName = String(auth.session.email || '').toLowerCase() === 'chartering@chartercorepro.com'
        ? 'Charter Core PRO'
        : (isSuperUser ? (auth.session.orgName || 'Charter Core PRO') : auth.session.orgName);

      const effectivePlanTier = isSuperUser
        ? 'ADMIN'
        : (auth.session.planTier || (auth.session.orgType === 'CHARTERER' ? 'CHARTERER_60' : auth.session.orgType));

      const subStatus = effectiveSubStatus;
      const trialEndsAt = subStatus === 'TRIAL'
        ? computeTrialEndsAt(auth.session.trialEndsAt)
        : (auth.session.trialEndsAt ? new Date(auth.session.trialEndsAt).toISOString() : null);

      return Response.json({
        success: true,
        user: {
          id: auth.session.userId,
          email: auth.session.email,
          fullName: auth.session.fullName,
          role: effectiveRole,
        },
        organization: {
          id: auth.session.organizationId,
          name: effectiveOrgName,
          orgType: isSuperUser ? 'ADMIN' : auth.session.orgType,
          org_type: isSuperUser ? 'ADMIN' : auth.session.orgType,
          subscriptionStatus: effectiveSubStatus,
          subscription_status: effectiveSubStatus,
          planTier: effectivePlanTier,
          plan_tier: effectivePlanTier,
          trialEndsAt: isSuperUser ? null : trialEndsAt,
          vettingStatus: isSuperUser ? 'VERIFIED' : auth.session.vettingStatus,
          taxIdVat: auth.session.taxIdVat || null,
          fiscalAddress: auth.session.fiscalAddress || null,
          contactEmail: auth.session.contactEmail || null,
          countryCode: auth.session.countryCode || null,
        },
        session: {
          // Se devuelve el token ya presentado: una sesión legada o demo nunca se canjea aquí por una firmada.
          token: (auth.session.authMode === 'signed' && findSignedSessionToken(request)) || auth.session.userId,
          userId: auth.session.userId,
          organizationId: auth.session.organizationId,
          role: effectiveRole,
          email: auth.session.email,
          fullName: auth.session.fullName,
          orgName: effectiveOrgName,
          subscriptionStatus: effectiveSubStatus,
          subscription_status: effectiveSubStatus,
          planTier: effectivePlanTier,
          plan_tier: effectivePlanTier,
          trialEndsAt: isSuperUser ? null : trialEndsAt,
        }
      }, {
        headers: { 'Access-Control-Allow-Origin': '*' }
      });
    }

    // ------------------------------------------------------------------------
    // POST /api/v1/owner/auth/register, /login or /switch -> Authenticate or register
    // ------------------------------------------------------------------------
    if (request.method === 'POST') {
      let body: any = {};
      try {
        body = await request.json();
      } catch {
        body = {};
      }

      const pathname = url.pathname.toLowerCase();
      const isRegisterAction = pathname.endsWith('/register') ||
                               pathname.endsWith('/signup') ||
                               body.action === 'register' ||
                               body.register === true ||
                               body.is_register === true ||
                               body.mode === 'register';

      const targetUserQuery = `
        SELECT 
          u.id as user_id,
          u.organization_id,
          u.email,
          u.full_name,
          u.role,
          u.password_hash,
          u.created_at as user_created_at,
          o.name as org_name,
          o.org_type,
          o.subscription_status,
          o.trial_ends_at,
          o.vetting_status,
          o.plan_tier,
          o.kyc_status,
          o.kyc_level
        FROM users u
        JOIN organizations o ON u.organization_id = o.id
        WHERE u.is_active = true
      `;

      // ----------------------------------------------------------------------
      // FLUJO DE REGISTRO CON VINCULACIÓN AUTOMÁTICA ZERO-LEAK
      // ----------------------------------------------------------------------
      if (isRegisterAction) {
        const email = body.email ? String(body.email).trim().toLowerCase() : '';
        if (!email || !email.includes('@')) {
          return Response.json({ success: false, error: 'Email de registro obligatorio y con formato válido.' }, { status: 400 });
        }

        // Validación estricta de contraseña (mínimo 6 caracteres, sin fallback inseguro)
        const rawPassword = body.password ? String(body.password).trim() : '';
        if (!rawPassword || rawPassword.length < 6) {
          return Response.json({
            success: false,
            error: 'La contraseña es obligatoria y debe tener al menos 6 caracteres.'
          }, { status: 400 });
        }

        // Garantizar columnas trial_days y trial_ends_at de forma idempotente (llamadas independientes para PGlite / Postgres)
        try {
          await pool.query('ALTER TABLE organizations ADD COLUMN IF NOT EXISTS trial_days integer DEFAULT 15;');
        } catch (_) {}
        try {
          await pool.query("ALTER TABLE organizations ADD COLUMN IF NOT EXISTS trial_ends_at timestamptz DEFAULT (NOW() + INTERVAL '15 days');");
        } catch (_) {}
        await ensureFleetSyncColumns(pool);
        await ensureCircularOffersTable(pool);

        // 1. Bloquear secuestro de cuentas existentes: si ya existe, responder 409 Conflict SIN emitir sesión ni cookie
        const existingUserRes = await pool.query(`${targetUserQuery} AND LOWER(u.email) = $1 LIMIT 1;`, [email]);
        if (existingUserRes.rows.length > 0) {
          return Response.json({
            success: false,
            error: 'Ya existe una cuenta registrada con este correo electrónico. Por favor, inicia sesión.'
          }, { status: 409 });
        }

        // Hash criptográfico con salt aleatorio y scrypt
        const salt = crypto.randomBytes(16).toString('hex');
        const derivedKey = crypto.scryptSync(rawPassword, salt, 64).toString('hex');
        const passwordHash = `scrypt:${salt}:${derivedKey}`;

        const roleCandidate = String(body.role || 'CHARTERER').trim().toUpperCase();
        const allowedRoles = ['CHARTERER', 'OWNER', 'BROKER', 'AGENT'];
        const targetRole = allowedRoles.includes(roleCandidate) ? roleCandidate : 'CHARTERER';
        const rawFullName = String(body.full_name || body.fullName || body.name || '').trim();
        const requestedRef = String(body.ref || url.searchParams.get('ref') || '').trim();

        // Crear organización con estado TRIAL y vetting PENDING (nunca ACTIVE gratis por defecto)
        const companyName = String(
          body.company_name ||
          body.companyName ||
          rawFullName ||
          (targetRole === 'OWNER' ? 'Naviera Atlántico Flota' : targetRole === 'CHARTERER' ? 'Compañía Cargadora' : targetRole === 'AGENT' ? 'Agencia Marítima y Consignaciones' : 'SeaCharter Broker Desk')
        ).trim();
        const orgType = targetRole === 'SUPER_ADMIN' ? 'ADMIN' : targetRole;

        // Garantizar que la restricción CHECK admita AGENT / PORT_AGENT antes del INSERT
        await ensureAgentConstraint(pool);

        // --------------------------------------------------------------------
        // BARRERA ANTI-SUPLANTACIÓN ANTES DE INSERTAR EN organizations / users
        // --------------------------------------------------------------------
        const normCompany = normalizeCompanyName(companyName);
        const emailDomain = email.split('@')[1]?.toLowerCase().trim() || '';
        const isPublicDomain = PUBLIC_EMAIL_DOMAINS.has(emailDomain);
        const isPlatformDomain = PLATFORM_EMAIL_DOMAINS.has(emailDomain);

        if (normCompany && normCompany.length >= 2) {
          const compTokens = normCompany.split(/\s+/).filter((t: string) => t.length >= 3);
          const compToken = compTokens[0] || normCompany;

          // a) Comprobar si existe una empresa coincidente en organizations
          let matchingOrg: any = null;
          try {
            const orgCheckRes = await pool.query(
              `SELECT id, name, contact_email FROM organizations WHERE name ILIKE $1 LIMIT 100;`,
              [`%${compToken}%`]
            );
            matchingOrg = (orgCheckRes.rows || []).find((o: any) =>
              normalizeCompanyName(o.name) === normCompany
            ) || null;
          } catch (oErr) {
            console.warn('[owner-auth] Note querying organizations for anti-impersonation:', oErr);
          }

          // b) Comprobar si existe una empresa coincidente en maritime_companies
          let matchingMcCompanies: any[] = [];
          let hasMaritimeCompanies = false;
          let mcCols = new Set<string>();
          try {
            const mcCheck = await pool.query(
              `SELECT column_name FROM information_schema.columns WHERE LOWER(table_name) = 'maritime_companies';`
            );
            if (mcCheck.rows && mcCheck.rows.length > 0) {
              hasMaritimeCompanies = true;
              mcCols = new Set<string>(mcCheck.rows.map((r: any) => String(r.column_name).toLowerCase()));
            }
          } catch (_) {}

          if (hasMaritimeCompanies) {
            try {
              const selectSql = buildMcSelectCols(mcCols);
              const nameWhere = buildMcNameWhereClause(mcCols, 1);
              const mcTokenRes = await pool.query(
                `SELECT ${selectSql} FROM maritime_companies mc WHERE ${nameWhere} LIMIT 200;`,
                [`%${compToken}%`]
              );
              matchingMcCompanies = (mcTokenRes.rows || []).filter((c: any) =>
                normalizeCompanyName(c.company_name) === normCompany ||
                normalizeCompanyName(c.normalized_name) === normCompany
              );
            } catch (mcErr) {
              console.warn('[owner-auth] Note querying maritime_companies for anti-impersonation:', mcErr);
            }
          }

          const companyMatchesInSystem = Boolean(matchingOrg) || matchingMcCompanies.length > 0;

          // Si existe coincidencia en organizations o maritime_companies Y el usuario NO es isPlatformDomain:
          if (companyMatchesInSystem && !isPlatformDomain) {
            // Comprobar si el usuario tiene invitación válida para esa empresa
            let hasValidInvite = false;
            try {
              const circCheck = await pool.query(
                `SELECT id, circular_ref, shipowner_company_id, shipowner_name, shipowner_email
                 FROM circular_offers
                 WHERE LOWER(shipowner_email) = LOWER($1);`,
                [email]
              );
              if (circCheck.rows && circCheck.rows.length > 0) {
                for (const r of circCheck.rows) {
                  if (requestedRef && String(r.circular_ref || '').trim().toUpperCase() === requestedRef.toUpperCase()) {
                    hasValidInvite = true;
                    break;
                  }
                  if (r.shipowner_name && normalizeCompanyName(r.shipowner_name) === normCompany) {
                    hasValidInvite = true;
                    break;
                  }
                  if (r.shipowner_company_id && matchingMcCompanies.length > 0) {
                    const rawCompId = String(r.shipowner_company_id).replace(/^#/, '');
                    if (matchingMcCompanies.some((mc: any) => String(mc.id) === rawCompId)) {
                      hasValidInvite = true;
                      break;
                    }
                  }
                }
              }
            } catch (_) {}

            if (!hasValidInvite) {
              try {
                const giCheck = await pool.query(
                  `SELECT id, expediente_id FROM guest_invites WHERE LOWER(invited_email) = LOWER($1) LIMIT 1;`,
                  [email]
                );
                if (giCheck.rows && giCheck.rows.length > 0) {
                  hasValidInvite = true;
                }
              } catch (_) {}
            }

            if (!hasValidInvite) {
              try {
                const bfCheck = await pool.query(
                  `SELECT id FROM broker_fixtures
                   WHERE LOWER(client_email) = LOWER($1)
                      OR LOWER(final_recap_email) = LOWER($1)
                      OR LOWER(recap_owner_email) = LOWER($1)
                      OR LOWER(counterparty_email) = LOWER($1)
                   LIMIT 1;`,
                  [email]
                );
                if (bfCheck.rows && bfCheck.rows.length > 0) {
                  hasValidInvite = true;
                }
              } catch (_) {}
            }

            if (!hasValidInvite) {
              // Helper para limpiar dominios
              const cleanHost = (val: unknown): string => {
                if (!val) return '';
                let s = String(val).toLowerCase().trim();
                s = s.replace(/^https?:\/\//, '').replace(/^www\./, '');
                return s.split('/')[0].split('?')[0].split('#')[0].trim();
              };

              let domainMatchesMc = false;
              if (matchingMcCompanies.length > 0) {
                for (const mc of matchingMcCompanies) {
                  const candHosts = [
                    cleanHost(mc.domain),
                    cleanHost(mc.website),
                    cleanHost(mc.website_url),
                  ].filter(Boolean);

                  for (const ch of candHosts) {
                    if (ch === emailDomain || ch.endsWith(`.${emailDomain}`) || emailDomain.endsWith(`.${ch}`)) {
                      domainMatchesMc = true;
                      break;
                    }
                  }
                  if (domainMatchesMc) break;

                  if (mc.desk_email) {
                    const dHost = cleanHost(String(mc.desk_email).split('@')[1] || '');
                    if (dHost && (dHost === emailDomain || dHost.endsWith(`.${emailDomain}`) || emailDomain.endsWith(`.${dHost}`))) {
                      domainMatchesMc = true;
                      break;
                    }
                  }
                  if (mc.fallback_email) {
                    const fbHost = cleanHost(String(mc.fallback_email).split('@')[1] || '');
                    if (fbHost && (fbHost === emailDomain || fbHost.endsWith(`.${emailDomain}`) || emailDomain.endsWith(`.${fbHost}`))) {
                      domainMatchesMc = true;
                      break;
                    }
                  }
                }
              }

              let domainMatchesOrg = false;
              if (matchingOrg) {
                if (matchingOrg.contact_email) {
                  const oHost = cleanHost(String(matchingOrg.contact_email).split('@')[1] || '');
                  if (oHost && (oHost === emailDomain || oHost.endsWith(`.${emailDomain}`) || emailDomain.endsWith(`.${oHost}`))) {
                    domainMatchesOrg = true;
                  }
                }
                if (!domainMatchesOrg) {
                  try {
                    const orgUsers = await pool.query(
                      `SELECT email FROM users WHERE organization_id = $1 LIMIT 10;`,
                      [matchingOrg.id]
                    );
                    for (const ou of orgUsers.rows || []) {
                      const ouHost = cleanHost(String(ou.email).split('@')[1] || '');
                      if (ouHost && (ouHost === emailDomain || ouHost.endsWith(`.${emailDomain}`) || emailDomain.endsWith(`.${ouHost}`))) {
                        domainMatchesOrg = true;
                        break;
                      }
                    }
                  } catch (_) {}
                }
              }

              const domainMatches = (matchingMcCompanies.length > 0 ? domainMatchesMc : false) ||
                                    (matchingOrg ? domainMatchesOrg : false);

              // Si emailDomain es público O no corresponde con el dominio/web/desk_email de la empresa:
              if (isPublicDomain || !domainMatches) {
                return Response.json({
                  success: false,
                  code: 'IMPERSONATION_BLOCKED',
                  error: 'Acceso denegado: Estás intentando entrar en una suite profesional protegida intentando suplantar a una empresa registrada. El alta requiere correo corporativo verificado o invitación oficial (Magic Link).'
                }, { status: 403 });
              }
            }
          }
        }

        const trialDays = Number(body.trial_days || body.trialDays) || 15;
        const regPlanTier = targetRole === 'CHARTERER' ? 'CHARTERER_60' : (targetRole === 'OWNER' ? 'OWNER' : (targetRole === 'BROKER' ? 'BROKER' : 'AGENT'));

        let org: any;
        try {
          const orgRes = await pool.query(`
            INSERT INTO organizations (id, name, org_type, subscription_status, vetting_status, trial_ends_at, trial_days, plan_tier)
            VALUES (gen_random_uuid(), $1, $2, 'TRIAL', 'PENDING', NOW() + INTERVAL '15 days', $3, $4)
            RETURNING id, name, org_type, subscription_status, trial_ends_at, trial_days, vetting_status, plan_tier;
          `, [companyName, orgType, trialDays, regPlanTier]);
          org = orgRes.rows[0];
        } catch (orgErr: any) {
          const errMsg = String(orgErr?.message || '');
          const errCode = String(orgErr?.code || '');
          if (
            errCode === '23505' ||
            errMsg.includes('organizations_name_key') ||
            errMsg.includes('organizations_name') ||
            errMsg.includes('unique constraint') ||
            errMsg.includes('duplicate key')
          ) {
            return Response.json({
              success: false,
              error: 'Esta empresa ya está registrada en SeaCharter Core PRO. Inicia sesión con tu cuenta corporativa o solicita acceso al administrador de tu organización.'
            }, { status: 409 });
          }
          throw orgErr;
        }

        const fullName = rawFullName || (email.split('@')[0] ? email.split('@')[0].charAt(0).toUpperCase() + email.split('@')[0].slice(1) : 'Usuario');

        let newUserRes: any;
        try {
          newUserRes = await pool.query(`
            INSERT INTO users (id, organization_id, email, password_hash, full_name, role, is_active)
            VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, true)
            RETURNING id as user_id, organization_id, email, full_name, role;
          `, [org.id, email, passwordHash, fullName, targetRole]);
        } catch (uErr: any) {
          const errMsg = String(uErr?.message || '');
          const errCode = String(uErr?.code || '');
          if (errCode === '23505' || errMsg.includes('users_email') || errMsg.includes('duplicate key')) {
            return Response.json({
              success: false,
              error: 'Ya existe una cuenta registrada con este correo electrónico. Por favor, inicia sesión.'
            }, { status: 409 });
          }
          throw uErr;
        }

        const user = {
          ...newUserRes.rows[0],
          org_name: org.name,
          org_type: org.org_type,
          subscription_status: org.subscription_status,
          trial_ends_at: org.trial_ends_at,
          vetting_status: org.vetting_status,
        };

        // 2. VINCULACIÓN ZERO-LEAK: Buscar ÚNICAMENTE expedientes con el MISMO email exacto
        let linked_expedientes_count = 0;
        let claimed_ref: string | null = null;

        try {
          // 2.1 En broker_fixtures: si existen filas donde LOWER(client_email) = LOWER($1) o LOWER(final_recap_email) = LOWER($1),
          // actualizar client_is_registered = true y updated_at = NOW().
          await pool.query(`
            UPDATE broker_fixtures
            SET client_is_registered = true, updated_at = NOW()
            WHERE LOWER(client_email) = LOWER($1) OR LOWER(final_recap_email) = LOWER($1);
          `, [user.email]);

          // Vincular ofertas de circular_offers asociadas al correo del armador
          try {
            await pool.query(`
              UPDATE circular_offers
              SET updated_at = NOW()
              WHERE LOWER(shipowner_email) = LOWER($1);
            `, [user.email]);
          } catch (_) {}

          // 2.2 Contabilizar cuántos expedientes previos (broker_fixtures) o invitaciones (guest_invites) corresponden a ese email
          const bfRes = await pool.query(`
            SELECT id, cargo_route_id
            FROM broker_fixtures
            WHERE LOWER(client_email) = LOWER($1)
               OR LOWER(final_recap_email) = LOWER($1)
               OR LOWER(recap_owner_email) = LOWER($1)
               OR LOWER(counterparty_email) = LOWER($1);
          `, [user.email]);

          let giRows: any[] = [];
          try {
            const giRes = await pool.query(`
              SELECT id, expediente_id
              FROM guest_invites
              WHERE LOWER(invited_email) = LOWER($1);
            `, [user.email]);
            giRows = giRes.rows || [];
          } catch (giErr: any) {
            console.warn('[owner-auth] Note querying guest_invites for linking:', giErr?.message || giErr);
          }

          linked_expedientes_count = (bfRes.rowCount || 0) + (giRows.length || 0);

          if (requestedRef) {
            const normReqRef = requestedRef.trim().toUpperCase();
            const hasBf = (bfRes.rows || []).some((r: any) =>
              String(r.cargo_route_id || '').trim().toUpperCase() === normReqRef ||
              String(r.id || '') === requestedRef ||
              `OFF-${r.id}`.toUpperCase() === normReqRef
            );
            const hasGi = giRows.some((r: any) =>
              String(r.expediente_id || '').trim().toUpperCase() === normReqRef ||
              `OFF-${r.expediente_id}`.toUpperCase() === normReqRef
            );
            if (hasBf || hasGi) {
              claimed_ref = requestedRef;
            }
          }
        } catch (linkErr: any) {
          console.warn('[owner-auth] Note linking user expedientes (zero-leak):', linkErr?.message || linkErr);
        }

        // Asynchronous DataBridge reputation event emission (non-blocking)
        try {
          await emitReputationEvent({
            event_type: 'ACCOUNT_REGISTERED',
            role: user.role,
            expediente_ref: claimed_ref || `REG-${user.user_id}`,
            email: user.email,
            company_name: user.org_name,
            contact_name: user.full_name,
          });
        } catch (repErr) {
          console.warn('[owner-auth] Non-blocking reputation event error on register:', repErr);
        }

        // 3. AUTO-VINCULACIÓN SEGURA DE FLOTA REAL (ZERO-LEAK)
        let verifiedCompanyId: string | null = null;
        let offeredImos: string[] = [];
        let synced_vessels_count = 0;

        if (targetRole === 'OWNER') {
          try {
            const resolved = await resolveVerifiedCompanyFromInvites(pool, user.email, requestedRef, companyName);
            verifiedCompanyId = resolved.verifiedCompanyId;
            offeredImos = resolved.offeredImos;

            if (verifiedCompanyId) {
              try {
                await pool.query(`
                  UPDATE organizations
                  SET linked_company_id = $1
                  WHERE id = $2 AND linked_company_id IS NULL;
                `, [verifiedCompanyId, user.organization_id]);
              } catch (upOrgErr) {
                console.warn('[owner-auth] Note saving linked_company_id on register:', upOrgErr);
              }
            }

            if (verifiedCompanyId || offeredImos.length > 0) {
              const syncRes = await syncVerifiedOwnerFleet(pool, user.organization_id, verifiedCompanyId, offeredImos, companyName);
              synced_vessels_count = syncRes.synced_vessels_count;
            }
          } catch (circErr) {
            console.warn('[owner-auth] Note resolving circular_offers on register:', circErr);
          }
        }

        const signedToken = signSessionToken({
          userId: user.user_id,
          role: user.role,
          organizationId: user.organization_id,
        });

        return Response.json({
          success: true,
          message: `Usuario registrado con éxito como ${user.role} (${user.org_name}).`,
          session: {
            token: signedToken || user.user_id,
            userId: user.user_id,
            organizationId: user.organization_id,
            role: user.role,
            email: user.email,
            fullName: user.full_name,
            orgName: user.org_name,
            subscriptionStatus: user.subscription_status || 'TRIAL',
            subscription_status: user.subscription_status || 'TRIAL',
            planTier: regPlanTier,
            plan_tier: regPlanTier,
            trialEndsAt: computeTrialEndsAt(user.trial_ends_at),
          },
          user: {
            id: user.user_id,
            email: user.email,
            fullName: user.full_name,
            role: user.role,
          },
          organization: {
            id: user.organization_id,
            name: user.org_name,
            orgType: user.org_type,
            subscriptionStatus: user.subscription_status || 'TRIAL',
            subscription_status: user.subscription_status || 'TRIAL',
            planTier: regPlanTier,
            plan_tier: regPlanTier,
            trialEndsAt: computeTrialEndsAt(user.trial_ends_at),
            trial_ends_at: user.trial_ends_at,
            trial_days: trialDays,
            vettingStatus: user.vetting_status,
            linked_company_id: verifiedCompanyId || null,
            linkedCompanyId: verifiedCompanyId || null,
          },
          trial_days: trialDays,
          linked_expedientes_count,
          claimed_ref,
          synced_vessels_count,
          linked_company_id: verifiedCompanyId || null,
        }, {
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Set-Cookie': signedToken
              ? buildSignedSessionCookie(signedToken, request)
              : `seacharter_user_id=${user.user_id}; Path=/; SameSite=Lax`,
          }
        });
      }

      // ----------------------------------------------------------------------
      // FLUJO HABITUAL DE LOGIN / SWITCH DE ROL (INTACTO SIN REGRESIONES)
      // ----------------------------------------------------------------------
      const role = String(body.role || 'OWNER').toUpperCase();
      const email = body.email ? String(body.email).trim().toLowerCase() : '';

      let rows: any[] = [];
      if (email) {
        const res = await pool.query(`${targetUserQuery} AND LOWER(u.email) = $1 LIMIT 1;`, [email]);
        rows = res.rows;

        // Soporte si chartering@chartercorepro.com o superadmin aún no tiene fila directa pero existe la org admin
        if (rows.length === 0 && (email === 'chartering@chartercorepro.com' || role === 'SUPER_ADMIN')) {
          const adminRes = await pool.query(`${targetUserQuery} AND (u.role = 'SUPER_ADMIN' OR u.role = 'ADMIN') LIMIT 1;`);
          if (adminRes.rows.length > 0) {
            rows = adminRes.rows;
          }
        }
      } else if (role === 'SUPER_ADMIN') {
        const res = await pool.query(`${targetUserQuery} AND u.role = 'SUPER_ADMIN' LIMIT 1;`);
        rows = res.rows;
      } else {
        const res = await pool.query(`${targetUserQuery} AND u.role = 'OWNER' LIMIT 1;`);
        rows = res.rows;
      }

      if (rows.length === 0) {
        return Response.json({ success: false, error: 'Credenciales o usuario no encontrado.' }, { status: 404 });
      }

      const user = rows[0];

      // Verificación de contraseña segura (scrypt o variable de entorno SUPERADMIN_PASSWORD para Super Admin)
      const isLoginEndpoint = url.pathname.toLowerCase().endsWith('/login');
      const rawPassword = body.password ? String(body.password).trim() : '';

      if (isLoginEndpoint && !rawPassword) {
        return Response.json({ success: false, error: 'Contraseña requerida.' }, { status: 401 });
      }

      let passwordVerified = false;
      if (rawPassword || isLoginEndpoint) {

        // 1. Verificación mediante scrypt si existe formato scrypt:salt:key
        if (user.password_hash && typeof user.password_hash === 'string' && user.password_hash.startsWith('scrypt:')) {
          try {
            const parts = user.password_hash.split(':');
            if (parts.length === 3) {
              const salt = parts[1];
              const expectedKey = parts[2];
              const actualKey = crypto.scryptSync(rawPassword, salt, 64).toString('hex');
              if (actualKey.length === expectedKey.length && crypto.timingSafeEqual(Buffer.from(actualKey, 'hex'), Buffer.from(expectedKey, 'hex'))) {
                passwordVerified = true;
              }
            }
          } catch (_) {}
        }

        // 2. Soporte Super Admin / chartering@chartercorepro.com contra process.env.SUPERADMIN_PASSWORD
        if (!passwordVerified && (user.role === 'SUPER_ADMIN' || user.role === 'ADMIN' || email === 'chartering@chartercorepro.com')) {
          const superadminEnvPass = (process.env.SUPERADMIN_PASSWORD || '').trim();
          if (superadminEnvPass) {
            const bufRaw = Buffer.from(rawPassword);
            const bufEnv = Buffer.from(superadminEnvPass);
            if (Buffer.byteLength(bufRaw) === Buffer.byteLength(bufEnv)) {
              try {
                if (crypto.timingSafeEqual(bufRaw, bufEnv)) {
                  passwordVerified = true;
                }
              } catch (_) {}
            }
          }
        }

        if (!passwordVerified) {
          return Response.json({ success: false, error: 'Contraseña incorrecta.' }, { status: 401 });
        }
      }

      // Verificación de promoción segura a OWNER si el usuario preexistente fue invitado en circular_offers
      let finalRole = user.role;
      let finalOrgType = user.org_type;
      let finalSubStatus = user.subscription_status || 'TRIAL';
      let finalTrialDays = user.trial_days || 15;
      let finalTrialEndsAt = user.trial_ends_at;

      const isSuperUser = String(user.email || '').toLowerCase() === 'chartering@chartercorepro.com' ||
                          user.role === 'SUPER_ADMIN' ||
                          user.role === 'ADMIN';

      const requestedRole = String(body.requested_role || '').trim().toUpperCase();
      if (requestedRole === 'OWNER' && (user.role === 'CHARTERER' || user.role === 'AGENT')) {
        let isInvitedShipowner = false;
        try {
          const circCheck = await pool.query(
            `SELECT 1 FROM circular_offers WHERE LOWER(shipowner_email) = LOWER($1) LIMIT 1;`,
            [user.email]
          );
          if (circCheck.rows && circCheck.rows.length > 0) {
            isInvitedShipowner = true;
          }
        } catch (circErr) {
          console.warn('[owner-auth] Note checking circular_offers for owner promotion:', circErr);
        }

        if (isInvitedShipowner) {
          try {
            await pool.query(`UPDATE users SET role = 'OWNER' WHERE id = $1;`, [user.user_id]);
            await pool.query(`
              UPDATE organizations 
              SET org_type = 'OWNER', 
                  subscription_status = 'TRIAL', 
                  trial_days = 15, 
                  trial_ends_at = COALESCE(trial_ends_at, NOW() + INTERVAL '15 days')
              WHERE id = $1;
            `, [user.organization_id]);

            finalRole = 'OWNER';
            finalOrgType = 'OWNER';
            finalSubStatus = 'TRIAL';
            finalTrialDays = 15;
            finalTrialEndsAt = user.trial_ends_at || new Date(Date.now() + 15 * 86400000).toISOString();
            user.role = 'OWNER';
            user.org_type = 'OWNER';
            user.subscription_status = 'TRIAL';
            user.trial_days = 15;
          } catch (upErr) {
            console.warn('[owner-auth] Note promoting invited shipowner on login:', upErr);
          }
        }
      }

      const subStatus = finalSubStatus;
      const trialEndsAt = subStatus === 'TRIAL'
        ? computeTrialEndsAt(finalTrialEndsAt, user.user_created_at)
        : (finalTrialEndsAt ? new Date(finalTrialEndsAt).toISOString() : null);

      // Sincronización segura de flota para rol OWNER en login
      let synced_vessels_count = 0;
      let effectiveLinkedCompanyId: string | null = null;

      if (finalRole === 'OWNER') {
        try {
          await ensureFleetSyncColumns(pool);
          await ensureCircularOffersTable(pool);

          // 1. Obtener linked_company_id ya existente en organizations
          try {
            const orgCheck = await pool.query(
              `SELECT linked_company_id FROM organizations WHERE id = $1;`,
              [user.organization_id]
            );
            if (orgCheck.rows.length > 0 && orgCheck.rows[0].linked_company_id) {
              effectiveLinkedCompanyId = String(orgCheck.rows[0].linked_company_id).trim();
            }
          } catch (_) {}

          // 2. Resolver empresa verificada desde invitaciones o razón social (orden estricto anti-suplantación)
          const loginClaimedRef = String(body.ref || url.searchParams.get('ref') || '').trim();
          const resolved = await resolveVerifiedCompanyFromInvites(pool, user.email, loginClaimedRef, user.org_name);
          const verifiedCompanyId = resolved.verifiedCompanyId;
          const offeredImos = resolved.offeredImos;

          // Si hay company_id verificado y la organización aún no lo tenía, persistirlo (sin sobrescribir)
          if (verifiedCompanyId && !effectiveLinkedCompanyId) {
            try {
              await pool.query(`
                UPDATE organizations
                SET linked_company_id = $1
                WHERE id = $2 AND linked_company_id IS NULL;
              `, [verifiedCompanyId, user.organization_id]);
              effectiveLinkedCompanyId = verifiedCompanyId;
            } catch (upOrgErr) {
              console.warn('[owner-auth] Note updating linked_company_id on login:', upOrgErr);
            }
          } else if (verifiedCompanyId && effectiveLinkedCompanyId && verifiedCompanyId !== effectiveLinkedCompanyId) {
            // Autocuración: si la organización ya tenía linked_company_id pero no tiene buques en vessels_master,
            // y resolveVerifiedCompanyFromInvites resolvió un verifiedCompanyId distinto con buques reales (o fleet_count > 0):
            let currentHasVessels = false;
            try {
              const chk = await pool.query(
                `SELECT 1 FROM vessels_master WHERE owner_company_id = $1::integer LIMIT 1;`,
                [parseInt(effectiveLinkedCompanyId, 10)]
              );
              currentHasVessels = Boolean(chk.rows && chk.rows.length > 0);
            } catch (_) {}

            if (!currentHasVessels) {
              let verifiedHasFleet = false;
              try {
                const vChk = await pool.query(
                  `SELECT 1 FROM vessels_master WHERE owner_company_id = $1::integer LIMIT 1;`,
                  [parseInt(verifiedCompanyId, 10)]
                );
                verifiedHasFleet = Boolean(vChk.rows && vChk.rows.length > 0);
                if (!verifiedHasFleet) {
                  const mcChk = await pool.query(
                    `SELECT fleet_count FROM maritime_companies WHERE id = $1::integer LIMIT 1;`,
                    [parseInt(verifiedCompanyId, 10)]
                  );
                  verifiedHasFleet = Number(mcChk.rows[0]?.fleet_count || 0) > 0;
                }
              } catch (_) {}

              if (verifiedHasFleet) {
                try {
                  await pool.query(
                    `UPDATE organizations SET linked_company_id = $1 WHERE id = $2;`,
                    [verifiedCompanyId, user.organization_id]
                  );
                  effectiveLinkedCompanyId = verifiedCompanyId;
                } catch (upOrgErr) {
                  console.warn('[owner-auth] Note updating healed linked_company_id on login:', upOrgErr);
                }
              }
            }
          }

          // 3. Sincronizar flota verificada si existe company_id o buques ofertados
          if (effectiveLinkedCompanyId || offeredImos.length > 0) {
            const syncRes = await syncVerifiedOwnerFleet(pool, user.organization_id, effectiveLinkedCompanyId, offeredImos, user.org_name);
            synced_vessels_count = syncRes.synced_vessels_count;
          }
        } catch (syncErr: any) {
          console.warn('[owner-auth] Note syncing owner fleet on login:', syncErr?.message || syncErr);
        }
      }

        let effectivePlanTier: string;
        const orgTypeStr = String(finalOrgType || '').toUpperCase();
        const rawPlanTier = user.plan_tier ? String(user.plan_tier).trim().toUpperCase() : null;
        if (isSuperUser || finalRole === 'SUPER_ADMIN' || finalRole === 'ADMIN' || orgTypeStr === 'ADMIN') {
          effectivePlanTier = rawPlanTier || 'ADMIN';
        } else if (orgTypeStr === 'CHARTERER' || finalRole === 'CHARTERER') {
          effectivePlanTier = rawPlanTier === 'CHARTERER_PRO' ? 'CHARTERER_PRO' : 'CHARTERER_60';
        } else if (orgTypeStr === 'OWNER' || finalRole === 'OWNER') {
          effectivePlanTier = rawPlanTier || 'OWNER';
        } else if (orgTypeStr === 'BROKER' || finalRole === 'BROKER') {
          effectivePlanTier = rawPlanTier || 'BROKER';
        } else if (orgTypeStr === 'AGENT' || orgTypeStr === 'PORT_AGENT' || finalRole === 'AGENT') {
          effectivePlanTier = rawPlanTier || 'AGENT';
        } else {
          effectivePlanTier = rawPlanTier || 'CHARTERER_60';
        }

        const effectiveRole = isSuperUser ? 'SUPER_ADMIN' : finalRole;
        const effectiveOrgType = isSuperUser ? 'ADMIN' : finalOrgType;
        const effectiveSubStatus = isSuperUser ? 'ACTIVE' : subStatus;
        const effectiveOrgName = String(user.email || '').toLowerCase() === 'chartering@chartercorepro.com'
          ? 'Charter Core PRO'
          : (isSuperUser ? (user.org_name || 'Charter Core PRO') : user.org_name);

        // /switch admite peticiones sin contraseña: solo se firma si la identidad está probada
        // (contraseña verificada, o sesión firmada previa del mismo usuario o de un administrador).
        let canSign = passwordVerified;
        if (!canSign && findSignedSessionToken(request)) {
          const current = await extractOwnerSession(request).catch(() => null);
          canSign = current?.authMode === 'signed' &&
            (current.userId === user.user_id || ['SUPER_ADMIN', 'ADMIN'].includes(current.role));
        }
        const signedToken = canSign
          ? signSessionToken({ userId: user.user_id, role: effectiveRole, organizationId: user.organization_id })
          : null;

        return Response.json({
          success: true,
          message: `Sesión iniciada con éxito como ${effectiveRole} (${effectiveOrgName}).`,
          session: {
            token: signedToken || user.user_id,
            userId: user.user_id,
            organizationId: user.organization_id,
            role: effectiveRole,
            email: user.email,
            fullName: user.full_name,
            orgName: effectiveOrgName,
            subscriptionStatus: effectiveSubStatus,
            subscription_status: effectiveSubStatus,
            planTier: effectivePlanTier,
            plan_tier: effectivePlanTier,
            trialEndsAt: isSuperUser ? null : trialEndsAt,
            trial_days: finalTrialDays,
          },
          user: {
            id: user.user_id,
            email: user.email,
            fullName: user.full_name,
            role: effectiveRole,
          },
          organization: {
            id: user.organization_id,
            name: effectiveOrgName,
            orgType: effectiveOrgType,
            org_type: effectiveOrgType,
            subscriptionStatus: effectiveSubStatus,
            subscription_status: effectiveSubStatus,
            planTier: effectivePlanTier,
            plan_tier: effectivePlanTier,
            trialEndsAt: isSuperUser ? null : trialEndsAt,
            trial_ends_at: isSuperUser ? null : finalTrialEndsAt,
            trial_days: finalTrialDays,
            vettingStatus: isSuperUser ? 'VERIFIED' : user.vetting_status,
            kycStatus: user.kyc_status || null,
            kyc_status: user.kyc_status || null,
            kycLevel: Number(user.kyc_level ?? 0),
            kyc_level: Number(user.kyc_level ?? 0),
            linked_company_id: effectiveLinkedCompanyId || null,
            linkedCompanyId: effectiveLinkedCompanyId || null,
          },
        trial_days: finalTrialDays,
        synced_vessels_count,
        linked_company_id: effectiveLinkedCompanyId || null,
      }, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Set-Cookie': signedToken
              ? buildSignedSessionCookie(signedToken, request)
              : `seacharter_user_id=${user.user_id}; Path=/; SameSite=Lax`,
        }
      });
    }

    return Response.json({ success: false, error: 'Método no permitido (HTTP 405)' }, { status: 405 });

  } catch (error: any) {
    console.error('[owner-auth] Error in auth endpoint:', error);
    return Response.json({
      success: false,
      error: `Error de servidor: ${error?.message || 'Error desconocido'}`
    }, { status: 500 });
  }
};

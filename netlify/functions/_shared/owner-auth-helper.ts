import { Pool } from 'pg';
import { getPool } from '../../../db/index.js';
import {
  findSignedSessionToken,
  getAuthTransitionFlags,
  isSignedSessionToken,
  verifySessionToken,
} from './session-token-helper.js';

export interface OwnerSessionContext {
  userId: string;
  organizationId: string;
  role: 'SUPER_ADMIN' | 'ADMIN' | 'OWNER' | 'CHARTERER' | 'BROKER';
  email: string;
  fullName: string | null;
  orgName: string;
  orgType: string;
  subscriptionStatus: string;
  trialEndsAt: string | null;
  vettingStatus: string;
  planTier?: string;
  taxIdVat?: string | null;
  fiscalAddress?: string | null;
  contactEmail?: string | null;
  countryCode?: string | null;
  /** Metadato interno no sensible: cómo se autenticó la petición. */
  authMode?: 'signed' | 'legacy' | 'demo_fallback';
}

export interface AuthResult {
  session?: OwnerSessionContext;
  error?: string;
  status: number;
}

export const RDM_ADMIN_ORG_ID = '710ffd09-8d0f-4a04-9c61-68f04ce8e868';
export const DEMO_OWNER_ORG_ID = '821aee12-9e1b-4f12-a123-55f04ce8e999';
export const DEMO_CHARTERER_ORG_ID = '932bff23-0f2c-5a23-b234-66a15de9f111';
export const DEMO_BROKER_ORG_ID = '6a11bb22-3c4d-5e6f-7a8b-9c0d1e2f3a4b';
export const DEMO_BROKER_USER_ID = '1c8db801-b053-4847-bbc4-edd7d0abbe0e';

let seedCompleted = false;

/**
 * Ensures default organizations, users, and initial operational records
 * exist for both SUPER_ADMIN (Rodahmar) and OWNER (Naviera Atlántico Sur).
 */
export async function ensureSeedData(pool: Pool): Promise<boolean> {
  if (process.env.ENABLE_DEMO_SEED !== 'true') return false;
  if (seedCompleted) return false;

  try {
    // 0. Ensure KYC columns on organizations table exist
    await pool.query(`
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan_tier text;
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS databridge_company_id integer;
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS tax_id_vat text;
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS country_code char(2);
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS fiscal_address text;
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS contact_email text;
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS kyc_level smallint DEFAULT 0 NOT NULL;
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS kyc_status text DEFAULT 'UNVERIFIED' NOT NULL;
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS kyc_valid_until date;
      CREATE INDEX IF NOT EXISTS organizations_tax_id_vat_idx ON organizations (tax_id_vat);
      CREATE INDEX IF NOT EXISTS organizations_databridge_company_id_idx ON organizations (databridge_company_id);

      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS load_rate_mt_day integer;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS discharge_rate_mt_day integer;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS load_laytime_terms text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS discharge_laytime_terms text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS freight_terms text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS charterer_response_status text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS counter_offer_rate numeric;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS counter_offer_notes text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS counter_offer_at timestamptz;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS accepted_by_charterer_at timestamptz;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS contact_unlocked_at timestamptz;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS contact_unlocked_by text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS owner_contact_snapshot jsonb;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS charterer_contact_snapshot jsonb;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS mandate_proof_data text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS mandate_proof_mime text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS mandate_proof_name text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS mandate_proof_size integer;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS target_channel text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS source_type text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS broker_fixture_id text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS broker_user_id text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS broker_display_name text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS mandate_type text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS mandate_doc_sha256 text;
      ALTER TABLE cargo_inquiries ADD COLUMN IF NOT EXISTS mandate_status text;

      ALTER TABLE broker_private_orders ADD COLUMN IF NOT EXISTS mandate_type text;
      ALTER TABLE broker_private_orders ADD COLUMN IF NOT EXISTS mandate_doc_sha256 text;
      ALTER TABLE broker_private_orders ADD COLUMN IF NOT EXISTS mandate_status text;
      ALTER TABLE broker_private_orders ADD COLUMN IF NOT EXISTS mandate_doc_data text;
      ALTER TABLE broker_private_orders ADD COLUMN IF NOT EXISTS mandate_doc_mime text;
      ALTER TABLE broker_private_orders ADD COLUMN IF NOT EXISTS mandate_doc_name text;
      ALTER TABLE broker_private_orders ADD COLUMN IF NOT EXISTS mandate_doc_size integer;

      ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
      ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role = ANY (ARRAY['SUPER_ADMIN'::text, 'ADMIN'::text, 'OWNER'::text, 'CHARTERER'::text, 'BROKER'::text, 'AGENT'::text, 'PORT_AGENT'::text]));

      ALTER TABLE organizations DROP CONSTRAINT IF EXISTS organizations_org_type_check;
      ALTER TABLE organizations ADD CONSTRAINT organizations_org_type_check CHECK (org_type = ANY (ARRAY['ADMIN'::text, 'OWNER'::text, 'CHARTERER'::text, 'BROKER'::text, 'SHIPPER'::text, 'FREIGHT_FORWARDER'::text, 'AGENT'::text, 'PORT_AGENT'::text]));

      ALTER TABLE cargo_inquiries DROP CONSTRAINT IF EXISTS cargo_inquiries_status_check;
      ALTER TABLE cargo_inquiries ADD CONSTRAINT cargo_inquiries_status_check CHECK (status = ANY (ARRAY['PENDING'::text, 'QUOTED'::text, 'QUOTED_TO_BROKER'::text, 'COUNTER_OFFER'::text, 'ACCEPTED_PENDING_OWNER'::text, 'CONTACT_UNLOCKED'::text, 'DECLINED'::text, 'REJECTED'::text]));
    `);

    // 1. Check or insert Admin Org
    await pool.query(`
      INSERT INTO organizations (id, name, org_type, subscription_status, vetting_status, plan_tier)
      VALUES ($1, 'Rodahmar Maritime Operations SL', 'ADMIN', 'ACTIVE', 'VERIFIED', 'ADMIN')
      ON CONFLICT (id) DO UPDATE SET
        org_type = 'ADMIN',
        subscription_status = 'ACTIVE',
        vetting_status = 'VERIFIED',
        plan_tier = COALESCE(organizations.plan_tier, 'ADMIN');
    `, [RDM_ADMIN_ORG_ID]);

    // 2. Check or insert Owner Org
    await pool.query(`
      INSERT INTO organizations (id, name, org_type, subscription_status, vetting_status, tax_id_vat, country_code, fiscal_address, contact_email, plan_tier)
      VALUES ($1, 'Naviera Atlántico Sur SL', 'OWNER', 'ACTIVE', 'VERIFIED', 'B98765432', 'ES', 'Paseo del Muelle 12, 39004 Santander, España', 'chartering@atlanticosur.com', 'OWNER')
      ON CONFLICT (id) DO UPDATE SET
        tax_id_vat = COALESCE(organizations.tax_id_vat, EXCLUDED.tax_id_vat),
        fiscal_address = COALESCE(organizations.fiscal_address, EXCLUDED.fiscal_address),
        contact_email = COALESCE(organizations.contact_email, EXCLUDED.contact_email),
        plan_tier = COALESCE(organizations.plan_tier, 'OWNER');
    `, [DEMO_OWNER_ORG_ID]);

    // 3. Check or insert Charterer Org
    await pool.query(`
      INSERT INTO organizations (id, name, org_type, subscription_status, vetting_status, tax_id_vat, country_code, kyc_level, kyc_status, plan_tier)
      VALUES ($1, 'Glencore Agriculture B.V.', 'CHARTERER', 'ACTIVE', 'VERIFIED', 'NL807212345B01', 'NL', 2, 'VERIFIED_L2', 'CHARTERER_60')
      ON CONFLICT (id) DO UPDATE SET
        tax_id_vat = COALESCE(organizations.tax_id_vat, EXCLUDED.tax_id_vat),
        country_code = COALESCE(organizations.country_code, EXCLUDED.country_code),
        kyc_level = CASE WHEN organizations.kyc_level = 0 THEN EXCLUDED.kyc_level ELSE organizations.kyc_level END,
        kyc_status = CASE WHEN organizations.kyc_status = 'UNVERIFIED' THEN EXCLUDED.kyc_status ELSE organizations.kyc_status END,
        plan_tier = COALESCE(organizations.plan_tier, 'CHARTERER_60');
    `, [DEMO_CHARTERER_ORG_ID]);

    // 4. Check or insert Broker Org
    await pool.query(`
      INSERT INTO organizations (id, name, org_type, subscription_status, vetting_status, country_code, contact_email, plan_tier)
      VALUES ($1, 'SeaCharter Broker Desk PRO SL', 'BROKER', 'ACTIVE', 'VERIFIED', 'ES', 'broker@seacharter.com', 'BROKER')
      ON CONFLICT (id) DO UPDATE SET
        org_type = 'BROKER',
        subscription_status = 'ACTIVE',
        vetting_status = 'VERIFIED',
        plan_tier = COALESCE(organizations.plan_tier, 'BROKER');
    `, [DEMO_BROKER_ORG_ID]);

    // 5. Ensure users exist (sin target: cubre conflictos de id y de users_email_key)
    await pool.query(`
      INSERT INTO users (id, organization_id, email, password_hash, full_name, role, is_active)
      VALUES 
        ('11111111-1111-1111-1111-111111111111', $1, 'admin@rodahmar.com', 'scrypt:admin', 'Rodahmar Super Admin', 'SUPER_ADMIN', true),
        ('22222222-2222-2222-2222-222222222222', $2, 'owner@atlanticosur.com', 'scrypt:owner', 'Cap. Fernando Morales (Armador)', 'OWNER', true),
        ('33333333-3333-3333-3333-333333333333', $3, 'charterer@glencore.com', 'scrypt:charterer', 'Sarah Jenkins (Fletador)', 'CHARTERER', true),
        ($4, $5, 'broker@seacharter.com', 'scrypt:broker', 'SeaCharter Broker Desk User', 'BROKER', true)
      ON CONFLICT DO NOTHING;
    `, [RDM_ADMIN_ORG_ID, DEMO_OWNER_ORG_ID, DEMO_CHARTERER_ORG_ID, DEMO_BROKER_USER_ID, DEMO_BROKER_ORG_ID]);

    // 4. Ensure demo vessel positions exist for owner org
    const positionsCheck = await pool.query(
      'SELECT COUNT(*) FROM owner_vessel_positions WHERE organization_id = $1;',
      [DEMO_OWNER_ORG_ID]
    );

    if (parseInt(positionsCheck.rows[0].count, 10) === 0) {
      const pos1Res = await pool.query(`
        INSERT INTO owner_vessel_positions (
          id, organization_id, imo_number, open_port, open_date,
          public_zone_label, dwt_range_label, commercial_status, is_public_anonymized, notes
        ) VALUES (
          '44444444-4444-4444-4444-444444444441', $1, '9187928', 'Santander', '2026-12-06',
          'Bay of Biscay / Cantabria', '5k-10k MT Mini-Bulker', 'OPEN', true,
          'Buque disponible tras descarga de fertilizantes. Grúas 2x25t y pontones de entrepuente.'
        ) RETURNING id;
      `, [DEMO_OWNER_ORG_ID]);

      const pos2Res = await pool.query(`
        INSERT INTO owner_vessel_positions (
          id, organization_id, imo_number, open_port, open_date,
          public_zone_label, dwt_range_label, commercial_status, is_public_anonymized, notes
        ) VALUES (
          '44444444-4444-4444-4444-444444444442', $1, '9430179', 'Valencia', '2026-12-09',
          'Western Mediterranean / Spain', '45k-50k MT Handymax', 'OPEN', true,
          'Tanques limpios y desgasificados, apto para graneles limpios y productos CPP.'
        ) RETURNING id;
      `, [DEMO_OWNER_ORG_ID]);

      await pool.query(`
        INSERT INTO owner_vessel_positions (
          id, organization_id, imo_number, open_port, open_date,
          public_zone_label, dwt_range_label, commercial_status, is_public_anonymized, notes
        ) VALUES (
          '44444444-4444-4444-4444-444444444443', $1, '9591820', 'Algeciras', '2026-12-18',
          'Strait of Gibraltar / Med', '30k-35k MT Handysize', 'FIXED', true,
          'Fijado bajo contrato NAS/2026-0101. En descarga programada en Algeciras.'
        );
      `, [DEMO_OWNER_ORG_ID]);

      await pool.query(`
        INSERT INTO owner_vessel_positions (
          id, organization_id, imo_number, open_port, open_date,
          public_zone_label, dwt_range_label, commercial_status, is_public_anonymized, notes
        ) VALUES (
          '44444444-4444-4444-4444-444444444444', $1, '9416886', 'Ceuta', '2026-12-12',
          'Strait of Gibraltar', 'Small Tanker / Bunkering', 'ON_SUBS', true,
          'Sujeto a confirmación de flete con terminal de bunkering.'
        );
      `, [DEMO_OWNER_ORG_ID]);

      // Ensure demo voyage exists exclusively for the owner org (never modify Rodahmar RDM voyages)
      await pool.query(`
        INSERT INTO voyages_tracking (
          contract_ref, current_status, current_phase, vessel_name, imo_number,
          cargo_name, cargo_quantity_mt, pol_name, pod_name, dynamic_eta_at,
          route_progress_pct, demurrage_usd, owner_org_id, pol_latitude, pol_longitude,
          pod_latitude, pod_longitude
        )
        SELECT
          'NAS/2026-0101', 'En navegación (Laden)', 4, 'NERMIN KARABEKIR', '9591820',
          'Fertilizantes a granel', 28000, 'Algeciras', 'Casablanca', NOW() + interval '3 days',
          65, 0, $1, 36.14, -5.45, 33.60, -7.63
        WHERE NOT EXISTS (
          SELECT 1 FROM voyages_tracking WHERE contract_ref = 'NAS/2026-0101'
        );
      `, [DEMO_OWNER_ORG_ID]);

      // 5. Seed sample cargo inquiries
      const pos1Id = pos1Res.rows[0]?.id;
      const pos2Id = pos2Res.rows[0]?.id;

      if (pos1Id) {
        await pool.query(`
          INSERT INTO cargo_inquiries (
            position_id, owner_org_id, charterer_org_id, cargo_product, cargo_qty_mt,
            pol_name, pod_name, laycan_start, laycan_end, vetting_snapshot_json, status
          ) VALUES (
            $1, $2, $3, 'Trigo a granel (Wheat bulk)', 6500,
            'Bilbao', 'Casablanca', '2026-12-08', '2026-12-14',
            $4::jsonb, 'PENDING'
          );
        `, [
          pos1Id,
          DEMO_OWNER_ORG_ID,
          DEMO_CHARTERER_ORG_ID,
          JSON.stringify({
            chartererName: 'Glencore Agriculture B.V.',
            riskLevel: 'GREEN',
            riskScore: 94,
            summaryFlags: ['VIES_VERIFIED', 'OFAC_CLEAN', 'LEI_ACTIVE'],
            checksDetail: {
              sanctions: { hitCount: 0, checked: true, status: 'CLEAN' },
              vies: { isValid: true, vatNumber: 'NL807212345B01', verified: true },
              financialStability: { grade: 'A+', demurrageHistory: 'EXCELLENT' }
            },
            disclaimer: 'Auditoría automatizada de Vetting MADRE / SeaCharter',
            evaluatedAt: '2026-12-01T18:00:00Z'
          })
        ]);
      }

      if (pos2Id) {
        await pool.query(`
          INSERT INTO cargo_inquiries (
            position_id, owner_org_id, charterer_org_id, cargo_product, cargo_qty_mt,
            pol_name, pod_name, laycan_start, laycan_end, vetting_snapshot_json, status
          ) VALUES (
            $1, $2, $3, 'Clínker de cemento (Cement Clinker)', 42000,
            'Sagunto', 'Tema (Ghana)', '2026-12-12', '2026-12-20',
            $4::jsonb, 'PENDING'
          );
        `, [
          pos2Id,
          DEMO_OWNER_ORG_ID,
          DEMO_CHARTERER_ORG_ID,
          JSON.stringify({
            chartererName: 'West Africa Bulk Trade Ltd',
            riskLevel: 'YELLOW',
            riskScore: 76,
            summaryFlags: ['MODERATE_PAYMENT_DELAY', 'OFAC_CLEAN'],
            checksDetail: {
              sanctions: { hitCount: 0, checked: true, status: 'CLEAN' },
              vies: { isValid: true, vatNumber: 'GH-COMM-98124', verified: true },
              financialStability: { grade: 'BBB', demurrageHistory: 'AVERAGE_DISPUTE_3PCT' }
            },
            disclaimer: 'Auditoría automatizada de Vetting MADRE / SeaCharter',
            evaluatedAt: '2026-12-01T18:30:00Z'
          })
        ]);
      }
    }

    seedCompleted = true;
  } catch (err) {
    console.error('[owner-auth-helper] Error ensuring seed data:', err);
  }
}

/**
 * Extracts session from request headers, cookies or query parameters.
 * Validates existence in `users` and `organizations` tables.
 */
export async function extractOwnerSession(request: Request): Promise<OwnerSessionContext | null> {
  const pool = getPool();
  if (process.env.ENABLE_DEMO_SEED === 'true') {
    await ensureSeedData(pool);
  }

  // Extract from Authorization header (Bearer token)
  const authHeader = request.headers.get('authorization') || request.headers.get('Authorization') || '';
  let tokenCandidate = '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    tokenCandidate = authHeader.slice(7).trim();
  }

  // Extract from custom headers
  const xUserId = request.headers.get('x-user-id')?.trim() || '';
  const xOrgId = request.headers.get('x-organization-id')?.trim() || '';
  const xRole = request.headers.get('x-role')?.trim()?.toUpperCase() || '';

  // Extract from cookies
  const cookieHeader = request.headers.get('cookie') || '';
  let cookieUserId = '';
  let cookieRole = '';
  if (cookieHeader) {
    const cookies = Object.fromEntries(
      cookieHeader.split(';').map(c => {
        const [k, v] = c.trim().split('=');
        return [k, decodeURIComponent(v || '')];
      })
    );
    cookieUserId = cookies['seacharter_user_id'] || cookies['owner_user_id'] || '';
    cookieRole = cookies['seacharter_role'] || cookies['owner_role'] || '';
  }

  // Extract from URL search params (for GET or dev convenience)
  const url = new URL(request.url);
  const queryUserId = url.searchParams.get('session_user_id') || url.searchParams.get('user_id') || '';
  const queryRole = url.searchParams.get('role')?.toUpperCase() || '';

  // Un token scp1. decide por sí solo la petición: si no verifica, se rechaza sin modo legado ni demo.
  const flags = getAuthTransitionFlags();
  const signedToken = findSignedSessionToken(request);
  const verified = signedToken ? verifySessionToken(signedToken) : null;
  if (verified && !verified.ok) return null;
  // Un scp1. solo es válido en Authorization o cookie; en x-user-id o en la URL no se acepta.
  if (!verified && (isSignedSessionToken(xUserId) || isSignedSessionToken(queryUserId))) return null;

  const signedUserId = verified?.ok ? verified.claims.sub : '';
  const candidateId = signedUserId || tokenCandidate || xUserId || cookieUserId || queryUserId;
  if (!signedUserId && candidateId && !flags.ALLOW_LEGACY_SESSION_AUTH) return null;
  // Sin modo legado, el rol de una sesión firmada sale solo de BD: x-role no puede alterarlo.
  const candidateRole = signedUserId && !flags.ALLOW_LEGACY_SESSION_AUTH ? '' : xRole || cookieRole || queryRole;
  let authMode: OwnerSessionContext['authMode'] = signedUserId ? 'signed' : 'legacy';

  let orgCols = new Set<string>();
  try {
    const colRes = await pool.query(
      `SELECT column_name FROM information_schema.columns WHERE LOWER(table_name) = 'organizations'`
    );
    orgCols = new Set<string>(colRes.rows.map((r: any) => String(r.column_name).toLowerCase()));
  } catch (_) {}

  const hasOrgCol = (c: string) => orgCols.size === 0 || orgCols.has(c.toLowerCase());
  const selTax = hasOrgCol('tax_id_vat') ? 'o.tax_id_vat' : 'NULL AS tax_id_vat';
  const selFiscal = hasOrgCol('fiscal_address') ? 'o.fiscal_address' : 'NULL AS fiscal_address';
  const selContact = hasOrgCol('contact_email') ? 'o.contact_email' : 'NULL AS contact_email';
  const selCountry = hasOrgCol('country_code') ? 'o.country_code' : 'NULL AS country_code';
  const selLinked = hasOrgCol('linked_company_id') ? 'o.linked_company_id' : 'NULL AS linked_company_id';
  const selPlanTier = hasOrgCol('plan_tier') ? 'o.plan_tier' : 'NULL AS plan_tier';

  let query = `
    SELECT 
      u.id as user_id,
      u.organization_id,
      u.email,
      u.full_name,
      u.role,
      u.is_active,
      o.name as org_name,
      o.org_type,
      o.subscription_status,
      o.trial_ends_at,
      o.vetting_status,
      ${selTax},
      ${selFiscal},
      ${selContact},
      ${selCountry},
      ${selLinked},
      ${selPlanTier}
    FROM users u
    LEFT JOIN organizations o ON u.organization_id = o.id
  `;

  let rows: any[] = [];

  // Match by candidate ID or email
  if (candidateId) {
    let res: any = null;
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(candidateId)) {
      res = await pool.query(`${query} WHERE u.id = $1 AND u.is_active = true;`, [candidateId]);
    } else if (!signedUserId && candidateId.includes('@')) {
      res = await pool.query(`${query} WHERE LOWER(u.email) = LOWER($1) AND u.is_active = true;`, [candidateId]);
    } else {
      try {
        res = await pool.query(`${query} WHERE u.id::text = $1 AND u.is_active = true;`, [candidateId]);
      } catch (_) {}
    }
    rows = res?.rows || [];
  }

  // Si no se proporcionó candidateId o es obsoleto/no existe en BD:
  // Fallback demo seguro por rol (salvo que esté desactivado explícitamente con DISABLE_DEMO_FALLBACK=true)
  if (rows.length === 0) {
    // Token firmado válido pero usuario inexistente o inactivo: nunca cae a demo.
    if (signedUserId) return null;

    const isAuthMe = url.pathname.toLowerCase().endsWith('/auth/me');
    // En /auth/me, si NO se proporcionó candidateId válido en BD ni una cabecera de rol explícita, NUNCA hacer fallback demo
    if (isAuthMe && !xRole) {
      return null;
    }

    if (!flags.ALLOW_ANONYMOUS_DEMO_SESSION) {
      return null;
    }
    authMode = 'demo_fallback';

    if (candidateRole === 'SUPER_ADMIN' || candidateRole === 'ADMIN') {
      const resAdmin = await pool.query(`${query} WHERE (u.role = 'SUPER_ADMIN' OR u.role = 'ADMIN') AND u.is_active = true LIMIT 1;`);
      if (resAdmin.rows.length > 0) {
        rows = resAdmin.rows;
      } else {
        return {
          userId: '11111111-1111-1111-1111-111111111111',
          organizationId: xOrgId || RDM_ADMIN_ORG_ID,
          role: (candidateRole === 'ADMIN' ? 'ADMIN' : 'SUPER_ADMIN') as any,
          email: 'admin@rodahmar.com',
          fullName: 'Rodahmar Super Admin',
          orgName: 'Rodahmar Maritime Operations SL',
          orgType: 'ADMIN',
          subscriptionStatus: 'ACTIVE',
          trialEndsAt: null,
          vettingStatus: 'VERIFIED',
          planTier: 'ADMIN',
          authMode,
        };
      }
    } else if (candidateRole === 'CHARTERER' || (!candidateRole && url.pathname.includes('/charterer/'))) {
      // En fallback demo, devolver ÚNICAMENTE DEMO_CHARTERER_ORG_ID (nunca exponer organizaciones reales de clientes)
      const resDemo = await pool.query(
        `${query} WHERE (u.role = 'CHARTERER' OR o.org_type = 'CHARTERER') AND u.organization_id = $1 AND u.is_active = true LIMIT 1;`,
        [DEMO_CHARTERER_ORG_ID]
      );
      if (resDemo.rows.length > 0) {
        rows = resDemo.rows;
      } else {
        return {
          userId: '33333333-3333-3333-3333-333333333333',
          organizationId: DEMO_CHARTERER_ORG_ID,
          role: 'CHARTERER',
          email: 'charterer@glencore.com',
          fullName: 'Sarah Jenkins (Fletador)',
          orgName: 'Glencore Agriculture B.V.',
          orgType: 'CHARTERER',
          subscriptionStatus: 'ACTIVE',
          trialEndsAt: null,
          vettingStatus: 'VERIFIED',
          planTier: 'CHARTERER_60',
          authMode,
        };
      }
    } else if (candidateRole === 'OWNER' || (!candidateRole && url.pathname.includes('/owner/'))) {
      // En fallback demo, devolver ÚNICAMENTE DEMO_OWNER_ORG_ID (nunca exponer organizaciones reales de clientes como Arklow)
      const resDemo = await pool.query(
        `${query} WHERE u.role = 'OWNER' AND u.organization_id = $1 AND u.is_active = true LIMIT 1;`,
        [DEMO_OWNER_ORG_ID]
      );
      if (resDemo.rows.length > 0) {
        rows = resDemo.rows;
      } else {
        return {
          userId: '22222222-2222-2222-2222-222222222222',
          organizationId: DEMO_OWNER_ORG_ID,
          role: 'OWNER',
          email: 'owner@atlanticosur.com',
          fullName: 'Cap. Fernando Morales (Armador)',
          orgName: 'Naviera Atlántico Sur SL',
          orgType: 'OWNER',
          subscriptionStatus: 'ACTIVE',
          trialEndsAt: null,
          vettingStatus: 'VERIFIED',
          planTier: 'OWNER',
          authMode,
        };
      }
    } else if (candidateRole === 'BROKER') {
      const resReal = await pool.query(`${query} WHERE (u.role = 'BROKER' OR o.org_type = 'BROKER') AND u.is_active = true LIMIT 1;`);
      if (resReal.rows.length > 0) {
        rows = resReal.rows;
      } else {
        return {
          userId: DEMO_BROKER_USER_ID,
          organizationId: xOrgId || DEMO_BROKER_ORG_ID,
          role: 'BROKER',
          email: 'broker@seacharter.com',
          fullName: 'SeaCharter Broker Desk User',
          orgName: 'SeaCharter Broker Desk PRO SL',
          orgType: 'BROKER',
          subscriptionStatus: 'ACTIVE',
          trialEndsAt: null,
          vettingStatus: 'VERIFIED',
          planTier: 'BROKER',
          authMode,
        };
      }
    } else {
      // Default: si no hay rol explícito en endpoint neutro
      const resAdmin = await pool.query(
        `${query} WHERE (u.role = 'SUPER_ADMIN' OR u.role = 'ADMIN') AND u.is_active = true LIMIT 1;`
      );
      if (resAdmin.rows.length > 0) {
        rows = resAdmin.rows;
      } else {
        return {
          userId: '11111111-1111-1111-1111-111111111111',
          organizationId: xOrgId || RDM_ADMIN_ORG_ID,
          role: 'SUPER_ADMIN',
          email: 'admin@rodahmar.com',
          fullName: 'Rodahmar Super Admin',
          orgName: 'Rodahmar Maritime Operations SL',
          orgType: 'ADMIN',
          subscriptionStatus: 'ACTIVE',
          trialEndsAt: null,
          vettingStatus: 'VERIFIED',
          planTier: 'ADMIN',
          authMode,
        };
      }
    }
  }

  if (rows.length === 0) {
    return null;
  }

  const row = rows[0];
  const isDbAdmin = row.role === 'SUPER_ADMIN' || row.role === 'ADMIN' || row.org_type === 'ADMIN';
  const effectiveRole = isDbAdmin
    ? (row.role as 'SUPER_ADMIN' | 'ADMIN')
    : (candidateRole === 'CHARTERER' ? 'CHARTERER' : candidateRole === 'BROKER' ? 'BROKER' : row.role) as 'SUPER_ADMIN' | 'ADMIN' | 'OWNER' | 'CHARTERER' | 'BROKER';

  let resolvedPlanTier: string;
  const orgTypeStr = String(row.org_type || '').toUpperCase();
  const rawTier = row.plan_tier ? String(row.plan_tier).trim().toUpperCase() : null;

  if (isDbAdmin || effectiveRole === 'SUPER_ADMIN' || effectiveRole === 'ADMIN' || orgTypeStr === 'ADMIN') {
    resolvedPlanTier = rawTier || 'ADMIN';
  } else if (orgTypeStr === 'CHARTERER' || effectiveRole === 'CHARTERER') {
    // FAIL-CLOSED POLICY FOR CHARTERER:
    // If plan_tier is NULL or anything other than 'CHARTERER_PRO', treat ALWAYS as 'CHARTERER_60',
    // regardless of whether subscription_status is 'TRIAL' or 'ACTIVE'.
    resolvedPlanTier = rawTier === 'CHARTERER_PRO' ? 'CHARTERER_PRO' : 'CHARTERER_60';
  } else if (orgTypeStr === 'OWNER' || effectiveRole === 'OWNER') {
    resolvedPlanTier = rawTier || 'OWNER';
  } else if (orgTypeStr === 'BROKER' || effectiveRole === 'BROKER') {
    resolvedPlanTier = rawTier || 'BROKER';
  } else if (orgTypeStr === 'AGENT' || orgTypeStr === 'PORT_AGENT' || effectiveRole === 'AGENT') {
    resolvedPlanTier = rawTier || 'AGENT';
  } else {
    resolvedPlanTier = rawTier || 'CHARTERER_60';
  }

  return {
    userId: row.user_id,
    organizationId: row.organization_id,
    role: effectiveRole,
    email: row.email,
    fullName: row.full_name,
    orgName: row.org_name,
    orgType: row.org_type,
    subscriptionStatus: isDbAdmin ? 'ACTIVE' : row.subscription_status,
    trialEndsAt: row.trial_ends_at ? new Date(row.trial_ends_at).toISOString() : null,
    vettingStatus: isDbAdmin ? 'VERIFIED' : row.vetting_status,
    planTier: resolvedPlanTier,
    taxIdVat: row.tax_id_vat || null,
    fiscalAddress: row.fiscal_address || null,
    contactEmail: row.contact_email || null,
    countryCode: row.country_code || null,
    linkedCompanyId: row.linked_company_id || null,
    authMode,
  };
}

/**
 * Validates subscription status.
 * Requires ACTIVE or valid TRIAL, except for SUPER_ADMIN.
 */
export function checkSubscription(session: OwnerSessionContext): { valid: boolean; status: number; message?: string } {
  if (session.role === 'SUPER_ADMIN' || (session.role as string) === 'ADMIN' || session.orgType === 'ADMIN') {
    return { valid: true, status: 200 };
  }

  const status = (session.subscriptionStatus || '').toUpperCase();

  if (status !== 'ACTIVE' && status !== 'TRIAL') {
    return {
      valid: false,
      status: 402,
      message: 'Suscripción inactiva. Se requiere una suscripción ACTIVE o TRIAL vigente para acceder a esta función (HTTP 402 Payment Required).',
    };
  }

  if (status === 'TRIAL' && session.trialEndsAt) {
    const trialDate = new Date(session.trialEndsAt).getTime();
    if (trialDate < Date.now()) {
      return {
        valid: false,
        status: 402,
        message: 'El período de prueba de su organización ha expirado. Por favor, actualice su suscripción para continuar (HTTP 402 Payment Required).',
      };
    }
  }

  return { valid: true, status: 200 };
}

/**
 * Validates multi-tenant access.
 * SUPER_ADMIN can access any organization.
 * Other roles (OWNER, CHARTERER) are strictly blocked from accessing any other organization.
 */
export function checkTenantAccess(session: OwnerSessionContext, targetOrgId: string): boolean {
  if (session.role === 'SUPER_ADMIN' || (session.role as string) === 'ADMIN' || session.orgType === 'ADMIN') {
    return true;
  }
  return session.organizationId === targetOrgId;
}

/**
 * Main authentication middleware for all owner endpoints.
 * Returns { session } on success, or { error, status } to be directly converted into a JSON Response.
 */
export async function authenticateOwnerRequest(request: Request): Promise<AuthResult> {
  const session = await extractOwnerSession(request);

  if (!session) {
    return {
      status: 401,
      error: 'No se pudo verificar la sesión. Proporcione credenciales válidas o inicie sesión (HTTP 401 Unauthorized).',
    };
  }

  // Subscription verification
  const subCheck = checkSubscription(session);
  if (!subCheck.valid) {
    return {
      status: subCheck.status,
      error: subCheck.message || 'Suscripción no válida (HTTP 402).',
      session,
    };
  }

  return {
    status: 200,
    session,
  };
}

/**
 * Resolves effective organizationId for fleet and inquiry queries:
 * - For role 'OWNER', NEVER accepts arbitrary organization_id from query. Always uses session.organizationId.
 * - For role 'SUPER_ADMIN', allows query parameter override if supplied.
 */
export function resolveEffectiveOrgId(request: Request, session: OwnerSessionContext): string {
  if (session.role === 'SUPER_ADMIN' || (session.role as string) === 'ADMIN' || session.orgType === 'ADMIN') {
    const queryOrg = new URL(request.url).searchParams.get('organization_id')?.trim();
    if (queryOrg && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(queryOrg)) {
      return queryOrg;
    }
  }
  // For OWNER or when no valid override:
  return session.organizationId;
}

export interface RequireSessionOptions {
  allowedRoles?: Array<'SUPER_ADMIN' | 'ADMIN' | 'OWNER' | 'CHARTERER' | 'BROKER' | string>;
  strict?: boolean;
}

export interface RequireSessionResult {
  ok: boolean;
  status: number;
  session: OwnerSessionContext | null;
  effectiveUserId: string;
  effectiveRole: string;
  effectiveOrgId: string;
  effectiveBrokerUserId: string;
  isSuperUser: boolean;
  response?: Response;
}

/**
 * Compact, strict authorization helper for direct business endpoints.
 * - If invalid/expired scp1. token: always returns 401 (never degrades).
 * - If no session: returns 401 when ALLOW_ANONYMOUS_DEMO_SESSION=false or ALLOW_LEGACY_SESSION_AUTH=false.
 * - If valid session: identity comes exclusively from session.
 *   Parameters like brokerUserId, userId, x-user-id, x-role, viewer cannot spoof or escalate role.
 *   Only ADMIN / SUPER_ADMIN can supervise another brokerUserId.
 * - If allowedRoles is passed, verifies effective role or returns 403.
 */
export async function requireSessionForEndpoint(
  request: Request,
  options?: RequireSessionOptions
): Promise<RequireSessionResult> {
  const flags = getAuthTransitionFlags();
  const signedToken = findSignedSessionToken(request);
  const verified = signedToken ? verifySessionToken(signedToken) : null;

  // Si hay token scp1. inválido/caducado: devuelve siempre 401 (nunca degrada)
  if (signedToken && (!verified || !verified.ok)) {
    return {
      ok: false,
      status: 401,
      session: null,
      effectiveUserId: '',
      effectiveRole: '',
      effectiveOrgId: '',
      effectiveBrokerUserId: '',
      isSuperUser: false,
      response: Response.json(
        { success: false, error: 'Autenticación requerida. Token de sesión inválido o expirado (HTTP 401 Unauthorized).' },
        {
          status: 401,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store, no-cache, must-revalidate',
          },
        }
      ),
    };
  }

  const session = await extractOwnerSession(request);

  // Si NO hay sesión válida:
  if (!session || (options?.strict && session.authMode === 'demo_fallback')) {
    return {
      ok: false,
      status: 401,
      session: null,
      effectiveUserId: '',
      effectiveRole: '',
      effectiveOrgId: '',
      effectiveBrokerUserId: '',
      isSuperUser: false,
      response: Response.json(
        { success: false, error: 'Autenticación requerida.' },
        {
          status: 401,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store, no-cache, must-revalidate',
          },
        }
      ),
    };
  }

  const isSuperUser =
    session.role === 'SUPER_ADMIN' ||
    (session.role as string) === 'ADMIN' ||
    session.orgType === 'ADMIN';

  const url = new URL(request.url);
  const requestedBrokerUserId =
    url.searchParams.get('brokerUserId')?.trim() ||
    url.searchParams.get('broker_user_id')?.trim() ||
    '';

  const effectiveUserId = session.userId;
  const effectiveRole = session.role;
  const effectiveOrgId = session.organizationId;
  // Anti-IDOR: solo SUPER_ADMIN / ADMIN pueden inspeccionar otro brokerUserId
  const effectiveBrokerUserId =
    isSuperUser && requestedBrokerUserId ? requestedBrokerUserId : session.userId;

  // Si se pasan allowedRoles, devuelve 403 si el rol efectivo de la sesión no está permitido
  if (options?.allowedRoles && options.allowedRoles.length > 0) {
    const allowedUpper = options.allowedRoles.map((r) => r.toUpperCase());
    const isAllowed = isSuperUser || allowedUpper.includes(effectiveRole.toUpperCase());
    if (!isAllowed) {
      return {
        ok: false,
        status: 403,
        session,
        effectiveUserId,
        effectiveRole,
        effectiveOrgId,
        effectiveBrokerUserId,
        isSuperUser,
        response: Response.json(
          { success: false, error: 'Acceso denegado: rol no autorizado (HTTP 403 Forbidden).' },
          {
            status: 403,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store, no-cache, must-revalidate',
            },
          }
        ),
      };
    }
  }

  return {
    ok: true,
    status: 200,
    session,
    effectiveUserId,
    effectiveRole,
    effectiveOrgId,
    effectiveBrokerUserId,
    isSuperUser,
  };
}

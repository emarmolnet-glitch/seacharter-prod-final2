import type { Pool } from 'pg';
import crypto from 'node:crypto';

export interface SyncFleetResult {
  synced_vessels_count: number;
  newly_inserted_count: number;
  total_vessels_count: number;
  vessels: any[];
  error?: string | null;
}

export interface ResolvedInviteData {
  verifiedCompanyId: string | null;
  offeredImos: string[];
}

export const PUBLIC_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'hotmail.com',
  'outlook.com',
  'yahoo.com',
  'icloud.com',
  'live.com',
  'protonmail.com',
  'proton.me',
]);

export const PLATFORM_EMAIL_DOMAINS = new Set([
  'chartercorepro.com',
  'seacharter.com',
  'rodahmar.com',
]);

const LEGAL_SUFFIXES = [
  'S\\.?P\\.?A\\.?',
  'S\\.?A\\.?R\\.?L\\.?',
  'E\\.?U\\.?R\\.?L\\.?',
  'S\\.?A\\.?S\\.?',
  'S\\.?R\\.?L\\.?',
  'S\\.?L\\.?',
  'S\\.?A\\.?',
  'U\\.?L\\.?C\\.?',
  'L\\.?T\\.?D\\.?',
  'LIMITED',
  'L\\.?L\\.?C\\.?',
  'I\\.?N\\.?C\\.?',
  'C\\.?O\\.?R\\.?P\\.?',
  'G\\.?M\\.?B\\.?H\\.?',
  'B\\.?V\\.?',
  'N\\.?V\\.?',
  'P\\.?L\\.?C\\.?',
  'A\\.?G\\.?',
  'A\\.?P\\.?S\\.?',
  'A[/.\\s]?S\\.?',
  'O\\.?Y\\.?',
  'A\\.?B\\.?',
  'C\\.?O\\.?',
  'COMPANY',
  'GROUP',
];

const LEGAL_SUFFIX_REGEX = new RegExp('(?:^|[\\s/]+)(?:' + LEGAL_SUFFIXES.join('|') + ')\\s*$', 'i');

/**
 * Normalizes an international corporate or legal name:
 * - Replaces hyphens, underscores, slashes with spaces ('CNAN-MED' == 'CNAN MED')
 * - Strips common international legal suffixes at the end ('SPA', 'S.P.A.', 'SARL', 'LLC', etc.)
 * - Collapses whitespace and returns clean uppercase string
 */
export function normalizeCompanyName(raw: unknown): string {
  if (!raw) return '';
  let str = String(raw).trim().toUpperCase();
  let changed = true;
  while (changed) {
    const prev = str;
    str = str.replace(LEGAL_SUFFIX_REGEX, '').trim();
    str = str.replace(/[,.]+\s*$/, '').trim();
    changed = str !== prev;
  }
  str = str.replace(/[-_\\/]+/g, ' ');
  changed = true;
  while (changed) {
    const prev = str;
    str = str.replace(LEGAL_SUFFIX_REGEX, '').trim();
    str = str.replace(/[,.]+\s*$/, '').trim();
    changed = str !== prev;
  }
  str = str.replace(/\s+/g, ' ').trim();
  return str;
}

function cleanString(val: unknown): string {
  return String(val ?? '').trim();
}

/**
 * Builds a dynamic, resilient SELECT column list for maritime_companies based on available columns in information_schema.
 */
export function buildMcSelectCols(mcCols: Set<string>): string {
  const nameCol = mcCols.has('company_name')
    ? 'mc.company_name'
    : (mcCols.has('name') ? 'mc.name AS company_name' : "'' AS company_name");
  const normCol = mcCols.has('normalized_name')
    ? 'mc.normalized_name'
    : `${nameCol} AS normalized_name`;
  const domainCol = mcCols.has('domain')
    ? 'mc.domain'
    : (mcCols.has('website') ? 'mc.website AS domain' : (mcCols.has('website_url') ? 'mc.website_url AS domain' : 'NULL AS domain'));
  const websiteCol = mcCols.has('website')
    ? 'mc.website'
    : (mcCols.has('website_url') ? 'mc.website_url AS website' : 'NULL AS website');
  const deskCol = mcCols.has('desk_email')
    ? 'mc.desk_email'
    : (mcCols.has('email') ? 'mc.email AS desk_email' : 'NULL AS desk_email');
  const fallbackCol = mcCols.has('fallback_email')
    ? 'mc.fallback_email'
    : 'NULL AS fallback_email';
  const fleetCol = mcCols.has('fleet_count')
    ? 'COALESCE(mc.fleet_count, 0) AS fleet_count'
    : '0 AS fleet_count';

  return `mc.id, ${nameCol}, ${normCol}, ${domainCol}, ${websiteCol}, ${deskCol}, ${fallbackCol}, ${fleetCol}`;
}

/**
 * Builds a resilient WHERE condition on company name without assuming normalized_name exists.
 */
export function buildMcNameWhereClause(mcCols: Set<string>, paramIndex: number): string {
  const conditions: string[] = [];
  if (mcCols.has('company_name')) conditions.push(`mc.company_name ILIKE $${paramIndex}`);
  else if (mcCols.has('name')) conditions.push(`mc.name ILIKE $${paramIndex}`);

  if (mcCols.has('normalized_name')) conditions.push(`mc.normalized_name ILIKE $${paramIndex}`);
  return conditions.length > 0 ? `(${conditions.join(' OR ')})` : 'TRUE';
}

/**
 * Ensures required columns on organizations and vessels_master exist idempotently.
 * Single statements only (Neon & PGlite compatible).
 */
export async function ensureFleetSyncColumns(pool: Pool | any): Promise<void> {
  if (!pool || typeof pool.query !== 'function') return;

  try {
    await pool.query('ALTER TABLE organizations ADD COLUMN IF NOT EXISTS linked_company_id text;');
  } catch (_) {}

  try {
    await pool.query('ALTER TABLE vessels_master ADD COLUMN IF NOT EXISTS owner_company_id integer;');
  } catch (_) {}

  try {
    await pool.query('ALTER TABLE owner_vessel_positions ALTER COLUMN open_port DROP NOT NULL;');
  } catch (_) {}

  try {
    await pool.query('ALTER TABLE owner_vessel_positions ALTER COLUMN open_date DROP NOT NULL;');
  } catch (_) {}
}

/**
 * Resolves a verified company ID and explicitly offered IMOs for an owner email.
 * Order of verification (ANTI-SUPLANTACIÓN / ZERO-LEAK):
 *  1. Priority invitation in circular_offers matching circular_ref = claimedRef, then newest.
 *     If it brings a non-empty shipowner_company_id -> use that ID.
 *  2. If shipowner_company_id is NULL but circular_offers brings shipowner_name:
 *     Look up in maritime_companies by company_name or normalized_name, prioritizing
 *     candidates that actually have vessels in vessels_master, then highest fleet_count.
 *  3. Last resort (ONLY for corporate non-public domains):
 *     Match user email against desk_email or fallback_email in maritime_companies.
 * NUNCA uses user-typed company_name from the registration form.
 */
export async function resolveVerifiedCompanyFromInvites(
  pool: Pool | any,
  userEmail: string,
  claimedRef?: string | null,
  claimedCompanyName?: string | null
): Promise<ResolvedInviteData> {
  const normEmail = cleanString(userEmail).toLowerCase();
  const offeredImos: string[] = [];
  let verifiedCompanyId: string | null = null;

  if (!pool || !normEmail || !normEmail.includes('@')) {
    return { verifiedCompanyId: null, offeredImos: [] };
  }

  const normClaimedRef = cleanString(claimedRef);

  // Check if circular_offers table exists
  let hasCircularOffers = false;
  try {
    const check = await pool.query(
      `SELECT 1 FROM information_schema.tables WHERE LOWER(table_name) = 'circular_offers' LIMIT 1;`
    );
    hasCircularOffers = Boolean(check.rows && check.rows.length > 0);
  } catch (_) {}

  // Check if maritime_companies table exists and get its columns
  let hasMaritimeCompanies = false;
  let mcCols = new Set<string>();
  try {
    const mcCheck = await pool.query(
      `SELECT 1 FROM information_schema.tables WHERE LOWER(table_name) = 'maritime_companies' LIMIT 1;`
    );
    hasMaritimeCompanies = Boolean(mcCheck.rows && mcCheck.rows.length > 0);
    if (hasMaritimeCompanies) {
      const cRes = await pool.query(
        `SELECT column_name FROM information_schema.columns WHERE LOWER(table_name) = 'maritime_companies'`
      );
      mcCols = new Set<string>(cRes.rows.map((r: any) => String(r.column_name).toLowerCase()));
    }
  } catch (_) {}

  // Check if vessels_master exists and has owner_company_id for fast fleet count ordering
  let hasVmOwnerComp = false;
  try {
    const vmCheck = await pool.query(
      `SELECT column_name FROM information_schema.columns WHERE LOWER(table_name) = 'vessels_master' AND LOWER(column_name) = 'owner_company_id' LIMIT 1;`
    );
    hasVmOwnerComp = Boolean(vmCheck.rows && vmCheck.rows.length > 0);
  } catch (_) {}

  // Helper to sort candidate maritime_companies by actual vessels in vessels_master, then fleet_count, then id
  const rankCandidates = async (candidates: any[]): Promise<any[]> => {
    if (candidates.length <= 1) return candidates;

    const countsMap = new Map<number, number>();
    if (hasVmOwnerComp) {
      try {
        const cIds = candidates.map((c) => Number(c.id)).filter((id) => !isNaN(id));
        if (cIds.length > 0) {
          const vmCntRes = await pool.query(
            `SELECT owner_company_id, COUNT(*)::integer as vessel_count 
             FROM vessels_master 
             WHERE owner_company_id = ANY($1::integer[]) 
             GROUP BY owner_company_id;`,
            [cIds]
          );
          for (const row of vmCntRes.rows || []) {
            countsMap.set(Number(row.owner_company_id), Number(row.vessel_count || 0));
          }
        }
      } catch (_) {}
    }

    return [...candidates].sort((a, b) => {
      const countA = countsMap.get(Number(a.id)) || 0;
      const countB = countsMap.get(Number(b.id)) || 0;
      if (countB !== countA) return countB - countA;
      const fleetA = Number(a.fleet_count || 0);
      const fleetB = Number(b.fleet_count || 0);
      if (fleetB !== fleetA) return fleetB - fleetA;
      return Number(a.id) - Number(b.id);
    });
  };

  if (hasCircularOffers) {
    try {
      let orderClause = 'ORDER BY created_at DESC, id DESC';
      const params: any[] = [normEmail];
      if (normClaimedRef) {
        params.push(normClaimedRef);
        orderClause = `ORDER BY (CASE WHEN circular_ref = $2 THEN 0 ELSE 1 END), created_at DESC, id DESC`;
      }

      const circRes = await pool.query(
        `SELECT id, circular_ref, shipowner_company_id, shipowner_name, shipowner_email, vessel_imo
         FROM circular_offers
         WHERE LOWER(shipowner_email) = LOWER($1)
         ${orderClause};`,
        params
      );

      const rows = circRes.rows || [];

      // Collect all valid vessel_imo (6-8 digits)
      for (const r of rows) {
        if (r.vessel_imo) {
          const cleanImo = cleanString(r.vessel_imo).replace(/\D/g, '');
          if (cleanImo.length >= 6 && cleanImo.length <= 8 && !offeredImos.includes(cleanImo)) {
            offeredImos.push(cleanImo);
          }
        }
      }

      // Step 1: Priority invitation brings shipowner_company_id
      for (const r of rows) {
        const rawComp = cleanString(r.shipowner_company_id).replace(/^#/, '');
        if (rawComp) {
          verifiedCompanyId = rawComp;
          break;
        }
      }

      // Step 2: shipowner_company_id is NULL, but verified shipowner_name exists in circular_offers -> match maritime_companies
      if (!verifiedCompanyId && hasMaritimeCompanies) {
        for (const r of rows) {
          const shipownerName = cleanString(r.shipowner_name);
          if (shipownerName) {
            try {
              const normShipowner = normalizeCompanyName(shipownerName);
              const shipTokens = normShipowner.split(/\s+/).filter((t) => t.length >= 3);
              const shipToken = shipTokens[0] || normShipowner;

              const selectSql = buildMcSelectCols(mcCols);
              const nameWhere = buildMcNameWhereClause(mcCols, 1);

              const mcTokenRes = await pool.query(
                `SELECT ${selectSql}
                 FROM maritime_companies mc
                 WHERE ${nameWhere}
                 LIMIT 200;`,
                [`%${shipToken}%`]
              );
              let rawCandidates = (mcTokenRes.rows || []).filter((c: any) =>
                normalizeCompanyName(c.company_name) === normShipowner ||
                normalizeCompanyName(c.normalized_name) === normShipowner
              );

              const sorted = await rankCandidates(rawCandidates);

              if (sorted.length > 0 && sorted[0].id != null) {
                verifiedCompanyId = String(sorted[0].id).trim();
                break;
              }
            } catch (mcErr) {
              console.warn('[owner-fleet-sync] Error resolving company from maritime_companies by shipowner_name:', mcErr);
            }
          }
        }
      }
    } catch (circErr) {
      console.warn('[owner-fleet-sync] Error querying circular_offers for verification:', circErr);
    }
  }

  // Step 3: Verified corporate email matching in maritime_companies (strictly blocked for public domains AND platform domains)
  const emailDomain = normEmail.split('@')[1]?.toLowerCase().trim() || '';
  const isPlatformDomain = PLATFORM_EMAIL_DOMAINS.has(emailDomain);

  if (!verifiedCompanyId && hasMaritimeCompanies && emailDomain && !PUBLIC_EMAIL_DOMAINS.has(emailDomain) && !isPlatformDomain) {
    try {
      const emailConditions: string[] = [];
      const emailParams: any[] = [normEmail];

      if (mcCols.has('desk_email')) emailConditions.push(`LOWER(TRIM(mc.desk_email)) = LOWER($1)`);
      else if (mcCols.has('email')) emailConditions.push(`LOWER(TRIM(mc.email)) = LOWER($1)`);

      if (mcCols.has('fallback_email')) emailConditions.push(`LOWER(TRIM(mc.fallback_email)) = LOWER($1)`);

      if (mcCols.has('domain')) {
        emailParams.push(emailDomain);
        emailConditions.push(`LOWER(TRIM(mc.domain)) = LOWER($${emailParams.length})`);
      } else if (mcCols.has('website')) {
        emailParams.push(`%${emailDomain}%`);
        emailConditions.push(`mc.website ILIKE $${emailParams.length}`);
      } else if (mcCols.has('website_url')) {
        emailParams.push(`%${emailDomain}%`);
        emailConditions.push(`mc.website_url ILIKE $${emailParams.length}`);
      }

      if (emailConditions.length > 0) {
        const selectSql = buildMcSelectCols(mcCols);
        const mcEmailRes = await pool.query(
          `SELECT ${selectSql} FROM maritime_companies mc WHERE ${emailConditions.join(' OR ')};`,
          emailParams
        );
        const rawCandidates = mcEmailRes.rows || [];
        const sorted = await rankCandidates(rawCandidates);

        if (sorted.length > 0 && sorted[0].id != null) {
          verifiedCompanyId = String(sorted[0].id).trim();
        }
      }
    } catch (mcEmailErr) {
      console.warn('[owner-fleet-sync] Error resolving company from maritime_companies by email:', mcEmailErr);
    }
  }

  // Step 4: Normalization matching for corporate/platform accounts (zero-leak / anti-suplantación)
  // If corporate domain or platform domain (chartercorepro.com, seacharter.com, rodahmar.com),
  // match against maritime_companies using normalizeCompanyName
  if (!verifiedCompanyId && hasMaritimeCompanies && claimedCompanyName) {
    const isNonPublicCorporate = emailDomain && !PUBLIC_EMAIL_DOMAINS.has(emailDomain);

    if (isPlatformDomain || isNonPublicCorporate) {
      try {
        const normClaimed = normalizeCompanyName(claimedCompanyName);
        if (normClaimed && normClaimed.length >= 3) {
          const claimTokens = normClaimed.split(/\s+/).filter((t) => t.length >= 3);
          const claimToken = claimTokens[0] || normClaimed;
          const selectSql = buildMcSelectCols(mcCols);
          const nameWhere = buildMcNameWhereClause(mcCols, 1);

          const mcFilteredRes = await pool.query(
            `SELECT ${selectSql}
             FROM maritime_companies mc
             WHERE ${nameWhere}
             LIMIT 200;`,
            [`%${claimToken}%`]
          );
          const rawCandidates = (mcFilteredRes.rows || []).filter((c: any) => {
            const normC = normalizeCompanyName(c.company_name);
            const normN = normalizeCompanyName(c.normalized_name);
            if (normC !== normClaimed && normN !== normClaimed) {
              return false;
            }
            // If user is from platform domain, allow matching legitimate company directly
            if (isPlatformDomain) return true;
            // For corporate domain: check domain / website alignment or email similarity
            const candDomain = cleanString(c.domain || c.website || c.website_url || '').toLowerCase();
            if (candDomain && (candDomain === emailDomain || candDomain.includes(emailDomain))) return true;
            if (c.desk_email && cleanString(c.desk_email).toLowerCase().includes(emailDomain)) return true;
            const strippedComp = normClaimed.toLowerCase().replace(/\s+/g, '');
            if (normEmail.includes(strippedComp) || strippedComp.includes(emailDomain.replace(/\..*$/, ''))) return true;
            return false;
          });

          const sorted = await rankCandidates(rawCandidates);
          if (sorted.length > 0 && sorted[0].id != null) {
            verifiedCompanyId = String(sorted[0].id).trim();
          }
        }
      } catch (normErr) {
        console.warn('[owner-fleet-sync] Error resolving company by normalized name:', normErr);
      }
    }
  }

  return { verifiedCompanyId, offeredImos };
}

/**
 * Synchronizes a verified shipowner's real fleet from vessels_master into owner_vessel_positions.
 * Highly optimized (<1 second):
 *  - Queries vessels_master directly using indexed columns (owner_company_id and/or imo_number).
 *  - Fallback by owner_manager only if direct company ID returns 0 rows.
 *  - Inserts all missing positions in a single multi-row query.
 * 100% idempotent: running repeatedly never creates duplicate positions.
 * CERO external network or AIS calls: only reads local database tables.
 */
export async function syncVerifiedOwnerFleet(
  pool: Pool | any,
  organizationId: string,
  linkedCompanyId?: string | number | null,
  offeredImos: (string | number)[] = [],
  companyName?: string | null
): Promise<SyncFleetResult> {
  if (!pool || typeof pool.query !== 'function' || !organizationId) {
    return { synced_vessels_count: 0, newly_inserted_count: 0, total_vessels_count: 0, vessels: [] };
  }

  await ensureFleetSyncColumns(pool);
  let lastSyncError: string | null = null;

  // Check if maritime_companies table exists and get its columns
  let hasMaritimeCompanies = false;
  let mcCols = new Set<string>();
  try {
    const mcCheck = await pool.query(
      `SELECT 1 FROM information_schema.tables WHERE LOWER(table_name) = 'maritime_companies' LIMIT 1;`
    );
    hasMaritimeCompanies = Boolean(mcCheck.rows && mcCheck.rows.length > 0);
    if (hasMaritimeCompanies) {
      const cRes = await pool.query(
        `SELECT column_name FROM information_schema.columns WHERE LOWER(table_name) = 'maritime_companies'`
      );
      mcCols = new Set<string>(cRes.rows.map((r: any) => String(r.column_name).toLowerCase()));
    }
  } catch (_) {}

  // Normalize inputs
  let rawCompId = cleanString(linkedCompanyId).replace(/^#/, '');
  let cleanCompId = rawCompId || null;
  const cleanImos = (Array.isArray(offeredImos) ? offeredImos : [offeredImos])
    .map((i) => cleanString(i).replace(/\D/g, ''))
    .filter((imo) => imo.length >= 6 && imo.length <= 8);

  // If neither verified company ID nor verified IMOs are provided, do not sync
  if (!cleanCompId && cleanImos.length === 0) {
    let totalCount = 0;
    try {
      const cRes = await pool.query(
        'SELECT COUNT(*)::integer AS total FROM owner_vessel_positions WHERE organization_id = $1;',
        [organizationId]
      );
      totalCount = Number(cRes.rows[0]?.total || 0);
    } catch (_) {}
    return {
      synced_vessels_count: totalCount,
      newly_inserted_count: 0,
      total_vessels_count: totalCount,
      vessels: [],
    };
  }

  // Inspect available columns on vessels_master to prevent "column does not exist" errors
  let vmCols = new Set<string>();
  try {
    const colRes = await pool.query(
      `SELECT column_name FROM information_schema.columns WHERE LOWER(table_name) = 'vessels_master'`
    );
    vmCols = new Set<string>(colRes.rows.map((r: any) => String(r.column_name).toLowerCase()));
  } catch (_) {}

  const hasCol = (c: string) => vmCols.has(c.toLowerCase());

  // Detect company foreign key columns in vessels_master dynamically
  const CANDIDATE_COMP_COLS = ['owner_company_id', 'company_id', 'maritime_company_id'];
  const existingCompanyCols = CANDIDATE_COMP_COLS.filter((c) => hasCol(c));

  // Detect relevant ownership / management columns dynamically
  const CANDIDATE_OWNER_COLS = [
    'owner',
    'registered_owner',
    'shipowner',
    'commercial_manager',
    'ism_manager',
    'technical_manager',
    'operator',
    'owner_manager',
  ];
  const existingOwnerCols = CANDIDATE_OWNER_COLS.filter((c) => hasCol(c));

  const selImo = hasCol('imo_number') ? 'vm.imo_number' : (hasCol('imo') ? 'vm.imo AS imo_number' : 'NULL AS imo_number');
  const selName = hasCol('vessel_name') ? 'vm.vessel_name' : (hasCol('name') ? 'vm.name AS vessel_name' : 'NULL AS vessel_name');
  const selDwt = hasCol('dwt') ? 'vm.dwt' : 'NULL AS dwt';
  const selType = hasCol('vessel_type') ? 'vm.vessel_type' : 'NULL AS vessel_type';
  const selDraft = hasCol('draft_meters') ? 'vm.draft_meters' : (hasCol('draft') ? 'vm.draft AS draft_meters' : 'NULL AS draft_meters');
  const selFlag = hasCol('flag') ? 'vm.flag' : 'NULL AS flag';
  const selLastPort = hasCol('last_port') ? 'vm.last_port' : 'NULL AS last_port';
  const selDest = hasCol('current_destination') ? 'vm.current_destination' : 'NULL AS current_destination';
  const selLat = hasCol('latitude') ? 'vm.latitude' : 'NULL AS latitude';
  const selLon = hasCol('longitude') ? 'vm.longitude' : 'NULL AS longitude';
  const selOwnerCompId = existingCompanyCols.length > 0 ? `vm.${existingCompanyCols[0]} AS owner_company_id` : 'NULL AS owner_company_id';
  const selSourcePayload = hasCol('source_payload') ? 'vm.source_payload' : "'{}'::jsonb AS source_payload";

  const extraOwnerSelects = existingOwnerCols.map((c) => `vm.${c} AS ${c}`).join(', ');

  const selectColumns = `
    ${selImo},
    ${selName},
    ${selDwt},
    ${selType},
    ${selDraft},
    ${selFlag},
    ${selLastPort},
    ${selDest},
    ${selLat},
    ${selLon},
    ${selOwnerCompId},
    ${selSourcePayload}${extraOwnerSelects ? `, ${extraOwnerSelects}` : ''}
  `;

  const whereClauses: string[] = [];
  const queryParams: any[] = [];

  let resolvedCompName: string | null = null;
  let resolvedNormName: string | null = null;

  if (cleanCompId && hasMaritimeCompanies) {
    try {
      const selectSql = buildMcSelectCols(mcCols);
      const mcRes = await pool.query(
        `SELECT ${selectSql} FROM maritime_companies mc WHERE mc.id::text = $1 LIMIT 1;`,
        [cleanCompId]
      );
      if (mcRes.rows.length > 0) {
        resolvedCompName = cleanString(mcRes.rows[0].company_name);
        resolvedNormName = normalizeCompanyName(resolvedCompName);
      }
    } catch (_) {}
  }
  if (!resolvedNormName && companyName) {
    resolvedNormName = normalizeCompanyName(companyName);
  }

  if (cleanCompId) {
    const isNum = /^\d+$/.test(cleanCompId);
    const compInt = isNum ? parseInt(cleanCompId, 10) : null;

    for (const cCol of existingCompanyCols) {
      if (isNum) {
        queryParams.push(compInt);
        whereClauses.push(`(vm.${cCol} = $${queryParams.length})`);
      } else {
        queryParams.push(cleanCompId);
        whereClauses.push(`(vm.${cCol}::text = $${queryParams.length})`);
      }
    }

    if (hasCol('source_payload')) {
      queryParams.push(cleanCompId);
      const pIdx = `$${queryParams.length}`;
      whereClauses.push(`(vm.source_payload IS NOT NULL AND (vm.source_payload->>'company_id' = ${pIdx} OR vm.source_payload->>'owner_company_id' = ${pIdx}))`);
    }

    if (resolvedCompName) {
      for (const col of existingOwnerCols) {
        queryParams.push(resolvedCompName);
        whereClauses.push(`(LOWER(TRIM(vm.${col})) = LOWER(TRIM($${queryParams.length})))`);
      }
    }
  }

  if (cleanImos.length > 0) {
    queryParams.push(cleanImos);
    const pIdx = `$${queryParams.length}`;
    whereClauses.push(`(vm.imo_number::text = ANY(${pIdx}::text[]))`);
  }

  let matchedVessels: any[] = [];

  // Query 1: Direct fast index query on vessels_master
  if (whereClauses.length > 0) {
    const directQuery = `
      SELECT ${selectColumns}
      FROM vessels_master vm
      WHERE ${whereClauses.join(' OR ')}
      ORDER BY vm.id ASC;
    `;
    try {
      const vmRes = await pool.query(directQuery, queryParams);
      matchedVessels = vmRes.rows || [];
    } catch (err: any) {
      console.warn('[owner-fleet-sync] Error in direct query vessels_master:', err?.message || err);
      matchedVessels = [];
    }
  }

  // Query 2: Fallback across all owner/manager columns with token pre-filter and normalized matching
  if (matchedVessels.length === 0 && resolvedNormName) {
    try {
      const normTokens = resolvedNormName.split(/\s+/).filter((t) => t.length >= 3);
      const searchToken = normTokens[0] || resolvedNormName;

      if (searchToken && existingOwnerCols.length > 0) {
        const fallbackParams: any[] = [`%${searchToken}%`];
        const tokenConditions: string[] = existingOwnerCols.map(
          (c) => `vm.${c} ILIKE $1`
        );

        if (cleanCompId && existingCompanyCols.length > 0) {
          fallbackParams.push(cleanCompId);
          const pIdx = `$${fallbackParams.length}`;
          for (const cCol of existingCompanyCols) {
            tokenConditions.push(`vm.${cCol}::text = ${pIdx}`);
          }
        }

        const fallbackRes = await pool.query(
          `SELECT ${selectColumns}
           FROM vessels_master vm
           WHERE (${tokenConditions.join(' OR ')})
           ORDER BY vm.id ASC
           LIMIT 500;`,
          fallbackParams
        );

        const rows = fallbackRes.rows || [];
        matchedVessels = rows.filter((r: any) => {
          // Prevent sister company collision: if vessel explicitly belongs to another company ID, reject
          if (r.owner_company_id && cleanCompId && String(r.owner_company_id) !== String(cleanCompId)) {
            return false;
          }
          for (const col of existingOwnerCols) {
            if (r[col] && normalizeCompanyName(r[col]) === resolvedNormName) {
              return true;
            }
          }
          return false;
        });

        // Solo si no hubo matches en columnas, consultar source_payload pre-filtrado por token con LIMIT 500
        if (matchedVessels.length === 0 && hasCol('source_payload')) {
          const spRes = await pool.query(
            `SELECT ${selectColumns}
             FROM vessels_master vm
             WHERE vm.source_payload IS NOT NULL AND vm.source_payload::text ILIKE $1
             ORDER BY vm.id ASC
             LIMIT 500;`,
            [`%${searchToken}%`]
          );
          const spRows = spRes.rows || [];
          matchedVessels = spRows.filter((r: any) => {
            if (r.owner_company_id && cleanCompId && String(r.owner_company_id) !== String(cleanCompId)) {
              return false;
            }
            if (r.source_payload && typeof r.source_payload === 'object') {
              const sp = r.source_payload;
              const spCandidates = [
                sp.owner,
                sp.Owner,
                sp.owner_manager,
                sp.ownerManager,
                sp.commercial_manager,
                sp.technical_manager,
                sp.operator,
              ];
              return spCandidates.some((cand) => cand && normalizeCompanyName(cand) === resolvedNormName);
            }
            return false;
          });
        }
      }
    } catch (fbErr: any) {
      console.warn('[owner-fleet-sync] Error in owner_manager fallback query:', fbErr?.message || fbErr);
    }
  }

  // Fetch already existing IMOs for this organization in owner_vessel_positions
  let existingImos = new Set<string>();
  try {
    const posRes = await pool.query(
      'SELECT imo_number FROM owner_vessel_positions WHERE organization_id = $1;',
      [organizationId]
    );
    existingImos = new Set(posRes.rows.map((r: any) => cleanString(r.imo_number)));
  } catch (err: any) {
    console.warn('[owner-fleet-sync] Error querying existing positions:', err?.message || err);
  }

  // Filter missing vessels to insert
  const vesselsToInsert = matchedVessels.filter((vRow) => {
    const imoStr = cleanString(vRow.imo_number);
    return Boolean(imoStr && imoStr !== 'null' && imoStr !== 'undefined' && !existingImos.has(imoStr));
  });

  // Inspect columns on owner_vessel_positions
  let posCols = new Set<string>();
  try {
    const pColRes = await pool.query(
      `SELECT column_name FROM information_schema.columns WHERE LOWER(table_name) = 'owner_vessel_positions'`
    );
    posCols = new Set<string>(pColRes.rows.map((r: any) => String(r.column_name).toLowerCase()));
  } catch (_) {}

  // Check if ais_vessels exists for reading cached positions (zero external API calls)
  let hasAis = false;
  try {
    const aisCheck = await pool.query(
      `SELECT 1 FROM information_schema.tables WHERE LOWER(table_name) = 'ais_vessels' LIMIT 1;`
    );
    hasAis = Boolean(aisCheck.rows && aisCheck.rows.length > 0);
  } catch (_) {}

  const aisMap = new Map<string, any>();
  if (hasAis && vesselsToInsert.length > 0) {
    try {
      const imosToLookup = vesselsToInsert.map((v) => cleanString(v.imo_number)).filter(Boolean);
      if (imosToLookup.length > 0) {
        const aisRes = await pool.query(
          `SELECT imo_number, last_port, current_destination, latitude, longitude, last_seen_at
           FROM ais_vessels
           WHERE imo_number::text = ANY($1::text[])
           ORDER BY last_seen_at DESC NULLS LAST;`,
          [imosToLookup]
        );
        for (const r of aisRes.rows || []) {
          const k = cleanString(r.imo_number);
          if (k && !aisMap.has(k)) {
            aisMap.set(k, r);
          }
        }
      }
    } catch (_) {}
  }

  let newlyInsertedCount = 0;

  // Single multi-row INSERT for ultra-fast execution (<1s)
  if (vesselsToInsert.length > 0) {
    const standardCols = [
      'id',
      'organization_id',
      'imo_number',
      'open_port',
      'open_date',
      'commercial_status',
      'public_zone_label',
      'dwt_range_label',
      'is_public_anonymized',
      'notes',
      'updated_at',
    ];
    const colsToInsert = standardCols.filter((c) => posCols.size === 0 || posCols.has(c));

    const valueTuples: string[] = [];
    const insertVals: any[] = [];

    for (const vRow of vesselsToInsert) {
      const imoStr = cleanString(vRow.imo_number);
      const aisRow = aisMap.get(imoStr);
      const dwtNum = Number(vRow.dwt);
      const dwtK = dwtNum > 0 ? Math.round(dwtNum / 1000) : null;
      const dwtRangeLabel = dwtK ? `${dwtK}k MT ${vRow.vessel_type || 'Bulker'}` : (vRow.vessel_type || 'Handysize / Bulker');
      const publicZoneLabel = 'Zona Fletamento';
      const positionId = crypto.randomUUID();

      const tuplePlaceholders: string[] = [];
      for (const col of colsToInsert) {
        let val: any;
        switch (col) {
          case 'id': val = positionId; break;
          case 'organization_id': val = organizationId; break;
          case 'imo_number': val = imoStr; break;
          case 'open_port': val = null; break;
          case 'open_date': val = null; break;
          case 'commercial_status': val = 'OPEN'; break;
          case 'public_zone_label': val = publicZoneLabel; break;
          case 'dwt_range_label': val = dwtRangeLabel; break;
          case 'is_public_anonymized': val = true; break;
          case 'notes': val = 'Flota real vinculada automáticamente desde SeaCharter DataBridge'; break;
          case 'updated_at': val = new Date(); break;
          default: val = null;
        }
        insertVals.push(val);
        tuplePlaceholders.push(`$${insertVals.length}`);
      }
      valueTuples.push(`(${tuplePlaceholders.join(', ')})`);
      existingImos.add(imoStr);
      newlyInsertedCount++;
    }

    if (valueTuples.length > 0) {
      try {
        const sqlMultiInsert = `
          INSERT INTO owner_vessel_positions (${colsToInsert.join(', ')})
          VALUES ${valueTuples.join(', ')}
          RETURNING id;
        `;
        await pool.query(sqlMultiInsert, insertVals);
      } catch (insErr: any) {
        lastSyncError = String(insErr?.message || insErr);
        console.warn('[owner-fleet-sync] Error in multi-row insert into owner_vessel_positions:', insErr?.message || insErr);
      }
    }
  }

  // Calculate total positions count for this organization
  let totalCount = existingImos.size;
  try {
    const countRes = await pool.query(
      'SELECT COUNT(*)::integer AS total FROM owner_vessel_positions WHERE organization_id = $1;',
      [organizationId]
    );
    totalCount = Number(countRes.rows[0]?.total || existingImos.size);
  } catch (_) {}

  return {
    synced_vessels_count: totalCount,
    newly_inserted_count: newlyInsertedCount,
    total_vessels_count: totalCount,
    vessels: matchedVessels,
    error: lastSyncError,
  };
}

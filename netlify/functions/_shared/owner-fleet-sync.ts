import type { Pool } from 'pg';
import crypto from 'node:crypto';

export interface SyncFleetResult {
  synced_vessels_count: number;
  newly_inserted_count: number;
  total_vessels_count: number;
  vessels: any[];
}

export interface ResolvedInviteData {
  verifiedCompanyId: string | null;
  offeredImos: string[];
}

const PUBLIC_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'hotmail.com',
  'outlook.com',
  'yahoo.com',
  'icloud.com',
  'live.com',
]);

function cleanString(val: unknown): string {
  return String(val ?? '').trim();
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
  claimedRef?: string | null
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
              const hasNormalized = mcCols.has('normalized_name');
              const searchSql = hasNormalized
                ? `SELECT mc.id, COALESCE(mc.fleet_count, 0) as fleet_count FROM maritime_companies mc WHERE LOWER(TRIM(mc.company_name)) = LOWER(TRIM($1)) OR LOWER(TRIM(mc.normalized_name)) = LOWER(TRIM($1));`
                : `SELECT mc.id, COALESCE(mc.fleet_count, 0) as fleet_count FROM maritime_companies mc WHERE LOWER(TRIM(mc.company_name)) = LOWER(TRIM($1));`;
              const mcRes = await pool.query(searchSql, [shipownerName]);
              const rawCandidates = mcRes.rows || [];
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

  // Step 3: Verified corporate email matching in maritime_companies (strictly blocked for public domains)
  if (!verifiedCompanyId && hasMaritimeCompanies) {
    const emailDomain = normEmail.split('@')[1]?.toLowerCase().trim() || '';
    if (emailDomain && !PUBLIC_EMAIL_DOMAINS.has(emailDomain)) {
      try {
        const hasDesk = mcCols.has('desk_email');
        const hasFallback = mcCols.has('fallback_email');
        if (hasDesk || hasFallback) {
          const emailConditions: string[] = [];
          if (hasDesk) emailConditions.push(`LOWER(TRIM(mc.desk_email)) = LOWER($1)`);
          if (hasFallback) emailConditions.push(`LOWER(TRIM(mc.fallback_email)) = LOWER($1)`);

          const mcEmailRes = await pool.query(
            `SELECT mc.id, COALESCE(mc.fleet_count, 0) as fleet_count FROM maritime_companies mc WHERE ${emailConditions.join(' OR ')};`,
            [normEmail]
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
  offeredImos: (string | number)[] = []
): Promise<SyncFleetResult> {
  if (!pool || typeof pool.query !== 'function' || !organizationId) {
    return { synced_vessels_count: 0, newly_inserted_count: 0, total_vessels_count: 0, vessels: [] };
  }

  await ensureFleetSyncColumns(pool);

  // Normalize inputs
  const rawCompId = cleanString(linkedCompanyId).replace(/^#/, '');
  const cleanCompId = rawCompId || null;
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

  // Check if maritime_companies table exists
  let hasMaritimeCompanies = false;
  try {
    const mcCheck = await pool.query(
      `SELECT 1 FROM information_schema.tables WHERE LOWER(table_name) = 'maritime_companies' LIMIT 1;`
    );
    hasMaritimeCompanies = Boolean(mcCheck.rows && mcCheck.rows.length > 0);
  } catch (_) {}

  const hasCol = (c: string) => vmCols.has(c.toLowerCase());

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
    ${selLon}
  `;

  const whereClauses: string[] = [];
  const queryParams: any[] = [];

  if (cleanCompId) {
    const isNum = /^\d+$/.test(cleanCompId);
    if (isNum && hasCol('owner_company_id')) {
      queryParams.push(parseInt(cleanCompId, 10));
      whereClauses.push(`(vm.owner_company_id = $${queryParams.length})`);
    } else if (hasCol('owner_company_id')) {
      queryParams.push(cleanCompId);
      whereClauses.push(`(vm.owner_company_id::text = $${queryParams.length})`);
    }

    if (hasCol('source_payload')) {
      queryParams.push(cleanCompId);
      const pIdx = `$${queryParams.length}`;
      whereClauses.push(`(vm.source_payload IS NOT NULL AND (vm.source_payload->>'company_id' = ${pIdx} OR vm.source_payload->>'owner_company_id' = ${pIdx}))`);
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

  // Query 2: Fallback by owner_manager only if cleanCompId returned 0 rows and maritime_companies exists
  if (matchedVessels.length === 0 && cleanCompId && hasMaritimeCompanies && hasCol('owner_manager')) {
    try {
      const mcRes = await pool.query(
        `SELECT company_name FROM maritime_companies WHERE id = $1 LIMIT 1;`,
        [cleanCompId]
      );
      const compName = mcRes.rows[0]?.company_name ? cleanString(mcRes.rows[0].company_name) : null;
      if (compName) {
        const fallbackRes = await pool.query(
          `SELECT ${selectColumns}
           FROM vessels_master vm
           WHERE LOWER(TRIM(vm.owner_manager)) = LOWER(TRIM($1))
           ORDER BY vm.id ASC;`,
          [compName]
        );
        matchedVessels = fallbackRes.rows || [];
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
      const openPort = cleanString(
        aisRow?.last_port ||
        vRow.last_port ||
        aisRow?.current_destination ||
        vRow.current_destination
      ) || 'En Tránsito / Open';

      const openDate = new Date().toISOString().slice(0, 10);
      const dwtNum = Number(vRow.dwt);
      const dwtK = dwtNum > 0 ? Math.round(dwtNum / 1000) : null;
      const dwtRangeLabel = dwtK ? `${dwtK}k MT ${vRow.vessel_type || 'Bulker'}` : (vRow.vessel_type || 'Handysize / Bulker');
      const publicZoneLabel = `${openPort} / Zona Fletamento`;
      const positionId = crypto.randomUUID();

      const tuplePlaceholders: string[] = [];
      for (const col of colsToInsert) {
        let val: any;
        switch (col) {
          case 'id': val = positionId; break;
          case 'organization_id': val = organizationId; break;
          case 'imo_number': val = imoStr; break;
          case 'open_port': val = openPort; break;
          case 'open_date': val = openDate; break;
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
  };
}

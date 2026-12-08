import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import esbuild from 'esbuild';

const require = createRequire(import.meta.url);
const { PGlite } = require('@electric-sql/pglite');

const moduleCache = new Map();

function loadTs(relPath) {
  let fullPath = path.resolve(relPath);
  if (path.extname(fullPath) === '') {
    fullPath += '.ts';
  } else if (fullPath.endsWith('.js')) {
    fullPath = fullPath.replace(/\.js$/, '.ts');
  }
  if (moduleCache.has(fullPath)) {
    return moduleCache.get(fullPath);
  }
  const code = readFileSync(fullPath, 'utf8');
  const compiled = esbuild.transformSync(code, { loader: 'ts', format: 'cjs' }).code;
  const mod = { exports: {} };
  moduleCache.set(fullPath, mod.exports);
  const customRequire = (p) => {
    if (p.startsWith('.')) {
      const resolved = path.resolve(path.dirname(fullPath), p);
      return loadTs(resolved);
    }
    return require(p);
  };
  const fn = new Function('module', 'exports', 'require', compiled);
  fn(mod, mod.exports, customRequire);
  moduleCache.set(fullPath, mod.exports);
  return mod.exports;
}

const h19Module = loadTs('./netlify/functions/companies-enrich-h19.ts');
const {
  config,
  DEFAULT_SCHEDULE,
  DEFAULT_BATCH_SIZE,
  getTimeBudgetMs,
  isQuotaOr429Error,
  ensureMaritimeCompaniesSchema,
  buildCandidateQuery,
  extractDirectHttpContacts,
  processCompanyEnrichment,
  runEnrichmentBatch,
} = h19Module;

async function setupTestDb() {
  const pg = new PGlite();
  await ensureMaritimeCompaniesSchema(pg);

  await pg.exec(`
    CREATE TABLE IF NOT EXISTS vessels_master (
      id serial PRIMARY KEY,
      imo_number bigint,
      mmsi bigint,
      vessel_name text,
      owner_company_id integer
    );

    CREATE TABLE IF NOT EXISTS ais_vessels (
      mmsi text,
      imo_number text,
      vessel_name text,
      last_seen_at timestamptz,
      updated_at timestamptz DEFAULT now()
    );
  `);

  return pg;
}

// ---------------------------------------------------------------------------
// 1. Cron Schedule and Micro-batch Configuration
// ---------------------------------------------------------------------------
test('1. companies-enrich-h19 is configured with a 2-hour cron schedule and safe defaults', () => {
  assert.equal(config?.schedule, '0 */2 * * *', 'Cron schedule must be every 2 hours (0 */2 * * *)');
  assert.equal(DEFAULT_SCHEDULE, '0 */2 * * *');
  assert.equal(DEFAULT_BATCH_SIZE, 4, 'Default micro-batch size should be 4 companies');

  assert.equal(getTimeBudgetMs('/.netlify/functions/companies-enrich-h19'), 18000, 'Standard function budget must be 18s');
  assert.equal(
    getTimeBudgetMs('/.netlify/functions/companies-enrich-h19-background'),
    45000,
    'Background function budget must be 45s',
  );
});

// ---------------------------------------------------------------------------
// 2. Priority Queue ORDER BY (4 Commercial Levels)
// ---------------------------------------------------------------------------
test('2. Prioritized candidate queue orders dry cargo active in POL radar ahead of tankers and containers', async () => {
  const pg = await setupTestDb();

  // Seed companies across 4 tiers:
  // Tier 4: Mega tanker (fleet 200) and container giant (fleet 150)
  await pg.query(`
    INSERT INTO maritime_companies (id, company_name, cargo_segments, fleet_count, enrichment_status)
    VALUES 
      (10, 'Giant Tankers Corp', ARRAY['TANKER'], 200, 'PENDING'),
      (11, 'Pacific Container Lines', ARRAY['CONTAINER'], 150, 'PENDING');
  `);

  // Tier 1: Dry cargo / reefer companies WITH active vessel in vessels_master & ais_vessels (last 7 days)
  await pg.query(`
    INSERT INTO maritime_companies (id, company_name, cargo_segments, fleet_count, enrichment_status)
    VALUES 
      (1, 'Alpha Dry Bulk Ltd', ARRAY['DRY_BULK', 'GENERAL_CARGO'], 12, 'PENDING'),
      (2, 'Nordic Reefer Marine', ARRAY['REEFER'], 28, 'PENDING');
  `);

  // Tier 2: Dry cargo companies PENDING without active AIS vessel
  await pg.query(`
    INSERT INTO maritime_companies (id, company_name, cargo_segments, fleet_count, enrichment_status)
    VALUES 
      (3, 'Atlantic Coaster Navigation', ARRAY['COASTER', 'PROJECT'], 35, 'PENDING');
  `);

  // Tier 3: Dry cargo PARTIAL with website_url but no desk_email
  await pg.query(`
    INSERT INTO maritime_companies (id, company_name, cargo_segments, fleet_count, website_url, desk_email, enrichment_status, enrichment_attempts)
    VALUES 
      (4, 'Baltic MiniBulk BV', ARRAY['GENERAL_CARGO'], 8, 'https://balticminibulk.com', NULL, 'PARTIAL', 1);
  `);

  // Link Alpha Dry Bulk and Nordic Reefer to vessels active in the POL radar (last 7 days)
  await pg.exec(`
    INSERT INTO vessels_master (id, imo_number, mmsi, vessel_name, owner_company_id)
    VALUES 
      (101, 9111111, 211000101, 'MV Alpha Trader', 1),
      (102, 9222222, 211000102, 'MV Polar Frost', 2);

    INSERT INTO ais_vessels (imo_number, mmsi, vessel_name, last_seen_at)
    VALUES 
      ('9111111', '211000101', 'MV Alpha Trader', NOW() - INTERVAL '3 days'),
      ('9222222', '211000102', 'MV Polar Frost', NOW() - INTERVAL '1 day');
  `);

  const query = buildCandidateQuery();
  const res = await pg.query(query, [10]);
  const rows = res.rows;

  assert.equal(rows.length, 6);

  // Level 1 check:
  // Nordic Reefer (fleet 28) then Alpha Dry Bulk (fleet 12)
  assert.equal(rows[0].id, 2, 'Nordic Reefer (Tier 1, fleet 28) must be #1');
  assert.equal(rows[0].priority_tier, 1);
  assert.equal(rows[1].id, 1, 'Alpha Dry Bulk (Tier 1, fleet 12) must be #2');
  assert.equal(rows[1].priority_tier, 1);

  // Level 2 check:
  // Atlantic Coaster (Tier 2, fleet 35, no active AIS)
  assert.equal(rows[2].id, 3, 'Atlantic Coaster (Tier 2) must be #3');
  assert.equal(rows[2].priority_tier, 2);

  // Level 3 check:
  // Baltic MiniBulk (Tier 3, PARTIAL with website_url)
  assert.equal(rows[3].id, 4, 'Baltic MiniBulk (Tier 3) must be #4');
  assert.equal(rows[3].priority_tier, 3);

  // Level 4 check:
  // Tankers and Containers come LAST even with massive fleet counts
  assert.equal(rows[4].priority_tier, 4);
  assert.equal(rows[5].priority_tier, 4);
  assert.equal(rows[4].id, 10, 'Giant Tankers (Tier 4, fleet 200) comes after all dry cargo tiers');
  assert.equal(rows[5].id, 11, 'Pacific Container Lines (Tier 4, fleet 150) comes after all dry cargo tiers');

  // Explicit assertion required by prompt:
  // {DRY_BULK, COASTER, GENERAL_CARGO} with active AIS vessel enters always before {TANKER} or {CONTAINER}
  const dryCargoActiveRank = rows.findIndex((r) => r.id === 1);
  const tankerRank = rows.findIndex((r) => r.id === 10);
  const containerRank = rows.findIndex((r) => r.id === 11);
  assert.ok(dryCargoActiveRank < tankerRank, 'Dry bulk active enters before Tanker');
  assert.ok(dryCargoActiveRank < containerRank, 'Dry bulk active enters before Container');
});

// ---------------------------------------------------------------------------
// 3. Cooldown and Retry Limits
// ---------------------------------------------------------------------------
test('3. Enforces 12-hour cooldown and filters out PARTIAL companies with >=3 attempts', async () => {
  const pg = await setupTestDb();

  await pg.exec(`
    INSERT INTO maritime_companies (id, company_name, cargo_segments, fleet_count, enrichment_status, last_enriched_at)
    VALUES 
      (21, 'Recent Cooldown Company', ARRAY['DRY_BULK'], 10, 'PENDING', NOW() - INTERVAL '3 hours'),
      (22, 'Expired Cooldown Company', ARRAY['DRY_BULK'], 10, 'PENDING', NOW() - INTERVAL '13 hours');

    INSERT INTO maritime_companies (id, company_name, cargo_segments, fleet_count, website_url, enrichment_status, enrichment_attempts)
    VALUES 
      (23, 'Exhausted Partial Company', ARRAY['DRY_BULK'], 10, 'https://exhausted.com', 'PARTIAL', 3),
      (24, 'Active Partial Company', ARRAY['DRY_BULK'], 10, 'https://active.com', 'PARTIAL', 2);
  `);

  const query = buildCandidateQuery();
  const res = await pg.query(query, [10]);
  const ids = res.rows.map((r) => r.id);

  assert.ok(!ids.includes(21), 'Company enriched 3 hours ago must be skipped (cooldown is 12h)');
  assert.ok(ids.includes(22), 'Company enriched 13 hours ago must be eligible');
  assert.ok(!ids.includes(23), 'PARTIAL company with 3 attempts must be skipped');
  assert.ok(ids.includes(24), 'PARTIAL company with 2 attempts must be eligible');
});

// ---------------------------------------------------------------------------
// 4. Level 3: Direct HTTP Extraction Without Consuming Google Grounding
// ---------------------------------------------------------------------------
test('4. Level 3 company extracts desk email directly via HTTP without calling Gemini Search Grounding', async () => {
  const pg = await setupTestDb();

  await pg.query(`
    INSERT INTO maritime_companies (id, company_name, cargo_segments, fleet_count, website_url, desk_email, enrichment_status)
    VALUES (30, 'Direct Scrape Bulk SA', ARRAY['DRY_BULK'], 5, 'https://directbulk.com', NULL, 'PARTIAL');
  `);

  let geminiCallCount = 0;
  const mockGeminiCaller = async () => {
    geminiCallCount++;
    return {};
  };

  const mockFetch = async (url) => {
    if (url.includes('/contact') || url.includes('/chartering')) {
      return {
        ok: true,
        text: async () => `
          <html>
            <body>
              <p>For vessel chartering inquiries: <a href="mailto:chartering@directbulk.com">chartering@directbulk.com</a></p>
              <p>General phone: +34 912 345 678</p>
            </body>
          </html>
        `,
      };
    }
    return { ok: false, status: 404, text: async () => '' };
  };

  const batchResult = await runEnrichmentBatch({
    pool: pg,
    batchSize: 1,
    fetchFn: mockFetch,
    geminiCaller: mockGeminiCaller,
  });

  assert.equal(batchResult.processedCount, 1);
  assert.equal(geminiCallCount, 0, 'Gemini Search Grounding must NOT be called when HTTP extraction succeeds');

  const check = await pg.query(`SELECT desk_email, phone, enrichment_status FROM maritime_companies WHERE id = 30`);
  assert.equal(check.rows[0].desk_email, 'chartering@directbulk.com');
  assert.equal(check.rows[0].phone, '+34 912 345 678');
  assert.equal(check.rows[0].enrichment_status, 'ENRICHED');
});

// ---------------------------------------------------------------------------
// 5. Quota / 429 Error Handling: Keeps PENDING, Does NOT Mark NOT_FOUND, Halts Batch
// ---------------------------------------------------------------------------
test('5. Gemini 429 quota error keeps company in PENDING, does NOT mark NOT_FOUND, and halts batch', async () => {
  const pg = await setupTestDb();

  await pg.query(`
    INSERT INTO maritime_companies (id, company_name, cargo_segments, fleet_count, enrichment_status)
    VALUES 
      (41, 'Company Hit By 429', ARRAY['DRY_BULK'], 15, 'PENDING'),
      (42, 'Company Never Reached Due To Quota', ARRAY['DRY_BULK'], 14, 'PENDING');
  `);

  let geminiCalls = 0;
  const logs = [];
  const originalWarn = console.warn;
  console.warn = (...args) => {
    logs.push(args.join(' '));
    originalWarn(...args);
  };

  const mockGeminiWith429 = async (company) => {
    geminiCalls++;
    const err = new Error('Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_requests (429)');
    err.status = 429;
    throw err;
  };

  try {
    const batchResult = await runEnrichmentBatch({
      pool: pg,
      batchSize: 4,
      geminiCaller: mockGeminiWith429,
    });

    assert.equal(batchResult.quotaHit, true, 'Batch must record quotaHit = true');
    assert.equal(batchResult.processedCount, 1, 'Batch must halt after first 429 hit');
    assert.equal(geminiCalls, 1, 'Second company must not be attempted');

    // Verify company status was NOT marked as NOT_FOUND
    const c41 = await pg.query(`SELECT enrichment_status FROM maritime_companies WHERE id = 41`);
    assert.equal(c41.rows[0].enrichment_status, 'PENDING', 'Company hitting 429 must remain PENDING');

    const c42 = await pg.query(`SELECT enrichment_status FROM maritime_companies WHERE id = 42`);
    assert.equal(c42.rows[0].enrichment_status, 'PENDING', 'Subsequent company must remain PENDING');

    // Check log output format
    const quotaLog = logs.find((l) => l.includes('[H19] Quota/429 hit on company_id=41'));
    assert.ok(quotaLog, 'Must log exact quota pattern [H19] Quota/429 hit on company_id=41');
  } finally {
    console.warn = originalWarn;
  }
});

// ---------------------------------------------------------------------------
// 6. Time Budget Guard Stops Batch Gracefully
// ---------------------------------------------------------------------------
test('6. Gracefully terminates batch when time budget is exceeded without hanging', async () => {
  const pg = await setupTestDb();

  await pg.query(`
    INSERT INTO maritime_companies (id, company_name, cargo_segments, fleet_count, enrichment_status)
    VALUES 
      (51, 'Company Timeout 1', ARRAY['DRY_BULK'], 20, 'PENDING'),
      (52, 'Company Timeout 2', ARRAY['DRY_BULK'], 19, 'PENDING');
  `);

  const mockGeminiSlow = async () => {
    await new Promise((r) => setTimeout(r, 60));
    return { desk_email: 'chartering@slow.com' };
  };

  const batchResult = await runEnrichmentBatch({
    pool: pg,
    batchSize: 4,
    timeBudgetMs: 40, // Short budget to trigger cutoff on 2nd company
    geminiCaller: mockGeminiSlow,
  });

  assert.equal(batchResult.processedCount, 1, 'Only first company fits in budget');
  assert.equal(batchResult.timeBudgetHit, true, 'timeBudgetHit flag must be true');
});

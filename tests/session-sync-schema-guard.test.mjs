import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const SCAN_DIRS = [
  path.join(REPO_ROOT, 'netlify'),
  path.join(REPO_ROOT, 'db'),
];

function getAllFiles(dir, fileList = []) {
  if (!statSync(dir).isDirectory()) return fileList;
  const entries = readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // Exclude node_modules or git
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      getAllFiles(fullPath, fileList);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (['.ts', '.js', '.mjs', '.mts', '.json', '.sql'].includes(ext)) {
        fileList.push(fullPath);
      }
    }
  }
  return fileList;
}

const allScannedFiles = SCAN_DIRS.flatMap((d) => getAllFiles(d));

test('1. Exactly 0 files attempt to create session_sync_user_id_key or session_sync_ref_id_key or a UNIQUE constraint/index on session_sync (user_id / ref_id)', () => {
  const violations = [];

  for (const filePath of allScannedFiles) {
    // Netlify applied migrations snapshots and historic files are immutable Netlify state;
    // check runtime schema definitions and active code in netlify/ and db/
    const content = readFileSync(filePath, 'utf8');

    // 1. Any mention of session_sync_user_id_key or session_sync_ref_id_key
    if (
      content.includes('session_sync_user_id_key') &&
      !content.includes('DROP CONSTRAINT IF EXISTS session_sync_user_id_key') &&
      !content.includes('DROP INDEX IF EXISTS session_sync_user_id_key')
    ) {
      violations.push({
        file: path.relative(REPO_ROOT, filePath),
        reason: 'References legacy constraint or index session_sync_user_id_key without DROP IF EXISTS',
      });
    }

    if (
      content.includes('session_sync_ref_id_key') &&
      !content.includes('DROP CONSTRAINT IF EXISTS session_sync_ref_id_key') &&
      !content.includes('DROP INDEX IF EXISTS session_sync_ref_id_key')
    ) {
      violations.push({
        file: path.relative(REPO_ROOT, filePath),
        reason: 'References legacy constraint or index session_sync_ref_id_key without DROP IF EXISTS',
      });
    }

    // 2. Active creation of UNIQUE constraint or UNIQUE index on session_sync (user_id / ref_id)
    const uniqueIndexRegex = /CREATE\s+UNIQUE\s+INDEX[^(]+ON\s+["']?session_sync["']?\s*\([^)]*(user_id|ref_id)/i;
    const addConstraintUniqueRegex = /ALTER\s+TABLE\s+["']?session_sync["']?\s+ADD\s+CONSTRAINT\s+["']?[a-zA-Z0-9_]+["']?\s+UNIQUE\s*\([^)]*(user_id|ref_id)/i;

    if (uniqueIndexRegex.test(content)) {
      violations.push({
        file: path.relative(REPO_ROOT, filePath),
        reason: 'Attempts to CREATE UNIQUE INDEX on session_sync(user_id or ref_id)',
      });
    }

    if (addConstraintUniqueRegex.test(content)) {
      violations.push({
        file: path.relative(REPO_ROOT, filePath),
        reason: 'Attempts to ADD CONSTRAINT ... UNIQUE on session_sync(user_id or ref_id)',
      });
    }
  }

  assert.equal(
    violations.length,
    0,
    `Found violations creating unique constraints/indexes on session_sync:\n${JSON.stringify(violations, null, 2)}`
  );
});

test('2. No upsert on session_sync uses ON CONFLICT (user_id) or ON CONFLICT (ref_id)', () => {
  const violations = [];

  for (const filePath of allScannedFiles) {
    const content = readFileSync(filePath, 'utf8');

    // Check for ON CONFLICT (user_id) or ON CONFLICT (ref_id) in relation to session_sync
    const onConflictUserId = /session_sync[\s\S]{1,250}ON\s+CONFLICT\s*\(\s*user_id\s*\)/i;
    const onConflictRefId = /session_sync[\s\S]{1,250}ON\s+CONFLICT\s*\(\s*ref_id\s*\)/i;

    if (onConflictUserId.test(content)) {
      violations.push({
        file: path.relative(REPO_ROOT, filePath),
        reason: 'Uses ON CONFLICT (user_id) on session_sync',
      });
    }

    if (onConflictRefId.test(content)) {
      violations.push({
        file: path.relative(REPO_ROOT, filePath),
        reason: 'Uses ON CONFLICT (ref_id) on session_sync',
      });
    }
  }

  assert.equal(
    violations.length,
    0,
    `Found session_sync upserts using ON CONFLICT (user_id) or (ref_id):\n${JSON.stringify(violations, null, 2)}`
  );
});

test('3. session_sync uses composite primary key (sync_id, module_type) and non-unique index session_sync_user_id_idx', () => {
  const dbIndexSource = readFileSync(path.join(REPO_ROOT, 'db/index.ts'), 'utf8');
  const dbSessionSyncSource = readFileSync(path.join(REPO_ROOT, 'db/session-sync.ts'), 'utf8');
  const dbSchemaSource = readFileSync(path.join(REPO_ROOT, 'db/schema.ts'), 'utf8');
  const appStateSource = readFileSync(path.join(REPO_ROOT, 'netlify/functions/app-state.ts'), 'utf8');

  // Verify non-unique index on user_id
  assert.match(
    dbIndexSource,
    /CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+["']?session_sync_user_id_idx["']?\s+ON\s+["']?session_sync["']?\s*\(\s*["']?user_id["']?\s*\)/i
  );

  // Verify DROP IF EXISTS for legacy keys in db/index.ts
  assert.match(dbIndexSource, /DROP\s+CONSTRAINT\s+IF\s+EXISTS\s+session_sync_user_id_key/i);
  assert.match(dbIndexSource, /DROP\s+INDEX\s+IF\s+EXISTS\s+session_sync_user_id_key/i);

  // Verify ON CONFLICT (sync_id, module_type) in upserts
  assert.match(dbSessionSyncSource, /ON\s+CONFLICT\s*\(\s*sync_id,\s*module_type\s*\)\s*DO\s+UPDATE/i);
  assert.match(appStateSource, /ON\s+CONFLICT\s*\(\s*sync_id,\s*module_type\s*\)\s*DO\s+UPDATE/i);

  // Verify reads order by updated_at DESC LIMIT 1
  assert.match(dbSessionSyncSource, /ORDER\s+BY\s+updated_at\s+DESC\s+LIMIT\s+1/i);

  // Verify Drizzle schema uses composite primaryKey on syncId, moduleType
  assert.match(dbSchemaSource, /primaryKey\(\s*\{\s*columns:\s*\[table\.syncId,\s*table\.moduleType\]\s*\}\s*\)/);
  assert.match(dbSchemaSource, /index\("session_sync_user_id_idx"\)\.on\(table\.userId\)/);
});

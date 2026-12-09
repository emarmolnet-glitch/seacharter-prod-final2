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

const dbModule = loadTs('./db/index.ts');
const { setTestPool } = dbModule;
const chartererHandler = loadTs('./netlify/functions/charterer-portal.ts').default;

test('SUPER_ADMIN with org_type = ADMIN receives 200 OK on /api/v1/charterer/profile without console errors', async (t) => {
  const pglite = new PGlite();

  await pglite.exec(`
    CREATE TABLE organizations (
      id uuid PRIMARY KEY,
      name text NOT NULL UNIQUE,
      org_type text NOT NULL,
      subscription_status text DEFAULT 'ACTIVE' NOT NULL,
      trial_ends_at timestamptz,
      stripe_customer_id text,
      vetting_status text DEFAULT 'VERIFIED' NOT NULL,
      databridge_company_id integer,
      tax_id_vat text,
      country_code char(2),
      fiscal_address text,
      contact_email text,
      kyc_level smallint DEFAULT 0 NOT NULL,
      kyc_status text DEFAULT 'UNVERIFIED' NOT NULL,
      kyc_valid_until date,
      created_at timestamptz DEFAULT now() NOT NULL
    );

    CREATE TABLE users (
      id uuid PRIMARY KEY,
      organization_id uuid NOT NULL,
      email text NOT NULL UNIQUE,
      password_hash text NOT NULL,
      full_name text,
      role text NOT NULL,
      is_active boolean DEFAULT true NOT NULL,
      created_at timestamptz DEFAULT now() NOT NULL
    );

    CREATE TABLE cargo_inquiries (
      id uuid PRIMARY KEY,
      charterer_org_id uuid NOT NULL,
      cargo_product text NOT NULL,
      status text DEFAULT 'PENDING' NOT NULL,
      created_at timestamptz DEFAULT now() NOT NULL
    );

    -- Admin Organization & SUPER_ADMIN User
    INSERT INTO organizations (id, name, org_type, subscription_status, vetting_status)
    VALUES ('710ffd09-8d0f-4a04-9c61-68f04ce8e868', 'Rodahmar Maritime Ops SL', 'ADMIN', 'ACTIVE', 'VERIFIED');

    INSERT INTO users (id, organization_id, email, password_hash, full_name, role, is_active)
    VALUES ('11111111-1111-1111-1111-111111111111', '710ffd09-8d0f-4a04-9c61-68f04ce8e868', 'admin@rodahmar.com', 'scrypt:admin', 'Rodahmar Super Admin', 'SUPER_ADMIN', true);

    -- Owner Org & User
    INSERT INTO organizations (id, name, org_type, subscription_status, vetting_status)
    VALUES ('821aee12-9e1b-4f12-a123-55f04ce8e999', 'Naviera Atlantico Sur SL', 'OWNER', 'ACTIVE', 'VERIFIED');

    INSERT INTO users (id, organization_id, email, password_hash, full_name, role, is_active)
    VALUES ('22222222-2222-2222-2222-222222222222', '821aee12-9e1b-4f12-a123-55f04ce8e999', 'owner@atlanticosur.com', 'scrypt:owner', 'Armador Owner', 'OWNER', true);

    -- Charterer Org & User
    INSERT INTO organizations (id, name, org_type, subscription_status, vetting_status)
    VALUES ('932bff23-0f2c-5a23-b234-66a15de9f111', 'Glencore Agriculture BV', 'CHARTERER', 'ACTIVE', 'VERIFIED');

    INSERT INTO users (id, organization_id, email, password_hash, full_name, role, is_active)
    VALUES ('33333333-3333-3333-3333-333333333333', '932bff23-0f2c-5a23-b234-66a15de9f111', 'charterer@glencore.com', 'scrypt:charterer', 'Sarah Jenkins', 'CHARTERER', true);
  `);

  setTestPool(pglite);

  const originalConsoleError = console.error;
  const originalConsoleWarn = console.warn;
  const errorLogs = [];
  const warnLogs = [];
  console.error = (...args) => {
    errorLogs.push(args.join(' '));
  };
  console.warn = (...args) => {
    warnLogs.push(args.join(' '));
  };

  try {
    // 1. SUPER_ADMIN with org_type = 'ADMIN' accesses /api/v1/charterer/profile
    const reqAdmin = new Request('http://localhost/api/v1/charterer/profile', {
      method: 'GET',
      headers: {
        'x-user-id': '11111111-1111-1111-1111-111111111111',
        'x-role': 'SUPER_ADMIN',
      },
    });

    const resAdmin = await chartererHandler(reqAdmin, {});
    assert.equal(resAdmin.status, 200, 'SUPER_ADMIN must receive 200 OK');

    const dataAdmin = await resAdmin.json();
    assert.equal(dataAdmin.success, true, 'Response must indicate success');
    assert.equal(dataAdmin.company.orgType, 'ADMIN', 'Must return admin orgType');
    assert.equal(dataAdmin.company.id, '710ffd09-8d0f-4a04-9c61-68f04ce8e868', 'Must return current admin org');
    assert.ok(dataAdmin.capabilities, 'Must provide capabilities');
    assert.equal(dataAdmin.capabilities.planCode, 'CHARTERER_ENTERPRISE', 'ADMIN receives enterprise capabilities');
    assert.equal(errorLogs.length, 0, `There must be NO console.error calls, but got: ${JSON.stringify(errorLogs)}`);

    // 2. Strict restriction: OWNER role with org_type = 'OWNER' requesting their own profile receives 404
    const reqOwner = new Request('http://localhost/api/v1/charterer/profile', {
      method: 'GET',
      headers: {
        'x-user-id': '22222222-2222-2222-2222-222222222222',
        'x-role': 'OWNER',
        'x-organization-id': '821aee12-9e1b-4f12-a123-55f04ce8e999',
      },
    });

    const resOwner = await chartererHandler(reqOwner, {});
    assert.equal(resOwner.status, 404, 'Non-admin with non-charterer org must receive 404');
    const dataOwner = await resOwner.json();
    assert.equal(dataOwner.success, false);

    // 3. CHARTERER role with org_type = 'CHARTERER' receives 200 OK
    const reqCharterer = new Request('http://localhost/api/v1/charterer/profile', {
      method: 'GET',
      headers: {
        'x-user-id': '33333333-3333-3333-3333-333333333333',
        'x-role': 'CHARTERER',
      },
    });

    const resCharterer = await chartererHandler(reqCharterer, {});
    assert.equal(resCharterer.status, 200, 'CHARTERER must receive 200 OK');
    const dataCharterer = await resCharterer.json();
    assert.equal(dataCharterer.success, true);
    assert.equal(dataCharterer.company.orgType, 'CHARTERER');
  } finally {
    console.error = originalConsoleError;
    console.warn = originalConsoleWarn;
    setTestPool(null);
  }
});

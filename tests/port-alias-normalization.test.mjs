import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { normalizeMaritimePortQuery, cleanRoadAndMaritimePrefixes } from "../shared/port-alias-resolver.mjs";

const nodeRequire = createRequire(import.meta.url);

test("1. Maritime normalization strips road prefixes, port prefixes, diacritics and maps aliases", () => {
  const t1 = normalizeMaritimePortQuery("Évitement Nord De Mostaghanem (DZ)");
  assert.equal(t1.cleanName, "Mostaganem");
  assert.equal(t1.unlocode, "DZMOS");
  assert.equal(t1.countryCode, "DZ");

  const t2 = normalizeMaritimePortQuery("Mostaghanem");
  assert.equal(t2.cleanName, "Mostaganem");
  assert.equal(t2.unlocode, "DZMOS");

  const t3 = normalizeMaritimePortQuery("Port de Bejaia");
  assert.equal(t3.cleanName, "Bejaia");
  assert.equal(t3.unlocode, "DZBJA");

  const t4 = normalizeMaritimePortQuery("Béjaïa (DZ)");
  assert.equal(t4.cleanName, "Bejaia");
  assert.equal(t4.countryCode, "DZ");
  assert.equal(t4.unlocode, "DZBJA");

  const t5 = normalizeMaritimePortQuery("Orán (DZ)");
  assert.equal(t5.cleanName, "Oran");
  assert.equal(t5.countryCode, "DZ");
  assert.equal(t5.unlocode, "DZORN");

  const t6 = normalizeMaritimePortQuery("Argel");
  assert.equal(t6.unlocode, "DZALG");

  const t7 = normalizeMaritimePortQuery("Algiers");
  assert.equal(t7.unlocode, "DZALG");

  const t8 = normalizeMaritimePortQuery("FIKTK");
  assert.equal(t8.unlocode, "FIKTK");

  // Road prefix cleaner alone
  assert.equal(cleanRoadAndMaritimePrefixes("Évitement Nord De Mostaghanem"), "Mostaghanem");
  assert.equal(cleanRoadAndMaritimePrefixes("Contournement Sud de Béjaïa"), "Bejaia");
  assert.equal(cleanRoadAndMaritimePrefixes("Puerto de Barcelona"), "Barcelona");
  assert.equal(cleanRoadAndMaritimePrefixes("Port of Kotka"), "Kotka");
});

test("2. Amber alert in src/port-h16-entry.js removes duplicate button and has clean text", async () => {
  const entrySource = await readFile(new URL("../src/port-h16-entry.js", import.meta.url), "utf8");

  // Ensure duplicate button inside amber alert is completely removed
  assert.equal(
    entrySource.includes('class="h16-port-alert__btn" onclick="window.openPortInfoDrawer'),
    false,
    "The duplicate button 'Port Info' inside the amber alert must be removed"
  );

  // Ensure clean text is present
  assert.match(
    entrySource,
    /Calado pendiente de auditoría \(estimación WPI\)\. Usa el botón Port Info superior para sanear con Hija 16 o indicar el calado del agente\./
  );
});

test("3. port-info.ts has NO 'export const config' to avoid Netlify Functions v2 404 redirect conflict", async () => {
  const funcSource = await readFile(new URL("../netlify/functions/port-info.ts", import.meta.url), "utf8");

  assert.equal(
    funcSource.includes("export const config"),
    false,
    "port-info.ts must NOT export config to avoid disabling /.netlify/functions/port-info"
  );
  assert.equal(
    funcSource.includes("@netlify/functions"),
    false,
    "port-info.ts should not import Config from @netlify/functions"
  );
});

test("4. lookupPortLimits in index.html resolves Mostaghanem and road-prefixed versions to DZMOS", async () => {
  const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
  const lookupStart = html.indexOf("const FALLBACK_PORT_LIMITS =");
  const lookupEnd = html.indexOf("function getPdaPortRestrictions", lookupStart);
  const lookupCode = html.slice(lookupStart, lookupEnd);

  const { lookupPortLimits } = new Function(`${lookupCode}; return { FALLBACK_PORT_LIMITS, lookupPortLimits };`)();

  const mostaPlain = lookupPortLimits("Mostaganem");
  assert.equal(mostaPlain?.unlocode, "DZMOS");
  assert.equal(mostaPlain?.maxDraft, 8.23);

  const mostaH = lookupPortLimits("Mostaghanem");
  assert.equal(mostaH?.unlocode, "DZMOS");
  assert.equal(mostaH?.maxDraft, 8.23);

  const mostaRoad = lookupPortLimits("Évitement Nord De Mostaghanem (DZ)");
  assert.equal(mostaRoad?.unlocode, "DZMOS");
  assert.equal(mostaRoad?.maxDraft, 8.23);

  const bejaiaRoad = lookupPortLimits("Contournement de Béjaïa (DZ)");
  assert.equal(bejaiaRoad?.unlocode, "DZBJA");
});

test("5. GET /api/port-info integration returns HTTP 200 with verified ports_master records", async () => {
  const { Pool } = await import("pg");
  const connectionString = process.env.DATABASE_URL
    || process.env.NETLIFY_DATABASE_URL
    || process.env.NETLIFY_DB_URL
    || process.env.NEON_DATABASE_URL
    || process.env.POSTGRES_URL;

  if (!connectionString) return;

  const pool = new Pool({
    connectionString,
    ssl: { rejectUnauthorized: false }
  });

  try {
    const ts = (await import("typescript")).default;
    const fs = await import("node:fs");
    const source = fs.readFileSync("netlify/functions/port-info.ts", "utf8");
    const transpiled = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText;

    const m = { exports: {} };
    const customRequire = (id) => {
      if (id === "../../db/index.js") return { getPool: () => pool };
      if (id === "../../shared/port-alias-resolver.mjs") {
        const aliasSource = fs.readFileSync("shared/port-alias-resolver.mjs", "utf8");
        const aliasTranspiled = ts.transpileModule(aliasSource, {
          compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
        }).outputText;
        const aliasM = { exports: {} };
        new Function("module", "exports", "require", aliasTranspiled)(aliasM, aliasM.exports, nodeRequire);
        return aliasM.exports;
      }
      return nodeRequire(id);
    };
    new Function("module", "exports", "require", transpiled)(m, m.exports, customRequire);
    const handler = m.exports.default || m.exports;

    // Test 1: FIKTK
    const req1 = new Request("http://localhost/api/port-info?unlocode=FIKTK");
    const res1 = await handler(req1);
    assert.equal(res1.status, 200);
    const data1 = await res1.json();
    assert.equal(data1.unlocode, "FIKTK");
    assert.equal(data1.port_name, "KOTKA");
    assert.equal(data1.berth_draft_m, 15.3);
    assert.equal(data1.audit_status, "VERIFIED");

    // Test 2: Mostaghanem (DZ)
    const req2 = new Request("http://localhost/api/port-info?port_name=Mostaghanem%20(DZ)");
    const res2 = await handler(req2);
    assert.equal(res2.status, 200);
    const data2 = await res2.json();
    assert.equal(data2.unlocode, "DZMOS");
    assert.equal(data2.port_name, "MOSTAGANEM");
    assert.equal(data2.berth_draft_m, 8.23);
    assert.equal(data2.audit_status, "VERIFIED");

    // Test 3: Évitement Nord De Mostaghanem (DZ)
    const req3 = new Request("http://localhost/api/port-info?port_name=%C3%89vitement%20Nord%20De%20Mostaghanem%20(DZ)");
    const res3 = await handler(req3);
    assert.equal(res3.status, 200);
    const data3 = await res3.json();
    assert.equal(data3.unlocode, "DZMOS");
    assert.equal(data3.port_name, "MOSTAGANEM");
    assert.equal(data3.berth_draft_m, 8.23);
    assert.equal(data3.audit_status, "VERIFIED");
  } finally {
    await pool.end();
  }
});

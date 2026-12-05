import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import esbuild from "esbuild";

const require = createRequire(import.meta.url);

function loadTs(relPath) {
  const fullPath = path.resolve(relPath);
  const code = readFileSync(fullPath, "utf8");
  const compiled = esbuild.transformSync(code, { loader: "ts", format: "cjs" }).code;
  const mod = { exports: {} };
  const customRequire = (p) => {
    if (p.startsWith(".")) {
      const resolved = path.resolve(path.dirname(fullPath), p);
      if (existsSync(resolved)) {
        return loadTs(resolved);
      }
      if (existsSync(resolved + ".ts")) {
        return loadTs(resolved + ".ts");
      }
      if (existsSync(resolved + ".js")) {
        return loadTs(resolved + ".js");
      }
      const withTs = resolved.replace(/\.js$/, ".ts");
      if (existsSync(withTs)) {
        return loadTs(withTs);
      }
      return loadTs(resolved);
    }
    return require(p);
  };
  const fn = new Function("module", "exports", "require", compiled);
  fn(mod, mod.exports, customRequire);
  return mod.exports;
}

const cerebroModule = loadTs("./netlify/functions/cerebro-ia.js");
const proxyRequest = cerebroModule.default;
const cerebroHandler = cerebroModule.handler;

const sessionSyncModule = loadTs("./netlify/functions/session-sync.ts");
const sessionSyncHandler = sessionSyncModule.default;
const sessionSyncLambdaHandler = sessionSyncModule.handler;

test("1. cerebro-ia handler processes Web API Request and returns valid JSON response (no 502)", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, _options) => {
    return new Response(JSON.stringify({
      success: true,
      intent: "CALCULO_FLETE",
      action: "renderizar_auditoria_dss",
      respuesta: "Cálculo procesado con éxito.",
      modificaciones_recap: { flete: 42.5 }
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };

  try {
    const req = new Request("http://localhost:8889/.netlify/functions/cerebro-ia", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify({
        mensaje: "Calcular viaje Sagunto a Casablanca 10000 MT cemento en big bags",
        activeVessel: { imo: "9123456", vesselName: "TEST VESSEL" }
      })
    });

    const res = await proxyRequest(req);
    assert.equal(res.status, 200);
    assert.ok(res.headers.get("content-type")?.includes("application/json"));
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.packingType, "Big Bags");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("2. cerebro-ia handler handles upstream error gracefully without unhandled 502 crash", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("Simulated upstream network timeout / 502 Bad Gateway");
  };

  try {
    const req = new Request("http://localhost:8889/.netlify/functions/cerebro-ia", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify({
        mensaje: "Test upstream network failure",
        lang: "es"
      })
    });

    const res = await proxyRequest(req);
    // Must return valid JSON response (status 503 or 200 fallback), never unhandled crash or 502 text/plain
    assert.ok(res.status === 503 || res.status === 200);
    assert.ok(res.headers.get("content-type")?.includes("application/json"));
    const data = await res.json();
    assert.equal(typeof data, "object");
    assert.ok("success" in data);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("3. cerebro-ia handler supports Lambda v1 event invocation (event style) returning valid { statusCode, headers, body }", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    return new Response(JSON.stringify({
      success: true,
      reply: "Respuesta de DataBridge"
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };

  try {
    const lambdaEvent = {
      httpMethod: "POST",
      headers: {
        "content-type": "application/json"
      },
      body: JSON.stringify({ mensaje: "Prueba Lambda v1" })
    };

    const res = await cerebroHandler(lambdaEvent);
    assert.equal(typeof res, "object");
    assert.equal(res.statusCode, 200);
    assert.ok(res.headers["Content-Type"]?.includes("application/json"));
    const parsed = JSON.parse(res.body);
    assert.equal(parsed.success, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("4. cerebro-ia intercepts OPTIONS preflight with CORS headers", async () => {
  const req = new Request("http://localhost:8889/.netlify/functions/cerebro-ia", {
    method: "OPTIONS"
  });
  const res = await proxyRequest(req);
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
});

test("5. POST /api/session-sync succeeds (200 OK) with real payload from contract-reference.js (ref: 'RDM/2026-3513')", async () => {
  const normalized = "RDM/2026-3513";
  const realPayload = {
    user_id: "1c8db801b-b053-4847-bbc4-edd7d0abbe0e",
    sync_id: normalized,
    last_action_module: "CORE_PRO_MATCHING",
    last_sync_data: {
      format: "v2",
      syncId: normalized,
      reference: normalized,
      pol: "Rotterdam",
      pod: "Houston",
      pol_name: "Rotterdam",
      pod_name: "Houston",
      load_port: "Rotterdam",
      discharge_port: "Houston",
      pol_latitude: 51.92,
      pol_longitude: 4.47,
      pod_latitude: 29.76,
      pod_longitude: -95.36,
      laydays_start_at: "2026-12-10",
      cancelling_at: "2026-12-20",
      vessel_name: "GLOBAL CARRIER",
      imo_number: "9876543",
      cargo_name: "Steel Billets",
      cargo_quantity_mt: 30000,
      vessels: [],
      updated_at: new Date().toISOString()
    }
  };

  const req = new Request("http://localhost:8889/api/session-sync", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json"
    },
    body: JSON.stringify(realPayload)
  });

  const res = await sessionSyncHandler(req);
  assert.equal(res.status, 200);

  const data = await res.json();
  assert.equal(data.success, true);
  assert.equal(data.syncId, "RDM/2026-3513");
  assert.equal(data.session_sync?.user_id, "1c8db801b-b053-4847-bbc4-edd7d0abbe0e");
  assert.equal(data.session_sync?.last_action_module, "CORE_PRO_MATCHING");
  assert.equal(data.session_sync?.last_sync_data?.syncId, "RDM/2026-3513");
  assert.equal(data.session_sync?.last_sync_data?.pol, "Rotterdam");
  assert.equal(data.session_sync?.last_sync_data?.pod, "Houston");
});

test("6. session-sync lambda handler supports event style with real contract-reference payload", async () => {
  const normalized = "RDM/2026-3513";
  const realPayload = {
    user_id: "1c8db801b-b053-4847-bbc4-edd7d0abbe0e",
    sync_id: normalized,
    last_action_module: "CORE_PRO_MATCHING",
    last_sync_data: {
      format: "v2",
      syncId: normalized,
      reference: normalized,
      pol: "Rotterdam",
      pod: "Houston",
      pol_name: "Rotterdam",
      pod_name: "Houston",
      load_port: "Rotterdam",
      discharge_port: "Houston",
      pol_latitude: 51.92,
      pol_longitude: 4.47,
      pod_latitude: 29.76,
      pod_longitude: -95.36,
      laydays_start_at: null,
      cancelling_at: null,
      vessel_name: "",
      imo_number: "",
      cargo_name: "",
      cargo_quantity_mt: 0,
      vessels: [],
      updated_at: new Date().toISOString()
    }
  };

  const lambdaEvent = {
    httpMethod: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(realPayload)
  };

  const res = await sessionSyncLambdaHandler(lambdaEvent);
  assert.equal(res.statusCode, 200);
  const data = JSON.parse(res.body);
  assert.equal(data.success, true);
  assert.equal(data.syncId, "RDM/2026-3513");
});

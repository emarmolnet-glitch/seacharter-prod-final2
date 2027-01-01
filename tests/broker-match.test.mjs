import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import esbuild from 'esbuild';

const code = readFileSync(path.resolve('./netlify/functions/broker-match.ts'), 'utf8');
const compiled = esbuild.transformSync(code, { loader: 'ts', format: 'cjs' }).code;
const mod = { exports: {} };
const fn = new Function('module', 'exports', 'require', compiled);
fn(mod, mod.exports, (p) => {
  if (p.includes('owner-auth-helper')) return { extractOwnerSession: async () => null };
  if (p.includes('db/index')) return { getPool: () => ({ query: async () => ({ rows: [] }) }) };
  return {};
});

const { buildTargetBrokerMatchUrl } = mod.exports;

test('broker-match: no inyecta loadCountry/dischargeCountry en scope=owners sin filtro manual', () => {
  const reqUrl = new URL('https://example.com/api/broker-match?scope=owners&polName=Valencia&podName=Rotterdam&corridor=ALL');
  const target = buildTargetBrokerMatchUrl(reqUrl, 'ES', 'NL');

  assert.equal(target.searchParams.get('scope'), 'owners');
  assert.equal(target.searchParams.get('loadCountry'), null, 'loadCountry no debe inyectarse en scope=owners sin manualCountryFilter');
  assert.equal(target.searchParams.get('dischargeCountry'), null, 'dischargeCountry no debe inyectarse en scope=owners sin manualCountryFilter');
  assert.equal(target.searchParams.get('polCountry'), null);
  assert.equal(target.searchParams.get('podCountry'), null);
  assert.equal(target.searchParams.get('polName'), 'Valencia', 'polName debe reenviarse para distancias AIS');
  assert.equal(target.searchParams.get('podName'), 'Rotterdam', 'podName debe reenviarse para distancias AIS');
  assert.equal(target.searchParams.get('corridor'), null, 'corridor=ALL debe omitirse');
});

test('broker-match: elimina loadCountry/dischargeCountry heredados en scope=owners si manualCountryFilter !== true', () => {
  const reqUrl = new URL('https://example.com/api/broker-match?scope=owners&polName=Valencia&podName=Rotterdam&loadCountry=ES&dischargeCountry=NL&manualCountryFilter=false');
  const target = buildTargetBrokerMatchUrl(reqUrl, 'ES', 'NL');

  assert.equal(target.searchParams.get('loadCountry'), null);
  assert.equal(target.searchParams.get('dischargeCountry'), null);
  assert.equal(target.searchParams.get('polName'), 'Valencia');
  assert.equal(target.searchParams.get('podName'), 'Rotterdam');
});

test('broker-match: inyecta y preserva loadCountry/dischargeCountry cuando manualCountryFilter=true', () => {
  const reqUrl = new URL('https://example.com/api/broker-match?scope=owners&polName=Valencia&podName=Rotterdam&manualCountryFilter=true');
  const target = buildTargetBrokerMatchUrl(reqUrl, 'ES', 'NL');

  assert.equal(target.searchParams.get('loadCountry'), 'ES');
  assert.equal(target.searchParams.get('dischargeCountry'), 'NL');
  assert.equal(target.searchParams.get('polName'), 'Valencia');
  assert.equal(target.searchParams.get('podName'), 'Rotterdam');
});

test('broker-match: inyecta loadCountry/dischargeCountry y polCountry/podCountry resueltos en scope=agents', () => {
  const reqUrl = new URL('https://example.com/api/broker-match?scope=agents&polName=Valencia&podName=Rotterdam');
  const target = buildTargetBrokerMatchUrl(reqUrl, 'ES', 'NL');

  assert.equal(target.searchParams.get('scope'), 'agents');
  assert.equal(target.searchParams.get('loadCountry'), 'ES');
  assert.equal(target.searchParams.get('polCountry'), 'ES');
  assert.equal(target.searchParams.get('dischargeCountry'), 'NL');
  assert.equal(target.searchParams.get('podCountry'), 'NL');
  assert.equal(target.searchParams.get('polName'), 'Valencia');
  assert.equal(target.searchParams.get('podName'), 'Rotterdam');
});

test('broker-match: preserva corredores específicos distintos de ALL', () => {
  const reqUrl = new URL('https://example.com/api/broker-match?scope=owners&polName=Valencia&podName=Rotterdam&corridor=MED_CONT');
  const target = buildTargetBrokerMatchUrl(reqUrl, 'ES', 'NL');

  assert.equal(target.searchParams.get('corridor'), 'MED_CONT');
  assert.equal(target.searchParams.get('polName'), 'Valencia');
  assert.equal(target.searchParams.get('podName'), 'Rotterdam');
});

test('BrokerDeskWorkspace: contiene AbortController, sequence guard y desacople de scope en matching', () => {
  const workspaceSource = readFileSync(path.resolve('./src/components/BrokerDeskWorkspace.jsx'), 'utf8');

  assert.match(workspaceSource, /matchingAbortControllerRef\s*=\s*useRef/, 'Debe declarar matchingAbortControllerRef');
  assert.match(workspaceSource, /lastMatchingRequestIdRef\s*=\s*useRef/, 'Debe declarar lastMatchingRequestIdRef');
  assert.match(workspaceSource, /scope:\s*['"]owners['"]/, 'Debe enviar scope=owners en llamada de armadores');
  assert.match(workspaceSource, /scope:\s*['"]agents['"]/, 'Debe enviar scope=agents en llamada de agentes');
  assert.match(workspaceSource, /controller\.signal\.aborted\s*\|\|\s*requestId\s*!==\s*lastMatchingRequestIdRef\.current/, 'Debe tener sequence guard para no sobrescribir setMatchingResults con respuestas viejas');

  // Verificar que el montaje inicial neutraliza la llamada directa para evitar doble disparo con combinedCargoes
  const mountEffectIndex = workspaceSource.indexOf('// Initial Data Load (solo al montar el componente o cuando cambie brokerUserId)');
  const nextEffectIndex = workspaceSource.indexOf('// Handle Refresh All', mountEffectIndex);
  const mountBlock = workspaceSource.slice(mountEffectIndex, nextEffectIndex);
  assert.match(mountBlock, /if\s*\(false\)\s*triggerBrokerMatch\(\)/, 'El montaje inicial no debe disparar triggerBrokerMatch directamente para evitar doble llamada');
});

test('dataBridgeBrokerService.fetchBrokerMatch: serializa scope y manualCountryFilter, y pasa signal a fetch sin meterlo en la URL', async () => {
  const { fetchBrokerMatch } = await import('../src/services/dataBridgeBrokerService.mjs');

  const originalFetch = globalThis.fetch;
  const capturedCalls = [];

  try {
    globalThis.fetch = async (url, options) => {
      capturedCalls.push({ url: String(url), options });
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, shipowners: [], loadAgents: [], dischargeAgents: [] }),
      };
    };

    // Test 1: llamada de agentes con scope=agents y manualCountryFilter=true
    const controller1 = new AbortController();
    await fetchBrokerMatch({
      polName: 'Valencia',
      podName: 'Rotterdam',
      scope: 'agents',
      manualCountryFilter: 'true',
      signal: controller1.signal,
    });

    assert.equal(capturedCalls.length, 1);
    const call1Url = new URL(capturedCalls[0].url, 'http://localhost');
    assert.equal(call1Url.searchParams.get('scope'), 'agents');
    assert.equal(call1Url.searchParams.get('manualCountryFilter'), 'true');
    assert.equal(call1Url.searchParams.get('signal'), null, 'signal NO debe serializarse en query string');
    assert.equal(capturedCalls[0].options?.signal, controller1.signal, 'signal debe pasarse en las opciones de fetch');

    // Test 2: llamada de armadores con scope=owners
    const controller2 = new AbortController();
    await fetchBrokerMatch({
      polName: 'Valencia',
      podName: 'Rotterdam',
      scope: 'owners',
      signal: controller2.signal,
    });

    assert.equal(capturedCalls.length, 2);
    const call2Url = new URL(capturedCalls[1].url, 'http://localhost');
    assert.equal(call2Url.searchParams.get('scope'), 'owners');
    assert.equal(call2Url.searchParams.get('signal'), null, 'signal NO debe serializarse en query string');
    assert.equal(capturedCalls[1].options?.signal, controller2.signal, 'signal debe pasarse en las opciones de fetch');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

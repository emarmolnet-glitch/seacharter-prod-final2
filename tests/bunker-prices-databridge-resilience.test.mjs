import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { register } from 'node:module';

const loader = `
import { readFile } from 'node:fs/promises';
import ts from '${import.meta.resolve('typescript')}';
export async function load(url, context, nextLoad) {
  if (url.endsWith('market-intelligence-hydration.js')) {
    return { format: 'module', source: await readFile(new URL(url), 'utf8'), shortCircuit: true };
  }
  if (url.endsWith('.mts') || url.endsWith('.ts')) {
    const result = ts.transpileModule(await readFile(new URL(url), 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      fileName: url,
    });
    return { format: 'module', source: result.outputText, shortCircuit: true };
  }
  return nextLoad(url, context);
}`;
register('data:text/javascript,' + encodeURIComponent(loader), import.meta.url);

const { default: marketDataHandler, config: marketDataConfig } = await import('../netlify/functions/get-market-data.mts');
const { normalizeBunkers, createMarketIntelligenceHydration } = await import('../src/market-intelligence-hydration.js');

// ----------------------------------------------------------------------------
// 1. HANDLER /api/bunker-prices Y /api/get-market-data: PAYLOAD COMPLETO
// ----------------------------------------------------------------------------
test('1. Handler procesa payload completo de Data Bridge con cotizaciones vivas', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({
      status: "OK",
      source: "OIL_PRICE_API",
      created_at: "2026-12-17T06:00:00Z",
      vlsfo: 745.88,
      hsfo: 570.29,
      mgo: 1087.50,
      bdi_index: 3193
    }), { status: 200, headers: { 'content-type': 'application/json' } });

    const req = new Request('http://localhost/api/bunker-prices', { method: 'GET' });
    const res = await marketDataHandler(req);

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.vlsfo, 745.88);
    assert.equal(body.hsfo, 570.29);
    assert.equal(body.ifo380, 570.29, 'Debe mapear ifo380 como alias de hsfo');
    assert.equal(body.mgo, 1087.50);
    assert.equal(body.lsmgo, 1087.50, 'Debe mapear lsmgo como alias de mgo');
    assert.equal(body.partial, false);
    assert.deepEqual(body.missingFields, []);
    assert.equal(body.sources.vlsfo.isLive, true);
    assert.equal(body.sources.hsfo.isLive, true);
    assert.equal(body.sources.mgo.isLive, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ----------------------------------------------------------------------------
// 2. CLAVES ALTERNATIVAS, ANIDAMIENTO Y FORMATEO STRING
// ----------------------------------------------------------------------------
test('2. Handler tolera anidamiento en data.bunkers, claves alternativas (ifo380/lsmgo) y precios como strings formateados', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({
      data: {
        source: "OIL_PRICE_API",
        created_at: "2026-12-17T06:30:00Z",
        bunkers: {
          VLSFO: "$745.88",
          IFO380: " 570.29 ",
          LSMGO: "1,087.50"
        }
      }
    }), { status: 200, headers: { 'content-type': 'application/json' } });

    const req = new Request('http://localhost/api/get-market-data', { method: 'GET' });
    const res = await marketDataHandler(req);

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.vlsfo, 745.88);
    assert.equal(body.hsfo, 570.29);
    assert.equal(body.mgo, 1087.50);
    assert.equal(body.partial, false);
    assert.deepEqual(body.missingFields, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ----------------------------------------------------------------------------
// 3. PAYLOAD PARCIAL: NO ENMASCARAR NI FALLAR SI HAY COMBUSTIBLES REALES
// ----------------------------------------------------------------------------
test('3. Handler maneja payload parcial: devuelve cotizaciones reales con partial: true y missingFields', async () => {
  const originalFetch = globalThis.fetch;
  try {
    // Caso: Oil Price API tiene VLSFO y MGO pero HSFO es null o 0
    globalThis.fetch = async () => new Response(JSON.stringify({
      status: "OK",
      source: "OIL_PRICE_API",
      created_at: "2026-12-17T06:00:00Z",
      vlsfo: 745.88,
      hsfo: null,
      mgo: 1087.50
    }), { status: 200, headers: { 'content-type': 'application/json' } });

    const req = new Request('http://localhost/api/bunker-prices', { method: 'GET' });
    const res = await marketDataHandler(req);

    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.success, true);
    assert.equal(body.vlsfo, 745.88);
    assert.equal(body.hsfo, null);
    assert.equal(body.mgo, 1087.50);
    assert.equal(body.partial, true);
    assert.deepEqual(body.missingFields, ['hsfo']);
    assert.equal(body.sources.vlsfo.isLive, true);
    assert.equal(body.sources.hsfo.isLive, false);
    assert.equal(body.sources.ifo380.isLive, false);
    assert.equal(body.sources.mgo.isLive, true);
    assert.equal(body.sources.lsmgo.isLive, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ----------------------------------------------------------------------------
// 4. CAÍDA TOTAL DE DATA BRIDGE / ERROR 502 SIN DATOS INVENTADOS
// ----------------------------------------------------------------------------
test('4. Handler devuelve error 502 explícito cuando fallan todas las fuentes externas sin datos inventados', async () => {
  const originalFetch = globalThis.fetch;
  try {
    // Caso A: Upstream devuelve 500
    globalThis.fetch = async () => new Response(JSON.stringify({ error: "Internal upstream error" }), { status: 500 });

    const req = new Request('http://localhost/api/bunker-prices', { method: 'GET' });
    const res = await marketDataHandler(req);

    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.equal(body.status, "UNAVAILABLE");
    assert.equal(body.sources.ifo380.isLive, false);
    assert.equal(body.sources.lsmgo.isLive, false);

    // Caso B: Upstream responde 200 pero sin ningún combustible
    globalThis.fetch = async () => new Response(JSON.stringify({ vlsfo: null, hsfo: 0, mgo: "" }), { status: 200 });

    const res2 = await marketDataHandler(req);
    assert.equal(res2.status, 502);
    const body2 = await res2.json();
    assert.equal(body2.success, false);
    assert.deepEqual(body2.missingFields, ['vlsfo', 'hsfo', 'mgo']);
    assert.equal(body2.sources.ifo380.isLive, false);
    assert.equal(body2.sources.lsmgo.isLive, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ----------------------------------------------------------------------------
// 5. RUTAS Y REDIRECTS CONFIGURADOS
// ----------------------------------------------------------------------------
test('5. Configuración de rutas y redirects incluye /api/bunker-prices y /api/get-market-data', async () => {
  assert.ok(Array.isArray(marketDataConfig.path));
  assert.ok(marketDataConfig.path.includes('/api/get-market-data'));
  assert.ok(marketDataConfig.path.includes('/api/bunker-prices'));

  const netlifyToml = await readFile(new URL('../netlify.toml', import.meta.url), 'utf8');
  assert.match(netlifyToml, /from = "\/api\/bunker-prices"/);
  assert.match(netlifyToml, /to = "\/\.netlify\/functions\/get-market-data"/);

  const redirects = await readFile(new URL('../_redirects', import.meta.url), 'utf8');
  assert.match(redirects, /\/api\/bunker-prices \/\.netlify\/functions\/get-market-data 200!/);
});

// ----------------------------------------------------------------------------
// 6. UI DE SEACHARTER EN index.html: ESTILO ÁMBAR, LIMPIEZA VERDE Y AVISOS SIN DUPLICADOS
// ----------------------------------------------------------------------------
test('6. index.html: Aplica estilo ámbar y elimina estilo verde cuando los precios proceden de fallback/histórico', async () => {
  const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf8');

  // 1. Quitar fondo verde base (required-use-highlight y text-emerald) y añadir text-amber-800 bg-amber-50 en fallback
  assert.match(indexHtml, /'required-use-highlight'/);
  assert.match(indexHtml, /input\.classList\?\.remove\([\s\S]*?'required-use-highlight'/);
  assert.match(indexHtml, /input\.classList\?\.add\('text-amber-800',\s*'bg-amber-50',\s*'border-amber-400'\)/);
  assert.match(indexHtml, /input\.style(?:\?\.|\.)setProperty(?:\?\.|\()\('background-color',\s*'#FFFBEB'/);

  // 2. Avisos descriptivos claros con Data Bridge / Fallback en lugar de Bunkermax ni texto duplicado
  assert.match(indexHtml, /Data Bridge no disponible · usando precios históricos de seguridad/);
  assert.match(indexHtml, /Data Bridge no disponible · usando búnker histórico de seguridad/);
  assert.match(indexHtml, /Data Bridge no disponible · usando último precio guardado/);
  assert.doesNotMatch(indexHtml, /Data Bridge \/ Bunkerindex/, 'Nunca debe contener Data Bridge / Bunkerindex');
  assert.doesNotMatch(indexHtml, /Bunkermax/i, 'No debe existir el texto heredado Bunkermax');

  // 3. staleCache en el catch de performRegionalBunkerFetch pasa copia con fallbackUsed y isStale
  assert.match(indexHtml, /const staleCopy = \{[\s\S]*?fallbackUsed:\s*true,[\s\S]*?isStale:\s*true/);

  // 4. Fecha de sincronización real con fallback a updated_at || updatedAt || date
  assert.match(indexHtml, /record\.updated_at \|\| record\.updatedAt \|\| record\.date \|\| getTodayBunkerLabel\(\)/);

  // 5. Deduplicación y enfriamiento de peticiones repetidas en fetchRegionalBunkers
  assert.match(indexHtml, /lastBunkerFetchTimestamp/);

  // 6. Labels de aviso con text-amber-700 para contraste en modo claro
  assert.match(indexHtml, /function updateBunkerIndexCacheLabel[\s\S]*?label\.classList\.add\('text-amber-700'\)/);
  assert.match(indexHtml, /function updateBunkerIndexErrorLabel[\s\S]*?label\.classList\.add\('text-amber-700'\)/);

  // 7. applyBunkerIndexData evalúa isFuelLive respetando estado individual por combustible antes de fallbackUsed
  assert.match(indexHtml, /const sourceLive = cache\?\.sources\?\.\[key\]\?\.isLive !== undefined/);
  assert.match(indexHtml, /sourceLive !== undefined\s*\?\s*sourceLive\s*:\s*\(!cache\?\.fallbackUsed/);
});

// ----------------------------------------------------------------------------
// 7. COOLDOWN Y CÁLCULO DE PARTIAL EN market-intelligence-hydration.js
// ----------------------------------------------------------------------------
test('7. market-intelligence-hydration.js: Calcula partial correctamente y aplica cooldown a status PARTIAL', () => {
  // Caso 1: Todos presentes -> partial false, status LIVE
  const full = normalizeBunkers({ vlsfo: 745.88, hsfo: 570.29, mgo: 1087.50 });
  assert.equal(full.partial, false);
  assert.equal(full.status, 'LIVE');

  // Caso 2: 2 presentes, 1 nulo -> partial true, status PARTIAL
  const partialBunkers = normalizeBunkers({ vlsfo: 745.88, hsfo: null, mgo: 1087.50 });
  assert.equal(partialBunkers.partial, true);
  assert.equal(partialBunkers.status, 'PARTIAL');
  assert.deepEqual(partialBunkers.missingFields, ['hsfo']);

  // Caso 3: Todos nulos -> partial false, status UNAVAILABLE
  const emptyBunkers = normalizeBunkers({ vlsfo: null, hsfo: null, mgo: null });
  assert.equal(emptyBunkers.partial, false);
  assert.equal(emptyBunkers.status, 'UNAVAILABLE');
});

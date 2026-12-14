import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import esbuild from 'esbuild';

const require = createRequire(import.meta.url);

function loadTs(relPath) {
  const fullPath = path.resolve(relPath);
  const code = readFileSync(fullPath, 'utf8');
  const compiled = esbuild.transformSync(code, { loader: 'ts', format: 'cjs' }).code;
  const mod = { exports: {} };
  const customRequire = (p) => {
    if (p.startsWith('.')) {
      const resolved = path.resolve(path.dirname(fullPath), p);
      if (path.extname(resolved) === '') {
        const withTs = resolved + '.ts';
        return loadTs(withTs);
      }
      const withTs = resolved.replace(/\.js$/, '.ts');
      if (fs.existsSync(withTs)) return loadTs(withTs);
      if (fs.existsSync(resolved)) return require(resolved);
      return loadTs(withTs);
    }
    return require(p);
  };
  const fn = new Function('module', 'exports', 'require', compiled);
  fn(mod, mod.exports, customRequire);
  return mod.exports;
}

const marketReportMod = loadTs('./db/market-report.ts');
const templateMod = loadTs('./db/market-report-template.ts');
const pdfMod = loadTs('./db/market-report-pdf.ts');

const {
  extractDossierFinancials,
  queryGeopoliticalLogbook,
  querySpotMarketHistory,
  DEFAULT_SPOT_HISTORY,
  DEFAULT_BUNKER_HISTORY,
  DEFAULT_GEOPOLITICAL_LOGBOOK,
} = marketReportMod;

const {
  buildMarketReportHtmlTemplate,
  renderSpotRatesSvg,
  renderBunkerPricesSvg,
  renderGeopoliticalLogbookBlock,
} = templateMod;

const { generateMarketReportPdfBuffer } = pdfMod;

test('1. Outlier Guard: Excludes aberrant Dry Bulk TCE > $100,000/day from dossier extraction', () => {
  const normalPayload = {
    calculatorState: { tce: 18500, vessel: 'Supramax' },
  };
  const aberrantPayload = {
    calculatorState: { tce: 450000, vessel: 'Capesize' }, // Aberrant test outlier
  };

  const normalRes = extractDossierFinancials(normalPayload, 25000);
  assert.equal(normalRes.tce, 18500);

  const aberrantRes = extractDossierFinancials(aberrantPayload, 50000);
  assert.equal(aberrantRes.tce, null, 'TCE > 100,000 must be excluded as an outlier');
});

test('2. Power Balance Badge & Trend logic respects mathematical thresholds', () => {
  // Case A: deltaPct > +2% => FAVORECE AL ARMADOR (Owners' Market)
  const baseData = {
    reportId: 'MR-TEST-001',
    generatedAt: new Date().toISOString(),
    periodStart: '2026-11-13',
    periodEnd: '2026-12-13',
    daysAnalyzed: 30,
    totalSimulations: 5,
    dossiersCount: 5,
    inquiriesCount: 0,
    voyagesCount: 0,
    globalAvgFreightGross: 28.5,
    globalAvgTce: 16200,
    totalActiveBallastAlerts: 0,
    totalActiveJwcAlerts: 0,
    executiveNarrative: 'Narrativa de prueba.',
    categories: [],
    thermometer: {
      repositioningEfficiencyScore: 85,
      ballastRatioPercent: 15,
      statusLabel: 'ÓPTIMO',
      description: 'Balance operativo saludable.',
    },
    marketBenchmarks: {
      dataBridgeSynced: true,
      lastSyncIso: new Date().toISOString(),
      bdi: { value: 1650, changePct: 2.5, updatedAt: '2026-12-12' },
      bci: null,
      bpi: null,
      bsi: null,
      bhsi: null,
      tceSpotByClass: {
        capesize: { tce: 22000, baseTc: null, changePct: 3.1, source: 'Baltic', updatedAt: null },
      },
      globalBunkers: { vlsfo: 620, hsfo: 480, mgo: 830, source: 'Neon' },
      topHubBunkers: [],
      carbonPrice: null,
    },
    spotHistory: {
      classes: {
        capesize: { vesselClass: 'Capesize', rates: [{ date: '2026-12-05', rate: 20000 }, { date: '2026-12-12', rate: 21000 }], latestRate: 21000, deltaPct: 5.0 },
        panamax: { vesselClass: 'Panamax', rates: [], latestRate: null, deltaPct: null },
        supramax: { vesselClass: 'Supramax', rates: [], latestRate: null, deltaPct: null },
        handysize: { vesselClass: 'Handysize', rates: [], latestRate: null, deltaPct: null },
      },
      bdiKpi: { value: 1650, changePct: 3.5, source: 'Neon', recordDate: '2026-12-12' },
      overallTrend: 'BULLISH',
      overallDeltaPct: 4.8,
    },
    bunkerHistory: DEFAULT_BUNKER_HISTORY,
    geopoliticalLogbook: DEFAULT_GEOPOLITICAL_LOGBOOK,
    riskAlerts: {
      externalRiskFeedConnected: false,
      externalFeedNote: 'Telemetría',
      realOperationalAlerts: [],
      jwcZones: [],
      portCongestion: [],
    },
  };

  const htmlBullish = buildMarketReportHtmlTemplate(baseData);
  assert.ok(htmlBullish.includes('FAVORECE AL ARMADOR'));
  assert.ok(htmlBullish.includes("Owners' Market") || htmlBullish.includes('Owners&#039; Market'));
  assert.ok(htmlBullish.includes('Alcista'));

  // Case B: deltaPct < -2% => FAVORECE AL FLETADOR (Charterers' Market)
  const dataBearish = {
    ...baseData,
    spotHistory: {
      ...baseData.spotHistory,
      overallTrend: 'BEARISH',
      overallDeltaPct: -3.5,
    },
  };
  const htmlBearish = buildMarketReportHtmlTemplate(dataBearish);
  assert.ok(htmlBearish.includes('FAVORECE AL FLETADOR'));
  assert.ok(htmlBearish.includes("Charterers' Market") || htmlBearish.includes('Charterers&#039; Market'));
  assert.ok(htmlBearish.includes('Bajista'));

  // Case C: between -2% and +2% => MERCADO EQUILIBRADO (Balanced)
  const dataBalanced = {
    ...baseData,
    spotHistory: {
      ...baseData.spotHistory,
      overallTrend: 'STABLE',
      overallDeltaPct: 0.5,
    },
  };
  const htmlBalanced = buildMarketReportHtmlTemplate(dataBalanced);
  assert.ok(htmlBalanced.includes('MERCADO EQUILIBRADO'));
  assert.ok(htmlBalanced.includes('Estable'));
});

test('3. Inline SVG Charts: Spot Rates & Bunker Prices generate valid SVGs without synthetic fallback points', () => {
  const dummyReportData = {
    spotHistory: DEFAULT_SPOT_HISTORY,
    bunkerHistory: DEFAULT_BUNKER_HISTORY,
    geopoliticalLogbook: DEFAULT_GEOPOLITICAL_LOGBOOK,
    marketBenchmarks: {
      dataBridgeSynced: false,
      lastSyncIso: null,
      bdi: { value: 1650, changePct: 1.2, updatedAt: null },
      bci: null,
      bpi: null,
      bsi: null,
      bhsi: null,
      tceSpotByClass: {},
      globalBunkers: { vlsfo: 620, hsfo: 480, mgo: 830, source: 'Neon' },
      topHubBunkers: [],
      carbonPrice: null,
    },
  };

  // Empty history yields clean SVG container with message
  const emptySpotSvg = renderSpotRatesSvg(dummyReportData);
  assert.ok(emptySpotSvg.includes('<svg'));
  assert.ok(emptySpotSvg.includes('Sin lecturas históricas de tarifas SPOT'));

  const emptyBunkerSvg = renderBunkerPricesSvg(dummyReportData);
  assert.ok(emptyBunkerSvg.includes('<svg'));
  assert.ok(emptyBunkerSvg.includes('Sin lecturas históricas de búnkers'));

  // Multiline series with real dates
  const sampleData = {
    ...dummyReportData,
    spotHistory: {
      classes: {
        capesize: {
          vesselClass: 'Capesize',
          rates: [
            { date: '2026-11-15', rate: 21000 },
            { date: '2026-11-22', rate: 22500 },
          ],
          latestRate: 22500,
          deltaPct: 7.1,
        },
        panamax: {
          vesselClass: 'Panamax',
          rates: [
            { date: '2026-11-15', rate: 14000 },
            { date: '2026-11-22', rate: 14800 },
          ],
          latestRate: 14800,
          deltaPct: 5.7,
        },
        supramax: {
          vesselClass: 'Supramax',
          rates: [
            { date: '2026-11-15', rate: 12500 },
            { date: '2026-11-22', rate: 12900 },
          ],
          latestRate: 12900,
          deltaPct: 3.2,
        },
        handysize: {
          vesselClass: 'Handysize',
          rates: [
            { date: '2026-11-15', rate: 9800 },
            { date: '2026-11-22', rate: 10100 },
          ],
          latestRate: 10100,
          deltaPct: 3.1,
        },
      },
      bdiKpi: { value: 1650, changePct: 2.8, source: 'Neon', recordDate: '2026-11-22' },
      overallTrend: 'BULLISH',
      overallDeltaPct: 4.8,
    },
    bunkerHistory: {
      dailySeries: [
        { date: '2026-11-15', vlsfo: 610, ifo380: 470, mgo: 820 },
        { date: '2026-11-22', vlsfo: 625, ifo380: 480, mgo: 835 },
      ],
      latestPrices: { vlsfo: 625, ifo380: 480, mgo: 835, date: '2026-11-22' },
    },
  };

  const spotSvg = renderSpotRatesSvg(sampleData);
  assert.ok(spotSvg.includes('<svg'));
  assert.ok(spotSvg.includes('<path'));
  assert.ok(spotSvg.includes('<circle'));
  assert.ok(spotSvg.includes('Capesize'));
  assert.ok(spotSvg.includes('Panamax'));
  assert.ok(spotSvg.includes('Supramax'));
  assert.ok(spotSvg.includes('Handysize'));
  assert.ok(!spotSvg.includes('NaN'));

  // Single date comparison displays bar chart cleanly without fake points
  const singleDateData = {
    ...dummyReportData,
    spotHistory: {
      classes: {
        capesize: { vesselClass: 'Capesize', rates: [{ date: '2026-12-01', rate: 24000 }], latestRate: 24000, deltaPct: null },
        panamax: { vesselClass: 'Panamax', rates: [{ date: '2026-12-01', rate: 15000 }], latestRate: 15000, deltaPct: null },
        supramax: { vesselClass: 'Supramax', rates: [], latestRate: null, deltaPct: null },
        handysize: { vesselClass: 'Handysize', rates: [], latestRate: null, deltaPct: null },
      },
      bdiKpi: { value: 1600, changePct: null, source: 'Neon', recordDate: '2026-12-01' },
      overallTrend: 'STABLE',
      overallDeltaPct: null,
    },
  };
  const singleSpotSvg = renderSpotRatesSvg(singleDateData);
  assert.ok(singleSpotSvg.includes('<rect'));
  assert.ok(!singleSpotSvg.includes('NaN'));

  // Bunker multiline
  const bunkerSvg = renderBunkerPricesSvg(sampleData);
  assert.ok(bunkerSvg.includes('<svg'));
  assert.ok(bunkerSvg.includes('<path'));
  assert.ok(bunkerSvg.includes('VLSFO'));
  assert.ok(bunkerSvg.includes('IFO380'));
  assert.ok(bunkerSvg.includes('MGO'));
  assert.ok(!bunkerSvg.includes('NaN'));
});

test('4. Geopolitics & NAVTEX: Renders active counter pills and Top 5 recent alerts table', () => {
  const sampleData = {
    geopoliticalLogbook: {
      kpis: {
        navtex: 3,
        warRiskJwc: 2,
        disrupciones: 5,
        sanciones: 1,
        total: 11,
      },
      topAlerts: [
        {
          id: 101,
          fechaPublicacion: '2026-12-10',
          corredorPuerto: 'Gibraltar',
          titular: 'Retrasos de 48h en operaciones de bunkering por temporal',
          extracto: 'Condiciones meteorológicas adversas.',
          nivel: 'ALTO',
        },
        {
          id: 102,
          fechaPublicacion: '2026-12-09',
          corredorPuerto: 'Mar Rojo / Bab el Mandeb',
          titular: 'Aviso de seguridad a la navegación comercial',
          extracto: 'Monitoreo de paso seguro.',
          nivel: 'CRITICO',
        },
      ],
    },
  };

  const blockHtml = renderGeopoliticalLogbookBlock(sampleData);
  assert.ok(blockHtml.includes('3 activas'));
  assert.ok(blockHtml.includes('2 activas'));
  assert.ok(blockHtml.includes('5 activas'));
  assert.ok(blockHtml.includes('1 activas'));
  assert.ok(blockHtml.includes('Gibraltar'));
  assert.ok(blockHtml.includes('Mar Rojo / Bab el Mandeb'));
  assert.ok(blockHtml.includes('CRITICO'));
});

test('5. PDF Generation: 3 pages rendered without layout breaks', async () => {
  const sampleData = {
    reportId: 'MR-TEST-PDF',
    generatedAt: new Date().toISOString(),
    periodStart: '2026-11-13',
    periodEnd: '2026-12-13',
    daysAnalyzed: 30,
    totalSimulations: 3,
    dossiersCount: 3,
    inquiriesCount: 0,
    voyagesCount: 0,
    globalAvgFreightGross: 31.0,
    globalAvgTce: 17500,
    totalActiveBallastAlerts: 0,
    totalActiveJwcAlerts: 0,
    executiveNarrative: 'Reporte ejecutivo de prueba.',
    categories: [
      {
        category: 'GRANEL_SECO',
        dominantVesselType: 'Supramax',
        avgFreightGrossPerTon: 31.0,
        weeklyTrendPercent: 2.1,
        avgTcePerDay: 17500,
        simulationCount: 3,
        activeBallastAlerts: 0,
        activeJwcAlerts: 0,
        riskStatus: 'BAJO',
        primaryRoutes: ['Santos -> Rotterdam'],
      },
    ],
    thermometer: {
      repositioningEfficiencyScore: 90,
      ballastRatioPercent: 10,
      statusLabel: 'ÓPTIMO',
      description: 'Balance operativo saludable.',
    },
    marketBenchmarks: {
      dataBridgeSynced: true,
      lastSyncIso: new Date().toISOString(),
      bdi: { value: 1650, changePct: 2.5, updatedAt: '2026-12-12' },
      bci: null,
      bpi: null,
      bsi: null,
      bhsi: null,
      tceSpotByClass: {
        capesize: { tce: 22000, baseTc: null, changePct: 3.1, source: 'Baltic', updatedAt: null },
      },
      globalBunkers: { vlsfo: 620, hsfo: 480, mgo: 830, source: 'Neon' },
      topHubBunkers: [
        { hubName: 'Rotterdam', fuelGrade: 'VLSFO', priceUsd: 615, source: 'Neon', createdAt: '2026-12-12' },
        { hubName: 'Singapore', fuelGrade: 'VLSFO', priceUsd: 630, source: 'Neon', createdAt: '2026-12-12' },
      ],
      carbonPrice: null,
    },
    spotHistory: {
      classes: {
        capesize: { vesselClass: 'Capesize', rates: [{ date: '2026-11-15', rate: 21000 }, { date: '2026-11-22', rate: 22000 }], latestRate: 22000, deltaPct: 4.8 },
        panamax: { vesselClass: 'Panamax', rates: [{ date: '2026-11-15', rate: 14000 }, { date: '2026-11-22', rate: 14500 }], latestRate: 14500, deltaPct: 3.6 },
        supramax: { vesselClass: 'Supramax', rates: [{ date: '2026-11-15', rate: 12500 }, { date: '2026-11-22', rate: 12900 }], latestRate: 12900, deltaPct: 3.2 },
        handysize: { vesselClass: 'Handysize', rates: [{ date: '2026-11-15', rate: 9800 }, { date: '2026-11-22', rate: 10100 }], latestRate: 10100, deltaPct: 3.1 },
      },
      bdiKpi: { value: 1650, changePct: 2.5, source: 'Neon', recordDate: '2026-12-12' },
      overallTrend: 'BULLISH',
      overallDeltaPct: 3.7,
    },
    bunkerHistory: {
      dailySeries: [
        { date: '2026-11-15', vlsfo: 610, ifo380: 470, mgo: 820 },
        { date: '2026-11-22', vlsfo: 620, ifo380: 478, mgo: 830 },
      ],
      latestPrices: { vlsfo: 620, ifo380: 478, mgo: 830, date: '2026-11-22' },
    },
    geopoliticalLogbook: {
      kpis: {
        navtex: 2,
        warRiskJwc: 1,
        disrupciones: 3,
        sanciones: 0,
        total: 6,
      },
      topAlerts: [
        {
          id: 1,
          fechaPublicacion: '2026-12-10',
          corredorPuerto: 'Rotterdam',
          titular: 'Demoras leves en terminal Maasvlakte',
          extracto: 'Operativa normalizada.',
          nivel: 'MODERADO',
        },
      ],
    },
    riskAlerts: {
      externalRiskFeedConnected: false,
      externalFeedNote: 'Telemetría',
      realOperationalAlerts: [],
      jwcZones: [],
      portCongestion: [],
    },
  };

  const html = buildMarketReportHtmlTemplate(sampleData);
  const pdfBuffer = await generateMarketReportPdfBuffer(html);
  assert.ok(pdfBuffer instanceof Buffer);
  assert.ok(pdfBuffer.length > 5000);

  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdfBuffer) }).promise;
  assert.ok(doc.numPages >= 2 && doc.numPages <= 3, `Expected 2 to 3 pages, got ${doc.numPages}`);
  assert.equal(doc.numPages, 3);
});

test('6. Spot Rates SVG Fallback: Renders comparative bar chart when spotHistory has no dates but tceSpotByClass has benchmarks', () => {
  const dataWithoutDates = {
    spotHistory: {
      classes: {
        capesize: { vesselClass: 'Capesize', rates: [], latestRate: null, deltaPct: null },
        panamax: { vesselClass: 'Panamax', rates: [], latestRate: null, deltaPct: null },
        supramax: { vesselClass: 'Supramax', rates: [], latestRate: null, deltaPct: null },
        handysize: { vesselClass: 'Handysize', rates: [], latestRate: null, deltaPct: null },
      },
      bdiKpi: { value: 1680, changePct: 1.5, source: 'DataBridge', recordDate: '2026-12-12' },
      overallTrend: 'STABLE',
      overallDeltaPct: 0.8,
    },
    marketBenchmarks: {
      dataBridgeSynced: true,
      lastSyncIso: '2026-12-12T10:00:00Z',
      bdi: { value: 1680, changePct: 1.5, updatedAt: '2026-12-12' },
      bci: null,
      bpi: null,
      bsi: null,
      bhsi: null,
      tceSpotByClass: {
        Capesize: { tce: 23500, baseTc: null, changePct: 2.1, source: 'DataBridge', updatedAt: '2026-12-12' },
        Panamax: { tce: 15200, baseTc: null, changePct: 1.4, source: 'DataBridge', updatedAt: '2026-12-12' },
        Supramax: { tce: 13100, baseTc: null, changePct: -0.5, source: 'DataBridge', updatedAt: '2026-12-12' },
        Handysize: { tce: 10400, baseTc: null, changePct: 0.2, source: 'DataBridge', updatedAt: '2026-12-12' },
      },
      globalBunkers: { vlsfo: 620, hsfo: 480, mgo: 830, source: 'Neon' },
      topHubBunkers: [],
      carbonPrice: null,
    },
  };

  const svgHtml = renderSpotRatesSvg(dataWithoutDates);
  // Must render comparative bar chart
  assert.ok(svgHtml.includes('<rect'), 'Should render bars');
  assert.ok(svgHtml.includes('Capesize'));
  assert.ok(svgHtml.includes('Panamax'));
  assert.ok(svgHtml.includes('Supramax'));
  assert.ok(svgHtml.includes('Handysize'));
  assert.ok(svgHtml.includes('$23,500/d'));
  assert.ok(svgHtml.includes('Comparativa de Tarifas Spot por Clase (DataBridge'));
  assert.ok(!svgHtml.includes('Sin lecturas históricas de tarifas SPOT'), 'Should not show empty box');
});

test('7. Geopolitical Logbook: Excludes non-maritime noise and prioritizes ALTA/MEDIA with valid dates', async () => {
  const dummyAlerts = [
    {
      id: 'alert-noise-1',
      titular: 'Breaker caught snoozing at Port Adelaide',
      extracto: 'Police were called to Divett Street after break-in report.',
      categoria: 'CONGESTION',
      severidad: 'BAJA',
      fecha_publicacion: '2026-12-05T00:00:00Z',
    },
    {
      id: 'alert-noise-2',
      titular: 'Travel Alerts - RwandAir, Fly the Dream of Africa',
      extracto: 'Flight cancelled at international airport.',
      categoria: 'GEOPOLITICA',
      severidad: 'ALTA',
      fecha_publicacion: '2026-12-11T00:00:00Z',
    },
    {
      id: 'alert-noise-3',
      titular: 'Airline delays across international airport terminals',
      extracto: 'Severe flight disruptions reported.',
      categoria: 'CONGESTION',
      severidad: 'MEDIA',
      fecha_publicacion: '2026-12-10T00:00:00Z',
    },
    {
      id: 'alert-maritime-1',
      titular: 'POTENTIAL LABOR DISRUPTION AT THE PORTS OF NORTH AMERICA',
      extracto: 'Dockworkers union issues 48h strike notice at container terminals.',
      categoria: 'CONGESTION',
      severidad: 'ALTA',
      fecha_publicacion: '2026-12-12T00:00:00Z',
    },
    {
      id: 'alert-maritime-2',
      titular: 'Escalation of maritime attacks near Bab el-Mandeb strait',
      extracto: 'Commercial vessels diverted via Cape of Good Hope.',
      categoria: 'GEOPOLITICA',
      severidad: 'ALTA',
      fecha_publicacion: '2026-12-09T00:00:00Z',
    },
    {
      id: 'alert-maritime-3',
      titular: 'Bunkering delays in Singapore roadsteads due to severe squalls',
      extracto: 'Refueling barge operations delayed by 24 to 36 hours.',
      categoria: 'CONGESTION',
      severidad: 'MEDIA',
      fecha_publicacion: '2026-12-08T00:00:00Z',
    },
    {
      id: 'alert-maritime-4',
      titular: 'Naval inspection regime in Black Sea corridor',
      extracto: 'Bulk carrier traffic subject to mandatory security routing.',
      categoria: 'GEOPOLITICA',
      severidad: 'MEDIA',
      fecha_publicacion: null, // No date but MEDIA
    },
    {
      id: 'alert-maritime-5',
      titular: 'Panama Canal increases daily transit booking slots to 36 vessels',
      extracto: 'Draft restrictions eased to 48 feet following seasonal rainfall.',
      categoria: 'CONGESTION',
      severidad: 'BAJA',
      fecha_publicacion: '2026-12-01T00:00:00Z',
    },
  ];

  const mockPool = {
    query: async () => ({ rows: dummyAlerts }),
  };

  const logbook = await queryGeopoliticalLogbook(mockPool);

  // Non-maritime noise must be excluded completely from topAlerts
  for (const alert of logbook.topAlerts) {
    const text = `${alert.titular} ${alert.extracto}`.toLowerCase();
    assert.ok(!text.includes('snoozing'), 'snoozing must be excluded');
    assert.ok(!text.includes('rwandair'), 'rwandair must be excluded');
    assert.ok(!text.includes('airport'), 'airport must be excluded');
    assert.ok(!text.includes('airline'), 'airline must be excluded');
    assert.ok(!text.includes('flight'), 'flight must be excluded');
    assert.ok(!text.includes('police'), 'police must be excluded');
  }

  // The top alerts must prioritize ALTA/MEDIA with valid dates
  assert.equal(logbook.topAlerts[0].id, 'alert-maritime-1'); // ALTA with latest valid date (Dec 12)
  assert.equal(logbook.topAlerts[1].id, 'alert-maritime-2'); // ALTA with valid date (Dec 9)
  assert.equal(logbook.topAlerts[2].id, 'alert-maritime-3'); // MEDIA with valid date (Dec 8)
});

test('8. Geopolitical Logbook & Page 3: Balanced selection of 8-10 alerts and Page 3 dedication', async () => {
  const dummyAlerts = [
    // WAR RISK (4 items)
    { id: 'wr-1', titular: 'Ataques con drones en Bab el Mandeb', extracto: 'Desvíos masivos por Cabo Buena Esperanza', categoria: 'GEOPOLITICA', severidad: 'ALTA', fecha_publicacion: '2026-12-12T12:00:00Z' },
    { id: 'wr-2', titular: 'Escalada de conflicto bélico en Mar Rojo', extracto: 'Primas JWC al alza', categoria: 'GEOPOLITICA', severidad: 'ALTA', fecha_publicacion: '2026-12-10T12:00:00Z' },
    { id: 'wr-3', titular: 'Alerta de seguridad marítima en Golfo de Adén', extracto: 'Monitoreo de convoy', categoria: 'GEOPOLITICA', severidad: 'MEDIA', fecha_publicacion: '2026-12-08T12:00:00Z' },
    { id: 'wr-4', titular: 'Tensión en Estrecho de Ormuz', extracto: 'Inspecciones navales', categoria: 'GEOPOLITICA', severidad: 'BAJA', fecha_publicacion: '2026-12-01T12:00:00Z' },
    // NAVTEX (3 items)
    { id: 'nav-1', titular: 'Aviso NAVTEX temporal fuerza 9 en Atlántico Norte', extracto: 'Olas de 8 metros afectando rutas', categoria: 'NAVTEX', severidad: 'ALTA', fecha_publicacion: '2026-12-11T12:00:00Z' },
    { id: 'nav-2', titular: 'Aviso a navegantes derrota meteorológica Golfo de Vizcaya', extracto: 'Restricciones de calado temporal', categoria: 'AVISO', severidad: 'MEDIA', fecha_publicacion: '2026-12-09T12:00:00Z' },
    { id: 'nav-3', titular: 'Aviso de boya a la deriva', extracto: 'Peligro menor a la navegación', categoria: 'AVISO', severidad: 'BAJA', fecha_publicacion: '2026-12-02T12:00:00Z' },
    // SANCIONES (3 items)
    { id: 'sanc-1', titular: 'Nuevas sanciones OFAC y embargo a petroleros rusos', extracto: 'Bloqueo de P&I clubs a buques no conformes', categoria: 'ARANCEL', severidad: 'ALTA', fecha_publicacion: '2026-12-11T10:00:00Z' },
    { id: 'sanc-2', titular: 'Aranceles extraordinarios y controles aduaneros en puertos USA', extracto: 'Inspecciones reforzadas', categoria: 'ARANCEL', severidad: 'MEDIA', fecha_publicacion: '2026-12-07T10:00:00Z' },
    { id: 'sanc-3', titular: 'Actualización lista de entidades sancionadas', extracto: 'Revisión periódica', categoria: 'SANCIONES', severidad: 'BAJA', fecha_publicacion: '2026-11-28T10:00:00Z' },
    // DISRUPCIONES (4 items)
    { id: 'dis-1', titular: 'Huelga indefinida de estibadores en terminal de Hamburgo', extracto: 'Congestión y demoras superiores a 5 días', categoria: 'CONGESTION', severidad: 'ALTA', fecha_publicacion: '2026-12-12T08:00:00Z' },
    { id: 'dis-2', titular: 'Demoras severas en esclusas del Canal de Panamá', extracto: 'Tiempo de espera medio de 7 días', categoria: 'CONGESTION', severidad: 'MEDIA', fecha_publicacion: '2026-12-06T08:00:00Z' },
    { id: 'dis-3', titular: 'Avería en grúa pórtico muelle Santos', extracto: 'Rendimiento reducido en un 20%', categoria: 'CONGESTION', severidad: 'BAJA', fecha_publicacion: '2026-12-03T08:00:00Z' },
    { id: 'dis-4', titular: 'Mantenimiento programado en esclusa Amberes', extracto: 'Paso alternativo habilitado', categoria: 'CONGESTION', severidad: 'BAJA', fecha_publicacion: '2026-12-01T08:00:00Z' },
  ];

  const mockPool = { query: async () => ({ rows: dummyAlerts }) };
  const logbook = await queryGeopoliticalLogbook(mockPool);

  // 1. Total topAlerts between 8 and 10 rows
  assert.ok(logbook.topAlerts.length >= 8 && logbook.topAlerts.length <= 10, `Expected 8 to 10 rows, got ${logbook.topAlerts.length}`);

  // 2. Balanced representation: at least 2 alerts per category with count > 0
  const wrCount = logbook.topAlerts.filter(a => a.categoria === 'WAR RISK / JWC').length;
  const navCount = logbook.topAlerts.filter(a => a.categoria === 'NAVTEX').length;
  const sancCount = logbook.topAlerts.filter(a => a.categoria === 'SANCIONES').length;
  const disCount = logbook.topAlerts.filter(a => a.categoria === 'DISRUPCIÓN').length;

  assert.ok(wrCount >= 2, `Expected >= 2 WAR RISK, got ${wrCount}`);
  assert.ok(navCount >= 2, `Expected >= 2 NAVTEX, got ${navCount}`);
  assert.ok(sancCount >= 2, `Expected >= 2 SANCIONES, got ${sancCount}`);
  assert.ok(disCount >= 2, `Expected >= 2 DISRUPCIÓN, got ${disCount}`);

  // 3. Sorted by severity ALTA > MEDIA > BAJA, with most recent dates
  const sevOrder = { ALTA: 3, MEDIA: 2, BAJA: 1 };
  for (let i = 0; i < logbook.topAlerts.length - 1; i++) {
    const cur = logbook.topAlerts[i];
    const nxt = logbook.topAlerts[i + 1];
    assert.ok(sevOrder[cur.nivel] >= sevOrder[nxt.nivel], `Ordering error: ${cur.nivel} before ${nxt.nivel}`);
  }

  // 4. HTML Template renders Page 3 break, category badges, and consistent headers/footers
  const sampleData = {
    reportId: 'MR-PAGE3-TEST',
    generatedAt: new Date().toISOString(),
    periodStart: '2026-11-13',
    periodEnd: '2026-12-13',
    daysAnalyzed: 30,
    totalSimulations: 4,
    dossiersCount: 4,
    inquiriesCount: 0,
    voyagesCount: 0,
    globalAvgFreightGross: 25.0,
    globalAvgTce: 15000,
    totalActiveBallastAlerts: 0,
    totalActiveJwcAlerts: 0,
    executiveNarrative: 'Test narrative.',
    categories: [],
    thermometer: {
      repositioningEfficiencyScore: 90,
      ballastRatioPercent: 10,
      statusLabel: 'ÓPTIMO',
      description: 'Optimal.',
    },
    marketBenchmarks: {
      dataBridgeSynced: true,
      bdi: { value: 1650, changePct: 1.0, updatedAt: '2026-12-12' },
      globalBunkers: { vlsfo: 620, hsfo: 480, mgo: 830, source: 'Neon' },
      topHubBunkers: [
        { hubName: 'Rotterdam', fuelGrade: 'VLSFO', priceUsd: 610, source: 'Neon', createdAt: '2026-12-12' },
        { hubName: 'Singapore', fuelGrade: 'VLSFO', priceUsd: 625, source: 'Neon', createdAt: '2026-12-12' },
        { hubName: 'Gibraltar', fuelGrade: 'VLSFO', priceUsd: 630, source: 'Neon', createdAt: '2026-12-12' },
        { hubName: 'Fujairah', fuelGrade: 'VLSFO', priceUsd: 615, source: 'Neon', createdAt: '2026-12-12' },
        { hubName: 'Piraeus', fuelGrade: 'VLSFO', priceUsd: 640, source: 'Neon', createdAt: '2026-12-12' },
        { hubName: 'Houston', fuelGrade: 'VLSFO', priceUsd: 605, source: 'Neon', createdAt: '2026-12-12' },
      ],
      carbonPrice: null,
      tceSpotByClass: {},
    },
    geopoliticalLogbook: logbook,
    riskAlerts: { externalRiskFeedConnected: false, externalFeedNote: '', realOperationalAlerts: [], jwcZones: [], portCongestion: [] },
  };

  const html = buildMarketReportHtmlTemplate(sampleData);
  assert.ok(html.includes('Página 1 de 3'));
  assert.ok(html.includes('Página 2 de 3'));
  assert.ok(html.includes('Página 3 de 3'));
  assert.ok(html.includes('page-break-before: always; break-before: page;'));
  assert.ok(html.includes('badge-cat-warrisk'));
  assert.ok(html.includes('badge-cat-navtex'));
  assert.ok(html.includes('badge-cat-sanciones'));
  assert.ok(html.includes('badge-cat-disrupcion'));
  // Hub bunkers shows up to 6 rows from sampleData
  assert.ok(html.includes('Rotterdam'));
  assert.ok(html.includes('Houston'));
});

test('9. querySpotMarketHistory extracts 30-day multiline history and deltaPct from market_intelligence_logs, and renderSpotRatesSvg renders multiline curves and circles', async () => {
  const mockIntelRows = [
    {
      record_date: '2026-11-15',
      bdi_val: 1500,
      capesize_rate: 20000,
      panamax_rate: 14000,
      supramax_rate: 12000,
      handysize_rate: 9500,
      source: 'DataBridge',
    },
    {
      record_date: '2026-11-22',
      bdi_val: 1550,
      capesize_rate: 20800,
      panamax_rate: 14300,
      supramax_rate: 12200,
      handysize_rate: 9600,
      source: 'DataBridge',
    },
    {
      record_date: '2026-11-29',
      bdi_val: 1600,
      capesize_rate: 21500,
      panamax_rate: 14600,
      supramax_rate: 12500,
      handysize_rate: 9800,
      source: 'DataBridge',
    },
    {
      record_date: '2026-12-06',
      bdi_val: 1620,
      capesize_rate: 22000,
      panamax_rate: 14800,
      supramax_rate: 12700,
      handysize_rate: 9900,
      source: 'DataBridge',
    },
    {
      record_date: '2026-12-13',
      bdi_val: 1680,
      capesize_rate: 23100,
      panamax_rate: 15200,
      supramax_rate: 13100,
      handysize_rate: 10200,
      source: 'DataBridge',
    },
  ];

  const mockPool = {
    query: async (sql) => {
      const sqlStr = typeof sql === 'string' ? sql : sql?.text || '';
      if (sqlStr.includes('market_intelligence_logs')) {
        return { rows: mockIntelRows };
      }
      return { rows: [] };
    },
  };

  const spotHistory = await querySpotMarketHistory(mockPool);

  // 1. Validate classes series extraction from market_intelligence_logs
  assert.equal(spotHistory.classes.capesize.rates.length, 5);
  assert.equal(spotHistory.classes.panamax.rates.length, 5);
  assert.equal(spotHistory.classes.supramax.rates.length, 5);
  assert.equal(spotHistory.classes.handysize.rates.length, 5);

  assert.equal(spotHistory.classes.capesize.latestRate, 23100);
  assert.equal(spotHistory.classes.panamax.latestRate, 15200);
  assert.equal(spotHistory.classes.supramax.latestRate, 13100);
  assert.equal(spotHistory.classes.handysize.latestRate, 10200);

  // 2. Validate deltaPct calculation (comparing Dec 13 vs Dec 6 ~7 days before)
  // Capesize: (23100 - 22000) / 22000 * 100 = 5.0%
  assert.equal(spotHistory.classes.capesize.deltaPct, 5.0);
  // Panamax: (15200 - 14800) / 14800 * 100 = 2.7%
  assert.equal(spotHistory.classes.panamax.deltaPct, 2.7);
  // Supramax: (13100 - 12700) / 12700 * 100 = 3.1%
  assert.equal(spotHistory.classes.supramax.deltaPct, 3.1);
  // Handysize: (10200 - 9900) / 9900 * 100 = 3.0%
  assert.equal(spotHistory.classes.handysize.deltaPct, 3.0);

  // 3. Validate BDI KPI calculation
  assert.ok(spotHistory.bdiKpi !== null);
  assert.equal(spotHistory.bdiKpi.value, 1680);
  // BDI delta: (1680 - 1620) / 1620 * 100 = 3.7%
  assert.equal(spotHistory.bdiKpi.changePct, 3.7);
  assert.equal(spotHistory.bdiKpi.recordDate, '2026-12-13');
  assert.equal(spotHistory.bdiKpi.source, 'DataBridge');

  // 4. Validate trend and market balance
  assert.equal(spotHistory.trendLabel, '▲ Alcista');
  assert.equal(spotHistory.marketBalance, "FAVORECE AL ARMADOR (Owners' Market)");

  // 5. Validate renderSpotRatesSvg produces multiline SVG with <path> and <circle>
  const reportData = {
    spotHistory,
    marketBenchmarks: {
      dataBridgeSynced: true,
      bdi: null,
      tceSpotByClass: {},
      globalBunkers: null,
      topHubBunkers: [],
      carbonPrice: null,
    },
  };

  const svg = renderSpotRatesSvg(reportData);
  assert.ok(svg.includes('<svg'), 'SVG container rendered');
  assert.ok(svg.includes('<path'), 'Multiline path rendered');
  assert.ok(svg.includes('<circle'), 'Data point circles rendered');
  assert.ok(svg.includes('Capesize'), 'Capesize legend present');
  assert.ok(svg.includes('$23,100/d'), 'Latest Capesize rate formatted');
  assert.ok(svg.includes('(+5.0%)'), 'Capesize deltaPct formatted');
  assert.ok(svg.includes('Panamax'), 'Panamax legend present');
  assert.ok(svg.includes('Supramax'), 'Supramax legend present');
  assert.ok(svg.includes('Handysize'), 'Handysize legend present');
  assert.ok(svg.includes('BDI: <strong>1,680 pts</strong> (+3.7%)'), 'BDI KPI badge present');
  assert.ok(!svg.includes('NaN'), 'No NaN artifacts in SVG');

  // 6. Validate fallback to market_spot_rates when market_intelligence_logs returns empty
  const fallbackMockPool = {
    query: async (sql) => {
      const sqlStr = typeof sql === 'string' ? sql : sql?.text || '';
      if (sqlStr.includes('market_intelligence_logs')) {
        return { rows: [] };
      }
      if (sqlStr.includes('market_spot_rates')) {
        return {
          rows: [
            { index_name: 'Capesize Spot', record_date: '2026-12-10', spot_rate: 21500, daily_change_pct: 1.2 },
            { index_name: 'Capesize Spot', record_date: '2026-12-12', spot_rate: 22000, daily_change_pct: 2.3 },
            { index_name: 'Panamax Spot', record_date: '2026-12-12', spot_rate: 14500, daily_change_pct: 0.8 },
          ],
        };
      }
      return { rows: [] };
    },
  };

  const fallbackHistory = await querySpotMarketHistory(fallbackMockPool);
  assert.equal(fallbackHistory.classes.capesize.rates.length, 2);
  assert.equal(fallbackHistory.classes.capesize.latestRate, 22000);
  assert.equal(fallbackHistory.classes.panamax.rates.length, 1);
  assert.equal(fallbackHistory.classes.panamax.latestRate, 14500);
});

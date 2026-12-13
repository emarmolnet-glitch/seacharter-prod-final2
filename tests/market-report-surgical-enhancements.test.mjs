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

test('5. PDF Generation: Exactly 2 pages rendered without layout breaks', async () => {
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
  assert.equal(doc.numPages, 2);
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

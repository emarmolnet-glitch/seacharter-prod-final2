import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shipperSource = readFileSync(new URL('../src/components/ShipperPortalWorkspace.jsx', import.meta.url), 'utf8');
const ownerSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');
const brokerSource = readFileSync(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

test('1. Botón Checklist & Decisión está ubicado en la cabecera del Portal del Cargador junto a Publicar Carga y Campana', () => {
  // Test ID presente
  assert.match(shipperSource, /data-testid="shipper-checklist-decision-btn"/);
  // Texto y badge reactivo
  assert.match(shipperSource, /\{tPortal\('Checklist & Decisión', lang\)\}/);
  assert.match(shipperSource, /\{checklistPassedCount\}\/\{checklistTotalCount\} OK/);
  // Posición en cabecera: Publicar Carga -> Checklist & Decisión -> Campana -> Refresco
  const btnIndex = shipperSource.indexOf('data-testid="shipper-checklist-decision-btn"');
  const bellIndex = shipperSource.indexOf('data-testid="shipper-bell-btn"');
  const publishBtnIndex = shipperSource.indexOf('+ Publicar Nueva Carga');
  const refreshBtnIndex = shipperSource.indexOf('data-testid="shipper-refresh-btn"');

  assert.ok(btnIndex !== -1, 'shipper-checklist-decision-btn must exist');
  assert.ok(bellIndex !== -1, 'shipper-bell-btn must exist');
  assert.ok(publishBtnIndex !== -1, 'Publicar Carga button must exist');
  assert.ok(refreshBtnIndex !== -1, 'Refresh button must exist');

  assert.ok(publishBtnIndex < btnIndex, 'Publicar Carga debe estar antes del botón Checklist');
  assert.ok(btnIndex < bellIndex, 'Botón Checklist debe estar antes de la campana');
  assert.ok(bellIndex < refreshBtnIndex, 'Campana debe estar antes de Refresco');
});

test('2. Subcabecera con carga activa, sin max-h rígido y con scroll vertical fluido', () => {
  // Badge de carga activa
  assert.match(shipperSource, /data-testid="shipper-active-cargo-badge"/);
  assert.match(shipperSource, /\{activeCargoDisplay\}/);
  assert.match(shipperSource, /tPortal\('Carga sin asignar', lang\)/);

  // Contenedor principal con overflow-y-auto fluido y panel sin max-h rígido
  assert.match(shipperSource, /overflow-y-auto overflow-x-hidden flex flex-col bg-\[#0B3040\]/);
  // El section del panel inline no debe tener max-h
  const sectionMatch = shipperSource.match(/<section[^>]*aria-label=\{tPortal\('Panel de Checklist de Contratación y Toma de Decisión del Cargador', lang\)\}[^>]*>/);
  assert.ok(sectionMatch, 'section del panel inline debe existir');
  assert.doesNotMatch(sectionMatch[0], /max-h/);
});

test('3. Bloque Izquierdo con los 6 controles específicos del cargador y salto al Estimador', () => {
  // 6 controles
  assert.match(shipperSource, /id:\s*'cargo_volume'/);
  assert.match(shipperSource, /jumpId:\s*'cargo-qty'/);

  assert.match(shipperSource, /id:\s*'route_distance'/);
  assert.match(shipperSource, /jumpId:\s*s\.pol \? 'dist-laden' : 'port-pol'/);

  assert.match(shipperSource, /id:\s*'terminal_aptitude'/);
  assert.match(shipperSource, /isDraftOversized/);
  assert.match(shipperSource, /cargoExceedsDwt/);
  assert.match(shipperSource, /isPodConflict \? 'port-pod' : 'vessel-draft'/);

  assert.match(shipperSource, /id:\s*'laycan_rates'/);
  assert.match(shipperSource, /asb-laycan-date/);
  assert.match(shipperSource, /gc-laycan-date/);

  assert.match(shipperSource, /id:\s*'commercial_freight'/);
  assert.match(shipperSource, /jumpId:\s*'freight-sell'/);

  assert.match(shipperSource, /id:\s*'demurrage_clause'/);
  assert.match(shipperSource, /jumpId:\s*'demurrage-rate'/);

  // Botón Revisar y función jumpToEstimator con despliegue de colapsables
  assert.match(shipperSource, /onClick=\{\(\) => jumpToEstimator\(item\.jumpId\)\}/);
  assert.match(shipperSource, /function jumpToEstimator\(targetElementId\)/);
  assert.match(shipperSource, /closest\('\.collapsible-section/);
  assert.match(shipperSource, /scrollIntoView\(\{ behavior: 'smooth', block: 'center' \}\)/);
});

test('4. Bloque Derecho: Veredicto Ejecutivo, 4 KPIs y 3 Alertas de Riesgo', () => {
  // Badge de veredicto
  assert.match(shipperSource, /data-testid="shipper-verdict-badge"/);
  assert.match(shipperSource, /BLOQUEO OPERATIVO/);
  assert.match(shipperSource, /PENDIENTE EVALUACIÓN/);
  assert.match(shipperSource, /REVISAR CONDICIONES/);
  assert.match(shipperSource, /LISTO PARA CONTRATAR/);

  // 4 KPIs
  assert.match(shipperSource, /Flete Unitario \(Coste\/MT\)/);
  assert.match(shipperSource, /Desembolso Total de Flete/);
  assert.match(shipperSource, /Estancia Portuaria \(Laytime\)/);
  assert.match(shipperSource, /Tarifa de Demurrage & Tránsito/);

  // 3 bloques de alertas de riesgo
  assert.match(shipperSource, /Exposición a Demoras en Puerto/);
  assert.match(shipperSource, /Aptitud en Terminales \(Calado & Capacidad\)/);
  assert.match(shipperSource, /Calendario Laycan & Clima en Navegación/);
  assert.doesNotMatch(shipperSource, /%s/, 'No debe usar placeholders literales %s en strings de alerta');

  // Botón Copiar Resumen
  assert.match(shipperSource, /data-testid="shipper-copy-summary-btn"/);
  assert.match(shipperSource, /FICHA EJECUTIVA DE CONTRATACIÓN — CARGADOR \/ FLETADOR/);
});

test('5. Gobernanza y estricto Zero-Leak para el Cargador (sin break-even, OPEX, TCE ni márgenes de broker)', () => {
  // Extraer el texto de la función handleCopySummary y del bloque de KPIs del Cargador
  const copyStart = shipperSource.indexOf('const handleCopySummary = useCallback');
  const copyEnd = shipperSource.indexOf('}, [estimationSnapshot, executiveVerdict]);');
  const copyBlock = shipperSource.slice(copyStart, copyEnd);

  assert.doesNotMatch(copyBlock, /breakEven|break-even/i, 'Copiar Resumen del cargador NUNCA debe incluir break-even');
  assert.doesNotMatch(copyBlock, /dailyOpex|opex/i, 'Copiar Resumen del cargador NUNCA debe incluir OPEX');
  assert.doesNotMatch(copyBlock, /tceDaily|tceSpread|tceTarget|\bTCE\b/i, 'Copiar Resumen del cargador NUNCA debe incluir TCE');
  assert.doesNotMatch(copyBlock, /effectiveBuyRate|flete de compra/i, 'Copiar Resumen del cargador NUNCA debe incluir flete de compra');
  assert.doesNotMatch(copyBlock, /brokerComm|grossSpread|netMargin/i, 'Copiar Resumen del cargador NUNCA debe incluir margen del broker');

  // En la lectura de flete comercial en readLiveEstimationStateCharterer, nunca usar breakEven
  const fnStart = shipperSource.indexOf('function readLiveEstimationStateCharterer');
  const fnEnd = shipperSource.indexOf('function jumpToEstimator');
  const fnBlock = shipperSource.slice(fnStart, fnEnd);
  assert.doesNotMatch(fnBlock, /breakEven/, 'readLiveEstimationStateCharterer nunca debe leer ni usar breakEven');
});

test('6. Invarianza: OwnerPortalWorkspace y BrokerDeskWorkspace permanecen intactos', () => {
  assert.match(ownerSource, /data-testid="owner-checklist-decision-btn"/);
  assert.match(brokerSource, /Checklist & Decisión/);
});

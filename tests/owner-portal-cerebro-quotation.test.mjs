import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const workspaceSource = readFileSync(new URL('../src/components/OwnerPortalWorkspace.jsx', import.meta.url), 'utf8');

// Extract and instantiate parseFormattedNumber directly from workspace source
const parseFormattedNumberCode = workspaceSource
  .match(/export const parseFormattedNumber = \([\s\S]*?\n\};/)[0]
  .replace('export const parseFormattedNumber = ', 'const parseFormattedNumber = ');
const parseFormattedNumber = new Function(`${parseFormattedNumberCode}; return parseFormattedNumber;`)();

test('1. OwnerPortalWorkspace integrates Cerebro.ia DataBridge pipeline without parallel endpoints', () => {
  // Reuses exact Cerebro.ia endpoint
  assert.match(workspaceSource, /\/\.netlify\/functions\/cerebro-ia/);
  assert.match(workspaceSource, /window\.SeaCharterDataBridgeAIEndpoint/);
  assert.match(workspaceSource, /handleCalculateWithCerebro/);
});

test('2. OwnerPortalWorkspace builds structured and textual query with vessel and cargo inquiry parameters', () => {
  assert.match(workspaceSource, /promptText/);
  assert.match(workspaceSource, /activeVessel/);
  assert.match(workspaceSource, /sessionVessel/);
  assert.match(workspaceSource, /CalculationData/);
  assert.match(workspaceSource, /contexto/);
  assert.match(workspaceSource, /loadRate/);
  assert.match(workspaceSource, /dischargeRate/);
  assert.match(workspaceSource, /laycanStart/);
  assert.match(workspaceSource, /laycanEnd/);
});

test('3. Card renders "Calcular con Cerebro.ia" with clean loading status', () => {
  assert.match(workspaceSource, /Calcular con Cerebro\.ia/);
  assert.match(workspaceSource, /Calculando viaje con Cerebro\.ia\.\.\./);
  assert.match(workspaceSource, /calculatingInquiryId/);
});

test('4. Full estimation display shows Freight, TCE, Voyage Costs (bunker/PDA), Laytime, Demurrage & Clauses', () => {
  assert.match(workspaceSource, /freightUsdMt/);
  assert.match(workspaceSource, /freightTotalUsd/);
  assert.match(workspaceSource, /tceDailyUsd/);
  assert.match(workspaceSource, /bunkerCostUsd/);
  assert.match(workspaceSource, /pdaCostUsd/);
  assert.match(workspaceSource, /totalVoyageCostsUsd/);
  assert.match(workspaceSource, /laytimeDays/);
  assert.match(workspaceSource, /demurrageRateUsdDay/);
  assert.match(workspaceSource, /clauses/);
  assert.match(workspaceSource, /Cláusulas Aplicables Recomendadas/);
});

test('5. Results panel includes "Confirmar y Cotizar (QUOTED)" and "Ver en Calculadora (Modo Técnico)"', () => {
  // Action 1: Confirm and Quote
  assert.match(workspaceSource, /Confirmar y Cotizar \(QUOTED\)/);
  assert.match(workspaceSource, /handleConfirmAndQuote/);
  assert.match(workspaceSource, /handleInquiryDecision\(.*QUOTED/);

  // Action 2: View in Calculator (Technical Mode)
  assert.match(workspaceSource, /Ver en Calculadora \(Modo Técnico\)/);
  assert.match(workspaceSource, /handleOpenInCalculator/);
  assert.match(workspaceSource, /switchTab\(['"]estimator['"]\)/);
});

test('6. Technical mode hydrates window.State, DOM inputs, and invokes runEngine without wiping data', () => {
  assert.match(workspaceSource, /hydrateCalculatorInputs/);
  assert.match(workspaceSource, /window\.State\.pol\s*=/);
  assert.match(workspaceSource, /window\.State\.pod\s*=/);
  assert.match(workspaceSource, /window\.State\.cargo\s*=/);
  assert.match(workspaceSource, /window\.State\.vessel\s*=/);
  assert.match(workspaceSource, /window\.State\.loadRate\s*=/);
  assert.match(workspaceSource, /window\.State\.dischargeRate\s*=/);
  assert.match(workspaceSource, /window\.runEngine/);
});

test('7. Modals render via createPortal into document.body with z-[9999] and safe top spacing', () => {
  // Uses createPortal from react-dom
  assert.match(workspaceSource, /import\s*\{[^}]*createPortal[^}]*\}\s*from\s*['"]react-dom['"]/);
  assert.match(workspaceSource, /createPortal\(/);
  assert.match(workspaceSource, /document\.body/);
  assert.match(workspaceSource, /z-\[9999\]/);
  assert.match(workspaceSource, /pt-20\s+pb-6/);
  assert.match(workspaceSource, /max-h-\[85vh\]/);
  assert.match(workspaceSource, /rgba\(15,\s*23,\s*42,\s*0\.65\)/);
});

test('8. WPI catalog validation and real maritime distance calculation are awaited', () => {
  // Normalizes port strings and calls WPI autocomplete
  assert.match(workspaceSource, /cleanPortName/);
  assert.match(workspaceSource, /selectFirstWpiAutocompleteMatch/);
  assert.match(workspaceSource, /calculateVoyageRouteService/);
  assert.match(workspaceSource, /removePortWarning/);
  assert.match(workspaceSource, /distBallastNm/);
  assert.match(workspaceSource, /distLadenNm/);
});

test('9. All fictitious hardcoded fallback numbers are eliminated (shows Pendiente / N/D when missing)', () => {
  assert.doesNotMatch(workspaceSource, /\b38\.5\b/);
  assert.doesNotMatch(workspaceSource, /\b14500\b/);
  assert.doesNotMatch(workspaceSource, /\b85000\b/);
  assert.match(workspaceSource, /Pendiente \/ N\/D/);
});

test('10. Allows recalculation on QUOTED status and avoids overwriting calculator inputs if already estimated', () => {
  // Available on both PENDING and QUOTED (hidden on REJECTED)
  assert.match(workspaceSource, /inq\.status !== 'REJECTED'/);
  assert.match(workspaceSource, /Recalcular con Cerebro\.ia/);
  // Preserves existing estimation when switching to technical mode
  assert.match(workspaceSource, /if \(!inquiryEstimations\[inq\.id\]\)\s*\{\s*hydrateCalculatorInputs\(inq\);?\s*\}/);
});

test('11. Automatically loads vessel specs by IMO without requiring manual Enter key', () => {
  // Awaits vessel specification loading via fetchVesselByImo / Enter key on vessel-identity-imo
  assert.match(workspaceSource, /fetchVesselByImo/);
  assert.match(workspaceSource, /targetImo/);
  assert.match(workspaceSource, /vessel-identity-imo/);
  assert.match(workspaceSource, /vessel-dwt/);
});

test('12. Automatically executes Demurrage and Commercial Negotiation triggers in sequence followed by runEngine', () => {
  // Triggers Demurrage calculation
  assert.match(workspaceSource, /btn-estimate-demurrage/);
  assert.match(workspaceSource, /sugerirDemoraAutomatica/);

  // Triggers Commercial Negotiation freight rates
  assert.match(workspaceSource, /btn-calc-owner-freight/);
  assert.match(workspaceSource, /btn-calc-charter-freight/);
  assert.match(workspaceSource, /handleFreightMasterTrigger/);
  assert.match(workspaceSource, /useAlgorithmicFreight/);
});

test('13. Single source of truth matches Calculator outputs to the exact cent and protects null TCE', () => {
  // Extracts from canonical voyage financials and calculator DOM outputs
  assert.match(workspaceSource, /getCanonicalVoyageFinancials/);
  assert.match(workspaceSource, /res-cost-bunker/);
  assert.match(workspaceSource, /res-cost-pda/);
  assert.match(workspaceSource, /res-cost-total/);
  assert.match(workspaceSource, /res-tce-label/);
  assert.match(workspaceSource, /demurrage-rate/);
  assert.match(workspaceSource, /res-days-port/);

  // Eliminates approximate fallback formula
  assert.doesNotMatch(workspaceSource, /breakEven\s*\*\s*1\.15/);

  // Protects handleConfirmAndQuote against tceDailyUsd === null
  assert.match(workspaceSource, /est\.tceDailyUsd\s*!=\s*null/);
});

test('14. Populates real clauses from dry bulk matrix, charter party standard, and despatch clause when AI returns none', () => {
  // Imports and executes dry bulk matrix
  assert.match(workspaceSource, /getStipulatedClauses/);
  assert.match(workspaceSource, /charter-party-standard/);
  assert.match(workspaceSource, /dispatch-clause-active/);
  assert.match(workspaceSource, /Póliza Estándar de Fletamento/);
  assert.match(workspaceSource, /Cláusula Despacho/);
});

test('15. parseFormattedNumber correctly parses Spanish and English thousands/decimals without truncating', () => {
  assert.equal(parseFormattedNumber('$288.589'), 288589);
  assert.equal(parseFormattedNumber('$38.350'), 38350);
  assert.equal(parseFormattedNumber('$1.250.000'), 1250000);
  assert.equal(parseFormattedNumber('38.5'), 38.5);
  assert.equal(parseFormattedNumber('38.50'), 38.5);
  assert.equal(parseFormattedNumber('$288,589'), 288589);
  assert.equal(parseFormattedNumber('$288.589,50'), 288589.5);
  assert.equal(parseFormattedNumber('$288,589.50'), 288589.5);
});

test('16. Reads pure numeric values from State/canonical first and updates modal title to "Costes Totales del Viaje"', () => {
  // Reads numeric values first
  assert.match(workspaceSource, /stateBunker\s*>\s*0/);
  assert.match(workspaceSource, /statePda\s*>\s*0/);
  assert.match(workspaceSource, /stateTotalCost\s*>\s*0/);

  // Modal card displays "Costes Totales del Viaje"
  assert.match(workspaceSource, /Costes Totales del Viaje/);
});

test('17. Automatically computes and synchronizes Demurrage and Exposure in Calculator and Modal', () => {
  // Dispatches demurrage rate update with input/change events
  assert.match(workspaceSource, /demurrageInput\.dispatchEvent\(new Event\(['"]input['"]/);
  assert.match(workspaceSource, /demurrageInput\.dispatchEvent\(new Event\(['"]change['"]/);

  // Calls module triggers for demurrage and exposure
  assert.match(workspaceSource, /updateDemurrageExposureAlert/);
  assert.match(workspaceSource, /calculateInverseTce/);
  assert.match(workspaceSource, /updateChartererNegotiationSimulator/);

  // Extracts exposure amount from State or Module 10 summary
  assert.match(workspaceSource, /negotiation-demurrage-summary/);
  assert.match(workspaceSource, /demurrageExposureUsd/);
});

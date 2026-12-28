import assert from 'node:assert/strict';
import test from 'node:test';
import { tr, translateCapturedFragment, DYNAMIC_EN_PATTERNS } from '../src/i18n/staticEnglishRuntime.mjs';

const SPANISH_RESIDUE_REGEX = /\b(?:ritmo|ritmos|gr[úu]a|gr[úu]as|calado|calados|bajamar|metros|d[íi]as?|por\s+debajo|mercado|estimaci[oó]n)\b/i;

// ---------------------------------------------------------------------------
// 1. Pattern 1: /^EFICIENCIA CRÍTICA:(.*)$/i
// ---------------------------------------------------------------------------
test('1. Pattern 1 - EFICIENCIA CRÍTICA: translates captured segment into maritime English with zero Spanish residue', () => {
  const cases = [
    {
      input: 'EFICIENCIA CRÍTICA: Ritmo insuficiente en muelle',
      expected: 'CRITICAL EFFICIENCY: Insufficient rate at berth',
    },
    {
      input: 'EFICIENCIA CRÍTICA: Calado crítico en bajamar',
      expected: 'CRITICAL EFFICIENCY: Critical draft at low tide',
    },
    {
      input: 'EFICIENCIA CRÍTICA: Pérdida de 2 días por fallo de grúa',
      expected: 'CRITICAL EFFICIENCY: Loss of 2 days due to crane failure',
    },
  ];

  for (const { input, expected } of cases) {
    const actual = tr(input, 'en');
    assert.equal(actual, expected);
    assert.equal(
      SPANISH_RESIDUE_REGEX.test(actual),
      false,
      `Detected residual Spanish in: "${actual}"`
    );
  }

  // Numeric values and percentages preserved
  const numericInput = 'EFICIENCIA CRÍTICA: -12.5% vs baseline ($14,200/d)';
  const numericActual = tr(numericInput, 'en');
  assert.equal(numericActual, 'CRITICAL EFFICIENCY: -12.5% vs baseline ($14,200/d)');
});

// ---------------------------------------------------------------------------
// 2. Pattern 2: /^Astillero\/Restricciones:\s*(.+)$/i
// ---------------------------------------------------------------------------
test('2. Pattern 2 - Astillero/Restricciones: translates captured segment with zero Spanglish residue', () => {
  const cases = [
    {
      input: 'Astillero/Restricciones: Calado máximo 12.5 metros con grúas requeridas en bajamar',
      expected: 'Shipyard/Restrictions: Maximum draft 12.5 meters with vessel cranes required at low tide',
    },
    {
      input: 'Astillero/Restricciones: Sin grúas disponibles en muelle',
      expected: 'Shipyard/Restrictions: No cranes available at berth',
    },
    {
      input: 'Astillero/Restricciones: Restricción de calado por bajamar',
      expected: 'Shipyard/Restrictions: Draft restriction due to low tide',
    },
    {
      input: 'Astillero/Restricciones: Demoras estimadas de 3 días',
      expected: 'Shipyard/Restrictions: Estimated delays of 3 days',
    },
    {
      input: 'Astillero/Restricciones: Ninguna',
      expected: 'Shipyard/Restrictions: None',
    },
    {
      input: 'Astillero/Restricciones: Sin restricciones',
      expected: 'Shipyard/Restrictions: No restrictions',
    },
  ];

  for (const { input, expected } of cases) {
    const actual = tr(input, 'en');
    assert.equal(actual, expected);
    assert.equal(
      SPANISH_RESIDUE_REGEX.test(actual),
      false,
      `Detected residual Spanish in: "${actual}"`
    );
  }

  // Dimensions & technical codes preserved
  const dims = tr('Astillero/Restricciones: Max LOA 190m · Max Beam 32m', 'en');
  assert.equal(dims, 'Shipyard/Restrictions: Max LOA 190m · Max Beam 32m');
});

// ---------------------------------------------------------------------------
// 3. Pattern 3: /^AVISO:\s*Riesgo de Demurrage(?::\s*(.+))?$/i
// ---------------------------------------------------------------------------
test('3. Pattern 3 - AVISO: Riesgo de Demurrage translates captured operational details cleanly', () => {
  const cases = [
    {
      input: 'AVISO: Riesgo de Demurrage: Ritmo de descarga lento',
      expected: 'WARNING: Demurrage Risk: Slow discharging rate',
    },
    {
      input: 'AVISO: Riesgo de Demurrage: Fallo de grúas en muelle',
      expected: 'WARNING: Demurrage Risk: Crane failure at berth',
    },
    {
      input: 'AVISO: Riesgo de Demurrage: Calado insuficiente en bajamar',
      expected: 'WARNING: Demurrage Risk: Insufficient draft at low tide',
    },
    {
      input: 'AVISO: Riesgo de Demurrage: Exceso de 2.5 días sobre laycan libre',
      expected: 'WARNING: Demurrage Risk: Excess of 2.5 days over free laycan',
    },
    {
      input: 'AVISO: Riesgo de Demurrage: Congestión estimada 48 horas',
      expected: 'WARNING: Demurrage Risk: Estimated congestion 48 hours',
    },
  ];

  for (const { input, expected } of cases) {
    const actual = tr(input, 'en');
    assert.equal(actual, expected);
    assert.equal(
      SPANISH_RESIDUE_REGEX.test(actual),
      false,
      `Detected residual Spanish in: "${actual}"`
    );
  }

  // Standalone warning without colon
  assert.equal(tr('AVISO: Riesgo de Demurrage', 'en'), 'WARNING: Demurrage Risk');
});

// ---------------------------------------------------------------------------
// 4. Pattern 4: /^Posición actual frente al coste(?: de mercado)?(?::\s*(.+))?$/i
// ---------------------------------------------------------------------------
test('4. Pattern 4 - Posición actual frente al coste translates market positions without Spanglish', () => {
  const cases = [
    {
      input: 'Posición actual frente al coste de mercado: Por debajo de la media de mercado',
      expected: 'Current position versus market cost: Below market average',
    },
    {
      input: 'Posición actual frente al coste de mercado: Por encima del coste de mercado',
      expected: 'Current position versus market cost: Above market cost',
    },
    {
      input: 'Posición actual frente al coste: Estimación no disponible',
      expected: 'Current position versus market cost: Estimate not available',
    },
    {
      input: 'Posición actual frente al coste: Desfavorable',
      expected: 'Current position versus market cost: Unfavorable',
    },
    {
      input: 'Posición actual frente al coste: +$1,200 / día',
      expected: 'Current position versus market cost: +$1,200 / day',
    },
  ];

  for (const { input, expected } of cases) {
    const actual = tr(input, 'en');
    assert.equal(actual, expected);
    assert.equal(
      SPANISH_RESIDUE_REGEX.test(actual),
      false,
      `Detected residual Spanish in: "${actual}"`
    );
  }
});

// ---------------------------------------------------------------------------
// 5. Pattern 5: /^Brecha:\s*(.+)$/i
// ---------------------------------------------------------------------------
test('5. Pattern 5 - Brecha: translates spread descriptors and preserves numbers/currencies', () => {
  const cases = [
    {
      input: 'Brecha: Por debajo del mercado',
      expected: 'Spread: Below market',
    },
    {
      input: 'Brecha: Por encima de la estimación de mercado',
      expected: 'Spread: Above market estimate',
    },
    {
      input: 'Brecha: Desfavorable',
      expected: 'Spread: Unfavorable',
    },
    {
      input: 'Brecha: Equilibrada',
      expected: 'Spread: Balanced',
    },
    {
      input: 'Brecha: Neutra',
      expected: 'Spread: Neutral',
    },
  ];

  for (const { input, expected } of cases) {
    const actual = tr(input, 'en');
    assert.equal(actual, expected);
    assert.equal(
      SPANISH_RESIDUE_REGEX.test(actual),
      false,
      `Detected residual Spanish in: "${actual}"`
    );
  }

  // Exact numeric spreads preserved intact
  assert.equal(tr('Brecha: +$1,200 · +5.2%', 'en'), 'Spread: +$1,200 · +5.2%');
  assert.equal(tr('Brecha: -$450 · -1.8%', 'en'), 'Spread: -$450 · -1.8%');
});

// ---------------------------------------------------------------------------
// 6. Pattern 6: /^Bunker Registrado:\s*(.+)$/i
// ---------------------------------------------------------------------------
test('6. Pattern 6 - Bunker Registrado: translates bunker status and converts / TM to / MT', () => {
  const cases = [
    {
      input: 'Bunker Registrado: Estimación de mercado',
      expected: 'Recorded Bunker: Market estimate',
    },
    {
      input: 'Bunker Registrado: Consumo de 25 TM por día',
      expected: 'Recorded Bunker: Consumption of 25 MT per day',
    },
    {
      input: 'Bunker Registrado: Sin registro previo',
      expected: 'Recorded Bunker: No prior record',
    },
    {
      input: 'Bunker Registrado: Pendiente de cotización',
      expected: 'Recorded Bunker: Quote pending',
    },
  ];

  for (const { input, expected } of cases) {
    const actual = tr(input, 'en');
    assert.equal(actual, expected);
    assert.equal(
      SPANISH_RESIDUE_REGEX.test(actual),
      false,
      `Detected residual Spanish in: "${actual}"`
    );
  }

  // Pre-existing regression benchmark preserved
  assert.equal(tr('Bunker Registrado: VLSFO $620 / TM', 'en'), 'Recorded Bunker: VLSFO $620 / TM');
  assert.equal(tr('Bunker Registrado: LSMGO $840 / MT', 'en'), 'Recorded Bunker: LSMGO $840 / MT');
});

// ---------------------------------------------------------------------------
// 7. Pattern 7: /^Límite de Fricción:\s*Ofertas por debajo de\s*(.+)$/i
// ---------------------------------------------------------------------------
test('7. Pattern 7 - Límite de Fricción: translates rejection risk sentences seamlessly', () => {
  const cases = [
    {
      input: 'Límite de Fricción: Ofertas por debajo de $18.50 / MT tienen alto riesgo de rechazo.',
      expected: 'Friction Limit: Offers below $18.50 / MT carry high rejection risk.',
    },
    {
      input: 'Límite de Fricción: Ofertas por debajo de $14,200 tienen alto riesgo de rechazo.',
      expected: 'Friction Limit: Offers below $14,200 carry high rejection risk.',
    },
    {
      input: 'Límite de Fricción: Ofertas por debajo de $24.00 / MT con riesgo de contraoferta hostil',
      expected: 'Friction Limit: Offers below $24.00 / MT with risk of hostile counter-offer',
    },
    {
      input: 'Límite de Fricción: Ofertas por debajo de $12,500 / día',
      expected: 'Friction Limit: Offers below $12,500 / day',
    },
  ];

  for (const { input, expected } of cases) {
    const actual = tr(input, 'en');
    assert.equal(actual, expected);
    assert.equal(
      SPANISH_RESIDUE_REGEX.test(actual),
      false,
      `Detected residual Spanish in: "${actual}"`
    );
  }
});

// ---------------------------------------------------------------------------
// 8. Pattern 8: /^Basado en estimación algorítmica\s*\(ref:\s*(.+)\)$/i
// ---------------------------------------------------------------------------
test('8. Pattern 8 - Basado en estimación algorítmica: translates reference descriptors', () => {
  const cases = [
    {
      input: 'Basado en estimación algorítmica (ref: pendiente)',
      expected: 'Based on algorithmic estimate (ref: pending)',
    },
    {
      input: 'Basado en estimación algorítmica (ref: estimación de mercado)',
      expected: 'Based on algorithmic estimate (ref: market estimate)',
    },
    {
      input: 'Basado en estimación algorítmica (ref: cálculo provisional)',
      expected: 'Based on algorithmic estimate (ref: provisional calculation)',
    },
    {
      input: 'Basado en estimación algorítmica (ref: histórico de flota)',
      expected: 'Based on algorithmic estimate (ref: fleet history)',
    },
  ];

  for (const { input, expected } of cases) {
    const actual = tr(input, 'en');
    assert.equal(actual, expected);
    assert.equal(
      SPANISH_RESIDUE_REGEX.test(actual),
      false,
      `Detected residual Spanish in: "${actual}"`
    );
  }

  // Reference codes preserved intact
  assert.equal(
    tr('Basado en estimación algorítmica (ref: RDM/2026/001)', 'en'),
    'Based on algorithmic estimate (ref: RDM/2026/001)'
  );
  assert.equal(
    tr('Basado en estimación algorítmica (ref: IMO 9876543)', 'en'),
    'Based on algorithmic estimate (ref: IMO 9876543)'
  );
});

// ---------------------------------------------------------------------------
// 9. Spanish mode invariance: tr(text, 'es') returns original string intact
// ---------------------------------------------------------------------------
test('9. Active language es strictly returns original Spanish text intact', () => {
  const spanishSamples = [
    'EFICIENCIA CRÍTICA: Ritmo insuficiente en muelle',
    'Astillero/Restricciones: Calado máximo 12.5 metros',
    'AVISO: Riesgo de Demurrage: Ritmo de descarga lento',
    'Posición actual frente al coste de mercado: Por debajo de la media de mercado',
    'Brecha: Por debajo del mercado',
    'Bunker Registrado: Estimación de mercado',
    'Límite de Fricción: Ofertas por debajo de $18.50 / MT tienen alto riesgo de rechazo.',
    'Basado en estimación algorítmica (ref: pendiente)',
  ];

  for (const sample of spanishSamples) {
    assert.equal(tr(sample, 'es'), sample);
  }
});

// ---------------------------------------------------------------------------
// 10. translateCapturedFragment is safely exportable and non-recursive
// ---------------------------------------------------------------------------
test('10. translateCapturedFragment executes safely, atomically, and without recursion', () => {
  assert.equal(typeof translateCapturedFragment, 'function');
  assert.equal(translateCapturedFragment(null), null);
  assert.equal(translateCapturedFragment(''), '');
  assert.equal(translateCapturedFragment('$14,250'), '$14,250');
  assert.equal(translateCapturedFragment('2026-12-28'), '2026-12-28');
  assert.equal(translateCapturedFragment('pendiente'), 'pending');
  assert.equal(translateCapturedFragment('estimación de mercado'), 'market estimate');
  assert.equal(
    translateCapturedFragment('$18.50 / MT tienen alto riesgo de rechazo.'),
    '$18.50 / MT carry high rejection risk.'
  );
});

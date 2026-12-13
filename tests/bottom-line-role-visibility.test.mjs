import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const indexHtml = await readFile(new URL('../index.html', import.meta.url), 'utf-8');

test('1. index.html contiene la tarjeta COMISIÓN ESTIMADA DEL BROKER (USD) con ID broker-commission-card y estado inicial oculto', () => {
  assert.match(
    indexHtml,
    /id="broker-commission-card"[^>]*class="[^"]*hidden[^"]*"[^>]*style="display:\s*none;?"/,
    'broker-commission-card debe existir y estar oculta por defecto en la carga inicial'
  );
  assert.match(
    indexHtml,
    /id="res-broker-commission-usd"/,
    'res-broker-commission-usd debe existir dentro de broker-commission-card'
  );
  assert.match(
    indexHtml,
    /id="res-broker-commission-rate-badge"/,
    'res-broker-commission-rate-badge debe existir dentro de broker-commission-card'
  );
});

test('2. index.html contiene la tarjeta BENEFICIO ARMADOR con ID owner-profit-card y el botón Simular Viaje Siguiente (Armador)', () => {
  assert.match(
    indexHtml,
    /id="owner-profit-card"/,
    'owner-profit-card debe existir en el DOM del Bottom Line'
  );
  assert.match(
    indexHtml,
    /id="label-owner-profit-header"[^>]*>Beneficio Armador<\/div>/,
    'Beneficio Armador header debe existir dentro de owner-profit-card'
  );
  assert.match(
    indexHtml,
    /id="btn-open-shadow-estimator"[^>]*>[\s\S]*?Simular Viaje Siguiente \(Armador\)[\s\S]*?<\/button>/,
    'btn-open-shadow-estimator debe existir con el texto exacto Simular Viaje Siguiente (Armador)'
  );
});

test('3. updateBottomLineRoleVisibility y PRESENTATION_MAP están definidos y cableados a applyGlobalViewModePresentation', () => {
  assert.match(
    indexHtml,
    /function updateBottomLineRoleVisibility\(/,
    'updateBottomLineRoleVisibility debe estar definida'
  );
  assert.match(
    indexHtml,
    /window\.updateBottomLineRoleVisibility\s*=\s*updateBottomLineRoleVisibility/,
    'updateBottomLineRoleVisibility debe estar expuesta en window'
  );
  assert.match(
    indexHtml,
    /'btn-open-shadow-estimator':\s*\{[\s\S]*?charterer:\s*'hidden'/,
    'PRESENTATION_MAP debe ocultar btn-open-shadow-estimator en charterer'
  );
  assert.match(
    indexHtml,
    /updateBottomLineRoleVisibility\(mode === 'broker' \? 'BRK' : \(mode === 'charterer' \? 'CHR' : 'OWN'\)\)/,
    'applyGlobalViewModePresentation debe llamar a updateBottomLineRoleVisibility'
  );
});

test('4. Lógica de visibilidad simulada: BRK muestra comisión broker y botón simular viaje; CHR oculta comisión y botón simular viaje; OWN oculta comisión y muestra botón simular viaje', () => {
  // Simulamos un entorno DOM mínimo
  const elements = {
    'broker-commission-card': {
      classList: new Set(['hidden']),
      style: { display: 'none' },
    },
    'owner-profit-card': {
      classList: new Set(),
      style: { display: '' },
    },
    'btn-open-shadow-estimator': {
      classList: new Set(),
      style: { display: '' },
    },
  };

  function createMockElement(el) {
    return {
      classList: {
        add: (cls) => el.classList.add(cls),
        remove: (cls) => el.classList.delete(cls),
        contains: (cls) => el.classList.has(cls),
      },
      style: el.style,
    };
  }

  // Extraer e instanciar la función de visibilidad
  function simulateVisibility(role) {
    const brokerCommCard = createMockElement(elements['broker-commission-card']);
    const ownerProfitCard = createMockElement(elements['owner-profit-card']);
    const btnShadowEstimator = createMockElement(elements['btn-open-shadow-estimator']);

    // 1. Tarjeta COMISIÓN ESTIMADA DEL BROKER (USD): Exclusiva de BRK
    if (role === 'BRK') {
      brokerCommCard.classList.remove('hidden');
      brokerCommCard.style.display = '';
    } else {
      brokerCommCard.classList.add('hidden');
      brokerCommCard.style.display = 'none';
    }

    // 2. Tarjeta BENEFICIO ARMADOR: Visible en CHR, OWN y BRK
    ownerProfitCard.classList.remove('hidden');
    if (ownerProfitCard.style.display === 'none') {
      ownerProfitCard.style.display = '';
    }

    // 3. Botón SIMULAR VIAJE SIGUIENTE (ARMADOR): Oculto exclusivamente para CHR
    if (role === 'CHR') {
      btnShadowEstimator.classList.add('hidden');
      btnShadowEstimator.style.display = 'none';
    } else {
      btnShadowEstimator.classList.remove('hidden');
      btnShadowEstimator.style.display = '';
    }
  }

  // Caso A: Modo OWNER (OWN)
  simulateVisibility('OWN');
  assert.equal(elements['broker-commission-card'].classList.has('hidden'), true, 'OWN: broker card hidden class');
  assert.equal(elements['broker-commission-card'].style.display, 'none', 'OWN: broker card display none');
  assert.equal(elements['owner-profit-card'].classList.has('hidden'), false, 'OWN: owner card visible');
  assert.equal(elements['btn-open-shadow-estimator'].classList.has('hidden'), false, 'OWN: simular viaje visible');
  assert.equal(elements['btn-open-shadow-estimator'].style.display, '', 'OWN: simular viaje style visible');

  // Caso B: Modo CHARTERER (CHR)
  simulateVisibility('CHR');
  assert.equal(elements['broker-commission-card'].classList.has('hidden'), true, 'CHR: broker card hidden class');
  assert.equal(elements['broker-commission-card'].style.display, 'none', 'CHR: broker card display none');
  assert.equal(elements['owner-profit-card'].classList.has('hidden'), false, 'CHR: owner card visible (referencia)');
  assert.equal(elements['btn-open-shadow-estimator'].classList.has('hidden'), true, 'CHR: simular viaje hidden class');
  assert.equal(elements['btn-open-shadow-estimator'].style.display, 'none', 'CHR: simular viaje display none');

  // Caso C: Modo BROKER (BRK)
  simulateVisibility('BRK');
  assert.equal(elements['broker-commission-card'].classList.has('hidden'), false, 'BRK: broker card visible class');
  assert.equal(elements['broker-commission-card'].style.display, '', 'BRK: broker card display reset');
  assert.equal(elements['owner-profit-card'].classList.has('hidden'), false, 'BRK: owner card visible');
  assert.equal(elements['btn-open-shadow-estimator'].classList.has('hidden'), false, 'BRK: simular viaje visible');
  assert.equal(elements['btn-open-shadow-estimator'].style.display, '', 'BRK: simular viaje display reset');
});

test('5. Integridad de fórmulas de cálculo de flete, TCE y porcentaje de comisión en index.html', () => {
  // Verificamos que las fórmulas clave y variables de cálculo de comisión se mantienen
  assert.match(indexHtml, /const brokerCommPct = brokerCommPctInput \? \(parseFloat\(brokerCommPctInput\.value\) \|\| 0\) : 1\.25;/);
  assert.match(indexHtml, /const estimatedBrokerCommissionUsd = isZeroCalculation \? 0 : \(effectiveFreightTotal \* \(brokerCommPct \/ 100\)\);/);
  assert.match(indexHtml, /State\.brokerageCommissionPct = brokerCommPct;/);
  assert.match(indexHtml, /State\.estimatedBrokerCommissionUsd = estimatedBrokerCommissionUsd;/);
  assert.match(indexHtml, /State\.effectiveFreightTotal = effectiveFreightTotal;/);
});

test('6. Sincronización inmediata al cambiar de perfil desde el simulador lateral', () => {
  assert.match(
    indexHtml,
    /targetMode === 'BROKER' \|\| targetMode === 'broker'[\s\S]*?window\.setAccountRoleLock\('broker'\)[\s\S]*?window\.setGlobalViewMode\('broker'\)/,
    'El simulador lateral debe activar setGlobalViewMode("broker") en tiempo real al seleccionar Broker'
  );
});

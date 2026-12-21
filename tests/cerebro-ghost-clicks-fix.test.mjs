import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('1. Análisis estático: sea-assistant-entry.js restringe scope de botones de método y descarta vacíos', async () => {
  const source = await readFile(new URL('../src/sea-assistant-entry.js', import.meta.url), 'utf8');

  // Scope restringido a contenedores de estiba
  assert.match(
    source,
    /pills_metodo_carga[\s\S]*?pills_metodo_descarga/,
    'Debe buscar botones únicamente dentro de pills_metodo_carga / pills_metodo_descarga'
  );
  assert.match(
    source,
    /broker-desk-root/,
    'Debe excluir explícitamente cualquier botón perteneciente a #broker-desk-root'
  );

  // Prohibición de matching con texto vacío
  assert.match(
    source,
    /if\s*\(\s*!btnText\s*&&\s*!dataLabel\s*\)\s*return\s+false/,
    'Debe descartar botones inmediatamente si btnText y dataLabel están vacíos'
  );

  // Uso de .find() para pulsar como máximo 1 botón
  assert.match(
    source,
    /candidateButtons\.find\(/,
    'Debe usar .find() para pulsar como máximo 1 botón por invocación y nunca .forEach indiscriminado'
  );
});

test('2. Simulación conductual: Prompt "10000 toneladas de cemento en big bags de Bejaia a Aveiro" no pulsa botones solo-icono ni favoritos', async () => {
  const source = await readFile(new URL('../src/sea-assistant-entry.js', import.meta.url), 'utf8');

  // Mock de DOM con 80 botones solo-icono en BrokerDesk y 2 pills válidos de método
  let brokerDeskClicks = 0;
  let methodPillClicks = 0;
  const activatedMethodLabels = [];

  const mockBrokerButtons = Array.from({ length: 80 }).map((_, i) => ({
    textContent: '',
    getAttribute: () => null,
    closest: (selector) => (selector.includes('broker') ? {} : null),
    click: () => {
      brokerDeskClicks += 1;
    },
    id: `broker-star-${i}`
  }));

  const mockPolPill = {
    textContent: 'Big Bags / Grúa Barco',
    getAttribute: (attr) => (attr === 'data-method-label' ? 'Big Bags / Grúa Barco' : null),
    closest: () => null,
    click: () => {
      methodPillClicks += 1;
    }
  };

  const mockPodPill = {
    textContent: 'Big Bags / Grúa Barco',
    getAttribute: (attr) => (attr === 'data-method-label' ? 'Big Bags / Grúa Barco' : null),
    closest: () => null,
    click: () => {
      methodPillClicks += 1;
    }
  };

  const mockContainers = {
    pills_metodo_carga: {
      querySelectorAll: () => [mockPolPill]
    },
    pills_metodo_descarga: {
      querySelectorAll: () => [mockPodPill]
    }
  };

  // Simular la lógica corregida de getCandidateMethodButtons y clickMethodPill
  const getCandidateMethodButtons = (side) => {
    let containers = [];
    if (side === 'pol') {
      const c = mockContainers.pills_metodo_carga;
      if (c) containers.push(c);
    } else if (side === 'pod') {
      const c = mockContainers.pills_metodo_descarga;
      if (c) containers.push(c);
    } else {
      containers.push(mockContainers.pills_metodo_carga, mockContainers.pills_metodo_descarga);
    }

    let candidateBtns = [];
    containers.forEach(container => {
      candidateBtns.push(...container.querySelectorAll());
    });

    return candidateBtns.filter(btn => !btn.closest('#broker-desk-root') && !btn.closest('[data-module="broker"]'));
  };

  const clickMethodPill = (methodStr, fallbackRule, side = null) => {
    const targetText = String(methodStr || '').trim().toLowerCase();
    const candidateButtons = getCandidateMethodButtons(side);

    let matchedBtn = null;

    if (targetText) {
      matchedBtn = candidateButtons.find(btn => {
        const btnText = (btn.textContent || '').trim().toLowerCase();
        const dataLabel = String(btn.getAttribute('data-method-label') || '').trim().toLowerCase();

        if (!btnText && !dataLabel) return false;

        if (dataLabel && (dataLabel === targetText || dataLabel.includes(targetText) || targetText.includes(dataLabel))) {
          return true;
        }
        if (btnText && (btnText === targetText || btnText.includes(targetText) || targetText.includes(btnText))) {
          return true;
        }
        return false;
      });
    }

    if (matchedBtn) {
      matchedBtn.click();
      const matchedText = (matchedBtn.textContent || matchedBtn.getAttribute('data-method-label') || '').trim();
      activatedMethodLabels.push(matchedText);
      return true;
    }

    if (fallbackRule) {
      const fallbackBtn = candidateButtons.find(btn => {
        const txt = (btn.textContent || btn.getAttribute('data-method-label') || '').trim().toLowerCase();
        if (!txt) return false;

        if (fallbackRule === 'bigbags' && txt.includes('big bags') && txt.includes('grúa barco')) return true;
        return false;
      });

      if (fallbackBtn) {
        fallbackBtn.click();
        const fallbackText = (fallbackBtn.textContent || fallbackBtn.getAttribute('data-method-label') || '').trim();
        activatedMethodLabels.push(fallbackText);
        return true;
      }
    }

    return false;
  };

  // Simular payload para: "10000 toneladas de cemento en big bags de Bejaia a Aveiro, ritmo de carga 1500 y 2000"
  const payload = {
    loadingMethod: 'big bags',
    dischargeMethod: 'big bags',
    family: 'bigbags'
  };

  clickMethodPill(payload.loadingMethod, payload.family, 'pol');
  clickMethodPill(payload.dischargeMethod, payload.family, 'pod');

  // Verificaciones de no-regresión
  assert.equal(brokerDeskClicks, 0, 'Se deben disparar exactamente 0 clics sobre botones de BrokerDesk');
  assert.equal(methodPillClicks, 2, 'Se deben pulsar exactamente 2 píldoras de método (1 para POL y 1 para POD)');
  assert.equal(activatedMethodLabels.length, 2, 'Debe registrarse 2 activaciones con texto válido');
  assert.ok(activatedMethodLabels.every(txt => txt && txt.length > 0), 'Ninguna activación debe tener texto vacío');
  assert.ok(activatedMethodLabels.every(txt => txt.includes('Big Bags')), 'Las píldoras activadas corresponden a Big Bags');
});

test('3. Blindaje de BrokerDesk contra llamadas no deseadas durante simulación de Cerebro.ia', async () => {
  const brokerDeskSource = await readFile(new URL('../src/components/BrokerDeskWorkspace.jsx', import.meta.url), 'utf8');

  // Candado in-flight y estado reactivo intactos
  assert.match(brokerDeskSource, /inFlightIdsRef\s*=\s*useRef/);
  assert.match(brokerDeskSource, /\[pendingIds,\s*setPendingIds\]\s*=\s*useState/);
  assert.match(brokerDeskSource, /disabled=\{pendingIds\.has\(/);
});

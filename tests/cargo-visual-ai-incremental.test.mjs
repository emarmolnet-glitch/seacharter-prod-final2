import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const indexHtml = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const cargoVisualModuleJs = fs.readFileSync(new URL('../src/cargo-visual-module.mjs', import.meta.url), 'utf8');
const stowageH18Source = fs.readFileSync(new URL('../stowage-h18-module.js', import.meta.url), 'utf8');
const vessel3dSource = fs.readFileSync(new URL('../vessel-3d-viewer.js', import.meta.url), 'utf8');
const voyageCostEngineSource = fs.readFileSync(new URL('../voyage-cost-engine.js', import.meta.url), 'utf8');
const executiveReportModalSource = fs.readFileSync(new URL('../src/components/VoyageExecutiveReportModal.jsx', import.meta.url), 'utf8');
const seaAssistantEntrySource = fs.readFileSync(new URL('../src/sea-assistant-entry.js', import.meta.url), 'utf8');

import '../voyage-cost-engine.js';

import {
    resolveGearMethodLabel,
    getAllowedMethodLabels,
    setFieldAmberHighlight,
    highlightUnconfirmedFields,
    clearAllAmberHighlights,
    updateCraneSwlWarning,
    updateCargoVisualSidebarCard,
    confirmVisualCargoDetection,
    hydrateSection2FromCargoVisual,
    openCargoVisualLightbox,
    closeCargoVisualLightbox,
    syncH18FromAutoFill,
    formatPhotoContext,
    PHOTO_CONTEXT_LABELS,
    userManualOverrides
} from '../src/cargo-visual-module.mjs';

test('1. index.html contains CARGA VISUAL · IA card in sidebar, craneSwlWarning in Section 2, and module script', () => {
    // Tarjeta en sidebar (oculta por defecto sin detección)
    assert.match(indexHtml, /id="cargo-visual-sidebar-card"[^>]*hidden/);
    assert.match(indexHtml, /CARGA VISUAL · IA/);
    assert.match(indexHtml, /id="btn-confirm-visual-cargo"/);
    assert.match(indexHtml, /Confirmar y memorizar/);
    assert.match(indexHtml, /id="visual-cargo-confidence-badge"/);

    // craneSwlWarning debajo de SWL Grúa en Sección 2
    assert.match(indexHtml, /id="craneSwlWarning"/);
    assert.match(indexHtml, /id="craneSwlWarning-pod"/);

    // Preset marmol en H18
    assert.match(indexHtml, /Bloques de Mármol \/ Piedra \(3\.00×2\.00×1\.80 m - 25\.00 MT\)/);

    // Script cargado
    assert.match(indexHtml, /src="\.\/src\/cargo-visual-module\.js"/);

    // Estilos de resalte ámbar suave
    assert.match(indexHtml, /\.visual-cargo-amber-highlight/);
});

test('2. resolveGearMethodLabel accurately maps gearSelection to corresponding equipment pills', () => {
    const allowedBreakbulk = ['Hierro/Acero - Grúa Barco', 'Hierro/Acero - Grúa Portuaria'];
    const allowedUnitized = [
        'Big Bags - Grúa Barco',
        'Big Bags - Grúa Portuaria',
        'Paletizado - Grúa Barco',
        'Paletizado - Grúa Portuaria'
    ];
    const allowedMinerals = [
        'Cuchara (Grab) - Grúa Barco',
        'Cuchara (Grab) - Grúa Portuaria',
        'Cinta Transportadora'
    ];

    // Grúa Barco (Ship crane)
    assert.equal(resolveGearMethodLabel('Grúa Barco', allowedBreakbulk), 'Hierro/Acero - Grúa Barco');
    assert.equal(resolveGearMethodLabel('geared', allowedBreakbulk), 'Hierro/Acero - Grúa Barco');
    assert.equal(resolveGearMethodLabel('ship_crane', allowedUnitized), 'Big Bags - Grúa Barco');
    assert.equal(resolveGearMethodLabel('Grúa Barco', allowedMinerals), 'Cuchara (Grab) - Grúa Barco');

    // Grúa Portuaria (Port crane)
    assert.equal(resolveGearMethodLabel('Grúa Portuaria', allowedBreakbulk), 'Hierro/Acero - Grúa Portuaria');
    assert.equal(resolveGearMethodLabel('gearless', allowedBreakbulk), 'Hierro/Acero - Grúa Portuaria');
    assert.equal(resolveGearMethodLabel('port_crane', allowedMinerals), 'Cuchara (Grab) - Grúa Portuaria');

    // Coincidencia exacta de etiqueta completa
    assert.equal(resolveGearMethodLabel('Paletizado - Grúa Portuaria', allowedUnitized), 'Paletizado - Grúa Portuaria');
});

test('3. Auto-selección de grúa, SWL y dimensiones en Sección 2 con compatibilidad de claves cerebro-ia', () => {
    // Mock minimal DOM
    const elements = {};
    const createElement = (id, initialValue = '0') => {
        elements[id] = {
            id,
            value: initialValue,
            classList: {
                classes: new Set(),
                add(c) { this.classes.add(c); },
                remove(c) { this.classes.delete(c); },
                contains(c) { return this.classes.has(c); }
            },
            attributes: {},
            setAttribute(k, v) { this.attributes[k] = v; },
            removeAttribute(k) { delete this.attributes[k]; },
            querySelectorAll(sel) { return []; },
            style: {},
            parentNode: {
                appendChild(child) { elements[child.id] = child; }
            }
        };
        return elements[id];
    };

    createElement('cargo-type', '');
    createElement('cargo-product', '');
    createElement('project-unit-weight', '25');
    createElement('project-length', '0');
    createElement('project-width', '0');
    createElement('project-height', '0');
    createElement('gruas-swl-pol', '20'); // Current SWL is 20
    createElement('gruas-tara-pol', '5');  // Tara is 5 => min required = 30
    createElement('gruas-swl-pod', '20');
    createElement('gruas-tara-pod', '5');
    createElement('pills_metodo_carga');
    createElement('pills_metodo_descarga');
    createElement('metodo_carga');
    createElement('metodo_descarga_pod');
    createElement('cargo-visual-sidebar-card');
    createElement('visual-cargo-confidence-badge');
    createElement('visual-cargo-detected-info');
    createElement('visual-cargo-gear-info');
    createElement('btn-confirm-visual-cargo');
    createElement('visual-cargo-compact-dot');

    globalThis.document = {
        body: {
            appendChild(el) { elements[el.id] = el; }
        },
        getElementById(id) { return elements[id] || null; },
        createElement(tag) {
            return createElement(`mock-${Math.random()}`);
        }
    };

    const selectedMethods = {};
    globalThis.window = {
        State: {},
        equipmentMatrix: {
            'Carga de Proyecto (Breakbulk)': ['Hierro/Acero - Grúa Barco', 'Hierro/Acero - Grúa Portuaria']
        },
        selectMethodPill(side, label) {
            selectedMethods[side] = label;
        },
        renderMethodPills() {},
        updateCargoOperationDraft(id, val) {},
        calcularRitmoGrua(side) {}
    };

    // Reset overrides
    userManualOverrides.method_pol = false;
    userManualOverrides.method_pod = false;
    userManualOverrides.category = false;
    userManualOverrides.product = false;
    userManualOverrides.length = false;
    userManualOverrides.width = false;
    userManualOverrides.height = false;
    userManualOverrides.swl_pol = false;
    userManualOverrides.swl_pod = false;

    // Ejecutar hidratación con claves oficiales de cerebro-ia.js:
    // cargoCategory, specificProduct, dimensionsM (length, width, height)
    hydrateSection2FromCargoVisual({
        cargoCategory: 'Carga de Proyecto (Breakbulk)',
        specificProduct: 'Bloques de Mármol / Piedra (3.00×2.00×1.80 m - 25.00 MT)',
        dimensionsM: { length: 3.0, width: 2.0, height: 1.8 },
        gearSelection: 'Grúa Barco',
        recommendedMinCraneSwlMT: 45,
        unitWeightMT: 25,
        confidence: 'HIGH',
        needsUserConfirmation: false
    });

    // Validar categoría y producto con claves cerebro-ia
    assert.equal(elements['cargo-type'].value, 'Carga de Proyecto (Breakbulk)');
    assert.equal(elements['cargo-product'].value, 'Bloques de Mármol / Piedra (3.00×2.00×1.80 m - 25.00 MT)');

    // Validar dimensiones en ProjectCargoEngine
    assert.equal(elements['project-length'].value, '3');
    assert.equal(elements['project-width'].value, '2');
    assert.equal(elements['project-height'].value, '1.8');

    // Validar selección automática de método de carga y descarga
    assert.equal(selectedMethods.pol, 'Hierro/Acero - Grúa Barco');
    assert.equal(selectedMethods.pod, 'Hierro/Acero - Grúa Barco');

    // Validar actualización de SWL Grúa (de 20 a 45 MT)
    assert.equal(elements['gruas-swl-pol'].value, '45');
    assert.equal(elements['gruas-swl-pod'].value, '45');

    // Validar compact dot mantiene clases absolute -top-0.5 -right-0.5
    const dot = elements['visual-cargo-compact-dot'];
    assert.match(dot.className, /absolute -top-0\.5 -right-0\.5/);

    // Validar presencia de craneSwlWarning
    const warningPol = elements['craneSwlWarning'];
    assert.ok(warningPol, 'craneSwlWarning element exists');
    assert.match(warningPol.innerHTML, /SWL recomendado: 45 MT/);
});

test('4. Respetar overrides manuales de usuario en SWL, métodos y dimensiones', () => {
    const selectedMethods = {};
    globalThis.window.selectMethodPill = (side, label) => {
        selectedMethods[side] = label;
    };

    // Simular que el usuario modificó manualmente POL y SWL POL
    userManualOverrides.method_pol = true;
    userManualOverrides.method_pod = false;
    userManualOverrides.swl_pol = true;
    userManualOverrides.swl_pod = false;
    userManualOverrides.length = true;

    selectedMethods.pol = 'Custom POL Method';
    selectedMethods.pod = null;
    globalThis.document.getElementById('gruas-swl-pol').value = '18';
    globalThis.document.getElementById('gruas-swl-pod').value = '20';
    globalThis.document.getElementById('project-length').value = '9.99';

    hydrateSection2FromCargoVisual({
        category: 'Carga de Proyecto (Breakbulk)',
        gearSelection: 'Grúa Barco',
        dimensionsM: { length: 4.5, width: 2.2, height: 1.9 },
        recommendedMinCraneSwlMT: 50,
        unitWeightMT: 25,
        confidence: 'HIGH',
        needsUserConfirmation: false
    });

    // POL se mantuvo intacto con la elección manual del usuario
    assert.equal(selectedMethods.pol, 'Custom POL Method');
    assert.equal(globalThis.document.getElementById('gruas-swl-pol').value, '18');
    assert.equal(globalThis.document.getElementById('project-length').value, '9.99');

    // POD sí se actualizó porque el usuario no lo había tocado
    assert.equal(selectedMethods.pod, 'Hierro/Acero - Grúa Barco');
    assert.equal(globalThis.document.getElementById('gruas-swl-pod').value, '50');
});

test('5. Si llega analysis.craneSwlWarning desde DataBridge, mostrar ese texto directamente', () => {
    hydrateSection2FromCargoVisual({
        category: 'Carga de Proyecto (Breakbulk)',
        craneSwlWarning: 'Aviso crítico DataBridge: Capacidad de pluma limitada en muelle norte',
        confidence: 'HIGH',
        needsUserConfirmation: false
    });

    const warningEl = globalThis.document.getElementById('craneSwlWarning');
    assert.ok(warningEl);
    assert.match(warningEl.innerHTML, /Aviso crítico DataBridge: Capacidad de pluma limitada en muelle norte/);
});

test('6. Semáforo de confirmación y botón "Confirmar y memorizar" con persistencia DataBridge', async () => {
    const badge = globalThis.document.getElementById('visual-cargo-confidence-badge');
    const confirmBtn = globalThis.document.getElementById('btn-confirm-visual-cargo');
    const catEl = globalThis.document.getElementById('cargo-type');

    hydrateSection2FromCargoVisual({
        category: 'Carga de Proyecto (Breakbulk)',
        product: 'Bloques de Mármol',
        confidence: 'MEDIUM',
        needsUserConfirmation: true,
        photoContext: 'WAREHOUSE_FACTORY_QUARRY',
        ocrDetectedMarkings: 'BLOCK-MR-2026',
        imageSha256: 'sha256-abc123def456',
        visualArchetype3D: 'marble',
        requiresDunnage: true,
        requiresLashing: true
    });

    // Indicador ámbar
    assert.match(badge.innerHTML, /MEDIUM/);
    assert.ok(catEl.classList.contains('visual-cargo-amber-highlight'));

    // Botón con texto "Confirmar y memorizar"
    assert.match(confirmBtn.innerHTML, /Confirmar y memorizar/);

    // Mock fetch para verificar confirmCargoVisualMemory
    let memoryRequestSent = false;
    let sentPayload = null;
    let requestedUrl = null;
    globalThis.DATABRIDGE_URL = 'https://custom-databridge.internal';

    globalThis.fetch = async (url, opts) => {
        requestedUrl = url;
        memoryRequestSent = true;
        sentPayload = JSON.parse(opts.body);
        return { ok: true, json: async () => ({ success: true }) };
    };

    // Ejecutar confirmación en 1 clic
    await confirmVisualCargoDetection();

    // Resalte limpiado
    assert.equal(catEl.classList.contains('visual-cargo-amber-highlight'), false);
    // Botón cambiado a "✓ Memorizado en Core"
    assert.match(confirmBtn.innerHTML, /Memorizado en Core/);
    assert.ok(memoryRequestSent, 'confirmCargoVisualMemory request sent to DataBridge');
    assert.equal(sentPayload.action, 'confirmCargoVisualMemory');
    assert.equal(sentPayload.image_sha256, 'sha256-abc123def456');
    assert.equal(sentPayload.visualArchetype3D, 'marble');
    assert.equal(sentPayload.requiresDunnage, true);
    assert.equal(sentPayload.requiresLashing, true);
    assert.ok(requestedUrl.includes('cerebro-ia'));
});

test('7. formatPhotoContext mapea correctamente contextos a español', () => {
    assert.equal(formatPhotoContext('WAREHOUSE_FACTORY_QUARRY'), 'Fábrica / cantera / almacén');
    assert.equal(formatPhotoContext('VESSEL_OR_PORT_OPS'), 'Operativa / bodega');
    assert.equal(formatPhotoContext('TRUCK_OR_TRANSIT'), 'Camión / tránsito');
    assert.equal(formatPhotoContext('CATALOG_OR_STUDIO'), 'Catálogo');
});

test('8. H18 Preset y Visor 3D V2 contienen mejoras de proporción, dunnage, lashing e HUD', () => {
    // Preset marmol en stowage-h18-module.js
    assert.match(stowageH18Source, /name:\s*'Bloques de Mármol \/ Piedra \(3\.00×2\.00×1\.80 m - 25\.00 MT\)'/);

    // Visor 3D: texturas de mármol de alto contraste y compatibilidad includes con cerebro-ia
    assert.match(vessel3dSource, /visualArchetype3D/);
    assert.match(vessel3dSource, /archetype\.includes\('marble'\)/);
    assert.match(vessel3dSource, /archetype\.includes\('steel'\)/);
    assert.match(vessel3dSource, /archetype\.includes\('crate'\)/);
    assert.match(vessel3dSource, /isMarble/);
    assert.match(vessel3dSource, /0xf1f5f9/);

    // Visor 3D: dunnage y lashing
    assert.match(vessel3dSource, /dunnageBeamsGroup/);
    assert.match(vessel3dSource, /lashingGroup/);

    // Visor 3D: HUD técnico plegable
    assert.match(vessel3dSource, /renderTechnicalHud/);
    assert.match(vessel3dSource, /HUD Técnico · Estiba 3D/);
    assert.match(vessel3dSource, /Presión Tank Top/);
});

test('9. Tema claro y alta legibilidad en Lightbox y HUD 3D', () => {
    // Lightbox: velo bg-slate-200/90, bottom-16, z-40, paneles blancos y texto slate-900
    assert.match(cargoVisualModuleJs, /bg-slate-200\/90/);
    assert.match(cargoVisualModuleJs, /bottom-16\s+z-40/);
    assert.match(cargoVisualModuleJs, /bg-white/);
    assert.match(cargoVisualModuleJs, /text-slate-900/);
    assert.match(cargoVisualModuleJs, /border-slate-300/);

    // HUD 3D: tarjeta clara bg-white/95 text-slate-900 border border-slate-300 shadow-lg
    assert.match(vessel3dSource, /bg-white\/95\s+text-slate-900\s+border\s+border-slate-300\s+shadow-lg/);
    assert.match(vessel3dSource, /text-slate-600/);
    assert.match(vessel3dSource, /text-slate-900\s+font-bold/);
});

test('10. Canal automático (Suez / Panamá) sin rebote a Ninguno y desglose en costes y resumen', () => {
    // Selector por defecto Auto en index.html
    assert.match(indexHtml, /<option value="Auto" selected>Auto<\/option>/);
    assert.match(indexHtml, /id="res-cost-canal"/);
    assert.match(indexHtml, /label-canal-cost-basis/);

    // Resolución de Suez y Panamá en voyage-cost-engine.js
    assert.match(voyageCostEngineSource, /function detectEffectiveCanal/);
    assert.match(voyageCostEngineSource, /return 'Panamá'/);
    assert.match(voyageCostEngineSource, /return 'Suez'/);

    // Evitar que recálculos sobrescriban a Ninguno si no hubo selección manual del usuario
    assert.match(voyageCostEngineSource, /if \(select\.dataset\.manualUserChoice !== 'true'\)/);
    assert.match(voyageCostEngineSource, /select\.value = 'Auto'/);

    // Verificación de descarte de falsos positivos por subcadenas (códigos ISO de 2 letras)
    const detectCanal = globalThis.SeaCharterVoyageCostEngine?.detectEffectiveCanal;
    assert.ok(typeof detectCanal === 'function', 'detectEffectiveCanal is available');

    // 1. Chennai (IN) -> Bejaia (DZ) => Suez
    assert.equal(detectCanal({ pol: 'Chennai (IN)', pod: 'Bejaia (DZ)' }), 'Suez');

    // 2. Rutas que antes daban falsos positivos por TW, IR, SA, BE, GULF genérico y 'de' en minúsculas
    assert.equal(detectCanal({ pol: 'Antwerp', pod: 'Rotterdam' }), 'Ninguno');
    assert.equal(detectCanal({ pol: 'Buenos Aires', pod: 'Barcelona' }), 'Ninguno');
    assert.equal(detectCanal({ pol: 'Santos', pod: 'Rotterdam' }), 'Ninguno');
    assert.equal(detectCanal({ pol: 'Jebel Ali', pod: 'Singapore' }), 'Ninguno');
    assert.equal(detectCanal({ pol: 'Persian Gulf', pod: 'Singapore' }), 'Ninguno');
    assert.equal(detectCanal({ pol: 'Puerto de Callao', pod: 'Valparaiso' }), 'Ninguno');
});

test('11. gearSelection === "SHORE_CRANE" activa Grúa Portuaria y actualiza SWL a 30 MT evitando quedar en 15 MT', () => {
    const selectedMethods = {};
    globalThis.window.selectMethodPill = (side, label) => {
        selectedMethods[side] = label;
    };

    // SWL inicial de buque en 15 MT (ej. grúas estándar de coaster)
    const swlPolEl = globalThis.document.getElementById('gruas-swl-pol');
    const swlPodEl = globalThis.document.getElementById('gruas-swl-pod');
    swlPolEl.value = '15';
    swlPodEl.value = '15';

    userManualOverrides.method_pol = false;
    userManualOverrides.method_pod = false;
    userManualOverrides.swl_pol = false;
    userManualOverrides.swl_pod = false;

    hydrateSection2FromCargoVisual({
        category: 'Carga de Proyecto (Breakbulk)',
        product: 'Bloques de Mármol',
        gearSelection: 'SHORE_CRANE',
        recommendedMinCraneSwlMT: 30,
        unitWeightMT: 25,
        confidence: 'HIGH',
        needsUserConfirmation: false
    });

    // Activa Grúa Portuaria en POL y POD
    assert.equal(selectedMethods.pol, 'Hierro/Acero - Grúa Portuaria');
    assert.equal(selectedMethods.pod, 'Hierro/Acero - Grúa Portuaria');

    // SWL se actualiza a 30 MT (evita quedar en 15 MT)
    assert.equal(swlPolEl.value, '30');
    assert.equal(swlPodEl.value, '30');
});

test('13. Aviso de grúa portuaria obligatoria desactiva Grúa Barco, activa Grúa Portuaria y dispara recálculo de ritmo y días', () => {
    let ritmoCalculadoPol = false;
    let ritmoCalculadoPod = false;
    let diasRecalculados = false;
    let stateUpdatedMethodPol = null;
    let stateUpdatedMethodPod = null;

    // Crear botones mock en pills container
    const createPillButton = (label, active = false) => ({
        attributes: {
            'data-method-label': label,
            'data-active': active ? 'true' : 'false',
            'aria-pressed': active ? 'true' : 'false'
        },
        classList: {
            classes: new Set(active ? ['method-pill-active'] : []),
            add(c) { this.classes.add(c); },
            remove(c) { this.classes.delete(c); },
            contains(c) { return this.classes.has(c); }
        },
        getAttribute(k) { return this.attributes[k] || null; },
        setAttribute(k, v) { this.attributes[k] = v; }
    });

    const polButtons = [
        createPillButton('Hierro/Acero - Grúa Barco', true),
        createPillButton('Hierro/Acero - Grúa Portuaria', false)
    ];
    const podButtons = [
        createPillButton('Hierro/Acero - Grúa Barco', true),
        createPillButton('Hierro/Acero - Grúa Portuaria', false)
    ];

    const polContainer = globalThis.document.getElementById('pills_metodo_carga');
    polContainer.querySelectorAll = (sel) => polButtons;
    const podContainer = globalThis.document.getElementById('pills_metodo_descarga');
    podContainer.querySelectorAll = (sel) => podButtons;

    const selectPol = globalThis.document.getElementById('metodo_carga');
    const selectPod = globalThis.document.getElementById('metodo_descarga_pod');
    selectPol.options = [];
    selectPod.options = [];

    globalThis.window.selectMethodPill = (side, label) => {};
    globalThis.window.calcularRitmoGrua = (side) => {
        if (side === 'pol') ritmoCalculadoPol = true;
        if (side === 'pod') ritmoCalculadoPod = true;
    };
    globalThis.window.recalcularDiasPuerto = () => {
        diasRecalculados = true;
    };
    globalThis.window.updateSection2LocalState = (key, val) => {
        if (key === 'metodo_carga') stateUpdatedMethodPol = val;
        if (key === 'metodo_descarga_pod') stateUpdatedMethodPod = val;
    };

    userManualOverrides.method_pol = false;
    userManualOverrides.method_pod = false;

    // Ejecutar con aviso de buque gearless / SWL insuficiente
    hydrateSection2FromCargoVisual({
        category: 'Carga de Proyecto (Breakbulk)',
        product: 'Bloques de Mármol',
        craneSwlWarning: 'Aviso crítico: Grúa portuaria obligatoria por buque gearless / SWL insuficiente',
        recommendedMinCraneSwlMT: 35,
        unitWeightMT: 25,
        confidence: 'HIGH',
        needsUserConfirmation: false
    });

    // 1. Botón Grúa Barco queda inactivo (data-active="false")
    assert.equal(polButtons[0].getAttribute('data-active'), 'false');
    assert.equal(polButtons[0].classList.contains('method-pill-active'), false);
    assert.equal(podButtons[0].getAttribute('data-active'), 'false');
    assert.equal(podButtons[0].classList.contains('method-pill-active'), false);

    // 2. Botón Grúa Portuaria queda activo (data-active="true")
    assert.equal(polButtons[1].getAttribute('data-active'), 'true');
    assert.equal(polButtons[1].classList.contains('method-pill-active'), true);
    assert.equal(podButtons[1].getAttribute('data-active'), 'true');
    assert.equal(podButtons[1].classList.contains('method-pill-active'), true);

    // 3. Selects y estado local actualizados a hierro_acero_portuaria
    assert.equal(selectPol.value, 'hierro_acero_portuaria');
    assert.equal(selectPod.value, 'hierro_acero_portuaria');
    assert.equal(stateUpdatedMethodPol, 'hierro_acero_portuaria');
    assert.equal(stateUpdatedMethodPod, 'hierro_acero_portuaria');

    // 4. Recálculo de ritmo y días disparado efectivamente
    assert.equal(ritmoCalculadoPol, true);
    assert.equal(ritmoCalculadoPod, true);
    assert.equal(diasRecalculados, true);
});

test('12. syncH18FromAutoFill actualiza #h18-input-name con la mercancía detectada, plantilla marmol y refresca', () => {
    let calculated = false;
    const mockH18Elements = {
        'h18-input-name': { value: 'Carga Homogénea' },
        'h18-input-length': { value: '1.0' },
        'h18-input-width': { value: '1.0' },
        'h18-input-height': { value: '1.0' },
        'h18-input-weight': { value: '1.0' },
        'h18-input-tiers': { value: '1' },
        'h18-input-broken': { value: '5' },
        'h18-input-target': { value: '25000' },
        'h18-template-select': { value: 'big_bags' }
    };

    const originalGetElementById = globalThis.document.getElementById;
    globalThis.document.getElementById = (id) => mockH18Elements[id] || originalGetElementById.call(globalThis.document, id);

    globalThis.window.stowageH18Manager = {
        switchSubTab(mode) {},
        calculateStowage() { calculated = true; }
    };

    syncH18FromAutoFill({
        length: 3.0,
        width: 2.0,
        height: 1.8,
        unitWeight: 25.0,
        tiers: 2
    }, {
        specificProduct: 'Bloques de Mármol',
        visualArchetype3D: 'marble'
    });

    // Nombre de mercancía actualizado a 'Bloques de Mármol' en vez de 'Carga Homogénea'
    assert.equal(mockH18Elements['h18-input-name'].value, 'Bloques de Mármol');
    // Dimensiones y peso actualizados
    assert.equal(mockH18Elements['h18-input-length'].value, 3.0);
    assert.equal(mockH18Elements['h18-input-width'].value, 2.0);
    assert.equal(mockH18Elements['h18-input-height'].value, 1.8);
    assert.equal(mockH18Elements['h18-input-weight'].value, 25.0);
    // Plantilla rápida seleccionada como marmol en vez de big_bags
    assert.equal(mockH18Elements['h18-template-select'].value, 'marmol');
    // Cálculo ejecutado de inmediato
    assert.equal(calculated, true);

    globalThis.document.getElementById = originalGetElementById;
});

test('14. Regla CSS :not(.hidden) en sidebar card y coherencia de Total Gastos y Peaje Canal en VoyageExecutiveReportModal', () => {
    // 1. index.html contiene :not(.hidden) para no forzar display de la tarjeta vacía al expandir sidebar
    assert.match(indexHtml, /#app-navigation-sidebar\.is-expanded #cargo-visual-sidebar-card:not\(\.hidden\)/);
    assert.match(indexHtml, /#app-navigation-sidebar\.is-compact #cargo-visual-sidebar-card:not\(\.hidden\)/);

    // 2. VoyageExecutiveReportModal.jsx desagrega rawCostPda cuando incluye canalTollUSD y asegura coherencia matemática
    assert.match(executiveReportModalSource, /rawCostPda/);
    assert.match(executiveReportModalSource, /costPda = \(canalTollUSD > 0 && rawCostPda >= canalTollUSD\)/);
    assert.match(executiveReportModalSource, /rawCostPda - canalTollUSD/);
    assert.match(executiveReportModalSource, /costBunkers \+ costOpex \+ costPda \+ canalTollUSD \+ costEts/);
});

test('15. Invariante física de consumos para buques genéricos (5,750, 10,000 y 30,000 DWT)', () => {
    const estimateCons = globalThis.SeaCharterVoyageCostEngine?.estimateFallbackConsumptionsByDwt;
    assert.ok(typeof estimateCons === 'function', 'estimateFallbackConsumptionsByDwt is available');

    // 1. Tramo 5,750 DWT (rango naval realista 7.0 - 8.5 T/D a ~10.5 nudos, nunca 3.4 T/D)
    const cons5750 = estimateCons(5750);
    assert.ok(cons5750.seaLaden >= 7.0 && cons5750.seaLaden <= 8.5, `seaLaden 5750 DWT (${cons5750.seaLaden}) debe estar entre 7.0 y 8.5 T/D`);
    assert.notEqual(cons5750.seaLaden, 3.4, 'seaLaden para 5750 DWT no debe ser 3.4 T/D');
    assert.ok(cons5750.seaBallast <= cons5750.seaLaden, 'seaBallast no puede ser mayor que seaLaden');
    assert.ok(cons5750.seaBallast >= cons5750.seaLaden * 0.84 && cons5750.seaBallast <= cons5750.seaLaden * 0.91, 'seaBallast debe ser ~85-90% de seaLaden');
    assert.ok(cons5750.port >= 1.0 && cons5750.port <= 1.5, `port 5750 DWT (${cons5750.port}) debe estar entre 1.0 y 1.5 T/D`);
    assert.ok(cons5750.anchorage >= 0.6 && cons5750.anchorage <= 0.8, `anchorage 5750 DWT (${cons5750.anchorage}) debe estar entre 0.6 y 0.8 T/D`);
    assert.ok(cons5750.anchorage <= cons5750.port, 'Nunca puede ser fondeo > puerto');

    // Invariante física en 5,750 DWT: consumo_mar >= consumo_lastre > consumo_puerto >= consumo_fondeo > 0
    assert.ok(
        cons5750.seaLaden >= cons5750.seaBallast &&
        cons5750.seaBallast > cons5750.port &&
        cons5750.port >= cons5750.anchorage &&
        cons5750.anchorage > 0,
        'Invariante física violada en 5,750 DWT'
    );

    // 2. Tramo 10,000 DWT
    const cons10k = estimateCons(10000);
    assert.ok(
        cons10k.seaLaden >= cons10k.seaBallast &&
        cons10k.seaBallast > cons10k.port &&
        cons10k.port >= cons10k.anchorage &&
        cons10k.anchorage > 0,
        'Invariante física violada en 10,000 DWT'
    );

    // 3. Tramo 30,000 DWT
    const cons30k = estimateCons(30000);
    assert.ok(
        cons30k.seaLaden >= cons30k.seaBallast &&
        cons30k.seaBallast > cons30k.port &&
        cons30k.port >= cons30k.anchorage &&
        cons30k.anchorage > 0,
        'Invariante física violada en 30,000 DWT'
    );
});

test('16. Persistencia de Grúa Portuaria: coherencia en index.html y ejecución pos-acción en sea-assistant-entry.js', () => {
    // 1. En index.html, METHOD_VALUE_BY_LABEL mapea Hierro/Acero - Grúa Portuaria exactamente a hierro_acero_portuaria
    assert.match(indexHtml, /hierro_acero_portuaria:\s*'Hierro\/Acero - Grúa Portuaria'/);
    assert.match(indexHtml, /<option value="hierro_acero_portuaria">Hierro\/Acero - Grúa Portuaria<\/option>/);

    // 2. En index.html, onCargoCategoryChange preserva Grúa Portuaria si Carga Visual IA la exige y no hay override
    assert.match(indexHtml, /function onCargoCategoryChange/);
    assert.match(indexHtml, /rawGear === 'SHORE_CRANE'/);
    assert.match(indexHtml, /portOption = allowedLabels\.find/);

    // 3. En sea-assistant-entry.js, applyCargoVisualAnalysis se invoca DESPUÉS de executeActionableAiAction(action)
    const actionIndex = seaAssistantEntrySource.indexOf('executeActionableAiAction(action)');
    const visualApplyIndex = seaAssistantEntrySource.indexOf('window.applyCargoVisualAnalysis(incomingVisualData');
    assert.ok(actionIndex > 0, 'executeActionableAiAction(action) exists');
    assert.ok(visualApplyIndex > 0, 'applyCargoVisualAnalysis exists');
    assert.ok(visualApplyIndex > actionIndex, 'applyCargoVisualAnalysis debe ejecutarse DESPUÉS de executeActionableAiAction(action)');
});

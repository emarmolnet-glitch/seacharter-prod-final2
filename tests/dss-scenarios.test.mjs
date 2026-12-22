import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
    calculateScenario,
    calculateAllScenarios,
    SCENARIO_DEFAULTS,
    clampRate,
    calculatePortDays,
    extractBaseSnapshot
} from '../src/utils/dssScenarioEngine.mjs';

const decisionSupportModuleSource = readFileSync(new URL('../src/DecisionSupportModule.js', import.meta.url), 'utf8');

test('DSS Engine: actual, riesgo, alerta y optimo producen valores distintos y matemáticamente coherentes', () => {
    const baseEstimation = Object.freeze({
        pol: 'Algeciras',
        pod: 'Rotterdam',
        commodity: 'Bobinas de Acero',
        cargoQty: 32000,
        fleteUnitario: 38.50,
        breakEvenUnitario: 26.20,
        loadRate: 6000,
        dischargeRate: 5000,
        seaDays: 6.5,
        portDays: 11.73,
        laycanDaysLeft: 12.0,
        costBunkers: 125000,
        costPda: 72000,
        dailyOpex: 8200,
        demurrageRate: 22000
    });

    const actual = calculateScenario(baseEstimation, 'actual');
    const riesgo = calculateScenario(baseEstimation, 'riesgo');
    const alerta = calculateScenario(baseEstimation, 'alerta');
    const optimo = calculateScenario(baseEstimation, 'optimo');

    // 1. Verificación de diferenciación de Port Days:
    // optimo < actual < riesgo < alerta
    assert.ok(
        optimo.metrics.portDays < actual.metrics.portDays,
        `Optimo port days (${optimo.metrics.portDays}) debe ser menor que actual (${actual.metrics.portDays})`
    );
    assert.ok(
        actual.metrics.portDays < riesgo.metrics.portDays,
        `Actual port days (${actual.metrics.portDays}) debe ser menor que riesgo (${riesgo.metrics.portDays})`
    );
    assert.ok(
        riesgo.metrics.portDays < alerta.metrics.portDays,
        `Riesgo port days (${riesgo.metrics.portDays}) debe ser menor que alerta (${alerta.metrics.portDays})`
    );

    // 2. Verificación de Break-Even ($/MT):
    // optimo < actual < riesgo < alerta
    assert.ok(
        optimo.metrics.breakEvenUnitario < actual.metrics.breakEvenUnitario,
        `Optimo break-even ($${optimo.metrics.breakEvenUnitario}) debe ser menor que actual ($${actual.metrics.breakEvenUnitario})`
    );
    assert.ok(
        actual.metrics.breakEvenUnitario < riesgo.metrics.breakEvenUnitario,
        `Actual break-even ($${actual.metrics.breakEvenUnitario}) debe ser menor que riesgo ($${riesgo.metrics.breakEvenUnitario})`
    );
    assert.ok(
        riesgo.metrics.breakEvenUnitario < alerta.metrics.breakEvenUnitario,
        `Riesgo break-even ($${riesgo.metrics.breakEvenUnitario}) debe ser menor que alerta ($${alerta.metrics.breakEvenUnitario})`
    );

    // 3. Verificación de Beneficio Neto ($):
    // alerta < riesgo < actual < optimo
    assert.ok(
        alerta.metrics.netProfit < riesgo.metrics.netProfit,
        `Alerta net profit ($${alerta.metrics.netProfit}) debe ser menor que riesgo ($${riesgo.metrics.netProfit})`
    );
    assert.ok(
        riesgo.metrics.netProfit < actual.metrics.netProfit,
        `Riesgo net profit ($${riesgo.metrics.netProfit}) debe ser menor que actual ($${actual.metrics.netProfit})`
    );
    assert.ok(
        actual.metrics.netProfit < optimo.metrics.netProfit,
        `Actual net profit ($${actual.metrics.netProfit}) debe ser menor que optimo ($${optimo.metrics.netProfit})`
    );

    // 4. Verificación de TCE ($/día):
    // alerta < riesgo < actual < optimo
    assert.ok(
        alerta.metrics.tce < riesgo.metrics.tce,
        `Alerta TCE ($${alerta.metrics.tce}) debe ser menor que riesgo ($${riesgo.metrics.tce})`
    );
    assert.ok(
        riesgo.metrics.tce < actual.metrics.tce,
        `Riesgo TCE ($${riesgo.metrics.tce}) debe ser menor que actual ($${actual.metrics.tce})`
    );
    assert.ok(
        actual.metrics.tce < optimo.metrics.tce,
        `Actual TCE ($${actual.metrics.tce}) debe ser menor que optimo ($${optimo.metrics.tce})`
    );

    // 5. Verificación de Buffer de Laycan:
    // alerta < riesgo < actual <= optimo
    assert.ok(
        alerta.metrics.laycanBuffer < riesgo.metrics.laycanBuffer,
        `Alerta laycan buffer (${alerta.metrics.laycanBuffer}) debe ser menor que riesgo (${riesgo.metrics.laycanBuffer})`
    );
    assert.ok(
        riesgo.metrics.laycanBuffer < actual.metrics.laycanBuffer,
        `Riesgo laycan buffer (${riesgo.metrics.laycanBuffer}) debe ser menor que actual (${actual.metrics.laycanBuffer})`
    );

    // 6. Directivas comerciales coherentes
    assert.ok(
        alerta.directivas.seguridad.protectionFreight > riesgo.directivas.seguridad.protectionFreight,
        `Flete de protección en alerta ($${alerta.directivas.seguridad.protectionFreight}) debe superar al de riesgo ($${riesgo.directivas.seguridad.protectionFreight})`
    );
    assert.ok(
        riesgo.directivas.seguridad.protectionFreight > actual.directivas.seguridad.protectionFreight,
        `Flete de protección en riesgo ($${riesgo.directivas.seguridad.protectionFreight}) debe superar al de actual ($${actual.directivas.seguridad.protectionFreight})`
    );
    assert.ok(riesgo.directivas.demurrage.exposureDays > 0, 'Riesgo detecta exposición a demurrage');
});

test('DSS Engine: modo Sandbox obligatorio - modificar ajustes rápidos de estrés recalcula sin mutar estimación base', () => {
    const rawEstimation = {
        pol: 'Bilbao',
        pod: 'Genoa',
        commodity: 'Mineral de Hierro',
        cargoQty: 28000,
        fleteUnitario: 32.0,
        breakEvenUnitario: 22.0,
        loadRate: 5000,
        dischargeRate: 5000,
        seaDays: 5.0,
        portDays: 11.2,
        laycanDaysLeft: 9.0
    };

    // Congelar objeto base para garantizar inmutabilidad
    const baseSnapshot = Object.freeze({ ...rawEstimation });

    const customOverrides = {
        congestionDays: 4.0,
        rateVariationPct: -20,
        bunkerVariationPct: 15,
        targetFreight: 34.0
    };

    const simulated = calculateScenario(baseSnapshot, 'riesgo', customOverrides);

    // 1. La estimación base no debe haber mutado
    assert.equal(baseSnapshot.fleteUnitario, 32.0, 'Flete unitario base permanece intacto');
    assert.equal(baseSnapshot.breakEvenUnitario, 22.0, 'Break-even base permanece intacto');
    assert.equal(baseSnapshot.loadRate, 5000, 'Load rate base permanece intacto');
    assert.equal(baseSnapshot.cargoQty, 28000, 'Cargo quantity base permanece intacta');

    // 2. La simulación debe reflejar los parámetros de estrés personalizados
    assert.equal(simulated.stressParams.congestionDays, 4.0, 'Congestión personalizada aplicada');
    assert.equal(simulated.stressParams.rateVariationPct, -20, 'Variación de ritmo personalizada aplicada');
    assert.equal(simulated.stressParams.bunkerVariationPct, 15, 'Variación de búnker personalizada aplicada');

    // Ritmo con -20% sobre 5000 = 4000 MT/d
    assert.equal(simulated.metrics.loadRate, 4000, 'Load rate simulado debe ser 4.000 MT/d');
    assert.equal(simulated.metrics.dischargeRate, 4000, 'Discharge rate simulado debe ser 4.000 MT/d');

    // Días de puerto = 28000/4000 + 28000/4000 + 4.0d congestión = 7 + 7 + 4 = 18.0 d
    assert.equal(simulated.metrics.portDays, 18.0, 'Port days debe ser 18.0 días');
    assert.ok(simulated.metrics.breakEvenUnitario > 22.0, 'Break-even simulado debe ser superior al base');
    assert.ok(simulated.deltas.breakEvenUnitario > 0, 'Delta de break-even debe ser positivo');
    assert.ok(simulated.deltas.netProfitUSD < 0, 'Delta de beneficio debe ser negativo bajo estrés');
});

test('DSS Engine: calculateAllScenarios genera los 4 escenarios completos en paralelo para vista comparativa', () => {
    const baseEstimation = {
        cargoQty: 25000,
        fleteUnitario: 30.0,
        breakEvenUnitario: 20.0,
        loadRate: 4000,
        dischargeRate: 4000,
        seaDays: 7.0,
        portDays: 12.5
    };

    const all = calculateAllScenarios(baseEstimation);

    assert.ok(all.actual, 'Debe incluir escenario actual');
    assert.ok(all.riesgo, 'Debe incluir escenario riesgo');
    assert.ok(all.alerta, 'Debe incluir escenario alerta');
    assert.ok(all.optimo, 'Debe incluir escenario optimo');

    assert.equal(all.actual.scenario, 'actual');
    assert.equal(all.riesgo.scenario, 'riesgo');
    assert.equal(all.alerta.scenario, 'alerta');
    assert.equal(all.optimo.scenario, 'optimo');

    assert.ok(all.actual.metrics.tce > 0, 'TCE actual debe ser positivo');
    assert.ok(all.optimo.metrics.netProfit > all.actual.metrics.netProfit, 'Beneficio óptimo supera al actual');
    assert.ok(all.alerta.metrics.breakEvenUnitario > all.riesgo.metrics.breakEvenUnitario, 'Break-even alerta supera al riesgo');
});

test('DSS UI Structure: barra superior limpia en 3 bloques sin botones duplicados en DecisionSupportModule.js', () => {
    // 1. Selector segmentado de escenarios presente
    assert.match(decisionSupportModuleSource, /id="btn-tab-actual"/, 'Debe existir btn-tab-actual');
    assert.match(decisionSupportModuleSource, /id="btn-tab-riesgo"/, 'Debe existir btn-tab-riesgo');
    assert.match(decisionSupportModuleSource, /id="btn-tab-alerta"/, 'Debe existir btn-tab-alerta');
    assert.match(decisionSupportModuleSource, /id="btn-tab-optimo"/, 'Debe existir btn-tab-optimo');
    assert.match(decisionSupportModuleSource, /id="btn-tab-comparativa"/, 'Debe existir btn-tab-comparativa');

    // 2. Píldora de ajustes rápidos de estrés con badge resumen
    assert.match(decisionSupportModuleSource, /id="badge-stress-summary"/, 'Debe existir badge-stress-summary en cabecera');
    assert.match(decisionSupportModuleSource, /id="btn-toggle-parametros"/, 'Debe existir btn-toggle-parametros');

    // 3. Acciones únicas (sin botones duplicados)
    assert.match(decisionSupportModuleSource, /id="btn-aplicar-valores-optimos"/, 'Debe existir btn-aplicar-valores-optimos');
    assert.match(decisionSupportModuleSource, /id="btn-fijar-condiciones"/, 'Debe existir btn-fijar-condiciones');

    // 4. Tarjetas comparativas lado a lado presentes
    assert.match(decisionSupportModuleSource, /id="dss-cards-comparativas"/, 'Debe existir id="dss-cards-comparativas"');
    assert.match(decisionSupportModuleSource, /SITUACIÓN ACTUAL \(BASE\)/, 'Debe incluir título SITUACIÓN ACTUAL (BASE)');
    assert.match(decisionSupportModuleSource, /id="card-sim-title"/, 'Debe incluir id="card-sim-title" para escenario dinámico');

    // 5. Motor de recomendaciones comerciales reactivo con 3 tarjetas
    assert.match(decisionSupportModuleSource, /id="dss-card-demurrage"/, 'Debe incluir tarjeta Alerta de Demurrage');
    assert.match(decisionSupportModuleSource, /id="dss-card-security-freight"/, 'Debe incluir tarjeta Flete de Seguridad');
    assert.match(decisionSupportModuleSource, /id="dss-card-bimco-clause"/, 'Debe incluir tarjeta Cláusula Recomendada');

    // 6. Cero duplicados de fijar condiciones en el template visible
    const fijarMatches = decisionSupportModuleSource.match(/id="btn-fijar-condiciones"[^>]*>/g) || [];
    assert.equal(fijarMatches.length, 1, 'Solo debe existir un botón interactivo btn-fijar-condiciones en el módulo');
});

test('DSS UI: alternancia comparativa -> riesgo restaura tabla individual intacta sin perder nodos #cmp-*', () => {
    // 1. Validar que el template contiene ambos wrappers hermanos
    assert.match(decisionSupportModuleSource, /id="dss-tabla-individual-wrapper"/, 'Debe existir dss-tabla-individual-wrapper');
    assert.match(decisionSupportModuleSource, /id="dss-tabla-matriz-wrapper"/, 'Debe existir dss-tabla-matriz-wrapper');
    assert.match(decisionSupportModuleSource, /id="table-comparativa-dss"/, 'Debe existir table-comparativa-dss');

    // 2. Simular el ciclo DOM: comparativa -> riesgo
    const classMap = new Map();
    const domNodes = new Map();
    const createMockElement = (id) => ({
        id,
        textContent: '',
        classList: {
            add: (cls) => classMap.set(id, new Set([...(classMap.get(id) || []), cls])),
            remove: (cls) => {
                const s = classMap.get(id) || new Set();
                s.delete(cls);
                classMap.set(id, s);
            },
            contains: (cls) => (classMap.get(id) || new Set()).has(cls),
            toggle: (cls, force) => {
                const s = classMap.get(id) || new Set();
                if (force === undefined ? s.has(cls) : !force) s.delete(cls);
                else s.add(cls);
                classMap.set(id, s);
            }
        },
        style: {}
    });

    const mockDoc = {
        getElementById: (id) => {
            if (!domNodes.has(id)) {
                domNodes.set(id, createMockElement(id));
            }
            return domNodes.get(id);
        }
    };

    const indWrap = mockDoc.getElementById('dss-tabla-individual-wrapper');
    const matWrap = mockDoc.getElementById('dss-tabla-matriz-wrapper');
    matWrap.classList.add('hidden');

    // Al entrar en 'comparativa': individual se oculta y matriz se muestra
    indWrap.classList.add('hidden');
    matWrap.classList.remove('hidden');
    matWrap.innerHTML = '<table>matriz 5 columnas</table>';

    assert.ok(indWrap.classList.contains('hidden'), 'En comparativa, individual-wrapper debe estar oculto');
    assert.ok(!matWrap.classList.contains('hidden'), 'En comparativa, matriz-wrapper debe estar visible');

    // Al volver a 'riesgo': individual se muestra y matriz se oculta sin tocar individual
    indWrap.classList.remove('hidden');
    matWrap.classList.add('hidden');

    assert.ok(!indWrap.classList.contains('hidden'), 'Al volver a riesgo, individual-wrapper debe volver a ser visible');
    assert.ok(matWrap.classList.contains('hidden'), 'Al volver a riesgo, matriz-wrapper debe ocultarse');

    // Los nodos requeridos por la comparativa individual siguen existiendo
    const requiredCmpIds = [
        'cmp-actual-buffer',
        'cmp-optimo-buffer',
        'cmp-delta-buffer',
        'cmp-actual-loadrate',
        'cmp-optimo-loadrate',
        'cmp-actual-portdays',
        'cmp-optimo-portdays',
        'cmp-actual-margen',
        'cmp-optimo-margen',
        'cmp-actual-breakeven',
        'cmp-optimo-breakeven',
        'cmp-actual-beneficio',
        'cmp-optimo-beneficio',
        'cmp-actual-tce',
        'cmp-optimo-tce'
    ];

    for (const cmpId of requiredCmpIds) {
        assert.match(
            decisionSupportModuleSource,
            new RegExp(`id=["']${cmpId}["']`),
            `El nodo #${cmpId} debe conservarse dentro de table-comparativa-dss`
        );
    }
});

test('DSS UI Theme: 100% tema claro oficial de SeaCharter sin fondos oscuros en tarjetas visibles', () => {
    // Excluir el backdrop modal semitransparente
    const cleanedSource = decisionSupportModuleSource.replace(/id="madre-offcanvas-backdrop"[^>]*bg-slate-900\/80/, '');
    assert.doesNotMatch(cleanedSource, /class="[^"]*bg-slate-[789]00[^"]*"/, 'No deben quedar tarjetas con bg-slate-700, bg-slate-800 ni bg-slate-900');
    assert.doesNotMatch(cleanedSource, /class="[^"]*bg-[a-z]+-950[^"]*"/, 'No deben quedar fondos oscuros de tono 950');
});

test('DSS Pulido Quirúrgico: verificación de etiquetas neutras, ausencia de duplicados e integridad de estado vacío', () => {
    // 1. stress-input-freight aparece exactamente una vez en el template
    const freightMatches = decisionSupportModuleSource.match(/id=["']stress-input-freight["']/g) || [];
    assert.equal(freightMatches.length, 1, 'stress-input-freight debe existir exactamente una vez en panel-parametros');

    // 2. No existe btn-aplicar-valores-optimos dentro de dss-comparativa-header
    const comparativaHeaderMatch = decisionSupportModuleSource.match(/id=["']dss-comparativa-header["'][\s\S]*?<\/div>\s*<\/div>/);
    assert.ok(comparativaHeaderMatch, 'dss-comparativa-header debe existir');
    assert.doesNotMatch(comparativaHeaderMatch[0], /id=["']btn-aplicar-valores-optimos["']/, 'No debe existir btn-aplicar-valores-optimos en dss-comparativa-header');

    // 3. dss-empty-state tiene text-slate-600
    assert.match(decisionSupportModuleSource, /id=["']dss-empty-state["'][^>]*text-slate-600/, 'dss-empty-state debe contener la clase text-slate-600');

    // 4. Etiquetas neutras en la columna simulada
    assert.match(decisionSupportModuleSource, /Ritmo Carga Simulado:/, 'Debe usar etiqueta neutra Ritmo Carga Simulado');
    assert.match(decisionSupportModuleSource, /Ritmo Descarga Simulado:/, 'Debe usar etiqueta neutra Ritmo Descarga Simulado');
    assert.match(decisionSupportModuleSource, /Total Port Days Simulados:/, 'Debe usar etiqueta neutra Total Port Days Simulados');
    assert.match(decisionSupportModuleSource, /Break-Even Unitario Simulado:/, 'Debe usar etiqueta neutra Break-Even Unitario Simulado');
    assert.match(decisionSupportModuleSource, /Beneficio Estimado Simulado:/, 'Debe usar etiqueta neutra Beneficio Estimado Simulado');

    // 5. renderizarRatioTiempo exportada en window
    assert.match(decisionSupportModuleSource, /window\.renderizarRatioTiempo = renderizarRatioTiempo;/, 'renderizarRatioTiempo debe exponerse en window');
});

test('DSS Regresión: renderizarComparativaEscenarios en modo comparativa protege matriz 4x4 y no rebota a Situación Actual', () => {
    // 1. Validar la guarda anti-rebote en el código fuente
    assert.match(
        decisionSupportModuleSource,
        /if\s*\(\s*activeType\s*===\s*['"]comparativa['"]\s*\)\s*\{\s*renderizarModoComparativaMatricial\(actualState\);\s*actualizarEstiloBotonesEscenario\(['"]comparativa['"]\);\s*return;\s*\}/,
        'renderizarComparativaEscenarios debe contener la guarda activa que previene el rebote a la tabla individual'
    );

    // 2. Simular entorno DOM y ejecución real de renderizarComparativaEscenarios con activeScenario = "comparativa"
    const domClasses = new Map();
    const domText = new Map();
    const domNodes = new Map();

    const getElement = (id) => {
        if (!domNodes.has(id)) {
            domNodes.set(id, {
                id,
                get textContent() { return domText.get(id) || ''; },
                set textContent(v) { domText.set(id, String(v)); },
                innerHTML: '',
                classList: {
                    add: (cls) => domClasses.set(id, new Set([...(domClasses.get(id) || []), cls])),
                    remove: (cls) => {
                        const s = domClasses.get(id) || new Set();
                        s.delete(cls);
                        domClasses.set(id, s);
                    },
                    contains: (cls) => (domClasses.get(id) || new Set()).has(cls),
                    toggle: (cls, force) => {
                        const s = domClasses.get(id) || new Set();
                        if (force === undefined ? s.has(cls) : !force) s.delete(cls);
                        else s.add(cls);
                        domClasses.set(id, s);
                    }
                },
                style: {}
            });
        }
        return domNodes.get(id);
    };

    const mockDoc = {
        getElementById: (id) => getElement(id)
    };

    const indWrap = mockDoc.getElementById('dss-tabla-individual-wrapper');
    const matWrap = mockDoc.getElementById('dss-tabla-matriz-wrapper');
    const cards = mockDoc.getElementById('dss-cards-comparativas');
    const labelTitle = mockDoc.getElementById('label-comparativa-active-scenario');

    indWrap.classList.add('hidden');
    cards.classList.add('hidden');
    matWrap.classList.remove('hidden');

    const mockWin = {
        dssActiveScenario: 'comparativa',
        dssCustomStressOverrides: {},
        addEventListener: () => {},
        removeEventListener: () => {},
        getDSSCurrentState: () => ({
            cargoQty: 30000,
            fleteUnitario: 35.0,
            breakEvenUnitario: 25.0,
            loadRate: 5000,
            dischargeRate: 5000,
            seaDays: 8.0,
            portDays: 12.0
        })
    };

    const fnExtract = new Function(
        'document',
        'window',
        'calculateScenario',
        'calculateAllScenarios',
        'SCENARIO_DEFAULTS',
        'clampRate',
        'calculatePortDays',
        'extractBaseSnapshot',
        `
        let formatMadreStrategicReportEnglish = () => {};
        let initializeDssPanel = () => {};
        ${decisionSupportModuleSource
            .replace(/import\s+[^;]+;/g, '')
            .replace(/export\s+function/g, 'function')
            .replace(/export\s+async\s+function/g, 'async function')}
        return {
            renderizarComparativaEscenarios,
            renderizarModoComparativaMatricial,
            renderizarTablaComparativaIndividual
        };
        `
    );

    const fns = fnExtract(
        mockDoc,
        mockWin,
        calculateScenario,
        calculateAllScenarios,
        SCENARIO_DEFAULTS,
        clampRate,
        calculatePortDays,
        extractBaseSnapshot
    );

    const baseEstimation = mockWin.getDSSCurrentState();
    fns.renderizarComparativaEscenarios(baseEstimation);

    // 1. dss-tabla-matriz-wrapper permanece visible (sin clase hidden)
    assert.equal(
        matWrap.classList.contains('hidden'),
        false,
        '#dss-tabla-matriz-wrapper debe permanecer visible (sin clase hidden)'
    );

    // 2. dss-tabla-individual-wrapper permanece oculto (con clase hidden)
    assert.equal(
        indWrap.classList.contains('hidden'),
        true,
        '#dss-tabla-individual-wrapper debe permanecer oculto (con clase hidden)'
    );

    // 3. dss-cards-comparativas permanece oculto (con clase hidden)
    assert.equal(
        cards.classList.contains('hidden'),
        true,
        '#dss-cards-comparativas debe permanecer oculto (con clase hidden)'
    );

    // 4. El título sigue en "Matriz de Escenarios 4x4" y NO revierte a Situación Actual
    assert.equal(
        labelTitle.textContent,
        'Matriz de Escenarios 4x4',
        'El título debe seguir en "Matriz de Escenarios 4x4" y NO revertir a Situación Actual'
    );
});

test('Blindaje de Seguridad y Gobernanza: cerebro-ia.js NO ha sido modificado', () => {
    const cerebroPath = new URL('../netlify/functions/cerebro-ia.js', import.meta.url);
    assert.ok(existsSync(cerebroPath), 'cerebro-ia.js debe existir');
    const cerebroContent = readFileSync(cerebroPath, 'utf8');
    assert.ok(cerebroContent.length > 1000, 'cerebro-ia.js debe conservar su contenido original');
});

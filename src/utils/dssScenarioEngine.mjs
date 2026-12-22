/**
 * MOTOR PURO DE SIMULACIÓN DSS (DECISION SUPPORT SYSTEM) — CORE PRO
 *
 * Módulo puro sin efectos secundarios sobre el DOM ni mutación de estado base.
 * Calcula dinámicamente escenarios de estrés comercial, riesgo operativo,
 * posicionamiento óptimo y comparativa matricial a partir del snapshot activo.
 */

export const SCENARIO_DEFAULTS = Object.freeze({
    actual: Object.freeze({
        congestionDays: 0,
        rateVariationPct: 0,
        bunkerVariationPct: 0,
        targetFreightDelta: 0
    }),
    riesgo: Object.freeze({
        congestionDays: 2.5,
        rateVariationPct: -15,
        bunkerVariationPct: 10,
        targetFreightDelta: 0
    }),
    alerta: Object.freeze({
        congestionDays: 5.0,
        rateVariationPct: -30,
        bunkerVariationPct: 20,
        targetFreightDelta: 0
    }),
    optimo: Object.freeze({
        congestionDays: 0,
        rateVariationPct: 25,
        bunkerVariationPct: -5,
        targetFreightDelta: 1.50
    })
});

/**
 * Clamping para ritmos de carga y descarga en graneleros / carga general (1.500 a 100.000 MT/d).
 */
export function clampRate(rate) {
    const num = Number(rate);
    if (!Number.isFinite(num) || num <= 0) return 5000;
    return Math.min(100000, Math.max(1500, Math.round(num)));
}

/**
 * Deriva días de puerto puros a partir de la cantidad y ritmos.
 */
export function calculatePortDays(cargoQty, loadRate, dischargeRate) {
    const qty = Math.max(1, Number(cargoQty) || 1);
    const lr = clampRate(loadRate);
    const dr = clampRate(dischargeRate);
    return Number(((qty / lr) + (qty / dr)).toFixed(2));
}

/**
 * Normaliza y congela un snapshot base para cálculo seguro.
 */
export function extractBaseSnapshot(source = {}) {
    const cargoQty = Math.max(1, Number(source.cargoQty ?? source.cargo ?? source.actualCargoIntake) || 30000);
    const fleteUnitario = Math.max(0, Number(source.fleteUnitario ?? source.fleteEstimado ?? source.freightSell) || 35.0);
    const breakEvenUnitario = Math.max(0, Number(source.breakEvenUnitario ?? source.breakEven ?? source.breakEvenArmador) || 25.0);

    const loadRate = clampRate(source.loadRate ?? source.ratePOL ?? 5000);
    const dischargeRate = clampRate(source.dischargeRate ?? source.dischRate ?? source.ratePOD ?? loadRate);

    const purePortDays = calculatePortDays(cargoQty, loadRate, dischargeRate);
    const portDays = (Number(source.portDays) > 0) ? Number(source.portDays) : purePortDays;
    const seaDays = Math.max(1, Number(source.seaDays ?? source.estimatedVoyageDays ?? source.ladenDays) || 8.0);
    const totalDays = Number((portDays + seaDays).toFixed(2));

    const laycanDaysLeft = Number.isFinite(Number(source.laycanDaysLeft)) ? Number(source.laycanDaysLeft) : 10.0;
    const laycanBuffer = Number.isFinite(Number(source.laycanBuffer))
        ? Number(source.laycanBuffer)
        : Number((laycanDaysLeft - seaDays).toFixed(1));

    // Estructura de costes y búnker
    const bunkerCost = Math.max(
        0,
        Number(source.costBunkers ?? source.totalBunkerCost ?? source.bunkerCost) ||
        Math.round(breakEvenUnitario * cargoQty * 0.38)
    );
    const pdaCost = Math.max(
        0,
        Number(source.costPda ?? source.pdaCost) ||
        Math.round(breakEvenUnitario * cargoQty * 0.22)
    );
    const opexCost = Math.max(
        0,
        Number(source.costOpex ?? source.opexCost) ||
        Math.round(breakEvenUnitario * cargoQty * 0.40)
    );
    const dailyOpex = totalDays > 0 ? Math.round(opexCost / totalDays) : 7500;
    const commissionPct = Number.isFinite(Number(source.commissionPct ?? source.commission)) ? Number(source.commissionPct ?? source.commission) : 5.0;
    const demurrageRate = Math.max(1000, Number(source.demurrageRate ?? source.demurrage) || 24000);

    // Retorno canónico del TCE base si viene provisto
    const grossRevenue = fleteUnitario * cargoQty;
    const commTotal = grossRevenue * (commissionPct / 100);
    const netVoyageRevenue = grossRevenue - (bunkerCost + pdaCost + commTotal);
    const calculatedTce = totalDays > 0 ? Math.round(netVoyageRevenue / totalDays) : 0;
    const tce = Number(source.tceOwner ?? source.tce) > 0 ? Number(source.tceOwner ?? source.tce) : calculatedTce;

    const netProfit = Math.round(grossRevenue - (breakEvenUnitario * cargoQty) - commTotal);
    const marginPct = grossRevenue > 0 ? Number(((netProfit / grossRevenue) * 100).toFixed(1)) : 0;

    return Object.freeze({
        pol: String(source.pol || 'Rotterdam').trim(),
        pod: String(source.pod || 'Houston').trim(),
        commodity: String(source.commodity || source.cargoType || 'Carga General').trim(),
        cargoQty,
        fleteUnitario,
        breakEvenUnitario,
        loadRate,
        dischargeRate,
        portDays,
        seaDays,
        totalDays,
        laycanDaysLeft,
        laycanBuffer,
        cancellingDate: source.cancellingDate || null,
        bunkerCost,
        pdaCost,
        opexCost,
        dailyOpex,
        commissionPct,
        demurrageRate,
        tce,
        netProfit,
        marginPct
    });
}

/**
 * Calcula un escenario específico en modo Sandbox puro.
 *
 * @param {Object} baseState - Snapshot de la estimación activa.
 * @param {string} scenarioType - 'actual' | 'riesgo' | 'alerta' | 'optimo'
 * @param {Object} [customParams] - Sobreescrituras de los controles de estrés.
 * @returns {Object} Escenario completamente recalculado con deltas.
 */
export function calculateScenario(baseState, scenarioType = 'actual', customParams = null) {
    const base = extractBaseSnapshot(baseState);
    const typeKey = (scenarioType in SCENARIO_DEFAULTS) ? scenarioType : 'actual';
    const defaults = SCENARIO_DEFAULTS[typeKey];

    const stress = {
        congestionDays: Number(customParams?.congestionDays ?? defaults.congestionDays) || 0,
        rateVariationPct: Number(customParams?.rateVariationPct ?? defaults.rateVariationPct) || 0,
        bunkerVariationPct: Number(customParams?.bunkerVariationPct ?? defaults.bunkerVariationPct) || 0,
        targetFreight: Number(customParams?.targetFreight ?? (base.fleteUnitario + (Number(defaults.targetFreightDelta) || 0)))
    };

    // 1. Modificación de ritmos y días de puerto
    const rateMultiplier = Math.max(0.1, 1 + (stress.rateVariationPct / 100));
    const simLoadRate = clampRate(base.loadRate * rateMultiplier);
    const simDischargeRate = clampRate(base.dischargeRate * rateMultiplier);

    const cargoPortDays = calculatePortDays(base.cargoQty, simLoadRate, simDischargeRate);
    const simPortDays = Number(Math.max(1, cargoPortDays + Math.max(0, stress.congestionDays)).toFixed(2));
    const simSeaDays = base.seaDays;
    const simTotalDays = Number((simSeaDays + simPortDays).toFixed(2));
    const extraPortDays = Math.max(0, simPortDays - base.portDays);

    // 2. Modificación de búnker y costes operativos
    const bunkerMultiplier = Math.max(0.2, 1 + (stress.bunkerVariationPct / 100));
    const portBunkerDaily = base.totalDays > 0 ? Math.round((base.bunkerCost / base.totalDays) * 0.28) : 1800;
    const simBunkerCost = Math.round((base.bunkerCost * bunkerMultiplier) + (extraPortDays * portBunkerDaily));

    const extraDays = Math.max(0, simTotalDays - base.totalDays);
    const extraOpex = extraDays * base.dailyOpex;
    const deltaBunker = simBunkerCost - base.bunkerCost;

    const baseVoyageTotalCost = base.breakEvenUnitario * base.cargoQty;
    const simTotalCost = Math.max(0, Math.round(baseVoyageTotalCost + extraOpex + deltaBunker));
    const simBreakEvenUnitario = Number((simTotalCost / base.cargoQty).toFixed(2));

    // 3. Flete, ingresos y beneficio
    const simFleteUnitario = typeKey === 'optimo'
        ? Number(stress.targetFreight.toFixed(2))
        : base.fleteUnitario;

    const grossRevenue = simFleteUnitario * base.cargoQty;
    const commTotal = grossRevenue * (base.commissionPct / 100);
    const simNetProfit = Math.round(grossRevenue - simTotalCost - commTotal);
    const simMarginPct = grossRevenue > 0 ? Number(((simNetProfit / grossRevenue) * 100).toFixed(1)) : 0;

    // Flete de protección mínimo (cubre costes totales recalculados + comisión)
    const commissionFactor = Math.max(0.5, 1 - (base.commissionPct / 100));
    const protectionFreight = Number(((simTotalCost / commissionFactor) / base.cargoQty).toFixed(2));

    // 4. TCE ($/día)
    const voyageExpenses = simBunkerCost + base.pdaCost + commTotal;
    const netVoyageCash = grossRevenue - voyageExpenses;
    const simTCE = simTotalDays > 0 ? Math.round(netVoyageCash / simTotalDays) : 0;

    // 5. Laycan y Demurrage
    const bufferErosion = (typeKey === 'actual')
        ? 0
        : Number((stress.congestionDays * 0.80 + (extraPortDays * 0.20)).toFixed(1));
    const simLaycanBuffer = Number((base.laycanBuffer - bufferErosion).toFixed(1));

    const agreedPortDays = base.portDays;
    const demurrageExposureDays = Number(Math.max(0, simPortDays - agreedPortDays).toFixed(1));
    const demurrageExposureUSD = Math.round(demurrageExposureDays * base.demurrageRate);

    // 6. Viabilidad semántica
    let viabilidad = {
        code: 'rentable',
        label: 'Rentable / Favorable',
        color: 'emerald',
        badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300'
    };
    if (simMarginPct < 0 || simNetProfit < 0) {
        viabilidad = {
            code: 'critico',
            label: 'Riesgo / Pérdida Proyectada',
            color: 'rose',
            badgeClass: 'bg-rose-100 text-rose-800 border-rose-300'
        };
    } else if (simMarginPct < 10 || simLaycanBuffer < 2) {
        viabilidad = {
            code: 'alerta',
            label: 'Margen Ajustado / Tensión Operativa',
            color: 'amber',
            badgeClass: 'bg-amber-100 text-amber-800 border-amber-300'
        };
    }

    // 7. Directivas comerciales algorítmicas
    const directivas = {
        demurrage: {
            rateDaily: base.demurrageRate,
            exposureDays: demurrageExposureDays,
            exposureUSD: demurrageExposureUSD,
            title: demurrageExposureDays > 0 ? `Demurrage Proyectado: ${demurrageExposureDays}d ($${demurrageExposureUSD.toLocaleString('en-US')})` : 'Sin Exposición a Demurrage',
            desc: demurrageExposureDays > 0
                ? `Riesgo de retraso en muelle por congestión o ritmos disminuidos. Se recomienda pactar demurrage garantizado a $${base.demurrageRate.toLocaleString()}/día pagadero día a día.`
                : `Tiempo de plancha protegido dentro de los ritmos nominales (${simLoadRate.toLocaleString()} / ${simDischargeRate.toLocaleString()} MT/d).`
        },
        seguridad: {
            protectionFreight,
            spreadOverActual: Number((protectionFreight - base.fleteUnitario).toFixed(2)),
            title: `Flete de Seguridad Mínimo: $${protectionFreight.toFixed(2)} / MT`,
            desc: protectionFreight > base.fleteUnitario
                ? `Para absorber la fricción operativa de este escenario sin entrar en pérdidas se requiere elevar el flete al menos +$${(protectionFreight - base.fleteUnitario).toFixed(2)}/MT.`
                : `El flete actual ($${base.fleteUnitario.toFixed(2)}/MT) cubre con holgura los costes operativos proyectados de este escenario.`
        },
        clausula: {
            nombre: typeKey === 'alerta'
                ? 'BIMCO Strict Demurrage & Force Majeure Clause (WWD SHINC)'
                : (typeKey === 'riesgo'
                    ? 'BIMCO Congestion Clause (WIBON / WIPON / WIFPON / WICCON)'
                    : (typeKey === 'optimo'
                        ? 'BIMCO Despatch Half Demurrage / Quick Turnaround Premium'
                        : 'BIMCO Standard Laytime Clause (SHEX UU 12h NOR)')),
            texto: typeKey === 'alerta'
                ? 'Demurrage payable day-by-day without deductions. Laytime shall not count during official port closure but demurrage continues once on demurrage.'
                : (typeKey === 'riesgo'
                    ? 'Time lost in waiting for berth to count as loading/discharging time, whether in berth or not (WIBON), whether in port or not (WIPON).'
                    : (typeKey === 'optimo'
                        ? 'Despatch money on working time saved at half the demurrage rate. Pre-advise NOR allowed 24h prior to arrival.'
                        : 'Laytime 12 hours after Notice of Readiness tendered within office hours SHEX UU unless work commenced.')),
            badge: typeKey === 'alerta' ? 'CRÍTICA' : (typeKey === 'riesgo' ? 'PROTECTORA' : 'COMERCIAL')
        }
    };

    // 8. Deltas frente a la base (para alimentar tarjetas y tablas comparativas)
    const deltas = {
        netProfitUSD: simNetProfit - base.netProfit,
        netProfitPct: base.netProfit !== 0 ? Number((((simNetProfit - base.netProfit) / Math.abs(base.netProfit)) * 100).toFixed(1)) : 0,
        marginPct: Number((simMarginPct - base.marginPct).toFixed(1)),
        breakEvenUnitario: Number((simBreakEvenUnitario - base.breakEvenUnitario).toFixed(2)),
        fleteUnitario: Number((simFleteUnitario - base.fleteUnitario).toFixed(2)),
        portDays: Number((simPortDays - base.portDays).toFixed(1)),
        totalDays: Number((simTotalDays - base.totalDays).toFixed(1)),
        laycanBuffer: Number((simLaycanBuffer - base.laycanBuffer).toFixed(1)),
        bunkerCost: simBunkerCost - base.bunkerCost,
        tceUSD: simTCE - base.tce
    };

    return Object.freeze({
        scenario: typeKey,
        name: typeKey === 'actual' ? 'Situación Actual' : (typeKey === 'riesgo' ? 'Escenario Riesgo' : (typeKey === 'alerta' ? 'Escenario Alerta' : 'Posicionamiento Óptimo')),
        stressParams: Object.freeze(stress),
        metrics: Object.freeze({
            cargoQty: base.cargoQty,
            fleteUnitario: simFleteUnitario,
            breakEvenUnitario: simBreakEvenUnitario,
            loadRate: simLoadRate,
            dischargeRate: simDischargeRate,
            portDays: simPortDays,
            seaDays: simSeaDays,
            totalDays: simTotalDays,
            laycanBuffer: simLaycanBuffer,
            laycanDaysLeft: base.laycanDaysLeft,
            bunkerCost: simBunkerCost,
            netProfit: simNetProfit,
            marginPct: simMarginPct,
            tce: simTCE,
            protectionFreight,
            demurrageExposureDays,
            demurrageExposureUSD
        }),
        deltas: Object.freeze(deltas),
        viabilidad: Object.freeze(viabilidad),
        directivas: Object.freeze(directivas)
    });
}

/**
 * Genera todos los escenarios en paralelo para la vista comparativa matricial.
 *
 * @param {Object} baseState
 * @param {Object} [stressOverridesMap]
 * @returns {Object} Mapa de los 4 escenarios { actual, riesgo, alerta, optimo }
 */
export function calculateAllScenarios(baseState, stressOverridesMap = {}) {
    const actual = calculateScenario(baseState, 'actual', stressOverridesMap.actual);
    const riesgo = calculateScenario(baseState, 'riesgo', stressOverridesMap.riesgo);
    const alerta = calculateScenario(baseState, 'alerta', stressOverridesMap.alerta);
    const optimo = calculateScenario(baseState, 'optimo', stressOverridesMap.optimo);

    return Object.freeze({ actual, riesgo, alerta, optimo });
}

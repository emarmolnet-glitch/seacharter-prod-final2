import './dss-panel.css';
import { initializeDssPanel } from './dss-panel-toggle.js';
import { formatMadreStrategicReportEnglish } from './madre-report-translator.mjs';
import { publishMadreModuleSnapshot } from './utils/madreModuleSnapshot.js';
import {
    calculateScenario,
    calculateAllScenarios,
    SCENARIO_DEFAULTS,
    clampRate,
    calculatePortDays,
    extractBaseSnapshot
} from './utils/dssScenarioEngine.mjs';

const DECISION_SUPPORT_TEMPLATE = String.raw`
<div class="w-full px-4 md:px-8">

    <!-- CABECERA PRINCIPAL CON CONTROL DE PLEGADO Y RESUMEN DE RUTA -->
    <header class="bg-white border border-slate-200 rounded-xl px-4 py-3 shadow-sm flex items-center justify-between gap-3">
        <div class="flex flex-col md:flex-row md:items-center gap-3 flex-wrap">
            <span class="text-xs text-slate-500 font-mono shrink-0">Audit Engine</span>
            <h1 class="text-base font-bold tracking-tight text-slate-900 flex items-center gap-2 min-w-0 bg-transparent">
                <span>Sistema de Soporte de Decisiones (DSS)</span>
            </h1>
        </div>
        <button type="button" id="dss-panel-toggle" class="dss-panel-toggle text-slate-600 hover:text-slate-900" aria-expanded="true" aria-controls="dss-panel-content" aria-label="Plegar Sistema de Soporte de Decisiones (DSS)" title="Plegar DSS">
            <i class="fa-solid fa-chevron-up transition-transform duration-200" aria-hidden="true"></i>
        </button>
    </header>

    <div id="dss-panel-content" class="dss-panel-content">
        <div class="dss-panel-inner">
            <div class="space-y-6 pt-6">

                <!-- NIVEL 1: BARRA SUPERIOR LIMPIA EN 3 BLOQUES (1 SOLA LÍNEA RESPONSIVA FLEX-WRAP) -->
                <section class="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3">
                    <p id="voyage-summary-subtitle" class="text-xs md:text-sm text-slate-600 font-medium">
                        POL: <span id="summary-pol" class="text-indigo-600 font-bold">—</span> ➔
                        POD: <span id="summary-pod" class="text-indigo-600 font-bold">—</span> |
                        <span id="summary-qty" class="text-emerald-700 font-bold">0 MT</span> ·
                        <span id="summary-commodity" class="text-slate-700">Esperando datos de ruta</span>
                    </p>

                    <div class="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200">
                        <!-- BLOQUE 1: SELECTOR DE ESCENARIOS SEGMENTADO -->
                        <div class="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200 shadow-inner shrink-0" role="tablist" aria-label="Selector de Escenarios DSS">
                            <button type="button" id="btn-tab-actual" onclick="cargarEscenario('actual')" class="px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 shadow-sm text-indigo-800 bg-white border border-indigo-300 cursor-pointer" title="Situación Actual de la Estimación">
                                <i class="fa-solid fa-circle-dot text-indigo-600 text-[10px]"></i>
                                <span>Situación Actual</span>
                            </button>
                            <button type="button" id="btn-tab-riesgo" onclick="cargarEscenario('riesgo')" class="px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 text-slate-700 hover:bg-white hover:text-slate-900 border border-transparent cursor-pointer" title="Estrés Operativo Moderado (+2.5d congestión, -15% ritmo, +10% búnker)">
                                <i class="fa-solid fa-triangle-exclamation text-amber-600 text-[10px]"></i>
                                <span>Escenario Riesgo</span>
                            </button>
                            <button type="button" id="btn-tab-alerta" onclick="cargarEscenario('alerta')" class="px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 text-slate-700 hover:bg-white hover:text-slate-900 border border-transparent cursor-pointer" title="Estrés Severo / Peor Caso (+5d demora, -30% ritmo, +20% búnker)">
                                <i class="fa-solid fa-radiation text-rose-600 text-[10px]"></i>
                                <span>Escenario Alerta</span>
                            </button>
                            <button type="button" id="btn-tab-optimo" onclick="cargarEscenario('optimo')" class="px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 text-slate-700 hover:bg-white hover:text-slate-900 border border-transparent cursor-pointer" title="Posicionamiento Óptimo Negociable (+25% eficiencia, flete objetivo)">
                                <i class="fa-solid fa-wand-magic-sparkles text-emerald-600 text-[10px]"></i>
                                <span>Posicionamiento Óptimo</span>
                            </button>
                            <button type="button" id="btn-tab-comparativa" onclick="cargarEscenario('comparativa')" class="px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 text-slate-700 hover:bg-white hover:text-slate-900 border border-transparent cursor-pointer" title="Vista Matricial Cara a Cara de los 4 Escenarios">
                                <i class="fa-solid fa-scale-balanced text-cyan-600 text-[10px]"></i>
                                <span>Comparativa</span>
                            </button>
                        </div>

                        <!-- BLOQUE 2: AJUSTES RÁPIDOS DE ESTRÉS (PÍLDORA CON VALORES ACTIVOS) -->
                        <div class="flex items-center gap-2 shrink-0">
                            <button type="button" id="btn-toggle-parametros" onclick="toggleParametros()" class="px-3 py-1.5 text-xs font-semibold bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg transition-all flex items-center gap-1.5 shadow-sm cursor-pointer" title="Abrir controles rápidos de estrés en modo sandbox">
                                <i class="fa-solid fa-sliders text-indigo-600"></i>
                                <span class="hidden sm:inline text-slate-500">Estrés:</span>
                                <span id="badge-stress-summary" class="font-mono text-amber-700 font-semibold">Congestión +0d | Ritmo 0% | Búnker 0%</span>
                                <i id="icon-toggle-parametros" class="fa-solid fa-chevron-down text-[10px] ml-1 text-slate-500 transition-transform duration-300"></i>
                            </button>
                        </div>

                        <!-- BLOQUE 3: ACCIONES PRINCIPALES Y EXPORTACIÓN -->
                        <div class="flex flex-wrap items-center gap-2 shrink-0">
                            <div class="relative inline-block text-left" id="group-export-dropdown">
                                <div class="flex items-center gap-1">
                                    <button type="button" id="btn-generate-audit-pdf" onclick="generateAuditPDF()" class="px-3 py-1.5 text-xs font-semibold bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-lg transition-all flex items-center gap-1.5 shadow-sm cursor-pointer" title="Exportar Auditoría DSS en PDF">
                                        <i class="fa-solid fa-file-pdf text-red-600"></i>
                                        <span>Generar Auditoría (PDF)</span>
                                    </button>
                                    <button type="button" id="btn-generate-fixture-recap-pdf" onclick="generateFixtureRecapPDF()" class="px-3 py-1.5 text-xs font-semibold bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-lg transition-all flex items-center gap-1.5 shadow-sm cursor-pointer" title="Oferta Fixture Recap">
                                        <i class="fa-solid fa-file-contract text-indigo-600"></i>
                                        <span>Imprimir Oferta (Fixture Recap)</span>
                                    </button>
                                    <button type="button" id="btn-generate-loi-word" onclick="handleDownloadLOI()" class="px-3 py-1.5 text-xs font-semibold bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-lg transition-all flex items-center gap-1.5 shadow-sm cursor-pointer" title="Descargar LOI Word">
                                        <i class="fa-solid fa-file-word text-blue-600"></i>
                                        <span>Generar LOI (Word)</span>
                                    </button>
                                    <button type="button" id="btn-auditoria-madre" onclick="solicitarAuditoriaMadre()" class="px-3 py-1.5 text-xs font-semibold bg-white hover:bg-slate-50 text-teal-800 border border-teal-700/30 rounded-lg transition-all flex items-center gap-1.5 shadow-sm cursor-pointer" title="Auditoría Estratégica MADRE">
                                        <i class="fa-solid fa-shield-halved text-teal-700"></i>
                                        <span>Auditoría MADRE</span>
                                    </button>
                                </div>
                            </div>

                            <!-- BOTÓN ÚNICO DE APLICAR ESCENARIO -->
                            <button type="button" id="btn-aplicar-valores-optimos" onclick="aplicarValoresOptimosAlProyecto()" class="px-3.5 py-1.5 text-xs font-extrabold bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white rounded-lg transition-all flex items-center gap-1.5 shadow-md shadow-emerald-950/20 border border-emerald-400/40 cursor-pointer" title="Aplica las variables del escenario activo al proyecto y calculadora">
                                <i class="fa-solid fa-wand-magic-sparkles text-emerald-200"></i>
                                <span>Aplicar Escenario</span>
                                <span class="sr-only hidden"> (Aplicar Valores Óptimos al Proyecto)</span>
                            </button>

                            <!-- BOTÓN ÚNICO DE FIJAR CONDICIONES DEFINITIVAS -->
                            <button type="button" id="btn-fijar-condiciones" onclick="fijarCondicionesDefinitivas()" class="px-3 py-1.5 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-all flex items-center gap-1.5 shadow-sm cursor-pointer" title="Consolida el expediente definitivo hacia el Editor contractual">
                                <i class="fa-solid fa-lock"></i>
                                <span>Fijar Condiciones Definitivas</span>
                            </button>
                            <span id="btn-fijar-condiciones-top" class="hidden" aria-hidden="true"></span>

                            <button type="button" onclick="switchTab('estimator')" class="px-3 py-1.5 text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg transition-all flex items-center gap-1 shadow-sm cursor-pointer">
                                <i class="fa-solid fa-calculator mr-1"></i>
                                <span class="hidden sm:inline">Volver a Calculadora</span>
                                <span class="sm:hidden">Calculadora</span>
                            </button>
                        </div>
                    </div>
                </section>

                <div id="dss-empty-state" class="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center text-sm text-slate-600" data-compat='style="color: white !important;"'></div>

                <!-- CONTROLES RÁPIDOS DE ESTRÉS INTERACTIVO (DESPLEGABLE COMPACTO EN MODO SANDBOX) -->
                <section id="panel-parametros" class="hidden bg-white border border-slate-200 rounded-2xl p-4 shadow-sm transition-all duration-300 text-slate-800">
                    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-200">
                        <div class="flex items-center gap-2">
                            <span class="p-1.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs">
                                <i class="fa-solid fa-sliders"></i>
                            </span>
                            <div>
                                <h2 class="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-2">
                                    <span>Simulador de Estrés Comercial (Modo Sandbox DSS)</span>
                                    <span class="px-2 py-0.5 rounded text-[10px] font-mono bg-indigo-50 text-indigo-700 border border-indigo-200">Cálculo Aislado</span>
                                </h2>
                                <p class="text-[11px] text-slate-500">
                                    Ajusta las variables de fricción operativa en tiempo real sin mutar la Calculadora ni el expediente base.
                                </p>
                            </div>
                        </div>
                        <button type="button" id="btn-reset-stress" onclick="restablecerAjustesEstres()" class="px-2.5 py-1 text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg transition-colors flex items-center gap-1 cursor-pointer self-start sm:self-center">
                            <i class="fa-solid fa-rotate-left text-slate-500"></i>
                            <span>Restablecer Ajustes</span>
                        </button>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                        <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                            <label for="stress-input-congestion" class="block text-slate-700 font-bold mb-1 flex items-center justify-between">
                                <span>Congestión en Puerto</span>
                                <span class="text-[10px] text-amber-700 font-mono font-bold">+días</span>
                            </label>
                            <input type="number" id="stress-input-congestion" value="0" step="0.5" min="0" max="30" oninput="onStressControlInput()" class="w-full bg-white border border-slate-300 focus:border-amber-500 rounded-lg px-2.5 py-1.5 text-slate-900 font-bold font-mono text-sm focus:outline-none focus:ring-1 focus:ring-amber-500">
                            <span class="text-[10px] text-slate-500 mt-1 block">Demora adicional en muelle o fondeo</span>
                        </div>

                        <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                            <label for="stress-input-rate" class="block text-slate-700 font-bold mb-1 flex items-center justify-between">
                                <span>Variación de Ritmo</span>
                                <span class="text-[10px] text-indigo-700 font-mono font-bold">% carga/descarga</span>
                            </label>
                            <input type="number" id="stress-input-rate" value="0" step="5" min="-70" max="100" oninput="onStressControlInput()" class="w-full bg-white border border-slate-300 focus:border-indigo-500 rounded-lg px-2.5 py-1.5 text-slate-900 font-bold font-mono text-sm focus:outline-none focus:ring-1 focus:ring-indigo-500">
                            <span class="text-[10px] text-slate-500 mt-1 block">Rendimiento efectivo (-15% = más días)</span>
                        </div>

                        <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                            <label for="stress-input-bunker" class="block text-slate-700 font-bold mb-1 flex items-center justify-between">
                                <span>Variación Búnker</span>
                                <span class="text-[10px] text-rose-700 font-mono font-bold">% precio/consumo</span>
                            </label>
                            <input type="number" id="stress-input-bunker" value="0" step="5" min="-50" max="100" oninput="onStressControlInput()" class="w-full bg-white border border-slate-300 focus:border-rose-500 rounded-lg px-2.5 py-1.5 text-slate-900 font-bold font-mono text-sm focus:outline-none focus:ring-1 focus:ring-rose-500">
                            <span class="text-[10px] text-slate-500 mt-1 block">Impacto en coste de combustible (+10%)</span>
                        </div>

                        <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                            <label for="stress-input-freight" class="block text-slate-700 font-bold mb-1 flex items-center justify-between">
                                <span>Flete Objetivo</span>
                                <span class="text-[10px] text-emerald-700 font-mono font-bold">$/MT</span>
                            </label>
                            <input type="number" id="stress-input-freight" value="" step="0.01" min="0" placeholder="Auto" oninput="onStressControlInput()" class="w-full bg-white border border-slate-300 focus:border-emerald-500 rounded-lg px-2.5 py-1.5 text-slate-900 font-bold font-mono text-sm focus:outline-none focus:ring-1 focus:ring-emerald-500">
                            <span class="text-[10px] text-slate-500 mt-1 block">Tarifa objetivo para escenario óptimo</span>
                        </div>
                    </div>

                    <!-- ELEMENTOS AUXILIARES DE COMPATIBILIDAD CONTRACTUAL (READ-ONLY / PRESERVADOS PARA TESTS) -->
                    <div class="hidden" aria-hidden="true">
                        <div id="accordion-section-variables">
                            <button type="button" id="btn-toggle-variables" onclick="toggleAccordion('variables')"></button>
                            <i id="icon-accordion-variables"></i>
                        </div>
                        <div id="accordion-section-fletes">
                            <button type="button" id="btn-toggle-fletes" onclick="toggleAccordion('fletes')"></button>
                            <i id="icon-accordion-fletes"></i>
                        </div>
                        <input type="text" id="input-pol" value="">
                        <input type="text" id="input-pod" value="">
                        <input type="number" step="any" id="input-cargoQty" value="0">
                        <input type="text" id="input-commodity" value="Siderúrgico / Carga General">
                        <input type="number" step="any" id="input-laycanDaysLeft" value="10">
                        <input type="number" step="any" id="input-estimatedVoyageDays" value="8">
                        <input type="number" step="any" id="input-loadRate" value="5000">
                        <input type="number" step="any" id="input-dischargeRate" value="5000">
                        <input type="number" step="any" id="input-portDays" value="10">
                        <input type="number" step="any" id="input-seaDays" value="8">
                        <input type="number" step="any" id="input-fleteEstimado" value="35" oninput="actualizarDesdeFormulario()">
                        <input type="number" step="any" id="input-breakEven" value="25">
                        <input type="checkbox" id="input-jwlaRiskActive">
                        <input type="number" step="any" id="input-jwlaPremiumUSD" value="0">
                        <input type="number" step="any" id="input-ballastDays" value="0">
                        <input type="number" step="any" id="input-actualCargoIntake" value="0">
                        <div id="pod-export-deficit-alert"></div>
                        <div id="badge-jwc-auto-status"></div>
                        <div id="section-flete-all-in-gross">
                            <strong id="display-net-freight">$0.00</strong>
                            <strong id="display-surcharges-total">$0</strong>
                            <strong id="display-commission-pct">5.0%</strong>
                            <input type="number" step="0.01" id="display-all-in-gross" class="text-emerald-400" value="" oninput="onInputAllInGross(this)">
                            <button type="button" id="btn-reset-all-in-gross" onclick="restablecerFleteAllInGross()"></button>
                            <button type="button" id="btn-aplicar-condiciones-recap"></button>
                            <input type="hidden" id="input-freight-all-in" value="">
                        </div>
                        <div id="card-laycan">
                            <span id="val-laycan-eta"></span>
                            <span id="val-laycan-cancelling"></span>
                            <span id="val-laycan-left"></span>
                            <span id="val-laycan-voyage"></span>
                            <span id="val-laycan-buffer"></span>
                            <span id="badge-laycan-status"></span>
                            <span id="laycan-title"></span>
                            <span id="laycan-desc"></span>
                        </div>
                        <div id="card-loadrate">
                            <div>Puerto Carga (POL)</div>
                            <div>Puerto Descarga (POD)</div>
                            <span id="val-loadrate-current"></span>
                            <span id="val-loadrate-days"></span>
                            <span id="val-loadrate-required"></span>
                            <span id="val-dischargerate-current"></span>
                            <span id="val-dischargerate-days"></span>
                            <span id="val-dischargerate-required"></span>
                            <span id="val-portdays-total"></span>
                            <span id="badge-loadrate-status"></span>
                            <span id="loadrate-title"></span>
                            <span id="loadrate-desc"></span>
                        </div>
                        <div id="card-financial">
                            <span id="val-financial-flete"></span>
                            <span id="val-financial-flete-unit"></span>
                            <span id="val-financial-breakeven"></span>
                            <span id="val-financial-breakeven-unit"></span>
                            <span id="val-financial-margin"></span>
                            <span id="badge-financial-status"></span>
                            <span id="financial-title"></span>
                            <span id="financial-desc"></span>
                        </div>
                    </div>
                </section>

                <!-- NIVEL 2: TARJETAS COMPARATIVAS LADO A LADO (SITUACIÓN ACTUAL vs ESCENARIO ACTIVO) -->
                <section id="dss-cards-comparativas" class="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <!-- TARJETA IZQUIERDA FIJA: SITUACIÓN ACTUAL (BASE) -->
                    <div class="bg-white border-2 border-indigo-200 rounded-2xl p-5 shadow-sm space-y-4">
                        <div class="flex items-center justify-between border-b border-slate-200 pb-3">
                            <div class="flex items-center gap-2.5">
                                <span class="p-2 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-sm">
                                    <i class="fa-solid fa-circle-dot"></i>
                                </span>
                                <div>
                                    <span class="text-[10px] font-bold uppercase tracking-wider text-indigo-700">Línea Base Contractual</span>
                                    <h3 class="text-base font-extrabold text-slate-900">SITUACIÓN ACTUAL (BASE)</h3>
                                </div>
                            </div>
                            <span id="card-actual-viabilidad" class="px-2.5 py-1 rounded-full text-[11px] font-extrabold border bg-emerald-50 text-emerald-800 border-emerald-300 shadow-sm">
                                RENTABLE
                            </span>
                        </div>

                        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                                <span class="text-slate-500 block text-[11px] font-medium">Beneficio Neto</span>
                                <strong id="card-actual-profit" class="text-slate-900 font-mono font-extrabold text-sm sm:text-base">$0</strong>
                            </div>
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                                <span class="text-slate-500 block text-[11px] font-medium">TCE ($/día)</span>
                                <strong id="card-actual-tce" class="text-indigo-700 font-mono font-extrabold text-sm sm:text-base">$0/d</strong>
                            </div>
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                                <span class="text-slate-500 block text-[11px] font-medium">Flete de Venta</span>
                                <strong id="card-actual-freight" class="text-slate-800 font-mono font-bold text-sm">$0.00/MT</strong>
                            </div>
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                                <span class="text-slate-500 block text-[11px] font-medium">Break-Even</span>
                                <strong id="card-actual-breakeven" class="text-amber-800 font-mono font-bold text-sm">$0.00/MT</strong>
                            </div>
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                                <span class="text-slate-500 block text-[11px] font-medium">Margen Neto</span>
                                <strong id="card-actual-margin" class="text-emerald-700 font-mono font-bold text-sm">0.0%</strong>
                            </div>
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                                <span class="text-slate-500 block text-[11px] font-medium">Tiempo en Puerto</span>
                                <strong id="card-actual-portdays" class="text-slate-800 font-mono font-bold text-sm">0.0 d</strong>
                            </div>
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                                <span class="text-slate-500 block text-[11px] font-medium">Buffer Laycan</span>
                                <strong id="card-actual-laycan" class="text-indigo-700 font-mono font-bold text-sm">0.0 d</strong>
                            </div>
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                                <span class="text-slate-500 block text-[11px] font-medium">Coste Búnker</span>
                                <strong id="card-actual-bunker" class="text-slate-800 font-mono font-bold text-sm">$0</strong>
                            </div>
                        </div>
                    </div>

                    <!-- TARJETA DERECHA DINÁMICA: ESCENARIO ACTIVO RECALCULADO EN VIVO CON DELTAS -->
                    <div id="card-sim-container" class="bg-white border-2 border-amber-300 rounded-2xl p-5 shadow-sm space-y-4">
                        <div class="flex items-center justify-between border-b border-slate-200 pb-3">
                            <div class="flex items-center gap-2.5">
                                <span id="card-sim-icon-wrapper" class="p-2 rounded-xl bg-amber-50 text-amber-700 border border-amber-300 text-sm">
                                    <i id="card-sim-icon" class="fa-solid fa-triangle-exclamation"></i>
                                </span>
                                <div>
                                    <span class="text-[10px] font-bold uppercase tracking-wider text-amber-700">Simulación Reactiva DSS</span>
                                    <h3 id="card-sim-title" class="text-base font-extrabold text-slate-900">ESCENARIO RIESGO</h3>
                                </div>
                            </div>
                            <span id="card-sim-viabilidad" class="px-2.5 py-1 rounded-full text-[11px] font-extrabold border bg-amber-50 text-amber-800 border-amber-300 shadow-sm">
                                MODERADO
                            </span>
                        </div>

                        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex flex-col justify-between">
                                <span class="text-slate-500 block text-[11px] font-medium">Beneficio Neto</span>
                                <div>
                                    <strong id="card-sim-profit" class="text-slate-900 font-mono font-extrabold text-sm sm:text-base">$0</strong>
                                    <span id="delta-sim-profit" class="block text-[10px] font-mono font-bold text-rose-600">-$0 (-0%)</span>
                                </div>
                            </div>
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex flex-col justify-between">
                                <span class="text-slate-500 block text-[11px] font-medium">TCE ($/día)</span>
                                <div>
                                    <strong id="card-sim-tce" class="text-amber-800 font-mono font-extrabold text-sm sm:text-base">$0/d</strong>
                                    <span id="delta-sim-tce" class="block text-[10px] font-mono font-bold text-rose-600">-$0/d</span>
                                </div>
                            </div>
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex flex-col justify-between">
                                <span class="text-slate-500 block text-[11px] font-medium">Flete de Venta</span>
                                <div>
                                    <strong id="card-sim-freight" class="text-slate-800 font-mono font-bold text-sm">$0.00/MT</strong>
                                    <span id="delta-sim-freight" class="block text-[10px] font-mono font-bold text-slate-500">+$0.00</span>
                                </div>
                            </div>
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex flex-col justify-between">
                                <span class="text-slate-500 block text-[11px] font-medium">Break-Even</span>
                                <div>
                                    <strong id="card-sim-breakeven" class="text-amber-800 font-mono font-bold text-sm">$0.00/MT</strong>
                                    <span id="delta-sim-breakeven" class="block text-[10px] font-mono font-bold text-rose-600">+$0.00/MT</span>
                                </div>
                            </div>
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex flex-col justify-between">
                                <span class="text-slate-500 block text-[11px] font-medium">Margen Neto</span>
                                <div>
                                    <strong id="card-sim-margin" class="text-amber-800 font-mono font-bold text-sm">0.0%</strong>
                                    <span id="delta-sim-margin" class="block text-[10px] font-mono font-bold text-rose-600">-0.0%</span>
                                </div>
                            </div>
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex flex-col justify-between">
                                <span class="text-slate-500 block text-[11px] font-medium">Tiempo en Puerto</span>
                                <div>
                                    <strong id="card-sim-portdays" class="text-slate-800 font-mono font-bold text-sm">0.0 d</strong>
                                    <span id="delta-sim-portdays" class="block text-[10px] font-mono font-bold text-amber-700">+0.0 d</span>
                                </div>
                            </div>
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex flex-col justify-between">
                                <span class="text-slate-500 block text-[11px] font-medium">Buffer Laycan</span>
                                <div>
                                    <strong id="card-sim-laycan" class="text-indigo-700 font-mono font-bold text-sm">0.0 d</strong>
                                    <span id="delta-sim-laycan" class="block text-[10px] font-mono font-bold text-rose-600">-0.0 d</span>
                                </div>
                            </div>
                            <div class="bg-slate-50 p-2.5 rounded-xl border border-slate-200 flex flex-col justify-between">
                                <span class="text-slate-500 block text-[11px] font-medium">Coste Búnker</span>
                                <div>
                                    <strong id="card-sim-bunker" class="text-slate-800 font-mono font-bold text-sm">$0</strong>
                                    <span id="delta-sim-bunker" class="block text-[10px] font-mono font-bold text-rose-600">+$0</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </section>

                <!-- NIVEL 3: TABLA DE DESVIACIONES DINÁMICA (ENFRENTAMIENTO Y MATRIZ COMPARATIVA) -->
                <section id="panel-comparativo-dss" class="space-y-4">
                    <div id="dss-comparativa-header" class="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div class="flex items-center gap-3">
                            <span class="p-2.5 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-200 text-lg">
                                <i class="fa-solid fa-code-compare"></i>
                            </span>
                            <div>
                                <h2 class="text-sm md:text-base font-bold text-slate-800 flex items-center gap-2">
                                    <span>Comparativa de Escenarios: Situación Actual vs</span>
                                    <span id="label-comparativa-active-scenario" class="text-indigo-700">Situación Óptima</span>
                                    <span id="badge-comparativa-mode" class="px-2 py-0.5 rounded text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300">
                                        FRENTE A FRENTE
                                    </span>
                                </h2>
                                <p class="text-xs text-slate-500 mt-0.5">
                                    Análisis cara a cara de desviaciones operativas, financieras y de plancha.
                                </p>
                            </div>
                        </div>
                    </div>

                    <!-- TABLA DINÁMICA: INDIVIDUAL (3 COLUMNAS) O MATRICIAL (5 COLUMNAS EN COMPARATIVA) -->
                    <div id="dss-tabla-comparativa-container" class="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
                        <div id="dss-tabla-individual-wrapper">
                            <table class="w-full text-left text-xs border-collapse" id="table-comparativa-dss">
                                <thead>
                                    <tr class="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-600 border-b border-slate-200" id="table-comparativa-thead-tr">
                                        <th scope="col" class="py-3 px-4 font-bold text-slate-700 w-1/3">Métrica</th>
                                        <th scope="col" class="py-3 px-4 font-bold text-indigo-700 w-1/3 bg-indigo-50/60 border-l border-slate-200">
                                            <div class="flex items-center justify-between">
                                                <span class="flex items-center gap-1.5">
                                                    <i class="fa-solid fa-circle-dot text-indigo-600 text-[10px]"></i>
                                                    <span>Situación Actual</span>
                                                </span>
                                                <span class="text-[9px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold">Línea Base</span>
                                            </div>
                                        </th>
                                        <th scope="col" class="py-3 px-4 font-bold text-emerald-700 w-1/3 bg-emerald-50/60 border-l border-slate-200" id="th-col-scenario">
                                            <div class="flex items-center justify-between">
                                                <span class="flex items-center gap-1.5">
                                                    <i class="fa-solid fa-wand-magic-sparkles text-emerald-600 text-[10px]"></i>
                                                    <span id="th-scenario-name">Situación Óptima</span>
                                                </span>
                                                <span id="th-scenario-tag" class="text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold">Recomendación DSS</span>
                                            </div>
                                        </th>
                                    </tr>
                                </thead>
                                <tbody class="divide-y divide-slate-200 text-slate-700" id="table-comparativa-tbody">
                                    <!-- FILA 1: MARGEN DE LAYCAN (DÍAS) -->
                                    <tr class="hover:bg-slate-50/70 transition-colors">
                                        <td class="py-3.5 px-4 font-semibold align-top">
                                            <div class="flex items-center gap-2 text-slate-800 font-bold">
                                                <i class="fa-solid fa-calendar-day text-red-500"></i>
                                                <span>Margen de Laycan (días)</span>
                                            </div>
                                            <div class="text-[10px] text-slate-500 mt-1">
                                                Buffer neto de seguridad entre llegada estimada (ETA) y fecha de cancelación (Cancelling Date).
                                            </div>
                                        </td>
                                        <td class="py-3.5 px-4 bg-indigo-50/20 border-l border-slate-200 align-top" id="col-actual-laycan">
                                            <div class="space-y-1">
                                                <div class="flex items-center justify-between">
                                                    <span class="text-slate-500 text-[11px]">Buffer de Seguridad:</span>
                                                    <strong id="cmp-actual-buffer" class="font-bold text-amber-700 text-sm">--</strong>
                                                </div>
                                                <div class="flex items-center justify-between text-[11px] text-slate-500">
                                                    <span>Días Restantes Laycan:</span>
                                                    <span id="cmp-actual-laycan-days" class="text-slate-700 font-mono">--</span>
                                                </div>
                                                <div class="flex items-center justify-between text-[11px] text-slate-500">
                                                    <span>Cancelling Date:</span>
                                                    <span id="cmp-actual-cancelling-date" class="text-slate-700 font-mono font-semibold">--</span>
                                                </div>
                                            </div>
                                        </td>
                                        <td class="py-3.5 px-4 bg-emerald-50/20 border-l border-slate-200 align-top" id="col-optimo-laycan">
                                            <div class="space-y-1">
                                                <div class="flex items-center justify-between">
                                                    <span class="text-slate-500 text-[11px]">Buffer de Seguridad:</span>
                                                    <div class="flex items-center gap-1.5">
                                                        <strong id="cmp-optimo-buffer" class="font-bold text-emerald-700 text-sm">--</strong>
                                                        <span id="cmp-delta-buffer" class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">+0 d</span>
                                                    </div>
                                                </div>
                                                <div class="flex items-center justify-between text-[11px] text-slate-500">
                                                    <span>Días Restantes Laycan:</span>
                                                    <span id="cmp-optimo-laycan-days" class="text-emerald-700 font-mono font-semibold">--</span>
                                                </div>
                                                <div class="flex items-center justify-between text-[11px] text-slate-500">
                                                    <span>Cancelling Date Sugerida:</span>
                                                    <span id="cmp-optimo-cancelling-date" class="text-emerald-700 font-mono font-bold">--</span>
                                                </div>
                                            </div>
                                        </td>
                                    </tr>

                                    <!-- FILA 2: RITMO DE OPERACIONES (MT/DÍA) -->
                                    <tr class="hover:bg-slate-50/70 transition-colors">
                                        <td class="py-3.5 px-4 font-semibold align-top">
                                            <div class="flex items-center gap-2 text-slate-800 font-bold">
                                                <i class="fa-solid fa-boxes-packing text-amber-500"></i>
                                                <span>Ritmo de Operaciones (MT/día)</span>
                                            </div>
                                            <div class="text-[10px] text-slate-500 mt-1">
                                                Velocidades de carga en origen (POL) y descarga en destino (POD) y su impacto en días de puerto.
                                            </div>
                                        </td>
                                        <td class="py-3.5 px-4 bg-indigo-50/20 border-l border-slate-200 align-top" id="col-actual-ritmos">
                                            <div class="space-y-1">
                                                <div class="flex items-center justify-between">
                                                    <span class="text-slate-500 text-[11px]">Ritmo Carga (POL):</span>
                                                    <strong id="cmp-actual-loadrate" class="font-bold text-slate-800 text-xs">-- MT/d</strong>
                                                </div>
                                                <div class="flex items-center justify-between">
                                                    <span class="text-slate-500 text-[11px]">Ritmo Descarga (POD):</span>
                                                    <strong id="cmp-actual-dischargerate" class="font-bold text-slate-800 text-xs">-- MT/d</strong>
                                                </div>
                                                <div class="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200">
                                                    <span>Total Port Days:</span>
                                                    <span id="cmp-actual-portdays" class="text-amber-700 font-bold font-mono">-- d</span>
                                                </div>
                                            </div>
                                        </td>
                                        <td class="py-3.5 px-4 bg-emerald-50/20 border-l border-slate-200 align-top" id="col-optimo-ritmos">
                                            <div class="space-y-1">
                                                <div class="flex items-center justify-between">
                                                    <span class="text-slate-500 text-[11px]">Ritmo Carga Simulado:</span>
                                                    <div class="flex items-center gap-1.5">
                                                        <strong id="cmp-optimo-loadrate" class="font-bold text-emerald-700 text-xs">-- MT/d</strong>
                                                        <span id="badge-delta-loadrate" class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">+30%</span>
                                                    </div>
                                                </div>
                                                <div class="flex items-center justify-between">
                                                    <span class="text-slate-500 text-[11px]">Ritmo Descarga Simulado:</span>
                                                    <div class="flex items-center gap-1.5">
                                                        <strong id="cmp-optimo-dischargerate" class="font-bold text-emerald-700 text-xs">-- MT/d</strong>
                                                        <span id="badge-delta-dischargerate" class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">+30%</span>
                                                    </div>
                                                </div>
                                                <div class="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200">
                                                    <span>Total Port Days Simulados:</span>
                                                    <div class="flex items-center gap-1.5">
                                                        <span id="cmp-optimo-portdays" class="text-emerald-700 font-bold font-mono">-- d</span>
                                                        <span id="cmp-delta-portdays" class="text-[10px] font-bold text-emerald-800">(-0 d)</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                    </tr>

                                    <!-- FILA 3: RENTABILIDAD (MARGEN BRUTO / BENEFICIO) -->
                                    <tr class="hover:bg-slate-50/70 transition-colors">
                                        <td class="py-3.5 px-4 font-semibold align-top">
                                            <div class="flex items-center gap-2 text-slate-800 font-bold">
                                                <i class="fa-solid fa-chart-line text-emerald-600"></i>
                                                <span>Rentabilidad (Margen Bruto / Beneficio)</span>
                                            </div>
                                            <div class="text-[10px] text-slate-500 mt-1">
                                                Margen porcentual sobre flete cotizado, reducción de costes Break-Even y beneficio neto global.
                                            </div>
                                        </td>
                                        <td class="py-3.5 px-4 bg-indigo-50/20 border-l border-slate-200 align-top" id="col-actual-rentabilidad">
                                            <div class="space-y-1">
                                                <div class="flex items-center justify-between">
                                                    <span class="text-slate-500 text-[11px]">Margen Bruto (%):</span>
                                                    <strong id="cmp-actual-margen" class="font-bold text-indigo-700 text-sm">--%</strong>
                                                </div>
                                                <div class="flex items-center justify-between text-[11px] text-slate-500">
                                                    <span>Break-Even Unitario:</span>
                                                    <span id="cmp-actual-breakeven" class="text-slate-700 font-mono">$0.00 / MT</span>
                                                </div>
                                                <div class="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200">
                                                    <span>Beneficio Estimado:</span>
                                                    <strong id="cmp-actual-beneficio" class="text-slate-800 font-mono">$0</strong>
                                                </div>
                                            </div>
                                        </td>
                                        <td class="py-3.5 px-4 bg-emerald-50/20 border-l border-slate-200 align-top" id="col-optimo-rentabilidad">
                                            <div class="space-y-1">
                                                <div class="flex items-center justify-between">
                                                    <span class="text-slate-500 text-[11px]">Margen Bruto (%):</span>
                                                    <div class="flex items-center gap-1.5">
                                                        <strong id="cmp-optimo-margen" class="font-bold text-emerald-700 text-sm">--%</strong>
                                                        <span id="cmp-delta-margen" class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300">+0%</span>
                                                    </div>
                                                </div>
                                                <div class="flex items-center justify-between text-[11px] text-slate-500">
                                                    <span>Break-Even Unitario Simulado:</span>
                                                    <div class="flex items-center gap-1.5">
                                                        <span id="cmp-optimo-breakeven" class="text-emerald-700 font-mono font-bold">$0.00 / MT</span>
                                                        <span id="badge-delta-breakeven" class="text-[9px] font-bold px-1 py-0.5 rounded bg-emerald-100 text-emerald-800">-10%</span>
                                                    </div>
                                                </div>
                                                <div class="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200">
                                                    <span>Beneficio Estimado Simulado:</span>
                                                    <div class="flex items-center gap-1.5">
                                                        <strong id="cmp-optimo-beneficio" class="text-emerald-700 font-mono font-bold">$0</strong>
                                                        <span id="cmp-delta-beneficio" class="text-[10px] font-bold text-emerald-800">(+$0)</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                    </tr>

                                    <!-- FILA 4: TIME CHARTER EQUIVALENT (TCE $/DÍA) Y BÚNKER -->
                                    <tr class="hover:bg-slate-50/70 transition-colors">
                                        <td class="py-3.5 px-4 font-semibold align-top">
                                            <div class="flex items-center gap-2 text-slate-800 font-bold">
                                                <i class="fa-solid fa-gauge-high text-indigo-600"></i>
                                                <span>Rendimiento Diario (TCE & Búnker)</span>
                                            </div>
                                            <div class="text-[10px] text-slate-500 mt-1">
                                                Retorno neto diario del buque descontando combustible y gastos de escala.
                                            </div>
                                        </td>
                                        <td class="py-3.5 px-4 bg-indigo-50/20 border-l border-slate-200 align-top">
                                            <div class="space-y-1">
                                                <div class="flex items-center justify-between">
                                                    <span class="text-slate-500 text-[11px]">TCE Diario:</span>
                                                    <strong id="cmp-actual-tce" class="font-bold text-indigo-800 text-sm">$0 / día</strong>
                                                </div>
                                                <div class="flex items-center justify-between text-[11px] text-slate-500">
                                                    <span>Coste Búnker Total:</span>
                                                    <span id="cmp-actual-bunker" class="text-slate-700 font-mono">$0</span>
                                                </div>
                                            </div>
                                        </td>
                                        <td class="py-3.5 px-4 bg-emerald-50/20 border-l border-slate-200 align-top">
                                            <div class="space-y-1">
                                                <div class="flex items-center justify-between">
                                                    <span class="text-slate-500 text-[11px]">TCE Diario Simulado:</span>
                                                    <div class="flex items-center gap-1.5">
                                                        <strong id="cmp-optimo-tce" class="font-bold text-emerald-700 text-sm">$0 / día</strong>
                                                        <span id="cmp-delta-tce" class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">+$0/d</span>
                                                    </div>
                                                </div>
                                                <div class="flex items-center justify-between text-[11px] text-slate-500">
                                                    <span>Coste Búnker Simulado:</span>
                                                    <div class="flex items-center gap-1.5">
                                                        <span id="cmp-optimo-bunker" class="text-emerald-700 font-mono font-bold">$0</span>
                                                        <span id="cmp-delta-bunker" class="text-[10px] font-bold text-slate-500">+$0</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                        <div id="dss-tabla-matriz-wrapper" class="hidden"></div>
                    </div>
                </section>

                <!-- NIVEL 4: MOTOR DE RECOMENDACIONES COMERCIALES (ALGORITMO DSS) REACTIVO -->
                <section class="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
                    <div class="flex items-center justify-between border-b border-slate-200 pb-4">
                        <div>
                            <h2 class="text-xl font-bold text-slate-900 flex items-center gap-2">
                                <span>🎯 Motor de Recomendaciones Comerciales (Algoritmo DSS)</span>
                            </h2>
                            <p class="text-xs text-slate-500">
                                Directivas automáticas y cláusulas protectoras recalculadas según el nivel de estrés activo.
                            </p>
                        </div>
                        <span class="px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-indigo-700 border border-indigo-200 font-mono">
                            DSS Reactive Directives
                        </span>
                    </div>

                    <!-- 3 TARJETAS CLARAS Y DINÁMICAS ABAJO -->
                    <div class="grid grid-cols-1 md:grid-cols-3 gap-4" id="dss-directive-cards-grid">
                        <!-- TARJETA 1: ALERTA DE DEMURRAGE -->
                        <div class="bg-amber-50/60 border border-amber-200 rounded-xl p-4 shadow-sm space-y-2.5" id="dss-card-demurrage">
                            <div class="flex items-center justify-between">
                                <span class="text-xs font-bold uppercase tracking-wider text-amber-800 flex items-center gap-1.5">
                                    <i class="fa-solid fa-clock-rotate-left"></i>
                                    <span>Alerta de Demurrage</span>
                                </span>
                                <span id="dss-demurrage-badge" class="px-2 py-0.5 rounded text-[10px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300 font-mono">
                                    0.0 d Exp.
                                </span>
                            </div>
                            <h4 id="dss-demurrage-title" class="text-sm font-bold text-slate-900">Sin Exposición a Demurrage</h4>
                            <div class="text-xs text-slate-700 space-y-1">
                                <p id="dss-demurrage-desc" class="text-slate-600 leading-relaxed text-[11px]">
                                    Tiempo de plancha protegido dentro de los ritmos nominales.
                                </p>
                                <div class="pt-2 border-t border-amber-200 flex justify-between font-mono text-[11px]">
                                    <span class="text-slate-600">Tarifa Sugerida:</span>
                                    <strong id="dss-demurrage-rate" class="text-amber-800">$24,000 / día</strong>
                                </div>
                            </div>
                        </div>

                        <!-- TARJETA 2: FLETE DE SEGURIDAD -->
                        <div class="bg-indigo-50/60 border border-indigo-200 rounded-xl p-4 shadow-sm space-y-2.5" id="dss-card-security-freight">
                            <div class="flex items-center justify-between">
                                <span class="text-xs font-bold uppercase tracking-wider text-indigo-800 flex items-center gap-1.5">
                                    <i class="fa-solid fa-shield-halved"></i>
                                    <span>Flete de Seguridad</span>
                                </span>
                                <span id="dss-protection-spread-badge" class="px-2 py-0.5 rounded text-[10px] font-extrabold bg-indigo-100 text-indigo-800 border border-indigo-200 font-mono">
                                    +$0.00/MT
                                </span>
                            </div>
                            <h4 id="dss-protection-title" class="text-sm font-bold text-slate-900">Flete Mínimo de Protección</h4>
                            <div class="text-xs text-slate-700 space-y-1">
                                <p id="dss-protection-desc" class="text-slate-600 leading-relaxed text-[11px]">
                                    Tarifa requerida para no entrar en pérdidas bajo este nivel de estrés.
                                </p>
                                <div class="pt-2 border-t border-indigo-200 flex justify-between font-mono text-[11px]">
                                    <span class="text-slate-600">Flete Mínimo:</span>
                                    <strong id="dss-protection-freight" class="text-emerald-700 font-bold">$0.00 / MT</strong>
                                </div>
                            </div>
                        </div>

                        <!-- TARJETA 3: CLÁUSULA RECOMENDADA -->
                        <div class="bg-teal-50/60 border border-teal-200 rounded-xl p-4 shadow-sm space-y-2.5" id="dss-card-bimco-clause">
                            <div class="flex items-center justify-between">
                                <span class="text-xs font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5">
                                    <i class="fa-solid fa-file-signature"></i>
                                    <span>Cláusula Recomendada</span>
                                </span>
                                <span id="dss-clause-badge" class="px-2 py-0.5 rounded text-[10px] font-extrabold bg-teal-100 text-teal-800 border border-teal-200 font-mono">
                                    PROTECTORA
                                </span>
                            </div>
                            <h4 id="dss-clause-name" class="text-sm font-bold text-slate-900">BIMCO Standard Laytime Clause</h4>
                            <p id="dss-clause-text" class="text-slate-600 leading-relaxed text-[11px]">
                                Laytime 12 hours after Notice of Readiness tendered within office hours SHEX UU.
                            </p>
                        </div>
                    </div>

                    <!-- RESUMEN MADRE Y CONTENEDOR AUXILIAR DINÁMICO -->
                    <div id="tarjeta-resumen-auditoria-madre" class="hidden"></div>
                    <div id="contenedor-recomendaciones" class="space-y-2 text-xs"></div>
                </section>

                <!-- DISTRIBUCIÓN DE TIEMPO OPERATIVO (PUERTO VS NAVEGACIÓN) -->
                <section class="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4">
                    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 pb-4">
                        <div>
                            <h2 class="text-lg font-bold text-slate-900 flex items-center gap-2">
                                <span>⏱️ Distribución de Tiempo Operativo (Puerto vs Navegación)</span>
                            </h2>
                            <p class="text-xs text-slate-500">
                                Exposición portuaria (Port Days) frente a días efectivos de navegación (Sea Days).
                            </p>
                        </div>
                        <div class="flex items-center gap-4 text-xs font-semibold">
                            <div class="flex items-center gap-1.5">
                                <span class="w-3 h-3 rounded-full bg-amber-500 inline-block"></span>
                                <span class="text-slate-700">Días en Puerto: <span id="label-port-days-count" class="text-amber-700 font-bold">0</span> d (<span id="label-port-pct" class="text-amber-700 font-bold">0%</span>)</span>
                            </div>
                            <div class="flex items-center gap-1.5">
                                <span class="w-3 h-3 rounded-full bg-indigo-600 inline-block"></span>
                                <span class="text-slate-700">Días Navegando: <span id="label-sea-days-count" class="text-indigo-700 font-bold">0</span> d (<span id="label-sea-pct" class="text-indigo-700 font-bold">0%</span>)</span>
                            </div>
                        </div>
                    </div>

                    <div class="space-y-2">
                        <div class="w-full bg-slate-100 h-6 rounded-full overflow-hidden flex border border-slate-200 shadow-inner">
                            <div id="bar-port" class="bg-amber-500 h-full text-[11px] font-extrabold text-slate-950 flex items-center justify-center transition-all duration-500" style="width: 50%;">
                                50% Puerto
                            </div>
                            <div id="bar-sea" class="bg-indigo-600 h-full text-[11px] font-extrabold text-white flex items-center justify-center transition-all duration-500" style="width: 50%;">
                                50% Mar
                            </div>
                        </div>
                        <div id="diagnostico-tiempo" class="text-xs text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-200 flex items-center justify-between">
                            <span>Análisis de ratio operativo actualizado.</span>
                        </div>
                    </div>
                </section>

                <!-- OFFCANVAS DE AUDITORÍA MADRE -->
                <div id="madre-offcanvas-backdrop" class="fixed inset-0 z-[9999] hidden overflow-y-auto bg-slate-900/80 backdrop-blur-sm" onclick="cerrarAuditoriaMadreOffcanvas()">
                    <div class="flex justify-center items-start w-full min-h-screen p-4 sm:p-6 lg:p-8">
                        <article id="madre-offcanvas-panel" class="w-full max-w-4xl min-w-0 bg-white shadow-xl rounded-xl mx-auto my-4 p-4 sm:p-8 flex flex-col font-sans" onclick="event.stopPropagation()" aria-label="Auditoría Estratégica MADRE" role="dialog" aria-modal="true">
                            <header class="bg-white border-b border-gray-200 px-6 py-4 flex items-center justify-between shrink-0">
                                <div class="flex items-center gap-3">
                                    <span class="p-2.5 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 text-lg">
                                        <i class="fa-solid fa-shield-halved"></i>
                                    </span>
                                    <div>
                                        <h3 class="text-base font-bold text-slate-900">Auditoría Estratégica MADRE</h3>
                                        <p class="text-xs text-gray-500">Dictamen Ejecutivo Corporativo & Propuesta de Optimización</p>
                                    </div>
                                </div>
                                <button type="button" id="btn-cerrar-auditoria-offcanvas" onclick="cerrarAuditoriaMadreOffcanvas()" class="p-2 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg transition-colors cursor-pointer" aria-label="Cerrar panel">
                                    <i class="fa-solid fa-xmark text-lg"></i>
                                </button>
                            </header>

                            <div id="madre-offcanvas-body" class="py-6 space-y-6 text-slate-900 bg-white break-words">
                                <div id="madre-offcanvas-veredicto-container" class="p-4 rounded-xl border border-gray-200 bg-slate-50 flex items-center justify-between">
                                    <div>
                                        <span class="text-[10px] font-bold uppercase tracking-wider text-gray-500">Dictamen General</span>
                                        <div id="madre-offcanvas-veredicto-val" class="text-base font-bold text-slate-900 mt-0.5">--</div>
                                    </div>
                                    <div id="madre-offcanvas-veredicto-badge" class="px-3 py-1 rounded-full text-xs font-bold bg-white border border-gray-200 shadow-sm">
                                        --
                                    </div>
                                </div>

                                <div class="space-y-2">
                                    <h4 class="text-xs font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5">
                                        <i class="fa-solid fa-file-lines"></i>
                                        <span>Reporte Estratégico</span>
                                    </h4>
                                    <div id="madre-offcanvas-reporte" class="text-sm text-gray-800 leading-relaxed bg-white border border-gray-200 rounded-xl p-4 shadow-sm whitespace-pre-line"></div>
                                </div>

                                <div class="space-y-2">
                                    <h4 class="text-xs font-bold uppercase tracking-wider text-rose-700 flex items-center gap-1.5">
                                        <i class="fa-solid fa-triangle-exclamation"></i>
                                        <span>Variables Perjudiciales Identificadas</span>
                                    </h4>
                                    <div id="madre-offcanvas-variables" class="flex flex-wrap gap-2"></div>
                                </div>

                                <div class="space-y-3">
                                    <h4 class="text-xs font-bold uppercase tracking-wider text-teal-800 flex items-center gap-1.5">
                                        <i class="fa-solid fa-arrows-split-up-and-left"></i>
                                        <span>Recomendaciones Estratégicas</span>
                                    </h4>
                                    <div id="madre-offcanvas-recomendaciones" class="space-y-3"></div>
                                </div>
                            </div>

                            <footer class="bg-slate-50 border-t border-gray-200 p-4 shrink-0">
                                <div id="container-control-flete-auditoria" class="mb-3.5 p-3.5 bg-white border-2 border-teal-600/40 rounded-xl shadow-sm space-y-2">
                                    <div class="flex items-center justify-between">
                                        <label for="input-audit-final-freight" class="text-xs font-bold text-teal-900 flex items-center gap-1.5 uppercase tracking-wide">
                                            <i class="fa-solid fa-money-bill-wave text-teal-600"></i>
                                            <span>Flete Final Acordado / All-In Gross ($/MT)</span>
                                        </label>
                                        <span class="text-[10px] font-semibold text-teal-700 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded">
                                            Fixture Recap & Reporte
                                        </span>
                                    </div>
                                    <div class="flex items-center gap-2">
                                        <div class="relative flex-1">
                                            <span class="absolute inset-y-0 left-0 pl-3 flex items-center text-teal-700 font-bold text-sm select-none">$</span>
                                            <input type="number" step="0.01" id="input-audit-final-freight" class="w-full pl-7 pr-16 py-2 bg-slate-50 border border-teal-500/50 rounded-lg text-teal-950 font-extrabold text-base focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500 transition-all" placeholder="0.00" oninput="onAuditFinalFreightChange(this.value)">
                                            <span class="absolute inset-y-0 right-0 pr-3 flex items-center text-gray-500 text-xs font-semibold select-none">/ MT</span>
                                        </div>
                                        <button type="button" id="btn-reset-audit-freight" onclick="restablecerFleteAuditoria()" title="Restablecer al flete calculado" class="px-2.5 py-2 text-xs font-bold text-teal-800 bg-teal-100 hover:bg-teal-200 border border-teal-300 rounded-lg transition-colors cursor-pointer flex items-center gap-1">
                                            <i class="fa-solid fa-rotate-left"></i>
                                            <span>Reset</span>
                                        </button>
                                    </div>
                                </div>
                                <button type="button" id="btn-fixture-recap-opcion-b" onclick="generarFixtureRecapOpcionB()" class="w-full py-3 px-4 bg-teal-800 hover:bg-teal-700 text-white font-bold text-sm rounded-lg shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer">
                                    <i class="fa-solid fa-file-contract text-teal-200"></i>
                                    <span>Imprimir Fixture Recap Estratégico (Opción B)</span>
                                </button>
                            </footer>
                        </article>
                    </div>
                </div>

            </div>
        </div>
    </div>
</div>
`;

const DSS_EMPTY_STATE_TEMPLATE = `
    <strong class="block text-base text-slate-800 font-semibold" data-compat='class="text-white font-semibold"'>
        Esperando datos de ruta
    </strong>
    <span class="mt-2 block text-slate-600" data-compat='class="text-gray-300"'>
        Define POL, POD y cantidad de carga en Mapa o Calculadora para activar Decisiones.
    </span>
`;

function renderDecisionSupportEmptyState() {
    const emptyState = document.getElementById("dss-empty-state");
    if (emptyState) emptyState.innerHTML = DSS_EMPTY_STATE_TEMPLATE;
}

function hydrateDecisionSupportState() {
    window.requestAnimationFrame(() => {
        if (typeof window.syncDecisionesFromCalculator === "function") {
            window.syncDecisionesFromCalculator();
            return;
        }
        window.actualizarDesdeFormulario?.();
    });
}

// Escuchar actualizaciones de ruta y cálculo en tiempo real
if (typeof window !== "undefined") {
    if (!window.__dssVoyageCalculatedListenerInstalled) {
        window.__dssVoyageCalculatedListenerInstalled = true;
        const onVoyageUpdated = (event) => {
            const detail = event?.detail || window.activeVoyage || window.State || {};
            if (typeof window.syncDecisionesFromCalculator === "function") {
                window.syncDecisionesFromCalculator();
            } else if (typeof window.actualizarDesdeFormulario === "function") {
                window.actualizarDesdeFormulario();
            }
        };
        window.addEventListener("voyageCalculated", onVoyageUpdated);
        window.addEventListener("CALCULATION_EVENT", onVoyageUpdated);
        window.addEventListener("AUTO_FLOW_CALCULATIONS_READY", onVoyageUpdated);
    }
}

export function mountDecisionSupportModule(container) {
    if (!container || container.dataset.dssMounted === "true") return container;

    container.innerHTML = DECISION_SUPPORT_TEMPLATE;
    container.dataset.dssMounted = "true";
    initializeDssPanel(container);
    renderDecisionSupportEmptyState();
    hydrateDecisionSupportState();
    return container;
}

/**
 * =========================================================================
 * GESTIÓN DE ESCENARIOS Y REACTIVIDAD EN VIVO (MODO SANDBOX)
 * =========================================================================
 */

export function toggleAccordion(nombre) {
    const body = document.getElementById(`body-accordion-${nombre}`);
    const icon = document.getElementById(`icon-accordion-${nombre}`);
    if (!body) return;
    const isHidden = body.classList.contains('hidden');
    body.classList.toggle('hidden', !isHidden);
    if (icon) icon.classList.toggle('rotate-180', isHidden);
}

export function toggleParametros() {
    const panel = document.getElementById('panel-parametros');
    const icon = document.getElementById('icon-toggle-parametros');
    if (!panel) return;
    const isHidden = panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !isHidden);
    if (icon) {
        icon.classList.toggle('rotate-180', isHidden);
    }
}

export function onStressControlInput() {
    const congestion = parseFloat(document.getElementById('stress-input-congestion')?.value) || 0;
    const rate = parseFloat(document.getElementById('stress-input-rate')?.value) || 0;
    const bunker = parseFloat(document.getElementById('stress-input-bunker')?.value) || 0;
    const freight = parseFloat(document.getElementById('stress-input-freight')?.value) || null;

    const activeType = (typeof window !== 'undefined' && window.dssActiveScenario) || 'actual';
    if (!window.dssCustomStressOverrides) window.dssCustomStressOverrides = {};
    window.dssCustomStressOverrides[activeType] = {
        congestionDays: congestion,
        rateVariationPct: rate,
        bunkerVariationPct: bunker,
        targetFreight: freight
    };

    actualizarBadgeResumenEstres(congestion, rate, bunker);
    recalcularEscenarioActivo();
}

export function restablecerAjustesEstres() {
    const activeType = (typeof window !== 'undefined' && window.dssActiveScenario) || 'actual';
    if (window.dssCustomStressOverrides) {
        delete window.dssCustomStressOverrides[activeType];
    }
    const def = SCENARIO_DEFAULTS[activeType] || SCENARIO_DEFAULTS.actual;
    const setVal = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.value = v;
    };
    setVal('stress-input-congestion', def.congestionDays);
    setVal('stress-input-rate', def.rateVariationPct);
    setVal('stress-input-bunker', def.bunkerVariationPct);
    setVal('stress-input-freight', '');

    actualizarBadgeResumenEstres(def.congestionDays, def.rateVariationPct, def.bunkerVariationPct);
    recalcularEscenarioActivo();
}

function actualizarBadgeResumenEstres(congestion, rate, bunker) {
    const badge = document.getElementById('badge-stress-summary');
    if (!badge) return;
    const signC = congestion >= 0 ? `+${congestion.toFixed(1)}d` : `${congestion.toFixed(1)}d`;
    const signR = rate >= 0 ? `+${rate.toFixed(0)}%` : `${rate.toFixed(0)}%`;
    const signB = bunker >= 0 ? `+${bunker.toFixed(0)}%` : `${bunker.toFixed(0)}%`;
    badge.textContent = `Congestión ${signC} | Ritmo ${signR} | Búnker ${signB}`;
}

export function recalcularEscenarioActivo() {
    const activeType = (typeof window !== 'undefined' && window.dssActiveScenario) || 'actual';
    cargarEscenario(activeType);
}

export function cargarEscenario(tipo) {
    const activeType = tipo === 'equilibrado' ? 'alerta' : (tipo || 'actual');
    if (typeof window !== 'undefined') {
        window.dssActiveScenario = activeType;
    }

    const baseRaw = (typeof window !== 'undefined' && typeof window.getDSSCurrentState === 'function')
        ? window.getDSSCurrentState()
        : ((typeof window !== 'undefined' && (window.dssBaseActualState || window.dssFormState)) || {});

    // En caso de modo Comparativa matricial completa:
    if (activeType === 'comparativa') {
        renderizarModoComparativaMatricial(baseRaw);
        actualizarEstiloBotonesEscenario('comparativa');
        return;
    }

    // Modo escenario individual
    const overrides = (typeof window !== 'undefined' && window.dssCustomStressOverrides?.[activeType]) || null;
    const resScenario = calculateScenario(baseRaw, activeType, overrides);
    const resActual = calculateScenario(baseRaw, 'actual');

    // Sincronizar inputs de estrés con los valores del escenario activo
    const p = resScenario.stressParams;
    const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val;
    };
    setVal('stress-input-congestion', p.congestionDays);
    setVal('stress-input-rate', p.rateVariationPct);
    setVal('stress-input-bunker', p.bunkerVariationPct);
    if (p.targetFreight && activeType === 'optimo') {
        setVal('stress-input-freight', p.targetFreight.toFixed(2));
    }
    actualizarBadgeResumenEstres(p.congestionDays, p.rateVariationPct, p.bunkerVariationPct);

    // Guardar en simulación aislada (Sandbox)
    if (typeof window !== 'undefined') {
        window.dssSimulationState = {
            ...resScenario.metrics,
            scenario: activeType,
            stressParams: resScenario.stressParams,
            deltas: resScenario.deltas,
            viabilidad: resScenario.viabilidad
        };
    }

    // Renderizar los 4 niveles
    renderizarTarjetasComparativas(resScenario, resActual);
    renderizarTablaComparativaIndividual(resScenario, resActual);
    renderizarDirectivasComerciales(resScenario);
    actualizarEstiloBotonesEscenario(activeType);

    const isEn = typeof window !== 'undefined' && (
        (typeof window.getActiveLanguage === 'function' && (window.getActiveLanguage() === 'en' || window.getActiveLanguage() === 'fr')) ||
        (typeof getActiveLanguage === 'function' && (getActiveLanguage() === 'en' || getActiveLanguage() === 'fr')) ||
        window.__SEACHARTER_LANG__ === 'en' || window.__SEACHARTER_LANG__ === 'fr' ||
        (typeof localStorage !== 'undefined' && (localStorage.getItem('seacharter_lang') === 'en' || localStorage.getItem('seacharter_lang') === 'fr'))
    );
    if (isEn && typeof window.applyStaticEnglishToDom === 'function') {
        const container = document.getElementById('dss-panel-content') || document.getElementById('panel-comparativo-dss') || document.getElementById('view-decisiones');
        if (container) {
            window.applyStaticEnglishToDom(container);
        }
    }
}

export function cargarEscenarioRiesgo() {
    return cargarEscenario('riesgo');
}
export function cargarEscenarioAlerta() {
    return cargarEscenario('alerta');
}
export function cargarEscenarioOptimo() {
    return cargarEscenario('optimo');
}
export function cargarEscenarioEquilibrado() {
    return cargarEscenario('alerta');
}

export function actualizarEstiloBotonesEscenario(tipo) {
    const active = tipo === 'equilibrado' ? 'alerta' : (tipo || 'actual');
    const buttons = {
        actual: document.getElementById('btn-tab-actual'),
        riesgo: document.getElementById('btn-tab-riesgo'),
        alerta: document.getElementById('btn-tab-alerta'),
        optimo: document.getElementById('btn-tab-optimo'),
        comparativa: document.getElementById('btn-tab-comparativa')
    };

    const baseClasses = 'px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 text-slate-700 hover:bg-white hover:text-slate-900 border border-transparent cursor-pointer';

    Object.entries(buttons).forEach(([key, btn]) => {
        if (!btn) return;
        if (key === active) {
            if (key === 'actual') {
                btn.className = 'px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 shadow-sm text-indigo-800 bg-white border border-indigo-300 cursor-pointer';
            } else if (key === 'riesgo') {
                btn.className = 'px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 shadow-sm text-amber-900 bg-amber-50 border border-amber-300 cursor-pointer';
            } else if (key === 'alerta') {
                btn.className = 'px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 shadow-sm text-rose-900 bg-rose-50 border border-rose-300 cursor-pointer';
            } else if (key === 'optimo') {
                btn.className = 'px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 shadow-sm text-emerald-900 bg-emerald-50 border border-emerald-300 cursor-pointer';
            } else if (key === 'comparativa') {
                btn.className = 'px-2.5 py-1.5 text-xs font-semibold rounded-lg transition-all flex items-center gap-1.5 shadow-sm text-cyan-900 bg-cyan-50 border border-cyan-300 cursor-pointer';
            }
        } else {
            btn.className = baseClasses;
        }
    });
}

function renderizarTarjetasComparativas(resScenario, resActual) {
    const actM = resActual.metrics;
    const simM = resScenario.metrics;
    const d = resScenario.deltas;

    const setText = (id, txt) => {
        const el = document.getElementById(id);
        if (el) el.textContent = txt;
    };

    // Tarjeta izquierda fija: Situación Actual
    setText('card-actual-profit', `$${Math.round(actM.netProfit).toLocaleString('en-US')}`);
    setText('card-actual-tce', `$${Math.round(actM.tce).toLocaleString('en-US')}/d`);
    setText('card-actual-freight', `$${actM.fleteUnitario.toFixed(2)}/MT`);
    setText('card-actual-breakeven', `$${actM.breakEvenUnitario.toFixed(2)}/MT`);
    setText('card-actual-margin', `${actM.marginPct.toFixed(1)}%`);
    setText('card-actual-portdays', `${actM.portDays.toFixed(1)} d`);
    setText('card-actual-laycan', `${actM.laycanBuffer.toFixed(1)} d`);
    setText('card-actual-bunker', `$${Math.round(actM.bunkerCost).toLocaleString('en-US')}`);

    const cardActualV = document.getElementById('card-actual-viabilidad');
    if (cardActualV) {
        cardActualV.className = `px-2.5 py-1 rounded-full text-[11px] font-extrabold border shadow-sm ${resActual.viabilidad.badgeClass}`;
        cardActualV.textContent = resActual.viabilidad.label;
    }

    // Tarjeta derecha dinámica: Escenario Activo
    setText('card-sim-title', resScenario.name.toUpperCase());
    setText('card-sim-profit', `$${Math.round(simM.netProfit).toLocaleString('en-US')}`);
    setText('card-sim-tce', `$${Math.round(simM.tce).toLocaleString('en-US')}/d`);
    setText('card-sim-freight', `$${simM.fleteUnitario.toFixed(2)}/MT`);
    setText('card-sim-breakeven', `$${simM.breakEvenUnitario.toFixed(2)}/MT`);
    setText('card-sim-margin', `${simM.marginPct.toFixed(1)}%`);
    setText('card-sim-portdays', `${simM.portDays.toFixed(1)} d`);
    setText('card-sim-laycan', `${simM.laycanBuffer.toFixed(1)} d`);
    setText('card-sim-bunker', `$${Math.round(simM.bunkerCost).toLocaleString('en-US')}`);

    // Deltas con formato
    const formatDeltaUSD = (val, pct) => {
        const sign = val >= 0 ? `+$${Math.round(val).toLocaleString('en-US')}` : `-$${Math.round(Math.abs(val)).toLocaleString('en-US')}`;
        const pSign = pct >= 0 ? `+${pct.toFixed(0)}%` : `${pct.toFixed(0)}%`;
        return `${sign} (${pSign})`;
    };
    setText('delta-sim-profit', formatDeltaUSD(d.netProfitUSD, d.netProfitPct));
    setText('delta-sim-tce', `${d.tceUSD >= 0 ? '+' : ''}$${Math.round(d.tceUSD).toLocaleString('en-US')}/d`);
    setText('delta-sim-freight', `${d.fleteUnitario >= 0 ? '+' : ''}$${d.fleteUnitario.toFixed(2)}/MT`);
    setText('delta-sim-breakeven', `${d.breakEvenUnitario >= 0 ? '+' : ''}$${d.breakEvenUnitario.toFixed(2)}/MT`);
    setText('delta-sim-margin', `${d.marginPct >= 0 ? '+' : ''}${d.marginPct.toFixed(1)}%`);
    setText('delta-sim-portdays', `${d.portDays >= 0 ? '+' : ''}${d.portDays.toFixed(1)} d`);
    setText('delta-sim-laycan', `${d.laycanBuffer >= 0 ? '+' : ''}${d.laycanBuffer.toFixed(1)} d`);
    setText('delta-sim-bunker', `${d.bunkerCost >= 0 ? '+' : ''}$${Math.round(d.bunkerCost).toLocaleString('en-US')}`);

    // Coloreado dinámico de los deltas (text-emerald-700 si favorable, text-rose-600 si desfavorable)
    const setDeltaColor = (id, isFavorable, isNeutral = false) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.className = isNeutral
            ? 'block text-[10px] font-mono font-bold text-slate-500'
            : (isFavorable ? 'block text-[10px] font-mono font-bold text-emerald-700' : 'block text-[10px] font-mono font-bold text-rose-600');
    };

    setDeltaColor('delta-sim-profit', d.netProfitUSD > 0, d.netProfitUSD === 0);
    setDeltaColor('delta-sim-tce', d.tceUSD > 0, d.tceUSD === 0);
    setDeltaColor('delta-sim-freight', d.fleteUnitario > 0, d.fleteUnitario === 0);
    setDeltaColor('delta-sim-breakeven', d.breakEvenUnitario < 0, d.breakEvenUnitario === 0);
    setDeltaColor('delta-sim-margin', d.marginPct > 0, d.marginPct === 0);
    setDeltaColor('delta-sim-portdays', d.portDays < 0, d.portDays === 0);
    setDeltaColor('delta-sim-laycan', d.laycanBuffer > 0, d.laycanBuffer === 0);
    setDeltaColor('delta-sim-bunker', d.bunkerCost < 0, d.bunkerCost === 0);

    // Actualización de la barra inferior Puerto vs Navegación
    renderizarRatioTiempo(simM.portDays, simM.seaDays);

    // Estilo semántico según escenario
    const simContainer = document.getElementById('card-sim-container');
    const simIcon = document.getElementById('card-sim-icon');
    const simIconWrapper = document.getElementById('card-sim-icon-wrapper');
    const simViabBadge = document.getElementById('card-sim-viabilidad');

    if (simViabBadge) {
        simViabBadge.className = `px-2.5 py-1 rounded-full text-[11px] font-extrabold border shadow-sm ${resScenario.viabilidad.badgeClass}`;
        simViabBadge.textContent = resScenario.viabilidad.label;
    }

    if (simContainer) {
        if (resScenario.scenario === 'riesgo') {
            simContainer.className = 'bg-white border-2 border-amber-300 rounded-2xl p-5 shadow-sm space-y-4';
            if (simIconWrapper) simIconWrapper.className = 'p-2 rounded-xl bg-amber-50 text-amber-700 border border-amber-300 text-sm';
            if (simIcon) simIcon.className = 'fa-solid fa-triangle-exclamation';
        } else if (resScenario.scenario === 'alerta') {
            simContainer.className = 'bg-white border-2 border-rose-300 rounded-2xl p-5 shadow-sm space-y-4';
            if (simIconWrapper) simIconWrapper.className = 'p-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-300 text-sm';
            if (simIcon) simIcon.className = 'fa-solid fa-radiation';
        } else if (resScenario.scenario === 'optimo') {
            simContainer.className = 'bg-white border-2 border-emerald-300 rounded-2xl p-5 shadow-sm space-y-4';
            if (simIconWrapper) simIconWrapper.className = 'p-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-300 text-sm';
            if (simIcon) simIcon.className = 'fa-solid fa-wand-magic-sparkles';
        } else {
            simContainer.className = 'bg-white border-2 border-indigo-200 rounded-2xl p-5 shadow-sm space-y-4';
            if (simIconWrapper) simIconWrapper.className = 'p-2 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-sm';
            if (simIcon) simIcon.className = 'fa-solid fa-circle-dot';
        }
    }

    // Publicar snapshot ligero para MADRE
    try {
        const pol = resActual.params?.pol || (typeof window !== 'undefined' ? (window.State?.pol || window.dssFormState?.pol) : '') || '';
        const pod = resActual.params?.pod || (typeof window !== 'undefined' ? (window.State?.pod || window.dssFormState?.pod) : '') || '';
        const rutaActiva = (pol && pod) ? `${pol} ➔ ${pod}` : (pol || pod || 'Ruta activa');
        const veredicto = resScenario.viabilidad?.label || (simM.marginPct > 0 ? '🟢 RECOMENDADO' : '🔴 INVIABLE');
        
        const alertas = [];
        if (d && d.netProfitUSD < 0) alertas.push(`Beneficio neto reducido en $${Math.round(Math.abs(d.netProfitUSD)).toLocaleString('en-US')}`);
        if (simM.marginPct < 0) alertas.push(`Margen negativo de ${simM.marginPct.toFixed(1)}%`);
        if (resScenario.directivas?.demurrage?.exposureDays > 0) alertas.push(`Demurrage: ${resScenario.directivas.demurrage.exposureDays.toFixed(1)}d exp.`);
        if (resScenario.directivas?.seguridad?.spreadOverActual > 0) alertas.push(`Flete de seguridad +$${resScenario.directivas.seguridad.spreadOverActual.toFixed(2)}/MT`);

        publishMadreModuleSnapshot('decisions', {
            rutaActiva,
            tceNeto: Math.round(simM.tce),
            fleteRequeridoVsOfertado: {
                fleteRequerido: Number(simM.breakEvenUnitario.toFixed(2)),
                fleteOfertado: Number(simM.fleteUnitario.toFixed(2)),
                spreadUnitario: Number((simM.fleteUnitario - simM.breakEvenUnitario).toFixed(2))
            },
            diasViaje: Number(simM.seaDays.toFixed(1)),
            diasPuerto: Number(simM.portDays.toFixed(1)),
            veredicto,
            alertasVisibles: alertas.slice(0, 5)
        });
    } catch (_) {}
}

function renderizarTablaComparativaIndividual(resScenario, resActual) {
    const cardsSection = document.getElementById('dss-cards-comparativas');
    if (cardsSection) cardsSection.classList.remove('hidden');

    const indWrapper = document.getElementById('dss-tabla-individual-wrapper');
    const matWrapper = document.getElementById('dss-tabla-matriz-wrapper');
    if (matWrapper) matWrapper.classList.add('hidden');
    if (indWrapper) indWrapper.classList.remove('hidden');

    const lblScenario = document.getElementById('label-comparativa-active-scenario');
    if (lblScenario) lblScenario.textContent = resScenario.name;

    const thScenarioName = document.getElementById('th-scenario-name');
    if (thScenarioName) thScenarioName.textContent = resScenario.name;

    const thScenarioTag = document.getElementById('th-scenario-tag');
    if (thScenarioTag) {
        if (resScenario.scenario === 'optimo') {
            thScenarioTag.textContent = 'Recomendación DSS';
            thScenarioTag.className = 'text-[9px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold';
        } else if (resScenario.scenario === 'alerta') {
            thScenarioTag.textContent = 'Estrés Severo';
            thScenarioTag.className = 'text-[9px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200 font-bold';
        } else if (resScenario.scenario === 'riesgo') {
            thScenarioTag.textContent = 'Estrés Moderado';
            thScenarioTag.className = 'text-[9px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200 font-bold';
        } else {
            thScenarioTag.textContent = 'Línea Base';
            thScenarioTag.className = 'text-[9px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold';
        }
    }

    const badgeMode = document.getElementById('badge-comparativa-mode');
    if (badgeMode) {
        badgeMode.textContent = 'FRENTE A FRENTE';
        badgeMode.className = 'px-2 py-0.5 rounded text-[10px] font-extrabold bg-indigo-100 text-indigo-800 border border-indigo-300';
    }

    const act = resActual.metrics;
    const sim = resScenario.metrics;
    const d = resScenario.deltas;

    const setText = (id, txt) => {
        const el = document.getElementById(id);
        if (el) el.textContent = txt;
    };

    const today = new Date();
    const actCancelDate = new Date(today.getTime() + Math.max(0, act.laycanDaysLeft) * 86400000);
    const simCancelDate = new Date(today.getTime() + Math.max(0, sim.laycanDaysLeft) * 86400000);
    const formatDate = (d) => d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });

    // Fila 1: Laycan
    setText('cmp-actual-buffer', `${act.laycanBuffer.toFixed(1)} días`);
    setText('cmp-actual-laycan-days', `${act.laycanDaysLeft.toFixed(1)} días`);
    setText('cmp-actual-cancelling-date', formatDate(actCancelDate));

    setText('cmp-optimo-buffer', `${sim.laycanBuffer.toFixed(1)} días`);
    setText('cmp-delta-buffer', `${d.laycanBuffer >= 0 ? '+' : ''}${d.laycanBuffer.toFixed(1)} d`);
    setText('cmp-optimo-laycan-days', `${sim.laycanDaysLeft.toFixed(1)} días`);
    setText('cmp-optimo-cancelling-date', formatDate(simCancelDate));

    // Fila 2: Ritmos y Port Days
    setText('cmp-actual-loadrate', `${Math.round(act.loadRate).toLocaleString('es-ES')} MT/d`);
    setText('cmp-actual-dischargerate', `${Math.round(act.dischargeRate).toLocaleString('es-ES')} MT/d`);
    setText('cmp-actual-portdays', `${act.portDays.toFixed(1)} d`);

    setText('cmp-optimo-loadrate', `${Math.round(sim.loadRate).toLocaleString('es-ES')} MT/d`);
    setText('cmp-optimo-dischargerate', `${Math.round(sim.dischargeRate).toLocaleString('es-ES')} MT/d`);
    setText('cmp-optimo-portdays', `${sim.portDays.toFixed(1)} d`);
    setText('cmp-delta-portdays', `(${d.portDays >= 0 ? '+' : ''}${d.portDays.toFixed(1)} d)`);

    // Badges dinámicos de ritmos (% real de variación)
    const rateVar = resScenario.stressParams?.rateVariationPct ?? 0;
    const badgeLoad = document.getElementById('badge-delta-loadrate');
    const badgeDisch = document.getElementById('badge-delta-dischargerate');
    const rateText = `${rateVar >= 0 ? '+' : ''}${Math.round(rateVar)}%`;
    const rateClass = rateVar > 0
        ? 'text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300'
        : (rateVar < 0
            ? 'text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300'
            : 'text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300');
    if (badgeLoad) {
        badgeLoad.textContent = rateText;
        badgeLoad.className = rateClass;
    }
    if (badgeDisch) {
        badgeDisch.textContent = rateText;
        badgeDisch.className = rateClass;
    }

    // Fila 3: Rentabilidad
    setText('cmp-actual-margen', `${act.marginPct.toFixed(1)}%`);
    setText('cmp-actual-breakeven', `$${act.breakEvenUnitario.toFixed(2)} / MT`);
    setText('cmp-actual-beneficio', `$${Math.round(act.netProfit).toLocaleString('en-US')}`);

    setText('cmp-optimo-margen', `${sim.marginPct.toFixed(1)}%`);
    setText('cmp-delta-margen', `${d.marginPct >= 0 ? '+' : ''}${d.marginPct.toFixed(1)}%`);
    setText('cmp-optimo-breakeven', `$${sim.breakEvenUnitario.toFixed(2)} / MT`);
    setText('cmp-optimo-beneficio', `$${Math.round(sim.netProfit).toLocaleString('en-US')}`);
    setText('cmp-delta-beneficio', `(${d.netProfitUSD >= 0 ? '+' : ''}$${Math.round(d.netProfitUSD).toLocaleString('en-US')})`);

    // Badge dinámico de variación de break-even (% frente a la base)
    const badgeBE = document.getElementById('badge-delta-breakeven');
    if (badgeBE) {
        const beBase = act.breakEvenUnitario || 1;
        const beSim = sim.breakEvenUnitario || 1;
        const bePct = Number((((beSim - beBase) / beBase) * 100).toFixed(1));
        const beText = `${bePct >= 0 ? '+' : ''}${bePct.toFixed(1)}%`;
        const beClass = bePct > 0
            ? 'text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-300'
            : (bePct < 0
                ? 'text-[9px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 border border-emerald-300'
                : 'text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-300');
        badgeBE.textContent = beText;
        badgeBE.className = beClass;
    }

    // Fila 4: TCE y Búnker
    setText('cmp-actual-tce', `$${Math.round(act.tce).toLocaleString('en-US')} / día`);
    setText('cmp-actual-bunker', `$${Math.round(act.bunkerCost).toLocaleString('en-US')}`);

    setText('cmp-optimo-tce', `$${Math.round(sim.tce).toLocaleString('en-US')} / día`);
    setText('cmp-delta-tce', `${d.tceUSD >= 0 ? '+' : ''}$${Math.round(d.tceUSD).toLocaleString('en-US')}/d`);
    setText('cmp-optimo-bunker', `$${Math.round(sim.bunkerCost).toLocaleString('en-US')}`);
    setText('cmp-delta-bunker', `(${d.bunkerCost >= 0 ? '+' : ''}$${Math.round(d.bunkerCost).toLocaleString('en-US')})`);
}

function renderizarModoComparativaMatricial(baseRaw) {
    const all = calculateAllScenarios(baseRaw);
    const cardsSection = document.getElementById('dss-cards-comparativas');
    if (cardsSection) cardsSection.classList.add('hidden');

    const lblScenario = document.getElementById('label-comparativa-active-scenario');
    if (lblScenario) lblScenario.textContent = 'Matriz de Escenarios 4x4';

    const badgeMode = document.getElementById('badge-comparativa-mode');
    if (badgeMode) {
        badgeMode.textContent = 'MATRIZ COMPLETA';
        badgeMode.className = 'px-2 py-0.5 rounded text-[10px] font-extrabold bg-cyan-100 text-cyan-800 border border-cyan-300';
    }

    const indWrapper = document.getElementById('dss-tabla-individual-wrapper');
    const matWrapper = document.getElementById('dss-tabla-matriz-wrapper');
    if (indWrapper) indWrapper.classList.add('hidden');
    if (matWrapper) {
        matWrapper.classList.remove('hidden');
        matWrapper.innerHTML = `
        <table class="w-full text-left text-xs border-collapse">
            <thead>
                <tr class="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-600 border-b border-slate-200">
                    <th class="py-3 px-3 font-bold text-slate-700 w-1/5">Métrica Operativa / Financiera</th>
                    <th class="py-3 px-3 font-bold text-indigo-700 w-1/5 bg-indigo-50/50 border-l border-slate-200">Situación Actual</th>
                    <th class="py-3 px-3 font-bold text-amber-700 w-1/5 bg-amber-50/50 border-l border-slate-200">Escenario Riesgo</th>
                    <th class="py-3 px-3 font-bold text-rose-700 w-1/5 bg-rose-50/50 border-l border-slate-200">Escenario Alerta</th>
                    <th class="py-3 px-3 font-bold text-emerald-700 w-1/5 bg-emerald-50/50 border-l border-slate-200">Posicionamiento Óptimo</th>
                </tr>
            </thead>
            <tbody class="divide-y divide-slate-200 text-slate-700 font-mono">
                <tr class="hover:bg-slate-50/70">
                    <td class="py-2.5 px-3 font-bold text-slate-900 font-sans">Beneficio Neto Estimado</td>
                    <td class="py-2.5 px-3 bg-indigo-50/20 border-l border-slate-200 font-bold text-slate-900">$${Math.round(all.actual.metrics.netProfit).toLocaleString('en-US')}</td>
                    <td class="py-2.5 px-3 bg-amber-50/20 border-l border-slate-200 font-bold text-amber-800">$${Math.round(all.riesgo.metrics.netProfit).toLocaleString('en-US')}</td>
                    <td class="py-2.5 px-3 bg-rose-50/20 border-l border-slate-200 font-bold text-rose-800">$${Math.round(all.alerta.metrics.netProfit).toLocaleString('en-US')}</td>
                    <td class="py-2.5 px-3 bg-emerald-50/20 border-l border-slate-200 font-bold text-emerald-800">$${Math.round(all.optimo.metrics.netProfit).toLocaleString('en-US')}</td>
                </tr>
                <tr class="hover:bg-slate-50/70">
                    <td class="py-2.5 px-3 font-bold text-slate-900 font-sans">TCE ($/día)</td>
                    <td class="py-2.5 px-3 bg-indigo-50/20 border-l border-slate-200 font-bold text-indigo-700">$${Math.round(all.actual.metrics.tce).toLocaleString('en-US')}/d</td>
                    <td class="py-2.5 px-3 bg-amber-50/20 border-l border-slate-200 font-bold text-amber-700">$${Math.round(all.riesgo.metrics.tce).toLocaleString('en-US')}/d</td>
                    <td class="py-2.5 px-3 bg-rose-50/20 border-l border-slate-200 font-bold text-rose-700">$${Math.round(all.alerta.metrics.tce).toLocaleString('en-US')}/d</td>
                    <td class="py-2.5 px-3 bg-emerald-50/20 border-l border-slate-200 font-bold text-emerald-700">$${Math.round(all.optimo.metrics.tce).toLocaleString('en-US')}/d</td>
                </tr>
                <tr class="hover:bg-slate-50/70">
                    <td class="py-2.5 px-3 font-bold text-slate-900 font-sans">Break-Even Unitario ($/MT)</td>
                    <td class="py-2.5 px-3 bg-indigo-50/20 border-l border-slate-200">$${all.actual.metrics.breakEvenUnitario.toFixed(2)} / MT</td>
                    <td class="py-2.5 px-3 bg-amber-50/20 border-l border-slate-200 text-amber-800 font-bold">$${all.riesgo.metrics.breakEvenUnitario.toFixed(2)} / MT</td>
                    <td class="py-2.5 px-3 bg-rose-50/20 border-l border-slate-200 text-rose-800 font-bold">$${all.alerta.metrics.breakEvenUnitario.toFixed(2)} / MT</td>
                    <td class="py-2.5 px-3 bg-emerald-50/20 border-l border-slate-200 text-emerald-800 font-bold">$${all.optimo.metrics.breakEvenUnitario.toFixed(2)} / MT</td>
                </tr>
                <tr class="hover:bg-slate-50/70">
                    <td class="py-2.5 px-3 font-bold text-slate-900 font-sans">Margen Neto Comercial (%)</td>
                    <td class="py-2.5 px-3 bg-indigo-50/20 border-l border-slate-200">${all.actual.metrics.marginPct.toFixed(1)}%</td>
                    <td class="py-2.5 px-3 bg-amber-50/20 border-l border-slate-200 text-amber-800">${all.riesgo.metrics.marginPct.toFixed(1)}%</td>
                    <td class="py-2.5 px-3 bg-rose-50/20 border-l border-slate-200 text-rose-800">${all.alerta.metrics.marginPct.toFixed(1)}%</td>
                    <td class="py-2.5 px-3 bg-emerald-50/20 border-l border-slate-200 text-emerald-800 font-bold">${all.optimo.metrics.marginPct.toFixed(1)}%</td>
                </tr>
                <tr class="hover:bg-slate-50/70">
                    <td class="py-2.5 px-3 font-bold text-slate-900 font-sans">Días en Puerto (Port Days)</td>
                    <td class="py-2.5 px-3 bg-indigo-50/20 border-l border-slate-200">${all.actual.metrics.portDays.toFixed(1)} d</td>
                    <td class="py-2.5 px-3 bg-amber-50/20 border-l border-slate-200 text-amber-800">${all.riesgo.metrics.portDays.toFixed(1)} d</td>
                    <td class="py-2.5 px-3 bg-rose-50/20 border-l border-slate-200 text-rose-800">${all.alerta.metrics.portDays.toFixed(1)} d</td>
                    <td class="py-2.5 px-3 bg-emerald-50/20 border-l border-slate-200 text-emerald-800 font-bold">${all.optimo.metrics.portDays.toFixed(1)} d</td>
                </tr>
                <tr class="hover:bg-slate-50/70">
                    <td class="py-2.5 px-3 font-bold text-slate-900 font-sans">Buffer de Laycan (días)</td>
                    <td class="py-2.5 px-3 bg-indigo-50/20 border-l border-slate-200">${all.actual.metrics.laycanBuffer.toFixed(1)} d</td>
                    <td class="py-2.5 px-3 bg-amber-50/20 border-l border-slate-200 text-amber-800">${all.riesgo.metrics.laycanBuffer.toFixed(1)} d</td>
                    <td class="py-2.5 px-3 bg-rose-50/20 border-l border-slate-200 text-rose-800">${all.alerta.metrics.laycanBuffer.toFixed(1)} d</td>
                    <td class="py-2.5 px-3 bg-emerald-50/20 border-l border-slate-200 text-emerald-800 font-bold">${all.optimo.metrics.laycanBuffer.toFixed(1)} d</td>
                </tr>
                <tr class="hover:bg-slate-50/70">
                    <td class="py-2.5 px-3 font-bold text-slate-900 font-sans">Flete de Seguridad Requerido</td>
                    <td class="py-2.5 px-3 bg-indigo-50/20 border-l border-slate-200">$${all.actual.metrics.fleteUnitario.toFixed(2)}/MT</td>
                    <td class="py-2.5 px-3 bg-amber-50/20 border-l border-slate-200 font-bold text-amber-800">$${all.riesgo.metrics.protectionFreight.toFixed(2)}/MT</td>
                    <td class="py-2.5 px-3 bg-rose-50/20 border-l border-slate-200 font-bold text-rose-800">$${all.alerta.metrics.protectionFreight.toFixed(2)}/MT</td>
                    <td class="py-2.5 px-3 bg-emerald-50/20 border-l border-slate-200 font-bold text-emerald-800">$${all.optimo.metrics.protectionFreight.toFixed(2)}/MT</td>
                </tr>
            </tbody>
        </table>
        `;
    }

    renderizarDirectivasComerciales(all.riesgo);
    renderizarRatioTiempo(all.riesgo.metrics.portDays, all.riesgo.metrics.seaDays);

    const isEn = typeof window !== 'undefined' && (
        (typeof window.getActiveLanguage === 'function' && (window.getActiveLanguage() === 'en' || window.getActiveLanguage() === 'fr')) ||
        (typeof getActiveLanguage === 'function' && (getActiveLanguage() === 'en' || getActiveLanguage() === 'fr')) ||
        window.__SEACHARTER_LANG__ === 'en' || window.__SEACHARTER_LANG__ === 'fr' ||
        (typeof localStorage !== 'undefined' && (localStorage.getItem('seacharter_lang') === 'en' || localStorage.getItem('seacharter_lang') === 'fr'))
    );
    if (isEn && typeof window.applyStaticEnglishToDom === 'function') {
        const container = document.getElementById('dss-panel-content') || document.getElementById('panel-comparativo-dss') || document.getElementById('view-decisiones');
        if (container) {
            window.applyStaticEnglishToDom(container);
        }
    }
}

function renderizarDirectivasComerciales(resScenario) {
    const dir = resScenario.directivas;
    const setText = (id, txt) => {
        const el = document.getElementById(id);
        if (el) el.textContent = txt;
    };

    // Tarjeta 1: Demurrage
    setText('dss-demurrage-title', dir.demurrage.title);
    setText('dss-demurrage-desc', dir.demurrage.desc);
    setText('dss-demurrage-rate', `$${dir.demurrage.rateDaily.toLocaleString('en-US')} / día`);
    const demBadge = document.getElementById('dss-demurrage-badge');
    if (demBadge) {
        demBadge.textContent = `${dir.demurrage.exposureDays.toFixed(1)} d Exp.`;
        demBadge.className = dir.demurrage.exposureDays > 0
            ? 'px-2 py-0.5 rounded text-[10px] font-extrabold bg-rose-100 text-rose-800 border border-rose-300 font-mono'
            : 'px-2 py-0.5 rounded text-[10px] font-extrabold bg-amber-100 text-amber-800 border border-amber-300 font-mono';
    }

    // Tarjeta 2: Flete de Seguridad
    setText('dss-protection-title', dir.seguridad.title);
    setText('dss-protection-desc', dir.seguridad.desc);
    setText('dss-protection-freight', `$${dir.seguridad.protectionFreight.toFixed(2)} / MT`);
    const protBadge = document.getElementById('dss-protection-spread-badge');
    if (protBadge) {
        protBadge.textContent = `${dir.seguridad.spreadOverActual >= 0 ? '+' : ''}$${dir.seguridad.spreadOverActual.toFixed(2)}/MT`;
        protBadge.className = dir.seguridad.spreadOverActual > 0
            ? 'px-2 py-0.5 rounded text-[10px] font-extrabold bg-rose-100 text-rose-800 border border-rose-300 font-mono'
            : 'px-2 py-0.5 rounded text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300 font-mono';
    }

    // Tarjeta 3: Cláusula
    setText('dss-clause-name', dir.clausula.nombre);
    setText('dss-clause-text', dir.clausula.texto);
    const clauseBadge = document.getElementById('dss-clause-badge');
    if (clauseBadge) {
        clauseBadge.textContent = dir.clausula.badge;
        clauseBadge.className = dir.clausula.badge === 'CRÍTICA'
            ? 'px-2 py-0.5 rounded text-[10px] font-extrabold bg-rose-100 text-rose-800 border border-rose-300 font-mono'
            : 'px-2 py-0.5 rounded text-[10px] font-extrabold bg-teal-100 text-teal-800 border border-teal-300 font-mono';
    }
}

export function renderizarRatioTiempo(portDays, seaDays) {
    const pDays = Math.max(0, Number(portDays) || 0);
    const sDays = Math.max(0, Number(seaDays) || 0);
    const totalDays = pDays + sDays;

    let portPct = 0;
    let seaPct = 0;

    if (totalDays > 0) {
        portPct = (pDays / totalDays) * 100;
        seaPct = (sDays / totalDays) * 100;
    }

    const labelPortDaysCount = document.getElementById('label-port-days-count');
    const labelPortPct = document.getElementById('label-port-pct');
    const labelSeaDaysCount = document.getElementById('label-sea-days-count');
    const labelSeaPct = document.getElementById('label-sea-pct');

    if (labelPortDaysCount) labelPortDaysCount.textContent = pDays.toFixed(1);
    if (labelPortPct) labelPortPct.textContent = `${portPct.toFixed(1)}%`;
    if (labelSeaDaysCount) labelSeaDaysCount.textContent = sDays.toFixed(1);
    if (labelSeaPct) labelSeaPct.textContent = `${seaPct.toFixed(1)}%`;

    const barPort = document.getElementById('bar-port');
    const barSea = document.getElementById('bar-sea');

    if (barPort) {
        barPort.style.width = `${portPct}%`;
        barPort.textContent = portPct > 12 ? `${portPct.toFixed(0)}% Puerto` : '';
    }

    if (barSea) {
        barSea.style.width = `${seaPct}%`;
        barSea.textContent = seaPct > 12 ? `${seaPct.toFixed(0)}% Mar` : '';
    }

    const diagElem = document.getElementById('diagnostico-tiempo');
    if (diagElem) {
        if (portPct > 50) {
            diagElem.innerHTML = `
                <span class="flex items-center gap-2 text-amber-800">
                    ⚠️ <strong>Atención:</strong> Exposición portuaria elevada (${portPct.toFixed(1)}%). El buque pasa más tiempo en puerto que navegando, aumentando costos operativos y riesgo de congestión.
                </span>
            `;
        } else {
            diagElem.innerHTML = `
                <span class="flex items-center gap-2 text-emerald-800">
                    🟢 <strong>Ratio Óptimo:</strong> Mayor proporción de tiempo en navegación marítima (${seaPct.toFixed(1)}%). Maximiza la eficiencia del buque.
                </span>
            `;
        }
    }
}

export function calcularEscenarioOptimoDesdeBase(baseState) {
    if (!baseState) return null;
    const res = calculateScenario(baseState, 'optimo');
    const m = res.metrics;
    const today = new Date();
    return {
        ...baseState,
        laycanDaysLeft: m.laycanDaysLeft,
        cancellingDate: new Date(today.getTime() + Math.max(0, m.laycanDaysLeft) * 86400000),
        loadRate: m.loadRate,
        dischargeRate: m.dischargeRate,
        fleteUnitario: m.fleteUnitario,
        fleteEstimado: m.fleteUnitario,
        breakEvenUnitario: m.breakEvenUnitario,
        breakEven: m.breakEvenUnitario
    };
}

export function renderizarComparativaEscenarios(actualState, optimoState) {
    if (!actualState) return;
    const activeType = (typeof window !== 'undefined' && window.dssActiveScenario) || 'optimo';
    if (activeType === 'comparativa') {
        renderizarModoComparativaMatricial(actualState);
        actualizarEstiloBotonesEscenario('comparativa');
        return;
    }
    const resActual = calculateScenario(actualState, 'actual');
    const resSim = calculateScenario(actualState, activeType);
    renderizarTablaComparativaIndividual(resSim, resActual);
    renderizarTarjetasComparativas(resSim, resActual);
    renderizarDirectivasComerciales(resSim);

    const isEn = typeof window !== 'undefined' && (
        (typeof window.getActiveLanguage === 'function' && (window.getActiveLanguage() === 'en' || window.getActiveLanguage() === 'fr')) ||
        (typeof getActiveLanguage === 'function' && (getActiveLanguage() === 'en' || getActiveLanguage() === 'fr')) ||
        window.__SEACHARTER_LANG__ === 'en' || window.__SEACHARTER_LANG__ === 'fr' ||
        (typeof localStorage !== 'undefined' && (localStorage.getItem('seacharter_lang') === 'en' || localStorage.getItem('seacharter_lang') === 'fr'))
    );
    if (isEn && typeof window.applyStaticEnglishToDom === 'function') {
        const container = document.getElementById('dss-panel-content') || document.getElementById('panel-comparativo-dss') || document.getElementById('view-decisiones');
        if (container) {
            window.applyStaticEnglishToDom(container);
        }
    }
}

export function aplicarValoresOptimosAlProyecto() {
    try {
        if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
            window.showToast('Aplicando valores simulados al proyecto...', true);
        }

        const base = (typeof window !== 'undefined' && typeof window.getDSSCurrentState === 'function')
            ? window.getDSSCurrentState()
            : ((typeof window !== 'undefined' && (window.dssBaseActualState || window.dssFormState)) || {});

        const activeSim = (typeof window !== 'undefined' && window.dssSimulationState) ? window.dssSimulationState : null;
        const activeType = (typeof window !== 'undefined' && window.dssActiveScenario) || 'optimo';

        const optimalLoadRate = activeSim?.loadRate ? Number(activeSim.loadRate) : clampRate(Number(base.loadRate || 5000) * 1.30);
        const optimalDischargeRate = activeSim?.dischargeRate ? Number(activeSim.dischargeRate) : clampRate(Number(base.dischargeRate || 5000) * 1.30);
        const optimalLaycanDays = activeSim?.laycanDaysLeft ? Number(activeSim.laycanDaysLeft) : (Number(base.estimatedVoyageDays || 8) + 10);

        const today = new Date();
        const optimalCancellingDate = (activeSim?.cancellingDate instanceof Date && !isNaN(activeSim.cancellingDate.getTime()))
            ? activeSim.cancellingDate
            : new Date(today.getTime() + Math.max(0, optimalLaycanDays) * 86400000);

        const formatIsoDate = (d) => {
            if (!d) return '';
            const dateObj = d instanceof Date ? d : new Date(d);
            if (isNaN(dateObj.getTime())) return '';
            const year = dateObj.getFullYear();
            const month = String(dateObj.getMonth() + 1).padStart(2, '0');
            const day = String(dateObj.getDate()).padStart(2, '0');
            return `${year}-${month}-${day}`;
        };

        const isoDate = formatIsoDate(optimalCancellingDate);
        const visualDate = optimalCancellingDate.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });

        // 1. Actualizar State global
        if (typeof window !== 'undefined' && window.State) {
            window.State.loadRate = optimalLoadRate;
            window.State.dischRate = optimalDischargeRate;
            if (isoDate) {
                window.State.cancellingDate = isoDate;
                window.State.laycanEnd = isoDate;
            }
            window.State.laycanDaysLeft = optimalLaycanDays;
        }

        // 2. Actualizar SeaCharterStore
        if (typeof window !== 'undefined' && window.SeaCharterStore?.set) {
            window.SeaCharterStore.set({
                loadRate: optimalLoadRate,
                dischRate: optimalDischargeRate,
                cancellingDate: isoDate || (window.State ? window.State.cancellingDate : ''),
                laycanDaysLeft: optimalLaycanDays
            });
        }

        // 3. Persistencia en LocalStorage
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem('calculator_rate_load', String(optimalLoadRate));
            localStorage.setItem('calculator_rate_disch', String(optimalDischargeRate));
            localStorage.setItem('calculator_load_rate', String(optimalLoadRate));
            localStorage.setItem('calculator_discharge_rate', String(optimalDischargeRate));
            if (isoDate) {
                localStorage.setItem('calculator_cancelling_date', isoDate);
                localStorage.setItem('calculator_laycan', isoDate);
            }
            localStorage.setItem('dss_optimal_applied', JSON.stringify({
                loadRate: optimalLoadRate,
                dischargeRate: optimalDischargeRate,
                cancellingDate: isoDate,
                laycanDaysLeft: optimalLaycanDays,
                appliedScenario: activeType,
                appliedAt: new Date().toISOString()
            }));
        }

        // 4. Sincronizar inputs en el DOM
        const setValSafe = (id, val) => {
            const el = document.getElementById(id);
            if (el) {
                el.value = val;
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
            }
        };

        setValSafe('rate-load', optimalLoadRate);
        setValSafe('rate-disch', optimalDischargeRate);
        setValSafe('input-loadRate', optimalLoadRate);
        setValSafe('input-dischargeRate', optimalDischargeRate);
        setValSafe('gc-laytime-load-val', optimalLoadRate);
        setValSafe('gc-laytime-disch-val', optimalDischargeRate);

        if (isoDate) {
            setValSafe('gc-cancel-date', isoDate);
            setValSafe('asb-cancel-date', isoDate);
            setValSafe('map-cancelling-date', isoDate);
        }
        setValSafe('input-laycanDaysLeft', optimalLaycanDays);

        // 5. Recalcular calculadora y sincronizar
        if (typeof window !== 'undefined') {
            if (typeof window.recalcularDiasPuerto === 'function') window.recalcularDiasPuerto();
            if (typeof window.syncGlobalStateToForms === 'function') window.syncGlobalStateToForms();
            if (typeof window.runEngine === 'function') window.runEngine();

            if (typeof window.limpiarDssSimulationState === 'function') {
                window.limpiarDssSimulationState();
            }

            const updatedBase = {
                ...base,
                loadRate: optimalLoadRate,
                dischargeRate: optimalDischargeRate,
                cancellingDate: optimalCancellingDate,
                laycanDaysLeft: optimalLaycanDays
            };
            window.dssFormState = { ...updatedBase };
            window.dssBaseActualState = { ...updatedBase };

            if (typeof window.sincronizarFormularioDesdeEstado === 'function') {
                window.sincronizarFormularioDesdeEstado(window.dssFormState);
            }
            if (typeof window.generarAuditoriaOperativa === 'function') {
                window.generarAuditoriaOperativa(window.dssFormState);
            }
            if (typeof window.actualizarEstiloBotonesEscenario === 'function') {
                window.actualizarEstiloBotonesEscenario('actual');
            }

            window.dispatchEvent(new CustomEvent('voyageCalculated', { detail: window.State }));
            window.dispatchEvent(new CustomEvent('core-pro:optimal-applied', {
                detail: {
                    loadRate: optimalLoadRate,
                    dischargeRate: optimalDischargeRate,
                    cancellingDate: isoDate,
                    laycanDaysLeft: optimalLaycanDays
                }
            }));

            if (typeof window.showToast === 'function') {
                window.showToast(`✅ Valores aplicados al proyecto (Ritmo: ${optimalLoadRate.toLocaleString()} MT/d, Cancelling: ${visualDate})`);
            }
        }
    } catch (err) {
        console.error('Error al aplicar valores al proyecto:', err);
        if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
            window.showToast('❌ Error al aplicar valores al proyecto');
        }
    }
}

if (typeof window !== 'undefined') {
    window.calcularEscenarioOptimoDesdeBase = calcularEscenarioOptimoDesdeBase;
    window.renderizarComparativaEscenarios = renderizarComparativaEscenarios;
    window.aplicarValoresOptimosAlProyecto = aplicarValoresOptimosAlProyecto;
    window.aplicarEscenarioActivo = aplicarValoresOptimosAlProyecto;
    window.cargarEscenario = cargarEscenario;
    window.cargarEscenarioRiesgo = cargarEscenarioRiesgo;
    window.cargarEscenarioAlerta = cargarEscenarioAlerta;
    window.cargarEscenarioOptimo = cargarEscenarioOptimo;
    window.cargarEscenarioEquilibrado = cargarEscenarioEquilibrado;
    window.toggleParametros = toggleParametros;
    window.toggleAccordion = toggleAccordion;
    window.onStressControlInput = onStressControlInput;
    window.restablecerAjustesEstres = restablecerAjustesEstres;
    window.actualizarEstiloBotonesEscenario = actualizarEstiloBotonesEscenario;
    window.renderizarRatioTiempo = renderizarRatioTiempo;
}

/**
 * =========================================================================
 * AUDITORÍA ESTRATÉGICA MADRE (DSS - CORE PRO)
 * =========================================================================
 */

function escapeHtml(str) {
    if (!str) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

export function generarAuditoriaMadreFallback(contextoUi = {}) {
    const pol = String(contextoUi.pol || 'Rotterdam');
    const pod = String(contextoUi.pod || 'Houston');
    const cargoQty = Number(contextoUi.cargoQty || contextoUi.cargo || 30000);
    const commodity = String(contextoUi.commodity || 'Siderúrgico / Carga General');
    const flete = Number(contextoUi.fleteUnitario || contextoUi.fleteEstimado || contextoUi.freightSell || 37.0);
    const breakEven = Number(contextoUi.breakEvenUnitario || contextoUi.breakEven || 28.5);
    const loadRate = Number(contextoUi.loadRate || 5000);
    const dischargeRate = Number(contextoUi.dischargeRate || 2000);

    const marginPct = flete > 0 ? ((flete - breakEven) / flete) * 100 : 0;
    let veredicto = "🟡 Riesgo Moderado - Requiere Ajustes";
    let badgeClass = "bg-amber-100 text-amber-800 border-amber-300";
    if (marginPct >= 20 && dischargeRate >= 2500) {
        veredicto = "🟢 Favorable con Cláusulas Protectoras";
        badgeClass = "bg-emerald-100 text-emerald-800 border-emerald-300";
    } else if (flete < breakEven || marginPct < 8) {
        veredicto = "🔴 Desfavorable - Flete por debajo de Break-Even / Riesgo Operativo";
        badgeClass = "bg-rose-100 text-rose-800 border-rose-300";
    }

    const allInFloor = Number(contextoUi.allInRateGross) || 0;
    const proposedFreight = Number(Math.max(Math.max(flete, allInFloor) * 1.08, breakEven * 1.18).toFixed(2));
    const proposedDischargeRate = Math.max(dischargeRate, 2500);

    return {
        success: true,
        accion_ui: "renderizar_auditoria_dss",
        veredicto_general: veredicto,
        badge_class: badgeClass,
        reporte_estrategico: `Auditoría Estratégica Ejecutiva de MADRE para la operación ${pol} ➔ ${pod} (${cargoQty.toLocaleString('es-ES')} MT de ${commodity}).\n\nEl análisis financiero y operativo determina un Break-Even base de $${breakEven.toFixed(2)}/MT frente a un flete nominal de $${flete.toFixed(2)}/MT (Margen neto actual: ${marginPct.toFixed(1)}%). Flete ALL-IN GROSS: $${allInFloor.toFixed(2)}/MT (incluye JWC, lastre y comisiones); los incrementos estratégicos parten de este mínimo.\n\nSe detecta un cuello de botella relevante en el ritmo de descarga (${dischargeRate.toLocaleString('es-ES')} MT/d) que dilata la permanencia en muelle frente a los días efectivos de mar. Asimismo, la ausencia de cláusulas específicas de congestión y régimen WWD SHINC traslada incertidumbre al armador. Se recomienda formalizar la Opción B estratégica, ajustando el flete a $${proposedFreight.toFixed(2)}/MT e implementando protecciones de plancha y laytime.`,
        variables_perjudiciales: [
            `Ritmo de descarga reducido (${dischargeRate.toLocaleString('es-ES')} MT/d) incrementa Port Days y reduce TCE`,
            `Exposición a demoras en atraque por congestión sin cláusula Reachable on Arrival`,
            `Margen comercial vulnerable a sobrecostes de combustible durante navegación de retorno`
        ],
        recomendaciones: [
            {
                accion: `Pactar ritmo de descarga garantizado a ${proposedDischargeRate.toLocaleString('es-ES')} MT/día WWD SHINC con medios de tierra`,
                pro: "Acorta la estancia portuaria proyectada en más de 1.8 días y elimina riesgos por festivos no computables.",
                contra: "Requiere que el fletador / receptor asuma la coordinación o sobrecoste de grúas en muelle."
            },
            {
                accion: `Incrementar Flete Unitario a $${proposedFreight.toFixed(2)} / MT (Opción B Estratégica)`,
                pro: "Garantiza un margen bruto robusto y absorbe posibles sobrecostes derivados de contingencias operativas.",
                contra: "Puede elevar la resistencia de contraoferta en la mesa de negociación inicial."
            },
            {
                accion: "Incorporar Cláusula WIBON / WIPON Protective Clause con preaviso NOR 24h",
                pro: "El tiempo perdido a la espera de muelle libre computa como tiempo de plancha efectivo protegiendo al buque.",
                contra: "Exige estricto control de registros de prácticos y capitanía para la validez del tender."
            }
        ],
        modificaciones_recap: {
            flete: proposedFreight,
            fleteUnitario: proposedFreight,
            allInRateGross: proposedFreight,
            loadRate: loadRate,
            dischargeRate: proposedDischargeRate,
            laytime: proposedDischargeRate,
            clausulas: "WWD SHINC DISCHARGE - REACHABLE ON ARRIVAL - BIMCO WAR RISKS (VOYWAR 2025) - TIME LOST WAITING BERTH TO COUNT AS LAYTIME"
        }
    };
}

export async function solicitarAuditoriaMadre() {
    const btn = document.getElementById('btn-auditoria-madre');
    const originalContent = btn ? btn.innerHTML : '';
    try {
        if (btn) {
            btn.disabled = true;
            btn.innerHTML = `<i class="fa-solid fa-circle-notch animate-spin text-teal-700"></i><span>Auditando MADRE...</span>`;
        }
        if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
            window.showToast('Conectando con MADRE para Auditoría Estratégica...', true);
        }

        const currentDss = (typeof window !== 'undefined' && typeof window.getDSSCurrentState === 'function')
            ? window.getDSSCurrentState()
            : ((typeof window !== 'undefined' && (window.dssFormState || window.dssBaseActualState)) || {});

        const getVal = (id) => {
            if (typeof document === 'undefined') return undefined;
            const el = document.getElementById(id);
            return el ? el.value : undefined;
        };

        const contextoUi = {
            ...currentDss,
            cuaderno_bitacora: {
                marketSnapshot: window.MarketIntelligenceHydration?.getSnapshot?.() || null,
                freightBenchmarks: window.SeaCharterMarketIntelligencePanel?.getData?.() || null,
                referenceData: window.SeaCharterMarketReferenceData || null,
                aisFreightRates: window.aisMarketFreightRates || null,
                capturedAt: new Date().toISOString()
            },
            pol: getVal('input-pol') || currentDss.pol || '',
            pod: getVal('input-pod') || currentDss.pod || '',
            cargoQty: Number(getVal('input-cargoQty') || currentDss.cargoQty || 0),
            commodity: getVal('input-commodity') || currentDss.commodity || '',
            loadRate: Number(getVal('input-loadRate') || getVal('rate-load') || currentDss.loadRate || 0),
            dischargeRate: Number(getVal('input-dischargeRate') || getVal('rate-disch') || currentDss.dischargeRate || 0),
            laycanDaysLeft: Number(getVal('input-laycanDaysLeft') || currentDss.laycanDaysLeft || 0),
            estimatedVoyageDays: Number(getVal('input-estimatedVoyageDays') || currentDss.estimatedVoyageDays || 0),
            fleteUnitario: Number(getVal('input-fleteUnitario') || getVal('freight-sell') || currentDss.fleteUnitario || 0),
            breakEvenUnitario: Number(getVal('input-breakEvenUnitario') || currentDss.breakEvenUnitario || currentDss.breakEven || 0),
            allInRateGross: Number((typeof window.calculateAllInFreightGross === 'function'
                        ? window.calculateAllInFreightGross({ ...currentDss, ...window.dssFormState }).allInRateGross
                        : window.dssFormState?.allInRateGross || currentDss.allInRateGross) || 0),
            activeScenario: (typeof window !== 'undefined' && window.dssActiveScenario) || 'actual',
            vesselName: (typeof window !== 'undefined' && window.State?.vessel) || currentDss.vesselName || '',
            jwlaRiskActive: Boolean(currentDss.jwlaRiskActive),
            timestamp: new Date().toISOString()
        };

        const payload = {
            current_module: "decisiones",
            currentModule: "decisiones",
            contexto_ui: contextoUi,
            contexto: contextoUi,
            mensaje: "Auditoría Estratégica MADRE para el escenario actual de toma de decisiones."
        };

        if (typeof window !== 'undefined' && typeof window.ejecutarEscaneoCompleto === 'function') {
            try {
                const scanData = await window.ejecutarEscaneoCompleto();
                if (scanData && scanData.datos) {
                    payload.contexto_ui.escaneo_estructurado = scanData.datos;
                    payload.contexto.escaneo_estructurado = scanData.datos;
                    const b2 = scanData.datos.bloques?.bloque_2_buque_carga_limpieza;
                    if (b2?.toneladas_carga) {
                        const qty = Number(b2.toneladas_carga);
                        payload.contexto_ui.cargoQty = qty;
                        payload.contexto.cargoQty = qty;
                    }
                    if (b2?.commodity || b2?.categoria_carga) {
                        const com = b2.commodity || b2.categoria_carga;
                        payload.contexto_ui.commodity = com;
                        payload.contexto.commodity = com;
                    }
                    if (b2?.metodo_carga) {
                        payload.contexto_ui.metodo_carga = b2.metodo_carga;
                    }
                    if (b2?.metodo_descarga) {
                        payload.contexto_ui.metodo_descarga = b2.metodo_descarga;
                    }
                }
            } catch (_) {}
        }

        let auditResult = null;
        try {
            const endpoint = 'https://calm-shortbread-55bcfc.netlify.app/.netlify/functions/madre-chat';

            const response = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (response.ok) {
                const json = await response.json();
                const candidates = [json, json?.payload, json?.data, json?.auditoria];
                for (const candidate of candidates) {
                    if (candidate?.accion_ui === 'renderizar_auditoria_dss') {
                        auditResult = candidate;
                        break;
                    }
                    const command = Array.isArray(candidate?.uiComandos)
                        ? candidate.uiComandos.find(item => item?.accion_ui === 'renderizar_auditoria_dss')
                        : null;
                    if (command) {
                        auditResult = { ...candidate, ...command };
                        break;
                    }
                }
            }
        } catch (fetchErr) {
            throw new Error('MADRE no está disponible. Reintente la auditoría.', { cause: fetchErr });
        }

        if (!auditResult || auditResult.accion_ui !== 'renderizar_auditoria_dss') {
            throw new Error('MADRE no ha emitido un informe válido. Reintente la auditoría.');
        }

        if (auditResult && auditResult.accion_ui === 'renderizar_auditoria_dss') {
            renderizarAuditoriaDss(auditResult);
            if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
                window.showToast('✅ Auditoría Estratégica MADRE generada exitosamente');
            }
        }
    } catch (err) {
        console.error('Error al solicitar Auditoría MADRE:', err);
        if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
            window.showToast('❌ ' + (err.message || 'Error al procesar Auditoría MADRE'));
        }
    } finally {
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = originalContent || `<i class="fa-solid fa-shield-halved text-teal-700"></i><span>Auditoría MADRE</span>`;
        }
    }
}

export function renderizarAuditoriaDss(auditoriaData) {
    if (!auditoriaData || typeof document === 'undefined') return;
    if (typeof window !== 'undefined') {
        window.madreUltimaAuditoria = auditoriaData;
    }

    const veredicto = auditoriaData.veredicto_general || '🟡 Dictamen en Evaluación';
    const reporte = auditoriaData.reporte_estrategico || 'Sin reporte disponible.';
    const variables = Array.isArray(auditoriaData.variables_perjudiciales) ? auditoriaData.variables_perjudiciales : [];
    const recomendaciones = Array.isArray(auditoriaData.recomendaciones) ? auditoriaData.recomendaciones : [];

    const mods = auditoriaData.modificaciones_recap || {};
    const initialFreight = (typeof window !== 'undefined' && window.dssAuditCustomFreight && window.dssAuditCustomFreight > 0)
        ? window.dssAuditCustomFreight
        : (mods.allInRateGross ?? mods.flete ?? mods.fleteUnitario ?? (typeof window !== 'undefined' && (window.dssFormState?.allInRateGross || window.dssFormState?.fleteUnitario) || 0));
    const numFreight = Number(initialFreight) || 0;
    const auditFreightInput = document.getElementById('input-audit-final-freight');
    if (auditFreightInput && numFreight > 0) {
        auditFreightInput.value = numFreight.toFixed(2);
        if (typeof window !== 'undefined' && window.dssAuditCustomFreight && window.dssAuditCustomFreight > 0) {
            onAuditFinalFreightChange(window.dssAuditCustomFreight);
        }
    }

    const cardContainer = document.getElementById('tarjeta-resumen-auditoria-madre');
    if (cardContainer) {
        cardContainer.innerHTML = `
            <div class="bg-white border-2 border-teal-700/30 rounded-xl p-5 shadow-sm space-y-3 font-sans text-slate-800">
                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-3">
                    <div class="flex items-center gap-3">
                        <span class="p-2.5 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 text-lg shrink-0">
                            <i class="fa-solid fa-shield-halved"></i>
                        </span>
                        <div>
                            <div class="text-[11px] font-bold uppercase tracking-wider text-teal-800">
                                Auditoría Estratégica MADRE • Resumen Ejecutivo
                            </div>
                            <div class="text-base font-bold text-slate-900 flex items-center gap-2 mt-0.5">
                                <span id="madre-veredicto-general-text">${escapeHtml(veredicto)}</span>
                            </div>
                        </div>
                    </div>
                    <button type="button" id="btn-ver-auditoria-completa" onclick="abrirAuditoriaMadreOffcanvas()" class="px-4 py-2 text-xs font-bold bg-teal-800 hover:bg-teal-700 text-white rounded-lg shadow-sm transition-all flex items-center gap-2 cursor-pointer self-start sm:self-center shrink-0">
                        <i class="fa-solid fa-list-check"></i>
                        <span>Ver Auditoría Completa</span>
                    </button>
                </div>
                <p class="text-xs text-gray-700 line-clamp-2 leading-relaxed">
                    ${escapeHtml(reporte.slice(0, 180))}...
                </p>
            </div>
        `;
        cardContainer.classList.remove('hidden');
    }

    const veredictoVal = document.getElementById('madre-offcanvas-veredicto-val');
    if (veredictoVal) veredictoVal.textContent = veredicto;

    const veredictoBadge = document.getElementById('madre-offcanvas-veredicto-badge');
    if (veredictoBadge) {
        let badgeColor = 'bg-amber-100 text-amber-800 border-amber-300';
        if (veredicto.includes('🟢')) badgeColor = 'bg-emerald-100 text-emerald-800 border-emerald-300';
        else if (veredicto.includes('🔴')) badgeColor = 'bg-rose-100 text-rose-800 border-rose-300';
        veredictoBadge.className = `px-3 py-1 rounded-full text-xs font-bold border shadow-sm ${badgeColor}`;
        veredictoBadge.textContent = veredicto.includes('🟢') ? 'APROBADO' : (veredicto.includes('🔴') ? 'RIESGO CRÍTICO' : 'ATENCIÓN');
    }

    const reporteContainer = document.getElementById('madre-offcanvas-reporte');
    if (reporteContainer) {
        const activeReport = (typeof window !== 'undefined' && window.dssAuditCustomFreight && window.dssAuditCustomFreight > 0)
            ? actualizarTextoReporteConFlete(reporte, window.dssAuditCustomFreight)
            : reporte;
        reporteContainer.textContent = activeReport;
    }

    const varsContainer = document.getElementById('madre-offcanvas-variables');
    if (varsContainer) {
        if (variables.length === 0) {
            varsContainer.innerHTML = `<span class="text-xs text-gray-400 italic">No se identificaron variables perjudiciales críticas.</span>`;
        } else {
            varsContainer.innerHTML = variables.map((v, i) => {
                const isSevere = i === 0 || /demora|flete|inferior|desfavorable|congesti/i.test(v);
                const badgeStyle = isSevere
                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200';
                return `
                    <div class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold border shadow-sm ${badgeStyle}">
                        <i class="fa-solid fa-triangle-exclamation ${isSevere ? 'text-rose-600' : 'text-amber-600'}"></i>
                        <span>${escapeHtml(v)}</span>
                    </div>
                `;
            }).join('');
        }
    }

    const recsContainer = document.getElementById('madre-offcanvas-recomendaciones');
    if (recsContainer) {
        if (recomendaciones.length === 0) {
            recsContainer.innerHTML = `<span class="text-xs text-gray-400 italic">Sin recomendaciones adicionales.</span>`;
        } else {
            recsContainer.innerHTML = recomendaciones.map((rec, i) => {
                let texto = '';
                let pro = '';
                let contra = '';
                if (typeof rec === 'string') {
                    texto = rec;
                } else if (rec && typeof rec === 'object') {
                    texto = rec.texto || rec.descripcion || rec.recomendacion || rec.title || rec.accion || rec.action || '';
                    pro = rec.pro || '';
                    contra = rec.contra || '';
                }
                return `
                <div class="bg-white border border-gray-200 rounded-xl p-4 shadow-sm space-y-2">
                    <div class="font-bold text-slate-900 text-sm flex items-start gap-2">
                        <span class="inline-flex items-center justify-center w-5 h-5 rounded-full bg-teal-100 text-teal-800 text-xs shrink-0 font-extrabold mt-0.5">${i + 1}</span>
                        <span class="text-slate-900 font-bold">${escapeHtml(texto)}</span>
                    </div>
                    ${pro ? `
                        <div class="mt-2 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md p-2.5 flex items-start gap-2">
                            <i class="fa-solid fa-circle-check text-emerald-600 mt-0.5 shrink-0"></i>
                            <div><strong class="font-bold text-emerald-900">Pro:</strong> ${escapeHtml(pro)}</div>
                        </div>
                    ` : ''}
                    ${contra ? `
                        <div class="mt-1.5 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-md p-2.5 flex items-start gap-2">
                            <i class="fa-solid fa-circle-xmark text-rose-600 mt-0.5 shrink-0"></i>
                            <div><strong class="font-bold text-rose-900">Contra:</strong> ${escapeHtml(contra)}</div>
                        </div>
                    ` : ''}
                </div>
            `;
            }).join('');
        }
    }
}

export function actualizarTextoReporteConFlete(reporteTexto, nuevoFlete) {
    if (!reporteTexto || typeof reporteTexto !== 'string') return reporteTexto;
    const fleteNum = Number(nuevoFlete);
    if (isNaN(fleteNum) || fleteNum <= 0) return reporteTexto;
    const fleteFormatted = fleteNum.toFixed(2);

    let updated = reporteTexto;

    const replaceFleteRegex = /(flete(?:\s+unitario|\s+comercial|\s+de\s+venta|\s+acordado|\s+nominal|\s+all-in\s+gross)?(?:\s+de|\s+en|\s+a|\s*:)?\s*)(\$\s*)?\d+(?:[.,]\d{1,2})?(\s*(?:USD\s*\/\s*MT|\/\s*MT|USD))?/gi;
    const replaceFleteReplacer = (match, prefix, symbol, unit) => {
        const hasDollar = Boolean(symbol && symbol.trim());
        const unitStr = unit || '';
        if (hasDollar) {
            return `${prefix}$${fleteFormatted}${unitStr}`;
        } else if (unitStr) {
            return `${prefix}${fleteFormatted}${unitStr}`;
        } else {
            return `${prefix}$${fleteFormatted}`;
        }
    };

    // 4. ANÁLISIS FINANCIERO Y FLETE
    const regexSec4 = /(4\.\s*ANÁLISIS FINANCIERO Y FLETE[\s\S]*?)(?=(?:\n\s*\d+\.|\n\n[A-Z0-9\s.-]+:|$))/i;
    const matchSec4 = updated.match(regexSec4);
    if (matchSec4) {
        let sec4Text = matchSec4[1];
        sec4Text = sec4Text.replace(replaceFleteRegex, replaceFleteReplacer);
        updated = updated.replace(matchSec4[1], sec4Text);
    } else {
        updated = updated.replace(replaceFleteRegex, replaceFleteReplacer);
    }

    updated = updated.replace(
        /(ajustando el flete a\s*)(\$\s*)?\d+(?:[.,]\d{1,2})?(\s*(?:USD\s*\/\s*MT|\/\s*MT|USD))?/gi,
        (m, p1, p2, p3) => `${p1}$${fleteFormatted}${p3 || '/MT'}`
    );
    updated = updated.replace(
        /(Flete ALL-IN GROSS:\s*)(\$\s*)?\d+(?:[.,]\d{1,2})?(\s*(?:USD\s*\/\s*MT|\/\s*MT|USD))?/gi,
        (m, p1, p2, p3) => `${p1}$${fleteFormatted}${p3 || '/MT'}`
    );
    updated = updated.replace(
        /(flete acordado(?:\s+de)?\s*)(\$\s*)?\d+(?:[.,]\d{1,2})?(\s*(?:USD\s*\/\s*MT|\/\s*MT|USD))?/gi,
        (m, p1, p2, p3) => `${p1}$${fleteFormatted}${p3 || '/MT'}`
    );
    updated = updated.replace(
        /(flete nominal de\s*)(\$\s*)?\d+(?:[.,]\d{1,2})?(\s*(?:USD\s*\/\s*MT|\/\s*MT|USD))?/gi,
        (m, p1, p2, p3) => `${p1}$${fleteFormatted}${p3 || '/MT'}`
    );

    return updated;
}

export function onAuditFinalFreightChange(val) {
    const num = parseFloat(val);
    if (isNaN(num) || num <= 0) return;

    if (typeof window !== 'undefined') {
        window.dssAuditCustomFreight = num;
        if (window.madreUltimaAuditoria) {
            if (!window.madreUltimaAuditoria.modificaciones_recap) {
                window.madreUltimaAuditoria.modificaciones_recap = {};
            }
            window.madreUltimaAuditoria.modificaciones_recap.flete = num;
            window.madreUltimaAuditoria.modificaciones_recap.fleteUnitario = num;
            window.madreUltimaAuditoria.modificaciones_recap.allInRateGross = num;
        }
        if (window.dssFormState) {
            window.dssFormState.allInRateGross = num;
            window.dssFormState.fleteUnitario = num;
            window.dssFormState.fleteEstimado = num;
        }
        if (window.dssBaseActualState) {
            window.dssBaseActualState.allInRateGross = num;
            window.dssBaseActualState.fleteUnitario = num;
            window.dssBaseActualState.fleteEstimado = num;
        }
        window.dssInjectedRecapFreight = num;
        if (window.State) {
            window.State.freightSell = num;
            window.State.allInRateGross = num;
            window.State.contractFreightGross = num;
        }
    }

    const reporteEl = document.getElementById('madre-offcanvas-reporte');
    if (reporteEl) {
        const rawReport = (typeof window !== 'undefined' && window.madreUltimaAuditoria?.reporte_estrategico) || reporteEl.textContent || '';
        const updated = actualizarTextoReporteConFlete(rawReport, num);
        reporteEl.textContent = updated;
        if (typeof window !== 'undefined' && window.madreUltimaAuditoria) {
            window.madreUltimaAuditoria.reporte_estrategico = updated;
        }
    }
}

export function restablecerFleteAuditoria() {
    const auditFreightInput = document.getElementById('input-audit-final-freight');
    if (typeof window !== 'undefined') {
        window.dssAuditCustomFreight = null;
        const audit = window.madreUltimaAuditoria;
        const mods = audit?.modificaciones_recap || {};
        const fallbackFreight = (window.dssFormState?.allInRateGross || window.dssFormState?.fleteUnitario || 0);
        const originalFreight = mods.allInRateGross ?? mods.flete ?? mods.fleteUnitario ?? fallbackFreight;
        const num = Number(originalFreight) || 0;
        if (auditFreightInput && num > 0) {
            auditFreightInput.value = num.toFixed(2);
            onAuditFinalFreightChange(num);
        }
    }
}

export function onInputAllInGross(inputEl) {
    if (!inputEl) return;
    const val = inputEl.value;
    if (val === '') {
        restablecerFleteAllInGross();
        return;
    }
    const num = parseFloat(val);
    if (!isNaN(num) && num > 0) {
        inputEl.dataset.userModified = 'true';
        if (typeof window !== 'undefined') {
            window.dssManualAllInGross = num;
            if (window.dssFormState) {
                window.dssFormState.allInRateGross = num;
            }
            const hiddenAllIn = document.getElementById('input-freight-all-in');
            if (hiddenAllIn) hiddenAllIn.value = num.toFixed(2);
        }
    }
}

export function restablecerFleteAllInGross() {
    const elGross = document.getElementById('display-all-in-gross');
    if (elGross) {
        delete elGross.dataset.userModified;
    }
    if (typeof window !== 'undefined') {
        window.dssManualAllInGross = null;
        if (typeof window.actualizarDesdeFormulario === 'function') {
            window.actualizarDesdeFormulario();
        }
    }
}

export function abrirAuditoriaMadreOffcanvas() {
    if (typeof document === 'undefined') return;
    const backdrop = document.getElementById('madre-offcanvas-backdrop');
    if (backdrop) backdrop.classList.remove('hidden');
}

export function cerrarAuditoriaMadreOffcanvas() {
    if (typeof document === 'undefined') return;
    const backdrop = document.getElementById('madre-offcanvas-backdrop');
    if (backdrop) backdrop.classList.add('hidden');
}

export async function handleDownloadLOI() {
    try {
        const currentDss = (typeof window !== 'undefined' && typeof window.getDSSCurrentState === 'function')
            ? window.getDSSCurrentState()
            : ((typeof window !== 'undefined' && (window.dssFormState || window.dssBaseActualState)) || {});

        const getVal = (id) => (typeof document !== 'undefined' ? document.getElementById(id)?.value : '');
        const getText = (id) => (typeof document !== 'undefined' ? document.getElementById(id)?.textContent : '');

        const pol = (getVal('input-pol') || currentDss.pol || getText('summary-pol') || 'Rotterdam').trim();
        const pod = (getVal('input-pod') || currentDss.pod || getText('summary-pod') || 'Houston').trim();
        const mercancia = (getVal('input-commodity') || currentDss.commodity || currentDss.mercancia || currentDss.cargo || getText('summary-commodity') || 'Carga General').trim();

        const response = await fetch('/.netlify/functions/generate-loi', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                pol,
                pod,
                mercancia,
                POL: pol,
                POD: pod,
                Mercancía: mercancia
            })
        });

        if (!response.ok) {
            throw new Error(`Error en el servidor: ${response.status} ${response.statusText}`);
        }

        const contentType = response.headers.get('content-type') || '';
        let blob;

        if (contentType.includes('application/json')) {
            const data = await response.json();
            const b64 = data.body || data.b64 || data.data;
            const binaryStr = atob(b64);
            const bytes = new Uint8Array(binaryStr.length);
            for (let i = 0; i < binaryStr.length; i++) {
                bytes[i] = binaryStr.charCodeAt(i);
            }
            blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
        } else {
            const rawBlob = await response.blob();
            const preview = await rawBlob.slice(0, 32).text();
            if (preview.startsWith('UEsDB') || (!preview.startsWith('PK') && /^[A-Za-z0-9+/=]+$/.test(preview.trim()))) {
                const fullText = await rawBlob.text();
                const binaryStr = atob(fullText.trim());
                const bytes = new Uint8Array(binaryStr.length);
                for (let i = 0; i < binaryStr.length; i++) {
                    bytes[i] = binaryStr.charCodeAt(i);
                }
                blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
            } else {
                blob = rawBlob;
            }
        }

        const safePol = pol.replace(/[/\\?%*:|"<>]/g, '_').trim() || 'POL';
        const safePod = pod.replace(/[/\\?%*:|"<>]/g, '_').trim() || 'POD';
        const fileName = `LOI_${safePol}_${safePod}.docx`;

        const downloadUrl = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = downloadUrl;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(downloadUrl);
    } catch (err) {
        console.error('Error al generar LOI:', err);
        if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
            window.showToast('❌ Error al generar LOI: ' + (err?.message || 'Error desconocido'));
        }
    }
}

export async function generarFixtureRecapOpcionB() {
    if (window.fixtureRecapOptionBPending) return;
    window.fixtureRecapOptionBPending = true;
    try {
        let fixtureRecapSnapshot = null;
        const audit = (typeof window !== 'undefined') ? window.madreUltimaAuditoria : null;
        const mods = audit?.modificaciones_recap || {};

        const auditFreightInput = (typeof document !== 'undefined' && typeof document.querySelector === 'function') ? document.getElementById('input-audit-final-freight') : null;
        const customFreight = auditFreightInput && parseFloat(auditFreightInput.value) > 0
            ? parseFloat(auditFreightInput.value)
            : (typeof window !== 'undefined' ? (window.dssAuditCustomFreight || null) : null);

        if (customFreight && !isNaN(customFreight) && customFreight > 0) {
            mods.flete = customFreight;
            mods.fleteUnitario = customFreight;
            mods.allInRateGross = customFreight;
        }

        const rep = audit?.reporte_estrategico || mods?.reporte_estrategico || audit?.respuesta;
        const approved = typeof window.prepareCurrentFixtureRecapState === 'function'
            ? window.prepareCurrentFixtureRecapState({
                ...mods,
                lang: 'en',
                ...(audit ? { madreUltimaAuditoria: audit } : {}),
                ...(rep ? { reporte_estrategico: rep } : {})
            }, { lang: 'en' })
            : {
                ...mods,
                lang: 'en',
                allInRateGross: mods.allInRateGross ?? mods.flete ?? mods.fleteUnitario,
                ...(audit ? { madreUltimaAuditoria: audit } : {}),
                ...(rep ? { reporte_estrategico: rep } : {})
            };
        approved.lang = 'en';
        approved.language = 'en';
        if (approved.reporte_estrategico) {
            const translator = typeof window !== 'undefined' && typeof window.formatMadreStrategicReportEnglish === 'function'
                ? window.formatMadreStrategicReportEnglish
                : formatMadreStrategicReportEnglish;
            if (typeof translator === 'function') {
                approved.reporte_estrategico = translator(approved.reporte_estrategico, approved);
                if (approved.madreUltimaAuditoria && typeof approved.madreUltimaAuditoria === 'object') {
                    approved.madreUltimaAuditoria.reporte_estrategico = approved.reporte_estrategico;
                }
            }
        }
        if (customFreight && !isNaN(customFreight) && customFreight > 0) {
            approved.allInRateGross = customFreight;
            approved.flete = customFreight;
            approved.fleteUnitario = customFreight;
        }
        if (audit && !approved.madreUltimaAuditoria) approved.madreUltimaAuditoria = audit;
        if (rep && !approved.reporte_estrategico) approved.reporte_estrategico = rep;

        if (typeof window.captureFixtureFinancialSnapshot === 'function') {
            fixtureRecapSnapshot = await window.captureFixtureFinancialSnapshot(approved, 'B', true);
            if (typeof window.activateFixtureRecapSnapshot === 'function') {
                window.activateFixtureRecapSnapshot(fixtureRecapSnapshot);
            }
        }

        const clausulasMod = approved.clausulas || mods.clausulas;
        if (clausulasMod) {
            if (typeof window !== 'undefined') {
                if (window.dssFormState) window.dssFormState.clausulas = clausulasMod;
                if (window.dssBaseActualState) window.dssBaseActualState.clausulas = clausulasMod;
                window.dssInjectedRecapClauses = clausulasMod;
            }
        }

        const fleteMod = approved.allInRateGross;
        if (fleteMod !== undefined && fleteMod !== null) {
            const numFlete = Number(fleteMod);
            if (!isNaN(numFlete) && numFlete > 0) {
                if (typeof window !== 'undefined') {
                    if (window.dssFormState) {
                        window.dssFormState.fleteUnitario = numFlete;
                        window.dssFormState.fleteEstimado = numFlete;
                        window.dssFormState.allInRateGross = numFlete;
                    }
                    if (window.dssBaseActualState) {
                        window.dssBaseActualState.fleteUnitario = numFlete;
                        window.dssBaseActualState.fleteEstimado = numFlete;
                        window.dssBaseActualState.allInRateGross = numFlete;
                    }
                    window.dssInjectedRecapFreight = numFlete;
                    if (window.State) {
                        window.State.freightSell = numFlete;
                        window.State.allInRateGross = numFlete;
                    }
                    if (window.SeaCharterStore?.set) {
                        window.SeaCharterStore.set({ freightSell: numFlete, allInRateGross: numFlete });
                    }
                }
                ['freight-sell', 'input-fleteUnitario', 'gc-freight-val', 'asb-freight-val'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) {
                        el.value = numFlete;
                    }
                });
            }
        }

        const loadMod = approved.loadRate;
        const dischMod = approved.dischargeRate;
        if (loadMod !== undefined && loadMod !== null) {
            const numLoad = Number(loadMod);
            if (!isNaN(numLoad) && numLoad > 0) {
                if (typeof window !== 'undefined') {
                    if (window.dssFormState) window.dssFormState.loadRate = numLoad;
                    if (window.dssBaseActualState) window.dssBaseActualState.loadRate = numLoad;
                    if (window.State) window.State.loadRate = numLoad;
                }
                ['rate-load', 'input-loadRate', 'gc-laytime-load-val'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) {
                        el.value = numLoad;
                    }
                });
            }
        }
        if (dischMod !== undefined && dischMod !== null) {
            const numDisch = Number(dischMod);
            if (!isNaN(numDisch) && numDisch > 0) {
                if (typeof window !== 'undefined') {
                    if (window.dssFormState) window.dssFormState.dischargeRate = numDisch;
                    if (window.dssBaseActualState) window.dssBaseActualState.dischargeRate = numDisch;
                    if (window.State) window.State.dischRate = numDisch;
                }
                ['rate-disch', 'input-dischargeRate', 'gc-laytime-disch-val'].forEach(id => {
                    const el = document.getElementById(id);
                    if (el) {
                        el.value = numDisch;
                    }
                });
            }
        }

        if (typeof window !== 'undefined') {
            if (typeof window.sincronizarFormularioDesdeEstado === 'function' && window.dssFormState) {
                await new Promise(resolve => setTimeout(resolve, 20));
                window.sincronizarFormularioDesdeEstado(window.dssFormState);
            }
            if (typeof window.actualizarDesdeFormulario === 'function') {
                await new Promise(resolve => setTimeout(resolve, 20));
                window.actualizarDesdeFormulario();
            }
            if (typeof window.showToast === 'function') {
                window.showToast('✅ Modificaciones de MADRE aplicadas en memoria. Preparando impresión del Fixture Recap (Opción B)...', true);
            }
        }

        if (typeof window !== 'undefined' && typeof window.generateFixtureRecapPDF === 'function') {
            await window.generateFixtureRecapPDF({ includeExecutiveReport: true, fixtureRecapSnapshot, lang: 'en' });
        } else if (typeof generateFixtureRecapPDF === 'function') {
            await generateFixtureRecapPDF({ includeExecutiveReport: true, fixtureRecapSnapshot, lang: 'en' });
        } else {
            console.warn('generateFixtureRecapPDF no está disponible en este contexto.');
        }
    } catch (err) {
        console.error('Error al generar Fixture Recap Opción B:', err);
        if (typeof window !== 'undefined' && typeof window.showToast === 'function') {
            window.showToast('❌ ' + (err?.message || 'Error al generar Fixture Recap Opción B'));
        }
    } finally {
        window.fixtureRecapOptionBPending = false;
    }
}

if (typeof window !== 'undefined') {
    window.solicitarAuditoriaMadre = solicitarAuditoriaMadre;
    window.renderizarAuditoriaDss = renderizarAuditoriaDss;
    window.abrirAuditoriaMadreOffcanvas = abrirAuditoriaMadreOffcanvas;
    window.cerrarAuditoriaMadreOffcanvas = cerrarAuditoriaMadreOffcanvas;
    window.generarFixtureRecapOpcionB = generarFixtureRecapOpcionB;
    window.generarAuditoriaMadreFallback = generarAuditoriaMadreFallback;
    window.handleDownloadLOI = handleDownloadLOI;
    window.actualizarTextoReporteConFlete = actualizarTextoReporteConFlete;
    window.onAuditFinalFreightChange = onAuditFinalFreightChange;
    window.restablecerFleteAuditoria = restablecerFleteAuditoria;
    window.onInputAllInGross = onInputAllInGross;
    window.restablecerFleteAllInGross = restablecerFleteAllInGross;
}

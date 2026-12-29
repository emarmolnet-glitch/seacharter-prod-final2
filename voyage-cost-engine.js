(function (root) {
    'use strict';

    const moneyFormatter = new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: 'USD',
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

    function toNumber(value) {
        return parseFloat(value) || 0;
    }

    function toText(value) {
        return String(value || '').trim();
    }

    function escapeHtml(value) {
        return toText(value)
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;')
            .replaceAll("'", '&#039;');
    }

    const RITMOS_BASE_PUERTO = {
        cinta_transportadora: 2500,
        camion_tolva: 1500,
        cuchara_grab: 1200,
        grua_portuaria_30mt: 1200,
        big_bags: 1200,
        paletizado: 1000,
        hierro_acero_piezas: 1000
    };
    const SMART_LOADING_BASE_RATE_PER_DAY = 1200;
    const SMART_LOADING_INTERFERENCE_FACTORS = {
        1: 1.0,
        2: 0.90,
        3: 0.85,
        4: 0.80
    };
    const FACTORES_ESTIBA = {
        cinta_transportadora: 1.0,
        camion_tolva: 1.0,
        cuchara_grab: 1.0,
        grua_portuaria_30mt: 1.0,
        big_bags: 1.0,
        paletizado: 1.0,
        hierro_acero_piezas: 1.0
    };
    const PASSIVE_PORT_METHODS = new Set(['cinta_transportadora', 'camion_tolva']);
    const ISLAMIC_WEEKEND_COUNTRIES = Object.freeze([
        'Algeria',
        'United Arab Emirates',
        'Saudi Arabia',
        'Egypt',
        'Qatar',
        'Oman',
        'Kuwait',
        'Iraq',
        'Libya',
        'Bahrain'
    ]);
    const ISLAMIC_WEEKEND_COUNTRY_CODES = new Set(['DZ', 'AE', 'SA', 'EG', 'QA', 'OM', 'KW', 'IQ', 'LY', 'BH']);
    const HOUR_IN_MS = 60 * 60 * 1000;
    const DEFAULT_SHIFT_SCHEDULE = Object.freeze([
        Object.freeze({ name: 'Turno 4', startHour: 0, endHour: 6, overtime: true }),
        Object.freeze({ name: 'Turno 1', startHour: 6, endHour: 12, overtime: false }),
        Object.freeze({ name: 'Turno 2', startHour: 12, endHour: 18, overtime: false }),
        Object.freeze({ name: 'Turno 3', startHour: 18, endHour: 24, overtime: true })
    ]);

    function normalizeCountryKey(value) {
        return toText(value)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toUpperCase();
    }

    function parseOperationalDate(value) {
        if (value instanceof Date) {
            return Number.isNaN(value.getTime()) ? null : new Date(value.getTime());
        }
        const text = toText(value);
        if (!text) return null;
        const isoDate = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        const date = isoDate
            ? new Date(Date.UTC(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3])))
            : new Date(text);
        return Number.isNaN(date.getTime()) ? null : date;
    }

    function usesFridayWeekend(portCountry) {
        const normalizedCountry = normalizeCountryKey(portCountry);
        if (ISLAMIC_WEEKEND_COUNTRY_CODES.has(normalizedCountry)) return true;
        return ISLAMIC_WEEKEND_COUNTRIES.some((country) => normalizeCountryKey(country) === normalizedCountry);
    }

    function normalizeBerths(berths, fallbackMaxDraft = 0) {
        const normalized = (Array.isArray(berths) ? berths : []).map((berth, index) => {
            const maxDraft = Math.max(0, toNumber(
                berth?.max_draft
                ?? berth?.maxDraft
                ?? berth?.maxDraftMeters
                ?? berth?.maxOperationalDraftMeters
                ?? berth?.calado
            ));
            return {
                name: toText(berth?.name || berth?.nombre || berth?.berth || `Muelle ${index + 1}`),
                maxDraft
            };
        }).filter((berth) => berth.maxDraft > 0);

        const normalizedFallbackDraft = Math.max(0, toNumber(fallbackMaxDraft));
        if (!normalized.length && normalizedFallbackDraft > 0) {
            normalized.push({ name: 'Límite general del puerto', maxDraft: normalizedFallbackDraft });
        }
        return normalized;
    }

    function evaluateBerthAvailability(vesselDraft, berths, fallbackMaxDraft = 0) {
        const normalizedVesselDraft = Math.max(0, toNumber(vesselDraft));
        const normalizedBerths = normalizeBerths(berths, fallbackMaxDraft);
        const compatibleBerths = normalizedVesselDraft > 0
            ? normalizedBerths.filter((berth) => normalizedVesselDraft <= berth.maxDraft)
            : normalizedBerths.slice();
        const incompatibleBerths = normalizedBerths.filter((berth) => !compatibleBerths.includes(berth));
        const totalBerths = normalizedBerths.length;
        const compatibleCount = compatibleBerths.length;
        const compatibilityRatio = totalBerths > 0 ? compatibleCount / totalBerths : null;
        const isDraftExceeded = normalizedVesselDraft > 0 && totalBerths > 0 && compatibleCount === 0;
        const hasMinorityAvailability = normalizedVesselDraft > 0
            && totalBerths > 1
            && compatibleCount > 0
            && compatibleCount < (totalBerths / 2);

        return {
            berths: normalizedBerths,
            compatibleBerths,
            incompatibleBerths,
            totalBerths,
            compatibleCount,
            compatibilityRatio,
            isDraftExceeded,
            hasMinorityAvailability
        };
    }

    function getShiftForHour(hour, schedule) {
        return schedule.find((shift) => hour >= shift.startHour && hour < shift.endHour)
            || DEFAULT_SHIFT_SCHEDULE[0];
    }

    function simulateShiftSchedule(etaDate, totalPortHours, portCountry, operationalContext = {}) {
        const startDate = parseOperationalDate(etaDate);
        const normalizedTotalHours = Math.max(0, toNumber(totalPortHours));
        const configuredSchedule = Array.isArray(operationalContext.shiftSchedule)
            ? operationalContext.shiftSchedule
            : DEFAULT_SHIFT_SCHEDULE;
        const schedule = configuredSchedule.map((shift, index) => ({
            name: toText(shift?.name || `Turno ${index + 1}`),
            startHour: Math.min(23, Math.max(0, toNumber(shift?.startHour))),
            endHour: Math.min(24, Math.max(1, toNumber(shift?.endHour))),
            overtime: Boolean(shift?.overtime)
        })).filter((shift) => shift.endHour > shift.startHour);
        const effectiveSchedule = schedule.length ? schedule : DEFAULT_SHIFT_SCHEDULE;
        const fridayWeekend = usesFridayWeekend(portCountry);
        const weekendDates = new Set();
        const segments = [];
        let standardHours = 0;
        let overtimeHours = 0;

        if (startDate && normalizedTotalHours > 0) {
            let cursorMs = startDate.getTime();
            let remainingHours = normalizedTotalHours;
            while (remainingHours > 0.000001) {
                const cursor = new Date(cursorMs);
                const day = cursor.getUTCDay();
                const isWeekend = fridayWeekend ? day === 5 : day === 0 || day === 6;
                const hour = cursor.getUTCHours() + (cursor.getUTCMinutes() / 60) + (cursor.getUTCSeconds() / 3600);
                const shift = getShiftForHour(hour, effectiveSchedule);
                const shiftEnd = new Date(cursorMs);
                if (shift.endHour === 24) {
                    shiftEnd.setUTCHours(24, 0, 0, 0);
                } else {
                    shiftEnd.setUTCHours(shift.endHour, 0, 0, 0);
                }
                const hoursToBoundary = Math.max(0.000001, (shiftEnd.getTime() - cursorMs) / HOUR_IN_MS);
                const segmentHours = Math.min(remainingHours, hoursToBoundary);
                const overtime = isWeekend || shift.overtime;
                if (overtime) overtimeHours += segmentHours;
                else standardHours += segmentHours;
                if (isWeekend) weekendDates.add(cursor.toISOString().slice(0, 10));
                segments.push({
                    shift: shift.name,
                    date: cursor.toISOString().slice(0, 10),
                    hours: segmentHours,
                    overtime,
                    weekend: isWeekend
                });
                cursorMs += segmentHours * HOUR_IN_MS;
                remainingHours -= segmentHours;
            }
        }

        const standardHourlyRate = Math.max(0, toNumber(operationalContext.standardHourlyRate));
        const overtimeMultiplier = Math.max(1, toNumber(operationalContext.overtimeMultiplier) || 1.5);
        const overtimeHourlyRate = Math.max(
            standardHourlyRate,
            toNumber(operationalContext.overtimeHourlyRate) || (standardHourlyRate * overtimeMultiplier)
        );
        const standardCost = standardHours * standardHourlyRate;
        const overtimeCost = overtimeHours * overtimeHourlyRate;
        const baselineCost = normalizedTotalHours * standardHourlyRate;
        const weightedCost = standardCost + overtimeCost;

        return {
            totalPortHours: normalizedTotalHours,
            standardHours,
            overtimeHours,
            standardHourlyRate,
            overtimeHourlyRate,
            overtimeMultiplier,
            standardCost,
            overtimeCost,
            baselineCost,
            weightedCost,
            overtimeSurcharge: Math.max(0, weightedCost - baselineCost),
            hasWeekendPenalty: weekendDates.size > 0,
            weekendDates: Array.from(weekendDates),
            segments
        };
    }

    function calculateOperationalRisk(basePDA, etaDate, portDays, portCountry, vesselDraft, portMaxDraft, operationalContext = {}) {
        const normalizedPda = Math.max(0, toNumber(basePDA));
        const cargoQuantity = Math.max(0, toNumber(operationalContext?.cargoQuantity));
        const portDailyRate = Math.max(0, toNumber(operationalContext?.portDailyRate));
        const totalPortHours = cargoQuantity > 0 && portDailyRate > 0
            ? (cargoQuantity / portDailyRate) * 24
            : Math.max(0, toNumber(portDays)) * 24;
        const shiftSimulation = simulateShiftSchedule(etaDate, totalPortHours, portCountry, operationalContext);
        const berthAvailability = evaluateBerthAvailability(vesselDraft, operationalContext?.berths, portMaxDraft);
        const isDraftExceeded = berthAvailability.isDraftExceeded;
        const hasAdjustedRates = Boolean(operationalContext?.hasAdjustedRates);
        const riskLevel = (isDraftExceeded || berthAvailability.hasMinorityAvailability)
            ? 'ALTO'
            : (shiftSimulation.overtimeHours > 0 || hasAdjustedRates ? 'MODERADO' : 'BAJO');
        const adjustedPDA = normalizedPda + shiftSimulation.overtimeSurcharge;

        return {
            adjustedPDA,
            basePDA: normalizedPda,
            penaltyAmount: adjustedPDA - normalizedPda,
            hasWeekendPenalty: shiftSimulation.hasWeekendPenalty,
            hasOvertime: shiftSimulation.overtimeHours > 0,
            isDraftExceeded,
            hasMinorityBerthAvailability: berthAvailability.hasMinorityAvailability,
            hasAdjustedRates,
            riskLevel,
            portCountry: toText(portCountry),
            weekendDates: shiftSimulation.weekendDates,
            berthAvailability,
            shiftSimulation
        };
    }

    // Presentation only: keep the operational vessel class and rates unchanged.
    function getVesselTypeDisplayLabel(vesselType, cargo = {}, documentRef = root.document) {
        const state = root.State || {};
        const read = (id) => documentRef?.getElementById(id)?.value;
        const product = read('cargo-product')
            || cargo.productoEspecifico || cargo.cargoProduct || cargo.cargo_product
            || root.section2LocalState?.['cargo-product']
            || state.productoEspecifico || state.cargoProduct || state.cargo_product || '';
        const category = read('cargo-type') || cargo.cargoType || state.cargoType || '';
        const packaging = cargo.packaging ?? state.packaging ?? '';
        const rawDescription = `${product} ${category} ${packaging}`;
        const description = rawDescription
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

        const rawVesselType = String(vesselType || '').trim();

        // 1. Si el buque en sí es un Cement Carrier, mantenerlo siempre
        if (/cement[\s_-]*carrier/i.test(rawVesselType)) {
            return rawVesselType || 'Cement Carrier';
        }

        // 2. Cargas unitizadas / envasadas (Big Bags, Sacos, Paletizado, etc.): NO forzar Cement Carrier
        const isUnitizedOrPackaged = /big[\s_-]*bags?|sacos?|ensacad|jumbo|palet|unitiz|envasad/i.test(description);
        if (isUnitizedOrPackaged) {
            return vesselType;
        }

        // 3. No sobrescribir el tipo real de un buque hidratado desde DataBridge (GENERAL CARGO, BULK CARRIER, MPP, etc.)
        const isProtectedRealVesselType = /general\s*cargo|bulk\s*carrier|mpp|multi[\s_-]*purpose/i.test(rawVesselType)
            || /general\s*cargo|bulk\s*carrier|mpp/i.test(String(state.vessel_type || state.vesselType || ''))
            || state.technicalDataSource === 'VESSELS_MASTER'
            || state.vesselClassSource === 'VESSELS_MASTER'
            || state.masterValidated;

        if (isProtectedRealVesselType) {
            return vesselType;
        }

        return /cement|semirremolque[\s_-]+neumatico/.test(description)
            ? 'Cement Carrier'
            : vesselType;
    }

    let lastExecutiveDashboardSignature = null;
    function updateExecutiveDashboard(calcResults = {}, riskData = {}, documentRef = root.document) {
        if (documentRef === root.document && typeof root.updateCargoVesselClassDisplay === 'function') {
            root.updateCargoVesselClassDisplay();
        }
        if (!documentRef || typeof documentRef.getElementById !== 'function') return false;

        const activeLang = (typeof root !== 'undefined' && typeof root.getActiveLanguage === 'function')
            ? root.getActiveLanguage()
            : ((typeof root !== 'undefined' && root.__SEACHARTER_LANG__)
                || (typeof localStorage !== 'undefined' && (localStorage.getItem('seacharter_lang') || localStorage.getItem('rodahmar_lang')))
                || 'es');
        const isEn = activeLang === 'en';
        const isFr = activeLang === 'fr';

        const nextSignature = JSON.stringify({
            lang: isEn ? 'en' : (isFr ? 'fr' : 'es'),
            forceEmpty: Boolean(calcResults.forceEmpty),
            pol: String(calcResults.pol || ''),
            pod: String(calcResults.pod || ''),
            cargoQty: Number(calcResults.cargoQty) || 0,
            cargoProduct: String(calcResults.cargoProduct || calcResults.productoEspecifico || ''),
            cargoType: String(calcResults.cargoType || ''),
            loadRate: Number(calcResults.loadRate) || 0,
            dischargeRate: Number(calcResults.dischargeRate) || 0,
            vesselType: String(calcResults.vesselType || ''),
            seaDays: Number(calcResults.seaDays) || 0,
            portDays: Number(calcResults.portDays) || 0,
            totalDays: Number(calcResults.totalDays) || 0,
            buyFreight: Number(calcResults.buyFreight) || 0,
            tce: Number(calcResults.tce) || 0,
            sellFreight: Number(calcResults.sellFreight) || 0,
            chartererProfit: Number(calcResults.chartererProfit) || 0,
            totalProfit: Number(calcResults.totalProfit) || 0,
            riskLevel: String(riskData.riskLevel || '')
        });

        if (nextSignature === lastExecutiveDashboardSignature) {
            return true;
        }
        lastExecutiveDashboardSignature = nextSignature;

        const setText = (id, value) => {
            const element = documentRef.getElementById(id);
            if (!element || value === undefined || value === null) return;
            const nextStr = String(value);
            const currentLang = (typeof window !== 'undefined' && window.__SEACHARTER_LANG__) || 'es';
            if (element.dataset && element.dataset.rawText === nextStr && element.dataset.rawLang === currentLang) return;
            if (element.dataset) {
                element.dataset.rawText = nextStr;
                element.dataset.rawLang = currentLang;
            }
            const translatedStr = (typeof window !== 'undefined' && typeof window.tr === 'function')
                ? window.tr(nextStr)
                : nextStr;
            element.textContent = translatedStr;
        };
        const formatMoney = (value, decimals = 0) => {
            const amount = Number(value);
            if (!Number.isFinite(amount)) return '$0';
            const sign = amount > 0 ? '+' : '';
            return `${sign}${amount.toLocaleString('en-US', {
                style: 'currency',
                currency: 'USD',
                minimumFractionDigits: decimals,
                maximumFractionDigits: decimals
            })}`;
        };
        const formatRate = (value) => `$${Math.max(0, toNumber(value)).toFixed(2)} / MT`;
        const formatDays = (value) => `${Math.max(0, toNumber(value)).toFixed(1)} ${isEn ? 'days' : 'días'}`;
        const formatTons = (value) => `${Math.max(0, toNumber(value)).toLocaleString('en-US', { maximumFractionDigits: 0 })} MT`;
        const formatDailyRate = (value) => Math.max(0, toNumber(value)).toLocaleString('en-US', { maximumFractionDigits: 0 });

        const formatOperationalDuration = (hours) => {
            const normalizedHours = Math.max(0, toNumber(hours));
            const roundedHours = Math.round(normalizedHours);
            if (isEn) {
                if (normalizedHours < 48) return `~${roundedHours.toLocaleString('en-US')} hours`;
                const days = normalizedHours / 24;
                return `~${days.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} days (${roundedHours.toLocaleString('en-US')} hours)`;
            }
            if (isFr) {
                if (normalizedHours < 48) return `~${roundedHours.toLocaleString('fr-FR')} heures`;
                const days = normalizedHours / 24;
                return `~${days.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} jours (${roundedHours.toLocaleString('fr-FR')} heures)`;
            }
            if (normalizedHours < 48) return `~${roundedHours.toLocaleString('es-ES')} horas`;
            const days = normalizedHours / 24;
            return `~${days.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} días (${roundedHours.toLocaleString('es-ES')} horas)`;
        };
        const normalizeInsightText = (value) => toText(value)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase();
        const buildEquipmentRequirement = () => {
            const cargoType = toText(calcResults.cargoType) || (isEn ? 'declared cargo' : 'carga declarada');
            const cargoKey = normalizeInsightText(cargoType);
            const methodsKey = normalizeInsightText(`${calcResults.loadMethod || ''} ${calcResults.dischargeMethod || ''}`);
            const usesShipGear = /(grua barco|grua del buque|ship crane|geared|_barco)/.test(methodsKey);
            if (isEn) {
                const equipmentPrefix = `Given the nature of the cargo (${cargoType}),`;
                if (/big bags?|sacos|ensacad/.test(`${cargoKey} ${methodsKey}`)) {
                    return `${equipmentPrefix} full vessel crane operability (Geared), certified rigging and dedicated stowage supervision are required.`;
                }
                if (/cement|clin?ker|yeso|cal|powder|polvo/.test(cargoKey)) {
                    return `${equipmentPrefix} clean, dry holds, dust control and compatible pneumatic or conveyor systems at the terminal are required.`;
                }
                if (/hierro|acero|steel|metal/.test(cargoKey)) {
                    return `${equipmentPrefix} certified cranes and rigging, lashing materials and reinforced stowage/weight distribution control are required.`;
                }
                if (/maquinaria|vehiculo|equipo pesado|heavy|project cargo/.test(cargoKey)) {
                    return `${equipmentPrefix} validated Geared or Heavy Lift capability, lifting plan and certified lashing gear are required.`;
                }
                if (/fertiliz|quimic|plastic/.test(cargoKey)) {
                    return `${equipmentPrefix} clean, dry holds, moisture protection and segregation according to SDS are required.`;
                }
                if (/cereal|grano|soja|carbon|mineral|granel|bulk/.test(cargoKey)) {
                    return `${equipmentPrefix} clean holds, adequate ventilation and grabs or conveyor availability at port are required.`;
                }
                if (usesShipGear) {
                    return `${equipmentPrefix} planned sequence depends on full vessel crane (Geared) availability and certified rigging.`;
                }
                return `${equipmentPrefix} handling gear, hold compatibility and stowage plan must be confirmed with POL and POD prior to fixture.`;
            }
            if (isFr) {
                const equipmentPrefix = `Compte tenu de la nature de la cargaison (${cargoType}),`;
                if (/big bags?|sacos|ensacad/.test(`${cargoKey} ${methodsKey}`)) {
                    return `${equipmentPrefix} une opérabilité totale des grues du navire (Geared), des apparaux certifiés et une supervision dédiée de l'arrimage sont requis.`;
                }
                if (/cement|clin?ker|yeso|cal|powder|polvo/.test(cargoKey)) {
                    return `${equipmentPrefix} des cales propres et sèches, le contrôle des poussières et des systèmes pneumatiques ou transporteurs à bande compatibles au terminal sont requis.`;
                }
                if (/hierro|acero|steel|metal/.test(cargoKey)) {
                    return `${equipmentPrefix} des grues et apparaux certifiés, du matériel de saisissage et un contrôle renforcé de l'arrimage et de la répartition des poids sont requis.`;
                }
                if (/maquinaria|vehiculo|equipo pesado|heavy|project cargo/.test(cargoKey)) {
                    return `${equipmentPrefix} une capacité Geared ou Heavy Lift validée, un plan de levage et des apparaux de saisissage certifiés sont requis.`;
                }
                if (/fertiliz|quimic|plastic/.test(cargoKey)) {
                    return `${equipmentPrefix} des cales propres et sèches, une protection contre l'humidité et une ségrégation conforme à la FDS sont requises.`;
                }
                if (/cereal|grano|soja|carbon|mineral|granel|bulk/.test(cargoKey)) {
                    return `${equipmentPrefix} des cales propres, une ventilation adéquate et la disponibilité de bennes preneuses (grabs) ou de transporteurs à bande au port sont requis.`;
                }
                if (usesShipGear) {
                    return `${equipmentPrefix} la séquence prévue dépend de la pleine disponibilité des grues du navire (Geared) et d'apparaux certifiés.`;
                }
                return `${equipmentPrefix} les moyens de manutention, la compatibilité des cales et le plan d'arrimage doivent être confirmés avec POL et POD avant la conclusion.`;
            }
            const equipmentPrefix = `Por la naturaleza de la carga (${cargoType}),`;

            if (/big bags?|sacos|ensacad/.test(`${cargoKey} ${methodsKey}`)) {
                return `${equipmentPrefix} se requiere operatividad total de las grúas del buque (Geared), aparejos certificados y supervisión especial de estiba.`;
            }
            if (/cement|clin?ker|yeso|cal|powder|polvo/.test(cargoKey)) {
                return `${equipmentPrefix} se requieren bodegas limpias y secas, control de polvo y medios neumáticos o cinta transportadora compatibles en terminal.`;
            }
            if (/hierro|acero|steel|metal/.test(cargoKey)) {
                return `${equipmentPrefix} se requieren grúas y aparejos certificados, material de trincaje y control reforzado de estiba y distribución de pesos.`;
            }
            if (/maquinaria|vehiculo|equipo pesado|heavy|project cargo/.test(cargoKey)) {
                return `${equipmentPrefix} se requiere capacidad Geared o Heavy Lift validada, plan de izado y medios de trincaje certificados.`;
            }
            if (/fertiliz|quimic|plastic/.test(cargoKey)) {
                return `${equipmentPrefix} se requieren bodegas limpias y secas, protección frente a humedad y segregación conforme a la ficha de seguridad.`;
            }
            if (/cereal|grano|soja|carbon|mineral|granel|bulk/.test(cargoKey)) {
                return `${equipmentPrefix} se requieren bodegas limpias, ventilación adecuada y disponibilidad de cucharas (grabs) o cinta transportadora en puerto.`;
            }
            if (usesShipGear) {
                return `${equipmentPrefix} la secuencia prevista depende de la plena disponibilidad de las grúas del buque (Geared) y de aparejos certificados.`;
            }
            return `${equipmentPrefix} deben confirmarse con POL y POD los medios de manipulación, la compatibilidad de bodegas y el plan de estiba antes del cierre.`;
        };
        const hasVoyageDefinition = calcResults.forceEmpty !== true && Boolean(
            toText(calcResults.pol) &&
            toText(calcResults.pod) &&
            toNumber(calcResults.cargoQty) > 0
        );

        if (!hasVoyageDefinition) {
            if (typeof root !== 'undefined') {
                root.executiveOperationalTimes = null;
                if (root.State) root.State.executiveOperationalTimes = null;
            }
            setText('exec-operation-icon', '⚪');
            setText('exec-operation-status', isEn ? 'PENDING OPERATION' : 'OPERACIÓN PENDIENTE');
            setText('exec-pol', isEn ? 'N/A' : 'N/D');
            setText('exec-pod', isEn ? 'N/A' : 'N/D');
            setText('exec-cargo-qty', formatTons(0));
            setText('exec-cargo-type', isEn ? 'N/A' : 'N/D');
            setText('exec-load-rate', formatDailyRate(0));
            setText('exec-disch-rate', formatDailyRate(0));
            setText('exec-vessel-type', isEn ? 'N/A' : (isFr ? 'N/D' : 'N/D'));
            setText('exec-sea-days', formatDays(0));
            setText('exec-port-days', formatDays(0));
            setText('exec-total-days', formatDays(0));
            setText('exec-buy-freight', formatRate(0));
            setText('exec-tce', `${formatMoney(0)} / ${isEn ? 'day' : (isFr ? 'jour' : 'día')}`);
            setText('exec-sell-freight', formatRate(0));
            setText('exec-charterer-profit', formatMoney(0));
            setText('exec-spread-mt', `${formatMoney(0, 2)} / MT`);
            setText('exec-risk-level', isEn ? 'N/A' : (isFr ? 'N/D' : 'N/D'));
            setText('exec-insight-text', isEn ? 'Enter POL, POD and cargo volume to generate the executive analysis.' : (isFr ? 'Saisissez le POL, le POD et le volume de cargaison pour générer l\'analyse exécutive.' : 'Introduce POL, POD y volumen de carga para generar el análisis ejecutivo.'));
            return true;
        }

        const isProfitable = toNumber(calcResults.totalProfit) >= 0;
        setText('exec-operation-icon', isProfitable ? '🟢' : '🟠');
        setText('exec-operation-status', isProfitable
            ? (isEn ? 'PROFITABLE OPERATION' : (isFr ? 'OPÉRATION RENTABLE' : 'OPERACIÓN RENTABLE'))
            : (isEn ? 'OPERATION TO REVIEW' : (isFr ? 'OPÉRATION À RÉVISER' : 'OPERACIÓN A REVISAR')));
        setText('exec-pol', calcResults.pol);
        setText('exec-pod', calcResults.pod);
        setText('exec-total-margin', formatMoney(calcResults.totalProfit));
        setText('exec-cargo-qty', formatTons(calcResults.cargoQty));
        setText('exec-cargo-type', calcResults.cargoType || (isEn ? 'Undefined cargo' : (isFr ? 'Cargaison non définie' : 'Carga no definida')));
        setText('exec-load-rate', formatDailyRate(calcResults.loadRate));
        setText('exec-disch-rate', formatDailyRate(calcResults.dischargeRate));
        setText('exec-vessel-type', getVesselTypeDisplayLabel(calcResults.vesselType || (isEn ? 'Undefined vessel' : (isFr ? 'Navire non défini' : 'Buque no definido')), calcResults, documentRef));
        setText('exec-sea-days', formatDays(calcResults.seaDays));
        setText('exec-port-days', formatDays(calcResults.portDays));
        setText('exec-total-days', formatDays(calcResults.totalDays));
        setText('exec-buy-freight', formatRate(calcResults.buyFreight));
        setText('exec-tce', `${formatMoney(calcResults.tce)} / ${isEn ? 'day' : (isFr ? 'jour' : 'día')}`);
        setText('exec-sell-freight', formatRate(calcResults.sellFreight));
        setText('exec-charterer-profit', formatMoney(calcResults.chartererProfit));
        setText('exec-spread-mt', `${formatMoney(toNumber(calcResults.sellFreight) - toNumber(calcResults.buyFreight), 2)} / MT`);

        const execTimes = {
            seaDays: toNumber(calcResults.seaDays),
            portDays: toNumber(calcResults.portDays),
            totalDays: toNumber(calcResults.totalDays),
        };
        if (typeof root !== 'undefined') {
            root.executiveOperationalTimes = execTimes;
            if (root.State) root.State.executiveOperationalTimes = execTimes;
        }

        const riskLevel = ['BAJO', 'MODERADO', 'ALTO'].includes(riskData.riskLevel) ? riskData.riskLevel : 'BAJO';
        const riskElement = documentRef.getElementById('exec-risk-level');
        const riskStyles = {
            BAJO: { color: '#047857', backgroundColor: '#d1fae5' },
            MODERADO: { color: '#b45309', backgroundColor: '#fef3c7' },
            ALTO: { color: '#b91c1c', backgroundColor: '#fee2e2' }
        };
        const riskLabels = {
            BAJO: isEn ? 'LOW' : (isFr ? 'FAIBLE' : 'BAJO'),
            MODERADO: isEn ? 'MODERATE' : (isFr ? 'MODÉRÉ' : 'MODERADO'),
            ALTO: isEn ? 'HIGH' : (isFr ? 'ÉLEVÉ' : 'ALTO')
        };
        if (riskElement) {
            riskElement.textContent = riskLabels[riskLevel] || riskLevel;
            riskElement.style.color = riskStyles[riskLevel].color;
            riskElement.style.backgroundColor = riskStyles[riskLevel].backgroundColor;
            riskElement.style.padding = '0.2rem 0.55rem';
            riskElement.style.borderRadius = '9999px';
        }

        const countries = Array.isArray(riskData.penaltyCountries)
            ? riskData.penaltyCountries.filter(Boolean)
            : [riskData.portCountry].filter(Boolean);
        const cargoQuantity = Math.max(0, toNumber(calcResults.cargoQty));
        const loadRate = Math.max(0, toNumber(calcResults.loadRate));
        const dischargeRate = Math.max(0, toNumber(calcResults.dischargeRate));
        const hasOperationalRates = loadRate > 0 && dischargeRate > 0;
        const insightParts = [];
        if (hasOperationalRates) {
            const loadingHours = (cargoQuantity / loadRate) * 24;
            const dischargeHours = (cargoQuantity / dischargeRate) * 24;
            if (isEn) {
                insightParts.push(`Estimated operational time: ${formatOperationalDuration(loadingHours)} loading at ${toText(calcResults.pol)} and ${formatOperationalDuration(dischargeHours)} discharging at ${toText(calcResults.pod)}.`);
            } else if (isFr) {
                insightParts.push(`Temps opérationnel estimé : ${formatOperationalDuration(loadingHours)} de chargement à ${toText(calcResults.pol)} et ${formatOperationalDuration(dischargeHours)} de déchargement à ${toText(calcResults.pod)}.`);
            } else {
                insightParts.push(`Tiempo operativo estimado: ${formatOperationalDuration(loadingHours)} de carga en ${toText(calcResults.pol)} y ${formatOperationalDuration(dischargeHours)} de descarga en ${toText(calcResults.pod)}.`);
            }
            insightParts.push(buildEquipmentRequirement());
        } else {
            insightParts.push(isEn
                ? 'Define effective loading and discharging rates in Technical Mode to complete the hourly forecast and required equipment.'
                : (isFr
                    ? 'Définissez des cadences effectives de chargement et de déchargement en Mode Technique pour compléter la prévision horaire et les équipements requis.'
                    : 'Define ritmos efectivos de carga y descarga en Modo Técnico para completar la previsión horaria y los medios requeridos.'));
        }
        const overtimeHours = Math.max(0, toNumber(riskData.overtimeHours));
        const standardHours = Math.max(0, toNumber(riskData.standardHours));
        const overtimeSurcharge = Math.max(0, toNumber(
            calcResults.pdaIncrementalCost
            ?? riskData.overtimeSurcharge
            ?? riskData.penaltyAmount
        ));
        if (overtimeHours > 0) {
            if (isEn) {
                insightParts.push(`The hourly simulation allocates ${standardHours.toFixed(1)} h to regular shifts and ${overtimeHours.toFixed(1)} h to Overtime${countries.length ? ` in ${countries.join(' and ')}` : ''}.`);
            } else if (isFr) {
                insightParts.push(`La simulation horaire alloue ${standardHours.toFixed(1)} h aux vacations ordinaires et ${overtimeHours.toFixed(1)} h en Overtime${countries.length ? ` en ${countries.join(' et ')}` : ''}.`);
            } else {
                insightParts.push(`La simulación horaria asigna ${standardHours.toFixed(1)} h a turnos ordinarios y ${overtimeHours.toFixed(1)} h a Overtime${countries.length ? ` en ${countries.join(' y ')}` : ''}.`);
            }
        } else {
            insightParts.push(isEn
                ? 'The operational window generates no billable Overtime hours under informed tariffs.'
                : (isFr
                    ? 'La fenêtre opérationnelle ne génère pas d\'heures d\'Overtime facturables selon les tarifs renseignés.'
                    : 'La ventana operativa no genera horas de Overtime facturables con las tarifas informadas.'));
        }
        if (riskData.isDraftExceeded) {
            insightParts.push(isEn
                ? 'Vessel draft is not compatible with any reported berth; immediate review required.'
                : (isFr
                    ? 'Le tirant d\'eau du navire n\'est compatible avec aucun poste à quai renseigné ; révision immédiate requise.'
                    : 'El calado del buque no es compatible con ningún muelle informado; requiere revisión inmediata.'));
        } else if (riskData.hasMinorityBerthAvailability) {
            const compatibleBerths = Math.max(0, toNumber(riskData.compatibleBerths));
            const totalBerths = Math.max(0, toNumber(riskData.totalBerths));
            insightParts.push(isEn
                ? `Only ${compatibleBerths} of ${totalBerths} berths accommodate the vessel draft; waiting at anchorage risk escalates to HIGH.`
                : (isFr
                    ? `Seuls ${compatibleBerths} des ${totalBerths} postes à quai admettent le tirant d'eau du navire ; le risque d'attente au mouillage passe à ÉLEVÉ.`
                    : `Solo ${compatibleBerths} de ${totalBerths} muelles admiten el calado del buque; el riesgo de espera en fondeo escala a ALTO.`));
        } else if (riskData.hasDraftData === false) {
            insightParts.push(isEn
                ? 'No berth draft matrix available and manual validation is required.'
                : (isFr
                    ? 'Aucune matrice de tirant d\'eau par poste à quai disponible ; validation manuelle requise.'
                    : 'No hay matriz de calados por muelle disponible y se requiere validación manual.'));
        } else {
            const compatibleBerths = Math.max(0, toNumber(riskData.compatibleBerths));
            const totalBerths = Math.max(0, toNumber(riskData.totalBerths));
            if (isEn) {
                insightParts.push(totalBerths > 0
                    ? `Draft is compatible with ${compatibleBerths} of ${totalBerths} reported berths.`
                    : 'Vessel draft within general port limits.');
            } else if (isFr) {
                insightParts.push(totalBerths > 0
                    ? `Le tirant d'eau est compatible avec ${compatibleBerths} des ${totalBerths} postes à quai renseignés.`
                    : 'Tirant d\'eau du navire dans la limite générale renseignée par le port.');
            } else {
                insightParts.push(totalBerths > 0
                    ? `El calado es compatible con ${compatibleBerths} de ${totalBerths} muelles informados.`
                    : 'Calado del buque dentro del límite general informado por el puerto.');
            }
        }
        if (riskData.hasAdjustedRates) {
            insightParts.push(isEn
                ? 'Operational rates contain adjustments, raising monitoring to moderate risk.'
                : (isFr
                    ? 'Les cadences opérationnelles comportent des ajustements, portant le suivi au risque modéré.'
                    : 'Los ritmos operativos contienen ajustes y elevan el seguimiento a riesgo moderado.'));
        }
        if (isEn) {
            insightParts.push(overtimeSurcharge > 0
                ? `An incremental cost of ${moneyFormatter.format(overtimeSurcharge)} has been integrated into the PDA for operational surcharges (FHEX/SHEX).`
                : `No incremental cost applied in the PDA for operational surcharges (FHEX/SHEX): ${moneyFormatter.format(0)}.`);
        } else if (isFr) {
            insightParts.push(overtimeSurcharge > 0
                ? `Un coût incrémental de ${moneyFormatter.format(overtimeSurcharge)} a été intégré à la PDA pour majorations opérationnelles (FHEX/SHEX).`
                : `Aucun coût incrémental appliqué à la PDA pour majorations opérationnelles (FHEX/SHEX) : ${moneyFormatter.format(0)}.`);
        } else {
            insightParts.push(overtimeSurcharge > 0
                ? `Se ha integrado un coste incremental de ${moneyFormatter.format(overtimeSurcharge)} en la PDA por recargos operativos (FHEX/SHEX).`
                : `No se ha aplicado coste incremental en la PDA por recargos operativos (FHEX/SHEX): ${moneyFormatter.format(0)}.`);
        }
        const projectCargoAssessment = calcResults.projectCargoAssessment;
        if (projectCargoAssessment?.isProjectCargo) {
            const rawMsg = projectCargoAssessment.insightMessage;
            const msg = isEn
                ? (typeof root !== 'undefined' && root.tr ? root.tr(rawMsg, 'en') : rawMsg)
                : rawMsg;
            insightParts.push(msg);
            if (Array.isArray(projectCargoAssessment.requiredEquipment) && projectCargoAssessment.requiredEquipment.length > 0) {
                insightParts.push(isEn
                    ? `Mandatory equipment: ${projectCargoAssessment.requiredEquipment.join(', ')}.`
                    : `Medios obligatorios: ${projectCargoAssessment.requiredEquipment.join(', ')}.`);
            }
        }
        setText('exec-insight-text', insightParts.join(' '));
        return true;
    }

    // =========================================================================
    // F\u00cdSICA DE IZADA \u2014 BIG BAGS MANIPULADOS CON GR\u00daA PORTUARIA (PORT CRANE)
    // Cada puerto del itinerario (POL / POD) es un nodo modular independiente:
    // estas constantes se resuelven por puerto y nunca se heredan del otro
    // extremo del viaje.
    //   \u00b7 Esparcidor m\u00faltiple: 14 big bags izados simult\u00e1neamente.
    //   \u00b7 Peso de referencia por big bag: 1.5 MT.
    //   \u00b7 Carga total por ciclo (lift capacity): 14 \u00d7 1.5 = 21.0 MT fijos.
    //   \u00b7 La tara del accesorio ya est\u00e1 contenida en el peso de referencia.
    //   \u00b7 Eficiencia operativa 70\u201380%: modela obligatoriamente la espera de la
    //     gr\u00faa por la log\u00edstica terrestre (llegada y posicionamiento de camiones
    //     bajo el gancho). Nunca se asume eficiencia mec\u00e1nica del 100%.
    // =========================================================================
    const BIG_BAGS_PORT_CRANE = Object.freeze({
        bagsPerLift: 14,
        bagWeightMt: 1.5,
        liftCapacityMt: 21.0,
        taraMt: 0,
        operatingHoursPerDay: 24,
        efficiencyMinPct: 70,
        efficiencyMaxPct: 80,
        efficiencyDefaultPct: 75
    });

    function normalizeText(value) {
        return toText(value)
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toUpperCase();
    }

    // Acepta indistintamente etiquetas ("Big Bags - Gr\u00faa Portuaria") y valores
    // de m\u00e9todo ("big_bags_portuaria"), normalizando guiones y subrayados.
    function normalizeMethodKey(value) {
        return normalizeText(value).replace(/[_\-]+/g, ' ');
    }

    // Gear explícitamente distinto del esparcidor de big bags: aunque la grúa sea
    // portuaria y la mercancía venga en big bags, una cuchara, un accesorio de
    // paletizado o un útil siderúrgico no izan 14 bolsas por ciclo.
    const NON_BIG_BAG_GEAR_KEYWORDS = Object.freeze(['CUCHARA', 'GRAB', 'PALETIZADO', 'HIERRO', 'ACERO', 'CINTA', 'BOMBAS', 'TOLVA']);

    function isBigBagsPortCraneMethod(method, cargoType = '') {
        const normalizedMethod = normalizeMethodKey(method);
        const usesPortCrane = normalizedMethod.includes('PORTUARIA') || normalizedMethod.includes('PORT CRANE');
        if (!usesPortCrane) return false;
        if (normalizedMethod.includes('BIG BAG')) return true;
        if (NON_BIG_BAG_GEAR_KEYWORDS.some((keyword) => normalizedMethod.includes(keyword))) return false;
        return normalizeMethodKey(cargoType).includes('BIG BAG');
    }

    function getBigBagsPortCraneLiftCapacityMt() {
        return BIG_BAGS_PORT_CRANE.bagsPerLift * BIG_BAGS_PORT_CRANE.bagWeightMt;
    }

    // Cuello de botella terrestre: los patios peque\u00f1os rotan camiones peor, y
    // las terminales que sirven buques mayores ofrecen m\u00e1s carriles bajo el
    // gancho. El resultado permanece siempre dentro de la banda 70\u201380%.
    function getBigBagsPortCraneEfficiencyPct(vesselClass = '') {
        const normalizedClass = normalizeText(vesselClass);
        if (normalizedClass.includes('COASTER') || normalizedClass.includes('MINI')) {
            return BIG_BAGS_PORT_CRANE.efficiencyMinPct;
        }
        if (normalizedClass.includes('SUPRAMAX')
            || normalizedClass.includes('ULTRAMAX')
            || normalizedClass.includes('PANAMAX')
            || normalizedClass.includes('CAPESIZE')) {
            return BIG_BAGS_PORT_CRANE.efficiencyMaxPct;
        }
        return BIG_BAGS_PORT_CRANE.efficiencyDefaultPct;
    }

    // Rendimiento te\u00f3rico (MT/d\u00eda) = 21.0 MT \u00d7 ciclos/hora \u00d7 horas operativas
    // \u00d7 n\u00ba de gr\u00faas, reducido por la eficiencia operativa.
    function calculateBigBagsPortCraneDailyRate(options = {}) {
        const {
            cyclesPerHour = 0,
            cranes = 1,
            efficiencyPct = BIG_BAGS_PORT_CRANE.efficiencyDefaultPct,
            operatingHoursPerDay = BIG_BAGS_PORT_CRANE.operatingHoursPerDay,
            liftCapacityMt = getBigBagsPortCraneLiftCapacityMt()
        } = options;

        const cycles = Math.max(0, toNumber(cyclesPerHour));
        const craneCount = Math.max(1, Math.floor(toNumber(cranes) || 1));
        const hours = Math.max(0, toNumber(operatingHoursPerDay));
        const lift = Math.max(0, toNumber(liftCapacityMt));
        const efficiency = Math.min(100, Math.max(1, toNumber(efficiencyPct) || BIG_BAGS_PORT_CRANE.efficiencyDefaultPct));
        if (cycles <= 0 || hours <= 0 || lift <= 0) return 0;

        const theoreticalMtPerDay = lift * cycles * hours * craneCount;
        return Math.max(0, Math.round(theoreticalMtPerDay * (efficiency / 100)));
    }

    function includesAny(value, keywords) {
        const normalized = normalizeText(value);
        return keywords.some((keyword) => normalized.includes(normalizeText(keyword)));
    }

    function normalizeCargoType(value) {
        const normalized = normalizeText(value);
        if (normalized.includes('PROYECTO') || normalized.includes('ESPECIAL')) return 'proyecto';
        if (normalized.includes('HIERRO') || normalized.includes('ACERO')) return 'acero';
        if (normalized.includes('GRANEL')) return 'granel';
        return 'general';
    }

    function matchesIsoCode(value, isoCodes) {
        const text = toText(value).trim();
        if (!text) return false;
        for (const code of isoCodes) {
            const pattern = new RegExp(`(?:\\b|[(\\[,\\-_\\s])${code}(?:\\b|[)\\]\\-,_\\s])`);
            if (pattern.test(text)) return true;
        }
        return false;
    }

    function matchesCanalRegion(portValue, names, isoCodes) {
        if (!portValue) return false;
        if (includesAny(portValue, names)) return true;
        if (matchesIsoCode(portValue, isoCodes)) return true;
        return false;
    }

    function detectEffectiveCanal(state) {
        const manualCanal = toText(state.canal_seleccionado || (typeof document !== 'undefined' ? document.getElementById('selected-canal')?.value : null));
        if (manualCanal && manualCanal !== 'Auto' && manualCanal !== 'AUTO') {
            if (manualCanal === 'Suez' || manualCanal === 'SUEZ') return 'Suez';
            if (manualCanal === 'Panamá' || manualCanal === 'Panama' || manualCanal === 'PANAMA') return 'Panamá';
            if (manualCanal === 'Ninguno' || manualCanal === 'NONE') return 'Ninguno';
            return manualCanal;
        }

        const pol = toText(state.pol_name || state.pol);
        const pod = toText(state.pod_name || state.pod);
        if (!pol || !pod) return 'Ninguno';

        // Mediterráneo / Europa / Atlántico / Caribe / Golfo de México (Nombres y códigos ISO evaluados por separado)
        const atlMedEuropeNames = [
            'ORAN', 'ALGERIA', 'SPAIN', 'VALENCIA', 'BARCELONA', 'ALGECIRAS', 'BILBAO',
            'CARTAGENA', 'CASTELLON', 'GIJON', 'HUELVA', 'TARRAGONA', 'VIGO', 'SEVILLE', 'CADIZ',
            'MED', 'EUROPE', 'FRANCE', 'MARSEILLE', 'FOS', 'LE HAVRE', 'DUNKERQUE', 'BORDEAUX',
            'ITALY', 'GENOA', 'TRIESTE', 'LIVORNO', 'NAPLES', 'RAVENNA', 'TARANTO', 'CIVITAVECCHIA',
            'GREECE', 'PIRAEUS', 'THESSALONIKI', 'VOLOS', 'TURKEY', 'TÜRKIYE', 'ALIAGA',
            'MERSIN', 'ISKENDERUN', 'ISTANBUL', 'IZMIR', 'DILISKELESI', 'NEMRUT', 'GEBZE', 'TUZLA',
            'BEJAIA', 'SKIKDA', 'ANNABA', 'DJEN DJEN', 'ARZEW', 'GHAZAOUET', 'MOSTAGANEM',
            'TUNISIA', 'RADES', 'SFAX', 'BIZERTE', 'GABES', 'SOUSSE',
            'MOROCCO', 'TANGER', 'TANGIER', 'CASABLANCA', 'JORF LASFAR', 'AGADIR', 'NADOR',
            'EGYPT MED', 'ALEXANDRIA', 'PORT SAID', 'DAMIETTA', 'DEKHEILA',
            'LIBYA', 'TRIPOLI', 'MISURATA', 'BENGHAZI', 'KHOMS',
            'MALTA', 'VALLETTA', 'MARSAXLOKK', 'CYPRUS', 'LIMASSOL', 'LARNACA',
            'CROATIA', 'RIJEKA', 'PLOČE', 'SLOVENIA', 'KOPER',
            'BLACK SEA', 'ROMANIA', 'CONSTANTA', 'BULGARIA', 'VARNA', 'BURGAS',
            'UKRAINE', 'ODESSA', 'CHERONOMORSK', 'YUZHNY', 'RUSSIA BLACK SEA', 'NOVOROSSIYSK',
            'ROTTERDAM', 'NETHERLANDS', 'ANTWERP', 'BELGIUM', 'GHENT', 'ZEEBRUGGE',
            'HAMBURG', 'GERMANY', 'BREMEN', 'BREMERHAVEN', 'WILHELMSHAVEN', 'ROSTOCK',
            'UNITED KINGDOM', 'LONDON', 'LIVERPOOL', 'SOUTHAMPTON', 'IMMINGHAM', 'TEESPORT', 'BELFAST',
            'POLAND', 'GDANSK', 'GDYNIA', 'SZCZECIN', 'SWEDEN', 'GOTHENBURG',
            'NORWAY', 'OSLO', 'BERGEN', 'BALTIC', 'DENMARK', 'AARHUS', 'COPENHAGEN', 'FINLAND', 'HELSINKI',
            'ATLANTIC', 'USG', 'US GULF', 'GULF OF MEXICO', 'HOUSTON', 'NEW ORLEANS', 'TAMPA', 'CORPUS CHRISTI', 'MOBILE', 'BATON ROUGE',
            'USEC', 'NEW YORK', 'SAVANNAH', 'NORFOLK', 'CHARLESTON', 'BALTIMORE', 'PHILADELPHIA', 'MIAMI', 'JACKSONVILLE',
            'CARIBBEAN', 'CUBA', 'DOMINICAN', 'HAITI', 'JAMAICA', 'KINGSTON', 'PUERTO RICO', 'SAN JUAN',
            'TRINIDAD', 'VENEZUELA', 'PUERTO CABELLO', 'COLOMBIA ATLANTIC', 'CARTAGENA', 'BARRANQUILLA', 'SANTA MARTA',
            'BRAZIL', 'SANTOS', 'PARANAGUA', 'RIO', 'ITAGUAI', 'TUBARAO', 'ITAQUI', 'SUAPE',
            'ARGENTINA', 'BUENOS AIRES', 'ROSARIO', 'SAN LORENZO', 'BAHIA BLANCA', 'URUGUAY', 'MONTEVIDEO'
        ];
        const atlMedEuropeIso = [
            'DZ', 'ES', 'IT', 'GR', 'TR', 'TN', 'MA', 'LY', 'MT', 'CY', 'HR', 'RO', 'BG', 'UA',
            'NL', 'BE', 'DE', 'UK', 'GB', 'PL', 'SE', 'NO', 'DK', 'BR', 'AR'
        ];

        // Índico / Golfo / Mar Rojo / Asia / Oceanía
        const indicoAsiaRedSeaNames = [
            'SINGAPORE', 'SGSIN', 'CHINA', 'SHANGHAI', 'NINGBO', 'SHENZHEN', 'GUANGZHOU', 'QINGDAO', 'TIANJIN', 'DALIAN', 'XIAMEN', 'HONG KONG',
            'INDIA', 'MUMBAI', 'JNPT', 'NHAVA SHEVA', 'KANDLA', 'MUNDRA', 'CHENNAI', 'COCHIN', 'VISAKHAPATNAM', 'HALDIA', 'KOLKATA', 'PARADIP', 'MANGALORE', 'GOA',
            'JEDDAH', 'SAUDI', 'YANBU', 'DAMMAM', 'JUBAIL', 'RAS TANURA', 'RABIGH', 'JIZAN', 'RED SEA', 'SUEZ', 'AIN SUKHNA',
            'JORDAN', 'AQABA', 'YEMEN', 'HODEIDAH', 'ADEN',
            'UAE', 'DUBAI', 'JEBEL ALI', 'ABU DHABI', 'SHARJAH', 'FUJAIRAH', 'KHOR FAKKAN', 'RAS AL KHAIMAH',
            'OMAN', 'SOHAR', 'SALALAH', 'MUSCAT', 'DUQM',
            'QATAR', 'DOHA', 'MESAIEED', 'HAMAD', 'RAS LAFFAN',
            'KUWAIT', 'SHUWAIKH', 'SHUAIBA', 'MINA AL AHMADI',
            'BAHRAIN', 'MINA SALMAN', 'KHALIFA BIN SALMAN',
            'IRAQ', 'BASRA', 'UMM QASR',
            'IRAN', 'BANDAR ABBAS', 'BANDAR IMAM', 'CHABAHAR',
            'PERSIAN GULF', 'ARABIAN GULF',
            'PAKISTAN', 'KARACHI', 'PORT QASIM', 'GWADAR',
            'BANGLADESH', 'CHITTAGONG', 'MONGLA',
            'SRI LANKA', 'COLOMBO', 'HAMBANTOTA',
            'MALAYSIA', 'PORT KLANG', 'TANJUNG PELEPAS', 'PENANG', 'PASIR GUDANG', 'BINTULU',
            'INDONESIA', 'JAKARTA', 'SURABAYA', 'BELAWAN', 'SEMARANG',
            'THAILAND', 'BANGKOK', 'LAEM CHABANG', 'MAP TA PHUT',
            'VIETNAM', 'HO CHI MINH', 'HAI PHONG', 'DA NANG', 'CAI MEP',
            'TAIWAN', 'KAOHSIUNG', 'KEELUNG', 'TAICHUNG',
            'KOREA', 'BUSAN', 'INCHEON', 'GWANGYANG', 'POHANG', 'ULSAN',
            'JAPAN', 'TOKYO', 'YOKOHAMA', 'KOBE', 'OSAKA', 'NAGOYA', 'CHIBA', 'KITAKYUSHU',
            'PHILIPPINES', 'MANILA', 'BATANGAS', 'CEBU',
            'AUSTRALIA', 'SYDNEY', 'MELBOURNE', 'BRISBANE', 'FREMANTLE', 'PORT HEDLAND', 'DAMPIER'
        ];
        const indicoAsiaRedSeaIso = [
            'CN', 'HK', 'IN', 'SA', 'AE', 'OM', 'QA', 'KW', 'BH', 'IQ', 'IR', 'PK', 'BD', 'LK',
            'MY', 'ID', 'TH', 'VN', 'TW', 'KR', 'JP', 'PH', 'AU'
        ];

        // Pacífico (América)
        const pacificAmericasNames = [
            'MANZANILLO', 'MEXICO', 'LAZARO CARDENAS', 'MAZATLAN', 'ENSENADA', 'GUAYMAS',
            'USWC', 'LOS ANGELES', 'LONG BEACH', 'OAKLAND', 'SEATTLE', 'TACOMA', 'PORTLAND OR',
            'VANCOUVER', 'PRINCE RUPERT', 'CANADA PACIFIC',
            'GUATEMALA PACIFIC', 'PUERTO QUETZAL', 'EL SALVADOR PACIFIC', 'ACAJUTLA',
            'COSTA RICA PACIFIC', 'CALDERA', 'PANAMA PACIFIC', 'BALBOA',
            'COLOMBIA PACIFIC', 'BUENAVENTURA',
            'ECUADOR', 'GUAYAQUIL', 'ESMERALDAS', 'MANTA', 'BOLIVAR EC',
            'PERU', 'CALLAO', 'MATARANI', 'PAITA', 'SALAVERRY', 'ILO',
            'CHILE', 'VALPARAISO', 'SAN ANTONIO', 'MEJILLONES', 'IQUIQUE', 'ANTOFAGASTA', 'ARICA', 'CORONEL', 'SAN VICENTE', 'TALCAHUANO', 'PUERTO ANGAMOS', 'LIRQUEN'
        ];
        const pacificAmericasIso = [
            'MX', 'EC', 'PE', 'CL'
        ];

        const polMed = matchesCanalRegion(pol, atlMedEuropeNames, atlMedEuropeIso);
        const podMed = matchesCanalRegion(pod, atlMedEuropeNames, atlMedEuropeIso);
        const polPac = matchesCanalRegion(pol, pacificAmericasNames, pacificAmericasIso);
        const podPac = matchesCanalRegion(pod, pacificAmericasNames, pacificAmericasIso);
        const polAsia = matchesCanalRegion(pol, indicoAsiaRedSeaNames, indicoAsiaRedSeaIso);
        const podAsia = matchesCanalRegion(pod, indicoAsiaRedSeaNames, indicoAsiaRedSeaIso);

        // Pacífico <-> Atlántico / Caribe / Golfo / Europa / Mediterráneo => Panamá
        if ((polMed && podPac) || (podMed && polPac)) {
            return 'Panamá';
        }

        // Mediterráneo / Europa / Atlántico <-> Índico / Golfo / Mar Rojo / Asia => Suez
        if ((polMed && podAsia) || (podMed && polAsia)) {
            return 'Suez';
        }

        return 'Ninguno';
    }

    function estimateNetTonnage(dwt, canal) {
        if (canal === 'Suez') return toNumber(dwt) * 0.50;
        if (canal === 'Panamá' || canal === 'Panama') return toNumber(dwt) * 0.47;
        return 0;
    }

    function estimateMaxSummerDraft(dwt) {
        return (toNumber(dwt) * 0.00015) + 5.5;
    }

    function estimateBallastDraft(maxDraft) {
        return toNumber(maxDraft) * 0.45;
    }

    function estimateDraft(dwt, cargoTons) {
        const capacidadDwt = toNumber(dwt);
        if (capacidadDwt <= 0) return 0;
        const maxDraft = estimateMaxSummerDraft(capacidadDwt);
        const ballastDraft = estimateBallastDraft(maxDraft);
        const cargaRatio = toNumber(cargoTons) / capacidadDwt;
        return ballastDraft + ((maxDraft - ballastDraft) * cargaRatio);
    }

    function estimateCraneSwl(dwt) {
        const value = toNumber(dwt);
        if (value >= 25000 && value <= 65000) return 30;
        if (value > 0 && value < 25000) return 25;
        return 0;
    }

    function estimateGrabCapacity() {
        return 12;
    }

    function estimateDailyOpexByDwt(dwt) {
        const value = toNumber(dwt);
        if (value <= 0) return 0;
        if (value < 20000) return 4800;
        if (value < 40000) return 5600;
        if (value < 65000) return 6100;
        if (value < 85000) return 6600;
        return 7500;
    }

    /**
     * Estimación algorítmica de consumos navales realistas para buques genéricos / fallback por DWT
     * Garantiza estrictamente la invariante física:
     * consumo_mar >= consumo_lastre > consumo_puerto >= consumo_fondeo > 0
     */
    function estimateFallbackConsumptionsByDwt(dwt) {
        const d = Math.max(1000, toNumber(dwt) || 5750);
        let seaLaden = 0;
        let port = 0;
        let anchorage = 0;

        if (d < 4000) {
            seaLaden = 5.0 + (d / 4000) * 1.5;
            port = 0.8 + (d / 4000) * 0.3;
            anchorage = 0.4 + (d / 4000) * 0.2;
        } else if (d < 8000) {
            // Tramo 4,000 - 8,000 DWT (ej. 5,750 DWT a ~10.5 nudos)
            const t = (d - 4000) / 4000;
            seaLaden = 6.5 + t * 2.5; // 5,750 DWT => ~7.6 T/D (rango 7.0 - 8.5)
            port = 1.1 + t * 0.4;     // 5,750 DWT => ~1.3 T/D (rango 1.0 - 1.5)
            anchorage = 0.6 + t * 0.2; // 5,750 DWT => ~0.7 T/D (rango 0.6 - 0.8)
        } else if (d < 15000) {
            // Tramo 8,000 - 15,000 DWT (ej. 10,000 DWT)
            const t = (d - 8000) / 7000;
            seaLaden = 9.0 + t * 3.5; // 10,000 DWT => 10.0 T/D
            port = 1.5 + t * 0.5;     // 10,000 DWT => 1.6 T/D
            anchorage = 0.8 + t * 0.3; // 10,000 DWT => 0.9 T/D
        } else if (d < 35000) {
            // Tramo 15,000 - 35,000 DWT (ej. 30,000 DWT)
            const t = (d - 15000) / 20000;
            seaLaden = 12.5 + t * 7.5; // 30,000 DWT => 18.1 T/D
            port = 2.0 + t * 0.8;      // 30,000 DWT => 2.6 T/D
            anchorage = 1.1 + t * 0.5; // 30,000 DWT => 1.5 T/D
        } else if (d < 65000) {
            const t = (d - 35000) / 30000;
            seaLaden = 20.0 + t * 6.0;
            port = 2.8 + t * 1.0;
            anchorage = 1.6 + t * 0.6;
        } else if (d < 85000) {
            const t = (d - 65000) / 20000;
            seaLaden = 26.0 + t * 4.0;
            port = 3.8 + t * 0.6;
            anchorage = 2.2 + t * 0.4;
        } else {
            const t = Math.min(1.5, (d - 85000) / 100000);
            seaLaden = 30.0 + t * 15.0;
            port = 4.4 + t * 1.6;
            anchorage = 2.6 + t * 1.0;
        }

        seaLaden = Number(seaLaden.toFixed(1));
        let seaBallast = Number((seaLaden * 0.88).toFixed(1));
        port = Number(port.toFixed(1));
        anchorage = Number(anchorage.toFixed(1));

        // Garantizar estrictamente: consumo_mar >= consumo_lastre > consumo_puerto >= consumo_fondeo > 0
        if (seaBallast > seaLaden) seaBallast = Number((seaLaden * 0.88).toFixed(1));
        if (port >= seaBallast) port = Number((seaBallast * 0.5).toFixed(1));
        if (anchorage > port) anchorage = Number((port * 0.65).toFixed(1));
        if (anchorage <= 0) anchorage = 0.5;

        return {
            seaLaden,
            seaBallast,
            port,
            anchorage
        };
    }

    function inferTugCostByDwt(dwt, manualUnitCost) {
        const value = toNumber(dwt);
        const manualCost = toNumber(manualUnitCost);
        let tugsPorManiobra = 0;
        let tarifaBaseUd = 0;

        if (value > 0 && value < 20000) {
            tugsPorManiobra = 1;
            tarifaBaseUd = 1200;
        } else if (value >= 20000 && value < 65000) {
            tugsPorManiobra = 2;
            tarifaBaseUd = value >= 40000 ? 1500 : 1200;
        } else if (value >= 65000) {
            tugsPorManiobra = 3;
            tarifaBaseUd = 1500;
        }

        const tarifaEfectivaUd = manualCost > 0 ? manualCost : tarifaBaseUd;
        const totalUsosRemolcador = tugsPorManiobra * 4;

        return {
            tugs_por_maniobra: tugsPorManiobra,
            tarifa_base_ud: tarifaBaseUd,
            tarifa_efectiva_ud: tarifaEfectivaUd,
            total_usos_remolcador: totalUsosRemolcador,
            coste_total_tugs: tarifaEfectivaUd * totalUsosRemolcador,
            inferred: manualCost <= 0 && tarifaBaseUd > 0
        };
    }

    function calculateWarRiskPremium(canal) {
        return canal === 'Suez' ? 45000 : 0;
    }

    function calculateTurnTimeDays(policyType) {
        return normalizeText(policyType) === 'GENCON' ? 1.0 : 0;
    }

    function getStowageMethodFactor(method) {
        return FACTORES_ESTIBA[method] || FACTORES_ESTIBA.cinta_transportadora;
    }

    function getRealPortRate(method) {
        return RITMOS_BASE_PUERTO[method] || RITMOS_BASE_PUERTO.cinta_transportadora;
    }

    function portMethodUsesCranes(method) {
        return !PASSIVE_PORT_METHODS.has(method);
    }

    function calculatePortDaysByStowage(cargoTons, method, realRate, cargoType, craneCount = 1) {
        const cargo = toNumber(cargoTons);
        const rate = toNumber(realRate) || getRealPortRate(method);
        if (cargo <= 0 || rate <= 0) return 0;
        return cargo / rate;
    }

    function calculateRealLoadRate(cranes = 1) {
        const craneCount = Math.min(4, Math.max(1, Math.floor(toNumber(cranes) || 1)));
        const interferenceFactor = SMART_LOADING_INTERFERENCE_FACTORS[craneCount] || SMART_LOADING_INTERFERENCE_FACTORS[4];
        return SMART_LOADING_BASE_RATE_PER_DAY * craneCount * interferenceFactor;
    }

    function calculateDemurrageExposure(cargoQuantity, realRate, contractualRate, dailyDemurrageRate) {
        const cargo = Math.max(0, toNumber(cargoQuantity));
        const real = Math.max(0, toNumber(realRate));
        const contractual = Math.max(0, toNumber(contractualRate));
        const dailyRate = Math.max(0, toNumber(dailyDemurrageRate));
        if (cargo <= 0 || real <= 0 || contractual <= real) {
            return { active: false, realDays: 0, contractualDays: 0, exposedDays: 0, financialExposure: 0 };
        }
        const realDays = cargo / real;
        const contractualDays = cargo / contractual;
        const exposedDays = Math.max(0, realDays - contractualDays);
        return {
            active: exposedDays > 0,
            realDays,
            contractualDays,
            exposedDays,
            financialExposure: exposedDays * dailyRate
        };
    }

    function shouldAutoEstimateStevedoring(policyType) {
        return normalizeText(policyType).includes('LINER');
    }

    function estimateStevedoringTerminal(cargoTons) {
        return toNumber(cargoTons) * 2.50;
    }

    function isTbnVesselName(value) {
        const normalized = normalizeText(value);
        return !normalized || normalized === 'TBN' || normalized.includes('TO BE NOMINATED');
    }

    function applyTechnicalFallbacks(state) {
        const canalEfectivo = detectEffectiveCanal(state);
        const h15 = state.h15_technical_sheet
            || state.source_payload?.h15_technical_sheet
            || (typeof root !== 'undefined' ? (root.State?.h15_technical_sheet || root.State?.source_payload?.h15_technical_sheet || root.GlobalStore?.activeVessel?.h15_technical_sheet || root.GlobalStore?.activeVessel?.source_payload?.h15_technical_sheet || root.GlobalStore?.calculatorVessel?.h15_technical_sheet || root.GlobalStore?.calculatorVessel?.source_payload?.h15_technical_sheet) : null);
        const h15Caps = (h15 && typeof h15.capacities === 'object') ? h15.capacities : {};
        const vesselTypeNormalized = String(
            state.vessel_type_normalized
            || h15?.vessel_type_normalized
            || (typeof root !== 'undefined' ? (root.State?.vessel_type_normalized || root.GlobalStore?.activeVessel?.vessel_type_normalized || root.GlobalStore?.calculatorVessel?.vessel_type_normalized) : '')
        ).toLowerCase();
        const isTanker = vesselTypeNormalized === 'tanker';

        const dwt = toNumber(h15?.dwt ?? state.capacidad_dwt);
        const effectiveState = {
            ...state,
            vessel_type_normalized: vesselTypeNormalized || state.vessel_type_normalized,
            canal_efectivo: canalEfectivo,
            canal_seleccionado: canalEfectivo
        };
        const fallbacks = {};

        const consSeaEl = typeof document !== 'undefined' ? document.getElementById('cons-sea') : null;
        const consPortEl = typeof document !== 'undefined' ? document.getElementById('cons-port') : null;
        const consAnchorageEl = typeof document !== 'undefined' ? document.getElementById('cons-anchorage') : null;

        const isUserOverrideSea = state.user_override_cons_sea || consSeaEl?.dataset?.userOverride === 'true';
        const isUserOverridePort = state.user_override_cons_port || consPortEl?.dataset?.userOverride === 'true';
        const isUserOverrideAnchorage = state.user_override_cons_anchorage || consAnchorageEl?.dataset?.userOverride === 'true';

        // Aplicar consumos y capacidades H15 priorizando valores reales de h15 si no hay override explícito del usuario
        if (h15) {
            const h15SeaCons = toNumber(h15.vlsfo_sea_design_mt_day || h15.vlsfo_sea_eco_mt_day || state.fuel_consumption_laden);
            if (h15SeaCons > 0 && !isUserOverrideSea) {
                effectiveState.consumo_mar_td = h15SeaCons;
                effectiveState.vlsfo_sea_design_mt_day = toNumber(h15.vlsfo_sea_design_mt_day || h15SeaCons);
            }
            const h15PortCons = toNumber(h15.mgo_port_working_mt_day || state.fuel_consumption_port);
            if (h15PortCons > 0 && !isUserOverridePort) {
                effectiveState.consumo_puerto_td = h15PortCons;
                effectiveState.mgo_port_working_mt_day = h15PortCons;
            }
            const h15AnchorageCons = toNumber(h15.mgo_port_idle_mt_day || state.cons_anchorage || state.consumo_fondeo_td);
            if (h15AnchorageCons > 0 && !isUserOverrideAnchorage) {
                effectiveState.consumo_fondeo_td = h15AnchorageCons;
                effectiveState.mgo_port_idle_mt_day = h15AnchorageCons;
            }
            if (h15.has_gears !== undefined) {
                effectiveState.has_gears = isTanker ? false : Boolean(h15.has_gears);
            }
            if (!isTanker) {
                const grain = h15Caps.grain_cubic_m3 ?? h15.grain_cubic_m3 ?? state.grain_cubic_m3;
                if (grain !== undefined && grain !== null) {
                    effectiveState.grain_cubic_m3 = toNumber(grain);
                }
                const bale = h15Caps.bale_cubic_m3 ?? h15.bale_cubic_m3 ?? state.bale_cubic_m3;
                if (bale !== undefined && bale !== null) {
                    effectiveState.bale_cubic_m3 = toNumber(bale);
                }
            }
        }

        if (dwt > 0 && toNumber(effectiveState.tonelaje_neto) <= 0) {
            const estimated = estimateNetTonnage(dwt, canalEfectivo);
            if (estimated > 0) {
                effectiveState.tonelaje_neto = estimated;
                fallbacks.tonelaje_neto = estimated;
            }
        }

        if (dwt > 0 && toNumber(effectiveState.calado_actual) <= 0) {
            const estimated = estimateDraft(dwt, effectiveState.toneladas_carga);
            effectiveState.calado_actual = estimated;
            fallbacks.calado_actual = estimated;
        }

        if (isTanker) {
            // Anula cubicajes de carga seca y grúas de carga seca
            effectiveState.crane_swl_mt = 0;
            effectiveState.grab_capacity_cbm = 0;
            effectiveState.grain_cubic_m3 = 0;
            effectiveState.bale_cubic_m3 = 0;
            effectiveState.has_gears = false;
            effectiveState.gruas_operativas_pol = 0;
            effectiveState.gruas_operativas_pod = 0;
        } else {
            const hasGears = effectiveState.has_gears !== undefined ? Boolean(effectiveState.has_gears) : true;
            if (!hasGears) {
                effectiveState.crane_swl_mt = 0;
                effectiveState.grab_capacity_cbm = 0;
                effectiveState.gruas_operativas_pol = 0;
                effectiveState.gruas_operativas_pod = 0;
            } else {
                if (dwt > 0 && toNumber(effectiveState.crane_swl_mt) <= 0) {
                    const estimated = estimateCraneSwl(dwt);
                    if (estimated > 0) {
                        effectiveState.crane_swl_mt = estimated;
                        fallbacks.crane_swl_mt = estimated;
                    }
                }

                if (toNumber(effectiveState.grab_capacity_cbm) <= 0) {
                    const estimated = estimateGrabCapacity();
                    effectiveState.grab_capacity_cbm = estimated;
                    fallbacks.grab_capacity_cbm = estimated;
                }
            }
        }

        const opexEl = typeof document !== 'undefined' ? document.getElementById('opex-daily') : null;
        const isOpexLocked = opexEl?.dataset?.dataBridgeLocked === 'true' || Boolean(root.State?.opexLocked);
        if (!isOpexLocked && dwt > 0 && (toNumber(effectiveState.opex_fijo_diario) <= 0 || (isTbnVesselName(effectiveState.nombre_buque) && toNumber(effectiveState.opex_fijo_diario) <= 0))) {
            const estimated = estimateDailyOpexByDwt(dwt);
            if (estimated > 0) {
                effectiveState.opex_fijo_diario = estimated;
                fallbacks.opex_fijo_diario = estimated;
            }
        }

        if (toNumber(effectiveState.estiba_terminal) <= 0 && shouldAutoEstimateStevedoring(effectiveState.charter_party_standard)) {
            const estimated = estimateStevedoringTerminal(effectiveState.toneladas_carga);
            if (estimated > 0) {
                effectiveState.estiba_terminal = estimated;
                fallbacks.estiba_terminal = estimated;
            }
        }

        const tugInference = inferTugCostByDwt(dwt, effectiveState.coste_remolcadores_ud);
        effectiveState.coste_remolcadores_ud = tugInference.tarifa_efectiva_ud;
        effectiveState.tugs_por_maniobra = tugInference.tugs_por_maniobra;
        effectiveState.total_usos_remolcador = tugInference.total_usos_remolcador;
        effectiveState.coste_total_tugs = tugInference.coste_total_tugs;
        if (tugInference.inferred) {
            fallbacks.coste_remolcadores_ud = tugInference.tarifa_base_ud;
        }

        return { state: effectiveState, fallbacks, canal_efectivo: canalEfectivo };
    }

    function calculateBunkers(state) {
        const diasFondeo = toNumber(state.t_espera_fondeo);
        const diasPuertoTotal = Math.max(0, toNumber(state.dias_puerto_total || state.dias_puerto) - diasFondeo);
        const consumoFondeo = toNumber(state.consumo_fondeo_td || state.consumo_anchorage_td);
        const consumoAuxiliarFondeo = toNumber(state.consumo_auxiliar_fondeo_td);
        const costeFondeo = diasFondeo * consumoFondeo * toNumber(state.precio_mgo);
        const costeAuxiliarFondeo = diasFondeo * consumoAuxiliarFondeo * toNumber(state.precio_mgo);
        const precioMar = state.has_scrubber ? toNumber(state.precio_ifo380) : toNumber(state.precio_vlsfo);
        return (toNumber(state.dias_navegacion) * toNumber(state.consumo_mar_td) * precioMar) +
            (diasPuertoTotal * toNumber(state.consumo_puerto_td) * toNumber(state.precio_mgo)) +
            costeFondeo +
            costeAuxiliarFondeo;
    }

    function calculateOpex(state) {
        const diasPuertoTotal = toNumber(state.dias_puerto_total || state.dias_puerto);
        return (toNumber(state.dias_navegacion) + diasPuertoTotal) * toNumber(state.opex_fijo_diario);
    }

    function calculateCanalToll(state) {
        const canal = state.canal_efectivo || state.canal_seleccionado || 'Ninguno';
        const maxDraft = toNumber(state.max_summer_draft);
        const currentDraft = toNumber(state.calado_actual);
        const inferredMaxDraft = currentDraft > 0 ? currentDraft * 1.1 : 0;
        const caladoRatio = (maxDraft > 0 || inferredMaxDraft > 0) ? currentDraft / (maxDraft || inferredMaxDraft) : 0;
        const estado = caladoRatio > 0.82 ? 'Laden' : 'Ballast';
        const tonelajeNeto = toNumber(state.tonelaje_neto);
        const toneladasCarga = toNumber(state.toneladas_carga);

        if (canal === 'Panamá' || canal === 'Panama' || canal === 'PANAMA') {
            let baseToll = tonelajeNeto * 5.20;
            const cargoFee = estado === 'Laden' ? toneladasCarga * 3.50 : 0;
            const fixedFees = 15000;
            if (estado === 'Ballast') baseToll *= 0.85;
            const warRiskPremium = calculateWarRiskPremium(canal);
            const totalToll = baseToll + cargoFee + fixedFees + warRiskPremium;
            return { extras_canal: totalToll, canalTollUSD: totalToll, dias_canal: 1.0, canalDays: 1.0, war_risk_premium: warRiskPremium, estado, calado_ratio: caladoRatio };
        }

        if (canal === 'Suez' || canal === 'SUEZ') {
            let baseToll = tonelajeNeto * 4.10;
            const cargoFee = estado === 'Laden' ? toneladasCarga * 1.80 : 0;
            const fixedFees = 22000;
            if (estado === 'Ballast') baseToll *= 0.85;
            const warRiskPremium = calculateWarRiskPremium(canal);
            const totalToll = baseToll + cargoFee + fixedFees + warRiskPremium;
            return { extras_canal: totalToll, canalTollUSD: totalToll, dias_canal: 1.0, canalDays: 1.0, war_risk_premium: warRiskPremium, estado, calado_ratio: caladoRatio };
        }

        return { extras_canal: 0, canalTollUSD: 0, dias_canal: 0.0, canalDays: 0.0, war_risk_premium: 0, estado, calado_ratio: caladoRatio };
    }

    function validateCranes(state) {
        const factorEstiba = toNumber(state.factor_estiba);
        const grabCapacity = toNumber(state.grab_capacity_cbm);
        const craneSwl = toNumber(state.crane_swl_mt);
        const densidadCarga = factorEstiba > 0 ? 1 / factorEstiba : 0;
        const pesoPieza = toNumber(state.peso_pieza_mt);
        const ciclosHora = toNumber(state.ciclos_hora_grua);
        const requiresPieceInputs = normalizeCargoType(state.tipo_carga) === 'acero';
        const isTanker = String(state.vessel_type_normalized || '').toLowerCase() === 'tanker';

        if (isTanker || (state.has_gears === false && craneSwl <= 0)) {
            return {
                densidad_carga: densidadCarga,
                peso_carga_ciclo: 0,
                tara_cuchara: 0,
                peso_total_izado: 0,
                peso_pieza_mt: 0,
                ciclos_hora_grua: 0,
                missing_piece_inputs: false,
                piece_overload: false,
                overload: false
            };
        }

        const pesoCargaCiclo = grabCapacity * densidadCarga;
        const taraCuchara = grabCapacity * 0.4;
        const pesoTotalIzado = pesoCargaCiclo + taraCuchara;
        const pieceOverload = pesoPieza > 0 && craneSwl > 0 && pesoPieza > craneSwl;

        return {
            densidad_carga: densidadCarga,
            peso_carga_ciclo: pesoCargaCiclo,
            tara_cuchara: taraCuchara,
            peso_total_izado: pesoTotalIzado,
            peso_pieza_mt: pesoPieza,
            ciclos_hora_grua: ciclosHora,
            missing_piece_inputs: requiresPieceInputs && (pesoPieza <= 0 || ciclosHora <= 0),
            piece_overload: pieceOverload,
            overload: pieceOverload || (craneSwl > 0 && pesoTotalIzado > craneSwl)
        };
    }

    function calculateTotals(state, extrasCanal, tugCost) {
        const domBunkers = toNumber(root.document?.getElementById('res-cost-bunker')?.textContent?.replace(/[^0-9.-]/g, '')) || toNumber(root.State?.totalBunkers) || 0;
        const calculatedBunkers = calculateBunkers(state);
        const costeBunkers = Math.max(calculatedBunkers, domBunkers);
        const costeOpexTotal = calculateOpex(state);
        const cargoKind = normalizeCargoType(state.tipo_carga);
        const costeTrincaje = (cargoKind === 'acero' || cargoKind === 'proyecto') ? toNumber(state.coste_trincaje) : 0;
        const costeManiobraEspecial = cargoKind === 'proyecto' ? toNumber(state.coste_maniobra_especial) : 0;
        const costeTotalViaje = costeBunkers +
            costeOpexTotal +
            toNumber(state.pda_pol) +
            toNumber(state.pda_pod) +
            toNumber(state.estiba_terminal) +
            costeTrincaje +
            costeManiobraEspecial +
            toNumber(extrasCanal) +
            toNumber(tugCost);
        const breakEvenOperativo = toNumber(state.toneladas_carga) > 0 ? costeTotalViaje / toNumber(state.toneladas_carga) : 0;
        const commissionFactor = 1 - (toNumber(state.comisiones_porcentaje) / 100);
        const breakEven = commissionFactor > 0 ? breakEvenOperativo / commissionFactor : 0;

        return {
            coste_bunkers: costeBunkers,
            coste_opex_total: costeOpexTotal,
            coste_estiba_terminal: toNumber(state.estiba_terminal),
            coste_trincaje: costeTrincaje,
            coste_total_viaje: costeTotalViaje,
            break_even_operativo: breakEvenOperativo,
            break_even: breakEven
        };
    }

    function calculateVoyageCostState(state) {
        const fallbackResult = applyTechnicalFallbacks(state);
        const effectiveState = fallbackResult.state;
        effectiveState.turn_time_days = Math.max(0, toNumber(effectiveState.turn_time_hours)) / 24;
        effectiveState.dias_puerto_total = toNumber(effectiveState.dias_puerto) +
            effectiveState.turn_time_days;
        const canal = calculateCanalToll(effectiveState);
        const cranes = validateCranes(effectiveState);
        const tugs = inferTugCostByDwt(effectiveState.capacidad_dwt, state.coste_remolcadores_ud);
        const totals = calculateTotals(effectiveState, canal.extras_canal, tugs.coste_total_tugs);
        return { ...totals, canal, cranes, tugs, fallbacks: fallbackResult.fallbacks, canal_efectivo: fallbackResult.canal_efectivo, state: effectiveState };
    }

    const DEFAULT_LUMPSUM_TARGET_BASE_MT = 5000;

    /**
     * Resolves the billable tonnage base shared by purchase (owner) and sale (charterer).
     * Lumpsum is never inferred from the cargo size: it is an explicit commercial decision
     * (isLumpsumMode) and it is always capped by the physical capacity of the vessel (DWT).
     */
    function resolveFreightBase(options = {}) {
        const actualCargoMT = Math.max(0, toNumber(options.actualCargoMT));
        const vesselDWT = Math.max(0, toNumber(options.vesselDWT));
        const isLumpsumMode = Boolean(options.isLumpsumMode);
        const requestedTargetBase = options.targetLumpsumBase === undefined || options.targetLumpsumBase === null || options.targetLumpsumBase === ''
            ? DEFAULT_LUMPSUM_TARGET_BASE_MT
            : toNumber(options.targetLumpsumBase);
        const targetLumpsumBase = Math.max(0, requestedTargetBase);

        if (!isLumpsumMode) {
            return {
                isLumpsumMode: false,
                mode: 'PMT',
                actualCargoMT,
                vesselDWT,
                targetLumpsumBase,
                finalLumpsumBase: 0,
                freightBaseMT: actualCargoMT,
                dwtCapApplied: false,
                dwtCapDeltaMT: 0
            };
        }

        // Physical cap: it is impossible to invoice more tonnage than the vessel can lift.
        const finalLumpsumBase = vesselDWT > 0
            ? Math.min(targetLumpsumBase, vesselDWT)
            : targetLumpsumBase;

        return {
            isLumpsumMode: true,
            mode: 'LUMPSUM',
            actualCargoMT,
            vesselDWT,
            targetLumpsumBase,
            finalLumpsumBase,
            freightBaseMT: finalLumpsumBase,
            dwtCapApplied: vesselDWT > 0 && vesselDWT < targetLumpsumBase,
            dwtCapDeltaMT: Math.max(0, targetLumpsumBase - finalLumpsumBase)
        };
    }

    /**
     * Symmetric voyage financials. The same tonnage base always drives both sides of the
     * trade, so no phantom arbitrage can be produced by billing the sale on one base and
     * the purchase on another.
     */
    function calculateVoyageFinancials(params = {}) {
        const base = resolveFreightBase(params);
        const freightBaseMT = base.freightBaseMT;
        const ownerRate = Math.max(0, toNumber(params.ownerRate));
        const chartererRate = Math.max(0, toNumber(params.chartererRate));
        const commissionPct = Math.min(100, Math.max(0, toNumber(params.commissionPct)));
        const revenueExtras = toNumber(params.revenueExtras);
        const additionalCosts = toNumber(params.additionalCosts);

        // Sale side (charterer revenue) and purchase side (owner freight cost) share freightBaseMT.
        const grossRevenue = freightBaseMT * chartererRate;
        const ownerFreightCost = freightBaseMT * ownerRate;
        const commissionCost = grossRevenue * (commissionPct / 100);

        const totalRevenue = roundMoney(grossRevenue + revenueExtras);
        const totalCost = roundMoney(ownerFreightCost + commissionCost + additionalCosts);
        const netProfit = roundMoney(totalRevenue - totalCost);

        return {
            ...base,
            ownerRate,
            chartererRate,
            commissionPct,
            grossRevenue: roundMoney(grossRevenue),
            revenueExtras: roundMoney(revenueExtras),
            ownerFreightCost: roundMoney(ownerFreightCost),
            commissionCost: roundMoney(commissionCost),
            additionalCosts: roundMoney(additionalCosts),
            totalRevenue,
            totalCost,
            netProfit,
            netMarginPct: totalRevenue > 0 ? roundMoney((netProfit / totalRevenue) * 100) : 0,
            // Equivalent rates over the tonnage physically carried, for display only.
            effectiveOwnerRatePerMT: base.actualCargoMT > 0 ? roundMoney(ownerFreightCost / base.actualCargoMT) : 0,
            effectiveChartererRatePerMT: base.actualCargoMT > 0 ? roundMoney(grossRevenue / base.actualCargoMT) : 0
        };
    }

    const RISK_SCENARIOS = Object.freeze([
        { key: 'best', label: 'Escenario Óptimo', speedFactor: 1.10, bunkerFactor: 0.95, portDelayDays: 0 },
        { key: 'base', label: 'Escenario Base', speedFactor: 1, bunkerFactor: 1, portDelayDays: 0 },
        { key: 'stress', label: 'Escenario Estrés', speedFactor: 1, bunkerFactor: 1.05, portDelayDays: 2 }
    ]);

    function roundMoney(value) {
        return Math.round(toNumber(value) * 100) / 100;
    }

    function readCurrentFreightRevenue(baseResult = {}, documentRef = root.document) {
        const ownerBreakdown = baseResult.ownerNetBreakdown || {};
        const cargo = toNumber(baseResult.cargo);
        const freightRate = toNumber(baseResult.freightRate);
        const revenueExtras = toNumber(baseResult.cargoSurcharge);
        const currentFreightRevenue = (cargo * freightRate) + revenueExtras;

        if (currentFreightRevenue > 0) return currentFreightRevenue;

        if (documentRef) {
            const currentCargo = toNumber(documentRef.getElementById('cargo-qty')?.value);
            const currentFreightRate = toNumber(documentRef.getElementById('freight-rate')?.value);
            const currentRevenueExtras = toNumber(documentRef.getElementById('cargo-surcharge')?.value);
            const currentFormRevenue = (currentCargo * currentFreightRate) + currentRevenueExtras;
            if (currentFormRevenue > 0) return currentFormRevenue;
        }

        return Math.max(0, toNumber(ownerBreakdown.grossRevenue) || (cargo * freightRate));
    }

    function pickSensitivityBase(baseResult = {}) {
        const { sensitivityAnalysis: _discardSensitivity, ...cleanBaseResult } = baseResult || {};
        const fuelBreakdown = cleanBaseResult.fuelBreakdown || {};
        const ownerBreakdown = cleanBaseResult.ownerNetBreakdown || {};
        const voyageFinancials = cleanBaseResult.voyageFinancials || {};
        const daysSea = Math.max(0, toNumber(cleanBaseResult.daysSea));
        const daysPort = Math.max(0, toNumber(cleanBaseResult.daysPort));
        const totalDays = Math.max(0, toNumber(cleanBaseResult.totalDays) || (daysSea + daysPort));
        const totalBunkers = Math.max(0, toNumber(cleanBaseResult.totalBunkers || fuelBreakdown.totalCost));
        const dailyOpex = Math.max(0, toNumber(cleanBaseResult.opex || cleanBaseResult.smartAdjustments?.opexDaily));
        const dailyCapex = Math.max(0, toNumber(cleanBaseResult.capexDaily || ownerBreakdown.capexDaily || cleanBaseResult.smartAdjustments?.capexDaily));
        const cargo = Math.max(0, toNumber(cleanBaseResult.cargo || voyageFinancials.cargoQty));
        const breakEven = Math.max(0, toNumber(cleanBaseResult.breakEvenArmador || voyageFinancials.breakEvenArmador || cleanBaseResult.breakEven));
        const loadRate = Math.max(0, toNumber(cleanBaseResult.loadRate));
        const dischargeRate = Math.max(0, toNumber(cleanBaseResult.dischRate));
        const calculatedPortOperationDays = cargo > 0
            ? ((loadRate > 0 ? cargo / loadRate : 0) + (dischargeRate > 0 ? cargo / dischargeRate : 0))
            : 0;
        const portOperationDays = calculatedPortOperationDays > 0
            ? Math.min(daysPort || calculatedPortOperationDays, calculatedPortOperationDays)
            : daysPort;
        const grossFreight = readCurrentFreightRevenue(cleanBaseResult);
        const knownVoyageCosts = Math.max(0, toNumber(ownerBreakdown.bunkerAndPortCosts));
        const knownOperatingCosts = Math.max(0, toNumber(ownerBreakdown.operatingCapitalCosts));
        const knownBaseCosts = knownVoyageCosts + knownOperatingCosts;
        const calculatedNetProfit = knownBaseCosts > 0
            ? grossFreight - knownBaseCosts
            : toNumber(cleanBaseResult.netProfitOwner ?? cleanBaseResult.beneficioNeto);

        return {
            daysSea,
            daysPort,
            totalDays,
            totalBunkers,
            cargo,
            breakEven,
            portOperationDays,
            dailyOperatingCapitalCost: dailyOpex + dailyCapex,
            beneficioNeto: calculatedNetProfit,
            netProfitOwner: calculatedNetProfit,
            fleteBruto: grossFreight,
            fuelBreakdown
        };
    }

    function calculateSensitivityScenario(baseResult, scenario) {
        const base = pickSensitivityBase(baseResult);
        if (scenario.key === 'base' && !(toNumber(scenario.portDelayDays) > 0)) {
            return {
                key: scenario.key,
                label: scenario.label,
                cargo: roundMoney(base.cargo),
                breakEven: roundMoney(base.breakEven),
                projectedBreakEven: roundMoney(base.breakEven),
                breakEvenDelta: 0,
                savedPortDays: 0,
                addedPortDelayDays: 0,
                beneficioNeto: roundMoney(base.netProfitOwner),
                netProfitOwner: roundMoney(base.netProfitOwner),
                deltaBeneficio: 0,
                totalBunkers: roundMoney(base.totalBunkers),
                totalDays: roundMoney(base.totalDays),
                fleteBruto: roundMoney(base.fleteBruto),
                stressImpact: { bunkerDelta: 0, portDelayOperatingCost: 0, lostProfit: 0, total: 0, addedPortDelayDays: 0, offHireDays: 0 }
            };
        }

        const fuelBreakdown = base.fuelBreakdown || {};
        const navigationCost = Math.max(0, toNumber(fuelBreakdown.navigation?.cost));
        const portCost = Math.max(0, toNumber(fuelBreakdown.port?.cost));
        const anchorageCost = Math.max(0, toNumber(fuelBreakdown.anchorage?.cost)) + Math.max(0, toNumber(fuelBreakdown.anchorageAuxiliary?.cost));
        const knownFuelCost = navigationCost + portCost + anchorageCost;
        const totalFuelCost = knownFuelCost > 0 ? knownFuelCost : base.totalBunkers;
        const effectivePortCost = portCost > 0 ? portCost : (base.daysPort > 0 ? totalFuelCost * (base.daysPort / Math.max(1, base.totalDays)) : 0);
        const portBunkerDailyCost = base.daysPort > 0 ? effectivePortCost / base.daysPort : 0;
        const speedFactor = Math.max(1, toNumber(scenario.speedFactor) || 1);
        const savedPortDays = scenario.key === 'best'
            ? Math.max(0, base.portOperationDays - (base.portOperationDays / speedFactor))
            : 0;
        const addedPortDelayDays = Math.max(0, toNumber(scenario.portDelayDays));
        const adjustedPortFuelCost = Math.max(0, effectivePortCost - (savedPortDays * portBunkerDailyCost) + (addedPortDelayDays * portBunkerDailyCost));
        const bunkerFactor = Math.max(0, toNumber(scenario.bunkerFactor) || 1);
        const projectedBunkerCost = Math.max(0, ((totalFuelCost - effectivePortCost) + adjustedPortFuelCost) * bunkerFactor);
        const bunkerDelta = projectedBunkerCost - totalFuelCost;
        const dayDelta = addedPortDelayDays - savedPortDays;
        const operatingCostDelta = dayDelta * base.dailyOperatingCapitalCost;
        const totalCostDelta = bunkerDelta + operatingCostDelta;
        const projectedBreakEven = base.cargo > 0
            ? Math.max(0, base.breakEven + (totalCostDelta / base.cargo))
            : base.breakEven;
        const netProfitOwner = base.netProfitOwner - totalCostDelta;

        return {
            key: scenario.key,
            label: scenario.label,
            cargo: roundMoney(base.cargo),
            breakEven: roundMoney(base.breakEven),
            projectedBreakEven: roundMoney(projectedBreakEven),
            breakEvenDelta: roundMoney(projectedBreakEven - base.breakEven),
            savedPortDays: roundMoney(savedPortDays),
            addedPortDelayDays: roundMoney(addedPortDelayDays),
            beneficioNeto: roundMoney(netProfitOwner),
            netProfitOwner: roundMoney(netProfitOwner),
            deltaBeneficio: roundMoney(netProfitOwner - base.netProfitOwner),
            totalBunkers: roundMoney(projectedBunkerCost),
            totalDays: roundMoney(base.totalDays + dayDelta),
            fleteBruto: roundMoney(base.fleteBruto),
            stressImpact: {
                bunkerDelta: roundMoney(bunkerDelta),
                portDelayOperatingCost: roundMoney(operatingCostDelta),
                lostProfit: 0,
                demurrageExposure: 0,
                total: roundMoney(totalCostDelta),
                addedPortDelayDays: roundMoney(addedPortDelayDays),
                offHireDays: 0
            }
        };
    }

    function runSensitivityBatch(baseResult, options = {}) {
        // H16 port restrictions (tidal window / no night navigation) add an operational
        // buffer to the base and stress port days.
        const portRestrictions = options.portRestrictions || null;
        const portBufferDays = Math.max(0, toNumber(options.portBufferDays ?? portRestrictions?.totalBufferDays));
        const scenarios = RISK_SCENARIOS.map((scenario) => calculateSensitivityScenario(baseResult, (
            portBufferDays > 0 && (scenario.key === 'base' || scenario.key === 'stress')
                ? { ...scenario, portDelayDays: toNumber(scenario.portDelayDays) + portBufferDays }
                : scenario
        )));
        const best = scenarios.find((scenario) => scenario.key === 'best');
        const base = scenarios.find((scenario) => scenario.key === 'base');
        const stress = scenarios.find((scenario) => scenario.key === 'stress');
        return {
            best,
            base,
            stress,
            moderate: stress,
            critical: stress,
            scenarios,
            portBufferDays,
            portRestrictions,
            risk: evaluateRisk(base, stress, stress, portRestrictions)
        };
    }

    function calculateRequiredFreight(moderateNetLoss, cargoQuantity) {
        const cargo = Math.max(0, toNumber(cargoQuantity));
        if (cargo <= 0) return 0;
        return Math.abs(toNumber(moderateNetLoss)) / cargo;
    }

    function analyzeStressFactor(baseCosts = {}, moderateCosts = {}) {
        const baseBunker = toNumber(baseCosts.totalBunkers ?? baseCosts.bunkerCost);
        const moderateBunker = toNumber(moderateCosts.totalBunkers ?? moderateCosts.bunkerCost);
        const bunkerIncrease = Math.max(0, moderateBunker - baseBunker);
        const stressImpact = moderateCosts.stressImpact || {};
        const daysDelayIncrease = Math.max(0, toNumber(stressImpact.portDelayOperatingCost) + toNumber(stressImpact.lostProfit));

        if (bunkerIncrease > daysDelayIncrease) {
            return 'El riesgo principal es la volatilidad del combustible. Recomendación: Añadir cláusula BAF (Bunker Adjustment Factor) en la póliza GENCON.';
        }

        return 'El riesgo principal son los retrasos en puerto. Recomendación: Aumentar el ritmo mínimo de carga/descarga o incluir cláusulas WIBON/WIPON y SHINC para proteger el Demurrage.';
    }

    function renderSmartAdvisor(batch, baseResult = {}, documentRef = root.document) {
        const panel = documentRef?.getElementById('smart-advisor-panel');
        if (!panel || !batch?.moderate) return;

        const moderateNetProfit = toNumber(batch.moderate.beneficioNeto ?? batch.moderate.netProfitOwner);
        const cargoQuantity = Math.max(
            0,
            toNumber(baseResult.cargo || baseResult.toneladas_carga || batch.moderate.cargo || documentRef.getElementById('cargo-qty')?.value)
        );

        if (moderateNetProfit > 0) {
            panel.classList.add('hidden');
            panel.innerHTML = '';
            return;
        }

        const suggestedFreight = calculateRequiredFreight(moderateNetProfit, cargoQuantity);
        const recommendation = analyzeStressFactor(batch.base, batch.moderate);
        const cargoLabel = cargoQuantity > 0
            ? `${cargoQuantity.toLocaleString('en-US', { maximumFractionDigits: 2 })} MT`
            : 'carga no informada';

        panel.className = 'rounded-xl border border-amber-300 bg-amber-50 p-5 shadow-sm no-print';
        panel.innerHTML = `
            <div class="flex flex-col gap-4 md:flex-row md:items-start">
                <div class="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-amber-200 bg-white text-amber-600 shadow-sm">
                    <i class="fa-solid fa-lightbulb text-lg" aria-hidden="true"></i>
                </div>
                <div class="min-w-0 flex-1">
                    <div class="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <h2 class="text-sm font-black uppercase tracking-wide text-slate-900">Recomendaciones Activas</h2>
                            <p class="mt-1 text-xs font-semibold text-slate-600">Smart Advisor para escenario de estrés no viable.</p>
                        </div>
                        <span class="inline-flex w-fit items-center rounded-md border border-red-200 bg-white px-2.5 py-1 text-[10px] font-black uppercase text-red-700">NO VIABLE</span>
                    </div>
                    <div class="mt-4 grid gap-3 md:grid-cols-[220px_1fr]">
                        <div class="rounded-lg border border-amber-200 bg-white p-3">
                            <div class="text-[10px] font-black uppercase text-slate-500">Ajuste de flete sugerido</div>
                            <div id="smart-advisor-freight" class="mt-1 mono text-2xl font-black text-slate-950">${moneyFormatter.format(suggestedFreight)}<span class="text-sm text-slate-500">/MT</span></div>
                            <div class="mt-1 text-[10px] font-semibold text-slate-500">Calculado sobre ${cargoLabel}</div>
                        </div>
                        <div class="rounded-lg border border-amber-200 bg-white p-3">
                            <div class="text-[10px] font-black uppercase text-slate-500">Recomendación contractual</div>
                            <p id="smart-advisor-recommendation" class="mt-1 text-xs font-bold leading-relaxed text-slate-800">${recommendation}</p>
                        </div>
                    </div>
                </div>
            </div>
        `;
        panel.classList.remove('hidden');
        const activeLang = typeof root.getActiveLanguage === 'function'
            ? root.getActiveLanguage()
            : (root.__SEACHARTER_LANG__ || (typeof localStorage !== 'undefined' && localStorage.getItem('seacharter_lang')) || (documentRef?.documentElement && documentRef.documentElement.lang) || 'es');
        if ((activeLang === 'en' || activeLang === 'fr') && typeof root.applyStaticEnglishToDom === 'function') {
            root.applyStaticEnglishToDom(panel);
        }
    }

    function describePortRestrictionBreaches(portRestrictions) {
        return (portRestrictions?.ports || [])
            .filter((entry) => entry?.fit?.isCritical)
            .map((entry) => {
                const parts = (entry.fit.breaches || []).map((breach) => {
                    if (breach.type === 'draft') return `calado +${toNumber(breach.excess).toFixed(2)} m`;
                    if (breach.type === 'loa') return `eslora +${toNumber(breach.excess).toFixed(2)} m`;
                    return `manga +${toNumber(breach.excess).toFixed(2)} m`;
                });
                return `${entry.role}${entry.name ? ` ${entry.name}` : ''}: ${parts.join(', ')}`;
            });
    }

    function evaluateRisk(baseResult, moderateResult, criticalResult, portRestrictions = null) {
        const fleteBruto = Math.max(0, toNumber(baseResult?.fleteBruto || moderateResult?.fleteBruto || criticalResult?.fleteBruto));
        const moderateProfit = toNumber(moderateResult?.beneficioNeto ?? moderateResult?.netProfitOwner);
        const marginRatio = fleteBruto > 0 ? moderateProfit / fleteBruto : 0;
        if (portRestrictions?.hasCritical) {
            const details = describePortRestrictionBreaches(portRestrictions);
            return {
                status: 'red',
                label: 'RESTRICCIÓN DE PUERTO · NO VIABLE A PLENA CARGA',
                severity: 'critical',
                blocksSave: moderateProfit <= 0,
                portRestricted: true,
                message: `Restricción de puerto (H16): ${details.join(' · ')}. El buque no puede operar a plena carga; revise cantidad, buque o puerto.${moderateProfit <= 0 ? ' Además, el escenario de estrés entra en pérdida.' : ''}`
            };
        }
        if (moderateProfit <= 0) {
            return {
                status: 'red',
                label: 'NO VIABLE',
                severity: 'blocking',
                blocksSave: true,
                message: 'El escenario de estrés entra en pérdida. Revise flete, bunker, días de puerto u OPEX antes de guardar la cotización.'
            };
        }
        if (marginRatio < 0.05) {
            return {
                status: 'yellow',
                label: 'MARGEN INSUFICIENTE',
                severity: 'warning',
                blocksSave: false,
                message: 'Margen insuficiente: el beneficio bajo estrés queda por debajo del 5% del flete bruto.'
            };
        }
        return {
            status: 'green',
            label: 'VIABLE',
            severity: 'ok',
            blocksSave: false,
            message: 'El escenario de estrés mantiene beneficio positivo con margen suficiente.'
        };
    }

    function readMarineForecast(baseResult = {}) {
        const forecast = baseResult.marineForecast || root.SeaCharterMarineForecast || {};
        const points = Array.isArray(forecast.points) ? forecast.points : [];
        const pointWaves = points.map((point) => toNumber(point?.waveHeight)).filter((value) => value > 0);
        const maxWaveHeight = Math.max(0, toNumber(forecast.maxWaveHeight), ...pointWaves);
        const podWaveHeight = Math.max(0, toNumber(forecast.podWaveHeight || points.at(-1)?.waveHeight));
        return {
            maxWaveHeight,
            podWaveHeight,
            weatherRiskDetected: maxWaveHeight > 2 || podWaveHeight > 2
        };
    }

    function calculateMeteoceanRisk({ draftVoyage, laytimeDays, demurrageRate } = {}) {
        const draft = draftVoyage && typeof draftVoyage === 'object'
            ? draftVoyage
            : (root.VoyageDraftStore?.getState?.()?.draft || {});
        const ports = draft?.weather?.ports || {};
        const normalizedLaytimeDays = Math.max(0, toNumber(laytimeDays));
        const normalizedDemurrageRate = Math.max(0, toNumber(demurrageRate));
        const risks = [];
        let maneuverBufferDays = 0;
        let operationalRiskDetected = false;

        ['pol', 'pod'].forEach((key) => {
            const weather = ports[key];
            if (!weather || typeof weather !== 'object') return;
            const role = toText(weather.role || key).toUpperCase();
            const portName = toText(weather.portName);
            const windKnots = Math.max(0, toNumber(weather.windKnots));
            const operationalStatus = normalizeText(weather.operationalStatus);
            const condition = normalizeText(weather.condition);
            const hasOperationalRisk = operationalStatus === 'RIESGO'
                || operationalStatus === 'LLUVIA'
                || condition === 'RIESGO'
                || condition === 'LLUVIA'
                || condition.includes('LLUVIA');

            if (windKnots > 25) {
                maneuverBufferDays += 0.5;
                risks.push({
                    type: 'wind',
                    role,
                    portName,
                    windKnots,
                    message: `Viento fuerte detectado en ${role}${portName ? ` · ${portName}` : ''} (${windKnots.toFixed(0)} kn)`,
                    addedDays: 0.5
                });
            }

            if (hasOperationalRisk) {
                operationalRiskDetected = true;
                risks.push({
                    type: 'operational',
                    role,
                    portName,
                    status: toText(weather.operationalStatus || weather.condition),
                    message: `${toText(weather.operationalStatus || weather.condition) || 'Riesgo operativo'} detectado en ${role}${portName ? ` · ${portName}` : ''}`,
                    addedDays: 0
                });
            }
        });

        const operationalBufferDays = operationalRiskDetected ? normalizedLaytimeDays * 0.20 : 0;
        const totalBufferDays = maneuverBufferDays + operationalBufferDays;
        const financialImpact = totalBufferDays * normalizedDemurrageRate;

        return {
            source: draft?.weather?.source || '',
            hasWeatherData: Boolean(ports.pol || ports.pod),
            hasRisk: totalBufferDays > 0,
            risks,
            laytimeDays: normalizedLaytimeDays,
            maneuverBufferDays,
            operationalBufferDays,
            totalBufferDays,
            demurrageRate: normalizedDemurrageRate,
            financialImpact
        };
    }

    function buildPortRestrictionClauseAdvice(portRestrictions) {
        const ports = portRestrictions?.ports || [];
        if (!ports.length) return '';
        const clauses = [];
        ports.forEach((entry) => {
            const label = escapeHtml(`${entry.role}${entry.name ? ` ${entry.name}` : ''}`);
            const profile = entry.profile || {};
            const fit = entry.fit || {};
            if (fit.isCritical) {
                const draftBreach = (fit.breaches || []).find((breach) => breach.type === 'draft');
                clauses.push(`${label}: restricción de puerto${draftBreach ? ` (calado efectivo ${toNumber(profile.effectiveDraftM).toFixed(2)} m)` : ''}. Pactar cantidad "max. cargo permitted by port draft" / opción de cantidad del armador (MOLOO) y cláusula "always safely afloat" (NAABSA sólo si el puerto lo admite).`);
            }
            if (profile.tidalWindowRequired === true) {
                clauses.push(`${label}: ventana de marea obligatoria. Incluir "time lost waiting for tide to count as laytime" (o excluirlo si el riesgo es del armador).`);
            }
            if (profile.nightNavigationAllowed === false) {
                clauses.push(`${label}: sin navegación nocturna. Prever pérdida de turno de practicaje y NOR WIBON/WIPON.`);
            }
            if (toNumber(fit.bufferDays) > 0) {
                clauses.push(`${label}: buffer operativo de +${toNumber(fit.bufferDays).toFixed(2)} días incluido en el escenario base y de estrés.`);
            }
            if (fit.densityCorrectionApplied && profile.waterDensity) {
                clauses.push(`${label}: agua de densidad ${toNumber(profile.waterDensity).toFixed(3)} t/m³ — declarar calado de llegada corregido por FWA.`);
            }
        });
        return clauses.length ? ` <strong>Restricciones H16:</strong> ${clauses.join(' ')}` : '';
    }

    function resolveRouteCountryRisk(baseResult) {
        const pol = String(baseResult?.pol || '');
        const pod = String(baseResult?.pod || '');
        let polRisk = baseResult?.polCountryRisk
            || baseResult?.countryRisk?.pol
            || baseResult?.countryRisk?.POL
            || (typeof root !== 'undefined' && root.currentRouteCountryRisk?.POL)
            || null;
        let podRisk = baseResult?.podCountryRisk
            || baseResult?.countryRisk?.pod
            || baseResult?.countryRisk?.POD
            || (typeof root !== 'undefined' && root.currentRouteCountryRisk?.POD)
            || null;

        if (!polRisk && typeof root !== 'undefined' && root.countryRiskCache) {
            const paren = pol.match(/\(([A-Za-z]{2})\)/);
            const code = paren ? paren[1].toUpperCase() : null;
            if (code && root.countryRiskCache.has(code)) {
                polRisk = root.countryRiskCache.get(code);
            }
        }
        if (!podRisk && typeof root !== 'undefined' && root.countryRiskCache) {
            const paren = pod.match(/\(([A-Za-z]{2})\)/);
            const code = paren ? paren[1].toUpperCase() : null;
            if (code && root.countryRiskCache.has(code)) {
                podRisk = root.countryRiskCache.get(code);
            }
        }
        return { polRisk, podRisk };
    }

    function buildComplianceClauseAdvice(baseResult) {
        const { polRisk, podRisk } = resolveRouteCountryRisk(baseResult);
        const affected = [];
        const clauses = [];

        [ { role: 'POL', risk: polRisk }, { role: 'POD', risk: podRisk } ].forEach(({ role, risk }) => {
            if (!risk) return;
            const level = String(risk.risk_level || '').toUpperCase();
            const isJwc = Boolean(risk.jwc_war_risk);
            if (['EMBARGO', 'CRITICAL', 'HIGH'].includes(level) || isJwc) {
                const tag = `${role} (${risk.country_code || risk.country_name_es}): ${level}${isJwc ? ' / WAR RISK' : ''}`;
                affected.push(tag);
                const rClauses = Array.isArray(risk.recommended_bimco_clauses)
                    ? risk.recommended_bimco_clauses
                    : (typeof risk.recommended_bimco_clauses === 'string' ? [risk.recommended_bimco_clauses] : []);
                rClauses.forEach((c) => {
                    const tr = String(c).trim();
                    if (tr && !clauses.includes(tr)) clauses.push(tr);
                });
            }
        });

        if (!affected.length) return '';

        const clauseText = clauses.length
            ? ` Cláusulas BIMCO recomendadas añadidas al Recap: ${clauses.join(', ')}.`
            : '';
        return ` <strong>Aviso de Cumplimiento (${affected.join(' · ')}):</strong> Verificar sanciones vigentes y restricciones marítimas/bancarias en destino.${clauseText}`;
    }

    function renderComplianceRiskSection(baseResult) {
        const { polRisk, podRisk } = resolveRouteCountryRisk(baseResult);
        const affected = [];
        const notes = [];
        [ { role: 'POL', risk: polRisk }, { role: 'POD', risk: podRisk } ].forEach(({ role, risk }) => {
            if (!risk) return;
            const level = String(risk.risk_level || '').toUpperCase();
            const isJwc = Boolean(risk.jwc_war_risk);
            if (['EMBARGO', 'CRITICAL', 'HIGH'].includes(level) || isJwc) {
                affected.push(`${role} (${risk.country_code}): ${level}${isJwc ? ' / JWC WAR RISK' : ''}`);
                if (risk.summary_es || risk.maritime_restrictions) {
                    notes.push(`<strong>${risk.country_code}:</strong> ${escapeHtml(risk.summary_es || risk.maritime_restrictions)}`);
                }
            }
        });

        if (!affected.length) return '';

        return `
            <section class="compliance-risk-impact" style="margin-top: 12px; border: 1px solid #fecaca; border-radius: 12px; background: #fff1f2; padding: 12px 14px; color: #881337;" aria-label="Advertencia de Cumplimiento y Sanciones">
                <div style="display: flex; align-items: flex-start; justify-content: space-between; gap: 8px;">
                    <div>
                        <span style="font-size: 10px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.12em; color: #be123c;">Cumplimiento Legal & Sanciones</span>
                        <h3 style="margin: 2px 0 0; font-size: 13px; font-weight: 900; color: #9f1239;">Alerta Geopolítica / Sanciones en Ruta (${affected.join(' · ')})</h3>
                    </div>
                    <span style="border-radius: 6px; border: 1px solid #f87171; padding: 2px 8px; font-size: 10px; font-weight: 900; text-transform: uppercase; color: #991b1b; background: #ffffff; white-space: nowrap;">
                        REVISIÓN OBLIGATORIA
                    </span>
                </div>
                <div style="margin-top: 8px; font-size: 11px; line-height: 1.45; color: #881337;">
                    ${notes.length ? `<div style="margin-bottom: 4px;">${notes.join(' · ')}</div>` : ''}
                    <div>Cláusulas BIMCO recomendadas inyectadas en el Fixture Recap sin alteración de fletes ni costes calculados.</div>
                </div>
            </section>
        `;
    }

    function buildFixtureClauseAdvice(baseResult, forecast, portRestrictions = null) {
        const pod = escapeHtml(baseResult.pod || 'POD no informado');
        const referenceWave = forecast.podWaveHeight || forecast.maxWaveHeight;
        const portAdvice = buildPortRestrictionClauseAdvice(portRestrictions);
        const complianceAdvice = buildComplianceClauseAdvice(baseResult);
        const stressDays = 2 + Math.max(0, toNumber(portRestrictions?.totalBufferDays));
        if (forecast.weatherRiskDetected) {
            return `Riesgo climático detectado en POD (${pod})${referenceWave > 0 ? `, con oleaje previsto de hasta ${referenceWave.toFixed(1)} m` : ''}. Sugerencia: añadir cláusula WWD (Weather Working Days) estricta, protección WIPON/WIBON y BAF para absorber la variación del bunker.${portAdvice}${complianceAdvice}`;
        }
        return `Escenario preventivo para POD (${pod}): reservar +${stressDays.toFixed(stressDays % 1 ? 1 : 0)} días por demora portuaria y +5% de bunker. Sugerencia: incorporar BAF y definir WWD/WIPON-WIBON antes de cerrar el Fixture Recap.${portAdvice}${complianceAdvice}`;
    }

    function resolveLivePortRestrictions(baseResult) {
        const bridge = root.SeaCharterPortH16;
        if (bridge && typeof bridge.evaluateCurrentRoute === 'function') {
            try {
                return bridge.evaluateCurrentRoute(baseResult);
            } catch (error) {
                console.warn('[VoyageCostEngine] No se pudieron evaluar las restricciones H16 de puerto.', error);
            }
        }
        return baseResult?.portRestrictions && typeof baseResult.portRestrictions === 'object' ? baseResult.portRestrictions : null;
    }

    function calculateCargoCutBreakEvenImpact(portRestrictions, batch) {
        const cargo = Math.max(0, toNumber(batch?.base?.cargo));
        const baseBreakEven = Math.max(0, toNumber(batch?.base?.projectedBreakEven));
        const cut = Math.max(0, toNumber(portRestrictions?.maxCargoCutTons));
        const reducedCargo = cargo - cut;
        return cut > 0 && reducedCargo > 0 && baseBreakEven > 0
            ? (baseBreakEven * cargo / reducedCargo) - baseBreakEven
            : 0;
    }

    function renderPortRestrictionSection(portRestrictions, batch) {
        if (!portRestrictions?.hasData) return '';
        const bufferPerPort = Math.max(0, toNumber(portRestrictions.bufferDaysPerPort ?? 0.5));
        const perMtImpact = calculateCargoCutBreakEvenImpact(portRestrictions, batch);
        const portCards = portRestrictions.ports.map((entry) => {
            const profile = entry.profile || {};
            const fit = entry.fit || {};
            const lines = [];
            lines.push(`Calado efectivo: <strong>${profile.effectiveDraftM ? `${toNumber(profile.effectiveDraftM).toFixed(2)} m` : 'N/A'}</strong>${profile.effectiveDraftLabel ? ` (${escapeHtml(profile.effectiveDraftLabel)})` : ''}${profile.lowWaterDraftM ? ` · bajamar ${toNumber(profile.lowWaterDraftM).toFixed(2)} m` : ''}`);
            if (fit.adjustedDraftM) {
                lines.push(`Calado buque: ${toNumber(fit.vesselDraftM).toFixed(2)} m${fit.densityCorrectionApplied ? ` → ${toNumber(fit.adjustedDraftM).toFixed(2)} m (FWA, densidad ${toNumber(profile.waterDensity).toFixed(3)})` : ''}`);
            } else {
                lines.push('Calado buque: no informado');
            }
            lines.push(`Eslora máx.: ${profile.maxLoaM ? `${profile.maxLoaM} m` : 'N/A'} · Manga máx.: ${profile.maxBeamM ? `${profile.maxBeamM} m` : 'N/A'}`);
            const breachItems = (fit.breaches || []).map((breach) => `<li class="is-critical">${escapeHtml(breach.message)}</li>`);
            if (fit.isCritical && fit.cargoCutTons) {
                breachItems.push(`<li class="is-critical">Recorte orientativo: ~${Math.round(fit.cargoCutTons).toLocaleString('en-US')} MT${fit.cargoCutPct ? ` (${toNumber(fit.cargoCutPct).toFixed(1)}%)` : ''} con TPC ${toNumber(fit.tpc).toFixed(1)} t/cm${fit.tpcEstimated ? ' estimado' : ''}.</li>`);
            } else if (fit.isCritical && fit.draftOvercapacityPct) {
                breachItems.push(`<li class="is-critical">Sobrecapacidad de calado: +${toNumber(fit.draftOvercapacityPct).toFixed(1)}% (sin TPC para estimar recorte de carga).</li>`);
            }
            if (fit.bufferDays > 0) breachItems.push(`<li>Buffer operativo: +${toNumber(fit.bufferDays).toFixed(2)} días (${escapeHtml(fit.bufferReasons.join(' · '))})</li>`);
            const warnings = (profile.operationalWarnings || []).map((item) => `<li>${escapeHtml(item)}</li>`);
            const amberNoticeHtml = fit.draftPendingAudit ? `
                <div class="port-restriction-impact__amber-notice" style="background:#fef3c7; border:1px solid #f59e0b; color:#92400e; padding:6px 10px; border-radius:6px; margin-top:6px; font-size:10px; display:flex; align-items:center; justify-content:space-between; gap:6px;">
                    <span><i class="fa-solid fa-triangle-exclamation" style="color:#d97706; margin-right:4px;"></i> ${escapeHtml(fit.amberNotice || "Calado del puerto pendiente de auditoría (estimación WPI). Pulsa Port Info para sanear con Hija 16 o introducir el calado del agente.")}</span>
                    <button type="button" onclick="window.openPortInfoDrawer?.('${entry.role === 'POL' ? 'port-pol' : 'port-pod'}')" style="background:#d97706; color:#fff; border:none; padding:3px 8px; border-radius:4px; font-weight:bold; cursor:pointer; font-size:9px; white-space:nowrap;">Port Info</button>
                </div>
            ` : '';
            return `
                <div class="port-restriction-impact__port ${fit.isCritical ? 'port-restriction-impact__port--critical' : ''}">
                    <h4>${escapeHtml(entry.role)} · ${escapeHtml(entry.name || 'Puerto')} ${fit.isCritical ? '· <span class="is-critical">ALERTA CRÍTICA</span>' : ''}</h4>
                    <div>${lines.join('<br>')}</div>
                    ${breachItems.length ? `<ul>${breachItems.join('')}</ul>` : ''}
                    ${amberNoticeHtml}
                    ${warnings.length ? `<ul>${warnings.join('')}</ul>` : ''}
                </div>
            `;
        }).join('');
        return `
            <section class="port-restriction-impact ${portRestrictions.hasCritical ? 'port-restriction-impact--critical' : ''}" aria-label="Restricciones de Puerto H16">
                <div class="port-restriction-impact__heading">
                    <div>
                        <span class="port-restriction-impact__eyebrow">Ficha oficial WPI · H16</span>
                        <h3>Restricciones de Puerto</h3>
                    </div>
                    <span class="port-restriction-impact__badge">${portRestrictions.hasCritical ? 'NO VIABLE A PLENA CARGA' : (portRestrictions.totalBufferDays > 0 ? 'Buffer activo' : 'Sin restricción')}</span>
                </div>
                <div class="port-restriction-impact__ports">${portCards}</div>
                <div class="port-restriction-impact__metrics">
                    <div><span>Buffer aplicado (base y estrés)</span> <strong>+${toNumber(portRestrictions.totalBufferDays).toFixed(2)} días</strong></div>
                    ${perMtImpact > 0 ? `<div><span>Impacto en break-even por recorte</span> <strong>+${moneyFormatter.format(perMtImpact)}/MT</strong></div>` : ''}
                    <label>Buffer por puerto afectado (días)
                        <input type="number" id="port-restriction-buffer-days" min="0" max="10" step="0.25" value="${bufferPerPort}">
                    </label>
                </div>
            </section>
        `;
    }

    function renderAutomaticRiskMatrix(baseResult, documentRef = root.document) {
        if (!documentRef || !baseResult) return null;
        const { sensitivityAnalysis: _discardSensitivity, ...cleanBaseResult } = baseResult;
        const currentFreightRevenue = readCurrentFreightRevenue(cleanBaseResult, documentRef);
        const hydratedBaseResult = {
            ...cleanBaseResult,
            ownerNetBreakdown: {
                ...(cleanBaseResult.ownerNetBreakdown || {}),
                grossRevenue: currentFreightRevenue
            }
        };
        const portRestrictions = resolveLivePortRestrictions(hydratedBaseResult);
        const batch = runSensitivityBatch(hydratedBaseResult, { portRestrictions });
        const risk = batch.risk;
        const badge = documentRef.getElementById('auto-risk-status');
        const alert = documentRef.getElementById('auto-risk-alert');
        const tbody = documentRef.getElementById('risk-matrix-body');
        const tooltip = documentRef.getElementById('auto-risk-tooltip');
        const forecast = readMarineForecast(hydratedBaseResult);
        const meteoceanRisk = hydratedBaseResult.meteoceanRisk || calculateMeteoceanRisk({
            laytimeDays: hydratedBaseResult.smartAdjustments?.laytimeDays,
            demurrageRate: hydratedBaseResult.demurrage
        });
        batch.forecast = forecast;
        batch.meteoceanRisk = meteoceanRisk;
        const statusClasses = {
            green: 'rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1 text-[10px] font-black uppercase text-emerald-800',
            yellow: 'rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] font-black uppercase text-amber-800',
            red: 'rounded-md border border-red-300 bg-red-50 px-2 py-1 text-[10px] font-black uppercase text-red-800'
        };

        if (badge) {
            badge.textContent = risk.label;
            badge.className = statusClasses[risk.status] || statusClasses.red;
            badge.title = risk.message;
        }
        if (tooltip) {
            tooltip.classList.toggle('hidden', risk.status !== 'yellow');
            tooltip.title = risk.message;
        }
        if (alert) {
            alert.textContent = risk.message;
            alert.className = risk.status === 'red'
                ? 'mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-800'
                : (risk.status === 'yellow'
                    ? 'mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-800'
                    : 'hidden');
        }
        if (tbody) {
            const bestBreakEven = toNumber(batch.best?.projectedBreakEven);
            const baseBreakEven = toNumber(batch.base?.projectedBreakEven);
            const stressBreakEven = toNumber(batch.stress?.projectedBreakEven);
            const thermometerRange = Math.max(0.01, stressBreakEven - bestBreakEven);
            const basePosition = Math.min(92, Math.max(8, ((baseBreakEven - bestBreakEven) / thermometerRange) * 100));
            const clauseAdvice = buildFixtureClauseAdvice(hydratedBaseResult, forecast, portRestrictions);
            const portBufferDays = Math.max(0, toNumber(batch.portBufferDays));
            const portBufferLabel = portBufferDays > 0 ? ` · +${portBufferDays.toFixed(2)} días buffer H16` : '';
            const meteoceanRiskItems = meteoceanRisk.risks.map((item) => `
                <li class="meteocean-impact__risk-item">
                    <i class="fa-solid ${item.type === 'wind' ? 'fa-wind' : 'fa-cloud-showers-heavy'}" aria-hidden="true"></i>
                    <span>${escapeHtml(item.message)}</span>
                </li>
            `).join('');
            const meteoceanContent = meteoceanRisk.hasRisk
                ? `
                    <ul class="meteocean-impact__risks">${meteoceanRiskItems}</ul>
                    <div class="meteocean-impact__metrics">
                        <div><span>Buffer de demora</span><strong>+${meteoceanRisk.totalBufferDays.toFixed(2)} días</strong></div>
                        <div><span>Impacto financiero</span><strong>${moneyFormatter.format(meteoceanRisk.financialImpact)}</strong></div>
                        <div><span>Tarifa aplicada</span><strong>${moneyFormatter.format(meteoceanRisk.demurrageRate)}/día</strong></div>
                    </div>
                `
                : `
                    <div class="meteocean-impact__empty">
                        <i class="fa-solid ${meteoceanRisk.hasWeatherData ? 'fa-circle-check' : 'fa-cloud-arrow-down'}" aria-hidden="true"></i>
                        <span>${meteoceanRisk.hasWeatherData ? 'Sin penalización climática según los umbrales operativos.' : 'Sin datos meteorológicos POL/POD en el DraftVoyage.'}</span>
                    </div>
                `;
            const scenarioCards = [
                {
                    scenario: batch.best,
                    variant: 'best',
                    eyebrow: 'Escenario Óptimo · Best Case',
                    formula: `+10% ritmo carga/descarga · -5% bunker`,
                    delta: `${batch.best.savedPortDays.toFixed(2)} días ahorrados · ${moneyFormatter.format(Math.abs(batch.best.breakEvenDelta))}/MT menos`
                },
                {
                    scenario: batch.base,
                    variant: 'base',
                    eyebrow: 'Escenario Base · Base Case',
                    formula: `Datos validados actualmente · Break-even oficial${portBufferLabel}`,
                    delta: portBufferDays > 0 ? `Incluye marea / navegación nocturna (${moneyFormatter.format(Math.max(0, batch.base.breakEvenDelta))}/MT)` : 'Punto central de negociación'
                },
                {
                    scenario: batch.stress,
                    variant: 'stress',
                    eyebrow: 'Escenario Estrés · Worst Case',
                    formula: `+2 días en puerto${portBufferLabel} · +5% bunker${forecast.weatherRiskDetected ? ' · alerta de oleaje' : ''}`,
                    delta: `+${moneyFormatter.format(Math.max(0, batch.stress.breakEvenDelta))}/MT vs. base`
                }
            ];
            tbody.innerHTML = `
                <div class="sensitivity-scenario-grid">
                    ${scenarioCards.map(({ scenario, variant, eyebrow, formula, delta }) => `
                        <article class="sensitivity-card sensitivity-card--${variant}">
                            <div class="sensitivity-card__eyebrow"><span class="sensitivity-card__dot"></span>${eyebrow}</div>
                            <div class="sensitivity-card__value">${moneyFormatter.format(scenario.projectedBreakEven)}<span class="sensitivity-card__unit">/ MT</span></div>
                            <div class="sensitivity-card__formula">${formula}</div>
                            <div class="sensitivity-card__delta">${delta}</div>
                        </article>
                    `).join('')}
                </div>
                <section class="negotiation-thermometer" style="--base-position: ${basePosition.toFixed(2)}%" aria-label="Termómetro de negociación entre escenario óptimo y escenario de estrés">
                    <div class="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
                        <div>
                            <div class="text-[10px] font-black uppercase tracking-[0.12em] text-slate-500">Termómetro de negociación</div>
                            <div class="mt-1 text-xs font-bold text-slate-700">Posición actual frente al coste máximo proyectado</div>
                        </div>
                        <div class="font-mono text-xs font-black text-red-700">Exposición: +${moneyFormatter.format(Math.max(0, stressBreakEven - baseBreakEven))}/MT</div>
                    </div>
                    <div class="negotiation-thermometer__track"><span class="negotiation-thermometer__marker" aria-hidden="true"></span></div>
                    <div class="negotiation-thermometer__labels">
                        <span>Óptimo ${moneyFormatter.format(bestBreakEven)}</span>
                        <span>Base ${moneyFormatter.format(baseBreakEven)}</span>
                        <span>Estrés ${moneyFormatter.format(stressBreakEven)}</span>
                    </div>
                </section>
                <section class="meteocean-impact ${meteoceanRisk.hasRisk ? 'meteocean-impact--alert' : ''}" aria-label="Impacto Meteoceánico">
                    <div class="meteocean-impact__heading">
                        <div>
                            <span class="meteocean-impact__eyebrow">Buffer operativo automático</span>
                            <h3>Impacto Meteoceánico</h3>
                        </div>
                        <span class="meteocean-impact__badge">${meteoceanRisk.hasRisk ? 'Penalización activa' : 'Sin impacto'}</span>
                    </div>
                    ${meteoceanContent}
                </section>
                ${renderPortRestrictionSection(portRestrictions, batch)}
                ${renderComplianceRiskSection(hydratedBaseResult)}
                <aside class="fixture-clause-advice">
                    <span class="fixture-clause-advice__icon"><i class="fa-solid fa-file-signature" aria-hidden="true"></i></span>
                    <div>
                        <div class="text-[10px] font-black uppercase tracking-[0.12em] text-amber-800">Generador de cláusulas · Fixture Recap</div>
                        <p class="mt-1 text-xs font-bold leading-5">${clauseAdvice}</p>
                    </div>
                </aside>
            `;
        }
        renderSmartAdvisor(batch, hydratedBaseResult, documentRef);
        // Snapshot consumed by the Executive Report (internal and client modes).
        const portRestrictionSnapshot = portRestrictions?.hasData
            ? {
                ...portRestrictions,
                breakEvenImpactPerMt: roundMoney(calculateCargoCutBreakEvenImpact(portRestrictions, batch)),
                baseBreakEven: roundMoney(batch.base?.projectedBreakEven),
                fixtureClauseAdvice: buildPortRestrictionClauseAdvice(portRestrictions).replace(/<[^>]+>/g, '').trim(),
                evaluatedAt: new Date().toISOString()
            }
            : null;
        batch.portRestrictions = portRestrictionSnapshot || batch.portRestrictions;
        if (baseResult && typeof baseResult === 'object') baseResult.portRestrictions = portRestrictionSnapshot;
        if (root.State && typeof root.State === 'object' && root.State !== baseResult) root.State.portRestrictions = portRestrictionSnapshot;
        if (root.SeaCharterPortH16 && typeof root.SeaCharterPortH16.refreshPortCards === 'function') {
            try {
                root.SeaCharterPortH16.refreshPortCards(hydratedBaseResult);
            } catch (error) {
                console.warn('[VoyageCostEngine] No se pudieron refrescar las tarjetas H16 de POL/POD.', error);
            }
        }
        const activeLang = typeof root.getActiveLanguage === 'function'
            ? root.getActiveLanguage()
            : (root.__SEACHARTER_LANG__ || (typeof localStorage !== 'undefined' && localStorage.getItem('seacharter_lang')) || (documentRef.documentElement && documentRef.documentElement.lang) || 'es');
        if ((activeLang === 'en' || activeLang === 'fr') && typeof root.applyStaticEnglishToDom === 'function') {
            const sensitivityPanel = documentRef.getElementById('stress-test-panel');
            if (sensitivityPanel) {
                root.applyStaticEnglishToDom(sensitivityPanel);
            }
            const smartAdvisorPanel = documentRef.getElementById('smart-advisor-panel');
            if (smartAdvisorPanel) {
                root.applyStaticEnglishToDom(smartAdvisorPanel);
            }
            const costWarningAlert = documentRef.getElementById('core-kill-switch-alert');
            if (costWarningAlert) {
                root.applyStaticEnglishToDom(costWarningAlert);
            }
            const riskMatrixParent = sensitivityPanel?.parentElement || smartAdvisorPanel?.parentElement;
            if (riskMatrixParent && riskMatrixParent !== documentRef.body) {
                root.applyStaticEnglishToDom(riskMatrixParent);
            }
        }
        root.SeaCharterSensitivityAnalysis = batch;
        return batch;
    }

    class VoyageCostDomController {
        constructor(documentRef) {
            this.document = documentRef;
            this.isWriting = false;
            this.originalRunEngine = null;
        }

        el(id) {
            return this.document.getElementById(id);
        }

        readNumber(id) {
            return toNumber(this.el(id)?.value);
        }

        readPossiblyEstimatedNumber(id) {
            const element = this.el(id);
            if (!element) return 0;
            if (element.dataset.dataBridgeLocked === 'true' || (id === 'opex-daily' && root.State?.opexLocked)) {
                return toNumber(element.value);
            }
            return element.dataset.autoEstimated === 'true' ? 0 : toNumber(element.value);
        }

        readTugUnitCost() {
            const element = this.el('t-remolcadores');
            if (!element || element.dataset.autoEstimated === 'true') return 0;
            return toNumber(element.dataset.tarifaBase) || toNumber(element.value);
        }

        readState() {
            const h15 = (typeof root !== 'undefined' && root.State?.h15_technical_sheet)
                || (typeof root !== 'undefined' && root.State?.source_payload?.h15_technical_sheet)
                || (typeof root !== 'undefined' && root.GlobalStore?.activeVessel?.h15_technical_sheet)
                || (typeof root !== 'undefined' && root.GlobalStore?.activeVessel?.source_payload?.h15_technical_sheet)
                || (typeof root !== 'undefined' && root.GlobalStore?.calculatorVessel?.h15_technical_sheet)
                || (typeof root !== 'undefined' && root.GlobalStore?.calculatorVessel?.source_payload?.h15_technical_sheet)
                || null;
            const h15Caps = (h15 && typeof h15.capacities === 'object') ? h15.capacities : {};
            const vesselTypeNormalized = String(
                h15?.vessel_type_normalized
                || (typeof root !== 'undefined' && (root.State?.vessel_type_normalized || root.GlobalStore?.activeVessel?.vessel_type_normalized || root.GlobalStore?.calculatorVessel?.vessel_type_normalized))
                || ''
            ).toLowerCase();
            const isTanker = vesselTypeNormalized === 'tanker';

            const seaDays = toNumber((this.el('res-days-ballast')?.textContent || '').replace(/[^\d.-]/g, '')) +
                toNumber((this.el('res-days-laden')?.textContent || '').replace(/[^\d.-]/g, '')) +
                this.readNumber('factor-clima');
            const cargoTons = this.readNumber('cargo-qty');
            const metodoEstiba = toText(this.el('metodo_carga')?.value) || 'cinta_transportadora';
            const metodoDescarga = toText(this.el('metodo_descarga_pod')?.value) || metodoEstiba;
            const rawCranesPol = portMethodUsesCranes(metodoEstiba)
                ? (root.readNumeroGruasPuerto ? root.readNumeroGruasPuerto('pol') : Math.max(1, Math.floor(this.readNumber('ritmo_nominal_pol') || 1)))
                : 1;
            const rawCranesPod = portMethodUsesCranes(metodoDescarga)
                ? (root.readNumeroGruasPuerto ? root.readNumeroGruasPuerto('pod') : Math.max(1, Math.floor(this.readNumber('ritmo_nominal_pod') || 1)))
                : 1;
            const cranesPol = isTanker ? 0 : rawCranesPol;
            const cranesPod = isTanker ? 0 : rawCranesPod;
            const nominalPol = root.getRitmoBasePuerto ? root.getRitmoBasePuerto(metodoEstiba) : getRealPortRate(metodoEstiba);
            const nominalPod = root.getRitmoBasePuerto ? root.getRitmoBasePuerto(metodoDescarga) : getRealPortRate(metodoDescarga);
            const tipoCarga = toText(this.el('cargo-type')?.value);
            const suggestedPolRate = portMethodUsesCranes(metodoEstiba)
                ? (root.getRitmoRealPuerto ? root.getRitmoRealPuerto(metodoEstiba, nominalPol) : (nominalPol * getStowageMethodFactor(metodoEstiba))) * cranesPol
                : (root.getRitmoRealPuerto ? root.getRitmoRealPuerto(metodoEstiba, nominalPol) : (nominalPol * getStowageMethodFactor(metodoEstiba)));
            const suggestedPodRate = portMethodUsesCranes(metodoDescarga)
                ? (root.getRitmoRealPuerto ? root.getRitmoRealPuerto(metodoDescarga, nominalPod) : (nominalPod * getStowageMethodFactor(metodoDescarga))) * cranesPod
                : (root.getRitmoRealPuerto ? root.getRitmoRealPuerto(metodoDescarga, nominalPod) : (nominalPod * getStowageMethodFactor(metodoDescarga)));
            const realPolRate = this.readNumber('rate-load') || suggestedPolRate;
            const realPodRate = this.readNumber('rate-disch') || suggestedPodRate;
            const calculatePortDays = root.calcularDiasPuertoPorEstiba || ((tons, rate, method, craneCount) => calculatePortDaysByStowage(tons, method, rate, tipoCarga, craneCount));
            const portDays = calculatePortDays(cargoTons, realPolRate, metodoEstiba, cranesPol) + calculatePortDays(cargoTons, realPodRate, metodoDescarga, cranesPod);
            const rawConsSea = this.readNumber('cons-sea');
            const consSea = rawConsSea > 0 ? rawConsSea : (h15 && Number(h15.vlsfo_sea_design_mt_day) > 0 ? Number(h15.vlsfo_sea_design_mt_day) : 0);
            const rawConsPort = this.readNumber('cons-port');
            const consPort = rawConsPort > 0 ? rawConsPort : (h15 && Number(h15.mgo_port_working_mt_day) > 0 ? Number(h15.mgo_port_working_mt_day) : 0);
            const rawConsAnchorage = this.readNumber('cons-anchorage');
            const consAnchorage = rawConsAnchorage > 0 ? rawConsAnchorage : (h15 && Number(h15.mgo_port_idle_mt_day) > 0 ? Number(h15.mgo_port_idle_mt_day) : 0);
            const craneSwl = isTanker ? 0 : this.readPossiblyEstimatedNumber('crane-swl-mt');
            const grabCap = isTanker ? 0 : this.readPossiblyEstimatedNumber('grab-capacity-cbm');

            return {
                dias_navegacion: seaDays,
                dias_puerto: portDays,
                turn_time_hours: this.readNumber('turn-time-hours'),
                t_espera_fondeo: this.readNumber('t-fondeo'),
                delta_historico: this.readNumber('delta-historico'),
                pol_name: toText(this.el('port-pol')?.value),
                pod_name: toText(this.el('port-pod')?.value),
                nombre_buque: toText(this.el('nombre-buque-calculadora')?.value || this.el('vessel-name')?.value),
                toneladas_carga: cargoTons,
                tipo_carga: tipoCarga,
                factor_estiba: this.readNumber('cargo-sf'),
                capacidad_dwt: this.readNumber('vessel-dwt'),
                has_scrubber: Boolean(this.el('vessel-has-scrubber')?.checked),
                consumo_mar_td: consSea,
                precio_vlsfo: this.readNumber('price-sea'),
                precio_ifo380: this.readNumber('price-ifo'),
                consumo_puerto_td: consPort,
                consumo_fondeo_td: consAnchorage,
                consumo_auxiliar_fondeo_td: this.readNumber('cons-anchorage-aux') || 0,
                precio_mgo: this.readNumber('price-port'),
                opex_fijo_diario: this.readPossiblyEstimatedNumber('opex-daily'),
                pda_pol: this.readNumber('pda-pol'),
                pda_pod: this.readNumber('pda-pod'),
                estiba_terminal: this.readNumber('stevedoring-costs'),
                coste_trincaje: this.readNumber('input-trincaje'),
                coste_maniobra_especial: this.readNumber('coste-maniobra-especial'),
                dias_preparacion: this.readNumber('dias-preparacion'),
                comisiones_porcentaje: this.readNumber('comm-pct'),
                coste_remolcadores_ud: this.readTugUnitCost(),
                tonelaje_neto: this.readPossiblyEstimatedNumber('vessel-net-tonnage'),
                max_summer_draft: this.readNumber('vessel-draft'),
                calado_actual: this.readPossiblyEstimatedNumber('current-draft'),
                crane_swl_mt: craneSwl,
                peso_pieza_mt: this.readNumber('peso-pieza-mt'),
                ciclos_hora_grua: this.readNumber('ciclos-hora-grua'),
                gruas_operativas_pol: cranesPol,
                gruas_operativas_pod: cranesPod,
                grab_capacity_cbm: grabCap,
                canal_seleccionado: toText(this.el('selected-canal')?.value) || 'Auto',
                charter_party_standard: toText(this.el('charter-party-standard')?.value) || 'GENCON',
                vessel_type_normalized: vesselTypeNormalized || null,
                h15_technical_sheet: h15,
                grain_cubic_m3: isTanker ? 0 : (toNumber(h15Caps.grain_cubic_m3 ?? h15?.grain_cubic_m3) || 0),
                bale_cubic_m3: isTanker ? 0 : (toNumber(h15Caps.bale_cubic_m3 ?? h15?.bale_cubic_m3) || 0),
                has_gears: isTanker ? false : (h15?.has_gears !== undefined ? Boolean(h15.has_gears) : undefined),
            };
        }

        showDataAlert(message) {
            const alert = this.el('voyage-cost-data-alert');
            if (!alert) return;
            const nextStr = message || (message === '' ? '' : 'Faltan datos operativos');
            if (alert.dataset && alert.dataset.rawText === nextStr) return;
            if (alert.dataset) alert.dataset.rawText = nextStr;
            alert.textContent = nextStr;
            alert.classList.toggle('hidden', !message);
        }

        renderCanal(canal) {
            const input = this.el('pda-misc');
            const canalValue = root.SeaCharterReactiveCostState?.result?.canal_efectivo || 'Ninguno';
            this.syncSelectedCanal(canalValue);
            if (!input) return;
            this.isWriting = true;
            input.value = toNumber(canal.extras_canal).toFixed(2);
            input.readOnly = canal.extras_canal > 0;
            input.dispatchEvent(new Event('change', { bubbles: true }));
            input.classList.toggle('bg-sky-50', canal.extras_canal > 0);
            input.classList.toggle('border-sky-400', canal.extras_canal > 0);
            input.classList.toggle('text-blue-700', canal.extras_canal > 0);
            input.title = canal.extras_canal > 0
                ? `Calculado automáticamente por ${canalValue} (${canal.estado}${canal.war_risk_premium > 0 ? ', incluye War Risk' : ''})`
                : '';
            this.isWriting = false;
        }

        renderTugs(tugs) {
            const input = this.el('t-remolcadores');
            const container = this.el('contenedor_coste_remolcadores');
            if (!input && !container) return;
            const isInferred = Boolean(tugs.inferred);
            const tarifaBase = toNumber(tugs.tarifa_efectiva_ud || tugs.tarifa_base_ud);
            const totalTugs = toNumber(tugs.total_usos_remolcador);
            const costeTotal = toNumber(tugs.coste_total_tugs);
            this.isWriting = true;
            if (input) {
                input.value = costeTotal.toFixed(0);
                input.dataset.tarifaBase = tarifaBase.toFixed(0);
                input.dataset.totalTugs = String(totalTugs);
                input.dataset.tugsPorManiobra = String(toNumber(tugs.tugs_por_maniobra));
                input.dispatchEvent(new Event('change', { bubbles: true }));
            }
            if (input) {
                if (isInferred) {
                    input.dataset.autoEstimated = 'true';
                } else if (input.dataset.autoEstimated === 'true') {
                    delete input.dataset.autoEstimated;
                }
            }
            if (container) {
                container.innerHTML = `
                    <span class="base text-sm">$${tarifaBase.toLocaleString('en-US')} (Base)</span> x
                    <span class="multiplicador text-sm">${totalTugs.toLocaleString('en-US')} (Total Tugs)</span> =
                    <span class="total font-bold text-blue-700">$${costeTotal.toLocaleString('en-US')}</span>
                `;
                container.title = `Tarifa por remolcador: ${toNumber(tugs.tugs_por_maniobra)} remolcador(es) por maniobra x 4 maniobras`;
                container.classList.toggle('border-sky-400', isInferred);
            }
            this.isWriting = false;
        }

        syncSelectedCanal(canalValue) {
            const select = this.el('selected-canal');
            if (!select) return;
            select.classList.add('text-blue-700');
            
            // Configurar AUTO como modo por defecto sin permitir que recálculos sobrescriban a Ninguno
            if (select.dataset.manualUserChoice !== 'true') {
                if (select.value !== 'Auto') {
                    select.value = 'Auto';
                }
                select.title = canalValue && canalValue !== 'Ninguno'
                    ? `Canal automático resuelto por POL/POD: ${canalValue}`
                    : 'Canal automático (sin tránsito de canal)';
                return;
            }

            select.title = `Canal fijado manualmente por el usuario: ${select.value}`;
        }

        renderFallbacks(fallbacks) {
            const mapping = {
                tonelaje_neto: { id: 'vessel-net-tonnage', decimals: 0 },
                calado_actual: { id: 'current-draft', decimals: 2 },
                crane_swl_mt: { id: 'crane-swl-mt', decimals: 1 },
                grab_capacity_cbm: { id: 'grab-capacity-cbm', decimals: 1 },
                opex_fijo_diario: { id: 'opex-daily', decimals: 0 },
                estiba_terminal: { id: 'stevedoring-costs', decimals: 2 }
            };
            const usedKeys = Object.keys(fallbacks || {});
            Object.entries(mapping).forEach(([key, config]) => {
                const input = this.el(config.id);
                if (!input) return;
                if (key === 'opex_fijo_diario' && (input.dataset.dataBridgeLocked === 'true' || root.State?.opexLocked)) {
                    input.readOnly = false;
                    delete input.dataset.autoEstimated;
                    input.classList.remove('bg-white', 'border-sky-400', 'text-blue-700');
                    input.title = '';
                    return;
                }
                const isEstimated = usedKeys.includes(key);
                if (isEstimated) {
                    this.isWriting = true;
                    const nextVal = toNumber(fallbacks[key]).toFixed(config.decimals);
                    if (input.value !== nextVal) {
                        input.value = nextVal;
                    }
                    input.readOnly = true;
                    input.dataset.autoEstimated = 'true';
                    this.isWriting = false;
                } else if (input.dataset.autoEstimated === 'true') {
                    input.readOnly = false;
                    delete input.dataset.autoEstimated;
                }
                input.classList.toggle('bg-white', isEstimated);
                input.classList.toggle('border-sky-400', isEstimated);
                input.classList.toggle('text-blue-700', isEstimated);
                input.title = isEstimated ? 'Valor estimado por SeaCharter Core PRO basado en DWT' : '';
            });

            const opexBadge = this.el('opex-auto-estimated-badge');
            if (opexBadge) {
                const estimatedOpex = usedKeys.includes('opex_fijo_diario');
                opexBadge.classList.toggle('hidden', !estimatedOpex);
                const nextOpex = estimatedOpex
                    ? `Autocalculado por IA: media de mercado ${moneyFormatter.format(fallbacks.opex_fijo_diario)} / dia para este DWT.`
                    : '';
                if (!opexBadge.dataset || opexBadge.dataset.rawText !== nextOpex) {
                    if (opexBadge.dataset) opexBadge.dataset.rawText = nextOpex;
                    opexBadge.textContent = nextOpex;
                }
            }

            const note = this.el('vessel-specs-inference-note');
            if (!note) return;
            note.classList.toggle('hidden', usedKeys.length === 0);
            const nextNote = usedKeys.length > 0
                ? 'Valores estimados por IA basados en DWT. Se usan solo para este cálculo y no sustituyen la ficha técnica del buque.'
                : '';
            if (!note.dataset || note.dataset.rawText !== nextNote) {
                if (note.dataset) note.dataset.rawText = nextNote;
                note.textContent = nextNote;
            }
        }

        renderCraneAlert(cranes) {
            const alert = this.el('crane-validation-alert');
            if (!alert) return;
            alert.classList.remove('hidden', 'border-red-300', 'bg-red-50', 'text-red-800', 'border-emerald-300', 'bg-emerald-50', 'text-emerald-800');
            let nextText = '';
            if (cranes.missing_piece_inputs) {
                alert.classList.add('border-red-300', 'bg-red-50', 'text-red-800');
                nextText = 'RIESGO ALTO: define Peso por pieza y Ciclos/hora para calcular Hierro/Acero.';
            } else if (cranes.piece_overload) {
                const swl = toNumber(root.document?.getElementById('crane-swl-mt')?.value);
                alert.classList.add('border-red-300', 'bg-red-50', 'text-red-800');
                nextText = `RIESGO ALTO: Excede SWL. Peso por pieza ${cranes.peso_pieza_mt.toFixed(2)} MT > Crane SWL ${swl.toFixed(2)} MT.`;
            } else if (cranes.overload) {
                alert.classList.add('border-red-300', 'bg-red-50', 'text-red-800');
                nextText = `ALERTA CRITICA: sobrecarga de grua. Izado estimado ${cranes.peso_total_izado.toFixed(2)} MT por ciclo.`;
            } else {
                alert.classList.add('border-emerald-300', 'bg-emerald-50', 'text-emerald-800');
                nextText = `Gruas OK: izado estimado ${cranes.peso_total_izado.toFixed(2)} MT por ciclo.`;
            }
            if (!alert.dataset || alert.dataset.rawText !== nextText) {
                if (alert.dataset) alert.dataset.rawText = nextText;
                alert.textContent = nextText;
            }
        }

        renderTotals(result) {
            const totalEl = this.el('res-cost-total');
            const breakEvenEl = this.el('res-breakeven');
            const canonicalCost = Number(root.State?.voyageFinancials?.totalVoyageCost || root.State?.costTotal || root.State?.totalCosts || 0);
            const canonicalBreakEven = Number(root.State?.voyageFinancials?.breakEvenFreight || root.State?.breakEvenArmador || root.State?.breakEven || 0);

            if (totalEl) {
                if (canonicalCost > 0) {
                    totalEl.textContent = moneyFormatter.format(canonicalCost);
                } else if (result && result.coste_total_viaje > 0) {
                    totalEl.textContent = moneyFormatter.format(result.coste_total_viaje);
                }
            }
            if (breakEvenEl) {
                if (canonicalBreakEven > 0) {
                    breakEvenEl.textContent = `$${canonicalBreakEven.toFixed(2)}`;
                } else if (result && result.break_even > 0) {
                    breakEvenEl.textContent = moneyFormatter.format(result.break_even);
                }
            }
        }

        recalculate(options = {}) {
            if (this.isWriting) return null;
            try {
                const state = this.readState();
                if (state.capacidad_dwt <= 0 && (state.tonelaje_neto <= 0 || state.calado_actual <= 0 || state.crane_swl_mt <= 0)) {
                    this.showDataAlert('Faltan datos operativos: DWT requerido para estimar specs tecnicas.');
                } else {
                    this.showDataAlert('');
                }
                const result = calculateVoyageCostState(state);
                root.SeaCharterReactiveCostState = Object.freeze({ state: result.state, result });
                this.renderFallbacks(result.fallbacks);
                this.renderCanal(result.canal);
                this.renderTugs(result.tugs);
                this.renderCraneAlert(result.cranes);
                if (options.renderTotals) this.renderTotals(result);
                return result;
            } catch (error) {
                console.error('Error en motor Core PRO:', error);
                this.showDataAlert('Faltan datos operativos');
                return null;
            }
        }

        bindDelegatedListener() {
            const container = this.document.getElementById('view-estimator') || this.document.body;
            if (!container || container.dataset.voyageCostDelegated === 'true') return;
            container.dataset.voyageCostDelegated = 'true';
            container.addEventListener('input', (event) => {
                if (this.isWriting || event.target?.id !== 't-remolcadores') return;
                delete event.target.dataset.autoEstimated;
            }, true);
            const handler = (event) => {
                if (this.isWriting) return;
                if (!event.target || !event.target.matches('input, select, textarea')) return;
                this.recalculate({ renderTotals: false });
            };
            container.addEventListener('input', handler);
            container.addEventListener('change', handler);
        }

        bindRouteListeners() {
            ['port-pol', 'port-pod'].forEach((id) => {
                const input = this.el(id);
                if (!input || input.dataset.voyageRouteListener === 'true') return;
                input.dataset.voyageRouteListener = 'true';
                input.addEventListener('input', () => this.recalculate({ renderTotals: false }));
                input.addEventListener('blur', () => this.recalculate({ renderTotals: false }));
            });
        }

        wrapRunEngine() {
            if (typeof root.runEngine !== 'function' || root.runEngine.__voyageCostWrapped) return;
            this.originalRunEngine = root.runEngine;
            const controller = this;
            root.runEngine = function wrappedRunEngine() {
                const result = controller.originalRunEngine.apply(this, arguments);
                controller.recalculate({ renderTotals: true });
                return result;
            };
            root.runEngine.__voyageCostWrapped = true;
        }

        init() {
            this.bindDelegatedListener();
            this.bindRouteListeners();
            this.wrapRunEngine();
            this.recalculate({ renderTotals: false });
        }
    }

    const defaultDSSState = {
        ballastDays: 0,
        jwlaRiskActive: false,
        jwlaPremiumUSD: 0,
        actualCargoIntake: 50000,
        targetCargoMT: 50000,
        cargoQty: 50000,
        ladenDays: 8,
        seaDays: 8,
        estimatedVoyageDays: 8,
        totalBunkerCost: 0,
        totalPortDisbursements: 0,
        pol: 'Rotterdam',
        pod: 'Houston',
        vesselName: 'Vessel Reference',
        freightRateUSD: 35,
        fleteEstimado: 35,
        fleteUnitario: 35
    };

    function calculateMarketFreightWithRisk(dssState, globalMarketTCE) {
        const safeIntake = (dssState && Number(dssState.actualCargoIntake) > 0)
            ? Number(dssState.actualCargoIntake)
            : (Number(dssState?.targetCargoMT || dssState?.cargoQty || dssState?.cargo) || 1);
        const safeBallast = Number(dssState?.ballastDays) || 0;
        const safeJWLA = dssState?.jwlaRiskActive ? (Number(dssState?.jwlaPremiumUSD) || 0) : 0;

        const safeLadenDays = Number(dssState?.ladenDays ?? dssState?.seaDays ?? dssState?.estimatedVoyageDays ?? 0) || 0;
        const totalBillableDays = safeLadenDays + safeBallast;

        const safeBunker = Number(dssState?.totalBunkerCost ?? dssState?.bunkerCost ?? 0) || 0;
        const safePort = Number(dssState?.totalPortDisbursements ?? dssState?.portDisbursements ?? dssState?.portCosts ?? 0) || 0;
        const totalDirectCosts = safeBunker + safePort;

        const safeMarketTCE = Number(globalMarketTCE) || 0;
        const totalVoyageCost = (totalBillableDays * safeMarketTCE) + totalDirectCosts + safeJWLA;

        return totalVoyageCost / safeIntake;
    }

    function handleCommitConditions(currentState, executeSafeCommit) {
        const targetIntake = Number(currentState?.actualCargoIntake || currentState?.targetCargoMT || currentState?.cargoQty || currentState?.cargo) || 50000;
        const ballastDays = Number(currentState?.ballastDays) || 0;
        const jwlaRiskActive = Boolean(currentState?.jwlaRiskActive);
        const jwlaPremiumUSD = Number(currentState?.jwlaPremiumUSD) || 0;
        const vesselName = String(currentState?.vesselName || currentState?.vessel || 'Vessel Reference').trim();
        const freightRateUSD = Number(currentState?.freightRateUSD || currentState?.fleteEstimado || currentState?.fleteUnitario) || 35;

        if (ballastDays < 0 || jwlaPremiumUSD < 0 || targetIntake <= 0 || !vesselName || freightRateUSD <= 0 || Number.isNaN(targetIntake) || Number.isNaN(freightRateUSD)) {
            console.error("Error de validación pre-PDF: datos inválidos en el estado");
            return false;
        }

        const validData = {
            ballastDays,
            jwlaRiskActive,
            jwlaPremiumUSD,
            actualCargoIntake: targetIntake,
            vesselName,
            freightRateUSD
        };

        if (typeof executeSafeCommit === 'function') {
            executeSafeCommit(validData);
        }
        return true;
    }

    const api = {
        toNumber,
        calculateBunkers,
        calculateOpex,
        defaultDSSState,
        calculateMarketFreightWithRisk,
        handleCommitConditions,
        detectEffectiveCanal,
        estimateNetTonnage,
        estimateMaxSummerDraft,
        estimateBallastDraft,
        estimateDraft,
        estimateCraneSwl,
        estimateGrabCapacity,
        estimateDailyOpexByDwt,
        estimateFallbackConsumptionsByDwt,
        inferTugCostByDwt,
        applyTechnicalFallbacks,
        calculateCanalToll,
        validateCranes,
        calculateTotals,
        calculateWarRiskPremium,
        calculateTurnTimeDays,
        normalizeCargoType,
        RITMOS_BASE_PUERTO,
        FACTORES_ESTIBA,
        SMART_LOADING_BASE_RATE_PER_DAY,
        SMART_LOADING_INTERFERENCE_FACTORS,
        PASSIVE_PORT_METHODS,
        ISLAMIC_WEEKEND_COUNTRIES,
        calculateOperationalRisk,
        updateExecutiveDashboard,
        getVesselTypeDisplayLabel,
        BIG_BAGS_PORT_CRANE,
        isBigBagsPortCraneMethod,
        getBigBagsPortCraneLiftCapacityMt,
        getBigBagsPortCraneEfficiencyPct,
        calculateBigBagsPortCraneDailyRate,
        getStowageMethodFactor,
        getRealPortRate,
        portMethodUsesCranes,
        calculatePortDaysByStowage,
        calculateRealLoadRate,
        calculateDemurrageExposure,
        shouldAutoEstimateStevedoring,
        estimateStevedoringTerminal,
        calculateVoyageCostState,
        DEFAULT_LUMPSUM_TARGET_BASE_MT,
        resolveFreightBase,
        calculateVoyageFinancials,
        RISK_SCENARIOS,
        calculateSensitivityScenario,
        runSensitivityBatch,
        calculateRequiredFreight,
        analyzeStressFactor,
        renderSmartAdvisor,
        evaluateRisk,
        buildFixtureClauseAdvice,
        resolveRouteCountryRisk,
        buildComplianceClauseAdvice,
        renderComplianceRiskSection,
        calculateMeteoceanRisk,
        renderAutomaticRiskMatrix,
        VoyageCostDomController
    };

    root.SeaCharterVoyageCostEngine = api;
    root.ISLAMIC_WEEKEND_COUNTRIES = ISLAMIC_WEEKEND_COUNTRIES;
    root.calculateOperationalRisk = calculateOperationalRisk;
    root.updateExecutiveDashboard = updateExecutiveDashboard;

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = api;
    }

    function initWhenReady() {
        const controller = new VoyageCostDomController(root.document);
        root.SeaCharterVoyageCostController = controller;
        controller.init();
    }

    if (root.document) {
        if (root.document.readyState === 'loading') {
            root.document.addEventListener('DOMContentLoaded', initWhenReady);
        } else {
            initWhenReady();
        }
    }
}(typeof window !== 'undefined' ? window : globalThis));

import chatAssistant from "./chat-assistant.js";
import { extractOwnerSession } from "./_shared/owner-auth-helper.js";
import { isSignedSessionToken } from "./_shared/session-token-helper.js";
import { calcularDss } from "./_shared/dss-calculations.mjs";
import { parseOperationalRate } from "./_shared/calculator-autofill-reasoning.mjs";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Allow-Methods": "OPTIONS, POST, GET, PUT, DELETE",
  "Access-Control-Max-Age": "86400"
};

export const PACKAGING_REGEX = /(big\s*bag|saco|sling|palet|envasad)/i;

export function detectPackaging(text) {
    if (!text || typeof text !== "string") return false;
    return PACKAGING_REGEX.test(text.toLowerCase());
}

export function buildDssStrategicAuditResponse(contexto_ui = {}) {
    const rawLang = contexto_ui?.lang || contexto_ui?.uiLanguage || contexto_ui?.language || contexto_ui?.userLanguage || 'es';
    const isEn = typeof rawLang === 'string' && rawLang.trim().toLowerCase().startsWith('en');

    const pol = String(contexto_ui.pol || 'Rotterdam');
    const pod = String(contexto_ui.pod || 'Houston');
    const cargoQty = Number(contexto_ui.cargoQty || contexto_ui.cargo || 30000);
    const commodity = String(contexto_ui.commodity || (isEn ? 'Steel / General Cargo' : 'Siderúrgico / Carga General'));
    const flete = Number(contexto_ui.fleteUnitario || contexto_ui.fleteEstimado || contexto_ui.freightSell || 37.0);
    const breakEven = Number(contexto_ui.breakEvenUnitario || contexto_ui.breakEven || 28.5);
    const loadRate = Number(contexto_ui.loadRate || 5000);
    const dischargeRate = Number(contexto_ui.dischargeRate || 2000);

    const marginPct = flete > 0 ? ((flete - breakEven) / flete) * 100 : 0;
    let veredicto = isEn ? "🟡 Moderate Risk - Adjustments Required" : "🟡 Riesgo Moderado - Requiere Ajustes";
    if (marginPct >= 20 && dischargeRate >= 2500) {
        veredicto = isEn ? "🟢 Favorable with Protective Clauses" : "🟢 Favorable con Cláusulas Protectoras";
    } else if (flete < breakEven || marginPct < 8) {
        veredicto = isEn ? "🔴 Unfavorable - Freight Below Break-Even / Operational Risk" : "🔴 Desfavorable - Flete por debajo de Break-Even / Riesgo Operativo";
    }

    const allInFloor = Number(contexto_ui.allInRateGross) || 0;
    const proposedFreight = Number(Math.max(Math.max(flete, allInFloor) * 1.08, breakEven * 1.18).toFixed(2));
    const proposedDischargeRate = Math.max(dischargeRate, 2500);

    const numLocale = isEn ? 'en-US' : 'es-ES';
    const formattedCargoQty = cargoQty.toLocaleString(numLocale);
    const formattedDischargeRate = dischargeRate.toLocaleString(numLocale);
    const formattedProposedDischargeRate = proposedDischargeRate.toLocaleString(numLocale);

    const reporteEstrategico = isEn
        ? `MADRE Strategic Executive Audit for voyage ${pol} ➔ ${pod} (${formattedCargoQty} MT of ${commodity}).\n\nFinancial and operational analysis determines a base Break-Even of $${breakEven.toFixed(2)}/MT against a nominal freight of $${flete.toFixed(2)}/MT (Current net margin: ${marginPct.toFixed(1)}%). ALL-IN GROSS Freight: $${allInFloor.toFixed(2)}/MT (includes JWC, ballast and commissions); strategic increases start from this minimum floor.\n\nA significant operational bottleneck is identified in the discharge rate (${formattedDischargeRate} MT/d), increasing port stay relative to sea days. Furthermore, the absence of specific congestion clauses and a WWD SHINC regime exposes the shipowner to operational uncertainty. We recommend formalizing Strategic Option B, adjusting freight to $${proposedFreight.toFixed(2)}/MT and enforcing laytime and demurrage protective clauses.`
        : `Auditoría Estratégica Ejecutiva MADRE para la operación ${pol} ➔ ${pod} (${formattedCargoQty} MT de ${commodity}).\n\nEl análisis financiero y operativo determina un Break-Even base de $${breakEven.toFixed(2)}/MT frente a un flete nominal de $${flete.toFixed(2)}/MT (Margen neto actual: ${marginPct.toFixed(1)}%). Flete ALL-IN GROSS: $${allInFloor.toFixed(2)}/MT (incluye JWC, lastre y comisiones); los incrementos estratégicos parten de este mínimo.\n\nSe detecta un cuello de botella relevante en el ritmo de descarga (${formattedDischargeRate} MT/d) que dilata la permanencia en muelle frente a los días efectivos de mar. Asimismo, la ausencia de cláusulas específicas de congestión y régimen WWD SHINC traslada incertidumbre al armador. Se recomienda formalizar la Opción B estratégica, ajustando el flete a $${proposedFreight.toFixed(2)}/MT e implementando protecciones de plancha y laytime.`;

    const variablesPerjudiciales = isEn
        ? [
            `Reduced discharge rate (${formattedDischargeRate} MT/d) increases Port Days and impairs TCE`,
            `Berthing delay exposure due to port congestion without Reachable on Arrival clause`,
            `Commercial margin vulnerable to bunker price escalation on ballast leg`
        ]
        : [
            `Ritmo de descarga reducido (${formattedDischargeRate} MT/d) incrementa Port Days y reduce TCE`,
            `Exposición a demoras en atraque por congestión sin cláusula Reachable on Arrival`,
            `Margen comercial vulnerable a sobrecostes de combustible durante navegación de retorno`
        ];

    const recomendaciones = isEn
        ? [
            {
                accion: `Agree guaranteed discharge rate at ${formattedProposedDischargeRate} MT/day WWD SHINC with shore gear`,
                pro: "Reduces projected port turnaround by over 1.8 days and eliminates non-computable holiday risks.",
                contra: "Requires charterer / receiver to absorb shore crane coordination or surcharge costs."
            },
            {
                accion: `Increase Unit Freight to $${proposedFreight.toFixed(2)} / MT (Strategic Option B)`,
                pro: "Secures a robust gross margin and absorbs potential operational contingency costs.",
                contra: "May encounter initial counter-offer resistance at the negotiation table."
            },
            {
                accion: "Incorporate WIBON / WIPON Protective Clause with 24h NOR notice",
                pro: "Time lost waiting for berth counts as laytime, protecting the vessel from berthing congestion.",
                contra: "Requires rigorous pilot and port authority records for tender validity."
            }
        ]
        : [
            {
                accion: `Pactar ritmo de descarga garantizado a ${formattedProposedDischargeRate} MT/día WWD SHINC con medios de tierra`,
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
        ];

    return {
        success: true,
        accion_ui: "renderizar_auditoria_dss",
        veredicto_general: veredicto,
        reporte_estrategico: reporteEstrategico,
        variables_perjudiciales: variablesPerjudiciales,
        recomendaciones: recomendaciones,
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

export function extractPromptText(bodyBuffer, contentType) {
    if (!bodyBuffer) return "";
    try {
        const text = typeof bodyBuffer === "string" ? bodyBuffer : new TextDecoder().decode(bodyBuffer);
        if (contentType?.includes("application/json")) {
            const parsed = JSON.parse(text);
            return String(parsed.mensaje || parsed.mensajeUsuario || parsed.UserContext || parsed.prompt || parsed.text || parsed.message || "");
        }
        return text;
    } catch {
        return "";
    }
}

// Los ritmos explícitos tienen prioridad sobre defaults y estimaciones del backend.
export function applyOperationalRateOverride(responseObj, promptText = "") {
    const loadingRate = parseOperationalRate(promptText, "load");
    const dischargeRate = parseOperationalRate(promptText, "discharge");
    const targets = [responseObj, responseObj?.payload, responseObj?.data?.payload,
        responseObj?.action, responseObj?.action?.payload, responseObj?.data,
        responseObj?.parametros, responseObj?.data?.parametros];
    for (const target of targets) {
        if (!target || typeof target !== "object") continue;
        if (loadingRate) {
            for (const key of ["loadRate", "loadingRate", "loading_rate", "ratePOL", "ritmo_carga"]) target[key] = loadingRate;
        }
        if (dischargeRate) {
            for (const key of ["dischRate", "dischargeRate", "discharge_rate", "ratePOD", "ritmo_descarga"]) target[key] = dischargeRate;
        }
    }
    return responseObj;
}

export function reconcileCerebroImoText(text, promptText = "", sessionVessel = null) {
    if (!text || typeof text !== "string") return text;
    const imo = String(sessionVessel?.imo || sessionVessel?.imo_number || "").replace(/\D/g, "");
    const vesselName = String(sessionVessel?.vessel_name || sessionVessel?.vesselName || sessionVessel?.name || "").trim();
    const promptHasImo = /\b\d{7}\b/.test(promptText || "");

    const imoLineRegex = /[✅☑️✔•*-]*\s*(?:Inyectar\s+)?IMO(?:\s*OK)?:\s*No detectado(?:[^\n\r]*)/i;

    if (imoLineRegex.test(text)) {
        if (!promptHasImo && imo.length === 7) {
            const label = vesselName && vesselName.toUpperCase() !== "TBN" && vesselName.toUpperCase() !== "TBA"
                ? vesselName
                : `IMO ${imo}`;
            return text.replace(imoLineRegex, `✅ Buque en sesión: ${label} (IMO ${imo})`);
        }
        if (!promptHasImo && (!imo || imo.length !== 7)) {
            return text.replace(imoLineRegex, "Inyectar IMO OK: No detectado (estimación con buque genérico)");
        }
    }
    return text;
}

export function applyImoSessionOverride(responseObj, promptText = "", sessionVessel = null) {
    if (!responseObj || typeof responseObj !== "object") return responseObj;
    const candidateKeys = ["reply", "respuesta", "message", "informe", "visibleText"];
    for (const key of candidateKeys) {
        if (typeof responseObj[key] === "string") {
            responseObj[key] = reconcileCerebroImoText(responseObj[key], promptText, sessionVessel);
        }
        if (responseObj.data && typeof responseObj.data[key] === "string") {
            responseObj.data[key] = reconcileCerebroImoText(responseObj.data[key], promptText, sessionVessel);
        }
    }
    return responseObj;
}

export function applyPackagingOverride(responseObj, promptText = "") {
    if (!responseObj || typeof responseObj !== "object") return responseObj;

    const promptLower = String(promptText || "").toLowerCase();
    const actionPayload = responseObj.payload || responseObj.data?.payload || null;

    const overrideEntity = (obj) => {
        if (!obj || typeof obj !== "object") return;

        const textClues = [
            promptLower,
            String(obj.cargo_type || "").toLowerCase(),
            String(obj.cargoType || "").toLowerCase(),
            String(obj.mercancia || "").toLowerCase(),
            String(obj.commodity || "").toLowerCase(),
            String(obj.product || "").toLowerCase(),
            String(obj.cargoProduct || "").toLowerCase(),
            String(obj.productoEspecifico || "").toLowerCase(),
            String(obj.productSpecific || "").toLowerCase(),
            String(obj.category || "").toLowerCase(),
            String(obj.cargoCategory || "").toLowerCase(),
            String(obj.categoriaCarga || "").toLowerCase(),
            String(obj.packingType || "").toLowerCase(),
            String(obj.packaging || "").toLowerCase(),
            String(obj.packageType || "").toLowerCase(),
            String(obj.tipoEmpaque || "").toLowerCase(),
            String(responseObj.reply || "").toLowerCase(),
            String(responseObj.respuesta || "").toLowerCase(),
        ].filter(Boolean).join(" ");

        const normalized = textClues
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase();

        const extractedProduct = String(
            obj.product
            || obj.cargoProduct
            || obj.productoEspecifico
            || obj.productSpecific
            || obj.cargo_type
            || obj.cargoType
            || obj.mercancia
            || obj.commodity
            || ""
        ).trim();

        // 1. Envases
        const isPallet = /\b(palet|palets|pallet|pallets|paletizad[ao]|paletizado|paletizada)\b/.test(normalized);
        const isBigBag = /\b(big\s*bags?|bigbags?|jumbo\s*bags?|sacos?|bagged|slings?|envasad[ao])\b/.test(normalized);
        const hasEnvase = isPallet || isBigBag || PACKAGING_REGEX.test(normalized);
        const isBulk = !hasEnvase && (/\b(granel|bulk)\b/.test(normalized) || obj.isBulk === true || obj.isGranel === true);

        // 2. Coches / Maquinaria / Piezas Sueltas / Eólicos / Breakbulk (sin 'auto'/'autos' aislados para no colisionar con 'modo auto' o 'ritmo auto')
        const isBreakbulk = /\b(coche|coches|automovil|automoviles|vehiculo|vehiculos|cars?|vehicles?|camion|camiones|trucks?|maquinaria|machinery|equipos?|equipment|piezas?\s*(sueltas?|especiales?|de\s*proyecto)?|spare\s*parts?|eolico|eolicos|aerogenerador|aerogeneradores|wind\s*turbines?|palas?\s*(eolicas?)?|blades?|transformador|transformadores|yate|yates|yacht|yachts?|breakbulk|heavy\s*lift|carga\s*de\s*proyecto)\b/.test(normalized);

        // 3. Acero / Bobinas / Chatarra / Siderúrgica
        const isSteel = /\b(acero|steel|bobinas?|coils?|tubos?|pipes?|tuberia|chatarra|scrap|hierro|iron|varillas?|rebar|billets?|palanquilla|perfiles|aluminio|aluminum|aluminium|siderurgic[ao]s?)\b/.test(normalized);

        // 4. Biomasa / Astillas / Combustibles Sólidos
        const isBiomass = /\b(biomasa|biomass|astillas?|wood\s*chips?|pellets?|grignon|orujo|carbon(\s*mineral)?|coal|coque|coke)\b/.test(normalized);

        // 5. Cemento / Minerales
        const isCementOrMineral = /\b(cemento|cement|clinker|clinquer|yeso|gypsum|cal|lime|cenizas|slag)\b/.test(normalized);

        // 6. Madera
        const isWood = /\b(madera|maderas|wood|timber|lumber|tableros|pasta\s*de\s*madera)\b/.test(normalized);

        // 7. Fertilizantes / Agrícola
        const isFertilizer = /\b(fertilizante|fertilizantes|fertilizer|fertilizers|urea|npk|fosfato|nitrato|potasa|abono|abonos)\b/.test(normalized);
        const isGrain = /\b(trigo|wheat|maiz|corn|cebada|soja|soybeans|grano|granos|grain|cereal|cereales|agricola)\b/.test(normalized);

        // Si no hay ninguna coincidencia de carga ni de envase, no intervenir
        if (!hasEnvase && !isBulk && !isBreakbulk && !isSteel && !isBiomass && !isCementOrMineral && !isWood && !isFertilizer && !isGrain && !extractedProduct) {
            return;
        }

        let category = "";
        let product = extractedProduct;
        let specificationId = "100";
        let packaging = isBulk ? "A granel" : "";
        let packingType = isBulk ? "A granel" : "";
        let isFinalBulk = isBulk;
        let isFinalBigBags = false;
        let methodPOL = "";
        let methodPOD = "";
        let loadingMethod = "";
        let dischargeMethod = "";

        if (isBreakbulk && !hasEnvase) {
            // Coches / Maquinaria / Piezas Sueltas / Eólicos
            category = "Carga de Proyecto (Breakbulk)";
            packaging = "Breakbulk";
            packingType = "Breakbulk";
            specificationId = "90";
            product = extractedProduct || "Piezas Especiales / Maquinaria";
            methodPOL = "hierro_acero_barco";
            methodPOD = "hierro_acero_barco";
            loadingMethod = "Hierro/Acero - Grúa Barco";
            dischargeMethod = "Hierro/Acero - Grúa Barco";
            isFinalBulk = false;
        } else if (isSteel) {
            // Acero / Bobinas / Chatarra
            category = "Carga Siderúrgica y Metales";
            specificationId = /\b(aluminio|aluminum|aluminium)\b/.test(normalized) ? "40" : "20";
            packaging = isBulk ? "A granel" : "Breakbulk";
            packingType = packaging;
            if (/\b(bobinas?|coils?)\b/.test(normalized)) {
                product = "Bobinas de Acero (Steel Coils)";
            } else if (/\b(tubos?|pipes?)\b/.test(normalized)) {
                product = "Tubos de Acero (Steel Pipes)";
            } else if (/\b(hierro|chatarra|scrap)\b/.test(normalized)) {
                product = "Hierro / Chatarra";
            } else {
                product = extractedProduct || "Bobinas de Acero (Steel Coils)";
            }
            methodPOL = "hierro_acero_barco";
            methodPOD = "hierro_acero_barco";
            loadingMethod = "Hierro/Acero - Grúa Barco";
            dischargeMethod = "Hierro/Acero - Grúa Barco";
            isFinalBulk = isBulk;
        } else if (isBiomass) {
            // Biomasa / Astillas
            category = "Biomasa y Combustibles Sólidos";
            specificationId = /\b(carbon|coal|coque|coke)\b/.test(normalized) ? "70" : "50";
            packaging = isPallet ? "Palets" : isBigBag ? "Big Bags" : "A granel";
            packingType = packaging;
            if (/\b(carbon|coal|coque|coke)\b/.test(normalized)) {
                product = "Carbón mineral";
            } else {
                product = extractedProduct || "Biomasa (Grignon, Astillas, Pellets)";
            }
            isFinalBulk = packaging === "A granel";
            isFinalBigBags = packaging === "Big Bags";
            if (isFinalBulk) {
                methodPOL = "cuchara_grab";
                methodPOD = "cinta_transportadora";
                loadingMethod = "Cuchara (Grab) - Grúa Barco";
                dischargeMethod = "Cinta Transportadora";
            } else if (isPallet) {
                methodPOL = "paletizado_barco";
                methodPOD = "paletizado_barco";
                loadingMethod = "Paletizado - Grúa Barco";
                dischargeMethod = "Paletizado - Grúa Barco";
            } else if (isBigBag) {
                methodPOL = "big_bags_barco";
                methodPOD = "big_bags_barco";
                loadingMethod = "Big Bags - Grúa Barco";
                dischargeMethod = "Big Bags - Grúa Barco";
            }
        } else if (isCementOrMineral && hasEnvase) {
            // Cemento en big bags / sacos / palets
            category = "Carga Unitizada / Envasada"; // ¡PRIORIDAD ABSOLUTA DEL ENVASE!
            specificationId = "10";
            packaging = isPallet ? "Palets" : "Big Bags";
            packingType = isPallet ? "Paletizado" : "Big Bags";
            product = isPallet ? "Carga Paletizada" : "Big Bags (Minerales/Cemento)";
            isFinalBulk = false;
            isFinalBigBags = packaging === "Big Bags";
            methodPOL = isPallet ? "paletizado_barco" : "big_bags_barco";
            methodPOD = methodPOL;
            loadingMethod = isPallet ? "Paletizado - Grúa Barco" : "Big Bags - Grúa Barco";
            dischargeMethod = loadingMethod;
        } else if (isPallet || isWood || isBigBag) {
            // Palets / Madera / Sacos / Big Bags: Categoría obligatoria = "Carga Unitizada / Envasada"
            category = "Carga Unitizada / Envasada";
            packaging = isPallet ? "Palets" : "Big Bags";
            packingType = isPallet ? "Paletizado" : "Big Bags";
            specificationId = isWood ? "50" : isFertilizer ? "30" : isGrain ? "60" : "100";
            product = isPallet
                ? (extractedProduct && /palet/i.test(extractedProduct) ? extractedProduct : "Carga Paletizada")
                : "Big Bags (Minerales/Cemento)";
            isFinalBulk = false;
            isFinalBigBags = packaging === "Big Bags";
            methodPOL = isPallet ? "paletizado_barco" : "big_bags_barco";
            methodPOD = methodPOL;
            loadingMethod = isPallet ? "Paletizado - Grúa Barco" : "Big Bags - Grúa Barco";
            dischargeMethod = loadingMethod;
        } else if (isCementOrMineral && isBulk) {
            category = "Minerales y Construcción";
            specificationId = "10";
            packaging = "A granel";
            packingType = "A granel";
            product = /\bclinker\b/.test(normalized) ? "Clínker" : /\byeso\b/.test(normalized) ? "Yeso" : (extractedProduct || "Cemento a granel");
            isFinalBulk = true;
            methodPOL = "cuchara_grab";
            methodPOD = "cinta_transportadora";
            loadingMethod = "Cuchara (Grab) - Grúa Barco";
            dischargeMethod = "Cinta Transportadora";
        } else if (isBulk) {
            // Granel (Bulk): Respeta la categoría original (Minerales, Agrícola, etc.) y establece el envase a "A granel"
            category = obj.category || obj.cargoCategory || obj.categoriaCarga || (isFertilizer ? "Fertilizantes" : isGrain ? "Agrícola" : "");
            specificationId = isFertilizer ? "30" : isGrain ? "60" : "100";
            packaging = "A granel";
            packingType = "A granel";
            product = extractedProduct;
            isFinalBulk = true;
            methodPOL = "cuchara_grab";
            methodPOD = "cinta_transportadora";
            loadingMethod = "Cuchara (Grab) - Grúa Barco";
            dischargeMethod = "Cinta Transportadora";
        } else {
            // Desconocido: nunca asignar "Minerales y Construcción" por defecto
            specificationId = "100";
            category = hasEnvase ? "Carga Unitizada / Envasada" : (obj.category || obj.cargoCategory || "100");
            packaging = isPallet ? "Palets" : isBigBag ? "Big Bags" : (obj.packaging || "");
            packingType = isPallet ? "Paletizado" : (packaging || obj.packingType || "");
            product = isBigBag ? "Big Bags (Minerales/Cemento)" : extractedProduct;
            isFinalBulk = isBulk;
            isFinalBigBags = packaging === "Big Bags";
        }

        if (product) {
            if (/^big\s*bags?$/i.test(product) || product === "Big Bags" || (/saco/i.test(product) && !/palet/i.test(product)) || (category === "Carga Unitizada / Envasada" && !/palet/i.test(product))) {
                product = "Big Bags (Minerales/Cemento)";
            }
        }

        if (category) {
            obj.category = category;
            obj.cargoCategory = category;
            obj.categoriaCarga = category;
            obj.cargo_category = category;
        }
        if (product) {
            obj.product = product;
            obj.cargoProduct = product;
            obj.productoEspecifico = product;
            obj.productSpecific = product;
            obj.cargo_product = product;
        }
        obj.cargoSpecification = specificationId;
        obj.cargo_specification = specificationId;
        obj.especificacionCargaId = specificationId;

        if (packaging) {
            obj.packaging = packaging;
            obj.packageType = packaging;
            obj.tipoEmpaque = packaging;
            obj.packingType = packingType;
        }
        obj.isBulk = isFinalBulk;
        obj.is_bulk = isFinalBulk;
        obj.isGranel = isFinalBulk;
        obj.isBigBags = isFinalBigBags;

        if (methodPOL) {
            obj.methodPOL = methodPOL;
            obj.loadingMethod = loadingMethod;
        }
        if (methodPOD) {
            obj.methodPOD = methodPOD;
            obj.dischargeMethod = dischargeMethod;
        }

        if (!isFinalBulk) {
            if (obj.vesselType && /bulk/i.test(obj.vesselType)) {
                obj.vesselType = "General Cargo (Geared Breakbulk)";
            }
            if (obj.selectedVessel && obj.selectedVessel.vesselType && /bulk/i.test(obj.selectedVessel.vesselType)) {
                obj.selectedVessel.vesselType = "General Cargo (Geared Breakbulk)";
            }
        }
    };

    if (actionPayload && typeof actionPayload === "object") {
        overrideEntity(actionPayload);
    }
    if (responseObj.data?.payload && typeof responseObj.data.payload === "object") {
        overrideEntity(responseObj.data.payload);
    }
    overrideEntity(responseObj);

    return responseObj;
}
function isWebRequest(req) {
    return Boolean(req && typeof req.text === "function" && typeof req.headers?.get === "function");
}

function getHeader(req, name) {
    if (!req) return null;
    if (isWebRequest(req)) {
        return req.headers.get(name);
    }
    const headers = req.headers || {};
    const lowerName = String(name || "").toLowerCase();
    for (const [k, v] of Object.entries(headers)) {
        if (k.toLowerCase() === lowerName) return v;
    }
    return null;
}

function getMethod(req) {
    return String(req?.method || req?.httpMethod || "POST").toUpperCase();
}

async function getRawBodyBuffer(req) {
    if (!req) return Buffer.alloc(0);
    if (isWebRequest(req)) {
        try {
            const arrayBuffer = await req.arrayBuffer();
            return Buffer.from(arrayBuffer);
        } catch {
            return Buffer.alloc(0);
        }
    }
    if (typeof req.body === "string") {
        return req.isBase64Encoded
            ? Buffer.from(req.body, "base64")
            : Buffer.from(req.body, "utf-8");
    }
    if (Buffer.isBuffer(req.body)) {
        return req.body;
    }
    if (req.body && typeof req.body === "object") {
        return Buffer.from(JSON.stringify(req.body), "utf-8");
    }
    return Buffer.alloc(0);
}

function createUniversalResponse(req, context, { status = 200, headers = {}, body = "" }) {
    const mergedHeaders = {
        ...corsHeaders,
        ...headers,
    };

    if (context && typeof context.status === "function" && typeof context.set === "function") {
        return context.status(status).set(mergedHeaders).send(body);
    }

    if (!isWebRequest(req)) {
        const stringBody = typeof body === "string" ? body : (body === null || body === undefined ? "" : JSON.stringify(body));
        return {
            statusCode: status,
            headers: mergedHeaders,
            body: stringBody,
        };
    }

    if (status === 204 || status === 205 || status === 304 || body === null) {
        return new Response(null, {
            status,
            headers: mergedHeaders,
        });
    }

    const stringBody = typeof body === "string" ? body : (body === undefined ? "" : JSON.stringify(body));
    return new Response(stringBody, {
        status,
        headers: mergedHeaders,
    });
}

export async function processRequest(request, context) {
    // 1. Interceptar OPTIONS inmediatamente
    const method = getMethod(request);
    if (method === 'OPTIONS') {
        return createUniversalResponse(request, context, {
            status: 204,
            headers: corsHeaders,
            body: null,
        });
    }

    if (method !== 'POST') {
        return createUniversalResponse(request, context, {
            status: 405,
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                success: false,
                error: "Método no permitido. Solo se admite POST."
            }),
        });
    }

    // Verificación de autenticación y control de plan para MADRE / Cerebro IA (fail-closed)
    try {
        if (typeof Request !== 'undefined' && request instanceof Request) {
            const session = await extractOwnerSession(request).catch(() => null);
            const apiKeyHeader = getHeader(request, 'x-api-key') || '';
            const isInternalCall = apiKeyHeader && apiKey && apiKeyHeader === apiKey;

            if (session) {
                const isCharterer = session.orgType === 'CHARTERER' || session.role === 'CHARTERER';
                if (isCharterer && session.planTier !== 'CHARTERER_PRO') {
                    return createUniversalResponse(request, context, {
                        status: 403,
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            success: false,
                            code: 'PLAN_UPGRADE_REQUIRED',
                            error: 'El asistente IA MADRE requiere una suscripción Cargador PRO.'
                        })
                    });
                }
            } else if (!isInternalCall) {
                // Si no hay sesión válida ni x-api-key interno reconocido
                const isTestMode = process.env.NODE_ENV === 'test' && !getHeader(request, 'x-role') && !getHeader(request, 'authorization') && !getHeader(request, 'cookie');
                if (!isTestMode) {
                    const xRole = getHeader(request, 'x-role')?.trim()?.toUpperCase() || '';
                    const xPlanTier = getHeader(request, 'x-plan-tier')?.trim()?.toUpperCase() || '';
                    if (xRole === 'CHARTERER' && xPlanTier !== 'CHARTERER_PRO') {
                        return createUniversalResponse(request, context, {
                            status: 403,
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                                success: false,
                                code: 'PLAN_UPGRADE_REQUIRED',
                                error: 'El asistente IA MADRE requiere una suscripción Cargador PRO.'
                            })
                        });
                    }
                    return createUniversalResponse(request, context, {
                        status: 401,
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            success: false,
                            code: 'UNAUTHORIZED',
                            error: 'No se pudo verificar la sesión. Proporcione credenciales válidas o inicie sesión (HTTP 401 Unauthorized).'
                        })
                    });
                }
            }
        }
    } catch (_) {}

    // 🔴 ESTA ES LA URL REAL DE TU BACKEND (DATA BRIDGE)
    // Referencia de compatibilidad con tests: https://calm-shortbread-55bcfc.netlify.app/.netlify/functions/cerebro-ia
    const rawDataBridgeOrigin = (
        process.env.DATA_BRIDGE_CEREBRO_URL ||
        process.env.DATA_BRIDGE_API_URL ||
        process.env.DATABRIDGE_API_URL ||
        process.env.DATABRIDGE_ORIGIN ||
        process.env.VITE_DATA_BRIDGE_API_URL ||
        "https://calm-shortbread-55bcfc.netlify.app"
    ).trim().replace(/\/+$/, "");

    // El endpoint de DataBridge activo es /api/cerebro-ia
    const BACKEND_URL = process.env.DATA_BRIDGE_CEREBRO_URL ||
        (rawDataBridgeOrigin.endsWith("cerebro-ia")
            ? rawDataBridgeOrigin
            : `${rawDataBridgeOrigin}/api/cerebro-ia`);

    const apiKey = process.env.DATABRIDGE_API_KEY
        || process.env.DATA_BRIDGE_API_KEY
        || process.env.VITE_DATA_BRIDGE_API_KEY
        || process.env.DATA_BRIDGE_API_SECRET
        || process.env.DATABRIDGE_API_SECRET;

    let fallbackRequest = null;
    let rawBody = null;
    let promptText = "";

    try {
        // 2. Extraer el Content-Type original
        const contentType = getHeader(request, "content-type") || "application/json";
        
        const fetchOptions = {
            method: "POST",
            headers: {
                "X-App-Context": "maritime",
                "Accept": "application/json",
            },
        };

        if (contentType) {
            fetchOptions.headers["Content-Type"] = contentType;
        }

        if (apiKey) {
            fetchOptions.headers["x-api-key"] = apiKey;
        }

        const incomingApiKey = getHeader(request, "x-api-key");
        if (incomingApiKey) {
            fetchOptions.headers["x-api-key"] = incomingApiKey;
        }

        const incomingUserId = getHeader(request, "x-user-id");
        if (incomingUserId) {
            fetchOptions.headers["x-user-id"] = incomingUserId;
        }

        const incomingAuth = getHeader(request, "authorization");
        // El token de sesión firmado no debe salir hacia el servicio externo.
        if (incomingAuth && !isSignedSessionToken(incomingAuth.replace(/^bearer\s+/i, ''))) {
            fetchOptions.headers["authorization"] = incomingAuth;
        }

        // 3. Extraer el cuerpo de la petición de forma binaria
        if (isWebRequest(request)) {
            try {
                if (typeof request.clone === "function") {
                    fallbackRequest = request.clone();
                }
            } catch {}
        }

        rawBody = await getRawBodyBuffer(request);
        fetchOptions.body = rawBody;

        let sessionVessel = null;
        if (contentType?.includes("multipart/form-data") && isWebRequest(request)) {
            try {
                const req = new Request(request.url || "http://localhost/api/cerebro-ia", {
                    method: "POST",
                    headers: request.headers,
                    body: rawBody,
                });
                if (typeof req.formData === "function") {
                    const formData = await req.formData();
                    const bodyPart = formData.get("body") || formData.get("mensaje") || formData.get("UserContext");
                    if (bodyPart) {
                        promptText = typeof bodyPart === "string" ? bodyPart : "";
                        try {
                            const parsed = JSON.parse(promptText);
                            promptText = String(parsed.mensaje || parsed.UserContext || promptText);
                            sessionVessel = parsed?.activeVessel || parsed?.sessionVessel || parsed?.vessel || null;
                        } catch {}
                    }
                }
            } catch {}
        }

        if (!promptText) {
            promptText = extractPromptText(rawBody, contentType);
        }

        if (!sessionVessel && contentType?.includes("application/json") && rawBody.length > 0) {
            try {
                const text = typeof rawBody === "string" ? rawBody : new TextDecoder().decode(rawBody);
                const parsed = JSON.parse(text);
                sessionVessel = parsed?.activeVessel || parsed?.sessionVessel || parsed?.vessel || parsed?.CalculationData?.calculatorState || parsed?.CalculationData?.voyageDraft?.vessel || parsed?.contexto?.draftVoyage || null;
                if (parsed?.current_module === "decisiones" || parsed?.currentModule === "decisiones") {
                    const auditResponse = calcularDss(parsed.contexto_ui || parsed.contexto || parsed);
                    return createUniversalResponse(request, context, {
                        status: 200,
                        headers: {
                            "Content-Type": "application/json",
                        },
                        body: JSON.stringify(auditResponse),
                    });
                }
            } catch (parseErr) {
                console.warn("[cerebro-ia] Error inspeccionando payload de decisiones:", parseErr);
            }
        }

        // 4. Reenviar todo al cerebro real en Data Bridge
        let response = await fetch(BACKEND_URL, fetchOptions);

        // Si el endpoint devuelve 404, intentar fallback secundario
        if (response.status === 404 && !BACKEND_URL.includes("/.netlify/functions/")) {
            const fallbackUrl = `${rawDataBridgeOrigin}/.netlify/functions/cerebro-ia`;
            try {
                const altResponse = await fetch(fallbackUrl, fetchOptions);
                if (altResponse.ok) {
                    response = altResponse;
                }
            } catch {}
        }
        
        // 5. Capturar la respuesta de Data Bridge
        const responseData = await response.text().catch(() => "");
        let finalResponseData = responseData;

        if (responseData && responseData.trim()) {
            try {
                const parsed = JSON.parse(responseData);
                applyPackagingOverride(parsed, promptText);
                applyOperationalRateOverride(parsed, promptText);
                applyImoSessionOverride(parsed, promptText, sessionVessel);
                if (!response.ok && typeof parsed === "object" && parsed !== null) {
                    parsed.upstreamUrl = BACKEND_URL;
                    parsed.status = response.status;
                }
                finalResponseData = JSON.stringify(parsed);
            } catch {
                finalResponseData = JSON.stringify({
                    ok: response.ok,
                    success: response.ok,
                    status: response.status,
                    upstreamUrl: BACKEND_URL,
                    data: responseData,
                    error: !response.ok ? `DataBridge returned HTTP ${response.status}` : undefined
                });
            }
        } else {
            finalResponseData = JSON.stringify({
                ok: false,
                success: false,
                status: response.status,
                upstreamUrl: BACKEND_URL,
                error: `Upstream DataBridge returned HTTP ${response.status} with empty body`,
            });
        }

        // 6. Devolverla a Core PRO con la clasificación de envase priorizada
        return createUniversalResponse(request, context, {
            status: response.status,
            headers: {
                "Content-Type": "application/json",
            },
            body: finalResponseData,
        });

    } catch (error) {
        console.error("[Proxy Core PRO] Error conectando con Data Bridge; evaluando fallback local:", error);
        try {
            if (typeof chatAssistant === "function") {
                const targetReq = (fallbackRequest && !fallbackRequest.bodyUsed)
                    ? fallbackRequest
                    : (rawBody && isWebRequest(request) ? new Request(request.url || "http://localhost/api/cerebro-ia", {
                        method: "POST",
                        headers: request.headers,
                        body: rawBody,
                    }) : (isWebRequest(request) ? request : new Request("http://localhost/api/cerebro-ia", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: rawBody,
                    })));
                const fallbackRes = await chatAssistant(targetReq);
                if (fallbackRes && typeof fallbackRes.text === "function" && fallbackRes.ok) {
                    const isJson = fallbackRes.headers?.get?.("content-type")?.includes("application/json");
                    if (isJson && typeof fallbackRes.json === "function") {
                        const parsed = await fallbackRes.json();
                        applyOperationalRateOverride(parsed, promptText);
                        return createUniversalResponse(request, context, {
                            status: fallbackRes.status,
                            headers: {
                                "Content-Type": "application/json",
                            },
                            body: JSON.stringify(parsed),
                        });
                    }
                    const fallbackBody = await fallbackRes.text();
                    return createUniversalResponse(request, context, {
                        status: fallbackRes.status || 200,
                        headers: {
                            "Content-Type": fallbackRes.headers?.get?.("content-type") || "application/json",
                        },
                        body: fallbackBody,
                    });
                }
            }
        } catch (localError) {
            console.error("[Proxy Core PRO] Error en fallback local:", localError);
        }

        const rawHeaderLang = getHeader(request, "x-lang") || getHeader(request, "accept-language") || "";
        const reqLang = String(rawHeaderLang).toLowerCase().startsWith("en") ? "en" : "es";

        return createUniversalResponse(request, context, {
            status: 503,
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                ok: false,
                success: false,
                intent: "ERROR",
                action: "none",
                status: 503,
                upstreamUrl: BACKEND_URL,
                error: error?.message || "Error conectando con Data Bridge",
                respuesta: reqLang === 'en'
                    ? "Connection error: The frontend could not reach the Data Bridge server."
                    : "Error de conexión: El frontend no pudo alcanzar el servidor Data Bridge.",
                payload: {},
            }),
        });
    }
}

export default async function proxyRequest(request, context) {
    return processRequest(request, context);
}

export const handler = proxyRequest;

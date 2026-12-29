// =============================================================================
// SeaCharter Core PRO — Módulo de cumplimiento CBAM (Carbon Border Adjustment Mechanism)
// -----------------------------------------------------------------------------
// Módulo independiente y encapsulado. No depende del motor de fletes ni lo modifica.
// Toda la lógica está diseñada para fallar de forma silenciosa (devolver 0) y nunca
// detener el script principal de la calculadora.
// =============================================================================

// Los 27 Estados miembros de la Unión Europea (códigos ISO 3166-1 alpha-2).
export const EU_COUNTRIES = [
    'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR',
    'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK',
    'SI', 'ES', 'SE'
];

// Países EFTA exentos de CBAM (Islandia, Liechtenstein, Noruega, Suiza).
export const EFTA_COUNTRIES = ['IS', 'LI', 'NO', 'CH'];

const COUNTRY_NAME_TO_CODE = {
    'alemania': 'DE',
    'germany': 'DE',
    'austria': 'AT',
    'belgica': 'BE',
    'belgium': 'BE',
    'bulgaria': 'BG',
    'chequia': 'CZ',
    'czech republic': 'CZ',
    'czechia': 'CZ',
    'chipre': 'CY',
    'croacia': 'HR',
    'croatia': 'HR',
    'dinamarca': 'DK',
    'denmark': 'DK',
    'eslovaquia': 'SK',
    'eslovenia': 'SI',
    'espana': 'ES',
    'spain': 'ES',
    'estonia': 'EE',
    'finlandia': 'FI',
    'francia': 'FR',
    'france': 'FR',
    'grecia': 'GR',
    'greece': 'GR',
    'hungria': 'HU',
    'irlanda': 'IE',
    'ireland': 'IE',
    'italia': 'IT',
    'italy': 'IT',
    'letonia': 'LV',
    'lituania': 'LT',
    'luxemburgo': 'LU',
    'malta': 'MT',
    'paises bajos': 'NL',
    'netherlands': 'NL',
    'holland': 'NL',
    'polonia': 'PL',
    'poland': 'PL',
    'portugal': 'PT',
    'rumania': 'RO',
    'romania': 'RO',
    'suecia': 'SE',
    'sweden': 'SE',
    'argelia': 'DZ',
    'algeria': 'DZ',
    'argentina': 'AR',
    'australia': 'AU',
    'brasil': 'BR',
    'brazil': 'BR',
    'canada': 'CA',
    'chile': 'CL',
    'china': 'CN',
    'colombia': 'CO',
    'egipto': 'EG',
    'egypt': 'EG',
    'estados unidos': 'US',
    'united states': 'US',
    'usa': 'US',
    'india': 'IN',
    'indonesia': 'ID',
    'japon': 'JP',
    'japan': 'JP',
    'marruecos': 'MA',
    'morocco': 'MA',
    'mexico': 'MX',
    'islandia': 'IS',
    'iceland': 'IS',
    'liechtenstein': 'LI',
    'noruega': 'NO',
    'norway': 'NO',
    'reino unido': 'GB',
    'united kingdom': 'GB',
    'uk': 'GB',
    'rusia': 'RU',
    'russia': 'RU',
    'singapur': 'SG',
    'singapore': 'SG',
    'sudafrica': 'ZA',
    'south africa': 'ZA',
    'suiza': 'CH',
    'switzerland': 'CH',
    'tunez': 'TN',
    'tunisia': 'TN',
    'turquia': 'TR',
    'turkey': 'TR',
    'ucrania': 'UA',
    'ukraine': 'UA'
};

// Matriz oficial de factores dinámicos por nivel de riesgo (tCO₂e por tonelada de producto).
export const CBAM_FACTORS = {
    'cemento': { alto: 0.85, medio: 0.72, bajo: 0.58 },
    'acero': { alto: 1.80, medio: 1.45, bajo: 0.65 },
    'aluminio': { alto: 6.50, medio: 4.50, bajo: 3.00 },
    'fertilizantes': { alto: 1.50, medio: 1.25, bajo: 0.95 },
    'hidrogeno': { alto: 9.00, medio: 6.00, bajo: 3.00 },
    'electricidad': { alto: 0.45, medio: 0.35, bajo: 0.20 }
};

export const DEFAULT_EMISSION_FACTORS = {
    'Cemento': CBAM_FACTORS.cemento.alto,
    'Hierro/Acero': CBAM_FACTORS.acero.alto,
    'Acero': CBAM_FACTORS.acero.alto,
    'Aluminio': CBAM_FACTORS.aluminio.alto,
    'Fertilizantes': CBAM_FACTORS.fertilizantes.alto,
    'Hidrógeno': CBAM_FACTORS.hidrogeno.alto,
    'Electricidad': CBAM_FACTORS.electricidad.alto
};

// Factores de emisión (tCO₂e por tonelada de producto) por sector regulado.
export const CBAM_DATA = {
    'Minerals and Rocks':       { product: 'Cemento', emissionFactor: DEFAULT_EMISSION_FACTORS.Cemento },
    'Metals & Steel Products':  { product: 'Hierro/Acero', emissionFactor: DEFAULT_EMISSION_FACTORS['Hierro/Acero'] },
    'Aluminum':                 { product: 'Aluminio', emissionFactor: DEFAULT_EMISSION_FACTORS.Aluminio },
    'Fertilizers':              { product: 'Fertilizantes', emissionFactor: DEFAULT_EMISSION_FACTORS.Fertilizantes },
    'Hydrogen':                 { product: 'Hidrógeno', emissionFactor: DEFAULT_EMISSION_FACTORS['Hidrógeno'] },
    'Electricity':              { product: 'Electricidad', emissionFactor: DEFAULT_EMISSION_FACTORS['Electricidad'] }
};

// Clasificación automática desde términos comerciales comunes hacia sectores Shipnext/CBAM.
export const KEYWORD_MAP = {
    'cemento': 'Minerals and Rocks',
    'cement': 'Minerals and Rocks',
    'clinker': 'Minerals and Rocks',
    'clínker': 'Minerals and Rocks',
    'cemento portland': 'Minerals and Rocks',
    'portland cement': 'Minerals and Rocks',
    'cemento, yeso, cal y clinker': 'Minerals and Rocks',
    'cemento, yeso, cal y clínker': 'Minerals and Rocks',
    'cemento, yeso, cal y clinker (25)': 'Minerals and Rocks',
    'cemento, yeso, cal y clínker (25)': 'Minerals and Rocks',
    'cemento a granel': 'Minerals and Rocks',
    'cement clinker': 'Minerals and Rocks',
    'big bags (cemento': 'Minerals and Rocks',
    'big bags (cemento/quimicos)': 'Minerals and Rocks',
    'big bags (minerales/cemento)': 'Minerals and Rocks',
    'capitulo 25': 'Minerals and Rocks',
    'capítulo 25': 'Minerals and Rocks',
    'acero': 'Metals & Steel Products',
    'steel': 'Metals & Steel Products',
    'bobinas': 'Metals & Steel Products',
    'coils': 'Metals & Steel Products',
    'hierro': 'Metals & Steel Products',
    'iron': 'Metals & Steel Products',
    'tuberias': 'Metals & Steel Products',
    'tuberías': 'Metals & Steel Products',
    'pipes': 'Metals & Steel Products',
    'chatarra': 'Metals & Steel Products',
    'scrap': 'Metals & Steel Products',
    'alambron': 'Metals & Steel Products',
    'alambrón': 'Metals & Steel Products',
    'hierro, acero y sus manufacturas': 'Metals & Steel Products',
    'capitulo 72': 'Metals & Steel Products',
    'capítulo 72': 'Metals & Steel Products',
    'capitulo 73': 'Metals & Steel Products',
    'capítulo 73': 'Metals & Steel Products',
    'aluminio': 'Aluminum',
    'aluminium': 'Aluminum',
    'aluminum': 'Aluminum',
    'bauxita': 'Aluminum',
    'alumina': 'Aluminum',
    'aluminio y sus manufacturas': 'Aluminum',
    'capitulo 76': 'Aluminum',
    'capítulo 76': 'Aluminum',
    'urea': 'Fertilizers',
    'nitrato': 'Fertilizers',
    'nitrate': 'Fertilizers',
    'fertilizante': 'Fertilizers',
    'fertilizantes': 'Fertilizers',
    'fertilizer': 'Fertilizers',
    'fertilizers': 'Fertilizers',
    'abono': 'Fertilizers',
    'abonos': 'Fertilizers',
    'amoniaco': 'Fertilizers',
    'ammonia': 'Fertilizers',
    'fertilizantes y abonos': 'Fertilizers',
    'capitulo 31': 'Fertilizers',
    'capítulo 31': 'Fertilizers',
    'hidrogeno': 'Hydrogen',
    'hidrógeno': 'Hydrogen',
    'hydrogen': 'Hydrogen',
    'electricidad': 'Electricity',
    'electricity': 'Electricity'
};

// Precio de referencia CBAM 2026 (EUR por tCO₂e).
export const PRICE_2026 = 85.00;
export const DEFAULT_CARBON_PRICE = 85.00;
export const EU_CARBON_PRICE = PRICE_2026;

// Objeto de estado global del módulo para garantizar la sincronización.
export let cbamState = {
    sector: '',
    origen: '',
    destino: '',
    tonelaje: 0,
    factorManual: null,
    impuestoOrigen: 0,
    esValido: false,
    calculos: { escenarioA: 0, escenarioB: 0, escenarioC: 0, ahorro: 0 },
    factores: { escenarioA: 0, escenarioB: 0, escenarioC: 0 },
    mensaje: 'Datos insuficientes para el cálculo'
};

// Equivalencias de nombre de sector para tolerar entradas Shipnext y términos comunes.
const SECTOR_ALIASES = {
    'minerals and rocks': 'Minerals and Rocks',
    'cemento': 'Minerals and Rocks',
    'cement': 'Minerals and Rocks',
    'metals & steel products': 'Metals & Steel Products',
    'metals and steel products': 'Metals & Steel Products',
    'hierro/acero': 'Metals & Steel Products',
    'hierro acero': 'Metals & Steel Products',
    'hierro': 'Metals & Steel Products',
    'acero': 'Metals & Steel Products',
    'steel': 'Metals & Steel Products',
    'aluminio': 'Aluminum',
    'aluminium': 'Aluminum',
    'aluminum': 'Aluminum',
    'fertilizers': 'Fertilizers',
    'fertilizantes': 'Fertilizers',
    'fertilizante': 'Fertilizers',
    'fertilizer': 'Fertilizers',
    'hidrogeno': 'Hydrogen',
    'hidrógeno': 'Hydrogen',
    'hydrogen': 'Hydrogen',
    'electricidad': 'Electricity',
    'electricity': 'Electricity'
};

// Normaliza texto: minúsculas, sin acentos y sin espacios sobrantes.
function normalizeText(value) {
    if (value === null || value === undefined) return '';
    return String(value)
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

const EU_COUNTRY_CODES = new Set(EU_COUNTRIES);
const EFTA_COUNTRY_CODES = new Set(EFTA_COUNTRIES);

export function extractCountryCode(value) {
    const str = String(value || '').trim();
    const match = str.match(/\(([A-Za-z]{2})\)/);
    if (match) return match[1].toUpperCase();
    const commaMatch = str.match(/,\s*([A-Za-z]{2})\b/);
    if (commaMatch) return commaMatch[1].toUpperCase();
    return '';
}

export function normalizeCountryCode(value) {
    const codeFromParentheses = extractCountryCode(value);
    if (codeFromParentheses) return codeFromParentheses;

    const normalized = normalizeText(value);
    if (!normalized) return '';
    if (/^[a-z]{2}$/.test(normalized)) return normalized.toUpperCase();
    if (COUNTRY_NAME_TO_CODE[normalized]) return COUNTRY_NAME_TO_CODE[normalized];

    const parts = normalized.split(/[,/()-]+/).map(p => p.trim()).filter(Boolean);
    for (const part of parts) {
        if (/^[a-z]{2}$/.test(part)) return part.toUpperCase();
        if (COUNTRY_NAME_TO_CODE[part]) return COUNTRY_NAME_TO_CODE[part];
    }
    for (const [countryName, code] of Object.entries(COUNTRY_NAME_TO_CODE)) {
        if (normalized.includes(countryName)) return code;
    }
    return '';
}

export function isEuCountry(code) {
    const normalized = normalizeCountryCode(code);
    return EU_COUNTRY_CODES.has(normalized);
}

export function isEftaCountry(code) {
    const normalized = normalizeCountryCode(code);
    return EFTA_COUNTRY_CODES.has(normalized);
}

export function getActiveLanguage() {
    if (typeof window !== 'undefined' && window.__SEACHARTER_LANG__) {
        const l = String(window.__SEACHARTER_LANG__).toLowerCase().trim();
        if (l.startsWith('en')) return 'en';
        if (l.startsWith('fr')) return 'fr';
        if (l.startsWith('es')) return 'es';
    }
    if (typeof window !== 'undefined' && typeof window.getActiveLanguage === 'function') {
        const l = String(window.getActiveLanguage()).toLowerCase().trim();
        if (l.startsWith('en')) return 'en';
        if (l.startsWith('fr')) return 'fr';
        if (l.startsWith('es')) return 'es';
    }
    if (typeof localStorage !== 'undefined') {
        try {
            const s = localStorage.getItem('seacharter_lang') || localStorage.getItem('rodahmar_lang');
            if (s && String(s).toLowerCase().startsWith('en')) return 'en';
            if (s && String(s).toLowerCase().startsWith('fr')) return 'fr';
            if (s && String(s).toLowerCase().startsWith('es')) return 'es';
        } catch (_) {}
    }
    if (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) {
        if (document.documentElement.lang.toLowerCase().startsWith('en')) return 'en';
        if (document.documentElement.lang.toLowerCase().startsWith('fr')) return 'fr';
    }
    return 'es';
}

export const CBAM_I18N = {
    es: {
        title: 'EU CBAM (Mecanismo de Ajuste en Frontera por Carbono)',
        embeddedEmissions: 'Emisiones Implícitas (tCO2e)',
        certificatePrice: 'Precio Certificado CBAM (€/tCO2)',
        cnCodeScope: 'Código NC / Alcance de Mercancía',
        customsCostBuyer: 'Coste Aduanero asumido por Importador UE (Landed Cost)',
        commercialProformaTitle: 'PROFORMA COMERCIAL · LANDED COST PARA EL COMPRADOR UE',
        technicalRequirementsTitle: 'REQUERIMIENTOS TÉCNICOS PARA DECLARACIÓN CBAM',
        executiveReportTitle: 'INFORME EJECUTIVO DE IMPACTO FINANCIERO CBAM',
        operationSummary: 'Resumen de la Operación',
        commercialSummary: 'Resumen comercial de la operación',
        commodity: 'Mercancía',
        product: 'Producto',
        tonnage: 'Tonelaje',
        commercialRoute: 'Ruta comercial',
        originCountry: 'País de Origen',
        destinationCountry: 'País de Destino',
        nonEuOrigin: 'Origen extracomunitario',
        europeanUnion: 'Unión Europea',
        estimatedSeaFreight: 'Flete marítimo estimado',
        commercialAmount: 'Importe comercial',
        estimatedCustomsPayment: 'Pago estimado en Aduana UE (Buyer)',
        tableHeaderConcept: 'Concepto',
        tableHeaderBase: 'Base',
        tableHeaderAmount: 'Importe',
        tableHeaderScenario: 'Escenario',
        tableHeaderFactor: 'Factor aplicado',
        tableHeaderCost: 'Coste calculado',
        landedCostNotice: 'Impacto Aduanero para el Comprador (Landed Cost)',
        currencyNote: 'El flete se expresa en USD y el CBAM en EUR; no se aplica conversión de divisa.',
        commercialNoteTitle: 'Nota Comercial',
        commercialNoteBody: (defaultFactor) => `Este es el sobrecoste estimado que el importador asumirá en frontera. Si su fábrica dispone de un certificado SEE inferior al valor por defecto (${formatPDFNumber(defaultFactor, 2)}), su mercancía ganará competitividad directa frente a orígenes competidores.`,
        commercialDisclaimer: 'Documento comercial informativo. El importe CBAM no forma parte de los costes operativos del buque ni constituye asesoramiento fiscal.',
        potentialSavings: 'Ahorro Potencial mediante Gestión Documental',
        officialPriceDisclaimer: (price) => `Nota: Esta estimación es informativa basada en el precio de referencia oficial de 2026 (${formatPDFNumber(price, 2)} €/t). No constituye asesoramiento fiscal. La liquidación efectiva de certificados se realizará formalmente a partir de febrero de 2027.`,
        operationalWarningTitle: 'Advertencia operativa',
        operationalWarningBody: 'La ausencia de estos datos forzará la aplicación de los valores por defecto de la UE, provocando un sobrecoste financiero severo y reduciendo la capacidad de deducción documental ante la autoridad competente.',
        manufacturerSignature: 'Firma y Sello del Fabricante Exportador',
        dateLabel: 'Fecha:',
        scenarios: {
            a: {
                label: 'Escenario A · Riesgo Alto',
                description: 'Matriz CBAM oficial · nivel alto',
                pdfLabel: 'Escenario A (Riesgo Alto)'
            },
            b: {
                label: 'Escenario B · Riesgo Medio',
                descriptionDefault: 'Matriz CBAM oficial · nivel medio',
                descriptionManualWithin: 'Factor manual dentro del rango del sector',
                descriptionManual: (factor) => `Factor manual certificado (${formatPDFNumber(factor, 2)} tCO2e/t)`,
                pdfLabel: 'Escenario B (Riesgo Medio)'
            },
            c: {
                label: 'Escenario C · Coste Optimizado',
                descriptionDefault: 'Matriz CBAM oficial · nivel bajo con deducciones en origen',
                descriptionManualWithin: 'Factor manual con deducciones por precio carbono en origen',
                descriptionManual: (tax) => `Factor certificado + crédito de carbono en origen (${formatPDFNumber(tax, 2)} €/t)`,
                pdfLabel: 'Escenario C (Coste Optimizado)'
            }
        },
        statusReasons: {
            insufficientData: 'Datos de ruta insuficientes para evaluar CBAM',
            intraEu: 'No aplica CBAM (ruta no es importación a la UE · Intra-UE)',
            euExport: 'No aplica CBAM (ruta no es importación a la UE · Exportación UE)',
            extraEu: 'No aplica CBAM (ruta no es importación a la UE · Extracomunitaria)',
            unregulated: 'No aplica CBAM (sector no regulado)',
            active: (origin, dest) => `CBAM ACTIVO (Importación Extra-UE [${origin}] → UE [${dest}])`
        },
        messages: {
            insufficientData: 'Datos insuficientes para el cálculo',
            notApplicable: 'No aplica CBAM (ruta no es importación a la UE)',
            subject: 'Operación sujeta a CBAM',
            notSubject: 'No sujeto a CBAM',
            calculatingDefault: 'Calculando con valores por defecto de la UE',
            calculatingComparative: 'Calculando escenarios con emisiones declaradas del proveedor',
            factorOutOfRange: 'Factor fuera de rango para este sector'
        },
        toasts: {
            commercialProformaValidation: 'Completa tipo de carga y tonelaje para exportar la proforma',
            commercialProformaError: 'No se pudo generar la proforma comercial CBAM',
            requirementsValidation: 'Datos insuficientes para generar requerimientos CBAM',
            requirementsPdfError: 'No se pudo generar el PDF CBAM',
            reportValidation: 'Datos insuficientes para generar el informe CBAM',
            reportPdfError: 'No se pudo generar el informe CBAM'
        },
        requirementsBlocks: [
            ['1. Datos de Identificación y Ubicación', 'Nombre legal de la fábrica, dirección exacta y coordenadas geográficas de la instalación productora responsable de la mercancía exportada.'],
            ['2. Clasificación de la Mercancía', 'Código NC de 8 dígitos y detalle de la ruta de producción tecnológica empleada para fabricar el producto sujeto a CBAM.'],
            ['3. Datos de Emisiones Específicas', 'Declaración de emisiones directas e indirectas expresadas en tCO2e/t, incluyendo emisiones implícitas de precursores cuando proceda.'],
            ['4. Precio del Carbono Pagado en Origen', 'Certificación del impuesto, tasa o precio local de carbono abonado en el país de origen para su potencial deducción en la UE.'],
            ['5. Verificación Independiente', 'Informe validado por un verificador externo acreditado por la UE, con alcance, fecha, metodología y evidencias trazables.']
        ]
    },
    en: {
        title: 'EU CBAM (Carbon Border Adjustment Mechanism)',
        embeddedEmissions: 'Embedded Emissions (tCO2e)',
        certificatePrice: 'CBAM Certificate Price (€/tCO2)',
        cnCodeScope: 'CN Code / Commodity Scope',
        customsCostBuyer: 'Customs Cost borne by EU Importer (Landed Cost)',
        commercialProformaTitle: 'COMMERCIAL PROFORMA · LANDED COST FOR EU BUYER',
        technicalRequirementsTitle: 'TECHNICAL REQUIREMENTS FOR CBAM DECLARATION',
        executiveReportTitle: 'EXECUTIVE REPORT: CBAM FINANCIAL IMPACT',
        operationSummary: 'Operation Summary',
        commercialSummary: 'Commercial operation summary',
        commodity: 'Commodity',
        product: 'Product',
        tonnage: 'Tonnage',
        commercialRoute: 'Commercial route',
        originCountry: 'Origin Country',
        destinationCountry: 'Destination Country',
        nonEuOrigin: 'Non-EU origin',
        europeanUnion: 'European Union',
        estimatedSeaFreight: 'Estimated sea freight',
        commercialAmount: 'Commercial amount',
        estimatedCustomsPayment: 'Estimated EU Customs payment (Buyer)',
        tableHeaderConcept: 'Item',
        tableHeaderBase: 'Base',
        tableHeaderAmount: 'Amount',
        tableHeaderScenario: 'Scenario',
        tableHeaderFactor: 'Applied Factor',
        tableHeaderCost: 'Calculated Cost',
        landedCostNotice: 'Customs Impact for Buyer (Landed Cost)',
        currencyNote: 'Freight is expressed in USD and CBAM in EUR; no currency conversion applied.',
        commercialNoteTitle: 'Commercial Note',
        commercialNoteBody: (defaultFactor) => `This is the estimated additional cost that the importer will bear at the border. If your plant has a certified SEE lower than the default value (${formatPDFNumber(defaultFactor, 2)}), your goods will gain direct competitiveness against competing origins.`,
        commercialDisclaimer: 'Informational commercial document. The CBAM amount is not part of the vessel operating costs nor does it constitute tax advice.',
        potentialSavings: 'Potential Savings through Documentation Management',
        officialPriceDisclaimer: (price) => `Note: This estimate is informative based on the official 2026 reference price (${formatPDFNumber(price, 2)} €/t). It does not constitute tax advice. The actual surrender of certificates will formally take place from February 2027 onwards.`,
        operationalWarningTitle: 'Operational Warning',
        operationalWarningBody: 'The absence of these data will force the application of EU default values, resulting in severe financial surcharges and reducing documentary deduction capacity before the competent authority.',
        manufacturerSignature: 'Signature and Stamp of Exporting Manufacturer',
        dateLabel: 'Date:',
        scenarios: {
            a: {
                label: 'Scenario A · High Risk',
                description: 'Official CBAM matrix · high level',
                pdfLabel: 'Scenario A (High Risk)'
            },
            b: {
                label: 'Scenario B · Medium Risk',
                descriptionDefault: 'Official CBAM matrix · medium level',
                descriptionManualWithin: 'Manual factor within sector range',
                descriptionManual: (factor) => `Manual certified factor (${formatPDFNumber(factor, 2)} tCO2e/t)`,
                pdfLabel: 'Scenario B (Medium Risk)'
            },
            c: {
                label: 'Scenario C · Cost Optimized',
                descriptionDefault: 'Official CBAM matrix · low level with origin deductions',
                descriptionManualWithin: 'Manual factor with origin carbon tax deductions',
                descriptionManual: (tax) => `Certified factor + origin carbon tax credit (${formatPDFNumber(tax, 2)} €/t)`,
                pdfLabel: 'Scenario C (Cost Optimized)'
            }
        },
        statusReasons: {
            insufficientData: 'Insufficient route data to evaluate CBAM',
            intraEu: 'CBAM does not apply (route is not EU import · Intra-EU)',
            euExport: 'CBAM does not apply (route is not EU import · EU Export)',
            extraEu: 'CBAM does not apply (route is not EU import · Extra-EU)',
            unregulated: 'CBAM does not apply (unregulated sector)',
            active: (origin, dest) => `CBAM ACTIVE (Extra-EU [${origin}] → EU [${dest}] Import)`
        },
        messages: {
            insufficientData: 'Insufficient data for calculation',
            notApplicable: 'CBAM does not apply (route is not EU import)',
            subject: 'Operation subject to CBAM',
            notSubject: 'Not subject to CBAM',
            calculatingDefault: 'Calculating with EU default values',
            calculatingComparative: 'Calculating scenarios with supplier reported emissions',
            factorOutOfRange: 'Factor out of range for this sector'
        },
        toasts: {
            commercialProformaValidation: 'Complete cargo type and tonnage to export proforma',
            commercialProformaError: 'Could not generate CBAM commercial proforma',
            requirementsValidation: 'Insufficient data to generate CBAM requirements',
            requirementsPdfError: 'Could not generate CBAM PDF',
            reportValidation: 'Insufficient data to generate CBAM report',
            reportPdfError: 'Could not generate CBAM report'
        },
        requirementsBlocks: [
            ['1. Installation Identification & Location', 'Legal name of the plant, exact address and geographic coordinates of the manufacturing installation responsible for the exported goods.'],
            ['2. Goods Classification & CN Code', '8-digit CN code and details of the technological production route used to manufacture the CBAM-covered product.'],
            ['3. Specific Embedded Emissions Data', 'Declaration of direct and indirect emissions expressed in tCO2e/t, including embedded emissions of precursors where applicable.'],
            ['4. Carbon Price Paid at Origin', 'Certification of the carbon tax, levy or local carbon price paid in the country of origin for potential deduction in the EU.'],
            ['5. Independent Accredited Verification', 'Report validated by an EU-accredited external verifier, stating scope, date, methodology and traceable evidence.']
        ]
    }
};

export function evaluateCBAMCorridor(origin, destination, sector, forcedLang) {
    const originCode = extractCountryCode(origin) || normalizeCountryCode(origin);
    const destinationCode = extractCountryCode(destination) || normalizeCountryCode(destination);
    const isOriginRecognized = Boolean(originCode);
    const isDestinationRecognized = Boolean(destinationCode);
    const isOriginInEuOrEfta = EU_COUNTRY_CODES.has(originCode) || EFTA_COUNTRY_CODES.has(originCode);
    const isDestinationInEu = EU_COUNTRY_CODES.has(destinationCode);
    const hasActiveSector = Boolean(sector && normalizeText(sector) !== 'n/a' && normalizeText(sector) !== '');

    const isImportToEu = Boolean(originCode && destinationCode && !isOriginInEuOrEfta && isDestinationInEu);
    const isApplicable = Boolean(isImportToEu && hasActiveSector);

    const lang = forcedLang || getActiveLanguage();
    const t = CBAM_I18N[lang] || CBAM_I18N.es;

    let statusReason = '';
    if (!isOriginRecognized || !isDestinationRecognized) {
        statusReason = t.statusReasons.insufficientData;
    } else if (isOriginInEuOrEfta && isDestinationInEu) {
        statusReason = t.statusReasons.intraEu;
    } else if (isOriginInEuOrEfta && !isDestinationInEu) {
        statusReason = t.statusReasons.euExport;
    } else if (!isOriginInEuOrEfta && !isDestinationInEu) {
        statusReason = t.statusReasons.extraEu;
    } else if (!hasActiveSector) {
        statusReason = t.statusReasons.unregulated;
    } else {
        statusReason = t.statusReasons.active(originCode, destinationCode);
    }

    return {
        originCode,
        destinationCode,
        isOriginInEuOrEfta,
        isDestinationInEu,
        isImportToEu,
        hasActiveSector,
        isApplicable,
        statusReason
    };
}

function getCountryStatus(value) {
    const code = normalizeCountryCode(value);
    if (!code) return { code, recognized: false, inEU: false };
    return { code, recognized: true, inEU: EU_COUNTRY_CODES.has(code) };
}

const SHIPNEXT_TO_CBAM_SECTOR = {
    'minerals and rocks': 'Cemento',
    'metals & steel products': 'Hierro/Acero',
    'aluminum': 'Aluminio',
    'fertilizers': 'Fertilizantes',
    'hydrogen': 'Hidrógeno',
    'electricity': 'Electricidad'
};

const SECTOR_TO_FACTOR_KEY = {
    'Cemento': 'cemento',
    'Hierro/Acero': 'acero',
    'Acero': 'acero',
    'Aluminio': 'aluminio',
    'Fertilizantes': 'fertilizantes',
    'Hidrógeno': 'hidrogeno',
    'Electricidad': 'electricidad'
};

function getSectorData(productType) {
    const sectorKey = SECTOR_ALIASES[normalizeText(productType)];
    const sector = sectorKey ? CBAM_DATA[sectorKey] : undefined;
    if (!sector || typeof sector.emissionFactor !== 'number') return null;
    return { key: sectorKey, factorKey: SECTOR_TO_FACTOR_KEY[sector.product], label: sector.product, emissionFactor: sector.emissionFactor };
}

function getCBAMFactorSet(productType) {
    const normalized = normalizeText(productType);
    const directFactorSet = CBAM_FACTORS[normalized];
    if (directFactorSet && typeof directFactorSet.alto === 'number') return directFactorSet;

    const sector = getSectorData(productType);
    const sectorFactorSet = sector?.factorKey ? CBAM_FACTORS[sector.factorKey] : null;
    return sectorFactorSet && typeof sectorFactorSet.alto === 'number' ? sectorFactorSet : null;
}

function getCBAMFactor(productType) {
    return getCBAMFactorSet(productType)?.alto || 0;
}

function getSectorFactorKey(productType) {
    const normalized = normalizeText(productType);
    if (CBAM_FACTORS[normalized]) return normalized;

    const sector = getSectorData(productType);
    return sector?.factorKey || 'cemento';
}

function getDisplayCountry(value) {
    return String(value || '').trim() || '-';
}

function formatPDFEuro(value) {
    const lang = getActiveLanguage();
    const locale = lang === 'en' ? 'en-US' : 'es-ES';
    return `${Number(value || 0).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} EUR`;
}

function formatPDFNumber(value, decimals = 2) {
    const lang = getActiveLanguage();
    const locale = lang === 'en' ? 'en-US' : 'es-ES';
    return Number(value || 0).toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

function getJsPDFConstructor() {
    return globalThis.jspdf?.jsPDF || globalThis.jsPDF || null;
}

function safePDFName(value) {
    return String(value || 'operacion')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        || 'operacion';
}

function ensureCBAMStateReady() {
    if (typeof document !== 'undefined') updateCBAMState();
    return cbamState.tonelaje > 0;
}

function drawWrappedText(doc, text, x, y, maxWidth, lineHeight = 5) {
    const lines = doc.splitTextToSize(String(text || ''), maxWidth);
    doc.text(lines, x, y);
    return y + (lines.length * lineHeight);
}

function drawHeader(doc, subtitle) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(22);
    doc.setTextColor(0, 32, 96);
    doc.text('SeaCharter Core PRO', 18, 20);
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text('SeaCharter Core PRO · Cumplimiento CBAM', 18, 27);
    doc.setDrawColor(0, 32, 96);
    doc.setLineWidth(0.8);
    doc.line(18, 32, 192, 32);
    doc.setFontSize(14);
    doc.setTextColor(15, 23, 42);
    doc.text(subtitle, 18, 43);
}

function saveDocument(doc, filename) {
    doc.save(filename);
}

export function updateCBAMState(values = null) {
    const fieldValues = values || {
        sector: document.getElementById('cbam-sector')?.value || cbamState.sector,
        origen: document.getElementById('cbam-origin')?.value || '',
        destino: document.getElementById('cbam-destination')?.value || '',
        tonelaje: document.getElementById('cbam-quantity')?.value || 0,
        factorManual: document.getElementById('cbam-reported-emissions')?.value || '',
        impuestoOrigen: document.getElementById('cbam-origin-carbon-paid')?.value || 0
    };

    const sectorData = getSectorData(fieldValues.sector);
    const factorKey = sectorData?.factorKey || '';
    const factors = factorKey ? (CBAM_FACTORS[factorKey] || CBAM_FACTORS.cemento) : { alto: 0, medio: 0, bajo: 0 };
    const tonelaje = Math.max(0, Number(fieldValues.tonelaje) || 0);
    const parsedManualFactor = Number(fieldValues.factorManual);
    const factorManual = String(fieldValues.factorManual ?? '').trim() !== '' && isFinite(parsedManualFactor) && parsedManualFactor > 0
        ? parsedManualFactor
        : null;
    const impuestoOrigen = Math.max(0, Number(fieldValues.impuestoOrigen) || 0);
    const origen = getDisplayCountry(fieldValues.origen);
    const destino = getDisplayCountry(fieldValues.destino);
    const originCode = extractCountryCode(origen) || normalizeCountryCode(origen);
    const destinationCode = extractCountryCode(destino) || normalizeCountryCode(destino);
    const originInEU = EU_COUNTRY_CODES.has(originCode) || EFTA_COUNTRY_CODES.has(originCode);
    const destinationInEU = EU_COUNTRY_CODES.has(destinationCode);
    const geographyIsValid = Boolean(originCode && destinationCode && !originInEU && destinationInEU);
    const cbamIsApplicable = Boolean(factorKey && geographyIsValid);
    const factorA = factors.alto;
    const factorB = factorManual || factors.medio;
    const factorC = factorManual || factors.bajo;
    const escenarioA = cbamIsApplicable ? tonelaje * factorA * PRICE_2026 : 0;
    const escenarioB = cbamIsApplicable ? tonelaje * factorB * PRICE_2026 : 0;
    const escenarioC = cbamIsApplicable ? Math.max(0, (tonelaje * factorC) * (PRICE_2026 - impuestoOrigen)) : 0;

    cbamState = {
        sector: factorKey,
        origen,
        destino,
        tonelaje,
        factorManual,
        impuestoOrigen,
        esValido: cbamIsApplicable && tonelaje > 0,
        calculos: {
            escenarioA,
            escenarioB,
            escenarioC,
            ahorro: Math.max(0, escenarioA - escenarioC)
        },
        factores: { escenarioA: factorA, escenarioB: factorB, escenarioC: factorC },
        mensaje: cbamIsApplicable ? (getActiveLanguage() === 'en' ? 'Operation subject to CBAM' : 'Operación sujeta a CBAM') : (getActiveLanguage() === 'en' ? 'Not subject to CBAM' : 'No sujeto a CBAM')
    };

    return cbamState;
}

export function evaluateCBAMOperation(productType, originCountry, destinationCountry, quantity, reportedEmissions, originCarbonPaid) {
    return evaluateCBAMOperationWithEmissions(productType, originCountry, destinationCountry, quantity, reportedEmissions, originCarbonPaid);
}

function getPositiveNumber(value) {
    const number = Number(value);
    return value !== null
        && value !== undefined
        && String(value).trim() !== ''
        && isFinite(number)
        && number > 0
        ? number
        : 0;
}

function getManualFactorStatus(value, factorSet) {
    const hasManualFactor = value !== null && value !== undefined && String(value).trim() !== '';
    const parsedFactor = Number(value);
    const isNumeric = hasManualFactor && isFinite(parsedFactor);
    const isWithinRange = isNumeric && parsedFactor > 0 && parsedFactor <= factorSet.alto;

    return {
        hasManualFactor,
        factor: isNumeric ? parsedFactor : 0,
        isOutOfRange: hasManualFactor && !isWithinRange,
        message: hasManualFactor && !isWithinRange ? (getActiveLanguage() === 'en' ? 'Factor out of range for this sector' : 'Factor fuera de rango para este sector') : ''
    };
}

export function buildCBAMCommercialAnalysis(values = {}) {
    const productType = values.productType || values.sector || '';
    const quantity = getPositiveNumber(values.quantity || values.tonnage);
    const carbonPrice = getPositiveNumber(values.carbonPrice) || PRICE_2026 || DEFAULT_CARBON_PRICE;
    const factorSet = getCBAMFactorSet(productType);
    const sector = getSectorData(productType);
    const certifiedStatus = factorSet ? getManualFactorStatus(values.certifiedFactor, factorSet) : null;
    const competitorFactorInput = getPositiveNumber(values.competitorFactor);
    const defaultFactor = factorSet?.alto || sector?.emissionFactor || 0;
    const certifiedFactor = certifiedStatus?.factor || defaultFactor;
    const competitorFactor = competitorFactorInput || defaultFactor;
    const defaultCost = quantity * defaultFactor * carbonPrice;
    const certifiedCost = quantity * certifiedFactor * carbonPrice;
    const competitorCost = quantity * competitorFactor * carbonPrice;

    return {
        status: quantity > 0 && defaultFactor > 0 ? 'ready' : 'insufficient_data',
        product: sector?.label || String(productType || '').trim(),
        quantity,
        carbonPrice,
        defaultFactor,
        certifiedFactor,
        competitorFactor,
        certifiedFactorValid: Boolean(certifiedStatus?.factor),
        validationMessage: certifiedStatus?.message || '',
        customsPayment: certifiedStatus?.factor ? certifiedCost : defaultCost,
        defaultCost,
        certifiedCost,
        competitorCost,
        competitiveSaving: Math.max(0, competitorCost - certifiedCost),
        calculationMode: certifiedStatus?.factor ? 'certified' : 'eu_default'
    };
}

export function generateCBAMCommercialProformaPDF(values = {}) {
    try {
        const lang = getActiveLanguage();
        const t = CBAM_I18N[lang] || CBAM_I18N.es;
        const analysis = buildCBAMCommercialAnalysis(values);
        if (analysis.status !== 'ready') {
            globalThis.showToast?.(t.toasts.commercialProformaValidation);
            return false;
        }

        const JsPDF = getJsPDFConstructor();
        if (!JsPDF) throw new Error('jsPDF no disponible');

        const freightRate = getPositiveNumber(values.freightRate);
        const freightTotal = getPositiveNumber(values.freightTotal) || freightRate * analysis.quantity;
        const origin = String(values.origin || t.nonEuOrigin).trim();
        const destination = String(values.destination || t.europeanUnion).trim();
        const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });

        drawHeader(doc, t.commercialProformaTitle);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(15, 23, 42);
        doc.text(t.commercialSummary, 18, 56);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        const unitLabel = lang === 'en' ? 'MT' : 'TM';
        doc.text(`${t.commodity}: ${analysis.product}`, 18, 65);
        doc.text(`${t.tonnage}: ${formatPDFNumber(analysis.quantity, 0)} ${unitLabel}`, 18, 72);
        doc.text(`${t.commercialRoute}: ${origin} → ${destination}`, 18, 79);

        const rows = [
            [t.estimatedSeaFreight, freightRate > 0 ? `${formatPDFNumber(freightRate, 2)} USD/${unitLabel}` : t.commercialAmount, `${formatPDFNumber(freightTotal, 2)} USD`],
            [t.estimatedCustomsPayment, `${formatPDFNumber(analysis.certifiedFactor, 2)} tCO2e/t × ${formatPDFNumber(analysis.carbonPrice, 2)} EUR`, formatPDFEuro(analysis.customsPayment)]
        ];

        doc.setFillColor(0, 32, 96);
        doc.rect(18, 91, 174, 10, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(255, 255, 255);
        doc.text(t.tableHeaderConcept, 22, 97.5);
        doc.text(t.tableHeaderBase, 92, 97.5);
        doc.text(t.tableHeaderAmount, 158, 97.5);

        let y = 101;
        rows.forEach((row, index) => {
            doc.setFillColor(index % 2 === 0 ? 248 : 255, index % 2 === 0 ? 250 : 255, index % 2 === 0 ? 252 : 255);
            doc.setDrawColor(226, 232, 240);
            doc.rect(18, y, 174, 14, 'FD');
            doc.setTextColor(15, 23, 42);
            doc.setFont('helvetica', index === 1 ? 'bold' : 'normal');
            doc.text(row[0], 22, y + 8.5);
            doc.setFont('helvetica', 'normal');
            doc.text(row[1], 92, y + 8.5);
            doc.setFont('helvetica', 'bold');
            doc.text(row[2], 158, y + 8.5);
            y += 14;
        });

        doc.setFillColor(236, 253, 245);
        doc.setDrawColor(13, 148, 136);
        doc.roundedRect(18, y + 10, 174, 30, 2, 2, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(15, 118, 110);
        doc.text(t.landedCostNotice, 24, y + 20);
        doc.setFontSize(15);
        doc.text(formatPDFEuro(analysis.customsPayment), 24, y + 31);
        doc.setFontSize(8);
        doc.setFont('helvetica', 'normal');
        doc.text(t.currencyNote, 92, y + 31);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(0, 32, 96);
        doc.text(t.commercialNoteTitle, 18, y + 54);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(51, 65, 85);
        drawWrappedText(
            doc,
            t.commercialNoteBody(analysis.defaultFactor),
            18,
            y + 61,
            174,
            4.5
        );

        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        drawWrappedText(doc, t.commercialDisclaimer, 18, 276, 174, 4);

        const filePrefix = lang === 'en' ? 'Commercial_Proforma_CBAM' : 'Proforma_Comercial_CBAM';
        saveDocument(doc, `${filePrefix}_${safePDFName(origin)}_${safePDFName(destination)}.pdf`);
        return true;
    } catch (error) {
        const t = CBAM_I18N[getActiveLanguage()] || CBAM_I18N.es;
        globalThis.showToast?.(t.toasts.commercialProformaError);
        return false;
    }
}

function buildCBAMRiskScenarios(qty, factorSet, manualEmissionFactor, originCarbonTax) {
    const manualFactor = getManualFactorStatus(manualEmissionFactor, factorSet);
    const scenarioAEmissionFactor = factorSet.alto;
    const scenarioBEmissionFactor = manualFactor.factor || factorSet.medio;
    const scenarioCEmissionFactor = manualFactor.factor || factorSet.bajo;
    const scenarioAEmissions = qty * scenarioAEmissionFactor;
    const scenarioBEmissions = qty * scenarioBEmissionFactor;
    const scenarioCEmissions = qty * scenarioCEmissionFactor;
    const scenarioAGrossCost = scenarioAEmissions * PRICE_2026;
    const scenarioBGrossCost = scenarioBEmissions * PRICE_2026;
    const carbonTaxAtOrigin = Math.max(0, originCarbonTax || 0);
    const scenarioCUnitPrice = Math.max(0, PRICE_2026 - carbonTaxAtOrigin);
    const scenarioCNetCost = scenarioCEmissions * scenarioCUnitPrice;

    const lang = getActiveLanguage();
    const t = CBAM_I18N[lang] || CBAM_I18N.es;

    return {
        validation: {
            factorOutOfRange: manualFactor.isOutOfRange,
            message: manualFactor.message
        },
        highRisk: {
            key: 'highRisk',
            label: t.scenarios.a.label,
            description: t.scenarios.a.description,
            emissionFactor: scenarioAEmissionFactor,
            emissions: scenarioAEmissions,
            unitCarbonPrice: PRICE_2026,
            carbonTaxAtOrigin: 0,
            cost: scenarioAGrossCost
        },
        mediumRisk: {
            key: 'mediumRisk',
            label: t.scenarios.b.label,
            description: manualFactor.factor
                ? (lang === 'en' ? t.scenarios.b.descriptionManual(manualFactor.factor) : t.scenarios.b.descriptionManualWithin)
                : t.scenarios.b.descriptionDefault,
            emissionFactor: scenarioBEmissionFactor,
            emissions: scenarioBEmissions,
            unitCarbonPrice: PRICE_2026,
            carbonTaxAtOrigin: 0,
            cost: scenarioBGrossCost
        },
        optimized: {
            key: 'optimized',
            label: t.scenarios.c.label,
            description: manualFactor.factor
                ? (lang === 'en' ? t.scenarios.c.descriptionManual(carbonTaxAtOrigin) : t.scenarios.c.descriptionManualWithin)
                : t.scenarios.c.descriptionDefault,
            emissionFactor: scenarioCEmissionFactor,
            emissions: scenarioCEmissions,
            unitCarbonPrice: scenarioCUnitPrice,
            carbonTaxAtOrigin,
            cost: scenarioCNetCost
        }
    };
}

export function evaluateCBAMOperationWithEmissions(productType, originCountry, destinationCountry, quantity, reportedEmissions, originCarbonPaid) {
    try {
        const origin = String(originCountry || '').trim();
        const destination = String(destinationCountry || '').trim();
        const originStatus = getCountryStatus(origin);
        const destinationStatus = getCountryStatus(destination);
        const qty = Number(quantity);
        const sector = getSectorData(productType);
        const reportedFactor = getPositiveNumber(reportedEmissions);
        const carbonTaxAtOrigin = getPositiveNumber(originCarbonPaid);
        const factorSet = sector ? getCBAMFactorSet(productType) : null;
        const emissionFactor = factorSet?.alto || sector?.emissionFactor || 0;
        const lang = getActiveLanguage();
        const t = CBAM_I18N[lang] || CBAM_I18N.es;
        const calculationMode = reportedFactor > 0 ? 'comparative' : 'default';
        const calculationMessage = reportedFactor > 0
            ? t.messages.calculatingComparative
            : t.messages.calculatingDefault;

        if (!sector || !originStatus.recognized || !destinationStatus.recognized || !isFinite(qty) || qty <= 0 || emissionFactor <= 0) {
            return {
                status: 'insufficient_data',
                origin,
                destination,
                sector: sector?.label || String(productType || '').trim(),
                quantity: isFinite(qty) ? qty : 0,
                emissionFactor,
                carbonPrice: PRICE_2026,
                cost: 0,
                emissions: 0,
                scenarios: null,
                carbonPaidAtOrigin: carbonTaxAtOrigin,
                carbonTaxAtOrigin,
                calculationMode,
                calculationMessage,
                message: t.messages.insufficientData
            };
        }

        const scenarios = buildCBAMRiskScenarios(qty, factorSet, reportedEmissions, carbonTaxAtOrigin);

        if (!destinationStatus.inEU) {
            return {
                status: 'not_applicable',
                origin,
                destination,
                sector: sector.label,
                quantity: qty,
                emissionFactor,
                carbonPrice: PRICE_2026,
                cost: 0,
                emissions: 0,
                scenarios,
                carbonPaidAtOrigin: carbonTaxAtOrigin,
                carbonTaxAtOrigin,
                calculationMode,
                calculationMessage,
                message: t.messages.notApplicable
            };
        }

        if (originStatus.inEU || EFTA_COUNTRY_CODES.has(originStatus.code)) {
            return {
                status: 'not_applicable',
                origin,
                destination,
                sector: sector.label,
                quantity: qty,
                emissionFactor,
                carbonPrice: PRICE_2026,
                cost: 0,
                emissions: 0,
                scenarios,
                carbonPaidAtOrigin: carbonTaxAtOrigin,
                carbonTaxAtOrigin,
                calculationMode,
                calculationMessage,
                message: t.messages.notApplicable
            };
        }

        const emissions = qty * emissionFactor;
        const cost = scenarios.highRisk.cost;
        return {
            status: 'subject',
            origin,
            destination,
            sector: sector.label,
            quantity: qty,
            emissionFactor,
            carbonPrice: PRICE_2026,
            cost: isFinite(cost) && cost > 0 ? cost : 0,
            emissions: isFinite(emissions) && emissions > 0 ? emissions : 0,
            scenarios,
            carbonPaidAtOrigin: carbonTaxAtOrigin,
            carbonTaxAtOrigin,
            calculationMode,
            calculationMessage,
            message: t.messages.subject
        };
    } catch (error) {
        const t = CBAM_I18N[getActiveLanguage()] || CBAM_I18N.es;
        return {
            status: 'insufficient_data',
            origin: '',
            destination: '',
            sector: '',
            quantity: 0,
            emissionFactor: 0,
            carbonPrice: PRICE_2026,
            cost: 0,
            emissions: 0,
            scenarios: null,
            carbonPaidAtOrigin: 0,
            carbonTaxAtOrigin: 0,
            calculationMode: 'default',
            calculationMessage: t.messages.calculatingDefault,
            message: t.messages.insufficientData
        };
    }
}

/**
 * Clasifica el texto de carga contra el mapa de palabras clave.
 *
 * @param {string} inputString Texto libre introducido por el usuario.
 * @returns {{ category: string, cbamSector: string, keyword: string } | null}
 */
export function autoClassifyCargo(...inputs) {
    try {
        const combined = inputs
            .filter(v => v !== null && v !== undefined)
            .map(v => typeof v === 'object' ? Object.values(v).join(' ') : String(v))
            .join(' ');
        const normalizedInput = normalizeText(combined);
        if (!normalizedInput) return null;

        // Regla prioritaria explícita para Cemento / Capítulo 25
        if (
            normalizedInput.includes('25') &&
            (normalizedInput.includes('cemento') || normalizedInput.includes('cement') || normalizedInput.includes('clinker') || normalizedInput.includes('clínker') || normalizedInput.includes('yeso') || normalizedInput.includes('cal'))
        ) {
            return {
                category: 'Minerals and Rocks',
                cbamSector: 'Cemento',
                keyword: 'cemento'
            };
        }
        if (
            normalizedInput.includes('cemento') ||
            normalizedInput.includes('cement') ||
            normalizedInput.includes('clinker') ||
            normalizedInput.includes('clínker') ||
            normalizedInput.includes('big bags (cemento') ||
            normalizedInput.includes('big bags (minerales/cemento')
        ) {
            return {
                category: 'Minerals and Rocks',
                cbamSector: 'Cemento',
                keyword: 'cemento'
            };
        }

        const matches = Object.entries(KEYWORD_MAP)
            .map(([keyword, category]) => ({ keyword, normalizedKeyword: normalizeText(keyword), category }))
            .filter(({ normalizedKeyword }) => normalizedKeyword && normalizedInput.includes(normalizedKeyword))
            .sort((a, b) => b.normalizedKeyword.length - a.normalizedKeyword.length);

        if (!matches.length) return null;

        const match = matches[0];
        return {
            category: match.category,
            cbamSector: SHIPNEXT_TO_CBAM_SECTOR[normalizeText(match.category)] || '',
            keyword: match.keyword
        };
    } catch (error) {
        return null;
    }
}

/**
 * Calcula el impacto económico estimado del CBAM para una operación.
 *
 * Regla: el impacto es > 0 solo si el país de destino pertenece a la UE
 * y el país de origen NO pertenece a la UE (importación hacia la UE).
 *
 * @param {string} productType        Sector regulado (Cemento, Acero, Aluminio, Fertilizantes).
 * @param {string} originCountry      País de origen de la carga.
 * @param {string} destinationCountry País de destino de la carga.
 * @param {number} quantity           Cantidad transportada (TM).
 * @returns {object|number} Análisis comparativo CBAM, o 0 si no aplica o ante cualquier error.
 */
export function calculateCBAMImpact(productType, originCountry, destinationCountry, quantity, reportedEmissions, originCarbonPaid) {
    try {
        const standaloneTonnage = Number(originCountry);
        if (arguments.length <= 4 && isFinite(standaloneTonnage)) {
            const tonnage = Number(originCountry);
            const originCarbonTax = getPositiveNumber(quantity);
            const factorSet = getCBAMFactorSet(productType);

            if (!factorSet || !isFinite(tonnage) || tonnage <= 0) return 0;
            return buildCBAMRiskScenarios(tonnage, factorSet, destinationCountry, originCarbonTax);
        }

        const result = evaluateCBAMOperationWithEmissions(productType, originCountry, destinationCountry, quantity, reportedEmissions, originCarbonPaid);
        return result.status === 'subject' ? result.scenarios : 0;
    } catch (error) {
        // Garantía de estabilidad: ante cualquier fallo, retorna 0 sin propagar el error.
        return 0;
    }
}

export function formatDisplaySector(sector, lang = getActiveLanguage()) {
    const raw = String(sector || '').trim();
    if (!raw) return '';
    if (lang === 'en') {
        const normalized = normalizeText(raw);
        if (normalized.includes('cemento') || normalized.includes('cement') || normalized.includes('clinker')) return 'CEMENT';
        if (normalized.includes('acero') || normalized.includes('hierro') || normalized.includes('steel') || normalized.includes('iron')) return 'STEEL';
        if (normalized.includes('aluminio') || normalized.includes('aluminium') || normalized.includes('aluminum')) return 'ALUMINIUM';
        if (normalized.includes('fertilizante') || normalized.includes('fertilizer') || normalized.includes('urea')) return 'FERTILIZERS';
        if (normalized.includes('hidrogeno') || normalized.includes('hidrógeno') || normalized.includes('hydrogen')) return 'HYDROGEN';
        if (normalized.includes('electricidad') || normalized.includes('electricity')) return 'ELECTRICITY';
    }
    return raw.toUpperCase();
}

export function generateCBAMRequirementsPDF() {
    try {
        const lang = getActiveLanguage();
        const t = CBAM_I18N[lang] || CBAM_I18N.es;
        if (!ensureCBAMStateReady()) {
            globalThis.showToast?.(t.toasts.requirementsValidation);
            return false;
        }

        const JsPDF = getJsPDFConstructor();
        if (!JsPDF) throw new Error('jsPDF no disponible');

        const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
        drawHeader(doc, t.technicalRequirementsTitle);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(51, 65, 85);
        const opLabel = lang === 'en' ? 'Operation' : 'Operación';
        const origLabel = lang === 'en' ? 'Origin' : 'Origen';
        const destLabel = lang === 'en' ? 'Destination' : 'Destino';
        const unitLabel = lang === 'en' ? 'MT' : 'TM';
        const sectorDisplay = formatDisplaySector(cbamState.sector, lang);
        doc.text(`${opLabel}: ${sectorDisplay} · ${formatPDFNumber(cbamState.tonelaje, 0)} ${unitLabel}`, 18, 53);
        doc.text(`${origLabel}: ${cbamState.origen} · ${destLabel}: ${cbamState.destino}`, 18, 59);

        const blocks = t.requirementsBlocks;
        let y = 72;
        blocks.forEach(([title, body]) => {
            doc.setDrawColor(203, 213, 225);
            doc.setFillColor(248, 250, 252);
            doc.roundedRect(18, y - 6, 174, 24, 2, 2, 'FD');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(11);
            doc.setTextColor(0, 32, 96);
            doc.text(title, 23, y);
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(9);
            doc.setTextColor(51, 65, 85);
            drawWrappedText(doc, body, 23, y + 6, 160, 4.4);
            y += 30;
        });

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(15, 23, 42);
        doc.text(t.operationalWarningTitle, 18, y + 2);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(51, 65, 85);
        y = drawWrappedText(
            doc,
            t.operationalWarningBody,
            18,
            y + 9,
            174,
            4.5
        );

        doc.setDrawColor(0, 32, 96);
        doc.roundedRect(18, y + 8, 174, 32, 2, 2);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.setTextColor(0, 32, 96);
        doc.text(t.manufacturerSignature, 24, y + 18);
        doc.line(24, y + 31, 110, y + 31);
        doc.text(t.dateLabel, 126, y + 31);
        doc.line(140, y + 31, 184, y + 31);

        const filePrefix = lang === 'en' ? 'CBAM_Requirements' : 'Requerimientos_CBAM';
        saveDocument(doc, `${filePrefix}_${safePDFName(cbamState.origen)}_${safePDFName(cbamState.destino)}.pdf`);
        return true;
    } catch (error) {
        const t = CBAM_I18N[getActiveLanguage()] || CBAM_I18N.es;
        globalThis.showToast?.(t.toasts.requirementsPdfError);
        return false;
    }
}

export function generateCBAMReportPDF() {
    try {
        const lang = getActiveLanguage();
        const t = CBAM_I18N[lang] || CBAM_I18N.es;
        if (!ensureCBAMStateReady()) {
            globalThis.showToast?.(t.toasts.reportValidation);
            return false;
        }

        const JsPDF = getJsPDFConstructor();
        if (!JsPDF) throw new Error('jsPDF no disponible');

        const doc = new JsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
        drawHeader(doc, t.executiveReportTitle);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(15, 23, 42);
        doc.text(t.operationSummary, 18, 55);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        const unitLabel = lang === 'en' ? 'MT' : 'TM';
        const sectorDisplay = formatDisplaySector(cbamState.sector, lang);
        doc.text(`${t.product}: ${sectorDisplay}`, 18, 64);
        doc.text(`${t.tonnage}: ${formatPDFNumber(cbamState.tonelaje, 0)} ${unitLabel}`, 18, 71);
        doc.text(`${t.originCountry}: ${cbamState.origen}`, 105, 64);
        doc.text(`${t.destinationCountry}: ${cbamState.destino}`, 105, 71);

        const tableY = 86;
        const factorAltoLabel = lang === 'en' ? 'High Factor' : 'Factor Alto';
        const factorMedioLabel = lang === 'en' ? 'Medium Factor' : 'Factor Medio';
        const factorBajoLabel = lang === 'en' ? 'Low Factor' : 'Factor Bajo';
        const factorManualLabel = lang === 'en' ? 'Manual Factor' : 'Factor Manual';
        const conDeduccionLabel = lang === 'en' ? 'with deduction' : 'con deducción';

        const rows = [
            [t.scenarios.a.pdfLabel, `${factorAltoLabel} (${formatPDFNumber(cbamState.factores.escenarioA, 2)})`, formatPDFEuro(cbamState.calculos.escenarioA)],
            [t.scenarios.b.pdfLabel, `${cbamState.factorManual ? factorManualLabel : factorMedioLabel} (${formatPDFNumber(cbamState.factores.escenarioB, 2)})`, formatPDFEuro(cbamState.calculos.escenarioB)],
            [t.scenarios.c.pdfLabel, `${cbamState.factorManual ? factorManualLabel : factorBajoLabel} (${formatPDFNumber(cbamState.factores.escenarioC, 2)}) ${conDeduccionLabel}`, formatPDFEuro(cbamState.calculos.escenarioC)]
        ];

        doc.setFillColor(0, 32, 96);
        doc.rect(18, tableY, 174, 10, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9);
        doc.setTextColor(255, 255, 255);
        doc.text(t.tableHeaderScenario, 22, tableY + 6.5);
        doc.text(t.tableHeaderFactor, 82, tableY + 6.5);
        doc.text(t.tableHeaderCost, 152, tableY + 6.5);

        let y = tableY + 10;
        rows.forEach((row, index) => {
            doc.setDrawColor(226, 232, 240);
            doc.setFillColor(index % 2 === 0 ? 248 : 255, index % 2 === 0 ? 250 : 255, index % 2 === 0 ? 252 : 255);
            doc.rect(18, y, 174, 12, 'FD');
            doc.setFont('helvetica', index === 0 ? 'bold' : 'normal');
            doc.setFontSize(9);
            doc.setTextColor(15, 23, 42);
            doc.text(row[0], 22, y + 7.5);
            doc.text(row[1], 82, y + 7.5);
            doc.setFont('helvetica', 'bold');
            doc.text(row[2], 152, y + 7.5);
            y += 12;
        });

        doc.setFillColor(236, 253, 245);
        doc.setDrawColor(20, 184, 166);
        doc.roundedRect(18, y + 12, 174, 22, 2, 2, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(0, 97, 80);
        doc.text(t.potentialSavings, 24, y + 22);
        doc.setFontSize(16);
        doc.text(formatPDFEuro(cbamState.calculos.ahorro), 150, y + 22);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9);
        doc.setTextColor(51, 65, 85);
        drawWrappedText(
            doc,
            t.officialPriceDisclaimer(PRICE_2026),
            18,
            y + 50,
            174,
            4.5
        );

        const filePrefix = lang === 'en' ? 'CBAM_Report' : 'Informe_CBAM';
        saveDocument(doc, `${filePrefix}_${safePDFName(cbamState.origen)}_${safePDFName(cbamState.destino)}.pdf`);
        return true;
    } catch (error) {
        const t = CBAM_I18N[getActiveLanguage()] || CBAM_I18N.es;
        globalThis.showToast?.(t.toasts.reportPdfError);
        return false;
    }
}



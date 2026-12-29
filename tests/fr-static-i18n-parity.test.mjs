import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import { tr, getActiveLanguage, DYNAMIC_EN_PATTERNS, SUPPLEMENTAL_DICT } from '../src/i18n/staticEnglishRuntime.mjs';
import { EN_DICT } from '../src/i18n/enDict.mjs';
import { FR_DICT } from '../src/i18n/frDict.mjs';
import { SUPPLEMENTAL_FR_DICT, DYNAMIC_FR_PATTERNS, translateCapturedFragment } from '../src/i18n/frRuntimeData.mjs';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');

// ---------------------------------------------------------------------------
// 1. 100% Key Parity: EN_DICT -> FR_DICT
// ---------------------------------------------------------------------------
test('1. Exact key parity: 100% of EN_DICT keys exist in FR_DICT with non-empty string values', () => {
  const enKeys = Object.keys(EN_DICT);
  const frKeys = Object.keys(FR_DICT);

  assert.ok(enKeys.length > 0, 'EN_DICT must have keys');
  assert.ok(frKeys.length >= enKeys.length, `FR_DICT (${frKeys.length}) must cover all EN_DICT keys (${enKeys.length})`);

  const missingOrEmpty = [];
  for (const k of enKeys) {
    if (!FR_DICT[k] || typeof FR_DICT[k] !== 'string' || FR_DICT[k].trim() === '') {
      missingOrEmpty.push(k);
    }
  }

  assert.equal(
    missingOrEmpty.length,
    0,
    `Found ${missingOrEmpty.length} missing or empty keys in FR_DICT: ${missingOrEmpty.slice(0, 10).join(', ')}`
  );

  // Validate pre-login modal keys are strictly preserved
  assert.equal(FR_DICT['ejemplo@empresa.com'], 'exemple@entreprise.com');
  assert.equal(FR_DICT['nombre@empresa.com'], 'exemple@entreprise.com');
  assert.equal(FR_DICT['example@company.com'], 'exemple@entreprise.com');
  assert.equal(FR_DICT['Tu contraseña de acceso'], "Votre mot de passe d'accès");
  assert.equal(FR_DICT['Mínimo 6 caracteres'], 'Minimum 6 caractères');
  assert.equal(FR_DICT['Tu nombre o razón social'], 'Votre nom ou raison sociale');
});

// ---------------------------------------------------------------------------
// 2. 100% Key Parity: SUPPLEMENTAL_DICT -> SUPPLEMENTAL_FR_DICT
// ---------------------------------------------------------------------------
test('2. Exact key parity: 100% of SUPPLEMENTAL_DICT keys exist in SUPPLEMENTAL_FR_DICT with non-empty string values', () => {
  const suppKeys = Object.keys(SUPPLEMENTAL_DICT);
  const suppFrKeys = Object.keys(SUPPLEMENTAL_FR_DICT);

  assert.ok(suppKeys.length > 0, 'SUPPLEMENTAL_DICT must have keys');
  assert.ok(
    suppFrKeys.length >= suppKeys.length,
    `SUPPLEMENTAL_FR_DICT (${suppFrKeys.length}) must cover all SUPPLEMENTAL_DICT keys (${suppKeys.length})`
  );

  const missingOrEmpty = [];
  for (const k of suppKeys) {
    if (!SUPPLEMENTAL_FR_DICT[k] || typeof SUPPLEMENTAL_FR_DICT[k] !== 'string' || SUPPLEMENTAL_FR_DICT[k].trim() === '') {
      missingOrEmpty.push(k);
    }
  }

  assert.equal(
    missingOrEmpty.length,
    0,
    `Found ${missingOrEmpty.length} missing or empty keys in SUPPLEMENTAL_FR_DICT: ${missingOrEmpty.slice(0, 10).join(', ')}`
  );
});

// ---------------------------------------------------------------------------
// 3. Mandatory French Maritime Glossary and Industry Standards
// ---------------------------------------------------------------------------
test('3. Strict adherence to mandatory maritime French glossary and preservation of international standards', () => {
  // Core maritime glossary
  assert.equal(FR_DICT['Armador'], 'Armateur');
  assert.equal(FR_DICT['Fletador'], 'Affréteur');
  assert.equal(FR_DICT['Cargador'], 'Affréteur');
  assert.equal(FR_DICT['Bróker'], 'Courtier');
  assert.equal(FR_DICT['Flete'], 'Fret');
  assert.equal(FR_DICT['Demora'], 'Surestaries');
  assert.equal(FR_DICT['Demoras'], 'Surestaries');
  assert.equal(FR_DICT['Demora / Demurrage'], 'Surestaries');
  assert.equal(FR_DICT['Despacho'], 'Prime de célérité (Despatch)');
  assert.equal(FR_DICT['Despacho / Despatch'], 'Prime de célérité (Despatch)');
  assert.equal(FR_DICT['Calado'], "Tirant d'eau");
  assert.equal(FR_DICT['En lastre'], 'En lest');
  assert.equal(FR_DICT['Cargado'], 'En charge');
  assert.equal(FR_DICT['Fondeado'], 'Au mouillage');
  assert.equal(FR_DICT['Atracado'], 'À quai');
  assert.equal(FR_DICT['Estiba'], 'Arrimage');
  assert.equal(FR_DICT['Bodega'], 'Cale');
  assert.equal(FR_DICT['Bodegas'], 'Cales');
  assert.equal(FR_DICT['Buque'], 'Navire');
  assert.equal(FR_DICT['Buques'], 'Navires');
  assert.equal(FR_DICT['Puerto de carga'], 'Port de chargement (POL)');
  assert.equal(FR_DICT['Puerto de descarga'], 'Port de déchargement (POD)');
  assert.equal(FR_DICT['Plancha'], 'Staries (Laytime)');
  assert.equal(FR_DICT['Plancha / Laytime'], 'Staries (Laytime)');
  assert.equal(FR_DICT['Charter Party'], 'Charte-partie (C/P)');
  assert.equal(FR_DICT['Búnker'], 'Soutes (Bunker)');
  assert.equal(FR_DICT['Expediente'], 'Dossier');
  assert.equal(FR_DICT['Expedientes'], 'Dossiers');
  assert.equal(FR_DICT['Restricciones H16:'], 'Restrictions H16 :');

  // International standards preserved without translation in FR_DICT and SUPPLEMENTAL_FR_DICT
  const standards = [
    'TCE', 'DWT', 'LOA', 'UKC', 'FWA', 'FIOST', 'FIOS', 'FIOT', 'SHINC',
    'SSHINC', 'SHEX', 'WWD', 'WIBON', 'WIPON', 'NOR', 'ETA', 'ETD', 'Laycan',
    'POL', 'POD', 'PDA', 'COA', 'BAF', 'OPEX', 'IMO', 'AIS', 'KYC', 'BIMCO',
    'GENCON', 'Zero-Leak', 'SeaCharter Core PRO', 'DataBridge', 'LandCharter Core PRO',
    'MADRE', 'H16', 'H18'
  ];

  for (const std of standards) {
    if (FR_DICT[std]) {
      assert.equal(FR_DICT[std], std, `Standard acronym ${std} must be preserved verbatim in FR_DICT`);
    }
    if (SUPPLEMENTAL_FR_DICT[std]) {
      assert.equal(SUPPLEMENTAL_FR_DICT[std], std, `Standard acronym ${std} must be preserved verbatim in SUPPLEMENTAL_FR_DICT`);
    }
  }
});

// ---------------------------------------------------------------------------
// 4. public/js_translations/fr.js compiles matching dictionary
// ---------------------------------------------------------------------------
test('4. public/js_translations/fr.js defines window.SEACHARTER_FR_DICT and matches FR_DICT', () => {
  const frJsPath = path.join(REPO_ROOT, 'public/js_translations/fr.js');
  assert.ok(existsSync(frJsPath), 'public/js_translations/fr.js must exist');

  const frJsContent = readFileSync(frJsPath, 'utf8');
  const sandbox = { window: {}, globalThis: {}, module: { exports: {} } };
  vm.createContext(sandbox);
  vm.runInContext(frJsContent, sandbox);

  const dict = sandbox.window.SEACHARTER_FR_DICT;
  assert.ok(dict && typeof dict === 'object');
  assert.equal(Object.keys(dict).length, Object.keys(FR_DICT).length);
  assert.equal(dict['Armador'], 'Armateur');
  assert.equal(dict['Puerto de carga'], 'Port de chargement (POL)');
  assert.equal(dict['ejemplo@empresa.com'], 'exemple@entreprise.com');
});

// ---------------------------------------------------------------------------
// 5. Dynamic Patterns Coverage: Density & Port Restrictions
// ---------------------------------------------------------------------------
test('5. Dynamic Patterns - Density & Port Restrictions translated to French', () => {
  // Density & vessel draft
  assert.equal(
    tr('Calado buque: 11.5m (FWA, densidad 1.015 t/m3)', 'fr'),
    "Tirant d'eau navire : 11.5m (FWA, densité 1.015 t/m3)"
  );
  assert.equal(
    tr('(FWA, densidad 1.012)', 'fr'),
    '(FWA, densité 1.012)'
  );

  // Split nodes of Port Restrictions
  assert.equal(
    tr('Calado efectivo: 12.0m (Muelle)', 'fr'),
    "Tirant d'eau effectif : 12.0m (À quai)"
  );
  assert.equal(
    tr('Calado efectivo: 13.5m (Canal pleamar) · bajamar 11.0m', 'fr'),
    "Tirant d'eau effectif : 13.5m (Chenal marée haute) · marée basse 11.0m"
  );
  assert.equal(
    tr('(Canal pleamar) · bajamar 10.8m', 'fr'),
    '(Chenal marée haute) · marée basse 10.8m'
  );
  assert.equal(tr('+2.5 días', 'fr'), '+2.5 jours');

  // Fleet density & radar
  assert.equal(
    tr('Zona Mediterráneo (Filtro Estricto: solo buques mercantes con IMO)', 'fr'),
    'Zone Mediterráneo (Filtre Strict : navires de commerce avec IMO uniquement)'
  );
  assert.equal(tr('15 MERCANTES', 'fr'), '15 NAVIRES DE COMMERCE');
  assert.equal(tr('8 en lastre', 'fr'), '8 en lest');
});

// ---------------------------------------------------------------------------
// 6. Dynamic Patterns Coverage: Portal Armador (OWN) & My Fleet & Edición Rápida
// ---------------------------------------------------------------------------
test('6. Dynamic Patterns - Portal Armador OWN, My Fleet, and Edición Rápida', () => {
  // Milestones & details
  assert.equal(tr('4 de 6 milestones completed', 'fr'), '4 sur 6 jalons complétés');
  assert.equal(tr('Alcance: Flete FIOST', 'fr'), 'Portée : Flete FIOST');
  assert.equal(tr('REFERENCIA C/P: SC-CP-2026-001', 'fr'), 'RÉFÉRENCE C/P : SC-CP-2026-001');
  assert.equal(tr('FECHA EMISIÓN: 2026-12-29', 'fr'), "DATE D'ÉMISSION : 2026-12-29");
  assert.equal(tr('VERIFICACIÓN ARMADOR: Conforme', 'fr'), 'VÉRIFICATION ARMATEUR : Conforme');
  assert.equal(tr('VERIFICACIÓN CARGADOR: En revisión', 'fr'), 'VÉRIFICATION AFFRÉTEUR : En revisión');
  assert.equal(
    tr('Zero-Leak: Vista confidencial filtrada para el armador', 'fr'),
    "Zero-Leak : Vue confidentielle filtrée pour l'armateur"
  );

  // My Fleet counters with prefixed icon tolerance
  assert.equal(tr('Cargados (5)', 'fr'), 'En charge (5)');
  assert.equal(tr('En lastre (3)', 'fr'), 'En lest (3)');
  assert.equal(tr('Atracados (2)', 'fr'), 'À quai (2)');
  assert.equal(tr('Sin AIS (1)', 'fr'), 'Sans AIS (1)');
  assert.equal(tr('Edición Rápida', 'fr'), 'Édition Rapide');
  assert.equal(tr('NAVEGANDO', 'fr'), 'EN ROUTE');
  assert.equal(tr('SIN AIS', 'fr'), 'SANS AIS');
  assert.equal(tr('Ver en Globo', 'fr'), 'Voir sur le Globe');
});

// ---------------------------------------------------------------------------
// 7. Dynamic Patterns Coverage: Portal Cargador (CHR) & Modal Cargador Básico 60€
// ---------------------------------------------------------------------------
test('7. Dynamic Patterns - Portal Cargador CHR & Modal Cargador Básico (60€)', () => {
  // Portal Cargador CHR
  assert.equal(tr('Plan Publicación de Cargas', 'fr'), 'Plan de Publication des Cargaisons');
  assert.equal(tr('Protocolo Zero-Leak', 'fr'), 'Protocole Zero-Leak');
  assert.equal(
    tr('Doble Ciego Activo: Vista confidencial filtrada para el cargador', 'fr'),
    "Double Aveugle Actif : Vue confidentielle filtrée pour l'affréteur"
  );
  assert.equal(tr('Copiar', 'fr'), 'Copier');
  assert.equal(tr('Prueba Adjunta', 'fr'), 'Preuve Jointe');

  // Modal 60€
  assert.equal(
    tr('El módulo "Simulador de Fletes" requiere un plan superior.', 'fr'),
    'Le module "Simulador de Fletes" nécessite un forfait supérieur.'
  );
  assert.equal(tr('FUNCIÓN NO INCLUIDA', 'fr'), 'FONCTION NON INCLUSE');
  assert.equal(tr('Publicación de cargas a armadores', 'fr'), 'Publication des cargaisons aux armateurs');
  assert.equal(tr('Recepción de ofertas de flete', 'fr'), 'Réception des offres de fret');
  assert.equal(tr('Bóveda KYC y sello en DataBridge', 'fr'), 'Coffre-fort KYC et sceau DataBridge');
  assert.equal(tr('Calculadora de viajes / TCE', 'fr'), 'Calculateur de voyages / TCE');
  assert.equal(tr('DataBridge Hub y LandCharter', 'fr'), 'DataBridge Hub et LandCharter');
  assert.equal(tr('Mejorar mi plan', 'fr'), 'Mettre à niveau mon forfait');
});

// ---------------------------------------------------------------------------
// 8. Dynamic Patterns Coverage: DSS, 360° Diagnostics, Hija 16 & Risk Matrix
// ---------------------------------------------------------------------------
test('8. Dynamic Patterns - DSS, 360° Diagnostics, Ficha Hija 16, and Risk Matrix', () => {
  // 360° Diagnostics with captured fragments (anti-spanglish)
  assert.equal(
    tr('EFICIENCIA CRÍTICA: Ritmo insuficiente en muelle', 'fr'),
    'EFFICIENCE CRITIQUE : Cadence insuffisante à quai'
  );
  assert.equal(
    tr('EFICIENCIA CRÍTICA: Calado crítico en bajamar', 'fr'),
    "EFFICIENCE CRITIQUE : Tirant d'eau critique à marée basse"
  );
  assert.equal(
    tr('EFICIENCIA CRÍTICA: Pérdida de 2 días por fallo de grúa', 'fr'),
    "EFFICIENCE CRITIQUE : Perte de 2 jours en raison d'une panne de grue"
  );

  // Astillero / Restricciones
  assert.equal(
    tr('Astillero/Restricciones: Calado máximo 12.5 metros con grúas requeridas en bajamar', 'fr'),
    "Chantier/Restrictions : Tirant d'eau maximal 12.5 mètres avec grues du navire requises à marée basse"
  );
  assert.equal(
    tr('Astillero/Restricciones: Sin grúas disponibles en muelle', 'fr'),
    'Chantier/Restrictions : Sans grues disponibles à quai'
  );

  // Demurrage warnings
  assert.equal(
    tr('AVISO: Riesgo de Demurrage: Ritmo de descarga lento', 'fr'),
    'AVIS : Risque de Surestaries : Cadence de déchargement lente'
  );

  // Market position & spreads
  assert.equal(
    tr('Posición actual frente al coste de mercado: Por debajo de la media de mercado', 'fr'),
    'Position actuelle face au coût du marché : En dessous de la moyenne du marché'
  );
  assert.equal(
    tr('Brecha: Por debajo del mercado', 'fr'),
    'Écart : En dessous du marché'
  );

  // Bunker recorded & friction limits
  assert.equal(
    tr('Bunker Registrado: Estimación de mercado', 'fr'),
    'Bunker Enregistré : Estimation du marché'
  );
  assert.equal(
    tr('Límite de Fricción: Ofertas por debajo de $18.50 / MT tienen alto riesgo de rechazo.', 'fr'),
    'Limite de Friction : Les offres en dessous de $18.50 / MT présentent un risque élevé de rejet.'
  );

  // Algorithmic reference
  assert.equal(
    tr('Basado en estimación algorítmica (ref: pendiente)', 'fr'),
    'Basé sur estimation algorithmique (réf : en attente)'
  );

  // Ficha Hija 16 buffers
  assert.equal(
    tr('Buffer operativo: 1.5 días (Sin navegación nocturna)', 'fr'),
    'Marge opérationnelle : 1.5 jours (Sans navigation nocturne)'
  );
  assert.equal(
    tr('Buffer operativo: 2.0 días (Ventana de marea)', 'fr'),
    'Marge opérationnelle : 2.0 jours (Fenêtre de marée)'
  );
  assert.equal(
    tr('Buffer aplicado (base y estrés): 3.5 días', 'fr'),
    'Marge appliquée (base & stress) : 3.5 jours'
  );
});

// ---------------------------------------------------------------------------
// 9. High Port Exposure: Specific -> Generic Ordering
// ---------------------------------------------------------------------------
test('9. Dynamic Patterns - Port Exposure respects specific -> generic order', () => {
  // Specific pattern
  const specificInput = 'Atención: Exposición portuaria elevada (65%). El buque pasa más tiempo en puerto que navegando, aumentando costes operativos y riesgo de congestión.';
  const specificResult = tr(specificInput, 'fr');
  assert.equal(
    specificResult,
    "Attention : Exposition portuaire élevée (65%). Le navire passe plus de temps au port qu'en navigation, augmentant les coûts d'exploitation (OPEX) et le risque de congestion."
  );

  // Generic pattern
  const genericInput = 'Atención: Exposición portuaria elevada (3.5 días). Espera estimada de atraque crítica.';
  const genericResult = tr(genericInput, 'fr');
  assert.equal(
    genericResult,
    'Attention : Exposition portuaire élevée (3.5 días). Espera estimada de atraque crítica.'
  );
});

// ---------------------------------------------------------------------------
// 10. Cost Warning: High Bunker Weight & Clause Generator Fixture Recap
// ---------------------------------------------------------------------------
test('10. Dynamic Patterns - High bunker weight warning & composite Clause Generator paragraph', () => {
  // High bunker weight cost warning
  const bunkerWarningInput = 'Consumo de combustible supera el 25% del total de gastos (28%). Puedes continuar y generar el informe.';
  const bunkerWarningResult = tr(bunkerWarningInput, 'fr');
  assert.equal(
    bunkerWarningResult,
    'La consommation de combustible dépasse 25% du total des dépenses (28%). Vous pouvez continuer et générer le rapport.'
  );

  // Composite Clause Generator paragraph
  const clauseGenInput = [
    'Escenario preventivo para Port de Marseille: reservar +2.0 días por demora portuaria y +8.5% de bunker. Sugerencia: incorporar BAF y definir WWD/WIPON-WIBON antes de cerrar el Fixture Recap.',
    'Riesgo climático detectado en Golfo de León, con oleaje previsto de hasta 4.2 m. Sugerencia: añadir cláusula WWD (Weather Working Days) estricta, protección WIPON/WIBON y BAF para absorber la variación del bunker.',
    'Restricciones H16: sin navegación nocturna. Prever pérdida de turno de practicaje y NOR WIBON/WIPON.',
    'buffer operativo de +2.0 días incluido en el escenario base y de estrés.',
    'ventana de marea obligatoria. Incluir "time lost waiting for tide to count as laytime" (o excluirlo si el riesgo es del armador).',
    'agua de densidad 1.012 t/m³ — declarar calado de llegada corregido por FWA.'
  ].join(' ');

  const clauseGenResult = tr(clauseGenInput, 'fr');

  assert.ok(clauseGenResult.includes('Scénario préventif pour Port de Marseille'));
  assert.ok(clauseGenResult.includes('soutes (bunker)'));
  assert.ok(clauseGenResult.includes('Risque climatique détecté à Golfo de León'));
  assert.ok(clauseGenResult.includes('Restrictions H16 :'));
  assert.ok(clauseGenResult.includes('pas de navigation nocturne'));
  assert.ok(clauseGenResult.includes('marge opérationnelle de +2.0 jours incluse'));
  assert.ok(clauseGenResult.includes('fenêtre de marée obligatoire'));
  assert.ok(clauseGenResult.includes("eau de densité 1.012 t/m³ — déclarer le tirant d'eau d'arrivée corrigé du FWA"));
});

// ---------------------------------------------------------------------------
// 11. Zero Regression: Pure Spanish & English Modes Intact
// ---------------------------------------------------------------------------
test('11. Zero regression: mode es returns original text intact, mode en passes 100%', () => {
  const samples = [
    'Portal del Armador',
    'Portal del Cargador',
    'EFICIENCIA CRÍTICA: Ritmo insuficiente en muelle',
    'Astillero/Restricciones: Calado máximo 12.5 metros',
    'Restricciones H16:',
    'Consumo de combustible supera el 25% del total de gastos (28%). Puedes continuar y generar el informe.',
    'Atención: Exposición portuaria elevada (65%). El buque pasa más tiempo en puerto que navegando, aumentando costes operativos y riesgo de congestión.',
    'ejemplo@empresa.com',
    'Tu contraseña de acceso'
  ];

  // Spanish mode: strictly returns input verbatim
  for (const s of samples) {
    assert.equal(tr(s, 'es'), s, `Mode 'es' must return exact original string for: ${s}`);
  }

  // English mode: verifies established translations
  assert.equal(tr('Portal del Armador', 'en'), 'Shipowner Portal');
  assert.equal(tr('Portal del Cargador', 'en'), 'Charterer Portal');
  assert.equal(tr('EFICIENCIA CRÍTICA: Ritmo insuficiente en muelle', 'en'), 'CRITICAL EFFICIENCY: Insufficient rate at berth');
  assert.equal(tr('Restricciones H16:', 'en'), 'H16 Restrictions:');
  assert.equal(
    tr('Consumo de combustible supera el 25% del total de gastos (28%). Puedes continuar y generar el informe.', 'en'),
    'Fuel consumption exceeds 25% of total expenses (28%). You may proceed and generate the report.'
  );
});

// ---------------------------------------------------------------------------
// 12. Automated Code Quality & False Friends Guard
// ---------------------------------------------------------------------------
test('12. Automated code guard: zero tr() calls, zero broken backticks, zero English residues in DYNAMIC_FR_PATTERNS, and zero forbidden false friends across all French i18n files', () => {
  const filesToCheck = [
    path.join(REPO_ROOT, 'src/i18n/frRuntimeData.mjs'),
    path.join(REPO_ROOT, 'src/i18n/frDict.mjs'),
    path.join(REPO_ROOT, 'public/js_translations/fr.js')
  ];

  const forbiddenFalseFriends = [
    'luminaire', 'débardeur', 'défaite', "boucle d'oreille",
    'téléchargement', 'téléchargeur', 'météo à port', 'agents du destin',
    'bateau haut', 'cher opex', 'demandes de mères', '(C/P) (C/P)',
    'traumatisme', 'mst', 'std', 'scrubber active', 'without scrubber',
    'traffic in area', 'technical justification', 'validation pending',
    'cuillère', 'bonne affaire', 'panne de réservoir', 'panne de carburant',
    'voiture', 'postuler', "filtres d'audit flottants", 'densité du tableau de bord',
    'jours de repos', 'capacité de saisie', 'entrées et sorties gratuites',
    'pont de données', 'gestionnaire de fichiers', "attendre l'ancrage",
    "temps d'attente de l'ancre", "temps d'attente d'ancrage", 'rangement (h18)'
  ];

  for (const filePath of filesToCheck) {
    assert.ok(existsSync(filePath), `File must exist: ${filePath}`);
    const fileContent = readFileSync(filePath, 'utf8');

    // Ignore source Spanish dictionary keys when scanning for French translation false friends
    const translationTargets = fileContent.replace(/"(?:\\.|[^"\\])*"\s*:/g, '');

    for (const forbidden of forbiddenFalseFriends) {
      const escaped = forbidden.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
      const matches = translationTargets.match(new RegExp('\\b' + escaped + '\\b', 'gi')) || [];
      assert.equal(
        matches.length,
        0,
        `Detected forbidden false friend or English residue "${forbidden}" (${matches.length} occurrences) in ${path.basename(filePath)}`
      );
    }
  }

  const frRuntimeContent = readFileSync(path.join(REPO_ROOT, 'src/i18n/frRuntimeData.mjs'), 'utf8');

  // A. Zero tr() calls inside frRuntimeData.mjs
  const trMatches = frRuntimeContent.match(/\btr\s*\(/g) || [];
  assert.equal(trMatches.length, 0, `frRuntimeData.mjs must not call tr(), found: ${trMatches.length}`);

  // B. Zero broken backticks inside string literals
  const brokenBacktickMatches = frRuntimeContent.match(/["']`|`["']/g) || [];
  assert.equal(brokenBacktickMatches.length, 0, `frRuntimeData.mjs must not contain broken backticks inside quotes: ${brokenBacktickMatches.join(', ')}`);

  // C. Zero English residue in DYNAMIC_FR_PATTERNS
  const startMarker = 'export const DYNAMIC_FR_PATTERNS = [';
  const endMarker = 'export default {';
  const patternsBlock = frRuntimeContent.slice(
    frRuntimeContent.indexOf(startMarker),
    frRuntimeContent.indexOf(endMarker)
  );

  const englishResidues = [
    'evaluated for', 'Selected Categories', 'Last updated', 'In Transit',
    'Port Days', 'Minimum Safety Freight', 'Current freight', 'Moderate buffer',
    'High Delay', 'Profitability approved', 'Daily Net Profit', 'Total Contract Margin',
    'Achieved TCE', 'Edit Mod', 'Simulate Mod', 'Adjust Mod', 'Confirm ETA',
    'Manage Fixture', 'Available Cargoes', 'compatible vessels', 'offers received',
    'Total Weight', 'DAYS SAVED', 'port days', 'Technical Justification',
    'Traffic in area', 'Without scrubber', 'Scrubber active'
  ];

  for (const eng of englishResidues) {
    const escaped = eng.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
    const matches = patternsBlock.match(new RegExp('\\b' + escaped + '\\b', 'gi')) || [];
    assert.equal(
      matches.length,
      0,
      `Detected English residue "${eng}" (${matches.length} occurrences) in DYNAMIC_FR_PATTERNS`
    );
  }
});

// ---------------------------------------------------------------------------
// 13. Performance Benchmark: 2,000 mixed strings translated in < 250 ms
// ---------------------------------------------------------------------------
test('13. Performance benchmark: translating 2,000 mixed strings in fr mode finishes in < 250 ms', () => {
  const sampleKeys = Object.keys(FR_DICT).slice(0, 500);
  const sampleSupp = Object.keys(SUPPLEMENTAL_FR_DICT).slice(0, 500);
  const numbersAndCurrencies = [
    '$14,250', '0.0 MT', '2026-12-29', '12.5m', '+5.2%', '12/24', '14,200 USD/d', '—',
    '32,000 DWT', '150 NM', '3.5 días', '28,000 MT', '11.2m', '48 h', '25%'
  ];
  const dynamicSamples = [
    'EFICIENCIA CRÍTICA: Ritmo insuficiente en muelle',
    'Calado buque: 11.5m (FWA, densidad 1.015 t/m3)',
    'Astillero/Restricciones: Calado máximo 12.5 metros',
    'Restricciones H16: sin navegación nocturna.',
    'Consumo de combustible supera el 25% del total de gastos (28%). Puedes continuar y generar el informe.',
    'Atención: Exposición portuaria elevada (65%). El buque pasa más tiempo en puerto que navegando, aumentando costes operativos y riesgo de congestión.',
    '4 de 6 milestones completed',
    'Cargados (8)',
    'En lastre (4)',
    'Plan Publicación de Cargas'
  ];

  // Construct 2,000 mixed strings
  const testSet = [];
  for (let i = 0; i < 2000; i++) {
    const mod = i % 4;
    if (mod === 0) {
      testSet.push(sampleKeys[i % sampleKeys.length]);
    } else if (mod === 1) {
      testSet.push(sampleSupp[i % sampleSupp.length]);
    } else if (mod === 2) {
      testSet.push(numbersAndCurrencies[i % numbersAndCurrencies.length]);
    } else {
      testSet.push(dynamicSamples[i % dynamicSamples.length]);
    }
  }

  assert.equal(testSet.length, 2000);

  const start = performance.now();
  for (let i = 0; i < testSet.length; i++) {
    tr(testSet[i], 'fr');
  }
  const duration = performance.now() - start;

  assert.ok(
    duration < 250,
    `Expected translation of 2,000 strings to take less than 250 ms, but took ${duration.toFixed(2)} ms`
  );
});

// ---------------------------------------------------------------------------
// 14. Bloque 1A: Surgical FR Parity for Header, Sidebar, Map, and Assistants
// ---------------------------------------------------------------------------
test('14. Bloque 1A: Header, Sidebar, Map, Cerebro.ia and MADRE French translations verify accurately', () => {
  // 1. Sidebar Core Modules
  assert.equal(FR_DICT['Calculadora'], 'Calculateur');
  assert.equal(FR_DICT['Calculator'], 'Calculateur');
  assert.equal(FR_DICT['Dossiers'], 'Dossiers');
  assert.equal(FR_DICT['Expedientes'], 'Dossiers');
  assert.equal(FR_DICT['Auditoría'], 'Audit');
  assert.equal(FR_DICT['Audit'], 'Audit');
  assert.equal(FR_DICT['Informe Master'], 'Rapport Master');
  assert.equal(FR_DICT['Master Report'], 'Rapport Master');
  assert.equal(tr('Estiba (H18)', 'fr'), 'Arrimage (H18)');

  // 2. Cerebro.ia chat placeholder
  assert.equal(FR_DICT['Analizando con Data Bridge. Describe la carga...'], 'Analyse avec DataBridge. Décrivez la cargaison...');

  // 3. Predictive Congestion Shield & Map
  assert.equal(
    tr('Análisis operacional de demoras y riesgo de demurrage en fondeadero y muelles.', 'fr'),
    'Analyse opérationnelle des retards et du risque de surestaries en rade et à quai.'
  );
  assert.equal(tr('Congestionado', 'fr'), 'Congestionné');
  assert.equal(tr('Demora Moderada', 'fr'), 'Retard Modéré');
  assert.equal(tr('Demora Significativa', 'fr'), 'Retard Significatif');
  assert.equal(tr('Demora Total Proyectada:', 'fr'), 'Retard Total Projeté :');
  assert.equal(tr('Espera estimada: 1.8 d', 'fr'), 'Attente estimée : 1.8 j');
  assert.equal(tr('Estado operativo: Demora Significativa', 'fr'), 'Statut opérationnel : Retard Significatif');
  assert.equal(tr('Estado operativo: Demora Moderada', 'fr'), 'Statut opérationnel : Retard Modéré');
  assert.equal(tr('Riesgo Demurrage: $27,000', 'fr'), 'Risque de Surestaries : $27,000');
  assert.equal(tr('Tráfico en zona: 8 buques', 'fr'), 'Trafic dans la zone : 8 navires');
  assert.equal(tr('Tráfico en zona: 1 buque', 'fr'), 'Trafic dans la zone : 1 navire');
  assert.equal(tr('2.3 días', 'fr'), '2.3 jours');

  // 4. POL/POD Weather Cards
  assert.equal(tr('PREVISIÓN A CORTO PLAZO', 'fr'), 'PRÉVISIONS À COURT TERME');
  assert.equal(tr('Previsión a corto plazo', 'fr'), 'Prévisions à court terme');
  assert.equal(tr('Laycan en 5 d', 'fr'), 'Laycan dans 5 j');
  assert.equal(tr('Temperatura', 'fr'), 'Température');
  assert.equal(tr('TEMPERATURA', 'fr'), 'TEMPÉRATURE');
  assert.equal(tr('Viento', 'fr'), 'Vent');
  assert.equal(tr('VIENTO', 'fr'), 'VENT');
  assert.equal(tr('Estado operativo', 'fr'), 'Statut opérationnel');
  assert.equal(tr('ESTADO OPERATIVO', 'fr'), 'STATUT OPÉRATIONNEL');
  assert.equal(tr('Ventana estable', 'fr'), 'Fenêtre stable');
  assert.equal(tr('Brisa moderada', 'fr'), 'Brise modérée');
  assert.equal(
    tr('Simulación operativa · no sustituye parte meteorológico', 'fr'),
    'Simulation opérationnelle · ne remplace pas le bulletin météo'
  );

  // 5. Header Fixture status
  assert.equal(tr('Draft / Pending', 'fr'), 'Brouillon / En attente');
});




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
    "temps d'attente de l'ancre", "temps d'attente d'ancrage", 'rangement (h18)',
    'tapez :', 'hors rythme', 'poutre (m', 'zone non sèche',
    'historique de chargement', "risque d'impact", 'navigation de consommation',
    'consommation auxiliaire (financement)', 'prix du routeur', 'coût minimum plus fret',
    'des tonnes de marchandises',
    // Bloque 2 forbidden false friends
    'longtemps', '3d gratuit', 'plan de frais d\'exportation',
    'remplissage automatique des politiques', 'avion d\'arrimage naval',
    'pod de repos', 'mère audit', 'cher ia', 'tirant d\'eau copié', 'attente au mouillage'
  ];

  for (const filePath of filesToCheck) {
    assert.ok(existsSync(filePath), `File must exist: ${filePath}`);
    const fileContent = readFileSync(filePath, 'utf8');

    // Ignore source Spanish dictionary keys when scanning for French translation false friends
    const translationTargets = fileContent.replace(/"(?:\\.|[^"\\])*"\s*:/g, '');

    for (const forbidden of forbiddenFalseFriends) {
      const escaped = forbidden.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
      const prefix = /^\w/.test(forbidden) ? '\\b' : '';
      const suffix = /\w$/.test(forbidden) ? '\\b' : '';
      const matches = translationTargets.match(new RegExp(prefix + escaped + suffix, 'gi')) || [];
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

// ---------------------------------------------------------------------------
// 15. Bloque 1B: French Calculator Executive View, Sections 2, 3, 4, 6 and 7, and dynamic patterns
// ---------------------------------------------------------------------------
test('15. Bloque 1B: French Calculator Executive View, Sections 2, 3, 4, 6 and 7, and dynamic patterns', () => {
  // Vista Ejecutiva
  assert.equal(tr('Tipo:', 'fr'), 'Type :');
  assert.equal(tr('Ritmo Desc.:', 'fr'), 'Cad. Déch. :');
  assert.equal(tr('Ritmo Carga:', 'fr'), 'Cad. Charg. :');
  assert.equal(tr('Flete de Compra (Sub-let)', 'fr'), "Fret d'Achat (Sub-let)");
  assert.equal(tr('Riesgo Demoras', 'fr'), 'Risque de Surestaries');

  // Sección 2
  assert.equal(tr('Guardar / Save', 'fr'), 'Enregistrer');
  assert.equal(tr('Datos recuperados de Data Bridge', 'fr'), 'Données récupérées depuis DataBridge');
  assert.equal(tr('BANDERA:', 'fr'), 'PAVILLON :');
  assert.equal(tr('BEAM (m):', 'fr'), 'LARGEUR (m) :');
  assert.equal(tr('Consumo Lastre (MT/d)', 'fr'), 'Consommation sur lest (MT/j)');
  assert.equal(tr('Carga Unitizada / Envasada', 'fr'), 'Cargaison unitisée / emballée');
  assert.equal(tr('Paletizado - Grúa Barco', 'fr'), 'Palettisé - Grues du navire');
  assert.equal(tr('Paletizado - Grúa Portuaria', 'fr'), 'Palettisé - Grue portuaire');
  assert.equal(tr('Carga Bruta por Izada (MT)', 'fr'), 'Charge brute par levage (MT)');
  assert.equal(tr('CARGA BRUTA POR IZADA (MT)', 'fr'), 'Charge brute par levage (MT)');
  assert.equal(tr('Tara Accesorio (MT)', 'fr'), "Tare de l'accessoire (MT)");
  assert.equal(tr('Manual', 'fr'), 'Manuel');
  assert.equal(tr('Nº Grúas POL', 'fr'), 'Nb de Grues POL');
  assert.equal(tr('Nº Grúas POD', 'fr'), 'Nb de Grues POD');
  assert.equal(tr('Big Bags (Minerales/Cemento)', 'fr'), 'Big Bags (Minéraux/Ciment)');
  assert.equal(tr('Cemento, yeso, cal y clínker', 'fr'), 'Ciment, gypse, chaux et clinker');
  assert.equal(tr('10 · Cemento, yeso, cal y clínker (25)', 'fr'), '10 · Ciment, gypse, chaux et clinker (25)');

  // Sección 3
  assert.equal(tr('Consumo Fondeo (t/d)', 'fr'), 'Consommation en rade (t/j)');
  assert.equal(tr('ZONA NO-SECA (FUERA ECA)', 'fr'), 'ZONE HORS SECA (HORS ECA)');
  assert.equal(tr('ZONA NO-SECA (FUERA SECA)', 'fr'), 'ZONE HORS SECA');
  assert.equal(tr('ej. Panama, Spain, Germany', 'fr'), 'ex. Panama, Espagne, Allemagne');

  // Sección 4
  assert.equal(tr('ETA Base Radar / ETA Radar (YYYY-MM-DD)', 'fr'), 'ETA de Base Radar (AAAA-MM-JJ)');
  assert.equal(tr('Delta Histórico / Delta Historico (Días / Days)', 'fr'), 'Delta Historique (Jours)');
  assert.equal(tr('BLOQUEADO: SINCRONIZADO CON LAYCAN', 'fr'), 'VERROUILLÉ : SYNCHRONISÉ AVEC LAYCAN');
  assert.equal(tr('SOF real', 'fr'), 'SOF Réel');
  assert.equal(tr('Cargar Histórico', 'fr'), "Charger l'Historique");
  assert.equal(tr('Impacto Riesgo', 'fr'), 'Impact du Risque');
  assert.equal(tr('Ajuste POL', 'fr'), 'Ajustement POL');
  assert.equal(tr('Duración Final / Adjusted Duration:', 'fr'), 'Durée finale ajustée :');
  assert.equal(
    tr('Selecciona POL/POD y pulsa Cargar desde Histórico para aplicar promedios internos.', 'fr'),
    "Sélectionnez POL/POD et cliquez sur Charger l'Historique pour appliquer les moyennes internes."
  );

  // Sección 6
  assert.equal(
    tr('Incluir Ficha País (Sanciones, JWC y Riesgo de Pago POL/POD)', 'fr'),
    'Inclure la Fiche Pays (Sanctions, JWC et Risque de Paiement POL/POD)'
  );
  assert.equal(tr('Días Lastre (Ballast):', 'fr'), 'Jours sur lest (Ballast) :');
  assert.equal(tr('Días en Puerto (Port):', 'fr'), 'Jours au Port :');
  assert.equal(tr('Margen Clima (Margin):', 'fr'), 'Marge climatique :');
  assert.equal(tr('Consumo Navegación', 'fr'), 'Consommation en navigation');
  assert.equal(tr('Consumo Fondeo', 'fr'), 'Consommation en rade');
  assert.equal(tr('Consumo Auxiliar (Fondeo)', 'fr'), 'Consommation Auxiliaire (En rade)');
  assert.equal(tr('CBAM Estimado (Importador):', 'fr'), 'CBAM Estimé (Importateur) :');
  assert.equal(tr('Canal / Peaje:', 'fr'), 'Canal / Péage :');
  assert.equal(tr('Coste Base · Break-Even', 'fr'), 'Coût de Base · Break-Even');

  // Sección 7
  assert.equal(tr('Market Intel · Dry Bulk', 'fr'), 'Market Intel · Vrac Sec');
  assert.equal(
    tr('Snapshot Data Bridge sincronizado para BDI, TCE Spot y búnkers.', 'fr'),
    'Instantané DataBridge synchronisé pour BDI, TCE Spot et soutes.'
  );
  assert.equal(tr('/día', 'fr'), '/j');
  assert.equal(tr('/ día', 'fr'), '/j');
  assert.equal(tr('pts', 'fr'), 'pts');
  assert.equal(tr('Router de Pricing por DWT', 'fr'), 'Routage Tarifaire par DWT');
  assert.equal(tr('ROUTER DE PRECIOS POR DWT', 'fr'), 'Routage Tarifaire par DWT');
  assert.equal(tr('FLETE MÍNIMO COST-PLUS', 'fr'), 'FRET MINIMUM COST-PLUS');
  assert.equal(tr('Toneladas carga', 'fr'), 'Tonnage de cargaison (MT)');
  assert.equal(tr('OPEX diario', 'fr'), 'OPEX Journalier');
  assert.equal(
    tr('Incluye ETS, CAPEX, ajustes operativos. Misma base usada por Negociación.', 'fr'),
    'Inclut ETS, CAPEX et ajustements opérationnels. Même base utilisée en Négociation.'
  );
  assert.equal(tr('PRECIO CARBONO UE (€/T)', 'fr'), 'Prix du Carbone UE (€/t)');
  assert.equal(tr('Precio Carbono UE (€/t)', 'fr'), 'Prix du Carbone UE (€/t)');

  // Dynamic patterns
  assert.equal(tr('+$1,500 / día', 'fr'), '+$1,500 / jour');
  assert.equal(tr('$28.50/TM', 'fr'), '$28.50/MT');
  assert.equal(tr('Clasificado como: Handysize', 'fr'), 'Classifié comme : Handysize');
  assert.equal(
    tr('Ref. Grúas (Big Bags/Pallets): 1,000 - 3,500 TM/D', 'fr'),
    'Réf. Grues (Big Bags/Palettes) : 1,000 - 3,500 MT/J'
  );
  assert.equal(
    tr('Mercancía regulada por CBAM · Sector: Cemento', 'fr'),
    'Marchandise réglementée par le CBAM · Secteur : Ciment'
  );
  assert.equal(
    tr('Última sincronización: 29/12/2026 17:00 · más de 48 h', 'fr'),
    'Dernière synchronisation : 29/12/2026 17:00 · plus de 48 h'
  );
  assert.equal(
    tr('Datos registrados: 29/12/2026 (Data Bridge)', 'fr'),
    'Données enregistrées : 29/12/2026 (DataBridge)'
  );
  assert.equal(
    tr('Consumo Neto (incluye 5% de margen por mal tiempo): 5.78 T/D', 'fr'),
    'Consommation nette (inclut 5% de marge pour intempéries) : 5,78 T/J'
  );
  assert.equal(
    tr('Consumo Neto (incluye 5% de margen por mal tiempo): 6.45 T/D', 'fr'),
    'Consommation nette (inclut 5% de marge pour intempéries) : 6.45 T/J'
  );
  assert.equal(tr('Cálculo físico 28000 DWT', 'fr'), 'Calcul physique 28000 DWT');
  assert.equal(tr('ZONA NO SECA (FUERA ECA)', 'fr'), 'ZONE HORS SECA (HORS ECA)');
  assert.equal(
    tr('AVISO: Riesgo de Demurrage (2.50 d > 1.20 d libres)', 'fr'),
    'AVIS : Risque de Surestaries (2.50 j > 1.20 j libres)'
  );
  assert.equal(tr('$0 (0.0 d · Ninguno)', 'fr'), '$0 (0.0 j · Aucun)');
  assert.equal(
    tr('FIO: coste $0 para el armador; carga, descarga y estiba corresponden al fletador. Simulación: 24.0 h ordinarias + 0.0 h Overtime; incremento PDA $0.', 'fr'),
    "FIO : coût 0 $ pour l'armateur ; chargement, déchargement et arrimage sont à la charge de l'affréteur. Simulation : 24.0 h ordinaires + 0.0 h Overtime ; supplément PDA $0."
  );
  assert.equal(
    tr('PRECIO SUPERIOR A MERCADO (Dif: $3.50)', 'fr'),
    'PRIX SUPÉRIEUR AU MARCHÉ (DIF : $3.50)'
  );
  assert.equal(tr('AUTOMÁTICO - 29/12/2026', 'fr'), 'AUTOMATIQUE - 29/12/2026');
  assert.equal(
    tr('Margen Máximo Posible: $4.50/TM · Margen fletador ajustado: 12.50%', 'fr'),
    'Marge Maximale Possible : $4.50/MT · Marge affréteur ajustée : 12.50 %'
  );
  assert.equal(
    tr('Clase detectada: Handysize (28,000 DWT).', 'fr'),
    'Classe détectée : Handysize (28,000 DWT).'
  );
  assert.equal(
    tr('✅ Clase detectada: Handysize | Modo: TCE Inverso', 'fr'),
    '✅ Classe détectée : Handysize | Mode : TCE Inverso'
  );
  assert.equal(
    tr('EFICIENCIA IMPLÍCITA derivada: 85 % = 1,200 TM/día ÷ (1.5 MT × 30 ciclos/h × 24 h × 2 grúa(s))', 'fr'),
    'EFFICIENCE IMPLICITE dérivée : 85 % = 1,200 MT/j ÷ (1.5 MT × 30 cycles/h × 24 h × 2 grue(s))'
  );
  assert.equal(
    tr('⚠️ El ritmo manual supera la capacidad física máxima (1,500 TM/día): eficiencia acotada al 100%.', 'fr'),
    '⚠️ La cadence manuelle dépasse la capacité physique maximale (1,500 MT/j) : efficience plafonnée à 100 %.'
  );
});

// ---------------------------------------------------------------------------
// 16. Bloque 2: Tracking, Densidad AIS, Editor GENCON, Estiba H18 (2D + 3D) and Bloque 1B Residuals
// ---------------------------------------------------------------------------
test('16. Bloque 2: Tracking, Densidad AIS, Editor GENCON, Estiba H18 (2D + 3D) and Bloque 1B Residuals', () => {
  // --- A. Flecos residuales del Bloque 1B y limpieza de diccionario ---
  assert.equal(tr('¡Borrador copiado al portapapeles!', 'fr'), 'Brouillon copié dans le presse-papiers !');
  assert.equal(tr('Laytime POD', 'fr'), 'Staries POD');
  assert.equal(tr('Auditoría MADRE', 'fr'), 'Audit MADRE');
  assert.equal(tr('🛡️ Solicitudes de Carga & Vetting MADRE', 'fr'), '🛡️ Demandes de cargaison & Vetting MADRE');
  assert.equal(tr('Solicitudes de Carga & Vetting MADRE', 'fr'), 'Demandes de cargaison & Vetting MADRE');
  assert.equal(
    tr('Solo 2 de 5 muelles admiten el calado del buque; el riesgo de espera en fondeo escala a ALTO.', 'fr'),
    "Seuls 2 des 5 postes à quai admettent le tirant d'eau du navire ; le risque d'attente en rade passe à ÉLEVÉ."
  );
  assert.equal(
    tr('SEACHARTER CORE PRO — PLANO NAVAL DE ESTIBA H18 (GRANEL SÓLIDO)', 'fr'),
    "SEACHARTER CORE PRO — PLAN D'ARRIMAGE NAVAL H18 (VRAC SOLIDE)"
  );

  // --- B. Tracking ---
  assert.equal(tr('AUDITORIA PRE-FIXTURE', 'fr'), 'AUDIT PRÉ-FIXTURE');
  assert.equal(tr('AUDITORÍA PRE-FIXTURE', 'fr'), 'AUDIT PRÉ-FIXTURE');
  assert.equal(tr('REFERENCIA CONTRACTUAL PREMIUM', 'fr'), 'RÉFÉRENCE CONTRACTUELLE PREMIUM');
  assert.equal(tr('BUQUE / IMO / MMSI BÁSICO', 'fr'), 'NAVIRE / IMO / MMSI DE BASE');
  assert.equal(tr('Port previo (Lastre)', 'fr'), 'Port précédent (Lest)');
  assert.equal(tr('Puerto previo (Lastre)', 'fr'), 'Port précédent (Lest)');
  assert.equal(tr('Puerto previo BALLAST', 'fr'), 'Port précédent (Lest)');
  assert.equal(tr('CALCULAR LASTRE REAL', 'fr'), 'CALCULER LE LEST RÉEL');
  assert.equal(tr('MODO OPERATIVO', 'fr'), 'MODE OPÉRATIONNEL');
  assert.equal(tr('DISTANCIA ESTIMADA', 'fr'), 'DISTANCE ESTIMÉE');
  assert.equal(tr('BUQUE', 'fr'), 'NAVIRE');
  assert.equal(tr('VELOCIDAD AIS', 'fr'), 'VITESSE AIS');
  assert.equal(tr('DraftVoyage sin referencia', 'fr'), 'DraftVoyage sans référence');
  assert.equal(tr('Auditoría de lastre previa al fixture', 'fr'), 'Audit de lest pré-fixture');
  assert.equal(
    tr('Vincula un contrato para activar alertas operativas.', 'fr'),
    'Liez un contrat pour activer les alertes opérationnelles.'
  );
  assert.equal(
    tr('DraftVoyage cargado, introduce el IMO para auditar el lastre real.', 'fr'),
    "DraftVoyage chargé, saisissez l'IMO pour auditer le lest réel."
  );
  assert.equal(
    tr('DraftVoyage cargado. Introduce el IMO para auditar el lastre real.', 'fr'),
    "DraftVoyage chargé, saisissez l'IMO pour auditer le lest réel."
  );

  // --- C. Densidad AIS ---
  assert.equal(tr('Mercado Tenso (Poca Oferta)', 'fr'), 'Marché Tendu (Offre Limitée)');
  assert.equal(tr('REQUERIDO', 'fr'), 'REQUIS');
  assert.equal(tr('GT pendiente de auditoría', 'fr'), "GT en attente d'audit");
  assert.equal(tr('En Puerto / Fondeado', 'fr'), 'Au Port / En rade');
  assert.equal(tr('BANDERA', 'fr'), 'PAVILLON');
  assert.equal(tr('Bandera', 'fr'), 'Pavillon');
  assert.equal(tr('AUDITAR', 'fr'), 'AUDITER');
  // Patrones dinámicos contadores
  assert.equal(tr('0 / 1000 créditos consumidos', 'fr'), '0 / 1000 crédits consommés');
  assert.equal(tr('5 créditos consumidos', 'fr'), '5 crédits consommés');
  assert.equal(
    tr('15 Buques Detectados (5 en radio local | 10 globales en tránsito)', 'fr'),
    '15 Navires Détectés (5 dans le rayon local | 10 mondiaux en transit)'
  );
  assert.equal(
    tr('5 en radio local | 10 globales en tránsito', 'fr'),
    '5 dans le rayon local | 10 mondiaux en transit'
  );
  assert.equal(tr('8 buques (120k MT)', 'fr'), '8 navires (120k MT)');
  assert.equal(tr('1 buque', 'fr'), '1 navire');
  assert.equal(tr('Other (En puerto)', 'fr'), 'Autre (Au port)');

  // --- D. Editor GENCON ---
  assert.equal(
    tr('Sin registros · Configuración de Empresa', 'fr'),
    'Aucun enregistrement · Config. Entreprise'
  );
  assert.equal(
    tr('CONDICIONES PRINCIPALES DE LA PÓLIZA (MAIN TERMS)', 'fr'),
    'CONDITIONS PRINCIPALES DE LA CHARTE-PARTIE (MAIN TERMS)'
  );
  assert.equal(
    tr('⚡ Autocompletar Póliza con IA', 'fr'),
    '⚡ Auto-compléter la Charte-partie par IA'
  );
  assert.equal(
    tr('Autocompletar Póliza con IA', 'fr'),
    'Auto-compléter la Charte-partie par IA'
  );
  assert.equal(tr('Equipamiento técnico', 'fr'), 'Équipement technique');
  assert.equal(tr('Impacto Armador (Owner)', 'fr'), 'Impact Armateur (Owner)');
  assert.equal(tr('Riesgo Moderado / Equilibrado', 'fr'), 'Risque Modéré / Équilibré');
  assert.equal(
    tr('Póliza Blindada Algorítmicamente', 'fr'),
    'Charte-partie Blindée Algorithmiquement'
  );
  assert.equal(
    tr('✅ Póliza Blindada Algorítmicamente', 'fr'),
    '✅ Charte-partie Blindée Algorithmiquement'
  );
  assert.equal(tr('Término de Estiba', 'fr'), "Conditions d'arrimage");
  assert.equal(tr('Términos de Estiba', 'fr'), "Conditions d'arrimage");
  assert.equal(tr('Estiba', 'fr'), 'Arrimage');
  assert.equal(tr('Gatillos', 'fr'), 'Déclencheurs');
  assert.equal(tr('Pago', 'fr'), 'Paiement');
  assert.equal(tr('Criterio', 'fr'), 'Critère');
  assert.equal(tr('Estrategia justa:', 'fr'), 'Stratégie équitable :');
  assert.equal(tr('04 June 2026', 'fr'), '04 juin 2026');
  // Definiciones marítimas dinámicas
  assert.equal(
    tr('FIO (Free In and Out): Libre de gastos de carga/descarga para el armador. El fletador asume el costo en muelle.', 'fr'),
    "FIO (Free In and Out) : Libre de frais de chargement/déchargement pour l'armateur. L'affréteur assume les coûts à quai."
  );
  assert.equal(
    tr('FIOS (Free In, Out and Stowed): FIO más los costos de estiba (colocación segura) a cargo del fletador. Común en Bulk Carriers.', 'fr'),
    "FIOS (Free In, Out and Stowed) : FIO plus frais d'arrimage (saisie et calage) à la charge de l'affréteur. Courant pour les vraquiers (Bulk Carriers)."
  );
  assert.equal(
    tr('FHEX (Fridays and Holidays Excluded): Viernes y festivos excluidos (se aplica en puertos de países islámicos).', 'fr'),
    "FHEX (Fridays and Holidays Excluded) : Vendredis et jours fériés exclus (s'applique aux ports des pays musulmans)."
  );
  assert.equal(
    tr('SHEX (Sundays and Holidays Excluded): Domingos y festivos excluidos del cómputo del tiempo (no restan días permitidos al fletador).', 'fr'),
    "SHEX (Sundays and Holidays Excluded) : Dimanches et jours fériés exclus du décompte des staries (ne déduisent pas les jours alloués à l'affréteur)."
  );
  assert.equal(
    tr('WIPON (Whether In Port Or Not): Esté o no en el puerto. El tiempo cuenta aunque fondee fuera de los límites legales del puerto.', 'fr'),
    "WIPON (Whether In Port Or Not) : Qu'il soit ou non dans le port. Le temps compte même si le navire est au mouillage hors des limites légales du port."
  );

  // --- E. Estiba H18 (2D y Visor 3D) ---
  assert.equal(tr('Largo', 'fr'), 'Longueur');
  assert.equal(tr('Alto', 'fr'), 'Hauteur');
  assert.equal(tr('Exportar Plano de Carga', 'fr'), 'Exporter le Plan de Chargement');
  assert.equal(tr('Exportar Cargo Plan', 'fr'), 'Exporter le Plan de Chargement');
  assert.equal(tr('Perfil: Carga Unitizada / Breakbulk', 'fr'), 'Profil : Cargaison Unitisée / Breakbulk');
  assert.equal(
    tr('Riesgo Comercial de Falso Flete (Deadfreight)', 'fr'),
    'Risque Commercial de Faux-Fret (Deadfreight)'
  );
  // Aviso dinámico de deadfreight
  assert.equal(
    tr('La capacidad de estiba cargable (8,000 MT) queda 2,000 MT (20.0%) por debajo del objetivo contractual (10,000 MT).', 'fr'),
    "La capacité d'arrimage chargeable (8,000 MT) reste 2,000 MT (20.0%) en dessous de l'objectif contractuel (10,000 MT)."
  );
  // SVG Textos 2D
  assert.equal(
    tr('SEACHARTER CORE PRO · PLANO TENTATIVO DE ESTIBA & CARGO PLAN (H18)', 'fr'),
    "SEACHARTER CORE PRO · PLAN D'ARRIMAGE PROVISOIRE & CARGO PLAN (H18)"
  );
  assert.equal(
    tr('PLANO TENTATIVO DE ESTIBA & CARGO PLAN (H18)', 'fr'),
    "PLAN D'ARRIMAGE PROVISOIRE & CARGO PLAN (H18)"
  );
  assert.equal(
    tr('MÓDULO DE INGENIERÍA NAVAL · VERIFICACIÓN ESTRUCTURAL Y DISTRIBUCIÓN POR BODEGA', 'fr'),
    "MODULE D'INGÉNIERIE NAVALE · VÉRIFICATION STRUCTURELLE ET DISTRIBUTION PAR CALE"
  );
  assert.equal(tr('ORIENTACIÓN NAVAL ESTÁNDAR', 'fr'), 'ORIENTATION NAVALE STANDARD');
  assert.equal(
    tr('1. PERFIL LONGITUDINAL (ELEVACIÓN LATERAL)', 'fr'),
    '1. PROFIL LONGITUDINAL (ÉLÉVATION LATÉRALE)'
  );
  assert.equal(
    tr('2. PLANTA DE ESTIBA POR BODEGA (TOP VIEW / ARRANGEMENT)', 'fr'),
    "2. PLAN D'ARRIMAGE PAR CALE (VUE DE DESSUS / ARRANGEMENT)"
  );
  assert.equal(tr('BUQUE ACTIVO (SOLO LECTURA)', 'fr'), 'NAVIRE ACTIF (LECTURE SEULE)');
  assert.equal(tr('PARÁMETROS DEL BULTO Y ESTIBA', 'fr'), 'PARAMÈTRES DU COLIS ET ARRIMAGE');
  assert.equal(tr('FACTORES DE ESTIBA & BALANCE FINAL', 'fr'), "FACTEURS D'ARRIMAGE & BILAN FINAL");
  assert.equal(tr('Resistencia Tank Top:', 'fr'), 'Résistance Tank Top :');
  assert.equal(tr('Medidas:', 'fr'), 'Dimensions :');
  assert.equal(tr('Capas (Tiers):', 'fr'), 'Tiers (Couches) :');
  assert.equal(tr('Vol. unitario:', 'fr'), 'Vol. unitaire :');
  assert.equal(tr('Sup. apoyo:', 'fr'), "Surf. d'appui :");
  assert.equal(tr('Estiba Realista:', 'fr'), 'Arrimage Réaliste :');
  assert.equal(tr('Objetivo Comercial:', 'fr'), 'Objectif Commercial :');
  assert.equal(tr('Margen:', 'fr'), 'Marge :');
  assert.equal(tr('Total Teórico:', 'fr'), 'Total Théorique :');

  // Visor 3D
  assert.equal(tr('Bodega', 'fr'), 'Cale');
  assert.equal(tr('Bodegas', 'fr'), 'Cales');
  assert.equal(
    tr('Abrir Escotillas (Tiers & Casco Translúcido)', 'fr'),
    'Ouvrir les Écoutilles (Tiers & Coque Translucide)'
  );
  assert.equal(tr('3D Libre', 'fr'), '3D Libre');
  assert.equal(tr('Planta', 'fr'), 'Plan');
  assert.equal(tr('HUD TÉCNICO · ESTIBA 3D', 'fr'), 'HUD TECHNIQUE · ARRIMAGE 3D');
  assert.equal(tr('Estimado IA', 'fr'), 'Estimé IA');
  assert.equal(tr('Cotas y peso:', 'fr'), 'Dimensions et poids :');
  assert.equal(tr('Tiers (Capas):', 'fr'), 'Tiers (Couches) :');
  assert.equal(tr('Presión Tank Top:', 'fr'), 'Pression Tank Top :');
});





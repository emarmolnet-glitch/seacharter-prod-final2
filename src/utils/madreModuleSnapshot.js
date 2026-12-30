/**
 * madreModuleSnapshot.js - Registro Central de Snapshots Ligeros por Módulo para MADRE
 * 
 * Permite a MADRE (IA Operativa) acceder en caliente al contexto real de lo que el usuario
 * tiene en pantalla desde Tracking, Decisiones, Compatibilidad, Densidad y Estiba 3D
 * con payloads estrictamente ligeros (< 2 KB, arrays recortados a máx 5 elementos,
 * sin mallas ni vértices 3D crudos, sin datos zero-leak).
 */

const MAX_SNAPSHOT_BYTES = 2048;
const MAX_ARRAY_ITEMS = 5;
const MAX_STRING_LENGTH = 300;
const SNAPSHOT_MAX_AGE_MS = 5 * 60 * 1000; // 5 minutos

// Diccionario bidireccional de alias de módulos
export const MODULE_ALIASES = {
  tracking: ['tracking', 'cuartel_general', 'ais', 'view-ais'],
  decisions: ['decisions', 'decisiones', 'view-decisiones'],
  compatibility: ['compatibility', 'compatibilidad', 'view-compatibilidad'],
  density: ['density', 'densidad', 'h18-bulk', 'bulk'],
  stowage_3d: ['stowage_3d', 'stowage', 'stowage-h18', 'estiba_3d', 'estiba', 'view-stowage-h18']
};

// Campos pesados o confidenciales a excluir estrictamente (en minúsculas)
const EXCLUDED_KEYS = new Set([
  'geometry', 'geometries', 'vertices', 'indices', 'normals', 'uvs', 'mesh', 'meshes',
  'scene', 'three', 'buffer', 'buffergeometry', 'rawdocumenttext', 'fullauditdata',
  'token', 'secret', 'password', 'apikey', 'mandatezeroleak', 'zeroleakcustody',
  'mandateproof', 'rawsvg', 'rawhtml'
]);

let lastTimestamp = 0;

function getGlobalScope() {
  if (typeof window !== 'undefined') return window;
  if (typeof globalThis !== 'undefined') return globalThis;
  if (typeof global !== 'undefined') return global;
  return {};
}

/**
 * Obtiene o inicializa el registro global de snapshots en window.__MADRE_MODULE_SNAPSHOTS__
 */
export function getSnapshotsRegistry() {
  const g = getGlobalScope();
  if (!g.__MADRE_MODULE_SNAPSHOTS__ || typeof g.__MADRE_MODULE_SNAPSHOTS__ !== 'object') {
    g.__MADRE_MODULE_SNAPSHOTS__ = {};
  }
  return g.__MADRE_MODULE_SNAPSHOTS__;
}

/**
 * Limpia y recorta valores para garantizar ligereza (< 2 KB)
 */
function sanitizeValue(val, depth = 0) {
  if (val === null || val === undefined) return null;
  if (depth > 3) return typeof val === 'object' ? '[Objeto]' : val;

  if (typeof val === 'string') {
    return val.length > MAX_STRING_LENGTH ? `${val.slice(0, MAX_STRING_LENGTH)}...` : val;
  }

  if (typeof val === 'number' || typeof val === 'boolean') {
    return val;
  }

  if (Array.isArray(val)) {
    return val.slice(0, MAX_ARRAY_ITEMS).map(item => sanitizeValue(item, depth + 1));
  }

  if (typeof val === 'object') {
    const cleanObj = {};
    for (const [key, prop] of Object.entries(val)) {
      if (EXCLUDED_KEYS.has(key.toLowerCase())) continue;
      if (typeof prop === 'function') continue;
      cleanObj[key] = sanitizeValue(prop, depth + 1);
    }
    return cleanObj;
  }

  return String(val);
}

/**
 * Publica un snapshot ligero para un módulo en window.__MADRE_MODULE_SNAPSHOTS__[moduleId]
 * 
 * @param {string} moduleId - Identificador del módulo ('tracking', 'decisions', 'compatibility', 'density', 'stowage_3d')
 * @param {Object} data - Datos clave del módulo (métricas, estado, alertas)
 * @returns {Object} Snapshot limpio registrado
 */
export function publishMadreModuleSnapshot(moduleId, data = {}) {
  if (!moduleId || typeof moduleId !== 'string') return null;

  const registry = getSnapshotsRegistry();
  const cleanModuleId = moduleId.trim().toLowerCase();
  const cleanData = sanitizeValue(data);

  const now = Date.now();
  const timestamp = now > lastTimestamp ? now : lastTimestamp + 1;
  lastTimestamp = timestamp;

  const snapshot = {
    moduleId: cleanModuleId,
    updatedAt: new Date(timestamp).toISOString(),
    _timestamp: timestamp,
    ...(cleanData && typeof cleanData === 'object' && !Array.isArray(cleanData) ? cleanData : { data: cleanData })
  };

  // Verificación estricta de tamaño (< 2 KB)
  let jsonString = JSON.stringify(snapshot);
  if (jsonString.length > MAX_SNAPSHOT_BYTES) {
    // Si excede 2 KB, recortamos propiedades secundarias o strings
    for (const key of Object.keys(snapshot)) {
      if (key === 'moduleId' || key === 'updatedAt' || key === '_timestamp') continue;
      if (Array.isArray(snapshot[key])) {
        snapshot[key] = snapshot[key].slice(0, 2);
      } else if (typeof snapshot[key] === 'string' && snapshot[key].length > 100) {
        snapshot[key] = `${snapshot[key].slice(0, 100)}...`;
      }
    }
    jsonString = JSON.stringify(snapshot);
    if (jsonString.length > MAX_SNAPSHOT_BYTES) {
      // Recorte de emergencia de arrays grandes
      for (const key of Object.keys(snapshot)) {
        if (Array.isArray(snapshot[key])) {
          delete snapshot[key];
        }
      }
    }
  }

  registry[cleanModuleId] = snapshot;

  const g = getGlobalScope();
  if (g && g !== registry) {
    g.__MADRE_MODULE_SNAPSHOTS__ = registry;
  }

  return snapshot;
}

/**
 * Normaliza un moduleId para buscar entre sus posibles alias
 */
function resolveModuleAliases(moduleId) {
  if (!moduleId) return [];
  const clean = String(moduleId).trim().toLowerCase();
  const found = [clean];

  for (const [canonical, aliases] of Object.entries(MODULE_ALIASES)) {
    if (clean === canonical || aliases.includes(clean)) {
      if (!found.includes(canonical)) found.push(canonical);
      aliases.forEach(a => {
        if (!found.includes(a)) found.push(a);
      });
    }
  }

  return found;
}

/**
 * Determina si un moduleId corresponde a uno de los 5 módulos especializados
 * con soporte de snapshot ('tracking', 'decisions', 'compatibility', 'density', 'stowage_3d')
 * o cualquiera de sus alias registrados en MODULE_ALIASES.
 * 
 * @param {string} moduleId 
 * @returns {boolean}
 */
export function isKnownSnapshotModule(moduleId) {
  if (!moduleId || typeof moduleId !== 'string') return false;
  const clean = moduleId.trim().toLowerCase();
  for (const [canonical, aliases] of Object.entries(MODULE_ALIASES)) {
    if (clean === canonical || (Array.isArray(aliases) && aliases.includes(clean))) {
      return true;
    }
  }
  return false;
}

/**
 * Devuelve el snapshot del módulo activo (o el más reciente publicado en los últimos 5 minutos)
 * listo para inyectar en contexto_ui.moduloSnapshot y contexto_ui.moduloActivo
 * 
 * @param {string} [activeModuleId] - Identificador del módulo activo actualmente en pantalla
 * @returns {Object|null} Snapshot listo o null si no hay ninguno reciente (< 5 min)
 */
export function getActiveMadreModuleSnapshot(activeModuleId) {
  const registry = getSnapshotsRegistry();
  const now = Date.now();

  const isExplicit = typeof activeModuleId === 'string'
    ? activeModuleId.trim().length > 0
    : Boolean(activeModuleId);

  // Si el llamador pasa un activeModuleId explícito que NO pertenece a los 5 módulos especializados
  // ni sus alias (por ejemplo 'calculadora', 'broker', 'dossiers', 'mapa' o 'auditoria'),
  // devuelve null directamente en lugar de hacer fallback al último snapshot publicado en los últimos 5 minutos.
  if (isExplicit && !isKnownSnapshotModule(activeModuleId)) {
    return null;
  }

  // 1. Intentar buscar por el módulo activo solicitado o sus alias
  if (isExplicit) {
    const candidateIds = resolveModuleAliases(activeModuleId);
    for (const id of candidateIds) {
      const snap = registry[id];
      if (snap && snap._timestamp && (now - snap._timestamp) <= SNAPSHOT_MAX_AGE_MS) {
        const result = { ...snap };
        delete result._timestamp;
        return result;
      }
    }
  }

  // 2. Si no se encontró por ID activo (o si activeModuleId viene vacío/nulo o es uno de los 5 módulos especializados),
  // buscar el más reciente publicado en los últimos 5 minutos
  let mostRecent = null;
  let maxTime = 0;

  for (const snap of Object.values(registry)) {
    if (snap && snap._timestamp && (now - snap._timestamp) <= SNAPSHOT_MAX_AGE_MS) {
      if (snap._timestamp >= maxTime) {
        maxTime = snap._timestamp;
        mostRecent = snap;
      }
    }
  }

  if (mostRecent) {
    const result = { ...mostRecent };
    delete result._timestamp;
    return result;
  }

  return null;
}

/**
 * Limpia todos los snapshots registrados (útil para tests o reseteos de sesión)
 */
export function clearMadreModuleSnapshots() {
  const g = getGlobalScope();
  g.__MADRE_MODULE_SNAPSHOTS__ = {};
  return g.__MADRE_MODULE_SNAPSHOTS__;
}

// Vinculación global en window para consumo cross-module y scripts en caliente
const globalScope = getGlobalScope();
if (globalScope) {
  globalScope.publishMadreModuleSnapshot = publishMadreModuleSnapshot;
  globalScope.getActiveMadreModuleSnapshot = getActiveMadreModuleSnapshot;
  globalScope.isKnownSnapshotModule = isKnownSnapshotModule;
  globalScope.clearMadreModuleSnapshots = clearMadreModuleSnapshots;
}

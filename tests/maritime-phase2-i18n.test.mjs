import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  getActiveLanguage,
  getActiveMaritimeLang,
  translateMaritimeMessage,
  maritimeAlert,
  maritimeConfirm,
  MARITIME_ALERT_TRANSLATIONS
} from '../src/utils/maritimeDialogs.mjs';

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const appJsx = readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');

// ---------------------------------------------------------------------------
// 1. translateMaritimeMessage: Clave, dinámicos, desconocidos y retrocompatibilidad
// ---------------------------------------------------------------------------
test('1. translateMaritimeMessage translates key messages to EN, preserves ES, handles dynamics and never returns undefined', () => {
  // 1a. Mensajes estáticos clave al inglés
  assert.equal(
    translateMaritimeMessage('No se pudo crear el proyecto.', 'en'),
    'Could not create project.'
  );
  assert.equal(
    translateMaritimeMessage('El archivo excede el límite de 15 MB.', 'en'),
    'File exceeds 15 MB limit.'
  );
  assert.equal(
    translateMaritimeMessage('Reconocimiento de voz no soportado.', 'en'),
    'Speech recognition not supported.'
  );
  assert.equal(
    translateMaritimeMessage('Por favor, define el Puerto de Carga (POL) y Descarga (POD) primero.', 'en'),
    'Please define Port of Loading (POL) and Port of Discharge (POD) first.'
  );
  assert.equal(
    translateMaritimeMessage('Primero debes calcular el break-even en el Estimador de Fletes.', 'en'),
    'You must calculate the break-even in the Freight Estimator first.'
  );
  assert.equal(
    translateMaritimeMessage('Por favor, ingrese el nombre o IMO de un buque para buscar.', 'en'),
    'Please enter vessel name or IMO to search.'
  );
  assert.equal(
    translateMaritimeMessage('Acción bloqueada: No está permitido cotizar a una entidad sujeta a sanciones internacionales.', 'en'),
    'Action blocked: Quoting to an entity subject to international sanctions is not permitted.'
  );

  // 1b. Preservación estricta de español ('es')
  assert.equal(
    translateMaritimeMessage('No se pudo crear el proyecto.', 'es'),
    'No se pudo crear el proyecto.'
  );
  assert.equal(
    translateMaritimeMessage('Por favor, define el Puerto de Carga (POL) y Descarga (POD) primero.', 'es'),
    'Por favor, define el Puerto de Carga (POL) y Descarga (POD) primero.'
  );

  // 1c. Mensajes dinámicos con parámetros
  // Bloqueo de armador / cargador
  const blockEs = '¿Bloquear permanentemente a Atlantic Chartering? Dejarás de ver sus solicitudes actuales y futuras, y este cargador no volverá a recibir cotizaciones tuyas.';
  const blockEn = translateMaritimeMessage(blockEs, 'en');
  assert.equal(
    blockEn,
    'Permanently block Atlantic Chartering? You will stop seeing their current and future inquiries, and this shipper will no longer receive quotes from you.'
  );
  assert.equal(translateMaritimeMessage(blockEs, 'es'), blockEs);

  // Eliminación de proyecto dinámico
  const delProjEs = '¿Estás seguro de que deseas eliminar el proyecto "RDM/2026/044"?';
  assert.equal(
    translateMaritimeMessage(delProjEs, 'en'),
    'Are you sure you want to delete project "RDM/2026/044"?'
  );

  // Confirmación de expediente en header (targetRef)
  const refEs = 'El expediente RDM/2026/999 ya está confirmado en Neon.\n\n¿Deseas abrir el Tracking / Dashboard Ejecutivo & Laytime? (Cancelar para ver la Póliza GENCON)';
  assert.equal(
    translateMaritimeMessage(refEs, 'en'),
    'Fixture RDM/2026/999 is already confirmed in Neon.\n\nDo you want to open Tracking / Executive Dashboard & Laytime? (Cancel to view GENCON Charter Party)'
  );

  // Cláusula SHINC en StatementOfFacts
  const termsEs = 'Atención: El contrato actual opera bajo términos SHINC. El tiempo cuenta de forma ininterrumpida y no se pueden deducir fines de semana ni festivos.';
  assert.equal(
    translateMaritimeMessage(termsEs, 'en'),
    'Warning: The current contract operates under SHINC terms. Time counts continuously without deductions for weekends or holidays.'
  );

  // Información del documento en ForwarderWorkspace
  const docInfoEs = 'Información del Documento:\nNombre: Packing_List.pdf\nFecha: 04/12/2026\nÍtems asociados: 5\n(Nota: Este documento no tiene contenido binario asociado).';
  assert.equal(
    translateMaritimeMessage(docInfoEs, 'en'),
    'Document Information:\nName: Packing_List.pdf\nDate: 04/12/2026\nAssociated items: 5\n(Note: This document has no associated binary content).'
  );

  // Buque no encontrado con query dinámico
  assert.equal(
    translateMaritimeMessage('No se encontró ningún buque con el nombre o IMO "9345678".', 'en'),
    'No vessel found with name or IMO "9345678".'
  );

  // Prefijos de error con detalle dinámico
  assert.equal(
    translateMaritimeMessage('Error al actualizar posición: Error desconocido', 'en'),
    'Error updating position: Unknown error'
  );
  assert.equal(
    translateMaritimeMessage('Error en cálculo con Cerebro.ia: Error de conexión', 'en'),
    'Calculation error with Cerebro.ia: Connection error'
  );

  // 1d. Retrocompatibilidad: Mensaje no registrado devuelve texto intacto y nunca undefined
  const customMsg = 'Mensaje marítimo operacional privado sin registrar en el diccionario';
  const resEn = translateMaritimeMessage(customMsg, 'en');
  assert.equal(resEn, customMsg, 'Unknown message should return original string');
  assert.notEqual(resEn, undefined);
  assert.notEqual(resEn, '');

  // 1e. Manejo seguro de nulos o vacíos
  assert.equal(translateMaritimeMessage(null, 'en'), '');
  assert.equal(translateMaritimeMessage(undefined, 'en'), '');
  assert.equal(translateMaritimeMessage('', 'en'), '');
});

// ---------------------------------------------------------------------------
// 2. maritimeAlert y maritimeConfirm en entornos con y sin window
// ---------------------------------------------------------------------------
test('2. maritimeAlert and maritimeConfirm execute safely in both headless and window environments', () => {
  // 2a. Entorno sin window (modo headless / SSR / Node.js test runner)
  // No debe lanzar excepciones
  const alertResultHeadless = maritimeAlert('No se pudo crear el proyecto.');
  assert.equal(typeof alertResultHeadless, 'string');
  assert.ok(alertResultHeadless.length > 0);

  const confirmResultHeadless = maritimeConfirm('¿Deseas eliminar este documento del proyecto?');
  assert.equal(typeof confirmResultHeadless, 'boolean');
  assert.equal(confirmResultHeadless, true, 'Headless confirm should safely return true default');

  // 2b. Entorno con window mockeado
  const originalWindow = globalThis.window;
  let recordedAlertMessage = null;
  let recordedConfirmMessage = null;
  let confirmReturnValue = true;

  try {
    globalThis.window = {
      __SEACHARTER_LANG__: 'en',
      alert: (msg) => {
        recordedAlertMessage = msg;
      },
      confirm: (msg) => {
        recordedConfirmMessage = msg;
        return confirmReturnValue;
      }
    };

    // Alerta con detección en inglés desde window.__SEACHARTER_LANG__
    maritimeAlert('No se pudo crear el proyecto.');
    assert.equal(
      recordedAlertMessage,
      'Could not create project.',
      'maritimeAlert must delegate to window.alert with translated text'
    );

    // Confirmación devolviendo true
    confirmReturnValue = true;
    const ok = maritimeConfirm('¿Deseas eliminar este documento del proyecto?');
    assert.equal(ok, true);
    assert.equal(
      recordedConfirmMessage,
      'Do you want to delete this document from the project?'
    );

    // Confirmación devolviendo false
    confirmReturnValue = false;
    const cancelled = maritimeConfirm('¿Seguro que deseas eliminar este servicio?');
    assert.equal(cancelled, false);
    assert.equal(
      recordedConfirmMessage,
      'Are you sure you want to delete this service?'
    );

    // Cambio de idioma en window a 'es'
    globalThis.window.__SEACHARTER_LANG__ = 'es';
    maritimeAlert('No se pudo crear el proyecto.');
    assert.equal(
      recordedAlertMessage,
      'No se pudo crear el proyecto.',
      'maritimeAlert must respect Spanish when active lang is es'
    );
  } finally {
    globalThis.window = originalWindow;
  }
});

// ---------------------------------------------------------------------------
// 3. Cobertura de etiquetas del Menú Lateral y Cabecera en index.html
// ---------------------------------------------------------------------------
test('3. UI_TRANSLATIONS and getLocalizedModuleLabel cover all sidebar and header requirements', () => {
  // Lista requerida de módulos principales y proyectos/portales
  const requiredModules = [
    ['Mapa', 'Map'],
    ['Calculadora', 'Calculator'],
    ['Dossiers', 'Dossiers'],
    ['Decisiones', 'Decisions'],
    ['Compatibilidad', 'Compatibility'],
    ['Tracking', 'Tracking'],
    ['Densidad', 'Density'],
    ['Editor', 'Editor'],
    ['Auditoría', 'Audit'],
    ['PROYECTOS', 'PROJECTS'],
    ['PORTAL ARMADOR', 'SHIPOWNER PORTAL'],
    ['PORTAL CARGADOR', 'CHARTERER PORTAL']
  ];

  for (const [es, en] of requiredModules) {
    assert.ok(
      indexHtml.includes(`"${es}":`) || indexHtml.includes(`'${es}':`),
      `index.html must register module key "${es}"`
    );
    assert.equal(
      MARITIME_ALERT_TRANSLATIONS[es],
      en,
      `MARITIME_ALERT_TRANSLATIONS must contain ${es} -> ${en}`
    );
  }

  // Botones inferiores del sidebar
  const requiredBottomButtons = [
    ['Reporte de Mercado', 'Market Report'],
    ['Nueva Estimación', 'New Estimation'],
    ['Informe Master', 'Master Report'],
    ['Estiba & Cargo Plan (H18)', 'Stowage & Cargo Plan (H18)'],
    ['Herramientas Avanzadas', 'Advanced Tools'],
    ['Configuración', 'Settings'],
    ['Utilidades de Sesión', 'Session Utilities'],
    ['Guardar Sesión', 'Save Session'],
    ['Cargar Sesión', 'Load Session'],
    ['Salir', 'Exit']
  ];

  for (const [es, en] of requiredBottomButtons) {
    assert.ok(
      indexHtml.includes(`"${es}":`) || indexHtml.includes(`'${es}':`),
      `index.html must register button key "${es}"`
    );
    assert.equal(
      MARITIME_ALERT_TRANSLATIONS[es],
      en,
      `MARITIME_ALERT_TRANSLATIONS must contain ${es} -> ${en}`
    );
  }

  // Cabecera: selector de roles y buscador
  const requiredHeader = [
    ['Armador', 'Shipowner'],
    ['Fletador', 'Charterer'],
    ['Broker', 'Broker'],
    ['Buscar buque por IMO o nombre...', 'Search vessel by IMO or name...']
  ];

  for (const [es, en] of requiredHeader) {
    assert.ok(
      indexHtml.includes(`"${es}":`) || indexHtml.includes(`'${es}':`),
      `index.html must register header key "${es}"`
    );
    assert.equal(
      MARITIME_ALERT_TRANSLATIONS[es],
      en,
      `MARITIME_ALERT_TRANSLATIONS must contain ${es} -> ${en}`
    );
  }

  // Comprobar que los elementos notranslate de la cabecera y sidebar están blindados
  assert.match(
    indexHtml,
    /id="sidebar-language-container"[^>]*class="[^"]*notranslate[^"]*"[^>]*translate="no"/,
    'sidebar-language-container must have notranslate and translate="no"'
  );
  assert.match(
    indexHtml,
    /id="global-view-mode-switch"[^>]*class="[^"]*notranslate[^"]*"[^>]*translate="no"/,
    'global-view-mode-switch must have notranslate and translate="no"'
  );
  assert.match(
    indexHtml,
    /id="quick-ref"[^>]*class="[^"]*notranslate[^"]*"[^>]*translate="no"/,
    'quick-ref must have notranslate and translate="no"'
  );

  // Comprobar que translatePage respeta elementos notranslate y no los altera
  assert.match(
    indexHtml,
    /isProtectedElement/,
    'translatePage must check isProtectedElement for .notranslate and translate="no"'
  );
});

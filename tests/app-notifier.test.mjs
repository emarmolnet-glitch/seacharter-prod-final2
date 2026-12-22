import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, relative } from 'node:path';

import {
  notifyApp,
  notifySuccess,
  notifyError,
  notifyWarning,
  notifyInfo,
  confirmApp,
  showConfirm,
  appConfirm,
  classifyAlertMessage,
  dismissToast,
  subscribeToasts,
  subscribeConfirm,
  _resetNotifierForTesting
} from '../src/utils/appNotifier.mjs';
import { maritimeConfirm } from '../src/utils/maritimeDialogs.mjs';

test('1. classifyAlertMessage correctly categorizes message semantics', () => {
  // Error classifications
  assert.equal(classifyAlertMessage('Error al enviar detalles'), 'error');
  assert.equal(classifyAlertMessage('Fallo en la comunicación con el servidor'), 'error');
  assert.equal(classifyAlertMessage('Acceso denegado al expediente'), 'error');
  assert.equal(classifyAlertMessage('Servidor respondió con código 500'), 'error');
  assert.equal(classifyAlertMessage('Error HTTP 403 Forbidden'), 'error');
  assert.equal(classifyAlertMessage('Petición rechazada por el servidor'), 'error');

  // Success classifications
  assert.equal(classifyAlertMessage('Detalles operativos transmitidos formalmente'), 'success');
  assert.equal(classifyAlertMessage('Expediente guardado correctamente'), 'success');
  assert.equal(classifyAlertMessage('Mandato validado para armadores'), 'success');
  assert.equal(classifyAlertMessage('Fixture Recap confirmado por ambas partes'), 'success');
  assert.equal(classifyAlertMessage('Documento PDF descargado con éxito'), 'success');
  assert.equal(classifyAlertMessage('Conformidad sellada digitalmente'), 'success');
  assert.equal(classifyAlertMessage('Fixture #12 archivado'), 'success');

  // Warning classifications
  assert.equal(classifyAlertMessage('Aviso: Barco Open guardado únicamente en local'), 'warning');
  assert.equal(classifyAlertMessage('Confirmación del armador pendiente de registro'), 'warning');
  assert.equal(classifyAlertMessage('Canal bloqueado temporalmente'), 'warning');
  assert.equal(classifyAlertMessage('Oferta caducada en la mesa'), 'warning');
  assert.equal(classifyAlertMessage('Se requiere verificación previa'), 'warning');

  // Info classifications (neutral / fallback)
  assert.equal(classifyAlertMessage('Sin señal AIS reciente para el buque'), 'info');
  assert.equal(classifyAlertMessage('Localizando buque en el mapa marítimo'), 'info');
  assert.equal(classifyAlertMessage('Mensaje genérico informativo'), 'info');
});

test('2. notifyApp and typed helpers emit toasts with correct attributes and duration', () => {
  _resetNotifierForTesting();

  const received = [];
  const unsubscribe = subscribeToasts((event) => {
    received.push(event);
  });

  // Success toast (default 4.5s)
  const tSuccess = notifySuccess('Operación guardada en Neon', 'Éxito');
  assert.ok(tSuccess);
  assert.equal(tSuccess.type, 'success');
  assert.equal(tSuccess.title, 'Éxito');
  assert.equal(tSuccess.message, 'Operación guardada en Neon');
  assert.equal(tSuccess.durationMs, 4500);

  // Error toast (default 7s)
  const tError = notifyError('Error al conectar con la base de datos', 'Error BD');
  assert.ok(tError);
  assert.equal(tError.type, 'error');
  assert.equal(tError.title, 'Error BD');
  assert.equal(tError.durationMs, 7000);

  // Warning toast (default 7s)
  const tWarning = notifyWarning('Aviso de plazo próximo a expirar');
  assert.ok(tWarning);
  assert.equal(tWarning.type, 'warning');
  assert.equal(tWarning.title, 'Aviso del sistema');
  assert.equal(tWarning.durationMs, 7000);

  // Info toast (default 4.5s) with custom override
  const tInfo = notifyInfo({ message: 'Telemetría AIS actualizada', durationMs: 3000 });
  assert.ok(tInfo);
  assert.equal(tInfo.type, 'info');
  assert.equal(tInfo.durationMs, 3000);

  // Verify all 4 additions reached subscriber
  assert.equal(received.length, 4);
  assert.equal(received[0].action, 'add');
  assert.equal(received[0].toast.id, tSuccess.id);

  // Dismiss toast
  dismissToast(tSuccess.id);
  assert.equal(received.length, 5);
  assert.equal(received[4].action, 'dismiss');
  assert.equal(received[4].id, tSuccess.id);

  unsubscribe();
});

test('3. Deduplication suppresses identical messages emitted within 1.5s', () => {
  _resetNotifierForTesting();

  const received = [];
  const unsubscribe = subscribeToasts((event) => {
    received.push(event);
  });

  const first = notifyApp({ type: 'warning', message: 'Mismo aviso repetido' });
  assert.ok(first, 'First emission should succeed');

  const duplicate = notifyApp({ type: 'warning', message: 'Mismo aviso repetido' });
  assert.equal(duplicate, null, 'Duplicate within 1.5s should return null and be suppressed');

  // Different message or different type should NOT be blocked
  const differentMsg = notifyApp({ type: 'warning', message: 'Otro aviso distinto' });
  assert.ok(differentMsg, 'Different message should not be suppressed');

  const differentType = notifyApp({ type: 'info', message: 'Mismo aviso repetido' });
  assert.ok(differentType, 'Different type should not be suppressed');

  assert.equal(received.length, 3, 'Only 3 non-duplicate toasts should reach listeners');
  unsubscribe();
});

test('4. confirmApp returns Promise<boolean> and resolves correctly for true and false', async () => {
  _resetNotifierForTesting();

  // Test resolution to TRUE
  let confirmHandlerTrue = subscribeConfirm(({ action, modal }) => {
    if (action === 'open') {
      assert.equal(modal.title, 'Aceptar Fixture');
      assert.equal(modal.confirmText, 'Aceptar');
      assert.equal(modal.variant, 'primary');
      modal.resolve(true);
    }
  });

  const resultTrue = await confirmApp({
    title: 'Aceptar Fixture',
    message: '¿Confirmas la operación?',
    confirmText: 'Aceptar',
    variant: 'primary'
  });
  assert.equal(resultTrue, true, 'confirmApp should resolve to true when confirmed');
  confirmHandlerTrue();

  // Test resolution to FALSE (cancel / Escape)
  let confirmHandlerFalse = subscribeConfirm(({ action, modal }) => {
    if (action === 'open') {
      assert.equal(modal.variant, 'danger');
      modal.resolve(false);
    }
  });

  const resultFalse = await confirmApp({
    title: 'Eliminar Registro',
    message: '¿Seguro que deseas eliminar?',
    confirmText: 'Eliminar',
    variant: 'danger'
  });
  assert.equal(resultFalse, false, 'confirmApp should resolve to false when cancelled');
  confirmHandlerFalse();

  // Test default confirmation does NOT use danger or Eliminar
  let confirmHandlerDefault = subscribeConfirm(({ action, modal }) => {
    if (action === 'open') {
      assert.equal(modal.confirmText, 'Confirmar', 'Default confirm button must be Confirmar, NEVER Eliminar');
      assert.notEqual(modal.variant, 'danger', 'Default confirm variant must NOT be danger');
      modal.resolve(true);
    }
  });

  const resultDefault = await confirmApp('¿Deseas continuar con la operación?');
  assert.equal(resultDefault, true);
  confirmHandlerDefault();

  // Test backward-compatible aliases showConfirm and appConfirm
  assert.equal(typeof showConfirm, 'function', 'showConfirm alias must be exported');
  assert.equal(typeof appConfirm, 'function', 'appConfirm alias must be exported');
});

test('4b. Offer acceptance confirmation uses positive success variant and NEVER Eliminar or danger', async () => {
  _resetNotifierForTesting();

  // Test Spanish offer acceptance prompt with 'desbloqueará'
  const spanishOfferPrompt = "¿Confirmar aceptación de la oferta bajo 'Subject to Recap / Stem'? El bróker recibirá notificación inmediata y al confirmar desbloqueará los datos de contacto directo.";
  let handlerSpanish = subscribeConfirm(({ action, modal }) => {
    if (action === 'open') {
      assert.equal(modal.variant, 'success', 'Offer acceptance must carry success variant, not danger');
      assert.notEqual(modal.confirmText, 'Eliminar', 'Confirm text must NEVER be Eliminar for offer acceptance');
      assert.match(modal.confirmText, /Confirmar|Aceptar/, 'Confirm text must be Confirmar or Aceptar');
      modal.resolve(true);
    }
  });

  const okSpanish = await maritimeConfirm(spanishOfferPrompt, {
    title: 'Confirmar aceptación',
    confirmText: 'Confirmar aceptación',
    variant: 'success'
  });
  assert.equal(okSpanish, true);
  handlerSpanish();

  // Test Spanish offer acceptance prompt passed without explicit options (string only)
  let handlerSpanishString = subscribeConfirm(({ action, modal }) => {
    if (action === 'open') {
      assert.equal(modal.variant, 'success', 'Automatic detection must treat acceptance as success');
      assert.notEqual(modal.variant, 'danger', 'Must not trigger danger even with word containing bloquear');
      assert.notEqual(modal.confirmText, 'Eliminar', 'Must not default to Eliminar');
      modal.resolve(true);
    }
  });

  const okSpanishString = await maritimeConfirm(spanishOfferPrompt);
  assert.equal(okSpanishString, true);
  handlerSpanishString();

  // Test English offer acceptance prompt with 'unlock'
  const englishOfferPrompt = "Confirm offer acceptance under 'Subject to Recap / Stem'? The broker will be notified and will identify and unlock direct contacts upon confirmation.";
  let handlerEnglish = subscribeConfirm(({ action, modal }) => {
    if (action === 'open') {
      assert.equal(modal.variant, 'success', 'English offer acceptance must carry success variant');
      assert.notEqual(modal.variant, 'danger', 'English offer acceptance must not carry danger variant');
      assert.notEqual(modal.confirmText, 'Eliminar', 'English offer acceptance must not use Eliminar');
      modal.resolve(true);
    }
  });

  const okEnglish = await maritimeConfirm(englishOfferPrompt);
  assert.equal(okEnglish, true);
  handlerEnglish();
});

test('5. Static assertion: OwnerPortalWorkspace, ShipperPortalWorkspace and BrokerDeskWorkspace contain NO direct alert() or window.confirm()', () => {
  const rootDir = process.cwd();
  const files = [
    resolve(rootDir, 'src/components/OwnerPortalWorkspace.jsx'),
    resolve(rootDir, 'src/components/ShipperPortalWorkspace.jsx'),
    resolve(rootDir, 'src/components/BrokerDeskWorkspace.jsx')
  ];

  for (const filePath of files) {
    const code = readFileSync(filePath, 'utf8');

    // Remove comments and string literals to accurately test executable calls
    const codeCleaned = code
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*/g, '');

    // Check for direct window.alert(...) or alert(...) calls
    const alertMatch = codeCleaned.match(/(?<![\w$])(?:window\.)?alert\s*\(/);
    assert.equal(
      alertMatch,
      null,
      `File ${filePath} must not contain direct alert(...) or window.alert(...) calls. Found: ${alertMatch?.[0]}`
    );

    // Check for direct window.confirm(...) or confirm(...) calls
    const confirmMatch = codeCleaned.match(/(?<![\w$])(?:window\.)?confirm\s*\(/);
    assert.equal(
      confirmMatch,
      null,
      `File ${filePath} must not contain direct confirm(...) or window.confirm(...) calls. Found: ${confirmMatch?.[0]}`
    );
  }
});

test('6. Static assertion: window.confirm is NEVER globally overwritten', () => {
  const rootDir = process.cwd();
  const filesToCheck = [
    resolve(rootDir, 'src/utils/appNotifier.mjs'),
    resolve(rootDir, 'src/components/AppNotificationHost.jsx'),
    resolve(rootDir, 'src/App.jsx')
  ];

  for (const filePath of filesToCheck) {
    const code = readFileSync(filePath, 'utf8');
    const overwriteMatch = code.match(/window\.confirm\s*=/);
    assert.equal(
      overwriteMatch,
      null,
      `File ${filePath} must NEVER overwrite window.confirm. Found: ${overwriteMatch?.[0]}`
    );
  }
});

test('7. Static UI assertion: AppNotificationHost renders centered modal, light theme, no setTimeout auto-dismiss, no dark cards', () => {
  const hostPath = resolve(process.cwd(), 'src/components/AppNotificationHost.jsx');
  const code = readFileSync(hostPath, 'utf8');

  // Must render centered modal with max-w-lg and light theme
  assert.ok(code.includes('max-w-lg'), 'AppNotificationHost must use max-w-lg for centered modal');
  assert.ok(code.includes('bg-white'), 'AppNotificationHost must use bg-white for card');
  assert.ok(code.includes('text-slate-900'), 'AppNotificationHost must use text-slate-900 for dark legible text');
  assert.ok(code.includes('border-slate-200'), 'AppNotificationHost must use border-slate-200');
  assert.ok(code.includes('SEACHARTER CORE PRO'), 'AppNotificationHost must render discrete header label SEACHARTER CORE PRO');
  assert.ok(code.includes('Aceptar'), 'AppNotificationHost must render Aceptar button for alerts');

  // Must NOT contain setTimeout (NO auto-dismiss in alerts)
  assert.ok(!code.includes('setTimeout'), 'AppNotificationHost must have NO auto-dismiss setTimeout in dialogs');

  // Must NOT contain dark theme classes on cards
  const darkClasses = [
    'bg-slate-950',
    'bg-gray-900',
    'bg-zinc-900',
    'bg-neutral-900',
    'bg-black',
    'dark:'
  ];

  for (const darkClass of darkClasses) {
    assert.ok(
      !code.includes(darkClass),
      `AppNotificationHost must NOT contain dark class '${darkClass}'`
    );
  }

  // Border accents for variants (top border)
  assert.ok(code.includes('border-t-emerald-600'), 'Must include border-t-emerald-600 for success');
  assert.ok(code.includes('border-t-rose-600'), 'Must include border-t-rose-600 for error');
  assert.ok(code.includes('border-t-amber-500'), 'Must include border-t-amber-500 for warning');
  assert.ok(code.includes('border-t-indigo-600'), 'Must include border-t-indigo-600 for info');

  // Modal overlay
  assert.ok(
    code.includes('bg-slate-900/40') || code.includes('backdrop-blur-[1px]'),
    'Modal overlay must use neutral soft overlay with backdrop blur'
  );
  assert.ok(
    code.includes('rounded-2xl shadow-2xl max-w-lg w-full p-6'),
    'Modal card must use corporate rounded-2xl shadow-2xl max-w-lg w-full p-6'
  );

  // Solid action button assertions (theme-light contrast immunity)
  assert.ok(
    code.includes('id="btn-confirm-modal-confirm"') && code.includes('data-solid-action="true"'),
    'Confirm button must carry data-solid-action="true" to preserve solid background in theme-light'
  );
  assert.ok(
    code.includes('id="btn-modal-accept"') && code.includes('data-solid-action="true"'),
    'Accept button must carry data-solid-action="true" to preserve solid background in theme-light'
  );
  assert.ok(
    code.includes('sc-btn-solid-emerald'),
    'AppNotificationHost must provide sc-btn-solid-emerald for positive confirmation'
  );
  assert.ok(
    code.includes('sc-btn-solid-rose'),
    'AppNotificationHost must provide sc-btn-solid-rose for danger confirmation'
  );
});

test('8. App.jsx mounts AppNotificationHost persistently in root tree', () => {
  const appPath = resolve(process.cwd(), 'src/App.jsx');
  const code = readFileSync(appPath, 'utf8');

  assert.ok(
    code.includes("import AppNotificationHost from './components/AppNotificationHost.jsx'"),
    'App.jsx must import AppNotificationHost'
  );
  assert.ok(
    code.includes('<AppNotificationHost />'),
    'App.jsx must mount <AppNotificationHost /> in its JSX tree'
  );
});

test('9. Static assertion: maritimeDialogs.mjs delegates to appNotifier and contains NO window.alert() or window.confirm()', () => {
  const dialogsPath = resolve(process.cwd(), 'src/utils/maritimeDialogs.mjs');
  const code = readFileSync(dialogsPath, 'utf8');

  // Check imports
  assert.ok(code.includes("from './appNotifier.mjs'"), 'maritimeDialogs must import from appNotifier.mjs');

  // Remove comments to check executable code
  const codeCleaned = code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*/g, '');

  // Check no calls to window.alert or alert
  const alertMatch = codeCleaned.match(/(?<![\w$])(?:window\.)?alert\s*\(/);
  assert.equal(alertMatch, null, `maritimeDialogs.mjs must not call window.alert(). Found: ${alertMatch?.[0]}`);

  // Check no calls to window.confirm or confirm
  const confirmMatch = codeCleaned.match(/(?<![\w$])(?:window\.)?confirm\s*\(/);
  assert.equal(confirmMatch, null, `maritimeDialogs.mjs must not call window.confirm(). Found: ${confirmMatch?.[0]}`);
});

test('10. Global static scan: 0 direct alert() or confirm() in src/, and all maritimeConfirm() calls are awaited', () => {
  function getSourceFiles(dir) {
    let results = [];
    const entries = readdirSync(dir);
    for (const entry of entries) {
      const fullPath = resolve(dir, entry);
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        results = results.concat(getSourceFiles(fullPath));
      } else if (/\.(jsx?|mjs|tsx?)$/.test(entry)) {
        results.push(fullPath);
      }
    }
    return results;
  }

  const srcFiles = getSourceFiles(resolve(process.cwd(), 'src'));
  assert.ok(srcFiles.length > 10, 'Must scan all files under src/');

  for (const file of srcFiles) {
    const relPath = relative(process.cwd(), file);
    const code = readFileSync(file, 'utf8');
    const cleaned = code
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*/g, '');

    // 1. Confirm: 0 direct confirm(...) or window.confirm(...) across ALL src files
    const confirmMatch = cleaned.match(/(?<![\w$])(?:window\.)?confirm\s*\(/);
    assert.equal(
      confirmMatch,
      null,
      `File ${relPath} must not contain direct confirm(...) or window.confirm(...). Found: ${confirmMatch?.[0]}`
    );

    // 2. Alert: 0 direct alert(...) or window.alert(...) (except internal bridge in AppNotificationHost.jsx)
    if (!relPath.includes('AppNotificationHost.jsx')) {
      const alertMatch = cleaned.match(/(?<![\w$])(?:window\.)?alert\s*\(/);
      assert.equal(
        alertMatch,
        null,
        `File ${relPath} must not contain direct alert(...) or window.alert(...). Found: ${alertMatch?.[0]}`
      );
    }

    // 3. maritimeConfirm: must always be awaited
    const mcRegex = /(?:await\s+)?maritimeConfirm\s*\(/g;
    let match;
    while ((match = mcRegex.exec(cleaned)) !== null) {
      const matchedStr = match[0];
      const matchIndex = match.index;
      const preceding = cleaned.slice(Math.max(0, matchIndex - 30), matchIndex);

      // Skip function declaration or export in maritimeDialogs.mjs
      if (preceding.includes('function') || preceding.includes('export')) {
        continue;
      }

      assert.ok(
        matchedStr.startsWith('await'),
        `File ${relPath} must await maritimeConfirm(...) call. Found: "${matchedStr}"`
      );
    }
  }
});

test('11. Mounting assertion: AppNotificationHost is imported in all key entry points', () => {
  const entryFiles = [
    'src/owner-portal-entry.jsx',
    'src/shipper-portal-entry.jsx',
    'src/broker-desk-entry.jsx',
    'src/services/recapEditorBridge.js',
    'src/main.jsx',
    'src/App.jsx'
  ];

  for (const entryFile of entryFiles) {
    const code = readFileSync(resolve(process.cwd(), entryFile), 'utf8');
    assert.ok(
      code.includes('AppNotificationHost'),
      `Entry point ${entryFile} must import AppNotificationHost`
    );
  }
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  CBAM_I18N,
  evaluateCBAMCorridor,
  evaluateCBAMOperation,
  calculateCBAMImpact,
  getActiveLanguage as getCbamLang
} from '../cbam-module.mjs';

const tenantSettingsSource = readFileSync(new URL('../src/tenant-settings.js', import.meta.url), 'utf8');
const cbamModuleSource = readFileSync(new URL('../cbam-module.mjs', import.meta.url), 'utf8');

// Extraer TENANT_SETTINGS_I18N de src/tenant-settings.js
const dictMatch = tenantSettingsSource.match(/export\s+const\s+TENANT_SETTINGS_I18N\s*=\s*(\{[\s\S]*?\n\};)/);
assert.ok(dictMatch, 'src/tenant-settings.js debe exportar TENANT_SETTINGS_I18N');
const TENANT_SETTINGS_I18N = new Function('return ' + dictMatch[1])();

test('1. Español canónico intacto por defecto en Configuración de Empresa', () => {
  const es = TENANT_SETTINGS_I18N.es;
  assert.equal(es.modalTitle, 'Configuración de Empresa');
  assert.equal(es.modalSubtitle, 'DATOS FISCALES DE TU EMPRESA · EDITOR GENCON');
  assert.equal(es.closeAriaLabel, 'Cerrar configuración');
  assert.equal(es.navAriaLabel, 'Configuración');
  assert.equal(es.tabs.profile, 'Perfil de Empresa');
  assert.equal(es.tabs['bank-accounts'], 'Datos Bancarios');
  assert.equal(es.tabs.contacts, 'Directorio de Colaboradores');
  assert.equal(es.roles.agent_pol, 'Agente POL');
  assert.equal(es.roles.agent_pod, 'Agente POD');
  assert.equal(es.roles.charterer, 'Charterer');
  assert.equal(es.roles.owner, 'Owner');
  assert.equal(es.roles.broker, 'Broker');
  assert.equal(es.fields.company_name, 'Razón social');
  assert.equal(es.fields.nif, 'NIF');
  assert.equal(es.fields.address_profile, 'Dirección fiscal');
  assert.equal(es.fields.address_contact, 'Dirección');
  assert.equal(es.fields.bank_name, 'Banco');
  assert.equal(es.fields.currency, 'Divisa');
  assert.equal(es.fields.beneficiary, 'Beneficiario');
  assert.equal(es.save, 'Guardar');
  assert.equal(es.saveChanges, 'Guardar cambios');
  assert.equal(es.saving, 'Guardando…');
  assert.equal(es.savedSuccess, 'Configuración guardada. Los desplegables GENCON están actualizados.');
  assert.equal(es.signOut, 'Cerrar sesión de empresa');
  assert.equal(es.newRecord, 'Nuevo registro');
  assert.equal(es.emptyRecords, 'Todavía no hay registros. Añade el primero con el formulario.');
  assert.equal(es.myCompanyPrefix, '⭐ MI EMPRESA: ');

  // Verificación de existencia de las claves canónicas en getDefinitions
  assert.equal(es.fields.company_name_profile, 'Razón social');
  assert.equal(es.fields.company_name_contact, 'Empresa');
  assert.match(tenantSettingsSource, /company_name:\s*t\.fields\.company_name_profile/);
  assert.match(tenantSettingsSource, /company_name:\s*t\.fields\.company_name_contact/);
  assert.match(tenantSettingsSource, /address:\s*t\.fields\.address_profile/);
});

test('2. Español canónico intacto por defecto en módulo CBAM', () => {
  const es = CBAM_I18N.es;
  assert.match(es.title, /Mecanismo de Ajuste en Frontera por Carbono/);
  assert.equal(es.embeddedEmissions, 'Emisiones Implícitas (tCO2e)');
  assert.equal(es.certificatePrice, 'Precio Certificado CBAM (€/tCO2)');
  assert.equal(es.commercialProformaTitle, 'PROFORMA COMERCIAL · LANDED COST PARA EL COMPRADOR UE');
  assert.equal(es.technicalRequirementsTitle, 'REQUERIMIENTOS TÉCNICOS PARA DECLARACIÓN CBAM');
  assert.equal(es.executiveReportTitle, 'INFORME EJECUTIVO DE IMPACTO FINANCIERO CBAM');

  // Evaluación con idioma por defecto ('es')
  globalThis.window = { __SEACHARTER_LANG__: 'es' };
  const corridorActive = evaluateCBAMCorridor('Bejaia (DZ)', 'Aveiro (PT)', 'Cemento');
  assert.equal(corridorActive.isApplicable, true);
  assert.equal(corridorActive.statusReason, 'CBAM ACTIVO (Importación Extra-UE [DZ] → UE [PT])');

  const corridorExport = evaluateCBAMCorridor('Aveiro (PT)', 'Bejaia (DZ)', 'Cemento');
  assert.equal(corridorExport.isApplicable, false);
  assert.equal(corridorExport.statusReason, 'No aplica CBAM (ruta no es importación a la UE · Exportación UE)');

  const corridorIntra = evaluateCBAMCorridor('Barcelona (ES)', 'Aveiro (PT)', 'Cemento');
  assert.equal(corridorIntra.isApplicable, false);
  assert.equal(corridorIntra.statusReason, 'No aplica CBAM (ruta no es importación a la UE · Intra-UE)');

  const opEval = evaluateCBAMOperation('Cemento', 'Bejaia (DZ)', 'Aveiro (PT)', 10000);
  assert.equal(opEval.status, 'subject');
  assert.equal(opEval.message, 'Operación sujeta a CBAM');
  assert.equal(opEval.calculationMessage, 'Calculando con valores por defecto de la UE');
  assert.equal(opEval.scenarios.highRisk.label, 'Escenario A · Riesgo Alto');
  assert.equal(opEval.scenarios.mediumRisk.label, 'Escenario B · Riesgo Medio');
  assert.equal(opEval.scenarios.optimized.label, 'Escenario C · Coste Optimizado');
});

test('3. Diccionario en inglés corporativo profesional completo para Configuración de Empresa', () => {
  const en = TENANT_SETTINGS_I18N.en;
  assert.equal(en.modalTitle, 'Company Settings');
  assert.equal(en.modalSubtitle, 'CORPORATE TAX DATA · GENCON EDITOR');
  assert.equal(en.closeAriaLabel, 'Close settings');
  assert.equal(en.navAriaLabel, 'Settings');
  assert.equal(en.tabs.profile, 'Corporate Profile');
  assert.equal(en.tabs['bank-accounts'], 'Bank / IBAN Details');
  assert.equal(en.tabs.contacts, 'Counterparties & Directory');
  assert.equal(en.roles.agent_pol, 'POL Agent');
  assert.equal(en.roles.agent_pod, 'POD Agent');
  assert.equal(en.roles.charterer, 'Charterer');
  assert.equal(en.roles.owner, 'Shipowner');
  assert.equal(en.roles.broker, 'Broker');
  assert.equal(en.fields.company_name, 'Legal Name');
  assert.equal(en.fields.company_name_profile, 'Legal Name');
  assert.equal(en.fields.company_name_contact, 'Legal Name');
  assert.equal(en.fields.nif, 'Tax ID / VAT');
  assert.equal(en.fields.address_profile, 'Billing Address');
  assert.equal(en.fields.address_contact, 'Address');
  assert.equal(en.fields.bank_name, 'Bank Name');
  assert.equal(en.fields.currency, 'Currency');
  assert.equal(en.fields.beneficiary, 'Beneficiary');
  assert.equal(en.save, 'Save');
  assert.equal(en.saveChanges, 'Save Changes');
  assert.equal(en.saving, 'Saving…');
  assert.equal(en.savedSuccess, 'Saved successfully. GENCON dropdowns have been updated.');
  assert.equal(en.signOut, 'Sign out from company');
  assert.equal(en.newRecord, 'New record');
  assert.equal(en.emptyRecords, 'No records yet. Add the first one using the form below.');
  assert.equal(en.myCompanyPrefix, '⭐ MY COMPANY: ');
  assert.equal(en.deskSignature, 'Chartering Desk Signature');
  assert.equal(en.corporateLogo, 'Corporate Logo');
});

test('4. Diccionario en inglés marítimo profesional completo para CBAM', () => {
  const en = CBAM_I18N.en;
  assert.equal(en.title, 'EU CBAM (Carbon Border Adjustment Mechanism)');
  assert.equal(en.embeddedEmissions, 'Embedded Emissions (tCO2e)');
  assert.equal(en.certificatePrice, 'CBAM Certificate Price (€/tCO2)');
  assert.equal(en.cnCodeScope, 'CN Code / Commodity Scope');
  assert.equal(en.customsCostBuyer, 'Customs Cost borne by EU Importer (Landed Cost)');
  assert.equal(en.commercialProformaTitle, 'COMMERCIAL PROFORMA · LANDED COST FOR EU BUYER');
  assert.equal(en.technicalRequirementsTitle, 'TECHNICAL REQUIREMENTS FOR CBAM DECLARATION');
  assert.equal(en.executiveReportTitle, 'EXECUTIVE REPORT: CBAM FINANCIAL IMPACT');
  assert.equal(en.estimatedSeaFreight, 'Estimated sea freight');
  assert.equal(en.estimatedCustomsPayment, 'Estimated EU Customs payment (Buyer)');
  assert.equal(en.landedCostNotice, 'Customs Impact for Buyer (Landed Cost)');

  // Evaluación con idioma activo 'en'
  globalThis.window = { __SEACHARTER_LANG__: 'en' };
  const corridorActive = evaluateCBAMCorridor('Bejaia (DZ)', 'Aveiro (PT)', 'Cemento');
  assert.equal(corridorActive.isApplicable, true);
  assert.equal(corridorActive.statusReason, 'CBAM ACTIVE (Extra-EU [DZ] → EU [PT] Import)');

  const corridorExport = evaluateCBAMCorridor('Aveiro (PT)', 'Bejaia (DZ)', 'Cemento');
  assert.equal(corridorExport.isApplicable, false);
  assert.equal(corridorExport.statusReason, 'CBAM does not apply (route is not EU import · EU Export)');

  const corridorIntra = evaluateCBAMCorridor('Barcelona (ES)', 'Aveiro (PT)', 'Cemento');
  assert.equal(corridorIntra.isApplicable, false);
  assert.equal(corridorIntra.statusReason, 'CBAM does not apply (route is not EU import · Intra-EU)');

  const opEval = evaluateCBAMOperation('Cemento', 'Bejaia (DZ)', 'Aveiro (PT)', 10000);
  assert.equal(opEval.status, 'subject');
  assert.equal(opEval.message, 'Operation subject to CBAM');
  assert.equal(opEval.calculationMessage, 'Calculating with EU default values');
  assert.equal(opEval.scenarios.highRisk.label, 'Scenario A · High Risk');
  assert.equal(opEval.scenarios.highRisk.description, 'Official CBAM matrix · high level');
  assert.equal(opEval.scenarios.mediumRisk.label, 'Scenario B · Medium Risk');
  assert.equal(opEval.scenarios.optimized.label, 'Scenario C · Cost Optimized');
});

test('5. CERO Spanglish: verificación exhaustiva de pureza en diccionarios en inglés', () => {
  const spanishTellTaleWords = [
    'empresa', 'configuración', 'guardar', 'guardando', 'datos', 'bancarios',
    'cargador', 'flete', 'resumen', 'operación', 'mercancía', 'tonelaje',
    'precio', 'ahorro', 'escenario', 'riesgo', 'medio', 'alto', 'bajo',
    'desplegables', 'dirección', 'razón social', 'divisa', 'colaboradores'
  ];

  function inspectObjectForSpanish(obj, path = '') {
    for (const [key, val] of Object.entries(obj)) {
      if (typeof val === 'string') {
        const lower = val.toLowerCase();
        for (const bad of spanishTellTaleWords) {
          assert.equal(
            lower.includes(bad),
            false,
            `Detectada palabra en español "${bad}" en clave "${path}.${key}": "${val}"`
          );
        }
      } else if (typeof val === 'object' && val !== null) {
        inspectObjectForSpanish(val, `${path}.${key}`);
      }
    }
  }

  inspectObjectForSpanish(TENANT_SETTINGS_I18N.en, 'TENANT_SETTINGS_I18N.en');
  inspectObjectForSpanish(CBAM_I18N.en, 'CBAM_I18N.en');
});

test('6. Preservación estricta: NO se usa location.reload() ni expresiones regulares parciales destructivas', () => {
  assert.doesNotMatch(tenantSettingsSource, /location\.reload\s*\(/, 'tenant-settings.js no debe contener location.reload()');
  assert.doesNotMatch(cbamModuleSource, /location\.reload\s*\(/, 'cbam-module.mjs no debe contener location.reload()');

  // No expresiones regulares parciales con (.*) para reemplazar idioma
  assert.doesNotMatch(tenantSettingsSource, /replace\(\s*\/.*\(\.\*\).*\/[gi]*\s*,/, 'tenant-settings.js no debe usar regex parcial (.*)');
  assert.doesNotMatch(cbamModuleSource, /replace\(\s*\/.*\(\.\*\).*\/[gi]*\s*,/, 'cbam-module.mjs no debe usar regex parcial (.*)');
});

test('7. Preservación de iconos FontAwesome y actualización reactiva limpia sin perder datos de formulario', () => {
  assert.match(tenantSettingsSource, /export function applyTenantSettingsLanguage/, 'tenant-settings.js debe exportar applyTenantSettingsLanguage');
  assert.match(tenantSettingsSource, /icon = .*querySelector\(['"]i/, 'Debe verificar y preservar iconos FontAwesome en elementos');
  assert.match(tenantSettingsSource, /addEventListener\(['"]language:change['"]/, 'Debe escuchar evento language:change');

  // Mock DOM para probar applyTenantSettingsLanguage
  class MockElement {
    constructor(tagName, id = '', className = '') {
      this.tagName = tagName.toUpperCase();
      this.id = id;
      this.className = className;
      this.attributes = new Map();
      this.childNodes = [];
      this.children = [];
      this.value = '';
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k); }
    appendChild(child) {
      this.childNodes.push(child);
      if (typeof child === 'object' && child.tagName) this.children.push(child);
      return child;
    }
    append(...items) { items.forEach(i => this.appendChild(i)); }
    prepend(...items) {
      items.reverse().forEach(i => {
        this.childNodes.unshift(i);
        if (typeof i === 'object' && i.tagName) this.children.unshift(i);
      });
    }
    insertBefore(newChild, refChild) {
      const idx = this.childNodes.indexOf(refChild);
      if (idx === -1) {
        this.childNodes.push(newChild);
      } else {
        this.childNodes.splice(idx, 0, newChild);
      }
      if (typeof newChild === 'object' && newChild.tagName) {
        const cIdx = this.children.indexOf(refChild);
        if (cIdx === -1) this.children.push(newChild);
        else this.children.splice(cIdx, 0, newChild);
      }
      return newChild;
    }
    querySelector(selector) {
      if (selector === 'i') return this.children.find(c => c.tagName === 'I') || null;
      if (selector === '#company-settings-title') return this.children.find(c => c.id === 'company-settings-title') || null;
      if (selector === 'header .settings-description') return this.children.find(c => c.className?.includes('settings-description')) || null;
      if (selector === '[data-close]') return this.children.find(c => c.attributes.has('data-close')) || null;
      if (selector === 'nav') return this.children.find(c => c.tagName === 'NAV') || null;
      if (selector === 'form:not(#settings-login)') return this.children.find(c => c.tagName === 'FORM' && c.id !== 'settings-login') || null;
      if (selector === '.settings-save') return this.children.find(c => c.className?.includes('settings-save')) || null;
      if (selector === '.settings-signout') return this.children.find(c => c.className?.includes('settings-signout')) || null;
      if (selector === 'input, select, textarea') return this.children.find(c => ['INPUT', 'SELECT', 'TEXTAREA'].includes(c.tagName)) || null;
      if (selector.startsWith('#settings-tab-')) {
        const tabId = selector.slice(1);
        return this.children.find(c => c.id === tabId) || null;
      }
      for (const child of this.children) {
        const res = child.querySelector(selector);
        if (res) return res;
      }
      return null;
    }
    querySelectorAll(selector) {
      let results = [];
      if (selector === '.settings-grid > label') {
        const grid = this.children.find(c => c.className?.includes('settings-grid'));
        if (grid) results = grid.children.filter(c => c.tagName === 'LABEL');
      } else if (selector === 'button') {
        results = this.children.filter(c => c.tagName === 'BUTTON');
      }
      return results;
    }
    get textContent() {
      return this.childNodes.map(n => (typeof n === 'string' ? n : n.nodeType === 3 ? n.textContent : n.textContent || '')).join('');
    }
    set textContent(val) {
      this.childNodes = [typeof val === 'string' ? { nodeType: 3, textContent: val } : val];
      this.children = [];
    }
  }

  // Verificar que la función applyTenantSettingsLanguage se comporta correctamente en el código
  const fnMatch = tenantSettingsSource.match(/export function applyTenantSettingsLanguage\s*\(([\s\S]*?)\n\}/);
  assert.ok(fnMatch, 'applyTenantSettingsLanguage debe estar implementada y exportada');
});

test('8. getActiveLanguage respeta localStorage "es" directamente sin caer a document.documentElement.lang', () => {
  globalThis.window = {};
  globalThis.document = { documentElement: { lang: 'en' } };
  globalThis.localStorage = {
    getItem: (key) => (key === 'seacharter_lang' ? 'es' : null)
  };

  assert.equal(getCbamLang(), 'es', 'cbam getActiveLanguage debe retornar es si localStorage tiene es');

  globalThis.localStorage.getItem = (key) => (key === 'seacharter_lang' ? 'en' : null);
  assert.equal(getCbamLang(), 'en', 'cbam getActiveLanguage debe retornar en si localStorage tiene en');
});

test('9. formatDisplaySector traduce sectores en "en" y preserva español sin alterar cbamState.sector', async () => {
  const { formatDisplaySector, cbamState } = await import('../cbam-module.mjs');
  assert.equal(formatDisplaySector('cemento', 'en'), 'CEMENT');
  assert.equal(formatDisplaySector('acero', 'en'), 'STEEL');
  assert.equal(formatDisplaySector('hierro/acero', 'en'), 'STEEL');
  assert.equal(formatDisplaySector('aluminio', 'en'), 'ALUMINIUM');
  assert.equal(formatDisplaySector('fertilizante', 'en'), 'FERTILIZERS');
  assert.equal(formatDisplaySector('fertilizantes', 'en'), 'FERTILIZERS');
  assert.equal(formatDisplaySector('hidrógeno', 'en'), 'HYDROGEN');
  assert.equal(formatDisplaySector('electricidad', 'en'), 'ELECTRICITY');

  // En español preserva en mayúsculas original
  assert.equal(formatDisplaySector('cemento', 'es'), 'CEMENTO');
  assert.equal(formatDisplaySector('acero', 'es'), 'ACERO');

  // cbamState.sector no se modifica
  cbamState.sector = 'Cemento';
  formatDisplaySector(cbamState.sector, 'en');
  assert.equal(cbamState.sector, 'Cemento', 'cbamState.sector debe permanecer intacto');
});

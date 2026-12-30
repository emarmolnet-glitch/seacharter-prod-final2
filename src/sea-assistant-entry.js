import { parseCalculatorInputCommand } from "../shared/calculator-input-command.mjs";
import DOMPurify from "dompurify";
import { marked } from "marked";
import { evaluateBasicRisks } from "./basic-risk-evaluator.js";
import { evaluateModuleSuggestions, SUPPORTED_MODULES } from "./universal-module-suggestions.js";
import { getApiUrl } from "./utils/apiConfig.js";
import { getUILanguage, selectBestVoice, initSpeechVoices, mapLanguageToBcp47, getSpeechRecognitionLanguage, SPEECH_LANG_MAP } from "./utils/speechVoiceHelper.js";
import {
  BrokerModeManager,
  BROKER_MODE_ACTIVATED_MESSAGE,
  BROKER_MODE_APPLIED_FEEDBACK,
} from "./utils/brokerModeManager.js";
import {
  desbloquearAudioProactivoMadre,
  evaluarAlertaProactivaMadre,
} from "./utils/madreProactiveBridge.js";

export { getUILanguage, selectBestVoice, initSpeechVoices, mapLanguageToBcp47, getSpeechRecognitionLanguage, SPEECH_LANG_MAP };

const DATABRIDGE_URL = (
  (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.VITE_DATABRIDGE_URL) ||
  "https://calm-shortbread-55bcfc.netlify.app"
).replace(/\/+$/, "");
const DEFAULT_CEREBRO_IA_ENDPOINT = `${DATABRIDGE_URL}/api/cerebro-ia`;
const DEFAULT_CHAT_ASSISTANT_ENDPOINT = getApiUrl("/.netlify/functions/chat-assistant");
const REQUEST_TIMEOUT_MS = 45_000;
const AI_HISTORY_LIMIT = 6;
const AI_HISTORY_MESSAGE_MAX_CHARS = 2_000;
const AI_USER_CONTEXT_MAX_CHARS = 8_000;
const AI_DATA_TEXT_MAX_CHARS = 1_000;
const SPEECH_PREFERENCE_KEY = "seacharter-assistant-voice-enabled";
const VESSEL_NAME_RESOLUTION_ENDPOINT = getApiUrl("/api/vessel-name-resolution");
const MODULE_LABELS = {
  es: {
    map: "Mapa",
    estimator: "Calculadora",
    decisiones: "Decisiones",
    tracking: "Tracking",
    ais: "Densidad",
    matching: "Coincidencia",
    gencon: "Editor",
    asbatankvoy: "EDITOR ASBATANKVOY",
    auditor: "Auditoría",
    multimodal: "Cotizador Multimodal",
    fcl: "Cotizador Multimodal",
    cbam: "CBAM",
  },
  en: {
    map: "Map",
    estimator: "Calculator",
    decisiones: "Decisions",
    tracking: "Tracking",
    ais: "Density",
    matching: "Matching",
    gencon: "Editor",
    asbatankvoy: "ASBATANKVOY EDITOR",
    auditor: "Audit",
    multimodal: "Multimodal Quotation",
    fcl: "Multimodal Quotation",
    cbam: "CBAM",
  },
  fr: {
    map: "Carte",
    estimator: "Calculateur",
    decisiones: "Décisions",
    tracking: "Tracking",
    ais: "Densité",
    matching: "Correspondance",
    gencon: "Éditeur",
    asbatankvoy: "ÉDITEUR ASBATANKVOY",
    auditor: "Audit",
    multimodal: "Cotateur Multimodal",
    fcl: "Cotateur Multimodal",
    cbam: "CBAM",
  },
};

function resolveActiveAssistantLang(explicitLang) {
  const candidate = explicitLang
    || (typeof window !== "undefined" && typeof window.getActiveLanguage === "function" && window.getActiveLanguage())
    || (typeof window !== "undefined" && window.__SEACHARTER_LANG__)
    || (typeof localStorage !== "undefined" && (localStorage.getItem("seacharter_lang") || localStorage.getItem("rodahmar_lang")))
    || (typeof getUILanguage === "function" ? getUILanguage() : "es");
  const str = String(candidate || "").toLowerCase();
  if (str.startsWith("fr")) return "fr";
  if (str.startsWith("en")) return "en";
  return "es";
}
Object.assign(MODULE_LABELS, MODULE_LABELS.es);

const icons = {
  assistant: `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 15.5c3.2-5.1 6.2-7.7 9-7.7 2.6 0 4.9 1.7 7 5.2" />
      <path d="M4 18.5c3.1-2 6-3 8.8-3 2.4 0 4.8.7 7.2 2.2" />
      <path d="M12 4v3.8" />
      <path d="m9.8 5.3 2.2-2 2.2 2" />
    </svg>`,
  send: `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m4 12 16-7-5.8 14-2.8-5.7L4 12Z" />
      <path d="m11.4 13.3 3.5-3.4" />
    </svg>`,
  microphone: `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M6.5 11.5a5.5 5.5 0 0 0 11 0" />
      <path d="M12 17v4" />
      <path d="M9 21h6" />
    </svg>`,
  speaker: `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M11 5 6.8 8.5H3.5v7h3.3L11 19V5Z" />
      <path d="M15 9a4.2 4.2 0 0 1 0 6" />
      <path d="M17.7 6.4a8 8 0 0 1 0 11.2" />
    </svg>`,
  speakerMuted: `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M11 5 6.8 8.5H3.5v7h3.3L11 19V5Z" />
      <path d="m15.5 9.5 5 5" />
      <path d="m20.5 9.5-5 5" />
    </svg>`,
    stop: `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="7" y="7" width="10" height="10" rx="2" />
    </svg>`,
  minimize: `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 12h12" />
    </svg>`,
  close: `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m7 7 10 10" />
      <path d="m17 7-10 10" />
    </svg>`,
  clip: `
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
    </svg>`,
};

let iaActiva = 'cerebro';

function getActiveMaritimeLanguage() {
  const rawLang = (typeof window !== 'undefined' && (window.__SEACHARTER_LANG__ || (typeof getActiveLanguage === 'function' ? getActiveLanguage() : null)))
    || (typeof localStorage !== 'undefined' && (localStorage.getItem('seacharter_lang') || localStorage.getItem('rodahmar_lang')))
    || (typeof getUILanguage === 'function' && getUILanguage()?.startsWith('en') ? 'en' : 'es');
  const l = String(rawLang).toLowerCase();
  if (l.startsWith('en')) return 'en';
  if (l.startsWith('fr')) return 'fr';
  return 'es';
}

function trChatText(text) {
  if (typeof window !== 'undefined' && typeof window.tr === 'function') {
    return window.tr(text, getActiveMaritimeLanguage());
  }
  return text;
}

if (typeof window !== 'undefined') {
  window.addEventListener('language:change', () => {
    updateAiUI(iaActiva);
  });
}

function updateAiUI(type) {
  iaActiva = type;
  const dot = document.getElementById('sea-assistant-dot');
  const title = document.getElementById('sea-assistant-title');
  const input = document.querySelector('.sca-input');
  
  if (!dot || !title || !input) return;

  if (type === 'cerebro') {
    dot.className = "sca-presence-dot w-2.5 h-2.5 rounded-full shrink-0 bg-[#6366f1]";
    title.textContent = "🧠 Cerebro.ia";
    input.placeholder = trChatText("Analizando con Data Bridge. Describe la carga...");
  } else {
    dot.className = "sca-presence-dot w-2.5 h-2.5 rounded-full shrink-0 bg-green-500";
    title.textContent = "🤖 Asistente Core";
    input.placeholder = trChatText("Haz una consulta rápida de fletamento...");
  }
}

function setActiveAgent(agent) {
  const normalized = String(agent || '').toLowerCase();
  if (normalized === 'core' || normalized === 'local' || normalized.includes('core') || normalized.includes('asistente')) {
    updateAiUI('local');
  } else {
    updateAiUI('cerebro');
  }
}

function setSelectedModel(model) {
  setActiveAgent(model);
}

function isTwinVesselRescueText(text) {
  if (typeof text !== "string") return false;
  return (
    text.includes("Alerta de Radar: Sin disponibilidad") ||
    text.includes("BARCO GEMELO") ||
    text.includes("Buque Gemelo") ||
    text.includes("Solución de Cotización (Buque Gemelo)")
  );
}

export function buildVesselRescueMessage(context = {}) {
  const ctx = context && typeof context === "object" ? context : {};
  const state = typeof window !== "undefined" ? (window.State || {}) : {};
  const pol = String(ctx.pol || ctx.polName || state.pol || "").trim();
  const pod = String(ctx.pod || ctx.podName || state.pod || "").trim();
  const tonnage = Number(ctx.tonnage || ctx.cargo_qty || ctx.cargoQty || state.cargoQty || state.tonnage || 0);
  const laydays = String(ctx.laydayStart || ctx.laydays || ctx.laycanStart || state.laydaysDate || state.laydays || "").trim();
  const cancelling = String(ctx.cancelling || ctx.laycanEnd || state.cancellingDate || state.cancelling || "").trim();

  let zoneText = "las zonas de POL y POD";
  if (pol && pod) {
    zoneText = `las zonas de POL (${pol}) y POD (${pod})`;
  } else if (pol) {
    zoneText = `la zona de POL (${pol}) y POD`;
  } else if (pod) {
    zoneText = `las zonas de POL y POD (${pod})`;
  }

  let laycanText = "tu *laycan*";
  if (laydays && cancelling && laydays !== cancelling) {
    laycanText = `tu *laycan* (${laydays} - ${cancelling})`;
  } else if (laydays) {
    laycanText = `tu *laycan* (${laydays})`;
  }

  let proformaText = "la proforma";
  if (Number.isFinite(tonnage) && tonnage > 0) {
    proformaText = `la proforma (${tonnage.toLocaleString("es-ES")} MT)`;
  }

  return `
⚠️ **Alerta de Radar: Sin disponibilidad en zona**
No hemos encontrado un barco operando en ${zoneText} que se ajuste a las fechas de ${laycanText}.

⚡ **Solución de Cotización (Buque Gemelo):**
Para que no paralices ${proformaText} y puedas cotizar a tu cliente con total precisión, te recomendamos utilizar un **BARCO GEMELO**.

💡 **Acción requerida:**
Abre el módulo **Data Bridge** en el panel lateral. La sesión se sincronizará automáticamente. Pídele a MADRE que localice el barco idóneo en la base de datos, revisa sus fotos verificadas y haz clic en "Calcular en Core PRO" para inyectar su IMO aquí.
`.trim();
}

export function isNoVesselsError(error) {
  if (!error) return false;
  if (typeof error === "object") {
    if (error.code === "NO_VESSELS_AVAILABLE" || error.type === "NO_VESSELS" || error.status === "empty") return true;
    if (error.noVessels === true || error.vesselsAvailable === false || error.hasAvailableVessels === false) return true;
    const msg = String(error.message || error.error || error.detail || "").toLowerCase();
    return (
      msg.includes("sin disponibilidad") ||
      msg.includes("no hemos encontrado") ||
      msg.includes("no hay buques") ||
      msg.includes("sin barcos") ||
      msg.includes("no viable vessels") ||
      msg.includes("no vessels available") ||
      msg.includes("vessel_validation_empty") ||
      msg.includes("vessel validation failed")
    );
  }
  if (typeof error === "string") {
    const s = error.toLowerCase();
    return (
      s.includes("sin disponibilidad") ||
      s.includes("no hemos encontrado") ||
      s.includes("no hay buques") ||
      s.includes("no viable vessels") ||
      s.includes("no vessels available")
    );
  }
  return false;
}

export async function evaluateVesselAvailability(context = {}) {
  const action = context.action || {};
  const actionResult = context.actionResult || {};
  const response = context.response || {};
  const p = action.payload || actionResult.payload || {};

  if (typeof window !== "undefined" && typeof window.checkVesselAvailabilityInZone === "function") {
    try {
      const customResult = await window.checkVesselAvailabilityInZone(context);
      if (customResult !== undefined) {
        if (customResult === false || customResult === null || (Array.isArray(customResult) && customResult.length === 0)) {
          return { hasViableVessels: false, vesselsCount: 0, status: "empty" };
        }
        if (typeof customResult === "object" && customResult.hasViableVessels === false) {
          return { hasViableVessels: false, vesselsCount: 0, status: "empty" };
        }
        if (typeof customResult === "object" && customResult.hasViableVessels === true) {
          return { hasViableVessels: true, vesselsCount: customResult.vesselsCount || 1, status: "available" };
        }
      }
    } catch (err) {
      console.warn("[AsistenteCore] Error en checkVesselAvailabilityInZone:", err);
    }
  }

  if (
    actionResult.hasAvailableVessels === false ||
    actionResult.vesselsAvailable === false ||
    response.hasAvailableVessels === false ||
    response.vesselsAvailable === false ||
    actionResult.noViableVessels === true ||
    response.noViableVessels === true
  ) {
    return { hasViableVessels: false, vesselsCount: 0, status: "empty" };
  }

  const directList = actionResult.vessels ?? actionResult.pairedMatches ?? actionResult.candidates ??
    response.vessels ?? response.availableVessels ?? response.pairedMatches ?? p.vessels ?? null;

  if (directList !== null) {
    if (!Array.isArray(directList) || directList.length === 0) {
      return { hasViableVessels: false, vesselsCount: 0, status: "empty" };
    }
    const viable = directList.filter((cand) => {
      if (cand?.laycanCompliant === false) return false;
      if (cand?.vesselOpenness?.laycanCompliant === false) return false;
      if (cand?.compatibilityScore !== undefined && cand.compatibilityScore <= 0) return false;
      return true;
    });
    if (viable.length === 0) {
      return { hasViableVessels: false, vesselsCount: 0, status: "empty" };
    }
    return { hasViableVessels: true, vesselsCount: viable.length, status: "available" };
  }

  if (typeof window !== "undefined" && window.CompatibilityModule) {
    const compCache = window.CompatibilityModule.cache;
    if (compCache && Array.isArray(compCache.pairedMatches)) {
      if (compCache.hasLiveCompatibleVessels === false || compCache.pairedMatches.length === 0) {
        return { hasViableVessels: false, vesselsCount: 0, status: "empty" };
      }
      const laycanCount = compCache.opennessSummary?.laycanCompliantCount;
      if (typeof laycanCount === "number" && laycanCount === 0) {
        return { hasViableVessels: false, vesselsCount: 0, status: "empty" };
      }
      if (compCache.topMatch) {
        return { hasViableVessels: true, vesselsCount: compCache.pairedMatches.length, status: "available" };
      }
    }
  }

  if (typeof window !== "undefined") {
    const liveFleet = (typeof window.getDensityReactiveVessels === "function" ? window.getDensityReactiveVessels() : null)
      || (Array.isArray(window.GlobalStore?.matchingVessels) ? window.GlobalStore.matchingVessels : null)
      || (Array.isArray(window.listaBarcos) ? window.listaBarcos : null);

    if (Array.isArray(liveFleet)) {
      if (liveFleet.length === 0 && (p.pol || window.State?.pol)) {
        return { hasViableVessels: false, vesselsCount: 0, status: "empty" };
      }
      if (liveFleet.length > 0) {
        const pol = String(p.pol || window.State?.pol || "").toLowerCase();
        const pod = String(p.pod || window.State?.pod || "").toLowerCase();
        if (pol || pod) {
          const matchingZoneAndLaycan = liveFleet.filter((v) => {
            const dest = String(v.destination || v.destino || "").toLowerCase();
            const zoneHit = (pol && dest.includes(pol)) || (pod && dest.includes(pod));
            const laycanHit = v.laycanCompliant === true || v.commercialTransit?.etaWithinLaycan === true || v.vesselOpenness?.laycanCompliant === true;
            return zoneHit && laycanHit;
          });
          if (matchingZoneAndLaycan.length === 0 && liveFleet.every(v => v.laycanCompliant === false || !v.destination)) {
            return { hasViableVessels: false, vesselsCount: 0, status: "empty" };
          }
        }
      }
    }
  }

  return { hasViableVessels: true, vesselsCount: 1, status: "default" };
}

let activeAgregarMensajeAsistente = null;

export function agregarMensajeAsistente(mensaje, options = {}) {
  if (typeof activeAgregarMensajeAsistente === "function") {
    return activeAgregarMensajeAsistente(mensaje, options);
  }
  if (typeof window !== "undefined" && typeof window.__internalAgregarMensajeAsistente === "function") {
    return window.__internalAgregarMensajeAsistente(mensaje, options);
  }
  if (typeof setActiveAgent === "function") {
    setActiveAgent("core");
  }
  return createMessage("assistant", mensaje, { aiType: "local", isRescue: true, ...options });
}

if (typeof window !== 'undefined') {
  window.setActiveAgent = setActiveAgent;
  window.setSelectedModel = setSelectedModel;
  window.updateAiUI = updateAiUI;
  window.buildVesselRescueMessage = buildVesselRescueMessage;
  window.evaluateVesselAvailability = evaluateVesselAvailability;
  window.isNoVesselsError = isNoVesselsError;
  window.agregarMensajeAsistente = agregarMensajeAsistente;
}

function createMessage(role, text, options = {}) {
  const isRescue = Boolean(options.isRescue || isTwinVesselRescueText(text));
  const message = document.createElement("article");
  message.className = `sca-message sca-message--${role}${options.error && !isRescue ? " sca-message--error" : ""}${isRescue ? " sca-message--rescue" : ""}`;
  message.dataset.role = role;
  message.dataset.messageText = String(text || "");

  let chivatoHTML = '';
  if (role === "assistant" && (!options.error || isRescue)) {
    if (options.aiType === 'cerebro' && !isRescue) {
      chivatoHTML = `<div style="font-size: 10px; font-weight: 600; color: #6366f1; margin-bottom: 4px; padding-left: 4px;">🧠 Cerebro.ia (Data Bridge)</div>`;
    } else if (options.aiType === 'local' || isRescue) {
      chivatoHTML = `<div style="font-size: 10px; font-weight: 600; color: #10b981; margin-bottom: 4px; padding-left: 4px;">🤖 Asistente Core</div>`;
    }
  }

  if (chivatoHTML) {
    const chivatoWrapper = document.createElement("div");
    chivatoWrapper.innerHTML = chivatoHTML;
    message.appendChild(chivatoWrapper.firstElementChild);
  }

  const bubble = document.createElement("div");
  bubble.className = "sca-bubble p-3 rounded-xl break-words text-[13px]";
  if ((role === "assistant" && !options.error) || (role === "assistant" && isRescue)) {
    bubble.classList.add("sca-markdown");
    bubble.innerHTML = DOMPurify.sanitize(marked.parse(text, {
      async: false,
      breaks: true,
      gfm: true,
    }));
    bubble.querySelectorAll("a[href]").forEach((link) => {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    });

    if (isRescue) {
      const ctaBtn = document.createElement("button");
      ctaBtn.type = "button";
      ctaBtn.className = "sca-cta-databridge-btn";
      ctaBtn.innerHTML = `<span>🌉</span> <span>Abrir Data Bridge</span>`;
      ctaBtn.setAttribute("aria-label", "Abrir módulo Data Bridge en el panel lateral");
      ctaBtn.addEventListener("click", () => {
        if (typeof window !== "undefined") {
          const directBtn = document.getElementById("btn-toggle-databridge") || document.getElementById("btn-open-databridge-direct");
          if (directBtn) {
            directBtn.click();
          } else if (typeof window.openDataBridge === "function") {
            window.openDataBridge();
          } else {
            window.dispatchEvent(new CustomEvent("seacharter:open-databridge"));
          }
        }
      });
      bubble.appendChild(ctaBtn);
    }
  } else {
    bubble.textContent = text;
  }
  
  message.appendChild(bubble);

  if (options.meta) {
    const meta = document.createElement("span");
    meta.className = "sca-meta";
    meta.textContent = options.meta;
    message.appendChild(meta);
  }

  return message;
}

function collectConversationHistory(historyElement) {
  return Array.from(historyElement?.querySelectorAll?.("[data-role][data-message-text]") || [])
    .filter((message) => message.dataset.thinking !== "true")
    .slice(-12)
    .map((message) => ({
      role: message.dataset.role === "assistant" ? "assistant" : "user",
      content: String(message.dataset.messageText || "").trim(),
    }))
    .filter((entry) => entry.content);
}

function sanitizeAiText(value, maxLength = AI_DATA_TEXT_MAX_CHARS) {
  const text = String(value ?? "").trim();
  if (/^data:[^;]+;base64,/i.test(text)) return "[contenido binario omitido]";
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

function sanitizeAiScalar(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "boolean" || value === null) return value;
  if (typeof value === "string") return sanitizeAiText(value);
  return undefined;
}

function pickAiFields(source, fieldNames) {
  const record = source && typeof source === "object" && !Array.isArray(source) ? source : {};
  return Object.fromEntries(fieldNames.flatMap((fieldName) => {
    const value = sanitizeAiScalar(record[fieldName]);
    return value === undefined ? [] : [[fieldName, value]];
  }));
}

function sanitizeAiContextValue(value, maxDepth = 4, visited = new WeakSet()) {
  if (value === null || value === undefined) return value;
  const valType = typeof value;
  if (valType === "number") return Number.isFinite(value) ? value : null;
  if (valType === "boolean") return value;
  if (valType === "string") {
    if (/^data:[^;]+;base64,/i.test(value)) return "[contenido binario omitido]";
    return value.length > AI_USER_CONTEXT_MAX_CHARS ? `${value.slice(0, AI_USER_CONTEXT_MAX_CHARS)}…` : value;
  }
  if (valType === "function" || valType === "symbol") return undefined;
  if (value instanceof Date) return value.toISOString();

  // Descartar nodos del DOM o instancias complejas de interfaz
  if (typeof Node !== "undefined" && value instanceof Node) return undefined;
  if (typeof Element !== "undefined" && value instanceof Element) return undefined;
  if (value && typeof value === "object" && (value.nodeType || value.ownerDocument)) return undefined;

  if (maxDepth <= 0) return Array.isArray(value) ? [] : {};
  if (visited.has(value)) return undefined;
  visited.add(value);

  if (Array.isArray(value)) {
    const arr = [];
    const limit = Math.min(value.length, 50);
    for (let i = 0; i < limit; i++) {
      const sanitized = sanitizeAiContextValue(value[i], maxDepth - 1, visited);
      if (sanitized !== undefined) arr.push(sanitized);
    }
    return arr;
  }

  const result = {};
  const entries = Object.entries(value);
  const limit = Math.min(entries.length, 60);
  for (let i = 0; i < limit; i++) {
    const [key, val] = entries[i];
    if (typeof key === "string" && (key.startsWith("_") || key === "element" || key === "dom" || key === "map")) continue;
    try {
      const sanitized = sanitizeAiContextValue(val, maxDepth - 1, visited);
      if (sanitized !== undefined) {
        result[key] = sanitized;
      }
    } catch {
      // Ignorar posibles getters dinámicos defectuosos
    }
  }
  return result;
}

function safeStringifyPayload(payload) {
  const visited = new WeakSet();
  return JSON.stringify(payload, (_key, entry) => {
    if (typeof entry === "function" || typeof entry === "symbol") return undefined;
    if (entry && typeof entry === "object") {
      if (typeof Node !== "undefined" && entry instanceof Node) return undefined;
      if (typeof Element !== "undefined" && entry instanceof Element) return undefined;
      if (entry.nodeType || entry.ownerDocument) return undefined;
      if (visited.has(entry)) return undefined;
      visited.add(entry);
    }
    return entry;
  });
}

function sanitizePayloadForAI(payload = {}) {
  const calculationData = payload.CalculationData && typeof payload.CalculationData === "object"
    ? payload.CalculationData
    : {};
  const marketData = payload.MarketData && typeof payload.MarketData === "object"
    ? payload.MarketData
    : {};
  const conversationHistory = Array.isArray(payload.ConversationHistory)
    ? payload.ConversationHistory
    : [];

  return {
    CalculationData: {
      ...pickAiFields(calculationData, ["generatedAt"]),
      activeCalculator: pickAiFields(calculationData.activeCalculator, ["id", "name"]),
      route: pickAiFields(calculationData.route, ["pol", "pod", "ballastPort", "distanceNm", "laycanStart", "laycanEnd"]),
      cargo: pickAiFields(calculationData.cargo, ["tonnes", "type", "packaging", "stowageFactor", "tolerancePercent"]),
      operations: pickAiFields(calculationData.operations, [
        "loadingMethod",
        "dischargeMethod",
        "loadingRateTonnesDay",
        "dischargeRateTonnesDay",
        "loadingLaytime",
        "dischargeLaytime",
        "totalDays",
        "portDays",
        "ballastSpeedKnots",
        "ladenSpeedKnots",
      ]),
      commercial: pickAiFields(calculationData.commercial, [
        "freightBuyUsdTon",
        "freightSellUsdTon",
        "breakEvenUsdTon",
        "tceUsdDay",
        "ownerMarginPercent",
        "chartererMarginPercent",
        "commissionPercent",
      ]),
    },
    MarketData: {
      ...pickAiFields(marketData, ["generatedAt", "bdi"]),
      bunkers: pickAiFields(marketData.bunkers, ["region", "vlsfoUsdTon", "ifo380UsdTon", "mgoUsdTon"]),
      carbon: pickAiFields(marketData.carbon, ["euAllowanceEurTon", "etsRouteFactor"]),
      freightBenchmarks: pickAiFields(marketData.freightBenchmarks, ["fleteCalculado", "ofertaCliente", "spot", "coa", "backhaul"]),
      aisFreightRates: pickAiFields(marketData.aisFreightRates, ["fair", "standard", "offmarket"]),
    },
    UserContext: sanitizeAiText(payload.UserContext, AI_USER_CONTEXT_MAX_CHARS),
    ConversationHistory: conversationHistory
      .slice(-AI_HISTORY_LIMIT)
      .map((entry) => ({
        role: entry?.role === "assistant" ? "assistant" : "user",
        content: sanitizeAiText(entry?.content, AI_HISTORY_MESSAGE_MAX_CHARS),
      }))
      .filter((entry) => entry.content),
    uiLanguage: payload.uiLanguage || (typeof getUILanguage === "function" ? getUILanguage() : "es-ES"),
  };
}

function createThinkingMessage() {
  const message = document.createElement("article");
  message.className = "sca-message sca-message--assistant";
  message.dataset.thinking = "true";
  message.innerHTML = `
    <div class="sca-bubble sca-thinking p-3 rounded-xl break-words text-[13px]" role="status">
      <span>El asistente está pensando</span>
      <span class="sca-thinking-dots" aria-hidden="true"><span></span><span></span><span></span></span>
    </div>`;
  return message;
}

function isSimulationQuery(mensaje) {
  const msgLower = (mensaje || "").toLowerCase();
  const simulationKeywords = ['transportar', 'viaje', 'cotizar', 'simular', 'calcular ruta', 'flete'];
  const tieneToneladas = /\b\d+(\.\d+)?\s*(mt|tn|tons|toneladas)\b/.test(msgLower);
  const tieneRuta = msgLower.includes('desde') && (msgLower.includes('a ') || msgLower.includes('hasta '));
  if (tieneToneladas && tieneRuta) return true;
  return simulationKeywords.some(keyword => msgLower.includes(keyword));
}

function getActiveAssistantEndpoint() {
  if (iaActiva === 'cerebro') {
    return DEFAULT_CEREBRO_IA_ENDPOINT;
  }
  return DEFAULT_CHAT_ASSISTANT_ENDPOINT;
}

async function requestAssistantResponse(userText, historyElement, signal, attachedFiles = []) {
  const localUpdates = attachedFiles.length === 0 ? parseCalculatorInputCommand(userText) : null;
  if (localUpdates) {
    // Resolve assignments before simulation keywords, agent switching or network calls.
    const missingField = localUpdates.find((action) => !findActionableAiField(action.field));
    if (missingField) {
      return { local: true, respuesta: "No encuentro ese input de la calculadora. Abre la calculadora e inténtalo de nuevo." };
    }
    for (const action of localUpdates) executeActionableAiUpdate(action);
    return { local: true, respuesta: `Valores actualizados en la calculadora: ${localUpdates.map((action) => action.value).join(", ")}.` };
  }

  const historial = collectConversationHistory(historyElement);
  const rawLang = (typeof window !== 'undefined' && (window.__SEACHARTER_LANG__ || (typeof getActiveLanguage === 'function' ? getActiveLanguage() : null)))
    || (typeof localStorage !== 'undefined' && (localStorage.getItem('seacharter_lang') || localStorage.getItem('rodahmar_lang')))
    || (getUILanguage()?.startsWith('en') ? 'en' : 'es');
  const activeLang = String(rawLang).toLowerCase().startsWith('en') ? 'en' : (String(rawLang).toLowerCase().startsWith('es') ? 'es' : rawLang);
  const uiLanguage = activeLang;
  
  const requestPayload = {
    CalculationData: collectCalculationData(),
    MarketData: collectMarketData(),
    UserContext: userText,
    ConversationHistory: historial,
    uiLanguage: activeLang,
    lang: activeLang,
  };

  if (attachedFiles.length > 0 || (iaActiva === 'local' && isSimulationQuery(userText))) {
    if (typeof updateAiUI === 'function') updateAiUI('cerebro');
  }

  const endpointUrl = getActiveAssistantEndpoint();
  let response;

  try {
    const activeSessionVessel = typeof getActiveSessionVessel === "function" ? getActiveSessionVessel() : null;
    if (attachedFiles.length > 0) {
      const formData = new FormData();
      const sanitized = sanitizePayloadForAI(requestPayload);
      if (activeSessionVessel) {
        sanitized.activeVessel = activeSessionVessel;
        sanitized.sessionVessel = activeSessionVessel;
      }
      sanitized.uiLanguage = activeLang;
      sanitized.lang = activeLang;
      formData.append("body", JSON.stringify(sanitized));
      formData.append("uiLanguage", activeLang);
      formData.append("lang", activeLang);

      attachedFiles.forEach((file, index) => {
        formData.append(`documento_${index}`, file);
      });

      response = await fetch(endpointUrl, {
        method: "POST",
        headers: { "X-Maritime-Lang": activeLang },
        body: formData,
        signal,
      });
    } else {
      const sanitizedPayload = sanitizePayloadForAI(requestPayload);
      if (activeSessionVessel) {
        sanitizedPayload.activeVessel = activeSessionVessel;
        sanitizedPayload.sessionVessel = activeSessionVessel;
      }
      sanitizedPayload.contexto = sanitizeAiContextValue(collectChatContext());
      if (sanitizedPayload.contexto && typeof sanitizedPayload.contexto === "object") {
        sanitizedPayload.contexto.uiLanguage = activeLang;
        sanitizedPayload.contexto.lang = activeLang;
      }
      sanitizedPayload.mensaje = userText;
      sanitizedPayload.uiLanguage = activeLang;
      sanitizedPayload.lang = activeLang;

      response = await fetch(endpointUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Maritime-Lang": activeLang,
        },
        body: JSON.stringify(sanitizedPayload),
        signal,
      });
    }
  } catch (error) {
    console.error("❌ [Cerebro.ia/API] Error durante fetch", {
      endpointUrl,
      error,
    });
    throw error;
  }
  
  const responseText = await response.text();
  let payload = null;
  console.group("🧠 [Cerebro.ia/API] Respuesta recibida");
  console.log("Endpoint solicitado:", endpointUrl);
  console.log("Estado HTTP:", response.status, response.statusText, "ok:", response.ok);
  console.log("Respuesta cruda de la API:", responseText);
  try {
    payload = responseText ? JSON.parse(responseText) : null;
    console.log("JSON parseado:", payload);
  } catch (error) {
    console.error("No se pudo parsear la respuesta como JSON; se conserva el texto crudo.", error);
    payload = responseText;
  }
  console.log("Propiedad action recibida:", payload?.action ?? payload?.data?.action ?? null);
  console.log("Payload de acción recibido:", payload?.payload ?? payload?.data?.payload ?? null);
  console.groupEnd();
  if (!response.ok || payload?.success === false) {
    console.error("❌ [Cerebro.ia/API] Respuesta marcada como error", payload);
    throw new Error(payload?.error || "No pude conectar con el asistente en este momento.");
  }
  return normalizeDataBridgeAssistantResponse(payload, userText);
}

export function getActiveSessionVessel() {
  if (typeof window !== "undefined" && window.__ACTIVE_SESSION_VESSEL__) {
    const v = window.__ACTIVE_SESSION_VESSEL__;
    const imo = String(v.imo || v.imo_number || v.imoNumber || "").replace(/\D/g, "");
    if (imo.length === 7) {
      const rawName = String(v.vesselName || v.vessel_name || v.name || "").trim();
      const vesselName = rawName && rawName.toUpperCase() !== "TBN" && rawName.toUpperCase() !== "TBA"
        ? rawName
        : `Buque (IMO ${imo})`;
      return {
        imo,
        vesselName,
        source: v.source || "DataBridge"
      };
    }
  }

  const store = (typeof window !== "undefined" && window.GlobalStore) || {};
  const state = (typeof window !== "undefined" && window.State) || {};
  const voyageDraft = (typeof window !== "undefined" && window.VoyageDraftStore?.getState?.()?.draft?.vessel) || {};
  const calcVessel = store.calculatorVessel || store.activeVessel || {};
  const pdaPending = (typeof window !== "undefined" && window.pendingPdaVesselConfirmation?.actual) || {};

  const imoInput = typeof document !== "undefined"
    ? (document.getElementById("vessel-identity-imo")?.value || document.getElementById("imo")?.value || "")
    : "";
  const nameInput = typeof document !== "undefined"
    ? (document.getElementById("nombre-buque-calculadora")?.value || document.getElementById("vessel-name")?.value || "")
    : "";

  let rawImo = String(
    state.imo ||
    calcVessel.imo ||
    calcVessel.imo_number ||
    pdaPending.imo ||
    pdaPending.imo_number ||
    voyageDraft.imo ||
    imoInput ||
    ""
  ).replace(/\D/g, "");

  let rawName = String(
    state.vesselName ||
    state.vessel ||
    calcVessel.vessel_name ||
    calcVessel.vesselName ||
    pdaPending.vessel_name ||
    pdaPending.vesselName ||
    voyageDraft.vesselName ||
    voyageDraft.name ||
    nameInput ||
    ""
  ).trim();

  let source = calcVessel.source || store.activeVesselSource || "DataBridge";

  // Subtitle fallback: #pda-vessel-confirmation-subtitle
  if (rawImo.length !== 7 && typeof document !== "undefined") {
    const subtitleEl = document.getElementById("pda-vessel-confirmation-subtitle");
    const subText = subtitleEl?.textContent || "";
    const imoMatch = subText.match(/IMO\s*(\d{7})/i);
    if (imoMatch) {
      rawImo = imoMatch[1];
      const parts = subText.split("·");
      if (parts[0] && !rawName) {
        rawName = parts[0].trim();
      }
      source = "DataBridge";
    }
  }

  if (rawImo.length === 7) {
    const vesselName = rawName && rawName.toUpperCase() !== "TBN" && rawName.toUpperCase() !== "TBA"
      ? rawName
      : `Buque (IMO ${rawImo})`;
    return {
      imo: rawImo,
      vesselName,
      source
    };
  }
  return null;
}

export function reconcileCerebroImoText(text, promptText = "", sessionVessel = null) {
  if (!text || typeof text !== "string") return text;
  const activeVessel = sessionVessel || (typeof getActiveSessionVessel === "function" ? getActiveSessionVessel() : null);
  const promptHasImo = /\b\d{7}\b/.test(promptText);

  const imoLineRegex = /[✅☑️✔•*-]*\s*(?:Inyectar\s+)?IMO(?:\s*OK)?:\s*No detectado(?:[^\n\r]*)/i;

  if (imoLineRegex.test(text)) {
    if (!promptHasImo && activeVessel?.imo) {
      const vesselLabel = activeVessel.vesselName && activeVessel.vesselName.toUpperCase() !== "TBN" && activeVessel.vesselName.toUpperCase() !== "TBA"
        ? activeVessel.vesselName
        : `IMO ${activeVessel.imo}`;
      return text.replace(imoLineRegex, `✅ Buque en sesión: ${vesselLabel} (IMO ${activeVessel.imo})`);
    }
    if (!promptHasImo && !activeVessel?.imo) {
      return text.replace(imoLineRegex, "Inyectar IMO OK: No detectado (estimación con buque genérico)");
    }
  }

  return text;
}

function captureH18CerebroData(payload) {
  if (typeof window === "undefined" || !payload || typeof payload !== "object") return;
  window.State = window.State || {};
  const packingList = payload?.h18_packing_list
    ?? payload?.payload?.h18_packing_list
    ?? payload?.data?.h18_packing_list
    ?? payload?.data?.payload?.h18_packing_list;

  const projectPlan = payload?.h18_project_cargo_plan
    ?? payload?.payload?.h18_project_cargo_plan
    ?? payload?.data?.h18_project_cargo_plan
    ?? payload?.data?.payload?.h18_project_cargo_plan;

  if (packingList !== undefined && packingList !== null) {
    window.State.h18_packing_list = packingList;
  }
  if (projectPlan !== undefined && projectPlan !== null) {
    window.State.h18_project_cargo_plan = projectPlan;
  }
}

if (typeof window !== "undefined") {
  window.captureH18CerebroData = captureH18CerebroData;
}

function normalizeDataBridgeAssistantResponse(payload, promptText = "") {
  console.group("🔎 [Cerebro.ia/Normalización] Evaluando respuesta");
  console.log("Objeto completo:", payload);
  captureH18CerebroData(payload);
  const candidateKeys = ["informe", "reply", "message", "respuesta", "response", "answer", "content", "result"];
  candidateKeys.forEach((key) => {
    if (typeof payload?.[key] === "string") {
      payload[key] = reconcileCerebroImoText(payload[key], promptText);
    }
    if (typeof payload?.data?.[key] === "string") {
      payload.data[key] = reconcileCerebroImoText(payload.data[key], promptText);
    }
  });
  const candidates = [
    payload?.informe,
    payload?.reply,
    payload?.message,
    payload?.respuesta,
    payload?.response,
    payload?.answer,
    payload?.content,
    payload?.result,
    payload?.data?.informe,
    payload?.data?.reply,
    payload?.data?.message,
    payload?.data?.respuesta,
    payload?.data?.response,
    payload?.data?.answer,
    payload?.data?.content,
    payload?.data?.result,
    typeof payload === "string" ? payload : null,
  ];
  let respuesta = candidates.find((candidate) => typeof candidate === "string" && candidate.trim());
  if (respuesta) {
    respuesta = reconcileCerebroImoText(respuesta, promptText);
  }
  const rawAction = payload?.action ?? payload?.data?.action ?? null;
  const actionPayload = payload?.payload ?? payload?.data?.payload ?? null;
  const projectCargoCandidate = payload?.projectCargo || payload?.data?.projectCargo || payload?.payload?.projectCargo || payload?.data?.payload?.projectCargo;
  let effectiveAction = typeof rawAction === "string"
    ? { action: rawAction, payload: actionPayload || {} }
    : rawAction && typeof rawAction === "object" && actionPayload && !rawAction.payload
      ? { ...rawAction, payload: actionPayload }
      : rawAction;

  const ritmoCargaCandidate = payload?.ritmo_carga ?? payload?.data?.ritmo_carga ?? payload?.payload?.ritmo_carga ?? payload?.data?.payload?.ritmo_carga ?? payload?.loading_rate ?? payload?.loadingRate;
  const ritmoDescargaCandidate = payload?.ritmo_descarga ?? payload?.data?.ritmo_descarga ?? payload?.payload?.ritmo_descarga ?? payload?.data?.payload?.ritmo_descarga ?? payload?.discharge_rate ?? payload?.dischargeRate;

  if (!effectiveAction && (projectCargoCandidate || ritmoCargaCandidate || ritmoDescargaCandidate)) {
    effectiveAction = { action: 'update_fields', payload: { ...(actionPayload || {}) } };
  }
  if (effectiveAction && effectiveAction.payload) {
    if (projectCargoCandidate && !effectiveAction.payload.projectCargo) {
      effectiveAction.payload.projectCargo = projectCargoCandidate;
    }
    if (ritmoCargaCandidate && !effectiveAction.payload.ritmo_carga) {
      effectiveAction.payload.ritmo_carga = ritmoCargaCandidate;
    }
    if (ritmoDescargaCandidate && !effectiveAction.payload.ritmo_descarga) {
      effectiveAction.payload.ritmo_descarga = ritmoDescargaCandidate;
    }
  }

  if (payload?.accion_ui === "renderizar_auditoria_dss" || payload?.data?.accion_ui === "renderizar_auditoria_dss") {
    if (typeof window !== "undefined" && typeof window.renderizarAuditoriaDss === "function") {
      window.renderizarAuditoriaDss(payload?.data || payload);
    }
  }

  console.log("Texto de respuesta seleccionado:", respuesta || null);
  console.log("Acción normalizada:", effectiveAction);
  console.log("Payload normalizado:", effectiveAction?.payload || actionPayload);
  if (!respuesta) {
    console.error("La respuesta no contiene ninguna propiedad textual utilizable.", payload);
    console.groupEnd();
    throw new Error("Data Bridge no devolvió una respuesta analítica para el chat.");
  }
  const cargoVisualAnalysis = payload?.cargoVisualAnalysis
    ?? payload?.payload?.cargoVisualAnalysis
    ?? payload?.data?.cargoVisualAnalysis
    ?? payload?.data?.payload?.cargoVisualAnalysis;

  const h18AutoFill = payload?.h18AutoFill
    ?? payload?.payload?.h18AutoFill
    ?? payload?.data?.h18AutoFill
    ?? payload?.data?.payload?.h18AutoFill;

  const normalizedResponse = {
    success: true,
    respuesta,
    action: effectiveAction,
    ...(cargoVisualAnalysis ? { cargoVisualAnalysis } : {}),
    ...(h18AutoFill ? { h18AutoFill } : {}),
  };
  console.log("Respuesta entregada al chat:", normalizedResponse);
  console.groupEnd();
  return normalizedResponse;
}

const ACTIONABLE_AI_JSON_BLOCK = /```json\s*(\{[\s\S]*?\})\s*```/i;
const processedUpdateFieldsActions = new WeakSet();
let updateFieldsActionInProgress = false;
const ACTIONABLE_AI_FIELD_IDS = Object.freeze({
  pol_rate: "rate-load",
  rate_pol: "rate-load",
  loading_rate: "rate-load",
  load_rate: "rate-load",
  ritmo_carga: "rate-load",
  pod_rate: "rate-disch",
  rate_pod: "rate-disch",
  discharge_rate: "rate-disch",
  disch_rate: "rate-disch",
  ritmo_descarga: "rate-disch",
  freight_rate: "freight-rate",
  cargo_qty: "cargo-qty",
  cargo_quantity: "cargo-qty",
  sea_bunker_price: "price-sea",
  port_bunker_price: "price-port",
  owner_margin: "margin-owner",
  charterer_margin: "margin-charterer",
  commission_percent: "commission-pct",
});

function normalizeActionFieldName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function isDraftEmailAction(candidate) {
  // El borrador de correo se extrae igual que el resto de acciones para que su JSON
  // nunca quede visible en el chat y viaje entero al modal de revisión humana.
  const name = candidate?.action || candidate?.intent || candidate?.type || candidate?.name;
  return String(name || "").trim().toUpperCase() === "DRAFT_EMAIL";
}

function findActionableAiJsonObject(responseText) {
  const text = String(responseText || "");
  for (let start = 0; start < text.length; start += 1) {
    if (text[start] !== "{") continue;

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let end = start; end < text.length; end += 1) {
      const character = text[end];
      if (inString) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') {
        inString = true;
        continue;
      }
      if (character === "{") depth += 1;
      if (character !== "}") continue;

      depth -= 1;
      if (depth !== 0) continue;
      const rawJson = text.slice(start, end + 1);
      try {
        const parsed = JSON.parse(rawJson);
        if (["update_field", "calculate_route", "fill_complete_form", "update_fields", "search_vessel", "LOCATE_VESSEL", "renderizar_auditoria_dss"].includes(parsed?.action)
          || parsed?.accion_ui === "renderizar_auditoria_dss"
          || isDraftEmailAction(parsed)) {
          return { action: parsed, start, end: end + 1 };
        }
      } catch (error) {
        console.error("❌ [Cerebro.ia/Parser] JSON inline inválido", { rawJson, error });
      }
      break;
    }
  }
  return null;
}

function extractActionableAiResponse(responseText) {
  const originalText = String(responseText || "");
  const jsonBlock = originalText.match(ACTIONABLE_AI_JSON_BLOCK);
  if (jsonBlock) {
    try {
      const action = JSON.parse(jsonBlock[1]);
      if (["update_field", "calculate_route", "fill_complete_form", "update_fields", "search_vessel", "LOCATE_VESSEL", "renderizar_auditoria_dss"].includes(action?.action)
        || action?.accion_ui === "renderizar_auditoria_dss"
        || isDraftEmailAction(action)) {
        return {
          visibleText: originalText.replace(jsonBlock[0], "").trim(),
          action,
        };
      }
    } catch (error) {
      console.error("❌ [Cerebro.ia/Parser] Bloque JSON inválido", {
        rawJson: jsonBlock[1],
        error,
      });
    }
  }

  const inlineJson = findActionableAiJsonObject(originalText);
  if (!inlineJson) return { visibleText: originalText, action: null };

  return {
    visibleText: `${originalText.slice(0, inlineJson.start)}${originalText.slice(inlineJson.end)}`.trim(),
    action: inlineJson.action,
  };
}

function findActionableAiField(fieldName) {
  const normalizedField = normalizeActionFieldName(fieldName);
  const mappedId = ACTIONABLE_AI_FIELD_IDS[normalizedField];
  if (mappedId) return document.getElementById(mappedId);

  const normalizedId = normalizedField.replace(/_/g, "-");
  const directMatch = document.getElementById(normalizedId);
  if (directMatch) return directMatch;

  return Array.from(document.querySelectorAll("input, select, textarea")).find((element) => (
    [element.id, element.getAttribute("name"), element.dataset.field]
      .some((candidate) => normalizeActionFieldName(candidate) === normalizedField)
  )) || null;
}

async function selectActionableAiWpiRoute(pol, pod) {
  if (typeof window.selectFirstWpiAutocompleteMatch !== 'function') {
    throw new Error('El selector validado de puertos todavía no está disponible.');
  }

  const selectPort = async (inputId, query) => {
    const result = await window.selectFirstWpiAutocompleteMatch(inputId, query);
    if (!result) throw new Error(`No se encontró un puerto validado para "${query}".`);

    const latitude = Number(result.lat);
    const longitude = Number(result.lon);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw new Error(`El puerto "${query}" no devolvió coordenadas válidas.`);
    }

    return {
      source: 'DATALASTIC',
      officialLabel: result.label,
      name: result.placeName,
      countryCode: result.countryCode,
      latitude,
      longitude,
      uuid: result.uuid || result.port?.uuid || '',
      unlocode: result.unlocode || result.port?.unlocode || '',
      indexNo: result.indexNo || result.port?.indexNo || null,
      maxOperationalDraftMeters: Number(result.maxOperationalDraftMeters) || 0,
      maxVesselLengthLabel: result.maxVesselLengthLabel || 'N/A',
      engineeringSource: result.engineeringSource || 'N/A',
      depthCode: result.depthCode || '',
      cargoDepth: result.cargoDepth || '',
      channelDepth: result.channelDepth || '',
    };
  };

  const selectedPol = await selectPort('port-pol', String(pol || '').trim());
  const selectedPod = await selectPort('port-pod', String(pod || '').trim());
  return { pol: selectedPol, pod: selectedPod };
}

export function unlockAndStabilizePodInputs(explicitDischargeRate) {
  const podSelectors = [
    "#rate-disch",
    "#discharge-rate",
    "#gc-laytime-disch-val",
    "#input-dischargeRate",
    "#disch-rate",
    "#rate-discharge",
    "#input-dischRate",
    '[name="rate-disch"]',
    '[name="discharge-rate"]',
    ".rate-disch",
    ".discharge-rate"
  ];

  const elements = new Set();
  podSelectors.forEach((sel) => {
    try {
      document.querySelectorAll(sel).forEach((el) => elements.add(el));
    } catch (_) {}
  });

  const numRate = Number(explicitDischargeRate);
  const isValidRate = Number.isFinite(numRate) && numRate > 0;

  elements.forEach((input) => {
    if (!input) return;
    input.readOnly = false;
    input.disabled = false;
    input.removeAttribute("readonly");
    input.removeAttribute("disabled");
    input.setAttribute("aria-readonly", "false");
    input.dataset.manualOverride = "true";
    input.dataset.draftCalcMode = "manual";
    input.dataset.podCalcMode = "manual";
    delete input.dataset.autoMetodoDescarga;
    delete input.dataset.autoCalculo;
    delete input.dataset.autoMetodo;
    delete input.dataset.frozen;
    delete input.dataset.calculoAutomatico;
    if (isValidRate) {
      input.value = String(numRate);
    }
  });

  if (typeof window !== "undefined") {
    window.setRitmoMode?.("manual", "pod", { commit: true, deferCalculations: true });
    if (typeof window.setRitmoManualIndicator === "function") {
      window.setRitmoManualIndicator("pod", true);
    }
    if (window.State) {
      window.State.ritmoMode_pod = "manual";
      window.State.podCalcMode = "manual";
      if (isValidRate) {
        window.State.dischRate = numRate;
        window.State.dischargeRate = numRate;
        window.State.ratePOD = numRate;
        window.State.ritmoRealPod = numRate;
        window.State.ritmo_descarga = numRate;
      }
    }
  }
}

function executeActionableAiUpdate(action) {
  if (action?.action !== "update_field") return false;
  const numericValue = Number(action.value);
  if (!Number.isFinite(numericValue)) return false;

  const field = findActionableAiField(action.field);
  if (!field) return false;

  const isPodField = field.id === "rate-disch" || field.id === "discharge-rate" || field.id === "gc-laytime-disch-val" || field.id === "input-dischargeRate";
  const isPolField = field.id === "rate-load" || field.id === "loading-rate" || field.id === "gc-laytime-load-val" || field.id === "load-rate";

  if (isPolField || isPodField) {
    const side = isPodField ? "pod" : "pol";
    window.setRitmoMode?.("manual", side, { commit: true, deferCalculations: true });
    field.readOnly = false;
    field.disabled = false;
    field.removeAttribute("readonly");
    field.removeAttribute("disabled");
    field.setAttribute("aria-readonly", "false");
    field.dataset.manualOverride = "true";
    field.dataset.draftCalcMode = "manual";
    if (side === "pod") {
      field.dataset.podCalcMode = "manual";
      delete field.dataset.autoMetodoDescarga;
      delete field.dataset.autoCalculo;
      delete field.dataset.autoMetodo;
      delete field.dataset.frozen;
      delete field.dataset.calculoAutomatico;
      unlockAndStabilizePodInputs(numericValue);
    }
  }

  field.value = String(numericValue);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
  if (field.id === "rate-load" || field.id === "rate-disch" || isPodField || isPolField) window.recalcularDiasPuerto?.();
  window.runEngine?.();
  window.dispatchEvent(new CustomEvent("sea-assistant:field-updated", {
    detail: { field: normalizeActionFieldName(action.field), value: numericValue, inputId: field.id },
  }));
  return true;
}

function clickActionableAiFinalValidationButton() {
  const buttons = Array.from(document.querySelectorAll("button")).filter(b => !b.closest('#broker-desk-root'));
  const normalizeButtonText = (button) => String(button?.textContent || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
  const isAvailable = (button) => !button.disabled && button.getAttribute("aria-disabled") !== "true";
  const validationButton = buttons.find((button) => (
    isAvailable(button) && normalizeButtonText(button).includes("VALIDAR ESPECIFICACIONES")
  ));

  if (!validationButton) {
    console.warn("[Cerebro.ia/update_fields] No se encontró el botón disponible VALIDAR ESPECIFICACIONES.");
    return false;
  }

  validationButton.click();
  return true;
}

const TAXONOMY_TRANSLATION_DICTIONARY = [
    {
        matcher: /big\s*bags?|jumbo|sacos?|ensacado/i,
        category: "Carga Unitizada / Envasada",
        product: "Big Bags (Minerales/Cemento)",
        loadingMethod: "Big Bags - Grúa Barco",
        dischargeMethod: "Big Bags - Grúa Barco",
        polCode: "big_bags_barco",
        podCode: "big_bags_barco"
    },
    {
        matcher: /palet|palets|pallet|pallets|paletizad[ao]|paletizado|paletizada/i,
        category: "Carga Unitizada / Envasada",
        product: "Carga Paletizada",
        loadingMethod: "Paletizado - Grúa Barco",
        dischargeMethod: "Paletizado - Grúa Barco",
        polCode: "paletizado_barco",
        podCode: "paletizado_barco"
    },
    {
        matcher: /break[ _-]?bulk|piezas?\s*(sueltas?|especiales?|de\s*proyecto)|heavy\s*lift|carga\s*de\s*proyecto|aerogenerador|transformador|yate/i,
        category: "Carga de Proyecto (Breakbulk)",
        product: "Piezas Especiales / Maquinaria",
        loadingMethod: "Hierro/Acero - Grúa Barco",
        dischargeMethod: "Hierro/Acero - Grúa Barco",
        polCode: "hierro_acero_barco",
        podCode: "hierro_acero_barco"
    },
    {
        matcher: /granel|bulk|free\s*flow/i,
        category: "Minerales y Construcción",
        product: "Cemento a granel",
        loadingMethod: "Cuchara (Grab) - Grúa Barco",
        dischargeMethod: "Cinta Transportadora",
        polCode: "cuchara_grab",
        podCode: "cinta_transportadora"
    }
];

function applyTaxonomyDictionary(promptText = "", payload = {}) {
    const rawText = String(promptText + " " + (payload.product || "") + " " + (payload.cargo_type || "") + " " + (payload.category || "") + " " + (payload.mercancia || "")).toLowerCase();
    
    // Regla absoluta: Si el texto contiene big bag, saco, jumbo o palet, la categoría DEBE ser obligatoriamente "Carga Unitizada / Envasada"
    let matchRule = null;
    if (/big\s*bags?|bigbags?|jumbo\s*bags?|jumbo|sacos?|ensacado|bagged|slings?/i.test(rawText)) {
        matchRule = TAXONOMY_TRANSLATION_DICTIONARY[0];
    } else if (/palet|palets|pallet|pallets|paletizad[ao]|paletizado|paletizada/i.test(rawText)) {
        matchRule = TAXONOMY_TRANSLATION_DICTIONARY[1];
    } else {
        matchRule = TAXONOMY_TRANSLATION_DICTIONARY.find(rule => rule.matcher.test(rawText));
    }
    
    // Fallback por defecto si no hay cerco de envase explícito pero menciona cemento de forma ambigua
    if (!matchRule && /cemento|clinker/i.test(rawText)) {
        // Si no dice explícitamente granel, por seguridad revisamos si hay envase en el payload
        if (/big\s*bag|saco|palet|jumbo/i.test(JSON.stringify(payload))) {
            matchRule = TAXONOMY_TRANSLATION_DICTIONARY[0]; // Big Bags
        } else {
            matchRule = TAXONOMY_TRANSLATION_DICTIONARY[3]; // Granel por defecto
        }
    }
    
    if (!matchRule) return null;

    if (payload && typeof payload === 'object') {
        payload.category = matchRule.category;
        payload.cargo_type = matchRule.category;
        payload.cargoCategory = matchRule.category;
        payload.product = matchRule.product;
    }

    // Aplicación atómica directa en el DOM sin bucles asíncronos rotos
    const catEl = document.getElementById('cargo-type');
    if (catEl) catEl.value = matchRule.category;
    
    if (typeof window.populateCargoProducts === 'function') {
        window.populateCargoProducts(matchRule.product);
    }
    
    const prodEl = document.getElementById('cargo-product');
    if (prodEl) prodEl.value = matchRule.product;
    
    const polSelect = document.getElementById('metodo_carga');
    if (polSelect) polSelect.value = matchRule.polCode;
    
    const podSelect = document.getElementById('metodo_descarga_pod');
    if (podSelect) podSelect.value = matchRule.podCode;
    
    window.renderMethodPills?.('pol');
    window.renderMethodPills?.('pod');
    return matchRule;
}

if (typeof window !== 'undefined') {
    window.TAXONOMY_TRANSLATION_DICTIONARY = TAXONOMY_TRANSLATION_DICTIONARY;
    window.applyTaxonomyDictionary = applyTaxonomyDictionary;
}

async function executeActionableAiUpdateFields(actionObj) {
    console.group("🧩 [Cerebro.ia/update_fields] Procesando actualización múltiple universal y precisa");
    console.log("Objeto de acción recibido:", actionObj);
    const originalPrompt = typeof window !== 'undefined' ? window.prompt : null;
    if (typeof window !== 'undefined') {
        window.__isBatchInjectingCerebro = true;
        window.__AI_INJECTION_IN_PROGRESS__ = true;
        window.updateFieldsActionInProgress = true;
        window.__IS_PROGRAMMATIC_UPDATE__ = true;
        window.prompt = function(...args) {
            console.warn("🛡️ [Cerebro.ia/update_fields] window.prompt silenciado durante la inyección de IA:", args[0]);
            return null;
        };
    }
    try {
        if (!actionObj) return false;

        let p = actionObj.payload || actionObj; 
        console.log("Payload efectivo que se va a aplicar:", p);
        captureH18CerebroData(p);
        
        if (!p || typeof p !== 'object' || Object.keys(p).length === 0) return false;

        const explicitLoadingRate = Number(p.ritmo_carga ?? p.loadingRate ?? p.loadRate ?? p.loading_rate ?? p.ratePOL ?? actionObj.ritmo_carga ?? actionObj.loadingRate);
        const explicitDischargeRate = Number(p.ritmo_descarga ?? p.dischargeRate ?? p.dischRate ?? p.discharge_rate ?? p.ratePOD ?? actionObj.ritmo_descarga ?? actionObj.dischargeRate);

        if (Number.isFinite(explicitLoadingRate) && explicitLoadingRate > 0) {
            p.ritmo_carga = explicitLoadingRate;
            p.loadingRate = explicitLoadingRate;
            p.loadRate = explicitLoadingRate;
            p.loading_rate = explicitLoadingRate;
            p.ratePOL = explicitLoadingRate;
            if (typeof window !== 'undefined') window.isAiInjectedRate = true;
        }
        if (Number.isFinite(explicitDischargeRate) && explicitDischargeRate > 0) {
            p.ritmo_descarga = explicitDischargeRate;
            p.dischargeRate = explicitDischargeRate;
            p.dischRate = explicitDischargeRate;
            p.discharge_rate = explicitDischargeRate;
            p.ratePOD = explicitDischargeRate;
            if (typeof window !== 'undefined') window.isAiInjectedRate = true;
        }

        // --- ESCUDO FRONTEND: AUTO-BUSCADOR DE BUQUE VÍA IA ---
        const imoDetectado = p.imo || p.imo_number || p.imoNumber || p.selectedVessel?.imo || p.selectedVessel?.imo_number || p.vessel?.imo || p.vessel?.imo_number;

        if (imoDetectado) {
            const cleanImo = String(imoDetectado).trim();
            const imoInput = document.getElementById('vessel-identity-imo') ||
                             document.getElementById('imo') ||
                             (typeof document.querySelector === 'function' ? (document.querySelector('input[name="imo"]') || document.querySelector('input[name="imo_number"]') || document.querySelector('input[name="vessel_imo"]')) : null); 
            
            if (imoInput) {
                // 1. Escribimos el número y avisamos al DOM (React/Vue)
                imoInput.value = cleanImo;
                imoInput.dispatchEvent(new Event('input', { bubbles: true }));
                imoInput.dispatchEvent(new Event('change', { bubbles: true }));
            }

            // 2. Disparo directo programático (Una sola llamada a la BD)
            if (typeof window !== 'undefined' && typeof window.handleManualVesselUpdate === 'function') {
                window.handleManualVesselUpdate('imo', cleanImo);
            } else {
                const fetchFn = (typeof window !== 'undefined' && (window.fetchVesselByImo || window.fetchVesselSpecs)) ||
                                (typeof fetchVesselByImo === 'function' ? fetchVesselByImo : null);
                if (typeof fetchFn === 'function' && /^\d{7}$/.test(cleanImo)) {
                    void fetchFn(cleanImo);
                }
            }
        }
        // --------------------------------------------------------

        const updateInputs = (ids, value, dispatchEvents = true) => {
            if (value === undefined || value === null || value === "") return;
            ids.forEach((id) => {
                const selector = `#${id}, [name="${id}"], .${id}`;
                let elements;
                try {
                    elements = document.querySelectorAll(selector);
                } catch (error) {
                    return;
                }
                elements.forEach((input) => {
                    const isPodInput = input.id === "rate-disch" || input.id === "discharge-rate" || input.id === "gc-laytime-disch-val" || input.id === "input-dischargeRate" || input.name === "rate-disch" || input.name === "discharge-rate";
                    const isPolInput = input.id === "rate-load" || input.id === "loading-rate" || input.id === "gc-laytime-load-val" || input.id === "load-rate" || input.name === "rate-load" || input.name === "loading-rate";
                    if (isPolInput || isPodInput) {
                        const side = isPodInput ? "pod" : "pol";
                        window.isAiInjectedRate = true;
                        window.setRitmoMode?.("auto", side, { commit: true, deferCalculations: true });
                        input.readOnly = true;
                        input.disabled = false;
                        input.dataset.manualOverride = "false";
                        input.dataset.draftCalcMode = "auto";
                        input.dataset.aiInjected = "true";
                        if (side === "pod") {
                            input.dataset.podCalcMode = "auto";
                            delete input.dataset.autoMetodoDescarga;
                            delete input.dataset.autoCalculo;
                            delete input.dataset.autoMetodo;
                            delete input.dataset.frozen;
                            delete input.dataset.calculoAutomatico;
                        }
                        if (window.State) {
                            window.State[`ritmoMode_${side}`] = "auto";
                            if (side === "pod") window.State.podCalcMode = "auto";
                            if (side === "pol") window.State.ritmoMode = "auto";
                        }
                    }

                    if (input.tagName === 'SELECT') {
                        let matched = false;
                        const valStr = String(value).toLowerCase();
                        for (const option of input.options) {
                            if (option.value.toLowerCase() === valStr || option.text.toLowerCase().includes(valStr)) {
                                input.value = option.value;
                                matched = true;
                                break;
                            }
                        }
                        if (!matched) return;
                    } else {
                        input.value = String(value);
                    }

                    if (!dispatchEvents) return;
                    input.dispatchEvent(new Event("input", { bubbles: true }));
                    input.dispatchEvent(new Event("change", { bubbles: true }));
                    input.dispatchEvent(new Event("blur", { bubbles: true }));
                    window.dispatchEvent(new CustomEvent("sea-assistant:field-updated", {
                        detail: { field: id, value: input.value, inputId: input.id || null },
                    }));
                });
            });
        };

        const polQuery = String(p.pol || "").trim();
        const podQuery = String(p.pod || "").trim();
        let selectedRoutePorts = null;

        if (polQuery && podQuery) {
            selectedRoutePorts = await selectActionableAiWpiRoute(polQuery, podQuery);
            p = {
                ...p,
                pol: selectedRoutePorts.pol.officialLabel,
                pod: selectedRoutePorts.pod.officialLabel,
                pol_port: selectedRoutePorts.pol,
                pod_port: selectedRoutePorts.pod,
            };
        }

        // 1. INYECCIÓN DE DATOS BÁSICOS
        updateInputs(["cargo-qty", "cargo-quantity", "cargo-tonnage"], p.tonnage);
        updateInputs(["map-laycan-date", "match-laycan-start", "gc-laycan-date"], p.laydayStart);
        updateInputs(["map-cancelling-date", "match-laycan-end", "gc-cancel-date"], p.cancelling);
        updateInputs(["rate-load", "loading-rate", "gc-laytime-load-val", "load-rate"], p.ritmo_carga ?? p.loadingRate ?? p.loadRate);
        updateInputs(["rate-disch", "discharge-rate", "gc-laytime-disch-val"], p.ritmo_descarga ?? p.dischargeRate ?? p.dischRate);
        if (Number(p.ritmo_carga ?? p.loadingRate ?? p.loadRate) > 0 || Number(p.ritmo_descarga ?? p.dischargeRate ?? p.dischRate) > 0) {
            if (typeof window !== 'undefined') window.isAiInjectedRate = true;
            window.forceRefreshCalculations?.();
        }

        // 1b. PROJECT CARGO ENGINE & VOLUMETRIC HYDRATION
        const rawProjectCargo = p.projectCargo || p.project_cargo || p.payload?.projectCargo || {};
        const unitWeightMT = Number(rawProjectCargo.unitWeightMT ?? rawProjectCargo.unitWeight ?? rawProjectCargo.pesoUnitario ?? p.unitWeightMT ?? p.unitWeight ?? p.pesoUnitario) || 0;
        const length = Number(rawProjectCargo.dimensions?.lengthM ?? rawProjectCargo.dimensions?.length ?? rawProjectCargo.lengthM ?? rawProjectCargo.length ?? rawProjectCargo.largo ?? p.dimensions?.lengthM ?? p.dimensions?.length ?? p.lengthM ?? p.length ?? p.largo) || 0;
        const width = Number(rawProjectCargo.dimensions?.widthM ?? rawProjectCargo.dimensions?.width ?? rawProjectCargo.widthM ?? rawProjectCargo.width ?? rawProjectCargo.ancho ?? p.dimensions?.widthM ?? p.dimensions?.width ?? p.widthM ?? p.width ?? p.ancho) || 0;
        const height = Number(rawProjectCargo.dimensions?.heightM ?? rawProjectCargo.dimensions?.height ?? rawProjectCargo.heightM ?? rawProjectCargo.height ?? rawProjectCargo.alto ?? p.dimensions?.heightM ?? p.dimensions?.height ?? p.heightM ?? p.height ?? p.alto) || 0;
        const handlingMode = String(rawProjectCargo.handlingMode ?? p.handlingMode ?? rawProjectCargo.configuracionOperativa ?? p.configuracionOperativa ?? p.projectHandlingMode ?? 'direct-lift').trim();
        const hasProjectCargoData = Boolean(p.projectCargo || p.project_cargo || unitWeightMT > 0 || length > 0 || width > 0 || height > 0);

        if (hasProjectCargoData) {
            updateInputs(["project-unit-weight", "peso-pieza-mt"], unitWeightMT);
            updateInputs(["project-length"], length);
            updateInputs(["project-width"], width);
            updateInputs(["project-height"], height);
            if (handlingMode) updateInputs(["project-handling-mode"], handlingMode);
        }

        const isMapView = getActiveModuleDescriptor().id === 'map';
        const estimatedDwt = (p.target_dwt && p.target_dwt > 0) ? p.target_dwt : Math.round(Number(p.tonnage || 10000) * 1.05);
        updateInputs(["target-dwt", "cargo-dwt", "vessel-dwt", "input-dwt", "dwt-capacity"], estimatedDwt, !isMapView);

        // 🚀 2. MOTOR LÉXICO AVANZADO Y TAXONOMÍA DEL BACKEND
        const packagingRegex = /(big\s*bag|saco|sling|palet|envasad)/i;
        const cargoTypeLower = (p.cargo_type || p.underlyingCommodity || p.mercancia || p.cargo || p.product || p.category || "").toLowerCase();
        const rawPackagingText = String(p.packingType || p.packaging || p.packageType || "").toLowerCase();
        const rawProductText = String(p.product || p.cargoProduct || p.productoEspecifico || p.productSpecific || "").toLowerCase();
        const rawCategoryText = String(p.category || p.cargoCategory || p.categoriaCarga || "").toLowerCase();
        const hasEnvase = packagingRegex.test(cargoTypeLower) || packagingRegex.test(rawPackagingText) || packagingRegex.test(rawProductText) || packagingRegex.test(rawCategoryText);
        const isGranel = !hasEnvase && (cargoTypeLower.includes('granel') || cargoTypeLower.includes('bulk') || (p.category || "").toLowerCase().includes('granel') || p.isBulk === true);

        const explicitCategory = String(p.category || p.cargoCategory || p.categoriaCarga || p.cargo_category || "").trim();
        const explicitProduct = String(p.product || p.cargoProduct || p.productoEspecifico || p.productSpecific || p.cargo_product || "").trim();
        const explicitPackaging = String(p.packaging || p.packageType || p.tipoEmpaque || "").trim();
        const explicitPackingType = String(p.packingType || explicitPackaging || "").trim();
        const explicitSpecification = String(p.cargoSpecification || p.cargo_specification || p.especificacionCargaId || "").trim();
        const hasExplicitBackendCargo = Boolean(explicitCategory || explicitProduct || explicitPackingType);

        const combinedClues = [
            cargoTypeLower,
            rawPackagingText,
            rawProductText,
            rawCategoryText,
            String(p.reply || "").toLowerCase(),
            String(p.respuesta || "").toLowerCase(),
        ].filter(Boolean).join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

        const extractedProductName = String(p.product || p.cargoProduct || p.productoEspecifico || p.productSpecific || p.cargo_type || p.cargoType || p.mercancia || "").trim();

        const isPallet = /\b(palet|palets|pallet|pallets|paletizad[ao]|paletizado|paletizada)\b/i.test(combinedClues);
        const isBigBag = /\b(big\s*bags?|bigbags?|jumbo\s*bags?|jumbo|sacos?|ensacado|bagged|slings?|envasad[ao])\b/i.test(combinedClues);
        const isBreakbulk = !isBigBag && !isPallet && /\b(coche|coches|automovil|automoviles|vehiculo|vehiculos|cars?|vehicles?|camion|camiones|trucks?|maquinaria|machinery|equipos?|equipment|piezas?\s*(sueltas?|especiales?|de\s*proyecto)?|spare\s*parts?|eolico|eolicos|aerogenerador|aerogeneradores|wind\s*turbines?|palas?\s*(eolicas?)?|blades?|transformador|transformadores|yate|yates|yacht|yachts?|breakbulk|heavy\s*lift|carga\s*de\s*proyecto)\b/.test(combinedClues);
        const VALID_CARGO_TAXONOMY_IDS = new Set(['10', '20', '30', '40', '50', '60', '70', '80', '90', '100']);

        const isStowageFactorOrInvalidSpec = (spec) => {
            if (!spec) return true;
            const str = String(spec).trim();
            if (VALID_CARGO_TAXONOMY_IDS.has(str)) return false;
            if (/^\d+(?:[.,]\d+)?$/.test(str)) {
                const num = parseFloat(str.replace(',', '.'));
                if (num < 5.0 || str.includes('.') || str.includes(',')) return true;
            }
            return true;
        };

        const deduceCargoTaxonomyId = (productStr, cluesStr = '') => {
            const text = (String(productStr || '') + ' ' + String(cluesStr || '')).toLowerCase();
            if (/\b(cemento|cement|clinker|clinquer|yeso|gypsum|cal|lime|cenizas|slag)\b/i.test(text)) {
                return '10'; // Cemento, yeso, cal y clínker (capítulo 25)
            }
            if (/\b(aluminio|aluminum|aluminium)\b/i.test(text)) {
                return '40'; // Aluminio y sus manufacturas (capítulo 76)
            }
            if (/\b(acero|steel|bobinas?|coils?|tubos?|pipes?|hierro|iron|chatarra|scrap|varillas?|rebar|perfiles|siderurgic[ao]s?)\b/i.test(text)) {
                return '20'; // Hierro, acero y sus manufacturas (capítulo 72/73)
            }
            if (/\b(fertilizante|fertilizantes|fertilizer|fertilizers|urea|npk|fosfato|nitrato|potasa|abono|abonos)\b/i.test(text)) {
                return '30'; // Fertilizantes y abonos (capítulo 31)
            }
            if (/\b(madera|maderas|wood|timber|lumber|tableros|pasta\s*de\s*madera)\b/i.test(text)) {
                return '50'; // Madera, carbón vegetal y pasta de madera (capítulo 44/47)
            }
            if (/\b(trigo|wheat|maiz|corn|cebada|soja|soybeans|grano|granos|grain|cereal|cereales|agricola)\b/i.test(text)) {
                return '60'; // Cereales, granos y soja (capítulo 10/12)
            }
            if (/\b(carbon|coal|coque|coke|combustibles?|petroleo|fuel)\b/i.test(text)) {
                return '70'; // Combustibles, carbón mineral y aceites (capítulo 27)
            }
            if (/\b(quimic[ao]s?|chemical|plastic[ao]s?|plastic)\b/i.test(text)) {
                return '80'; // Productos químicos y plásticos (capítulo 28/29/39)
            }
            if (/\b(maquinaria|machinery|vehiculo|vehiculos|vehicles?|heavy\s*lift|proyecto|breakbulk|piezas?\s*especiales?)\b/i.test(text)) {
                return '90'; // Maquinaria, vehículos y equipos pesados (capítulo 84/85/87)
            }
            return '100'; // Otros
        };

        const isSteel = !isBigBag && !isPallet && /\b(acero|steel|bobinas?|coils?|tubos?|pipes?|tuberia|chatarra|scrap|hierro|iron|varillas?|rebar|billets?|palanquilla|perfiles|aluminio|aluminum|aluminium|siderurgic[ao]s?)\b/.test(combinedClues);
        const isBiomass = !isBigBag && !isPallet && /\b(biomasa|biomass|astillas?|wood\s*chips?|pellets?|grignon|orujo|carbon(\s*mineral)?|coal|coque|coke)\b/.test(combinedClues);
        const isCementOrMineral = /\b(cemento|cement|clinker|clinquer|yeso|gypsum|cal|lime|cenizas|slag)\b/.test(combinedClues);
        const isWood = !isBigBag && !isPallet && /\b(madera|maderas|wood|timber|lumber|tableros|pasta\s*de\s*madera)\b/.test(combinedClues);
        const isFertilizer = /\b(fertilizante|fertilizantes|fertilizer|fertilizers|urea|npk|fosfato|nitrato|potasa|abono|abonos)\b/.test(combinedClues);
        const isGrain = /\b(trigo|wheat|maiz|corn|cebada|soja|soybeans|grano|granos|grain|cereal|cereales|agricola)\b/.test(combinedClues);

        let resolvedCategory = "";
        let resolvedProduct = extractedProductName;
        let resolvedSpecification = "100";
        let resolvedPackaging = isGranel ? "A granel" : "";
        let resolvedPackingType = isGranel ? "A granel" : "";
        let resolvedIsBulk = isGranel;
        let resolvedIsBigBags = false;
        let resolvedMethodPOL = "";
        let resolvedMethodPOD = "";
        let resolvedLoadingMethod = "";
        let resolvedDischargeMethod = "";

        const hasUnitizedPackagingClue = isBigBag || isPallet || /\b(big\s*bags?|bigbags?|jumbo\s*bags?|jumbo|sacos?|ensacado|bagged|slings?|palet|palets|pallet|pallets)\b/i.test(combinedClues + " " + extractedProductName + " " + explicitCategory + " " + explicitProduct + " " + explicitPackaging);

        if (isCementOrMineral && (isBigBag || hasUnitizedPackagingClue || /big\s*bag/i.test(rawPackagingText) || /big\s*bag/i.test(explicitPackingType))) {
            resolvedCategory = "Carga Unitizada / Envasada";
            resolvedPackaging = "Big Bags";
            resolvedPackingType = "Big Bags";
            resolvedSpecification = "10";
            resolvedProduct = "Big Bags (Cemento/Químicos)";
            resolvedIsBulk = false;
            resolvedIsBigBags = true;
            resolvedMethodPOL = "big_bags_barco";
            resolvedMethodPOD = "big_bags_barco";
            resolvedLoadingMethod = "Big Bags - Grúa Barco";
            resolvedDischargeMethod = "Big Bags - Grúa Barco";
        } else if (hasUnitizedPackagingClue) {
            resolvedCategory = "Carga Unitizada / Envasada";
            resolvedPackaging = isPallet ? "Palets" : "Big Bags";
            resolvedPackingType = isPallet ? "Paletizado" : "Big Bags";
            resolvedSpecification = isCementOrMineral ? "10" : deduceCargoTaxonomyId(explicitProduct || extractedProductName, combinedClues);
            resolvedProduct = isPallet ? "Carga Paletizada" : (isCementOrMineral ? "Big Bags (Cemento/Químicos)" : "Big Bags (Minerales/Cemento)");
            resolvedIsBulk = false;
            resolvedIsBigBags = !isPallet;
            resolvedMethodPOL = isPallet ? "paletizado_barco" : "big_bags_barco";
            resolvedMethodPOD = resolvedMethodPOL;
            resolvedLoadingMethod = isPallet ? "Paletizado - Grúa Barco" : "Big Bags - Grúa Barco";
            resolvedDischargeMethod = resolvedLoadingMethod;
        } else if (hasExplicitBackendCargo) {
            resolvedCategory = explicitCategory;
            resolvedProduct = explicitProduct;
            resolvedPackaging = explicitPackaging;
            resolvedPackingType = explicitPackingType;
            if (explicitSpecification) resolvedSpecification = explicitSpecification;

            if (/palet/i.test(explicitProduct) || /palet/i.test(explicitPackingType) || /palet/i.test(explicitPackaging)) {
                resolvedProduct = "Carga Paletizada";
                resolvedPackaging = "Palets";
                resolvedPackingType = "Paletizado";
                resolvedCategory = "Carga Unitizada / Envasada";
                resolvedIsBulk = false;
                resolvedIsBigBags = false;
                resolvedMethodPOL = "paletizado_barco";
                resolvedMethodPOD = "paletizado_barco";
                resolvedLoadingMethod = "Paletizado - Grúa Barco";
                resolvedDischargeMethod = "Paletizado - Grúa Barco";
            } else if (/big\s*bags?|jumbo|saco/i.test(explicitProduct) || /big\s*bags?|jumbo|saco/i.test(explicitPackingType) || /big\s*bags?|jumbo|saco/i.test(explicitPackaging)) {
                resolvedProduct = isCementOrMineral ? "Big Bags (Cemento/Químicos)" : "Big Bags (Minerales/Cemento)";
                resolvedPackaging = "Big Bags";
                resolvedPackingType = "Big Bags";
                resolvedCategory = "Carga Unitizada / Envasada";
                resolvedIsBulk = false;
                resolvedIsBigBags = true;
                resolvedMethodPOL = "big_bags_barco";
                resolvedMethodPOD = "big_bags_barco";
                resolvedLoadingMethod = "Big Bags - Grúa Barco";
                resolvedDischargeMethod = "Big Bags - Grúa Barco";
                resolvedSpecification = isCementOrMineral ? "10" : (explicitSpecification || "10");
            } else if (/breakbulk|proyecto/i.test(explicitCategory) || /maquinaria|piezas? especial/i.test(explicitProduct)) {
                resolvedCategory = "Carga de Proyecto (Breakbulk)";
                resolvedPackaging = "Breakbulk";
                resolvedPackingType = "Breakbulk";
                resolvedSpecification = explicitSpecification || "90";
                resolvedProduct = explicitProduct || "Piezas Especiales / Maquinaria";
                resolvedMethodPOL = "hierro_acero_barco";
                resolvedMethodPOD = "hierro_acero_barco";
                resolvedLoadingMethod = "Hierro/Acero - Grúa Barco";
                resolvedDischargeMethod = "Hierro/Acero - Grúa Barco";
                resolvedIsBulk = false;
            } else if (/sider[uú]rg|metal/i.test(explicitCategory) || /bobina|tubo|chatarra|hierro/i.test(explicitProduct)) {
                resolvedCategory = "Carga Siderúrgica y Metales";
                resolvedSpecification = explicitSpecification || "20";
                resolvedPackaging = resolvedIsBulk ? "A granel" : "Breakbulk";
                resolvedPackingType = resolvedPackaging;
                resolvedMethodPOL = "hierro_acero_barco";
                resolvedMethodPOD = "hierro_acero_barco";
                resolvedLoadingMethod = "Hierro/Acero - Grúa Barco";
                resolvedDischargeMethod = "Hierro/Acero - Grúa Barco";
            }

            if (/unitiz|envasad/i.test(resolvedCategory)) resolvedCategory = "Carga Unitizada / Envasada";
            else if (/proyect|breakbulk/i.test(resolvedCategory)) resolvedCategory = "Carga de Proyecto (Breakbulk)";
            else if (/sider|metal/i.test(resolvedCategory)) resolvedCategory = "Carga Siderúrgica y Metales";
            else if (/biomas|combustible/i.test(resolvedCategory)) resolvedCategory = "Biomasa y Combustibles Sólidos";
            else if (/mineral|construc/i.test(resolvedCategory)) resolvedCategory = "Minerales y Construcción";
        } else if (isBreakbulk) {
            resolvedCategory = "Carga de Proyecto (Breakbulk)";
            resolvedPackaging = "Breakbulk";
            resolvedPackingType = "Breakbulk";
            resolvedSpecification = "90";
            resolvedProduct = extractedProductName || "Piezas Especiales / Maquinaria";
            resolvedMethodPOL = "hierro_acero_barco";
            resolvedMethodPOD = "hierro_acero_barco";
            resolvedLoadingMethod = "Hierro/Acero - Grúa Barco";
            resolvedDischargeMethod = "Hierro/Acero - Grúa Barco";
            resolvedIsBulk = false;
        } else if (isSteel) {
            resolvedCategory = "Carga Siderúrgica y Metales";
            resolvedSpecification = /\b(aluminio|aluminum|aluminium)\b/.test(combinedClues) ? "40" : "20";
            resolvedPackaging = isGranel ? "A granel" : "Breakbulk";
            resolvedPackingType = resolvedPackaging;
            if (/\b(bobinas?|coils?)\b/.test(combinedClues)) {
                resolvedProduct = "Bobinas de Acero (Steel Coils)";
            } else if (/\b(tubos?|pipes?)\b/.test(combinedClues)) {
                resolvedProduct = "Tubos de Acero (Steel Pipes)";
            } else if (/\b(hierro|chatarra|scrap)\b/.test(combinedClues)) {
                resolvedProduct = "Hierro / Chatarra";
            } else {
                resolvedProduct = extractedProductName || "Bobinas de Acero (Steel Coils)";
            }
            resolvedMethodPOL = "hierro_acero_barco";
            resolvedMethodPOD = "hierro_acero_barco";
            resolvedLoadingMethod = "Hierro/Acero - Grúa Barco";
            resolvedDischargeMethod = "Hierro/Acero - Grúa Barco";
            resolvedIsBulk = isGranel;
        } else if (isBiomass) {
            resolvedCategory = "Biomasa y Combustibles Sólidos";
            resolvedSpecification = /\b(carbon|coal|coque|coke)\b/.test(combinedClues) ? "70" : "50";
            resolvedPackaging = isPallet ? "Palets" : isBigBag ? "Big Bags" : "A granel";
            resolvedPackingType = resolvedPackaging;
            if (/\b(carbon|coal|coque|coke)\b/.test(combinedClues)) {
                resolvedProduct = "Carbón mineral";
            } else {
                resolvedProduct = extractedProductName || "Biomasa (Grignon, Astillas, Pellets)";
            }
            resolvedIsBulk = resolvedPackaging === "A granel";
            resolvedIsBigBags = resolvedPackaging === "Big Bags";
            if (resolvedIsBulk) {
                resolvedMethodPOL = "cuchara_grab";
                resolvedMethodPOD = "cinta_transportadora";
                resolvedLoadingMethod = "Cuchara (Grab) - Grúa Barco";
                resolvedDischargeMethod = "Cinta Transportadora";
            } else if (isPallet) {
                resolvedMethodPOL = "paletizado_barco";
                resolvedMethodPOD = "paletizado_barco";
                resolvedLoadingMethod = "Paletizado - Grúa Barco";
                resolvedDischargeMethod = "Paletizado - Grúa Barco";
            } else if (isBigBag) {
                resolvedMethodPOL = "big_bags_barco";
                resolvedMethodPOD = "big_bags_barco";
                resolvedLoadingMethod = "Big Bags - Grúa Barco";
                resolvedDischargeMethod = "Big Bags - Grúa Barco";
            }
        } else if (isCementOrMineral && hasEnvase) {
            p.category = "Carga Unitizada / Envasada";
            p.product = isPallet ? "Carga Paletizada" : "Big Bags (Cemento/Químicos)";
            p.cargoSpecification = "10";
            resolvedCategory = "Carga Unitizada / Envasada";
            resolvedSpecification = "10";
            resolvedPackaging = isPallet ? "Palets" : "Big Bags";
            resolvedPackingType = isPallet ? "Paletizado" : "Big Bags";
            resolvedProduct = isPallet ? "Carga Paletizada" : "Big Bags (Cemento/Químicos)";
            resolvedIsBulk = false;
            resolvedIsBigBags = resolvedPackaging === "Big Bags";
            resolvedMethodPOL = isPallet ? "paletizado_barco" : "big_bags_barco";
            resolvedMethodPOD = resolvedMethodPOL;
            resolvedLoadingMethod = isPallet ? "Paletizado - Grúa Barco" : "Big Bags - Grúa Barco";
            resolvedDischargeMethod = resolvedLoadingMethod;
        } else if (isPallet || isWood || isBigBag) {
            resolvedCategory = "Carga Unitizada / Envasada";
            resolvedPackaging = isPallet ? "Palets" : "Big Bags";
            resolvedPackingType = isPallet ? "Paletizado" : "Big Bags";
            resolvedSpecification = isWood ? "50" : isFertilizer ? "30" : isGrain ? "60" : "100";
            resolvedProduct = isPallet
                ? "Carga Paletizada"
                : (isWood ? "Madera en Paquetes" : "Big Bags (Minerales/Cemento)");
            resolvedIsBulk = false;
            resolvedIsBigBags = resolvedPackaging === "Big Bags";
            resolvedMethodPOL = isPallet ? "paletizado_barco" : "big_bags_barco";
            resolvedMethodPOD = resolvedMethodPOL;
            resolvedLoadingMethod = isPallet ? "Paletizado - Grúa Barco" : "Big Bags - Grúa Barco";
            resolvedDischargeMethod = resolvedLoadingMethod;
        } else if (isCementOrMineral && isGranel) {
            resolvedCategory = "Minerales y Construcción";
            resolvedSpecification = "10";
            resolvedPackaging = "A granel";
            resolvedPackingType = "A granel";
            resolvedProduct = /\bclinker\b/.test(combinedClues) ? "Clínker" : /\byeso\b/.test(combinedClues) ? "Yeso" : (extractedProductName || "Cemento a granel");
            resolvedIsBulk = true;
            resolvedMethodPOL = "cuchara_grab";
            resolvedMethodPOD = "cinta_transportadora";
            resolvedLoadingMethod = "Cuchara (Grab) - Grúa Barco";
            resolvedDischargeMethod = "Cinta Transportadora";
        } else if (isGranel) {
            resolvedCategory = p.category || p.cargoCategory || (isFertilizer ? "Fertilizantes" : isGrain ? "Agrícola" : "");
            resolvedSpecification = isFertilizer ? "30" : isGrain ? "60" : "100";
            resolvedPackaging = "A granel";
            resolvedPackingType = "A granel";
            resolvedProduct = extractedProductName;
            resolvedIsBulk = true;
            resolvedMethodPOL = "cuchara_grab";
            resolvedMethodPOD = "cinta_transportadora";
            resolvedLoadingMethod = "Cuchara (Grab) - Grúa Barco";
            resolvedDischargeMethod = "Cinta Transportadora";
        } else {
            resolvedSpecification = "100";
            resolvedCategory = hasEnvase ? "Carga Unitizada / Envasada" : (p.category || p.cargoCategory || "100");
            resolvedPackaging = isPallet ? "Palets" : isBigBag ? "Big Bags" : (p.packaging || "");
            resolvedPackingType = isPallet ? "Paletizado" : (resolvedPackaging || p.packingType || "");
            resolvedProduct = extractedProductName;
            resolvedIsBulk = isGranel;
            resolvedIsBigBags = resolvedPackaging === "Big Bags";
        }

        // Validación inteligente de cargoSpecification (si es stowage factor ej. 0.95, deducir de producto)
        if (isStowageFactorOrInvalidSpec(explicitSpecification)) {
            if (/^\d+(?:[.,]\d+)?$/.test(explicitSpecification)) {
                updateInputs(["cargo-sf"], explicitSpecification);
                p.cargo_sf = explicitSpecification;
                p.stowageFactor = explicitSpecification;
            }
            resolvedSpecification = deduceCargoTaxonomyId(explicitProduct || extractedProductName, combinedClues);
        } else if (explicitSpecification) {
            resolvedSpecification = explicitSpecification;
        }

        if (resolvedSpecification === "100") {
            const deduced = deduceCargoTaxonomyId(p.product || explicitProduct || extractedProductName, combinedClues);
            if (deduced !== "100") resolvedSpecification = deduced;
        }

        if (/cemento|cement|clinker|clinquer/i.test(String(p.product || resolvedProduct || '')) && (resolvedIsBigBags || /big\s*bag/i.test(String(p.packingType || resolvedPackaging || '')))) {
            resolvedCategory = "Carga Unitizada / Envasada";
            resolvedProduct = "Big Bags (Cemento/Químicos)";
            resolvedSpecification = "10";
            resolvedPackaging = "Big Bags";
            resolvedPackingType = "Big Bags";
            resolvedIsBulk = false;
            resolvedIsBigBags = true;
        }

        p.category = resolvedCategory;
        p.cargoCategory = resolvedCategory;
        p.categoriaCarga = resolvedCategory;
        p.cargoType = resolvedCategory;
        p.product = resolvedProduct;
        p.cargoProduct = resolvedProduct;
        p.productoEspecifico = resolvedProduct;
        p.productSpecific = resolvedProduct;
        p.cargo_type = resolvedProduct;
        p.cargoSpecification = resolvedSpecification;
        p.cargo_specification = resolvedSpecification;
        p.especificacionCargaId = resolvedSpecification;
        p.packaging = resolvedPackaging;
        p.packingType = resolvedPackingType;
        p.isBulk = resolvedIsBulk;
        p.is_bulk = resolvedIsBulk;
        p.isGranel = resolvedIsBulk;
        p.isBigBags = resolvedIsBigBags;

        if (resolvedIsBigBags || resolvedPackaging === "Big Bags" || resolvedPackingType === "Big Bags" || resolvedProduct === "Big Bags (Minerales/Cemento)") {
            resolvedLoadingMethod = "Big Bags - Grúa Barco";
            resolvedDischargeMethod = "Big Bags - Grúa Barco";
            resolvedMethodPOL = "big_bags_barco";
            resolvedMethodPOD = "big_bags_barco";
            p.loadingMethod = resolvedLoadingMethod;
            p.dischargeMethod = resolvedDischargeMethod;
            p.methodPOL = resolvedMethodPOL;
            p.methodPOD = resolvedMethodPOD;
        } else if (resolvedPackaging === "Palets" || resolvedPackingType === "Paletizado" || resolvedProduct === "Carga Paletizada") {
            resolvedLoadingMethod = "Paletizado - Grúa Barco";
            resolvedDischargeMethod = "Paletizado - Grúa Barco";
            resolvedMethodPOL = "paletizado_barco";
            resolvedMethodPOD = "paletizado_barco";
            p.loadingMethod = resolvedLoadingMethod;
            p.dischargeMethod = resolvedDischargeMethod;
            p.methodPOL = resolvedMethodPOL;
            p.methodPOD = resolvedMethodPOD;
        } else {
            if (resolvedMethodPOL && !p.loadingMethod) {
                p.loadingMethod = resolvedLoadingMethod;
                p.methodPOL = resolvedMethodPOL;
            }
            if (resolvedMethodPOD && !p.dischargeMethod) {
                p.dischargeMethod = resolvedDischargeMethod;
                p.methodPOD = resolvedMethodPOD;
            }
        }

        const methodLoadLower = (p.loadingMethod || p.metodo_carga || "").toLowerCase();
        const methodDischLower = (p.dischargeMethod || p.metodo_descarga_pod || methodLoadLower).toLowerCase();

        // Scope quirúrgico: extraer botones ÚNICAMENTE de los contenedores del selector de método de carga/descarga
        const getCandidateMethodButtons = (side) => {
            let containers = [];
            if (side === 'pol') {
                const c = document.getElementById('pills_metodo_carga') || document.getElementById('contenedor_metodo_carga');
                if (c) containers.push(c);
            } else if (side === 'pod') {
                const c = document.getElementById('pills_metodo_descarga') || document.getElementById('contenedor_metodo_descarga');
                if (c) containers.push(c);
            } else {
                const c1 = document.getElementById('pills_metodo_carga') || document.getElementById('contenedor_metodo_carga');
                const c2 = document.getElementById('pills_metodo_descarga') || document.getElementById('contenedor_metodo_descarga');
                if (c1) containers.push(c1);
                if (c2) containers.push(c2);
            }

            let candidateBtns = [];
            if (containers.length > 0) {
                containers.forEach(container => {
                    candidateBtns.push(...Array.from(container.querySelectorAll('button, .method-pill, [data-method-label]')));
                });
            } else {
                candidateBtns = Array.from(document.querySelectorAll('#pills_metodo_carga button, #pills_metodo_descarga button, .method-pill'));
            }

            // Blindaje estricto: descartar cualquier botón fuera de la estiba o dentro de BrokerDesk
            return candidateBtns.filter(btn => !btn.closest('#broker-desk-root') && !btn.closest('[data-module="broker"]'));
        };

        const clickMethodPill = (methodStr, fallbackRule, side = null) => {
            const targetText = String(methodStr || '').trim().toLowerCase();
            const candidateButtons = getCandidateMethodButtons(side);

            let matchedBtn = null;

            // 1. Coincidencia por texto o data-method-label: NUNCA permitir coincidencia con cadenas vacías
            if (targetText) {
                matchedBtn = candidateButtons.find(btn => {
                    const btnText = (btn.textContent || '').trim().toLowerCase();
                    const dataLabel = String(btn.getAttribute('data-method-label') || '').trim().toLowerCase();

                    // Si el botón no tiene texto ni data-label, descartar inmediatamente
                    if (!btnText && !dataLabel) return false;

                    if (dataLabel && (dataLabel === targetText || dataLabel.includes(targetText) || targetText.includes(dataLabel))) {
                        return true;
                    }
                    if (btnText && (btnText === targetText || btnText.includes(targetText) || targetText.includes(btnText))) {
                        return true;
                    }
                    return false;
                });
            }

            if (matchedBtn) {
                matchedBtn.click();
                const matchedText = (matchedBtn.textContent || matchedBtn.getAttribute('data-method-label') || '').trim();
                console.log(`✅ [Core PRO] Botón Método EXACTO activado: ${matchedText}`);
                return true;
            }

            // 2. Fallback: pulsar como máximo 1 botón seguro según la familia de carga
            if (fallbackRule) {
                const fallbackBtn = candidateButtons.find(btn => {
                    const txt = (btn.textContent || btn.getAttribute('data-method-label') || '').trim().toLowerCase();
                    if (!txt) return false; // NUNCA permitir coincidencia con botones sin texto

                    if (fallbackRule === 'granel' && txt.includes('cuchara') && txt.includes('grúa barco')) return true;
                    if (fallbackRule === 'paletizado' && (txt.includes('palletizado') || txt.includes('paletizado')) && txt.includes('grúa barco')) return true;
                    if (fallbackRule === 'bigbags' && txt.includes('big bags') && txt.includes('grúa barco')) return true;
                    if (fallbackRule === 'proyecto' && (txt.includes('carga general') || txt.includes('proyecto') || txt.includes('heavy'))) return true;
                    return false;
                });

                if (fallbackBtn) {
                    fallbackBtn.click();
                    const fallbackText = (fallbackBtn.textContent || fallbackBtn.getAttribute('data-method-label') || '').trim();
                    console.log(`✅ [Core PRO] Botón Método EXACTO activado: ${fallbackText}`);
                    return true;
                }
            }

            return false;
        };

        // 2b. INYECCIÓN DETERMINISTA DE TAXONOMÍA DE CARGA (PRIMERO CATEGORÍA Y PRODUCTO)
        const appliedTaxonomy = applyTaxonomyDictionary(combinedClues || p.cargo_type || p.cargoType || p.mercancia || "", p);
        if (appliedTaxonomy) {
            resolvedCategory = appliedTaxonomy.category;
            resolvedProduct = appliedTaxonomy.product;
        }

        // Blindaje estricto de Big Bags y Palets
        if (/big\s*bags?|jumbo|sacos?|ensacado/i.test(combinedClues || resolvedProduct || resolvedPackaging || "")) {
            resolvedCategory = "Carga Unitizada / Envasada";
            resolvedProduct = isCementOrMineral ? "Big Bags (Cemento/Químicos)" : "Big Bags (Minerales/Cemento)";
            resolvedPackaging = "Big Bags";
            resolvedPackingType = "Big Bags";
            resolvedIsBigBags = true;
            resolvedIsBulk = false;
            if (isCementOrMineral) resolvedSpecification = "10";
        } else if (/palet|pallet/i.test(combinedClues || resolvedProduct || resolvedPackaging || "")) {
            resolvedCategory = "Carga Unitizada / Envasada";
            resolvedProduct = "Carga Paletizada";
            resolvedPackaging = "Palets";
            resolvedPackingType = "Paletizado";
            resolvedIsBigBags = false;
            resolvedIsBulk = false;
        }

        // Actualizar primero en el DOM la jerarquía completa de categoría (#cargo-type) y producto (#cargo-product)
        if (typeof window.replaceCargoHierarchySelection === 'function' && resolvedCategory && resolvedProduct) {
            window.replaceCargoHierarchySelection(resolvedCategory, resolvedProduct);
        } else if (typeof window.restoreCargoSelection === 'function' && resolvedCategory && resolvedProduct) {
            window.restoreCargoSelection(resolvedCategory, resolvedProduct, resolvedPackaging);
        }

        const selects = document.querySelectorAll('select');
        selects.forEach(sel => {
            if (sel.id === 'cargo-type' || sel.id === 'cargo-product') return;
            if (sel.id === 'product-sector' || sel.id === 'cbam-sector') return;
            const options = Array.from(sel.options);
            
            let targetOption = options.find(opt => {
                const optText = opt.text.toLowerCase();
                const optValue = String(opt.value).toLowerCase();
                
                if (sel.id === 'cargo-type-manual') {
                    const targetSpec = String(resolvedSpecification || '100');
                    return optValue === targetSpec || optText.startsWith(targetSpec + ' ') || optText.startsWith(targetSpec + '·') || optText.startsWith(targetSpec + ' .');
                }

                if (p.cargoSpecification && (optValue === String(p.cargoSpecification) || optText.startsWith(String(p.cargoSpecification)))) return true;
                return false;
            });

            if (targetOption) {
                const nativeSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value").set;
                if (nativeSetter) {
                    nativeSetter.call(sel, targetOption.value);
                } else {
                    sel.value = targetOption.value;
                }
                const changeEv = new Event('change', { bubbles: true });
                changeEv.isProgrammatic = true;
                sel.dispatchEvent(changeEv);
                console.log(`✅ [Core PRO] Desplegable ajustado dinámicamente a: ${targetOption.text}`);
            }
        });

        // Asegurar persistencia explícita en CargoTypeSelector para sincronizar matching y cálculos
        if (typeof window.CargoTypeSelector?.persistSelection === 'function' && resolvedSpecification) {
            window.CargoTypeSelector.persistSelection(resolvedSpecification);
        }

        // Manejo inteligente de Sector CBAM: si no viene o viene "N/A", deducir automáticamente sin pisar a vacío
        const rawSectorCbam = String(p.sectorCbam || p.sector_cbam || p.cbamSector || "").trim();
        const isCbamEmptyOrNA = !rawSectorCbam || /^n\/?a$/i.test(rawSectorCbam) || rawSectorCbam === "— N/A —";

        if (!isCbamEmptyOrNA) {
            updateInputs(["product-sector", "cbam-sector"], rawSectorCbam);
        }

        const candidateForCbam = p.product || resolvedProduct || extractedProductName || "";
        if (candidateForCbam && typeof window.updateCargoAutoClassification === 'function') {
            window.updateCargoAutoClassification(candidateForCbam);
        }
        if (typeof window.updateCBAMResult === 'function') {
            window.updateCBAMResult();
        }
        if (typeof window.syncCBAMModuleFromCalculator === 'function') {
            window.syncCBAMModuleFromCalculator();
        }

        // Actualizar embalaje en formulario de flete si existe
        const gcAddPackingEl = document.getElementById('gc-add-packing');
        if (gcAddPackingEl) {
            if (resolvedPackaging === "Palets") gcAddPackingEl.value = 'pallet';
            else if (resolvedPackaging === "Big Bags") gcAddPackingEl.value = 'bigbag';
            else if (resolvedPackaging === "Breakbulk") gcAddPackingEl.value = 'special';
            else if (resolvedPackaging === "A granel") gcAddPackingEl.value = 'standard';
            const packingEv = new Event('change', { bubbles: true });
            packingEv.isProgrammatic = true;
            gcAddPackingEl.dispatchEvent(packingEv);
        }

        // Una vez sincronizados por completo los selectores de categoría y producto, ejecutar pills de métodos
        let family = 'general';
        if (resolvedIsBigBags || resolvedPackaging === 'Big Bags' || resolvedProduct === 'Big Bags (Minerales/Cemento)') family = 'bigbags';
        else if (resolvedPackaging === 'Palets' || resolvedProduct === 'Carga Paletizada') family = 'paletizado';
        else if (hasEnvase) family = isPallet ? 'paletizado' : 'bigbags';
        else if (resolvedIsBulk || cargoTypeLower.match(/trigo|maiz|soja|cebada|carbon|mineral|bauxita/)) family = 'granel';
        else if (isPallet || cargoTypeLower.match(/paletiz|pallet|madera|papel/)) family = 'paletizado';
        else if (isBigBag || cargoTypeLower.match(/big bag|cemento|fertilizante/)) family = 'bigbags';
        else if (isBreakbulk || cargoTypeLower.match(/maquinaria|pieza|voluminos|yate|transformador|eolico|project|heavy/)) family = 'proyecto';

        clickMethodPill(methodLoadLower, family, 'pol');
        clickMethodPill(methodDischLower || methodLoadLower, family, 'pod');

        // Estabilización inmediata de POD tras selectores de equipo y pills
        if (Number.isFinite(explicitDischargeRate) && explicitDischargeRate > 0) {
            unlockAndStabilizePodInputs(explicitDischargeRate);
        }

        // 3. SINCRONIZACIÓN DE ESTADO GLOBAL
        const routeState = {
            ...(p.pol ? { pol: p.pol } : {}),
            ...(p.pod ? { pod: p.pod } : {}),
            ...(resolvedCategory ? {
                cargoCategory: resolvedCategory,
                cargoProduct: resolvedProduct,
                cargoType: resolvedCategory,
                productoEspecifico: resolvedProduct,
                productSpecific: resolvedProduct,
                cargoSpecification: resolvedSpecification,
                cargo_specification: resolvedSpecification,
                especificacionCargaId: resolvedSpecification,
                packaging: resolvedPackaging,
                packingType: resolvedPackingType,
                isBulk: resolvedIsBulk,
                isBigBags: resolvedIsBigBags,
            } : {}),
        };
        const tonnage = Number(p.tonnage);
        const loadingRate = Number(p.ritmo_carga ?? p.loadingRate ?? p.loadRate ?? p.loading_rate ?? p.ratePOL);
        const dischargeRate = Number(p.ritmo_descarga ?? p.dischargeRate ?? p.dischRate ?? p.discharge_rate ?? p.ratePOD);
        if (Number.isFinite(tonnage) && tonnage > 0) {
            Object.assign(routeState, { tonnage, cargo: tonnage, cargoQty: tonnage, cargoQuantity: tonnage });
        }
        if (Number.isFinite(loadingRate) && loadingRate > 0) {
            Object.assign(routeState, { loadRate: loadingRate, ratePOL: loadingRate, ritmoRealPol: loadingRate, ritmoMode: "auto", ritmoMode_pol: "auto", ritmo_carga: loadingRate });
        }
        if (Number.isFinite(dischargeRate) && dischargeRate > 0) {
            Object.assign(routeState, { dischargeRate, dischRate: dischargeRate, ratePOD: dischargeRate, ritmoRealPod: dischargeRate, ritmoMode_pod: "auto", podCalcMode: "auto", ritmo_descarga: dischargeRate });
        }
        if (hasProjectCargoData) {
            Object.assign(routeState, {
                pesoUnitario: unitWeightMT,
                unitWeightMT,
                largo: length,
                length,
                ancho: width,
                width,
                alto: height,
                height,
                handlingMode,
                projectHandlingMode: handlingMode,
                projectCargo: {
                    unitWeightMT,
                    pesoUnitario: unitWeightMT,
                    length,
                    largo: length,
                    width,
                    ancho: width,
                    height,
                    alto: height,
                    handlingMode,
                    dimensions: {
                        lengthM: length,
                        widthM: width,
                        heightM: height,
                    },
                },
            });
        }
        if (Object.keys(routeState).length > 0) {
            if (!window.State) window.State = {};
            Object.assign(window.State, routeState);
            window.SeaCharterStore?.set?.(routeState, { force: true, source: "assistant-update-fields" });
            window.updateGlobalVoyageParams?.(routeState, { source: "assistant-update-fields" });
            window.useVoyageStore?.getState?.().applyNlpScenario?.(routeState);
            window.VoyageDraftStore?.getState?.().applyNlpScenario?.(routeState);
            if (hasProjectCargoData && typeof window.actualizarCamposTipoCarga === 'function') {
                window.actualizarCamposTipoCarga();
            }
        }

        // 🛡️ Blindaje de ritmos operativos frente a presets de equipo automáticos (ej. Bombas Neumáticas)
        if (Number.isFinite(loadingRate) && loadingRate > 0) {
            if (typeof window !== 'undefined') {
                window.isAiInjectedRate = true;
                window.craneInputsManuallyTouched_pol = false;
            }
            window.setRitmoMode?.("auto", "pol", { commit: true, deferCalculations: true });
            if (window.State) {
                window.State.ritmoMode = "auto";
                window.State.ritmoMode_pol = "auto";
                window.State.loadRate = loadingRate;
                window.State.ratePOL = loadingRate;
                window.State.ritmoRealPol = loadingRate;
                window.State.tpdAutoSombraPol = loadingRate;
            }
            updateInputs(["rate-load", "loading-rate", "gc-laytime-load-val", "load-rate"], loadingRate);
            const loadInput = document.getElementById("rate-load");
            if (loadInput) {
                loadInput.value = String(loadingRate);
                loadInput.readOnly = true;
                loadInput.dataset.manualOverride = "false";
                loadInput.dataset.draftCalcMode = "auto";
                loadInput.dataset.aiInjected = "true";
            }
            if (typeof window.section2LocalState === "object") {
                window.section2LocalState.rateStandard_pol = loadingRate;
                window.section2LocalState.ritmoMode_pol = "auto";
            }
        }
        if (Number.isFinite(dischargeRate) && dischargeRate > 0) {
            if (typeof window !== 'undefined') {
                window.isAiInjectedRate = true;
                window.craneInputsManuallyTouched_pod = false;
            }
            window.setRitmoMode?.("auto", "pod", { commit: true, deferCalculations: true });
            updateInputs(["rate-disch", "discharge-rate", "gc-laytime-disch-val"], dischargeRate);
            const dischInput = document.getElementById("rate-disch") || document.querySelector('[name="rate-disch"]');
            if (dischInput) {
                dischInput.value = String(dischargeRate);
                dischInput.readOnly = true;
                dischInput.dataset.manualOverride = "false";
                dischInput.dataset.podCalcMode = "auto";
                dischInput.dataset.draftCalcMode = "auto";
                dischInput.dataset.aiInjected = "true";
                const nativeSet = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
                if (nativeSet) nativeSet.call(dischInput, String(dischargeRate));
                dischInput.dispatchEvent(new Event("input", { bubbles: true }));
                dischInput.dispatchEvent(new Event("change", { bubbles: true }));
            }
            const podState = {
                ritmoMode_pod: "auto", podCalcMode: "auto",
                dischRate: dischargeRate, dischargeRate: dischargeRate, ratePOD: dischargeRate,
                ritmoRealPod: dischargeRate, tpdAutoSombraPod: dischargeRate
            };
            if (window.State) Object.assign(window.State, podState);
            if (window.SeaCharterStore?.set) window.SeaCharterStore.set(podState, { force: true });
            if (typeof window.section2LocalState === "object") {
                window.section2LocalState.rateStandard_pod = dischargeRate;
                window.section2LocalState.ritmoMode_pod = "auto";
            }
        }
        if (typeof window.setRitmoManualIndicator === "function") {
            if (Number.isFinite(loadingRate) && loadingRate > 0) window.setRitmoManualIndicator("pol", false);
            if (Number.isFinite(dischargeRate) && dischargeRate > 0) window.setRitmoManualIndicator("pod", false);
        }
        if ((Number.isFinite(loadingRate) && loadingRate > 0) || (Number.isFinite(dischargeRate) && dischargeRate > 0)) {
            window.recalcularDiasPuerto?.();
            window.forceRefreshCalculations?.();
        }

        if (selectedRoutePorts) {
            if (typeof window.injectVoyageScenario !== 'function' || typeof window.finalizeAssistantVoyageInjection !== 'function') {
                throw new Error('El motor de inyección de viaje todavía no está disponible.');
            }

            const validatedScenario = {
                ...p,
                pol: selectedRoutePorts.pol.officialLabel,
                pod: selectedRoutePorts.pod.officialLabel,
                pol_port: selectedRoutePorts.pol,
                pod_port: selectedRoutePorts.pod,
                cargo_qty: Number(p.tonnage ?? p.cargo_qty ?? p.cargoQty) || 0,
                cargo_category: resolvedCategory,
                cargoCategory: resolvedCategory,
                categoriaCarga: resolvedCategory,
                category: resolvedCategory,
                cargo_product: resolvedProduct,
                cargoProduct: resolvedProduct,
                productoEspecifico: resolvedProduct,
                product: resolvedProduct,
                cargo_type: resolvedProduct || resolvedCategory,
                cargoType: resolvedCategory,
                cargo_specification: resolvedSpecification,
                cargoSpecification: resolvedSpecification,
                especificacionCargaId: resolvedSpecification,
                packaging: resolvedPackaging,
                packingType: resolvedPackingType,
                methodPOL: resolvedMethodPOL,
                methodPOD: resolvedMethodPOD,
                loading_method: resolvedLoadingMethod,
                discharge_method: resolvedDischargeMethod,
                loadingMethod: resolvedLoadingMethod,
                dischargeMethod: resolvedDischargeMethod,
                laydays: p.laydayStart ?? p.laydays,
                cancelling: p.cancelling,
                loading_rate: Number(loadingRate || p.loadingRate || p.loading_rate) || 0,
                discharge_rate: Number(dischargeRate || p.dischargeRate || p.discharge_rate) || 0,
                ratePOL: Number(loadingRate || p.ratePOL) || 0,
                ratePOD: Number(dischargeRate || p.ratePOD) || 0,
                loadRate: Number(loadingRate || p.loadRate) || 0,
                dischRate: Number(dischargeRate || p.dischRate) || 0,
                ritmo_carga: Number(loadingRate || p.ritmo_carga) || 0,
                ritmo_descarga: Number(dischargeRate || p.ritmo_descarga) || 0,
                ritmoMode: "auto",
                ritmoMode_pol: "auto",
                ritmoMode_pod: "auto",
                podCalcMode: "auto",
            };
            const injectionResult = window.injectVoyageScenario(validatedScenario, { deferFinalActions: true });
            await window.finalizeAssistantVoyageInjection(injectionResult, { forceRouteCalculation: true });
        }

        if (!isMapView) {
            if (p.ritmo_carga || p.ritmo_descarga || p.loadingRate || p.dischargeRate) window.recalcularDiasPuerto?.();
        }

        // Invocación final de auto-clasificación CBAM para asegurar cálculo automático de corredor y emisiones
        const finalCbamCandidate = p.product || resolvedProduct || extractedProductName || "";
        if (finalCbamCandidate && typeof window.updateCargoAutoClassification === 'function') {
            window.updateCargoAutoClassification(finalCbamCandidate);
        }
        if (typeof window.updateCBAMResult === 'function') {
            window.updateCBAMResult();
        }
        if (typeof window.syncCBAMModuleFromCalculator === 'function') {
            window.syncCBAMModuleFromCalculator();
        }
        
        console.log("✅ [Cerebro.ia/update_fields] Inyección completada", p);

        if (typeof BrokerModeManager !== "undefined") {
            BrokerModeManager.setHasBaseCalculation(true);
            if (BrokerModeManager.getIsBrokerMode()) {
                BrokerModeManager.notifyBrokerModeApplied();
            }
        }
        
        return true;
    } catch (error) {
        console.error("❌ [Cerebro.ia/update_fields] Error no controlado durante la inyección", { actionObj, error });
        throw error;
    } finally {
        if (typeof window !== 'undefined') {
            window.__isBatchInjectingCerebro = false;
            window.__AI_INJECTION_IN_PROGRESS__ = false;
            window.updateFieldsActionInProgress = false;
            window.__IS_PROGRAMMATIC_UPDATE__ = false;
            if (originalPrompt) {
                window.prompt = originalPrompt;
            }
            if (typeof window.runEngine === 'function') {
                window.runEngine();
            }
            if (typeof window.syncSuggestedFreightsToModule8 === 'function') {
                window.syncSuggestedFreightsToModule8({ deferEngine: true });
            }
            if (typeof window.handleMasterValidationAndCalculate === 'function') {
                try {
                    await window.handleMasterValidationAndCalculate();
                } catch (calcErr) {
                    console.warn("Aviso en handleMasterValidationAndCalculate tras Cerebro.ia:", calcErr);
                }
            } else if (typeof window.runEngine === 'function') {
                window.runEngine();
            }
            if (typeof window.updateDiagnostic360View === 'function') {
                window.updateDiagnostic360View();
            }
        }
        console.groupEnd();
    }
}

async function executeActionableAiRoute(action) {
  const payload = action?.payload || action || {};
  const pol = String(payload.pol || '').trim();
  const pod = String(payload.pod || '').trim();
  if (!pol || !pod) throw new Error('La acción de ruta requiere POL y POD.');
  if (typeof window.injectVoyageScenario !== 'function' || typeof window.finalizeAssistantVoyageInjection !== 'function') {
    throw new Error('El motor de inyección de viaje todavía no está disponible.');
  }

  const selectedPorts = await selectActionableAiWpiRoute(pol, pod);
  const tonnage = Number(payload.tonnage ?? payload.cargo_qty ?? payload.cargoQty);
  const validatedScenario = {
    ...payload,
    pol: selectedPorts.pol.officialLabel,
    pod: selectedPorts.pod.officialLabel,
    pol_port: selectedPorts.pol,
    pod_port: selectedPorts.pod,
    ...(Number.isFinite(tonnage) && tonnage > 0 ? { cargo_qty: tonnage } : {}),
  };
  const injectionResult = window.injectVoyageScenario(validatedScenario, { deferFinalActions: true });
  await window.finalizeAssistantVoyageInjection(injectionResult, { forceRouteCalculation: true });
  return true;
}

async function executeActionableAiCompleteForm(action) {
  const payload = action?.payload || action || {};
  const pol = String(payload.pol || '').trim();
  const pod = String(payload.pod || '').trim();
  if (!pol || !pod) throw new Error('El formulario completo requiere POL y POD.');

  const selectedPorts = await selectActionableAiWpiRoute(pol, pod);
  const validatedAction = {
    ...payload,
    pol: selectedPorts.pol.officialLabel,
    pod: selectedPorts.pod.officialLabel,
    pol_port: selectedPorts.pol,
    pod_port: selectedPorts.pod,
  };

  if (typeof window.applyAssistantCompleteForm === 'function') {
    return await window.applyAssistantCompleteForm(validatedAction);
  }
  if (typeof window.injectVoyageScenario !== 'function' || typeof window.finalizeAssistantVoyageInjection !== 'function') {
    throw new Error('El motor de inyección de viaje todavía no está disponible.');
  }

  const injectionResult = window.injectVoyageScenario(validatedAction, { deferFinalActions: true });
  await window.finalizeAssistantVoyageInjection(injectionResult, { forceRouteCalculation: true });
  return injectionResult;
}

function createVoyageActionCard(scenario) {
  const isPartial = scenario.is_partial || scenario.defaults_applied?.length > 0;
  const safePol = DOMPurify.sanitize(scenario.pol);
  const safePod = DOMPurify.sanitize(scenario.pod);
  const card = document.createElement("article");
  card.className = "sca-voyage-action";
  card.innerHTML = `
    <div class="sca-voyage-action__eyebrow"><span aria-hidden="true">⚡</span> Motor NLP listo</div>
    <p>${isPartial
      ? `He detectado tu ruta (<strong>${safePol} ➔ ${safePod}</strong>). ¿Quieres inyectarla ya en el motor para ver la ruta preliminar y calculamos el resto después?`
      : `He extraído los datos de tu ruta (<strong>POL: ${safePol}</strong>, <strong>POD: ${safePod}</strong>, <strong>Cantidad: ${scenario.cargo_qty.toLocaleString("es-ES")} MT</strong>). ¿Quieres que los inyecte automáticamente en el Motor NLP para calcular la ruta y los costes?`}</p>
    <dl class="sca-voyage-action__details">
      ${scenario.cargo_type && scenario.cargo_type !== "TBA" ? `<div><dt>Carga</dt><dd>${DOMPurify.sanitize(scenario.cargo_type)}</dd></div>` : ""}
      ${scenario.laydays ? `<div><dt>Laycan</dt><dd>${DOMPurify.sanitize(scenario.laydays === scenario.cancelling ? scenario.laydays : `${scenario.laydays} / ${scenario.cancelling}`)}</dd></div>` : ""}
    </dl>
    ${scenario.port_validation?.clarification ? `<p class="sca-voyage-action__warning"><span aria-hidden="true">⚠</span> ${DOMPurify.sanitize(scenario.port_validation.clarification)}</p>` : ""}
    <button type="button" class="sca-voyage-action__button">${scenario.port_validation?.valid ? (isPartial ? "Inyectar ruta preliminar" : "Sí, inyectar y calcular") : "Inyectar datos y revisar puertos"}</button>
    <p class="sca-voyage-action__status" role="status" aria-live="polite"></p>`;

  const button = card.querySelector(".sca-voyage-action__button");
  const status = card.querySelector(".sca-voyage-action__status");
  button.addEventListener("click", async () => {
    try {
      desbloquearAudioProactivoMadre();
    } catch (_) {}
    if (typeof window.injectVoyageScenario !== "function" || typeof window.finalizeAssistantVoyageInjection !== "function") {
      status.textContent = "El motor de viaje todavía no está disponible.";
      card.classList.add("is-error");
      return;
    }
    button.disabled = true;
    try {
      const selectedPorts = await selectActionableAiWpiRoute(scenario.pol, scenario.pod);
      const validatedScenario = {
        ...scenario,
        pol: selectedPorts.pol.officialLabel,
        pod: selectedPorts.pod.officialLabel,
        pol_port: selectedPorts.pol,
        pod_port: selectedPorts.pod,
      };
      const injectionResult = window.injectVoyageScenario(validatedScenario, { deferFinalActions: true });
      await window.finalizeAssistantVoyageInjection(injectionResult, { forceRouteCalculation: true });
      try {
        evaluarAlertaProactivaMadre(null, window.State);
      } catch (_) {}
      const result = injectionResult;
      card.classList.add("is-injected");
      button.textContent = result?.requiresPortSelection
        ? "Datos inyectados · selección pendiente"
        : result?.routeOnly
          ? "Ruta preliminar en cálculo"
          : "Datos inyectados · cálculo iniciado";
      status.textContent = result?.requiresPortSelection
        ? "DraftVoyage actualizado. Selecciona el puerto correcto en los desplegables resaltados."
        : result?.routeOnly
          ? "Ruta y fallbacks seguros inyectados. Los datos operativos pueden completarse después."
          : "DraftVoyage y módulos operativos actualizados correctamente.";
    } catch (error) {
      console.error("❌ [Cerebro.ia/VoyageCard] Error inyectando escenario", { scenario, error });
      button.disabled = false;
      card.classList.add("is-error");
      status.textContent = "No se pudieron inyectar los datos. Revisa los campos e inténtalo de nuevo.";
    }
  });
  return card;
}

function createCalculatorAutofillActionCard(action) {
  const cargoQuantity = Number(action.cargo_qty) || 0;
  const requiredDwt = Number(action.dwt ?? action.required_dwt) || 0;
  const loadingRate = Number(action.ratePOL ?? action.loading_rate) || 0;
  const dischargeRate = Number(action.ratePOD ?? action.discharge_rate) || 0;
  const cargoType = String(action.cargo_type || "Carga").trim();
  const vesselClass = String(action.vessel_class || "Buque estándar").trim();
  const loadingMethodLabel = String(action.loading_method?.label || action.methodPOL || "").trim();
  const dischargeMethodLabel = String(action.discharge_method?.label || action.methodPOD || "").trim();
  const methodSummary = String(action.method_summary || action.loading_method?.family || loadingMethodLabel || "método recomendado").trim();
  const summary = `He registrado los ritmos (${loadingRate.toLocaleString("es-ES")} TM/día carga, ${dischargeRate.toLocaleString("es-ES")} TM/día descarga). Para tus ${cargoQuantity.toLocaleString("es-ES")} MT de ${cargoType}, he calculado que necesitas un buque ${vesselClass} de al menos ${requiredDwt.toLocaleString("es-ES")} DWT, y sugiero operar con ${methodSummary}.`;
  const card = document.createElement("article");
  card.className = "sca-voyage-action sca-calculator-action";
  card.dataset.role = "assistant";
  card.dataset.messageText = `${summary} ¿Configuramos todos estos parámetros en la calculadora de una vez?`;
  card.innerHTML = `
    <div class="sca-voyage-action__eyebrow">Autocompletado deductivo</div>
    <p>${DOMPurify.sanitize(summary)}</p>
    <p class="sca-calculator-action__question">¿Configuramos todos estos parámetros en la calculadora de una vez?</p>
    <dl class="sca-voyage-action__details">
      <div><dt>POL</dt><dd>${loadingRate.toLocaleString("es-ES")} TM/día · ${DOMPurify.sanitize(loadingMethodLabel)}</dd></div>
      <div><dt>POD</dt><dd>${dischargeRate.toLocaleString("es-ES")} TM/día · ${DOMPurify.sanitize(dischargeMethodLabel)}</dd></div>
      <div><dt>Buque</dt><dd>${DOMPurify.sanitize(vesselClass)} · ${requiredDwt.toLocaleString("es-ES")} DWT</dd></div>
    </dl>
    <button type="button" class="sca-voyage-action__button">⚡ Autocompletar: Ritmos, Grúas y Buque</button>
    <p class="sca-voyage-action__status" role="status" aria-live="polite"></p>`;

  const button = card.querySelector(".sca-voyage-action__button");
  const status = card.querySelector(".sca-voyage-action__status");
  button.addEventListener("click", () => {
    if (typeof window.applyAssistantCalculatorAutofill !== "function") {
      status.textContent = "La Calculadora todavía no está disponible.";
      card.classList.add("is-error");
      return;
    }
    button.disabled = true;
    try {
      const autofillEvent = new CustomEvent("sea-assistant:calculator-autofill", {
        detail: { payload: action, result: null },
      });
      window.dispatchEvent(autofillEvent);
      const result = autofillEvent.detail.result;
      if (!result?.applied) throw new Error("Calculator autofill was not handled");
      card.classList.add("is-injected");
      button.textContent = "Parámetros aplicados en bloque";
      status.textContent = result?.cargoPreserved
        ? "Ritmos, métodos, DWT y clase actualizados; se conservó la carga ya indicada."
        : "Carga, ritmos, métodos, DWT y clase actualizados simultáneamente.";
    } catch (error) {
      console.error("❌ [Cerebro.ia/AutofillCard] Error aplicando parámetros", { action, error });
      button.disabled = false;
      card.classList.add("is-error");
      status.textContent = "No se pudieron aplicar los parámetros. Revisa la Calculadora e inténtalo de nuevo.";
    }
  });
  return card;
}

function formatTime() {
  return new Intl.DateTimeFormat("es", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date());
}

function readElementValue(...ids) {
  for (const id of ids) {
    const element = document.getElementById(id);
    if (!element) continue;
    const value = "value" in element ? element.value : element.textContent;
    const normalized = String(value ?? "").trim();
    if (normalized) return normalized;
  }
  return "";
}

function firstText(...values) {
  return values
    .map((value) => String(value ?? "").trim())
    .find(Boolean) || "";
}

function firstNumber(...values) {
  for (const value of values) {
    if (value === null || value === undefined || value === "") continue;
    const match = String(value).match(/-?\d[\d,.]*/);
    if (!match) continue;
    const number = Number(match[0].replace(/,/g, ""));
    if (Number.isFinite(number)) return number;
  }
  return null;
}

function toSerializableSnapshot(value) {
  const visited = new WeakSet();
  const serialized = JSON.stringify(value, (_key, entry) => {
    if (typeof entry === "function" || typeof entry === "symbol") return undefined;
    if (!entry || typeof entry !== "object") return entry;
    if (entry instanceof Date) return entry.toISOString();
    if (typeof File !== "undefined" && entry instanceof File) {
      return { name: entry.name, size: entry.size, type: entry.type, lastModified: entry.lastModified };
    }
    if (visited.has(entry)) return undefined;
    visited.add(entry);
    return entry;
  });
  return serialized ? JSON.parse(serialized) : {};
}

function collectCalculationData() {
  const calculatorState = window.SeaCharterStore?.getState?.() || window.State || {};
  const calculatedState = window.GlobalStore?.calculatedState || window.CalculatedState || {};
  const voyageDraft = window.VoyageDraftStore?.getState?.().draft || {};
  const activeModule = getActiveModuleDescriptor();
  const screenContext = collectChatContext();

  return toSerializableSnapshot({
    generatedAt: new Date().toISOString(),
    activeCalculator: activeModule,
    route: {
      pol: firstText(calculatorState.pol, calculatedState.route?.pol, voyageDraft.pol?.name, readElementValue("port-pol", "map-port-pol")),
      pod: firstText(calculatorState.pod, calculatedState.route?.pod, voyageDraft.pod?.name, readElementValue("port-pod", "map-port-pod")),
      ballastPort: firstText(calculatorState.portBallast, calculatedState.route?.ballastPort, readElementValue("port-ballast", "map-port-ballast")),
      distanceNm: firstNumber(calculatorState.totalMiles, calculatedState.totalDistance, calculatedState.totalDistanceNm, readElementValue("sync-miles-label")),
      laycanStart: firstText(calculatorState.laydays, calculatorState.laycan?.laydays, calculatedState.laycan?.laydays, voyageDraft.laycan?.laydays),
      laycanEnd: firstText(calculatorState.cancelling, calculatorState.laycan?.cancelling, calculatedState.laycan?.cancelling, voyageDraft.laycan?.cancelling),
    },
    cargo: {
      tonnes: firstNumber(calculatorState.cargoQty, calculatorState.cargoQuantity, calculatorState.cargo, calculatedState.cargoQuantity, calculatedState.cargo?.quantity, voyageDraft.cargo?.quantity, readElementValue("cargo-qty", "cargo-quantity", "cargo-tonnage")),
      type: firstText(calculatorState.cargoProduct, calculatorState.cargoType, calculatedState.cargoType, calculatedState.cargo?.typeLabel, voyageDraft.cargo?.product, voyageDraft.cargo?.type, readElementValue("cargo-product", "cargo-type")),
      packaging: firstText(calculatorState.packaging, calculatorState.packageType, calculatedState.cargo?.packaging, voyageDraft.cargo?.packaging, readElementValue("cargo-packaging", "packaging-type", "tipo-empaque")),
      stowageFactor: firstNumber(calculatorState.stowageFactor, calculatedState.cargo?.stowageFactor, readElementValue("stowage-factor")),
      tolerancePercent: firstNumber(calculatorState.cargoTolerance, calculatedState.cargo?.tolerance, readElementValue("cargo-tolerance")),
    },
    operations: {
      loadingMethod: firstText(document.getElementById("metodo_carga")?.selectedOptions?.[0]?.textContent, calculatorState.loadMethod),
      dischargeMethod: firstText(document.getElementById("metodo_descarga_pod")?.selectedOptions?.[0]?.textContent, calculatorState.dischargeMethod),
      loadingRateTonnesDay: firstNumber(readElementValue("rate-load", "gc-laytime-load-val"), calculatorState.loadRate, calculatedState.loadRate),
      dischargeRateTonnesDay: firstNumber(readElementValue("rate-disch", "gc-laytime-disch-val"), calculatorState.dischRate, calculatorState.dischargeRate, calculatedState.dischargeRate),
      loadingLaytime: firstText(readElementValue("laytime-load-condition", "gc-laytime-load-cond"), calculatorState.laytimeLoadCondition),
      dischargeLaytime: firstText(readElementValue("laytime-disch-condition", "gc-laytime-disch-cond"), calculatorState.laytimeDischCondition),
      totalDays: firstNumber(calculatorState.totalDays, calculatedState.totalDays, readElementValue("print-total-days")),
      portDays: firstNumber(calculatorState.totalPortDays, calculatedState.totalPortDays, readElementValue("print-port-days")),
      ballastSpeedKnots: firstNumber(calculatorState.spdBallast, readElementValue("speed-ballast")),
      ladenSpeedKnots: firstNumber(calculatorState.spdLaden, readElementValue("speed-laden")),
    },
    commercial: {
      freightBuyUsdTon: firstNumber(calculatorState.freightBuy, calculatedState.freightBuy, readElementValue("freight-buy")),
      freightSellUsdTon: firstNumber(calculatorState.freightSell, calculatedState.freightSell, readElementValue("freight-sell")),
      breakEvenUsdTon: firstNumber(calculatorState.breakEven, calculatedState.breakEven, readElementValue("res-break-even")),
      tceUsdDay: firstNumber(calculatorState.tceOwner, calculatedState.tce, readElementValue("res-tce-label", "print-tce-owner")),
      ownerMarginPercent: firstNumber(calculatorState.marginOwner, readElementValue("margin-owner")),
      chartererMarginPercent: firstNumber(calculatorState.marginCharterer, readElementValue("margin-charterer")),
      commissionPercent: firstNumber(calculatorState.commPct, readElementValue("commission-pct")),
    },
    screenContext,
    calculatorState,
    calculatedState,
    voyageDraft,
  });
}

function collectMarketData() {
  const calculatorState = window.SeaCharterStore?.getState?.() || window.State || {};
  const referenceData = window.SeaCharterMarketReferenceData || {};
  const intelligencePanel = window.SeaCharterMarketIntelligencePanel?.getData?.() || {};
  const aisFreightRates = window.aisMarketFreightRates || {};

  return toSerializableSnapshot({
    generatedAt: new Date().toISOString(),
    bdi: firstNumber(referenceData.bdi, referenceData.BDI, referenceData.bdiIndex, referenceData.bdi_index, readElementValue("baltic-spot-value")),
    bunkers: {
      region: firstText(calculatorState.bunkerRegion, calculatorState.bunkerDetectedRegion),
      vlsfoUsdTon: firstNumber(referenceData.vlsfo, referenceData.VLSFO, referenceData.vlsfoPrice, calculatorState.priceSea, readElementValue("price-sea")),
      ifo380UsdTon: firstNumber(referenceData.ifo380, referenceData.IFO380, referenceData.ifo380Price, calculatorState.priceIfo, readElementValue("price-ifo")),
      mgoUsdTon: firstNumber(referenceData.mgo, referenceData.MGO, referenceData.mgoPrice, calculatorState.pricePort, readElementValue("price-port")),
    },
    carbon: {
      euAllowanceEurTon: firstNumber(referenceData.euCarbonPrice, referenceData.eua, calculatorState.euCarbonPrice, readElementValue("eu-carbon-price")),
      etsRouteFactor: firstNumber(calculatorState.etsRouteFactor),
    },
    freightBenchmarks: intelligencePanel,
    aisFreightRates,
    referenceData,
  });
}

function getActiveModuleDescriptor() {
  const normalizedLang = resolveActiveAssistantLang();
  const dict = MODULE_LABELS[normalizedLang] || MODULE_LABELS.es;

  if (document.getElementById("tracking-live-overlay")?.classList.contains("is-open")) {
    return { id: "tracking", name: dict.tracking || "Tracking" };
  }
  if (document.getElementById("dual-mode-overlay")) {
    return { id: "dual", name: normalizedLang === "en" ? "DUAL MODE" : (normalizedLang === "fr" ? "MODE DUAL" : "MODO DUAL") };
  }

  const activeView = document.querySelector(".view-section.active-block, .view-section.active-flex");
  const moduleId = activeView?.id?.replace(/^view-/, "") || "map";
  return { id: moduleId, name: dict[moduleId] || MODULE_LABELS.es[moduleId] || moduleId.toUpperCase() };
}

function getActiveModule() {
  return getActiveModuleDescriptor().name;
}

function getDualModeContext() {
  const dualView = document.querySelector("#dual-mode-overlay dual-trading-chartering-view");
  const context = dualView?.getAssistantContext?.();
  return context && typeof context === "object" ? context : null;
}

function getHighlightedClauses(contractType) {
  const prefix = contractType === "ASBATANKVOY" ? "asb" : "gc";
  const container = document.getElementById(`${prefix}-clauses-selector-container`);
  if (!container) return [];

  return Array.from(container.querySelectorAll('input[type="checkbox"]:checked'))
    .map((checkbox) => {
      const label = container.querySelector(`label[for="${checkbox.id}"]`);
      return String(label?.textContent || "").trim();
    })
    .filter(Boolean);
}

function collectModuleScreenContext(moduleId = getActiveModuleDescriptor().id) {
  const state = window.SeaCharterStore?.getState?.() || window.State || {};
  const calculatedState = window.GlobalStore?.calculatedState || window.CalculatedState || {};
  const voyageDraft = window.VoyageDraftStore?.getState?.().draft || {};
  const trackingState = window.TrackingStore?.getState?.() || {};
  const workflowState = window.HeaderWorkflowStore?.getState?.() || {};
  const basicRiskResult = evaluateBasicRisks(collectBasicRiskContext());
  const pol = firstText(state.pol, voyageDraft.pol?.name, readElementValue("port-pol", "map-port-pol", "sync-pol-label"));
  const pod = firstText(state.pod, voyageDraft.pod?.name, readElementValue("port-pod", "map-port-pod", "sync-pod-label"));
  const distanceNm = firstNumber(
    calculatedState.totalDistance,
    calculatedState.totalDistanceNm,
    window.GlobalStore?.routeResult?.totalDistance,
    trackingState.operationalMetrics?.totalDistanceNm,
    readElementValue("sync-miles-label"),
  );
  const cargoQuantity = firstNumber(
    state.cargoQty,
    state.cargoQuantity,
    state.quantity,
    voyageDraft.cargo?.quantity,
    readElementValue("cargo-qty", "cargo-quantity", "cargo-tonnage", "matching-cargo-quantity"),
  );
  const cargoType = firstText(
    state.cargoProduct,
    state.cargoType,
    voyageDraft.cargo?.type,
    voyageDraft.cargo?.product,
    readElementValue("cargo-product", "cargo-type", "matching-cargo-type"),
  );
  const densityCount = firstNumber(readElementValue("ais-density-count", "buques-count"));
  const matchingResultCount = firstNumber(
    document.getElementById("btn-sync-neon-matching")?.dataset?.matchingResultCount,
    readElementValue("matching-viable-count", "matching-compatible-count"),
  );
  const matchingValidation = document.getElementById("matching-execution-validation");

  return {
    moduleId,
    pol,
    pod,
    distanceNm,
    cargoQuantity,
    cargoType,
    laycanStart: firstText(state.laydays, state.laycan?.laydays, voyageDraft.laycan?.laydays, readElementValue("map-laycan-date", "match-laycan-start", "gc-laycan-date")),
    laycanEnd: firstText(state.cancelling, state.laycan?.cancelling, voyageDraft.laycan?.cancelling, readElementValue("map-cancelling-date", "match-laycan-end", "gc-cancel-date")),
    freightRate: firstNumber(readElementValue("freight-sell", "ais-rate-fair"), state.freightSell, calculatedState.freightSell),
    tce: firstNumber(state.tceOwner, calculatedState.tce, readElementValue("res-tce-label", "print-tce-owner")),
    loadRate: firstNumber(readElementValue("rate-load", "gc-laytime-load-val"), state.loadRate, calculatedState.loadRate),
    dischargeRate: firstNumber(readElementValue("rate-disch", "gc-laytime-disch-val"), state.dischRate, state.dischargeRate, calculatedState.dischRate),
    analysisReady: Boolean(document.querySelector("#view-decisiones [data-analysis-ready='true'], #view-decisiones .dss-results:not([hidden])")),
    hasRisks: basicRiskResult.alerts > 0,
    basicRisks: basicRiskResult.risks,
    hasVessel: Boolean(trackingState.vessel),
    hasContract: Boolean(trackingState.contractPayload || trackingState.referenceValidated),
    positionUpdatedAt: trackingState.operationalMetrics?.aisUpdatedAt || "",
    densityCalculated: densityCount !== null && densityCount >= 0 && readElementValue("ais-density-count", "buques-count") !== "--",
    densityCount,
    supplyCoefficient: firstNumber(readElementValue("ais-supply-coefficient", "coeficiente-oferta")),
    validationMessage: matchingValidation && !matchingValidation.classList.contains("hidden")
      ? firstText(matchingValidation.dataset.missingFields, matchingValidation.textContent)
      : "",
    resultCount: matchingResultCount,
    contractGenerated: Boolean(workflowState.charterPartyGenerated),
    contractAccepted: Boolean(workflowState.contractAccepted),
    contractReference: firstText(workflowState.charterPartyReference, state.contractReference, readElementValue("contract-reference", "audit-contract-reference")),
    auditReportGenerated: Boolean(workflowState.auditReportGenerated),
  };
}

function scrapeVisiblePdaBreakdown() {
  try {
    const containers = Array.from(document.querySelectorAll('div, section, details, .accordion-item, .card'));
    const pdaContainer = containers.find(el => {
      const text = el.textContent || '';
      return text.includes('Desglose PDA Estimado') && text.includes('Agencia y Despacho');
    });
    if (pdaContainer) {
      return pdaContainer.innerText.replace(/\n{3,}/g, '\n').trim();
    }
    const calcState = window.GlobalStore?.calculatedState || window.CalculatedState || {};
    if (calcState.portCosts || calcState.pda) return JSON.stringify(calcState.portCosts || calcState.pda);
  } catch (error) {
    console.error("❌ [Cerebro.ia/Contexto] Error leyendo el desglose PDA", error);
  }
  return "Desglose de PDA no disponible o no visible en pantalla.";
}

function collectChatContext() {
  const state = window.SeaCharterStore?.getState?.() || window.State || {};
  const calculatedState = window.GlobalStore?.calculatedState || window.CalculatedState || {};
  const voyageDraft = window.VoyageDraftStore?.getState?.().draft || {};
  const roleMode = window.getGlobalViewMode?.() || window.globalViewMode;
  const activeModuleDescriptor = getActiveModuleDescriptor();
  const activeModule = getActiveModule();
  const moduleScreenContext = collectModuleScreenContext(activeModuleDescriptor.id);
  const proactiveEvaluation = evaluateModuleSuggestions(activeModuleDescriptor.id, moduleScreenContext);
  const dualModeContext = getDualModeContext();
  const contractType = firstText(
    activeModule === "EDITOR ASBATANKVOY" ? "ASBATANKVOY" : "",
    activeModule === "EDITOR" ? "GENCON" : "",
    readElementValue("charter-party-standard"),
    state.charterPartyStandard,
    "GENCON",
  ).toUpperCase();
  const cargoQuantity = firstNumber(
    state.cargoQty,
    state.cargoQuantity,
    voyageDraft.cargo?.quantity,
    readElementValue("cargo-qty", "cargo-quantity", "cargo-tonnage"),
  );
  const cargoType = firstText(
    state.cargoProduct,
    state.cargoType,
    voyageDraft.cargo?.type,
    voyageDraft.cargo?.product,
    readElementValue("cargo-product", "cargo-type", "matching-cargo-type"),
  );
  const loadMethodSelect = document.getElementById("metodo_carga");
  const dischargeMethodSelect = document.getElementById("metodo_descarga_pod");
  const weatherSnapshot = voyageDraft.weather && typeof voyageDraft.weather === "object"
    ? voyageDraft.weather
    : null;

  const draftVoyageContext = {
    POL: firstText(state.pol, voyageDraft.pol?.name, readElementValue("port-pol", "map-port-pol")),
    POD: firstText(state.pod, voyageDraft.pod?.name, readElementValue("port-pod", "map-port-pod")),
    cantidadMT: cargoQuantity,
    tipoCarga: cargoType,
    dwt: firstNumber(state.dwt, state.vesselDwt, voyageDraft.vessel?.dwt, readElementValue("vessel-dwt")),
    claseBuque: firstText(state.class, voyageDraft.vessel?.vesselClass, readElementValue("vessel-badge")),
    metodoCargaPOL: firstText(loadMethodSelect?.selectedOptions?.[0]?.textContent, state.loadMethod),
    metodoDescargaPOD: firstText(dischargeMethodSelect?.selectedOptions?.[0]?.textContent, state.dischargeMethod),
  };

  return {
    uiLanguage: getUILanguage(),
    modulo: activeModule,
    moduloId: activeModuleDescriptor.id,
    rol: roleMode === "charterer" ? "Fletador/Charterer" : "Armador/Shipowner",
    datosModulo: moduleScreenContext,
    sugerenciasProactivas: proactiveEvaluation.issues,
    draftVoyage: draftVoyageContext,
    meteorologia: weatherSnapshot,
    operativos: {
      puertos: {
        POL: firstText(state.pol, voyageDraft.pol?.name, readElementValue("port-pol", "map-port-pol")),
        POD: firstText(state.pod, voyageDraft.pod?.name, readElementValue("port-pod", "map-port-pod")),
        lastre: firstText(state.portBallast, readElementValue("port-ballast", "map-port-ballast")),
      },
      laycan: {
        inicio: firstText(state.laydays, state.laycan?.laydays, voyageDraft.laycan?.laydays, readElementValue("map-laycan-date", "match-laycan-start")),
        fin: firstText(state.cancelling, state.laycan?.cancelling, voyageDraft.laycan?.cancelling, readElementValue("map-cancelling-date", "match-laycan-end")),
      },
      ritmosToneladasDia: {
        carga: firstNumber(readElementValue("rate-load", "gc-laytime-load-val"), state.loadRate, calculatedState.loadRate),
        descarga: firstNumber(readElementValue("rate-disch", "gc-laytime-disch-val"), state.dischRate, state.dischargeRate, calculatedState.dischRate),
      },
      carga: {
        cantidadMT: cargoQuantity,
        tipo: cargoType,
      },
      terminosTiempoPlancha: {
        POL: firstText(readElementValue("laytime-load-condition", "gc-laytime-load-cond"), state.laytimeLoadCondition),
        POD: firstText(readElementValue("laytime-disch-condition", "gc-laytime-disch-cond"), state.laytimeDischCondition),
      },
    },
    financieros: {
      precioFinalUsdPorTonelada: firstNumber(readElementValue("freight-sell"), state.freightSell, state.sugCharterer, calculatedState.freightSell),
      tceUsdDia: firstNumber(state.tceOwner, calculatedState.tce, readElementValue("res-tce-label", "print-tce-owner")),
      margenes: {
        armadorPct: firstNumber(readElementValue("margin-owner"), state.marginOwner),
        fletadorPct: firstNumber(readElementValue("margin-charterer"), state.marginCharterer),
        beneficioArmadorUsd: firstNumber(state.netProfitOwner, calculatedState.netProfitOwner),
        beneficioFletadorUsd: firstNumber(state.netProfitCharterer, calculatedState.netProfitCharterer),
      },
      desglosePDAs: scrapeVisiblePdaBreakdown(), 
      ...(dualModeContext ? { modoDual: dualModeContext } : {}),
    },
    contrato: {
      tipo: contractType,
      clausulasDestacadas: ["gencon", "asbatankvoy", "editor"].includes(activeModuleDescriptor.id) 
        ? getHighlightedClauses(contractType) 
        : [],
    },
  };
}

function collectBasicRiskContext() {
  const state = window.SeaCharterStore?.getState?.() || window.State || {};
  const calculatedState = window.GlobalStore?.calculatedState || window.CalculatedState || {};
  const voyageDraft = window.VoyageDraftStore?.getState?.().draft || {};

  return {
    pol: firstText(state.pol, voyageDraft.pol?.name, readElementValue("port-pol", "map-port-pol")),
    pod: firstText(state.pod, voyageDraft.pod?.name, readElementValue("port-pod", "map-port-pod")),
    loadRate: firstNumber(readElementValue("rate-load", "gc-laytime-load-val"), state.loadRate, calculatedState.loadRate),
    dischargeRate: firstNumber(readElementValue("rate-disch", "gc-laytime-disch-val"), state.dischRate, state.dischargeRate, calculatedState.dischRate),
    role: window.getGlobalViewMode?.() || window.globalViewMode,
    loadTerms: firstText(readElementValue("laytime-load-condition", "gc-laytime-load-cond"), state.laytimeLoadCondition),
    dischargeTerms: firstText(readElementValue("laytime-disch-condition", "gc-laytime-disch-cond"), state.laytimeDischCondition),
  };
}

function createAiAlertsStore(toggleButton) {
  const badge = toggleButton.querySelector(".sea-assistant-alert-badge");
  let aiAlerts = 0;

  let currentEvaluation = { moduleId: "map", moduleName: MODULE_LABELS.es?.map || MODULE_LABELS.map, alerts: 0, issues: [] };

  const render = () => {
    const hasAlerts = aiAlerts > 0;
    toggleButton.dataset.aiAlerts = String(aiAlerts);
    toggleButton.classList.toggle("has-ai-alerts", hasAlerts);
    if (badge) {
      badge.hidden = !hasAlerts;
      badge.textContent = hasAlerts ? `💡 ${aiAlerts > 9 ? "9+" : aiAlerts}` : "";
      badge.setAttribute("aria-label", `${aiAlerts} sugerencia${aiAlerts === 1 ? "" : "s"} de riesgo`);
    }
    const currentLang = typeof getUILanguage === "function"
      ? getUILanguage()
      : (typeof localStorage !== "undefined" && (localStorage.getItem("seacharter_lang") || localStorage.getItem("rodahmar_lang"))) || "es";
    const isEnglish = String(currentLang || "").toLowerCase().startsWith("en");
    toggleButton.title = hasAlerts
      ? (isEnglish ? `💡 Suggestion available in ${currentEvaluation.moduleName}` : `💡 Sugerencia disponible en ${currentEvaluation.moduleName}`)
      : (isEnglish ? "Open SeaCharter Assistant" : "Abrir Asistente SeaCharter");
  };

  const setAlerts = (value) => {
    const normalized = Number.isFinite(Number(value)) ? Math.max(0, Math.trunc(Number(value))) : 0;
    aiAlerts = normalized;
    render();
    window.dispatchEvent(new CustomEvent("seaassistantalertschange", { detail: { aiAlerts } }));
    return aiAlerts;
  };

  const store = {
    get aiAlerts() {
      return aiAlerts;
    },
    getAlerts: () => aiAlerts,
    setAlerts,
    resetAlerts: () => setAlerts(0),
    evaluateBasicRisks: (context) => {
      const result = evaluateBasicRisks(context);
      setAlerts(result.alerts);
      return result;
    },
    evaluateCurrentContext: () => store.evaluateBasicRisks(collectBasicRiskContext()),
    evaluateModule: (moduleId = getActiveModuleDescriptor().id) => {
      const normalizedLang = resolveActiveAssistantLang();
      const moduleName = MODULE_LABELS[normalizedLang]?.[moduleId] || MODULE_LABELS.es?.[moduleId] || moduleId.toUpperCase();
      const data = collectModuleScreenContext(moduleId);
      const result = evaluateModuleSuggestions(moduleId, data);
      currentEvaluation = { moduleId, moduleName, ...result, data };
      setAlerts(result.alerts);
      return currentEvaluation;
    },
    getCurrentEvaluation: () => currentEvaluation,
  };

  store.evaluateCurrentContext = () => store.evaluateModule();

  render();
  return store;
}

function createProactiveGreeting(moduleName, lang) {
  const normalizedLang = resolveActiveAssistantLang(lang);
  const dict = MODULE_LABELS[normalizedLang] || MODULE_LABELS.es;
  const esDict = MODULE_LABELS.es;

  let resolvedModuleName = dict[moduleName];
  if (!resolvedModuleName) {
    const foundKey = Object.keys(esDict).find(
      (k) => esDict[k] === moduleName || MODULE_LABELS.en?.[k] === moduleName || MODULE_LABELS.fr?.[k] === moduleName
    );
    resolvedModuleName = foundKey ? dict[foundKey] : (dict[moduleName] || esDict[moduleName] || moduleName);
  }

  if (normalizedLang === "en") {
    return `Hello! I see you are working in the ${resolvedModuleName} section. Do you want us to analyze if any data is missing, check if everything is correct, or look out for what you should modify according to your commercial strategy?`;
  }
  if (normalizedLang === "fr") {
    return `Bonjour ! Je vois que vous travaillez sur la section ${resolvedModuleName}. Souhaitez-vous que nous analysions s'il manque des données, vérifions la cohérence des paramètres ou adaptions votre stratégie commerciale ?`;
  }
  moduleName = resolvedModuleName || moduleName;
  return `¡Hola! Veo que estás trabajando en la sección de ${moduleName}. ¿Quieres que analicemos si falta algún dato, comprobemos si todo es correcto, o velemos por lo que deberías modificar según tu estrategia comercial?`;
}

function monitorActiveModule(aiAlertsStore, statusElement) {
  let activeModuleId = "";
  let evaluationFrame = 0;

  const evaluateActiveModule = () => {
    evaluationFrame = 0;
    const descriptor = getActiveModuleDescriptor();
    if (!SUPPORTED_MODULES.has(descriptor.id)) return;
    const moduleChanged = descriptor.id !== activeModuleId;
    activeModuleId = descriptor.id;
    const evaluation = aiAlertsStore.evaluateModule(descriptor.id);
    if (statusElement) {
      const currentLang = typeof getUILanguage === "function"
        ? getUILanguage()
        : (typeof localStorage !== "undefined" && (localStorage.getItem("seacharter_lang") || localStorage.getItem("rodahmar_lang"))) || "es";
      const isEnglish = String(currentLang || "").toLowerCase().startsWith("en");
      const isFrench = String(currentLang || "").toLowerCase().startsWith("fr");
      const descName = (typeof window !== 'undefined' && typeof window.tr === 'function')
        ? window.tr(descriptor.name, isFrench ? 'fr' : (isEnglish ? 'en' : 'es'))
        : descriptor.name;
      statusElement.textContent = evaluation.alerts > 0
        ? (isFrench ? `💡 Suggestion dans ${descName}` : (isEnglish ? `💡 Suggestion in ${descName}` : `💡 Sugerencia en ${descriptor.name}`))
        : (isFrench ? `Disponible dans ${descName}` : (isEnglish ? `Available in ${descName}` : `Disponible en ${descriptor.name}`));
    }
    if (moduleChanged) {
      window.dispatchEvent(new CustomEvent("seaassistantmodulechange", { detail: evaluation }));
    }
  };

  const scheduleEvaluation = () => {
    if (evaluationFrame) window.cancelAnimationFrame(evaluationFrame);
    evaluationFrame = window.requestAnimationFrame(evaluateActiveModule);
  };

  const observer = new MutationObserver((mutations) => {
    if (mutations.some(({ target }) => target instanceof Element && (target.matches(".view-section") || target.id === "tracking-live-overlay"))) {
      scheduleEvaluation();
    }
  });
  observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"] });
  document.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("[data-module-id]")) scheduleEvaluation();
  }, true);
  document.addEventListener("tracking-live:open", scheduleEvaluation);
  document.addEventListener("tracking-live:close", scheduleEvaluation);
  window.addEventListener("seaassistant:refresh-suggestions", scheduleEvaluation);
  scheduleEvaluation();

  return () => observer.disconnect();
}

function mountSeaAssistant() {
  if (document.querySelector(".sca-root")) return;

  const root = document.createElement("aside");
  root.className = "sca-root";
  root.setAttribute("aria-label", "Asistente inteligente de SeaCharter");
  root.innerHTML = `
    <div class="sca-panel flex flex-col bg-white rounded-xl shadow-2xl overflow-hidden" id="sea-assistant-panel" role="dialog" aria-labelledby="sea-assistant-title" hidden>
      <header class="sca-header flex justify-between items-center p-3 border-b bg-white rounded-t-xl">
        <div class="sca-header-main flex items-center gap-2 min-w-0 cursor-pointer hover:bg-gray-50 p-1.5 rounded-md transition-colors" id="sea-assistant-ai-switcher" title="Clic para cambiar de asistente">
          <span class="sca-presence-dot w-2.5 h-2.5 rounded-full bg-[#6366f1] shrink-0" id="sea-assistant-dot" aria-hidden="true"></span>
          <h2 class="sca-title font-bold text-[14px]" id="sea-assistant-title">🧠 Cerebro.ia</h2>
          <span style="font-size: 10px; color: #94a3b8; margin-left: 2px;">▼</span>
        </div>
        <div class="sca-header-actions flex gap-2 items-center">
          <button class="sca-speech-toggle w-8 h-8 flex items-center justify-center rounded-md hover:bg-gray-100 text-gray-600 transition-colors border-0 shrink-0" type="button" aria-label="Activar respuestas por voz" aria-pressed="false" title="Activar voz">${icons.speakerMuted}</button>
          <button class="sca-minimize w-8 h-8 flex items-center justify-center rounded-md hover:bg-gray-100 text-gray-600 transition-colors border-0 shrink-0" type="button" aria-label="Minimizar asistente" aria-expanded="true" title="Minimizar asistente">${icons.minimize}</button>
          <button class="sca-close w-8 h-8 flex items-center justify-center rounded-md hover:bg-gray-100 text-gray-600 transition-colors border-0 shrink-0" type="button" aria-label="Cerrar asistente" title="Cerrar asistente">${icons.close}</button>
        </div>
      </header>
      <div class="sca-history flex-1 overflow-y-auto p-4" aria-live="polite" aria-relevant="additions text">
        <div class="sca-messages-end" aria-hidden="true"></div>
      </div>
      <form class="sca-form w-full min-h-[70px] p-4 bg-gray-50 border-t flex flex-col gap-2 shrink-0">
        <div class="sca-attachments-tray flex flex-wrap gap-1.5" style="display: none;"></div>
        <div class="flex flex-row items-end gap-2 w-full">
          <label class="sca-clip-btn w-10 h-10 shrink-0 flex items-center justify-center rounded-lg border border-gray-300 text-gray-600 hover:text-teal-600 hover:bg-gray-100 cursor-pointer transition-colors" title="Adjuntar documentos (PDF, Excel, Word, Imágenes)">
            ${icons.clip}
            <input type="file" id="sca-file-input" multiple accept=".pdf, .xlsx, .xls, .docx, .txt, image/*" class="hidden" />
          </label>
          <textarea class="sca-input flex-1 px-3 border border-gray-300 rounded-lg text-[14px] outline-none" rows="1" maxlength="2000" placeholder="${trChatText("Analizando con Data Bridge. Describe la carga...")}" aria-label="Mensaje para el asistente" required style="min-height: 44px; max-height: 120px; line-height: 1.4;"></textarea>
          <button class="sca-mic w-10 h-10 shrink-0 flex items-center justify-center rounded-lg bg-[#0e1b2a] text-white hover:bg-gray-800 transition-colors" id="sea-assistant-mic-btn" type="button" aria-label="Iniciar dictado por voz" aria-pressed="false" title="Dictar consulta" hidden>${icons.microphone}</button>
          <button class="sca-stop" type="button" aria-label="Detener respuesta" title="Detener respuesta" hidden>${icons.stop}</button>
          <button class="sca-send w-10 h-10 shrink-0 flex items-center justify-center rounded-lg bg-[#0e1b2a] text-white hover:bg-gray-800 transition-colors" type="submit" aria-label="Enviar mensaje" disabled>${icons.send}</button>
        </div>
        <span class="sca-status">Disponible para consultas</span>
        <span class="sca-voice-feedback" role="status" aria-live="polite"></span>
      </form>
    </div>`;

const fileInput = root.querySelector("#sca-file-input");
  const attachmentsTray = root.querySelector(".sca-attachments-tray");
  let pendingFiles = [];

  const updateAttachmentsTray = () => {
    if (!attachmentsTray) return;
    if (pendingFiles.length === 0) {
      attachmentsTray.style.display = "none";
      attachmentsTray.innerHTML = "";
      return;
    }
    attachmentsTray.style.display = "flex";
    attachmentsTray.innerHTML = pendingFiles.map((file, idx) => `
      <span class="inline-flex items-center gap-1 bg-blue-50 text-blue-800 text-xs px-2 py-1 rounded-md border border-blue-200">
        📎 ${DOMPurify.sanitize(file.name)}
        <button type="button" data-file-index="${idx}" class="font-bold text-red-500 hover:text-red-700 ml-1 px-1">×</button>
      </span>
    `).join("");

    attachmentsTray.querySelectorAll("button[data-file-index]").forEach(btn => {
      btn.addEventListener("click", () => {
        const index = Number(btn.dataset.fileIndex);
        pendingFiles.splice(index, 1);
        updateAttachmentsTray();
      });
    });
  };

  if (fileInput) {
    fileInput.addEventListener("change", (e) => {
      const selectedFiles = Array.from(e.target.files || []);
      pendingFiles = [...pendingFiles, ...selectedFiles];
      fileInput.value = "";
      updateAttachmentsTray();
    });
  }
  
  document.body.appendChild(root);

  const panel = root.querySelector(".sca-panel");
  const header = root.querySelector(".sca-header");
  const history = root.querySelector(".sca-history");
  const form = root.querySelector(".sca-form");
  const input = root.querySelector(".sca-input");
  const micButton = root.querySelector(".sca-mic");
  const speechToggle = root.querySelector(".sca-speech-toggle");
  const stopButton = root.querySelector(".sca-stop");
  const minimizeButton = root.querySelector(".sca-minimize");
  const closeButton = root.querySelector(".sca-close");
  const messagesEndRef = root.querySelector(".sca-messages-end");
  const sendButton = root.querySelector(".sca-send");
  const voiceFeedback = root.querySelector(".sca-voice-feedback");
  const status = root.querySelector(".sca-status");
  const toggleButton = document.querySelector("#sea-assistant-toggle");
  if (!toggleButton) {
    root.remove();
    return;
  }
  const footerToggle = document.querySelector("#footer-cerebro-toggle");
  const aiAlertsStore = createAiAlertsStore(toggleButton);
  window.SeaAssistantAlerts = aiAlertsStore;
  monitorActiveModule(aiAlertsStore, status);
  let pending = false;
  let isDragging = false;
  let hasCustomPosition = false;
  let position = { x: 0, y: 0 };
  let dragStart = { x: 0, y: 0 };
  let recognition = null;
  const recognitionStateRef = {
    current: {
      isListening: false,
      isStarting: false,
      hadError: false,
      shouldSubmit: false,
    },
  };
  const speechSynthesis = window.speechSynthesis;
  const supportsSpeechSynthesis = Boolean(speechSynthesis && window.SpeechSynthesisUtterance);
  if (supportsSpeechSynthesis) {
    initSpeechVoices(speechSynthesis);
  }
  let speechEnabled = false;
  let isSpeaking = false;
  let activeRequestController = null;
  let stoppedByUser = false;

  try {
    speechEnabled = supportsSpeechSynthesis && window.localStorage.getItem(SPEECH_PREFERENCE_KEY) === "true";
  } catch (error) {
    console.error("❌ [Cerebro.ia/Voz] Error leyendo la preferencia de voz", error);
    speechEnabled = false;
  }

  const syncStopControl = () => {
    stopButton.hidden = !pending && !isSpeaking;
  };

  const cancelSpeech = () => {
    if (supportsSpeechSynthesis) speechSynthesis.cancel();
    isSpeaking = false;
    syncStopControl();
  };

  const syncSpeechToggle = () => {
    speechToggle.innerHTML = speechEnabled ? icons.speaker : icons.speakerMuted;
    speechToggle.classList.toggle("is-active", speechEnabled);
    speechToggle.setAttribute("aria-pressed", String(speechEnabled));
    speechToggle.setAttribute("aria-label", speechEnabled ? "Desactivar respuestas por voz" : "Activar respuestas por voz");
    speechToggle.title = speechEnabled ? "Silenciar voz" : "Activar voz";
    speechToggle.disabled = !supportsSpeechSynthesis;
    if (!supportsSpeechSynthesis) {
      speechToggle.setAttribute("aria-label", "Síntesis de voz no disponible en este navegador");
      speechToggle.title = "Síntesis de voz no disponible";
    }
  };

  const setSpeechEnabled = (enabled) => {
    speechEnabled = supportsSpeechSynthesis && Boolean(enabled);
    if (!speechEnabled) cancelSpeech();
    try {
      window.localStorage.setItem(SPEECH_PREFERENCE_KEY, String(speechEnabled));
    } catch (error) {
      console.error("❌ [Cerebro.ia/Voz] Error guardando la preferencia de voz", error);
    }
    syncSpeechToggle();
  };

  const cleanTextForSpeech = (text) => {
    const container = document.createElement("div");
    container.innerHTML = DOMPurify.sanitize(marked.parse(String(text || ""), {
      async: false,
      breaks: true,
      gfm: true,
    }));
    return (container.textContent || "").replace(/\s+/g, " ").trim();
  };

  const speakText = (text) => {
    try {
      if (!speechEnabled || !supportsSpeechSynthesis || panel.hidden) return;
      const cleanText = cleanTextForSpeech(text);
      if (!cleanText) return;

      const rawLang = getUILanguage();
      const isEnglish = String(rawLang || '').toLowerCase().startsWith('en');
      const uiLang = isEnglish ? 'en-GB' : (String(rawLang || '').toLowerCase().startsWith('es') ? 'es-ES' : rawLang);
      const utterance = new window.SpeechSynthesisUtterance(cleanText);
      utterance.lang = uiLang;
      utterance.rate = 1.1;
      utterance.pitch = 1;

      const selectedVoice = selectBestVoice(speechSynthesis, uiLang);
      if (selectedVoice) {
        utterance.voice = selectedVoice;
      }

      utterance.onstart = () => {
        isSpeaking = true;
        syncStopControl();
      };
      utterance.onend = () => {
        isSpeaking = false;
        syncStopControl();
      };
      utterance.onerror = utterance.onend;
      speechSynthesis.speak(utterance);
    } catch (err) {
      console.warn('[SeaAssistant] Speech synthesis failed or voice unavailable:', err);
    }
  };

  const appendMessage = (message) => {
    history.insertBefore(message, messagesEndRef);
    return message;
  };

  const createAndSpeakAssistantMessage = (text, options = {}) => {
    const message = createMessage("assistant", text, options);
    appendMessage(message);
    if (!options.error) speakText(text);
    return message;
  };

  const replaceWithAssistantMessage = (target, text, options = {}) => {
    const message = createMessage("assistant", text, options);
    target.replaceWith(message);
    if (!options.error) speakText(text);
    return message;
  };

  const agregarMensajeAsistenteMounted = (mensaje, options = {}) => {
    setActiveAgent("core");
    // Regla estricta: NO abrir automáticamente el panel lateral de forma intrusiva tras un cálculo o estimación.
    // Solo se abre si se solicita de manera explícita con options.open === true.
    if (options.open === true) {
      setOpen(true);
    }
    const assistantOptions = {
      meta: formatTime(),
      aiType: "local",
      isRescue: true,
      ...options,
    };
    const messageEl = createAndSpeakAssistantMessage(mensaje, assistantOptions);
    scrollToLatest();
    return messageEl;
  };

  activeAgregarMensajeAsistente = agregarMensajeAsistenteMounted;
  if (typeof window !== "undefined") {
    window.__internalAgregarMensajeAsistente = agregarMensajeAsistenteMounted;
    window.agregarMensajeAsistente = agregarMensajeAsistenteMounted;

    window.addEventListener("seacharter:radar-no-vessels", (event) => {
      const detail = event?.detail || {};
      const msg = buildVesselRescueMessage(detail);
      agregarMensajeAsistenteMounted(msg);
    });

    window.addEventListener("seacharter:vessel-validation-empty", (event) => {
      const detail = event?.detail || {};
      const msg = buildVesselRescueMessage(detail);
      agregarMensajeAsistenteMounted(msg);
    });
  }

  syncSpeechToggle();

  const scrollToLatest = () => {
    messagesEndRef.scrollIntoView({ behavior: "smooth", block: "end" });
  };

  const messagesObserver = new MutationObserver(scrollToLatest);
  messagesObserver.observe(history, { childList: true, subtree: true });

  const resizeInput = () => {
    input.style.height = "auto";
    input.style.height = `${Math.min(Math.max(input.scrollHeight, 44), 120)}px`;
  };

  const syncSendState = () => {
    sendButton.disabled = pending || !input.value.trim();
  };

  const setListening = (nextListening) => {
    recognitionStateRef.current.isListening = nextListening;
    if (nextListening) recognitionStateRef.current.isStarting = false;
    micButton.classList.toggle("is-listening", nextListening);
    micButton.setAttribute("aria-pressed", String(nextListening));
    micButton.setAttribute("aria-label", nextListening ? "Detener dictado por voz" : "Iniciar dictado por voz");
    micButton.title = nextListening ? "Detener dictado" : "Dictar consulta";
  };

  const stopRecognition = () => {
    if (!recognition) return;
    recognitionStateRef.current.shouldSubmit = false;
    try {
      recognition.stop();
    } catch (error) {
      console.error("❌ [Cerebro.ia/Voz] Error deteniendo el reconocimiento", error);
      recognitionStateRef.current.isStarting = false;
      setListening(false);
    }
  };

  const insertTranscript = (transcript) => {
    const spokenText = String(transcript || "").trim();
    if (!spokenText) return;

    const selectionStart = input.selectionStart ?? input.value.length;
    const selectionEnd = input.selectionEnd ?? input.value.length;
    const before = input.value.slice(0, selectionStart);
    const after = input.value.slice(selectionEnd);
    const leadingSpace = before && !/\s$/.test(before) ? " " : "";
    const trailingSpace = after && !/^\s/.test(after) ? " " : "";
    const insertedText = `${leadingSpace}${spokenText}${trailingSpace}`;
    const nextValue = `${before}${insertedText}${after}`.slice(0, input.maxLength);
    const cursorPosition = Math.min(before.length + leadingSpace.length + spokenText.length, nextValue.length);

    input.value = nextValue;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
    input.setSelectionRange(cursorPosition, cursorPosition);
  };

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRecognition) {
    recognition = new SpeechRecognition();
    recognition.lang = getSpeechRecognitionLanguage();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    micButton.hidden = false;

    recognition.onstart = () => {
      recognitionStateRef.current.hadError = false;
      setListening(true);
      voiceFeedback.textContent = "Escuchando tu consulta marítima.";
    };

    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .slice(event.resultIndex)
        .map((result) => result[0]?.transcript || "")
        .join(" ");
      insertTranscript(transcript);
      recognitionStateRef.current.shouldSubmit = Boolean(input.value.trim());
      voiceFeedback.textContent = "Dictado transcrito. Enviando consulta.";
    };

    recognition.onerror = (event) => {
      recognitionStateRef.current.hadError = true;
      recognitionStateRef.current.isStarting = false;
      recognitionStateRef.current.shouldSubmit = false;
      setListening(false);
      const errorMessages = {
        "not-allowed": "El navegador no tiene permiso para usar el micrófono.",
        "service-not-allowed": "El reconocimiento de voz está bloqueado en este navegador.",
        "audio-capture": "No se detectó un micrófono disponible.",
        "no-speech": "No se detectó voz. Inténtalo de nuevo.",
        network: "El servicio de reconocimiento de voz no está disponible.",
        aborted: "Dictado cancelado.",
      };
      voiceFeedback.textContent = errorMessages[event.error] || "No se pudo completar el dictado por voz.";
    };

    recognition.onend = () => {
      const shouldSubmit = recognitionStateRef.current.shouldSubmit;
      const hadError = recognitionStateRef.current.hadError;
      recognitionStateRef.current.isStarting = false;
      recognitionStateRef.current.shouldSubmit = false;
      setListening(false);
      if (!hadError && voiceFeedback.textContent === "Escuchando tu consulta marítima.") {
        voiceFeedback.textContent = "Dictado finalizado.";
      }
      if (shouldSubmit && !hadError && !pending && input.value.trim()) {
        window.requestAnimationFrame(() => form.requestSubmit());
      }
    };

    micButton.addEventListener("click", () => {
      if (recognitionStateRef.current.isListening || recognitionStateRef.current.isStarting) {
        stopRecognition();
        return;
      }

      recognitionStateRef.current.hadError = false;
      recognitionStateRef.current.shouldSubmit = false;
      recognitionStateRef.current.isStarting = true;
      try {
        recognition.lang = getSpeechRecognitionLanguage();
        recognition.start();
      } catch (error) {
        console.error("❌ [Cerebro.ia/Voz] Error iniciando el reconocimiento", error);
        recognitionStateRef.current.isStarting = false;
        setListening(false);
        voiceFeedback.textContent = "No se pudo iniciar el dictado. Inténtalo de nuevo.";
      }
    });
  }

  const FOOTER_CLEARANCE = 48; // Margen de seguridad sobre el footer
  const syncVisualViewport = () => {
    if (typeof window === "undefined" || !window.visualViewport || panel.hidden) return;
    if (window.innerWidth < 768) {
      const vv = window.visualViewport;
      panel.style.setProperty("height", `${vv.height}px`, "important");
      panel.style.setProperty("top", `${vv.offsetTop}px`, "important");
    } else {
      panel.style.removeProperty("height");
      panel.style.removeProperty("top");
    }
  };

  const clearVisualViewport = () => {
    if (panel) {
      panel.style.removeProperty("height");
      panel.style.removeProperty("top");
    }
  };

  if (typeof window !== "undefined" && window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncVisualViewport);
    window.visualViewport.addEventListener("scroll", syncVisualViewport);
  }

  const resetDesktopPosition = () => {
    hasCustomPosition = false;
    position = { x: 0, y: 0 };
    if (panel) {
      panel.style.left = "";
      panel.style.top = "";
      panel.style.right = "";
      panel.style.bottom = "";
      panel.style.removeProperty("height");
      panel.style.removeProperty("min-height");
    }
  };

  const clampPosition = (x, y) => ({
    x: Math.min(Math.max(0, x), Math.max(0, window.innerWidth - panel.offsetWidth)),
    y: Math.min(Math.max(0, y), Math.max(0, window.innerHeight - panel.offsetHeight - FOOTER_CLEARANCE)),
  });

  const applyPosition = () => {
    panel.style.left = `${position.x}px`;
    panel.style.top = `${position.y}px`;
    panel.style.right = "auto";
    panel.style.bottom = "auto";
  };

  const initializePosition = () => {
    if (window.innerWidth < 1024) return;
    const rect = panel.getBoundingClientRect();
    position = clampPosition(rect.left, rect.top);
    hasCustomPosition = true;
    applyPosition();
  };

  const setOpen = (open) => {
    const shouldOpen = Boolean(open);
    panel.hidden = !shouldOpen;
    toggleButton.setAttribute("aria-expanded", String(shouldOpen));
    toggleButton.setAttribute("aria-label", shouldOpen ? "Ocultar Asistente SeaCharter" : "Abrir Asistente SeaCharter");
    if (footerToggle) {
      footerToggle.setAttribute("aria-expanded", String(shouldOpen));
      footerToggle.classList.toggle("is-active", shouldOpen);
    }
    const chevron = toggleButton.querySelector(".sca-toggle-chevron");
    if (chevron) {
      if (shouldOpen) {
        chevron.classList.remove("fa-chevron-left");
        chevron.classList.add("fa-chevron-right");
      } else {
        chevron.classList.remove("fa-chevron-right");
        chevron.classList.add("fa-chevron-left");
      }
    }
    if (shouldOpen) {
      panel.classList.remove("is-minimized");
      minimizeButton.setAttribute("aria-expanded", "true");
      minimizeButton.setAttribute("aria-label", "Minimizar asistente");
      minimizeButton.title = "Minimizar asistente";
      minimizeButton.innerHTML = icons.minimize;
      resetDesktopPosition();

      const currentLang = resolveActiveAssistantLang();
      const isEnglish = currentLang === "en";
      const isFrench = currentLang === "fr";

      if (aiAlertsStore.getAlerts() > 0) {
        const evaluation = aiAlertsStore.getCurrentEvaluation();
        const moduleKey = evaluation.moduleId || evaluation.moduleName;
        appendMessage(createMessage("assistant", createProactiveGreeting(moduleKey, currentLang), { meta: formatTime() }));
        aiAlertsStore.resetAlerts();
      } else if (!history.querySelector(".sca-message")) {
        const activeMod = getActiveModuleDescriptor();
        const defaultGreeting = isFrench
          ? createProactiveGreeting(activeMod.id || "map", "fr")
          : (isEnglish
            ? "Hello. I am the SeaCharter Assistant. I can help you with queries about maritime logistics, chartering, and routes."
            : "Hola. Soy el Asistente SeaCharter. Puedo ayudarte con consultas sobre logística marítima, fletamentos y rutas.");

        appendMessage(createMessage("assistant", defaultGreeting));
      }
      requestAnimationFrame(() => {
        syncVisualViewport();
        input.focus();
      });
      scrollToLatest();
    } else {
      clearVisualViewport();
      resetDesktopPosition();
      panel.classList.remove("is-minimized");
      if (recognitionStateRef.current.isListening || recognitionStateRef.current.isStarting) stopRecognition();
      cancelSpeech();
      if (footerToggle) {
        footerToggle.focus();
      } else {
        toggleButton.focus();
      }
    }
  };

  const openFromContext = (event) => {
    const prompt = String(event?.detail?.prompt || "").trim();
    setOpen(true);
    if (prompt) {
      input.value = prompt;
      resizeInput();
      syncSendState();
      requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length));
    }
  };

  const setPending = (nextPending) => {
    pending = nextPending;
    input.disabled = nextPending;
    micButton.disabled = nextPending;
    if (nextPending && (recognitionStateRef.current.isListening || recognitionStateRef.current.isStarting)) stopRecognition();
    syncSendState();
    syncStopControl();
  };

  toggleButton.addEventListener("click", () => {
    setOpen(panel.hidden);
  });

  if (footerToggle) {
    footerToggle.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const isCurrentlyOpen = !panel.hidden && panel.style.display !== "none";
      setOpen(!isCurrentlyOpen);
    });
  }

  document.addEventListener("click", (event) => {
    if (panel.hidden) return;
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (panel.contains(target) || toggleButton.contains(target) || (footerToggle && footerToggle.contains(target))) return;
    if (target.closest?.(".dossier-modal, .swal2-container, #dossier-save-modal, .modal, .pac-container")) return;
    setOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panel.hidden) {
      setOpen(false);
    }
  });
  speechToggle.addEventListener("click", () => setSpeechEnabled(!speechEnabled));
  minimizeButton.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const minimized = panel.classList.toggle("is-minimized");
    minimizeButton.setAttribute("aria-expanded", String(!minimized));
    minimizeButton.setAttribute("aria-label", minimized ? "Restaurar asistente" : "Minimizar asistente");
    minimizeButton.title = minimized ? "Restaurar asistente" : "Minimizar asistente";
    minimizeButton.innerHTML = minimized
      ? `<svg viewBox="0 0 24 24" aria-hidden="true" style="width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;"><rect x="4" y="4" width="16" height="16" rx="2"/></svg>`
      : icons.minimize;
    if (minimized && (recognitionStateRef.current.isListening || recognitionStateRef.current.isStarting)) stopRecognition();
    if (!minimized) {
      if (hasCustomPosition) {
        position = clampPosition(position.x, position.y);
        applyPosition();
      }
      requestAnimationFrame(() => input.focus());
    }
  });
  closeButton.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    setOpen(false);
  });
  stopButton.addEventListener("click", () => {
    stoppedByUser = Boolean(activeRequestController);
    activeRequestController?.abort();
    cancelSpeech();
  });
  window.addEventListener("sea-assistant:open", openFromContext);

  const aiSwitcher = root.querySelector("#sea-assistant-ai-switcher");
  if (aiSwitcher) {
    aiSwitcher.addEventListener("mousedown", (e) => {
      e.stopPropagation(); 
      updateAiUI(iaActiva === 'local' ? 'cerebro' : 'local');
    });
  }

  header.addEventListener("mousedown", (event) => {
    if (window.innerWidth < 1024) return;
    if (event.button !== 0 || event.target.closest("button") || event.target.closest("#sea-assistant-ai-switcher")) return;

    if (!hasCustomPosition) initializePosition();
    isDragging = true;
    dragStart = {
      x: event.clientX - position.x,
      y: event.clientY - position.y,
    };
    panel.classList.add("is-dragging");
    event.preventDefault();
  });

  window.addEventListener("mousemove", (event) => {
    if (!isDragging || window.innerWidth < 1024) return;

    position = clampPosition(
      event.clientX - dragStart.x,
      event.clientY - dragStart.y,
    );
    applyPosition();
  });

  window.addEventListener("mouseup", () => {
    if (!isDragging) return;

    isDragging = false;
    panel.classList.remove("is-dragging");
  });

  window.addEventListener("resize", () => {
    if (window.innerWidth < 1024) {
      panel.style.left = "";
      panel.style.top = "";
      panel.style.right = "";
      panel.style.bottom = "";
      hasCustomPosition = false;
      if (window.innerWidth >= 768) {
        clearVisualViewport();
      } else if (!panel.hidden) {
        syncVisualViewport();
      }
      return;
    }
    clearVisualViewport();
    if (!hasCustomPosition) return;

    position = clampPosition(position.x, position.y);
    applyPosition();
  });

  input.addEventListener("input", () => {
    resizeInput();
    syncSendState();
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!sendButton.disabled) form.requestSubmit();
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      desbloquearAudioProactivoMadre();
    } catch (_) {}
    const userText = input.value;
    if (!userText.trim() && pendingFiles.length === 0) return;
    if (pending) return;

    cancelSpeech();
    
    const filesLabel = pendingFiles.length > 0 ? ` [${pendingFiles.length} archivo(s) adjunto(s)]` : "";
    appendMessage(createMessage("user", `${userText}${filesLabel}`, { meta: formatTime() }));
    
    const filesToSend = [...pendingFiles];
    input.value = "";
    pendingFiles = [];
    updateAttachmentsTray();
    resizeInput();
    setPending(true);

    // Guardar en memoria/estado del expediente las miniaturas/DataURLs de las imágenes adjuntas (cargoImages)
    const attachedImages = [];
    for (const f of filesToSend) {
      if (f && (f.type?.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/i.test(f.name || ''))) {
        try {
          const dataUrl = await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(f);
          });
          if (dataUrl) {
            attachedImages.push({
              name: f.name,
              url: dataUrl,
              size: f.size,
              type: f.type,
            });
          }
        } catch (_) {}
      }
    }
    if (attachedImages.length > 0 && typeof window !== 'undefined') {
      window.cargoImages = attachedImages;
      if (window.State) {
        window.State.cargoImages = attachedImages;
      }
      if (window.DossierManager?.activeDossier) {
        window.DossierManager.activeDossier.cargoImages = attachedImages;
      }
    }

    const thinkingMessage = createThinkingMessage();
    appendMessage(thinkingMessage);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    activeRequestController = controller;

    console.group("📨 [Cerebro.ia/Chat] Procesando respuesta normalizada");
    try {
      const response = await requestAssistantResponse(userText, history, controller.signal, filesToSend);
      const wasCerebro = !response.local && (iaActiva === 'cerebro');
      console.log("Respuesta recibida por el submit:", response);

      // Invocación reactiva de CARGA VISUAL · IA si llega en la respuesta de cerebro-ia o hay fotos adjuntas
      const incomingVisualData = response?.cargoVisualAnalysis
        ?? response?.payload?.cargoVisualAnalysis
        ?? response?.data?.cargoVisualAnalysis
        ?? response?.data?.payload?.cargoVisualAnalysis;

      const incomingH18Data = response?.h18AutoFill
        ?? response?.payload?.h18AutoFill
        ?? response?.data?.h18AutoFill
        ?? response?.data?.payload?.h18AutoFill;

      const actionableResponse = extractActionableAiResponse(response.respuesta);
      let action = actionableResponse.action;
      if (response.action) {
        if (typeof response.action === "string") {
          action = {
            action: response.action,
            payload: response.payload || response.data?.payload || {}
          };
        } else if (typeof response.action === "object") {
          action = response.action;
        }
      }

      console.log("Acción seleccionada para ejecución:", action);

      const actionResult = action ? await executeActionableAiAction(action) : null;
      if (action) {
        console.log("La acción terminó de ejecutarse.");
      } else {
        console.log("La respuesta no contiene una acción ejecutable.");
      }

      // Invocación reactiva de CARGA VISUAL · IA DESPUÉS de aplicar action / hidratar la Sección 2
      // para que el cambio de categoría/producto del chat no reinicie las píldoras a Grúa Barco.
      if (typeof window !== 'undefined' && typeof window.applyCargoVisualAnalysis === 'function') {
        if (incomingVisualData) {
          window.applyCargoVisualAnalysis(incomingVisualData, {
            images: attachedImages.length > 0 ? attachedImages : (window.cargoImages || []),
            h18AutoFill: incomingH18Data,
          });
        } else if (attachedImages.length > 0) {
          window.applyCargoVisualAnalysis({
            photoContext: 'Foto adjunta en expediente',
            confidence: 'MEDIUM',
            needsUserConfirmation: true,
          }, {
            images: attachedImages,
            h18AutoFill: incomingH18Data,
          });
        } else if (window.cargoVisualAnalysis) {
          window.applyCargoVisualAnalysis(window.cargoVisualAnalysis, {
            images: window.cargoImages || [],
            h18AutoFill: window.h18AutoFill || null,
          });
        }
      }

      const rawVisible = actionResult?.message || actionableResponse.visibleText || "Acción completada.";
      const textoVisible = reconcileCerebroImoText(rawVisible, userText);
      replaceWithAssistantMessage(
        thinkingMessage,
        textoVisible,
        { meta: formatTime(), error: actionResult?.error === true, aiType: wasCerebro ? 'cerebro' : 'local' },
      );
      console.groupEnd();

      const isNoVesselsResult = isNoVesselsError(actionResult) || isNoVesselsError(actionableResponse.visibleText) || (actionResult?.vesselsAvailable === false);
      if (isNoVesselsResult) {
        setActiveAgent("core");
        const rescueMsg = buildVesselRescueMessage({
          pol: action?.payload?.pol || response?.pol,
          pod: action?.payload?.pod || response?.pod,
          tonnage: action?.payload?.tonnage || response?.tonnage,
          laydayStart: action?.payload?.laydayStart,
          cancelling: action?.payload?.cancelling,
        });
        replaceWithAssistantMessage(
          thinkingMessage,
          rescueMsg,
          { meta: formatTime(), error: false, aiType: "local", isRescue: true },
        );
        return;
      }

      const actionName = action?.action || action?.intent || action?.type || action?.name || response?.action;
      const isUpdateFields = String(actionName || "").toLowerCase() === "update_fields";
      const isCalculatorUpdate = isUpdateFields || ["calculate_route", "fill_complete_form", "update_field"].includes(String(actionName || "").toLowerCase());
      const isSuccessfulCalculation = isCalculatorUpdate && (!actionResult || actionResult.error !== true);

      if (wasCerebro && isSuccessfulCalculation) {
        if (typeof BrokerModeManager !== "undefined") {
          BrokerModeManager.setHasBaseCalculation(true);
          if (BrokerModeManager.getIsBrokerMode()) {
            BrokerModeManager.notifyBrokerModeApplied();
          }
        }
        setActiveAgent("core");
        const availability = await evaluateVesselAvailability({ action, actionResult, response });
        if (availability.hasViableVessels === false || availability.vesselsCount === 0 || availability.status === "empty" || availability.status === "null") {
          const rescueMsg = buildVesselRescueMessage({
            pol: action?.payload?.pol || response?.pol,
            pod: action?.payload?.pod || response?.pod,
            tonnage: action?.payload?.tonnage || response?.tonnage,
            laydayStart: action?.payload?.laydayStart,
            cancelling: action?.payload?.cancelling,
          });
          agregarMensajeAsistente(rescueMsg);
        } else {
          const transitionMessage = "✅ Los cálculos de Cerebro se han volcado en pantalla. Ya estoy al mando. ¿Quieres que ajustemos márgenes, servicios adicionales o generemos el reporte?";
          createAndSpeakAssistantMessage(transitionMessage, {
            meta: formatTime(),
            aiType: "local",
          });
        }

        // TAREA 2: Evaluación proactiva de MADRE tras recibir el cálculo de cerebro-ia.js
        try {
          evaluarAlertaProactivaMadre(response, window.State);
        } catch (_) {}
      }
    } catch (error) {
      console.error("❌ [Cerebro.ia/Chat] Error procesando la respuesta del asistente", error);
      console.groupEnd();
      if (isNoVesselsError(error)) {
        setActiveAgent("core");
        const rescueMsg = buildVesselRescueMessage(collectChatContext());
        replaceWithAssistantMessage(thinkingMessage, rescueMsg, {
          meta: formatTime(),
          aiType: "local",
          isRescue: true,
        });
        return;
      }
      const errorText = error?.name === "AbortError"
        ? (stoppedByUser ? "Respuesta detenida." : "La solicitud tardó demasiado. Inténtalo de nuevo.")
        : (error?.message || "No se pudo consultar al asistente en este momento.");
      thinkingMessage.replaceWith(createMessage("assistant", errorText, { error: true }));
    } finally {
      window.clearTimeout(timeoutId);
      if (activeRequestController === controller) activeRequestController = null;
      stoppedByUser = false;
      setPending(false);
      input.focus();
      scrollToLatest();
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mountSeaAssistant, { once: true });
} else {
  mountSeaAssistant();
}

const DRAFT_EMAIL_ENDPOINT = getApiUrl("/api/send-email");
const DRAFT_EMAIL_TIMEOUT_MS = 20_000;
let activeDraftEmailModal = null;

function readDraftEmailField(source, keys) {
  for (const key of keys) {
    const value = source?.[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (Array.isArray(value) && value.length > 0) return value.filter(Boolean).join(", ");
  }
  return "";
}

function extractDraftEmailPayload(actionObj) {
  const payload = actionObj?.payload || actionObj?.data?.payload || actionObj || {};
  return {
    to: readDraftEmailField(payload, ["email_to", "to", "recipient", "destinatario"]),
    subject: readDraftEmailField(payload, ["email_subject", "subject", "asunto"]),
    body: readDraftEmailField(payload, ["email_body", "body", "message", "cuerpo"]),
  };
}

function closeDraftEmailModal() {
  if (!activeDraftEmailModal) return;
  const { overlay, onKeydown, previousFocus } = activeDraftEmailModal;
  activeDraftEmailModal = null;
  document.removeEventListener("keydown", onKeydown, true);
  overlay.remove();
  if (previousFocus && typeof previousFocus.focus === "function") {
    try {
      previousFocus.focus();
    } catch {
      /* El elemento previo ya no está en el DOM. */
    }
  }
}

function openDraftEmailModal(actionObj) {
  const draft = extractDraftEmailPayload(actionObj);
  console.log("✉️ [Cerebro.ia/DraftEmail] Borrador interceptado para revisión humana", {
    to: draft.to,
    subject: draft.subject,
    bodyLength: draft.body.length,
  });

  closeDraftEmailModal();

  const previousFocus = document.activeElement;
  const overlay = document.createElement("div");
  overlay.className = "sca-email-modal";
  overlay.innerHTML = `
    <div class="sca-email-modal__dialog" role="dialog" aria-modal="true" aria-labelledby="sca-email-modal-title">
      <header class="sca-email-modal__header">
        <div>
          <p class="sca-email-modal__eyebrow"><span aria-hidden="true">✉</span> Borrador generado por Data Bridge</p>
          <h2 class="sca-email-modal__title" id="sca-email-modal-title">Revisa y envía el correo</h2>
        </div>
        <button type="button" class="sca-email-modal__close" aria-label="Cerrar sin enviar">${icons.close}</button>
      </header>
      <form class="sca-email-modal__form" novalidate>
        <label class="sca-email-modal__field">
          <span>Destinatario</span>
          <input type="email" class="sca-email-modal__input" name="to" autocomplete="off" placeholder="destinatario@empresa.com" required />
        </label>
        <label class="sca-email-modal__field">
          <span>Asunto</span>
          <input type="text" class="sca-email-modal__input" name="subject" maxlength="500" placeholder="Asunto del correo" required />
        </label>
        <label class="sca-email-modal__field sca-email-modal__field--grow">
          <span>Mensaje</span>
          <textarea class="sca-email-modal__textarea" name="body" rows="12" placeholder="Cuerpo del mensaje" required></textarea>
        </label>
        <p class="sca-email-modal__feedback" role="alert" hidden></p>
        <footer class="sca-email-modal__actions">
          <button type="button" class="sca-email-modal__button sca-email-modal__button--ghost" data-draft-email-cancel>Cancelar</button>
          <button type="submit" class="sca-email-modal__button sca-email-modal__button--primary">Enviar Correo</button>
        </footer>
      </form>
    </div>`;

  const form = overlay.querySelector(".sca-email-modal__form");
  const toInput = form.querySelector('[name="to"]');
  const subjectInput = form.querySelector('[name="subject"]');
  const bodyInput = form.querySelector('[name="body"]');
  const feedback = overlay.querySelector(".sca-email-modal__feedback");
  const submitButton = form.querySelector('[type="submit"]');

  // Los valores se asignan por propiedad, nunca por innerHTML, para no interpretar el borrador como HTML.
  toInput.value = draft.to;
  subjectInput.value = draft.subject;
  bodyInput.value = draft.body;

  let sending = false;

  const showFeedback = (message, isError = true) => {
    feedback.textContent = message;
    feedback.hidden = !message;
    feedback.classList.toggle("is-error", Boolean(message) && isError);
  };

  const requestClose = () => {
    if (sending) return;
    closeDraftEmailModal();
  };

  const onKeydown = (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      requestClose();
    }
  };

  overlay.addEventListener("mousedown", (event) => {
    if (event.target === overlay) requestClose();
  });
  overlay.querySelector(".sca-email-modal__close").addEventListener("click", requestClose);
  overlay.querySelector("[data-draft-email-cancel]").addEventListener("click", requestClose);
  document.addEventListener("keydown", onKeydown, true);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (sending) return;

    const emailRequest = {
      to: toInput.value.trim(),
      subject: subjectInput.value.trim(),
      body: bodyInput.value.trim(),
      lang: (typeof window !== "undefined" && typeof window.getActiveLanguage === "function") ? window.getActiveLanguage() : "es",
    };
    if (!emailRequest.to) return showFeedback("Indica el destinatario del correo.");
    if (!emailRequest.subject) return showFeedback("Indica el asunto del correo.");
    if (!emailRequest.body) return showFeedback("El cuerpo del correo está vacío.");

    sending = true;
    showFeedback("");
    submitButton.disabled = true;
    submitButton.textContent = "Enviando…";
    overlay.classList.add("is-sending");

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), DRAFT_EMAIL_TIMEOUT_MS);

    try {
      const response = await fetch(DRAFT_EMAIL_ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(emailRequest),
        signal: controller.signal,
      });
      const result = await response.json().catch(() => null);

      if (!response.ok || result?.ok === false) {
        throw new Error(result?.error || `La pasarela de correo respondió con estado ${response.status}.`);
      }

      window.showToast?.("Correo enviado correctamente", false, "success");
      closeDraftEmailModal();
      return;
    } catch (error) {
      console.error("❌ [Cerebro.ia/DraftEmail] No se pudo enviar el correo", error);
      const message = error?.name === "AbortError"
        ? "El envío tardó demasiado. Inténtalo de nuevo."
        : (error?.message || "No se pudo enviar el correo.");
      showFeedback(message);
      window.showToast?.(message, false, "error");
    } finally {
      window.clearTimeout(timeoutId);
      sending = false;
      submitButton.disabled = false;
      submitButton.textContent = "Enviar Correo";
      overlay.classList.remove("is-sending");
    }
  });

  document.body.appendChild(overlay);
  activeDraftEmailModal = { overlay, onKeydown, previousFocus };

  const firstEmptyField = [toInput, subjectInput, bodyInput].find((field) => !field.value.trim());
  (firstEmptyField || bodyInput).focus();

  return true;
}

window.openDraftEmailModal = openDraftEmailModal;
window.closeDraftEmailModal = closeDraftEmailModal;

async function executeActionableAiLocateVessel(actionObj) {
    const vesselName = String(actionObj?.vessel_name || actionObj?.payload?.vessel_name || "")
        .normalize("NFKC")
        .trim()
        .replace(/^(?:M\s*\/?\s*V|MV)\s+/i, "")
        .replace(/\s+/g, " ");
    const fallbackMessage = vesselName
        ? `No he podido identificar de forma única el buque ${vesselName}. Introduce el número IMO manualmente para localizarlo.`
        : "No he podido identificar el buque por nombre. Introduce el número IMO manualmente para localizarlo.";

    if (!vesselName) return { handled: true, error: true, message: fallbackMessage };

    try {
        const response = await fetch(VESSEL_NAME_RESOLUTION_ENDPOINT, {
            method: "POST",
            headers: { "content-type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ vessel_name: vesselName }),
        });
        const payload = await response.json().catch(() => ({}));
        const imo = String(payload?.vessel?.imo || "").replace(/\D/g, "");
        if (!response.ok || payload?.status !== "resolved" || !/^\d{7}$/.test(imo)) {
            return { handled: true, error: true, message: fallbackMessage };
        }

        const locateVessel = window.locateTrackingVesselByImo;
        if (typeof locateVessel !== "function") {
            return { handled: true, error: true, message: fallbackMessage };
        }

        const located = await locateVessel({
            imo,
            vesselName: payload?.vessel?.vessel_name || vesselName,
        });
        if (!located) return { handled: true, error: true, message: fallbackMessage };

        return {
            handled: true,
            message: `${payload?.vessel?.vessel_name || vesselName} localizado con IMO ${imo}. He abierto el tracking en el mapa.`,
        };
    } catch (error) {
        console.error("❌ [Cerebro.ia/LocateVessel] No se pudo resolver el IMO", error);
        return { handled: true, error: true, message: fallbackMessage };
    }
}

async function executeActionableAiAction(actionObj) {
    if (!actionObj) return false;
    const actionName = actionObj.action || actionObj.intent || actionObj.type || actionObj.name;
    const normalizedActionName = String(actionName || "").trim().toUpperCase();

    // El borrador de correo nunca toca la calculadora: se intercepta y pasa por revisión humana.
    if (normalizedActionName === "DRAFT_EMAIL") {
        return openDraftEmailModal(actionObj);
    }

    if (normalizedActionName === "LOCATE_VESSEL") {
        return executeActionableAiLocateVessel(actionObj);
    }

    if (actionObj?.accion_ui === "renderizar_auditoria_dss" || normalizedActionName === "RENDERIZAR_AUDITORIA_DSS") {
        if (typeof window !== "undefined" && typeof window.renderizarAuditoriaDss === "function") {
            window.renderizarAuditoriaDss(actionObj);
            return true;
        }
    }

    if (actionName === "update_fields" && typeof executeActionableAiUpdateFields === "function") {
        return await executeActionableAiUpdateFields(actionObj);
    }

    if (actionName === "search_vessel" && typeof executeActionableAiSearchVessel === "function") {
        return executeActionableAiSearchVessel(actionObj);
    }

    if (actionObj?.action === "fill_complete_form" && typeof executeActionableAiCompleteForm === "function") {
        return executeActionableAiCompleteForm(actionObj);
    }

    if (actionName === "calculate_route" && typeof executeActionableAiRoute === "function") {
        return executeActionableAiRoute(actionObj);
    }

    return false;
} // <--- ESTA ES LA LLAVE CRÍTICA QUE FALTABA PARA CERRAR LA FUNCIÓN

window.executeActionableAiAction = executeActionableAiAction;

export const AsistenteCore = {
  agregarMensajeAsistente,
  buildVesselRescueMessage,
  evaluateVesselAvailability,
  isNoVesselsError,
  setActiveAgent,
  updateAiUI,
  isBrokerMode: () => BrokerModeManager.getIsBrokerMode(),
  setIsBrokerMode: (val) => BrokerModeManager.setIsBrokerMode(val),
  getCalculoBase: () => BrokerModeManager.getCalculoBase(),
  activateBrokerMode: (reason) => BrokerModeManager.activateBrokerMode(reason),
  notifyBrokerModeApplied: (opts) => BrokerModeManager.notifyBrokerModeApplied(opts),
};

if (typeof document !== "undefined") {
  BrokerModeManager.attachUniversalInputListeners(document);
}

if (typeof document !== "undefined") {
  const handleUserPodRateInteraction = (event) => {
    const target = event.target;
    if (!target) return;
    const isPodInput = target.id === "rate-disch" ||
                       target.id === "discharge-rate" ||
                       target.id === "gc-laytime-disch-val" ||
                       target.id === "input-dischargeRate" ||
                       target.name === "rate-disch" ||
                       target.name === "discharge-rate";
    if (!isPodInput) return;
    const rawVal = target.value;
    const num = parseFloat(String(rawVal).replace(/[^0-9.]/g, ""));
    if (Number.isFinite(num) && num > 0) {
      unlockAndStabilizePodInputs(num);
    }
  };

  document.addEventListener("input", handleUserPodRateInteraction, true);
  document.addEventListener("change", handleUserPodRateInteraction, true);
}

if (typeof window !== "undefined") {
  window.unlockAndStabilizePodInputs = unlockAndStabilizePodInputs;
  window.AsistenteCore = AsistenteCore;
}


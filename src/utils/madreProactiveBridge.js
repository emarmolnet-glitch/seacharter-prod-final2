/**
 * Puente de Proactividad MADRE para SeaCharter (DataBridge)
 * 
 * Gobernanza y Reglas Inquebrantables:
 * 1. Cero roturas en cálculo, envío y pintado de datos en pantalla.
 * 2. Cero alteración del panel de chat manual.
 * 3. Ejecución silenciosa envuelta en try / catch total.
 * 4. Desbloqueo de Web Audio / <audio> en el gesto de clic del usuario para evitar bloqueos de autoplay.
 * 5. Evaluación local ligera post-cálculo sin falsos positivos ni llamadas si la calculadora está vacía (valores en 0).
 * 6. Control anti-spam con cooldown de 15 segundos y hash de parámetros.
 * 7. Llamada silenciosa a madre-chat y aviso discreto en cabecera (globo + pulso), con panel de chat CERRADO.
 * 8. Sin botones de chatbot de respuesta rápida.
 */

// Constantes de Endpoints DataBridge
export const MADRE_CHAT_ENDPOINT = "https://calm-shortbread-55bcfc.netlify.app/.netlify/functions/madre-chat";
export const MADRE_CHAT_FALLBACK_ENDPOINT = "/.netlify/functions/madre-chat";
export const MADRE_VOICE_ENDPOINT = "https://calm-shortbread-55bcfc.netlify.app/.netlify/functions/madre-voice";
export const MADRE_EVENTS_ENDPOINT = "https://calm-shortbread-55bcfc.netlify.app/api/madre-events";
export const MADRE_EVENTS_FALLBACK_ENDPOINT = "/.netlify/functions/madre-events";

import { getActiveMadreModuleSnapshot } from './madreModuleSnapshot.js';
import { isAuthEventAuthenticated } from './sessionGuard.mjs';

// Estado interno del puente proactivo
let lastEvaluatedHash = "";
let lastAlertTimestamp = 0;
const ANTI_SPAM_COOLDOWN_MS = 15000;
let autoDismissTimer = null;

// Estado del radar comercial MADRE
let radarTimer = null;
let radarPollIntervalMs = 30000;
let radarLastCheckedAt = null;
let isRadarPollingActive = false;
let lastMandateAlertTimestamp = 0;
const MANDATE_COOLDOWN_MS = 15000;

// Storage key persistente en localStorage para IDs de PDAs anunciadas
export const ANNOUNCED_PDA_IDS_STORAGE_KEY = 'seacharter_madre_announced_pda_ids_v1';

// Set de IDs de PDAs ya anunciadas o absorbidas en baseline
export const announcedPdaIds = new Set();

// Control de sesión e hidratación inicial
let sessionStartedAt = Date.now();
let isInitialHydration = true;
let hasCompletedInitialSync = false;
const STARTUP_GRACE_MS = 10000;

export function getSessionStartedAt() {
  return sessionStartedAt;
}

export function setSessionStartedAt(ts) {
  sessionStartedAt = Number(ts) || Date.now();
}

export function getInitialHydrationState() {
  return {
    isInitialHydration,
    hasCompletedInitialSync
  };
}

export function setInitialHydrationCompleted() {
  isInitialHydration = false;
  hasCompletedInitialSync = true;
}

// Set de eventos ya notificados (deduplicación anti-ruido)
export const notifiedEventIds = new Set();

export function cargarAnnouncedPdaIds() {
  try {
    if (typeof localStorage !== 'undefined') {
      const stored = localStorage.getItem(ANNOUNCED_PDA_IDS_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          parsed.forEach((id) => {
            if (id) {
              const str = String(id).trim();
              if (str) {
                announcedPdaIds.add(str);
                notifiedEventIds.add(str);
              }
            }
          });
        }
      }
    }
  } catch (_) {}
  return announcedPdaIds;
}

export function registrarPdaAnunciada(pdaId) {
  if (!pdaId) return;
  const strId = String(pdaId).trim();
  if (!strId) return;
  announcedPdaIds.add(strId);
  notifiedEventIds.add(strId);
  try {
    if (typeof localStorage !== 'undefined') {
      const arr = Array.from(announcedPdaIds).slice(-500);
      localStorage.setItem(ANNOUNCED_PDA_IDS_STORAGE_KEY, JSON.stringify(arr));
    }
  } catch (_) {}
  try {
    if (typeof sessionStorage !== 'undefined') {
      const arr = Array.from(notifiedEventIds).slice(-200);
      sessionStorage.setItem('madre_notified_event_ids', JSON.stringify(arr));
    }
  } catch (_) {}
}

export function esPdaYaAnunciada(pdaId) {
  if (!pdaId) return true;
  const strId = String(pdaId).trim();
  if (!strId) return true;
  cargarAnnouncedPdaIds();
  return announcedPdaIds.has(strId) || notifiedEventIds.has(strId);
}

export function getPdaQuoteUniqueId(pda, fixtureId = '') {
  if (!pda) return '';
  const rawId = pda.id || pda.invite_id || pda.inviteId || pda.pda_id || pda.pdaId;
  if (rawId) return String(rawId).trim();
  const rawTs = pda.submitted_at || pda.responded_at || pda.updated_at || pda.created_at || pda.at || pda.date || '';
  const rawAgency = pda.agency_name || pda.agentName || '';
  const rawAmt = pda.total_pda_usd || pda.amount || '';
  const fix = fixtureId ? `fix_${fixtureId}_` : '';
  return `${fix}${rawAgency}_${rawAmt}_${rawTs}`.replace(/\s+/g, '_');
}

export function cargarNotifiedEventIds() {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const stored = sessionStorage.getItem('madre_notified_event_ids');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          parsed.forEach((id) => {
            if (id) notifiedEventIds.add(String(id));
          });
        }
      }
    }
  } catch (_) {}
  cargarAnnouncedPdaIds();
}

export function registrarEventoNotificado(id) {
  if (!id) return;
  notifiedEventIds.add(String(id));
  try {
    if (typeof sessionStorage !== 'undefined') {
      const arr = Array.from(notifiedEventIds).slice(-200);
      sessionStorage.setItem('madre_notified_event_ids', JSON.stringify(arr));
    }
  } catch (_) {}
}

// Inicialización silenciosa de IDs ya notificados
cargarNotifiedEventIds();

/**
 * TAREA 1: Desbloqueo de Web Audio / <audio> dentro del gesto del usuario (clic/submit).
 * No bloquea ni retrasa el cálculo principal.
 */
export function desbloquearAudioProactivoMadre() {
  try {
    const AudioContextClass = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
    if (AudioContextClass) {
      if (!window.__madreAudioContext || window.__madreAudioContext.state === 'closed') {
        window.__madreAudioContext = new AudioContextClass();
      }
      if (window.__madreAudioContext.state === 'suspended') {
        window.__madreAudioContext.resume().catch(() => {});
      }
      // Reproducir micro-buffer de 1 muestra silenciosa para desbloqueo estricto en Chrome/Edge
      try {
        const buffer = window.__madreAudioContext.createBuffer(1, 1, 22050);
        const source = window.__madreAudioContext.createBufferSource();
        source.buffer = buffer;
        source.connect(window.__madreAudioContext.destination);
        source.start(0);
      } catch (_) {}
    }

    // Elemento <audio> silencioso de apoyo
    if (typeof document !== 'undefined') {
      let audioEl = document.getElementById('madre-proactive-audio-player');
      if (!audioEl) {
        audioEl = document.createElement('audio');
        audioEl.id = 'madre-proactive-audio-player';
        audioEl.style.display = 'none';
        audioEl.setAttribute('preload', 'auto');
        document.body.appendChild(audioEl);
      }
      if (audioEl) {
        // Data URL silenciosa de 1 sample WAV
        audioEl.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
        audioEl.play().then(() => {
          audioEl.pause();
          audioEl.currentTime = 0;
        }).catch(() => {});
      }
    }
    window.__madreAudioUnlocked = true;
  } catch (err) {
    // Silencioso por directriz
  }
}

/**
 * TAREA 2: Evaluador Local Ligero tras recibir el cálculo de cerebro-ia.js
 * Inspecciona los nombres reales de campos de SeaCharter para TCE, margen/beneficio neto,
 * break-even, días de puerto/mar, ritmos y laycan.
 * 
 * CERO FALSOS POSITIVOS: Si no hay datos o los valores son 0, retorna null y NO dispara petición.
 */
export function evaluarAlertaProactivaMadre(resultadoCalculo = null, estadoPantalla = null) {
  try {
    if (typeof window !== 'undefined' && typeof window.isCharterer60Mode === 'function' && window.isCharterer60Mode()) {
      return null;
    }

    // TAREA GOBERNANZA: Limpiar auditoría/documento vinculado residual al calcular nuevo viaje con cerebro.ia
    if (typeof window !== 'undefined') {
      if (typeof window.limpiarAuditoriaMadre === 'function') {
        try { window.limpiarAuditoriaMadre(); } catch (_) {}
      }
      if (typeof window.dispatchEvent === 'function') {
        try {
          window.dispatchEvent(new CustomEvent('seacharter:cerebro-calculated', { detail: resultadoCalculo }));
        } catch (_) {}
      }
    }

    const state = estadoPantalla || (typeof window !== 'undefined' ? window.State : null) || {};

    const getVal = (id) => {
      if (typeof document === 'undefined') return '';
      const el = document.getElementById(id);
      return el ? (el.value || el.textContent || '').trim() : '';
    };

    const getNum = (id) => {
      const raw = getVal(id);
      if (!raw) return null;
      const n = parseFloat(raw.replace(/[^0-9.-]/g, ''));
      return Number.isFinite(n) ? n : null;
    };

    // 1. Nombres reales de campos de SeaCharter
    const pol = String(state.pol || getVal('port-pol') || getVal('input-pol') || resultadoCalculo?.payload?.pol || '').trim();
    const pod = String(state.pod || getVal('port-pod') || getVal('input-pod') || resultadoCalculo?.payload?.pod || '').trim();
    const cargoQty = Number(state.cargoQty ?? state.cargo ?? state.cargo_qty ?? getNum('cargo-qty') ?? resultadoCalculo?.payload?.cargoQty ?? 0);

    const tceUsdDay = Number(state.tceOwner ?? state.tceDaily ?? state.tceOwnerTotal ?? getNum('res-tce-label') ?? getNum('res-tce') ?? resultadoCalculo?.payload?.tceUsdDay ?? 0);
    const breakEven = Number(state.breakEven ?? state.breakEvenArmador ?? state.breakEvenVentaSugerida ?? getNum('res-breakeven') ?? resultadoCalculo?.payload?.breakEvenUnitario ?? 0);
    const freightSell = Number(state.freightSell ?? state.freightRate ?? getNum('exec-buy-freight') ?? getNum('freight-rate') ?? resultadoCalculo?.payload?.fleteUnitario ?? 0);
    const netProfit = Number(state.netProfitOwner ?? state.netProfit ?? state.netProfitCharterer ?? getNum('res-net-profit-owner') ?? getNum('res-profit') ?? 0);

    const portDays = Number(state.portDays ?? state.diasPuerto ?? getNum('res-days-port') ?? resultadoCalculo?.payload?.portDays ?? 0);
    const seaDays = Number(state.seaDays ?? state.diasMar ?? getNum('res-days-sea') ?? resultadoCalculo?.payload?.seaDays ?? 0);
    const totalDays = Number(state.totalDays ?? getNum('res-days-total') ?? (portDays + seaDays) ?? 0);

    const loadRate = Number(state.loadRate ?? state.ratePOL ?? state.ritmo_carga ?? state.ritmoRealPol ?? getNum('rate-load') ?? resultadoCalculo?.payload?.loadRate ?? 0);
    const dischargeRate = Number(state.dischargeRate ?? state.ratePOD ?? state.ritmo_descarga ?? state.ritmoRealPod ?? getNum('rate-disch') ?? resultadoCalculo?.payload?.dischargeRate ?? 0);

    const laycanStart = String(state.laydays || state.laycanStart || getVal('layday-start') || getVal('input-laycan-start') || '').trim();
    const cancelling = String(state.cancelling || state.laycanEnd || getVal('cancelling-date') || getVal('input-laycan-end') || '').trim();
    const etaPolStr = String(state.etaPol || state.eta || getVal('input-eta-pol') || getVal('res-eta-pol') || getVal('res-eta') || '').trim();
    const ballastDays = Number(state.ballastDays ?? getNum('res-days-ballast') ?? getNum('input-ballastDays') ?? 0);

    const getSelectedText = (id) => {
      if (typeof document === 'undefined') return '';
      try {
        const el = document.getElementById(id);
        if (!el) return '';
        if (el.tagName === 'SELECT' && el.selectedOptions && el.selectedOptions.length > 0) {
          return (el.selectedOptions[0].text || '').trim();
        }
        return (el.value || el.textContent || '').trim();
      } catch (_) {}
      return '';
    };

    const activePillPol = typeof document !== 'undefined'
      ? (document.querySelector('#pills_metodo_carga button.is-active, #pills_metodo_carga button.active, #pills_metodo_carga [data-selected="true"]')?.textContent?.trim() || '')
      : '';
    const activePillPod = typeof document !== 'undefined'
      ? (document.querySelector('#pills_metodo_descarga button.is-active, #pills_metodo_descarga button.active, #pills_metodo_descarga [data-selected="true"]')?.textContent?.trim() || '')
      : '';

    const categoriaCarga = String(
      state.categoria_carga || state.cargoCategory || state.categoria ||
      resultadoCalculo?.payload?.categoria_carga ||
      getSelectedText('cargo-category') ||
      getSelectedText('cargo-type') ||
      'Granel Sólido'
    ).trim();

    const productoEspecifico = String(
      state.producto_especifico || state.cargoProduct || state.commodity || state.producto ||
      resultadoCalculo?.payload?.producto_especifico || resultadoCalculo?.payload?.commodity ||
      getSelectedText('cargo-product') ||
      ''
    ).trim();

    const packaging = String(
      state.packaging || state.cargoPackaging ||
      resultadoCalculo?.payload?.packaging ||
      getVal('packaging') || getVal('cargo-packaging') ||
      productoEspecifico ||
      ''
    ).trim();

    const metodoCargaPol = String(
      activePillPol ||
      getSelectedText('metodo_carga') ||
      state.metodo_carga_pol || state.metodo_carga || state.loadMethod ||
      resultadoCalculo?.payload?.metodo_carga_pol || resultadoCalculo?.payload?.loadMethod ||
      'Grúa Barco'
    ).trim();

    const metodoDescargaPod = String(
      activePillPod ||
      getSelectedText('metodo_descarga_pod') ||
      state.metodo_descarga_pod || state.metodo_descarga || state.dischargeMethod ||
      resultadoCalculo?.payload?.metodo_descarga_pod || resultadoCalculo?.payload?.dischargeMethod ||
      'Grúa Barco'
    ).trim();

    const esCargaEnvasada = [categoriaCarga, productoEspecifico, packaging, metodoCargaPol, metodoDescargaPod]
      .filter(Boolean)
      .some((txt) => {
        const s = String(txt).toLowerCase();
        return s.includes('big bag') || s.includes('big_bag') || s.includes('envasad') || s.includes('unitizad') || s.includes('saco');
      });

    // REGLA ESTRICTA CERO FALSOS POSITIVOS:
    // Si no hay ruta o la carga es <= 0, o todos los indicadores clave están en 0, no disparar NADA.
    if ((!pol && !pod) || cargoQty <= 0) {
      return null;
    }
    if (breakEven === 0 && freightSell === 0 && tceUsdDay === 0 && netProfit === 0) {
      return null;
    }

    // CONTROL ANTI-SPAM (Hash de parámetros + Cooldown de 15 segundos)
    const currentHash = `${pol}|${pod}|${cargoQty}|${Math.round(tceUsdDay)}|${Math.round(breakEven)}|${Math.round(netProfit)}|${portDays.toFixed(1)}|${seaDays.toFixed(1)}|${cancelling}`;
    const now = Date.now();
    if (currentHash === lastEvaluatedHash && (now - lastAlertTimestamp) < ANTI_SPAM_COOLDOWN_MS) {
      return null;
    }

    // 2. DISPARADORES CLAROS
    let tipoAlerta = null;

    // Disparador 1: calculo_inviable vs puerto_excesivo
    const margenNegativo = netProfit < 0 || (freightSell > 0 && breakEven > 0 && freightSell < breakEven);
    const tceInviable = tceUsdDay < 0;
    const puertoDesproporcionado = seaDays > 0 && portDays >= 7 && portDays > (seaDays * 2);

    if (margenNegativo || tceInviable) {
      tipoAlerta = "calculo_inviable";
    } else if (puertoDesproporcionado) {
      tipoAlerta = "puerto_excesivo";
    }

    // Disparador 2: laycan_ajustado
    // El cancelling aplica a la llegada al puerto de carga (POL), NUNCA al ETA en descarga (POD).
    if (!tipoAlerta && cancelling) {
      try {
        const cancellingTime = new Date(cancelling).getTime();
        const laycanStartTime = laycanStart ? new Date(laycanStart).getTime() : NaN;

        // b) Existen laycanStart y cancelling válidos y la ventana del laycan (cancelling - laycanStart) es menor de 48 horas (2 días) o cancelling es anterior a laycanStart
        if (!isNaN(cancellingTime) && !isNaN(laycanStartTime)) {
          const ventanaMs = cancellingTime - laycanStartTime;
          if (ventanaMs < (48 * 3600 * 1000) || cancellingTime < laycanStartTime) {
            tipoAlerta = "laycan_ajustado";
          }
        }

        // a) Existe etaPol (o ballastDays > 0 proyectado desde hoy) y supera cancelling o deja menos de 24h de margen antes del cancelling
        if (!tipoAlerta && !isNaN(cancellingTime)) {
          let etaPolTime = etaPolStr ? new Date(etaPolStr).getTime() : 0;
          if ((!etaPolTime || isNaN(etaPolTime)) && ballastDays > 0) {
            etaPolTime = now + (ballastDays * 24 * 3600 * 1000);
          }
          if (etaPolTime && !isNaN(etaPolTime)) {
            if (etaPolTime > cancellingTime || (cancellingTime - etaPolTime) < (24 * 3600 * 1000)) {
              tipoAlerta = "laycan_ajustado";
            }
          }
        }
      } catch (_) {}
    }

    if (!tipoAlerta) {
      return null;
    }

    // Actualizar control anti-spam
    lastEvaluatedHash = currentHash;
    lastAlertTimestamp = now;

    const parametrosActivos = {
      pol,
      pod,
      cargoQty,
      tonnage: cargoQty,
      categoria_carga: categoriaCarga,
      producto_especifico: productoEspecifico,
      packaging,
      metodo_carga_pol: metodoCargaPol,
      metodo_descarga_pod: metodoDescargaPod,
      es_carga_envasada: esCargaEnvasada,
      tceUsdDay,
      breakEven,
      freightSell,
      netProfitOwner: netProfit,
      portDays: Number(portDays.toFixed(1)),
      seaDays: Number(seaDays.toFixed(1)),
      totalDays: Number(totalDays.toFixed(1)),
      loadRate,
      dischargeRate,
      laycanStart,
      cancelling,
      etaPol: etaPolStr,
      ballastDays
    };

    // Lanzar la llamada silenciosa a madre-chat
    lanzarAlertaProactivaMadre(tipoAlerta, parametrosActivos);

    return {
      evento_proactivo: tipoAlerta,
      parametros: parametrosActivos
    };
  } catch (err) {
    // Silencioso por directriz
    return null;
  }
}

/**
 * TAREA 3: Llamada Silenciosa a madre-chat e Intervención en Cabecera
 * Mantiene el panel de chat de MADRE CERRADO.
 */
export async function lanzarAlertaProactivaMadre(eventoProactivo, parametrosActivos = {}, options = {}) {
  try {
    const rawLang = (typeof window !== 'undefined' && (window.__SEACHARTER_LANG__ || (typeof window.getActiveLanguage === 'function' ? window.getActiveLanguage() : null)))
      || (typeof localStorage !== 'undefined' && (localStorage.getItem('seacharter_lang') || localStorage.getItem('rodahmar_lang')))
      || 'es';
    const currentLang = String(rawLang).toLowerCase().startsWith('en') ? 'en' : 'es';

    const isComparativa = String(eventoProactivo || '').toLowerCase().includes('comparativa') || Boolean(parametrosActivos?.comparativa);
    const expedienteRef = parametrosActivos?.expedienteRef ||
      parametrosActivos?.expediente_ref ||
      (typeof window !== 'undefined' ? (window.State?.reference || (typeof document !== 'undefined' ? document.getElementById('quick-ref')?.value : '')) : '');

    const contextoUi = {
      vista_activa: "seacharter_calculadora",
      modulo_actual: "seacharter",
      categoria_carga: parametrosActivos?.categoria_carga,
      producto_especifico: parametrosActivos?.producto_especifico,
      packaging: parametrosActivos?.packaging,
      metodo_carga_pol: parametrosActivos?.metodo_carga_pol,
      metodo_descarga_pod: parametrosActivos?.metodo_descarga_pod,
      es_carga_envasada: parametrosActivos?.es_carga_envasada,
      dossier_parameters: parametrosActivos,
      parametros_activos: parametrosActivos,
      ...(expedienteRef ? { expedienteRef, expediente_ref: expedienteRef } : {}),
      ...(isComparativa ? { comparativa: parametrosActivos?.comparativa || parametrosActivos } : {}),
      ...(parametrosActivos?.contexto_ui || {})
    };

    if (parametrosActivos?.tieneMandato !== undefined) contextoUi.tieneMandato = parametrosActivos.tieneMandato;
    if (parametrosActivos?.perfilEmpresaCompleto !== undefined) contextoUi.perfilEmpresaCompleto = parametrosActivos.perfilEmpresaCompleto;
    if (parametrosActivos?.pol) contextoUi.pol = parametrosActivos.pol;
    if (parametrosActivos?.pod) contextoUi.pod = parametrosActivos.pod;
    if (parametrosActivos?.cargoQty !== undefined) contextoUi.cargoQty = parametrosActivos.cargoQty;

    const activeModule = parametrosActivos?.modulo_actual || contextoUi.modulo_actual || "seacharter";
    const moduloSnapshot = typeof getActiveMadreModuleSnapshot === 'function'
      ? getActiveMadreModuleSnapshot(activeModule)
      : null;
    if (moduloSnapshot) {
      contextoUi.moduloSnapshot = moduloSnapshot;
      contextoUi.moduloActivo = moduloSnapshot.moduleId || activeModule;
    }

    const payload = {
      evento_proactivo: eventoProactivo,
      current_module: "seacharter",
      modulo_actual: "seacharter",
      suite: "SeaCharter Core PRO",
      uiLanguage: currentLang,
      lang: currentLang,
      userLanguage: currentLang,
      ...(expedienteRef ? { expedienteRef, expediente_ref: expedienteRef } : {}),
      payload: parametrosActivos,
      contexto_ui: contextoUi
    };

    let response = await fetch(MADRE_CHAT_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify(payload)
    }).catch(() => null);

    if (!response || !response.ok) {
      response = await fetch(MADRE_CHAT_FALLBACK_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json"
        },
        body: JSON.stringify(payload)
      }).catch(() => null);
    }

    if (!response || !response.ok) {
      return;
    }

    const data = await response.json().catch(() => null);
    if (!data) return;

    const voiceSummary = data.voiceSummary || data.mensaje_voz || data.resumen_voz || data.reply || data.respuesta || '';
    const respuestaCompleta = data.respuesta || data.reply || data.message || voiceSummary;

    if (!voiceSummary && !respuestaCompleta) return;

    // TAREA 4: Guardar la respuesta completa en memoria para cuando el usuario abra MADRE
    if (typeof window !== 'undefined') {
      window.__ultimoAvisoProactivoMadre = respuestaCompleta;
      window.__ultimoAvisoProactivoVoiceSummary = voiceSummary;
    }

    // Intervención en cabecera:
    // 1. Activar pulso visual en icono de MADRE
    // 2. Mostrar globo/aviso flotante sobrio debajo del icono (o solo badge silencioso si se especifica)
    if (options?.skipHeaderBubble) {
      actualizarBadgeSilenciosoMadre(1);
    } else {
      mostrarAvisoCabeceraMadre(voiceSummary || respuestaCompleta, respuestaCompleta);
      actualizarBadgeSilenciosoMadre(1);
    }

    // 3. Reproducir voz en paralelo si no está silenciado ni bloqueado por arranque/contexto
    const isMuted = typeof window !== 'undefined' && Boolean(window.__madreIsMuted);
    const now = Date.now();
    const isStartupGrace = (now - sessionStartedAt) < STARTUP_GRACE_MS;
    const shouldSkipVoice = Boolean(options?.skipVoice) || (isStartupGrace && !options?.forceVoice);

    if (!isMuted && voiceSummary && !shouldSkipVoice) {
      reproducirVozProactivaMadre(voiceSummary);
    }
  } catch (err) {
    // Silencioso por directriz
  }
}

/**
 * Muestra el globo flotante sobrio en la cabecera bajo el botón de MADRE.
 * Sin botones de chatbot.
 */
export function mostrarAvisoCabeceraMadre(textoBreve, respuestaCompleta) {
  try {
    if (typeof document === 'undefined') return;
    if (typeof window !== 'undefined' && typeof window.isCharterer60Mode === 'function' && window.isCharterer60Mode()) {
      return;
    }

    // Activar pulso en icono de MADRE
    const glowEl = document.getElementById('madre-topbar-glow');
    if (glowEl) {
      glowEl.style.display = 'block';
    }
    const imgEl = document.getElementById('madre-topbar-img');
    if (imgEl) {
      imgEl.classList.remove('grayscale', 'opacity-70');
      imgEl.classList.add('scale-105');
    }

    // Crear o actualizar globo flotante
    let bubble = document.getElementById('madre-proactive-bubble');
    if (!bubble) {
      bubble = document.createElement('div');
      bubble.id = 'madre-proactive-bubble';
      bubble.className = 'madre-proactive-bubble';
      document.body.appendChild(bubble);
    }

    // Limpiar texto para lectura breve
    const cleanText = String(textoBreve || '')
      .replace(/[*#_`~>\[\]]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    // Posicionamiento justo debajo de #madre-topbar-button
    const madreBtn = document.getElementById('madre-topbar-button');
    let topPx = 64;
    let rightPx = 20;
    if (madreBtn && typeof madreBtn.getBoundingClientRect === 'function') {
      const rect = madreBtn.getBoundingClientRect();
      topPx = Math.round(rect.bottom + 8);
      rightPx = Math.max(12, Math.round(window.innerWidth - rect.right));
    }

    bubble.style.cssText = `
      position: fixed;
      top: ${topPx}px;
      right: ${rightPx}px;
      z-index: 99999;
      max-width: 320px;
      min-width: 240px;
      background: rgba(15, 23, 42, 0.94);
      border: 1px solid rgba(56, 189, 248, 0.45);
      border-radius: 14px;
      padding: 12px 14px;
      color: #F8FAFC;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12px;
      line-height: 1.45;
      box-shadow: 0 12px 30px -4px rgba(0, 0, 0, 0.5), 0 0 15px rgba(56, 189, 248, 0.2);
      backdrop-filter: blur(10px);
      cursor: pointer;
      transition: opacity 0.3s ease, transform 0.3s ease;
      opacity: 1;
      transform: translateY(0);
      user-select: none;
    `;

    bubble.innerHTML = `
      <div style="display: flex; align-items: flex-start; gap: 8px;">
        <span style="font-size: 14px; line-height: 1;">⚡</span>
        <div style="flex: 1; min-width: 0;">
          <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #38BDF8; margin-bottom: 2px;">
            Aviso Proactivo MADRE
          </div>
          <div style="font-weight: 500; color: #E2E8F0; text-overflow: ellipsis; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical;">
            ${escapeProactiveHtml(cleanText)}
          </div>
        </div>
        <button type="button" aria-label="Cerrar aviso" style="background: transparent; border: none; color: #94A3B8; font-size: 13px; cursor: pointer; padding: 0 2px; margin-left: 2px;">×</button>
      </div>
    `;

    // Clic en el globo abre el panel de MADRE normalmente
    bubble.onclick = (e) => {
      e.stopPropagation();
      ocultarAvisoCabeceraMadre();
      if (typeof window.openMadreDrawer === 'function') {
        window.openMadreDrawer();
      } else if (typeof window.toggleMadreDrawer === 'function') {
        window.toggleMadreDrawer();
      } else {
        window.dispatchEvent(new CustomEvent('madre:open'));
      }
    };

    // Botón de cierre en el globo
    const closeBtn = bubble.querySelector('button');
    if (closeBtn) {
      closeBtn.onclick = (e) => {
        e.stopPropagation();
        ocultarAvisoCabeceraMadre();
      };
    }

    // Cierre suave automático tras ~14 segundos
    if (autoDismissTimer) clearTimeout(autoDismissTimer);
    autoDismissTimer = setTimeout(() => {
      ocultarAvisoCabeceraMadre();
    }, 14000);
    if (autoDismissTimer && typeof autoDismissTimer.unref === 'function') {
      autoDismissTimer.unref();
    }
  } catch (_) {}
}

export const mostrarGloboProactivo = mostrarAvisoCabeceraMadre;

/**
 * Actualiza el contador y pulso silencioso en la cabecera / menú sin abrir MADRE ni disparar TTS.
 */
export function actualizarBadgeSilenciosoMadre(count = 1) {
  try {
    if (typeof document === 'undefined') return;

    const glowEl = document.getElementById('madre-topbar-glow');
    if (glowEl) {
      glowEl.style.display = 'block';
    }
    const imgEl = document.getElementById('madre-topbar-img');
    if (imgEl) {
      imgEl.classList.remove('grayscale', 'opacity-70');
      imgEl.classList.add('scale-105');
    }

    const madreBtn = document.getElementById('madre-topbar-button');
    if (madreBtn) {
      let badge = document.getElementById('madre-topbar-badge');
      if (!badge) {
        badge = document.createElement('span');
        badge.id = 'madre-topbar-badge';
        badge.className = 'madre-topbar-badge absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-cyan-500 text-slate-950 text-[10px] font-black rounded-full flex items-center justify-center shadow-md pointer-events-none z-20';
        madreBtn.appendChild(badge);
      }
      if (badge) {
        const numCount = Number(count) || 0;
        if (numCount > 0) {
          badge.textContent = String(numCount > 9 ? '9+' : numCount);
          badge.style.display = 'flex';
        } else {
          badge.textContent = '';
          badge.style.display = 'none';
        }
      }
    }

    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('seacharter:madre-badge-updated', { detail: { count } }));
    }
  } catch (_) {}
}

/**
 * Oculta el globo flotante y apaga el pulso visual del icono de MADRE.
 */
export function ocultarAvisoCabeceraMadre() {
  try {
    if (autoDismissTimer) {
      clearTimeout(autoDismissTimer);
      autoDismissTimer = null;
    }
    const bubble = document.getElementById('madre-proactive-bubble');
    if (bubble) {
      bubble.style.opacity = '0';
      bubble.style.transform = 'translateY(-6px)';
      setTimeout(() => {
        bubble.remove();
      }, 300);
    }
    const glowEl = document.getElementById('madre-topbar-glow');
    if (glowEl) {
      glowEl.style.display = 'none';
    }
    const imgEl = document.getElementById('madre-topbar-img');
    if (imgEl) {
      imgEl.classList.remove('scale-105');
      imgEl.classList.add('grayscale', 'opacity-70');
    }
    const badgeEl = document.getElementById('madre-topbar-badge');
    if (badgeEl) {
      badgeEl.style.display = 'none';
      badgeEl.textContent = '';
    }
  } catch (_) {}
}

/**
 * Reproducción de voz neuronal MADRE conectando con madre-voice.js
 * Utiliza el AudioContext pre-desbloqueado en el clic del usuario.
 */
export async function reproducirVozProactivaMadre(voiceSummary) {
  try {
    if (!voiceSummary) return;
    if (typeof window !== 'undefined' && window.__madreIsMuted) return;

    if (typeof window !== 'undefined' && typeof window.playNeuralMotherVoice === 'function') {
      return await window.playNeuralMotherVoice(voiceSummary);
    }

    const rawLang = (typeof window !== 'undefined' && (window.__SEACHARTER_LANG__ || (typeof window.getActiveLanguage === 'function' ? window.getActiveLanguage() : null))) || 'es';
    const isEn = String(rawLang).toLowerCase().startsWith('en');

    const voicePayload = {
      text: voiceSummary,
      lang: isEn ? 'en' : 'es',
      uiLanguage: isEn ? 'en' : 'es',
      ...(isEn ? {
        languageCode: 'en-GB',
        voiceName: 'en-GB-Neural2-C'
      } : {})
    };

    const response = await fetch(MADRE_VOICE_ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json"
      },
      body: JSON.stringify(voicePayload)
    }).catch(() => null);

    if (!response || !response.ok) return;

    const arrayBuffer = await response.arrayBuffer();
    const AudioContextClass = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
    if (!AudioContextClass) return;

    const audioCtx = (window.__madreAudioContext && window.__madreAudioContext.state !== 'closed')
      ? window.__madreAudioContext
      : new AudioContextClass();

    if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      try { await audioCtx.resume(); } catch (_) {}
    }

    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    const source = audioCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(audioCtx.destination);
    source.start(0);
  } catch (err) {
    // Silencioso por directriz
  }
}

function escapeProactiveHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// =========================================================================
// RADAR COMERCIAL PROACTIVO DATABRIDGE (GET /api/madre-events)
// =========================================================================

/**
 * Obtiene el rol activo identificable (broker, owner o charterer) y su ID real.
 * Si no hay sesión/rol identificable o no hay usuario/rol logueado, retorna null.
 */
export function obtenerSesionRolActivo() {
  try {
    if (typeof window === 'undefined') return null;

    // Override manual para tests o forzado explícito
    if (window.__madreRadarSessionOverride) {
      return window.__madreRadarSessionOverride;
    }

    // Guardia de sesión: si no hay sesión autenticada confirmada, no activar radar
    const isConfirmed = typeof window.hasConfirmedSession === 'function'
      ? window.hasConfirmedSession()
      : Boolean(window.currentUser?.id || window.__seacharter_session_confirmed);
    if (!isConfirmed) {
      return null;
    }

    let rawRole = '';
    if (typeof window.getGlobalViewMode === 'function') {
      rawRole = window.getGlobalViewMode();
    } else if (window.globalViewMode) {
      rawRole = window.globalViewMode;
    } else if (typeof document !== 'undefined') {
      const modeEl = document.querySelector('[data-active-mode]');
      if (modeEl) rawRole = modeEl.getAttribute('data-active-mode');
    }
    if (!rawRole && typeof sessionStorage !== 'undefined') {
      rawRole = sessionStorage.getItem('seacharter_account_role') || sessionStorage.getItem('seacharter_user_role') || sessionStorage.getItem('seacharter_view_mode') || '';
    }
    if (!rawRole && typeof localStorage !== 'undefined') {
      rawRole = localStorage.getItem('seacharter_account_role') || localStorage.getItem('seacharter_user_role') || localStorage.getItem('seacharter_view_mode') || '';
    }

    const norm = String(rawRole || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

    let role = null;
    if (norm === 'brk' || norm.includes('broker')) {
      role = 'broker';
    } else if (norm === 'own' || norm.includes('owner') || norm.includes('armador')) {
      role = 'owner';
    } else if (norm === 'chr' || norm.includes('charter') || norm.includes('fletador') || norm.includes('shipper')) {
      role = 'charterer';
    }

    if (!role) return null;

    if (role === 'broker') {
      const brokerUserId = window.brokerUserId ||
        window.currentBrokerUserId ||
        (window.currentUser?.id && String(window.currentUser.id)) ||
        (window.currentUserId && String(window.currentUserId)) ||
        (window.session?.userId && String(window.session.userId)) ||
        (window.session?.user?.id && String(window.session.user.id)) ||
        (typeof sessionStorage !== 'undefined' && (sessionStorage.getItem('broker_user_id') || sessionStorage.getItem('seacharter_user_id'))) ||
        (typeof localStorage !== 'undefined' && (localStorage.getItem('broker_user_id') || localStorage.getItem('seacharter_user_id'))) ||
        null;

      const trimmed = brokerUserId ? String(brokerUserId).trim() : '';
      if (!trimmed) return null;
      return { role: 'broker', brokerUserId: trimmed, id: trimmed };
    }

    if (role === 'owner') {
      const ownerOrgId = window.ownerOrgId ||
        window.ownerOrganizationId ||
        window.currentOwnerOrgId ||
        window.ownerCompanyId ||
        (window.session?.organizationId && String(window.session.organizationId)) ||
        (window.session?.organization?.id && String(window.session.organization.id)) ||
        (window.session?.user?.organization_id && String(window.session.user.organization_id)) ||
        (window.session?.user?.org_id && String(window.session.user.org_id)) ||
        (typeof sessionStorage !== 'undefined' && (sessionStorage.getItem('owner_org_id') || sessionStorage.getItem('seacharter_org_id'))) ||
        (typeof localStorage !== 'undefined' && (localStorage.getItem('owner_org_id') || localStorage.getItem('seacharter_org_id'))) ||
        null;

      const trimmed = ownerOrgId ? String(ownerOrgId).trim() : '';
      if (!trimmed || trimmed === 'DEFAULT') return null;
      return { role: 'owner', ownerOrgId: trimmed, id: trimmed };
    }

    if (role === 'charterer') {
      const chartererOrgId = window.chartererOrgId ||
        window.chartererOrganizationId ||
        window.selectedChartererOrgId ||
        window.currentChartererOrgId ||
        (window.profile?.company?.id && String(window.profile.company.id)) ||
        (window.profile?.organization?.id && String(window.profile.organization.id)) ||
        (window.company?.id && String(window.company.id)) ||
        (typeof sessionStorage !== 'undefined' && (sessionStorage.getItem('charterer_org_id') || sessionStorage.getItem('seacharter_charterer_org_id'))) ||
        (typeof localStorage !== 'undefined' && (localStorage.getItem('charterer_org_id') || localStorage.getItem('seacharter_charterer_org_id'))) ||
        null;

      const trimmed = chartererOrgId ? String(chartererOrgId).trim() : '';
      if (!trimmed) return null;
      return { role: 'charterer', chartererOrgId: trimmed, id: trimmed };
    }

    return null;
  } catch (_) {
    return null;
  }
}

/**
 * Obtiene las referencias de expedientes activas en pantalla y sesión (CSV).
 */
export function obtenerExpedienteRefsActivos() {
  const refs = new Set();
  try {
    if (typeof document !== 'undefined') {
      const el = document.getElementById('quick-ref');
      const val = (el?.value || el?.textContent || '').trim();
      if (val) refs.add(val);
    }
    if (typeof window !== 'undefined' && window.State) {
      const stateRef = (window.State.reference || window.State.ref || window.State.expedienteRef || '').trim();
      if (stateRef) refs.add(stateRef);
    }
    if (typeof sessionStorage !== 'undefined') {
      const stored = sessionStorage.getItem('seacharter_open_expedientes') || sessionStorage.getItem('seacharter_active_refs');
      if (stored) {
        stored.split(',').map((s) => s.trim()).filter(Boolean).forEach((r) => refs.add(r));
      }
    }
    if (typeof window !== 'undefined' && Array.isArray(window.__seacharter_open_refs)) {
      window.__seacharter_open_refs.forEach((r) => {
        if (r && typeof r === 'string') refs.add(r.trim());
      });
    }
  } catch (_) {}
  return Array.from(refs).join(',');
}

/**
 * Obtiene las cargas activas en sesión para el rol cargador (CSV).
 */
export function obtenerCargoIdsActivos() {
  const cargoIds = new Set();
  try {
    if (typeof window !== 'undefined') {
      if (Array.isArray(window.__seacharter_active_cargo_ids)) {
        window.__seacharter_active_cargo_ids.forEach((id) => {
          if (id) cargoIds.add(String(id).trim());
        });
      }
      if (window.activeCargoId) cargoIds.add(String(window.activeCargoId).trim());
      if (window.activeCargoIds && Array.isArray(window.activeCargoIds)) {
        window.activeCargoIds.forEach((id) => {
          if (id) cargoIds.add(String(id).trim());
        });
      }
    }
    if (typeof sessionStorage !== 'undefined') {
      const stored = sessionStorage.getItem('charterer_active_cargo_ids') || sessionStorage.getItem('seacharter_cargo_ids');
      if (stored) {
        stored.split(',').map((s) => s.trim()).filter(Boolean).forEach((id) => cargoIds.add(id));
      }
    }
  } catch (_) {}
  return Array.from(cargoIds).join(',');
}

/**
 * Deduplicación y priorización anti-ruido:
 * - Filtra eventos ya notificados (por id).
 * - Si llegan varios eventos para el mismo expediente, prioriza SOLO el evento de comparativa.
 * - Máximo 1 aviso hablado por ciclo de polling:
 *   comparativas > pda_recibida > oferta_recibida > nueva_consulta_carga / solicitud_carga_recibida
 * - Registra los eventos como notificados para que no se repitan.
 */
export function seleccionarEventoGanadorMadre(events = []) {
  if (!Array.isArray(events) || events.length === 0) return null;

  cargarNotifiedEventIds();
  cargarAnnouncedPdaIds();

  // 1. Filtrar eventos ya notificados y validar timestamps para PDAs
  const nuevos = events.filter((e) => {
    const id = e?.id || e?.eventId;
    if (!id) return false;
    const strId = String(id);
    if (notifiedEventIds.has(strId) || announcedPdaIds.has(strId)) return false;

    const tipo = String(e?.tipo || e?.type || e?.eventType || '').toLowerCase();
    if (tipo.includes('pda')) {
      const pdaId = e?.payload?.pda_id || e?.payload?.pdaId || e?.payload?.id;
      if (pdaId && (announcedPdaIds.has(String(pdaId)) || notifiedEventIds.has(String(pdaId)))) {
        return false;
      }
      const tsRaw = e?.timestamp || e?.created_at || e?.responded_at || e?.updated_at || e?.payload?.submitted_at || e?.payload?.at;
      const ts = tsRaw ? new Date(tsRaw).getTime() : 0;
      if (ts > 0 && ts < (sessionStartedAt - 60000)) {
        registrarEventoNotificado(strId);
        if (pdaId) registrarPdaAnunciada(pdaId);
        return false;
      }
    }
    return true;
  });

  if (nuevos.length === 0) return null;

  const getTipo = (e) => String(e?.tipo || e?.type || e?.eventType || '').toLowerCase();

  const esComparativa = (tipo) => {
    const t = String(tipo).toLowerCase();
    return t === 'comparativa_ofertas' ||
           t === 'comparativa_pdas' ||
           t === 'comparativa_ofertas_cargador' ||
           t.startsWith('comparativa_') ||
           t.includes('comparativa');
  };

  const getRank = (tipo) => {
    const t = String(tipo).toLowerCase();
    if (esComparativa(t)) return 1;
    if (t === 'pda_recibida' || t.includes('pda')) return 2;
    if (t === 'oferta_recibida' || t.includes('oferta')) return 3;
    if (t === 'nueva_consulta_carga' || t === 'solicitud_carga_recibida' || t.includes('consulta') || t.includes('solicitud')) return 4;
    return 5;
  };

  const getExpRef = (e) => String(e?.expedienteRef || e?.expediente_ref || e?.payload?.expedienteRef || e?.payload?.expediente_ref || '').trim();

  // 2. Agrupar por expediente para priorizar comparativas sobre eventos individuales del mismo expediente
  const porExpediente = new Map();
  const sinExpediente = [];

  for (const ev of nuevos) {
    const ref = getExpRef(ev);
    if (ref) {
      if (!porExpediente.has(ref)) porExpediente.set(ref, []);
      porExpediente.get(ref).push(ev);
    } else {
      sinExpediente.push(ev);
    }
  }

  const candidatos = [];

  for (const [, evts] of porExpediente.entries()) {
    if (evts.length === 1) {
      candidatos.push(evts[0]);
    } else {
      const compEv = evts.find((e) => esComparativa(getTipo(e)));
      if (compEv) {
        candidatos.push(compEv);
        for (const other of evts) {
          const oId = other.id || other.eventId;
          if (oId && oId !== (compEv.id || compEv.eventId)) {
            registrarEventoNotificado(oId);
          }
        }
      } else {
        evts.sort((a, b) => getRank(getTipo(a)) - getRank(getTipo(b)));
        candidatos.push(evts[0]);
        for (let i = 1; i < evts.length; i++) {
          const oId = evts[i].id || evts[i].eventId;
          if (oId) registrarEventoNotificado(oId);
        }
      }
    }
  }

  candidatos.push(...sinExpediente);
  if (candidatos.length === 0) return null;

  // 3. Máximo 1 aviso hablado por ciclo de polling: ordenar por jerarquía
  candidatos.sort((a, b) => getRank(getTipo(a)) - getRank(getTipo(b)));

  const ganador = candidatos[0];

  // Marcar todos los eventos nuevos recibidos en este ciclo como notificados para evitar re-emisiones
  for (const ev of nuevos) {
    const id = ev.id || ev.eventId;
    if (id) {
      registrarEventoNotificado(id);
    }
    const pdaId = ev.payload?.pda_id || ev.payload?.pdaId || ev.payload?.id;
    if (pdaId) {
      registrarPdaAnunciada(pdaId);
    }
  }

  return ganador;
}

/**
 * Ejecuta un ciclo de consulta al radar comercial DataBridge (GET /api/madre-events).
 * Completamente silencioso ante errores de red o respuestas vacías.
 */
export async function ejecutarCicloRadarMadre() {
  try {
    // 1. Comprobar visibilidad de la pestaña
    if (typeof document !== 'undefined' && document.visibilityState && document.visibilityState !== 'visible') {
      console.debug('[MADRE Radar] Salto de ciclo: pestaña oculta (visibilityState !== visible)');
      return;
    }

    // 2. Comprobar sesión y rol activo con identificador real
    const sesion = obtenerSesionRolActivo();
    if (!sesion || !sesion.role || !sesion.id) {
      console.debug('[MADRE Radar] Salto de ciclo: sin rol activo identificable o sin ID de sesión', sesion);
      return;
    }

    // 3. Inicializar since si es primer arranque
    if (!radarLastCheckedAt) {
      radarLastCheckedAt = new Date().toISOString();
    }

    console.debug('[MADRE Radar] Ejecutando consulta de radar comercial:', {
      role: sesion.role,
      id: sesion.id,
      since: radarLastCheckedAt,
    });

    // 4. Construir dinámicamente query params
    const query = new URLSearchParams();
    query.set('role', sesion.role);
    if (sesion.role === 'broker') {
      query.set('brokerUserId', sesion.brokerUserId || sesion.id);
    } else if (sesion.role === 'owner') {
      query.set('ownerOrgId', sesion.ownerOrgId || sesion.id);
    } else if (sesion.role === 'charterer') {
      query.set('chartererOrgId', sesion.chartererOrgId || sesion.id);
    }

    query.set('since', radarLastCheckedAt);

    const expRefs = obtenerExpedienteRefsActivos();
    if (expRefs) {
      query.set('expedienteRefs', expRefs);
    }

    if (sesion.role === 'charterer') {
      const cargoIds = obtenerCargoIdsActivos();
      if (cargoIds) {
        query.set('cargoIds', cargoIds);
      }
    }

    // 5. Consulta con fallback
    const targetUrl = `${MADRE_EVENTS_ENDPOINT}?${query.toString()}`;
    let res = await fetch(targetUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' }
    }).catch(() => null);

    if (!res || !res.ok) {
      const fallbackUrl = `${MADRE_EVENTS_FALLBACK_ENDPOINT}?${query.toString()}`;
      res = await fetch(fallbackUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' }
      }).catch(() => null);
    }

    if (!res || !res.ok) {
      console.debug('[MADRE Radar] Salto de ciclo: error en respuesta de endpoint primario y fallback', res?.status);
      return;
    }

    const data = await res.json().catch(() => null);
    if (!data) {
      console.debug('[MADRE Radar] Salto de ciclo: respuesta vacía o no JSON');
      return;
    }

    if (data.checkedAt) {
      radarLastCheckedAt = data.checkedAt;
    }

    const events = Array.isArray(data.events) ? data.events : (Array.isArray(data.data) ? data.data : []);
    if (events.length === 0) {
      console.debug('[MADRE Radar] Ciclo completado: 0 eventos nuevos desde', radarLastCheckedAt);
      return;
    }

    console.debug(`[MADRE Radar] ${events.length} evento(s) recibidos:`, events);

    // Disparar evento local en tiempo real para chivatos y actualización reactiva en la UI
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      try {
        const EvClass = typeof CustomEvent === 'function' ? CustomEvent : window.CustomEvent;
        if (EvClass) {
          window.dispatchEvent(new EvClass('madre:radar-events', { detail: { events } }));
        }
      } catch (_) {}
    }

    // 6. Deduplicación y priorización anti-ruido
    const ganador = seleccionarEventoGanadorMadre(events);
    if (!ganador) return;

    // 7. Preparar payload para lanzarAlertaProactivaMadre
    const tipo = ganador.tipo || ganador.type || ganador.eventType;
    const esComp = String(tipo).toLowerCase().includes('comparativa');
    const expRef = ganador.expedienteRef || ganador.expediente_ref || ganador.payload?.expedienteRef || ganador.payload?.expediente_ref || '';

    const payloadAlerta = {
      ...(ganador.payload || {}),
      expedienteRef: expRef,
      expediente_ref: expRef,
      ...(esComp ? { comparativa: ganador.payload?.comparativa || ganador.payload || {} } : {})
    };

    await lanzarAlertaProactivaMadre(tipo, payloadAlerta);
  } catch (_) {
    // Silencioso por directriz
  }
}

/**
 * Inicia el radar comercial de MADRE para polling recurrente cada 30 segundos.
 */
export function iniciarRadarComercialMadre(options = {}) {
  try {
    if (typeof window !== 'undefined' && typeof window.isCharterer60Mode === 'function' && window.isCharterer60Mode()) {
      return;
    }
    if (options.intervalMs && Number(options.intervalMs) > 0) {
      radarPollIntervalMs = Number(options.intervalMs);
    }
    if (radarTimer) {
      clearInterval(radarTimer);
      radarTimer = null;
    }
    isRadarPollingActive = true;

    if (!radarLastCheckedAt) {
      radarLastCheckedAt = new Date().toISOString();
    }

    if (options.pollImmediate) {
      ejecutarCicloRadarMadre().catch(() => {});
    }

    radarTimer = setInterval(() => {
      ejecutarCicloRadarMadre().catch(() => {});
    }, radarPollIntervalMs);

    if (radarTimer && typeof radarTimer.unref === 'function') {
      radarTimer.unref();
    }
  } catch (_) {}
}

/**
 * Detiene el radar comercial de MADRE.
 */
export function detenerRadarComercialMadre(options = {}) {
  try {
    isRadarPollingActive = false;
    if (radarTimer) {
      clearInterval(radarTimer);
      radarTimer = null;
    }
    if (options.resetSince) {
      radarLastCheckedAt = null;
    }
  } catch (_) {}
}

/**
 * AVISO PREVENTIVO AL CARGADOR SIN MANDATO
 * 100% preventivo y NO bloqueante.
 * Si tieneMandato === false o perfilEmpresaCompleto === false, desbloquea audio y dispara alerta.
 * Respeta control anti-spam de 15 segundos.
 */
export function evaluarPublicacionCargaSinMandato(params = {}) {
  try {
    const { tieneMandato, perfilEmpresaCompleto, pol = '', pod = '', cargoQty = 0 } = params;

    // Si ambos son true, no dispara nada
    if (tieneMandato === true && perfilEmpresaCompleto === true) {
      return null;
    }

    // Control anti-spam de 15 segundos
    const now = Date.now();
    if ((now - lastMandateAlertTimestamp) < MANDATE_COOLDOWN_MS) {
      return null;
    }

    lastMandateAlertTimestamp = now;

    // Desbloqueo de audio dentro del gesto del usuario
    desbloquearAudioProactivoMadre();

    const payload = {
      tieneMandato: Boolean(tieneMandato),
      perfilEmpresaCompleto: Boolean(perfilEmpresaCompleto),
      pol: String(pol || '').trim(),
      pod: String(pod || '').trim(),
      cargoQty: Number(cargoQty) || 0
    };

    lanzarAlertaProactivaMadre("publicacion_sin_mandato", payload).catch(() => {});

    return {
      evento_proactivo: "publicacion_sin_mandato",
      parametros: payload
    };
  } catch (_) {
    return null;
  }
}

function extractBackendPdasHelper(f) {
  if (f?.pdaInfo) return f.pdaInfo;
  let timelineEvents = [];
  try {
    timelineEvents = Array.isArray(f?.timeline_events_json)
      ? f.timeline_events_json
      : (typeof f?.timeline_events_json === 'string' ? JSON.parse(f?.timeline_events_json || '[]') : []);
  } catch (_) {}
  const pdas = timelineEvents.filter((ev) => ev && (ev.type === 'PDA_QUOTE_SUBMITTED' || ev.event_type === 'PDA_QUOTE_SUBMITTED'));
  let latestPdaTs = 0;
  let latestAmount = 0;
  let latestPda = null;
  for (const p of pdas) {
    const ts = new Date(p.submitted_at || p.at || p.created_at || p.responded_at || 0).getTime();
    if (ts > latestPdaTs) {
      latestPdaTs = ts;
      latestAmount = Number(p.total_pda_usd || p.amount || p.amount_usd || 0);
      latestPda = p;
    }
  }
  return { pdas, count: pdas.length, latestPdaTs, latestAmount, latestPda };
}

/**
 * MOTOR PROACTIVO DE PDAS DE BROKER DESK CON BASELINE SILENCIOSO
 * Aplica las 4 reglas estrictas de gobernanza:
 * 1. Primera sincronización silenciosa (baseline de arranque)
 * 2. Solo notificar eventos realmente nuevos post-login (> sessionStartedAt - 60s)
 * 3. Bloqueo de auto-apertura y voz en login / fuera de contexto
 * 4. Deduplicación persistente en localStorage (seacharter_madre_announced_pda_ids_v1)
 */
export function evaluarYNotificarPdasBroker({
  fixtures = [],
  pdasByFixture = {},
  effectiveUserId = '',
  currentFixtureId = null,
  currentFixtureRef = '',
  isBrokerDeskOpen = null
} = {}) {
  try {
    cargarAnnouncedPdaIds();
    cargarNotifiedEventIds();

    const isInitial = isInitialHydration || !hasCompletedInitialSync;

    // 1. PRIMERA SINCRONIZACIÓN SILENCIOSA (BASELINE DE ARRANQUE)
    if (isInitial) {
      let baselineCount = 0;
      for (const f of fixtures) {
        if (!f || !f.id) continue;
        const pdaInfo = pdasByFixture?.[String(f.id)] || f.pdaInfo || extractBackendPdasHelper(f);
        if (!pdaInfo || !Array.isArray(pdaInfo.pdas)) continue;

        for (const p of pdaInfo.pdas) {
          const uid = getPdaQuoteUniqueId(p, f.id);
          const pdaKey = `pda_quote_${f.id}_${p.invite_id || p.id || p.submitted_at || p.at || uid}`;
          registrarPdaAnunciada(uid);
          registrarPdaAnunciada(pdaKey);
          if (p.id) registrarPdaAnunciada(p.id);
          if (p.invite_id) registrarPdaAnunciada(p.invite_id);
          if (p.inviteId) registrarPdaAnunciada(p.inviteId);
          baselineCount++;
        }

        if (pdaInfo.latestPda) {
          const latestUid = getPdaQuoteUniqueId(pdaInfo.latestPda, f.id);
          const latestKey = `pda_quote_${f.id}_${pdaInfo.latestPda.invite_id || pdaInfo.latestPda.id || pdaInfo.latestPda.submitted_at || pdaInfo.latestPda.at || pdaInfo.latestPdaTs || latestUid}`;
          registrarPdaAnunciada(latestUid);
          registrarPdaAnunciada(latestKey);
        }
      }

      setInitialHydrationCompleted();
      return {
        isInitialHydration: true,
        baselineAbsorbed: baselineCount,
        alertsEmitted: 0
      };
    }

    // 2. SOLO NOTIFICAR EVENTOS REALMENTE NUEVOS POST-LOGIN
    const now = Date.now();
    const minAllowedTs = sessionStartedAt - 60000; // Margen máximo de 60 segundos
    const candidateAlerts = [];

    for (const f of fixtures) {
      if (!f || !f.id) continue;
      const pdaInfo = pdasByFixture?.[String(f.id)] || f.pdaInfo || extractBackendPdasHelper(f);
      if (!pdaInfo || pdaInfo.count === 0 || !pdaInfo.latestPda) continue;

      const latest = pdaInfo.latestPda;
      const uid = getPdaQuoteUniqueId(latest, f.id);
      const pdaKey = `pda_quote_${f.id}_${latest.invite_id || latest.id || latest.submitted_at || latest.at || pdaInfo.latestPdaTs || uid}`;

      // Condición (b): El ID de la PDA/respuesta NO existe en el conjunto persistido
      const yaAnunciada = esPdaYaAnunciada(uid) || esPdaYaAnunciada(pdaKey) || notifiedEventIds.has(pdaKey) ||
        (latest.id && esPdaYaAnunciada(latest.id)) || (latest.invite_id && esPdaYaAnunciada(latest.invite_id));

      if (yaAnunciada) continue;

      // Condición (c): La fecha de recepción/respuesta es posterior al inicio de la sesión actual
      const dateRaw = latest.responded_at || latest.updated_at || latest.created_at || latest.submitted_at || latest.at;
      const pdaTs = dateRaw ? new Date(dateRaw).getTime() : (Number(pdaInfo.latestPdaTs) || 0);

      const isPostLogin = Number.isFinite(pdaTs) && pdaTs > 0 && pdaTs >= minAllowedTs;
      if (!isPostLogin) {
        // Registro histórico antiguo de horas o días atrás -> absorber en silencio
        registrarPdaAnunciada(uid);
        registrarPdaAnunciada(pdaKey);
        if (latest.id) registrarPdaAnunciada(latest.id);
        if (latest.invite_id) registrarPdaAnunciada(latest.invite_id);
        continue;
      }

      // Cumple simultáneamente las 3 condiciones: persistir inmediatamente su ID en localStorage
      registrarPdaAnunciada(uid);
      registrarPdaAnunciada(pdaKey);
      if (latest.id) registrarPdaAnunciada(latest.id);
      if (latest.invite_id) registrarPdaAnunciada(latest.invite_id);

      candidateAlerts.push({
        fixture: f,
        pdaInfo,
        pdaKey,
        pdaTs
      });
    }

    if (candidateAlerts.length === 0) {
      return { alertsEmitted: 0 };
    }

    // 3. BLOQUEO DE AUTO-APERTURA Y VOZ EN LOGIN / FUERA DE CONTEXTO
    const isStartupGrace = (now - sessionStartedAt) < STARTUP_GRACE_MS;
    const checkBrokerOpen = () => {
      if (isBrokerDeskOpen !== null && isBrokerDeskOpen !== undefined) return Boolean(isBrokerDeskOpen);
      if (typeof window !== 'undefined') {
        const mode = typeof window.getGlobalViewMode === 'function' ? window.getGlobalViewMode() : window.globalViewMode;
        if (mode === 'BRK' || mode === 'broker') return true;
      }
      if (typeof document !== 'undefined') {
        if (document.getElementById('broker-desk-root')) return true;
      }
      return false;
    };
    const brokerOpen = checkBrokerOpen();

    let emitted = 0;
    for (const cand of candidateAlerts) {
      const { fixture, pdaInfo } = cand;
      const isViewingFixture = Boolean(
        (currentFixtureId && String(currentFixtureId) === String(fixture.id)) ||
        (currentFixtureRef && String(currentFixtureRef) === String(fixture.reference))
      );

      const allowVoice = !isStartupGrace && (isViewingFixture || brokerOpen);
      const alertType = pdaInfo.count >= 2 ? 'comparativa_pdas' : 'pda_recibida';

      const alertPayload = {
        fixtureId: fixture.id,
        expedienteRef: fixture.reference || fixture.quick_ref || fixture.contract_reference || '',
        pdas: pdaInfo.pdas,
        total_pda_usd: pdaInfo.latestAmount,
        port: pdaInfo.latestPda?.port || fixture.load_port,
        port_role: pdaInfo.latestPda?.port_role || 'POL',
        agency_name: pdaInfo.latestPda?.agency_name,
        comparativa: {
          pdas: pdaInfo.pdas,
          count: pdaInfo.count,
        },
      };

      if (!allowVoice) {
        actualizarBadgeSilenciosoMadre(1);
        lanzarAlertaProactivaMadre(alertType, alertPayload, {
          skipVoice: true,
          skipDrawer: true,
          skipHeaderBubble: !isViewingFixture && !brokerOpen
        }).catch(() => {});
      } else {
        lanzarAlertaProactivaMadre(alertType, alertPayload, {
          skipVoice: false,
          skipDrawer: true
        }).catch(() => {});
      }
      emitted++;
    }

    return { alertsEmitted: emitted };
  } catch (_) {
    return { alertsEmitted: 0 };
  }
}

export function registrarBaselinePdasSilenciosas(fixtures = [], pdasByFixture = {}) {
  return evaluarYNotificarPdasBroker({ fixtures, pdasByFixture });
}

export function resetRadarForTests() {
  detenerRadarComercialMadre({ resetSince: true });
  notifiedEventIds.clear();
  announcedPdaIds.clear();
  isInitialHydration = true;
  hasCompletedInitialSync = false;
  sessionStartedAt = Date.now();
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('madre_notified_event_ids');
    }
  } catch (_) {}
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(ANNOUNCED_PDA_IDS_STORAGE_KEY);
    }
  } catch (_) {}
}

export function resetSessionAndHydrationForTests(newSessionStartedAt = Date.now()) {
  sessionStartedAt = Number(newSessionStartedAt) || Date.now();
  isInitialHydration = true;
  hasCompletedInitialSync = false;
  announcedPdaIds.clear();
  notifiedEventIds.clear();
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(ANNOUNCED_PDA_IDS_STORAGE_KEY);
    }
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem('madre_notified_event_ids');
    }
  } catch (_) {}
}

export function resetMandateCooldownForTests() {
  lastMandateAlertTimestamp = 0;
}

// Exponer en window para integración con cualquier módulo
if (typeof window !== 'undefined') {
  window.desbloquearAudioProactivoMadre = desbloquearAudioProactivoMadre;
  window.evaluarAlertaProactivaMadre = evaluarAlertaProactivaMadre;
  window.lanzarAlertaProactivaMadre = lanzarAlertaProactivaMadre;
  window.mostrarAvisoCabeceraMadre = mostrarAvisoCabeceraMadre;
  window.ocultarAvisoCabeceraMadre = ocultarAvisoCabeceraMadre;
  window.reproducirVozProactivaMadre = reproducirVozProactivaMadre;
  window.iniciarRadarComercialMadre = iniciarRadarComercialMadre;
  window.detenerRadarComercialMadre = detenerRadarComercialMadre;
  window.evaluarPublicacionCargaSinMandato = evaluarPublicacionCargaSinMandato;
  window.ejecutarCicloRadarMadre = ejecutarCicloRadarMadre;
  window.seleccionarEventoGanadorMadre = seleccionarEventoGanadorMadre;
  window.obtenerSesionRolActivo = obtenerSesionRolActivo;
  window.obtenerExpedienteRefsActivos = obtenerExpedienteRefsActivos;
  window.obtenerCargoIdsActivos = obtenerCargoIdsActivos;
  window.resetRadarForTests = resetRadarForTests;
  window.resetMandateCooldownForTests = resetMandateCooldownForTests;
  window.resetSessionAndHydrationForTests = resetSessionAndHydrationForTests;
  window.evaluarYNotificarPdasBroker = evaluarYNotificarPdasBroker;
  window.registrarBaselinePdasSilenciosas = registrarBaselinePdasSilenciosas;
  window.cargarAnnouncedPdaIds = cargarAnnouncedPdaIds;
  window.registrarPdaAnunciada = registrarPdaAnunciada;
  window.esPdaYaAnunciada = esPdaYaAnunciada;
  window.getPdaQuoteUniqueId = getPdaQuoteUniqueId;
  window.getSessionStartedAt = getSessionStartedAt;
  window.setSessionStartedAt = setSessionStartedAt;
  window.getInitialHydrationState = getInitialHydrationState;
  window.setInitialHydrationCompleted = setInitialHydrationCompleted;
  window.actualizarBadgeSilenciosoMadre = actualizarBadgeSilenciosoMadre;
  window.ANNOUNCED_PDA_IDS_STORAGE_KEY = ANNOUNCED_PDA_IDS_STORAGE_KEY;
  window.announcedPdaIds = announcedPdaIds;
  window.__notifiedMadreEventIds = notifiedEventIds;
}

// Sincronización reactiva con login / logout
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  try {
    window.addEventListener('seacharter:auth-changed', (e) => {
      const isAuthenticated = typeof window !== 'undefined' && typeof window.isAuthEventAuthenticated === 'function'
        ? window.isAuthEventAuthenticated(e)
        : isAuthEventAuthenticated(e);
      if (!isAuthenticated) {
        detenerRadarComercialMadre();
      } else {
        sessionStartedAt = Date.now();
        isInitialHydration = true;
        hasCompletedInitialSync = false;
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          iniciarRadarComercialMadre();
        }
      }
    });
  } catch (_) {}
}

// Auto-inicio en navegador respetando visibilityState y desbloqueo de audio en primer clic
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  try {
    if (typeof document.addEventListener === 'function') {
      // Desbloqueo ligero de audio en el primer clic/toque global para permitir voz proactiva
      document.addEventListener('pointerdown', () => {
        try {
          desbloquearAudioProactivoMadre();
        } catch (_) {}
      }, { once: true, passive: true });

      document.addEventListener('visibilitychange', () => {
        try {
          if (document.visibilityState === 'visible') {
            iniciarRadarComercialMadre();
          } else {
            detenerRadarComercialMadre();
          }
        } catch (_) {}
      });
    }

    if (document.visibilityState === 'visible') {
      iniciarRadarComercialMadre();
    }
  } catch (_) {}
}

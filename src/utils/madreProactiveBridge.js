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

// Estado interno del puente proactivo
let lastEvaluatedHash = "";
let lastAlertTimestamp = 0;
const ANTI_SPAM_COOLDOWN_MS = 15000;
let autoDismissTimer = null;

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
export async function lanzarAlertaProactivaMadre(eventoProactivo, parametrosActivos) {
  try {
    const rawLang = (typeof window !== 'undefined' && (window.__SEACHARTER_LANG__ || (typeof window.getActiveLanguage === 'function' ? window.getActiveLanguage() : null)))
      || (typeof localStorage !== 'undefined' && (localStorage.getItem('seacharter_lang') || localStorage.getItem('rodahmar_lang')))
      || 'es';
    const currentLang = String(rawLang).toLowerCase().startsWith('en') ? 'en' : 'es';

    const payload = {
      evento_proactivo: eventoProactivo,
      current_module: "seacharter",
      modulo_actual: "seacharter",
      suite: "SeaCharter Core PRO",
      uiLanguage: currentLang,
      lang: currentLang,
      userLanguage: currentLang,
      contexto_ui: {
        vista_activa: "seacharter_calculadora",
        modulo_actual: "seacharter",
        categoria_carga: parametrosActivos.categoria_carga,
        producto_especifico: parametrosActivos.producto_especifico,
        packaging: parametrosActivos.packaging,
        metodo_carga_pol: parametrosActivos.metodo_carga_pol,
        metodo_descarga_pod: parametrosActivos.metodo_descarga_pod,
        es_carga_envasada: parametrosActivos.es_carga_envasada,
        dossier_parameters: parametrosActivos,
        parametros_activos: parametrosActivos
      }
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
    // 2. Mostrar globo/aviso flotante sobrio debajo del icono
    mostrarAvisoCabeceraMadre(voiceSummary || respuestaCompleta, respuestaCompleta);

    // 3. Reproducir voz en paralelo si no está silenciado
    const isMuted = typeof window !== 'undefined' && Boolean(window.__madreIsMuted);
    if (!isMuted && voiceSummary) {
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

// Exponer en window para integración con cualquier módulo
if (typeof window !== 'undefined') {
  window.desbloquearAudioProactivoMadre = desbloquearAudioProactivoMadre;
  window.evaluarAlertaProactivaMadre = evaluarAlertaProactivaMadre;
  window.lanzarAlertaProactivaMadre = lanzarAlertaProactivaMadre;
  window.mostrarAvisoCabeceraMadre = mostrarAvisoCabeceraMadre;
  window.ocultarAvisoCabeceraMadre = ocultarAvisoCabeceraMadre;
  window.reproducirVozProactivaMadre = reproducirVozProactivaMadre;
}

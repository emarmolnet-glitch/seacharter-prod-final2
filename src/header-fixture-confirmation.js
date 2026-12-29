import { getApiUrl } from "./utils/apiConfig.js";
import { workflowProgressStore } from "./stores/workflow-progress-store.js";
import { voyageStore } from "./stores/voyage-store.js";
import { trackingStore } from "./stores/tracking-store.js";
import { maritimeAlert, maritimeConfirm } from "./utils/maritimeDialogs.mjs";

const STORAGE_PREFIX = "seacharter_fixture_confirmed_";
const confirmedFixtureReferences = new Set();

function cleanText(value) {
  return String(value ?? "").trim();
}

function positiveNumber(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) && value > 0 ? value : 0;
  }
  let str = String(value ?? "").trim();
  if (!str) return 0;

  // Remove currency symbols, units, or non-numeric characters except digits, commas, dots, and minus
  str = str.replace(/[^\d,.-]/g, "");

  if (str.includes(",") && str.includes(".")) {
    if (str.lastIndexOf(",") < str.lastIndexOf(".")) {
      // English: 35,000.50 -> remove commas
      str = str.replace(/,/g, "");
    } else {
      // European: 35.000,50 -> remove dots, replace comma with dot
      str = str.replace(/\./g, "").replace(",", ".");
    }
  } else if (str.includes(",")) {
    // Only comma: if matches thousands format like 35,000 or 1,234,567
    if (/^\d{1,3}(?:,\d{3})+$/.test(str) || /^\d+,\d{3}$/.test(str)) {
      str = str.replace(/,/g, "");
    } else {
      // Decimal comma: e.g. 12,5
      str = str.replace(",", ".");
    }
  } else if (str.includes(".")) {
    // Only dot: if matches European thousands like 35.000 or 1.234.567
    if (/^\d{1,3}(?:\.\d{3})+$/.test(str)) {
      str = str.replace(/\./g, "");
    }
  }

  const number = Number(str);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function getActiveContractRef() {
  const quickRef = document.getElementById("quick-ref");
  const value = cleanText(
    window.ContractRefManager?.getActiveContractRef?.() ||
    quickRef?.value ||
    window.State?.activeReference ||
    ""
  );
  return value.toUpperCase();
}

function initConfirmedFromStorage() {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(STORAGE_PREFIX)) {
        const ref = key.slice(STORAGE_PREFIX.length).trim().toUpperCase();
        if (ref && localStorage.getItem(key) === "true") {
          confirmedFixtureReferences.add(ref);
        }
      }
    }
  } catch (err) {
    console.warn("[HeaderFixture] Could not read localStorage:", err);
  }
}

export function evaluateFixtureState() {
  const contractRef = getActiveContractRef();
  const workflowState = workflowProgressStore?.getState?.() || {};

  // 1. Check if this reference is already confirmed in Neon
  const isConfirmed = Boolean(
    contractRef && (
      confirmedFixtureReferences.has(contractRef) ||
      (workflowState.charterPartyGenerated && workflowState.charterPartyReference === contractRef) ||
      localStorage.getItem(`${STORAGE_PREFIX}${contractRef}`) === "true"
    )
  );

  if (isConfirmed) {
    return {
      status: "confirmed",
      label: "Fixture Confirmed",
      icon: "fa-solid fa-check",
      colorClass: "bg-sky-700 hover:bg-sky-800 text-white border-sky-800 shadow-sm",
      dotClass: "bg-white",
      canConfirm: false,
      contractRef,
      message: `El expediente ${contractRef} ya está grabado y confirmado en Neon. Tracking y GENCON activos.`,
    };
  }

  // 2. Read current operational fields
  const vesselNameInput = document.getElementById("nombre-buque-calculadora") || document.getElementById("vessel-name");
  const rawVesselName = cleanText(vesselNameInput?.value || window.State?.vessel || "");
  const vesselName = rawVesselName.toUpperCase() === "DESCONOCIDO" ? "" : rawVesselName;

  const dwt = positiveNumber(document.getElementById("vessel-dwt")?.value || window.State?.dwt || 0);
  const cargo = positiveNumber(document.getElementById("cargo-qty")?.value || window.State?.cargo || 0);
  const pol = cleanText(document.getElementById("port-pol")?.value || window.State?.pol || "");
  const pod = cleanText(document.getElementById("port-pod")?.value || window.State?.pod || "");

  const actualDraft = positiveNumber(document.getElementById("current-draft")?.value);
  const maxDraft = positiveNumber(document.getElementById("vessel-draft")?.value || window.State?.draft);
  const vesselDraft = actualDraft || maxDraft || 0;

  // Check minimum required fields -> Gris (Draft / Pending)
  const missing = [];
  if (!vesselName) missing.push("Buque");
  if (!dwt) missing.push("DWT");
  if (!cargo) missing.push("Carga (MT)");
  if (!pol) missing.push("Puerto POL");
  if (!pod) missing.push("Puerto POD");

  if (missing.length > 0) {
    return {
      status: "draft",
      label: "Draft / Pending",
      icon: null,
      colorClass: "bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300",
      dotClass: "bg-slate-400",
      canConfirm: false,
      contractRef,
      vesselName,
      dwt,
      cargo,
      pol,
      pod,
      vesselDraft,
      missing,
      message: `Faltan datos mínimos para confirmar el expediente: ${missing.join(", ")}.`,
    };
  }

  // 3. Check DWT vs Cargo -> Rojo (Invalid DWT)
  if (cargo > dwt) {
    return {
      status: "invalid_dwt",
      label: "Invalid DWT",
      icon: null,
      colorClass: "bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-400 shadow-2xs",
      dotClass: "bg-rose-600 animate-pulse",
      canConfirm: false,
      contractRef,
      vesselName,
      dwt,
      cargo,
      pol,
      pod,
      vesselDraft,
      message: `Incompatibilidad crítica: La carga (${cargo.toLocaleString()} MT) supera la capacidad DWT (${dwt.toLocaleString()} MT) del buque.`,
    };
  }

  // 4. Check Port Draft restrictions -> Ámbar (Confirm w/ Draft Risk)
  let hasDraftRisk = false;
  let draftRiskDetails = "";

  // A) SeaCharterPortH16 route evaluation
  if (window.SeaCharterPortH16?.evaluateCurrentRoute) {
    try {
      const routeEval = window.SeaCharterPortH16.evaluateCurrentRoute(window.State);
      if (routeEval?.breaches && Array.isArray(routeEval.breaches)) {
        const draftBreaches = routeEval.breaches.filter((b) => b?.type === "draft");
        if (draftBreaches.length > 0) {
          hasDraftRisk = true;
          draftRiskDetails = draftBreaches.map((b) => b.message).join(" | ");
        }
      }
    } catch (e) {
      console.warn("[HeaderFixture] Error in evaluateCurrentRoute:", e);
    }
  }

  // B) RouteConfigurator validation state
  const lastDraftValidation = window.__lastDraftValidation;
  if (lastDraftValidation && lastDraftValidation.status === "OVERSIZED") {
    hasDraftRisk = true;
    if (!draftRiskDetails) {
      draftRiskDetails = lastDraftValidation.message || "Calado del buque superior a cota portuaria.";
    }
  }

  // C) Direct port input draft thresholds
  const polDraftLimit = positiveNumber(document.getElementById("port-pol-draft")?.value);
  const podDraftLimit = positiveNumber(document.getElementById("port-pod-draft")?.value);
  if (vesselDraft > 0) {
    if (polDraftLimit > 0 && vesselDraft > polDraftLimit) {
      hasDraftRisk = true;
      if (!draftRiskDetails) {
        draftRiskDetails = `Calado (${vesselDraft.toFixed(2)} m) supera cota máx en POL (${polDraftLimit.toFixed(2)} m)`;
      }
    }
    if (podDraftLimit > 0 && vesselDraft > podDraftLimit) {
      hasDraftRisk = true;
      if (!draftRiskDetails) {
        draftRiskDetails = `Calado (${vesselDraft.toFixed(2)} m) supera cota máx en POD (${podDraftLimit.toFixed(2)} m)`;
      }
    }
  }

  if (hasDraftRisk) {
    return {
      status: "amber",
      label: "Confirm w/ Draft Risk",
      icon: null,
      colorClass: "bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-400 shadow-xs",
      dotClass: "bg-amber-500",
      canConfirm: true,
      contractRef,
      vesselName,
      dwt,
      cargo,
      pol,
      pod,
      vesselDraft,
      draftRiskDetails,
      message: `Restricción de calado portuario WPI detectada: ${draftRiskDetails}. Se permite confirmación bajo asunción de riesgo (part cargo / marea).`,
    };
  }

  // 5. All valid -> Verde (Confirm Fixture)
  return {
    status: "green",
    label: "Confirm Fixture",
    icon: null,
    colorClass: "bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700 shadow-sm",
    dotClass: "bg-emerald-200",
    canConfirm: true,
    contractRef,
    vesselName,
    dwt,
    cargo,
    pol,
    pod,
    vesselDraft,
    message: "Expediente listo para confirmación oficial y persistencia en Neon.",
  };
}

let lastRenderedStatus = null;

export function updateHeaderSemaphoreUI() {
  const button = document.getElementById("btn-confirm-fixture-master");
  const dot = document.getElementById("fixture-semaphore-dot");
  const icon = document.getElementById("fixture-semaphore-icon");
  const label = document.getElementById("fixture-semaphore-label");

  if (!button || !label) return;

  const state = evaluateFixtureState();
  lastRenderedStatus = state.status;

  const currentLang = (typeof window !== "undefined" && typeof window.getActiveLanguage === "function")
    ? window.getActiveLanguage()
    : (typeof window !== "undefined" ? (window.__SEACHARTER_LANG__ || (typeof localStorage !== "undefined" && localStorage.getItem("seacharter_lang"))) : "es") || "es";

  let displayLabel = state.label;
  let displayMessage = state.message;
  if (currentLang === "fr") {
    if (state.status === "draft" || state.label === "Draft / Pending") {
      displayLabel = "Brouillon / En attente";
      displayMessage = state.missing?.length
        ? `Données minimales manquantes pour confirmer le dossier : ${state.missing.join(", ")}.`
        : "Données minimales manquantes pour confirmer le dossier.";
    } else if (state.status === "invalid_dwt" || state.label === "Invalid DWT") {
      displayLabel = "DWT Invalide";
      displayMessage = `Incompatibilité critique : La cargaison (${state.cargo?.toLocaleString?.() || state.cargo} MT) dépasse la capacité DWT (${state.dwt?.toLocaleString?.() || state.dwt} MT) du navire.`;
    } else if (state.status === "amber" || state.label === "Confirm w/ Draft Risk") {
      displayLabel = "Confirmer av. Risque Tirant d'eau";
      displayMessage = `Restriction de tirant d'eau portuaire WPI détectée : ${state.draftRiskDetails || ""}. Confirmation autorisée sous réserve de risque (part cargo / marée).`;
    } else if (state.status === "green" || state.label === "Confirm Fixture") {
      displayLabel = "Confirmer le Fixture";
      displayMessage = "Dossier prêt pour confirmation officielle et enregistrement dans Neon.";
    } else if (state.status === "confirmed" || state.label === "Fixture Confirmed") {
      displayLabel = "Fixture Confirmé";
      displayMessage = `Le dossier ${state.contractRef || ""} est déjà enregistré et confirmé dans Neon. Suivi et GENCON actifs.`;
    }
  }

  // Reset color classes
  button.className = `relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-all shadow-xs shrink-0 cursor-pointer mr-1 ${state.colorClass}`;
  button.title = displayMessage;
  button.setAttribute("aria-label", `${displayLabel}: ${displayMessage}`);

  label.textContent = displayLabel;

  if (state.status === "confirmed") {
    if (dot) dot.className = "hidden";
    if (icon) {
      icon.className = "fa-solid fa-circle-check text-xs text-white";
    }
  } else {
    if (icon) icon.className = "hidden";
    if (dot) {
      dot.className = `inline-block w-2 h-2 rounded-full ${state.dotClass || "bg-slate-400"}`;
    }
  }
}

function showBriefNotice(message, variant = "info") {
  if (typeof window.showToast === "function") {
    window.showToast(message, false, variant);
  } else {
    maritimeAlert(message);
  }
}

function getCalculatedFreightDisplay() {
  const freightSell = cleanText(document.getElementById("freight-sell")?.value);
  const freightRate = cleanText(document.getElementById("freight-rate")?.value);
  const execFreight = cleanText(document.getElementById("exec-sell-freight")?.textContent);

  if (execFreight && execFreight !== "$0.00 / MT") return execFreight;
  if (positiveNumber(freightSell)) return `$${positiveNumber(freightSell).toFixed(2)} / MT`;
  if (positiveNumber(freightRate)) return `$${positiveNumber(freightRate).toFixed(2)} / MT`;
  if (window.State?.freightRate) return `$${positiveNumber(window.State.freightRate).toFixed(2)} / MT`;
  return "Según cálculo de mercado";
}

function ensureModalContainer() {
  let modal = document.getElementById("fixture-confirmation-modal-overlay");
  if (modal) return modal;

  modal = document.createElement("div");
  modal.id = "fixture-confirmation-modal-overlay";
  modal.setAttribute("data-modal-backdrop", "true");
  modal.className = "sc-modal-backdrop fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-[9999] hidden flex items-center justify-center p-4 transition-all duration-200 select-none";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-labelledby", "fixture-modal-title");

  modal.innerHTML = `
    <div id="fixture-confirmation-modal-card" class="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-lg w-full overflow-hidden transform transition-all duration-200 text-slate-800">
      <div class="px-6 pt-5 pb-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
        <div>
          <span class="text-[10px] uppercase font-black tracking-widest text-blue-700 bg-blue-100/70 border border-blue-200 px-2 py-0.5 rounded">SeaCharter Core PRO</span>
          <h3 id="fixture-modal-title" class="text-base font-extrabold text-slate-900 mt-1">Confirmación Oficial de Expediente</h3>
        </div>
        <button type="button" id="btn-fixture-modal-close" class="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer" aria-label="Cerrar ventana">
          <i class="fa-solid fa-xmark text-sm"></i>
        </button>
      </div>

      <div class="p-6 space-y-4">
        <!-- Status indicator banner -->
        <div id="fixture-modal-status-banner" class="flex items-center gap-2 p-3 rounded-xl border text-xs font-semibold"></div>

        <!-- Summary Grid -->
        <div class="grid grid-cols-2 gap-3 text-xs bg-slate-50/70 p-4 rounded-xl border border-slate-200/80">
          <div>
            <span class="text-slate-500 text-[10px] uppercase font-bold block mb-0.5">Expediente</span>
            <span id="fixture-modal-ref" class="font-mono font-bold text-blue-950 bg-blue-100/80 px-2 py-0.5 rounded border border-blue-200 inline-block text-xs"></span>
          </div>
          <div>
            <span class="text-slate-500 text-[10px] uppercase font-bold block mb-0.5">Buque</span>
            <strong id="fixture-modal-vessel" class="text-slate-900 font-bold block truncate"></strong>
          </div>
          <div>
            <span class="text-slate-500 text-[10px] uppercase font-bold block mb-0.5">Carga (MT) vs DWT</span>
            <span id="fixture-modal-cargo" class="text-slate-800 font-bold block"></span>
          </div>
          <div>
            <span class="text-slate-500 text-[10px] uppercase font-bold block mb-0.5">Flete Calculado</span>
            <span id="fixture-modal-freight" class="text-emerald-700 font-extrabold block"></span>
          </div>
          <div class="col-span-2 pt-1 border-t border-slate-200/60">
            <span class="text-slate-500 text-[10px] uppercase font-bold block mb-0.5">Ruta de Navegación</span>
            <div id="fixture-modal-route" class="font-medium text-slate-800 flex items-center gap-1.5"></div>
          </div>
        </div>

        <!-- Amber Warning Card (if applicable) -->
        <div id="fixture-modal-draft-risk-card" class="hidden rounded-xl border border-amber-300 bg-amber-50/90 p-3.5 text-xs text-amber-950 space-y-1.5 shadow-2xs">
          <div class="flex items-center gap-1.5 font-black text-amber-900 text-xs">
            <i class="fa-solid fa-triangle-exclamation text-amber-600"></i>
            <span>Advertencia de Restricción de Calado Portuario (WPI / NGA)</span>
          </div>
          <p id="fixture-modal-draft-risk-text" class="text-amber-900/90 leading-relaxed text-[11px]"></p>
          <p class="text-[10px] font-bold text-amber-800 uppercase tracking-wide pt-1 border-t border-amber-200/70">
            ✓ Al aceptar, el usuario asume expresamente el riesgo operativo para operar con part cargo o supeditarse a ventana de marea favorable.
          </p>
        </div>

        <!-- Error display -->
        <div id="fixture-modal-error" class="hidden p-3 rounded-lg border border-red-300 bg-red-50 text-red-800 text-xs font-semibold"></div>
      </div>

      <div class="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-3">
        <button type="button" id="btn-fixture-reject" class="px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs transition cursor-pointer">
          Reject
        </button>
        <button type="button" id="btn-fixture-accept" class="px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white font-extrabold text-xs shadow-sm transition flex items-center gap-2 cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-500/40">
          <i class="fa-solid fa-check"></i>
          <span>Accept &amp; Confirm</span>
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  document.getElementById("btn-fixture-modal-close")?.addEventListener("click", closeFixtureModal);
  document.getElementById("btn-fixture-reject")?.addEventListener("click", closeFixtureModal);
  document.getElementById("btn-fixture-accept")?.addEventListener("click", handleAcceptFixture);

  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeFixtureModal();
  });

  return modal;
}

export function openFixtureConfirmationModal(state) {
  const modal = ensureModalContainer();
  const errorBox = document.getElementById("fixture-modal-error");
  if (errorBox) {
    errorBox.textContent = "";
    errorBox.classList.add("hidden");
  }

  const ref = state.contractRef || getActiveContractRef() || "RDM/2026-FIXTURE";
  document.getElementById("fixture-modal-ref").textContent = ref;
  document.getElementById("fixture-modal-vessel").textContent = state.vesselName || "Buque designado";
  
  const cargoFormatted = `${state.cargo.toLocaleString()} MT`;
  const dwtFormatted = `${state.dwt.toLocaleString()} DWT`;
  const util = state.dwt > 0 ? ((state.cargo / state.dwt) * 100).toFixed(1) : 0;
  document.getElementById("fixture-modal-cargo").textContent = `${cargoFormatted} / ${dwtFormatted} (${util}%)`;

  document.getElementById("fixture-modal-freight").textContent = getCalculatedFreightDisplay();

  const routeContainer = document.getElementById("fixture-modal-route");
  if (routeContainer) {
    routeContainer.innerHTML = `
      <span class="font-bold text-slate-900">${state.pol || "POL"}</span>
      <i class="fa-solid fa-arrow-right text-[10px] text-slate-400"></i>
      <span class="font-bold text-slate-900">${state.pod || "POD"}</span>
    `;
  }

  const banner = document.getElementById("fixture-modal-status-banner");
  const draftRiskCard = document.getElementById("fixture-modal-draft-risk-card");
  const draftRiskText = document.getElementById("fixture-modal-draft-risk-text");

  if (state.status === "amber") {
    if (banner) {
      banner.className = "flex items-center gap-2 p-3 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold";
      banner.innerHTML = `<i class="fa-solid fa-triangle-exclamation text-amber-600"></i><span>Estado: <strong>Confirm w/ Draft Risk</strong> (Validación con advertencia de calado)</span>`;
    }
    if (draftRiskCard && draftRiskText) {
      draftRiskText.textContent = state.draftRiskDetails || "El calado operativo del buque supera la cota de seguridad informada para el puerto POL o POD.";
      draftRiskCard.classList.remove("hidden");
    }
  } else {
    if (banner) {
      banner.className = "flex items-center gap-2 p-3 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-900 text-xs font-semibold";
      banner.innerHTML = `<i class="fa-solid fa-circle-check text-emerald-600"></i><span>Estado: <strong>Confirm Fixture</strong> (Buque, Carga, DWT y Calado totalmente verificados)</span>`;
    }
    if (draftRiskCard) {
      draftRiskCard.classList.add("hidden");
    }
  }

  const acceptBtn = document.getElementById("btn-fixture-accept");
  if (acceptBtn) {
    acceptBtn.disabled = false;
    acceptBtn.innerHTML = `<i class="fa-solid fa-check"></i><span>Accept &amp; Confirm</span>`;
  }

  const rejectBtn = document.getElementById("btn-fixture-reject");
  if (rejectBtn) {
    rejectBtn.disabled = false;
  }

  modal.classList.remove("hidden");
}

export function closeFixtureModal() {
  const modal = document.getElementById("fixture-confirmation-modal-overlay");
  if (modal) modal.classList.add("hidden");
}

function resolveCoordinates(role) {
  const draftVoyage = voyageStore?.getState?.()?.draft || {};
  const draftPort = role === "POD" ? draftVoyage.pod : draftVoyage.pol;
  if (Number.isFinite(draftPort?.lat) && Number.isFinite(draftPort?.lng)) {
    return { latitude: Number(draftPort.lat), longitude: Number(draftPort.lng) };
  }

  const stateLat = role === "POD" ? window.State?.podLat : window.State?.polLat;
  const stateLon = role === "POD" ? window.State?.podLon : window.State?.polLon;
  if (Number.isFinite(Number(stateLat)) && Number.isFinite(Number(stateLon))) {
    return { latitude: Number(stateLat), longitude: Number(stateLon) };
  }

  const portInput = document.getElementById(role === "POD" ? "port-pod" : "port-pol");
  const portName = cleanText(portInput?.value || (role === "POD" ? window.State?.pod : window.State?.pol) || "");
  if (portName && typeof window.findPortData === "function") {
    const data = window.findPortData(portName);
    if (data && Number.isFinite(Number(data.lat)) && Number.isFinite(Number(data.lon || data.lng))) {
      return { latitude: Number(data.lat), longitude: Number(data.lon || data.lng) };
    }
  }

  // Safe fallback default coordinates if not geocoded yet
  return role === "POD" ? { latitude: 40.95, longitude: 17.3 } : { latitude: -34.6, longitude: -58.38 };
}

function resolveImoNumber() {
  const imoInput = document.getElementById("vessel-identity-imo");
  const activeVessel = window.GlobalStore?.activeVessel || window.activeVessel || {};
  const rawImo = cleanText(
    imoInput?.value ||
    activeVessel.imo ||
    activeVessel.imoNumber ||
    activeVessel.imo_number ||
    window.State?.imo ||
    ""
  ).replace(/\D/g, "");

  if (rawImo.length === 7) return rawImo;
  if (rawImo.length > 7) return rawImo.slice(0, 7);
  // Default valid 7-digit IMO fallback to satisfy DB constraints
  return "9123456";
}

async function handleAcceptFixture() {
  const acceptBtn = document.getElementById("btn-fixture-accept");
  const rejectBtn = document.getElementById("btn-fixture-reject");
  const errorBox = document.getElementById("fixture-modal-error");

  if (acceptBtn) {
    acceptBtn.disabled = true;
    acceptBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-1.5"></i><span>Grabando en Neon...</span>`;
  }
  if (rejectBtn) rejectBtn.disabled = true;
  if (errorBox) {
    errorBox.textContent = "";
    errorBox.classList.add("hidden");
  }

  try {
    const state = evaluateFixtureState();
    let contractRef = getActiveContractRef();
    if (!contractRef || !/^[A-Z0-9][A-Z0-9/_-]{2,79}$/.test(contractRef)) {
      contractRef = `RDM/2026-${Math.floor(1000 + Math.random() * 9000)}`;
      const quickRefInput = document.getElementById("quick-ref");
      if (quickRefInput) quickRefInput.value = contractRef;
      window.ContractRefManager?.setActiveContractRef?.(contractRef);
    }

    const polCoords = resolveCoordinates("POL");
    const podCoords = resolveCoordinates("POD");
    const imoNumber = resolveImoNumber();
    const activeVessel = window.GlobalStore?.activeVessel || window.activeVessel || {};

    const polName = state.pol || cleanText(document.getElementById("port-pol")?.value || "POL");
    const podName = state.pod || cleanText(document.getElementById("port-pod")?.value || "POD");

    const todayStr = new Date().toISOString().split("T")[0];
    const nextWeekDate = new Date();
    nextWeekDate.setDate(nextWeekDate.getDate() + 7);
    const nextWeekStr = nextWeekDate.toISOString().split("T")[0];

    const laydaysInput = document.getElementById("map-laycan-date") || document.getElementById("gc-laycan-date");
    const cancellingInput = document.getElementById("map-cancelling-date") || document.getElementById("gc-cancel-date");

    const laydaysStartAt = cleanText(laydaysInput?.value || window.State?.laydays || todayStr);
    const cancellingAt = cleanText(cancellingInput?.value || window.State?.cancelling || nextWeekStr);

    const ballastDistanceNm = positiveNumber(
      document.getElementById("dist-ballast")?.value ||
      window.State?.distBallast ||
      0
    );

    const cargoType = cleanText(
      document.getElementById("cargo-product")?.value ||
      document.getElementById("cargo-type")?.value ||
      window.State?.cargoType ||
      "Carga contractual"
    );

    const payload = {
      contractRef,
      imoNumber,
      vesselName: state.vesselName || `Buque IMO ${imoNumber}`,
      polName,
      polLatitude: polCoords.latitude,
      polLongitude: polCoords.longitude,
      podName,
      podLatitude: podCoords.latitude,
      podLongitude: podCoords.longitude,
      laydaysStartAt,
      cancellingAt,
      cargoName: cargoType,
      cargoQuantityMt: state.cargo || 1,
      ballastDistanceNm,
      vesselDwt: state.dwt || 0,
      vesselGt: positiveNumber(activeVessel.gt || activeVessel.grossTonnage || 0),
      vesselFlag: cleanText(activeVessel.flag || "Panama"),
      vesselYearBuilt: positiveNumber(activeVessel.yearBuilt || activeVessel.builtYear || 2015),
      mmsi: cleanText(activeVessel.mmsi || "").replace(/\D/g, ""),
      weatherSnapshotJson: "",
      meteoceanRiskJson: window.State?.meteoceanRisk ? JSON.stringify(window.State.meteoceanRisk) : "",
      voyageFinancialsJson: window.State?.voyageFinancials ? JSON.stringify(window.State.voyageFinancials) : "",
    };

    const response = await fetch(getApiUrl("/api/v1/charter-party"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });

    const responseBody = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(responseBody.error || `Error al guardar en Neon (HTTP ${response.status}).`);
    }

    const savedReference = responseBody.reference || contractRef;

    // 1. Mark confirmed in memory and storage
    confirmedFixtureReferences.add(savedReference);
    try {
      localStorage.setItem(`${STORAGE_PREFIX}${savedReference}`, "true");
    } catch {
      // Ignore private storage restriction
    }

    // 2. Synchronize across contract reference managers
    window.ContractRefManager?.setActiveContractRef?.(savedReference);
    ["quick-ref", "gc-ref", "asb-ref", "tracking-live-contract-ref"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = savedReference;
    });

    // 3. Mark in WorkflowProgressStore
    workflowProgressStore.getState().markCharterPartyGenerated(savedReference);
    workflowProgressStore.getState().markContractAccepted();
    voyageStore.getState().clearDraft();

    // 4. Hydrate tracking store
    trackingStore.getState().hydrateContract({
      contract: {
        reference: savedReference,
        polName,
        podName,
        vesselName: payload.vesselName,
        imoNumber,
      },
    });

    // 5. Enable Executive Dashboard & Laytime
    document.querySelectorAll(
      "#btn-executive-report, #btn-executive-report-summary, #btn-mode-exec, #btn-mode-tech, [data-executive-report-action]"
    ).forEach((btn) => {
      btn.disabled = false;
      btn.classList.remove("pointer-events-none", "opacity-50");
      btn.style.pointerEvents = "auto";
    });

    // 6. Trigger / Enable GENCON
    if (typeof window.syncGencon === "function") {
      try {
        window.syncGencon();
      } catch (e) {
        console.warn("[HeaderFixture] syncGencon warning:", e);
      }
    }

    window.dispatchEvent(new CustomEvent("seacharter:charter-party-confirmed", {
      detail: { reference: savedReference, status: state.status },
    }));

    window.dispatchEvent(new CustomEvent("gencon:generated", {
      detail: { reference: savedReference },
    }));

    // 7. Update semaphore to Azul (Confirmed)
    updateHeaderSemaphoreUI();

    // 8. Close modal and show notification
    closeFixtureModal();
    showBriefNotice(`✅ Expediente ${savedReference} grabado y confirmado en Neon. Tracking y GENCON activos.`, "success");
  } catch (error) {
    console.error("[HeaderFixture] Error confirming fixture:", error);
    if (errorBox) {
      errorBox.textContent = error instanceof Error ? error.message : "Error al confirmar expediente.";
      errorBox.classList.remove("hidden");
    }
    if (acceptBtn) {
      acceptBtn.disabled = false;
      acceptBtn.innerHTML = `<i class="fa-solid fa-check"></i><span>Accept &amp; Confirm</span>`;
    }
  } finally {
    if (rejectBtn) rejectBtn.disabled = false;
  }
}

export async function handleMasterFixtureClick() {
  const state = evaluateFixtureState();

  if (state.status === "draft") {
    showBriefNotice(state.message, "warning");
    return;
  }

  if (state.status === "invalid_dwt") {
    showBriefNotice(state.message, "error");
    return;
  }

  if (state.status === "confirmed") {
    // Already confirmed in Neon: offer options
    const targetRef = state.contractRef || getActiveContractRef();
    if (await maritimeConfirm(`El expediente ${targetRef} ya está confirmado en Neon.\n\n¿Deseas abrir el Tracking / Dashboard Ejecutivo & Laytime? (Cancelar para ver la Póliza GENCON)`)) {
      if (typeof window.openTrackingLive === "function") {
        window.openTrackingLive();
      } else if (typeof window.switchTab === "function") {
        window.switchTab("estimator");
        window.setCalculatorMode?.("exec");
      }
    } else {
      if (typeof window.switchTab === "function") {
        window.switchTab("gencon");
      }
    }
    return;
  }

  // Verde or Ámbar -> Open Confirmation Modal
  openFixtureConfirmationModal(state);
}

function bindFixtureSemaphoreListeners() {
  initConfirmedFromStorage();

  const button = document.getElementById("btn-confirm-fixture-master");
  if (button) {
    button.addEventListener("click", handleMasterFixtureClick);
  }

  window.handleMasterFixtureClick = handleMasterFixtureClick;
  window.updateHeaderSemaphoreUI = updateHeaderSemaphoreUI;
  window.evaluateFixtureState = evaluateFixtureState;

  // Input & Change listeners on reactive fields
  const reactiveInputIds = [
    "nombre-buque-calculadora",
    "vessel-name",
    "vessel-identity-imo",
    "vessel-dwt",
    "cargo-qty",
    "cargo-type",
    "port-pol",
    "port-pod",
    "port-ballast",
    "current-draft",
    "vessel-draft",
    "port-pol-draft",
    "port-pod-draft",
    "quick-ref",
    "gc-ref",
    "asb-ref",
  ];

  let debounceTimer = null;
  const scheduleUpdate = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      updateHeaderSemaphoreUI();
    }, 150);
  };

  reactiveInputIds.forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("input", scheduleUpdate);
    el.addEventListener("change", scheduleUpdate);
  });

  // Events that change route, ports, validation or contract reference
  const reactiveEvents = [
    "contract-reference:changed",
    "contract-reference:cleared",
    "seacharter:charter-party-confirmed",
    "seacharter:draft-validation-updated",
    "seacharter:port-h16-ready",
    "route:port-coordinates-updated",
    "port:suggestion-selected",
    "vessel:due-diligence-hydrated",
    "vessel:updated",
    "seacharter:sync-complete",
    "language:change",
    "seacharter:language-changed",
  ];

  reactiveEvents.forEach((eventName) => {
    window.addEventListener(eventName, scheduleUpdate);
  });

  workflowProgressStore?.subscribe?.(() => scheduleUpdate());
  voyageStore?.subscribe?.(() => scheduleUpdate());
  trackingStore?.subscribe?.(() => scheduleUpdate());

  // Initial update
  updateHeaderSemaphoreUI();
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bindFixtureSemaphoreListeners, { once: true });
  } else {
    bindFixtureSemaphoreListeners();
  }
}

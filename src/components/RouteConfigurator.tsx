import React, { useCallback, useEffect, useRef, useState } from "react";
import { getApiUrl } from "../utils/apiConfig.js";
import { voyageStore } from "../stores/voyage-store.js";
import { workflowProgressStore } from "../stores/workflow-progress-store.js";

function trRoute(text: string): string {
  if (typeof window !== 'undefined' && typeof (window as any).tr === 'function') {
    return (window as any).tr(text);
  }
  return text;
}

export interface DraftValidationResponse {
  portUuid?: string;
  portUnlocode?: string;
  portName: string;
  portDepthCode: string;
  safeDepthMeters: number;
  vesselDraft: number;
  actualDraft: number | null;
  maxDraft: number | null;
  draftBasis: "ACTUAL" | "MAXIMUM";
  status: "CLEARED" | "OVERSIZED" | "DRAFT_REQUIRED" | "RISK_ACCEPTED";
  message: string;
  depthSource: "WPI" | "MANUAL" | "UNKNOWN";
  requiresManualDraft: boolean;
  riskAccepted: boolean;
  providerDraftMeters?: number | null;
  manualPortDraftMeters?: number | null;
  source?: "WPI";
}

type PortRole = "POL" | "POD";

interface RouteSelection {
  role: PortRole;
  portName: string;
  portIndexNo?: number;
  portUuid?: string;
  portUnlocode?: string;
  portDraftMeters?: number;
  terminal?: string;
  vesselDraft: number;
  actualDraft: number;
  maxDraft: number;
}

interface RouteConfiguratorProps {
  onConfirm?: (validation: DraftValidationResponse) => void;
}

interface ApiErrorResponse {
  error?: string;
  reference?: string;
}

interface CalculatorState {
  pol?: string;
  pod?: string;
  draft?: number;
  laydays?: string;
  laycanDate?: string;
  cancelling?: string;
  cancellingDate?: string;
  polCoordinates?: unknown;
  podCoordinates?: unknown;
  cargoQuantity?: number;
  cargoQty?: number;
  cargo?: number;
  cargoType?: string;
  cargoProduct?: string;
  distBallast?: number;
  meteoceanRisk?: unknown;
  voyageFinancials?: unknown;
}

type UnknownRecord = Record<string, unknown>;

interface ContractReferenceManager {
  getActiveContractRef?: () => string;
  setActiveContractRef?: (reference: string) => string;
}

interface CharterPartyPayload {
  contractRef: string;
  imoNumber: string;
  vesselName: string;
  polName: string;
  polLatitude?: number;
  polLongitude?: number;
  podName: string;
  podLatitude?: number;
  podLongitude?: number;
  laydaysStartAt: string;
  cancellingAt: string;
  cargoName: string;
  cargoQuantityMt: number;
  ballastDistanceNm: number;
  vesselDwt: number;
  vesselGt: number;
  vesselFlag: string;
  vesselYearBuilt: number;
  mmsi: string;
  weatherSnapshotJson: string;
  meteoceanRiskJson: string;
  voyageFinancialsJson: string;
}

interface SeaCharterStore {
  getState?: () => CalculatorState;
  subscribe?: {
    (listener: (state: CalculatorState) => void): (() => void) | void;
    <Slice>(
      selector: (state: CalculatorState) => Slice,
      listener: (slice: Slice, previousSlice: Slice) => void,
      equalityFn?: (left: Slice, right: Slice) => boolean,
    ): (() => void) | void;
  };
}

interface CalculatorWindow extends Window {
  SeaCharterStore?: SeaCharterStore;
  ContractRefManager?: ContractReferenceManager;
  GlobalStore?: UnknownRecord;
  activeVessel?: UnknownRecord;
  objetoCalculadoraPrincipal?: UnknownRecord;
  coreProMatchingRouteContext?: UnknownRecord;
  readValidatedCargoOperationState?: () => UnknownRecord;
  resetTotalEstimation?: (options?: { silent?: boolean }) => void;
}

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : {};
}

function readTextValue(...ids: string[]) {
  for (const id of ids) {
    const element = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
    const value = String(element?.value || "").trim();
    if (value) return value;
  }
  return "";
}

function firstText(...values: unknown[]) {
  return values.map((value) => String(value ?? "").trim()).find(Boolean) || "";
}

function readCoordinates(value: unknown) {
  const coordinates = asRecord(value);
  const latitude = Number(coordinates.lat ?? coordinates.latitude ?? coordinates.Latitude);
  const longitude = Number(coordinates.lon ?? coordinates.lng ?? coordinates.longitude ?? coordinates.Longitude);
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    ? { latitude, longitude }
    : {};
}

function readCharterPartyPayload(validation: DraftValidationResponse): CharterPartyPayload {
  const calculatorWindow = window as CalculatorWindow;
  const calculatorState = calculatorWindow.SeaCharterStore?.getState?.() || {};
  const draftVoyage = voyageStore.getState().draft;
  const globalStore = asRecord(calculatorWindow.GlobalStore);
  const activeVessel = asRecord(
    draftVoyage.vessel
      || globalStore.calculatorVessel
      || globalStore.activeVessel
      || calculatorWindow.activeVessel
      || calculatorWindow.objetoCalculadoraPrincipal,
  );
  const cargoState = asRecord(calculatorWindow.readValidatedCargoOperationState?.());
  const routeContext = asRecord(calculatorWindow.coreProMatchingRouteContext);
  const polCoordinates = readCoordinates(
    draftVoyage.pol || calculatorState.polCoordinates || globalStore.polCoordinates || routeContext.polCoordinates,
  );
  const podCoordinates = readCoordinates(
    draftVoyage.pod || calculatorState.podCoordinates || globalStore.podCoordinates || routeContext.podCoordinates,
  );
  const imoNumber = firstText(
    readTextValue("vessel-identity-imo"),
    activeVessel.imo,
    activeVessel.IMO,
    activeVessel.imoNumber,
    activeVessel.imo_number,
  ).replace(/\D/g, "");
  const vesselName = firstText(
    activeVessel.vesselName,
    activeVessel.vessel_name,
    activeVessel.ShipName,
    activeVessel.name,
    imoNumber ? `Buque IMO ${imoNumber}` : "",
  );
  const cargoQuantityMt = Number(
    readTextValue("cargo-qty")
      || cargoState.cargoQuantity
      || calculatorState.cargoQuantity
      || calculatorState.cargoQty
      || calculatorState.cargo
      || 0,
  );
  const ballastDistanceNm = Number(draftVoyage.ballastDistanceNm ?? calculatorState.distBallast ?? 0);

  return {
    contractRef: firstText(
      calculatorWindow.ContractRefManager?.getActiveContractRef?.(),
      readTextValue("quick-ref", "gc-ref", "asb-ref"),
    ).toUpperCase(),
    imoNumber,
    vesselName,
    polName: firstText(draftVoyage.pol?.name, readTextValue("port-pol"), calculatorState.pol),
    polLatitude: polCoordinates.latitude,
    polLongitude: polCoordinates.longitude,
    podName: firstText(draftVoyage.pod?.name, readTextValue("port-pod"), calculatorState.pod),
    podLatitude: podCoordinates.latitude,
    podLongitude: podCoordinates.longitude,
    laydaysStartAt: firstText(
      draftVoyage.laycan?.laydays,
      calculatorState.laydays,
      calculatorState.laycanDate,
      readTextValue("map-laycan-date", "gc-laycan-date", "asb-laycan-date"),
    ),
    cancellingAt: firstText(
      draftVoyage.laycan?.cancelling,
      calculatorState.cancelling,
      calculatorState.cancellingDate,
      readTextValue("map-cancelling-date", "gc-cancel-date", "asb-cancel-date"),
    ),
    cargoName: firstText(
      draftVoyage.cargo?.description,
      cargoState.cargoProduct,
      cargoState.cargoType,
      calculatorState.cargoProduct,
      calculatorState.cargoType,
      readTextValue("cargo-product", "cargo-type"),
      "Carga contractual",
    ),
    cargoQuantityMt: draftVoyage.cargo?.quantityMt || (Number.isFinite(cargoQuantityMt) && cargoQuantityMt > 0 ? cargoQuantityMt : 0),
    ballastDistanceNm: Number.isFinite(ballastDistanceNm) && ballastDistanceNm > 0 ? ballastDistanceNm : 0,
    vesselDwt: Number(activeVessel.dwt) || 0,
    vesselGt: Number(activeVessel.gt ?? activeVessel.grossTonnage ?? activeVessel.gross_tonnage) || 0,
    vesselFlag: firstText(activeVessel.flag),
    vesselYearBuilt: Number(activeVessel.yearBuilt ?? activeVessel.year_built ?? activeVessel.builtYear ?? activeVessel.built_year) || 0,
    mmsi: firstText(activeVessel.mmsi).replace(/\D/g, ""),
    weatherSnapshotJson: draftVoyage.weather ? JSON.stringify(draftVoyage.weather) : "",
    meteoceanRiskJson: Object.keys(asRecord(calculatorState.meteoceanRisk)).length > 0
      ? JSON.stringify(calculatorState.meteoceanRisk)
      : "",
    voyageFinancialsJson: Object.keys(asRecord(calculatorState.voyageFinancials)).length > 0
      ? JSON.stringify(calculatorState.voyageFinancials)
      : "",
  };
}

function readPortInput(role: PortRole) {
  return document.getElementById(role === "POD" ? "port-pod" : "port-pol") as HTMLInputElement | null;
}

function readPortIndex(input: HTMLInputElement | null) {
  const portIndexNo = Number(input?.dataset.selectedPortIndexNo);
  return Number.isInteger(portIndexNo) && portIndexNo > 0 ? portIndexNo : undefined;
}

function cleanPortName(raw: string): string {
  if (!raw) return "";
  return raw.replace(/\s*\([A-Z]{2}\)/i, "").trim();
}

function readPortMetadata(input: HTMLInputElement | null, portNameOverride?: string) {
  const portName = String(portNameOverride || input?.value || "").trim();
  const cleaned = cleanPortName(portName);
  const inputDraft = Number(input?.dataset.selectedPortDraft);
  const inputUuid = input?.dataset.selectedPortUuid;
  const inputUnlocode = input?.dataset.selectedPortUnlocode;

  // 1. Consulta límites registrados en lookupPortLimits o FALLBACK_PORT_LIMITS
  const limits = typeof window !== "undefined" && typeof (window as any).lookupPortLimits === "function"
    ? (window as any).lookupPortLimits(portName) || (window as any).lookupPortLimits(cleaned)
    : null;

  // 2. Fallback directo de puertos comerciales clave (Aveiro PTAVE: 9.5m)
  const upper = portName.toUpperCase();
  let fallbackDraft: number | undefined = limits?.maxDraft;
  let unlocode: string | undefined = limits?.unlocode || inputUnlocode;
  let terminal: string | undefined = limits?.terminal;

  if (!fallbackDraft) {
    if (upper.includes("AVEIRO")) {
      fallbackDraft = 9.5;
      unlocode = "PTAVE";
      terminal = "Terminal Norte (Graneles / Carga General) · Calado máx. 9.5m sujeto a marea";
    } else if (upper.includes("BEJAIA") || upper.includes("BJA")) {
      fallbackDraft = 11.5;
      unlocode = "DZBJA";
      terminal = "Muelles comerciales (Graneles y Carga General)";
    } else if (upper.includes("ORAN")) {
      fallbackDraft = 11.0;
      unlocode = "DZORN";
      terminal = "Terminal Comercial y Muelle de Graneles";
    } else if (upper.includes("BARCELONA")) {
      fallbackDraft = 14.5;
      unlocode = "ESBCN";
      terminal = "Muelle Adosado / Terminal de Sólidos";
    } else if (upper.includes("MOSTAGANEM")) {
      fallbackDraft = 8.8;
      unlocode = "DZMOS";
      terminal = "Muelles Interiores (Límite calado 8.8m)";
    } else if (upper.includes("ALGIERS") || upper.includes("ARGEL")) {
      fallbackDraft = 10.5;
      unlocode = "DZALG";
      terminal = "Terminal Comercial El Djedid";
    }
  }

  // 3. Fallback de PORT_DB o findPortData
  let dbDraft: number | undefined;
  if (typeof window !== "undefined") {
    const portDbData = (window as any).findPortData?.(portName) ||
      (window as any).findPortData?.(cleaned) ||
      (window as any).PORT_DB?.[portName] ||
      (window as any).PORT_DB?.[cleaned];
    if (portDbData) {
      dbDraft = Number(portDbData.maxOperationalDraftMeters || portDbData.effectiveDraftM || portDbData.draft || portDbData.cargoDepth);
      if (!unlocode && portDbData.unlocode) unlocode = portDbData.unlocode;
    }
  }

  const finalDraft = Number.isFinite(inputDraft) && inputDraft > 0
    ? inputDraft
    : Number.isFinite(fallbackDraft) && (fallbackDraft as number) > 0
    ? fallbackDraft
    : Number.isFinite(dbDraft) && (dbDraft as number) > 0
    ? dbDraft
    : undefined;

  return {
    portUuid: String(inputUuid || limits?.uuid || "").trim() || undefined,
    portUnlocode: String(unlocode || "").trim().toUpperCase() || undefined,
    portDraftMeters: finalDraft,
    terminal,
  };
}

function readRouteSelection(role: PortRole): RouteSelection {
  const calculatorWindow = window as CalculatorWindow;
  const calculatorState = calculatorWindow.SeaCharterStore?.getState?.() || (calculatorWindow as any).State || {};
  const portInput = readPortInput(role);
  const actualDraftInput = document.getElementById("current-draft") as HTMLInputElement | null;
  const maxDraftInput = document.getElementById("vessel-draft") as HTMLInputElement | null;
  const cargoQtyInput = document.getElementById("cargo-qty") as HTMLInputElement | null;
  const statePortName = role === "POD"
    ? (calculatorState.pod || (calculatorWindow as any).State?.pod)
    : (calculatorState.pol || (calculatorWindow as any).State?.pol);
  const actualDraft = Number(actualDraftInput?.value);
  const maxDraft = Number(maxDraftInput?.value);
  const stateDraft = Number(calculatorState.draft || (calculatorWindow as any).State?.draft);
  const cargoQty = Number(cargoQtyInput?.value || calculatorState.cargoQuantity || calculatorState.cargoQty || (calculatorWindow as any).State?.cargo || 0);
  const vesselDwt = Number(
    (document.getElementById("vessel-dwt") as HTMLInputElement)?.value ||
    (document.getElementById("vessel-identity-dwt") as HTMLInputElement)?.value ||
    calculatorState.dwt ||
    (calculatorWindow as any).State?.dwt ||
    0
  );

  const dwtDraftFallback = vesselDwt > 0 ? (vesselDwt <= 6000 ? 6.2 : vesselDwt <= 15000 ? 7.8 : vesselDwt <= 35000 ? 9.8 : 11.5) : 0;
  const cargoDraftFallback = cargoQty > 0 ? (cargoQty <= 6000 ? 6.5 : cargoQty <= 15000 ? 8.2 : 10.5) : 0;
  const fallbackDraft = dwtDraftFallback || cargoDraftFallback || 7.5;

  const normalizedActualDraft = Number.isFinite(actualDraft) && actualDraft > 0 ? actualDraft : 0;
  const normalizedMaxDraft = Number.isFinite(maxDraft) && maxDraft > 0
    ? maxDraft
    : (Number.isFinite(stateDraft) && stateDraft > 0 ? stateDraft : fallbackDraft);

  const portName = String(portInput?.value || statePortName || "").trim();

  return {
    role,
    portName,
    portIndexNo: readPortIndex(portInput),
    ...readPortMetadata(portInput, portName),
    vesselDraft: normalizedActualDraft || normalizedMaxDraft,
    actualDraft: normalizedActualDraft,
    maxDraft: normalizedMaxDraft,
  };
}

function readInitialSelection() {
  const podSelection = readRouteSelection("POD");
  return podSelection.portName ? podSelection : readRouteSelection("POL");
}

function selectRouteState(state: CalculatorState) {
  return { pol: state.pol, pod: state.pod, draft: state.draft };
}

function routeStateEqual(left: CalculatorState, right: CalculatorState) {
  return left.pol === right.pol && left.pod === right.pod && left.draft === right.draft;
}

function routeSelectionEqual(left: RouteSelection, right: RouteSelection) {
  return left.role === right.role
    && left.portName === right.portName
    && left.portIndexNo === right.portIndexNo
    && left.portUuid === right.portUuid
    && left.portUnlocode === right.portUnlocode
    && left.portDraftMeters === right.portDraftMeters
    && left.terminal === right.terminal
    && left.vesselDraft === right.vesselDraft
    && left.actualDraft === right.actualDraft
    && left.maxDraft === right.maxDraft;
}

export default function RouteConfigurator({ onConfirm }: RouteConfiguratorProps) {
  const [selection, setSelection] = useState<RouteSelection>(readInitialSelection);
  const [validation, setValidation] = useState<DraftValidationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [manualPortDraft, setManualPortDraft] = useState("");
  const activeRoleRef = useRef<PortRole>(selection.role);
  const hasValidatedRef = useRef(false);
  const requestControllerRef = useRef<AbortController | null>(null);

  const syncSelection = useCallback((role = activeRoleRef.current) => {
    activeRoleRef.current = role;
    setSelection((currentSelection: RouteSelection) => {
      const nextSelection = readRouteSelection(role);
      return routeSelectionEqual(currentSelection, nextSelection) ? currentSelection : nextSelection;
    });
  }, []);

  useEffect(() => {
    const calculatorWindow = window as CalculatorWindow;
    const disposers: Array<() => void> = [];

    (["POL", "POD"] as PortRole[]).forEach((role) => {
      const input = readPortInput(role);
      if (!input) return;

      const handlePortActivity = () => syncSelection(role);
      input.addEventListener("focus", handlePortActivity);
      input.addEventListener("input", handlePortActivity);
      input.addEventListener("change", handlePortActivity);
      disposers.push(() => {
        input.removeEventListener("focus", handlePortActivity);
        input.removeEventListener("input", handlePortActivity);
        input.removeEventListener("change", handlePortActivity);
      });
    });

    const draftInputs = [
      document.getElementById("current-draft"),
      document.getElementById("vessel-draft"),
    ].filter((input): input is HTMLElement => Boolean(input));
    const handleDraftChange = () => syncSelection();
    draftInputs.forEach((input) => {
      input.addEventListener("input", handleDraftChange);
      input.addEventListener("change", handleDraftChange);
    });
    disposers.push(() => {
      draftInputs.forEach((input) => {
        input.removeEventListener("input", handleDraftChange);
        input.removeEventListener("change", handleDraftChange);
      });
    });

    const handleRouteEvent = (event: Event) => {
      const detail = (event as CustomEvent<{ role?: PortRole }>).detail;
      syncSelection(detail?.role === "POD" ? "POD" : detail?.role === "POL" ? "POL" : activeRoleRef.current);
    };
    window.addEventListener("route:port-coordinates-updated", handleRouteEvent);
    window.addEventListener("port:suggestion-selected", handleRouteEvent);
    disposers.push(() => {
      window.removeEventListener("route:port-coordinates-updated", handleRouteEvent);
      window.removeEventListener("port:suggestion-selected", handleRouteEvent);
    });

    const unsubscribe = calculatorWindow.SeaCharterStore?.subscribe?.(
      selectRouteState,
      () => syncSelection(),
      routeStateEqual,
    );
    if (typeof unsubscribe === "function") disposers.push(unsubscribe);

    return () => {
      requestControllerRef.current?.abort();
      disposers.forEach((dispose) => dispose());
    };
  }, [syncSelection]);

  const lastValidatedPortRef = useRef<string>("");
  const validateActivePort = useCallback(async (options: { acceptUnknownDraft?: boolean; manualDraft?: number | null } = {}) => {
    // 1. Lectura forzada y fresca de la selección actual desde DOM y Estado
    const activeRole = activeRoleRef.current || "POD";
    const freshSelection = readRouteSelection(activeRole);
    setSelection(freshSelection);

    if (!freshSelection.portName) {
      const msg = `Selecciona un puerto ${activeRole} antes de validar.`;
      setError(msg);
      if (typeof window !== "undefined" && typeof (window as any).showToast === "function") {
        (window as any).showToast(`⚠️ ${msg}`, false, "warning");
      }
      return;
    }

    // 2. Feedback visual inmediato en el botón (Validando... con spinner)
    hasValidatedRef.current = true;
    lastValidatedPortRef.current = freshSelection.portName;
    setIsLoading(true);
    setError(null);
    setValidation(null);

    // Pausa breve para que el operador aprecie la transición visual de cálculo
    await new Promise((resolve) => setTimeout(resolve, 380));

    // 3. Resolución de límites de calado del puerto y del buque
    const manualDraft = Number(options.manualDraft);
    const hasManualDraft = Number.isFinite(manualDraft) && manualDraft > 0;
    const wpiDraft = Number(freshSelection.portDraftMeters) || 0;
    const safeDepthMeters = hasManualDraft ? manualDraft : wpiDraft;
    const vesselDraft = freshSelection.vesselDraft > 0 ? freshSelection.vesselDraft : 7.5;
    const draftBasis = freshSelection.actualDraft > 0 ? "ACTUAL" : "MAXIMUM";
    const depthSource = hasManualDraft ? "MANUAL" : wpiDraft > 0 ? "WPI" : "UNKNOWN";

    let status: DraftValidationResponse["status"] = "DRAFT_REQUIRED";
    let message = "WPI no informa calado operativo para este puerto. Introduce un valor manual o confirma con terminal.";

    if (safeDepthMeters > 0) {
      if (vesselDraft <= safeDepthMeters) {
        status = "CLEARED";
        const ukc = safeDepthMeters - vesselDraft;
        message = `Apto para atraque con margen bajo quilla (UKC): +${ukc.toFixed(2)} m (Calado buque: ${vesselDraft.toFixed(2)} m vs. Límite puerto: ${safeDepthMeters.toFixed(2)} m${freshSelection.terminal ? ` · ${freshSelection.terminal}` : ""}).`;
      } else {
        status = "OVERSIZED";
        const excess = vesselDraft - safeDepthMeters;
        const cargoQty = Number((document.getElementById("cargo-qty") as HTMLInputElement)?.value || 5000);
        const cargoReductionEst = Math.round(excess * (cargoQty / Math.max(1, vesselDraft)) * 0.85);
        message = `Alerta de restricción de calado: exceso de ${excess.toFixed(2)} m (Calado buque: ${vesselDraft.toFixed(2)} m vs. Límite puerto: ${safeDepthMeters.toFixed(2)} m). Requiere reducción estimada de ~${cargoReductionEst.toLocaleString()} MT o esperar pleamar.`;
      }
    } else if (options.acceptUnknownDraft === true) {
      status = "RISK_ACCEPTED";
      message = "Calado no disponible en WPI. Riesgo aceptado manualmente para continuar.";
    }

    const validationResult: DraftValidationResponse = {
      portUuid: freshSelection.portUuid,
      portUnlocode: freshSelection.portUnlocode,
      portName: freshSelection.portName,
      portDepthCode: "",
      safeDepthMeters,
      vesselDraft,
      actualDraft: freshSelection.actualDraft || null,
      maxDraft: freshSelection.maxDraft || null,
      draftBasis,
      status,
      message,
      depthSource,
      requiresManualDraft: status === "DRAFT_REQUIRED",
      riskAccepted: status === "RISK_ACCEPTED",
      providerDraftMeters: wpiDraft || null,
      manualPortDraftMeters: hasManualDraft ? manualDraft : null,
      source: "WPI",
    };
    setValidation(validationResult);
    if (typeof window !== "undefined") {
      (window as unknown as { __lastDraftValidation?: DraftValidationResponse }).__lastDraftValidation = validationResult;
      window.dispatchEvent(new CustomEvent("seacharter:draft-validation-updated", { detail: validationResult }));

      // Feedback visual con showToast
      const toastFn = (window as any).showToast;
      if (typeof toastFn === "function") {
        if (status === "CLEARED") {
          const ukc = (safeDepthMeters - vesselDraft).toFixed(2);
          toastFn(`✅ Calado validado en ${freshSelection.portName}: Apto (+${ukc} m margen bajo quilla)`, false, "success");
        } else if (status === "OVERSIZED") {
          const exc = (vesselDraft - safeDepthMeters).toFixed(2);
          toastFn(`⚠️ Restricción de calado en ${freshSelection.portName}: Exceso de ${exc} m (Máx: ${safeDepthMeters.toFixed(2)} m)`, false, "warning");
        } else {
          toastFn(`ℹ️ Calado en ${freshSelection.portName} pendiente de confirmación manual`, false, "info");
        }
      }
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    // Solo limpiar validación si el puerto activo ha cambiado a otro puerto distinto
    if (lastValidatedPortRef.current && lastValidatedPortRef.current !== selection.portName) {
      setValidation(null);
      setError(null);
      setSuccessMessage(null);
      setManualPortDraft("");
      if (typeof window !== "undefined") {
        (window as unknown as { __lastDraftValidation?: DraftValidationResponse | null }).__lastDraftValidation = null;
        window.dispatchEvent(new CustomEvent("seacharter:draft-validation-updated", { detail: null }));
      }
    }
  }, [selection.portName, selection.role]);

  const confirmCharterParty = async () => {
    if (!validation || !["CLEARED", "RISK_ACCEPTED"].includes(validation.status)) return;

    setIsSaving(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const payload = readCharterPartyPayload(validation);
      const sanitizedPayload: CharterPartyPayload = {
        contractRef: payload.contractRef,
        imoNumber: payload.imoNumber,
        vesselName: payload.vesselName,
        polName: payload.polName,
        polLatitude: payload.polLatitude,
        polLongitude: payload.polLongitude,
        podName: payload.podName,
        podLatitude: payload.podLatitude,
        podLongitude: payload.podLongitude,
        laydaysStartAt: payload.laydaysStartAt,
        cancellingAt: payload.cancellingAt,
        cargoName: payload.cargoName,
        cargoQuantityMt: payload.cargoQuantityMt,
        ballastDistanceNm: payload.ballastDistanceNm,
        vesselDwt: payload.vesselDwt,
        vesselGt: payload.vesselGt,
        vesselFlag: payload.vesselFlag,
        vesselYearBuilt: payload.vesselYearBuilt,
        mmsi: payload.mmsi,
        weatherSnapshotJson: payload.weatherSnapshotJson,
        meteoceanRiskJson: payload.meteoceanRiskJson,
        voyageFinancialsJson: payload.voyageFinancialsJson,
      };
      const missingFields = [
        ["referencia contractual", payload.contractRef],
        ["IMO del buque", payload.imoNumber],
        ["POL", payload.polName],
        ["POD", payload.podName],
        ["fecha de Laydays", payload.laydaysStartAt],
        ["fecha de Cancelling", payload.cancellingAt],
        ["distancia real de lastre", payload.ballastDistanceNm],
      ].filter(([, value]) => !value).map(([label]) => label);
      if (missingFields.length > 0) {
        throw new Error(`Faltan datos obligatorios: ${missingFields.join(", ")}.`);
      }

      const response = await fetch(getApiUrl("/api/v1/charter-party"), {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(sanitizedPayload),
      });
      const responseBody = await response.json().catch(() => ({})) as ApiErrorResponse;
      if (!response.ok) {
        throw new Error(responseBody.error || `No fue posible guardar el Charter Party (HTTP ${response.status}).`);
      }

      const savedReference = responseBody.reference || payload.contractRef;
      (window as CalculatorWindow).ContractRefManager?.setActiveContractRef?.(savedReference);
      workflowProgressStore.getState().markCharterPartyGenerated(savedReference);
      voyageStore.getState().clearDraft();
      setSuccessMessage(`Charter Party ${savedReference} generado y guardado con éxito`);
      onConfirm?.(validation);
      window.dispatchEvent(new CustomEvent("seacharter:charter-party-confirmed", {
        detail: { ...validation, reference: savedReference },
      }));
    } catch (requestError) {
      setError(requestError instanceof Error
        ? requestError.message
        : "No fue posible guardar el Charter Party.");
    } finally {
      setIsSaving(false);
    }
  };

  const isCleared = validation?.status === "CLEARED";
  const isDraftWarning = validation?.status === "DRAFT_REQUIRED";
  const isRiskAccepted = validation?.status === "RISK_ACCEPTED";
  const validationStatusLabel = isCleared
    ? "CALADO OK"
    : isDraftWarning ? "CALADO PENDIENTE" : isRiskAccepted ? "RIESGO ACEPTADO" : "OVERSIZED";
  const [, setLangTick] = useState(0);
  useEffect(() => {
    const handleLang = () => setLangTick(t => t + 1);
    window.addEventListener('language:change', handleLang);
    return () => window.removeEventListener('language:change', handleLang);
  }, []);

  const canValidate = Boolean(selection.portName && selection.vesselDraft > 0 && !isLoading);
  const canConfirm = Boolean((isCleared || isRiskAccepted) && !isLoading && !isSaving);

  return (
    <section className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_12px_30px_rgba(15,23,42,0.08)]">
      <div className="flex flex-col gap-4 border-b border-slate-200 bg-slate-50/70 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-teal-700">Datalastic Port Intelligence</p>
          <div className="mt-1 flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">{trRoute("Validación reactiva de profundidad y calado")}</h3>
            <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => syncSelection("POL")}
                className={`px-2.5 py-0.5 rounded-md transition ${selection.role === "POL" ? "bg-white text-teal-800 shadow-xs" : "text-slate-600 hover:text-slate-900"}`}
              >
                POL
              </button>
              <button
                type="button"
                onClick={() => syncSelection("POD")}
                className={`px-2.5 py-0.5 rounded-md transition ${selection.role === "POD" ? "bg-white text-teal-800 shadow-xs" : "text-slate-600 hover:text-slate-900"}`}
              >
                POD
              </button>
            </div>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            <span className="font-bold text-slate-800">{selection.role}</span>
            {" · "}{selection.portName || trRoute("Sin puerto seleccionado")}
            {selection.portUnlocode ? ` · ${selection.portUnlocode}` : ""}
            {selection.actualDraft > 0
              ? ` · ${trRoute("Calado operativo")} ${selection.actualDraft.toFixed(2)} m`
              : ` · ${trRoute("Calado máximo")} ${selection.maxDraft > 0 ? `${selection.maxDraft.toFixed(2)} m` : trRoute("pendiente")}`}
          </p>
        </div>

        <button
          id={selection.role === 'POL' ? 'btn-validate-pol' : 'btn-validate-pod'}
          type="button"
          onClick={() => void validateActivePort()}
          disabled={isLoading || !selection.portName}
          className="inline-flex min-w-40 items-center justify-center gap-2 rounded-lg border border-teal-800 bg-teal-800 px-4 py-2 text-xs font-bold uppercase tracking-wide text-white shadow-sm transition hover:border-teal-700 hover:bg-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-600/30 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 disabled:shadow-none cursor-pointer"
        >
          {isLoading && <i className="fa-solid fa-spinner fa-spin text-xs"></i>}
          <span>{isLoading ? trRoute("Validando...") : (selection.role === 'POL' ? trRoute('VALIDAR POL') : trRoute('VALIDAR POD'))}</span>
        </button>
      </div>

      <div className="space-y-3 p-4" aria-live="polite">
        {!validation && !error && !isLoading && (
          <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            {trRoute("La auditoría sigue el último puerto POL o POD seleccionado y se actualiza cuando cambia la ruta o el calado.")}
          </div>
        )}

        {isLoading && (
          <div className="animate-pulse rounded-lg border border-slate-200 bg-white p-4">
            <div className="h-3 w-32 rounded bg-slate-300" />
            <div className="mt-3 h-2 w-full rounded bg-slate-200" />
            <div className="mt-2 h-2 w-4/5 rounded bg-slate-200" />
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800 shadow-[inset_3px_0_0_rgba(185,28,28,0.75)]">
            {error}
          </div>
        )}

        {successMessage && (
          <div role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 shadow-[inset_3px_0_0_rgba(5,150,105,0.75)]">
            {successMessage}
          </div>
        )}

        {validation && (
          <div className={`rounded-lg border bg-white px-4 py-3 text-slate-700 ${isCleared
            ? "border-teal-200 shadow-[inset_3px_0_0_rgba(15,118,110,0.65)]"
            : "border-amber-300 bg-amber-50/30 shadow-[inset_3px_0_0_rgba(217,119,6,0.72)]"
          }`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className={`flex h-8 w-8 shrink-0 items-center justify-center border text-sm font-black ${isCleared
                  ? "border-teal-200 bg-teal-50 text-teal-700"
                  : "border-amber-200 bg-amber-50 text-amber-700"
                }`} aria-hidden="true">
                  {isCleared ? "✓" : "!"}
                </span>
                <div>
                  <strong className="text-sm text-slate-900">{validation.portName}</strong>
                  <p className="mt-0.5 text-[10px] uppercase tracking-[0.16em] text-slate-500">Matriz de riesgo · WPI · {selection.role}</p>
                </div>
              </div>
              <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold tracking-widest ${isCleared
                ? "border-teal-200 bg-teal-50 text-teal-800"
                : "border-amber-200 bg-amber-50 text-amber-800"
              }`}>
                {validationStatusLabel}
              </span>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-200 pt-3 text-xs sm:grid-cols-3">
              <div><dt className="text-slate-500">{trRoute("Fuente")}</dt><dd className="mt-0.5 font-bold text-slate-800">{validation.depthSource === "MANUAL" ? trRoute("Manual") : validation.depthSource === "WPI" ? "WPI" : "N/A"}</dd></div>
              <div><dt className="text-slate-500">{trRoute("Calado operativo máximo")}</dt><dd className="mt-0.5 font-bold text-slate-800">{validation.safeDepthMeters > 0 ? `${validation.safeDepthMeters.toFixed(2)} m` : "N/A"}</dd></div>
              <div><dt className="text-slate-500">{validation.draftBasis === "ACTUAL" ? trRoute("Calado operativo calculado") : trRoute("Calado máximo (fallback)")}</dt><dd className="mt-0.5 font-bold text-slate-800">{validation.vesselDraft.toFixed(2)} m</dd></div>
            </dl>
            <p className="mt-3 border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-600">{validation.message}</p>
            {isDraftWarning && (
              <div className="mt-3 grid gap-3 border-t border-amber-200 pt-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                <label className="text-xs font-semibold text-amber-950">
                  {trRoute("Calado operativo máximo manual (m)")}
                  <input
                    type="number"
                    min="0.1"
                    step="0.01"
                    value={manualPortDraft}
                    onChange={(event) => setManualPortDraft(event.target.value)}
                    className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 outline-none transition focus:border-amber-600 focus:ring-2 focus:ring-amber-500/20"
                    placeholder="Ej. 12.50"
                  />
                </label>
                <button
                  type="button"
                  disabled={!(Number(manualPortDraft) > 0) || isLoading}
                  onClick={() => void validateActivePort({ manualDraft: Number(manualPortDraft) })}
                  className="self-end rounded-lg border border-amber-700 bg-amber-700 px-4 py-2.5 text-xs font-extrabold uppercase tracking-wide text-white transition hover:bg-amber-600 disabled:cursor-not-allowed disabled:border-amber-200 disabled:bg-amber-100 disabled:text-amber-400"
                >
                  {trRoute("Validar manualmente")}
                </button>
                <button
                  type="button"
                  onClick={() => void validateActivePort({ acceptUnknownDraft: true, manualDraft: null })}
                  className="rounded-lg border border-amber-400 bg-amber-100 px-4 py-2 text-xs font-bold text-amber-950 transition hover:bg-amber-200 sm:col-span-2"
                >
                  {trRoute("Aceptar riesgo de calado no informado y continuar")}
                </button>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={() => void confirmCharterParty()}
          disabled={!canConfirm}
          className="hidden w-full rounded-lg border border-teal-800 bg-teal-800 px-4 py-3 text-xs font-extrabold uppercase tracking-[0.12em] text-white transition hover:border-teal-700 hover:bg-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-600/30 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400"
          style={{ display: "none" }}
          aria-hidden="true"
        >
          {isSaving ? "Guardando Charter Party..." : "Confirmar y Generar Charter Party"}
        </button>
      </div>
    </section>
  );
}

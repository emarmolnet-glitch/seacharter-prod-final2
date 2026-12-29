(function initializeContractReference(globalObject) {
    'use strict';

    if (globalObject && (globalObject.__CORE_PRO_CONTRACT_REF_INITIALIZED__ || globalObject.__seacharterContractRefInitialized)) {
        return;
    }
    if (globalObject) {
        globalObject.__CORE_PRO_CONTRACT_REF_INITIALIZED__ = true;
        globalObject.__seacharterContractRefInitialized = true;
    }

    const CORE_PRO_INSTANCE_ID = (globalObject?.crypto && typeof globalObject.crypto.randomUUID === 'function')
        ? globalObject.crypto.randomUUID()
        : 'inst-' + Math.random().toString(36).slice(2) + '-' + Date.now();
    if (globalObject) {
        globalObject.__CORE_PRO_INSTANCE_ID__ = CORE_PRO_INSTANCE_ID;
    }

    const SESSION_KEY = 'active_contract_ref';
    const SHARED_STORAGE_KEY = 'active_core_pro_session';
    const BROADCAST_CHANNEL_NAME = 'core_bridge_sync';
    const SYNC_BROADCAST_CHANNEL_NAME = 'seacharter_sync_channel';
    const URL_KEYS = ['ref', 'project_ref', 'contract_ref', 'reference', 'target_session_id', 'targetSessionId', 'sessionId', 'session_id'];

    let activeCachedReference = '';
    let lastPersistedReference = '';
    let isSaving = false;
    let persistDebounceTimer = null;
    let isInitializedOnMount = false;
    let syncBroadcastChannel = null;
    let coreBridgeBroadcastChannel = null;

    function isPatternOrStateRef(value) {
        if (!value || typeof value !== 'string') return false;
        const trimmed = value.trim();
        if (!trimmed || trimmed === '—' || trimmed === '-' || trimmed === 'UNDEFINED' || trimmed === 'NULL') return false;
        if (/^(?:EXPEDIENTE|DOSSIER|FILE|BORRADOR|BROUILLON|DRAFT|PENDIENTE|EN ATTENTE|PENDING|CARGANDO|CHARGEMENT|LOADING)(?::|\s|$)/i.test(trimmed)) return false;
        return /^RDM\/\d{4}-\d+/i.test(trimmed)
            || /^RDM\/[A-Z0-9_-]+/i.test(trimmed)
            || /^CP-[A-Z0-9_-]+/i.test(trimmed)
            || /^CCP\/[A-Z0-9_-]+/i.test(trimmed)
            || /^[A-Z]{2,5}\/\d{4}-\d+/i.test(trimmed)
            || /^[A-Z0-9_-]{3,60}$/i.test(trimmed);
    }

    function normalizeReference(value) {
        if (!value || typeof value !== 'string') return '';
        const trimmed = value.trim().toUpperCase();
        if (!trimmed || trimmed === '—' || trimmed === '-' || trimmed === 'UNDEFINED' || trimmed === 'NULL') return '';
        if (/^(?:EXPEDIENTE|DOSSIER|FILE|BORRADOR|BROUILLON|DRAFT|PENDIENTE|EN ATTENTE|PENDING|CARGANDO|CHARGEMENT|LOADING)(?::|\s|$)/i.test(trimmed)) {
            const match = trimmed.match(/(?:RDM\/\d{4}-\d+|RDM\/[A-Z0-9_-]+|CP-[A-Z0-9_-]+|CCP\/[A-Z0-9_-]+)/i);
            return match ? match[0].toUpperCase() : '';
        }
        return trimmed;
    }

    function getOrCreateCoreBridgeChannel() {
        if (globalObject && globalObject.__CORE_PRO_BRIDGE_CHANNEL__) {
            coreBridgeBroadcastChannel = globalObject.__CORE_PRO_BRIDGE_CHANNEL__;
            return coreBridgeBroadcastChannel;
        }
        if (coreBridgeBroadcastChannel) return coreBridgeBroadcastChannel;
        if (typeof globalObject.BroadcastChannel === 'function') {
            try {
                coreBridgeBroadcastChannel = new globalObject.BroadcastChannel(BROADCAST_CHANNEL_NAME);
                if (globalObject) globalObject.__CORE_PRO_BRIDGE_CHANNEL__ = coreBridgeBroadcastChannel;
            } catch (_) {
                coreBridgeBroadcastChannel = null;
            }
        }
        return coreBridgeBroadcastChannel;
    }

    function getOrCreateSyncChannel() {
        if (globalObject && globalObject.__CORE_PRO_SYNC_CHANNEL__) {
            syncBroadcastChannel = globalObject.__CORE_PRO_SYNC_CHANNEL__;
            return syncBroadcastChannel;
        }
        if (syncBroadcastChannel) return syncBroadcastChannel;
        if (typeof globalObject.BroadcastChannel === 'function') {
            try {
                syncBroadcastChannel = new globalObject.BroadcastChannel(SYNC_BROADCAST_CHANNEL_NAME);
                if (globalObject) globalObject.__CORE_PRO_SYNC_CHANNEL__ = syncBroadcastChannel;
                console.log('[Core PRO] Canal de sincronización abierto');
                if (typeof syncBroadcastChannel.addEventListener === 'function') {
                    syncBroadcastChannel.addEventListener('message', handleSyncChannelMessage);
                } else {
                    syncBroadcastChannel.onmessage = handleSyncChannelMessage;
                }
            } catch (_error) {
                syncBroadcastChannel = null;
            }
        }
        return syncBroadcastChannel;
    }

    function handleSyncChannelMessage(event) {
        const data = event?.data;
        if (!data) return;

        // Ignore messages sent by this same instance
        if (data.instanceId && data.instanceId === CORE_PRO_INSTANCE_ID) {
            return;
        }

        const isPing = data === 'PING_SESSION' || data?.type === 'PING_SESSION';
        if (isPing) {
            const currentRef = getCurrentReference();
            if (currentRef) {
                const payload = {
                    type: 'CORE_SESSION_ACTIVE',
                    reference: currentRef,
                    instanceId: CORE_PRO_INSTANCE_ID,
                    timestamp: Date.now()
                };
                try {
                    const channel = getOrCreateSyncChannel();
                    if (channel) {
                        channel.postMessage(payload);
                    }
                } catch (_) {}
            }
            return;
        }

        if (data.type === 'CORE_SESSION_ACTIVE' && data.reference) {
            const incomingRef = normalizeReference(data.reference);
            const currentRef = getCurrentReference();
            if (incomingRef && incomingRef === currentRef) {
                return;
            }
            if (incomingRef) {
                setActiveContractRef(incomingRef);
            }
        }
    }

    function extractCurrentPortGeographicState() {
        if (!globalObject.document) return {};
        try {
            const doc = globalObject.document;
            const state = globalObject.State || {};
            const polName = (doc.getElementById('map-port-pol')?.value || doc.getElementById('port-pol')?.value || state.pol || state.portPol || '').trim();
            const podName = (doc.getElementById('map-port-pod')?.value || doc.getElementById('port-pod')?.value || state.pod || state.portPod || '').trim();
            const ballastName = (doc.getElementById('map-port-ballast')?.value || doc.getElementById('port-ballast')?.value || state.portBallast || '').trim();
            const laydaysStart = (doc.getElementById('map-laycan-date')?.value || doc.getElementById('laycan-date')?.value || state.laydaysDate || state.laydays || '').trim();
            const cancelling = (doc.getElementById('map-cancelling-date')?.value || doc.getElementById('cancelling-date')?.value || state.cancellingDate || state.cancelling || '').trim();
            const vesselName = (doc.getElementById('vessel-name')?.value || state.vesselName || globalObject.currentSelectedVesselName || '').trim();
            const imo = (doc.getElementById('vessel-imo')?.value || state.imo || globalObject.currentSelectedVesselImo || '').trim();
            const cargoName = (doc.getElementById('cargo-name')?.value || state.cargoName || '').trim();
            const cargoQty = parseFloat(doc.getElementById('cargo-quantity')?.value || state.cargoQuantity || 0) || 0;

            let polLat = parseFloat(doc.getElementById('match-load-lat')?.value || '') || 0;
            let polLng = parseFloat(doc.getElementById('match-load-lon')?.value || '') || 0;
            let podLat = parseFloat(doc.getElementById('match-discharge-lat')?.value || '') || 0;
            let podLng = parseFloat(doc.getElementById('match-discharge-lon')?.value || '') || 0;

            if (globalObject.activeMaritimeRoute?.coordinates) {
                const cPol = globalObject.activeMaritimeRoute.coordinates.pol;
                const cPod = globalObject.activeMaritimeRoute.coordinates.pod;
                if (!polLat && cPol) polLat = Number(cPol.lat ?? cPol.latitude) || 0;
                if (!polLng && cPol) polLng = Number(cPol.lng ?? cPol.lon ?? cPol.longitude) || 0;
                if (!podLat && cPod) podLat = Number(cPod.lat ?? cPod.latitude) || 0;
                if (!podLng && cPod) podLng = Number(cPod.lng ?? cPod.lon ?? cPod.longitude) || 0;
            }

            const geo = {};
            if (polName) {
                geo.pol = polName;
                geo.pol_name = polName;
                geo.loadPortName = polName;
                geo.load_port = polName;
            }
            if (podName) {
                geo.pod = podName;
                geo.pod_name = podName;
                geo.dischargePortName = podName;
                geo.discharge_port = podName;
            }
            if (ballastName) {
                geo.ballast = ballastName;
                geo.port_ballast = ballastName;
            }
            if (polLat) geo.pol_latitude = polLat;
            if (polLng) geo.pol_longitude = polLng;
            if (podLat) geo.pod_latitude = podLat;
            if (podLng) geo.pod_longitude = podLng;
            if (laydaysStart) {
                geo.laydays_start_at = laydaysStart;
                geo.laydaysStartAt = laydaysStart;
            }
            if (cancelling) {
                geo.cancelling_at = cancelling;
                geo.cancellingAt = cancelling;
            }
            if (vesselName) {
                geo.vessel_name = vesselName;
                geo.vesselName = vesselName;
            }
            if (imo) {
                geo.imo_number = imo;
                geo.imoNumber = imo;
            }
            if (cargoName) {
                geo.cargo_name = cargoName;
                geo.cargoName = cargoName;
            }
            if (cargoQty) {
                geo.cargo_quantity_mt = cargoQty;
                geo.cargoQuantityMt = cargoQty;
            }
            return geo;
        } catch (_err) {
            return {};
        }
    }

    let lastPersistedPayloadSignature = '';
    let inFlightAppStatePromise = null;

    function persistSessionToDatabase(reference, extraPayload, immediate = false) {
        const normalized = normalizeReference(reference) || getCurrentReference();
        if (!normalized) return Promise.resolve(null);

        const payloadSignature = `${normalized}|${extraPayload?.user_id || ''}|${extraPayload?.organization_id || ''}|${extraPayload?.role || ''}|${extraPayload?.view || ''}`;

        // Guard against redundant duplicate saves
        if (normalized === lastPersistedReference && payloadSignature === lastPersistedPayloadSignature) {
            return Promise.resolve(null);
        }

        const timerApi = globalObject.setTimeout || globalThis.setTimeout;
        const clearTimerApi = globalObject.clearTimeout || globalThis.clearTimeout;

        if (persistDebounceTimer && typeof clearTimerApi === 'function') {
            clearTimerApi(persistDebounceTimer);
            persistDebounceTimer = null;
        }

        const executeSave = function() {
            if (isSaving && inFlightAppStatePromise) return inFlightAppStatePromise;
            if (typeof globalObject.fetch !== 'function') return Promise.resolve(null);

            isSaving = true;
            lastPersistedReference = normalized;
            lastPersistedPayloadSignature = payloadSignature;
            const geoState = extractCurrentPortGeographicState();
            const payload = {
                id: 'current_session',
                key: 'current_session',
                session_ref: normalized,
                currentSessionRef: normalized,
                reference: normalized,
                timestamp: Date.now(),
                ...geoState,
                ...(extraPayload && typeof extraPayload === 'object' ? extraPayload : {})
            };

            const getApiUrl = globalObject.getApiUrl || function(url) { return url; };

            let sessionSyncPromise = null;
            if (payload.pol || payload.pod) {
                try {
                    const sessionSyncPayload = {
                        user_id: payload.user_id || '1c8db801b-b053-4847-bbc4-edd7d0abbe0e',
                        sync_id: normalized,
                        last_action_module: 'CORE_PRO_MATCHING',
                        last_sync_data: {
                            format: 'v2',
                            syncId: normalized,
                            reference: normalized,
                            pol: payload.pol || payload.pol_name || '',
                            pod: payload.pod || payload.pod_name || '',
                            pol_name: payload.pol_name || payload.pol || '',
                            pod_name: payload.pod_name || payload.pod || '',
                            load_port: payload.pol_name || payload.pol || '',
                            discharge_port: payload.pod_name || payload.pod || '',
                            pol_latitude: payload.pol_latitude || 0,
                            pol_longitude: payload.pol_longitude || 0,
                            pod_latitude: payload.pod_latitude || 0,
                            pod_longitude: payload.pod_longitude || 0,
                            laydays_start_at: payload.laydays_start_at || payload.laydaysStartAt || null,
                            cancelling_at: payload.cancelling_at || payload.cancellingAt || null,
                            vessel_name: payload.vessel_name || payload.vesselName || '',
                            imo_number: payload.imo_number || payload.imoNumber || '',
                            cargo_name: payload.cargo_name || payload.cargoName || '',
                            cargo_quantity_mt: payload.cargo_quantity_mt || payload.cargoQuantityMt || 0,
                            vessels: [],
                            updated_at: new Date().toISOString()
                        }
                    };
                    sessionSyncPromise = globalObject.fetch(getApiUrl('/api/session-sync'), {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Accept': 'application/json'
                        },
                        body: JSON.stringify(sessionSyncPayload)
                    }).then(function(syncRes) {
                        if (!syncRes.ok) {
                            console.warn('[Core PRO] Error en sincronización /api/session-sync: HTTP ' + syncRes.status);
                            return { ok: false, status: syncRes.status };
                        }
                        return syncRes.json().then(function(syncData) {
                            return { ok: true, data: syncData };
                        }).catch(function() {
                            return { ok: true };
                        });
                    }).catch(function(syncErr) {
                        console.warn('[Core PRO] Fallo de red en /api/session-sync:', syncErr?.message || syncErr);
                        return { ok: false, error: syncErr };
                    });
                } catch (_) {}
            }

            const appStatePromise = globalObject.fetch(getApiUrl('/api/app-state'), {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json'
                },
                body: JSON.stringify(payload)
            }).then(function(res) {
                if (!res.ok) {
                    return res.text().then(function(text) {
                        let errMsg = 'HTTP ' + res.status;
                        try {
                            const parsed = JSON.parse(text);
                            if (parsed.error) errMsg += ': ' + parsed.error;
                        } catch (_) {
                            if (text) errMsg += ': ' + text;
                        }
                        throw new Error(errMsg);
                    });
                }
                return res.json();
            });

            return Promise.all([appStatePromise, sessionSyncPromise]).then(function(results) {
                const appStateData = results[0];
                const sessionSyncResult = results[1];
                if (sessionSyncResult && sessionSyncResult.ok === false) {
                    console.warn('[Core PRO] Aviso: app-state guardado pero /api/session-sync reportó status HTTP ' + (sessionSyncResult.status || 'ERROR'));
                }
                lastPersistedReference = normalized;
                console.log('[Core PRO] Sesión activa guardada en Neon:', normalized);
                return appStateData;
            }).catch(function(err) {
                console.warn('[Core PRO] No se pudo persistir la sesión activa en backend:', err?.message || err);
                return null;
            }).finally(function() {
                isSaving = false;
                inFlightAppStatePromise = null;
            });
        };

        if (immediate || typeof timerApi !== 'function') {
            inFlightAppStatePromise = executeSave();
            return inFlightAppStatePromise;
        }

        return new Promise(function(resolve) {
            persistDebounceTimer = timerApi(function() {
                persistDebounceTimer = null;
                inFlightAppStatePromise = executeSave();
                resolve(inFlightAppStatePromise);
            }, 500);
        });
    }

    function broadcastCoreSessionActive(reference) {
        const normalized = normalizeReference(reference) || getCurrentReference();
        if (!normalized) return null;

        const payload = {
            type: 'CORE_SESSION_ACTIVE',
            reference: normalized,
            instanceId: CORE_PRO_INSTANCE_ID,
            timestamp: Date.now()
        };

        try {
            const channel = getOrCreateSyncChannel();
            if (channel) {
                channel.postMessage(payload);
            } else if (typeof globalObject.BroadcastChannel === 'function') {
                const tempChannel = new globalObject.BroadcastChannel(SYNC_BROADCAST_CHANNEL_NAME);
                tempChannel.postMessage(payload);
                tempChannel.close?.();
            }
        } catch (_error) {}

        return payload;
    }

    function readSessionReference() {
        try {
            const candidateKeys = [
                SESSION_KEY,
                'active_contract_ref',
                'active_project_ref',
                'current_fixture_ref',
                'seacharter_active_contract_ref',
                'seacharter_active_project_ref'
            ];
            for (const key of candidateKeys) {
                const val = normalizeReference(globalObject.sessionStorage?.getItem(key));
                if (val && val !== '—' && val !== '-') return val;
            }
        } catch (_error) {}
        return '';
    }

    function writeSessionReference(reference) {
        const normalized = normalizeReference(reference);
        if (!normalized) return;
        if (globalObject) {
            globalObject.currentFixtureRef = normalized;
        }
        try {
            globalObject.sessionStorage?.setItem(SESSION_KEY, normalized);
            globalObject.sessionStorage?.setItem('active_contract_ref', normalized);
            globalObject.sessionStorage?.setItem('active_project_ref', normalized);
            globalObject.sessionStorage?.setItem('current_fixture_ref', normalized);
        } catch (_error) {}
    }

    let isBroadcastingShared = false;

    function writeSharedActiveSession(reference) {
        const normalized = normalizeReference(reference);
        if (!normalized) return;
        if (isBroadcastingShared) return;

        let existingSharedRef = '';
        try {
            const raw = globalObject.localStorage?.getItem(SHARED_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                existingSharedRef = normalizeReference(parsed?.reference);
            }
        } catch (_error) {}

        if (existingSharedRef !== normalized) {
            isBroadcastingShared = true;
            try {
                const payload = { reference: normalized, timestamp: Date.now() };
                try {
                    globalObject.localStorage?.setItem(SHARED_STORAGE_KEY, JSON.stringify(payload));
                } catch (_error) {}
                try {
                    const channel = getOrCreateCoreBridgeChannel();
                    channel?.postMessage({ type: 'active_core_pro_session', ...payload });
                } catch (_error) {}
                broadcastCoreSessionActive(normalized);
            } finally {
                isBroadcastingShared = false;
            }
        }
    }

    function clearSharedActiveSession() {
        activeCachedReference = '';
        try {
            globalObject.localStorage?.removeItem(SHARED_STORAGE_KEY);
        } catch (_error) {}
        try {
            const channel = getOrCreateCoreBridgeChannel();
            channel?.postMessage({ type: 'active_core_pro_session_cleared', reference: null, timestamp: Date.now() });
        } catch (_error) {}
    }

    function readSharedActiveSession() {
        try {
            const raw = globalObject.localStorage?.getItem(SHARED_STORAGE_KEY);
            if (raw) {
                const parsed = JSON.parse(raw);
                const ref = normalizeReference(parsed?.reference);
                if (ref && ref !== '—' && ref !== '-') return ref;
            }
            const localKeys = ['active_contract_ref', 'active_project_ref', 'current_fixture_ref'];
            for (const k of localKeys) {
                const val = normalizeReference(globalObject.localStorage?.getItem(k));
                if (val && val !== '—' && val !== '-') return val;
            }
        } catch (_error) {}
        return '';
    }

    function readDomReference() {
        try {
            if (globalObject.document) {
                const quickRefInput = globalObject.document.getElementById('quick-ref');
                const val = normalizeReference(quickRefInput?.value || quickRefInput?.dataset?.projectRef);
                if (val && val !== '—' && val !== '-') return val;
                const badge = globalObject.document.getElementById('header-voyage-ref-container');
                const bVal = normalizeReference(badge?.dataset?.projectRef);
                if (bVal && bVal !== '—' && bVal !== '-') return bVal;
            }
        } catch (_) {}
        return '';
    }

    function readUrlReference() {
        const params = new URLSearchParams(globalObject.location?.search || '');
        for (const key of URL_KEYS) {
            const reference = normalizeReference(params.get(key));
            if (reference) return reference;
        }
        return '';
    }

    let isUpdatingUrl = false;

    function purgeUrlReference() {
        if (!globalObject.location || !globalObject.history?.replaceState) return;
        try {
            const url = new URL(globalObject.location.href);
            let changed = false;
            for (const key of URL_KEYS) {
                if (url.searchParams.has(key)) {
                    url.searchParams.delete(key);
                    changed = true;
                }
            }
            if (changed) {
                const nextUrl = `${url.pathname}${url.search}${url.hash}`;
                globalObject.history.replaceState(globalObject.history.state, '', nextUrl);
            }
        } catch (_) {}
    }

    function writeUrlReference(reference) {
        if (!globalObject.location || !globalObject.history?.replaceState) return;
        if (isUpdatingUrl) return;
        const normalized = normalizeReference(reference);
        if (!normalized) return;

        let url;
        try {
            url = new URL(globalObject.location.href);
        } catch (_error) {
            return;
        }

        const rawRef = url.searchParams.get('ref');
        const hasLegacyRef = url.searchParams.has('contract_ref');
        if (rawRef === normalized && !hasLegacyRef) {
            return;
        }

        isUpdatingUrl = true;
        try {
            url.searchParams.set('ref', normalized);
            url.searchParams.delete('contract_ref');
            const nextUrl = `${url.pathname}${url.search}${url.hash}`;
            const currentUrl = `${globalObject.location.pathname || ''}${globalObject.location.search || ''}${globalObject.location.hash || ''}`;
            if (currentUrl !== nextUrl) {
                globalObject.history.replaceState(globalObject.history.state, '', nextUrl);
            }
        } finally {
            isUpdatingUrl = false;
        }
    }

    function isOwnerModeActive(root) {
        try {
            const target = root || globalObject;
            const role = String(
                target.sessionStorage?.getItem('seacharter_user_role')
                || target.sessionStorage?.getItem('seacharter_account_role')
                || target.localStorage?.getItem('seacharter_user_role')
                || target.localStorage?.getItem('seacharter_account_role')
                || target.State?.role
                || target.State?.userRole
                || ''
            ).trim().toUpperCase();

            if (role === 'OWNER' || role === 'OWN') return true;

            const view = String(target.currentView || target.globalViewMode || '').trim().toUpperCase();
            if (view === 'OWNER' || view === 'OWN' || view === 'PORTAL-ARMADOR') return true;

            const ownerSection = target.document?.getElementById('view-owner');
            if (ownerSection && !ownerSection.classList.contains('hidden') && ownerSection.style.display !== 'none') {
                return true;
            }
        } catch (_) {}
        return false;
    }

    function generateVoyageRef(force = false) {
        const options = typeof force === 'object' && force !== null
            ? force
            : { force: Boolean(force), userInitiated: false };
        if (!options.userInitiated && isOwnerModeActive(globalObject)) {
            return '';
        }
        return globalObject.FixtureReferenceService?.create(options) || '';
    }

    const generateReference = generateVoyageRef;

    function generateNextVoyageRef() {
        return generateVoyageRef(true);
    }

    function getCurrentReference() {
        if (typeof globalObject.document !== 'undefined' && globalObject.document.body?.classList?.contains('seacharter-unauth-locked')) {
            return '';
        }
        if (activeCachedReference) return activeCachedReference;
        const fromUrl = readUrlReference();
        if (fromUrl) return fromUrl;
        if (globalObject.currentFixtureRef && normalizeReference(globalObject.currentFixtureRef)) {
            return normalizeReference(globalObject.currentFixtureRef);
        }
        if (globalObject.activeProjectRef && normalizeReference(globalObject.activeProjectRef)) {
            return normalizeReference(globalObject.activeProjectRef);
        }
        if (globalObject.State?.activeReference && normalizeReference(globalObject.State.activeReference)) {
            return normalizeReference(globalObject.State.activeReference);
        }
        if (globalObject.State?.activeProjectRef && normalizeReference(globalObject.State.activeProjectRef)) {
            return normalizeReference(globalObject.State.activeProjectRef);
        }
        const fromSession = readSessionReference();
        if (fromSession) return fromSession;
        const fromShared = readSharedActiveSession();
        if (fromShared) return fromShared;
        const fromDom = readDomReference();
        if (fromDom) return fromDom;
        return '';
    }

    function persistReference(reference, notify = false) {
        const normalized = normalizeReference(reference);
        if (!normalized) return '';

        const currentRef = getCurrentReference();
        const isChanged = currentRef !== normalized;

        activeCachedReference = normalized;
        globalObject.currentFixtureRef = normalized;
        writeSessionReference(normalized);
        writeUrlReference(normalized);
        writeSharedActiveSession(normalized);

        // Sync activeProjectRef in globals and stores
        globalObject.activeProjectRef = normalized;
        if (globalObject.State) {
            globalObject.State.activeProjectRef = normalized;
        }
        if (globalObject.SeaCharterStore?.set) {
            try {
                globalObject.SeaCharterStore.set({ activeProjectRef: normalized }, { silent: true });
            } catch (_) {}
        }
        if (globalObject.document) {
            const badge = globalObject.document.getElementById('header-active-project-badge');
            if (badge) {
                badge.textContent = normalized;
                badge.dataset.projectRef = normalized;
            }
            const quickRefEl = globalObject.document.getElementById('quick-ref');
            if (quickRefEl && quickRefEl.value !== normalized) {
                quickRefEl.value = normalized;
            }
            const headerContainer = globalObject.document.getElementById('header-voyage-ref-container');
            if (headerContainer) {
                headerContainer.dataset.projectRef = normalized;
                headerContainer.title = `Expediente Activo: ${normalized}`;
            }
        }

        if (notify && isChanged && typeof globalObject.dispatchEvent === 'function' && typeof globalObject.CustomEvent === 'function') {
            globalObject.dispatchEvent(new globalObject.CustomEvent('contract-reference:changed', { detail: { reference: normalized, activeProjectRef: normalized } }));
        }
        return normalized;
    }

    let fallbackGenerationAttempts = 0;
    const MAX_FALLBACK_ATTEMPTS = 3;
    let isGeneratingReferenceInFlight = false;

    function getActiveContractRef(options = {}) {
        const isUserInitiated = Boolean(typeof options === 'object' && options?.userInitiated);
        if (typeof globalObject.document !== 'undefined' && globalObject.document.body?.classList?.contains('seacharter-unauth-locked')) {
            return '';
        }
        const current = getCurrentReference();
        if (current && isPatternOrStateRef(current)) {
            activeCachedReference = current;
            globalObject.currentFixtureRef = current;
            writeSessionReference(current);
            writeUrlReference(current);
            writeSharedActiveSession(current);
            return current;
        }

        if (!isUserInitiated && isOwnerModeActive(globalObject)) {
            return '';
        }

        if (isGeneratingReferenceInFlight || globalObject.__inFlightFixtureRefPromise) {
            return (current && isPatternOrStateRef(current)) ? current : (activeCachedReference || '');
        }

        if (!isUserInitiated && fallbackGenerationAttempts >= 1) {
            return (current && isPatternOrStateRef(current)) ? current : (activeCachedReference || '');
        }
        fallbackGenerationAttempts++;
        isGeneratingReferenceInFlight = true;
        let generated = '';
        try {
            generated = generateVoyageRef({ force: true, userInitiated: isUserInitiated });
            if (generated && isPatternOrStateRef(generated)) {
                activeCachedReference = generated;
                return persistReference(generated, false);
            }
        } finally {
            const timerApi = typeof setTimeout === 'function' ? setTimeout : (typeof globalObject.setTimeout === 'function' ? globalObject.setTimeout : null);
            if (timerApi) {
                timerApi(() => { isGeneratingReferenceInFlight = false; }, 400);
            } else {
                isGeneratingReferenceInFlight = false;
            }
        }
        return (activeCachedReference && isPatternOrStateRef(activeCachedReference)) ? activeCachedReference : '';
    }

    function setActiveContractRef(reference) {
        const normalized = normalizeReference(reference);
        if (normalized && isPatternOrStateRef(normalized)) {
            fallbackGenerationAttempts = 0;
            isGeneratingReferenceInFlight = false;
        }
        if (!normalized) return getActiveContractRef();
        const currentRef = getCurrentReference();
        if (currentRef === normalized) {
            activeCachedReference = normalized;
            return normalized;
        }
        return persistReference(normalized, true);
    }

    function clearActiveSession() {
        fallbackGenerationAttempts = 0;
        globalObject.FixtureReferenceService?.resetCircuitBreaker?.();
        const previousRef = activeCachedReference || readSessionReference();
        activeCachedReference = '';
        purgeUrlReference();
        try {
            const keysToRemove = [
                SESSION_KEY,
                'active_contract_ref',
                'active_project_ref',
                'current_fixture_ref',
                'seacharter_active_contract_ref',
                'seacharter_active_project_ref',
                'core_pro_active_session',
                'last_known_expediente',
                'seacharter_current_ref',
                'contract_reference'
            ];
            for (const k of keysToRemove) {
                globalObject.sessionStorage?.removeItem(k);
                globalObject.localStorage?.removeItem(k);
            }
        } catch (_error) {}
        clearSharedActiveSession();
        if (globalObject) {
            globalObject.currentFixtureRef = '';
            globalObject.activeProjectRef = '';
            if (globalObject.State) {
                globalObject.State.activeReference = '';
                globalObject.State.activeProjectRef = '';
            }
        }
        if (globalObject.document) {
            try {
                const quickRefInput = globalObject.document.getElementById('quick-ref');
                if (quickRefInput) {
                    quickRefInput.value = '';
                    delete quickRefInput.dataset.projectRef;
                }
                const badge = globalObject.document.getElementById('header-active-project-badge');
                if (badge) {
                    badge.textContent = '';
                    delete badge.dataset.projectRef;
                }
                const container = globalObject.document.getElementById('header-voyage-ref-container');
                if (container) {
                    delete container.dataset.projectRef;
                    container.title = 'Expediente Activo (project_ref)';
                }
            } catch (_) {}
        }
        if (typeof globalObject.dispatchEvent === 'function' && typeof globalObject.CustomEvent === 'function') {
            globalObject.dispatchEvent(new globalObject.CustomEvent('contract-reference:cleared', { detail: { reference: '' } }));
        }
    }

    function ensureUrlReference() {
        const ref = getActiveContractRef();
        if (ref) {
            writeUrlReference(ref);
        }
        return ref;
    }

    let isInjectionLocked = false;

    function setInjectionLock(locked) {
        isInjectionLocked = Boolean(locked);
    }

    function isLocked() {
        return isInjectionLocked;
    }

    function createNewReference(force = false) {
        fallbackGenerationAttempts = 0;
        if (isInjectionLocked && !force) {
            return getActiveContractRef();
        }
        return persistReference(generateVoyageRef({ force: true, userInitiated: true }), true);
    }

    function extractCurrentVoyageReference() {
        try {
            const currentRef = getCurrentReference() || (typeof getActiveContractRef === 'function' ? getActiveContractRef() : '');
            if (currentRef && String(currentRef).trim() && String(currentRef).trim() !== '—') {
                return String(currentRef).trim();
            }
        } catch (_e) {}

        try {
            if (globalObject.document) {
                const domCandidates = [
                    globalObject.document.getElementById('contract-reference'),
                    globalObject.document.getElementById('audit-contract-reference'),
                    globalObject.document.getElementById('current-voyage-reference'),
                    globalObject.document.getElementById('voyage-reference'),
                    globalObject.document.getElementById('new-estimation-current-reference'),
                    globalObject.document.getElementById('dossier-modal-reference'),
                    globalObject.document.getElementById('databridge-session-badge'),
                    globalObject.document.querySelector?.('[data-contract-reference]'),
                    globalObject.document.querySelector?.('[data-voyage-reference]'),
                    globalObject.document.querySelector?.('input[name="contract_ref"]'),
                    globalObject.document.querySelector?.('input[name="reference"]')
                ];
                for (const el of domCandidates) {
                    if (!el) continue;
                    const val = (el.value || el.dataset?.reference || el.textContent || '').trim();
                    if (!val || val === '—' || val === '-') continue;
                    const match = val.match(/RDM\/[A-Z0-9_-]+/i);
                    if (match) return match[0];
                    const clean = val.replace(/^REF:\s*/i, '').trim();
                    if (clean && clean !== '—') return clean;
                }
            }
        } catch (_e) {}

        return '';
    }

    function buildEcosystemUrl(baseUrl, currentReference) {
        const rawRef = String(currentReference !== undefined ? (currentReference || '') : extractCurrentVoyageReference()).trim();
        const cleanBase = baseUrl.replace(/\/?$/, '/');
        if (!rawRef) {
            return cleanBase;
        }
        return `${cleanBase}?ref=${encodeURI(rawRef)}`;
    }

    function handleEcosystemLinkClick(event, baseUrl) {
        if (baseUrl && (baseUrl.includes('calm-shortbread-55bcfc') || baseUrl.includes('databridge'))) {
            if (typeof globalObject.handleDataBridgeButtonClick === 'function') {
                return globalObject.handleDataBridgeButtonClick(event);
            }
        }
        const currentReference = extractCurrentVoyageReference();
        const targetUrl = buildEcosystemUrl(baseUrl, currentReference);
        let finalUrl = targetUrl;
        try {
            const activeLang = typeof globalObject.getActiveLanguage === 'function'
                ? globalObject.getActiveLanguage()
                : (typeof globalObject.localStorage !== 'undefined' ? (globalObject.localStorage.getItem('seacharter_lang') || globalObject.localStorage.getItem('rodahmar_lang') || 'es') : 'es');
            const normalizedLang = String(activeLang || '').toLowerCase().startsWith('en')
                ? 'en'
                : (String(activeLang || '').toLowerCase().startsWith('fr') ? 'fr' : 'es');
            const sep = targetUrl.includes('?') ? '&' : '?';
            finalUrl = targetUrl.includes('lang=') ? targetUrl.replace(/([?&]lang=)[^&#]*/i, `$1${normalizedLang}`) : `${targetUrl}${sep}lang=${normalizedLang}`;
        } catch (_) {}
        if (event?.currentTarget) {
            event.currentTarget.setAttribute('href', finalUrl);
            event.currentTarget.href = finalUrl;
        }
        if (typeof globalObject.closeMobileSessionMenu === 'function') {
            setTimeout(globalObject.closeMobileSessionMenu, 0);
        }
    }

    function updateEcosystemMenuLinks() {
        if (!globalObject.document) return;
        const currentRef = extractCurrentVoyageReference();
        const dataBridgeLink = globalObject.document.getElementById('btn-toggle-databridge');
        const landCharterLink = globalObject.document.getElementById('btn-open-land-charter');
        if (dataBridgeLink) {
            if (typeof globalObject.buildDataBridgeSynchronizedUrl === 'function') {
                dataBridgeLink.setAttribute('href', globalObject.buildDataBridgeSynchronizedUrl('https://calm-shortbread-55bcfc.netlify.app/').toString());
            } else {
                dataBridgeLink.setAttribute('href', buildEcosystemUrl('https://calm-shortbread-55bcfc.netlify.app/', currentRef));
            }
        }
        if (landCharterLink) {
            const lcBase = buildEcosystemUrl('https://landchartercorepro.netlify.app/', currentRef);
            try {
                const activeLang = typeof globalObject.getActiveLanguage === 'function'
                    ? globalObject.getActiveLanguage()
                    : (typeof globalObject.localStorage !== 'undefined' ? (globalObject.localStorage.getItem('seacharter_lang') || globalObject.localStorage.getItem('rodahmar_lang') || 'es') : 'es');
                const normalizedLang = String(activeLang || '').toLowerCase().startsWith('en')
                    ? 'en'
                    : (String(activeLang || '').toLowerCase().startsWith('fr') ? 'fr' : 'es');
                const sep = lcBase.includes('?') ? '&' : '?';
                const finalLc = lcBase.includes('lang=') ? lcBase.replace(/([?&]lang=)[^&#]*/i, `$1${normalizedLang}`) : `${lcBase}${sep}lang=${normalizedLang}`;
                landCharterLink.setAttribute('href', finalLc);
            } catch (_) {
                landCharterLink.setAttribute('href', lcBase);
            }
        }
    }

    const contractReferenceManager = Object.freeze({
        SESSION_KEY,
        SHARED_STORAGE_KEY,
        BROADCAST_CHANNEL_NAME,
        SYNC_BROADCAST_CHANNEL_NAME,
        broadcastCoreSessionActive,
        emitActiveSession: broadcastCoreSessionActive,
        clearActiveReference: clearActiveSession,
        clearActiveSession,
        clearSharedActiveSession,
        createNewReference,
        ensureUrlReference,
        generateReference,
        generateNextVoyageRef,
        generateVoyageRef,
        getCurrentReference,
        getActiveContractRef,
        isInjectionLocked: isLocked,
        normalizeReference,
        persistSessionToDatabase,
        saveSessionState: persistSessionToDatabase,
        syncSessionToDatabase: persistSessionToDatabase,
        setActiveContractRef,
        setInjectionLock,
        writeSharedActiveSession,
        buildEcosystemUrl,
        extractCurrentVoyageReference,
        handleEcosystemLinkClick,
        updateEcosystemMenuLinks,
        getActiveProjectRef: () => activeCachedReference || getCurrentReference(),
        setActiveProjectRef: setActiveContractRef,
        generateRandomProjectRef: generateVoyageRef,
        generateNewProjectRef: generateVoyageRef,
    });

    globalObject.ContractRefManager = contractReferenceManager;
    globalObject.ContractReference = contractReferenceManager;
    globalObject.getActiveContractRef = getActiveContractRef;
    globalObject.setActiveContractRef = setActiveContractRef;
    globalObject.getActiveProjectRef = () => activeCachedReference || getCurrentReference();
    globalObject.setActiveProjectRef = setActiveContractRef;
    globalObject.generateRandomProjectRef = generateVoyageRef;
    globalObject.generateNewProjectRef = generateVoyageRef;
    globalObject.clearActiveCoreProSession = clearActiveSession;
    globalObject.generateVoyageRef = generateVoyageRef;
    globalObject.broadcastCoreSessionActive = broadcastCoreSessionActive;
    globalObject.emitActiveSession = broadcastCoreSessionActive;
    globalObject.persistSessionToDatabase = persistSessionToDatabase;
    globalObject.saveSessionState = persistSessionToDatabase;
    globalObject.extractCurrentVoyageReference = extractCurrentVoyageReference;
    globalObject.buildEcosystemUrl = buildEcosystemUrl;
    globalObject.handleEcosystemLinkClick = handleEcosystemLinkClick;
    globalObject.updateEcosystemMenuLinks = updateEcosystemMenuLinks;

    function initializeOnMount() {
        if (isInitializedOnMount) return;
        isInitializedOnMount = true;
        getOrCreateSyncChannel();
        if (!isOwnerModeActive(globalObject)) {
            getActiveContractRef();
        }
        updateEcosystemMenuLinks();
    }

    try {
        if (globalObject.location || globalObject.document) {
            initializeOnMount();
        }
    } catch (_error) {}

    try {
        if (typeof globalObject.addEventListener === 'function') {
            globalObject.addEventListener('pagehide', () => {
                clearSharedActiveSession();
            });
        }
    } catch (_error) {}
})(window);

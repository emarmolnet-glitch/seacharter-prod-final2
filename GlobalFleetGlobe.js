(function (window, document) {
    'use strict';

    const views = new Map();
    const vesselMarkerViews = new WeakMap();
    const pendingMountFrames = new Map();
    const pendingMountObservers = new Map();
    const activeVesselFocusTimers = new Map();
    const DEFAULT_KEY = 'main';
    const INITIAL_VIEW = Object.freeze({ lat: 24, lng: -24, altitude: 2.5 });
    const FOCUS_ALTITUDE = 2.0;
    const CAMERA_TRANSITION_MS = 700;
    const VESSEL_FOCUS_ALTITUDE = 0.04;
    const VESSEL_FOCUS_DURATION_MS = 700;
    const ACTIVE_VESSEL_FOCUS_ALTITUDE = 0.04;
    const ACTIVE_VESSEL_TRANSITION_MS = 700;
    const TRACKING_VESSEL_FOCUS_ALTITUDE = 0.42;
    const TRACKING_VESSEL_TRANSITION_MS = 1100;
    const PORT_DETAIL_ENTER_ALTITUDE = 0.58;
    const PORT_DETAIL_EXIT_ALTITUDE = 0.72;
    const PORT_TILE_ENGINE_MAX_LEVEL = 18;
    const COMMERCIAL_VESSEL_COLOR = '#10B981';
    const TANKER_VESSEL_COLOR = '#F59E0B';
    const NOISE_VESSEL_COLOR = '#EF4444';
    const POINT_HOVER_COLOR = '#FFFFFF';
    const SURFACE_ALTITUDE = 0;
    const VESSEL_VECTOR_RADIUS = 0.72;
    const VESSEL_VECTOR_LENGTH = 2.6;
    const VESSEL_VECTOR_SEGMENTS = 24;
    const VESSEL_VECTOR_FLAT_SCALE = 0.16;
    const VESSEL_VECTOR_SURFACE_OFFSET = 0.08;
    const PATH_STYLE = Object.freeze({ color: '#00FFFF', width: 2, simplify: true });
    const BALLAST_PATH_COLOR = '#F59E0B';
    const EARTH_IMAGE_URL = 'https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg';
    const EARTH_TOPOLOGY_URL = 'https://unpkg.com/three-globe/example/img/earth-topology.png';
    const GLOBE_FALLBACK_COLOR = '#1a202c';
    const NESTED_KEYS = ['vesselData', 'vessel_data', 'source_payload', 'sourcePayload', 'ais', 'AIS', 'radar', 'radarData', 'radar_data', 'response', 'results', 'records', 'items', 'payload', 'data', 'vessel', 'ship', 'position', 'PositionReport', 'details', 'registry', 'staticData', 'static_data', 'metadata', 'MetaData'];

    function toFiniteNumber(...values) {
        for (const value of values) {
            if (value === null || value === undefined || value === '') continue;
            if (typeof value === 'number') {
                if (Number.isFinite(value)) return value;
                continue;
            }
            if (typeof value === 'string') {
                const cleaned = value.replace(',', '.').trim();
                const parsed = parseFloat(cleaned);
                if (Number.isFinite(parsed)) return parsed;
                continue;
            }
            const number = Number(value);
            if (Number.isFinite(number)) return number;
        }
        return null;
    }

    function normalizeInitialView(value) {
        const lat = toFiniteNumber(value?.lat, INITIAL_VIEW.lat);
        const lng = toFiniteNumber(value?.lng, value?.lon, INITIAL_VIEW.lng);
        const altitude = toFiniteNumber(value?.altitude, INITIAL_VIEW.altitude);
        return {
            lat: Math.max(-90, Math.min(90, lat ?? INITIAL_VIEW.lat)),
            lng: Math.max(-180, Math.min(180, lng ?? INITIAL_VIEW.lng)),
            altitude: Math.max(0.15, altitude ?? INITIAL_VIEW.altitude),
        };
    }

    function getObjectScopes(value) {
        const scopes = [];
        const queue = [value];
        const visited = new Set();
        while (queue.length) {
            const current = queue.shift();
            if (!current || typeof current !== 'object' || Array.isArray(current) || visited.has(current)) continue;
            visited.add(current);
            scopes.push(current);
            Object.values(current).forEach((nestedValue) => {
                if (nestedValue && typeof nestedValue === 'object' && !Array.isArray(nestedValue)) {
                    queue.push(nestedValue);
                    return;
                }
                if (typeof nestedValue !== 'string' || !nestedValue.trim().startsWith('{')) return;
                try {
                    const parsedValue = JSON.parse(nestedValue);
                    if (parsedValue && typeof parsedValue === 'object' && !Array.isArray(parsedValue)) queue.push(parsedValue);
                } catch (_) {}
            });
        }
        return scopes;
    }

    function firstValue(scopes, keys, predicate = null) {
        for (const scope of scopes) {
            for (const key of keys) {
                if (scope[key] !== undefined && scope[key] !== null && scope[key] !== '') {
                    if (!predicate || predicate(scope[key])) return scope[key];
                }
            }
        }
        return null;
    }

    function findValidAisDirection(scopes, keys, unavailableValue) {
        for (const scope of scopes) {
            if (!scope || typeof scope !== 'object') continue;
            for (const key of keys) {
                const direction = toFiniteNumber(scope[key]);
                if (!Number.isFinite(direction) || direction === unavailableValue) continue;
                if (direction >= 0 && direction < 360) return direction;
            }
        }
        return null;
    }

    function resolveVesselHeading(scopes) {
        const course = findValidAisDirection(scopes, ['courseOverGround', 'CourseOverGround', 'cogDegrees', 'Cog', 'COG', 'cog', 'course', 'Course'], 360);
        if (course !== null) return { value: course, source: 'COG' };
        const heading = findValidAisDirection(scopes, ['trueHeading', 'TrueHeading', 'HDG', 'hdg', 'heading', 'Heading'], 511);
        return heading !== null ? { value: heading, source: 'HDG' } : { value: null, source: null };
    }

    function normalizeVesselIdentifier(value, length) {
        const text = String(value ?? '').trim();
        if (!text || /^(?:PENDING|PENDING_IMO|N\/A|NA|UNKNOWN|UNDEFINED|NULL|-+)$/i.test(text)) return '';
        const digits = text.replace(/\D/g, '');
        return digits.length === length ? digits : '';
    }

    const COORDINATE_KEY_PAIRS = Object.freeze([
        ['AIS_Live_Lat', 'AIS_Live_Lon'],
        ['originalLatitude', 'originalLongitude'],
        ['latitude', 'longitude'],
        ['Latitude', 'Longitude'],
        ['lat', 'lng'],
        ['lat', 'lon'],
        ['lat', 'long'],
        ['LAT', 'LON'],
        ['LAT', 'LONG'],
        ['Port_Registro_Lat', 'Port_Registro_Lon'],
        ['latitud', 'longitud']
    ]);

    function readCoordinatePair(scope) {
        if (!scope || typeof scope !== 'object' || Array.isArray(scope)) return null;
        for (const [latKey, lngKey] of COORDINATE_KEY_PAIRS) {
            let lat = toFiniteNumber(scope[latKey]);
            let lng = toFiniteNumber(scope[lngKey]);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
            let axisOrder = 'lat-lng';
            if (Math.abs(lat) > 90 && Math.abs(lat) <= 180 && Math.abs(lng) <= 90) {
                [lat, lng] = [lng, lat];
                axisOrder = 'lng-lat-corrected';
            }
            if (lat < -90 || lat > 90 || lng < -180 || lng > 180) continue;
            if (Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001) continue;
            return { lat, lng, axisOrder, source: `${latKey}/${lngKey}` };
        }
        return null;
    }

    function resolveVesselCoordinates(vessel) {
        const sourcePayload = vessel?.source_payload || vessel?.sourcePayload;
        const message = vessel?.Message;
        const sourceMessage = sourcePayload?.Message;
        const scopes = [
            vessel,
            vessel?.ais,
            vessel?.AIS,
            vessel?.PositionReport,
            vessel?.position,
            message?.PositionReport,
            message?.StandardClassBPositionReport,
            message?.ExtendedClassBPositionReport,
            vessel?.MetaData,
            vessel?.metadata,
            sourcePayload,
            sourcePayload?.ais,
            sourcePayload?.PositionReport,
            sourcePayload?.position,
            sourceMessage?.PositionReport,
            sourceMessage?.StandardClassBPositionReport,
            sourceMessage?.ExtendedClassBPositionReport,
            sourcePayload?.MetaData,
            sourcePayload?.metadata
        ];
        const visited = new Set();
        for (const scope of scopes) {
            if (!scope || typeof scope !== 'object' || visited.has(scope)) continue;
            visited.add(scope);
            const coordinates = readCoordinatePair(scope);
            if (coordinates) return coordinates;
        }
        return null;
    }

    function getVesselColor(vesselType) {
        const normalizedType = String(vesselType || '').trim().toLowerCase();
        if (normalizedType.includes('general cargo') || normalizedType.includes('bulk carrier')) {
            return COMMERCIAL_VESSEL_COLOR;
        }
        if (normalizedType.includes('tanker') || /\b(liquid|gas|oil|chemical|lng|lpg)\b/.test(normalizedType)) {
            return TANKER_VESSEL_COLOR;
        }
        return NOISE_VESSEL_COLOR;
    }

    function getSemanticAisColor(vesselType) {
        if (vesselType === null || vesselType === undefined || vesselType === '') return '#0ea5e9';
        const num = Number(String(vesselType).trim());
        if (Number.isFinite(num) && num > 0) {
            if (num >= 70 && num <= 79) return '#10b981';
            if (num >= 80 && num <= 89) return '#ef4444';
            if (num >= 60 && num <= 69) return '#3b82f6';
            return '#0ea5e9';
        }
        const str = String(vesselType).trim().toLowerCase();
        if (str.includes('cargo') || str.includes('bulk')) return '#10b981';
        if (str.includes('tanker') || /\b(liquid|gas|oil|chemical|lng|lpg)\b/.test(str)) return '#ef4444';
        if (str.includes('passenger') || str.includes('ferry') || str.includes('cruise')) return '#3b82f6';
        return '#0ea5e9';
    }

    function formatAisVesselType(typeInput) {
        if (typeInput === null || typeInput === undefined || typeInput === '') return 'N/D';
        const num = Number(String(typeInput).trim());
        if (Number.isFinite(num) && num > 0) {
            if (num >= 70 && num <= 79) return `Cargo (${num})`;
            if (num >= 80 && num <= 89) return `Tanker (${num})`;
            if (num >= 60 && num <= 69) return `Passenger (${num})`;
            if (num >= 40 && num <= 49) return `High Speed Craft (${num})`;
            if (num >= 50 && num <= 59) return `Special Craft (${num})`;
            if (num === 30) return `Fishing (${num})`;
            if (num === 31 || num === 32 || num === 52) return `Tug / Towing (${num})`;
            if (num >= 33 && num <= 37) return `Special / Pleasure (${num})`;
            if (num >= 20 && num <= 29) return `WIG (${num})`;
            if (num >= 90 && num <= 99) return `Other (${num})`;
            return `Vessel (${num})`;
        }
        return String(typeInput).trim() || 'N/D';
    }

    function isInboundToPolVessel(vessel) {
        const scopes = getObjectScopes(vessel);
        const matchReason = String(firstValue(scopes, ['matchReason', 'match_reason', 'searchVector', 'search_vector', 'aisRadarZone']) || '').toUpperCase();
        return matchReason === 'INBOUND_TO_POL'
            || matchReason === 'DESTINATION_GLOBAL'
            || matchReason === 'LONG_DISTANCE_POL'
            || scopes.some(scope => scope.inboundToPol === true
                || scope.predictiveMatch === true
                || scope.longDistanceTransitToPol === true);
    }

    function getVesselDisplayColor(vessel) {
        return isInboundToPolVessel(vessel) ? INBOUND_TO_POL_COLOR : getVesselColor(vessel?.vesselType);
    }

    function normalizeVessel(vessel, index = 0) {
        if (!vessel || typeof vessel !== 'object') return null;
        const scopes = getObjectScopes(vessel);
        const coordinates = resolveVesselCoordinates(vessel);
        if (!coordinates) return null;
        const { lat, lng } = coordinates;
        const rawImo = firstValue(scopes, ['imo', 'IMO', 'imoNumber', 'imo_number', 'imo_no', 'IMO_Number', 'vesselImo', 'vessel_imo']);
        const rawMmsi = firstValue(scopes, ['mmsi', 'MMSI', 'mmsiNumber', 'mmsi_number', 'vesselMmsi', 'vessel_mmsi']);
        const rawDwt = firstValue(scopes, ['dwt', 'DWT', 'DWT_real', 'dwt_real', 'deadweight', 'deadweightTonnage', 'deadweight_tonnage']);
        const rawVesselType = firstValue(scopes, ['vesselType', 'vessel_type', 'shipType', 'ship_type', 'ShipType', 'type', 'category', 'vesselClass', 'specialtyType']);
        const rawSpeed = firstValue(scopes, ['speed', 'Speed', 'speedKnots', 'speed_knots', 'sog', 'SOG', 'speedOverGround', 'SpeedOverGround']);
        const rawDestination = firstValue(scopes, ['destination', 'Destination', 'dest', 'current_destination', 'currentDestination', 'pod', 'podName', 'destinationDisplay']);
        const dwt = toFiniteNumber(rawDwt);
        const speedVal = toFiniteNumber(rawSpeed);
        const navigation = resolveVesselHeading(scopes);

        let rawName = firstValue(scopes, ['vessel_name', 'ShipName', 'shipName', 'ship_name', 'vesselName', 'VesselName', 'name', 'NAME']);
        if (rawName && /^Expediente\s*:/i.test(String(rawName).trim())) {
            const alternative = firstValue(scopes, [
                'vessel_name', 'ShipName', 'shipName', 'ship_name', 'vesselName', 'VesselName', 'realVesselName', 'ship'
            ], (val) => val && typeof val === 'string' && !/^Expediente\s*:/i.test(String(val).trim()) && !/^(?:Sin nombre|Buque sin nombre|Sin buque)$/i.test(String(val).trim()));
            if (alternative) rawName = alternative;
        }

        const cleanImo = normalizeVesselIdentifier(rawImo, 7);
        if (rawName && /^Expediente\s*:/i.test(String(rawName).trim()) && cleanImo && window.GlobalStore) {
            const storeMatch = (window.GlobalStore.matchingVessels || window.GlobalStore.rawVessels || window.GlobalStore.vessels || [])
                .find(v => String(v.imo || v.imoNumber || v.imo_number || '').replace(/\D/g, '') === cleanImo && v.vesselName && !/^Expediente\s*:/i.test(String(v.vesselName).trim()));
            if (storeMatch) rawName = storeMatch.vesselName || storeMatch.name;
        }

        const cleanName = rawName && !/^(?:Sin nombre|Buque sin nombre|Sin buque)$/i.test(String(rawName).trim()) ? String(rawName).trim() : '';
        const resolvedName = cleanName || (cleanImo ? `Buque IMO ${cleanImo}` : 'Buque sin nombre');
        return {
            ...vessel,
            lat,
            lng,
            latitude: lat,
            longitude: lng,
            baseLat: lat,
            baseLng: lng,
            originalLatitude: lat,
            originalLongitude: lng,
            name: resolvedName,
            vesselName: resolvedName,
            imo: normalizeVesselIdentifier(rawImo, 7) || 'N/A',
            mmsi: normalizeVesselIdentifier(rawMmsi, 9) || (rawMmsi ? String(rawMmsi).trim() : ''),
            dwt,
            vesselType: rawVesselType !== null && rawVesselType !== undefined ? String(rawVesselType).trim() : 'Other',
            speed: speedVal,
            speedKnots: speedVal,
            speedOverGround: speedVal,
            destination: rawDestination ? String(rawDestination).trim() : '',
            heading: navigation.value,
            course: navigation.source === 'COG' ? navigation.value : null,
            cog: navigation.source === 'COG' ? navigation.value : null,
            headingSource: navigation.source,
            hasHeading: navigation.value !== null,
            inboundToPol: isInboundToPolVessel(vessel),
            coordinateAxisOrder: coordinates.axisOrder,
            coordinateSource: coordinates.source,
            sourceIndex: index
        };
    }

    function extractVesselRecords(input) {
        if (Array.isArray(input)) return input.flatMap(extractVesselRecords);
        if (!input || typeof input !== 'object') return [];
        if (normalizeVessel(input)) return [input];
        for (const key of NESTED_KEYS) {
            if (Array.isArray(input[key])) return extractVesselRecords(input[key]);
        }
        return Object.values(input).flatMap(extractVesselRecords);
    }

    function isRenderableVesselPoint(vessel) {
        return vessel
            && Number.isFinite(vessel.lat)
            && Number.isFinite(vessel.lng)
            && !(Math.abs(vessel.lat) < 0.0001 && Math.abs(vessel.lng) < 0.0001)
            && vessel.lat >= -90
            && vessel.lat <= 90
            && vessel.lng >= -180
            && vessel.lng <= 180;
    }

    function prepareVessels(input, cameraAltitude = INITIAL_VIEW.altitude) {
        if (!Array.isArray(input) && (!input || typeof input !== 'object')) return [];
        try {
            const vessels = extractVesselRecords(input)
                .map(normalizeVessel)
                .filter(isRenderableVesselPoint);
            return vessels;
        } catch (error) {
            console.warn('[GlobalFleetGlobe] Payload AIS descartado por formato inválido.', error);
            return [];
        }
    }

    function getFilteredVessels() {
        if (!window.GlobalStore) return [];
        const centralRadarVessels = getCentralRadarVessels();
        if (centralRadarVessels !== null) return centralRadarVessels;
        if (typeof window.GlobalStore.getFilteredVessels === 'function' && window.GlobalStore.filteredVesselsInitialized) {
            const filtered = window.GlobalStore.getFilteredVessels();
            if (Array.isArray(filtered) && filtered.length > 0) return filtered;
        }
        if (typeof window.getDerivedFilteredAisVessels === 'function') {
            const derived = window.getDerivedFilteredAisVessels();
            if (Array.isArray(derived) && derived.length > 0) return derived;
        }
        if (Array.isArray(window.GlobalStore.nearbyVessels) && window.GlobalStore.nearbyVessels.length > 0) {
            return window.GlobalStore.nearbyVessels;
        }
        if (typeof window.GlobalStore.getRawVessels === 'function') {
            const raw = window.GlobalStore.getRawVessels();
            if (Array.isArray(raw) && raw.length > 0) return raw;
        }
        return window.GlobalStore.rawVessels || window.GlobalStore.vessels || [];
    }

    function getView(key = DEFAULT_KEY) {
        return views.get(key) || null;
    }

    function getContainerSize(container) {
        const bounds = container?.getBoundingClientRect?.() || {};
        return {
            width: Math.max(0, Math.round(bounds.width || container?.clientWidth || 0)),
            height: Math.max(0, Math.round(bounds.height || container?.clientHeight || 0))
        };
    }

    function createFallbackGlobeMaterial() {
        const THREE = window.THREE;
        if (!THREE || typeof THREE.MeshPhongMaterial !== 'function') return null;
        const mat = new THREE.MeshPhongMaterial({
            color: GLOBE_FALLBACK_COLOR,
            shininess: 15,
            specular: new THREE.Color(0x0a1c2a)
        });
        if (mat.bumpScale !== undefined) mat.bumpScale = 0.05;
        return mat;
    }

    function getCameraAltitude(view) {
        const pointOfView = view?.globe?.pointOfView?.();
        return toFiniteNumber(pointOfView?.altitude, view?.initialView?.altitude, INITIAL_VIEW.altitude) || INITIAL_VIEW.altitude;
    }

    function getPortTileUrl(x, y, z) {
        return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
    }

    function setPortDetailActive(view, active) {
        const nextActive = Boolean(active);
        if (!view?.globe || typeof view.globe.globeTileEngineUrl !== 'function' || view.portDetailActive === nextActive) return;
        view.portDetailActive = nextActive;
        view.globe.globeTileEngineUrl(nextActive ? getPortTileUrl : null);
        applyTacticalLabels(view);
        if (view.selectedVessel) {
            updateSelectedMarkerUI(view, view.selectedVessel);
        }
    }

    function configurePortTileEngine(view) {
        const globe = view?.globe;
        const supportsTileUrl = typeof globe?.globeTileEngineUrl === 'function';
        const supportsMaxLevel = typeof globe?.globeTileEngineMaxLevel === 'function';
        window.globalFleetGlobeDiagnostics = {
            ...(window.globalFleetGlobeDiagnostics || {}),
            supportsTileUrl,
            supportsMaxLevel,
        };
        if (!supportsTileUrl) {
            console.warn('[GlobalFleetGlobe] globeTileEngineUrl no está disponible en el runtime cargado.');
            return false;
        }
        if (supportsMaxLevel) globe.globeTileEngineMaxLevel(PORT_TILE_ENGINE_MAX_LEVEL);
        else console.warn('[GlobalFleetGlobe] globeTileEngineMaxLevel no está disponible; se usa el límite nativo.');
        globe.globeTileEngineUrl(null);
        return true;
    }

    function updatePortDetailForAltitude(view, altitude) {
        const normalizedAltitude = toFiniteNumber(altitude);
        if (!Number.isFinite(normalizedAltitude)) return;
        if (!view.portDetailActive && normalizedAltitude <= PORT_DETAIL_ENTER_ALTITUDE) {
            setPortDetailActive(view, true);
        } else if (view.portDetailActive && normalizedAltitude > PORT_DETAIL_EXIT_ALTITUDE) {
            setPortDetailActive(view, false);
        }
    }

    function handleGlobeZoom(view, pointOfView) {
        const altitude = toFiniteNumber(pointOfView?.altitude);
        updatePortDetailForAltitude(view, altitude);
        applyTacticalLabels(view);
        if (view.selectedVessel) {
            updateSelectedMarkerUI(view, view.selectedVessel);
        }
        const detailActive = Boolean(view?.portDetailActive);
        if (Boolean(window?.DEBUG_LOD_LOGS)) {
            console.log('Altitud:', altitude, 'Modo LOD:', detailActive);
        }
    }

    function getCentralRadarVessels() {
        if (!window.GlobalStore) return null;
        if (Array.isArray(window.GlobalStore.matchingVessels)
            && window.GlobalStore.matchingVessels.length > 0) {
            return window.GlobalStore.matchingVessels;
        }
        if (window.GlobalStore.radarSnapshotStatus === 'empty' && window.GlobalStore.radarSnapshotAt) return [];
        return null;
    }

    function getGlobePointLabel(vessel) {
        const name = String(vessel?.name || vessel?.vesselName || 'Buque sin nombre').trim() || 'Buque sin nombre';
        const imo = String(vessel?.imo || '').trim();
        return imo && imo !== 'N/A' ? `${name} · IMO ${imo}` : name;
    }

    function escapeTooltipText(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function getGlobeActiveLanguage() {
        if (typeof window !== 'undefined') {
            if (window.__SEACHARTER_LANG__) {
                const l = String(window.__SEACHARTER_LANG__).toLowerCase().trim();
                if (l.startsWith('en')) return 'en';
                if (l.startsWith('fr')) return 'fr';
                if (l.startsWith('es')) return 'es';
            }
            if (window.GlobalStore?.language) {
                const l = String(window.GlobalStore.language).toLowerCase().trim();
                if (l.startsWith('en')) return 'en';
                if (l.startsWith('fr')) return 'fr';
                if (l.startsWith('es')) return 'es';
            }
        }
        if (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) {
            const l = String(document.documentElement.lang).toLowerCase().trim();
            if (l.startsWith('en')) return 'en';
            if (l.startsWith('fr')) return 'fr';
            if (l.startsWith('es')) return 'es';
        }
        if (typeof localStorage !== 'undefined') {
            const s = localStorage.getItem('seacharter_lang') || localStorage.getItem('rodahmar_lang');
            if (s) {
                const l = String(s).toLowerCase().trim();
                if (l.startsWith('en')) return 'en';
                if (l.startsWith('fr')) return 'fr';
                if (l.startsWith('es')) return 'es';
            }
        }
        return 'es';
    }

    function createVesselMarker(vessel) {
        const anchor = document.createElement('div');
        const view = vesselMarkerViews.get(vessel);
        const isOpen = vessel.statusCategory === 'OPEN' || vessel.commercialStatus === 'OPEN';
        const isOperating = vessel.statusCategory === 'EN_OPERATIVA' || vessel.commercialStatus === 'EN_OPERATIVA' || Boolean(vessel.activeVoyage);
        const isExplicitlyAnchored = vessel.statusCategory === 'FONDEADO'
            || vessel.statusCategory === 'ANCHORED'
            || vessel.commercialStatus === 'FONDEADO'
            || String(vessel.navigationStatus ?? vessel.navStatus ?? '').trim() === '1'
            || /anchor|fondead/i.test(String(vessel.navigationStatus ?? vessel.navStatus ?? ''));
        const isAnchored = isExplicitlyAnchored || (!isOpen && !isOperating && Boolean(vessel.portAnchored));

        let markerColor;
        if (vessel.markerColor || vessel.pinColor) {
            markerColor = vessel.markerColor || vessel.pinColor;
        } else if (isExplicitlyAnchored) {
            markerColor = '#7c3aed';
        } else if (isOpen) {
            markerColor = '#10b981';
        } else if (isOperating) {
            markerColor = '#f59e0b';
        } else if (isAnchored) {
            markerColor = '#7c3aed';
        } else {
            const rawTypeCandidate = vessel.vesselType || vessel.type || vessel.shipType || '';
            markerColor = getSemanticAisColor(rawTypeCandidate);
        }

        const isSelected = Boolean(
            vessel.isActive
            || vessel.isFocused
            || vessel.selected
            || (view && (view.selectedVessel === vessel || findMatchingVessel([vessel], view.selectedVessel)))
            || (window.GlobalStore?.activeVessel && findMatchingVessel([vessel], window.GlobalStore.activeVessel))
        );
        const markerClass = [
            isAnchored ? 'is-owner-anchored is-port-anchored' : (isOpen ? 'is-owner-open' : (isOperating ? 'is-owner-operating' : '')),
            isSelected ? 'is-focused-vessel' : ''
        ].filter(Boolean).join(' ');
        anchor.className = `globe-vessel-anchor ${markerClass}`.trim();
        anchor.setAttribute?.('style', 'background: transparent !important; background-color: transparent !important; border: none !important; box-shadow: none !important; padding: 0 !important;');
        if (anchor.style) {
            anchor.style.background = 'transparent';
            anchor.style.backgroundColor = 'transparent';
            anchor.style.border = 'none';
            anchor.style.boxShadow = 'none';
            anchor.style.padding = '0';
            if (isSelected) {
                anchor.style.zIndex = '99999';
            }
        }

        const elevatedParents = [];
        anchor.addEventListener('mouseenter', () => {
            if (anchor.style) anchor.style.zIndex = '99999';
            let p = anchor.parentElement;
            while (p && p !== view?.container && p !== document.body) {
                if (p.parentElement === view?.container || p.classList?.contains?.('scene-container')) {
                    if (p.style) {
                        p.dataset.prevZIndex = p.style.zIndex || '';
                        p.style.zIndex = '99999';
                        elevatedParents.push(p);
                    }
                    break;
                }
                if (p.style) {
                    p.dataset.prevZIndex = p.style.zIndex || '';
                    p.style.zIndex = '99999';
                    elevatedParents.push(p);
                }
                p = p.parentElement;
            }
        });
        anchor.addEventListener('mouseleave', () => {
            if (anchor.style) anchor.style.zIndex = '';
            while (elevatedParents.length > 0) {
                const el = elevatedParents.pop();
                if (el && el.style) {
                    el.style.zIndex = el.dataset.prevZIndex || '';
                    delete el.dataset.prevZIndex;
                }
            }
        });

        let rawName = vessel.vessel_name || vessel.ShipName || vessel.shipName || vessel.ship_name || vessel.vesselName || vessel.name
            || window.GlobalStore?.activeVessel?.name || window.GlobalStore?.activeVessel?.vesselName || window.activeVessel?.name;
        if (rawName && /^Expediente\s*:/i.test(String(rawName).trim())) {
            const alternative = [
                vessel.vessel_name, vessel.ShipName, vessel.shipName, vessel.ship_name, vessel.vesselName,
                vessel.realVesselName, window.GlobalStore?.activeVessel?.name, window.GlobalStore?.activeVessel?.vesselName,
                window.activeVessel?.name, window.activeVessel?.vesselName
            ].find(n => n && typeof n === 'string' && !/^Expediente\s*:/i.test(n.trim()) && !/^(?:Sin nombre|Buque sin nombre|Sin buque)$/i.test(n.trim()));
            if (alternative) rawName = alternative;
        }

        const rawImo = vessel.imo || vessel.imoNumber || vessel.vesselImo || vessel.imo_number || vessel.cleanImo
            || window.GlobalStore?.activeVessel?.imo || window.GlobalStore?.activeVessel?.imoNumber || window.activeVessel?.imo;
        const cleanImo = rawImo ? String(rawImo).replace(/\D/g, '') : '';
        const imo = (cleanImo.length === 7)
            ? cleanImo
            : (rawImo && rawImo !== 'N/A' && rawImo !== 'N/D' ? String(rawImo).trim() : 'N/D');

        if (rawName && /^Expediente\s*:/i.test(String(rawName).trim()) && cleanImo && window.GlobalStore) {
            const storeMatch = (window.GlobalStore.matchingVessels || window.GlobalStore.rawVessels || window.GlobalStore.vessels || [])
                .find(v => String(v.imo || v.imoNumber || v.imo_number || '').replace(/\D/g, '') === cleanImo && v.vesselName && !/^Expediente\s*:/i.test(String(v.vesselName).trim()));
            if (storeMatch) rawName = storeMatch.vesselName || storeMatch.name;
        }

        const cleanName = rawName && !/^(?:Sin nombre|Buque sin nombre|Sin buque)$/i.test(String(rawName).trim()) ? String(rawName).trim() : '';
        const name = cleanName || (imo !== 'N/D' ? `Buque IMO ${imo}` : 'Buque');

        const latitude = Number(vessel.latitude ?? vessel.lat ?? 0);
        const longitude = Number(vessel.longitude ?? vessel.lng ?? 0);
        const coords = `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`;
        const dwt = vessel.dwt ? `${Number(vessel.dwt).toLocaleString('es-ES')} DWT` : (vessel.dwtRangeLabel || 'N/D');

        const rawType = vessel.vesselType || vessel.type || vessel.shipType || '';
        const readableType = formatAisVesselType(rawType);

        const rawSpeed = vessel.speed ?? vessel.speedKnots ?? vessel.speedOverGround ?? vessel.sog;
        const speedVal = rawSpeed !== null && rawSpeed !== undefined && rawSpeed !== '' ? Number(rawSpeed) : null;
        const speed = Number.isFinite(speedVal) ? speedVal : null;

        const rawHeading = vessel.heading ?? vessel.cog ?? vessel.course ?? vessel.courseOverGround;
        const headingVal = rawHeading !== null && rawHeading !== undefined && rawHeading !== '' ? Number(rawHeading) : null;
        const hasValidHeading = Number.isFinite(headingVal) && headingVal >= 0 && headingVal < 360;
        const headingDegrees = hasValidHeading ? Math.round(headingVal) : 0;

        const isUnderway = (speed !== null && speed > 0.5) || (speed === null && hasValidHeading);
        const semanticColor = getSemanticAisColor(rawType);

        const openPort = vessel.openPort || '';
        const openDate = vessel.openDate || '';
        const voyage = vessel.activeVoyage;
        const destination = vessel.destination || vessel.dest || vessel.current_destination || vessel.currentDestination
            || window.GlobalStore?.activeVessel?.destination || '';

        const safeName = escapeTooltipText(name);
        if (cleanImo && anchor.dataset) anchor.dataset.vesselImo = cleanImo;
        const vesselMmsi = vessel.mmsi || vessel.mmsiNumber || vessel.vesselMmsi;
        if (vesselMmsi && anchor.dataset) anchor.dataset.vesselMmsi = String(vesselMmsi).replace(/\D/g, '');
        if (safeName && anchor.dataset) anchor.dataset.vesselName = safeName.toLowerCase();
        const safeDwt = escapeTooltipText(dwt);
        const safeType = escapeTooltipText(readableType);
        const safeCoords = escapeTooltipText(coords);
        const safeDestination = destination ? escapeTooltipText(destination) : '';
        const speedText = speed !== null ? `${speed.toFixed(1)} kn${hasValidHeading ? ` · ${headingDegrees}°` : ''}` : (hasValidHeading ? `${headingDegrees}°` : '');

        const currentLang = getGlobeActiveLanguage();
        const isEn = currentLang === 'en';

        const statusBadge = isAnchored
            ? `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#f5f3ff;color:#6d28d9;font-size:12px;font-weight:700;border:1px solid #ddd6fe;">${isEn ? 'ANCHORED' : 'FONDEADO'}</span>`
            : (isOpen
                ? '<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#ecfdf5;color:#047857;font-size:12px;font-weight:700;border:1px solid #a7f3d0;">OPEN</span>'
                : (isOperating ? `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#fffbeb;color:#b45309;font-size:12px;font-weight:700;border:1px solid #fde68a;">${isEn ? 'OPERATING' : 'EN OPERATIVA'}</span>` : ''));

        const currentDraught = vessel.current_draught_m ?? vessel.currentDraughtM ?? vessel.currentDraught;
        const maxDraught = vessel.draft_meters ?? vessel.draftMeters ?? vessel.draft;
        const isBallast = vessel.load_condition === 'BALLAST' || vessel.is_ballast || vessel.loadCondition === 'BALLAST';
        const ballastBadge = isBallast
            ? `<span style="display:inline-block;padding:2px 8px;border-radius:4px;background:#ecfdf5;color:#047857;font-size:12px;font-weight:700;border:1px solid #a7f3d0;">${isEn ? 'In Ballast (AIS est.)' : 'En lastre (est. AIS)'}</span>`
            : '';

        let draughtText = '';
        if (currentDraught != null && currentDraught !== '') {
            draughtText = isEn
                ? `AIS ${currentDraught} m / Max ${maxDraught || 'N/A'} m`
                : `AIS ${currentDraught} m / Máx ${maxDraught || 'N/D'} m`;
        } else if (maxDraught != null && maxDraught !== '') {
            draughtText = isEn ? `Max ${maxDraught} m` : `Máx ${maxDraught} m`;
        }

        const markerGraphicSvg = `<g style="transform: rotate(${headingDegrees}deg); transform-origin: 16px 19px; transition: transform 200ms ease-out;">
             <path class="globe-vessel-marker-hull" d="M16 6 C17.8 10 22 17 22 24.5 C22 27.5 19.5 28.5 16 28.5 C12.5 28.5 10 27.5 10 24.5 C10 17 14.2 10 16 6 Z"
                   style="fill: ${markerColor}; stroke: #ffffff; stroke-width: 1.5px; stroke-linejoin: round;"
                   fill="${markerColor}" stroke="#ffffff" stroke-width="1.5" stroke-linejoin="round" />
           </g>`;

        anchor.innerHTML = `
            <div role="button" tabindex="0" class="globe-vessel-marker" style="background: transparent !important; background-color: transparent !important; border: none !important; box-shadow: none !important; padding: 0 !important; cursor: pointer;" aria-label="${safeName} ${isEn ? 'located' : 'localizado'}">
                <span class="globe-vessel-marker-glyph" style="display: block; background: transparent !important; background-color: transparent !important; border: none !important; box-shadow: none !important; padding: 0 !important; filter: drop-shadow(0 1px 3px rgba(0, 0, 0, 0.55));" aria-hidden="true">
                    <svg viewBox="0 0 32 38" fill="none">
                        <g class="globe-vessel-marker-ring" style="display:none;" aria-hidden="true"></g>
                        ${markerGraphicSvg}
                    </svg>
                </span>
                <span class="globe-radar-tooltip" role="tooltip" style="min-width:320px;max-width:380px;padding:16px;box-sizing:border-box;">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
                        <strong style="font-size:16px;font-weight:700;color:#ffffff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${safeName}</strong>
                        ${statusBadge}
                    </div>
                    <div class="globe-tooltip-row" style="display:flex;align-items:center;gap:6px;font-size:13.5px;line-height:1.5;color:#a9c4d8;"><b style="color:#67e8f9;font-weight:700;">IMO:</b> <span>${imo}</span> · <b style="color:#67e8f9;font-weight:700;">DWT:</b> <span>${safeDwt}</span></div>
                    <div class="globe-tooltip-row" style="display:flex;align-items:center;gap:6px;font-size:13.5px;line-height:1.5;color:#a9c4d8;"><b style="color:#67e8f9;font-weight:700;">${isEn ? 'Type:' : 'Tipo:'}</b> <span>${safeType}</span></div>
                    ${(draughtText || ballastBadge) ? `
                    <div class="globe-tooltip-row" style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:13.5px;line-height:1.5;color:#a9c4d8;">
                        <span><b style="color:#67e8f9;font-weight:700;">${isEn ? 'Draft:' : 'Calado:'}</b> ${draughtText || (isEn ? 'N/A' : 'N/D')}</span>
                        ${ballastBadge}
                    </div>` : ''}
                    ${speedText ? `<div class="globe-tooltip-row" style="display:flex;align-items:center;gap:6px;font-size:13.5px;line-height:1.5;color:#a9c4d8;"><b style="color:#67e8f9;font-weight:700;">${isEn ? 'Speed:' : 'Velocidad:'}</b> <span>${speedText}</span></div>` : ''}
                    <div class="globe-tooltip-row" style="display:flex;align-items:center;gap:6px;font-size:13.5px;line-height:1.5;color:#a9c4d8;"><b style="color:#67e8f9;font-weight:700;">${isEn ? 'Destination:' : 'Destino:'}</b> <span>${safeDestination || (isEn ? 'N/A' : 'N/D')}</span></div>
                    ${openPort ? `<div class="globe-tooltip-row" style="display:flex;align-items:center;gap:6px;font-size:13.5px;line-height:1.5;color:#a9c4d8;"><b style="color:#67e8f9;font-weight:700;">${isEn ? 'Open Port:' : 'Puerto Open:'}</b> <span>${openPort} (${openDate || (isEn ? 'Available' : 'Disponible')})</span></div>` : ''}
                    ${voyage ? `<div class="globe-tooltip-row" style="display:flex;align-items:center;gap:6px;font-size:13.5px;line-height:1.5;color:#a9c4d8;"><b style="color:#67e8f9;font-weight:700;">${isEn ? 'Voyage:' : 'Viaje:'}</b> <span>${voyage.contractRef || (isEn ? 'Active' : 'Activo')} (${voyage.polName || ''} ➔ ${voyage.podName || ''})</span></div>` : ''}
                    <div class="globe-tooltip-row" style="display:flex;align-items:center;gap:6px;font-size:13.5px;line-height:1.5;color:#a9c4d8;"><b style="color:#67e8f9;font-weight:700;">${isEn ? 'Position:' : 'Posición:'}</b> <code style="color:#f8fafc;font-size:13px;">${safeCoords}</code></div>
                </span>
            </div>`;
        anchor.addEventListener('click', (event) => {
            if (!event.target?.closest?.('.globe-vessel-marker')) return;
            const currentView = vesselMarkerViews.get(vessel);
            if (currentView) handleVesselClick(currentView, vessel);
        });
        anchor.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                if (!event.target?.closest?.('.globe-vessel-marker')) return;
                event.preventDefault();
                const currentView = vesselMarkerViews.get(vessel);
                if (currentView) handleVesselClick(currentView, vessel);
            }
        });
        if (isSelected) {
            const tooltip = anchor.querySelector('.globe-radar-tooltip');
            if (tooltip) {
                tooltip.style.opacity = '1';
                tooltip.style.pointerEvents = 'auto';
                tooltip.style.transform = 'translate(-50%, 0)';
            }
        }
        return anchor;
    }

    function updateSelectedMarkerUI(view, selectedVessel) {
        if (!view?.container || typeof view.container.querySelectorAll !== 'function') return;
        const cleanImo = normalizeVesselIdentifier(selectedVessel?.imo || selectedVessel?.imoNumber || selectedVessel?.imo_number || selectedVessel?.cleanImo, 7);
        const cleanMmsi = String(selectedVessel?.mmsi || selectedVessel?.mmsiNumber || selectedVessel?.vesselMmsi || '').replace(/\D/g, '');
        const rawName = selectedVessel?.vesselName || selectedVessel?.name || selectedVessel?.vessel_name || '';
        const cleanName = String(rawName).trim().toLowerCase();

        const anchors = view.container.querySelectorAll('.globe-vessel-anchor');
        anchors.forEach((a) => {
            const matchImo = Boolean(cleanImo && a.dataset?.vesselImo === cleanImo);
            const matchMmsi = Boolean(cleanMmsi && a.dataset?.vesselMmsi === cleanMmsi);
            const matchName = Boolean(cleanName && a.dataset?.vesselName === cleanName);
            const isMatch = Boolean(selectedVessel && (matchImo || matchMmsi || matchName));

            const tooltip = a.querySelector?.('.globe-radar-tooltip');
            if (isMatch) {
                a.classList?.add?.('is-focused-vessel');
                if (a.style) a.style.zIndex = '99999';
                if (tooltip?.style) {
                    tooltip.style.opacity = '1';
                    tooltip.style.pointerEvents = 'auto';
                    tooltip.style.transform = 'translate(-50%, 0)';
                }
            } else {
                a.classList?.remove?.('is-focused-vessel');
                if (a.style && a.style.zIndex === '99999') a.style.zIndex = '';
                if (tooltip?.style) {
                    tooltip.style.opacity = '';
                    tooltip.style.pointerEvents = '';
                    tooltip.style.transform = '';
                }
            }
        });
    }

    function resolvePolCoordinates(view) {
        if (view?.key === 'owner') {
            const portLabel = Array.isArray(view?.portLabels)
                ? view.portLabels.find(label => label?.role === 'POL')
                : null;
            if (portLabel) return normalizeRoutePoint(portLabel);
            if (view?.explicitPolCoordinates) return normalizeRoutePoint(view.explicitPolCoordinates);
            return null;
        }

        const portLabel = Array.isArray(view?.portLabels)
            ? view.portLabels.find(label => label?.role === 'POL')
            : null;
        const routeStatePol = window.GlobalStore?.globeRouteState?.ports?.pol;
        const matchingRequestPol = window.GlobalStore?.matchingRequest?.polCoordinates
            || window.GlobalStore?.matchingRequest?.pol_coordinates
            || window.matchingRequest?.polCoordinates
            || window.matchingRequest?.pol_coordinates;
        const candidates = [
            portLabel,
            window.GlobalStore?.polCoordinates,
            window.GlobalStore?.pol_coordinates,
            matchingRequestPol,
            routeStatePol
        ];
        for (const candidate of candidates) {
            const coordinates = normalizeRoutePoint(candidate);
            if (coordinates) return coordinates;
        }
        return null;
    }

    function haversineDistanceNm(origin, destination) {
        const start = normalizeRoutePoint(origin);
        const end = normalizeRoutePoint(destination);
        if (!start || !end) return null;
        const earthRadiusNm = 3440.065;
        const deltaLat = toRadians(end.lat - start.lat);
        const deltaLng = toRadians(end.lng - start.lng);
        const startLat = toRadians(start.lat);
        const endLat = toRadians(end.lat);
        const haversine = Math.sin(deltaLat / 2) ** 2
            + Math.cos(startLat) * Math.cos(endLat) * Math.sin(deltaLng / 2) ** 2;
        return earthRadiusNm * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(Math.max(0, 1 - haversine)));
    }

    function getVesselTacticalMetrics(view, vessel) {
        const scopes = getObjectScopes(vessel);
        const polCoordinates = resolvePolCoordinates(view);
        const explicitDistance = toFiniteNumber(firstValue(scopes, [
            'currentDistanceToLoadPort', 'distanceToPol', 'distanceToPOL', 'distance_to_pol_nm',
            'distance_to_pol', 'distanceNmToPol', 'distance_nm_to_pol'
        ]));
        const distanceNm = Number.isFinite(explicitDistance)
            ? explicitDistance
            : haversineDistanceNm(vessel, polCoordinates);
        const explicitEtaDays = toFiniteNumber(firstValue(scopes, [
            'etaToPolDays', 'estimatedDaysToPol', 'daysToPol', 'eta_days', 'transitDaysToPol'
        ]));
        const explicitEtaHours = toFiniteNumber(firstValue(scopes, [
            'etaToPolHours', 'estimatedHoursToPol', 'hoursToPol', 'eta_hours'
        ]));
        const speedKnots = toFiniteNumber(firstValue(scopes, [
            'speed', 'sog', 'SOG', 'speedOverGround', 'speed_over_ground', 'SpeedOverGround'
        ]));
        let etaDays = Number.isFinite(explicitEtaDays) ? explicitEtaDays : null;
        if (!Number.isFinite(etaDays) && Number.isFinite(explicitEtaHours)) etaDays = explicitEtaHours / 24;
        if (!Number.isFinite(etaDays) && Number.isFinite(distanceNm) && Number.isFinite(speedKnots) && speedKnots > 0.5) {
            etaDays = distanceNm / speedKnots / 24;
        }
        return { polCoordinates, distanceNm, etaDays, speedKnots };
    }

    function formatEtaDays(etaDays) {
        if (!Number.isFinite(etaDays) || etaDays < 0) return 'N/D';
        if (etaDays < 1) return `${Math.max(1, Math.round(etaDays * 24))} h`;
        return `${etaDays.toFixed(etaDays < 10 ? 1 : 0)} d`;
    }

    function getVesselTacticalLabel(view, vessel) {
        const metrics = getVesselTacticalMetrics(view, vessel);
        const name = escapeTooltipText(vessel?.name || vessel?.vesselName || 'Buque sin nombre');
        const distance = Number.isFinite(metrics.distanceNm)
            ? `${Math.round(metrics.distanceNm).toLocaleString('en-US')} NM`
            : 'N/D';
        const heading = Number.isFinite(vessel?.heading)
            ? `${Math.round(vessel.heading)}° ${escapeTooltipText(vessel.headingSource || '')}`.trim()
            : 'N/D';
        const imo = String(vessel?.imo || '').trim();
        const dwt = Number(vessel?.dwt);
        const registry = [
            imo && imo !== 'N/A' ? `IMO ${escapeTooltipText(imo)}` : '',
            Number.isFinite(dwt) && dwt > 0 ? `DWT ${Math.round(dwt).toLocaleString('en-US')}` : ''
        ].filter(Boolean).join(' · ');
        return `<div class="global-fleet-tooltip global-fleet-tooltip--tactical"><strong>${name}</strong>${registry ? `<span>${registry}</span>` : ''}<span>Distancia al POL · ${distance}</span><span>ETA al POL · ${formatEtaDays(metrics.etaDays)}</span><span>Rumbo · ${heading}</span></div>`;
    }

    function createVesselThreeObject(view, vessel) {
        const THREE = window.THREE;
        if (!hasCompatibleThreeNamespace()) return null;
        try {
            const geometry = new THREE.ConeGeometry(VESSEL_VECTOR_RADIUS, VESSEL_VECTOR_LENGTH, VESSEL_VECTOR_SEGMENTS);
            const material = new THREE.MeshStandardMaterial({
                color: COMMERCIAL_VESSEL_COLOR,
                emissive: COMMERCIAL_VESSEL_COLOR,
                emissiveIntensity: 0.34,
                roughness: 0.38,
                metalness: 0.08,
                transparent: true,
                opacity: 0.96,
                depthWrite: true
            });
            const mesh = new THREE.Mesh(geometry, material);
            mesh.scale.set(1, 1, VESSEL_VECTOR_FLAT_SCALE);
            const group = new THREE.Group();
            group.add(mesh);
            group.userData.vessel = vessel;
            updateVesselThreeObject(view, group, vessel);
            return group;
        } catch (error) {
            console.warn('[GlobalFleetGlobe] No se pudo crear el cono direccional.', error);
            return new THREE.Group();
        }
    }

    function updateVesselThreeObject(view, object, vessel) {
        const THREE = window.THREE;
        if (!object || !hasCompatibleThreeNamespace() || typeof view?.globe?.getCoords !== 'function') return object;
        try {
        const centerCoordinates = view.globe.getCoords(vessel.lat, vessel.lng, SURFACE_ALTITUDE);
        const northLatitude = vessel.lat >= 89.95 ? vessel.lat - 0.05 : vessel.lat + 0.05;
        const eastLongitude = vessel.lng >= 179.95 ? vessel.lng - 0.05 : vessel.lng + 0.05;
        const northCoordinates = view.globe.getCoords(northLatitude, vessel.lng, SURFACE_ALTITUDE);
        const eastCoordinates = view.globe.getCoords(vessel.lat, eastLongitude, SURFACE_ALTITUDE);
        const center = new THREE.Vector3(centerCoordinates.x, centerCoordinates.y, centerCoordinates.z);
        const normal = center.clone().normalize();
        const north = new THREE.Vector3(northCoordinates.x, northCoordinates.y, northCoordinates.z)
            .sub(center)
            .projectOnPlane(normal)
            .normalize();
        const east = new THREE.Vector3(eastCoordinates.x, eastCoordinates.y, eastCoordinates.z)
            .sub(center)
            .projectOnPlane(normal)
            .normalize();
        const headingRadians = toRadians(Number.isFinite(vessel.heading) ? vessel.heading : 0);
        const direction = north.multiplyScalar(Math.cos(headingRadians))
            .add(east.multiplyScalar(Math.sin(headingRadians)))
            .normalize();
        const side = direction.clone().cross(normal).normalize();
        const rotationBasis = new THREE.Matrix4().makeBasis(side, direction, normal);
        object.position.copy(center).addScaledVector(normal, VESSEL_VECTOR_SURFACE_OFFSET);
        object.quaternion.setFromRotationMatrix(rotationBasis);
        object.userData.vessel = vessel;
        return object;
        } catch (error) {
            if (window.globalFleetVectorUpdateWarningShown !== true) {
                window.globalFleetVectorUpdateWarningShown = true;
                console.warn('[GlobalFleetGlobe] Se omitió una actualización de rumbo incompatible.', error);
            }
            return object;
        }
    }

    function buildVesselPolArcs(view) {
        const polCoordinates = resolvePolCoordinates(view);
        if (!polCoordinates) return [];
        return (Array.isArray(view?.vessels) ? view.vessels : []).map(vessel => {
            const metrics = getVesselTacticalMetrics(view, vessel);
            return {
                vessel,
                startLat: vessel.lat,
                startLng: vessel.lng,
                endLat: polCoordinates.lat,
                endLng: polCoordinates.lng,
                color: 'rgba(16, 185, 129, 0.38)',
                distanceNm: metrics.distanceNm,
                etaDays: metrics.etaDays
            };
        });
    }

    function applyVesselPolArcs(view) {
        if (!view?.globe || typeof view.globe.arcsData !== 'function') return;
        view.globe.arcsData(typeof buildVesselPolArcs === 'function' ? buildVesselPolArcs(view) : []);
    }

    function handleVesselClick(view, vessel) {
        if (!vessel) return;
        setSelectedVessel(view, vessel);
        setAutoRotate(false, view.key);
        const lat = Number(vessel.originalLatitude ?? vessel.baseLat ?? vessel.lat);
        const lng = Number(vessel.originalLongitude ?? vessel.baseLng ?? vessel.lng);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
            focusCoordinates(lat, lng, view.key, VESSEL_FOCUS_ALTITUDE, VESSEL_FOCUS_DURATION_MS, { isVesselFocus: true });
        }
        if (typeof window.dispatchEvent === 'function') {
            window.dispatchEvent(new CustomEvent('owner-vessel:selected', { detail: { vessel } }));
        }
        if (typeof window.selectShip === 'function') {
            window.selectShip(
                vessel.vesselName,
                vessel.mmsi,
                lat,
                lng,
                vessel.imo,
                vessel.destination
            );
        }
    }

    function safeVesselTacticalLabel(view, vessel) {
        try {
            return getVesselTacticalLabel(view, vessel);
        } catch (error) {
            if (window.globalFleetTooltipWarningShown !== true) {
                window.globalFleetTooltipWarningShown = true;
                console.warn('[GlobalFleetGlobe] Tooltip táctico degradado a texto seguro.', error);
            }
            return escapeTooltipText(vessel?.name || vessel?.vesselName || 'Buque sin nombre');
        }
    }

    function hasCompatibleThreeNamespace() {
        const THREE = window.THREE;
        return Boolean(THREE
            && typeof THREE.ConeGeometry === 'function'
            && typeof THREE.MeshStandardMaterial === 'function'
            && typeof THREE.Mesh === 'function'
            && typeof THREE.Group === 'function'
            && typeof THREE.Vector3 === 'function'
            && typeof THREE.Matrix4 === 'function');
    }

    function configureVesselHtmlLayer(view) {
        if (!view?.globe) return false;
        view.renderMode = 'html';
        view.vectorFallbackReason = null;
        view.globe.customLayerData?.([]);
        view.globe
            .pointsData([])
            .htmlElementsData([])
            .htmlLat((vessel) => Number(vessel.latitude ?? vessel.lat ?? 0))
            .htmlLng((vessel) => Number(vessel.longitude ?? vessel.lng ?? 0))
            .htmlAltitude(() => SURFACE_ALTITUDE)
            .htmlTransitionDuration(0)
            .htmlElement(createVesselMarker);
        return true;
    }

    function configureVesselVectorLayer(view) {
        if (!view?.globe || !hasCompatibleThreeNamespace()) return false;
        try {
            view.renderMode = 'vectors';
            view.vectorFallbackReason = null;
            view.globe.pointsData?.([]);
            view.globe
                .customThreeObject((vessel) => createVesselThreeObject(view, vessel))
                .customThreeObjectUpdate((object, vessel) => updateVesselThreeObject(view, object, vessel))
                .customLayerLabel((vessel) => safeVesselTacticalLabel(view, vessel))
                .onCustomLayerHover((vessel) => {
                    view.hoveredVessel = vessel || null;
                    view.container.style.cursor = vessel ? 'pointer' : 'grab';
                })
                .onCustomLayerClick((vessel) => handleVesselClick(view, vessel))
                .customLayerData([]);
            return true;
        } catch (error) {
            console.warn('[GlobalFleetGlobe] Capa Three.js no compatible; se activa el fallback WebGL.', error);
            view.renderMode = 'points';
            view.vectorFallbackReason = 'three-layer-configuration-error';
            return false;
        }
    }

    function renderVesselLayer(view, vessels) {
        if (!view?.globe) return 'unmounted';
        vessels.forEach((vessel) => vesselMarkerViews.set(vessel, view));
        view.globe.pointsData([]).htmlElementsData(vessels);
        return 'html';
    }

    function getTacticalLabels(view) {
        const rawLabels = Array.isArray(view?.portLabels) ? view.portLabels : [];
        const alt = getCameraAltitude(view);
        // Escalado dinámico para mantener un tamaño compacto en píxeles al pasar a vista 2D (alt <= 0.58 down to 0.04):
        // En vista 3D orbital (alt >= 1.8) se usa el tamaño base (~1.05).
        // Al acercar la cámara a la superficie (2D), se reduce la escala angular para que
        // las etiquetas de ruta (POD, POL, LASTRE) no crezcan desproporcionadamente en pantalla.
        const scale = Math.max(0.02, Math.min(1.0, alt / 1.8));
        return rawLabels.filter((label) =>
            label &&
            typeof label === 'object' &&
            Number.isFinite(Number(label.lat)) &&
            Number.isFinite(Number(label.lng)) &&
            typeof label.text === 'string' &&
            label.text.trim().length > 0
        ).map((label) => {
            const baseSize = Number(label.baseSize ?? label.size ?? 1.05);
            const baseDotRadius = Number(label.baseDotRadius ?? label.dotRadius ?? 0.32);
            return {
                ...label,
                lat: Number(label.lat),
                lng: Number(label.lng),
                altitude: Number.isFinite(Number(label.altitude)) ? Number(label.altitude) : 0.018,
                size: Math.max(0.018, baseSize * scale),
                dotRadius: Math.max(0.006, baseDotRadius * scale)
            };
        });
    }

    function applyTacticalLabels(view) {
        if (!view?.globe || typeof view.globe.labelsData !== 'function') return;
        try {
            view.globe.labelsData(getTacticalLabels(view));
        } catch (error) {
            console.warn('[GlobalFleetGlobe] Error al aplicar labelsData en globo:', error);
        }
    }

    function normalizeRoutePoint(point) {
        const lat = toFiniteNumber(point?.lat, point?.latitude, point?.Latitude, Array.isArray(point) ? point[0] : null);
        const lng = toFiniteNumber(point?.lng, point?.lon, point?.longitude, point?.Longitude, Array.isArray(point) ? point[1] : null);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
        return { lat, lng };
    }

    function toRadians(value) {
        return value * Math.PI / 180;
    }

    function toDegrees(value) {
        return value * 180 / Math.PI;
    }

    function interpolateGreatCircle(origin, destination, steps = 128) {
        const start = normalizeRoutePoint(origin);
        const end = normalizeRoutePoint(destination);
        if (!start || !end) return [];
        const startLat = toRadians(start.lat);
        const startLng = toRadians(start.lng);
        const endLat = toRadians(end.lat);
        const endLng = toRadians(end.lng);
        const angularDistance = 2 * Math.asin(Math.sqrt(
            Math.sin((endLat - startLat) / 2) ** 2
            + Math.cos(startLat) * Math.cos(endLat) * Math.sin((endLng - startLng) / 2) ** 2
        ));
        if (!Number.isFinite(angularDistance) || angularDistance < 0.000001) return [start, end];
        const denominator = Math.sin(angularDistance);
        return Array.from({ length: steps + 1 }, (_, index) => {
            const fraction = index / steps;
            const startWeight = Math.sin((1 - fraction) * angularDistance) / denominator;
            const endWeight = Math.sin(fraction * angularDistance) / denominator;
            const x = startWeight * Math.cos(startLat) * Math.cos(startLng) + endWeight * Math.cos(endLat) * Math.cos(endLng);
            const y = startWeight * Math.cos(startLat) * Math.sin(startLng) + endWeight * Math.cos(endLat) * Math.sin(endLng);
            const z = startWeight * Math.sin(startLat) + endWeight * Math.sin(endLat);
            return { lat: toDegrees(Math.atan2(z, Math.sqrt(x * x + y * y))), lng: toDegrees(Math.atan2(y, x)) };
        });
    }

    function prepareRoutePoints(route, origin, destination) {
        const supplied = (Array.isArray(route?.coordinates) ? route.coordinates : Array.isArray(route) ? route : [])
            .map(normalizeRoutePoint)
            .filter(Boolean);
        return supplied.length > 2 ? supplied : interpolateGreatCircle(origin, destination);
    }

    function simplifyMaritimePath(points) {
        if (!PATH_STYLE.simplify || points.length <= 720) return points;
        const stride = Math.ceil(points.length / 720);
        const simplified = points.filter((_, index) => index % stride === 0);
        if (simplified[simplified.length - 1] !== points[points.length - 1]) simplified.push(points[points.length - 1]);
        return simplified;
    }

    function createPortLabel(role, port, explicitName = '') {
        const coordinates = normalizeRoutePoint(port);
        if (!coordinates) return null;
        const rawName = String(explicitName || port?.name || port?.portName || '').trim();
        if (role === 'LASTRE' && (!rawName || rawName.toUpperCase().includes('TBA') || (coordinates.lat === 0 && coordinates.lng === 0))) return null;
        const name = rawName || (role === 'POL' ? 'ORIGEN' : 'DESTINO');
        return {
            ...coordinates,
            type: 'port',
            role,
            text: (role === 'LASTRE' && /^POS\s*-\s*/i.test(name)) || (role === 'POL' && /^POL\s*-\s*/i.test(name))
                ? name
                : role + ' · ' + name,
            rotation: 0,
            altitude: 0.018,
            size: 1.05,
            baseSize: 1.05,
            dotRadius: 0.32,
            baseDotRadius: 0.32
        };
    }

    function applyRoutes(view) {
        if (!view?.globe || typeof view.globe.pathsData !== 'function') return;
        const rawPaths = Array.isArray(view.routePaths) ? view.routePaths : [];
        const renderableRoutePaths = rawPaths.map((path) => {
            const rawPoints = Array.isArray(path)
                ? path
                : (Array.isArray(path?.points) ? path.points : (Array.isArray(path?.coordinates) ? path.coordinates : []));
            const sanitizedPoints = rawPoints
                .map(normalizeRoutePoint)
                .filter((pt) => pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lng));
            if (sanitizedPoints.length < 2) return null;
            sanitizedPoints.routeType = path.routeType || 'laden';
            sanitizedPoints.ballastPortName = String(path.ballastPortName || '').trim();
            return sanitizedPoints;
        }).filter(Boolean).filter((coordinates) => {
            if (coordinates?.routeType !== 'ballast') return true;
            const ballastPortName = String(coordinates?.ballastPortName || '').trim().toUpperCase();
            const origin = coordinates?.[0];
            const originLatitude = Number(Array.isArray(origin) ? origin[0] : origin?.lat);
            const originLongitude = Number(Array.isArray(origin) ? origin[1] : origin?.lng);
            const originIsZero = origin === 0 || (originLatitude === 0 && originLongitude === 0);
            return Boolean(ballastPortName) && !ballastPortName.includes('TBA') && !originIsZero;
        });

        const rawLabels = getTacticalLabels(view);
        const validLabels = (Array.isArray(rawLabels) ? rawLabels : []).filter((label) =>
            label &&
            typeof label === 'object' &&
            Number.isFinite(Number(label.lat)) &&
            Number.isFinite(Number(label.lng)) &&
            typeof label.text === 'string' &&
            label.text.trim().length > 0
        ).map((label) => ({
            ...label,
            lat: Number(label.lat),
            lng: Number(label.lng),
            altitude: Number.isFinite(Number(label.altitude)) ? Number(label.altitude) : 0.018,
            size: Number.isFinite(Number(label.size)) ? Number(label.size) : 1.05,
            dotRadius: Number.isFinite(Number(label.dotRadius)) ? Number(label.dotRadius) : 0.32
        }));

        try {
            view.globe
                .pathPoints((d) => Array.isArray(d) ? d : (d?.points || []))
                .pathPointLat((pt) => {
                    const lat = Number(pt?.lat ?? pt?.latitude ?? (Array.isArray(pt) ? pt[0] : 0));
                    return Number.isFinite(lat) ? lat : 0;
                })
                .pathPointLng((pt) => {
                    const lng = Number(pt?.lng ?? pt?.lon ?? pt?.longitude ?? (Array.isArray(pt) ? pt[1] : 0));
                    return Number.isFinite(lng) ? lng : 0;
                })
                .pathPointAlt(() => 0.016)
                .pathColor((coordinates) => coordinates?.routeType === 'ballast' ? BALLAST_PATH_COLOR : PATH_STYLE.color)
                .pathStroke(() => PATH_STYLE.width)
                .pathTransitionDuration(0)
                .pathsData(renderableRoutePaths);
        } catch (error) {
            console.warn('[GlobalFleetGlobe] Error al aplicar pathsData en globo:', error);
        }

        try {
            view.globe
                .labelLat((l) => Number(l?.lat ?? 0))
                .labelLng((l) => Number(l?.lng ?? 0))
                .labelText((l) => String(l?.text ?? ''))
                .labelAltitude((l) => Number(l?.altitude ?? 0.018))
                .labelSize((l) => Number(l?.size ?? 1.05))
                .labelDotRadius((l) => Number(l?.dotRadius ?? 0.32))
                .labelsTransitionDuration(0)
                .labelsData(validLabels);
        } catch (error) {
            console.warn('[GlobalFleetGlobe] Error al aplicar labelsData en globo:', error);
        }

        try {
            view.globe.arcsData(typeof buildVesselPolArcs === 'function' ? buildVesselPolArcs(view) : []);
        } catch (error) {
            console.warn('[GlobalFleetGlobe] Error al aplicar arcsData en globo:', error);
        }
    }

    function saveGlobalRouteState(ports, routePaths, ballastPortName = '') {
        if (!window.GlobalStore) window.GlobalStore = {};
        if (!routePaths.length) return;
        window.GlobalStore.globeRouteState = {
            ports: { ballast: ports?.ballast || null, pol: ports?.pol || null, pod: ports?.pod || null },
            ballastPortName: String(ballastPortName || ports?.ballast?.name || '').trim(),
            routeTypes: routePaths.map((coordinates) => coordinates.routeType || 'laden'),
            paths: routePaths.map((coordinates) => coordinates.map((point) => ({ ...point })))
        };
    }

    function restoreGlobalRouteState(view) {
        const state = window.GlobalStore?.globeRouteState;
        const storedPaths = Array.isArray(state?.paths)
            ? state.paths.map((path) => Array.isArray(path) ? path.map(normalizeRoutePoint).filter(Boolean) : []).filter((path) => path.length > 1)
            : [];
        if (!storedPaths.length) return;
        storedPaths.forEach((path, index) => {
            path.routeType = state.routeTypes?.[index] || 'laden';
            if (path.routeType === 'ballast') path.ballastPortName = String(state?.ballastPortName || state?.ports?.ballast?.name || '').trim();
        });
        view.routePaths = storedPaths;
        view.portLabels = [createPortLabel('LASTRE', state?.ports?.ballast, state?.ballastPortName), createPortLabel('POL', state?.ports?.pol), createPortLabel('POD', state?.ports?.pod)].filter(Boolean);
        applyRoutes(view);
    }

    function resolve2dMap(view, key) {
        if (view?.leafletMap) return view.leafletMap;
        if (view?.map && typeof view.map.getZoom === 'function') return view.map;
        if (view?.leaflet && typeof view.leaflet.getZoom === 'function') return view.leaflet;
        if (view?.adapter && view.adapter.seaCharterEngine?.includes('leaflet')) return view.adapter;
        if (key === 'density' && typeof window !== 'undefined') {
            const candidate = window.mapaAIS || window.mapAIS || window.aisMap || window.map;
            if (candidate && typeof candidate.getZoom === 'function' && typeof (candidate.flyTo || candidate.setView) === 'function') {
                return candidate;
            }
        }
        return null;
    }

    function focusCoordinates(lat, lng, key = 'density', altitude = FOCUS_ALTITUDE, duration = CAMERA_TRANSITION_MS, options = {}) {
        const view = getView(key) || getView(DEFAULT_KEY);
        const normalized = normalizeRoutePoint({ lat, lng });
        if (!normalized) return false;

        const targetLat = normalized.lat;
        const targetLng = normalized.lng;

        // Modo mapa 2D (Leaflet / tiles OSM)
        const map2d = resolve2dMap(view, key);
        if (map2d && (!view?.globe || view?.isFallback)) {
            let maxSafeZoom = 17;
            if (typeof map2d.getMaxZoom === 'function') {
                const mapMax = map2d.getMaxZoom();
                if (Number.isFinite(mapMax)) maxSafeZoom = Math.min(mapMax, 17);
            }
            if (typeof map2d.eachLayer === 'function') {
                try {
                    map2d.eachLayer((layer) => {
                        if (layer?.options?.maxNativeZoom && Number.isFinite(layer.options.maxNativeZoom)) {
                            maxSafeZoom = Math.min(maxSafeZoom, layer.options.maxNativeZoom);
                        }
                    });
                } catch (_) {}
            }
            const currentZoom = typeof map2d.getZoom === 'function' ? (map2d.getZoom() || 0) : 0;
            const isVesselZoom = Boolean(options?.isVesselFocus || (altitude <= 0.1));
            const targetZoom = isVesselZoom ? Math.max(currentZoom, maxSafeZoom) : (options?.zoom ?? altitudeToZoom(altitude));
            const animDuration = (duration || CAMERA_TRANSITION_MS) / 1000;
            if (typeof map2d.flyTo === 'function') {
                map2d.flyTo([targetLat, targetLng], targetZoom, { duration: animDuration, animate: true });
            } else if (typeof map2d.setView === 'function') {
                map2d.setView([targetLat, targetLng], targetZoom, { animate: true });
            }
            return true;
        }

        if (!view || !view.globe) return false;

        // Modo Globo 3D:
        const currentAltitude = getCameraAltitude(view);
        let targetAltitude = altitude;
        if (options?.isVesselFocus || altitude <= 0.1) {
            const safeCurrentAltitude = (Number.isFinite(currentAltitude) && currentAltitude > 0.005) ? currentAltitude : FOCUS_ALTITUDE;
            targetAltitude = Math.min(safeCurrentAltitude, VESSEL_FOCUS_ALTITUDE);
        }
        const animDuration = duration ?? (options?.isVesselFocus ? VESSEL_FOCUS_DURATION_MS : CAMERA_TRANSITION_MS);
        view.globe.pointOfView({ ...normalized, altitude: targetAltitude }, animDuration);
        return true;
    }

    function findMatchingVessel(vessels, normalized) {
        if (!normalized) return null;
        const normalizedImo = String(normalized.imo || '').replace(/\D/g, '');
        const normalizedMmsi = String(normalized.mmsi || '').replace(/\D/g, '');
        const normalizedName = String(normalized.vesselName || '').trim().toLowerCase();
        return vessels.find(candidate => {
            const candidateImo = String(candidate.imo || '').replace(/\D/g, '');
            const candidateMmsi = String(candidate.mmsi || '').replace(/\D/g, '');
            const candidateName = String(candidate.vesselName || '').trim().toLowerCase();
            return (normalizedImo && normalizedImo === candidateImo)
                || (normalizedMmsi && normalizedMmsi === candidateMmsi)
                || (normalizedName && normalizedName === candidateName)
                || (Math.abs(candidate.lat - normalized.lat) < 0.0001 && Math.abs(candidate.lng - normalized.lng) < 0.0001);
        }) || null;
    }

    function getVesselIdentity(vessel) {
        if (!vessel) return null;
        const imo = String(vessel.imo || '').replace(/\D/g, '');
        const mmsi = String(vessel.mmsi || '').replace(/\D/g, '');
        return imo || mmsi ? { imo, mmsi } : null;
    }

    function setSelectedVessel(view, vessel) {
        view.selectedVessel = vessel || null;
        view.selectedVesselIdentity = getVesselIdentity(vessel);
        updateSelectedMarkerUI(view, vessel);
    }

    function selectVessel(vessel, key = 'density') {
        const normalized = normalizeVessel(vessel);
        const view = getView(key) || getView(DEFAULT_KEY);
        if (!normalized || !view) return false;
        let matched = findMatchingVessel(view.vessels, normalized);
        if (!matched && isRenderableVesselPoint(normalized)) {
            view.vessels = [normalized, ...(view.vessels || [])];
            renderVesselLayer(view, view.vessels);
            matched = normalized;
        }
        view.selectedVessel = matched || normalized;
        view.selectedVesselIdentity = getVesselIdentity(normalized);
        updateSelectedMarkerUI(view, view.selectedVessel);
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => updateSelectedMarkerUI(view, view.selectedVessel));
        }
        applyTacticalLabels(view);
        return Boolean(view.selectedVessel);
    }

    function focusVessel(vessel, key = 'density') {
        const normalized = normalizeVessel(vessel);
        const view = getView(key) || getView(DEFAULT_KEY);
        if (!normalized || !view) return false;
        selectVessel(normalized, key);
        return focusCoordinates(normalized.originalLatitude, normalized.originalLongitude, key, VESSEL_FOCUS_ALTITUDE, VESSEL_FOCUS_DURATION_MS, { isVesselFocus: true });
    }

    function focusActiveVessel(vessel, key = 'density') {
        const normalized = normalizeVessel(vessel);
        const view = getView(key) || getView(DEFAULT_KEY);
        if (!normalized || !view) return false;
        selectVessel(normalized, view.key);
        setAutoRotate(false, view.key);
        if (view.key === 'tracking') {
            view.globe.pointOfView({
                lat: normalized.originalLatitude,
                lng: normalized.originalLongitude,
                altitude: TRACKING_VESSEL_FOCUS_ALTITUDE
            }, TRACKING_VESSEL_TRANSITION_MS);
            return true;
        }
        const currentAltitude = getCameraAltitude(view);
        const safeCurrentAltitude = (Number.isFinite(currentAltitude) && currentAltitude > 0.005) ? currentAltitude : FOCUS_ALTITUDE;
        const targetAltitude = Math.min(safeCurrentAltitude, VESSEL_FOCUS_ALTITUDE);
        view.globe?.pointOfView?.({
            lat: normalized.originalLatitude,
            lng: normalized.originalLongitude,
            altitude: targetAltitude
        }, VESSEL_FOCUS_DURATION_MS);
        return true;
    }

    function getScreenCoordinates(lat, lng, key = 'density', altitude = SURFACE_ALTITUDE) {
        const view = getView(key) || getView(DEFAULT_KEY);
        const normalized = normalizeRoutePoint({ lat, lng });
        if (!view || !normalized || typeof view.globe?.getScreenCoords !== 'function') return null;
        const coordinates = view.globe.getScreenCoords(normalized.lat, normalized.lng, altitude);
        return Number.isFinite(Number(coordinates?.x)) && Number.isFinite(Number(coordinates?.y))
            ? { x: Number(coordinates.x), y: Number(coordinates.y) }
            : null;
    }

    function focusFirstVessel(view) {
        if (!view.focusFirstVesselEnabled || view.hasFocusedVessel || !view.vessels.length) return;
        view.hasFocusedVessel = true;
        focusCoordinates(view.vessels[0].lat, view.vessels[0].lng, view.key, FOCUS_ALTITUDE, CAMERA_TRANSITION_MS);
    }

    function updateVessels(_vessels, key = DEFAULT_KEY) {
        const view = getView(key);
        if (!view) return [];
        const previousVessels = Array.isArray(view.vessels) ? view.vessels.slice() : [];
        view.hoveredVessel = null;
        const selectedVessel = view.selectedVesselIdentity || view.selectedVessel;
        const hasExplicitVessels = _vessels !== null && _vessels !== undefined;
        const centralRadarVessels = getCentralRadarVessels();
        const requestedVessels = hasExplicitVessels ? _vessels : getFilteredVessels();
        let prepared = prepareVessels(
            !hasExplicitVessels && Array.isArray(centralRadarVessels) ? centralRadarVessels : requestedVessels,
            getCameraAltitude(view)
        );
        const persistentVessel = window.localizedBrokerVessel || window.lastLocatedVessel || view.selectedVessel;
        if (persistentVessel) {
            const normalizedPersistent = normalizeVessel(persistentVessel);
            if (normalizedPersistent && isRenderableVesselPoint(normalizedPersistent)) {
                const alreadyPresent = findMatchingVessel(prepared, normalizedPersistent);
                if (!alreadyPresent) {
                    prepared.unshift(normalizedPersistent);
                }
            }
        }
        view.vessels = prepared;
        view.selectedVessel = findMatchingVessel(view.vessels, selectedVessel) || (persistentVessel ? normalizeVessel(persistentVessel) : null);
        try {
            view.lastVesselRenderMode = renderVesselLayer(view, view.vessels);
            applyVesselPolArcs(view);
            applyTacticalLabels(view);
        } catch (error) {
            console.error('[GlobalFleetGlobe] Error al renderizar marcadores de buques; se conserva el último snapshot válido:', error);
            view.vessels = previousVessels;
            try {
                view.lastVesselRenderMode = renderVesselLayer(view, previousVessels);
                applyVesselPolArcs(view);
                applyTacticalLabels(view);
            } catch (_) {}
        }
        window.globalFleetGlobeLastRender = {
            key,
            vesselCount: view.vessels.length,
            renderedAt: Date.now(),
            status: view.vessels.length > 0 ? 'rendered' : 'empty-safe',
            renderMode: view.lastVesselRenderMode || view.renderMode || 'points',
            vectorFallbackReason: view.vectorFallbackReason || null
        };
        focusFirstVessel(view);
        return view.vessels;
    }

    function fitRoute(view) {
        if (!view?.globe || typeof view.globe.pointOfView !== 'function') return;
        const validPaths = (view.routePaths || []).filter((path) => Array.isArray(path) && path.length >= 2);
        const points = validPaths.flat().filter((pt) => pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lng));
        if (!points.length) return;
        const center = points[Math.floor(points.length / 2)];
        if (!center || !Number.isFinite(center.lat) || !Number.isFinite(center.lng)) return;
        let minLat = center.lat;
        let maxLat = center.lat;
        for (let i = 0; i < points.length; i++) {
            const lat = points[i].lat;
            if (lat < minLat) minLat = lat;
            if (lat > maxLat) maxLat = lat;
        }
        const latSpan = Math.abs(maxLat - minLat);
        const altitude = Math.min(2.8, Math.max(1.8, 2.0 + latSpan / 60));
        try {
            view.globe.pointOfView({ lat: center.lat, lng: center.lng, altitude }, CAMERA_TRANSITION_MS);
        } catch (_) {}
    }

    function clearRoute(key = null) {
        const targetViews = key && key !== 'all' ? [getView(key)].filter(Boolean) : Array.from(views.values());
        targetViews.forEach((view) => {
            view.routePaths = [];
            view.portLabels = [];
            view.selectedVessel = null;
            view.hoveredVessel = null;
            if (view.globe) {
                try { view.globe.pathsData([]); } catch (_) {}
                try { view.globe.labelsData([]); } catch (_) {}
                try { view.globe.arcsData([]); } catch (_) {}
            }
        });
        if (!key || key === DEFAULT_KEY || key === 'all') {
            if (window.GlobalStore) {
                delete window.GlobalStore.globeRouteState;
                delete window.GlobalStore.polCoordinates;
                delete window.GlobalStore.pol_coordinates;
                delete window.GlobalStore.matchingRequest;
            }
        }
    }

    function setRouteSegments(ports, key = DEFAULT_KEY, options = {}, routes = {}) {
        const view = getView(key);
        if (!view) return [];

        if (!ports || (!ports.pol && !ports.pod && !ports.ballast && (!routes || (!routes.laden && !routes.ballast)))) {
            view.routePaths = [];
            view.portLabels = [];
            if (options?.persist !== false && window.GlobalStore && (!key || key === DEFAULT_KEY)) {
                delete window.GlobalStore.globeRouteState;
            }
            applyRoutes(view);
            return [];
        }

        let ballast = normalizeRoutePoint(ports?.ballast);
        let pol = normalizeRoutePoint(ports?.pol);
        let pod = normalizeRoutePoint(ports?.pod);

        if (!pol && routes?.laden) {
            const ladenCoords = Array.isArray(routes.laden?.coordinates)
                ? routes.laden.coordinates
                : (Array.isArray(routes.laden) ? routes.laden : []);
            if (ladenCoords.length > 0) pol = normalizeRoutePoint(ladenCoords[0]);
            if (!pod && ladenCoords.length > 1) pod = normalizeRoutePoint(ladenCoords[ladenCoords.length - 1]);
        }

        const ballastPath = ballast && pol ? simplifyMaritimePath(prepareRoutePoints(routes?.ballast, ballast, pol)) : [];
        const maritimePath = pol && pod ? simplifyMaritimePath(prepareRoutePoints(routes?.laden, pol, pod)) : [];
        if (ballastPath.length > 1) {
            ballastPath.routeType = 'ballast';
            ballastPath.ballastPortName = String(options?.ballastPortName || ports?.ballast?.name || '').trim();
        }
        if (maritimePath.length > 1) maritimePath.routeType = 'laden';
        view.routePaths = [ballastPath, maritimePath].filter((path) => Array.isArray(path) && path.length > 1);
        view.portLabels = [
            createPortLabel('LASTRE', ports?.ballast || (ballastPath.length > 1 ? ballastPath[0] : null), options?.ballastPortName),
            createPortLabel('POL', ports?.pol || pol),
            createPortLabel('POD', ports?.pod || pod)
        ].filter(Boolean);
        if (options?.persist !== false) saveGlobalRouteState(ports, view.routePaths, options?.ballastPortName);
        applyRoutes(view);
        if (view.routePaths.length) setAutoRotate(false, key);
        if (view.routePaths.length && options.focus !== false && !window.lastLocatedFromBrokerDesk) fitRoute(view);
        return view.routePaths;
    }

    function setRoute(pol, pod, key = DEFAULT_KEY, options = {}) {
        return setRouteSegments({ pol, pod }, key, options);
    }

    function setRouteResult(result, key = DEFAULT_KEY, options = {}) {
        if (!result) return [];
        const rawCoords = result?.coordinates || result?.ports || {};
        const ballastPort = typeof result?.portBallast === 'string'
            ? result.portBallast.trim()
            : String(result?.ballastPortName || rawCoords?.ballast?.name || '').trim();
        const hasBallastPort = (ballastPort !== '' && ballastPort !== 'TBA') || (Boolean(rawCoords?.ballast) && ballastPort !== 'TBA');
        const coordinates = hasBallastPort
            ? rawCoords
            : { ...rawCoords, ballast: null };
        let rawRoutes = result?.routes;
        if (!rawRoutes && Array.isArray(result?.paths)) {
            const rTypes = Array.isArray(result.routeTypes) ? result.routeTypes : [];
            const ballastIdx = result.paths.findIndex((p, idx) => p?.routeType === 'ballast' || rTypes[idx] === 'ballast');
            const ladenIdx = result.paths.findIndex((p, idx) => p?.routeType === 'laden' || rTypes[idx] === 'laden');
            rawRoutes = {
                ballast: ballastIdx >= 0 ? result.paths[ballastIdx] : null,
                laden: ladenIdx >= 0 ? result.paths[ladenIdx] : (result.paths[0] || null)
            };
        } else if (!rawRoutes) {
            rawRoutes = {};
        }
        const routes = hasBallastPort
            ? rawRoutes
            : { ...rawRoutes, ballast: null };
        const effectiveBallastPortName = ballastPort || rawCoords?.ballast?.name || 'LASTRE';
        return setRouteSegments(coordinates, key, { ...options, ballastPortName: effectiveBallastPortName }, routes);
    }

    function isViewVisible(view) {
        return Boolean(view?.container?.isConnected && view.container.getClientRects().length);
    }

    function resize(key = DEFAULT_KEY) {
        const view = getView(key);
        if (!view || view.resizeFrameId) return;
        if (!view.globe) return;
        view.resizeFrameId = requestAnimationFrame(() => {
            view.resizeFrameId = null;
            if (!isViewVisible(view) || !view.globe || typeof view.globe.width !== 'function') return;
            const size = getContainerSize(view.container);
            if (size.width <= 1 || size.height <= 1) return;
            if (view.pendingVesselSync) {
                view.pendingVesselSync = false;
                updateVessels(null, key);
            }
            if (size.width === view.lastWidth && size.height === view.lastHeight) return;
            view.lastWidth = size.width;
            view.lastHeight = size.height;
            view.globe.width(size.width).height(size.height);
        });
    }

    function updateAutoRotateControl(view) {
        const button = view?.rotationButton;
        if (!button) return;
        const isActive = Boolean(view.autoRotate);
        button.dataset.state = isActive ? 'playing' : 'paused';
        button.classList.toggle('is-active', isActive);
        button.setAttribute('aria-pressed', String(isActive));
        button.setAttribute('aria-label', isActive ? 'Pausar rotación automática' : 'Reanudar rotación automática');
        button.title = isActive ? 'Pausar rotación' : 'Reanudar rotación';
    }

    function createAutoRotateControl(view) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'global-fleet-rotation-toggle';
        button.innerHTML = '<span class="global-fleet-rotation-toggle__icon" aria-hidden="true"><svg class="global-fleet-rotation-toggle__pause" viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg><svg class="global-fleet-rotation-toggle__play" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span><span class="global-fleet-rotation-toggle__text">Rotación</span>';
        view.handleRotationToggle = (event) => {
            event.preventDefault();
            event.stopPropagation();
            toggleAutoRotate(view.key);
        };
        view.handleRotationControlPointerDown = (event) => event.stopPropagation();
        button.addEventListener('click', view.handleRotationToggle);
        button.addEventListener('pointerdown', view.handleRotationControlPointerDown);
        view.rotationButton = button;
        view.container.appendChild(button);
        updateAutoRotateControl(view);
    }

    function resetCamera(key = DEFAULT_KEY) {
        const view = getView(key);
        if (!view) return false;
        view.globe.pointOfView(view.initialView || INITIAL_VIEW, CAMERA_TRANSITION_MS);
        setAutoRotate(false, key);
        return true;
    }

    function setAutoRotate(enabled, key = DEFAULT_KEY, speed = 0.8) {
        const view = getView(key);
        if (!view) return false;
        const shouldRotate = Boolean(enabled);
        view.autoRotate = shouldRotate;
        if (view.controls) {
            view.controls.autoRotate = shouldRotate;
            if (typeof speed === 'number') {
                view.controls.autoRotateSpeed = speed;
            }
            view.controls.update?.();
        }
        updateAutoRotateControl(view);
        return view.autoRotate;
    }

    function updateControls(key = DEFAULT_KEY) {
        const view = getView(key);
        if (view?.controls?.update) {
            view.controls.update();
            return true;
        }
        return false;
    }

    function toggleAutoRotate(key = DEFAULT_KEY) {
        const view = getView(key);
        return view ? setAutoRotate(!view.autoRotate, key) : false;
    }

    function zoomToAltitude(zoom) {
        const z = Number(zoom);
        if (!Number.isFinite(z)) return FOCUS_ALTITUDE;
        if (z >= 18) return 0.03;
        if (z >= 17) return 0.05;
        if (z >= 16) return 0.09;
        if (z >= 14) return 0.18;
        if (z >= 12) return 0.35;
        if (z >= 10) return 0.65;
        if (z >= 8) return 1.1;
        if (z >= 6) return 1.6;
        if (z >= 4) return 2.1;
        return Math.max(0.03, Math.min(2.5, 3.1 - z * 0.22));
    }

    function altitudeToZoom(altitude) {
        const alt = Number(altitude);
        if (!Number.isFinite(alt)) return 4;
        if (alt <= 0.04) return 18;
        if (alt <= 0.06) return 17;
        if (alt <= 0.12) return 16;
        if (alt <= 0.25) return 14;
        if (alt <= 0.45) return 12;
        if (alt <= 0.8) return 10;
        if (alt <= 1.3) return 8;
        if (alt <= 1.8) return 6;
        return 4;
    }

    function createAdapter(view) {
        return {
            seaCharterEngine: 'globe-gl-2.46.1',
            resize: () => resize(view.key),
            invalidateSize: () => resize(view.key),
            getZoom: () => altitudeToZoom(getCameraAltitude(view)),
            getMaxZoom: () => 18,
            setView: (coordinates, zoom, options) => {
                const lat = Array.isArray(coordinates) ? coordinates[0] : coordinates?.lat;
                const lng = Array.isArray(coordinates) ? coordinates[1] : (coordinates?.lng ?? coordinates?.lon);
                const isVessel = Boolean(options?.isVesselFocus || (zoom >= 16));
                focusCoordinates(lat, lng, view.key, zoomToAltitude(zoom), options?.duration ?? CAMERA_TRANSITION_MS, { isVesselFocus: isVessel, zoom });
                return view.adapter;
            },
            flyTo: (coordinates, zoom, options) => {
                const lat = Array.isArray(coordinates) ? coordinates[0] : coordinates?.lat;
                const lng = Array.isArray(coordinates) ? coordinates[1] : (coordinates?.lng ?? coordinates?.lon);
                const isVessel = Boolean(options?.isVesselFocus || (zoom >= 16));
                focusCoordinates(lat, lng, view.key, zoomToAltitude(zoom), options?.duration ?? VESSEL_FOCUS_DURATION_MS, { isVesselFocus: isVessel, zoom });
                return view.adapter;
            },
            loaded: () => true,
            remove: () => destroy(view.key),
            removeLayer: () => view.adapter,
            eachLayer: () => view.adapter
        };
    }

    function disposeSceneResources(globe) {
        const scene = globe?.scene?.();
        scene?.traverse?.((object) => {
            object.geometry?.dispose?.();
            const materials = Array.isArray(object.material) ? object.material : [object.material];
            materials.filter(Boolean).forEach((material) => {
                Object.values(material).forEach((value) => value?.isTexture && value.dispose?.());
                material.dispose?.();
            });
        });
    }

    let _webglSupportCached = null;
    function isWebGLSupported() {
        if (_webglSupportCached !== null) return _webglSupportCached;
        if (typeof window === 'undefined') return false;
        // Si document o createElement no están disponibles o es entorno de pruebas sin canvas real
        if (!document || typeof document.createElement !== 'function') return true;
        try {
            const canvas = document.createElement('canvas');
            if (!canvas || typeof canvas.getContext !== 'function') return true;
            const gl = canvas.getContext('webgl2')
                || canvas.getContext('webgl')
                || canvas.getContext('experimental-webgl');
            const supported = Boolean(gl && typeof gl.getParameter === 'function');
            gl?.getExtension?.('WEBGL_lose_context')?.loseContext?.();
            _webglSupportCached = supported;
            return supported;
        } catch (_e) {
            _webglSupportCached = false;
            return false;
        }
    }

    function createWebGlFallbackUI(container, reason = 'El navegador o dispositivo no tiene aceleración WebGL activa.') {
        if (!container || !document || typeof document.createElement !== 'function') return;
        try {
            container.replaceChildren?.();
            if (container.dataset) container.dataset.renderKey = 'fallback-no-webgl';

            const wrapper = document.createElement('div');
            wrapper.className = 'global-fleet-webgl-fallback';
            wrapper.setAttribute?.('role', 'region');
            wrapper.setAttribute?.('aria-label', 'Radar Táctico (Modo Respaldo 2D)');
            if (wrapper.style) {
                wrapper.style.cssText = 'width: 100%; height: 100%; min-height: 280px; display: flex; flex-direction: column; align-items: center; justify-content: center; background: radial-gradient(circle at center, #0f172a 0%, #020617 100%); color: #f1f5f9; padding: 24px; box-sizing: border-box; text-align: center; border-radius: 8px; border: 1px solid rgba(14, 165, 233, 0.2);';
            }

            const iconContainer = document.createElement('div');
            if (iconContainer.style) {
                iconContainer.style.cssText = 'position: relative; width: 64px; height: 64px; margin-bottom: 16px; display: flex; align-items: center; justify-content: center;';
            }
            iconContainer.innerHTML = `
                <div style="position: absolute; inset: 0; border-radius: 50%; border: 2px dashed rgba(14, 165, 233, 0.4); animation: spin 12s linear infinite;"></div>
                <i class="fa-solid fa-satellite-dish" style="font-size: 28px; color: #38bdf8;"></i>
            `;

            const title = document.createElement('h3');
            if (title.style) {
                title.style.cssText = 'margin: 0 0 8px 0; font-size: 15px; font-weight: 700; color: #ffffff; letter-spacing: 0.02em;';
            }
            title.textContent = 'Radar de Flota Global (Modo de Respaldo)';

            const desc = document.createElement('p');
            if (desc.style) {
                desc.style.cssText = 'margin: 0 0 16px 0; font-size: 12px; color: #94a3b8; max-width: 380px; line-height: 1.5;';
            }
            desc.textContent = reason;

            const badge = document.createElement('div');
            if (badge.style) {
                badge.style.cssText = 'display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; background: rgba(14, 165, 233, 0.1); border: 1px solid rgba(14, 165, 233, 0.3); border-radius: 9999px; font-size: 11px; color: #38bdf8; font-weight: 600;';
            }
            badge.innerHTML = '<span style="width: 6px; height: 6px; border-radius: 50%; background: #10b981;"></span> Telemetría y Cálculos AIS Protegidos';

            wrapper.appendChild?.(iconContainer);
            wrapper.appendChild?.(title);
            wrapper.appendChild?.(desc);
            wrapper.appendChild?.(badge);
            try {
                const canvas = document.createElement('canvas');
                canvas.className = 'global-fleet-fallback-canvas';
                canvas.style.cssText = 'position: absolute; inset: 0; width: 100%; height: 100%; display: block; opacity: 0.15; pointer-events: none;';
                container.appendChild?.(canvas);
            } catch (_) {}
            container.appendChild?.(wrapper);
        } catch (_err) {
            // Silently fallback if mock elements don't support DOM manipulation
        }
    }

    function createFallbackAdapter(view) {
        return {
            setView: () => view.adapter,
            fitBounds: () => view.adapter,
            panTo: () => view.adapter,
            setZoom: () => view.adapter,
            getZoom: () => 1,
            getMaxZoom: () => 18,
            getCenter: () => ({ lat: 0, lng: 0 }),
            flyTo: () => view.adapter,
            loaded: () => false,
            remove: () => destroy(view.key),
            removeLayer: () => view.adapter,
            eachLayer: () => view.adapter,
            isFallback: true
        };
    }

    function destroy(key = DEFAULT_KEY) {
        const pendingMountObserver = pendingMountObservers.get(key);
        if (pendingMountObserver) pendingMountObserver.disconnect();
        pendingMountObservers.delete(key);
        const pendingMountFrameId = pendingMountFrames.get(key);
        if (pendingMountFrameId) cancelAnimationFrame(pendingMountFrameId);
        pendingMountFrames.delete(key);
        const activeVesselFocusTimer = activeVesselFocusTimers.get(key);
        if (activeVesselFocusTimer) window.clearTimeout(activeVesselFocusTimer);
        activeVesselFocusTimers.delete(key);
        const view = getView(key);
        if (!view) return;
        view.resizeObserver?.disconnect();
        if (view.resizeFrameId) cancelAnimationFrame(view.resizeFrameId);
        view.controls?.removeEventListener?.('change', view.handleControlsChange);
        view.controls?.removeEventListener?.('start', view.handleInteractionStart);
        view.container.removeEventListener?.('pointerdown', view.handleContainerPointerDown);
        view.rotationButton?.removeEventListener?.('click', view.handleRotationToggle);
        view.rotationButton?.removeEventListener?.('pointerdown', view.handleRotationControlPointerDown);
        
        // Desvincular manejadores de contexto WebGL y cancelar temporizador de restauración
        if (view.contextRestoreTimer) {
            clearTimeout(view.contextRestoreTimer);
            view.contextRestoreTimer = null;
        }
        if (view.canvasElement) {
            if (view.handleContextLost) view.canvasElement.removeEventListener('webglcontextlost', view.handleContextLost);
            if (view.handleContextRestored) view.canvasElement.removeEventListener('webglcontextrestored', view.handleContextRestored);
        }

        const renderer = view.globe?.renderer?.();
        view.globe?._destructor?.();
        disposeSceneResources(view.globe);
        renderer?.renderLists?.dispose?.();
        renderer?.dispose?.();
        renderer?.forceContextLoss?.();
        view.container.replaceChildren();
        delete view.container.dataset.renderKey;
        views.delete(key);
        if (key === DEFAULT_KEY) window.map = null;
        if (key === 'density') window.mapaAIS = null;
    }

    function ensureContainerDimensions(container) {
        container.classList.add('global-fleet-globe');
        container.style.display = 'block';
        container.style.width = '100%';
        container.style.height = '100%';
        container.style.minHeight = container.style.minHeight || '600px';
        container.style.position = container.style.position || 'relative';
        container.style.zIndex = container.style.zIndex === '-1' ? '0' : container.style.zIndex;
        if (!container.style.background) {
            container.style.background = 'radial-gradient(circle at 50% 42%, rgba(13, 127, 143, 0.34), transparent 38%), linear-gradient(155deg, #071a32 0%, #0a2947 48%, #07182c 100%)';
        }
    }

    function mount(options = {}) {
        const key = options.key || DEFAULT_KEY;
        const initialView = normalizeInitialView(options.initialView);
        const containerId = options.containerId || (key === 'density' ? 'ais-map' : 'map-container');
        const container = document.getElementById(containerId);
        if (!container) return null;
        ensureContainerDimensions(container);
        const size = getContainerSize(container);
        window.globalFleetGlobeDiagnostics = {
            key,
            containerId,
            globeLoaded: typeof window.Globe === 'function',
            width: size.width,
            height: size.height,
            mapboxTokenRequired: false,
            checkedAt: Date.now()
        };
        // 2. Bloquear creación de nuevos contextos WebGL si el contenedor de la vista está oculto (width === 0 o height === 0)
        if (size.width === 0 || size.height === 0) {
            const existing = getView(key);
            if (existing && existing.container === container && existing.globe) {
                return existing.adapter;
            }
            container.dataset.renderKey = 'hidden';
            if (typeof ResizeObserver !== 'undefined' && !pendingMountObservers.has(key)) {
                const observer = new ResizeObserver(() => {
                    const currentSize = getContainerSize(container);
                    if (currentSize.width > 0 && currentSize.height > 0) {
                        observer.disconnect();
                        pendingMountObservers.delete(key);
                        mount(options);
                    }
                });
                observer.observe(container);
                pendingMountObservers.set(key, observer);
            }
            return null;
        }

        const pendingMountObserver = pendingMountObservers.get(key);
        if (pendingMountObserver) pendingMountObserver.disconnect();
        pendingMountObservers.delete(key);

        if (typeof window.Globe !== 'function') {
            console.error('[GlobalFleetGlobe] globe.gl 2.46.1 no está disponible.', window.globalFleetGlobeDiagnostics);
            createWebGlFallbackUI(container, 'El componente de visualización cartográfica Globe.gl no está disponible.');
            return createFallbackAdapter({ key, container });
        }

        // Validación estricta de compatibilidad y disponibilidad de contexto WebGL
        if (!isWebGLSupported()) {
            console.warn('[GlobalFleetGlobe] WebGL no está disponible o aceleración desactivada. Se activa el fallback UI de seguridad.');
            createWebGlFallbackUI(container, 'Aceleración WebGL no disponible en el navegador o desactivada en la GPU.');
            const fallbackView = { key, container, adapter: null, isFallback: true };
            fallbackView.adapter = createFallbackAdapter(fallbackView);
            views.set(key, fallbackView);
            if (key === DEFAULT_KEY) window.map = fallbackView.adapter;
            if (key === 'density') window.mapaAIS = fallbackView.adapter;
            return fallbackView.adapter;
        }

        if (size.width <= 1 || size.height <= 1) {
            container.dataset.renderKey = 'loading';
            return null;
        }
        const pendingMountFrameId = pendingMountFrames.get(key);
        if (pendingMountFrameId) cancelAnimationFrame(pendingMountFrameId);
        pendingMountFrames.delete(key);

        // 1. Comprobar si esa vista ya tiene un globo activo: reutilizarlo o destruir primero el anterior con dispose() y forceContextLoss()
        const existing = getView(key);
        if (existing && existing.container === container && existing.globe) {
            updateVessels(options.vesselsData ?? null, key);
            if (options.restoreRouteState === false) {
                setRouteSegments({}, key, { focus: false, persist: false }, { ballast: [], laden: [] });
            }
            resize(key);
            return existing.adapter;
        }
        if (existing) {
            const prevRenderer = existing.globe?.renderer?.();
            prevRenderer?.dispose?.();
            prevRenderer?.forceContextLoss?.();
            destroy(key);
        }
        container.dataset.renderKey = 'mounted';
        container.replaceChildren();
        const view = {
            key,
            container,
            globe: null,
            controls: null,
            adapter: null,
            vessels: [],
            routePaths: [],
            portLabels: [],
            initialView,
            initialViewDuration: Math.max(0, toFiniteNumber(options.initialViewDuration, 0) || 0),
            hoveredVessel: null,
            selectedVessel: null,
            selectedVesselIdentity: null,
            renderMode: 'html',
            lastVesselRenderMode: null,
            vectorFallbackReason: null,
            autoRotate: false,
            portDetailActive: false,
            focusFirstVesselEnabled: options.focusFirstVessel !== false,
            hasFocusedVessel: false,
            resizeObserver: null,
            resizeFrameId: null,
            lastWidth: 0,
            lastHeight: 0,
            pendingVesselSync: false,
            rotationButton: null,
            handleControlsChange: null,
            handleInteractionStart: null,
            handleContainerPointerDown: null,
            handleRotationToggle: null,
            handleRotationControlPointerDown: null
        };
        views.set(key, view);
        try {
            const THREE = window.THREE;
            const fallbackGlobeMaterial = createFallbackGlobeMaterial();
            const globe = window.Globe({ animateIn: false, waitForGlobeReady: false })(container)
                .width(size.width)
                .height(size.height)
                .backgroundColor('rgba(0,0,0,0)');
            if (fallbackGlobeMaterial) globe.globeMaterial(fallbackGlobeMaterial);
            if (THREE && typeof THREE.AmbientLight === 'function' && typeof THREE.DirectionalLight === 'function' && typeof globe.lights === 'function') {
                globe.lights([
                    new THREE.AmbientLight(0xffffff, 0.38),
                    (() => {
                        const d = new THREE.DirectionalLight(0xffffff, 0.65);
                        if (d.position && typeof d.position.set === 'function') d.position.set(1, 1, 1);
                        return d;
                    })()
                ]);
            }
            if (typeof globe.bumpScale === 'function') globe.bumpScale(0.05);
            view.globe = globe
                .globeImageUrl(EARTH_IMAGE_URL)
                .bumpImageUrl(EARTH_TOPOLOGY_URL)
                .showAtmosphere(true)
                .atmosphereColor('#39d7e8')
                .atmosphereAltitude(0.16)
                .onZoom((pointOfView) => handleGlobeZoom(view, pointOfView))
                .arcStartLat('startLat')
                .arcStartLng('startLng')
                .arcEndLat('endLat')
                .arcEndLng('endLng')
                .arcColor('color')
                .arcAltitudeAutoScale(0.18)
                .arcStroke(0.22)
                .arcDashLength(0.28)
                .arcDashGap(0.9)
                .arcDashInitialGap((arc) => ((Number(arc?.vessel?.sourceIndex) || 0) % 10) / 10)
                .arcDashAnimateTime(2600)
                .arcLabel((arc) => getVesselTacticalLabel(view, arc?.vessel))
                .arcsTransitionDuration(0)
                .arcsData([])
                .pathPoints((coordinates) => Array.isArray(coordinates) ? coordinates : (coordinates?.points || []))
                .pathPointLat((pt) => {
                    const lat = Number(pt?.lat ?? pt?.latitude ?? (Array.isArray(pt) ? pt[0] : 0));
                    return Number.isFinite(lat) ? lat : 0;
                })
                .pathPointLng((pt) => {
                    const lng = Number(pt?.lng ?? pt?.lon ?? pt?.longitude ?? (Array.isArray(pt) ? pt[1] : 0));
                    return Number.isFinite(lng) ? lng : 0;
                })
                .pathPointAlt(() => 0.016)
                .pathColor((coordinates) => coordinates?.routeType === 'ballast' ? BALLAST_PATH_COLOR : PATH_STYLE.color)
                .pathStroke(() => PATH_STYLE.width)
                .pathTransitionDuration(0)
                .pathsData([])
                .labelLat((l) => Number(l?.lat ?? 0))
                .labelLng((l) => Number(l?.lng ?? 0))
                .labelText((l) => String(l?.text ?? ''))
                .labelColor(() => '#FFFFFF')
                .labelSize((label) => Number(label?.size || 1.05))
                .labelDotRadius((label) => Number(label?.dotRadius ?? 0.32))
                .labelAltitude((label) => Number.isFinite(Number(label?.altitude)) ? Number(label.altitude) : 0.018)
                .labelRotation((label) => Number.isFinite(Number(label?.rotation)) ? Number(label.rotation) : 0)
                .labelResolution(8)
                .labelLabel((label) => label?.text || '')
                .labelsTransitionDuration(0)
                .labelsData([]);
            const renderer = typeof view.globe?.renderer === 'function' ? view.globe.renderer() : null;
            if (renderer && THREE) {
                if (THREE.ACESFilmicToneMapping !== undefined) {
                    renderer.toneMapping = THREE.ACESFilmicToneMapping;
                }
                renderer.toneMappingExposure = 0.82;
            }
            configurePortTileEngine(view);
            configureVesselHtmlLayer(view);
            view.globe.pointOfView(view.initialView, view.initialViewDuration);
            view.controls = view.globe.controls();
            view.controls.enableDamping = true;
            view.controls.dampingFactor = 0.08;
            view.controls.autoRotate = false;
            view.controls.autoRotateSpeed = 0.45;
            view.handleControlsChange = null;
            view.handleInteractionStart = () => setAutoRotate(false, key);
            view.handleContainerPointerDown = (event) => {
                if (event.target?.closest?.('.global-fleet-rotation-toggle')) return;
                setAutoRotate(false, key);
            };
            if (view.handleControlsChange) view.controls.addEventListener?.('change', view.handleControlsChange);
            view.controls.addEventListener?.('start', view.handleInteractionStart);
            view.container.addEventListener('pointerdown', view.handleContainerPointerDown);

            // Manejo seguro para pérdida de contexto WebGL (webglcontextlost) con candado de reintentos y debounce
            const canvas = (typeof container?.querySelector === 'function' ? container.querySelector('canvas') : null)
                || (typeof view.globe?.renderer === 'function' ? view.globe.renderer()?.domElement : null);
            if (canvas && typeof canvas.addEventListener === 'function') {
                view.canvasElement = canvas;
                view.contextRestoreAttempts = view.contextRestoreAttempts || 0;
                view.contextRestoreTimer = null;
                const MAX_CONTEXT_RESTORE_ATTEMPTS = 3;
                const CONTEXT_RESTORE_DEBOUNCE_MS = 800;

                view.handleContextLost = (event) => {
                    event?.preventDefault?.();
                    if (view.contextRestoreTimer) {
                        clearTimeout(view.contextRestoreTimer);
                        view.contextRestoreTimer = null;
                    }
                    console.warn(`[GlobalFleetGlobe] Evento webglcontextlost capturado en vista [${key}]. Degradando a fallback UI.`);
                    createWebGlFallbackUI(container, 'Contexto WebGL perdido temporalmente por el sistema gráfico o cambio de GPU.');
                };
                view.handleContextRestored = () => {
                    if (view.contextRestoreAttempts >= MAX_CONTEXT_RESTORE_ATTEMPTS) {
                        console.warn(`[GlobalFleetGlobe] Límite de reintentos de restauración WebGL alcanzado (${MAX_CONTEXT_RESTORE_ATTEMPTS}) en vista [${key}]. Se cancela reinicio para evitar bucle infinito.`);
                        return;
                    }
                    if (view.contextRestoreTimer) {
                        clearTimeout(view.contextRestoreTimer);
                    }
                    view.contextRestoreTimer = setTimeout(() => {
                        view.contextRestoreTimer = null;
                        view.contextRestoreAttempts += 1;
                        console.info(`[GlobalFleetGlobe] Evento webglcontextrestored capturado en vista [${key}] (intento ${view.contextRestoreAttempts}/${MAX_CONTEXT_RESTORE_ATTEMPTS}). Reiniciando globo.`);
                        mount(options);
                    }, CONTEXT_RESTORE_DEBOUNCE_MS);
                };
                canvas.addEventListener('webglcontextlost', view.handleContextLost, false);
                canvas.addEventListener('webglcontextrestored', view.handleContextRestored, false);
            }

            updatePortDetailForAltitude(view, view.initialView.altitude);
        } catch (error) {
            views.delete(key);
            window.globalFleetGlobeLastError = { message: error?.message || String(error), key, occurredAt: Date.now() };
            console.error('[GlobalFleetGlobe] Error crítico durante el montaje. Activando fallback UI de seguridad.', error);
            createWebGlFallbackUI(container, 'Error de renderizado gráfico WebGL al inicializar la vista.');
            const fallbackView = { key, container, adapter: null, isFallback: true };
            fallbackView.adapter = createFallbackAdapter(fallbackView);
            views.set(key, fallbackView);
            if (key === DEFAULT_KEY) window.map = fallbackView.adapter;
            if (key === 'density') window.mapaAIS = fallbackView.adapter;
            return fallbackView.adapter;
        }
        view.adapter = createAdapter(view);
        if (typeof ResizeObserver !== 'undefined') {
            view.resizeObserver = new ResizeObserver(() => resize(key));
            view.resizeObserver.observe(container);
            if (container.parentElement) view.resizeObserver.observe(container.parentElement);
        }
        updateVessels(options.vesselsData ?? null, key);
        if (options.restoreRouteState !== false && key !== 'owner') restoreGlobalRouteState(view);
        if (key === DEFAULT_KEY) window.map = view.adapter;
        if (key === 'density') window.mapaAIS = view.adapter;
        const activeVessel = window.GlobalStore?.activeVessel || window.activeVessel;
        if (activeVessel && options.focusActiveVesselOnMount !== false) {
            window.setTimeout(() => focusActiveVesselWhenReady(activeVessel, key), 0);
        }
        return view.adapter;
    }

    function syncAllViews() {
        views.forEach((view) => {
            if (!isViewVisible(view)) {
                view.pendingVesselSync = true;
                return;
            }
            updateVessels(null, view.key);
        });
    }

    window.addEventListener('ais:filtered-vessels-updated', syncAllViews);
    window.addEventListener('databridge:filtered-vessels-updated', syncAllViews);
    window.addEventListener('radar-fleet-updated', syncAllViews);
    function ensureActiveVesselInView(vessel, key) {
        const normalized = normalizeVessel(vessel);
        const view = getView(key) || getView(DEFAULT_KEY);
        if (!normalized || !view) return false;
        if (!findMatchingVessel(view.vessels, normalized)) {
            updateVessels([...view.vessels, normalized], view.key);
        }
        return focusActiveVessel(normalized, view.key);
    }

    function focusActiveVesselWhenReady(vessel, key = 'density', attempt = 0) {
        if (ensureActiveVesselInView(vessel, key)) {
            activeVesselFocusTimers.delete(key);
            return true;
        }
        if (attempt >= 5) {
            activeVesselFocusTimers.delete(key);
            return false;
        }
        const activeTimer = activeVesselFocusTimers.get(key);
        if (activeTimer) window.clearTimeout(activeTimer);
        activeVesselFocusTimers.set(key, window.setTimeout(() => {
            focusActiveVesselWhenReady(vessel, key, attempt + 1);
        }, 300));
        return false;
    }
    window.addEventListener('vessel-selection:changed', (event) => {
        const activeVessel = event?.detail?.activeVessel
            || window.GlobalStore?.activeVessel
            || window.activeVessel;
        if (getView('density')) focusActiveVesselWhenReady(activeVessel, 'density');
        ['main', 'tracking'].forEach(key => {
            if (getView(key)) focusActiveVesselWhenReady(activeVessel, key);
        });
    });
    window.getGlobalFleetGlobeDiagnostics = () => ({
        diagnostics: window.globalFleetGlobeDiagnostics || null,
        lastError: window.globalFleetGlobeLastError || null
    });

    const globalFleetGlobe = Object.freeze({
        mount,
        destroy,
        resize,
        updateVessels,
        setRoute,
        setRouteSegments,
        setRouteResult,
        clearRoute,
        selectVessel,
        focusVessel,
        focusActiveVessel,
        focusCoordinates,
        getScreenCoordinates,
        resetCamera,
        setAutoRotate,
        toggleAutoRotate,
        updateControls,
        getVesselColor,
        normalizeVessels: prepareVessels,
        getInstance: (key = DEFAULT_KEY) => getView(key)?.adapter || null,
        getVessels: (key = DEFAULT_KEY) => getView(key)?.vessels || [],
        getCameraAltitude: (key = DEFAULT_KEY) => getCameraAltitude(getView(key) || getView(DEFAULT_KEY)),
        getActiveLanguage: getGlobeActiveLanguage,
        tacticalProps: Object.freeze({
            commercialColor: COMMERCIAL_VESSEL_COLOR,
            tankerColor: TANKER_VESSEL_COLOR,
            noiseColor: NOISE_VESSEL_COLOR,
            hoverColor: POINT_HOVER_COLOR,
            altitude: SURFACE_ALTITUDE,
            vectorRadius: VESSEL_VECTOR_RADIUS,
            vectorLength: VESSEL_VECTOR_LENGTH,
            vectorSegments: VESSEL_VECTOR_SEGMENTS
        })
    });

    window.GlobalFleetGlobe = globalFleetGlobe;
    window.GlobeMapView = globalFleetGlobe;
    window.getVesselColor = getVesselColor;
})(window, document);

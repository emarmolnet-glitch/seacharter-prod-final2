/**
 * SeaCharter Maritime Routing Service
 * Reusable routing utility that resolves real nautical corridors navigating
 * around coastlines, straits, and chokepoints without crossing land.
 */

const maritimeRouteCache = new Map();

/**
 * Normalizes input coordinates into { lat: number, lon: number, name?: string }
 */
export function normalizeRouteCoordinate(pt) {
  if (!pt) return null;
  if (Array.isArray(pt) && pt.length >= 2) {
    const lat = Number(pt[0]);
    const lon = Number(pt[1]);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      return { lat, lon, name: '' };
    }
    return null;
  }
  const lat = Number(pt.lat ?? pt.latitude);
  const lon = Number(pt.lon ?? pt.lng ?? pt.longitude);
  const name = typeof pt.name === 'string' ? pt.name : '';
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    return { lat, lon, name };
  }
  return null;
}

/**
 * Resolves maritime leg geometry between two coordinates.
 * Priority:
 * 1. window.calculateRouteWithChokepoints (SeaCharter's primary maritime router)
 * 2. window.seaRoute (client-side searoute-ts helper loaded on window)
 * 3. /api/route (SeaCharter Netlify Function routing API)
 * 4. searoute-ts (bundled / node environment)
 * 5. Safe 2-point fallback (if offline/unreachable)
 *
 * @param {Object|Array} fromCoords - Origin { lat, lon/lng, name } or [lat, lon]
 * @param {Object|Array} toCoords - Destination { lat, lon/lng, name } or [lat, lon]
 * @param {Object} options - { allowGeodesicFallback?: boolean }
 * @returns {Promise<{ distanceNm: number, distance: number, coordinates: Array<[number, number]>, success: boolean, source: string }>}
 */
export async function resolveMaritimeLegGeometry(fromCoords, toCoords, options = {}) {
  const from = normalizeRouteCoordinate(fromCoords);
  const to = normalizeRouteCoordinate(toCoords);

  if (!from || !to) return null;

  // Zero-distance if identical coordinates
  if (Math.abs(from.lat - to.lat) < 0.0001 && Math.abs(from.lon - to.lon) < 0.0001) {
    return {
      distanceNm: 0,
      distance: 0,
      coordinates: [[from.lat, from.lon], [to.lat, to.lon]],
      success: true,
      source: 'identity'
    };
  }

  const cacheKey = `${from.lat.toFixed(4)},${from.lon.toFixed(4)}->${to.lat.toFixed(4)},${to.lon.toFixed(4)}`;
  if (maritimeRouteCache.has(cacheKey)) {
    return maritimeRouteCache.get(cacheKey);
  }

  // 1. SeaCharter's global calculateRouteWithChokepoints (browser)
  if (typeof window !== 'undefined' && typeof window.calculateRouteWithChokepoints === 'function') {
    try {
      const chokepointsRes = await window.calculateRouteWithChokepoints(
        { name: from.name || 'Origin', lat: from.lat, lon: from.lon },
        { name: to.name || 'Destination', lat: to.lat, lon: to.lon },
        { allowGeodesicFallback: false, ...options }
      );
      if (chokepointsRes && Array.isArray(chokepointsRes.coordinates) && chokepointsRes.coordinates.length > 2) {
        const result = {
          distanceNm: Math.round(Number(chokepointsRes.distance) || 0),
          distance: Number(chokepointsRes.distance) || 0,
          coordinates: chokepointsRes.coordinates,
          success: true,
          source: 'calculateRouteWithChokepoints'
        };
        maritimeRouteCache.set(cacheKey, result);
        return result;
      }
    } catch (_) {}
  }

  // 2. Client-side window.seaRoute
  if (typeof window !== 'undefined' && typeof window.seaRoute === 'function') {
    try {
      const routeGeo = window.seaRoute([from.lon, from.lat], [to.lon, to.lat], {
        units: 'nauticalmiles',
        appendOriginDestination: true,
        returnPassages: true,
        maxSnapDistanceKm: 250
      });
      const dist = Number(routeGeo?.properties?.length) || 0;
      const rawCoords = routeGeo?.geometry?.coordinates;
      const coords = [];
      if (Array.isArray(rawCoords?.[0]?.[0])) {
        rawCoords.forEach(line => line.forEach(pt => coords.push([Number(pt[1]), Number(pt[0])])));
      } else if (Array.isArray(rawCoords)) {
        rawCoords.forEach(pt => coords.push([Number(pt[1]), Number(pt[0])]));
      }
      if (coords.length > 2) {
        coords[0] = [from.lat, from.lon];
        coords[coords.length - 1] = [to.lat, to.lon];
        const result = {
          distanceNm: Math.round(dist),
          distance: dist,
          coordinates: coords,
          success: true,
          source: 'window.seaRoute'
        };
        maritimeRouteCache.set(cacheKey, result);
        return result;
      }
    } catch (_) {}
  }

  // 3. /api/route endpoint (SeaCharter Netlify Function)
  if (typeof fetch === 'function') {
    try {
      const response = await fetch('/api/route', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          origin: { lat: from.lat, lon: from.lon, name: from.name },
          destination: { lat: to.lat, lon: to.lon, name: to.name }
        })
      });
      if (response.ok) {
        const data = await response.json();
        if (data?.success && Array.isArray(data.coordinates) && data.coordinates.length > 2) {
          const result = {
            distanceNm: Math.round(Number(data.distance) || 0),
            distance: Number(data.distance) || 0,
            coordinates: data.coordinates,
            success: true,
            source: '/api/route'
          };
          maritimeRouteCache.set(cacheKey, result);
          return result;
        }
      }
    } catch (_) {}
  }

  // 4. searoute-ts in Node / test environment
  try {
    const { seaRoute } = await import('searoute-ts');
    if (typeof seaRoute === 'function') {
      const routeGeo = seaRoute([from.lon, from.lat], [to.lon, to.lat], {
        units: 'nauticalmiles',
        appendOriginDestination: true,
        returnPassages: true,
        maxSnapDistanceKm: 250
      });
      const dist = Number(routeGeo?.properties?.length) || 0;
      const rawCoords = routeGeo?.geometry?.coordinates;
      const coords = [];
      if (Array.isArray(rawCoords?.[0]?.[0])) {
        rawCoords.forEach(line => line.forEach(pt => coords.push([Number(pt[1]), Number(pt[0])])));
      } else if (Array.isArray(rawCoords)) {
        rawCoords.forEach(pt => coords.push([Number(pt[1]), Number(pt[0])]));
      }
      if (coords.length > 2) {
        coords[0] = [from.lat, from.lon];
        coords[coords.length - 1] = [to.lat, to.lon];
        const result = {
          distanceNm: Math.round(dist),
          distance: dist,
          coordinates: coords,
          success: true,
          source: 'searoute-ts'
        };
        maritimeRouteCache.set(cacheKey, result);
        return result;
      }
    }
  } catch (_) {}

  // 5. Fallback clean Haversine geometry (2 points) so user action is never blocked
  const rad = Math.PI / 180;
  const dLat = (to.lat - from.lat) * rad;
  const dLon = (to.lon - from.lon) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(from.lat * rad) * Math.cos(to.lat * rad) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const directDist = Math.round(3440.065 * c);

  return {
    distanceNm: directDist,
    distance: directDist,
    coordinates: [[from.lat, from.lon], [to.lat, to.lon]],
    success: false,
    source: 'fallback'
  };
}

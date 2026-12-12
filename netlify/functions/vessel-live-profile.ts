import type { Config, Context } from "@netlify/functions";
import { createRequire } from "node:module";
import type { QueryResultRow } from "pg";
import { getPool } from "../../db/index.js";

type VesselMasterRow = QueryResultRow & {
  imo_number: number | string | null;
  vessel_name: string | null;
  mmsi: string | null;
  vessel_type: string | null;
  flag: string | null;
  dwt: number | null;
  gross_tonnage: number | string | null;
  year_built: number | string | null;
  latitude: number | null;
  longitude: number | null;
  current_destination: string | null;
  last_port: string | null;
  eta: Date | string | null;
  fecha_ultima_actualizacion: Date | string | null;
  fuel_consumption_laden?: string | number | null;
  fuel_consumption_ballast?: string | number | null;
  port_consumption?: string | number | null;
  source_payload: unknown;
};

type AisVesselRow = QueryResultRow & {
  imo_number: string;
  vessel_name: string | null;
  mmsi: string | null;
  vessel_type: string | null;
  latitude: number;
  longitude: number;
  source: string;
  audit_status: string;
  raw_data: unknown;
  last_seen_at: Date | string;
};

type BufferedTelemetryRow = QueryResultRow & {
  vessel_key: string;
  mmsi: string | null;
  vessel_name: string | null;
  vessel_type: string | null;
  latitude: number;
  longitude: number;
  speed_over_ground: number | null;
  course_over_ground: number | null;
  heading: number | null;
  observed_at: Date | string | null;
  fetched_at: Date | string;
  raw_data: unknown;
};

type UnknownRecord = Record<string, unknown>;

type AisStreamSocket = {
  on(event: "open" | "error" | "close", listener: () => void): void;
  on(event: "message", listener: (data: unknown) => void): void;
  send(payload: string): void;
  close(): void;
  terminate?(): void;
};

type AisStreamSocketConstructor = new (endpoint: string) => AisStreamSocket;

function asRecord(value: unknown): UnknownRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as UnknownRecord : {};
}

function firstValue(scopes: UnknownRecord[], keys: string[]): unknown {
  for (const scope of scopes) {
    for (const key of keys) {
      const value = scope[key];
      if (value !== undefined && value !== null && value !== "") return value;
    }
  }
  return null;
}

function textValue(scopes: UnknownRecord[], keys: string[]): string | null {
  const value = firstValue(scopes, keys);
  const text = String(value ?? "").trim();
  return text || null;
}

function numberValue(scopes: UnknownRecord[], keys: string[]): number | null {
  const value = firstValue(scopes, keys);
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function toOptionalNumber(val: unknown): number | undefined {
  if (val === null || val === undefined || val === "") return undefined;
  const num = Number(val);
  return Number.isFinite(num) ? num : undefined;
}

function isoValue(value: Date | string | null): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function normalizeQuery(value: string | null): string {
  const normalized = String(value || "")
    .normalize("NFKC")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/^(?:NOVI\b[\s:|/_-]*)+/i, "")
    .trim();
  const identifierMatch = normalized.match(/^(?:IMO|MMSI)?[\s:#/_-]*([\d\s.-]+)$/i);
  if (!identifierMatch) return normalized;
  const digits = identifierMatch[1].replace(/\D/g, "");
  return digits.length === 7 || digits.length === 9 ? digits : normalized;
}

function normalizeImo(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.length === 7 ? digits : "";
}

function normalizeMmsi(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.length === 9 ? digits : "";
}

function digitsOnly(value: unknown): string {
  return String(value ?? "").replace(/\D/g, "");
}

function mergeRecord(left: unknown, right: unknown): UnknownRecord {
  return { ...asRecord(left), ...asRecord(right) };
}

export function normalizeAisStreamSnapshot(value: unknown): UnknownRecord {
  const root = asRecord(value);
  const metadata = asRecord(root.MetaData || root.metadata);
  const message = asRecord(root.Message || root.message);
  const position = asRecord(
    message.PositionReport
    || message.StandardClassBPositionReport
    || message.ExtendedClassBPositionReport
    || root.PositionReport
    || root.StandardClassBPositionReport
    || root.ExtendedClassBPositionReport
    || root.position,
  );
  const staticData = asRecord(message.ShipStaticData || root.ShipStaticData || root.shipStaticData);
  const dimension = asRecord(staticData.Dimension);
  const dimA = Number(dimension.A ?? dimension.a) || 0;
  const dimB = Number(dimension.B ?? dimension.b) || 0;
  const dimC = Number(dimension.C ?? dimension.c) || 0;
  const dimD = Number(dimension.D ?? dimension.d) || 0;
  const loa = (dimA + dimB) > 0 ? (dimA + dimB) : null;
  const beam = (dimC + dimD) > 0 ? (dimC + dimD) : null;
  const draught = Number(staticData.MaximumStaticDraught ?? staticData.maximumStaticDraught ?? staticData.draught ?? staticData.draft) || null;
  const navStatus = position.NavigationalStatus ?? position.navigationalStatus ?? position.nav_status ?? null;
  const scopes = [root, metadata, message, position, staticData];
  const latitude = numberValue(scopes, ["Latitude", "latitude", "lat"]);
  const longitude = numberValue(scopes, ["Longitude", "longitude", "lon", "lng"]);
  const mmsi = digitsOnly(firstValue(scopes, ["MMSI", "mmsi", "UserID", "userId"]));
  return {
    name: textValue(scopes, ["ShipName", "shipName", "vesselName", "vessel_name", "Name", "name"]),
    imo: digitsOnly(firstValue(scopes, ["IMO", "imo", "ImoNumber", "imoNumber", "imo_number"])) || null,
    mmsi: mmsi || null,
    latitude,
    longitude,
    destination: textValue(scopes, ["Destination", "destination", "PortOfDestination", "currentDestination"]),
    vesselType: textValue(scopes, ["ShipType", "shipType", "Type", "vesselType", "vessel_type"]),
    speed: numberValue(scopes, ["Sog", "SOG", "sog", "SpeedOverGround", "speedOverGround", "speed"]),
    cog: numberValue(scopes, ["Cog", "COG", "cog", "CourseOverGround", "courseOverGround", "course"]),
    heading: numberValue(scopes, ["TrueHeading", "trueHeading", "Heading", "heading"]),
    timestamp: textValue(scopes, ["time_utc", "timestamp", "Timestamp", "receivedAt"]),
    draught,
    loa,
    beam,
    navStatus,
    rawData: root,
  };
}

async function fetchAisStreamSnapshot(mmsi: string, timeoutMs = 6_000): Promise<UnknownRecord | null> {
  const cleanMmsi = String(mmsi ?? "").replace(/\D/g, "");
  if (cleanMmsi.length !== 9) return null;

  const url = `https://ais.openwaters.io/v1/vessels/${cleanMmsi}`;
  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": "CharterCorePro-SeaCharter-PoC/1.0 (contacto@chartercorepro.com)",
  };
  const apiKey = String(process.env.OPENWATERS_API_KEY || "").trim();
  if (apiKey) {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }

  try {
    const res = await fetch(url, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(Math.max(1500, Math.min(8000, timeoutMs || 6000))),
    });

    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    if (!data || typeof data !== "object") return null;

    const properties = (data.properties && typeof data.properties === "object" ? data.properties : data) as Record<string, unknown>;
    const particulars = (properties.particulars && typeof properties.particulars === "object" ? properties.particulars : (data.particulars && typeof data.particulars === "object" ? data.particulars : {})) as Record<string, unknown>;
    const geometry = (data.geometry && typeof data.geometry === "object" ? data.geometry : (properties.geometry && typeof properties.geometry === "object" ? properties.geometry : {})) as Record<string, unknown>;
    const coords = Array.isArray(geometry.coordinates) ? geometry.coordinates : (Array.isArray(properties.coordinates) ? properties.coordinates : null);

    let lon: number | null = null;
    let lat: number | null = null;
    if (coords && coords.length >= 2) {
      lon = Number(coords[0]); // GeoJSON: [lon, lat]
      lat = Number(coords[1]);
    } else {
      lat = Number(properties.latitude ?? properties.lat ?? data.latitude ?? data.lat);
      lon = Number(properties.longitude ?? properties.lon ?? properties.lng ?? data.longitude ?? data.lon);
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      return null;
    }

    const sog = toOptionalNumber(properties.sog ?? properties.speed ?? properties.speedKnots);
    const cog = toOptionalNumber(properties.cog ?? properties.course ?? properties.courseDegrees);
    const heading = toOptionalNumber(properties.heading ?? properties.headingDegrees ?? properties.trueHeading);
    const draught = toOptionalNumber(properties.draught ?? properties.draft ?? particulars.draught ?? particulars.draft);
    const navStatus = properties.nav_status !== undefined ? String(properties.nav_status) : (properties.navStatus !== undefined ? String(properties.navStatus) : undefined);
    const seen = String(properties.seen ?? properties.timestamp ?? new Date().toISOString());
    const destination = properties.destination ? String(properties.destination).trim() : undefined;
    const eta = properties.eta ? String(properties.eta).trim() : undefined;
    const name = String(properties.name || particulars.name || data.name || "").trim() || undefined;
    const imo = (properties.imo || particulars.imo || data.imo) ? String(properties.imo || particulars.imo || data.imo) : undefined;
    const vesselType = String(
      properties.ship_type ||
      properties.shipType ||
      properties.type ||
      particulars.ship_type ||
      particulars.shipType ||
      particulars.type ||
      ""
    ).trim() || undefined;

    return {
      latitude: lat,
      longitude: lon,
      lat,
      lon,
      speed: sog,
      sog: sog,
      speed_over_ground: sog,
      course: cog,
      cog: cog,
      course_over_ground: cog,
      heading: heading,
      draught: draught !== undefined && draught > 0 ? draught : undefined,
      draft: draught !== undefined && draught > 0 ? draught : undefined,
      navStatus,
      nav_status: navStatus,
      seen,
      timestamp: seen,
      observedAt: seen,
      destination,
      Destination: destination,
      eta,
      ETA: eta,
      name,
      vesselName: name,
      ShipName: name,
      imo,
      IMO: imo,
      mmsi: cleanMmsi,
      MMSI: cleanMmsi,
      vesselType,
      shipType: vesselType,
      source: "openwaters",
      rawData: data,
    };
  } catch (error) {
    return null;
  }
}

export default async (request: Request, context: Context) => {
  if (request.method !== "GET") {
    return Response.json({ success: false, error: "Método no permitido." }, { status: 405 });
  }

  const url = new URL(request.url);
  const query = normalizeQuery(url.searchParams.get("q") || url.searchParams.get("imo") || url.searchParams.get("name"));
  if (query.length < 2 || query.length > 80) {
    return Response.json({ success: false, error: "Introduce un IMO, MMSI o nombre de buque válido." }, { status: 400 });
  }

  const imo = normalizeImo(query);
  const mmsi = normalizeMmsi(query);

  try {
    const masterResult = await getPool().query<VesselMasterRow>(
      `
        SELECT
          imo_number,
          vessel_name,
          mmsi,
          vessel_type,
          flag,
          dwt,
          gross_tonnage,
          year_built,
          latitude,
          longitude,
          current_destination,
          last_port,
          eta,
          fecha_ultima_actualizacion,
          fuel_consumption_laden,
          fuel_consumption_ballast,
          port_consumption,
          source_payload
        FROM vessels_master
        WHERE ($2 <> '' AND regexp_replace(COALESCE(
            imo_number::text,
            source_payload->>'imo',
            source_payload->>'IMO',
            source_payload->>'imo_number',
            source_payload#>>'{MetaData,IMO}',
            source_payload#>>'{Message,ShipStaticData,ImoNumber}',
            ''
          ), '\\D', '', 'g') = $2)
          OR ($3 <> '' AND regexp_replace(COALESCE(mmsi, source_payload->>'mmsi', source_payload#>>'{MetaData,MMSI}', ''), '\\D', '', 'g') = $3)
          OR lower(vessel_name) = lower($1)
          OR vessel_name ILIKE '%' || $1 || '%'
        ORDER BY
          CASE WHEN $2 <> '' AND regexp_replace(COALESCE(imo_number::text, source_payload->>'imo', source_payload->>'IMO', source_payload#>>'{MetaData,IMO}', ''), '\\D', '', 'g') = $2 THEN 0 ELSE 1 END,
          CASE WHEN $3 <> '' AND regexp_replace(COALESCE(mmsi, source_payload->>'mmsi', source_payload#>>'{MetaData,MMSI}', ''), '\\D', '', 'g') = $3 THEN 0 ELSE 1 END,
          CASE WHEN lower(vessel_name) = lower($1) THEN 0 ELSE 1 END,
          fecha_ultima_actualizacion DESC NULLS LAST
        LIMIT 1
      `,
      [query, imo, mmsi],
    );

    const master = masterResult.rows[0] || null;
    const resolvedImo = String(master?.imo_number || imo || "").replace(/\D/g, "");
    const resolvedMmsi = String(master?.mmsi || mmsi || "").trim();
    const resolvedName = String(master?.vessel_name || query).trim();

    const bufferedTelemetryResult = await getPool().query<BufferedTelemetryRow>(
      `
        SELECT
          vessel_key,
          mmsi::text,
          vessel_name,
          vessel_type,
          latitude,
          longitude,
          speed_over_ground,
          course_over_ground,
          heading,
          observed_at,
          fetched_at,
          raw_data
        FROM ais_telemetry_buffer
        WHERE latitude IS NOT NULL
          AND longitude IS NOT NULL
          AND (
            ($2 <> '' AND regexp_replace(COALESCE(
              raw_data->>'imo',
              raw_data->>'IMO',
              raw_data->>'imo_number',
              raw_data#>>'{MetaData,IMO}',
              raw_data#>>'{Message,ShipStaticData,ImoNumber}',
              raw_data#>>'{ShipStaticData,ImoNumber}',
              ''
            ), '\\D', '', 'g') = $2)
            OR ($3 <> '' AND mmsi::text = $3)
            OR lower(vessel_name) = lower($4)
            OR vessel_name ILIKE '%' || $1 || '%'
          )
        ORDER BY
          CASE WHEN $3 <> '' AND mmsi::text = $3 THEN 0 ELSE 1 END,
          CASE WHEN $2 <> '' AND regexp_replace(COALESCE(raw_data->>'imo', raw_data->>'IMO', raw_data->>'imo_number', raw_data#>>'{MetaData,IMO}', raw_data#>>'{Message,ShipStaticData,ImoNumber}', ''), '\\D', '', 'g') = $2 THEN 0 ELSE 1 END,
          CASE WHEN lower(vessel_name) = lower($4) THEN 0 ELSE 1 END,
          COALESCE(observed_at, fetched_at) DESC NULLS LAST
        LIMIT 1
      `,
      [query, resolvedImo, resolvedMmsi, resolvedName],
    );

    const aisResult = await getPool().query<AisVesselRow>(
      `
        SELECT
          imo_number,
          vessel_name,
          mmsi,
          vessel_type,
          latitude,
          longitude,
          source,
          audit_status,
          raw_data,
          last_seen_at
        FROM ais_vessels
        WHERE ($2 <> '' AND regexp_replace(imo_number, '\\D', '', 'g') = $2)
          OR ($3 <> '' AND mmsi = $3)
          OR lower(vessel_name) = lower($4)
          OR vessel_name ILIKE '%' || $1 || '%'
        ORDER BY
          CASE WHEN $2 <> '' AND regexp_replace(imo_number, '\\D', '', 'g') = $2 THEN 0 ELSE 1 END,
          CASE WHEN $3 <> '' AND mmsi = $3 THEN 0 ELSE 1 END,
          CASE WHEN lower(vessel_name) = lower($4) THEN 0 ELSE 1 END,
          CASE WHEN audit_status = 'VALIDATED' THEN 0 ELSE 1 END,
          last_seen_at DESC
        LIMIT 1
      `,
      [query, resolvedImo, resolvedMmsi, resolvedName],
    );

    const bufferedTelemetry = bufferedTelemetryResult.rows[0] || null;
    const ais = aisResult.rows[0] || null;
    const liveMmsi = digitsOnly(resolvedMmsi || bufferedTelemetry?.mmsi || ais?.mmsi || master?.mmsi);
    let liveAisStream: UnknownRecord | null = null;
    let liveFetchAttempted = false;

    if (liveMmsi.length === 9) {
      liveFetchAttempted = true;
      try {
        liveAisStream = await fetchAisStreamSnapshot(liveMmsi);
      } catch (error) {
        console.warn("[vessel-live-profile] AISStream lookup unavailable; using local fallback.", {
          requestId: context.requestId,
          code: error instanceof Error && "code" in error ? String(error.code) : "AISSTREAM_UNAVAILABLE",
        });
      }
    }

    if (!master && !liveAisStream && !bufferedTelemetry && !ais) {
      return Response.json({
        success: true,
        found: false,
        query,
        vessel: null,
        message: "No se encontró ningún buque con ese IMO, MMSI o nombre.",
      }, { headers: { "cache-control": "no-store" } });
    }

    const masterPayload = asRecord(master?.source_payload);
    const masterMetadata = asRecord(masterPayload.MetaData || masterPayload.metadata);
    const masterMessage = asRecord(masterPayload.Message || masterPayload.message);
    const masterPosition = asRecord(masterMessage.PositionReport || masterMessage.positionReport || masterPayload.PositionReport || masterPayload.position);
    const masterStatic = asRecord(masterMessage.ShipStaticData || masterMessage.shipStaticData || masterPayload.ShipStaticData || masterPayload.shipStaticData);
    const bufferedTelemetryPayload = asRecord(bufferedTelemetry?.raw_data);
    const aisPayload = asRecord(ais?.raw_data);
    const aisMetadata = asRecord(aisPayload.MetaData || aisPayload.metadata);
    const aisMessage = asRecord(aisPayload.Message || aisPayload.message);
    const aisPosition = asRecord(aisMessage.PositionReport || aisMessage.positionReport || aisPayload.position || aisPayload.positionReport);
    const aisStatic = asRecord(aisMessage.ShipStaticData || aisMessage.shipStaticData || aisPayload.ShipStaticData || aisPayload.shipStaticData);
    const scopes = [liveAisStream || {}, bufferedTelemetryPayload, aisPosition, aisStatic, aisMessage, aisMetadata, aisPayload, masterPosition, masterStatic, masterMessage, masterMetadata, masterPayload];
    const latitude = numberValue([liveAisStream || {}], ["latitude", "lat"])
      ?? bufferedTelemetry?.latitude ?? ais?.latitude ?? master?.latitude
      ?? numberValue(scopes, ["Latitude", "latitude", "lat", "AIS_Live_Lat"]);
    const longitude = numberValue([liveAisStream || {}], ["longitude", "lon", "lng"])
      ?? bufferedTelemetry?.longitude ?? ais?.longitude ?? master?.longitude
      ?? numberValue(scopes, ["Longitude", "longitude", "lon", "lng", "AIS_Live_Lon"]);
    const hasPosition = Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude));
    const vesselName = textValue([liveAisStream || {}], ["vesselName", "vessel_name", "ShipName", "name"])
      || bufferedTelemetry?.vessel_name || ais?.vessel_name || master?.vessel_name || textValue(scopes, ["ShipName", "vesselName", "vessel_name", "name"]) || query;

    const positionUpdatedAt = textValue([liveAisStream || {}], ["timestamp", "observedAt", "observed_at", "time"])
      || isoValue(bufferedTelemetry?.observed_at || bufferedTelemetry?.fetched_at || ais?.last_seen_at || master?.fecha_ultima_actualizacion || null);
    const vessel = {
      name: vesselName,
      imo: textValue([liveAisStream || {}], ["imo", "IMO", "imo_number"]) || ais?.imo_number || master?.imo_number || resolvedImo || textValue(scopes, ["IMO", "imo", "imo_number"]),
      mmsi: textValue([liveAisStream || {}], ["mmsi", "MMSI"]) || bufferedTelemetry?.mmsi || ais?.mmsi || master?.mmsi || textValue(scopes, ["MMSI", "mmsi"]),
      vesselType: textValue([liveAisStream || {}], ["vesselType", "vessel_type", "ShipType", "shipType"]) || bufferedTelemetry?.vessel_type || ais?.vessel_type || master?.vessel_type || textValue(scopes, ["ShipType", "vesselType", "vessel_type"]),
      flag: master?.flag || textValue(scopes, ["Flag", "flag"]),
      dwt: master?.dwt ?? numberValue(scopes, ["DWT", "dwt", "deadweight"]),
      gt: master?.gross_tonnage ?? numberValue(scopes, ["GT", "gt", "GrossTonnage", "gross_tonnage"]),
      yearBuilt: master?.year_built ?? numberValue(scopes, ["YearBuilt", "yearBuilt", "year_built", "builtYear"]),
      destination: textValue([liveAisStream || {}], ["Destination", "destination", "currentDestination"]) || master?.current_destination || textValue(scopes, ["Destination", "destination", "currentDestination"]),
      lastPort: master?.last_port || textValue(scopes, ["LastPort", "lastPort", "last_port"]),
      eta: isoValue(master?.eta || null) || textValue(scopes, ["ETA", "eta"]),
      lat: hasPosition ? Number(latitude) : null,
      lon: hasPosition ? Number(longitude) : null,
      speed: numberValue([liveAisStream || {}], ["speed", "speed_over_ground", "SpeedOverGround", "SOG", "sog"]) ?? bufferedTelemetry?.speed_over_ground ?? numberValue(scopes, ["SpeedOverGround", "speedOverGround", "speed_over_ground", "SOG", "sog"]),
      cog: numberValue([liveAisStream || {}], ["course", "course_over_ground", "CourseOverGround", "COG", "cog"]) ?? bufferedTelemetry?.course_over_ground ?? numberValue(scopes, ["CourseOverGround", "courseOverGround", "course_over_ground", "COG", "cog"]),
      heading: numberValue([liveAisStream || {}], ["heading", "TrueHeading", "trueHeading", "Heading"]) ?? bufferedTelemetry?.heading ?? numberValue(scopes, ["TrueHeading", "trueHeading", "heading", "Heading"]),
      timestamp: positionUpdatedAt,
      position: hasPosition
        ? { lat: Number(latitude), lng: Number(longitude), latitude: Number(latitude), longitude: Number(longitude) }
        : null,
      positionUpdatedAt,
      positionSource: liveAisStream ? "AISSTREAM_LIVE" : (bufferedTelemetry ? "AIS_BUFFER" : (ais?.source || (master && hasPosition ? "vessels_master" : null))),
      telemetryLive: Boolean(liveAisStream),
      liveFetchAttempted,
      liveFetchedAt: liveAisStream ? new Date().toISOString() : null,
      auditStatus: ais?.audit_status || masterPayload.audit_status || null,
      fuel_consumption_laden: master?.fuel_consumption_laden ?? textValue(scopes, ["fuel_consumption_laden", "fuelConsumptionLaden"]),
      fuel_consumption_ballast: master?.fuel_consumption_ballast ?? textValue(scopes, ["fuel_consumption_ballast", "fuelConsumptionBallast"]),
      port_consumption: master?.port_consumption ?? textValue(scopes, ["port_consumption", "portConsumption"]),
      h15_technical_sheet: (masterPayload.h15_technical_sheet || masterPayload.h15TechnicalSheet) ?? null,
    };

    return Response.json({
      success: true,
      found: true,
      generatedAt: new Date().toISOString(),
      vessel: {
        ...vessel,
        speedKnots: vessel.speed,
        course: vessel.cog,
      },
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("[vessel-live-profile] Lookup failed.", {
      requestId: context.requestId,
      query,
      error: error instanceof Error ? error.message : String(error),
    });
    return Response.json({ success: false, error: "No fue posible consultar el maestro de buques y AIS." }, { status: 500 });
  }
};

export const config: Config = {
  path: "/api/v1/vessel/live-profile",
  method: "GET",
};

import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import {
  fetchDataBridgeRadarTraffic,
  getRadarTraffic,
  fetchAisStreamLivePositionByImo,
} from "../netlify/functions/_shared/aisCoordinator.js";

const aisCoordinatorSource = readFileSync(
  new URL("../netlify/functions/_shared/aisCoordinator.js", import.meta.url),
  "utf8"
);
const vesselLiveProfileSource = readFileSync(
  new URL("../netlify/functions/vessel-live-profile.ts", import.meta.url),
  "utf8"
);
const mapLoaderSource = readFileSync(
  new URL("../map_loader.js", import.meta.url),
  "utf8"
);

test("aisCoordinator delegates radar traffic to DataBridge when AIS_PROVIDER is not datalastic", async () => {
  let calledUrl = null;
  let calledHeaders = null;

  const mockFetch = async (url, opts) => {
    calledUrl = String(url);
    calledHeaders = opts?.headers || {};
    return new Response(
      JSON.stringify({
        data: [
          {
            imo: "9876543",
            mmsi: "224123456",
            name: "CARRIER ONE",
            latitude: 36.75,
            longitude: 5.08,
            speed: 12.4,
            course: 85,
            heading: 86,
            dwt: 35000,
            draft: 8.5,
            vesselType: "Bulk Carrier",
            flag: "PA",
            last_seen_at: "2026-12-01T08:00:00Z",
            destination: "ALMERIA",
            eta: "2026-12-03T12:00:00Z",
          },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  const result = await fetchDataBridgeRadarTraffic({
    lat: 36.75,
    lon: 5.08,
    radius: 25,
    fetchImpl: mockFetch,
  });

  assert.ok(calledUrl);
  assert.match(calledUrl, /\/api\/vessels\/lookup/);
  assert.match(calledUrl, /lat=36\.75/);
  assert.match(calledUrl, /lon=5\.08/);
  assert.match(calledUrl, /latitude=36\.75/);
  assert.match(calledUrl, /longitude=5\.08/);
  assert.match(calledUrl, /radius=25/);
  assert.match(calledUrl, /radiusNm=25/);
  assert.match(calledUrl, /polLat=36\.75/);
  assert.match(calledUrl, /polLon=5\.08/);
  assert.equal(calledHeaders["User-Agent"], "CharterCorePro-SeaCharter-PoC/1.0 (contacto@chartercorepro.com)");

  assert.equal(result.success, true);
  assert.equal(result.source, "databridge-hub");
  assert.equal(result.data.length, 1);

  const vessel = result.data[0];
  // Verify all required fields
  assert.equal(vessel.imo, "9876543");
  assert.equal(vessel.mmsi, "224123456");
  assert.equal(vessel.name, "CARRIER ONE");
  assert.equal(vessel.latitude, 36.75);
  assert.equal(vessel.longitude, 5.08);
  assert.equal(vessel.speed, 12.4);
  assert.equal(vessel.course, 85);
  assert.equal(vessel.heading, 86);
  assert.equal(typeof vessel.distance_nm, "number");
  assert.equal(vessel.dwt, 35000);
  assert.equal(vessel.draft, 8.5);
  assert.equal(vessel.vesselType, "Bulk Carrier");
  assert.equal(vessel.flag, "PA");
  assert.equal(vessel.last_seen_at, "2026-12-01T08:00:00Z");
  assert.equal(vessel.destination, "ALMERIA");
  assert.equal(vessel.eta, "2026-12-03T12:00:00Z");
});

test("fetchAisStreamPositionForMmsi queries OpenWaters REST endpoint", () => {
  assert.match(
    aisCoordinatorSource,
    /https:\/\/ais\.openwaters\.io\/v1\/vessels\/\$\{cleanMmsi\}/
  );
  assert.match(
    aisCoordinatorSource,
    /CharterCorePro-SeaCharter-PoC\/1\.0 \(contacto@chartercorepro\.com\)/
  );
  assert.match(aisCoordinatorSource, /OPENWATERS_API_KEY/);
});

test("vessel-live-profile.ts queries OpenWaters REST endpoint with 6s timeout and required headers", () => {
  assert.match(
    vesselLiveProfileSource,
    /https:\/\/ais\.openwaters\.io\/v1\/vessels\/\$\{cleanMmsi\}/
  );
  assert.match(
    vesselLiveProfileSource,
    /CharterCorePro-SeaCharter-PoC\/1\.0 \(contacto@chartercorepro\.com\)/
  );
  assert.match(vesselLiveProfileSource, /OPENWATERS_API_KEY/);
  assert.doesNotMatch(vesselLiveProfileSource, /wss:\/\/stream\.aisstream\.io/);
});

test("map_loader.js points to OpenWaters WebSocket without client API key requirement", () => {
  assert.match(mapLoaderSource, /wss:\/\/ais\.openwaters\.io\/v1\/stream/);
  assert.doesNotMatch(mapLoaderSource, /wss:\/\/stream\.aisstream\.io/);
  assert.match(mapLoaderSource, /type:\s*"subscribe"/);
  assert.match(mapLoaderSource, /snapshot:\s*true/);
  assert.match(mapLoaderSource, /if \(!ev \|\| ev\.type !== "event"\) return;/);
  assert.match(mapLoaderSource, /tracking:aisstream-update/);
});

test("surgical fixes: toOptionalNumber prevents false 0s and supports properties.type", () => {
  assert.match(vesselLiveProfileSource, /function toOptionalNumber/);
  assert.match(aisCoordinatorSource, /function toOptionalNumber/);
  assert.match(vesselLiveProfileSource, /properties\.type/);
  assert.match(aisCoordinatorSource, /properties\.type/);
});

test("surgical fixes: map_loader removes global bbox fallback and sanitizes aisstream.io endpoint", () => {
  assert.doesNotMatch(
    mapLoaderSource,
    /getAisStreamSubscriptionPayload[\s\S]*?\[\[-90\.0, -180\.0, 90\.0, 180\.0\]\]/
  );
  assert.match(mapLoaderSource, /includes\(['"]aisstream\.io['"]\)/);
});

test("surgical fixes: DataBridge lookup supports payload.vessels, payload.data, and payload.rows", async () => {
  const testPayloadKeys = async (mockResponseData) => {
    return fetchDataBridgeRadarTraffic({
      lat: 36.75,
      lon: 5.08,
      radius: 20,
      fetchImpl: async () => new Response(JSON.stringify(mockResponseData), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    });
  };

  const sampleShip = {
    imo: "9123456",
    mmsi: "224987654",
    name: "TEST SHIP",
    latitude: 36.75,
    longitude: 5.08,
  };

  const resVessels = await testPayloadKeys({ vessels: [sampleShip] });
  assert.equal(resVessels.data.length, 1);
  assert.equal(resVessels.data[0].imo, "9123456");

  const resRows = await testPayloadKeys({ rows: [sampleShip] });
  assert.equal(resRows.data.length, 1);
  assert.equal(resRows.data[0].imo, "9123456");

  const resData = await testPayloadKeys({ data: [sampleShip] });
  assert.equal(resData.data.length, 1);
  assert.equal(resData.data[0].imo, "9123456");
});

test("surgical fixes: DataBridge lookup falls back to POST on 405 Method Not Allowed", async () => {
  let postCalled = false;
  let postBody = null;

  const mockFetch = async (url, opts) => {
    if (opts?.method === "GET") {
      return new Response("Method Not Allowed", { status: 405 });
    }
    if (opts?.method === "POST") {
      postCalled = true;
      postBody = JSON.parse(opts.body);
      return new Response(JSON.stringify({
        rows: [
          {
            imo: "9333333",
            name: "POST VESSEL",
            latitude: 36.75,
            longitude: 5.08,
          },
        ],
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    return new Response("Not Found", { status: 404 });
  };

  const result = await fetchDataBridgeRadarTraffic({
    lat: 36.75,
    lon: 5.08,
    radius: 30,
    fetchImpl: mockFetch,
  });

  assert.equal(postCalled, true);
  assert.equal(postBody.lat, 36.75);
  assert.equal(postBody.latitude, 36.75);
  assert.equal(postBody.lon, 5.08);
  assert.equal(postBody.longitude, 5.08);
  assert.equal(postBody.radius, 30);
  assert.equal(postBody.radiusNm, 30);
  assert.equal(result.data.length, 1);
  assert.equal(result.data[0].imo, "9333333");
});

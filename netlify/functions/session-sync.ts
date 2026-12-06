import type { Config } from "@netlify/functions";
import {
  fetchFleetRows,
  getFleetRow,
  getFleetRowBySyncId,
  normalizeSessionSyncVessels,
  SESSION_SYNC_ACTION_MODULE,
  SESSION_SYNC_USER_ID,
  upsertSessionSync,
} from "../../db/session-sync.js";

type SessionSyncRequest = {
  user_id?: unknown;
  last_sync_data?: unknown;
  last_action_module?: unknown;
};

const MAX_SYNC_PAYLOAD_BYTES = 10 * 1024 * 1024;

const headers = {
  "cache-control": "no-store",
};

function readContentLength(req: Request) {
  const contentLength = Number(req.headers.get("content-length"));
  return Number.isFinite(contentLength) && contentLength >= 0 ? contentLength : null;
}

function payloadTooLarge(isEvent = false) {
  const data = { success: false, error: "Payload exceeds the 10 MB limit" };
  if (isEvent) {
    return {
      statusCode: 413,
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(data),
    };
  }
  return Response.json(data, { status: 413, headers });
}

function respond(status: number, data: Record<string, unknown>, isEvent = false) {
  if (isEvent) {
    return {
      statusCode: status,
      headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify(data),
    };
  }
  return Response.json(data, { status, headers });
}

async function parseIncomingRequest(reqOrEvent: unknown): Promise<{
  method: string;
  rawBody: string;
  contentLength: number | null;
  isEvent: boolean;
}> {
  if (reqOrEvent && typeof (reqOrEvent as Request).text === "function") {
    const req = reqOrEvent as Request;
    const cl = Number(req.headers.get("content-length"));
    const rawBody = await req.text();
    return {
      method: (req.method || "POST").toUpperCase(),
      rawBody,
      contentLength: Number.isFinite(cl) && cl >= 0 ? cl : null,
      isEvent: false,
    };
  }

  const evt = (reqOrEvent || {}) as Record<string, unknown>;
  const method = String(evt.httpMethod || evt.method || "POST").toUpperCase();
  let rawBody = "";
  if (typeof evt.body === "string") {
    rawBody = evt.isBase64Encoded
      ? Buffer.from(evt.body, "base64").toString("utf-8")
      : evt.body;
  } else if (evt.body && typeof evt.body === "object") {
    rawBody = JSON.stringify(evt.body);
  }
  const contentLength = Buffer.byteLength(rawBody, "utf8");
  return {
    method,
    rawBody,
    contentLength,
    isEvent: true,
  };
}

export async function handleSessionSync(reqOrEvent: unknown) {
  const { method, rawBody, contentLength, isEvent } = await parseIncomingRequest(reqOrEvent);

  if (method === "OPTIONS") {
    return respond(204, { success: true }, isEvent);
  }

  if (method === "GET") {
    try {
      let syncIdParam: string | null = null;
      let userIdParam: string | null = null;
      if (reqOrEvent && typeof (reqOrEvent as Request).url === "string") {
        try {
          const url = new URL((reqOrEvent as Request).url);
          syncIdParam = url.searchParams.get("sync_id") || url.searchParams.get("syncId");
          userIdParam = url.searchParams.get("user_id") || url.searchParams.get("userId");
        } catch (_) {}
      } else if (reqOrEvent && typeof reqOrEvent === "object") {
        const q = (reqOrEvent as any).queryStringParameters || {};
        syncIdParam = q.sync_id || q.syncId || null;
        userIdParam = q.user_id || q.userId || null;
      }

      if (syncIdParam) {
        const row = await getFleetRowBySyncId(syncIdParam, userIdParam || SESSION_SYNC_USER_ID);
        return respond(200, { success: true, session_sync: row ? [row] : [], row: row || null }, isEvent);
      }

      const rows = await fetchFleetRows();
      return respond(200, { success: true, session_sync: rows }, isEvent);
    } catch {
      return respond(200, { success: true, session_sync: [], fallback: true }, isEvent);
    }
  }

  if (method !== "POST") {
    return respond(405, { success: false, error: "Method not allowed" }, isEvent);
  }

  try {
    if (contentLength !== null && contentLength > MAX_SYNC_PAYLOAD_BYTES) return payloadTooLarge(isEvent);
    if (Buffer.byteLength(rawBody, "utf8") > MAX_SYNC_PAYLOAD_BYTES) return payloadTooLarge(isEvent);

    let body: SessionSyncRequest | null = null;
    try {
      body = JSON.parse(rawBody) as SessionSyncRequest | null;
    } catch {
      return respond(400, { success: false, error: "Invalid JSON body" }, isEvent);
    }

    if (!body || typeof body !== "object") {
      return respond(400, { success: false, error: "A JSON body is required" }, isEvent);
    }

    if (body.user_id !== SESSION_SYNC_USER_ID) {
      return respond(400, { success: false, error: "Invalid user_id" }, isEvent);
    }

    if (body.last_action_module !== SESSION_SYNC_ACTION_MODULE) {
      return respond(400, { success: false, error: "Invalid last_action_module" }, isEvent);
    }

    const lastSyncData = body.last_sync_data as Record<string, unknown> | null;
    if (!lastSyncData || typeof lastSyncData !== "object" || Array.isArray(lastSyncData)) {
      return respond(400, { success: false, error: "last_sync_data must be an object" }, isEvent);
    }

    if (lastSyncData.format !== "v2") {
      return respond(400, { success: false, error: "last_sync_data.format must be v2" }, isEvent);
    }

    const syncId = typeof lastSyncData.syncId === "string" && lastSyncData.syncId.trim()
      ? lastSyncData.syncId.trim()
      : typeof lastSyncData.sync_id === "string"
        ? lastSyncData.sync_id.trim()
        : "";
    if (!syncId) {
      return respond(400, { success: false, error: "last_sync_data.syncId must be a non-empty string" }, isEvent);
    }

    if (!Array.isArray(lastSyncData.vessels)) {
      return respond(400, { success: false, error: "last_sync_data.vessels must be an array" }, isEvent);
    }
    const normalizedVessels = normalizeSessionSyncVessels(lastSyncData.vessels);
    if (normalizedVessels.invalidCoordinateIndex >= 0) {
      return respond(400, {
        success: false,
        error: `last_sync_data.vessels[${normalizedVessels.invalidCoordinateIndex}] must include valid latitude and longitude`,
      }, isEvent);
    }

    if (typeof lastSyncData.updated_at !== "string" || Number.isNaN(Date.parse(lastSyncData.updated_at))) {
      return respond(400, { success: false, error: "last_sync_data.updated_at must be an ISO date" }, isEvent);
    }

    const canonicalSyncData = { ...lastSyncData };
    delete canonicalSyncData.sync_id;
    const completeSyncData = {
      ...canonicalSyncData,
      format: "v2",
      syncId,
      vessels: normalizedVessels.vessels,
      updated_at: lastSyncData.updated_at,
    };

    const savedSync = await upsertSessionSync({
      userId: SESSION_SYNC_USER_ID,
      lastSyncData: completeSyncData,
      lastActionModule: SESSION_SYNC_ACTION_MODULE,
    });

    const savedVessels = Array.isArray(savedSync.lastSyncData.vessels) ? savedSync.lastSyncData.vessels : [];
    if (savedSync.lastSyncData.syncId !== syncId || savedVessels.length !== normalizedVessels.vessels.length) {
      throw new Error("Persisted session sync does not match the submitted v2 payload");
    }

    return respond(200, {
      ...savedSync.lastSyncData,
      success: true,
      available: savedVessels.length > 0,
      vessel_count: savedVessels.length,
      session_sync: {
        user_id: savedSync.userId,
        last_sync_data: savedSync.lastSyncData,
        vessel_count: savedVessels.length,
        last_action_module: savedSync.lastActionModule,
        updated_at: savedSync.updatedAt,
      },
    }, isEvent);
  } catch (error: any) {
    const safeMessage = error instanceof Error ? error.message : String(error);
    const safeCode = error?.code || "UNKNOWN";
    console.error("[session-sync] Core PRO matching sync failed:", {
      code: safeCode,
      message: safeMessage,
    });
    return respond(500, { success: false, error: "Session sync failed", detail: safeMessage }, isEvent);
  }
}

export default async (req: Request) => {
  return handleSessionSync(req);
};

export const handler = async (event: unknown, context?: unknown) => {
  return handleSessionSync(event);
};

export const config: Config = {
  path: "/api/session-sync",
};

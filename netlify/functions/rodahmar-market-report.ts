import type { Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { getPool } from "../../db/index.js";
import { aggregateMarketReportData, aggregateLast7DaysMarketData } from "../../db/market-report.js";
import { buildMarketReportHtmlTemplate } from "../../db/market-report-template.js";
import { generateMarketReportPdfBuffer } from "../../db/market-report-pdf.js";
import { createCorsHeaders } from "./_shared/cors.js";
import { extractOwnerSession } from "./_shared/owner-auth-helper.js";
import { resolveChartererPlanCapabilities } from "./_shared/plan-capabilities.js";

const STORE_NAME = "rodahmar-market-reports";

export default async (req: Request) => {
  const corsHeaders = createCorsHeaders(req, "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);

    // -------------------------------------------------------------
    // Bloqueo en servidor para Plan Cargador 60 €
    // -------------------------------------------------------------
    const headerRole = req.headers.get("x-role")?.trim()?.toUpperCase() || "";
    const queryRole = url.searchParams.get("role")?.trim()?.toUpperCase() || "";

    let session: any = null;
    try {
      session = await extractOwnerSession(req);
    } catch (_) {
      // Session extraction optional if no credentials provided
    }

    const isCharterer = headerRole === "CHARTERER" || queryRole === "CHARTERER" || session?.role === "CHARTERER";

    if (isCharterer) {
      let orgData: any = null;
      const orgId = req.headers.get("x-organization-id") || url.searchParams.get("organization_id") || session?.organizationId;

      if (orgId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orgId)) {
        try {
          const pool = getPool();
          const orgRes = await pool.query(
            `SELECT subscription_plan, org_type FROM organizations WHERE id = $1 LIMIT 1;`,
            [orgId]
          );
          orgData = orgRes.rows[0];
        } catch (_) {}
      }

      // If no higher plan registered, defaults to CARGO_PUBLISHER_60
      const capabilities = resolveChartererPlanCapabilities(orgData || {});
      if (!capabilities.canAccessOtherModules) {
        return Response.json(
          {
            success: false,
            error: "El Reporte de Mercado no está incluido en el Plan Publicación de Cargas (60 €/mes).",
          },
          {
            status: 403,
            headers: {
              "Cache-Control": "no-store",
              "Content-Type": "application/json; charset=utf-8",
              ...corsHeaders,
            },
          }
        );
      }
    }

    // -------------------------------------------------------------
    // Parámetros de Ventana Temporal y Contexto Multi-Tenant
    // -------------------------------------------------------------
    const rawDays = parseInt(url.searchParams.get("days") || "7", 10);
    const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(90, rawDays)) : 7;
    const format = (url.searchParams.get("format") || "pdf").toLowerCase();

    const accountKey = url.searchParams.get("account_key") || url.searchParams.get("accountKey") || null;
    const organizationId = url.searchParams.get("organization_id") || url.searchParams.get("organizationId") || session?.organizationId || null;

    const reportData = await aggregateMarketReportData({
      days,
      accountKey,
      organizationId,
    });

    const htmlContent = buildMarketReportHtmlTemplate(reportData);

    if (format === "html") {
      return new Response(htmlContent, {
        status: 200,
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
          ...corsHeaders,
        },
      });
    }

    const filename = `SeaCharter_Core_PRO_Market_Report_${reportData.periodEnd}.pdf`;

    if (format === "json") {
      return Response.json(
        {
          success: true,
          report: reportData,
          filename,
        },
        {
          status: 200,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            ...corsHeaders,
          },
        }
      );
    }

    // Default: Direct PDF binary generation
    const pdfBuffer = await generateMarketReportPdfBuffer(htmlContent);

    // Save to Blobs for historical tracking
    try {
      const store = getStore({ name: STORE_NAME, consistency: "strong" });
      const blobKey = `reports/${reportData.reportId}.pdf`;
      await store.set(blobKey, pdfBuffer);
      await store.setJSON(`reports/${reportData.reportId}-meta.json`, reportData);
    } catch (blobErr) {
      console.warn("[market-report] Could not save report blob:", blobErr);
    }

    return new Response(pdfBuffer, {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(pdfBuffer.byteLength),
        "Cache-Control": "no-store",
        ...corsHeaders,
      },
    });
  } catch (error) {
    console.error("[market-report] Failed to generate market report:", error);
    return Response.json(
      {
        success: false,
        error: "Error al generar el SeaCharter Core PRO Market Report.",
        details: error instanceof Error ? error.message : String(error),
      },
      {
        status: 500,
        headers: {
          "Cache-Control": "no-store",
          ...corsHeaders,
        },
      }
    );
  }
};

export const config: Config = {
  path: "/api/rodahmar-market-report",
};

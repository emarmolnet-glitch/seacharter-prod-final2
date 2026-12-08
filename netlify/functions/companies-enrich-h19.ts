import type { Config } from "@netlify/functions";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { getPool } from "../../db/index.js";

export const DRY_CARGO_SEGMENTS = ["DRY_BULK", "GENERAL_CARGO", "COASTER", "PROJECT", "REEFER"] as const;
export const DEFAULT_BATCH_SIZE = 4;
export const DEFAULT_SCHEDULE = "0 */2 * * *";

export function getTimeBudgetMs(url?: string): number {
  if (process.env.H19_TIME_BUDGET_MS) {
    const custom = parseInt(process.env.H19_TIME_BUDGET_MS, 10);
    if (!isNaN(custom) && custom > 0) return custom;
  }
  const isBackground = Boolean(url && url.includes("-background")) || process.env.IS_BACKGROUND === "true";
  return isBackground ? 45_000 : 18_000;
}

export function isQuotaOr429Error(err: unknown): boolean {
  if (!err) return false;
  const errorObj = err as any;
  const status = errorObj.status || errorObj.statusCode || errorObj.response?.status;
  if (status === 429) return true;
  const message = String(errorObj.message || errorObj.details || errorObj || "");
  return (
    /\b429\b/i.test(message) ||
    /resource_exhausted/i.test(message) ||
    /quota/i.test(message) ||
    /too many requests/i.test(message) ||
    /rate[- ]?limit/i.test(message)
  );
}

export async function ensureMaritimeCompaniesSchema(pool: any): Promise<void> {
  const statements = [
    `CREATE TABLE IF NOT EXISTS maritime_companies (
      id serial PRIMARY KEY,
      company_name text,
      desk_email text,
      fallback_email text,
      phone text,
      whatsapp_phone text,
      contact_person text,
      country_code text,
      company_role text,
      status text,
      cargo_segments text[] DEFAULT '{}',
      fleet_count integer DEFAULT 0,
      website_url text,
      enrichment_status text DEFAULT 'PENDING',
      enrichment_attempts integer DEFAULT 0,
      last_enriched_at timestamptz,
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    )`,
    `ALTER TABLE maritime_companies ADD COLUMN IF NOT EXISTS cargo_segments text[] DEFAULT '{}'`,
    `ALTER TABLE maritime_companies ADD COLUMN IF NOT EXISTS fleet_count integer DEFAULT 0`,
    `ALTER TABLE maritime_companies ADD COLUMN IF NOT EXISTS website_url text`,
    `ALTER TABLE maritime_companies ADD COLUMN IF NOT EXISTS enrichment_status text DEFAULT 'PENDING'`,
    `ALTER TABLE maritime_companies ADD COLUMN IF NOT EXISTS enrichment_attempts integer DEFAULT 0`,
    `ALTER TABLE maritime_companies ADD COLUMN IF NOT EXISTS last_enriched_at timestamptz`,
  ];

  if (typeof pool.exec === "function") {
    await pool.exec(statements.join(";\n"));
  } else {
    for (const stmt of statements) {
      await pool.query(stmt);
    }
  }
}

export function buildCandidateQuery(): string {
  return `
    SELECT 
      mc.id,
      mc.company_name,
      mc.desk_email,
      mc.fallback_email,
      mc.phone,
      mc.whatsapp_phone,
      mc.contact_person,
      mc.country_code,
      mc.company_role,
      mc.cargo_segments,
      mc.fleet_count,
      mc.website_url,
      mc.enrichment_status,
      mc.enrichment_attempts,
      mc.last_enriched_at,
      CASE
        -- Nivel 1 (máxima prioridad): empresas con cargo_segments de carga seca/reefer con al menos
        -- un buque en vessels_master activo en ais_vessels (últimos 7 días)
        WHEN mc.cargo_segments && ARRAY['DRY_BULK','GENERAL_CARGO','COASTER','PROJECT','REEFER']::text[]
             AND EXISTS (
               SELECT 1
               FROM vessels_master vm
               JOIN ais_vessels ais ON (
                 (vm.imo_number IS NOT NULL AND ais.imo_number IS NOT NULL AND ais.imo_number::text = vm.imo_number::text)
                 OR (vm.mmsi IS NOT NULL AND ais.mmsi IS NOT NULL AND ais.mmsi::text = vm.mmsi::text)
               )
               WHERE vm.owner_company_id = mc.id
                 AND COALESCE(ais.last_seen_at, ais.updated_at, NOW()) >= NOW() - INTERVAL '7 days'
             )
        THEN 1

        -- Nivel 2: resto de empresas PENDING del bloque carga seca/reefer
        WHEN mc.cargo_segments && ARRAY['DRY_BULK','GENERAL_CARGO','COASTER','PROJECT','REEFER']::text[]
             AND (mc.enrichment_status = 'PENDING' OR mc.enrichment_status IS NULL)
        THEN 2

        -- Nivel 3 (ahorro de crédito Google): empresas PARTIAL del bloque carga seca/reefer que ya tienen website_url
        -- pero aún no tienen desk_email
        WHEN mc.cargo_segments && ARRAY['DRY_BULK','GENERAL_CARGO','COASTER','PROJECT','REEFER']::text[]
             AND mc.enrichment_status = 'PARTIAL'
             AND mc.website_url IS NOT NULL
             AND TRIM(mc.website_url) != ''
             AND (mc.desk_email IS NULL OR TRIM(mc.desk_email) = '')
        THEN 3

        -- Nivel 4 (cola final): resto de segmentos (TANKER, CONTAINER, GAS, RO_RO, OFFSHORE, {})
        ELSE 4
      END AS priority_tier
    FROM maritime_companies mc
    WHERE (
      (mc.enrichment_status IS NULL OR mc.enrichment_status = 'PENDING')
      OR (
        mc.enrichment_status = 'PARTIAL'
        AND mc.website_url IS NOT NULL
        AND TRIM(mc.website_url) != ''
        AND COALESCE(mc.enrichment_attempts, 0) < 3
      )
    )
    AND (
      mc.last_enriched_at IS NULL
      OR mc.last_enriched_at < NOW() - INTERVAL '12 hours'
    )
    ORDER BY
      priority_tier ASC,
      mc.fleet_count DESC NULLS LAST,
      mc.enrichment_attempts ASC NULLS FIRST,
      mc.id ASC
    LIMIT $1
  `;
}

export interface ExtractedContacts {
  deskEmail: string | null;
  fallbackEmail: string | null;
  phone: string | null;
  visitedUrls: string[];
}

export async function extractDirectHttpContacts(
  websiteUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<ExtractedContacts> {
  const result: ExtractedContacts = {
    deskEmail: null,
    fallbackEmail: null,
    phone: null,
    visitedUrls: [],
  };

  let baseUrl = websiteUrl.trim();
  if (!baseUrl.startsWith("http://") && !baseUrl.startsWith("https://")) {
    baseUrl = `https://${baseUrl}`;
  }
  baseUrl = baseUrl.replace(/\/+$/, "");

  const subpaths = ["", "/contact", "/contact-us", "/chartering", "/about", "/about-us"];
  const emailsFound = new Set<string>();
  const phoneNumbersFound = new Set<string>();

  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const junkEmailPattern = /\.(png|jpg|jpeg|gif|webp|svg|css|js)$|example\.com|domain\.com|sentry\.io|wixpress\.com/i;

  for (const path of subpaths) {
    const targetUrl = `${baseUrl}${path}`;
    try {
      result.visitedUrls.push(targetUrl);
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);

      const res = await fetchFn(targetUrl, {
        signal: controller.signal,
        headers: {
          "User-Agent": "SeaCharter-CompanyVerifier/1.0 (Commercial Operations)",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
      });
      clearTimeout(timeoutId);

      if (!res.ok) continue;
      const html = await res.text();

      const matchedEmails = html.match(emailRegex) || [];
      for (const email of matchedEmails) {
        const lower = email.toLowerCase().trim();
        if (!junkEmailPattern.test(lower)) {
          emailsFound.add(lower);
        }
      }

      const phoneRegex = /(?:\+?\d{1,3}[-.\s]?)?\(?\d{2,4}\)?[-.\s]?\d{3,4}[-.\s]?\d{3,4}/g;
      const matchedPhones = html.match(phoneRegex) || [];
      for (const ph of matchedPhones) {
        const clean = ph.trim();
        const digitsOnly = clean.replace(/\D/g, "");
        if (digitsOnly.length >= 8 && digitsOnly.length <= 15) {
          phoneNumbersFound.add(clean);
        }
      }

      const deskCandidate = Array.from(emailsFound).find((e) =>
        /chartering|dry|bulk|cargo|commercial|fixing|ops|operations|desk/i.test(e),
      );
      if (deskCandidate) {
        result.deskEmail = deskCandidate;
        break;
      }
    } catch {
      // Ignore subpath fetch timeouts or network errors
    }
  }

  const allEmails = Array.from(emailsFound);
  if (!result.deskEmail && allEmails.length > 0) {
    const deskCandidate = allEmails.find((e) =>
      /chartering|dry|bulk|cargo|commercial|fixing|ops|operations|desk/i.test(e),
    );
    result.deskEmail = deskCandidate || allEmails[0];
  }

  if (result.deskEmail) {
    const remaining = allEmails.filter((e) => e !== result.deskEmail);
    if (remaining.length > 0) {
      result.fallbackEmail = remaining[0];
    }
  }

  if (phoneNumbersFound.size > 0) {
    result.phone = Array.from(phoneNumbersFound)[0];
  }

  return result;
}

export interface GeminiEnrichmentResult {
  website_url?: string | null;
  desk_email?: string | null;
  fallback_email?: string | null;
  phone?: string | null;
  cargo_segments?: string[];
}

export async function enrichCompanyWithGemini(
  company: { id: number; company_name: string },
  apiKey: string,
): Promise<GeminiEnrichmentResult> {
  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: "gemini-2.5-flash",
    tools: [{ googleSearch: {} } as any],
  });

  const prompt = `You are a maritime commercial intelligence researcher. Search for the commercial shipping company: "${company.company_name}".
Extract official contact and fleet data and return ONLY a valid JSON object:
{
  "website_url": "official website URL or null",
  "desk_email": "chartering or operations desk email or null",
  "fallback_email": "general contact email or null",
  "phone": "telephone number with country code or null",
  "cargo_segments": ["DRY_BULK", "GENERAL_CARGO", "COASTER", "PROJECT", "REEFER", "TANKER", "CONTAINER"]
}
Return only JSON.`;

  const response = await model.generateContent(prompt);
  const text = response.response.text();
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      return JSON.parse(jsonMatch[0]);
    } catch {
      // Fallback
    }
  }
  return {};
}

export async function processCompanyEnrichment(
  company: any,
  options: {
    pool: any;
    fetchFn?: typeof fetch;
    geminiCaller?: (company: any) => Promise<GeminiEnrichmentResult>;
  },
): Promise<{
  success: boolean;
  quotaHit: boolean;
  methodUsed: "direct_http" | "google_grounding" | "skipped";
  status: string;
  error?: string;
}> {
  const { pool, fetchFn = fetch, geminiCaller } = options;
  const companyId = company.id;

  // Nivel 3 (ahorro de crédito Google): Si ya tiene website_url pero no desk_email,
  // intenta primero extracción HTTP directa sobre /contact, /chartering, /about SIN consumir llamada a Gemini Search Grounding.
  if (company.website_url && (!company.desk_email || company.desk_email.trim() === "")) {
    try {
      const httpResult = await extractDirectHttpContacts(company.website_url, fetchFn);
      if (httpResult.deskEmail) {
        await pool.query(
          `UPDATE maritime_companies
           SET desk_email = COALESCE($1, desk_email),
               fallback_email = COALESCE($2, fallback_email),
               phone = COALESCE($3, phone),
               enrichment_status = 'ENRICHED',
               enrichment_attempts = COALESCE(enrichment_attempts, 0) + 1,
               last_enriched_at = NOW(),
               updated_at = NOW()
           WHERE id = $4`,
          [httpResult.deskEmail, httpResult.fallbackEmail, httpResult.phone, companyId],
        );
        console.info(`[H19] Direct HTTP extraction succeeded for company_id=${companyId} without Google Search Grounding.`);
        return {
          success: true,
          quotaHit: false,
          methodUsed: "direct_http",
          status: "ENRICHED",
        };
      }
    } catch (httpErr) {
      console.warn(`[H19] Direct HTTP extraction failed for company_id=${companyId}:`, httpErr);
    }
  }

  // Google Search Grounding con Gemini
  try {
    let geminiResult: GeminiEnrichmentResult;
    if (geminiCaller) {
      geminiResult = await geminiCaller(company);
    } else {
      const apiKey =
        (typeof Netlify !== "undefined" && (Netlify.env?.get?.("GEMINI_API_KEY") || Netlify.env?.get?.("GOOGLE_API_KEY") || Netlify.env?.get?.("GOOGLE_GENAI_API_KEY"))) ||
        process.env.GEMINI_API_KEY ||
        process.env.GOOGLE_API_KEY;

      if (!apiKey) {
        console.warn(`[H19] No GEMINI_API_KEY configured. Keeping company_id=${companyId} in PENDING.`);
        return {
          success: false,
          quotaHit: false,
          methodUsed: "skipped",
          status: "PENDING",
          error: "GEMINI_API_KEY not configured",
        };
      }

      geminiResult = await enrichCompanyWithGemini(company, apiKey);
    }

    const hasDeskEmail = Boolean(geminiResult.desk_email?.trim());
    const hasWebsite = Boolean(geminiResult.website_url?.trim() || company.website_url?.trim());
    const newStatus = hasDeskEmail ? "ENRICHED" : hasWebsite ? "PARTIAL" : "NOT_FOUND";

    await pool.query(
      `UPDATE maritime_companies
       SET website_url = COALESCE($1, website_url),
           desk_email = COALESCE($2, desk_email),
           fallback_email = COALESCE($3, fallback_email),
           phone = COALESCE($4, phone),
           enrichment_status = $5,
           enrichment_attempts = COALESCE(enrichment_attempts, 0) + 1,
           last_enriched_at = NOW(),
           updated_at = NOW()
       WHERE id = $6`,
      [
        geminiResult.website_url || null,
        geminiResult.desk_email || null,
        geminiResult.fallback_email || null,
        geminiResult.phone || null,
        newStatus,
        companyId,
      ],
    );

    return {
      success: true,
      quotaHit: false,
      methodUsed: "google_grounding",
      status: newStatus,
    };
  } catch (err) {
    if (isQuotaOr429Error(err)) {
      const reason = err instanceof Error ? err.message : String(err);
      console.warn(`[H19] Quota/429 hit on company_id=${companyId}: ${reason}`);
      // Mantiene la empresa en PENDING sin marcarla falsamente como NOT_FOUND
      await pool.query(
        `UPDATE maritime_companies
         SET enrichment_status = 'PENDING',
             updated_at = NOW()
         WHERE id = $1`,
        [companyId],
      );
      return {
        success: false,
        quotaHit: true,
        methodUsed: "google_grounding",
        status: "PENDING",
        error: reason,
      };
    }

    // Errores normales que no son de cuota (p. ej. empresa no hallada)
    const currentAttempts = (company.enrichment_attempts || 0) + 1;
    const isExhausted = currentAttempts >= 3;
    const finalStatus = isExhausted ? "NOT_FOUND" : (company.enrichment_status || "PENDING");

    await pool.query(
      `UPDATE maritime_companies
       SET enrichment_status = $1,
           enrichment_attempts = $2,
           last_enriched_at = NOW(),
           updated_at = NOW()
       WHERE id = $3`,
      [finalStatus, currentAttempts, companyId],
    );

    return {
      success: false,
      quotaHit: false,
      methodUsed: "google_grounding",
      status: finalStatus,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface BatchOptions {
  pool?: any;
  batchSize?: number;
  timeBudgetMs?: number;
  fetchFn?: typeof fetch;
  geminiCaller?: (company: any) => Promise<GeminiEnrichmentResult>;
}

export async function runEnrichmentBatch(options: BatchOptions = {}) {
  const startTime = Date.now();
  const pool = options.pool || getPool();
  const batchSize = options.batchSize || Math.max(1, parseInt(process.env.H19_BATCH_SIZE || "4", 10) || DEFAULT_BATCH_SIZE);
  const timeBudgetMs = options.timeBudgetMs ?? 18_000;

  await ensureMaritimeCompaniesSchema(pool);

  const query = buildCandidateQuery();
  const result = await pool.query(query, [batchSize]);
  const candidates = result.rows || [];

  console.info(`[H19] Found ${candidates.length} candidates for enrichment (limit=${batchSize}, timeBudget=${timeBudgetMs}ms).`);

  let processedCount = 0;
  let quotaHit = false;
  let timeBudgetHit = false;
  const processedCompanies = [];

  for (const company of candidates) {
    const elapsed = Date.now() - startTime;
    if (elapsed >= timeBudgetMs) {
      console.warn(`[H19] Time budget exceeded (${elapsed}ms >= ${timeBudgetMs}ms). Halting batch gracefully.`);
      timeBudgetHit = true;
      break;
    }

    const processResult = await processCompanyEnrichment(company, {
      pool,
      fetchFn: options.fetchFn,
      geminiCaller: options.geminiCaller,
    });

    processedCount++;
    processedCompanies.push({
      id: company.id,
      company_name: company.company_name,
      ...processResult,
    });

    if (processResult.quotaHit) {
      quotaHit = true;
      console.warn(`[H19] Halting micro-batch immediately due to Quota/429 hit on company_id=${company.id}.`);
      break;
    }
  }

  const durationMs = Date.now() - startTime;
  return {
    success: true,
    processedCount,
    candidatesFound: candidates.length,
    quotaHit,
    timeBudgetHit,
    durationMs,
    processedCompanies,
  };
}

export default async (req: Request) => {
  console.log(`[H19] Starting scheduled company enrichment micro-batch (${DEFAULT_SCHEDULE})...`);
  const timeBudgetMs = getTimeBudgetMs(req.url);
  const batchSize = Math.max(1, parseInt(process.env.H19_BATCH_SIZE || "4", 10) || DEFAULT_BATCH_SIZE);

  try {
    const result = await runEnrichmentBatch({
      batchSize,
      timeBudgetMs,
    });
    return Response.json(result);
  } catch (error) {
    console.error("[H19] Enrichment batch execution crashed:", error);
    return Response.json({ success: false, error: String(error) }, { status: 500 });
  }
};

export const config: Config = {
  schedule: "0 */2 * * *",
};

/** @description Starting a private audit from the app: the audit input fields, body validation, quota and plan checks, then creating and queueing the job. */
import { clampPageLimit, normalizeUrl, parseAuditCompetitorUrls } from "../../../shared/audit-engine.js";
import { auditAddressError } from "../../../shared/audit-basics.js";
import { parseBacklinkRows } from "../../../shared/backlink-audit.js";
import { parseExtractionRules } from "../../../shared/custom-extraction.js";
import { crawlSettingsActive, parseCrawlSettings } from "../../../shared/crawl-settings.js";
import { secretBoxConfigured } from "../../lib/secret-box.js";
import { parseKeywordRows } from "../../../shared/keyword-rank-audit.js";
import { DEFAULT_CRAWL_PAGES } from "../../../shared/crawl-depth.js";
import { parseLocalSeoInput } from "../../../shared/local-seo-audit.js";
import { normalizeRenderedCrawlTarget } from "../../../shared/rendered-crawl-scale.js";
import { auditAuthorizationStatus, betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { recordAccessEvent } from "../../lib/access-events.js";
import { json, jsonNoStore } from "../../lib/http.js";
import { auditTemplateKey } from "../../../shared/agency-kit.js";
import { auditJobResponse } from "../../lib/serializers.js";
import { cleanText } from "../../lib/text.js";
import { body, number, parseJsonBody, text, z } from "../../lib/validation.js";
import { lastCrawlSettingsRow } from "./common.js";
import { auditQuotaStatus } from "./quota.js";
import { activeAuditJobForTarget, activeAuditJobCount, createAuditJob } from "./jobs.js";
import { failStaleRunningAuditJobs } from "./stale.js";
import { enqueueAuditJob } from "./process.js";

const scalarInput = z.union([z.string(), z.number()]).nullish();

const listInput = z.union([z.string(), z.array(z.unknown())]).nullish();

const objectInput = z.record(z.string(), z.unknown()).nullish();

/** @template {string} K @template S @param {K[]} keys @param {S} schema @returns {Record<K, S>} the same schema under each key */
function fieldsOf(keys, schema) {
  return /** @type {Record<K, S>} */ (Object.fromEntries(keys.map((key) => [key, schema])));
}

export const auditInputFields = {
  ...fieldsOf(["competitorUrls", "competitor_urls", "competitors"], listInput),
  ...fieldsOf(["extractionRules", "extraction_rules"], listInput),
  ...fieldsOf(["crawlSettings", "crawl_settings"], objectInput),
  ...fieldsOf(["backlinks", "backlinkRows", "backlink_rows", "backlinkCsv", "backlink_csv"], listInput),
  ...fieldsOf(["localSeo", "localSEO", "local_seo", "localSeoInput", "location"], objectInput),
  ...fieldsOf(
    [
      "businessName",
      "localBusinessName",
      "business_name",
      "phone",
      "localPhone",
      "phone_number",
      "address",
      "localAddress",
      "business_address",
      "googleBusinessProfileUrl",
      "gbpUrl",
      "gbp_url"
    ],
    scalarInput
  ),
  ...fieldsOf(
    [
      "localKeywords",
      "local_keywords",
      "citations",
      "citationRows",
      "citation_rows",
      "citationUrls",
      "citation_urls",
      "citationCsv",
      "citation_csv"
    ],
    listInput
  ),
  ...fieldsOf(
    [
      "keywordRows",
      "keyword_rows",
      "keywordRankRows",
      "keyword_rank_rows",
      "keywordCsv",
      "keyword_csv",
      "searchConsoleRows",
      "search_console_rows",
      "gscRows",
      "gsc_rows"
    ],
    listInput
  )
};

const AuditRunBody = body({
  url: z.string().nullish(),
  maxPages: number(),
  renderedCrawlTarget: number(),
  rendered_crawl_target: number(),
  crawlScaleTarget: number(),
  funnelKey: text(64),
  landingPath: text(500),
  template: text(20),
  ...auditInputFields
});

export async function runPrivateAudit(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {ExecutionContext} */ ctx
) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const parsed = await parseJsonBody(request, AuditRunBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;

  const addressError = auditAddressError(body.url || "");
  if (addressError) return json({ error: addressError }, 400);
  const targetUrl = normalizeUrl(body.url || "");

  const competitorInput = parseAuditCompetitorUrls(body, targetUrl);
  if (!competitorInput.ok) {
    return jsonNoStore({ error: competitorInput.error }, 400);
  }
  const competitorUrls = competitorInput.urls;
  const backlinkInput = parseBacklinkRows(body, targetUrl, { allowPrivate: false });
  if (!backlinkInput.ok) {
    return jsonNoStore({ error: backlinkInput.error }, 400);
  }
  const backlinkRows = backlinkInput.rows;
  const localSeoInput = parseLocalSeoInput(body, targetUrl, { allowPrivate: false });
  if (!localSeoInput.ok) {
    return jsonNoStore({ error: localSeoInput.error }, 400);
  }
  const localSeo = localSeoInput.input;
  const keywordInput = parseKeywordRows(body, targetUrl, { allowPrivate: false });
  if (!keywordInput.ok) {
    return jsonNoStore({ error: keywordInput.error }, 400);
  }
  const keywordRows = keywordInput.rows;
  const extractionInput = parseExtractionRules(body.extractionRules ?? body.extraction_rules ?? []);
  if (!extractionInput.ok) {
    return jsonNoStore({ error: extractionInput.error }, 400);
  }
  const extractionRules = extractionInput.rules;
  const crawlInput = parseCrawlSettings(body.crawlSettings ?? body.crawl_settings ?? null, targetUrl);
  if (!crawlInput.ok) {
    return jsonNoStore({ error: crawlInput.error }, 400);
  }
  if (crawlInput.auth && !secretBoxConfigured(env)) {
    return jsonNoStore(
      { error: "Password-protected sites aren't available yet. Contact support to turn them on." },
      400
    );
  }
  const crawlSettings = crawlInput.settings;
  const reusedAuth =
    !crawlInput.auth && (body.crawlSettings ?? body.crawl_settings)?.reuseAuth === true
      ? await lastCrawlAuthSealed(env, access.ownerEmail, targetUrl)
      : "";
  const renderedCrawlTarget = normalizeRenderedCrawlTarget(
    body.renderedCrawlTarget || body.rendered_crawl_target || body.crawlScaleTarget || 0
  );
  const maxPages = clampPageLimit(body.maxPages || 10);

  const liteEligible =
    maxPages <= DEFAULT_CRAWL_PAGES &&
    !competitorUrls.length &&
    !backlinkRows.length &&
    !keywordRows.length &&
    !extractionRules.length &&
    !crawlSettingsActive(crawlSettings) &&
    !crawlInput.auth &&
    !localSeo?.enabled &&
    !renderedCrawlTarget;
  const authorization = await auditAuthorizationStatus(env, access, targetUrl, { allowLite: liteEligible });
  if (!authorization.ok) {
    return jsonNoStore(
      {
        error: authorization.error,
        code: authorization.code,
        site: authorization.site
      },
      authorization.status || 403
    );
  }
  await failStaleRunningAuditJobs(env, access.ownerEmail);
  const existingJob = await activeAuditJobForTarget(
    env,
    access,
    targetUrl,
    competitorUrls,
    backlinkRows,
    localSeo,
    keywordRows,
    renderedCrawlTarget,
    maxPages,
    extractionRules,
    /** @type {Parameters<typeof activeAuditJobForTarget>[10]} jobs.js infers only null from the default */ (
      /** @type {unknown} */ (crawlSettings)
    )
  );
  if (existingJob) {
    return jsonNoStore(
      {
        ok: true,
        mode: "queued",
        deduped: true,
        job: auditJobResponse(existingJob),
        jobId: existingJob.id,
        statusUrl: `/api/audit/jobs/${existingJob.id}`
      },
      202
    );
  }

  const activeCount = await activeAuditJobCount(env, access);
  if (activeCount >= 3) {
    return jsonNoStore(
      {
        error: "You already have 3 audits running. Wait for one to finish before starting another.",
        code: "AUDIT_JOBS_ACTIVE_LIMIT"
      },
      429
    );
  }

  const quota = await auditQuotaStatus(request, env, access, targetUrl, { lite: Boolean(authorization.lite) });
  if (!quota.ok) {
    return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);
  }

  const job = await createAuditJob(env, access, targetUrl, maxPages, {
    competitorUrls,
    backlinkRows,
    localSeo,
    keywordRows,
    renderedCrawlTarget,
    extractionRules,
    crawlSettings,
    crawlAuth: crawlInput.auth,
    crawlAuthSealed: reusedAuth,
    template: auditTemplateKey(body.template)
  });
  await enqueueAuditJob(env, ctx, job.id, new URL(request.url).origin);
  await recordAccessEvent(env, {
    step: "audit_started",
    funnelKey: body.funnelKey || cleanText(request.headers.get("x-seofixkit-funnel-key") || "", 64),
    ownerEmail: access.ownerEmail || job.owner_email,
    source: access.accessMode === "founder-override" ? "founder-override" : "private-beta",
    landingPath: body.landingPath || cleanText(`/${job.target_host || "audit"}`, 500),
    request,
    metadata: { jobId: job.id, targetHost: job.target_host, maxPages: job.max_pages }
  });

  return jsonNoStore(
    {
      ok: true,
      mode: "queued",
      job: auditJobResponse(job),
      jobId: job.id,
      statusUrl: `/api/audit/jobs/${job.id}`
    },
    202
  );
}

async function lastCrawlAuthSealed(
  /** @type {Env} */ env,
  /** @type {string} */ ownerEmail,
  /** @type {string} */ targetUrl
) {
  return (await lastCrawlSettingsRow(env, ownerEmail, targetUrl))?.crawl_auth_sealed || "";
}

import {
  AI_FIX_LIMITS,
  ALT_SCHEMA,
  META_SCHEMA,
  altDrafts,
  altPrompt,
  brandVoice,
  imagesNeedingAlt,
  metaDrafts,
  metaFacts,
  metaPrompt,
  pagesNeedingMeta
} from "../../shared/ai-page-fixes.js";
import { cleanText } from "../../shared/text.js";
import { customerSiteRequest } from "./fix-connections.js";
import { meteredAiFetch, monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";
import { parseJson } from "./text.js";
import { isAiBudgetError } from "./ai-spend-guard.js";
import { safeFetch } from "../../shared/url-safety.js";

export const AI_META_CALL_USD = 0.1;
export const AI_ALT_CALL_USD = 0.08;
const TIMEOUT_MS = 120_000;
const IMAGE_BYTES_MAX = 3_500_000;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);

/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} AiFetcher */
/** @typedef {{ type: "base64", media_type: string, data: string }} ImageSource An image as the Messages API takes it */
/** @typedef {{ id: string, page_url: string, kind: string, target: string | null, before_value: string | null, value: string, status: string, updated_at: string }} AiDraftRow An ai_fix_drafts row */

export class AiFixError extends Error {
  /** @param {string} message @param {number} status @param {string} code */
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** @param {Partial<Env> | null | undefined} env */
export const aiFixesConfigured = (env) => Boolean(env?.AI_VISIBILITY_ANTHROPIC_API_KEY);

/** @template T @param {T[]} items @param {number} size */
const chunk = (items, size) => {
  /** @type {T[][]} */
  const out = [];
  for (let index = 0; index < items.length; index += size) out.push(items.slice(index, index + size));
  return out;
};

/** @param {{ refund: (usd: number) => unknown }} allowance @param {number} usd @returns {(error: unknown) => never} */
export const refundIfPaused = (allowance, usd) => (error) => {
  if (isAiBudgetError(error)) allowance.refund(usd);
  throw error;
};

/** @param {Env} env @param {{ ownerEmail: string, accessMode: unknown, report: { id?: string } & import("../../shared/ai-page-fixes.js").AiFixReport, kinds?: string[], pageUrls?: string[] }} input
 * @param {{ fetcher?: AiFetcher, imageFetcher?: (src: string) => Promise<ImageSource | null>, now?: number }} [options] */
export async function writeAiFixes(
  env,
  { ownerEmail, accessMode, report, kinds = ["meta", "alt"], pageUrls = [] },
  { fetcher = safeFetch, imageFetcher = siteImageFetch, now = Date.now() } = {}
) {
  if (!aiFixesConfigured(env)) throw new AiFixError("AI-written fixes aren't switched on yet.", 503, "AI_FIXES_OFF");
  const plan = await paidPlanKey(env, ownerEmail, accessMode, { reportId: report?.id });
  if (!plan)
    throw new AiFixError(
      "AI-written fixes come with the Fix Pack and the Pro and Agency Workspace plans.",
      402,
      "PAID_FEATURE_LOCKED"
    );
  const allowance = await monthlyAllowance(env, ownerEmail, plan, now);
  const voice = brandVoice(report);
  const chosen = new Set(pageUrls);
  const metaUrls = (
    chosen.size ? [...chosen] : pagesNeedingMeta(report).map((/** @type {{ url: string }} */ row) => row.url)
  ).slice(0, AI_FIX_LIMITS.pagesPerRun);
  const images = imagesNeedingAlt(report)
    .filter((image) => !chosen.size || chosen.has(image.pageUrl))
    .slice(0, AI_FIX_LIMITS.imagesPerRun);
  const drafts = [];
  let skipped = 0;
  let stoppedForAllowance = false;
  const model = cleanText(env.AI_VISIBILITY_ANTHROPIC_MODEL || "", 80) || "claude-opus-5-5";
  try {
    if (kinds.includes("meta")) {
      for (const batch of chunk(metaFacts(report, metaUrls), AI_FIX_LIMITS.pagesPerCall)) {
        if (!(await allowance.take(AI_META_CALL_USD))) {
          stoppedForAllowance = true;
          break;
        }
        const payload = await callModel(env, fetcher, model, META_SCHEMA, [
          { type: "text", text: metaPrompt(voice, batch) }
        ]).catch(refundIfPaused(allowance, AI_META_CALL_USD));
        const found = metaDrafts(payload, batch, voice);
        if (!payload) skipped += batch.length;
        drafts.push(...found);
      }
    }
    if (kinds.includes("alt") && !stoppedForAllowance) {
      for (const batch of chunk(images, AI_FIX_LIMITS.imagesPerCall)) {
        const loaded = [];
        for (const image of batch) {
          const source = await imageFetcher(image.src).catch(() => null);
          if (source) loaded.push({ ...image, source });
          else skipped += 1;
        }
        if (!loaded.length) continue;
        if (!(await allowance.take(AI_ALT_CALL_USD))) {
          stoppedForAllowance = true;
          break;
        }
        const content = [
          ...loaded.map((image) => ({ type: "image", source: image.source })),
          { type: "text", text: altPrompt(voice, loaded) }
        ];
        const payload = await callModel(env, fetcher, model, ALT_SCHEMA, content).catch(
          refundIfPaused(allowance, AI_ALT_CALL_USD)
        );
        if (!payload) skipped += loaded.length;
        drafts.push(...altDrafts(payload, loaded));
      }
    }
  } finally {
    await recordSpend(env, ownerEmail, "anthropic-ai-fixes", allowance, now);
  }
  if (!drafts.length && stoppedForAllowance)
    throw new AiFixError(
      "This month's AI and data allowance for your plan is used up. It resets on the 1st.",
      429,
      "ALLOWANCE_USED"
    );
  return { drafts, skipped, stoppedForAllowance, pagesAsked: metaUrls.length, imagesAsked: images.length };
}

/** @param {AiDraftRow} row */
const publicDraft = (row) => ({
  id: row.id,
  pageUrl: row.page_url,
  kind: row.kind,
  target: row.target || "",
  before: row.before_value,
  value: row.value,
  status: row.status,
  updatedAt: row.updated_at
});

/** @param {Env} env @param {string} ownerEmail @param {string} reportId */
export async function loadAiDrafts(env, ownerEmail, reportId) {
  const rows = await /** @type {Promise<D1Result<AiDraftRow>>} */ (
    env.WAITLIST_DB.prepare(
      `SELECT * FROM ai_fix_drafts WHERE report_id = ? AND owner_email = ? ORDER BY page_url, kind, target LIMIT 1000`
    )
      .bind(reportId, ownerEmail)
      .all()
  ).catch(() => ({ results: [] }));
  return (rows.results || []).map(publicDraft);
}

/** @param {Env} env @param {AiFetcher} unmetered @param {string} model @param {object} schema @param {unknown[]} content @returns {Promise<any>} the model's JSON answer (vendor JSON), or null */
export async function callModel(env, unmetered, model, schema, content) {
  const fetcher = meteredAiFetch(env, "page-fixes", unmetered, { charged: true });
  const fallbacks = /^claude-(opus-5|fable-5|sonnet-5-5)/.test(model);
  const response = await fetcher("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": env.AI_VISIBILITY_ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      ...(fallbacks ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {})
    },
    body: JSON.stringify({
      model,
      max_tokens: 8000,
      output_config: { effort: "low", format: { type: "json_schema", schema } },
      ...(fallbacks ? { fallbacks: "default" } : {}),
      messages: [{ role: "user", content }]
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  }).catch((/** @type {unknown} */ error) => {
    if (isAiBudgetError(error)) throw error;
    return null;
  });
  if (!response?.ok) return null;
  const payload = await response.json().catch(() => null);
  if (!payload || payload.stop_reason === "refusal") return null;
  const text =
    (payload.content || []).find((/** @type {{ type?: string, text?: string }} */ block) => block.type === "text")
      ?.text || "";
  return parseJson(text, null);
}

/** @param {string} src @returns {Promise<ImageSource | null>} */
async function siteImageFetch(src) {
  const response = await customerSiteRequest(src, { headers: { accept: "image/*" } }, { followRedirects: true });
  if (!response.ok) return null;
  const type = String(response.headers.get("content-type") || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (!IMAGE_TYPES.has(type)) return null;
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > IMAGE_BYTES_MAX) return null;
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (!bytes.length || bytes.length > IMAGE_BYTES_MAX) return null;
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return { type: "base64", media_type: type, data: btoa(binary) };
}

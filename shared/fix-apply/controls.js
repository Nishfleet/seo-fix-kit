import { FIELD_KEYS, isAltKey, isLinkKey } from "./ops.js";

/** @typedef {{ sites: string[], percent: number }} FixKindRollout */
/** @typedef {{ paused: boolean, pausedProviders: string[], reason: string, rollouts: Record<string, FixKindRollout> }} FixApplyControls */
/** @typedef {{ code: "FIX_APPLY_PAUSED", error: string, status: 503 } | { code: "FIX_KIND_NOT_RELEASED", error: string, status: 409, heldKinds: string[] }} FixApplyHold */

export const FIX_KINDS = [...FIELD_KEYS, "alt", "link"];
const MAX_SITES = 200;
const MAX_REASON = 300;
const HOST = /^[a-z0-9.-]+\.[a-z]{2,}$/;

/** @returns {FixApplyControls} */
export const openControls = () => ({ paused: false, pausedProviders: [], reason: "", rollouts: {} });

/** @param {unknown} key */
export function fixKind(key) {
  if (isAltKey(String(key))) return "alt";
  if (isLinkKey(String(key))) return "link";
  return String(key);
}

/** @param {unknown} host */
export const plainHost = (host) =>
  String(host || "")
    .trim()
    .toLowerCase()
    .replace(/^www\./, "")
    .replace(/\.$/, "");

/** @param {string} text @returns {number} @description FNV-1a, so a site's bucket for a fix kind never changes between requests */
function bucket(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % 100;
}

/** @param {string} kind @param {string} siteHost */
export const rolloutBucket = (kind, siteHost) => bucket(`${kind}:${plainHost(siteHost)}`);

/** @param {unknown} input @param {readonly string[]} providers @returns {{ controls: FixApplyControls } | { error: string }} */
export function parseControls(input, providers) {
  const raw = /** @type {Record<string, unknown>} @description an admin request body, read field by field below */ (
    input && typeof input === "object" ? input : {}
  );
  const pausedProviders = Array.isArray(raw.pausedProviders) ? raw.pausedProviders.map(String) : [];
  const unknownProvider = pausedProviders.find((provider) => !providers.includes(provider));
  if (unknownProvider) return { error: `Unknown platform: ${unknownProvider}.` };
  const rolloutInput = /** @type {Record<string, unknown>} @description checked kind by kind below */ (
    raw.rollouts && typeof raw.rollouts === "object" ? raw.rollouts : {}
  );
  /** @type {Record<string, FixKindRollout>} */
  const rollouts = {};
  for (const [kind, value] of Object.entries(rolloutInput)) {
    if (!FIX_KINDS.includes(kind)) return { error: `Unknown fix kind: ${kind}.` };
    const entry = /** @type {Record<string, unknown>} @description checked field by field below */ (
      value && typeof value === "object" ? value : {}
    );
    const percent = entry.percent === undefined ? 0 : Number(entry.percent);
    if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
      return { error: `The share of sites for ${kind} must be a whole number from 0 to 100.` };
    }
    const sites = [...new Set((Array.isArray(entry.sites) ? entry.sites : []).map(plainHost))];
    const badSite = sites.find((site) => !HOST.test(site));
    if (badSite !== undefined) return { error: `Enter each site for ${kind} as a domain, like example.com.` };
    if (sites.length > MAX_SITES) return { error: `List at most ${MAX_SITES} sites for ${kind}.` };
    rollouts[kind] = { sites, percent };
  }
  return {
    controls: {
      paused: raw.paused === true,
      pausedProviders: [...new Set(pausedProviders)],
      reason: String(raw.reason || "")
        .trim()
        .slice(0, MAX_REASON),
      rollouts
    }
  };
}

/** @param {FixApplyControls} controls @param {string} kind @param {string} siteHost */
export function kindReleasedFor(controls, kind, siteHost) {
  const rollout = controls.rollouts[kind];
  if (!rollout) return true;
  if (rollout.sites.includes(plainHost(siteHost))) return true;
  return rolloutBucket(kind, siteHost) < rollout.percent;
}

/** @param {FixApplyControls} controls @param {{ provider: string, label: string, siteHost: string, keys: unknown[] }} target @returns {FixApplyHold | null} */
export function fixApplyHold(controls, { provider, label, siteHost, keys }) {
  const why = controls.reason ? ` ${controls.reason}` : "";
  if (controls.paused) {
    return {
      code: "FIX_APPLY_PAUSED",
      status: 503,
      error: `Changes to sites are paused for a short while, so nothing was changed.${why} Undo still works.`
    };
  }
  if (controls.pausedProviders.includes(provider)) {
    return {
      code: "FIX_APPLY_PAUSED",
      status: 503,
      error: `Changes through ${label} are paused for a short while, so nothing was changed.${why} Undo still works.`
    };
  }
  const heldKinds = [...new Set(keys.map(fixKind))].filter((kind) => !kindReleasedFor(controls, kind, siteHost));
  if (!heldKinds.length) return null;
  return {
    code: "FIX_KIND_NOT_RELEASED",
    status: 409,
    heldKinds,
    error:
      "Some of these fixes aren't switched on for this site yet, so nothing was changed. Leave them out to apply the rest."
  };
}

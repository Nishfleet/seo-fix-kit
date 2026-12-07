// upstream: https://developers.google.com/my-business/reference/verifications/rest/v1/locations/getVoiceOfMerchantState

export const LISTING_STATES = Object.freeze({
  suspended: "Suspended",
  disabled: "Disabled",
  duplicate: "Duplicate",
  guidelines: "Needs a guidelines fix",
  unverified: "Not verified",
  pending: "Verification pending",
  waiting: "Waiting on Google",
  live: "Live",
  unknown: "Not checked"
});

/** @type {Record<string, string>} */
const LABELS = LISTING_STATES;
/** @param {string | undefined} state */
const stateLabel = (state) => LABELS[state || ""] || LABELS.unknown;

const PROBLEM = new Set(["suspended", "disabled", "duplicate", "guidelines", "unverified", "pending", "waiting"]);
const BLOCKING = new Set(["suspended", "disabled"]);

/** @param {string} state */
export const isListingProblem = (state) => PROBLEM.has(state);
/** @param {string | undefined | null} state */
export const blocksPublishing = (state) => BLOCKING.has(state || "");

/** @typedef {{ name: string, title?: string, state: string, duplicateOf?: string, previous?: string }} ListingStatusRow */

/** @param {any} voice
 * @param {{ duplicateLocation?: string } | null | undefined} [metadata]
 * @returns {{ state: string, duplicateOf: string }}
 */
export function listingStatus(voice, metadata = {}) {
  const duplicate = String(metadata?.duplicateLocation || "");
  const duplicateOf = /^locations\/\d+$/.test(duplicate) ? duplicate : "";
  if (!voice || typeof voice !== "object") {
    return { state: duplicateOf ? "duplicate" : "unknown", duplicateOf };
  }
  const reason = String(voice.complyWithGuidelines?.recommendationReason || "");
  let state;
  if (reason === "BUSINESS_LOCATION_SUSPENDED") state = "suspended";
  else if (reason === "BUSINESS_LOCATION_DISABLED") state = "disabled";
  else if (voice.resolveOwnershipConflict || duplicateOf) state = "duplicate";
  else if (voice.complyWithGuidelines) state = "guidelines";
  else if (voice.hasVoiceOfMerchant === true) state = "live";
  else if (voice.verify?.hasPendingVerification) state = "pending";
  else if (voice.waitForVoiceOfMerchant) state = "waiting";
  else state = "unverified";
  return { state, duplicateOf };
}

/** @type {Record<string, { severity: string, title: (name: string) => string, why: string, fix: string, acceptance: string, source: string, effort: string }>} */
const COPY = {
  suspended: {
    severity: "critical",
    title: (name) => `${name} is suspended on Google`,
    why: "A suspended profile drops out of Maps and local results, so calls, directions and leads from Google stop. Google often doesn't send a notice.",
    fix: "Fix what breaks Google's guidelines (name stuffed with keywords, a virtual office, a wrong category), then file a reinstatement request with photos of your signage and a business document.",
    acceptance: "The profile shows as live again on the next check.",
    source: "https://support.google.com/business/answer/4569145",
    effort: "1 hour"
  },
  disabled: {
    severity: "critical",
    title: (name) => `${name} is disabled on Google`,
    why: "Google disabled this profile for a guidelines problem. It doesn't show to customers until you appeal.",
    fix: "Read the notice in Business Profile, correct the profile, and appeal from the Business Profile appeals tool.",
    acceptance: "The profile shows as live again on the next check.",
    source: "https://support.google.com/business/answer/4569145",
    effort: "1 hour"
  },
  guidelines: {
    severity: "critical",
    title: (name) => `Google wants ${name} brought in line with its guidelines`,
    why: "Google flagged the profile and holds it back until it complies. Edits and posts may not go live meanwhile.",
    fix: "Open Business Profile, follow the steps it shows, and remove anything that breaks the guidelines.",
    acceptance: "The profile shows as live on the next check.",
    source: "https://support.google.com/business/answer/3038177",
    effort: "30 min"
  },
  unverified: {
    severity: "critical",
    title: (name) => `${name} isn't verified on Google`,
    why: "Until a profile is verified, your edits, posts and replies don't go live and the listing can be claimed by someone else.",
    fix: "Verify the profile in Business Profile (video, phone, text or email, whichever Google offers).",
    acceptance: "The profile shows as live on the next check.",
    source: "https://support.google.com/business/answer/7107242",
    effort: "15 min"
  },
  pending: {
    severity: "warning",
    title: (name) => `${name} has a verification waiting to be finished`,
    why: "A verification was started but not completed. Until it is, edits and posts don't go live.",
    fix: "Finish the verification in Business Profile, for example by entering the code Google sent.",
    acceptance: "The profile shows as live on the next check.",
    source: "https://support.google.com/business/answer/7107242",
    effort: "5 min"
  },
  waiting: {
    severity: "warning",
    title: (name) => `Google is still reviewing ${name}`,
    why: "Google is checking the profile before it goes live. Changes made now wait for that review.",
    fix: "Nothing to do but wait. Avoid big edits to the name, address or category until it is live.",
    acceptance: "The profile shows as live on the next check.",
    source: "https://support.google.com/business/answer/7107242",
    effort: "none"
  },
  duplicate: {
    severity: "warning",
    title: (name) => `Google marked ${name} as a duplicate`,
    why: "Google treats this profile as a copy of another one. Duplicates split reviews and rankings, and Google may hide or remove one of them.",
    fix: "If you own both, keep the one with more reviews and ask Google to remove the other. If someone else owns the original, request access to it.",
    acceptance: "Only one profile for this location shows on the next check.",
    source: "https://support.google.com/business/answer/4757712",
    effort: "30 min"
  }
};

/** @param {ListingStatusRow[]} [statuses] */
export function listingStatusFindings(statuses = []) {
  return statuses
    .filter((row) => COPY[row?.state])
    .slice(0, 25)
    .map((row) => {
      const copy = COPY[row.state];
      const name = row.title || "Your Business Profile";
      return {
        type: "issue",
        severity: copy.severity,
        title: copy.title(name),
        why: copy.why,
        evidence: `Google reports this profile as "${stateLabel(row.state)}"${row.duplicateOf ? ` (copy of ${row.duplicateOf})` : ""}.`,
        fix: copy.fix,
        acceptance: copy.acceptance,
        source: copy.source,
        workType: "listing",
        effort: copy.effort
      };
    });
}

/** @param {ListingStatusRow[]} [current]
 * @param {ListingStatusRow[]} [previous]
 * @returns {ListingStatusRow[]}
 */
export function statusChanges(current = [], previous = []) {
  const before = new Map(previous.map((row) => [row.name, row.state]));
  return current
    .filter((row) => row.state !== "unknown")
    .filter((row) => {
      const was = before.get(row.name);
      return was === undefined ? isListingProblem(row.state) : was !== row.state && was !== "unknown";
    })
    .map((row) => ({ ...row, previous: before.get(row.name) || "" }));
}

/** @param {string} site
 * @param {Array<{ name: string, title?: string, state: string, previous?: string }>} changes
 * @returns {{ subject: string, lines: string[] }}
 */
export function statusAlertText(site, changes) {
  const worst = changes.find((row) => blocksPublishing(row.state)) || changes[0];
  const subject =
    changes.length === 1
      ? `${worst.title || site}: Business Profile is now ${stateLabel(worst.state).toLowerCase()}`
      : `${changes.length} Business Profiles for ${site} changed status`;
  const lines = changes
    .slice(0, 10)
    .map(
      (row) =>
        `${row.title || row.name}: ${row.previous ? `${stateLabel(row.previous)} → ` : ""}${stateLabel(row.state)}`
    );
  return { subject, lines };
}

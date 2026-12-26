const OFFER_KEYS = {
  FIX_PACK: "fix_pack",
  MONITORING: "proof_monitoring",
  REPAIR_SPRINT: "repair_sprint",
  SEO_GEO_AGENT: "seo_geo_repair_agent",
  AGENCY_WORKSPACE: "agency_workspace"
};

const BETA_MONITOR_LIMIT = 5;
const PAID_MONITOR_LIMIT = BETA_MONITOR_LIMIT;

const PAID_AGENCY_LIMITS = { clientSites: 25, teamSeats: 10, clientLinksPerReport: 25, reportDomains: 3 };

const FIX_FILE_SUBSCRIPTION_OFFERS = ["proof_monitoring", "agency_workspace"];

/** @type {Record<string, { amountMinor: number, currency: string }>} The monthly prices the live Dodo products charge
 * (docs/launch-plan.md). Pages show them only when Dodo can't be read; checkout always charges Dodo's own price.
 */
const PLAN_LIST_PRICES = {
  [OFFER_KEYS.MONITORING]: { amountMinor: 9900, currency: "USD" },
  [OFFER_KEYS.AGENCY_WORKSPACE]: { amountMinor: 24900, currency: "USD" }
};

/** @param {string} key
 * @returns {string} the monthly list price as the pricing page writes it, such as "$99/mo"
 */
const planListPriceLabel = (key) => {
  const listed = PLAN_LIST_PRICES[key];
  return listed ? `$${(listed.amountMinor / 100).toFixed(2).replace(/\.00$/, "")}/mo` : "";
};

/** @typedef {Object} OfferEntitlementRow
 * @property {string} [offer_key]
 * @property {string} [offerKey]
 * @property {string} [status]
 * @property {string} [source]
 * @property {string} [limits_json]
 * @property {string} [limitsJson]
 * @property {string} [current_period_end]
 * @property {string} [currentPeriodEnd]
 */

/** @typedef {Object} CatalogOffer
 * @property {string} key
 * @property {string} name
 * @property {string} type
 * @property {string} stage
 * @property {string} statusLabel
 * @property {string} priceRange
 * @property {string} checkoutState
 * @property {string} description
 * @property {string} availability
 * @property {string[]} requirements
 * @property {Record<string, number>} limits
 */

export const FIX_PACK_RERUN_SENTENCE =
  "We rerun the report every few days for up to 30 days after payment, until a rerun shows an improvement.";

/** @type {CatalogOffer[]} */
const OFFER_CATALOG = [
  {
    key: OFFER_KEYS.FIX_PACK,
    name: "SEO Fix Pack",
    type: "one_time",
    stage: "live_beta",
    statusLabel: "Live beta",
    priceRange: "Dodo checkout price",
    checkoutState: "report_checkout",
    description: `One guided repair pass on one saved report. ${FIX_PACK_RERUN_SENTENCE}`,
    availability: "Buy it from a saved report that has open problems.",
    requirements: ["Saved report", "Proven findings", "Dodo checkout config", "No ranking promises"],
    limits: { reports: 1, reruns: 1 }
  },
  {
    key: OFFER_KEYS.MONITORING,
    name: "Pro",
    type: "subscription",
    stage: "beta_gated",
    statusLabel: "Config gated",
    priceRange: planListPriceLabel(OFFER_KEYS.MONITORING),
    checkoutState: "account_checkout",
    description:
      "Scheduled reruns on verified sites, with a list of what got fixed, what's still open and what's new, and large crawls of up to 10,000 pages.",
    availability: "For verified sites. Weekly reruns and every report unlocked. Sold only once checkout is turned on.",
    requirements: ["Verified site", "Audit schedules", "Report deltas", "Billing entitlement"],
    limits: { monitoredSites: PAID_MONITOR_LIMIT, cadenceDays: 7 }
  },
  {
    key: OFFER_KEYS.REPAIR_SPRINT,
    name: "Repair Sprint",
    type: "one_time",
    stage: "beta_gated",
    statusLabel: "Config gated",
    priceRange: "$249-$499 one-time target",
    checkoutState: "report_checkout",
    description: "A fixed list of repairs you approve, notes on what changed, and a final rerun.",
    availability:
      "Starts from a report once you approve at least one proposed fix. Sold only once checkout is turned on.",
    requirements: ["Saved report", "Executable proposals", "Owner approval", "Final rerun proof"],
    limits: { proposalQueue: 1, reruns: 1 }
  },
  {
    key: OFFER_KEYS.SEO_GEO_AGENT,
    name: "SEO/GEO Repair Agent",
    type: "subscription",
    stage: "planned",
    statusLabel: "Planned",
    priceRange: "$199-$399/mo target",
    checkoutState: "paused",
    description: "Regular SEO and AI search readiness fix proposals based on fresh audits.",
    availability: "Planned. Not available yet.",
    requirements: ["Verified site", "Recurring monitors", "Keyword or opportunity inputs", "Owner approval"],
    limits: { monitoredSites: 1, monthlyProposalBatches: 1 }
  },
  {
    key: OFFER_KEYS.AGENCY_WORKSPACE,
    name: "Agency Workspace",
    type: "subscription",
    stage: "beta_gated",
    statusLabel: "Config gated",
    priceRange: planListPriceLabel(OFFER_KEYS.AGENCY_WORKSPACE),
    checkoutState: "account_checkout",
    description:
      "Your logo, colours and domain on client reports, client share links and PDFs, the lead-capture audit widget, team seats, fix files for every report, and large crawls of up to 50,000 pages.",
    availability:
      "Sold only once checkout is turned on. Anyone who bought a Fix Pack before 5 December 2026 keeps these features.",
    requirements: ["Branding", "Client share links", "Team members", "Workspace entitlements"],
    limits: { ...PAID_AGENCY_LIMITS }
  }
];

const BETA_AGENCY_LIMITS = { clientLinksPerReport: 10, teamSeats: 10, reportDomains: 1, clientSites: 5 };

/** @param {{ fixPackCheckoutReady?: boolean, monitoringCheckoutReady?: boolean, repairSprintCheckoutReady?: boolean, agencyCheckoutReady?: boolean, entitlements?: OfferEntitlementRow[] }} [options]
 * @returns {(CatalogOffer & { checkoutLive: boolean, checkoutConfigured: boolean, entitlementStatus: string, entitlementSource: string, currentPeriodEnd: string, limits: Record<string, number> })[]}
 */
function offerCatalog({
  fixPackCheckoutReady = false,
  monitoringCheckoutReady = false,
  repairSprintCheckoutReady = false,
  agencyCheckoutReady = false,
  entitlements = []
} = {}) {
  const entitlementMap = new Map((entitlements || []).map((row) => [row.offer_key || row.offerKey, row]));
  return OFFER_CATALOG.map((offer) => {
    const entitlement = entitlementMap.get(offer.key) || null;
    const repairSprintProviderReady = repairSprintCheckoutReady && offer.checkoutState === "report_checkout";
    const liveCheckout =
      offer.key === OFFER_KEYS.FIX_PACK
        ? fixPackCheckoutReady && offer.checkoutState === "report_checkout"
        : offer.key === OFFER_KEYS.MONITORING
          ? monitoringCheckoutReady && offer.checkoutState === "account_checkout"
          : offer.key === OFFER_KEYS.AGENCY_WORKSPACE
            ? agencyCheckoutReady && offer.checkoutState === "account_checkout"
            : false;
    return {
      ...offer,
      statusLabel:
        entitlement?.status === "active" ? "Active entitlement" : liveCheckout ? "Checkout live" : offer.statusLabel,
      checkoutLive: liveCheckout,
      checkoutConfigured: offer.key === OFFER_KEYS.REPAIR_SPRINT ? repairSprintProviderReady : liveCheckout,
      entitlementStatus: entitlement?.status || "inactive",
      entitlementSource: entitlement?.source || "",
      currentPeriodEnd: entitlement?.current_period_end || entitlement?.currentPeriodEnd || "",
      limits: effectiveOfferLimits(offer, parseLimits(entitlement?.limits_json || entitlement?.limitsJson))
    };
  });
}

/** @param {CatalogOffer} offer
 * @param {Record<string, number>} storedLimits
 * @returns {Record<string, number>}
 */
function effectiveOfferLimits(offer, storedLimits) {
  const limits = { ...offer.limits, ...storedLimits };
  if (offer.key !== OFFER_KEYS.MONITORING) return limits;
  return { ...limits, monitoredSites: Math.max(limits.monitoredSites || 0, PAID_MONITOR_LIMIT) };
}

/** @param {OfferEntitlementRow[]} [entitlements]
 * @param {number} [activeCount]
 * @param {{ checkoutLive?: boolean, paidOnly?: boolean, agencyExtraSites?: number }} [options]
 * @returns {{ offerKey: string, status: string, activeCount: number, limit: number, remaining: number, cadenceDays: number, checkoutLive: boolean, currentPeriodEnd: string, message: string }}
 */
function monitoringAccessFromEntitlements(entitlements = [], activeCount = 0, options = {}) {
  const entitlement = (entitlements || []).find(
    (row) => (row.offer_key || row.offerKey) === OFFER_KEYS.MONITORING && row.status === "active"
  );
  const agency = (entitlements || []).find(
    (row) => (row.offer_key || row.offerKey) === OFFER_KEYS.AGENCY_WORKSPACE && row.status === "active"
  );
  const limits = parseLimits(entitlement?.limits_json || entitlement?.limitsJson);
  const freeLimit = options.paidOnly ? 0 : BETA_MONITOR_LIMIT;
  const limit = Math.max(
    freeLimit,
    entitlement ? Math.max(Number(limits.monitoredSites || limits.monitors || 0), PAID_MONITOR_LIMIT) : 0,
    agency ? PAID_AGENCY_LIMITS.clientSites + Math.max(0, Number(options.agencyExtraSites) || 0) : 0
  );
  const checkoutLive = Boolean(options.checkoutLive);
  if (!entitlement && !agency && options.paidOnly) {
    return {
      offerKey: OFFER_KEYS.MONITORING,
      status: "plan_required",
      activeCount: Number(activeCount || 0),
      limit: 0,
      remaining: 0,
      cadenceDays: 7,
      checkoutLive,
      currentPeriodEnd: "",
      message: "Weekly monitoring comes with Pro and Agency Workspace."
    };
  }
  return {
    offerKey: OFFER_KEYS.MONITORING,
    status: entitlement || agency ? "active" : "beta_allowance",
    activeCount: Number(activeCount || 0),
    limit,
    remaining: Math.max(0, limit - Number(activeCount || 0)),
    cadenceDays: Number(limits.cadenceDays || 7),
    checkoutLive,
    currentPeriodEnd:
      entitlement?.current_period_end ||
      entitlement?.currentPeriodEnd ||
      agency?.current_period_end ||
      agency?.currentPeriodEnd ||
      "",
    message:
      entitlement || agency
        ? "Paid monitoring is active for this workspace."
        : checkoutLive
          ? "You can buy monitoring for verified sites. It turns on once payment is confirmed."
          : "Weekly monitoring is included free for verified sites during the beta."
  };
}

/** @param {Array<{ executionMode?: unknown, execution_mode?: unknown, approvalStatus?: unknown, approval_status?: unknown, deliveryStatus?: unknown, delivery_status?: unknown, title?: unknown }>} [proposals]
 * @param {{ status?: unknown } | null} [fixRequest]
 * @param {{ checkoutReady?: boolean }} [options]
 * @returns {{ offerKey: string, status: string, checkoutReady: boolean, checkoutLive: boolean, checkoutPath: string, priceRange: string, executable: number, approved: number, delivered: number, hasPaidRequest: boolean, message: string }}
 */
function repairSprintEligibilityFromProposals(proposals = [], fixRequest = null, options = {}) {
  const executable = (proposals || []).filter(
    (proposal) => (proposal.executionMode || proposal.execution_mode) !== "unsupported"
  );
  const approved = executable.filter(
    (proposal) => (proposal.approvalStatus || proposal.approval_status) === "approved"
  );
  const delivered = executable.filter(
    (proposal) => (proposal.deliveryStatus || proposal.delivery_status) === "delivered"
  );
  const paidStatus = String(fixRequest?.status || "");
  const hasPaidRequest = ["paid", "in_progress", "delivered"].includes(paidStatus);
  const checkoutReady = Boolean(options.checkoutReady);
  const status = !executable.length
    ? "unsupported"
    : approved.length
      ? hasPaidRequest
        ? "active"
        : "approval_ready"
      : "needs_owner_approval";
  return {
    offerKey: OFFER_KEYS.REPAIR_SPRINT,
    status,
    checkoutReady,
    checkoutLive: status === "approval_ready" && checkoutReady,
    checkoutPath: "/api/beta/repair-sprint-checkout",
    priceRange: "$249-$499 one-time target",
    executable: executable.length,
    approved: approved.length,
    delivered: delivered.length,
    hasPaidRequest,
    message:
      status === "unsupported"
        ? "This report has no fixes we can carry out as a Repair Sprint."
        : status === "needs_owner_approval"
          ? "Approve at least one proposed fix to start a Repair Sprint."
          : hasPaidRequest
            ? "This report has a paid Fix Pack, so the approved fixes go through it."
            : checkoutReady
              ? "You can buy a Repair Sprint for the fixes you approved."
              : "Your fixes are approved. Repair Sprint isn't on sale yet."
  };
}

/** @param {OfferEntitlementRow[]} [entitlements]
 * @param {Record<string, unknown>} [usage]
 * @param {{ checkoutLive?: boolean, reportDomains?: boolean, addonLimits?: Record<string, number> }} [options]
 * @returns {{ offerKey: string, status: string, checkoutLive: boolean, limits: Record<string, number>, usage: { clientLinks: number, teamSeats: number, reportDomains: number, clientSites: number }, message: string }}
 */
function agencyWorkspaceAccessFromEntitlements(entitlements = [], usage = {}, options = {}) {
  const entitlement = (entitlements || []).find(
    (row) => (row.offer_key || row.offerKey) === OFFER_KEYS.AGENCY_WORKSPACE && row.status === "active"
  );
  /** @type {Record<string, number>} */
  const limits = entitlement
    ? { ...PAID_AGENCY_LIMITS, ...parseLimits(entitlement.limits_json || entitlement.limitsJson) }
    : { ...BETA_AGENCY_LIMITS };
  if (entitlement) {
    for (const [key, floor] of Object.entries(PAID_AGENCY_LIMITS)) limits[key] = Math.max(limits[key], floor);
    for (const [key, extra] of Object.entries(options.addonLimits || {})) {
      if (key in limits && Number(extra) > 0) limits[key] += Number(extra);
    }
  }
  return {
    offerKey: OFFER_KEYS.AGENCY_WORKSPACE,
    status: entitlement ? "active" : "beta_allowance",
    checkoutLive: !entitlement && Boolean(options.checkoutLive),
    limits,
    usage: {
      clientLinks: Number(usage.clientLinks || 0),
      teamSeats: Number(usage.teamSeats || 0),
      reportDomains: Number(usage.reportDomains || 0),
      clientSites: Number(usage.clientSites || 0)
    },
    message: entitlement
      ? "Agency Workspace is active for this workspace."
      : options.checkoutLive
        ? options.reportDomains
          ? "Branded client reports, your own report domain and the audit widget come with Agency Workspace."
          : "Branded client reports and the audit widget come with Agency Workspace."
        : "Branded client reports and the audit widget come with Agency Workspace, which isn't on sale yet."
  };
}

/** @param {OfferEntitlementRow[]} [entitlements]
 * @returns {boolean}
 */
const hasFixFileSubscription = (entitlements = []) =>
  (entitlements || []).some(
    (row) => FIX_FILE_SUBSCRIPTION_OFFERS.includes(String(row.offer_key || row.offerKey)) && row.status === "active"
  );

/** @param {{ checkoutLive?: boolean, entitlementStatus?: string }[]} [offers]
 * @returns {{ checkoutLive?: boolean, entitlementStatus?: string }[]}
 */
const sellableOffers = (offers = []) =>
  offers.filter((offer) => offer.checkoutLive || offer.entitlementStatus === "active");

/** @param {unknown} value
 * @returns {Record<string, number>}
 */
function parseLimits(value) {
  const parsed = typeof value === "string" ? parseJson(value) : value;
  if (!parsed || typeof parsed !== "object") return {};
  return Object.fromEntries(Object.entries(parsed).filter((entry) => typeof entry[1] === "number"));
}

/** @param {string} text
 * @returns {unknown}
 */
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export {
  OFFER_KEYS,
  OFFER_CATALOG,
  BETA_AGENCY_LIMITS,
  BETA_MONITOR_LIMIT,
  FIX_FILE_SUBSCRIPTION_OFFERS,
  PAID_AGENCY_LIMITS,
  PAID_MONITOR_LIMIT,
  PLAN_LIST_PRICES,
  agencyWorkspaceAccessFromEntitlements,
  hasFixFileSubscription,
  offerCatalog,
  monitoringAccessFromEntitlements,
  planListPriceLabel,
  repairSprintEligibilityFromProposals,
  sellableOffers
};

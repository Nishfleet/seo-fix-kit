/** @description The backlink and local-listing audits auditUrl runs once the base report exists. Both may fetch from the network, so they take the fetcher and the private-address guard by name. */
import { buildBacklinkAudit } from "../backlink-audit.js";
import { localSeoFromListing, pickListing } from "../google-listing-rules.js";
import { buildLocalSeoAudit } from "../local-seo-audit.js";

/** @typedef {{ backlinks?: unknown, backlinkRows?: unknown, allowPrivateBacklinks?: boolean, backlinkSource?: string, keywordRows?: ({ keyword?: string, query?: string } | null)[], keywordRankRows?: ({ keyword?: string, query?: string } | null)[], searchPerformance?: { trafficAlert?: { googleUpdates?: ({ kind?: string, name?: string } | null)[] } }, localSeo?: Record<string, unknown>, localSeoInput?: Record<string, unknown>, allowPrivateLocalSeo?: boolean, googleListings?: import("./types").GoogleListings | null }} LinkLocalOptions the audit options these two audits read */

/** @description Runs the backlink audit and the local SEO audit side by side and returns both results.
 * @param {{ allowLocalAudits: boolean, fetchImpl?: import("./types").AuditFetcher, options: LinkLocalOptions, privateDnsGuard?: import("./types").PrivateDnsGuard | null, report: { url?: string, origin?: string, pages?: import("./types").AuditPage[] }, startUrl: string }} context */
export function runLinkAndLocalAudits({ allowLocalAudits, fetchImpl, options, privateDnsGuard, report, startUrl }) {
  return Promise.all([
    buildBacklinkAudit(report, options.backlinks || options.backlinkRows || [], {
      allowPrivate: allowLocalAudits && options.allowPrivateBacklinks === true,
      source: options.backlinkSource,
      keywords: (options.keywordRows || options.keywordRankRows || []).map((row) => row?.keyword || row?.query || ""),
      spamUpdate: (options.searchPerformance?.trafficAlert?.googleUpdates || []).find(
        (entry) => entry?.kind === "spam"
      ),
      fetcher: fetchImpl,
      privateAddressResolver: privateDnsGuard
    }),
    buildLocalSeoAudit(report, listedLocalSeo(options, startUrl), {
      allowPrivate: allowLocalAudits && options.allowPrivateLocalSeo === true,
      fetcher: fetchImpl,
      privateAddressResolver: privateDnsGuard
    })
  ]);
}

/** @param {LinkLocalOptions} options
 * @param {string} startUrl */
function listedLocalSeo(options, startUrl) {
  const input = options.localSeo || options.localSeoInput || {};
  const business = options.googleListings?.business;
  if (!business?.checked) return input;
  return localSeoFromListing(pickListing(business.locations || [], new URL(startUrl).hostname).listing, input);
}

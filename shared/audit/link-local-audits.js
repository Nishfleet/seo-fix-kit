/** @description The backlink and local-listing audits auditUrl runs once the base report exists. Both may fetch from the network, so they take the fetcher and the private-address guard by name. */
import { buildBacklinkAudit } from "../backlink-audit.js";
import { localSeoFromListing, pickListing } from "../google-listing-rules.js";
import { buildLocalSeoAudit } from "../local-seo-audit.js";

/** @description Runs the backlink audit and the local SEO audit side by side and returns both results. */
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

function listedLocalSeo(options, startUrl) {
  const input = options.localSeo || options.localSeoInput || {};
  const business = options.googleListings?.business;
  if (!business?.checked) return input;
  return localSeoFromListing(pickListing(business.locations || [], new URL(startUrl).hostname).listing, input);
}

/** @description Gathering what an audit run needs from connected sources (search data, ads, backlinks, keywords, local data) and turning it into engine options. */
import { siteMarket } from "../../lib/site-market.js";
import { siteProfileFor } from "../site-profile.js";
import { previousPagesForAudit, storePriceHistoryForAudit } from "../../lib/verticals.js";
import { parseJson, safeHostname } from "../../lib/text.js";
import { bingBacklinksForAudit, bingOrganicForAudit } from "../../lib/bing-webmaster.js";
import { googleListingsForAudit, searchDataForAudit } from "../../lib/google.js";
import { googleAdsAccountForAudit } from "../../lib/google-ads.js";
import { microsoftAdsAccountForAudit } from "../../lib/microsoft-ads.js";
import { openaiAdsAccountForAudit } from "../../lib/openai-ads.js";
import { keywordIdeasForAudit, keywordVolumesForAudit } from "../../lib/keyword-volumes.js";
import { poolSearchTerms } from "../../lib/keyword-library.js";
import { linkProfile } from "../../lib/link-graph.js";
import { addPaidBacklinks } from "../../lib/backlinks.js";
import { webRiskForAudit } from "../../lib/web-risk.js";
import { competitorCitationsForAudit, localCitationsForAudit } from "../../lib/local-citations.js";
import { cruxHistoryForAudit } from "../../lib/crux-history.js";
import { importHistoryForAudit } from "../../lib/import-history.js";
import { localDepthForAudit } from "../../lib/local-depth.js";
import { addRivalAuthority, localRankGridForAudit } from "../../lib/local-rank-grid.js";
import { rankTrackingForAudit } from "../../lib/rank-tracking.js";

/** @typedef {{ id: string, owner_email: string, target_url: string, target_host: string, access_mode?: string, local_seo_input_json: string }} InputsJobRow The audit_jobs columns the inputs are gathered for */

/** @param {Env} env
 * @param {InputsJobRow} row
 * @param {{ competitorUrls: string[], importedBacklinkRows: unknown[], importedKeywordRows: import("../../../shared/keyword-rank-audit.js").KeywordRow[] }} imported */
export async function gatherAuditInputs(env, row, { competitorUrls, importedBacklinkRows, importedKeywordRows }) {
  const [searchData, bingBacklinks, bingOrganic, links, webRisk, googleListings] = await Promise.all([
    searchDataForAudit(env, row),
    importedBacklinkRows.length ? null : bingBacklinksForAudit(env, row),
    bingOrganicForAudit(env, row).catch(() => null),
    linkProfile(env, row.target_url, competitorUrls),
    webRiskForAudit(env, row),
    googleListingsForAudit(env, row).catch(() => null)
  ]);
  const [previous, siteProfile, storePriceHistory] = await Promise.all([
    previousPagesForAudit(env, row).catch(() => ({ verticalPages: [], cacheStates: [] })),
    siteProfileFor(env, row.owner_email, row.target_url),
    storePriceHistoryForAudit(env, row).catch(() => [])
  ]);
  await addPaidBacklinks(env, row, competitorUrls, links, { bingRows: bingBacklinks?.rows || [] });
  const host = safeHostname(row.target_url).replace(/^www\./, "");
  await poolSearchTerms(env, {
    ownerEmail: row.owner_email,
    host,
    market: host ? await siteMarket(env, row.owner_email, host) : "",
    rows: /** @type {Parameters<typeof poolSearchTerms>[1]["rows"]} Search Console rows carry no volumes */ (
      /** @type {unknown} */ (searchData.keywordRows)
    )
  }).catch((error) => console.error("Search term pooling failed", error));
  const keywordInput = { keywordRows: importedKeywordRows, searchConsoleRows: searchData.keywordRows };
  const localSeo = parseJson(row.local_seo_input_json, { enabled: false });
  const adsKeywordRows = importedKeywordRows.length ? importedKeywordRows : searchData.keywordRows;
  const [
    keywordVolumes,
    keywordIdeas,
    rankTracking,
    localRankGrid,
    localCitations,
    adsAccount,
    microsoftAdsAccount,
    openaiAdsAccount,
    cruxHistory,
    importHistory
  ] = await Promise.all([
    keywordVolumesForAudit(env, row, keywordInput),
    keywordIdeasForAudit(env, row, keywordInput),
    rankTrackingForAudit(env, row, { ...keywordInput, competitorUrls }),
    localRankGridForAudit(
      env,
      row,
      /** @type {Parameters<typeof localRankGridForAudit>[2]} */ (
        /** @type {unknown} */ ({ ...keywordInput, localSeo })
      )
    ),
    localCitationsForAudit(env, row, { localSeo }),
    googleAdsAccountForAudit(env, row, { keywordRows: adsKeywordRows }).catch(() => null),
    microsoftAdsAccountForAudit(env, row, { keywordRows: adsKeywordRows }).catch(() => null),
    openaiAdsAccountForAudit(env, row).catch(() => null),
    cruxHistoryForAudit(env, row, {
      competitorUrls: /** @type {never[]} inferred from its empty default */ (competitorUrls)
    }).catch(() => null),
    importHistoryForAudit(env, row, {
      backlinks: importedBacklinkRows.length > 0,
      keywords: importedKeywordRows.length > 0
    })
  ]);
  const citationGap = await competitorCitationsForAudit(env, row, { localSeo, localRankGrid, localCitations }).catch(
    () => null
  );
  if (citationGap) {
    /** @type {NonNullable<typeof localCitations> & { gap?: unknown }} citationGap is only set when localCitations is ready */ (
      localCitations
    ).gap = citationGap.status === "ready" ? citationGap : null;
    const found = /** @type {NonNullable<typeof localCitations>} same object as above */ (localCitations);
    found.warnings = [...(found.warnings || []), ...(citationGap.warnings || [])];
  }
  const localDepth = await localDepthForAudit(
    env,
    row,
    /** @type {Parameters<typeof localDepthForAudit>[2]} */ (
      /** @type {unknown} */ ({ localSeo, localRankGrid, googleListings })
    )
  ).catch(() => null);
  if (localRankGrid?.status === "ready") await addRivalAuthority(env, localRankGrid).catch(() => {});
  return {
    searchData,
    bingBacklinks,
    bingOrganic: bingOrganic?.bingOrganic || null,
    links,
    localDepth,
    keywordVolumes,
    keywordIdeas,
    rankTracking,
    localRankGrid,
    localCitations,
    adsAccount,
    microsoftAdsAccount,
    openaiAdsAccount,
    cruxHistory,
    importHistory,
    webRisk,
    googleListings,
    previousVerticalPages: previous.verticalPages,
    previousCacheStates: previous.cacheStates,
    siteProfile,
    storePriceHistory
  };
}

/** @param {Awaited<ReturnType<typeof gatherAuditInputs>>} inputs
 * @param {InputsJobRow} row
 * @param {{ importedBacklinkRows: unknown[], importedKeywordRows: unknown[] }} imported */
export function auditOptionsFromInputs(inputs, row, { importedBacklinkRows, importedKeywordRows }) {
  const { searchData, bingBacklinks, links, keywordVolumes, keywordIdeas, rankTracking, localRankGrid } = inputs;
  return {
    linkProfile: links,
    webRisk: inputs.webRisk || null,
    rankTracking,
    localRankGrid,
    localCitations: inputs.localCitations,
    backlinkRows: importedBacklinkRows.length ? importedBacklinkRows : bingBacklinks?.rows || [],
    backlinkSource: importedBacklinkRows.length || !bingBacklinks?.rows.length ? "self-serve-import" : "bing-webmaster",
    localSeo: parseJson(row.local_seo_input_json, { enabled: false }),
    googleListings: inputs.googleListings,
    localDepth: inputs.localDepth || null,
    keywordRows: importedKeywordRows.length ? importedKeywordRows : searchData.keywordRows,
    searchPerformance: searchData.searchPerformance,
    bingOrganic: inputs.bingOrganic || null,
    searchOpportunities: searchData.searchOpportunities,
    searchConsolePageKeys: searchData.searchConsolePageKeys,
    searchQualityPages: searchData.searchQualityPages || null,
    consentGapData: searchData.consentGapData || null,
    keywordVolumes,
    keywordIdeas,
    adsAccount: inputs.adsAccount || null,
    microsoftAdsAccount: inputs.microsoftAdsAccount || null,
    openaiAdsAccount: inputs.openaiAdsAccount || null,
    cruxHistory: inputs.cruxHistory || null,
    importHistory: inputs.importHistory || null,
    discoverNews: /** @type {{ discoverNews?: unknown }} */ (searchData).discoverNews || null,
    visualSearch: /** @type {{ visualSearch?: unknown }} */ (searchData).visualSearch || null,
    previousVerticalPages: inputs.previousVerticalPages || [],
    previousCacheStates: inputs.previousCacheStates || [],
    siteProfile: inputs.siteProfile || null,
    storePriceHistory: inputs.storePriceHistory || []
  };
}

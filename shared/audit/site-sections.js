/** @description Report sections auditUrl builds from the site probes and competitors: image metadata, AI crawler reach, YouTube embeds, brand authority, the competitor benchmark and the competitor playbook. Each takes what it reads by name. */
import { buildCompetitorBenchmark } from "../competitor-benchmark.js";
import { buildCompetitorPlaybook } from "../competitor-playbook.js";
import { authorImageTargets } from "../quality-audit.js";
import { imageProbeTargets } from "../vertical-rules.js";
import { lookupBrandAuthority, siteKind } from "../brand-authority.js";
import { logoProbeTargets } from "../site-name-rules.js";

/** @description Probes image metadata, folds AI crawler reach and YouTube embeds into the report, looks up brand authority, and returns the image probes the sections after it use. */
export async function addSiteProbeSections(
  report,
  { allowLocalAudits, fetchImpl, homeFirst, pages, probeImageMetadata, siteProbes, skipSiteProbes, youtubeApiKey }
) {
  const imageProbes = skipSiteProbes
    ? []
    : await probeImageMetadata([
        ...imageProbeTargets(pages),
        ...authorImageTargets(pages),
        ...logoProbeTargets(homeFirst)
      ]);
  if (report.crawlerAccess && siteProbes.aiReach) {
    Object.assign(report.crawlerAccess, siteProbes.aiReach);
    delete report.crawlerAccess.aiHeads;
  }
  if (siteProbes.youtubeEmbeds) report.youtubeEmbeds = siteProbes.youtubeEmbeds;
  const authority = skipSiteProbes
    ? null
    : await lookupBrandAuthority(fetchImpl, {
        wikidata: siteProbes.wikidata,
        profiles: pages[0]?.orgSameAs?.profiles || [],
        kind: siteKind({
          schemaTypes: pages[0]?.rendered?.schemaTypes || pages[0]?.static?.schemaTypes || [],
          local: Boolean(pages[0]?.localSchema),
          text: [
            pages[0]?.rendered?.title,
            pages[0]?.rendered?.description,
            pages[0]?.static?.title,
            pages[0]?.static?.description
          ]
        }),
        youtubeApiKey: allowLocalAudits ? "" : youtubeApiKey
      }).catch(() => null);
  if (authority) report.brandAuthority = authority;
  return { imageProbes };
}

/** @description Waits for the competitor audits and the browser release, then adds the competitor benchmark, its warnings and the competitor playbook. */
export async function addCompetitorSections(
  report,
  { browserReleased, competitorSitemapsPending, competitorsPending, inventoryUrls, pages, startUrl, startedAt }
) {
  const competitorReports = await competitorsPending;
  await browserReleased;
  if (competitorReports.reports.length) {
    report.competitorBenchmark = buildCompetitorBenchmark(report, competitorReports.reports);
  }
  if (competitorReports.warnings.length) {
    report.warnings.push(...competitorReports.warnings);
  }
  const competitorSitemaps = (await competitorSitemapsPending.catch(() => [])).filter(Boolean);
  if (competitorSitemaps.length) {
    const playbook = buildCompetitorPlaybook({
      targetUrl: startUrl,
      ownUrls: inventoryUrls.map((item) => item.url),
      ownPages: pages.map((page) => ({ url: page.url, title: page.title })),
      competitors: competitorSitemaps,
      now: startedAt
    });
    if (playbook.status === "ready") report.competitorPlaybook = playbook;
  }
}

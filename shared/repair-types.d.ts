/** @description Shapes the repair documents (implementation pack, proof receipt, remediation brief, repair proposals,
 * developer API serializers) and the white-label client report read: a saved audit report as it comes back from
 * storage, and repair queue items and agent actions in either their row (snake_case) or API (camelCase) shape. */
import type { AuditReport } from "./audit/report-types";
import type { AuditFinding, RepairPlanItem } from "./audit/types";

/** @description The report delta a saved report carries once it has been compared with the one before it. */
export type ReportDelta = ReturnType<typeof import("./report-delta.js").buildReportDelta>;

/** @description The report delta as a saved or API copy of a report may carry it: the readers also accept a
 * snake_case list of fixed issues, and the previous report under its older previousReport name. */
export type StoredReportDelta = ReportDelta & {
  fixed_issues?: unknown;
  previousReport?: { reportPath?: string } | null;
};

/** @description A finding as a saved report holds it: the engine's finding, plus the fields older reports and
 * imported sections add. */
export type StoredFinding = Partial<AuditFinding> & {
  id?: string;
  title?: string;
  severity?: string;
  pageUrl?: string | null;
  page_url?: string;
  pageLabel?: string | null;
  page_label?: string;
  evidence?: string;
  proof?: string;
  why?: string;
  fix?: string;
  snippet?: string;
  source?: string;
  confidence?: string;
  acceptance?: string;
  acceptanceCheck?: string;
  acceptance_check?: string;
  priority?: number | string;
  issueId?: string;
  issue_id?: string;
  name?: string;
  url?: string;
  page?: string;
  recommendation?: string;
  body?: string;
  estimatedEffort?: string;
  estimated_effort?: string;
  workType?: string;
  work_type?: string;
  pages?: (string | { url?: string } | null)[];
  affectedPages?: (string | { url?: string } | null)[];
  urls?: (string | { url?: string } | null)[];
};

/** @description A repair plan item as a saved report holds it. */
export type StoredRepairPlanItem = Partial<RepairPlanItem> &
  StoredFinding & {
    findingId?: string;
    detail?: string;
  };

/** @description A saved audit report as storage, the report routes and the share pages hand it over. Every
 * section is optional: a report saved by an older engine, or one that never reached a stage, lacks it. Some
 * sections also arrive under their snake_case names from older saves. */
export type StoredReport = Omit<
  Partial<AuditReport>,
  "findings" | "repairPlan" | "summary" | "rankTracking" | "bingOrganic" | "cruxHistory"
> & {
  id?: string;
  reportId?: string;
  report_id?: string;
  reportUrl?: string;
  report_url?: string;
  reportPath?: string;
  createdAt?: string;
  created_at?: string;
  scanned_at?: string;
  updatedAt?: string;
  updated_at?: string;
  findings?: StoredFinding[];
  repairPlan?: StoredRepairPlanItem[];
  summary?: Partial<NonNullable<AuditReport["summary"]>> | null;
  reportDelta?: StoredReportDelta;
  report_delta?: StoredReportDelta;
  rankTracking?: StoredRankTracking;
  rank_tracking?: StoredRankTracking;
  bingOrganic?: BingOrganicSection;
  bing_organic?: BingOrganicSection;
  cruxHistory?: import("./crux-history.js").CruxHistoryReport & { checkedAt?: string; updatedThrough?: string };
  resourceWaterfall?: import("./resource-waterfall.js").ResourceWaterfall | null;
  auditTemplate?: { label?: string } | null;
  rendered_crawl_scale?: AuditReport["renderedCrawlScale"] | null;
  crawl_intelligence?: AuditReport["crawlIntelligence"] | null;
  keyword_rank_audit?: AuditReport["keywordRankAudit"] | null;
  platform_seo_audit?: AuditReport["platformSeoAudit"] | null;
  ai_answer_readiness?: AuditReport["aiAnswerReadiness"] | null;
  growth_opportunities?: AuditReport["growthOpportunities"] | null;
};

/** @description The rank checks a saved report carries: the supplied rank tracking, with the other engines' and
 * places' rankings and the summary counts the rank check adds. */
export type StoredRankTracking = Omit<import("./audit/report-types").SuppliedRankTracking, "keywords"> & {
  keywords?: StoredRankKeyword[] | null;
  checkedAt?: string;
  summary?: { tracked?: number; top3?: number; top10?: number };
  engines?: { label?: string; rows?: { keyword?: string; position?: unknown }[] }[];
};

/** @description One tracked keyword in a saved report's rank checks, with its Google position, the one before and its tags. */
export type StoredRankKeyword = NonNullable<import("./audit/report-types").SuppliedRankTracking["keywords"]>[number] & {
  position?: number | null;
  previousPosition?: number | null;
  tags?: string[];
  history?: unknown[];
};

/** @description The Bing Webmaster Tools data a saved report carries (buildBingOrganic). */
export interface BingOrganicSection {
  status?: string;
  source?: string;
  siteUrl?: string;
  windowDays?: number;
  range?: { startDate?: string; endDate?: string } | null;
  totals?: { clicks?: number; impressions?: number; ctr?: number; position?: number | null };
  queries?: { query: string; clicks?: number; impressions?: number; position?: number | null }[];
  issues?: { total?: number; byType: { label: string; count: number }[] } | null;
}

/** @description A report section as a renderer takes it: the section, nothing, or an empty object standing in for it. */
export type MaybeSection<T> = T | Record<string, never> | null | undefined;

/** @description A repair agent action as the repair documents read it: the repair_agent_actions row, the API shape
 * agentActionResponse builds, or a mix of both. */
export type RepairActionInput = import("./repair-queue.js").RepairActionRow &
  Partial<ReturnType<typeof import("./repair-queue.js").agentActionResponse>> & {
    actionId?: string;
    issue_title?: string;
    severity?: string;
  };

/** @description A repair queue item as the repair documents read it: the API shape the queue builds, or a
 * repair_queue_items row. */
export type RepairItemInput = Partial<import("./repair-queue.js").RepairQueueItem> &
  import("./repair-queue.js").RepairQueueRow & {
    queue_status?: string;
    evidence?: string;
  };

/** @description What a repair document builder returns: the markdown document, or why it cannot be built. */
export type RepairDocumentError = { ok: false; status: number; error: string };

/** @description The published client summary the white-label report shows above the problems. */
export interface ClientSummary {
  headline?: string;
  note?: string;
  wins?: string[];
  problems?: string[];
  nextSteps?: string[];
  labels?: { eyebrow?: string; wins?: string; problems?: string; nextSteps?: string };
}

/** @description How many of the recommended fixes shipped across a site's saved audits (implementationRate). */
export interface ImplementationRate {
  audits?: number;
  rate?: number | null;
  shipped?: number;
  recommended?: number;
  from?: string;
  to?: string;
}

/** @description Where the site's score sits among similar audited sites. */
export type PeerBenchmark = NonNullable<ReturnType<typeof import("./peer-benchmark.js").peerBenchmark>>;

/** @description One answer engine's totals for the AI traffic section, from Search Console or Bing. */
export interface AiAnswerTotals {
  from: string;
  to: string;
  impressions: number;
  clicks: number;
  citations: number;
  estimated?: boolean;
}

/** @description The AI traffic a report shows: visits from AI assistants, AI crawler hits and AI answer totals. */
export interface AiTraffic {
  referrals?: {
    sessions: number;
    keyEvents: number;
    engines: { engine: string; sessions: number; keyEvents: number }[];
    range?: { startDate?: string; endDate?: string } | null;
  } | null;
  crawlers?: {
    windowDays: number;
    engines: { engine: string; crawls: number; visits: number; ratio?: number | null }[];
  } | null;
  answers?: { google?: AiAnswerTotals; bing?: AiAnswerTotals } | null;
}

/** @description A rate's likely range for the number of answers read. */
export type RateRange = { low: number; high: number } | null;

/** @description The AI visibility a client report shows: how often AI answers name and cite the brand (clientAiVisibility). */
export interface ClientAiVisibility {
  host?: string;
  brand: string;
  at?: string;
  answers: number;
  mentionRate: number;
  citationRate: number;
  share: number;
  ranges?: { mentionRate?: RateRange; citationRate?: RateRange; share?: RateRange } | null;
  change?: { mentionRate: number; citationRate: number; share: number } | null;
  withinNoise?: { mentionRate?: boolean; citationRate?: boolean; share?: boolean } | null;
  engines: {
    key?: string;
    label: string;
    mentionRate: number;
    citationRate: number;
    mentionRange?: RateRange;
    citationRange?: RateRange;
  }[];
  rivals: { name: string; share: number }[];
  segments: {
    key: string;
    label: string;
    prompts: number;
    mentionRate: number | null;
    citationRate: number | null;
    share: number | null;
  }[];
  lostCitations?: number;
  sentiment?: {
    answers: number;
    positiveRate: number;
    negativeRate: number;
    engines: { label: string; positiveRate: number; negativeRate: number; answers: number }[];
  } | null;
  drivers: {
    label: string;
    negativeRate: number;
    negative: number;
    mentions: number;
    rival: string | null;
    rivalNegativeRate: number | null;
    example: string;
  }[];
  nextSteps: { title: string; detail?: string }[];
  trend: { mentionRate: number; citationRate: number }[];
}

/** @description The client and locale a share link carries into the white-label report. */
export interface ReportShare {
  id?: string;
  clientName?: string;
  client_name?: string;
  passwordHint?: string;
  locale?: ReportLocale | null;
}

/** @description The language, locale and time zone a client report renders in. */
export interface ReportLocale {
  language?: string;
  locale?: string;
  timeZone?: string;
}

/** @description Report branding as an agency saved it, in its form (camelCase) or row (snake_case) shape. */
export interface BrandingInput {
  agencyName?: string | null;
  agency_name?: string | null;
  logoUrl?: string | null;
  logo_url?: string | null;
  brandColor?: string | null;
  brand_color?: string | null;
  accentColor?: string | null;
  accent_color?: string | null;
  customDomain?: string | null;
  custom_domain?: string | null;
  footerText?: string | null;
  footer_text?: string | null;
}

/** @description Shapes of the page records the audit engine builds while it crawls. Every field is optional, because each stage fills in its own part and rules must cope with pages that stopped early. Add a field here when a typed module starts reading it. */

import type { siteSignalFacts } from "../site-signal-rules.js";
import type { technicalFacts } from "../technical-rules.js";

export type SiteSignals = ReturnType<typeof siteSignalFacts>;

export interface HreflangTag {
  href?: string;
  hreflang?: string;
}

/** @description A script or stylesheet as a page lists it: an element record, or a bare address. */
export type PageAsset = string | { src?: string; href?: string };

export interface PageView {
  canonical?: string;
  generator?: string;
  scripts?: PageAsset[];
  stylesheets?: PageAsset[];
  openGraph?: { url?: string; title?: string; siteName?: string; description?: string };
  title?: string;
  description?: string;
  leadText?: string;
  bodySample?: string;
  h1s?: string[];
  wordCount?: number;
  bodyText?: string;
  lang?: string;
  hreflangs?: HreflangTag[];
}

/** @description Page facts the snippet builders read, plus the address and site name a caller may add. */
export interface SnippetFacts extends PageView {
  url?: string;
  siteName?: string;
}

export type TechnicalFacts = Partial<ReturnType<typeof technicalFacts>>;

export interface StaticPageFacts extends PageView {
  schemaTypes?: string[];
  internalLinks?: { href: string }[];
  hygiene?: { technical?: TechnicalFacts };
}

export interface PageOverlay {
  text: string;
  label: string;
  cover: number;
}

export interface RenderedPageFacts extends PageView {
  finalUrl?: string;
  status?: number;
  loadDurationMs?: number;
  loadSettled?: boolean;
  schemaTypes?: string[];
  internalLinks?: { href: string }[];
  images?: { src?: string }[];
  videoEmbeds?: string[];
  domHygiene?: { overlays?: PageOverlay[] };
}

export interface WaterfallSummary {
  totalTransferBytes: number;
  scriptBytes: number;
  imageBytes: number;
}

/** @description One checked link, image, script or other resource. */
export interface ResourceCheck {
  url: string;
  key?: string;
  kind?: string;
  ok?: boolean;
  status?: number;
  error?: unknown;
  redirected?: boolean;
  finalUrl?: string;
  contentLength?: number;
}

/** @description One PageSpeed Insights opportunity as parsePageSpeedResult keeps it. */
export interface PageSpeedOpportunity {
  title: string;
  score: number | null;
  savingsMs?: number;
  savingsBytes?: number;
  displayValue?: string;
}

/** @description A fetched file such as a sitemap, as the engine's fetcher returns it. */
export interface FetchedText {
  ok?: boolean;
  status?: number;
  body?: string;
  contentType?: string;
}

export interface AuditPage {
  url?: string;
  clientRedirect?: unknown;
  finalUrl?: string;
  isHtml?: boolean;
  status?: number;
  renderMode?: string;
  rawUnavailable?: boolean;
  transferSize?: number;
  headers?: Record<string, string>;
  indexability?: { indexable?: boolean; reasons: { label: string }[] };
  linkChecks?: ResourceCheck[];
  imageChecks?: ResourceCheck[];
  responseTimeMs?: number;
  linkScore?: number;
  inlinks?: number;
  contentInlinks?: number;
  static?: StaticPageFacts;
  rendered?: RenderedPageFacts;
  resourceWaterfall?: {
    summary?: WaterfallSummary;
    resources?: { url?: string }[];
    renderBlockingCandidates?: { url?: string }[];
  };
}

/** @description Why a finding is out of the site owner's hands on a hosted platform. */
export interface PlatformLimit {
  platform: string;
  reason: string;
}

/** @description A hosted site builder the audit recognised from page signals. */
export interface HostedPlatform {
  id: string;
  name: string;
}

/** @description One audit finding. Rules add their own extra fields, so the known ones are listed and the rest are open. */
export interface AuditFinding {
  id?: string;
  type?: string;
  title?: string;
  severity?: string;
  pageUrl?: string;
  confidence?: string;
  fix?: string;
  platformLimit?: PlatformLimit | null;
  [field: string]: unknown;
}

/** @description One step of the repair plan, in priority order. */
export interface RepairPlanItem {
  title?: string;
  pageUrl?: string | null;
  priority?: number;
  platformLimit?: PlatformLimit | null;
  [field: string]: unknown;
}

/** @description A page the crawl finished: fetched raw and rendered, with its links and images checked. */
export type CrawledPage = AuditPage &
  Required<Pick<AuditPage, "url" | "static" | "rendered" | "linkChecks" | "imageChecks">>;

/** @description Shapes of the page records the audit engine builds while it crawls. Every field is optional, because each stage fills in its own part and rules must cope with pages that stopped early. Add a field here when a typed module starts reading it. */

import type { siteSignalFacts } from "../site-signal-rules.js";

export type SiteSignals = ReturnType<typeof siteSignalFacts>;

export interface HreflangTag {
  href?: string;
  hreflang?: string;
}

export interface PageView {
  canonical?: string;
  openGraph?: { url?: string };
  title?: string;
  h1s?: string[];
  wordCount?: number;
  bodyText?: string;
  lang?: string;
  hreflangs?: HreflangTag[];
}

export interface TechnicalFacts {
  hashRoutes?: string[];
  speculation?: boolean;
  signals?: SiteSignals;
}

export interface StaticPageFacts extends PageView {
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
  domHygiene?: { overlays?: PageOverlay[] };
}

export interface WaterfallSummary {
  totalTransferBytes: number;
  scriptBytes: number;
  imageBytes: number;
}

export interface AuditPage {
  url?: string;
  finalUrl?: string;
  isHtml?: boolean;
  status?: number;
  renderMode?: string;
  rawUnavailable?: boolean;
  headers?: Record<string, string>;
  indexability?: { indexable?: boolean };
  static?: StaticPageFacts;
  rendered?: RenderedPageFacts;
  resourceWaterfall?: { summary?: WaterfallSummary };
}

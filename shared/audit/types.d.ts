/** @description Shapes of the page records the audit engine builds while it crawls. Every field is optional, because each stage fills in its own part and rules must cope with pages that stopped early. Add a field here when a typed module starts reading it. */

import type { siteSignalFacts } from "../site-signal-rules.js";
import type { technicalFacts } from "../technical-rules.js";
import type { ResourceWaterfall } from "../resource-waterfall.js";
import type { detectFramework } from "../framework-detect.js";
import type { brandMarkupFacts } from "../site-name-rules.js";
import type { articleMeta } from "../aeo-signals.js";
import type { staticContentSignals } from "../content-signals.js";
import type { verticalFacts } from "../vertical-rules.js";
import type { baseTagFacts, htmlHygiene } from "../hygiene-rules.js";
import type { buyingPageFacts } from "../buying-psychology.js";
import type { agentHeadLinks } from "../agent-tool-quality.js";
import type { PolicyHit } from "../content-policy.js";
import type { ExtractionResult } from "../custom-extraction.js";
import type { carouselFacts } from "../carousel-rules.js";
import type { assetSummary } from "../speed-rules.js";
import type { findPersonalData } from "../personal-data.js";
import type { schemaVocabProblems } from "../schema-vocab-rules.js";
import type { leftoverAppCode, storeLegalFacts, storeMarkupFacts } from "../store-markup.js";

export type SiteSignals = ReturnType<typeof siteSignalFacts>;

export type FrameworkFacts = ReturnType<typeof detectFramework>;

/** @description The news, jobs, events, recipes, video, lodging, restaurant, image rights and health, money or legal facts verticalFacts reads from a page's structured data and HTML. */
export type VerticalFacts = NonNullable<ReturnType<typeof verticalFacts>>;

export interface HreflangTag {
  href?: string;
  rawHref?: string;
  hreflang?: string;
}

/** @description A script or stylesheet as a page lists it: an element record, or a bare address. */
export type PageAsset = string | { src?: string; href?: string; type?: string; async?: boolean; defer?: boolean };

export interface PageHeading {
  level?: string;
  text?: string;
  hidden?: boolean;
  chrome?: boolean;
}

/** @description One <img> as the rendered-page collector records it. */
export interface PageImage {
  src?: string;
  naturalWidth?: number;
  alt?: string;
  hasAlt?: boolean;
  role?: string;
  ariaHidden?: boolean;
  width?: string | null;
  height?: string | null;
  loading?: string;
  fetchpriority?: string;
  displayWidth?: number;
  top?: number;
  responsive?: boolean;
}

/** @description A link as the page collectors record it. */
export interface PageLink {
  href: string;
  rawHref?: string;
  text?: string;
  rel?: string;
  position?: string;
  nav?: boolean;
}

/** @description How many of each head tag a page has, and which ones sit in the body. */
export interface HeadTags {
  canonicals?: string[];
  title?: number;
  description?: number;
  robots?: number;
  inBody?: string[];
}

/** @description One sampled accessibility check: how many elements failed and a few of them. */
export interface AccessibilitySample {
  count?: number;
  examples: (string | { text?: string; ratio?: number; needed?: number })[];
}

/** @description The accessibility checks the rendered-page collector runs. */
export interface AccessibilityReport {
  [check: string]: AccessibilitySample | boolean | number | undefined;
  zoomBlocked?: boolean;
  focusOutlineRemoved?: boolean;
  noMainLandmark?: boolean;
}

/** @description One structured-data block whose rich-result properties are missing or invalid. */
export interface SchemaProblem {
  type: string;
  missing: string[];
  invalid?: string[];
  doc: string;
  format?: string;
}

export interface PageView {
  canonical?: string;
  generator?: string;
  scripts?: PageAsset[];
  stylesheets?: PageAsset[];
  openGraph?: { url?: string; title?: string; siteName?: string; description?: string; image?: string };
  title?: string;
  description?: string;
  leadText?: string;
  bodySample?: string;
  h1s?: string[];
  wordCount?: number;
  bodyText?: string;
  lang?: string;
  hreflangs?: HreflangTag[];
  headings?: PageHeading[];
  robots?: string;
  source?: string;
  headTags?: HeadTags;
  metaRefresh?: string;
  viewport?: string;
  favicon?: string;
  framework?: FrameworkFacts | null;
  schemaJson?: string[];
}

/** @description Page facts the snippet builders read, plus the address and site name a caller may add. */
export interface SnippetFacts extends PageView {
  url?: string;
  siteName?: string;
}

export type TechnicalFacts = Partial<ReturnType<typeof technicalFacts>>;

/** @description The HTML hygiene facts static-facts.js gathers per page with htmlHygiene, one entry per rule module that reads them. Saved reports from before a field existed lack it, so every field is optional. */
export interface HygieneFacts extends Partial<Omit<ReturnType<typeof htmlHygiene>, "technical">> {
  technical?: TechnicalFacts;
}

export type BrandMarkupFacts = ReturnType<typeof brandMarkupFacts>;

/** @description The WebMCP and form facts agentToolFacts reads from a page's raw HTML. */
export interface AgentToolFacts {
  webmcpTools: number;
  webmcpScript: boolean;
  webmcpNavigatorOnly: boolean;
  riskyTools: string[];
  callableForms: string[];
}

/** @description One form a visitor uses to buy, book, contact or sign up, as agentFormFacts reads it. */
export interface AgentForm {
  kind: string;
  fields: number;
  unnamed: string[];
  submitNamed: boolean;
  captcha: boolean;
  tool: boolean;
}

/** @description The job forms, CAPTCHA and third-party booking or form widgets on a page. */
export interface AgentFormFacts {
  forms: AgentForm[];
  captcha: boolean;
  widgets: { name: string; job: string }[];
}

export interface StaticPageFacts extends PageView {
  finalUrl?: string;
  status?: number | null;
  schemaTypes?: unknown[];
  internalLinks?: PageLink[];
  links?: PageLink[];
  hygiene?: HygieneFacts;
  baseTag?: ReturnType<typeof baseTagFacts>;
  aiManipulation?: {
    hidden?: { where?: string; text?: string }[];
    promptLinks?: { host?: string; prompt?: string }[];
  } | null;
  botRobots?: { googlebot?: string; bingbot?: string; "googlebot-news"?: string };
  pinterest?: { verify?: boolean; signals?: boolean };
  videoEmbeds?: string[];
  videoSources?: string[];
  externalLinks?: PageLink[];
  images?: PageImage[];
  agent?: {
    htmlTokens?: number;
    markdownTokens?: number;
    tools?: AgentToolFacts;
    jobs?: AgentFormFacts;
    head?: ReturnType<typeof agentHeadLinks>;
  };
  qualityFacts?: {
    sentences?: [number, number][];
    ogImageWidth?: number;
    signals?: ReturnType<typeof staticContentSignals>;
  };
}

/** @description How many ad slots a rendered page shows, how many sit beside the main text, and how much of the first screen they cover. */
export interface AdDensity {
  slots: number;
  inMain: number;
  mainWords: number;
  aboveFoldShare: number;
}

/** @description What a visitor sees before scrolling: the buttons, whether the H1 and a lead sentence show, the forms and any customer proof. */
export interface FirstScreen {
  fold: number;
  ctas: string[];
  h1Above: boolean;
  leadAbove: boolean;
  forms: { fields: number; action: string }[];
  proof: boolean;
}

export interface PageOverlay {
  text: string;
  label: string;
  cover: number;
}

export interface RenderedPageFacts extends PageView {
  finalUrl?: string;
  axe?: import("../axe-rules.js").AxeViolation[] | null;
  documentLoads?: number;
  status?: number;
  loadDurationMs?: number;
  loadSettled?: boolean;
  schemaTypes?: string[];
  internalLinks?: PageLink[];
  externalLinks?: PageLink[];
  images?: PageImage[];
  imagesMissingAlt?: PageImage[];
  tableCount?: number;
  googlebotRobots?: string;
  resourceTimings?: ResourceTiming[];
  resourceTimingsTotal?: number;
  navigationTiming?: NavigationTiming;
  accessibility?: AccessibilityReport;
  links?: { href?: string; text?: string; rawHref?: string; position?: string }[];
  twitter?: { image?: string };
  appleTouchIcon?: string;
  videoEmbeds?: string[];
  domHygiene?: {
    overlays?: PageOverlay[];
    adDensity?: AdDensity | null;
    domNodes?: number;
    duplicateIds?: string[];
    autoplaySound?: number;
    jsErrors?: string[];
  };
  phoneHrefs?: string[];
  phoneFirstScreen?: { width: number; fold: number; call: string; book: string; proof: string };
  firstScreen?: FirstScreen;
  assetHeaders?: AssetHeader[];
  fontsWithoutDisplay?: string[];
  viewportHeight?: number;
  tls?: TlsDetails | null;
  libraries?: { name: string; version: string }[];
  ads?: AdFacts;
  scriptMainThread?: { url: string; ms: number }[];
  backgroundImages?: { url: string; width: number; height: number }[];
}

/** @description The ad tags, consent signals and calls to action the rendered-page collector finds on a page. */
export interface AdFacts {
  googleAdsIds?: string[];
  conversionEvents?: number;
  consentDefault?: boolean;
  consentV2?: boolean;
  inlinePixels?: string[];
  consentCommands?: number;
  consentState?: boolean;
  globals?: string[];
  forms?: number;
  phoneLinks?: number;
  emailLinks?: number;
  ctaCount?: number;
  ctaSample?: string[];
  adRequests?: string[];
}

/** @description The certificate end, in seconds since 1970, the TLS version and the issuer of the connection the rendered page loaded over. */
export interface TlsDetails {
  validTo: number | null;
  protocol: string;
  issuer: string;
}

/** @description A script, stylesheet, image or font the rendered page loaded, with the caching and compression headers it came with. */
export interface AssetHeader {
  url: string;
  type: string;
  status: number;
  cacheControl: string;
  contentEncoding: string;
  contentLength: number;
}

/** @description One PerformanceResourceTiming row as the rendered-page collector copies it. */
export interface ResourceTiming {
  name?: string;
  url?: string;
  initiatorType?: string;
  transferSize?: number;
  encodedBodySize?: number;
  decodedBodySize?: number;
  startTime?: number;
  startTimeMs?: number;
  duration?: number;
  durationMs?: number;
  responseEnd?: number;
  renderBlockingStatus?: string;
  nextHopProtocol?: string;
  protocol?: string;
}

/** @description Navigation milestones from the rendered page, in milliseconds. */
export interface NavigationTiming {
  domContentLoadedMs?: number;
  loadEventMs?: number;
  startTimeMs?: number;
  responseStartMs?: number;
  encodedBodySize?: number;
  decodedBodySize?: number;
  protocol?: string;
  [field: string]: unknown;
}

/** @description One hop of a redirect chain. */
export interface RedirectStep {
  status?: number;
  from?: string;
  to?: string;
}

/** @description One checked link, image, script or other resource. */
export interface ResourceCheck {
  url: string;
  pageUrl?: string;
  contentType?: string;
  key?: string;
  kind?: string;
  ok?: boolean;
  status?: number | null;
  error?: unknown;
  redirected?: boolean;
  finalUrl?: string;
  contentLength?: number;
  guarded?: boolean;
  redirectChain?: RedirectStep[];
}

/** @description A script or stylesheet the rendered page asked for that answered with an error. */
export interface BrokenAsset {
  url: string;
  type?: string;
  status?: number;
}

/** @description What checking one address returns: the fetch outcome and every redirect it followed. */
export interface UrlCheckResult {
  ok?: boolean;
  status?: number | null;
  contentType: string;
  error?: string;
  finalUrl?: string;
  redirectChain: RedirectStep[];
  noindex?: boolean;
}

/** @description Checks one address once per audit; null or undefined when it was skipped. */
export type UrlChecker = (url: string) => Promise<UrlCheckResult | null | undefined>;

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
  url?: string;
  ok?: boolean;
  status?: number | null;
  body?: string;
  contentType?: string;
  error?: string;
}

/** @description What the engine's fetchText returns for a page or file: the answer with its headers and redirects, or a failure with a null status and the reason. */
export interface TextFetchResult extends FetchedText {
  ok: boolean;
  status: number | null;
  url: string;
  contentType: string;
  body: string;
  headers: Record<string, string>;
  redirectChain: RedirectStep[];
  responseTimeMs: number | null;
  contentLength: number;
  stoppedAt?: string;
  unanswered?: boolean;
  htmlBytes?: number;
  head?: Uint8Array;
}

export interface AuditPage {
  url?: string;
  canonical?: string;
  clientRedirect?: { from?: string; to?: string; kind?: string };
  redirected?: boolean;
  unanswered?: boolean;
  robotsBlocked?: boolean;
  canonicalCheck?: (ResourceCheck & { noindex?: boolean }) | null;
  schemaProblems?: SchemaProblem[];
  finalUrl?: string;
  isHtml?: boolean;
  status?: number | null;
  wordCount?: number;
  title?: string;
  renderMode?: string;
  renderTemplate?: string;
  rawUnavailable?: string;
  transferSize?: number | null;
  headers?: Record<string, string>;
  indexability?: { indexable?: boolean; reasons: { code: string; label: string }[] };
  linkChecks?: ResourceCheck[];
  imageChecks?: ResourceCheck[];
  responseTimeMs?: number | null;
  linkScore?: number;
  inlinks?: number;
  contentInlinks?: number;
  static?: StaticPageFacts;
  rendered?: RenderedPageFacts;
  plainWall?: string;
  localSchema?: LocalBusinessSchema;
  brokenAssets?: BrokenAsset[];
  redirectChain?: RedirectStep[];
  storeFacts?: NonNullable<ReturnType<typeof storeMarkupFacts>>;
  storeLegal?: NonNullable<ReturnType<typeof storeLegalFacts>>;
  leftoverCode?: ReturnType<typeof leftoverAppCode>;
  verticalFacts?: VerticalFacts | null;
  orgSameAs?: { profiles: string[]; invalid: string[] } | null;
  resourceWaterfall?: Partial<ResourceWaterfall>;
  schemaFacts?: {
    brand?: BrandMarkupFacts;
    retired?: [string, string][];
    vocab?: ReturnType<typeof schemaVocabProblems>;
    entityNames?: string[];
    entityAliases?: string[];
  };
  schemaArticle?: ReturnType<typeof articleMeta>;
  qualitySchema?: QualitySchema;
  agentSchema?: { signals?: string[]; org?: Record<string, string> };
  buying?: ReturnType<typeof buyingPageFacts>;
  policyHits?: PolicyHit[];
  extraction?: Partial<ExtractionResult>[];
  carouselFacts?: ReturnType<typeof carouselFacts>;
  assetSummary?: ReturnType<typeof assetSummary>;
  personalData?: ReturnType<typeof findPersonalData>;
  merchantGaps?: string[];
}

/** @description A page record that has its address, as every crawled page does. */
export type AddressedPage = AuditPage & { url: string };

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
  pageUrl?: string | null;
  pageLabel?: string | null;
  confidence?: string;
  fix?: string;
  platformLimit?: PlatformLimit | null;
  [field: string]: unknown;
}

/** @description Adds one page finding from its severity, title, why, evidence and fix, plus any extra fields. */
export type AddIssue = (
  severity: string,
  title: string,
  why: string,
  evidence: string,
  fix: string,
  extra?: Record<string, unknown>
) => void;

/** @description One ready-to-paste fix in the report's fix pack: what it fixes, when to use it and the snippet. */
export interface FixPackItem {
  title: string;
  body: string;
  snippet: unknown;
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
  Required<Pick<AuditPage, "url" | "static" | "linkChecks" | "imageChecks">> & { rendered: CompleteRenderedFacts };

/** @description Rendered facts of a crawled page. Both the browser collector and the static fallback always fill these. */
export type CompleteRenderedFacts = RenderedPageFacts &
  Required<Pick<RenderedPageFacts, "openGraph" | "twitter" | "images" | "imagesMissingAlt" | "schemaTypes">>;

/** @description One request a browser tab makes, as Playwright or Puppeteer hands it over. Each driver has a different
 * subset of these methods, so the render code checks for each before calling it. */
export interface BrowserRequest {
  url(): string;
  resourceType?(): string;
  isNavigationRequest?(): boolean;
  frame?(): { parentFrame?(): unknown } | null;
  redirectedFrom?(): unknown;
  redirectChain?(): unknown[];
  continue?(): Promise<void>;
  abort?(): Promise<void>;
}

/** @description One response a browser tab receives. */
export interface BrowserResponse {
  url(): string;
  status(): number;
  headers?(): Record<string, string>;
  request?(): BrowserRequest;
  securityDetails?(): Promise<Record<string, unknown> | null>;
}

/** @description A Playwright route: the request it holds and whether to let it through. */
export interface BrowserRoute {
  request?(): BrowserRequest;
  continue?(): Promise<void>;
  abort?(): Promise<void>;
}

/** @description The parts of a Playwright or Puppeteer page the render code uses. */
export interface BrowserTab {
  evaluate(fn: unknown, arg?: unknown): Promise<any>;
  goto(url: string, options?: { waitUntil?: string; timeout?: number }): Promise<BrowserResponse | null>;
  close(): Promise<void>;
  on?(event: "request" | "requestfinished" | "requestfailed", listener: (request: BrowserRequest) => void): void;
  on?(event: "response", listener: (response: BrowserResponse) => void): void;
  on?(event: "pageerror", listener: (error: unknown) => void): void;
  route?(pattern: string, handler: (route: BrowserRoute) => unknown): Promise<void>;
  setRequestInterception?(enabled: boolean): Promise<void>;
  waitForNetworkIdle?(options: { idleTime: number; timeout: number }): Promise<void>;
  setUserAgent?(userAgent: string): Promise<void>;
  authenticate?(credentials: { username: string; password: string }): Promise<void>;
  setViewport?(viewport: { width: number; height: number }): Promise<void>;
  setViewportSize?(viewport: { width: number; height: number }): Promise<void>;
}

/** @description A browser that can open tabs. */
export interface AuditBrowser {
  /** @description Opens a tab. The crawl passes its request profile, for adapters that set the user agent and sign-in per tab. */
  newPage(profile?: unknown): Promise<BrowserTab>;
}

/** @description Checks whether the audit may fetch a URL. */
export type UrlGuard = (url: string) => { ok: boolean; error?: string; [field: string]: unknown };

/** @description Says whether a host name resolves to a private address. */
export type PrivateDnsGuard = (hostname: string) => Promise<boolean> | boolean;

/** @description A fetch function the audit uses in place of the global one, as fetchPublicUrl takes it. */
export type AuditFetcher = (input: string, init?: RequestInit) => Promise<Response> | Response;

/** @description The audit engine's clock: the time in milliseconds, and a pause tests can replace. */
export interface AuditClock {
  now(): number;
  sleep?(ms: number): Promise<unknown>;
}

/** @description A postal address as the LocalBusiness schema reader keeps it. */
export interface SchemaAddress {
  streetAddress?: string;
  postalCode?: string;
}

/** @description The phones, addresses and names that one or more LocalBusiness nodes carry. */
export interface SchemaNap {
  telephones?: string[];
  addresses?: SchemaAddress[];
  names?: string[];
}

/** @description One LocalBusiness node: the page's own, a listed partner location or a department. */
export interface SchemaNapEntry extends SchemaNap {
  name?: string;
  url?: string;
  locality?: string;
  key?: string;
}

/** @description What a page's LocalBusiness JSON-LD says, as localBusinessSchema in local-depth.js sums it up. */
export interface LocalBusinessSchema extends SchemaNap {
  streetAddress?: boolean;
  areaServed?: string[];
  nodes?: SchemaNapEntry[];
  partnersOnly?: boolean;
  listed?: SchemaNapEntry[];
  units?: SchemaNapEntry[];
  organization?: SchemaNap;
}

/** @description A Google Business Profile location, with the fields the listing rules read. */
export interface GoogleLocation {
  name?: string;
  title?: string;
  websiteUri?: string;
  phoneNumbers?: { primaryPhone?: string };
  storefrontAddress?: {
    addressLines?: string[];
    locality?: string;
    administrativeArea?: string;
    postalCode?: string;
    regionCode?: string;
  };
  metadata?: { mapsUri?: string };
  regularHours?: { periods?: HoursPeriod[] };
  specialHours?: { specialHourPeriods?: ({ startDate?: { year?: number; month?: number; day?: number } } | null)[] };
  profile?: { description?: string };
  categories?: { primaryCategory?: { displayName?: string }; additionalCategories?: unknown[] };
  reviews?: GoogleReviews | null;
}

/** @description One opening period of a Google Business Profile location's regular hours. */
export interface HoursPeriod {
  openDay?: string;
  openTime?: { hours?: number; minutes?: number };
  closeDay?: string;
  closeTime?: { hours?: number; minutes?: number };
}

/** @description The latest reviews of a Google Business Profile location. */
export interface GoogleReviews {
  reviews?: { id?: string; replied?: boolean; createTime?: string; starRating?: string }[];
  totalReviewCount?: number;
  averageRating?: number;
}

/** @description A Merchant Center product, with the fields the listing rules read. */
export interface MerchantProduct {
  name?: string;
  offerId?: string;
  productAttributes?: {
    link?: string;
    title?: string;
    availability?: string;
    adult?: boolean;
    price?: { amountMicros?: string | number; value?: string | number };
  };
  attributes?: { link?: string };
  productStatus?: { itemLevelIssues?: { severity?: string; code?: string; description?: string }[] };
}

/** @description What the connected Google accounts returned for the audited site. */
export interface GoogleListings {
  business?: { checked?: boolean; locations?: GoogleLocation[] } | null;
  merchant?: {
    checked?: boolean;
    products?: MerchantProduct[];
    freeListings?: {
      checked?: boolean;
      days?: number;
      products?: { offerId?: string; title?: string; clicks?: number; impressions?: number }[];
    };
  } | null;
}

/** @description What the site's DNS TXT records say about its email setup and claimed accounts. */
export interface EmailDns {
  ok?: boolean;
  domain?: string;
  spf?: string[];
  dmarc?: string;
  bimi?: string;
  pinterest?: boolean;
  error?: string;
}

/** @description An author named in a page's structured data, with what the markup says about them. */
export interface QualityAuthor {
  name: string;
  id?: string;
  type: string;
  url: boolean;
  sameAs: number;
  image?: string;
}

/** @description The authors and organization name the quality audit reads from a page's structured data. */
export interface QualitySchema {
  authors: QualityAuthor[];
  orgName: string;
}

/** @description A page a repair points at: its address and short label, plus whatever summary fields the check adds. */
export interface RepairPageRef {
  url?: string;
  label?: string;
  [field: string]: unknown;
}

/** @description One repair an AI-readiness or agent-readiness check hands to its add callback. The known fields are listed and the rest are open. */
export interface ReadinessRepairInput {
  issueId?: string;
  severity?: string;
  title?: string;
  why?: string;
  proof?: string;
  fix?: string;
  acceptance?: string;
  snippet?: string;
  confidence?: string;
  estimatedEffort?: string;
  workType?: string;
  source?: string;
  affectedPages?: RepairPageRef[];
  pageUrl?: string;
  pageLabel?: string;
  [field: string]: unknown;
}

/** @description The callback the readiness checks add their repairs through. */
export type AddReadinessRepair = (repair: ReadinessRepairInput) => void;

/** @description The service areas and listed services of a Google Business Profile location, which the service-in-town checks read. */
export interface GoogleLocation {
  serviceArea?: { places?: { placeInfos?: ({ placeName?: string } | null)[] } };
  serviceItems?: ({ freeFormServiceItem?: { label?: { displayName?: string } } } | null)[];
}

/** @description A Google Business Profile location as the audit options carry it: the listing plus the extras the worker adds (Google-updated fields, profile status, media, links and reviews link). */
export type ListedLocation = import("../local-depth.js").DepthListing &
  import("../review-requests.js").ReviewLocation & {
    googleUpdated?: string[];
    profileStatus?: import("../gbp-status.js").ListingStatusRow | null;
  };

/** @description The connected Google accounts' results with each business location carrying its extras. */
export type ListedGoogleListings = Omit<GoogleListings, "business"> & {
  business?: { checked?: boolean; locations?: ListedLocation[] } | null;
};

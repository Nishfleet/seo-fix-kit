/** @description Shapes shared by the Shopify, BigCommerce, Magento, headless CMS and Webflow fix adapters: the request
 * function they call, the connection rows they read, the targets they resolve and the vendor API answers they parse.
 * Vendor answers are parsed JSON the adapters read defensively with optional chaining, so every field is optional. */

/** @description fetch, or a wrapper with the same call shape (the rate limiter, the egress guard, a test double). */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** @description An Error carrying the HTTP status of the vendor answer that caused it. */
export type StatusError = Error & { status?: number };

/** @description Field values an adapter reads or writes, by fix key. null means the field is empty or removed. */
export type FieldValues = Record<string, string | null>;

/** @description What an adapter's resolve returns for a page URL. */
export type Resolved<T> = { ok: true; target: T } | { ok: false; reason: string };

export interface PublishOptions {
  publish?: boolean;
  publishAll?: boolean;
}

export interface PrecheckResult {
  ok: boolean;
  code?: string;
  error?: string;
}

export interface AfterApplyResult {
  ok: boolean;
  published: boolean;
}

/** @description A stored CMS connection: meta is public settings, credentials are the decrypted secrets. */
export interface PlatformConnection<Meta, Credentials> {
  id?: string | number | null;
  siteHost?: string;
  meta: Meta;
  credentials: Credentials;
}

/** @description What the engine needs to send a person to edit a field by hand. */
export interface HandEdit {
  reason: string;
  copyText?: string;
  editUrl?: string;
}

export interface FixOpLike {
  key: string;
  value?: unknown;
}

/* Shopify */

export type ShopifyConnection = PlatformConnection<{ shop: string; missingScopes?: string[] }, { accessToken: string }>;

export type ShopifyPathKind = "product" | "collection" | "page" | "article" | "home";

export interface ShopifyPath {
  kind: ShopifyPathKind;
  handle?: string;
  blog?: string;
  locale?: string;
}

export interface ShopifyTarget {
  id: string;
  kind: string;
  label: string;
  adminUrl: string;
  pageUrl?: string;
  locale?: string;
  writable?: boolean;
  name?: string;
  sources?: string[];
}

export type ShopifySiteTarget = ShopifyTarget & { pageUrl: string };

export interface ShopifyUserError {
  field?: string[] | null;
  message?: string;
  code?: string | null;
}

export interface ShopifyMutationResult {
  userErrors?: ShopifyUserError[];
}

export interface ShopifyRedirect {
  id: string;
  path: string;
  target: string;
}

export interface ShopifyTranslatable {
  translatableContent?: { key: string; value?: string | null; digest?: string | null }[];
  translations?: { key: string; value?: string | null }[];
}

export interface ShopifyThemeFile {
  filename?: string;
  body?: { content?: unknown };
}

export interface ShopifyTheme {
  id?: string;
  files?: { nodes?: ShopifyThemeFile[] };
}

export interface ShopifyMetafield {
  value?: string | null;
  type?: string;
  compareDigest?: string | null;
}

export interface ShopifyMediaNode {
  id?: string;
  alt?: string | null;
  image?: { url?: string } | null;
}

export interface ShopifyResourceNode {
  id?: string;
  title?: string | null;
  handle?: string;
  blog?: { handle?: string } | null;
}

export interface ShopifyChargeResult extends ShopifyMutationResult {
  confirmationUrl?: string | null;
  appPurchaseOneTime?: { id?: string } | null;
  appSubscription?: { id?: string; status?: string } | null;
}

/** @description A node(id:) answer: a metafield alias set, a product's media, or a billing charge. */
export type ShopifyNode = {
  id?: string;
  name?: string;
  status?: string;
  test?: boolean;
  price?: { amount?: string; currencyCode?: string } | null;
  createdAt?: string;
  currentPeriodEnd?: string | null;
  trialDays?: number;
  media?: { nodes?: (ShopifyMediaNode | null)[] };
} & { [alias: `f${number}`]: ShopifyMetafield | null | undefined };

/** @description The data member of a Shopify Admin GraphQL answer, for the queries the fix adapter and the billing,
 * migration and shop info code send. Each query fills only its own fields. */
export interface ShopifyData {
  item?: ShopifyResourceNode | null;
  items?: { nodes?: ShopifyResourceNode[] } | null;
  translatableResource?: ShopifyTranslatable | null;
  urlRedirects?: { nodes?: ShopifyRedirect[] } | null;
  result?: ShopifyMutationResult | null;
  themes?: { nodes?: ShopifyTheme[] } | null;
  node?: ShopifyNode | null;
  fileUpdate?: ShopifyMutationResult | null;
  metafieldsSet?:
    | (ShopifyMutationResult & { metafields?: { namespace: string; key: string; compareDigest?: string | null }[] })
    | null;
  metafieldsDelete?: ShopifyMutationResult | null;
  urlRedirectCreate?: ShopifyMutationResult | null;
  appPurchaseOneTimeCreate?: ShopifyChargeResult | null;
  appSubscriptionCreate?: ShopifyChargeResult | null;
  appSubscriptionCancel?: ShopifyChargeResult | null;
  shop?: {
    name?: string;
    email?: string;
    myshopifyDomain?: string;
    primaryDomain?: { host?: string } | null;
    plan?: { partnerDevelopment?: boolean } | null;
  } | null;
  [field: string]: unknown;
}

export interface ShopifyAnswer {
  data?: ShopifyData;
  errors?: { message?: string; extensions?: { code?: string } }[] | string;
}

/* BigCommerce and Magento */

/** @description A product, category or page the commerce adapters write to. */
export interface CommerceTarget {
  id: string;
  kind: string;
  label: string;
  adminUrl: string;
}

export interface BigCommerceConnection {
  id?: string | number | null;
  siteHost?: string;
  meta: { storeHash: string };
  credentials: { token: string };
}

export interface BigCommerceRow {
  id?: number | string;
  name?: string;
  url?: string;
  custom_url?: { url?: string } | null;
  page_title?: string;
  meta_title?: string;
  meta_description?: string;
  [field: string]: unknown;
}

export interface BigCommerceSite {
  url?: string;
  channel_id?: number | string;
}

/** @description A BigCommerce REST answer. data is a row, a list of rows or a token, depending on the endpoint. */
export interface BigCommerceAnswer<Data = unknown> {
  data?: Data;
  meta?: { pagination?: { total_pages?: number | string } };
  secure_url?: string;
  domain?: string;
}

export interface BigCommerceRouteAnswer {
  data?: {
    site?: {
      route?: { node?: { __typename?: string; entityId?: number | string; name?: string } | null } | null;
    } | null;
  } | null;
}

export interface MagentoConnection {
  id?: string | number | null;
  siteHost?: string;
  meta: { baseUrl: string };
  credentials: { token: string };
}

export interface MagentoStoreView {
  id?: number;
  code: string;
  locale?: string;
  base_url?: string;
  secure_base_url?: string;
  base_link_url?: string;
  secure_base_link_url?: string;
}

export interface MagentoStores {
  views: MagentoStoreView[];
  main: string;
}

/** @description A Magento product, category, CMS page, store group, website or store view, as REST returns it. */
export interface MagentoRecord {
  id?: number | string;
  sku?: string;
  code?: string;
  name?: string;
  title?: string;
  meta_title?: string;
  meta_description?: string;
  default_group_id?: number;
  default_store_id?: number;
  secure_base_url?: string;
  base_url?: string;
  custom_attributes?: { attribute_code: string; value?: unknown }[];
  items?: MagentoRecord[];
  [field: string]: unknown;
}

/** @description A Magento REST answer: one record, a search result with items, or a list. */
export type MagentoAnswer = MagentoRecord | MagentoRecord[];

/* Headless CMSs: Strapi, Storyblok, Duda, Payload, DatoCMS */

/** @description A parsed JSON object whose fields the adapter does not know ahead of time, such as an SEO component. */
export type JsonObject = Record<string, unknown>;

/** @description An entry or story whose SEO fields were found under the names in fields, by fix key. */
export interface HeadlessTarget {
  id: string;
  kind: string;
  label: string;
  adminUrl: string;
  fields: Record<string, string>;
  holder?: string;
}

export interface DudaTarget {
  id: string;
  kind: string;
  label: string;
  adminUrl: string;
  sitePublishedAt?: string;
}

export interface DatoTarget {
  id: string;
  kind: string;
  label: string;
  adminUrl: string;
  seoField: string;
  locale: string;
}

export interface TokenCredentials {
  token: string;
}

export interface StrapiConnection {
  id?: string | number | null;
  siteHost?: string;
  meta: { baseUrl: string; collections?: string[]; locale?: string };
  credentials: TokenCredentials;
}

export interface StoryblokConnection {
  id?: string | number | null;
  siteHost?: string;
  meta: { spaceId: string; region?: string };
  credentials: TokenCredentials;
}

export interface DudaConnection {
  id?: string | number | null;
  siteHost?: string;
  meta: { siteName: string };
  credentials: { user: string; password: string };
}

export interface PayloadConnection {
  id?: string | number | null;
  siteHost?: string;
  meta: { baseUrl: string; collections?: string[]; authCollection?: string; locale?: string };
  credentials: TokenCredentials;
}

export interface DatoModel {
  id: string;
  name: string;
  slug: string;
  seo: string;
  localized: boolean;
}

export interface DatoConnection {
  id?: string | number | null;
  siteHost?: string;
  meta: { models?: DatoModel[]; locale?: string };
  credentials: TokenCredentials;
}

export interface StrapiRow {
  updatedAt?: string;
  documentId?: string;
  title?: string;
  seo?: JsonObject | null;
  code?: string;
  isDefault?: boolean;
}

/** @description A Strapi REST answer: { data } for entries, or a bare list for the locales endpoint. */
export type StrapiAnswer = { data?: StrapiRow | StrapiRow[] } | StrapiRow[];

export interface StoryblokStory {
  id?: number | string;
  name?: string;
  content?: JsonObject;
  published?: boolean;
  unpublished_changes?: boolean;
}

export interface StoryblokAnswer {
  story?: StoryblokStory;
  stories?: StoryblokStory[];
  space?: { name?: string };
}

export interface DudaPage {
  uuid?: string;
  path?: string;
  title?: string;
  seo?: JsonObject | null;
}

/** @description A Duda answer: the page list, one page, or the site. */
export interface DudaAnswer extends DudaPage {
  results?: DudaPage[];
  publish_status?: string;
  modification_date?: string;
  last_published_date?: string;
  site_domain?: string;
}

/** @description A Payload document, or a find answer with docs. */
export interface PayloadAnswer {
  id?: string | number;
  title?: string;
  _status?: string;
  docs?: PayloadAnswer[];
  [field: string]: unknown;
}

export interface DatoField {
  id?: string;
  attributes?: { field_type?: string; api_key?: string; localized?: boolean; name?: string; locales?: string[] };
}

export interface DatoItem {
  id?: string;
  attributes?: JsonObject;
  meta?: { status?: string };
}

/** @description A DatoCMS answer. data is one item, a list, or the site, depending on the endpoint. */
export interface DatoAnswer<Data = DatoItem> {
  data?: Data;
}

/* Webflow */

export interface WebflowConnection {
  id?: string | number | null;
  siteHost?: string;
  meta: { siteId: string; shortName?: string; region?: string };
  credentials: { accessToken: string };
}

/** @description A CMS collection field that holds one fix key's text or image. */
export interface WebflowCmsField {
  slug: string;
  name: string;
  image: boolean;
  slugs?: undefined;
}

/** @description The image fields of a collection, under the alt:* key, for image alt text fixes. */
export interface WebflowAltField {
  slugs: string[];
  name: string;
  slug?: undefined;
  image?: undefined;
}

export type WebflowFieldMap = Record<string, WebflowCmsField | WebflowAltField>;

/** @description A static page, a collection template page, or a CMS item. */
export interface WebflowTarget {
  id: string;
  kind: string;
  label: string;
  adminUrl: string;
  collectionId?: string;
  keys?: string[];
  fields?: WebflowFieldMap;
  localeId?: string;
}

export interface WebflowImage {
  fileId?: string;
  url?: string;
  alt?: string | null;
}

export interface WebflowPage {
  id?: string;
  title?: string;
  slug?: string;
  publishedPath?: string | null;
  collectionId?: string | null;
  archived?: boolean;
}

export interface WebflowCollection {
  id?: string;
  slug?: string;
  displayName?: string;
  fields?: { slug?: string; displayName?: string; type?: string; isEditable?: boolean }[];
}

export interface WebflowItem {
  id?: string;
  isArchived?: boolean;
  isDraft?: boolean;
  lastUpdated?: string;
  lastPublished?: string | null;
  fieldData?: Record<string, unknown> & { slug?: string; name?: string };
}

export interface WebflowLocale {
  id?: string;
  subdirectory?: string;
  tag?: string;
}

export interface WebflowScript {
  id?: string;
  displayName?: string;
  version?: string;
  location?: string;
  attributes?: Record<string, string>;
}

export interface WebflowSite {
  id?: string;
  shortName?: string;
  displayName?: string;
  customDomains?: { id?: string; url?: string }[];
  lastUpdated?: string;
  lastPublished?: string | null;
  locales?: { primary?: WebflowLocale; secondary?: WebflowLocale[] } | null;
}

/** @description A Webflow Data API answer. Each endpoint fills only its own fields. */
export interface WebflowAnswer extends WebflowSite, WebflowCollection, WebflowItem {
  message?: string;
  pages?: WebflowPage[];
  pagination?: { total?: number };
  collections?: WebflowCollection[];
  items?: WebflowItem[];
  sites?: WebflowSite[];
  registeredScripts?: WebflowScript[];
  scripts?: WebflowScript[];
  seo?: { title?: string | null; description?: string | null } | null;
  openGraph?: {
    title?: string | null;
    titleCopied?: boolean;
    description?: string | null;
    descriptionCopied?: boolean;
  } | null;
  jsonLdSchema?: unknown;
  rawJsonLdSchema?: unknown;
}

/** @description A page's schema markup, split into the owner's nodes and the nodes this app tagged as its own. */
export interface WebflowSchemaSplit {
  raw: string | null;
  context: unknown;
  owner: Record<string, unknown>[];
  ours: Record<string, unknown>[];
}

/* Repository templates */

/** @description Route path to the template files that could render it. */
export type RouteTable = Map<string, string[]>;

/** @description A fix for one page, or the site-wide llms.txt link, as the repository planner gets it. */
export interface TemplateOp {
  pageUrl: string;
  key: string;
  value?: unknown;
}

/** @description What the GitHub and GitLab routes know about a repository before reading any template. */
export interface RepoInput {
  framework?: undefined;
  paths: Set<string> | string[];
  packageJson?: unknown;
  nextRoutes?: RouteTable;
  routesConfig?: unknown;
  truncated?: boolean;
  templates?: Map<string, string> | Record<string, string>;
  siteLinks?: TemplateOp[];
}

/** @description A repository's framework and the routes found for it. */
export interface RouteContext {
  paths: Set<string>;
  packageJson?: unknown;
  framework: string;
  nextRoutes: RouteTable;
  pagesRoutes: RouteTable;
  nuxtRoutes: RouteTable;
  svelteRoutes: RouteTable;
  astroRoutes: RouteTable;
  remixRoutes: RouteTable;
}

export interface TemplateMatch {
  path: string;
  kind: string;
  shell?: boolean;
  reason?: undefined;
}

export interface TemplateMiss {
  reason: string;
  path?: undefined;
  kind?: undefined;
  shell?: undefined;
}

export type TemplateFound = TemplateMatch | TemplateMiss;

/** @description An edited source, or why the file was left as is. */
export type EditResult = { source: string; reason?: undefined } | { reason: string; source?: undefined };

/** @description The file being edited and a way to read the other repository files the edit depends on. */
export interface TemplateContext {
  path?: string;
  paths?: Set<string>;
  read?: (path: string) => string | undefined;
}

/** @description Where a head-like element's children start and end, in a source and its masked copy. */
export interface HeadRange {
  start: number;
  end: number;
  masked: string;
  openStart?: number;
}

/** @description How one template language writes text, attribute values and JSON-LD, and spots values built in code. */
export interface TemplateDialect {
  text: (value: string) => string;
  attrValue: (value: string) => string;
  jsonLdBlocks: (source: string) => unknown[];
  jsonLdMarkup: (json: string) => string;
  code: (text: string) => boolean;
  close?: string;
}

export interface TagAttribute {
  value: string;
  start: number;
  end: number;
  name: string;
}

/** @description One member of a JavaScript object literal: a named property, or a spread or other entry. */
export type ObjectProp =
  | { spread: true; from: number; to: number; name?: undefined }
  | {
      spread?: undefined;
      name: string;
      from: number;
      to: number;
      valueStart: number;
      valueEnd: number;
      valueText: string;
    };

export type NamedProp = Extract<ObjectProp, { name: string }>;

export interface ArrayItem {
  from: number;
  to: number;
}

/** @description An array entry; props and values are set when it is a plain object literal. */
export interface ObjectItem extends ArrayItem {
  props: ObjectProp[] | null;
  open?: number;
  close?: number;
  values?: Record<string, string | null>;
}

/** @description A plain object literal entry of an array. */
export interface PlainObjectItem extends ArrayItem {
  props: ObjectProp[];
  open: number;
  close: number;
  values: Record<string, string | null>;
}

/** @description A call such as useHead({...}) whose argument is an object literal. */
export interface OpenCall {
  name: string;
  code?: undefined;
  open: number;
  close: number;
}

/** @description A call such as useHead(...), and where its object argument is unless that argument is built in code. */
export type CallObject = OpenCall | { name: string; code: true; open?: undefined; close?: undefined };

export interface TemplateFields {
  fields: Record<string, unknown>;
  jsonLd: unknown[];
  text?: string;
}

export interface TemplateChange {
  pageUrl: string;
  key: string;
  label: string;
  before: unknown;
  after: unknown;
}

export interface TemplateSkip {
  pageUrl: string;
  key: string;
  label: string;
  reason: string;
}

/** @description Shapes the large crawl routes share: the caller access they act for, the stored D1 rows they read, and
 * the options the app, API and scheduled worker entry points pass down. */
import type { AuditPage } from "../../../shared/audit/types";
import type { LargeCrawlRenderedPage, LargeCrawlRenderFailure } from "../../../shared/large-crawl-types";

/** @description An open browser that renders one URL at a time per tab, as the audit engine's openRenderSession
 * returns it. */
export interface RenderSession {
  concurrency: number;
  renderPage(url: string): Promise<AuditPage>;
  close(): unknown;
}

/** @description Who a large crawl route acts for: an app session, an API key, or the scheduled worker acting for the
 * crawl's owner. */
export interface LargeCrawlAccess {
  ok?: boolean;
  ownerEmail: string;
  accessMode?: string;
  sessionHash?: string;
  apiTokenId?: string;
  inviteId?: string | null;
  allowedHosts?: string[] | null;
}

/** @description A large_crawl_jobs row. The D1 row types list the columns the routes read; the index signature lets
 * a raw D1 result be cast to them. */
export interface LargeCrawlJobRow {
  [column: string]: unknown;
  id: string;
  owner_email: string;
  owner_session_hash?: string | null;
  owner_invite_id?: string | null;
  access_mode?: string | null;
  target_url: string;
  target_host?: string | null;
  incremental_mode?: number | null;
  previous_crawl_job_id?: string | null;
  crawl_fingerprint?: string | null;
  target_pages?: number | null;
  batch_size?: number | null;
  max_concurrency?: number | null;
  crawl_delay_ms?: number | null;
  max_retries?: number | null;
  status?: string | null;
  frontier_url_count?: number | null;
  frontier_stored_count?: number | null;
  frontier_ingestion_status?: string | null;
  rendered_url_count?: number | null;
  failed_url_count?: number | null;
  completed_batch_count?: number | null;
  total_batch_count?: number | null;
  inventory_status?: string | null;
  inventory_summary_json?: string | null;
  merge_status?: string | null;
  report_id?: string | null;
  error?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  expires_at?: string | null;
}

/** @description A large_crawl_batches row. */
export interface LargeCrawlBatchRow {
  [column: string]: unknown;
  id: string;
  crawl_job_id: string;
  batch_index?: number | null;
  start_index?: number | null;
  end_index?: number | null;
  planned_url_count?: number | null;
  rendered_url_count?: number | null;
  failed_url_count?: number | null;
  status?: string | null;
  retry_count?: number | null;
  error?: string | null;
  leased_at?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

/** @description A large_crawl_frontier row. */
export interface LargeCrawlFrontierDbRow {
  [column: string]: unknown;
  id: string;
  crawl_job_id: string;
  batch_id?: string | null;
  batch_index?: number | null;
  url: string;
  normalized_url?: string | null;
  status?: string | null;
  retry_count?: number | null;
  last_error?: string | null;
  discovered_from?: string | null;
  depth?: number | null;
  priority?: number | null;
  created_at?: string | null;
  updated_at?: string | null;
}

/** @description A large_crawl_url_proofs row, as far as the responses read it. */
export interface LargeCrawlProofDbRow {
  [column: string]: unknown;
  id: string;
  crawl_job_id: string;
  batch_id?: string | null;
  frontier_id?: string | null;
  url: string;
  final_url?: string | null;
  status_code?: number | null;
  title?: string | null;
  canonical?: string | null;
  rendered_at?: string | null;
}

/** @description A crawl and its batches, loaded for a caller who owns it. */
export interface LoadedLargeCrawl {
  ok: true;
  row: LargeCrawlJobRow;
  batches: LargeCrawlBatchRow[];
}

/** @description A frontier URL as a claim response hands it to a renderer, in API or app shape. */
export interface ClaimedLargeCrawlUrl {
  frontier_id?: string;
  frontierId?: string;
  id?: string;
  url: string;
}

/** @description What the app, API and scheduled worker entry points pass to the shared route bodies. */
export interface LargeCrawlRouteOptions {
  api?: boolean;
  trustedRenderer?: boolean;
  renderSession?: RenderSession;
  openRenderSession?: (settings: { tabs: number }) => Promise<RenderSession>;
  sleep?: (ms: number) => Promise<unknown>;
  ctx?: ExecutionContext;
}

/** @description What rendering one chunk of claimed URLs produced. */
export interface LargeCrawlRenderOutcome {
  page?: LargeCrawlRenderedPage;
  failure?: LargeCrawlRenderFailure;
}

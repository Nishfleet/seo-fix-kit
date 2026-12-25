/** @description Shapes of a large rendered crawl: the job, its batches, its URL frontier and the proof saved for each
 * rendered URL, as shared/large-rendered-crawl.js builds them and the large crawl routes store and read them. */
import type { AuditPage } from "./audit/types";

/** @description A large crawl job in app shape. The create route adds the inventory, ingestion and session fields
 * before it stores the job. */
export interface LargeCrawlJob {
  id: string;
  ownerEmail: string;
  accessMode: string;
  targetUrl: string;
  targetHost: string;
  targetPages: number;
  batchSize: number;
  maxConcurrency: number;
  crawlDelayMs: number;
  maxRetries: number;
  status: string;
  frontierUrlCount: number;
  renderedUrlCount: number;
  failedUrlCount: number;
  completedBatchCount: number;
  totalBatchCount: number;
  reportId?: string;
  error: string;
  createdAt: string;
  updatedAt: string;
  startedAt: string;
  completedAt: string;
  expiresAt: string;
  incrementalMode?: boolean;
  previousCrawlJobId?: string;
  crawlFingerprint?: string;
  frontierIngestionStatus?: string;
  frontierStoredCount?: number;
  ownerSessionHash?: string;
  ownerInviteId?: string;
  inventoryStatus?: string;
  inventorySummary?: Record<string, unknown>;
  mergeStatus?: string;
}

/** @description One batch of frontier URLs that one renderer lease covers. */
export interface LargeCrawlBatch {
  id: string;
  crawlJobId: string;
  batchIndex: number;
  startIndex: number;
  endIndex: number;
  plannedUrlCount: number;
  renderedUrlCount: number;
  failedUrlCount: number;
  status: string;
  retryCount: number;
  error: string;
  leasedAt: string;
  startedAt: string;
  completedAt: string;
  createdAt: string;
  updatedAt: string;
}

/** @description One URL of the crawl frontier. */
export interface LargeCrawlFrontierRow {
  id: string;
  crawlJobId: string;
  batchId: string;
  batchIndex: number;
  url: string;
  normalizedUrl: string;
  status: string;
  retryCount: number;
  lastError: string;
  discoveredFrom: string;
  depth: number;
  priority: number;
  createdAt: string;
  updatedAt: string;
}

/** @description The lightweight proof saved for one rendered URL. Rows read back from D1 carry only some fields. */
export interface LargeCrawlProof {
  id: string;
  crawlJobId: string;
  batchId: string;
  frontierId: string;
  url: string;
  finalUrl: string;
  statusCode: number;
  contentType?: string;
  title: string;
  description?: string;
  h1s?: string[];
  canonical: string;
  robots?: string;
  internalLinksCount?: number;
  externalLinksCount?: number;
  schemaTypes?: string[];
  resourceTiming?: Record<string, unknown>;
  issueFacts?: Record<string, unknown>;
  renderedAt: string;
  createdAt?: string;
}

/** @description A job as the progress and response helpers accept it: app shape, or the stored column names. */
export type LargeCrawlJobInput = Partial<LargeCrawlJob> & {
  target_url?: string;
  target_host?: string;
  target_pages?: number;
  batch_size?: number;
  max_concurrency?: number;
  crawl_delay_ms?: number;
  max_retries?: number;
  total_batch_count?: number;
  completed_batch_count?: number;
  frontier_url_count?: number;
  rendered_url_count?: number;
  failed_url_count?: number;
  frontier_ingestion_status?: string;
  created_at?: string;
  updated_at?: string;
  started_at?: string;
  completed_at?: string;
  expires_at?: string;
};

/** @description A batch in app shape, or with the stored column names. */
export type LargeCrawlBatchInput = Partial<LargeCrawlBatch> & {
  batch_index?: number;
  start_index?: number;
  end_index?: number;
  planned_url_count?: number;
  rendered_url_count?: number;
  failed_url_count?: number;
  retry_count?: number;
  updated_at?: string;
};

/** @description A frontier URL in app shape, or with the stored column names. */
export type LargeCrawlFrontierInput = Partial<LargeCrawlFrontierRow> & {
  batch_id?: string;
  retry_count?: number;
  last_error?: string;
};

/** @description A proof in app shape, or with the stored column names. */
export type LargeCrawlProofInput = Partial<LargeCrawlProof> & {
  batch_id?: string;
  final_url?: string;
  status_code?: number;
  rendered_at?: string;
};

/** @description A rendered page a renderer sends back for a frontier URL. Outside renderers post it as JSON, so every
 * field is optional. */
export type LargeCrawlRenderedPage = AuditPage & {
  contentType?: string;
  frontierId?: string;
  frontier_id?: string;
  targetUrl?: string;
  target_url?: string;
};

/** @description A URL a renderer could not render. */
export interface LargeCrawlRenderFailure {
  frontierId?: string;
  frontier_id?: string;
  url?: string;
  targetUrl?: string;
  target_url?: string;
  error?: string;
  message?: string;
}

/** @description Makes a prefixed id for a new job, batch, frontier row or proof. */
export type LargeCrawlIdFactory = (prefix: string) => string;

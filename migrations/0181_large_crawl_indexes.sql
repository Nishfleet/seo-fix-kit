CREATE INDEX IF NOT EXISTS idx_large_crawl_url_proofs_batch ON large_crawl_url_proofs(batch_id);
CREATE INDEX IF NOT EXISTS idx_large_crawl_frontier_job_priority ON large_crawl_frontier(crawl_job_id, priority);
CREATE INDEX IF NOT EXISTS idx_large_crawl_frontier_batch_priority ON large_crawl_frontier(batch_id, priority);

UPDATE large_crawl_jobs
SET status = 'completed', merge_status = 'merged', completed_at = COALESCE(completed_at, updated_at)
WHERE status = 'ready_to_merge';

DROP INDEX IF EXISTS idx_large_crawl_events_job;
DROP TABLE IF EXISTS large_crawl_events;

-- Dodo product ids the worker created itself (yearly plans, rank add-on); billing reads these before the env vars.
CREATE TABLE IF NOT EXISTS billing_products (
  env_name TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

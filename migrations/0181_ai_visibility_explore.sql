-- One-off AI visibility questions asked through the API or MCP. Counts the
-- answers each owner used per UTC day so explore calls stay inside the plan cap.
CREATE TABLE IF NOT EXISTS ai_visibility_explores (
  owner_email TEXT NOT NULL,
  day TEXT NOT NULL,
  answers INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_email, day)
);

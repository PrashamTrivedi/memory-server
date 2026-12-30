-- Reports from the submit_feedback tool of every MCP server that binds the shared `mcp-feedback` database.
-- This repository owns the schema. The other servers only insert, so a change here must keep their inserts working:
-- add columns as nullable or with a default.
CREATE TABLE IF NOT EXISTS feedback_reports (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  server TEXT NOT NULL,          -- Worker name, e.g. memory-server
  server_version TEXT NOT NULL,
  tool TEXT,                     -- NULL: the server as a whole, or a missing tool
  severity TEXT NOT NULL,        -- low | medium | high
  task TEXT NOT NULL,
  what_happened TEXT NOT NULL,
  suggested_fix TEXT,
  status TEXT NOT NULL DEFAULT 'new'  -- new, then sent, then issue_created or rejected
);

CREATE INDEX IF NOT EXISTS idx_feedback_reports_status ON feedback_reports (status, created_at);

-- ============================================================================
-- Cloudflare D1 (SQLite) Schema for LinkedIn Growth & Job Automation Pipeline
-- 5 GB Free Tier · Zero Auto-Pause · Global Edge SQLite
-- Run via:
--   npx wrangler d1 execute <YOUR_DB_NAME> --remote --file=database/d1_schema.sql
-- ============================================================================

CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  numeric_id TEXT,
  portal_source TEXT,
  portal_name TEXT,
  title TEXT NOT NULL,
  company TEXT NOT NULL,
  location TEXT,
  work_type TEXT,
  match_score INTEGER DEFAULT 0,
  salary_range TEXT,
  job_url TEXT,
  tech_stack TEXT DEFAULT '[]',           -- JSON array string
  description TEXT,
  full_description TEXT,
  status TEXT DEFAULT 'OPEN',             -- OPEN | APPLIED | EXPIRED | ARCHIVED
  link_status TEXT DEFAULT 'UNVERIFIED',  -- LIVE | EXPIRED | UNVERIFIED
  link_checked_at TEXT,
  resume_url TEXT,
  cover_letter_url TEXT,
  posted_days INTEGER DEFAULT 1,
  discovered_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_company ON jobs(company);
CREATE INDEX IF NOT EXISTS idx_jobs_match_score ON jobs(match_score DESC);

CREATE TABLE IF NOT EXISTS email_drafts (
  draft_id TEXT PRIMARY KEY,
  job_id TEXT REFERENCES jobs(id) ON DELETE CASCADE,
  job_title TEXT,
  company TEXT,
  location TEXT,
  work_type TEXT,
  language TEXT DEFAULT 'en',             -- en | de
  detected_language TEXT DEFAULT 'en',
  portal_source TEXT,
  portal_name TEXT,
  match_score INTEGER DEFAULT 0,
  job_url TEXT,
  resume_url TEXT,
  cover_letter_url TEXT,
  to_name TEXT,
  contact_role TEXT,
  to_email TEXT,
  suggested_emails TEXT DEFAULT '[]',     -- JSON array string
  all_extracted_emails TEXT DEFAULT '[]', -- JSON array string
  contact_phone TEXT,
  confidence TEXT,                        -- EXTRACTED_EMAIL | NAMED_CONTACT | INFERRED_DOMAIN | LINKEDIN_SEARCH
  confidence_label TEXT,
  linkedin_search_url TEXT,
  subject TEXT,
  body TEXT,
  status TEXT DEFAULT 'DRAFT',            -- DRAFT | REVIEWED | SENT | REPLIED | INTERVIEW | SKIPPED
  sent_at TEXT,
  follow_up_count INTEGER DEFAULT 0,
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_drafts_status ON email_drafts(status);
CREATE INDEX IF NOT EXISTS idx_drafts_sent_at ON email_drafts(sent_at);

CREATE TABLE IF NOT EXISTS applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT,
  company TEXT,
  title TEXT,
  portal_source TEXT,
  status TEXT DEFAULT 'APPLIED',
  applied_at TEXT DEFAULT (datetime('now')),
  raw_payload TEXT DEFAULT '{}'           -- JSON object string
);

CREATE INDEX IF NOT EXISTS idx_applications_job_id ON applications(job_id);

CREATE TABLE IF NOT EXISTS interview_prep_briefs (
  job_id TEXT PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
  job_title TEXT,
  company TEXT,
  match_score INTEGER DEFAULT 0,
  self_intro_60s TEXT,
  likely_questions TEXT DEFAULT '[]',     -- JSON array string
  project_talking_points TEXT DEFAULT '[]',
  questions_to_ask TEXT DEFAULT '[]',
  german_note TEXT,
  generated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS linkedin_posts (
  candidate_id INTEGER PRIMARY KEY,
  topic TEXT,
  beat TEXT,
  status TEXT DEFAULT 'APPROVED',         -- DRAFT | WAITING_FOR_APPROVAL | APPROVED | PUBLISHED
  post_url TEXT,
  post_urn TEXT,
  impressions INTEGER DEFAULT 0,
  reactions INTEGER DEFAULT 0,
  comments INTEGER DEFAULT 0,
  reposts INTEGER DEFAULT 0,
  published_at TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

-- ============================================================================
-- Supabase (PostgreSQL) Schema for LinkedIn Growth & Job Automation Pipeline
-- Replaces scattered local JSON files (jobs_radar.json, email_drafts.json,
-- applied_history.json, prep/*.json, publishing_log.json).
-- Run this once in: Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

create table if not exists public.jobs (
  id text primary key,
  numeric_id text,
  portal_source text,
  portal_name text,
  title text not null,
  company text not null,
  location text,
  work_type text,
  match_score integer default 0,
  salary_range text,
  job_url text,
  tech_stack jsonb default '[]'::jsonb,
  description text,
  full_description text,
  status text default 'OPEN',          -- OPEN | APPLIED | EXPIRED | ARCHIVED
  link_status text default 'UNVERIFIED', -- LIVE | EXPIRED | UNVERIFIED
  link_checked_at timestamptz,
  resume_url text,
  cover_letter_url text,
  posted_days integer default 1,
  discovered_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists idx_jobs_status on public.jobs(status);
create index if not exists idx_jobs_company on public.jobs(company);
create index if not exists idx_jobs_match_score on public.jobs(match_score desc);

create table if not exists public.email_drafts (
  draft_id text primary key,
  job_id text references public.jobs(id) on delete cascade,
  job_title text,
  company text,
  location text,
  work_type text,
  language text default 'en',          -- en | de
  detected_language text default 'en',
  portal_source text,
  portal_name text,
  match_score integer default 0,
  job_url text,
  resume_url text,
  cover_letter_url text,
  to_name text,
  contact_role text,
  to_email text,
  suggested_emails jsonb default '[]'::jsonb,
  all_extracted_emails jsonb default '[]'::jsonb,
  contact_phone text,
  confidence text,                     -- EXTRACTED_EMAIL | NAMED_CONTACT | INFERRED_DOMAIN | LINKEDIN_SEARCH
  confidence_label text,
  linkedin_search_url text,
  subject text,
  body text,
  status text default 'DRAFT',         -- DRAFT | REVIEWED | SENT | REPLIED | INTERVIEW | SKIPPED
  sent_at timestamptz,
  follow_up_count integer default 0,
  notes text default '',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create index if not exists idx_drafts_status on public.email_drafts(status);
create index if not exists idx_drafts_sent_at on public.email_drafts(sent_at);

create table if not exists public.applications (
  id bigserial primary key,
  job_id text,
  company text,
  title text,
  portal_source text,
  status text default 'APPLIED',
  applied_at timestamptz default now(),
  raw_payload jsonb default '{}'::jsonb
);

create index if not exists idx_applications_job_id on public.applications(job_id);

create table if not exists public.interview_prep_briefs (
  job_id text primary key references public.jobs(id) on delete cascade,
  job_title text,
  company text,
  match_score integer default 0,
  self_intro_60s text,
  likely_questions jsonb default '[]'::jsonb,
  project_talking_points jsonb default '[]'::jsonb,
  questions_to_ask jsonb default '[]'::jsonb,
  german_note text,
  generated_at timestamptz default now()
);

create table if not exists public.linkedin_posts (
  candidate_id integer primary key,
  topic text,
  beat text,
  status text default 'APPROVED',      -- DRAFT | WAITING_FOR_APPROVAL | APPROVED | PUBLISHED
  post_url text,
  post_urn text,
  impressions integer default 0,
  reactions integer default 0,
  comments integer default 0,
  reposts integer default 0,
  published_at timestamptz,
  updated_at timestamptz default now()
);

-- Keep updated_at current automatically
create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists trg_jobs_updated_at on public.jobs;
create trigger trg_jobs_updated_at
  before update on public.jobs
  for each row execute function public.set_updated_at();

drop trigger if exists trg_drafts_updated_at on public.email_drafts;
create trigger trg_drafts_updated_at
  before update on public.email_drafts
  for each row execute function public.set_updated_at();

-- Enable RLS (server uses service_role key which bypasses RLS safely;
-- blocks anonymous public reads/writes by default)
alter table public.jobs enable row level security;
alter table public.email_drafts enable row level security;
alter table public.applications enable row level security;
alter table public.interview_prep_briefs enable row level security;
alter table public.linkedin_posts enable row level security;

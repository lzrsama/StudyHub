-- ============================================================================
-- StudyHub Feedback & Contribution System (Phase 1)
-- Migration: 20261226000000_feedback_submissions.sql
-- Idempotent migration: creates feedback & upload tracking tables, indexes,
-- strict RLS / least-privilege grants, and private storage bucket.
-- Does NOT alter any existing tables or functions.
-- ============================================================================

-- 1. Main feedback & contribution submissions table (service_role only)
CREATE TABLE IF NOT EXISTS public.studyhub_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tracking_code text NOT NULL UNIQUE CHECK (
    tracking_code ~ '^SH-[0-9]{8}-[A-Z2-9]{4}$'
  ),
  category text NOT NULL CHECK (
    category IN (
      'content_error',
      'material_supplement',
      'new_subject',
      'feature_request',
      'bug_report'
    )
  ),
  status text NOT NULL DEFAULT 'received' CHECK (
    status IN ('received', 'reviewing', 'accepted', 'published')
  ),
  subject_id text,
  subject_name text,
  material_id text,
  material_title text,
  section_ref text CHECK (
    section_ref IS NULL OR char_length(section_ref) <= 160
  ),
  page_url text CHECK (
    page_url IS NULL OR char_length(page_url) <= 500
  ),
  title text CHECK (
    title IS NULL OR char_length(title) <= 120
  ),
  description text NOT NULL CHECK (
    char_length(description) BETWEEN 5 AND 4000
  ),
  extra_fields jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(extra_fields) = 'object'
  ),
  contact_type text CHECK (
    contact_type IS NULL OR contact_type IN ('qq', 'wechat', 'email')
  ),
  contact_value text CHECK (
    contact_value IS NULL OR char_length(contact_value) <= 120
  ),
  is_anonymous boolean NOT NULL DEFAULT true,
  credit_opt_in boolean NOT NULL DEFAULT false,
  credit_name text CHECK (
    credit_name IS NULL OR char_length(credit_name) <= 40
  ),
  client_meta jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    jsonb_typeof(client_meta) = 'object'
  ),
  attachments jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (
    jsonb_typeof(attachments) = 'array' AND jsonb_array_length(attachments) <= 5
  ),
  admin_note text CHECK (
    admin_note IS NULL OR char_length(admin_note) <= 2000
  ),
  published_url text CHECK (
    published_url IS NULL OR (
      char_length(published_url) <= 500
      AND published_url ~ '^(https?://|\./|/$|/[^/])'
    )
  ),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  username text,
  request_ip_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS studyhub_feedback_status_created_idx
  ON public.studyhub_feedback (status, created_at DESC);

CREATE INDEX IF NOT EXISTS studyhub_feedback_cat_status_created_idx
  ON public.studyhub_feedback (category, status, created_at DESC);

CREATE INDEX IF NOT EXISTS studyhub_feedback_subject_created_idx
  ON public.studyhub_feedback (subject_id, created_at DESC)
  WHERE subject_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS studyhub_feedback_ip_created_idx
  ON public.studyhub_feedback (request_ip_hash, created_at DESC)
  WHERE request_ip_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS studyhub_feedback_user_created_idx
  ON public.studyhub_feedback (user_id, created_at DESC)
  WHERE user_id IS NOT NULL;

-- 2. Upload ticket & orphan attachment tracking table (service_role only)
CREATE TABLE IF NOT EXISTS public.studyhub_feedback_uploads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  draft_id uuid NOT NULL,
  storage_path text NOT NULL UNIQUE,
  original_name text NOT NULL CHECK (
    char_length(original_name) BETWEEN 1 AND 180
  ),
  mime_type text NOT NULL,
  ext text NOT NULL,
  file_size bigint NOT NULL CHECK (
    file_size > 0 AND file_size <= 20971520
  ),
  feedback_id uuid REFERENCES public.studyhub_feedback(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  request_ip_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS studyhub_fb_uploads_draft_idx
  ON public.studyhub_feedback_uploads (draft_id, created_at DESC);

CREATE INDEX IF NOT EXISTS studyhub_fb_uploads_ip_created_idx
  ON public.studyhub_feedback_uploads (request_ip_hash, created_at DESC)
  WHERE request_ip_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS studyhub_fb_uploads_orphan_idx
  ON public.studyhub_feedback_uploads (created_at)
  WHERE feedback_id IS NULL;

CREATE INDEX IF NOT EXISTS studyhub_fb_uploads_feedback_idx
  ON public.studyhub_feedback_uploads (feedback_id)
  WHERE feedback_id IS NOT NULL;

-- 3. RLS & least-privilege grants
-- Neither anon nor authenticated may read or mutate these tables directly.
-- All access flows through the feedback-submissions Edge Function (service_role).
ALTER TABLE public.studyhub_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.studyhub_feedback_uploads ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.studyhub_feedback FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.studyhub_feedback TO service_role;

REVOKE ALL ON TABLE public.studyhub_feedback_uploads FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.studyhub_feedback_uploads TO service_role;

-- 4. Private Storage bucket for feedback attachments (idempotent)
-- Strictly private (public = false), 20 MB per-file cap, strict MIME allowlist
-- (explicitly excludes SVG and HTML documents).
-- Zero storage.objects policies are created for anon or authenticated.
INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'studyhub-feedback',
  'studyhub-feedback',
  false,
  20971520,
  ARRAY[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'application/zip',
    'application/x-zip-compressed',
    'application/vnd.rar',
    'application/x-rar-compressed',
    'application/x-7z-compressed'
  ]
)
ON CONFLICT (id) DO UPDATE
SET
  name = EXCLUDED.name,
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

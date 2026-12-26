-- ============================================================================
-- Fix: grant service_role SELECT on public.studyhub_admins
-- Root cause: studyhub_admins previously granted SELECT only to postgres and
-- authenticated, causing Edge Functions (feedback-submissions and
-- account-recovery) querying /rest/v1/studyhub_admins with
-- SUPABASE_SERVICE_ROLE_KEY to fail with 403 / 42501 (permission denied) and
-- reject valid site admins.
-- ============================================================================

GRANT SELECT ON TABLE public.studyhub_admins TO service_role;

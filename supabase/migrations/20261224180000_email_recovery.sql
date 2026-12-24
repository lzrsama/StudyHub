-- ============================================================================
-- StudyHub Optional Email Recovery, Self Password Change & Admin Reset
-- Migration: 20261224180000_email_recovery.sql
-- Idempotent migration: safe to re-run without altering existing tables.
-- ============================================================================

-- 1. Optional recovery email binding table (1 row per user)
CREATE TABLE IF NOT EXISTS public.studyhub_user_recovery (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NOT NULL CHECK (
    email = lower(btrim(email))
    AND char_length(email) BETWEEN 5 AND 254
    AND position('@' IN email) > 1
  ),
  verified_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS studyhub_user_recovery_email_uidx
  ON public.studyhub_user_recovery (email);

ALTER TABLE public.studyhub_user_recovery ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.studyhub_user_recovery FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.studyhub_user_recovery TO authenticated;
GRANT ALL ON TABLE public.studyhub_user_recovery TO service_role;

DROP POLICY IF EXISTS studyhub_user_recovery_select_own ON public.studyhub_user_recovery;
CREATE POLICY studyhub_user_recovery_select_own
  ON public.studyhub_user_recovery
  FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- 2. Email verification / reset codes table (service_role only)
CREATE TABLE IF NOT EXISTS public.studyhub_email_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose text NOT NULL CHECK (purpose IN ('bind', 'reset')),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_email text NOT NULL CHECK (target_email = lower(btrim(target_email))),
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  consumed_at timestamptz,
  request_ip_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS studyhub_email_codes_user_purpose_created_idx
  ON public.studyhub_email_codes (user_id, purpose, created_at DESC);

CREATE INDEX IF NOT EXISTS studyhub_email_codes_email_purpose_created_idx
  ON public.studyhub_email_codes (target_email, purpose, created_at DESC);

CREATE INDEX IF NOT EXISTS studyhub_email_codes_ip_created_idx
  ON public.studyhub_email_codes (request_ip_hash, created_at DESC)
  WHERE request_ip_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS studyhub_email_codes_expires_idx
  ON public.studyhub_email_codes (expires_at);

ALTER TABLE public.studyhub_email_codes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.studyhub_email_codes FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.studyhub_email_codes TO service_role;

-- 3. Internal target resolver RPC (service_role only)
CREATE OR REPLACE FUNCTION public.studyhub_resolve_recovery_target(p_identifier text)
RETURNS TABLE (
  user_id uuid,
  username text,
  email text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ident text := lower(btrim(coalesce(p_identifier, '')));
BEGIN
  IF v_ident = '' THEN
    RETURN;
  END IF;

  IF position('@' IN v_ident) > 0 THEN
    RETURN QUERY
    SELECT
      u.id AS user_id,
      coalesce(
        nullif(btrim(u.raw_user_meta_data ->> 'username'), ''),
        split_part(coalesce(u.email, ''), '@', 1)
      ) AS username,
      r.email AS email
    FROM public.studyhub_user_recovery r
    JOIN auth.users u ON u.id = r.user_id
    WHERE r.email = v_ident
    LIMIT 1;
  ELSE
    RETURN QUERY
    SELECT
      u.id AS user_id,
      coalesce(
        nullif(btrim(u.raw_user_meta_data ->> 'username'), ''),
        split_part(coalesce(u.email, ''), '@', 1)
      ) AS username,
      r.email AS email
    FROM auth.users u
    LEFT JOIN public.studyhub_user_recovery r ON r.user_id = u.id
    WHERE lower(coalesce(u.email, '')) = v_ident || '@users.studyhub.app'
    LIMIT 1;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.studyhub_resolve_recovery_target(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.studyhub_resolve_recovery_target(text) TO service_role;

-- 4. Incremental upgrade of get_studyhub_admin_dashboard()
-- Preserves all existing fields; adds summary.email_bound_users and users[].{user_id, has_email, masked_email}
CREATE OR REPLACE FUNCTION public.get_studyhub_admin_dashboard()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_now timestamptz := now();
  v_online_cutoff timestamptz := v_now - interval '2 minutes';
  v_admin_username text;
  v_summary jsonb;
  v_online_pages jsonb;
  v_users jsonb;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.studyhub_admins a WHERE a.user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'admin access required' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(
    nullif(btrim(u.raw_user_meta_data ->> 'username'), ''),
    split_part(coalesce(u.email, ''), '@', 1),
    'admin'
  )
  INTO v_admin_username
  FROM auth.users u
  WHERE u.id = v_uid;

  WITH recent_presence AS (
    SELECT
      p.client_id,
      p.user_id,
      p.page,
      p.last_seen
    FROM public.studyhub_presence p
    WHERE p.last_seen >= v_online_cutoff
  ),
  latest_user_presence AS (
    SELECT DISTINCT ON (p.user_id)
      p.user_id,
      p.page,
      p.last_seen
    FROM public.studyhub_presence p
    WHERE p.user_id IS NOT NULL
    ORDER BY p.user_id, p.last_seen DESC
  ),
  user_rows AS (
    SELECT
      u.id AS user_id,
      coalesce(
        nullif(btrim(s.username), ''),
        nullif(btrim(u.raw_user_meta_data ->> 'username'), ''),
        split_part(coalesce(u.email, ''), '@', 1)
      ) AS username,
      (adm.user_id IS NOT NULL) AS is_admin,
      (
        coalesce(
          nullif(btrim(s.username), ''),
          nullif(btrim(u.raw_user_meta_data ->> 'username'), ''),
          split_part(coalesce(u.email, ''), '@', 1)
        ) ~* '(^|[_-])(test|smoke|demo|qa)([_-]?[0-9]*)?$'
      ) AS is_test,
      (rec.user_id IS NOT NULL) AS has_email,
      CASE
        WHEN rec.email IS NULL OR position('@' IN rec.email) <= 1 THEN NULL
        WHEN char_length(split_part(rec.email, '@', 1)) <= 2 THEN
          left(split_part(rec.email, '@', 1), 1) || '***@' || split_part(rec.email, '@', 2)
        ELSE
          left(split_part(rec.email, '@', 1), 2) || '***@' || split_part(rec.email, '@', 2)
      END AS masked_email,
      u.created_at,
      u.last_sign_in_at,
      s.updated_at AS last_sync_at,
      coalesce(
        (
          SELECT count(*)::integer
          FROM jsonb_object_keys(coalesce(s.payload, '{}'::jsonb)) AS k
          WHERE k NOT LIKE '%theme%'
        ),
        0
      ) AS synced_keys,
      (lp.last_seen IS NOT NULL AND lp.last_seen >= v_online_cutoff) AS is_online,
      CASE
        WHEN lp.last_seen IS NOT NULL AND lp.last_seen >= v_online_cutoff THEN lp.page
        ELSE NULL
      END AS current_page,
      lp.last_seen AS last_seen_at
    FROM auth.users u
    LEFT JOIN public.studyhub_saves s ON s.user_id = u.id
    LEFT JOIN public.studyhub_admins adm ON adm.user_id = u.id
    LEFT JOIN public.studyhub_user_recovery rec ON rec.user_id = u.id
    LEFT JOIN latest_user_presence lp ON lp.user_id = u.id
  )
  SELECT
    jsonb_build_object(
      'total_users', (SELECT count(*)::integer FROM user_rows),
      'real_users', (SELECT count(*)::integer FROM user_rows WHERE NOT is_test),
      'online_now', (SELECT count(DISTINCT coalesce(user_id::text, client_id))::integer FROM recent_presence),
      'online_logged_in', (SELECT count(DISTINCT user_id)::integer FROM recent_presence WHERE user_id IS NOT NULL),
      'online_guests', (SELECT count(*)::integer FROM recent_presence WHERE user_id IS NULL),
      'active_24h', (
        SELECT count(*)::integer
        FROM user_rows
        WHERE greatest(
          coalesce(last_seen_at, '-infinity'::timestamptz),
          coalesce(last_sync_at, '-infinity'::timestamptz),
          coalesce(last_sign_in_at, '-infinity'::timestamptz)
        ) >= v_now - interval '24 hours'
      ),
      'active_7d', (
        SELECT count(*)::integer
        FROM user_rows
        WHERE greatest(
          coalesce(last_seen_at, '-infinity'::timestamptz),
          coalesce(last_sync_at, '-infinity'::timestamptz),
          coalesce(last_sign_in_at, '-infinity'::timestamptz)
        ) >= v_now - interval '7 days'
      ),
      'synced_users', (SELECT count(*)::integer FROM user_rows WHERE synced_keys > 0),
      'email_bound_users', (SELECT count(*)::integer FROM user_rows WHERE has_email)
    ),
    coalesce(
      (
        SELECT jsonb_agg(
          jsonb_build_object('page', p.page, 'count', p.cnt)
          ORDER BY p.cnt DESC, p.page ASC
        )
        FROM (
          SELECT coalesce(nullif(btrim(page), ''), 'index.html') AS page, count(*)::integer AS cnt
          FROM recent_presence
          GROUP BY 1
        ) p
      ),
      '[]'::jsonb
    ),
    coalesce(
      (
        SELECT jsonb_agg(
          jsonb_build_object(
            'user_id', ur.user_id,
            'username', ur.username,
            'is_admin', ur.is_admin,
            'is_test', ur.is_test,
            'has_email', ur.has_email,
            'masked_email', ur.masked_email,
            'created_at', ur.created_at,
            'last_sign_in_at', ur.last_sign_in_at,
            'last_sync_at', ur.last_sync_at,
            'synced_keys', ur.synced_keys,
            'is_online', ur.is_online,
            'current_page', ur.current_page,
            'last_seen_at', ur.last_seen_at
          )
          ORDER BY
            ur.is_online DESC,
            greatest(
              coalesce(ur.last_seen_at, '-infinity'::timestamptz),
              coalesce(ur.last_sync_at, '-infinity'::timestamptz),
              coalesce(ur.last_sign_in_at, '-infinity'::timestamptz),
              coalesce(ur.created_at, '-infinity'::timestamptz)
            ) DESC
        )
        FROM user_rows ur
      ),
      '[]'::jsonb
    )
  INTO v_summary, v_online_pages, v_users;

  RETURN jsonb_build_object(
    'generated_at', v_now,
    'admin_username', v_admin_username,
    'summary', v_summary,
    'online_pages', v_online_pages,
    'users', v_users
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_studyhub_admin_dashboard() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_studyhub_admin_dashboard() TO authenticated, service_role;

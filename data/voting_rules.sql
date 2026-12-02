-- =====================================================
-- VOTING RULES (run after setup_new_project.sql)
-- Paste the whole file into Supabase Dashboard -> SQL Editor -> Run.
-- Safe to re-run.
--
-- Rules enforced in the database (cannot be bypassed from the browser):
--   1. One vote per person: the same full name, email, or phone number can
--      never vote twice (even if an admin deletes the voter later).
--   2. Candidates are assigned to a fixed position by the admin.
--      Only two positions are elected: president and vice_president.
--   3. A candidate cannot vote in the race they are running in - not for
--      themselves and not for the other candidates in that same position.
--      They can still vote for the other positions.
--   4. A vote can only pick candidates that really belong to that position,
--      at most one per position, and at least one position in total.
-- All voting goes through the submit_vote() function; the browser can no
-- longer insert voters or votes directly.
-- =====================================================

-- -----------------------------------------------------
-- Normalisation helpers (so "Ali@Mail.com " = "ali@mail.com",
-- "+252 63 412 3456" = "063-4123456", "Ali  Hassan" = "ali hassan")
-- -----------------------------------------------------
CREATE OR REPLACE FUNCTION public.norm_email(value TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT NULLIF(lower(btrim(coalesce(value, ''))), '')
$$;

CREATE OR REPLACE FUNCTION public.norm_phone(value TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  -- Compare on the last 9 digits so country-code / leading-zero variants match
  SELECT NULLIF(right(regexp_replace(coalesce(value, ''), '\D', '', 'g'), 9), '')
$$;

CREATE OR REPLACE FUNCTION public.norm_name(value TEXT)
RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT NULLIF(lower(regexp_replace(btrim(coalesce(value, '')), '\s+', ' ', 'g')), '')
$$;

-- -----------------------------------------------------
-- Duplicate-proof keys on voters and voting_history
-- -----------------------------------------------------
ALTER TABLE public.voters ADD COLUMN IF NOT EXISTS email_key TEXT GENERATED ALWAYS AS (public.norm_email(email)) STORED;
ALTER TABLE public.voters ADD COLUMN IF NOT EXISTS phone_key TEXT GENERATED ALWAYS AS (public.norm_phone(phone_number)) STORED;
ALTER TABLE public.voters ADD COLUMN IF NOT EXISTS name_key  TEXT GENERATED ALWAYS AS (public.norm_name(full_name)) STORED;
CREATE UNIQUE INDEX IF NOT EXISTS uq_voters_email_key ON public.voters(email_key);
CREATE UNIQUE INDEX IF NOT EXISTS uq_voters_phone_key ON public.voters(phone_key);
CREATE UNIQUE INDEX IF NOT EXISTS uq_voters_name_key  ON public.voters(name_key);

ALTER TABLE public.voting_history ADD COLUMN IF NOT EXISTS email_key TEXT GENERATED ALWAYS AS (public.norm_email(email)) STORED;
ALTER TABLE public.voting_history ADD COLUMN IF NOT EXISTS phone_key TEXT GENERATED ALWAYS AS (public.norm_phone(phone_number)) STORED;
ALTER TABLE public.voting_history ADD COLUMN IF NOT EXISTS name_key  TEXT GENERATED ALWAYS AS (public.norm_name(full_name)) STORED;
CREATE INDEX IF NOT EXISTS idx_voting_history_email_key ON public.voting_history(email_key);
CREATE INDEX IF NOT EXISTS idx_voting_history_phone_key ON public.voting_history(phone_key);
CREATE INDEX IF NOT EXISTS idx_voting_history_name_key  ON public.voting_history(name_key);

-- One ranking per voter per position
CREATE UNIQUE INDEX IF NOT EXISTS uq_candidate_rankings_voter_slot ON public.candidate_rankings(voter_id, position_slot);

-- -----------------------------------------------------
-- Candidates: fixed position slot assigned by the admin
-- -----------------------------------------------------
ALTER TABLE public.voting_positions ADD COLUMN IF NOT EXISTS position_slot TEXT;

UPDATE public.voting_positions
SET position_slot = CASE
  WHEN role ILIKE '%vice%' THEN 'vice_president'
  WHEN role ILIKE '%president%' THEN 'president'
END
WHERE position_slot IS NULL;

-- Only President and Vice President are elected; remove any other candidates (and their votes)
DELETE FROM public.voting_positions
WHERE position_slot IS NULL OR position_slot NOT IN ('president', 'vice_president');

ALTER TABLE public.voting_positions DROP CONSTRAINT IF EXISTS voting_positions_position_slot_check;
ALTER TABLE public.voting_positions
  ADD CONSTRAINT voting_positions_position_slot_check
  CHECK (position_slot IN ('president', 'vice_president'));

ALTER TABLE public.voting_positions ALTER COLUMN position_slot SET NOT NULL;
CREATE INDEX IF NOT EXISTS idx_voting_positions_slot ON public.voting_positions(position_slot);

-- Candidate contact details (private: only logged-in admins can read them)
CREATE TABLE IF NOT EXISTS public.candidate_contacts (
  candidate_id UUID PRIMARY KEY REFERENCES public.voting_positions(id) ON DELETE CASCADE,
  email TEXT,
  phone_number TEXT,
  email_key TEXT GENERATED ALWAYS AS (public.norm_email(email)) STORED,
  phone_key TEXT GENERATED ALWAYS AS (public.norm_phone(phone_number)) STORED,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_candidate_contacts_email_key ON public.candidate_contacts(email_key);
CREATE INDEX IF NOT EXISTS idx_candidate_contacts_phone_key ON public.candidate_contacts(phone_key);

ALTER TABLE public.candidate_contacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.candidate_contacts FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.candidate_contacts TO authenticated, service_role;
DROP POLICY IF EXISTS "candidate_contacts_admin" ON public.candidate_contacts;
CREATE POLICY "candidate_contacts_admin" ON public.candidate_contacts
  FOR ALL TO authenticated USING (true) WITH CHECK (true);

-- -----------------------------------------------------
-- Lock down direct writes: the public can only vote through submit_vote()
-- and can no longer read voters' personal details.
-- -----------------------------------------------------
DROP POLICY IF EXISTS "voters_select" ON public.voters;
DROP POLICY IF EXISTS "voters_insert" ON public.voters;
CREATE POLICY "voters_select" ON public.voters FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "rankings_insert" ON public.candidate_rankings;
DROP POLICY IF EXISTS "rankings_update" ON public.candidate_rankings;
DROP POLICY IF EXISTS "rankings_delete" ON public.candidate_rankings;
CREATE POLICY "rankings_delete" ON public.candidate_rankings FOR DELETE TO authenticated USING (true);

DROP POLICY IF EXISTS "voting_history_select" ON public.voting_history;
CREATE POLICY "voting_history_select" ON public.voting_history FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "vote_attempts_insert" ON public.vote_attempts;

REVOKE INSERT, UPDATE, DELETE ON public.voters, public.candidate_rankings, public.voting_history, public.vote_attempts FROM anon;
REVOKE SELECT ON public.voters, public.voting_history, public.vote_attempts FROM anon;

-- -----------------------------------------------------
-- Voting time window (single row). NULL start = voting closed (not opened yet);
-- NULL end = open until an admin ends it.
-- Admins set it from the admin panel; everyone can read it.
-- -----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.voting_schedule (
  id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
  starts_at TIMESTAMPTZ,
  ends_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT voting_schedule_order CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)
);
INSERT INTO public.voting_schedule (id) VALUES (TRUE) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.voting_schedule ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.voting_schedule FROM anon;
GRANT SELECT ON public.voting_schedule TO anon, authenticated;
GRANT UPDATE ON public.voting_schedule TO authenticated;
DROP POLICY IF EXISTS "voting_schedule_read" ON public.voting_schedule;
DROP POLICY IF EXISTS "voting_schedule_admin_update" ON public.voting_schedule;
CREATE POLICY "voting_schedule_read" ON public.voting_schedule FOR SELECT USING (true);
CREATE POLICY "voting_schedule_admin_update" ON public.voting_schedule
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Schedule plus the database clock, so every screen counts down to the same moment
-- even when a phone's own clock is wrong.
CREATE OR REPLACE FUNCTION public.get_voting_schedule()
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object('starts_at', starts_at, 'ends_at', ends_at, 'server_now', now())
  FROM public.voting_schedule WHERE id;
$$;
REVOKE ALL ON FUNCTION public.get_voting_schedule() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_voting_schedule() TO anon, authenticated;

-- -----------------------------------------------------
-- Eligibility check (shared by the step-1 check and the final submit)
-- Returns: { ok, code, fields[], voted_at, blocked_positions[], candidate_name }
-- -----------------------------------------------------
CREATE OR REPLACE FUNCTION public.voting_eligibility(p_full_name TEXT, p_email TEXT, p_phone TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name  TEXT := public.norm_name(p_full_name);
  v_email TEXT := public.norm_email(p_email);
  v_phone TEXT := public.norm_phone(p_phone);
  v_digits INT := length(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'));
  v_fields TEXT[] := ARRAY[]::TEXT[];
  v_voted_at TIMESTAMPTZ;
  v_blocked TEXT[];
  v_candidate TEXT;
  v_starts_at TIMESTAMPTZ;
  v_ends_at TIMESTAMPTZ;
BEGIN
  SELECT starts_at, ends_at INTO v_starts_at, v_ends_at FROM public.voting_schedule WHERE id;
  -- Voting is closed until an admin opens it (sets a start time)
  IF v_starts_at IS NULL OR now() < v_starts_at THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VOTING_NOT_OPEN', 'starts_at', v_starts_at);
  END IF;
  IF v_ends_at IS NOT NULL AND now() >= v_ends_at THEN
    RETURN jsonb_build_object('ok', false, 'code', 'VOTING_CLOSED', 'ends_at', v_ends_at);
  END IF;

  -- Full name: at least two words, each with at least 2 letters
  IF v_name IS NULL OR v_name !~ ' ' OR EXISTS (
    SELECT 1 FROM unnest(string_to_array(v_name, ' ')) AS w
    WHERE length(regexp_replace(w, '[^[:alpha:]]', '', 'g')) < 2
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_NAME', 'fields', jsonb_build_array('full_name'));
  END IF;
  IF v_email IS NULL OR v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_EMAIL', 'fields', jsonb_build_array('email'));
  END IF;
  IF v_digits < 7 OR v_digits > 15 OR coalesce(p_phone, '') !~ '^[+0-9 ()-]+$' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'INVALID_PHONE', 'fields', jsonb_build_array('phone_number'));
  END IF;

  -- Already voted? Check the permanent history and the current voters table.
  SELECT
    array_remove(ARRAY[
      CASE WHEN bool_or(email_key = v_email) THEN 'email' END,
      CASE WHEN bool_or(phone_key = v_phone) THEN 'phone_number' END,
      CASE WHEN bool_or(name_key = v_name) THEN 'full_name' END
    ], NULL),
    min(voted_at)
  INTO v_fields, v_voted_at
  FROM (
    SELECT email_key, phone_key, name_key, voted_at FROM public.voting_history
    WHERE email_key = v_email OR phone_key = v_phone OR name_key = v_name
    UNION ALL
    SELECT email_key, phone_key, name_key, created_at FROM public.voters
    WHERE email_key = v_email OR phone_key = v_phone OR name_key = v_name
  ) matches;

  IF coalesce(array_length(v_fields, 1), 0) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_VOTED', 'fields', to_jsonb(v_fields), 'voted_at', v_voted_at);
  END IF;

  -- Is this person a candidate? (matched by name, email, or phone)
  SELECT array_agg(DISTINCT vp.position_slot), min(vp.name)
  INTO v_blocked, v_candidate
  FROM public.voting_positions vp
  LEFT JOIN public.candidate_contacts cc ON cc.candidate_id = vp.id
  WHERE public.norm_name(vp.name) = v_name
     OR (cc.email_key IS NOT NULL AND cc.email_key = v_email)
     OR (cc.phone_key IS NOT NULL AND cc.phone_key = v_phone);

  IF v_blocked IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.voting_positions WHERE NOT (position_slot = ANY (v_blocked))
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'CANDIDATE_NO_POSITIONS',
      'blocked_positions', to_jsonb(v_blocked), 'candidate_name', v_candidate);
  END IF;

  RETURN jsonb_build_object('ok', true,
    'blocked_positions', to_jsonb(coalesce(v_blocked, ARRAY[]::TEXT[])),
    'candidate_name', v_candidate);
END;
$$;

CREATE OR REPLACE FUNCTION public.log_vote_attempt(
  p_full_name TEXT, p_email TEXT, p_phone TEXT, p_status TEXT, p_reason TEXT, p_voter_id UUID
) RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  INSERT INTO public.vote_attempts (full_name, email, phone_number, attempt_status, rejection_reason, existing_voter_id)
  VALUES (left(coalesce(btrim(p_full_name), ''), 200), left(coalesce(btrim(p_email), ''), 200),
          left(coalesce(btrim(p_phone), ''), 50), p_status, p_reason, p_voter_id);
$$;

-- -----------------------------------------------------
-- Step 1 of the vote form: "can this person vote, and where?"
-- -----------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_voter_eligibility(p_full_name TEXT, p_email TEXT, p_phone TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_result JSONB := public.voting_eligibility(p_full_name, p_email, p_phone);
BEGIN
  IF v_result->>'code' IN ('ALREADY_VOTED', 'CANDIDATE_NO_POSITIONS') THEN
    PERFORM public.log_vote_attempt(p_full_name, p_email, p_phone,
      CASE v_result->>'code' WHEN 'ALREADY_VOTED' THEN 'rejected_already_voted' ELSE 'rejected_candidate_own_position' END,
      v_result::TEXT, NULL);
  END IF;
  RETURN v_result;
END;
$$;

-- -----------------------------------------------------
-- Final submit: re-checks everything and saves the vote atomically.
-- p_votes example: {"president": "<candidate uuid>", "vice_president": "<candidate uuid>"}
-- -----------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_vote(p_full_name TEXT, p_email TEXT, p_phone TEXT, p_votes JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_check JSONB;
  v_blocked TEXT[];
  v_slot TEXT;
  v_candidate_text TEXT;
  v_candidate_id UUID;
  v_candidate_slot TEXT;
  v_voter_id UUID;
  v_rejection JSONB;
BEGIN
  -- Serialise vote submissions so two tabs / double clicks can't race each other
  PERFORM pg_advisory_xact_lock(hashtext('assal_submit_vote'));

  v_check := public.voting_eligibility(p_full_name, p_email, p_phone);
  IF NOT (v_check->>'ok')::BOOLEAN THEN
    PERFORM public.log_vote_attempt(p_full_name, p_email, p_phone,
      CASE v_check->>'code'
        WHEN 'ALREADY_VOTED' THEN 'rejected_already_voted'
        WHEN 'CANDIDATE_NO_POSITIONS' THEN 'rejected_candidate_own_position'
        ELSE 'rejected_invalid'
      END, v_check::TEXT, NULL);
    RETURN v_check;
  END IF;

  SELECT coalesce(array_agg(x), ARRAY[]::TEXT[]) INTO v_blocked
  FROM jsonb_array_elements_text(v_check->'blocked_positions') x;

  IF p_votes IS NULL OR jsonb_typeof(p_votes) <> 'object' OR p_votes = '{}'::JSONB THEN
    RETURN jsonb_build_object('ok', false, 'code', 'NO_VOTES');
  END IF;

  FOR v_slot, v_candidate_text IN SELECT key, value FROM jsonb_each_text(p_votes) LOOP
    v_rejection := NULL;

    IF v_slot NOT IN ('president', 'vice_president') THEN
      v_rejection := jsonb_build_object('ok', false, 'code', 'INVALID_VOTE', 'position', v_slot);
    ELSIF v_slot = ANY (v_blocked) THEN
      v_rejection := jsonb_build_object('ok', false, 'code', 'CANDIDATE_OWN_POSITION', 'position', v_slot,
        'candidate_name', v_check->>'candidate_name');
    ELSE
      BEGIN
        v_candidate_id := v_candidate_text::UUID;
      EXCEPTION WHEN invalid_text_representation THEN
        v_candidate_id := NULL;
      END;
      SELECT position_slot INTO v_candidate_slot FROM public.voting_positions WHERE id = v_candidate_id;
      IF v_candidate_id IS NULL OR v_candidate_slot IS NULL OR v_candidate_slot <> v_slot THEN
        v_rejection := jsonb_build_object('ok', false, 'code', 'INVALID_VOTE', 'position', v_slot);
      END IF;
    END IF;

    IF v_rejection IS NOT NULL THEN
      PERFORM public.log_vote_attempt(p_full_name, p_email, p_phone,
        CASE v_rejection->>'code' WHEN 'CANDIDATE_OWN_POSITION' THEN 'rejected_candidate_own_position' ELSE 'rejected_invalid' END,
        v_rejection::TEXT, NULL);
      RETURN v_rejection;
    END IF;
  END LOOP;

  INSERT INTO public.voters (full_name, email, phone_number)
  VALUES (regexp_replace(btrim(p_full_name), '\s+', ' ', 'g'), lower(btrim(p_email)), btrim(p_phone))
  RETURNING id INTO v_voter_id;

  INSERT INTO public.candidate_rankings (voter_id, candidate_id, position_slot, rank_order, rating)
  SELECT v_voter_id, value::UUID, key, 1, 10
  FROM jsonb_each_text(p_votes);

  PERFORM public.log_vote_attempt(p_full_name, p_email, p_phone, 'success', NULL, v_voter_id);

  RETURN jsonb_build_object('ok', true, 'voter_id', v_voter_id);
EXCEPTION
  WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'code', 'ALREADY_VOTED', 'fields', '[]'::JSONB);
END;
$$;

REVOKE ALL ON FUNCTION public.voting_eligibility(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.log_vote_attempt(TEXT, TEXT, TEXT, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.check_voter_eligibility(TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_vote(TEXT, TEXT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_voter_eligibility(TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_vote(TEXT, TEXT, TEXT, JSONB) TO anon, authenticated;

-- -----------------------------------------------------
-- Realtime: push new votes / candidate changes to the live results instantly
-- -----------------------------------------------------
DO $$
DECLARE t TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;
  FOREACH t IN ARRAY ARRAY['candidate_rankings', 'voting_positions', 'leadership', 'voters', 'voting_schedule'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = t
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

SELECT 'Voting rules installed' AS status;

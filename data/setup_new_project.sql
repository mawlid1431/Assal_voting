-- =====================================================
-- FULL SETUP FOR A NEW SUPABASE PROJECT
-- Schema + RLS policies + triggers + storage bucket + seed data.
-- Paste the whole file into Supabase Dashboard -> SQL Editor -> Run.
-- Safe to re-run: it drops/recreates policies and skips existing seed rows.
-- Then run data/voting_rules.sql (duplicate-vote and candidate rules).
-- =====================================================

-- -----------------------------------------------------
-- Tables
-- -----------------------------------------------------
CREATE TABLE IF NOT EXISTS public.voting_positions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  image_url TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.leadership (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  image_url TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.voters (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone_number TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.candidate_rankings (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  voter_id UUID REFERENCES public.voters(id) ON DELETE CASCADE,
  candidate_id UUID REFERENCES public.voting_positions(id) ON DELETE CASCADE,
  position_slot TEXT NOT NULL, -- 'president' or 'vice_president'
  rank_order INTEGER NOT NULL,
  rating DECIMAL(3,1) CHECK (rating >= 0 AND rating <= 10),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL,
  UNIQUE(voter_id, candidate_id, position_slot)
);

CREATE TABLE IF NOT EXISTS public.voting_history (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  voted_at TIMESTAMP WITH TIME ZONE NOT NULL,
  deleted_at TIMESTAMP WITH TIME ZONE,
  deleted_by TEXT,
  original_voter_id UUID,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE TABLE IF NOT EXISTS public.vote_attempts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  attempt_status TEXT NOT NULL, -- 'success', 'rejected_duplicate_email', 'rejected_duplicate_phone', 'rejected_already_voted'
  rejection_reason TEXT,
  existing_voter_id UUID REFERENCES public.voters(id) ON DELETE SET NULL,
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- -----------------------------------------------------
-- Indexes
-- -----------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_candidate_rankings_voter ON public.candidate_rankings(voter_id);
CREATE INDEX IF NOT EXISTS idx_candidate_rankings_candidate ON public.candidate_rankings(candidate_id);
CREATE INDEX IF NOT EXISTS idx_candidate_rankings_position ON public.candidate_rankings(position_slot);
CREATE INDEX IF NOT EXISTS idx_voters_email ON public.voters(email);
CREATE INDEX IF NOT EXISTS idx_voters_phone ON public.voters(phone_number);

CREATE UNIQUE INDEX IF NOT EXISTS idx_voting_history_email ON public.voting_history(email);
CREATE UNIQUE INDEX IF NOT EXISTS idx_voting_history_phone ON public.voting_history(phone_number);
CREATE INDEX IF NOT EXISTS idx_voting_history_name ON public.voting_history(full_name);
CREATE INDEX IF NOT EXISTS idx_voting_history_voted_at ON public.voting_history(voted_at DESC);

CREATE INDEX IF NOT EXISTS idx_vote_attempts_email ON public.vote_attempts(email);
CREATE INDEX IF NOT EXISTS idx_vote_attempts_phone ON public.vote_attempts(phone_number);
CREATE INDEX IF NOT EXISTS idx_vote_attempts_status ON public.vote_attempts(attempt_status);
CREATE INDEX IF NOT EXISTS idx_vote_attempts_created ON public.vote_attempts(created_at DESC);

-- -----------------------------------------------------
-- Data API access (new projects may not expose public tables by default)
-- -----------------------------------------------------
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;

-- -----------------------------------------------------
-- Row Level Security
-- Public visitors: read candidates/leaders, register as voter, vote, log attempts.
-- Logged-in admins: manage candidates/leaders/images, delete voters, view attempts.
-- -----------------------------------------------------
ALTER TABLE public.voting_positions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leadership ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.candidate_rankings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voting_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vote_attempts ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT policyname, tablename FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('voting_positions','leadership','voters','candidate_rankings','voting_history','vote_attempts')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', r.policyname, r.tablename);
  END LOOP;
END $$;

-- voting_positions
CREATE POLICY "positions_select" ON public.voting_positions FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "positions_insert" ON public.voting_positions FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "positions_update" ON public.voting_positions FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "positions_delete" ON public.voting_positions FOR DELETE TO authenticated USING (true);

-- leadership
CREATE POLICY "leadership_select" ON public.leadership FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "leadership_insert" ON public.leadership FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "leadership_update" ON public.leadership FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "leadership_delete" ON public.leadership FOR DELETE TO authenticated USING (true);

-- voters
CREATE POLICY "voters_select" ON public.voters FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "voters_insert" ON public.voters FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "voters_update" ON public.voters FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "voters_delete" ON public.voters FOR DELETE TO authenticated USING (true);

-- candidate_rankings (the voting flow clears a voter's rankings before inserting)
CREATE POLICY "rankings_select" ON public.candidate_rankings FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "rankings_insert" ON public.candidate_rankings FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "rankings_update" ON public.candidate_rankings FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "rankings_delete" ON public.candidate_rankings FOR DELETE TO anon, authenticated USING (true);

-- voting_history (written only by the triggers below)
CREATE POLICY "voting_history_select" ON public.voting_history FOR SELECT TO anon, authenticated USING (true);

-- vote_attempts
CREATE POLICY "vote_attempts_select" ON public.vote_attempts FOR SELECT TO authenticated USING (true);
CREATE POLICY "vote_attempts_insert" ON public.vote_attempts FOR INSERT TO anon, authenticated WITH CHECK (true);

-- -----------------------------------------------------
-- Voting history triggers (stop deleted voters from voting again)
-- -----------------------------------------------------
CREATE OR REPLACE FUNCTION public.add_voter_to_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.voting_history (full_name, email, phone_number, voted_at, original_voter_id)
  VALUES (NEW.full_name, NEW.email, NEW.phone_number, NEW.created_at, NEW.id)
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_add_voter_to_history ON public.voters;
CREATE TRIGGER trigger_add_voter_to_history
  AFTER INSERT ON public.voters
  FOR EACH ROW EXECUTE FUNCTION public.add_voter_to_history();

CREATE OR REPLACE FUNCTION public.mark_voter_deleted_in_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.voting_history
  SET deleted_at = NOW(),
      deleted_by = COALESCE(auth.jwt() ->> 'email', session_user)
  WHERE email = OLD.email OR phone_number = OLD.phone_number;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trigger_mark_voter_deleted ON public.voters;
CREATE TRIGGER trigger_mark_voter_deleted
  BEFORE DELETE ON public.voters
  FOR EACH ROW EXECUTE FUNCTION public.mark_voter_deleted_in_history();

-- -----------------------------------------------------
-- Admin view of vote attempts
-- -----------------------------------------------------
CREATE OR REPLACE VIEW public.vote_attempts_summary
WITH (security_invoker = true) AS
SELECT
  va.id,
  va.full_name,
  va.email,
  va.phone_number,
  va.attempt_status,
  va.rejection_reason,
  va.created_at,
  v.full_name AS existing_voter_name,
  v.email AS existing_voter_email,
  CASE
    WHEN va.attempt_status = 'success' THEN '✅ Successful'
    WHEN va.attempt_status LIKE 'rejected%' THEN '❌ Rejected'
    ELSE '⚠️ Unknown'
  END AS status_icon
FROM public.vote_attempts va
LEFT JOIN public.voters v ON va.existing_voter_id = v.id
ORDER BY va.created_at DESC;

GRANT SELECT ON public.vote_attempts_summary TO authenticated;

-- -----------------------------------------------------
-- Storage bucket for candidate / leader images
-- -----------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('candidate-images', 'candidate-images', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "candidate_images_select" ON storage.objects;
DROP POLICY IF EXISTS "candidate_images_insert" ON storage.objects;
DROP POLICY IF EXISTS "candidate_images_update" ON storage.objects;
DROP POLICY IF EXISTS "candidate_images_delete" ON storage.objects;

CREATE POLICY "candidate_images_select" ON storage.objects
  FOR SELECT TO anon, authenticated USING (bucket_id = 'candidate-images');
CREATE POLICY "candidate_images_insert" ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (bucket_id = 'candidate-images');
CREATE POLICY "candidate_images_update" ON storage.objects
  FOR UPDATE TO authenticated USING (bucket_id = 'candidate-images');
CREATE POLICY "candidate_images_delete" ON storage.objects
  FOR DELETE TO authenticated USING (bucket_id = 'candidate-images');

-- -----------------------------------------------------
-- Seed data (images can be uploaded later from the admin panel)
-- -----------------------------------------------------
INSERT INTO public.voting_positions (name, role, image_url)
SELECT v.name, v.role, NULL
FROM (VALUES
  ('John Smith', 'President'),
  ('Sarah Johnson', 'Vice President')
) AS v(name, role)
WHERE NOT EXISTS (SELECT 1 FROM public.voting_positions p WHERE p.name = v.name);

INSERT INTO public.leadership (name, role, image_url)
SELECT v.name, v.role, NULL
FROM (VALUES
  ('David Williams', 'Chief Executive Officer'),
  ('Jennifer Martinez', 'Chief Operating Officer'),
  ('Robert Taylor', 'Chief Financial Officer'),
  ('Lisa Anderson', 'Chief Technology Officer')
) AS v(name, role)
WHERE NOT EXISTS (SELECT 1 FROM public.leadership l WHERE l.name = v.name);

-- Make the Data API pick up the new tables immediately
NOTIFY pgrst, 'reload schema';

SELECT 'Setup complete' AS status,
  (SELECT COUNT(*) FROM public.voting_positions) AS voting_positions,
  (SELECT COUNT(*) FROM public.leadership) AS leadership;

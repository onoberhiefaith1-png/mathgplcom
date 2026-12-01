-- NB-9: bridge an MCQ question to an existing Academia activity, and let a
-- Practice activity carry a YouTube link.
-- Idempotent: safe to run more than once. Uses only functions that existed
-- before 20261130120000 (is_org_owner, staff_is_manager, academia_org_of_subject,
-- academia_can_build_subject), so it does not depend on that migration.

-- ── 1. MCQ question  →  Academia activity ─────────────────────────────────
-- One activity per paper question. The student's Solution menu on that
-- question then offers Practice / Play of the activity (the sides listed).
CREATE TABLE IF NOT EXISTS public.academia_mcq_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  paper_id    uuid NOT NULL REFERENCES public.academia_mcq_papers(id) ON DELETE CASCADE,
  question_n  integer NOT NULL CHECK (question_n > 0),
  activity_id uuid NOT NULL REFERENCES public.academia_activities(id) ON DELETE CASCADE,
  sides       text[] NOT NULL DEFAULT ARRAY['practice','play']::text[]
              CHECK (cardinality(sides) > 0 AND sides <@ ARRAY['practice','play']::text[]),
  created_by  uuid DEFAULT auth.uid(),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (paper_id, question_n)
);
CREATE INDEX IF NOT EXISTS academia_mcq_links_activity_idx ON public.academia_mcq_links(activity_id);

ALTER TABLE public.academia_mcq_links ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.academia_mcq_links TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.academia_mcq_links TO authenticated;

-- Read: whoever can see both the paper and the activity (their own RLS
-- decides, so this mirrors academia_mcq_papers / academia_activities reads).
DROP POLICY IF EXISTS "read mcq links" ON public.academia_mcq_links;
CREATE POLICY "read mcq links" ON public.academia_mcq_links FOR SELECT TO anon, authenticated USING (
  EXISTS (SELECT 1 FROM public.academia_mcq_papers p WHERE p.id = academia_mcq_links.paper_id)
  AND EXISTS (SELECT 1 FROM public.academia_activities a WHERE a.id = academia_mcq_links.activity_id)
);

-- Write: a teacher who builds the paper's subject (as for MCQ items), or the
-- school owner / admin / manager; the activity must be one they can see.
DROP POLICY IF EXISTS "build mcq links" ON public.academia_mcq_links;
CREATE POLICY "build mcq links" ON public.academia_mcq_links FOR ALL TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.academia_mcq_papers p
    WHERE p.id = academia_mcq_links.paper_id
      AND (
        public.academia_can_build_subject(p.subject_id)
        OR COALESCE(public.is_org_owner(public.academia_org_of_subject(p.subject_id)), false)
        OR COALESCE(public.staff_is_manager(public.academia_org_of_subject(p.subject_id)), false)
      )
  )
) WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.academia_mcq_papers p
    WHERE p.id = academia_mcq_links.paper_id
      AND (
        public.academia_can_build_subject(p.subject_id)
        OR COALESCE(public.is_org_owner(public.academia_org_of_subject(p.subject_id)), false)
        OR COALESCE(public.staff_is_manager(public.academia_org_of_subject(p.subject_id)), false)
      )
  )
  AND EXISTS (SELECT 1 FROM public.academia_activities a WHERE a.id = academia_mcq_links.activity_id)
  AND (created_by IS NULL OR created_by = auth.uid())
);

COMMENT ON TABLE public.academia_mcq_links IS
  'NB-9: one MCQ paper question linked to an Academia activity; the Solution menu offers its Practice/Play.';

-- ── 2. Practice YouTube link ───────────────────────────────────────────────
-- Practice only (never Play). Stored as the normalised embed address.
ALTER TABLE public.academia_activities ADD COLUMN IF NOT EXISTS practice_youtube_url text;
ALTER TABLE public.academia_activities DROP CONSTRAINT IF EXISTS academia_activities_practice_youtube_url_check;
ALTER TABLE public.academia_activities ADD CONSTRAINT academia_activities_practice_youtube_url_check
  CHECK (practice_youtube_url IS NULL OR practice_youtube_url ~ '^https://www\.youtube\.com/embed/[A-Za-z0-9_-]{6,}$');

NOTIFY pgrst, 'reload schema';

-- NB-9: bridge an MCQ question to an existing Academia activity, and let a
-- Practice activity carry a YouTube link.
-- Idempotent: safe to run more than once. Uses only functions that existed
-- before 20261130120000 (is_org_owner, staff_is_manager, academia_org_of_subject,
-- academia_org_of_session), so it does not depend on that migration.
-- Until it is applied the app keeps links on the paper's own question JSON.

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

-- Who may link (NB-9 rules; the app shows the same rules):
-- * the school admin (owner, admin or manager of the paper's school) may link
--   any activity of the school to any MCQ set of the school, and change or
--   remove any link;
-- * a teacher may link only an activity they created into an MCQ set they
--   created, and change or remove only the links they made.
CREATE OR REPLACE FUNCTION public.academia_mcq_link_is_school_admin(_paper uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.academia_mcq_papers p
    WHERE p.id = _paper
      AND (
        COALESCE(public.is_org_owner(public.academia_org_of_subject(p.subject_id)), false)
        OR COALESCE(public.staff_is_manager(public.academia_org_of_subject(p.subject_id)), false)
      )
  )
$$;
REVOKE ALL ON FUNCTION public.academia_mcq_link_is_school_admin(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.academia_mcq_link_is_school_admin(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.academia_mcq_link_allowed(_paper uuid, _activity uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT
    -- the activity and the paper belong to the same school
    public.academia_org_of_session((SELECT a.session_id FROM public.academia_activities a WHERE a.id = _activity))
      = (SELECT public.academia_org_of_subject(p.subject_id) FROM public.academia_mcq_papers p WHERE p.id = _paper)
    AND (
      public.academia_mcq_link_is_school_admin(_paper)
      OR (
        EXISTS (SELECT 1 FROM public.academia_mcq_papers p WHERE p.id = _paper AND p.created_by = auth.uid())
        AND EXISTS (SELECT 1 FROM public.academia_activities a WHERE a.id = _activity AND a.created_by = auth.uid())
      )
    )
$$;
REVOKE ALL ON FUNCTION public.academia_mcq_link_allowed(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.academia_mcq_link_allowed(uuid, uuid) TO authenticated;

DROP POLICY IF EXISTS "build mcq links" ON public.academia_mcq_links;
DROP POLICY IF EXISTS "add mcq links" ON public.academia_mcq_links;
DROP POLICY IF EXISTS "change own mcq links" ON public.academia_mcq_links;
DROP POLICY IF EXISTS "remove own mcq links" ON public.academia_mcq_links;

CREATE POLICY "add mcq links" ON public.academia_mcq_links FOR INSERT TO authenticated
  WITH CHECK (
    public.academia_mcq_link_allowed(paper_id, activity_id)
    AND (created_by IS NULL OR created_by = auth.uid())
  );

-- Change: the link's creator (still allowed on the new pair) or a school admin.
CREATE POLICY "change own mcq links" ON public.academia_mcq_links FOR UPDATE TO authenticated
  USING (created_by = auth.uid() OR public.academia_mcq_link_is_school_admin(paper_id))
  WITH CHECK (public.academia_mcq_link_allowed(paper_id, activity_id));

CREATE POLICY "remove own mcq links" ON public.academia_mcq_links FOR DELETE TO authenticated
  USING (created_by = auth.uid() OR public.academia_mcq_link_is_school_admin(paper_id));

COMMENT ON TABLE public.academia_mcq_links IS
  'NB-9: one MCQ paper question linked to an Academia activity; the Solution menu offers its Practice/Play.';

-- ── 2. Practice YouTube link ───────────────────────────────────────────────
-- Practice only (never Play). Stored as the normalised embed address.
ALTER TABLE public.academia_activities ADD COLUMN IF NOT EXISTS practice_youtube_url text;
ALTER TABLE public.academia_activities DROP CONSTRAINT IF EXISTS academia_activities_practice_youtube_url_check;
ALTER TABLE public.academia_activities ADD CONSTRAINT academia_activities_practice_youtube_url_check
  -- A Practice link: a YouTube or Vimeo player address, or a direct https video file.
  CHECK (practice_youtube_url IS NULL OR practice_youtube_url ~ '^(https://www\.youtube\.com/embed/[A-Za-z0-9_-]{6,}|https://player\.vimeo\.com/video/[0-9]{5,}|https://[^[:space:]]+\.(mp4|webm|ogg|ogv|m4v|mov)([?#][^[:space:]]*)?)$');

NOTIFY pgrst, 'reload schema';

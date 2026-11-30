-- Academia is public; editing belongs to the creator and the school.
--
-- VIEW: anyone signed in can view and use everything in every Academia
-- (classes, subjects, topics, subtopics, sessions, activities, MCQ items),
-- by any route: Academia itself, the classroom Smartboard, a connected
-- workspace. Before this, a private Academia was visible only to the school
-- owner and workspace members, so items failed to open for anyone else.
-- Every existing "view …" policy reads academia_can_view_org, so redefining
-- it opens them all; the policies themselves are unchanged.
--
-- EDIT: the item's creator, plus the school editors: the school owner, the
-- school admin (active 'school' membership) and the school manager
-- (staff_roles). Before this only the owner and the creator could edit, and
-- MCQ items only an assigned subject teacher. Other teachers still view
-- everything and edit only what they created. INSERT stays open to assigned
-- subject teachers as before, and now also to the school editors.
--
-- Keeps 20261117120000_academia_owner_or_creator_write.sql (created_by
-- triggers, NULL created_by = school editors only, reorder contract) and
-- 20261117180000_academia_duplicate_owner_or_creator.sql (duplicate RPC);
-- only the authority checks change from is_org_owner to
-- academia_is_school_editor.
--
-- Idempotent: safe to re-run.
-- NOT APPLIED BY THE APP: this file must be run on the project database
-- before the new view/edit rules take effect in production.

-- ── Who may view ────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.academia_can_view_org(_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL
      OR is_org_owner(_org)
      OR is_workspace_member(_org)
      OR EXISTS (SELECT 1 FROM academia WHERE org_id = _org AND visibility = 'public')
$$;

-- ── Who may edit everything in a school's Academia ─────────────────────────
-- staff_is_manager is true for the owner, the school admin and a manager.
CREATE OR REPLACE FUNCTION public.academia_is_school_editor(_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _org IS NOT NULL AND (
    COALESCE(public.is_org_owner(_org), false)
    OR COALESCE(public.staff_is_manager(_org), false)
  )
$$;
REVOKE ALL ON FUNCTION public.academia_is_school_editor(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.academia_is_school_editor(uuid) TO authenticated;
COMMENT ON FUNCTION public.academia_is_school_editor(uuid) IS
  'School owner, school admin or school manager: may edit every Academia item of the school.';

CREATE OR REPLACE FUNCTION public.academia_can_manage_session(_session uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.academia_is_school_editor(public.academia_org_of_session(_session))
      OR EXISTS (
        SELECT 1 FROM public.academia_sessions s
        WHERE s.id = _session AND s.created_by = auth.uid()
      )
$$;
CREATE OR REPLACE FUNCTION public.academia_can_manage_activity(_activity uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.academia_activities a
    JOIN public.academia_sessions s ON s.id = a.session_id
    WHERE a.id = _activity
      AND (
        public.academia_is_school_editor(public.academia_org_of_session(a.session_id))
        OR a.created_by = auth.uid()
        OR s.created_by = auth.uid()
      )
  )
$$;
REVOKE ALL ON FUNCTION public.academia_can_manage_session(uuid), public.academia_can_manage_activity(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.academia_can_manage_session(uuid), public.academia_can_manage_activity(uuid) TO authenticated;
COMMENT ON FUNCTION public.academia_can_manage_session(uuid) IS
  'True for the school owner, admin or manager, or the teacher who created the session (NULL created_by is school editors only).';
COMMENT ON FUNCTION public.academia_can_manage_activity(uuid) IS
  'True for the school owner, admin or manager, the activity creator, or the teacher who created the parent session.';

-- ── Classes, subjects and subject teachers: the school editors ─────────────
DROP POLICY IF EXISTS "school manages classes" ON public.academia_classes;
CREATE POLICY "school manages classes" ON public.academia_classes FOR ALL TO authenticated
  USING (public.academia_is_school_editor((SELECT org_id FROM public.academia WHERE id = academia_id)))
  WITH CHECK (public.academia_is_school_editor((SELECT org_id FROM public.academia WHERE id = academia_id)));

DROP POLICY IF EXISTS "school manages subjects" ON public.academia_subjects;
CREATE POLICY "school manages subjects" ON public.academia_subjects FOR ALL TO authenticated
  USING (public.academia_is_school_editor(public.academia_org_of_class(class_id)))
  WITH CHECK (public.academia_is_school_editor(public.academia_org_of_class(class_id)));

DROP POLICY IF EXISTS "school assigns teachers" ON public.academia_subject_teachers;
CREATE POLICY "school assigns teachers" ON public.academia_subject_teachers FOR ALL TO authenticated
  USING (public.academia_is_school_editor(public.academia_org_of_subject(subject_id)))
  WITH CHECK (public.academia_is_school_editor(public.academia_org_of_subject(subject_id)));

-- ── Topics ─────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "teachers or owner insert topics" ON public.academia_topics;
DROP POLICY IF EXISTS "owner or creator update topics" ON public.academia_topics;
DROP POLICY IF EXISTS "owner or creator delete topics" ON public.academia_topics;
CREATE POLICY "teachers or owner insert topics" ON public.academia_topics
  FOR INSERT TO authenticated
  WITH CHECK (
    (public.academia_can_build_subject(subject_id) OR public.academia_is_school_editor(public.academia_org_of_subject(subject_id)))
    AND (created_by IS NULL OR created_by = auth.uid())
  );
CREATE POLICY "owner or creator update topics" ON public.academia_topics
  FOR UPDATE TO authenticated
  USING (public.academia_is_school_editor(public.academia_org_of_subject(subject_id)) OR created_by = auth.uid())
  WITH CHECK (public.academia_is_school_editor(public.academia_org_of_subject(subject_id)) OR created_by = auth.uid());
CREATE POLICY "owner or creator delete topics" ON public.academia_topics
  FOR DELETE TO authenticated
  USING (public.academia_is_school_editor(public.academia_org_of_subject(subject_id)) OR created_by = auth.uid());

-- ── Subtopics ──────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "teachers or owner insert subtopics" ON public.academia_subtopics;
DROP POLICY IF EXISTS "owner or creator update subtopics" ON public.academia_subtopics;
DROP POLICY IF EXISTS "owner or creator delete subtopics" ON public.academia_subtopics;
CREATE POLICY "teachers or owner insert subtopics" ON public.academia_subtopics
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      public.academia_can_build_subject((SELECT subject_id FROM public.academia_topics WHERE id = topic_id))
      OR public.academia_is_school_editor(public.academia_org_of_subject((SELECT subject_id FROM public.academia_topics WHERE id = topic_id)))
    )
    AND (created_by IS NULL OR created_by = auth.uid())
  );
CREATE POLICY "owner or creator update subtopics" ON public.academia_subtopics
  FOR UPDATE TO authenticated
  USING (
    public.academia_is_school_editor(public.academia_org_of_subject((SELECT subject_id FROM public.academia_topics WHERE id = topic_id)))
    OR created_by = auth.uid()
  )
  WITH CHECK (
    public.academia_is_school_editor(public.academia_org_of_subject((SELECT subject_id FROM public.academia_topics WHERE id = topic_id)))
    OR created_by = auth.uid()
  );
CREATE POLICY "owner or creator delete subtopics" ON public.academia_subtopics
  FOR DELETE TO authenticated
  USING (
    public.academia_is_school_editor(public.academia_org_of_subject((SELECT subject_id FROM public.academia_topics WHERE id = topic_id)))
    OR created_by = auth.uid()
  );

-- ── Sessions (update/delete read academia_can_manage_session, redefined above)
DROP POLICY IF EXISTS "teachers or owner insert sessions" ON public.academia_sessions;
CREATE POLICY "teachers or owner insert sessions" ON public.academia_sessions
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      public.academia_can_build_subject(public.academia_subject_of_subtopic(subtopic_id))
      OR public.academia_is_school_editor(public.academia_org_of_subject(public.academia_subject_of_subtopic(subtopic_id)))
    )
    AND (created_by IS NULL OR created_by = auth.uid())
  );

-- ── Activities (update/delete read academia_can_manage_activity) ───────────
DROP POLICY IF EXISTS "teachers or owner insert activities" ON public.academia_activities;
CREATE POLICY "teachers or owner insert activities" ON public.academia_activities
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      public.academia_can_build_subject(public.academia_subject_of_session(session_id))
      OR public.academia_is_school_editor(public.academia_org_of_session(session_id))
    )
    AND (created_by IS NULL OR created_by = auth.uid())
  );

-- ── MCQ items: an assigned subject teacher (as before), or whoever may
-- manage the activity (its creator, the session creator, the school editors).
DROP POLICY IF EXISTS "build mcq items" ON public.academia_mcq_items;
CREATE POLICY "build mcq items" ON public.academia_mcq_items FOR ALL TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.academia_activities a
    WHERE a.id = academia_mcq_items.activity_id
      AND (
        public.academia_can_build_subject(public.academia_subject_of_session(a.session_id))
        OR public.academia_can_manage_activity(a.id)
      )
  )
) WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.academia_activities a
    WHERE a.id = academia_mcq_items.activity_id
      AND (
        public.academia_can_build_subject(public.academia_subject_of_session(a.session_id))
        OR public.academia_can_manage_activity(a.id)
      )
  )
);

-- ── Duplicate: the school editors, or the creator of a topic/subtopic/session
CREATE OR REPLACE FUNCTION public.academia_can_duplicate_item(_kind text, _org uuid, _created_by uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT COALESCE(public.academia_is_school_editor(_org), false)
      OR (
        _kind IN ('topic', 'subtopic', 'session')
        AND _created_by IS NOT NULL
        AND _created_by = auth.uid()
      );
$$;
REVOKE ALL ON FUNCTION public.academia_can_duplicate_item(text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.academia_can_duplicate_item(text, uuid, uuid) TO authenticated;

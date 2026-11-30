import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { syncDocumentToNotebook } from "@/lib/lessonnotes/syncDocumentToNotebook";
import { loadNotebookStructureRows } from "@/lib/lessonnotes/loadNotebookStructure";
import { repairDocumentMath } from "@/lib/lessonnotes/aiToNodes";
import { withTimeout } from "@/lib/async/withTimeout";
import { resilient, friendlyMessage } from "@/lib/net/resilient";
import { writeLocalDraft, markLocalDraftSynced } from "@/lib/lessonnotes/localDraft";
import { shouldWriteLiveNotebook } from "@/lib/lessonnotes/subtopicDocuments";
import { docHasContent } from "@/lib/lessonnotes/subtopics";
import {
  createDocWriteQueue,
  shouldPublishOpenedSnapshot,
  type DocWrite,
} from "@/lib/lessonnotes/documentPersistence";
import type { SaveState } from "@/components/common/SaveStatusPill";

export type SectionKind =
  | "introduction"
  | "explanation"
  | "example"
  | "exercise"
  | "classwork"
  | "homework"
  | "summary";

export type BlockKind = "problem" | "solution" | "reasoning" | "text";

export interface NotebookRow {
  id: string;
  /** Account that owns this note. Only the owner may write to it. */
  owner_id?: string | null;
  title: string | null;
  teacher: string;
  class_name: string;
  session: string;
  subject: string;
  subtopic: string;
  color_index: number;
  /** Word-style document body (ProseMirror JSON). When non-null, the editor renders document mode. */
  document_json: any | null;
  /** Private companion page belonging to this lesson note (ProseMirror JSON). */
  companion_json?: any | null;
  paper_style: string;
  paper_size: string;
  page_extra_mm?: number;
  zoom: number;
}


export interface BlockRow {
  id: string;
  section_id: string;
  subsection_id: string | null;
  kind: BlockKind;
  content_ascii: string;
  order_index: number;
  /** Objects (tables, diagrams, charts, 3D scenes) captured with this block.
   *  Shape: { objects: SolutionObject[] }. */
  content_json?: any | null;
}

export interface SubsectionRow {
  id: string;
  section_id: string;
  order_index: number;
  blocks: BlockRow[];
  /** Pre-decomposed floating fragments from Lesson Notes (per line). */
  floating_lines?: any[] | null;
  /** Compiled floating bucket (Master + View) from Lesson Notes. */
  floating_bucket?: any | null;
  /** Teacher highlight/notebook pairing metadata from Floating Prep. */
  floating_highlights?: any[] | null;
}

export interface SectionRow {
  id: string;
  notebook_id: string;
  kind: SectionKind;
  title: string | null;
  order_index: number;
  subsections: SubsectionRow[];
  // Intro/explanation/summary use loose "text" blocks (not subsections)
  loose: BlockRow[];
}

export const SECTION_LABEL: Record<SectionKind, string> = {
  introduction: "Introduction",
  explanation: "Explanation",
  example: "Example",
  exercise: "Exercise",
  classwork: "Classwork",
  homework: "Homework",
  summary: "Summary",
};

const NUMBERED_KINDS: SectionKind[] = ["example", "exercise", "classwork", "homework"];
export const isNumberedKind = (k: SectionKind) => NUMBERED_KINDS.includes(k);

// The on-open Lesson-Note → Smartboard sync DELETES and RECREATES the
// notebook_sections/subsections rows (new IDs every run). When two hook
// instances (Smartboard + Presenter Preview) each ran their own sync,
// they raced each other and each side ended up holding a DIFFERENT
// generation of section IDs — so the preview's items could never be
// found among the board's beats ("work / no work"). Share ONE sync per
// notebook per session and have every instance reload after it settles
// so all consumers converge on the same generation of IDs.
const onOpenSyncPromises = new Map<string, Promise<unknown>>();


export function useNotebook(notebookId: string | undefined) {
  const [notebook, setNotebook] = useState<NotebookRow | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [sections, setSections] = useState<SectionRow[]>([]);
  const [loading, setLoading] = useState(true);
  // The legacy Smartboard tables load in the background — the editor only
  // needs the notebooks row to open, so it must never wait for them.
  const [structureLoaded, setStructureLoaded] = useState(false);
  /** Set when the sections could not be read (e.g. a database timeout). */
  const [structureError, setStructureError] = useState<string | null>(null);

  // A note can be OPENED by people who only have read access (shared class
  // member, Community viewer, school owner). Every write path below must stay
  // silent for them — otherwise merely opening a shared note fires blocked
  // writes and the editor shows "Could not add section" errors.
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const authReadyRef = useRef(false);
  // Document accepted by the teacher before we know they own the note. Published
  // once auth resolves, instead of being dropped as a false "read-only" save.
  const heldDocRef = useRef<any>(undefined);
  // Bumped on every real save. Open-time repair/migration capture the value
  // they saw and must not publish once it has moved.
  const docRevision = useRef(0);
  const latestDocRef = useRef<any>(undefined);
  const notebookIdRef = useRef(notebookId);
  notebookIdRef.current = notebookId;
  const enqueueDocWrite = useRef(
    createDocWriteQueue(async (json) => {
      const id = notebookIdRef.current;
      if (!id) return;
      await resilient(async () => {
        const { error } = await supabase.from("notebooks").update({ document_json: json } as any).eq("id", id);
        if (error) throw error;
      }, { attempts: 3, timeoutMs: 15_000 });
    }, (job: DocWrite) => job.revision === docRevision.current),
  ).current;
  useEffect(() => {
    let alive = true;
    supabase.auth.getUser().then(({ data }) => {
      if (!alive) return;
      authReadyRef.current = true;
      setViewerId(data.user?.id ?? null);
      setAuthReady(true);
    });
    return () => { alive = false; };
  }, []);
  const canEdit = !!notebook && !!viewerId && notebook.owner_id === viewerId;
  const canEditRef = useRef(false);
  canEditRef.current = canEdit;
  /** Guard for every mutating callback. Returns false (and warns once) when read-only. */
  const readOnlyBlocked = useRef(false);
  const guardWrite = useCallback(() => {
    if (canEditRef.current) return true;
    if (!readOnlyBlocked.current) {
      readOnlyBlocked.current = true;
      toast({
        title: "This lesson note is read-only",
        description: "You're viewing someone else's note. Make a copy to edit it.",
      });
    }
    return false;
  }, []);


  /** The three legacy structure queries (Smartboard tables). Background work. */
  const loadStructure = useCallback(async () => {
    if (!notebookId) return;
    let rows: Awaited<ReturnType<typeof loadNotebookStructureRows>>;
    try {
      rows = await loadNotebookStructureRows(supabase, notebookId);
    } catch (error) {
      // Never turn a failed read into an empty lesson: the Smartboard shows
      // the error, and nothing is migrated or rebuilt from missing rows.
      console.warn("[useNotebook] lesson structure failed to load", error);
      setStructureError(error instanceof Error ? error.message : "Could not load the lesson sections");
      return;
    }
    setStructureError(null);
    const { sections: secs, subsections: subs, blocks: blks } = rows;

    const subBySection = new Map<string, SubsectionRow[]>();
    (subs ?? []).forEach((s: any) => {
      const arr = subBySection.get(s.section_id) ?? [];
      arr.push({
        id: s.id,
        section_id: s.section_id,
        order_index: s.order_index,
        blocks: [],
        floating_lines: s.floating_lines ?? null,
        floating_bucket: s.floating_bucket ?? null,
        floating_highlights: s.floating_highlights ?? null,
      });
      subBySection.set(s.section_id, arr);
    });

    const blockBySub = new Map<string, BlockRow[]>();
    const looseBySection = new Map<string, BlockRow[]>();
    (blks ?? []).forEach((b: any) => {
      const row: BlockRow = {
        id: b.id,
        section_id: b.section_id,
        subsection_id: b.subsection_id,
        kind: b.kind,
        content_ascii: b.content_ascii ?? "",
        // Objects (diagrams, tables, charts, 3D scenes) live here. Without it
        // the Smartboard would never see any lesson-note object.
        content_json: b.content_json ?? null,
        order_index: b.order_index,
      };

      if (b.subsection_id) {
        const arr = blockBySub.get(b.subsection_id) ?? [];
        arr.push(row);
        blockBySub.set(b.subsection_id, arr);
      } else {
        const arr = looseBySection.get(b.section_id) ?? [];
        arr.push(row);
        looseBySection.set(b.section_id, arr);
      }
    });

    const built: SectionRow[] = (secs ?? []).map((s: any) => ({
      id: s.id,
      notebook_id: s.notebook_id,
      kind: s.kind,
      title: s.title,
      order_index: s.order_index,
      loose: looseBySection.get(s.id) ?? [],
      subsections: (subBySection.get(s.id) ?? []).map((ss) => ({
        ...ss,
        blocks: blockBySub.get(ss.id) ?? [],
      })),
    }));
    setSections(built);
    setStructureLoaded(true);
  }, [notebookId, guardWrite]);

  const reload = useCallback(async () => {
    if (!notebookId) return;
    const { data: nb, error: nbErr } = await supabase
      .from("notebooks")
      .select("*")
      .eq("id", notebookId)
      .maybeSingle();
    if (nbErr || !nb) {
      toast({ title: "Notebook not found", variant: "destructive" });
      setLoading(false);
      return;
    }
    setNotebook(nb as NotebookRow);
    // Open the editor now; the Smartboard tables catch up in the background.
    setLoading(false);
    await loadStructure();
  }, [notebookId, loadStructure]);

  useEffect(() => {
    reload();
  }, [reload, guardWrite]);


  // Auto-migrate any legacy notebook to document mode on open so there's
  // only one editor. Runs once per load, after sections have been built.
  // Also runs a one-time Lesson-Note → Smartboard sync so the legacy tables
  // the Smartboard reads from always match what's in the document.
  const migratedRef = useRef(false);
  const syncedOnOpenRef = useRef<string | null>(null);
  useEffect(() => {
    if (!notebook || loading) return;
    // Read-only viewers never repair, migrate or re-sync the note.
    if (!canEdit) return;
    // One-time repair + sync of existing doc on first open — shared
    // across ALL hook instances (see onOpenSyncPromises above). Every
    // instance reloads once the single sync settles so the Smartboard
    // and the Presenter Preview hold the SAME section/subsection IDs.
    if (notebook.document_json && syncedOnOpenRef.current !== notebook.id) {
      syncedOnOpenRef.current = notebook.id;
      const notebookId2 = notebook.id;
      const sourceDoc = notebook.document_json;
      const revisionAtOpen = docRevision.current;
      if (latestDocRef.current === undefined) latestDocRef.current = sourceDoc;
      // The rebuild of the Smartboard tables is heavy, so it waits until the
      // editor has painted and the browser is idle — opening the note must
      // never queue behind it. The callback closes over the document from
      // THIS moment. If Accept saved a newer note before it runs, that
      // snapshot must not be written back.
      const runOnOpenSync = () => {
        if (docRevision.current !== revisionAtOpen) return;
        const live = latestDocRef.current ?? sourceDoc;
        // Repair raw-LaTeX paragraphs written before the brace-aware tokenizer
        // existed so the lesson note renders math the same way AI Edit does.
        const { doc: repaired, changed } = repairDocumentMath(sourceDoc);
        const snapshot = changed ? repaired : sourceDoc;
        const publish = shouldPublishOpenedSnapshot(revisionAtOpen, docRevision.current, live, snapshot);
        if (publish && changed) {
          latestDocRef.current = repaired;
          setNotebook((prev) => prev && prev.id === notebookId2 ? { ...prev, document_json: repaired } : prev);
          void enqueueDocWrite({ json: repaired, revision: revisionAtOpen });
        }
        // Sync the document that is actually current. A refused snapshot must
        // not rebuild the Smartboard from the note as it looked at open.
        const docForSync = publish ? snapshot : live;
        let syncP = onOpenSyncPromises.get(notebookId2);
        if (!syncP) {
          syncP = withTimeout(
            syncDocumentToNotebook(notebookId2, docForSync),
            20_000,
            "Notebook synchronization timed out",
          ).catch((e) => {
            // eslint-disable-next-line no-console
            console.warn("[syncDocumentToNotebook on open] failed:", e);
          });
          onOpenSyncPromises.set(notebookId2, syncP);
        }
        // Silent refresh of the legacy tables only — the open editor keeps
        // its document and never flashes a loading state.
        void syncP.then(() => loadStructure());
      };
      const idle = (globalThis as any).requestIdleCallback as
        | ((cb: () => void, opts?: { timeout: number }) => number)
        | undefined;
      if (idle) idle(runOnOpenSync, { timeout: 3000 });
      else setTimeout(runOnOpenSync, 800);
    }
    if (notebook.document_json) { migratedRef.current = true; return; }
    if (!structureLoaded) return;
    if (migratedRef.current) return;
    migratedRef.current = true;

    // Build a ProseMirror doc from existing blocks (or seed an empty one).
    const blocks: any[] = [];
    sections.forEach((sec) => {
      blocks.push({
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: SECTION_LABEL[sec.kind] + (sec.title ? `: ${sec.title}` : "") }],
      });
      sec.loose.forEach((b) => {
        (b.content_ascii || "").split("\n").forEach((ln) => {
          blocks.push({ type: "paragraph", content: ln ? [{ type: "text", text: ln }] : [] });
        });
      });
      sec.subsections.forEach((ss, idx) => {
        if (sec.subsections.length > 1) {
          blocks.push({
            type: "heading", attrs: { level: 3 },
            content: [{ type: "text", text: `${SECTION_LABEL[sec.kind]} ${idx + 1}` }],
          });
        }
        ss.blocks.forEach((b) => {
          if (b.kind !== "text") {
            blocks.push({
              type: "paragraph",
              content: [{ type: "text", marks: [{ type: "bold" }], text: b.kind.charAt(0).toUpperCase() + b.kind.slice(1) + ": " }],
            });
          }
          (b.content_ascii || "").split("\n").forEach((ln) => {
            blocks.push({ type: "paragraph", content: ln ? [{ type: "text", text: ln }] : [] });
          });
        });
      });
    });
    if (blocks.length === 0) blocks.push({ type: "paragraph" });
    const doc = { type: "doc", content: blocks };
    const live = latestDocRef.current ?? heldDocRef.current;
    // An empty shell is not a migration. Publishing it used to replace a
    // lesson the teacher had just accepted (the save was still in flight, or
    // this UPDATE completed after it) and the editor wiped the page.
    if (!docHasContent(doc) || !shouldPublishOpenedSnapshot(0, docRevision.current, live, doc)) return;
    latestDocRef.current = doc;
    setNotebook((prev) => prev ? { ...prev, document_json: doc } : prev);
    void enqueueDocWrite({ json: doc, revision: docRevision.current });
    // Newly-migrated doc — sync immediately too.
    syncDocumentToNotebook(notebook.id, doc).catch(() => { /* noop */ });
  }, [notebook, sections, loading, structureLoaded, canEdit]);


  const addSection = useCallback(
    async (kind: SectionKind) => {
      if (!notebookId) return;
      if (!guardWrite()) return;
      const order_index = sections.length;
      const { data, error } = await supabase
        .from("notebook_sections")
        .insert({ notebook_id: notebookId, kind, order_index })
        .select()
        .single();
      if (error || !data) {
        toast({ title: "Could not add section", variant: "destructive" });
        return;
      }
      if (isNumberedKind(kind)) {
        // seed first subsection
        const { data: sub } = await supabase
          .from("notebook_subsections")
          .insert({ section_id: data.id, order_index: 0 })
          .select()
          .single();
        if (sub) {
          await supabase.from("notebook_blocks").insert([
            { section_id: data.id, subsection_id: sub.id, kind: "problem", order_index: 0 },
            { section_id: data.id, subsection_id: sub.id, kind: "solution", order_index: 1 },
            { section_id: data.id, subsection_id: sub.id, kind: "reasoning", order_index: 2 },
          ]);
        }
      } else {
        await supabase
          .from("notebook_blocks")
          .insert({ section_id: data.id, kind: "text", order_index: 0 });
      }
      await reload();
    },
    [notebookId, sections.length, reload, guardWrite],
  );

  const addSubsection = useCallback(
    async (sectionId: string) => {
      const sec = sections.find((s) => s.id === sectionId);
      if (!sec) return;
      const order_index = sec.subsections.length;
      if (!guardWrite()) return;
      const { data: sub, error } = await supabase
        .from("notebook_subsections")
        .insert({ section_id: sectionId, order_index })
        .select()
        .single();
      if (error || !sub) {
        toast({ title: "Could not add subsection", variant: "destructive" });
        return;
      }
      await supabase.from("notebook_blocks").insert([
        { section_id: sectionId, subsection_id: sub.id, kind: "problem", order_index: 0 },
        { section_id: sectionId, subsection_id: sub.id, kind: "solution", order_index: 1 },
        { section_id: sectionId, subsection_id: sub.id, kind: "reasoning", order_index: 2 },
      ]);
      await reload();
    },
    [sections, reload, guardWrite],
  );

  /**
   * Append a free-text loose block to the end of the document. If no section
   * exists yet, create a default `explanation` section first. Returns the new
   * block id so the caller can focus it.
   */
  const appendTextBlock = useCallback(async (): Promise<string | null> => {
    if (!notebookId) return null;
    if (!guardWrite()) return null;
    let targetSectionId = sections.length > 0 ? sections[sections.length - 1].id : null;
    if (!targetSectionId) {
      const { data: secData, error: secErr } = await supabase
        .from("notebook_sections")
        .insert({ notebook_id: notebookId, kind: "explanation", order_index: 0 })
        .select()
        .single();
      if (secErr || !secData) {
        toast({ title: "Could not add line", variant: "destructive" });
        return null;
      }
      targetSectionId = secData.id;
    }
    // Compute next order_index across loose blocks in that section.
    const lastSec = sections.find((s) => s.id === targetSectionId);
    const looseCount = lastSec?.loose.length ?? 0;
    const { data, error } = await supabase
      .from("notebook_blocks")
      .insert({ section_id: targetSectionId, kind: "text", order_index: 1000 + looseCount })
      .select()
      .single();
    if (error || !data) {
      toast({ title: "Could not add line", variant: "destructive" });
      return null;
    }
    await reload();
    return data.id as string;
  }, [notebookId, sections, reload, guardWrite]);


  const deleteSection = useCallback(
    async (sectionId: string) => {
      if (!guardWrite()) return;
      await supabase.from("notebook_sections").delete().eq("id", sectionId);
      await reload();
    },
    [reload, guardWrite],
  );

  const deleteSubsection = useCallback(
    async (subsectionId: string) => {
      if (!guardWrite()) return;
      await supabase.from("notebook_subsections").delete().eq("id", subsectionId);
      await reload();
    },
    [reload, guardWrite],
  );

  // local optimistic update of block text
  const updateBlockLocal = useCallback((blockId: string, ascii: string) => {
    setSections((prev) =>
      prev.map((sec) => ({
        ...sec,
        loose: sec.loose.map((b) => (b.id === blockId ? { ...b, content_ascii: ascii } : b)),
        subsections: sec.subsections.map((ss) => ({
          ...ss,
          blocks: ss.blocks.map((b) => (b.id === blockId ? { ...b, content_ascii: ascii } : b)),
        })),
      })),
    );
  }, []);

  const updateNotebook = useCallback(
    async (patch: Partial<Pick<NotebookRow, "title" | "subject" | "subtopic" | "class_name" | "teacher" | "session">>) => {
      if (!notebookId) return;
      if (!guardWrite()) return;
      setNotebook((prev) => (prev ? { ...prev, ...patch } : prev));
      const { error } = await supabase.from("notebooks").update(patch).eq("id", notebookId);
      if (error) toast({ title: "Could not save notebook", variant: "destructive" });
    },
    [notebookId, guardWrite],
  );

  const updateBlockContent = useCallback(async (blockId: string, ascii: string) => {
    if (!guardWrite()) return;
    setSections((prev) =>
      prev.map((sec) => ({
        ...sec,
        loose: sec.loose.map((b) => (b.id === blockId ? { ...b, content_ascii: ascii } : b)),
        subsections: sec.subsections.map((ss) => ({
          ...ss,
          blocks: ss.blocks.map((b) => (b.id === blockId ? { ...b, content_ascii: ascii } : b)),
        })),
      })),
    );
    await supabase.from("notebook_blocks").update({ content_ascii: ascii }).eq("id", blockId);
  }, []);

  /** Insert one or more new numbered subsections seeded with given problem strings into a section. */
  const insertProblemsIntoSection = useCallback(
    async (sectionId: string, problems: string[]) => {
      if (!guardWrite()) return;
      const sec = sections.find((s) => s.id === sectionId);
      if (!sec) return;
      let order = sec.subsections.length;
      for (const p of problems) {
        const { data: sub } = await supabase
          .from("notebook_subsections")
          .insert({ section_id: sectionId, order_index: order++ })
          .select()
          .single();
        if (!sub) continue;
        await supabase.from("notebook_blocks").insert([
          { section_id: sectionId, subsection_id: sub.id, kind: "problem", order_index: 0, content_ascii: p },
          { section_id: sectionId, subsection_id: sub.id, kind: "solution", order_index: 1, content_ascii: "" },
          { section_id: sectionId, subsection_id: sub.id, kind: "reasoning", order_index: 2, content_ascii: "" },
        ]);
      }
      await reload();
    },
    [sections, reload, guardWrite],
  );

  /** Swap two blocks' content in one round-trip (used by solve_with_reasoning). */
  const updateTwoBlocks = useCallback(
    async (a: { id: string; content: string }, b: { id: string; content: string }) => {
      if (!guardWrite()) return;
      setSections((prev) =>
        prev.map((sec) => ({
          ...sec,
          loose: sec.loose.map((bl) =>
            bl.id === a.id ? { ...bl, content_ascii: a.content } : bl.id === b.id ? { ...bl, content_ascii: b.content } : bl,
          ),
          subsections: sec.subsections.map((ss) => ({
            ...ss,
            blocks: ss.blocks.map((bl) =>
              bl.id === a.id ? { ...bl, content_ascii: a.content } : bl.id === b.id ? { ...bl, content_ascii: b.content } : bl,
            ),
          })),
        })),
      );
      await Promise.all([
        supabase.from("notebook_blocks").update({ content_ascii: a.content }).eq("id", a.id),
        supabase.from("notebook_blocks").update({ content_ascii: b.content }).eq("id", b.id),
      ]);
    },
    [],
  );

  /** Move a section up or down by swapping order_index with its neighbour. */
  const moveSection = useCallback(
    async (sectionId: string, direction: "up" | "down") => {
      if (!guardWrite()) return;
      const idx = sections.findIndex((s) => s.id === sectionId);
      if (idx < 0) return;
      const swapIdx = direction === "up" ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= sections.length) return;
      const a = sections[idx];
      const b = sections[swapIdx];
      setSections((prev) => {
        const next = [...prev];
        next[idx] = { ...b, order_index: a.order_index };
        next[swapIdx] = { ...a, order_index: b.order_index };
        return next;
      });
      await Promise.all([
        supabase.from("notebook_sections").update({ order_index: b.order_index }).eq("id", a.id),
        supabase.from("notebook_sections").update({ order_index: a.order_index }).eq("id", b.id),
      ]);
      await reload();
    },
    [sections, reload, guardWrite],
  );

  /** Save the Word-style document body (ProseMirror JSON). Debounced upstream. */
  /** Save the companion page of this lesson note. Private to the note: it is
   *  never mirrored into the section/block tables and never listed on the shelf. */
  const saveCompanionJson = useCallback(
    async (json: any) => {
      if (!notebookId) return;
      if (!guardWrite()) return;
      setNotebook((prev) => (prev ? { ...prev, companion_json: json } : prev));
      const { error } = await supabase
        .from("notebooks")
        .update({ companion_json: json } as any)
        .eq("id", notebookId);
      if (error) toast({ title: "Could not save companion page", variant: "destructive" });
    },
    [notebookId, guardWrite],
  );

  const saveDocumentJson = useCallback(
    async (json: any, opts?: { ownerId?: string | null; liveOwnerId?: string | null; syncBoard?: boolean }) => {
      if (!notebookId) return;
      const live = shouldWriteLiveNotebook(opts?.ownerId, opts?.liveOwnerId ?? opts?.ownerId);
      // Remember it even when auth has not resolved. A false "read-only" return
      // here used to drop an accepted lesson before the owner check finished.
      if (live) {
        heldDocRef.current = json;
        latestDocRef.current = json;
      }
      if (!authReadyRef.current) return;
      if (!guardWrite()) return;
      // A flush started on A after the teacher has already opened B must never
      // replace the live notebook page (or the Smartboard tables) with A's lesson.
      // Still keep A's pages in the per-subtopic draft so a reload can restore them.
      if (!live) {
        writeLocalDraft(notebookId, json, true, opts?.ownerId);
        return;
      }
      const revision = ++docRevision.current;
      setNotebook((prev) => (prev ? { ...prev, document_json: json } : prev));
      // Mirror to this device first: even a total network failure cannot lose work.
      writeLocalDraft(notebookId, json, true, opts?.ownerId);
      setSaveState("saving");
      try {
        await enqueueDocWrite({ json, revision });
      } catch (e) {
        if (docRevision.current !== revision) return;
        setSaveState(
          typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "error",
        );
        toast({ title: friendlyMessage(e, "Couldn't save yet — your work is kept on this device."), variant: "destructive" });
        return;
      }
      // A newer Accept already owns the note. Don't mark this older body synced
      // and don't rebuild the Smartboard tables from it.
      if (docRevision.current !== revision) return;
      if (!shouldWriteLiveNotebook(opts?.ownerId, opts?.liveOwnerId ?? opts?.ownerId)) return;
      markLocalDraftSynced(notebookId, opts?.ownerId);
      setSaveState("saved");
      // Mirror the document into the legacy section/subsection/block tables
      // so the Smartboard presents what's actually in the lesson note.
      if (opts?.syncBoard === false) return;
      try {
        await syncDocumentToNotebook(notebookId, json);
      } catch (e) {
        // non-blocking — document is saved either way
        // eslint-disable-next-line no-console
        console.warn("[syncDocumentToNotebook] failed:", e);
      }
    },
    [notebookId, guardWrite, enqueueDocWrite],
  );

  // Auth often resolves a moment after the page opens. Publish the document
  // the teacher already accepted instead of leaving it only in the editor.
  const flushHeldRef = useRef(saveDocumentJson);
  flushHeldRef.current = saveDocumentJson;
  useEffect(() => {
    if (!authReady || !canEdit) return;
    const json = heldDocRef.current;
    // An empty editor echo must not count as a save, or it blocks the one-time
    // migration of a legacy note and can publish a blank document.
    if (json === undefined || docRevision.current > 0 || !docHasContent(json)) return;
    void flushHeldRef.current(json);
  }, [authReady, canEdit]);


  /** Update paper appearance (size + style). */
  const updatePaperSettings = useCallback(
    async (patch: { paper_size?: string; paper_style?: string; page_extra_mm?: number }) => {
      if (!notebookId) return;
      if (!guardWrite()) return;
      setNotebook((prev) => (prev ? { ...prev, ...patch } : prev));
      await supabase.from("notebooks").update(patch as any).eq("id", notebookId);
    },
    [notebookId, guardWrite],
  );

  /** Persist per-notebook zoom (debounced upstream). */
  const saveZoom = useCallback(
    async (zoom: number) => {
      if (!notebookId) return;
      if (!guardWrite()) return;
      setNotebook((prev) => (prev ? { ...prev, zoom } : prev));
      await supabase.from("notebooks").update({ zoom } as any).eq("id", notebookId);
    },
    [notebookId, guardWrite],
  );

  /** Convert the legacy block layout into a ProseMirror doc and turn on document mode. */
  const enableDocumentMode = useCallback(async () => {
    if (!notebookId) return;
    if (!guardWrite()) return;
    const blocks: any[] = [];
    sections.forEach((sec) => {
      blocks.push({
        type: "heading",
        attrs: { level: 2 },
        content: [{ type: "text", text: SECTION_LABEL[sec.kind] + (sec.title ? `: ${sec.title}` : "") }],
      });
      sec.loose.forEach((b) => {
        const lines = (b.content_ascii || "").split("\n");
        lines.forEach((ln) => {
          blocks.push({
            type: "paragraph",
            content: ln ? [{ type: "text", text: ln }] : [],
          });
        });
      });
      sec.subsections.forEach((ss, idx) => {
        if (sec.subsections.length > 1) {
          blocks.push({
            type: "heading",
            attrs: { level: 3 },
            content: [{ type: "text", text: `${SECTION_LABEL[sec.kind]} ${idx + 1}` }],
          });
        }
        ss.blocks.forEach((b) => {
          if (b.kind !== "text") {
            blocks.push({
              type: "paragraph",
              content: [{ type: "text", marks: [{ type: "bold" }], text: b.kind.charAt(0).toUpperCase() + b.kind.slice(1) + ": " }],
            });
          }
          const lines = (b.content_ascii || "").split("\n");
          lines.forEach((ln) => {
            blocks.push({
              type: "paragraph",
              content: ln ? [{ type: "text", text: ln }] : [],
            });
          });
        });
      });
    });
    if (blocks.length === 0) blocks.push({ type: "paragraph" });
    const doc = { type: "doc", content: blocks };
    await saveDocumentJson(doc);
  }, [notebookId, sections, saveDocumentJson, guardWrite]);

  return {
    notebook,
    sections,
    loading,
    structureLoaded,
    structureError,
    reloadStructure: loadStructure,
    saveState,
    canEdit,

    reload,
    addSection,
    addSubsection,
    deleteSection,
    deleteSubsection,
    updateBlockLocal,
    updateNotebook,
    updateBlockContent,
    updateTwoBlocks,
    insertProblemsIntoSection,
    moveSection,
    appendTextBlock,
    saveDocumentJson,
    saveCompanionJson,
    updatePaperSettings,
    saveZoom,
    enableDocumentMode,
  };
}



/** Persist a block's ascii content with debounce (per-block). */
export function useBlockAutosave() {
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const schedule = useCallback((blockId: string, ascii: string) => {
    const existing = timers.current.get(blockId);
    if (existing) clearTimeout(existing);
    const t = setTimeout(async () => {
      await supabase
        .from("notebook_blocks")
        .update({ content_ascii: ascii })
        .eq("id", blockId);
      timers.current.delete(blockId);
    }, 500);
    timers.current.set(blockId, t);
  }, []);
  useEffect(
    () => () => {
      timers.current.forEach((t) => clearTimeout(t));
    },
    [],
  );
  return schedule;
}

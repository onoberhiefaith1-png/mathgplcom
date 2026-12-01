import { normalizeInlineMcqDocument } from "@/lib/lessonnotes/normalizeInlineMcq";
// Heading extension that adds a faint inline ✨ AI chip beside any H1/H2/H3
// whose text matches a known lesson-section name (Introduction, Example, etc.).
// Built on top of TipTap's default heading so all editing behaviour
// (typing, formatting, splitting) keeps working — we only swap the renderer.
//
// The AiPopover hosts the prompt + voice + image upload AND the
// Regenerate / Paraphrase / Extend / Clear actions, so the heading row stays
// uncluttered. If any descendant block in this section carries a
// `subsectionId` (written by persistGeneratedExample), we also render a faint
// "Floating numbers" chip that opens the existing FloatingNumbers workspace.

import { captureNotePosition, noteStorageKey, saveNotePosition } from "@/lib/lessonnotes/notePosition";
import { lessonAiLeafText } from "@/lib/lessonnotes/ai/selectionReplacement";
import Heading from "@tiptap/extension-heading";
import { ReactNodeViewRenderer, NodeViewWrapper, NodeViewContent, type NodeViewProps } from "@tiptap/react";
import { Sparkles, Loader2, RotateCcw, Wand2, ArrowDownToDot, Eraser, Hash, Users, Share2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "@/lib/router-compat";
import { AiPopover, type AiGenerateOptions } from "../AiPopover";
import type { MaterialFile, StageId, TeacherContext } from "@/lib/lessonnotes/ai/pipeline/types";
import { assignmentEndpoints, assignmentLayout, documentAssignEndpoints, solutionHeadingHasAssign, type AssignmentEndpoint } from "@/lib/lessonnotes/assignmentEndpoints";
import { requestAssign, subscribeAssignRequest } from "@/lib/lessonnotes/assignTrigger";
import { setPendingForcedMcq } from "@/lib/academia/mcq/assignLessonMcq";
import { AssignDialog } from "../AssignDialog";
import { afterLessonActionPaint, loadLessonAction, syncLessonActionDocument } from "@/lib/lessonnotes/lessonAction";
import { startLessonWorkflow } from "@/lib/diagnostics/lessonWorkflow";
import { detectSectionKind, headingRole, SECTION_LABELS, REPEATABLE_SECTION_KINDS, structuralHeadingKind, type SectionKind } from "@/lib/lessonnotes/sectionKinds";
import { isSolutionHeadingText } from "@/lib/lessonnotes/questionPairs";
import { ownerQuestionKeyAt, questionKeyForSectionId } from "@/lib/lessonnotes/lessonOutline";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { openSmartCardDraft } from "@/lib/smartcards/smartCards";
import type { GeometryScene } from "@/lib/geometry/scene";
import { ensureOwnerQuestionId, sectionEndWithin } from "@/lib/lessonnotes/containerRange";
import { detachIntoFrame, startObjectDrag } from "@/lib/lessonnotes/objectDrag";
import { parseDocumentToSections, refreshQuestionBlocks, syncDocumentToNotebook } from "@/lib/lessonnotes/syncDocumentToNotebook";
import { useBuilderAiVisible } from "@/lib/lessonnotes/aiMode";
import { CanvasSessionGateway } from "../slides/CanvasSessionGateway";
import { isMcqAnswerLabel } from "@/lib/lessonnotes/inlineMcq";



/** Sections where the generator builds a QUESTION — these get the context strip. */
const QUESTION_CONTEXT_KINDS = new Set<SectionKind>([
  "example", "exercise", "classwork", "homework", "assessment", "game_questions", "custom_session",
]);

export type SectionAction =
  | "generate"     // append fresh content (default)
  | "regenerate"   // replace existing content with a fresh draft
  | "paraphrase"   // rewrite existing content in simpler words
  | "extend"       // continue from the end of existing content
  | "clear";       // delete this section's content (no AI call)

export interface SectionAiCallContext {
  kind: SectionKind;
  headingPos: number;
  sectionEndPos: number;
  headingText: string;
  sectionText: string;
  action: SectionAction;
  images: string[];
  /** Attached documents (PDF / Word) — part of the same material bundle. */
  files?: MaterialFile[];
  /** The Add-context strip values (topic, difficulty, count, reuse …). */
  context?: TeacherContext;
  /** Report pipeline progress back to the popover. */
  reportStage?: (stage: StageId) => void;
  /** Allows the Co-Pilot to stop a long generation without blocking the note. */
  signal?: AbortSignal;
  /**
   * Content the caller already owns — written into the section as-is, with no
   * AI call at all. The Co-Pilot uses this to commit a question the teacher
   * approved at the draft stage, so it can never be reworded or duplicated.
   */
  presetContent?: string;
  /**
   * Fail loudly instead of only showing a toast. The Co-Pilot needs the real
   * failure so it never marks an item built when nothing was written.
   */
  throwOnFailure?: boolean;
}

interface SectionHeadingOptions {
  levels?: number[];
  onGenerateSection: (prompt: string, ctx: SectionAiCallContext) => Promise<void>;
  HTMLAttributes?: Record<string, any>;
}

function SectionHeadingView(props: NodeViewProps) {
  const { node, getPos, editor, extension } = props;
  const opts = extension.options as SectionHeadingOptions;
  const navigate = useNavigate();
  const { id: routeNotebookId } = useParams();
  const notebookId = routeNotebookId ?? (editor.storage as { lessonNotebookId?: string }).lessonNotebookId;
  const [busy, setBusy] = useState<SectionAction | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const endpointForHeading = useCallback((): AssignmentEndpoint | undefined => {
    const position = getPos();
    return typeof position === "number" ? ASSIGN_ENDPOINTS.getState(editor.state)?.byHeading.get(position) : undefined;
  }, [editor, getPos]);
  const readHeadingAssign = useCallback(() => {
    const position = typeof getPos === "function" ? getPos() : undefined;
    const state = ASSIGN_ENDPOINTS.getState(editor.state);
    return typeof position === "number" && (!state || solutionHeadingHasAssign(state, position));
  }, [editor, getPos]);
  const [headingAssign, setHeadingAssign] = useState(readHeadingAssign);
  useEffect(() => {
    const refresh = () => setHeadingAssign(readHeadingAssign());
    refresh();
    editor.on("transaction", refresh);
    return () => { editor.off("transaction", refresh); };
  }, [editor, readHeadingAssign]);
  useEffect(() => subscribeAssignRequest((request) => {
    const position = getPos();
    if (typeof position === "number" && request.endpoint.heading === position) setAssignOpen(true);
  }), [getPos]);
  const [carding, setCarding] = useState(false);
  const { pathname } = useLocation();
  /** Smart Card publishing exists ONLY inside Mathemagine Life. */
  const isLive = pathname.startsWith("/live");
  /** Section AI chips belong to Mathemagine Builder mode only. */
  const builderAi = useBuilderAiVisible();

  const level: number = node.attrs.level ?? 2;
  const text = node.textContent;
  const mcqAnswerRow = isMcqAnswerLabel(text);
  // Structural subtopic headings (level 1, custom text) carry NO AI toolbar.
  // Custom sessions (level 2, custom text) behave like a full section.
  // A Solution is a Solution at any depth (Example at 3 → Solution at 4).
  const role = level <= 3
    ? headingRole(text, level)
    : (isSolutionHeadingText(text) ? { role: "section" as const, kind: "solution" as SectionKind } : null);
  // A Canvas session is renamed to the Canvas it presents ("clo"), so its
  // stamped kind — not its text — is what identifies it.
  const stampedCanvas = (node.attrs as any)?.sessionKind === "canvas";
  const kind: SectionKind | null =
    stampedCanvas ? "canvas"
      : role?.role === "section" ? role.kind
        : role?.role === "custom_session" ? "custom_session"
          : null;


  const computeSection = useCallback(() => {
    const pos = typeof getPos === "function" ? getPos() : null;
    if (pos == null) return null;
    const doc = editor.state.doc;
    // Container-scoped: never look past this heading's own frame / solution
    // cell, so AI content always stays enclosed under this heading.
    const endPos = sectionEndWithin(doc, pos);
    const headingNodeSize = node.nodeSize;
    const contentStart = pos + headingNodeSize;
    const sectionText = contentStart < endPos
      ? doc.textBetween(contentStart, endPos, "\n", lessonAiLeafText).trim()
      : "";
    // Find any descendant block carrying a subsectionId (set by persist step).
    let subsectionId: string | null = null;
    if (contentStart < endPos) {
      doc.nodesBetween(contentStart, endPos, (n) => {
        const id = (n.attrs as any)?.subsectionId;
        if (id && !subsectionId) subsectionId = id;
      });
    }
    return { pos, endPos, sectionText, subsectionId };
  }, [getPos, editor, level, node]);


  // Recompute the floating-link target whenever the editor doc changes.
  // useMemo with editor.state.doc as the dep is enough — TipTap re-renders the
  // node view on doc updates.
  const [openingFloating, setOpeningFloating] = useState(false);
  const floatingRequest = useRef<AbortController | null>(null);
  useEffect(() => () => floatingRequest.current?.abort(), []);

  const run = useCallback(async (
    action: SectionAction,
    prompt: string,
    aiOpts: AiGenerateOptions = { images: [] },
  ) => {
    if (!kind) return;
    const info = computeSection();
    if (!info) return;
    setBusy(action);
    try {
      await opts.onGenerateSection(prompt, {
        kind,
        throwOnFailure: true,
        headingPos: info.pos,
        sectionEndPos: info.endPos,
        headingText: text,
        sectionText: info.sectionText,
        action,
        images: aiOpts.images,
        files: aiOpts.files ?? [],
        context: aiOpts.context,
        reportStage: aiOpts.reportStage,
      });
    } finally {
      setBusy(null);
    }
  }, [kind, computeSection, opts, text]);

  // Positional row-counting is deliberately gone: it is what resolved the
  // wrong solution. Identity (doc_key) is the only resolution path.


  /** DURABLE OWNER of this heading: the `sectionId` of the question the
   *  Solution belongs to. Read from the heading itself first, then from the
   *  floating frame the Solution was dragged into, and only then inferred from
   *  the flow (at which point it is stamped onto the heading so it can never
   *  drift again). A Solution parked in a frame at the end of the document
   *  therefore still knows its own question. */
  const ownerQuestionIdForHeading = useCallback((): string | null => {
    const pos = typeof getPos === "function" ? getPos() : null;
    if (pos == null) return null;
    const doc = editor.state.doc;

    const endpoint = endpointForHeading();
    if (endpoint) return doc.nodeAt(endpoint.questionHeading)?.attrs.sectionId ?? null;
    const own = (node.attrs as any)?.ownerQuestionId;
    if (typeof own === "string" && own) return own;

    // Enclosing container (canvasFrame etc.) may carry the ownership.
    try {
      const $pos = doc.resolve(pos);
      for (let d = $pos.depth; d > 0; d--) {
        const owner = ($pos.node(d).attrs as any)?.ownerQuestionId;
        if (typeof owner === "string" && owner) return owner;
      }
    } catch { /* position no longer resolvable */ }

    // Infer from the flow, then stamp it permanently on this heading.
    const inferred = ensureOwnerQuestionId(editor, pos);
    if (inferred) {
      try {
        const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
          ...(node.attrs as any),
          ownerQuestionId: inferred,
        });
        tr.setMeta("addToHistory", false);
        editor.view.dispatch(tr);
      } catch { /* stamping is best-effort */ }
    }
    return inferred;
  }, [getPos, editor, node, endpointForHeading]);

  /** Snapshot the question that this Solution belongs to: the text between the
   *  OWNER question heading and the end of that question's own span, plus any
   *  geometry diagrams living in that range. Ownership comes from the recorded
   *  owner id, never from "the heading above me". */
  const snapshotQuestion = useCallback((): { text: string; scenes: GeometryScene[]; title: string } => {
    const pos = typeof getPos === "function" ? getPos() : null;
    const doc = editor.state.doc;
    if (pos == null) return { text: "", scenes: [], title: "Smart Card" };

    let startPos: number | null = null;
    let endPos: number | null = null;
    let title = "Smart Card";

    const ownerId = ownerQuestionIdForHeading();
    if (ownerId) {
      doc.descendants((n, p) => {
        if (startPos != null) return false;
        if (n.type.name !== "heading") return true;
        if ((n.attrs as any)?.sectionId === ownerId) {
          startPos = p + n.nodeSize;
          endPos = sectionEndWithin(doc, p);
          title = n.textContent || title;
          return false;
        }
        return true;
      });
    }

    if (startPos == null) {
      // Legacy fallback: the question heading above this Solution in the flow.
      let fallbackStart = 0;
      doc.descendants((n, p) => {
        if (p >= pos) return false;
        if (n.type.name === "heading" && detectSectionKind(n.textContent) !== "solution") {
          fallbackStart = p + n.nodeSize;
          title = n.textContent || title;
        }
        return true;
      });
      startPos = fallbackStart;
      endPos = pos;
    }

    const from = startPos as number;
    const answerEnd = mcqAnswerRow ? pos + node.nodeSize : endPos ?? pos;
    const to = Math.max(from, Math.min(answerEnd, doc.content.size));
    const text = from < to ? doc.textBetween(from, to, "\n", lessonAiLeafText).trim() : "";
    const scenes: GeometryScene[] = [];
    if (from < to) {
      doc.nodesBetween(from, to, (n) => {
        if (n.type.name === "geometryDiagram" && (n.attrs as any)?.scene) {
          scenes.push((n.attrs as any).scene as GeometryScene);
        }
      });
    }
    return { text: endpointForHeading()?.questionText ?? text, scenes, title };
  }, [getPos, editor, ownerQuestionIdForHeading, endpointForHeading, mcqAnswerRow, node.nodeSize]);

  /** DURABLE IDENTITY of the question this Solution belongs to.
   *  Ownership first: the recorded owner id resolves straight to that
   *  question's outline key, so a Solution living inside a floating frame
   *  still opens ITS OWN question's row. Counting structural headings is only
   *  a fallback for headings with no owner id at all. */
  const docKeyForHeading = useCallback((): string | null => {
    const pos = endpointForHeading()?.questionHeading ?? getPos();
    if (pos == null) return null;
    const doc = editor.state.doc;

    const ownerId = ownerQuestionIdForHeading();
    if (ownerId) {
      const keyed = questionKeyForSectionId(doc.toJSON(), ownerId);
      if (keyed) return keyed;
    }

    let order = 0;
    let selfOrder: number | null = null;
    doc.descendants((n, p) => {
      if (n.type.name !== "heading") return true;
      const level = Number(n.attrs?.level ?? 6);
      const marker = structuralHeadingKind((n.textContent || "").trim(), level, n.attrs as any);
      if (!marker) return false;
      if (p === pos) { selfOrder = order; return false; }
      order += 1;
      return false;
    });
    if (selfOrder == null) return null;
    return ownerQuestionKeyAt(doc.toJSON(), selfOrder);
  }, [getPos, editor, ownerQuestionIdForHeading, endpointForHeading]);


  /** When the cached subsectionId attr is stale (sync rewrites IDs on every
   *  save), resolve the live subsection for this Solution heading. Identity
   *  first — the durable `doc_key` — then an exact question-text match for
   *  legacy rows written before keys existed. There is no positional
   *  fallback: guessing by row order is what opened the wrong solution. */
  const resolveSubsectionId = useCallback(async (signal = new AbortController().signal): Promise<string | null> => {
    if (!notebookId) return null;
    const docKey = docKeyForHeading();
    if (docKey) {
      const { data, error } = await supabase.from("notebook_subsections")
        .select("id, notebook_sections!inner(notebook_id)")
        .eq("notebook_sections.notebook_id", notebookId)
        .eq("doc_key", docKey).limit(2).abortSignal(signal);
      if (error) throw new Error(error.message);
      if (data?.length === 1) return data[0].id;
      if (data?.length) return null;
    }

    // Older rows may predate durable keys. Only use an exact, unique match.
    const norm = (text: string) => text.replace(/\\n(?=\s|[A-F]\s*[.):]|\([A-F]\)|(?:correct\s+)?(?:answer|option)\b)/gi, "\n").replace(/\s+/g, "").toLowerCase();
    const wanted = norm(snapshotQuestion().text);
    if (wanted.length < 4) return null;
    const { data, error } = await supabase.from("notebook_blocks")
      .select("subsection_id, content_ascii, notebook_sections!inner(notebook_id), notebook_subsections!inner(doc_key)")
      .eq("notebook_sections.notebook_id", notebookId)
      .is("notebook_subsections.doc_key", null)
      .eq("kind", "problem").abortSignal(signal);
    if (error) throw new Error(error.message);
    const hits = (data ?? []).filter((row) => row.subsection_id && norm(row.content_ascii ?? "") === wanted);
    return hits.length === 1 ? hits[0].subsection_id : null;
  }, [docKeyForHeading, notebookId, snapshotQuestion]);

  const prepareLessonAction = useCallback(async (signal: AbortSignal, publish = false) => {
    if (!notebookId) return null;
    const document = editor.state.doc;
    const existing = await resolveSubsectionId(signal);
    if (existing) {
      if (!publish) return existing;
      const key = docKeyForHeading();
      const question = key ? parseDocumentToSections(document.toJSON()).flatMap((section) => section.subsections)
        .find((item) => item.docKey === key) : undefined;
      if (question && await refreshQuestionBlocks(existing, question, signal)) return existing;
    }
    signal.throwIfAborted();
    // New questions and older incomplete rows use the full materializer.
    await syncLessonActionDocument(document, () => syncDocumentToNotebook(notebookId, document.toJSON()));
    signal.throwIfAborted();
    return resolveSubsectionId(signal);
  }, [editor, notebookId, resolveSubsectionId, docKeyForHeading]);

  const prepareAssignment = useCallback((signal: AbortSignal) =>
    prepareLessonAction(signal, true), [prepareLessonAction]);
  const openSmartCard = useCallback(async () => {
    if (!notebookId) return;
    setCarding(true);
    try {
      let target = await resolveSubsectionId();
      if (!target) target = await ensureSubsectionId();
      if (!target) {
        toast({ title: "Not ready", description: "Save the document first, then try again." });
        return;
      }
      const snap = snapshotQuestion();
      const cardId = await openSmartCardDraft({
        notebookId,
        subsectionId: target,
        questionText: snap.text,
        scenes: snap.scenes,
        title: snap.title,
      });
      if (!cardId) {
        toast({ title: "Couldn't open Smart Card", variant: "destructive" });
        return;
      }
      navigate(`/live/smart-cards/${cardId}`);
    } catch {
      toast({ title: "Couldn't open Smart Card", description: "Check your connection and try again.", variant: "destructive" });
    } finally {
      setCarding(false);
    }
  }, [notebookId, resolveSubsectionId, snapshotQuestion, navigate]);


  /** Floating Numbers must ALWAYS be reachable from a Solution heading, even
   *  when the solution is still empty — the workspace simply opens blank.
   *  Resolve by identity first; if the backing rows don't exist yet, run the
   *  sync layer (which writes the durable keys) and resolve again. Only when
   *  that still fails do we create a keyed row ourselves. Nothing is ever
   *  claimed positionally. */
  const ensureSubsectionId = useCallback(async (): Promise<string | null> => {
    const resolved = await resolveSubsectionId();
    if (resolved) return resolved;
    if (!notebookId) return null;

    // The document is the source of truth: let the sync layer materialise the
    // rows with their doc_keys, then resolve by identity again.
    try {
      await syncDocumentToNotebook(notebookId, editor.state.doc.toJSON());
      const afterSync = await resolveSubsectionId();
      if (afterSync) return afterSync;
    } catch { /* fall through to direct creation */ }

    const docKey = docKeyForHeading();
    if (!docKey) return null;

    const { data: secs } = await supabase
      .from("notebook_sections")
      .select("id, order_index, doc_key")
      .eq("notebook_id", notebookId)
      .order("order_index", { ascending: true });
    let sectionId = ((secs ?? []).find((s: any) => s.doc_key === docKey) as any)?.id as string | undefined;
    if (!sectionId) {
      const { data: created } = await supabase
        .from("notebook_sections")
        .insert({
          notebook_id: notebookId,
          kind: "example" as any,
          order_index: (secs ?? []).length,
          doc_key: docKey,
        })
        .select("id")
        .single();
      sectionId = (created as any)?.id;
    }
    if (!sectionId) return null;

    const { data: subs } = await supabase
      .from("notebook_subsections")
      .select("id, order_index, doc_key")
      .eq("section_id", sectionId)
      .order("order_index", { ascending: true });
    const existingSub = ((subs ?? []).find((s: any) => s.doc_key === docKey) as any)?.id as string | undefined;
    if (existingSub) return existingSub;

    const { data: newSub } = await supabase
      .from("notebook_subsections")
      .insert({
        section_id: sectionId,
        order_index: (subs ?? []).length,
        doc_key: docKey,
        floating_lines: [],
      })
      .select("id")
      .single();
    const subId = (newSub as any)?.id as string | undefined;
    if (!subId) return null;
    await supabase.from("notebook_blocks").insert([
      { section_id: sectionId, subsection_id: subId, kind: "problem" as any, order_index: 0, content_ascii: "" },
      { section_id: sectionId, subsection_id: subId, kind: "solution" as any, order_index: 1, content_ascii: "" },
      { section_id: sectionId, subsection_id: subId, kind: "reasoning" as any, order_index: 2, content_ascii: "" },
    ]);
    return subId;
  }, [resolveSubsectionId, docKeyForHeading, notebookId, editor]);



  // ── SPLIT THE SOLUTION FROM ITS QUESTION ──────────────────────────────
  // The teacher grabs the Solution and moves it anywhere on the page (e.g.
  // below the question's diagram). ONLY the solution moves: the question text
  // and the diagram stay exactly where they are, and the logical relationship
  // (ownerQuestionId → the question) is preserved forever.
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  /** The id of the question this Solution belongs to, assigning one to the
   *  owning question heading if it has none yet (never an undo step). */
  const resolveOwnerQuestionId = useCallback((): string | null => {
    const existing = (node.attrs as any)?.ownerQuestionId as string | null;
    if (existing) return existing;
    const pos = typeof getPos === "function" ? getPos() : null;
    if (pos == null) return null;
    const id = ensureOwnerQuestionId(editor, pos);
    if (!id) return null;
    const tr = editor.state.tr;
    const selfPos = typeof getPos === "function" ? getPos() : null;
    if (selfPos != null) {
      const self = tr.doc.nodeAt(selfPos);
      if (self && self.type.name === "heading") {
        tr.setNodeMarkup(selfPos, undefined, { ...self.attrs, ownerQuestionId: id });
      }
    }
    if (tr.docChanged) {
      tr.setMeta("addToHistory", false);
      editor.view.dispatch(tr);
    }
    return id;
  }, [editor, getPos, node]);

  // ── GRAB BAND ─────────────────────────────────────────────────────────
  // The session is grabbed the way it always was: press near the TOP of the
  // heading (or in the empty space after its text) and drag. No handle, no
  // icon, no new control. A press without movement still places the caret, so
  // typing and selecting on the heading are untouched.
  const inGrabBand = useCallback((e: React.PointerEvent): boolean => {
    const el = e.currentTarget as HTMLElement;
    const heading = (el.querySelector("h1,h2,h3,h4,h5,h6") as HTMLElement | null) ?? el;
    const r = heading.getBoundingClientRect();
    if (e.clientY < r.top - 2 || e.clientY > r.bottom + 2) return false;
    if (e.clientY - r.top <= Math.min(12, r.height * 0.35)) return true;
    // Right of the heading's own text.
    let textRight = r.left;
    try {
      const range = document.createRange();
      range.selectNodeContents(heading);
      textRight = range.getBoundingClientRect().right || r.left;
      range.detach?.();
    } catch { /* fall back to the block box */ }
    return e.clientX > textRight + 8;
  }, []);

  const startSessionDrag = useCallback((e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const pos = typeof getPos === "function" ? getPos() : null;
    if (pos == null) return;
    if (!inGrabBand(e)) return;
    const wrapperEl = wrapperRef.current;
    const frameEl = (wrapperEl?.closest('[data-canvas-frame][data-object-kind="solution"]') as HTMLElement | null) ?? null;
    const ghost = frameEl ?? (wrapperEl as HTMLElement | null);
    if (!ghost) return;
    e.preventDefault();
    e.stopPropagation();
    const ownerId = resolveOwnerQuestionId();
    startObjectDrag(editor, frameEl, e.clientX, e.clientY, {
      ghost,
      onStart: () => { window.getSelection?.()?.removeAllRanges(); },
      onDetach: ({ x, y }) => {
        const at = typeof getPos === "function" ? getPos() : null;
        if (at == null) return null;
        const end = sectionEndWithin(editor.state.doc, at);
        return detachIntoFrame(editor, at, end, x, y, {
          objectKind: "solution",
          ownerQuestionId: ownerId,
          w: 640,
          // Sessions reserve their space so they never cover the session below.
          reserveSpace: true,
        });
      },
    });
  }, [editor, getPos, inGrabBand, resolveOwnerQuestionId]);

  /** Hover feedback only: the band shows the grab cursor, nothing is drawn. */
  const trackGrabCursor = useCallback((e: React.PointerEvent) => {
    const el = e.currentTarget as HTMLElement;
    el.classList.toggle("is-session-grab", kind ? inGrabBand(e) : false);
  }, [inGrabBand, kind]);

  /** Bind a Canvas presentation to this session:
   *   1. the heading TAKES THE CANVAS NAME ("clo"), keeping its stamped kind,
   *   2. a `canvasEmbed` block right under the heading shows one slide at a
   *      time, exactly where a diagram would sit.
   *  The Canvas name is what the outline and the Smartboard read. */
  const bindCanvas = useCallback((canvasId: string | null, canvasName: string | null) => {
    const pos = typeof getPos === "function" ? getPos() : null;
    if (pos == null) return;
    const state = editor.state;
    const heading = state.doc.nodeAt(pos);
    if (!heading) return;
    const name = (canvasName || "Canvas").trim() || "Canvas";
    const tr = state.tr;

    tr.setNodeMarkup(pos, undefined, {
      ...heading.attrs,
      sessionKind: "canvas",
      canvasId,
      canvasName: canvasName ?? null,
    });
    // Rename the heading text to the Canvas name.
    tr.insertText(name, pos + 1, pos + heading.nodeSize - 1);

    const headingEnd = pos + 2 + name.length;
    const after = tr.doc.nodeAt(headingEnd);
    const embedType = state.schema.nodes.canvasEmbed;
    if (embedType) {
      if (after?.type?.name === "canvasEmbed") {
        tr.setNodeMarkup(headingEnd, undefined, {
          ...after.attrs,
          canvasId,
          canvasName: canvasName ?? null,
        });
      } else if (canvasId) {
        tr.insert(headingEnd, embedType.create({ canvasId, canvasName: canvasName ?? null, scale: 1 }));
      }
    }
    editor.view.dispatch(tr);
  }, [editor, getPos]);


  /** Coming back from Floating opens the note on THIS question. */
  const rememberThisQuestion = () => {
    const wrapper = wrapperRef.current as HTMLElement | null;
    const scroller = wrapper?.closest<HTMLElement>("[data-note-scroll]");
    const key = scroller ? noteStorageKey(scroller) : null;
    if (wrapper && scroller && key) saveNotePosition(key, captureNotePosition(scroller, wrapper));
  };

  return (
    <NodeViewWrapper
      className="section-heading-wrapper group relative"
      ref={wrapperRef as any}
      onPointerDown={kind ? startSessionDrag : undefined}
      onPointerMove={kind ? trackGrabCursor : undefined}
      onPointerLeave={(e: React.PointerEvent) =>
        (e.currentTarget as HTMLElement).classList.remove("is-session-grab")
      }
    >
      <NodeViewContent as={`h${level}` as any} />
      {kind === "canvas" && notebookId && (
        <CanvasSessionGateway
          notebookId={notebookId}
          canvasId={(node.attrs as any)?.canvasId ?? null}
          canvasName={(node.attrs as any)?.canvasName ?? null}
          onCanvasChange={(canvasId, canvasName) => bindCanvas(canvasId, canvasName)}
        />
      )}
      {(kind || mcqAnswerRow) && kind !== "canvas" && (
        <span
          contentEditable={false}

          className="lesson-section-side-actions select-none print:hidden"
        >
          {/* Section AI belongs to Builder mode only: with Mathemagine Co-Pilot
              active, the Co-Pilot is the single mathematical AI. */}
          {builderAi && kind && !mcqAnswerRow && (
          <AiPopover
            title={`${SECTION_LABELS[kind]} — AI`}
            placeholder={`What should the ${SECTION_LABELS[kind].toLowerCase()} cover?`}
            hint="Type, speak, or attach a photo. AI inserts at the end of this section."
            allowAttachments
            allowContext={QUESTION_CONTEXT_KINDS.has(kind)}
            onGenerate={(p, o) => run("generate", p, o)}
            footerActions={[
              { id: "regenerate", label: "Regenerate", icon: <RotateCcw className="h-3 w-3" />, onRun: (p, o) => run("regenerate", p, o) },
              { id: "paraphrase", label: "Paraphrase", icon: <Wand2 className="h-3 w-3" />,     onRun: (p, o) => run("paraphrase", p, o) },
              { id: "extend",     label: "Extend",     icon: <ArrowDownToDot className="h-3 w-3" />, onRun: (p, o) => run("extend", p, o) },
              { id: "clear",      label: "Clear",      icon: <Eraser className="h-3 w-3" />,    onRun: () => run("clear", ""), danger: true },
            ]}
            trigger={
              <button
                type="button"
                className="lesson-section-ai-trigger inline-flex items-center gap-1 text-[10px] uppercase tracking-wider transition"
                title={`AI — ${SECTION_LABELS[kind]}`}
              >
                {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                AI
              </button>
            }
          />
          )}

          {notebookId && kind === "solution" && !mcqAnswerRow && (
            <button
              type="button"
              disabled={openingFloating}
              onClick={() => {
                if (floatingRequest.current) return;
                const controller = new AbortController();
                floatingRequest.current = controller;
                setOpeningFloating(true);
                const end = startLessonWorkflow("floating.open");
                afterLessonActionPaint(() => {
                  if (controller.signal.aborted) return;
                  void loadLessonAction(async (signal) => {
                    const target = await prepareLessonAction(signal);
                    if (!target) throw new Error("Save this question before opening Floating.");
                    const key = docKeyForHeading();
                    const question = key ? parseDocumentToSections(editor.getJSON()).flatMap((section) => section.subsections)
                      .find((item) => item.docKey === key) : undefined;
                    return { target, question };
                  }, controller.signal).then(({ target, question }) => {
                    if (controller.signal.aborted) return;
                    rememberThisQuestion();
                    navigate(`/lesson-notes/${notebookId}/floating-prep/${target}`, {
                      state: {
                        solutionText: question?.solution ?? computeSection()?.sectionText,
                        problemText: question?.problem ?? snapshotQuestion().text,
                        solutionObjects: question?.solutionObjects,
                      },
                    });
                    end();
                  }).catch((error) => {
                    if (controller.signal.aborted) return;
                    end({ error });
                    toast({
                      title: "Couldn't open Floating",
                      description: error instanceof Error ? error.message : "Check your connection and try again.",
                      variant: "destructive",
                    });
                  }).finally(() => {
                    if (!controller.signal.aborted) {
                      floatingRequest.current = null;
                      setOpeningFloating(false);
                    }
                  });
                });
              }}

              className="lesson-section-ai-trigger inline-flex items-center gap-1 text-[10px] uppercase tracking-wider transition"
              title="Open floating numbers for this section"
            >
              {openingFloating ? <Loader2 className="h-3 w-3 animate-spin" /> : <Hash className="h-3 w-3" />}
              {openingFloating ? "Opening Floating…" : "Floating"}
            </button>
          )}
          {/* ASSIGN — the gateway that makes this solution interactive
              (students, Floating Numbers). It sits right after Floating at the
              top of every Solution, derived at render time, so notes made by
              Co-Pilot or AI Edit (which carry no Assign marker) get it too.
              A multiple-choice question's Assign is under its options, after
              "Correct answer is …", instead. */}
          {notebookId && kind === "solution" && !mcqAnswerRow && headingAssign && (
            <button
              type="button"
              data-testid="lesson-solution-assign"
              onMouseDown={(event) => { event.preventDefault(); event.stopPropagation(); }}
              onClick={(event) => { event.stopPropagation(); setAssignOpen(true); }}
              className="lesson-section-ai-trigger lesson-assign-btn inline-flex items-center gap-1 text-[10px] uppercase tracking-wider transition"
              title="Assign this question to students"
            >
              <Users className="h-3 w-3" />
              Assign
            </button>
          )}
          {/* Smart Card publishing is exclusive to Mathemagine Live. */}
          {notebookId && kind === "solution" && isLive && (
            <button
              type="button"
              onClick={openSmartCard}
              className="lesson-section-ai-trigger inline-flex items-center gap-1 text-[10px] uppercase tracking-wider transition"
              title="Publish this question as a public Smart Card"
            >
              {carding ? <Loader2 className="h-3 w-3 animate-spin" /> : <Share2 className="h-3 w-3" />}
              Smart Card
            </button>
          )}

        </span>
      )}
      {notebookId && assignOpen && (
        <AssignDialog open onOpenChange={(open) => { setAssignOpen(open); if (!open) setPendingForcedMcq(null); }} subsectionId={null}
          prepare={prepareAssignment} notebookId={notebookId} defaultTitle="" />
      )}
    </NodeViewWrapper>
  );
}

export const SectionHeading = Heading.extend<SectionHeadingOptions>({
  addOptions() {
    return {
      ...this.parent?.(),
      levels: [1, 2, 3, 4],
      onGenerateSection: async () => {},
    };
  },
  addAttributes() {
    return {
      ...this.parent?.(),
      /** Stable identity of a question block (Example, Exercise, …). */
      sessionKind: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-session-kind"),
        renderHTML: (attrs) => attrs.sessionKind ? { "data-session-kind": attrs.sessionKind } : {},
      },
      sectionId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-section-id"),
        renderHTML: (attrs) =>
          attrs.sectionId ? { "data-section-id": attrs.sectionId } : {},
      },
      /** Permanent link from a Solution back to the question it belongs to —
       *  it survives being dragged anywhere on the page. */
      ownerQuestionId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-owner-question-id"),
        renderHTML: (attrs) =>
          attrs.ownerQuestionId ? { "data-owner-question-id": attrs.ownerQuestionId } : {},
      },
      /** Presentation selected by this structural Canvas session. */
      canvasId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-canvas-id"),
        renderHTML: (attrs) => attrs.canvasId ? { "data-canvas-id": attrs.canvasId } : {},
      },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(SectionHeadingView);
  },
  addProseMirrorPlugins() {
    return [buildAddAnotherPlugin(), buildAssignEndpointsPlugin()];
  },
});


// ---------------------------------------------------------------------------
// "+ Add another <Example>" widget at the end of every repeatable section.
// Implemented as ProseMirror decorations so the button truly appears at the
// section's end, not under its heading.
// ---------------------------------------------------------------------------

import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

const ADD_ANOTHER_KEY = new PluginKey("lesson-add-another");

function buildAddAnotherPlugin() {
  const build = (doc: any): DecorationSet => {
    const decos: Decoration[] = [];
    // Collect headings with their pos + kind + level + label.
    const headings: { pos: number; level: number; kind: SectionKind; text: string }[] = [];
    doc.descendants((n: any, p: number) => {
      if (n.type.name === "heading") {
        const lvl = (n.attrs.level ?? 6) as number;
        const k = detectSectionKind(n.textContent);
        if (k) headings.push({ pos: p, level: lvl, kind: k, text: n.textContent });
      }
    });
    for (let i = 0; i < headings.length; i++) {
      const h = headings[i];
      if (!REPEATABLE_SECTION_KINDS.has(h.kind)) continue;
      // section end = pos of next heading with level <= this one, else doc end.
      let endPos = doc.content.size;
      for (let j = i + 1; j < headings.length; j++) {
        // A question's Solution belongs to the question: the section runs
        // THROUGH it, so the single "+" sits under the Solution.
        if (headings[j].kind === "solution") continue;
        if (headings[j].level <= h.level) { endPos = headings[j].pos; break; }
      }
      const widget = Decoration.widget(endPos, () => {
        const wrapper = document.createElement("div");
        wrapper.className = "lesson-add-another-wrap print:hidden";
        wrapper.setAttribute("contenteditable", "false");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "lesson-add-another-btn";
        btn.title = `Add another ${SECTION_LABELS[h.kind].toLowerCase()}`;
        btn.setAttribute("aria-label", `Add another ${SECTION_LABELS[h.kind].toLowerCase()}`);
        btn.textContent = "+";
        btn.addEventListener("mousedown", (e) => {
          e.preventDefault();
          // Recompute count + insertion from a fresh view at click time.
          const view = (btn as any).__view;
          if (!view) return;
          const state = view.state;
          let count = 0;
          state.doc.descendants((n: any) => {
            if (n.type.name === "heading" && (n.attrs.level ?? 6) === h.level) {
              if (detectSectionKind(n.textContent) === h.kind) count += 1;
            }
          });
          const label = `${SECTION_LABELS[h.kind]} ${count + 1}`;
          const headingType = state.schema.nodes.heading;
          const paragraphType = state.schema.nodes.paragraph;
          const newHeading = headingType.create({ level: h.level }, state.schema.text(label));
          const newPara = paragraphType.create();
          // Question-style sections always ship with an empty Solution space,
          // so a teacher can type the problem AND the solution without AI.
          const wantsSolution = h.kind !== "game_questions";
          const solutionNodes = wantsSolution
            ? [
                headingType.create({ level: Math.min(6, h.level + 1) }, state.schema.text("Solution")),
                paragraphType.create(),
              ]
            : [];
          // Re-derive the end position from the live state in case the doc changed.
          let liveEnd = state.doc.content.size;
          const liveHeadings: { pos: number; level: number; kind: SectionKind | null }[] = [];
          state.doc.descendants((n: any, p: number) => {
            if (n.type.name === "heading") {
              liveHeadings.push({
                pos: p, level: n.attrs.level ?? 6,
                kind: detectSectionKind(n.textContent),
              });
            }
          });
          const selfIdx = liveHeadings.findIndex((x) => x.pos === h.pos);
          if (selfIdx >= 0) {
            for (let j = selfIdx + 1; j < liveHeadings.length; j++) {
              if (liveHeadings[j].kind === "solution") continue;
              if (liveHeadings[j].level <= h.level) { liveEnd = liveHeadings[j].pos; break; }
            }
          }
          const tr = state.tr.insert(liveEnd, [newHeading, newPara, ...solutionNodes]);
          // Caret inside the new empty paragraph.
          const caret = liveEnd + newHeading.nodeSize + 1;
          tr.setSelection(TextSelection.near(tr.doc.resolve(caret)));
          view.dispatch(tr);
          view.focus();
        });
        // Stash a reference to the view so the handler can read live state.
        // Set via the plugin's view hook below.
        (wrapper as any).__btn = btn;
        wrapper.appendChild(btn);
        return wrapper;
      }, { side: 1, key: `add-another-${h.pos}-${h.kind}` });
      decos.push(widget);
    }
    return DecorationSet.create(doc, decos);
  };

  return new Plugin({
    key: ADD_ANOTHER_KEY,
    state: {
      init: (_, { doc }) => build(doc),
      apply: (tr, old) => tr.docChanged ? build(tr.doc) : old,
    },
    props: {
      decorations(state) { return this.getState(state); },
    },
    view(editorView) {
      const attach = () => {
        editorView.dom.querySelectorAll(".lesson-add-another-wrap").forEach((wrap) => {
          const btn = (wrap as any).__btn as HTMLButtonElement | undefined;
          if (btn) (btn as any).__view = editorView;
        });
      };
      attach();
      return {
        update() { attach(); },
      };
    },
  });
}


const ASSIGN_ENDPOINTS = new PluginKey<{
  byHeading: Map<number, AssignmentEndpoint>;
  mcqSolutionHeadings: Set<number>;
  decorations: DecorationSet;
}>("lesson-assignment-endpoints");

function buildAssignEndpointsPlugin() {
  const build = (doc: import("@tiptap/pm/model").Node) => {
    const { endpoints, mcqSolutionHeadings } = assignmentLayout(doc);
    return {
      byHeading: new Map(endpoints.filter((endpoint) => endpoint.kind !== "incomplete-mcq").map((endpoint) => [endpoint.heading, endpoint])),
      mcqSolutionHeadings,
      // Only multiple-choice Assign is drawn in the document (after "Correct
      // answer is …"). A worked solution's Assign sits in its Solution
      // heading row beside Floating — never under the working.
      decorations: DecorationSet.create(doc, documentAssignEndpoints(endpoints).map(({ heading, at, kind }) =>
        Decoration.widget(at, () => {
          const element = document.createElement("span");
          element.className = "lesson-assignment-end print:hidden";
          element.style.cssText = "display:flex;justify-content:flex-end;margin:0.3rem 0;";
          element.contentEditable = "false";
          if (kind === "incomplete-mcq") {
            element.classList.add("text-destructive", "text-xs");
            element.textContent = "Assign unavailable. Check the declared answer or select the question and use AI Edit.";
          } else {
            element.dataset.lessonAssign = String(heading);
            const button = document.createElement("button");
            button.type = "button";
            button.dataset.testid = "lesson-assign";
            button.className = "lesson-section-ai-trigger lesson-assign-btn inline-flex items-center gap-1 text-[10px] uppercase tracking-wider";
            button.title = "Assign this question to students";
            button.textContent = "Assign";
            button.addEventListener("mousedown", (event) => { event.preventDefault(); event.stopPropagation(); });
            button.addEventListener("click", (event) => {
              event.preventDefault();
              event.stopPropagation();
              const view = (element as { __view?: { state: { doc: import("@tiptap/pm/model").Node } } }).__view;
              const live = view?.state.doc ?? doc;
              const endpoint = assignmentEndpoints(live).find((item) => item.heading === heading && item.kind !== "incomplete-mcq")
                ?? assignmentEndpoints(live).find((item) => item.at === at && item.kind !== "incomplete-mcq");
              if (endpoint) requestAssign({ endpoint, source: "detected" });
            });
            element.appendChild(button);
          }
          return element;
        }, { side: -1, key: `lesson-assign:${kind}:${heading}:${at}` }))),
    };
  };
  return new Plugin({
    key: ASSIGN_ENDPOINTS,
    appendTransaction(transactions, _oldState, state) {
      if (!transactions.some((transaction) => transaction.docChanged) || transactions.some((transaction) => transaction.getMeta("skipNormalizeMcq"))) return null;
      const normalized = normalizeInlineMcqDocument(state.doc.toJSON());
      if (!normalized.changed) return null;
      const next = state.schema.nodeFromJSON(normalized.doc);
      let start = 0;
      let head = 0;
      while (head < Math.min(state.doc.childCount, next.childCount) && state.doc.child(head).eq(next.child(head))) {
        start += state.doc.child(head++).nodeSize;
      }
      let end = state.doc.content.size;
      let nextEnd = next.content.size;
      let previousTail = state.doc.childCount - 1;
      let nextTail = next.childCount - 1;
      while (previousTail >= head && nextTail >= head && state.doc.child(previousTail).eq(next.child(nextTail))) {
        end -= state.doc.child(previousTail--).nodeSize;
        nextEnd -= next.child(nextTail--).nodeSize;
      }
      return state.tr.replaceWith(start, end, next.content.cut(start, nextEnd));
    },
    state: { init: (_, state) => build(state.doc), apply: (tr, value) => tr.docChanged ? build(tr.doc) : value },
    props: { decorations: (state) => ASSIGN_ENDPOINTS.getState(state)?.decorations },
    view(editorView) {
      const attach = () => {
        editorView.dom.querySelectorAll(".lesson-assignment-end").forEach((el) => {
          (el as { __view?: typeof editorView }).__view = editorView;
        });
      };
      attach();
      return { update() { attach(); } };
    },
  });
}

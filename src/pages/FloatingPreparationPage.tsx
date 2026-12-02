import { loadLessonAction } from "@/lib/lessonnotes/lessonAction";
import { startLessonWorkflow } from "@/lib/diagnostics/lessonWorkflow";
// Floating Number Selection Page (Stage 1) — pure highlighter.
//
// Shows ONLY the worked solution for this subsection, rendered exactly like
// the Solution view (KaTeX, line breaks preserved, no numbering, no labels).
//
// The teacher selects any range with the mouse / finger. The moment they
// release, the selection becomes one highlight block — whether it's part of a
// word, one term, a full equation, or text spanning multiple lines. They can
// make as many separate selections as they want; each one becomes one
// floating-number block, in the order they were made.
//
import { hasProseWord, looksLikeWorkedSolutionRow } from "@/lib/notebook/proseGuard";
// Undo / Redo (buttons + ⌘Z / ⇧⌘Z) revert highlight actions.

import { tokenizerFor } from "@/lib/notebook/mathTokens";
import { createSelectionTrigger } from "@/lib/floating/selectionTrigger";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "@/lib/router-compat";
import { ArrowLeft, Copy, Download, Eraser, FileText, Loader2, Redo2, Sparkles, Undo2 } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  PAPER_LABELS, PAPER_SIZES, paperBackground,
  type PaperSize, type PaperStyle,
} from "@/lib/lessonnotes/paperThemes";
import { exportDocx } from "@/lib/lessonnotes/exportDocx";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import {
  compileBucket,
  removeRedundantGeneratedPower,
  type FloatingLine,
} from "@/lib/lessonnotes/floatingCompile";
import {
  LEADING_NOTE_UID,
  adoptLineIdentities,
  mintLineUid,
} from "@/lib/lessonnotes/lineIdentity";
import { keepPreparedFloatingLines } from "@/lib/lessonnotes/keepPreparedFloatingLines";
import { renderMathInline } from "@/lib/notebook/mathRender";
import { normaliseExponentSyntax, readableMathFallback } from "@/lib/notebook/exponentForm";
import { assertDisplaySafe } from "@/lib/notebook/mathDisplayGate";
import { cn } from "@/lib/utils";
import {
  buildSolutionItems,
  familyLabel,
  readSolutionObjects,
  isFloatableObject,
  isMathBuilderObject,
  isNoteObject,
  isDiagramActivity,
  isHighlightableObject,
  isPuzzleDiagram,
  assignNoteObjects,
  type SolutionObject,
} from "@/lib/floating/solutionItems";
import { Button } from "@/components/ui/button";
import { SolutionObjectView } from "@/components/lessonnotes/SolutionObjectView";
import { refreshHighlightDiagrams } from "@/lib/floating/diagramSource";

interface TokenRef { line: number; tok: number }
interface Highlight {
  /** PERMANENT line identity, minted once when the teacher makes the
   *  selection. Every floating number generated from this line carries it as
   *  `sourceUid`. Never recomputed, never positional. */
  uid?: string;
  groupId: number;
  tokens: TokenRef[];
  /** Tokenizer version the `tokens` indices were taken against. Absent on
   *  highlights saved before v2 (read with the original tokenizer). */
  tokVer?: 2;
  payload: string;
  /** Plain-text block sitting immediately above this highlight in the
   *  solution source. Becomes "Notebook N" on the Smartboard; empty
   *  string means no notebook (Line N appears alone). */
  precedingNotebook?: string;
  /** Synthetic row used when the solution begins with unhighlighted content. */
  notebookOnly?: boolean;
  /** Set when the highlight is a whole object (table, diagram, chart, …)
   *  rather than a run of text tokens. */
  object?: SolutionObject;
  /** Notes-layer objects (diagrams) that belong to THIS entry's note. They are
   *  never highlightable and never become floating numbers. */
  noteObjects?: SolutionObject[];
}

interface Snapshot { highlights: Highlight[]; nextId: number }

export const restorePersistedHighlights = (
  prior: (Highlight | { groupId: number; payload: string; notebookOnly?: boolean; precedingNotebook?: string; tokens?: TokenRef[]; tokVer?: number })[] | null,
): { highlights: Highlight[]; nextId: number } => {
  if (!prior || !Array.isArray(prior) || prior.length === 0) {
    return { highlights: [], nextId: 1 };
  }
  let nextRealId = 1;
  const restored: Highlight[] = [];
  for (const p of prior as any[]) {
    if (p?.notebookOnly === true) {
      const nb = String(p.precedingNotebook ?? "").trim();
      if (!nb) continue;
      restored.push({
        uid: typeof p.uid === "string" && p.uid ? p.uid : LEADING_NOTE_UID,
        groupId: -1,
        tokens: [],
        payload: "",
        precedingNotebook: nb,
        notebookOnly: true,
      });
      continue;
    }
    if (p?.object && typeof p.object === "object" && p.object.nodeType) {
      const obj = readSolutionObjects({ objects: [p.object] })[0];
      if (obj && (isFloatableObject(obj) || isDiagramActivity(obj))) {
        restored.push({
          uid: typeof p.uid === "string" && p.uid ? p.uid : mintLineUid(),
          groupId: nextRealId++,
          tokens: [],
          payload: String(p.payload ?? `[${obj.label}]`),
          precedingNotebook: String(p.precedingNotebook ?? ""),
          notebookOnly: false,
          object: obj,
        });
      }
      continue;
    }
    if (!Array.isArray(p?.tokens) || p.tokens.length === 0) continue;
    restored.push({
      uid: typeof p.uid === "string" && p.uid ? p.uid : mintLineUid(),
      groupId: nextRealId++,
      tokens: p.tokens as TokenRef[],
      ...(p.tokVer === 2 ? { tokVer: 2 as const } : {}),
      payload: String(p.payload ?? ""),
      precedingNotebook: String(p.precedingNotebook ?? ""),
      notebookOnly: false,
    });
  }
  return { highlights: restored, nextId: nextRealId };
};

/** Recompute notebook checkpoints from token order.
 *
 * Highlighted tokens become floating numbers. Unhighlighted tokens NEVER go
 * inside those floating chips; they become notebook checkpoints:
 *   • before the first highlight → a notebook-only first row
 *   • between highlight A and B → notebook for highlight A
 *   • after the final highlight → notebook for the final highlight */
export const looksLikeMathLine = looksLikeWorkedSolutionRow;



const stripMathLines = (text: string): string =>
  String(text ?? "")
    .split(/\r?\n/)
    .filter((l) => l.trim() && !looksLikeMathLine(l))
    .join("\n")
    .trim();

/**
 * Which tokenizer the highlights' `{line, tok}` indices belong to.
 *
 * Highlights saved before the fraction-aware tokenizer carry no `tokVer`; their
 * indices point into the ORIGINAL tokenizer's output, so a subsection with any
 * such highlight keeps reading its lines with it and nothing already saved
 * moves. A subsection with no text highlights, or only `tokVer: 2` ones, uses
 * v2. New highlights are stamped with the version in force, so the two kinds
 * never mix.
 */
export const highlightTokVersion = (source: Highlight[]): 1 | 2 =>
  source.some((h) => !h.notebookOnly && !h.object && h.tokens.length > 0 && h.tokVer !== 2) ? 1 : 2;

export const recomputeNotebooks = (
  source: Highlight[],
  lines: string[],
  /** NB-29: diagrams/tables in the write-up. Prose written AFTER a diagram
   *  belongs after the diagram, so the note span of the highlight above is
   *  cut at the diagram and the rest is reported in `objectNotes` by uid. */
  stops: ReadonlyArray<{ uid: string; line: number }> = [],
  objectNotes?: Map<string, string>,
): Highlight[] => {
  const realSource = source.filter((h) => !h.notebookOnly && h.tokens.length > 0);
  if (realSource.length === 0) return realSource;
  const tokenize = tokenizerFor(highlightTokVersion(realSource));
  const rows = lines.map((l) => tokenize(l));
  const flat: Array<{ line: number; tok: number; src: string; pos: number }> = [];
  rows.forEach((toks, line) => toks.forEach((src, tok) => flat.push({ line, tok, src, pos: flat.length })));
  const posByKey = new Map(flat.map((t) => [`${t.line}:${t.tok}`, t.pos] as const));
  // NB-29: a line the teacher highlighted only PART of ("French = 35" with
  // "= 35" highlighted) keeps its unhighlighted words as the note — the label
  // she reads before placing the value. The whole line looks like a worked
  // equation, so judging the line (not the leftover words) dropped every such
  // note. Fully unhighlighted lines keep the whole-line test.
  const partlyHighlighted = new Set(realSource.flatMap((h) => h.tokens.map((t) => t.line)));
  const leftoverIsProse = (line: number, fromPos: number, toPos: number): boolean => {
    const words = flat.filter((t) => t.line === line && t.pos >= fromPos && t.pos <= toPos).map((t) => t.src).join(" ");
    return hasProseWord(words) && !looksLikeMathLine(words);
  };
  const chunk = (fromPos: number, toPos: number): string => {
    if (toPos < fromPos) return "";
    const picked = flat.filter((t) =>
      t.pos >= fromPos && t.pos <= toPos && (partlyHighlighted.has(t.line)
        ? leftoverIsProse(t.line, fromPos, toPos)
        : !looksLikeMathLine(lines[t.line])),
    );
    const byLine = new Map<number, string[]>();
    for (const t of picked) {
      const arr = byLine.get(t.line) ?? [];
      arr.push(t.src);
      byLine.set(t.line, arr);
    }
    const joined = Array.from(byLine.entries())
      .sort((a, b) => a[0] - b[0])
      // A label left of a highlighted "= 35" keeps no dangling "=" / ":".
      .map(([line, toks]) => {
        const text = toks.join(" ").trim();
        return partlyHighlighted.has(line) ? text.replace(/^[=:≈]\s*|\s*[=:≈]$/g, "").trim() : text;
      })
      .filter(Boolean)
      .join("\n")
      .trim();
    // Note-purity: drop any math-shaped line so unhighlighted equations
    // never surface as prose notes.
    return stripMathLines(joined);
  };
  const ordered = realSource
    .map((h) => {
      const sorted = [...h.tokens].sort((a, b) => (a.line - b.line) || (a.tok - b.tok));
      const first = sorted[0] ?? { line: Number.MAX_SAFE_INTEGER, tok: 0 };
      const positions = sorted.map((t) => posByKey.get(`${t.line}:${t.tok}`)).filter((p): p is number => typeof p === "number");
      return {
        h,
        firstLine: first.line,
        firstTok: first.tok,
        start: positions.length ? Math.min(...positions) : Number.MAX_SAFE_INTEGER,
        end: positions.length ? Math.max(...positions) : -1,
      };
    })
    .sort((a, b) => (a.firstLine - b.firstLine) || (a.firstTok - b.firstTok));
  // First token position at or after each diagram's line.
  const stopPos = stops
    .map((stop) => ({ uid: stop.uid, pos: flat.find((t) => t.line >= stop.line)?.pos ?? flat.length }))
    .sort((a, b) => a.pos - b.pos);
  /** The note for [fromPos, toPos], minus the parts after a diagram inside
   *  that span (those go to the diagram). */
  const splitChunk = (fromPos: number, toPos: number): string => {
    const inside = stopPos.filter((stop) => stop.pos >= fromPos && stop.pos <= toPos + 1);
    if (!inside.length) return chunk(fromPos, toPos);
    inside.forEach((stop, k) => {
      const until = k + 1 < inside.length ? inside[k + 1].pos - 1 : toPos;
      objectNotes?.set(stop.uid, chunk(stop.pos, until));
    });
    return chunk(fromPos, inside[0].pos - 1);
  };
  const notebookByGroup = new Map<number, string>();
  for (let i = 0; i < ordered.length; i++) {
    const cur = ordered[i];
    const next = ordered[i + 1];
    notebookByGroup.set(cur.h.groupId, splitChunk(cur.end + 1, (next?.start ?? flat.length) - 1));
  }
  // Rule 1 Case B: any unhighlighted prose BEFORE the first highlight
  // becomes its OWN standalone notebook-only entry — never merged into
  // the following floating number. (Spec: notebook is always paired with
  // the highlight ABOVE it; leading prose has no highlight above, so it
  // stands alone with no floating number.)
  const leading = splitChunk(0, ordered[0].start - 1);
  const out = realSource.map((h) => ({ ...h, precedingNotebook: notebookByGroup.get(h.groupId) ?? "" }));
  if (leading) {
    out.unshift({
      uid: LEADING_NOTE_UID,
      groupId: -1,
      tokens: [],
      payload: "",
      precedingNotebook: leading,
      notebookOnly: true,
    });
  }
  return out;
};

/** Document position used to interleave object highlights with text ones.
 *  An object captured with `afterLine = L` sits immediately BEFORE line L. */
const firstLineOf = (h: Highlight): number => {
  if (h.object) return h.object.afterLine - 0.5;
  if (h.notebookOnly) return -1;
  return h.tokens.length ? Math.min(...h.tokens.map((t) => t.line)) : Number.MAX_SAFE_INTEGER;
};

export const orderedHighlights = (
  source: Highlight[],
  lines: string[],
  allObjects: SolutionObject[] = [],
) => {
  // Text highlights keep the existing notebook-checkpoint behaviour untouched.
  const textOnly = source.filter((h) => !h.object);
  const objects = source.filter((h) => !!h.object);
  const objectNotes = new Map<string, string>();
  const stops = objects.flatMap((h) => h.uid && h.object && Number.isFinite(h.object.afterLine)
    ? [{ uid: h.uid, line: h.object.afterLine }] : []);
  const withNotebooks = recomputeNotebooks(textOnly, lines, stops, objectNotes);
  const notedObjects = objects.map((h) => {
    if (!withNotebooks.length) return h;
    const note = (h.uid ? objectNotes.get(h.uid) : undefined) ?? "";
    return (h.precedingNotebook ?? "") === note ? h : { ...h, precedingNotebook: note };
  });
  const activeDiagramIds = new Set(objects.flatMap(({ object }) =>
    object && (isDiagramActivity(object) || isMathBuilderObject(object)) ? [object.objId] : []));
  const positioned = [...withNotebooks, ...notedObjects].map((entry) => ({ entry, pos: firstLineOf(entry) }));
  if (activeDiagramIds.size && withNotebooks.length === 0) {
    // A diagram-only selection still carries any prose before and after the
    // diagram as ordinary lesson notes, in the original document order.
    const boundaries = [...new Set([0, ...objects.map((h) => h.object!.afterLine), lines.length])]
      .sort((a, b) => a - b);
    for (let index = 0; index + 1 < boundaries.length; index++) {
      const start = boundaries[index];
      const prose = stripMathLines(lines.slice(start, boundaries[index + 1]).join("\n"));
      if (!prose) continue;
      positioned.push({
        pos: start,
        entry: {
          uid: `${LEADING_NOTE_UID}-${start}`,
          groupId: -1,
          tokens: [],
          payload: "",
          notebookOnly: true,
          precedingNotebook: prose,
        },
      });
    }
  }
  positioned.sort((a, b) => a.pos - b.pos);
  const merged = positioned.map(({ entry }) => entry);
  const { byIndex, leading } = assignNoteObjects(positioned,
    allObjects.filter((object) => !activeDiagramIds.has(object.objId)));
  const withObjects: Highlight[] = merged.map((h, i) => {
    const objs = byIndex.get(i);
    return objs && objs.length ? { ...h, noteObjects: objs } : h;
  });
  if (leading.length) {
    withObjects.unshift({
      uid: LEADING_NOTE_UID,
      groupId: -1,
      tokens: [],
      payload: "",
      precedingNotebook: "",
      notebookOnly: true,
      noteObjects: leading,
    });
  }
  return withObjects.map((h, i) => ({
    // The uid is the identity; groupId is only a display/order number.
    uid: h.uid ?? mintLineUid(),
    groupId: i + 1,
    tokens: h.tokens,
    ...(h.tokVer === 2 ? { tokVer: 2 as const } : {}),
    payload: h.payload,
    precedingNotebook: h.precedingNotebook ?? "",
    notebookOnly: h.notebookOnly === true,
    ...(h.object ? { object: h.object } : {}),
    ...(h.noteObjects?.length ? { noteObjects: h.noteObjects } : {}),
  }));
};


const coerceFloatingLine = (line: any): FloatingLine => removeRedundantGeneratedPower({
  lineId: String(line?.lineId ?? (typeof crypto !== "undefined" && "randomUUID" in crypto
    ? (crypto as any).randomUUID()
    : `line-${Math.random().toString(36).slice(2)}`)),
  equation: String(line?.equation ?? ""),
  fillers: Array.isArray(line?.fillers) ? line.fillers : [],
  containers: Array.isArray(line?.containers) ? line.containers : [],
  arrangement: Array.isArray(line?.arrangement) ? line.arrangement : [],
  explanation: typeof line?.explanation === "string" ? line.explanation : undefined,
  fillersSelected: Array.isArray(line?.fillersSelected) ? line.fillersSelected : undefined,
  containersSelected: Array.isArray(line?.containersSelected) ? line.containersSelected : undefined,
  // IDENTITY MUST SURVIVE: never drop the permanent link back to the line
  // this floating row was generated from.
  ...(line?.sourceUid ? { sourceUid: String(line.sourceUid) } : {}),
  ...(line?.questionId ? { questionId: String(line.questionId) } : {}),
  ...(typeof line?.groupId === "number" ? { groupId: line.groupId } : {}),
  ...(typeof line?.marks === "number" ? { marks: line.marks } : {}),
  ...(line?.table ? { table: line.table } : {}),
  ...(Array.isArray(line?.noteObjects) ? { noteObjects: line.noteObjects } : {}),
} as FloatingLine);


const FloatingPreparationPage = () => {
  const { notebookId, subsectionId } = useParams<{ notebookId: string; subsectionId: string }>();
  /** Live solution text handed over by the lesson note's Floating chip. */
  const handoff = (useLocation() as { state?: {
    solutionText?: string;
    problemText?: string;
    solutionObjects?: SolutionObject[];
  } }).state;
  const navigate = useNavigate();

  const [title, setTitle] = useState("");
  /** Which question this solution belongs to — shown in the header so a wrong
   *  pairing is visible immediately instead of silently. */
  const [questionLabel, setQuestionLabel] = useState("");

  const [paperSize, setPaperSize] = useState<PaperSize>("a4");
  const [paperStyle, setPaperStyle] = useState<PaperStyle>("ruled");
  const [objects, setObjects] = useState<SolutionObject[]>([]);
  const [lines, setLines] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const nextIdRef = useRef(1);
  const undoStack = useRef<Snapshot[]>([]);
  const redoStack = useRef<Snapshot[]>([]);
  const [, force] = useState(0);
  const refresh = () => force((n) => n + 1);
  // Dirty flag — only true after a teacher action, so the initial DB load
  // does NOT trigger an autosave that could clobber the saved highlights.
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const latestHighlightsRef = useRef<Highlight[]>([]);
  const linesRef = useRef<string[]>([]);
  const objectsRef = useRef<SolutionObject[]>([]);
  /** True when this solution already had a saved highlight state on load. */
  const priorSavedRef = useRef(false);

  const docRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    latestHighlightsRef.current = highlights;
  }, [highlights]);

  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);

  useEffect(() => {
    objectsRef.current = objects;
  }, [objects]);

  const seededRef = useRef(false);

  const saveHighlightState = useCallback(async (source: Highlight[]) => {
    if (!subsectionId) return false;
    const ordered = orderedHighlights(source, linesRef.current, objectsRef.current);
    const { data: ss, error: readError } = await supabase
      .from("notebook_subsections")
      .select("floating_lines, floating_highlights")
      .eq("id", subsectionId)
      .maybeSingle();
    if (readError || !ss) {
      toast({ title: "Could not read saved highlights", description: readError?.message ?? "The question could not be found.", variant: "destructive" });
      return false;
    }
    const persistedLines = Array.isArray((ss as any)?.floating_lines)
      ? ((ss as any).floating_lines as any[]).map(coerceFloatingLine)
      : [];
    const persistedHighlights = Array.isArray((ss as any)?.floating_highlights)
      ? ((ss as any).floating_highlights as any[])
      : [];
    // Legacy rows carry no `sourceUid`: adopt their identity ONCE against the
    // highlights they were generated from, then keep only the lines whose
    // source line still exists. Never keep/drop by equation text or position.
    const adopted = adoptLineIdentities(
      persistedHighlights as any[],
      persistedLines as any[],
      subsectionId,
    );
    const activeLines = keepPreparedFloatingLines(
      ordered,
      adopted.lines as unknown as FloatingLine[],
    );
    const { error } = await supabase
      .from("notebook_subsections")
      .update({
        floating_highlights: ordered as any,
        floating_lines: activeLines as any,
        floating_bucket: activeLines.length > 0 ? (compileBucket(activeLines) as any) : null,
      })
      .eq("id", subsectionId).select("id").single();
    if (error) {
      toast({ title: "Could not save highlights", description: error.message, variant: "destructive" });
      return false;
    }
    if (JSON.stringify(ordered) === JSON.stringify(orderedHighlights(latestHighlightsRef.current, linesRef.current, objectsRef.current))) {
      dirtyRef.current = false;
    }
    return true;
  }, [subsectionId]);

  const flushHighlightState = useCallback(async () => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (!dirtyRef.current) return true;
    return saveHighlightState(latestHighlightsRef.current);
  }, [saveHighlightState]);



  /* ---------- Paper size / type / export (same controls as Lesson Notes) ---------- */
  const updatePaper = useCallback(
    async (patch: { paper_size?: PaperSize; paper_style?: PaperStyle }) => {
      if (patch.paper_size) setPaperSize(patch.paper_size);
      if (patch.paper_style) setPaperStyle(patch.paper_style);
      if (!notebookId) return;
      const { error } = await supabase.from("notebooks").update(patch as any).eq("id", notebookId);
      if (error) {
        toast({ title: "Could not save paper settings", description: error.message, variant: "destructive" });
      }
    },
    [notebookId],
  );

  const handleExportDocx = useCallback(async () => {
    try {
      if (!notebookId) return;
      const { data, error } = await supabase.from("notebooks").select("document_json").eq("id", notebookId).single();
      if (error) throw error;
      await exportDocx(data.document_json ?? { type: "doc", content: [] }, title || "lesson-notes");
    } catch (e: any) {
      toast({ title: "DOCX export failed", description: String(e?.message ?? e), variant: "destructive" });
    }
  }, [notebookId, title]);

  /* ---------- Load solution-only content + prior highlights ---------- */
  useEffect(() => {
    if (!notebookId || !subsectionId) return;
    const controller = new AbortController();
    const end = startLessonWorkflow("floating.load");
    setLoading(true);
    setLoadError("");
    void loadLessonAction(async (signal) => {
      const [nb, ss, blocks] = await Promise.all([
        supabase.from("notebooks").select("title, paper_size, paper_style")
          .eq("id", notebookId).abortSignal(signal).single(),
        supabase.from("notebook_subsections").select("floating_highlights, notebook_sections!inner(notebook_id)")
          .eq("id", subsectionId).eq("notebook_sections.notebook_id", notebookId).abortSignal(signal).single(),
        supabase.from("notebook_blocks").select("kind, content_ascii, content_json, order_index")
          .eq("subsection_id", subsectionId).order("order_index", { ascending: true }).abortSignal(signal),
      ]);
      const error = nb.error ?? ss.error ?? blocks.error;
      if (error) throw error;
      return { nb: nb.data, ss: ss.data, blocks: blocks.data ?? [] };
    }, controller.signal).then(({ nb, ss, blocks }) => {
      if (controller.signal.aborted) return;
      const solBlock = blocks.find((block) => block.kind === "solution");
      const probBlock = blocks.find((block) => block.kind === "problem");
      const problem = handoff?.problemText ?? probBlock?.content_ascii ?? "";
      const firstLine = problem.split("\n").map((line) => line.trim()).find(Boolean) ?? "";
      setTitle(nb?.title ?? "");
      setPaperSize((nb?.paper_size as PaperSize) || "a4");
      setPaperStyle((nb?.paper_style as PaperStyle) || "ruled");
      setQuestionLabel(firstLine);
      const solution = handoff?.solutionText ?? solBlock?.content_ascii ?? "";
      setLines(solution.split("\n").map((line) => normaliseExponentSyntax(line.trimEnd())).filter((line) => line.trim()));
      const sourceObjects = handoff?.solutionObjects ?? readSolutionObjects(solBlock?.content_json);
      setObjects(sourceObjects);
      // Highlighted diagrams were saved as copies; draw them (and save them
      // again) from the lesson note's current diagram.
      const stored = ss?.floating_highlights;
      const prior = Array.isArray(stored) ? refreshHighlightDiagrams(stored as any[], sourceObjects) : stored;
      seededRef.current = false;
      priorSavedRef.current = Array.isArray(prior) && prior.length > 0;
      const restored = restorePersistedHighlights(Array.isArray(prior) ? prior as unknown as Highlight[] : null);
      setHighlights(restored.highlights);
      nextIdRef.current = restored.nextId;
      end();
    }).catch((error) => {
      if (controller.signal.aborted) return;
      end({ error });
      const message = error && typeof error === "object" && "message" in error ? String(error.message) : "";
      setLoadError(message || "Could not load this solution. Check your connection and retry.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [notebookId, subsectionId, handoff, attempt]);

  /* ---------- Diagram note-content seeding ----------
   * A diagram is never highlighted, so without this the teacher could leave
   * the page having "done nothing" and the diagram would never reach the
   * Floating Number page or the Smartboard note. Seeding runs only when it
   * cannot clobber a saved state: either highlights exist (and were restored)
   * or nothing was ever saved for this solution. */
  useEffect(() => {
    if (loading || loadError || seededRef.current) return;
    if (!objects.some(isNoteObject)) return;
    if (priorSavedRef.current && highlights.length === 0) return;
    seededRef.current = true;
    void saveHighlightState(highlights);
  }, [loading, loadError, objects, highlights, saveHighlightState]);


  /* ---------- Tokenized rows ---------- */
  // Structure-aware tokenizer (a matrix, summation, integral, limit, fraction
  // or root is ONE token). The version follows the saved highlights, see
  // `highlightTokVersion`, so existing highlights keep pointing at the same text.
  const tokVer = useMemo(() => highlightTokVersion(highlights), [highlights]);
  const rows = useMemo(() => {
    const tokenize = tokenizerFor(tokVer);
    return lines.map((l) => tokenize(l));
  }, [lines, tokVer]);

  /* ---------- Text + object stream, in document order ---------- */
  const items = useMemo(() => buildSolutionItems(lines, objects), [lines, objects]);
  const highlightedObjectIds = useMemo(
    () => new Set(highlights.filter((h) => h.object).map((h) => h.object!.objId)),
    [highlights],
  );


  const selectedSet = useMemo(() => {
    const s = new Set<string>();
    for (const h of highlights) for (const t of h.tokens) s.add(`${t.line}:${t.tok}`);
    return s;
  }, [highlights]);

  /* ---------- History ---------- */
  const pushHistory = useCallback(() => {
    undoStack.current.push({
      highlights: highlights.map((h) => ({ ...h, tokens: h.tokens.map((t) => ({ ...t })) })),
      nextId: nextIdRef.current,
    });
    if (undoStack.current.length > 100) undoStack.current.shift();
    redoStack.current = [];
  }, [highlights]);

  const applySnapshot = (snap: Snapshot) => {
    setHighlights(snap.highlights.map((h) => ({ ...h, tokens: h.tokens.map((t) => ({ ...t })) })));
    nextIdRef.current = snap.nextId;
  };

  const undo = useCallback(() => {
    const prev = undoStack.current.pop();
    if (!prev) return;
    redoStack.current.push({
      highlights: highlights.map((h) => ({ ...h, tokens: h.tokens.map((t) => ({ ...t })) })),
      nextId: nextIdRef.current,
    });
    applySnapshot(prev);
    dirtyRef.current = true;
    refresh();
  }, [highlights]);

  const redo = useCallback(() => {
    const nxt = redoStack.current.pop();
    if (!nxt) return;
    undoStack.current.push({
      highlights: highlights.map((h) => ({ ...h, tokens: h.tokens.map((t) => ({ ...t })) })),
      nextId: nextIdRef.current,
    });
    applySnapshot(nxt);
    dirtyRef.current = true;
    refresh();

  }, [highlights]);

  /* ---------- Selection → immediate commit ---------- */
  const captureSelection = useCallback(() => {
    const root = docRef.current;
    if (!root) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return;

    const tokenEls = Array.from(root.querySelectorAll<HTMLElement>("[data-tok-key]"));
    const touched: { line: number; tok: number; src: string }[] = [];
    for (const el of tokenEls) {
      if (range.intersectsNode(el)) {
        const [lineStr, tokStr] = (el.dataset.tokKey ?? "").split(":");
        const src = el.dataset.tokSrc ?? "";
        const line = Number(lineStr);
        const tok = Number(tokStr);
        if (!Number.isNaN(line) && !Number.isNaN(tok) && src) {
          touched.push({ line, tok, src });
        }
      }
    }
    sel.removeAllRanges();
    if (touched.length === 0) return;
    touched.sort((a, b) => (a.line - b.line) || (a.tok - b.tok));

    // Toggle: if any touched token is already inside an existing
    // highlight, remove that highlight (the user's way to undo it).
    const touchedKeys = new Set(touched.map((t) => `${t.line}:${t.tok}`));
    const overlapping = highlights.find((h) =>
      h.tokens.some((tk) => touchedKeys.has(`${tk.line}:${tk.tok}`)),
    );
    if (overlapping) {
      pushHistory();
      dirtyRef.current = true;
      setHighlights((prev) =>
        prev
          .filter((h) => h.groupId !== overlapping.groupId)
          .map((h, i) => ({ ...h, groupId: i + 1 })),
      );
      return;
    }

    // Build literal selected text (preserves newlines for multi-line).
    const parts: string[] = [];
    let curLine = touched[0].line;
    let lineBuf: string[] = [];
    const flush = () => { if (lineBuf.length) parts.push(lineBuf.join(" ")); lineBuf = []; };
    for (const t of touched) {
      if (t.line !== curLine) { flush(); curLine = t.line; }
      lineBuf.push(t.src);
    }
    flush();
    const payload = parts.join("\n");

    pushHistory();
    dirtyRef.current = true;
    setHighlights((prev) => [
      ...prev,
      {
        uid: mintLineUid(),
        groupId: nextIdRef.current++,
        tokens: touched.map(({ line, tok }) => ({ line, tok })),
        ...(highlightTokVersion(prev) === 2 ? { tokVer: 2 as const } : {}),
        payload,
      },
    ]);
  }, [highlights, pushHistory]);



  // Read the selection when a gesture ends (mouse, touch or pen) and, for touch
  // selection handles, shortly after `selectionchange` settles. The trigger
  // coalesces the several events of one gesture so a highlight is added once.
  const captureRef = useRef(captureSelection);
  useEffect(() => { captureRef.current = captureSelection; }, [captureSelection]);
  useEffect(() => {
    const trigger = createSelectionTrigger({
      capture: () => captureRef.current(),
      hasSelection: () => {
        const sel = window.getSelection();
        return !!sel && !sel.isCollapsed && sel.rangeCount > 0;
      },
    });
    const down = () => trigger.pointerDown();
    const up = () => trigger.gestureEnd();
    const change = () => trigger.selectionChange();
    window.addEventListener("pointerdown", down);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("mouseup", up);
    window.addEventListener("touchend", up);
    document.addEventListener("selectionchange", change);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("mouseup", up);
      window.removeEventListener("touchend", up);
      document.removeEventListener("selectionchange", change);
      trigger.dispose();
    };
  }, []);

  /* ---------- Keyboard shortcuts (undo / redo) ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if (!meta) return;
      if (e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if ((e.key.toLowerCase() === "z" && e.shiftKey) || e.key.toLowerCase() === "y") {
        e.preventDefault(); redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);


  const clearAll = useCallback(() => {
    if (highlights.length === 0) return;
    pushHistory();
    dirtyRef.current = true;
    setHighlights([]);
    nextIdRef.current = 1;
  }, [highlights.length, pushHistory]);

  /* ---------- One-click object highlight (tables / diagrams) ---------- */
  const toggleObject = useCallback((obj: SolutionObject) => {
    if (!isHighlightableObject(obj)) return;
    pushHistory();
    dirtyRef.current = true;
    setHighlights((prev) => {
      const already = prev.some((h) => h.object?.objId === obj.objId);
      if (already) return prev.filter((h) => h.object?.objId !== obj.objId);
      return [
        ...prev,
        {
          groupId: nextIdRef.current++,
          tokens: [],
          payload: `[${obj.label}]`,
          object: isPuzzleDiagram(obj)
            ? { ...obj, attrs: { ...obj.attrs, diagramActivity: true } }
            : obj,
        },
      ];
    });
  }, [pushHistory]);


  const removeHighlight = useCallback((groupId: number) => {
    pushHistory();
    dirtyRef.current = true;
    setHighlights((prev) =>
      prev.filter((h) => h.groupId !== groupId).map((h, i) => ({ ...h, groupId: i + 1 })),
    );
  }, [pushHistory]);

  /* ---------- Autosave highlights on every change ---------- */
  useEffect(() => {
    if (!dirtyRef.current || !subsectionId) return;
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      saveHighlightState(latestHighlightsRef.current);
    }, 300);
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [highlights, subsectionId, saveHighlightState]);

  useEffect(() => {
    return () => {
      flushHighlightState();
    };
  }, [flushHighlightState]);


  /* ---------- Generate ---------- */
  const generate = useCallback(async () => {
    if (!subsectionId || !notebookId) return;
    if (highlights.filter((h) => !h.notebookOnly).length === 0) {
      toast({ title: "Highlight something first", description: "Drag across any part of the solution." });
      return;
    }
    setSubmitting(true);
    const ok = await flushHighlightState();
    setSubmitting(false);
    if (!ok) {
      return;
    }
    navigate(`/lesson-notes/${notebookId}/floating/${subsectionId}`);
  }, [flushHighlightState, highlights, navigate, notebookId, subsectionId]);

  const summary = useMemo(() => {
    const realCount = highlights.filter((h) => !h.notebookOnly).length;
    if (realCount === 0) return "No highlights yet.";
    return `${realCount} highlight${realCount === 1 ? "" : "s"} ready.`;
  }, [highlights]);

  return (
    <div className="min-h-screen" style={{ background: "#15132a" }}>
      <header
        className="sticky top-0 z-30 backdrop-blur-md border-b border-foreground/10"
        style={{ background: "rgba(21,19,42,0.85)" }}
      >
        <div className="mx-auto max-w-5xl px-4 py-2.5 flex items-center gap-2">
          <button
            onClick={async () => {
              await flushHighlightState();
              navigate(`/lesson-notes/${notebookId}`);
            }}
            className="inline-flex items-center gap-1.5 text-sm text-foreground/70 hover:text-foreground px-2 py-1 rounded"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Lesson Note
          </button>
          <div className="flex-1 min-w-[140px] text-center">
            <p className="hidden lg:block text-[9px] uppercase tracking-[0.4em] text-foreground/40 truncate">
              Floating Number Selection
            </p>
            <h1 className="text-sm font-medium truncate text-foreground/90">
              {title || "Notebook"} — Solution
            </h1>
            {questionLabel ? (
              <p className="text-[10px] text-foreground/55 truncate" title={readableMathFallback(questionLabel)}>
                {renderMathInline(normaliseExponentSyntax(questionLabel), "fp-question")}
              </p>
            ) : null}

          </div>
          <div className="flex items-center gap-2 shrink-0 justify-end">
            <span className="hidden xl:inline text-[11px] text-foreground/55 mr-1">{summary}</span>

            <select
              value={paperSize}
              onChange={(e) => updatePaper({ paper_size: e.target.value as PaperSize })}
              className="text-xs bg-transparent border border-foreground/20 rounded px-1.5 py-1.5 text-foreground/85 hover:bg-foreground/10"
              title="Paper size"
            >
              {(Object.entries(PAPER_SIZES) as [PaperSize, { label: string }][]).map(([k, v]) => (
                <option key={k} value={k} style={{ color: "#15132a" }}>{v.label}</option>
              ))}
            </select>
            <select
              value={paperStyle}
              onChange={(e) => updatePaper({ paper_style: e.target.value as PaperStyle })}
              className="text-xs bg-transparent border border-foreground/20 rounded px-1.5 py-1.5 text-foreground/85 hover:bg-foreground/10"
              title="Paper type"
            >
              {(["plain", "ruled", "math", "grid", "dotted"] as PaperStyle[]).map((k) => (
                <option key={k} value={k} style={{ color: "#15132a" }}>{PAPER_LABELS[k]}</option>
              ))}
            </select>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md border border-foreground/20 text-foreground/80 hover:bg-foreground/10"
                  title="Export"
                >
                  <Download className="h-3.5 w-3.5" /> Export
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={handleExportDocx}>
                  <FileText className="h-4 w-4 mr-2" /> DOCX (Word, WPS, Google Docs)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => window.print()}>
                  <Download className="h-4 w-4 mr-2" /> PDF (via Print)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <button
              onClick={async () => {
                const text = lines.join("\n");
                if (!text.trim()) {
                  toast({ title: "Nothing to copy", description: "This solution is empty." });
                  return;
                }
                try {
                  await navigator.clipboard.writeText(text);
                  toast({ title: "Solution copied" });
                } catch {
                  toast({ title: "Couldn't copy", variant: "destructive" });
                }
              }}
              className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md border border-foreground/20 text-foreground/80 hover:bg-foreground/10"
              title="Copy the solution text"
            >
              <Copy className="h-3.5 w-3.5" /> Copy solution
            </button>
            <button
              onClick={undo}
              disabled={undoStack.current.length === 0}
              className="inline-flex items-center gap-1.5 text-sm px-2.5 py-1.5 rounded-md border border-foreground/20 text-foreground/80 hover:bg-foreground/10 disabled:opacity-40"
              title="Undo (⌘Z)"
            ><Undo2 className="h-3.5 w-3.5" /></button>
            <button
              onClick={redo}
              disabled={redoStack.current.length === 0}
              className="inline-flex items-center gap-1.5 text-sm px-2.5 py-1.5 rounded-md border border-foreground/20 text-foreground/80 hover:bg-foreground/10 disabled:opacity-40"
              title="Redo (⇧⌘Z)"
            ><Redo2 className="h-3.5 w-3.5" /></button>
            <button
              onClick={clearAll}
              disabled={highlights.length === 0}
              className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md border border-foreground/20 text-foreground/80 hover:bg-foreground/10 disabled:opacity-40"
            >
              <Eraser className="h-3.5 w-3.5" /> Clear
            </button>
            <button
              onClick={generate}
              disabled={loading || !!loadError || submitting || highlights.filter((h) => !h.notebookOnly).length === 0}
              className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-md disabled:opacity-50"
              style={{ background: "hsl(48 95% 60%)", color: "hsl(220 35% 12%)" }}
            >
              {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              {highlights.some((h) => h.object && isDiagramActivity(h.object)) ? "Continue to preparation" : "Generate Floating Numbers"}
            </button>
          </div>
        </div>
      </header>

      <main className="py-8 px-4">
        {loading ? (
          <div className="text-center text-foreground/60 py-20">
            <Loader2 className="h-4 w-4 animate-spin inline mr-2" /> Loading solution…
          </div>
        ) : loadError ? (
          <div className="mx-auto max-w-lg space-y-3 p-6 text-center text-sm" role="alert">
            <p>{loadError}</p>
            <Button type="button" variant="outline" onClick={() => setAttempt((n) => n + 1)}>Retry</Button>
          </div>
        ) : items.length === 0 ? (
          <div className="mx-auto max-w-3xl rounded-md p-8 text-center text-foreground/55 text-sm border border-border/40">
            This solution is still empty. Write or generate the solution in the
            lesson note, then come back to pick your floating numbers.
          </div>

        ) : (
          <div
            ref={docRef}
            className="rounded-md p-8 select-text"
            style={{
              width: `min(100%, ${PAPER_SIZES[paperSize].widthMm * (96 / 25.4)}px)`,
              marginLeft: "auto",
              marginRight: "auto",
              background: "hsl(0 0% 100%)",
              ...paperBackground(paperStyle),
              border: "1px solid hsl(220 15% 60% / 0.25)",
              color: "hsl(220 35% 18%)",
              lineHeight: "36px",
              fontSize: "18px",
            }}
          >
            {items.map((item) => {
              if (item.kind === "object") {
                const obj = item.object;
                const highlightable = isHighlightableObject(obj);
                const on = highlightable && highlightedObjectIds.has(obj.objId);
                if (isPuzzleDiagram(obj)) {
                  const name = obj.nodeType === "smartGraph" ? "graph" : "diagram";
                  return (
                    <div key={`obj-${obj.objId}`}
                      className={cn("my-2 flex items-start gap-2 rounded-md p-2 transition-colors",
                        on && "bg-yellow-200/60 ring-2 ring-yellow-500/70")}
                      style={{ lineHeight: "normal" }}>
                      <div className="min-w-0 overflow-x-auto">
                        <SolutionObjectView nodeType={obj.nodeType} attrs={obj.attrs} />
                      </div>
                      <button
                        type="button"
                        title={on ? `Return ${name} to notes` : `Highlight ${name}`}
                        aria-label={on ? `Return ${name} to notes` : `Highlight ${name}`}
                        aria-pressed={on}
                        onClick={() => toggleObject(obj)}
                        className={cn("mt-1 grid h-6 w-6 shrink-0 place-items-center rounded border text-sm focus-visible:outline-blue-600",
                          on ? "border-yellow-600 bg-yellow-500 text-white" : "border-slate-500 bg-white")}
                      >
                        {on ? "✓" : ""}
                      </button>
                    </div>
                  );
                }
                if (!highlightable) {
                  // NOTES LAYER — a diagram is permanent lesson content. It
                  // renders inline, exactly where it sits in the note: no card,
                  // no caption, no extra sheet. It can never be highlighted,
                  // numbered or converted into a Floating Number.
                  return (
                    <div
                      key={`obj-${obj.objId}`}
                      className="group/noteobj relative my-2 select-none"
                      style={{ lineHeight: "normal" }}
                      title={`${familyLabel(obj.family)} · notes content`}
                    >
                      <SolutionObjectView nodeType={obj.nodeType} attrs={obj.attrs} />
                      <span
                        className="pointer-events-none absolute right-0 top-0 rounded px-1.5 py-0.5 text-[11px] opacity-0 transition-opacity group-hover/noteobj:opacity-100"
                        style={{ background: "hsl(220 20% 96%)", color: "hsl(220 20% 45%)" }}
                      >
                        notes content
                      </span>
                    </div>
                  );
                }

                return (
                  <div
                    key={`obj-${obj.objId}`}
                    className={cn(
                      "my-4 rounded-md p-3 transition-colors",
                      on
                        ? "bg-yellow-200/60 ring-2 ring-yellow-500/70"
                        : "ring-1 ring-[hsl(220_15%_60%/0.3)]",
                    )}
                    style={{ lineHeight: "normal" }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleObject(obj)}
                      className="inline-flex items-center gap-2 text-[13px] font-medium mb-2 select-none"
                      style={{ color: "hsl(220 35% 22%)" }}
                    >
                      <span
                        className={cn(
                          "inline-flex h-4 w-4 items-center justify-center rounded-[3px] border text-[11px] leading-none",
                          on
                            ? "bg-yellow-500 border-yellow-600 text-white"
                            : "border-[hsl(220_20%_45%)] bg-white/70",
                        )}
                      >
                        {on ? "✓" : ""}
                      </span>
                      Highlight this {familyLabel(obj.family)}
                    </button>
                    <div className="overflow-x-auto">
                      <SolutionObjectView nodeType={obj.nodeType} attrs={obj.attrs} />
                    </div>
                  </div>
                );
              }
              const li = item.index;
              const toks = rows[li] ?? [];
              return (
                // WORKSHEET LAW: a solution line wraps INSIDE the page. It is
                // never one long horizontal string with its own sideways
                // scrollbar — each math token stays whole (inline-block) and
                // the line flows onto the next row when it runs out of width.
                <div key={`line-${li}`} className="min-w-0 break-words">

                  {toks.map((src, ti) => {
                    const key = `${li}:${ti}`;
                    const selected = selectedSet.has(key);
                    return (
                      <span
                        key={ti}
                        data-tok-key={key}
                        data-tok-src={src}
                        className={cn(
                          "inline-block align-baseline px-0.5 mr-1 rounded-sm transition-colors",
                          selected && "bg-yellow-300/80 ring-1 ring-yellow-500/40",
                        )}
                      >
                        {renderMathInline(src, `fp-${li}-${ti}`)}
                      </span>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}



        {highlights.length > 0 && !loading && (
          <div className="mx-auto max-w-3xl mt-6">
            <div
              className="rounded-md p-4"
              style={{ background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}
            >
              <div className="text-[10px] uppercase tracking-[0.3em] text-foreground/55 mb-2">
                Highlights (in the order you made them)
              </div>
              <ul className="space-y-1.5">
                {highlights.filter((h) => !h.notebookOnly).map((h) => {
                  const safePayload = h.object ? "" : assertDisplaySafe(h.payload).cleaned;
                  return (
                  <li key={h.groupId} className="flex items-start gap-2 text-sm text-foreground/85">
                    <span className="text-foreground/40 mt-0.5">•</span>
                    <span className="flex-1 break-words whitespace-pre-wrap text-[15px] leading-7">
                      {h.object
                        ? `Whole ${familyLabel(h.object.family).toLowerCase()}`
                        : renderMathInline(safePayload, `highlight-summary-${h.groupId}`)}
                    </span>
                    <button
                      onClick={() => removeHighlight(h.groupId)}
                      className="text-[11px] text-foreground/50 hover:text-foreground"
                    >
                      remove
                    </button>
                  </li>
                  );
                })}
              </ul>
              <p className="mt-3 text-[11px] text-foreground/45 italic">
                Each highlight becomes one floating-number block, in the order shown above.
              </p>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default FloatingPreparationPage;

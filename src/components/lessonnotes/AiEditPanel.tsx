import { startLessonWorkflow } from "@/lib/diagnostics/lessonWorkflow";
import { arrangePreservePaste } from "../../../supabase/functions/notebook-ai/preserveContentArrange";
import { MIXED_MCQ_GUIDANCE } from "@/lib/lessonnotes/inlineMcq";
// AI Edit Panel — opens after the teacher chooses "AI Edit" from the
// selection toolbar. Two stages:
//   STAGE 1 — instruction:  input + voice + Generate (Mode A) OR
//             empty Generate → show kind-specific suggestion chips (Mode B).
//             Compose mode also offers Preserve content, which arranges a
//             paste into lesson-note sessions without upscaling it.
//             Compose mode also offers Split into segments: a long pasted
//             test is cut into whole-question segments (the model's strength
//             limit) and processed one segment at a time — each Accept
//             inserts that segment and starts the next.
//   STAGE 2 — preview:      the proposed output only (the teacher's own
//             script is already shown above, never echoed back), with
//             Cancel / Apply Changes.
//
// The panel itself is renderer-agnostic — it talks to a parent via two
// callbacks (onGenerate, onApply) so the same component can be reused for
// the smartboard later.

import { registerTutorAction } from "@/lib/assistant/actions";
import { useEffect, useMemo, useRef, useState } from "react";
import { Sparkles, Loader2, Mic, Square, X, Check, RefreshCw, AlertTriangle, ImagePlus, Scissors } from "lucide-react";
import { cn } from "@/lib/utils";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { useRebuildProgress } from "@/hooks/useRebuildProgress";
import { bandValue } from "@/lib/progress/rebuildProgress";
import { RebuildProgressBar } from "@/components/common/RebuildProgressBar";
import { VoiceWave } from "./VoiceWave";
import { AutoTextarea } from "./AutoTextarea";
import {
  EDIT_SUGGESTIONS, SELECTION_KIND_LABELS,
} from "@/lib/lessonnotes/editSuggestions";
import type { SelectionKind } from "@/lib/lessonnotes/detectSelectionKind";
import { sanitizePresentation } from "@/lib/lessonnotes/outputHygiene";
import { structureGridFromObject } from "@/lib/floating/structureGrid";
import { StructureStage } from "@/components/structures/StructureStage";
import { aiTextToNodes, hasStructuredAiContent } from "@/lib/lessonnotes/aiToNodes";
import { renderMathInline } from "@/lib/notebook/mathRender";
import {
  DEFAULT_QUESTIONS_PER_SEGMENT, splitTestSegments, stripEchoedSource,
  type SegmentPosition, type TestSegment,
} from "@/lib/lessonnotes/splitTestSegments";
import { finaliseLessonImport } from "@/lib/lessonnotes/sessionArrange";
import { SELECTION_EDIT_ACTIONS } from "@/lib/lessonnotes/selectionEditActions";

const BOLD_SESSION_LINE = /^[ \t]*\*\*[^*\n]+\*\*[ \t]*$/m;
const BOLD_SESSION_LINE_ONE = /^\s*\*\*([^*\n]+)\*\*\s*$/;

export interface AiEditTarget {
  text: string;
  kind: SelectionKind;
  json?: unknown;
  /** "compose" = opened from the top bar with nothing highlighted: the teacher
   *  pastes/types content and Accept INSERTS it. Default "replace". */
  mode?: "replace" | "compose";
  /** Pictures the AI reads and rebuilds as native objects (never inserted). */
  images?: string[];
  /** Compose only: arrange the paste without upscaling or inventing problems. */
  preserve?: boolean;
  /** Compose only: this run carries ONE segment of a split test. `text` is
   *  that segment alone, so each request stays short. */
  segment?: SegmentPosition;
}

interface Props {
  open: boolean;
  target: AiEditTarget | null;
  /** Run AI with the given instruction; resolve with the proposed new text. */
  onGenerate: (instruction: string, target: AiEditTarget, signal?: AbortSignal) => Promise<string>;
  /** Apply the proposed text back to the document. False keeps the preview open. */
  onApply: (proposed: string) => boolean | Promise<boolean>;
  onSelectionAction?: (action: (typeof SELECTION_EDIT_ACTIONS)[number]["id"]) => boolean | "blocked";
  onClose: () => void;
  /** Render a preview (current and proposed) — usually the math renderer. */
  renderPreview?: (text: string) => React.ReactNode;
  /**
   * One-click mode: hide the instruction textarea, voice, and suggestion
   * chips. Generate calls onGenerate("", target) directly and the preview
   * exposes a Regenerate button. Used by the floating-numbers page where
   * "AI Edit" always means "regenerate floating numbers for this line".
   */
  simpleMode?: boolean;
  /** Caption shown above the Generate button in simple mode. */
  simpleCaption?: string;
  /** Label for the primary action (defaults to "Generate"). */
  generateLabel?: string;
  /** Optional custom renderer for the proposed result (e.g. chips). */
  renderProposed?: (proposed: string) => React.ReactNode;
  /**
   * Optional diagnostic checklist (e.g. from floating-number AI Edit).
   * The panel reads it via a getter so the parent can refresh it after
   * each generation without re-creating the prop identity.
   */
  getDiagnostics?: () => AiEditDiagnostics | null;
  /** Strength limit for Split into segments: whole questions per segment.
   *  Defaults to DEFAULT_QUESTIONS_PER_SEGMENT. */
  questionsPerSegment?: number;
}

export type AiEditDiagStatus = "pass" | "fail" | "fixed";
export interface AiEditDiagItem { id: string; label: string; status: AiEditDiagStatus; detail?: string }
export interface AiEditRecovery {
  reason: "structure_not_decomposed" | "law_violation" | "missing_terms" | "unknown";
  summary: string;
  hints: string[];
  suggestedInstructions: string[];
  canRevert: boolean;
}
export interface AiEditDiagnostics {
  status: "clean" | "fixed" | "unresolved";
  items: AiEditDiagItem[];
  recovery?: AiEditRecovery;
}

export function AiEditPanel({
  open, target, onGenerate, onApply, onSelectionAction, onClose, renderPreview,
  simpleMode = false, simpleCaption, generateLabel, renderProposed, getDiagnostics,
  questionsPerSegment = DEFAULT_QUESTIONS_PER_SEGMENT,
}: Props) {
  const [instruction, setInstruction] = useState("");
  const [composeText, setComposeText] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const addFiles = (files: FileList | File[] | null) => {
    for (const f of Array.from(files ?? [])) {
      if (!f.type.startsWith("image/")) continue;
      const r = new FileReader();
      r.onload = () => setImages((prev) => [...prev, String(r.result)].slice(0, 4));
      r.readAsDataURL(f);
    }
  };
  const onPaste = (e: React.ClipboardEvent) => {
    const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
    if (files.length) { e.preventDefault(); addFiles(files); }
  };
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<"generate" | "preserve" | null>(null);
  const [proposed, setProposed] = useState<string | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [diag, setDiag] = useState<AiEditDiagnostics | null>(null);
  const [revealedCount, setRevealedCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Split test: the whole-question segments, which one is in the propose
  // area, and which pipeline (Generate / Preserve) each segment runs through.
  const [segments, setSegments] = useState<TestSegment[] | null>(null);
  const [segIndex, setSegIndex] = useState(0);
  const [segAction, setSegAction] = useState<"generate" | "preserve">("generate");
  // Percentage bar for the run. One request, no streamed signal, so it eases
  // by time (scaled to how much content is being rebuilt) and only reaches
  // 100% when the proposal has actually arrived.
  const runStartedAt = useRef(0);
  const runSizeRef = useRef(0);
  const progressPercent = useRebuildProgress(
    busy,
    (now) => bandValue([5, 95], now - runStartedAt.current, 20_000 + Math.min(120_000, runSizeRef.current * 15)),
    { succeeded: error == null && proposed != null },
  );
  const abortRef = useRef<AbortController | null>(null);
  const voice = useVoiceInput(setInstruction as any);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const structuredPreview = (text: string) => aiTextToNodes(text).map((node, index) => {
    const child = node?.type === "paragraph" ? node.content?.[0] : node;
    if (child?.type === "mathStructure" && child.attrs?.kind === "matrix") {
      const attrs = child.attrs.attrs ?? {};
      const rows = Number(attrs.rows) || 1;
      const cols = Number(attrs.cols) || 1;
      const slots = child.content ?? [];
      return (
        <div key={index} className="my-2 inline-grid gap-x-4 gap-y-1 border-x-2 border-foreground px-2 py-1"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(2rem, auto))` }}>
          {Array.from({ length: rows * cols }, (_, i) => (
            <span key={i} className="text-center">{renderMathInline(slots[i]?.content?.[0]?.text ?? "")}</span>
          ))}
        </div>
      );
    }
    if (child?.type === "mathVisual" && child.attrs?.attrs?.mathBuilder) {
      const grid = structureGridFromObject({
        nodeType: "mathVisual", attrs: child.attrs, objId: "preview", family: "table", label: "Object", afterLine: 0,
      });
      if (grid) return (
        <div key={index} className="my-2"><StructureStage
          structureId={grid.structureId} structureAttrs={grid.structureAttrs} cells={grid.cells} /></div>
      );
    }
    if (child?.type === "geometryDiagram") {
      const scene = child.attrs?.scene ?? {};
      const objs: any[] = Array.isArray(scene.objects) ? scene.objects : [];
      const count = (t: string) => objs.filter((o) => o.type === t && !o.hidden).length;
      const rec = scene.meta?.reconstruction;
      const pts = objs.filter((o) => o.type === "point" && !o.hidden);
      const pos = (id: string) => objs.find((o) => o.id === id);
      return (
        <div key={index} className="my-2 rounded-md border border-foreground/20 p-2 text-xs space-y-1">
          <div className="font-medium">Editable 2D geometry</div>
          <svg viewBox={`0 0 ${scene.bounds?.width ?? 360} ${scene.bounds?.height ?? 260}`} className="w-full max-h-48 text-foreground">
            {objs.filter((o) => o.type === "segment" || o.type === "line" || o.type === "ray").map((o) => {
              const a = pos(o.a), b = pos(o.b);
              return a && b ? <line key={o.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="currentColor" strokeWidth={1.5} /> : null;
            })}
            {objs.filter((o) => o.type === "circle").map((o) => {
              const c = pos(o.center);
              return c ? <circle key={o.id} cx={c.x} cy={c.y} r={o.r} fill="none" stroke="currentColor" strokeWidth={1.5} /> : null;
            })}
            {pts.map((p) => (
              <g key={p.id}><circle cx={p.x} cy={p.y} r={2.4} fill="currentColor" />
                {p.label && <text x={p.x + 5} y={p.y - 5} fontSize={13} fill="currentColor">{p.label}</text>}</g>
            ))}
          </svg>
          <div className="text-foreground/65">
            {count("point")} points · {count("segment") + count("line") + count("ray")} lines · {count("angle")} angles · {count("circle")} circles
            {rec?.relations?.length ? ` · ${rec.relations.map((r: any) => `${r.a} ${r.kind === "parallel" ? "∥" : "⊥"} ${r.b}`).join(", ")}` : ""}
          </div>
          {rec && (rec.confidence !== "high" || rec.unclear?.length) && (
            <div className="flex gap-1 items-start rounded bg-destructive/10 text-destructive p-1.5">
              <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
              <span>Check this diagram ({rec.confidence} confidence){rec.unclear?.length ? `: ${rec.unclear.join("; ")}` : ""}</span>
            </div>
          )}
        </div>
      );
    }
    if (child && child.type !== "paragraph" && child.type !== "mathBlock" && child.type !== "text" && child.type !== "heading" && child.type !== "mathVisual" && child.type !== "mathStructure") {
      return <div key={index} className="my-2 rounded-md border border-foreground/20 p-2 text-xs">Editable {child.type} object</div>;
    }
    if (child?.type === "mathVisual" && child.attrs?.family === "smarttable") {
      const attrs = child.attrs.attrs ?? {};
      const headers: string[] = Array.isArray(attrs.headers) ? attrs.headers : [];
      const cells: string[][] = Array.isArray(attrs.cells) ? attrs.cells : [];
      return (
        <div key={index} className="my-2 overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            {headers.length > 0 && <thead><tr>{headers.map((cell, i) => <th key={i} className="border border-foreground/30 p-1.5">{renderMathInline(cell)}</th>)}</tr></thead>}
            <tbody>{cells.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c} className="border border-foreground/30 p-1.5 text-center">{renderMathInline(cell)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    }
    const source = node?.type === "mathBlock"
      ? node.attrs?.value
      : node?.content?.map((part: any) => part.text ?? part.attrs?.value ?? "").join("");
    return source ? <div key={index}>{renderPreview ? renderPreview(source) : source}</div> : null;
  });

  /** Never show raw syntax in a preview: structured proposals use the same
   * parser as Apply; plain text keeps the existing math renderer. */
  const plainPreview = (text: string) => {
    if (hasStructuredAiContent(text)) return structuredPreview(text);
    const clean = sanitizePresentation(text ?? "");
    return renderPreview ? renderPreview(clean) : clean;
  };
  /** Arranged compose output: bold session lines ("**Question 1**") show as
   *  bold headings, each with its own content under it. */
  const safePreview = (text: string) => {
    if (!compose || !BOLD_SESSION_LINE.test(text ?? "")) return plainPreview(text);
    const parts: React.ReactNode[] = [];
    let buf: string[] = [];
    const flush = () => {
      const chunk = buf.join("\n");
      buf = [];
      if (chunk.trim()) parts.push(<div key={parts.length}>{plainPreview(chunk)}</div>);
    };
    for (const line of String(text).split("\n")) {
      const m = line.match(BOLD_SESSION_LINE_ONE);
      if (m) {
        flush();
        parts.push(<div key={parts.length} className="mt-2 font-bold" data-session-heading="">{m[1]}</div>);
        continue;
      }
      buf.push(line);
    }
    flush();
    return <>{parts}</>;
  };

  // Reset when the panel opens for a fresh selection.
  useEffect(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setBusyAction(null);
    setError(null);
    if (!open) return;
    setInstruction("");
    setComposeText("");
    setImages([]);
    setProposed(null);
    setShowSuggestions(false);
    setDiag(null);
    setRevealedCount(0);
    setSegments(null);
    setSegIndex(0);
    setSegAction("generate");
    // Autofocus the input.
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 50);
    return () => {
      clearTimeout(focusTimer);
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [open, target?.text]);

  const suggestions = useMemo(
    () => (target ? EDIT_SUGGESTIONS[target.kind] ?? [] : []),
    [target],
  );

  // Reveal diagnostic rows one at a time for a "check, check, check" feel.
  useEffect(() => {
    if (!diag) return;
    if (revealedCount >= diag.items.length) return;
    const t = window.setTimeout(() => setRevealedCount((c) => c + 1), 280);
    return () => window.clearTimeout(t);
  }, [diag, revealedCount]);

  const compose = target?.mode === "compose";
  /** `seg` = run only that segment of a split test (state may lag a render). */
  const runWith = async (
    text: string,
    extra?: Partial<AiEditTarget>,
    seg?: { list: TestSegment[]; index: number },
    record?: ReturnType<typeof startLessonWorkflow>,
  ) => {
    if (!target) return;
    const active = compose && seg ? seg.list[seg.index] : undefined;
    if (!active && compose && !composeText.trim() && !text && !images.length) {
      setError("Paste or type some content, or write an instruction, first.");
      return;
    }
    // A new request always supersedes the previous one.
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    runStartedAt.current = Date.now();
    // What the teacher wrote — sent once, never echoed back as the proposal.
    const source = active ? active.text : ((compose ? composeText : target.text) ?? "");
    runSizeRef.current = source.length;
    setBusy(true);
    setBusyAction(extra?.preserve ? "preserve" : "generate");
    setError(null);
    setDiag(null);
    setRevealedCount(0);
    try {
      const position: SegmentPosition | undefined = active && seg
        ? { index: seg.index, total: seg.list.length, firstQuestion: active.firstQuestion, lastQuestion: active.lastQuestion }
        : undefined;
      const localPreserve = compose && extra?.preserve && images.length === 0 ? arrangePreservePaste(source) : null;
      const result = localPreserve ?? await onGenerate([text, MIXED_MCQ_GUIDANCE].filter(Boolean).join("\n\n"), {
        ...target,
        ...(compose ? { text: source } : {}),
        // Pictures go with the first segment only, so later prompts stay short.
        images: active && seg && seg.index > 0 ? [] : images,
        ...extra,
        ...(position ? { segment: position } : {}),
      }, ctrl.signal);
      if (ctrl.signal.aborted) return;
      // Never hand the teacher's own script back as the proposal. Preserve is
      // a faithful arrangement by design; simple mode renders its own chips.
      const unechoed = simpleMode || extra?.preserve ? result : stripEchoedSource(source, result);
      // Compose output is always arranged into sessions: it starts with a
      // bold session, each question sits above its own solution, and a
      // solution never repeats its question.
      const shown = compose && !simpleMode && unechoed.trim()
        ? finaliseLessonImport(unechoed, { firstQuestion: position?.firstQuestion })
        : unechoed;
      if (!shown.trim() && result.trim()) {
        record?.({ error: new Error("unchanged"), method: "ai" });
        setError("AI only returned your script unchanged, so there is nothing new to propose.");
        return;
      }
      record?.({ method: "ai" });
      setProposed(shown);
      const d = getDiagnostics?.() ?? null;
      setDiag(d);
      // Start reveal immediately with first row visible.
      if (d && d.items.length > 0) setRevealedCount(1);
    } catch (e: unknown) {
      if (ctrl.signal.aborted) return;
      record?.({ error: e, method: "ai" });
      // Failures, timeouts, quota — reported HERE only. The teacher's content
      // is never touched.
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg || "AI could not complete this edit.");
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null;
      if (!ctrl.signal.aborted) {
        setBusy(false);
        setBusyAction(null);
      }
    }
  };

  /** Stop an in-flight request without touching the note. */
  const cancelRequest = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
    setBusyAction(null);
  };

  // Mathemagine Tutor passes a spoken instruction straight to this panel.
  const runWithRef = useRef(runWith);
  runWithRef.current = runWith;
  useEffect(() => {
    if (!open || !target) return;
    return registerTutorAction("aiedit.run", async (args) => {
      const text = String(args.instruction ?? "").trim();
      if (!text) return { ok: false, say: "What should AI Edit change?" };
      setInstruction(text);
      setShowSuggestions(false);
      await runWithRef.current(text);
      return { ok: true, say: "AI Edit has a proposal ready. Review it, then accept or ask me for another change." };
    });
  }, [open, target]);

  const currentSeg = segments ? { list: segments, index: segIndex } : undefined;

  const handleGenerate = async () => {
    if (!target) return;
    if (compose && currentSeg) {
      setSegAction("generate");
      setShowSuggestions(false);
      await runWith(instruction.trim(), undefined, currentSeg);
      return;
    }
    if (simpleMode) {
      setShowSuggestions(false);
      await runWith(instruction.trim());
      return;
    }
    if (instruction.trim() || compose) {
      setShowSuggestions(false);
      await runWith(instruction.trim());
    } else {
      setShowSuggestions(true);
    }
  };

  /** Arrange the paste into lesson-note sessions without upscaling it. */
  const handlePreserve = async () => {
    if (!target || !compose) return;
    if (!currentSeg && !composeText.trim() && !images.length) {
      setError("Paste the lesson or solutions you want preserved.");
      return;
    }
    setShowSuggestions(false);
    if (currentSeg) setSegAction("preserve");
    await runWith(instruction.trim(), { preserve: true }, currentSeg);
  };

  /** Split the pasted test into whole-question segments (strength limit) and
   *  send segment 1 to the propose area. Accept moves on to the next one. */
  const handleSplit = async () => {
    if (!target || !compose) return;
    const list = splitTestSegments(composeText, { questionsPerSegment });
    if (!list.length) {
      setError("Paste the test you want split into segments.");
      return;
    }
    setSegments(list);
    setSegIndex(0);
    setSegAction("generate");
    setShowSuggestions(false);
    await runWith(instruction.trim(), undefined, { list, index: 0 });
  };

  /** Leave split mode; the full paste is used again. */
  const exitSplit = () => {
    setSegments(null);
    setSegIndex(0);
  };

  const handlePickSuggestion = async (label: string) => {
    setInstruction(label);
    await runWith(label);
  };

  /** One step: the highlighted text is already the target. The action runs on that selection only. */
  const runSelectionAction = async (action: (typeof SELECTION_EDIT_ACTIONS)[number]) => {
    const end = action.id === "mcq" ? startLessonWorkflow("mcq.convert") : undefined;
    try {
      const local = onSelectionAction?.(action.id);
      if (local) {
        end?.(local === "blocked" ? { error: { code: "selection_blocked" }, method: "local" } : { method: "local" });
        return;
      }
    } catch (error) {
      end?.({ error, method: "local" });
      setError("Could not apply this edit. Select the complete question and try again.");
      return;
    }
    setInstruction(action.label);
    setShowSuggestions(false);
    await runWith(action.instruction, undefined, undefined, end);
  };

  /** Accept — apply the proposal to exactly the selected range. */
  const handleApply = async () => {
    if (proposed == null) return;
    setError(null);
    try {
      const applied = await onApply(proposed);
      if (applied && segments && segIndex + 1 < segments.length) {
        // Segment accepted through the normal apply path — load the next one.
        const next = segIndex + 1;
        setSegIndex(next);
        setProposed(null);
        setDiag(null);
        await runWith(
          instruction.trim(),
          segAction === "preserve" ? { preserve: true } : undefined,
          { list: segments, index: next },
        );
      } else if (applied) {
        setSegments(null);
        onClose();
      }
      else setError(compose ? "The content could not be inserted into the note. Your proposal is still here—try again." : "The accepted edit could not replace the highlighted content. Your proposal is still here—highlight the content again and retry.");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg || "The accepted edit could not be applied.");
    }
  };

  /** Edit again — keep the proposal in view and take a further instruction. */
  const handleEditAgain = () => {
    setProposed(null);
    setError(null);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  /** Cancel — leave the note exactly as it was. */
  const handleCancel = () => {
    cancelRequest();
    onClose();
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-label="AI Edit"
      // Non-modal on purpose: while AI works the teacher can still scroll,
      // type, save and navigate the lesson note behind this pane.
      className="fixed inset-y-0 right-0 z-40 w-full sm:w-[420px] max-w-full flex flex-col bg-background border-l border-foreground/15 shadow-2xl"
    >
      <div className="px-4 py-3 border-b flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-primary" />
        <h2 className="text-sm font-medium">{compose ? "AI Edit — new content" : "AI Edit"}</h2>
        {target && !compose && (
          <span className="text-[10px] uppercase tracking-wider text-foreground/55">
            · {SELECTION_KIND_LABELS[target.kind]}
          </span>
        )}
        <button
          type="button"
          onClick={handleCancel}
          className="ml-auto p-1 rounded hover:bg-foreground/10"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

        {/* Selected content preview (highlight mode only). */}
        {target && !compose && (
          <div className="px-4 py-3 border-b bg-foreground/5">
            <p className="text-[10px] uppercase tracking-wider text-foreground/55 mb-1">Selected</p>
            <div className="text-sm max-h-24 overflow-auto whitespace-pre-wrap break-words">
              {safePreview(target.text)}
            </div>
          </div>
        )}

        {compose && segments && (
          <div
            data-testid="segment-status"
            className="mx-4 mt-3 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs flex items-center gap-2"
          >
            <Scissors className="h-3.5 w-3.5 text-primary shrink-0" />
            <span className="flex-1">
              <span className="font-medium">Segment {segIndex + 1} of {segments.length}</span>
              <span className="text-foreground/65">
                {" "}· questions {segments[segIndex].firstQuestion}–{segments[segIndex].lastQuestion}
                {segIndex + 1 < segments.length
                  ? ` · ${segments.length - segIndex - 1} remaining — Accept to continue`
                  : " · last segment"}
              </span>
            </span>
            <button
              type="button"
              onClick={exitSplit}
              disabled={busy}
              className="text-[11px] px-2 py-0.5 rounded border border-foreground/20 hover:bg-foreground/5 disabled:opacity-50"
            >
              Stop splitting
            </button>
          </div>
        )}

        {error && (
          <div className="mx-4 mt-3 rounded-md border border-red-400/40 bg-red-50 dark:bg-red-950/20 p-3 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span className="flex-1">
              {error}
              <span className="block mt-1 text-[11px] opacity-80">
                Your content was not changed. Adjust the instruction and try again.
              </span>
            </span>
          </div>
        )}

        {proposed == null ? (
          <div className="flex-1 overflow-auto p-4 space-y-3">
            {!compose && !simpleMode && (
              <div data-testid="selection-ai-actions" className="space-y-2">
                <p className="text-[10px] uppercase tracking-wider text-foreground/55">On this selection</p>
                <div className="flex flex-wrap gap-1.5">
                  {SELECTION_EDIT_ACTIONS.map((action) => (
                    <button
                      key={action.id}
                      type="button"
                      disabled={busy}
                      data-testid={`ai-edit-action-${action.id}`}
                      onClick={() => runSelectionAction(action)}
                      className="text-xs px-2 py-1 rounded border border-primary/30 bg-primary/5 hover:bg-primary/10 disabled:opacity-50"
                    >
                      {action.label}
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-foreground/55">Or write a custom instruction below. Only the highlighted text is changed.</p>
              </div>
            )}
            {compose && (
              <div className="space-y-1" onPaste={onPaste}>
                <p className="text-[10px] uppercase tracking-wider text-foreground/55">
                  Paste or type content (a lesson, question, maths, anything)
                </p>
                <AutoTextarea
                  value={composeText}
                  onChange={(e) => {
                    setComposeText(e.target.value);
                    // A changed paste invalidates the computed segments.
                    if (segments) exitSplit();
                  }}
                  placeholder="Paste a lesson from ChatGPT, a question, a paragraph…"
                  minRows={8}
                  maxRows={20}
                  className="w-full text-sm leading-relaxed bg-transparent border border-foreground/15 rounded-md p-2 outline-hidden focus:border-foreground/40 placeholder:text-foreground/40"
                />
                <p className="text-[10px] uppercase tracking-wider text-foreground/55 pt-2">
                  Instruction (optional)
                </p>
              </div>
            )}
            {simpleMode && simpleCaption && (
              <p className="text-xs text-foreground/65 leading-snug">{simpleCaption}</p>
            )}
            <div onPaste={onPaste}>
            <AutoTextarea
              textareaRef={inputRef}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  handleGenerate();
                }
              }}
              placeholder={
                simpleMode
                  ? "Optional: tell AI what to fix or how you want it…"
                  : compose ? "e.g. structure this as a lesson note, or: write two worked examples on…" : "Custom instruction for this selection…"
              }
              minRows={simpleMode ? 3 : 4}
              maxRows={12}
              className="w-full text-sm leading-relaxed bg-transparent border border-foreground/15 rounded-md p-2 outline-hidden focus:border-foreground/40 placeholder:text-foreground/40"
            />
            </div>


            {images.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {images.map((src, i) => (
                  <div key={i} className="relative">
                    <img src={src} alt={`Attached picture ${i + 1}`} className="h-14 w-14 object-cover rounded border border-foreground/20" />
                    <button type="button" onClick={() => setImages((p) => p.filter((_, j) => j !== i))}
                      className="absolute -top-1.5 -right-1.5 rounded-full bg-background border border-foreground/20 p-0.5" title="Remove">
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                <p className="w-full text-[10px] text-foreground/55">Pictures are read and rebuilt as editable objects — they are not pasted into the note.</p>
              </div>
            )}
            {(voice.listening || voice.transcribing) && (
              <VoiceWave level={voice.level} seconds={voice.seconds} />
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => (voice.listening ? voice.stop() : voice.start())}
                className={cn(
                  "p-1.5 rounded hover:bg-foreground/5 transition",
                  voice.listening && "text-red-500 animate-pulse bg-red-500/10",
                )}
                title={voice.listening ? "Stop recording" : "Record"}
              >
                {voice.listening ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              </button>
              {!simpleMode && (
                <>
                  <button type="button" onClick={() => fileRef.current?.click()}
                    className="p-1.5 rounded hover:bg-foreground/5 transition" title="Add a picture (diagram, table, lesson)">
                    <ImagePlus className="h-4 w-4" />
                  </button>
                  <input ref={fileRef} type="file" accept="image/*" multiple hidden
                    onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
                </>
              )}
              <span className="text-[10px] uppercase tracking-wider text-foreground/55">
                {voice.listening
                  ? "recording — tap to stop"
                  : voice.transcribing
                    ? "transcribing…"
                    : simpleMode ? "type · speak (optional)" : "type or speak"}
              </span>

              <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                {compose && !simpleMode && (
                  <button
                    type="button"
                    onClick={handleSplit}
                    disabled={busy}
                    title={`Split a long test into segments of up to ${questionsPerSegment} whole questions and build it one segment at a time`}
                    className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded border border-foreground/20 hover:bg-foreground/5 disabled:opacity-50"
                  >
                    <Scissors className="h-3 w-3" />
                    Split into segments
                  </button>
                )}
                {compose && !simpleMode && (
                  <button
                    type="button"
                    onClick={handlePreserve}
                    disabled={busy}
                    className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
                  >
                    {busy && busyAction === "preserve" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                    Preserve content
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
                >
                  {busy && busyAction !== "preserve" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                  {generateLabel ?? "Generate"}
                </button>
              </div>
            </div>

            {!simpleMode && showSuggestions && !busy && suggestions.length > 0 && (
              <div className="pt-2 border-t border-foreground/10 space-y-1.5">
                <p className="text-[10px] uppercase tracking-wider text-foreground/55">
                  Suggestions for {SELECTION_KIND_LABELS[target!.kind]}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => handlePickSuggestion(s)}
                      className="text-xs px-2 py-1 rounded border border-foreground/15 hover:bg-foreground/10"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-auto p-4 space-y-3">
            {diag && diag.items.length > 0 && (
              <div className="rounded-md border border-foreground/15 p-3 space-y-1.5 bg-foreground/[0.02]">
                <p className="text-[10px] uppercase tracking-wider text-foreground/55 mb-1">
                  Smart check
                </p>
                {diag.items.slice(0, revealedCount).map((it) => {
                  const icon =
                    it.status === "pass" ? "✓" :
                    it.status === "fixed" ? "✦" : "✗";
                  const color =
                    it.status === "pass" ? "text-emerald-600" :
                    it.status === "fixed" ? "text-blue-600" : "text-red-600";
                  return (
                    <div key={it.id} className="flex items-start gap-2 text-xs">
                      <span className={cn("font-bold tabular-nums w-3", color)}>{icon}</span>
                      <div className="flex-1">
                        <span className={it.status === "fail" ? "text-foreground" : "text-foreground/80"}>
                          {it.status === "fixed" ? `Fixed: ${it.label}` : it.label}
                        </span>
                        {it.detail && it.status === "fail" && (
                          <span className="block text-[10px] text-foreground/55">{it.detail}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
                {revealedCount < diag.items.length && (
                  <div className="flex items-center gap-2 text-xs text-foreground/55">
                    <Loader2 className="h-3 w-3 animate-spin" /> checking…
                  </div>
                )}
                {revealedCount >= diag.items.length && (
                  <p className={cn(
                    "text-[11px] pt-1 mt-1 border-t border-foreground/10",
                    diag.status === "clean" && "text-emerald-700",
                    diag.status === "fixed" && "text-blue-700",
                    diag.status === "unresolved" && "text-amber-700",
                  )}>
                    {diag.status === "clean" && "All checks passed — floating numbers are correct."}
                    {diag.status === "fixed" && "Errors found and fixed. Review the chips below."}
                    {diag.status === "unresolved" && "Auto-fix could not resolve this line. Choose a recovery step below."}
                  </p>
                )}
              </div>
            )}

            {diag?.status === "unresolved" && diag.recovery && revealedCount >= diag.items.length && (
              <div className="rounded-md border border-amber-400/40 bg-amber-50/60 dark:bg-amber-900/10 p-3 space-y-2">
                <p className="text-[10px] uppercase tracking-wider text-amber-700 font-semibold">
                  Recovery steps
                </p>
                <p className="text-xs text-foreground/80">{diag.recovery.summary}</p>
                {diag.recovery.hints.length > 0 && (
                  <ol className="list-decimal list-inside space-y-0.5 text-[11px] text-foreground/75">
                    {diag.recovery.hints.map((h, i) => <li key={i}>{h}</li>)}
                  </ol>
                )}
                {diag.recovery.suggestedInstructions.length > 0 && (
                  <div className="pt-1 space-y-1">
                    <p className="text-[10px] uppercase tracking-wider text-foreground/55">
                      Try one of these
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {diag.recovery.suggestedInstructions.map((s, i) => (
                        <button
                          key={i}
                          type="button"
                          disabled={busy}
                          onClick={() => setInstruction(s)}
                          className={cn(
                            "text-[11px] px-2 py-1 rounded border border-amber-500/40 hover:bg-amber-100/60 dark:hover:bg-amber-800/20 disabled:opacity-50 text-left",
                            instruction.trim() === s && "bg-amber-100/80 dark:bg-amber-800/25",
                          )}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="pt-2 border-t border-amber-400/30 space-y-1.5">
                  <p className="text-[10px] uppercase tracking-wider text-foreground/55">
                    Or write your own instruction
                  </p>
                  <AutoTextarea
                    value={instruction}
                    onChange={(e) => setInstruction(e.target.value)}
                    placeholder="Tell AI exactly what to change…"
                    minRows={3}
                    maxRows={10}
                    className="w-full text-xs leading-relaxed bg-transparent border border-foreground/15 rounded-md p-2 outline-hidden focus:border-foreground/40 placeholder:text-foreground/40"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={voice.listening ? voice.stop : voice.start}
                      className={cn(
                        "p-1 rounded hover:bg-foreground/5 transition",
                        voice.listening && "text-red-500 animate-pulse bg-red-500/10",
                      )}
                      title={voice.listening ? "Stop voice" : "Speak"}
                    >
                      <Mic className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy || !instruction.trim()}
                      onClick={() => runWith(instruction.trim())}
                      className="ml-auto inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-50"
                    >
                      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                      Regenerate
                    </button>
                  </div>
                </div>
                {diag.recovery.canRevert && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="w-full text-[11px] px-2 py-1 rounded border border-foreground/20 hover:bg-foreground/5"
                  >
                    Keep current chips and close
                  </button>
                )}
              </div>
            )}

            <p className="text-[10px] uppercase tracking-wider text-foreground/55">Preview changes</p>
            <div className="grid grid-cols-1 gap-3">
              {/* Proposed only: the teacher's own content is already shown in
                  "Selected" above (or in their paste), so it is not repeated. */}
              <div className="rounded-md border border-primary/30 bg-primary/5 p-2">
                <p className="text-[10px] uppercase tracking-wider text-primary mb-1">Proposed</p>
                <div className="text-sm whitespace-pre-wrap break-words">
                  {renderProposed ? renderProposed(proposed) :
                    safePreview(proposed)}
                </div>
              </div>
              {simpleMode && (
                <div className="flex">
                  <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={busy}
                    className="ml-auto inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded border border-foreground/20 hover:bg-foreground/5 disabled:opacity-50"
                  >
                    {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                    Regenerate
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {progressPercent != null && (
          <div className="px-4 pb-2">
            <RebuildProgressBar
              percent={progressPercent}
              label={progressPercent === 100 ? "Done" : "Rebuilding the content step by step"}
            />
          </div>
        )}

        <div className="border-t px-4 py-3 flex items-center gap-2">
          <button
            type="button"
            onClick={handleCancel}
            className="text-xs px-3 py-1.5 rounded border border-foreground/15 hover:bg-foreground/10 inline-flex items-center gap-1"
          >
            <X className="h-3 w-3" /> Cancel
          </button>
          {busy && (
            <button
              type="button"
              onClick={cancelRequest}
              className="ml-auto text-xs px-3 py-1.5 rounded border border-foreground/20 hover:bg-foreground/5 inline-flex items-center gap-1.5"
            >
              <Square className="h-3 w-3" /> Stop
            </button>
          )}
          {!busy && proposed != null && (
            <>
              <button
                type="button"
                onClick={handleEditAgain}
                className="ml-auto text-xs px-3 py-1.5 rounded border border-foreground/20 hover:bg-foreground/5 inline-flex items-center gap-1.5"
              >
                <RefreshCw className="h-3 w-3" /> Edit again
              </button>
              <button
                type="button"
                onClick={handleApply}
                className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded bg-primary text-primary-foreground hover:opacity-90"
              >
                <Check className="h-3 w-3" />{" "}
                {compose && segments && segIndex + 1 < segments.length
                  ? `Accept — insert & start segment ${segIndex + 2}`
                  : compose ? "Accept — insert into note" : "Accept"}
              </button>
            </>
          )}
        </div>
    </div>
  );
}

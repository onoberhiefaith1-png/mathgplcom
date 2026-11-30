// Selection Toolbar — Google-Docs / iOS-style quick-action popover that
// appears the moment the teacher highlights any non-empty range in the
// TipTap editor. Powered by @tiptap/extension-bubble-menu.
//
// Buttons: Copy · Cut · Delete · Duplicate · Comment · AI Edit ✨
// AI Edit opens the AiEditPanel (sibling component); the bubble hides
// while the panel is open so it doesn't fight the panel UI.

import { BubbleMenu } from "@tiptap/react/menus";
import type { Editor } from "@tiptap/react";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, Scissors, Trash2, CopyPlus, MessageSquare, Sparkles, BookOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "@/hooks/use-toast";
import {
  detectSelectionKindFromSlice,
  type SelectionKind,
} from "@/lib/lessonnotes/detectSelectionKind";
import {
  expandSelectionToStructures,
  rangeToStructuralPayload,
  writeStructuralClipboard,
} from "@/lib/lessonnotes/structuralClipboard";

export interface SelectionSnapshot {
  from: number;
  to: number;
  text: string;
  json: unknown;
  kind: SelectionKind;
}

interface Props {
  editor: Editor | null;
  /** Hide the bubble while the AI panel is open. */
  suppressed?: boolean;
  onAiEdit: (snap: SelectionSnapshot) => void;
  /** Convert the highlighted content into a real Mathemagine Session in place. */
  onMakeSession?: (snap: SelectionSnapshot) => void;
}

const BUBBLE_OPTIONS = { placement: "top" as const };

export function SelectionToolbar({ editor, suppressed, onAiEdit, onMakeSession }: Props) {
  const [pill, setPill] = useState<{ top: number; left: number } | null>(null);
  // BubbleMenu dispatches a transaction when these options change. Inline
  // objects/functions recreated by that transaction feed back indefinitely.
  const shouldShow = useCallback(({ editor: activeEditor, state }: { editor: Editor; state: Editor["state"] }) => {
    if (suppressed || state.selection.empty) return false;
    return !activeEditor.isActive("codeBlock");
  }, [suppressed]);
  useEffect(() => {
    if (!editor) return;
    const update = () => {
      const { from, to, empty } = editor.state.selection;
      if (suppressed || empty || from === to || editor.isActive("codeBlock")) {
        setPill(null);
        return;
      }
      try {
        const start = editor.view.coordsAtPos(from);
        const end = editor.view.coordsAtPos(Math.max(from, to - 1));
        const top = Math.min(window.innerHeight - 40, Math.max(start.bottom, end.bottom) + 6);
        const left = Math.min(window.innerWidth - 96, Math.max(8, Math.min(start.left, end.left)));
        setPill((current) => current?.top === top && current.left === left ? current : { top, left });
      } catch {
        setPill(null);
      }
    };
    update();
    editor.on("selectionUpdate", update);
    editor.on("transaction", update);
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      editor.off("selectionUpdate", update);
      editor.off("transaction", update);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [editor, suppressed]);
  if (!editor) return null;

  const captureSnapshot = (): SelectionSnapshot | null => {
    const { empty } = editor.state.selection;
    if (empty) return null;
    // A mathematical expression is one object: grow the range so neither end
    // cuts through a matrix, fraction or radical. Copying part of a matrix
    // copies the whole matrix, brackets and cells included.
    const { from, to } = expandSelectionToStructures(
      editor.state,
      editor.state.selection.from,
      editor.state.selection.to,
    );
    const slice = editor.state.doc.slice(from, to);
    // textBetween skips atom math nodes. Use a leafText resolver so MathInline /
    // MathBlock contribute their LaTeX value, otherwise selections that contain
    // only math would send an empty selectionText to the edge function.
    const text = editor.state.doc.textBetween(from, to, "\n", (leaf: any) => {
      const v = leaf?.attrs?.value;
      if (typeof v === "string" && v.length) return v;
      return "";
    });
    const kind = detectSelectionKindFromSlice(slice as any);
    return { from, to, text, json: (slice.content as any).toJSON?.() ?? null, kind };
  };

  /** Structural copy: the clipboard carries the maths OBJECT (html) plus a
   *  readable plain-text flavour for other apps. */
  const putOnClipboard = async (snap: SelectionSnapshot): Promise<boolean> => {
    const payload = rangeToStructuralPayload(editor.state, snap.from, snap.to);
    return writeStructuralClipboard(payload);
  };

  const copy = async () => {
    const snap = captureSnapshot();
    if (!snap) return;
    const ok = await putOnClipboard(snap);
    toast(ok ? { title: "Copied" } : { title: "Copy failed", variant: "destructive" });
  };

  const cut = async () => {
    const snap = captureSnapshot();
    if (!snap) return;
    await putOnClipboard(snap);
    editor.chain().focus().deleteRange({ from: snap.from, to: snap.to }).run();
  };


  const del = () => {
    const snap = captureSnapshot();
    if (!snap) return;
    editor.chain().focus().deleteRange({ from: snap.from, to: snap.to }).run();
  };

  const duplicate = () => {
    const snap = captureSnapshot();
    if (!snap || !snap.json) return;
    const containsAuthoritativeDiagram = (value: unknown): boolean => {
      if (!value || typeof value !== "object") return false;
      const record = value as { type?: string; content?: unknown[] };
      if (record.type === "geometryDiagram") return true;
      return Array.isArray(record.content) && record.content.some(containsAuthoritativeDiagram);
    };
    // One question owns one authoritative geometry scene. It can be copied as
    // data from the diagram's own action row, but never cloned inside the note.
    if (containsAuthoritativeDiagram(snap.json)) {
      toast({ title: "This question already has its diagram" });
      return;
    }
    const snapshotJson = snap.json as { content?: unknown[] } | unknown[] | null;
    const fragment = Array.isArray(snapshotJson) ? snapshotJson : snapshotJson?.content ?? null;
    if (!fragment) return;
    editor.chain().focus().insertContentAt(snap.to, fragment).run();
  };

  const comment = () => {
    toast({ title: "Comments coming soon" });
  };

  const handleAiEdit = () => {
    const snap = captureSnapshot();
    if (!snap) return;
    onAiEdit(snap);
  };

  return (
    <>
    {pill && createPortal(
      <button
        type="button"
        data-testid="selection-ai-edit"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleAiEdit}
        style={{ position: "fixed", top: pill.top, left: pill.left }}
        className="z-50 inline-flex items-center gap-1 rounded-full border border-foreground/15 bg-popover px-2.5 py-1 text-xs font-medium text-primary shadow-md"
        title="AI Edit this selection"
      >
        <Sparkles className="h-3.5 w-3.5" /> AI Edit
      </button>,
      document.body,
    )}
    <BubbleMenu
      editor={editor}
      options={BUBBLE_OPTIONS}
      shouldShow={shouldShow}
      className="z-40"
    >
      <div
        className={cn(
          "flex items-center gap-0.5 rounded-md border border-foreground/15 bg-popover text-popover-foreground",
          "shadow-md px-1 py-1",
        )}
        onMouseDown={(e) => e.preventDefault()}
      >
        <ToolBtn label="Copy" onClick={copy}><Copy className="h-3.5 w-3.5" /></ToolBtn>
        <ToolBtn label="Cut" onClick={cut}><Scissors className="h-3.5 w-3.5" /></ToolBtn>
        <ToolBtn label="Delete" onClick={del}><Trash2 className="h-3.5 w-3.5" /></ToolBtn>
        <ToolBtn label="Duplicate" onClick={duplicate}><CopyPlus className="h-3.5 w-3.5" /></ToolBtn>
        <ToolBtn label="Comment" onClick={comment}><MessageSquare className="h-3.5 w-3.5" /></ToolBtn>
        {/* AI Edit is an EDITOR, not a generator: available in every mode,
            including Manual, because the teacher explicitly asks for it. */}
        <div className="w-px h-4 bg-foreground/15 mx-0.5" />
        <button
          type="button"
          data-testid="bubble-ai-edit"
          onClick={handleAiEdit}
          className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-primary/10 hover:bg-primary/20 text-primary"
          title="AI Edit"
        >
          <Sparkles className="h-3.5 w-3.5" /> AI Edit
        </button>
        {/* Session — converts the highlighted content into a real lesson
            session (Example, Solution, Classwork, …) in place. */}
        {onMakeSession && (
          <button
            type="button"
            onClick={() => {
              const snap = captureSnapshot();
              if (snap) onMakeSession(snap);
            }}
            className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-foreground/5 hover:bg-foreground/10"
            title="Make this a Session"
          >
            <BookOpen className="h-3.5 w-3.5" /> Session
          </button>
        )}
      </div>
    </BubbleMenu>
    </>
  );
}

function ToolBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="p-1.5 rounded hover:bg-foreground/10 transition-colors"
    >
      {children}
    </button>
  );
}

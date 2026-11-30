// Writes a puzzle cut on the floating-number page back to the lesson note,
// where the diagram lives. See `diagramSource.ts` for the rule.

import { supabase } from "@/integrations/supabase/client";
import type { GeometryScene } from "@/lib/geometry/scene";
import type { SolutionObject } from "./solutionItems";
import { applyPuzzleToDocument, applyPuzzleToObjects, type Scene } from "./diagramSource";

const db = supabase as any;

/** True when the lesson note (its Solution block or document) now holds the puzzle. */
export async function storePuzzleOnLessonNote(
  subsectionId: string,
  notebookId: string,
  object: SolutionObject,
  scene: GeometryScene,
): Promise<boolean> {
  const raw = scene.meta?.diagramPuzzle;
  const puzzle = raw && typeof raw === "object" ? raw as Record<string, unknown> : undefined;
  const fallback = scene as unknown as Scene;
  try {
    let stored = false;
    const { data: blocks, error } = await db.from("notebook_blocks")
      .select("id, content_json").eq("subsection_id", subsectionId).eq("kind", "solution");
    if (error) throw error;
    for (const block of (blocks ?? []) as { id: string; content_json: unknown }[]) {
      const { json, changed } = applyPuzzleToObjects(block.content_json, object, puzzle, fallback);
      if (!changed) continue;
      const { error: blockError } = await db.from("notebook_blocks").update({ content_json: json }).eq("id", block.id);
      if (blockError) throw blockError;
      stored = true;
    }
    const diagramId = object.diagramId ?? object.attrs?.diagramId;
    if (typeof diagramId === "string" && diagramId) {
      const { data: notebook, error: notebookError } = await db.from("notebooks")
        .select("document_json").eq("id", notebookId).maybeSingle();
      if (notebookError) throw notebookError;
      const live = applyPuzzleToDocument(notebook?.document_json, diagramId, puzzle, fallback);
      if (live.changed) {
        const { error: docError } = await db.from("notebooks").update({ document_json: live.doc }).eq("id", notebookId);
        if (docError) throw docError;
        stored = true;
      }
      // Pages of other subtopics live on their own rows.
      const { data: subtopics } = await db.from("notebook_subtopics")
        .select("id, document_json").eq("notebook_id", notebookId);
      for (const subtopic of (subtopics ?? []) as { id: string; document_json: unknown }[]) {
        const result = applyPuzzleToDocument(subtopic.document_json, diagramId, puzzle, fallback);
        if (!result.changed) continue;
        const { error: subtopicError } = await db.from("notebook_subtopics")
          .update({ document_json: result.doc, updated_at: new Date().toISOString() }).eq("id", subtopic.id);
        if (subtopicError) throw subtopicError;
        stored = true;
      }
    }
    return stored;
  } catch (error) {
    console.warn("[floating] puzzle not stored on the lesson note", error);
    return false;
  }
}

// Loads the Smartboard structure of one lesson note: its sections, their
// question rows (notebook_subsections) and the blocks inside them.
//
// WHY THIS SHAPE. The rows used to be fetched with an embedded join filter
// (`notebook_sections!inner(notebook_id)` + `.eq("notebook_sections.notebook_id", id)`).
// Under row-level security Postgres cannot push that join filter below the
// policies, so it scanned and policy-checked EVERY block / question row in the
// whole database for each open. As the tables grew this hit the statement
// timeout (HTTP 500, code 57014): the board got no sections at all, showed only
// its title card ("1 / 1") and Next / Previous were disabled.
//
// Now: read this note's section ids first (indexed by notebook_id), then read
// subsections and blocks by `section_id IN (...)` — a plain indexed predicate
// that Postgres applies before the policies. A failure is reported, never
// turned into an empty lesson.

export type StructureRows = {
  sections: Record<string, unknown>[];
  subsections: Record<string, unknown>[];
  blocks: Record<string, unknown>[];
};

type Result = { data: unknown; error: { message?: string; code?: string } | null };
type Query = PromiseLike<Result> & {
  select: (columns: string) => Query;
  eq: (column: string, value: string) => Query;
  in: (column: string, values: string[]) => Query;
  order: (column: string, opts?: { ascending?: boolean }) => Query;
};
export type StructureClient = { from: (table: string) => unknown };

export class NotebookStructureError extends Error {
  constructor(public readonly table: string, message: string, public readonly code?: string) {
    super(message);
    this.name = "NotebookStructureError";
  }
}

/** Ids per request: keeps the URL short for very long notes. */
export const SECTION_ID_CHUNK = 80;
const RETRIES = 2;

const isTimeout = (error: { code?: string; message?: string } | null) =>
  !!error && (error.code === "57014" || /statement timeout/i.test(error.message ?? ""));

async function run(table: string, build: () => PromiseLike<Result>): Promise<Record<string, unknown>[]> {
  let last: { message?: string; code?: string } | null = null;
  for (let attempt = 0; attempt <= RETRIES; attempt += 1) {
    const { data, error } = await build();
    if (!error) return (data ?? []) as Record<string, unknown>[];
    last = error;
    if (!isTimeout(error)) break;
  }
  throw new NotebookStructureError(table, last?.message ?? "Could not load the lesson", last?.code);
}

export async function loadNotebookStructureRows(client: StructureClient, notebookId: string): Promise<StructureRows> {
  const from = (table: string) => client.from(table) as Query;
  const sections = await run("notebook_sections", () =>
    from("notebook_sections").select("*").eq("notebook_id", notebookId).order("order_index"));
  const ids = sections.map((row) => String(row.id)).filter(Boolean);
  if (ids.length === 0) return { sections, subsections: [], blocks: [] };
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += SECTION_ID_CHUNK) chunks.push(ids.slice(i, i + SECTION_ID_CHUNK));
  const byChunk = (table: string) => Promise.all(chunks.map((chunk) =>
    run(table, () => from(table).select("*").in("section_id", chunk).order("order_index")))).then((parts) =>
    parts.flat().sort((a, b) => Number(a.order_index ?? 0) - Number(b.order_index ?? 0)));
  const [subsections, blocks] = await Promise.all([byChunk("notebook_subsections"), byChunk("notebook_blocks")]);
  return { sections, subsections, blocks };
}

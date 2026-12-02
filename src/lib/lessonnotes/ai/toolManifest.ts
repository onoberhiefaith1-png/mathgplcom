// Workspace Tool Manifest — the single list of platform tools the AI
// Generator is allowed to drive.
//
// The manifest is DERIVED, not hand-written:
//   • every entry of the Asset Library registry (symbols, structures,
//     diagrams, graphs, tables, manipulatives, measurement, real-world)
//   • every editor node that represents a workspace tool
//
// Adding a new asset or a new workspace node therefore grants the AI
// permission to use it with no further work — the future-proof rule.

import { ALL_ASSETS, searchAssets } from "@/lib/lessonnotes/assets/registry";
import type { AssetDef } from "@/lib/lessonnotes/assets/types";
import { SOLID_DEFS } from "@/lib/geometry3d/scene3d";

export interface WorkspaceTool {
  /** Directive id the AI writes, e.g. `smartTable`. */
  id: string;
  label: string;
  /** One-line description injected into the AI prompt. */
  usage: string;
  /** Example directive shown to the model. */
  example: string;
}

/** Node-backed workspace tools (the toolbar buttons a teacher would press). */
export const NODE_TOOLS: WorkspaceTool[] = [
  {
    id: "mathBuilder",
    label: "Math Builders",
    usage:
      'When showing a worked number-base conversion, LCM/HCF ladder, prime factorisation ladder, long division, two-set Venn diagram, two-stage probability tree, bar chart or pie chart, insert the corresponding editable Math Builder on its own line at the relevant solution step. Use verticalAddition, verticalSubtraction, verticalMultiplication, baseAddition, baseSubtraction, baseMultiplication, or decimalArithmetic for the corresponding column method. Supply first and second as unsigned numerals. All three vertical tools accept base (2 to 36, default 10); the base variants default to 2. Supply operation=add or subtract for decimalArithmetic. The app computes the working. For baseConversion pass decimal and base (2 to 36); the app calculates the steps. For lcmLadder, hcfLadder or primeLadder give divisors separated by pipes and one pipe-separated number row per step, including the starting and final rows (semicolon-separated). For shortDivision or longDivision give divisor and dividend. For baseDivision also give base (2 to 36), with dividend and divisor written in that base. For polynomialLongDivision give dividend and divisor as polynomial expressions using the same variable and ^ for powers, for example 2s^3-3s^2+4s-7 and s-2. The app computes the aligned quotient, products and remainder. For syntheticDivision give the integer root of the linear divisor and pipe-separated coefficients (highest power first, including zeros). For squareRootWorking give a nonnegative integer radicand; the builder stops at the integer root and remainder. The app calculates and aligns the working. For venn pass two sets and four counts in order left only, intersection, right only, outside (use pipes). For factorTree pass a composite whole number. For mappingDiagram pass domain, range, and outputs as pipe-separated lists, exactly one output per domain item, using the labels in range. For probabilityTree pass six labels and six probabilities separated by pipes, one sibling pair at a time (root outcomes, outcomes from the first branch, then outcomes from the second branch). For pieChart pass labels and angles separated by pipes, with the angles in degrees totalling 360. For lineGraph, scatterPlot, coordinateGraph, frequencyPolygon, or ogive, pass semicolon-separated x,y points. Give optional xLabel, yLabel, xRange and yRange (min,max). Line, frequency and cumulative plots use increasing x coordinates; cumulative counts never fall. For multipleBarChart or stackedBarChart give categories and series separated by pipes, heights with one row per category separated by semicolons and one value per series separated by pipes, and optional axisMax and yLabel. For histogram give boundaries and frequencies separated by pipes (one frequency per interval) and optional axisMax. For pictogram or dotPlot give pipe-separated labels and counts, with a positive key for pictogram and increasing numeric labels for dotPlot. For boxPlot pass five summary measures in order, separated by pipes. For stemLeaf give pipe-separated stems and matching rows of sorted leaf digits. For numberLine give increasing pipe-separated points or an interval such as [2|5), and optional axisRange as min,max. For bestFitLine give observed x,y points separated by semicolons and optional positive vertical tolerance. For mathBranching give start and pipe-separated branches like 1:+3|1:×2|2:−1, numbering nodes from one in creation order. For setRelationship give relation (subset, equal, disjoint, or overlap), optional setA and setB, and pipe-separated items and placements using the region labels in the examples. For classification give pipe-separated groups, items and placements, using + between groups for a single item. For barChart pass pipe-separated labels and values, an axisMax at least as high as the tallest bar, and optional title, axisLabel and pipe-separated hex colors. Use the given numbers, complete the worked example, and avoid inventing data.',
    example: [
      '[[tool:mathBuilder kind="verticalAddition" first="687" second="458"]]',
      '[[tool:mathBuilder kind="verticalSubtraction" first="702" second="486"]]',
      '[[tool:mathBuilder kind="verticalMultiplication" first="36" second="24"]]',
      '[[tool:mathBuilder kind="baseAddition" first="1011" second="110" base="2"]]',
      '[[tool:mathBuilder kind="baseSubtraction" first="1000" second="11" base="2"]]',
      '[[tool:mathBuilder kind="baseMultiplication" first="101" second="11" base="2"]]',
      '[[tool:mathBuilder kind="decimalArithmetic" operation="add" first="12.6" second="3.45"]]',
      '[[tool:mathBuilder kind="baseConversion" decimal="25" base="2"]]',
      '[[tool:mathBuilder kind="lcmLadder" divisors="2|3|2|2|3" rows="18|24;9|12;3|4;3|2;3|1;1|1"]]',
      '[[tool:mathBuilder kind="hcfLadder" divisors="2|2|3" rows="48|60;24|30;12|15;4|5"]]',
      '[[tool:mathBuilder kind="venn" sets="Maths|Science" counts="15|10|8|7"]]',
      '[[tool:mathBuilder kind="probabilityTree" labels="H|T|H|T|H|T" probabilities="1/2|1/2|1/2|1/2|1/2|1/2"]]',
      '[[tool:mathBuilder kind="factorTree" number="84"]]',
      '[[tool:mathBuilder kind="mappingDiagram" domain="1|2|3" range="2|4|6" outputs="2|4|6"]]',
      '[[tool:mathBuilder kind="pieChart" labels="Books|Games|Sports" angles="180|120|60"]]',
      '[[tool:mathBuilder kind="lineGraph" points="1,3;2,5;3,4" xLabel="Day" yLabel="Temperature"]]',
      '[[tool:mathBuilder kind="scatterPlot" points="1,2;3,5;4,4"]]',
      '[[tool:mathBuilder kind="coordinateGraph" points="-2,3;1,-4" xRange="-5,5" yRange="-5,5"]]',
      '[[tool:mathBuilder kind="frequencyPolygon" points="0,0;5,4;10,6;15,0" xLabel="Class midpoint" yLabel="Frequency"]]',
      '[[tool:mathBuilder kind="ogive" points="0,0;5,4;10,10;15,13" xLabel="Upper boundary" yLabel="Cumulative frequency"]]',
      '[[tool:mathBuilder kind="multipleBarChart" categories="A|B" series="2025|2026" heights="4|7;3|6"]]',
      '[[tool:mathBuilder kind="stackedBarChart" categories="A|B" series="Adults|Children" heights="4|7;3|6"]]',
      '[[tool:mathBuilder kind="histogram" boundaries="0|5|15" frequencies="10|30"]]',
      '[[tool:mathBuilder kind="pictogram" labels="A|B" counts="5|8" key="2"]]',
      '[[tool:mathBuilder kind="dotPlot" labels="1|2|3" counts="2|4|1"]]',
      '[[tool:mathBuilder kind="boxPlot" summary="1|3|5|7|12"]]',
      '[[tool:mathBuilder kind="stemLeaf" stems="1|2" leaves="2 4 4|0 1"]]',
      '[[tool:mathBuilder kind="numberLine" interval="[2|5)" axisRange="0,10"]]',
      '[[tool:mathBuilder kind="bestFitLine" points="1,2;2,4;3,7;4,8" tolerance="1"]]',
      '[[tool:mathBuilder kind="mathBranching" start="4" branches="1:+3|1:×2|2:−1"]]',
      '[[tool:mathBuilder kind="setRelationship" relation="subset" items="2|4|5" placements="A|B only|Outside"]]',
      '[[tool:mathBuilder kind="classification" groups="Even|Prime" items="2|6|7" placements="Even + Prime|Even|Prime"]]',
      '[[tool:mathBuilder kind="barChart" labels="Mon|Tue|Wed" values="5|8|3" axisMax="10" axisLabel="Books"]]',
      '[[tool:mathBuilder kind="primeLadder" divisors="2|2|3|7" rows="84;42;21;7;1"]]',
      '[[tool:mathBuilder kind="longDivision" divisor="24" dividend="936"]]',
      '[[tool:mathBuilder kind="shortDivision" dividend="648" divisor="6"]]',
      '[[tool:mathBuilder kind="baseDivision" dividend="1100" divisor="11" base="2"]]',
      '[[tool:mathBuilder kind="syntheticDivision" root="-1" coefficients="1|3|2"]]',
      '[[tool:mathBuilder kind="polynomialLongDivision" dividend="2s^3-3s^2+4s-7" divisor="s-2"]]',
      '[[tool:mathBuilder kind="squareRootWorking" radicand="144"]]',
    ].join("\n  "),
  },
  {
    id: "smartTable",
    label: "Smart Table",
    usage:
      "ANY table (frequency, mean, statistics, function, two-way, tally, grouped data). Never type a table by hand.",
    example:
      '[[tool:smartTable headers="x | x - x̄ | |x - x̄|" rows="6 | -3.71 | 3.71 ; 7 | -2.71 | 2.71"]]',
  },
  {
    id: "graph",
    label: "Graph Workspace",
    usage:
      "Plotting equations, curves, coordinate points, bar/line data. Never draw a graph with characters.",
    example: '[[tool:graph equation="x^2-4*x+3" xMin="-2" xMax="6" xLabel="x" yLabel="y"]]',
  },
  {
    id: "diagram",
    label: "Mathematical Diagram Engine",
    usage:
      "Construct any mathematical diagram from its meaning — never pick a picture. type=venn (sets, total, A, B, AB or regions=\"A:15,AB:10,B:8,:7\", shade=\"A∩B\", relation=disjoint, stage=question|solution); type=tree (stages=\"H,T;H,T\", probs=\"1/2,1/2;1/2,1/2\"); type=flowchart (steps=\"Start; Input n; ?Is n even?|Print Even|Print Odd; End\"); geometry (type=triangle/circle/parallel… with points, lengths, angles); solids (type=cuboid length width height). Question sections use stage=question (blank regions); the Solution section uses stage=solution (completed values).",
    example: '[[tool:diagram type="venn" sets="Mathematics,Science" total="40" A="25" B="18" AB="10" stage="solution"]]',
  },
  {
    id: "geometry",
    label: "2D Geometry (reconstructed, editable)",
    usage:
      "Any geometry figure described, drawn or shown in a picture: triangles, angles, parallel/intersecting lines, circles, polygons, coordinate figures. " +
      "Give points (name x y, y up), segments/lines/rays as letter pairs, circles as 'centre radius', angles as 'ABC value' (vertex in the middle, value like 60° or x), " +
      "lengths as 'AB 6 cm', parallel/perpendicular as 'AB CD'. Add confidence=high|medium|low and unclear for anything you could not read. Never invent facts.",
    example:
      '[[tool:geometry points="A 0 4; B -3 0; C 3 0" segments="AB; BC; CA" angles="ABC 60°; BCA x" lengths="BC 6 cm" confidence="high"]]',
  },
  {
    id: "drawingPlan",
    label: "Educational Drawing Plan",
    usage:
      "Use when pasted/copied lesson content describes the intended object but the source layout is messy or missing. State the object kind and relationships; the platform converts it into the correct native editable object.",
    example:
      '[[tool:drawingPlan kind="parallelTransversal" value="110°" unknown="x" confidence="high"]]',
  },
  {
    id: "solid3d",
    label: "3D Objects",
    usage:
      `Any solid: ${Object.keys(SOLID_DEFS).join(", ")}. Supply dimensions as params.`,
    example: '[[tool:solid3d kind="sphere" radius="3"]]',
  },
  {
    id: "calc",
    label: "Calculator Engine",
    usage:
      "Show a worked calculation (formula → substitution → steps → answer) as an editable calculator object.",
    example:
      '[[tool:calc expression="16.29/7" formula="MD = Σ|x - x̄| / N" substitution="16.29 / 7" steps="16.29 ÷ 7" answer="2.33"]]',
  },
  {
    id: "structure",
    label: "Mathematical Structure",
    usage:
      "Fractions, roots, powers and other elastic structures that must stay editable slot-by-slot.",
    example: '[[tool:structure kind="fraction" slots="Σ|x - x̄| | N"]]',
  },
  {
    id: "asset",
    label: "Asset Library search",
    usage:
      "Reuse ANY existing library asset by name when nothing more specific fits.",
    example: '[[tool:asset query="venn diagram"]]',
  },
];

/** Asset-library entries, condensed for prompting. */
export function assetCatalogForPrompt(limit = 220): string {
  const byCategory = new Map<string, string[]>();
  for (const a of ALL_ASSETS) {
    const list = byCategory.get(a.category) ?? [];
    if (list.length < 60) list.push(a.id);
    byCategory.set(a.category, list);
  }
  const lines: string[] = [];
  let count = 0;
  for (const [cat, ids] of byCategory) {
    if (count >= limit) break;
    const slice = ids.slice(0, Math.max(0, limit - count));
    count += slice.length;
    lines.push(`${cat}: ${slice.join(", ")}`);
  }
  return lines.join("\n");
}

/** Full manifest text sent to the edge function on every generation. */
export function buildWorkspaceManifest(): string {
  const tools = NODE_TOOLS.map(
    (t) => `• ${t.id} — ${t.label}. ${t.usage}\n  ${t.example}`,
  ).join("\n");
  return [
    "WORKSPACE TOOLS (use these instead of typing content by hand):",
    tools,
    "",
    "ASSET LIBRARY — non-mathematical assets only (symbols, structures, illustrations); use [[tool:asset query=\"…\"]]. Mathematical diagrams are never assets — use [[tool:diagram type=…]]:",
    assetCatalogForPrompt(),
  ].join("\n");
}

/** Resolve an Asset Library entry by id first, then by fuzzy search. */
export function resolveAsset(query: string): AssetDef | null {
  if (!query) return null;
  const q = query.trim();
  const exact = ALL_ASSETS.find((a) => a.id.toLowerCase() === q.toLowerCase());
  if (exact) return exact;
  const hits = searchAssets(q, 1);
  return hits[0] ?? null;
}

export const WORKSPACE_TOOL_IDS = NODE_TOOLS.map((t) => t.id);

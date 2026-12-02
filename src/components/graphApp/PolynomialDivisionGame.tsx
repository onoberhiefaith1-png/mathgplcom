import { useMemo, useRef, useState } from "react";
import { ArrowLeft, Gamepad2, ChevronDown, ChevronUp, Lock, Unlock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MathBuilderBoard } from "@/components/smartboard/MathBuilderBoard";
import { FloatingGameTile } from "@/components/smartboard/FloatingNumberPanel";
import { boardFontVars } from "@/lib/smartboard/boardText";
import { renderMathInline } from "@/lib/notebook/mathRender";
import { isCellCorrect, type TableEntries } from "@/lib/smartboard/tableActivity";
import {
  INITIAL_POLYNOMIAL_OPERANDS, POLYNOMIAL_GAME_TITLE, POLYNOMIAL_LIMITS,
  buildPolynomialGame, editPolynomialTerm, polynomialMarks, polynomialTerm, polynomialTiles,
  type Operand, type PolynomialOperands, type PolynomialVariable,
} from "@/lib/mathLab/polynomialDivisionGame";

const powers = ["", "", "²", "³", "⁴"];
const powerLabel = (variable: PolynomialVariable, power: number) => power ? variable + powers[power] : "constant";
const availablePowers = (operands: PolynomialOperands, side: Operand) =>
  Array.from(operands[side].keys()).reverse();

function OperandEditor({ side, operands, variable, onChange }: {
  side: Operand;
  operands: PolynomialOperands;
  variable: PolynomialVariable;
  onChange: (next: PolynomialOperands) => void;
}) {
  const values = operands[side];
  const [selection, setSelection] = useState(side === "dividend" ? 3 : 0);
  const list = availablePowers(operands, side);
  const present = list.filter((power) => values[power] !== null);
  const missing = list.filter((power) => values[power] === null);
  const selected = present.includes(selection) ? selection : present[0];
  const coefficient = selected === undefined ? null : values[selected];
  const without = coefficient === null ? operands : editPolynomialTerm(operands, side, selected, null);
  const label = (power: number) => powerLabel(variable, power);
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-sm font-semibold capitalize">{side}</legend>
      <div className="flex flex-wrap items-center gap-1">
        {!present.length && <span>0</span>}
        {present.map((power, index) => (
          <Button key={power} variant={selected === power ? "default" : "outline"} size="sm" aria-pressed={selected === power}
            aria-label={side + " " + label(power) + " coefficient " + values[power]}
            onClick={() => setSelection(power)}>
            {renderMathInline(polynomialTerm(values[power]!, power, variable, index > 0), side + power)}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {coefficient !== null && <>
          {([-1, 1] as const).map((delta) => {
            const next = editPolynomialTerm(operands, side, selected, coefficient + delta);
            const name = delta < 0 ? "Decrease" : "Increase";
            return (
              <Button key={delta} variant="outline" size="icon-sm" aria-label={name + " " + side + " coefficient"}
                disabled={next === operands} onClick={() => onChange(next)}>
                {delta < 0 ? <ChevronDown /> : <ChevronUp />}
              </Button>
            );
          })}
          <span className="text-sm tabular-nums">Coefficient {coefficient}</span>
          <Button variant="outline" size="sm" aria-label={"Remove " + side + " term"} disabled={without === operands}
            onClick={() => onChange(without)}>Remove term</Button>
        </>}
        <select aria-label={"Add " + side + " term"} className="h-8 rounded-md border bg-background px-2 text-sm"
          value="" disabled={!missing.length} onChange={(event) => {
            if (!event.target.value) return;
            const power = Number(event.target.value);
            setSelection(power);
            onChange(editPolynomialTerm(operands, side, power, 1));
          }}>
          <option value="" disabled>Add term…</option>
          {missing.map((power) => <option value={power} key={power}>{label(power)}</option>)}
        </select>
      </div>
    </fieldset>
  );
}

export default function PolynomialDivisionGame({ onBack }: { onBack: () => void }) {
  const [operands, setOperands] = useState(INITIAL_POLYNOMIAL_OPERANDS);
  const [variable, setVariable] = useState<PolynomialVariable>("s");
  const [orientation, setOrientation] = useState<"row" | "column">("row");
  const [mode, setMode] = useState<"board" | "game">("board");
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [entries, setEntries] = useState<TableEntries>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [retry, setRetry] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);
  const boardHost = useRef<HTMLDivElement>(null);
  const game = useMemo(() => buildPolynomialGame(operands, variable), [operands, variable]);
  if (!game) return (
    <section className="p-4">
      <Button variant="ghost" onClick={onBack}><ArrowLeft />Back to Games</Button>
      <p role="alert">This polynomial division could not be prepared.</p>
    </section>
  );

  const marks = polynomialMarks(game, entries);
  const maximum = game.groups.row.length;
  const complete = marks === maximum;
  const tiles = selected ? polynomialTiles(game, entries, selected, orientation) : [];
  const startQuestion = () => {
    setEntries({});
    setSelected(null);
    setRetry(false);
    setVaultOpen(false);
  };
  const updateOperands = (next: PolynomialOperands) => {
    if (next === operands) return;
    setOperands(next);
    startQuestion();
  };
  const place = (value: string) => {
    if (!selected) return;
    const next = { ...entries, [selected]: value };
    if (!isCellCorrect(game.group, next, selected)) {
      setRetry(true);
      return;
    }
    setEntries(next);
    setSelected(null);
    setRetry(false);
    boardHost.current?.querySelector<HTMLButtonElement>(`[data-sb-cell="${selected}"] button`)?.focus();
  };
  const finish = game.remainder === "0" ? "The divisor is a factor." : "The division is not exact.";

  return (
    <main className="min-h-dvh bg-muted p-2 text-foreground sm:p-4">
      <div className="mx-auto max-w-5xl overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-5">
          <div>
            <Button size="sm" variant="ghost" onClick={onBack}><ArrowLeft />Math Lab / Games</Button>
            <h1 className="px-2 text-lg font-semibold">{POLYNOMIAL_GAME_TITLE}</h1>
          </div>
          <div className="flex gap-1" aria-label="Activity mode">
            <Button size="sm" variant={mode === "board" ? "default" : "outline"} aria-pressed={mode === "board"} onClick={() => setMode("board")}>Smartboard</Button>
            <Button size="sm" variant={mode === "game" ? "default" : "outline"} aria-pressed={mode === "game"} onClick={() => setMode("game")}><Gamepad2 />Game</Button>
          </div>
        </header>

        <details className="border-y" open={settingsOpen} onToggle={(event) => setSettingsOpen(event.currentTarget.open)}>
          <summary className="cursor-pointer px-3 py-2 text-sm font-semibold hover:bg-muted sm:px-5">Question settings</summary>
          <div className="space-y-3 px-3 pb-4 pt-1 sm:px-5">
            <label className="flex items-center gap-2 text-sm">
              Variable
              <select className="rounded-md border bg-background px-2 py-1" value={variable}
                onChange={(event) => { setVariable(event.target.value as PolynomialVariable); startQuestion(); }}>
                <option value="s">s</option><option value="x">x</option><option value="t">t</option>
              </select>
            </label>
            <OperandEditor side="dividend" operands={operands} variable={variable} onChange={updateOperands} />
            <OperandEditor side="divisor" operands={operands} variable={variable} onChange={updateOperands} />
            <p className="text-xs text-muted-foreground">
              Dividend powers 0–{POLYNOMIAL_LIMITS.dividend.power}, coefficients −{POLYNOMIAL_LIMITS.dividend.coefficient} to {POLYNOMIAL_LIMITS.dividend.coefficient}.
              {" "}Divisor powers 0–{POLYNOMIAL_LIMITS.divisor.power}, coefficients −{POLYNOMIAL_LIMITS.divisor.coefficient} to {POLYNOMIAL_LIMITS.divisor.coefficient}.
              {" "}The divisor must have a nonzero term.
            </p>
          </div>
        </details>

        <section aria-label="Division board" className="px-3 py-3 sm:px-5">
          <div className="flex flex-wrap items-center justify-between gap-2" aria-live="polite">
            <p className="text-base">Divide {renderMathInline(game.dividend, "dividend")} by ({renderMathInline(game.divisor, "divisor")}).</p>
            <label className="flex items-center gap-2 text-sm">
              Tiles
              <select className="rounded-md border bg-background px-2 py-1"
                value={orientation} onChange={(event) => {
                  setOrientation(event.target.value === "column" ? "column" : "row");
                  setSelected(null);
                  setRetry(false);
                }}>
                <option value="row">By row</option><option value="column">By column</option>
              </select>
            </label>
          </div>
          <div ref={boardHost} className="my-3 overflow-x-auto rounded-md border bg-background py-3 sm:py-5"
            style={boardFontVars(18)} data-polynomial-game-board>
            <MathBuilderBoard group={game.group} entries={entries} sensorCell={selected}
              onFocus={(key) => {
                if (entries[key]) return;
                setSelected(key);
                setRetry(false);
              }} />
          </div>
          <div data-floating-chip-track aria-label="Floating Numbers" className="space-y-2 border-t pt-3">
            <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
              <h2 className="font-semibold">Floating Numbers</h2>
              <span role="status" className="font-semibold tabular-nums">{marks} / {maximum} marks{complete ? " · Correct" : ""}</span>
            </div>
            {complete ? (
              mode === "game" && !vaultOpen ?
                <Button variant="outline" onClick={() => setVaultOpen(true)}><Unlock />Open Vault</Button> :
                <p role="status" className="text-sm">Quotient {renderMathInline(game.quotient, "quotient")}. Remainder {renderMathInline(game.remainder, "remainder")}. {finish}</p>
            ) : <>
              <p role="status" className={retry ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
                {retry ? "That tile does not fit this space. Try another." : selected ?
                  (orientation === "row" ? "Choose a tile from this row." : "Choose a tile from this column.") :
                  "Select a blank space to open its tiles."}
              </p>
              <div className="flex flex-wrap gap-2" aria-label="Tiles for the selected space">
                {tiles.map(({ key, value }) => <FloatingGameTile key={key} label={value} title={value}
                  color="#24190e" tileStyle={mode === "game" ? "premium" : "compact"} onClick={() => place(value)} />)}
              </div>
              {mode === "game" && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="h-3.5 w-3.5" aria-hidden />Vault unlocks when all working rows are correct.</p>}
            </>}
          </div>
        </section>
      </div>
    </main>
  );
}

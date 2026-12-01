// NB-18: the Sensor D-pad always rises fully above the test view's
// "Viewing: Test · Evaluation · Exit test" bar, never behind it.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { liftAbove, SENSOR_AVOID_ATTR } from "../SensorDPad";

const rect = (left: number, top: number, w: number, h: number) => ({ left, right: left + w, top, bottom: top + h });

describe("Sensor D-pad clears the test bar", () => {
  it("1366x768: the pad at bottom 16 rises above the bar with a gap", () => {
    const pad = rect(643, 768 - 16 - 85, 85, 85); // desktop bottom-centre
    const bar = rect(390, 768 - 24 - 46, 586, 46);
    const lift = liftAbove(pad, [bar]);
    expect(pad.bottom - lift).toBeLessThanOrEqual(bar.top - 8);
  });
  it("does not move a pad that is already clear, or beside the bar", () => {
    expect(liftAbove(rect(643, 400, 85, 85), [rect(390, 698, 586, 46)])).toBe(0);
    expect(liftAbove(rect(1200, 667, 85, 85), [rect(390, 698, 586, 46)])).toBe(0);
  });
  it("phone (touch, right side) still clears a full-width bar", () => {
    const lift = liftAbove(rect(300, 760, 85, 85), [rect(5, 753, 380, 46)]);
    expect(760 + 85 - lift).toBeLessThanOrEqual(745);
  });
  it("every Viewing bar is marked for the pad to avoid", () => {
    for (const f of ["src/pages/floating/FloatingTestBoardPage.tsx", "src/pages/class/TeacherAssessmentViewerPage.tsx", "src/pages/class/TeacherExerciseQuestionsPage.tsx"]) {
      expect(readFileSync(f, "utf8")).toContain(SENSOR_AVOID_ATTR);
    }
  });
});

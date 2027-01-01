import type { FrameAnalysisResult, SafetyLevel } from "./types.js";

/** Faults that can kill or start a fire. Gemini can raise the level of a job, but it can never lower these. */
const LETHAL_HAZARDS: RegExp[] = [
  /magnetron|(microwave|horno microondas|micro-ondes).*(capacitor|open|cover|inside|not heat|no heat|spark|arc|fuse|repair)/i,
  /(swollen|bulging|puffy|leaking|punctured|smok\w*|burn\w*).{0,40}(batter|lithium|cell)|(batter|lithium).{0,40}(swollen|swell|bulg|puff|leak|punctur|smok|fire)/i,
  /refrigerant|freon|\br-?(22|32|134a|290|410a|600a)\b/i,
  /(main|utility|consumer unit|distribution|breaker) (panel|box|board).{0,40}(open|wire|rewir|replac|burn|melt|spark|hot)/i,
  /\b(dc|hv) bus\b|high[- ]voltage (capacitor|board|section)|inverter.{0,40}(internal|capacitor|mosfet|igbt|circuit board)/i,
  /gas (leak|smell|valve)|smell.{0,12}gas|\bcrt\b|cathode ray/i,
];

export function hazardLevel(reported: SafetyLevel | undefined, ...text: Array<string | undefined>): SafetyLevel {
  if (LETHAL_HAZARDS.some((hazard) => hazard.test(text.filter(Boolean).join(" ")))) return "PRO_TECHNICIAN_ONLY";
  // An answer without a level is treated as needing the power off, never as safe.
  return reported ?? "CAUTION_POWER_OFF";
}

/** The camera check counts only when the model is sure, sees the device and reports no danger. */
export const MIN_STEP_CONFIDENCE = 0.8;

export function stepPassed(result: Pick<FrameAnalysisResult, "status" | "warning" | "confidence" | "overlays">): boolean {
  return result.status === "step_complete" && !result.warning && result.overlays.length > 0
    && (result.confidence ?? 0) >= MIN_STEP_CONFIDENCE;
}

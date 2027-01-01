import { z } from "zod";

const text = (max: number) => z.string().trim().max(max);
const safetyLevel = z.enum(["SAFE_DIY", "CAUTION_POWER_OFF", "PRO_TECHNICIAN_ONLY"]);
const score = z.number().min(0).max(100).transform(Math.round);

export const stepSchema = z.object({
  stepNumber: z.number().int().min(1).max(50),
  title: text(300).min(1),
  instruction: text(3000).min(1),
  targetPart: text(500),
  visualCheck: text(1000),
  caution: text(1000).nullish(),
  estimatedSeconds: z.number().min(0).max(86_400).catch(60),
});

const stepsSchema = z.array(stepSchema).max(20)
  .transform((steps) => steps.map((step, index) => ({ ...step, stepNumber: index + 1 })));

const evidenceSchema = z.object({
  basis: z.enum(["manual", "photo", "web", "model_memory"]),
  sources: z.array(z.object({ title: text(500), url: z.string().max(4000) })).max(20),
});

/** What Gemini returns for a setup guide. */
export const blueprintAnswer = z.object({
  deviceName: text(300).min(1),
  brand: text(200),
  model: text(200),
  category: text(200),
  summary: text(2000),
  difficulty: z.enum(["Easy", "Moderate", "Technical"]).catch("Moderate"),
  estimatedMinutes: z.number().min(0).max(10_000).catch(15),
  requiredTools: z.array(text(300)).max(40).catch([]),
  safetyWarnings: z.array(text(1000)).max(20).catch([]),
  safetyLevel: safetyLevel.optional().catch(undefined),
  steps: stepsSchema.refine((steps) => steps.length > 0),
});

/** The guide a browser sends back to start a live session. */
export const blueprintRequest = blueprintAnswer.extend({ safetyLevel: safetyLevel.optional() });

export const frameAnswer = z.object({
  status: z.enum(["in_progress", "step_complete", "warning"]),
  spokenGuidance: text(2000),
  warning: text(2000).nullish().transform((w) => w || null),
  confidence: z.number().min(0).max(1).nullish().transform((c) => c ?? null).catch(null),
  overlays: z.array(z.unknown()).catch([]).transform((items) => items.flatMap((item) => {
    const box = overlaySchema.safeParse(item);
    return box.success ? [box.data] : [];
  }).slice(0, 3)),
});

const edge = z.coerce.number().min(0).max(1000);
const overlaySchema = z.object({
  label: text(80),
  hint: text(120).optional().catch(undefined),
  kind: z.enum(["target", "warning", "verified"]).catch("target"),
  box2d: z.tuple([edge, edge, edge, edge]),
}).refine(({ box2d }) => box2d[0] < box2d[2] && box2d[1] < box2d[3]);

export const comparisonAnswer = z.object({
  category: text(200),
  winnerIndex: z.number().int().min(0),
  headlineVerdict: text(2000),
  spokenSummary: text(3000),
  runnerUpNote: text(2000),
  devices: z.array(z.object({
    name: text(300).min(1),
    brand: text(200),
    bestFor: text(1000),
    scores: z.object({ overall: score, reliability: score, efficiency: score, setupEase: score, repairability: score }),
    pros: z.array(text(500)).max(12),
    cons: z.array(text(500)).max(12),
    hiddenGotchas: z.array(text(500)).max(12),
    setupDifficulty: z.enum(["Easy", "Moderate", "Technical"]),
    powerCompatibility: text(1000),
  })).min(2).max(4),
  specMatrix: z.array(z.object({
    feature: text(200),
    values: z.array(text(500)),
    winnerIndex: z.number().int().nullish().transform((i) => i ?? null),
  })).max(20),
  inShopChecks: z.array(text(500)).max(12),
}).refine((r) => r.winnerIndex < r.devices.length)
  // The name always follows the index, and a row that doesn't cover every device would sit under the wrong one.
  .transform((r) => ({
    ...r,
    winnerName: r.devices[r.winnerIndex].name,
    specMatrix: r.specMatrix.filter((row) => row.values.length === r.devices.length),
  }));

/** A comparison sent back with a follow-up question. */
export const comparisonRequest = comparisonAnswer;

export const diagnosisAnswer = z.object({
  deviceName: text(300),
  brand: text(200),
  model: text(200),
  category: text(200),
  errorCodeMeaning: text(1000),
  safetyLevel: safetyLevel.optional().catch(undefined),
  safetyHeadline: text(1000),
  safetyWarnings: z.array(text(1000)).max(20),
  spokenDiagnosis: text(3000),
  likelyCauses: z.array(z.object({
    cause: text(500),
    likelihoodPercent: score,
    howToConfirm: text(1000),
    diyFixable: z.boolean(),
  })).max(8),
  requiredTools: z.array(text(300)).max(40),
  partsNeeded: z.array(z.object({ name: text(300), specOrPartHint: text(500) })).max(12),
  repairVsReplace: z.object({
    recommendation: z.enum(["REPAIR", "CONSIDER_REPLACE", "REPLACE"]),
    reasoning: text(2000),
    replacementQuery: text(500),
  }),
  estimatedMinutes: z.number().min(0).max(10_000),
  repairSteps: stepsSchema,
});

const language = text(60).min(1).catch("English");

/** About 9 MB of base64: the largest photo the app sends. */
const image = z.string().min(1).max(12_000_000);

export const frameRequest = z.object({
  imageBase64: image,
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]).catch("image/jpeg"),
  deviceName: text(300).min(1),
  step: stepSchema,
  question: text(1000).optional(),
  language,
});

export const visualRequest = z.object({
  deviceName: text(300).min(1),
  step: stepSchema,
  referenceFrameBase64: image.optional(),
  referenceMimeType: z.enum(["image/jpeg", "image/png", "image/webp"]).optional(),
  language,
});

export const speechRequest = z.object({ text: text(5000).min(1), language });
export const compareQuestion = z.object({ report: comparisonRequest, question: text(1000).min(1), language });

/** Everything a browser may send over the live socket. Anything else is ignored. */
export const liveMessage = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("start"),
    blueprint: blueprintRequest,
    activeStepIndex: z.number().int().min(0).max(50),
    language,
  }),
  z.object({ type: z.literal("audio"), data: z.string().min(1).max(400_000) }),
  z.object({ type: z.literal("video"), data: z.string().min(1).max(2_000_000) }),
  z.object({ type: z.literal("step_change"), stepNumber: z.number().int().min(1).max(50) }),
  z.object({ type: z.literal("text"), text: text(1000).min(1) }),
]);

export const liveHighlight = z.object({
  label: text(80).catch("Target"),
  hint: text(120).optional().catch(undefined),
  kind: z.enum(["target", "warning", "verified"]).catch("target"),
  ymin: edge, xmin: edge, ymax: edge, xmax: edge,
}).refine((b) => b.ymin < b.ymax && b.xmin < b.xmax);

export { evidenceSchema };

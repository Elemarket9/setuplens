import type { ZodType } from "zod";
import { hazardLevel, stepPassed } from "../shared/safety.js";
import { blueprintAnswer, comparisonAnswer, diagnosisAnswer, frameAnswer } from "./schemas.js";
import type {
  ComparisonReport,
  Evidence,
  FrameAnalysisResult,
  GeneratedStepVisual,
  RepairDiagnosisReport,
  SetupBlueprint,
  SetupStep,
} from "../shared/types.js";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta";

function apiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  return key;
}

const TEXT_MODEL = () => process.env.GEMINI_TEXT_MODEL?.trim() || "gemini-3.5-flash";
const IMAGE_MODEL = () => process.env.GEMINI_IMAGE_MODEL?.trim() || "gemini-3.1-flash-image";
const TTS_MODEL = () => process.env.GEMINI_TTS_MODEL?.trim() || "gemini-3.1-flash-tts-preview";

export const modelNames = () => ({
  text: TEXT_MODEL(), image: IMAGE_MODEL(), tts: TTS_MODEL(),
  live: process.env.GEMINI_LIVE_MODEL?.trim() || "gemini-3.1-flash-live-preview",
});

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
        inlineData?: { mimeType: string; data: string };
      }>;
    };
    groundingMetadata?: {
      groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
      searchEntryPoint?: { renderedContent?: string };
    };
  }>;
  error?: { message?: string; code?: number };
}

async function callGemini(model: string, body: Record<string, unknown>): Promise<GeminiResponse> {
  const candidates =
    model === TEXT_MODEL() && model !== "gemini-3.5-flash-lite"
      ? [model, model, "gemini-3.5-flash-lite"]
      : [model];

  let lastError: Error | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const targetModel = candidates[i];
    const url = `${API_BASE}/models/${encodeURIComponent(targetModel)}:generateContent`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey(),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    });
    const data = (await res.json().catch(() => ({}))) as GeminiResponse;
    if (res.ok) return data;

    const msg = data.error?.message || `Gemini API error (${res.status})`;
    lastError = new Error(msg);
    const isTransient =
      res.status === 503 ||
      res.status === 429 ||
      /high demand|overloaded|temporarily unavailable/i.test(msg);
    if (!isTransient || i === candidates.length - 1) {
      throw lastError;
    }
    await new Promise((r) => setTimeout(r, 600));
  }
  throw lastError ?? new Error("Gemini request failed.");
}

function extractJsonText(data: GeminiResponse): string {
  const text = data.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? "")
    .join("")
    .trim();
  if (!text) throw new Error("Gemini returned an empty response.");
  // Strip accidental markdown fences if any
  return text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
}

/** Reads Gemini's JSON and refuses an answer that doesn't have the promised shape. */
function readAnswer<T>(data: GeminiResponse, schema: ZodType<T>): T {
  let json: unknown;
  try {
    json = JSON.parse(extractJsonText(data));
  } catch {
    throw new Error("Gemini's answer could not be read. Please try again.");
  }
  const answer = schema.safeParse(json);
  if (!answer.success) throw new Error("Gemini's answer was incomplete. Please try again.");
  return answer.data;
}

/** Looks the facts up with Google Search. Without results the caller must say the answer is from memory. */
async function research(question: string): Promise<{ notes: string; evidence: Evidence }> {
  try {
    const data = await callGemini(TEXT_MODEL(), {
      contents: [{ role: "user", parts: [{ text: question }] }],
      tools: [{ googleSearch: {} }],
      generationConfig: { temperature: 0.1 },
    });
    const candidate = data.candidates?.[0];
    const found = new Map<string, string>();
    for (const { web } of candidate?.groundingMetadata?.groundingChunks ?? []) {
      if (web?.uri && /^https:\/\//i.test(web.uri)) found.set(web.uri, web.title?.trim() || new URL(web.uri).hostname);
    }
    const notes = candidate?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "";
    if (notes && found.size > 0) {
      return {
        notes: notes.slice(0, 20_000),
        evidence: {
          basis: "web",
          sources: [...found].slice(0, 8).map(([url, title]) => ({ title, url })),
          searchSuggestionsHtml: candidate?.groundingMetadata?.searchEntryPoint?.renderedContent,
        },
      };
    }
  } catch (err) {
    console.warn("Search lookup unavailable:", err instanceof Error ? err.message : err);
  }
  return { notes: "", evidence: { basis: "model_memory", sources: [] } };
}

const NO_PRICES = "Never mention prices, costs, budgets, currencies or value for money.";

export async function parseManualOrDevice(input: {
  promptText?: string;
  fileBase64?: string;
  fileMimeType?: string;
  language?: string;
}): Promise<SetupBlueprint> {
  const language = input.language?.trim() || "English";
  const parts: Array<Record<string, unknown>> = [];

  if (input.fileBase64 && input.fileMimeType) {
    parts.push({
      inlineData: {
        mimeType: input.fileMimeType,
        data: input.fileBase64,
      },
    });
  }

  const fromManual = input.fileMimeType === "application/pdf";
  const looked = input.fileBase64
    ? { notes: "", evidence: { basis: fromManual ? "manual" : "photo", sources: [] } as Evidence }
    : await research(`Find the official manufacturer manual or quick-start guide for: ${input.promptText}.
List the first-time setup steps, port names, tools and safety warnings it gives. Say clearly what you could not find.`);

  parts.push({
    text: `You are FixEye, an expert field technician and appliance installation specialist.
Analyze the provided product manual PDF, device/label photo, or device description and produce a clear, safe, actionable first-time setup blueprint.
Write all instructions in ${language} (keep technical port names like WAN, LAN, AC IN, PV+, HDMI 1 exact).
${input.promptText ? `User context / device info: ${input.promptText}` : ""}
${looked.notes ? `Facts found in published sources. Follow them and do not contradict them:\n${looked.notes}` : ""}
If a detail is not in the material you were given, tell the user to check the device's own manual instead of guessing it.

Return ONLY valid JSON matching this exact schema:
{
  "deviceName": "Human-friendly product name",
  "brand": "Manufacturer or Generic",
  "model": "Model number or series",
  "category": "e.g. Networking, Solar & Power, Kitchen Appliance, Audio/Video, Smart Home, Furniture",
  "summary": "1-2 sentence overview of what this setup accomplishes",
  "difficulty": "Easy" | "Moderate" | "Technical",
  "estimatedMinutes": 10,
  "requiredTools": ["tool 1", "tool 2"],
  "safetyWarnings": ["critical safety warning 1"],
  "safetyLevel": "SAFE_DIY" for low-voltage plug-in devices | "CAUTION_POWER_OFF" when power, gas or water must be off | "PRO_TECHNICIAN_ONLY" when fixed mains, solar or gas work needs a qualified person,
  "steps": [
    {
      "stepNumber": 1,
      "title": "Short imperative step title (3-6 words)",
      "instruction": "Clear 1-3 sentence physical instruction referencing exact ports, colors, switches, or orientations.",
      "targetPart": "Exact port, cable, screw, switch, or LED the camera should look for",
      "visualCheck": "What visually confirms this step is done correctly (e.g. green power LED solid, cable seated flush)",
      "caution": "Optional specific mistake to avoid on this step, or null",
      "estimatedSeconds": 60
    }
  ]
}
Produce between 4 and 7 concrete, ordered steps. Never invent dangerous electrical advice.`,
  });

  const data = await callGemini(TEXT_MODEL(), {
    contents: [{ role: "user", parts }],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.2,
    },
  });

  const parsed = readAnswer(data, blueprintAnswer);
  return { ...parsed, safetyLevel: parsed.safetyLevel ?? "CAUTION_POWER_OFF", evidence: looked.evidence };
}

export async function analyzeLiveFrame(input: {
  imageBase64: string;
  mimeType: string;
  deviceName: string;
  step: SetupStep;
  question?: string;
  language?: string;
}): Promise<FrameAnalysisResult> {
  const language = input.language?.trim() || "English";
  const data = await callGemini(TEXT_MODEL(), {
    contents: [
      {
        role: "user",
        parts: [
          {
            inlineData: {
              mimeType: input.mimeType,
              data: input.imageBase64,
            },
          },
          {
            text: `You are FixEye Live Vision Copilot guiding a user hands-free through setting up: ${input.deviceName}.
Current Step ${input.step.stepNumber}: ${input.step.title}
Instruction: ${input.step.instruction}
Target part to locate: ${input.step.targetPart}
Visual completion check: ${input.step.visualCheck}
${input.step.caution ? `Caution: ${input.step.caution}` : ""}
${input.question ? `User just asked: "${input.question}"` : ""}

Inspect the live camera frame carefully and respond in ${language}.
Return ONLY valid JSON matching this schema:
{
  "status": "in_progress" | "step_complete" | "warning",
  "spokenGuidance": "Concise 1-2 sentence spoken guidance tailored directly to what is visible in the frame.",
  "warning": "Urgent safety or wrong-connection warning if spotted, otherwise null",
  "confidence": 0.0 to 1.0, how sure you are of this status from what is visible,
  "overlays": [
    {
      "label": "Short port/part label (max 24 chars)",
      "box2d": [ymin, xmin, ymax, xmax],
      "kind": "target" | "warning" | "verified",
      "hint": "Short 2-5 word action tag like 'Plug WAN cable here'"
    }
  ]
}
Rules for box2d: integers 0..1000 normalized to the image [ymin, xmin, ymax, xmax] with ymin < ymax and xmin < xmax. Include 1 to 3 overlays for the most relevant visible parts. If the target device is not visible in frame, return overlays: [] and tell the user how to aim the camera.`,
          },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.2,
    },
  });

  const result = readAnswer(data, frameAnswer);
  return { ...result, autoAdvance: stepPassed(result) };
}

export async function generateStepVisual(input: {
  deviceName: string;
  step: SetupStep;
  referenceFrameBase64?: string;
  referenceMimeType?: string;
  language?: string;
}): Promise<GeneratedStepVisual> {
  const language = input.language?.trim() || "English";
  const parts: Array<Record<string, unknown>> = [];
  if (input.referenceFrameBase64 && input.referenceMimeType) {
    parts.push({
      inlineData: {
        mimeType: input.referenceMimeType,
        data: input.referenceFrameBase64,
      },
    });
  }
  parts.push({
    text: `Create a crisp, clean, high-contrast technical setup illustration (like a modern industrial hardware quick-start diagram on a light neutral studio background) for:
Device: ${input.deviceName}
Step ${input.step.stepNumber}: ${input.step.title}
Action: ${input.step.instruction}
Highlight the exact target part (${input.step.targetPart}) with a clear amber directional arrow and clean callout label in ${language} (keep printed hardware port markings like WAN/LAN/DC+/AC IN exact). No cluttered walls of text, maximum clarity for someone unboxing and installing hardware.`,
  });

  // 1. Try native Gemini image generation first (when billing / image quota is enabled).
  try {
    const data = await callGemini(IMAGE_MODEL(), {
      contents: [{ role: "user", parts }],
      generationConfig: {
        responseModalities: ["IMAGE", "TEXT"],
      },
    });
    const resParts = data.candidates?.[0]?.content?.parts ?? [];
    const imgPart = resParts.find((p) => p.inlineData?.data);
    if (imgPart?.inlineData) {
      const caption =
        resParts
          .map((p) => p.text ?? "")
          .join(" ")
          .trim() || `${input.step.title} — ${input.step.targetPart}`;
      return {
        stepNumber: input.step.stepNumber,
        imageDataUrl: `data:${imgPart.inlineData.mimeType};base64,${imgPart.inlineData.data}`,
        caption,
      };
    }
  } catch {
    // Fall through to Gemini 3.5 Flash vector technical schematic SVG (works on Free Tier & renders crisply).
  }

  // 2. Fallback: generate a crisp, labeled technical vector schematic SVG via fast Gemini Flash Lite.
  const svgParts: Array<Record<string, unknown>> = [];
  if (input.referenceFrameBase64 && input.referenceMimeType) {
    svgParts.push({
      inlineData: {
        mimeType: input.referenceMimeType,
        data: input.referenceFrameBase64,
      },
    });
  }
  svgParts.push({
    text: `Output ONLY a clean, compact SVG technical hardware diagram (viewBox="0 0 800 500", width="800", height="500", max 40 SVG elements) for:
Device: ${input.deviceName}
Step ${input.step.stepNumber}: ${input.step.title}
Target part: ${input.step.targetPart}
Action: ${input.step.instruction}

Rules: light background (#F6F5F0), white card (#FFFFFF), dark hardware outline (#16181D), highlight "${input.step.targetPart}" in amber (#D97706) with a clear arrow and concise label written in ${language} (keep printed port markings exact), no <script>, no external URLs, raw <svg>...</svg> only.`,
  });

  const svgData = await callGemini("gemini-3.5-flash-lite", {
    contents: [{ role: "user", parts: svgParts }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 2400 },
  });
  let svg = svgData.candidates?.[0]?.content?.parts
    ?.map((p) => p.text ?? "")
    .join("")
    .trim() ?? "";
  svg = svg.replace(/^```(?:svg|xml|html)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const start = svg.indexOf("<svg");
  const end = svg.lastIndexOf("</svg>");
  if (start < 0 || end < 0) {
    throw new Error("Gemini did not return a valid SVG diagram.");
  }
  svg = svg.slice(start, end + 6).replace(/<script[\s\S]*?<\/script>/gi, "");
  const b64 = Buffer.from(svg, "utf8").toString("base64");
  return {
    stepNumber: input.step.stepNumber,
    imageDataUrl: `data:image/svg+xml;base64,${b64}`,
    caption: `${input.step.title} — ${input.step.targetPart} (Vector Technical Diagram)`,
  };
}

/** Wraps raw 24kHz 16-bit mono PCM from Gemini TTS in a standard WAV header. */
function pcmToWavBase64(pcmBase64: string, sampleRate = 24000): string {
  const pcm = Buffer.from(pcmBase64, "base64");
  const header = Buffer.alloc(44);
  const byteRate = sampleRate * 2;
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]).toString("base64");
}

export async function synthesizeSpeech(text: string, language = "English"): Promise<{ audioDataUrl: string }> {
  const clean = text.trim().slice(0, 600);
  const lang = language.trim() || "English";
  const data = await callGemini(TTS_MODEL(), {
    contents: [
      {
        role: "user",
        parts: [{ text: `Read this calm, clear hardware setup instruction aloud naturally in ${lang}: ${clean}` }],
      },
    ],
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: "Kore" },
        },
      },
    },
  });

  const audioPart = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!audioPart?.inlineData) {
    throw new Error("Gemini TTS returned no audio.");
  }
  const mime = audioPart.inlineData.mimeType || "audio/L16;codec=pcm;rate=24000";
  if (mime.toLowerCase().includes("pcm") || mime.toLowerCase().includes("l16")) {
    const rateMatch = mime.match(/rate=(\d+)/i);
    const rate = rateMatch ? Number(rateMatch[1]) : 24000;
    const wavB64 = pcmToWavBase64(audioPart.inlineData.data, rate);
    return { audioDataUrl: `data:audio/wav;base64,${wavB64}` };
  }
  return { audioDataUrl: `data:${mime};base64,${audioPart.inlineData.data}` };
}

export async function compareDevices(input: {
  promptText?: string;
  userNeeds?: string;
  language?: string;
  files?: Array<{ base64: string; mimeType: string }>;
}): Promise<ComparisonReport> {
  const lang = input.language?.trim() || "English";
  const parts: Array<Record<string, unknown>> = [];
  const looked = input.promptText?.trim()
    ? await research(`Find the manufacturers' published specifications for these devices: ${input.promptText}.
Cover power, capacity, efficiency, compatibility, warranty length and known reliability problems. ${NO_PRICES}`)
    : { notes: "", evidence: { basis: "photo", sources: [] } as Evidence };

  if (input.files && input.files.length > 0) {
    for (const f of input.files.slice(0, 4)) {
      parts.push({
        inlineData: {
          mimeType: f.mimeType,
          data: f.base64,
        },
      });
    }
  }

  parts.push({
    text: `You are FixEye, an unbiased consumer hardware engineer and field repair specialist helping someone choose between devices on how well they work.
Analyze the uploaded product photos/spec sheets and/or device list below.
Return a strict JSON comparison report with every human-readable string written naturally in ${lang} (keep enum values like "Easy"/"Moderate"/"Technical" exact).

Devices to compare: ${input.promptText?.trim() || "Identify the 2-4 products shown in the attached photos/labels."}
User's needs & environment: ${input.userNeeds?.trim() || "General everyday home/office reliability and easy setup."}
${looked.notes ? `Specifications found in published sources. Use them and do not contradict them:\n${looked.notes}` : ""}

Rules:
- Compare 2 to 4 concrete devices. If the user only named 1 device, compare it against its top 2 closest real-world competitors in the same class.
- Scores MUST be integers from 0 to 100 (overall, reliability, efficiency, setupEase, repairability).
- ${NO_PRICES}
- Write "Not found" for any specification that is not in the photos or the published sources. Never guess a number.
- Pick ONE clear winnerIndex (0-based) that best fits the user's exact needs and explain why in headlineVerdict and spokenSummary (2-3 crisp spoken sentences).
- Be brutally honest about hiddenGotchas (extra cables/breakers needed, voltage/plug mismatch, hard-to-find spare parts, or common counterfeit red flags).
- Provide 6 to 8 high-signal specMatrix rows comparing concrete real-world specs (each values[] array MUST have the exact same length as devices[]).
- Provide 3 to 5 practical inShopChecks to make on the box, label or unit.`,
  });

  const data = await callGemini(TEXT_MODEL(), {
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature: 0.25,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        required: [
          "category",
          "winnerIndex",
          "headlineVerdict",
          "spokenSummary",
          "runnerUpNote",
          "devices",
          "specMatrix",
          "inShopChecks",
        ],
        properties: {
          category: { type: "STRING" },
          winnerIndex: { type: "INTEGER" },
          headlineVerdict: { type: "STRING" },
          spokenSummary: { type: "STRING" },
          runnerUpNote: { type: "STRING" },
          devices: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              required: [
                "name",
                "brand",
                "bestFor",
                "scores",
                "pros",
                "cons",
                "hiddenGotchas",
                "setupDifficulty",
                "powerCompatibility",
              ],
              properties: {
                name: { type: "STRING" },
                brand: { type: "STRING" },
                bestFor: { type: "STRING" },
                scores: {
                  type: "OBJECT",
                  required: [
                    "overall",
                    "reliability",
                    "efficiency",
                    "setupEase",
                    "repairability",
                  ],
                  properties: {
                    overall: { type: "INTEGER" },
                    reliability: { type: "INTEGER" },
                    efficiency: { type: "INTEGER" },
                    setupEase: { type: "INTEGER" },
                    repairability: { type: "INTEGER" },
                  },
                },
                pros: { type: "ARRAY", items: { type: "STRING" } },
                cons: { type: "ARRAY", items: { type: "STRING" } },
                hiddenGotchas: { type: "ARRAY", items: { type: "STRING" } },
                setupDifficulty: { type: "STRING", enum: ["Easy", "Moderate", "Technical"] },
                powerCompatibility: { type: "STRING" },
              },
            },
          },
          specMatrix: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              required: ["feature", "values", "winnerIndex"],
              properties: {
                feature: { type: "STRING" },
                values: { type: "ARRAY", items: { type: "STRING" } },
                winnerIndex: { type: "INTEGER", nullable: true },
              },
            },
          },
          inShopChecks: { type: "ARRAY", items: { type: "STRING" } },
        },
      },
    },
  });

  return { ...readAnswer(data, comparisonAnswer), evidence: looked.evidence };
}

export async function answerComparisonQuestion(input: {
  report: Omit<ComparisonReport, "evidence">;
  question: string;
  language?: string;
}): Promise<{ answer: string }> {
  const lang = input.language?.trim() || "English";
  const deviceSummary = input.report.devices
    .map(
      (d, idx) =>
        `${idx + 1}. ${d.name} (${d.brand}) — Overall ${d.scores.overall}/100, Repairability ${d.scores.repairability}/100, Best for: ${d.bestFor}, Power: ${d.powerCompatibility}, Gotchas: ${d.hiddenGotchas.join("; ")}`,
    )
    .join("\n");

  const data = await callGemini(TEXT_MODEL(), {
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `You are FixEye, an expert consumer electronics & appliance advisor.
Category: ${input.report.category}
Winner: ${input.report.winnerName} (${input.report.headlineVerdict})
Compared devices:
${deviceSummary}

User's follow-up question: ${input.question}

Answer clearly, practically, and directly in ${lang} in 2–4 short sentences. Give concrete reasoning, and say so when you are not sure of a fact. ${NO_PRICES}`,
          },
        ],
      },
    ],
    generationConfig: { temperature: 0.3, maxOutputTokens: 1200 },
  });

  const answer = extractJsonText(data);
  return { answer };
}

export async function diagnoseAndPlanRepair(input: {
  deviceName?: string;
  errorCode?: string;
  symptom?: string;
  fileBase64?: string;
  fileMimeType?: string;
  language?: string;
}): Promise<RepairDiagnosisReport> {
  const lang = input.language?.trim() || "English";
  const parts: Array<Record<string, unknown>> = [];

  if (input.fileBase64 && input.fileMimeType) {
    parts.push({
      inlineData: {
        mimeType: input.fileMimeType,
        data: input.fileBase64,
      },
    });
  }

  parts.push({
    text: `You are FixEye, a master field repair technician and safety-first appliance diagnostics engineer.
Analyze the attached photo (if any — error display, blinking LED, leaking hose, tripped breaker, burnt component, or model plate) and the user's fault description below.
Return a strict JSON diagnostic and repair plan with every human-readable string written clearly in ${lang} (keep enum values exact).

Device: ${input.deviceName?.trim() || "Identify from the attached photo"}
Error code / LED pattern: ${input.errorCode?.trim() || "None specified"}
Observed symptom: ${input.symptom?.trim() || "Inspect attached photo for visible fault"}

CRITICAL SAFETY RULES:
- Set safetyLevel to "PRO_TECHNICIAN_ONLY" for lethal/specialized hazards (microwave high-voltage capacitor/magnetron, pressurized AC refrigerant leak, main utility breaker box, swollen lithium battery fire risk, internal inverter HV DC bus board). In those cases, repairSteps should cover ONLY safe external checks (power isolation, external reset, ventilation, preparing info for a certified technician) and NEVER tell the user to open high-voltage enclosures.
- Set safetyLevel to "CAUTION_POWER_OFF" when unplugging / flipping breakers / shutting water valves makes DIY repair safe (drain pump filter, hose replacement, carburetor cleaning, breaker reset, capacitor/fuse check only if safe).
- Set safetyLevel to "SAFE_DIY" for low-risk fixes (filter cleaning, cable reseat, software/factory reset, valve/hose check).

Output requirements:
- likelyCauses: 3 to 4 ranked causes with likelihoodPercent summing to ~100, concrete howToConfirm check, and diyFixable boolean.
- partsNeeded: 1 to 4 realistic replacement parts or consumables with the specOrPartHint to check on the old part.
- repairVsReplace: honest recommendation ("REPAIR" | "CONSIDER_REPLACE" | "REPLACE"), clear reasoning, and a replacementQuery string (3 top competing replacement models to compare if replacing).
- ${NO_PRICES}
- repairSteps: 4 to 7 sequential, visually verifiable SetupStep items ready to run directly inside FixEye Live AR Camera + Voice Repair mode!`,
  });

  const data = await callGemini(TEXT_MODEL(), {
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: "application/json",
      responseSchema: {
        type: "OBJECT",
        required: [
          "deviceName",
          "brand",
          "model",
          "category",
          "errorCodeMeaning",
          "safetyLevel",
          "safetyHeadline",
          "safetyWarnings",
          "spokenDiagnosis",
          "likelyCauses",
          "requiredTools",
          "partsNeeded",
          "repairVsReplace",
          "estimatedMinutes",
          "repairSteps",
        ],
        properties: {
          deviceName: { type: "STRING" },
          brand: { type: "STRING" },
          model: { type: "STRING" },
          category: { type: "STRING" },
          errorCodeMeaning: { type: "STRING" },
          safetyLevel: {
            type: "STRING",
            enum: ["SAFE_DIY", "CAUTION_POWER_OFF", "PRO_TECHNICIAN_ONLY"],
          },
          safetyHeadline: { type: "STRING" },
          safetyWarnings: { type: "ARRAY", items: { type: "STRING" } },
          spokenDiagnosis: { type: "STRING" },
          likelyCauses: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              required: ["cause", "likelihoodPercent", "howToConfirm", "diyFixable"],
              properties: {
                cause: { type: "STRING" },
                likelihoodPercent: { type: "INTEGER" },
                howToConfirm: { type: "STRING" },
                diyFixable: { type: "BOOLEAN" },
              },
            },
          },
          requiredTools: { type: "ARRAY", items: { type: "STRING" } },
          partsNeeded: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              required: ["name", "specOrPartHint"],
              properties: {
                name: { type: "STRING" },
                specOrPartHint: { type: "STRING" },
              },
            },
          },
          repairVsReplace: {
            type: "OBJECT",
            required: ["recommendation", "reasoning", "replacementQuery"],
            properties: {
              recommendation: {
                type: "STRING",
                enum: ["REPAIR", "CONSIDER_REPLACE", "REPLACE"],
              },
              reasoning: { type: "STRING" },
              replacementQuery: { type: "STRING" },
            },
          },
          estimatedMinutes: { type: "INTEGER" },
          repairSteps: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              required: [
                "stepNumber",
                "title",
                "instruction",
                "targetPart",
                "visualCheck",
                "caution",
                "estimatedSeconds",
              ],
              properties: {
                stepNumber: { type: "INTEGER" },
                title: { type: "STRING" },
                instruction: { type: "STRING" },
                targetPart: { type: "STRING" },
                visualCheck: { type: "STRING" },
                caution: { type: "STRING", nullable: true },
                estimatedSeconds: { type: "INTEGER" },
              },
            },
          },
        },
      },
    },
  });

  const report = readAnswer(data, diagnosisAnswer);
  return gateRepair(report, input, { basis: input.fileBase64 ? "photo" : "model_memory", sources: [] });
}

/** Dangerous jobs leave the server without any do-it-yourself instructions, whatever Gemini wrote. */
export function gateRepair(
  report: Omit<RepairDiagnosisReport, "safetyLevel" | "evidence"> & { safetyLevel?: RepairDiagnosisReport["safetyLevel"] },
  asked: { deviceName?: string; errorCode?: string; symptom?: string },
  evidence: Evidence,
): RepairDiagnosisReport {
  const topCause = [...report.likelyCauses].sort((a, b) => b.likelihoodPercent - a.likelihoodPercent)[0];
  const safetyLevel = hazardLevel(report.safetyLevel,
    asked.deviceName, asked.errorCode, asked.symptom, report.deviceName, topCause?.cause);
  if (safetyLevel !== "PRO_TECHNICIAN_ONLY") return { ...report, safetyLevel, evidence };
  return {
    ...report,
    safetyLevel,
    evidence,
    repairSteps: [],
    requiredTools: [],
    likelyCauses: report.likelyCauses.map((cause) => ({ ...cause, howToConfirm: "", diyFixable: false })),
  };
}

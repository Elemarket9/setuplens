import type {
  FrameAnalysisResult,
  GeneratedStepVisual,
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

interface GeminiResponse {
  candidates?: Array<{
    content?: {
      parts?: Array<{
        text?: string;
        inlineData?: { mimeType: string; data: string };
      }>;
    };
  }>;
  error?: { message?: string; code?: number };
}

async function callGemini(model: string, body: Record<string, unknown>): Promise<GeminiResponse> {
  const url = `${API_BASE}/models/${encodeURIComponent(model)}:generateContent`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey(),
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as GeminiResponse;
  if (!res.ok) {
    throw new Error(data.error?.message || `Gemini API error (${res.status})`);
  }
  return data;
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

  parts.push({
    text: `You are SetupLens, an expert field technician and appliance installation specialist.
Analyze the provided product manual PDF, device/label photo, or device description and produce a clear, safe, actionable first-time setup blueprint.
Write all instructions in ${language} (keep technical port names like WAN, LAN, AC IN, PV+, HDMI 1 exact).
${input.promptText ? `User context / device info: ${input.promptText}` : ""}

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

  const parsed = JSON.parse(extractJsonText(data)) as SetupBlueprint;
  if (!parsed.steps || !Array.isArray(parsed.steps) || parsed.steps.length === 0) {
    throw new Error("Could not extract setup steps from the provided input.");
  }
  return parsed;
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
            text: `You are SetupLens Live Vision Copilot guiding a user hands-free through setting up: ${input.deviceName}.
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
  "confidence": 0.0 to 1.0,
  "autoAdvance": true only if the visual completion check is clearly satisfied in this frame else false,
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

  const result = JSON.parse(extractJsonText(data)) as FrameAnalysisResult;
  result.overlays = Array.isArray(result.overlays)
    ? result.overlays.filter(
        (o) =>
          Array.isArray(o.box2d) &&
          o.box2d.length === 4 &&
          o.box2d[0] < o.box2d[2] &&
          o.box2d[1] < o.box2d[3],
      )
    : [];
  return result;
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

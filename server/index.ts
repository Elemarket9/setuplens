import cors from "cors";
import express from "express";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import multer from "multer";
import {
  analyzeLiveFrame,
  answerComparisonQuestion,
  compareDevices,
  diagnoseAndPlanRepair,
  generateStepVisual,
  parseManualOrDevice,
  synthesizeSpeech,
} from "./gemini.js";
import { attachLiveWebSocketServer } from "./live.js";
import type { ComparisonReport, SetupStep } from "../shared/types.js";

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 18 * 1024 * 1024 },
});

app.use(cors());
app.use(express.json({ limit: "15mb" }));

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    models: {
      text: process.env.GEMINI_TEXT_MODEL?.trim() || "gemini-3.5-flash",
      image: process.env.GEMINI_IMAGE_MODEL?.trim() || "gemini-3.1-flash-image",
      tts: process.env.GEMINI_TTS_MODEL?.trim() || "gemini-3.1-flash-tts-preview",
      live: process.env.GEMINI_LIVE_MODEL?.trim() || "gemini-3.1-flash-live-preview",
    },
  });
});

app.post("/api/manuals/parse", upload.single("file"), async (req, res) => {
  try {
    const promptText = typeof req.body?.promptText === "string" ? req.body.promptText.trim() : "";
    const language = typeof req.body?.language === "string" ? req.body.language.trim() : "English";
    const file = req.file;
    if (!file && !promptText) {
      res.status(400).json({ error: "Upload a manual PDF/photo or enter a device name/model." });
      return;
    }
    const blueprint = await parseManualOrDevice({
      promptText,
      language,
      fileBase64: file ? file.buffer.toString("base64") : undefined,
      fileMimeType: file ? file.mimetype : undefined,
    });
    res.json(blueprint);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to parse manual.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/vision/analyze-frame", async (req, res) => {
  try {
    const { imageBase64, mimeType, deviceName, step, question, language } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      deviceName?: string;
      step?: SetupStep;
      question?: string;
      language?: string;
    };
    if (!imageBase64 || !deviceName || !step) {
      res.status(400).json({ error: "imageBase64, deviceName, and step are required." });
      return;
    }
    const result = await analyzeLiveFrame({
      imageBase64,
      mimeType: mimeType || "image/jpeg",
      deviceName,
      step,
      question,
      language,
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Frame analysis failed.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/visuals/generate-step", async (req, res) => {
  try {
    const { deviceName, step, referenceFrameBase64, referenceMimeType, language } = req.body as {
      deviceName?: string;
      step?: SetupStep;
      referenceFrameBase64?: string;
      referenceMimeType?: string;
      language?: string;
    };
    if (!deviceName || !step) {
      res.status(400).json({ error: "deviceName and step are required." });
      return;
    }
    const visual = await generateStepVisual({
      deviceName,
      step,
      referenceFrameBase64,
      referenceMimeType,
      language,
    });
    res.json(visual);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Step visual generation failed.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/voice/speak", async (req, res) => {
  try {
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    const language = typeof req.body?.language === "string" ? req.body.language.trim() : "English";
    if (!text) {
      res.status(400).json({ error: "text is required." });
      return;
    }
    const audio = await synthesizeSpeech(text, language);
    res.json(audio);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Voice synthesis failed.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/compare", upload.array("files", 4), async (req, res) => {
  try {
    const promptText = typeof req.body?.promptText === "string" ? req.body.promptText : "";
    const userNeeds = typeof req.body?.userNeeds === "string" ? req.body.userNeeds : "";
    const budget = typeof req.body?.budget === "string" ? req.body.budget : "";
    const language = typeof req.body?.language === "string" ? req.body.language : "English";
    const uploadedFiles = (req.files as Express.Multer.File[] | undefined) ?? [];

    if (!promptText.trim() && uploadedFiles.length === 0) {
      res.status(400).json({ error: "Enter 2+ devices to compare or attach product photos / spec sheets." });
      return;
    }

    const report = await compareDevices({
      promptText,
      userNeeds,
      budget,
      language,
      files: uploadedFiles.map((f) => ({
        base64: f.buffer.toString("base64"),
        mimeType: f.mimetype || "image/jpeg",
      })),
    });
    res.json(report);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Device comparison failed.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/compare/ask", async (req, res) => {
  try {
    const { report, question, language } = req.body as {
      report?: ComparisonReport;
      question?: string;
      language?: string;
    };
    if (!report || !question?.trim()) {
      res.status(400).json({ error: "report and question are required." });
      return;
    }
    const result = await answerComparisonQuestion({
      report,
      question: question.trim(),
      language,
    });
    res.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Follow-up answer failed.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/repair/diagnose", upload.single("file"), async (req, res) => {
  try {
    const deviceName = typeof req.body?.deviceName === "string" ? req.body.deviceName : "";
    const errorCode = typeof req.body?.errorCode === "string" ? req.body.errorCode : "";
    const symptom = typeof req.body?.symptom === "string" ? req.body.symptom : "";
    const language = typeof req.body?.language === "string" ? req.body.language : "English";
    const file = req.file;

    if (!deviceName.trim() && !symptom.trim() && !errorCode.trim() && !file) {
      res.status(400).json({
        error: "Attach a photo of the fault/error code or describe the device and symptom.",
      });
      return;
    }

    const report = await diagnoseAndPlanRepair({
      deviceName,
      errorCode,
      symptom,
      language,
      fileBase64: file ? file.buffer.toString("base64") : undefined,
      fileMimeType: file ? file.mimetype : undefined,
    });
    res.json(report);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Repair diagnosis failed.";
    res.status(500).json({ error: message });
  }
});

const distDir = path.resolve(process.cwd(), "dist");
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get("/{*splat}", (_req, res) => {
    res.sendFile(path.join(distDir, "index.html"));
  });
}

const port = Number(process.env.PORT || 8787);
const server = http.createServer(app);
attachLiveWebSocketServer(server);
server.listen(port, "0.0.0.0", () => {
  console.log(`SetupLens server listening on http://127.0.0.1:${port} (WS /api/live ready)`);
});

import express, { type NextFunction, type Request, type RequestHandler, type Response } from "express";
import fs from "node:fs";
import path from "node:path";
import multer from "multer";
import type { ZodType } from "zod";
import { type Quota, corsAndOrigin, spend } from "./access.js";
import {
  analyzeLiveFrame, answerComparisonQuestion, compareDevices, diagnoseAndPlanRepair, generateStepVisual,
  modelNames, parseManualOrDevice, synthesizeSpeech,
} from "./gemini.js";
import { compareQuestion, frameRequest, speechRequest, visualRequest } from "./schemas.js";

const FILE_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"]);

class BadRequest extends Error {}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 18 * 1024 * 1024, files: 4, fieldSize: 20_000 },
  fileFilter: (_req, file, done) => {
    if (FILE_TYPES.has(file.mimetype)) done(null, true);
    else done(new BadRequest("Attach a PDF or a photo (JPG, PNG, WebP or HEIC)."));
  },
});

function read<T>(schema: ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new BadRequest(`Check ${parsed.error.issues[0]?.path.join(".") || "the request"} and try again.`);
  }
  return parsed.data;
}

const field = (req: Request, name: string, max = 4000) =>
  typeof req.body?.[name] === "string" ? (req.body[name] as string).trim().slice(0, max) : "";
const languageOf = (req: Request) => field(req, "language", 60) || "English";

const answer = (work: (req: Request) => Promise<unknown>): RequestHandler => async (req, res) => {
  res.json(await work(req));
};

export function createApp(quota: Quota) {
  const app = express();
  app.disable("x-powered-by");
  app.use("/api", corsAndOrigin);

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()), models: modelNames() });
  });

  // The limit is counted before a file or body is read, so a refused visitor costs nothing.
  const json = express.json({ limit: "15mb" });

  app.post("/api/manuals/parse", spend(quota, 10), upload.single("file"), answer((req) => {
    const promptText = field(req, "promptText");
    if (!req.file && !promptText) throw new BadRequest("Upload a manual PDF/photo or enter a device name/model.");
    return parseManualOrDevice({
      promptText, language: languageOf(req),
      fileBase64: req.file?.buffer.toString("base64"), fileMimeType: req.file?.mimetype,
    });
  }));

  app.post("/api/vision/analyze-frame", spend(quota, 1), json, answer((req) => analyzeLiveFrame(read(frameRequest, req.body))));
  app.post("/api/visuals/generate-step", spend(quota, 5), json, answer((req) => generateStepVisual(read(visualRequest, req.body))));
  app.post("/api/voice/speak", spend(quota, 1), json, answer((req) => {
    const { text, language } = read(speechRequest, req.body);
    return synthesizeSpeech(text, language);
  }));

  app.post("/api/compare", spend(quota, 10), upload.array("files", 4), answer((req) => {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const promptText = field(req, "promptText");
    if (!promptText && files.length === 0) throw new BadRequest("Enter 2+ devices to compare or attach product photos / spec sheets.");
    return compareDevices({
      promptText, userNeeds: field(req, "userNeeds"), language: languageOf(req),
      files: files.map((f) => ({ base64: f.buffer.toString("base64"), mimeType: f.mimetype })),
    });
  }));
  app.post("/api/compare/ask", spend(quota, 2), json, answer((req) => answerComparisonQuestion(read(compareQuestion, req.body))));

  app.post("/api/repair/diagnose", spend(quota, 10), upload.single("file"), answer((req) => {
    const [deviceName, errorCode, symptom] = ["deviceName", "errorCode", "symptom"].map((name) => field(req, name));
    if (!deviceName && !symptom && !errorCode && !req.file) {
      throw new BadRequest("Attach a photo of the fault/error code or describe the device and symptom.");
    }
    return diagnoseAndPlanRepair({
      deviceName, errorCode, symptom, language: languageOf(req),
      fileBase64: req.file?.buffer.toString("base64"), fileMimeType: req.file?.mimetype,
    });
  }));

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found." });
  });

  const distDir = path.resolve(process.cwd(), "dist");
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get("/{*splat}", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.use((err: Error & { status?: number }, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    const status = err instanceof BadRequest || err instanceof multer.MulterError ? 400
      : err.status && err.status < 500 ? err.status : 502;
    if (status === 502) console.error("AI request failed:", err.message);
    res.status(status).json({ error: err.name === "TimeoutError" ? "Gemini took too long to answer. Please try again." : err.message });
  });
  return app;
}

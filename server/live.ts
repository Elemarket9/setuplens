import type { IncomingMessage, Server as HttpServer } from "node:http";
import { WebSocket, WebSocketServer } from "ws";
import type { z } from "zod";
import { type Quota, limits, originAllowed, visitor } from "./access.js";
import { blueprintRequest, liveHighlight, liveMessage } from "./schemas.js";

type Guide = z.infer<typeof blueprintRequest>;
type Step = Guide["steps"][number];

const LIVE_WS_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

const DEFAULT_LIVE_MODEL = "models/gemini-3.1-flash-live-preview";

function liveModel(): string {
  const configured = process.env.GEMINI_LIVE_MODEL?.trim();
  if (!configured) return DEFAULT_LIVE_MODEL;
  return configured.startsWith("models/") ? configured : `models/${configured}`;
}

function buildLiveSystemInstruction(blueprint: Guide, activeStep: Step, language: string): string {
  const stepsList = blueprint.steps
    .map((s) => `Step ${s.stepNumber}: ${s.title} | Target: ${s.targetPart} | Check: ${s.visualCheck}`)
    .join("\n");
  const warnings = blueprint.safetyWarnings.length
    ? `Safety Warnings:\n- ${blueprint.safetyWarnings.join("\n- ")}`
    : "";

  return `You are FixEye Live, a calm, expert field technician guiding a user in real time via live camera video and full-duplex voice.
ALWAYS speak naturally in ${language} (keep printed hardware port markings like WAN, LAN, AC IN, DC+, HDMI exact).
Keep spoken replies concise (1-2 short sentences) so the user can work hands-free and interrupt you anytime.

Device: ${blueprint.deviceName} (${blueprint.brand} ${blueprint.model})
${warnings}

All Setup Steps:
${stepsList}

Currently Active Step ${activeStep.stepNumber}: ${activeStep.title}
Instruction: ${activeStep.instruction}
Target part: ${activeStep.targetPart}
Visual completion check: ${activeStep.visualCheck}
${activeStep.caution ? `Caution: ${activeStep.caution}` : ""}

Live Tool Rules:
- Whenever you spot the relevant port, cable, switch, or part in the live video stream, call highlight_ar_part with normalized [ymin, xmin, ymax, xmax] (0..1000) so the user sees a pulsing AR box on screen.
- If the user is about to connect the wrong port, reverse polarity, or do something unsafe, immediately interrupt verbally AND call report_safety_warning.
- Only mark the currently active step. Never skip ahead, and never say a step is verified unless you can see it in the video.
- If the work needs fixed mains wiring, an open high-voltage enclosure, gas, refrigerant or a damaged battery, stop and tell the user to call a qualified technician.
- When the live camera clearly shows the visual completion check for the current step is satisfied, call mark_step_complete and guide them into the next step.`;
}

const LIVE_TOOLS = [
  {
    functionDeclarations: [
      {
        name: "highlight_ar_part",
        description:
          "Draws a pulsing AR target box on the user's live camera feed around a visible port, cable, switch, LED, or component.",
        parameters: {
          type: "OBJECT",
          properties: {
            label: { type: "STRING", description: "Short part label (max 24 chars), e.g. 'Blue WAN Port'" },
            hint: { type: "STRING", description: "Short 2-5 word action tag, e.g. 'Plug modem cable here'" },
            kind: { type: "STRING", enum: ["target", "warning", "verified"] },
            ymin: { type: "INTEGER", description: "Top edge 0..1000" },
            xmin: { type: "INTEGER", description: "Left edge 0..1000" },
            ymax: { type: "INTEGER", description: "Bottom edge 0..1000" },
            xmax: { type: "INTEGER", description: "Right edge 0..1000" },
          },
          required: ["label", "kind", "ymin", "xmin", "ymax", "xmax"],
        },
      },
      {
        name: "mark_step_complete",
        description: "Marks a setup step as visually verified and advances the checklist.",
        parameters: {
          type: "OBJECT",
          properties: {
            stepNumber: { type: "INTEGER", description: "The completed step number (1-based)" },
            note: { type: "STRING", description: "Brief confirmation of what was visually verified" },
          },
          required: ["stepNumber"],
        },
      },
      {
        name: "report_safety_warning",
        description: "Displays an urgent red safety or wrong-connection alert banner on screen.",
        parameters: {
          type: "OBJECT",
          properties: {
            message: { type: "STRING", description: "Clear, urgent safety or wrong-port warning" },
          },
          required: ["message"],
        },
      },
    ],
  },
];

/** Gemini ends long video sessions, so the relay compresses the history and carries on over a new connection. */
const MAX_RECONNECTS = 5;

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}

interface GeminiLiveMessage {
  setupComplete?: unknown;
  sessionResumptionUpdate?: { newHandle?: string; resumable?: boolean };
  goAway?: unknown;
  serverContent?: {
    interrupted?: boolean;
    turnComplete?: boolean;
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    modelTurn?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> };
  };
  toolCall?: { functionCalls?: Array<{ id: string; name: string; args?: Record<string, unknown> }> };
}

/** One person's live session: a browser socket, and as many Gemini connections in turn as it takes. */
class LiveSession {
  private upstream: WebSocket | null = null;
  private ready = false;
  private started = false;
  private ended = false;
  private reconnects = 0;
  private handle: string | undefined;
  private activeIndex = 0;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly client: WebSocket,
    private readonly guide: Guide,
    private readonly language: string,
    activeStepIndex: number,
    private readonly url: string,
  ) {
    this.activeIndex = Math.min(activeStepIndex, guide.steps.length - 1);
  }

  private get step(): Step {
    return this.guide.steps[this.activeIndex];
  }

  connect() {
    if (this.ended) return;
    const previous = this.upstream;
    this.ready = false;
    const ws = new WebSocket(this.url, { handshakeTimeout: 15_000 });
    this.upstream = ws;
    previous?.close();

    ws.on("open", () => ws.send(JSON.stringify({
      setup: {
        model: liveModel(),
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Kore" } } },
        },
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        contextWindowCompression: { slidingWindow: {} },
        sessionResumption: this.handle ? { handle: this.handle } : {},
        systemInstruction: { parts: [{ text: buildLiveSystemInstruction(this.guide, this.step, this.language) }] },
        tools: LIVE_TOOLS,
      },
    })));
    ws.on("message", (raw) => {
      if (ws !== this.upstream) return;
      try {
        this.receive(JSON.parse(raw.toString()) as GeminiLiveMessage);
      } catch {
        console.warn("Skipped an unreadable Gemini Live message.");
      }
    });
    ws.on("error", (err) => console.warn("Gemini Live connection error:", err.message));
    ws.on("close", (code, reason) => {
      if (ws === this.upstream && !this.ended) this.recover(code, reason.toString());
    });
  }

  private recover(code: number, reason: string) {
    this.ready = false;
    if (!this.started || this.reconnects >= MAX_RECONNECTS) {
      sendJson(this.client, { type: "error", message: this.started
        ? "The live session was lost. Please start it again."
        : "Gemini Live is not available right now. You can still use Scan & Highlight." });
      console.warn(`Gemini Live closed: ${code} ${reason}`);
      this.end();
      return;
    }
    // A handle that was refused once is not tried again; the next connection starts from the active step.
    if (this.reconnects > 0) this.handle = undefined;
    sendJson(this.client, { type: "reconnecting" });
    this.timer = setTimeout(() => this.connect(), Math.min(250 * 2 ** this.reconnects, 4000));
    this.reconnects += 1;
  }

  private receive(data: GeminiLiveMessage) {
    if (data.setupComplete) {
      this.ready = true;
      const first = !this.started;
      this.started = true;
      sendJson(this.client, { type: "ready" });
      if (first) {
        this.say(`I just started live setup for ${this.guide.deviceName} on Step ${this.step.stepNumber}: ${this.step.title}. Greet me briefly in ${this.language} and tell me what to aim my camera at first.`);
      } else if (!this.handle) {
        this.say(`The connection dropped and is back. I am on Step ${this.step.stepNumber}: ${this.step.title}. Continue without greeting me again.`);
      }
      return;
    }
    if (data.sessionResumptionUpdate?.resumable && data.sessionResumptionUpdate.newHandle) {
      this.handle = data.sessionResumptionUpdate.newHandle;
    }
    if (data.goAway) {
      sendJson(this.client, { type: "reconnecting" });
      this.connect();
      return;
    }

    const content = data.serverContent;
    if (content) this.reconnects = 0;
    if (content?.interrupted) sendJson(this.client, { type: "interrupted" });
    if (content?.inputTranscription?.text) {
      sendJson(this.client, { type: "transcript", role: "user", text: content.inputTranscription.text });
    }
    if (content?.outputTranscription?.text) {
      sendJson(this.client, { type: "transcript", role: "assistant", text: content.outputTranscription.text });
    }
    for (const part of content?.modelTurn?.parts ?? []) {
      if (part.inlineData?.data) {
        sendJson(this.client, {
          type: "audio",
          mimeType: part.inlineData.mimeType || "audio/pcm;rate=24000",
          data: part.inlineData.data,
        });
      }
    }
    if (content?.turnComplete) sendJson(this.client, { type: "turn_complete" });

    const calls = data.toolCall?.functionCalls ?? [];
    if (calls.length > 0) {
      const functionResponses = calls.map((call) => ({
        id: call.id, name: call.name, response: this.useTool(call.name, call.args ?? {}),
      }));
      this.toGemini({ toolResponse: { functionResponses } });
    }
  }

  /** Gemini asks; this decides. A refused request tells Gemini why, and the screen never shows it. */
  private useTool(name: string, args: Record<string, unknown>): Record<string, unknown> {
    if (name === "highlight_ar_part") {
      const box = liveHighlight.safeParse(args);
      if (!box.success) return { ok: false, error: "The box must be inside 0..1000 with ymin < ymax and xmin < xmax." };
      sendJson(this.client, { type: "tool_event", name, args: box.data });
      return { ok: true };
    }
    if (name === "mark_step_complete") {
      if (Number(args.stepNumber) !== this.step.stepNumber) {
        return { ok: false, error: `Only the active step, ${this.step.stepNumber}, can be completed.` };
      }
      sendJson(this.client, { type: "tool_event", name, args: {
        stepNumber: this.step.stepNumber, note: typeof args.note === "string" ? args.note.slice(0, 500) : undefined } });
      if (this.activeIndex < this.guide.steps.length - 1) this.activeIndex += 1;
      return { ok: true, activeStep: this.step.stepNumber };
    }
    if (name === "report_safety_warning" && typeof args.message === "string" && args.message.trim()) {
      sendJson(this.client, { type: "tool_event", name, args: { message: args.message.slice(0, 500) } });
      return { ok: true };
    }
    return { ok: false, error: "Unknown request." };
  }

  media(kind: "audio" | "video", data: string) {
    const mimeType = kind === "audio" ? "audio/pcm;rate=16000" : "image/jpeg";
    this.toGemini({ realtimeInput: { [kind]: { mimeType, data } } });
  }

  goTo(stepNumber: number) {
    const index = this.guide.steps.findIndex((s) => s.stepNumber === stepNumber);
    // The screen repeats a step the server has already moved to; that is not news for Gemini.
    if (index < 0 || index === this.activeIndex) return;
    this.activeIndex = index;
    this.say(`I moved to Step ${stepNumber}: ${this.step.title}. Instruction: ${this.step.instruction}. Target: ${this.step.targetPart}. Visual check: ${this.step.visualCheck}. Guide me on this step now.`);
  }

  say(text: string) {
    this.toGemini({ clientContent: { turns: [{ role: "user", parts: [{ text }] }], turnComplete: true } });
  }

  private toGemini(payload: Record<string, unknown>) {
    if (this.ready && this.upstream?.readyState === WebSocket.OPEN) this.upstream.send(JSON.stringify(payload));
  }

  end() {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.timer);
    this.upstream?.close();
    sendJson(this.client, { type: "closed" });
  }
}

export function attachLiveWebSocketServer(server: HttpServer, quota: Quota, geminiUrl = LIVE_WS_URL) {
  const wss = new WebSocketServer({
    server,
    path: "/api/live",
    maxPayload: 3 * 1024 * 1024,
    verifyClient: ({ origin, req }: { origin?: string; req: IncomingMessage }) => originAllowed(origin, req.headers.host),
  });
  const open = new Map<string, number>();

  wss.on("connection", (client, req) => {
    const who = visitor(req);
    const mine = (open.get(who) ?? 0) + 1;
    open.set(who, mine);
    let session: LiveSession | null = null;
    let timeUp: NodeJS.Timeout | undefined;

    client.on("error", (err) => console.warn("Live client error:", err.message));
    client.on("close", () => {
      clearTimeout(timeUp);
      session?.end();
      const left = (open.get(who) ?? 1) - 1;
      if (left > 0) open.set(who, left);
      else open.delete(who);
    });

    const refuse = (message: string) => {
      sendJson(client, { type: "error", message });
      client.close();
    };
    const { livePerVisitor, liveTotal, liveMinutes } = limits();
    if (mine > livePerVisitor || wss.clients.size > liveTotal) {
      refuse("Too many live sessions are open. Please try again shortly.");
      return;
    }

    client.on("message", (raw) => {
      let json: unknown;
      try {
        json = JSON.parse(raw.toString());
      } catch {
        return;
      }
      const parsed = liveMessage.safeParse(json);
      if (!parsed.success) {
        if (!session) refuse("This setup guide could not be read. Please create it again.");
        return;
      }
      const msg = parsed.data;
      if (msg.type !== "start") {
        if (msg.type === "audio" || msg.type === "video") session?.media(msg.type, msg.data);
        else if (msg.type === "step_change") session?.goTo(msg.stepNumber);
        else session?.say(msg.text);
        return;
      }
      if (session) return;
      const key = process.env.GEMINI_API_KEY?.trim();
      if (!key) {
        refuse("GEMINI_API_KEY is not configured on the server.");
        return;
      }
      const wait = quota.take(who, 20);
      if (wait > 0) {
        refuse(`You have reached the usage limit. Try again in ${Math.ceil(wait / 60)} min.`);
        return;
      }
      session = new LiveSession(client, msg.blueprint, msg.language, msg.activeStepIndex,
        `${geminiUrl}?key=${encodeURIComponent(key)}`);
      session.connect();
      timeUp = setTimeout(() => refuse(`Live sessions last up to ${liveMinutes} minutes. Start again to continue.`), liveMinutes * 60_000);
    });
  });
  return wss;
}

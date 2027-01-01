import type { Server as HttpServer } from "node:http";
import { WebSocketServer, type WebSocket as ClientSocket } from "ws";
import type { SetupBlueprint, SetupStep } from "../shared/types.js";

const LIVE_WS_URL =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

const DEFAULT_LIVE_MODEL = "models/gemini-3.1-flash-live-preview";

function liveModel(): string {
  const configured = process.env.GEMINI_LIVE_MODEL?.trim();
  if (!configured) return DEFAULT_LIVE_MODEL;
  return configured.startsWith("models/") ? configured : `models/${configured}`;
}

interface ClientStartMsg {
  type: "start";
  blueprint: SetupBlueprint;
  activeStepIndex: number;
  language: string;
}

interface ClientAudioMsg {
  type: "audio";
  /** Base64 16kHz 16-bit mono little-endian PCM */
  data: string;
}

interface ClientVideoMsg {
  type: "video";
  /** Base64 JPEG frame */
  data: string;
}

interface ClientStepChangeMsg {
  type: "step_change";
  step: SetupStep;
}

interface ClientTextMsg {
  type: "text";
  text: string;
}

type ClientMsg =
  | ClientStartMsg
  | ClientAudioMsg
  | ClientVideoMsg
  | ClientStepChangeMsg
  | ClientTextMsg;

function buildLiveSystemInstruction(blueprint: SetupBlueprint, activeStep: SetupStep, language: string): string {
  const stepsList = blueprint.steps
    .map((s) => `Step ${s.stepNumber}: ${s.title} | Target: ${s.targetPart} | Check: ${s.visualCheck}`)
    .join("\n");
  const warnings = blueprint.safetyWarnings.length
    ? `Safety Warnings:\n- ${blueprint.safetyWarnings.join("\n- ")}`
    : "";

  return `You are SetupLens Live, a calm, expert field technician guiding a user in real time via live camera video and full-duplex voice.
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

function sendJson(ws: ClientSocket, payload: Record<string, unknown>) {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachLiveWebSocketServer(server: HttpServer) {
  const wss = new WebSocketServer({ server, path: "/api/live" });

  wss.on("connection", (clientWs) => {
    let upstream: WebSocket | null = null;
    let setupReady = false;

    const closeUpstream = () => {
      if (upstream) {
        try {
          upstream.close();
        } catch {
          // ignore
        }
        upstream = null;
        setupReady = false;
      }
    };

    clientWs.on("close", closeUpstream);
    clientWs.on("error", closeUpstream);

    clientWs.on("message", (raw) => {
      let msg: ClientMsg;
      try {
        msg = JSON.parse(raw.toString("utf8")) as ClientMsg;
      } catch {
        return;
      }

      if (msg.type === "start") {
        closeUpstream();
        const key = process.env.GEMINI_API_KEY?.trim();
        if (!key) {
          sendJson(clientWs, { type: "error", message: "GEMINI_API_KEY is not configured on the server." });
          return;
        }
        const activeStep = msg.blueprint.steps[msg.activeStepIndex] ?? msg.blueprint.steps[0];
        if (!activeStep) {
          sendJson(clientWs, { type: "error", message: "No active setup step provided." });
          return;
        }

        const model = liveModel();
        const url = `${LIVE_WS_URL}?key=${encodeURIComponent(key)}`;
        const ws = new WebSocket(url);
        upstream = ws;

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              setup: {
                model,
                generationConfig: {
                  responseModalities: ["AUDIO"],
                  speechConfig: {
                    voiceConfig: {
                      prebuiltVoiceConfig: { voiceName: "Kore" },
                    },
                  },
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {},
                systemInstruction: {
                  parts: [{ text: buildLiveSystemInstruction(msg.blueprint, activeStep, msg.language || "English") }],
                },
                tools: LIVE_TOOLS,
              },
            }),
          );
        };

        ws.onmessage = async (ev) => {
          try {
            const text =
              typeof ev.data === "string"
                ? ev.data
                : Buffer.from(await (ev.data as Blob).arrayBuffer()).toString("utf8");
            const data = JSON.parse(text) as Record<string, unknown>;

            if (data.setupComplete) {
              setupReady = true;
              sendJson(clientWs, { type: "ready", model });
              // Kick off a warm greeting for the active step
              ws.send(
                JSON.stringify({
                  clientContent: {
                    turns: [
                      {
                        role: "user",
                        parts: [
                          {
                            text: `I just started live setup for ${msg.blueprint.deviceName} on Step ${activeStep.stepNumber}: ${activeStep.title}. Greet me briefly in ${msg.language || "English"} and tell me what to aim my camera at first.`,
                          },
                        ],
                      },
                    ],
                    turnComplete: true,
                  },
                }),
              );
              return;
            }

            const serverContent = data.serverContent as
              | {
                  interrupted?: boolean;
                  turnComplete?: boolean;
                  inputTranscription?: { text?: string };
                  outputTranscription?: { text?: string };
                  modelTurn?: {
                    parts?: Array<{
                      text?: string;
                      inlineData?: { mimeType?: string; data?: string };
                    }>;
                  };
                }
              | undefined;

            if (serverContent?.interrupted) {
              sendJson(clientWs, { type: "interrupted" });
            }
            if (serverContent?.inputTranscription?.text) {
              sendJson(clientWs, {
                type: "transcript",
                role: "user",
                text: serverContent.inputTranscription.text,
              });
            }
            if (serverContent?.outputTranscription?.text) {
              sendJson(clientWs, {
                type: "transcript",
                role: "assistant",
                text: serverContent.outputTranscription.text,
              });
            }
            if (serverContent?.modelTurn?.parts) {
              for (const part of serverContent.modelTurn.parts) {
                if (part.inlineData?.data) {
                  sendJson(clientWs, {
                    type: "audio",
                    mimeType: part.inlineData.mimeType || "audio/pcm;rate=24000",
                    data: part.inlineData.data,
                  });
                }
              }
            }
            if (serverContent?.turnComplete) {
              sendJson(clientWs, { type: "turn_complete" });
            }

            const toolCall = data.toolCall as
              | {
                  functionCalls?: Array<{
                    id: string;
                    name: string;
                    args?: Record<string, unknown>;
                  }>;
                }
              | undefined;

            if (toolCall?.functionCalls?.length) {
              const responses = toolCall.functionCalls.map((call) => {
                sendJson(clientWs, {
                  type: "tool_event",
                  name: call.name,
                  args: call.args ?? {},
                });
                return {
                  id: call.id,
                  name: call.name,
                  response: { ok: true },
                };
              });
              ws.send(JSON.stringify({ toolResponse: { functionResponses: responses } }));
            }
          } catch (err) {
            sendJson(clientWs, {
              type: "error",
              message: err instanceof Error ? err.message : "Failed to parse live message.",
            });
          }
        };

        ws.onerror = () => {
          sendJson(clientWs, { type: "error", message: "Gemini Live upstream connection error." });
        };

        ws.onclose = (ev) => {
          setupReady = false;
          sendJson(clientWs, {
            type: "closed",
            code: ev.code,
            reason: ev.reason || "Live session ended",
          });
        };
        return;
      }

      if (!upstream || !setupReady || upstream.readyState !== WebSocket.OPEN) return;

      if (msg.type === "audio" && msg.data) {
        upstream.send(
          JSON.stringify({
            realtimeInput: {
              audio: {
                mimeType: "audio/pcm;rate=16000",
                data: msg.data,
              },
            },
          }),
        );
      } else if (msg.type === "video" && msg.data) {
        upstream.send(
          JSON.stringify({
            realtimeInput: {
              video: {
                mimeType: "image/jpeg",
                data: msg.data,
              },
            },
          }),
        );
      } else if (msg.type === "step_change" && msg.step) {
        upstream.send(
          JSON.stringify({
            clientContent: {
              turns: [
                {
                  role: "user",
                  parts: [
                    {
                      text: `I moved to Step ${msg.step.stepNumber}: ${msg.step.title}. Target: ${msg.step.targetPart}. Visual check: ${msg.step.visualCheck}. Guide me on this step now.`,
                    },
                  ],
                },
              ],
              turnComplete: true,
            },
          }),
        );
      } else if (msg.type === "text" && msg.text.trim()) {
        upstream.send(
          JSON.stringify({
            clientContent: {
              turns: [
                {
                  role: "user",
                  parts: [{ text: msg.text.trim() }],
                },
              ],
              turnComplete: true,
            },
          }),
        );
      }
    });
  });
}

import type { ArOverlayBox, SetupBlueprint, SetupStep } from "../shared/types";
import { liveWsUrl } from "./api";

export interface LiveTranscriptLine {
  id: number;
  role: "user" | "assistant";
  text: string;
}

export interface LiveSessionCallbacks {
  onStatus: (status: "connecting" | "live" | "reconnecting" | "closed") => void;
  onTranscript: (role: "user" | "assistant", text: string) => void;
  onHighlight: (overlay: ArOverlayBox) => void;
  onStepComplete: (stepNumber: number, note?: string) => void;
  onSafetyWarning: (message: string) => void;
  onError: (message: string) => void;
}

function downsampleTo16kPcm(float32: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === 16000) {
    const out = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputSampleRate / 16000;
  const newLength = Math.floor(float32.length / ratio);
  const out = new Int16Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(float32.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += float32[j];
      count++;
    }
    const sample = count > 0 ? sum / count : 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    out[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToInt16(b64: string): Int16Array {
  const binary = atob(b64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

/**
 * Full-duplex Gemini Live browser client:
 * - Captures microphone audio (16kHz PCM16) and streams it over WebSocket.
 * - Captures camera frames (1fps JPEG) and streams them over WebSocket.
 * - Plays incoming 24kHz PCM16 voice responses gaplessly with instant barge-in flush.
 * - Dispatches real-time AR highlights, safety warnings, and step verifications.
 */
export class FixEyeLiveClient {
  private ws: WebSocket | null = null;
  private micStream: MediaStream | null = null;
  private micCtx: AudioContext | null = null;
  private micProcessor: ScriptProcessorNode | null = null;
  private playCtx: AudioContext | null = null;
  private nextPlayTime = 0;
  private activeSources: Set<AudioBufferSourceNode> = new Set();
  private videoTimer: number | null = null;
  private muted = false;
  private callbacks: LiveSessionCallbacks;

  constructor(callbacks: LiveSessionCallbacks) {
    this.callbacks = callbacks;
  }

  setMuted(muted: boolean) {
    this.muted = muted;
  }

  async start(opts: {
    blueprint: SetupBlueprint;
    activeStepIndex: number;
    language: string;
    captureFrameBase64: () => string | null;
  }) {
    this.stop();
    this.callbacks.onStatus("connecting");

    // 1. Open mic stream (optional — if blocked on desktop, live video + text + voice output still work)
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch {
      this.micStream = null;
    }

    // 2. Prepare 24kHz AudioContext for gapless playback (fallback to hardware rate on older WebViews)
    try {
      this.playCtx = new AudioContext({ sampleRate: 24000 });
    } catch {
      this.playCtx = new AudioContext();
    }
    await this.playCtx.resume().catch(() => {});
    this.nextPlayTime = this.playCtx.currentTime;

    // 3. Connect to /api/live relay
    const ws = new WebSocket(liveWsUrl());
    this.ws = ws;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: "start",
          blueprint: opts.blueprint,
          activeStepIndex: opts.activeStepIndex,
          language: opts.language,
        }),
      );
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === "ready") {
        this.callbacks.onStatus("live");
        // After a reconnect the microphone and camera are still running.
        if (!this.micProcessor) this.startMicPump();
        if (this.videoTimer === null) this.startVideoPump(opts.captureFrameBase64);
      } else if (msg.type === "reconnecting") {
        this.flushPlayback();
        this.callbacks.onStatus("reconnecting");
      } else if (msg.type === "audio" && typeof msg.data === "string") {
        this.enqueuePcmAudio(msg.data, typeof msg.mimeType === "string" ? msg.mimeType : undefined);
      } else if (msg.type === "interrupted") {
        this.flushPlayback();
      } else if (msg.type === "transcript" && typeof msg.text === "string") {
        this.callbacks.onTranscript(msg.role === "user" ? "user" : "assistant", msg.text);
      } else if (msg.type === "tool_event" && typeof msg.name === "string") {
        this.handleToolEvent(msg.name, (msg.args ?? {}) as Record<string, unknown>);
      } else if (msg.type === "error" && typeof msg.message === "string") {
        this.callbacks.onError(msg.message);
      } else if (msg.type === "closed") {
        this.stop();
      }
    };

    ws.onerror = () => {
      this.callbacks.onError("Live streaming connection error.");
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.cleanupMedia();
      this.callbacks.onStatus("closed");
    };
  }

  sendStepChange(step: SetupStep) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "step_change", stepNumber: step.stepNumber }));
    }
  }

  sendText(text: string) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && text.trim()) {
      this.ws.send(JSON.stringify({ type: "text", text: text.trim() }));
    }
  }

  stop() {
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.cleanupMedia();
    this.callbacks.onStatus("closed");
  }

  private startMicPump() {
    if (!this.micStream || !this.ws) return;
    try {
      const ctx = new AudioContext();
      this.micCtx = ctx;
      void ctx.resume().catch(() => {});
      const source = ctx.createMediaStreamSource(this.micStream);
      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const silentSink = ctx.createGain();
      silentSink.gain.value = 0;
      this.micProcessor = processor;
      processor.onaudioprocess = (ev) => {
        if (this.muted || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        const input = ev.inputBuffer.getChannelData(0);
        const pcm16 = downsampleTo16kPcm(input, ctx.sampleRate);
        const b64 = bytesToBase64(new Uint8Array(pcm16.buffer));
        this.ws.send(JSON.stringify({ type: "audio", data: b64 }));
      };
      source.connect(processor);
      processor.connect(silentSink);
      silentSink.connect(ctx.destination);
    } catch {
      // Mic pump unavailable; video + text still work
    }
  }

  private startVideoPump(captureFrameBase64: () => string | null) {
    if (this.videoTimer !== null) window.clearInterval(this.videoTimer);
    const sendFrame = () => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const b64 = captureFrameBase64();
      if (b64) {
        this.ws.send(JSON.stringify({ type: "video", data: b64 }));
      }
    };
    sendFrame();
    this.videoTimer = window.setInterval(sendFrame, 1000);
  }

  private enqueuePcmAudio(b64: string, mimeType?: string) {
    if (!this.playCtx) return;
    if (this.playCtx.state === "suspended") {
      void this.playCtx.resume();
    }
    const rateMatch = mimeType?.match(/rate=(\d+)/i);
    const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
    const pcm16 = base64ToInt16(b64);
    const float32 = new Float32Array(pcm16.length);
    for (let i = 0; i < pcm16.length; i++) {
      float32[i] = pcm16[i] / 0x8000;
    }
    const buffer = this.playCtx.createBuffer(1, float32.length, sampleRate);
    buffer.copyToChannel(float32, 0);

    const src = this.playCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.playCtx.destination);
    const now = this.playCtx.currentTime;
    const startAt = Math.max(now + 0.02, this.nextPlayTime);
    src.start(startAt);
    this.nextPlayTime = startAt + buffer.duration;
    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
    };
  }

  private flushPlayback() {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    if (this.playCtx) {
      this.nextPlayTime = this.playCtx.currentTime;
    }
  }

  private handleToolEvent(name: string, args: Record<string, unknown>) {
    if (name === "highlight_ar_part") {
      const ymin = Number(args.ymin ?? 0);
      const xmin = Number(args.xmin ?? 0);
      const ymax = Number(args.ymax ?? 0);
      const xmax = Number(args.xmax ?? 0);
      if (ymin < ymax && xmin < xmax) {
        const kind =
          args.kind === "warning" || args.kind === "verified" ? args.kind : "target";
        this.callbacks.onHighlight({
          label: String(args.label ?? "Target"),
          hint: args.hint ? String(args.hint) : undefined,
          kind,
          box2d: [ymin, xmin, ymax, xmax],
        });
      }
    } else if (name === "mark_step_complete") {
      const stepNumber = Number(args.stepNumber ?? 0);
      if (stepNumber > 0) {
        this.callbacks.onStepComplete(stepNumber, args.note ? String(args.note) : undefined);
      }
    } else if (name === "report_safety_warning" && args.message) {
      this.callbacks.onSafetyWarning(String(args.message));
    }
  }

  private cleanupMedia() {
    if (this.videoTimer !== null) {
      window.clearInterval(this.videoTimer);
      this.videoTimer = null;
    }
    if (this.micProcessor) {
      try {
        this.micProcessor.disconnect();
      } catch {
        // ignore
      }
      this.micProcessor = null;
    }
    if (this.micCtx) {
      void this.micCtx.close().catch(() => {});
      this.micCtx = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    this.flushPlayback();
    if (this.playCtx) {
      void this.playCtx.close().catch(() => {});
      this.playCtx = null;
    }
  }
}

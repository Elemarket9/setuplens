import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  Download,
  FileText,
  Film,
  ImagePlus,
  Loader2,
  Mic,
  MicOff,
  Radio,
  ScanEye,
  Sparkles,
  Square,
  Video,
  Volume2,
  Wrench,
} from "lucide-react";
import type {
  FrameAnalysisResult,
  GeneratedStepVisual,
  SetupBlueprint,
} from "../shared/types";
import { LANGUAGE_REGIONS, WORLD_LANGUAGES, speechLocaleForLanguage } from "./languages";
import { SetupLensLiveClient, type LiveTranscriptLine } from "./liveSession";
import { DEVICE_PRESETS } from "./presets";
import { drawArFrame, renderStoryboardVideo } from "./videoRecorder";

interface HealthInfo {
  ok: boolean;
  geminiConfigured: boolean;
  models: { text: string; image: string; tts: string; live?: string };
}

export function App() {
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [selectedLanguage, setSelectedLanguage] = useState("English");
  const [customLanguage, setCustomLanguage] = useState("");
  const language =
    selectedLanguage === "__custom__"
      ? customLanguage.trim() || "English"
      : selectedLanguage;

  // Intake state
  const [promptText, setPromptText] = useState("");
  const [manualFile, setManualFile] = useState<File | null>(null);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Active setup state
  const [blueprint, setBlueprint] = useState<SetupBlueprint | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [completedSteps, setCompletedSteps] = useState<Record<number, boolean>>({});
  const [analysis, setAnalysis] = useState<FrameAnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [autoScan, setAutoScan] = useState(false);
  const [question, setQuestion] = useState("");
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);

  // Camera & uploaded test photo state
  const [cameraOn, setCameraOn] = useState(false);
  const [uploadedPreview, setUploadedPreview] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const uploadedImgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Live session recording + generated step visuals + storyboard video
  const [recording, setRecording] = useState(false);
  const [recordedVideoUrl, setRecordedVideoUrl] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const [stepVisuals, setStepVisuals] = useState<Record<number, GeneratedStepVisual>>({});
  const [generatingVisual, setGeneratingVisual] = useState(false);
  const [renderingStoryboard, setRenderingStoryboard] = useState(false);
  const [storyboardUrl, setStoryboardUrl] = useState<string | null>(null);

  // Bidirectional Gemini Live Voice + Video streaming state
  const [liveStatus, setLiveStatus] = useState<"closed" | "connecting" | "live">("closed");
  const [liveMuted, setLiveMuted] = useState(false);
  const [liveTranscripts, setLiveTranscripts] = useState<LiveTranscriptLine[]>([]);
  const liveClientRef = useRef<SetupLensLiveClient | null>(null);
  const transcriptIdRef = useRef(0);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((d: HealthInfo) => setHealth(d))
      .catch(() => setHealth(null));
  }, []);

  const currentStep = blueprint ? blueprint.steps[activeIndex] ?? null : null;

  // 30fps AR canvas render loop
  useEffect(() => {
    if (!blueprint) return;
    let rafId = 0;
    const start = performance.now();
    const render = (now: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const src = cameraOn
            ? videoRef.current
            : uploadedPreview
              ? uploadedImgRef.current
              : null;
          drawArFrame(
            ctx,
            canvas.width,
            canvas.height,
            src,
            currentStep,
            analysis?.overlays ?? [],
            (now - start) / 1000,
          );
        }
      }
      rafId = requestAnimationFrame(render);
    };
    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [blueprint, cameraOn, uploadedPreview, currentStep, analysis]);

  const stopLiveCopilot = useCallback(() => {
    liveClientRef.current?.stop();
    liveClientRef.current = null;
    setLiveStatus("closed");
    setLiveMuted(false);
  }, []);

  const stopCamera = useCallback(() => {
    stopLiveCopilot();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOn(false);
    setAutoScan(false);
  }, [stopLiveCopilot]);

  useEffect(() => () => stopCamera(), [stopCamera]);

  async function startCamera() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setUploadedPreview(null);
      setCameraOn(true);
      return true;
    } catch {
      setError("Camera access was unavailable or blocked. You can still upload a device photo to test live AR vision.");
      return false;
    }
  }

  async function startLiveCopilot() {
    if (!blueprint) return;
    setError(null);
    if (!cameraOn && !uploadedPreview) {
      await startCamera();
    }
    setLiveTranscripts([]);
    setAutoScan(false);
    const client = new SetupLensLiveClient({
      onStatus: (s) => setLiveStatus(s),
      onTranscript: (role, text) => {
        setLiveTranscripts((prev) => {
          const last = prev[prev.length - 1];
          if (last && last.role === role) {
            return [...prev.slice(0, -1), { ...last, text: `${last.text}${text}` }];
          }
          transcriptIdRef.current += 1;
          return [...prev.slice(-10), { id: transcriptIdRef.current, role, text }];
        });
      },
      onHighlight: (overlay) => {
        setAnalysis((prev) => ({
          status: overlay.kind === "warning" ? "warning" : overlay.kind === "verified" ? "step_complete" : "in_progress",
          spokenGuidance: prev?.spokenGuidance ?? overlay.hint ?? overlay.label,
          warning: overlay.kind === "warning" ? overlay.hint ?? overlay.label : prev?.warning ?? null,
          confidence: 0.95,
          autoAdvance: false,
          overlays: [...(prev?.overlays ?? []).filter((o) => o.label !== overlay.label).slice(-2), overlay],
        }));
      },
      onStepComplete: (stepNumber, note) => {
        setCompletedSteps((prev) => ({ ...prev, [stepNumber]: true }));
        setAnalysis((prev) => ({
          status: "step_complete",
          spokenGuidance: note || `Step ${stepNumber} visually verified!`,
          warning: null,
          confidence: 0.96,
          autoAdvance: true,
          overlays: prev?.overlays ?? [],
        }));
        const nextIdx = blueprint.steps.findIndex((s) => s.stepNumber === stepNumber) + 1;
        if (nextIdx > 0 && nextIdx < blueprint.steps.length) {
          setActiveIndex(nextIdx);
        }
      },
      onSafetyWarning: (message) => {
        setAnalysis((prev) => ({
          status: "warning",
          spokenGuidance: message,
          warning: message,
          confidence: 0.98,
          autoAdvance: false,
          overlays: prev?.overlays ?? [],
        }));
      },
      onError: (msg) => setError(msg),
    });
    liveClientRef.current = client;
    await client.start({
      blueprint,
      activeStepIndex: activeIndex,
      language,
      captureFrameBase64: captureRawFrameBase64,
    });
  }

  function handleTestPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    stopCamera();
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      uploadedImgRef.current = img;
      setUploadedPreview(url);
      setAnalysis(null);
    };
    img.src = url;
  }

  async function speakText(text: string) {
    if (!voiceEnabled || !text.trim()) return;
    setSpeaking(true);
    try {
      const res = await fetch("/api/voice/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, language }),
      });
      if (!res.ok) throw new Error("TTS fallback");
      const data = (await res.json()) as { audioDataUrl: string };
      const audio = new Audio(data.audioDataUrl);
      audio.onended = () => setSpeaking(false);
      audio.onerror = () => setSpeaking(false);
      await audio.play();
    } catch {
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = speechLocaleForLanguage(language);
        u.onend = () => setSpeaking(false);
        u.onerror = () => setSpeaking(false);
        window.speechSynthesis.speak(u);
      } else {
        setSpeaking(false);
      }
    }
  }

  async function handleParse(e?: FormEvent, overridePrompt?: string) {
    e?.preventDefault();
    const text = (overridePrompt ?? promptText).trim();
    if (!text && !manualFile) {
      setError("Upload a PDF manual / device photo or enter a device name.");
      return;
    }
    setParsing(true);
    setError(null);
    try {
      const form = new FormData();
      if (text) form.append("promptText", text);
      form.append("language", language);
      if (manualFile && !overridePrompt) form.append("file", manualFile);

      const res = await fetch("/api/manuals/parse", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to build setup guide.");
      setBlueprint(data as SetupBlueprint);
      setActiveIndex(0);
      setCompletedSteps({});
      setAnalysis(null);
      setStepVisuals({});
      setRecordedVideoUrl(null);
      setStoryboardUrl(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not parse manual.");
    } finally {
      setParsing(false);
    }
  }

  function captureRawFrameBase64(): string | null {
    const src = cameraOn ? videoRef.current : uploadedPreview ? uploadedImgRef.current : null;
    if (!src) return null;
    const sw = src instanceof HTMLVideoElement ? src.videoWidth : src.naturalWidth;
    const sh = src instanceof HTMLVideoElement ? src.videoHeight : src.naturalHeight;
    if (!sw || !sh) return null;
    const off = document.createElement("canvas");
    const maxW = 960;
    const scale = Math.min(1, maxW / sw);
    off.width = Math.round(sw * scale);
    off.height = Math.round(sh * scale);
    const ctx = off.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(src, 0, 0, off.width, off.height);
    return off.toDataURL("image/jpeg", 0.82).split(",")[1] ?? null;
  }

  const analyzeCurrentFrame = useCallback(
    async (spokenQuestion?: string) => {
      if (!blueprint || !currentStep || analyzing) return;
      const b64 = captureRawFrameBase64();
      if (!b64) {
        setError("Start the camera or upload a photo of your device first.");
        return;
      }
      setAnalyzing(true);
      setError(null);
      try {
        const res = await fetch("/api/vision/analyze-frame", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageBase64: b64,
            mimeType: "image/jpeg",
            deviceName: blueprint.deviceName,
            step: currentStep,
            question: spokenQuestion || undefined,
            language,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Vision check failed.");
        const result = data as FrameAnalysisResult;
        setAnalysis(result);
        void speakText(result.warning ? `Warning: ${result.warning}. ${result.spokenGuidance}` : result.spokenGuidance);
        if (result.autoAdvance && result.status === "step_complete") {
          setCompletedSteps((prev) => ({ ...prev, [currentStep.stepNumber]: true }));
          if (activeIndex < blueprint.steps.length - 1) {
            setTimeout(() => setActiveIndex((i) => Math.min(i + 1, blueprint.steps.length - 1)), 1400);
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Vision analysis failed.");
      } finally {
        setAnalyzing(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [blueprint, currentStep, analyzing, cameraOn, uploadedPreview, language, activeIndex],
  );

  // Periodic live auto-scan when enabled
  useEffect(() => {
    if (!autoScan || !cameraOn) return;
    const id = window.setInterval(() => {
      void analyzeCurrentFrame();
    }, 4500);
    return () => window.clearInterval(id);
  }, [autoScan, cameraOn, analyzeCurrentFrame]);

  function toggleVoiceMic() {
    const SpeechRec =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    if (!SpeechRec) {
      setError("Voice recognition is not supported in this browser. Type your question below instead.");
      return;
    }
    if (listening) {
      setListening(false);
      return;
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rec = new (SpeechRec as any)();
    rec.lang = speechLocaleForLanguage(language);
    rec.interimResults = false;
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rec.onresult = (ev: any) => {
      const transcript = ev.results?.[0]?.[0]?.transcript ?? "";
      if (transcript) {
        setQuestion(transcript);
        void analyzeCurrentFrame(transcript);
      }
    };
    rec.start();
  }

  function toggleRecording() {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const stream = canvas.captureStream(30);
    const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
      ? "video/webm;codecs=vp9"
      : "video/webm";
    const rec = new MediaRecorder(stream, { mimeType });
    recChunksRef.current = [];
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) recChunksRef.current.push(e.data);
    };
    rec.onstop = () => {
      const blob = new Blob(recChunksRef.current, { type: mimeType });
      setRecordedVideoUrl(URL.createObjectURL(blob));
    };
    rec.start();
    recorderRef.current = rec;
    setRecordedVideoUrl(null);
    setRecording(true);
  }

  async function handleGenerateVisual() {
    if (!blueprint || !currentStep) return;
    setGeneratingVisual(true);
    setError(null);
    try {
      const refB64 = captureRawFrameBase64();
      const res = await fetch("/api/visuals/generate-step", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceName: blueprint.deviceName,
          step: currentStep,
          referenceFrameBase64: refB64 ?? undefined,
          referenceMimeType: refB64 ? "image/jpeg" : undefined,
          language,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not generate step diagram.");
      setStepVisuals((prev) => ({ ...prev, [currentStep.stepNumber]: data as GeneratedStepVisual }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate step diagram.");
    } finally {
      setGeneratingVisual(false);
    }
  }

  async function handleExportStoryboard() {
    if (!blueprint) return;
    setRenderingStoryboard(true);
    setError(null);
    try {
      const url = await renderStoryboardVideo(blueprint, stepVisuals);
      setStoryboardUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not render walkthrough video.");
    } finally {
      setRenderingStoryboard(false);
    }
  }

  const completedCount = blueprint
    ? blueprint.steps.filter((s) => completedSteps[s.stepNumber]).length
    : 0;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <ScanEye size={19} />
          </div>
          <div>
            <div className="brand-name">SetupLens</div>
            <div className="brand-sub">Live AI Setup &amp; Field Repair Copilot</div>
          </div>
        </div>

        <div className="topbar-controls">
          <select
            aria-label="Guidance language"
            className="lang-select"
            value={selectedLanguage}
            onChange={(e) => setSelectedLanguage(e.target.value)}
          >
            {LANGUAGE_REGIONS.map((region) => (
              <optgroup key={region} label={region}>
                {WORLD_LANGUAGES.filter((l) => l.region === region).map((l) => (
                  <option key={l.name} value={l.name}>
                    {l.name === l.nativeName ? l.name : `${l.name} (${l.nativeName})`}
                  </option>
                ))}
              </optgroup>
            ))}
            <optgroup label="Any other language">
              <option value="__custom__">Other language (type any)…</option>
            </optgroup>
          </select>
          {selectedLanguage === "__custom__" && (
            <input
              aria-label="Custom language"
              className="lang-select"
              style={{ width: "11rem" }}
              placeholder="e.g. Krio, Welsh, Fante…"
              value={customLanguage}
              onChange={(e) => setCustomLanguage(e.target.value)}
            />
          )}

          <span className="status-chip" title="Gemini API status">
            <span className={`status-dot ${health?.geminiConfigured ? "" : "warn"}`} />
            {health?.geminiConfigured ? "Gemini Live Ready" : "API Key Needed"}
          </span>

          {blueprint && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                stopLiveCopilot();
                stopCamera();
                setBlueprint(null);
                setAnalysis(null);
                setUploadedPreview(null);
              }}
            >
              <ArrowLeft size={15} /> New Device
            </button>
          )}
        </div>
      </header>

      {!blueprint ? (
        <main className="intake-container">
          <section className="hero">
            <h1>Unbox anything. Set it up right the first time.</h1>
            <p>
              Upload a product manual PDF or snap the label on the box. SetupLens turns it into a
              live camera walkthrough with real-time AR port highlights, spoken guidance, safety
              alerts, and a recorded setup video.
            </p>
          </section>

          <form className="intake-card" onSubmit={(e) => void handleParse(e)}>
            <label className={`upload-zone ${manualFile ? "has-file" : ""}`}>
              <input
                type="file"
                accept=".pdf,image/*"
                hidden
                onChange={(e) => setManualFile(e.target.files?.[0] ?? null)}
              />
              <FileText size={28} color={manualFile ? "#059669" : "#d97706"} />
              <strong>
                {manualFile
                  ? `Attached: ${manualFile.name}`
                  : "Drop a PDF manual or photo of the product / model sticker"}
              </strong>
              <span style={{ fontSize: "0.84rem", color: "var(--ink-muted)" }}>
                PDF up to 18 MB, or JPEG/PNG photo of the back panel or box
              </span>
            </label>

            <label className="field-label" htmlFor="device-input">
              Or describe the device / model number
            </label>
            <input
              id="device-input"
              className="text-input"
              placeholder="e.g. Growatt 5kW Hybrid Inverter, TP-Link AX55 Router, LG Front-Load Washer..."
              value={promptText}
              onChange={(e) => setPromptText(e.target.value)}
            />

            {error && (
              <div className="notice error" role="alert">
                {error}
              </div>
            )}

            <div className="intake-actions">
              <span style={{ fontSize: "0.84rem", color: "var(--ink-muted)" }}>
                Powered by <span className="mono">{health?.models.text ?? "gemini-3.5-flash"}</span> +{" "}
                <span className="mono">{health?.models.image ?? "gemini-3.1-flash-image"}</span>
              </span>
              <button type="submit" className="btn btn-primary" disabled={parsing}>
                {parsing ? (
                  <>
                    <Loader2 size={16} className="spin" /> Building Setup Guide…
                  </>
                ) : (
                  <>
                    <Sparkles size={16} /> Build Live Setup Guide
                  </>
                )}
              </button>
            </div>
          </form>

          <section className="presets-section">
            <div className="presets-title">Or try an instant hardware setup demo</div>
            <div className="preset-grid">
              {DEVICE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="preset-btn"
                  disabled={parsing}
                  onClick={() => {
                    setPromptText(preset.name);
                    void handleParse(undefined, preset.promptText);
                  }}
                >
                  <span className="preset-cat">{preset.category}</span>
                  <span className="preset-name">{preset.name}</span>
                  <span className="preset-desc">{preset.description}</span>
                </button>
              ))}
            </div>
          </section>
        </main>
      ) : (
        <main className="workspace">
          {/* Left: Live Camera + AR Overlay + Setup Video Recorder */}
          <section className="stage-card">
            <div className="stage-header">
              <div>
                <h2 style={{ fontSize: "1.08rem" }}>{blueprint.deviceName}</h2>
                <div style={{ fontSize: "0.8rem", color: "var(--ink-muted)" }}>
                  {blueprint.brand} · {blueprint.model} · Step {activeIndex + 1} of{" "}
                  {blueprint.steps.length}
                </div>
              </div>
              <div className="toolbar-group">
                {liveStatus !== "closed" ? (
                  <>
                    <button
                      type="button"
                      className={`btn btn-sm ${liveMuted ? "btn-amber" : "btn-secondary"}`}
                      onClick={() => {
                        const next = !liveMuted;
                        setLiveMuted(next);
                        liveClientRef.current?.setMuted(next);
                      }}
                    >
                      {liveMuted ? <MicOff size={15} /> : <Mic size={15} />}{" "}
                      {liveMuted ? "Mic Muted" : "Mic Live"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={stopLiveCopilot}
                    >
                      <Square size={14} /> Stop Live
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="btn btn-amber btn-sm"
                    onClick={() => void startLiveCopilot()}
                  >
                    <Radio size={15} /> Live Voice + Video
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setVoiceEnabled((v) => !v)}
                >
                  <Volume2 size={15} /> {voiceEnabled ? "Voice ON" : "Voice OFF"}
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${recording ? "btn-danger" : "btn-secondary"}`}
                  onClick={toggleRecording}
                  disabled={!cameraOn && !uploadedPreview}
                >
                  {recording ? (
                    <>
                      <Square size={14} /> Stop REC
                    </>
                  ) : (
                    <>
                      <Video size={14} /> Record Setup Video
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="viewport-wrap">
              <video ref={videoRef} playsInline muted style={{ display: "none" }} />
              {cameraOn || uploadedPreview ? (
                <canvas
                  ref={canvasRef}
                  width={960}
                  height={600}
                  className="viewport-canvas"
                />
              ) : (
                <div className="viewport-empty">
                  <Camera size={40} color="#f59e0b" />
                  <strong style={{ color: "#ffffff", fontSize: "1.05rem" }}>
                    Point your camera at the device
                  </strong>
                  <span style={{ fontSize: "0.88rem" }}>
                    Start Live Copilot for real-time two-way voice + video with barge-in and AR
                    highlights, or upload a photo of your hardware to test on desktop.
                  </span>
                  <div className="toolbar-group" style={{ justifyContent: "center" }}>
                    <button
                      type="button"
                      className="btn btn-amber"
                      onClick={() => void startLiveCopilot()}
                    >
                      <Radio size={16} /> Start Live Copilot (Voice + Video)
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={() => void startCamera()}>
                      <Camera size={16} /> Camera Only
                    </button>
                    <label className="btn btn-secondary" style={{ cursor: "pointer" }}>
                      <ImagePlus size={16} /> Upload Device Photo
                      <input type="file" accept="image/*" hidden onChange={handleTestPhoto} />
                    </label>
                  </div>
                </div>
              )}

              {liveStatus !== "closed" && (
                <div className="live-badge">
                  <span>●</span>{" "}
                  {liveStatus === "connecting" ? "CONNECTING LIVE…" : "LIVE VOICE + VIDEO"}
                </div>
              )}

              {recording && (
                <div className="rec-badge">
                  <span>●</span> REC AR VIDEO
                </div>
              )}
            </div>

            <div className="stage-toolbar">
              <div className="toolbar-group">
                {cameraOn ? (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={stopCamera}>
                    <CameraOff size={15} /> Stop Camera
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => void startCamera()}
                  >
                    <Camera size={15} /> Camera
                  </button>
                )}
                <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer" }}>
                  <ImagePlus size={15} /> Photo
                  <input type="file" accept="image/*" hidden onChange={handleTestPhoto} />
                </label>
                {cameraOn && liveStatus === "closed" && (
                  <button
                    type="button"
                    className={`btn btn-sm ${autoScan ? "btn-amber" : "btn-secondary"}`}
                    onClick={() => setAutoScan((v) => !v)}
                  >
                    <ScanEye size={15} /> {autoScan ? "Auto-Scan ON" : "Auto-Scan"}
                  </button>
                )}
              </div>

              <div className="toolbar-group">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={analyzing || (!cameraOn && !uploadedPreview)}
                  onClick={() => void analyzeCurrentFrame()}
                >
                  {analyzing ? (
                    <>
                      <Loader2 size={15} /> Scanning…
                    </>
                  ) : (
                    <>
                      <ScanEye size={15} /> Scan &amp; Highlight Now
                    </>
                  )}
                </button>
              </div>
            </div>

            {liveTranscripts.length > 0 && (
              <div className="live-transcript" aria-live="polite">
                {liveTranscripts.map((line) => (
                  <div
                    key={line.id}
                    className={
                      line.role === "user" ? "live-line-user" : "live-line-assistant"
                    }
                  >
                    <strong>{line.role === "user" ? "You:" : "SetupLens:"}</strong> {line.text}
                  </div>
                ))}
              </div>
            )}

            {analysis && (
              <div
                className={`guidance-box ${
                  analysis.status === "warning"
                    ? "warning"
                    : analysis.status === "step_complete"
                      ? "complete"
                      : ""
                }`}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.5rem",
                    marginBottom: "0.3rem",
                  }}
                >
                  <strong style={{ fontSize: "0.86rem", textTransform: "uppercase" }}>
                    {analysis.status === "warning"
                      ? "⚠ Safety / Connection Alert"
                      : analysis.status === "step_complete"
                        ? "✓ Step Verified Visually"
                        : "Live Copilot Guidance"}
                  </strong>
                  <span className="mono" style={{ fontSize: "0.76rem", opacity: 0.8 }}>
                    {Math.round(analysis.confidence * 100)}% conf
                    {speaking ? " · Speaking" : ""}
                  </span>
                </div>
                {analysis.warning && (
                  <div style={{ fontWeight: 700, marginBottom: "0.3rem" }}>{analysis.warning}</div>
                )}
                <div>{analysis.spokenGuidance}</div>
              </div>
            )}

            <form
              className="ask-row"
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = question.trim();
                if (!trimmed) return;
                if (liveStatus === "live" && liveClientRef.current) {
                  liveClientRef.current.sendText(trimmed);
                  setLiveTranscripts((prev) => [
                    ...prev.slice(-7),
                    { id: ++transcriptIdRef.current, role: "user", text: trimmed },
                  ]);
                } else {
                  void analyzeCurrentFrame(trimmed);
                }
                setQuestion("");
              }}
            >
              <button
                type="button"
                className={`btn btn-sm ${listening ? "btn-danger" : "btn-secondary"}`}
                onClick={toggleVoiceMic}
                title="Ask by voice"
              >
                {listening ? <MicOff size={16} /> : <Mic size={16} />}
              </button>
              <input
                className="text-input"
                placeholder={
                  liveStatus === "live"
                    ? "Just speak aloud, or type a message into the live session…"
                    : 'Ask the copilot about what it sees (e.g. "Is this the WAN port?")'
                }
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={(analyzing && liveStatus !== "live") || !question.trim()}
              >
                {liveStatus === "live" ? "Send Live" : "Ask"}
              </button>
            </form>

            {error && (
              <div className="notice error" style={{ margin: "0 1.15rem 1.15rem" }} role="alert">
                {error}
              </div>
            )}

            {recordedVideoUrl && (
              <div style={{ padding: "0 1.15rem 1.15rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ fontSize: "0.9rem" }}>Recorded AR Setup Session</strong>
                  <a
                    href={recordedVideoUrl}
                    download={`setuplens-${blueprint.model.toLowerCase().replace(/\W+/g, "-")}.webm`}
                    className="btn btn-secondary btn-sm"
                    style={{ textDecoration: "none" }}
                  >
                    <Download size={14} /> Download WebM
                  </a>
                </div>
                <video src={recordedVideoUrl} controls className="video-player" />
              </div>
            )}
          </section>

          {/* Right: Grounded Checklist, Safety, Visual Step Generator & Walkthrough Export */}
          <aside>
            <div className="panel">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h3 style={{ fontSize: "1rem" }}>Setup Checklist</h3>
                <span className="mono" style={{ fontSize: "0.82rem", color: "var(--emerald-ink)", fontWeight: 700 }}>
                  {completedCount}/{blueprint.steps.length} done
                </span>
              </div>
              <p style={{ margin: "0.35rem 0 0", fontSize: "0.88rem", color: "var(--ink-muted)" }}>
                {blueprint.summary}
              </p>

              {blueprint.requiredTools.length > 0 && (
                <div className="tool-chips">
                  {blueprint.requiredTools.map((tool) => (
                    <span key={tool} className="chip">
                      <Wrench size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
                      {tool}
                    </span>
                  ))}
                </div>
              )}

              {blueprint.safetyWarnings.length > 0 && (
                <div className="safety-banner">
                  <strong>
                    <AlertTriangle size={14} style={{ marginRight: 5, verticalAlign: -2 }} />
                    Safety Checks
                  </strong>
                  <ul>
                    {blueprint.safetyWarnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              <ol className="step-list">
                {blueprint.steps.map((step, idx) => {
                  const isActive = idx === activeIndex;
                  const isDone = Boolean(completedSteps[step.stepNumber]);
                  const visual = stepVisuals[step.stepNumber];
                  return (
                    <li
                      key={step.stepNumber}
                      className={`step-item ${isActive ? "active" : ""} ${isDone ? "done" : ""}`}
                      onClick={() => {
                        setActiveIndex(idx);
                        setAnalysis(null);
                        if (liveStatus === "live") {
                          liveClientRef.current?.sendStepChange(step);
                        }
                      }}
                    >
                      <div className="step-head">
                        <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
                          <span className="step-num">
                            {isDone ? <Check size={14} /> : step.stepNumber}
                          </span>
                          <strong style={{ fontSize: "0.94rem" }}>{step.title}</strong>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            setCompletedSteps((prev) => ({
                              ...prev,
                              [step.stepNumber]: !prev[step.stepNumber],
                            }));
                          }}
                        >
                          <CheckCircle2 size={14} /> {isDone ? "Done" : "Mark"}
                        </button>
                      </div>

                      {isActive && (
                        <div className="step-body">
                          <p style={{ margin: 0 }}>{step.instruction}</p>
                          <div className="step-meta">
                            <span>
                              <strong>Target:</strong> {step.targetPart}
                            </span>
                            <span>
                              <strong>Visual check:</strong> {step.visualCheck}
                            </span>
                            {step.caution && (
                              <span style={{ color: "var(--crimson-ink)", fontWeight: 600 }}>
                                <strong>Watch out:</strong> {step.caution}
                              </span>
                            )}
                          </div>

                          <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.75rem", flexWrap: "wrap" }}>
                            <button
                              type="button"
                              className="btn btn-amber btn-sm"
                              disabled={generatingVisual}
                              onClick={(ev) => {
                                ev.stopPropagation();
                                void handleGenerateVisual();
                              }}
                            >
                              {generatingVisual ? (
                                <>
                                  <Loader2 size={14} /> Generating Diagram…
                                </>
                              ) : (
                                <>
                                  <Sparkles size={14} /> Generate Step Diagram
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                void speakText(`Step ${step.stepNumber}: ${step.title}. ${step.instruction}`);
                              }}
                            >
                              <Volume2 size={14} /> Read Aloud
                            </button>
                          </div>

                          {visual && (
                            <div className="visual-preview">
                              <img src={visual.imageDataUrl} alt={visual.caption} />
                              <div className="visual-caption">{visual.caption}</div>
                            </div>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="panel">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <div>
                  <h3 style={{ fontSize: "0.96rem" }}>Setup Walkthrough Video</h3>
                  <div style={{ fontSize: "0.8rem", color: "var(--ink-muted)" }}>
                    Compile all steps &amp; generated diagrams into a shareable setup video.
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={renderingStoryboard}
                  onClick={() => void handleExportStoryboard()}
                >
                  {renderingStoryboard ? (
                    <>
                      <Loader2 size={14} /> Rendering…
                    </>
                  ) : (
                    <>
                      <Film size={14} /> Generate Video
                    </>
                  )}
                </button>
              </div>

              {storyboardUrl && (
                <div style={{ marginTop: "0.75rem" }}>
                  <video src={storyboardUrl} controls className="video-player" />
                  <a
                    href={storyboardUrl}
                    download={`setuplens-walkthrough-${blueprint.model.toLowerCase().replace(/\W+/g, "-")}.webm`}
                    className="btn btn-secondary btn-sm"
                    style={{ marginTop: "0.5rem", textDecoration: "none" }}
                  >
                    <Download size={14} /> Download Walkthrough Video
                  </a>
                </div>
              )}
            </div>
          </aside>
        </main>
      )}
    </div>
  );
}

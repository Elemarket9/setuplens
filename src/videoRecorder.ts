import type { ArOverlayBox, GeneratedStepVisual, SetupBlueprint, SetupStep } from "../shared/types";

export interface StoryboardRenderOptions {
  language: string;
  includeNarration?: boolean;
  fetchNarrationAudio?: (text: string, language: string) => Promise<string | null>;
  onProgress?: (stage: string, percent: number) => void;
}

/** Draws live AR bounding boxes, corner reticles, directional arrows, and step HUD onto a canvas. */
export function drawArFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  source: HTMLVideoElement | HTMLImageElement | null,
  step: SetupStep | null,
  overlays: ArOverlayBox[],
  pulsePhase: number,
) {
  ctx.fillStyle = "#111317";
  ctx.fillRect(0, 0, width, height);

  if (source) {
    const sw = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
    const sh = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
    if (sw > 0 && sh > 0) {
      const scale = Math.min(width / sw, height / sh);
      const dw = sw * scale;
      const dh = sh * scale;
      const dx = (width - dw) / 2;
      const dy = (height - dh) / 2;
      ctx.drawImage(source, dx, dy, dw, dh);

      const pulse = 0.5 + 0.5 * Math.sin(pulsePhase * 4.5);
      for (const item of overlays) {
        const [ymin, xmin, ymax, xmax] = item.box2d;
        const x = dx + (xmin / 1000) * dw;
        const y = dy + (ymin / 1000) * dh;
        const bw = ((xmax - xmin) / 1000) * dw;
        const bh = ((ymax - ymin) / 1000) * dh;

        const color =
          item.kind === "warning" ? "#ef4444" : item.kind === "verified" ? "#10b981" : "#f59e0b";

        // Soft fill
        ctx.fillStyle =
          item.kind === "warning"
            ? `rgba(239, 68, 68, ${0.12 + pulse * 0.1})`
            : item.kind === "verified"
              ? "rgba(16, 185, 129, 0.14)"
              : `rgba(245, 158, 11, ${0.1 + pulse * 0.1})`;
        ctx.fillRect(x, y, bw, bh);

        // Corner reticles
        const corner = Math.max(12, Math.min(26, Math.min(bw, bh) * 0.28));
        ctx.strokeStyle = color;
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        // Top-left
        ctx.moveTo(x, y + corner);
        ctx.lineTo(x, y);
        ctx.lineTo(x + corner, y);
        // Top-right
        ctx.moveTo(x + bw - corner, y);
        ctx.lineTo(x + bw, y);
        ctx.lineTo(x + bw, y + corner);
        // Bottom-left
        ctx.moveTo(x, y + bh - corner);
        ctx.lineTo(x, y + bh);
        ctx.lineTo(x + corner, y + bh);
        // Bottom-right
        ctx.moveTo(x + bw - corner, y + bh);
        ctx.lineTo(x + bw, y + bh);
        ctx.lineTo(x + bw, y + bh - corner);
        ctx.stroke();

        // Label pill
        const tagText = item.hint ? `${item.label} · ${item.hint}` : item.label;
        ctx.font = '600 13px "Space Grotesk", sans-serif';
        const padX = 8;
        const tw = ctx.measureText(tagText).width;
        const pillW = tw + padX * 2;
        const pillH = 24;
        const pillX = Math.max(8, Math.min(width - pillW - 8, x));
        const pillY = y > 34 ? y - pillH - 6 : y + bh + 6;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, pillH, 6);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.fillText(tagText, pillX + padX, pillY + 16);
      }
    }
  }

  // Bottom HUD bar so recorded video is self-explanatory
  if (step) {
    const hudH = 62;
    const grad = ctx.createLinearGradient(0, height - hudH - 20, 0, height);
    grad.addColorStop(0, "rgba(17, 19, 23, 0)");
    grad.addColorStop(0.35, "rgba(17, 19, 23, 0.84)");
    grad.addColorStop(1, "rgba(17, 19, 23, 0.94)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, height - hudH - 20, width, hudH + 20);

    ctx.fillStyle = "#f59e0b";
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.fillText(`STEP ${step.stepNumber}  ·  TARGET: ${step.targetPart.toUpperCase()}`, 16, height - 38);

    ctx.fillStyle = "#ffffff";
    ctx.font = '600 16px "Space Grotesk", sans-serif';
    ctx.fillText(step.title, 16, height - 16);
  }
}

interface NarrationScene {
  id: string;
  kind: "intro" | "step" | "outro";
  step?: SetupStep;
  stepIndex?: number;
  narrationText: string;
  audioBuffer: AudioBuffer | null;
  durationSec: number;
}

/**
 * Compiles a 1280×720 HD animated setup walkthrough video with:
 * - Intro title & safety briefing card
 * - Step-by-step animated transitions, Ken Burns diagram zoom, pulsing callout arrows & subtitles
 * - Real Gemini TTS narration muxed into the WebM audio track (with silent fallback)
 * - Completion summary card
 */
export async function renderStoryboardVideo(
  blueprint: SetupBlueprint,
  visuals: Record<number, GeneratedStepVisual>,
  options: StoryboardRenderOptions = { language: "English", includeNarration: true },
): Promise<string> {
  if (typeof MediaRecorder === "undefined") {
    throw new Error("Video recording is not supported in this browser/WebView.");
  }
  const W = 1280;
  const H = 720;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  const onProgress = options.onProgress ?? (() => {});
  onProgress("Loading step diagrams…", 5);

  // 1. Preload all step diagram images / SVGs
  const loadedImages: Record<number, HTMLImageElement> = {};
  for (const step of blueprint.steps) {
    const vis = visuals[step.stepNumber];
    if (vis) {
      try {
        loadedImages[step.stepNumber] = await new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error("Failed to decode step image"));
          img.src = vis.imageDataUrl;
        });
      } catch {
        // Fallback to schematic card if an image fails to decode
      }
    }
  }

  // 2. Build scenes & optionally synthesize Gemini TTS narration
  const scenes: NarrationScene[] = [
    {
      id: "intro",
      kind: "intro",
      narrationText: `Welcome to SetupLens. Let's set up your ${blueprint.deviceName} in ${blueprint.steps.length} clear steps.${
        blueprint.safetyWarnings[0] ? ` Safety first: ${blueprint.safetyWarnings[0]}` : ""
      }`,
      audioBuffer: null,
      durationSec: 3.4,
    },
    ...blueprint.steps.map((step, idx) => ({
      id: `step-${step.stepNumber}`,
      kind: "step" as const,
      step,
      stepIndex: idx,
      narrationText: `Step ${step.stepNumber}: ${step.title}. ${step.instruction}${
        step.caution ? ` Watch out: ${step.caution}` : ""
      }`,
      audioBuffer: null,
      durationSec: 4.2,
    })),
    {
      id: "outro",
      kind: "outro",
      narrationText: `Setup complete for your ${blueprint.deviceName}. All ${blueprint.steps.length} steps are ready.`,
      audioBuffer: null,
      durationSec: 2.8,
    },
  ];

  let audioCtx: AudioContext | null = null;
  let audioDest: MediaStreamAudioDestinationNode | null = null;
  const wantNarration = options.includeNarration !== false && Boolean(options.fetchNarrationAudio);

  if (wantNarration && options.fetchNarrationAudio) {
    audioCtx = new AudioContext();
    audioDest = audioCtx.createMediaStreamDestination();
    for (let i = 0; i < scenes.length; i++) {
      const scene = scenes[i];
      onProgress(
        `Synthesizing narration (${i + 1}/${scenes.length})…`,
        10 + Math.round(((i + 1) / scenes.length) * 30),
      );
      try {
        const audioDataUrl = await options.fetchNarrationAudio(scene.narrationText, options.language);
        if (audioDataUrl) {
          const resp = await fetch(audioDataUrl);
          const arrBuf = await resp.arrayBuffer();
          const decoded = await audioCtx.decodeAudioData(arrBuf);
          scene.audioBuffer = decoded;
          scene.durationSec = Math.max(scene.durationSec, decoded.duration + 0.65);
        }
      } catch {
        // Keep silent timed fallback for this scene
      }
    }
  }

  // 3. Assemble combined video + audio MediaStream
  const videoStream = canvas.captureStream(30);
  const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
  const hasAnyAudio = scenes.some((s) => s.audioBuffer !== null);
  if (audioDest && hasAnyAudio) {
    tracks.push(...audioDest.stream.getAudioTracks());
  }
  const combinedStream = new MediaStream(tracks);

  const preferredMimes = hasAnyAudio
    ? ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
    : ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  const mimeType = preferredMimes.find((m) => MediaRecorder.isTypeSupported(m)) ?? "video/webm";

  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: 3_500_000,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<string>((resolve) => {
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType });
      if (audioCtx) {
        void audioCtx.close();
      }
      resolve(URL.createObjectURL(blob));
    };
  });

  recorder.start(250);

  // 4. Render every scene in real time synced to narration audio
  const totalDuration = scenes.reduce((acc, s) => acc + s.durationSec, 0);
  let elapsedBeforeScene = 0;
  const totalSteps = blueprint.steps.length;

  for (let sIdx = 0; sIdx < scenes.length; sIdx++) {
    const scene = scenes[sIdx];
    const durationMs = scene.durationSec * 1000;

    let audioSource: AudioBufferSourceNode | null = null;
    if (scene.audioBuffer && audioCtx && audioDest) {
      if (audioCtx.state === "suspended") {
        await audioCtx.resume();
      }
      audioSource = audioCtx.createBufferSource();
      audioSource.buffer = scene.audioBuffer;
      audioSource.connect(audioDest);
      audioSource.start();
    }

    const startTime = performance.now();
    while (true) {
      const now = performance.now();
      const localMs = now - startTime;
      const localT = Math.min(1, localMs / durationMs);
      const globalProgress = (elapsedBeforeScene + localMs / 1000) / totalDuration;
      const phaseSec = (elapsedBeforeScene + localMs / 1000);

      onProgress(
        scene.kind === "intro"
          ? "Rendering intro briefing…"
          : scene.kind === "outro"
            ? "Rendering completion card…"
            : `Rendering Step ${scene.step!.stepNumber}/${totalSteps}…`,
        42 + Math.round(Math.min(1, globalProgress) * 56),
      );

      // Subtle fade-in / fade-out envelope per scene
      const fadeIn = Math.min(1, localMs / 360);
      const fadeOut = Math.min(1, Math.max(0, (durationMs - localMs) / 280));
      const alpha = Math.min(fadeIn, fadeOut);

      drawBackdrop(ctx, W, H, phaseSec);

      ctx.save();
      ctx.globalAlpha = Math.max(0.05, alpha);
      if (scene.kind === "intro") {
        drawIntroScene(ctx, W, H, blueprint, localT, phaseSec, Boolean(scene.audioBuffer));
      } else if (scene.kind === "outro") {
        drawOutroScene(ctx, W, H, blueprint, localT, phaseSec, Boolean(scene.audioBuffer));
      } else if (scene.step) {
        drawStepScene(
          ctx,
          W,
          H,
          blueprint,
          scene.step,
          scene.stepIndex ?? 0,
          totalSteps,
          loadedImages[scene.step.stepNumber] ?? null,
          localT,
          phaseSec,
          Boolean(scene.audioBuffer),
        );
      }
      ctx.restore();

      // Persistent global progress timeline at very bottom
      drawTimelineBar(ctx, W, H, globalProgress, sIdx, scenes.length);

      if (localMs >= durationMs) break;
      await new Promise((r) => setTimeout(r, 33));
    }

    if (audioSource) {
      try {
        audioSource.stop();
      } catch {
        // already ended
      }
    }
    elapsedBeforeScene += scene.durationSec;
  }

  onProgress("Finalizing HD WebM video…", 99);
  recorder.stop();
  return done;
}

function drawBackdrop(ctx: CanvasRenderingContext2D, W: number, H: number, phaseSec: number) {
  ctx.fillStyle = "#111317";
  ctx.fillRect(0, 0, W, H);

  // Subtle industrial technical blueprint grid
  ctx.strokeStyle = "rgba(255, 255, 255, 0.035)";
  ctx.lineWidth = 1;
  const grid = 48;
  const drift = (phaseSec * 6) % grid;
  ctx.beginPath();
  for (let x = -grid + drift; x < W; x += grid) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, H);
  }
  for (let y = 0; y < H; y += grid) {
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
  }
  ctx.stroke();

  // Warm ambient corner glow
  const glow = ctx.createRadialGradient(W * 0.14, H * 0.12, 20, W * 0.14, H * 0.12, 460);
  glow.addColorStop(0, "rgba(217, 119, 6, 0.13)");
  glow.addColorStop(1, "rgba(17, 19, 23, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
}

function drawIntroScene(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  blueprint: SetupBlueprint,
  t: number,
  phaseSec: number,
  hasAudio: boolean,
) {
  const slideUp = (1 - easeOutCubic(Math.min(1, t * 3.5))) * 24;

  // Brand badge
  ctx.fillStyle = "#d97706";
  ctx.beginPath();
  ctx.roundRect(80, 74 + slideUp, 240, 34, 999);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = '700 13px "JetBrains Mono", monospace';
  ctx.fillText("SETUPLENS · GUIDED VIDEO", 98, 96 + slideUp);

  if (hasAudio) {
    drawAudioWaveBadge(ctx, W - 210, 74, phaseSec);
  }

  // Title
  ctx.fillStyle = "#ffffff";
  ctx.font = '700 46px "Space Grotesk", sans-serif';
  wrapText(ctx, blueprint.deviceName, 80, 174 + slideUp, W - 160, 54, 2);

  // Meta subtitle
  ctx.fillStyle = "#a1a1aa";
  ctx.font = '500 20px "DM Sans", sans-serif';
  ctx.fillText(
    `${blueprint.brand}  ·  ${blueprint.model}  ·  ${blueprint.steps.length} Steps  ·  ~${blueprint.estimatedMinutes} min`,
    80,
    272 + slideUp,
  );

  // Summary
  ctx.fillStyle = "#d4d4d8";
  ctx.font = '400 19px "DM Sans", sans-serif';
  wrapText(ctx, blueprint.summary, 80, 318 + slideUp, W - 180, 28, 3);

  // Tools row
  if (blueprint.requiredTools.length > 0) {
    ctx.fillStyle = "#f59e0b";
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillText("TOOLS NEEDED", 80, 434);
    let tx = 80;
    for (const tool of blueprint.requiredTools.slice(0, 5)) {
      ctx.font = '600 14px "DM Sans", sans-serif';
      const tw = ctx.measureText(tool).width;
      const chipW = tw + 26;
      if (tx + chipW > W - 80) break;
      ctx.fillStyle = "#1c1f26";
      ctx.strokeStyle = "#3f3f46";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(tx, 448, chipW, 34, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#f4f4f5";
      ctx.fillText(tool, tx + 13, 470);
      tx += chipW + 10;
    }
  }

  // Safety warning card
  if (blueprint.safetyWarnings.length > 0) {
    ctx.fillStyle = "rgba(185, 28, 28, 0.18)";
    ctx.strokeStyle = "rgba(239, 68, 68, 0.65)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(80, 514, W - 160, 118, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#fca5a5";
    ctx.font = '700 13px "JetBrains Mono", monospace';
    ctx.fillText("⚠ SAFETY BRIEFING", 104, 544);

    ctx.fillStyle = "#fee2e2";
    ctx.font = '500 16px "DM Sans", sans-serif';
    wrapText(ctx, blueprint.safetyWarnings.slice(0, 2).join("  •  "), 104, 574, W - 208, 24, 2);
  }
}

function drawStepScene(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  blueprint: SetupBlueprint,
  step: SetupStep,
  stepIdx: number,
  totalSteps: number,
  img: HTMLImageElement | null,
  t: number,
  phaseSec: number,
  hasAudio: boolean,
) {
  const ease = easeOutCubic(Math.min(1, t * 4));
  const panelShift = (1 - ease) * 28;

  // Top header bar
  ctx.fillStyle = "#f59e0b";
  ctx.font = '700 13px "JetBrains Mono", monospace';
  ctx.fillText(
    `SETUPLENS  ·  ${blueprint.deviceName.toUpperCase().slice(0, 38)}  ·  STEP ${step.stepNumber} OF ${totalSteps}`,
    44,
    42,
  );
  if (hasAudio) {
    drawAudioWaveBadge(ctx, W - 196, 20, phaseSec);
  }

  // Left visual stage (720×530)
  const vx = 44;
  const vy = 66;
  const vw = 720;
  const vh = 530;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(vx, vy, vw, vh, 16);
  ctx.clip();

  ctx.fillStyle = "#181b22";
  ctx.fillRect(vx, vy, vw, vh);

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    // Subtle Ken Burns zoom (1.00 -> 1.045)
    const zoom = 1 + t * 0.045;
    const baseScale = Math.min(vw / img.naturalWidth, vh / img.naturalHeight);
    const dw = img.naturalWidth * baseScale * zoom;
    const dh = img.naturalHeight * baseScale * zoom;
    ctx.drawImage(img, vx + (vw - dw) / 2, vy + (vh - dh) / 2, dw, dh);
  } else {
    // Industrial blueprint card fallback
    ctx.fillStyle = "#1c2029";
    ctx.fillRect(vx, vy, vw, vh);
    ctx.fillStyle = "#f59e0b";
    ctx.font = '700 16px "JetBrains Mono", monospace';
    ctx.fillText(`STEP ${step.stepNumber} SCHEMATIC`, vx + 36, vy + 74);
    ctx.fillStyle = "#ffffff";
    ctx.font = '700 32px "Space Grotesk", sans-serif';
    wrapText(ctx, step.title, vx + 36, vy + 124, vw - 72, 40, 3);
    ctx.fillStyle = "#a1a1aa";
    ctx.font = '500 18px "DM Sans", sans-serif';
    wrapText(ctx, `Target component: ${step.targetPart}`, vx + 36, vy + 276, vw - 72, 26, 2);
  }

  // Animated pulsing callout reticle + bouncing directional arrow over the visual stage
  const pulse = 0.5 + 0.5 * Math.sin(phaseSec * 5.2);
  const cx = vx + vw * 0.5;
  const cy = vy + vh * 0.52;
  const radius = 34 + pulse * 10;

  ctx.strokeStyle = `rgba(245, 158, 11, ${0.55 + pulse * 0.45})`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = "rgba(245, 158, 11, 0.16)";
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.52, 0, Math.PI * 2);
  ctx.fill();

  // Animated bouncing arrow pointing to target reticle
  const bounce = Math.sin(phaseSec * 6.5) * 8;
  const ax = cx - 94 + bounce;
  const ay = cy - 78 + bounce * 0.7;
  ctx.strokeStyle = "#f59e0b";
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(cx - 26, cy - 22);
  ctx.stroke();
  // Arrowhead
  ctx.fillStyle = "#f59e0b";
  ctx.beginPath();
  ctx.moveTo(cx - 20, cy - 17);
  ctx.lineTo(cx - 38, cy - 18);
  ctx.lineTo(cx - 27, cy - 34);
  ctx.closePath();
  ctx.fill();

  // Floating target pill at bottom of visual frame
  const targetLabel = `TARGET: ${step.targetPart}`;
  ctx.font = '700 13px "JetBrains Mono", monospace';
  const pillW = Math.min(vw - 36, ctx.measureText(targetLabel).width + 28);
  ctx.fillStyle = "rgba(17, 19, 23, 0.88)";
  ctx.strokeStyle = "#f59e0b";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(vx + 18, vy + vh - 52, pillW, 34, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fbbf24";
  ctx.fillText(targetLabel.slice(0, 62), vx + 32, vy + vh - 30);

  ctx.restore();

  // Outer frame border
  ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(vx, vy, vw, vh, 16);
  ctx.stroke();

  // Right instruction card
  const rx = 794 + panelShift;
  const rw = W - 794 - 44;

  // Step number badge
  ctx.fillStyle = "#d97706";
  ctx.beginPath();
  ctx.roundRect(rx, 66, 98, 30, 8);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = '700 13px "JetBrains Mono", monospace';
  ctx.fillText(`STEP ${stepIdx + 1}/${totalSteps}`, rx + 14, 86);

  // Step title
  ctx.fillStyle = "#ffffff";
  ctx.font = '700 28px "Space Grotesk", sans-serif';
  wrapText(ctx, step.title, rx, 134, rw, 35, 3);

  // Instruction body
  ctx.fillStyle = "#e4e4e7";
  ctx.font = '400 18px "DM Sans", sans-serif';
  wrapText(ctx, step.instruction, rx, 246, rw, 27, 6);

  // Visual Check box (emerald)
  ctx.fillStyle = "rgba(16, 185, 129, 0.13)";
  ctx.strokeStyle = "rgba(16, 185, 129, 0.55)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(rx, 428, rw, 78, 12);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#34d399";
  ctx.font = '700 12px "JetBrains Mono", monospace';
  ctx.fillText("✓ VISUAL CHECK", rx + 14, 450);
  ctx.fillStyle = "#d1fae5";
  ctx.font = '500 15px "DM Sans", sans-serif';
  wrapText(ctx, step.visualCheck, rx + 14, 474, rw - 28, 20, 2);

  // Caution box (crimson)
  if (step.caution) {
    ctx.fillStyle = "rgba(239, 68, 68, 0.14)";
    ctx.strokeStyle = "rgba(239, 68, 68, 0.55)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(rx, 518, rw, 78, 12);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#fca5a5";
    ctx.font = '700 12px "JetBrains Mono", monospace';
    ctx.fillText("⚠ WATCH OUT", rx + 14, 540);
    ctx.fillStyle = "#fee2e2";
    ctx.font = '500 15px "DM Sans", sans-serif';
    wrapText(ctx, step.caution, rx + 14, 564, rw - 28, 20, 2);
  }

  // Bottom subtitle caption strip
  ctx.fillStyle = "rgba(24, 27, 34, 0.92)";
  ctx.beginPath();
  ctx.roundRect(44, 616, W - 88, 56, 10);
  ctx.fill();
  ctx.fillStyle = "#f4f4f5";
  ctx.font = '500 16px "DM Sans", sans-serif';
  const caption = `${step.title}: ${step.instruction}`;
  const trimmed = caption.length > 125 ? `${caption.slice(0, 122)}…` : caption;
  ctx.fillText(trimmed, 62, 650);
}

function drawOutroScene(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  blueprint: SetupBlueprint,
  t: number,
  phaseSec: number,
  hasAudio: boolean,
) {
  const scale = easeOutCubic(Math.min(1, t * 3.5));

  if (hasAudio) {
    drawAudioWaveBadge(ctx, W - 210, 48, phaseSec);
  }

  // Animated emerald checkmark circle
  const cx = W / 2;
  const cy = H * 0.36;
  ctx.fillStyle = "rgba(16, 185, 129, 0.16)";
  ctx.beginPath();
  ctx.arc(cx, cy, 62 * scale, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "#10b981";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, 52 * scale, 0, Math.PI * 2);
  ctx.stroke();

  if (scale > 0.6) {
    ctx.strokeStyle = "#34d399";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(cx - 22, cy + 2);
    ctx.lineTo(cx - 6, cy + 18);
    ctx.lineTo(cx + 26, cy - 16);
    ctx.stroke();
  }

  ctx.textAlign = "center";
  ctx.fillStyle = "#34d399";
  ctx.font = '700 15px "JetBrains Mono", monospace';
  ctx.fillText("SETUP WALKTHROUGH COMPLETE", cx, cy + 102);

  ctx.fillStyle = "#ffffff";
  ctx.font = '700 38px "Space Grotesk", sans-serif';
  ctx.fillText(blueprint.deviceName, cx, cy + 150);

  ctx.fillStyle = "#a1a1aa";
  ctx.font = '500 19px "DM Sans", sans-serif';
  ctx.fillText(
    `All ${blueprint.steps.length} setup steps verified · Powered by SetupLens & Gemini`,
    cx,
    cy + 194,
  );
  ctx.textAlign = "left";
}

function drawAudioWaveBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  phaseSec: number,
) {
  ctx.fillStyle = "rgba(16, 185, 129, 0.18)";
  ctx.strokeStyle = "rgba(16, 185, 129, 0.65)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(x, y, 152, 30, 999);
  ctx.fill();
  ctx.stroke();

  // Animated 5-bar equalizer
  for (let b = 0; b < 5; b++) {
    const h = 5 + Math.abs(Math.sin(phaseSec * 9 + b * 1.1)) * 12;
    ctx.fillStyle = "#34d399";
    ctx.fillRect(x + 14 + b * 5, y + 15 - h / 2, 3, h);
  }

  ctx.fillStyle = "#d1fae5";
  ctx.font = '700 11px "JetBrains Mono", monospace';
  ctx.fillText("NARRATED", x + 48, y + 19);
}

function drawTimelineBar(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  globalProgress: number,
  sceneIdx: number,
  sceneCount: number,
) {
  const barY = H - 22;
  const barX = 44;
  const barW = W - 88;
  ctx.fillStyle = "#27272a";
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, 8, 4);
  ctx.fill();

  ctx.fillStyle = "#f59e0b";
  ctx.beginPath();
  ctx.roundRect(barX, barY, Math.max(8, barW * Math.min(1, globalProgress)), 8, 4);
  ctx.fill();

  // Scene markers
  ctx.fillStyle = "rgba(17, 19, 23, 0.7)";
  for (let i = 1; i < sceneCount; i++) {
    const mx = barX + (barW * i) / sceneCount;
    ctx.fillRect(mx - 1, barY, 2, 8);
  }

  void sceneIdx;
}

function easeOutCubic(x: number): number {
  return 1 - Math.pow(1 - x, 3);
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 10,
) {
  const words = text.split(/\s+/);
  let line = "";
  let cy = y;
  let linesDrawn = 0;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      linesDrawn += 1;
      if (linesDrawn >= maxLines) {
        ctx.fillText(`${line.slice(0, Math.max(0, line.length - 1))}…`, x, cy);
        return;
      }
      ctx.fillText(line, x, cy);
      line = w;
      cy += lineHeight;
    } else {
      line = test;
    }
  }
  if (line && linesDrawn < maxLines) ctx.fillText(line, x, cy);
}

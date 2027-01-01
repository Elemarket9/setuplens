import type { ArOverlayBox, GeneratedStepVisual, SetupBlueprint, SetupStep } from "../shared/types";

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

/** Stitches generated step visuals + blueprint instructions into a downloadable animated WebM walkthrough video. */
export async function renderStoryboardVideo(
  blueprint: SetupBlueprint,
  visuals: Record<number, GeneratedStepVisual>,
): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 540;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable.");

  const loadedImages: Record<number, HTMLImageElement> = {};
  for (const step of blueprint.steps) {
    const vis = visuals[step.stepNumber];
    if (vis) {
      loadedImages[step.stepNumber] = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Failed to decode step image"));
        img.src = vis.imageDataUrl;
      });
    }
  }

  const stream = canvas.captureStream(24);
  const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
    ? "video/webm;codecs=vp9"
    : "video/webm";
  const recorder = new MediaRecorder(stream, { mimeType });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<string>((resolve) => {
    recorder.onstop = () => {
      const blob = new Blob(chunks, { type: mimeType });
      resolve(URL.createObjectURL(blob));
    };
  });

  recorder.start();

  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const totalSteps = blueprint.steps.length;

  for (let i = 0; i < totalSteps; i++) {
    const step = blueprint.steps[i];
    const img = loadedImages[step.stepNumber];
    // Render 2.4 seconds per step with smooth progress bar animation
    const frames = 24;
    for (let f = 0; f < frames; f++) {
      const progress = (f + 1) / frames;
      ctx.fillStyle = "#111317";
      ctx.fillRect(0, 0, 960, 540);

      // Left / center visual panel
      if (img) {
        const scale = Math.min(540 / img.naturalWidth, 420 / img.naturalHeight);
        const dw = img.naturalWidth * scale;
        const dh = img.naturalHeight * scale;
        ctx.drawImage(img, 30 + (540 - dw) / 2, 48 + (420 - dh) / 2, dw, dh);
      } else {
        ctx.fillStyle = "#1c1f26";
        ctx.beginPath();
        ctx.roundRect(30, 48, 540, 420, 14);
        ctx.fill();
        ctx.fillStyle = "#f59e0b";
        ctx.font = '700 18px "JetBrains Mono", monospace';
        ctx.fillText(`STEP ${step.stepNumber} OF ${totalSteps}`, 60, 110);
        ctx.fillStyle = "#ffffff";
        ctx.font = '700 28px "Space Grotesk", sans-serif';
        ctx.fillText(step.title, 60, 155);
        ctx.fillStyle = "#a1a1aa";
        ctx.font = '500 16px "DM Sans", sans-serif';
        ctx.fillText(`Target: ${step.targetPart}`, 60, 200);
      }

      // Right info panel
      ctx.fillStyle = "#f59e0b";
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.fillText(`SETUPLENS  ·  STEP ${step.stepNumber}/${totalSteps}`, 600, 74);

      ctx.fillStyle = "#ffffff";
      ctx.font = '700 22px "Space Grotesk", sans-serif';
      wrapText(ctx, step.title, 600, 112, 330, 28);

      ctx.fillStyle = "#d4d4d8";
      ctx.font = '400 15px "DM Sans", sans-serif';
      wrapText(ctx, step.instruction, 600, 178, 330, 22);

      ctx.fillStyle = "#10b981";
      ctx.font = '600 13px "DM Sans", sans-serif';
      wrapText(ctx, `Check: ${step.visualCheck}`, 600, 360, 330, 20);

      // Progress bar
      ctx.fillStyle = "#27272a";
      ctx.fillRect(30, 504, 900, 8);
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect(30, 504, 900 * ((i + progress) / totalSteps), 8);

      await wait(100);
    }
  }

  recorder.stop();
  return done;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
) {
  const words = text.split(/\s+/);
  let line = "";
  let cy = y;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, cy);
      line = w;
      cy += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, cy);
}

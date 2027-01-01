# SetupLens — Live AI Appliance Setup & Field Repair Copilot

Unbox any appliance, inverter, router, or gadget and set it up right the first time.

**SetupLens** combines **Gemini 3.1 Flash Live** (true bidirectional voice + video WebSocket streaming with barge-in and live AR tool calling), **Gemini 3.5 Flash** (PDF manual ingestion + precision AR bounding-box detection), **Gemini 3.1 Flash Image** (technical step illustrations with SVG schematic fallback), and **Gemini 3.1 Flash TTS** (multilingual voice guidance) into a mobile-first web copilot that:

1. **Ingests any manual PDF, model sticker photo, or device name** into a grounded, safety-first setup blueprint in **80+ world & African languages—or any custom language you type**.
2. **Streams live bidirectional voice + camera video** (`/api/live`) so you can talk hands-free, interrupt mid-sentence (barge-in), and watch SetupLens highlight ports, warn about mistakes, and check off completed steps automatically.
3. **Records your live AR setup session** as a downloadable WebM video (`MediaRecorder`), and can also **generate technical step diagrams** and compile them into an animated **Setup Walkthrough Video**.

## Quick Start

```bash
npm install
cp .env.example .env
# Add your GEMINI_API_KEY from https://aistudio.google.com/apikey
npm run dev
```

Open `http://localhost:5173`.

## Architecture

- `server/live.ts` — Full-duplex WebSocket relay at `/api/live` to Gemini Live API (`models/gemini-3.1-flash-live-preview`) with 16kHz PCM mic input, 1fps JPEG camera frames, 24kHz PCM audio output, live transcriptions, and tool calling (`highlight_ar_part`, `mark_step_complete`, `report_safety_warning`).
- `server/gemini.ts` — Direct Gemini REST integration (`gemini-3.5-flash`, `gemini-3.1-flash-image` + SVG schematic fallback, `gemini-3.1-flash-tts-preview`).
- `server/index.ts` — Express 5 API (`/api/health`, `/api/live`, `/api/manuals/parse`, `/api/vision/analyze-frame`, `/api/visuals/generate-step`, `/api/voice/speak`) + static SPA serving in production.
- `src/liveSession.ts` — Browser full-duplex audio/video client (16kHz PCM capture, 24kHz gapless playback with instant barge-in flush, 1fps frame streaming).
- `src/App.tsx` — Mobile-first React 19 + Vite workspace with Live Copilot, desktop photo upload mode, voice Q&A, step checklist, and video capture.
- `src/videoRecorder.ts` — 30fps `<canvas>` AR overlay compositor and animated WebM walkthrough video renderer.

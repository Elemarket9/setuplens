# SetupLens — Live AI Appliance Setup & Field Repair Copilot

Unbox any appliance, inverter, router, or gadget and set it up right the first time.

**SetupLens** combines **Gemini 3.5 Flash** (PDF manual ingestion + real-time vision with AR bounding-box detection), **Gemini 3.1 Flash Image** (technical step illustrations), and **Gemini 3.1 Flash TTS** (hands-free voice guidance) into a mobile-first web copilot that:

1. **Ingests any manual PDF, model sticker photo, or device name** into a grounded, safety-first setup blueprint in **80+ world & African languages—or any custom language you type**.
2. **Guides you live via camera + voice** with real-time AR target boxes, port labels, mistake warnings, and automatic visual step verification.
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

- `server/gemini.ts` — Direct Gemini REST integration (`gemini-3.5-flash`, `gemini-3.1-flash-image`, `gemini-3.1-flash-tts-preview`).
- `server/index.ts` — Express 5 API (`/api/health`, `/api/manuals/parse`, `/api/vision/analyze-frame`, `/api/visuals/generate-step`, `/api/voice/speak`) + static SPA serving in production.
- `src/App.tsx` — Mobile-first React 19 + Vite workspace with live camera, desktop photo upload mode, voice Q&A, step checklist, and video capture.
- `src/videoRecorder.ts` — 30fps `<canvas>` AR overlay compositor and animated WebM walkthrough video renderer.

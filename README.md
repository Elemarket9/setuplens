# FixEye — Live AI Appliance Setup & Field Repair Copilot

Unbox any appliance, inverter, router, or gadget and set it up right the first time.

**FixEye** combines **Gemini 3.1 Flash Live** (true bidirectional voice + video WebSocket streaming with barge-in and live AR tool calling), **Gemini 3.5 Flash** (PDF manual ingestion + precision AR bounding-box detection), **Gemini 3.1 Flash Image** (technical step illustrations with SVG schematic fallback), and **Gemini 3.1 Flash TTS** (multilingual voice guidance) into a mobile-first web copilot that:

1. **Ingests any manual PDF, model sticker photo, or device name** into a grounded, safety-first setup blueprint in **80+ world & African languages—or any custom language you type**.
2. **Streams live bidirectional voice + camera video** (`/api/live`) so you can talk hands-free, interrupt mid-sentence (barge-in), and watch FixEye highlight ports, warn about mistakes, and check off completed steps automatically.
3. **Records your live AR setup session** as a downloadable WebM video (`MediaRecorder`), and can also **generate technical step diagrams** and compile them into an animated **Setup Walkthrough Video**.

## Quick Start

```bash
npm install
cp .env.example .env
# Add your GEMINI_API_KEY from https://aistudio.google.com/apikey
npm run dev
```

Open `http://localhost:5173`.

Run the tests with `npm test`. They use a stand-in for Gemini, so they need no key.

## Safety and honesty rules

These are enforced in code, not left to the model:

- **Dangerous faults get no repair steps.** If Gemini or the built-in hazard list (`shared/safety.ts`) says a fault is for a technician, the server removes the steps and tools. The hazard list matches English words only; in other languages the level is Gemini's own.
- **Power first.** Live help and scanning start only after the user confirms the power is off, or that a qualified installer is present.
- **Only the active step can be completed**, and photo checks move on only when the model is at least 80% sure, can see the part and reports no danger.
- **Every guide and comparison says where its facts came from:** the uploaded manual, a photo, published web pages with links, or unchecked AI memory.
- **No prices.** Comparisons cover reliability, efficiency, repairability, ease of setup and specifications.

## Putting it online

There are no user accounts, so limits protect the Gemini quota. Set them in `.env` (see `.env.example`):

- Set `NODE_ENV=production`. Other websites are refused unless listed in `ALLOWED_ORIGINS`.
- Behind a proxy such as Cloud Run or nginx, set `TRUST_PROXY_HOPS=1`, or all visitors share one limit. The proxy must pass on the original `Host`.
- Limits are kept in memory, so run one server instance. Also set a spending cap in Google AI Studio.

## Architecture

- `server/live.ts` — Full-duplex WebSocket relay at `/api/live` to Gemini Live API (`models/gemini-3.1-flash-live-preview`) with 16kHz PCM mic input, 1fps JPEG camera frames, 24kHz PCM audio output, live transcriptions, context compression and session resumption past the 2-minute video limit, and tool calling (`highlight_ar_part`, `mark_step_complete`, `report_safety_warning`).
- `server/gemini.ts` — Direct Gemini REST integration (`gemini-3.5-flash`, `gemini-3.1-flash-image` + SVG schematic fallback, `gemini-3.1-flash-tts-preview`).
- `server/app.ts` — Express 5 API (`/api/health`, `/api/live`, `/api/manuals/parse`, `/api/vision/analyze-frame`, `/api/visuals/generate-step`, `/api/voice/speak`) + static SPA serving in production.
- `server/schemas.ts` — Checks everything that comes from a browser or from Gemini.
- `server/access.ts` — Allowed addresses and usage limits.
- `src/liveSession.ts` — Browser full-duplex audio/video client (16kHz PCM capture, 24kHz gapless playback with instant barge-in flush, 1fps frame streaming).
- `src/App.tsx` — Mobile-first React 19 + Vite workspace with Live Copilot, desktop photo upload mode, voice Q&A, step checklist, and video capture.
- `src/videoRecorder.ts` — 30fps `<canvas>` AR overlay compositor and animated WebM walkthrough video renderer.

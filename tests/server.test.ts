import http from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { Quota, originAllowed, visitor } from "../server/access.js";
import { createApp } from "../server/app.js";
import { analyzeLiveFrame, compareDevices, diagnoseAndPlanRepair, gateRepair, parseManualOrDevice } from "../server/gemini.js";
import { attachLiveWebSocketServer } from "../server/live.js";
import { hazardLevel, stepPassed } from "../shared/safety.js";

const step = (n: number) => ({ stepNumber: n, title: `Step ${n}`, instruction: "Do it", targetPart: "WAN port", visualCheck: "LED on", estimatedSeconds: 30 });
const guide = { deviceName: "Router", brand: "B", model: "M", category: "Networking", summary: "s", difficulty: "Easy",
  estimatedMinutes: 5, requiredTools: [], safetyWarnings: [], safetyLevel: "SAFE_DIY", steps: [step(1), step(2), step(3)] };
const device = (name: string) => ({ name, brand: "B", bestFor: "x", pros: [], cons: [], hiddenGotchas: [], setupDifficulty: "Easy",
  powerCompatibility: "230V", scores: { overall: 80, reliability: 80, efficiency: 80, setupEase: 80, repairability: 80 } });
const comparison = { category: "c", winnerIndex: 1, headlineVerdict: "v", spokenSummary: "s", runnerUpNote: "r",
  devices: [device("One"), device("Two")], inShopChecks: [],
  specMatrix: [{ feature: "Power", values: ["1", "2"], winnerIndex: 0 }, { feature: "Short row", values: ["1"], winnerIndex: 0 }] };
const diagnosis = { deviceName: "Washer", brand: "B", model: "M", category: "c", errorCodeMeaning: "e", safetyLevel: "SAFE_DIY",
  safetyHeadline: "h", safetyWarnings: [], spokenDiagnosis: "d", requiredTools: ["Screwdriver"], partsNeeded: [], estimatedMinutes: 5,
  likelyCauses: [{ cause: "Blocked filter", likelihoodPercent: 90, howToConfirm: "Open it", diyFixable: true }],
  repairVsReplace: { recommendation: "REPAIR", reasoning: "r", replacementQuery: "q" }, repairSteps: [step(1)] };

const closers: Array<() => void> = [];
const realFetch = globalThis.fetch;
/** Answers Gemini calls in turn and records what was asked. */
function gemini(...answers: Array<Record<string, unknown>>) {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    asked.push(String(init.body));
    return new Response(JSON.stringify(answers[Math.min(asked.length, answers.length) - 1]));
  });
  return asked;
}
const says = (value: unknown, grounding?: unknown) => ({ candidates: [{ content: { parts: [{ text: typeof value === "string" ? value : JSON.stringify(value) }] }, groundingMetadata: grounding }] });
const listen = (server: http.Server) => new Promise<number>((done) => server.listen(0, "127.0.0.1", () => done((server.address() as AddressInfo).port)));

async function app() {
  const quota = new Quota();
  const upstreams: Array<{ socket: WebSocket; got: any[] }> = [];
  const fake = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise((done) => fake.on("listening", done));
  fake.on("connection", (socket) => {
    const upstream = { socket, got: [] as any[] };
    upstreams.push(upstream);
    socket.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      upstream.got.push(msg);
      if (msg.setup) socket.send(JSON.stringify({ setupComplete: {} }));
    });
  });
  const server = http.createServer(createApp(quota));
  attachLiveWebSocketServer(server, quota, `ws://127.0.0.1:${(fake.address() as AddressInfo).port}`);
  const port = await listen(server);
  closers.push(() => { fake.clients.forEach((c) => c.terminate()); fake.close(); server.closeAllConnections(); server.close(); });
  const live = async (options = {}) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/api/live`, options);
    const got: any[] = [];
    socket.on("message", (raw) => got.push(JSON.parse(raw.toString())));
    socket.on("error", () => {});
    closers.push(() => socket.terminate());
    await new Promise((done) => { socket.on("open", done); socket.on("close", done); });
    return { socket, got };
  };
  return { url: `http://127.0.0.1:${port}`, upstreams, live };
}

beforeEach(() => vi.stubEnv("GEMINI_API_KEY", "test"));
afterEach(() => { closers.splice(0).forEach((close) => close()); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("stays up whatever a stranger sends to the live socket", async () => {
  const { url, live } = await app();
  for (const bad of ["null", "{", "[]", '{"type":"start"}', '{"type":"start","blueprint":{"steps":[{}]}}', '{"type":"text"}']) {
    const { socket } = await live();
    socket.send(bad);
    await new Promise((done) => setTimeout(done, 40));
    socket.terminate();
    expect((await realFetch(`${url}/api/health`)).status).toBe(200);
  }
});

it("turns away other websites and accepts the app itself", async () => {
  const { url, live } = await app();
  expect((await realFetch(`${url}/api/health`, { headers: { origin: "https://other.example" } })).status).toBe(403);
  expect((await live({ origin: "https://other.example" })).socket.readyState).not.toBe(WebSocket.OPEN);
  expect((await live({ origin: url })).socket.readyState).toBe(WebSocket.OPEN);
  vi.stubEnv("NODE_ENV", "production");
  expect(originAllowed("http://localhost:5173", "fixeye.example")).toBe(false);
  vi.stubEnv("ALLOWED_ORIGINS", "https://localhost, https://app.example/");
  expect(originAllowed("https://app.example", "fixeye.example")).toBe(true);
});

it("stops a visitor and the whole day at their limits, and can't be fooled by a made-up address", () => {
  vi.stubEnv("AI_UNITS_PER_VISITOR", "10");
  vi.stubEnv("AI_UNITS_PER_DAY", "15");
  const quota = new Quota();
  expect(quota.take("a", 10, 0)).toBe(0);
  expect(quota.take("a", 1, 0)).toBeGreaterThan(0);
  expect(quota.take("b", 6, 0)).toBeGreaterThan(0);
  expect(quota.take("a", 1, 11 * 60_000)).toBe(0);
  const request = { headers: { "x-forwarded-for": "made-up, 9.9.9.9" }, socket: { remoteAddress: "1.1.1.1" } } as any;
  expect(visitor(request)).toBe("1.1.1.1");
  vi.stubEnv("TRUST_PROXY_HOPS", "1");
  expect(visitor(request)).toBe("9.9.9.9");
});

it("limits requests over HTTP and explains bad input", async () => {
  vi.stubEnv("AI_UNITS_PER_VISITOR", "3");
  const { url } = await app();
  const ask = (body: unknown) => realFetch(`${url}/api/compare/ask`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  expect((await ask({ report: {}, question: "x" })).status).toBe(400);
  const refused = await ask({});
  expect(refused.status).toBe(429);
  expect(refused.headers.get("retry-after")).toBeTruthy();
});

it("keeps a live session going when Gemini closes the connection", async () => {
  const { upstreams, live } = await app();
  const { socket, got } = await live();
  socket.send(JSON.stringify({ type: "start", blueprint: guide, activeStepIndex: 0, language: "English" }));
  await vi.waitFor(() => expect(upstreams[0]?.got.length).toBe(2));
  expect(upstreams[0].got[0].setup.contextWindowCompression).toEqual({ slidingWindow: {} });

  // Only the active step can be completed, and the server then follows to the next one.
  const mark = (id: string, stepNumber: number) => upstreams[0].socket.send(JSON.stringify({ toolCall: { functionCalls: [{ id, name: "mark_step_complete", args: { stepNumber } }] } }));
  mark("skip", 3);
  mark("right", 1);
  await vi.waitFor(() => expect(upstreams[0].got.length).toBe(4));
  expect(upstreams[0].got[2].toolResponse.functionResponses[0].response.ok).toBe(false);
  expect(upstreams[0].got[3].toolResponse.functionResponses[0].response).toEqual({ ok: true, activeStep: 2 });
  expect(got.filter((m) => m.type === "tool_event").map((m) => m.args.stepNumber)).toEqual([1]);

  upstreams[0].socket.send(JSON.stringify({ sessionResumptionUpdate: { newHandle: "h1", resumable: true } }));
  upstreams[0].socket.send("not json");
  await new Promise((done) => setTimeout(done, 50));
  upstreams[0].socket.close(1011);
  await vi.waitFor(() => expect(got.filter((m) => m.type === "ready").length).toBe(2), 3000);
  expect(upstreams[1].got[0].setup.sessionResumption).toEqual({ handle: "h1" });
  expect(upstreams[1].got[0].setup.systemInstruction.parts[0].text).toContain("Currently Active Step 2");
  upstreams[1].socket.send(JSON.stringify({ goAway: { timeLeft: "5s" } }));
  await vi.waitFor(() => expect(upstreams.length).toBe(3));
  await vi.waitFor(() => expect(got.filter((m) => m.type === "ready").length).toBe(3));
  socket.send(JSON.stringify({ type: "text", text: "hello" }));
  await vi.waitFor(() => expect(JSON.stringify(upstreams[2].got)).toContain("hello"));
  expect(got.some((m) => m.type === "closed" || m.type === "error")).toBe(false);
});

it("gives no do-it-yourself help for dangerous faults, even when Gemini calls them safe", async () => {
  gemini(says(diagnosis));
  const microwave = await diagnoseAndPlanRepair({ deviceName: "Microwave", symptom: "not heating" });
  expect(microwave.safetyLevel).toBe("PRO_TECHNICIAN_ONLY");
  expect(microwave.repairSteps).toEqual([]);
  expect(microwave.likelyCauses[0]).toMatchObject({ howToConfirm: "", diyFixable: false });
  const washer = await diagnoseAndPlanRepair({ deviceName: "Washer", symptom: "will not drain" });
  expect(washer.safetyLevel).toBe("SAFE_DIY");
  expect(washer.repairSteps.length).toBe(1);
  expect(gateRepair({ ...diagnosis, safetyLevel: "PRO_TECHNICIAN_ONLY" } as any, {}, { basis: "photo", sources: [] }).repairSteps).toEqual([]);
});

it("recognises lethal hazards without blocking ordinary jobs", () => {
  for (const fault of ["phone battery is swollen", "AC refrigerant leak", "smell of gas near cooker", "microwave capacitor", "main breaker box is burning hot"]) {
    expect(hazardLevel("SAFE_DIY", fault), fault).toBe("PRO_TECHNICIAN_ONLY");
  }
  for (const job of ["washing machine E18 will not drain", "router blinking orange", "inverter open circuit voltage warning", "AC filter dirty"]) {
    expect(hazardLevel("SAFE_DIY", job), job).toBe("SAFE_DIY");
  }
  expect(hazardLevel(undefined, "fan is slow")).toBe("CAUTION_POWER_OFF");
});

it("moves on only when the camera check is sure", async () => {
  const sure = { status: "step_complete" as const, warning: null, confidence: 0.9, overlays: [{}] as any };
  expect(stepPassed(sure)).toBe(true);
  for (const doubt of [{ confidence: 0.5 }, { confidence: null }, { warning: "Wrong port" }, { overlays: [] }, { status: "in_progress" as const }]) {
    expect(stepPassed({ ...sure, ...doubt })).toBe(false);
  }
  gemini(says({ status: "step_complete", spokenGuidance: "ok", confidence: 0.4, autoAdvance: true, overlays: [{ label: "WAN", kind: "target", box2d: [10, 10, 50, 50] }, { box2d: [9, 9, 1, 1] }] }));
  const frame = await analyzeLiveFrame({ imageBase64: "x", mimeType: "image/jpeg", deviceName: "Router", step: step(1) });
  expect(frame.autoAdvance).toBe(false);
  expect(frame.overlays.length).toBe(1);
});

it("says where its facts came from", async () => {
  const web = { groundingChunks: [{ web: { uri: "https://maker.example/manual", title: "Maker" } }, { web: { uri: "javascript:alert(1)" } }] };
  const asked = gemini(says("Use the WAN port", web), says(guide));
  const found = await parseManualOrDevice({ promptText: "Router X" });
  expect(found.evidence).toMatchObject({ basis: "web", sources: [{ title: "Maker", url: "https://maker.example/manual" }] });
  expect(asked[0]).toContain("googleSearch");
  expect(asked[1]).toContain("Use the WAN port");
  gemini(says("I think it has a port"), says(guide));
  expect((await parseManualOrDevice({ promptText: "Router X" })).evidence.basis).toBe("model_memory");
  gemini(says(guide));
  expect((await parseManualOrDevice({ fileBase64: "x", fileMimeType: "application/pdf" })).evidence.basis).toBe("manual");
  gemini(says({ hello: 1 }));
  await expect(parseManualOrDevice({ fileBase64: "x", fileMimeType: "application/pdf" })).rejects.toThrow("incomplete");
});

it("compares devices without any prices", async () => {
  const asked = gemini(says("specs"), says({ ...comparison, devices: comparison.devices.map((d) => ({ ...d, estimatedPriceRange: "$500" })) }));
  const report = await compareDevices({ promptText: "One vs Two" });
  expect(JSON.stringify(report)).not.toMatch(/price|\$|cost/i);
  expect(report.winnerName).toBe("Two");
  expect(report.specMatrix.length).toBe(1);
  expect(asked.join()).toContain("Never mention prices");
});

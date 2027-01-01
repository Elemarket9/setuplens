import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Loader2,
  Radio,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Volume2,
  Wrench,
} from "lucide-react";
import type { RepairDiagnosisReport, SetupBlueprint } from "../shared/types";
import { apiUrl, safeReadJson } from "./api";
import { EvidenceNote } from "./EvidenceNote";
import { REPAIR_PRESETS } from "./presets";

interface RepairStudioProps {
  language: string;
  onLaunchLiveRepair: (blueprint: SetupBlueprint) => void;
  onCompareReplacements: (replacementQuery: string) => void;
  onSpeakText: (text: string) => void;
}

export function RepairStudio({
  language,
  onLaunchLiveRepair,
  onCompareReplacements,
  onSpeakText,
}: RepairStudioProps) {
  const [deviceName, setDeviceName] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [symptom, setSymptom] = useState("");
  const [faultFile, setFaultFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<RepairDiagnosisReport | null>(null);

  async function runDiagnosis(
    e?: FormEvent,
    override?: { deviceName: string; errorCode: string; symptom: string },
  ) {
    e?.preventDefault();
    const dev = (override?.deviceName ?? deviceName).trim();
    const code = (override?.errorCode ?? errorCode).trim();
    const symp = (override?.symptom ?? symptom).trim();

    if (!dev && !code && !symp && !faultFile) {
      setError("Snap a photo of the fault/error code or describe what is wrong.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const form = new FormData();
      if (dev) form.append("deviceName", dev);
      if (code) form.append("errorCode", code);
      if (symp) form.append("symptom", symp);
      form.append("language", language);
      if (faultFile && !override) form.append("file", faultFile);

      const res = await fetch(apiUrl("/api/repair/diagnose"), { method: "POST", body: form });
      const data = await safeReadJson<RepairDiagnosisReport>(res, "Diagnosis failed.");
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not diagnose fault.");
    } finally {
      setLoading(false);
    }
  }

  function buildBlueprintFromReport(rep: RepairDiagnosisReport): SetupBlueprint {
    return {
      deviceName: `Repair: ${rep.deviceName}`,
      brand: rep.brand,
      model: rep.model,
      category: `${rep.category} Repair`,
      summary: `${rep.errorCodeMeaning} — ${rep.safetyHeadline}`,
      difficulty:
        rep.safetyLevel === "SAFE_DIY"
          ? "Easy"
          : rep.safetyLevel === "CAUTION_POWER_OFF"
            ? "Moderate"
            : "Technical",
      estimatedMinutes: rep.estimatedMinutes,
      requiredTools: rep.requiredTools,
      safetyWarnings: [rep.safetyHeadline, ...rep.safetyWarnings],
      steps: rep.repairSteps,
      safetyLevel: rep.safetyLevel,
      evidence: rep.evidence,
    };
  }

  if (report) {
    // The server sends no steps for dangerous work, so there is nothing here to start.
    const canRepair = report.safetyLevel !== "PRO_TECHNICIAN_ONLY" && report.repairSteps.length > 0;
    const safetyTone =
      report.safetyLevel === "PRO_TECHNICIAN_ONLY"
        ? "pro"
        : report.safetyLevel === "CAUTION_POWER_OFF"
          ? "caution"
          : "safe";

    return (
      <main className="compare-results">
        <div className="compare-topbar">
          <div>
            <span className="preset-cat">{report.category} · Field Diagnostics</span>
            <h2 style={{ fontSize: "1.35rem", marginTop: "0.2rem" }}>
              {report.deviceName} ({report.brand} {report.model})
            </h2>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setReport(null);
              setError(null);
            }}
          >
            <Wrench size={14} /> Diagnose Another Fault
          </button>
        </div>

        {/* Safety Gate Banner */}
        <section className={`repair-safety-banner ${safetyTone}`}>
          <div className="repair-safety-head">
            <span className="repair-safety-pill">
              {safetyTone === "pro" ? (
                <>
                  <ShieldAlert size={15} /> TECHNICIAN ONLY — DANGEROUS FAULT
                </>
              ) : safetyTone === "caution" ? (
                <>
                  <AlertTriangle size={15} /> DIY FIXABLE — UNPLUG / ISOLATE POWER FIRST
                </>
              ) : (
                <>
                  <ShieldCheck size={15} /> SAFE DIY FIX (~{report.estimatedMinutes} MIN)
                </>
              )}
            </span>
          </div>
          <h1 style={{ fontSize: "1.5rem", margin: "0.45rem 0 0.35rem" }}>
            {report.errorCodeMeaning}
          </h1>
          <p style={{ margin: 0, fontSize: "0.96rem", opacity: 0.92 }}>
            {report.safetyHeadline}
          </p>
          {report.safetyWarnings.length > 0 && (
            <ul style={{ margin: "0.65rem 0 0", paddingLeft: "1.2rem", fontSize: "0.88rem" }}>
              {report.safetyWarnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          )}

          <div style={{ display: "flex", gap: "0.65rem", flexWrap: "wrap", marginTop: "1rem" }}>
            {canRepair ? (
              <button
                type="button"
                className="btn btn-amber"
                onClick={() => onLaunchLiveRepair(buildBlueprintFromReport(report))}
              >
                <Radio size={15} /> Start Live AR + Voice Guided Repair ({report.repairSteps.length} Steps)
                <ArrowRight size={15} />
              </button>
            ) : (
              <strong style={{ alignSelf: "center" }}>
                Do not open or repair this yourself. Switch it off if that is safe, keep people away, and call a
                qualified technician. Show them this page.
              </strong>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onSpeakText(report.spokenDiagnosis)}
            >
              <Volume2 size={15} /> Read Diagnosis Aloud ({language})
            </button>
          </div>
        </section>

        <EvidenceNote evidence={report.evidence} />

        {/* Ranked Likely Causes */}
        <section className="panel">
          <h3 style={{ fontSize: "1.02rem", marginBottom: "0.75rem" }}>
            Ranked Likely Causes &amp; How to Confirm
          </h3>
          <div className="cause-list">
            {report.likelyCauses.map((c, idx) => (
              <div key={`${c.cause}-${idx}`} className="cause-card">
                <div className="cause-top">
                  <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                    <strong>{c.cause}</strong>
                    <span className={`chip ${c.diyFixable ? "diy-chip" : "pro-chip"}`}>
                      {c.diyFixable ? "DIY Fixable" : "Technician Part"}
                    </span>
                  </div>
                  <span className="mono" style={{ fontWeight: 700, color: "var(--amber-ink)" }}>
                    {c.likelihoodPercent}% likely
                  </span>
                </div>
                <div className="score-track" style={{ margin: "0.4rem 0 0.5rem" }}>
                  <div
                    className="score-fill"
                    style={{
                      width: `${Math.max(8, Math.min(100, c.likelihoodPercent))}%`,
                      background: idx === 0 ? "var(--amber)" : "var(--ink-muted)",
                    }}
                  />
                </div>
                {c.howToConfirm && (
                  <div style={{ fontSize: "0.86rem", color: "var(--ink-muted)" }}>
                    <strong>Quick test:</strong> {c.howToConfirm}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Parts & Tools + Repair vs Replace */}
        <div className="compare-bottom-grid">
          <section className="panel">
            <h3 style={{ fontSize: "1rem", marginBottom: "0.5rem" }}>
              Parts &amp; Tools Needed
            </h3>
            {report.requiredTools.length > 0 && (
              <div className="tool-chips" style={{ marginBottom: "0.8rem" }}>
                {report.requiredTools.map((t) => (
                  <span key={t} className="chip">
                    <Wrench size={11} style={{ marginRight: 4, verticalAlign: -1 }} />
                    {t}
                  </span>
                ))}
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
              {report.partsNeeded.map((part) => (
                <div key={part.name} className="part-row">
                  <div>
                    <strong style={{ fontSize: "0.9rem" }}>{part.name}</strong>
                    <div style={{ fontSize: "0.8rem", color: "var(--ink-muted)" }}>
                      Ask shop for: {part.specOrPartHint}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="panel" style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
              <h3 style={{ fontSize: "1rem" }}>Repair vs. Replace Verdict</h3>
              <span
                className={`chip ${
                  report.repairVsReplace.recommendation === "REPAIR"
                    ? "diy-chip"
                    : "pro-chip"
                }`}
              >
                {report.repairVsReplace.recommendation === "REPAIR"
                  ? "✓ Worth Repairing"
                  : report.repairVsReplace.recommendation === "CONSIDER_REPLACE"
                    ? "⚖ Compare Before Fixing"
                    : "✕ Replace Recommended"}
              </span>
            </div>
            <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--ink-muted)" }}>
              {report.repairVsReplace.reasoning}
            </p>
            <div style={{ marginTop: "auto", display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onCompareReplacements(report.repairVsReplace.replacementQuery)}
              >
                <Scale size={14} /> Compare Replacements Instead
              </button>
              {canRepair && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => onLaunchLiveRepair(buildBlueprintFromReport(report))}
                >
                  <CheckCircle2 size={14} /> Open Repair Steps
                </button>
              )}
            </div>
          </section>
        </div>
      </main>
    );
  }

  return (
    <>
      <form className="intake-card" onSubmit={(e) => void runDiagnosis(e)}>
        <label className={`upload-zone ${faultFile ? "has-file" : ""}`}>
          <input
            type="file"
            accept="image/*,.pdf"
            capture="environment"
            hidden
            onChange={(e) => setFaultFile(e.target.files?.[0] ?? null)}
          />
          <Camera size={28} color={faultFile ? "#059669" : "#d97706"} />
          <strong>
            {faultFile
              ? `Attached: ${faultFile.name}`
              : "Snap a photo of the error code, blinking LED, leak, or broken part"}
          </strong>
          <span style={{ fontSize: "0.84rem", color: "var(--ink-muted)" }}>
            Gemini decodes display faults, checks high-voltage safety, and builds a live AR repair guide.
          </span>
        </label>

        <div className="compare-inputs-row">
          <div>
            <label className="field-label" htmlFor="repair-device-input">
              Device / Appliance Model
            </label>
            <input
              id="repair-device-input"
              className="text-input"
              placeholder="e.g. LG Front-Load Washer, Growatt 5kW Inverter, Midea 1.5HP AC..."
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="repair-code-input">
              Error Code / LED Blink (optional)
            </label>
            <input
              id="repair-code-input"
              className="text-input"
              placeholder="e.g. OE, E1, Fault 09, 3 red blinks"
              value={errorCode}
              onChange={(e) => setErrorCode(e.target.value)}
            />
          </div>
        </div>

        <label className="field-label" htmlFor="repair-symptom-input">
          What is happening?
        </label>
        <input
          id="repair-symptom-input"
          className="text-input"
          placeholder="e.g. Won't drain water and makes a humming sound, or AC blows warm air..."
          value={symptom}
          onChange={(e) => setSymptom(e.target.value)}
        />

        {error && (
          <div className="notice error" role="alert">
            {error}
          </div>
        )}

        <div className="intake-actions">
          <span style={{ fontSize: "0.84rem", color: "var(--ink-muted)" }}>
            Includes safety gate, ranked causes, spare-parts list &amp; Live AR guided repair in{" "}
            <strong>{language}</strong>
          </span>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            {loading ? (
              <>
                <Loader2 size={16} className="spin" /> Diagnosing Fault…
              </>
            ) : (
              <>
                <Sparkles size={16} /> Diagnose &amp; Build Repair Plan
              </>
            )}
          </button>
        </div>
      </form>

      <section className="presets-section">
        <div className="presets-title">Try an instant field-repair diagnosis</div>
        <div className="preset-grid">
          {REPAIR_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="preset-btn"
              disabled={loading}
              onClick={() => {
                setDeviceName(preset.deviceName);
                setErrorCode(preset.errorCode);
                setSymptom(preset.symptom);
                void runDiagnosis(undefined, {
                  deviceName: preset.deviceName,
                  errorCode: preset.errorCode,
                  symptom: preset.symptom,
                });
              }}
            >
              <span className="preset-cat">{preset.category}</span>
              <span className="preset-name">{preset.title}</span>
              <span className="preset-desc">{preset.description}</span>
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

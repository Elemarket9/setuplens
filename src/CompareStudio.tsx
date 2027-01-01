import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  FileText,
  Loader2,
  Scale,
  ShieldCheck,
  Sparkles,
  Trophy,
  Volume2,
  Wrench,
  X,
} from "lucide-react";
import type { ComparisonReport } from "../shared/types";
import { apiUrl } from "./api";
import { COMPARE_PRESETS } from "./presets";

interface CompareStudioProps {
  language: string;
  initialPrompt?: string;
  onStartSetupForDevice: (devicePrompt: string) => void;
  onSpeakText: (text: string) => void;
}

export function CompareStudio({
  language,
  initialPrompt = "",
  onStartSetupForDevice,
  onSpeakText,
}: CompareStudioProps) {
  const [promptText, setPromptText] = useState(initialPrompt);
  const [userNeeds, setUserNeeds] = useState("");
  const [budget, setBudget] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ComparisonReport | null>(null);
  const [checkedShopItems, setCheckedShopItems] = useState<Record<number, boolean>>({});

  // Follow-up buyer Q&A
  const [followUp, setFollowUp] = useState("");
  const [asking, setAsking] = useState(false);
  const [qaHistory, setQaHistory] = useState<Array<{ q: string; a: string }>>([]);

  async function runComparison(
    e?: FormEvent,
    override?: { promptText: string; userNeeds: string },
  ) {
    e?.preventDefault();
    const devicesText = (override?.promptText ?? promptText).trim();
    const needsText = (override?.userNeeds ?? userNeeds).trim();
    if (!devicesText && files.length === 0) {
      setError("Enter 2+ devices to compare or attach photos of the products / spec labels.");
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const form = new FormData();
      if (devicesText) form.append("promptText", devicesText);
      if (needsText) form.append("userNeeds", needsText);
      if (budget.trim()) form.append("budget", budget.trim());
      form.append("language", language);
      if (!override) {
        for (const f of files.slice(0, 4)) {
          form.append("files", f);
        }
      }

      const res = await fetch(apiUrl("/api/compare"), { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Comparison failed.");
      setReport(data as ComparisonReport);
      setCheckedShopItems({});
      setQaHistory([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not compare devices.");
    } finally {
      setLoading(false);
    }
  }

  async function handleAskFollowUp(e: FormEvent) {
    e.preventDefault();
    if (!report || !followUp.trim() || asking) return;
    const q = followUp.trim();
    setAsking(true);
    setError(null);
    try {
      const res = await fetch(apiUrl("/api/compare/ask"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ report, question: q, language }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not answer question.");
      setQaHistory((prev) => [...prev, { q, a: data.answer as string }]);
      setFollowUp("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not answer follow-up.");
    } finally {
      setAsking(false);
    }
  }

  if (report) {
    const winner = report.devices[report.winnerIndex] ?? report.devices[0];
    return (
      <main className="compare-results">
        <div className="compare-topbar">
          <div>
            <span className="preset-cat">{report.category}</span>
            <h2 style={{ fontSize: "1.35rem", marginTop: "0.2rem" }}>
              Side-by-Side Buying Comparison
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
            <Scale size={14} /> New Comparison
          </button>
        </div>

        {/* Winner Hero Banner */}
        <section className="winner-banner">
          <div className="winner-badge">
            <Trophy size={15} /> BEST PICK FOR YOUR NEEDS
          </div>
          <div className="winner-grid">
            <div>
              <h1 style={{ fontSize: "1.75rem", margin: "0.35rem 0 0.45rem" }}>
                {report.winnerName}
              </h1>
              <p style={{ margin: 0, fontSize: "1rem", color: "#e4e4e7" }}>
                {report.headlineVerdict}
              </p>
              {report.runnerUpNote && (
                <p style={{ margin: "0.55rem 0 0", fontSize: "0.88rem", color: "#a1a1aa" }}>
                  {report.runnerUpNote}
                </p>
              )}
            </div>
            <div className="winner-actions">
              {winner && (
                <div className="winner-score-ring">
                  <span className="mono">{winner.scores.overall}</span>
                  <small>/100</small>
                </div>
              )}
              <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                <button
                  type="button"
                  className="btn btn-amber"
                  onClick={() =>
                    onStartSetupForDevice(
                      `${report.winnerName} (${report.category}) full unboxing, safety checks, first-time setup and configuration guide`,
                    )
                  }
                >
                  <Wrench size={15} /> Bought This → Start Live Setup
                  <ArrowRight size={15} />
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onSpeakText(report.spokenSummary)}
                >
                  <Volume2 size={15} /> Read Verdict Aloud ({language})
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Device Comparison Cards */}
        <section className="compare-card-grid">
          {report.devices.map((dev, idx) => {
            const isWinner = idx === report.winnerIndex;
            const scoreRows: Array<[string, number]> = [
              ["Overall", dev.scores.overall],
              ["Value for Money", dev.scores.value],
              ["Reliability", dev.scores.reliability],
              ["Energy Efficiency", dev.scores.efficiency],
              ["Repairability & Parts", dev.scores.repairability ?? 75],
              ["Ease of Setup", dev.scores.setupEase],
            ];
            return (
              <article
                key={`${dev.name}-${idx}`}
                className={`compare-device-card ${isWinner ? "is-winner" : ""}`}
              >
                <div className="compare-device-head">
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                      <span className="preset-cat">{dev.brand}</span>
                      {isWinner && <span className="chip winner-chip">★ Best Pick</span>}
                      <span className="chip">Setup: {dev.setupDifficulty}</span>
                    </div>
                    <h3 style={{ fontSize: "1.1rem", marginTop: "0.3rem" }}>{dev.name}</h3>
                    <div className="mono" style={{ fontSize: "0.82rem", color: "var(--amber-ink)", fontWeight: 700, marginTop: "0.15rem" }}>
                      {dev.estimatedPriceRange}
                    </div>
                  </div>
                  <div className="device-score-pill mono">{dev.scores.overall}</div>
                </div>

                <div className="best-for-line">
                  <strong>Best for:</strong> {dev.bestFor}
                </div>
                <div style={{ fontSize: "0.82rem", color: "var(--ink-muted)", marginBottom: "0.25rem" }}>
                  <strong>Power / Grid:</strong> {dev.powerCompatibility}
                </div>
                {dev.threeYearCostNote && (
                  <div style={{ fontSize: "0.82rem", color: "var(--ink-muted)", marginBottom: "0.75rem" }}>
                    <strong>3-Year Running Cost:</strong> {dev.threeYearCostNote}
                  </div>
                )}

                {/* Score bars */}
                <div className="score-list">
                  {scoreRows.map(([label, val]) => (
                    <div key={label} className="score-row">
                      <div className="score-row-top">
                        <span>{label}</span>
                        <span className="mono">{val}</span>
                      </div>
                      <div className="score-track">
                        <div
                          className="score-fill"
                          style={{
                            width: `${Math.max(4, Math.min(100, val))}%`,
                            background:
                              val >= 82
                                ? "var(--emerald)"
                                : val >= 65
                                  ? "var(--amber)"
                                  : "var(--crimson)",
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {/* Pros / Cons / Gotchas */}
                <div className="compare-lists">
                  <div>
                    <strong style={{ color: "var(--emerald-ink)", fontSize: "0.8rem" }}>
                      PROS
                    </strong>
                    <ul>
                      {dev.pros.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <strong style={{ color: "var(--ink-muted)", fontSize: "0.8rem" }}>
                      CONS
                    </strong>
                    <ul>
                      {dev.cons.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </div>
                  {dev.hiddenGotchas.length > 0 && (
                    <div className="gotcha-box">
                      <strong>
                        <AlertTriangle size={13} style={{ marginRight: 4, verticalAlign: -2 }} />
                        Hidden Gotchas
                      </strong>
                      <ul>
                        {dev.hiddenGotchas.map((g) => (
                          <li key={g}>{g}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className={`btn btn-sm ${isWinner ? "btn-primary" : "btn-secondary"}`}
                  style={{ width: "100%", marginTop: "auto" }}
                  onClick={() =>
                    onStartSetupForDevice(
                      `${dev.name} (${dev.brand}, ${report.category}) unboxing, safety checks, first-time installation and configuration guide`,
                    )
                  }
                >
                  <Wrench size={14} /> Choose &amp; Set Up This One
                </button>
              </article>
            );
          })}
        </section>

        {/* Side-by-Side Spec Matrix */}
        {report.specMatrix.length > 0 && (
          <section className="panel">
            <h3 style={{ fontSize: "1.02rem", marginBottom: "0.75rem" }}>
              Head-to-Head Spec Matrix
            </h3>
            <div className="spec-table-wrap">
              <table className="spec-table">
                <thead>
                  <tr>
                    <th>Feature</th>
                    {report.devices.map((d, i) => (
                      <th key={`${d.name}-h-${i}`}>
                        {d.name} {i === report.winnerIndex ? "★" : ""}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.specMatrix.map((row) => (
                    <tr key={row.feature}>
                      <td className="spec-feature">{row.feature}</td>
                      {report.devices.map((_, colIdx) => {
                        const isCellWinner = row.winnerIndex === colIdx;
                        return (
                          <td
                            key={`${row.feature}-${colIdx}`}
                            className={isCellWinner ? "spec-win" : ""}
                          >
                            {isCellWinner && (
                              <CheckCircle2
                                size={13}
                                style={{ marginRight: 5, verticalAlign: -2, color: "var(--emerald)" }}
                              />
                            )}
                            {row.values[colIdx] ?? "—"}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* In-Shop Inspection Checklist + Follow-Up Buyer Q&A */}
        <div className="compare-bottom-grid">
          <section className="panel">
            <h3 style={{ fontSize: "1rem", display: "flex", alignItems: "center", gap: "0.45rem" }}>
              <ShieldCheck size={17} color="#059669" /> In-Shop Inspection Checklist
            </h3>
            <p style={{ margin: "0.3rem 0 0.75rem", fontSize: "0.84rem", color: "var(--ink-muted)" }}>
              Verify these on the box or unit before paying to avoid counterfeits or missing parts.
            </p>
            <ul className="shop-check-list">
              {report.inShopChecks.map((item, idx) => {
                const checked = Boolean(checkedShopItems[idx]);
                return (
                  <li
                    key={item}
                    className={checked ? "checked" : ""}
                    onClick={() =>
                      setCheckedShopItems((prev) => ({ ...prev, [idx]: !prev[idx] }))
                    }
                  >
                    <span className="shop-check-box">
                      {checked && <Check size={12} />}
                    </span>
                    <span>{item}</span>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="panel">
            <h3 style={{ fontSize: "1rem", marginBottom: "0.35rem" }}>
              Ask Your Buying Advisor
            </h3>
            <p style={{ margin: "0 0 0.75rem", fontSize: "0.84rem", color: "var(--ink-muted)" }}>
              Ask anything about power bills, spare parts, warranties, or generator compatibility.
            </p>

            {qaHistory.length > 0 && (
              <div className="qa-thread">
                {qaHistory.map((item, i) => (
                  <div key={i} className="qa-item">
                    <div className="qa-q">You: {item.q}</div>
                    <div className="qa-a">
                      {item.a}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ marginTop: "0.4rem" }}
                        onClick={() => onSpeakText(item.a)}
                      >
                        <Volume2 size={13} /> Speak
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <form className="ask-row" style={{ margin: 0 }} onSubmit={(e) => void handleAskFollowUp(e)}>
              <input
                className="text-input"
                placeholder='e.g. "Which one is cheaper to repair locally?"'
                value={followUp}
                onChange={(e) => setFollowUp(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={asking || !followUp.trim()}
              >
                {asking ? <Loader2 size={14} className="spin" /> : "Ask"}
              </button>
            </form>
            {error && (
              <div className="notice error" style={{ marginTop: "0.65rem" }} role="alert">
                {error}
              </div>
            )}
          </section>
        </div>
      </main>
    );
  }

  return (
    <>
      <form className="intake-card" onSubmit={(e) => void runComparison(e)}>
        <label className={`upload-zone ${files.length > 0 ? "has-file" : ""}`}>
          <input
            type="file"
            accept=".pdf,image/*"
            multiple
            hidden
            onChange={(e) => {
              const list = Array.from(e.target.files ?? []).slice(0, 4);
              if (list.length > 0) setFiles((prev) => [...prev, ...list].slice(0, 4));
            }}
          />
          <FileText size={28} color={files.length > 0 ? "#059669" : "#d97706"} />
          <strong>
            {files.length > 0
              ? `${files.length} product photo(s) / spec sheet(s) attached`
              : "Snap or upload up to 4 product photos, price tags, or spec sheets"}
          </strong>
          <span style={{ fontSize: "0.84rem", color: "var(--ink-muted)" }}>
            Standing in an electronics shop? Snap the boxes side-by-side and let Gemini pick the winner.
          </span>
        </label>

        {files.length > 0 && (
          <div className="tool-chips" style={{ marginTop: "0.75rem" }}>
            {files.map((f, idx) => (
              <span key={`${f.name}-${idx}`} className="chip" style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                {f.name}
                <button
                  type="button"
                  aria-label={`Remove ${f.name}`}
                  style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, display: "inline-flex" }}
                  onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}

        <label className="field-label" htmlFor="compare-devices-input">
          Devices to compare (type 2–4 models, or 1 model to compare against its top rivals)
        </label>
        <input
          id="compare-devices-input"
          className="text-input"
          placeholder="e.g. LG Dual Inverter 1.5HP AC vs Midea Xtreme vs Hisense, or Growatt 5kW vs Deye 5kW"
          value={promptText}
          onChange={(e) => setPromptText(e.target.value)}
        />

        <div className="compare-inputs-row">
          <div>
            <label className="field-label" htmlFor="compare-needs-input">
              Your real-world needs &amp; environment (optional)
            </label>
            <input
              id="compare-needs-input"
              className="text-input"
              placeholder="e.g. 230V/50Hz, frequent outages, low electricity bill, family of 4"
              value={userNeeds}
              onChange={(e) => setUserNeeds(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="compare-budget-input">
              Budget (optional)
            </label>
            <input
              id="compare-budget-input"
              className="text-input"
              placeholder="e.g. GHS 6,000 or $500"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
            />
          </div>
        </div>

        {error && (
          <div className="notice error" role="alert">
            {error}
          </div>
        )}

        <div className="intake-actions">
          <span style={{ fontSize: "0.84rem", color: "var(--ink-muted)" }}>
            Scores Value, Reliability, Efficiency, Setup Ease &amp; Hidden Gotchas in{" "}
            <strong>{language}</strong>
          </span>
          <button type="submit" className="btn btn-amber" disabled={loading}>
            {loading ? (
              <>
                <Loader2 size={16} className="spin" /> Analyzing &amp; Scoring…
              </>
            ) : (
              <>
                <Sparkles size={16} /> Compare &amp; Pick Winner
              </>
            )}
          </button>
        </div>
      </form>

      <section className="presets-section">
        <div className="presets-title">Try an instant buying comparison</div>
        <div className="preset-grid">
          {COMPARE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="preset-btn"
              disabled={loading}
              onClick={() => {
                setPromptText(preset.promptText);
                setUserNeeds(preset.defaultNeeds);
                void runComparison(undefined, {
                  promptText: preset.promptText,
                  userNeeds: preset.defaultNeeds,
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

import type { Evidence } from "../shared/types";

const BASIS: Record<Evidence["basis"], string> = {
  manual: "Based on the manual you uploaded.",
  photo: "Based on your photo and AI knowledge. Check important details against the device's own manual.",
  web: "Checked against these published sources:",
  model_memory: "From AI memory, not checked against a source. Confirm with the device's own manual.",
};

export function EvidenceNote({ evidence }: { evidence: Evidence }) {
  return (
    <section className={`evidence-note ${evidence.basis === "model_memory" ? "unchecked" : ""}`}>
      <span>{BASIS[evidence.basis]}</span>
      {evidence.sources.length > 0 && (
        <ul>
          {evidence.sources.map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a>
            </li>
          ))}
        </ul>
      )}
      {evidence.searchSuggestionsHtml && (
        <iframe
          title="Google Search suggestions"
          sandbox="allow-popups allow-popups-to-escape-sandbox"
          srcDoc={evidence.searchSuggestionsHtml}
        />
      )}
    </section>
  );
}

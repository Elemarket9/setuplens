import type { Evidence } from "../shared/types";

const BASIS: Record<Evidence["basis"], string> = {
  manual: "Made by AI from the manual you uploaded.",
  photo: "Made by AI from your photo.",
  ai: "Made by AI.",
};

export function EvidenceNote({ evidence }: { evidence: Evidence }) {
  return <p className="evidence-note">{BASIS[evidence.basis]} Check important details with the device's own manual.</p>;
}

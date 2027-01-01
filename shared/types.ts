export type SafetyLevel = "SAFE_DIY" | "CAUTION_POWER_OFF" | "PRO_TECHNICIAN_ONLY";

export interface WebSource {
  title: string;
  url: string;
}

/** Where the facts came from, so the screen never presents the model's memory as checked. */
export interface Evidence {
  basis: "manual" | "photo" | "web" | "model_memory";
  sources: WebSource[];
  /** Google's search suggestions, which must be shown with search-grounded answers. */
  searchSuggestionsHtml?: string;
}

export interface SetupStep {
  stepNumber: number;
  title: string;
  instruction: string;
  targetPart: string;
  visualCheck: string;
  caution?: string | null;
  estimatedSeconds: number;
}

export interface SetupBlueprint {
  deviceName: string;
  brand: string;
  model: string;
  category: string;
  summary: string;
  difficulty: "Easy" | "Moderate" | "Technical";
  estimatedMinutes: number;
  requiredTools: string[];
  safetyWarnings: string[];
  steps: SetupStep[];
  safetyLevel: SafetyLevel;
  evidence: Evidence;
}

export interface ArOverlayBox {
  label: string;
  /** Normalized [ymin, xmin, ymax, xmax] in 0..1000 coordinates */
  box2d: [number, number, number, number];
  kind: "target" | "warning" | "verified";
  hint?: string;
}

export interface FrameAnalysisResult {
  status: "in_progress" | "step_complete" | "warning";
  spokenGuidance: string;
  warning: string | null;
  /** The model's own estimate; null when none was given, as in live sessions. */
  confidence: number | null;
  autoAdvance: boolean;
  overlays: ArOverlayBox[];
}

export interface GeneratedStepVisual {
  stepNumber: number;
  imageDataUrl: string;
  caption: string;
}

export interface DeviceScoreBreakdown {
  overall: number;
  reliability: number;
  efficiency: number;
  setupEase: number;
  repairability: number;
}

export interface ComparedDevice {
  name: string;
  brand: string;
  bestFor: string;
  scores: DeviceScoreBreakdown;
  pros: string[];
  cons: string[];
  hiddenGotchas: string[];
  setupDifficulty: "Easy" | "Moderate" | "Technical";
  powerCompatibility: string;
}

export interface ComparisonSpecRow {
  feature: string;
  values: string[];
  winnerIndex: number | null;
}

export interface ComparisonReport {
  category: string;
  winnerName: string;
  winnerIndex: number;
  headlineVerdict: string;
  spokenSummary: string;
  runnerUpNote: string;
  devices: ComparedDevice[];
  specMatrix: ComparisonSpecRow[];
  inShopChecks: string[];
  evidence: Evidence;
}

export interface RepairCause {
  cause: string;
  likelihoodPercent: number;
  howToConfirm: string;
  diyFixable: boolean;
}

export interface RepairPart {
  name: string;
  specOrPartHint: string;
}

export interface RepairDiagnosisReport {
  deviceName: string;
  brand: string;
  model: string;
  category: string;
  errorCodeMeaning: string;
  safetyLevel: SafetyLevel;
  safetyHeadline: string;
  safetyWarnings: string[];
  spokenDiagnosis: string;
  likelyCauses: RepairCause[];
  requiredTools: string[];
  partsNeeded: RepairPart[];
  repairVsReplace: {
    recommendation: "REPAIR" | "CONSIDER_REPLACE" | "REPLACE";
    reasoning: string;
    replacementQuery: string;
  };
  estimatedMinutes: number;
  /** Empty when only a technician may do the work. */
  repairSteps: SetupStep[];
  evidence: Evidence;
}

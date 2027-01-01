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
  confidence: number;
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
  value: number;
  reliability: number;
  efficiency: number;
  setupEase: number;
}

export interface ComparedDevice {
  name: string;
  brand: string;
  estimatedPriceRange: string;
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
}

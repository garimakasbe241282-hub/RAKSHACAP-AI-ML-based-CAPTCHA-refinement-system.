import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RiskThresholds } from '../database/database.ts';
import type { ExtractedFeatures } from './featureExtraction.ts';

function getWritableMlDir(preferredDir: string): string {
  try {
    if (!fs.existsSync(preferredDir)) {
      fs.mkdirSync(preferredDir, { recursive: true });
    }
    fs.accessSync(preferredDir, fs.constants.W_OK | fs.constants.X_OK);
    return preferredDir;
  } catch {
    const tmpMlDir = path.join(os.tmpdir(), 'raksha-cap-ml');
    if (!fs.existsSync(tmpMlDir)) {
      fs.mkdirSync(tmpMlDir, { recursive: true });
    }
    return tmpMlDir;
  }
}

const BUNDLED_ML_DIR = path.resolve(process.cwd(), 'ml');
const WRITABLE_ML_DIR = getWritableMlDir(BUNDLED_ML_DIR);
const DATASET_PATH = fs.existsSync(path.join(BUNDLED_ML_DIR, 'dataset.csv'))
  ? path.join(BUNDLED_ML_DIR, 'dataset.csv')
  : path.join(WRITABLE_ML_DIR, 'dataset.csv');
const MODEL_PATH = fs.existsSync(path.join(BUNDLED_ML_DIR, 'model.json'))
  ? path.join(BUNDLED_ML_DIR, 'model.json')
  : path.join(WRITABLE_ML_DIR, 'model.json');
const MODEL_WRITE_PATH = path.join(WRITABLE_ML_DIR, 'model.json');

export const FEATURE_NAMES = [
  'avgMouseSpeed',
  'mouseSpeedStd',
  'pathLinearity',
  'clickFrequency',
  'avgInterClickMs',
  'avgInterKeyMs',
  'keyTimingStd',
  'sessionDurationMs',
  'interactionFrequency',
] as const;

type FeatureVector = number[];

interface SampleRow {
  features: FeatureVector;
  label: 0 | 1; // 0 = Human, 1 = Bot
}

interface TreeNode {
  leaf: boolean;
  probBot?: number;
  featureIndex?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
}

export interface TrainedRandomForestModel {
  modelMode: 'demonstration_rf';
  datasetNote: string;
  trainedAt: string;
  treeCount: number;
  maxDepth: number;
  sampleCount: number;
  holdoutAccuracy: number | null;
  trees: TreeNode[];
}

export interface RiskPredictionResult {
  riskScore: number;
  riskCategory: 'Low' | 'Medium' | 'High';
  predictedClass: 'Human' | 'Bot';
  treeVotesBot: number;
  treeCount: number;
  modelMode: 'demonstration_rf';
}

// Deterministic PRNG (Mulberry32) for reproducible demonstration dataset & training
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function ensureDemonstrationDataset(): void {
  if (fs.existsSync(DATASET_PATH)) return;
  if (!fs.existsSync(WRITABLE_ML_DIR)) {
    fs.mkdirSync(WRITABLE_ML_DIR, { recursive: true });
  }

  const rng = createRng(20261125);
  const lines: string[] = [
    [...FEATURE_NAMES, 'label'].join(','),
  ];

  // 160 synthetic human-like behavioural samples
  for (let i = 0; i < 160; i++) {
    const avgMouseSpeed = randRange(rng, 140, 760);
    const mouseSpeedStd = randRange(rng, 95, 480);
    const pathLinearity = randRange(rng, 0.32, 0.86);
    const clickFrequency = randRange(rng, 0.12, 1.45);
    const avgInterClickMs = randRange(rng, 420, 4200);
    const avgInterKeyMs = randRange(rng, 95, 340);
    const keyTimingStd = randRange(rng, 28, 125);
    const sessionDurationMs = randRange(rng, 2600, 22000);
    const interactionFrequency = randRange(rng, 2.2, 26.0);

    lines.push(
      [
        avgMouseSpeed.toFixed(2),
        mouseSpeedStd.toFixed(2),
        pathLinearity.toFixed(4),
        clickFrequency.toFixed(3),
        avgInterClickMs.toFixed(2),
        avgInterKeyMs.toFixed(2),
        keyTimingStd.toFixed(2),
        sessionDurationMs.toFixed(2),
        interactionFrequency.toFixed(3),
        '0',
      ].join(',')
    );
  }

  // 160 synthetic bot-like behavioural samples (scripted linear sweeps, burst clicks, headless instant fills)
  for (let i = 0; i < 160; i++) {
    const botVariant = i % 3;
    let row: number[];
    if (botVariant === 0) {
      // Headless / instant script
      row = [
        randRange(rng, 0, 25),
        randRange(rng, 0, 8),
        randRange(rng, 0.96, 1.0),
        randRange(rng, 2.8, 12.0),
        randRange(rng, 15, 95),
        randRange(rng, 5, 35),
        randRange(rng, 0, 6),
        randRange(rng, 180, 950),
        randRange(rng, 0.1, 1.6),
      ];
    } else if (botVariant === 1) {
      // Linear teleport / macro mouse
      row = [
        randRange(rng, 1800, 6500),
        randRange(rng, 0, 45),
        randRange(rng, 0.95, 1.0),
        randRange(rng, 2.2, 9.5),
        randRange(rng, 30, 180),
        randRange(rng, 12, 55),
        randRange(rng, 0, 9),
        randRange(rng, 350, 1400),
        randRange(rng, 38.0, 120.0),
      ];
    } else {
      // Medium-to-high borderline scripted crawler
      row = [
        randRange(rng, 880, 2100),
        randRange(rng, 5, 60),
        randRange(rng, 0.91, 0.99),
        randRange(rng, 1.8, 5.2),
        randRange(rng, 90, 290),
        randRange(rng, 22, 70),
        randRange(rng, 2, 16),
        randRange(rng, 600, 2100),
        randRange(rng, 29.0, 68.0),
      ];
    }

    lines.push(
      [
        row[0].toFixed(2),
        row[1].toFixed(2),
        row[2].toFixed(4),
        row[3].toFixed(3),
        row[4].toFixed(2),
        row[5].toFixed(2),
        row[6].toFixed(2),
        row[7].toFixed(2),
        row[8].toFixed(3),
        '1',
      ].join(',')
    );
  }

  fs.writeFileSync(DATASET_PATH, lines.join('\n') + '\n', 'utf8');
}

function loadDataset(): SampleRow[] {
  ensureDemonstrationDataset();
  const raw = fs.readFileSync(DATASET_PATH, 'utf8').trim();
  const lines = raw.split(/\r?\n/).slice(1);
  const rows: SampleRow[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const parts = line.split(',').map((v) => Number(v.trim()));
    if (parts.length !== FEATURE_NAMES.length + 1 || parts.some((n) => !Number.isFinite(n))) {
      continue;
    }
    rows.push({
      features: parts.slice(0, FEATURE_NAMES.length),
      label: parts[FEATURE_NAMES.length] === 1 ? 1 : 0,
    });
  }
  return rows;
}

function giniImpurity(rows: SampleRow[]): number {
  if (rows.length === 0) return 0;
  let bots = 0;
  for (const r of rows) if (r.label === 1) bots++;
  const p1 = bots / rows.length;
  const p0 = 1 - p1;
  return 1 - (p0 * p0 + p1 * p1);
}

function buildCartTree(
  rows: SampleRow[],
  depth: number,
  maxDepth: number,
  minSamplesSplit: number,
  featuresPerSplit: number,
  rng: () => number
): TreeNode {
  let bots = 0;
  for (const r of rows) if (r.label === 1) bots++;
  const probBot = rows.length > 0 ? bots / rows.length : 0.5;

  if (depth >= maxDepth || rows.length < minSamplesSplit || bots === 0 || bots === rows.length) {
    return { leaf: true, probBot };
  }

  const featureIndices = Array.from({ length: FEATURE_NAMES.length }, (_, i) => i);
  // Fisher-Yates shuffle for feature bagging
  for (let i = featureIndices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [featureIndices[i], featureIndices[j]] = [featureIndices[j], featureIndices[i]];
  }
  const candidateFeatures = featureIndices.slice(0, featuresPerSplit);

  const parentGini = giniImpurity(rows);
  let bestGain = 0;
  let bestFeature = -1;
  let bestThreshold = 0;
  let bestLeft: SampleRow[] = [];
  let bestRight: SampleRow[] = [];

  for (const fIdx of candidateFeatures) {
    const values = Array.from(new Set(rows.map((r) => r.features[fIdx]))).sort((a, b) => a - b);
    if (values.length < 2) continue;

    // Evaluate up to 16 evenly spaced quantile split thresholds
    const step = Math.max(1, Math.floor(values.length / 16));
    for (let vi = 0; vi < values.length - 1; vi += step) {
      const threshold = (values[vi] + values[vi + 1]) / 2;
      const left: SampleRow[] = [];
      const right: SampleRow[] = [];
      for (const r of rows) {
        if (r.features[fIdx] <= threshold) left.push(r);
        else right.push(r);
      }
      if (left.length === 0 || right.length === 0) continue;

      const weightedGini =
        (left.length / rows.length) * giniImpurity(left) +
        (right.length / rows.length) * giniImpurity(right);
      const gain = parentGini - weightedGini;
      if (gain > bestGain) {
        bestGain = gain;
        bestFeature = fIdx;
        bestThreshold = threshold;
        bestLeft = left;
        bestRight = right;
      }
    }
  }

  if (bestFeature === -1 || bestGain <= 1e-6) {
    return { leaf: true, probBot };
  }

  return {
    leaf: false,
    featureIndex: bestFeature,
    threshold: bestThreshold,
    left: buildCartTree(bestLeft, depth + 1, maxDepth, minSamplesSplit, featuresPerSplit, rng),
    right: buildCartTree(bestRight, depth + 1, maxDepth, minSamplesSplit, featuresPerSplit, rng),
  };
}

function predictTree(node: TreeNode, vec: FeatureVector): number {
  let curr = node;
  while (!curr.leaf) {
    const idx = curr.featureIndex ?? 0;
    const thr = curr.threshold ?? 0;
    curr = vec[idx] <= thr ? (curr.left as TreeNode) : (curr.right as TreeNode);
  }
  return curr.probBot ?? 0.5;
}

export function trainAndLoadModel(): TrainedRandomForestModel {
  if (fs.existsSync(MODEL_PATH)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(MODEL_PATH, 'utf8')) as TrainedRandomForestModel;
      if (parsed && Array.isArray(parsed.trees) && parsed.trees.length > 0) {
        return parsed;
      }
    } catch {
      // Rebuild if corrupted
    }
  }

  const allRows = loadDataset();
  const rng = createRng(987654321);

  // Deterministic 80/20 split for holdout validation on synthetic dataset
  const shuffled = [...allRows];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const splitIdx = Math.floor(shuffled.length * 0.8);
  const trainRows = shuffled.slice(0, splitIdx);
  const testRows = shuffled.slice(splitIdx);

  const treeCount = 25;
  const maxDepth = 6;
  const minSamplesSplit = 4;
  const featuresPerSplit = Math.max(2, Math.floor(Math.sqrt(FEATURE_NAMES.length)));
  const trees: TreeNode[] = [];

  for (let t = 0; t < treeCount; t++) {
    const bootstrap: SampleRow[] = [];
    for (let i = 0; i < trainRows.length; i++) {
      bootstrap.push(trainRows[Math.floor(rng() * trainRows.length)]);
    }
    trees.push(buildCartTree(bootstrap, 0, maxDepth, minSamplesSplit, featuresPerSplit, rng));
  }

  let correct = 0;
  for (const row of testRows) {
    const avgProb = trees.reduce((acc, tr) => acc + predictTree(tr, row.features), 0) / trees.length;
    const pred = avgProb >= 0.5 ? 1 : 0;
    if (pred === row.label) correct++;
  }
  const holdoutAccuracy = testRows.length > 0 ? Number((correct / testRows.length).toFixed(4)) : null;

  const model: TrainedRandomForestModel = {
    modelMode: 'demonstration_rf',
    datasetNote: 'Demonstration Mode: Random Forest calibrated on synthetic behavioral telemetry (ml/dataset.csv).',
    trainedAt: new Date().toISOString(),
    treeCount,
    maxDepth,
    sampleCount: allRows.length,
    holdoutAccuracy,
    trees,
  };

  try {
    fs.writeFileSync(MODEL_WRITE_PATH, JSON.stringify(model), 'utf8');
  } catch {
    // Non-fatal if cache cannot be persisted
  }
  return model;
}

let cachedModel: TrainedRandomForestModel | null = null;

export function getModel(): TrainedRandomForestModel {
  if (!cachedModel) {
    cachedModel = trainAndLoadModel();
  }
  return cachedModel;
}

export function predictRisk(
  features: ExtractedFeatures,
  thresholds: RiskThresholds
): RiskPredictionResult {
  const model = getModel();

  // If accessibility keyboard-only mode is active with zero mouse points,
  // avoid false-positive bot flags purely from missing mouse movement while still checking timing cadence.
  const effectiveMouseSpeed =
    features.accessibilityMode && features.mousePointCount === 0 ? 310 : features.avgMouseSpeed;
  const effectiveMouseStd =
    features.accessibilityMode && features.mousePointCount === 0 ? 175 : features.mouseSpeedStd;
  const effectiveLinearity =
    features.accessibilityMode && features.mousePointCount === 0 ? 0.62 : features.pathLinearity;

  const vec: FeatureVector = [
    effectiveMouseSpeed,
    effectiveMouseStd,
    effectiveLinearity,
    features.clickFrequency,
    features.avgInterClickMs,
    features.avgInterKeyMs,
    features.keyTimingStd,
    features.sessionDurationMs,
    features.interactionFrequency,
  ];

  let probSum = 0;
  let treeVotesBot = 0;
  for (const tree of model.trees) {
    const p = predictTree(tree, vec);
    probSum += p;
    if (p >= 0.5) treeVotesBot++;
  }

  const riskScore = Number((probSum / model.trees.length).toFixed(4));
  let riskCategory: 'Low' | 'Medium' | 'High';
  if (riskScore <= thresholds.lowMax) {
    riskCategory = 'Low';
  } else if (riskScore <= thresholds.mediumMax) {
    riskCategory = 'Medium';
  } else {
    riskCategory = 'High';
  }

  const predictedClass: 'Human' | 'Bot' = riskScore >= 0.5 ? 'Bot' : 'Human';

  return {
    riskScore,
    riskCategory,
    predictedClass,
    treeVotesBot,
    treeCount: model.trees.length,
    modelMode: model.modelMode,
  };
}

export interface MousePoint {
  x: number;
  y: number;
  t: number;
}

export interface TelemetrySubmission {
  mousePoints: MousePoint[];
  clickTimestamps: number[];
  keyTimestamps: number[];
  sessionDurationMs: number;
  accessibilityMode: boolean;
}

export interface LiveTelemetryStats {
  mousePointCount: number;
  avgSpeedPxPerSec: number;
  clickCount: number;
  keyTimingCount: number;
  elapsedMs: number;
}

export function computeLiveStats(
  mousePoints: MousePoint[],
  clickTimestamps: number[],
  keyTimestamps: number[],
  startedAt: number
): LiveTelemetryStats {
  let speedSum = 0;
  let speedSamples = 0;

  for (let i = 1; i < mousePoints.length; i++) {
    const prev = mousePoints[i - 1];
    const curr = mousePoints[i];
    const dt = Math.max(1, curr.t - prev.t);
    const dist = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    speedSum += (dist / dt) * 1000;
    speedSamples++;
  }

  return {
    mousePointCount: mousePoints.length,
    avgSpeedPxPerSec: speedSamples > 0 ? Math.round(speedSum / speedSamples) : 0,
    clickCount: clickTimestamps.length,
    keyTimingCount: keyTimestamps.length,
    elapsedMs: Math.max(0, Date.now() - startedAt),
  };
}

// Simulated borderline crawler telemetry for live demonstration of Medium-risk Adaptive Image CAPTCHA
export function buildBorderlineScriptTelemetry(): TelemetrySubmission {
  const base = Date.now() - 1400;
  const mousePoints: MousePoint[] = [];
  for (let i = 0; i < 16; i++) {
    mousePoints.push({
      x: 120 + i * 38,
      y: 220 + i * 11,
      t: base + i * 28,
    });
  }
  const clickTimestamps = [base + 480, base + 690, base + 910, base + 1140];
  const keyTimestamps = [base + 1160, base + 1210, base + 1265, base + 1315];

  return {
    mousePoints,
    clickTimestamps,
    keyTimestamps,
    sessionDurationMs: 1400,
    accessibilityMode: false,
  };
}

// Simulated automated bot telemetry for live demonstration of High-risk Adaptive Puzzle CAPTCHA
export function buildAutomatedBotTelemetry(): TelemetrySubmission {
  const base = Date.now() - 420;
  const mousePoints: MousePoint[] = [
    { x: 10, y: 10, t: base },
    { x: 310, y: 160, t: base + 40 },
    { x: 610, y: 310, t: base + 80 },
    { x: 910, y: 460, t: base + 120 },
  ];
  const clickTimestamps = [base + 140, base + 175, base + 210, base + 245, base + 280];
  const keyTimestamps = [base + 300, base + 318, base + 336, base + 354, base + 372];

  return {
    mousePoints,
    clickTimestamps,
    keyTimestamps,
    sessionDurationMs: 420,
    accessibilityMode: false,
  };
}

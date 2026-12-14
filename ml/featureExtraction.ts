export interface MousePoint {
  x: number;
  y: number;
  t: number; // timestamp in ms
}

export interface RawBehaviourPayload {
  mousePoints: MousePoint[];
  clickTimestamps: number[];
  keyTimestamps: number[]; // Strictly timestamps ONLY - never characters or key codes
  sessionDurationMs: number;
  accessibilityMode: boolean;
}

export interface ExtractedFeatures {
  mousePointCount: number;
  avgMouseSpeed: number;
  mouseSpeedStd: number;
  pathLinearity: number;
  clickCount: number;
  clickFrequency: number;
  avgInterClickMs: number;
  keyEventCount: number;
  avgInterKeyMs: number;
  keyTimingStd: number;
  sessionDurationMs: number;
  interactionFrequency: number;
  accessibilityMode: boolean;
}

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

function computeStd(values: number[], mean: number): number {
  if (values.length < 2) return 0;
  const variance =
    values.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / values.length;
  return Math.sqrt(variance);
}

export function sanitizeRawPayload(input: unknown): RawBehaviourPayload {
  if (!input || typeof input !== 'object') {
    return {
      mousePoints: [],
      clickTimestamps: [],
      keyTimestamps: [],
      sessionDurationMs: 1000,
      accessibilityMode: false,
    };
  }
  const obj = input as Record<string, unknown>;

  const rawMouse = Array.isArray(obj.mousePoints) ? obj.mousePoints.slice(0, 600) : [];
  const mousePoints: MousePoint[] = rawMouse
    .filter(
      (p): p is MousePoint =>
        Boolean(p) &&
        typeof p === 'object' &&
        typeof (p as MousePoint).x === 'number' &&
        typeof (p as MousePoint).y === 'number' &&
        typeof (p as MousePoint).t === 'number'
    )
    .map((p) => ({
      x: clamp(p.x, -5000, 10000),
      y: clamp(p.y, -5000, 10000),
      t: clamp(p.t, 0, Number.MAX_SAFE_INTEGER),
    }))
    .sort((a, b) => a.t - b.t);

  const clickTimestamps = (Array.isArray(obj.clickTimestamps) ? obj.clickTimestamps.slice(0, 200) : [])
    .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0)
    .sort((a, b) => a - b);

  const keyTimestamps = (Array.isArray(obj.keyTimestamps) ? obj.keyTimestamps.slice(0, 300) : [])
    .filter((n): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0)
    .sort((a, b) => a - b);

  const sessionDurationMs =
    typeof obj.sessionDurationMs === 'number'
      ? clamp(obj.sessionDurationMs, 100, 3_600_000)
      : 1000;

  const accessibilityMode = Boolean(obj.accessibilityMode);

  return {
    mousePoints,
    clickTimestamps,
    keyTimestamps,
    sessionDurationMs,
    accessibilityMode,
  };
}

export function extractBehaviourFeatures(payload: RawBehaviourPayload): ExtractedFeatures {
  const durationSec = Math.max(0.25, payload.sessionDurationMs / 1000);

  // Mouse speed & linearity
  const speeds: number[] = [];
  let totalPathDist = 0;

  for (let i = 1; i < payload.mousePoints.length; i++) {
    const prev = payload.mousePoints[i - 1];
    const curr = payload.mousePoints[i];
    const dtMs = Math.max(1, curr.t - prev.t);
    const dist = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    totalPathDist += dist;
    const speed = (dist / dtMs) * 1000; // px/sec
    speeds.push(clamp(speed, 0, 15000));
  }

  let pathLinearity = 0.5;
  if (payload.mousePoints.length >= 3 && totalPathDist > 5) {
    const first = payload.mousePoints[0];
    const last = payload.mousePoints[payload.mousePoints.length - 1];
    const displacement = Math.hypot(last.x - first.x, last.y - first.y);
    pathLinearity = clamp(displacement / totalPathDist, 0, 1);
  } else if (payload.accessibilityMode && payload.mousePoints.length < 3) {
    // Do not penalize keyboard-only accessibility users with robotic linearity
    pathLinearity = 0.62;
  } else if (payload.mousePoints.length === 0) {
    pathLinearity = 0.99;
  }

  const avgMouseSpeed =
    speeds.length > 0 ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0;
  const mouseSpeedStd = computeStd(speeds, avgMouseSpeed);

  // Click intervals
  const interClicks: number[] = [];
  for (let i = 1; i < payload.clickTimestamps.length; i++) {
    interClicks.push(clamp(payload.clickTimestamps[i] - payload.clickTimestamps[i - 1], 1, 60000));
  }
  const avgInterClickMs =
    interClicks.length > 0
      ? interClicks.reduce((a, b) => a + b, 0) / interClicks.length
      : payload.sessionDurationMs;
  const clickFrequency = payload.clickTimestamps.length / durationSec;

  // Keyboard timing intervals (no characters stored)
  const interKeys: number[] = [];
  for (let i = 1; i < payload.keyTimestamps.length; i++) {
    interKeys.push(clamp(payload.keyTimestamps[i] - payload.keyTimestamps[i - 1], 1, 30000));
  }
  const avgInterKeyMs =
    interKeys.length > 0
      ? interKeys.reduce((a, b) => a + b, 0) / interKeys.length
      : payload.accessibilityMode
        ? 185
        : 220;
  const keyTimingStd =
    interKeys.length >= 2
      ? computeStd(interKeys, avgInterKeyMs)
      : payload.accessibilityMode
        ? 48
        : 0;

  const totalEvents =
    payload.mousePoints.length + payload.clickTimestamps.length + payload.keyTimestamps.length;
  const interactionFrequency = totalEvents / durationSec;

  return {
    mousePointCount: payload.mousePoints.length,
    avgMouseSpeed: Number(avgMouseSpeed.toFixed(2)),
    mouseSpeedStd: Number(mouseSpeedStd.toFixed(2)),
    pathLinearity: Number(pathLinearity.toFixed(4)),
    clickCount: payload.clickTimestamps.length,
    clickFrequency: Number(clickFrequency.toFixed(3)),
    avgInterClickMs: Number(avgInterClickMs.toFixed(2)),
    keyEventCount: payload.keyTimestamps.length,
    avgInterKeyMs: Number(avgInterKeyMs.toFixed(2)),
    keyTimingStd: Number(keyTimingStd.toFixed(2)),
    sessionDurationMs: Number(payload.sessionDurationMs.toFixed(2)),
    interactionFrequency: Number(interactionFrequency.toFixed(3)),
    accessibilityMode: payload.accessibilityMode,
  };
}

import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActiveChallenge,
  ClientSessionState,
  VerificationResult,
} from '../types.ts';
import { apiFetchJson } from '../utils/apiClient.ts';
import {
  buildAutomatedBotTelemetry,
  buildBorderlineScriptTelemetry,
  computeLiveStats,
  type LiveTelemetryStats,
  type MousePoint,
} from '../utils/behaviourTracker.ts';

interface VerificationFlowProps {
  session: ClientSessionState | null;
  ensureSession: () => Promise<ClientSessionState>;
  onNavigateAdmin: () => void;
}

type TelemetryMode = 'live' | 'medium_script' | 'high_bot';

export function VerificationFlow({
  session,
  ensureSession,
  onNavigateAdmin,
}: VerificationFlowProps) {
  const [telemetryMode, setTelemetryMode] = useState<TelemetryMode>('live');
  const [accessibilityMode, setAccessibilityMode] = useState(false);
  const [sampleNote, setSampleNote] = useState('');

  const mousePointsRef = useRef<MousePoint[]>([]);
  const clickTimestampsRef = useRef<number[]>([]);
  const keyTimestampsRef = useRef<number[]>([]);
  const startedAtRef = useRef<number>(Date.now());
  const lastMouseSampleRef = useRef<number>(0);

  const [liveStats, setLiveStats] = useState<LiveTelemetryStats>({
    mousePointCount: 0,
    avgSpeedPxPerSec: 0,
    clickCount: 0,
    keyTimingCount: 0,
    elapsedMs: 0,
  });

  const [analyzing, setAnalyzing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [challenge, setChallenge] = useState<ActiveChallenge | null>(null);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  // Challenge answer states
  const [arithmeticAnswer, setArithmeticAnswer] = useState('');
  const [selectedTileIds, setSelectedTileIds] = useState<string[]>([]);
  const [puzzleAngle, setPuzzleAngle] = useState<number>(0);
  const [secondaryOption, setSecondaryOption] = useState<string>('');
  const [accessibleOptionId, setAccessibleOptionId] = useState<string>('');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const resetTelemetry = useCallback(() => {
    mousePointsRef.current = [];
    clickTimestampsRef.current = [];
    keyTimestampsRef.current = [];
    startedAtRef.current = Date.now();
    setSampleNote('');
    setLiveStats({
      mousePointCount: 0,
      avgSpeedPxPerSec: 0,
      clickCount: 0,
      keyTimingCount: 0,
      elapsedMs: 0,
    });
  }, []);

  // Capture passive interaction timings strictly in-memory without logging typed text or passwords
  useEffect(() => {
    if (challenge || result) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (accessibilityMode) return;
      const now = Date.now();
      if (now - lastMouseSampleRef.current < 35) return;
      lastMouseSampleRef.current = now;
      if (mousePointsRef.current.length < 500) {
        mousePointsRef.current.push({ x: e.clientX, y: e.clientY, t: now });
      }
    };

    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-private="true"]')) return;
      if (clickTimestampsRef.current.length < 150) {
        clickTimestampsRef.current.push(Date.now());
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement &&
        (target.type === 'password' || target.dataset.private === 'true')
      ) {
        return;
      }
      // Record ONLY timestamp interval—never key value or character
      if (keyTimestampsRef.current.length < 250) {
        keyTimestampsRef.current.push(Date.now());
      }
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    window.addEventListener('click', handleClick, { passive: true });
    window.addEventListener('keydown', handleKeyDown, { passive: true });

    const interval = window.setInterval(() => {
      setLiveStats(
        computeLiveStats(
          mousePointsRef.current,
          clickTimestampsRef.current,
          keyTimestampsRef.current,
          startedAtRef.current
        )
      );
    }, 250);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('click', handleClick);
      window.removeEventListener('keydown', handleKeyDown);
      window.clearInterval(interval);
    };
  }, [accessibilityMode, challenge, result]);

  // Countdown timer for active challenge
  useEffect(() => {
    if (!challenge) return;
    const updateRemaining = () => {
      const diff = Math.max(0, Math.floor((new Date(challenge.expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    updateRemaining();
    const timer = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(timer);
  }, [challenge]);

  const handleAnalyzeBehaviour = async () => {
    setError(null);
    setAnalyzing(true);
    setResult(null);

    try {
      const activeSession = await ensureSession();
      const payload =
        telemetryMode === 'high_bot'
          ? buildAutomatedBotTelemetry()
          : telemetryMode === 'medium_script'
            ? buildBorderlineScriptTelemetry()
            : {
                mousePoints: mousePointsRef.current,
                clickTimestamps: clickTimestampsRef.current,
                keyTimestamps: keyTimestampsRef.current,
                sessionDurationMs: Math.max(350, Date.now() - startedAtRef.current),
                accessibilityMode,
              };

      const res = await apiFetchJson<Record<string, unknown>>('/api/behaviour/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeSession.token}`,
          'X-CSRF-Token': activeSession.csrfToken,
        },
        body: JSON.stringify(payload),
      });
      if (!res.ok || !res.data) {
        setError(res.error || 'Could not evaluate behavioural telemetry.');
        return;
      }
      const data = res.data;

      if (data.step === 'completed') {
        setChallenge(null);
        setResult({
          verified: true,
          status: data.status as VerificationResult['status'],
          challengeType: data.challengeType as VerificationResult['challengeType'],
          riskCategory: data.riskCategory as VerificationResult['riskCategory'],
          accessGranted: Boolean(data.accessGranted),
          verificationToken: (data.verificationToken as string | null) ?? null,
          message: String(data.message || ''),
        });
      } else {
        setArithmeticAnswer('');
        setSelectedTileIds([]);
        setSecondaryOption('');
        setAccessibleOptionId('');
        setFailedImages({});
        const challengeData = data as unknown as ActiveChallenge;
        if (challengeData.payload?.kind === 'alignment_puzzle') {
          setPuzzleAngle(challengeData.payload.initialAngle);
        }
        setChallenge(challengeData);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to reach verification server. Please retry.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSwitchAccessible = async () => {
    if (!challenge) return;
    setError(null);
    setVerifying(true);
    try {
      const activeSession = await ensureSession();
      const res = await apiFetchJson<ActiveChallenge>('/api/captcha/accessible', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeSession.token}`,
          'X-CSRF-Token': activeSession.csrfToken,
        },
        body: JSON.stringify({ previousChallengeId: challenge.challengeId }),
      });
      if (!res.ok || !res.data) {
        setError(res.error || 'Unable to load accessible alternative.');
        return;
      }
      setAccessibleOptionId('');
      setChallenge(res.data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to switch to accessible challenge.'
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleVerifyChallenge = async () => {
    if (!challenge) return;
    setError(null);
    setVerifying(true);

    try {
      const activeSession = await ensureSession();
      const body: Record<string, unknown> = { challengeId: challenge.challengeId };

      if (challenge.payload.kind === 'arithmetic') {
        body.answer = arithmeticAnswer;
      } else if (challenge.payload.kind === 'image_grid') {
        body.selectedTileIds = selectedTileIds;
      } else if (challenge.payload.kind === 'alignment_puzzle') {
        body.angle = puzzleAngle;
        body.secondaryOption = secondaryOption;
      } else if (challenge.payload.kind === 'accessible_logic') {
        body.selectedOptionId = accessibleOptionId;
      }

      const res = await apiFetchJson<VerificationResult>('/api/captcha/verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeSession.token}`,
          'X-CSRF-Token': activeSession.csrfToken,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok || !res.data) {
        setError(res.error || 'Verification submission rejected.');
        return;
      }

      setChallenge(null);
      setResult(res.data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to verify CAPTCHA response. Please retry.'
      );
    } finally {
      setVerifying(false);
    }
  };

  const toggleTile = (tileId: string) => {
    setSelectedTileIds((prev) =>
      prev.includes(tileId) ? prev.filter((id) => id !== tileId) : [...prev, tileId]
    );
  };

  const startFreshRun = () => {
    setChallenge(null);
    setResult(null);
    setError(null);
    resetTelemetry();
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-gradient-to-br from-[#F7F3FF] via-[#FDFBFF] to-[#FFF4EC]">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="border-b border-[#E6DDF7] pb-6">
          <h1 className="text-2xl font-bold tracking-tight text-[#1E1830] sm:text-3xl">
            Adaptive Human Verification
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-[#524968]">
            Interact naturally below or choose a test scenario to observe how the Random Forest model
            assigns Low, Medium, or High risk tiers and selects a matching challenge.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-6 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {/* Step 1: Behavioural Telemetry Capture */}
        {!challenge && !result && (
          <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7 rounded-xl border border-[#E5DCFA] bg-white p-6 shadow-sm space-y-6">
              <div>
                <h2 className="text-lg font-semibold text-[#1E1830]">
                  01. Behavioural Telemetry Workspace
                </h2>
                <p className="mt-1 text-sm text-[#5E5475]">
                  Move your pointer across this workspace or type a short phrase below. Only timing
                  intervals and kinematics are measured—typed characters are never recorded.
                </p>
              </div>

              <div>
                <label htmlFor="sample-interaction-input" className="block text-sm font-medium text-[#2A2146]">
                  Optional Interaction Field (Timing Only)
                </label>
                <input
                  id="sample-interaction-input"
                  type="text"
                  value={sampleNote}
                  onChange={(e) => setSampleNote(e.target.value)}
                  placeholder="Type any short phrase to generate natural keystroke cadence..."
                  className="mt-1.5 block w-full rounded-lg border border-[#DCD0F5] bg-[#FDFBFF] px-3.5 py-2.5 text-sm text-[#1E1830] focus:border-[#5B43D6] focus:outline-none focus:ring-2 focus:ring-[#5B43D6]/20"
                />
              </div>

              {/* Accessible Keyboard-Only Toggle */}
              <div className="flex items-start gap-3 rounded-lg border border-[#F5D8C6] bg-[#FFF6F0] p-4">
                <input
                  id="accessibility-mode-toggle"
                  type="checkbox"
                  checked={accessibilityMode}
                  onChange={(e) => setAccessibilityMode(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-[#E6B89C] text-[#5B43D6] focus:ring-[#5B43D6]"
                />
                <label htmlFor="accessibility-mode-toggle" className="text-sm text-[#3A2419] cursor-pointer">
                  <span className="font-semibold text-[#1E1830] block">
                    Accessible Keyboard-Only Mode
                  </span>
                  <span className="text-xs text-[#6B4A38]">
                    Evaluates interaction fairly without requiring pointer movement and provides
                    screen-reader-compatible verification challenges.
                  </span>
                </label>
              </div>

              {/* Test Scenario Selector for Testing All Tiers */}
              <div>
                <p className="text-xs font-semibold text-[#2A2146] mb-2">
                  Telemetry Input Source
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-lg bg-[#F4EEFF] p-1">
                  <button
                    type="button"
                    onClick={() => setTelemetryMode('live')}
                    className={`rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      telemetryMode === 'live'
                        ? 'bg-white text-[#1E1830] shadow-sm'
                        : 'text-[#5E5475] hover:text-[#1E1830]'
                    }`}
                  >
                    Live Browser Input
                  </button>
                  <button
                    type="button"
                    onClick={() => setTelemetryMode('medium_script')}
                    className={`rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      telemetryMode === 'medium_script'
                        ? 'bg-white text-[#1E1830] shadow-sm'
                        : 'text-[#5E5475] hover:text-[#1E1830]'
                    }`}
                  >
                    Simulate Script (Med)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTelemetryMode('high_bot')}
                    className={`rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      telemetryMode === 'high_bot'
                        ? 'bg-white text-[#1E1830] shadow-sm'
                        : 'text-[#5E5475] hover:text-[#1E1830]'
                    }`}
                  >
                    Simulate Bot (High)
                  </button>
                </div>
                {telemetryMode !== 'live' && (
                  <p className="mt-2 text-xs text-[#5E5475]">
                    Sends synthetic {telemetryMode === 'high_bot' ? 'automated bot burst' : 'borderline linear script'} coordinates through the real backend Random Forest classifier.
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  disabled={analyzing}
                  onClick={handleAnalyzeBehaviour}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#5B43D6] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#4932BD] disabled:opacity-60 transition-colors"
                >
                  <Shield className="h-4 w-4" />
                  <span>{analyzing ? 'Evaluating Risk...' : 'Analyze & Continue'}</span>
                </button>
                <button
                  type="button"
                  onClick={resetTelemetry}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#F2CEB8] bg-[#FFF5EE] px-4 py-2.5 text-sm font-medium text-[#3A2419] hover:bg-[#FFE9DB]"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>Reset Samples</span>
                </button>
              </div>
            </div>

            {/* Live Readout Sidebar */}
            <div className="lg:col-span-5 rounded-xl border border-[#362C57] bg-[#1F1933] p-6 text-white">
              <h2 className="text-sm font-semibold text-[#F4EEFF]">
                Captured Telemetry Summary
              </h2>
              <p className="mt-1 text-xs text-[#C7BBE3]">
                Numerical features computed on the server before ML prediction.
              </p>

              <dl className="mt-6 divide-y divide-[#362C57] text-sm">
                <div className="flex items-center justify-between py-3">
                  <dt className="text-[#C7BBE3]">Pointer Samples</dt>
                  <dd className="font-mono tabular-nums text-[#FDBA9B]">
                    {telemetryMode === 'live'
                      ? liveStats.mousePointCount
                      : telemetryMode === 'medium_script'
                        ? 16
                        : 4}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-[#C7BBE3]">Avg Pointer Speed</dt>
                  <dd className="font-mono tabular-nums text-[#D5C7FF]">
                    {telemetryMode === 'live'
                      ? `${liveStats.avgSpeedPxPerSec} px/s`
                      : telemetryMode === 'medium_script'
                        ? '1,412 px/s'
                        : '8,385 px/s'}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-[#C7BBE3]">Click Events</dt>
                  <dd className="font-mono tabular-nums text-[#FDBA9B]">
                    {telemetryMode === 'live'
                      ? liveStats.clickCount
                      : telemetryMode === 'medium_script'
                        ? 4
                        : 5}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-[#C7BBE3]">Key Timing Intervals</dt>
                  <dd className="font-mono tabular-nums text-[#D5C7FF]">
                    {telemetryMode === 'live'
                      ? liveStats.keyTimingCount
                      : telemetryMode === 'medium_script'
                        ? 4
                        : 5}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-3">
                  <dt className="text-[#C7BBE3]">Session Elapsed</dt>
                  <dd className="font-mono tabular-nums text-[#FDBA9B]">
                    {telemetryMode === 'live'
                      ? `${(liveStats.elapsedMs / 1000).toFixed(1)}s`
                      : telemetryMode === 'medium_script'
                        ? '1.4s'
                        : '0.4s'}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}

        {/* Step 2: Adaptive CAPTCHA Challenge */}
        {challenge && (
          <div className="mt-8 mx-auto max-w-2xl rounded-xl border border-[#E5DCFA] bg-white p-6 sm:p-8 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE8FC] pb-4">
              <div>
                <div className="flex items-center gap-2 text-xs text-[#5E5475]">
                  <span>Challenge Type: {challenge.challengeType}</span>
                  <span aria-hidden="true">·</span>
                  <span>Risk Tier: {challenge.riskCategory}</span>
                </div>
                <h2 className="mt-1 text-lg font-semibold text-[#1E1830]">
                  {challenge.prompt}
                </h2>
              </div>
              <div className="flex items-center gap-1.5 font-mono text-xs tabular-nums text-[#5E5475]">
                <Clock className="h-3.5 w-3.5 text-[#B84F27]" />
                <span>{secondsLeft}s remaining</span>
              </div>
            </div>

            <div className="mt-6">
              {/* Simple Arithmetic Challenge */}
              {challenge.payload.kind === 'arithmetic' && (
                <div className="space-y-4">
                  <div className="rounded-lg border border-[#E5DCFA] bg-[#F7F3FF] px-5 py-6 text-center">
                    <p className="font-mono text-3xl font-bold tracking-tight text-[#1E1830] tabular-nums">
                      {challenge.payload.question}
                    </p>
                  </div>
                  <div>
                    <label htmlFor="arithmetic-input" className="block text-sm font-medium text-[#2A2146]">
                      Your Answer
                    </label>
                    <input
                      id="arithmetic-input"
                      type="text"
                      inputMode="numeric"
                      value={arithmeticAnswer}
                      onChange={(e) => setArithmeticAnswer(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleVerifyChallenge();
                      }}
                      placeholder={challenge.payload.hint}
                      className="mt-1.5 block w-full rounded-lg border border-[#DCD0F5] px-3.5 py-2.5 font-mono text-base text-[#1E1830] focus:border-[#5B43D6] focus:outline-none focus:ring-2 focus:ring-[#5B43D6]/20"
                    />
                  </div>
                </div>
              )}

              {/* 3x3 Image Grid Challenge */}
              {challenge.payload.kind === 'image_grid' && (
                <div className="space-y-4">
                  <p className="text-xs text-[#5E5475]">
                    Selected {selectedTileIds.length} of {challenge.payload.requiredCount} tiles.
                  </p>
                  <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
                    {challenge.payload.tiles.map((tile) => {
                      const isSelected = selectedTileIds.includes(tile.tileId);
                      const hasFailed = Boolean(failedImages[tile.tileId]);
                      return (
                        <button
                          key={tile.tileId}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => toggleTile(tile.tileId)}
                          className={`group relative aspect-square overflow-hidden rounded-lg border-2 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5B43D6] ${
                            isSelected
                              ? 'border-[#5B43D6] ring-2 ring-[#5B43D6]/30'
                              : 'border-[#E6DDF7] hover:border-[#B69DF8]'
                          }`}
                        >
                          {!hasFailed ? (
                            <img
                              src={tile.imageUrl}
                              alt={tile.altLabel}
                              referrerPolicy="no-referrer"
                              onError={() =>
                                setFailedImages((prev) => ({ ...prev, [tile.tileId]: true }))
                              }
                              className={`h-full w-full object-cover transition-transform duration-150 ${tile.cropClass} ${
                                isSelected ? 'brightness-90' : ''
                              }`}
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-[#F7F3FF] text-xs text-[#5E5475]">
                              {tile.altLabel}
                            </div>
                          )}
                          {isSelected && (
                            <span className="absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full bg-[#5B43D6] text-white shadow">
                              <CheckCircle2 className="h-4 w-4" />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Advanced Interactive Alignment Puzzle */}
              {challenge.payload.kind === 'alignment_puzzle' && (
                <div className="space-y-6">
                  <div className="flex flex-col items-center rounded-xl border border-[#F5D8C6] bg-gradient-to-br from-[#F8F5FF] to-[#FFF6F0] p-6">
                    <svg
                      viewBox="0 0 220 220"
                      className="h-48 w-48"
                      role="img"
                      aria-label={`Geometric alignment dial rotated to ${puzzleAngle} degrees`}
                    >
                      {/* Outer static ring */}
                      <circle
                        cx="110"
                        cy="110"
                        r="88"
                        fill="none"
                        stroke="#E2D6F7"
                        strokeWidth="10"
                      />
                      {/* Target reference notch at targetAngle */}
                      <g transform={`rotate(${challenge.payload.targetAngle} 110 110)`}>
                        <rect
                          x="105"
                          y="10"
                          width="10"
                          height="26"
                          rx="3"
                          fill="#E06D44"
                        />
                        <circle cx="110" cy="23" r="4" fill="#FFFFFF" />
                      </g>

                      {/* User-rotatable inner emblem */}
                      <g transform={`rotate(${puzzleAngle} 110 110)`}>
                        <circle
                          cx="110"
                          cy="110"
                          r="58"
                          fill="#1F1933"
                          stroke="#4C3B78"
                          strokeWidth="2"
                        />
                        <polygon
                          points="110,40 124,78 96,78"
                          fill="#FDBA9B"
                        />
                        <rect
                          x="107"
                          y="56"
                          width="6"
                          height="44"
                          rx="2"
                          fill="#FFFFFF"
                        />
                        <circle cx="110" cy="110" r="10" fill="#7C5DFA" />
                      </g>
                    </svg>

                    <div className="mt-4 w-full max-w-xs">
                      <div className="flex items-center justify-between text-xs text-[#524968] mb-1.5">
                        <span className="inline-flex items-center gap-1">
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                          <span>Align peach pointer with coral outer notch</span>
                        </span>
                        <span className="font-mono tabular-nums font-medium text-[#1E1830]">
                          {puzzleAngle}°
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={359}
                        value={puzzleAngle}
                        onChange={(e) => setPuzzleAngle(Number(e.target.value))}
                        aria-label="Rotate inner emblem alignment"
                        className="w-full accent-[#5B43D6] cursor-pointer"
                      />
                    </div>
                  </div>

                  <div>
                    <p className="text-sm font-medium text-[#1E1830]">
                      {challenge.payload.secondaryQuestion}
                    </p>
                    <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                      {challenge.payload.secondaryOptions.map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setSecondaryOption(opt)}
                          className={`rounded-lg border px-3.5 py-2.5 text-sm font-medium text-left transition-colors ${
                            secondaryOption === opt
                              ? 'border-[#5B43D6] bg-[#F4EEFF] text-[#2A1B6E]'
                              : 'border-[#E2D6F7] bg-white text-[#3F3656] hover:bg-[#FAF7FF]'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Accessible Keyboard Logic Challenge */}
              {challenge.payload.kind === 'accessible_logic' && (
                <div className="space-y-3" role="radiogroup" aria-label="Accessible verification options">
                  {challenge.payload.options.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={accessibleOptionId === opt.id}
                      onClick={() => setAccessibleOptionId(opt.id)}
                      className={`flex w-full items-center justify-between rounded-lg border px-4 py-3 text-sm font-medium text-left transition-colors ${
                        accessibleOptionId === opt.id
                          ? 'border-[#5B43D6] bg-[#F4EEFF] text-[#2A1B6E]'
                          : 'border-[#E2D6F7] bg-white text-[#2A2146] hover:bg-[#FAF7FF]'
                      }`}
                    >
                      <span>{opt.label}</span>
                      {accessibleOptionId === opt.id && (
                        <CheckCircle2 className="h-4 w-4 text-[#5B43D6]" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#EFE8FC] pt-5">
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  disabled={verifying || secondsLeft === 0}
                  onClick={handleVerifyChallenge}
                  className="rounded-lg bg-[#2A2146] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#5B43D6] disabled:opacity-50 transition-colors"
                >
                  {verifying ? 'Verifying...' : 'Submit Verification'}
                </button>
                <button
                  type="button"
                  onClick={startFreshRun}
                  className="rounded-lg border border-[#F2CEB8] bg-[#FFF5EE] px-4 py-2.5 text-sm font-medium text-[#3A2419] hover:bg-[#FFE9DB]"
                >
                  Cancel
                </button>
              </div>

              {challenge.accessibleAvailable && (
                <button
                  type="button"
                  disabled={verifying}
                  onClick={handleSwitchAccessible}
                  className="text-xs font-medium text-[#5B43D6] hover:text-[#3E28A8] underline underline-offset-4"
                >
                  Switch to Accessible Challenge
                </button>
              )}
            </div>
          </div>
        )}

        {/* Step 3: Verification Result Page */}
        {result && (
          <div className="mt-8 mx-auto max-w-2xl rounded-xl border border-[#E5DCFA] bg-white p-6 sm:p-8 shadow-sm">
            <div className="flex items-start gap-4 border-b border-[#EFE8FC] pb-5">
              {result.accessGranted ? (
                <CheckCircle2 className="h-8 w-8 shrink-0 text-emerald-600" />
              ) : (
                <XCircle className="h-8 w-8 shrink-0 text-red-600" />
              )}
              <div>
                <h2 className="text-xl font-bold text-[#1E1830]">
                  {result.accessGranted ? 'Verification Passed' : 'Verification Denied'}
                </h2>
                <p className="mt-1 text-sm text-[#5E5475]">{result.message}</p>
              </div>
            </div>

            <dl className="mt-5 divide-y divide-[#F3EEFF] text-sm">
              <div className="flex items-center justify-between py-3">
                <dt className="text-[#5E5475]">Verification Status</dt>
                <dd className="font-semibold text-[#1E1830]">{result.status}</dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="text-[#5E5475]">Selected CAPTCHA Type</dt>
                <dd className="font-medium text-[#1E1830]">{result.challengeType}</dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="text-[#5E5475]">Evaluated Risk Category</dt>
                <dd className="font-medium text-[#1E1830]">{result.riskCategory}</dd>
              </div>
              <div className="flex items-center justify-between py-3">
                <dt className="text-[#5E5475]">Access Decision</dt>
                <dd
                  className={`font-semibold ${
                    result.accessGranted ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {result.accessGranted ? 'Access Granted' : 'Additional Verification Required'}
                </dd>
              </div>
              {result.verificationToken && (
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 py-3">
                  <dt className="text-[#5E5475]">Single-Use Token</dt>
                  <dd className="font-mono text-xs text-[#2A2146] break-all">
                    {result.verificationToken}
                  </dd>
                </div>
              )}
            </dl>

            <div className="mt-6 flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={startFreshRun}
                className="rounded-lg bg-[#5B43D6] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#4932BD] transition-colors"
              >
                Run Another Check
              </button>
              {session?.role === 'admin' && (
                <button
                  type="button"
                  onClick={onNavigateAdmin}
                  className="rounded-lg border border-[#F2CEB8] bg-[#FFF5EE] px-4 py-2.5 text-sm font-medium text-[#3A2419] hover:bg-[#FFE9DB]"
                >
                  View Admin Console
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

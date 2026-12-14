import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import { Lock, RefreshCw, Save, Search } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { AdminDashboardData, ClientSessionState } from '../types.ts';
import { apiFetchJson } from '../utils/apiClient.ts';

Chart.register(
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip
);

interface AdminDashboardProps {
  session: ClientSessionState | null;
  onNavigateAccount: () => void;
}

export function AdminDashboard({ session, onNavigateAccount }: AdminDashboardProps) {
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [riskFilter, setRiskFilter] = useState<'All' | 'Low' | 'Medium' | 'High'>('All');
  const [searchQuery, setSearchQuery] = useState('');

  // Threshold form states
  const [lowMax, setLowMax] = useState('0.30');
  const [mediumMax, setMediumMax] = useState('0.70');
  const [lowRiskPolicy, setLowRiskPolicy] = useState<'auto_pass' | 'simple_challenge'>('simple_challenge');
  const [savingThresholds, setSavingThresholds] = useState(false);
  const [thresholdMessage, setThresholdMessage] = useState<string | null>(null);

  // Chart canvas refs
  const dailyCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const riskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const challengeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const classCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const chartsRef = useRef<Chart[]>([]);

  const fetchDashboard = useCallback(async () => {
    if (!session || session.role !== 'admin') return;
    setLoading(true);
    setError(null);

    try {
      const res = await apiFetchJson<AdminDashboardData>('/api/admin/dashboard', {
        headers: { Authorization: `Bearer ${session.token}` },
      });
      if (!res.ok || !res.data) {
        setError(res.error || 'Could not load administrator telemetry.');
        return;
      }
      setData(res.data);
      setLowMax(res.data.thresholds.lowMax.toFixed(2));
      setMediumMax(res.data.thresholds.mediumMax.toFixed(2));
      setLowRiskPolicy(res.data.thresholds.lowRiskPolicy);
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  // Render Chart.js instances with cohesive pastel Lavender & Peach palette
  useEffect(() => {
    if (!data) return;

    chartsRef.current.forEach((c) => c.destroy());
    chartsRef.current = [];

    if (dailyCanvasRef.current) {
      chartsRef.current.push(
        new Chart(dailyCanvasRef.current, {
          type: 'line',
          data: {
            labels: data.dailyActivity.map((d) => d.day),
            datasets: [
              {
                label: 'Passed',
                data: data.dailyActivity.map((d) => d.passed),
                borderColor: '#6D4AFF',
                backgroundColor: 'rgba(139, 111, 247, 0.18)',
                fill: true,
                tension: 0.28,
                borderWidth: 2,
              },
              {
                label: 'Failed / Blocked',
                data: data.dailyActivity.map((d) => d.failed),
                borderColor: '#E06D44',
                backgroundColor: 'rgba(245, 165, 127, 0.22)',
                fill: true,
                tension: 0.28,
                borderWidth: 2,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { position: 'bottom' } },
            scales: {
              y: { beginAtZero: true, ticks: { precision: 0 } },
            },
          },
        })
      );
    }

    if (riskCanvasRef.current) {
      chartsRef.current.push(
        new Chart(riskCanvasRef.current, {
          type: 'doughnut',
          data: {
            labels: ['Low Risk', 'Medium Risk', 'High Risk'],
            datasets: [
              {
                data: [
                  data.riskDistribution.Low,
                  data.riskDistribution.Medium,
                  data.riskDistribution.High,
                ],
                backgroundColor: ['#A78BFA', '#FDBA9B', '#E06D44'],
                borderWidth: 0,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '64%',
            plugins: { legend: { position: 'bottom' } },
          },
        })
      );
    }

    if (challengeCanvasRef.current) {
      const labels = Object.keys(data.challengeDistribution);
      const values = labels.map((k) => data.challengeDistribution[k]);
      chartsRef.current.push(
        new Chart(challengeCanvasRef.current, {
          type: 'bar',
          data: {
            labels,
            datasets: [
              {
                label: 'Challenges Issued',
                data: values,
                backgroundColor: ['#C4B5FD', '#8B6FF7', '#FDBA9B', '#E06D44', '#6D4AFF'],
                borderRadius: 6,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
              y: { beginAtZero: true, ticks: { precision: 0 } },
            },
          },
        })
      );
    }

    if (classCanvasRef.current) {
      chartsRef.current.push(
        new Chart(classCanvasRef.current, {
          type: 'bar',
          data: {
            labels: ['Human', 'Bot'],
            datasets: [
              {
                label: 'ML Predictions',
                data: [data.classPredictions.Human, data.classPredictions.Bot],
                backgroundColor: ['#7C5DFA', '#F39C79'],
                borderRadius: 6,
              },
            ],
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
              x: { beginAtZero: true, ticks: { precision: 0 } },
            },
          },
        })
      );
    }

    return () => {
      chartsRef.current.forEach((c) => c.destroy());
      chartsRef.current = [];
    };
  }, [data]);

  const handleSaveThresholds = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setSavingThresholds(true);
    setThresholdMessage(null);
    setError(null);

    try {
      const res = await apiFetchJson<{ thresholds: AdminDashboardData['thresholds'] }>(
        '/api/admin/thresholds',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token}`,
            'X-CSRF-Token': session.csrfToken,
          },
          body: JSON.stringify({
            lowMax: Number(lowMax),
            mediumMax: Number(mediumMax),
            lowRiskPolicy,
          }),
        }
      );
      if (!res.ok) {
        setError(res.error || 'Could not update thresholds.');
        return;
      }
      setThresholdMessage('Risk thresholds updated and saved to SQLite.');
      fetchDashboard();
    } finally {
      setSavingThresholds(false);
    }
  };

  const filteredRecords = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    return data.recentRecords.filter((rec) => {
      if (riskFilter !== 'All' && rec.riskCategory !== riskFilter) return false;
      if (!q) return true;
      return (
        rec.sessionRef.toLowerCase().includes(q) ||
        rec.challengeType.toLowerCase().includes(q) ||
        rec.status.toLowerCase().includes(q)
      );
    });
  }, [data, riskFilter, searchQuery]);

  if (!session || session.role !== 'admin') {
    return (
      <div className="min-h-[calc(100vh-4rem)] bg-gradient-to-br from-[#F7F3FF] via-[#FDFBFF] to-[#FFF4EC]">
        <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
          <div className="rounded-xl border border-[#E5DCFA] bg-white p-8 text-center shadow-sm">
            <Lock className="mx-auto h-10 w-10 text-[#5B43D6]" />
            <h1 className="mt-4 text-xl font-bold text-[#1E1830]">
              Administrator Access Required
            </h1>
            <p className="mt-2 text-sm text-[#5E5475]">
              The analytics console and risk threshold controls are restricted to authenticated
              administrators. Sign in or complete first-run admin setup to view aggregated session
              telemetry.
            </p>
            <button
              type="button"
              onClick={onNavigateAccount}
              className="mt-6 rounded-lg bg-[#5B43D6] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#4932BD] transition-colors"
            >
              Go to Sign In / Admin Setup
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-gradient-to-br from-[#F7F3FF]/75 via-[#FDFBFF] to-[#FFF4EC]/75">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 space-y-8">
        {/* Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E6DDF7] pb-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#1E1830]">
              Raksha Cap Administrator Console
            </h1>
            <p className="mt-1 text-sm text-[#5E5475]">
              Aggregated SQLite verification telemetry, Random Forest classification analytics, and
              adaptive policy thresholds.
            </p>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={fetchDashboard}
            className="inline-flex items-center gap-2 rounded-lg border border-[#F2CEB8] bg-[#FFF5EE] px-4 py-2 text-sm font-medium text-[#3A2419] hover:bg-[#FFE9DB] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Telemetry</span>
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {error}
          </div>
        )}

        {!data && loading && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-28 rounded-xl border border-[#E5DCFA] bg-[#F7F3FF] animate-pulse" />
            ))}
          </div>
        )}

        {data && (
          <>
            {/* Model Provenance & Demonstration Disclosure */}
            <div className="rounded-xl border border-[#362C57] bg-[#1F1933] px-5 py-4 text-xs text-[#E8E1FA] flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
              <p>{data.modelInfo.datasetNote}</p>
              <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[#FDBA9B] shrink-0">
                <span>Trees: {data.modelInfo.treeCount}</span>
                <span aria-hidden="true">·</span>
                <span>Dataset rows: {data.modelInfo.sampleCount}</span>
                {data.modelInfo.holdoutAccuracy !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Synthetic holdout: {(data.modelInfo.holdoutAccuracy * 100).toFixed(1)}%
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* 4-Column KPI Grid alternating pastel Lavender & Peach washes */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-[#E5DCFA] bg-[#F7F3FF] p-5">
                <p className="text-xs font-medium text-[#5B43D6]">Total Verification Sessions</p>
                <p className="mt-2 font-mono text-3xl font-bold text-[#1E1830] tabular-nums">
                  {data.summary.totalSessions}
                </p>
              </div>
              <div className="rounded-xl border border-[#F5D8C6] bg-[#FFF5EE] p-5">
                <p className="text-xs font-medium text-[#B84F27]">Successful Verifications</p>
                <p className="mt-2 font-mono text-3xl font-bold text-[#1E1830] tabular-nums">
                  {data.summary.successfulVerifications}
                </p>
              </div>
              <div className="rounded-xl border border-[#E5DCFA] bg-[#F7F3FF] p-5">
                <p className="text-xs font-medium text-[#5B43D6]">Failed Attempts</p>
                <p className="mt-2 font-mono text-3xl font-bold text-[#8A4A12] tabular-nums">
                  {data.summary.failedAttempts}
                </p>
              </div>
              <div className="rounded-xl border border-[#F5D8C6] bg-[#FFF5EE] p-5">
                <p className="text-xs font-medium text-[#B84F27]">Detected Suspicious Sessions</p>
                <p className="mt-2 font-mono text-3xl font-bold text-[#B42336] tabular-nums">
                  {data.summary.suspiciousSessions}
                </p>
              </div>
            </div>

            {/* 4 Interactive Chart.js Visualizations */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-xl border border-[#E5DCFA] bg-white p-5">
                <h2 className="text-sm font-semibold text-[#1E1830]">Daily Verification Activity</h2>
                <div className="mt-4 h-64">
                  <canvas ref={dailyCanvasRef} />
                </div>
              </div>
              <div className="rounded-xl border border-[#F5D8C6] bg-white p-5">
                <h2 className="text-sm font-semibold text-[#1E1830]">Risk Category Distribution</h2>
                <div className="mt-4 h-64">
                  <canvas ref={riskCanvasRef} />
                </div>
              </div>
              <div className="rounded-xl border border-[#F5D8C6] bg-white p-5">
                <h2 className="text-sm font-semibold text-[#1E1830]">CAPTCHA Challenge Distribution</h2>
                <div className="mt-4 h-64">
                  <canvas ref={challengeCanvasRef} />
                </div>
              </div>
              <div className="rounded-xl border border-[#E5DCFA] bg-white p-5">
                <h2 className="text-sm font-semibold text-[#1E1830]">Human vs Bot Predictions</h2>
                <div className="mt-4 h-64">
                  <canvas ref={classCanvasRef} />
                </div>
              </div>
            </div>

            {/* Configurable Thresholds Panel */}
            <form
              onSubmit={handleSaveThresholds}
              className="rounded-xl border border-[#E5DCFA] bg-white p-6 space-y-5"
            >
              <div>
                <h2 className="text-base font-semibold text-[#1E1830]">
                  ML Risk Classification Thresholds
                </h2>
                <p className="mt-1 text-xs text-[#5E5475]">
                  Configure backend boundaries for Low, Medium, and High risk scoring (0.00–1.00).
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="low-max" className="block text-xs font-medium text-[#2A2146]">
                    Low Risk Upper Bound (Default 0.30)
                  </label>
                  <input
                    id="low-max"
                    type="number"
                    step="0.01"
                    min="0.05"
                    max="0.60"
                    value={lowMax}
                    onChange={(e) => setLowMax(e.target.value)}
                    className="mt-1.5 block w-full rounded-lg border border-[#DCD0F5] bg-[#FDFBFF] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="med-max" className="block text-xs font-medium text-[#2A2146]">
                    Medium Risk Upper Bound (Default 0.70)
                  </label>
                  <input
                    id="med-max"
                    type="number"
                    step="0.01"
                    min="0.35"
                    max="0.95"
                    value={mediumMax}
                    onChange={(e) => setMediumMax(e.target.value)}
                    className="mt-1.5 block w-full rounded-lg border border-[#DCD0F5] bg-[#FDFBFF] px-3 py-2 font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label htmlFor="low-policy" className="block text-xs font-medium text-[#2A2146]">
                    Low Risk Security Policy
                  </label>
                  <select
                    id="low-policy"
                    value={lowRiskPolicy}
                    onChange={(e) =>
                      setLowRiskPolicy(
                        e.target.value === 'auto_pass' ? 'auto_pass' : 'simple_challenge'
                      )
                    }
                    className="mt-1.5 block w-full rounded-lg border border-[#DCD0F5] bg-[#FDFBFF] px-3 py-2 text-sm text-[#1E1830]"
                  >
                    <option value="simple_challenge">Lightweight Arithmetic Check</option>
                    <option value="auto_pass">Immediate Automatic Pass</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="submit"
                  disabled={savingThresholds}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#5B43D6] px-4 py-2 text-sm font-semibold text-white hover:bg-[#4932BD] disabled:opacity-50"
                >
                  <Save className="h-4 w-4" />
                  <span>{savingThresholds ? 'Saving...' : 'Save Thresholds'}</span>
                </button>
                {thresholdMessage && (
                  <span className="text-xs font-medium text-emerald-700">{thresholdMessage}</span>
                )}
              </div>
            </form>

            {/* Aggregated Session Audit Table */}
            <div className="rounded-xl border border-[#E5DCFA] bg-white overflow-hidden">
              <div className="flex flex-col gap-3 border-b border-[#EFE8FC] p-5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-[#1E1830]">
                    Recent Verification Sessions
                  </h2>
                  <p className="text-xs text-[#5E5475]">
                    Anonymized session references only—no passwords or personal identifiers exposed.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[#7A6E94]" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter ref or type..."
                      aria-label="Filter recent sessions"
                      className="rounded-lg border border-[#DCD0F5] bg-[#FDFBFF] pl-8 pr-3 py-1.5 text-xs text-[#1E1830] focus:border-[#5B43D6] focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1 rounded-lg bg-[#F4EEFF] p-1">
                    {(['All', 'Low', 'Medium', 'High'] as const).map((level) => (
                      <button
                        key={level}
                        type="button"
                        onClick={() => setRiskFilter(level)}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                          riskFilter === level
                            ? 'bg-white text-[#1E1830] shadow-sm'
                            : 'text-[#5E5475] hover:text-[#1E1830]'
                        }`}
                      >
                        {level}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {filteredRecords.length === 0 ? (
                <div className="p-8 text-center text-sm text-[#5E5475]">
                  No verification records match the current filter.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[#EFE8FC] bg-[#FAF7FF] text-[#524968]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Session Ref</th>
                        <th className="px-4 py-3 font-semibold">Challenge</th>
                        <th className="px-4 py-3 font-semibold text-right">Risk Score</th>
                        <th className="px-4 py-3 font-semibold">Risk Tier</th>
                        <th className="px-4 py-3 font-semibold">Prediction</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 font-semibold">Origin</th>
                        <th className="px-4 py-3 font-semibold text-right">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F4EEFF]">
                      {filteredRecords.map((rec, idx) => (
                        <tr
                          key={`${rec.sessionRef}-${rec.createdAt}-${idx}`}
                          className="h-10 hover:bg-[#FFF9F5]"
                        >
                          <td className="px-4 py-2 font-mono text-[#1E1830]">{rec.sessionRef}</td>
                          <td className="px-4 py-2 text-[#423859]">{rec.challengeType}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums text-[#1E1830]">
                            {rec.riskScore.toFixed(2)}
                          </td>
                          <td className="px-4 py-2">
                            <span
                              className={`font-medium ${
                                rec.riskCategory === 'High'
                                  ? 'text-[#B42336]'
                                  : rec.riskCategory === 'Medium'
                                    ? 'text-[#B84F27]'
                                    : 'text-[#15803D]'
                              }`}
                            >
                              {rec.riskCategory}
                            </span>
                          </td>
                          <td className="px-4 py-2 text-[#423859]">{rec.predictedClass}</td>
                          <td className="px-4 py-2">
                            <span
                              className={`font-medium ${
                                rec.status === 'Passed' ? 'text-[#15803D]' : 'text-[#B42336]'
                              }`}
                            >
                              {rec.status}
                            </span>
                          </td>
                          <td className="px-4 py-2 text-[#6F638A]">
                            {rec.isDemoSeed ? 'Demo Seed' : 'Live Run'}
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums text-[#6F638A]">
                            {new Date(rec.createdAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

import { KeyRound, Lock, ShieldAlert, UserPlus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { ClientSessionState } from '../types.ts';
import { apiFetchJson } from '../utils/apiClient.ts';

interface AuthPageProps {
  hasAdmin: boolean;
  adminPasscodeConfigured: boolean;
  session: ClientSessionState | null;
  onSessionChange: (next: ClientSessionState) => void;
  onNavigateVerify: () => void;
  onNavigateAdmin: () => void;
}

type AuthTab = 'login' | 'register' | 'admin-setup';

interface AuthSuccessPayload {
  token: string;
  csrfToken: string;
  sessionId: string;
  user: {
    id: string;
    username: string;
    email: string;
    role: 'user' | 'admin';
  };
}

export function AuthPage({
  hasAdmin,
  adminPasscodeConfigured,
  session,
  onSessionChange,
  onNavigateVerify,
  onNavigateAdmin,
}: AuthPageProps) {
  const [tab, setTab] = useState<AuthTab>('login');
  const [identifier, setIdentifier] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passcode, setPasscode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const showAdminSetupTab = !hasAdmin || adminPasscodeConfigured;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setLoading(true);

    try {
      let endpoint = '/api/auth/login';
      let body: Record<string, string> = { identifier, password };

      if (tab === 'register') {
        endpoint = '/api/auth/register';
        body = { username, email, password };
      } else if (tab === 'admin-setup') {
        endpoint = '/api/auth/setup-admin';
        body = { username, email, password, passcode };
      }

      const res = await apiFetchJson<AuthSuccessPayload>(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok || !res.data) {
        setError(res.error || 'Authentication failed.');
        return;
      }

      const data = res.data;
      onSessionChange({
        token: data.token,
        csrfToken: data.csrfToken,
        sessionId: data.sessionId,
        role: data.user.role,
        username: data.user.username,
        authenticated: true,
      });

      setPassword('');
      setPasscode('');
      setSuccessMsg(
        data.user.role === 'admin'
          ? 'Signed in with Administrator privileges.'
          : `Signed in as ${data.user.username}.`
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-gradient-to-br from-[#F7F3FF] via-[#FDFBFF] to-[#FFF4EC]">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-lg rounded-xl border border-[#E5DCFA] bg-white p-6 sm:p-8 shadow-sm">
          <div className="border-b border-[#EFE8FC] pb-5">
            <h1 className="text-2xl font-bold tracking-tight text-[#1E1830]">
              Account &amp; Access Control
            </h1>
            <p className="mt-1.5 text-sm text-[#5E5475]">
              Passwords are hashed server-side with scrypt and are never tracked by behavioural
              listeners.
            </p>
          </div>

          {session?.authenticated && (
            <div className="mt-5 rounded-lg border border-[#E2D6F7] bg-[#F7F3FF] p-4 text-sm text-[#1E1830]">
              <p className="font-medium">
                Active Session: {session.username} ({session.role === 'admin' ? 'Administrator' : 'Standard User'})
              </p>
              <div className="mt-3 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={onNavigateVerify}
                  className="rounded-lg bg-[#5B43D6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4932BD]"
                >
                  Open Live Verification
                </button>
                {session.role === 'admin' && (
                  <button
                    type="button"
                    onClick={onNavigateAdmin}
                    className="rounded-lg border border-[#F2CEB8] bg-[#FFF5EE] px-4 py-2 text-xs font-semibold text-[#3A2419] hover:bg-[#FFE9DB]"
                  >
                    Open Admin Console
                  </button>
                )}
              </div>
            </div>
          )}

          {!hasAdmin && (
            <div className="mt-5 rounded-lg border border-[#F5D8C6] bg-[#FFF5EE] p-3.5 text-xs text-[#6B3219]">
              First-run setup: No administrator account exists yet. Use the{' '}
              <button
                type="button"
                onClick={() => {
                  setTab('admin-setup');
                  setError(null);
                }}
                className="font-semibold underline hover:text-[#421D0D]"
              >
                Admin Setup
              </button>{' '}
              tab to claim the initial administrator role.
            </div>
          )}

          {/* Segmented Tab Controls */}
          <div className="mt-6 flex items-center gap-1 rounded-lg bg-[#F4EEFF] p-1">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
                setSuccessMsg(null);
              }}
              className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === 'login'
                  ? 'bg-white text-[#1E1830] shadow-sm'
                  : 'text-[#5E5475] hover:text-[#1E1830]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError(null);
                setSuccessMsg(null);
              }}
              className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === 'register'
                  ? 'bg-white text-[#1E1830] shadow-sm'
                  : 'text-[#5E5475] hover:text-[#1E1830]'
              }`}
            >
              Register
            </button>
            {showAdminSetupTab && (
              <button
                type="button"
                onClick={() => {
                  setTab('admin-setup');
                  setError(null);
                  setSuccessMsg(null);
                }}
                className={`flex-1 rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  tab === 'admin-setup'
                    ? 'bg-white text-[#1E1830] shadow-sm'
                    : 'text-[#5E5475] hover:text-[#1E1830]'
                }`}
              >
                Admin Setup
              </button>
            )}
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {tab === 'login' ? (
              <div>
                <label htmlFor="auth-identifier" className="block text-sm font-medium text-[#2A2146]">
                  Username or Email
                </label>
                <input
                  id="auth-identifier"
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="analyst@example.com"
                  className="mt-1.5 block w-full rounded-lg border border-[#DCD0F5] bg-white px-3.5 py-2.5 text-sm text-[#1E1830] focus:border-[#5B43D6] focus:outline-none focus:ring-2 focus:ring-[#5B43D6]/20"
                />
              </div>
            ) : (
              <>
                <div>
                  <label htmlFor="auth-username" className="block text-sm font-medium text-[#2A2146]">
                    Username
                  </label>
                  <input
                    id="auth-username"
                    type="text"
                    required
                    minLength={3}
                    maxLength={32}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="sec_analyst"
                    className="mt-1.5 block w-full rounded-lg border border-[#DCD0F5] bg-white px-3.5 py-2.5 text-sm text-[#1E1830] focus:border-[#5B43D6] focus:outline-none focus:ring-2 focus:ring-[#5B43D6]/20"
                  />
                </div>
                <div>
                  <label htmlFor="auth-email" className="block text-sm font-medium text-[#2A2146]">
                    Email Address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="analyst@example.com"
                    className="mt-1.5 block w-full rounded-lg border border-[#DCD0F5] bg-white px-3.5 py-2.5 text-sm text-[#1E1830] focus:border-[#5B43D6] focus:outline-none focus:ring-2 focus:ring-[#5B43D6]/20"
                  />
                </div>
              </>
            )}

            <div>
              <label htmlFor="auth-password" className="block text-sm font-medium text-[#2A2146]">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={8}
                data-private="true"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="mt-1.5 block w-full rounded-lg border border-[#DCD0F5] bg-white px-3.5 py-2.5 text-sm text-[#1E1830] focus:border-[#5B43D6] focus:outline-none focus:ring-2 focus:ring-[#5B43D6]/20"
              />
            </div>

            {tab === 'admin-setup' && adminPasscodeConfigured && (
              <div>
                <label htmlFor="auth-passcode" className="block text-sm font-medium text-[#2A2146]">
                  Administrator Setup Passcode
                </label>
                <input
                  id="auth-passcode"
                  type="password"
                  required
                  data-private="true"
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="Enter your ADMIN_PASSCODE secret"
                  className="mt-1.5 block w-full rounded-lg border border-[#DCD0F5] bg-white px-3.5 py-2.5 text-sm text-[#1E1830] focus:border-[#5B43D6] focus:outline-none focus:ring-2 focus:ring-[#5B43D6]/20"
                />
                <p className="mt-1 text-xs text-[#5E5475]">
                  Must match the ADMIN_PASSCODE configured in Settings → Secrets.
                </p>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
              >
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                <span>{error}</span>
              </div>
            )}

            {successMsg && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                {successMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#2A2146] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#5B43D6] disabled:opacity-60 transition-colors"
            >
              {tab === 'login' && <Lock className="h-4 w-4" />}
              {tab === 'register' && <UserPlus className="h-4 w-4" />}
              {tab === 'admin-setup' && <KeyRound className="h-4 w-4" />}
              <span>
                {loading
                  ? 'Processing...'
                  : tab === 'login'
                    ? 'Sign In'
                    : tab === 'register'
                      ? 'Create Account'
                      : 'Claim Administrator Account'}
              </span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

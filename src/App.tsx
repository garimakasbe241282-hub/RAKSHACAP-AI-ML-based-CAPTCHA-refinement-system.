import { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AuthPage } from './components/AuthPage.tsx';
import { HomePage } from './components/HomePage.tsx';
import { Navbar } from './components/Navbar.tsx';
import { VerificationFlow } from './components/VerificationFlow.tsx';
import type { AppPage, ClientSessionState } from './types.ts';
import { apiFetchJson } from './utils/apiClient.ts';

export default function App() {
  const [page, setPage] = useState<AppPage>('overview');
  const [session, setSession] = useState<ClientSessionState | null>(null);
  const [hasAdmin, setHasAdmin] = useState(true);
  const [adminPasscodeConfigured, setAdminPasscodeConfigured] = useState(false);
  const [datasetNote, setDatasetNote] = useState(
    'Demonstration Mode: Random Forest calibrated on synthetic behavioral telemetry (ml/dataset.csv).'
  );

  const refreshBootstrapStatus = useCallback(async () => {
    const [statusRes, healthRes] = await Promise.all([
      apiFetchJson<{ hasAdmin?: boolean; adminPasscodeConfigured?: boolean }>('/api/session/status'),
      apiFetchJson<{ datasetNote?: string }>('/api/health'),
    ]);
    if (statusRes.ok && statusRes.data) {
      setHasAdmin(Boolean(statusRes.data.hasAdmin));
      setAdminPasscodeConfigured(Boolean(statusRes.data.adminPasscodeConfigured));
    }
    if (healthRes.ok && healthRes.data?.datasetNote) {
      setDatasetNote(healthRes.data.datasetNote);
    }
  }, []);

  useEffect(() => {
    refreshBootstrapStatus();
  }, [refreshBootstrapStatus]);

  const ensureSession = useCallback(async (): Promise<ClientSessionState> => {
    if (session?.token && session?.csrfToken) {
      return session;
    }
    const res = await apiFetchJson<{
      token: string;
      csrfToken: string;
      sessionId: string;
    }>('/api/session/init', { method: 'POST' });
    if (!res.ok || !res.data) {
      throw new Error(res.error || 'Could not initialize verification session.');
    }
    const next: ClientSessionState = {
      token: res.data.token,
      csrfToken: res.data.csrfToken,
      sessionId: res.data.sessionId,
      role: 'guest',
      username: null,
      authenticated: false,
    };
    setSession(next);
    return next;
  }, [session]);

  const handleSessionChange = (next: ClientSessionState) => {
    setSession(next);
    if (next.role === 'admin') {
      setHasAdmin(true);
    }
  };

  const handleLogout = async () => {
    if (session?.token && session?.csrfToken) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${session.token}`,
            'X-CSRF-Token': session.csrfToken,
          },
        });
      } catch {
        // Proceed with clearing in-memory session
      }
    }
    setSession(null);
    setPage('overview');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FDFBFF] text-[#1E1830]">
      <Navbar
        currentPage={page}
        onNavigate={setPage}
        session={session}
        onLogout={handleLogout}
      />

      <main className="flex-1">
        {page === 'overview' && (
          <HomePage onNavigate={setPage} datasetNote={datasetNote} />
        )}
        {page === 'verify' && (
          <VerificationFlow
            session={session}
            ensureSession={ensureSession}
            onNavigateAdmin={() => setPage('admin')}
          />
        )}
        {page === 'account' && (
          <AuthPage
            hasAdmin={hasAdmin}
            adminPasscodeConfigured={adminPasscodeConfigured}
            session={session}
            onSessionChange={handleSessionChange}
            onNavigateVerify={() => setPage('verify')}
            onNavigateAdmin={() => setPage('admin')}
          />
        )}
        {page === 'admin' && (
          <AdminDashboard
            session={session}
            onNavigateAccount={() => setPage('account')}
          />
        )}
      </main>
    </div>
  );
}

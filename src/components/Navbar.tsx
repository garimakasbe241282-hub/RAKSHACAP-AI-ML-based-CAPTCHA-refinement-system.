import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import type { AppPage, ClientSessionState } from '../types.ts';

interface NavbarProps {
  currentPage: AppPage;
  onNavigate: (page: AppPage) => void;
  session: ClientSessionState | null;
  onLogout: () => void;
}

export function Navbar({ currentPage, onNavigate, session, onLogout }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navItems: Array<{ id: AppPage; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'verify', label: 'Live Verification' },
    { id: 'admin', label: 'Admin Console' },
    { id: 'account', label: session?.authenticated ? session.username || 'Account' : 'Sign In' },
  ];

  const handleNav = (page: AppPage) => {
    onNavigate(page);
    setMobileOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#E6DDF7] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleNav('overview')}
          className="text-lg font-bold tracking-tight text-[#1E1830] whitespace-nowrap shrink-0 hover:text-[#5B43D6] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5B43D6]"
        >
          Raksha Cap
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
          {navItems.map((item) => {
            const active = currentPage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`text-sm font-medium whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#5B43D6] ${
                  active
                    ? 'border-[#5B43D6] text-[#1E1830]'
                    : 'border-transparent text-[#5E5475] hover:text-[#1E1830] hover:border-[#D6C8F7]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="hidden md:flex items-center shrink-0">
          {session?.authenticated ? (
            <button
              type="button"
              onClick={onLogout}
              className="rounded-lg border border-[#E2D6F7] bg-[#F8F5FF] px-4 py-2 text-sm font-medium text-[#2A2146] hover:bg-[#EFE8FF] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5B43D6]"
            >
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleNav('verify')}
              className="rounded-lg bg-[#2A2146] px-4 py-2 text-sm font-medium text-white hover:bg-[#5B43D6] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5B43D6]"
            >
              Get Started
            </button>
          )}
        </div>

        {/* Mobile menu trigger */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-expanded={mobileOpen}
          aria-label="Toggle navigation menu"
          className="md:hidden inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[#E2D6F7] text-[#2A2146] hover:bg-[#F8F5FF]"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-[#E6DDF7] bg-white px-4 py-4 space-y-2">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`block w-full text-left rounded-lg px-3 py-2.5 text-sm font-medium ${
                currentPage === item.id
                  ? 'bg-[#F4EEFF] text-[#1E1830]'
                  : 'text-[#5E5475] hover:bg-[#FFF6F0] hover:text-[#1E1830]'
              }`}
            >
              {item.label}
            </button>
          ))}
          <div className="pt-2 border-t border-[#EFE8FC]">
            {session?.authenticated ? (
              <button
                type="button"
                onClick={() => {
                  onLogout();
                  setMobileOpen(false);
                }}
                className="w-full rounded-lg border border-[#E2D6F7] bg-[#F8F5FF] px-4 py-2.5 text-sm font-medium text-[#2A2146]"
              >
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleNav('verify')}
                className="w-full rounded-lg bg-[#2A2146] px-4 py-2.5 text-sm font-medium text-white"
              >
                Get Started
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { AuthLinks, useAuth } from './auth/auth-session';
import { PwaSupport } from './pwa';

const themeEvent = 'krikbuzz:theme';
const displayTheme = () => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
function subscribeTheme(change: () => void) {
  window.addEventListener(themeEvent, change);
  return () => window.removeEventListener(themeEvent, change);
}

export function SiteShell({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient());
  const path = usePathname();
  const theme = useSyncExternalStore(subscribeTheme, displayTheme, () => 'dark');
  const admin = useAuth((state) => state.session?.user.role === 'admin');
  const authPage = path === '/login' || path === '/signup';

  return (
    <QueryClientProvider client={queryClient}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="site-header">
        <div className="site-header-inner">
          <Link href="/" className="wordmark" aria-label="Krikbuzz Live">
            <span className="brand-mark" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span>
              Krikbuzz<span className="brand-live"> Live</span>
            </span>
          </Link>
          {!authPage && (
            <nav className="site-nav" aria-label="Main navigation">
              <Link href="/" aria-current={path === '/' ? 'page' : undefined}>
                Home
              </Link>
              <Link href="/matches" aria-current={path.startsWith('/matches') ? 'page' : undefined}>
                Matches
              </Link>
              {admin && (
                <Link href="/admin" aria-current={path === '/admin' ? 'page' : undefined}>
                  Admin
                </Link>
              )}
            </nav>
          )}
          <div className="site-actions">
            <button
              type="button"
              className="theme-toggle"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={() => {
                const next = theme === 'dark' ? 'light' : 'dark';
                document.documentElement.dataset.theme = next;
                try {
                  window.localStorage.setItem('krikbuzz-theme', next);
                } catch {
                  /* Theme still changes in this tab. */
                }
                window.dispatchEvent(new Event(themeEvent));
              }}
            >
              <span aria-hidden="true">{theme === 'dark' ? '☼' : '☾'}</span>
            </button>
            {!authPage && <AuthLinks />}
          </div>
        </div>
      </header>
      <main id="main-content" tabIndex={-1} className="site-content">
        {children}
      </main>
      <PwaSupport />
    </QueryClientProvider>
  );
}

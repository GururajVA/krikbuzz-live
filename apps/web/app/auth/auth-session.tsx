'use client';

import type { AuthResponse } from '@krikbuzz/shared';
import Link from 'next/link';
import { useEffect } from 'react';
import { create } from 'zustand';

type AuthState = {
  session: AuthResponse | null;
  setSession: (session: AuthResponse | null) => void;
};

export const useAuth = create<AuthState>((set) => ({
  session: null,
  setSession: (session) => set({ session }),
}));

function expiresAt(token: string): number {
  try {
    const payload = token.split('.')[1];
    const claims: unknown = JSON.parse(
      atob(payload?.replaceAll('-', '+').replaceAll('_', '/') ?? ''),
    );
    if (
      typeof claims === 'object' &&
      claims !== null &&
      'exp' in claims &&
      typeof claims.exp === 'number'
    ) {
      return claims.exp * 1000;
    }
  } catch {
    // An unreadable expiry ends the local session.
  }
  return 0;
}

export function AuthSessionExpiry() {
  const session = useAuth((state) => state.session);

  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(
      () => {
        const current = useAuth.getState();
        if (current.session === session) current.setSession(null);
      },
      Math.max(0, expiresAt(session.token) - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [session]);

  return null;
}

export function AuthLinks() {
  const session = useAuth((state) => state.session);
  return (
    <nav className="auth-nav" aria-label="Account">
      {session ? (
        <Link href="/account">Account</Link>
      ) : (
        <>
          <Link href="/login">Log in</Link>
          <Link href="/signup">Sign up</Link>
        </>
      )}
    </nav>
  );
}

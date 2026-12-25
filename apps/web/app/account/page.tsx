'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { AuthFrame } from '../auth/auth-frame';
import { useAuth } from '../auth/auth-session';

export default function AccountPage() {
  const router = useRouter();
  const { session, setSession } = useAuth();

  useEffect(() => {
    if (!session) router.replace('/login');
  }, [router, session]);

  if (!session)
    return (
      <AuthFrame title="Account">
        <p role="status">Opening the login page…</p>
      </AuthFrame>
    );

  return (
    <AuthFrame title="Your account">
      <dl className="auth-details">
        <div>
          <dt>Name</dt>
          <dd>{session.user.name}</dd>
        </div>
        <div>
          <dt>Email</dt>
          <dd>{session.user.email}</dd>
        </div>
        <div>
          <dt>Role</dt>
          <dd>{session.user.role === 'admin' ? 'Admin' : 'Fan'}</dd>
        </div>
      </dl>
      <button type="button" className="auth-button" onClick={() => setSession(null)}>
        Log out
      </button>
    </AuthFrame>
  );
}

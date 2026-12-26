'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { DEMO_MATCH_PUBLIC_ID } from '@krikbuzz/shared';
import { AuthFrame } from '../auth/auth-frame';
import { useAuth } from '../auth/auth-session';
import { UserPredictionHistory } from '../prediction-panel';
import { WicketAlerts } from '../wicket-alerts';
import { matchesQuery } from '../api-client';

export default function AccountPage() {
  const router = useRouter();
  const { session, setSession } = useAuth();
  const [selected, setSelected] = useState<string>();
  const { data } = useQuery({ ...matchesQuery, enabled: !!session });
  const matches = data?.matches ?? [];
  const historyMatch =
    matches.find(({ id }) => id === selected)?.id ??
    matches.find(({ id }) => id === DEMO_MATCH_PUBLIC_ID)?.id ??
    matches[0]?.id ??
    DEMO_MATCH_PUBLIC_ID;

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
    <div className="page-width profile-page">
      <div className="page-heading">
        <h1>Your account</h1>
      </div>
      <div className="broadcast-grid profile-grid">
        <section className="panel profile-panel" aria-labelledby="profile-heading">
          <div className="panel-heading">
            <h2 id="profile-heading">Profile</h2>
          </div>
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
          <div className="profile-actions">
            <button type="button" className="button secondary" onClick={() => setSession(null)}>
              Log out
            </button>
            {session.user.role === 'admin' && (
              <Link className="button primary" href="/admin">
                Open admin dashboard
              </Link>
            )}
          </div>
        </section>
        <div className="broadcast-main">
          {matches.length > 1 && (
            <label className="prediction-target">
              History match
              <select value={historyMatch} onChange={(event) => setSelected(event.target.value)}>
                {matches.map(({ id, teams }) => (
                  <option key={id} value={id}>
                    {teams.map(({ name }) => name).join(' vs ') || id}
                  </option>
                ))}
              </select>
            </label>
          )}
          <UserPredictionHistory matchId={historyMatch} />
          <WicketAlerts matchId={historyMatch} />
        </div>
      </div>
    </div>
  );
}

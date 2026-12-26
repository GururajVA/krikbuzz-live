'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { currentUserResponseSchema, simulationResponseSchema } from '@krikbuzz/shared';
import Link from 'next/link';
import { useState } from 'react';
import { ApiRequestError, matchesQuery, matchEndpoint, requestApi } from '../api-client';
import { useAuth } from '../auth/auth-session';
import { MatchServiceStatus } from '../match-service-status';
import { PanelError, PanelSkeleton } from '../panel-state';

export default function AdminPage() {
  const session = useAuth((state) => state.session);
  return (
    <div className="page-width admin-page">
      <div className="page-heading">
        <h1>Admin dashboard</h1>
      </div>
      {session ? (
        <AdminAccess key={session.user.id} userId={session.user.id} token={session.token} />
      ) : (
        <section className="panel access-state">
          <h2>Admin sign-in required</h2>
          <p>Log in with an admin account to manage the simulator.</p>
          <Link className="button primary" href="/login">
            Log in
          </Link>
        </section>
      )}
    </div>
  );
}

function AdminAccess({ token, userId }: { token: string; userId: string }) {
  const access = useQuery({
    queryKey: ['admin-access', userId],
    queryFn: ({ signal }) =>
      requestApi('/api/auth/me', currentUserResponseSchema, {
        signal,
        headers: { Authorization: `Bearer ${token}` },
      }),
    gcTime: 0,
    staleTime: 0,
    retry: false,
    refetchInterval: 30_000,
  });

  if (access.isPending)
    return (
      <div className="panel">
        <PanelSkeleton label="Verifying admin access" />
      </div>
    );
  if (access.isError) {
    if (access.error instanceof ApiRequestError && access.error.status === 401)
      return (
        <div className="panel access-state">
          <h2>Session expired</h2>
          <Link className="button primary" href="/login">
            Log in again
          </Link>
        </div>
      );
    return (
      <PanelError message="Could not verify your access." retry={() => void access.refetch()} />
    );
  }
  if (access.data.user.role !== 'admin')
    return (
      <div className="panel access-state">
        <h2>Admin access required</h2>
        <p>Your account cannot manage the simulator.</p>
        <Link href="/account" className="button secondary">
          Back to account
        </Link>
      </div>
    );
  return <AdminMatches token={token} />;
}

function AdminMatches({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const matches = useQuery({ ...matchesQuery, refetchInterval: 5_000 });
  const [choice, setChoice] = useState<string>();
  const selected =
    matches.data?.matches.find(({ id }) => id === choice) ?? matches.data?.matches[0];
  const command = useMutation({
    mutationFn: (id: string) =>
      requestApi(`${matchEndpoint(id)}/simulate`, simulationResponseSchema, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: matchesQuery.queryKey });
    },
  });
  return (
    <div className="broadcast-grid">
      <section className="panel admin-controls" aria-labelledby="simulate-heading">
        <div className="panel-heading">
          <h2 id="simulate-heading">Match simulator</h2>
        </div>
        <p>Request one due delivery. The scheduler continues running in the background.</p>
        {matches.isPending && <PanelSkeleton label="Loading matches" />}
        {matches.isError && !selected && (
          <PanelError
            message="The match list is unavailable."
            retry={() => void matches.refetch()}
          />
        )}
        {matches.isSuccess && !selected && (
          <p className="empty-copy">There are no matches to manage.</p>
        )}
        {selected && (
          <>
            <label className="prediction-target">
              Match
              <select
                value={selected.id}
                onChange={(event) => {
                  setChoice(event.target.value);
                  command.reset();
                }}
                disabled={command.isPending}
              >
                {matches.data?.matches.map((match) => (
                  <option key={match.id} value={match.id}>
                    {match.teams.map(({ name }) => name).join(' vs ') || match.id}
                  </option>
                ))}
              </select>
            </label>
            <dl className="admin-details">
              <div>
                <dt>Match ID</dt>
                <dd>{selected.id}</dd>
              </div>
              <div>
                <dt>Latest delivery</dt>
                <dd>{selected.latestBall?.seq ?? 'Awaiting play'}</dd>
              </div>
              <div>
                <dt>Next due time</dt>
                <dd>
                  {selected.nextDeliveryAt ? (
                    <time dateTime={selected.nextDeliveryAt}>
                      {selected.nextDeliveryAt.slice(11, 19)} UTC
                    </time>
                  ) : (
                    'Pending'
                  )}
                </dd>
              </div>
            </dl>
            <button
              className="button primary"
              type="button"
              onClick={() => command.mutate(selected.id)}
              disabled={command.isPending}
            >
              {command.isPending ? 'Requesting…' : 'Request due delivery'}
            </button>
          </>
        )}
        {command.isError && (
          <p role="alert" className="inline-error">
            {command.error instanceof ApiRequestError
              ? command.error.message
              : 'The delivery request failed. Try again.'}
          </p>
        )}
        {command.data && (
          <p role="status" className="admin-result">
            {command.data.ball
              ? `Delivery ${command.data.ball.seq} committed.`
              : 'No delivery was due. The scheduler retains control.'}
          </p>
        )}
      </section>
      <aside className="broadcast-rail" aria-label="Service health">
        <MatchServiceStatus />
        {selected && (
          <Link className="button secondary" href={`/matches/${encodeURIComponent(selected.id)}`}>
            Open match centre
          </Link>
        )}
      </aside>
    </div>
  );
}

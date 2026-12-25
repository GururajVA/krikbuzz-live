'use client';

import { useEffect, useState } from 'react';

type HealthState = 'checking' | 'available' | 'unavailable';

const statusLabel: Record<HealthState, string> = {
  checking: 'Checking API connection',
  available: 'API reachable',
  unavailable: 'API unavailable',
};

export function MatchServiceStatus() {
  const [state, setState] = useState<HealthState>('checking');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();

    async function checkStatus() {
      try {
        const result = await fetch('/api/health', {
          cache: 'no-store',
          signal: request.signal,
        });

        if (!request.signal.aborted) {
          setState(result.ok ? 'available' : 'unavailable');
        }
      } catch {
        if (!request.signal.aborted) {
          setState('unavailable');
        }
      }
    }

    void checkStatus();
    return () => request.abort();
  }, [attempt]);

  function checkAgain() {
    setState('checking');
    setAttempt((previous) => previous + 1);
  }

  return (
    <section aria-labelledby="match-service-heading" className="service-card">
      <div>
        <h2 id="match-service-heading" className="service-label">
          Match service
        </h2>
        <p className="service-status" role="status">
          <span aria-hidden="true" className="status-light" data-state={state} />
          {statusLabel[state]}
        </p>
      </div>
      <button
        className="recheck-button"
        disabled={state === 'checking'}
        onClick={checkAgain}
        type="button"
      >
        Check again
      </button>
    </section>
  );
}

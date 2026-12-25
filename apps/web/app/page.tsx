import { AuthLinks } from './auth/auth-session';
import { MatchScoreboard } from './match-scoreboard';
import { MatchServiceStatus } from './match-service-status';

export default function MatchCentrePage() {
  return (
    <div className="site-shell">
      <header className="site-header">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="brand-mark">
            <span />
            <span />
            <span />
          </span>
          <span className="text-xl font-bold tracking-tight">Krikbuzz Live</span>
        </div>
        <AuthLinks />
      </header>

      <main className="mx-auto w-full max-w-5xl px-5 pb-12 pt-8 sm:px-8 sm:pt-12">
        <section aria-labelledby="match-centre-heading" className="match-board">
          <div aria-hidden="true" className="field-mark">
            <div className="field-boundary">
              <div className="field-pitch" />
            </div>
          </div>

          <div className="relative flex flex-col gap-7 p-5 sm:p-10 lg:p-12">
            <div>
              <p className="match-label">Demo cricket</p>
              <h1 id="match-centre-heading" className="match-title">
                Match centre
              </h1>
            </div>

            <MatchScoreboard />
            <MatchServiceStatus />
          </div>
        </section>
      </main>
    </div>
  );
}

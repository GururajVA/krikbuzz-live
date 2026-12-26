import { publicSocketOrigin } from './match-config';
import { MatchScoreboard } from './match-scoreboard';
import { MatchServiceStatus } from './match-service-status';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  return (
    <>
      <MatchScoreboard wsOrigin={publicSocketOrigin()} />
      <footer className="page-width site-footer">
        <MatchServiceStatus />
      </footer>
    </>
  );
}

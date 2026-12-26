const value = (id) => document.getElementById(id);
function getSnapshot() {
  try {
    const records = JSON.parse(localStorage.getItem('krikbuzz:public-scores:v1') ?? '[]');
    const id = /^\/matches\/([a-zA-Z0-9_-]{1,80})(?:\/|$)/.exec(location.pathname)?.[1];
    const record = id
      ? records.find((match) => match.id === id)
      : (records.find((match) => match.id === 'demo') ?? records[0]);
    const ball = record?.latestBall;
    if (
      !ball ||
      ball.matchId !== record.id ||
      !Number.isSafeInteger(ball.seq) ||
      !Number.isFinite(Date.parse(ball.occurredAt))
    )
      return;
    if (
      !Array.isArray(record.teams) ||
      !Array.isArray(ball.scorecard?.batters) ||
      !Array.isArray(ball.scorecard?.bowlers) ||
      !ball.innings
    )
      return;
    return record;
  } catch {
    return;
  }
}

function textNode(element, text) {
  const child = document.createElement(element);
  child.textContent = text;
  return child;
}

function table(caption, labels, data) {
  const table = document.createElement('table');
  table.append(textNode('caption', caption));
  const head = table.createTHead().insertRow();
  for (const label of labels) {
    const column = textNode('th', label);
    column.scope = 'col';
    head.append(column);
  }
  const body = table.createTBody();
  for (const [first, ...rest] of data) {
    const row = body.insertRow();
    const name = textNode('th', first);
    name.scope = 'row';
    row.append(name, ...rest.map((cell) => textNode('td', cell)));
  }
  return table;
}

const match = getSnapshot();
if (match) {
  const { innings, firstInnings, scorecard, seq, occurredAt } = match.latestBall;
  const bySide = (side) => match.teams.find((team) => team.side === side)?.name ?? 'Batting side';
  value('fixture').textContent = match.teams.map(({ name }) => name).join(' vs ');
  for (const score of firstInnings ? [firstInnings, innings] : [innings]) {
    value('totals').append(
      textNode(
        'p',
        `${bySide(score.battingSide)} ${score.runs}/${score.wickets} (${score.overs} overs)`,
      ),
    );
  }
  const time = textNode('time', new Date(occurredAt).toLocaleString());
  time.dateTime = occurredAt;
  value('updated').append('Last updated ', time, ` · Delivery ${seq}`);
  const extras = Object.values(scorecard.extras ?? {}).reduce((sum, amount) => sum + amount, 0);
  const target = scorecard.target === null ? '' : ` · Target ${scorecard.target}`;
  value('details').textContent = `Innings ${innings.number} · Extras ${extras}${target}`;
  const appeared = new Set((scorecard.partnerships ?? []).flatMap(({ batterIds }) => batterIds));
  value('tables').append(
    table(
      'Batting',
      ['Batter', 'R', 'B', '4s', '6s'],
      scorecard.batters
        .filter((batter) => appeared.has(batter.id))
        .map((batter) => [batter.name, batter.runs, batter.balls, batter.fours, batter.sixes]),
    ),
    table(
      'Bowling',
      ['Bowler', 'O', 'R', 'W'],
      scorecard.bowlers
        .filter((bowler) => bowler.legalBalls || bowler.runs || bowler.wickets)
        .map((bowler) => [
          bowler.name,
          `${Math.floor(bowler.legalBalls / 6)}.${bowler.legalBalls % 6}`,
          bowler.runs,
          bowler.wickets,
        ]),
    ),
  );
  value('saved-score').dataset.sequence = String(seq);
  value('empty-score').hidden = true;
  value('saved-score').hidden = false;
}

let checking = false;
async function recover() {
  if (checking) return;
  checking = true;
  const controller = new AbortController();
  const deadline = window.setTimeout(() => controller.abort(), 3_000);
  try {
    const response = await fetch('/api/health', {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (response.ok) {
      value('recovery').textContent = 'Connection restored. Opening the live score…';
      if (location.pathname === '/offline.html')
        location.replace(match ? `/matches/${encodeURIComponent(match.id)}` : '/');
      else location.reload();
      return;
    }
  } catch {
    /* Keep the saved score visible. */
  } finally {
    window.clearTimeout(deadline);
  }
  checking = false;
  value('recovery').textContent =
    'Still offline. The match will reopen when the connection returns.';
}
value('retry').addEventListener('click', recover);
window.addEventListener('online', recover);
window.setInterval(() => {
  if (navigator.onLine) void recover();
}, 5_000);

import { randomUUID } from 'node:crypto';
import { formatOvers, type DeliveryOutcome } from '@krikbuzz/shared';
import { expect, test } from 'vitest';
import { generateDelivery } from '../src/matches/generator.js';
import { applyDelivery, inningsCard, matchResult, startInnings } from '../src/matches/scoring.js';

const roster = (length: number) =>
  Array.from({ length }, (_, index) => ({ id: randomUUID(), name: `Player ${index + 1}` }));
const batting = roster(11);
const bowling = roster(5);
const fresh = (target: number | null = null) => startInnings(batting, bowling, target);
const dot: DeliveryOutcome = {
  kind: 'legal',
  source: 'bat',
  runningRuns: 0,
  boundary: 0,
  dismissal: null,
};

test('scores a legal dot and both boundaries with batter, bowler and partnership figures', () => {
  let state = fresh();
  for (const boundary of [0, 4, 6] as const)
    ({ state } = applyDelivery(state, { ...dot, boundary }));
  expect(state).toMatchObject({ runs: 10, legalBalls: 3, strikerId: batting[0]?.id });
  expect(state.batters[0]).toMatchObject({ runs: 10, balls: 3, fours: 1, sixes: 1 });
  expect(state.bowlers[0]).toMatchObject({ legalBalls: 3, runs: 10, wickets: 0 });
  expect(state.partnerships).toMatchObject([{ runs: 10, legalBalls: 3 }]);
  expect(inningsCard(state).currentRunRate).toBe(20);
  expect(formatOvers(10)).toBe('1.4');
});

test('counts wides, no-balls and byes with separate laws for balls faced, extras and strike', () => {
  let state = fresh();
  ({ state } = applyDelivery(state, { ...dot, kind: 'wide', runningRuns: 1 }));
  expect(state).toMatchObject({ runs: 2, legalBalls: 0, strikerId: batting[1]?.id });
  expect(inningsCard(state).currentRunRate).toBeNull();
  ({ state } = applyDelivery(state, { ...dot, kind: 'no_ball', boundary: 4 }));
  expect(state).toMatchObject({ runs: 7, legalBalls: 0, freeHit: true });
  expect(state.batters[1]).toMatchObject({ runs: 4, balls: 1, fours: 1 });
  ({ state } = applyDelivery(state, { ...dot, kind: 'wide' }));
  expect(state.freeHit).toBe(true);
  ({ state } = applyDelivery(state, { ...dot, source: 'bye', runningRuns: 2 }));
  expect(state).toMatchObject({
    runs: 10,
    legalBalls: 1,
    freeHit: false,
    extras: { wides: 3, noBalls: 1, byes: 2 },
  });
  expect(state.bowlers[0]).toMatchObject({ runs: 8, legalBalls: 1 });
});

test('combines strike changes at the ends of overs and rotates to the next bowler', () => {
  let state = fresh();
  for (let i = 0; i < 5; i++) ({ state } = applyDelivery(state, dot));
  ({ state } = applyDelivery(state, { ...dot, kind: 'wide' }));
  expect(state.legalBalls).toBe(5);
  const sixth = applyDelivery(state, { ...dot, runningRuns: 1 });
  expect(sixth.ball).toMatchObject({ over: 1, legalBallInOver: 6, bowlerId: bowling[0]?.id });
  expect(sixth.state.strikerId).toBe(batting[0]?.id);
  expect(applyDelivery(sixth.state, dot).ball).toMatchObject({
    over: 2,
    legalBallInOver: 1,
    bowlerId: bowling[1]?.id,
  });
});

test('replaces a dismissed batter and gives the bowler no wicket for a run out on a free hit', () => {
  let state = fresh();
  const striker = state.strikerId!;
  ({ state } = applyDelivery(state, {
    ...dot,
    dismissal: { kind: 'bowled', batterId: striker, fielderId: null },
  }));
  expect(state).toMatchObject({ wickets: 1, strikerId: batting[2]?.id });
  expect(state.batters[0]?.dismissal).toBe('bowled');
  expect(state.bowlers[0]?.wickets).toBe(1);
  expect(state.partnerships).toHaveLength(2);

  const out = state.strikerId!;
  ({ state } = applyDelivery(state, { ...dot, kind: 'no_ball' }));
  expect(() =>
    applyDelivery(state, { ...dot, dismissal: { kind: 'lbw', batterId: out, fielderId: null } }),
  ).toThrow('Invalid dismissal');
  ({ state } = applyDelivery(state, {
    ...dot,
    runningRuns: 1,
    dismissal: { kind: 'run_out', batterId: out, fielderId: bowling[0]!.id },
  }));
  expect(state).toMatchObject({
    wickets: 2,
    runs: 2,
    strikerId: batting[1]?.id,
    nonStrikerId: batting[3]?.id,
  });
  expect(state.bowlers[0]?.wickets).toBe(1);
});

test('completes an innings at the twentieth over or the tenth wicket', () => {
  let state = fresh();
  for (let i = 0; i < 120; i++) ({ state } = applyDelivery(state, dot));
  expect(state).toMatchObject({ legalBalls: 120, endReason: 'overs', strikerId: null });
  expect(state.bowlers.every((bowler) => bowler.legalBalls === 24)).toBe(true);
  expect(() => applyDelivery(state, dot)).toThrow('active innings');

  state = fresh();
  for (let i = 0; i < 10; i++)
    ({ state } = applyDelivery(state, {
      ...dot,
      dismissal: { kind: 'bowled', batterId: state.strikerId!, fielderId: null },
    }));
  expect(state).toMatchObject({ wickets: 10, legalBalls: 10, endReason: 'all_out' });
});

test('ends a chase on the winning extra or a boundary and calculates required rates and results', () => {
  const start = fresh(1);
  expect(inningsCard(start).requiredRunRate).toBe(0.05);
  const { state, ball } = applyDelivery(start, { ...dot, kind: 'no_ball', boundary: 6 });
  expect(ball).toMatchObject({ boundary: 0, runs: 1, batterRuns: 0 });
  expect(state).toMatchObject({ endReason: 'target', legalBalls: 0, runs: 1, freeHit: false });
  expect(inningsCard(state).requiredRunRate).toBeNull();
  expect(matchResult(state, 'AWAY')).toEqual({ kind: 'wickets', winner: 'AWAY', margin: 10 });
  const boundary = applyDelivery(fresh(2), { ...dot, boundary: 4 });
  expect(boundary.state).toMatchObject({ endReason: 'target', legalBalls: 1, runs: 4 });
  const lost = { ...fresh(121), runs: 120, endReason: 'overs' } as const;
  expect(matchResult(lost, 'AWAY')).toEqual({ kind: 'tie' });
  expect(matchResult({ ...lost, runs: 115 }, 'AWAY')).toEqual({
    kind: 'runs',
    winner: 'HOME',
    margin: 5,
  });
});

test('generates identical, varied outcomes for the same seed and attempt positions', () => {
  const innings = fresh();
  const sequence = (seed: bigint) =>
    Array.from({ length: 200 }, (_, attempts) =>
      generateDelivery({
        seed,
        inningsNumber: 1,
        state: { ...innings, attempts },
        fielderIds: bowling.map(({ id }) => id),
      }),
    );
  expect(sequence(17n)).toEqual(sequence(17n));
  expect(sequence(17n)).not.toEqual(sequence(18n));
  expect(new Set(sequence(17n).map(({ kind }) => kind))).toEqual(
    new Set(['legal', 'wide', 'no_ball']),
  );
});

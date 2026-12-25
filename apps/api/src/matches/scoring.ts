import {
  INNINGS_BALL_LIMIT,
  runRate,
  type BallEvent,
  type BallFacts,
  type DeliveryOutcome,
  type InningsState,
  type MatchResult,
  type TeamSide,
} from '@krikbuzz/shared';

type Player = { id: string; name: string };
const emptyExtras = () => ({ wides: 0, noBalls: 0, byes: 0, legByes: 0 });

export function startInnings(
  batting: Player[],
  bowling: Player[],
  target: number | null,
): InningsState {
  const [striker, nonStriker] = batting;
  if (!striker || !nonStriker || batting.length !== 11 || bowling.length !== 5) {
    throw new Error('An innings requires eleven batters and five bowlers.');
  }
  return {
    attempts: 0,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    target,
    endReason: null,
    extras: emptyExtras(),
    strikerId: striker.id,
    nonStrikerId: nonStriker.id,
    freeHit: false,
    batters: batting.map((player) => ({
      ...player,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      dismissal: null,
    })),
    bowlers: bowling.map((player) => ({
      ...player,
      runs: 0,
      legalBalls: 0,
      wickets: 0,
      wides: 0,
      noBalls: 0,
    })),
    partnerships: [{ batterIds: [striker.id, nonStriker.id], runs: 0, legalBalls: 0 }],
    recent: [],
  };
}

function scoring(outcome: DeliveryOutcome) {
  const extras = emptyExtras();
  if (outcome.kind === 'wide') extras.wides = 1 + outcome.runningRuns;
  if (outcome.kind === 'no_ball') extras.noBalls = 1;
  if (outcome.source === 'bye') extras.byes = outcome.runningRuns;
  if (outcome.source === 'leg_bye') extras.legByes = outcome.runningRuns;
  const batterRuns =
    outcome.kind !== 'wide' && outcome.source === 'bat'
      ? outcome.runningRuns + outcome.boundary
      : 0;
  return {
    extras,
    batterRuns,
    runs: batterRuns + extras.wides + extras.noBalls + extras.byes + extras.legByes,
  };
}

export function applyDelivery(previous: InningsState, candidate: DeliveryOutcome) {
  const state = structuredClone(previous);
  const { strikerId, nonStrikerId, freeHit } = state;
  const overIndex = Math.floor(state.legalBalls / 6);
  const bowler = state.bowlers[overIndex % state.bowlers.length];
  const striker = state.batters.find((player) => player.id === strikerId);
  const partnership = state.partnerships.at(-1);
  if (state.endReason || !strikerId || !nonStrikerId || !bowler || !striker || !partnership) {
    throw new Error('Delivery requires an active innings.');
  }

  const legal = candidate.kind === 'legal';
  if (
    (candidate.kind === 'wide' && candidate.source !== 'bat') ||
    (candidate.boundary !== 0 &&
      (candidate.kind === 'wide' ||
        candidate.source !== 'bat' ||
        candidate.runningRuns !== 0 ||
        candidate.dismissal))
  )
    throw new Error('Invalid delivery scoring combination.');

  const needed = state.target === null ? Infinity : state.target - state.runs;
  const proposed = scoring(candidate);
  const outcome = { ...candidate };
  if (proposed.runs >= needed) {
    outcome.dismissal = null;
    const penalty = legal ? 0 : 1;
    if (needed <= penalty) outcome.boundary = 0;
    outcome.runningRuns = Math.min(outcome.runningRuns, Math.max(0, needed - penalty));
  }

  const { extras, batterRuns, runs } = scoring(outcome);
  const wicket = outcome.dismissal;
  const bowlerWicket = wicket !== null && wicket.kind !== 'run_out';
  if (
    wicket &&
    ((wicket.batterId !== strikerId && wicket.batterId !== nonStrikerId) ||
      (bowlerWicket && (!legal || freeHit || runs !== 0 || wicket.batterId !== strikerId)) ||
      Boolean(wicket.fielderId) !== (wicket.kind === 'caught' || wicket.kind === 'run_out'))
  )
    throw new Error('Invalid dismissal for current delivery.');

  const ball: BallFacts = {
    ...outcome,
    attempt: state.attempts + 1,
    over: overIndex + 1,
    legalBallInOver: (state.legalBalls % 6) + Number(legal),
    strikerId,
    nonStrikerId,
    bowlerId: bowler.id,
    runs,
    batterRuns,
    extras,
    freeHit,
  };
  state.attempts = ball.attempt;
  state.legalBalls += Number(legal);
  state.runs += runs;
  state.wickets += Number(wicket !== null);
  state.extras.wides += extras.wides;
  state.extras.noBalls += extras.noBalls;
  state.extras.byes += extras.byes;
  state.extras.legByes += extras.legByes;
  striker.balls += Number(outcome.kind !== 'wide');
  striker.runs += batterRuns;
  striker.fours += Number(outcome.boundary === 4);
  striker.sixes += Number(outcome.boundary === 6);
  bowler.legalBalls += Number(legal);
  bowler.runs += batterRuns + extras.wides + extras.noBalls;
  bowler.wickets += Number(bowlerWicket);
  bowler.wides += extras.wides;
  bowler.noBalls += extras.noBalls;
  partnership.runs += runs;
  partnership.legalBalls += Number(legal);
  state.recent = [...state.recent.slice(-7), ball];

  if (state.target !== null && state.runs >= state.target) state.endReason = 'target';
  else if (state.wickets === 10) state.endReason = 'all_out';
  else if (state.legalBalls === INNINGS_BALL_LIMIT) state.endReason = 'overs';

  if (outcome.runningRuns % 2 === 1) {
    [state.strikerId, state.nonStrikerId] = [nonStrikerId, strikerId];
  }
  if (wicket) {
    const dismissed = state.batters.find((player) => player.id === wicket.batterId);
    if (!dismissed) throw new Error('Dismissed player must belong to the batting side.');
    dismissed.dismissal = wicket.kind;
    const next = state.batters[state.wickets + 1];
    if (!state.endReason && next && state.strikerId && state.nonStrikerId) {
      if (state.strikerId === wicket.batterId) state.strikerId = next.id;
      else state.nonStrikerId = next.id;
      state.partnerships.push({
        batterIds: [state.strikerId, state.nonStrikerId],
        runs: 0,
        legalBalls: 0,
      });
    }
  }
  if (state.endReason) {
    state.strikerId = null;
    state.nonStrikerId = null;
  } else if (legal && state.legalBalls % 6 === 0) {
    [state.strikerId, state.nonStrikerId] = [state.nonStrikerId, state.strikerId];
  }
  state.freeHit = !state.endReason && !legal && (freeHit || outcome.kind === 'no_ball');
  return { state, ball };
}

export function otherSide(side: TeamSide): TeamSide {
  return side === 'HOME' ? 'AWAY' : 'HOME';
}

export function inningsCard(state: InningsState): BallEvent['scorecard'] {
  return {
    ...state,
    currentRunRate: runRate(state.runs, state.legalBalls),
    requiredRunRate:
      state.target === null || state.endReason
        ? null
        : runRate(state.target - state.runs, INNINGS_BALL_LIMIT - state.legalBalls),
  };
}

export function matchResult(chase: InningsState, battingSide: TeamSide): MatchResult | null {
  if (!chase.endReason || chase.target === null) return null;
  if (chase.endReason === 'target')
    return { kind: 'wickets', winner: battingSide, margin: 10 - chase.wickets };
  const difference = chase.target - 1 - chase.runs;
  return difference === 0
    ? { kind: 'tie' }
    : { kind: 'runs', winner: otherSide(battingSide), margin: difference };
}

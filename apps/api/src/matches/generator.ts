import { createHash } from 'node:crypto';
import type { DeliveryOutcome, InningsState } from '@krikbuzz/shared';

export type GeneratorInput = {
  seed: bigint;
  inningsNumber: 1 | 2;
  state: InningsState;
  fielderIds: readonly string[];
};

export function generateDelivery({
  seed,
  inningsNumber,
  state,
  fielderIds,
}: GeneratorInput): DeliveryOutcome {
  const random = createHash('sha256')
    .update(`${seed}/${inningsNumber}/${state.attempts + 1}`)
    .digest();
  const roll = random.readUInt32BE() % 1000;
  const fielder = fielderIds[random.readUInt8(4) % fielderIds.length];
  const running = random.readUInt8(5);
  const ball: DeliveryOutcome = {
    kind: 'legal',
    runningRuns: 0,
    source: 'bat',
    boundary: 0,
    dismissal: null,
  };

  if (roll < 29) {
    ball.kind = 'wide';
    ball.runningRuns = Number(running < 22);
  } else if (roll < 43) {
    ball.kind = 'no_ball';
    if (running < 35) ball.boundary = 4;
    else ball.runningRuns = Number(running < 165);
  } else if (roll < 66) {
    ball.source = running % 2 ? 'bye' : 'leg_bye';
    ball.runningRuns = running < 232 ? 1 : 2;
  } else if (roll < 104 && !state.freeHit && state.strikerId) {
    const kind = running < 128 && fielder ? 'caught' : running < 202 ? 'bowled' : 'lbw';
    ball.dismissal = {
      kind,
      batterId: state.strikerId,
      fielderId: kind === 'caught' && fielder ? fielder : null,
    };
  } else if (roll < 115 && roll >= 104 && fielder && state.strikerId && state.nonStrikerId) {
    ball.runningRuns = Number(running < 170);
    ball.dismissal = {
      kind: 'run_out',
      batterId: running % 2 ? state.strikerId : state.nonStrikerId,
      fielderId: fielder,
    };
  } else if (roll >= 409 && roll < 727) ball.runningRuns = 1;
  else if (roll >= 727 && roll < 833) ball.runningRuns = 2;
  else if (roll >= 833 && roll < 853) ball.runningRuns = 3;
  else if (roll >= 853 && roll < 957) ball.boundary = 4;
  else if (roll >= 957) ball.boundary = 6;

  return ball;
}

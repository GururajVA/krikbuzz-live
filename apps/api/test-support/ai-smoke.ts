import { randomUUID } from 'node:crypto';
import { formatOvers, type BallEvent } from '@krikbuzz/shared';
import { answerMatch } from '../src/ai/answer.js';
import { planCommentaryBatch, planSummary } from '../src/ai/editorial.js';
import { createAIProvider } from '../src/ai/provider.js';
import { createAIRunner, type AIRunner } from '../src/ai/runtime.js';
import { applyDelivery, startInnings } from '../src/matches/scoring.js';
import { readProviderEnvironment } from '../src/platform/env.js';
import { createLogger } from '../src/platform/logger.js';

async function smoke() {
  const env = readProviderEnvironment();
  const provider = createAIProvider(env);
  if (!provider) {
    console.error(
      'Live AI smoke skipped. Set AI_PROVIDER and the selected provider key privately.',
    );
    process.exitCode = 2;
    return;
  }
  const logger = createLogger('ai-smoke', 'warn');
  const run = createAIRunner(provider, logger, env.AI_TIMEOUT_MS, 1, async () => true);
  const batters = Array.from({ length: 11 }, (_, index) => ({
    id: randomUUID(),
    name: `Test Batter ${index + 1}`,
  }));
  const bowlers = Array.from({ length: 5 }, (_, index) => ({
    id: randomUUID(),
    name: `Test Bowler ${index + 1}`,
  }));
  const input = startInnings(batters, bowlers, 5);
  const result = applyDelivery(input, {
    boundary: 6,
    kind: 'legal',
    runningRuns: 0,
    source: 'bat',
    dismissal: null,
  });
  const inningsId = randomUUID();
  const ball: BallEvent = {
    matchId: 'smoke',
    seq: 1,
    cycleId: randomUUID(),
    inningsId,
    occurredAt: new Date().toISOString(),
    delivery: result.ball,
    innings: {
      id: inningsId,
      number: 2,
      battingSide: 'HOME',
      runs: result.state.runs,
      wickets: 0,
      legalBalls: result.state.legalBalls,
      overs: formatOvers(result.state.legalBalls),
    },
    firstInnings: null,
    scorecard: { ...result.state, currentRunRate: result.state.runs * 6, requiredRunRate: null },
    result: { kind: 'wickets', winner: 'HOME', margin: 10 },
  };
  const commentary = await planCommentaryBatch([ball, { ...ball, seq: ball.seq + 1 }], run);
  if (commentary.length !== 2 || commentary.some(({ source }) => source !== 'generated'))
    throw new Error('Batched ball commentary did not return two live plans.');
  const summary = await planSummary(ball, run);
  if (summary.source !== 'generated' || summary.highlights.length !== 3)
    throw new Error('Innings highlights did not return a live plan.');
  let classified = false;
  const tracked: AIRunner = async (request, schema) => {
    const result = await run(request, schema);
    classified = result.ok;
    return result;
  };
  const answer = await answerMatch(
    'What is the current score?',
    {
      seq: 1,
      innings: [
        { ball, overs: [{ number: 1, runs: result.state.runs, legalBalls: 1, attempts: 1 }] },
      ],
      teams: [
        {
          side: 'HOME',
          displayName: 'Smoke Fixture XI',
          players: batters.map(({ id, name }) => ({ playerId: id, displayName: name })),
        },
      ],
    },
    tracked,
  );
  if (!classified || !answer.includes(`${result.state.runs}/0`))
    throw new Error('Ask the Match did not return a validated live intent and verified score.');
  console.log(
    `Live AI smoke passed for ${provider.name} / ${provider.model}: commentary, highlights, and question intent.`,
  );
}

void smoke().catch(() => {
  console.error(
    'Live AI smoke failed. Check the selected model, quota and provider configuration.',
  );
  process.exitCode = 1;
});

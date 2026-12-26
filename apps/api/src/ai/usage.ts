import type { Database } from '../platform/database.js';
import type { AIAttempt } from './runtime.js';

export async function recordEditorialUsage(
  database: Database,
  attempt: AIAttempt,
  inputPrice: number | undefined,
  outputPrice: number | undefined,
) {
  const { provider, task, reason, usage } = attempt;
  const inputTokens = BigInt(usage?.inputTokens ?? 0);
  const outputTokens = BigInt(usage?.outputTokens ?? 0);
  const unpriced = usage !== undefined && (inputPrice === undefined || outputPrice === undefined);
  // USD / million tokens converts to nano-USD per token by multiplying by 1,000.
  const cost =
    !usage || unpriced
      ? 0n
      : inputTokens * BigInt(Math.round(inputPrice! * 1_000)) +
        outputTokens * BigInt(Math.round(outputPrice! * 1_000));
  const increment = {
    requests: 1n,
    failedRequests: reason ? 1n : 0n,
    rateLimitedRequests: reason === 'rate_limit' ? 1n : 0n,
    unmeteredRequests: usage ? 0n : 1n,
    unpricedRequests: unpriced ? 1n : 0n,
    inputTokens,
    outputTokens,
    estimatedNanoUsd: cost,
  };
  await database.$executeRaw`
    INSERT INTO ai_usage_hours (hour, provider, model, task, requests, failed_requests,
      rate_limited_requests, unmetered_requests, unpriced_requests, input_tokens, output_tokens, estimated_nano_usd)
    VALUES (date_trunc('hour', statement_timestamp(), 'UTC'), ${provider.name}, ${provider.model}, ${task},
      ${increment.requests}, ${increment.failedRequests}, ${increment.rateLimitedRequests},
      ${increment.unmeteredRequests}, ${increment.unpricedRequests}, ${increment.inputTokens},
      ${increment.outputTokens}, ${increment.estimatedNanoUsd})
    ON CONFLICT (hour, provider, model, task) DO UPDATE SET
      requests = ai_usage_hours.requests + EXCLUDED.requests,
      failed_requests = ai_usage_hours.failed_requests + EXCLUDED.failed_requests,
      rate_limited_requests = ai_usage_hours.rate_limited_requests + EXCLUDED.rate_limited_requests,
      unmetered_requests = ai_usage_hours.unmetered_requests + EXCLUDED.unmetered_requests,
      unpriced_requests = ai_usage_hours.unpriced_requests + EXCLUDED.unpriced_requests,
      input_tokens = ai_usage_hours.input_tokens + EXCLUDED.input_tokens,
      output_tokens = ai_usage_hours.output_tokens + EXCLUDED.output_tokens,
      estimated_nano_usd = ai_usage_hours.estimated_nano_usd + EXCLUDED.estimated_nano_usd
  `;
}

import { performance } from 'node:perf_hooks';
import type { Logger } from 'pino';
import { z } from 'zod';
import { AIProviderError, type AIProvider, type AIRequest, type AIUsage } from './provider.js';

export type AIFailure = 'unconfigured' | 'busy' | 'timeout' | AIProviderError['reason'];
export type AIAttempt = {
  provider: AIProvider;
  task: string;
  reason?: AIFailure;
  retryAfterSeconds?: number;
  usage?: AIUsage;
};

export function createAIRunner(
  provider: AIProvider | undefined,
  logger: Logger,
  timeoutMs: number,
  concurrency: number,
  reserve: (candidate: AIProvider) => Promise<boolean>,
  options: { fallback?: AIProvider; onAttempt?: (attempt: AIAttempt) => Promise<void> } = {},
) {
  let active = 0;
  async function attempt<T>(candidate: AIProvider, request: AIRequest, schema: z.ZodType<T>) {
    const start = performance.now();
    let signal: AbortSignal | undefined;
    let abort: (() => void) | undefined;
    let sent = false;
    const record: AIAttempt = { provider: candidate, task: request.name };
    try {
      if (!(await reserve(candidate))) return { ok: false, reason: 'budget' } as const;
      const deadlineSignal = AbortSignal.timeout(timeoutMs);
      signal = deadlineSignal;
      const deadline = new Promise<never>((_resolve, reject) => {
        abort = () => reject(new Error('Generation timed out.'));
        deadlineSignal.addEventListener('abort', abort, { once: true });
      });
      sent = true;
      const value = schema.parse(
        await Promise.race([
          candidate.generate(request, deadlineSignal, (usage) => {
            record.usage = usage;
          }),
          deadline,
        ]),
      );
      logger.debug(
        {
          provider: candidate.name,
          task: request.name,
          elapsedMs: Math.round(performance.now() - start),
        },
        'AI plan generated',
      );
      return { ok: true, value } as const;
    } catch (error) {
      if (error instanceof AIProviderError && error.reason === 'budget') {
        sent = false;
        return { ok: false, reason: 'budget' } as const;
      }
      const reason: AIFailure = signal?.aborted
        ? 'timeout'
        : error instanceof AIProviderError
          ? error.reason
          : error instanceof z.ZodError || error instanceof SyntaxError
            ? 'invalid_output'
            : 'provider_failure';
      record.reason = reason;
      if (error instanceof AIProviderError && error.retryAfterSeconds !== undefined)
        record.retryAfterSeconds = error.retryAfterSeconds;
      logger.warn(
        {
          provider: candidate.name,
          task: request.name,
          reason,
          elapsedMs: Math.round(performance.now() - start),
        },
        'AI plan unavailable',
      );
      return { ok: false, reason } as const;
    } finally {
      if (abort) signal?.removeEventListener('abort', abort);
      if (sent && options.onAttempt) {
        try {
          await options.onAttempt(record);
        } catch {
          logger.warn(
            { provider: candidate.name, task: request.name },
            'AI usage reporting failed',
          );
        }
      }
    }
  }
  return async function run<T>(request: AIRequest, schema: z.ZodType<T>) {
    const primary = provider ?? options.fallback;
    if (!primary) return { ok: false, reason: 'unconfigured' } as const;
    if (active >= concurrency) return { ok: false, reason: 'busy' } as const;
    active++;
    try {
      const result = await attempt(primary, request, schema);
      if (
        !result.ok &&
        result.reason !== 'blocked' &&
        options.fallback &&
        options.fallback !== primary
      )
        return await attempt(options.fallback, request, schema);
      return result;
    } finally {
      active--;
    }
  };
}
export type AIRunner = ReturnType<typeof createAIRunner>;

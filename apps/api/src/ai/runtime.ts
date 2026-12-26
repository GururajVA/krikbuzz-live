import { performance } from 'node:perf_hooks';
import type { Logger } from 'pino';
import { z } from 'zod';
import { AIProviderError, type AIProvider, type AIRequest } from './provider.js';

export type AIFailure = 'unconfigured' | 'busy' | 'budget' | 'timeout' | AIProviderError['reason'];

export function createAIRunner(
  provider: AIProvider | undefined,
  logger: Logger,
  timeoutMs: number,
  concurrency: number,
  reserve: () => Promise<boolean>,
) {
  let active = 0;
  return async function run<T>(request: AIRequest, schema: z.ZodType<T>) {
    const missing = !provider ? 'unconfigured' : active >= concurrency ? 'busy' : undefined;
    if (missing || !provider) return { ok: false, reason: missing ?? 'unconfigured' } as const;
    active++;
    const start = performance.now();
    let signal: AbortSignal | undefined;
    let abort: (() => void) | undefined;
    try {
      if (!(await reserve())) return { ok: false, reason: 'budget' } as const;
      const deadlineSignal = AbortSignal.timeout(timeoutMs);
      signal = deadlineSignal;
      const deadline = new Promise<never>((_resolve, reject) => {
        abort = () => reject(new Error('Generation timed out.'));
        deadlineSignal.addEventListener('abort', abort, { once: true });
      });
      const value = schema.parse(
        await Promise.race([provider.generate(request, deadlineSignal), deadline]),
      );
      logger.debug(
        {
          provider: provider.name,
          task: request.name,
          elapsedMs: Math.round(performance.now() - start),
        },
        'AI plan generated',
      );
      return { ok: true, value } as const;
    } catch (error) {
      const reason: AIFailure = signal?.aborted
        ? 'timeout'
        : error instanceof AIProviderError
          ? error.reason
          : error instanceof z.ZodError || error instanceof SyntaxError
            ? 'invalid_output'
            : 'provider_failure';
      logger.warn(
        {
          provider: provider.name,
          task: request.name,
          reason,
          elapsedMs: Math.round(performance.now() - start),
        },
        'AI plan unavailable',
      );
      return { ok: false, reason } as const;
    } finally {
      if (abort) signal?.removeEventListener('abort', abort);
      active--;
    }
  };
}
export type AIRunner = ReturnType<typeof createAIRunner>;

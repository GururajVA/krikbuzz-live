export type ReadinessResult = {
  postgres: 'ok' | 'unavailable';
  redis: 'ok' | 'unavailable';
};

export type CheckReadiness = () => Promise<ReadinessResult>;
export type CheckPostgres = () => Promise<ReadinessResult['postgres']>;

async function probe(check: () => Promise<unknown>): Promise<'ok' | 'unavailable'> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Dependency check timed out')), 5_000);
      timer.unref();
    });
    await Promise.race([check(), timeout]);
    return 'ok';
  } catch {
    return 'unavailable';
  } finally {
    clearTimeout(timer);
  }
}

export function createReadinessCheck(
  checkPostgres: () => Promise<unknown>,
  checkRedis: () => Promise<unknown>,
): CheckReadiness {
  let inFlight: Promise<ReadinessResult> | undefined;

  return () => {
    inFlight ??= Promise.all([probe(checkPostgres), probe(checkRedis)])
      .then(([postgres, redis]) => ({ postgres, redis }))
      .finally(() => {
        inFlight = undefined;
      });
    return inFlight;
  };
}

export function createPostgresCheck(checkPostgres: () => Promise<unknown>): CheckPostgres {
  let inFlight: ReturnType<CheckPostgres> | undefined;
  return () => {
    inFlight ??= probe(checkPostgres).finally(() => {
      inFlight = undefined;
    });
    return inFlight;
  };
}

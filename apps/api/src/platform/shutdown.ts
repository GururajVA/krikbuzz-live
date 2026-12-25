import type { Logger } from 'pino';

export function installShutdown(
  logger: Logger,
  close: () => Promise<void>,
  timeoutMs = 20_000,
): void {
  let stopping = false;

  function shutdown(signal: NodeJS.Signals): void {
    if (stopping) return;
    stopping = true;
    logger.info({ signal }, 'Graceful shutdown started');

    const deadline = setTimeout(() => {
      logger.error('Graceful shutdown timed out');
      process.exit(1);
    }, timeoutMs);
    deadline.unref();

    void Promise.resolve()
      .then(close)
      .then(() => logger.info('Graceful shutdown completed'))
      .catch(() => {
        logger.error('Graceful shutdown failed');
        process.exitCode = 1;
      })
      .finally(() => {
        clearTimeout(deadline);
      });
  }

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

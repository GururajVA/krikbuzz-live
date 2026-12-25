import pino, { type LevelWithSilent } from 'pino';

export function createLogger(service: string, level: LevelWithSilent = 'info') {
  return pino({
    level,
    base: { service },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

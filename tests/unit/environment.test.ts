import { describe, expect, it } from 'vitest';
import {
  readEnvironment,
  readProviderEnvironment,
  readSimulatorEnvironment,
  readWorkerEnvironment,
} from '../../apps/api/src/platform/env.js';

const connections = {
  DATABASE_URL: 'postgresql://user:do-not-print@localhost/krikbuzz',
  REDIS_URL: 'redis://localhost:6379',
};

describe('server environment', () => {
  it('defaults the bind address to loopback and permits local development origins', () => {
    const env = readEnvironment({ ...connections, NODE_ENV: 'development', PORT: '4040' });
    expect(env.HOST).toBe('127.0.0.1');
    expect(env.PORT).toBe(4040);
    expect(env.CORS_ORIGINS).toContain('http://localhost:3000');
  });

  it('requires a production secret and rejects insecure or wildcard origins', () => {
    expect(() => readEnvironment(connections)).toThrow('JWT_SECRET');
    const production = { ...connections, JWT_SECRET: 'test-only-secret-that-is-long-enough' };
    expect(() => readEnvironment({ ...production, CORS_ORIGINS: '*' })).toThrow('CORS_ORIGINS');
    expect(() => readEnvironment({ ...production, CORS_ORIGINS: 'http://localhost:3000' })).toThrow(
      'CORS_ORIGINS',
    );
    expect(readEnvironment(production).CORS_ORIGINS).toEqual([]);
  });

  it('reports invalid field names without their configured values', () => {
    const invalid = { ...connections, DATABASE_URL: 'https://user:do-not-print@localhost/db' };
    expect(() => readEnvironment({ ...invalid, NODE_ENV: 'test' })).toThrow(
      /^Invalid or missing environment variables: DATABASE_URL$/,
    );
  });

  it('validates provider-only settings without database or Redis credentials', () => {
    expect(readProviderEnvironment({ AI_PROVIDER: 'gemini', AI_TIMEOUT_MS: '750' })).toMatchObject({
      AI_PROVIDER: 'gemini',
      AI_TIMEOUT_MS: 750,
    });
    expect(() => readProviderEnvironment({ AI_PROVIDER: 'unknown' })).toThrow(
      /^Invalid or missing environment variables: AI_PROVIDER$/,
    );
  });

  it('leaves forwarding untrusted unless an operator lists specific proxy addresses', () => {
    const local = { ...connections, NODE_ENV: 'test' };
    expect(readEnvironment(local).TRUSTED_PROXY_ADDRESSES).toEqual([]);
    expect(
      readEnvironment({ ...local, TRUSTED_PROXY_ADDRESSES: '10.21.0.0/24, ::1' })
        .TRUSTED_PROXY_ADDRESSES,
    ).toEqual(['10.21.0.0/24', '::1']);
    expect(() => readEnvironment({ ...local, TRUSTED_PROXY_ADDRESSES: '0.0.0.0/0' })).toThrow(
      'TRUSTED_PROXY_ADDRESSES',
    );
  });

  it('accepts the reduced cadence and rejects timings without scheduler headroom', () => {
    expect(readSimulatorEnvironment(connections).SIMULATION_INTERVAL_MS).toBe(2_000);
    expect(
      readSimulatorEnvironment({ ...connections, SIMULATION_INTERVAL_MS: '2750' })
        .SIMULATION_INTERVAL_MS,
    ).toBe(2_750);
    expect(() =>
      readSimulatorEnvironment({ ...connections, SIMULATION_INTERVAL_MS: '3000' }),
    ).toThrow('SIMULATION_INTERVAL_MS');
  });

  it('prevents a secondary or different primary provider in Groq Free mode', () => {
    const free = { ...connections, AI_GROQ_FREE_MODE: 'true', NODE_ENV: 'test' };
    expect(readEnvironment(free).AI_GROQ_FREE_MODE).toBe(true);
    expect(readEnvironment({ ...free, AI_PROVIDER: 'groq' }).AI_PROVIDER).toBe('groq');
    expect(() => readEnvironment({ ...free, AI_PROVIDER: 'gemini' })).toThrow('AI_PROVIDER');
    expect(() =>
      readWorkerEnvironment({ ...free, AI_PROVIDER: 'groq', AI_FALLBACK_PROVIDER: 'gemini' }),
    ).toThrow('AI_FALLBACK_PROVIDER');
  });
});

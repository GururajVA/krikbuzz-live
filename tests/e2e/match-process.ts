import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const apiDirectory = fileURLToPath(new URL('../../apps/api/', import.meta.url));
const verificationEnvironment = {
  ...(process.env.TEST_DATABASE_URL ? { DATABASE_URL: process.env.TEST_DATABASE_URL } : {}),
  ...(process.env.TEST_REDIS_URL ? { REDIS_URL: process.env.TEST_REDIS_URL } : {}),
};

export function startMatchProcess(role: 'simulator' | 'relay' | 'worker') {
  const child = spawn(process.execPath, ['--env-file-if-exists=../../.env', `dist/${role}.js`], {
    cwd: apiDirectory,
    env: {
      ...process.env,
      ...verificationEnvironment,
      AI_PROVIDER: '',
      GEMINI_API_KEY: '',
      GROQ_API_KEY: '',
      LOG_LEVEL: 'error',
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const exit = once(child, 'exit');
  return async () => {
    child.kill();
    await exit;
  };
}

export async function provisionAdmin(email: string, password: string) {
  if (!process.env.TEST_DATABASE_URL)
    throw new Error('Set TEST_DATABASE_URL to an isolated verification database.');
  const child = spawn(process.execPath, ['--import', 'tsx', 'prisma/admin.ts'], {
    cwd: apiDirectory,
    env: {
      ...process.env,
      ...verificationEnvironment,
      ADMIN_NAME: 'Match operator',
      ADMIN_EMAIL: email,
      ADMIN_PASSWORD: password,
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const [code] = await once(child, 'exit');
  if (code !== 0) throw new Error('Could not provision an admin fixture.');
}

import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { defineConfig } from 'prisma/config';

const rootEnvironment = new URL('../../.env', import.meta.url);

if (existsSync(rootEnvironment)) {
  loadEnvFile(rootEnvironment);
}

const databaseUrl = process.env.DATABASE_URL?.trim();

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  // Client generation also runs in builds that have no database credentials.
  ...(databaseUrl ? { datasource: { url: databaseUrl } } : {}),
});

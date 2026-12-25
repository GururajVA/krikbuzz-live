import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../generated/prisma/client.js';

export type Database = PrismaClient;

export function createDatabase(databaseUrl: string): Database {
  const connectionString = databaseUrl.trim();

  if (!connectionString) {
    throw new Error('DATABASE_URL is required to connect to PostgreSQL.');
  }

  const url = URL.parse(connectionString);

  if (!url?.hostname || !['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL must be a PostgreSQL connection URL.');
  }

  const adapter = new PrismaPg({ connectionString, connectionTimeoutMillis: 5_000 });

  return new PrismaClient({ adapter });
}

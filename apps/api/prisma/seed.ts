import { createDatabase } from '../src/platform/database.js';
import { seedDemoFixture } from './demo-fixture.js';

const databaseUrl = process.env.DATABASE_URL?.trim();

if (!databaseUrl) {
  console.error(
    'Set DATABASE_URL in the repository .env file or process environment before seeding.',
  );
  process.exitCode = 1;
} else {
  try {
    const database = createDatabase(databaseUrl);

    try {
      await seedDemoFixture(database);
      console.info('Demo match fixture is ready.');
    } finally {
      await database.$disconnect();
    }
  } catch {
    console.error(
      'Demo fixture seed failed. Check DATABASE_URL, database connectivity and applied migrations.',
    );
    process.exitCode = 1;
  }
}

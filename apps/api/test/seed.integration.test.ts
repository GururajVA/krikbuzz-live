import { expect, test } from 'vitest';

import { seedDemoFixture } from '../prisma/demo-fixture.js';
import { createDatabase, type Database } from '../src/platform/database.js';

const testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();

function readDemoFixture(database: Database) {
  return database.match.findUnique({
    where: { publicId: 'demo' },
    include: {
      cycles: {
        orderBy: { ordinal: 'asc' },
        include: {
          teams: {
            orderBy: { side: 'asc' },
            include: { players: { orderBy: { battingOrder: 'asc' } } },
          },
        },
      },
    },
  });
}

test.runIf(Boolean(testDatabaseUrl))(
  'seeds a stable fixture under concurrent retries',
  async () => {
    if (!testDatabaseUrl) {
      throw new Error('TEST_DATABASE_URL is required for seed integration tests.');
    }

    const database = createDatabase(testDatabaseUrl);

    try {
      const before = await readDemoFixture(database);

      await Promise.all([seedDemoFixture(database), seedDemoFixture(database)]);

      const seeded = await readDemoFixture(database);

      if (!seeded) {
        throw new Error('The demo match was not seeded.');
      }

      if (before) {
        expect(seeded).toEqual(before);
      } else {
        expect(seeded.currentEventSeq).toBe(0n);
        expect(seeded.lastCycleOrdinal).toBe(1n);
        expect(seeded.cycles).toHaveLength(1);
      }

      const starter = seeded.cycles.find((cycle) => cycle.ordinal === 1n);

      if (!starter) {
        throw new Error('The starter cycle was not seeded.');
      }

      expect(starter.teams.map((team) => team.side).sort()).toEqual(['AWAY', 'HOME']);

      const expectedBattingOrder = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
      const expectedBowlingOrder = [null, null, null, null, null, null, 1, 2, 3, 4, 5];
      const playerIds = new Set<string>();

      for (const team of starter.teams) {
        expect(team.players.map((player) => player.battingOrder)).toEqual(expectedBattingOrder);
        expect(team.players.map((player) => player.bowlingOrder)).toEqual(expectedBowlingOrder);

        for (const player of team.players) {
          playerIds.add(player.playerId);
        }
      }

      expect(playerIds.size).toBe(22);

      await seedDemoFixture(database);

      expect(await readDemoFixture(database)).toEqual(seeded);
    } finally {
      await database.$disconnect();
    }
  },
);

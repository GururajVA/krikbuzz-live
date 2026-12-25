import type { Database } from '../src/platform/database.js';
import { openStartingWindows } from '../src/predictions/windows.js';

const publicMatchId = 'demo';

const teams = [
  {
    side: 'HOME',
    name: 'Harbour Falcons',
    players: [
      'Aarav Shah',
      'Nikhil Rao',
      'Callum Fraser',
      'Rohan Iyer',
      'Jai Narang',
      'Samir Desai',
      'Dev Khanna',
      'Ravi Mehra',
      'Liam Clarke',
      'Imran Patel',
      'Kiran Joshi',
    ],
  },
  {
    side: 'AWAY',
    name: 'River City Strikers',
    players: [
      'Zain Ahmed',
      'Oliver Reid',
      'Ishan Malik',
      'Noah Phillips',
      'Arjun Sethi',
      'Finn Wilson',
      'Naveen Bhat',
      'Omar Qureshi',
      'Sahil Bedi',
      'Theo Bennett',
      'Rishi Varma',
    ],
  },
] as const;

export async function seedDemoFixture(database: Database): Promise<void> {
  await database.$transaction(
    async (transaction) => {
      await transaction.match.createMany({
        data: { publicId: publicMatchId },
        skipDuplicates: true,
      });

      // Use the same match row lock that later simulator writes will acquire.
      const [match] = await transaction.$queryRaw<
        { id: string; currentEventSeq: bigint; lastCycleOrdinal: bigint }[]
      >`
      SELECT id, current_event_seq AS "currentEventSeq", last_cycle_ordinal AS "lastCycleOrdinal"
      FROM matches
      WHERE public_id = ${publicMatchId}
      FOR UPDATE
    `;

      if (!match) {
        throw new Error('Could not reserve the demo match.');
      }

      if (match.lastCycleOrdinal !== 0n || match.currentEventSeq !== 0n) {
        return;
      }

      const existingCycle = await transaction.matchCycle.findFirst({
        where: { matchId: match.id },
        select: { id: true },
      });

      if (existingCycle) {
        return;
      }

      await transaction.matchCycle.create({
        data: {
          matchId: match.id,
          ordinal: 1n,
          rulesVersion: 't20-v1',
          generatorVersion: 'weighted-delivery-v1',
          seed: 102_457n,
          teams: {
            create: teams.map(({ side, name, players }) => ({
              side,
              displayName: name,
              team: { create: { displayName: name } },
              players: {
                create: players.map((displayName, index) => {
                  const battingOrder = index + 1;

                  return {
                    displayName,
                    battingOrder,
                    bowlingOrder: battingOrder > 6 ? battingOrder - 6 : null,
                    player: { create: { displayName } },
                  };
                }),
              },
            })),
          },
        },
      });

      await transaction.match.update({
        where: { id: match.id },
        data: { lastCycleOrdinal: 1n },
      });
      await openStartingWindows(transaction, match.id, 1n);
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
}

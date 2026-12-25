import { signupRequestSchema } from '@krikbuzz/shared';
import { hashPassword } from '../src/auth/accounts.js';
import { createDatabase } from '../src/platform/database.js';

async function setupAdmin(): Promise<void> {
  const account = signupRequestSchema.safeParse({
    name: process.env.ADMIN_NAME,
    email: process.env.ADMIN_EMAIL,
    password: process.env.ADMIN_PASSWORD,
  });
  const databaseUrl = process.env.DATABASE_URL;
  if (!account.success || !databaseUrl) {
    console.error('Set DATABASE_URL, ADMIN_NAME, ADMIN_EMAIL and a valid ADMIN_PASSWORD.');
    process.exitCode = 1;
    return;
  }
  const { name, email, password } = account.data;
  const database = createDatabase(databaseUrl);
  try {
    const result = await database.user.createMany({
      data: { name, email, passwordHash: await hashPassword(password), role: 'admin' },
      skipDuplicates: true,
    });
    if (result.count === 1) {
      console.info('Admin account created.');
      return;
    }
    const existing = await database.user.findUnique({ where: { email }, select: { role: true } });
    if (existing?.role === 'admin') {
      console.info('Admin account already exists.');
      return;
    }
    console.error('The email is already assigned to another account.');
    process.exitCode = 1;
  } finally {
    await database.$disconnect();
  }
}

try {
  await setupAdmin();
} catch {
  console.error('Admin setup failed. Check database availability and applied migrations.');
  process.exitCode = 1;
}

import { matchIdSchema } from '@krikbuzz/shared';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { publicSocketOrigin } from '../../match-config';
import { MatchScoreboard } from '../../match-scoreboard';

export const dynamic = 'force-dynamic';

export default async function MatchLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ id: string }>;
}) {
  const id = matchIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  return (
    <>
      <MatchScoreboard id={id.data} wsOrigin={publicSocketOrigin()} />
      {children}
    </>
  );
}

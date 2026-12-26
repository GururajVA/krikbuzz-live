import { notFound } from 'next/navigation';

const views = new Set(['scorecard', 'predictions', 'leaderboard', 'chat', 'ask']);

export default async function MatchView({ params }: { params: Promise<{ view?: string[] }> }) {
  const { view = [] } = await params;
  if (view.length > 1 || (view[0] && !views.has(view[0]))) notFound();
  return null;
}

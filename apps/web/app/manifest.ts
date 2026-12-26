import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Krikbuzz Live',
    short_name: 'Krikbuzz',
    description: 'Live T20 scorecards and match commentary.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    theme_color: '#101311',
    background_color: '#101311',
    icons: [
      { src: '/icons/match-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/match-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      {
        src: '/icons/match-maskable.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}

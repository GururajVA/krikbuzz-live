import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { AuthSessionExpiry } from './auth/auth-session';
import '@fontsource-variable/geist/wght.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import { SiteShell } from './site-shell';
import './globals.css';

export const metadata: Metadata = {
  title: 'Krikbuzz Live',
  description: 'The Krikbuzz Live cricket match centre.',
  icons: { icon: '/icons/match-192.png', apple: '/icons/match-192.png' },
  appleWebApp: { capable: true, title: 'Krikbuzz Live' },
};

export const viewport: Viewport = { themeColor: '#101311' };

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(localStorage.getItem('krikbuzz-theme')==='light')document.documentElement.dataset.theme='light'}catch{}",
          }}
        />
      </head>
      <body>
        <AuthSessionExpiry />
        <SiteShell>{children}</SiteShell>
      </body>
    </html>
  );
}

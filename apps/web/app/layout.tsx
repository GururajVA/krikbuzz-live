import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AuthSessionExpiry } from './auth/auth-session';
import './globals.css';

export const metadata: Metadata = {
  title: 'Krikbuzz Live',
  description: 'The Krikbuzz Live cricket match centre.',
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AuthSessionExpiry />
        {children}
      </body>
    </html>
  );
}

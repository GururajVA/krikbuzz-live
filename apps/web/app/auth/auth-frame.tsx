import Link from 'next/link';
import type { ReactNode } from 'react';

export function AuthFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="auth-page">
      <Link className="auth-back" href="/">
        Krikbuzz Live
      </Link>
      <section className="auth-card" aria-labelledby="auth-title">
        <header className="auth-card-header">
          <span className="brand-mark" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
          <h1 id="auth-title">{title}</h1>
        </header>
        <div className="auth-card-body">{children}</div>
      </section>
    </main>
  );
}

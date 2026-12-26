import type { ReactNode } from 'react';

export function AuthFrame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <header className="auth-card-header">
          <h1 id="auth-title">{title}</h1>
        </header>
        <div className="auth-card-body">{children}</div>
      </section>
    </div>
  );
}

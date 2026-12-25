'use client';

import { authResponseSchema, loginRequestSchema, signupRequestSchema } from '@krikbuzz/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { AuthFrame } from './auth-frame';
import { useAuth } from './auth-session';

const errors: Record<number, string> = {
  400: 'Check your email and password and try again.',
  401: 'Invalid email or password.',
  409: 'An account already uses that email.',
  429: 'Too many attempts. Try again later.',
};

export function AuthForm({ action }: { action: 'signup' | 'login' }) {
  const signup = action === 'signup';
  const router = useRouter();
  const setSession = useAuth((state) => state.setSession);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError('');
    const data = new FormData(event.currentTarget);
    const credentials = { email: data.get('email'), password: data.get('password') };
    const parsed = signup
      ? signupRequestSchema.safeParse({ ...credentials, name: data.get('name') })
      : loginRequestSchema.safeParse(credentials);
    if (!parsed.success) {
      setError(
        signup
          ? 'Check your name and email. Use at least 12 characters and at most 72 UTF-8 bytes for your password.'
          : 'Check your email and password and try again.',
      );
      return;
    }

    setPending(true);
    try {
      const response = await fetch(`/api/auth/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      if (!response.ok) {
        setError(
          errors[response.status] ?? 'Authentication is temporarily unavailable. Try again.',
        );
        return;
      }
      const result = authResponseSchema.safeParse(await response.json());
      if (!result.success) throw new Error('Unexpected authentication response');
      setSession(result.data);
      router.replace('/account');
    } catch {
      setError('Could not complete the request. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthFrame title={signup ? 'Create an account' : 'Log in'}>
      <form className="auth-form" onSubmit={submit} aria-busy={pending}>
        {signup && (
          <label>
            Name
            <input name="name" autoComplete="name" required maxLength={100} />
          </label>
        )}
        <label>
          Email
          <input name="email" type="email" autoComplete="email" required maxLength={254} />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete={signup ? 'new-password' : 'current-password'}
            required
            minLength={signup ? 12 : undefined}
            maxLength={72}
            aria-describedby={signup ? 'password-hint' : undefined}
          />
        </label>
        {signup && (
          <p className="auth-hint" id="password-hint">
            Use at least 12 characters and at most 72 UTF-8 bytes.
          </p>
        )}
        {error && (
          <p className="auth-error" role="alert">
            {error}
          </p>
        )}
        <button className="auth-button" disabled={pending} type="submit">
          {pending
            ? signup
              ? 'Creating account…'
              : 'Logging in…'
            : signup
              ? 'Create account'
              : 'Log in'}
        </button>
      </form>
      <p className="auth-switch">
        {signup ? 'Already have an account? ' : 'New to Krikbuzz Live? '}
        <Link href={signup ? '/login' : '/signup'}>{signup ? 'Log in' : 'Sign up'}</Link>
      </p>
    </AuthFrame>
  );
}

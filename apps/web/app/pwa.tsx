'use client';

import { useEffect, useState } from 'react';

type InstallPrompt = Event & {
  prompt: () => Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export function PwaSupport() {
  const [install, setInstall] = useState<InstallPrompt>();
  useEffect(() => {
    if ('serviceWorker' in navigator && window.isSecureContext)
      void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    const offer = (event: Event) => {
      event.preventDefault();
      setInstall(event as InstallPrompt);
    };
    const finished = () => setInstall(undefined);
    window.addEventListener('beforeinstallprompt', offer);
    window.addEventListener('appinstalled', finished);
    return () => {
      window.removeEventListener('beforeinstallprompt', offer);
      window.removeEventListener('appinstalled', finished);
    };
  }, []);
  if (!install) return null;
  return (
    <footer className="page-width pwa-footer">
      <button
        type="button"
        className="button secondary"
        onClick={() => {
          setInstall(undefined);
          void install.prompt().catch(() => undefined);
        }}
      >
        Install Krikbuzz Live
      </button>
    </footer>
  );
}

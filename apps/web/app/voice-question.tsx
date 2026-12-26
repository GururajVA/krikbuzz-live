'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';

type RecognitionResult = ArrayLike<{ transcript: string }> & { isFinal: boolean };
type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

function engineType() {
  const browser = window as Window & {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

const staticSubscription = () => () => undefined;
const noSupport = () => false;
const messages: Record<string, string> = {
  'not-allowed':
    'Microphone permission is blocked. Allow it in the browser settings or type your question.',
  'service-not-allowed': 'Browser speech recognition is blocked. You can type your question.',
  'audio-capture': 'No microphone was available. Connect one or type your question.',
  'no-speech': 'No speech was detected. Try again or type your question.',
  network: 'The browser speech service could not connect. You can type your question.',
  'language-not-supported':
    'Speech recognition is unavailable for this language. You can type your question.',
};

export function useVoiceQuestion(onTranscript: (value: string) => void) {
  const supported = useSyncExternalStore(staticSubscription, () => !!engineType(), noSupport);
  const engine = useRef<Recognition | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [state, setState] = useState<'idle' | 'starting' | 'listening' | 'stopping'>('idle');
  const [interim, setInterim] = useState('');
  const [error, setError] = useState('');

  useEffect(
    () => () => {
      const active = engine.current;
      engine.current = null;
      window.clearTimeout(timer.current);
      active?.abort();
    },
    [],
  );

  function start() {
    const Engine = engineType();
    if (!Engine || engine.current) return;
    const instance = new Engine();
    engine.current = instance;
    setState('starting');
    setError('');
    setInterim('');
    instance.lang = document.documentElement.lang || 'en';
    instance.interimResults = true;
    instance.continuous = false;
    function finish(problem?: string) {
      if (engine.current !== instance) return;
      engine.current = null;
      window.clearTimeout(timer.current);
      setState('idle');
      setInterim('');
      if (problem) setError(problem);
    }
    instance.onstart = () => {
      if (engine.current === instance) setState('listening');
    };
    instance.onend = () => finish();
    instance.onerror = ({ error: code }) =>
      finish(messages[code] ?? 'Speech recognition stopped. Try again or type your question.');
    instance.onresult = ({ results }) => {
      if (engine.current !== instance) return;
      const final: string[] = [];
      const partial: string[] = [];
      for (const result of Array.from(results)) {
        const text = result[0]?.transcript.trim();
        if (text) (result.isFinal ? final : partial).push(text);
      }
      if (final.length) onTranscript(final.join(' ').slice(0, 300));
      setInterim(partial.join(' ').slice(0, 300));
    };
    timer.current = window.setTimeout(() => {
      finish('Listening timed out. Try again or type your question.');
      instance.abort();
    }, 35_000);
    try {
      instance.start();
    } catch (problem) {
      finish(
        problem instanceof DOMException && problem.name === 'NotAllowedError'
          ? messages['not-allowed']
          : 'The microphone could not start. You can type your question.',
      );
    }
  }

  function stop() {
    const current = engine.current;
    if (!current) return;
    try {
      setState('stopping');
      current.stop();
    } catch {
      engine.current = null;
      window.clearTimeout(timer.current);
      setState('idle');
      setInterim('');
      setError('Listening stopped. You can type your question.');
    }
  }

  return { supported, state, active: state !== 'idle', interim, error, start, stop };
}

export function VoiceControls({
  voice,
  disabled,
}: {
  voice: ReturnType<typeof useVoiceQuestion>;
  disabled: boolean;
}) {
  if (!voice.supported)
    return (
      <p className="voice-note">
        Voice input is unavailable in this browser. You can type your question.
      </p>
    );
  return (
    <div className="voice-controls">
      {voice.active ? (
        <button type="button" onClick={voice.stop} disabled={voice.state === 'stopping'}>
          Stop listening
        </button>
      ) : (
        <button type="button" onClick={voice.start} disabled={disabled}>
          Use microphone
        </button>
      )}
      {voice.active ? (
        <span className="voice-note" role="status">
          {voice.state === 'starting'
            ? 'Waiting for the microphone…'
            : voice.state === 'listening'
              ? 'Listening…'
              : 'Finishing transcription…'}
        </span>
      ) : (
        <span className="voice-note">Transcription uses your browser’s speech service.</span>
      )}
      {voice.interim && <p className="voice-interim">{voice.interim}</p>}
      {voice.error && (
        <p role="alert" className="inline-error">
          {voice.error}
        </p>
      )}
    </div>
  );
}

export function SpeakAnswer({ text }: { text: string }) {
  const supported = useSyncExternalStore(
    staticSubscription,
    () => 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window,
    noSupport,
  );
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState(false);
  useEffect(
    () => () => {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    },
    [text],
  );
  if (!supported) return null;
  return (
    <div className="voice-response">
      <button
        type="button"
        onClick={() => {
          if (speaking) {
            window.speechSynthesis.cancel();
            setSpeaking(false);
            return;
          }
          setError(false);
          const utterance = new SpeechSynthesisUtterance(text);
          utterance.lang = document.documentElement.lang || 'en';
          utterance.onend = () => setSpeaking(false);
          utterance.onerror = ({ error: code }) => {
            setSpeaking(false);
            setError(code !== 'canceled' && code !== 'interrupted');
          };
          setSpeaking(true);
          window.speechSynthesis.speak(utterance);
        }}
      >
        {speaking ? 'Stop reading' : 'Read answer aloud'}
      </button>
      {error && (
        <span role="alert" className="voice-note">
          Audio playback is unavailable. The answer is shown above.
        </span>
      )}
    </div>
  );
}

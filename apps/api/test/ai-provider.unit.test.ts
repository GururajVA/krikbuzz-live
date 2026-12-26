import { expect, test, vi } from 'vitest';
import { createAIProvider, selectionSchema } from '../src/ai/provider.js';

const request = {
  name: 'metering_probe',
  instructions: 'Choose an emphasis.',
  data: { seq: 1 },
  schema: selectionSchema({ emphasis: ['score'] }),
};

test('reports token usage including Gemini thinking tokens and Groq completion tokens', async () => {
  const gemini = createAIProvider({ AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'fixture' }, async () =>
    Response.json({
      candidates: [
        { finishReason: 'STOP', content: { parts: [{ text: '{"emphasis":"score"}' }] } },
      ],
      usageMetadata: { promptTokenCount: 80, candidatesTokenCount: 8, thoughtsTokenCount: 12 },
    }),
  );
  const groq = createAIProvider({ AI_PROVIDER: 'groq', GROQ_API_KEY: 'fixture' }, async () =>
    Response.json({
      choices: [{ finish_reason: 'stop', message: { content: '{"emphasis":"score"}' } }],
      usage: { prompt_tokens: 80, completion_tokens: 20 },
    }),
  );
  for (const provider of [gemini, groq]) {
    const meter = vi.fn();
    await expect(provider!.generate(request, new AbortController().signal, meter)).resolves.toEqual(
      { emphasis: 'score' },
    );
    expect(meter).toHaveBeenCalledExactlyOnceWith({ inputTokens: 80, outputTokens: 20 });
  }
});

test('reports the provider Retry-After without treating an HTTP 429 as a metered result', async () => {
  const provider = createAIProvider(
    { AI_PROVIDER: 'groq', GROQ_API_KEY: 'fixture' },
    async () => new Response(undefined, { status: 429, headers: { 'Retry-After': '125' } }),
  );
  const meter = vi.fn();
  await expect(
    provider!.generate(request, new AbortController().signal, meter),
  ).rejects.toMatchObject({
    reason: 'rate_limit',
    retryAfterSeconds: 125,
  });
  expect(meter).not.toHaveBeenCalled();
});

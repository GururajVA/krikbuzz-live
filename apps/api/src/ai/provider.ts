import { z } from 'zod';

export type AIConfig = {
  AI_PROVIDER?: 'gemini' | 'groq' | undefined;
  GEMINI_API_KEY?: string | undefined;
  GEMINI_MODEL?: string | undefined;
  GROQ_API_KEY?: string | undefined;
  GROQ_MODEL?: string | undefined;
};
export type AIRequest = {
  name: string;
  instructions: string;
  data: object;
  schema: object;
};
export type AIProvider = {
  name: string;
  model: string;
  generate(
    request: AIRequest,
    signal: AbortSignal,
    recordUsage?: (usage: AIUsage) => void,
  ): Promise<unknown>;
};
export type AIUsage = { inputTokens: number; outputTokens: number };
export const verifiedGroqModel = 'openai/gpt-oss-20b';
export const groqCompletionLimit = 768;
export class AIProviderError extends Error {
  constructor(
    readonly reason: 'budget' | 'rate_limit' | 'blocked' | 'invalid_output' | 'provider_failure',
    readonly retryAfterSeconds?: number,
  ) {
    super(reason);
  }
}

export function selectionSchema(fields: Record<string, readonly string[]>) {
  return {
    type: 'object',
    properties: Object.fromEntries(
      Object.entries(fields).map(([key, values]) => [key, { type: 'string', enum: values }]),
    ),
    required: Object.keys(fields),
    additionalProperties: false,
  };
}

const geminiResponse = z.object({
  promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
  candidates: z
    .array(
      z.object({
        finishReason: z.string(),
        content: z
          .object({
            parts: z.array(
              z.object({ text: z.string().optional(), thought: z.boolean().optional() }),
            ),
          })
          .optional(),
      }),
    )
    .max(1)
    .optional(),
});
const groqResponse = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string(),
        message: z.object({
          content: z.string().nullable(),
          refusal: z.string().nullable().optional(),
        }),
      }),
    )
    .length(1),
});
const safety = new Set(['SAFETY', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'IMAGE_SAFETY']);
const tokenCount = z.number().int().nonnegative().max(10_000_000);
const geminiUsage = z.object({
  usageMetadata: z.object({
    promptTokenCount: tokenCount,
    candidatesTokenCount: tokenCount.default(0),
    thoughtsTokenCount: tokenCount.default(0),
  }),
});
const groqUsage = z.object({
  usage: z.object({ prompt_tokens: tokenCount, completion_tokens: tokenCount }),
});

function retryAfter(header: string | null) {
  if (!header) return 0;
  const seconds = /^\d+$/.test(header) ? Number(header) : (Date.parse(header) - Date.now()) / 1_000;
  return Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds)) : 0;
}

function groqReset(header: string | null): number {
  const duration = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+(?:\.\d+)?)s)?$/.exec(header ?? '');
  if (!duration) return 0;
  const [, days = '0', hours = '0', minutes = '0', seconds = '0'] = duration;
  return Math.ceil(
    Number(days) * 86_400 + Number(hours) * 3_600 + Number(minutes) * 60 + Number(seconds),
  );
}

function rateLimitWait(headers: Headers, groq: boolean) {
  const wait = retryAfter(headers.get('Retry-After'));
  if (!groq) return Math.min(86_400, wait || 60);
  const resets = ['requests', 'tokens'].map((dimension) =>
    headers.get(`x-ratelimit-remaining-${dimension}`) === '0'
      ? groqReset(headers.get(`x-ratelimit-reset-${dimension}`))
      : 0,
  );
  return Math.min(86_400, Math.max(wait, ...resets) || 60);
}

function decodeGemini(payload: unknown): string {
  const result = geminiResponse.parse(payload);
  const candidate = result.candidates?.[0];
  const block = result.promptFeedback?.blockReason ?? '';
  if (safety.has(block) || safety.has(candidate?.finishReason ?? ''))
    throw new AIProviderError('blocked');
  if (candidate?.finishReason !== 'STOP' || (block && block !== 'BLOCK_REASON_UNSPECIFIED'))
    throw new AIProviderError('invalid_output');
  return (
    candidate.content?.parts
      .filter(({ thought }) => !thought)
      .map(({ text }) => text ?? '')
      .join('') ?? ''
  );
}

function decodeGroq(payload: unknown): string {
  const choice = groqResponse.parse(payload).choices[0];
  if (choice?.finish_reason === 'content_filter') throw new AIProviderError('blocked');
  if (choice?.finish_reason !== 'stop' || choice.message.refusal || !choice.message.content)
    throw new AIProviderError('invalid_output');
  return choice.message.content;
}

export function createAIProvider(
  config: AIConfig,
  http: typeof fetch = fetch,
): AIProvider | undefined {
  const name = config.AI_PROVIDER;
  const gemini = name === 'gemini';
  const key = gemini ? config.GEMINI_API_KEY : config.GROQ_API_KEY;
  if (!name || !key) return undefined;
  const model = gemini
    ? (config.GEMINI_MODEL ?? 'gemini-2.5-flash-lite')
    : (config.GROQ_MODEL ?? verifiedGroqModel);
  const url = gemini
    ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
    : 'https://api.groq.com/openai/v1/chat/completions';

  return {
    name,
    model,
    async generate(request, signal, recordUsage) {
      const data = JSON.stringify(request.data);
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (gemini) headers.set('x-goog-api-key', key);
      else headers.set('Authorization', `Bearer ${key}`);
      const body = gemini
        ? {
            systemInstruction: { parts: [{ text: request.instructions }] },
            contents: [{ role: 'user', parts: [{ text: data }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              responseJsonSchema: request.schema,
              maxOutputTokens: 512,
              temperature: 0,
            },
          }
        : {
            model,
            messages: [
              { role: 'system', content: request.instructions },
              { role: 'user', content: data },
            ],
            response_format: {
              type: 'json_schema',
              json_schema: { name: request.name, strict: true, schema: request.schema },
            },
            max_completion_tokens: groqCompletionLimit,
            temperature: 0.1,
            ...(model.startsWith('openai/gpt-oss-') ? { reasoning_effort: 'low' } : {}),
          };
      const response = await http(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal,
        redirect: 'error',
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => undefined);
        if (response.status === 429)
          throw new AIProviderError('rate_limit', rateLimitWait(response.headers, !gemini));
        throw new AIProviderError('provider_failure');
      }
      const payload: unknown = await response.json();
      if (recordUsage) {
        if (gemini) {
          const parsed = geminiUsage.safeParse(payload);
          if (parsed.success) {
            const { promptTokenCount, candidatesTokenCount, thoughtsTokenCount } =
              parsed.data.usageMetadata;
            recordUsage({
              inputTokens: promptTokenCount,
              outputTokens: candidatesTokenCount + thoughtsTokenCount,
            });
          }
        } else {
          const parsed = groqUsage.safeParse(payload);
          if (parsed.success)
            recordUsage({
              inputTokens: parsed.data.usage.prompt_tokens,
              outputTokens: parsed.data.usage.completion_tokens,
            });
        }
      }
      return JSON.parse(gemini ? decodeGemini(payload) : decodeGroq(payload)) as unknown;
    },
  };
}

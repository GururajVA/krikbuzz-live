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
  generate(request: AIRequest, signal: AbortSignal): Promise<unknown>;
};
export class AIProviderError extends Error {
  constructor(readonly reason: 'rate_limit' | 'blocked' | 'invalid_output' | 'provider_failure') {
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
    : (config.GROQ_MODEL ?? 'openai/gpt-oss-20b');
  const url = gemini
    ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
    : 'https://api.groq.com/openai/v1/chat/completions';

  return {
    name,
    model,
    async generate(request, signal) {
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
            max_completion_tokens: 768,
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
        throw new AIProviderError(response.status === 429 ? 'rate_limit' : 'provider_failure');
      }
      const payload: unknown = await response.json();
      return JSON.parse(gemini ? decodeGemini(payload) : decodeGroq(payload)) as unknown;
    },
  };
}

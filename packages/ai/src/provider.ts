import { z } from 'zod';

export const AI_PROVIDER_KINDS = ['ollama', 'openai'] as const;
export type AiProviderKind = (typeof AI_PROVIDER_KINDS)[number];

/**
 * How to reach a model server (ADR 0047). `baseUrl`: Ollama's address (e.g.
 * http://ollama:11434), or an OpenAI-compatible API *including* its version path (e.g.
 * https://api.openai.com/v1).
 */
export interface ProviderConfig {
  provider: AiProviderKind;
  baseUrl: string;
  apiKey: string;
  embeddingModel: string;
  chatModel: string;
}

/** The HTTP call the caller provides (the server uses its SSRF-aware fetch, tests a fake). */
export type PostJson = (
  url: string,
  body: unknown,
  headers: Record<string, string>,
) => Promise<{ status: number; json: unknown }>;

export class AiProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}

const trimSlash = (url: string) => url.replace(/\/+$/, '');

function headers(config: ProviderConfig): Record<string, string> {
  return {
    'content-type': 'application/json',
    ...(config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {}),
  };
}

/** The provider's error message, when its body has one (OpenAI and Ollama shapes). */
function errorMessage(json: unknown, status: number): string {
  const parsed = z
    .union([
      z.object({ error: z.object({ message: z.string() }) }).transform((v) => v.error.message),
      z.object({ error: z.string() }).transform((v) => v.error),
    ])
    .safeParse(json);
  return parsed.success ? parsed.data : `HTTP ${String(status)}`;
}

async function call(
  post: PostJson,
  config: ProviderConfig,
  path: string,
  body: unknown,
): Promise<unknown> {
  const { status, json } = await post(`${trimSlash(config.baseUrl)}${path}`, body, headers(config));
  if (status < 200 || status >= 300) throw new AiProviderError(errorMessage(json, status), status);
  return json;
}

const ollamaEmbed = z.object({ embeddings: z.array(z.array(z.number())) });
const openaiEmbed = z.object({
  data: z.array(z.object({ index: z.number().int(), embedding: z.array(z.number()) })),
});

/** One embedding per text, in order. */
export async function embed(
  config: ProviderConfig,
  post: PostJson,
  texts: string[],
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const model = config.embeddingModel;
  let vectors: number[][];
  if (config.provider === 'ollama') {
    const parsed = ollamaEmbed.safeParse(
      await call(post, config, '/api/embed', { model, input: texts, truncate: true }),
    );
    if (!parsed.success) throw new AiProviderError('Unexpected answer from Ollama');
    vectors = parsed.data.embeddings;
  } else {
    const parsed = openaiEmbed.safeParse(
      await call(post, config, '/embeddings', { model, input: texts }),
    );
    if (!parsed.success) throw new AiProviderError('Unexpected answer from the embedding API');
    vectors = [...parsed.data.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
  }
  if (vectors.length !== texts.length || vectors.some((v) => v.length === 0)) {
    throw new AiProviderError('The model returned no embedding for some texts');
  }
  const size = vectors[0]?.length ?? 0;
  if (vectors.some((v) => v.length !== size)) {
    throw new AiProviderError('The model returned embeddings of different sizes');
  }
  return vectors;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const ollamaChat = z.object({ message: z.object({ content: z.string() }) });
const openaiChat = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
});

/** One chat completion (no streaming); `json` asks the model for a JSON answer. */
export async function chat(
  config: ProviderConfig,
  post: PostJson,
  messages: ChatMessage[],
  options: { json?: boolean; temperature?: number } = {},
): Promise<string> {
  const model = config.chatModel;
  const temperature = options.temperature ?? 0.2;
  if (config.provider === 'ollama') {
    const parsed = ollamaChat.safeParse(
      await call(post, config, '/api/chat', {
        model,
        messages,
        stream: false,
        options: { temperature },
        ...(options.json ? { format: 'json' } : {}),
      }),
    );
    if (!parsed.success) throw new AiProviderError('Unexpected answer from Ollama');
    return parsed.data.message.content;
  }
  const parsed = openaiChat.safeParse(
    await call(post, config, '/chat/completions', { model, messages, temperature }),
  );
  if (!parsed.success) throw new AiProviderError('Unexpected answer from the chat API');
  return parsed.data.choices[0]?.message.content ?? '';
}

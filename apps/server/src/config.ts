import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('production'),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  /** Directory for the SQLite database and (later) archived snapshots. */
  DATA_DIR: z.string().min(1).default('./data'),
  /** Public base URL (e.g. https://hort.example.org). Enables secure cookies and the origin check behind proxies. */
  PUBLIC_URL: z.url({ protocol: /^https?$/ }).optional(),
  /** Trust X-Forwarded-For / X-Forwarded-Proto from a reverse proxy. */
  TRUST_PROXY: z.stringbool().default(false),
});

export interface Config {
  env: 'development' | 'production' | 'test';
  host: string;
  port: number;
  dataDir: string;
  /** Origin of PUBLIC_URL, e.g. `https://hort.example.org`; `undefined` when not configured. */
  publicOrigin: string | undefined;
  trustProxy: boolean;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

/** Parses and validates the server configuration from environment variables. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }
  const { NODE_ENV, HOST, PORT, DATA_DIR, PUBLIC_URL, TRUST_PROXY } = result.data;
  return {
    env: NODE_ENV,
    host: HOST,
    port: PORT,
    dataDir: DATA_DIR,
    publicOrigin: PUBLIC_URL ? new URL(PUBLIC_URL).origin : undefined,
    trustProxy: TRUST_PROXY,
  };
}

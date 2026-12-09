import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/** Built web app inside the monorepo (apps/web/dist), relative to this file in src/ or dist/. */
const DEFAULT_WEB_DIR = fileURLToPath(new URL('../../web/dist', import.meta.url));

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
  /** Allow fetching pages in private networks (home lab). Off by default: SSRF protection. */
  ALLOW_PRIVATE_NETWORKS: z.stringbool().default(false),
  /** Check saved links for dead pages in the background (ADR 0029). */
  LINK_CHECK: z.stringbool().default(true),
  /** Archive pages with a headless browser (ADR 0032). */
  ARCHIVE: z.stringbool().default(true),
  /** Chromium executable for archiving; default: the system Chromium (Docker image). */
  CHROMIUM_PATH: z.string().min(1).optional(),
  /** Turns all AI features off and hides them, whatever the admin set (ADR 0047). */
  AI_DISABLED: z.stringbool().default(false),
  /** Wayback Machine availability API (ADR 0061); only asked for users who opted in. */
  WAYBACK_API_URL: z.url().default('https://archive.org/wayback/available'),
  WAYBACK_SAVE_URL: z.url().default('https://web.archive.org/save'),
  /** Where Hacker News favorites are read from (ADR 0068; tests point it elsewhere). */
  HACKERNEWS_URL: z.url().default('https://news.ycombinator.com'),
  /** Largest file upload in MB (ADR 0060). */
  UPLOAD_MAX_MB: z.coerce.number().int().min(1).max(1024).default(25),
  /** Directory with the built web app (index.html + assets). */
  WEB_DIR: z.string().min(1).default(DEFAULT_WEB_DIR),
});

export interface Config {
  env: 'development' | 'production' | 'test';
  host: string;
  port: number;
  dataDir: string;
  /** Origin of PUBLIC_URL, e.g. `https://hort.example.org`; `undefined` when not configured. */
  publicOrigin: string | undefined;
  trustProxy: boolean;
  webDir: string;
  allowPrivateNetworks: boolean;
  linkCheck: boolean;
  archive: boolean;
  chromiumPath: string | undefined;
  aiDisabled: boolean;
  uploadMaxBytes: number;
  waybackApiUrl: string;
  /** Save Page Now of the Wayback Machine (ADR 0097). */
  waybackSaveUrl: string;
  hackerNewsUrl: string;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

/** Parses and validates the server configuration from environment variables. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  // Empty values (e.g. `PUBLIC_URL=` or `${PUBLIC_URL:-}` in compose files) count as unset.
  const defined = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const result = envSchema.safeParse(defined);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }
  const {
    NODE_ENV,
    HOST,
    PORT,
    DATA_DIR,
    PUBLIC_URL,
    TRUST_PROXY,
    WEB_DIR,
    ALLOW_PRIVATE_NETWORKS,
    LINK_CHECK,
    ARCHIVE,
    CHROMIUM_PATH,
    AI_DISABLED,
    UPLOAD_MAX_MB,
    WAYBACK_API_URL,
    WAYBACK_SAVE_URL,
    HACKERNEWS_URL,
  } = result.data;
  return {
    env: NODE_ENV,
    host: HOST,
    port: PORT,
    dataDir: DATA_DIR,
    publicOrigin: PUBLIC_URL ? new URL(PUBLIC_URL).origin : undefined,
    trustProxy: TRUST_PROXY,
    webDir: WEB_DIR,
    allowPrivateNetworks: ALLOW_PRIVATE_NETWORKS,
    linkCheck: LINK_CHECK,
    archive: ARCHIVE,
    chromiumPath: CHROMIUM_PATH,
    aiDisabled: AI_DISABLED,
    uploadMaxBytes: UPLOAD_MAX_MB * 1024 * 1024,
    waybackApiUrl: WAYBACK_API_URL,
    waybackSaveUrl: WAYBACK_SAVE_URL,
    hackerNewsUrl: HACKERNEWS_URL.replace(/\/+$/, ''),
  };
}

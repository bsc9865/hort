import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.js';

describe('loadConfig', () => {
  it('applies secure defaults', () => {
    expect(loadConfig({})).toEqual({
      webDir: expect.stringMatching(/apps[/\\]web[/\\]dist$/) as unknown,
      env: 'production',
      host: '0.0.0.0',
      port: 3000,
      dataDir: './data',
      publicOrigin: undefined,
      trustProxy: false,
      allowPrivateNetworks: false,
      linkCheck: true,
      archive: true,
      chromiumPath: undefined,
      aiDisabled: false,
      uploadMaxBytes: 25 * 1024 * 1024,
      waybackApiUrl: 'https://archive.org/wayback/available',
      waybackSaveUrl: 'https://web.archive.org/save',
      hackerNewsUrl: 'https://news.ycombinator.com',
    });
  });

  it('reads and coerces values', () => {
    const config = loadConfig({ NODE_ENV: 'development', PORT: '8080', DATA_DIR: '/data' });
    expect(config).toMatchObject({ env: 'development', port: 8080, dataDir: '/data' });
  });

  it('derives the public origin and proxy trust', () => {
    const config = loadConfig({ PUBLIC_URL: 'https://hort.example.org/app/', TRUST_PROXY: 'true' });
    expect(config).toMatchObject({ publicOrigin: 'https://hort.example.org', trustProxy: true });
  });

  it('treats empty variables as unset', () => {
    expect(loadConfig({ PUBLIC_URL: '', PORT: '', TRUST_PROXY: '' })).toMatchObject({
      publicOrigin: undefined,
      port: 3000,
      trustProxy: false,
    });
  });

  it('rejects non-http public URLs', () => {
    expect(() => loadConfig({ PUBLIC_URL: 'ftp://example.org' })).toThrow(ConfigError);
  });

  it('reports every invalid variable', () => {
    expect(() => loadConfig({ PORT: 'abc', NODE_ENV: 'staging' })).toThrow(ConfigError);
    try {
      loadConfig({ PORT: '70000', NODE_ENV: 'staging' });
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).problems).toHaveLength(2);
    }
  });
});

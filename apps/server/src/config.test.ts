import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.js';

describe('loadConfig', () => {
  it('applies secure defaults', () => {
    expect(loadConfig({})).toEqual({
      env: 'production',
      host: '0.0.0.0',
      port: 3000,
      dataDir: './data',
    });
  });

  it('reads and coerces values', () => {
    const config = loadConfig({ NODE_ENV: 'development', PORT: '8080', DATA_DIR: '/data' });
    expect(config).toMatchObject({ env: 'development', port: 8080, dataDir: '/data' });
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

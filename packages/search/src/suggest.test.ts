import { describe, expect, it } from 'vitest';
import { suggestOperator } from './suggest.js';

describe('suggestOperator', () => {
  it('names the command Hort knows for a familiar word', () => {
    expect(suggestOperator('rust collection:"YouTube-Abos"')).toEqual({
      typed: 'collection:"YouTube-Abos"',
      suggested: 'in:YouTube-Abos',
      query: 'rust in:YouTube-Abos',
    });
    expect(suggestOperator('-sammlung:"Alte Links" tags:dev')?.query).toBe(
      '-in:"Alte Links" tags:dev',
    );
  });

  it('leaves known commands, addresses and other text alone', () => {
    expect(suggestOperator('in:Work tag:dev is:unread')).toBeNull();
    expect(suggestOperator('https://example.org todo:call 10:30')).toBeNull();
    expect(suggestOperator('collection:')).toBeNull();
  });
});

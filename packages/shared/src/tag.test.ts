import { describe, expect, it } from 'vitest';
import { tagKey, tagListSchema, tagNameSchema } from './tag.js';

describe('tags', () => {
  it('normalizes names', () => {
    expect(tagNameSchema.parse('  ham   radio ')).toBe('ham radio');
    expect(tagNameSchema.safeParse('   ').success).toBe(false);
    expect(tagNameSchema.safeParse('x'.repeat(101)).success).toBe(false);
  });

  it('drops case-insensitive duplicates, Unicode-aware', () => {
    expect(tagListSchema.parse(['Ärger', 'ärger', 'Dev', 'dev ', 'DEV'])).toEqual(['Ärger', 'Dev']);
    expect(tagKey('ÄRGER')).toBe(tagKey('ärger'));
  });
});

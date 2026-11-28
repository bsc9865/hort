import { cleanupSuggestionsSchema } from '@hort/shared';
import { describe, expect, it } from 'vitest';
import { createClient, createTestApp } from '../test/harness.js';

describe('cleanup assistant', () => {
  it('proposes tag merges, unused tags, empty collections and counts duplicates', async () => {
    const ctx = createTestApp();
    const client = createClient(ctx.app);
    await client.post('/api/auth/register', {
      email: 'ada@example.org',
      password: 'correct horse',
    });
    const save = (url: string, tags: string[], collectionIds: string[] = []) =>
      client.post('/api/bookmarks', { url, tags, collectionIds });
    await save('https://a.example/', ['JavaScript']);
    await save('https://b.example/', ['java-script', 'rust']);
    await save('https://c.example/', ['javascript']);
    await save('https://c.example/', ['javascript']);
    await client.post('/api/tags', { name: 'Unused' });
    const full = (await (await client.post('/api/collections', { name: 'Full' })).json()) as {
      id: string;
    };
    await client.post('/api/collections', { name: 'Empty' });
    await save('https://d.example/', [], [full.id]);

    const result = cleanupSuggestionsSchema.parse(
      await (await client.get('/api/suggestions/cleanup')).json(),
    );
    expect(result.tagGroups).toHaveLength(1);
    // "javascript" reuses "JavaScript" (tags are case-insensitive); the most used one wins.
    expect(result.tagGroups[0]?.target.name).toBe('JavaScript');
    expect(result.tagGroups[0]?.sources.map((t) => t.name)).toEqual(['java-script']);
    expect(result.unusedTags.map((t) => t.name)).toEqual(['Unused']);
    expect(result.emptyCollections.map((c) => c.name)).toEqual(['Empty']);
    expect(result.duplicateGroups).toBe(1);
  });
});

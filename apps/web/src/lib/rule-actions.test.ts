import { describe, expect, it } from 'vitest';
import { emptyDraft, fromDraft, toDraft } from './rule-actions.js';

describe('rule action drafts', () => {
  it('turns drafts into actions and back', () => {
    expect(fromDraft({ ...emptyDraft('addTags'), tags: ' code, #lesen ,, ' })).toEqual({
      action: { type: 'addTags', tags: ['code', 'lesen'] },
    });
    expect(fromDraft({ ...emptyDraft('moveToCollection'), collectionId: 'c1' })).toEqual({
      action: { type: 'moveToCollection', collectionId: 'c1' },
    });
    expect(fromDraft({ ...emptyDraft('addToGroup'), groupId: 'g1' })).toEqual({
      action: { type: 'addToGroup', groupId: 'g1' },
    });
    expect(fromDraft(emptyDraft('pin'))).toEqual({ action: { type: 'pin' } });
    expect(toDraft({ type: 'removeTags', tags: ['a', 'b'] })).toMatchObject({ tags: 'a, b' });
    expect(toDraft({ type: 'addToCollection', collectionId: 'c1' })).toMatchObject({
      collectionId: 'c1',
    });
  });

  it('names the missing field', () => {
    expect(fromDraft({ ...emptyDraft('removeTags'), tags: ' , ' })).toEqual({ missing: 'tags' });
    expect(fromDraft(emptyDraft('addToCollection'))).toEqual({ missing: 'collection' });
    expect(fromDraft(emptyDraft('addToGroup'))).toEqual({ missing: 'group' });
  });
});

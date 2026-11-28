import { RULE_ACTION_TYPES, type RuleAction, type RuleActionType } from '@hort/shared';

/** One action row in the rule editor; only the field its type needs is used. */
export interface ActionDraft {
  type: RuleActionType;
  tags: string;
  collectionId: string;
  groupId: string;
}

export const ACTION_TYPES = RULE_ACTION_TYPES;

export const emptyDraft = (type: RuleActionType = 'addTags'): ActionDraft => ({
  type,
  tags: '',
  collectionId: '',
  groupId: '',
});

const splitTags = (value: string) =>
  value
    .split(',')
    .map((tag) => tag.trim().replace(/^#/, ''))
    .filter(Boolean);

export function toDraft(action: RuleAction): ActionDraft {
  const draft = emptyDraft(action.type);
  if (action.type === 'addTags' || action.type === 'removeTags')
    draft.tags = action.tags.join(', ');
  if (action.type === 'addToCollection' || action.type === 'moveToCollection') {
    draft.collectionId = action.collectionId;
  }
  if (action.type === 'addToGroup') draft.groupId = action.groupId;
  return draft;
}

/** The action, or which field is missing. */
export function fromDraft(
  draft: ActionDraft,
): { action: RuleAction } | { missing: 'tags' | 'collection' | 'group' } {
  switch (draft.type) {
    case 'addTags':
    case 'removeTags': {
      const tags = splitTags(draft.tags);
      return tags.length > 0 ? { action: { type: draft.type, tags } } : { missing: 'tags' };
    }
    case 'addToCollection':
    case 'moveToCollection':
      return draft.collectionId
        ? { action: { type: draft.type, collectionId: draft.collectionId } }
        : { missing: 'collection' };
    case 'addToGroup':
      return draft.groupId
        ? { action: { type: 'addToGroup', groupId: draft.groupId } }
        : { missing: 'group' };
    default:
      return { action: { type: draft.type } };
  }
}

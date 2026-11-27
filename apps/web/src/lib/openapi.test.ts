import { describe, expect, it } from 'vitest';
import rawSpec from '../../../../docs/openapi.json?raw';
import {
  curlFor,
  describeType,
  exampleFor,
  fieldsOf,
  filterGroups,
  groupOperations,
  operationId,
  resolveSchema,
  specSchema,
  type Spec,
} from './openapi.js';

// The committed spec of this repository: the docs page must handle everything in it.
const spec = specSchema.parse(JSON.parse(rawSpec)) as unknown as Spec;

describe('OpenAPI docs helpers', () => {
  it('groups every operation by tag with stable anchors', () => {
    const groups = groupOperations(spec);
    const count = groups.reduce((sum, group) => sum + group.operations.length, 0);
    const expected = Object.values(spec.paths).reduce(
      (sum, item) => sum + Object.keys(item).filter((k) => k !== 'parameters').length,
      0,
    );
    expect(count).toBe(expected);
    expect(groups.map((g) => g.tag)).toContain('Tags');
    expect(operationId('post', '/tags/{id}/undo')).toBe('post-tags-id-undo');
    const ids = groups.flatMap((g) => g.operations.map((o) => o.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('filters by words in path and summary', () => {
    const found = filterGroups(groupOperations(spec), 'merge tags');
    expect(found.flatMap((g) => g.operations.map((o) => o.path))).toContain('/tags/merge');
    expect(filterGroups(groupOperations(spec), 'nothing-matches-this')).toEqual([]);
  });

  it('describes types and resolves references', () => {
    expect(describeType(spec, { $ref: '#/components/schemas/Tag' })).toBe('Tag');
    expect(describeType(spec, { type: 'array', items: { type: 'string' } })).toBe('string[]');
    expect(describeType(spec, { enum: ['a', 'b'] })).toBe('"a" | "b"');
    expect(describeType(spec, { anyOf: [{ type: 'string' }, { type: 'null' }] })).toBe(
      'string | null',
    );
    expect(describeType(spec, { type: 'integer', minimum: 1, maximum: 100 })).toBe('integer 1–100');
    expect(resolveSchema(spec, { $ref: '#/components/schemas/Tag' }).properties).toHaveProperty(
      'name',
    );
    expect(
      fieldsOf(spec, { type: 'array', items: { $ref: '#/components/schemas/Tag' } }).properties,
    ).toHaveProperty('count');
  });

  it('builds examples and curl commands', () => {
    expect(exampleFor(spec, { $ref: '#/components/schemas/MergeTagsRequest' })).toEqual({
      sourceIds: ['string'],
      targetId: 'string',
    });
    const merge = groupOperations(spec)
      .flatMap((g) => g.operations)
      .find((o) => o.path === '/tags/merge');
    expect(merge && curlFor(spec, merge, 'https://hort.example.org')).toBe(
      [
        "curl -X POST 'https://hort.example.org/api/tags/merge'",
        '  -H "Authorization: Bearer $HORT_TOKEN"',
        "  -H 'Content-Type: application/json'",
        `  -d '{"sourceIds":["string"],"targetId":"string"}'`,
      ].join(' \\\n'),
    );
    // Every request body of the spec yields an example without throwing.
    for (const op of groupOperations(spec).flatMap((g) => g.operations)) {
      expect(() => curlFor(spec, op, 'http://x')).not.toThrow();
    }
  });
});

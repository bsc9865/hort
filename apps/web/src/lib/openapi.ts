import { z } from 'zod';

/** The parts of an OpenAPI 3.1 document the docs page shows (lenient: unknown keys are kept). */
export interface Schema {
  $ref?: string;
  type?: string | string[];
  format?: string;
  enum?: unknown[];
  const?: unknown;
  default?: unknown;
  description?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  anyOf?: Schema[];
  oneOf?: Schema[];
  allOf?: Schema[];
  additionalProperties?: boolean | Schema;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  example?: unknown;
}

export interface Parameter {
  $ref?: string;
  name: string;
  in: string;
  required?: boolean;
  description?: string;
  schema?: Schema;
}

export interface Operation {
  tags?: string[];
  summary?: string;
  description?: string;
  security?: Record<string, string[]>[];
  parameters?: Parameter[];
  requestBody?: { required?: boolean; content?: Record<string, { schema?: Schema }> };
  responses?: Record<
    string,
    { description?: string; content?: Record<string, { schema?: Schema }> }
  >;
}

export interface Spec {
  info: { title: string; version: string; description?: string };
  servers?: { url: string }[];
  paths: Record<string, Record<string, Operation>>;
  components?: {
    schemas?: Record<string, Schema>;
    parameters?: Record<string, Parameter>;
    securitySchemes?: Record<string, { type: string; description?: string }>;
  };
}

/** Only checks the outline; the document comes from our own server. */
export const specSchema = z.looseObject({
  info: z.looseObject({ title: z.string(), version: z.string() }),
  paths: z.record(z.string(), z.record(z.string(), z.looseObject({}))),
});

export const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

export interface DocOperation {
  /** Anchor id, e.g. `post-tags-merge`. */
  id: string;
  method: (typeof METHODS)[number];
  path: string;
  operation: Operation;
}

export interface DocGroup {
  tag: string;
  operations: DocOperation[];
}

export const operationId = (method: string, path: string) =>
  `${method}-${path}`
    .toLowerCase()
    .replace(/[{}]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Operations grouped by their first tag, in the order the spec lists them. */
export function groupOperations(spec: Spec): DocGroup[] {
  const groups = new Map<string, DocOperation[]>();
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const method of METHODS) {
      const operation = item[method];
      if (!operation) continue;
      const tag = operation.tags?.[0] ?? 'Other';
      groups.set(tag, [
        ...(groups.get(tag) ?? []),
        { id: operationId(method, path), method, path, operation },
      ]);
    }
  }
  return [...groups].map(([tag, operations]) => ({ tag, operations }));
}

/** Operations whose path, summary or description contain every word of `query`. */
export function filterGroups(groups: DocGroup[], query: string): DocGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return groups;
  return groups
    .map((group) => ({
      ...group,
      operations: group.operations.filter(({ method, path, operation }) => {
        const text =
          `${group.tag} ${method} ${path} ${operation.summary ?? ''} ${operation.description ?? ''}`.toLowerCase();
        return words.every((word) => text.includes(word));
      }),
    }))
    .filter((group) => group.operations.length > 0);
}

export const refName = (ref: string) => ref.split('/').pop() ?? ref;

/** Follows `$ref`s into components (bounded, so a self-reference cannot loop). */
export function resolveSchema(spec: Spec, schema: Schema | undefined, depth = 0): Schema {
  if (!schema) return {};
  if (schema.$ref && depth < 20) {
    const target = spec.components?.schemas?.[refName(schema.$ref)];
    return target ? resolveSchema(spec, target, depth + 1) : {};
  }
  return schema;
}

export function resolveParameter(spec: Spec, parameter: Parameter): Parameter {
  if (!parameter.$ref) return parameter;
  return spec.components?.parameters?.[refName(parameter.$ref)] ?? parameter;
}

const variants = (schema: Schema) => schema.anyOf ?? schema.oneOf;
const isNull = (schema: Schema) => schema.type === 'null';

/** A one-line type, e.g. `string (uri)`, `"a" | "b"`, `Tag[]`, `integer 1–100`, `User | null`. */
export function describeType(spec: Spec, schema: Schema | undefined): string {
  if (!schema) return 'any';
  if (schema.$ref) return refName(schema.$ref);
  if (schema.const !== undefined) return JSON.stringify(schema.const);
  if (schema.enum) return schema.enum.map((value) => JSON.stringify(value)).join(' | ');
  const options = variants(schema);
  if (options) return options.map((option) => describeType(spec, option)).join(' | ');
  if (schema.allOf?.length === 1) return describeType(spec, schema.allOf[0]);
  const type = Array.isArray(schema.type) ? schema.type.join(' | ') : schema.type;
  if (type === 'array') return `${describeType(spec, schema.items)}[]`;
  if (type === 'object' || (!type && schema.properties)) {
    if (!schema.properties && typeof schema.additionalProperties === 'object') {
      return `Record<string, ${describeType(spec, schema.additionalProperties)}>`;
    }
    return 'object';
  }
  const range =
    schema.minimum !== undefined || schema.maximum !== undefined
      ? ` ${String(schema.minimum ?? '…')}–${String(schema.maximum ?? '…')}`
      : '';
  const format = schema.format ? ` (${schema.format})` : '';
  return `${type ?? 'any'}${format}${range}`;
}

/** Whether the schema has properties worth showing as a nested table. */
export function hasFields(spec: Spec, schema: Schema | undefined): boolean {
  const resolved = resolveSchema(spec, schema);
  if (resolved.properties) return Object.keys(resolved.properties).length > 0;
  if (resolved.items) return hasFields(spec, resolved.items);
  const options = variants(resolved)?.filter((option) => !isNull(option));
  return options?.length === 1 ? hasFields(spec, options[0]) : false;
}

/** The object schema behind arrays and nullable unions (for the nested field table). */
export function fieldsOf(spec: Spec, schema: Schema | undefined): Schema {
  const resolved = resolveSchema(spec, schema);
  if (resolved.properties) return resolved;
  if (resolved.items) return fieldsOf(spec, resolved.items);
  const options = variants(resolved)?.filter((option) => !isNull(option));
  return options?.length === 1 ? fieldsOf(spec, options[0]) : resolved;
}

/** A plausible example value for a request body (defaults, first enum value, formats). */
export function exampleFor(spec: Spec, schema: Schema | undefined, depth = 0): unknown {
  const resolved = resolveSchema(spec, schema);
  if (resolved.example !== undefined) return resolved.example;
  if (resolved.default !== undefined) return resolved.default;
  if (resolved.const !== undefined) return resolved.const;
  if (resolved.enum) return resolved.enum[0];
  const options = variants(resolved)?.filter((option) => !isNull(option));
  if (options?.[0]) return exampleFor(spec, options[0], depth);
  if (resolved.allOf?.[0]) return exampleFor(spec, resolved.allOf[0], depth);
  const type = Array.isArray(resolved.type)
    ? resolved.type.find((t) => t !== 'null')
    : resolved.type;
  if (depth > 5) return null;
  switch (type) {
    case 'array':
      return [exampleFor(spec, resolved.items, depth + 1)];
    case 'boolean':
      return false;
    case 'integer':
    case 'number':
      return resolved.minimum ?? 0;
    case 'string':
      switch (resolved.format) {
        case 'date-time':
          return '2026-01-01T12:00:00.000Z';
        case 'uri':
        case 'url':
          return 'https://example.org/';
        case 'email':
          return 'ada@example.org';
        default:
          return 'string';
      }
    default: {
      const properties = resolved.properties ?? {};
      return Object.fromEntries(
        Object.entries(properties).map(([name, property]) => [
          name,
          exampleFor(spec, property, depth + 1),
        ]),
      );
    }
  }
}

export function jsonBodySchema(operation: Operation): Schema | undefined {
  return operation.requestBody?.content?.['application/json']?.schema;
}

const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`;

/** A ready-to-run curl command with an API token from `$HORT_TOKEN`. */
export function curlFor(spec: Spec, op: DocOperation, origin: string): string {
  const base = `${origin}${spec.servers?.[0]?.url ?? '/api'}`;
  const lines = [`curl -X ${op.method.toUpperCase()} ${shellQuote(base + op.path)}`];
  lines.push(`  -H "Authorization: Bearer $HORT_TOKEN"`);
  const body = jsonBodySchema(op.operation);
  if (body) {
    lines.push(`  -H 'Content-Type: application/json'`);
    lines.push(`  -d ${shellQuote(JSON.stringify(exampleFor(spec, body)))}`);
  } else if (op.operation.requestBody?.content?.['multipart/form-data']) {
    lines.push(`  -F 'file=@bookmarks.html'`);
  }
  return lines.join(' \\\n');
}

/** Whether the operation accepts API tokens / sessions (from the security requirement). */
export function authOf(operation: Operation): 'public' | 'signed-in' {
  return operation.security && operation.security.length > 0 ? 'signed-in' : 'public';
}

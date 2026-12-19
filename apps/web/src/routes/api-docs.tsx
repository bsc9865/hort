import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorAlert } from '../components/ErrorAlert.js';
import { Markdown } from '../lib/markdown.js';
import {
  authOf,
  curlFor,
  describeType,
  fieldsOf,
  filterGroups,
  groupOperations,
  hasFields,
  jsonBodySchema,
  resolveParameter,
  specSchema,
  type DocOperation,
  type Schema,
  type Spec,
} from '../lib/openapi.js';
import { useServerOrigin } from '../lib/server-origin.js';

/** Public reference of the REST API, rendered from the server's OpenAPI document (ADR 0040). */
export const Route = createFileRoute('/api-docs')({ component: ApiDocsPage });

const SPEC_URL = '/api/openapi.json';

const specQuery = {
  queryKey: ['openapi'] as const,
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Spec> => {
    const response = await fetch(SPEC_URL, { signal });
    if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
    return specSchema.parse(await response.json());
  },
  staleTime: Infinity,
};

const METHOD_STYLE: Record<string, string> = {
  get: 'bg-palette-blue/15',
  post: 'bg-palette-green/15',
  put: 'bg-palette-amber/20',
  patch: 'bg-palette-amber/20',
  delete: 'bg-palette-red/15',
};

function MethodBadge({ method }: { method: string }) {
  return (
    <span
      className={`inline-block w-16 shrink-0 rounded px-1.5 py-0.5 text-center font-mono text-xs font-semibold uppercase ${METHOD_STYLE[method] ?? ''}`}
    >
      {method}
    </span>
  );
}

function ApiDocsPage() {
  const { t } = useTranslation();
  const query = useQuery(specQuery);
  const [filter, setFilter] = useState('');
  const filterId = useId();
  const groups = useMemo(() => (query.data ? groupOperations(query.data) : []), [query.data]);
  const visible = useMemo(() => filterGroups(groups, filter), [groups, filter]);

  // Deep links (#post-tags-merge) work once the document has loaded.
  useEffect(() => {
    if (!query.data || !window.location.hash) return;
    document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [query.data]);

  return (
    <div className="min-h-screen bg-bg text-fg">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
          <Link to="/" className="font-semibold">
            Hort
          </Link>
          <span className="text-muted">{t('apiDocs.title')}</span>
          <a href={SPEC_URL} className="ml-auto text-sm underline">
            {t('apiDocs.download')}
          </a>
        </div>
      </header>
      <div className="mx-auto flex max-w-6xl gap-8 px-4 py-6">
        <nav
          aria-label={t('apiDocs.contents')}
          className="sticky top-4 hidden max-h-[calc(100vh-2rem)] w-56 shrink-0 overflow-y-auto text-sm lg:block"
        >
          <ul className="flex flex-col gap-1">
            {visible.map((group) => (
              <li key={group.tag}>
                <a href={`#tag-${group.tag}`} className="hover:underline">
                  {group.tag}
                </a>
                <span className="text-muted"> ({group.operations.length})</span>
              </li>
            ))}
          </ul>
        </nav>
        <main id="main" className="flex min-w-0 flex-1 flex-col gap-6">
          <h1 className="text-2xl font-semibold">{t('apiDocs.title')}</h1>
          <ErrorAlert error={query.error ? new Error('spec') : null} />
          {query.data ? <Intro spec={query.data} /> : null}
          <div className="flex flex-col gap-1">
            <label htmlFor={filterId} className="text-sm font-medium">
              {t('apiDocs.filter')}
            </label>
            <input
              id={filterId}
              type="search"
              value={filter}
              onChange={(event) => {
                setFilter(event.target.value);
              }}
              className="rounded-md border border-border bg-surface px-3 py-2 text-base"
            />
          </div>
          {query.isPending ? <p className="text-muted">{t('apiDocs.loading')}</p> : null}
          {query.data && visible.length === 0 ? <p>{t('apiDocs.noMatch')}</p> : null}
          {query.data
            ? visible.map((group) => (
                <section
                  key={group.tag}
                  id={`tag-${group.tag}`}
                  aria-labelledby={`tag-${group.tag}-title`}
                  className="flex flex-col gap-3"
                >
                  <h2 id={`tag-${group.tag}-title`} className="text-xl font-semibold">
                    {group.tag}
                  </h2>
                  {group.operations.map((op) => (
                    <OperationView key={op.id} spec={query.data} op={op} />
                  ))}
                </section>
              ))
            : null}
        </main>
      </div>
    </div>
  );
}

function Intro({ spec }: { spec: Spec }) {
  const { t } = useTranslation();
  const origin = useServerOrigin();
  return (
    <div className="flex flex-col gap-2 text-sm">
      {spec.info.description ? <p>{spec.info.description}</p> : null}
      <p>{t('apiDocs.auth')}</p>
      <pre className="overflow-x-auto rounded-md bg-surface p-3 font-mono text-xs">
        {`curl -H "Authorization: Bearer $HORT_TOKEN" ${origin}/api/bookmarks`}
      </pre>
      <p className="text-muted">{t('apiDocs.version', { version: spec.info.version })}</p>
    </div>
  );
}

function OperationView({ spec, op }: { spec: Spec; op: DocOperation }) {
  const origin = useServerOrigin();
  const { t } = useTranslation();
  const { operation } = op;
  const parameters = (operation.parameters ?? []).map((p) => resolveParameter(spec, p));
  const body = jsonBodySchema(operation);
  const multipart = operation.requestBody?.content?.['multipart/form-data']?.schema;
  return (
    <article
      id={op.id}
      aria-labelledby={`${op.id}-title`}
      className="flex scroll-mt-4 flex-col gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <h3 id={`${op.id}-title`} className="flex flex-wrap items-center gap-2">
        <MethodBadge method={op.method} />
        <code className="font-mono text-sm break-all">{op.path}</code>
        <span className="font-semibold">{operation.summary}</span>
        <a href={`#${op.id}`} className="text-sm text-muted hover:underline">
          <span aria-hidden="true">#</span>
          <span className="sr-only">
            {t('apiDocs.link', { name: operation.summary ?? op.path })}
          </span>
        </a>
      </h3>
      {operation.description ? <Markdown text={operation.description} className="text-sm" /> : null}
      <p className="text-xs text-muted">
        {authOf(operation) === 'public' ? t('apiDocs.public') : t('apiDocs.signedIn')}
      </p>

      {parameters.length > 0 ? (
        <div className="flex flex-col gap-1">
          <h4 className="text-sm font-semibold">{t('apiDocs.parameters')}</h4>
          <table className="w-full text-left text-sm">
            <thead className="text-muted">
              <tr>
                <th className="py-1 pr-3 font-medium">{t('apiDocs.name')}</th>
                <th className="py-1 pr-3 font-medium">{t('apiDocs.in')}</th>
                <th className="py-1 font-medium">{t('apiDocs.type')}</th>
              </tr>
            </thead>
            <tbody>
              {parameters.map((p) => (
                <tr key={`${p.in}-${p.name}`} className="border-t border-border align-top">
                  <td className="py-1 pr-3 font-mono">
                    {p.name}
                    {p.required ? <span title={t('apiDocs.required')}> *</span> : null}
                  </td>
                  <td className="py-1 pr-3">{p.in}</td>
                  <td className="py-1">
                    <code className="font-mono">{describeType(spec, p.schema)}</code>
                    {(p.description ?? p.schema?.description) ? (
                      <span className="block text-muted">
                        {p.description ?? p.schema?.description}
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {body ? (
        <div className="flex flex-col gap-1">
          <h4 className="text-sm font-semibold">
            {t('apiDocs.body')}{' '}
            <code className="font-mono font-normal">{describeType(spec, body)}</code>
          </h4>
          <Fields spec={spec} schema={body} depth={0} />
        </div>
      ) : null}
      {multipart ? (
        <div className="flex flex-col gap-1">
          <h4 className="text-sm font-semibold">{t('apiDocs.form')}</h4>
          <Fields spec={spec} schema={multipart} depth={0} />
        </div>
      ) : null}

      <div className="flex flex-col gap-1">
        <h4 className="text-sm font-semibold">{t('apiDocs.responses')}</h4>
        <ul className="flex flex-col gap-1 text-sm">
          {Object.entries(operation.responses ?? {}).map(([status, response]) => {
            const schema = response.content?.['application/json']?.schema;
            return (
              <li key={status}>
                <span className="font-mono font-semibold">{status}</span> {response.description}
                {schema ? (
                  <>
                    {' '}
                    <code className="font-mono text-muted">{describeType(spec, schema)}</code>
                    {status.startsWith('2') && hasFields(spec, schema) ? (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-muted">
                          {t('apiDocs.fields')}
                        </summary>
                        <Fields spec={spec} schema={schema} depth={0} />
                      </details>
                    ) : null}
                  </>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>

      <details>
        <summary className="cursor-pointer text-sm">{t('apiDocs.example')}</summary>
        <pre className="mt-1 overflow-x-auto rounded-md bg-bg p-3 font-mono text-xs">
          {curlFor(spec, op, origin)}
        </pre>
      </details>
    </article>
  );
}

/** Field table of an object schema; nested objects open on demand (bounded depth). */
function Fields({ spec, schema, depth }: { spec: Spec; schema: Schema; depth: number }) {
  const { t } = useTranslation();
  const object = fieldsOf(spec, schema);
  const entries = Object.entries(object.properties ?? {});
  if (entries.length === 0) return null;
  const required = new Set(object.required ?? []);
  return (
    <ul
      className={`flex flex-col gap-1 text-sm ${depth > 0 ? 'mt-1 border-l border-border pl-3' : ''}`}
    >
      {entries.map(([name, property]) => (
        <li key={name}>
          <code className="font-mono">{name}</code>
          {required.has(name) ? <span title={t('apiDocs.required')}> *</span> : null}{' '}
          <code className="font-mono text-muted">{describeType(spec, property)}</code>
          {property.description ? (
            <span className="text-muted"> – {property.description}</span>
          ) : null}
          {depth < 4 && hasFields(spec, property) ? (
            <details>
              <summary className="cursor-pointer text-xs text-muted">{t('apiDocs.fields')}</summary>
              <Fields spec={spec} schema={property} depth={depth + 1} />
            </details>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

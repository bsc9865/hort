import { getOperatorValues, setOperatorValues } from '@hort/search';
import { BOOKMARK_TYPES } from '@hort/shared';
import { useQuery } from '@tanstack/react-query';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { allTagsQuery } from '../api/tags.js';
import { Button } from './Button.js';
import { FilterIcon } from './icons.js';

const READ_STATES = ['unread', 'reading', 'read'] as const;
const isReadState = (value: string) => (READ_STATES as readonly string[]).includes(value);

/** YYYY-MM-DD of the day after `date` (before: is exclusive, the "to" field inclusive). */
function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
function previousDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

interface FilterBarProps {
  /** The current search query ('' when not searching). */
  query: string;
  /** Operators for the current context (collection, catalog, trash), added on the first filter. */
  context: string;
  onChange: (query: string) => void;
  /** Shown on the same line as the filter button (e.g. the layout switch). */
  toolbar?: ReactNode;
}

/**
 * Filters for the library. They are search operators: every control edits its operator in the
 * search query, so filters are visible in the search field, shareable via the URL and teach the
 * syntax (docs/search.md).
 */
export function FilterBar({ query, context, onChange, toolbar }: FilterBarProps) {
  const { t } = useTranslation();
  const id = useId();
  // Every tag: a cut-off list hid the rarest ones without a word.
  const tags = useQuery(allTagsQuery).data ?? [];
  const sortedTags = [...tags].sort((a, b) => a.name.localeCompare(b.name));

  const base = query.trim() === '' ? context : query;
  const first = (operator: string, accept: (v: string) => boolean = () => true) =>
    getOperatorValues(base, operator).find((v) => accept(v.toLowerCase())) ?? '';
  const apply = (operator: string, value: string, matches?: (v: string) => boolean) => {
    onChange(setOperatorValues(base, operator, value === '' ? [] : [value], matches).trim());
  };

  const tag = first('tag');
  const site = first('site');
  const type = first('type', (v) =>
    (BOOKMARK_TYPES as readonly string[]).includes(v),
  ).toLowerCase();
  const readState = first('is', isReadState).toLowerCase();
  const pinned = getOperatorValues(base, 'is').some((v) => v.toLowerCase() === 'pinned');
  const broken = getOperatorValues(base, 'is').some((v) => v.toLowerCase() === 'broken');
  const after = first('after');
  const before = first('before');
  const [siteText, setSiteText] = useState(site);
  const [lastSite, setLastSite] = useState(site);
  if (lastSite !== site) {
    setLastSite(site);
    setSiteText(site);
  }

  const activeCount = [tag, site, type, readState, pinned, broken, after, before].filter(
    Boolean,
  ).length;
  const active = activeCount > 0;
  // Collapsed behind a toggle (ADR 0091); open from the start while a filter is active.
  const [open, setOpen] = useState(active);
  const field = 'flex flex-col gap-1 text-sm';
  const control = 'rounded-md border border-border bg-surface px-2 py-1.5 text-sm';

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          className="gap-1.5 px-3 py-1.5"
          aria-expanded={open}
          aria-controls={`${id}-filters`}
          onClick={() => {
            setOpen(!open);
          }}
        >
          <FilterIcon />
          {active ? t('filters.toggleActive', { count: activeCount }) : t('filters.toggle')}
        </Button>
        {toolbar}
      </div>
      <section
        id={`${id}-filters`}
        aria-label={t('filters.label')}
        className={`${open ? 'flex' : 'hidden'} flex-wrap items-end gap-3 rounded-xl border border-border bg-surface p-3`}
      >
        <div className={field}>
          <label htmlFor={`${id}-tag`} className="font-medium">
            {t('filters.tag')}
          </label>
          <select
            id={`${id}-tag`}
            value={tag}
            onChange={(event) => {
              apply('tag', event.target.value);
            }}
            className={`${control} max-w-48`}
          >
            <option value="">{t('filters.any')}</option>
            {tag && !sortedTags.some((t2) => t2.name === tag) ? (
              <option value={tag}>{tag}</option>
            ) : null}
            {sortedTags.map((item) => (
              <option key={item.id} value={item.name}>
                {item.name} ({item.count})
              </option>
            ))}
          </select>
        </div>
        <form
          className={field}
          onSubmit={(event) => {
            event.preventDefault();
            apply('site', siteText.trim());
          }}
        >
          <label htmlFor={`${id}-site`} className="font-medium">
            {t('filters.site')}
          </label>
          <input
            id={`${id}-site`}
            type="text"
            inputMode="url"
            placeholder="github.com"
            value={siteText}
            onChange={(event) => {
              setSiteText(event.target.value);
            }}
            onBlur={() => {
              if (siteText.trim() !== site) apply('site', siteText.trim());
            }}
            className={`${control} w-40`}
          />
        </form>
        <div className={field}>
          <label htmlFor={`${id}-type`} className="font-medium">
            {t('filters.type')}
          </label>
          <select
            id={`${id}-type`}
            value={type}
            onChange={(event) => {
              apply('type', event.target.value);
            }}
            className={control}
          >
            <option value="">{t('filters.any')}</option>
            {BOOKMARK_TYPES.map((value) => (
              <option key={value} value={value}>
                {t(`filters.types.${value}`)}
              </option>
            ))}
          </select>
        </div>
        <div className={field}>
          <label htmlFor={`${id}-read`} className="font-medium">
            {t('filters.readState')}
          </label>
          <select
            id={`${id}-read`}
            value={readState}
            onChange={(event) => {
              apply('is', event.target.value, isReadState);
            }}
            className={control}
          >
            <option value="">{t('filters.any')}</option>
            {READ_STATES.map((value) => (
              <option key={value} value={value}>
                {t(`filters.readStates.${value}`)}
              </option>
            ))}
          </select>
        </div>
        <div className={field}>
          <label htmlFor={`${id}-after`} className="font-medium">
            {t('filters.from')}
          </label>
          <input
            id={`${id}-after`}
            type="date"
            value={after}
            onChange={(event) => {
              apply('after', event.target.value);
            }}
            className={control}
          />
        </div>
        <div className={field}>
          <label htmlFor={`${id}-before`} className="font-medium">
            {t('filters.to')}
          </label>
          <input
            id={`${id}-before`}
            type="date"
            // before: is exclusive; the field shows the last included day.
            value={before ? previousDay(before) : ''}
            onChange={(event) => {
              apply('before', event.target.value ? nextDay(event.target.value) : '');
            }}
            className={control}
          />
        </div>
        <label className="flex items-center gap-2 self-center text-sm">
          <input
            type="checkbox"
            checked={pinned}
            onChange={(event) => {
              apply('is', event.target.checked ? 'pinned' : '', (v) => v === 'pinned');
            }}
          />
          {t('filters.pinned')}
        </label>
        <label className="flex items-center gap-2 self-center text-sm">
          <input
            type="checkbox"
            checked={broken}
            onChange={(event) => {
              apply('is', event.target.checked ? 'broken' : '', (v) => v === 'broken');
            }}
          />
          {t('linkCheck.filter')}
        </label>
        {active ? (
          <Button
            variant="ghost"
            className="px-2 py-1 text-xs"
            onClick={() => {
              let next = base;
              for (const operator of ['tag', 'site', 'type', 'after', 'before']) {
                next = setOperatorValues(next, operator, []);
              }
              next = setOperatorValues(
                next,
                'is',
                [],
                (v) => isReadState(v) || v === 'pinned' || v === 'broken',
              );
              onChange(next.trim());
            }}
          >
            {t('filters.clear')}
          </Button>
        ) : null}
      </section>
    </>
  );
}

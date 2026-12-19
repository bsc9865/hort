import type { ExportFormat, HtmlExportStructure } from '@hort/shared';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HelpButton } from '../help/HelpButton.js';

/** Same-origin download URL; the session cookie authorizes it like any API call. */
function exportUrl(format: ExportFormat, structure: HtmlExportStructure): string {
  const params = new URLSearchParams({ format });
  if (format === 'html') params.set('structure', structure);
  return `/api/export?${params.toString()}`;
}

const linkClass =
  'inline-flex items-center justify-center self-start rounded-md border border-border bg-surface px-3 py-1.5 text-sm font-medium hover:bg-bg';

export function ExportSection() {
  const { t } = useTranslation();
  const structureName = useId();
  const [structure, setStructure] = useState<HtmlExportStructure>('collections');

  const formats: { format: ExportFormat; label: string; hint: string }[] = [
    { format: 'json', label: t('export.json'), hint: t('export.jsonHint') },
    { format: 'html', label: t('export.html'), hint: t('export.htmlHint') },
    { format: 'csv', label: t('export.csv'), hint: t('export.csvHint') },
    { format: 'markdown', label: t('export.markdown'), hint: t('export.markdownHint') },
    { format: 'obsidian', label: t('export.obsidian'), hint: t('export.obsidianHint') },
  ];

  return (
    <section
      aria-labelledby="export-title"
      className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-6"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 id="export-title" className="text-lg font-semibold">
          {t('export.title')}
        </h2>
        <HelpButton topic="export" label={t('export.title')} />
      </div>
      <p className="text-sm text-muted">{t('export.intro')}</p>
      <ul className="flex flex-col gap-4">
        {formats.map(({ format, label, hint }) => (
          <li key={format} className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">{label}</span>
            <span className="text-sm text-muted">{hint}</span>
            {format === 'html' ? (
              <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
                <legend className="mb-1 w-full text-sm text-muted">{t('export.structure')}:</legend>
                {(['collections', 'cockpit'] as const).map((value) => (
                  <label key={value} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name={structureName}
                      checked={structure === value}
                      onChange={() => {
                        setStructure(value);
                      }}
                    />
                    {value === 'collections'
                      ? t('export.structureCollections')
                      : t('export.structureCockpit')}
                  </label>
                ))}
              </fieldset>
            ) : null}
            <a href={exportUrl(format, structure)} download className={linkClass}>
              {t('export.download', {
                format:
                  format === 'markdown'
                    ? 'Markdown'
                    : format === 'obsidian'
                      ? 'ZIP'
                      : format.toUpperCase(),
              })}
            </a>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted">{t('export.imagesNote')}</p>
    </section>
  );
}

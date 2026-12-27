import { suggestOperator } from '@hort/search';
import { Trans } from 'react-i18next';

/**
 * A search command Hort knows under another name (`collection:` → `in:`) is searched as plain
 * text and usually finds nothing: say so, and offer the command Hort understands.
 */
export function OperatorHint({ q, onApply }: { q: string; onApply: (query: string) => void }) {
  const suggestion = suggestOperator(q);
  if (!suggestion) return null;
  return (
    <p role="status" className="text-sm text-muted">
      <Trans
        i18nKey="search.operatorHint"
        values={{ typed: suggestion.typed, suggested: suggestion.suggested }}
        components={{
          code: <code className="rounded bg-surface-muted px-1 font-mono text-[0.9em]" />,
          apply: (
            <button
              type="button"
              className="font-medium text-accent underline"
              onClick={() => {
                onApply(suggestion.query);
              }}
            />
          ),
        }}
      />
    </p>
  );
}

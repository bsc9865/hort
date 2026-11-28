import type { AskResponse } from '@hort/shared';
import { ASK_HISTORY_MAX, ASK_QUESTION_MAX } from '@hort/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { aiStatusQuery } from '../../api/ai.js';
import { api, unwrap } from '../../api/client.js';
import { Button } from '../../components/Button.js';
import { ErrorAlert } from '../../components/ErrorAlert.js';
import { Markdown } from '../../lib/markdown.js';
import { openTracking } from '../../lib/opens.js';

/** "Ask your library" (ADR 0063): answers from the person's own bookmarks, with sources. */
export const Route = createFileRoute('/_app/ask')({ component: AskPage });

interface Turn {
  question: string;
  answer: AskResponse;
}

function AskPage() {
  const { t } = useTranslation();
  const status = useQuery(aiStatusQuery).data;
  const questionId = useId();
  const [question, setQuestion] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const asked = question.trim();
    if (asked === '' || busy) return;
    const history = turns
      .flatMap((turn) => [
        { role: 'user' as const, content: turn.question },
        { role: 'assistant' as const, content: turn.answer.answer },
      ])
      .slice(-ASK_HISTORY_MAX);
    setBusy(true);
    setError(null);
    unwrap(api.POST('/ai/ask', { body: { question: asked, history } }))
      .then((answer) => {
        setTurns((current) => [...current, { question: asked, answer }]);
        setQuestion('');
      })
      .catch((caught: unknown) => {
        setError(caught);
      })
      .finally(() => {
        setBusy(false);
      });
  };

  if (status && !status.features.chat) {
    return (
      <div className="flex max-w-3xl flex-col gap-3">
        <h1 className="text-2xl font-semibold">{t('ask.title')}</h1>
        <p className="text-sm text-muted">{t('ask.unavailable')}</p>
      </div>
    );
  }

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t('ask.title')}</h1>
        <p className="text-sm text-muted">{t('ask.intro')}</p>
      </div>
      {turns.length > 0 ? (
        <ol aria-label={t('ask.conversation')} className="flex flex-col gap-4">
          {turns.map((turn, index) => (
            <li key={index} className="flex flex-col gap-2">
              <p className="self-end rounded-xl bg-accent/15 px-4 py-2 text-sm">{turn.question}</p>
              <div className="rounded-xl border border-border bg-surface p-4">
                <Markdown text={turn.answer.answer} className="text-sm" />
                {turn.answer.sources.length > 0 ? (
                  <ol
                    aria-label={t('ask.sources')}
                    className="mt-3 flex flex-col gap-1 border-t border-border pt-2 text-sm"
                  >
                    {turn.answer.sources.map((source) => (
                      <li key={source.n}>
                        [{source.n}]{' '}
                        {/^https?:\/\//.test(source.url) ? (
                          <a
                            href={source.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline"
                            {...openTracking(source.id)}
                          >
                            {source.title}
                          </a>
                        ) : (
                          <Link
                            to="/library"
                            search={{ q: `"${source.title}"` }}
                            className="underline"
                          >
                            {source.title}
                          </Link>
                        )}
                      </li>
                    ))}
                  </ol>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      ) : null}
      <ErrorAlert error={error} />
      <form onSubmit={submit} className="flex flex-col gap-2">
        <label htmlFor={questionId} className="text-sm font-medium">
          {t('ask.question')}
        </label>
        <textarea
          id={questionId}
          rows={3}
          maxLength={ASK_QUESTION_MAX}
          value={question}
          onChange={(event) => {
            setQuestion(event.target.value);
          }}
          onKeyDown={(event) => {
            // Enter asks, Shift+Enter makes a new line.
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder={t('ask.placeholder')}
          className="rounded-md border border-border bg-surface px-3 py-2 text-base"
        />
        <div className="flex gap-2">
          <Button type="submit" disabled={busy || question.trim() === ''}>
            {busy ? t('ask.thinking') : t('ask.submit')}
          </Button>
          {turns.length > 0 ? (
            <Button
              variant="secondary"
              onClick={() => {
                setTurns([]);
              }}
            >
              {t('ask.newConversation')}
            </Button>
          ) : null}
        </div>
      </form>
    </div>
  );
}

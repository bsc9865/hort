import { AI_PROVIDERS, type AiSettings, type AiTestResult } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { aiKeys, aiSettingsQuery, aiStatusQuery, saveAiSettings, testAi } from '../api/ai.js';
import { bookmarkKeys } from '../api/bookmarks.js';
import { settingsKeys, settingsQuery, updateSettings } from '../api/settings.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TextField } from './TextField.js';
import { useToast } from './Toast.js';
import { HelpButton } from '../help/HelpButton.js';

const box = 'flex flex-col gap-4 rounded-xl border border-border bg-surface p-6';

/** Personal AI switches and the state of the semantic index (ADR 0047). */
export function AiPersonalSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const status = useQuery({
    ...aiStatusQuery,
    // While indexing, show progress.
    refetchInterval: (query) => {
      const index = query.state.data?.index;
      return query.state.data?.features.semanticSearch && index && index.embedded < index.total
        ? 3000
        : false;
    },
  });
  const settings = useQuery(settingsQuery);
  const [error, setError] = useState<unknown>(null);
  const data = status.data;
  if (!data || data.disabledByServer) return null;
  const offered = data.offered;
  if (
    !offered.semanticSearch &&
    !offered.tagSuggestions &&
    !offered.summaries &&
    !offered.chat &&
    !offered.organize
  ) {
    return null;
  }

  const toggle = (change: {
    aiSemanticSearch?: boolean;
    aiTagSuggestions?: boolean;
    aiSummaries?: boolean;
    aiChat?: boolean;
    aiOrganize?: boolean;
  }) => {
    setError(null);
    updateSettings(change).then(
      async (saved) => {
        queryClient.setQueryData(settingsKeys.all, saved);
        await queryClient.invalidateQueries({ queryKey: aiKeys.all });
        await queryClient.invalidateQueries({ queryKey: bookmarkKeys.all });
        toast(t('ai.personalSaved'));
      },
      (caught: unknown) => {
        setError(caught);
      },
    );
  };

  return (
    <section aria-labelledby="ai-personal-title" className={box}>
      <h2 id="ai-personal-title" className="text-lg font-semibold">
        {t('ai.personalTitle')}
      </h2>
      <ErrorAlert error={error} />
      {data.offered.semanticSearch ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={settings.data?.aiSemanticSearch ?? true}
            onChange={(event) => {
              toggle({ aiSemanticSearch: event.target.checked });
            }}
          />
          <span>
            {t('ai.semanticSearch')}
            <span className="block text-xs text-muted">{t('ai.semanticSearchHint')}</span>
          </span>
        </label>
      ) : null}
      {data.offered.tagSuggestions ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={settings.data?.aiTagSuggestions ?? true}
            onChange={(event) => {
              toggle({ aiTagSuggestions: event.target.checked });
            }}
          />
          <span>
            {t('ai.tagSuggestions')}
            <span className="block text-xs text-muted">{t('ai.tagSuggestionsHint')}</span>
          </span>
        </label>
      ) : null}
      {data.offered.summaries ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={settings.data?.aiSummaries ?? true}
            onChange={(event) => {
              toggle({ aiSummaries: event.target.checked });
            }}
          />
          <span>
            {t('ai.summaries')}
            <span className="block text-xs text-muted">{t('ai.summariesHint')}</span>
          </span>
        </label>
      ) : null}
      {data.offered.chat ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={settings.data?.aiChat ?? true}
            onChange={(event) => {
              toggle({ aiChat: event.target.checked });
            }}
          />
          <span>
            {t('ai.chat')}
            <span className="block text-xs text-muted">{t('ai.chatHint')}</span>
          </span>
        </label>
      ) : null}
      {data.offered.organize ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-1"
            checked={settings.data?.aiOrganize ?? true}
            onChange={(event) => {
              toggle({ aiOrganize: event.target.checked });
            }}
          />
          <span>
            {t('ai.organize')}
            <span className="block text-xs text-muted">{t('ai.organizeHint')}</span>
          </span>
        </label>
      ) : null}
      {data.features.semanticSearch ? (
        <p className="text-sm text-muted" role="status">
          {t('ai.indexProgress', { embedded: data.index.embedded, total: data.index.total })}
        </p>
      ) : null}
    </section>
  );
}

/** Admin: model server for the whole instance (ADR 0047). Hidden when AI_DISABLED is set. */
export function AiAdminSection() {
  const { t } = useTranslation();
  const status = useQuery(aiStatusQuery);
  const disabled = status.data?.disabledByServer ?? true;
  const settings = useQuery({ ...aiSettingsQuery, enabled: !disabled });
  if (disabled) return null;
  return (
    <section aria-labelledby="ai-admin-title" className={box}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="ai-admin-title" className="text-lg font-semibold">
          {t('ai.adminTitle')}
        </h2>
        <HelpButton topic="adminAi" label={t('ai.adminTitle')} />
      </div>
      <p className="text-sm text-muted">{t('ai.adminIntro')}</p>
      <ErrorAlert error={settings.error} />
      {settings.data ? <AiAdminForm settings={settings.data} /> : null}
    </section>
  );
}

function AiAdminForm({ settings }: { settings: AiSettings }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const providerId = useId();
  const [draft, setDraft] = useState(settings);
  const [apiKey, setApiKey] = useState('');
  const [removeKey, setRemoveKey] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<AiTestResult | null>(null);
  const set = (patch: Partial<AiSettings>) => {
    setDraft((current) => ({ ...current, ...patch }));
  };

  const onSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const { hasApiKey: _hasApiKey, ...rest } = draft;
    saveAiSettings({
      ...rest,
      ...(removeKey ? { apiKey: '' } : apiKey ? { apiKey } : {}),
    }).then(
      async (saved) => {
        setBusy(false);
        setDraft(saved);
        setApiKey('');
        setRemoveKey(false);
        queryClient.setQueryData(aiKeys.settings, saved);
        await queryClient.invalidateQueries({ queryKey: aiKeys.status });
        toast(t('ai.saved'));
      },
      (caught: unknown) => {
        setBusy(false);
        setError(caught);
      },
    );
  };

  const runTest = () => {
    setTest(null);
    setError(null);
    // What the form shows, saved or not; a key typed in is tried, otherwise the stored one.
    testAi({
      provider: draft.provider,
      baseUrl: draft.baseUrl,
      embeddingModel: draft.embeddingModel,
      ...(removeKey ? { apiKey: '' } : apiKey ? { apiKey } : {}),
    }).then(setTest, (caught: unknown) => {
      setError(caught);
    });
  };

  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
      <ErrorAlert
        error={error}
        fields={{
          baseUrl: t('ai.baseUrl'),
          apiKey: t('ai.apiKey'),
          embeddingModel: t('ai.embeddingModel'),
          chatModel: t('ai.chatModel'),
        }}
      />
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(event) => {
            set({ enabled: event.target.checked });
          }}
        />
        {t('ai.enabled')}
      </label>
      <div className="flex flex-col gap-1">
        <label htmlFor={providerId} className="text-sm font-medium">
          {t('ai.provider')}
        </label>
        <select
          id={providerId}
          value={draft.provider}
          onChange={(event) => {
            const provider = AI_PROVIDERS.find((value) => value === event.target.value);
            if (provider) set({ provider });
          }}
          className="rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
        >
          {AI_PROVIDERS.map((provider) => (
            <option key={provider} value={provider}>
              {t(`ai.providers.${provider}`)}
            </option>
          ))}
        </select>
      </div>
      <TextField
        label={t('ai.baseUrl')}
        hint={draft.provider === 'ollama' ? t('ai.baseUrlHintOllama') : t('ai.baseUrlHintOpenai')}
        type="url"
        value={draft.baseUrl}
        onChange={(event) => {
          set({ baseUrl: event.target.value });
        }}
      />
      <TextField
        label={t('ai.apiKey')}
        hint={settings.hasApiKey ? t('ai.apiKeyStored') : t('ai.apiKeyHint')}
        type="password"
        autoComplete="off"
        value={apiKey}
        disabled={removeKey}
        onChange={(event) => {
          setApiKey(event.target.value);
        }}
      />
      {settings.hasApiKey ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={removeKey}
            onChange={(event) => {
              setRemoveKey(event.target.checked);
            }}
          />
          {t('ai.removeKey')}
        </label>
      ) : null}
      <TextField
        label={t('ai.embeddingModel')}
        hint={t('ai.embeddingModelHint')}
        value={draft.embeddingModel}
        onChange={(event) => {
          set({ embeddingModel: event.target.value });
        }}
      />
      <TextField
        label={t('ai.chatModel')}
        hint={t('ai.chatModelHint')}
        value={draft.chatModel}
        onChange={(event) => {
          set({ chatModel: event.target.value });
        }}
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">{t('ai.features')}</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.semanticSearch}
            onChange={(event) => {
              set({ semanticSearch: event.target.checked });
            }}
          />
          {t('ai.semanticSearch')}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.tagSuggestions}
            onChange={(event) => {
              set({ tagSuggestions: event.target.checked });
            }}
          />
          {t('ai.tagSuggestions')}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.summaries}
            onChange={(event) => {
              set({ summaries: event.target.checked });
            }}
          />
          {t('ai.summaries')}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.chat}
            onChange={(event) => {
              set({ chat: event.target.checked });
            }}
          />
          {t('ai.chat')}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.organize}
            onChange={(event) => {
              set({ organize: event.target.checked });
            }}
          />
          {t('ai.organize')}
        </label>
      </fieldset>
      {test ? (
        <p role="status" className={test.ok ? 'text-sm' : 'text-sm text-danger'}>
          {test.ok
            ? t('ai.testOk', { dimensions: test.dimensions ?? 0, ms: test.durationMs })
            : test.reason === 'no_address'
              ? t('ai.testNoAddress')
              : t('ai.testFailed', { error: test.error ?? '' })}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {t('ai.save')}
        </Button>
        <Button variant="secondary" onClick={runTest}>
          {t('ai.test')}
        </Button>
      </div>
    </form>
  );
}

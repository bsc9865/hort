import type { TwoFactorSetup } from '@hort/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  disableTwoFactor,
  enableTwoFactor,
  newRecoveryCodes,
  startTwoFactorSetup,
  twoFactorKeys,
  twoFactorStatusQuery,
} from '../api/auth.js';
import { formString } from '../lib/form.js';
import { validateRequired } from '../lib/validation.js';
import { Button } from './Button.js';
import { ErrorAlert } from './ErrorAlert.js';
import { TextField } from './TextField.js';
import { useToast } from './Toast.js';
import { downloadErrorKey, useSavedDownloadToast } from './DesktopDownloads.js';
import { desktop, isDesktop } from '../lib/desktop.js';

type Step =
  | { kind: 'idle' }
  | { kind: 'password' }
  | { kind: 'scan'; setup: TwoFactorSetup }
  | { kind: 'codes'; codes: string[] }
  | { kind: 'confirm'; action: 'disable' | 'newCodes' };

/** Settings section: turn two-factor sign-in (TOTP) on and off, recovery codes (ADR 0038). */
export function TwoFactorSection() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const toast = useToast();
  const status = useQuery(twoFactorStatusQuery);
  const [step, setStep] = useState<Step>({ kind: 'idle' });
  const [error, setError] = useState<unknown>(null);
  const [fieldError, setFieldError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const refresh = () => queryClient.invalidateQueries({ queryKey: twoFactorKeys.status });
  const reset = () => {
    setStep({ kind: 'idle' });
    setError(null);
    setFieldError(undefined);
  };
  /** Runs a request from a form; errors stay in the form. */
  const run = (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    work().then(
      () => {
        setBusy(false);
      },
      (caught: unknown) => {
        setBusy(false);
        setError(caught);
      },
    );
  };
  const required = (value: string) => {
    const message = validateRequired(value, t);
    setFieldError(message);
    return message === undefined;
  };

  const onPassword = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const password = formString(new FormData(event.currentTarget), 'password');
    if (!required(password)) return;
    run(async () => {
      setStep({ kind: 'scan', setup: await startTwoFactorSetup(password) });
    });
  };
  const onEnable = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const code = formString(new FormData(event.currentTarget), 'code');
    if (!required(code)) return;
    run(async () => {
      const codes = await enableTwoFactor(code);
      await refresh();
      toast(t('twoFactor.enabled'));
      setStep({ kind: 'codes', codes });
    });
  };
  const onConfirm = (action: 'disable' | 'newCodes') => (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = formString(data, 'password');
    const code = formString(data, 'code');
    if (!required(password) || !required(code)) return;
    run(async () => {
      if (action === 'disable') {
        await disableTwoFactor({ password, code });
        await refresh();
        toast(t('twoFactor.disabled'));
        reset();
      } else {
        const { recoveryCodes } = await newRecoveryCodes({ password, code });
        await refresh();
        setStep({ kind: 'codes', codes: recoveryCodes });
      }
    });
  };

  const enabled = status.data?.enabled ?? false;

  // Each step replaces the button that started it: move the focus to the step's first field.
  const stepArea = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (step.kind === 'idle') return;
    stepArea.current?.querySelector<HTMLElement>('input, h3[tabindex]')?.focus();
  }, [step.kind]);

  return (
    <section
      aria-labelledby="two-factor-title"
      className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-6"
    >
      <h2 id="two-factor-title" className="text-lg font-semibold">
        {t('twoFactor.title')}
      </h2>
      <p className="text-sm text-muted">{t('twoFactor.intro')}</p>
      <ErrorAlert error={status.error} />
      {status.data ? (
        <p className="text-sm" aria-live="polite">
          <strong>{enabled ? t('twoFactor.statusOn') : t('twoFactor.statusOff')}</strong>
          {enabled
            ? ` ${t('twoFactor.codesLeft', { count: status.data.recoveryCodesLeft })}`
            : null}
        </p>
      ) : null}

      {step.kind === 'idle' && status.data ? (
        <div className="flex flex-wrap gap-2">
          {enabled ? (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setStep({ kind: 'confirm', action: 'newCodes' });
                }}
              >
                {t('twoFactor.newCodes')}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setStep({ kind: 'confirm', action: 'disable' });
                }}
              >
                {t('twoFactor.disable')}
              </Button>
            </>
          ) : (
            <Button
              onClick={() => {
                setStep({ kind: 'password' });
              }}
            >
              {t('twoFactor.start')}
            </Button>
          )}
        </div>
      ) : null}

      <div ref={stepArea} className="contents">
        {step.kind === 'password' ? (
          <form noValidate onSubmit={onPassword} className="flex max-w-md flex-col gap-3">
            <ErrorAlert error={error} />
            <TextField
              label={t('twoFactor.password')}
              name="password"
              type="password"
              autoComplete="current-password"
              required
              error={fieldError}
            />
            <div className="flex gap-2">
              <Button type="submit" disabled={busy}>
                {t('twoFactor.continue')}
              </Button>
              <Button variant="secondary" onClick={reset}>
                {t('twoFactor.cancel')}
              </Button>
            </div>
          </form>
        ) : null}

        {step.kind === 'scan' ? (
          <form noValidate onSubmit={onEnable} className="flex max-w-md flex-col gap-3">
            <p className="text-sm">{t('twoFactor.scan')}</p>
            <img
              src={step.setup.qrCode}
              alt={t('twoFactor.qrAlt')}
              width={200}
              height={200}
              className="rounded-md bg-white p-2"
            />
            <div className="flex flex-col gap-1 text-sm">
              <span className="font-medium">{t('twoFactor.secret')}</span>
              <code
                className="rounded bg-bg px-2 py-1 font-mono break-all"
                data-testid="totp-secret"
              >
                {step.setup.secret.replace(/(.{4})/g, '$1 ').trim()}
              </code>
            </div>
            <ErrorAlert error={error} />
            <TextField
              label={t('twoFactor.code')}
              hint={t('twoFactor.codeHint')}
              name="code"
              autoComplete="one-time-code"
              inputMode="numeric"
              required
              error={fieldError}
            />
            <div className="flex gap-2">
              <Button type="submit" disabled={busy}>
                {t('twoFactor.enable')}
              </Button>
              <Button variant="secondary" onClick={reset}>
                {t('twoFactor.cancel')}
              </Button>
            </div>
          </form>
        ) : null}

        {step.kind === 'codes' ? (
          <RecoveryCodesView
            codes={step.codes}
            onDone={() => {
              reset();
            }}
          />
        ) : null}

        {step.kind === 'confirm' ? (
          <form
            noValidate
            onSubmit={onConfirm(step.action)}
            className="flex max-w-md flex-col gap-3"
            aria-label={
              step.action === 'disable' ? t('twoFactor.disableTitle') : t('twoFactor.newCodesTitle')
            }
          >
            <h3 className="font-semibold">
              {step.action === 'disable'
                ? t('twoFactor.disableTitle')
                : t('twoFactor.newCodesTitle')}
            </h3>
            {step.action === 'newCodes' ? (
              <p className="text-sm text-muted">{t('twoFactor.newCodesHint')}</p>
            ) : null}
            <ErrorAlert error={error} />
            <TextField
              label={t('twoFactor.password')}
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
            <TextField
              label={t('twoFactor.confirmCode')}
              name="code"
              autoComplete="one-time-code"
              required
              error={fieldError}
            />
            <div className="flex gap-2">
              <Button type="submit" disabled={busy}>
                {step.action === 'disable' ? t('twoFactor.disable') : t('twoFactor.create')}
              </Button>
              <Button variant="secondary" onClick={reset}>
                {t('twoFactor.cancel')}
              </Button>
            </div>
          </form>
        ) : null}
      </div>
    </section>
  );
}

function RecoveryCodesView({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const { t } = useTranslation();
  const toast = useToast();
  const text = `${codes.join('\n')}\n`;
  const showSaved = useSavedDownloadToast();
  const download = () => {
    const blob = new Blob([text], { type: 'text/plain' });
    if (isDesktop) {
      desktop.saveFile('hort-recovery-codes.txt', blob).then(showSaved, (error: unknown) => {
        console.warn('The recovery codes could not be saved', error);
        toast(t(downloadErrorKey(error)));
      });
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'hort-recovery-codes.txt';
    link.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="flex max-w-md flex-col gap-3" role="region" aria-labelledby="recovery-title">
      <h3 id="recovery-title" tabIndex={-1} className="font-semibold outline-none">
        {t('twoFactor.recoveryTitle')}
      </h3>
      <p className="text-sm">{t('twoFactor.recoveryIntro')}</p>
      <ul
        aria-label={t('twoFactor.recoveryTitle')}
        className="grid grid-cols-2 gap-1 rounded-md bg-bg p-3 font-mono text-sm"
      >
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="secondary"
          onClick={() => {
            navigator.clipboard.writeText(text).then(
              () => {
                toast(t('twoFactor.copied'));
              },
              () => {
                // Clipboard refused (permissions): the codes stay visible to copy by hand.
                download();
              },
            );
          }}
        >
          {t('twoFactor.copy')}
        </Button>
        <Button variant="secondary" onClick={download}>
          {t('twoFactor.download')}
        </Button>
        <Button onClick={onDone}>{t('twoFactor.recoveryDone')}</Button>
      </div>
    </div>
  );
}

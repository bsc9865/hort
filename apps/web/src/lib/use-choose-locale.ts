import type { Locale } from '@hort/shared';
import { useQueryClient } from '@tanstack/react-query';
import { api, unwrap } from '../api/client.js';
import { meQuery } from '../api/auth.js';
import { changeLocale } from '../i18n.js';

/**
 * Picking a language: shown at once, remembered in the browser and – when signed in – in the
 * account, so it stays after the next sign-in (e-mails and exports use it too).
 */
export function useChooseLocale(): (locale: Locale) => void {
  const queryClient = useQueryClient();
  return (locale) => {
    void changeLocale(locale);
    unwrap(api.PUT('/settings/locale', { body: { locale } })).then(
      () => queryClient.invalidateQueries({ queryKey: meQuery.queryKey }),
      (error: unknown) => {
        // Signed out or offline: the browser keeps the choice.
        console.warn('The language could not be saved in the account', error);
      },
    );
  };
}

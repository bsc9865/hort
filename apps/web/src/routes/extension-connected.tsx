import { createFileRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { AuthCard } from '../components/AuthCard.js';

/**
 * Where "Connect with Hort" in the browser extension ends (ADR 0102): the extension reads the
 * one-time code from this page's address, exchanges it and closes the tab. The page itself only
 * says so, for the moment before that, or when the extension is gone.
 */
export const Route = createFileRoute('/extension-connected')({
  component: ExtensionConnectedPage,
});

function ExtensionConnectedPage() {
  const { t } = useTranslation();
  return (
    <AuthCard title={t('desktop.grant.extensionDoneTitle')}>
      <p role="status" className="text-sm">
        {t('desktop.grant.extensionDoneText')}
      </p>
    </AuthCard>
  );
}

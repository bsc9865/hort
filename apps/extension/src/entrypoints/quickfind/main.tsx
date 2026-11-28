import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QuickFind } from '../../components/QuickFind.js';
import { quickFindDeps } from '../../lib/browser-deps.js';
import { initI18n } from '../../lib/i18n.js';
import '../../styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

void initI18n().then(() => {
  createRoot(root).render(
    <StrictMode>
      <QuickFind deps={quickFindDeps} />
    </StrictMode>,
  );
});

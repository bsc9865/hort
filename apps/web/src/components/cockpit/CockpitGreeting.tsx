import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { dueCountQuery, rediscoverQuery } from '../../api/rediscover.js';

function partOfDay(hour: number) {
  if (hour < 5) return 'night' as const;
  if (hour < 11) return 'morning' as const;
  if (hour < 18) return 'day' as const;
  if (hour < 23) return 'evening' as const;
  return 'night' as const;
}

/** "Good evening" with the week in numbers and due reminders (docs/DESIGN.md). */
export function CockpitGreeting() {
  const { t } = useTranslation();
  const rediscover = useQuery(rediscoverQuery(0));
  const due = useQuery(dueCountQuery);
  const part = partOfDay(new Date().getHours());
  const facts = [
    rediscover.data ? t('cockpit.greeting.week', rediscover.data.week) : null,
    due.data ? t('cockpit.greeting.due', { count: due.data }) : null,
  ].filter((fact): fact is string => fact !== null);
  return (
    <p className="mt-1.5 text-[0.9375rem] text-muted">
      {t(`cockpit.greeting.${part}`)}
      {facts.length > 0 ? ` · ${facts.join(' · ')}` : ''}
    </p>
  );
}

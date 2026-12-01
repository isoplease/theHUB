import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { useLanguage } from '../i18n';
import { formatTrackedDate, localDateKey, nearestUpcomingDateEvent } from '../services/dateTracker';
import { subscribeToSharedDateEvents } from '../services/firebaseSharedDates';
import { listenForSharedNotesAuth } from '../services/firebaseSharedNotes';
import type { DateEventItem } from '../types/app';

interface UpcomingDateLineProps {
  readonly localEvents: readonly DateEventItem[];
}

// Header line under the counters: the single nearest date from this PC's Date Tracker
// list and, when the Google account is connected, the shared ("Ortak") list.
export function UpcomingDateLine({ localEvents }: UpcomingDateLineProps) {
  const { t } = useLanguage();
  const [user, setUser] = useState<User | null>(null);
  const [sharedEvents, setSharedEvents] = useState<DateEventItem[]>([]);
  const [todayKey, setTodayKey] = useState(localDateKey);

  useEffect(() => listenForSharedNotesAuth(setUser), []);

  useEffect(() => {
    if (!user) {
      setSharedEvents([]);
      return undefined;
    }
    // A failed subscription only hides shared dates here; the Date Tracker card shows the error.
    return subscribeToSharedDateEvents(user, setSharedEvents, () => setSharedEvents([]));
  }, [user]);

  useEffect(() => {
    const refresh = () => setTodayKey(localDateKey());
    const intervalId = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  const sharedIds = useMemo(() => new Set(sharedEvents.map((item) => item.id)), [sharedEvents]);
  const upcoming = useMemo(
    () => nearestUpcomingDateEvent([...localEvents, ...sharedEvents], new Date(`${todayKey}T12:00:00`)),
    [localEvents, sharedEvents, todayKey],
  );

  if (!upcoming) return null;

  const { event, daysLeft } = upcoming;
  const countdown = daysLeft === 0
    ? t('dateTracker.today')
    : t(daysLeft === 1 ? 'dateTracker.dayLeft' : 'dateTracker.daysLeft', { count: daysLeft });
  const isShared = sharedIds.has(event.id);
  const detail = t('app.upcomingDateDetail', { date: formatTrackedDate(event.date, event.format), countdown });

  return (
    <span
      className="flex max-w-[28rem] min-w-0 items-center gap-1.5"
      title={isShared ? `${detail} · ${t('app.upcomingDateShared')}` : detail}
    >
      <span className="upcoming-date-dot size-1.5 shrink-0 rounded-full bg-amber-300" aria-hidden="true" />
      <span className="shrink-0">{t('app.upcomingDate')}</span>
      <span className="shrink-0 text-amber-300/80" aria-hidden="true">›</span>
      <span className="upcoming-date-name min-w-0 truncate font-semibold">{event.title}</span>
      {isShared && (
        <svg viewBox="0 0 16 16" className="size-3.5 shrink-0 text-amber-300/80" aria-label={t('app.upcomingDateShared')}>
          <path d="M4.75 12.25h6.5a2.75 2.75 0 0 0 .4-5.47 3.75 3.75 0 0 0-7.27-.53A3 3 0 0 0 4.75 12.25Z" fill="none" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.3" />
        </svg>
      )}
      <span className="shrink-0 text-xs text-info/80">· {countdown}</span>
    </span>
  );
}

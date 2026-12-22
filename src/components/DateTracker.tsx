import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { User } from 'firebase/auth';
import { useLanguage } from '../i18n';
import {
  buildDateKey,
  calendarDaysElapsedSince,
  calendarDaysRemaining,
  formatTrackedDate,
  isValidDateKey,
  localDateKey,
  sortTrackedDateEvents,
} from '../services/dateTracker';
import { firebaseErrorCode, sharedSyncErrorKey } from '../services/firebaseSharedCards';
import {
  addSharedDateEvent,
  deleteSharedDateEvent,
  SharedDateEventsFullError,
  subscribeToSharedDateEvents,
  updateSharedDateEvent,
} from '../services/firebaseSharedDates';
import {
  firebaseSharedNotesConfigured,
  listenForSharedNotesAuth,
} from '../services/firebaseSharedNotes';
import { MAX_DATE_EVENT_TITLE_LENGTH, storageService } from '../services/storage';
import type { DateEventFormat, DateEventItem } from '../types/app';
import { SharedTabButton } from './SharedTabButton';
import { DayPicker } from './DayPicker';
import { maskEmail } from '../services/sharedLinks';

interface DateTrackerProps {
  readonly dragHandle?: ReactNode;
  readonly onEventsChange?: (events: readonly DateEventItem[]) => void;
}

function initialDateParts() {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return {
    day: tomorrow.getDate(),
    month: tomorrow.getMonth() + 1,
    year: tomorrow.getFullYear(),
  };
}

export function DateTracker({ dragHandle, onEventsChange }: DateTrackerProps) {
  const { locale, t } = useLanguage();
  const initialDate = useMemo(initialDateParts, []);
  const [events, setEvents] = useState<DateEventItem[]>([]);
  const [title, setTitle] = useState('');
  const [format, setFormat] = useState<DateEventFormat>('dmy');
  const [indefinite, setIndefinite] = useState(false);
  const [day, setDay] = useState(initialDate.day);
  const [month, setMonth] = useState(initialDate.month);
  const [year, setYear] = useState(initialDate.year);
  const [todayKey, setTodayKey] = useState(localDateKey);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const [showAllEvents, setShowAllEvents] = useState(false);
  const [shared, setShared] = useState(false);
  const [sharedUser, setSharedUser] = useState<User | null>(null);
  const [sharedAuthChecking, setSharedAuthChecking] = useState(firebaseSharedNotesConfigured);
  const [sharedEvents, setSharedEvents] = useState<DateEventItem[]>([]);
  const [sharedLoading, setSharedLoading] = useState(false);
  const [sharedBusy, setSharedBusy] = useState(false);
  const [sharedError, setSharedError] = useState('');
  const errorTimerRef = useRef<number | null>(null);
  const visibleEvents = shared ? sharedEvents : events;
  const listLoading = shared ? sharedLoading : loading;
  const sharedReady = !shared || (!!sharedUser && !sharedLoading);

  const monthLabels = useMemo(() => Array.from({ length: 12 }, (_, index) => (
    new Intl.DateTimeFormat(locale, { month: 'short' }).format(new Date(2024, index, 1))
  )), [locale]);

  const showTemporaryError = (message: string) => {
    if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
    setError(message);
    errorTimerRef.current = window.setTimeout(() => {
      errorTimerRef.current = null;
      setError('');
    }, 3_000);
  };

  useEffect(() => () => {
    if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
  }, []);

  useEffect(() => {
    if (!loading) onEventsChange?.(events);
  }, [events, loading, onEventsChange]);

  useEffect(() => {
    const unsubscribe = listenForSharedNotesAuth((user) => {
      setSharedUser(user);
      setSharedAuthChecking(false);
    });
    if (!unsubscribe) setSharedAuthChecking(false);
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!shared || !sharedUser) {
      setSharedEvents([]);
      setSharedLoading(false);
      return undefined;
    }
    let active = true;
    setSharedLoading(true);
    setSharedError('');
    const unsubscribe = subscribeToSharedDateEvents(
      sharedUser,
      (items) => {
        if (!active) return;
        setSharedEvents(sortTrackedDateEvents(items));
        setSharedLoading(false);
        setSharedError('');
      },
      (subscriptionError) => {
        if (!active) return;
        setSharedLoading(false);
        setSharedError(t(sharedSyncErrorKey(subscriptionError)));
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [shared, sharedUser, t]);

  useEffect(() => {
    let active = true;
    void storageService.getDateEvents()
      .then((items) => {
        if (active) setEvents(sortTrackedDateEvents(items));
      })
      .catch(() => {
        if (active) showTemporaryError(t('dateTracker.loadError'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [t]);

  useEffect(() => {
    const refreshDate = () => setTodayKey(localDateKey());
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') refreshDate();
    };
    const intervalId = window.setInterval(refreshDate, 30_000);
    window.addEventListener('focus', refreshDate);
    window.addEventListener('pageshow', refreshDate);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshDate);
      window.removeEventListener('pageshow', refreshDate);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, []);

  const addEvent = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalizedTitle = title.trim();
    const date = buildDateKey(year, month, day);
    if (!normalizedTitle) {
      showTemporaryError(t('dateTracker.titleRequired'));
      return;
    }
    if (!isValidDateKey(date)) {
      showTemporaryError(t('dateTracker.invalidDate'));
      return;
    }
    const editingItem = editingId ? visibleEvents.find((item) => item.id === editingId) : undefined;
    if (editingId && !editingItem) {
      cancelEdit();
      showTemporaryError(t('dateTracker.editMissing'));
      return;
    }
    // An existing date that has already passed may keep its date while its name is fixed.
    const keepsPastDate = !!editingItem && editingItem.date === date && !!editingItem.indefinite === indefinite;
    if (!indefinite && date < todayKey && !keepsPastDate) {
      showTemporaryError(t('dateTracker.pastDate'));
      return;
    }
    if (indefinite && date > todayKey) {
      showTemporaryError(t('dateTracker.futureStartDate'));
      return;
    }

    if (shared) {
      if (!sharedUser) return;
      setSharedBusy(true);
      try {
        if (editingId) {
          await updateSharedDateEvent(sharedUser, editingId, normalizedTitle, date, format, indefinite);
          cancelEdit();
        } else {
          await addSharedDateEvent(sharedUser, normalizedTitle, date, format, indefinite);
        }
        setTitle('');
        setError('');
      } catch (saveError) {
        showTemporaryError(t(saveError instanceof SharedDateEventsFullError
          ? 'dateTracker.sharedFull'
          : firebaseErrorCode(saveError) === 'permission-denied'
            ? 'shared.notAllowed'
            : 'dateTracker.saveError'));
      } finally {
        setSharedBusy(false);
      }
      return;
    }

    try {
      if (editingId) {
        const updated = await storageService.updateDateEvent(editingId, normalizedTitle, date, format, indefinite);
        setEvents((current) => sortTrackedDateEvents(current.map((item) => (item.id === updated.id ? updated : item))));
        cancelEdit();
      } else {
        const created = await storageService.addDateEvent(normalizedTitle, date, format, indefinite);
        setEvents((current) => sortTrackedDateEvents([...current, created]));
      }
      setTitle('');
      setError('');
    } catch {
      showTemporaryError(t('dateTracker.saveError'));
    }
  };

  const startEdit = (item: DateEventItem) => {
    const [itemYear, itemMonth, itemDay] = item.date.split('-').map(Number);
    setEditingId(item.id);
    setPendingDeleteId(null);
    setTitle(item.title);
    setFormat(item.format);
    setIndefinite(!!item.indefinite);
    setYear(itemYear);
    setMonth(itemMonth);
    setDay(itemDay);
    setError('');
    window.requestAnimationFrame(() => {
      titleInputRef.current?.focus();
      titleInputRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  };

  function cancelEdit() {
    setEditingId(null);
    setTitle('');
    setIndefinite(false);
    setDay(initialDate.day);
    setMonth(initialDate.month);
    setYear(initialDate.year);
  }

  const toggleIndefinite = (checked: boolean) => {
    setIndefinite(checked);
    if (!checked) return;
    const selectedDate = buildDateKey(year, month, day);
    if (selectedDate <= todayKey) return;
    const [todayYear, todayMonth, todayDay] = todayKey.split('-').map(Number);
    setYear(todayYear);
    setMonth(todayMonth);
    setDay(todayDay);
  };

  const deleteEvent = async (id: string) => {
    setDeletingId(id);
    try {
      if (shared) {
        if (!sharedUser) return;
        await deleteSharedDateEvent(sharedUser, id);
      } else {
        await storageService.deleteDateEvent(id);
        setEvents((current) => current.filter((item) => item.id !== id));
      }
      setPendingDeleteId(null);
      if (editingId === id) cancelEdit();
      setError('');
    } catch {
      showTemporaryError(t('dateTracker.deleteError'));
    } finally {
      setDeletingId(null);
    }
  };

  const toggleShared = () => {
    if (editingId) cancelEdit();
    setShared((current) => !current);
    setPendingDeleteId(null);
    setShowAllEvents(false);
    setError('');
  };

  const dateFields = {
    day: (
      <div key="day" className="min-w-0 flex-1">
        <DayPicker
          value={day}
          month={month}
          year={year}
          todayKey={todayKey}
          locale={locale}
          label={t('dateTracker.day')}
          onChange={setDay}
        />
      </div>
    ),
    month: (
      <label key="month" className="min-w-0 flex-[1.35]">
        <span className="sr-only">{t('dateTracker.month')}</span>
        <select value={month} onChange={(event) => setMonth(Number(event.target.value))} className="w-full cursor-pointer rounded-lg border border-theme-border bg-panel px-2 py-2 text-sm text-heading outline-none focus:border-theme-accent focus:ring-2 focus:ring-theme-accent/20" aria-label={t('dateTracker.month')}>
          {monthLabels.map((label, index) => (
            <option key={label} value={index + 1}>{String(index + 1).padStart(2, '0')} · {label}</option>
          ))}
        </select>
      </label>
    ),
    year: (
      <label key="year" className="min-w-20 flex-1">
        <span className="sr-only">{t('dateTracker.year')}</span>
        <input type="number" min={indefinite ? 1900 : new Date().getFullYear()} max={9999} value={year} onChange={(event) => setYear(Number(event.target.value))} className="w-full rounded-lg border border-theme-border bg-panel px-2 py-2 text-sm text-heading outline-none focus:border-theme-accent focus:ring-2 focus:ring-theme-accent/20" aria-label={t('dateTracker.year')} />
      </label>
    ),
  };

  return (
    <section className="self-start rounded-3xl border border-theme-border bg-card p-5 shadow-[var(--shadow)]">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <h2 className="text-[1.1rem] font-bold text-heading">{t('dateTracker.title')}</h2>
          <SharedTabButton
            active={shared}
            openLabel={t('dateTracker.sharedOpen')}
            leaveLabel={t('dateTracker.sharedLeave')}
            onToggle={toggleShared}
          />
        </div>
        <div className="flex items-center gap-1.5">
          {visibleEvents.length > 5 && (
            <button
              type="button"
              className="grid size-7 cursor-pointer place-items-center rounded-lg border border-theme-border bg-panel text-info transition-colors hover:border-theme-accent/60 hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent/30"
              aria-label={t(showAllEvents ? 'dateTracker.collapseList' : 'dateTracker.showAll')}
              aria-expanded={showAllEvents}
              title={t(showAllEvents ? 'dateTracker.collapseList' : 'dateTracker.showAll')}
              onClick={() => setShowAllEvents((current) => !current)}
            >
              <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
                <path d={showAllEvents ? 'M3.25 6.25 8 2.75l4.75 3.5M3.25 9.75 8 13.25l4.75-3.5' : 'M3.25 5.25 8 8.75l4.75-3.5M3.25 10.75h9.5'} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.35" />
              </svg>
            </button>
          )}
          {dragHandle}
        </div>
      </div>
      {shared && (
        <div className="mt-3 flex min-h-9 items-center gap-2 rounded-xl border border-amber-400/35 bg-panel px-3 py-2">
          {!firebaseSharedNotesConfigured ? (
            <span className="text-xs text-info">{t('note.sharedNotConfigured')}</span>
          ) : sharedAuthChecking ? (
            <span className="text-xs text-info">{t('note.sharedChecking')}</span>
          ) : sharedUser ? (
            <span className="group/email min-w-0 flex-1 truncate text-xs text-info" title={sharedUser.email ?? undefined}>
              <span className="group-hover/email:hidden">{t('dateTracker.sharedSignedIn', { email: maskEmail(sharedUser.email ?? '') })}</span>
              <span className="hidden group-hover/email:inline">{t('dateTracker.sharedSignedIn', { email: sharedUser.email ?? '' })}</span>
            </span>
          ) : (
            <span className="text-xs text-amber-300">{t('shared.connectHint')}</span>
          )}
        </div>
      )}
      {shared && sharedError && <p className="mt-2 text-xs text-red-300" role="alert">{sharedError}</p>}
      <form className="mt-4 space-y-3" onSubmit={(event) => void addEvent(event)}>
        <input ref={titleInputRef} type="text" value={title} maxLength={MAX_DATE_EVENT_TITLE_LENGTH} onChange={(event) => setTitle(event.target.value)} placeholder={t('dateTracker.eventName')} aria-label={t('dateTracker.eventName')} className="w-full rounded-xl border border-theme-border bg-transparent px-3 py-2.5 text-heading outline-none placeholder:text-info focus:ring-2 focus:ring-theme-accent/30" />
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-grid grid-cols-2 rounded-lg border border-theme-border bg-panel p-0.5" aria-label={t('dateTracker.dateFormat')}>
            {(['dmy', 'mdy'] as const).map((value) => (
              <button key={value} type="button" className={`cursor-pointer rounded-md px-2.5 py-1 text-[0.68rem] font-semibold tracking-wide transition-colors ${format === value ? 'bg-theme-accent text-white' : 'text-info hover:text-heading'}`} aria-pressed={format === value} onClick={() => setFormat(value)}>
                {t(value === 'dmy' ? 'dateTracker.dmy' : 'dateTracker.mdy')}
              </button>
            ))}
          </div>
          <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-theme-border bg-panel px-2.5 py-1 text-[0.72rem] font-semibold text-info transition-colors hover:text-heading">
            <input
              type="checkbox"
              checked={indefinite}
              onChange={(event) => toggleIndefinite(event.target.checked)}
              className="size-3.5 cursor-pointer accent-[var(--accent)]"
            />
            <span>{t('dateTracker.indefinite')}</span>
          </label>
        </div>
        <div className="flex gap-2">
          {format === 'dmy' ? [dateFields.day, dateFields.month, dateFields.year] : [dateFields.month, dateFields.day, dateFields.year]}
        </div>
        <div className="flex gap-2">
          <button type="submit" disabled={!sharedReady || sharedBusy} className="min-w-0 flex-1 cursor-pointer rounded-xl border border-theme-accent bg-theme-accent px-4 py-2.5 font-semibold text-white shadow-[0_8px_20px_rgba(14,26,69,0.12)] transition-all hover:-translate-y-px hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:brightness-100">
            {sharedBusy ? '…' : t(editingId ? 'dateTracker.saveEdit' : shared ? 'dateTracker.sharedAdd' : 'dateTracker.add')}
          </button>
          {editingId && (
            <button type="button" className="shrink-0 cursor-pointer rounded-xl border border-theme-border px-4 py-2.5 font-semibold text-info transition-colors hover:text-heading" onClick={cancelEdit}>
              {t('common.cancel')}
            </button>
          )}
        </div>
        {error && <p className="text-xs text-red-300" role="alert">{error}</p>}
      </form>
      <div
        className={`mt-4 min-h-[250px] ${visibleEvents.length > 5 && !showAllEvents ? 'h-[250px] overflow-y-auto pr-1' : ''}`}
        aria-live="polite"
        aria-busy={listLoading}
      >
        {shared && sharedUser && sharedLoading && <p className="text-xs text-info">{t('dateTracker.sharedLoading')}</p>}
        {!listLoading && visibleEvents.length === 0 && <span className="sr-only">{t('dateTracker.empty')}</span>}
        {visibleEvents.map((item) => {
          const days = calendarDaysRemaining(item.date, new Date(`${todayKey}T12:00:00`));
          const elapsedDays = item.indefinite
            ? calendarDaysElapsedSince(item.date, new Date(`${todayKey}T12:00:00`))
            : 0;
          const countdown = item.indefinite
            ? t(elapsedDays === 1 ? 'dateTracker.dayElapsed' : 'dateTracker.daysElapsed', { count: elapsedDays })
            : days > 0 ? t(days === 1 ? 'dateTracker.dayLeft' : 'dateTracker.daysLeft', { count: days }) : days === 0 ? t('dateTracker.today') : t('dateTracker.expired');
          return (
            <article key={item.id} className={`relative min-h-[50px] border-b border-theme-border/55 py-2 pr-14 last:border-b-0 ${editingId === item.id ? 'rounded-lg bg-theme-accent-bg/60 pl-1.5' : ''}`}>
              <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-sm">
                <span className="font-semibold text-heading">{formatTrackedDate(item.date, item.format)}</span>
                <span className="break-words text-info">{item.title}</span>
              </p>
              <div className="ml-2 flex min-h-5 items-start text-xs font-semibold text-heading">
                <span className="mr-2 h-3.5 w-3 shrink-0 rounded-bl-md border-b border-l border-theme-border" aria-hidden="true" />
                {item.indefinite && <span className="mr-2 text-lg leading-none text-amber-400" aria-hidden="true">∞</span>}
                <span className="pt-1">{countdown}</span>
              </div>
              <button
                type="button"
                className={`absolute top-2 right-6 grid size-5 cursor-pointer place-items-center rounded transition-colors hover:bg-theme-accent-bg hover:text-heading focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-theme-accent/40 ${editingId === item.id ? 'text-heading' : 'text-info'}`}
                aria-label={t('dateTracker.editNamed', { name: item.title })}
                aria-pressed={editingId === item.id}
                title={t('dateTracker.edit')}
                onClick={() => (editingId === item.id ? cancelEdit() : startEdit(item))}
              >
                <svg viewBox="0 0 16 16" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M10.75 2.75a1.77 1.77 0 0 1 2.5 2.5L5.5 13 2.5 13.5 3 10.5z" />
                  <path d="m9.5 4 2.5 2.5" />
                </svg>
              </button>
              <button type="button" className="absolute top-2 right-0 grid size-5 cursor-pointer place-items-center rounded text-xs text-red-300 transition-colors hover:bg-red-500/15 hover:text-white focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-red-400/40" aria-label={t('dateTracker.deleteNamed', { name: item.title })} aria-expanded={pendingDeleteId === item.id} title={t('common.delete')} onClick={() => setPendingDeleteId((current) => current === item.id ? null : item.id)}>×</button>
              {pendingDeleteId === item.id && (
                <div className="mt-2 rounded-xl border border-red-400/45 bg-red-500/10 p-2.5" role="alertdialog" aria-label={t('dateTracker.confirmDelete', { name: item.title })}>
                  <p className="text-xs text-heading">{t('dateTracker.confirmDelete', { name: item.title })}</p>
                  <div className="mt-2 flex justify-end gap-2">
                    <button type="button" className="cursor-pointer rounded-lg border border-theme-border px-3 py-1.5 text-xs font-semibold text-info transition-colors hover:text-heading disabled:cursor-wait disabled:opacity-60" disabled={deletingId === item.id} onClick={() => setPendingDeleteId(null)}>{t('common.cancel')}</button>
                    <button type="button" className="cursor-pointer rounded-lg border border-red-400/55 bg-red-500/15 px-3 py-1.5 text-xs font-semibold text-red-200 transition-colors hover:bg-red-500/25 hover:text-white disabled:cursor-wait disabled:opacity-60" disabled={deletingId === item.id} onClick={() => void deleteEvent(item.id)}>{deletingId === item.id ? '…' : t('common.delete')}</button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

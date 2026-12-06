import { useLanguage } from '../i18n';
import type { DailySummary } from '../services/dailySummary';

interface DailySummaryCardProps {
  readonly summary: DailySummary;
  readonly onClose: () => void;
  readonly onOpenCalendar: () => void;
}

// "Today's summary": shown once a day when today has tasks, dates, cycles or overdue tasks.
export function DailySummaryCard({ summary, onClose, onOpenCalendar }: DailySummaryCardProps) {
  const { locale, t } = useLanguage();
  const dateLabel = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long' })
    .format(new Date(`${summary.dateKey}T12:00:00`));
  const frequencyLabels = {
    daily: t('automation.daily'),
    weekly: t('automation.weekly'),
    monthly: t('automation.monthly'),
    yearly: t('automation.yearly'),
  };
  const sectionTitle = 'text-[0.65rem] font-semibold tracking-[0.08em] text-info uppercase';

  return (
    <aside
      className="pointer-events-auto relative overflow-hidden rounded-2xl border border-sky-400/45 bg-card p-4 pr-11 shadow-[0_12px_32px_rgba(14,116,144,0.22)]"
      role="status"
      aria-label={t('summary.title')}
    >
      <p className="text-xs font-bold tracking-[0.12em] text-sky-300 uppercase">{t('summary.title')}</p>
      <p className="mt-0.5 text-xs text-info capitalize">{dateLabel}</p>

      <div className="mt-3 flex max-h-72 flex-col gap-3 overflow-y-auto">
        {summary.tasks.length > 0 && (
          <section>
            <p className={sectionTitle}>{t('summary.tasks')}</p>
            <ul className="mt-1 flex list-none flex-col gap-0.5 p-0">
              {summary.tasks.map((task) => (
                <li key={task.id} className="flex gap-2 text-sm leading-5 text-heading">
                  <span className="w-11 shrink-0 text-xs leading-5 font-semibold text-sky-300 tabular-nums">
                    {task.time ?? '—'}
                  </span>
                  <span className="min-w-0 break-words font-semibold">{task.title}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {summary.dates.length > 0 && (
          <section>
            <p className={sectionTitle}>{t('summary.dates')}</p>
            <ul className="mt-1 flex list-none flex-col gap-0.5 p-0">
              {summary.dates.map((title, index) => (
                <li key={`${title}-${index}`} className="break-words text-sm leading-5 font-semibold text-heading">{title}</li>
              ))}
            </ul>
          </section>
        )}
        {summary.cycles.length > 0 && (
          <section>
            <p className={sectionTitle}>{t('summary.cycles')}</p>
            <ul className="mt-1 flex list-none flex-col gap-0.5 p-0">
              {summary.cycles.map((cycle) => (
                <li key={cycle.id} className="flex items-center gap-2 text-sm leading-5 text-heading">
                  <span
                    className={`size-2.5 shrink-0 rounded-full ${cycle.frequency === 'yearly' ? 'ring-2 ring-[#d4af37]' : ''}`}
                    style={{ backgroundColor: cycle.color }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 break-words font-semibold">
                    {cycle.name ?? t('automation.defaultName', { frequency: frequencyLabels[cycle.frequency] })}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {summary.overdueCount > 0 && (
          <p className="text-xs font-semibold text-red-300">{t('summary.overdue', { count: summary.overdueCount })}</p>
        )}
      </div>

      <button
        type="button"
        className="mt-3 cursor-pointer rounded-lg border border-sky-400/45 px-2.5 py-1 text-xs font-semibold text-sky-200 transition-colors hover:bg-sky-400/10 hover:text-white"
        onClick={onOpenCalendar}
      >
        {t('summary.openCalendar')}
      </button>
      <button
        type="button"
        className="absolute top-2.5 right-2.5 grid size-7 cursor-pointer place-items-center rounded-lg border border-sky-400/45 bg-transparent text-lg leading-none text-sky-200 transition-colors hover:bg-sky-400/10 hover:text-white"
        aria-label={t('common.close')}
        title={t('common.close')}
        onClick={onClose}
      >
        ×
      </button>
    </aside>
  );
}

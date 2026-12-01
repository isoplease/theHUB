import { useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../i18n';
import { nearestUpcomingTodo, timeLeft } from '../services/taskSchedule';
import type { TasksSnapshot } from './TodoList';

interface TaskCountLineProps {
  readonly count: number;
  readonly snapshot: TasksSnapshot | null;
}

const TIME_LEFT_KEYS = {
  day: ['app.timeLeftDay', 'app.timeLeftDays'],
  hour: ['app.timeLeftHour', 'app.timeLeftHours'],
  minute: ['app.timeLeftMinute', 'app.timeLeftMinutes'],
} as const;

// Header line: the task count, followed by the next open task and the time left until it.
export function TaskCountLine({ count, snapshot }: TaskCountLineProps) {
  const { locale, t } = useLanguage();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const intervalId = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  const upcoming = useMemo(
    () => (snapshot ? nearestUpcomingTodo(snapshot.todos, now) : null),
    [snapshot, now],
  );
  const countText = t(count === 1 ? 'app.taskCount' : 'app.tasksCount', { count });

  if (!upcoming) return <span>{countText}</span>;

  const left = timeLeft(upcoming.dueAt, now);
  const [singularKey, pluralKey] = TIME_LEFT_KEYS[left.unit];
  const countdown = t(left.count === 1 ? singularKey : pluralKey, { count: left.count });
  const dueText = new Intl.DateTimeFormat(locale, {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
  }).format(new Date(upcoming.dueAt));
  // Respect the Tasks card's "hide tasks" toggle: never show a hidden task's title here.
  const title = snapshot?.concealed ? '- - -' : upcoming.todo.title;

  return (
    <span className="flex max-w-[28rem] min-w-0 items-center gap-1.5" title={snapshot?.concealed ? dueText : `${upcoming.todo.title} · ${dueText}`}>
      <span className="shrink-0">{countText}</span>
      <span className="shrink-0 text-amber-300/80" aria-hidden="true">›</span>
      <span className="upcoming-date-name upcoming-date-name--delayed min-w-0 truncate font-semibold">{title}</span>
      <span className="shrink-0 text-xs text-info/80">· {countdown}</span>
    </span>
  );
}

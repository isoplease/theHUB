import type { DateEventItem, TodoItem } from '../types/app';
import { automationOccursOn, type CalendarAutomation } from './calendar.ts';

export interface DailySummaryTask {
  readonly id: number;
  readonly title: string;
  readonly time?: string;
}

export interface DailySummaryCycle {
  readonly id: string;
  readonly name?: string;
  readonly frequency: CalendarAutomation['frequency'];
  readonly color: string;
}

export interface DailySummary {
  readonly dateKey: string;
  readonly tasks: readonly DailySummaryTask[];
  readonly dates: readonly string[];
  readonly cycles: readonly DailySummaryCycle[];
  readonly overdueCount: number;
}

interface DailySummaryInput {
  readonly todayKey: string;
  readonly todos: readonly TodoItem[];
  readonly dateEvents: readonly DateEventItem[];
  readonly automations: readonly CalendarAutomation[];
}

/**
 * What today holds: open tasks due today (by time), Date Tracker entries for today
 * (each id once), calendar cycles falling on today and the number of overdue tasks.
 * Returns null when there is nothing, so no summary is shown on an empty day.
 */
export function buildDailySummary({ todayKey, todos, dateEvents, automations }: DailySummaryInput): DailySummary | null {
  const openTodos = todos.filter((todo) => !todo.completed && todo.dueDate);
  const tasks = openTodos
    .filter((todo) => todo.dueDate === todayKey)
    .sort((left, right) => (left.reminderTime ?? '99:99').localeCompare(right.reminderTime ?? '99:99'))
    .map((todo) => ({ id: todo.id, title: todo.title, ...(todo.reminderTime ? { time: todo.reminderTime } : {}) }));
  const overdueCount = openTodos.filter((todo) => (todo.dueDate ?? '') < todayKey).length;

  const seenDates = new Set<string>();
  const dates: string[] = [];
  for (const event of dateEvents) {
    if (event.indefinite || event.date !== todayKey || seenDates.has(event.id)) continue;
    seenDates.add(event.id);
    dates.push(event.title);
  }

  // Daily cycles are hidden in the calendar too, so they are not part of the summary.
  const cycles = automations
    .filter((automation) => automation.frequency !== 'daily' && automationOccursOn(automation, todayKey))
    .map(({ id, name, frequency, color }) => ({ id, frequency, color, ...(name ? { name } : {}) }));

  if (tasks.length === 0 && dates.length === 0 && cycles.length === 0 && overdueCount === 0) return null;
  return { dateKey: todayKey, tasks, dates, cycles, overdueCount };
}

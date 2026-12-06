import {
  isPermissionGranted,
  onAction,
  requestPermission,
  sendNotification,
  type Options,
} from '@tauri-apps/plugin-notification';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { DateEventItem, TodoItem } from '../types/app';
import { storageService } from './storage';
import { translateStored } from '../i18n';
import { getReminderDayWindow, getUpcomingMinuteReminder } from './reminderSchedule';
import { subscribeToSharedDateEvents } from './firebaseSharedDates';
import { listenForSharedNotesAuth } from './firebaseSharedNotes';
import { loadCalendarAutomations } from './calendar';
import { buildDailySummary, type DailySummary } from './dailySummary';

const HISTORY_KEY = 'todo-reminder-history-v1';
const DAY_MS = 86_400_000;
const HISTORY_RETENTION_MS = 120 * DAY_MS;
const DATE_REMINDER_TIME = '09:00';
const SUMMARY_NAME_LIMIT = 3;

export const TODO_REMINDER_OPEN_EVENT = 'todo-reminder-open';
export const TODO_REMINDER_BALLOON_EVENT = 'todo-reminder-balloon';
export const DAILY_SUMMARY_EVENT = 'daily-summary';

// The daily summary appears once a day, from this time on (or at the first start after it).
const DAILY_SUMMARY_TIME = '06:00';
const SHARED_DATES_WAIT_MS = 60_000;

export interface TodoReminderBalloonDetail {
  id: string;
  title: string;
  task: string;
  dueDate: string;
}

interface PendingReminder {
  readonly historyKey: string;
  readonly title: string;
  readonly body: string;
  readonly name: string;
  readonly dueDate: string;
  readonly todoId?: number;
}

type ReminderHistory = Record<string, string>;

// Shared ("Ortak") Date Tracker entries, kept current while the Google account is connected.
let sharedDateEvents: readonly DateEventItem[] = [];
// The daily summary waits (up to a minute after start) until shared dates are known.
let sharedDatesSettled = false;
let serviceStartedAt = 0;

function isTauri(): boolean {
  return '__TAURI_INTERNALS__' in window;
}

function localDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function daysBetween(todayKey: string, dateKey: string): number {
  const today = new Date(`${todayKey}T00:00:00`).getTime();
  const due = new Date(`${dateKey}T00:00:00`).getTime();
  return Math.round((due - today) / DAY_MS);
}

function readHistory(): ReminderHistory {
  try {
    const stored = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '{}') as unknown;
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored as ReminderHistory : {};
  } catch {
    return {};
  }
}

function pruneHistory(history: ReminderHistory, now: number): boolean {
  let changed = false;
  for (const [key, sentAt] of Object.entries(history)) {
    const timestamp = Date.parse(sentAt);
    if (Number.isNaN(timestamp) || now - timestamp > HISTORY_RETENTION_MS) {
      delete history[key];
      changed = true;
    }
  }
  return changed;
}

async function openTodoFromNotification(options: Options): Promise<void> {
  const dueDate = options.extra?.dueDate;
  const todoId = options.extra?.todoId;
  if (typeof dueDate !== 'string') return;
  window.dispatchEvent(new CustomEvent(TODO_REMINDER_OPEN_EVENT, {
    detail: { dueDate, todoId: typeof todoId === 'number' ? todoId : undefined },
  }));
  const appWindow = getCurrentWindow();
  await appWindow.show();
  await appWindow.unminimize();
  await appWindow.setFocus();
}

function dayText(name: string, daysUntil: number): { title: string; body: string } {
  if (daysUntil < 0) {
    return {
      title: translateStored('reminder.overdueTitle'),
      body: translateStored(
        Math.abs(daysUntil) === 1 ? 'reminder.overdueBodyOne' : 'reminder.overdueBody',
        { name, days: Math.abs(daysUntil) },
      ),
    };
  }
  if (daysUntil === 0) {
    return {
      title: translateStored('reminder.todayTitle'),
      body: translateStored('reminder.todayBody', { name }),
    };
  }
  return {
    title: translateStored('reminder.upcomingTitle'),
    body: translateStored(daysUntil === 1 ? 'reminder.upcomingBodyOne' : 'reminder.upcomingBody', {
      name,
      days: daysUntil,
    }),
  };
}

function taskReminder(todo: TodoItem, now: Date, todayKey: string): PendingReminder | null {
  if (todo.completed || !todo.dueDate) return null;
  const daysUntil = daysBetween(todayKey, todo.dueDate);
  const base = { name: todo.title, dueDate: todo.dueDate, todoId: todo.id };

  if (daysUntil === 0 && todo.reminderTime) {
    const dueTimestamp = new Date(`${todo.dueDate}T${todo.reminderTime}:00`).getTime();
    const minutes = getUpcomingMinuteReminder(now.getTime(), dueTimestamp);
    if (minutes) {
      return {
        ...base,
        historyKey: `${todo.id}:${todo.dueDate}:minutes:${minutes}`,
        title: translateStored('reminder.upcomingTitle'),
        body: translateStored('reminder.upcomingMinutesBody', { name: todo.title, minutes }),
      };
    }
  }

  if (daysUntil < 0) {
    // Overdue: one reminder in total, not a new one every day.
    return { ...base, historyKey: `${todo.id}:${todo.dueDate}:overdue`, ...dayText(todo.title, daysUntil) };
  }
  // Day reminders appear from the task's own time of day (09:00 when it has none).
  if (now < new Date(`${todayKey}T${todo.reminderTime ?? DATE_REMINDER_TIME}:00`)) return null;
  if (daysUntil === 0) {
    if (todo.reminderTime) return null; // Tasks with a time get the 30/10/5-minute reminders instead.
    return { ...base, historyKey: `${todo.id}:${todo.dueDate}:today`, ...dayText(todo.title, 0) };
  }
  const dayWindow = getReminderDayWindow(daysUntil);
  if (!dayWindow) return null;
  return { ...base, historyKey: `${todo.id}:${todo.dueDate}:window:${dayWindow}`, ...dayText(todo.title, daysUntil) };
}

function dateReminder(event: DateEventItem, now: Date, todayKey: string): PendingReminder | null {
  if (event.indefinite) return null;
  const daysUntil = daysBetween(todayKey, event.date);
  if (daysUntil < 0 || now < new Date(`${todayKey}T${DATE_REMINDER_TIME}:00`)) return null;
  const stage = daysUntil === 0 ? 'today' : getReminderDayWindow(daysUntil);
  if (!stage) return null;
  const title = translateStored(daysUntil === 0 ? 'reminder.dateTodayTitle' : 'reminder.dateUpcomingTitle');
  const body = daysUntil === 0
    ? translateStored('reminder.dateTodayBody', { name: event.title })
    : translateStored(daysUntil === 1 ? 'reminder.upcomingBodyOne' : 'reminder.upcomingBody', {
      name: event.title,
      days: daysUntil,
    });
  return {
    historyKey: `date:${event.id}:${event.date}:${stage}`,
    title,
    body,
    name: event.title,
    dueDate: event.date,
  };
}

async function ensurePermission(): Promise<boolean> {
  if (await isPermissionGranted()) return true;
  return (await requestPermission()) === 'granted';
}

function notify(reminders: readonly PendingReminder[]): void {
  const first = reminders[0];
  if (reminders.length === 1) {
    sendNotification({
      title: first.title,
      body: first.body,
      autoCancel: true,
      extra: { todoId: first.todoId, dueDate: first.dueDate },
    });
    return;
  }
  // Several reminders at once (for example after the PC was off): one summary notification.
  const names = reminders.slice(0, SUMMARY_NAME_LIMIT).map((item) => `“${item.name}”`).join(', ');
  const more = reminders.length - SUMMARY_NAME_LIMIT;
  sendNotification({
    title: translateStored('reminder.summaryTitle', { count: reminders.length }),
    body: more > 0 ? translateStored('reminder.summaryBodyMore', { names, count: more }) : names,
    autoCancel: true,
    extra: { dueDate: first.dueDate },
  });
}

async function checkReminders(): Promise<void> {
  if (!isTauri() || !(await ensurePermission())) return;

  const now = new Date();
  const todayKey = localDateKey(now);
  const history = readHistory();
  let changed = pruneHistory(history, now.getTime());
  const [todos, localDateEvents] = await Promise.all([
    storageService.getTodos(),
    storageService.getDateEvents().catch(() => [] as DateEventItem[]),
  ]);

  const dateEvents = new Map<string, DateEventItem>();
  for (const event of [...localDateEvents, ...sharedDateEvents]) {
    if (!dateEvents.has(event.id)) dateEvents.set(event.id, event);
  }
  const candidates = [
    ...todos.map((todo) => taskReminder(todo, now, todayKey)),
    ...[...dateEvents.values()].map((event) => dateReminder(event, now, todayKey)),
  ];
  const pending = candidates.filter((item): item is PendingReminder => item !== null && !history[item.historyKey]);

  if (pending.length > 0) {
    notify(pending);
    for (const reminder of pending) {
      window.dispatchEvent(new CustomEvent<TodoReminderBalloonDetail>(TODO_REMINDER_BALLOON_EVENT, {
        detail: { id: reminder.historyKey, title: reminder.title, task: reminder.name, dueDate: reminder.dueDate },
      }));
      history[reminder.historyKey] = now.toISOString();
    }
    changed = true;
  }

  const summaryKey = `summary:${todayKey}`;
  const summaryReady = sharedDatesSettled || Date.now() - serviceStartedAt > SHARED_DATES_WAIT_MS;
  if (!history[summaryKey] && summaryReady && now >= new Date(`${todayKey}T${DAILY_SUMMARY_TIME}:00`)) {
    const summary = buildDailySummary({
      todayKey,
      todos,
      dateEvents: [...dateEvents.values()],
      automations: loadCalendarAutomations(),
    });
    if (summary) showDailySummary(summary);
    // Marked even on an empty day, so the summary never appears later that day.
    history[summaryKey] = now.toISOString();
    changed = true;
  }

  if (changed) localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
}

function showDailySummary(summary: DailySummary): void {
  const parts = [
    summary.tasks.length > 0 && translateStored('summary.tasksCount', { count: summary.tasks.length }),
    summary.dates.length > 0 && translateStored('summary.datesCount', { count: summary.dates.length }),
    summary.cycles.length > 0 && translateStored('summary.cyclesCount', { count: summary.cycles.length }),
    summary.overdueCount > 0 && translateStored('summary.overdueCount', { count: summary.overdueCount }),
  ].filter(Boolean);
  sendNotification({
    title: translateStored('summary.title'),
    body: parts.join(' · '),
    autoCancel: true,
    extra: { dueDate: summary.dateKey },
  });
  window.dispatchEvent(new CustomEvent<DailySummary>(DAILY_SUMMARY_EVENT, { detail: summary }));
}

export async function startReminderService(): Promise<() => void> {
  if (!isTauri()) return () => undefined;

  serviceStartedAt = Date.now();
  let actionListener: Awaited<ReturnType<typeof onAction>> | undefined;
  try {
    actionListener = await onAction((options) => void openTodoFromNotification(options));
    await checkReminders();
  } catch (error) {
    console.error('Hatırlatıcı servisi başlatılamadı:', error);
  }

  const interval = window.setInterval(() => void checkReminders(), 60_000);
  const refresh = () => void checkReminders();
  window.addEventListener('todo-reminders-changed', refresh);

  let unsubscribeSharedDates: (() => void) | undefined;
  const unsubscribeAuth = listenForSharedNotesAuth((user) => {
    unsubscribeSharedDates?.();
    unsubscribeSharedDates = undefined;
    sharedDateEvents = [];
    sharedDatesSettled = !user;
    if (!user) return;
    unsubscribeSharedDates = subscribeToSharedDateEvents(
      user,
      (events) => {
        sharedDateEvents = events;
        sharedDatesSettled = true;
        refresh();
      },
      () => {
        sharedDateEvents = [];
        sharedDatesSettled = true;
      },
    );
  });

  return () => {
    window.clearInterval(interval);
    window.removeEventListener('todo-reminders-changed', refresh);
    actionListener?.unregister();
    unsubscribeAuth?.();
    unsubscribeSharedDates?.();
    sharedDateEvents = [];
  };
}

export function refreshReminders(): void {
  window.dispatchEvent(new Event('todo-reminders-changed'));
}

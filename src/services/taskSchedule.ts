import type { TodoItem } from '../types/app';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export function todoDueTimestamp(todo: TodoItem): number | null {
  if (!todo.dueDate) return null;
  const timestamp = new Date(`${todo.dueDate}T${todo.reminderTime ?? '23:59'}:00`).getTime();
  return Number.isNaN(timestamp) ? null : timestamp;
}

export interface UpcomingTodo {
  readonly todo: TodoItem;
  readonly dueAt: number;
}

// The open (not completed) task whose due time is next; overdue tasks are skipped.
// Ties keep the task that was created first.
export function nearestUpcomingTodo(todos: readonly TodoItem[], now = Date.now()): UpcomingTodo | null {
  let nearest: UpcomingTodo | null = null;
  for (const todo of todos) {
    if (todo.completed) continue;
    const dueAt = todoDueTimestamp(todo);
    if (dueAt === null || dueAt < now) continue;
    if (!nearest || dueAt < nearest.dueAt || (dueAt === nearest.dueAt && todo.createdAt < nearest.todo.createdAt)) {
      nearest = { todo, dueAt };
    }
  }
  return nearest;
}

export type TimeLeftUnit = 'day' | 'hour' | 'minute';

// Whole days, else whole hours, else minutes (at least 1) until a due time.
export function timeLeft(dueAt: number, now = Date.now()): { unit: TimeLeftUnit; count: number } {
  const remaining = Math.max(0, dueAt - now);
  if (remaining >= DAY) return { unit: 'day', count: Math.floor(remaining / DAY) };
  if (remaining >= HOUR) return { unit: 'hour', count: Math.floor(remaining / HOUR) };
  return { unit: 'minute', count: Math.max(1, Math.ceil(remaining / MINUTE)) };
}

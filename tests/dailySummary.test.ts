import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDailySummary } from '../src/services/dailySummary.ts';
import type { DateEventItem, TodoItem } from '../src/types/app.ts';

const todo = (id: number, extra: Partial<TodoItem>): TodoItem => ({
  id, title: `Görev ${id}`, completed: false, createdAt: '2026-12-01T08:00:00.000Z', ...extra,
});
const date = (id: string, extra: Partial<DateEventItem>): DateEventItem => ({
  id, title: `Tarih ${id}`, date: '2026-12-06', format: 'dmy', createdAt: '2026-12-01T08:00:00.000Z', ...extra,
});

test('günün görevlerini, tarihlerini, döngülerini ve gecikenleri özetler', () => {
  const summary = buildDailySummary({
    todayKey: '2026-12-06',
    todos: [
      todo(1, { dueDate: '2026-12-06', reminderTime: '14:00' }),
      todo(2, { dueDate: '2026-12-06', reminderTime: '09:30' }),
      todo(3, { dueDate: '2026-12-06' }),
      todo(4, { dueDate: '2026-12-06', completed: true }),
      todo(5, { dueDate: '2026-12-04' }),
      todo(6, { dueDate: '2026-12-09' }),
      todo(7, {}),
    ],
    dateEvents: [date('a', {}), date('a', { title: 'Aynı id' }), date('b', { indefinite: true }), date('c', { date: '2026-12-07' })],
    automations: [
      { id: 'm', startDate: '2026-11-06', day: 6, color: '#ef4444', frequency: 'monthly', name: 'Kira' },
      { id: 'd', startDate: '2026-12-01', day: 1, color: '#22c55e', frequency: 'daily' },
      { id: 'y', startDate: '2025-03-10', day: 10, color: '#3b82f6', frequency: 'yearly' },
    ],
  });
  assert.ok(summary);
  assert.deepEqual(summary.tasks.map((task) => task.id), [2, 1, 3]);
  assert.equal(summary.tasks[0].time, '09:30');
  assert.deepEqual(summary.dates, ['Tarih a']);
  assert.deepEqual(summary.cycles.map((cycle) => cycle.id), ['m']);
  assert.equal(summary.cycles[0].name, 'Kira');
  assert.equal(summary.overdueCount, 1);
});

test('boş günde özet üretmez', () => {
  assert.equal(buildDailySummary({
    todayKey: '2026-12-06',
    todos: [todo(1, { dueDate: '2026-12-08' }), todo(2, { dueDate: '2026-12-06', completed: true })],
    dateEvents: [date('x', { date: '2026-12-20' })],
    automations: [],
  }), null);
});

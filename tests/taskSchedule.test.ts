import assert from 'node:assert/strict';
import test from 'node:test';
import { nearestUpcomingTodo, timeLeft, todoDueTimestamp } from '../src/services/taskSchedule.ts';
import type { TodoItem } from '../src/types/app.ts';

const base = { completed: false, createdAt: '2026-12-01T08:00:00.000Z' };

test('sıradaki açık görevi seçer; tamamlanan, süresi geçen ve tarihsiz görevleri atlar', () => {
  const now = new Date('2026-12-01T20:00:00').getTime();
  const todos: TodoItem[] = [
    { ...base, id: 1, title: 'Tarihsiz' },
    { ...base, id: 2, title: 'Geçti', dueDate: '2026-12-01', reminderTime: '19:00' },
    { ...base, id: 3, title: 'Bitti', dueDate: '2026-12-01', reminderTime: '21:00', completed: true },
    { ...base, id: 4, title: 'Yarın', dueDate: '2026-12-02', reminderTime: '09:00' },
    { ...base, id: 5, title: 'Bu akşam', dueDate: '2026-12-01', reminderTime: '22:30' },
  ];
  assert.equal(nearestUpcomingTodo(todos, now)?.todo.id, 5);
  assert.equal(nearestUpcomingTodo([todos[0], todos[1], todos[2]], now), null);
  assert.equal(todoDueTimestamp({ ...base, id: 6, title: 'Saatsiz', dueDate: '2026-12-03' }),
    new Date('2026-12-03T23:59:00').getTime());
});

test('kalan süreyi gün, saat veya dakika olarak verir', () => {
  const now = 0;
  assert.deepEqual(timeLeft(3 * 86_400_000 + 5_000, now), { unit: 'day', count: 3 });
  assert.deepEqual(timeLeft(2.5 * 3_600_000, now), { unit: 'hour', count: 2 });
  assert.deepEqual(timeLeft(90_000, now), { unit: 'minute', count: 2 });
  assert.deepEqual(timeLeft(10_000, now), { unit: 'minute', count: 1 });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { holidaysByDate, turkishHolidays } from '../src/services/holidays.ts';

const names = (year: number, date: string) => (holidaysByDate(year).get(date) ?? []).map((item) => item.name.tr);

test('2026 matches the official list', () => {
  assert.deepEqual(names(2026, '2026-03-19'), ['Ramazan Bayramı Arifesi']);
  assert.deepEqual(names(2026, '2026-03-22'), ['Ramazan Bayramı 3. Gün']);
  assert.deepEqual(names(2026, '2026-05-26'), ['Kurban Bayramı Arifesi']);
  assert.deepEqual(names(2026, '2026-05-30'), ['Kurban Bayramı 4. Gün']);
  assert.deepEqual(names(2026, '2026-10-29'), ['Cumhuriyet Bayramı']);
  assert.equal(holidaysByDate(2026).get('2026-03-19')?.[0].halfDay, true);
});

test('2027 Diyanet dates', () => {
  assert.deepEqual(names(2027, '2027-03-08'), ['Ramazan Bayramı Arifesi']);
  assert.deepEqual(names(2027, '2027-03-09'), ['Ramazan Bayramı 1. Gün']);
  assert.deepEqual(names(2027, '2027-05-16'), ['Kurban Bayramı 1. Gün']);
  assert.deepEqual(names(2027, '2027-05-19'), ["Atatürk'ü Anma, Gençlik ve Spor Bayramı", 'Kurban Bayramı 4. Gün']);
});

test('computed years give full bayrams and only dates in that year', () => {
  const list = turkishHolidays(2030);
  assert.equal(list.filter((item) => item.name.tr.startsWith('Ramazan Bayramı')).length, 4);
  assert.equal(list.filter((item) => item.name.tr.startsWith('Kurban Bayramı')).length, 5);
  assert.ok(list.every((item) => item.date.startsWith('2030-')));
  assert.deepEqual(turkishHolidays(1800), []);
});

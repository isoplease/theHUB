import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_SHARED_AUTOMATIONS,
  normalizeCalendarDayMeta,
  sanitizeCalendarAutomations,
  sanitizeCalendarDayMeta,
} from '../src/services/calendar.ts';

const validAutomation = {
  id: 'a1',
  startDate: '2026-11-29',
  day: 29,
  color: '#ef4444',
  frequency: 'monthly',
  name: 'Kira',
};

test('ortak takvimden gelen bozuk döngüleri ayıklar', () => {
  const result = sanitizeCalendarAutomations([
    validAutomation,
    { ...validAutomation, name: 'Aynı id tekrar' },
    { ...validAutomation, id: 'b2', color: 'red; background:url(x)' },
    { ...validAutomation, id: 'c3', frequency: 'hourly' },
    { ...validAutomation, id: 'd4', day: 0 },
    { ...validAutomation, id: 'e5', startDate: '2026-02-30' },
    { ...validAutomation, id: 'f6', name: 'x'.repeat(81) },
    { ...validAutomation, id: 'g7', name: undefined, extra: '<script>' },
    null,
  ]);
  assert.deepEqual(result.map((item) => item.id), ['a1', 'g7']);
  assert.equal('extra' in result[1], false);
  assert.equal('name' in result[1], false);
  assert.deepEqual(sanitizeCalendarAutomations({ not: 'a list' }), []);

  const many = Array.from({ length: MAX_SHARED_AUTOMATIONS + 3 }, (_, index) => ({ ...validAutomation, id: `id-${index}` }));
  assert.equal(sanitizeCalendarAutomations(many).length, MAX_SHARED_AUTOMATIONS);
});

test('gün notlarını ve durumlarını güvenli biçime getirir', () => {
  assert.deepEqual(normalizeCalendarDayMeta({ note: 'Toplantı', status: 'done' }), { note: 'Toplantı', status: 'done' });
  assert.deepEqual(normalizeCalendarDayMeta({ status: 'missed', extra: 1 }), { status: 'missed' });
  assert.equal(normalizeCalendarDayMeta({ note: '', status: 'maybe' }), null);
  assert.equal(normalizeCalendarDayMeta('metin'), null);
  assert.equal(normalizeCalendarDayMeta({ note: 'x'.repeat(600) })?.note?.length, 500);

  const result = sanitizeCalendarDayMeta({
    '2026-11-29': { note: 'Not' },
    '2026-13-01': { note: 'Geçersiz tarih' },
    'anahtar': { status: 'done' },
    '2026-11-30': { status: 'yanlış' },
  });
  assert.deepEqual(result, { '2026-11-29': { note: 'Not' } });
  assert.deepEqual(sanitizeCalendarDayMeta(['liste']), {});
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  countHiddenShortcuts,
  normalizeShortcutUrl,
  parseShortcutCount,
  shortcutColumns,
  swapSlots,
} from '../src/services/shortcuts.ts';

test('şemasız web adreslerini güvenli HTTPS kısayoluna dönüştürür', () => {
  assert.deepEqual(normalizeShortcutUrl('www.github.com/isoplease'), {
    url: 'https://www.github.com/isoplease',
    name: 'github.com',
  });
});

test('yalnızca HTTP ve HTTPS kısayollarını kabul eder', () => {
  assert.equal(normalizeShortcutUrl('javascript:alert(1)'), null);
  assert.equal(normalizeShortcutUrl('file:///C:/Windows/System32'), null);
  assert.equal(normalizeShortcutUrl('https://user:password@example.com'), null);
  assert.equal(normalizeShortcutUrl('https://'), null);
  assert.equal(normalizeShortcutUrl('https://example.com')?.url, 'https://example.com/');
});

test('swapSlots swaps two slots and moves into empty slots', () => {
  assert.deepEqual(swapSlots(['a', 'b', null], 0, 1), ['b', 'a', null]);
  assert.deepEqual(swapSlots(['a', 'b', null], 0, 2), [null, 'b', 'a']);
  assert.deepEqual(swapSlots(['a', 'b'], 1, 1), ['a', 'b']);
  assert.deepEqual(swapSlots(['a', 'b'], 0, 5), ['a', 'b']);
});

test('the number of shortcut slots stays between 3 and 25', () => {
  assert.equal(parseShortcutCount(null), 10);
  assert.equal(parseShortcutCount('abc'), 10);
  assert.equal(parseShortcutCount('1'), 3);
  assert.equal(parseShortcutCount('17'), 17);
  assert.equal(parseShortcutCount('99'), 25);
});

test('shortcuts beyond the shown slots are counted, not lost', () => {
  const stored = JSON.stringify([{ path: 'a' }, null, null, { path: 'b' }, { path: 'c' }]);
  assert.equal(countHiddenShortcuts(stored, 3), 2);
  assert.equal(countHiddenShortcuts(stored, 10), 0);
  assert.equal(countHiddenShortcuts('broken', 3), 0);
});

test('slots are spread evenly over the rows', () => {
  assert.equal(shortcutColumns(10, 500), 10);
  assert.equal(shortcutColumns(10, 330), 5); // 8 would fit, but 5 + 5 looks better than 8 + 2
  assert.equal(shortcutColumns(25, 400), 9);
  assert.equal(shortcutColumns(3, 400), 3);
  assert.equal(shortcutColumns(4, 10), 1);
});

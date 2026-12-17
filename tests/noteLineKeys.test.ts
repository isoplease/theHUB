import assert from 'node:assert/strict';
import test from 'node:test';
import { keysFromLineIndices, noteLineKeys, sanitizeConcealedKeys } from '../src/services/noteLineKeys.ts';

test('keys follow the line text, not its position', () => {
  const before = noteLineKeys(['https://a.example', 'secret line', 'other']);
  const hidden = new Set([before[1]]);
  // The first line is deleted: the hidden line moves up but keeps its key.
  const after = noteLineKeys(['secret line', 'other']);
  assert.deepEqual(after.map((key) => hidden.has(key)), [true, false]);
});

test('duplicate lines get their own keys', () => {
  assert.deepEqual(noteLineKeys(['x', 'y', 'x', ' x ']), ['1:x', '1:y', '2:x', '3:x']);
});

test('old line numbers convert to keys', () => {
  const keys = noteLineKeys(['a', 'b', 'c']);
  assert.deepEqual(keysFromLineIndices([1, 2, 9, -1], keys), ['1:b', '1:c']);
});

test('sanitizeConcealedKeys drops junk', () => {
  assert.deepEqual(sanitizeConcealedKeys(['1:a', '1:a', 'bad', 3, '2:b']), ['1:a', '2:b']);
  assert.deepEqual(sanitizeConcealedKeys('nope'), []);
});

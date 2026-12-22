import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addItem,
  BOARD_DIMENSIONS,
  EMPTY_BOARD,
  fitView,
  initialImageSize,
  referencedImageIds,
  resizeBoard,
  sanitizeBoardState,
  updateItem,
  zoomAt,
  type BoardItem,
} from '../src/services/board.ts';

const text = (id: string, x: number, y: number, w = 200, h = 100): BoardItem => ({ id, kind: 'text', x, y, w, h, z: 0, locked: false, text: 'hi' });

test('sanitize drops junk and keeps items on the board', () => {
  const state = sanitizeBoardState({
    size: 'S',
    surface: 'whiteboard',
    items: [
      text('a', 5000, -40),
      { id: 'bad id', kind: 'text' },
      { id: 'img', kind: 'image', x: 0, y: 0, w: 10, h: 10 },
      { id: 'b', kind: 'sticky', x: 1, y: 1, w: 50, h: 50, color: 'red' },
      'nope',
    ],
  });
  assert.equal(state.surface, 'whiteboard');
  assert.deepEqual(state.items.map((item) => item.id), ['a', 'b']);
  assert.equal(state.items[0].x, BOARD_DIMENSIONS.S.width - 200);
  assert.equal(state.items[0].y, 0);
  assert.equal(state.items[1].color, '#fde68a');
  assert.deepEqual(sanitizeBoardState(null), EMPTY_BOARD);
});

test('images keep their real size unless bigger than the board', () => {
  assert.deepEqual(initialImageSize(800, 600, 'L'), { w: 800, h: 600 });
  const big = initialImageSize(1920, 1080, 'S');
  assert.ok(big.w <= 1440 && big.h <= 900);
  assert.equal(Math.round((big.w / big.h) * 100), Math.round((1920 / 1080) * 100));
});

test('shrinking the board pulls items back in', () => {
  let state = addItem({ ...EMPTY_BOARD, size: 'XL' }, text('a', 3000, 2000));
  state = resizeBoard(state, 'S');
  assert.ok(state.items[0].x + state.items[0].w <= BOARD_DIMENSIONS.S.width);
  assert.ok(state.items[0].y + state.items[0].h <= BOARD_DIMENSIONS.S.height);
});

test('updates stay on the board and images are tracked', () => {
  let state = addItem(EMPTY_BOARD, text('a', 10, 10));
  state = updateItem(state, 'a', { x: -500 });
  assert.equal(state.items[0].x, 0);
  state = addItem(state, { id: 'i', kind: 'image', x: 0, y: 0, w: 50, h: 50, z: 0, locked: false, imageId: 'blob1', naturalWidth: 50, naturalHeight: 50 });
  assert.deepEqual([...referencedImageIds(state)], ['blob1']);
});

test('zoom keeps the point under the cursor', () => {
  const view = { x: 10, y: 20, zoom: 1 };
  const next = zoomAt(view, 110, 220, 2);
  assert.equal((110 - next.x) / next.zoom, 100);
  assert.equal((220 - next.y) / next.zoom, 200);
  const fitted = fitView('S', 832, 532);
  assert.equal(fitted.zoom, 0.5);
});

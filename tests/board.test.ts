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

test('links connect items, never duplicate and go away with their items', async () => {
  const { addLink, removeItem, reverseLink, nextBadge, edgePoint } = await import('../src/services/board.ts');
  let state = addItem(addItem(EMPTY_BOARD, text('a', 0, 0)), text('b', 400, 0));
  state = addLink(state, { id: 'l1', from: 'a', to: 'b', style: 'string', color: '#dc2626' });
  state = addLink(state, { id: 'l2', from: 'b', to: 'a', style: 'arrow', color: '#2563eb' });
  assert.deepEqual(state.links.map((link) => link.id), ['l2']);
  assert.equal(addLink(state, { id: 'l3', from: 'a', to: 'a', style: 'string', color: '#dc2626' }).links.length, 1);
  state = reverseLink(state, 'l2');
  assert.equal(state.links[0].from, 'a');
  assert.equal(removeItem(state, 'b').links.length, 0);
  assert.equal(nextBadge(updateItem(state, 'a', { badge: 4 })), 5);
  assert.deepEqual(edgePoint({ x: 0, y: 0, w: 100, h: 50 }, 300, 25), { x: 100, y: 25 });
});

test('sanitize keeps only links between existing items', () => {
  const state = sanitizeBoardState({
    items: [text('a', 0, 0), text('b', 300, 0)],
    links: [
      { id: 'ok', from: 'a', to: 'b', style: 'arrow', color: '#16a34a' },
      { id: 'dangling', from: 'a', to: 'zzz' },
      { id: 'self', from: 'a', to: 'a' },
    ],
  });
  assert.deepEqual(state.links.map((link) => link.id), ['ok']);
  assert.equal(state.links[0].style, 'arrow');
});

test('font size and family are kept within limits', async () => {
  const { clampFontSize, isSafeFontFamily } = await import('../src/services/board.ts');
  const state = sanitizeBoardState({
    items: [
      { ...text('a', 0, 0), fontSize: 200, fontFamily: 'Segoe UI Light' },
      { ...text('b', 0, 0), fontSize: 2, fontFamily: 'x"; background:url(evil)' },
    ],
  });
  assert.equal(state.items[0].fontSize, 60);
  assert.equal(state.items[0].fontFamily, 'Segoe UI Light');
  assert.equal(state.items[1].fontSize, 6);
  assert.equal(state.items[1].fontFamily, undefined);
  assert.equal(clampFontSize(13.6), 14);
  assert.equal(isSafeFontFamily('Çalıştırma Sans'), true);
});

test('the view keeps the board on screen', async () => {
  const { clampView, VIEW_EDGE_SLACK } = await import('../src/services/board.ts');
  // Zoomed in (board bigger than the view): edges can only go a little past the view.
  const far = clampView({ x: 5000, y: -9000, zoom: 1 }, 'S', 800, 500);
  assert.equal(far.x, VIEW_EDGE_SLACK);
  assert.equal(far.y, 500 - 1000 - VIEW_EDGE_SLACK);
  // Zoomed out (board smaller than the view): it stays inside, with a little slack.
  const small = clampView({ x: -400, y: 900, zoom: 0.3 }, 'S', 800, 500);
  assert.equal(small.x, -VIEW_EDGE_SLACK);
  assert.equal(small.y, 500 - 300 + VIEW_EDGE_SLACK);
  // Zoom cannot shrink the board to a dot.
  assert.ok(clampView({ x: 0, y: 0, zoom: 0.01 }, 'XL', 800, 500).zoom > 0.05);
});

test('in the room the board may move further, but stays in sight', async () => {
  const { clampView } = await import('../src/services/board.ts');
  const plain = clampView({ x: 0, y: -2000, zoom: 0.4 }, 'S', 800, 500);
  const room = clampView({ x: 0, y: -2000, zoom: 0.4 }, 'S', 800, 500, true);
  assert.ok(room.y < plain.y);
  assert.ok(room.y + 1000 * 0.4 > 0); // part of the board is still on screen
  assert.equal(sanitizeBoardState({}).room, true);
  assert.equal(sanitizeBoardState({ room: false }).room, false);
});

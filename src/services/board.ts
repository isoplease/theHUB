// Pinboard ("Pano") model: pure helpers, no DOM or storage. The board is a fixed-size
// surface (S / L / XL, like real cork boards) holding text, sticky notes and images.

export type BoardSize = 'S' | 'L' | 'XL';
export type BoardSurface = 'cork' | 'whiteboard';
export type BoardItemKind = 'text' | 'sticky' | 'image';

export const BOARD_DIMENSIONS: Readonly<Record<BoardSize, { width: number; height: number }>> = {
  S: { width: 1600, height: 1000 },
  L: { width: 2400, height: 1500 },
  XL: { width: 3600, height: 2250 },
};

export const STICKY_COLORS = ['#fde68a', '#fbcfe8', '#bbf7d0', '#bfdbfe', '#fed7aa'] as const;
export const MAX_BOARD_ITEMS = 400;
export const MAX_BOARD_TEXT_LENGTH = 10_000;
export const MIN_ITEM_SIZE = 24;

export interface BoardItem {
  readonly id: string;
  readonly kind: BoardItemKind;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly z: number;
  readonly locked: boolean;
  readonly text?: string;
  readonly color?: string;
  readonly imageId?: string;
  readonly naturalWidth?: number;
  readonly naturalHeight?: number;
}

export interface BoardState {
  readonly version: 1;
  readonly size: BoardSize;
  readonly surface: BoardSurface;
  readonly items: readonly BoardItem[];
}

export const EMPTY_BOARD: BoardState = { version: 1, size: 'L', surface: 'cork', items: [] };

const ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;
const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

const finite = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Keeps an item fully on the board, shrinking it (keeping its shape) if it is bigger. */
export function fitItemToBoard(item: BoardItem, size: BoardSize): BoardItem {
  const board = BOARD_DIMENSIONS[size];
  let { w, h } = item;
  const scale = Math.min(1, board.width / w, board.height / h);
  if (scale < 1) {
    w = Math.max(MIN_ITEM_SIZE, Math.floor(w * scale));
    h = Math.max(MIN_ITEM_SIZE, Math.floor(h * scale));
  }
  const x = clamp(item.x, 0, board.width - w);
  const y = clamp(item.y, 0, board.height - h);
  return x === item.x && y === item.y && w === item.w && h === item.h ? item : { ...item, x, y, w, h };
}

export function sanitizeBoardState(value: unknown): BoardState {
  if (!value || typeof value !== 'object') return EMPTY_BOARD;
  const raw = value as Record<string, unknown>;
  const size: BoardSize = raw.size === 'S' || raw.size === 'L' || raw.size === 'XL' ? raw.size : EMPTY_BOARD.size;
  const surface: BoardSurface = raw.surface === 'whiteboard' ? 'whiteboard' : 'cork';
  const items: BoardItem[] = [];
  const seen = new Set<string>();
  if (Array.isArray(raw.items)) {
    for (const entry of raw.items) {
      if (items.length >= MAX_BOARD_ITEMS) break;
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      if (typeof item.id !== 'string' || !ID_PATTERN.test(item.id) || seen.has(item.id)) continue;
      const kind = item.kind === 'text' || item.kind === 'sticky' || item.kind === 'image' ? item.kind : null;
      if (!kind) continue;
      if (kind === 'image' && (typeof item.imageId !== 'string' || !ID_PATTERN.test(item.imageId))) continue;
      const base: BoardItem = {
        id: item.id,
        kind,
        x: finite(item.x, 0),
        y: finite(item.y, 0),
        w: Math.max(MIN_ITEM_SIZE, finite(item.w, 200)),
        h: Math.max(MIN_ITEM_SIZE, finite(item.h, 120)),
        z: finite(item.z, 0),
        locked: item.locked === true,
        ...(kind !== 'image' ? { text: typeof item.text === 'string' ? item.text.slice(0, MAX_BOARD_TEXT_LENGTH) : '' } : {}),
        ...(kind === 'sticky' ? { color: typeof item.color === 'string' && COLOR_PATTERN.test(item.color) ? item.color : STICKY_COLORS[0] } : {}),
        ...(kind === 'image'
          ? {
            imageId: item.imageId as string,
            naturalWidth: Math.max(1, finite(item.naturalWidth, 1)),
            naturalHeight: Math.max(1, finite(item.naturalHeight, 1)),
          }
          : {}),
      };
      seen.add(item.id);
      items.push(fitItemToBoard(base, size));
    }
  }
  return { version: 1, size, surface, items };
}

export function topZ(items: readonly BoardItem[]): number {
  return items.reduce((max, item) => Math.max(max, item.z), 0);
}

/** Size an image is placed at: its real size, or scaled down (same shape) to fit 90% of the board. */
export function initialImageSize(naturalWidth: number, naturalHeight: number, size: BoardSize): { w: number; h: number } {
  const board = BOARD_DIMENSIONS[size];
  const scale = Math.min(1, (board.width * 0.9) / naturalWidth, (board.height * 0.9) / naturalHeight);
  return {
    w: Math.max(MIN_ITEM_SIZE, Math.round(naturalWidth * scale)),
    h: Math.max(MIN_ITEM_SIZE, Math.round(naturalHeight * scale)),
  };
}

/** Changes the board size; items are moved (and shrunk if needed) so nothing falls off. */
export function resizeBoard(state: BoardState, size: BoardSize): BoardState {
  if (state.size === size) return state;
  return { ...state, size, items: state.items.map((item) => fitItemToBoard(item, size)) };
}

export function updateItem(state: BoardState, id: string, change: Partial<BoardItem>): BoardState {
  return {
    ...state,
    items: state.items.map((item) => (item.id === id ? fitItemToBoard({ ...item, ...change, id: item.id, kind: item.kind }, state.size) : item)),
  };
}

export function removeItem(state: BoardState, id: string): BoardState {
  return { ...state, items: state.items.filter((item) => item.id !== id) };
}

export function addItem(state: BoardState, item: BoardItem): BoardState {
  if (state.items.length >= MAX_BOARD_ITEMS) throw new Error('Board is full');
  return { ...state, items: [...state.items, fitItemToBoard({ ...item, z: topZ(state.items) + 1 }, state.size)] };
}

export function bringToFront(state: BoardState, id: string): BoardState {
  const top = topZ(state.items);
  const target = state.items.find((item) => item.id === id);
  if (!target || target.z === top) return state;
  return updateItem(state, id, { z: top + 1 });
}

/** Image ids still used by the board (anything else can be removed from storage). */
export function referencedImageIds(state: BoardState): Set<string> {
  return new Set(state.items.flatMap((item) => (item.kind === 'image' && item.imageId ? [item.imageId] : [])));
}

/** Zoom keeping the board point under the cursor in place. */
export function zoomAt(
  view: { x: number; y: number; zoom: number },
  cursorX: number,
  cursorY: number,
  nextZoom: number,
): { x: number; y: number; zoom: number } {
  const zoom = clamp(nextZoom, 0.1, 4);
  const boardX = (cursorX - view.x) / view.zoom;
  const boardY = (cursorY - view.y) / view.zoom;
  return { zoom, x: cursorX - boardX * zoom, y: cursorY - boardY * zoom };
}

/** View that shows the whole board centred in a viewport. */
export function fitView(size: BoardSize, viewportWidth: number, viewportHeight: number): { x: number; y: number; zoom: number } {
  const board = BOARD_DIMENSIONS[size];
  const margin = 16;
  const zoom = clamp(Math.min((viewportWidth - margin * 2) / board.width, (viewportHeight - margin * 2) / board.height), 0.1, 4);
  return { zoom, x: (viewportWidth - board.width * zoom) / 2, y: (viewportHeight - board.height * zoom) / 2 };
}

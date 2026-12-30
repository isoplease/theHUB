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
export const MAX_BOARD_LINKS = 600;
export const MAX_CAPTION_LENGTH = 120;
export const LINK_COLORS = ['#dc2626', '#2563eb', '#16a34a', '#111827'] as const;
export const MIN_FONT_PT = 6;
export const MAX_FONT_PT = 60;
export const DEFAULT_FONT_PT = 14;
const FONT_FAMILY_PATTERN = /^[\p{L}\p{N} ._&'+-]{1,100}$/u;

export function isSafeFontFamily(value: unknown): value is string {
  return typeof value === 'string' && FONT_FAMILY_PATTERN.test(value);
}

export function clampFontSize(value: number): number {
  return Math.round(clamp(value, MIN_FONT_PT, MAX_FONT_PT));
}

export const TEXT_COLORS = ['#1f2937', '#b91c1c', '#1d4ed8', '#15803d', '#ffffff'] as const;
export type BoardLinkStyle = 'string' | 'arrow';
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
  /** Text colour for text boxes and sticky notes. */
  readonly textColor?: string;
  /** Font size in points (6–60) and an installed font family for text boxes and sticky notes. */
  readonly fontSize?: number;
  readonly fontFamily?: string;
  readonly imageId?: string;
  readonly naturalWidth?: number;
  readonly naturalHeight?: number;
  /** Images: shown in a white instant-photo frame with a caption under it. */
  readonly framed?: boolean;
  readonly caption?: string;
  /** Step number shown as a round badge (for ordered work). */
  readonly badge?: number;
}

/** A connection between two items: a pinned string, or an arrow for "this comes next". */
export interface BoardLink {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly style: BoardLinkStyle;
  readonly color: string;
}

export interface BoardState {
  readonly version: 1;
  readonly size: BoardSize;
  readonly surface: BoardSurface;
  readonly items: readonly BoardItem[];
  readonly links: readonly BoardLink[];
  /** Show the board hanging in a room (wall + floor) instead of on a plain background (off by default). */
  readonly room: boolean;
}

export const EMPTY_BOARD: BoardState = { version: 1, size: 'L', surface: 'cork', items: [], links: [], room: false };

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
        ...(kind !== 'image' && typeof item.textColor === 'string' && COLOR_PATTERN.test(item.textColor) ? { textColor: item.textColor } : {}),
        ...(kind !== 'image' && typeof item.fontSize === 'number' && Number.isFinite(item.fontSize) ? { fontSize: clampFontSize(item.fontSize) } : {}),
        ...(kind !== 'image' && isSafeFontFamily(item.fontFamily) ? { fontFamily: item.fontFamily } : {}),
        ...(kind === 'sticky' ? { color: typeof item.color === 'string' && COLOR_PATTERN.test(item.color) ? item.color : STICKY_COLORS[0] } : {}),
        ...(kind === 'image'
          ? {
            imageId: item.imageId as string,
            naturalWidth: Math.max(1, finite(item.naturalWidth, 1)),
            naturalHeight: Math.max(1, finite(item.naturalHeight, 1)),
            framed: item.framed === true,
            caption: typeof item.caption === 'string' ? item.caption.slice(0, MAX_CAPTION_LENGTH) : '',
          }
          : {}),
        ...(Number.isInteger(item.badge) && (item.badge as number) >= 1 && (item.badge as number) <= 999 ? { badge: item.badge as number } : {}),
      };
      seen.add(item.id);
      items.push(fitItemToBoard(base, size));
    }
  }
  const itemIds = new Set(items.map((item) => item.id));
  const links: BoardLink[] = [];
  const seenLinks = new Set<string>();
  if (Array.isArray(raw.links)) {
    for (const entry of raw.links) {
      if (links.length >= MAX_BOARD_LINKS) break;
      if (!entry || typeof entry !== 'object') continue;
      const link = entry as Record<string, unknown>;
      if (typeof link.id !== 'string' || !ID_PATTERN.test(link.id) || seenLinks.has(link.id)) continue;
      if (typeof link.from !== 'string' || typeof link.to !== 'string' || link.from === link.to) continue;
      if (!itemIds.has(link.from) || !itemIds.has(link.to)) continue;
      seenLinks.add(link.id);
      links.push({
        id: link.id,
        from: link.from,
        to: link.to,
        style: link.style === 'arrow' ? 'arrow' : 'string',
        color: typeof link.color === 'string' && COLOR_PATTERN.test(link.color) ? link.color : LINK_COLORS[0],
      });
    }
  }
  return { version: 1, size, surface, items, links, room: raw.room === true };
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
  return {
    ...state,
    items: state.items.filter((item) => item.id !== id),
    links: state.links.filter((link) => link.from !== id && link.to !== id),
  };
}

/** Connects two items; an existing link between the same pair is replaced, not doubled. */
export function addLink(state: BoardState, link: BoardLink): BoardState {
  if (link.from === link.to) return state;
  const ids = new Set(state.items.map((item) => item.id));
  if (!ids.has(link.from) || !ids.has(link.to)) return state;
  const others = state.links.filter((existing) => !(
    (existing.from === link.from && existing.to === link.to) || (existing.from === link.to && existing.to === link.from)
  ));
  if (others.length >= MAX_BOARD_LINKS) throw new Error('Too many links');
  return { ...state, links: [...others, link] };
}

export function updateLink(state: BoardState, id: string, change: Partial<Pick<BoardLink, 'style' | 'color'>>): BoardState {
  return { ...state, links: state.links.map((link) => (link.id === id ? { ...link, ...change } : link)) };
}

export function reverseLink(state: BoardState, id: string): BoardState {
  return { ...state, links: state.links.map((link) => (link.id === id ? { ...link, from: link.to, to: link.from } : link)) };
}

export function removeLink(state: BoardState, id: string): BoardState {
  return { ...state, links: state.links.filter((link) => link.id !== id) };
}

/** Next free step number (1, 2, 3 …) for the badge of an item. */
export function nextBadge(state: BoardState): number {
  return state.items.reduce((max, item) => Math.max(max, item.badge ?? 0), 0) + 1;
}

/** Where a straight line from the centre of a box towards (tx, ty) leaves the box. */
export function edgePoint(box: { x: number; y: number; w: number; h: number }, tx: number, ty: number): { x: number; y: number } {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const scale = 1 / Math.max(Math.abs(dx) / (box.w / 2), Math.abs(dy) / (box.h / 2));
  return { x: cx + dx * scale, y: cy + dy * scale };
}

/** The pin point of an item (top middle), where strings are tied. */
export function pinPoint(box: { x: number; y: number; w: number }): { x: number; y: number } {
  return { x: box.x + box.w / 2, y: box.y + 10 };
}

/** A string hanging between two pins: a curve that sags a little with its length. */
export function stringPath(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const sag = Math.min(80, 12 + length * 0.08);
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2 + sag;
  return `M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`;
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

/** How far (in screen pixels) the board may be pulled past the edge of the view. */
export const VIEW_EDGE_SLACK = 48;

/**
 * Keeps the board on screen while panning and zooming: its edges can go at most a little
 * past the view edges, so it never disappears. Also keeps the zoom from shrinking the board
 * to far below "whole board fits".
 */
export function clampView(
  view: { x: number; y: number; zoom: number },
  size: BoardSize,
  viewportWidth: number,
  viewportHeight: number,
  room = false,
): { x: number; y: number; zoom: number } {
  if (viewportWidth <= 0 || viewportHeight <= 0) return view;
  const board = BOARD_DIMENSIONS[size];
  const minZoom = Math.max(0.05, fitView(size, viewportWidth, viewportHeight).zoom * 0.6);
  const zoom = clamp(view.zoom, minZoom, 4);
  // In the room there is wall around the board and a floor under it, so it may move further
  // (sideways, and up far enough to look at the floor) — but never out of sight.
  const side = room ? Math.max(VIEW_EDGE_SLACK, viewportWidth * 0.25) : VIEW_EDGE_SLACK;
  const below = room ? Math.max(VIEW_EDGE_SLACK, board.height * ROOM_FLOOR_GAP * zoom + viewportHeight * 0.3) : VIEW_EDGE_SLACK;
  const axis = (position: number, boardLength: number, viewportLength: number, lowSlack: number, highSlack: number) => {
    const scaled = boardLength * zoom;
    const low = Math.min(0, viewportLength - scaled) - lowSlack;
    const high = Math.max(0, viewportLength - scaled) + highSlack;
    return clamp(position, low, high);
  };
  return {
    zoom,
    x: axis(view.x, board.width, viewportWidth, side, side),
    y: axis(view.y, board.height, viewportHeight, below, VIEW_EDGE_SLACK),
  };
}

/** Gap between the bottom of the board and the floor, as a share of the board height. */
export const ROOM_FLOOR_GAP = 0.2;

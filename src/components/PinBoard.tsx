import { invoke } from '@tauri-apps/api/core';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../i18n';
import { RainbowColorButton } from './RainbowColorButton';
import { cssFontFamily, loadSystemFonts } from '../services/systemFonts';
import { BoardRoom } from './BoardRoom';
import corkLarge from '../assets/board/cork-l.webp';
import corkSmall from '../assets/board/cork-s.webp';
import corkExtraLarge from '../assets/board/cork-xl.webp';
import {
  addItem,
  addLink,
  BOARD_DIMENSIONS,
  edgePoint,
  LINK_COLORS,
  MAX_CAPTION_LENGTH,
  nextBadge,
  pinPoint,
  removeLink,
  reverseLink,
  stringPath,
  updateLink,
  type BoardLinkStyle,
  bringToFront,
  clamp,
  fitView,
  initialImageSize,
  MAX_BOARD_TEXT_LENGTH,
  MIN_ITEM_SIZE,
  removeItem,
  resizeBoard,
  STICKY_COLORS,
  TEXT_COLORS,
  clampFontSize,
  clampView,
  DEFAULT_FONT_PT,
  MAX_FONT_PT,
  MIN_FONT_PT,
  updateItem,
  zoomAt,
  type BoardItem,
  type BoardSize,
  type BoardState,
} from '../services/board';
import {
  announceBoardChange,
  loadBoard,
  loadBoardImage,
  MAX_BOARD_IMAGE_BYTES,
  onBoardChangedElsewhere,
  pruneBoardImages,
  saveBoard,
  saveBoardImage,
} from '../services/boardStore';

interface PinBoardProps {
  /** "card": shown inside the Quick Note card; "window": fills the large board window. */
  readonly variant: 'card' | 'window';
  readonly onClose?: () => void;
}

interface View {
  x: number;
  y: number;
  zoom: number;
}

type Gesture =
  | { kind: 'pan'; pointerId: number; startX: number; startY: number; view: View; moved: boolean; fromItem: boolean }
  | { kind: 'move'; pointerId: number; id: string; startX: number; startY: number; itemX: number; itemY: number; moved: boolean }
  | { kind: 'resize'; pointerId: number; id: string; startX: number; startY: number; w: number; h: number; ratio: number | null };

const SIZES: readonly BoardSize[] = ['S', 'L', 'XL'];
// Cork texture cut to each board size, so it is never stretched.
const CORK_TEXTURES: Readonly<Record<BoardSize, string>> = { S: corkSmall, L: corkLarge, XL: corkExtraLarge };
const TEXT_DEFAULT = { w: 260, h: 64 };
const STICKY_DEFAULT = { w: 220, h: 200 };

const newId = () => crypto.randomUUID();

function readImageSize(blob: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
      URL.revokeObjectURL(url);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Not an image'));
    };
    image.src = url;
  });
}

/**
 * Font size field: typing is kept as a draft and only applied when it is a size within
 * 6–60 pt (so typing "25" no longer jumps through 6 or 60); Enter or leaving the field
 * applies the closest allowed size.
 */
function FontSizeInput({ value, label, onCommit }: { value: number; label: string; onCommit: (size: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  const focusedRef = useRef(false);
  // Follow changes made with the - / + buttons, but never while the user is typing.
  useEffect(() => {
    if (!focusedRef.current) setDraft(String(value));
  }, [value]);
  const commitDraft = () => {
    const parsed = Number(draft);
    if (draft.trim() === '' || !Number.isFinite(parsed)) {
      setDraft(String(value));
      return;
    }
    const size = clampFontSize(parsed);
    setDraft(String(size));
    if (size !== value) onCommit(size);
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      value={draft}
      aria-label={label}
      title={`${MIN_FONT_PT}–${MAX_FONT_PT} pt`}
      className="h-6 w-12 rounded border border-theme-border bg-panel px-1 text-center text-xs text-heading outline-none focus:border-theme-accent"
      onChange={(event) => {
        const next = event.target.value.replace(/[^0-9]/g, '').slice(0, 2);
        setDraft(next);
        const parsed = Number(next);
        if (next !== '' && parsed >= MIN_FONT_PT && parsed <= MAX_FONT_PT) onCommit(parsed);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commitDraft();
        }
      }}
      onFocus={(event) => {
        focusedRef.current = true;
        event.currentTarget.select();
      }}
      onBlur={() => {
        focusedRef.current = false;
        commitDraft();
      }}
    />
  );
}

/**
 * Right-click menu drawn on top of the whole window (not inside the board area), so it is
 * never cut off or squeezed. It opens at the cursor and moves back in if it would leave
 * the window; a click anywhere outside closes it.
 */
function BoardMenu({ x, y, onClose, children }: { x: number; y: number; onClose: () => void; children: ReactNode }) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const margin = 8;
    const { width, height } = menu.getBoundingClientRect();
    setPosition({
      left: Math.max(margin, Math.min(x, window.innerWidth - width - margin)),
      top: Math.max(margin, Math.min(y, window.innerHeight - height - margin)),
    });
  }, [x, y]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) onClose();
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    return () => window.removeEventListener('pointerdown', handlePointerDown, true);
  }, [onClose]);

  return createPortal(
    <div
      ref={menuRef}
      className="fixed z-[2147483000] flex max-h-[calc(100vh-16px)] w-64 flex-col gap-0.5 overflow-y-auto rounded-lg border border-theme-border bg-card p-1 shadow-[var(--shadow)]"
      style={position}
      role="menu"
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {children}
    </div>,
    document.body,
  );
}

export function PinBoard({ variant, onClose }: PinBoardProps) {
  const { t } = useLanguage();
  const [board, setBoard] = useState<BoardState | null>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 0.3 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; x: number; y: number; w: number; h: number } | null>(null);
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    clientX: number;
    clientY: number;
    point: { x: number; y: number };
    itemId: string | null;
    linkId: string | null;
  } | null>(null);
  // Link mode: after "connect" the next clicked item becomes the other end.
  const [linkFrom, setLinkFrom] = useState<{ id: string; style: BoardLinkStyle } | null>(null);
  const [linkCursor, setLinkCursor] = useState<{ x: number; y: number } | null>(null);
  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const [hoveredItemId, setHoveredItemId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [systemFonts, setSystemFonts] = useState<string[]>([]);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const imagePointRef = useRef<{ x: number; y: number } | null>(null);

  const viewportRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<BoardState | null>(null);
  const viewRef = useRef(view);
  const gestureRef = useRef<Gesture | null>(null);
  const pointerBoardRef = useRef<{ x: number; y: number } | null>(null);
  const hoverRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const pendingRemoteRef = useRef(false);
  const fittedRef = useRef(false);
  const imageUrlsRef = useRef(imageUrls);

  const boardLoaded = board !== null;
  viewRef.current = view;
  boardRef.current = board;
  imageUrlsRef.current = imageUrls;

  const showError = useCallback((message: string) => {
    setError(message);
    window.setTimeout(() => setError((current) => (current === message ? '' : current)), 3500);
  }, []);

  // ---- loading, saving and keeping the card and the big window in step ----
  const reload = useCallback(async () => {
    const loaded = await loadBoard();
    setBoard(loaded);
  }, []);

  useEffect(() => {
    void reload();
    return onBoardChangedElsewhere(() => {
      if (gestureRef.current || saveTimerRef.current !== null) {
        pendingRemoteRef.current = true;
        return;
      }
      void reload();
    });
  }, [reload]);

  const commit = useCallback((next: BoardState) => {
    boardRef.current = next;
    setBoard(next);
    if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      const state = boardRef.current;
      if (!state) return;
      void saveBoard(state)
        .then(() => {
          announceBoardChange();
          return pruneBoardImages(state);
        })
        .catch(() => showError(t('board.saveError')));
    }, 250);
  }, [showError, t]);

  useEffect(() => () => {
    // Save right away when the board is closed.
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      const state = boardRef.current;
      if (state) void saveBoard(state).then(announceBoardChange);
    }
  }, []);

  // ---- images: object URLs for stored image blobs ----
  useEffect(() => {
    if (!board) return;
    const needed = new Set(board.items.flatMap((item) => (item.kind === 'image' && item.imageId ? [item.imageId] : [])));
    let cancelled = false;
    for (const imageId of needed) {
      if (imageUrlsRef.current[imageId]) continue;
      void loadBoardImage(imageId).then((blob) => {
        if (!blob || cancelled) return;
        const url = URL.createObjectURL(blob);
        setImageUrls((current) => (current[imageId] ? current : { ...current, [imageId]: url }));
      });
    }
    setImageUrls((current) => {
      const stale = Object.keys(current).filter((imageId) => !needed.has(imageId));
      if (stale.length === 0) return current;
      const next = { ...current };
      for (const imageId of stale) {
        URL.revokeObjectURL(next[imageId]);
        delete next[imageId];
      }
      return next;
    });
    return () => {
      cancelled = true;
    };
  }, [board]);

  useEffect(() => () => {
    for (const url of Object.values(imageUrlsRef.current)) URL.revokeObjectURL(url);
  }, []);

  useEffect(() => {
    if (!menu?.itemId || systemFonts.length > 0) return;
    let active = true;
    void loadSystemFonts().then((fonts) => {
      if (active) setSystemFonts(fonts);
    });
    return () => {
      active = false;
    };
  }, [menu, systemFonts.length]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    const update = () => setViewportSize({ width: viewport.clientWidth, height: viewport.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [boardLoaded]);

  // ---- view: fit once, wheel zoom only while the mouse is over the board ----
  const fitToViewport = useCallback(() => {
    const viewport = viewportRef.current;
    const state = boardRef.current;
    if (!viewport || !state) return;
    setView(fitView(state.size, viewport.clientWidth, viewport.clientHeight));
  }, []);

  useEffect(() => {
    if (!board || fittedRef.current) return;
    fittedRef.current = true;
    fitToViewport();
  }, [board, fitToViewport]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    const handleWheel = (event: WheelEvent) => {
      // Zoom the board and keep the page itself from scrolling.
      event.preventDefault();
      event.stopPropagation();
      setMenu(null);
      const rect = viewport.getBoundingClientRect();
      const factor = Math.exp(-event.deltaY * 0.0015);
      const size = boardRef.current?.size ?? 'L';
      setView((current) => clampView(
        zoomAt(current, event.clientX - rect.left, event.clientY - rect.top, current.zoom * factor),
        size,
        viewport.clientWidth,
        viewport.clientHeight,
        boardRef.current?.room ?? false,
      ));
    };
    viewport.addEventListener('wheel', handleWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', handleWheel);
    // The viewport only exists after the board has loaded, so attach the listener then.
  }, [boardLoaded]);

  const toBoardPoint = (clientX: number, clientY: number) => {
    const rect = viewportRef.current?.getBoundingClientRect();
    const current = viewRef.current;
    if (!rect) return { x: 0, y: 0 };
    return { x: (clientX - rect.left - current.x) / current.zoom, y: (clientY - rect.top - current.y) / current.zoom };
  };

  const placeAt = (point: { x: number; y: number } | null, w: number, h: number) => {
    const state = boardRef.current;
    const size = BOARD_DIMENSIONS[state?.size ?? 'L'];
    const centre = point ?? (() => {
      const viewport = viewportRef.current;
      return viewport ? toBoardPoint(viewport.getBoundingClientRect().left + viewport.clientWidth / 2, viewport.getBoundingClientRect().top + viewport.clientHeight / 2) : { x: size.width / 2, y: size.height / 2 };
    })();
    return { x: clamp(centre.x - (point ? 0 : w / 2), 0, size.width - w), y: clamp(centre.y - (point ? 0 : h / 2), 0, size.height - h) };
  };

  // ---- creating items ----
  const createItem = (item: Omit<BoardItem, 'z'>) => {
    const state = boardRef.current;
    if (!state) return;
    try {
      commit(addItem(state, { ...item, z: 0 }));
      setSelectedId(item.id);
    } catch {
      showError(t('board.full'));
    }
  };

  const addText = (point: { x: number; y: number } | null, text = '') => {
    const id = newId();
    createItem({ id, kind: 'text', ...placeAt(point, TEXT_DEFAULT.w, TEXT_DEFAULT.h), ...TEXT_DEFAULT, locked: false, text: text.slice(0, MAX_BOARD_TEXT_LENGTH) });
    if (!text) setEditingId(id);
  };

  const addSticky = (point: { x: number; y: number } | null = null) => {
    const id = newId();
    const color = STICKY_COLORS[(boardRef.current?.items.length ?? 0) % STICKY_COLORS.length];
    createItem({ id, kind: 'sticky', ...placeAt(point, STICKY_DEFAULT.w, STICKY_DEFAULT.h), ...STICKY_DEFAULT, locked: false, text: '', color });
    setEditingId(id);
  };

  const addImage = async (blob: Blob, point: { x: number; y: number } | null) => {
    const state = boardRef.current;
    if (!state) return;
    if (blob.size > MAX_BOARD_IMAGE_BYTES) {
      showError(t('board.imageTooLarge'));
      return;
    }
    try {
      const natural = await readImageSize(blob);
      const imageId = newId();
      await saveBoardImage(imageId, blob);
      const size = initialImageSize(natural.width, natural.height, state.size);
      createItem({
        id: newId(),
        kind: 'image',
        ...placeAt(point, size.w, size.h),
        ...size,
        locked: false,
        imageId,
        naturalWidth: natural.width,
        naturalHeight: natural.height,
      });
    } catch {
      showError(t('board.imageError'));
    }
  };

  // Ctrl+V: text and images land where the mouse is (only while it is over the board).
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (!hoverRef.current || editingId) return;
      const items = Array.from(event.clipboardData?.items ?? []);
      const imageFile = items.find((item) => item.kind === 'file' && item.type.startsWith('image/'))?.getAsFile();
      const point = pointerBoardRef.current;
      if (imageFile) {
        event.preventDefault();
        void addImage(imageFile, point);
        return;
      }
      const text = event.clipboardData?.getData('text/plain') ?? '';
      if (text.trim()) {
        event.preventDefault();
        addText(point, text);
      }
    };
    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  });

  // Delete removes the selected item (not while typing, never a locked one); Esc steps back.
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && menu) {
        setMenu(null);
        return;
      }
      if (event.key === 'Escape' && linkFrom) {
        setLinkFrom(null);
        setLinkCursor(null);
        return;
      }
      if (editingId) {
        if (event.key === 'Escape') setEditingId(null);
        return;
      }
      if (!hoverRef.current && variant === 'card') return;
      const state = boardRef.current;
      const selected = state?.items.find((item) => item.id === selectedId);
      if ((event.key === 'Delete' || event.key === 'Backspace') && state && selectedLinkId) {
        event.preventDefault();
        commit(removeLink(state, selectedLinkId));
        setSelectedLinkId(null);
      } else if ((event.key === 'Delete' || event.key === 'Backspace') && state && selected && !selected.locked) {
        event.preventDefault();
        commit(removeItem(state, selected.id));
        setSelectedId(null);
      } else if (event.key === 'Escape') {
        if (selectedId) setSelectedId(null);
        else onClose?.();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  });

  // ---- pointer: drag empty space to pan, click empty space to type, drag items to move ----
  const finishGesture = () => {
    gestureRef.current = null;
    if (pendingRemoteRef.current && saveTimerRef.current === null) {
      pendingRemoteRef.current = false;
      void reload();
    }
  };

  const startPan = (event: ReactPointerEvent<HTMLElement>, fromItem: boolean) => {
    gestureRef.current = { kind: 'pan', pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, view: viewRef.current, moved: false, fromItem };
    viewportRef.current?.setPointerCapture(event.pointerId);
  };

  const handleViewportPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || gestureRef.current) return;
    if (menu) {
      // A click outside the open menu only closes it.
      setMenu(null);
      return;
    }
    if (linkFrom) {
      setLinkFrom(null);
      setLinkCursor(null);
      return;
    }
    setSelectedLinkId(null);
    startPan(event, false);
  };

  const handleItemPointerDown = (event: ReactPointerEvent<HTMLDivElement>, item: BoardItem) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    if (menu) {
      setMenu(null);
      return;
    }
    if (linkFrom) {
      const state = boardRef.current;
      if (state && linkFrom.id !== item.id) {
        try {
          commit(addLink(state, {
            id: newId(),
            from: linkFrom.id,
            to: item.id,
            style: linkFrom.style,
            color: linkFrom.style === 'arrow' ? LINK_COLORS[1] : LINK_COLORS[0],
          }));
        } catch {
          showError(t('board.full'));
        }
      }
      setLinkFrom(null);
      setLinkCursor(null);
      return;
    }
    setSelectedLinkId(null);
    if (editingId === item.id) return;
    if (editingId) setEditingId(null);
    setSelectedId(item.id);
    if (item.locked) {
      // Locked items cannot move: dragging them pans the board instead.
      startPan(event, true);
      return;
    }
    const state = boardRef.current;
    if (state) commit(bringToFront(state, item.id));
    gestureRef.current = { kind: 'move', pointerId: event.pointerId, id: item.id, startX: event.clientX, startY: event.clientY, itemX: item.x, itemY: item.y, moved: false };
    viewportRef.current?.setPointerCapture(event.pointerId);
  };

  const handleResizePointerDown = (event: ReactPointerEvent<HTMLSpanElement>, item: BoardItem) => {
    if (event.button !== 0 || item.locked) return;
    event.stopPropagation();
    setSelectedId(item.id);
    gestureRef.current = {
      kind: 'resize',
      pointerId: event.pointerId,
      id: item.id,
      startX: event.clientX,
      startY: event.clientY,
      w: item.w,
      h: item.h,
      ratio: item.kind === 'image' ? item.w / item.h : null,
    };
    viewportRef.current?.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointerBoardRef.current = toBoardPoint(event.clientX, event.clientY);
    if (linkFrom) setLinkCursor(pointerBoardRef.current);
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    const state = boardRef.current;
    if (!state) return;
    const size = BOARD_DIMENSIONS[state.size];
    if (gesture.kind === 'pan') {
      if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
      gesture.moved = true;
      const viewport = viewportRef.current;
      const next = { ...gesture.view, x: gesture.view.x + dx, y: gesture.view.y + dy };
      // The board stays on screen: it can only be pulled a little past the edges.
      setView(viewport ? clampView(next, state.size, viewport.clientWidth, viewport.clientHeight, state.room) : next);
      return;
    }
    const item = state.items.find((entry) => entry.id === gesture.id);
    if (!item) return;
    const zoom = viewRef.current.zoom;
    if (gesture.kind === 'move') {
      if (!gesture.moved && Math.hypot(dx, dy) < 3) return;
      gesture.moved = true;
      setPreview({
        id: item.id,
        x: clamp(gesture.itemX + dx / zoom, 0, size.width - item.w),
        y: clamp(gesture.itemY + dy / zoom, 0, size.height - item.h),
        w: item.w,
        h: item.h,
      });
      return;
    }
    let w = clamp(gesture.w + dx / zoom, MIN_ITEM_SIZE, size.width - item.x);
    let h = clamp(gesture.h + dy / zoom, MIN_ITEM_SIZE, size.height - item.y);
    if (gesture.ratio) {
      // Images keep their shape.
      h = w / gesture.ratio;
      if (item.y + h > size.height) {
        h = size.height - item.y;
        w = h * gesture.ratio;
      }
    }
    setPreview({ id: item.id, x: item.x, y: item.y, w: Math.round(w), h: Math.round(h) });
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    const state = boardRef.current;
    if (gesture.kind === 'pan') {
      if (!gesture.moved && !gesture.fromItem) {
        // A plain click on empty board: first click clears the selection, next one starts typing.
        if (editingId || selectedId) {
          setEditingId(null);
          setSelectedId(null);
        } else {
          const point = toBoardPoint(event.clientX, event.clientY);
          const size = BOARD_DIMENSIONS[state?.size ?? 'L'];
          if (point.x >= 0 && point.y >= 0 && point.x <= size.width && point.y <= size.height) addText(point);
        }
      }
    } else if (preview && state) {
      commit(updateItem(state, preview.id, { x: preview.x, y: preview.y, w: preview.w, h: preview.h }));
    }
    setPreview(null);
    finishGesture();
  };

  // ---- item actions ----
  const change = (id: string, patch: Partial<BoardItem>) => {
    const state = boardRef.current;
    if (state) commit(updateItem(state, id, patch));
  };

  const finishEditing = (item: BoardItem) => {
    setEditingId(null);
    const state = boardRef.current;
    if (state && item.kind === 'text' && !(state.items.find((entry) => entry.id === item.id)?.text ?? '').trim()) {
      commit(removeItem(state, item.id));
      setSelectedId(null);
    }
  };

  const openLarge = () => {
    void invoke('open_board_window').catch(() => showError(t('board.windowError')));
  };

  if (!board) {
    return (
      <div className={variant === 'card' ? 'absolute inset-0 z-20 grid place-items-center rounded-xl bg-card text-xs text-info' : 'grid h-full place-items-center text-info'}>
        {t('board.loading')}
      </div>
    );
  }

  const dimensions = BOARD_DIMENSIONS[board.size];
  const surfaceClass = board.surface === 'cork' ? 'board-cork' : 'board-whiteboard';

  return (
    <div
      className={variant === 'card'
        ? 'absolute inset-0 z-20 flex flex-col overflow-hidden rounded-xl border border-theme-accent/50 bg-card'
        : 'flex h-full flex-col overflow-hidden bg-card'}
      role="region"
      aria-label={t('board.title')}
    >
      {error && <p className="px-2 py-1 text-xs text-red-300" role="alert">{error}</p>}

      <div
        ref={viewportRef}
        className={`relative min-h-0 flex-1 touch-none overflow-hidden bg-app-bg select-none ${linkFrom ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'}`}
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          setPreview(null);
          finishGesture();
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          const rect = viewportRef.current?.getBoundingClientRect();
          if (!rect) return;
          const target = event.target as Element;
          const linkId = target.closest<SVGElement>('[data-board-link]')?.dataset.boardLink ?? null;
          const itemId = linkId ? null : target.closest<HTMLElement>('[data-board-item]')?.dataset.boardItem ?? null;
          if (itemId) setSelectedId(itemId);
          if (linkId) setSelectedLinkId(linkId);
          setLinkFrom(null);
          setLinkCursor(null);
          setEditingId(null);
          setMenu({ x: event.clientX - rect.left, y: event.clientY - rect.top, clientX: event.clientX, clientY: event.clientY, point: toBoardPoint(event.clientX, event.clientY), itemId, linkId });
        }}
        onPointerEnter={() => {
          hoverRef.current = true;
        }}
        onPointerLeave={() => {
          hoverRef.current = false;
        }}
      >
        {board.room && (
          <BoardRoom
            view={view}
            boardWidth={dimensions.width}
            boardHeight={dimensions.height}
            viewportWidth={viewportSize.width}
            viewportHeight={viewportSize.height}
          />
        )}
        <div
          data-board-surface="true"
          className={`absolute top-0 left-0 origin-top-left rounded-[18px] ${surfaceClass}`}
          style={{
            width: dimensions.width,
            height: dimensions.height,
            transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`,
            ...(board.surface === 'cork' ? { backgroundImage: `url(${CORK_TEXTURES[board.size]})`, backgroundSize: '100% 100%' } : {}),
          }}
        >
          {[...board.items].sort((a, b) => a.z - b.z).map((item) => {
            const box = preview?.id === item.id ? preview : item;
            const isSelected = item.id === selectedId;
            const isEditing = item.id === editingId;
            return (
              <div
                key={item.id}
                data-board-item={item.id}
                className={`absolute ${linkFrom ? 'cursor-crosshair' : item.locked ? 'cursor-grab' : 'cursor-move'} ${isSelected ? 'outline-2 outline-offset-2 outline-sky-500' : ''} ${
                  linkFrom && linkFrom.id !== item.id && hoveredItemId === item.id ? 'outline-2 outline-offset-4 outline-dashed outline-red-500' : ''
                } ${
                  item.kind === 'sticky' ? 'board-sticky rounded-sm p-3 pt-5' : ''
                } ${item.kind === 'text' ? 'rounded-md p-1.5' : ''}`}
                style={{
                  left: box.x,
                  top: box.y,
                  width: box.w,
                  height: box.h,
                  zIndex: item.z,
                  backgroundColor: item.kind === 'sticky' ? item.color : undefined,
                }}
                onPointerDown={(event) => handleItemPointerDown(event, item)}
                onPointerEnter={() => setHoveredItemId(item.id)}
                onPointerLeave={() => setHoveredItemId((current) => (current === item.id ? null : current))}
                onDoubleClick={(event) => {
                  event.stopPropagation();
                  if (item.locked) return;
                  if (item.kind !== 'image' || item.framed) {
                    setSelectedId(item.id);
                    setEditingId(item.id);
                  }
                }}
              >
                {item.kind === 'image' ? (
                  <>
                    {item.framed && (
                      // Instant-photo frame drawn around the picture, with the caption below it.
                      <div className="board-polaroid pointer-events-none absolute -inset-x-3 -top-3 -bottom-14" aria-hidden={!item.caption}>
                        <div className="absolute inset-x-3 bottom-2 flex h-10 items-center justify-center">
                          {isEditing ? null : <span className="board-caption truncate">{item.caption}</span>}
                        </div>
                      </div>
                    )}
                    {imageUrls[item.imageId ?? ''] ? (
                      <img
                        src={imageUrls[item.imageId ?? '']}
                        alt={item.caption ?? ''}
                        draggable={false}
                        className={`pointer-events-none relative size-full ${item.framed ? '' : 'rounded-sm shadow-[0_6px_18px_rgba(0,0,0,0.35)]'}`}
                      />
                    ) : (
                      <div className="relative size-full rounded-sm bg-black/10" />
                    )}
                    {item.framed && isEditing && (
                      <input
                        autoFocus
                        value={item.caption ?? ''}
                        maxLength={MAX_CAPTION_LENGTH}
                        placeholder={t('board.captionPlaceholder')}
                        className="board-caption absolute inset-x-0 -bottom-12 h-9 bg-transparent text-center outline-none"
                        onPointerDown={(event) => event.stopPropagation()}
                        onChange={(event) => change(item.id, { caption: event.target.value })}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') setEditingId(null);
                        }}
                        onBlur={() => setEditingId(null)}
                      />
                    )}
                    {item.framed && <span className="board-pin" aria-hidden="true" />}
                  </>
                ) : isEditing ? (
                  <textarea
                    autoFocus
                    value={item.text ?? ''}
                    maxLength={MAX_BOARD_TEXT_LENGTH}
                    placeholder={t('board.typeHere')}
                    className="board-text size-full resize-none bg-transparent outline-none placeholder:text-slate-500"
                    style={{
                      color: item.textColor,
                      fontSize: `${item.fontSize ?? DEFAULT_FONT_PT}pt`,
                      fontFamily: cssFontFamily(item.fontFamily),
                    }}
                    onPointerDown={(event) => event.stopPropagation()}
                    onChange={(event) => change(item.id, { text: event.target.value })}
                    onBlur={() => finishEditing(item)}
                  />
                ) : (
                  <div className="board-text size-full overflow-hidden break-words whitespace-pre-wrap" style={{
                      color: item.textColor,
                      fontSize: `${item.fontSize ?? DEFAULT_FONT_PT}pt`,
                      fontFamily: cssFontFamily(item.fontFamily),
                    }}
                  >
                    {item.text}
                  </div>
                )}
                {item.kind === 'sticky' && <span className="board-pin" aria-hidden="true" />}
                {item.locked && <span className="absolute -top-2 -right-2 text-sm" aria-label={t('board.locked')}>🔒</span>}
                {item.badge !== undefined && (
                  <span className="board-badge" aria-label={t('board.stepNamed', { count: item.badge })}>{item.badge}</span>
                )}
                {isSelected && !item.locked && !isEditing && (
                  <span
                    className="absolute -right-2 -bottom-2 size-4 cursor-nwse-resize rounded-sm border-2 border-sky-500 bg-white"
                    style={{ transform: `scale(${1 / Math.max(view.zoom, 0.25)})`, transformOrigin: 'bottom right' }}
                    onPointerDown={(event) => handleResizePointerDown(event, item)}
                    aria-hidden="true"
                  />
                )}
              </div>
            );
          })}
          <svg
            className="pointer-events-none absolute inset-0 overflow-visible"
            width={dimensions.width}
            height={dimensions.height}
            style={{ zIndex: 99999 }}
            aria-hidden="true"
          >
            <defs>
              {LINK_COLORS.map((color) => (
                <marker key={color} id={`board-arrow-${color.slice(1)}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
                  <path d="M0 0 L10 5 L0 10 z" fill={color} />
                </marker>
              ))}
            </defs>
            {board.links.map((link) => {
              const fromItem = board.items.find((item) => item.id === link.from);
              const toItem = board.items.find((item) => item.id === link.to);
              if (!fromItem || !toItem) return null;
              const a = preview?.id === fromItem.id ? preview : fromItem;
              const b = preview?.id === toItem.id ? preview : toItem;
              let d: string;
              let ends: Array<{ x: number; y: number }> = [];
              if (link.style === 'string') {
                const pa = pinPoint(a);
                const pb = pinPoint(b);
                d = stringPath(pa, pb);
                ends = [pa, pb];
              } else {
                const start = edgePoint(a, b.x + b.w / 2, b.y + b.h / 2);
                const end = edgePoint(b, a.x + a.w / 2, a.y + a.h / 2);
                d = `M ${start.x} ${start.y} L ${end.x} ${end.y}`;
              }
              const active = link.id === selectedLinkId || hoveredItemId === link.from || hoveredItemId === link.to;
              return (
                <g key={link.id} data-board-link={link.id}>
                  <path
                    d={d}
                    fill="none"
                    stroke={link.color}
                    strokeWidth={active ? 5 : 3.5}
                    strokeLinecap="round"
                    markerEnd={link.style === 'arrow' ? `url(#board-arrow-${link.color.slice(1)})` : undefined}
                    opacity={active ? 1 : 0.88}
                    className={link.style === 'string' ? 'board-string' : ''}
                  />
                  {/* Wide invisible stroke so the link is easy to click or right-click. */}
                  <path
                    d={d}
                    data-board-link={link.id}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={16}
                    className="pointer-events-auto cursor-pointer"
                    onPointerDown={(event) => {
                      if (event.button !== 0) return;
                      event.stopPropagation();
                      setMenu(null);
                      setSelectedId(null);
                      setSelectedLinkId(link.id);
                    }}
                  />
                  {ends.map((point, index) => (
                    <circle key={index} cx={point.x} cy={point.y} r={6} className="board-pin-dot" />
                  ))}
                </g>
              );
            })}
            {linkFrom && linkCursor && (() => {
              const source = board.items.find((item) => item.id === linkFrom.id);
              if (!source) return null;
              const start = linkFrom.style === 'string' ? pinPoint(source) : { x: source.x + source.w / 2, y: source.y + source.h / 2 };
              return (
                <path
                  d={linkFrom.style === 'string' ? stringPath(start, linkCursor) : `M ${start.x} ${start.y} L ${linkCursor.x} ${linkCursor.y}`}
                  fill="none"
                  stroke={linkFrom.style === 'arrow' ? LINK_COLORS[1] : LINK_COLORS[0]}
                  strokeWidth={3}
                  strokeDasharray="10 8"
                  opacity={0.8}
                />
              );
            })()}
          </svg>
        </div>
        {linkFrom && (
          <p className="pointer-events-none absolute inset-x-0 top-2 text-center">
            <span className="rounded-full bg-card/90 px-3 py-1 text-xs text-heading shadow">{t('board.linkHint')}</span>
          </p>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            const start = imagePointRef.current;
            files.forEach((file, index) => {
              const point = start ? { x: start.x + index * 40, y: start.y + index * 40 } : null;
              void addImage(file, point);
            });
          }}
        />
        {board.items.length === 0 && (
          <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-xs text-info">{t('board.emptyHint')}</p>
        )}
        <span className="pointer-events-none absolute right-2 bottom-1.5 text-[10px] text-info">{Math.round(view.zoom * 100)}%</span>
        {menu && (() => {
          const item = menu.itemId ? board.items.find((entry) => entry.id === menu.itemId) ?? null : null;
          const link = menu.linkId ? board.links.find((entry) => entry.id === menu.linkId) ?? null : null;
          const viewport = viewportRef.current;
          const row = 'flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-left text-xs text-heading hover:bg-theme-accent-bg disabled:cursor-not-allowed disabled:opacity-50';
          const run = (action: () => void) => () => {
            setMenu(null);
            action();
          };
          return (
            <BoardMenu
              x={menu.clientX}
              y={menu.clientY}
              onClose={() => setMenu(null)}
            >
              {link ? (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className={row}
                    onClick={run(() => commit(updateLink(board, link.id, { style: link.style === 'arrow' ? 'string' : 'arrow' })))}
                  >
                    {link.style === 'arrow' ? `〰 ${t('board.makeString')}` : `➜ ${t('board.makeArrow')}`}
                  </button>
                  {link.style === 'arrow' && (
                    <button type="button" role="menuitem" className={row} onClick={run(() => commit(reverseLink(board, link.id)))}>
                      ⇄ {t('board.reverseArrow')}
                    </button>
                  )}
                  <div className="flex gap-1.5 px-2 py-1" role="group" aria-label={t('board.color')}>
                    {LINK_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={`size-5 shrink-0 cursor-pointer rounded-full border ${link.color === color ? 'border-heading' : 'border-black/20'}`}
                        style={{ backgroundColor: color }}
                        aria-label={t('board.color')}
                        onClick={run(() => commit(updateLink(board, link.id, { color })))}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    className={`${row} text-red-300`}
                    onClick={run(() => {
                      commit(removeLink(board, link.id));
                      setSelectedLinkId(null);
                    })}
                  >
                    🗑 {t('board.deleteLink')}
                  </button>
                </>
              ) : item ? (
                <>
                  <button type="button" role="menuitem" className={row} onClick={run(() => change(item.id, { locked: !item.locked }))}>
                    {item.locked ? `🔓 ${t('board.unlock')}` : `🔒 ${t('board.lock')}`}
                  </button>
                  {item.kind !== 'image' && (
                    <button type="button" role="menuitem" className={row} disabled={item.locked} onClick={run(() => setEditingId(item.id))}>
                      ✎ {t('board.edit')}
                    </button>
                  )}
                  <button type="button" role="menuitem" className={row} onClick={run(() => commit(bringToFront(board, item.id)))}>
                    ⬆ {t('board.toFront')}
                  </button>
                  {item.kind === 'sticky' && (
                    <div className="flex items-center gap-1.5 px-2 py-1" role="group" aria-label={t('board.paperColor')}>
                      <span className="w-12 shrink-0 text-[10px] text-info">{t('board.paperColor')}</span>
                      {STICKY_COLORS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          className={`size-5 shrink-0 cursor-pointer rounded-full border ${item.color === color ? 'border-heading' : 'border-black/20'}`}
                          style={{ backgroundColor: color }}
                          aria-label={t('board.paperColor')}
                          onClick={run(() => change(item.id, { color }))}
                        />
                      ))}
                      <RainbowColorButton
                        value={item.color ?? STICKY_COLORS[0]}
                        label={t('board.anyColor')}
                        onPick={(color) => change(item.id, { color })}
                      />
                    </div>
                  )}
                  {item.kind !== 'image' && (
                    <div className="flex items-center gap-1.5 px-2 py-1" role="group" aria-label={t('board.textColor')}>
                      <span className="w-12 shrink-0 text-[10px] text-info">{t('board.textColor')}</span>
                      {TEXT_COLORS.map((color) => (
                        <button
                          key={color}
                          type="button"
                          className={`size-5 shrink-0 cursor-pointer rounded-full border ${(item.textColor ?? TEXT_COLORS[0]) === color ? 'border-heading' : 'border-black/20'}`}
                          style={{ backgroundColor: color }}
                          aria-label={t('board.textColor')}
                          onClick={run(() => change(item.id, { textColor: color }))}
                        />
                      ))}
                      <RainbowColorButton
                        value={item.textColor ?? TEXT_COLORS[0]}
                        label={t('board.anyColor')}
                        onPick={(color) => change(item.id, { textColor: color })}
                      />
                    </div>
                  )}
                  {item.kind !== 'image' && (
                    <div className="flex items-center gap-1.5 px-2 py-1" role="group" aria-label={t('board.fontSize')}>
                      <span className="w-12 shrink-0 text-[10px] text-info">{t('board.fontSize')}</span>
                      <button
                        type="button"
                        className="grid size-6 cursor-pointer place-items-center rounded border border-theme-border text-sm text-heading hover:bg-theme-accent-bg disabled:opacity-40"
                        aria-label={t('board.fontSmaller')}
                        disabled={(item.fontSize ?? DEFAULT_FONT_PT) <= MIN_FONT_PT}
                        onClick={() => change(item.id, { fontSize: clampFontSize((item.fontSize ?? DEFAULT_FONT_PT) - 1) })}
                      >
                        −
                      </button>
                      <FontSizeInput
                        value={item.fontSize ?? DEFAULT_FONT_PT}
                        label={t('board.fontSize')}
                        onCommit={(fontSize) => change(item.id, { fontSize })}
                      />
                      <button
                        type="button"
                        className="grid size-6 cursor-pointer place-items-center rounded border border-theme-border text-sm text-heading hover:bg-theme-accent-bg disabled:opacity-40"
                        aria-label={t('board.fontBigger')}
                        disabled={(item.fontSize ?? DEFAULT_FONT_PT) >= MAX_FONT_PT}
                        onClick={() => change(item.id, { fontSize: clampFontSize((item.fontSize ?? DEFAULT_FONT_PT) + 1) })}
                      >
                        +
                      </button>
                      <span className="text-[10px] text-info">pt</span>
                    </div>
                  )}
                  {item.kind !== 'image' && (
                    <div className="flex items-center gap-1.5 px-2 py-1">
                      <span className="w-12 shrink-0 text-[10px] text-info">{t('board.font')}</span>
                      <select
                        value={item.fontFamily ?? ''}
                        aria-label={t('board.font')}
                        className="h-6 min-w-0 flex-1 cursor-pointer rounded border border-theme-border bg-panel px-1 text-xs text-heading outline-none focus:border-theme-accent"
                        style={{ fontFamily: cssFontFamily(item.fontFamily) }}
                        onChange={(event) => change(item.id, { fontFamily: event.target.value || undefined })}
                      >
                        <option value="">{t('board.defaultFont')}</option>
                        {(systemFonts.length > 0 ? systemFonts : item.fontFamily ? [item.fontFamily] : []).map((family) => (
                          <option key={family} value={family} style={{ fontFamily: cssFontFamily(family) }}>
                            {family}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {item.kind === 'image' && (
                    <button type="button" role="menuitem" className={row} onClick={run(() => change(item.id, { framed: !item.framed }))}>
                      ▣ {item.framed ? t('board.removeFrame') : t('board.addFrame')}
                    </button>
                  )}
                  {item.kind === 'image' && item.framed && (
                    <button type="button" role="menuitem" className={row} disabled={item.locked} onClick={run(() => setEditingId(item.id))}>
                      ✎ {t('board.editCaption')}
                    </button>
                  )}
                  {item.kind === 'image' && item.naturalWidth && item.naturalHeight && (
                    <button
                      type="button"
                      role="menuitem"
                      className={row}
                      disabled={item.locked}
                      title={t('board.realSizeHint')}
                      onClick={run(() => change(item.id, { w: item.naturalWidth, h: item.naturalHeight }))}
                    >
                      ⤢ {t('board.realSize')}
                    </button>
                  )}
                  <div className="my-0.5 h-px bg-theme-border" />
                  <button type="button" role="menuitem" className={row} onClick={run(() => setLinkFrom({ id: item.id, style: 'string' }))}>
                    〰 {t('board.connectString')}
                  </button>
                  <button type="button" role="menuitem" className={row} onClick={run(() => setLinkFrom({ id: item.id, style: 'arrow' }))}>
                    ➜ {t('board.connectArrow')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={row}
                    onClick={run(() => change(item.id, { badge: item.badge === undefined ? nextBadge(board) : undefined }))}
                  >
                    {item.badge === undefined ? `① ${t('board.addStep')}` : `⊘ ${t('board.removeStep')}`}
                  </button>
                  <div className="my-0.5 h-px bg-theme-border" />
                  <button
                    type="button"
                    role="menuitem"
                    className={`${row} text-red-300`}
                    disabled={item.locked}
                    title={item.locked ? t('board.lockedHint') : undefined}
                    onClick={run(() => {
                      commit(removeItem(board, item.id));
                      setSelectedId(null);
                    })}
                  >
                    🗑 {t('board.delete')}
                  </button>
                </>
              ) : (
                <>
                  <button type="button" role="menuitem" className={row} onClick={run(() => addText(menu.point))}>
                    ✎ {t('board.addText')}
                  </button>
                  <button type="button" role="menuitem" className={row} onClick={run(() => addSticky(menu.point))}>
                    ▢ {t('board.addSticky')}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className={row}
                    onClick={run(() => {
                      imagePointRef.current = menu.point;
                      fileInputRef.current?.click();
                    })}
                  >
                    🖼 {t('board.addImage')}
                  </button>
                  <div className="my-0.5 h-px bg-theme-border" />
                  <div className="flex items-center gap-1 px-2 py-1" role="group" aria-label={t('board.size')}>
                    <span className="mr-auto text-xs text-info">{t('board.size')}</span>
                    {SIZES.map((size) => (
                      <button
                        key={size}
                        type="button"
                        aria-pressed={board.size === size}
                        className={`cursor-pointer rounded px-1.5 py-0.5 text-xs ${board.size === size ? 'bg-theme-accent text-white' : 'text-heading hover:bg-theme-accent-bg'}`}
                        onClick={run(() => {
                          commit(resizeBoard(board, size));
                          if (viewport) setView(fitView(size, viewport.clientWidth, viewport.clientHeight));
                        })}
                      >
                        {size}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    className={row}
                    onClick={run(() => commit({ ...board, surface: board.surface === 'cork' ? 'whiteboard' : 'cork' }))}
                  >
                    ◧ {board.surface === 'cork' ? t('board.useWhiteboard') : t('board.useCork')}
                  </button>
                  <button type="button" role="menuitem" className={row} onClick={run(() => commit({ ...board, room: !board.room }))}>
                    ⌂ {board.room ? t('board.roomOff') : t('board.roomOn')}
                  </button>
                  <button type="button" role="menuitem" className={row} onClick={run(fitToViewport)}>
                    ⊡ {t('board.fit')}
                  </button>
                  {variant === 'card' && (
                    <>
                      <div className="my-0.5 h-px bg-theme-border" />
                      <button type="button" role="menuitem" className={row} onClick={run(openLarge)}>
                        ⤢ {t('board.expand')}
                      </button>
                      <button type="button" role="menuitem" className={row} onClick={run(() => onClose?.())}>
                        × {t('board.close')}
                      </button>
                    </>
                  )}
                </>
              )}
            </BoardMenu>
          );
        })()}
      </div>
    </div>
  );
}

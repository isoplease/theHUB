import { invoke } from '@tauri-apps/api/core';
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useLanguage } from '../i18n';
import {
  addItem,
  BOARD_DIMENSIONS,
  bringToFront,
  clamp,
  fitView,
  initialImageSize,
  MAX_BOARD_TEXT_LENGTH,
  MIN_ITEM_SIZE,
  removeItem,
  resizeBoard,
  STICKY_COLORS,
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
const TEXT_DEFAULT = { w: 260, h: 64 };
const STICKY_DEFAULT = { w: 220, h: 200 };
const smallButton = 'cursor-pointer rounded-md border border-theme-border bg-panel px-2 py-1 text-xs text-heading transition-colors hover:border-theme-accent disabled:cursor-not-allowed disabled:opacity-50';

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

export function PinBoard({ variant, onClose }: PinBoardProps) {
  const { t } = useLanguage();
  const [board, setBoard] = useState<BoardState | null>(null);
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 0.3 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; x: number; y: number; w: number; h: number } | null>(null);
  const [imageUrls, setImageUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState('');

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
      event.preventDefault();
      const rect = viewport.getBoundingClientRect();
      const factor = Math.exp(-event.deltaY * 0.0015);
      setView((current) => zoomAt(current, event.clientX - rect.left, event.clientY - rect.top, current.zoom * factor));
    };
    viewport.addEventListener('wheel', handleWheel, { passive: false });
    return () => viewport.removeEventListener('wheel', handleWheel);
  }, []);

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

  const addSticky = () => {
    const id = newId();
    const color = STICKY_COLORS[(boardRef.current?.items.length ?? 0) % STICKY_COLORS.length];
    createItem({ id, kind: 'sticky', ...placeAt(null, STICKY_DEFAULT.w, STICKY_DEFAULT.h), ...STICKY_DEFAULT, locked: false, text: '', color });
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
      if (editingId) {
        if (event.key === 'Escape') setEditingId(null);
        return;
      }
      if (!hoverRef.current && variant === 'card') return;
      const state = boardRef.current;
      const selected = state?.items.find((item) => item.id === selectedId);
      if ((event.key === 'Delete' || event.key === 'Backspace') && state && selected && !selected.locked) {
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
    startPan(event, false);
  };

  const handleItemPointerDown = (event: ReactPointerEvent<HTMLDivElement>, item: BoardItem) => {
    if (event.button !== 0) return;
    event.stopPropagation();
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
      setView({ ...gesture.view, x: gesture.view.x + dx, y: gesture.view.y + dy });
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
  const selected = board?.items.find((item) => item.id === selectedId) ?? null;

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
      <div className="flex flex-wrap items-center gap-1.5 border-b border-theme-border px-2 py-1.5">
        <span className="mr-1 text-xs font-semibold text-heading">{t('board.title')}</span>
        <button type="button" className={smallButton} onClick={() => addText(null)}>{t('board.addText')}</button>
        <button type="button" className={smallButton} onClick={addSticky}>{t('board.addSticky')}</button>
        <span className="mx-0.5 h-4 w-px bg-theme-border" aria-hidden="true" />
        <div className="flex overflow-hidden rounded-md border border-theme-border" role="group" aria-label={t('board.size')}>
          {SIZES.map((size) => (
            <button
              key={size}
              type="button"
              aria-pressed={board.size === size}
              className={`cursor-pointer px-2 py-1 text-xs ${board.size === size ? 'bg-theme-accent text-white' : 'bg-panel text-heading hover:bg-theme-accent-bg'}`}
              onClick={() => {
                commit(resizeBoard(board, size));
                const viewport = viewportRef.current;
                if (viewport) setView(fitView(size, viewport.clientWidth, viewport.clientHeight));
              }}
            >
              {size}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={smallButton}
          onClick={() => commit({ ...board, surface: board.surface === 'cork' ? 'whiteboard' : 'cork' })}
          title={t('board.surface')}
        >
          {board.surface === 'cork' ? t('board.cork') : t('board.whiteboard')}
        </button>
        <span className="mx-0.5 h-4 w-px bg-theme-border" aria-hidden="true" />
        <button type="button" className={smallButton} onClick={fitToViewport} title={t('board.fit')}>{Math.round(view.zoom * 100)}%</button>
        <span className="flex-1" />
        {variant === 'card' && (
          <>
            <button
              type="button"
              className="grid size-6 cursor-pointer place-items-center rounded-md text-info hover:bg-theme-accent-bg hover:text-heading"
              title={t('board.expand')}
              aria-label={t('board.expand')}
              onClick={openLarge}
            >
              <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                <path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" />
              </svg>
            </button>
            <button
              type="button"
              className="grid size-6 cursor-pointer place-items-center rounded-md text-info hover:bg-theme-accent-bg hover:text-heading"
              title={t('board.close')}
              aria-label={t('board.close')}
              onClick={onClose}
            >
              ×
            </button>
          </>
        )}
      </div>

      {selected && (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-theme-border px-2 py-1 text-xs">
          <button type="button" className={smallButton} aria-pressed={selected.locked} onClick={() => change(selected.id, { locked: !selected.locked })}>
            {selected.locked ? `🔒 ${t('board.unlock')}` : `🔓 ${t('board.lock')}`}
          </button>
          {selected.kind === 'sticky' && STICKY_COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className={`size-5 cursor-pointer rounded-full border ${selected.color === color ? 'border-heading' : 'border-black/20'}`}
              style={{ backgroundColor: color }}
              aria-label={t('board.color')}
              onClick={() => change(selected.id, { color })}
            />
          ))}
          {selected.kind === 'image' && selected.naturalWidth && selected.naturalHeight && (
            <button
              type="button"
              className={smallButton}
              disabled={selected.locked}
              onClick={() => change(selected.id, { w: selected.naturalWidth, h: selected.naturalHeight })}
              title={t('board.realSizeHint')}
            >
              {t('board.realSize')}
            </button>
          )}
          <button
            type="button"
            className={`${smallButton} text-red-300`}
            disabled={selected.locked}
            onClick={() => {
              commit(removeItem(board, selected.id));
              setSelectedId(null);
            }}
          >
            {t('board.delete')}
          </button>
          {selected.locked && <span className="text-info">{t('board.lockedHint')}</span>}
        </div>
      )}

      {error && <p className="px-2 py-1 text-xs text-red-300" role="alert">{error}</p>}

      <div
        ref={viewportRef}
        className="relative min-h-0 flex-1 cursor-grab touch-none overflow-hidden bg-app-bg select-none active:cursor-grabbing"
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          setPreview(null);
          finishGesture();
        }}
        onPointerEnter={() => {
          hoverRef.current = true;
        }}
        onPointerLeave={() => {
          hoverRef.current = false;
        }}
      >
        <div
          data-board-surface="true"
          className={`absolute top-0 left-0 origin-top-left rounded-[18px] ${surfaceClass}`}
          style={{ width: dimensions.width, height: dimensions.height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
        >
          {[...board.items].sort((a, b) => a.z - b.z).map((item) => {
            const box = preview?.id === item.id ? preview : item;
            const isSelected = item.id === selectedId;
            const isEditing = item.id === editingId;
            return (
              <div
                key={item.id}
                className={`absolute ${item.locked ? 'cursor-grab' : 'cursor-move'} ${isSelected ? 'outline-2 outline-offset-2 outline-sky-500' : ''} ${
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
                onDoubleClick={(event) => {
                  event.stopPropagation();
                  if (item.kind !== 'image') {
                    setSelectedId(item.id);
                    setEditingId(item.id);
                  }
                }}
              >
                {item.kind === 'image' ? (
                  imageUrls[item.imageId ?? ''] ? (
                    <img src={imageUrls[item.imageId ?? '']} alt="" draggable={false} className="pointer-events-none size-full rounded-sm shadow-[0_6px_18px_rgba(0,0,0,0.35)]" />
                  ) : (
                    <div className="size-full rounded-sm bg-black/10" />
                  )
                ) : isEditing ? (
                  <textarea
                    autoFocus
                    value={item.text ?? ''}
                    maxLength={MAX_BOARD_TEXT_LENGTH}
                    placeholder={t('board.typeHere')}
                    className="board-text size-full resize-none bg-transparent outline-none placeholder:text-slate-500"
                    onPointerDown={(event) => event.stopPropagation()}
                    onChange={(event) => change(item.id, { text: event.target.value })}
                    onBlur={() => finishEditing(item)}
                  />
                ) : (
                  <div className="board-text size-full overflow-hidden break-words whitespace-pre-wrap">{item.text}</div>
                )}
                {item.kind === 'sticky' && <span className="board-pin" aria-hidden="true" />}
                {item.locked && <span className="absolute -top-2 -right-2 text-sm" aria-label={t('board.locked')}>🔒</span>}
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
        </div>
        {board.items.length === 0 && (
          <p className="pointer-events-none absolute inset-x-0 bottom-3 text-center text-xs text-info">{t('board.emptyHint')}</p>
        )}
      </div>
    </div>
  );
}

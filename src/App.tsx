import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { emitTo, listen } from '@tauri-apps/api/event';
import { getCurrentWebviewWindow } from '@tauri-apps/api/webviewWindow';
import { invokeWhenReady } from './services/ready';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { AppearanceSettings } from './components/AppearanceSettings';
import { Contacts } from './components/Contacts';
import { DateTimeDisplay } from './components/DateTimeDisplay';
import { UpcomingDateLine } from './components/UpcomingDateLine';
import { TaskCountLine } from './components/TaskCountLine';
import { DailySummaryCard } from './components/DailySummaryCard';
import type { DailySummary } from './services/dailySummary';
import { SharedAccountStatus } from './components/SharedAccountStatus';
import { DateTracker } from './components/DateTracker';
import { FloatingMediaControls, MediaControls } from './components/MediaControls';
import { PathShortcuts } from './components/PathShortcuts';
import { parseShortcutCount, SHORTCUT_COUNT_KEY } from './services/shortcuts';
import { QUICK_NOTE_CAPTURE_EVENT, QuickNote } from './components/QuickNote';
import { ScreenshotTool } from './components/ScreenshotTool';
import { TimeTools } from './components/TimeTools';
import { TodoList, type TasksSnapshot } from './components/TodoList';
import { BUTTON as DOCK_BUTTON, ICONS as DOCK_ICONS, TaskbarDock, type DockTab } from './components/TaskbarDock';
import { storageService } from './services/storage';
import { useMediaController } from './services/media';
import { startFrontendDiagnostics } from './services/diagnostics';
import {
  startReminderService,
  TODO_REMINDER_BALLOON_EVENT,
  TODO_REMINDER_OPEN_EVENT,
  DAILY_SUMMARY_EVENT,
  type TodoReminderBalloonDetail,
} from './services/reminders';
import type { DateEventItem, ThemeMode } from './types/app';
import appIcon from '../icons/thehub-icon.png';
import { useLanguage } from './i18n';
import {
  CARD_VISIBILITY_KEY, MEDIA_CONTROLS_ENABLED_KEY, DEFAULT_CARD_ORDER,
  cardTitleKey, parseCardVisibility, reorderVisibleCards,
  type CardId,
} from './services/cards';

const LAYOUT_MODE_KEY = 'dashboard-layout-mode-v1';
const MONITOR_KEY = 'dashboard-monitor-v1';
const SIZE_KEY = 'dashboard-size-v1';
type SizeMode = 'small' | 'medium' | 'large';
const SIZE_ORDER: readonly SizeMode[] = ['small', 'medium', 'large'];
type LayoutMode = 'side' | 'taskbar';

const Calculator = lazy(() => import('./components/Calculator').then((module) => ({
  default: module.Calculator,
})));

const WORKSPACE_LABEL_KEY = 'dashboard-workspace-label-v1';
const WORKSPACE_LABEL_COLOR_KEY = 'dashboard-workspace-label-color-v1';
const CARD_ORDER_KEY = 'dashboard-card-order-v1';

function RefreshIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[18px] fill-none stroke-current" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 11a8 8 0 1 0-2.34 5.66" />
      <path d="M20 5v6h-6" />
    </svg>
  );
}

function loadCardOrder(): CardId[] {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(CARD_ORDER_KEY) ?? 'null');
    if (!Array.isArray(stored)) return [...DEFAULT_CARD_ORDER];

    const validCards = new Set<string>(DEFAULT_CARD_ORDER);
    if (new Set(stored).size !== stored.length
      || !stored.every((card): card is CardId => typeof card === 'string' && validCards.has(card))) {
      return [...DEFAULT_CARD_ORDER];
    }

    const migratedOrder = [...stored];
    DEFAULT_CARD_ORDER.forEach((card) => {
      if (migratedOrder.includes(card)) return;
      if (card === 'media') {
        const shortcutIndex = migratedOrder.indexOf('shortcuts');
        migratedOrder.splice(shortcutIndex < 0 ? 0 : shortcutIndex + 1, 0, card);
      } else if (card === 'contacts') {
        const dateTrackerIndex = migratedOrder.indexOf('dateTracker');
        migratedOrder.splice(dateTrackerIndex < 0 ? migratedOrder.length : dateTrackerIndex + 1, 0, card);
      } else {
        migratedOrder.push(card);
      }
    });
    return migratedOrder;
  } catch {
    return [...DEFAULT_CARD_ORDER];
  }
}

interface SortableCardProps {
  readonly id: CardId;
  readonly visible: boolean;
  readonly label: string;
  readonly removeLabel: string;
  readonly onRemove: () => void;
  readonly children: (dragHandle: ReactNode) => ReactNode;
}

function SortableCard({ id, visible, label, removeLabel, onRemove, children }: SortableCardProps) {
  const {
    attributes,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled: !visible });
  const dragGrip = (
    <button
      ref={setActivatorNodeRef}
      type="button"
      className="grid size-8 shrink-0 touch-none cursor-grab place-items-center rounded-lg border border-transparent bg-transparent text-info transition-all hover:border-theme-border hover:bg-panel hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent/40 active:cursor-grabbing"
      aria-label={label}
      title={label}
      {...attributes}
      {...listeners}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[18px] fill-current">
        <circle cx="8" cy="6" r="1.4" />
        <circle cx="16" cy="6" r="1.4" />
        <circle cx="8" cy="12" r="1.4" />
        <circle cx="16" cy="12" r="1.4" />
        <circle cx="8" cy="18" r="1.4" />
        <circle cx="16" cy="18" r="1.4" />
      </svg>
    </button>
  );
  const dragHandle = (
    <div className="flex shrink-0 items-center gap-0.5">
      {dragGrip}
      <button
        type="button"
        className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg border border-transparent bg-transparent text-info transition-all hover:border-theme-border hover:bg-red-600/15 hover:text-red-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent/40"
        aria-label={removeLabel}
        title={removeLabel}
        onClick={onRemove}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-[16px] fill-none stroke-current" strokeWidth="2" strokeLinecap="round">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  );

  return (
    <div
      ref={setNodeRef}
      data-card-id={id}
      hidden={!visible}
      className={`min-w-0 self-start ${isDragging ? 'relative z-20 opacity-80' : ''}`}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
    >
      {children(dragHandle)}
    </div>
  );
}

function isTauri(): boolean {
  return '__TAURI_INTERNALS__' in window;
}

// The reminder box lists at most this many entries (newest kept).
const MAX_REMINDER_BALLOONS = 12;

function App() {
  const { t } = useLanguage();
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [todoCount, setTodoCount] = useState(0);
  const [tasksSnapshot, setTasksSnapshot] = useState<TasksSnapshot | null>(null);
  const [automationCount, setAutomationCount] = useState(0);
  const [dateEvents, setDateEvents] = useState<readonly DateEventItem[]>([]);
  const [reminderBalloons, setReminderBalloons] = useState<TodoReminderBalloonDetail[]>([]);
  const [dailySummary, setDailySummary] = useState<DailySummary | null>(null);
  const [cardOrder, setCardOrder] = useState<CardId[]>(loadCardOrder);
  const cardSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const [workspaceLabel, setWorkspaceLabel] = useState(
    () => window.localStorage.getItem(WORKSPACE_LABEL_KEY) ?? 'Personal workspace',
  );
  const [workspaceLabelColor, setWorkspaceLabelColor] = useState(
    () => window.localStorage.getItem(WORKSPACE_LABEL_COLOR_KEY) ?? '#0e1a45',
  );
  const [shortcutCount, setShortcutCount] = useState(() => parseShortcutCount(
    window.localStorage.getItem(SHORTCUT_COUNT_KEY),
  ));
  const changeShortcutCount = (count: number) => {
    setShortcutCount(count);
    window.localStorage.setItem(SHORTCUT_COUNT_KEY, String(count));
  };
  const [cardVisibility, setCardVisibility] = useState(() => parseCardVisibility(
    window.localStorage.getItem(CARD_VISIBILITY_KEY),
    window.localStorage.getItem(MEDIA_CONTROLS_ENABLED_KEY),
  ));
  const mediaControlsEnabled = cardVisibility.media;
  const visibleCardOrder = cardOrder.filter((card) => cardVisibility[card]);
  const hiddenCards = cardOrder.filter((card) => !cardVisibility[card]);
  const [gadgetMenuOpen, setGadgetMenuOpen] = useState(false);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>(() => (
    window.localStorage.getItem(LAYOUT_MODE_KEY) === 'taskbar' ? 'taskbar' : 'side'
  ));
  const [dockTab, setDockTab] = useState<DockTab | null>(null);
  const [sizeMode, setSizeMode] = useState<SizeMode>(() => {
    const stored = window.localStorage.getItem(SIZE_KEY);
    return SIZE_ORDER.find((size) => size === stored) ?? 'medium';
  });
  const [monitorCount, setMonitorCount] = useState(1);
  const [monitorIndex, setMonitorIndex] = useState(() => {
    const stored = Number.parseInt(window.localStorage.getItem(MONITOR_KEY) ?? '0', 10);
    return Number.isInteger(stored) && stored >= 0 && stored < 16 ? stored : 0;
  });
  const taskbarMode = layoutMode === 'taskbar';
  const [mediaCardVisible, setMediaCardVisible] = useState(true);
  const [windowReady, setWindowReady] = useState(() => !isTauri());
  const mediaRefreshKey = `${taskbarMode}:${monitorIndex}:${sizeMode}`;
  const mediaController = useMediaController(mediaControlsEnabled, windowReady, mediaRefreshKey);

  useEffect(() => {
    const showReminderBalloon = (event: Event) => {
      const detail = (event as CustomEvent<TodoReminderBalloonDetail>).detail;
      if (!detail?.id || !detail.task) return;
      setReminderBalloons((current) => (
        current.some((balloon) => balloon.id === detail.id)
          ? current
          : [...current, detail].slice(-MAX_REMINDER_BALLOONS)
      ));
    };
    window.addEventListener(TODO_REMINDER_BALLOON_EVENT, showReminderBalloon);
    return () => window.removeEventListener(TODO_REMINDER_BALLOON_EVENT, showReminderBalloon);
  }, []);

  useEffect(() => {
    const showDailySummary = (event: Event) => {
      const detail = (event as CustomEvent<DailySummary>).detail;
      if (detail?.dateKey) setDailySummary(detail);
    };
    window.addEventListener(DAILY_SUMMARY_EVENT, showDailySummary);
    return () => window.removeEventListener(DAILY_SUMMARY_EVENT, showDailySummary);
  }, []);

  useEffect(() => {
    const storedTheme = window.localStorage.getItem('theme') as ThemeMode | null;
    if (storedTheme === 'light' || storedTheme === 'dark') {
      setTheme(storedTheme);
    }
    void storageService.init();
    // Load tasks and tracked dates for the header even before their cards report them.
    void storageService.getTodos()
      .then((items) => {
        setTasksSnapshot((current) => current ?? { todos: items, concealed: false });
        setTodoCount((current) => (current > 0 ? current : items.length));
      })
      .catch(() => undefined);
    void storageService.getDateEvents()
      .then((items) => setDateEvents((current) => (current.length > 0 ? current : items)))
      .catch(() => undefined);
    const stopDiagnostics = startFrontendDiagnostics();
    let disposed = false;
    let stopReminders: (() => void) | undefined;
    void startReminderService().then((stop) => {
      if (disposed) stop();
      else stopReminders = stop;
    });
    return () => {
      disposed = true;
      stopDiagnostics();
      stopReminders?.();
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem('theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!isTauri()) return undefined;
    let cancelled = false;
    void invokeWhenReady('prepare_main_window', { decorations: false, taskbar: taskbarMode, expanded: false, monitor: monitorIndex, size: sizeMode })
      .then(() => {
        if (!cancelled) setWindowReady(true);
      })
      .catch((error) => console.error('Ana pencere hazırlanamadı:', error));
    return () => {
      cancelled = true;
    };
  }, [taskbarMode, monitorIndex, sizeMode]);

  // Açılan gadget penceresi ayrı bir pencere; şerit seçimi onunla eşlenir.
  const openDockTab = (tab: DockTab | null) => {
    setDockTab(tab);
    if (!isTauri()) return;
    if (tab) {
      void invoke('open_panel', { tab, monitor: monitorIndex, size: sizeMode }).catch((error) => console.error(error));
    } else {
      void invoke('close_panel').catch(() => undefined);
    }
  };

  // Ctrl+F12 (registered in Rust), when it brings theHUB forward: write into Quick Note I. The card in this window
  // is used when it is shown; in taskbar mode or with the card hidden, the notes panel
  // opens and is asked until it confirms (a newly created panel needs a moment).
  const openDockTabRef = useRef(openDockTab);
  openDockTabRef.current = openDockTab;
  const notesCardShown = !taskbarMode && cardVisibility.notes;
  useEffect(() => {
    if (!isTauri()) return undefined;
    let retryTimer: number | null = null;
    let confirmed = false;
    // Window-scoped listeners: they hear only events sent to this window, not the
    // ones this window sends to the panel.
    const thisWindow = getCurrentWebviewWindow();
    const stopAck = thisWindow.listen('quick-note-capture-ack', () => {
      confirmed = true;
    });
    const stop = thisWindow.listen('quick-note-capture', () => {
      if (notesCardShown) {
        window.dispatchEvent(new Event(QUICK_NOTE_CAPTURE_EVENT));
        return;
      }
      openDockTabRef.current('notes');
      confirmed = false;
      let attempts = 0;
      const ask = () => {
        if (confirmed || attempts >= 12) return;
        attempts += 1;
        void emitTo('panel', 'quick-note-capture').catch(() => undefined);
        retryTimer = window.setTimeout(ask, 250);
      };
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      ask();
    });
    return () => {
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      void stop.then((dispose) => dispose());
      void stopAck.then((dispose) => dispose());
    };
  }, [notesCardShown]);

  useEffect(() => {
    if (!isTauri()) return undefined;
    const stop = listen('dock-closed', () => setDockTab(null));
    return () => {
      void stop.then((dispose) => dispose());
    };
  }, []);

  useEffect(() => {
    // Görev çubuğu modunda diğer tüm ekranların görev çubuğuna da şerit konur.
    if (!isTauri()) return;
    void invoke('sync_strips', { enabled: taskbarMode, mainMonitor: monitorIndex }).catch((error) => console.error(error));
  }, [taskbarMode, monitorIndex]);

  useEffect(() => {
    if (!isTauri()) return undefined;
    const stops = [
      listen('strip-switch-layout', () => setLayoutMode('side')),
    ];
    return () => {
      stops.forEach((stop) => void stop.then((dispose) => dispose()));
    };
  }, []);

  useEffect(() => {
    // Yerleşim, ekran ya da boyut değişince açık gadget penceresi kapanır.
    setDockTab(null);
    if (isTauri()) void invoke('close_panel').catch(() => undefined);
  }, [taskbarMode, monitorIndex, sizeMode]);

  useEffect(() => {
    window.localStorage.setItem(SIZE_KEY, sizeMode);
  }, [sizeMode]);

  useEffect(() => {
    window.localStorage.setItem(MONITOR_KEY, String(monitorIndex));
  }, [monitorIndex]);

  useEffect(() => {
    if (!isTauri()) return;
    void invoke<number>('monitor_count')
      .then((count) => {
        setMonitorCount(Math.max(1, count));
        setMonitorIndex((current) => (current < count ? current : 0));
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    window.localStorage.setItem(LAYOUT_MODE_KEY, layoutMode);
  }, [layoutMode]);

  useEffect(() => {
    window.localStorage.setItem(WORKSPACE_LABEL_KEY, workspaceLabel);
    window.localStorage.setItem(WORKSPACE_LABEL_COLOR_KEY, workspaceLabelColor);
  }, [workspaceLabel, workspaceLabelColor]);

  useEffect(() => {
    window.localStorage.setItem(CARD_VISIBILITY_KEY, JSON.stringify(cardVisibility));
    window.localStorage.setItem(MEDIA_CONTROLS_ENABLED_KEY, String(mediaControlsEnabled));
  }, [cardVisibility, mediaControlsEnabled]);

  useEffect(() => {
    if (!mediaControlsEnabled || taskbarMode) {
      setMediaCardVisible(true);
      return undefined;
    }

    const mediaCard = document.querySelector<HTMLElement>('[data-card-id="media"]');
    if (!mediaCard) {
      setMediaCardVisible(false);
      return undefined;
    }

    let animationFrame: number | null = null;
    const updateVisibility = () => {
      animationFrame = null;
      const bounds = mediaCard.getBoundingClientRect();
      setMediaCardVisible(
        bounds.bottom > 0
        && bounds.top < window.innerHeight
        && bounds.right > 0
        && bounds.left < window.innerWidth,
      );
    };
    const scheduleVisibilityUpdate = () => {
      if (animationFrame !== null) return;
      animationFrame = window.requestAnimationFrame(updateVisibility);
    };
    const resizeObserver = new ResizeObserver(scheduleVisibilityUpdate);

    updateVisibility();
    resizeObserver.observe(mediaCard);
    window.addEventListener('scroll', scheduleVisibilityUpdate, true);
    window.addEventListener('resize', scheduleVisibilityUpdate);
    return () => {
      if (animationFrame !== null) window.cancelAnimationFrame(animationFrame);
      resizeObserver.disconnect();
      window.removeEventListener('scroll', scheduleVisibilityUpdate, true);
      window.removeEventListener('resize', scheduleVisibilityUpdate);
    };
  }, [cardOrder, cardVisibility, mediaControlsEnabled, taskbarMode, monitorIndex, sizeMode, windowReady]);

  const handleCardDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    setCardOrder((current) => {
      const next = reorderVisibleCards(current, cardVisibility, active.id as CardId, over.id as CardId);
      window.localStorage.setItem(CARD_ORDER_KEY, JSON.stringify(next));
      return next;
    });
  };

  const balloons = (
    <div
      className={`pointer-events-none fixed right-4 z-[70] flex w-[min(20rem,calc(100vw-2rem))] flex-col gap-2 ${taskbarMode ? 'bottom-20' : 'top-16'}`}
      aria-live="polite"
    >
      {dailySummary && (
        <DailySummaryCard
          summary={dailySummary}
          onClose={() => setDailySummary(null)}
          onOpenCalendar={() => {
            window.dispatchEvent(new CustomEvent(TODO_REMINDER_OPEN_EVENT, { detail: { dueDate: dailySummary.dateKey } }));
            setDailySummary(null);
          }}
        />
      )}
      {/* All reminders share one box instead of piling up as separate boxes. */}
      {reminderBalloons.length > 0 && (
        <aside
          className="reminder-balloon-alert pointer-events-auto relative overflow-hidden rounded-2xl border bg-card p-4 pr-11"
          role="status"
        >
          <p className="text-xs font-bold tracking-[0.12em] text-info uppercase">
            {reminderBalloons.length === 1
              ? reminderBalloons[0].title
              : t('reminder.balloonTitle', { count: reminderBalloons.length })}
          </p>
          {reminderBalloons.length === 1 ? (
            <p className="mt-1.5 break-words text-sm leading-5 font-semibold text-heading">{reminderBalloons[0].task}</p>
          ) : (
            <ul className="mt-2 flex max-h-56 list-none flex-col gap-1.5 overflow-y-auto p-0">
              {reminderBalloons.map((balloon) => (
                <li key={balloon.id} className="group/item flex items-start gap-2 rounded-lg px-1 py-0.5 hover:bg-red-400/5">
                  <div className="min-w-0 flex-1">
                    <p className="text-[0.65rem] font-semibold tracking-[0.08em] text-info uppercase">{balloon.title}</p>
                    <p className="break-words text-sm leading-5 font-semibold text-heading">{balloon.task}</p>
                  </div>
                  <button
                    type="button"
                    className="mt-0.5 grid size-5 shrink-0 cursor-pointer place-items-center rounded text-sm leading-none text-red-200 opacity-60 transition-opacity group-hover/item:opacity-100 hover:bg-red-400/10 hover:text-white focus-visible:opacity-100"
                    aria-label={t('common.close')}
                    title={t('common.close')}
                    onClick={() => setReminderBalloons((current) => current.filter((item) => item.id !== balloon.id))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            className="reminder-balloon-close absolute top-2.5 right-2.5 grid size-7 cursor-pointer place-items-center rounded-lg border bg-transparent text-lg leading-none text-red-200 transition-colors hover:bg-red-400/10 hover:text-white"
            aria-label={reminderBalloons.length > 1 ? t('reminder.dismissAll') : t('common.close')}
            title={reminderBalloons.length > 1 ? t('reminder.dismissAll') : t('common.close')}
            onClick={() => setReminderBalloons([])}
          >
            ×
          </button>
        </aside>
      )}
    </div>
  );

  if (taskbarMode) {
    return (
      <TaskbarDock
        active={dockTab}
        onActiveChange={openDockTab}
        onSwitchLayout={() => setLayoutMode('side')}
        monitorCount={monitorCount}
        onNextMonitor={() => setMonitorIndex((current) => (current + 1) % monitorCount)}
        media={mediaControlsEnabled ? mediaController : undefined}
      />
    );
  }

  return (
    <div className={`relative min-h-screen [background:var(--custom-background,linear-gradient(135deg,var(--panel)_0%,var(--surface)_100%))] font-sans text-body antialiased scheme-light dark:scheme-dark ${
      'px-6 pt-16 pb-6'
    }`}>
      <div className="fixed top-2 right-2 z-50 flex h-10 rounded-xl border border-theme-border bg-card shadow-[var(--shadow)]">
        {mediaControlsEnabled && !mediaCardVisible && <FloatingMediaControls controller={mediaController} />}
        {/* The popup is positioned against the whole toolbar (not the logo), so it stays inside narrow windows. */}
        <div className="group flex w-12 shrink-0 select-none items-center justify-center" aria-label="theHUB" tabIndex={0}>
          <img className="size-9 object-contain drop-shadow-[0_0_4px_rgba(45,212,191,0.38)]" src={appIcon} alt="theHUB" draggable={false} />
          <div className="absolute right-0 top-full z-[80] hidden w-[min(460px,calc(100vw-1rem))] pt-2 group-hover:block group-focus-within:block">
            <div className="relative flex h-[min(400px,calc(100vh-4rem))] flex-col overflow-hidden border border-cyan-500/60 bg-[#061117] shadow-[0_0_28px_rgba(0,194,255,0.22)]">
              <div className="absolute inset-1 border border-cyan-950/80" />
              <div className="flex min-h-0 flex-1 items-center justify-center p-3">
                <img
                  className="size-full object-contain drop-shadow-[0_0_16px_rgba(0,194,255,0.6)]"
                  src={appIcon}
                  alt="theHUB"
                  draggable={false}
                />
              </div>
              <div className="relative border-t border-cyan-950/80 px-4 py-5 text-center font-mono text-xs font-semibold tracking-wide text-slate-100">
                Drink Water
              </div>
            </div>
          </div>
        </div>
        <button
          type="button"
          className={`${DOCK_BUTTON} h-10 rounded-none border-l-theme-border`}
          aria-label={t('size.next')}
          title={t('size.next')}
          onClick={() => setSizeMode((current) => SIZE_ORDER[(SIZE_ORDER.indexOf(current) + 1) % SIZE_ORDER.length])}
        >
          {DOCK_ICONS.size}
        </button>
        <button
          type="button"
          className={`${DOCK_BUTTON} h-10 rounded-none`}
          aria-label={t('monitor.next')}
          title={t('monitor.next')}
          onClick={() => setMonitorIndex((current) => (current + 1) % monitorCount)}
        >
          {DOCK_ICONS.monitor}
        </button>
        <button
          type="button"
          className={`${DOCK_BUTTON} h-10 rounded-none`}
          aria-label={t('layout.switch')}
          title={t('layout.switch')}
          onClick={() => setLayoutMode('taskbar')}
        >
          {DOCK_ICONS.layout}
        </button>
        <button
          type="button"
          className="w-10 cursor-pointer border-l border-theme-border bg-transparent text-heading hover:bg-red-600 hover:text-white"
          aria-label={t('window.hideToTray')}
          title={t('window.hideToTray')}
          onClick={() => {
            if (isTauri()) void getCurrentWindow().hide();
          }}
        >
          ×
        </button>
      </div>
{balloons}
      {/* Workspace label and title sit in the top bar, level with the window toolbar on the right. */}
      <div className="absolute top-1.5 left-6 max-w-[calc(100%-17rem)] min-w-0">
        <p
          className="mb-0.5 truncate text-[0.7rem] font-bold tracking-[0.24em] uppercase"
          style={{ color: workspaceLabelColor }}
        >
          {workspaceLabel || 'Personal workspace'}
        </p>
        <h1 className="truncate text-[1.7rem] leading-tight font-bold text-heading">{t('app.dashboard')}</h1>
      </div>
      <header className="mb-6 flex items-center justify-between max-[900px]:items-start">
        {/* A small gap under the top-bar title. */}
        <div className="mt-5 min-w-0 self-start">
          <div className="flex flex-col text-[0.95rem] leading-6 font-medium text-info">
            <UpcomingDateLine localEvents={dateEvents} />
            <TaskCountLine count={todoCount} snapshot={tasksSnapshot} />
            <span>{t(automationCount === 1 ? 'app.automationCount' : 'app.automationsCount', { count: automationCount })}</span>
            <span>{t(dateEvents.length === 1 ? 'app.deadlineCount' : 'app.deadlinesCount', { count: dateEvents.length })}</span>
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="cursor-pointer rounded-full border-0 bg-theme-accent-bg px-3.5 py-2.5 font-semibold text-heading shadow-[0_10px_28px_rgba(14,26,69,0.16)] transition-transform duration-150 hover:-translate-y-px"
              onClick={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
            >
              {theme === 'dark' ? '☀️' : '🌙'}
            </button>
            <button
              type="button"
              className="grid size-[42px] cursor-pointer place-items-center rounded-xl border border-theme-border bg-card text-heading shadow-[var(--shadow)] transition-all duration-150 hover:-translate-y-px hover:border-theme-accent hover:text-theme-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent/40"
              aria-label={t('app.refresh')}
              title={t('app.refresh')}
              onClick={() => window.location.reload()}
            >
              <RefreshIcon />
            </button>
            <AppearanceSettings
              shortcutCount={shortcutCount}
              onShortcutCountChange={changeShortcutCount}
              theme={theme}
              workspaceLabel={workspaceLabel}
              workspaceLabelColor={workspaceLabelColor}
              onWorkspaceLabelChange={setWorkspaceLabel}
              onWorkspaceLabelColorChange={setWorkspaceLabelColor}
              sizeMode={sizeMode}
              onSizeModeChange={setSizeMode}
              monitorCount={monitorCount}
              monitorIndex={monitorIndex}
              onMonitorChange={setMonitorIndex}
              layoutMode={layoutMode}
              onLayoutModeChange={setLayoutMode}
              cardVisibility={cardVisibility}
              onCardVisibilityChange={(card, visible) => {
                setCardVisibility((current) => ({ ...current, [card]: visible }));
              }}
            />
          </div>
          <DateTimeDisplay />
          <SharedAccountStatus />
        </div>
      </header>

      <DndContext sensors={cardSensors} collisionDetection={closestCenter} onDragEnd={handleCardDragEnd}>
        <SortableContext items={visibleCardOrder} strategy={verticalListSortingStrategy}>
          <main className="grid grid-cols-1 items-start gap-5">
            {/* Keep card state and ongoing timers alive while removing hidden cards from layout. */}
            {cardOrder.map((cardId) => (
              <SortableCard
                key={cardId}
                id={cardId}
                visible={cardVisibility[cardId]}
                label={t('cards.move', {
                  card: t(cardTitleKey(cardId)),
                })}
                removeLabel={t('gadget.remove', { card: t(cardTitleKey(cardId)) })}
                onRemove={() => setCardVisibility((current) => ({ ...current, [cardId]: false }))}
              >
                {(dragHandle) => {
                  if (cardId === 'shortcuts') return <PathShortcuts dragHandle={dragHandle} slotCount={shortcutCount} />;
                  if (cardId === 'media') return mediaControlsEnabled ? <MediaControls dragHandle={dragHandle} controller={mediaController} /> : null;
                  if (cardId === 'tasks') {
                    return (
                      <TodoList
                        dragHandle={dragHandle}
                        onCountChange={setTodoCount}
                        onTasksSnapshot={setTasksSnapshot}
                        onAutomationCountChange={setAutomationCount}
                        dateEvents={dateEvents}
                      />
                    );
                  }
                  if (cardId === 'notes') return <QuickNote dragHandle={dragHandle} />;
                  if (cardId === 'screenshot') return <ScreenshotTool dragHandle={dragHandle} />;
                  if (cardId === 'dateTracker') return <DateTracker dragHandle={dragHandle} onEventsChange={setDateEvents} />;
                  if (cardId === 'contacts') return <Contacts dragHandle={dragHandle} />;
                  if (cardId === 'calculator') {
                    return (
                      <Suspense fallback={(
                        <section className="min-h-[430px] self-start rounded-3xl border border-theme-border bg-card p-5 shadow-[var(--shadow)]">
                          <div className="flex items-start justify-between gap-3">
                            <h2 className="text-[1.1rem] font-bold text-heading">{t('calculator.title')}</h2>
                            {dragHandle}
                          </div>
                          <p className="mt-2 text-sm text-info">{t('app.loading')}</p>
                        </section>
                      )}>
                        <Calculator dragHandle={dragHandle} />
                      </Suspense>
                    );
                  }
                  return <TimeTools dragHandle={dragHandle} />;
                }}
              </SortableCard>
            ))}
          </main>
        </SortableContext>
      </DndContext>

      {hiddenCards.length > 0 && (
        <div className="mt-5">
          <button
            type="button"
            className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-theme-border bg-transparent px-4 py-3 text-sm font-semibold text-info transition-colors hover:border-theme-accent hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent/40"
            aria-expanded={gadgetMenuOpen}
            onClick={() => setGadgetMenuOpen((current) => !current)}
          >
            <span aria-hidden="true">＋</span> {t('gadget.add')}
          </button>
          {gadgetMenuOpen && (
            <ul className="mt-2 flex flex-col gap-1 rounded-2xl border border-theme-border bg-card p-2 shadow-[var(--shadow)]">
              {hiddenCards.map((card) => (
                <li key={card}>
                  <button
                    type="button"
                    className="w-full cursor-pointer rounded-xl border-0 bg-transparent px-3 py-2.5 text-left text-sm font-semibold text-heading hover:bg-panel focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-theme-accent/40"
                    onClick={() => {
                      setCardVisibility((current) => ({ ...current, [card]: true }));
                      setGadgetMenuOpen(false);
                    }}
                  >
                    {t(cardTitleKey(card))}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export default App;

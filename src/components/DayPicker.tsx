import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';

interface DayPickerProps {
  readonly value: number;
  readonly month: number;
  readonly year: number;
  readonly todayKey: string;
  readonly locale: string;
  readonly label: string;
  readonly onChange: (day: number) => void;
}

const pad = (value: number) => String(value).padStart(2, '0');

// Day selector for the Date Tracker form. Each day shows its weekday name for the
// chosen month/year, and today's day is framed in white.
export function DayPicker({ value, month, year, todayKey, locale, label, onChange }: DayPickerProps) {
  const [open, setOpen] = useState(false);
  const [highlighted, setHighlighted] = useState(value);
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const days = useMemo(() => {
    const formatter = new Intl.DateTimeFormat(locale, { weekday: 'long' });
    const validYear = Number.isInteger(year) && year >= 1 && year <= 9999;
    return Array.from({ length: 31 }, (_, index) => {
      const day = index + 1;
      const date = validYear ? new Date(year, month - 1, day, 12) : null;
      if (date && validYear) date.setFullYear(year);
      const exists = !!date && date.getMonth() === month - 1 && date.getDate() === day;
      return {
        day,
        weekday: exists && date ? formatter.format(date) : '',
        isToday: exists && `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}` === todayKey,
      };
    });
  }, [locale, month, year, todayKey]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    return () => window.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-day="${highlighted}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, highlighted]);

  const openList = () => {
    setHighlighted(value);
    setOpen(true);
  };

  const choose = (day: number) => {
    onChange(day);
    setOpen(false);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      if (!open) {
        onChange(Math.min(31, Math.max(1, value + step)));
        return;
      }
      setHighlighted((current) => Math.min(31, Math.max(1, current + step)));
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (open) choose(highlighted);
      else openList();
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        className="flex w-full cursor-pointer items-center justify-between gap-1 rounded-lg border border-theme-border bg-panel px-2 py-2 text-left text-sm text-heading outline-none focus:border-theme-accent focus:ring-2 focus:ring-theme-accent/20"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={handleKeyDown}
      >
        <span>{pad(value)}</span>
        <svg viewBox="0 0 12 12" className="size-2.5 shrink-0 text-info" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M2.5 4.5 6 8l3.5-3.5" />
        </svg>
      </button>
      {open && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label={label}
          className="absolute top-full left-0 z-40 mt-1 max-h-60 w-40 overflow-y-auto rounded-lg border border-theme-border bg-card p-1 shadow-[var(--shadow)]"
        >
          {days.map((item) => (
            <li
              key={item.day}
              data-day={item.day}
              role="option"
              aria-selected={item.day === value}
              className={`flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-sm ${
                item.isToday ? 'border-heading' : 'border-transparent'
              } ${
                item.day === value ? 'bg-theme-accent text-white' : item.day === highlighted ? 'bg-theme-accent-bg text-heading' : 'text-heading'
              } ${item.weekday ? '' : 'opacity-40'}`}
              onPointerEnter={() => setHighlighted(item.day)}
              onClick={() => choose(item.day)}
            >
              <span className="tabular-nums">{pad(item.day)}</span>
              {item.weekday && <span className={`truncate text-xs ${item.day === value ? 'text-white/85' : 'text-info'}`}>· {item.weekday}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

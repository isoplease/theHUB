import { useEffect, useRef, useState } from 'react';

interface NumberFieldProps {
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly label: string;
  readonly title?: string;
  readonly onCommit: (value: number) => void;
}

/**
 * Small whole-number field. What is typed is kept as a draft and only applied once it is
 * within the limits (so typing "25" does not jump to the minimum at "2"); Enter or leaving
 * the field applies the closest allowed number.
 */
export function NumberField({ value, min, max, label, title, onCommit }: NumberFieldProps) {
  const [draft, setDraft] = useState(String(value));
  const focusedRef = useRef(false);
  // Follow changes made elsewhere (the - / + buttons), but never while the user is typing.
  useEffect(() => {
    if (!focusedRef.current) setDraft(String(value));
  }, [value]);

  const commitDraft = () => {
    if (draft === '') {
      setDraft(String(value));
      return;
    }
    const next = Math.min(max, Math.max(min, Number(draft)));
    setDraft(String(next));
    if (next !== value) onCommit(next);
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      value={draft}
      aria-label={label}
      title={title ?? `${min}–${max}`}
      className="h-6 w-12 rounded border border-theme-border bg-panel px-1 text-center text-xs text-heading outline-none focus:border-theme-accent"
      onChange={(event) => {
        const next = event.target.value.replace(/[^0-9]/g, '').slice(0, String(max).length);
        setDraft(next);
        const parsed = Number(next);
        if (next !== '' && parsed >= min && parsed <= max) onCommit(parsed);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          commitDraft();
          event.currentTarget.blur();
        }
      }}
      onFocus={() => {
        focusedRef.current = true;
      }}
      // Every click selects the whole number, so typing always replaces it.
      onClick={(event) => event.currentTarget.select()}
      onBlur={() => {
        focusedRef.current = false;
        commitDraft();
      }}
    />
  );
}

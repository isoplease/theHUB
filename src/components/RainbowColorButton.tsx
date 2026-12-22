import type { MouseEvent } from 'react';

interface RainbowColorButtonProps {
  readonly value: string;
  readonly label: string;
  /** Called while the colour changes in the picker. */
  readonly onPick: (color: string) => void;
  readonly onMouseDown?: (event: MouseEvent<HTMLLabelElement>) => void;
  /** Size of the round swatch in pixels (matches the preset colour dots next to it). */
  readonly size?: number;
  readonly className?: string;
}

// A rainbow disc that opens the system colour picker, so "any colour" is easy to spot
// next to the preset colours. A small dot in the middle shows the current colour.
export function RainbowColorButton({ value, label, onPick, onMouseDown, size = 20, className = '' }: RainbowColorButtonProps) {
  return (
    <label
      className={`board-rainbow relative inline-grid shrink-0 cursor-pointer place-items-center rounded-full border border-black/20 ${className}`}
      style={{ width: size, height: size }}
      title={label}
      onMouseDown={onMouseDown}
    >
      <span
        className="rounded-full border border-white/80 shadow-[0_0_0_1px_rgba(0,0,0,0.25)]"
        style={{ width: Math.round(size * 0.4), height: Math.round(size * 0.4), backgroundColor: value }}
        aria-hidden="true"
      />
      <input
        type="color"
        value={value}
        aria-label={label}
        className="absolute inset-0 size-full cursor-pointer opacity-0"
        onInput={(event) => onPick(event.currentTarget.value)}
      />
    </label>
  );
}

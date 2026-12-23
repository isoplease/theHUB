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
// next to the preset colours.
export function RainbowColorButton({ value, label, onPick, onMouseDown, size = 20, className = '' }: RainbowColorButtonProps) {
  return (
    <label
      className={`board-rainbow relative inline-block shrink-0 cursor-pointer rounded-full border border-black/20 ${className}`}
      style={{ width: size, height: size }}
      title={label}
      onMouseDown={onMouseDown}
    >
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

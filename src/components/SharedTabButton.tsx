import { useLanguage } from '../i18n';

interface SharedTabButtonProps {
  readonly active: boolean;
  readonly openLabel: string;
  readonly leaveLabel: string;
  readonly onToggle: () => void;
}

// The "Ortak" / "Shared" tab used by cards that have a shared (synced) area.
export function SharedTabButton({ active, openLabel, leaveLabel, onToggle }: SharedTabButtonProps) {
  const { t } = useLanguage();
  return (
    <button
      type="button"
      className={`inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 text-[0.68rem] font-semibold leading-none transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-theme-accent ${active
        ? 'border-amber-400/70 bg-amber-400/15 text-amber-300'
        : 'border-amber-400/40 bg-panel text-amber-400 hover:border-amber-400 hover:text-amber-300'}`}
      aria-pressed={active}
      aria-label={active ? leaveLabel : openLabel}
      title={active ? leaveLabel : openLabel}
      onClick={onToggle}
    >
      <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
        <path d="M4.75 12.25h6.5a2.75 2.75 0 0 0 .4-5.47 3.75 3.75 0 0 0-7.27-.53A3 3 0 0 0 4.75 12.25Z" fill="none" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.3" />
      </svg>
      {t('shared.tab')}
    </button>
  );
}

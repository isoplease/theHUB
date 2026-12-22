import { useEffect } from 'react';
import { useLanguage } from '../i18n';
import { PinBoard } from './PinBoard';

// The large board window (opened with the expand button). It shows the same local board as the card.
export function BoardView() {
  const { t } = useLanguage();

  useEffect(() => {
    const storedTheme = window.localStorage.getItem('theme');
    document.documentElement.dataset.theme = storedTheme === 'light' ? 'light' : 'dark';
    document.title = `theHUB · ${t('board.title')}`;
  }, [t]);

  return (
    <div className="h-screen w-screen font-sans text-body antialiased">
      <PinBoard variant="window" />
    </div>
  );
}

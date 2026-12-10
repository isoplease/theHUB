import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { useLanguage } from '../i18n';
import {
  firebaseSharedNotesConfigured,
  listenForSharedNotesAuth,
  signInToSharedNotes,
  signOutOfSharedNotes,
} from '../services/firebaseSharedNotes';
import { maskEmail } from '../services/sharedLinks';

function firebaseErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') return error.code;
  return typeof error === 'string' ? error : '';
}

function CloudIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5 shrink-0" aria-hidden="true">
      <path d="M4.75 12.25h6.5a2.75 2.75 0 0 0 .4-5.47 3.75 3.75 0 0 0-7.27-.53A3 3 0 0 0 4.75 12.25Z" fill="none" stroke="currentColor" strokeLinejoin="round" strokeWidth="1.3" />
    </svg>
  );
}

// One place to connect the Google account; every shared card area follows this session.
export function SharedAccountStatus() {
  const { t } = useLanguage();
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(firebaseSharedNotesConfigured);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const unsubscribe = listenForSharedNotesAuth((nextUser) => {
      setUser(nextUser);
      setChecking(false);
    });
    if (!unsubscribe) setChecking(false);
    return unsubscribe;
  }, []);

  if (!firebaseSharedNotesConfigured) return null;

  const connect = async () => {
    setBusy(true);
    setError('');
    try {
      await signInToSharedNotes();
    } catch (signInError) {
      const diagnostic = firebaseErrorCode(signInError).replace(/[^a-zA-Z0-9_:/ -]/g, '').slice(0, 100);
      const message = t('note.sharedSignInError');
      setError(diagnostic ? `${message} (${diagnostic})` : message);
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    setError('');
    try {
      if (!(await signOutOfSharedNotes())) setError(t('account.signOutBlocked'));
    } catch {
      setError(t('account.signOutError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex max-w-[260px] flex-col items-end gap-1 text-right">
      {checking ? (
        <span className="flex items-center gap-1.5 text-xs text-info"><CloudIcon />{t('account.checking')}</span>
      ) : user ? (
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-info">
          <span className="size-1.5 shrink-0 rounded-full bg-emerald-400" aria-hidden="true" />
          <CloudIcon />
          <span className="group/email min-w-0 truncate" title={user.email ?? undefined}>
            <span className="group-hover/email:hidden">{t('account.syncingWith', { email: maskEmail(user.email ?? '') })}</span>
            <span className="hidden group-hover/email:inline">{t('account.syncingWith', { email: user.email ?? '' })}</span>
          </span>
          <button
            type="button"
            className="shrink-0 cursor-pointer rounded px-1 font-semibold text-info underline-offset-2 transition-colors hover:text-heading hover:underline disabled:cursor-wait disabled:opacity-60"
            title={t('account.signOutTitle')}
            disabled={busy}
            onClick={() => void disconnect()}
          >
            {busy ? '…' : t('account.signOut')}
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-400/45 bg-panel px-2.5 py-1 text-xs font-semibold text-amber-300 transition-colors hover:border-amber-400 hover:text-amber-200 disabled:cursor-wait disabled:opacity-60"
          title={t('account.connectTitle')}
          disabled={busy}
          onClick={() => void connect()}
        >
          <CloudIcon />
          {busy ? '…' : t('account.connect')}
        </button>
      )}
      {error && <span className="text-xs text-red-300" role="alert">{error}</span>}
    </div>
  );
}

import { invoke } from '@tauri-apps/api/core';
import type { User } from 'firebase/auth';
import { useEffect, useState, type FormEvent } from 'react';
import { useLanguage } from '../i18n';
import { sharedSyncErrorKey } from '../services/firebaseSharedCards';
import { subscribeToSharedLinks, updateSharedLinks } from '../services/firebaseSharedLinks';
import {
  addLinkGroup,
  addLinkToGroup,
  MAX_LINK_GROUP_NAME_LENGTH,
  MAX_LINK_TITLE_LENGTH,
  MAX_LINK_URL_LENGTH,
  removeLinkFromGroup,
  removeLinkGroup,
  renameLinkGroup,
  SharedLinksLimitError,
  type SharedLinkGroup,
} from '../services/sharedLinks';
import { normalizeShortcutUrl } from '../services/shortcuts';

interface SharedLinksBoardProps {
  readonly user: User;
  readonly onClose: () => void;
}

const inputClass = 'w-full min-w-0 rounded-lg border border-theme-border bg-panel px-2 py-1.5 text-xs text-heading outline-none placeholder:text-info focus:border-theme-accent';
const smallButtonClass = 'cursor-pointer rounded-lg border border-theme-border px-2 py-1 text-xs text-heading transition-colors hover:bg-theme-accent-bg disabled:cursor-wait disabled:opacity-60';

export default function SharedLinksBoard({ user, onClose }: SharedLinksBoardProps) {
  const { t } = useLanguage();
  const [groups, setGroups] = useState<SharedLinkGroup[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [addingLinkTo, setAddingLinkTo] = useState<string | null>(null);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState<string | null>(null);

  useEffect(() => {
    setGroups(null);
    return subscribeToSharedLinks(
      user,
      (next) => {
        setGroups(next);
        setError('');
      },
      (subscribeError) => setError(t(sharedSyncErrorKey(subscribeError))),
    );
  }, [user, t]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (addingLinkTo || renamingGroup || confirmDeleteGroup) {
        setAddingLinkTo(null);
        setRenamingGroup(null);
        setConfirmDeleteGroup(null);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [addingLinkTo, renamingGroup, confirmDeleteGroup, onClose]);

  const runChange = async (change: (current: SharedLinkGroup[]) => SharedLinkGroup[]): Promise<boolean> => {
    setBusy(true);
    setError('');
    try {
      await updateSharedLinks(user, change);
      return true;
    } catch (changeError) {
      setError(changeError instanceof SharedLinksLimitError ? t('links.full') : t(sharedSyncErrorKey(changeError)));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleAddGroup = async (event: FormEvent) => {
    event.preventDefault();
    if (!newGroupName.trim()) return;
    const name = newGroupName;
    if (await runChange((current) => addLinkGroup(current, crypto.randomUUID(), name))) setNewGroupName('');
  };

  const handleAddLink = async (event: FormEvent, groupId: string) => {
    event.preventDefault();
    if (!normalizeShortcutUrl(linkUrl)) {
      setError(t('links.invalidUrl'));
      return;
    }
    const url = linkUrl;
    const title = linkTitle;
    if (await runChange((current) => addLinkToGroup(current, groupId, crypto.randomUUID(), url, title))) {
      setLinkUrl('');
      setLinkTitle('');
      setAddingLinkTo(null);
    }
  };

  const handleRename = async (event: FormEvent, groupId: string) => {
    event.preventDefault();
    const name = renameValue;
    if (!name.trim()) {
      setRenamingGroup(null);
      return;
    }
    if (await runChange((current) => renameLinkGroup(current, groupId, name))) setRenamingGroup(null);
  };

  const openLink = async (url: string, title: string) => {
    try {
      await invoke('open_shortcut_url', { url });
    } catch {
      setError(t('links.openError', { name: title }));
    }
  };

  return (
    <div
      className="absolute inset-0 z-20 flex flex-col gap-2 overflow-hidden rounded-xl border border-theme-accent/50 bg-card p-2.5"
      role="dialog"
      aria-label={t('links.title')}
    >
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-xs font-semibold text-heading">{t('links.title')}</span>
        <form className="flex min-w-0 flex-1 items-center gap-1.5" onSubmit={(event) => void handleAddGroup(event)}>
          <input
            type="text"
            value={newGroupName}
            maxLength={MAX_LINK_GROUP_NAME_LENGTH}
            placeholder={t('links.newGroup')}
            aria-label={t('links.newGroup')}
            className={inputClass}
            onChange={(event) => setNewGroupName(event.target.value)}
          />
          <button type="submit" className={smallButtonClass} disabled={busy || groups === null}>
            {t('links.addGroup')}
          </button>
        </form>
        <button
          type="button"
          className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-lg text-info hover:bg-theme-accent-bg hover:text-heading"
          aria-label={t('links.close')}
          title={t('links.close')}
          onClick={onClose}
        >
          ×
        </button>
      </div>

      {error && <p className="text-xs text-red-300" role="alert">{error}</p>}

      <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto overflow-y-hidden pb-1">
        {groups === null ? (
          <p className="text-xs text-info">{t('links.loading')}</p>
        ) : groups.length === 0 ? (
          <p className="text-xs text-info">{t('links.empty')}</p>
        ) : groups.map((group) => (
          <section
            key={group.id}
            className="flex w-44 shrink-0 flex-col gap-1.5 overflow-hidden rounded-lg border border-theme-border bg-panel p-2"
            aria-label={group.name}
          >
            <div className="group/header flex items-center gap-1">
              {renamingGroup === group.id ? (
                <form className="min-w-0 flex-1" onSubmit={(event) => void handleRename(event, group.id)}>
                  <input
                    type="text"
                    autoFocus
                    value={renameValue}
                    maxLength={MAX_LINK_GROUP_NAME_LENGTH}
                    aria-label={t('links.renameGroup')}
                    className={inputClass}
                    onChange={(event) => setRenameValue(event.target.value)}
                    onBlur={() => setRenamingGroup(null)}
                  />
                </form>
              ) : (
                <button
                  type="button"
                  className="min-w-0 flex-1 cursor-text truncate text-left text-xs font-bold uppercase tracking-wide text-theme-accent"
                  title={t('links.renameHint')}
                  onDoubleClick={() => {
                    setRenameValue(group.name);
                    setRenamingGroup(group.id);
                  }}
                >
                  {group.name}
                </button>
              )}
              <span className="shrink-0 text-[10px] text-info">{group.links.length}</span>
              <button
                type="button"
                className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-xs text-red-300 opacity-0 hover:bg-red-500/15 group-hover/header:opacity-100 focus-visible:opacity-100"
                aria-label={t('links.deleteGroup', { name: group.name })}
                title={t('links.deleteGroup', { name: group.name })}
                onClick={() => {
                  if (group.links.length === 0) void runChange((current) => removeLinkGroup(current, group.id));
                  else setConfirmDeleteGroup(group.id);
                }}
              >
                ×
              </button>
            </div>

            {confirmDeleteGroup === group.id && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-red-400/40 bg-red-500/10 p-1.5" role="alert">
                <span className="text-[11px] text-heading">{t('links.confirmDeleteGroup', { count: group.links.length })}</span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    className="cursor-pointer rounded-lg bg-red-500/80 px-2 py-1 text-xs font-semibold text-white disabled:opacity-60"
                    disabled={busy}
                    onClick={() => {
                      setConfirmDeleteGroup(null);
                      void runChange((current) => removeLinkGroup(current, group.id));
                    }}
                  >
                    {t('links.delete')}
                  </button>
                  <button type="button" className={smallButtonClass} onClick={() => setConfirmDeleteGroup(null)}>
                    {t('links.cancel')}
                  </button>
                </div>
              </div>
            )}

            <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
              {group.links.map((link) => (
                <li key={link.id} className="group/link relative">
                  <button
                    type="button"
                    className="w-full cursor-pointer truncate rounded-md px-1.5 py-1 pr-5 text-left text-xs text-heading transition-colors hover:bg-theme-accent-bg hover:text-theme-accent"
                    title={link.url}
                    onClick={() => void openLink(link.url, link.title)}
                  >
                    {link.title}
                  </button>
                  <button
                    type="button"
                    className="absolute top-1/2 right-0.5 grid size-4 -translate-y-1/2 cursor-pointer place-items-center rounded text-[11px] text-red-300 opacity-0 hover:bg-red-500/15 group-hover/link:opacity-100 focus-visible:opacity-100"
                    aria-label={t('links.deleteLink', { name: link.title })}
                    title={t('links.deleteLink', { name: link.title })}
                    disabled={busy}
                    onClick={() => void runChange((current) => removeLinkFromGroup(current, group.id, link.id))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>

            {addingLinkTo === group.id ? (
              <form className="flex flex-col gap-1" onSubmit={(event) => void handleAddLink(event, group.id)}>
                <input
                  type="text"
                  inputMode="url"
                  autoFocus
                  value={linkUrl}
                  maxLength={MAX_LINK_URL_LENGTH}
                  placeholder={t('links.urlPlaceholder')}
                  aria-label={t('links.urlPlaceholder')}
                  className={inputClass}
                  onChange={(event) => setLinkUrl(event.target.value)}
                />
                <input
                  type="text"
                  value={linkTitle}
                  maxLength={MAX_LINK_TITLE_LENGTH}
                  placeholder={t('links.titlePlaceholder')}
                  aria-label={t('links.titlePlaceholder')}
                  className={inputClass}
                  onChange={(event) => setLinkTitle(event.target.value)}
                />
                <div className="flex gap-1">
                  <button type="submit" className={smallButtonClass} disabled={busy}>{t('links.save')}</button>
                  <button type="button" className={smallButtonClass} onClick={() => setAddingLinkTo(null)}>{t('links.cancel')}</button>
                </div>
              </form>
            ) : (
              <button
                type="button"
                className="cursor-pointer rounded-md border border-dashed border-theme-border px-2 py-1 text-xs text-info transition-colors hover:border-theme-accent hover:text-heading"
                onClick={() => {
                  setLinkUrl('');
                  setLinkTitle('');
                  setError('');
                  setAddingLinkTo(group.id);
                }}
              >
                {t('links.addLink')}
              </button>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

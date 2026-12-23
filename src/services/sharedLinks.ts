import { normalizeShortcutUrl } from './shortcuts.ts';

// Shared link board for Quick Note V: links grouped into named columns
// (for example "Security"). Stored as one Firestore document, so the
// limits below keep it far under the 1 MiB document cap.
export const MAX_LINK_GROUPS = 30;
export const MAX_LINKS_PER_GROUP = 100;
export const MAX_TOTAL_LINKS = 500;
export const MAX_LINK_GROUP_NAME_LENGTH = 40;
export const MAX_LINK_TITLE_LENGTH = 80;
export const MAX_LINK_URL_LENGTH = 2_048;

export interface SharedLink {
  readonly id: string;
  readonly title: string;
  readonly url: string;
}

export interface SharedLinkGroup {
  readonly id: string;
  readonly name: string;
  readonly links: readonly SharedLink[];
}

export class SharedLinksLimitError extends Error {
  constructor() {
    super('The shared link board is full');
    this.name = 'SharedLinksLimitError';
  }
}

const ID_PATTERN = /^[A-Za-z0-9-]{1,64}$/;

function readString(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= maxLength ? trimmed : null;
}

function sanitizeLink(value: unknown): SharedLink | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  if (typeof item.id !== 'string' || !ID_PATTERN.test(item.id)) return null;
  const url = typeof item.url === 'string' && item.url.length <= MAX_LINK_URL_LENGTH
    ? normalizeShortcutUrl(item.url)
    : null;
  if (!url) return null;
  const title = readString(item.title, MAX_LINK_TITLE_LENGTH) ?? url.name;
  return { id: item.id, title, url: url.url };
}

// Validates everything read from Firestore; anything malformed is dropped.
export function sanitizeLinkGroups(value: unknown): SharedLinkGroup[] {
  if (!Array.isArray(value)) return [];
  const groups: SharedLinkGroup[] = [];
  const seenGroups = new Set<string>();
  const seenLinks = new Set<string>();
  let total = 0;
  for (const raw of value) {
    if (groups.length >= MAX_LINK_GROUPS) break;
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    if (typeof item.id !== 'string' || !ID_PATTERN.test(item.id) || seenGroups.has(item.id)) continue;
    const name = readString(item.name, MAX_LINK_GROUP_NAME_LENGTH);
    if (!name) continue;
    const links: SharedLink[] = [];
    if (Array.isArray(item.links)) {
      for (const rawLink of item.links) {
        if (links.length >= MAX_LINKS_PER_GROUP || total >= MAX_TOTAL_LINKS) break;
        const link = sanitizeLink(rawLink);
        if (!link || seenLinks.has(link.id)) continue;
        seenLinks.add(link.id);
        links.push(link);
        total += 1;
      }
    }
    seenGroups.add(item.id);
    groups.push({ id: item.id, name, links });
  }
  return groups;
}

export function countLinks(groups: readonly SharedLinkGroup[]): number {
  return groups.reduce((sum, group) => sum + group.links.length, 0);
}

export function normalizeGroupName(value: string): string | null {
  const name = value.replace(/\s+/g, ' ').trim();
  return name && name.length <= MAX_LINK_GROUP_NAME_LENGTH ? name : null;
}

export function addLinkGroup(groups: readonly SharedLinkGroup[], id: string, name: string): SharedLinkGroup[] {
  const normalized = normalizeGroupName(name);
  if (!normalized) throw new Error('Invalid group name');
  if (groups.length >= MAX_LINK_GROUPS) throw new SharedLinksLimitError();
  return [...groups, { id, name: normalized, links: [] }];
}

export function renameLinkGroup(groups: readonly SharedLinkGroup[], groupId: string, name: string): SharedLinkGroup[] {
  const normalized = normalizeGroupName(name);
  if (!normalized) throw new Error('Invalid group name');
  return groups.map((group) => (group.id === groupId ? { ...group, name: normalized } : group));
}

/** Moves a group one place up (-1) or down (+1); the ends stay where they are. */
export function moveLinkGroup(groups: readonly SharedLinkGroup[], groupId: string, direction: -1 | 1): SharedLinkGroup[] {
  const index = groups.findIndex((group) => group.id === groupId);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= groups.length) return [...groups];
  const next = [...groups];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function removeLinkGroup(groups: readonly SharedLinkGroup[], groupId: string): SharedLinkGroup[] {
  return groups.filter((group) => group.id !== groupId);
}

export function addLinkToGroup(
  groups: readonly SharedLinkGroup[],
  groupId: string,
  id: string,
  rawUrl: string,
  rawTitle: string,
): SharedLinkGroup[] {
  const url = normalizeShortcutUrl(rawUrl);
  if (!url) throw new Error('Invalid link');
  const title = rawTitle.replace(/\s+/g, ' ').trim().slice(0, MAX_LINK_TITLE_LENGTH) || url.name;
  const target = groups.find((group) => group.id === groupId);
  if (!target) throw new Error('Group not found');
  if (target.links.length >= MAX_LINKS_PER_GROUP || countLinks(groups) >= MAX_TOTAL_LINKS) {
    throw new SharedLinksLimitError();
  }
  return groups.map((group) => (
    group.id === groupId ? { ...group, links: [...group.links, { id, title, url: url.url }] } : group
  ));
}

export function removeLinkFromGroup(groups: readonly SharedLinkGroup[], groupId: string, linkId: string): SharedLinkGroup[] {
  return groups.map((group) => (
    group.id === groupId ? { ...group, links: group.links.filter((link) => link.id !== linkId) } : group
  ));
}

// Shortens an e-mail address for display, e.g. "someone@gmail.com" -> "so...@gmail.com".
export function maskEmail(email: string, visibleChars = 2): string {
  const at = email.lastIndexOf('@');
  if (at <= 0) return email.length > visibleChars ? `${email.slice(0, visibleChars)}...` : email;
  const local = email.slice(0, at);
  return local.length > visibleChars ? `${local.slice(0, visibleChars)}...${email.slice(at)}` : email;
}

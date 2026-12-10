import type { User } from 'firebase/auth';
import type { Unsubscribe } from 'firebase/firestore';
import { subscribeToSharedCard, updateSharedCard } from './firebaseSharedCards';
import { sanitizeLinkGroups, type SharedLinkGroup } from './sharedLinks';

export function subscribeToSharedLinks(
  user: User,
  onValue: (groups: SharedLinkGroup[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return subscribeToSharedCard(user, 'links', (payload) => onValue(sanitizeLinkGroups(payload.groups)), onError);
}

// Runs the change against the latest server copy inside a transaction.
export async function updateSharedLinks(
  user: User,
  change: (groups: SharedLinkGroup[]) => SharedLinkGroup[],
): Promise<void> {
  await updateSharedCard(user, 'links', (payload) => ({
    ...payload,
    groups: change(sanitizeLinkGroups(payload.groups)).map((group) => ({
      id: group.id,
      name: group.name,
      links: group.links.map((link) => ({ id: link.id, title: link.title, url: link.url })),
    })),
  }));
}

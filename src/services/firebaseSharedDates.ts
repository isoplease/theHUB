import type { User } from 'firebase/auth';
import type { Unsubscribe } from 'firebase/firestore';
import type { DateEventFormat, DateEventItem } from '../types/app';
import { isValidDateKey, MAX_SHARED_DATE_EVENTS, sanitizeDateEvents } from './dateTracker';
import { subscribeToSharedCard, updateSharedCard } from './firebaseSharedCards';
import { MAX_DATE_EVENT_TITLE_LENGTH } from './storage';

export class SharedDateEventsFullError extends Error {
  constructor() {
    super('The shared date list is full');
    this.name = 'SharedDateEventsFullError';
  }
}

export function subscribeToSharedDateEvents(
  user: User,
  onValue: (events: DateEventItem[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return subscribeToSharedCard(
    user,
    'dateTracker',
    (payload) => onValue(sanitizeDateEvents(payload.events, MAX_DATE_EVENT_TITLE_LENGTH)),
    onError,
  );
}

async function updateSharedDateEvents(
  user: User,
  change: (events: DateEventItem[]) => DateEventItem[],
): Promise<void> {
  await updateSharedCard(user, 'dateTracker', (payload) => ({
    ...payload,
    events: change(sanitizeDateEvents(payload.events, MAX_DATE_EVENT_TITLE_LENGTH)),
  }));
}

export async function addSharedDateEvent(
  user: User,
  title: string,
  date: string,
  format: DateEventFormat,
  indefinite: boolean,
): Promise<void> {
  const normalizedTitle = title.trim();
  if (!normalizedTitle || normalizedTitle.length > MAX_DATE_EVENT_TITLE_LENGTH) {
    throw new Error('Invalid date event title');
  }
  if (!isValidDateKey(date) || (format !== 'dmy' && format !== 'mdy')) {
    throw new Error('Invalid date event');
  }
  const event: DateEventItem = {
    id: crypto.randomUUID(),
    title: normalizedTitle,
    date,
    format,
    indefinite,
    createdAt: new Date().toISOString(),
  };
  await updateSharedDateEvents(user, (events) => {
    if (events.length >= MAX_SHARED_DATE_EVENTS) throw new SharedDateEventsFullError();
    return [...events, event];
  });
}

export async function deleteSharedDateEvent(user: User, id: string): Promise<void> {
  await updateSharedDateEvents(user, (events) => events.filter((item) => item.id !== id));
}

export async function updateSharedDateEvent(
  user: User,
  id: string,
  title: string,
  date: string,
  format: DateEventFormat,
  indefinite: boolean,
): Promise<void> {
  const normalizedTitle = title.trim();
  if (!normalizedTitle || normalizedTitle.length > MAX_DATE_EVENT_TITLE_LENGTH) {
    throw new Error('Invalid date event title');
  }
  if (!isValidDateKey(date) || (format !== 'dmy' && format !== 'mdy')) {
    throw new Error('Invalid date event');
  }
  await updateSharedDateEvents(user, (events) => {
    if (!events.some((item) => item.id === id)) throw new Error('Date event not found');
    return events.map((item) => (
      item.id === id ? { ...item, title: normalizedTitle, date, format, indefinite } : item
    ));
  });
}

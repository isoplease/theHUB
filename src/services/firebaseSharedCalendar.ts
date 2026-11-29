import type { User } from 'firebase/auth';
import type { Unsubscribe } from 'firebase/firestore';
import {
  type CalendarAutomation,
  type CalendarDayMeta,
  MAX_SHARED_AUTOMATIONS,
  MAX_SHARED_DAY_META,
  sanitizeCalendarAutomations,
  sanitizeCalendarDayMeta,
} from './calendar';
import { subscribeToSharedCard, updateSharedCard } from './firebaseSharedCards';

export interface SharedCalendarData {
  automations: CalendarAutomation[];
  dayMeta: Record<string, CalendarDayMeta>;
}

export class SharedCalendarFullError extends Error {
  constructor() {
    super('The shared calendar is full');
    this.name = 'SharedCalendarFullError';
  }
}

export function subscribeToSharedCalendar(
  user: User,
  onValue: (data: SharedCalendarData) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return subscribeToSharedCard(
    user,
    'calendar',
    (payload) => onValue({
      automations: sanitizeCalendarAutomations(payload.automations),
      dayMeta: sanitizeCalendarDayMeta(payload.dayMeta),
    }),
    onError,
  );
}

export async function updateSharedCalendar(
  user: User,
  change: (data: SharedCalendarData) => SharedCalendarData,
): Promise<void> {
  await updateSharedCard(user, 'calendar', (payload) => {
    const next = change({
      automations: sanitizeCalendarAutomations(payload.automations),
      dayMeta: sanitizeCalendarDayMeta(payload.dayMeta),
    });
    if (next.automations.length > MAX_SHARED_AUTOMATIONS
      || Object.keys(next.dayMeta).length > MAX_SHARED_DAY_META) {
      throw new SharedCalendarFullError();
    }
    // Sanitizing again also drops undefined fields, which Firestore rejects.
    return {
      ...payload,
      automations: sanitizeCalendarAutomations(next.automations),
      dayMeta: sanitizeCalendarDayMeta(next.dayMeta),
    };
  });
}

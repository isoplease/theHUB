const MINUTE_MS = 60_000;

export type UpcomingMinuteReminder = 30 | 10 | 5;

export function getUpcomingMinuteReminder(
  nowTimestamp: number,
  dueTimestamp: number,
): UpcomingMinuteReminder | null {
  const remaining = dueTimestamp - nowTimestamp;
  if (!Number.isFinite(remaining) || remaining <= 0 || remaining > 30 * MINUTE_MS) return null;
  if (remaining <= 5 * MINUTE_MS) return 5;
  if (remaining <= 10 * MINUTE_MS) return 10;
  return 30;
}

/** Days before a due date on which a reminder is shown. */
export const REMINDER_DAY_MILESTONES = [7, 4, 2, 1] as const;
export type ReminderDayMilestone = typeof REMINDER_DAY_MILESTONES[number];

/**
 * The reminder window a day count falls into: 7 for 7–5 days left, 4 for 4–3,
 * 2 and 1 for themselves; null outside 1–7. A window is reminded once, so if the
 * PC was off on the 4-day mark, opening it 3 days before still gives one
 * "3 days left" reminder, and missed earlier windows are never shown in a pile.
 */
export function getReminderDayWindow(daysUntil: number): ReminderDayMilestone | null {
  if (!Number.isInteger(daysUntil) || daysUntil < 1) return null;
  let match: ReminderDayMilestone | null = null;
  for (const milestone of REMINDER_DAY_MILESTONES) {
    if (milestone >= daysUntil) match = milestone;
  }
  return match;
}

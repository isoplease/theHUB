// Public and religious holidays for Turkey, shown in the Calendar (personal and shared).
// Fixed-date holidays come from Law No. 2429. Ramazan and Kurban Bayramı follow the
// Islamic calendar: years published by Diyanet are listed below; other years are
// computed with the Umm al-Qura calendar, which matched Diyanet for 2024–2027.

export type HolidayKind = 'national' | 'religious';

export interface Holiday {
  readonly date: string;
  readonly kind: HolidayKind;
  /** Half-day public holiday (arife / eve). */
  readonly halfDay: boolean;
  readonly name: { readonly tr: string; readonly en: string };
}

const FIXED_HOLIDAYS: ReadonlyArray<{ md: string; halfDay?: boolean; tr: string; en: string }> = [
  { md: '01-01', tr: 'Yılbaşı', en: "New Year's Day" },
  { md: '04-23', tr: 'Ulusal Egemenlik ve Çocuk Bayramı', en: 'National Sovereignty and Children\'s Day' },
  { md: '05-01', tr: 'Emek ve Dayanışma Günü', en: 'Labour and Solidarity Day' },
  { md: '05-19', tr: "Atatürk'ü Anma, Gençlik ve Spor Bayramı", en: 'Commemoration of Atatürk, Youth and Sports Day' },
  { md: '07-15', tr: 'Demokrasi ve Millî Birlik Günü', en: 'Democracy and National Unity Day' },
  { md: '08-30', tr: 'Zafer Bayramı', en: 'Victory Day' },
  { md: '10-28', halfDay: true, tr: 'Cumhuriyet Bayramı Arifesi', en: 'Republic Day Eve' },
  { md: '10-29', tr: 'Cumhuriyet Bayramı', en: 'Republic Day' },
];

// First day of each bayram as published by Diyanet İşleri Başkanlığı.
const DIYANET_BAYRAM_STARTS: Readonly<Record<number, { ramazan: string; kurban: string }>> = {
  2024: { ramazan: '2024-04-10', kurban: '2024-06-16' },
  2025: { ramazan: '2025-03-30', kurban: '2025-06-06' },
  2026: { ramazan: '2026-03-20', kurban: '2026-05-27' },
  2027: { ramazan: '2027-03-09', kurban: '2027-05-16' },
};

const pad = (value: number) => String(value).padStart(2, '0');

function dateKeyFromUtc(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

function addDays(key: string, days: number): string {
  const [year, month, day] = key.split('-').map(Number);
  return dateKeyFromUtc(new Date(Date.UTC(year, month - 1, day + days, 12)));
}

// Finds 1 Shawwal (Ramazan Bayramı) and 10 Dhu al-Hijjah (Kurban Bayramı) in a Gregorian year.
function umalquraBayramStarts(year: number): { ramazan: string | null; kurban: string | null } {
  const result: { ramazan: string | null; kurban: string | null } = { ramazan: null, kurban: null };
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  } catch {
    return result;
  }
  for (let date = new Date(Date.UTC(year, 0, 1, 12)); date.getUTCFullYear() === year; date.setUTCDate(date.getUTCDate() + 1)) {
    const parts = formatter.formatToParts(date);
    const month = parts.find((part) => part.type === 'month')?.value;
    const day = parts.find((part) => part.type === 'day')?.value;
    if (month === '10' && day === '1') result.ramazan ??= dateKeyFromUtc(date);
    if (month === '12' && day === '10') result.kurban ??= dateKeyFromUtc(date);
  }
  return result;
}

const rawCache = new Map<number, Holiday[]>();

// Holidays generated from one Gregorian year's rules (an eve may fall in the previous year).
function rawTurkishHolidays(year: number): Holiday[] {
  const cached = rawCache.get(year);
  if (cached) return cached;

  const holidays: Holiday[] = FIXED_HOLIDAYS.map((item) => ({
    date: `${year}-${item.md}`,
    kind: 'national',
    halfDay: !!item.halfDay,
    name: { tr: item.tr, en: item.en },
  }));

  const starts = DIYANET_BAYRAM_STARTS[year] ?? umalquraBayramStarts(year);
  const addBayram = (start: string | null, days: number, tr: string, en: string) => {
    if (!start) return;
    holidays.push({ date: addDays(start, -1), kind: 'religious', halfDay: true, name: { tr: `${tr} Arifesi`, en: `${en} Eve` } });
    for (let index = 0; index < days; index += 1) {
      holidays.push({
        date: addDays(start, index),
        kind: 'religious',
        halfDay: false,
        name: { tr: `${tr} ${index + 1}. Gün`, en: `${en} Day ${index + 1}` },
      });
    }
  };
  addBayram(starts.ramazan, 3, 'Ramazan Bayramı', 'Eid al-Fitr');
  addBayram(starts.kurban, 4, 'Kurban Bayramı', 'Eid al-Adha');

  rawCache.set(year, holidays);
  return holidays;
}

/** All holidays whose date is in the given year, sorted by date. */
export function turkishHolidays(year: number): Holiday[] {
  if (!Number.isInteger(year) || year < 1950 || year > 2200) return [];
  const prefix = `${year}-`;
  return [...rawTurkishHolidays(year), ...rawTurkishHolidays(year + 1)]
    .filter((holiday) => holiday.date.startsWith(prefix))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Holidays grouped by date key ("YYYY-MM-DD"). */
export function holidaysByDate(year: number): Map<string, Holiday[]> {
  const byDate = new Map<string, Holiday[]>();
  for (const holiday of turkishHolidays(year)) {
    const current = byDate.get(holiday.date) ?? [];
    current.push(holiday);
    byDate.set(holiday.date, current);
  }
  return byDate;
}

export function holidayName(holiday: Holiday, locale: string): string {
  return locale.toLowerCase().startsWith('tr') ? holiday.name.tr : holiday.name.en;
}

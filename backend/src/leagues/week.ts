// League calendar: ISO weeks and days on the Asia/Tashkent clock (UTC+5 all year, no DST).
// A week runs Monday 00:00 → next Monday 00:00 Tashkent time (= Sunday 19:00 UTC).

const TZ_OFFSET_MS = 5 * 3_600_000;
const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");

export interface LeagueWeek {
  /** ISO week key, e.g. "2026-W49". */
  key: string;
  start: Date;
  end: Date;
}

/** The league week containing `at`. */
export function weekOf(at: Date): LeagueWeek {
  const local = new Date(at.getTime() + TZ_OFFSET_MS); // read with UTC getters = Tashkent wall clock
  const dow = (local.getUTCDay() + 6) % 7; // Monday = 0
  const mondayLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - dow);
  const start = new Date(mondayLocal - TZ_OFFSET_MS);
  // ISO 8601: the week belongs to the year of its Thursday; week 1 contains the first Thursday.
  const thursday = new Date(mondayLocal + 3 * DAY_MS);
  const year = thursday.getUTCFullYear();
  const week = Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / DAY_MS / 7) + 1;
  return { key: `${year}-W${pad(week)}`, start, end: new Date(start.getTime() + 7 * DAY_MS) };
}

/** Tashkent calendar date of `at`, e.g. "2026-12-02" (daily XP cap bucket). */
export function dayKey(at: Date): string {
  return new Date(at.getTime() + TZ_OFFSET_MS).toISOString().slice(0, 10);
}

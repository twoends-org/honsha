// The days that the plugin writes and compares: a day as a text, and how many lie between two.

const two = (part: number): string => String(part).padStart(2, "0");

/** The day as `2026-12-06`, on this machine's clock. */
export function dayOf(now: Date): string {
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** Whether a text is a day of the calendar, as `2026-11-30`: a day that a month has not is read as one of the next. */
export function isDay(text: string): boolean {
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
}

/** How many days after one day another is, less than 0 where it comes before it. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** A count of days with its noun, in the singular for one. */
export const inDays = (count: number): string => `${count} ${count === 1 ? "day" : "days"}`;

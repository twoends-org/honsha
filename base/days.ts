// The days that the plugin writes and compares: a day as a text, and how many lie between two.

export const two = (part: number): string => String(part).padStart(2, "0");

/** The day as `2026-12-06`, on this machine's clock. */
export function dayOf(now: Date): string {
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export function momentOf(now: Date): string {
  const offset = -now.getTimezoneOffset();
  const zone = `${offset < 0 ? "-" : "+"}${two(Math.floor(Math.abs(offset) / 60))}:${two(Math.abs(offset) % 60)}`;
  return `${dayOf(now)}T${two(now.getHours())}:${two(now.getMinutes())}${zone}`;
}

/** `Date.parse` takes a day that a month has not for one of the next, so what it read is compared with the text. */
export function isDay(text: string): boolean {
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export const inDays = (count: number): string => `${count} ${count === 1 ? "day" : "days"}`;

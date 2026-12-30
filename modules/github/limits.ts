// The limits of GitHub's requests: which answer is a refusal for one, and until when nothing is asked. GitHub may ban who
// goes on while limited.

import { momentOf } from "../../base/days.ts";
import { type Answer, errorOf, type Limits } from "../../base/host.ts";

const MINUTE = 60_000;

/** GitHub counts by the hour. A time past a day is a mistake, by which nothing would be asked for as long. */
const MOST = 24 * 60 * MINUTE;

/** By `--include` gh prints this before the body of each page. No body holds a line like the first: it is JSON. */
const HEAD = /^HTTP\/[\d.]+ (\d{3})\b.*\r?\n((?:[\w-]+:.*\r?\n)*)\r?\n/gm;

function header(headers: string, name: string): string | undefined {
  const line = headers.split(/\r?\n/).find((each) => each.toLowerCase().startsWith(`${name}:`));
  return line?.slice(name.length + 1).trim();
}

const numberIn = (value: string | undefined): number | null =>
  value !== undefined && /^\d{1,12}$/.test(value) ? Number(value) : null;

/** When GitHub can be asked again, null where it does not say it, or undefined where it refused for no limit. */
function limitedUntil(answer: Answer, status: string, headers: string, now: number): number | null | undefined {
  if (answer.status === 0) return undefined;
  const seconds = numberIn(header(headers, "retry-after"));
  const nothingRemains = header(headers, "x-ratelimit-remaining") === "0";
  const byHeaders = status === "429" || (status === "403" && (seconds !== null || nothingRemains));
  // A limit for a moment may come with neither header.
  if (!byHeaders && !/\brate limit\b.*\(HTTP (403|429)\)/i.test(errorOf(answer))) return undefined;
  const reset = nothingRemains ? numberIn(header(headers, "x-ratelimit-reset")) : null;
  const until = seconds !== null ? now + seconds * 1000 : reset === null ? null : reset * 1000;
  // By a clock that is ahead of GitHub's the moment is past, though GitHub refuses still.
  return until !== null && until > now && until - now <= MOST ? until : null;
}

const REFUSED = "it refused for a limit of its requests, and";

/** Up to the next whole minute, since the seconds are not said. */
const again = (until: number): string =>
  `${REFUSED} it can be asked again from ${momentOf(new Date(Math.ceil(until / MINUTE) * MINUTE))}`;

/** Where GitHub names no time, a minute is waited for, and twice as long at each refusal that follows another. */
export function limits(clock = Date.now): Limits {
  let [until, inARow, why] = [0, 0, ""];
  return {
    closed: () => (clock() < until ? why : null),
    heard(answer) {
      const [last] = [...answer.stdout.matchAll(HEAD)].slice(-1);
      const read = { ...answer, stdout: answer.stdout.replaceAll(HEAD, "") };
      const now = clock();
      const said = limitedUntil(answer, last?.[1] ?? "", last?.[2] ?? "", now);
      if (said === undefined) {
        if (now >= until) inARow = 0;
        return { answer: read, closed: null };
      }
      // One that was asked beside another that was refused is the same refusal.
      const isNew = now >= until;
      if (said !== null && (isNew || said > until)) [until, why] = [said, again(said)];
      else if (isNew) {
        until = now + MINUTE * 2 ** inARow;
        why = `${REFUSED} when it can be asked again is not known`;
      }
      if (isNew) inARow += 1;
      return { answer: read, closed: why };
    },
  };
}

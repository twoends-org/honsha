// How long the project's checks took, kept with the other times of the repository, and said where it was long.

import type { Log } from "../../base/project.ts";
import { type ChecksTime, keepTime, keptTimes, type New, PLATFORM } from "../../base/times.ts";

const MINUTE = 60_000;

/** Checks that take longer than this are said to be slow, whatever they took before. */
const LONG = 3 * MINUTE;
/** With fewer runs behind it nothing is usual yet; and what takes less than this is slow for nobody. */
const USUAL_FROM = 3;
const SHORT = MINUTE / 6;

const inWords = (took: number): string => {
  const seconds = Math.round(took / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
};

const TELL =
  "Look for the cause, and at the end of this work tell the person what it is and what you would do. It stops nothing, and nothing is changed for it without their yes";

/** The time that the last runs of the same commands on this system took, by the one in the middle, or null. */
function usual(root: string, { key, commands }: Pick<ChecksTime, "key" | "commands">): number | null {
  let kept: ReturnType<typeof keptTimes>;
  try {
    kept = keptTimes(root);
  } catch {
    // Nothing is usual where nothing can be read, and `keepTime` says why.
    return null;
  }
  const took = kept.flatMap((time) => {
    const isSame =
      time.what === "checks" &&
      time.key === key &&
      time.passed &&
      !time.reused &&
      time.platform === PLATFORM &&
      JSON.stringify(time.commands) === JSON.stringify(commands);
    return isSame ? [time.took] : [];
  });
  const last = took.slice(-9);
  if (last.length < USUAL_FROM) return null;
  return last.toSorted((one, other) => one - other)[Math.floor((last.length - 1) / 2)] ?? null;
}

/** Keeps a run of the checks, and says where it was slow: over three minutes, or twice what is usual. */
export function keepChecks(root: string, run: Omit<New<ChecksTime>, "what">, log: Log): void {
  const before = run.reused ? null : usual(root, run);
  keepTime(root, { what: "checks", ...run }, log);
  if (run.reused) return;
  const isTwice = before !== null && run.took > 2 * before && run.took > SHORT;
  if (run.took <= LONG && !isTwice) return;
  const than = [
    ...(run.took > LONG ? [`more than ${LONG / MINUTE} minutes`] : []),
    ...(isTwice ? [`more than twice the ${inWords(before)} that is usual`] : []),
  ];
  log(`slow     \`${run.key}\` took ${inWords(run.took)}, ${than.join(" and ")}. ${TELL}.`);
}

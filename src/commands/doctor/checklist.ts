// The ok / warn / fail checklist that `doctor` and `kit-check` print. Only a fail changes the exit code: a warn is
// something to fix soon, a note something the person checks by hand.
import { EXIT } from "../../lib/errors.ts";
import { quoted } from "../../lib/quoted.ts";

export type Status = "ok" | "warn" | "fail" | "note";

export interface Check {
  status: Status;
  name: string;
  summary: string;
  details: string[];
}

export function check(status: Status, name: string, summary: string, details: string[] = []): Check {
  return { status, name, summary, details };
}

/** Runs a check; an unexpected error becomes its fail instead of stopping the whole list. */
export async function guarded(name: string, body: () => Check | Promise<Check>): Promise<Check> {
  try {
    return await body();
  } catch (error) {
    return check("fail", name, quoted(error));
  }
}

export function formatCheck(item: Check): string {
  const details = item.details.map((line) => `        ${line}\n`).join("");
  return `${item.status.padEnd(4)}  ${item.name}: ${item.summary}\n${details}`;
}

export function exitCode(checks: readonly Check[]): number {
  return checks.some((item) => item.status === "fail") ? EXIT.failed : EXIT.ok;
}

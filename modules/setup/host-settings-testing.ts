// What the tests of the host's settings share: a host that has them as a test says, and what a command says of them.

import type { Host, NotDone, Setting, Unknown } from "../../base/module.ts";
import type { showSettings } from "./host-settings.ts";

type Is = "yes" | "no" | NotDone;
type Name = "squash" | "deletion" | "history" | "pullRequest" | "warnings";

/**
 * A host whose settings are as given, and yes elsewhere. A write makes one so, unless `writes` says what it answers, that
 * it does nothing, or that the setting cannot be read after it. `passing` is whom the protection of the history lets pass,
 * by what was written until then.
 */
export function hostWith(
  given: Partial<Record<Name, Is>>,
  writes: Partial<Record<Name, NotDone | "nothing" | "lost">> = {},
  passing: string[] | Unknown | ((written: string[]) => string[]) = [],
) {
  const written: string[] = [];
  const limits: (number | undefined)[] = [];
  /** Each read and each write, in their order. */
  const calls: string[] = [];
  const setting = (name: Name): Setting => {
    let is = given[name] ?? "yes";
    return {
      read() {
        calls.push(`read ${name}`);
        return is;
      },
      write() {
        calls.push(`write ${name}`);
        written.push(name);
        const answer = writes[name];
        if (answer === undefined) is = "yes";
        if (answer === "lost") is = { unknown: "HTTP 502" };
        return typeof answer === "object" ? answer : null;
      },
    };
  };
  const host: Host = {
    label: "Example",
    warnings: "Alerts",
    holds: () => false,
    propose: () => [],
    asked: (_, seconds) => {
      limits.push(seconds);
      return {
        readers: () => "some",
        vulnerabilities: () => [],
        settings: () => ({
          squash: setting("squash"),
          deletion: setting("deletion"),
          history: {
            ...setting("history"),
            passing: () => (typeof passing === "function" ? passing(written) : passing),
          },
          pullRequest: { ...setting("pullRequest"), passing: () => [] },
          warnings: setting("warnings"),
        }),
      };
    },
  };
  return { written, limits, calls, hostFor: () => host };
}

/** What a command says, each line of a setting after a word of the doctor's, and the error that it ends with. */
export function said(
  run: typeof showSettings,
  project: string,
  hostFor: () => Host,
): { lines: string[]; error: string } {
  const lines: string[] = [];
  try {
    run(project, (line) => lines.push(line), hostFor);
  } catch (error) {
    return { lines, error: (error as Error).message };
  }
  return { lines, error: "" };
}

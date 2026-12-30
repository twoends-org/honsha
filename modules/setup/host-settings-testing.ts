// What the tests of the host's settings share: a host that has them as a test says, and what a command says of them.

import type { Host, NotDone, Setting, Settings, Unknown } from "../../base/module.ts";
import type { showSettings } from "./host-settings.ts";

type Is = "yes" | "no" | NotDone;
type Name = keyof Settings;

/**
 * `given` holds the settings that are not as the plugin wants them. A write puts its setting right, but for what
 * `writes` names: what the host answers instead, "nothing" where the write changes nothing, "lost" where the setting
 * cannot be read after it.
 */
export function hostWith(
  given: Partial<Record<Name, Is>>,
  writes: Partial<Record<Name, NotDone | "nothing" | "lost">> = {},
  passing: string[] | Unknown | ((written: string[]) => string[]) = [],
) {
  const written: string[] = [];
  const limits: (number | undefined)[] = [];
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
    scan: "Scan",
    holds: () => false,
    propose: () => [],
    asked: (_, seconds) => {
      limits.push(seconds);
      return {
        readers: () => "some",
        vulnerabilities: () => [],
        codeAlerts: () => [],
        check: () => "none",
        pullRequest: () => "none",
        failedChecks: () => [],
        settings: () => ({
          squash: setting("squash"),
          deletion: setting("deletion"),
          history: {
            ...setting("history"),
            passing: () => (typeof passing === "function" ? passing(written) : passing),
          },
          pullRequest: { ...setting("pullRequest"), passing: () => [] },
          checks: { ...setting("checks"), passing: () => [] },
          warnings: setting("warnings"),
        }),
      };
    },
  };
  return { written, limits, calls, hostFor: () => host };
}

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

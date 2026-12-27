// Reads what GitHub warns of in the dependencies of a repository: its open Dependabot alerts, which are of the default
// branch.

import { type Answer, type Ask, unknownBy } from "../../base/host.ts";
import type { Severity } from "../../base/findings.ts";
import { asList, asObject } from "../../base/json.ts";
import type { NotDone, Warning } from "../../base/module.ts";
import { REPOSITORY, saysOff } from "./settings.ts";

/** What the person dismissed there, by hand or by a rule, is not open. */
const OPEN = `${REPOSITORY}/dependabot/alerts?state=open&per_page=100`;
/** One object a line, with only what is read here: a whole alert is long. */
const FIELDS =
  ".[] | {dependency: {package: .dependency.package}, security_vulnerability, " +
  "security_advisory: (.security_advisory | {ghsa_id, cve_id, identifiers})}";

/** From GitHub's names to those of OSV. */
const ECOSYSTEMS = new Map([
  ["actions", "GitHub Actions"],
  ["composer", "Packagist"],
  ["erlang", "Hex"],
  ["go", "Go"],
  ["maven", "Maven"],
  ["npm", "npm"],
  ["nuget", "NuGet"],
  ["pip", "PyPI"],
  ["pub", "Pub"],
  ["rubygems", "RubyGems"],
  ["rust", "crates.io"],
  ["swift", "SwiftURL"],
]);

const isSeverity = (value: unknown): value is Severity =>
  value === "low" || value === "medium" || value === "high" || value === "critical";

/** Undefined where the line is no alert in the form that GitHub documents. */
function alertIn(line: string): Warning | undefined {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    return undefined;
  }
  const { dependency, security_vulnerability: vulnerability, security_advisory: advisory } = asObject(value);
  const { name, ecosystem } = asObject(asObject(dependency).package);
  const { severity, first_patched_version: patched } = asObject(vulnerability);
  const { ghsa_id, cve_id, identifiers } = asObject(advisory);
  const ids = [ghsa_id, cve_id, ...asList(identifiers).map((each) => asObject(each).value)];
  const names = ids.filter((each): each is string => typeof each === "string" && /^[A-Z]+-[\w-]+$/.test(each));
  // GitHub gives null where no version corrects it: a field that is not there is an answer that is not understood.
  const corrected = patched === null ? null : asObject(patched).identifier;
  if (typeof name !== "string" || name === "" || !isSeverity(severity) || names.length === 0) return undefined;
  if (corrected !== null && (typeof corrected !== "string" || corrected === "")) return undefined;
  return {
    package: name,
    ecosystem: typeof ecosystem === "string" ? (ECOSYSTEMS.get(ecosystem) ?? "") : "",
    names: [...new Set(names)],
    gravity: severity,
    corrected: corrected === null ? [] : [corrected],
  };
}

const OFF = "they are off there, and the person turns them on: `honsha host` says how";

/**
 * Whether the sign-in lacks a right, which stays so until somebody gives it: GitHub hides behind a 404 what it may not
 * see. A limit of the requests is no such lack, and passes by itself.
 */
const isRefused = ({ stderr }: Answer): boolean => /\(HTTP 40[134]\)/.test(stderr) && !/\brate limit\b/i.test(stderr);

/** gh names a scope that its sign-in lacks on a line of its own, after the error. */
function missed(answer: Answer): NotDone & { stands?: true } {
  if (saysOff(answer)) return { unknown: OFF, stands: true };
  const { unknown } = unknownBy(answer);
  const scope = /\bneeds the "([\w:]+)" scope\b/.exec(answer.stderr)?.[1];
  const why = scope === undefined ? unknown : `${unknown}: the sign-in of gh lacks the scope \`${scope}\``;
  return { unknown: why, ...(isRefused(answer) ? { stands: true } : {}) };
}

/** An empty list only where GitHub answered that there is none. */
export function alertsBy(ask: Ask): Warning[] | (NotDone & { stands?: true }) {
  const answer = ask(["--paginate", OPEN, "--jq", FIELDS]);
  if (answer.status !== 0) return missed(answer);
  const lines = answer.stdout.split("\n").filter((line) => line.trim() !== "");
  const alerts = lines.map(alertIn);
  if (!alerts.every((alert) => alert !== undefined))
    return { unknown: "GitHub gave an alert in a form that the plugin does not read" };
  // A package that several files name has an alert for each.
  const all = new Map<string, Warning>();
  for (const alert of alerts) {
    const key = JSON.stringify([alert.ecosystem, alert.package, alert.names[0]]);
    const corrected = [...new Set([...(all.get(key)?.corrected ?? []), ...alert.corrected])];
    all.set(key, { ...alert, corrected });
  }
  return [...all.values()];
}

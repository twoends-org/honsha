// What GitHub warns of in the dependencies of a repository: its Dependabot alerts, which are of the default branch. They
// are read and never changed, and what GitHub answers is read here into a value of the contract.

import { type Answer, type Ask, unknownBy } from "../../base/host.ts";
import type { Severity } from "../../base/findings.ts";
import { asList, asObject } from "../../base/json.ts";
import type { NotDone, Warning } from "../../base/module.ts";
import { REPOSITORY, saysOff } from "./settings.ts";

/** One object a line, for each open alert: those that the person dismissed there, or a rule of theirs did, are not open. */
const OPEN = `${REPOSITORY}/dependabot/alerts?state=open&per_page=100`;
/** Of each alert, what is read here, under GitHub's own names: the rest of it is long. */
const FIELDS =
  ".[] | {dependency: {package: .dependency.package}, security_vulnerability, " +
  "security_advisory: (.security_advisory | {ghsa_id, cve_id, identifiers})}";

/** GitHub's ecosystems by the names that OSV gives them. */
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

/** An alert, or undefined where the line is not one as GitHub documents it. */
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
  // GitHub says null where no version corrects it: what is not there at all is not understood, and is not that.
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
 * Whether GitHub refused the question to this sign-in, which it does until somebody gives it the right. It hides behind a
 * 404 what a sign-in may not see. A limit of the requests passes by itself, and so does an error of GitHub's own.
 */
const isRefused = ({ stderr }: Answer): boolean => /\(HTTP 40[134]\)/.test(stderr) && !/\brate limit\b/i.test(stderr);

/** Why GitHub did not answer, with the right that the sign-in of gh lacks, where gh names it on a line of its own. */
function missed(answer: Answer): NotDone & { stands?: true } {
  if (saysOff(answer)) return { unknown: OFF, stands: true };
  const { unknown } = unknownBy(answer);
  const scope = /\bneeds the "([\w:]+)" scope\b/.exec(answer.stderr)?.[1];
  const why = scope === undefined ? unknown : `${unknown}: the sign-in of gh lacks the scope \`${scope}\``;
  return { unknown: why, ...(isRefused(answer) ? { stands: true } : {}) };
}

/** The open alerts, of all pages, or why they are not known: none is said only where GitHub answered that there is none. */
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

// Reads what GitHub warns of in a repository, on its default branch: the open Dependabot alerts, of the dependencies,
// and the open alerts of CodeQL, of the code.

import { type Answer, type Ask, unknownBy } from "../../base/host.ts";
import type { Severity } from "../../base/findings.ts";
import { asList, asObject } from "../../base/json.ts";
import type { CodeAlert, Missed, NotOn, Warning } from "../../base/module.ts";
import { readersBy, REPOSITORY, saysOff } from "./settings.ts";

/** What the person dismissed there, by hand or by a rule, is not open. */
const OPEN = `${REPOSITORY}/dependabot/alerts?state=open&per_page=100`;
/** One object a line, with only what is read here: a whole alert is long. */
const FIELDS =
  ".[] | {dependency: {package: .dependency.package}, security_vulnerability, " +
  "security_advisory: (.security_advisory | {ghsa_id, cve_id, identifiers})}";

/** Another program may give GitHub alerts of its own there: only those of CodeQL are asked for. */
const CODE = `${REPOSITORY}/code-scanning`;
const BY_CODEQL = "tool_name=CodeQL";
const OPEN_IN_CODE = `${CODE}/alerts?state=open&${BY_CODEQL}&per_page=100`;
/** Without a branch GitHub answers of every one, and of the pull requests. */
const readOn = (branch: string): string =>
  `${CODE}/analyses?${BY_CODEQL}&ref=${encodeURIComponent(`refs/heads/${branch}`)}&per_page=1`;
const FIELDS_IN_CODE =
  ".[] | {number, rule: (.rule | {id, description, security_severity_level}), " +
  "location: (.most_recent_instance.location | {path, start_line})}";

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

const isName = (value: unknown): value is string => typeof value === "string" && value !== "";

/** Undefined where it is no alert in the form that GitHub documents. */
function warningIn(value: unknown): Warning | undefined {
  const { dependency, security_vulnerability: vulnerability, security_advisory: advisory } = asObject(value);
  const { name, ecosystem } = asObject(asObject(dependency).package);
  const { severity, first_patched_version: patched } = asObject(vulnerability);
  const { ghsa_id, cve_id, identifiers } = asObject(advisory);
  const ids = [ghsa_id, cve_id, ...asList(identifiers).map((each) => asObject(each).value)];
  const names = ids.filter((each): each is string => typeof each === "string" && /^[A-Z]+-[\w-]+$/.test(each));
  // GitHub gives null where no version corrects it: a field that is not there is an answer that is not understood.
  const corrected = patched === null ? null : asObject(patched).identifier;
  if (!isName(name) || !isSeverity(severity) || names.length === 0) return undefined;
  if (corrected !== null && !isName(corrected)) return undefined;
  return {
    package: name,
    ecosystem: typeof ecosystem === "string" ? (ECOSYSTEMS.get(ecosystem) ?? "") : "",
    names: [...new Set(names)],
    gravity: severity,
    corrected: corrected === null ? [] : [corrected],
  };
}

/** As `warningIn`. GitHub gives a rule that is not of security no severity of this kind. */
function codeAlertIn(value: unknown): CodeAlert | undefined {
  const { number, rule, location } = asObject(value);
  const { id, description, security_severity_level: severity } = asObject(rule);
  const { path, start_line: line } = asObject(location);
  if (!Number.isInteger(number) || !isName(id) || !isName(description)) return undefined;
  if (severity !== null && !isSeverity(severity)) return undefined;
  if (!isName(path) || !Number.isInteger(line)) return undefined;
  return {
    number: number as number,
    rule: id,
    title: description,
    gravity: severity,
    file: path,
    line: line as number,
  };
}

const OFF = "they are off there, and the person turns them on: `honsha host` says how";

/**
 * Whether the sign-in lacks a right, which stays so until somebody gives it: GitHub hides behind a 404 what it may not
 * see. A limit of the requests is no such lack, and passes by itself.
 */
const isRefused = ({ stderr }: Answer): boolean => /\(HTTP 40[134]\)/.test(stderr) && !/\brate limit\b/i.test(stderr);

const NEVER_READ: Missed = { unknown: "it never read the code of the default branch", stands: true };

/**
 * What gh printed before it failed is left out of each answer: it may hold alerts, which are no reason, and words that
 * others chose.
 */
const wholeOrError =
  (ask: Ask): Ask =>
  (args, input) => {
    const answer = ask(args, input);
    return answer.status === 0 ? answer : { ...answer, stdout: "" };
  };

/** gh names a scope that its sign-in lacks on a line of its own, after the error. */
function missed(answer: Answer): Missed {
  if (saysOff(answer)) return { unknown: OFF, stands: true };
  // gh takes this answer too for a scope that is missing.
  if (/\bno analysis found\b.*\(HTTP 404\)/i.test(answer.stderr)) return NEVER_READ;
  const { unknown } = unknownBy(answer);
  const scope = /\bneeds the "([\w:]+)" scope\b/.exec(answer.stderr)?.[1];
  const why = scope === undefined ? unknown : `${unknown}: the sign-in of gh lacks the scope \`${scope}\``;
  return { unknown: why, ...(isRefused(answer) ? { stands: true } : {}) };
}

function parsed(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

const openAt = (ask: Ask, path: string, fields: string): Answer => ask(["--paginate", path, "--jq", fields]);

/** An empty list only where GitHub answered that there is none. */
function openIn<Alert>(answer: Answer, read: (value: unknown) => Alert | undefined) {
  if (answer.status !== 0) return missed(answer);
  const lines = answer.stdout.split("\n").filter((line) => line.trim() !== "");
  const alerts = lines.map((line) => read(parsed(line)));
  return alerts.every((alert) => alert !== undefined)
    ? alerts
    : { unknown: "GitHub gave an alert in a form that the plugin does not read" };
}

/**
 * As GitHub answered in December 2026 of a private repository of a person, and of one of an organisation, where it names
 * the product to buy.
 */
const NOT_ON =
  /\b(code scanning is not enabled for this repository|must be enabled for this repository to use code scanning)\b.*\(HTTP 403\)/i;

/** GitHub answers with an empty list also where CodeQL never read the default branch, and another program did. */
export function codeAlertsBy(asked: Ask): CodeAlert[] | Missed | NotOn {
  const ask = wholeOrError(asked);
  const answer = openAt(ask, OPEN_IN_CODE, FIELDS_IN_CODE);
  if (answer.status !== 0 && NOT_ON.test(answer.stderr)) {
    const readers = readersBy(ask);
    if (readers === "some") return { off: "private" };
    return readers === "anyone" ? missed(answer) : readers;
  }
  const alerts = openIn(answer, codeAlertIn);
  if (!Array.isArray(alerts) || alerts.length > 0) return alerts;
  const named = ask([REPOSITORY, "--jq", ".default_branch"]);
  if (named.status !== 0) return missed(named);
  const readings = ask([readOn(named.stdout.trim()), "--jq", "length"]);
  if (readings.status !== 0) return missed(readings);
  return Number(readings.stdout) > 0 ? alerts : NEVER_READ;
}

export function alertsBy(ask: Ask): Warning[] | Missed {
  const alerts = openIn(openAt(wholeOrError(ask), OPEN, FIELDS), warningIn);
  if (!Array.isArray(alerts)) return alerts;
  // A package that several files name has an alert for each.
  const all = new Map<string, Warning>();
  for (const alert of alerts) {
    const key = JSON.stringify([alert.ecosystem, alert.package, alert.names[0]]);
    const corrected = [...new Set([...(all.get(key)?.corrected ?? []), ...alert.corrected])];
    all.set(key, { ...alert, corrected });
  }
  return [...all.values()];
}

// Reads what GitHub warns of in a repository, on its default branch: the open Dependabot alerts, of the dependencies,
// and the open alerts of CodeQL, of the code.

import { type Answer, type Ask, unknownBy } from "../../base/host.ts";
import type { Severity } from "../../base/findings.ts";
import { asList, asObject } from "../../base/json.ts";
import type { CodeAlert, Missed, NotOn, Warning } from "../../base/module.ts";
import { asData } from "../../base/text.ts";
import { OF_REPOSITORY, ofList, REPOSITORY } from "./questions.ts";
import { readersBy, saysOff } from "./settings.ts";

/** What the person dismissed there, by hand or by a rule, is not open. */
const OPEN = `${REPOSITORY}/dependabot/alerts?state=open&per_page=100`;
/** One object a line, with only what is read here: a whole alert is long. */
const FIELDS = ofList(
  ".[] | {dependency: {package: .dependency.package}, security_vulnerability, " +
    "security_advisory: (.security_advisory | {ghsa_id, cve_id, identifiers})}",
);

/** Another program may give GitHub alerts of its own there: only those of CodeQL are asked for. */
const CODE = `${REPOSITORY}/code-scanning`;
const BY_CODEQL = "tool_name=CodeQL";
const OPEN_IN_CODE = `${CODE}/alerts?state=open&${BY_CODEQL}&per_page=100`;
const ON_A_PAGE = 100;
/** The last ones first. Without a branch GitHub answers of every one, and of the pull requests. */
const readOn = (branch: string, page: number): string =>
  `${CODE}/analyses?${BY_CODEQL}&ref=${encodeURIComponent(`refs/heads/${branch}`)}&per_page=${ON_A_PAGE}&page=${page}`;
const FIELDS_OF_READINGS = ofList("[.[] | {commit_sha, created_at, error, category}]");
const FIELDS_IN_CODE = ofList(
  ".[] | {number, rule: (.rule | {id, description, security_severity_level}), " +
    "location: (.most_recent_instance.location | {path, start_line})}",
);

const allOf = (path: string, fields: string): string[] => ["--paginate", path, "--jq", fields];
const OPEN_ALERTS = allOf(OPEN, FIELDS);
const OPEN_CODE_ALERTS = allOf(OPEN_IN_CODE, FIELDS_IN_CODE);

/**
 * What `alertsBy` and `codeAlertsBy` begin with. The repository goes with them, though its answer is not needed where an
 * alert of the code is open, or where these cannot be read.
 */
export const FIRST_OF_ALERTS = [OPEN_ALERTS, OPEN_CODE_ALERTS, OF_REPOSITORY];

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

/** Where GitHub does not offer the scan of the code it is `NotOn` that says so, and nothing here is a refusal. */
type NotKnown = Extract<Missed, { unknown: string }>;

const NEVER_READ: NotKnown = { unknown: "it never read the code of the default branch", stands: true };

/** gh names a scope that its sign-in lacks on a line of its own, after the error. */
function missed(answer: Answer): NotKnown {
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

const OTHER_FORM: Missed = { unknown: "GitHub gave a reading of the code in a form that the plugin does not read" };

const COMMIT = /^[0-9a-f]{40,64}$/;
/** Git takes no name of a branch that holds one of these signs. */
const BRANCH = /^[^\n ~^:?*[\\]+$/;

const DAY_MS = 86_400_000;
/** For so long a reading counts where the default branch went on after it. */
const READING_MS = 7 * DAY_MS;
/** A part of the code that was not read for so long, while the others were, was taken out of the scan. */
const TAKEN_OUT_MS = 30 * DAY_MS;
/** Each takes its part of the time that all the questions share. */
const MOST_PAGES = 10;
/** As many languages as CodeQL reads. Whoever writes the pipeline can make any number of parts. */
const MOST_NAMED = 10;

interface Reading {
  commit: string;
  at: number;
  endedWell: boolean;
  /** CodeQL reads each language by itself, and the category of the reading says which: "/language:python". */
  part: string;
}

function readingIn(value: unknown): Reading | undefined {
  const { commit_sha: commit, created_at: created, error, category } = asObject(value);
  const at = isName(created) ? Date.parse(created) : Number.NaN;
  if (!isName(commit) || Number.isNaN(at) || typeof error !== "string") return undefined;
  // GitHub does not promise a category: the readings without one count as of one part.
  if (category !== null && typeof category !== "string") return undefined;
  // GitHub gives why with a reading that ended badly, and an empty text with any other.
  return { commit, at, endedWell: error === "", part: category ?? "with no category" };
}

/** The last ones first, as far back as a part of the code may have been read last. */
function readingsOf(ask: Ask, branch: string): Reading[] | Missed {
  const all: Reading[] = [];
  for (let page = 1; page <= MOST_PAGES; page += 1) {
    const answer = ask([readOn(branch, page), "--jq", FIELDS_OF_READINGS]);
    if (answer.status !== 0) return missed(answer);
    const listed = parsed(answer.stdout);
    const readings = asList(listed).map(readingIn);
    if (!Array.isArray(listed) || !readings.every((each) => each !== undefined)) return OTHER_FORM;
    all.push(...readings);
    const [newest, oldest] = [all[0], all.at(-1)];
    if (newest === undefined || oldest === undefined) break;
    if (readings.length < ON_A_PAGE || newest.at - oldest.at > TAKEN_OUT_MS) break;
  }
  return all;
}

const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

/** Each part of the code that stayed behind the others. `last` is the last reading of all that ended well. */
function leftBehind(readings: Reading[], last: Reading): string[] {
  const newest = readings[0]?.at ?? 0;
  return [...Map.groupBy(readings, (reading) => reading.part)].flatMap(([part, ofPart]) => {
    if (newest - (ofPart[0]?.at ?? 0) > TAKEN_OUT_MS) return [];
    const lastOfPart = ofPart.find(({ endedWell }) => endedWell);
    if (lastOfPart === undefined) return [`${asData(part)}, whose last readings each ended in an error`];
    const counts = last.at - lastOfPart.at <= READING_MS || last.commit === lastOfPart.commit;
    return counts ? [] : [`${asData(part)}, last read on ${dayOf(lastOfPart.at)}`];
  });
}

/** Why the parts of the code do not all count, or why the readings are too few to tell. None where they do. */
function whyOfParts(readings: Reading[], last: Reading): string[] {
  const why: string[] = [];
  const left = leftBehind(readings, last);
  if (left.length > 0) {
    const more = left.length > MOST_NAMED ? [`and ${left.length - MOST_NAMED} more`] : [];
    const named = [...left.slice(0, MOST_NAMED), ...more].join("; ");
    why.push(
      `of the parts in which it reads the code, the last one read on ${dayOf(last.at)}, it left behind ${named}. One that was taken out of the scan is passed over after 30 days`,
    );
  }
  const span = (readings[0]?.at ?? 0) - (readings.at(-1)?.at ?? 0);
  if (readings.length >= MOST_PAGES * ON_A_PAGE && span <= READING_MS)
    why.push(
      `its last ${readings.length} readings go back 7 days at most, so they would not show a part of the code that it left behind`,
    );
  return why;
}

/**
 * Null where what CodeQL read of the default branch still counts, and else each reason why it does not: whoever put
 * one right would not hear of the others in time, as of a language that is then passed over.
 */
function unread(ask: Ask, branch: string, now: Date): Missed | null {
  const readings = readingsOf(ask, branch);
  if (!Array.isArray(readings)) return readings;
  if (readings.length === 0) return NEVER_READ;
  const last = readings.find(({ endedWell }) => endedWell);
  if (last === undefined)
    return { unknown: "each of its last readings of the default branch ended in an error", stands: true };
  const ofParts = whyOfParts(readings, last);
  const because = (...why: string[]): NotKnown => ({ unknown: [...why, ...ofParts].join("; "), stands: true });
  if (now.getTime() - last.at > READING_MS) {
    const head = ask([`${REPOSITORY}/branches/${encodeURIComponent(branch)}`, "--jq", ".commit.sha"]);
    const commit = head.stdout.trim();
    // The readings say what they say of the parts, whatever GitHub answers of the branch.
    if (head.status !== 0 || !COMMIT.test(commit))
      return ofParts.length === 0 ? missed(head) : because(missed(head).unknown);
    if (commit !== last.commit)
      return because(`it last read the default branch on ${dayOf(last.at)}, and not what came into it since`);
  }
  return ofParts.length === 0 ? null : because();
}

/**
 * GitHub answers with an empty list also where CodeQL never read the default branch, and another program did, or where
 * it read it once and stopped.
 */
export function codeAlertsBy(ask: Ask, now: Date): CodeAlert[] | Missed | NotOn {
  const answer = ask(OPEN_CODE_ALERTS);
  if (answer.status !== 0 && NOT_ON.test(answer.stderr)) {
    const readers = readersBy(ask);
    if (readers === "some") return { off: "private" };
    return readers === "anyone" ? missed(answer) : readers;
  }
  const alerts = openIn(answer, codeAlertIn);
  if (!Array.isArray(alerts) || alerts.length > 0) return alerts;
  const named = ask(OF_REPOSITORY);
  const branch = named.status === 0 ? asObject(parsed(named.stdout)).default_branch : undefined;
  if (typeof branch !== "string" || !BRANCH.test(branch)) return missed(named);
  return unread(ask, branch, now) ?? alerts;
}

export function alertsBy(ask: Ask): Warning[] | Missed {
  const alerts = openIn(ask(OPEN_ALERTS), warningIn);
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

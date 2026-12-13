// The parts of a review that work on text alone: which changes call for the security reviewer, what a reviewer's
// report says, the pack that the reviewers read, and how the rounds are written in the work's file.

import { asSection } from "./cards.ts";
import { HOST_FOLDER, PIPELINE_FILE } from "./host.ts";
import { isObject } from "./json.ts";
import { laidOut } from "./markdown.ts";
import { DEPENDENCY_FILE } from "./scan.ts";
import { WORK_FOLDER } from "./work.ts";

export const REVIEWERS = ["reviewer", "security-reviewer"] as const;
export type Reviewer = (typeof REVIEWERS)[number];

/** The rounds that may fail in a row before the author stops for the person, whose next message lets the review go on. */
export const ROUND_LIMIT = 3;

export function isReviewer(value: unknown): value is Reviewer {
  return (REVIEWERS as readonly unknown[]).includes(value);
}

/** A word of a path: between separators, so that `auth` is found in `src/auth/login.ts` and not in `author.ts`. */
const word = (words: string): RegExp => new RegExp(`(^|[/._-])(${words})([/._-]|$)`, "i");

/**
 * A path with its words apart, whatever the language's way of naming a file: `AuthService.java` and `loginForm.tsx`
 * hold the words that `auth_service.py` and `login-form.tsx` hold. A capital after a small letter or a digit opens a
 * word, and so does the last capital of a run of them, as in `JWTValidator`; a digit after a letter closes one, as in
 * `oauth2`.
 */
function worded(path: string): string {
  return path
    .replaceAll(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replaceAll(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .replaceAll(/([A-Za-z])(\d)/g, "$1-$2");
}

/** Prose and style: a word of such a file's name says what it is about, not what it does, as `docs/lessons/auth.md` and `tokens.css`. */
const NAMED_ONLY = /^docs\/|\.(md|mdx|txt|css|scss|sass|less|svg|png|jpe?g|gif|webp|ico)$/i;

/** What a word of a path can show of a sensitive change, in a file that is neither prose nor style. */
const SENSITIVE_WORDS: [RegExp, string][] = [
  [
    word(
      "auth|authn|authz|authentication|authorization|authorisation|login|logout|signin|signup|session|sessions|password|passwords|passwd|credential|credentials|oauth|oidc|saml|sso|jwt|permission|permissions|acl|rbac|role|roles|policy|policies",
    ),
    "authentication, sessions or permissions",
  ],
  [
    word(
      "secret|secrets|token|tokens|apikey|crypto|cryptography|encrypt|encryption|decrypt|cipher|certificate|certificates",
    ),
    "secrets or cryptography",
  ],
];

/** What a path can show of a sensitive change. What it cannot show belongs to the planned lane, which is always read for security. */
const SENSITIVE: [RegExp, string][] = [
  [/(^|\/)\.env[^/]*$/, "secrets or cryptography"],
  // What a host reads of the repository, and the pipelines, wherever the repository is kept.
  [HOST_FOLDER, "CI or deployment"],
  [PIPELINE_FILE, "CI or deployment"],
  [/(^|\/)(Dockerfile[^/]*|docker-compose[^/]*\.ya?ml|compose\.ya?ml)$|\.tf$/, "CI or deployment"],
  [/(^|\/)(deploy|deployment|infra|infrastructure|terraform|k8s|kubernetes|helm)\//, "CI or deployment"],
  [DEPENDENCY_FILE, "dependencies or the package manager"],
  [/(^|\/)migrations?\/|\.sql$/, "a data schema"],
  [
    /(^|\/)(\.gitleaks[^/]*|\.betterleaks[^/]*|\.trivyignore|\.snyk|osv-scanner\.toml|CODEOWNERS)$/,
    "security testing or the code owners",
  ],
  // At the root alone: `src/hooks/` holds a framework's hooks, which are code like any other.
  [/^(hooks|\.husky|\.githooks)\//, "hooks, which run by themselves"],
  [/^\.claude\//, "the session's own settings, hooks and permissions"],
  [/^honsha\.json$/, "the project's profile, whose commands the checks run"],
];

/** The characters for which a name is shown quoted: a control character could end a line or move a terminal. */
const QUOTED = /[\p{Cc}"\\]/u;

/**
 * A name as a reader is shown it: as it is, or in double quotes, with every control character escaped, where it holds
 * one, a double quote or a backslash, as git writes such a name. The pack and the terminal show it on one line. It is
 * the one way that the plugin quotes a name for a reader.
 */
export function shownName(name: string): string {
  if (!QUOTED.test(name)) return name;
  // What JSON leaves of the control characters, from DEL on, is escaped as the rest.
  return JSON.stringify(name).replaceAll(
    /\p{Cc}/gu,
    (each) => `\\u${each.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/**
 * The lines of the files that a change touches, from the fields of `git diff -z --name-status`, each name as git holds
 * it: a status and one name, or two for a file that moved or was copied, each shown as the plugin quotes a name. Git
 * gives two names to `R` and `C` alone.
 */
export function filesShown(fields: string[]): string[] {
  const lines: string[] = [];
  for (let at = 0; at < fields.length;) {
    const status = fields[at] ?? "";
    const names = fields.slice(at + 1, at + (/^[RC]/.test(status) ? 3 : 2));
    lines.push([status, ...names.map(shownName)].join("\t"));
    at += 1 + names.length;
  }
  return lines;
}

/**
 * Why a change of these files is reviewed for security too: one line for each reason, with the first `shown` files
 * that give it, each quoted where it has to be.
 */
export function sensitiveReasons(paths: string[], listed: string[], shown = 3): string[] {
  const byReason = new Map<string, string[]>();
  const add = (reason: string, path: string): void => {
    byReason.set(reason, [...(byReason.get(reason) ?? []), path]);
  };
  for (const path of paths) {
    const inProfile = listed.find((entry) => path === entry || path.startsWith(entry.replace(/\/*$/, "/")));
    if (inProfile !== undefined) add("listed in the profile's `sensitivePaths`", path);
    const words = worded(path);
    const builtIn =
      (NAMED_ONLY.test(path) ? undefined : SENSITIVE_WORDS.find(([pattern]) => pattern.test(words))) ??
      SENSITIVE.find(([pattern]) => pattern.test(path));
    if (builtIn !== undefined) add(builtIn[1], path);
  }
  return [...byReason].map(
    ([reason, files]) =>
      `${reason}: ${files.slice(0, shown).map(shownName).join(", ")}${files.length > shown ? `, and ${files.length - shown} more` : ""}`,
  );
}

const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];

export interface Report {
  verdict: "pass" | "fail";
  /** The commit that the report says it read, as the reviewer wrote it. */
  commit: string;
  findings: Record<Severity, number>;
  /** Whether it names a critical or high hole that was there before the change. */
  graveBefore: boolean;
  /** Whether it says `pass` and names a finding that fails a change: the finding counts, and the verdict is `fail`. */
  overruled: boolean;
}

/**
 * A reviewer's answer as it is kept: with Unix line ends, and without the code fence that a reviewer sometimes puts
 * around the whole of it, since the form that it is given is shown in one.
 */
export function reportText(answer: string): string {
  const lines = answer.replaceAll("\r\n", "\n").trim().split("\n");
  const fenced = lines.length > 2 && /^```\w*$/.test(lines[0]?.trim() ?? "") && lines.at(-1)?.trim() === "```";
  return `${(fenced ? lines.slice(1, -1) : lines).join("\n").trim()}\n`;
}

/**
 * Reads a reviewer's answer. Its first line is the verdict; a finding is a numbered line that opens with its severity.
 * What it throws says what is wrong with the answer and nothing of what to do: the one who reads it is the reviewer,
 * as its agent ends.
 */
export function parseReport(answer: string): Report {
  const text = reportText(answer);
  const first = text.split("\n")[0] ?? "";
  const [, verdict, commit] = /^`?(pass|fail) ([0-9a-f]{7,40})`?$/.exec(first.trim()) ?? [];
  if ((verdict !== "pass" && verdict !== "fail") || commit === undefined) {
    throw new Error(
      `a report opens with \`pass <commit>\` or \`fail <commit>\`, and this one opens with "${first.slice(0, 80)}"`,
    );
  }
  const { findings, graveBefore, failing } = countFindings(text);
  const overruled = verdict === "pass" && failing;
  return { verdict: overruled ? "fail" : verdict, commit, findings, graveBefore, overruled };
}

interface Counted extends Pick<Report, "findings" | "graveBefore"> {
  /** Whether a finding of medium severity or more is of the change itself, which fails it whatever the first line says. */
  failing: boolean;
}

/**
 * Counts the findings of a report by severity: a finding is a numbered line that opens with its severity in brackets,
 * in bold or not.
 */
export function countFindings(text: string): Counted {
  const counted: Counted = {
    findings: { critical: 0, high: 0, medium: 0, low: 0 },
    graveBefore: false,
    failing: false,
  };
  for (const [, found = "", before] of text.matchAll(
    /^\s*\d+\.\s*\**\[(critical|high|medium|low)(\s*,\s*pre-existing)?\]/gim,
  )) {
    const severity = SEVERITIES.find((each) => each === found.toLowerCase());
    if (severity === undefined) continue;
    counted.findings[severity] += 1;
    if (before === undefined && severity !== "low") counted.failing = true;
    if (before !== undefined && (severity === "critical" || severity === "high")) counted.graveBefore = true;
  }
  return counted;
}

/**
 * A text without the repository's folder before its paths, however the slashes lean: what is committed holds no path
 * of one machine.
 */
export function withoutRoot(text: string, root: string): string {
  const forward = root.replaceAll("\\", "/").replace(/\/+$/, "");
  if (forward === "") return text;
  return text.replaceAll(`${forward}/`, "").replaceAll(`${forward.replaceAll("/", "\\")}\\`, "");
}

export function findingsLine(findings: Record<Severity, number>): string {
  const parts = SEVERITIES.filter((severity) => findings[severity] > 0).map(
    (severity) => `${findings[severity]} ${severity}`,
  );
  return parts.length > 0 ? ` (${parts.join(", ")})` : "";
}

export interface PackInput {
  work: string;
  round: number;
  head: string;
  base: string;
  /** The branch that the base was taken on: the default one, or origin's, as `origin/main`, where the local one lags. */
  baseBranch: string;
  /** The language of the project's documents: the work's file, which is one, receives what the reviewers leave open. */
  language: string;
  reviewers: Reviewer[];
  /** The round's folder, as an absolute path with forward slashes. */
  folder: string;
  /** The folder of the round before, the same way, or null in the first round. */
  earlier: { folder: string; head: string; reviewers: Reviewer[] } | null;
  securityReasons: string[];
  /** The commands of the project's checks, which passed on the commit when the pack was built. */
  checks: string[];
  /** What each scan of the work said, one line each: its commits for secrets, the lockfiles that it changes. */
  scans: string[];
  /** What the lines that the change adds were measured by, one line each: how many of them the tests run. */
  measures: string[];
  /** The files that the change touches, as `filesShown` gives them. */
  files: string[];
  /** The sections of the work's file that the person wrote or approved, by heading. */
  sections: [string, string][];
  /** What the work asks now and did not when its plan was approved, or null where it asks the same. */
  changed: { commit: string; changes: string[] } | null;
  principles: string;
  /** The texts of the cards that the change is held against. */
  cards: string[];
}

/**
 * The one file that a reviewer starts from. It holds no account by the author of what the change does, and so not the
 * messages of the commits either.
 */
export function renderPack(input: PackInput): string {
  const earlier = input.earlier;
  return [
    `# Review pack: ${input.work}, round ${input.round}`,
    "",
    `- Commit: ${input.head}`,
    `- Base: ${input.base}, on \`${input.baseBranch}\``,
    `- The language of your answer's text: \`${input.language}\`. Its headings and the words in square brackets stay as the form gives them.`,
    `- The whole change: \`${input.folder}/diff.patch\``,
    ...(earlier === null
      ? []
      : [
          `- What changed since the last round, which read ${earlier.head}: \`${input.folder}/since.patch\``,
          ...earlier.reviewers.map(
            (reviewer) => `- The last report of the ${reviewer}: \`${earlier.folder}/${reviewer}.md\``,
          ),
        ]),
    `- The project's checks, which passed on this commit when the pack was built: ${input.checks.map((check) => `\`${check}\``).join(", ")}`,
    ...(input.scans.length > 0
      ? ["- The scans of the work, run when the pack was built:", ...input.scans.map((scan) => `  - ${scan}`)]
      : []),
    ...(input.measures.length > 0
      ? [
          "- The lines that the change adds, as they were measured when the pack was built:",
          ...input.measures.map((measure) => `  - ${measure}`),
        ]
      : []),
    "- The project's own rules and shape: `docs/project/`, and above all `docs/project/conventions.md`",
    `- Not yours to read: \`${WORK_FOLDER}/${input.work}.md\`, the work's own file. What the person asked and approved is below, and the rest is the author's account, which is written after you`,
    ...(input.securityReasons.length > 0
      ? ["", "Security is reviewed because of:", "", ...input.securityReasons.map((reason) => `- ${reason}`)]
      : []),
    "",
    "## Files",
    "",
    ...input.files,
    "",
    "## The work, as the person asked for it and approved it",
    "",
    ...input.sections.flatMap(([heading, body]) => [`### ${heading}`, "", body.trim(), ""]),
    ...(input.changed === null
      ? []
      : [
          "### Changed since the plan was approved",
          "",
          `The plan was first approved in commit ${input.changed.commit}. Since then the sections above have changed: the`,
          "lines after `-` went, and those after `+` came. Where the work now asks less than was approved, and the",
          "sections above do not give that as the person's own word, it is a finding.",
          "",
          "```",
          ...input.changed.changes,
          "```",
          "",
        ]),
    input.principles.trim().replace(/^# /, "## "),
    "",
    ...input.cards.flatMap((card) => [asSection(card, "Card: "), ""]),
  ].join("\n");
}

export interface Round {
  round: number;
  head: string;
  /**
   * The commit that the round read the change from: it stands only for the same change read from the same base. A
   * round built before rounds kept it has none, and stands on its change.
   */
  base?: string;
  reviewers: Reviewer[];
  /** The mark of what the work's file asked when the pack was built: a round reads the change against that. */
  asked?: string;
  /** The reports recorded so far, by reviewer. */
  reports: Partial<Record<Reviewer, string>>;
}

/**
 * Whether a round's `meta.json` holds what the plugin writes there, for the round of this number; the reports are
 * files beside it. The commands take its head to git, compare its base with the work's, and take its reviewers to the
 * names of files. A round built before the work's file was read for what it asks holds no `asked`, and one built before
 * rounds kept their base holds no `base`.
 */
export function isRoundRecord(value: unknown, round: number): value is Omit<Round, "reports"> {
  if (!isObject(value)) return false;
  const { head, base, reviewers, asked } = value;
  return (
    value.round === round &&
    typeof head === "string" &&
    /^[0-9a-f]{40,}$/.test(head) &&
    (base === undefined || (typeof base === "string" && /^[0-9a-f]{40,}$/.test(base))) &&
    Array.isArray(reviewers) &&
    reviewers.length > 0 &&
    reviewers.every(isReviewer) &&
    (asked === undefined || typeof asked === "string")
  );
}

export function missingReports(round: Round): Reviewer[] {
  return round.reviewers.filter((reviewer) => round.reports[reviewer] === undefined);
}

export function roundPassed(round: Round): boolean {
  return round.reviewers.every((reviewer) => {
    const report = round.reports[reviewer];
    return report !== undefined && parseReport(report).verdict === "pass";
  });
}

function roundLine(round: Round): string {
  const verdicts = round.reviewers.map((reviewer) => {
    const text = round.reports[reviewer];
    if (text === undefined) return `${reviewer} not recorded`;
    const report = parseReport(text);
    return `${reviewer} ${report.verdict}${findingsLine(report.findings)}`;
  });
  return `- Round ${round.round}, on ${round.head.slice(0, 7)}: ${verdicts.join("; ")}`;
}

/** The parts of a report that outlive the review: what it found and did not see corrected. */
const LEFT_OPEN = ["Findings", "Weak points"];

/** The lines under one heading of a report, or none where the heading is missing or says "none". */
function partOf(report: string, heading: string): string[] {
  const lines = report.replaceAll("\r\n", "\n").split("\n");
  const start = lines.findIndex((line) => line.trim().toLowerCase() === `## ${heading.toLowerCase()}`);
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith("## "));
  const body = (end < 0 ? rest : rest.slice(0, end)).join("\n").trim();
  return body === "" || /^none\.?$/i.test(body) ? [] : body.split("\n");
}

/**
 * The lines of the work's `Review` section: every round in one line, and what the last round left open in the
 * reviewers' words. The reports themselves stay in git's folder. `root` is the repository's folder, which a reviewer
 * may have written before a path: the work's file is committed, and a path of one machine has no place in it. Where
 * anyone can read the repository, what the security reviewer left open is a way in for whoever reads it: the work's
 * file says that there is something, and the report stays on the machine.
 */
export function reviewSection(rounds: Round[], root = "", anyoneReads = false): string[] {
  const last = rounds.at(-1);
  if (last === undefined) return ["None."];
  const fromRoot = (line: string): string => withoutRoot(line, root);
  // Quoted, so that nothing in a report is a heading of the work's file.
  const open = last.reviewers.flatMap((reviewer) => {
    const report = last.reports[reviewer] ?? "";
    if (anyoneReads && reviewer === "security-reviewer") {
      if (LEFT_OPEN.every((heading) => partOf(report, heading).length === 0)) return [];
      return [
        "",
        `**${reviewer}**: what it left open is not written here, since anyone can read this repository (\`public\` in \`honsha.json\`). Its report is on the machine that made the review, in the plugin's folder inside git's own.`,
      ];
    }
    return LEFT_OPEN.flatMap((heading) => {
      const part = partOf(report, heading);
      if (part.length === 0) return [];
      // Laid out before it is quoted, as an assessor's report is: the project's format check reads the work's file.
      const quoted = laidOut(part.join("\n"))
        .split("\n")
        .map((line) => `> ${fromRoot(line)}`.trimEnd());
      return ["", `**${reviewer}**, ${heading.toLowerCase()}:`, "", ...quoted];
    });
  });
  return [
    ...rounds.map(roundLine),
    "",
    ...(open.length === 0
      ? ["The last round left nothing open."]
      : ["What the last round left open, in the reviewers' words:", ...open]),
  ];
}

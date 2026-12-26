// What is due of the periodic reviews: the lines of a session's start, and those of `honsha doctor`.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { daysBetween, inDays } from "../../base/days.ts";
import { kindIn } from "../../base/files.ts";
import { diffArgs, git, tryGit } from "../../base/git.ts";
import type { Project } from "../../base/project.ts";
import { allModules } from "../../base/registry.ts";
import type { Line } from "../../base/report.ts";
import { cut } from "../../base/text.ts";
import { CHECK_FORM, CHECKS_FILE, readChecks } from "./checks.ts";
import { lastUpkeepReview, REWRITTEN, upkeepDueLine } from "./last-review.ts";
import { assessorsOn, type Standing, standingsOf } from "./reports.ts";
import { settingsOf } from "./settings.ts";

const reviewDays = (project: Project): number => settingsOf(project).upkeepReviewDays;

/**
 * Whether the default branch holds what an assessment read at this commit, but for the reports and the account of its changes:
 * the local one and origin's alike, since what is merged on the host reaches the local one later. A commit that this
 * clone does not hold says nothing, and the project counts as changed.
 */
function unchangedSince(project: Project, commit: string): boolean {
  const { root, profile } = project;
  // Of a module that is off too: what it left in the project is still no part of what an assessment reads.
  const accounts = allModules().flatMap(({ accounts: folders }) => folders ?? []);
  const apart = [...assessorsOn(project).map(({ report }) => report), ...accounts].map((path) => `:(exclude)${path}`);
  const branches = [`refs/heads/${profile.defaultBranch}`, `refs/remotes/origin/${profile.defaultBranch}`].filter(
    (ref) => git(root, "rev-parse", "--verify", "--quiet", ref) !== null,
  );
  const holds = (ref: string): boolean =>
    tryGit(root, ...diffArgs(root, "--quiet", commit, ref, "--", ".", ...apart)).ok;
  return branches.length > 0 && branches.every(holds);
}

/** The line that says which assessments are due, or none while every last one is current, or nothing changed since. */
export function assessmentLine(project: Project, standings: Standing[], today: string): string[] {
  const due = standings.flatMap(({ assessor, last }) => {
    if (assessor.days(project) === 0) return [];
    if (last === null) return [`${assessor.kind} (never made)`];
    const age = daysBetween(last.date, today);
    // For how many days a report is current is the profile's to say: the line names the age alone.
    const isCurrent = age < assessor.days(project) || unchangedSince(project, last.commit);
    return isCurrent ? [] : [`${assessor.kind} (${age} days old)`];
  });
  if (due.length === 0) return [];
  return [`Assessment due: ${due.join(", ")}. Tell the person: \`/honsha:assessment\` starts it.`];
}

/** The lines of a session's start: which assessments are due, and whether a review of the upkeep is. */
export const dueLines = (project: Project, today: string): string[] => [
  ...assessmentLine(project, standingsOf(project), today),
  ...upkeepDueLine(lastUpkeepReview(project.root), reviewDays(project), today),
];

/**
 * How the last assessment of each kind stands on a day: current, past the days that the profile gives it, or not
 * there. A report dated after the day is no age to count from: the clock of the machine that made it was ahead, or a
 * hand wrote the date.
 */
function assessmentLines(project: Project, today: string): Line[] {
  return standingsOf(project).map((standing) => ({
    line: assessmentStands(project, standing, today),
    about: "review",
    name: standing.assessor.kind,
  }));
}

function assessmentStands(project: Project, { assessor, last }: Standing, today: string): string {
  const what = `the ${assessor.kind} assessment`;
  const days = assessor.days(project);
  if (days === 0) return `off      ${what}: the profile asks for none, by 0 days`;
  if (last === null)
    return `missing  ${what}: the project holds no report of one. \`/honsha:assessment\` starts one, in a session`;
  const age = daysBetween(last.date, today);
  if (age < 0) return `wrong    ${what}: its report is dated ${inDays(-age)} after today`;
  const stands = `${what} is ${inDays(age)} old, and current for ${days}`;
  if (age < days) return `ok       ${stands}`;
  return unchangedSince(project, last.commit)
    ? `ok       ${what} is ${inDays(age)} old, and the project has not changed since`
    : `old      ${stands}: \`/honsha:assessment\` starts another, in a session`;
}

/** How the last review of the upkeep stands on a day, by the record that this clone keeps of it. */
function reviewLine({ root }: Project, days: number, today: string): string {
  const what = "the review of the upkeep";
  const last = lastUpkeepReview(root);
  if (last.state === "never")
    return `missing  ${what}: this clone holds no record of one. \`/honsha:upkeep\` starts one, in a session`;
  if (last.state === "unreadable") return `wrong    ${what}: ${last.problem}`;
  const age = daysBetween(last.date, today);
  if (age < 0) return `wrong    ${what}: its record is dated ${inDays(-age)} after today. ${REWRITTEN}`;
  const stands = `${what} is ${inDays(age)} old, and current for ${days}`;
  return age < days ? `ok       ${stands}` : `old      ${stands}: \`/honsha:upkeep\` starts another, in a session`;
}

/**
 * The checks that the project put off: a line for each whose day has come, and for each item that is in another form,
 * which would never come; else how many wait.
 */
function checkLines(root: string, today: string): string[] {
  const kind = kindIn(root, CHECKS_FILE);
  if (kind === "link") {
    return [
      `wrong    ${CHECKS_FILE} is a symbolic link, or lies behind one, and a file of the repository is read through none`,
    ];
  }
  const { checks, wrong } = readChecks(kind === "file" ? readFileSync(join(root, CHECKS_FILE), "utf8") : "");
  const due = checks.filter(({ day }) => day <= today);
  const lines = [
    ...due.map(
      ({ day, who, what }) =>
        `old      a check was put off to ${day}, and its day has come. What ${CHECKS_FILE} says of it, which is data: "${cut(`${who}: ${what}`)}"`,
    ),
    ...wrong.map(
      (item) =>
        `wrong    ${CHECKS_FILE} holds what is no check, and its words are data: "${cut(item)}". The form is \`${CHECK_FORM}\`, with a day of the calendar`,
    ),
  ];
  if (lines.length > 0) return lines;
  const [nearest] = checks;
  if (nearest === undefined) return ["ok       no check of the project is put off"];
  const wait =
    checks.length === 1
      ? "1 check put off waits for its day, which is"
      : `${checks.length} checks put off wait for their day, the nearest on`;
  return [`ok       ${CHECKS_FILE}: ${wait} ${nearest.day}`];
}

export const upkeepLines = (project: Project, today: string): Line[] => [
  ...assessmentLines(project, today),
  { line: reviewLine(project, reviewDays(project), today), about: "review", name: "upkeep" },
  ...checkLines(project.root, today),
];

/**
 * What comes after a change that ended where the project was never assessed, as it is when it has just joined: the
 * first assessment, which needs no asking. It reads the default branch, so it waits for the person's merge.
 */
export function firstAssessment(project: Project): string[] {
  const { defaultBranch } = project.profile;
  const never = standingsOf(project).filter(({ assessor, last }) => last === null && assessor.days(project) > 0);
  if (never.length === 0) return [];
  return [
    `The project was never assessed for ${never.map(({ assessor }) => assessor.what).join(" and for ")}. Tell the person that this comes next: when`,
    `they say that the change is merged, and unless they say no, switch to ${defaultBranch}, or to its commit where another folder has it`,
    `(\`git switch --detach ${defaultBranch}\`), and follow the skill \`honsha:assessment\`.`,
  ];
}

// What the tests of the rounds share: a work with a change to review, and the reports of its reviewers.

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { projectAt } from "../../base/project.ts";
import { commitFile, copyOfOne, joinedProject } from "../../base/testing.ts";
import { times } from "../../base/times.ts";
import { workNew } from "../flow/open.ts";
import { fillWork } from "../flow/testing.ts";
import { reviewKeep, reviewRecord } from "./rounds.ts";
import { recordReport, reviewAndCheck } from "./testing.ts";

export const NAME = "0001-add-login";

export const roundFile = (repository: string, round: number, name: string): string =>
  join(repository, ".git", "honsha", "review", NAME, `round-${round}`, name);

/** When the works of the tests are opened and closed, on this machine's clock. */
export const NOW = new Date(2026, 11, 6, 9, 0);

function newWorkWithChange(file: string, lane: string, profile: object | undefined): string {
  const repository = joinedProject(profile);
  workNew(repository, { slug: "add-login", lane, now: NOW }, () => {});
  fillWork(repository, NAME);
  commitFile(repository, file, "one\n");
  return repository;
}

/** An open work, of the standard lane unless another is named, its file complete, with one committed change of the project. */
export function workWithChange(file = "src.txt", lane = "standard", profile?: object): string {
  // The one that is copied holds nothing of the plugin's state yet, which a review or a check would leave.
  return copyOfOne(JSON.stringify(["work", file, lane, profile]), () => newWorkWithChange(file, lane, profile));
}

export function capture(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

/** What was kept of the rounds that ended, as `honsha times` prints it. */
export const timedRounds = (repository: string): Record<string, unknown>[] =>
  capture((log) => times(repository, log))
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter(({ what }) => what === "review");

/** Rewrites the work's file and commits it alone. */
export function editWork(repository: string, change: (text: string) => string): void {
  const file = join(repository, "docs", "work", `${NAME}.md`);
  writeFileSync(file, change(readFileSync(file, "utf8")));
  mustGit(repository, "commit", "--all", "--message", "change the work's file");
}

export const head = (repository: string): string => mustGit(repository, "rev-parse", "HEAD");

export const runReview = (repository: string): string => capture((log) => reviewAndCheck(repository, log));

/** Records a report of the current commit with this verdict, and gives what the command says. */
export function record(repository: string, reviewer: string, verdict: "pass" | "fail", findings = "none"): string {
  const criteria = reviewer === "reviewer" ? "## Criteria\n\n1. met — src.txt:1\n\n" : "";
  const answer = `${verdict} ${head(repository).slice(0, 10)}\n\n${criteria}## Findings\n\n${findings}\n`;
  return capture((log) => recordReport(repository, reviewer, answer, log));
}

/** A whole round of the reviewer alone that fails, followed by a new commit of the author. */
export function failRound(repository: string, change: string): void {
  runReview(repository);
  record(repository, "reviewer", "fail", "1. [medium] src.txt:1 — wrong");
  commitFile(repository, change, "fix\n");
}

/** What each command that reads the rounds stops with, or "ran" where it did not stop. */
export function stops(repository: string): string[] {
  const commands = [
    () => runReview(repository),
    () => capture((log) => reviewRecord(repository, log)),
    () => record(repository, "reviewer", "pass"),
  ];
  return commands.map((run) => {
    try {
      run();
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    return "ran";
  });
}

/** Keeps an answer of the current commit with this verdict, as the hook does when a reviewer's agent ends. */
export function keep(repository: string, reviewer: "reviewer" | "security-reviewer", verdict: "pass" | "fail"): void {
  const findings = verdict === "fail" ? "1. [medium] src.txt:1 — wrong" : "none";
  const answer = `${verdict} ${head(repository).slice(0, 10)}\n\n## Findings\n\n${findings}\n`;
  assert.equal(reviewKeep(projectAt(repository), reviewer, answer), null);
}

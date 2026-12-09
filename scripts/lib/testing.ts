// What the tests share: a home of their own, git kept apart from the host's own configuration, repositories in
// temporary folders, and a hub of their own.

import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { workClose } from "../commands/work.ts";
import { mustGit } from "./git.ts";
import { HUB_FILE, writeHub } from "./hub.ts";
import { homeFolder } from "./paths.ts";
import { awaitWord, personWrote } from "./project.ts";
import { GITLEAKS, OSV, toolVersion } from "./scan.ts";

export { mustGit, tryGit } from "./git.ts";

const made: string[] = [];

export function temporaryFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "honsha-test-"));
  made.push(folder);
  return folder;
}

// A file of tests is a process of its own, and at its end it removes the folders that it made. One that the host
// still holds is left there: it is no reason for a file of tests to fail.
process.on("exit", () => {
  for (const folder of made) {
    try {
      rmSync(folder, { recursive: true, force: true });
    } catch {
      // Left where it is.
    }
  }
});

// Every test that takes anything from this file runs with a home of its own, an empty folder, and so does every
// command and hook that it starts: no test reads or writes what the plugin keeps on the machine of whoever runs it,
// and none finds a hub that it did not place.
const HOME = temporaryFolder();
Object.assign(process.env, { HOME, USERPROFILE: HOME });

/** Makes an empty hub and names it as the hub of a home: the tests' own, where none is given. Gives the hub's folder. */
export function placeHub(home = homeFolder()): string {
  const hub = temporaryFolder();
  writeHub(home, hub);
  return hub;
}

/** Has the tests' home name no hub, as a machine where `honsha hub` never ran. */
export function removeHub(): void {
  rmSync(join(homeFolder(), HUB_FILE), { force: true });
}

/** For the tests that run gitleaks itself: they are skipped on a machine that does not have it. */
export const withGitleaks = { skip: toolVersion(GITLEAKS) === null ? "gitleaks is not installed" : false };

/** For the tests that run OSV-Scanner itself: they are skipped on a machine that does not have it. */
export const withOsv = { skip: toolVersion(OSV) === null ? "osv-scanner is not installed" : false };

/** A token in the form that gitleaks knows, made anew at each run: no file here holds what a scan would find. */
export function madeUpToken(): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const body = [...randomBytes(36)].map((byte) => letters[byte % letters.length]).join("");
  return ["ghp", body].join("_");
}

/** Makes every git that the tests start, directly or through the code under test, ignore the host's configuration. */
export function isolateGit(): void {
  const noConfiguration = join(temporaryFolder(), "gitconfig");
  writeFileSync(noConfiguration, "");
  Object.assign(process.env, {
    GIT_CONFIG_GLOBAL: noConfiguration,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "test",
    GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_NAME: "test",
    GIT_COMMITTER_EMAIL: "test@example.invalid",
  });
}

export function temporaryRepository(): string {
  const folder = temporaryFolder();
  mustGit(folder, "init", "--initial-branch", "main");
  return folder;
}

export function commitFile(repository: string, name: string, content: string): void {
  mkdirSync(dirname(join(repository, name)), { recursive: true });
  writeFileSync(join(repository, name), content);
  mustGit(repository, "add", name);
  mustGit(repository, "commit", "--message", `chore: add ${name}`);
}

/** A command of a profile's `verify` that passes on every host. */
const PASSES = 'node -e "process.exit(0)"';

/** A repository that has joined, with one commit on `main`. */
export function joinedProject(profile: object = { verify: [PASSES] }): string {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", `${JSON.stringify(profile)}\n`);
  return repository;
}

/** The person's word on the commit that a repository is on, as the hook of their message leaves it once the commit was ready for them. */
function personAnswers(repository: string): void {
  awaitWord(repository, mustGit(repository, "rev-parse", "HEAD"));
  personWrote(repository);
}

/** `honsha work close`, on the person's yes to the commit that the repository is on. */
export const closeOnYes: typeof workClose = (repository, ...rest) => {
  personAnswers(repository);
  workClose(repository, ...rest);
};

/** Writes in a work's file, as the template gave it, all that a session and a person write, and commits everything. */
export function fillWork(repository: string, name: string): void {
  const file = join(repository, "docs", "work", `${name}.md`);
  const text = readFileSync(file, "utf8")
    .replace("> <the person's request, in their words>", "> Do it.")
    .replace("- <what the work changes>", "- one file")
    .replace("- <what it leaves alone, though a reader could expect otherwise>", "- the rest")
    .replace(/^1\. <.*>$/m, "1. It is done.")
    .replace(/^<standard: .*>$/m, "One step.")
    .replace(/^Approved: <.*>$/m, 'Approved: "ok" (2026-12-06)')
    .replace(/^<what is true now.*>$/m, "It is done.")
    .replace(/^<what departed.*>$/m, "none")
    .replace(/^<what is not done.*>$/m, "nothing");
  writeFileSync(file, text);
  mustGit(repository, "add", "--all");
  mustGit(repository, "commit", "--message", "docs(work): fill the work's file in");
}

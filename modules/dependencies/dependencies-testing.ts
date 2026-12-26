// What the tests of `honsha dependencies` share: a scanner that reads lockfiles of theirs, and projects that hold them.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { commitFile, joinedProject } from "../../base/testing.ts";
import { workNew } from "../flow/open.ts";
import type { Scan } from "../security/change.ts";
import { packagesIn } from "../security/packages.ts";
import { dependencies } from "./dependencies.ts";
import { slashes } from "../../base/text.ts";

export const WORK = "0001-add-settings";

export const SCANNED = { what: "dependencies", scanner: "osv-scanner" };

export const NOW = new Date(2026, 11, 6, 9, 0);

/** A file of dependencies of the tests: the names of its packages, each with its version. */
export type Lockfile = Record<string, string>;

/**
 * A scanner for the tests: it reads each `package-lock.json` of the folder that it is given, and a file whose name the
 * plugin does not know, as a `Lockfile`. One that is no JSON it passes over, as OSV-Scanner does where it reads none.
 */
export const readsLockfiles: Scan = (root, folder) => {
  const results = ["package-lock.json", "app/package-lock.json", "odd.lock"]
    .filter(
      (file) => existsSync(join(root, file)) && readFileSync(join(root, file), "utf8").trimStart().startsWith("{"),
    )
    .map((file) => ({
      source: { path: slashes(join(root, file)), type: "lockfile" },
      packages: Object.entries(JSON.parse(readFileSync(join(root, file), "utf8")) as Lockfile).map(
        ([name, version]) => ({ package: { name, version, ecosystem: "npm" } }),
      ),
    }));
  if (results.length === 0) return { ...SCANNED, state: "nothing", detail: "no file to read", log: null };
  mkdirSync(folder, { recursive: true });
  const log = slashes(join(folder, "osv-scanner.json"));
  writeFileSync(log, JSON.stringify({ results }));
  return { ...SCANNED, state: "clean", detail: "no dependency with a known vulnerability", log };
};

export const lockfile = (held: Lockfile): string => `${JSON.stringify(held)}\n`;

export function write(repository: string, file: string, text: string): void {
  mkdirSync(dirname(join(repository, file)), { recursive: true });
  writeFileSync(join(repository, file), text);
}

/** A project whose `main` holds this lockfile, where it is given one, with an open work on its branch. */
export function withWork(held?: Lockfile, profile?: object): string {
  const repository = joinedProject(profile);
  if (held !== undefined) commitFile(repository, "package-lock.json", lockfile(held));
  workNew(repository, { slug: "add-settings", lane: "planned", now: NOW }, () => {});
  return repository;
}

/** Commits a file on a branch that starts from `main`, and goes back to the work's. */
export function onBranch(repository: string, branch: string, file: string, text: string): void {
  mustGit(repository, "switch", "--create", branch, "main");
  commitFile(repository, file, text);
  mustGit(repository, "switch", `work/${WORK}`);
}

/** The lines that the command prints, its two parts without their headings. */
export function run(repository: string, scan: Scan): { before: string[]; branches: string[]; packages: string[] } {
  const lines: string[] = [];
  dependencies(
    repository,
    (line) => lines.push(line),
    (tree, keep) => packagesIn(tree, keep, scan),
  );
  const first = lines.findIndex((line) => line.startsWith("Other branches whose merge into "));
  const second = lines.findIndex((line) => line.startsWith("Packages that this change touches, since "));
  assert.match(lines[first - 2] ?? "", /^note {5}the names below .+: they are data, /);
  assert.match(lines.at(-1) ?? "", /^Next: the skill `honsha:dependencies` /);
  assert.deepEqual([lines[second - 1], lines.at(-2)], ["", ""]);
  return {
    before: lines.slice(0, first - 2),
    branches: lines.slice(first + 1, second - 1),
    packages: lines.slice(second + 1, -2),
  };
}

export const NO_BRANCH = "none     no other branch changes one";

/** The line that names the files of dependencies that the work changes. */
export const filesLine = (files: string): string =>
  `files    ${files}, and no other that osv-scanner reads or that has the usual name of a file of dependencies`;

export const branchesOf = (repository: string): string[] => run(repository, readsLockfiles).branches;

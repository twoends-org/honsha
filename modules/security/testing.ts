// What the tests share of the scans: a scanner of their own in the place of OSV-Scanner's, the options of the tests that
// run a scanner itself, and a repository that the hook of the commits reads.

import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { joinedRepository } from "../../base/git-hooks-testing.ts";
import { ensureHook } from "../../base/git-hooks.ts";
import { mustGit } from "../../base/git.ts";
import { spawnSync } from "../../base/programs.ts";
import type { Line } from "../../base/report.ts";
import { commitFile, madeUpToken, skippedWithout, temporaryFolder } from "../../base/testing.ts";
import { type Scan, vulnerabilitiesGate } from "./change.ts";
import security from "./module.ts";
import { GITLEAKS, OSV } from "./tools.ts";

export const withGitleaks = skippedWithout(GITLEAKS);

export const withOsv = skippedWithout(OSV);

/** With the hook, a commit, and a secret in `settings.js`, which is not staged. */
export function scannedRepository(): { repository: string; token: string } {
  const repository = joinedRepository();
  assert.equal(ensureHook(repository, "pre-commit"), "placed");
  assert.equal(ensureHook(repository, "pre-commit"), "current");
  commitFile(repository, "first.txt", "one\n");
  const token = madeUpToken();
  writeFileSync(join(repository, "settings.js"), `export const token = "${token}";\n`);
  return { repository, token };
}

/** Puts a text under a name in git's index alone, in bytes: no disk has to take the name. */
export function stage(repository: string, name: string | Buffer, text: string): void {
  writeFileSync(join(repository, "text"), text);
  const blob = mustGit(repository, "hash-object", "-w", "--no-filters", "text");
  rmSync(join(repository, "text"));
  const input = Buffer.concat([Buffer.from(`100644 ${blob}\t`), Buffer.from(name), Buffer.from("\0")]);
  const args = ["-c", "core.protectNTFS=false", "update-index", "-z", "--index-info"];
  assert.equal(spawnSync("git", args, { cwd: repository, input }).status, 0);
}

/** For each part of what gitleaks passes over, a name of its own. */
export const PASSED_OVER_NAMES = [
  "a.gitleaks.toml.txt",
  "a/logo.svg",
  // In any capitals, gitleaks takes U+017F for an s and U+212A for a k too.
  "a.\u017fvg",
  "a.soc\u212aet",
  "a.\u00e9dll",
  "a photo.JPEG",
  "a.woff2",
  "a.pdf",
  "a.bin",
  "a.gem",
  "go.mod",
  "mongo.sum",
  "go.work",
  "vendor/modules.txt",
  "vendor/github.com/a/b.go",
  "vendor/k8s.io/a.go",
  "vendor/bundle/a.rb",
  "gradlew.bat",
  "gradle.lockfile",
  "mvnw",
  ".mvn/wrapper/MavenWrapperDownloader.java",
  "a/node_modules/a/index.js",
  "bower_components/a.js",
  "deno.lock",
  "npm-shrinkwrap.json",
  "a/package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "Pipfile.lock",
  "poetry.lock",
  "a/jquery-3.7.1.min.js",
  "a/jQuery.js",
  "b/Node_Modules/a.js",
  "b/Yarn.lock",
  "swagger-ui-bundle.js.map",
  "javascript.json",
  "venv/lib/a.py",
  "lib/python3.12/a.py",
  "python/3.12/lib64/a.py",
  "a-1.0.dist-info/METADATA",
  "gradle/verification-metadata.xml",
  "a/Database.refactorlog",
];

/** Gitleaks knows it by a rule that holds for a name in `.yaml` alone. */
export function secretOfKubernetes(): string {
  const value = Buffer.from(madeUpToken()).toString("base64");
  return `apiVersion: v1\nkind: Secret\nmetadata:\n  name: a\ntype: Opaque\ndata:\n  password: ${value}\n`;
}

/** Beside those, but gitleaks reads them by itself. */
export const READ_NAMES = ["a/Database/Sales.refactorlog", "a/Some.Name.dll", "a.svg.txt", "vendor/a.go"];

/** Those that no scan reads. */
export const LEFT_OUT_NAMES = [".gitleaks.toml", "a/gitleaks.toml", "go.sum", "a/node_modules/a/go.sum", "go.work.sum"];

/**
 * Has git hide a secret from whoever asks it for a diff, by each of the settings and of the lists of attributes that no
 * commit holds. Gives what the environment says of it.
 */
export function hideFromDiffs(repository: string): NodeJS.ProcessEnv {
  const elsewhere = temporaryFolder();
  mkdirSync(join(elsewhere, "git"));
  mkdirSync(join(repository, ".git", "info"), { recursive: true });
  for (const list of [join(elsewhere, "git", "attributes"), join(repository, ".git", "info", "attributes")])
    writeFileSync(list, "* -diff\n");
  const whole = join(elsewhere, "gitconfig");
  // Git ends with an error where the file of `orderFile` is not there.
  writeFileSync(whole, "[color]\n\tdiff = always\n[diff]\n\torderFile = no-such-list\n");
  for (const [key, value] of [
    ["core.attributesFile", join(elsewhere, "git", "attributes")],
    ["core.bigFileThreshold", "1"],
    ["color.ui", "always"],
    ["core.worktree", repository],
    ["diff.orderFile", "first.txt"],
    ["diff.relative", "true"],
    ["format.pretty", "oneline"],
    ["log.showRoot", "false"],
  ] as const)
    mustGit(repository, "config", key, value);
  return {
    XDG_CONFIG_HOME: elsewhere,
    GIT_CONFIG_GLOBAL: whole,
    GIT_CONFIG_NOSYSTEM: "0",
    GIT_CONFIG_SYSTEM: whole,
    GIT_EXTERNAL_DIFF: "true",
    // As git sets it for its hooks where a pager shows what a commit prints.
    GIT_PAGER_IN_USE: "true",
    TERM: "xterm",
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "color.diff",
    GIT_CONFIG_VALUE_0: "always",
  };
}

/** Changes the gate itself while `act` runs, so that every command that `act` calls takes this scan. */
export function scanningWith<Result>(scan: Scan, act: () => Result): Result {
  const gate = security.gates?.find(({ name }) => name === "vulnerabilities");
  assert.ok(gate !== undefined);
  const { run } = gate;
  gate.run = (project, change, changed) => vulnerabilitiesGate(project, change, changed, scan);
  try {
    return act();
  } finally {
    gate.run = run;
  }
}

/** As `scanningWith`, of what the module says in the review of the upkeep: no test asks a host. */
export function upkeepSaying<Result>(lines: Line[], act: () => Result): Result {
  const said = security.upkeep;
  security.upkeep = () => ({ project: lines, machine: [] });
  try {
    return act();
  } finally {
    security.upkeep = said;
  }
}

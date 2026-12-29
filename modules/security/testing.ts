// What the tests share of the scans: a scanner of their own in the place of OSV-Scanner's, the options of the tests that
// run a scanner itself, and a repository that the hook of the commits reads.

import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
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
export function stage(repository: string, name: string | Buffer, text: string | Buffer): void {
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

/** Gitleaks knows it only as a word by itself, and where few of its letters come back: so none does. */
function madeUpKey(): string {
  const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"];
  return ["AK", "IA", ...Array.from({ length: 16 }, () => letters.splice(randomInt(letters.length), 1)[0])].join("");
}

const utf16le = (text: string): Buffer => Buffer.from(text, "utf16le");
const utf16be = (text: string): Buffer => utf16le(text).swap16();

const file = (...parts: (string | Buffer)[]): Buffer => Buffer.concat(parts.map((part) => Buffer.from(part)));

const textWith = (token: string): string => `token = "${token}"\r\nlast = 1\r\n`;

/** Files where one match holds two values, of which gitleaks hides one. */
export const pairedValues = (one: string, other: string): { name: string; now: string }[] => [
  { name: "paired.yaml", now: `data:\n  one: ${one}\n  two: ${other}\nkind: Secret\n` },
  { name: "paired.sh", now: `curl -u "a:${one}" -H "Authorization: Bearer ${other}" https://example.com\n` },
];

/** A rule that takes more than the value and its name, and a text where it does so twice: over two lines, and in one. */
export const NAMED_VALUES = {
  rule: String.raw`[[rules]]
id = "named"
regex = '(?:more\s+|1; )key = "([a-z]+)"'
`,
  text: 'more\r\nkey = "letters"\r\nx = 1; key = "others"\r\n',
};

/** Files whose text gitleaks does not see by itself: each holds a secret, the token or a key. */
export function hiddenTexts(token: string): { name: string; before?: Buffer; now: Buffer }[] {
  const text = textWith(token);
  const long = "a line\n".repeat(2000);
  const binary = Buffer.from("MZ\0\0\0\u0001\u0002\n");
  return [
    { name: "low.env", now: file(Buffer.of(0xff, 0xfe), utf16le(text)) },
    { name: "a b/b/high.env", now: file(Buffer.of(0xfe, 0xff), utf16be(text)) },
    { name: "unmarked low.env", now: utf16le(text) },
    { name: "unmarked high.env", now: utf16be(text) },
    { name: "unended low.env", now: utf16le(`${text}}`) },
    { name: "changed.env", before: utf16le("a = 1\n"), now: utf16le(text) },
    { name: "a/yarn.lock", now: utf16le(text) },
    // Gitleaks knows a value there by two other lines, with no more than 200 signs between them.
    { name: "near.yaml", now: utf16le(`data:\r\n  a: ${token.slice(4)}\r\nkind: Secret\r\n`) },
    { name: "far.yaml", now: utf16le(`kind: Secret\r\n${"a:\r\n".repeat(48)}data:\r\n  a: ${token.slice(4)}\r\n`) },
    { name: "program", now: file("MZ\0\0\0\n", utf16le(text)) },
    // As the PowerShell of Windows adds a line, by `>>`, to a file that another program writes.
    { name: "added.env", now: file("a = 1\n", utf16le(text)) },
    { name: "beside.env", now: file(text, utf16le("a=1\r\n")) },
    { name: "after.env", now: file("a = 1\n", utf16le("\u043a\r\n"), text) },
    { name: "drawn.env", now: file(utf16le("a\u2500\r\n"), text) },
    { name: "long low.env", now: file(long, utf16le(text)) },
    { name: "long high.env", now: file(long, utf16be(text)) },
    // Where a line of one kind has no end, one of another begins there.
    { name: "to low.env", now: file(`id = ${madeUpKey()}`, utf16le("NAME=1\r\n")) },
    { name: "to high.env", now: file(`id = ${madeUpKey()}`, utf16be("NAME=1\r\n")) },
    { name: "long to low.env", now: file(long, `id = ${madeUpKey()}`, utf16le("NAME=1\r\n")) },
    { name: "long to few.env", now: file(long, `id = ${madeUpKey()}`, utf16le("a=1\r\n")) },
    { name: "from low.env", now: file("a=1", utf16le(`${madeUpKey()}\r\n`)) },
    { name: "from high.env", now: file("a=1", utf16be(`${madeUpKey()}\r\n`)) },
    { name: "from one to high.env", now: file("1", utf16be(`${madeUpKey()}\r\n`)) },
    { name: "low then.env", now: file(utf16le(`id = ${madeUpKey()}`), "NAME=1\n") },
    { name: "high then.env", now: file(utf16be(`id = ${madeUpKey()}`), "NAME=1\n") },
    { name: "then after low.env", now: file(utf16le("a=1"), `${madeUpKey()}\n`) },
    { name: "then after high.env", now: file(utf16be("a=1"), `${madeUpKey()}\n`) },
    // The low byte of the sign beside the key is a NUL.
    { name: "low to wide.env", now: utf16le(`id = ${madeUpKey()}\u4e00`) },
    { name: "wide to high.env", now: utf16be(`\u4e00${madeUpKey()}`) },
    { name: "parted by one.env", now: file(`a=1\0${madeUpKey()}\0b=1\n`) },
    { name: 'a "b" b/converted.env', before: utf16le(text), now: file(text) },
    { name: "replaced.js", before: binary, now: file(`\u0001${"x".repeat(9000)}\0\0\0\n${text}`) },
    { name: "short.env", before: binary, now: file(text.split("\r\n", 1).join("")) },
  ];
}

/** What is no text, and what no scan reads. */
export const leftUnread = (token: string): { name: string; before?: Buffer; now: Buffer | null }[] => [
  { name: "a.exe", now: file(`MZ\0\0\0\n\u0001\0${textWith(token)}`) },
  { name: "late.dat", now: file("a line\n".repeat(1000), `\0\0\0\n${textWith(token)}`) },
  { name: "go.sum", now: utf16le(textWith(token)) },
  { name: "long/go.sum", now: file("a line\n".repeat(2000), utf16le(textWith(token))) },
  { name: "gone.env", before: utf16le(textWith(token)), now: null },
];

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

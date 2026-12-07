import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { isolateGit, mustGit, placeHub, removeHub, temporaryFolder, temporaryRepository } from "../lib/testing.ts";
import { parseProfile } from "../lib/profile.ts";
import { init } from "./init.ts";

isolateGit();

function runInit(folder: string): string[] {
  const lines: string[] = [];
  init(folder, (line) => lines.push(line));
  return lines;
}

test("it writes the profile, the documents and the guard", () => {
  const repository = temporaryRepository();
  const lines = runInit(repository);
  // What it wrote is the change of the project's first work, and it says how that work is opened.
  assert.match(lines.join("\n"), /Open it with `honsha work new join-honsha --lane quick`/);
  assert.doesNotMatch(runInit(repository).join("\n"), /Next/);
  assert.deepEqual(parseProfile(readFileSync(join(repository, "honsha.json"), "utf8")).defaultBranch, "main");
  for (const name of ["vision.md", "architecture.md", "conventions.md", "data-model.md"]) {
    assert.ok(existsSync(join(repository, "docs", "project", name)), name);
  }
  for (const hook of ["pre-push", "commit-msg"]) assert.ok(existsSync(join(repository, ".git", "hooks", hook)), hook);
  assert.ok(lines.includes("created  the pre-push guard") && lines.includes("created  the commit check"));
});

test("run again, it changes nothing that the project wrote", () => {
  const repository = temporaryRepository();
  runInit(repository);
  writeFileSync(join(repository, "honsha.json"), '{"language": "it"}\n');
  writeFileSync(join(repository, "docs", "project", "vision.md"), "# Vision\n\nOurs.\n");
  const lines = runInit(repository);
  assert.equal(readFileSync(join(repository, "honsha.json"), "utf8"), '{"language": "it"}\n');
  assert.equal(readFileSync(join(repository, "docs", "project", "vision.md"), "utf8"), "# Vision\n\nOurs.\n");
  assert.equal(lines.filter((line) => line.startsWith("created")).length, 0);
});

test("it reads the provider and the default branch from the repository", () => {
  const repository = temporaryRepository();
  mustGit(repository, "remote", "add", "origin", "git@github.com:example/example.git");
  mustGit(repository, "switch", "--create", "trunk");
  runInit(repository);
  const profile = parseProfile(readFileSync(join(repository, "honsha.json"), "utf8"));
  assert.equal(profile.provider, "github");
  assert.equal(profile.defaultBranch, "trunk");
});

/** The provider that a new profile takes from the address of `origin`. */
function providerOf(address: string): string {
  const repository = temporaryRepository();
  mustGit(repository, "remote", "add", "origin", address);
  runInit(repository);
  return parseProfile(readFileSync(join(repository, "honsha.json"), "utf8")).provider;
}

test("a GitHub Enterprise server is GitHub, and a host that is not GitHub is another", () => {
  assert.equal(providerOf("https://github.example.com/team/project.git"), "github");
  assert.equal(providerOf("git@gitlab.com:example/project.git"), "other");
});

test("from a folder inside the repository it joins the whole repository", () => {
  const repository = temporaryRepository();
  const inside = join(repository, "src");
  mkdirSync(inside);
  runInit(inside);
  assert.ok(existsSync(join(repository, "honsha.json")));
  assert.ok(!existsSync(join(inside, "honsha.json")));
});

test("it stops at a profile that is wrong, and writes nothing", () => {
  const repository = temporaryRepository();
  writeFileSync(join(repository, "honsha.json"), '{"provider": "gitlab"}');
  assert.throws(() => runInit(repository), /"provider" must be/);
  assert.ok(!existsSync(join(repository, "docs")));
});

test("it refuses a folder that is no repository, or is not there", () => {
  assert.throws(() => runInit(temporaryFolder()), /is not in a git repository/);
  assert.throws(() => runInit(join(temporaryFolder(), "missing")), /does not exist/);
});

/** The packs of the profile that it writes in a new repository whose root holds these files. */
function packsWith(files: Record<string, string>): unknown {
  const repository = temporaryRepository();
  for (const [name, text] of Object.entries(files)) writeFileSync(join(repository, name), text);
  runInit(repository);
  return (JSON.parse(readFileSync(join(repository, "honsha.json"), "utf8")) as { packs?: unknown }).packs;
}

test("it names the packs of the machine's hub that the files at the root show", () => {
  placeHub();
  assert.deepEqual(packsWith({}), []);
  assert.deepEqual(packsWith({ "alpha.toml": "name = 1\n" }), ["alpha"]);
  assert.deepEqual(packsWith({ "alpha.toml": "beta = 1\n" }), ["alpha", "beta"]);
  assert.deepEqual(packsWith({ "beta.json": "{}\n" }), ["beta"]);
});

test("on a machine that has no pack it names none, whatever the root holds, and says that it looked for none", () => {
  const skipped = /^skipped {2}the project's packs: this machine has no pack, so none was looked for\. /m;
  removeHub();
  assert.deepEqual(packsWith({ "alpha.toml": "beta = 1\n", "beta.json": "{}\n" }), []);
  const repository = temporaryRepository();
  assert.match(runInit(repository).join("\n"), skipped);
  // Run again it writes no profile, and has nothing to say of the packs.
  assert.doesNotMatch(runInit(repository).join("\n"), skipped);

  // A hub that holds no pack is the same to a repository that joins as no hub.
  placeHub({});
  assert.match(runInit(temporaryRepository()).join("\n"), skipped);

  placeHub();
  assert.doesNotMatch(runInit(temporaryRepository()).join("\n"), skipped);
});

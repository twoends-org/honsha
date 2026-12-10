import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { isolateGit, mustGit, temporaryFolder, temporaryRepository } from "../lib/testing.ts";
import { parseProfile } from "../lib/profile.ts";
import { init, templateDocuments } from "./init.ts";

isolateGit();

function runInit(folder: string, hooks?: "replace" | "integrate"): string[] {
  const lines: string[] = [];
  init(folder, (line) => lines.push(line), hooks);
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
  // Each is its template until someone writes it, and is known as one by the note that opens it.
  assert.deepEqual(templateDocuments(repository), [
    "docs/project/architecture.md",
    "docs/project/conventions.md",
    "docs/project/data-model.md",
    "docs/project/vision.md",
  ]);
  const vision = join(repository, "docs", "project", "vision.md");
  // A formatter that wraps the note anew leaves it the note.
  writeFileSync(
    vision,
    "# Vision\n\n> Replace each placeholder and delete this note once the file holds real\n> content.\n",
  );
  assert.equal(templateDocuments(repository).length, 4);
  // A written document is one whose opening note is gone, whatever it quotes further down.
  writeFileSync(
    vision,
    "# Vision\n\nA library of one function.\n\n> delete this note once the file holds real content\n",
  );
  assert.equal(templateDocuments(repository).length, 3);
  assert.deepEqual(templateDocuments(temporaryRepository()), []);
  for (const hook of ["pre-push", "commit-msg", "pre-commit"]) {
    assert.ok(existsSync(join(repository, ".git", "hooks", hook)), hook);
  }
  for (const title of ["the pre-push guard", "the commit check", "the secret check"]) {
    assert.ok(lines.includes(`created  ${title}`), title);
  }
});

test("where a git hook of the repository's own is in the way it asks, and does what the person chose", () => {
  const repository = temporaryRepository();
  const file = join(repository, ".git", "hooks", "pre-push");
  mkdirSync(join(repository, ".git", "hooks"), { recursive: true });
  writeFileSync(file, "#!/bin/sh\n# uploads the large files\nexit 0\n", { mode: 0o755 });

  const asked = runInit(repository).find((line) => line.includes("the pre-push guard")) ?? "";
  assert.match(asked, /^waiting {2}the pre-push guard: another pre-push hook is there/);
  assert.match(asked, /Ask the person/);
  assert.match(asked, /`honsha init --hooks replace`/);
  assert.match(asked, /`honsha init --hooks integrate`/);
  // It names no file whose lines the person should copy: a hook that holds the plugin's lines is taken for the plugin's.
  assert.doesNotMatch(asked, /templates/);
  assert.equal(readFileSync(file, "utf8"), "#!/bin/sh\n# uploads the large files\nexit 0\n");

  const done = runInit(repository, "integrate").find((line) => line.includes("the pre-push guard")) ?? "";
  assert.match(done, /^created {2}the pre-push guard: .*pre-push\.own/);
  assert.match(readFileSync(`${file}.own`, "utf8"), /uploads the large files/);
  assert.match(readFileSync(file, "utf8"), /# honsha:pre-push/);
  assert.ok(runInit(repository).includes("kept     the pre-push guard"));

  const other = temporaryRepository();
  mkdirSync(join(other, ".git", "hooks"), { recursive: true });
  writeFileSync(join(other, ".git", "hooks", "pre-push"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const replaced = runInit(other, "replace").find((line) => line.includes("the pre-push guard")) ?? "";
  assert.match(replaced, /^replaced the pre-push guard: the pre-push hook that was there is gone/);
  assert.ok(!existsSync(join(other, ".git", "hooks", "pre-push.own")));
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

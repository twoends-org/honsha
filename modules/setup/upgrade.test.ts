import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CONTEXT_LIMIT } from "../../base/context.ts";
import { mustGit } from "../../base/git.ts";
import type { Module } from "../../base/module.ts";
import { FORMAT, parseProfile } from "../../base/profile.ts";
import { allModules } from "../../base/registry.ts";
import { commitFile, isolateGit, joinedProject } from "../../base/testing.ts";
import { doctorLine, startLine, upgrade } from "./upgrade.ts";

isolateGit();

const profileOf = (root: string): string => readFileSync(join(root, "honsha.json"), "utf8");

/** A module that writes the form in a file of its own. */
const keeps = (...forms: number[]): Module => ({
  name: "a-module",
  title: "",
  competences: [],
  without: "",
  steps: forms.map((to) => ({
    to,
    run(root) {
      if (to === 4) throw new Error("the step failed");
      writeFileSync(join(root, "kept.txt"), `${to}\n`);
      return [`kept.txt, to ${to}`];
    },
  })),
});

/** What an upgrade to a form says, or the error that it ends in after what it said. */
function upgraded(root: string, form: number, modules: Module[]): string[] {
  const said: string[] = [];
  try {
    upgrade(root, (line) => said.push(line), modules, form);
  } catch (error) {
    said.push((error as Error).message);
  }
  return said;
}

test("the form of a project is the first where its profile says none, and one that is to come is refused with the way to it", () => {
  assert.equal(parseProfile("{}").format, 1);
  for (const format of [FORMAT + 1, 0, "1", 1.5]) {
    assert.throws(
      () => parseProfile(JSON.stringify({ format })),
      /"format" must be .+ `claude plugin update honsha@honsha`/,
    );
  }
});

test("each form after the first has a step that brings a project to it, and no step is of a form to come", () => {
  const forms = allModules().flatMap(({ steps = [] }) => steps.map(({ to }) => to));
  assert.deepEqual(
    [...new Set(forms)].toSorted((one, other) => one - other),
    Array.from({ length: FORMAT - 1 }, (_, index) => index + 2),
  );
});

test("a session and the doctor are told of a project of an older form, and of no other", () => {
  assert.deepEqual([startLine({ format: FORMAT }), doctorLine({ format: FORMAT })], [[], []]);
  const [line = ""] = startLine({ format: FORMAT - 1 });
  assert.match(line, /`honsha upgrade`/);
  assert.ok(line.length < CONTEXT_LIMIT / 20);
  assert.match(doctorLine({ format: FORMAT - 1 })[0] ?? "", /^old {6}the form of the project's files is \d+, and /);
});

test("an upgrade takes each step in order, writes the form down after each, and keeps the profile's own text", () => {
  const root = joinedProject({});
  commitFile(root, "honsha.json", '{\n  "verify": ["one",  "two"]\n}\n');
  const said = upgraded(root, 3, [keeps(2, 3)]);
  // This version of the plugin knows no form that the test makes up: what comes after the steps ends in that error.
  assert.deepEqual(said.slice(0, 4), [
    "changed  kept.txt, to 2",
    "ok       the form of the project's files is 2",
    "changed  kept.txt, to 3",
    "ok       the form of the project's files is 3",
  ]);
  assert.equal(profileOf(root), '{\n  "format": 3,\n  "verify": ["one",  "two"]\n}\n');
  assert.equal(readFileSync(join(root, "kept.txt"), "utf8"), "3\n");
});

test("an upgrade that a step cuts short holds the form that it reached", () => {
  const root = joinedProject({});
  assert.equal(upgraded(root, 4, [keeps(2, 3, 4)]).at(-1), "the step failed");
  assert.deepEqual(JSON.parse(profileOf(root)), { format: 3 });
});

test("over changes that are not committed nothing is upgraded", () => {
  const root = joinedProject({});
  writeFileSync(join(root, "mine.txt"), "mine\n");
  const before = profileOf(root);
  assert.match(
    upgraded(root, 2, [keeps(2)]).join(),
    /^there are changes that are not committed, and nothing was changed/,
  );
  assert.equal(profileOf(root), before);
  assert.ok(!existsSync(join(root, "kept.txt")));
});

test("in the form of this version an upgrade puts in place what is missing, and says how that change begins", () => {
  const root = joinedProject({});
  const document = join(root, "docs", "project", "vision.md");
  rmSync(document, { force: true });
  mustGit(root, "add", "--all");
  const said = upgraded(root, FORMAT, allModules());
  assert.match(said[0] ?? "", /^ok {7}the form of the project's files is \d+, the one that this version writes$/);
  assert.ok(said.includes("created  docs/project/vision.md"), said.join("\n"));
  assert.ok(existsSync(document));
});

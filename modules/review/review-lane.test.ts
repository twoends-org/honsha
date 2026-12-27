import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { commitFile, isolateGit, joinedProject, temporaryRepository } from "../../base/testing.ts";
import { workCheck } from "../flow/close.ts";
import { workNew } from "../flow/open.ts";
import { closeOnYes, fillWork } from "../flow/testing.ts";
import { parseWork } from "../flow/work-file.ts";
import { capture, editWork, NOW, record, runReview, workWithChange, NAME } from "./review-testing.ts";
import { test } from "node:test";

isolateGit();

test("a review that failed closes no work", () => {
  const repository = workWithChange();
  runReview(repository);
  record(repository, "reviewer", "fail", "1. [medium] src.txt:1 — wrong");
  const shown = capture((log) => assert.throws(() => closeOnYes(repository, NOW, log), /cannot be closed yet/));
  assert.match(
    shown,
    /round 1 of the review failed: correct in one go .*, each behaviour with a test that fails without its correction, commit, then run/,
  );
  assert.equal(
    parseWork(readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8")).header.get("Status"),
    "open",
  );
});

test("a lane set smaller by hand before the review begins is refused by neither the review nor the check", () => {
  // The approved plan names the lane, but the check compares only sections with that plan, and the lane is a line of
  // the work's header.
  const quick = workWithChange("src.txt", "standard");
  editWork(quick, (text) => text.replace("- Lane: standard", "- Lane: quick"));
  assert.equal(runReview(quick), "The quick lane has no review.");
  assert.match(
    capture((log) => workCheck(quick, log)),
    /The work can be closed/,
  );

  const standard = workWithChange("src.txt", "planned");
  editWork(standard, (text) => text.replace("- Lane: planned", "- Lane: standard"));
  const shown = runReview(standard);
  assert.match(shown, /Round 1, on commit/);
  assert.doesNotMatch(shown, /security/);
});

test("the quick lane is no way around the review of a sensitive file", () => {
  const repository = joinedProject();
  workNew(repository, { slug: "add-login", lane: "quick", now: NOW }, () => {});
  fillWork(repository, NAME);
  commitFile(repository, "auth.js", "one\n");
  const shown = capture((log) => assert.throws(() => closeOnYes(repository, NOW, log), /cannot be closed yet/));
  assert.match(
    shown,
    /the quick lane has no review, and the change touches authentication, sessions or permissions: `auth\.js`: raise the lane with `honsha work lane planned`, and go on from its plan$/m,
  );
});

test("the quick lane knows a sensitive file by its name as it is, whatever letters the name holds", () => {
  // Git writes a name with such letters in quotes and escapes, unless it is told not to.
  const repository = joinedProject({ verify: ["node --version"], sensitivePaths: ["qualità/"] });
  workNew(repository, { slug: "add-login", lane: "quick", now: NOW }, () => {});
  fillWork(repository, NAME);
  commitFile(repository, "qualità/a.txt", "one\n");
  commitFile(repository, "più/schema.sql", "one\n");
  const shown = capture((log) => assert.throws(() => closeOnYes(repository, NOW, log), /cannot be closed yet/));
  assert.match(shown, /the change touches listed in the profile's `sensitivePaths`: `qualità\/a\.txt`: raise the lane/);
  assert.match(shown, /the change touches a data schema: `più\/schema\.sql`: raise the lane/);
});

test("the quick lane sees a file that is moved out of a sensitive path, and a change of the profile", () => {
  const moved = joinedProject();
  commitFile(moved, "auth.js", "one\n");
  workNew(moved, { slug: "add-login", lane: "quick", now: NOW }, () => {});
  fillWork(moved, NAME);
  mustGit(moved, "mv", "auth.js", "helper.js");
  mustGit(moved, "commit", "--message", "move it");
  const shown = capture((log) => assert.throws(() => workCheck(moved, log), /cannot be closed yet/));
  assert.match(shown, /the change touches authentication, sessions or permissions: `auth\.js`/);

  const profile = joinedProject();
  workNew(profile, { slug: "add-login", lane: "quick", now: NOW }, () => {});
  fillWork(profile, NAME);
  commitFile(profile, "honsha.json", `${JSON.stringify({ verify: ['node -e "process.exit(0)"'], language: "it" })}\n`);
  const said = capture((log) => assert.throws(() => workCheck(profile, log), /cannot be closed yet/));
  assert.match(said, /the change touches the project's profile/);
});

function joiningWork(lane: string, modulesOff: string[]): string {
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "A project.\n");
  const profile = { verify: ['node -e "process.exit(0)"'], modulesOff };
  writeFileSync(join(repository, "honsha.json"), `${JSON.stringify(profile)}\n`);
  workNew(repository, { slug: "add-login", lane, now: NOW }, () => {});
  fillWork(repository, NAME);
  assert.match(mustGit(repository, "diff", "--name-only", "main", "HEAD"), /^honsha\.json$/m);
  return repository;
}

test("the profile that a project joins with is read for security, whatever it turns off, so the quick lane does not close that work", () => {
  for (const modulesOff of [[], ["review", "security"]]) {
    const quick = joiningWork("quick", modulesOff);
    const shown = capture((log) => assert.throws(() => workCheck(quick, log), /cannot be closed yet/));
    assert.match(
      shown,
      /the quick lane has no review, and the change touches the project's profile, .*: `honsha\.json`/,
    );
    assert.match(
      runReview(joiningWork("standard", modulesOff)),
      /^Read for security too, because of the project's profile, .*: `honsha\.json`\.$/m,
    );
  }
});

test("the quick lane closes with no review, and says so", () => {
  const repository = joinedProject();
  workNew(repository, { slug: "add-login", lane: "quick", now: NOW }, () => {});
  fillWork(repository, NAME);
  closeOnYes(repository, NOW, () => {});
  const work = parseWork(readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8"));
  assert.deepEqual(
    work.sections.get("Outcome/Review")?.filter((line) => line !== ""),
    ["None: the quick lane has no review."],
  );
});

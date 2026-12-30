import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import type { Asking, Host } from "../../base/module.ts";
import { projectAt } from "../../base/project.ts";
import { commitFile, isolateGit, joinedProject } from "../../base/testing.ts";
import { plainProject } from "./plain-testing.ts";
import { publish } from "./publish.ts";
import { capture, record, runReview } from "./review-testing.ts";
import { reviewAsk } from "./rounds.ts";
import { settingsOf } from "./settings.ts";

isolateGit();

type Stands = ReturnType<Asking["check"]>;

const MINUTE = 60 * 1000;

const never = () => assert.fail("nothing calls for it");

function hostWith(check: Asking["check"]): Host {
  return {
    label: "Example",
    warnings: "Alerts",
    scan: "Scan",
    holds: () => false,
    propose: () => [],
    asked: () => ({
      readers: never,
      vulnerabilities: never,
      codeAlerts: never,
      settings: never,
      check,
      pullRequest: never,
      failedChecks: never,
    }),
  };
}

function changed(profile: object = { publishChecks: ["check"] }) {
  const { repository, origin } = plainProject(profile);
  capture((log) => reviewAsk(projectAt(repository), log, "Greet.\n\n1. It greets."));
  const change = (content: string): void => {
    commitFile(repository, "src.txt", content);
    runReview(repository);
    record(repository, "reviewer", "pass");
  };
  change("one\n");
  const branches = (): string[] =>
    mustGit(origin, "--git-dir=.", "for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads")
      .split("\n")
      .toSorted();
  /**
   * Answers by `stands`, the last of which stays, each a quarter of a minute or `each` after the one before. Of a commit
   * that origin does not hold a host says no more than that it does not know it.
   */
  const run = (stands: Stands[], each = MINUTE / 4) => {
    const asked: string[] = [];
    const seen: string[][] = [];
    const lines: string[] = [];
    const host = hostWith((commit, name) => {
      asked.push(`${name} ${commit}`);
      seen.push(branches());
      if (!branches().some((branch) => branch.endsWith(commit))) return { unknown: "No commit found" };
      const [first = "none", ...others] = stands;
      if (others.length > 0) stands = others;
      return first;
    });
    let error = "";
    try {
      publish(repository, (line) => lines.push(line), { host, pause: () => each });
    } catch (thrown) {
      error = (thrown as Error).message;
    }
    return { asked, seen, error, shown: lines.join("\n") };
  };
  return { repository, origin, change, branches, run };
}

test("the default branch moves to a commit once the host's checks passed on it, and not before", () => {
  const { branches, run } = changed();
  const [before = ""] = branches();
  const { asked, seen, error, shown } = run(["none", "running", "passed"]);
  assert.equal(error, "");
  const [after = "", ...others] = branches();
  assert.deepEqual(others, []);
  assert.notEqual(after, before);
  const commit = after.split(" ")[1] ?? "";
  assert.deepEqual(asked, Array(3).fill(`check ${commit}`));
  const passing = [before, `publish/${commit.slice(0, 12)} ${commit}`];
  assert.deepEqual(seen, [passing, passing, passing]);
  assert.match(shown, /^sent {5}[0-9a-f]{7} to `publish\/[0-9a-f]{12}`, for `check` on Example: main moves once/m);
  assert.match(shown, /what was verified of it:[\s\S]*\n- `check` on Example: passed, on [0-9a-f]{7}$/m);
});

test("where a check fails nothing is published, and once it passed there the next run goes on from it", () => {
  const { branches, run } = changed();
  const [before = ""] = branches();
  const failed = run(["none", "failed"]);
  assert.match(
    failed.error,
    /Example says that `check` did not pass on [0-9a-f]{7}\. Nothing was published, and main did not/,
  );
  const [main, passing = ""] = branches();
  assert.equal(main, before);
  assert.match(passing, /^publish\//);
  assert.equal(run(["passed"]).error, "");
  assert.deepEqual(branches(), [`main ${passing.split(" ")[1]}`]);
});

test("a change that was corrected goes to the host anew, and what it went there on before is taken away", () => {
  const { change, branches, run } = changed();
  run(["none", "failed"]);
  const [, first] = branches();
  change("two\n");
  const { seen } = run(["passed"]);
  assert.equal(seen[0]?.length, 2);
  assert.notEqual(seen[0]?.[1], first);
  assert.equal(branches().length, 1);
});

test("nothing is published where the host begins no check, ends none, or does not say how they stand", () => {
  const { branches, run } = changed();
  const [before] = branches();
  const none = run(["none"]);
  assert.match(
    none.error,
    /began no check named `check` on [0-9a-f]{7}\. .+ on a push to `publish\/\*\*`, .+: a job that it skips has not begun$/,
  );
  assert.equal(none.asked.length, 21);
  assert.match(run(["none", "running"], 10 * MINUTE).error, /did not end on Example within an hour/);
  const unknown = { unknown: "HTTP 500" };
  assert.match(
    run([unknown]).error,
    /Example does not say how its checks stand on [0-9a-f]{7}\. .+\. Run this again once it does: HTTP 500$/,
  );
  // A host that fails once is asked again.
  assert.equal(branches()[0], before);
  assert.equal(run([unknown, unknown, "running", unknown, "passed"]).error, "");
  assert.notEqual(branches()[0], before);
});

test("each check that the profile names has to pass", () => {
  const { branches, run } = changed({ publishChecks: ["build", "test"] });
  const { asked, error } = run(["running", "running", "passed", "failed"]);
  assert.deepEqual(
    asked.map((each) => each.split(" ")[0]),
    ["build", "test", "build", "test"],
  );
  assert.match(error, /says that `test` did not pass/);
  assert.equal(branches().length, 2);
});

test("a check that waits for another is waited for as long as that one runs", () => {
  const { run } = changed({ publishChecks: ["build", "test"] });
  const waiting = Array.from({ length: 40 }, (): Stands[] => ["running", "none"]).flat();
  assert.equal(run([...waiting, "passed", "none", "passed", "running", "passed"]).error, "");
});

const names = ({ asked }: { asked: string[] }) => asked.map((each) => each.split(" ")[0]);

test("a change that takes a check out of the profile is held to it until it is published", () => {
  const { repository, change, run } = changed({ publishChecks: ["build", "test"] });
  commitFile(repository, "honsha.json", readFileSync(join(repository, "honsha.json"), "utf8").replace('"build",', ""));
  assert.deepEqual(settingsOf(projectAt(repository)).publishChecks, ["test"]);
  change("two\n");
  record(repository, "security-reviewer", "pass");
  const { error, ...first } = run(["passed"]);
  assert.equal(error, "");
  assert.deepEqual(names(first), ["build", "test"]);
  capture((log) => reviewAsk(projectAt(repository), log, "Greet again.\n\n1. It greets."));
  change("three\n");
  assert.deepEqual(names(run(["passed"])), ["test"]);
});

test("a check that the change takes out and that the host runs no more is said with the way out", () => {
  const { repository, change, branches, run } = changed({ publishChecks: ["gone"] });
  assert.doesNotMatch(run(["none"]).error, /This change takes/);
  commitFile(repository, "honsha.json", readFileSync(join(repository, "honsha.json"), "utf8").replace('"gone"', ""));
  change("two\n");
  record(repository, "security-reviewer", "pass");
  const { error } = run(["none"]);
  assert.match(
    error,
    /This change takes `gone` out of `publishChecks`, .+ they take `gone` out of the host's rule on main, /,
  );
  const [, ...words] = /`git (push origin [^`]+)`\. Then run this again/.exec(error)?.[1]?.split(" ") ?? [];
  // The commit that the host's checks were on, and no other that holds the same files.
  assert.ok(
    branches().some((branch) => branch.startsWith("publish/") && branch.endsWith(` ${words[1]?.split(":")[0]}`)),
  );
  mustGit(repository, "push", "--quiet", ...words);
  mustGit(repository, "fetch", "--quiet", "origin");
  const again = run([]);
  assert.deepEqual([again.error, again.asked], ["", []]);
  assert.match(again.shown, /^main is published already/);
  assert.deepEqual(branches().length, 1);
});

test("a branch of an earlier commit that is gone from origin already is passed over without a word", () => {
  const { origin, change, branches, run } = changed();
  run(["failed"]);
  const [, passing = ""] = branches();
  mustGit(origin, "--git-dir=.", "update-ref", "-d", `refs/heads/${passing.split(" ")[0]}`);
  change("two\n");
  const { error, shown } = run(["passed"]);
  assert.equal(error, "");
  assert.doesNotMatch(shown, /^left/m);
  assert.equal(branches().length, 1);
});

test("a commit that cannot be sent to the host is not published, and a branch that stays there is said", () => {
  const { repository, origin, branches, run } = changed();
  const before = branches();
  const hook = join(origin, "hooks", "update");
  mkdirSync(join(origin, "hooks"), { recursive: true });
  writeFileSync(hook, '#!/bin/sh\ncase "$1" in refs/heads/publish/*) exit 1 ;; esac\n', { mode: 0o755 });
  assert.match(
    run(["passed"]).error,
    /^the commit could not be sent to `publish\/[0-9a-f]{12}` for the host to check it/,
  );
  assert.deepEqual(branches(), before);
  // A push may have gone out though it seems to fail: the next run knows which branch to take away.
  const at = (ref: string): string => mustGit(repository, "rev-parse", `refs/honsha/${ref}`);
  assert.equal(at("passing"), at("sent"));
  // In the words of git for a branch that is gone, which this one is not.
  writeFileSync(hook, '#!/bin/sh\ncase "$3" in 0000000*) echo "remote ref does not exist" >&2; exit 1 ;; esac\n', {
    mode: 0o755,
  });
  const { error, shown } = run(["passed"]);
  assert.equal(error, "");
  assert.match(shown, /^left {5}publish\/[0-9a-f]{12} on origin, which nothing needs any more: /m);
  assert.equal(branches().length, 2);
});

test("a run that ended between its push and its end leaves no branch to the next", () => {
  const { repository, branches, run } = changed();
  run(["failed"]);
  const [, passing = ""] = branches();
  // As the run would have, had it ended there.
  const commit = passing.split(" ")[1] ?? "";
  mustGit(repository, "push", "--quiet", "origin", `${commit}:refs/heads/main`);
  mustGit(repository, "fetch", "--quiet", "origin");
  const { error, asked, shown } = run([]);
  assert.deepEqual([error, asked], ["", []]);
  assert.match(shown, /^main is published already/);
  assert.deepEqual(branches(), [`main ${commit}`]);
});

test("where the plugin cannot ask the host, or no check is named, it says so or asks for none", () => {
  const { repository } = changed();
  const publishing = (host: Host | null) => () =>
    publish(repository, () => {}, { host, pause: () => assert.fail("nothing is waited for") });
  assert.throws(publishing(null), /asks for checks of the repository's host, and the plugin cannot ask it/);
  const plain = changed({});
  const { asked, error } = plain.run(["failed"]);
  assert.deepEqual([asked, error], [[], ""]);
});

const named = (publishChecks: unknown) => () => settingsOf(projectAt(joinedProject({ publishChecks }))).publishChecks;

test("the checks are named once each, in a line", () => {
  assert.deepEqual(named(["check", "build / linux"])(), ["check", "build / linux"]);
  for (const wrong of ["check", ["check", "check"], [""], ["a\nb"], [1], ["a".repeat(101)]])
    assert.throws(named(wrong), /publishChecks/, JSON.stringify(wrong));
});

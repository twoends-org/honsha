import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { commitFile, isolateGit, joinedProject, temporaryFolder } from "../../base/testing.ts";
import { workCheck } from "../flow/close.ts";
import { workNew } from "../flow/open.ts";
import { closeOnYes, fillWork } from "../flow/testing.ts";
import { parseWork } from "../flow/work-file.ts";
import { capture, failRound, head, NOW, record, runReview, workWithChange, roundFile, NAME } from "./review-testing.ts";
import { test } from "node:test";

isolateGit();

/** Where the last fetch left origin's `main`. The tests set it by hand, as a fetch would. */
const ORIGIN = "refs/remotes/origin/main";

/** Makes a commit that adds a file on top of `from`, out of the work's way, and points `ref` at it. Gives the commit. */
function commitAside(repository: string, ref: string, from: string, file: string): string {
  const back = mustGit(repository, "branch", "--show-current");
  mustGit(repository, "switch", "--quiet", "--detach", from);
  commitFile(repository, file, "aside\n");
  const commit = head(repository);
  mustGit(repository, "update-ref", ref, commit);
  mustGit(repository, "switch", "--quiet", back);
  return commit;
}

/**
 * The person merges on the host, the last fetch sees it, and the work brings it in: the local `main` stays where it
 * was. Beside an `origin` whose own `main` is the local one, so that a command that asked it would see no lag. Gives
 * the commit that the host's `main` moved to.
 */
function broughtFromHost(repository: string, file: string): string {
  const remote = temporaryFolder();
  mustGit(remote, "init", "--quiet", "--bare", "--initial-branch", "main");
  mustGit(repository, "remote", "add", "origin", remote);
  mustGit(repository, "push", "--quiet", "origin", "main");
  const merged = commitAside(repository, ORIGIN, "main", file);
  mustGit(repository, "merge", "--quiet", "--no-edit", merged);
  return merged;
}

const LAGS =
  /^warning {2}main is 1 commit behind origin\/main, as the last fetch left it: the change is read from origin\/main$/m;

/** The lines of the pack's `## Files`. */
const filesOf = (pack: string): string[] => /^## Files\n\n([\s\S]*?)\n\n## /m.exec(pack)?.[1]?.split("\n") ?? [];

/** What a round's `meta.json` holds. */
const metaOf = (repository: string, round: number): Record<string, unknown> =>
  JSON.parse(readFileSync(roundFile(repository, round, "meta.json"), "utf8")) as Record<string, unknown>;

/**
 * A work of the standard lane that brought in another branch, which the host's `main` does not hold yet: its change is
 * read from the local `main`, and holds that branch's. Gives the commit of that branch.
 */
function broughtBeforeTheHost(repository: string): string {
  const other = commitAside(repository, "refs/heads/other", "main", "other.txt");
  mustGit(repository, "merge", "--quiet", "--no-edit", other);
  return other;
}

test("a work that brought in what the host merged while the local main lagged is read from origin's main", () => {
  const repository = workWithChange();
  const merged = broughtFromHost(repository, "auth.js");
  const shown = runReview(repository);
  assert.match(shown, LAGS);
  assert.doesNotMatch(shown, /security/i);
  const pack = readFileSync(roundFile(repository, 1, "pack.md"), "utf8");
  assert.match(pack, new RegExp(`^- Base: ${merged}, on \`origin/main\`$`, "m"));
  assert.deepEqual(filesOf(pack), ["A\tsrc.txt"]);
  assert.doesNotMatch(readFileSync(roundFile(repository, 1, "diff.patch"), "utf8"), /auth\.js/);
  // Nothing was fetched: origin's main is where the test left it, not where origin has it.
  assert.equal(mustGit(repository, "rev-parse", ORIGIN), merged);
});

test("a round after the work's base moved gives no patch of what changed since, which would hold what the default branch brought in", () => {
  const repository = workWithChange();
  failRound(repository, "fix.txt");
  broughtFromHost(repository, "auth.js");
  assert.match(runReview(repository), /Round 2, on commit/);
  assert.ok(!existsSync(roundFile(repository, 2, "since.patch")));
  const pack = readFileSync(roundFile(repository, 2, "pack.md"), "utf8");
  assert.doesNotMatch(pack, /since\.patch/);
  assert.match(
    pack,
    /^- The last round read [0-9a-f]{40} from another base: no patch of what changed since is given, since it would hold what `origin\/main` brought in\. Read the whole change again$/m,
  );
  assert.match(pack, /The last report of the reviewer: `.*round-1\/reviewer\.md`/);
  const diff = readFileSync(roundFile(repository, 2, "diff.patch"), "utf8");
  assert.match(diff, /\+\+\+ b\/src\.txt/);
  assert.match(diff, /\+\+\+ b\/fix\.txt/);
  assert.doesNotMatch(diff, /auth\.js/);
});

test("where origin's main is missing, is the local one's commit, or is behind it, the change is read from main", () => {
  for (const where of ["missing", "the same", "behind"]) {
    const repository = joinedProject();
    const first = head(repository);
    commitFile(repository, "readme.txt", "one\n");
    if (where === "the same") mustGit(repository, "update-ref", ORIGIN, "refs/heads/main");
    if (where === "behind") mustGit(repository, "update-ref", ORIGIN, first);
    workNew(repository, { slug: "add-login", lane: "standard", now: NOW }, () => {});
    fillWork(repository, NAME);
    commitFile(repository, "src.txt", "one\n");
    const shown = runReview(repository);
    assert.doesNotMatch(shown, /warning/, where);
    const pack = readFileSync(roundFile(repository, 1, "pack.md"), "utf8");
    assert.match(pack, new RegExp(`^- Base: ${mustGit(repository, "rev-parse", "main")}, on \`main\`$`, "m"), where);
  }
});

test("where main and origin's main have parted, the change is read from main, and the person is told", () => {
  const repository = workWithChange();
  const start = mustGit(repository, "rev-parse", "main");
  commitAside(repository, ORIGIN, "main", "host.txt");
  commitAside(repository, "refs/heads/main", "main", "local.txt");
  const shown = runReview(repository);
  assert.match(
    shown,
    /^warning {2}main is 1 commit behind origin\/main and cannot simply follow it, as the last fetch left them: the change is read from main, and may hold as its own what origin\/main brought in: tell the person, who brings the two together$/m,
  );
  const pack = readFileSync(roundFile(repository, 1, "pack.md"), "utf8");
  assert.match(pack, new RegExp(`^- Base: ${start}, on \`main\`$`, "m"));
});

test("the check and the close read the change from the same base, and say so before what is missing", () => {
  const standard = workWithChange();
  broughtFromHost(standard, "notes.txt");
  const checked = capture((log) => assert.throws(() => workCheck(standard, log), /cannot be closed yet/));
  assert.match(checked, /^warning {2}main is 1 commit behind[^\n]*\nmissing {2}the change has not been reviewed/m);

  // The quick lane has no review of a sensitive file, and what the host brought is not the work's.
  const quick = joinedProject();
  workNew(quick, { slug: "add-login", lane: "quick", now: NOW }, () => {});
  fillWork(quick, NAME);
  commitFile(quick, "src.txt", "one\n");
  broughtFromHost(quick, "auth.js");
  assert.match(
    capture((log) => workCheck(quick, log)),
    LAGS,
  );
  assert.match(
    capture((log) => closeOnYes(quick, NOW, log)),
    LAGS,
  );
  assert.equal(
    parseWork(readFileSync(join(quick, "docs", "work", `${NAME}.md`), "utf8")).header.get("Status"),
    "closed",
  );
});

test("a round stands only where it read the same change from the same base", () => {
  const repository = workWithChange();
  const start = mustGit(repository, "rev-parse", "main");
  const other = broughtBeforeTheHost(repository);
  runReview(repository);
  record(repository, "reviewer", "pass");
  assert.equal(metaOf(repository, 1).base, start);

  // The person merges the other branch on the host, and the last fetch sees it: the change is now read from there.
  mustGit(repository, "update-ref", ORIGIN, other);
  const checked = capture((log) => assert.throws(() => workCheck(repository, log), /cannot be closed yet/));
  assert.match(
    checked,
    new RegExp(
      `round 1 read the change from ${start.slice(0, 7)}, and it is read from ${other.slice(0, 7)} now: run \`honsha review\` again`,
    ),
  );
  const shown = runReview(repository);
  assert.match(shown, /Round 2, on commit/);
  assert.doesNotMatch(shown, /passed already/);
  assert.equal(metaOf(repository, 2).base, other);
  assert.deepEqual(filesOf(readFileSync(roundFile(repository, 2, "pack.md"), "utf8")), ["A\tsrc.txt"]);
  record(repository, "reviewer", "pass");
  assert.match(
    capture((log) => workCheck(repository, log)),
    /The work can be closed/,
  );

  // Once the local main has followed origin's, the base is the same, and the round stands.
  mustGit(repository, "update-ref", "refs/heads/main", other);
  const after = capture((log) => workCheck(repository, log));
  assert.doesNotMatch(after, /warning/);
  assert.match(after, /The work can be closed/);
  assert.match(runReview(repository), /The review passed already on this change, in round 2/);
});

test("where the default branch is no branch here, the check says that the change has no base, in a lane with a review too", () => {
  const repository = workWithChange();
  runReview(repository);
  record(repository, "reviewer", "pass");
  mustGit(repository, "branch", "--quiet", "--delete", "--force", "main");
  assert.throws(() => workCheck(repository, () => {}), /^Error: main is not a branch here, so the change has no base/);
  assert.throws(() => runReview(repository), /^Error: main is not a branch here, so the change has no base/);
});

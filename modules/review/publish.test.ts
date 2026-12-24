import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { ensureHook } from "../../base/git-hooks.ts";
import { projectAt } from "../../base/project.ts";
import { commitFile, isolateGit, temporaryFolder } from "../../base/testing.ts";
import { plainProject } from "./plain-testing.ts";
import { publish } from "./publish.ts";
import { capture, head, record, runReview } from "./review-testing.ts";
import { reviewAsk } from "./rounds.ts";

isolateGit();

const REQUEST = "Greet.\n\n1. It greets.";
const ask = (repository: string, text = REQUEST): string =>
  capture((log) => reviewAsk(projectAt(repository), log, text));
const runPublish = (repository: string): string => capture((log) => publish(repository, log));
const onOrigin = (origin: string): string => mustGit(origin, "--git-dir=.", "rev-parse", "main");

/** A project whose one change passed its review. */
function reviewed(profile: object = {}): { repository: string; origin: string } {
  const made = plainProject(profile);
  ask(made.repository);
  commitFile(made.repository, "src.txt", "one\n");
  runReview(made.repository);
  record(made.repository, "reviewer", "pass");
  return made;
}

test("a change that passed its checks and its review goes out, and the project's commands bring it to its use", () => {
  const { repository, origin } = reviewed({
    publish: [`node -e "require('fs').writeFileSync('.git/used','')"`, "node --version"],
  });
  const shown = runPublish(repository);
  assert.equal(onOrigin(origin), head(repository));
  assert.match(shown, /^pushed {3}main, on [0-9a-f]{7}$/m);
  assert.match(shown, /^ran {6}node --version$/m);
  assert.ok(existsSync(join(repository, ".git", "used")));
  assert.match(shown, /Tell the person what was published, and what was verified of it:\n- /);
});

test("nothing goes out that no one read, that failed, or that changed since it was read", () => {
  const { repository, origin } = plainProject();
  const before = onOrigin(origin);
  commitFile(repository, "src.txt", "one\n");
  assert.throws(() => runPublish(repository), /write it down with `honsha review ask`/);
  ask(repository);
  assert.throws(() => runPublish(repository), /cannot be published yet:\nthe change has not been reviewed/);
  runReview(repository);
  assert.throws(() => runPublish(repository), /still lacks the report of the reviewer/);
  record(repository, "reviewer", "fail", "1. [medium] src.txt:1 — wrong");
  assert.throws(() => runPublish(repository), /round 1 of the review failed/);
  commitFile(repository, "src.txt", "two\n");
  runReview(repository);
  record(repository, "reviewer", "pass");
  commitFile(repository, "src.txt", "three\n");
  assert.throws(() => runPublish(repository), /the change is not the one that round 2 read/);
  runReview(repository);
  record(repository, "reviewer", "pass");
  ask(repository, `${REQUEST}\n2. It says goodbye.`);
  assert.throws(() => runPublish(repository), /what is asked of the change is not what round 3 read it against/);
  assert.equal(onOrigin(origin), before);
});

test("a check that fails as the change goes out keeps it in", () => {
  // What a check answers can change with no commit, as a database of vulnerabilities does.
  const answer = join(temporaryFolder(), "answer").replaceAll("\\", "/");
  writeFileSync(answer, "0");
  const verify = [`node -e "process.exit(Number(require('fs').readFileSync('${answer}','utf8')))"`];
  const { repository, origin } = reviewed({ verify });
  const before = onOrigin(origin);
  writeFileSync(answer, "1");
  assert.throws(() => runPublish(repository), /the change cannot be published yet/);
  assert.equal(onOrigin(origin), before);
});

test("a change is published from the default branch alone, whole, and on top of what origin holds", () => {
  const { repository, origin } = reviewed();
  mustGit(repository, "switch", "--create", "other");
  assert.throws(() => runPublish(repository), /published from main, and this is other/);
  mustGit(repository, "switch", "main");
  writeFileSync(join(repository, "left.txt"), "");
  assert.throws(() => runPublish(repository), /not committed:\n\?\? left\.txt/);
  mustGit(repository, "add", "left.txt");
  mustGit(repository, "rm", "--quiet", "--cached", "left.txt");
  mustGit(repository, "clean", "--quiet", "--force");

  // Another clone published meanwhile.
  const other = join(temporaryFolder(), "other");
  mustGit(temporaryFolder(), "clone", "--quiet", origin, other);
  commitFile(other, "other.txt", "one\n");
  mustGit(other, "push", "--quiet", "origin", "main");
  assert.throws(
    () => runPublish(repository),
    /origin\/main holds commits that are not here: bring them in with a merge/,
  );
  mustGit(repository, "merge", "--quiet", "--no-edit", "origin/main");
  // The change is read from another base now, so it is reviewed again.
  assert.throws(() => runPublish(repository), /cannot be published yet|write it down/);
});

test("where origin does not answer nothing is published, and its address is not shown", () => {
  const { repository } = reviewed();
  mustGit(repository, "remote", "set-url", "origin", "https://person:secret@127.0.0.1:1/none.git");
  assert.throws(
    () => runPublish(repository),
    (error: Error) => /origin did not answer for main/.test(error.message) && !error.message.includes("secret"),
  );
});

test("a command that fails after the push is told, and the next run goes on from there", () => {
  const answer = join(temporaryFolder(), "answer").replaceAll("\\", "/");
  writeFileSync(answer, "3");
  const { repository, origin } = reviewed({
    publish: [`node -e "console.log('no room');process.exit(Number(require('fs').readFileSync('${answer}','utf8')))"`],
  });
  // What was verified is said before the command that fails, since no later run says it again.
  const lines: string[] = [];
  assert.throws(
    () => publish(repository, (line) => lines.push(line)),
    /the change is published, and .* status 3\. Tell the person\nno room/s,
  );
  assert.match(lines.join("\n"), /what was verified of it:\n- /);
  assert.equal(onOrigin(origin), head(repository));
  writeFileSync(answer, "0");
  const shown = runPublish(repository);
  assert.match(shown, /^main is published already, on /);
  assert.match(shown, /^ran /m);
});

test("a project whose person merges publishes nothing by itself", () => {
  const flow = plainProject({ modulesOff: ["guards"] }).repository;
  assert.throws(() => runPublish(flow), /by the module `flow`, a change ends as its open work does/);
  const guards = plainProject({ modulesOff: ["flow"] }).repository;
  assert.throws(() => runPublish(guards), /by the module `guards`, the default branch is the person's to push to/);
  assert.equal(readFileSync(join(guards, "honsha.json"), "utf8").includes("flow"), true);
});

test("where the folder changes while the checks run, nothing goes out", () => {
  const { repository, origin } = reviewed({
    verify: [`node -e "if(require('fs').existsSync('.git/go'))require('fs').writeFileSync('src.txt','other')"`],
  });
  const before = onOrigin(origin);
  writeFileSync(join(repository, ".git", "go"), "");
  assert.throws(() => runPublish(repository), /the folder changed while the checks ran/);
  assert.equal(onOrigin(origin), before);
});

test("the hooks of a module that was turned off since the session started do not stop it", () => {
  const { repository, origin } = reviewed();
  assert.equal(ensureHook(repository, "pre-push"), "placed");
  runPublish(repository);
  assert.equal(onOrigin(origin), head(repository));
  assert.equal(existsSync(join(repository, ".git", "hooks", "pre-push")), false);
});

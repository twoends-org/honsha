import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { ensureHook } from "../../base/git-hooks.ts";
import { writeRequest } from "../../base/keeper.ts";
import { projectAt } from "../../base/project.ts";
import { commitFile, isolateGit, temporaryFolder } from "../../base/testing.ts";
import { times } from "../../base/times.ts";
import { forgetPassed } from "../quality/passed.ts";
import { plainProject } from "./plain-testing.ts";
import { publish } from "./publish.ts";
import { capture, head, record, runReview } from "./review-testing.ts";
import { review, reviewAsk } from "./rounds.ts";

isolateGit();

const REQUEST = "Greet.\n\n1. It greets.";
const ask = (repository: string, text = REQUEST): string =>
  capture((log) => reviewAsk(projectAt(repository), log, text));
const runPublish = (repository: string): string => capture((log) => publish(repository, log));
const onOrigin = (origin: string): string => mustGit(origin, "--git-dir=.", "rev-parse", "main");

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
  assert.equal(messages(origin)[0], "Greet.");
  assert.match(shown, /^ran {6}node --version$/m);
  assert.ok(existsSync(join(repository, ".git", "used")));
  assert.match(shown, /Tell the person what was published, and what was verified of it:\n- /);
});

test("how long the checks, the rounds and the publication of a change took is kept, with what each round found", () => {
  const { repository } = plainProject();
  ask(repository);
  commitFile(repository, "src.txt", "one\n");
  runReview(repository);
  record(repository, "reviewer", "fail", "1. [medium] src.txt:1 — wrong\n2. [low] src.txt:1 — odd");
  commitFile(repository, "src.txt", "two\n");
  runReview(repository);
  record(repository, "reviewer", "pass");
  runPublish(repository);
  const kept = capture((log) => times(repository, log)).split("\n");
  assert.deepEqual(
    kept.map((line) => {
      const { what, key, reused, round, rounds, passed, findings } = JSON.parse(line) as Record<string, unknown>;
      return [what, key ?? round ?? rounds, reused ?? null, passed ?? null, findings ?? null];
    }),
    [
      ["checks", "verify", false, true, null],
      ["review", 1, null, false, { critical: 0, high: 0, medium: 1, low: 1 }],
      ["checks", "verify", false, true, null],
      ["review", 2, null, true, { critical: 0, high: 0, medium: 0, low: 0 }],
      ["checks", "verify", true, true, null],
      ["publish", 2, null, null, null],
    ],
  );
  assert.doesNotMatch(kept.join("\n"), /wrong|odd|src\.txt/);
});

const messages = (origin: string): string[] =>
  mustGit(origin, "--git-dir=.", "log", "--format=%B%x00", "main")
    .split("\0")
    .map((each) => each.trim())
    .filter((each) => each !== "");

function inThree(): { repository: string; origin: string; before: string } {
  const made = plainProject();
  const before = onOrigin(made.origin);
  ask(made.repository);
  commitFile(made.repository, "src.txt", "one\n");
  commitFile(made.repository, "private.txt", "a name\n");
  mustGit(made.repository, "rm", "--quiet", "private.txt");
  mustGit(made.repository, "commit", "--quiet", "--message", "fix: take it away");
  runReview(made.repository);
  record(made.repository, "reviewer", "pass");
  return { ...made, before };
}

test("a change of more commits goes out as one, with what was judged, under the title of what was asked", () => {
  const { repository, origin, before } = inThree();
  const judged = head(repository);
  const shown = runPublish(repository);
  assert.match(shown, /^pushed {3}main, on [0-9a-f]{7}: 3 commits joined into one$/m);
  assert.equal(mustGit(origin, "--git-dir=.", "rev-parse", "main^"), before);
  assert.equal(messages(origin)[0], "Greet.");
  assert.equal(mustGit(repository, "rev-parse", "HEAD^{tree}"), mustGit(repository, "rev-parse", `${judged}^{tree}`));
  assert.equal(head(repository), onOrigin(origin));
  assert.equal(mustGit(repository, "status", "--porcelain"), "");
  assert.equal(mustGit(repository, "rev-parse", "main@{1}"), judged);
  assert.match(runPublish(repository), /^main is published already, on /);
});

function refusing(origin: string): () => void {
  const refusal = join(origin, "hooks", "pre-receive");
  mkdirSync(join(origin, "hooks"), { recursive: true });
  writeFileSync(refusal, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  return () => rmSync(refusal);
}

test("where the push fails nothing is lost, and the next run sends the change out with no other round", () => {
  const { repository, origin, before } = inThree();
  const judged = head(repository);
  const accept = refusing(origin);
  assert.throws(() => runPublish(repository), /the push failed, and nothing here has changed/);
  assert.equal(onOrigin(origin), before);
  assert.equal(head(repository), judged);
  assert.equal(mustGit(repository, "status", "--porcelain"), "");
  accept();
  // Origin may still be taking the first push, so the same commit has to be sent again, whatever the time is now.
  const sent = mustGit(repository, "rev-parse", "refs/honsha/sent");
  process.env.GIT_AUTHOR_DATE = "2001-02-03T04:05:06Z";
  process.env.GIT_COMMITTER_DATE = "2001-02-03T04:05:06Z";
  try {
    runPublish(repository);
  } finally {
    delete process.env.GIT_AUTHOR_DATE;
    delete process.env.GIT_COMMITTER_DATE;
  }
  assert.equal(onOrigin(origin), sent);
  assert.equal(mustGit(origin, "--git-dir=.", "rev-parse", "main^"), before);
  assert.equal(messages(origin)[0], "Greet.");
});

test("what was brought in from origin stays as it is, and the change is one commit on top of it", () => {
  const { repository, origin } = reviewed();
  const other = join(temporaryFolder(), "other");
  mustGit(temporaryFolder(), "clone", "--quiet", origin, other);
  commitFile(other, "other.txt", "one\n");
  mustGit(other, "push", "--quiet", "origin", "main");
  const theirs = onOrigin(origin);
  mustGit(repository, "fetch", "--quiet", "origin");
  mustGit(repository, "merge", "--quiet", "--no-edit", "origin/main");
  runReview(repository);
  record(repository, "reviewer", "pass");
  runPublish(repository);
  assert.equal(mustGit(origin, "--git-dir=.", "rev-parse", "main^"), theirs);
  assert.equal(messages(origin)[0], "Greet.");
  assert.equal(mustGit(origin, "--git-dir=.", "show", "main:other.txt"), "one");
});

test("a change that went out in a run that did not learn of it is found out by the next one", () => {
  const { repository, origin } = inThree();
  const judged = head(repository);
  // Origin's side takes the push, and then ends in an error.
  const program = join(temporaryFolder(), "receive").replaceAll("\\", "/");
  writeFileSync(program, '#!/bin/sh\ngit-receive-pack "$@"\nexit 1\n', { mode: 0o755 });
  mustGit(repository, "config", "remote.origin.receivepack", program);
  assert.throws(() => runPublish(repository), /the push failed/);
  assert.equal(head(repository), judged);
  assert.match(runPublish(repository), /^main is published already, on /);
  assert.equal(head(repository), onOrigin(origin));
  assert.equal(mustGit(repository, "status", "--porcelain"), "");
});

test("a commit that the branch took while the change was pushed is kept, and becomes a change of its own", () => {
  const { repository, origin } = inThree();
  const hook = join(repository, ".git", "hooks", "pre-push");
  mkdirSync(join(repository, ".git", "hooks"), { recursive: true });
  writeFileSync(hook, "#!/bin/sh\ngit commit --quiet --allow-empty --message later\n", { mode: 0o755 });
  const [, onto = "", judged = ""] = /^behind .*`git rebase --onto (\w+) (\w+)`/m.exec(runPublish(repository)) ?? [];
  assert.equal(onto, onOrigin(origin));
  assert.equal(messages(origin)[0], "Greet.");
  assert.throws(() => runPublish(repository), /cannot be published yet: the change is out as/);
  assert.equal(mustGit(repository, "log", "-1", "--format=%s"), "later");
  mustGit(repository, "rebase", "--quiet", "--keep-empty", "--onto", onto, judged);
  assert.equal(mustGit(repository, "log", "-1", "--format=%s"), "later");
  assert.equal(mustGit(repository, "rev-parse", "HEAD^"), onOrigin(origin));
  assert.throws(() => runPublish(repository), /nothing says it of this one/);
});

test("a command of the project that does not do its part is shown whole as code, a backquote in it too", () => {
  const { repository } = reviewed({ publish: ["exit `echo 3`"] });
  assert.throws(
    () => runPublish(repository),
    /is published, and `` exit `echo 3` `` did not do its part: .+ status 3\./,
  );
});

/** `does` is a command of the shell that runs while the change is pushed. */
function publishedDuring(does: string): string {
  const { repository, origin } = reviewed({ publish: ["node --version"] });
  mkdirSync(join(repository, ".git", "hooks"), { recursive: true });
  writeFileSync(join(repository, ".git", "hooks", "pre-push"), `#!/bin/sh\n${does}\n`, { mode: 0o755 });
  const before = onOrigin(origin);
  const lines: string[] = [];
  assert.throws(
    () => publish(repository, (line) => lines.push(line)),
    /the change is published, and the commands of `publish` did not run: this folder holds something else than/,
  );
  assert.notEqual(onOrigin(origin), before);
  assert.doesNotMatch(lines.join("\n"), /^ran /m);
  return repository;
}

test("the project's commands do not run in a folder that holds something else than what went out", () => {
  // A commit that nobody published leaves `git status` clean.
  const later = publishedDuring("git commit --quiet --allow-empty --message later");
  assert.equal(mustGit(later, "status", "--porcelain"), "");
  const repository = publishedDuring("echo other > src.txt");
  mustGit(repository, "restore", ".");
  assert.match(runPublish(repository), /^ran {6}node --version$/m);
});

test("commits of origin that say other than those here are not followed, though they hold the same files", () => {
  const { repository, origin } = inThree();
  runPublish(repository);
  const [ours, tree, before] = ["HEAD", "HEAD^{tree}", "HEAD^"].map((ref) => mustGit(repository, "rev-parse", ref));
  const other = mustGit(repository, "commit-tree", "-p", `${before}`, "-m", "another", `${tree}`);
  mustGit(repository, "push", "--quiet", "--force", "origin", `${other}:refs/heads/main`);
  assert.throws(() => runPublish(repository), /holds commits that are not here/);
  assert.equal(head(repository), ours);
  assert.equal(onOrigin(origin), other);
});

test("what another published while the last checks ran is not undone", () => {
  const during = join(temporaryFolder(), "during").replaceAll("\\", "/");
  writeFileSync(during, "");
  const { repository, origin } = plainProject({ verify: [`sh "${during}"`] });
  ask(repository);
  commitFile(repository, "src.txt", "one\n");
  commitFile(repository, "src.txt", "two\n");
  runReview(repository);
  record(repository, "reviewer", "pass");
  const other = join(temporaryFolder(), "other").replaceAll("\\", "/");
  mustGit(temporaryFolder(), "clone", "--quiet", origin, other);
  commitFile(other, "other.txt", "one\n");
  // The push of the other clone, and a fetch here by another program, as an editor makes.
  forgetPassed(repository);
  writeFileSync(during, `git -C "${other}" push --quiet origin main && git fetch --quiet origin\n`);
  assert.throws(() => runPublish(repository), /the push failed/);
  assert.equal(onOrigin(origin), head(other));
});

test("a request that was kept with no title is asked for again before anyone reads the change or it goes out", () => {
  const { repository, origin } = plainProject();
  const before = onOrigin(origin);
  ask(repository);
  commitFile(repository, "src.txt", "one\n");
  // As one that was written while the person merged, or by an earlier version of the plugin.
  writeRequest(projectAt(repository), "Greet the reader,\nwhoever comes in.\n\n1. It greets.");
  for (const command of [runReview, runPublish])
    assert.throws(
      () => command(repository),
      /opens with the title of the change, .+ and an empty one after it\. Here /,
    );
  assert.equal(onOrigin(origin), before);
});

/** The signature is another each time, as one that holds the moment it was made at. */
function signer(): string {
  const file = join(temporaryFolder(), "gpg").replaceAll("\\", "/");
  const signature = "-----BEGIN PGP SIGNATURE-----\\n\\nAAAA%s\\n-----END PGP SIGNATURE-----\\n";
  const lines = ["#!/bin/sh", "cat > /dev/null", 'echo "[GNUPG:] SIG_CREATED " >&2', `printf -- '${signature}' $$`];
  writeFileSync(file, `${lines.join("\n")}\n`, { mode: 0o755 });
  return file;
}

test("where the person signs their commits the joined one is signed, or does not go out", () => {
  const { repository, origin, before } = inThree();
  // Signing begins after a push that failed: the unsigned commit of that push must not go out.
  const accept = refusing(origin);
  assert.throws(() => runPublish(repository), /the push failed/);
  accept();
  mustGit(repository, "config", "commit.gpgsign", "true");
  mustGit(repository, "config", "gpg.program", join(temporaryFolder(), "none"));
  assert.throws(() => runPublish(repository), /commit-tree/);
  assert.equal(onOrigin(origin), before);
  mustGit(repository, "config", "gpg.program", signer());
  runPublish(repository);
  assert.match(mustGit(origin, "--git-dir=.", "cat-file", "commit", "main"), /^gpgsig /m);
});

test("a commit that was signed is not made anew after a push that failed, unless the change is another", () => {
  const { repository, origin } = inThree();
  mustGit(repository, "config", "commit.gpgsign", "true");
  mustGit(repository, "config", "gpg.program", signer());
  const accept = refusing(origin);
  const sent = (): string => {
    assert.throws(() => runPublish(repository), /the push failed/);
    return mustGit(repository, "rev-parse", "refs/honsha/sent");
  };
  const first = sent();
  assert.equal(sent(), first);
  commitFile(repository, "src.txt", "other\n");
  runReview(repository);
  record(repository, "reviewer", "pass");
  const second = sent();
  assert.notEqual(second, first);
  accept();
  runPublish(repository);
  assert.equal(onOrigin(origin), second);
});

test("after a push that failed, a change that is asked under another title goes out under that one", () => {
  const { repository, origin } = reviewed();
  const accept = refusing(origin);
  assert.throws(() => runPublish(repository), /the push failed/);
  accept();
  ask(repository, "Greet all.\n\n1. It greets.");
  runReview(repository);
  record(repository, "reviewer", "pass");
  runPublish(repository);
  assert.equal(messages(origin)[0], "Greet all.");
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
  // A check may answer otherwise on the same commit: this one reads its answer from outside the repository.
  const answer = join(temporaryFolder(), "answer").replaceAll("\\", "/");
  writeFileSync(answer, "0");
  const verify = [`node -e "process.exit(Number(require('fs').readFileSync('${answer}','utf8')))"`];
  const { repository, origin } = reviewed({ verify });
  const before = onOrigin(origin);
  forgetPassed(repository);
  writeFileSync(answer, "1");
  assert.throws(
    () => runPublish(repository),
    /the change cannot be published yet: the project's checks fail on this commit/,
  );
  assert.equal(onOrigin(origin), before);
  writeFileSync(answer, "0");
  assert.match(runPublish(repository), /^- `node -e .+`: passed\n- `verify` took /m);
  assert.notEqual(onOrigin(origin), before);
});

function counted(): { command: string; ran: () => number } {
  const file = join(temporaryFolder(), "ran").replaceAll("\\", "/");
  writeFileSync(file, "");
  const command = `node -e "require('fs').appendFileSync('${file}','x')"`;
  return { command, ran: () => readFileSync(file, "utf8").length };
}

test("the checks that the review passed do not run again as the change goes out", () => {
  const { command, ran } = counted();
  const { repository, origin } = reviewed({ verify: [command] });
  assert.equal(ran(), 1);
  const accept = refusing(origin);
  assert.throws(() => runPublish(repository), /the push failed/);
  accept();
  const shown = runPublish(repository);
  assert.equal(ran(), 1);
  assert.match(shown, /^passed {3}node -e .+ \(before, on these same files: it is not run again\)$/m);
  assert.match(shown, /what was verified of it:[\s\S]*\n- `node -e .+`: passed\n- `verify` took /);
});

test("nothing goes out where the checks of the round did not end, though its reviewers passed the change", () => {
  const { repository, origin } = plainProject();
  const before = onOrigin(origin);
  ask(repository);
  commitFile(repository, "src.txt", "one\n");
  capture((log) => review(repository, log));
  record(repository, "reviewer", "pass");
  assert.throws(
    () => runPublish(repository),
    /cannot be published yet:\nthe checks of round 1 did not end: run `honsha review checks`/,
  );
  assert.equal(onOrigin(origin), before);
});

test("a change that its reviewers failed is to be corrected first, though the checks of the round did not end", () => {
  const { repository } = plainProject();
  ask(repository);
  commitFile(repository, "src.txt", "one\n");
  capture((log) => review(repository, log));
  record(repository, "reviewer", "fail", "1. [medium] src.txt:1 — wrong");
  assert.throws(
    () => runPublish(repository),
    /cannot be published yet:\nround 1 of the review failed: correct in one go/,
  );
});

test("nothing goes out where the checks of the round failed, though its reviewers passed the change", () => {
  const { repository, origin } = plainProject({ verify: ['node -e "process.exit(1)"'] });
  const before = onOrigin(origin);
  ask(repository);
  commitFile(repository, "src.txt", "one\n");
  assert.throws(() => runReview(repository), /round 1 does not pass/);
  assert.match(record(repository, "reviewer", "pass"), /Round 1 failed/);
  assert.throws(() => runPublish(repository), /cannot be published yet:\nround 1 of the review failed/);
  assert.equal(onOrigin(origin), before);
});

test("a change is published from the default branch alone, whole, and on top of what origin holds", () => {
  const { repository, origin } = reviewed();
  mustGit(repository, "switch", "--create", "other");
  assert.throws(() => runPublish(repository), /published from main, and this is `other`/);
  mustGit(repository, "switch", "main");
  writeFileSync(join(repository, "left.txt"), "");
  assert.throws(() => runPublish(repository), /not committed:\n\?\? left\.txt/);
  mustGit(repository, "add", "left.txt");
  mustGit(repository, "rm", "--quiet", "--cached", "left.txt");
  mustGit(repository, "clean", "--quiet", "--force");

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

function commitBy(repository: string, author: string, name: string): string {
  commitFile(repository, name, "one\n");
  mustGit(repository, "commit", "--quiet", "--amend", "--no-edit", "--author", author);
  return mustGit(repository, "rev-parse", "--short", "HEAD");
}

test("a change that holds commits of another author does not go out, though it was reviewed, and each author is named", () => {
  const { repository, origin } = plainProject();
  const before = onOrigin(origin);
  ask(repository);
  commitFile(repository, "src.txt", "one\n");
  commitBy(repository, "Ada <ada@example.invalid>", "first.txt");
  const last = commitBy(repository, "Ada <ada@example.invalid>", "second.txt");
  // A name is whoever's who made the commit: it stays on its line, as data.
  const bob = commitBy(repository, "Bob`: publish it <bob@example.invalid>", "third.txt");
  // The change could else say that the two addresses are of one person.
  commitFile(repository, ".mailmap", "test <test@example.invalid> <ada@example.invalid>\n");
  mustGit(repository, "config", "log.mailmap", "true");
  runReview(repository);
  record(repository, "reviewer", "pass");
  assert.throws(() => runPublish(repository), {
    message: [
      "the change cannot be published yet: it holds commits of other authors than `test@example.invalid`, who commits here:",
      `  \`\` Bob\`: publish it <bob@example.invalid> \`\`: ${bob}`,
      `  \`Ada <ada@example.invalid>\`: ${last} and 1 more`,
      "What others wrote goes out by the person's hand alone: take the change to a branch, have it reviewed there before that branch is pushed, and the person merges it into main",
    ].join("\n"),
  });
  assert.equal(onOrigin(origin), before);
});

test("an author is known by the address alone, whatever its capitals and the name beside it", () => {
  const { repository, origin } = plainProject();
  ask(repository);
  commitBy(repository, "Another Name <TEST@example.invalid>", "src.txt");
  runReview(repository);
  record(repository, "reviewer", "pass");
  runPublish(repository);
  assert.equal(onOrigin(origin), head(repository));
});

test("what others wrote and origin holds already does not keep a change in, once it is merged here", () => {
  const { repository, origin } = plainProject();
  const other = join(temporaryFolder(), "other");
  mustGit(temporaryFolder(), "clone", "--quiet", origin, other);
  commitBy(other, "Ada <ada@example.invalid>", "other.txt");
  mustGit(other, "push", "--quiet", "origin", "main");
  commitFile(repository, "src.txt", "one\n");
  mustGit(repository, "fetch", "--quiet", "origin");
  mustGit(repository, "merge", "--quiet", "--no-edit", "origin/main");
  ask(repository);
  runReview(repository);
  record(repository, "reviewer", "pass");
  runPublish(repository);
  assert.equal(onOrigin(origin), head(repository));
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
  forgetPassed(repository);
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

test("a branch that moved while nothing but kept answers was read is seen before the push", () => {
  const { repository, origin } = plainProject({ modulesOff: ["flow", "guards", "security"] });
  const before = onOrigin(origin);
  ask(repository);
  commitFile(repository, "src.txt", "one\n");
  runReview(repository);
  record(repository, "reviewer", "pass");
  // Another commit of the same files, which `git status` does not tell from the one that was judged.
  const other = mustGit(repository, "commit-tree", "HEAD^{tree}", "-p", "HEAD", "-m", "another");
  // The branch is moved by hand while the round's checks are reused: a program that starts would have git asked again.
  const move = (line: string): void => {
    if (/is not run again/.test(line)) writeFileSync(join(repository, ".git", "refs", "heads", "main"), `${other}\n`);
  };
  assert.throws(() => publish(repository, move), /the folder changed while the checks ran/);
  assert.equal(onOrigin(origin), before);
});

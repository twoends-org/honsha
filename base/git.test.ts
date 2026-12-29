import assert from "node:assert/strict";
import { once } from "node:events";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import {
  askingOrigin,
  attributesPassedOver,
  contentsOf,
  diffArgs,
  git,
  gitApart,
  mustDiffNames,
  mustGit,
  tryGit,
  withoutCredentials,
  writePatches,
} from "./git.ts";
import { PLUGIN_ROOT } from "./paths.ts";
import { gitStarterEnvironment, spawnSync } from "./programs.ts";
import { commitFile, isolateGit, scriptsOf, startsOfGit, temporaryFolder, temporaryRepository } from "./testing.ts";
import { test } from "node:test";

isolateGit();

const said = (address: string): string => `fatal: unable to access '${address}': Failed to connect`;

test("what git said is shown without the credentials that an address holds before its host", () => {
  const plain = said("https://example.invalid/team/project.git/");
  for (const held of ["user:made-up-word", "made-up-word", "user:made@up", "x-access-token:made-up-word"]) {
    assert.equal(withoutCredentials(said(`https://${held}@example.invalid/team/project.git/`)), plain, held);
  }
  assert.equal(
    withoutCredentials("To ssh://git@example.invalid/a.git\n ! [rejected] http://u:p@example.invalid:8080/b.git"),
    "To ssh://example.invalid/a.git\n ! [rejected] http://example.invalid:8080/b.git",
  );
  for (const same of [plain, "git@example.invalid:team/project.git", "https://example.invalid/a@b", "a@b", ""]) {
    assert.equal(withoutCredentials(same), same);
  }
});

function changed(settings: Record<string, string>): { repository: string; before: string; after: string } {
  const repository = temporaryRepository();
  for (const [name, text] of Object.entries(settings)) commitFile(repository, name, text);
  commitFile(repository, "src.txt", "one\n");
  const before = mustGit(repository, "rev-parse", "HEAD");
  commitFile(repository, "src.txt", "two\n");
  return { repository, before, after: mustGit(repository, "rev-parse", "HEAD") };
}

test("a diff holds the files as they are held, whatever the attributes and the person's git say of them", () => {
  for (const attribute of ["-diff", "binary", "diff=same"]) {
    const { repository, before, after } = changed({ ".gitattributes": `*.txt ${attribute}\n` });
    mustGit(repository, "config", "diff.same.textconv", "git --version #");
    mustGit(repository, "config", "diff.external", "git --version");
    mustGit(repository, "config", "color.ui", "always");
    assert.match(mustGit(repository, ...diffArgs(repository, before, after)), /^-one\n\+two$/m, attribute);
    assert.equal(tryGit(repository, ...diffArgs(repository, "--quiet", before, after)).ok, false, attribute);
    assert.equal(tryGit(repository, ...diffArgs(repository, "--quiet", after, after)).ok, true, attribute);
  }
});

test("a diff and its list of names hold the commit that a submodule moved to, whatever the settings pass over", () => {
  const { repository, before, after } = changed({
    ".gitmodules": '[submodule "part"]\n\tpath = part\n\turl = ./part\n\tignore = all\n',
  });
  mustGit(repository, "config", "diff.ignoreSubmodules", "all");
  const at = (commit: string): string => {
    mustGit(repository, "update-index", "--add", "--cacheinfo", `160000,${commit},part`);
    mustGit(repository, "commit", "--message", "chore: move the part");
    return mustGit(repository, "rev-parse", "HEAD");
  };
  const [one, other] = [at(before), at(after)];
  assert.deepEqual(mustDiffNames(repository, "--name-only", one, other), ["part"]);
  assert.match(
    mustGit(repository, ...diffArgs(repository, one, other)),
    new RegExp(`^\\+Subproject commit ${after}$`, "m"),
  );
  assert.equal(tryGit(repository, ...diffArgs(repository, "--quiet", one, other)).ok, false);
});

test("a diff asked for from a folder inside the repository holds what is outside it too, whatever git is set to leave out", () => {
  const { repository, before, after } = changed({ "app/a.txt": "a\n" });
  mustGit(repository, "config", "diff.relative", "true");
  const app = join(repository, "app");
  assert.deepEqual(mustDiffNames(app, "--name-only", before, after), ["src.txt"]);
  assert.equal(tryGit(app, ...diffArgs(app, "--quiet", before, after)).ok, false);
});

test("what passes over the attributes is the empty tree, in the hashes of the repository, or null where git knows no such option", () => {
  const repository = temporaryRepository();
  assert.equal(attributesPassedOver(repository), mustGit(repository, "hash-object", "-t", "tree", "--stdin"));
  assert.equal(
    attributesPassedOver(repository, () => ({ ok: false, output: "unknown option: --attr-source" })),
    null,
  );
});

const LIMIT_MS = 60_000;

function shownApart(repository: string, commits?: string): string[] {
  const file = join(temporaryFolder(), "patches");
  writePatches(gitApart(repository, join(temporaryFolder(), "apart"), LIMIT_MS, commits), file, "--format=");
  return [...readFileSync(file, "utf8").matchAll(/^\+(\w+)$/gm)].map(([, line = ""]) => line).toSorted();
}

test("a git folder apart shows every commit that the repository holds, whatever clone it is and whichever hash it takes", () => {
  const origin = temporaryRepository();
  commitFile(origin, "one.txt", "one\n");
  commitFile(origin, "two.txt", "two\n");
  mustGit(origin, "config", "uploadpack.allowFilter", "true");
  const cloned = (...options: string[]): string => {
    const clone = join(temporaryFolder(), "clone");
    mustGit(origin, "clone", "--quiet", ...options, pathToFileURL(origin).href, clone);
    return clone;
  };
  assert.deepEqual(shownApart(origin), ["one", "two"]);
  assert.deepEqual(shownApart(origin, "HEAD~1..HEAD"), ["two"]);
  // The one commit of a shallow clone adds all that it holds.
  assert.deepEqual(shownApart(cloned("--depth=1")), ["one", "two"]);
  const partial = ["--filter=blob:none", "--no-checkout"];
  assert.deepEqual(shownApart(cloned(...partial)), ["one", "two"]);
  mustGit(origin, "mv", "one.txt", "moved.txt");
  mustGit(origin, "commit", "--message", "Move it");
  assert.deepEqual(shownApart(cloned(...partial), "HEAD~1..HEAD"), ["one"]);

  const other = temporaryFolder();
  mustGit(other, "init", "--quiet", "--object-format=sha256");
  assert.deepEqual(shownApart(other), []);
  commitFile(other, "one.txt", "one\n");
  const beside = join(temporaryFolder(), "beside");
  mustGit(other, "worktree", "add", "--quiet", "--detach", beside);
  commitFile(beside, "two.txt", "two\n");
  assert.deepEqual(shownApart(other), ["one", "two"]);
});

test("where git cannot show the commits of a folder apart, whoever asks is told why", () => {
  const repository = temporaryRepository();
  commitFile(repository, "one.txt", "one\n");
  const apart = gitApart(repository, join(temporaryFolder(), "apart"), LIMIT_MS);
  const blob = mustGit(repository, "rev-parse", "HEAD:one.txt");
  const elsewhere = temporaryFolder();
  cpSync(join(repository, ".git", "objects"), elsewhere, { recursive: true });
  rmSync(join(repository, ".git", "objects", blob.slice(0, 2), blob.slice(2)));
  assert.throws(
    () => writePatches(apart, join(temporaryFolder(), "patches")),
    new RegExp(`^Error: git log failed: .*${blob}`),
  );
  // What the process's own says of other places for the objects still holds.
  process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES = elsewhere;
  try {
    assert.deepEqual(shownApart(repository), ["one"]);
  } finally {
    delete process.env.GIT_ALTERNATE_OBJECT_DIRECTORIES;
  }
});

test("a git that takes longer in a folder apart than it may is stopped", () => {
  const repository = temporaryRepository();
  commitFile(repository, "long.txt", "one\n".repeat(2_000_000));
  const apart = gitApart(repository, join(temporaryFolder(), "apart"), 1);
  assert.throws(() => writePatches(apart, join(temporaryFolder(), "patches")), /^Error: git log failed: .*ETIMEDOUT/);
});

test("what hashes of files stand for is given in their order, however much is held at once, and one that lacks is said", () => {
  const repository = temporaryRepository();
  const texts = ["four", "", "\0\n\n", "no end", "\u00e0\n"];
  for (const [at, text] of texts.entries()) commitFile(repository, `${at}.txt`, text);
  const hashes = texts.map((_, at) => mustGit(repository, "rev-parse", `HEAD:${at}.txt`));
  const apart = gitApart(repository, join(temporaryFolder(), "apart"), LIMIT_MS);
  const given = (asked: string[], limits = {}) => [...contentsOf(apart, asked, limits)].map((each) => each?.toString());
  for (const limits of [{ heldBytes: 1 }, { heldBytes: 5 }, {}])
    assert.deepEqual(given([...hashes, ...hashes], limits), [...texts, ...texts]);
  assert.deepEqual(given(hashes, { largestBytes: 3 }), [undefined, "", "\0\n\n", undefined, "\u00e0\n"]);
  assert.deepEqual(given([]), []);
  assert.throws(() => given([...hashes, "1".repeat(40)]), /the repository lacks a file that a commit names/);
});

test("the remote of a partial clone that never answers is waited for no longer than the limit", async () => {
  const repository = temporaryRepository();
  commitFile(repository, "one.txt", "one\n");
  mustGit(repository, "config", "uploadpack.allowFilter", "true");
  const clone = join(temporaryFolder(), "clone");
  mustGit(repository, "clone", "--quiet", "--no-checkout", "--filter=blob:none", pathToFileURL(repository).href, clone);
  // The system takes the call, and the server hangs up only once this process no longer waits for git.
  const server = createServer((socket) => socket.destroy()).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  mustGit(clone, "remote", "set-url", "origin", `git://127.0.0.1:${address.port}/none.git`);
  const started = Date.now();
  gitApart(clone, join(temporaryFolder(), "apart"), 1000);
  assert.ok(Date.now() - started < 20_000);
  server.close();
});

test("where git is too old to compare commits by what they hold, the command stops and says which git it needs", () => {
  const repository = temporaryRepository();
  // Any git refuses an option that it does not know in the same words: this one stands for the one that an old git lacks.
  const asked = ["--attr-source-that-git-lacks", "diff"];
  const needs =
    "git is older than 2.41, the oldest that the plugin can compare commits with: `honsha doctor` says how to update it";
  assert.throws(() => mustGit(repository, ...asked), { message: needs });
  assert.deepEqual(tryGit(repository, ...asked), { ok: false, output: needs });
  assert.throws(() => mustGit(repository, "--no-such-option"), /unknown option: --no-such-option/);
});

test("no script asks git for a diff in a way of its own: each takes the arguments from git.ts", () => {
  const own = scriptsOf(PLUGIN_ROOT)
    .filter((file) => !file.endsWith(".test.ts"))
    .filter((file) => /["'`]diff(-tree|-index)?["'`]/.test(readFileSync(join(PLUGIN_ROOT, file), "utf8")));
  assert.deepEqual(own, ["base/git.ts"]);
});

test("a log that says what commits changed is asked for in git.ts, and where a merged work is looked for", () => {
  // A `show` of no file, as `<commit>:<path>` names one, prints a diff with no option at all.
  const shows =
    /"show",(?!\s*`[^`]*:)|"(?:log|show)",[^;]*"(?:-[puc]|-U\d+|--cc|--patch|--raw|--name-only|--name-status|--(?:num|short)?stat)"/;
  assert.deepEqual(scriptsWith(shows), ["base/git.ts", "modules/flow/merged.ts"]);
});

const scriptsWith = (held: RegExp): string[] =>
  scriptsOf(PLUGIN_ROOT)
    .filter((file) => !/(?:\.test|testing)\.ts$/.test(file))
    .filter((file) => held.test(readFileSync(join(PLUGIN_ROOT, file), "utf8")))
    .toSorted();

test("git is started by git.ts alone, but where the doctor asks for its version: no other script names it as a program", () => {
  const naming = scriptsWith(/(["'`])git(?:\1|\.exe| -)/);
  const startNone = [
    // The guard's name for the program of the lines that it judges.
    "modules/guards/module.ts",
    "modules/guards/shell.ts",
    // A command of gitleaks.
    "modules/security/scan.ts",
  ];
  assert.deepEqual(naming, ["base/git.ts", "base/tools.ts", ...startNone]);
});

test("a shell, which could start git by a line, is started by these scripts alone", () => {
  const starting = scriptsWith(
    /\bshell: true\b|\brunInShell\(|\bspawn(?:Sync)?\(shell\b|"(?:ba)?sh"|"(?:cmd|powershell|pwsh)\b/,
  );
  const profileCommands = [
    "base/commands.ts",
    "base/supervise.ts",
    "modules/dependencies/outdated.ts",
    "modules/quality/run.ts",
    "modules/review/publish.ts",
  ];
  // The doctor asks each tool for its version, and the tests run in a container.
  assert.deepEqual(starting, [...profileCommands, "base/tools.ts", "dev/linux.ts"].toSorted());
});

test("a git that reads for the plugin, or that a program of its starts, does not run the program of `core.fsmonitor`", () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "a\n");
  const mark = join(temporaryFolder(), "mark").replaceAll("\\", "/");
  mustGit(repository, "config", "core.fsmonitor", `echo ran > "${mark}"`);
  const runs = (act: () => unknown): boolean => {
    rmSync(mark, { force: true });
    act();
    return existsSync(mark);
  };
  const tree = join(temporaryFolder(), "tree");
  const byHand = (...args: string[]) => spawnSync("git", args, { cwd: repository, encoding: "utf8" });
  const started = () => spawnSync("git", ["status"], { cwd: repository, env: gitStarterEnvironment() });
  assert.equal(
    runs(() => mustGit(repository, "status", "--porcelain")),
    false,
  );
  assert.equal(
    runs(() => mustGit(repository, "ls-files")),
    false,
  );
  assert.equal(runs(started), false);
  mustGit(repository, "worktree", "add", "--quiet", "--detach", tree);
  assert.equal(
    runs(() => mustGit(repository, "worktree", "remove", tree)),
    false,
  );
  // By hand each runs it, so the test would see it.
  mustGit(repository, "worktree", "add", "--quiet", "--detach", tree);
  for (const args of [["status"], ["ls-files"], ["worktree", "remove", tree]])
    assert.equal(
      runs(() => byHand(...args)),
      true,
      args.join(" "),
    );
});

test("a hook of the project's own that git starts for the plugin works in a bare repository as by hand", () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "one\n");
  const bare = temporaryFolder();
  mustGit(bare, "init", "--quiet", "--bare");
  const hook = join(repository, ".git", "hooks", "post-checkout");
  writeFileSync(hook, `#!/bin/sh\ncd '${bare.replaceAll("\\", "/")}' && unset GIT_DIR && git rev-parse --git-dir\n`, {
    mode: 0o755,
  });
  assert.deepEqual(tryGit(repository, "switch", "--create", "other").ok, true);
  assert.equal(tryGit(bare, "rev-parse", "--git-dir").ok, false);
});

test("an origin that takes the call and never answers is waited for no longer than the limit, and asks for no password", async () => {
  const repository = temporaryRepository();
  // The system accepts for the server, which never answers: this process is blocked while it waits for git.
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  mustGit(repository, "remote", "add", "origin", `git://127.0.0.1:${address.port}/none.git`);
  const started = Date.now();
  const { ok, output } = askingOrigin(repository, ["fetch", "--quiet", "origin"], 1000);
  assert.deepEqual({ ok, output }, { ok: false, output: "git gave no answer within 1 s, and was stopped" });
  assert.ok(Date.now() - started < 20_000);
  server.close();

  mkdirSync(join(repository, ".git", "hooks"), { recursive: true });
  const hook = '#!/bin/sh\necho "$GIT_TERMINAL_PROMPT $GCM_INTERACTIVE"\nexit 1\n';
  writeFileSync(join(repository, ".git", "hooks", "pre-push"), hook, { mode: 0o755 });
  mustGit(repository, "remote", "set-url", "origin", temporaryRepository());
  commitFile(repository, "a.txt", "a\n");
  assert.match(askingOrigin(repository, ["push", "origin", "HEAD:refs/heads/new"]).output, /^0 never$/m);
});

test("an origin that wants a password opens no window of the system's, and a program that git was given answers", async () => {
  const repository = temporaryRepository();
  // The server needs a thread of its own, since this one is blocked while it waits for git.
  const text =
    "const server = require('node:http').createServer((_, answer) => answer.writeHead(401, { 'WWW-Authenticate': 'Basic realm=\"x\"' }).end()); " +
    "server.listen(0, '127.0.0.1', () => require('node:worker_threads').parentPort.postMessage(server.address().port));";
  const server = new Worker(text, { eval: true });
  const [port] = await once(server, "message");
  mustGit(repository, "remote", "add", "origin", `http://127.0.0.1:${String(port)}/none.git`);
  const folder = temporaryFolder().replaceAll("\\", "/");
  const asks = (name: string): string => {
    writeFileSync(join(folder, name), `#!/bin/sh\necho x > '${folder}/${name}.ran'\necho made-up\n`, { mode: 0o755 });
    return `${folder}/${name}`;
  };
  const before = { SSH_ASKPASS: process.env["SSH_ASKPASS"], GIT_ASKPASS: process.env["GIT_ASKPASS"] };
  try {
    delete process.env["GIT_ASKPASS"];
    process.env["SSH_ASKPASS"] = asks("window");
    const refused = askingOrigin(repository, ["fetch", "--quiet", "origin"]);
    assert.equal(refused.ok, false);
    assert.match(refused.output, /terminal prompts disabled/);
    assert.ok(!existsSync(join(folder, "window.ran")));
    process.env["GIT_ASKPASS"] = asks("given");
    assert.equal(askingOrigin(repository, ["fetch", "--quiet", "origin"]).ok, false);
    assert.ok(existsSync(join(folder, "given.ran")));
  } finally {
    for (const [name, value] of Object.entries(before))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    await server.terminate();
  }
});

test("an answer that is longer than what is read of git is said to be so", () => {
  const repository = temporaryRepository();
  commitFile(repository, "long.txt", "a".repeat(65 * 1024 * 1024));
  assert.throws(() => mustGit(repository, "show", "HEAD:long.txt"), /git show answered with more than the 64 MiB/);
  assert.throws(
    () => mustGit(repository, "--no-pager", "-c", "a.b=c", "show", "HEAD:long.txt"),
    /^Error: git show answered with/,
  );
});

test("a question on the commits is asked once, until a program starts that may change what they are", () => {
  const repository = temporaryRepository();
  commitFile(repository, "one.txt", "one\n");
  const head = (): string | null => git(repository, "rev-parse", "HEAD");
  const added = (): string | null => git(repository, "rev-parse", "--verify", "--quiet", "refs/heads/added");
  const first = head();
  assert.equal(added(), null);
  // Both questions on the commits were asked above, so only `status` and `config` start git.
  const starts = startsOfGit(() => {
    for (let time = 0; time < 2; time++) {
      assert.equal(head(), first);
      assert.equal(added(), null);
      assert.equal(git(repository, "status", "--porcelain"), "");
      assert.equal(git(repository, "config", "--get", "honsha.none"), null);
    }
  });
  assert.equal(starts.length, 4);
  assert.ok(starts.every((words) => /(status --porcelain|config --get honsha\.none)$/.test(words)));

  // A diff of two commits reads them alone; one with the folder reads its files, and one with `--output` writes one.
  commitFile(repository, "one.txt", "more\n");
  const names = (...of: string[]): string[] => mustDiffNames(repository, "--name-only", ...of, "--");
  const diffs = startsOfGit(() => {
    for (let time = 0; time < 2; time++) {
      assert.deepEqual(names(first ?? "", "HEAD"), ["one.txt"]);
      assert.deepEqual(names(first ?? ""), ["one.txt"]);
      mustGit(
        repository,
        ...diffArgs(repository, `--output=${join(repository, ".git", "out")}`, first ?? "", "HEAD", "--"),
      );
    }
  });
  assert.equal(diffs.filter((words) => words.includes(" diff ")).length, 1 + 2 + 2, diffs.join("\n"));
  mustGit(repository, "reset", "--quiet", "--hard", first ?? "");

  // A git that writes has them asked again, also where it is not started by `git.ts`.
  mustGit(repository, "branch", "added");
  assert.equal(added(), first);
  commitFile(repository, "one.txt", "two\n");
  const second = head();
  assert.notEqual(second, first);
  spawnSync("git", ["reset", "--quiet", "--hard", "added"], { cwd: repository });
  assert.equal(head(), first);
  // The answer is the folder's own.
  assert.notEqual(git(temporaryRepository(), "rev-parse", "HEAD"), first);
});

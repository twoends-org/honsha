import assert from "node:assert/strict";
import { cpSync, mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "./git.ts";
import { guardedRoot } from "./hook.ts";
import { PLUGIN_ROOT } from "./paths.ts";
import { spawnSync } from "./programs.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "./testing.ts";

isolateGit();

/** Where a path leads: git may name a folder in a form other than Node's, as by its long name on Windows. */
function real(path: string | null): string | null {
  return path === null ? null : realpathSync.native(path);
}

test("a project is guarded by its own profile, and a worktree without one by its repository's", () => {
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "# A project\n");
  mustGit(repository, "branch", "side");
  commitFile(repository, "honsha.json", "{}\n");
  mkdirSync(join(repository, "src"));
  assert.equal(guardedRoot(join(repository, "src")), repository);
  mustGit(repository, "worktree", "add", ".side", "side");
  assert.equal(real(guardedRoot(join(repository, ".side"))), real(repository));
  const elsewhere = join(temporaryFolder(), "side");
  mustGit(repository, "worktree", "add", "--detach", elsewhere, "side");
  assert.equal(real(guardedRoot(elsewhere)), real(repository));
});

test("a repository without a profile, nested in a project's folder or not, and a folder in none, are not guarded", () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  const nested = join(repository, "vendor", "other");
  mkdirSync(nested, { recursive: true });
  mustGit(nested, "init", "--initial-branch", "main");
  assert.equal(guardedRoot(nested), null);
  assert.equal(guardedRoot(temporaryRepository()), null);
  assert.equal(guardedRoot(temporaryFolder()), null);
  // A folder that is gone is asked of no git: its project is found as for any folder, or none is.
  assert.equal(guardedRoot(join(repository, "gone")), repository);
  assert.equal(guardedRoot(join(nested, "gone")), null);
});

test("a profile below the top of its repository is judged by where neither the top nor the main folder holds one", () => {
  const repository = temporaryRepository();
  commitFile(repository, "part/honsha.json", "{}\n");
  mustGit(repository, "branch", "side");
  const part = join(repository, "part");
  assert.equal(guardedRoot(part), part);
  commitFile(repository, "honsha.json", "{}\n");
  assert.equal(guardedRoot(part), repository);
  // In a worktree whose top holds none, the main folder's comes before it.
  mustGit(repository, "worktree", "add", ".side", "side");
  assert.equal(real(guardedRoot(join(repository, ".side", "part"))), real(repository));
});

test("a worktree of a bare repository is not guarded by a profile beside the repository", () => {
  const source = temporaryRepository();
  commitFile(source, "a.txt", "a\n");
  const holder = temporaryFolder();
  writeFileSync(join(holder, "honsha.json"), "{}\n");
  const bare = join(holder, "repository.git");
  mustGit(holder, "clone", "--bare", source, bare);
  const worktree = join(temporaryFolder(), "main");
  mustGit(bare, "--git-dir=.", "worktree", "add", worktree, "main");
  assert.equal(guardedRoot(worktree), null);
});

/** `code` runs in a process of its own, as a hook does, with a text that a terminal would obey as `odd`. */
function endOfCode(code: string) {
  const script = `import { endHook, tell } from "./base/hook.ts"; const odd = "one\\u001b[2K\\u202etwo\\n"; ${code}`;
  const { status, stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: PLUGIN_ROOT,
    encoding: "utf8",
  });
  return { status, stdout, stderr };
}

test("no control character of what a hook says reaches a terminal or the session, be it a refusal, an error or an answer", () => {
  const shown = String.raw`one\u001b[2K\u202etwo` + "\n";
  assert.deepEqual(endOfCode('endHook("it failed", () => odd);'), {
    status: 2,
    stdout: "",
    stderr: `honsha: ${shown}\n`,
  });
  assert.deepEqual(endOfCode('endHook("it failed", () => { throw new Error(odd); });'), {
    status: 1,
    stdout: "",
    stderr: `honsha: it failed: ${shown}\n`,
  });
  assert.deepEqual(endOfCode("tell(odd);"), { status: 0, stdout: shown, stderr: "" });
});

/** Runs a hook of a copy of the plugin whose one module is `module`, in a project. */
function endOfHook(module: string, hook: string, input: object) {
  const plugin = temporaryFolder();
  for (const name of ["base", "package.json"]) cpSync(join(PLUGIN_ROOT, name), join(plugin, name), { recursive: true });
  mkdirSync(join(plugin, "modules", "odd"), { recursive: true });
  writeFileSync(join(plugin, "modules", "odd", "module.ts"), module);
  const project = temporaryRepository();
  writeFileSync(join(project, "honsha.json"), "{}\n");
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(plugin, "base", hook)], {
    input: JSON.stringify({ cwd: project, ...input }),
    encoding: "utf8",
  });
  return { status, stdout, stderr };
}

test("an error of the hook of a session's start, or of an agent's, is said with no control character, and stops neither", () => {
  const fails = 'throw new Error("one\\u001b[2K\\u202etwo");';
  const shown = String.raw`one\u001b[2K\u202etwo`;
  assert.deepEqual(
    endOfHook(`export default { name: "odd", always: true, start: () => { ${fails} } };`, "hook-start.ts", {}),
    { status: 1, stdout: "", stderr: `honsha: the start hook failed: ${shown}\n` },
  );
  const agent = { tool_input: { subagent_type: "honsha:reviewer", prompt: "Pack: a.md" } };
  assert.deepEqual(endOfHook(fails, "hook-agent.ts", agent), {
    status: 1,
    stdout: "",
    stderr: `honsha: the agent hook failed, and the agent starts: ${shown}\n`,
  });
});

function withWorktree(): { repository: string; worktree: string } {
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "# A project\n");
  const worktree = join(temporaryFolder(), "tree");
  mustGit(repository, "worktree", "add", "--detach", worktree);
  return { repository, worktree };
}

test("a main folder whose profile is a link guards nothing, as one without a profile: not itself, nor its worktrees", () => {
  const { repository, worktree } = withWorktree();
  // A junction, which Windows lets anyone make; elsewhere a link to a folder.
  symlinkSync(temporaryFolder(), join(repository, "honsha.json"), "junction");
  assert.equal(guardedRoot(repository), null);
  assert.equal(guardedRoot(worktree), null);
});

test("a main folder whose profile is a link to another's profile guards nothing either", (t) => {
  const { repository, worktree } = withWorktree();
  const other = temporaryFolder();
  writeFileSync(join(other, "honsha.json"), "{}\n");
  try {
    symlinkSync(join(other, "honsha.json"), join(repository, "honsha.json"), "file");
  } catch {
    t.skip("this machine lets no link be made");
    return;
  }
  assert.equal(guardedRoot(repository), null);
  assert.equal(guardedRoot(worktree), null);
});

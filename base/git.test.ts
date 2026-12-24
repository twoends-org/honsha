import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { attributesPassedOver, diffArgs, mustDiffNames, mustGit, tryGit, withoutCredentials } from "./git.ts";
import { PLUGIN_ROOT } from "./paths.ts";
import { commitFile, isolateGit, scriptsOf, temporaryFolder, temporaryRepository } from "./testing.ts";
import { test } from "node:test";

isolateGit();

/** What git says where it cannot reach an address. */
const said = (address: string): string => `fatal: unable to access '${address}': Failed to connect`;

test("what git said is shown without the credentials that an address holds before its host", () => {
  const plain = said("https://example.invalid/team/project.git/");
  for (const held of ["user:made-up-word", "made-up-word", "user:made@up", "x-access-token:made-up-word"]) {
    assert.equal(withoutCredentials(said(`https://${held}@example.invalid/team/project.git/`)), plain, held);
  }
  // Each address of the text, of any scheme, and nothing else of it.
  assert.equal(
    withoutCredentials("To ssh://git@example.invalid/a.git\n ! [rejected] http://u:p@example.invalid:8080/b.git"),
    "To ssh://example.invalid/a.git\n ! [rejected] http://example.invalid:8080/b.git",
  );
  for (const same of [plain, "git@example.invalid:team/project.git", "https://example.invalid/a@b", "a@b", ""]) {
    assert.equal(withoutCredentials(same), same);
  }
});

/** A repository whose last commit changes one file, after a commit that adds it and each of these files. */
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

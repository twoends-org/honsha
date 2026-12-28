import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { hookTemplate } from "../../base/git-hooks.ts";
import { mustGit } from "../../base/git.ts";
import { parseProfile } from "../../base/profile.ts";
import { projectAt } from "../../base/project.ts";
import {
  commitFile,
  copyOf,
  isolateGit,
  noRefusal,
  refusingNewFiles,
  temporaryFolder,
  temporaryRepository,
} from "../../base/testing.ts";
import { DOCUMENTS, init, isTemplate } from "./init.ts";

isolateGit();

const templates = (root: string): string[] => DOCUMENTS.filter((name) => isTemplate(root, `docs/project/${name}`));

function runInit(folder: string, hooks?: "replace" | "integrate", branch?: string): string[] {
  const lines: string[] = [];
  init(folder, (line) => lines.push(line), { hooks, branch });
  return lines;
}

let withCommit: string | undefined;

function startedRepository(): string {
  if (withCommit === undefined) {
    withCommit = temporaryRepository();
    commitFile(withCommit, "README.md", "A project.\n");
  }
  return copyOf(withCommit);
}

test("it writes the profile, the documents and the guard", () => {
  const repository = startedRepository();
  const lines = runInit(repository);
  assert.match(
    lines.join("\n"),
    /what was created is a change like any other\. A work is opened with `honsha work new`/,
  );
  assert.doesNotMatch(runInit(repository).join("\n"), /Next/);
  assert.deepEqual(parseProfile(readFileSync(join(repository, "honsha.json"), "utf8")).defaultBranch, "main");
  for (const name of ["vision.md", "architecture.md", "conventions.md", "data-model.md"]) {
    assert.ok(existsSync(join(repository, "docs", "project", name)), name);
  }
  assert.deepEqual(templates(repository), DOCUMENTS);
  const vision = join(repository, "docs", "project", "vision.md");
  // A formatter that wraps the note anew leaves it the note.
  writeFileSync(
    vision,
    "# Vision\n\n> Replace each placeholder and delete this note once the file holds real\n> content.\n",
  );
  assert.equal(templates(repository).length, 4);
  // A written document is one whose opening note is gone, whatever it quotes further down.
  writeFileSync(
    vision,
    "# Vision\n\nA library of one function.\n\n> delete this note once the file holds real content\n",
  );
  assert.equal(templates(repository).length, 3);
  assert.deepEqual(templates(startedRepository()), []);
  for (const hook of ["pre-push", "commit-msg", "pre-commit"]) {
    assert.ok(existsSync(join(repository, ".git", "hooks", hook)), hook);
  }
  for (const title of ["the pre-push guard", "the commit check", "the secret check"]) {
    assert.ok(lines.includes(`created  ${title}`), title);
  }
});

test("where a git hook of the repository's own is in the way it asks, and does what the person chose", () => {
  const repository = startedRepository();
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

  const other = startedRepository();
  mkdirSync(join(other, ".git", "hooks"), { recursive: true });
  writeFileSync(join(other, ".git", "hooks", "pre-push"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const replaced = runInit(other, "replace").find((line) => line.includes("the pre-push guard")) ?? "";
  assert.match(replaced, /^replaced the pre-push guard: the pre-push hook that was there is gone/);
  assert.ok(!existsSync(join(other, ".git", "hooks", "pre-push.own")));
});

test("where git looks for the hooks elsewhere it writes nothing there, and says what the person can do by hand", () => {
  const repository = startedRepository();
  mustGit(repository, "config", "core.hooksPath", ".githooks");
  const folder = join(repository, ".githooks");
  const file = join(folder, "commit-msg");
  const template = hookTemplate("commit-msg");
  const t = template.replaceAll("\\", "/");
  const commitCheck = (hooks?: "replace" | "integrate"): string =>
    runInit(repository, hooks).find((line) => line.includes("the commit check")) ?? "";
  assert.equal(
    commitCheck(),
    `skipped  the commit check: git looks for the hooks in \`.githooks\` (\`core.hooksPath\`), where the plugin writes nothing, and no commit-msg hook is there. The person copies \`${t}\` into that folder as \`commit-msg\`, as a file that can be run (where git tracks it, \`git update-index --chmod=+x\`, with its path, has it so in every clone); or, where that is no folder of hooks, takes the key away where \`git config --show-origin core.hooksPath\` says that it is set, and the plugin places its own`,
  );
  mkdirSync(folder);
  writeFileSync(file, readFileSync(template, "utf8"), { mode: 0o755 });
  assert.equal(commitCheck(), "kept     the commit check, in `.githooks` (`core.hooksPath`)");
  const waiting = `waiting  the commit check: git looks for the hooks in \`.githooks\` (\`core.hooksPath\`), where the plugin writes nothing, and what is there as commit-msg is not the plugin's text of today in a file that git runs, or cannot be read. The person copies \`${t}\` over it, as a file that can be run (where git tracks it, \`git update-index --chmod=+x\`, with its path, has it so in every clone), with a hook of their own renamed \`commit-msg.own\`, which it runs after itself; or leaves theirs, where it runs the plugin's`;
  for (const text of [`${readFileSync(template, "utf8")}# an older text\n`, "#!/bin/sh\nexit 0\n"]) {
    writeFileSync(file, text);
    assert.equal(commitCheck(), waiting);
    assert.equal(commitCheck("replace"), waiting);
  }
  assert.equal(readFileSync(file, "utf8"), "#!/bin/sh\nexit 0\n");
  assert.ok(!existsSync(join(repository, ".git", "hooks", "commit-msg")));
  mustGit(repository, "config", "core.hooksPath", "hk\nok");
  assert.match(
    commitCheck(),
    /^skipped {2}the commit check: git looks for the hooks in `"hk\\nok"` \(`core\.hooksPath`\)/,
  );
});

test("a hook in the way that is no file is left as it is, whatever the person chose", () => {
  const repository = startedRepository();
  const hook = join(repository, ".git", "hooks", "commit-msg");
  rmSync(hook, { force: true });
  mkdirSync(hook, { recursive: true });
  for (const hooks of [undefined, "replace", "integrate"] as const) {
    assert.equal(
      runInit(repository, hooks).find((line) => line.includes("the commit check")),
      "skipped  the commit check: what stands under the name commit-msg in the repository's hooks folder cannot be read or moved, or is no file, so the plugin cannot place its hook there whatever the person chooses, and nothing was changed. Tell the person",
    );
  }
  assert.ok(statSync(hook).isDirectory());
  assert.ok(!existsSync(`${hook}.own`));
});

test("a hook that cannot be placed or renewed in the hooks folder is skipped, and said so", { skip: noRefusal }, () => {
  const repository = startedRepository();
  runInit(repository);
  const hooks = join(repository, ".git", "hooks");
  writeFileSync(join(hooks, "commit-msg"), `${readFileSync(hookTemplate("commit-msg"), "utf8")}# an older text\n`);
  rmSync(join(hooks, "pre-commit"));
  const lines = refusingNewFiles(hooks, () => runInit(repository));
  assert.ok(
    lines.includes(
      "skipped  the commit check: the copy of it in the repository's hooks folder is not the plugin's text of today, and cannot be renewed: another program holds it, or the folder refuses a new file. It stays as it is. Tell the person",
    ),
    lines.join("\n"),
  );
  assert.ok(
    lines.includes(
      "skipped  the secret check: the repository's hooks folder refuses a new file, so the plugin cannot place its hook there. Tell the person",
    ),
    lines.join("\n"),
  );
});

test("run again, it changes nothing that the project wrote", () => {
  const repository = startedRepository();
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
  commitFile(repository, "README.md", "A project.\n");
  runInit(repository);
  const profile = parseProfile(readFileSync(join(repository, "honsha.json"), "utf8"));
  assert.equal(profile.provider, "github");
  assert.equal(profile.defaultBranch, "trunk");
});

test("a new profile holds the defaults of the activities, for the project to change", () => {
  const repository = startedRepository();
  runInit(repository);
  assert.deepEqual(JSON.parse(readFileSync(join(repository, "honsha.json"), "utf8")).activities, {
    plan: { effort: "high" },
    code: { effort: "high" },
    review: { effort: "xhigh" },
  });
});

function providerOf(address: string): string {
  const repository = startedRepository();
  mustGit(repository, "remote", "add", "origin", address);
  runInit(repository);
  return parseProfile(readFileSync(join(repository, "honsha.json"), "utf8")).provider;
}

test("a GitHub Enterprise server is GitHub, and a host that is not GitHub is another", () => {
  assert.equal(providerOf("https://github.example.com/team/project.git"), "github");
  assert.equal(providerOf("git@example.invalid:team/project.git"), "other");
});

const asksWhoReads = (repository: string): string[] =>
  runInit(repository).filter((line) => line.startsWith("waiting  `public` in honsha.json: "));

test("where the plugin knows no host to ask, it has the person asked who can read the repository until the profile says it", () => {
  const known = startedRepository();
  mustGit(known, "remote", "add", "origin", "https://github.com/example/example.git");
  assert.deepEqual(asksWhoReads(known), []);
  const other = startedRepository();
  mustGit(other, "remote", "add", "origin", "https://example.invalid/team/project.git");
  for (const repository of [startedRepository(), other]) {
    const [asked = "", ...more] = asksWhoReads(repository);
    assert.match(asked, /the plugin knows no host to ask .+\. Ask the person, .+ write true or false there\./);
    assert.deepEqual(more, []);
    assert.equal(asksWhoReads(repository).length, 1);
    const file = join(repository, "honsha.json");
    const profile = JSON.parse(readFileSync(file, "utf8"));
    for (const said of [true, false]) {
      writeFileSync(file, JSON.stringify({ ...profile, public: said }));
      assert.deepEqual(asksWhoReads(repository), []);
    }
  }
});

const movedToUnknownHost = (merged: object): string => {
  const repository = startedRepository();
  commitFile(repository, "honsha.json", `${JSON.stringify(merged)}\n`);
  mustGit(repository, "switch", "--quiet", "--create", "work/0001-move");
  commitFile(repository, "honsha.json", '{"provider": "other"}\n');
  return repository;
};

test("a branch whose profile names no host that is known has the person asked nothing while the merged one names one, or says that anyone can read it", () => {
  assert.deepEqual(asksWhoReads(movedToUnknownHost({ provider: "github" })), []);
  assert.deepEqual(asksWhoReads(movedToUnknownHost({ provider: "other", public: true })), []);
  assert.equal(asksWhoReads(movedToUnknownHost({ provider: "other", public: false })).length, 1);
});

test("where the clone does not know origin's default branch, the folder's own profile says whether a host is known", () => {
  for (const [provider, asked] of [
    ["github", 0],
    ["other", 1],
  ] as const) {
    const repository = startedRepository();
    commitFile(repository, "honsha.json", `${JSON.stringify({ provider })}\n`);
    for (const branch of ["trunk", "bot"]) mustGit(repository, "update-ref", `refs/remotes/origin/${branch}`, "main");
    assert.throws(() => projectAt(repository), /does not know which branch of origin is its default one/);
    assert.equal(asksWhoReads(repository).length, asked, provider);
  }
});

test("from a folder inside the repository it joins the whole repository", () => {
  const repository = startedRepository();
  const inside = join(repository, "src");
  mkdirSync(inside);
  runInit(inside);
  assert.ok(existsSync(join(repository, "honsha.json")));
  assert.ok(!existsSync(join(inside, "honsha.json")));
});

test("it refuses a profile that is in a folder inside the repository, and writes nothing", () => {
  const repository = startedRepository();
  commitFile(repository, "part/honsha.json", "{}\n");
  mkdirSync(join(repository, "part", "src"));
  assert.throws(
    () => init(join(repository, "part", "src"), () => {}),
    /a folder inside the repository .+: the plugin works/,
  );
  assert.equal(mustGit(repository, "status", "--porcelain"), "");
});

test("it stops at a profile that is wrong, and writes nothing", () => {
  const repository = startedRepository();
  writeFileSync(join(repository, "honsha.json"), '{"provider": "no-such-host"}');
  assert.throws(() => runInit(repository), /"provider" must be/);
  assert.ok(!existsSync(join(repository, "docs")));
});

const NO_FILE =
  /^Error: honsha\.json is there and is no file, as a symbolic link is none: a profile is read through no link, since one that a repository holds may lead out of it\. Nothing was written: tell the person, who puts a file in its place$/;

test("it stops at a profile that is a link, reads nothing through it and writes nothing", () => {
  const repository = startedRepository();
  const outside = temporaryFolder();
  // A junction, which Windows lets anyone make; elsewhere a link to a folder.
  symlinkSync(outside, join(repository, "honsha.json"), "junction");
  assert.throws(() => runInit(repository), NO_FILE);
  assert.ok(!existsSync(join(repository, "docs")));
  assert.ok(!existsSync(join(repository, ".git", "hooks", "pre-push")));
  assert.deepEqual(readdirSync(outside), []);
});

test("it stops at a profile that is a link to a file, one that is there or not: it writes nothing where the link leads", (t) => {
  const linked = startedRepository();
  const broken = startedRepository();
  const outside = temporaryFolder();
  // The profile is wrong, so a read through the link would give another error.
  writeFileSync(join(outside, "profile.json"), '{ "verify": "pnpm test" }\n');
  try {
    symlinkSync(join(outside, "profile.json"), join(linked, "honsha.json"), "file");
    symlinkSync(join(outside, "nowhere.json"), join(broken, "honsha.json"), "file");
  } catch {
    t.skip("this machine lets no link be made");
    return;
  }
  assert.throws(() => runInit(linked), NO_FILE);
  assert.throws(() => runInit(broken), NO_FILE);
  assert.deepEqual(readdirSync(outside), ["profile.json"]);
  for (const repository of [linked, broken]) assert.ok(!existsSync(join(repository, "docs")));
});

test("a document of the project behind a link is not read, so it is no template that is left to write", () => {
  const repository = startedRepository();
  runInit(repository);
  assert.equal(templates(repository).length, 4);
  const outside = join(temporaryFolder(), "project");
  renameSync(join(repository, "docs", "project"), outside);
  symlinkSync(outside, join(repository, "docs", "project"), "junction");
  assert.deepEqual(templates(repository), []);
});

test("where the documents' folder is a link of the repository, the join stops before anything is written", () => {
  const repository = startedRepository();
  const outside = temporaryFolder();
  mkdirSync(join(repository, "docs"));
  symlinkSync(outside, join(repository, "docs", "project"), "junction");
  writeFileSync(join(repository, ".git", "info", "exclude"), "docs/project\n");
  assert.throws(
    () => runInit(repository),
    /^Error: docs\/project\/architecture\.md is a symbolic link, or lies behind one, and a document of the project is written through none, since a link that a repository holds may lead out of it\. Nothing was written: stop and tell the person$/,
  );
  assert.deepEqual(readdirSync(outside), []);
  assert.ok(!existsSync(join(repository, "honsha.json")));
  assert.ok(!existsSync(join(repository, ".git", "hooks", "pre-push")));
});

test("a document whose name is a link that leads nowhere is not written through it", (t) => {
  const repository = startedRepository();
  const outside = temporaryFolder();
  mkdirSync(join(repository, "docs", "project"), { recursive: true });
  writeFileSync(join(repository, ".git", "info", "exclude"), "docs/project\n");
  try {
    symlinkSync(join(outside, "made.md"), join(repository, "docs", "project", "conventions.md"), "file");
  } catch {
    t.skip("this machine lets no link be made");
    return;
  }
  assert.throws(
    () => runInit(repository),
    /^Error: docs\/project\/conventions\.md is a symbolic link, or lies behind one/,
  );
  assert.deepEqual(readdirSync(outside), []);
  assert.ok(!existsSync(join(repository, "honsha.json")));
});

const written = (repository: string): boolean =>
  existsSync(join(repository, "honsha.json")) || existsSync(join(repository, "docs"));

test("the first time it refuses a repository with no commit, off the branch that is merged into, or with something uncommitted", () => {
  const empty = temporaryRepository();
  assert.throws(
    () => runInit(empty),
    /^Error: the repository has no commit yet, and the join is a work, which starts from one\. Nothing was written: stop, and tell the person what is in the way$/,
  );
  assert.ok(!written(empty));
  assert.ok(!existsSync(join(empty, ".git", "hooks", "pre-push")));

  const elsewhere = startedRepository();
  mustGit(elsewhere, "switch", "--quiet", "--create", "feature");
  assert.throws(
    () => runInit(elsewhere),
    /the repository is on `feature`, and the branch that the person merges into reads as main: the join starts from that branch\. Nothing was written: .* run `honsha init --branch <name>`$/,
  );
  mustGit(elsewhere, "switch", "--quiet", "--detach", "main");
  assert.throws(() => runInit(elsewhere), /the repository is on no branch, and the branch .* reads as main/);
  assert.ok(!written(elsewhere));

  const dirty = startedRepository();
  writeFileSync(join(dirty, "README.md"), "Changed.\n");
  writeFileSync(join(dirty, "new.txt"), "new\n");
  assert.throws(
    () => runInit(dirty),
    /^Error: 2 files are changed or new and not committed \(`git status` names them\): /,
  );
  rmSync(join(dirty, "new.txt"));
  assert.throws(() => runInit(dirty), /^Error: 1 file is changed or new and not committed/);
  assert.ok(!written(dirty));
});

test("a branch whose name the profile would refuse stops the join before anything is written, detected or given", () => {
  // Thirty signs are the profile's most: with one more, every later command would refuse the profile.
  const long = `release/${"x".repeat(23)}`;
  const detected = startedRepository();
  mustGit(detected, "branch", "--quiet", "--move", "main", long);
  assert.throws(
    () => runInit(detected),
    new RegExp(
      `^Error: the branch that the person merges into reads as \`${long}\`, and the profile takes a branch name of letters, digits, .* 30 at most, that begins with a letter or a digit\\. Nothing was written: stop, and tell the person what is in the way\\. They give the branch a name that the profile takes, or name another with \`honsha init --branch <name>\`$`,
    ),
  );
  assert.ok(!written(detected));
  assert.ok(!existsSync(join(detected, ".git", "hooks", "pre-push")));
  assert.throws(() => runInit(detected, undefined, long), /--branch takes a branch name of .*: it is release\/x+$/);
  assert.ok(!written(detected));
  const odd = startedRepository();
  mustGit(odd, "branch", "--quiet", "--move", "main", "ma+in");
  assert.throws(() => runInit(odd), /reads as `ma\+in`, and the profile takes a branch name of/);
  assert.ok(!written(odd));
  const most = startedRepository();
  mustGit(most, "branch", "--quiet", "--move", "main", long.slice(0, 30));
  runInit(most);
  assert.equal(parseProfile(readFileSync(join(most, "honsha.json"), "utf8")).defaultBranch, long.slice(0, 30));
});

test("the branch that the person names is the one that the profile holds, where the repository is on it", () => {
  const repository = startedRepository();
  mustGit(repository, "switch", "--quiet", "--create", "develop");
  assert.throws(() => runInit(repository, undefined, "trunk"), /was given as trunk: .* Switch to it first$/);
  assert.throws(
    () => runInit(repository, undefined, "--force"),
    /--branch takes a branch name of letters, digits, `\.`, `_`, `\/` and `-`, 30 at most, that begins with a letter or a digit: it is --force$/,
  );
  mustGit(repository, "update-ref", "refs/remotes/origin/main", "main");
  assert.match(
    runInit(repository, undefined, "develop")[0] ?? "",
    /^noted {4}`develop` as the branch that the person merges into, .+ each other clone needs `git config honsha\.defaultBranch develop` until /,
  );
  assert.equal(parseProfile(readFileSync(join(repository, "honsha.json"), "utf8")).defaultBranch, "develop");
  // The join goes on here though origin's own is another.
  assert.equal(projectAt(repository).profile.defaultBranch, "develop");
  assert.throws(
    () => runInit(repository, undefined, "main"),
    /--branch and --without are of the first join, and honsha\.json is there already/,
  );
});

test("run again later, on a work's branch and with files that are not committed, it is not stopped", () => {
  const repository = startedRepository();
  runInit(repository);
  mustGit(repository, "switch", "--quiet", "--create", "work/0001-join-honsha");
  rmSync(join(repository, "docs", "project", "vision.md"));
  const lines = runInit(repository);
  assert.ok(lines.includes("created  docs/project/vision.md"));
  assert.ok(lines.includes("kept     honsha.json"));
});

test("it refuses a folder that is no repository, or is not there", () => {
  assert.throws(() => runInit(temporaryFolder()), /is not in a git repository/);
  assert.throws(() => runInit(join(temporaryFolder(), "missing")), /does not exist/);
});

test("the modules that the person leaves out are written at the join, place no hook, and say how a change begins", () => {
  const repository = startedRepository();
  const lines: string[] = [];
  init(repository, (line) => lines.push(line), { without: ["flow", "guards"] });
  const { modulesOff } = parseProfile(readFileSync(join(repository, "honsha.json"), "utf8"));
  assert.deepEqual(modulesOff, ["flow", "guards"]);
  assert.equal(existsSync(join(repository, ".git", "hooks", "pre-push")), false);
  assert.match(lines.join("\n"), /A change is made on a branch of its own, begun before its first commit/);
  assert.doesNotMatch(lines.join("\n"), /honsha work/);
  assert.throws(() => init(repository, () => {}, { without: ["lessons"] }), /are of the first join/);
  const other = startedRepository();
  assert.throws(() => init(other, () => {}, { without: ["no-such"] }), /"modulesOff" must be a list of the modules/);
  assert.equal(existsSync(join(other, "honsha.json")), false);
});

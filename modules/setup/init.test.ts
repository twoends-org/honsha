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
import {
  commitFile,
  copyOf,
  isolateGit,
  noRefusal,
  refusingNewFiles,
  temporaryFolder,
  temporaryRepository,
} from "../../base/testing.ts";
import { init, templateProblems } from "./init.ts";

isolateGit();

function runInit(folder: string, hooks?: "replace" | "integrate", branch?: string): string[] {
  const lines: string[] = [];
  init(folder, (line) => lines.push(line), { hooks, branch });
  return lines;
}

let withCommit: string | undefined;

/** A repository that can join: one commit on `main`, and nothing that is not committed. */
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
  // What it wrote is the project's first change, and it says how one is opened.
  assert.match(
    lines.join("\n"),
    /what was created is a change like any other\. A work is opened with `honsha work new`/,
  );
  assert.doesNotMatch(runInit(repository).join("\n"), /Next/);
  assert.deepEqual(parseProfile(readFileSync(join(repository, "honsha.json"), "utf8")).defaultBranch, "main");
  for (const name of ["vision.md", "architecture.md", "conventions.md", "data-model.md"]) {
    assert.ok(existsSync(join(repository, "docs", "project", name)), name);
  }
  // Each is its template until someone writes it, and is known as one by the note that opens it.
  assert.deepEqual(
    templateProblems(repository).map((problem) => problem.replace(/ is still its template: .+$/, "")),
    [
      "docs/project/architecture.md",
      "docs/project/conventions.md",
      "docs/project/data-model.md",
      "docs/project/vision.md",
    ],
  );
  const vision = join(repository, "docs", "project", "vision.md");
  // A formatter that wraps the note anew leaves it the note.
  writeFileSync(
    vision,
    "# Vision\n\n> Replace each placeholder and delete this note once the file holds real\n> content.\n",
  );
  assert.equal(templateProblems(repository).length, 4);
  // A written document is one whose opening note is gone, whatever it quotes further down.
  writeFileSync(
    vision,
    "# Vision\n\nA library of one function.\n\n> delete this note once the file holds real content\n",
  );
  assert.equal(templateProblems(repository).length, 3);
  assert.deepEqual(templateProblems(startedRepository()), []);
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
    "skipped  the commit check: git looks for the hooks in `.githooks` (`core.hooksPath`), which is no folder, so git runs no hook of the repository. Where git looks for them is the person's to say",
  );
  mkdirSync(folder);
  assert.equal(
    commitCheck(),
    `skipped  the commit check: git looks for the hooks in \`.githooks\` (\`core.hooksPath\`), where the plugin writes nothing. Copy \`${t}\` there as commit-msg, a file that can be run, once, and where git tracks the folder give it git's mode with \`git update-index --chmod=+x .githooks/commit-msg\`: \`honsha doctor\` says when the copy is old`,
  );
  writeFileSync(file, readFileSync(template, "utf8"), { mode: 0o755 });
  assert.equal(commitCheck(), "kept     the commit check, in `.githooks`");
  writeFileSync(file, `${readFileSync(template, "utf8")}# an older text\n`);
  assert.equal(
    commitCheck(),
    `skipped  the commit check: \`.githooks/commit-msg\` is a copy of the plugin's hook that is not its text of today, or that git cannot run. Copy \`${t}\` over it as a file that can be run, and where git tracks the folder give it git's mode with \`git update-index --chmod=+x .githooks/commit-msg\``,
  );
  writeFileSync(file, "#!/bin/sh\nexit 0\n");
  const waiting = `waiting  the commit check: git looks for the hooks in \`.githooks\` (\`core.hooksPath\`), and a commit-msg hook that is not the plugin's is there; \`--hooks\` acts not there. Ask the person which they want, made by hand in that folder: theirs renamed \`commit-msg.own\` and \`${t}\` copied as \`commit-msg\`, a file that can be run, which runs theirs after itself; \`${t}\` copied over theirs; or theirs left, where it runs the plugin's by itself`;
  assert.equal(commitCheck(), waiting);
  assert.equal(commitCheck("replace"), waiting);
  assert.equal(readFileSync(file, "utf8"), "#!/bin/sh\nexit 0\n");
  assert.ok(!existsSync(join(repository, ".git", "hooks", "commit-msg")));
  mustGit(repository, "config", "core.hooksPath", "");
  assert.equal(
    commitCheck(),
    "skipped  the commit check: `core.hooksPath` is empty, so git looks for no hook in the repository. Where git looks for them is the person's to say",
  );
  // A value that holds a control character is shown as a name is, on one line.
  mustGit(repository, "config", "core.hooksPath", "hk\nok");
  assert.equal(
    commitCheck(),
    'skipped  the commit check: git looks for the hooks in `"hk\\nok"` (`core.hooksPath`), which is no folder, so git runs no hook of the repository. Where git looks for them is the person\'s to say',
  );
});

test(
  "where git looks for the hooks elsewhere and a hook there cannot be read, it skips it and asks for no renaming",
  {
    skip:
      (process.platform === "win32" && "Windows keeps no such mode") ||
      (process.getuid?.() === 0 && "root reads any file"),
  },
  () => {
    const repository = startedRepository();
    runInit(repository);
    mustGit(repository, "config", "core.hooksPath", ".githooks");
    const file = join(repository, ".githooks", "commit-msg");
    mkdirSync(join(repository, ".githooks"));
    writeFileSync(file, "#!/bin/sh\nexit 0\n", { mode: 0o000 });
    const line = runInit(repository, "replace").find((each) => each.includes("the commit check")) ?? "";
    assert.equal(
      line,
      "skipped  the commit check: git looks for the hooks in `.githooks` (`core.hooksPath`), and what stands there under the name commit-msg cannot be read, so the plugin cannot tell what it is. Tell the person",
    );
    assert.ok(!existsSync(join(repository, ".githooks", "commit-msg.own")));
  },
);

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

/** The provider that a new profile takes from the address of `origin`. */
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

test("from a folder inside the repository it joins the whole repository", () => {
  const repository = startedRepository();
  const inside = join(repository, "src");
  mkdirSync(inside);
  runInit(inside);
  assert.ok(existsSync(join(repository, "honsha.json")));
  assert.ok(!existsSync(join(inside, "honsha.json")));
});

test("in a project that is a folder of its repository it puts in place what that one lacks, and joins no other", () => {
  const repository = startedRepository();
  commitFile(repository, "part/honsha.json", "{}\n");
  mkdirSync(join(repository, "part", "src"));
  const said: string[] = [];
  init(join(repository, "part", "src"), (line) => said.push(line));
  // The git hooks read the profile at the top: that they do nothing here is said, and none is said to be in place.
  assert.match(said.join("\n"), /^off {6}the git hooks: they read the profile at the top of the repository, /m);
  assert.doesNotMatch(said.join("\n"), /pre-push|secret check/);
  assert.ok(existsSync(join(repository, "part", "docs", "project", "vision.md")));
  assert.ok(!existsSync(join(repository, "honsha.json")) && !existsSync(join(repository, "docs")));
});

test("it stops at a profile that is wrong, and writes nothing", () => {
  const repository = startedRepository();
  writeFileSync(join(repository, "honsha.json"), '{"provider": "no-such-host"}');
  assert.throws(() => runInit(repository), /"provider" must be/);
  assert.ok(!existsSync(join(repository, "docs")));
});

/** What `honsha init` says of a profile that is there and is no file. */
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
  // A profile that is wrong: read through the link, it would be said so.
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
  assert.equal(templateProblems(repository).length, 4);
  // The documents' folder, moved out of the project and linked back: a junction, or elsewhere a link to a folder.
  const outside = join(temporaryFolder(), "project");
  renameSync(join(repository, "docs", "project"), outside);
  symlinkSync(outside, join(repository, "docs", "project"), "junction");
  assert.deepEqual(templateProblems(repository), []);
});

test("where the documents' folder is a link of the repository, the join stops before anything is written", () => {
  const repository = startedRepository();
  // The documents' folder, linked out of the project: a junction, or elsewhere a link to a folder.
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

/** Whether a join wrote anything in a repository's folder. */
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
    /the repository is on feature, and the branch that the person merges into reads as main: the join starts from that branch\. Nothing was written: .* run `honsha init --branch <name>`$/,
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
      `^Error: the branch that the person merges into reads as ${long}, and the profile takes a branch name of letters, digits, .* 30 at most, that begins with a letter or a digit\\. Nothing was written: stop, and tell the person what is in the way\\. They give the branch a name that the profile takes, or name another with \`honsha init --branch <name>\`$`,
    ),
  );
  assert.ok(!written(detected));
  assert.ok(!existsSync(join(detected, ".git", "hooks", "pre-push")));
  assert.throws(() => runInit(detected, undefined, long), /--branch takes a branch name of .*: it is release\/x+$/);
  assert.ok(!written(detected));
  // A sign that git takes in a branch's name and the profile does not.
  const odd = startedRepository();
  mustGit(odd, "branch", "--quiet", "--move", "main", "ma+in");
  assert.throws(() => runInit(odd), /reads as ma\+in, and the profile takes a branch name of/);
  assert.ok(!written(odd));
  // Thirty signs join.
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
  runInit(repository, undefined, "develop");
  assert.equal(parseProfile(readFileSync(join(repository, "honsha.json"), "utf8")).defaultBranch, "develop");
  // Once the repository has joined, the profile says it, and changes in a work.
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

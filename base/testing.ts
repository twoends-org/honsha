// What the tests share: a home of their own, git kept apart from the host's own configuration, repositories in
// temporary folders, apart from what the machine holds.

import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import {
  existsSync,
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { mustGit } from "./git.ts";
import { homeFolder } from "./paths.ts";
import { spawnSync } from "./programs.ts";
import { type Tool, toolVersion } from "./tools.ts";
import { slashes } from "./text.ts";

const made: string[] = [];

export function temporaryFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "honsha-test-"));
  made.push(folder);
  return folder;
}

// A file of tests is a process of its own, and at its end it removes the folders that it made. One that the host
// still holds is left there: it is no reason for a file of tests to fail.
process.on("exit", () => {
  for (const folder of made) {
    try {
      rmSync(folder, { recursive: true, force: true });
    } catch {
      // Left where it is.
    }
  }
});

// Every test that takes anything from this file runs with a home of its own, an empty folder, and so does every
// command and hook that it starts: no test reads or writes what the plugin keeps on the machine of whoever runs it,
// and none finds a shared folder that it did not name.
const HOME = temporaryFolder();
Object.assign(process.env, { HOME, USERPROFILE: HOME });
delete process.env.CLAUDE_CONFIG_DIR;

/** Has every project of a home, the tests' own where none is given, read the lessons of a folder, which it makes, and no other's. */
export function shareLessons(folder: string, home = homeFolder()): void {
  mkdirSync(folder, { recursive: true });
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "shared-lessons.json"), JSON.stringify({ folders: [realpathSync.native(folder)] }));
}

/** Shares the empty folder `lessons` of a new folder, which it gives. */
export function placeShared(home = homeFolder()): string {
  const holder = temporaryFolder();
  shareLessons(join(holder, "lessons"), home);
  return holder;
}

/** Has the tests' home share no folder, as a machine where `honsha lesson share` never ran. */
export function shareNothing(): void {
  rmSync(join(homeFolder(), "shared-lessons.json"), { force: true });
}

/**
 * The options of the tests that run a tool itself, which are skipped on a machine that does not have it. The tool is
 * asked for its version at the first read of `skip`, which `test` makes when the test is declared, so that a file of
 * tests that takes none starts none.
 */
export function skippedWithout(
  tool: Tool,
  version: (tool: Tool) => string | null = toolVersion,
): { readonly skip: string | false } {
  // Undefined until the tool is asked; null where it did not start; else what it printed, which may be empty.
  let answer: string | null | undefined;
  return {
    get skip() {
      if (answer === undefined) answer = version(tool);
      return answer === null ? `${tool.name} is not installed` : false;
    },
  };
}

/** A token in the form that gitleaks knows, made anew at each run: no file here holds what a scan would find. */
export function madeUpToken(): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const body = Array.from({ length: 36 }, () => letters[randomInt(letters.length)]).join("");
  return ["ghp", body].join("_");
}

/**
 * A path of this machine by the share that Windows gives of its drive, which names a host as any share does; null where
 * there is none, as on another system.
 */
export function byShare(path: string): string | null {
  const [, drive = "", rest = ""] = /^([a-z]):[\\/](.*)$/i.exec(path) ?? [];
  const shared = `//localhost/${drive}$/${slashes(rest)}`;
  return drive !== "" && existsSync(shared) ? shared : null;
}

/**
 * Makes every git that the tests start, directly or through the code under test, ignore the host's configuration, and
 * start no maintenance of its own: that goes on in the background after a commit, and makes and removes files of the
 * repository while a test reads them. Nor does it wait for the disk: no test needs its commits after a power cut.
 */
export function isolateGit(): void {
  const configuration = join(temporaryFolder(), "gitconfig");
  writeFileSync(configuration, "[maintenance]\n\tauto = false\n[core]\n\tfsync = none\n");
  Object.assign(process.env, {
    GIT_CONFIG_GLOBAL: configuration,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "test",
    GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_NAME: "test",
    GIT_COMMITTER_EMAIL: "test@example.invalid",
  });
}

/**
 * A copy of a folder, in a temporary folder of its own. A repository that this file makes is whole in its folder, as
 * git keeps no path of the machine in it: its copy is another repository, on the same commits. One that is a linked
 * worktree, or that has one or a remote in a folder, names other folders, which its copy would share.
 */
export function copyOf(folder: string): string {
  const copy = temporaryFolder();
  cpSync(folder, copy, { recursive: true });
  return copy;
}

function newRepository(): string {
  const folder = temporaryFolder();
  mustGit(folder, "init", "--initial-branch", "main");
  return folder;
}

// The folders that the helpers below copy, each made at the first call for it in the file's process, after its
// `isolateGit()`: a copy costs no start of git, and the starts of git are what the tests wait for.
const madeOnce = new Map<string, string>();

/** A copy of the folder that `make` makes, which is made once for a key and given to no test. */
export function copyOfOne(key: string, make: () => string): string {
  const one = madeOnce.get(key) ?? make();
  madeOnce.set(key, one);
  return copyOf(one);
}

/** An empty bare repository, for a test's origin. */
export const temporaryOrigin = (): string =>
  copyOfOne("origin", () => {
    const folder = temporaryFolder();
    mustGit(folder, "init", "--quiet", "--bare", "--initial-branch", "main");
    return folder;
  });

/** Gives a repository a remote `origin` that holds its `main`, and that it knows the default branch of, as a clone does. */
export function givenOrigin(repository: string, origin: string): void {
  mustGit(repository, "remote", "add", "origin", origin);
  mustGit(repository, "push", "--quiet", "origin", "main");
  mustGit(repository, "remote", "set-head", "origin", "main");
}

/** Why a test of a folder that refuses a new file cannot run here, or false: root makes a file in any folder. */
export const noRefusal = process.getuid?.() === 0 && "root makes a file in any folder";

/**
 * Has `folder` refuse a new file while `act` runs, and then lets it again: by its mode on Linux and macOS, and on
 * Windows by a right denied, under which a file can still be taken away.
 */
export function refusingNewFiles<T>(folder: string, act: () => T): T {
  const rights = (...change: string[]): void => {
    // Windows's own tool of the rights of a file, which comes with the system.
    const outcome = spawnSync("icacls", [folder, ...change]);
    assert.equal(outcome.status, 0, outcome.stderr?.toString());
  };
  const user = process.env.USERNAME ?? "";
  if (process.platform === "win32") rights("/deny", `${user}:(WD)`);
  else chmodSync(folder, 0o555);
  try {
    return act();
  } finally {
    if (process.platform === "win32") rights("/remove:d", user);
    else chmodSync(folder, 0o755);
  }
}

/** An empty repository on `main`, in a temporary folder. */
export const temporaryRepository = (): string => copyOfOne("repository", newRepository);

export function commitFile(repository: string, name: string, content: string): void {
  mkdirSync(dirname(join(repository, name)), { recursive: true });
  writeFileSync(join(repository, name), content);
  mustGit(repository, "add", name);
  mustGit(repository, "commit", "--message", `chore: add ${name}`);
}

/** A command of a profile's `verify` that passes on every host. */
const PASSES = 'node -e "process.exit(0)"';

/** A repository that has joined, with one commit on `main` that adds its profile: one whose `verify` passes, unless another is given. */
export function joinedProject(profile: object = { verify: [PASSES] }): string {
  const text = `${JSON.stringify(profile)}\n`;
  return copyOfOne(`joined ${text}`, () => {
    const repository = temporaryRepository();
    commitFile(repository, "honsha.json", text);
    return repository;
  });
}

/**
 * A repository that has joined, with these files too, each in a commit of its own, and its origin, a bare one of its
 * own that has all of it. Both are copies, and git keeps where the second is in the first's configuration.
 */
export function publishedProject(
  profile: object,
  files: Record<string, string> = {},
): { repository: string; origin: string } {
  const pair = copyOfOne(JSON.stringify(["published", profile, files]), () => {
    const holder = temporaryFolder();
    cpSync(joinedProject(profile), join(holder, "repository"), { recursive: true });
    cpSync(temporaryOrigin(), join(holder, "origin"), { recursive: true });
    const first = join(holder, "repository");
    for (const [name, content] of Object.entries(files)) commitFile(first, name, content);
    mustGit(first, "remote", "add", "origin", "ORIGIN-OF-THE-TEST");
    mustGit(first, "-c", `remote.origin.pushurl=${join(holder, "origin")}`, "push", "--quiet", "origin", "main");
    mustGit(first, "remote", "set-head", "origin", "main");
    return holder;
  });
  const [repository, origin] = [join(pair, "repository"), join(pair, "origin")];
  const configuration = join(repository, ".git", "config");
  const at = JSON.stringify(origin).slice(1, -1);
  writeFileSync(
    configuration,
    readFileSync(configuration, "utf8").replace("ORIGIN-OF-THE-TEST", () => at),
  );
  return { repository, origin };
}

/** Every file under a folder with its text, git's own among them. */
export function filesUnder(folder: string): Map<string, string> {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return new Map(
    files.map((entry) => {
      const path = join(entry.parentPath, entry.name);
      return [path, readFileSync(path, "latin1")];
    }),
  );
}

/** The words of each git that starts while `run` runs, but those that another git starts: git itself writes them down. */
export function startsOfGit(run: () => void): string[] {
  const folder = temporaryFolder();
  process.env.GIT_TRACE2_EVENT = folder;
  try {
    run();
  } finally {
    delete process.env.GIT_TRACE2_EVENT;
  }
  const events = readdirSync(folder).map((name) => readFileSync(join(folder, name), "utf8").split("\n"));
  return events.flatMap((lines) => {
    const start = lines.find((line) => line.includes('"event":"start"'));
    const { sid, argv } = JSON.parse(start ?? "{}") as { sid?: string; argv?: string[] };
    // The name of a git that another one started holds that one's name before its own.
    return sid === undefined || sid.includes("/") ? [] : [(argv ?? []).slice(1).join(" ")];
  });
}

/** The scripts of the plugin, from its root: those of the base, of the modules and of the work on the plugin itself. */
export const scriptsOf = (plugin: string): string[] =>
  ["base", "modules", "dev"].flatMap((folder) =>
    readdirSync(join(plugin, folder), { recursive: true, encoding: "utf8" })
      .map((file) => `${folder}/${slashes(file)}`)
      .filter((file) => /\.(ts|mjs)$/.test(file)),
  );

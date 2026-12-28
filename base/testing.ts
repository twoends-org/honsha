// What the tests share: a home of their own, git kept apart from the host's own configuration, repositories in
// temporary folders, apart from what the machine holds.

import assert from "node:assert/strict";
import { randomInt } from "node:crypto";
import { once } from "node:events";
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
import { spawn, spawnSync } from "./programs.ts";
import { type Tool, toolVersion } from "./tools.ts";
import { slashes } from "./text.ts";

const made: string[] = [];

export function temporaryFolder(): string {
  const folder = mkdtempSync(join(tmpdir(), "honsha-test-"));
  made.push(folder);
  return folder;
}

process.on("exit", () => {
  for (const folder of made) {
    try {
      rmSync(folder, { recursive: true, force: true });
    } catch {
      // The host still holds it, which is no reason for a file of tests to fail.
    }
  }
});

// Whatever takes anything from this file, and every command and hook that it starts, has an empty home of its own: no
// test reads or writes what the plugin keeps on the machine of whoever runs it.
const HOME = temporaryFolder();
Object.assign(process.env, { HOME, USERPROFILE: HOME });
delete process.env.CLAUDE_CONFIG_DIR;

export function shareLessons(folder: string, home = homeFolder()): void {
  mkdirSync(folder, { recursive: true });
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "shared-lessons.json"), JSON.stringify({ folders: [realpathSync.native(folder)] }));
}

/** The shared folder is `lessons` in it. */
export function newSharedHolder(home = homeFolder()): string {
  const holder = temporaryFolder();
  shareLessons(join(holder, "lessons"), home);
  return holder;
}

export function shareNothing(): void {
  rmSync(join(homeFolder(), "shared-lessons.json"), { force: true });
}

/** The tool is asked for its version at the first read of `skip`: a file of tests that takes none starts none. */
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

/** In the form that gitleaks knows, and made anew at each run: no file here holds what a scan would find. */
export function madeUpToken(): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const body = Array.from({ length: 36 }, () => letters[randomInt(letters.length)]).join("");
  return ["ghp", body].join("_");
}

/** By the share that Windows gives of its drive, which names a host as any share does; null where there is none. */
export function byShare(path: string): string | null {
  const [, drive = "", rest = ""] = /^([a-z]):[\\/](.*)$/i.exec(path) ?? [];
  const shared = `//localhost/${drive}$/${slashes(rest)}`;
  return drive !== "" && existsSync(shared) ? shared : null;
}

/**
 * Every git that the tests start ignores the host's configuration and starts no maintenance, which goes on after a
 * commit and makes and removes files while a test reads them. Nor does it wait for the disk: no test needs its commits
 * after a power cut.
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
 * Git keeps no path of the machine in a repository, so its copy is another one, on the same commits. One with a linked
 * worktree, or with a remote in a folder, names other folders, which the copy would share.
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

// Folders that are made once and then only copied: a copy costs no start of git, which is what the tests wait for. Each
// is made at its first use, and so after the file's `isolateGit()`.
const madeOnce = new Map<string, string>();

export function copyOfOne(key: string, make: () => string): string {
  const one = madeOnce.get(key) ?? make();
  madeOnce.set(key, one);
  return copyOf(one);
}

export const temporaryOrigin = (): string =>
  copyOfOne("origin", () => {
    const folder = temporaryFolder();
    mustGit(folder, "init", "--quiet", "--bare", "--initial-branch", "main");
    return folder;
  });

export function givenOrigin(repository: string, origin: string): void {
  mustGit(repository, "remote", "add", "origin", origin);
  mustGit(repository, "push", "--quiet", "origin", "main");
  mustGit(repository, "remote", "set-head", "origin", "main");
}

export const noRefusal = process.getuid?.() === 0 && "root makes a file in any folder";

/** By its mode on Linux and macOS, and on Windows by a right denied, under which a file can still be taken away. */
export function refusingNewFiles<T>(folder: string, act: () => T): T {
  const rights = (...change: string[]): void => {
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

/**
 * On Windows, has another program hold `file` open, shared for reading alone, while `act` runs: it can be read and not
 * moved or replaced. With `ms` the program lets it go by itself after that time.
 */
export async function holding(file: string, act: () => void, ms?: number): Promise<void> {
  const until = ms === undefined ? "[Console]::In.ReadLine() | Out-Null" : `Start-Sleep -Milliseconds ${ms}`;
  const holder = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      `$f = [System.IO.File]::Open($env:HELD, 'Open', 'Read', 'Read'); 'held'; ${until}; $f.Close()`,
    ],
    { env: { ...process.env, HELD: file }, stdio: ["pipe", "pipe", "inherit"] },
  );
  try {
    const [first] = (await once(holder.stdout, "data")) as [Buffer];
    assert.match(first.toString(), /held/);
    act();
  } finally {
    // One that lets the file go by itself reads nothing, and may have ended by now.
    if (ms === undefined) holder.stdin.end("\n");
    await once(holder, "exit");
  }
}

export const temporaryRepository = (): string => copyOfOne("repository", newRepository);

export function commitFile(repository: string, name: string, content: string): void {
  mkdirSync(dirname(join(repository, name)), { recursive: true });
  writeFileSync(join(repository, name), content);
  mustGit(repository, "add", name);
  mustGit(repository, "commit", "--message", `chore: add ${name}`);
}

const PASSES = 'node -e "process.exit(0)"';

export function joinedProject(profile: object = { verify: [PASSES] }): string {
  const text = `${JSON.stringify(profile)}\n`;
  return copyOfOne(`joined ${text}`, () => {
    const repository = temporaryRepository();
    commitFile(repository, "honsha.json", text);
    return repository;
  });
}

/** Git keeps the origin's path in the repository's configuration: it is written there anew in each copy of the two. */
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

export function filesUnder(folder: string): Map<string, string> {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return new Map(
    files.map((entry) => {
      const path = join(entry.parentPath, entry.name);
      return [path, readFileSync(path, "latin1")];
    }),
  );
}

/** The words of each git that `run` starts, but not of one that another git starts. */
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

export const scriptsOf = (plugin: string): string[] =>
  ["base", "modules", "dev"].flatMap((folder) =>
    readdirSync(join(plugin, folder), { recursive: true, encoding: "utf8" })
      .map((file) => `${folder}/${slashes(file)}`)
      .filter((file) => /\.[cm]?[jt]s$/.test(file)),
  );

import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "../../base/paths.ts";
import { isolateGit, joinedProject, temporaryFolder } from "../../base/testing.ts";
import { capture } from "./lesson-testing.ts";
import { parseShared, share, SHARED_FILE, sharedFolders, sharedProblems, unshare } from "./shared.ts";

isolateGit();

const quiet = (): void => {};
const newHome = (): string => join(temporaryFolder(), ".honsha");
const real = (path: string): string => realpathSync.native(path);
const written = (home: string): unknown => JSON.parse(readFileSync(join(home, SHARED_FILE), "utf8"));

test("the file names folders by their whole paths, and nothing else", () => {
  const folder = temporaryFolder();
  assert.deepEqual(parseShared(JSON.stringify({ folders: [folder] })), [folder]);
  assert.deepEqual(parseShared('{"folders": []}'), []);
  assert.throws(() => parseShared(`folders = ${folder}`), /shared-lessons\.json is not JSON/);
  assert.throws(() => parseShared(JSON.stringify([folder])), /must hold one JSON object, with the shared `folders`/);
  assert.throws(
    () => parseShared(JSON.stringify({ folders: [], lessons: "x" })),
    /shared-lessons\.json holds "lessons", and it holds `folders` alone/,
  );
  // On Windows a path that names no drive is read from the drive of where a command runs.
  const driveless = process.platform === "win32" ? [["/one"], ["\\one"]] : [];
  for (const folders of [undefined, folder, [""], [5], [null], ["one"], ["./one"], [folder, "one"], ...driveless])
    assert.throws(
      () => parseShared(JSON.stringify({ folders })),
      /`folders` must be a list of the whole paths of folders/,
      JSON.stringify(folders),
    );
});

test("with nothing shared the command says so, and writes nothing", () => {
  const home = newHome();
  assert.equal(
    capture((log) => share(home, undefined, log, home)),
    "No folder of lessons is shared on this machine.",
  );
  assert.deepEqual(sharedFolders(home), []);
  assert.ok(!existsSync(home));
});

test("a folder is shared by where its path leads, once, and is taken out by any path that leads there", () => {
  const home = newHome();
  const from = temporaryFolder();
  const [one, two] = [join(from, "one"), join(from, "two")];
  mkdirSync(one);
  mkdirSync(two);
  // A path that is not whole is read from where the command runs.
  assert.match(
    capture((log) => share(from, "one", log, home)),
    /^ok {7}.+\/one$/,
  );
  share(from, join("two", "..", "one") + sep, quiet, home);
  const link = join(from, "link");
  symlinkSync(one, link, "junction");
  share(from, link, quiet, home);
  assert.deepEqual(written(home), { folders: [real(one)] });

  share(from, two, quiet, home);
  assert.deepEqual(sharedFolders(home), [real(one), real(two)]);
  assert.match(
    capture((log) => unshare(from, "link", log, home)),
    /^ok {7}.+\/two$/,
  );
  assert.ok(existsSync(one));
  assert.throws(() => unshare(from, "one", quiet, home), /\/one is not shared on this machine$/);
});

test("a folder that is gone is read by nobody and said, and is taken out", () => {
  const home = newHome();
  const folder = join(real(temporaryFolder()), "one");
  mkdirSync(folder);
  share(folder, folder, quiet, home);
  rmSync(folder, { recursive: true });
  assert.deepEqual(sharedFolders(home), []);
  assert.match(sharedProblems(home).join("\n"), /^missing {2}shared lessons: .+ names .+\/one, and no folder is there/);
  // Nor is a link followed that something put in its place since.
  symlinkSync(temporaryFolder(), folder, "junction");
  assert.deepEqual(sharedFolders(home), []);
  assert.match(sharedProblems(home).join("\n"), /or a link leads elsewhere/);
  rmSync(folder);
  unshare(temporaryFolder(), folder, quiet, home);
  assert.deepEqual(sharedProblems(home), []);
});

test("what is no folder is refused, and what every project reads already", () => {
  const home = newHome();
  const from = temporaryFolder();
  writeFileSync(join(from, "a-file"), "");
  for (const given of ["nowhere", "a-file"])
    assert.throws(() => share(from, given, quiet, home), /is no folder: what is shared is a folder that is there$/);
  for (const given of ["  ", "a\nfolder"])
    assert.throws(() => share(from, given, quiet, home), /it takes a folder, whose path holds no line break/);
  for (const inside of [PLUGIN_ROOT, join(PLUGIN_ROOT, "base")])
    assert.throws(
      () => share(from, inside, quiet, home),
      /is inside the plugin, .+: what is shared is a folder of yours$/,
    );
  const project = joinedProject();
  mkdirSync(join(project, "docs", "lessons"), { recursive: true });
  assert.throws(
    () => share(project, "docs/lessons", quiet, home),
    /\/docs\/lessons is where a project keeps its own lessons: what is shared is a folder beside them$/,
  );
  assert.ok(!existsSync(home), "a refusal wrote something");

  mkdirSync(join(home, "lessons"), { recursive: true });
  for (const own of [home, join(home, "lessons")])
    assert.throws(() => share(from, own, quiet, home), /is in the plugin's own folder on this machine/);
  // A folder of a project beside its own lessons is taken.
  mkdirSync(join(project, "shared"));
  share(project, "shared", quiet, home);
  assert.deepEqual(sharedFolders(home), [real(join(project, "shared"))]);
});

test("a file that cannot be read shares nothing, and is said with what the person does", () => {
  const home = temporaryFolder();
  writeFileSync(join(home, SHARED_FILE), "folders = here\n");
  assert.deepEqual(sharedFolders(home), []);
  assert.throws(() => share(home, undefined, quiet, home), /shared-lessons\.json is not JSON/);
  assert.match(
    sharedProblems(home).join("\n"),
    /^wrong {4}shared-lessons\.json is not JSON \(.+\)\. The person deletes it/,
  );
});

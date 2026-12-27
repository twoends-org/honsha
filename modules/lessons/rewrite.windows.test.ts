import assert from "node:assert/strict";
import { once } from "node:events";
import {
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { homeFolder, PLUGIN_ROOT } from "../../base/paths.ts";
import { spawn } from "../../base/programs.ts";
import {
  holding,
  isolateGit,
  joinedProject,
  noRefusal,
  refusingNewFiles,
  temporaryFolder,
} from "../../base/testing.ts";
import { parseTopic } from "./lessons.ts";
import { rewrite } from "./rewrite.ts";
import { sharedFolders } from "./shared.ts";

isolateGit();

/** Runs `body` in one session for each word, all at the same moment, and waits until every one has ended well. */
async function together(folder: string, imported: string, body: string, words: string[]): Promise<void> {
  // Each says that it is loaded and waits for its word, so that they write together, however long each took to start.
  const script = `
    const { lessonAdd, share } = await import(${JSON.stringify(pathToFileURL(join(PLUGIN_ROOT, "modules", "lessons", imported)).href)});
    process.stdout.write("ready");
    process.stdin.once("data", (data) => {
      const word = String(data);
      ${body}
      process.stdin.destroy();
    });
  `;
  const sessions = words.map(() =>
    spawn(process.execPath, ["--input-type=module", "--eval", script], {
      cwd: folder,
      stdio: ["pipe", "pipe", "inherit"],
    }),
  );
  await Promise.all(sessions.map(({ stdout }) => once(stdout, "data")));
  const ended = Promise.all(sessions.map((session) => once(session, "exit")));
  sessions.forEach(({ stdin }, at) => stdin.write(words[at] ?? ""));
  assert.deepEqual(
    (await ended).map(([status]) => status as unknown),
    words.map(() => 0),
  );
}

test("lessons that sessions add to one topic of the machine at the same moment are all kept", async () => {
  const symptoms = ["One.", "Two.", "Three.", "Four.", "Five.", "Six."];
  const add =
    'lessonAdd(process.cwd(), "machine", "shell", `Symptom: ${word}\\nCause: A cause.\\nDo: A thing.\\n`, "2026-12-06", () => {});';
  await together(joinedProject(), "lesson.ts", add, symptoms);
  const folder = join(homeFolder(), "lessons");
  const held = parseTopic(readFileSync(join(folder, "shell.md"), "utf8")).map(({ symptom }) => symptom);
  assert.deepEqual(held.toSorted(), symptoms.toSorted());
  assert.deepEqual(readdirSync(folder), ["shell.md"]);
});

test("folders that sessions share at the same moment are all kept", async () => {
  const from = temporaryFolder();
  const names = ["one", "two", "three", "four", "five", "six"];
  for (const name of names) mkdirSync(join(from, name));
  await together(from, "shared.ts", "share(process.cwd(), word, () => {});", names);
  assert.deepEqual(
    sharedFolders()
      .map((folder) => basename(folder))
      .toSorted(),
    names.toSorted(),
  );
});

test("while another writes the file nothing is written, and the refusal names what one that was stopped leaves", () => {
  const file = join(temporaryFolder(), "a.md");
  writeFileSync(file, "one");
  writeFileSync(`${file}.lock`, "");
  assert.throws(
    () => rewrite(file, () => assert.fail("it was read")),
    /another session is writing .+\/a\.md, so nothing was written: run this again\. .+ the person takes .+\/a\.md\.lock away$/,
  );
  assert.equal(readFileSync(file, "utf8"), "one");
  assert.ok(existsSync(`${file}.lock`));
});

test("a change that is refused leaves the file as it was, and no lock", () => {
  const folder = temporaryFolder();
  const file = join(folder, "a.md");
  writeFileSync(file, "one");
  assert.throws(() => {
    rewrite(file, () => {
      throw new Error("refused");
    });
  }, /^Error: refused$/);
  assert.equal(readFileSync(file, "utf8"), "one");
  assert.deepEqual(readdirSync(folder), ["a.md"]);
});

test("a file that is not there is made with its folder", () => {
  const file = join(temporaryFolder(), "kept", "a.md");
  assert.equal(
    rewrite(file, (held) => `${held}`),
    "null",
  );
  assert.equal(readFileSync(file, "utf8"), "null");
});

test("a file that the person keeps elsewhere behind a link is written there, and the link stays", (t) => {
  const folder = temporaryFolder();
  const [kept, link] = [join(folder, "kept.md"), join(folder, "a.md")];
  writeFileSync(kept, "one");
  try {
    symlinkSync(kept, link, "file");
  } catch {
    t.skip("this machine lets no link be made");
    return;
  }
  rewrite(link, (held) => `${held}, more`);
  assert.equal(readFileSync(kept, "utf8"), "one, more");
  assert.ok(lstatSync(link).isSymbolicLink());
});

test("a link that leads nowhere, as to a drive that is not there, is left as it is, and nothing is written", () => {
  const folder = temporaryFolder();
  const link = join(folder, "a.md");
  symlinkSync(join(folder, "nowhere"), link, "junction");
  assert.throws(() => rewrite(link, () => assert.fail("it was read")), /ENOENT/);
  assert.ok(lstatSync(link).isSymbolicLink());
  assert.deepEqual(readdirSync(folder), ["a.md"]);
});

test("a lock that a repository holds as a link is refused, and nothing is made where it leads", () => {
  const folder = temporaryFolder();
  const [file, outside] = [join(folder, "a.md"), join(folder, "outside")];
  // A junction, since on Windows a link to a file asks for a right that a test may not have.
  symlinkSync(outside, `${file}.lock`, "junction");
  assert.throws(
    () => rewrite(file, () => assert.fail("it was read")),
    /^Error: a\.md\.lock is a symbolic link, .*: stop and tell the person$/,
  );
  assert.ok(!existsSync(outside) && !existsSync(file));
});

test("the file is replaced whole, so that whoever reads it meanwhile finds what it held", () => {
  const folder = temporaryFolder();
  const [file, before] = [join(folder, "a.md"), join(folder, "before.md")];
  writeFileSync(file, "one");
  linkSync(file, before);
  rewrite(file, (held) => `${held}, more`);
  assert.deepEqual([readFileSync(file, "utf8"), readFileSync(before, "utf8")], ["one, more", "one"]);
});

test("the file keeps its rights", { skip: process.platform === "win32" && "Windows keeps no such mode" }, () => {
  const file = join(temporaryFolder(), "a.md");
  writeFileSync(file, "one", { mode: 0o600 });
  rewrite(file, (held) => `${held}, more`);
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test("where the system lets no lock be made, it is the system's own words that are told", { skip: noRefusal }, () => {
  const folder = temporaryFolder();
  refusingNewFiles(folder, () =>
    assert.throws(() => rewrite(join(folder, "a.md"), () => assert.fail("it was read")), /EACCES|EPERM/),
  );
});

test("a refusal of the system that ends while it is tried again stops no write", { skip: noRefusal }, async () => {
  const folder = temporaryFolder();
  const file = join(folder, "a.md");
  const lifted = refusingNewFiles(folder, () => {
    const lifting =
      process.platform === "win32"
        ? spawn("icacls", [folder, "/remove:d", process.env.USERNAME ?? ""], { stdio: "ignore" })
        : spawn("sh", ["-c", 'sleep 0.1; chmod 755 "$1"', "sh", folder], { stdio: "ignore" });
    rewrite(file, () => "one");
    return once(lifting, "exit");
  });
  assert.equal(readFileSync(file, "utf8"), "one");
  await lifted;
});

test(
  "a file that another program holds open for a moment is written once it lets it go",
  { skip: process.platform !== "win32" && "only Windows keeps a file from being replaced while it is open" },
  async () => {
    const file = join(temporaryFolder(), "a.md");
    writeFileSync(file, "one");
    await holding(file, () => rewrite(file, (held) => `${held}, more`), 200);
    assert.equal(readFileSync(file, "utf8"), "one, more");
  },
);

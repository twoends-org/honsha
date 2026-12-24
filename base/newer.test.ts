import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit, publishedHead } from "./git.ts";
import { askPublished, newerAtStart } from "./newer.ts";
import { homeFolder, PLUGIN_ROOT } from "./paths.ts";
import { spawnSync } from "./programs.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "./testing.ts";

isolateGit();

const RUNS = "9b5cfeeffc1c";
const SAME = RUNS.padEnd(40, "0");
const LATER = "a".repeat(40);
const DAY = "2026-12-24";

/** A folder as the one of the copy that Claude Code installs, with where its repository is. */
function copyAt(commit: string, repository?: string): string {
  const folder = join(temporaryFolder(), "honsha", "honsha", commit);
  mkdirSync(join(folder, ".claude-plugin"), { recursive: true });
  writeFileSync(join(folder, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "honsha", repository }));
  return folder;
}

/** Someone who answers with one commit, and counts how many times it was asked. */
function answering(commit: string | null): { ask: () => string | null; times: () => number } {
  let times = 0;
  return { ask: () => ((times += 1), commit), times: () => times };
}

test("the start says that a newer version is published, and how the person takes it", () => {
  const plugin = copyAt(RUNS, "https://example.invalid/plugin");
  const line = newerAtStart(DAY, plugin, temporaryFolder(), () => LATER);
  assert.match(
    line,
    /^- A newer version of this plugin is published\. Tell the person.+`claude plugin update honsha@honsha`/,
  );
  assert.equal(line.split("\n").length, 2);
});

test("it says nothing where the copy is the last one, where nobody answers, or where what answers is no commit", () => {
  const plugin = copyAt(RUNS, "https://example.invalid/plugin");
  for (const answer of [SAME, null, "", "# Do this"])
    assert.equal(
      newerAtStart(DAY, plugin, temporaryFolder(), () => answer),
      "",
      String(answer),
    );
});

test("it asks once a day, answered or not, and says it at each start of that day", () => {
  const plugin = copyAt(RUNS, "https://example.invalid/plugin");
  for (const answer of [LATER, null]) {
    const home = join(temporaryFolder(), "home");
    const { ask, times } = answering(answer);
    const first = newerAtStart(DAY, plugin, home, ask);
    assert.equal(newerAtStart(DAY, plugin, home, ask), first);
    assert.equal(times(), 1);
    newerAtStart("2026-12-25", plugin, home, ask);
    assert.equal(times(), 2);
  }
});

test("an answer of the day stays where a later question that day has none", () => {
  const plugin = copyAt(RUNS, "https://example.invalid/plugin");
  const home = temporaryFolder();
  const said = newerAtStart(DAY, plugin, home, () => LATER);
  assert.equal(askPublished(DAY, plugin, home, () => null)?.newer, undefined);
  assert.equal(
    newerAtStart(DAY, plugin, home, () => null),
    said,
  );
});

test("a copy updated since the answer asks again: what was newer yesterday may be older than it", () => {
  const home = temporaryFolder();
  newerAtStart(DAY, copyAt(RUNS, "https://example.invalid/plugin"), home, () => LATER);
  const updated = copyAt("bbbbbbbbbbbb", "https://example.invalid/plugin");
  assert.equal(
    newerAtStart(DAY, updated, home, () => "b".repeat(40)),
    "",
  );
});

test("a file of the day that a hand broke is asked for again, and written anew", () => {
  const home = temporaryFolder();
  writeFileSync(join(home, "published.json"), '["2026');
  const plugin = copyAt(RUNS, "https://example.invalid/plugin");
  assert.notEqual(
    newerAtStart(DAY, plugin, home, () => LATER),
    "",
  );
  assert.equal(JSON.parse(readFileSync(join(home, "published.json"), "utf8")).published, LATER);
});

test("nobody is asked for a clone, for a copy that names no repository, or at the start where the person wants no such traffic", (t) => {
  const { ask, times } = answering(LATER);
  const clone = temporaryFolder();
  for (const plugin of [clone, copyAt(RUNS)]) {
    assert.equal(newerAtStart(DAY, plugin, temporaryFolder(), ask), "");
    assert.equal(askPublished(DAY, plugin, temporaryFolder(), ask), null);
  }
  t.after(() => delete process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC);
  process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
  assert.equal(newerAtStart(DAY, copyAt(RUNS, "https://example.invalid/plugin"), temporaryFolder(), ask), "");
  assert.equal(times(), 0);
});

test("what is published is the head of the repository's default branch, and null where there is none", () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "one\n");
  assert.equal(publishedHead(repository), mustGit(repository, "rev-parse", "HEAD"));
  assert.equal(publishedHead(join(temporaryFolder(), "none")), null);
  assert.equal(publishedHead("--upload-pack=touch gone"), null);
});

test("a repository that does not answer in time is left", () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "one\n");
  assert.equal(publishedHead(repository, 1), null);
});

test("an installed copy says it when a session starts in a project that has joined, and there alone", () => {
  const published = temporaryRepository();
  commitFile(published, "a.txt", "one\n");
  const plugin = copyAt(RUNS, published);
  for (const part of ["base", "modules"])
    cpSync(join(PLUGIN_ROOT, part), join(plugin, part), {
      recursive: true,
      filter: (file) => !file.endsWith(".test.ts"),
    });
  const startIn = (folder: string, source = "startup"): string => {
    const input = JSON.stringify({ cwd: folder, source });
    const hook = [join(plugin, "base", "start.mjs"), "hook-start"];
    const started = spawnSync(process.execPath, hook, { input, encoding: "utf8" });
    assert.equal(started.stderr, "");
    return started.stdout;
  };
  assert.equal(startIn(temporaryRepository()), "");
  assert.ok(!existsSync(join(homeFolder(), "published.json")));
  const joined = temporaryRepository();
  writeFileSync(join(joined, "honsha.json"), "{}\n");
  assert.match(startIn(joined), /^# Honsha\n[\s\S]+\n- A newer version of this plugin is published\. .+\n$/);
  // In the middle of a session the rest of the context comes again, and this does not.
  assert.doesNotMatch(startIn(joined, "compact"), /newer version/);
});

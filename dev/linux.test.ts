import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../base/git.ts";
import { until } from "../base/commands-testing.ts";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { spawn, spawnSync } from "../base/programs.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "../base/testing.ts";
import { type Ended, runTests } from "./linux.ts";

isolateGit();

// For these tests alone, as another session may run its own in a container meanwhile.
const TEMPORARY = temporaryFolder();
// The first is for Windows, and the other for each other system.
Object.assign(process.env, { TEMP: TEMPORARY, TMPDIR: TEMPORARY });
/** The folders that hold a commit for the container. */
const holding = (): string[] => readdirSync(TEMPORARY).filter((each) => each.startsWith("honsha-linux-"));

const read = (...path: string[]): string => readFileSync(join(PLUGIN_ROOT, ...path), "utf8");

test("the image holds what the pipeline holds: each scanner at its version and digest, on the same Node.js", () => {
  const image = read("dev", "linux.Dockerfile");
  const pipeline = read(".github", "workflows", "check.yml");
  const held = /https:\/\/github\.com\/\S+\/releases\/download\/\S+|\b[0-9a-f]{64} {2}\S+(?=")/g;
  const ofPipeline = pipeline.match(held) ?? [];
  assert.equal(ofPipeline.length, 4);
  assert.deepEqual(image.match(held), ofPipeline);
  const [, major = "none"] = /node-version: (\d+)/.exec(pipeline) ?? [];
  assert.match(image, new RegExp(`^FROM node:${major}-\\S+@sha256:[0-9a-f]{64}$`, "m"));
});

const WELL: Ended = { status: 0, stdout: "linux 32 1000\n" };
/** As docker ends where there is no engine, and where one that is starting answers with an error. */
const OFF: Ended = { status: 1, stdout: " 0 0\n" };
const STARTING: Ended = { status: 0, stdout: " 0 0\n" };

/** The words that tell the commands of docker apart: those of Docker Desktop have two. */
const wordsOf = (args: string[]): string => args.slice(0, args[0] === "desktop" ? 2 : 1).join(" ");

/**
 * `docker` says how each command of docker ends, by its words: with a list, one after the other, and then as the last.
 * There is no Docker Desktop unless it says so, and the clock moves by the pauses alone.
 */
function runOn(platform: NodeJS.Platform, docker: Partial<Record<string, Ended | Ended[]>>, folder = committed()) {
  const said: string[] = [];
  const ran: {
    program: string;
    args: string[];
    input?: string | Buffer;
    report?: string;
    limitMs?: number;
    after: number;
    held: string[];
  }[] = [];
  const clock = { ms: 0 };
  const well: Record<string, Ended> = {
    info: WELL,
    "desktop version": { status: 1, stdout: "" },
    "desktop start": { status: 1, stdout: "" },
    image: { status: 0, stdout: "1f\n" },
    build: { status: 0, stdout: "" },
    run: { status: 0, stdout: "" },
  };
  const status = runTests(folder, {
    platform,
    say: (line) => said.push(line),
    now: () => clock.ms,
    pause: (ms) => void (clock.ms += ms),
    run(program, args, more = {}) {
      const before = ran.filter((each) => wordsOf(each.args) === wordsOf(args)).length;
      ran.push({ program, args, ...more, after: said.length, held: holding() });
      const ended = [{ ...well, ...docker }[wordsOf(args)] ?? []].flat();
      return (program === "docker" && (ended[before] ?? ended.at(-1))) || { status: 0, stdout: "" };
    },
  });
  const words = ran.map(({ program, args }) => (program === "docker" ? wordsOf(args) : "here"));
  return { status, said: said.join("\n"), ran, words, folder, ms: clock.ms };
}

function committed(): string {
  const folder = temporaryRepository();
  commitFile(folder, "one.txt", "one\n");
  return folder;
}

test("the commit is tested in the container, which is given nothing else of the machine and no network", () => {
  const { status, said, ran, words, folder } = runOn("win32", {});
  assert.equal(status, 0);
  assert.deepEqual(words, ["info", "image", "run"]);
  const { args = [], input = "", report, held } = ran.at(-1) ?? {};
  // A run that is stopped while the container runs has nothing left to take away.
  assert.deepEqual([held, holding()], [[], []]);
  assert.ok(args.includes("--interactive"));
  const commit = mustGit(folder, "rev-parse", "HEAD");
  assert.deepEqual(
    args.filter((each) => /^(--mount|--volume|-v)/.test(each)),
    [],
  );
  const bundle = join(folder, "given.bundle");
  writeFileSync(bundle, input);
  assert.equal(mustGit(folder, "bundle", "list-heads", bundle), `${commit} HEAD`);
  assert.ok(args.includes("--network=none"));
  assert.equal(args.at(-1), commit);
  // Two such containers fit in the memory, and the machine's others come first, at the 1024 shares that docker gives.
  for (const part of ["--cpus=24", "--cpu-shares=512", "--memory=300"]) assert.ok(args.includes(part), args.join(" "));
  assert.equal(report, join(folder, "coverage", "lcov.info"));
  assert.match(said, /^The tests ran in Linux, in honsha-tests:[0-9a-f]{16}, on [0-9a-f]{40}\.$/);
  assert.match(args.at(-3) ?? "", /^timeout --kill-after=10 900 node --test /m);
  assert.match(args.at(-3) ?? "", / --test-reporter=\.\/dev\/skipped\.ts --test-reporter-destination=stderr /);
});

test("the image is built where it is not here, from its file alone", () => {
  const { ran, words, status } = runOn("win32", { image: { status: 0, stdout: "\n" } });
  assert.equal(status, 0);
  assert.deepEqual(words, ["info", "image", "build", "run"]);
  assert.equal(ran[2]?.args.at(-1), "-");
  assert.equal(ran[2]?.input, read("dev", "linux.Dockerfile").replaceAll("\r\n", "\n"));
  assert.ok(ran[3]?.args.includes(ran[2]?.args.find((each) => each.startsWith("honsha-tests:")) ?? "none"));
});

test("where Docker cannot do its part the tests run on this machine, and the last line says so", () => {
  const none = { status: null, stdout: "" };
  const cases: [Partial<Record<string, Ended>>, RegExp][] = [
    [{ info: none }, /^Docker does not run here, or runs no Linux: the tests run on this machine/],
    [{ info: { status: 1, stdout: "" } }, /^Docker does not run here/],
    [{ info: { status: 0, stdout: "windows 32 1000" } }, /^Docker does not run here, or runs no Linux/],
    // Docker takes a limit of 0 for none: that of 3 comes to it too.
    [
      { info: { status: 0, stdout: "linux 32 0" } },
      /^Docker does not say how much memory it has, .+: the tests run on/,
    ],
    [{ info: { status: 0, stdout: "linux 32 3" } }, /^Docker does not say how much memory it has/],
    [{ info: { status: 0, stdout: "linux 32" } }, /^Docker does not say how much memory it has/],
    [
      { image: { status: 0, stdout: "" }, build: { status: 1, stdout: "" } },
      /could not be built: the tests run on this/m,
    ],
    [{ run: { status: 125, stdout: "" } }, /^Docker did not start the container: the tests run on this machine/m],
  ];
  for (const [docker, why] of cases) {
    const { status, said, ran, words } = runOn("win32", docker);
    assert.match(said, why);
    assert.match(said, /\nThe tests ran on this machine, and not in Linux: .+\.$/);
    assert.doesNotMatch(said, /ran in Linux/);
    assert.equal(words.at(-1), "here");
    assert.ok(ran.at(-1)?.args.includes("--experimental-test-coverage"));
    assert.equal(status, 0);
  }
});

const DESKTOP: Ended = { status: 0, stdout: "" };

test("a Docker Desktop that is off is started, which is said first, and the tests run in Linux once it answers", () => {
  // Another session may be starting it too: how the start ends does not count.
  for (const started of [DESKTOP, { status: 1, stdout: "" }, { status: null, stdout: "" }]) {
    const { status, said, ran, words } = runOn("win32", {
      info: [OFF, OFF, STARTING, WELL],
      "desktop version": DESKTOP,
      "desktop start": started,
    });
    assert.equal(status, 0);
    assert.deepEqual(words, ["info", "desktop version", "desktop start", "info", "info", "info", "image", "run"]);
    assert.deepEqual([ran[1]?.after, ran[2]?.after], [0, 1]);
    assert.match(
      said,
      /^Docker does not answer: Docker Desktop is started now, .+ about 3 minutes at most\. .+ left run/,
    );
    assert.match(said, /\nThe tests ran in Linux, in \S+, on [0-9a-f]{40}\.$/);
    // A docker that is starting may hold a question for good.
    assert.ok(ran.slice(0, 6).every(({ limitMs = 0 }) => limitMs > 0));
  }
});

test("an engine that answers with an error, as one that another session is starting, is waited for", () => {
  const starting = runOn("win32", { info: [STARTING, STARTING, WELL], "desktop version": DESKTOP });
  assert.deepEqual(starting.words, ["info", "desktop version", "desktop start", "info", "info", "image", "run"]);
  assert.match(starting.said, /\nThe tests ran in Linux, /);
  const stuck = runOn("win32", { info: STARTING, "desktop version": DESKTOP });
  assert.deepEqual([stuck.ms, stuck.words.at(-1)], [180_000, "here"]);
});

test("a Docker Desktop that does not answer in time is waited for no longer, and the tests run on this machine", () => {
  const { status, said, words, ms } = runOn("win32", { info: OFF, "desktop version": DESKTOP });
  assert.equal(status, 0);
  assert.equal(ms, 180_000);
  assert.equal(words.at(-1), "here");
  assert.equal(words.filter((each) => each === "desktop start").length, 1);
  assert.match(
    said,
    /\nThe tests ran on this machine, and not in Linux: Docker Desktop was asked to start, .+ 3 minutes\.$/,
  );
});

test("nothing is started where there is no Docker Desktop, or where Docker answers and runs no Linux", () => {
  const off = runOn("win32", { info: OFF });
  assert.deepEqual(off.words, ["info", "desktop version", "here"]);
  const windows = runOn("win32", { info: { status: 0, stdout: "windows 32 1000" }, "desktop version": DESKTOP });
  assert.deepEqual(windows.words, ["info", "here"]);
  for (const { said } of [off, windows]) assert.doesNotMatch(said, /Docker Desktop/);
});

test("tests that fail in the container fail, and are not tried again on this machine", () => {
  for (const failed of [1, 137]) {
    const { status, said, words } = runOn("win32", { run: { status: failed, stdout: "" } });
    assert.match(said, /^The tests ran in Linux/);
    assert.equal(status, failed);
    assert.equal(words.at(-1), "run");
  }
});

/** What the container runs, for a commit whose own reporter is `script`: it runs in the process whose status counts. */
function inside(script: string) {
  const folder = temporaryRepository();
  commitFile(folder, "dev/skipped.ts", `export default async function* () {}\n${script}\n`);
  const { args = [], input = "" } = runOn("win32", {}, folder).ran.at(-1) ?? {};
  const [program = "", ...rest] = args.slice(args.indexOf("sh"));
  // Node.js runs no tests inside a test but where the variable of the outer run is away.
  const { NODE_TEST_CONTEXT: _outer, ...env } = process.env;
  return { program, args: rest, input, options: { cwd: temporaryFolder(), env } };
}

test("tests that end with docker's own status are tests that failed, and any other status is theirs", () => {
  for (const [ended, status] of [
    [125, 1],
    [3, 3],
    [0, 0],
  ] as const) {
    const { program, args, input, options } = inside(`process.exit(${ended});`);
    assert.equal(spawnSync(program, args, { ...options, input }).status, status);
  }
});

test("a container that is interrupted ends at once, and waits for no test", async () => {
  const began = join(temporaryFolder(), "pid");
  const { program, args, input, options } = inside(
    `import { renameSync, writeFileSync } from "node:fs";
const began = ${JSON.stringify(began)};
writeFileSync(began + ".new", String(process.pid));
renameSync(began + ".new", began);
await new Promise((ended) => setTimeout(ended, 60_000));`,
  );
  const sh = spawn(program, args, { ...options, stdio: ["pipe", "ignore", "ignore"] });
  sh.stdin.end(input);
  await until(() => existsSync(began), "the tests did not begin");
  sh.kill("SIGINT");
  try {
    await until(() => sh.exitCode !== null || sh.signalCode !== null, "it waits for the tests");
  } finally {
    // In a container it ends with its first process.
    process.kill(Number(readFileSync(began, "utf8")));
  }
});

test("what is not committed is tested by no container, and on Linux the tests run where they are", () => {
  const folder = committed();
  writeFileSync(join(folder, "two.txt"), "two\n");
  const { status, said, words } = runOn("win32", {}, folder);
  assert.equal(status, 1);
  assert.match(said, /changes that are not committed:\n\?\? two\.txt/);
  assert.deepEqual(words, []);
  assert.deepEqual(runOn("linux", {}, folder).words, ["here"]);
});

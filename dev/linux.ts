// Runs the plugin's tests, with their coverage, on the last commit in a Linux container, since on Windows git takes
// many times as long to start. A Docker Desktop that is off is started for it, which is said first. Where Docker cannot
// do it they run on this machine: they are never skipped.

import { createHash } from "node:crypto";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { mustGit } from "../base/git.ts";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { hostEnvironment, spawnSync } from "../base/programs.ts";

const REPORT = "coverage/lcov.info";

/** The coverage report goes on stdout, so that the container can write nothing on the machine. */
export const TESTS = [
  "--test",
  "--experimental-test-coverage",
  "--test-reporter=dot",
  "--test-reporter-destination=stderr",
  "--test-reporter=lcov",
  "--test-reporter-destination=stdout",
];

/** In the container a test that is skipped, and that does not run on the machine either, fails the run. */
const IN_CONTAINER = TESTS.map((each) => (each === "--test-reporter=dot" ? "--test-reporter=./dev/skipped.ts" : each));

/** As long as the pipeline gives them, many times what they need. */
const LONGEST_SECONDS = 900;

/** A docker that is starting may hold a question, and give no answer to it. */
const ANSWER_MS = 30_000;

/** It takes some ten seconds, and longer while the machine itself is starting. */
const DESKTOP_MINUTES = 3;
const LOOK_EVERY_MS = 1000;

const BUNDLE = "commit.bundle";

/** `docker run` ends with this where docker itself failed, and else with the status of what it ran. */
const DOCKER_FAILED = 125;

/** `$1` is the commit, and stdin its bundle. The clone is the container's own, and so is what the tests write. */
const INSIDE = [
  "set -e",
  `cat > ${BUNDLE}`,
  "git init --quiet work",
  "cd work",
  `git fetch --quiet --no-tags ../${BUNDLE} HEAD`,
  'git checkout --quiet --detach "$1"',
  "status=0",
  // A container goes on after the program that started it has ended, so a suite that hangs is stopped from inside.
  `timeout --kill-after=10 ${LONGEST_SECONDS} node ${IN_CONTAINER.join(" ")} &`,
  // Interrupted, sh ends at once, and the container with it: a command that is not behind `&` it would wait for.
  'wait "$!" || status=$?',
  // Tests that end with docker's own status failed: taken for a docker that did, they would run again on the machine.
  `[ "$status" != ${DOCKER_FAILED} ] || exit 1`,
  'exit "$status"',
].join("\n");

/** `status` is null where the program did not start or was ended at its limit, and `stdout` empty where it went to a file. */
export interface Ended {
  status: number | null;
  stdout: string;
}

/** `input` goes on the program's stdin, and `report` is the file that takes its stdout. `quiet` shows no stderr. */
interface Running {
  input?: string | Buffer;
  report?: string;
  limitMs?: number;
  quiet?: boolean;
}

export function runProgram(
  program: string,
  args: string[],
  { input = "", report, limitMs, quiet = false }: Running = {},
): Ended {
  if (report !== undefined) mkdirSync(dirname(report), { recursive: true });
  const out = report === undefined ? "pipe" : openSync(report, "w");
  const { status, stdout } = spawnSync(program, args, {
    cwd: PLUGIN_ROOT,
    input,
    encoding: "utf8",
    stdio: ["pipe", out, quiet ? "ignore" : "inherit"],
    env: hostEnvironment(),
    timeout: limitMs,
    killSignal: "SIGKILL",
  });
  if (typeof out === "number") closeSync(out);
  return { status, stdout: stdout ?? "" };
}

export interface Machine {
  platform: NodeJS.Platform;
  run: typeof runProgram;
  say(line: string): void;
  now(): number;
  pause(ms: number): void;
}

type InContainer = { why: string } | { status: number | null };

interface Docker {
  system: string;
  cpus: number;
  memory: number;
}

const NO_LINUX = { why: "Docker does not run here, or runs no Linux" };

function answering({ run }: Machine, quiet: boolean): Docker | null {
  const asking = ["info", "--format", "{{.OSType}} {{.NCPU}} {{.MemTotal}}"];
  const { status, stdout } = run("docker", asking, { limitMs: ANSWER_MS, quiet });
  const [system = "", cpus = "", memory = ""] = stdout.trimEnd().split(" ");
  // Where an engine that is starting answers with an error, docker ends with 0 all the same, and names no system.
  if (status !== 0 || system === "") return null;
  return { system, cpus: Number(cpus), memory: Number(memory) };
}

function startedDesktop(machine: Machine): Docker | { why: string } {
  const { run, say, now, pause } = machine;
  // A docker with no Docker Desktop does not know the word, and fails.
  if (run("docker", ["desktop", "version"], { limitMs: ANSWER_MS, quiet: true }).status !== 0) return NO_LINUX;
  say(
    `Docker does not answer: Docker Desktop is started now, and waited for about ${DESKTOP_MINUTES} minutes at most. ` +
      "It is left running after the tests.",
  );
  const until = now() + DESKTOP_MINUTES * 60_000;
  // How this ends tells nothing: another session may be starting it too. What counts is that docker answers.
  run("docker", ["desktop", "start", "--detach"], { limitMs: ANSWER_MS });
  while (now() < until) {
    pause(LOOK_EVERY_MS);
    const docker = answering(machine, true);
    if (docker !== null) return docker;
  }
  return { why: `Docker Desktop was asked to start, and did not answer in about ${DESKTOP_MINUTES} minutes` };
}

function inContainer(root: string, machine: Machine): InContainer {
  const { run, say } = machine;
  const docker = answering(machine, false) ?? startedDesktop(machine);
  if ("why" in docker) return docker;
  const { system, cpus, memory } = docker;
  if (system !== "linux") return NO_LINUX;
  // Two may run at once, for two sessions: the memory of both leaves room for the machine's other containers.
  const mostMemory = Math.floor(memory * 0.3);
  // Docker takes a limit of 0 for none.
  if (!(mostMemory > 0))
    return { why: "Docker does not say how much memory it has, so a container would run with no limit of it" };

  const file = readFileSync(join(PLUGIN_ROOT, "dev", "linux.Dockerfile"), "utf8").replaceAll("\r\n", "\n");
  const image = `honsha-tests:${createHash("sha256").update(file).digest("hex").slice(0, 16)}`;
  if (run("docker", ["image", "ls", "--quiet", image]).stdout.trim() === "") {
    say(`The image ${image} is not here: it is built once.`);
    // The file is given alone, on stdin: nothing of the repository goes in the image.
    if (run("docker", ["build", "--quiet", "--tag", image, "-"], { input: file }).status !== 0)
      return { why: `the image of dev/linux.Dockerfile could not be built` };
  }

  return started(root, machine, { image, bundle: bundled(root), cpus, mostMemory });
}

/**
 * Git's bundle of the commit, which is all of the machine that the container is given: git's own folder holds more. Its
 * file is gone before the tests begin, since a run that is ended meanwhile would leave it.
 */
function bundled(root: string): Buffer {
  const folder = mkdtempSync(join(tmpdir(), "honsha-linux-"));
  try {
    const file = join(folder, BUNDLE);
    mustGit(root, "bundle", "create", "--quiet", file, "HEAD");
    return readFileSync(file);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function started(
  root: string,
  { run, say }: Machine,
  { image, bundle, cpus, mostMemory }: { image: string; bundle: Buffer; cpus: number; mostMemory: number },
): InContainer {
  const commit = mustGit(root, "rev-parse", "HEAD");
  const { status } = run(
    "docker",
    [
      "run",
      "--rm",
      "--init",
      "--interactive",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      // What is tested may be anyone's: it finds nothing to send, and nowhere to send it.
      "--network=none",
      // Where the processors are all taken, 512 shares weigh half of what another container has.
      `--cpus=${Math.max(1, Math.floor(cpus * 0.75))}`,
      "--cpu-shares=512",
      `--memory=${mostMemory}`,
      image,
      "sh",
      "-c",
      INSIDE,
      "sh",
      commit,
    ],
    { input: bundle, report: join(root, REPORT) },
  );
  if (status === null || status === DOCKER_FAILED) return { why: "Docker did not start the container" };
  say(`The tests ran in Linux, in ${image}, on ${commit}.`);
  return { status };
}

export function runTests(root: string, machine: Machine): number {
  const here = (): number => machine.run(process.execPath, TESTS, { report: join(root, REPORT) }).status ?? 1;
  if (machine.platform === "linux") return here();
  const uncommitted = mustGit(root, "status", "--porcelain");
  if (uncommitted !== "") {
    machine.say(`What the container tests is a commit, and there are changes that are not committed:\n${uncommitted}`);
    return 1;
  }
  const ended = inContainer(root, machine);
  if ("status" in ended) return ended.status ?? 1;
  machine.say(`${ended.why}: the tests run on this machine, which takes many times as long.`);
  const status = here();
  machine.say(`The tests ran on this machine, and not in Linux: ${ended.why}.`);
  return status;
}

if (import.meta.main) {
  process.exitCode = runTests(PLUGIN_ROOT, {
    platform: process.platform,
    say: (line) => console.error(line),
    now: Date.now,
    pause: (ms) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms),
    run: runProgram,
  });
}

// Runs the plugin's tests, with their coverage, on the last commit in a Linux container, since on Windows git takes
// many times as long to start. Where Docker cannot do it they run on this machine: they are never skipped.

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

/** Git's bundle of the commit, and all of the machine that the container is given: git's own folder holds more. */
const BUNDLE = "commit.bundle";

/** `$1` is the commit. The clone is the container's own, and so is what the tests write. */
const INSIDE = [
  "set -e",
  "git init --quiet work",
  "cd work",
  `git fetch --quiet --no-tags /given/${BUNDLE} HEAD`,
  'git checkout --quiet --detach "$1"',
  // A container goes on after the program that started it has ended, so a suite that hangs is stopped from inside.
  `exec timeout --kill-after=10 ${LONGEST_SECONDS} node ${IN_CONTAINER.join(" ")}`,
].join("\n");

/** `status` is null where the program did not start, and `stdout` is empty where it went to a file. */
export interface Ended {
  status: number | null;
  stdout: string;
}

export interface Machine {
  platform: NodeJS.Platform;
  /** `input` goes on the program's stdin, and `report` is the file that takes its stdout. */
  run(program: string, args: string[], more?: { input?: string; report?: string }): Ended;
  say(line: string): void;
}

/** `docker run` ends with this where docker itself failed, and else with the status of what it ran. */
const DOCKER_FAILED = 125;

type InContainer = { why: string } | { status: number | null };

function inContainer(root: string, machine: Machine): InContainer {
  const { run, say } = machine;
  const asked = run("docker", ["info", "--format", "{{.OSType}} {{.NCPU}} {{.MemTotal}}"]);
  const [system = "", cpus = "", memory = ""] = asked.stdout.trim().split(" ");
  if (asked.status !== 0 || system !== "linux") return { why: "Docker does not run here, or runs no Linux" };

  const file = readFileSync(join(PLUGIN_ROOT, "dev", "linux.Dockerfile"), "utf8").replaceAll("\r\n", "\n");
  const image = `honsha-tests:${createHash("sha256").update(file).digest("hex").slice(0, 16)}`;
  if (run("docker", ["image", "ls", "--quiet", image]).stdout.trim() === "") {
    say(`The image ${image} is not here: it is built once.`);
    // The file is given alone, on stdin: nothing of the repository goes in the image.
    if (run("docker", ["build", "--quiet", "--tag", image, "-"], { input: file }).status !== 0)
      return { why: `the image of dev/linux.Dockerfile could not be built` };
  }

  const given = mkdtempSync(join(tmpdir(), "honsha-linux-"));
  try {
    mustGit(root, "bundle", "create", "--quiet", join(given, BUNDLE), "HEAD");
    return started(root, machine, { image, given, cpus: Number(cpus), memory: Number(memory) });
  } finally {
    rmSync(given, { recursive: true, force: true });
  }
}

function started(
  root: string,
  { run, say }: Machine,
  { image, given, cpus, memory }: { image: string; given: string; cpus: number; memory: number },
): InContainer {
  const commit = mustGit(root, "rev-parse", "HEAD");
  const { status } = run(
    "docker",
    [
      "run",
      "--rm",
      "--init",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      // What is tested may be anyone's: it finds nothing to send, and nowhere to send it.
      "--network=none",
      // Two may run at once, for two sessions: the memory of both leaves room for the machine's other containers. Where
      // the processors are all taken, 512 shares weigh half of what another container has.
      `--cpus=${Math.max(1, Math.floor(cpus * 0.75))}`,
      "--cpu-shares=512",
      `--memory=${Math.floor(memory * 0.3)}`,
      `--mount=type=bind,source=${given},target=/given,readonly`,
      image,
      "sh",
      "-c",
      INSIDE,
      "sh",
      commit,
    ],
    { report: join(root, REPORT) },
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
    run(program, args, { input = "", report } = {}) {
      if (report !== undefined) mkdirSync(dirname(report), { recursive: true });
      const out = report === undefined ? "pipe" : openSync(report, "w");
      const { status, stdout } = spawnSync(program, args, {
        cwd: PLUGIN_ROOT,
        input,
        encoding: "utf8",
        stdio: ["pipe", out, "inherit"],
        env: hostEnvironment(),
      });
      if (typeof out === "number") closeSync(out);
      return { status, stdout: stdout ?? "" };
    },
  });
}

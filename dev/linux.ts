// Runs the plugin's tests, with their coverage, in a Linux container: on Windows they wait for the start of git, which
// takes many times as long there. The container reads git's folder of this repository, and tests the commit that is
// there; the coverage report comes back on its stdout, so nothing of the machine can be written from inside. Where Docker
// does not run, or cannot make the image, the tests run here: they are never skipped. The last line of what this prints
// says where they ran. What only the machine can say, its own tests do (`*.windows.test.ts`), which run there too. It belongs to the work on the plugin: no project that uses the plugin runs it.

import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { mustGit } from "../base/git.ts";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { hostEnvironment, spawnSync } from "../base/programs.ts";

const REPORT = "coverage/lcov.info";

/** The tests as they run anywhere: how they go on stderr, and the coverage report on stdout. */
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

/** How long the tests may take in the container: as long as the pipeline gives them, many times what they need. */
const LONGEST_SECONDS = 900;

/** What the container does with the commit, its first argument: the clone is its own, and so is what the tests write. */
const INSIDE = [
  "set -e",
  "git init --quiet work",
  "cd work",
  'git fetch --quiet --no-tags /repository "$1"',
  "git checkout --quiet --detach FETCH_HEAD",
  // A container goes on where the program that started it is ended: none outlives a suite that hangs.
  `exec timeout --kill-after=10 ${LONGEST_SECONDS} node ${IN_CONTAINER.join(" ")}`,
].join("\n");

/** How a program ended, null where it did not start, and what it printed on stdout where that went to no file. */
export interface Ended {
  status: number | null;
  stdout: string;
}

/** What the script needs of the machine: the tests give another. */
export interface Machine {
  platform: NodeJS.Platform;
  /** Runs a program with this on its stdin. With `report`, its stdout goes to that file. */
  run(program: string, args: string[], more?: { input?: string; report?: string }): Ended;
  say(line: string): void;
}

/** The docker that did not do its own part ends with this status, and not with the one of what it ran. */
const DOCKER_FAILED = 125;

/** Why the container could not run the tests, or the status that they ended with. */
function inContainer(root: string, machine: Machine): { why: string } | { status: number | null } {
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

  const commit = mustGit(root, "rev-parse", "HEAD");
  const folder = mustGit(root, "rev-parse", "--path-format=absolute", "--git-common-dir");
  const { status } = run(
    "docker",
    [
      "run",
      "--rm",
      "--init",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      // Two of them run side by side, as those of two sessions: the memory of both leaves room for the other containers
      // of the machine. Of the processors each takes what is free up to its part, and where all are taken it weighs half
      // of what another container does.
      `--cpus=${Math.max(1, Math.floor(Number(cpus) * 0.75))}`,
      "--cpu-shares=512",
      `--memory=${Math.floor(Number(memory) * 0.3)}`,
      `--mount=type=bind,source=${folder},target=/repository,readonly`,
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

/** Runs the tests of the commit that is in a folder, and gives their status. */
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

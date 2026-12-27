import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../base/git.ts";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { commitFile, isolateGit, temporaryRepository } from "../base/testing.ts";
import { type Ended, runTests } from "./linux.ts";

isolateGit();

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

/** `docker` says how each command of docker ends, by the command's first word. */
function runOn(platform: NodeJS.Platform, docker: Partial<Record<string, Ended>>, folder = committed()) {
  const said: string[] = [];
  const ran: { program: string; args: string[]; input?: string; report?: string }[] = [];
  /** The folder that the container was given, with what it held then. */
  const given = { folder: "", files: [] as string[], heads: "" };
  const well: Record<string, Ended> = {
    info: { status: 0, stdout: "linux 32 1000\n" },
    image: { status: 0, stdout: "1f\n" },
    build: { status: 0, stdout: "" },
    run: { status: 0, stdout: "" },
  };
  const status = runTests(folder, {
    platform,
    say: (line) => said.push(line),
    run(program, args, more = {}) {
      ran.push({ program, args, ...more });
      const [, mounted] = /source=(.+),target=/.exec(args.find((each) => each.startsWith("--mount")) ?? "") ?? [];
      if (mounted !== undefined) {
        const files = readdirSync(mounted);
        given.folder = mounted;
        given.files = files;
        given.heads = mustGit(folder, "bundle", "list-heads", join(mounted, files[0] ?? ""));
      }
      const ended = { ...well, ...docker }[args[0] ?? ""];
      return program === "docker" && ended !== undefined ? ended : { status: 0, stdout: "" };
    },
  });
  const words = ran.map(({ program, args }) => (program === "docker" ? args[0] : "here"));
  return { status, said: said.join("\n"), ran, words, folder, given };
}

function committed(): string {
  const folder = temporaryRepository();
  commitFile(folder, "one.txt", "one\n");
  return folder;
}

test("the commit is tested in the container, which is given nothing else of the machine and no network", () => {
  const { status, said, ran, words, folder, given } = runOn("win32", {});
  assert.equal(status, 0);
  assert.deepEqual(words, ["info", "image", "run"]);
  const { args = [], report } = ran.at(-1) ?? {};
  const mounts = args.filter((each) => /^(--mount|--volume|-v)/.test(each));
  const commit = mustGit(folder, "rev-parse", "HEAD");
  assert.deepEqual(mounts, [`--mount=type=bind,source=${given.folder},target=/given,readonly`]);
  assert.deepEqual([given.files, given.heads], [["commit.bundle"], `${commit} HEAD`]);
  assert.equal(existsSync(given.folder), false);
  assert.ok(args.includes("--network=none"));
  assert.equal(args.at(-1), commit);
  // Two such containers fit in the memory, and the machine's others come first, at the 1024 shares that docker gives.
  for (const part of ["--cpus=24", "--cpu-shares=512", "--memory=300"]) assert.ok(args.includes(part), args.join(" "));
  assert.equal(report, join(folder, "coverage", "lcov.info"));
  assert.match(said, /^The tests ran in Linux, in honsha-tests:[0-9a-f]{16}, on [0-9a-f]{40}\.$/);
  assert.match(args.at(-3) ?? "", /^exec timeout --kill-after=10 900 node --test /m);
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

test("tests that fail in the container fail, and are not tried again on this machine", () => {
  for (const failed of [1, 137]) {
    const { status, said, words } = runOn("win32", { run: { status: failed, stdout: "" } });
    assert.match(said, /^The tests ran in Linux/);
    assert.equal(status, failed);
    assert.equal(words.at(-1), "run");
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

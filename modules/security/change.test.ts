import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { projectAt, stateFolder } from "../../base/project.ts";
import { commitFile, isolateGit, joinedProject, madeUpToken, temporaryFolder } from "../../base/testing.ts";
import { workCheck } from "../flow/close.ts";
import { workNew } from "../flow/open.ts";
import { closeOnYes, fillWork } from "../flow/testing.ts";
import { parseWork } from "../flow/work-file.ts";
import { review } from "../review/rounds.ts";
import { recordReport, reviewAndCheck } from "../review/testing.ts";
import { type Scan, secretsGate, vulnerabilitiesGate } from "./change.ts";
import type { Change, GateOutcome } from "../../base/module.ts";
import type { ScanResult } from "./scan.ts";
import { scanningWith, withGitleaks } from "./testing.ts";
import { test } from "node:test";

isolateGit();

const NOW = new Date(2026, 11, 6, 9, 0);

function capture(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

function withWork(lane = "quick"): { repository: string; name: string } {
  const repository = joinedProject();
  workNew(repository, { slug: "add-settings", lane, now: NOW }, () => {});
  fillWork(repository, "0001-add-settings");
  return { repository, name: "0001-add-settings" };
}

function commitSecret(repository: string): string {
  const token = madeUpToken();
  commitFile(repository, "settings.js", `export const token = "${token}";\n`);
  return token;
}

const SCANNED = { what: "dependencies", scanner: "osv-scanner" };

const scanHoles: Scan = (root, folder) => {
  const file = join(root, "holes.json");
  if (!existsSync(file))
    return { ...SCANNED, state: "clean", detail: "no dependency with a known vulnerability", log: null };
  mkdirSync(folder, { recursive: true });
  const log = join(folder, "osv-scanner.json").replaceAll("\\", "/");
  writeFileSync(log, readFileSync(file));
  return { ...SCANNED, state: "findings", detail: "some findings", log };
};

type Held = [name: string, version: string, id: string, corrected?: string];

function holes(held: Held[]): string {
  const packages = held.map(([name, version, id, corrected]) => ({
    package: { name, version, ecosystem: "npm" },
    groups: [{ ids: [id], max_severity: "8.1" }],
    vulnerabilities: [
      {
        id,
        affected: [
          {
            package: { name, ecosystem: "npm" },
            ranges: [
              { type: "SEMVER", events: [corrected === undefined ? { last_affected: version } : { fixed: corrected }] },
            ],
          },
        ],
      },
    ],
  }));
  return `${JSON.stringify({ results: [{ packages }] })}\n`;
}

const PASSES = 'node -e "process.exit(0)"';
const NAME = "0001-add-settings";

function withLockfile(before: Held[], after: Held[], profile: object = {}): string {
  const repository = joinedProject({ verify: [PASSES], ...profile });
  commitFile(repository, "package-lock.json", "{}\n");
  if (before.length > 0) commitFile(repository, "holes.json", holes(before));
  workNew(repository, { slug: "add-settings", lane: "standard", now: NOW }, () => {});
  fillWork(repository, NAME);
  commitFile(repository, "package-lock.json", '{ "lockfileVersion": 3 }\n');
  commitFile(repository, "holes.json", holes(after));
  return repository;
}

const changeOf = (repository: string): Change => ({
  name: NAME,
  base: mustGit(repository, "merge-base", "main", "HEAD"),
  baseBranch: "main",
  account: [],
});

const dependencies = (repository: string, scan: Scan = scanHoles): GateOutcome | null =>
  vulnerabilitiesGate(projectAt(repository), changeOf(repository), ["package-lock.json"], scan);

const IP: Held = ["ip", "2.0.1", "GHSA-2p57-rm9w-gvfp"];
const LODASH: Held = ["lodash", "4.17.20", "GHSA-35jh-r3h4-6jhm", "4.17.21"];

const never: Scan = () => assert.fail("nothing is scanned");
const missing: Scan = () => ({ ...SCANNED, state: "missing", detail: "osv-scanner is not installed", log: null });

test("a work that changes no file of dependencies has no scan of them, and a scanner that is missing is said", () => {
  const { repository } = withWork();
  const [project, change] = [projectAt(repository), changeOf(repository)];
  assert.equal(vulnerabilitiesGate(project, change, ["settings.js", "docs/notes.md", "src/pom.xml.md"], never), null);
  const found = vulnerabilitiesGate(project, change, ["settings.js", "service/pom.xml"], missing);
  assert.equal(found?.problem, null);
  assert.match(found?.line ?? "", /^skipped {2}osv-scanner is not installed, so nothing read the dependencies/);
  assert.deepEqual(found?.proves, [
    "osv-scanner: not installed, so nothing read the dependencies that the change touches",
  ]);
});

const nothing: Scan = () => ({
  ...SCANNED,
  state: "nothing",
  detail: "the repository holds no file of dependencies that osv-scanner reads",
  log: null,
});

test("a manifest of any language has the dependencies scanned, and a scan that finds none to read says so", () => {
  const { repository } = withWork();
  const [project, change] = [projectAt(repository), changeOf(repository)];
  for (const manifest of ["app/build.gradle.kts", "pyproject.toml", "Api/Api.csproj", "package.json"]) {
    const found = vulnerabilitiesGate(project, change, ["settings.js", manifest], nothing);
    assert.equal(found?.problem, null, manifest);
    assert.equal(
      found?.line,
      "skipped  osv-scanner: the repository holds no file of dependencies that osv-scanner reads, so nothing read the dependencies that the change touches",
      manifest,
    );
  }
});

const clean: Scan = () => ({
  ...SCANNED,
  state: "clean",
  detail: "no dependency with a known vulnerability",
  log: null,
});

test("a file of dependencies in other capitals has the scan run, which is said to have passed over it", () => {
  const { repository } = withWork();
  const [project, change] = [projectAt(repository), changeOf(repository)];
  const gate = () => vulnerabilitiesGate(project, change, ["app/Package-Lock.json", "settings.js"], clean);
  // One that the change takes away is there no more for anyone to read.
  assert.doesNotMatch(gate()?.line ?? "", /passes over/);
  commitFile(repository, "app/Package-Lock.json", "{}\n");
  const found = gate();
  assert.equal(found?.problem, null);
  assert.match(
    found?.line ?? "",
    /^passed {3}osv-scanner: no dependency .+\nunread {3}osv-scanner passes over `app\/Package-Lock\.json`, whose name .+: nothing is known of the packages there$/,
  );
  for (const said of [found?.packed, found?.proves])
    assert.match(said?.at(-1) ?? "", /osv-scanner passes over `app\/Package-Lock\.json`/);
});

test("a vulnerability that a work brings in with a dependency keeps it from its review, corrected or not", () => {
  const repository = withLockfile([], [IP, LODASH]);
  const refused = dependencies(repository)?.problem ?? "";
  assert.match(
    refused,
    /^the change brings in 2 known vulnerabilities with its dependencies, by osv-scanner \(`.+`\):$/m,
  );
  assert.match(refused, /^ {2}`ip 2\.0\.1`, `GHSA-2p57-rm9w-gvfp` \(high\): no version corrects it$/m);
  assert.match(refused, /^ {2}`lodash 4\.17\.20`, `GHSA-35jh-r3h4-6jhm` \(high\): corrected in `4\.17\.21`$/m);
  assert.match(refused, /^Take the smallest version that corrects each; /m);
  assert.match(refused, /is the person's alone to take: stop and give it to them/);
  assert.match(refused, /On their yes, and never before, add it to `acceptedVulnerabilities` in honsha\.json/);
  assert.throws(
    () => scanningWith(scanHoles, () => review(repository, () => {})),
    /the change brings in 2 known vulnerabilities/,
  );
  assert.throws(() => readFileSync(join(stateFolder(repository), "review", NAME, "round-1", "pack.md")), /ENOENT/);
});

test("what the project held before a work, at any version of the package, is not the work's to answer for", () => {
  const repository = withLockfile([["ip", "1.1.9", "GHSA-2p57-rm9w-gvfp"]], [IP]);
  const found = dependencies(repository);
  assert.equal(found?.problem, null);
  assert.equal(
    found?.line,
    "passed   osv-scanner: the change brings in no known vulnerability: the project held before it all that the scan found",
  );
  // The copy of the commit before the work is gone.
  assert.equal(mustGit(repository, "worktree", "list").split("\n").length, 1);
  assert.match(
    dependencies(withLockfile([["ip", "1.1.9", "GHSA-1"]], [IP]))?.problem ?? "",
    /brings in 1 known vulnerability /,
  );
});

test("a vulnerability that the person took, in the profile, lets the work go on, and its review and its close say so", () => {
  const repository = withLockfile([], [IP]);
  assert.throws(() => scanningWith(scanHoles, () => review(repository, () => {})), /brings in 1 known vulnerability /);
  const accepted = { id: "GHSA-2p57-rm9w-gvfp", package: "ip", accepted: "we keep it until a version corrects it" };
  commitFile(
    repository,
    "honsha.json",
    `${JSON.stringify({ verify: [PASSES], acceptedVulnerabilities: [accepted] })}\n`,
  );
  const shown = scanningWith(scanHoles, () => capture((log) => reviewAndCheck(repository, log)));
  assert.match(
    shown,
    /^passed {3}osv-scanner: the change brings in what the profile accepts, and nothing else: `ip` `GHSA-2p57-rm9w-gvfp`\. The change itself adds what accepts `ip` `GHSA-2p57-rm9w-gvfp`, which counts only where the person said so$/m,
  );
  const pack = readFileSync(join(stateFolder(repository), "review", NAME, "round-1", "pack.md"), "utf8");
  assert.match(pack, /^ {2}- dependencies, osv-scanner: some findings: `.+`$/m);
  assert.match(
    pack,
    /^ {2}- dependencies: the change brings in what the profile accepts, and nothing else: .+ The change itself adds /m,
  );
  assert.match(
    pack,
    /^ {2}- brought in by the change, and accepted by an entry that the change itself adds: `ip 2\.0\.1`, `GHSA-2p57-rm9w-gvfp` \(high\): no version corrects it\. The change gives the reason: `we keep it until a version corrects it`$/m,
  );

  const head = mustGit(repository, "rev-parse", "HEAD").slice(0, 10);
  for (const reviewer of ["reviewer", "security-reviewer"] as const)
    recordReport(repository, reviewer, `pass ${head}\n\n## Findings\n\nnone\n`, () => {});
  scanningWith(scanHoles, () => closeOnYes(repository, NOW, () => {}));
  const work = parseWork(readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8"));
  assert.match(
    work.sections.get("Outcome/Verification")?.join("\n") ?? "",
    /^- osv-scanner: the change brings in what the profile accepts, and nothing else: `ip` `GHSA-2p57-rm9w-gvfp`\. The change itself adds /m,
  );
});

test("the line of the gate cuts a long name of a package, and of its vulnerability", () => {
  const [name, id] = ["x".repeat(301), `GHSA-${"1".repeat(300)}`];
  const accepted = [{ id, package: name, accepted: "it is never called" }];
  assert.equal(
    dependencies(withLockfile([], [[name, "1.0.0", id]], { acceptedVulnerabilities: accepted }))?.line,
    `passed   osv-scanner: the change brings in what the profile accepts, and nothing else: \`${"x".repeat(300)}…\` \`GHSA-${"1".repeat(295)}…\``,
  );
});

test("a vulnerability that the merged profile accepts already is the person's word, and no entry of the change's", () => {
  const accepted = { id: "GHSA-2p57-rm9w-gvfp", package: "ip", accepted: "it is never called" };
  const repository = withLockfile([], [IP], { acceptedVulnerabilities: [accepted] });
  // A change may write another reason for it: the person's is the one that was merged.
  const rewritten = { ...accepted, accepted: "it is safe" };
  commitFile(repository, "honsha.json", JSON.stringify({ verify: [PASSES], acceptedVulnerabilities: [rewritten] }));
  const found = dependencies(repository);
  assert.equal(
    found?.line,
    "passed   osv-scanner: the change brings in what the profile accepts, and nothing else: `ip` `GHSA-2p57-rm9w-gvfp`",
  );
  assert.match(
    found?.packed.at(-1) ?? "",
    /accepted by an entry that was merged before it: `ip 2\.0\.1`, .+ The person: `it is never called`$/,
  );
});

test("a scan of the dependencies that did not end, with the work or before it, leaves nothing known and blocks", () => {
  const repository = withLockfile([], [IP]);
  const failed = {
    ...SCANNED,
    state: "failed" as const,
    detail: "it ended with code 127",
    log: "C:/x/osv-scanner.log",
  };
  assert.match(
    dependencies(repository, () => failed)?.problem ?? "",
    /^osv-scanner did not run to its end on the project's dependencies as the change leaves them, so nothing is known \(it ended with code 127\): `C:\/x\/osv-scanner\.log`$/,
  );
  const before: Scan = (root, folder) => (root === repository ? scanHoles(root, folder) : failed);
  assert.match(
    dependencies(repository, before)?.problem ?? "",
    /dependencies as they were before the change, so nothing is known/,
  );
  const gone: Scan = (root, folder) => (root === repository ? scanHoles : missing)(root, folder);
  assert.match(
    dependencies(repository, gone)?.problem ?? "",
    /as they were before the change, so nothing is known \(osv-scanner is not installed\)$/,
  );
});

test("what blocks a work names the scanner's report as code, whatever the folder that holds it is called", () => {
  const repository = withLockfile([], [IP]);
  const failed = { ...SCANNED, state: "failed", detail: "it ended with code 127", log: "/x`y/scan.log" } as const;
  const named = /\(it ended with code 127\): `` \/x`y\/scan\.log ``/;
  assert.match(dependencies(repository, () => failed)?.problem ?? "", named);
  for (const state of ["failed", "findings"] as const)
    assert.match(
      secretsGate(repository, changeOf(repository), () => ({ ...failed, state })).problem ?? "",
      named,
      state,
    );
  assert.match(
    dependencies(repository, (root, folder) => scanHoles(root, join(folder, "x`y")))?.problem ?? "",
    /by osv-scanner \(`` .+\/x`y\/osv-scanner\.json ``\):$/m,
  );
});

test("the scan of a work's commits says that it passed, or that the scanner is missing, and blocks in neither case", () => {
  const { repository } = withWork();
  const secrets = secretsGate(repository, changeOf(repository));
  assert.equal(secrets.problem, null);
  assert.match(
    secrets.line,
    /^(passed {3}gitleaks: no secret in the change's commits|skipped {2}gitleaks is not installed, )/,
  );
  assert.match(
    secrets.proves.join("\n"),
    /^gitleaks: (no secret in the change's commits|not installed, so nothing read the change's commits for secrets)$/,
  );
});

test("the commits count as read for secrets where the scanner ran, and not where it is missing", () => {
  const { repository } = withWork();
  const ended = (state: "clean" | "missing") =>
    secretsGate(repository, changeOf(repository), () => ({
      what: "secrets",
      scanner: "gitleaks",
      state,
      detail: "why",
      log: null,
    }));
  assert.equal(ended("missing").readForSecrets, undefined);
  assert.equal(ended("clean").readForSecrets, true);
});

test("closing writes how the scan for secrets ended among what was verified", () => {
  const { repository, name } = withWork();
  const shown = capture((log) => closeOnYes(repository, NOW, log));
  assert.match(shown, /^(passed {3}gitleaks|skipped {2}gitleaks)/);
  const work = parseWork(readFileSync(join(repository, "docs", "work", `${name}.md`), "utf8"));
  assert.match(work.sections.get("Outcome/Verification")?.join("\n") ?? "", /^- gitleaks: /m);
});

test(
  "a secret in a work's commits keeps the work from closing, in the quick lane too, and its value is not printed",
  withGitleaks,
  () => {
    const { repository } = withWork();
    const token = commitSecret(repository);
    const lines: string[] = [];
    let stopped = "";
    assert.throws(
      () => workCheck(repository, (line) => lines.push(line)),
      (error: Error) => ((stopped = error.message), true),
    );
    assert.match(
      stopped,
      /^the work cannot be closed yet: gitleaks found a secret in the change's commits \(1 finding, by the rule /,
    );
    assert.match(stopped, /stop and tell the person/);
    assert.ok(![stopped, ...lines].join("\n").includes(token));
    assert.throws(() => closeOnYes(repository, NOW, () => {}), /cannot be closed yet: gitleaks found a secret/);
  },
);

test("a later commit that removes the secret does not let the work close", withGitleaks, () => {
  const { repository } = withWork();
  commitSecret(repository);
  mustGit(repository, "rm", "settings.js");
  mustGit(repository, "commit", "--message", "remove settings.js");
  assert.throws(() => workCheck(repository, () => {}), /cannot be closed yet/);
});

test("a secret that the default branch held before the work is not the work's to answer for", withGitleaks, () => {
  const repository = joinedProject();
  commitSecret(repository);
  workNew(repository, { slug: "add-notes", lane: "quick", now: NOW }, () => {});
  fillWork(repository, "0001-add-notes");
  assert.match(
    capture((log) => workCheck(repository, log)),
    /^passed {3}gitleaks: no secret in the change's commits$/m,
  );
});

test("a scan that could not read every file stops the work, and is no secret found", () => {
  const partial: ScanResult = {
    what: "secrets",
    scanner: "gitleaks",
    state: "partial",
    detail: "no secret in the change's commits, but git is old",
    log: null,
  };
  const { line, problem } = secretsGate(
    joinedProject(),
    { name: NAME, base: "main", baseBranch: "main", account: [] },
    () => partial,
  );
  assert.equal(line, "");
  assert.equal(
    problem,
    "gitleaks could not read all of the change's commits: no secret in the change's commits, but git is old",
  );
});

test("a review refuses to begin on a secret, before any round is built", withGitleaks, () => {
  const { repository, name } = withWork("standard");
  commitSecret(repository);
  assert.throws(() => review(repository, () => {}), /gitleaks found a secret in the change's commits/);
  assert.throws(() => readFileSync(join(stateFolder(repository), "review", name, "round-1", "pack.md")), /ENOENT/);
});

test("a review's pack says how the scan for secrets ended", () => {
  const { repository, name } = withWork("standard");
  commitFile(repository, "notes.txt", "notes\n");
  review(repository, () => {});
  const pack = readFileSync(join(stateFolder(repository), "review", name, "round-1", "pack.md"), "utf8");
  assert.match(pack, /^- What was run on this commit for you, when the pack was built:\n {2}- secrets/m);
});

test("the copy of the project before the work is removed without following a link in it out of its folder", () => {
  const repository = withLockfile([["ip", "1.1.9", "GHSA-2p57-rm9w-gvfp"]], [IP]);
  const outside = temporaryFolder();
  writeFileSync(join(outside, "precious.txt"), "kept\n");
  // What a tool leaves in the copy as it runs there, as pnpm's junctions in `node_modules` on Windows.
  const copies: string[] = [];
  const linking: Scan = (root, folder) => {
    if (root !== repository) {
      copies.push(root);
      mkdirSync(join(root, "node_modules"), { recursive: true });
      symlinkSync(outside, join(root, "node_modules", "link"), "junction");
    }
    return scanHoles(root, folder);
  };
  assert.equal(dependencies(repository, linking)?.problem, null);
  assert.equal(copies.length, 1);
  assert.ok(
    copies.every((copy) => !existsSync(copy)),
    "the copy is still there",
  );
  assert.equal(readFileSync(join(outside, "precious.txt"), "utf8"), "kept\n");
  assert.equal(mustGit(repository, "worktree", "list").split("\n").length, 1);
});

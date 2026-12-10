import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  GH,
  GIT,
  GITLEAKS,
  installHint,
  isDependencyFile,
  isTooOld,
  OSV,
  readGitleaks,
  readOsv,
  scanDependencies,
  scanLine,
  scanSecrets,
} from "./scan.ts";
import {
  commitFile,
  isolateGit,
  madeUpToken,
  mustGit,
  temporaryFolder,
  temporaryRepository,
  withGitleaks,
  withOsv,
} from "./testing.ts";

isolateGit();

test("a version is too old below the oldest that the plugin can use", () => {
  assert.ok(isTooOld("8.18.4", [8, 19]));
  assert.ok(isTooOld("7.6.1", [8, 19]));
  assert.ok(!isTooOld("8.19.0", [8, 19]));
  assert.ok(!isTooOld("9.0", [8, 19]));
});

test("gitleaks that ends with 0 found no secret", () => {
  assert.deepEqual(readGitleaks(0, "[]"), { state: "clean", detail: "no secret in the history" });
});

test("gitleaks that ends with the code asked for leaks found them, and its report counts them by rule", () => {
  const report = JSON.stringify([
    { RuleID: "generic-api-key", File: "a.js" },
    { RuleID: "aws-access-token", File: "b.js" },
    { RuleID: "generic-api-key", File: "c.js" },
  ]);
  assert.deepEqual(readGitleaks(3, report), {
    state: "findings",
    detail: "3 findings, by the rules aws-access-token, generic-api-key",
  });
  assert.equal(readGitleaks(3, null).state, "findings");
  assert.match(readGitleaks(3, "not json").detail, /its report cannot be read/);
});

test("gitleaks that ends with any other code failed, a leak's default code among them", () => {
  assert.deepEqual(readGitleaks(1, null), { state: "failed", detail: "it ended with code 1" });
  assert.equal(readGitleaks(null, null).state, "failed");
});

/** A report of OSV-Scanner with one file of dependencies, whose packages hold these groups of vulnerabilities. */
function osvReport(...packages: object[][]): string {
  const source = { path: "/repo/pom.xml", type: "lockfile" };
  return JSON.stringify({
    results: [{ source, packages: packages.map((groups) => ({ package: { name: "p", version: "1" }, groups })) }],
  });
}

test("a scan of the dependencies that found none with a vulnerability is clean", () => {
  assert.deepEqual(readOsv(0, JSON.stringify({ results: [] })), {
    state: "clean",
    detail: "no dependency with a known vulnerability",
  });
  assert.equal(readOsv(0, osvReport([])).state, "clean");
});

test("the vulnerabilities of the dependencies are counted by gravity, the gravest first, one for each group", () => {
  const printed = osvReport(
    [
      { ids: ["GHSA-1", "CVE-1"], max_severity: "5.3" },
      { ids: ["GHSA-2"], max_severity: "9.8" },
    ],
    [{ ids: ["GHSA-3"], max_severity: "4.0" }, { ids: ["GHSA-4"], max_severity: "2.1" }, { ids: ["GHSA-5"] }],
    [{ ids: ["GHSA-6"], max_severity: "7.5" }],
  );
  assert.deepEqual(readOsv(1, printed), {
    state: "findings",
    detail: "6 findings (1 critical, 1 high, 2 medium, 1 low, 1 unrated)",
  });
});

test("a report without groups counts the vulnerabilities that it names, and one that names none still says so", () => {
  const named = JSON.stringify({
    results: [{ packages: [{ vulnerabilities: [{ id: "GHSA-1" }, { id: "GO-1" }] }] }],
  });
  assert.deepEqual(readOsv(1, named), { state: "findings", detail: "2 findings (2 unrated)" });
  assert.deepEqual(readOsv(1, JSON.stringify({ results: [] })), {
    state: "findings",
    detail: "it found something, and its report names no vulnerability",
  });
});

test("a scan that found no file of dependencies read nothing, and one that ended otherwise failed", () => {
  assert.deepEqual(readOsv(128, ""), {
    state: "nothing",
    detail: "the repository holds no file of dependencies that osv-scanner reads",
  });
  assert.deepEqual(readOsv(127, ""), { state: "failed", detail: "it ended with code 127" });
  assert.equal(readOsv(null, "").state, "failed");
  assert.deepEqual(readOsv(0, "scanning…"), { state: "failed", detail: "what it printed is no JSON" });
  assert.deepEqual(readOsv(0, "{}"), { state: "failed", detail: "it gave no results" });
});

test("a file of dependencies is known by its name, in any folder and of any language", () => {
  for (const path of [
    "package-lock.json",
    "api/pnpm-lock.yaml",
    "pom.xml",
    "service/gradle.lockfile",
    "gradle/verification-metadata.xml",
    "requirements.txt",
    "worker/requirements-dev.txt",
    "uv.lock",
    "poetry.lock",
    "go.mod",
    "Cargo.lock",
    "package.json",
    "build.gradle",
    "app/build.gradle.kts",
    "pyproject.toml",
    "Api/Api.csproj",
    "Directory.Packages.props",
    "composer.json",
    "Gemfile",
  ]) {
    assert.equal(isDependencyFile(path), true, path);
  }
  for (const path of ["src/pom.xml.md", "docs/requirements.md", "lock.js", "src/package.json.ts", "gradle.md"]) {
    assert.equal(isDependencyFile(path), false, path);
  }
});

test("a scan's line names its log where there is something to read, and never where it is clean", () => {
  const base = { what: "dependencies", scanner: "osv-scanner", log: "C:/x/osv-scanner.json" };
  assert.equal(
    scanLine({ ...base, state: "findings", detail: "1 finding (1 high)" }),
    "dependencies, osv-scanner: 1 finding (1 high): `C:/x/osv-scanner.json`",
  );
  assert.equal(
    scanLine({ ...base, state: "clean", detail: "no dependency with a known vulnerability" }),
    "dependencies, osv-scanner: no dependency with a known vulnerability",
  );
  assert.match(
    scanLine({ ...base, state: "failed", detail: "it ended with code 127" }),
    /did not run to its end, so nothing is known/,
  );
});

test("a tool's install line is the platform's, or the tool's page", () => {
  assert.equal(installHint(GITLEAKS, "win32"), "`winget install --id Gitleaks.Gitleaks --exact`");
  assert.equal(installHint(GITLEAKS, "freebsd"), "see https://github.com/gitleaks/gitleaks/releases");
});

/** A machine that has these programs and no other. */
const having =
  (...programs: string[]) =>
  (program: string): boolean =>
    programs.includes(program);

test("on Linux the install line is of the package manager that the machine has, the distribution's first", () => {
  assert.equal(installHint(GIT, "linux", having("brew", "dnf")), "`dnf install git`");
  assert.equal(installHint(GIT, "linux", having("apt-get")), "`apt-get install git`");
  assert.equal(installHint(OSV, "linux", having("apk")), "`apk add osv-scanner`");
  assert.equal(installHint(OSV, "linux", having("apt-get", "brew")), "`brew install osv-scanner`");
  // Where the tool's page names no command for the machine's package manager, the page says how.
  assert.equal(installHint(GITLEAKS, "linux", having("apt-get")), "see https://github.com/gitleaks/gitleaks/releases");
  assert.equal(installHint(GH, "linux", having()), "see https://cli.github.com");
});

test("a secret scanner that is not installed is said, with what its absence leaves unread", () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "a\n");
  const result = scanSecrets(repository, temporaryFolder(), { command: "honsha-no-such-scanner" });
  assert.equal(result.state, "missing");
  assert.equal(result.log, null);
  assert.match(scanLine(result), /^secrets: gitleaks is not installed, so no scan reads the repository's history/);
});

test("a scanner of dependencies that is not installed is said, with what its absence leaves unread", () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "a\n");
  const result = scanDependencies(repository, temporaryFolder(), "honsha-no-such-scanner");
  assert.equal(result.state, "missing");
  assert.equal(result.log, null);
  assert.match(
    scanLine(result),
    /^dependencies: osv-scanner is not installed, so no scan reads the project's dependencies for known vulnerabilities/,
  );
});

// The test below runs OSV-Scanner itself, on the machines that have it. It asks nothing of the network.

test("osv-scanner says that a repository with no file of dependencies has none to read", withOsv, () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "a\n");
  const result = scanDependencies(repository, temporaryFolder());
  assert.equal(result.state, "nothing");
  assert.match(scanLine(result), /^dependencies: the repository holds no file of dependencies that osv-scanner reads/);
});

// The tests below run gitleaks itself, on the machines that have it.

test("gitleaks finds no secret in a repository that holds none", withGitleaks, () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "a\n");
  const result = scanSecrets(repository, temporaryFolder());
  assert.deepEqual([result.state, result.detail], ["clean", "no secret in the history"]);
});

test(
  "gitleaks finds a secret that a later commit removed, on a branch that is not checked out, and its report does not hold the value",
  withGitleaks,
  () => {
    const repository = temporaryRepository();
    commitFile(repository, "a.txt", "a\n");
    const token = madeUpToken();
    mustGit(repository, "switch", "--create", "side");
    commitFile(repository, "settings.js", `export const token = "${token}";\n`);
    mustGit(repository, "rm", "settings.js");
    mustGit(repository, "commit", "--message", "remove settings.js");
    mustGit(repository, "switch", "main");

    const result = scanSecrets(repository, temporaryFolder());
    assert.equal(result.state, "findings");
    assert.match(result.detail, /^1 finding, by the rule /);
    const report = readFileSync(result.log ?? "", "utf8");
    assert.match(report, /"File": "settings\.js"/);
    assert.ok(!report.includes(token), "the report holds the secret's value");
  },
);

test("a comment on the secret's line that tells gitleaks to look away silences nothing", withGitleaks, () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "a\n");
  commitFile(repository, "settings.js", `export const token = "${madeUpToken()}"; // gitleaks:allow\n`);
  assert.equal(scanSecrets(repository, temporaryFolder()).state, "findings");
});

test("gitleaks that cannot read its configuration failed, and what it printed is kept", withGitleaks, () => {
  const repository = temporaryRepository();
  commitFile(repository, ".gitleaks.toml", "this is [not toml\n");
  const result = scanSecrets(repository, temporaryFolder());
  assert.deepEqual([result.state, result.detail], ["failed", "it ended with code 1"]);
  assert.match(result.log ?? "", /gitleaks\.log$/);
  assert.match(readFileSync(result.log ?? "", "utf8"), /config/i);
});

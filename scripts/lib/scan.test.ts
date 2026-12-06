import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  GITLEAKS,
  installHint,
  readAudit,
  readGitleaks,
  scanDependencies,
  scanLine,
  scanSecrets,
  toolVersion,
} from "./scan.ts";
import { commitFile, isolateGit, mustGit, temporaryFolder, temporaryRepository } from "./testing.ts";

isolateGit();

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

test("an audit with no vulnerability is clean, in npm's form and in pnpm's", () => {
  const npm = { metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0, total: 0 } } };
  const pnpm = {
    advisories: {},
    metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: 0, critical: 0 } },
  };
  assert.equal(readAudit(JSON.stringify(npm)).state, "clean");
  assert.equal(readAudit(JSON.stringify(pnpm)).state, "clean");
});

test("an audit's findings are counted by gravity, the gravest first", () => {
  const printed = JSON.stringify({ metadata: { vulnerabilities: { low: 1, moderate: 2, high: 0, critical: 1 } } });
  assert.deepEqual(readAudit(printed), { state: "findings", detail: "4 findings (1 critical, 2 moderate, 1 low)" });
});

test("an audit that printed an error, or no JSON, failed: nothing is known", () => {
  const error = JSON.stringify({ error: { code: "ENOLOCK", summary: "This command requires an existing lockfile." } });
  assert.deepEqual(readAudit(error), {
    state: "failed",
    detail: "ENOLOCK: This command requires an existing lockfile.",
  });
  assert.equal(readAudit("npm error network").state, "failed");
  assert.equal(readAudit("{}").state, "failed");
});

test("a scan's line names its log where there is something to read, and never where it is clean", () => {
  const base = { what: "dependencies", scanner: "npm audit (package-lock.json)", log: "C:/x/npm-audit-1.log" };
  assert.equal(
    scanLine({ ...base, state: "findings", detail: "1 finding (1 high)" }),
    "dependencies, npm audit (package-lock.json): 1 finding (1 high): `C:/x/npm-audit-1.log`",
  );
  assert.equal(
    scanLine({ ...base, state: "clean", detail: "no dependency with a known vulnerability" }),
    "dependencies, npm audit (package-lock.json): no dependency with a known vulnerability",
  );
  assert.match(
    scanLine({ ...base, state: "failed", detail: "ENOLOCK" }),
    /did not run to its end, so nothing is known/,
  );
});

test("a tool's install line is the platform's, or the tool's page", () => {
  assert.equal(installHint(GITLEAKS, "win32"), "`winget install --id Gitleaks.Gitleaks --exact`");
  assert.equal(installHint(GITLEAKS, "linux"), "see https://github.com/gitleaks/gitleaks/releases");
});

test("a secret scanner that is not installed is said, with what its absence leaves unread", () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "a\n");
  const result = scanSecrets(repository, temporaryFolder(), "honsha-no-such-scanner");
  assert.equal(result.state, "missing");
  assert.equal(result.log, null);
  assert.match(scanLine(result), /^secrets: gitleaks is not installed, so no scan reads the repository's history/);
});

test("a repository with no lockfile has no scan of its dependencies, and says so", () => {
  const repository = temporaryRepository();
  commitFile(repository, "a.txt", "a\n");
  const results = scanDependencies(repository, temporaryFolder());
  assert.equal(results.length, 1);
  assert.equal(results[0]?.state, "nothing");
  assert.match(scanLine(results[0]!), /^dependencies: no lockfile that a scanner here reads is tracked/);
});

// The tests below run gitleaks itself, on the machines that have it.
const withGitleaks = { skip: toolVersion(GITLEAKS) === null ? "gitleaks is not installed" : false };

/** A token in the form that gitleaks knows, made anew at each run: this file holds nothing that a scan would find. */
function madeUpToken(): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const body = [...randomBytes(36)].map((byte) => letters[byte % letters.length]).join("");
  return ["ghp", body].join("_");
}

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

test("gitleaks that cannot read its configuration failed, and what it printed is kept", withGitleaks, () => {
  const repository = temporaryRepository();
  commitFile(repository, ".gitleaks.toml", "this is [not toml\n");
  const result = scanSecrets(repository, temporaryFolder());
  assert.deepEqual([result.state, result.detail], ["failed", "it ended with code 1"]);
  assert.match(result.log ?? "", /gitleaks\.log$/);
  assert.match(readFileSync(result.log ?? "", "utf8"), /config/i);
});

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { scanProblems } from "./scans.ts";
import { PLUGIN_ROOT } from "../base/paths.ts";
import { spawnSync } from "../base/programs.ts";
import type { ScanResult } from "../modules/security/scan.ts";
import { temporaryFolder } from "../base/testing.ts";

const CLEAN: ScanResult = {
  what: "secrets",
  scanner: "gitleaks",
  state: "clean",
  detail: "no secret in the history",
  log: "/tmp/gitleaks.json",
};
const NOTHING: ScanResult = {
  what: "dependencies",
  scanner: "osv-scanner",
  state: "nothing",
  detail: "the repository holds no file of dependencies that osv-scanner reads",
  log: null,
};
const FOUND: ScanResult = {
  what: "dependencies",
  scanner: "osv-scanner",
  state: "findings",
  detail: "1 finding (1 high)",
  log: "/tmp/osv-scanner.json",
};

/** A report of OSV-Scanner that names one hole of one package of npm, which no version corrects. */
const REPORT = JSON.stringify({
  results: [
    {
      packages: [
        {
          package: { name: "ip", version: "2.0.1", ecosystem: "npm" },
          groups: [{ ids: ["GHSA-1"], aliases: ["CVE-1", "GHSA-1"], max_severity: "7.2" }],
          vulnerabilities: [{ id: "GHSA-1", affected: [] }],
        },
      ],
    },
  ],
});

/** The reader of a scan's report, which gives this text for the one file that the scans name. */
const reads =
  (text: string) =>
  (file: string): string => {
    assert.equal(file, FOUND.log);
    return text;
  };

test("scans that found nothing, or nothing to read, leave no problem", () => {
  assert.deepEqual(scanProblems([CLEAN, NOTHING], [], reads("")), []);
  assert.deepEqual(
    scanProblems([CLEAN, { ...NOTHING, state: "clean", detail: "no known vulnerability" }], [], reads("")),
    [],
  );
});

test("a secret, a scanner that is missing and one that did not run to its end are each a problem", () => {
  const leak: ScanResult = { ...CLEAN, state: "findings", detail: "1 secret" };
  assert.deepEqual(scanProblems([leak, NOTHING], [], reads("")), ["secrets, gitleaks: 1 secret: `/tmp/gitleaks.json`"]);
  const missing: ScanResult = { ...CLEAN, state: "missing", detail: "gitleaks is not installed", log: null };
  assert.deepEqual(scanProblems([missing, NOTHING], [], reads("")), ["secrets: gitleaks is not installed"]);
  const partial: ScanResult = { ...CLEAN, state: "partial", detail: "no secret, but git is old", log: null };
  assert.deepEqual(scanProblems([partial, NOTHING], [], reads("")), ["secrets, gitleaks: no secret, but git is old"]);
  const failed: ScanResult = { ...NOTHING, state: "failed", detail: "it ended with code 127", log: "/tmp/osv.log" };
  assert.deepEqual(scanProblems([CLEAN, failed], [], reads("")), [
    "dependencies, osv-scanner: it did not run to its end, so nothing is known (it ended with code 127): `/tmp/osv.log`",
  ]);
});

test("a dependency with a known vulnerability is a problem until the profile takes it, by its package and a name of the hole", () => {
  assert.deepEqual(scanProblems([CLEAN, FOUND], [], reads(REPORT)), [
    "dependencies, osv-scanner: ip 2.0.1, GHSA-1 (high): no version corrects it, and the profile's `acceptedVulnerabilities` does not take it",
  ]);
  const taken = { id: "CVE-1", package: "ip", accepted: "no version corrects it, and nothing reaches it" };
  assert.deepEqual(scanProblems([CLEAN, FOUND], [taken], reads(REPORT)), []);
  assert.equal(scanProblems([CLEAN, FOUND], [{ ...taken, package: "other" }], reads(REPORT)).length, 1);
});

test("findings whose report cannot be read are a problem, and none of the report's text is repeated", () => {
  assert.throws(() => scanProblems([CLEAN, FOUND], [], reads("secret-looking text")), /osv-scanner\.json/);
  const unnamed = scanProblems([CLEAN, FOUND], [], reads(JSON.stringify({ results: [] })));
  assert.deepEqual(unnamed, ["dependencies, osv-scanner: 1 finding (1 high): `/tmp/osv-scanner.json`"]);
});

test("as the pipeline runs it, the script says each scan and ends with an error's status where one cannot scan", () => {
  // A PATH that holds no program: neither scanner starts, so nothing reaches the network, and both are missing. What
  // the script would leave goes in a temporary folder of the test's own.
  const nowhere = temporaryFolder();
  const kept = temporaryFolder();
  const env: NodeJS.ProcessEnv = { ...process.env, TEMP: kept, TMP: kept, TMPDIR: kept };
  for (const key of Object.keys(env)) if (key.toLowerCase() === "path") env[key] = nowhere;
  const ran = spawnSync(process.execPath, [join(PLUGIN_ROOT, "dev", "scans.ts")], { env, encoding: "utf8" });
  assert.equal(ran.status, 1, ran.stderr);
  assert.match(ran.stdout, /^secrets: gitleaks is not installed/m);
  assert.match(ran.stdout, /^dependencies: osv-scanner is not installed/m);
  assert.match(ran.stderr, /^failed {3}secrets: gitleaks is not installed/m);
  assert.match(ran.stderr, /^failed {3}dependencies: osv-scanner is not installed/m);
});

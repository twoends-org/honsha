import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { stateFolder } from "../lib/project.ts";
import { commitFile, fillWork, isolateGit, joinedProject, madeUpToken, mustGit, withGitleaks } from "../lib/testing.ts";
import { parseWork } from "../lib/work.ts";
import { review } from "./review.ts";
import { secretsVerified, workAudits, workSecrets } from "./scans.ts";
import { workCheck, workClose, workNew } from "./work.ts";

isolateGit();

const TODAY = "2026-12-06";

function capture(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

/** A project with an open work that is complete, in this lane. */
function withWork(lane = "quick"): { repository: string; name: string } {
  const repository = joinedProject();
  workNew(repository, { slug: "add-settings", lane, today: TODAY }, () => {});
  fillWork(repository, "0001-add-settings");
  return { repository, name: "0001-add-settings" };
}

function commitSecret(repository: string): string {
  const token = madeUpToken();
  commitFile(repository, "settings.js", `export const token = "${token}";\n`);
  return token;
}

test("a work that changes no file of dependencies has no scan of them, and one that changes one has", () => {
  const { repository, name } = withWork();
  assert.deepEqual(workAudits(repository, name, ["settings.js", "docs/notes.md", "src/pom.xml.md"]), []);
  // Whether the scanner is installed or not, a changed manifest has the dependencies scanned, and the result says how.
  const [scan] = workAudits(repository, name, ["settings.js", "service/pom.xml"]);
  assert.equal(scan?.what, "dependencies");
  assert.equal(scan?.scanner, "osv-scanner");
});

test("the scan of a work's commits says that it passed, or that the scanner is missing, and blocks in neither case", () => {
  const { repository, name } = withWork();
  const secrets = workSecrets(repository, "main", name);
  assert.equal(secrets.problem, null);
  assert.match(
    secrets.line,
    /^(passed {3}gitleaks: no secret in the work's commits|skipped {2}gitleaks is not installed, )/,
  );
  assert.match(
    secretsVerified(secrets),
    /^- gitleaks: (no secret in the work's commits|not installed, so nothing read the work's commits for secrets)$/,
  );
});

test("closing writes how the scan for secrets ended among what was verified", () => {
  const { repository, name } = withWork();
  const shown = capture((log) => workClose(repository, TODAY, log));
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
    assert.throws(() => workCheck(repository, (line) => lines.push(line)), /cannot be closed yet: 1 thing missing/);
    const shown = lines.join("\n");
    assert.match(shown, /^missing {2}gitleaks found a secret in the work's commits \(1 finding, by the rule /);
    assert.match(shown, /stop and tell the person/);
    assert.ok(!shown.includes(token));
    assert.throws(() => workClose(repository, TODAY, () => {}), /cannot be closed yet/);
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
  workNew(repository, { slug: "add-notes", lane: "quick", today: TODAY }, () => {});
  fillWork(repository, "0001-add-notes");
  assert.match(
    capture((log) => workCheck(repository, log)),
    /^passed {3}gitleaks: no secret in the work's commits$/m,
  );
});

test("a review refuses to begin on a secret, before any round is built", withGitleaks, () => {
  const { repository, name } = withWork("standard");
  commitSecret(repository);
  assert.throws(() => review(repository, () => {}), /gitleaks found a secret in the work's commits/);
  assert.throws(() => readFileSync(join(stateFolder(repository), "review", name, "round-1", "pack.md")), /ENOENT/);
});

test("a review's pack says how the scan for secrets ended", () => {
  const { repository, name } = withWork("standard");
  commitFile(repository, "notes.txt", "notes\n");
  review(repository, () => {});
  const pack = readFileSync(join(stateFolder(repository), "review", name, "round-1", "pack.md"), "utf8");
  assert.match(pack, /^- The scans of the work, run when the pack was built:\n {2}- secrets/m);
});

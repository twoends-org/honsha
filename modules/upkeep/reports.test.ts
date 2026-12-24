import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "../../base/testing.ts";
import { defaultProfile } from "../../base/profile.ts";
import { standingsOf } from "./reports.ts";
import { QUALITY, SECURITY } from "./assess-testing.ts";

isolateGit();

const report = (date: string): string => `# Assessment\n\n- Assessed: ${date}\n- Commit: abcdef1\n`;

/** The day of each last report, or null where the project holds none. */
function days(root: string, defaultBranch = "main"): { security: string | null; quality: string | null } {
  const standings = standingsOf({ root, profile: { ...defaultProfile(), defaultBranch } });
  const day = (kind: string): string | null =>
    standings.find(({ assessor }) => assessor.kind === kind)?.last?.date ?? null;
  return { security: day("security"), quality: day("quality") };
}

function writeIn(folder: string, name: string, content: string): void {
  mkdirSync(join(folder, name, ".."), { recursive: true });
  writeFileSync(join(folder, name), content);
}

test("a branch cut before an assessment was merged counts the report of the default branch", () => {
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "# A project\n");
  mustGit(repository, "branch", "--move", "trunk");
  mustGit(repository, "switch", "--create", "work/0001-early");
  mustGit(repository, "switch", "trunk");
  commitFile(repository, SECURITY, report("2026-12-01"));
  mustGit(repository, "switch", "work/0001-early");

  assert.deepEqual(days(repository, "trunk"), { security: "2026-12-01", quality: null });
  // Another branch than the profile's is not asked.
  assert.deepEqual(days(repository, "main"), { security: null, quality: null });
});

test("a report that only the folder holds counts: the default branch of this machine may be behind its host's", () => {
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "# A project\n");
  mustGit(repository, "switch", "--create", "work/0002-assessment");
  commitFile(repository, QUALITY, report("2026-12-03"));

  assert.deepEqual(days(repository), { security: null, quality: "2026-12-03" });
  mustGit(repository, "switch", "main");
  assert.deepEqual(days(repository), { security: null, quality: null });
});

test("of two reports, the folder's and the default branch's, the one of the later day counts", () => {
  const repository = temporaryRepository();
  commitFile(repository, SECURITY, report("2026-10-01"));
  commitFile(repository, QUALITY, report("2026-10-01"));
  mustGit(repository, "switch", "--create", "work/0003-old");
  mustGit(repository, "switch", "main");
  commitFile(repository, SECURITY, report("2026-12-01"));
  mustGit(repository, "switch", "work/0003-old");
  commitFile(repository, QUALITY, report("2026-11-15"));

  assert.deepEqual(days(repository), { security: "2026-12-01", quality: "2026-11-15" });
});

test("a file that is no report yields to a report", () => {
  const repository = temporaryRepository();
  commitFile(repository, SECURITY, report("2026-12-01"));
  commitFile(repository, QUALITY, "# Notes\n");
  mustGit(repository, "switch", "--create", "work/0004-notes");
  commitFile(repository, SECURITY, "# Notes\n");
  commitFile(repository, QUALITY, report("2026-12-02"));

  assert.deepEqual(days(repository), { security: "2026-12-01", quality: "2026-12-02" });
});

test("a report whose day is no day of the calendar yields to a report, wherever it is", () => {
  const repository = temporaryRepository();
  commitFile(repository, SECURITY, report("2026-13-45"));
  commitFile(repository, QUALITY, report("2026-12-01"));
  mustGit(repository, "switch", "--create", "work/0007-dates");
  commitFile(repository, SECURITY, report("2026-12-01"));
  commitFile(repository, QUALITY, report("2026-13-45"));

  assert.deepEqual(days(repository), { security: "2026-12-01", quality: "2026-12-01" });
});

test("a tag named as the default branch is not taken for it", () => {
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "# A project\n");
  mustGit(repository, "tag", "main");
  mustGit(repository, "switch", "--create", "work/0005-early");
  mustGit(repository, "switch", "main");
  commitFile(repository, SECURITY, report("2026-12-01"));
  mustGit(repository, "switch", "work/0005-early");

  assert.equal(days(repository).security, "2026-12-01");
});

test("a project in a folder of its repository is read from that folder", () => {
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "# A repository of many\n");
  mustGit(repository, "switch", "--create", "work/0006-early");
  mustGit(repository, "switch", "main");
  commitFile(repository, `packages/one/${SECURITY}`, report("2026-12-01"));
  mustGit(repository, "switch", "work/0006-early");
  mkdirSync(join(repository, "packages", "one"), { recursive: true });

  assert.equal(days(join(repository, "packages", "one")).security, "2026-12-01");
});

test("where there is no default branch, in a repository with no commit or a folder that is none, the files are read", () => {
  for (const folder of [temporaryRepository(), temporaryFolder()]) {
    assert.deepEqual(days(folder), { security: null, quality: null });
    writeIn(folder, SECURITY, report("2026-12-01"));
    assert.deepEqual(days(folder), { security: "2026-12-01", quality: null });
  }
});

/** A project that holds no report, and a report of another place. */
function projectAndReportOutside(): { repository: string; outside: string } {
  const repository = temporaryRepository();
  commitFile(repository, "README.md", "# A project\n");
  const outside = temporaryFolder();
  writeFileSync(join(outside, "assessment.md"), report("2026-12-05"));
  return { repository, outside };
}

test("a report in a folder that a symbolic link leads to is none: no link is followed out of the project", () => {
  const { repository, outside } = projectAndReportOutside();
  mkdirSync(join(repository, "docs"));
  // A junction, which Windows lets anyone make; elsewhere a link to a folder.
  symlinkSync(outside, join(repository, "docs", "security"), "junction");
  assert.deepEqual(days(repository), { security: null, quality: null });
});

test("a report that is a symbolic link to a file is none", (t) => {
  const { repository, outside } = projectAndReportOutside();
  mkdirSync(join(repository, "docs", "quality"), { recursive: true });
  try {
    symlinkSync(join(outside, "assessment.md"), join(repository, QUALITY), "file");
  } catch {
    t.skip("this machine lets no link to a file be made");
    return;
  }
  assert.deepEqual(days(repository), { security: null, quality: null });
});

const kinds = (modulesOff: string[]): string[] =>
  standingsOf({ root: temporaryRepository(), profile: { ...defaultProfile(), modulesOff } }).map(
    ({ assessor }) => assessor.kind,
  );

test("an assessment of a module that is off is none of the project's, and the one that is confidential comes first", () => {
  assert.deepEqual(kinds([]), ["security", "quality"]);
  assert.deepEqual(kinds(["security"]), ["quality"]);
});

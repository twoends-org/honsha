import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";

import { stateFolder } from "../../base/project.ts";
import { commitFile, isolateGit, joinedProject, temporaryFolder } from "../../base/testing.ts";
import { slashes } from "../../base/text.ts";
import { workCheck, workClose } from "../flow/close.ts";
import { workNew } from "../flow/open.ts";
import { closeOnYes } from "../flow/testing.ts";
import {
  assessed,
  begun,
  capture,
  folderOf,
  NOW,
  quality,
  record,
  security,
  TODAY,
  WORK,
  QUALITY,
  SECURITY,
} from "./assess-testing.ts";
import { assess, assessRecord } from "./assess.ts";
import { test } from "node:test";

isolateGit();

test("in a worktree a report is written with neither the main folder nor the person's home", () => {
  const main = joinedProject({ verify: ['node -e "process.exit(0)"'] });
  const tree = join(temporaryFolder(), "tree");
  mustGit(main, "worktree", "add", "--quiet", "--detach", tree);
  assess(tree, ["quality"], NOW, () => {});
  const paths = [join(tree, "a.js"), join(stateFolder(tree), "pack.md"), join(homedir(), "notes.md")];
  const answer = quality(mustGit(tree, "rev-parse", "HEAD")).replace("Sound.", `Read: ${paths.join(", ")}.`);
  record(tree, "quality", answer, () => {});
  assert.match(
    readFileSync(join(tree, "docs", "quality", "assessment.md"), "utf8"),
    /^Read: a\.js, \.git[\\/]worktrees[\\/]\S+[\\/]pack\.md, notes\.md\.$/m,
  );
});

test("on GitHub, a repository that anyone can read and whose profile does not say so stops the security assessment", () => {
  const open = joinedProject({ provider: "github" });
  assert.throws(
    () =>
      assess(
        open,
        [],
        NOW,
        () => {},
        () => "anyone",
      ),
    /^Error: anyone can read the repository on its host, and the profile does not say so: .* Nothing was assessed: stop and tell the person$/,
  );
  // Nothing was opened: the branch is still the default one.
  assert.equal(mustGit(open, "branch", "--show-current"), "main");

  // Where not everyone can read it the assessment goes on, and an answer that cannot be had is said and stops nothing.
  assert.doesNotMatch(begun({ provider: "github" }, ["security"], "some").shown, /whether anyone can read/);
  const unknown = begun({ provider: "github" }, [], { unknown: "HTTP 500" });
  assert.match(
    unknown.shown,
    /^warning {2}whether anyone can read the repository on its host is not known: it could not be read \(HTTP 500\)\. What is not known is taken as if anyone could: /m,
  );
  assert.match(unknown.shown, /honsha:security-assessor/);
  // The host is asked only for security, on GitHub, where the profile does not say `public` already.
  assert.equal(begun({ provider: "github" }, ["quality"], "anyone").asked, 0);
  assert.equal(begun({ provider: "github", public: true }, ["security"], "anyone").asked, 0);
  assert.equal(begun({ provider: "other", public: false }, ["security"], "anyone").asked, 0);
  // Another host cannot be asked: where the profile does not say it either, what is found is held.
  const unsaid = begun({ provider: "other" }, ["security"], "anyone");
  assert.equal(unsaid.asked, 0);
  assert.match(unsaid.shown, /^warning {2}the profile does not say whether anyone can read this repository/m);
  assert.equal(begun({}, ["security"], "anyone").asked, 0);
});

test("it refuses to begin on changes that are not committed, and on another work's branch", () => {
  const dirty = joinedProject();
  writeFileSync(join(dirty, "new.txt"), "x\n");
  assert.throws(() => assess(dirty, [], NOW, () => {}), /there are changes that are not committed/);
  assert.equal(mustGit(dirty, "branch", "--show-current"), "main");

  const busy = joinedProject();
  workNew(busy, { slug: "add-login", lane: "quick", now: NOW }, () => {});
  assert.throws(() => assess(busy, [], NOW, () => {}), /the work 0001-add-login is open here/);

  // A work whose name ends as the assessment's does is another work all the same.
  const near = joinedProject();
  workNew(near, { slug: "risk-assessment", lane: "quick", now: NOW }, () => {});
  assert.throws(() => assess(near, [], NOW, () => {}), /the work 0001-risk-assessment is open here/);
  assert.throws(() => assessRecord(near, TODAY, () => {}), /the work 0001-risk-assessment is open here/);
});

test("each answer becomes its report, and the last one writes the work's outcome and commits", () => {
  const { repository, head } = assessed();
  const first = capture((log) => record(repository, "security", security(head.slice(0, 7)), log));
  assert.equal(
    first,
    "recorded security: 1 medium\nThe assessment waits for quality. Where the agent is not running, start it with the line that `honsha assess` prints; once it has ended, run `honsha assess record` again.",
  );
  assert.match(mustGit(repository, "status", "--porcelain", "--untracked-files=all"), /docs\/security\/assessment\.md/);
  // With one answer still to come, running the first command again names the agent that is left.
  const again = capture((log) => assess(repository, [], NOW, log));
  assert.match(again, /Start this agent, with this prompt and nothing more:\n {2}honsha:quality-assessor /);
  assert.doesNotMatch(again, /security-assessor/);

  const shown = capture((log) => record(repository, "quality", quality(head), log));
  assert.match(
    shown,
    /^recorded quality: no finding\ncommitted docs\/security\/assessment\.md, docs\/quality\/assessment\.md\n\nNext: run `honsha work check`, .+\nTell the person what was found, from the gravest/,
  );
  // The commands leave nothing for the session to write: the work's outcome is filled in and all is committed.
  assert.equal(mustGit(repository, "status", "--porcelain"), "");
  assert.match(mustGit(repository, "log", "-1", "--format=%s"), /^docs\(assessment\): assess [0-9a-f]{7}$/);
  const work = readFileSync(join(repository, "docs", "work", `${WORK}.md`), "utf8");
  assert.match(
    work,
    /### What changed\n\n- `docs\/security\/assessment\.md`: the security assessment of commit [0-9a-f]{7}, with 1 medium\.\n- `docs\/quality\/assessment\.md`: the quality assessment of commit [0-9a-f]{7}, with no finding\./,
  );
  assert.match(work, /### Left over\n\nWhat was found waits for the person: each correction is a work of its own\./);
  const report = readFileSync(join(repository, SECURITY), "utf8");
  assert.match(
    report,
    new RegExp(
      `^# Security assessment\\n\\n- Assessed: 2026-12-06\\n- Commit: ${head}\\n- Change: ${WORK}\\n- Findings: 1 medium\\n\\n## Scans\\n\\n- secrets`,
    ),
  );
  assert.match(report, /^1\. \[medium\] auth\.js:1/m);
  assert.doesNotMatch(report, /\.git/);
  assert.match(
    readFileSync(join(repository, QUALITY), "utf8"),
    /^# Quality assessment\n[\s\S]*- Findings: none\n\n## Summary/,
  );
  assert.match(
    capture((log) => assess(repository, [], NOW, log)),
    /Every answer of this assessment is recorded: run `honsha work check`, and do what its last lines say\./,
  );
});

test("an answer for another commit, or with no assessment begun, is refused and writes nothing", () => {
  const { repository } = assessed();
  assert.throws(() => record(repository, "security", security("0000000"), () => {}), /and the pack names/);
  assert.ok(!existsSync(join(repository, SECURITY)));

  const other = joinedProject();
  workNew(other, { slug: "add-login", lane: "quick", now: NOW }, () => {});
  assert.throws(() => record(other, "security", security("0000000"), () => {}), /the work 0001-add-login is open here/);
});

test("a report whose folder is a link of the repository is not written, and nothing is where the link leads", () => {
  const { repository, head } = assessed();
  // The folder of a report, linked out of the project: a junction, or elsewhere a link to a folder.
  const outside = temporaryFolder();
  mkdirSync(join(repository, "docs"), { recursive: true });
  symlinkSync(outside, join(repository, "docs", "security"), "junction");
  assert.throws(
    () => record(repository, "security", security(head), () => {}),
    /^Error: docs\/security\/assessment\.md is a symbolic link, or lies behind one, and a report of an assessment is written through none, since a link that a repository holds may lead out of it: stop and tell the person$/,
  );
  assert.deepEqual(readdirSync(outside), []);
  assert.ok(!existsSync(join(folderOf(repository), "security-report.md")));
});

test("the assessment's work closes as any work of the quick lane, with the reports as its one change", () => {
  const { repository, head } = assessed();
  record(repository, "security", security(head), () => {});
  const said = capture((log) => record(repository, "quality", quality(head), log));
  // It ends by the check, which says whether the push waits for the person, as of any work.
  assert.match(said, /^Next: run `honsha work check`, and do what its last lines say\.$/m);
  assert.throws(() => workClose(repository, NOW, () => {}), /no `honsha work check` passed on this commit/);
  const reports = mustGit(repository, "rev-parse", "--short", "HEAD");
  workCheck(repository, () => {});
  workClose(repository, NOW, () => {});
  assert.equal(mustGit(repository, "status", "--porcelain"), "");
  assert.match(mustGit(repository, "show", "--stat", "--format=%s", "HEAD"), /^docs\(work\): close 0001-assessment/);
  const closed = readFileSync(join(repository, "docs", "work", `${WORK}.md`), "utf8");
  assert.match(closed, /^- `node -e "process\.exit\(0\)"`: passed$/m);
  assert.match(
    closed,
    new RegExp(`^Verified on commit ${reports} by \`honsha work check\`, and closed on ${TODAY} `, "m"),
  );
  assert.equal(
    mustGit(repository, "diff", "--name-only", "main", "HEAD"),
    `docs/quality/assessment.md\ndocs/security/assessment.md\ndocs/work/${WORK}.md`,
  );
});

test("the commit of an assessment holds its own files alone, whatever else is staged", () => {
  const { repository, head } = assessed(["quality"]);
  writeFileSync(join(repository, "staged.txt"), "nobody read this\n");
  mustGit(repository, "add", "staged.txt");
  record(repository, "quality", quality(head), () => {});
  assert.equal(
    mustGit(repository, "show", "--name-only", "--format=", "HEAD"),
    `docs/quality/assessment.md\ndocs/work/${WORK}.md`,
  );
  assert.match(mustGit(repository, "status", "--porcelain"), /^A {2}staged\.txt$/);
});

test("a public repository commits the count of the security findings and none of them, and its quality report whole", () => {
  const { repository, head } = assessed([], { public: true });
  record(
    repository,
    "quality",
    quality(head).replace(
      "## Findings\n\nnone",
      "## Findings\n\n1. [low] auth.js:1 — a name that says nothing (Code 1).",
    ),
    () => {},
  );
  const shown = capture((log) => record(repository, "security", security(head), log));
  assert.match(
    shown,
    /^Anyone can read this repository \(`public` in `honsha\.json`\), so what is committed of its security counts the findings and holds none\. Read them in /m,
  );
  assert.match(shown, /write of them in no committed file/);
  assert.doesNotMatch(readFileSync(join(repository, "docs", "work", `${WORK}.md`), "utf8"), /auth\.js/);
  const committed = readFileSync(join(repository, SECURITY), "utf8");
  assert.match(committed, /^- Findings: 1 medium$/m);
  assert.match(committed, /^## Findings not committed$/m);
  assert.doesNotMatch(committed, /auth\.js|## Summary/);
  assert.match(readFileSync(join(repository, QUALITY), "utf8"), /^1\. \[low\] auth\.js:1/m);
  assert.doesNotMatch(shown, /The quality assessor saw something/);
  const kept = join(folderOf(repository), "security-report.md");
  assert.match(readFileSync(kept, "utf8"), /^1\. \[medium\] auth\.js:1/m);

  closeOnYes(repository, NOW, () => {});
  mustGit(repository, "switch", "main");
  mustGit(repository, "merge", "--no-edit", `work/${WORK}`);
  assess(repository, ["security"], new Date(2027, 0, 10, 9, 0), () => {});
  const pack = readFileSync(join(folderOf(repository, "0002-assessment"), "security-pack.md"), "utf8");
  assert.match(
    pack,
    /^- The last assessment: `.+\/assessment\/0001-assessment\/security-report\.md`, made on 2026-12-06/m,
  );
});

/** A report from its first section on, without the lines that are of its own assessment. */
const sectionsOf = (report: string): string => report.slice(report.indexOf("## Summary"));

test("what the quality assessor sees of the security is in no commit, whoever reads the repository, and the person is told", () => {
  for (const profile of [{ public: true }, { public: false }]) {
    const { repository, head } = assessed(["quality"], profile);
    const seen = "1. auth.js:1 — anyone reads another's record.\n\n```\n## Not read\n```\n\nIt has two lines.";
    const shown = capture((log) => record(repository, "quality", quality(head, seen), log));
    const kept = join(folderOf(repository), "quality-report.md");
    assert.ok(
      shown.includes(
        `The quality assessor saw something of the security, and no commit holds it. Read it under "Security" in ${slashes(kept)}\n` +
          "and tell it to the person in the session alone: write of it in no committed file.",
      ),
      shown,
    );
    assert.match(readFileSync(kept, "utf8"), /^1\. auth\.js:1 [\s\S]+^It has two lines\.$/m);
    assert.doesNotMatch(mustGit(repository, "show", "HEAD"), /auth\.js|two lines/);
    const committed = readFileSync(join(repository, QUALITY), "utf8");
    assert.match(
      committed,
      /^## Security\n\nNo commit says what was seen here: .+`assessment\/0001-assessment\/quality-report\.md`\.\n\n## Not read\n\nnone\n$/m,
    );
    // The same words where nothing was seen: that there is something would be a hint of its own.
    const other = assessed(["quality"], profile);
    const quiet = capture((log) => record(other.repository, "quality", quality(other.head), log));
    assert.doesNotMatch(quiet, /saw something/);
    assert.equal(sectionsOf(readFileSync(join(other.repository, QUALITY), "utf8")), sectionsOf(committed));
  }
});

test("where GitHub cannot be asked who reads the repository, the security report is committed as in a public one", () => {
  const repository = joinedProject({ verify: ['node -e "process.exit(0)"'], provider: "github" });
  commitFile(repository, "auth.js", "export const ok = true;\n");
  const head = mustGit(repository, "rev-parse", "HEAD");
  const begins = capture((log) => assess(repository, ["security"], NOW, log, () => ({ unknown: "HTTP 500" })));
  assert.match(
    begins,
    /^warning {2}whether anyone can read the repository on its host is not known: it could not be read \(HTTP 500\)\. What is not known is taken as if anyone could: the security report is committed with the count of its findings alone, and kept whole on this machine$/m,
  );
  // The answer is kept with the assessment, and one that comes later changes nothing of it.
  const kept = (): unknown => JSON.parse(readFileSync(join(folderOf(repository), "meta.json"), "utf8")).readers;
  assert.equal(kept(), "unknown");
  assess(
    repository,
    ["security"],
    NOW,
    () => {},
    () => "some",
  );
  assert.equal(kept(), "unknown");

  const shown = capture((log) => record(repository, "security", security(head), log));
  assert.match(
    shown,
    /^The repository's host could not be asked who can read it, and what is not known is taken as if anyone could, so what is committed of its security counts the findings and holds none\. Read them in /m,
  );
  const committed = readFileSync(join(repository, SECURITY), "utf8");
  assert.match(committed, /^- Findings: 1 medium$/m);
  assert.match(
    committed,
    /^## Findings not committed\n\nThe repository's host could not be asked who can read it, and what is not known is taken as if anyone could, so what was found is not written here\. The whole\nreport is on the machine that made the assessment/m,
  );
  assert.doesNotMatch(committed, /auth\.js|## Summary/);
  assert.match(readFileSync(join(folderOf(repository), "security-report.md"), "utf8"), /^1\. \[medium\] auth\.js:1/m);
});

test("where GitHub says that not everyone reads the repository, the security report is committed whole", () => {
  const repository = joinedProject({ verify: ['node -e "process.exit(0)"'], provider: "github" });
  commitFile(repository, "auth.js", "export const ok = true;\n");
  const head = mustGit(repository, "rev-parse", "HEAD");
  assess(
    repository,
    ["security"],
    NOW,
    () => {},
    () => "some",
  );
  const shown = capture((log) => record(repository, "security", security(head), log));
  assert.doesNotMatch(shown, /counts the findings and holds none/);
  assert.match(readFileSync(join(repository, SECURITY), "utf8"), /^1\. \[medium\] auth\.js:1/m);
});

test("an assessment made in a worktree keeps its whole report for the next one, after the worktree is gone", () => {
  const repository = joinedProject({ verify: ['node -e "process.exit(0)"'], public: true });
  commitFile(repository, "auth.js", "export const ok = true;\n");
  const head = mustGit(repository, "rev-parse", "HEAD");
  const tree = join(temporaryFolder(), "tree");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "session", tree);
  assess(tree, ["security"], NOW, () => {});
  record(tree, "security", security(head), () => {});
  closeOnYes(tree, NOW, () => {});
  mustGit(repository, "merge", "--no-edit", `work/${WORK}`);
  mustGit(repository, "worktree", "remove", "--force", tree);

  assess(repository, ["security"], new Date(2027, 0, 10, 9, 0), () => {});
  const pack = readFileSync(join(folderOf(repository, "0002-assessment"), "security-pack.md"), "utf8");
  const kept =
    /^- The last assessment: `(.+\/assessment\/0001-assessment\/security-report\.md)`, made on 2026-12-06/m.exec(
      pack,
    )?.[1];
  assert.ok(kept !== undefined, `the next assessment was not given the whole report:\n${pack.slice(0, 600)}`);
  assert.match(readFileSync(kept, "utf8"), /^1\. \[medium\] auth\.js:1/m);
});

test("on a machine that did not make the last assessment, the next one reads the report that the default branch holds", () => {
  const { repository, head } = assessed(["security"]);
  record(repository, "security", security(head), () => {});
  closeOnYes(repository, NOW, () => {});
  mustGit(repository, "switch", "main");
  mustGit(repository, "merge", "--no-edit", `work/${WORK}`);
  rmSync(folderOf(repository), { recursive: true });
  assess(repository, [], new Date(2027, 0, 10, 9, 0), () => {});
  const folder = folderOf(repository, "0002-assessment");
  assert.match(
    readFileSync(join(folder, "security-pack.md"), "utf8"),
    new RegExp(`^- The last assessment: \`docs/security/assessment\\.md\`, made on 2026-12-06 on commit ${head}$`, "m"),
  );
  assert.match(
    readFileSync(join(folder, "quality-pack.md"), "utf8"),
    /^- The last assessment: none, this is the first$/m,
  );
});

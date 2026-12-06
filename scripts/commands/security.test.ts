import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { stateFolder } from "../lib/project.ts";
import { commitFile, isolateGit, joinedProject, mustGit } from "../lib/testing.ts";
import { securityAssess, securityRecord } from "./security.ts";
import { workCheck, workClose, workNew } from "./work.ts";

isolateGit();

const TODAY = "2026-12-06";
const WORK = "0001-security-assessment";
const REPORT = join("docs", "security", "assessment.md");

function capture(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

function answer(commit: string): string {
  return [
    `assessment ${commit}`,
    "",
    "## Summary",
    "",
    "A small project.",
    "",
    "## Findings",
    "",
    "1. [medium] auth.js:1 — a caller reads another's record. To close it: check the owner.",
    "",
    "## Weak points",
    "",
    "none",
    "",
    "## False alarms",
    "",
    "none",
    "",
    "## Not read",
    "",
    "none",
    "",
  ].join("\n");
}

/** A project with a file that its path marks as sensitive, and an assessment begun. */
function assessed(more: object = {}): { repository: string; head: string; shown: string } {
  const repository = joinedProject({ verify: ['node -e "process.exit(0)"'], ...more });
  commitFile(repository, "auth.js", "export const ok = true;\n");
  const head = mustGit(repository, "rev-parse", "HEAD");
  const shown = capture((log) => securityAssess(repository, TODAY, log));
  return { repository, head, shown };
}

test("an assessment opens a work of the quick lane, with all that is the same for every assessment written in", () => {
  const { repository, shown } = assessed();
  assert.equal(mustGit(repository, "branch", "--show-current"), `work/${WORK}`);
  const text = readFileSync(join(repository, "docs", "work", `${WORK}.md`), "utf8");
  assert.match(text, /^# 0001 Security assessment\n\n- Lane: quick$/m);
  assert.match(text, /^> Assess the security of the whole project, as `main` stands\./m);
  assert.match(text, /^The one change is the report, `docs\/security\/assessment\.md`\./m);
  assert.doesNotMatch(text, /## Scope|## Acceptance criteria|## Plan/);
  assert.match(
    shown,
    /^created {2}docs\/work\/0001-security-assessment\.md\nswitched to work\/0001-security-assessment\n/,
  );
});

test("it runs the scans, builds the pack in git's folder and names the agent to start with the pack's path alone", () => {
  const { repository, head, shown } = assessed();
  const folder = join(stateFolder(repository), "security", WORK);
  const pack = readFileSync(join(folder, "pack.md"), "utf8");
  assert.match(pack, new RegExp(`^- Commit: ${head}, the tip of \`main\``, "m"));
  assert.match(pack, /^- The last assessment: none, this is the first$/m);
  assert.match(pack, /^- secrets/m);
  assert.match(pack, /^- dependencies: no lockfile that a scanner here reads is tracked/m);
  assert.match(pack, /^- authentication, sessions or permissions: auth\.js$/m);
  assert.match(pack, /^## Card: Security$/m);
  assert.match(shown, /^dependencies: no lockfile/m);
  assert.match(
    shown,
    /Start this agent, with this prompt and nothing more:\n {2}honsha:security-assessor {3}Assessment pack: .+\/security\/0001-security-assessment\/pack\.md\n\nThen pipe its answer, whole and unchanged, to:\n {2}honsha security record$/,
  );
  assert.equal(mustGit(repository, "status", "--porcelain", "--untracked-files=all"), `?? docs/work/${WORK}.md`);
});

test("run again on its branch, it names the same pack and builds nothing anew", () => {
  const { repository } = assessed();
  const meta = join(stateFolder(repository), "security", WORK, "meta.json");
  const before = statSync(meta).mtimeMs;
  const again = capture((log) => securityAssess(repository, TODAY, log));
  assert.equal(statSync(meta).mtimeMs, before);
  assert.match(again, /^\nStart this agent, with this prompt and nothing more:/);
});

test("it refuses to begin on changes that are not committed, and on another work's branch", () => {
  const dirty = joinedProject();
  writeFileSync(join(dirty, "new.txt"), "x\n");
  assert.throws(() => securityAssess(dirty, TODAY, () => {}), /there are changes that are not committed/);
  assert.equal(mustGit(dirty, "branch", "--show-current"), "main");

  const busy = joinedProject();
  workNew(busy, { slug: "add-login", lane: "quick", today: TODAY }, () => {});
  assert.throws(() => securityAssess(busy, TODAY, () => {}), /the work 0001-add-login is open here/);
});

test("the assessor's answer becomes the project's report, and what comes next is said", () => {
  const { repository, head } = assessed();
  const shown = capture((log) => securityRecord(repository, answer(head.slice(0, 7)), TODAY, log));
  assert.match(
    shown,
    /^committed docs\/security\/assessment\.md: 1 medium\n\nNext: tell the person the findings from the gravest/,
  );
  // The command leaves nothing for the session to write: the work's outcome is filled in and all is committed.
  assert.equal(mustGit(repository, "status", "--porcelain"), "");
  assert.match(mustGit(repository, "log", "-1", "--format=%s"), /^docs\(security\): assess [0-9a-f]{7}$/);
  const work = readFileSync(join(repository, "docs", "work", `${WORK}.md`), "utf8");
  assert.match(
    work,
    /### What changed\n\n`docs\/security\/assessment\.md` holds the assessment of commit [0-9a-f]{7}: 1 medium\./,
  );
  assert.match(work, /### Left over\n\nWhat was found waits for the person: each correction is a work of its own\./);
  const report = readFileSync(join(repository, REPORT), "utf8");
  assert.match(
    report,
    new RegExp(
      `^# Security assessment\\n\\n- Assessed: 2026-12-06\\n- Commit: ${head}\\n- Work: ${WORK}\\n- Findings: 1 medium\\n\\n## Scans\\n\\n- secrets`,
    ),
  );
  assert.match(report, /^1\. \[medium\] auth\.js:1/m);
  assert.doesNotMatch(report, /\.git/);
});

test("an answer for another commit, or with no assessment begun, is refused and writes nothing", () => {
  const { repository } = assessed();
  assert.throws(() => securityRecord(repository, answer("0000000"), TODAY, () => {}), /the pack named/);
  assert.ok(!existsSync(join(repository, REPORT)));

  const other = joinedProject();
  workNew(other, { slug: "add-login", lane: "quick", today: TODAY }, () => {});
  assert.throws(
    () => securityRecord(other, answer("0000000"), TODAY, () => {}),
    /no assessment was begun on this branch/,
  );
});

test("the assessment's work closes as any work of the quick lane, with the report as its one change", () => {
  const { repository, head } = assessed();
  securityRecord(repository, answer(head), TODAY, () => {});
  workCheck(repository, () => {});
  workClose(repository, TODAY, () => {});
  assert.equal(mustGit(repository, "status", "--porcelain"), "");
  assert.match(
    mustGit(repository, "show", "--stat", "--format=%s", "HEAD"),
    /^docs\(work\): close 0001-security-assessment/,
  );
  assert.match(
    mustGit(repository, "diff", "--name-only", "main", "HEAD"),
    /^docs\/security\/assessment\.md\ndocs\/work\//,
  );
});

test("a public repository commits the count of the findings and none of them, and this machine keeps the whole report", () => {
  const { repository, head } = assessed({ public: true });
  const shown = capture((log) => securityRecord(repository, answer(head), TODAY, log));
  assert.match(
    shown,
    /^The repository is public, so what is committed counts the findings and holds none\. Read them in /m,
  );
  assert.match(shown, /write of them in no committed file/);
  assert.doesNotMatch(readFileSync(join(repository, "docs", "work", `${WORK}.md`), "utf8"), /auth\.js/);
  const committed = readFileSync(join(repository, REPORT), "utf8");
  assert.match(committed, /^- Findings: 1 medium$/m);
  assert.match(committed, /^## Findings not committed$/m);
  assert.doesNotMatch(committed, /auth\.js|## Summary/);
  const kept = join(stateFolder(repository), "security", WORK, "report.md");
  assert.match(readFileSync(kept, "utf8"), /^1\. \[medium\] auth\.js:1/m);

  workClose(repository, TODAY, () => {});
  mustGit(repository, "switch", "main");
  mustGit(repository, "merge", "--no-edit", `work/${WORK}`);
  securityAssess(repository, "2027-01-10", () => {});
  const pack = readFileSync(join(stateFolder(repository), "security", "0002-security-assessment", "pack.md"), "utf8");
  assert.match(
    pack,
    /^- The last assessment: `.+\/security\/0001-security-assessment\/report\.md`, made on 2026-12-06/m,
  );
});

test("on a machine that did not make the last assessment, the next one reads the report that the default branch holds", () => {
  const { repository, head } = assessed();
  securityRecord(repository, answer(head), TODAY, () => {});
  workClose(repository, TODAY, () => {});
  mustGit(repository, "switch", "main");
  mustGit(repository, "merge", "--no-edit", `work/${WORK}`);
  rmSync(join(stateFolder(repository), "security", WORK), { recursive: true });
  securityAssess(repository, "2027-01-10", () => {});
  const pack = readFileSync(join(stateFolder(repository), "security", "0002-security-assessment", "pack.md"), "utf8");
  assert.match(
    pack,
    new RegExp(`^- The last assessment: \`docs/security/assessment\\.md\`, made on 2026-12-06 on commit ${head}$`, "m"),
  );
});

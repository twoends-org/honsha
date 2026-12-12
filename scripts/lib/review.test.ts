import assert from "node:assert/strict";
import { test } from "node:test";
import { parseWork } from "./work.ts";
import {
  filesShown,
  isRoundRecord,
  missingReports,
  parseReport,
  renderPack,
  reportText,
  reviewSection,
  roundPassed,
  sensitiveReasons,
  type Round,
} from "./review.ts";

test("a round's record is read where every field is as the plugin writes it, and refused where one is not", () => {
  const head = "0123456789abcdef0123456789abcdef01234567";
  const base = "fedcba9876543210fedcba9876543210fedcba98";
  const written = { round: 2, head, base, reviewers: ["reviewer", "security-reviewer"], asked: "0123456789abcdef" };
  assert.ok(isRoundRecord(written, 2));
  // A round built before the work's file was read for what it asks, or before rounds kept their base, holds neither.
  assert.ok(isRoundRecord({ round: 2, head, reviewers: ["reviewer"] }, 2));
  // Each is right in every field but one, so that each check alone refuses it.
  const wrong: [string, unknown][] = [
    ["no object", null],
    ["another round's number", { ...written, round: 3 }],
    ["the number as text", { ...written, round: "2" }],
    ["a head that is no text", { ...written, head: [head] }],
    ["a head that is no commit", { ...written, head: "--output=x" }],
    ["a short commit", { ...written, head: head.slice(0, 7) }],
    ["a base that is no text", { ...written, base: [base] }],
    ["a base that is no commit", { ...written, base: "--output=x" }],
    ["a base that is a short commit", { ...written, base: base.slice(0, 7) }],
    ["no base, written as null", { ...written, base: null }],
    ["reviewers that are no list", { ...written, reviewers: "reviewer" }],
    ["no reviewer", { ...written, reviewers: [] }],
    ["a reviewer that is none of the plugin's", { ...written, reviewers: ["reviewer", "../x"] }],
    ["a reviewer that is no text", { ...written, reviewers: ["reviewer", 1] }],
    ["what was asked, not as text", { ...written, asked: 1 }],
  ];
  for (const [what, record] of wrong) assert.equal(isRoundRecord(record, 2), false, what);
});

test("a path shows a sensitive change by a whole word of it", () => {
  const sensitive = [
    "src/auth/login.ts",
    "lib/session-store.js",
    "app/user_permissions.py",
    ".env.local",
    ".github/workflows/ci.yml",
    "Dockerfile",
    "package.json",
    "api/pnpm-lock.yaml",
    "pom.xml",
    "service/build.gradle.kts",
    "worker/uv.lock",
    "db/migrations/0003_users.sql",
    "hooks/hooks.json",
    ".husky/pre-commit",
    ".claude/settings.json",
    "honsha.json",
    "CODEOWNERS",
  ];
  for (const path of sensitive) assert.equal(sensitiveReasons([path], []).length, 1, path);
});

test("a word is found however a language names its files, and the pipelines of any host are sensitive", () => {
  const sensitive = [
    "src/main/java/com/acme/AuthService.java",
    "src/main/java/com/acme/LoginController.java",
    "Api/TokenValidator.cs",
    "web/LoginForm.tsx",
    "app/userSession.ts",
    "core/JWTValidator.kt",
    "core/OAuth2Client.go",
    "Jenkinsfile",
    "ci/Jenkinsfile.release",
    "azure-pipelines.yml",
    "bitbucket-pipelines.yml",
    ".circleci/config.yml",
    ".gitlab/ci/build.yml",
    "buildspec.yml",
    "Api/Api.csproj",
    "Directory.Packages.props",
    "NuGet.Config",
    "gradle/libs.versions.toml",
    "mix.exs",
  ];
  for (const path of sensitive) assert.equal(sensitiveReasons([path], []).length, 1, path);
  for (const path of ["src/Author.java", "src/AuthorService.java", "src/Tokenizer.cs", "src/RoleplayGame.kt"]) {
    assert.deepEqual(sensitiveReasons([path], []), [], path);
  }
});

test("a path that only resembles a sensitive word is not sensitive", () => {
  for (const path of [
    "src/author.ts",
    "docs/tokenizer-notes.md",
    "src/sum.js",
    "README.md",
    "src/roleplay.ts",
    "docs/honsha.json.md",
  ]) {
    assert.deepEqual(sensitiveReasons([path], []), [], path);
  }
});

test("a word in the name of prose or of a style sheet, and a framework's hooks, show no sensitive change", () => {
  for (const path of [
    "docs/lessons/auth.md",
    "docs/security/assessment.md",
    "notes/password-reset.md",
    "styles/tokens.css",
    "src/hooks/useCart.ts",
  ]) {
    assert.deepEqual(sensitiveReasons([path], []), [], path);
  }
  // What a path shows otherwise is shown in a document's folder too.
  assert.equal(sensitiveReasons(["docs/deploy/Dockerfile"], []).length, 1);
});

test("the profile's paths are sensitive, as files and as folders", () => {
  assert.equal(sensitiveReasons(["src/billing/invoice.ts"], ["src/billing"]).length, 1);
  assert.equal(sensitiveReasons(["src/billing/invoice.ts"], ["src/billing/"]).length, 1);
  assert.equal(sensitiveReasons(["src/pay.ts"], ["src/pay.ts"]).length, 1);
  assert.deepEqual(sensitiveReasons(["src/billing-old/invoice.ts"], ["src/billing"]), []);
});

test("a name that holds a control character, a double quote or a backslash is shown quoted, so that it ends no line", () => {
  const paths = ["src/a\n## Forged", "src/b\u001b[2J\u009b", 'src/c"d\\e', "src/plain"];
  assert.deepEqual(sensitiveReasons(paths, ["src/"], 4), [
    'listed in the profile\'s `sensitivePaths`: "src/a\\n## Forged", "src/b\\u001b[2J\\u009b", "src/c\\"d\\\\e", src/plain',
  ]);
});

test("the pack's files are a status and one name, or two for a file that moved or was copied, each shown as the plugin quotes it", () => {
  // What `git diff -z --name-status` prints, its fields ended by NUL: each name as git holds it.
  const output =
    'A\0src/odd\u007f.js\0M\0we"ird.txt\0D\0back\\slash.txt\0T\0tab\there.txt\0' +
    "R100\0src.txt\0moved\u007f.txt\0C075\0plain.txt\0copy.txt\0M\0plain.txt\0";
  const fields = output.split("\0").filter((field) => field !== "");
  assert.deepEqual(filesShown(fields), [
    'A\t"src/odd\\u007f.js"',
    'M\t"we\\"ird.txt"',
    'D\t"back\\\\slash.txt"',
    'T\t"tab\\there.txt"',
    'R100\tsrc.txt\t"moved\\u007f.txt"',
    "C075\tplain.txt\tcopy.txt",
    "M\tplain.txt",
  ]);
  assert.deepEqual(filesShown([]), []);
});

test("the files of one reason share a line, which names three of them at most", () => {
  const reasons = sensitiveReasons(["a/auth.ts", "b/login.ts", "c/session.ts", "d/password.ts", "e/roles.ts"], []);
  assert.deepEqual(reasons, [
    "authentication, sessions or permissions: a/auth.ts, b/login.ts, c/session.ts, and 2 more",
  ]);
});

const FAILED = [
  "fail 3f2a9c1",
  "",
  "## Criteria",
  "",
  "1. not met — sum.js:3 returns the difference",
  "",
  "## Findings",
  "",
  "1. [high] sum.js:3 — the result is wrong",
  "2. [Medium] sum.test.js:5 — no test would fail",
  " 3. [low] sum.js:1 — the name misleads",
  "4. [high, pre-existing] auth.js:9 — anyone logs in",
  "",
  "The author wrote [low] in a comment, which is no finding.",
].join("\n");

test("a report gives its verdict, its commit and its findings by severity", () => {
  const report = parseReport(FAILED);
  assert.equal(report.verdict, "fail");
  assert.equal(report.commit, "3f2a9c1");
  assert.deepEqual(report.findings, { critical: 0, high: 2, medium: 1, low: 1 });
  assert.ok(report.graveBefore);
  assert.equal(parseReport("pass 3f2a9c1\n\n## Findings\n\nnone\n").graveBefore, false);
});

test("a pass that names a finding of medium severity or more in the change is a fail, whatever its first line says", () => {
  const bold = parseReport("pass 3f2a9c1\n\n## Findings\n\n1. **[high]** a.ts:1 — anyone logs in\n");
  assert.deepEqual([bold.verdict, bold.overruled, bold.findings.high], ["fail", true, 1]);
  const lesser = parseReport(
    "pass 3f2a9c1\n\n## Findings\n\n1. [low] a.ts:1 — a name\n2. [medium, pre-existing] b.ts:2 — old\n",
  );
  assert.deepEqual([lesser.verdict, lesser.overruled], ["pass", false]);
});

test("a report reads alike with Windows line ends, blank lines before it, or its first line as code", () => {
  for (const text of ["\r\n\r\npass 3f2a9c1\r\n\r\n## Findings\r\n", "`pass 3f2a9c1`\n"]) {
    assert.equal(parseReport(text).verdict, "pass", JSON.stringify(text));
  }
});

test("a report that the reviewer put in a code fence is read and kept without the fence", () => {
  const fenced = "```\npass 3f2a9c1\n\n## Findings\n\n1. [low] a.ts:1 — a name\n```\n";
  assert.equal(parseReport(fenced).verdict, "pass");
  assert.deepEqual(parseReport(fenced).findings, { critical: 0, high: 0, medium: 0, low: 1 });
  assert.equal(reportText(fenced), "pass 3f2a9c1\n\n## Findings\n\n1. [low] a.ts:1 — a name\n");
  assert.equal(reportText("```markdown\r\npass 3f2a9c1\r\n```"), "pass 3f2a9c1\n");
  // A fence inside the report is the reviewer's own, and stays.
  const inside = "pass 3f2a9c1\n\n## Findings\n\nnone\n\n## Not judged\n\n```\nnode --test\n```\n";
  assert.equal(reportText(inside), inside);
});

test("what does not open with a verdict is no report", () => {
  for (const text of [
    "Here is my review:\npass 3f2a9c1",
    "passed 3f2a9c1",
    "pass",
    "pass HEAD",
    "",
    "pass 3f2a9c1 with notes",
  ]) {
    assert.throws(() => parseReport(text), /a report opens with/, JSON.stringify(text));
  }
});

const pack = renderPack({
  work: "0007-add-login",
  round: 2,
  head: "b".repeat(40),
  base: "a".repeat(40),
  baseBranch: "origin/main",
  language: "it",
  reviewers: ["reviewer", "security-reviewer"],
  folder: "C:/repo/.git/honsha/review/0007-add-login/round-2",
  earlier: {
    folder: "C:/repo/.git/honsha/review/0007-add-login/round-1",
    head: "c".repeat(40),
    reviewers: ["reviewer"],
  },
  securityReasons: ["authentication, sessions or permissions: src/auth.ts"],
  checks: ["pnpm test", "pnpm run lint"],
  scans: [
    "secrets, gitleaks: no secret in the work's commits",
    "dependencies, osv-scanner: 1 finding (1 high): `C:/repo/.git/honsha/scans/w/osv-scanner.json`",
  ],
  measures: ["coverage: the tests run 95% of the 20 lines", "run by no test: src/auth.ts 9"],
  files: ["A\tsrc/auth.ts", 'R100\tsrc/old.ts\t"src/new\\u007f.ts"'],
  sections: [
    ["Intent", "> Let people log in."],
    ["Acceptance criteria", "1. A person logs in."],
  ],
  changed: {
    commit: "c0ffee1",
    changes: ["Acceptance criteria:", "  - 1. A person logs in, and out.", "  + 1. A person logs in."],
  },
  principles: "# First principles\n\n1. Correctness first.\n",
  cards: ["# Code\n\nWhen: always.\n\n## Names\n\n1. A name says what the thing is for.\n"],
});

test("the pack names the commit, the diffs and the last reports, and takes no word of the author", () => {
  assert.match(pack, /^# Review pack: 0007-add-login, round 2$/m);
  assert.match(pack, new RegExp(`^- Commit: ${"b".repeat(40)}$`, "m"));
  // The base is named with the branch that it was taken on: origin's, where the local one lagged.
  assert.match(pack, new RegExp(`^- Base: ${"a".repeat(40)}, on \`origin/main\`$`, "m"));
  assert.match(pack, /^## Files\n\nA\tsrc\/auth\.ts\nR100\tsrc\/old\.ts\t"src\/new\\u007f\.ts"\n\n## /m);
  assert.match(pack, /round-2\/diff\.patch`/);
  assert.match(pack, /round-2\/since\.patch`/);
  assert.match(
    pack,
    /The last report of the reviewer: `C:\/repo\/\.git\/honsha\/review\/0007-add-login\/round-1\/reviewer\.md`/,
  );
  assert.doesNotMatch(pack, /The last report of the security-reviewer/);
  assert.doesNotMatch(pack, /answers/);
  // Nor the messages of the commits, which are the author's account too.
  assert.doesNotMatch(pack, /## Commits/);
  // The work's file holds the author's account, which a reviewer would otherwise find and judge; what else is under
  // its folder is the change's like any other file.
  assert.match(pack, /^- Not yours to read: `docs\/work\/0007-add-login\.md`, the work's own file\./m);
  assert.doesNotMatch(pack, /`docs\/work\/`/);
  assert.match(pack, /Security is reviewed because of:\n\n- authentication/);
  assert.match(
    pack,
    /^- The project's checks, which passed on this commit when the pack was built: `pnpm test`, `pnpm run lint`$/m,
  );
  assert.match(pack, /^- The language of your answer's text: `it`\. /m);
  assert.match(
    pack,
    /^- The scans of the work, run when the pack was built:\n {2}- secrets, gitleaks: no secret in the work's commits\n {2}- dependencies, osv-scanner: 1 finding \(1 high\): `C:\/repo\/\.git\/honsha\/scans\/w\/osv-scanner\.json`$/m,
  );
});

test("the pack says how the lines that the change adds were measured, and nothing where they were not", () => {
  assert.match(
    pack,
    /^- The lines that the change adds, as they were measured when the pack was built:\n {2}- coverage: the tests run 95% of the 20 lines\n {2}- run by no test: src\/auth\.ts 9$/m,
  );
  assert.doesNotMatch(renderPack({ ...parsePackInput(), earlier: null, securityReasons: [] }), /measured/);
});

test("the pack holds what the person asked and approved, and the principles, under its own title", () => {
  assert.equal(pack.match(/^# /gm)?.length, 1);
  assert.match(pack, /^### Intent\n\n> Let people log in\.$/m);
  assert.match(pack, /^### Acceptance criteria\n\n1\. A person logs in\.$/m);
  assert.match(pack, /^## First principles$/m);
});

test("the pack carries the cards, each under the pack's title with its headings one level down", () => {
  assert.match(pack, /^## Card: Code\n\nWhen: always\.\n\n### Names\n\n1\. A name says what the thing is for\.$/m);
});

test("a first round's pack names no earlier round", () => {
  const first = renderPack({ ...parsePackInput(), earlier: null, securityReasons: [] });
  assert.doesNotMatch(first, /since\.patch|last report|Security is reviewed/);
  assert.match(first, new RegExp(`^- Base: ${"a".repeat(40)}, on \`main\`$`, "m"));
});

test("the pack shows what the work asks now and did not when its plan was approved, and nothing where it asks the same", () => {
  assert.match(
    pack,
    /### Changed since the plan was approved\n\nThe plan was first approved in commit c0ffee1\.[\s\S]*asks less than was approved[\s\S]*```\nAcceptance criteria:\n {2}- 1\. A person logs in, and out\.\n {2}\+ 1\. A person logs in\.\n```/,
  );
  assert.doesNotMatch(renderPack({ ...parsePackInput(), earlier: null, securityReasons: [] }), /Changed since/);
});

function parsePackInput() {
  return {
    work: "0007-add-login",
    round: 1,
    head: "b".repeat(40),
    base: "a".repeat(40),
    baseBranch: "main",
    language: "en",
    reviewers: ["reviewer" as const],
    folder: "C:/repo/.git/honsha/review/0007-add-login/round-1",
    checks: ["pnpm test"],
    scans: [],
    measures: [],
    files: ["A\tsrc/auth.ts"],
    sections: [] as [string, string][],
    changed: null,
    principles: "# First principles\n",
    cards: [] as string[],
  };
}

const failedRound: Round = {
  round: 1,
  head: "c".repeat(40),
  reviewers: ["reviewer", "security-reviewer"],
  reports: { reviewer: FAILED },
};
const passedRound: Round = {
  round: 2,
  head: "b".repeat(40),
  reviewers: ["reviewer", "security-reviewer"],
  reports: {
    reviewer: "pass bbbbbbb\n\n## Findings\n\n1. [low] a.ts:1 — a name\n",
    "security-reviewer": "pass bbbbbbb\n\n## Findings\n\nnone\n",
  },
};

test("a round passes when every reviewer of it passed, and lacks the reports that are not recorded", () => {
  assert.deepEqual(missingReports(failedRound), ["security-reviewer"]);
  assert.equal(roundPassed(failedRound), false);
  assert.deepEqual(missingReports(passedRound), []);
  assert.ok(roundPassed(passedRound));
});

test("the work's file receives one line for each round, and what the last round left open as quotes", () => {
  const lines = reviewSection([failedRound, passedRound]);
  assert.equal(
    lines[0],
    "- Round 1, on ccccccc: reviewer fail (2 high, 1 medium, 1 low); security-reviewer not recorded",
  );
  assert.equal(lines[1], "- Round 2, on bbbbbbb: reviewer pass (1 low); security-reviewer pass");
  assert.deepEqual(lines.slice(2), [
    "",
    "What the last round left open, in the reviewers' words:",
    "",
    "**reviewer**, findings:",
    "",
    "> 1. [low] a.ts:1 — a name",
  ]);
});

test("of a report the work's file keeps the findings and the weak points, and not the rest", () => {
  const report = [
    "pass bbbbbbb",
    "",
    "## Findings",
    "",
    "none",
    "",
    "## Weak points",
    "",
    "1. C:/repo/src/auth.ts:9 — no bound on the length",
    "   of the input, which C:\\repo\\src\\read.ts:3 should set.",
    "",
    "## Earlier findings",
    "",
    "1. closed — it is tested now",
    "",
    "## Not judged",
    "",
    "I ran nothing.",
  ].join("\r\n");
  const round: Round = {
    round: 1,
    head: "b".repeat(40),
    reviewers: ["security-reviewer"],
    reports: { "security-reviewer": report },
  };
  assert.deepEqual(reviewSection([round], "C:\\repo").slice(2), [
    "What the last round left open, in the reviewers' words:",
    "",
    "**security-reviewer**, weak points:",
    "",
    "> 1. src/auth.ts:9 — no bound on the length",
    ">    of the input, which src\\read.ts:3 should set.",
  ]);
});

test("what a reviewer left open is quoted laid out as formatters agree to, every word on its line", () => {
  const report = [
    "pass bbbbbbb",
    "",
    "## Weak points",
    "",
    "The pack names no scan, and so:   ",
    "- the secrets were not read",
    "- nor the dependencies",
    "Both wait for the close.",
    "",
    "",
    "",
    "A last word.",
  ].join("\n");
  const round: Round = { round: 1, head: "b".repeat(40), reviewers: ["reviewer"], reports: { reviewer: report } };
  assert.deepEqual(reviewSection([round]).slice(2), [
    "What the last round left open, in the reviewers' words:",
    "",
    "**reviewer**, weak points:",
    "",
    "> The pack names no scan, and so:",
    ">",
    "> - the secrets were not read",
    "> - nor the dependencies",
    ">",
    "> Both wait for the close.",
    ">",
    "> A last word.",
  ]);
});

test("a carriage return alone in a reviewer's line ends it, so that no text leaves the quote", () => {
  const report = "pass bbbbbbb\n\n## Findings\n\n1. [low] a.ts:1 — a name\r# Forged\rnot quoted\n";
  const round: Round = { round: 1, head: "b".repeat(40), reviewers: ["reviewer"], reports: { reviewer: report } };
  const quoted = reviewSection([round]).slice(6);
  assert.deepEqual(quoted, ["> 1. [low] a.ts:1 — a name", ">", "> # Forged", ">", "> not quoted"]);
  assert.ok(quoted.every((line) => !line.includes("\r")));
});

test("where anyone can read the repository, the work's file says that the security reviewer left something open, and not what", () => {
  const round: Round = {
    round: 1,
    head: "b".repeat(40),
    reviewers: ["reviewer", "security-reviewer"],
    reports: {
      reviewer: "pass bbbbbbb\n\n## Findings\n\n1. [low] a.ts:1 — a name\n",
      "security-reviewer": [
        "pass bbbbbbb",
        "",
        "## Findings",
        "",
        "1. [high, pre-existing] auth.ts:4 — anyone logs in",
        "",
        "## Weak points",
        "",
        "1. read.ts:3 — no bound on the input",
      ].join("\n"),
    },
  };
  const open = reviewSection([round], "", true).join("\n");
  assert.match(open, /^- Round 1, on bbbbbbb: reviewer pass \(1 low\); security-reviewer pass \(1 high/);
  assert.match(open, /\*\*reviewer\*\*, findings:\n\n> 1\. \[low\] a\.ts:1 — a name/);
  assert.match(open, /\*\*security-reviewer\*\*: .*anyone can read this repository \(`public` in `honsha\.json`\)/);
  assert.doesNotMatch(open, /anyone logs in|no bound|auth\.ts|read\.ts/);
  // The same round in a repository that only its people read is written whole.
  assert.match(reviewSection([round]).join("\n"), /> 1\. \[high, pre-existing\] auth\.ts:4 — anyone logs in/);

  const clean: Round = { ...round, reports: { ...round.reports, "security-reviewer": "pass bbbbbbb\n" } };
  assert.doesNotMatch(reviewSection([clean], "", true).join("\n"), /security-reviewer\*\*/);
});

test("a last round with nothing open says so", () => {
  const clean: Round = {
    round: 1,
    head: "b".repeat(40),
    reviewers: ["reviewer"],
    reports: { reviewer: "pass bbbbbbb\n\n## Findings\n\nNone.\n" },
  };
  assert.deepEqual(reviewSection([clean]), [
    "- Round 1, on bbbbbbb: reviewer pass",
    "",
    "The last round left nothing open.",
  ]);
});

test("a report's headings open no section of the work's file", () => {
  const text = [
    "# 0007 Add login",
    "",
    "## Outcome",
    "",
    "### Review",
    "",
    ...reviewSection([passedRound]),
    "",
    "### Verification",
    "",
    "x",
  ].join("\n");
  assert.deepEqual([...parseWork(text).sections.keys()], ["Outcome", "Outcome/Review", "Outcome/Verification"]);
});

test("a work with no round says so", () => {
  assert.deepEqual(reviewSection([]), ["None."]);
});

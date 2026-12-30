import assert from "node:assert/strict";
import { test } from "node:test";
import type { Answer } from "../../base/host.ts";
import { alertsBy, codeAlertsBy } from "./alerts.ts";
import { printedOf } from "./settings-testing.ts";

const ID = "GHSA-aaaa-bbbb-cccc";

/** In the names that GitHub documents, cut to the fields that the question asks for. */
const alert = ({
  package: named = { ecosystem: "npm", name: "lodash" } as unknown,
  severity = "high" as unknown,
  patched = { identifier: "4.17.21" } as unknown,
  identifiers = [
    { type: "GHSA", value: ID },
    { type: "CVE", value: "CVE-2026-1" },
  ] as unknown,
  ghsa = ID as unknown,
} = {}): string =>
  JSON.stringify({
    dependency: { package: named },
    security_vulnerability: { package: named, severity, first_patched_version: patched },
    security_advisory: { ghsa_id: ghsa, cve_id: null, identifiers },
  });

const answered = (stdout: string) => alertsBy(() => ({ status: 0, stdout, stderr: "" }));
const failed = (stderr: string) => alertsBy(() => ({ status: 1, stdout: "", stderr }));

test("the open alerts are asked for, on all pages, and each vulnerability of a package is one with its names", () => {
  const asked: string[][] = [];
  const names = [ID, "CVE-2026-1"];
  const lines = [
    alert(),
    alert({ patched: { identifier: "3.10.2" } }),
    alert({ package: { ecosystem: "pip", name: "ip" }, patched: null, severity: "low", identifiers: [] }),
    // One advisory of two packages of one name, and an ecosystem that the plugin does not know.
    alert({ package: { ecosystem: "nuget", name: "lodash" } }),
    alert({ package: { ecosystem: "other", name: "lodash" } }),
  ];
  const found = alertsBy((args) => {
    asked.push(args);
    return { status: 0, stdout: `${lines.join("\n")}\n`, stderr: "" };
  });
  assert.deepEqual(found, [
    { package: "lodash", ecosystem: "npm", names, gravity: "high", corrected: ["4.17.21", "3.10.2"] },
    { package: "ip", ecosystem: "PyPI", names: [ID], gravity: "low", corrected: [] },
    { package: "lodash", ecosystem: "NuGet", names, gravity: "high", corrected: ["4.17.21"] },
    { package: "lodash", ecosystem: "", names, gravity: "high", corrected: ["4.17.21"] },
  ]);
  assert.equal(asked.length, 1);
  assert.equal(asked[0]?.[0], "--paginate");
  assert.match(asked[0]?.[1] ?? "", /^repos\/\{owner\}\/\{repo\}\/dependabot\/alerts\?state=open&per_page=100$/);
});

test("none is said only where GitHub said so: an answer that failed, or in another form, is not known", () => {
  assert.deepEqual(answered(""), []);
  const off = "gh: Dependabot alerts are disabled for this repository. (HTTP 403)";
  assert.deepEqual(failed(`${off}\n`), {
    unknown: "they are off there, and the person turns them on: `honsha host` says how",
    stands: true,
  });
  assert.deepEqual(
    failed(
      'gh: Not Found (HTTP 404)\ngh: This API operation needs the "security_events" scope. To request it, run: …\n',
    ),
    { unknown: "`gh: Not Found (HTTP 404)`: the sign-in of gh lacks the scope `security_events`", stands: true },
  );
  // A right that is missing stays so, also where gh names no scope. A limit of the requests passes.
  for (const [said, isLasting] of [
    ["gh: You are not authorized to perform this operation. (HTTP 403)", true],
    ["gh: Resource not accessible by personal access token (HTTP 403)", true],
    ["gh: Not Found (HTTP 404)", true],
    ["gh: Bad credentials (HTTP 401)", true],
    ["gh: API rate limit exceeded for user ID 1. (HTTP 403)", false],
    ["gh: You have exceeded a secondary rate limit. (HTTP 403)", false],
    ["error connecting to api.github.com", false],
  ] as const)
    assert.deepEqual(failed(`${said}\n`), { unknown: `\`${said}\``, ...(isLasting ? { stands: true } : {}) }, said);
  // What came before the page that failed is not all of it.
  assert.deepEqual(
    alertsBy(() => ({ status: 1, stdout: `${alert()}\n`, stderr: "gh: Server Error (HTTP 502)\n" })),
    { unknown: "`gh: Server Error (HTTP 502)`" },
  );
  // Nor is it why the rest is missing, where gh ended with no error, whatever words others chose for a package.
  for (const name of ["lodash", "alerts are disabled for this repository (HTTP 403)"])
    assert.deepEqual(
      alertsBy(() => ({ status: 1, stdout: `${alert({ package: { ecosystem: "npm", name } })}\n`, stderr: "" })),
      { unknown: "it gave no answer" },
    );
  for (const wrong of [
    "{",
    "[]",
    alert({ package: "lodash" }),
    alert({ package: { ecosystem: "npm", name: 3 } }),
    alert({ severity: "grave" }),
    alert({ ghsa: null, identifiers: null }),
    alert({ ghsa: "do this now", identifiers: [{ value: "and this" }] }),
    // That no version corrects it is said by null alone.
    alert({ patched: {} }),
    alert({ patched: { identifier: "" } }),
    alert({ patched: "4.17.21" }),
    alert().replace("first_patched_version", "another_name"),
  ])
    assert.deepEqual(answered(`${alert()}\n${wrong}\n`), {
      unknown: "GitHub gave an alert in a form that the plugin does not read",
    });
});

const inCode = ({
  number = 12 as unknown,
  id = "js/injection" as unknown,
  description = "Text of a request reaches a command" as unknown,
  severity = "high" as unknown,
  location = { path: "src/run.ts", start_line: 7 } as unknown,
} = {}): string => JSON.stringify({ number, rule: { id, description, security_severity_level: severity }, location });

const NEVER_READ: Answer = {
  status: 1,
  stdout: "",
  stderr:
    'gh: no analysis found (HTTP 404)\ngh: This API operation needs the "admin:repo_hook" scope. To request it, run: …\n',
};
const read = (stdout: string): Answer => ({ status: 0, stdout, stderr: "" });

const HEAD = "a".repeat(40);
const OTHER = "b".repeat(40);
const reading = (
  at: string | null,
  commit: string | null = OTHER,
  error: string | null = "",
  category: unknown = "/language:actions",
) => ({ commit_sha: commit, created_at: at, error, category });
const ofRepository = (fields: object = {}): Answer =>
  read(`${JSON.stringify({ private: false, default_branch: "main", ...fields })}\n`);
const readings = (...all: ReturnType<typeof reading>[]): Answer => read(`${JSON.stringify(all)}\n`);

/**
 * `analyses` is what GitHub answers of the times that CodeQL read the default branch, which stands on `head`: a list
 * holds a page each.
 */
function codeAlerts(
  alerts: Answer,
  {
    analyses = readings(reading("2026-12-27T10:00:00Z")) as Answer | Answer[],
    repository = ofRepository(),
    head = read(`${HEAD}\n`),
  } = {},
): { said: ReturnType<typeof codeAlertsBy>; asked: string[] } {
  const asked: string[] = [];
  const said = codeAlertsBy((args) => {
    const path = args.find((each) => each.startsWith("repos/")) ?? "";
    asked.push(path);
    if (path.includes("/analyses?")) {
      const page = Number(/&page=(\d+)$/.exec(path)?.[1]);
      return [analyses].flat()[page - 1] ?? assert.fail(`page ${page} was asked for`);
    }
    if (path.includes("/branches/")) return head;
    return path.includes("/alerts?") ? alerts : repository;
  }, new Date("2026-12-28T09:00:00Z"));
  return { said, asked };
}

test("the open alerts of CodeQL are asked for, and each is said with its rule, its severity and its place", () => {
  const { said, asked } = codeAlerts(read(`${inCode()}\n${inCode({ number: 13, severity: null })}\n`));
  const first = {
    number: 12,
    rule: "js/injection",
    title: "Text of a request reaches a command",
    gravity: "high",
    file: "src/run.ts",
    line: 7,
  };
  assert.deepEqual(said, [first, { ...first, number: 13, gravity: null }]);
  assert.deepEqual(asked, ["repos/{owner}/{repo}/code-scanning/alerts?state=open&tool_name=CodeQL&per_page=100"]);
});

const OTHER_FORM = { unknown: "it gave an answer in a form that the plugin does not read" };

/** The question whose path holds `question` is answered with `body`, and each other one well. */
const answeredWith =
  (body: "{}" | "[]", question = "/alerts?") =>
  (args: string[]): Answer => {
    const [path = "", filter = ""] = args.filter((each) => !each.startsWith("--"));
    return path.includes(question)
      ? read(printedOf(filter, body))
      : path.includes("/alerts?")
        ? read("")
        : ofRepository();
  };

test("an empty object in the place of a list is not known, and never none", () => {
  const now = new Date("2026-12-28T09:00:00Z");
  const alerts = { unknown: "GitHub gave an alert in a form that the plugin does not read" };
  assert.deepEqual(alertsBy(answeredWith("{}")), alerts);
  assert.deepEqual(codeAlertsBy(answeredWith("{}"), now), alerts);
  assert.deepEqual(codeAlertsBy(answeredWith("{}", "/analyses?"), now), {
    unknown: "GitHub gave a reading of the code in a form that the plugin does not read",
  });
  assert.deepEqual(alertsBy(answeredWith("[]")), []);
});

test("that CodeQL has no open alert is said only where it read the default branch", () => {
  // Git takes a space of another script in the name of a branch.
  const wide = codeAlerts(read(""), { repository: ofRepository({ default_branch: "release\u00a02" }) });
  assert.deepEqual(wide.said, []);
  assert.match(wide.asked.at(-1) ?? "", /&ref=refs%2Fheads%2Frelease%C2%A02&/);
  assert.deepEqual(codeAlerts(read(""), { repository: ofRepository({ default_branch: "release/2&3" }) }), {
    said: [],
    asked: [
      "repos/{owner}/{repo}/code-scanning/alerts?state=open&tool_name=CodeQL&per_page=100",
      "repos/{owner}/{repo}",
      "repos/{owner}/{repo}/code-scanning/analyses?tool_name=CodeQL&ref=refs%2Fheads%2Frelease%2F2%263&per_page=100&page=1",
    ],
  });
  const never = { unknown: "it never read the code of the default branch", stands: true };
  assert.deepEqual(codeAlerts(read(""), { analyses: readings() }).said, never);
  assert.deepEqual(codeAlerts(read(""), { analyses: NEVER_READ }).said, never);
  assert.deepEqual(codeAlerts(NEVER_READ).said, never);
  const silent = { status: null, stdout: "", stderr: "" };
  // What gh printed before it failed is not said.
  const cut = { ...ofRepository(), status: null };
  for (const none of [silent, cut]) {
    assert.deepEqual(codeAlerts(read(""), { analyses: none }).said, { unknown: "it gave no answer" });
    assert.deepEqual(codeAlerts(read(""), { repository: none }).said, { unknown: "it gave no answer" });
  }
  // Asked of no branch, or of what is none, GitHub might answer that nothing was read.
  for (const other of ["\n", "Sign in to the proxy\n", '{"message":"moved"}\n', '{"default_branch":"a b"}\n']) {
    const { said, asked } = codeAlerts(read(""), { repository: read(other) });
    assert.deepEqual([said, asked.length], [OTHER_FORM, 2]);
  }
  for (const wrong of [
    "{",
    inCode({ number: "12" }),
    inCode({ id: null }),
    inCode({ description: "" }),
    inCode({ severity: "grave" }),
    inCode({ location: null }),
    inCode({ location: { path: "src/run.ts" } }),
  ])
    assert.deepEqual(codeAlerts(read(`${inCode()}\n${wrong}\n`)).said, {
      unknown: "GitHub gave an alert in a form that the plugin does not read",
    });
});

test("a reading by CodeQL counts for the commit that the default branch stands on, and for any other for seven days", () => {
  const of = (analyses: Answer, head?: Answer) =>
    codeAlerts(read(""), {
      analyses,
      repository: ofRepository({ default_branch: "release/2&3" }),
      ...(head === undefined ? {} : { head }),
    });
  const old = "2026-12-21T08:59:59Z";
  const stopped = {
    unknown: "it last read the default branch on 2026-12-21, and not what came into it since",
    stands: true,
  };
  assert.deepEqual(of(readings(reading("2026-12-21T09:00:00Z"))).said, []);
  const { said, asked } = of(readings(reading(old)));
  assert.deepEqual(said, stopped);
  assert.equal(asked.at(-1), "repos/{owner}/{repo}/branches/release%2F2%263");
  assert.deepEqual(of(readings(reading("2020-01-01T00:00:00Z", HEAD))).said, []);
  assert.deepEqual(of(readings(reading(old)), { status: 1, stdout: `${HEAD}\n`, stderr: "" }).said, {
    unknown: "it gave no answer",
  });
  // What is no commit does not say that the branch went on.
  for (const other of ["\n", "<html>Sign in to the proxy</html>\n", `${HEAD.slice(1)}\n`])
    assert.deepEqual(of(readings(reading(old)), read(other)).said, OTHER_FORM);
  // One that ended in an error counts for nothing, of whatever commit and day it is: the last one that ended well does.
  const broken = reading("2026-12-28T08:00:00Z", HEAD, "the database could not be made");
  assert.deepEqual(of(readings(broken, reading(old), reading("2026-12-01T00:00:00Z"))).said, stopped);
  assert.deepEqual(of(readings(broken, reading("2026-12-27T00:00:00Z"))).said, []);
  assert.deepEqual(of(readings(broken, broken)).said, {
    unknown: "each of its last readings of the default branch ended in an error",
    stands: true,
  });
  const inOtherForms = [
    reading(null),
    reading("yesterday"),
    reading(old, ""),
    reading(old, null),
    reading("2026-12-27T00:00:00Z", HEAD, "", 7),
  ].map((each) => readings(each));
  // Without the error of one, it is not known whether that one ended well.
  inOtherForms.push(readings(reading("2026-12-27T00:00:00Z"), reading(old, HEAD, null)));
  for (const wrong of [read("{"), read("{}"), read("[1]"), ...inOtherForms])
    assert.deepEqual(of(wrong).said, {
      unknown: "GitHub gave a reading of the code in a form that the plugin does not read",
    });
  // What is open is said, however long ago it was read.
  assert.equal((codeAlerts(read(`${inCode()}\n`), { analyses: readings(reading(old)) }).said as unknown[]).length, 1);
});

const OLDER = "c".repeat(40);
const saidOfPages = (...analyses: Answer[]) => codeAlerts(read(""), { analyses }).said;
const whyLeft = (last: string, ...parts: string[]) =>
  `of the parts in which it reads the code, the last one read on ${last}, it left behind ${parts.join("; ")}. One that was taken out of the scan is passed over after 30 days`;
const leftBehind = (...parts: string[]) => ({ unknown: whyLeft("2026-12-27", ...parts), stands: true });
const behind = (day: string, part = "`/language:python`") => leftBehind(`${part}, last read on ${day}`);

test("a language that CodeQL stopped to read is not known after seven days, and is passed over after thirty", () => {
  const last = reading("2026-12-27T10:00:00Z");
  const inPython = (at: string, { commit = OTHER, error = "" } = {}) => reading(at, commit, error, "/language:python");
  const late = "2026-12-20T09:59:59Z";
  assert.deepEqual(saidOfPages(readings(last, inPython("2026-12-20T10:00:00Z", { commit: OLDER }))), []);
  assert.deepEqual(saidOfPages(readings(last, inPython(late, { commit: OLDER }))), behind("2026-12-20"));
  // It read what the others read.
  assert.deepEqual(saidOfPages(readings(last, inPython(late))), []);
  assert.deepEqual(
    saidOfPages(readings(last, inPython("2026-11-27T10:00:00Z", { commit: OLDER }))),
    behind("2026-11-27"),
  );
  assert.deepEqual(saidOfPages(readings(last, inPython("2026-11-27T09:59:59Z", { commit: OLDER }))), []);

  // A reading that ended in an error is none, and says that the language was not taken out.
  const error = "no code was found";
  const broken = inPython("2026-12-27T09:00:00Z", { error });
  assert.deepEqual(
    saidOfPages(readings(last, broken, inPython("2026-11-01T00:00:00Z", { commit: OLDER }))),
    behind("2026-11-01"),
  );
  const inError = "`/language:python`, whose last readings each ended in an error";
  assert.deepEqual(saidOfPages(readings(last, broken)), leftBehind(inError));
  assert.deepEqual(saidOfPages(readings(last, inPython("2026-11-20T09:00:00Z", { error }))), []);

  // Each is named: whoever took one out on purpose would not hear of the other.
  const go = reading("2026-12-15T10:00:00Z", OLDER, "", "/language:go");
  assert.deepEqual(
    saidOfPages(readings(last, broken, inPython(late, { error }), go, reading(late, OLDER, "", "/language:ruby"))),
    leftBehind(inError, "`/language:go`, last read on 2026-12-15", "`/language:ruby`, last read on 2026-12-20"),
  );

  // Whoever writes the pipeline chooses the category, and GitHub does not promise one.
  const named = (category: unknown) => saidOfPages(readings(last, reading(late, OLDER, "", category)));
  assert.deepEqual(named("x".repeat(301)), behind("2026-12-20", `\`${"x".repeat(300)}…\``));
  assert.deepEqual(named("a\n`b`"), behind("2026-12-20", "`` a\\u000a`b` ``"));
  assert.deepEqual(named(null), behind("2026-12-20", "`with no category`"));
});

test("where the whole scan stopped, each language that it had left behind before is named too", () => {
  const last = reading("2026-12-19T10:00:00Z");
  const error = "no code was found";
  const inRuby = reading("2026-12-19T09:00:00Z", OTHER, error, "/language:ruby");
  const inPython = reading("2026-12-05T10:00:00Z", OLDER, "", "/language:python");
  const stopped = "it last read the default branch on 2026-12-19, and not what came into it since";
  const left = whyLeft(
    "2026-12-19",
    "`/language:ruby`, whose last readings each ended in an error",
    "`/language:python`, last read on 2026-12-05",
  );
  assert.deepEqual(saidOfPages(readings(last, inRuby, inPython)), { unknown: `${stopped}; ${left}`, stands: true });
  // The branch did not go on: the languages alone are behind.
  const onHead = reading("2026-12-19T10:00:00Z", HEAD);
  assert.deepEqual(saidOfPages(readings(onHead, inRuby, inPython)), { unknown: left, stands: true });
  // Nor does a question that GitHub did not answer keep them from being named.
  const why = "it gave no answer within 15 seconds";
  const head: Answer = { status: null, stdout: "", stderr: "", why };
  assert.deepEqual(codeAlerts(read(""), { analyses: readings(last, inRuby, inPython), head }).said, {
    unknown: `${why}; ${left}`,
    stands: true,
  });
});

test("the first ten parts that were left behind are named, and the others counted", () => {
  const parts = Array.from({ length: 12 }, (_, at) => `part-${at}`);
  const said = (many: number) =>
    saidOfPages(
      readings(
        reading("2026-12-27T10:00:00Z"),
        ...parts.slice(0, many).map((part) => reading("2026-12-15T10:00:00Z", OLDER, "", part)),
      ),
    );
  const named = parts.slice(0, 10).map((part) => `\`${part}\`, last read on 2026-12-15`);
  assert.deepEqual(said(10), leftBehind(...named));
  assert.deepEqual(said(12), leftBehind(...named, "and 2 more"));
});

const pagesAsked = (...analyses: Answer[]): number =>
  codeAlerts(read(""), { analyses }).asked.filter((path) => path.includes("/analyses?")).length;
const page = (at: string): Answer => readings(...Array.from({ length: 100 }, () => reading(at)));

test("the readings by CodeQL are asked for page after page, for thirty days and ten pages at most", () => {
  const python = reading("2026-12-01T00:00:00Z", OLDER, "", "/language:python");
  const recent = page("2026-12-27T10:00:00Z");
  const three = [recent, page("2026-12-10T00:00:00Z"), readings(python)];
  assert.deepEqual(saidOfPages(...three), behind("2026-12-01"));
  assert.equal(pagesAsked(...three), 3);
  // One that is full may be the last.
  for (const all of [
    [recent, readings()],
    [recent, page("2026-11-27T09:59:59Z")],
    [...Array.from({ length: 9 }, () => recent), page("2026-12-20T09:59:59Z")],
  ]) {
    assert.deepEqual(saidOfPages(...all), []);
    assert.equal(pagesAsked(...all), all.length);
  }
  const full = Array.from({ length: 10 }, () => recent);
  const short = {
    unknown:
      "its last 1000 readings go back 7 days at most, so they would not show a part of the code that it left behind",
    stands: true,
  };
  assert.deepEqual(saidOfPages(...full), short);
  assert.deepEqual(saidOfPages(...full.slice(1), page("2026-12-20T10:00:00Z")), short);
  // One whose readings each ended in an error shows in a few days too, and the others do not.
  const inError = readings(
    ...Array.from({ length: 100 }, () => reading("2026-12-26T00:00:00Z", OTHER, "no code was found", "/language:go")),
  );
  const why = whyLeft("2026-12-27", "`/language:go`, whose last readings each ended in an error");
  assert.deepEqual(saidOfPages(...full.slice(1), inError), { unknown: `${why}; ${short.unknown}`, stands: true });
  // A page that did not come may hold a language that the others do not.
  const cut = { status: 1, stdout: "[]", stderr: "gh: Server Error (HTTP 502)\n" };
  assert.deepEqual(saidOfPages(recent, cut), { unknown: "`gh: Server Error (HTTP 502)`" });
});

const refused = (said: string): Answer => ({ status: 1, stdout: "", stderr: `${said}\n` });
const saidOf = (alerts: Answer, repository: Answer) => codeAlerts(alerts, { repository }).said;

test("that CodeQL is not on is no lack in a private repository alone, and only where GitHub says both", () => {
  const off = [
    "gh: Code scanning is not enabled for this repository. Please enable code scanning in the repository settings. (HTTP 403)",
    "gh: Advanced Security must be enabled for this repository to use code scanning. (HTTP 403)",
  ];
  for (const said of off) {
    assert.deepEqual(saidOf(refused(said), ofRepository({ private: true })), { off: "private" });
    assert.deepEqual(saidOf(refused(said), ofRepository({ private: false })), { unknown: `\`${said}\``, stands: true });
    // Whether it is private is not known, and may be so at the next try.
    const silent = { status: null, stdout: "", stderr: "" };
    assert.deepEqual(saidOf(refused(said), silent), { unknown: "it gave no answer" });
    assert.deepEqual(saidOf(refused(said), { ...ofRepository({ private: true }), status: 1 }), {
      unknown: "it gave no answer",
    });
  }
  const hidden = "gh: Resource not accessible by personal access token (HTTP 403)";
  assert.deepEqual(saidOf(refused(hidden), ofRepository({ private: true })), {
    unknown: `\`${hidden}\``,
    stands: true,
  });
  assert.deepEqual(saidOf(NEVER_READ, ofRepository({ private: true })), {
    unknown: "it never read the code of the default branch",
    stands: true,
  });
  // Whoever names a file chooses these words: only an error of GitHub's says that the scan is not on.
  const path = "must be enabled for this repository to use code scanning (HTTP 403).js";
  const cut: Answer = { status: null, stdout: `${inCode({ location: { path, start_line: 1 } })}\n`, stderr: "" };
  assert.deepEqual(saidOf(cut, ofRepository({ private: true })), { unknown: "it gave no answer" });
});

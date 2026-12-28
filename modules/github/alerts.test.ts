import assert from "node:assert/strict";
import { test } from "node:test";
import type { Answer } from "../../base/host.ts";
import { alertsBy, codeAlertsBy } from "./alerts.ts";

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
    { unknown: "gh: Not Found (HTTP 404): the sign-in of gh lacks the scope `security_events`", stands: true },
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
    assert.deepEqual(failed(`${said}\n`), { unknown: said, ...(isLasting ? { stands: true } : {}) }, said);
  // What came before the page that failed is not all of it.
  assert.deepEqual(
    alertsBy(() => ({ status: 1, stdout: `${alert()}\n`, stderr: "gh: Server Error (HTTP 502)\n" })),
    { unknown: "gh: Server Error (HTTP 502)" },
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

/** `analyses` is what GitHub answers of the times that CodeQL read the default branch. */
function codeAlerts(
  alerts: Answer,
  analyses = read("1\n"),
  branch = read("main\n"),
  isPrivate = read("false\n"),
): { said: ReturnType<typeof codeAlertsBy>; asked: string[] } {
  const asked: string[] = [];
  const said = codeAlertsBy((args) => {
    const path = args.find((each) => each.startsWith("repos/")) ?? "";
    asked.push(path);
    if (path.includes("/analyses?")) return analyses;
    if (args.includes(".private")) return isPrivate;
    return path.includes("/alerts?") ? alerts : branch;
  });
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

test("that CodeQL has no open alert is said only where it read the default branch", () => {
  assert.deepEqual(codeAlerts(read(""), read("1\n"), read("release/2&3\n")), {
    said: [],
    asked: [
      "repos/{owner}/{repo}/code-scanning/alerts?state=open&tool_name=CodeQL&per_page=100",
      "repos/{owner}/{repo}",
      "repos/{owner}/{repo}/code-scanning/analyses?tool_name=CodeQL&ref=refs%2Fheads%2Frelease%2F2%263&per_page=1",
    ],
  });
  const never = { unknown: "it never read the code of the default branch", stands: true };
  assert.deepEqual(codeAlerts(read(""), read("0\n")).said, never);
  assert.deepEqual(codeAlerts(read(""), NEVER_READ).said, never);
  assert.deepEqual(codeAlerts(NEVER_READ).said, never);
  const silent = { status: null, stdout: "", stderr: "it gave no answer" };
  assert.deepEqual(codeAlerts(read(""), silent).said, { unknown: "it gave no answer" });
  assert.deepEqual(codeAlerts(read(""), read("1\n"), silent).said, { unknown: "it gave no answer" });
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

const refused = (said: string): Answer => ({ status: 1, stdout: "", stderr: `${said}\n` });
const saidOf = (alerts: Answer, isPrivate: Answer) => codeAlerts(alerts, undefined, undefined, isPrivate).said;

test("that CodeQL is not on is no lack in a private repository alone, and only where GitHub says both", () => {
  const off = [
    "gh: Code scanning is not enabled for this repository. Please enable code scanning in the repository settings. (HTTP 403)",
    "gh: Advanced Security must be enabled for this repository to use code scanning. (HTTP 403)",
  ];
  for (const said of off) {
    assert.deepEqual(saidOf(refused(said), read("true\n")), { off: "private" });
    assert.deepEqual(saidOf(refused(said), read("false\n")), { unknown: said, stands: true });
    // Whether it is private is not known, and may be so at the next try.
    const silent = { status: null, stdout: "", stderr: "it gave no answer" };
    assert.deepEqual(saidOf(refused(said), silent), { unknown: "it gave no answer" });
    assert.deepEqual(saidOf(refused(said), { status: 1, stdout: "true\n", stderr: "" }), {
      unknown: "it gave no answer",
    });
  }
  const hidden = "gh: Resource not accessible by personal access token (HTTP 403)";
  assert.deepEqual(saidOf(refused(hidden), read("true\n")), { unknown: hidden, stands: true });
  assert.deepEqual(saidOf(NEVER_READ, read("true\n")), {
    unknown: "it never read the code of the default branch",
    stands: true,
  });
  // Whoever names a file chooses these words: only an error of GitHub's says that the scan is not on.
  const path = "must be enabled for this repository to use code scanning (HTTP 403).js";
  const cut: Answer = { status: null, stdout: `${inCode({ location: { path, start_line: 1 } })}\n`, stderr: "" };
  assert.deepEqual(saidOf(cut, read("true\n")), { unknown: "it gave no answer" });
});

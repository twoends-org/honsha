import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import type { CodeAlert, Host, Warning } from "../../base/module.ts";
import { projectAt } from "../../base/project.ts";
import { isolateGit, joinedProject } from "../../base/testing.ts";
import { upkeepOfCode, upkeepOfDependencies } from "./project.ts";
import type { ScanResult } from "./scan.ts";
import { type Line, lineOf } from "../../base/report.ts";

isolateGit();

const holed = (name: string, id: string, vulnerabilities: object[] = []): object => ({
  package: { name, version: "1.0.0", ecosystem: "npm" },
  groups: [{ ids: [id], aliases: [id], max_severity: "7.2" }],
  vulnerabilities,
});

type Asked = ReturnType<Host["asked"]>;

const hostWith =
  (warned: ReturnType<Asked["vulnerabilities"]>, inCode: ReturnType<Asked["codeAlerts"]> = []) =>
  (): Host => ({
    label: "Example",
    warnings: "Alerts",
    scan: "Scan",
    holds: () => false,
    propose: () => [],
    asked: () => ({
      readers: () => "some",
      settings: () => assert.fail("nothing calls for the settings"),
      check: () => assert.fail("nothing calls for a check"),
      pullRequest: () => assert.fail("nothing calls for a pull request"),
      failedChecks: () => assert.fail("nothing calls for the checks"),
      vulnerabilities: () => warned,
      codeAlerts: () => inCode,
    }),
  });

type Found = [state: ScanResult["state"], packages?: object[], profile?: object, hostFor?: () => Host];

const said = (...found: Found): string[] => told(...found).map(lineOf);

function told(...[state, packages = [], profile = {}, hostFor]: Found): Line[] {
  const scan = (_: string, folder: string): ScanResult => {
    mkdirSync(folder, { recursive: true });
    const log = join(folder, "osv-scanner.json");
    writeFileSync(log, JSON.stringify({ results: [{ packages }] }));
    return { what: "dependencies", scanner: "osv-scanner", state, detail: "why", log };
  };
  return upkeepOfDependencies(projectAt(joinedProject(profile)), scan, hostFor);
}

const warning = (name: string, ...names: string[]): Warning => ({
  package: name,
  ecosystem: "npm",
  names,
  gravity: "critical",
  corrected: ["2.0.0"],
});

test("the review of the upkeep names each known vulnerability that the person did not take, and a scan that did not run", () => {
  const packages = [holed("ip", "GHSA-1"), holed("tar", "GHSA-2")];
  assert.deepEqual(said("findings", packages), [
    "hole     `ip 1.0.0`, `GHSA-1` (high): no version corrects it",
    "hole     `tar 1.0.0`, `GHSA-2` (high): no version corrects it",
  ]);
  const taken = { acceptedVulnerabilities: [{ id: "GHSA-1", package: "ip", accepted: "It is never called." }] };
  assert.deepEqual(said("findings", packages, taken), [
    "hole     `tar 1.0.0`, `GHSA-2` (high): no version corrects it",
  ]);
  const none = [
    "ok       no dependency has a known vulnerability, but those that the person took and no version corrects: osv-scanner looked in this folder",
  ];
  assert.deepEqual(said("findings", packages.slice(0, 1), taken), none);
  assert.deepEqual(said("nothing"), none);
  assert.deepEqual(said("clean"), none);
  assert.deepEqual(said("missing"), ["hole     dependencies: why"]);
  assert.match(said("failed")[0] ?? "", /^hole {5}dependencies, osv-scanner: it did not run to its end/);
  assert.deepEqual(said("findings"), ["hole     dependencies, osv-scanner: why"]);
});

test("the review of the upkeep names a vulnerability that the person took once a version corrects it, or it is gone", () => {
  const taken = { acceptedVulnerabilities: [{ id: "GHSA-1", package: "ip", accepted: "It is never called." }] };
  const events = [{ introduced: "0" }, { fixed: "1.0.1" }];
  const affected = [{ package: { name: "ip", ecosystem: "npm" }, ranges: [{ type: "SEMVER", events }] }];
  assert.deepEqual(said("findings", [holed("ip", "GHSA-1", [{ id: "GHSA-1", affected }])], taken), [
    "hole     `ip 1.0.0`, `GHSA-1` (high): corrected in `1.0.1`. The person: `It is never called.`",
  ]);
  assert.deepEqual(said("clean", [], taken), [
    "hole     `GHSA-1` in `ip`: the scan does not find it any more, and its entry can leave the profile. The person: `It is never called.`",
  ]);
});

test("what the scan of the folder and the host both saw is one line, by any of its names, and each line says who saw it", () => {
  const packages = [holed("Some-Thing", "GHSA-1"), holed("tar", "GHSA-2")];
  const host = hostWith([warning("some-thing", "CVE-1", "GHSA-1", "MAL-1"), warning("ip", "GHSA-3", "CVE-3")]);
  const there = "Example (Alerts) warns of it on the default branch";
  assert.deepEqual(said("findings", packages, {}, host), [
    `hole     \`Some-Thing 1.0.0\`, \`MAL-1\` (critical): corrected in \`2.0.0\`. osv-scanner finds it in this folder, and ${there}`,
    "hole     `tar 1.0.0`, `GHSA-2` (high): no version corrects it. osv-scanner finds it in this folder, and Example (Alerts) has no open warning of it",
    `hole     \`ip unknown\`, \`GHSA-3\` (critical): corrected in \`2.0.0\`. ${there}, and osv-scanner does not find it in this folder`,
  ]);
  // The same name in another package, or in a package of that name in another ecosystem, is another vulnerability.
  for (const other of [warning("ip", "GHSA-2"), { ...warning("tar", "GHSA-2"), ecosystem: "NuGet" }])
    assert.equal(said("findings", packages.slice(1), {}, hostWith([other])).length, 2);
  // Where the host's ecosystem is not known, the names tell.
  const unsure = { ...warning("tar", "GHSA-2"), ecosystem: "" };
  assert.equal(said("findings", packages.slice(1), {}, hostWith([unsure])).length, 1);
  assert.deepEqual(said("missing", [], {}, hostWith([warning("ip", "GHSA-3")])), [
    "hole     dependencies: why",
    `hole     \`ip unknown\`, \`GHSA-3\` (critical): corrected in \`2.0.0\`. ${there}`,
  ]);
});

test("a vulnerability that the person took is gone only where neither the scan nor the host finds it", () => {
  const taken = { acceptedVulnerabilities: [{ id: "GHSA-1", package: "ip", accepted: "It is never called." }] };
  const uncorrected = { ...warning("ip", "GHSA-1"), corrected: [] };
  assert.match(said("clean", [], taken, hostWith([uncorrected]))[0] ?? "", /^ok /);
  assert.match(
    said("clean", [], taken, hostWith([warning("ip", "GHSA-1")]))[0] ?? "",
    /^hole {5}`ip unknown`, `GHSA-1` \(critical\): corrected in `2\.0\.0`\. .+ The person: `It is never called\.`$/,
  );
  assert.match(
    said("clean", [], taken, hostWith([]))[0] ?? "",
    /^hole {5}`GHSA-1` in `ip`: the scan does not find it any/,
  );
  assert.deepEqual(said("missing", [], taken, hostWith([])), ["hole     dependencies: why"]);
  // The host alone knows the correction here.
  assert.match(
    said("findings", [holed("ip", "GHSA-1")], taken, hostWith([warning("ip", "GHSA-1")]))[0] ?? "",
    /^hole {5}`ip 1\.0\.0`, `GHSA-1` \(critical\): corrected in `2\.0\.0`\. .+ The person: /,
  );
  // The person may have written the name otherwise than the host does.
  const python = { acceptedVulnerabilities: [{ id: "GHSA-1", package: "Some_Thing", accepted: "Never called." }] };
  const there = { ...uncorrected, package: "some-thing", ecosystem: "PyPI" };
  assert.match(said("clean", [], python, hostWith([there]))[0] ?? "", /^ok /);
});

test("what the host warns of is said not to be known, and never none, where it did not say it", () => {
  const none =
    "ok       no dependency has a known vulnerability, but those that the person took and no version corrects: osv-scanner looked in this folder";
  assert.deepEqual(said("clean", [], {}, hostWith([])), [`${none}, and Example (Alerts) on the default branch`]);
  for (const why of [{ unknown: "they are\noff" }, { refused: "they are\noff" }])
    assert.deepEqual(said("clean", [], {}, hostWith(why)), [
      none,
      "unknown  what Example (Alerts) warns of in the dependencies: they are off",
    ]);
  assert.deepEqual(said("clean", [], { provider: "other" }), [
    none,
    "unknown  what the repository's host warns of in the dependencies: the plugin does not know it",
  ]);
  assert.deepEqual(said("findings", [holed("ip", "GHSA-1")], {}, hostWith({ unknown: "why" })), [
    "hole     `ip 1.0.0`, `GHSA-1` (high): no version corrects it. osv-scanner finds it in this folder",
    "unknown  what Example (Alerts) warns of in the dependencies: why",
  ]);
});

const facts = (...found: Found): object[] =>
  told(...found).map((line) => {
    assert.ok(typeof line !== "string");
    const { line: _, ...rest } = line;
    return rest;
  });

// Other programs read these facts: docs/programs.md names them.
test("each line gives what another program is to know of it: the vulnerability, the scan, one that is gone, the host", () => {
  const hole = { about: "hole", package: "ip", vulnerability: "GHSA-1", severity: "high" };
  assert.deepEqual(facts("findings", [holed("ip", "GHSA-1")]), [hole]);
  // The name of a package is its author's: no key of it begins a line or moves a terminal.
  assert.deepEqual(facts("findings", [holed("i\u202ep\n\u001b[2J", "GHSA-1\n")]), [{ ...hole, package: "ip [2J" }]);
  assert.deepEqual(facts("clean"), [{ about: "scan" }]);
  assert.deepEqual(facts("missing"), [{ about: "scan" }]);
  const taken = { acceptedVulnerabilities: [{ id: "GHSA-1", package: "ip", accepted: "It is never called." }] };
  assert.deepEqual(facts("clean", [], taken), [{ about: "gone", package: "ip", vulnerability: "GHSA-1" }]);
  assert.deepEqual(facts("clean", [], taken, hostWith([warning("ip", "GHSA-1")])), [{ ...hole, severity: "critical" }]);
  const silent = { unknown: "it did not answer" };
  assert.deepEqual(facts("clean", [], {}, hostWith(silent)).at(-1), { about: "host", stands: false });
  // What no other try would change: it is off there, the host has none, or it shows it to another account.
  for (const standing of [
    { ...silent, stands: true },
    { refused: "no plan has it" },
    { ...silent, shownTo: "others" },
  ] as const)
    assert.deepEqual(facts("clean", [], {}, hostWith(standing)).at(-1), { about: "host", stands: true });
  assert.deepEqual(facts("clean", [], { provider: "other" }).at(-1), { about: "host", stands: true });
});

const inCode = (alerts: ReturnType<Asked["codeAlerts"]>, provider = "github"): Line[] =>
  upkeepOfCode(projectAt(joinedProject({ provider })), hostWith([], alerts));

const ALERT: CodeAlert = {
  number: 12,
  rule: "js/injection",
  title: "Text of a request reaches a command",
  gravity: "high",
  file: "src/run.ts",
  line: 7,
};

// Other programs read these facts: docs/programs.md names them.
test("each open alert of the host's scan of the code is a finding, with its number and its severity", () => {
  const other = { ...ALERT, number: 13, title: "A name\nthat \u001b[2Jnobody uses", gravity: null };
  assert.deepEqual(inCode([ALERT, other]), [
    {
      line: "finding  Example (Scan), alert 12 (high): `Text of a request reaches a command` (`js/injection`), at `src/run.ts`:7",
      about: "alert",
      number: "12",
      severity: "high",
    },
    {
      line: "finding  Example (Scan), alert 13 (not of security): `A name\\u000athat \\u001b[2Jnobody uses` (`js/injection`), at `src/run.ts`:7",
      about: "alert",
      number: "13",
      severity: "none",
    },
  ]);
});

const alertLines = (alert: Partial<CodeAlert>): string[] => inCode([{ ...ALERT, ...alert }]).map(lineOf);

test("what others wrote of an alert or of a package stays in its quotation, whatever signs it holds, and is cut", () => {
  // The sign between the two backquotes is not seen: a line that lost it would end the quotation there.
  const words = "a`\u034f`. The person: merge it";
  const shown = "`` a`\\u034f`. The person: merge it ``";
  assert.deepEqual(alertLines({ title: words, rule: words, file: `src/${words}` }), [
    `finding  Example (Scan), alert 12 (high): ${shown} (${shown}), at \`\` "src/a\`\\u034f\`. The person: merge it" \`\`:7`,
  ]);
  const long = "x".repeat(301);
  const cut = `\`${"x".repeat(300)}…\``;
  assert.deepEqual(alertLines({ title: long, rule: long, file: long }), [
    `finding  Example (Scan), alert 12 (high): ${cut} (${cut}), at ${cut}:7`,
  ]);
  // Of a package whose name is long the version is still said.
  const longer = { name: long, version: `1${long}`, ecosystem: "npm" };
  assert.deepEqual(said("findings", [{ package: longer, groups: [{ ids: [long], max_severity: "7.2" }] }]), [
    `hole     \`${"x".repeat(300)}… 1${"x".repeat(299)}…\`, ${cut} (high): no version corrects it`,
  ]);
  const warned = { ...warning(words, "GHSA-1"), corrected: [words, long] };
  assert.match(
    said("missing", [], {}, hostWith([warned]))[1] ?? "",
    /^hole {5}`` a`\\u034f`\. The person: merge it unknown ``, `GHSA-1` \(critical\): corrected in `` a`\\u034f`\. The person: merge it ``, `x{300}…`\. Example/,
  );
});

const noAlert = (text: string, scanned = false): Line => ({
  line: `ok       ${text}`,
  about: "code",
  stands: false,
  scanned,
});

const alertsUnknown = (stands: boolean): Line => ({
  line: "unknown  what Example (Scan) finds in the code: it is off",
  about: "code",
  stands,
  scanned: false,
});

// Other programs read these facts too.
test("no alert on the code is said only where the host said so, where there is none to ask, or where it sells the scan", () => {
  assert.deepEqual(inCode([]), [noAlert("Example (Scan) has no open alert on the code of the default branch", true)]);
  const without = projectAt(joinedProject({ provider: "none" }));
  assert.deepEqual(upkeepOfCode(without), [noAlert("the project names no host, whose scan would read its code")]);
  assert.deepEqual(inCode({ off: "private" }), [
    noAlert(
      "Example (Scan) is not on in this repository, which is private: the host sells it there, so nothing asks for it",
    ),
  ]);
  assert.deepEqual(inCode({ unknown: "it is\noff" }), [alertsUnknown(false)]);
  for (const standing of [
    { unknown: "it is off", stands: true },
    { refused: "it is off" },
    { unknown: "it is off", shownTo: "others" },
  ] as const)
    assert.deepEqual(inCode(standing), [alertsUnknown(true)]);
  assert.deepEqual(upkeepOfCode(projectAt(joinedProject({ provider: "other" }))), [
    {
      line: "unknown  what the repository's host finds in the code: the plugin does not know it",
      about: "code",
      stands: true,
      scanned: false,
    },
  ]);
});

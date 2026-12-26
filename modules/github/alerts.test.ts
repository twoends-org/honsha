import assert from "node:assert/strict";
import { test } from "node:test";
import { alertsBy } from "./alerts.ts";

const ID = "GHSA-aaaa-bbbb-cccc";

/** An alert in the names that GitHub's documentation gives, of which the question has these printed, on a line of its own. */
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
  // A right that is missing is refused with no word on the scope too, and stays so. A limit of the requests passes.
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

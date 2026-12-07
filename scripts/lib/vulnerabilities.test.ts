import assert from "node:assert/strict";
import { test } from "node:test";
import { acceptedSaid, broughtIn, holeSaid, readHoles, takenBy, type Hole } from "./vulnerabilities.ts";

/** An entry of the database for one package of npm: corrected in a version, or in none. */
function entry(id: string, name: string, fixed?: string): object {
  const events = [{ introduced: "0" }, fixed === undefined ? { last_affected: "9.9.9" } : { fixed }];
  return { id, affected: [{ package: { name, ecosystem: "npm" }, ranges: [{ type: "SEMVER", events }] }] };
}

/** A package of npm as a report names it, with its groups and the entries of the database behind them. */
function packaged(name: string, version: string, groups: object[], vulnerabilities: object[]): object {
  return { package: { name, version, ecosystem: "npm" }, groups, vulnerabilities };
}

const report = (...packages: object[]): string => JSON.stringify({ results: [{ packages }] });

const hole = (given: Partial<Hole>): Hole => ({
  package: "ip",
  ecosystem: "npm",
  version: "2.0.1",
  names: ["GHSA-1"],
  gravity: "high",
  corrected: [],
  ...given,
});

test("a hole is one group of a package: its names, its gravity, and the versions that correct it in that package", () => {
  const printed = report(
    packaged(
      "lodash",
      "4.17.20",
      [{ ids: ["GHSA-1"], aliases: ["CVE-1", "GHSA-1"], max_severity: "7.2" }],
      [
        {
          id: "GHSA-1",
          affected: [
            {
              package: { name: "lodash", ecosystem: "npm" },
              ranges: [{ type: "SEMVER", events: [{ fixed: "4.17.21" }] }],
            },
            {
              package: { name: "lodash-es", ecosystem: "npm" },
              ranges: [{ type: "SEMVER", events: [{ fixed: "5.0.0" }] }],
            },
            {
              package: { name: "lodash", ecosystem: "RubyGems" },
              ranges: [{ type: "ECOSYSTEM", events: [{ fixed: "6.0.0" }] }],
            },
            { package: { name: "lodash", ecosystem: "npm" }, ranges: [{ type: "GIT", events: [{ fixed: "abc123" }] }] },
          ],
        },
      ],
    ),
    packaged("ip", "2.0.1", [{ ids: ["GHSA-2"], aliases: ["CVE-2"], max_severity: "" }], [entry("GHSA-2", "ip")]),
  );
  assert.deepEqual(readHoles(printed), [
    hole({ package: "lodash", version: "4.17.20", names: ["GHSA-1", "CVE-1"], corrected: ["4.17.21"] }),
    hole({ names: ["GHSA-2", "CVE-2"], gravity: "unrated" }),
  ]);
});

test("a group of two entries takes the versions of both, a report without groups gives a hole for each name", () => {
  const grouped = report(
    packaged(
      "ws",
      "7.0.0",
      [{ ids: ["GHSA-1", "PYSEC-1"], aliases: ["CVE-1"], max_severity: "9.8" }],
      [entry("GHSA-1", "ws", "7.4.6"), entry("PYSEC-1", "ws", "8.0.0"), entry("GHSA-9", "ws", "9.0.0")],
    ),
  );
  assert.deepEqual(readHoles(grouped), [
    hole({
      package: "ws",
      version: "7.0.0",
      names: ["GHSA-1", "PYSEC-1", "CVE-1"],
      gravity: "critical",
      corrected: ["7.4.6", "8.0.0"],
    }),
  ]);
  const plain = JSON.stringify({
    results: [
      {
        packages: [
          {
            package: { name: "ip", version: "2.0.1", ecosystem: "npm" },
            vulnerabilities: [{ id: "GHSA-2", aliases: ["CVE-2"] }],
          },
        ],
      },
    ],
  });
  assert.deepEqual(readHoles(plain), [hole({ names: ["GHSA-2", "CVE-2"], gravity: "unrated" })]);
});

test("a package that two files name at one version is one hole, and a report with nothing has none", () => {
  const twice = packaged("ip", "2.0.1", [{ ids: ["GHSA-2"], max_severity: "8.1" }], [entry("GHSA-2", "ip")]);
  const printed = JSON.stringify({ results: [{ packages: [twice] }, { packages: [twice] }] });
  assert.equal(readHoles(printed).length, 1);
  assert.deepEqual(readHoles(JSON.stringify({ results: [] })), []);
  assert.deepEqual(readHoles("{}"), []);
});

test("a change brings in the holes that the project did not hold in that package, at any version and under any name", () => {
  const before = [hole({ names: ["GHSA-1", "CVE-1"], version: "1.0.0" })];
  const same = hole({ names: ["CVE-1"], version: "2.0.1" });
  const other = hole({ names: ["GHSA-7"] });
  const elsewhere = hole({ package: "ip-regex", names: ["GHSA-1"] });
  const anotherEcosystem = hole({ ecosystem: "PyPI", names: ["GHSA-1"] });
  assert.deepEqual(broughtIn(before, [same, other, elsewhere, anotherEcosystem]), [other, elsewhere, anotherEcosystem]);
  assert.deepEqual(broughtIn([], [same]), [same]);
});

test("the person took a hole where the profile names it for that package, under any of its names", () => {
  const accepted = [{ id: "cve-1", package: "ip", accepted: "we keep it" }];
  assert.equal(takenBy(hole({ names: ["GHSA-1", "CVE-1"] }), accepted)?.accepted, "we keep it");
  assert.equal(takenBy(hole({ names: ["GHSA-1"] }), accepted), undefined);
  assert.equal(takenBy(hole({ package: "ip-regex", names: ["CVE-1"] }), accepted), undefined);
});

test("what the person took is said as it stands against a scan: still there, corrected now, gone, or not known", () => {
  const accepted = [
    { id: "GHSA-1", package: "ip", accepted: "we keep it" },
    { id: "CVE-7", package: "ws", accepted: "until the next release" },
  ];
  assert.deepEqual(acceptedSaid(accepted, [hole({}), hole({ version: "1.1.9", corrected: ["2.0.2"] })]), [
    "ip 2.0.1, GHSA-1 (high): no version corrects it. The person: we keep it",
    "ip 1.1.9, GHSA-1 (high): corrected in 2.0.2. The person: we keep it",
    "CVE-7 in ws: the scan does not find it any more, and its entry can leave the profile. The person: until the next release",
  ]);
  assert.deepEqual(acceptedSaid(accepted.slice(0, 1), null), [
    "GHSA-1 in ip: no scan read the dependencies, so nothing is known of it. The person: we keep it",
  ]);
  assert.deepEqual(acceptedSaid([], [hole({})]), []);
});

test("a hole is said in one line, with the versions that correct it or that none does", () => {
  assert.equal(holeSaid(hole({ corrected: ["2.0.2", "3.0.0"] })), "ip 2.0.1, GHSA-1 (high): corrected in 2.0.2, 3.0.0");
  assert.equal(holeSaid(hole({})), "ip 2.0.1, GHSA-1 (high): no version corrects it");
});

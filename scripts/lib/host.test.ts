import assert from "node:assert/strict";
import { test } from "node:test";
import { ALERTS_ELSEWHERE, alertsLine, alertsOf, protectionLine, protectionOf, workflowLine } from "./host.ts";

test("what gh says of the default branch is a protection, and anything else is said not to be known", () => {
  assert.equal(protectionOf({ status: 0, stdout: "true\n", stderr: "" }), "protected");
  assert.equal(protectionOf({ status: 0, stdout: "false\n", stderr: "" }), "open");
  assert.deepEqual(protectionOf({ status: 1, stdout: "", stderr: "gh: Not Found (HTTP 404)\nmore\n" }), {
    unknown: "gh: Not Found (HTTP 404)",
  });
  assert.deepEqual(protectionOf({ status: null, stdout: "", stderr: "" }), { unknown: "it gave no answer" });
});

test("the line says whether the host protects the branch, and what its absence leaves open", () => {
  assert.equal(protectionLine("main", "protected"), "ok       GitHub protects `main`");
  assert.match(protectionLine("main", "open"), /^missing {2}the protection of `main` on GitHub: nothing there stops/);
  assert.equal(
    protectionLine("trunk", { unknown: "gh: Not Found (HTTP 404)" }),
    "unknown  whether GitHub protects `trunk`: gh could not read it (gh: Not Found (HTTP 404))",
  );
});

test("what gh says of the alerts on vulnerable dependencies is on, off, or not known", () => {
  assert.equal(alertsOf({ status: 0, stdout: "", stderr: "" }), "on");
  assert.equal(alertsOf({ status: 1, stdout: "", stderr: "gh: Not Found (HTTP 404)\n" }), "off");
  assert.deepEqual(alertsOf({ status: 1, stdout: "", stderr: "gh: Forbidden (HTTP 403)\nmore\n" }), {
    unknown: "gh: Forbidden (HTTP 403)",
  });
  assert.deepEqual(alertsOf({ status: null, stdout: "", stderr: "" }), { unknown: "it gave no answer" });
});

test("the line says whether the host warns of vulnerable dependencies, and of another host that nothing can ask it", () => {
  assert.equal(alertsLine("on"), "ok       GitHub warns of vulnerable dependencies (Dependabot alerts)");
  assert.match(
    alertsLine("off"),
    /^missing {2}GitHub's alerts on vulnerable dependencies: gh found none for this repository, or its user may not read the repository's settings, and between two assessments nothing else tells of a vulnerability that is found in a dependency the project holds already\. The person turns Dependabot alerts on/,
  );
  assert.equal(
    alertsLine({ unknown: "gh: Forbidden (HTTP 403)" }),
    "unknown  whether GitHub warns of vulnerable dependencies: gh could not read it (gh: Forbidden (HTTP 403))",
  );
  assert.match(
    ALERTS_ELSEWHERE,
    /^unknown {2}whether the repository's host warns of vulnerable dependencies: the plugin can ask GitHub alone, .+ The person sees that the host, or a job that it runs by the clock, does$/,
  );
});

test("a workflow that names one of the project's checks is said to run it, and none is said to be missing", () => {
  const workflow =
    "jobs:\n  check:\n    steps:\n      - run: pnpm install --frozen-lockfile\n      - run: pnpm check\n";
  assert.deepEqual(workflowLine(["pnpm check", "node --test"], [workflow]), [
    "ok       a workflow on GitHub runs `pnpm check`",
  ]);
  assert.match(
    workflowLine(["pnpm test"], [workflow])[0] ?? "",
    /^missing {2}a workflow on GitHub that runs the project's checks: none under `\.github\/workflows\/` names `pnpm test`, so they run on this machine alone$/,
  );
  assert.match(workflowLine(["pnpm test", "pnpm run lint"], [])[0] ?? "", /names `pnpm test` or `pnpm run lint`,/);
  // Where the profile names no check, the line about `verify` says so already.
  assert.deepEqual(workflowLine([], [workflow]), []);
});

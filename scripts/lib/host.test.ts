import assert from "node:assert/strict";
import { test } from "node:test";
import {
  alertsLine,
  alertsOf,
  alertsWhereNotFound,
  elsewhereLines,
  isGitHub,
  isPipeline,
  pipelineLine,
  protectionLine,
  protectionOf,
} from "./host.ts";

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

test("what gh says of the alerts on vulnerable dependencies is on, not found, or not known", () => {
  assert.equal(alertsOf({ status: 0, stdout: "", stderr: "" }), "on");
  assert.equal(alertsOf({ status: 1, stdout: "", stderr: "gh: Not Found (HTTP 404)\n" }), "not found");
  assert.deepEqual(alertsOf({ status: 1, stdout: "", stderr: "gh: Forbidden (HTTP 403)\nmore\n" }), {
    unknown: "gh: Forbidden (HTTP 403)",
  });
  assert.deepEqual(alertsOf({ status: null, stdout: "", stderr: "" }), { unknown: "it gave no answer" });
});

test("where GitHub finds no alerts, whether they are off is known only where gh's user administers the repository", () => {
  assert.equal(alertsWhereNotFound({ status: 0, stdout: "true\n", stderr: "" }), "off");
  assert.equal(alertsWhereNotFound({ status: 0, stdout: "false\n", stderr: "" }), "hidden");
  assert.deepEqual(alertsWhereNotFound({ status: 1, stdout: "", stderr: "gh: Forbidden (HTTP 403)\nmore\n" }), {
    unknown:
      'GitHub answered "not found", and gh could not read whether its user administers the repository: gh: Forbidden (HTTP 403)',
  });
  assert.deepEqual(alertsWhereNotFound({ status: null, stdout: "", stderr: "" }), {
    unknown:
      'GitHub answered "not found", and gh could not read whether its user administers the repository: it gave no answer',
  });
  assert.equal(
    alertsLine("hidden"),
    "unknown  whether GitHub warns of vulnerable dependencies: GitHub answers \"not found\" to a user who does not administer the repository, and gh's user does not: only an administrator reads that setting. The person looks for Dependabot alerts in the repository's settings",
  );
});

test("the line says whether the host warns of vulnerable dependencies, and of another host that nothing can ask it", () => {
  assert.equal(alertsLine("on"), "ok       GitHub warns of vulnerable dependencies (Dependabot alerts)");
  assert.match(
    alertsLine("off"),
    /^missing {2}GitHub's alerts on vulnerable dependencies: they are off for this repository, and between two assessments nothing else tells of a vulnerability that is found in a dependency the project holds already\. The person turns Dependabot alerts on/,
  );
  assert.equal(
    alertsLine({ unknown: "gh: Forbidden (HTTP 403)" }),
    "unknown  whether GitHub warns of vulnerable dependencies: gh could not read it (gh: Forbidden (HTTP 403))",
  );
  const [protection = "", alerts = ""] = elsewhereLines("trunk");
  assert.match(
    protection,
    /^unknown {2}whether the repository's host protects `trunk`: the plugin can ask GitHub alone, .+ The person sees that the host has a rule for the branch$/,
  );
  assert.match(
    alerts,
    /^unknown {2}whether the repository's host warns of vulnerable dependencies: the plugin can ask GitHub alone, .+ The person sees that the host, or a job that it runs by the clock, does$/,
  );
});

test("a pipeline that names one of the project's checks is said to run it, and none is said to be missing", () => {
  const pipeline =
    "jobs:\n  check:\n    steps:\n      - run: pnpm install --frozen-lockfile\n      - run: pnpm check\n";
  assert.deepEqual(pipelineLine(["pnpm check", "node --test"], [pipeline], []), [
    "ok       a pipeline of the repository runs `pnpm check`",
  ]);
  assert.equal(
    pipelineLine(["pnpm test", "pnpm run lint"], [pipeline], [])[0],
    "missing  a pipeline on the host that runs the project's checks: none of the repository's names `pnpm test` or `pnpm run lint`, so they run on this machine alone",
  );
  assert.equal(
    pipelineLine(["mvn verify"], [], [])[0],
    "missing  a pipeline on the host that runs the project's checks: the repository holds none that the plugin knows, so they run on this machine alone",
  );
  // Where the profile names no check, the line about `verify` says so already.
  assert.deepEqual(pipelineLine([], [pipeline], []), []);
});

const unknown = (name: string): string =>
  `unknown  whether ${name} runs the project's checks: git tracks it, and the working folder does not hold it`;

test("a pipeline that git tracks and the working folder lacks is said not to be known, and keeps any from being missing", () => {
  const pipeline = "check:\n  script:\n    - mvn verify\n";
  assert.deepEqual(pipelineLine(["mvn verify"], [pipeline], [".github/workflows/check.yml"]), [
    "ok       a pipeline of the repository runs `mvn verify`",
    unknown(".github/workflows/check.yml"),
  ]);
  // The one that was not read may run the checks, so no pipeline is said to be missing, whatever the others run.
  assert.deepEqual(pipelineLine(["mvn verify"], [], [".github/workflows/check.yml", "Jenkinsfile"]), [
    unknown(".github/workflows/check.yml"),
    unknown("Jenkinsfile"),
  ]);
  assert.deepEqual(pipelineLine(["mvn verify"], ["jobs: {}\n"], [".gitlab-ci.yml"]), [unknown(".gitlab-ci.yml")]);
  assert.deepEqual(pipelineLine([], [pipeline], [".github/workflows/check.yml"]), []);
});

test("a pipeline is known on whatever host runs it, and what is not one is not read as one", () => {
  for (const path of [
    ".github/workflows/check.yml",
    ".gitlab-ci.yml",
    ".gitlab/ci/build.yaml",
    "azure-pipelines.yml",
    "build/azure-pipelines.release.yml",
    "bitbucket-pipelines.yml",
    ".circleci/config.yml",
    "Jenkinsfile",
    ".gitea/workflows/check.yaml",
  ]) {
    assert.equal(isPipeline(path), true, path);
  }
  for (const path of [".github/CODEOWNERS", "docs/Jenkinsfile.md", "src/pipeline.yml", ".gitignore"]) {
    assert.equal(isPipeline(path), false, path);
  }
});

test("a remote of GitHub is known by its host, an Enterprise server's among them", () => {
  for (const address of [
    "git@github.com:example/example.git",
    "https://github.com/example/example.git",
    "https://someone@github.example.com/team/project.git",
    "ssh://git@github.example.com:2222/team/project.git",
    "git@example.ghe.com:team/project.git",
  ]) {
    assert.equal(isGitHub(address), true, address);
  }
  for (const address of [
    "git@gitlab.com:example/github.com.git",
    "https://dev.azure.com/example/github/_git/project",
    "https://bitbucket.org/example/project.git",
    "https://notgithub.example.com/team/project.git",
    "../github.com/project",
  ]) {
    assert.equal(isGitHub(address), false, address);
  }
});

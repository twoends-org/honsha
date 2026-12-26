import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "../../base/programs.ts";
import type { Host, NotDone, Setting } from "../../base/module.ts";
import { isolateGit, joinedProject } from "../../base/testing.ts";
import { shellRefusal } from "../guards/shell.ts";
import { applyLine, applySettings, showSettings } from "./host-settings.ts";

isolateGit();

type Is = "yes" | "no" | NotDone;
type Name = "squash" | "deletion" | "history" | "pullRequest" | "warnings";

/**
 * A host whose settings are as given, and yes elsewhere. A write makes one so, unless `writes` says what it answers, that
 * it does nothing, or that the setting cannot be read after it.
 */
function hostWith(given: Partial<Record<Name, Is>>, writes: Partial<Record<Name, NotDone | "nothing" | "lost">> = {}) {
  const written: string[] = [];
  const limits: (number | undefined)[] = [];
  const setting = (name: Name): Setting => {
    let is = given[name] ?? "yes";
    return {
      read: () => is,
      write() {
        written.push(name);
        const answer = writes[name];
        if (answer === undefined) is = "yes";
        if (answer === "lost") is = { unknown: "HTTP 502" };
        return typeof answer === "object" ? answer : null;
      },
    };
  };
  const host: Host = {
    label: "Example",
    warnings: "Alerts",
    holds: () => false,
    propose: () => [],
    asked: (_, seconds) => {
      limits.push(seconds);
      return {
        readers: () => "some",
        settings: () => ({
          squash: setting("squash"),
          deletion: setting("deletion"),
          history: setting("history"),
          pullRequest: setting("pullRequest"),
          warnings: setting("warnings"),
        }),
      };
    },
  };
  return { written, limits, hostFor: () => host };
}

/** What a command says, each line of a setting after a word of the doctor's, and the error that it ends with. */
function said(run: typeof showSettings, project: string, hostFor: () => Host): { lines: string[]; error: string } {
  const lines: string[] = [];
  try {
    run(project, (line) => lines.push(line), hostFor);
  } catch (error) {
    return { lines, error: (error as Error).message };
  }
  return { lines, error: "" };
}

const words = (lines: string[]): string[] => lines.map((line) => line.split(" ")[0] ?? "");

test("each setting is a line, and where none differs nothing is asked of the person", () => {
  const { hostFor, written } = hostWith({});
  const { lines } = said(showSettings, joinedProject(), hostFor);
  assert.deepEqual(words(lines), ["ok", "ok", "ok", "ok", "ok"]);
  assert.match(lines[0] ?? "", /^ok {7}on Example: the merge by a squash alone/);
  // A host does not say of a branch's rules whom they let pass: the lines of the two that are such rules tell it.
  const unseen = lines.map((line) => line.endsWith(". Whom a rule there lets pass is not seen"));
  assert.deepEqual(unseen, [false, false, true, true, false]);
  assert.deepEqual(written, []);
});

test("a pull request is wanted only where the workflow is on", () => {
  const { hostFor } = hostWith({ pullRequest: "no" });
  const wanted = /^missing {2}on Example: the rule that a change goes into `main` by a pull request alone/m;
  assert.match(said(showSettings, joinedProject(), hostFor).lines.join("\n"), wanted);
  const without = said(showSettings, joinedProject({ modulesOff: ["flow"] }), hostFor).lines;
  assert.deepEqual(words(without), ["ok", "ok", "ok", "ok"]);
});

test("where one differs the person is given the line that puts it right, and nothing is written", () => {
  const { hostFor, written } = hostWith({ history: "no", warnings: { unknown: "HTTP 500" } });
  const { lines } = said(showSettings, joinedProject(), hostFor);
  const text = lines.join("\n");
  assert.match(text, /^missing {2}on Example: the protection of `main` from being deleted or rewritten\. Without it /m);
  assert.match(
    text,
    /^unknown {2}whether Example has the warnings of vulnerable dependencies \(Alerts\): it could not be read \(HTTP 500\)$/m,
  );
  assert.match(text, /\n\nOne of them can be put right, by the person alone: no session does it\.\n/);
  assert.equal(lines.at(-1), `  ${applyLine()}`);
  assert.deepEqual(written, []);
});

test("the line names Node.js and the plugin by their whole paths, as the shell of the system runs them, and the guard knows it", () => {
  const form = /^(& )?"([^"\\]+)" "([^"\\]+\/base\/start\.mjs)" cli host apply$/;
  const [, , node = "", script = ""] = form.exec(applyLine()) ?? [];
  assert.match(spawnSync(node, [script, "cli", "help"], { encoding: "utf8" }).stdout, /honsha host apply/);
  // A bare name would be looked for in the project's folder by cmd, which refuses a line that begins with `&`.
  assert.match(
    applyLine("win32", "C:\\Program Files\\nodejs\\node.exe"),
    /^& "C:\/Program Files\/nodejs\/node\.exe" "/,
  );
  assert.match(applyLine("linux", "/usr/bin/node"), /^"\/usr\/bin\/node" "/);
  for (const [line, powershell] of [
    [applyLine("win32", "C:\\Program Files\\nodejs\\node.exe"), true],
    [applyLine("linux", "/usr/bin/node"), false],
  ] as const)
    assert.match(
      shellRefusal({ line, branch: "x", defaultBranch: "main", powershell }) ?? "",
      /the person's alone/,
      line,
    );
});

const PLAN = { refused: "Upgrade to have it" };

test("only what differs is written, and what the host does not offer is said and stops nothing", () => {
  const { hostFor, written } = hostWith({ squash: PLAN, deletion: "no", history: "no" }, { history: PLAN });
  const { lines, error } = said(applySettings, joinedProject(), hostFor);
  assert.deepEqual(written, ["deletion", "history"]);
  assert.deepEqual(words(lines), ["missing", "ok", "missing", "ok", "ok"]);
  assert.match(lines[1] ?? "", /, set now$/);
  for (const line of [lines[0], lines[2]])
    assert.match(line ?? "", /, which it does not offer to this repository \(Upgrade to have it\)\. Without it /);
  assert.equal(error, "");
});

test("one that could not be read or set is said, does not stop the next, and ends the command with an error", () => {
  const { hostFor, written } = hostWith(
    { squash: { unknown: "HTTP 500" }, deletion: "no", history: "no", warnings: "no" },
    { deletion: { unknown: "HTTP 403" }, history: "nothing" },
  );
  const { lines, error } = said(applySettings, joinedProject(), hostFor);
  // What cannot be read is not written: whether it differs is not known.
  assert.deepEqual(written, ["deletion", "history", "warnings"]);
  assert.deepEqual(words(lines), ["unknown", "missing", "missing", "ok", "ok"]);
  assert.match(lines[1] ?? "", /\(it did not say yes to the change: HTTP 403\)/);
  assert.match(lines[2] ?? "", /\(it took the change, and still says that it is not so\)/);
  assert.match(error, /^3 of 5 settings could not be read or set/);
});

test("what could not be read again after a write is said with why", () => {
  const { hostFor } = hostWith({ deletion: "no" }, { deletion: "lost" });
  const { lines, error } = said(applySettings, joinedProject(), hostFor);
  assert.match(
    lines[1] ?? "",
    /^unknown {2}whether Example has .+ now \(it took the change, and it could not be read again: HTTP 502\)$/,
  );
  assert.match(error, /^1 of 5 settings/);
});

test("what is written and read again is given more time than what is only shown", () => {
  const { hostFor, limits } = hostWith({});
  said(showSettings, joinedProject(), hostFor);
  said(applySettings, joinedProject(), hostFor);
  assert.deepEqual(limits, [undefined, 60]);
});

test("of a host that the plugin does not know both commands say so, and ask nothing", () => {
  for (const run of [showSettings, applySettings])
    assert.throws(
      () => run(joinedProject({ provider: "other" }), () => {}),
      /knows no settings of this repository's host/,
    );
});

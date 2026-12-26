import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "../../base/programs.ts";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import type { Host, NotDone, Setting, Unknown } from "../../base/module.ts";
import { projectAt, sharedStateFolder } from "../../base/project.ts";
import { isolateGit, joinedProject, temporaryFolder } from "../../base/testing.ts";
import { shellRefusal } from "../guards/shell.ts";
import { hostLines, projectLines } from "./host-lines.ts";
import { applyLine, applySettings, showSettings } from "./host-settings.ts";

isolateGit();

type Is = "yes" | "no" | NotDone;
type Name = "squash" | "deletion" | "history" | "pullRequest" | "warnings";

/**
 * A host whose settings are as given, and yes elsewhere. A write makes one so, unless `writes` says what it answers, that
 * it does nothing, or that the setting cannot be read after it. `passing` is whom the protection of the history lets pass,
 * by what was written until then.
 */
function hostWith(
  given: Partial<Record<Name, Is>>,
  writes: Partial<Record<Name, NotDone | "nothing" | "lost">> = {},
  passing: string[] | Unknown | ((written: string[]) => string[]) = [],
) {
  const written: string[] = [];
  const limits: (number | undefined)[] = [];
  /** Each read and each write, in their order. */
  const calls: string[] = [];
  const setting = (name: Name): Setting => {
    let is = given[name] ?? "yes";
    return {
      read() {
        calls.push(`read ${name}`);
        return is;
      },
      write() {
        calls.push(`write ${name}`);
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
          history: {
            ...setting("history"),
            passing: () => (typeof passing === "function" ? passing(written) : passing),
          },
          pullRequest: { ...setting("pullRequest"), passing: () => [] },
          warnings: setting("warnings"),
        }),
      };
    },
  };
  return { written, limits, calls, hostFor: () => host };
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
  // Of the two that are rules of the branch it says whom they let pass.
  const nobody = lines.map((line) => line.endsWith(". It lets nobody pass"));
  assert.deepEqual(nobody, [false, false, true, true, false]);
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

const HIDDEN: Unknown = { unknown: "only an administrator is shown it", shownTo: "administrators" };
const ADMINISTRATORS = "whoever administers the repository";
const PROTECTION = /the protection of `main` from being deleted or rewritten/;
const lineOf = (lines: string[], what: RegExp): string => lines.find((line) => what.test(line)) ?? "";

test("a rule that lets someone pass is wrong and says whom, and neither command takes them out", () => {
  const { hostFor, written } = hostWith({}, {}, [ADMINISTRATORS, "an app of number 7"]);
  const wrong =
    /^wrong {4}on Example: the protection .+\. It lets pass whoever administers the repository, an app of number 7\. The person alone takes them out, in the repository's settings there$/;
  for (const run of [showSettings, applySettings]) {
    const { lines, error } = said(run, joinedProject(), hostFor);
    assert.match(lineOf(lines, PROTECTION), wrong);
    assert.equal(error, "");
  }
  assert.deepEqual(written, []);
});

/** What the person's run saw on a day, and then the project's lines for an account that the host shows less to. */
function seenOn(project: string, host: ReturnType<typeof hostWith>, day: string): void {
  applySettings(project, () => {}, host.hostFor, day);
}

test("what the host shows to an administrator alone is told by what the person's run saw, with its day", () => {
  const project = joinedProject();
  const session = hostWith({ warnings: HIDDEN }, {}, HIDDEN);

  const before = said(showSettings, project, session.hostFor).lines;
  assert.match(
    lineOf(before, PROTECTION),
    /^unknown {2}whom Example lets pass the protection .+, which is there: it could not be read \(only an administrator is shown it\)$/,
  );
  assert.match(lineOf(before, /Alerts/), /^unknown /);
  assert.match(
    before.join("\n"),
    /\n\nOf 2 of them the host shows something to whoever administers the repository alone: .+ then goes back to the one that the sessions work as\. /,
  );
  assert.equal(before.at(-1), `  ${applyLine()}`);

  seenOn(project, hostWith({}, {}, [ADMINISTRATORS]), "2026-12-26");
  const after = said(showSettings, project, session.hostFor).lines;
  const saw = "as the person's `honsha host apply` saw on 2026-12-26";
  assert.ok(lineOf(after, PROTECTION).startsWith("wrong "));
  assert.ok(lineOf(after, PROTECTION).includes(`It lets pass ${ADMINISTRATORS}, ${saw}. `));
  assert.equal(
    lineOf(after, /Alerts/),
    `ok       on Example: the warnings of vulnerable dependencies (Alerts), ${saw}`,
  );
  // Nothing is left to ask of the person's account.
  assert.equal(after.length, 5);

  // A run of theirs that is shown as little as a session takes nothing of it away, and one that sees more writes it anew.
  seenOnFailing(project, session, "2026-12-27");
  assert.deepEqual(said(showSettings, project, session.hostFor).lines, after);
  seenOn(project, hostWith({}), "2026-12-28");
  assert.match(
    lineOf(said(showSettings, project, session.hostFor).lines, PROTECTION),
    /^ok .+\. It lets nobody pass, as .+ saw on 2026-12-28$/,
  );
  // What is no more so is forgotten.
  seenOnFailing(project, hostWith({ warnings: "no" }, { warnings: "nothing" }), "2026-12-29");
  assert.match(lineOf(said(showSettings, project, session.hostFor).lines, /Alerts/), /^unknown /);
});

test("a list that the person's run is not shown either is not asked of them again", () => {
  const project = joinedProject();
  const withheld: Unknown = { unknown: "the organisation keeps it", shownTo: "others" };
  // Nothing is left to try, and the run ends with no error.
  seenOn(project, hostWith({}, {}, withheld), "2026-12-26");
  for (const session of [hostWith({}, {}, HIDDEN), hostWith({ history: HIDDEN })]) {
    const { lines } = said(showSettings, project, session.hostFor);
    assert.match(
      lineOf(lines, PROTECTION),
      /^unknown {2}whom Example lets pass .+ \(the person's `honsha host apply` was not shown it on 2026-12-26 either\)$/,
    );
    assert.equal(lines.length, 5);
  }
  // What a later run is not shown takes nothing from what one saw, and a session that administers no more is told it too.
  seenOn(project, hostWith({}), "2026-12-27");
  seenOn(project, hostWith({}, {}, withheld), "2026-12-28");
  for (const session of [hostWith({ history: HIDDEN }), hostWith({}, {}, withheld)]) {
    const { lines } = said(showSettings, project, session.hostFor);
    assert.match(lineOf(lines, PROTECTION), /^ok .+\. It lets nobody pass, as .+ saw on 2026-12-27$/);
  }
});

test("what the host answers to nobody is not told from what was seen of another rule, and the next run forgets that", () => {
  const project = joinedProject();
  seenOn(project, hostWith({}), "2026-12-26");
  const unsaid: Unknown = { unknown: "look in its settings", shownTo: "nobody" };
  const now = (host: ReturnType<typeof hostWith>) =>
    lineOf(said(showSettings, project, host.hostFor).lines, PROTECTION);
  assert.match(now(hostWith({}, {}, unsaid)), /^unknown .+\(look in its settings\)$/);
  // Nothing is left to try, and the run ends with no error.
  seenOn(project, hostWith({}, {}, unsaid), "2026-12-27");
  assert.match(now(hostWith({}, {}, HIDDEN)), /^unknown .+ was not shown it on 2026-12-27 either\)$/);
});

test("a host that fails on the list is said to have failed, whatever was seen, and the person's run is asked for again", () => {
  const project = joinedProject();
  const fault: Unknown = { unknown: "HTTP 500" };
  seenOnFailing(project, hostWith({}, {}, fault), "2026-12-26");
  const shown = (passing: Unknown) => said(showSettings, project, hostWith({}, {}, passing).hostFor).lines;
  assert.match(lineOf(shown(HIDDEN), PROTECTION), /^unknown .+\(only an administrator is shown it\)$/);
  assert.equal(shown(HIDDEN).at(-1), `  ${applyLine()}`);
  seenOn(project, hostWith({}), "2026-12-27");
  assert.match(lineOf(shown(HIDDEN), PROTECTION), /^ok .+ saw on 2026-12-27$/);
  assert.match(lineOf(shown(fault), PROTECTION), /^unknown .+\(HTTP 500\)$/);
});

test("each setting is read again before the next is written, so that the host has said what it took", () => {
  const { hostFor, calls } = hostWith({ deletion: "no", history: "no", warnings: "no" });
  said(applySettings, joinedProject(), hostFor);
  const afterWrites = calls.flatMap((call, at) => (call.startsWith("write ") ? [[call, calls[at + 1]]] : []));
  assert.deepEqual(afterWrites, [
    ["write deletion", "read deletion"],
    ["write history", "read history"],
    ["write warnings", "read warnings"],
  ]);
});

test("a rule is said and noted as it stands once every other is written", () => {
  const project = joinedProject();
  const { hostFor } = hostWith({ warnings: "no" }, {}, (written) => (written.length === 0 ? [ADMINISTRATORS] : []));
  assert.match(lineOf(said(applySettings, project, hostFor).lines, PROTECTION), /^ok .+\. It lets nobody pass$/);
  const { lines } = said(showSettings, project, hostWith({}, {}, HIDDEN).hostFor);
  assert.match(lineOf(lines, PROTECTION), /^ok .+\. It lets nobody pass, as /);
});

/** A run that ends with an error, since a setting could not be read or set. */
function seenOnFailing(project: string, host: ReturnType<typeof hostWith>, day: string): void {
  assert.throws(() => seenOn(project, host, day), /could not be read or set/);
}

test("the doctor says of what differs and of what is hidden that `honsha host` gives the person their line", () => {
  const { hostFor } = hostWith({ deletion: "no", warnings: HIDDEN }, {}, HIDDEN);
  const lines = hostLines(hostFor(), projectAt(joinedProject()));
  // A line that opens with `ok` names nothing to do: programs read it so.
  assert.deepEqual(
    lines.filter((line) => line.startsWith("ok ") && line.includes("gives the person")),
    [],
  );
  const gives = lines.map((line) => / `honsha host` gives the person the line that (.+)$/.exec(line)?.[1] ?? null);
  assert.deepEqual(gives, [null, "sets it", "notes it for the sessions", null, "notes it for the sessions", null]);
});

test("what an account is shown now counts before what was seen, and a fault of the host is no hiding", () => {
  const project = joinedProject();
  seenOn(project, hostWith({}), "2026-12-26");
  const { lines } = said(showSettings, project, hostWith({ history: "no", warnings: { unknown: "HTTP 500" } }).hostFor);
  assert.match(lineOf(lines, PROTECTION), /^missing /);
  assert.match(lineOf(lines, /Alerts/), /^unknown .+\(HTTP 500\)$/);
});

/** The line of the warnings for an account that the host hides them from. */
const alertsIn = (project: string): string =>
  lineOf(said(showSettings, project, hostWith({ warnings: HIDDEN }).hostFor).lines, /Alerts/);

const recordOf = (project: string): string => join(sharedStateFolder(project), "host-seen.json");

test("what was seen is of one origin and one branch, and of no other, and names neither", () => {
  const project = joinedProject();
  const address = "https://user:secret@example.com/a/b.git";
  mustGit(project, "remote", "add", "origin", address);
  seenOn(project, hostWith({}), "2026-12-26");
  assert.doesNotMatch(readFileSync(recordOf(project), "utf8"), /secret|example\.com/);
  assert.match(alertsIn(project), /^ok /);
  mustGit(project, "remote", "set-url", "origin", "https://example.com/a/other.git");
  assert.match(alertsIn(project), /^unknown /);
  mustGit(project, "remote", "set-url", "origin", address);
  assert.match(alertsIn(project), /^ok /);
  const profile = join(project, "honsha.json");
  const held = JSON.parse(readFileSync(profile, "utf8")) as object;
  writeFileSync(profile, JSON.stringify({ ...held, defaultBranch: "trunk" }));
  assert.match(alertsIn(project), /^unknown /);
});

test("what was seen in one worktree is said in every other of the clone", () => {
  const project = joinedProject();
  const worktree = join(temporaryFolder(), "tree");
  mustGit(project, "worktree", "add", "--quiet", "-b", "work/0001-a", worktree);
  seenOn(worktree, hostWith({}), "2026-12-26");
  assert.match(alertsIn(project), /^ok .+ saw on 2026-12-26$/);
});

test("a record that the file system refuses is said with the way out, and what the run sets is set all the same", () => {
  const project = joinedProject();
  mkdirSync(recordOf(project), { recursive: true });
  const shown = said(showSettings, project, hostWith({}).hostFor).lines.at(-1) ?? "";
  assert.match(
    shown,
    /^wrong {4}what was seen .+host-seen\.json cannot be read: .+\. Take it away: the person's next `honsha host apply` writes it anew$/,
  );
  const host = hostWith({ deletion: "no" });
  const { lines, error } = said(applySettings, project, host.hostFor);
  assert.equal(error, "");
  assert.deepEqual(host.written, ["deletion"]);
  assert.match(
    lines.at(-1) ?? "",
    /^wrong {4}what was seen .+host-seen\.json cannot be written: .+\. Take it away, and run this again$/,
  );
  rmSync(recordOf(project), { recursive: true });
  seenOn(project, hostWith({}), "2026-12-26");
  assert.match(alertsIn(project), /^ok /);
});

test("a record that cannot be read is said, stops nothing, and the next run writes it anew", () => {
  const project = joinedProject({ provider: "github" });
  const file = recordOf(project);
  seenOn(project, hostWith({}), "2026-12-26");
  for (const broken of [
    "{",
    '{"of": "x"}',
    '{"of": "x", "seen": {"warnings": {"day": "2026-02-31"}}}',
    '{"of": "x", "seen": {"history": {"day": "2026-12-26", "passing": ["a\\nok  b"]}}}',
  ]) {
    writeFileSync(file, broken);
    const { lines } = said(showSettings, project, hostWith({}).hostFor);
    assert.match(
      lines.at(-1) ?? "",
      /^wrong {4}what was seen of the host's settings: .+host-seen\.json .+\. The person's next `honsha host apply` writes it anew$/,
      broken,
    );
  }
  assert.match(projectLines(projectAt(project)).join("\n"), /^wrong {4}what was seen of the host's settings: /m);
  seenOn(project, hostWith({}), "2026-12-27");
  assert.equal(said(showSettings, project, hostWith({}).hostFor).lines.length, 5);
});

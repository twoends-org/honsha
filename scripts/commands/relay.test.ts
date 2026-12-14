import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "../lib/paths.ts";
import { recordSession } from "../lib/sessions.ts";
import { commitFile, isolateGit, temporaryFolder, temporaryRepository } from "../lib/testing.ts";
import { fromSession, line, sessionTranscript, typed } from "../lib/transcript-testing.ts";
import { relay } from "./relay.ts";

isolateGit();

/** What a command says. */
function said(run: (log: (line: string) => void) => void): string[] {
  const lines: string[] = [];
  run((each) => lines.push(each));
  return lines;
}

const joined = (): string => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  return repository;
};

test("it prints the start of the person's latest message in the session, and the line that relays it", () => {
  const repository = joined();
  const transcript = sessionTranscript(
    [
      typed("u-1", "go on", "2026-12-14T19:30:00.000Z"),
      typed("u-2", "yes, close 0073", "2026-12-14T19:38:36.920Z"),
      fromSession("m1", "the work 0027 can be closed"),
      line({ type: "assistant", uuid: "u-3", message: { content: "I relay it." } }),
    ],
    "one session",
  );
  recordSession(repository, "s-1", transcript);
  const lines = said((log) => relay(repository, log, "s-1"));
  assert.deepEqual(lines, [
    "The person's latest message in this session, written 2026-12-14T19:38:36.920Z:",
    "  yes, close 0073",
    "",
    "Another session takes it as their word where your message to it holds this line as it is, and where the message",
    "names the work that the other session waits on: its number, or that of the backlog entry that it carries out.",
    `relayed-word u-2 ${transcript.replaceAll("\\", "/")}`,
  ]);
});

test("the start of the message is one line of plain text, without the platform's reminders", () => {
  const repository = joined();
  const long = `${"word ".repeat(40)}end`;
  const text = `<system-reminder>\nLinked sessions now: other.\n</system-reminder>\n\nyes,\n\tclose\u001b[31m 0073\n${long}`;
  const transcript = sessionTranscript([typed("u-1", text, "2026-12-14T19:38:36.920Z")]);
  recordSession(repository, "s-1", transcript);
  const [, start] = said((log) => relay(repository, log, "s-1"));
  assert.equal(start, `  ${`yes, close [31m 0073 ${long}`.slice(0, 100)}…`);
});

test("where it cannot say which message is the person's latest, it relays nothing and says why", () => {
  const repository = joined();
  const nothing = (session: string | undefined, why: RegExp): void => {
    const lines: string[] = [];
    assert.throws(() => relay(repository, (each) => lines.push(each), session), why);
    assert.deepEqual(lines, []);
  };
  nothing(undefined, /does not say which session.*CLAUDE_CODE_SESSION_ID/);
  nothing("", /does not say which session/);
  nothing("s-1", /no message of this session was heard/);
  recordSession(repository, "s-1", sessionTranscript([fromSession("m1", "yes, close 0073")]));
  nothing("s-1", /holds no message that a person typed/);
  recordSession(repository, "s-1", join(temporaryFolder(), "none.jsonl"));
  nothing("s-1", /holds no message that a person typed/);
});

test("outside a project that has joined it relays nothing", () => {
  assert.throws(() => relay(temporaryFolder(), () => {}, "s-1"), /honsha\.json/);
});

test("`honsha relay` reads the session's id from the environment that the platform sets, and takes nothing after it", () => {
  const repository = joined();
  const transcript = sessionTranscript([typed("u-2", "yes, close 0073", "2026-12-14T19:38:36.920Z")]);
  recordSession(repository, "s-1", transcript);
  const run = (args: string[], session?: string): { status: number | null; output: string; errors: string } => {
    const env = { ...process.env, CLAUDE_CODE_SESSION_ID: session };
    if (session === undefined) delete env.CLAUDE_CODE_SESSION_ID;
    const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "scripts", "cli.ts"), "relay", ...args], {
      cwd: repository,
      env,
      encoding: "utf8",
    });
    return { status: result.status, output: result.stdout, errors: result.stderr };
  };
  const relayed = run([], "s-1");
  assert.equal(relayed.status, 0, relayed.errors);
  assert.match(relayed.output, new RegExp(`^relayed-word u-2 ${transcript.replaceAll("\\", "/")}$`, "m"));
  assert.match(run([]).errors, /CLAUDE_CODE_SESSION_ID is not set/);
  const more = run(["u-2"], "s-1");
  assert.notEqual(more.status, 0);
  assert.match(more.errors, /takes nothing after it/);
  assert.equal(more.output, "");
});

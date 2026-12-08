import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "./lib/paths.ts";
import { answeredOn, awaitWord, countFailedAlone, failedAlone, noteScheduled } from "./lib/project.ts";
import { commitFile, isolateGit, mustGit, temporaryFolder, temporaryRepository } from "./lib/testing.ts";

isolateGit();

/** Starts the hook as the platform does when the person sends a message. */
function prompt(input: string): { status: number | null; output: string; errors: string } {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "scripts", "hook-prompt.ts")], {
    input,
    encoding: "utf8",
  });
  return { status: result.status, output: result.stdout, errors: result.stderr };
}

/** Starts the hook of the tools by which a session schedules a message for itself, as the platform does before the call. */
function schedule(input: string, started = ""): { status: number | null; output: string; errors: string } {
  const result = spawnSync(process.execPath, [join(PLUGIN_ROOT, "scripts", "hook-schedule.ts")], {
    input,
    encoding: "utf8",
    // The folder that the session was started in, which the platform names to every hook.
    env: { ...process.env, CLAUDE_PROJECT_DIR: started },
  });
  return { status: result.status, output: result.stdout, errors: result.stderr };
}

const from = (folder: string): string => JSON.stringify({ cwd: folder, prompt: "go on" });

const daysAgo = (days: number): Date => new Date(Date.now() - days * 86_400_000);

/** What the hook of a scheduled message receives when a session schedules a wake with this prompt. */
const wake = (folder: string, text: string, tool = "ScheduleWakeup"): string =>
  JSON.stringify({ cwd: folder, session_id: "one", tool_name: tool, tool_input: { prompt: text } });

test("the person's message sets the failed rounds back to none, from any folder of the project, and adds nothing to it", () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  mkdirSync(join(repository, "src"));
  countFailedAlone(repository);
  countFailedAlone(repository);
  assert.equal(countFailedAlone(repository), 3);

  assert.deepEqual(prompt(from(join(repository, "src"))), { status: 0, output: "", errors: "" });
  assert.equal(failedAlone(repository), 0);
  assert.deepEqual(prompt(from(repository)), { status: 0, output: "", errors: "" });
});

test("the person's message is their word on the commit that waited for it, and the platform's own is not", () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  const head = mustGit(repository, "rev-parse", "HEAD");
  // A message that comes before a commit waits is a word on nothing.
  prompt(from(repository));
  assert.equal(answeredOn(repository, head), false);

  awaitWord(repository, head);
  prompt(JSON.stringify({ cwd: repository, prompt: "<task-notification>done</task-notification>" }));
  assert.equal(answeredOn(repository, head), false);
  prompt(from(repository));
  assert.equal(answeredOn(repository, head), true);
  assert.equal(answeredOn(repository, "0".repeat(40)), false);
  // What they answered stands while they write of other things.
  prompt(from(repository));
  assert.equal(answeredOn(repository, head), true);
});

test("a message of the platform's, as the notice that the session's own agent has finished, is not the person's", () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  countFailedAlone(repository);
  const notice = "<task-notification>\n<task-id>a1</task-id>\n<status>completed</status>\n</task-notification>";
  // A message that another session sends opens with a tag that has attributes.
  const other =
    '<cross-session-message from="uds:\\\\.\\pipe\\cc-msg-1" from-name="other" from-mode="prompting">\ngo on\n</cross-session-message>';
  // Whatever the platform's next tag is named, and behind a character that does not show.
  const others = ['<a_b c="1">x</a_b>', "<!-- x -->", "</task-notification>", `\u200B${notice}`, "< x"];
  const hidden = [0x2060, 0x180e].map((code) => `${String.fromCodePoint(code)}${notice}`);
  const tagged = [notice, `\n ${notice}`, "<side-sessions-event>x</side-sessions-event>", other];
  const texts = [...tagged, ...others, ...hidden, undefined];
  for (const text of texts) {
    const said = prompt(JSON.stringify({ cwd: repository, prompt: text }));
    assert.deepEqual(said, { status: 0, output: "", errors: "" });
    assert.equal(failedAlone(repository), 1, String(text));
  }
  // What the person writes counts whatever it holds further on.
  for (const text of ["go on: the <task-notification> was wrong", "a < b, so go on"]) {
    countFailedAlone(repository);
    prompt(JSON.stringify({ cwd: repository, prompt: text }));
    assert.equal(failedAlone(repository), 0, text);
  }
});

test("a message that the session scheduled for itself is not the person's", () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  mkdirSync(join(repository, "src"));
  const head = mustGit(repository, "rev-parse", "HEAD");
  awaitWord(repository, head);
  countFailedAlone(repository);
  const sent = (session: string, text: string): void => {
    const said = prompt(JSON.stringify({ cwd: repository, session_id: session, prompt: text }));
    assert.deepEqual(said, { status: 0, output: "", errors: "" });
  };

  // A wake that the session asks for, and a prompt that it gives the platform to send it at a time.
  const once = {
    tool_name: "ScheduleWakeup",
    tool_input: { delaySeconds: 60, prompt: "continue please", reason: "x" },
  };
  const cron = { tool_name: "CronCreate", tool_input: { cron: "* * * * *", prompt: "go on\n" } };
  for (const call of [once, cron]) {
    const noted = schedule(JSON.stringify({ cwd: join(repository, "src"), session_id: "one", ...call }));
    assert.deepEqual(noted, { status: 0, output: "", errors: "" });
  }
  // The words count, not the space between them, nor a session's name: a wake may reach a session under another.
  for (const text of ["continue please", "  continue\r\n please\u200B\n", "go on"]) {
    for (const session of ["one", "two"]) {
      sent(session, text);
      assert.equal(failedAlone(repository), 1, text);
      assert.equal(answeredOn(repository, head), false, text);
    }
  }

  // Other words are the person's.
  sent("one", "go on, and close it");
  assert.equal(failedAlone(repository), 0);
  assert.equal(answeredOn(repository, head), true);
});

test("no number of scheduled messages makes one of them the person's, nor do those scheduled at once", async () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  countFailedAlone(repository);
  const call = (text: string): string =>
    JSON.stringify({ cwd: repository, session_id: "one", tool_name: "CronCreate", tool_input: { prompt: text } });
  schedule(call("the first"));
  for (let count = 0; count < 60; count += 1) noteScheduled(repository, `another ${count}`);

  // Twelve calls of one message of the session's, whose hooks the platform may start together.
  const together = Array.from({ length: 12 }, (_, count) => `together ${count}`);
  await Promise.all(
    together.map(
      (text) =>
        new Promise<void>((done, failed) => {
          const hook = spawn(process.execPath, [join(PLUGIN_ROOT, "scripts", "hook-schedule.ts")], {
            env: { ...process.env, CLAUDE_PROJECT_DIR: "" },
          });
          hook.on("error", failed).on("close", () => done());
          hook.stdin.end(call(text));
        }),
    ),
  );

  for (const text of ["the first", "another 0", "another 59", ...together]) {
    prompt(JSON.stringify({ cwd: repository, session_id: "one", prompt: text }));
    assert.equal(failedAlone(repository), 1, text);
  }
});

test("a message scheduled in a worktree is known in the others, and one scheduled long ago is forgotten", () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  const worktree = join(temporaryFolder(), "tree");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "work/0001-other", worktree);
  const call = { tool_name: "ScheduleWakeup", tool_input: { delaySeconds: 60, prompt: "check the build" } };
  schedule(JSON.stringify({ cwd: worktree, session_id: "one", ...call }));

  countFailedAlone(repository);
  prompt(JSON.stringify({ cwd: repository, session_id: "one", prompt: "check the build" }));
  assert.equal(failedAlone(repository), 1);

  // A recurring prompt ends by itself after thirty days: a note older than that is of no message that may still come.
  // Each time its message comes the note is of that day, so one that keeps coming is not forgotten.
  const notes = join(repository, ".git", "honsha", "scheduled");
  const [name = ""] = readdirSync(notes);
  const note = join(notes, name);
  utimesSync(note, daysAgo(30), daysAgo(30));
  prompt(JSON.stringify({ cwd: repository, session_id: "one", prompt: "check the build" }));
  assert.equal(failedAlone(repository), 1);
  assert.ok(statSync(note).mtimeMs > daysAgo(1).getTime());
  utimesSync(note, daysAgo(32), daysAgo(32));
  prompt(JSON.stringify({ cwd: repository, session_id: "one", prompt: "check the build" }));
  assert.equal(failedAlone(repository), 0);

  // Scheduled again, it is known again.
  schedule(JSON.stringify({ cwd: repository, session_id: "one", ...call }));
  countFailedAlone(repository);
  prompt(JSON.stringify({ cwd: repository, session_id: "one", prompt: "check the build" }));
  assert.equal(failedAlone(repository), 1);
});

test("a wake whose text the platform writes is refused, in a project that has joined and nowhere else", () => {
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");

  // In place of such a prompt the platform sends a text of its own, which nothing tells from the person's message.
  const stood = ["<<autonomous-loop-dynamic>>", " <<autonomous-loop>>\n", "go on <<autonomous-loop-dynamic>>"];
  // Whatever the platform's next one is named.
  for (const text of [...stood, "<<autonomous_loop.v2>>"]) {
    for (const tool of ["ScheduleWakeup", "CronCreate"]) {
      const refused = schedule(wake(repository, text, tool));
      assert.equal(refused.status, 2, text);
      assert.equal(refused.output, "");
      assert.match(
        refused.errors,
        /^honsha: the prompt of this wake holds a name between `<<` and `>>`, .* Schedule a prompt in your own words, without it\.\n$/,
      );
    }
  }
  assert.equal(existsSync(join(repository, ".git", "honsha")), false);

  // A prompt in the session's words is scheduled as it was, and outside a project nothing is refused.
  for (const text of ["check that a << b holds", "run cat <<EOF >> notes.txt"]) {
    assert.equal(schedule(wake(repository, text)).status, 0, text);
  }
  assert.deepEqual(schedule(wake(temporaryRepository(), "<<autonomous-loop-dynamic>>")), {
    status: 0,
    output: "",
    errors: "",
  });
});

test("a message scheduled from a folder outside the project is the project's all the same", () => {
  // The session was started in the project and is, for now, in a folder that is no part of it.
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  const elsewhere = temporaryFolder();
  assert.deepEqual(schedule(wake(elsewhere, "check the build"), repository), { status: 0, output: "", errors: "" });
  countFailedAlone(repository);
  prompt(JSON.stringify({ cwd: repository, prompt: "check the build" }));
  assert.equal(failedAlone(repository), 1);
  assert.equal(schedule(wake(elsewhere, "<<autonomous-loop-dynamic>>"), repository).status, 2);

  // A session in a project, started in another: the message is noted in both.
  const other = temporaryRepository();
  commitFile(other, "honsha.json", "{}\n");
  schedule(wake(other, "look again"), repository);
  for (const project of [repository, other]) {
    countFailedAlone(project);
    prompt(JSON.stringify({ cwd: project, prompt: "look again" }));
    assert.ok(failedAlone(project) > 0, project);
  }
});

test("the hook of a scheduled message refuses no other call, and outside a project does nothing", () => {
  const call = { tool_name: "CronCreate", tool_input: { cron: "* * * * *", prompt: "go on" } };
  for (const folder of [temporaryRepository(), temporaryFolder()]) {
    assert.deepEqual(schedule(JSON.stringify({ cwd: folder, session_id: "one", ...call })), {
      status: 0,
      output: "",
      errors: "",
    });
  }
  // A call that names no prompt leaves nothing to note.
  const repository = temporaryRepository();
  commitFile(repository, "honsha.json", "{}\n");
  assert.deepEqual(schedule(JSON.stringify({ cwd: repository, session_id: "one", tool_input: {} })), {
    status: 0,
    output: "",
    errors: "",
  });
  assert.equal(existsSync(join(repository, ".git", "honsha")), false);
  // A folder that has a profile and no repository has no place for a note, and no work that waits for a word.
  const folder = temporaryFolder();
  writeFileSync(join(folder, "honsha.json"), "{}\n");
  assert.deepEqual(schedule(JSON.stringify({ cwd: folder, session_id: "one", ...call })), {
    status: 0,
    output: "",
    errors: "",
  });
  const broken = schedule("not json");
  assert.equal(broken.status, 1);
  assert.equal(broken.output, "");
  assert.match(broken.errors, /^honsha: the schedule hook failed, and the call goes on/);
});

test("the platform starts the hook of scheduled messages before each tool that schedules one", () => {
  // No compiler reads this file: a wrong word in it turns the hook off, and nothing else fails.
  const { hooks } = JSON.parse(readFileSync(join(PLUGIN_ROOT, "hooks", "hooks.json"), "utf8")) as {
    hooks: { PreToolUse: { matcher: string; hooks: { args: string[] }[] }[] };
  };
  const mine = hooks.PreToolUse.filter((entry) =>
    entry.hooks.some((hook) => hook.args.join(" ").endsWith("/hook-schedule.ts")),
  );
  assert.deepEqual(
    mine.map((entry) => entry.matcher),
    ["ScheduleWakeup|CronCreate"],
  );
});

test("outside a project that has joined it does nothing", () => {
  assert.deepEqual(prompt(from(temporaryRepository())), { status: 0, output: "", errors: "" });
  assert.deepEqual(prompt(from(temporaryFolder())), { status: 0, output: "", errors: "" });
});

test("an input that it cannot read never refuses the person's message", () => {
  const broken = prompt("not json");
  assert.equal(broken.status, 1);
  assert.equal(broken.output, "");
  assert.match(broken.errors, /^honsha: the prompt hook failed/);
});

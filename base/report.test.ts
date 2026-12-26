import assert from "node:assert/strict";
import { test } from "node:test";
import { reported, type Report } from "./report.ts";

/** What a command that says this logs, and the error that it ends with. */
function logged(json: boolean, say: (report: Report) => void): { lines: string[]; error: string | null } {
  const lines: string[] = [];
  try {
    reported((line) => lines.push(line), json, say);
  } catch (error) {
    return { lines, error: error instanceof Error ? error.message : String(error) };
  }
  return { lines, error: null };
}

function both(report: Report): void {
  report.machine();
  report.say({ line: "ok       git 2.53.0", about: "tool", name: "git", version: "2.53.0" });
  report.project("C:\\app");
  report.note("ok       what follows is data");
  report.say("missing  a thing");
}

test("a person reads the parts one after the other, each under its heading, with every line whole", () => {
  assert.deepEqual(logged(false, both).lines, [
    "On this machine:",
    "ok       git 2.53.0",
    "",
    "In this project, C:/app:",
    "ok       what follows is data",
    "missing  a thing",
  ]);
  const { lines } = logged(false, (report) => report.nowhere("C:\\app"));
  assert.equal(lines.length, 1);
  assert.match(lines[0] ?? "", /^No project to look at: no honsha\.json at or above C:\/app, /);
});

// Other programs read this form: docs/programs.md names it.
test("another program reads one object, with the word, the text and the facts of each line, and no note", () => {
  const { lines } = logged(true, both);
  assert.equal(lines.length, 1);
  assert.deepEqual(JSON.parse(lines[0] ?? ""), {
    root: "C:/app",
    looked: null,
    project: [{ word: "missing", text: "a thing" }],
    machine: [{ word: "ok", text: "git 2.53.0", about: "tool", name: "git", version: "2.53.0" }],
  });
  const nowhere = logged(true, (report) => report.nowhere("C:\\app"));
  assert.deepEqual(JSON.parse(nowhere.lines[0] ?? ""), { root: null, looked: "C:/app", project: [], machine: [] });
});

function failing(report: Report): void {
  both(report);
  throw new Error("git is missing");
}

test("a command that fails says as text what it found before, and prints no object: one is whole", () => {
  const text = logged(false, failing);
  assert.deepEqual([text.lines.length, text.error], [6, "git is missing"]);
  assert.deepEqual(logged(true, failing), { lines: [], error: "git is missing" });
});

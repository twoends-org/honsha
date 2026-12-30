import assert from "node:assert/strict";
import { test } from "node:test";
import { AT_ONCE, asker, type Limits, type Run } from "./host.ts";

type Ended = ReturnType<Run>;
const said = (stdout: string): Ended => ({ status: 0, stdout, stderr: "" });

/**
 * A host whose questions end in the order in which they were started, but for those of `first`, which end before the
 * others. `answer` gives null for one that never ends.
 */
function hostOf(answer: (question: string) => Ended | null, first: string[] = []) {
  const started: string[] = [];
  const seen = { most: 0, closed: 0, alone: 0 };
  const run: Run = Object.assign(
    ([question = ""]: string[]) => {
      seen.alone += 1;
      started.push(question);
      return answer(question) ?? assert.fail(`${question} is waited for alone`);
    },
    {
      beside() {
        const open: { id: number; question: string }[] = [];
        return {
          start(id: number, [question = ""]: string[]) {
            started.push(question);
            open.push({ id, question });
            seen.most = Math.max(seen.most, open.length);
          },
          next() {
            const at = Math.max(
              open.findIndex(({ question }) => first.includes(question)),
              0,
            );
            const [ended] = open.splice(at, 1);
            const given = ended === undefined ? null : answer(ended.question);
            return ended === undefined || given === null ? null : { id: ended.id, ended: given };
          },
          close: () => void (seen.closed += 1),
        };
      },
    },
  );
  return { run, started, seen };
}

const QUESTIONS = ["a", "b", "c", "d", "e"].map((question) => [question]);
const together = (run: Run, questions = QUESTIONS, seconds?: number, limits?: Limits) => {
  const ask = asker(run, seconds, limits);
  return { ask, answers: ask.together?.(questions) ?? assert.fail("it asks nothing together") };
};

test("questions go two at a time at most, and the answers come in the order of the questions", () => {
  const { run, started, seen } = hostOf(said, ["b", "d"]);
  const { answers } = together(run);
  assert.deepEqual(
    answers.map(({ stdout }) => stdout),
    ["a", "b", "c", "d", "e"],
  );
  assert.deepEqual(started, ["a", "b", "c", "d", "e"]);
  assert.equal(AT_ONCE, 2);
  assert.deepEqual(seen, { most: 2, closed: 1, alone: 0 });
});

test("one question, and those of a host that cannot be asked together, go one after the other", () => {
  const { run, seen } = hostOf(said);
  assert.deepEqual(together(run, [["a"]]).answers, [said("a")]);
  assert.deepEqual(together(run, []).answers, []);
  assert.deepEqual(seen, { most: 0, closed: 0, alone: 1 });
  const alone: Run = ([question = ""]) => said(question);
  assert.deepEqual(together(alone, [["a"], ["b"]]).answers, [said("a"), said("b")]);
});

/** Refuses the question `b`, as a host does for a limit. */
const refusing = (closed: string | null = null): Limits => ({
  closed: () => closed,
  heard: (answer) => ({ answer, closed: answer.stdout === "b" ? "it refused" : null }),
});
const none = (why: string) => ({ status: null, stdout: "", stderr: "", why });

test("once the host refused one for a limit no other is started, and what was open already is still heard", () => {
  const { run, started } = hostOf(said, ["b"]);
  const { ask, answers } = together(run, QUESTIONS, undefined, refusing());
  assert.deepEqual(started, ["a", "b"]);
  assert.deepEqual(answers, [
    said("a"),
    none("it refused"),
    none("it refused"),
    none("it refused"),
    none("it refused"),
  ]);
  assert.deepEqual(ask(["f"]), none("it refused"));
  assert.deepEqual(ask.together?.([["g"], ["h"]]), [none("it refused"), none("it refused")]);
  assert.deepEqual(started, ["a", "b"]);
  // So it is where the refused one was asked alone.
  const other = hostOf(said);
  const one = asker(other.run, undefined, refusing());
  assert.deepEqual([one(["b"]), one(["c"])], [none("it refused"), none("it refused")]);
  assert.deepEqual(other.started, ["b"]);
});

test("a host that refused before is asked nothing", () => {
  const { run, started } = hostOf(said);
  const { ask, answers } = together(run, [["a"], ["b"]], undefined, refusing("not yet"));
  assert.deepEqual([...answers, ask(["c"])], [none("not yet"), none("not yet"), none("not yet")]);
  assert.deepEqual(started, []);
});

test("past the limit of time nothing more is started, whether the program was ended or never told its end", () => {
  const late = none("it gave no answer within 15 seconds");
  const error = Object.assign(new Error("stopped"), { code: "ETIMEDOUT" });
  for (const answer of [{ status: null, stdout: "", stderr: "", error }, null]) {
    const { run, started, seen } = hostOf((question) => (question === "a" ? said("a") : answer));
    const { ask, answers } = together(run);
    assert.deepEqual(answers.slice(1), [late, late, late, late]);
    assert.deepEqual([answers[0], ask(["f"])], [said("a"), late]);
    assert.ok(!started.includes("d") && !started.includes("f"), started.join());
    assert.equal(seen.closed, 1);
  }
  const { run, started } = hostOf(said);
  const nothing = none("it gave no answer within 0 seconds");
  assert.deepEqual(together(run, [["a"], ["b"]], 0).answers, [nothing, nothing]);
  assert.deepEqual(started, []);
});

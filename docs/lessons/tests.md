# Lessons: tests

## 2026-12-24

- Symptom: a test that made the close fail by putting a file where the kept reports go passed without the change, since the close stopped earlier, in readRounds.
- Cause: in the main folder git's own folder and the worktree's are one, so the kept folder of a work is the folder of its rounds, which every command reads.
- Do: make a close fail by a directory at the kept file's own path, review/<work>/<reviewer>-report.md, which readRounds passes over by its name; and see the test fail without the change.

## 2026-12-24

- Symptom: tests that started honsha:reviewer or an assessor in a joined project with any file named pack.md were refused once the agent hook held the start to the pack that waits there.
- Cause: in a project the hook asks reviewPack or assessPack which pack waits for the agent, by the last round of the change or the open assessment; a file that a test wrote by hand is another pack, and with no round nothing waits.
- Do: have the test build the round or the assessment by the command, as withRound and withAssessment in base/hook-agent.test.ts do, and give the agent the line that the command prints; outside a project any pack that exists still starts it.

## 2026-12-30, 0005-ask-host-once

- Symptom: tests of how programs start and end pass on Windows, and fail a round of the review by its run in Linux
- Cause: in Linux a process that has ended keeps its number until the one that started it takes note, so that isThere still finds it; and a file with no head that the system knows is handed to sh, where Windows refuses it
- Do: after a change of such a test commit, and run `node dev/linux.ts` before `honsha review`; have a start refused by an argument that is too long, which each system refuses

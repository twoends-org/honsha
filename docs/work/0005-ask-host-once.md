# 0005 Ask the host each thing once, together and within its limits

- Lane: planned
- Status: closed
- Branch: work/0005-ask-host-once
- Reference: entry 0021
- Opened: 2026-12-30T17:18+01:00
- Closed: 2026-12-30T19:59+01:00
- Development: 2h 41m

## Intent

For one project `honsha doctor --read-only --json` takes about 7 seconds and `honsha upkeep --json` 3 to 6, most of it spent
waiting for GitHub: the two make 9 to 11 requests, one after the other, and 4 of them are to the address of the repository
itself.

- A command asks for the same address once, and the requests that need no answer of another go together, a few at a time. The
  plan says whether the two commands can share an answer, and at what cost.
- A program can ask for the project alone, without the checks of the machine, as the versions of the tools and whether a newer
  version of the plugin is there. The program that shows many projects is to use it, by an entry of its own.
- GitHub's limits are weighed in the plan, with the numbers. For one user, over all that their account runs: 5,000 requests an
  hour, 100 at once, and 900 points a minute for one endpoint. Its guide advises requests one after the other, and warns that
  who goes on while limited may be banned. So how many go together has a limit, low enough to hold also where a program reads
  several projects side by side, with twenty projects too.
- Where GitHub refuses for a limit, nothing more is asked in that run. What was not read is not known, with why and with when it
  can be asked again where GitHub says it, and is never counted as zero or as in order.
- What the two commands say of a project stays the same.

Beside the entry, for the portal, which is to read the settings of a repository once a day or when the person asks, and the warnings
each time: a program can have the doctor say all that it says of a project without asking GitHub for the settings, and knows by
the answer that they were not read, so that they do not pass for being in order. When they are read is the portal's to
decide, and nothing is kept here for it.

Done when the time and the number of requests of both commands are measured before and after on the person's projects, and tests
hold that an address is asked once, how many requests go together, and the refusal for a limit.

## Scope

In:

- What `honsha doctor` and `honsha upkeep` ask of GitHub: each address once, and together where no answer is waited for.
- The refusal for a limit, wherever the plugin asks GitHub: the two commands that follow a change there, `honsha work wait` and
  `honsha publish`, ask again only once the limit is past.
- An option of the doctor that leaves the machine out, `--project`.
- An option of the doctor that asks the host nothing, `--without-host`.

Out:

- An answer that one command keeps for another: the plan says why.
- The same option for `honsha upkeep`, whose part of the machine is texts and two versions, about a fifth of a second.
- What takes time and asks GitHub nothing: git, and the scan of the dependencies.
- How many projects such a program reads at once, and what it shows: they are its own.

## Acceptance criteria

1. In one run of `honsha doctor`, and in one of `honsha upkeep`, no address is asked twice, that of the repository included; a
   setting that was written is read again.
2. The requests that need no answer of another go together, two at a time at most, for all that a command asks.
3. Where GitHub refuses for a limit of its requests, by the hour or for a moment, no other request starts in that run. Each thing
   that was not read is said to be not known, with why, and with when it can be asked again where GitHub says it.
4. `honsha work wait` and `honsha publish` ask nothing before that moment, and where GitHub gives none, before a minute, which
   doubles at each refusal in a row.
5. `honsha doctor --project` says of the project what the doctor says without it, and looks at nothing of the machine; with
   `--json` its `machine` is empty. `docs/programs.md` and `docs/reference.md` say so.
6. `honsha doctor --without-host` starts no request to the host. Each line that needs its answer is there all the same: it is
   `unknown`, says that the host was not asked, and in `--json` has `asked` false, by which a program tells it from a host that
   failed. A point that the person gave up stays `off`. It goes with `--project` and without it, and the two documents say so.
7. On the same answers of the host the two commands say of a project the same lines as before.
8. Where the host gives no answer within the limit of time, each program that was started for it is ended, and the command ends.

## Plan

What was measured on this repository, with `gh` 2.106 on Windows: the doctor takes 5.4 to 6.1 s, of which 4.0 to 4.4 for 6
requests, 3 of them to the repository's address; the upkeep 5.7 to 6.3 s, of which 3.1 to 3.6 for 5 requests, 1 of them there. A
request takes 0.5 to 0.9 s, and 0.1 of it is the start of `gh`.

1. **Each address once** (`modules/github/`): one question gives every field of the repository that anyone here reads, and what was
   answered is kept for the whole run, until something is written. The doctor goes from 6 requests to 4. The upkeep makes both
   its questions by one asking (`modules/security/`), and stays at 5: each is of another address.
2. **Together** (`base/host.ts`, with a new `base/beside.ts`): the plugin waits for each program that it starts, so a thread
   beside the command starts them, two at a time, and the command waits for the thread. It alone decides what starts next: it
   keeps the limit of time and stops at a refusal. The doctor asks together for the repository, the rules of the branch and the
   warnings; the upkeep for the warnings, the alerts of the code and the repository. What depends on these follows, as now.
   Where alerts of the code are open, the repository is one request more than today.
3. **The refusal for a limit** (`modules/github/`): `gh api --include` gives the headers, by which a 403 or a 429 is told to be one
   of a limit, and until when: `retry-after`, else `x-ratelimit-reset` where nothing remains. The process keeps that moment, so
   the commands that follow a change hold to it too.
4. **`honsha doctor --project`** (`modules/setup/`): no version of a tool, no question about a newer plugin, no line of the
   machine. It is another option than `--read-only`, and a program gives both. A plugin older than it refuses it.
5. **`honsha doctor --without-host`** (`modules/setup/`): all that the doctor asks the host is left out, the settings and who can
   read the repository, so it costs no request. That one would cost a request by itself, whose answer gives two of the
   settings too. Its line has a key `about` from now on, `readers`, so that a program finds it. The option is apart from
   `--project`, since the reading of once a day wants the settings and not the machine.
6. **The documents**: `docs/programs.md`, `docs/reference.md`, `docs/hosts.md`, `docs/project/architecture.md`.

**GitHub's limits**, by its documentation of today. All count for the account, over all that it runs.

| Limit                                            | Twenty projects, both commands each                                                            |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| 5,000 requests an hour                           | 180 requests for a whole look, and not 220: 27 looks an hour, and not 22                       |
| 100 at once                                      | 80 where all forty commands run at the same moment, at two each. With three they would be 120  |
| 900 points a minute for one endpoint, a GET is 1 | 40 at most for one of them                                                                     |
| 90 s of its processor in 60 s, by the answers    | about 100 s of answers for a whole look: under it only where the look takes more than a minute |

- With `--without-host` at the doctor a whole look at twenty projects is 100 requests, 50 looks an hour, and about 55 s of
  answers: under the last limit too. The table is of the reading of once a day.
- So two together is the limit: it holds with nothing known of who runs the commands. On this repository the first requests take
  2.1 s one by one, 1.3 with two together and 0.9 with three.
- The last limit is of the whole look, and not of how many go together: for the reading of once a day a program has to read few projects side by side, or
  spread them.

**Whether the two commands can share an answer**: they could share one alone, the repository's, by a file that the first writes and
the second reads. That would save one request of nine, and cost a file that says who may do what, an age after which it no longer
counts, and a setting said as it was before it was changed. It is set aside.

**What was set aside**: GraphQL, which does not give all of this and has other errors; every module made asynchronous, for a wait
that one file can hold; a program of its own in place of the thread, whose start costs a tenth of a second.

**What could go wrong**: a thread that does not end would hold the command, so the command waits for it no longer than the limit of
time and a little more. A header is GitHub's own, but is read as data: a number, or nothing. The words of what GitHub answered with
an error stay as they are, since they are read from what `gh` writes on its own error.

**Trials**: the session measures both commands before and after, three runs each, on this repository and on those that the person
names, and writes the numbers in the Outcome with no name of a project. The refusal is tried on answers made for it, and never by
reaching a limit.

Writes: base/host.ts, base/beside.ts, base/module.ts, base/programs.ts, modules/github/, modules/security/, modules/setup/, modules/flow/, modules/review/, dev/, docs/

Approved: 2026-12-30, the person approved the whole plan, with `--without-host` in it, and that the session measures the two commands, which only read, in the folders of their other projects.

## Outcome

### What changed

- `honsha doctor` and `honsha upkeep` ask GitHub each address once in a run, the repository's by one question that holds all
  that is read of it. What waits for no other answer goes together, two at a time at most, by a thread that starts the
  programs while the command waits (`base/beside.ts`).
- Where GitHub refuses for a limit, the command asks nothing more, and says of each thing that it did not read why, and when
  GitHub can be asked again where it says so. `honsha work wait` and `honsha publish` hold to the same moment, since it is
  kept for the whole process: without one, a minute, doubled at each refusal in a row.
- `honsha doctor --project` leaves the machine out, and `--without-host` asks the host nothing: each line that needs its
  answer is there, `unknown` and with `asked` false. Whether anyone can read the repository is now found by `about: "readers"`.

Measured on this machine in three projects, three runs each, before and after, with the lines on the project the same in
all of them but for the new key of the readers' line:

| Command         | Requests before | After | To the repository's address | Whole time before | After     |
| --------------- | --------------- | ----- | --------------------------- | ----------------- | --------- |
| `honsha doctor` | 6               | 4     | 3, then 1                   | 6.3–6.9 s         | 3.7–4.4 s |
| `honsha upkeep` | 5, 5 and 3      | same  | 1, then 1                   | 4.1–7.8 s         | 3.7–6.5 s |

In this repository `honsha doctor --project` takes 3.3 s, and 1.3 s with `--without-host` too, by one run each. The refusals were tried
on answers made for the tests, and no limit of GitHub's was reached.

### Deviations

- `momentOf`, which writes a moment, went from `modules/flow/` to `base/days.ts`, a file that the plan does not name: two modules
  use it now.
- Where the alerts of the code cannot be read, as where CodeQL never ran, the repository is one request more than before, as it
  is where one of them is open.

### Left over

- `honsha upkeep` asks `gh` and `claude` for their version twice in a run.
- `modules/setup/doctor.test.ts` takes more than two minutes on Windows, where each test starts git many times.

### Review

- Round 1, on a03b6d9: reviewer fail (6 medium, 8 low); security-reviewer pass; the checks failed
- Round 2, on db482b3: reviewer pass (5 low); security-reviewer pass; the checks failed
- Round 3, on 818f47a: reviewer pass (2 low); security-reviewer pass

What the last round left open, in the reviewers' words:

**reviewer**, findings:

> 1. [low] base/beside.windows.test.ts:121 — "Longer than any system takes" holds for the two systems on which the project runs its tests, and not for macOS, which the plugin serves too: there the limit is about a million bytes for all the arguments together, so 200,000 signs start, and the test would fail with nothing wrong in the code. The new lesson (`docs/lessons/tests.md:19`) advises "an argument that is too long" and gives no length. Whoever takes 50,000 signs is refused by Windows (about 32,000) and not by Linux (131,072 for one argument), which is the very symptom that the lesson is about. A number in both places would end it. The limits are from my own knowledge, since I can run nothing.
> 2. [low] base/days.ts:10 — the approved plan's list of what it writes still does not name this file, nor its new test. The move itself is sound, since two modules need `momentOf` and neither may import the other.

### Verification

- gitleaks: no secret in the change's commits
- `pnpm check`: passed
- `node dev/linux.ts`: passed
- `node --test --test-reporter=dot "**/*.windows.test.ts"`: passed
- `verify` took 2m 18s, on the machine that ran it
- coverage: the tests run 100% of the 543 lines that the change adds and the coverage report counts, and the profile asks for 90%; not in the coverage report, which names other files of their kind: `base/beside.windows.test.ts`, `base/days.test.ts`, `base/host.test.ts`, `base/module.ts`, `modules/flow/close.test.ts`, `modules/flow/open.test.ts`, `modules/flow/reopen.test.ts`, `modules/flow/work-file.test.ts`, `modules/github/alerts.test.ts`, `modules/github/asked.test.ts`, `modules/github/github.test.ts`, `modules/github/limits.test.ts`, `modules/github/settings.test.ts`, `modules/setup/doctor.test.ts`, `modules/setup/host-lines.test.ts`, `modules/setup/host-settings.test.ts`
- changed since the plan was approved, in commit af1c49d: Intent, Scope, Plan

Verified on commit 818f47a by `honsha work check`, and closed on 2026-12-30 by `honsha work close`.

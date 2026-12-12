# 0017 Take a work's base once, on origin's default branch where the local one lags, and quote the pack's files

- Lane: planned
- Status: closed
- Branch: work/0017-review-base-and-pack-names
- Backlog: 0063
- Opened: 2026-12-12
- Closed: 2026-12-12

## Intent

> Go on with the next entries of the backlog: close as many as possible, as fast as possible, in parallel too. This
> work carries out two of them.
>
> Entry 0057: Left over by the work 0014-tracked-names-as-git-holds-them on 2026-12-12: the Files section of the
> review pack takes git diff --name-status without -z, so it shows a name in git's own quoting and not in shownName's,
> the one way the plugin quotes a name elsewhere.
>
> Entry 0063: Seen on 2026-12-12 when the work 0008-keep-review-answers was reopened to bring main into it, after the
> other works of its wave were merged on GitHub: honsha review takes the merge base with the local main, which still
> stood before those merges, so the review pack held the six other works' changes as the work's own, and its reviewers
> read them all. Take the base from the remote's default branch where it is ahead, or say that the local one lags.

## Scope

In:

- A new `workBase(root, defaultBranch)` in `scripts/lib/project.ts` gives the base of the work's branch. The base is
  the merge base of `HEAD` with `refs/heads/<default>`, or with `refs/remotes/origin/<default>` as the last fetch left
  it, where that ref holds the local one and is ahead of it. It reads refs alone and fetches nothing.
- Where the local branch lags, `workBase` gives a line to print. The line says that the change is read from origin's
  branch. Where the two have parted, it says instead that the change is read from the local one, and that the person
  is told.
- `honsha review`, `honsha work check` and `honsha work close` each take the base once, print its line, and hand its
  commit to every place that took a merge base of its own. There are six such places today: `loweredLane` and
  `sinceApproval`, which take the base instead of the branch; `reviewStanding`, whose `changedPaths` goes;
  `passGates`; and the scan for secrets, whose `workSecrets` takes the base that `passGates` is given instead of the
  branch.
- The pack's `Base` line names the branch that the base was taken on.
- A round's `meta.json` keeps its `base` (`Round.base`), and a round stands only where it read the same change from
  the same base, both in `review` and in `reviewStanding`. A round with no `base`, built before this work, stands on
  its change as before, as one with no `asked` does.
- Where there is no base, the check lists it among what is missing in every lane, as it does in the quick lane today.
- For 0057, the Files section is read with `mustGitNames` (`git diff -z --name-status`). A new `filesShown` in
  `scripts/lib/review.ts` writes its lines: a status and one name, or two names for a file that moved or was copied,
  each through `shownName`. `PackInput.files` becomes those lines.
- The docs: `docs/project/data-model.md` (a round's base, and when a round stands), one sentence of the README beside
  the one on `honsha work new`, and a lesson in `docs/lessons/git.md`.

Out:

- `honsha work new` and its fetch (`catchUp`).
- The assessment and `lastReports`, which read the local default branch, as the README says.
- `takenNames`.
- The remote's name, `origin`, as `hasBranch` and `catchUp` take it.
- The profile, which gains no key, and its `provider`, which does not decide the base.
- The rename detection of the Files section and of the patches, and the `--no-renames` of `changedSince`.
- The order and the words of the gates.
- The shell guard and the pre-push guard.
- The rounds already on disk, which are not rewritten.
- The README's line on `honsha review` and the race of a kept answer, both left over by 0008.

## Acceptance criteria

1. In the pack's `## Files`, every name goes through `shownName`. Take a work that adds `src/odd\u007f.js` (with DEL)
   and moves `src.txt`, which its base holds, to `moved\u007f.txt`. Its pack has the lines `A\t"src/odd\u007f.js"`
   and `R100\tsrc.txt\t"moved\u007f.txt"`, where `\t` is a tab and `\u007f` is written out, and it holds no `\177`.
   A plain name is shown as it is.
2. Take a work that brought in `origin/main` while the local `main` lagged it by one commit. `honsha review` takes the
   commit brought in as the base. The pack says ``- Base: <that commit>, on `origin/main` ``. The Files, `diff.patch`
   and the security reasons hold nothing of what `origin/main` brought, so an `auth.js` there calls no security
   reviewer. The output holds
   `warning  main is 1 commit behind origin/main, as the last fetch left it: the change is read from origin/main`. An
   `origin` whose own `main` stands elsewhere is not asked.
3. Where `origin/main` is missing, is the local `main`'s commit, or is behind it, the base is taken on `main` as today,
   the pack says ``on `main` ``, and no line is printed.
4. Where the two have parted, the base is taken on `main`, and the output holds
   `warning  main is 1 commit behind origin/main and cannot simply follow it, as the last fetch left them: the change is read from main, and may hold as the work's own what origin/main brought in: tell the person, who brings the two together`.
5. `honsha work check` and `honsha work close` take the same base and print the same line. A quick work that brought in
   an `auth.js` from `origin/main` while `main` lagged now closes; today it is told to raise its lane.
6. The scan for secrets reads the commits after the base that `passGates` is given: a token in a commit that
   `origin/main` brought in is not the work's (where gitleaks is installed).
7. A round's `meta.json` holds its `base`. Where the last round read the same change from another base, `honsha review`
   builds a new round. It does not say that the review passed, nor give the old pack again. `honsha work check` says
   ``round 1 read the change from <commit>, and it is read from <commit> now: run `honsha review` again``, with seven
   digits each. Once the local `main` has followed `origin/main` the base is the same, and the round stands.
8. A round whose `meta.json` holds no `base` stands on its change as before.
9. Where the default branch is no branch here, `honsha work check` lists
   `main is not a branch here, so the change has no base to be read from` among what is missing, in a lane with a
   review too. Today it fails there on git's own error.
10. `docs/project/data-model.md` and the README say it; `honsha verify` passes; the evals have run once.

## Plan

1. Tests first, each seen to fail:
   - `scripts/lib/review.test.ts`: `filesShown` on the fields of `-z`, with one name after `A`, `M`, `D` or `T` and two
     after `R` and `C`; names with DEL, `"`, `\` or a tab, and a plain one; and the `Base` line names the branch that
     the pack is given.
   - `scripts/lib/project.test.ts`, a new file: `workBase`, with `refs/remotes/origin/main` set by `update-ref` and no
     remote needed. The cases are: no such ref; the same commit; behind the local one; ahead by one and by two commits,
     with their lines; parted, with its line; no local branch.
   - `scripts/commands/review.test.ts`: criterion 1 with real files named with DEL, as the git lesson says. Criteria 2
     and 3 with a helper that commits as a merge on the host would, sets `refs/remotes/origin/main` and merges it into
     the work, beside an `origin` whose `main` stands elsewhere. Criterion 7: a round passed on the old base, then the
     ref set, the check, the review, and the local `main` set to it. Criterion 8 by a `meta.json` written without
     `base`. Criteria 5 and 9.
   - `scripts/commands/gates.test.ts`: criterion 6, with `withGitleaks`. The call of `workSecrets` in
     `scripts/commands/scans.test.ts` takes a base.
2. For 0057: `filesShown`, and `mustGitNames` in `review()`. Commit
   `fix(review): show the pack's files as the plugin quotes a name`.
3. For 0063: `workBase` and its lines in `scripts/lib/project.ts`. `review()` takes it before `loweredLane`, and prints
   its line once the lane has a review and nothing is uncommitted. `examine()` in `scripts/commands/work.ts` takes it
   first, and prints its line before what is missing. The base goes to `loweredLane`, `sinceApproval`,
   `reviewStanding`, `passGates`, and from there to `workSecrets`. `meta.json` and `Round` gain `base`, and the two
   places that decide that a round stands compare it. Commit
   `fix(review): read a work's change from one base, on origin's default branch where the local one lags`.
4. `docs/project/data-model.md`, the README, and the lesson: a work's base comes from `workBase`, once per command, and
   a round keeps the base that it read from.
5. A trial with `node scripts/start.mjs cli review` and `cli work check`, in a temporary repository whose `main` lags an
   `origin/main` that the work brought in. Then `honsha verify`, and the evals once
   (`pnpm evals --runs 1 --ablation none`): `honsha review` prints a new line, and one form of it tells the session to
   tell the person.

What could go wrong: the base comes from refs that the session can move with git itself, as it could already move
`main`; a ref moved past the work's own commits would hide them from the review and the gates, and the guards are no
boundary there either: the pull request is read on the host against the host's branch, and the person approves it. A
fetch that is old leaves `origin/main` behind the host, and the line says "as the last fetch left it". A round read
again for its base alone has an empty `since.patch` and a whole `diff.patch`. If a later git gave two names to another
status, `filesShown` would fall out of step: git's documentation gives two to `R` and `C` alone.

Set aside: fetching in the review or the check (it would reach the network); refusing the review while the local
`main` lags (it stops a change that can be read right); moving the local `main` forward from the review (a gate that
moves a branch); `git merge-base HEAD main origin/main` (it names no one branch for the pack); the Files with
`--no-renames` (beyond the entries); comparing the round's patch instead of keeping its base (a second diff at every
run).

Approved: Yes, I approve everything: the eight works of the wave, with their lanes, plans and recommended choices, in two steps.

## Outcome

### What changed

- The pack's `## Files` reads the names with `mustGitNames` (`git diff -z --name-status`), and `filesShown` in
  `scripts/lib/review.ts` writes each line: a status and one name, or two after `R` and `C`, each through `shownName`.
  A name with DEL is shown as `"moved\u007f.txt"`, no longer in git's own `\177`.
- `workBase` in `scripts/lib/project.ts` gives a work's base: the merge base of `HEAD` with the local default branch,
  or with `refs/remotes/origin/<default>` where that holds the local one and is ahead of it. It reads refs alone and
  fetches nothing. Where the local branch lags it gives a `warning` line that the change is read from origin's branch;
  where the two have parted, one that it is read from the local one and that the person is to be told.
- `honsha review`, `honsha work check` and `honsha work close` take it once, print its line, and hand its commit to
  `loweredLane`, `sinceApproval`, `reviewStanding` (whose `changedPaths` is gone) and `passGates`, which hands it to
  `workSecrets`. The pack's `Base` line names the branch that the base was taken on.
- A round's `meta.json` keeps its `base`. One rule, `sameBase`, has a round stand in `review` and in `reviewStanding`
  only where it read the same change from the same base; a round with no `base` stands on its change. Where the
  default branch is no branch here, the check lists the missing base in every lane, instead of failing on git's error.
- `docs/project/data-model.md` says what a work's base is and when a round stands; the README says where the three
  commands read a change from; `docs/lessons/git.md` holds the lesson.

### Deviations

- The tests of `workBase` and `filesShown` were first seen to fail because neither function existed, and not on a
  behaviour. The tests of criteria 3 and 8 passed before the change too: they keep what the commands already did.

### Left over

- The file's `Backlog` line names 0063 alone, as a work names one entry: entry 0057, which this work carries out too,
  is not shown beside it by the hub.

### Review

- Round 1, on c9eec90: reviewer pass (1 low); security-reviewer pass

What the last round left open, in the reviewers' words:

**reviewer**, findings:

> 1. [low] README.md:212-213 — "they fetch nothing, and say which they read" is not quite what happens: when the base is taken on the local branch and nothing lags, the commands print nothing, as criterion 3 requires. Only the pack's `Base` line names the branch then. A reader expecting a line in every case would not find one. "and say so where they read origin's" would be accurate.

**security-reviewer**: what it left open is not written here, since anyone can read this repository (`public` in `honsha.json`). Its report is on the machine that made the review, in the plugin's folder inside git's own.

### Verification

- `pnpm check`: passed
- `mkdir -p coverage && node --test --experimental-test-coverage --test-reporter=dot --test-reporter-destination=stdout --test-reporter=lcov --test-reporter-destination=coverage/lcov.info`: passed
- gitleaks: no secret in the work's commits
- coverage: the tests run 100% of the 133 lines that the change adds and the coverage report counts, and the profile asks for 90%

Verified on commit c9eec90, 2026-12-12, by `honsha work close`.

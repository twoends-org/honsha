# 0001 Work on this plugin with every module on

- Lane: planned
- Status: open
- Branch: work/0001-modules-on
- Reference: entry 0014
- Opened: 2026-12-30T12:45+01:00

## Intent

This plugin is worked on with every module of its own on, `flow` and `guards` included: each change has a plan that the
person approves, a work on a branch, and a pull request that they merge. The person asks too that no trace remains, in the
code or in the documents, of how this repository was managed before.

- `honsha.json` turns no module off, and names no `publishChecks`. It keeps `publish`, whose commands `honsha work clear`
  runs once a work is merged.
- `.claude/rules/plugin.md` becomes the text that the person's other plugin holds on its default branch, but that
  `honsha work clear` brings the installed copy to the merged version, and open sessions take it with `/reload-plugins`.
- The pipeline loses the branch `publish/…`, and its test what it holds of that branch and of `publishChecks`.
- The documents and the comments that say how this repository is published are corrected. The command `honsha publish`
  stays, with its keys and its documents, for the projects that have `flow` and `guards` off.
- What bears on a weakness of the security goes in no work here, since anyone reads them.
- Once this is merged, the person is told what `honsha host` says is left to set, with the line that they run.

## Scope

In:

- the profile, the instructions, the pipeline and its test, and the texts of this repository that say how it is changed and
  published

Out:

- the command `honsha publish`, its two keys, and the documents and the page that describe them to other projects
- the same text of `plugin.md` in the other plugin and in the copy that the two are compared with, and the key `publish` of
  the other plugin: each is changed in its own repository
- the settings of the host, which the person changes

## Acceptance criteria

1. `honsha.json` has neither `modulesOff` nor `publishChecks`, and keeps `publish`.
2. `.claude/rules/plugin.md` is the text of the other plugin, and differs from it only in the paragraph on the installed copy,
   which says that `honsha work clear` updates it and that open sessions take it with `/reload-plugins`.
3. `check.yml` runs on a pull request alone, and `dev/pipeline.test.ts` holds it to that.
4. No file here says that this repository has a module off, is published by `honsha publish`, sends a branch `publish/…` or
   waits for `publishChecks`. What describes the command to other projects says the same as before.

## Plan

1. `honsha.json`: take out `modulesOff` and `publishChecks`. This is done in the folder already, since the work could not
   be opened without it.
2. `dev/pipeline.test.ts`: hold the pipeline to a pull request alone, see it fail, and then correct `check.yml`: its
   trigger and its comments. The job `check` stays, since the host asks for it by that name, and the test no longer reads
   `publishChecks`.
3. `.claude/rules/plugin.md`: the text of the other plugin, with the paragraph on the installed copy as the criteria say.
4. Correct `CLAUDE.md`, `docs/project/architecture.md`, `docs/project/conventions.md`, `docs/lessons/installed-plugin.md`,
   `SECURITY.md`, `README.md` and the comments of `dev/shape.test.ts`, each where it tells the earlier way as this
   repository's own.
5. Take `docs/notes.md` away: it is empty, and what a session notices goes under "Left over" in its work.
6. Search the whole repository for the earlier way. What is found is corrected, or describes the command to others.

Assumed: the host asks for `check` on `main` already, and `honsha host apply` takes no rule away. So a pull request cannot
be merged before the pipeline passed, and the person's run of that line adds the rule that asks for a pull request.

What could go wrong: until that rule is there, only the guards on this machine stop a push to `main`; and until
the other plugin takes the same paragraph, the comparison of the two texts says that they differ.

Set aside: the text of the other plugin word for word, since its paragraph has the person run by hand the update that
`honsha work clear` now runs; and a tidier `honsha publish`, which is no part of this.

Trials: the pipeline itself, on the pull request; and, once merged, `honsha work clear`, which has to update the installed
plugin. The session makes both.

Writes: honsha.json, .claude/rules/plugin.md, .github/workflows/check.yml, dev/pipeline.test.ts, dev/shape.test.ts, CLAUDE.md, README.md, SECURITY.md, docs/project/, docs/lessons/, docs/notes.md

Approved: the person approved this plan as it is, the removal of `docs/notes.md` and the paragraph that differs included (2026-12-30)

## Outcome

### What changed

Every module of the plugin is on in its own repository. A change of it is a work, on a branch, with a pull request that the
person merges; `honsha work clear` then updates the installed copy, by the commands of `publish`. The pipeline runs on a pull
request alone. The instructions, the documents, the comments and the lesson that told another way say this one.
`docs/notes.md` is gone.

Criterion 2: the file was taken from the default branch of the other plugin on 2026-12-30, by GitHub's API, and only the
paragraph on the installed copy was written again. Criterion 4: a search of the repository for `honsha publish`,
`publish/`, `publishChecks`, `modulesOff`, `published` and `notes.md` finds, outside this file, only what describes the
plugin to other projects, its code and its tests.

### Deviations

- `dev/shape.test.ts` no longer holds the last commit to the form of a commit's title, which the plan did not name. It held
  the commit that `honsha publish` sent to `main`. What lands there now is the host's own commit, under the title of the
  work, and the hook of `guards` holds those of a branch.
- `README.md` and `SECURITY.md` say of `main` what holds for each change: that the pipeline passed it and whoever maintains
  the plugin merged it.
- `docs/programs.md`, which the plan did not name, says how the title of a work announces a form that breaks: the commit on
  `main` no longer has the `!` of a commit's type.

### Left over

- The other plugin and the copy that the two are compared with still hold the earlier paragraph on the installed copy, and
  the profile of that plugin names no `publish` yet. Until they are changed the comparison says that the texts differ.
- `base/alone.ts` looks for the file twice, so in the moment between two calls two `honsha work clear` can both begin, and
  the commands of `publish` run twice. It is to take the file away only where it read the number of a process that ended.
- `modules/flow/published.ts` passes in silence over every default branch whose name begins with `work/`, and not only over
  one with the form of a work's branch.
- Where the merged profile cannot be read, `honsha work clear` says that the commands of `publish` did not all run, also in a
  project that has none.

### Review

<written by `honsha work close`>

### Verification

<written by `honsha work close`>

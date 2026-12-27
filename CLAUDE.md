# How this repository is changed

This is a plugin that every project of a person uses. It keeps no list of works, issues or pull requests: a gap that they
meet elsewhere is closed here at once, in one session.

1. **Ask what is missing.** Say in a few lines what you understood, where it belongs (one module, or the base) and what you
   would change. A module that would have to know another one is a sign that the cut is wrong.
2. **Change it with its test**, on `main`. Read `docs/project/architecture.md` and `docs/project/conventions.md` first.
   Search the lessons with `honsha lesson find`. While you work, run the tests of what you touch
   (`node --test modules/<name>/*.test.ts`) and `pnpm check`.
3. **Correct the documents** that the change makes untrue, in the same commit or in the next one. The README names every
   module and skill, `docs/reference.md` every command, agent and key of the profile, and a test holds both.
4. **Have it reviewed.** Commit, then `honsha review ask` with the title of the change, in the form of a commit's message,
   what the person asked, whole, and what must hold at the end as a numbered list. Then `honsha review`, and correct until
   a round passes. Correct what is real: a wrong behaviour, a hole in the security, an instruction that leads a session
   astray. Where rounds do not find less, make the approach simpler in place of one more patch.
5. **Publish it** with `honsha publish`, without asking, in the background. Where somebody else wrote the change, whole
   or in part, or it answers somebody else's words, as an issue, the person's yes to its whole diff comes first. The
   command sends the change as one commit, only where the checks and the review passed, to a branch `publish/…`, waits
   some minutes for the pipeline to pass there, moves `main` to that commit and updates the installed plugin. Whoever
   installs the plugin takes `main`, so nothing reaches it that the pipeline did not pass. The suite runs in Linux, in a
   container, and on this machine the tests of Windows alone (`*.windows.test.ts`), both at each round, while the
   reviewers read: the end finds them passed. Where Docker does not run, the whole suite runs on this machine. Never
   push by hand, rewrite what is published or skip a hook. A version that turns out wrong is corrected by publishing
   another.
6. **Tell the person** what changed and that their open sessions take it with `/reload-plugins`.

What you notice outside the change, and has no bearing on the security, is one item (`- …`) in `docs/notes.md`, which the
periodic review reads and empties.

**A weakness of the security** counts by what anyone who uses the plugin can meet, alone or with others: the plugin is
public, nobody can tell who installed it, and a change that somebody else wrote is ordinary use. Tell the person of it
at once, and write it in no file and in no commit's message, since anyone can read this repository. A hole is corrected.
A weak point that stays, on the person's yes, is declared in the README, under "What it does not cover", with what the
reader does about it. A way past a guard is neither: `SECURITY.md` says what it is.

The commands here run the installed version, which is the last one published: `node base/start.mjs cli <command>` runs the
one that you are changing. A new key of the profile goes in this repository's own `honsha.json` once the version that
knows it is published. A form that other programs read (`docs/programs.md`) changes only where it has to, and
the commit says so.

| To                                        | Run                                                |
| ----------------------------------------- | -------------------------------------------------- |
| Run the tests                             | `node --test`                                      |
| Run them in Linux, on what is committed   | `node dev/linux.ts`                                |
| Run on this machine the tests of Windows  | `node --test "**/*.windows.test.ts"`               |
| Install what checks the scripts           | `pnpm install --frozen-lockfile`                   |
| Check types, lint, unused code and format | `pnpm check`                                       |
| Try a checkout for a session              | `claude --plugin-dir <this folder>`                |
| Try what a session does with the plugin   | `pnpm evals --runs 1 --ablation none` (a paid run) |

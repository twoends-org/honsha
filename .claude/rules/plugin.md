# How a plugin is changed

This is for a repository that holds this file in the `.claude/rules/` at its root: a plugin that anyone may install, and
public. It keeps no list of works, issues or pull requests: a gap that the person meets elsewhere is closed in it at once, in
one session. This file is the same in each plugin of theirs and in the copy that they keep to compare them with, and is
changed in all of these together; `CLAUDE.md` says what is of one plugin alone.

1. **Ask what is missing.** Say in a few lines what you understood, where it belongs (one module, or the base) and what you
   would change. A module that would have to know another one is a sign that the cut is wrong.
2. **Change it with its test**, on `main`. Read `docs/project/architecture.md` and `docs/project/conventions.md` first.
   Search the lessons with `honsha lesson find`. While you work, run the tests of what you touch
   (`node --test modules/<name>/*.test.ts`) and `pnpm check`.
3. **Correct the documents** that the change makes untrue, in the same commit or in the next one.
4. **Have it reviewed.** Commit, then `honsha review ask` with the title of the change, in the form of a commit's message,
   what the person asked, whole, and what must hold at the end as a numbered list. Then `honsha review`, and correct until
   a round passes: there is no limit of rounds. Correct what is real: a wrong behaviour, a hole in the security, an
   instruction that leads a session astray. Where rounds do not find less, make the approach simpler in place of one more
   patch.
5. **Publish it** with `honsha publish`, in the background, since it takes minutes, and without asking, but where the rules
   that `honsha` gives at the start of a session want the person's yes first. Only where the checks and the review passed,
   it sends the change as one commit to a branch `publish/…`, waits there for the pipeline, moves `main` to that commit
   once it passed, and updates the installed plugin. Where it stops before `main` moves, nothing is published, and it says
   why and what to do. Never push by hand, rewrite what is published or skip a hook. A version that turns out wrong is
   corrected by publishing another.
6. **Tell the person** what changed, and that their open sessions take it with `/reload-plugins`.

What you notice outside the change, and has no bearing on the security, is one item (`- …`) in `docs/notes.md`, which the
periodic review reads and empties.

**A weakness of the security** counts by what anyone who uses the plugin can meet, alone or with others: nobody can tell who
installed it, and a change that somebody else wrote is ordinary use. Tell the person of it at once, and write it in no file,
commit or issue here, since anyone can read them. A hole is always corrected. A weak point is corrected, or the person
accepts it with the reason why it was not, in the one list that they keep of these in private: no file here declares one.
What that list holds is not proposed again until what opens it again comes true.

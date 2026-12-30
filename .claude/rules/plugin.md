# How a plugin is changed

This is for a repository that holds this file in the `.claude/rules/` at its root: a plugin that anyone may install, and
public. A change of it is a work, as of any project: the skill `honsha:work` says how, from the request to the pull request
that the person merges. What is here is what a plugin adds to it. This file is the same in each plugin of theirs and in the
copy that they keep to compare them with, and is changed in all of these together; `CLAUDE.md` says what is of one plugin
alone.

**Each merge is a version.** Whoever installed the plugin receives the default branch as it is, and no release stands
between. So a work leaves nothing half done there, and a version that turns out wrong is corrected by the next work.

**The installed copy** is brought to the merged version by `honsha work clear`, which runs the commands of `publish` in
`honsha.json`. Once a work is merged, run it, and tell the person that the sessions that are open take the version with
`/reload-plugins`.

**What you notice outside the change**, and has no bearing on the security, goes under "Left over" in the work's file, which
the periodic review reads. So does what that review leaves for the next one.

**A weakness of the security** counts by what anyone who uses the plugin can meet, alone or with others: nobody can tell who
installed it, and a change that somebody else wrote is ordinary use. Tell the person of it at once, in the session alone, and
write it in no file, commit, issue or pull request here, since anyone can read them.

- A hole is always corrected. A weak point is corrected, or the person accepts it with the reason why it was not, in the one
  list that they keep of these in private: no file here declares one. What that list holds is not proposed again until what
  opens it again comes true.
- The work that corrects one says what the code does from then on, as the work of any correction does: so do its slug, its
  title, its plan, its commits, its tests and its pull request. What was wrong, and what it let somebody do, the person hears
  in the session, with the plan.
- A push shows the correction to anyone before those who installed the plugin have it. So such a work is closed, which pushes
  it, only once the person is there to merge it as soon as the pipeline passed.

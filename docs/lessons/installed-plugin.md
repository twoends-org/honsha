# Lessons: installed-plugin

## 2026-12-11, 0005-one-function-for-the-gates

- Symptom: In the plugin's own repository, honsha review passed the gates in their old order and old words after the work had changed both.
- Cause: The honsha on the path is the installed plugin, from Claude Code's plugin cache, and not the scripts of the working folder: the version that a work changes does not judge it.
- Do: Try a changed command with node scripts/start.mjs cli <command> from the working folder; leave review, check and close to the installed honsha.

## 2026-12-12, 0012-doctor-names-plugin-commit

- Symptom: Neither the start context nor honsha doctor said which version of the plugin ran, and the manifest names no version: each commit is one.
- Cause: Claude Code installs a copy with no .git, in a folder named by the commit's first 12 hex digits, ~/.claude/plugins/cache/<marketplace>/<plugin>/<12 hex digits>; git, asked there, would give the commit of a repository that holds the folder.
- Do: Read the commit that runs in the first line of honsha doctor under "On this machine:": it takes the folder's name, or git only where the folder holds its own .git, and says unknown otherwise.

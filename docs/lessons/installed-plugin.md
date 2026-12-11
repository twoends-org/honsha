# Lessons: installed-plugin

## 2026-12-11, 0005-one-function-for-the-gates

- Symptom: In the plugin's own repository, honsha review passed the gates in their old order and old words after the work had changed both.
- Cause: The honsha on the path is the installed plugin, from Claude Code's plugin cache, and not the scripts of the working folder: the version that a work changes does not judge it.
- Do: Try a changed command with node scripts/start.mjs cli <command> from the working folder; leave review, check and close to the installed honsha.

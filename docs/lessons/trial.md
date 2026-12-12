# Lessons: trial

## 2026-12-11, 0003-assess-log-and-layout

- Symptom: A live trial of a change to the plugin, run with `honsha` on the path, showed the plugin as it was before the change.
- Cause: The `honsha` on the path is the copy of the plugin that the person installed, which a change on a branch has not reached.
- Do: Run the change under trial as `node <working folder>/scripts/start.mjs cli <command>`, in a temporary repository with a home of its own.

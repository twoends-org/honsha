# Lessons: assessment

## 2026-12-11, 0003-assess-log-and-layout

- Symptom: A live trial of `honsha assess record` seemed to need a run of an assessor, and `honsha` on the path ran the plugin as installed, without the change under trial.
- Cause: The record reads only the answers that the hook of an agent's end keeps in git's folder, and the plugin on the path is a copy that the change has not reached.
- Do: Run the change as `node <working folder>/scripts/start.mjs cli <command>`, and write the answer where the hook keeps it, `.git/honsha/assessment/<work>/<kind>.answer`, with the pack's commit on its first line.

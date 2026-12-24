# Lessons: review

## 2026-12-24

- Symptom: a reviewer's words, committed with the project's folder taken off their paths, could still name the machine and the account.
- Cause: in a worktree the pack and the reports lie in the main folder's .git/worktrees, outside the project's own folder, and the pack gives the reviewer their full paths.
- Do: take off the text the project's folder, then the main one, then the home, as machineFolders in base/project.ts gives them, and test it in a worktree: in the main folder one is enough.

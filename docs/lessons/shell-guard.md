# Lessons: shell-guard

## 2026-12-12, 0009-guard-skipped-hooks

- Symptom: The shell guard let git commit -m"$(cat msg)" --no-verify through: with the substitution taken out, -m looked bare, and the next word was skipped as its value.
- Cause: A substitution glued to an option may carry the option's value, or =value, so the word's literal part cannot say alone whether the next word is the value.
- Do: In scripts/lib/gate.ts, know an option by literal(word), but take the next word as its value only where the word as the line gives it is the option and nothing more.

## 2026-12-12, 0016-guard-case-and-climb

- Symptom: Each of three rounds of review of 0009 found a place where bash takes case or esac as a keyword and the shell guard did not, or the reverse, so that a line built for it hid a refused command.
- Cause: Counting case and esac only where bash takes them as keywords copies bash's grammar of reserved words by hand, and each place that the copy misses opens a hole again.
- Do: In scripts/lib/gate.ts, refuse a line whose construct the guard cannot read as the shell does, rather than read it more finely: commandsOf gives null, answered by both refusals with UNREAD_LINE, which names case alone, so a second construct needs a reason of its own.

## 2026-12-13, 0016-guard-case-and-climb

- Symptom: Each round of review of 0016 found new ways to make two dots that a check for .. in a line's text could not see: braces, a $'...' text, a glob that matches the .. entry on an older bash, PowerShell's escape of a sign by its code.
- Cause: A shell expands a word before it is a path, so a check that reads the path as text would have to copy every expansion of both shells, and each one it misses opens a hole again.
- Do: In scripts/lib/gate.ts, where a path's text matters, refuse a line with one of the guard's signs of expansion ($, a backtick, a brace, *, ? or [) outside single quotes, PowerShell's typographic ones included, rather than chase forms; what a line computes as it runs stays outside the list.

## 2026-12-14, 0027-relayed-word

- Symptom: Working on the plugin, a Bash call that wrote or searched a test holding the name of a file of the person's word, or of the plugin's folder inside git's own, was refused before it ran by the installed plugin's shell guard.
- Cause: The guard of the installed plugin refuses a line that names those files, whatever the line does with them, and a heredoc or a pattern that holds their names is part of the line.
- Do: Change and search such a file with the Edit, Read and Grep tools, not through Bash; and run its tests by the test file's name alone.

## 2026-12-15, 0029-project-by-worktree

- Symptom: once a folder was judged by the repository or worktree that holds it, the shell guard stood aside in a worktree whose branch holds no profile, though from there a line reaches the same branches, remotes and git's own folder as from the project's main folder.
- Cause: the edit guard judges files, which are a worktree's own; the shell guard judges lines of git, whose branches, remotes, configuration and hooks the worktrees of a repository share.
- Do: find a project for a worktree's files with findProjectRoot, and for what the repository shares with guardedRoot in scripts/lib/hook.ts, judging by the branch of the session's own folder.

# Lessons: shell-guard

## 2026-12-24

- Symptom: The shell guard let git commit -m"$(cat msg)" --no-verify through: with the substitution taken out, -m looked bare, and the next word was skipped as its value.
- Cause: A substitution glued to an option may carry the option's value, or =value, so the word's literal part cannot say alone whether the next word is the value.
- Do: In modules/guards/shell.ts, know an option by literal(word), but take the next word as its value only where the word as the line gives it is the option and nothing more.

## 2026-12-24

- Symptom: Each of three rounds of a review found a place where bash takes case or esac as a keyword and the shell guard did not, or the reverse, so that a line built for it hid a refused command.
- Cause: Counting case and esac only where bash takes them as keywords copies bash's grammar of reserved words by hand, and each place that the copy misses opens a hole again.
- Do: In modules/guards/shell.ts, refuse a line whose construct the guard cannot read as the shell does, rather than read it more finely: commandsOf gives null, answered by both refusals with UNREAD_LINE, which names case alone, so a second construct needs a reason of its own.

## 2026-12-24

- Symptom: once a folder was judged by the repository or worktree that holds it, the shell guard stood aside in a worktree whose branch holds no profile, though from there a line reaches the same branches, remotes and git's own folder as from the project's main folder.
- Cause: the edit guard judges files, which are a worktree's own; the shell guard judges lines of git, whose branches, remotes, configuration and hooks the worktrees of a repository share.
- Do: find a project for a worktree's files with findProjectRoot, and for what the repository shares with guardedRoot in base/hook.ts, judging by the branch of the session's own folder.

## 2026-12-24

- Symptom: trying in Bash how git names the hooks folder for a value of the key core.hooksPath, in a throwaway repository, was refused before it ran.
- Cause: the installed plugin's shell guard refuses any line that sets that key with git config, whatever repository the line acts in.
- Do: try a value for one command with git -c, as git -c core.hooksPath=.githooks rev-parse --git-path hooks; a test sets it in the temporary repository that it made, through mustGit, and in no other.

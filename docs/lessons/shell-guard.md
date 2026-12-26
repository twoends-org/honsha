# Lessons: shell-guard

## 2026-12-24

- Symptom: The shell guard let git commit -m"$(cat msg)" --no-verify through: with the substitution taken out, -m looked bare, and the next word was skipped as its value.
- Cause: A substitution glued to an option may carry the option's value, or =value, so the word's literal part cannot say alone whether the next word is the value.
- Do: In modules/guards/shell.ts, know an option by literal(word), but take the next word as its value only where the word as the line gives it is the option and nothing more.

## 2026-12-24

- Symptom: Each of three rounds of a review found a place where bash takes case or esac as a keyword and the shell guard did not, or the reverse, so that a line built for it hid a refused command.
- Cause: Counting case and esac only where bash takes them as keywords copies bash's grammar of reserved words by hand, and each place that the copy misses opens a hole again.
- Do: In modules/guards/shell.ts, refuse a line whose construct the guard cannot read as the shell does, rather than read it more finely: commandsOf gives the reason for the session in place of the commands, one for each such construct.

## 2026-12-24

- Symptom: once a folder was judged by the repository or worktree that holds it, the shell guard stood aside in a worktree whose branch holds no profile, though from there a line reaches the same branches, remotes and git's own folder as from the project's main folder.
- Cause: the edit guard judges files, which are a worktree's own; the shell guard judges lines of git, whose branches, remotes, configuration and hooks the worktrees of a repository share.
- Do: find a project for a worktree's files with findProjectRoot, and for what the repository shares with guardedRoot in base/hook.ts, judging by the branch of the session's own folder.

## 2026-12-24

- Symptom: trying in Bash how git names the hooks folder for a value of the key core.hooksPath, in a throwaway repository, was refused before it ran.
- Cause: the installed plugin's shell guard refuses any line that sets that key with git config, whatever repository the line acts in.
- Do: try a value for one command with git -c, as git -c core.hooksPath=.githooks rev-parse --git-path hooks; a test sets it in the temporary repository that it made, through mustGit, and in no other.

## 2026-12-26

- Symptom: round after round, a review found a line of PowerShell where the shell guard took an `=` or the end of a block for the start of a new command and it was not, or the reverse, as `$out.'acme/app' = gh pr merge 3`, and so a line that hid a refused command.
- Cause: whether a command begins there is PowerShell's grammar, which depends on the kind of statement, on the sign before and on quotes that are out of the word by then: each rule that copied a part of it left a case out.
- Do: in `commandsOf` of modules/guards/shell.ts, where the grammar leaves a doubt give both readings (`mayBegin`), and let a refusal of either refuse the line: add no rule that chooses between them. A reading in doubt takes no refusal away: it may put the guard on the default branch, and never takes it off, which only a plain `git switch` or `git checkout` does.

## 2026-12-26

- Symptom: round after round, a review found one more command of `gh` that the guard let through, as the ones that add a key to a repository, that move a branch or that ask for more rights.
- Cause: the guard named what is refused, so whatever nobody had thought of went on, and so would each command that a later version of the program adds.
- Do: for a program of which a session needs little, name what goes on, as `modules/github/commands.ts` does, refuse the rest, and tell in the refusal what the list holds. Refuse too a word of which the line does not say what it is, as one from a variable, where it may be the command's name or change what the command does; not where it can only be a number or a text.

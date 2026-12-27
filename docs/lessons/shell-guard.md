# Lessons: shell-guard

## 2026-12-24

- Symptom: The shell guard let git commit -m"$(cat msg)" --no-verify through: with the substitution taken out, -m looked bare, and the next word was skipped as its value.
- Cause: A substitution glued to an option may carry the option's value, or =value, so the word's literal part cannot say alone whether the next word is the value.
- Do: In modules/guards/shell.ts, know an option by withoutSubstituted(word), but take the next word as its value only where the word as the line gives it is the option and nothing more.

## 2026-12-24

- Symptom: Each of three rounds of a review found a place where bash takes case or esac as a keyword and the shell guard did not, or the reverse, so that a line built for it hid a refused command.
- Cause: Counting case and esac only where bash takes them as keywords copies bash's grammar of reserved words by hand, and each place that the copy misses opens a hole again.
- Do: In base/shell-line.ts, refuse a line whose construct the guard cannot read as the shell does, rather than read it more finely: commandsOf gives the reason for the session in place of the commands, one for each such construct.

## 2026-12-24

- Symptom: once a folder was judged by the repository or worktree that holds it, the shell guard stood aside in a worktree whose branch holds no profile, though from there a line reaches the same branches, remotes and git's own folder as from the project's main folder.
- Cause: the edit guard judges files, which are a worktree's own; the shell guard judges lines of git, whose branches, remotes, configuration and hooks the worktrees of a repository share.
- Do: find a project for a worktree's files with judgedRoot in base/paths.ts, and for what the repository shares with guardedRoot in base/hook.ts, judging by the branch of the session's own folder.

## 2026-12-24

- Symptom: trying in Bash how git names the hooks folder for a value of the key core.hooksPath, in a throwaway repository, was refused before it ran.
- Cause: the installed plugin's shell guard refuses any line that sets that key with git config, whatever repository the line acts in.
- Do: try a value for one command with git -c, as git -c core.hooksPath=.githooks rev-parse --git-path hooks; a test sets it in the temporary repository that it made, through mustGit, and in no other.

## 2026-12-26

- Symptom: round after round, a review found a line of PowerShell where the shell guard took a sign for the start of a new command and it was not, or the reverse, and so a line that hid a refused command.
- Cause: whether a command begins there is PowerShell's grammar, which the guard copied by hand, and each rule left a case out, for a shell that a session need not use.
- Do: read the lines of Bash alone. base/hook-shell.ts finds the lines that name one of the guarded programs, and sends each of them that is of PowerShell to Bash, whatever it holds: teach the guard nothing of PowerShell.

## 2026-12-26

- Symptom: round after round, a review found one more command of `gh` that the guard let through, as the ones that add a key to a repository, that move a branch or that ask for more rights.
- Cause: the guard named what is refused, so whatever nobody had thought of went on, and so would each command that a later version of the program adds.
- Do: for a program of which a session needs little, name what goes on, as modules/github/commands.ts does, refuse the rest, and say what the list holds. Refuse too a word that the line does not tell, as one from a variable, where it may be the command's name or change what it does, and every command that xargs starts, which gives it such words, after those of the line or inside them.

## 2026-12-27, main-46a9bf2c85c4

- Symptom: in a project without `guards` the list of the commands of `gh` that a session may run held nothing, though `github` was on, and commands were denied one by one elsewhere in its place.
- Cause: the list was of the module of the host, and the refusal of another module, which a project can turn off alone.
- Do: have the module that knows a program refuse its commands too, as `Host.program` does in base/hook-shell.ts, and leave to `guards` what is of git alone.

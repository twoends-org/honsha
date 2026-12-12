# Lessons: shell-guard

## 2026-12-12, 0009-guard-skipped-hooks

- Symptom: The shell guard let git commit -m"$(cat msg)" --no-verify through: with the substitution taken out, -m looked bare, and the next word was skipped as its value.
- Cause: A substitution glued to an option may carry the option's value, or =value, so the word's literal part cannot say alone whether the next word is the value.
- Do: In scripts/lib/gate.ts, know an option by literal(word), but take the next word as its value only where the word as the line gives it is the option and nothing more.

## 2026-12-12, 0016-guard-case-and-climb

- Symptom: Each of three rounds of review of 0009 found a place where bash takes case or esac as a keyword and the shell guard did not, or the reverse, so that a line built for it hid a refused command.
- Cause: Counting case and esac only where bash takes them as keywords copies bash's grammar of reserved words by hand, and each place that the copy misses opens a hole again.
- Do: In scripts/lib/gate.ts, refuse a line whose construct the guard cannot read as the shell does, rather than read it more finely: commandsOf gives null, answered by both refusals with UNREAD_LINE, which names case alone, so a second construct needs a reason of its own.

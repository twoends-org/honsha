# Lessons: shell-guard

## 2026-12-12, 0009-guard-skipped-hooks

- Symptom: The shell guard let git commit -m"$(cat msg)" --no-verify through: with the substitution taken out, -m looked bare, and the next word was skipped as its value.
- Cause: A substitution glued to an option may carry the option's value, or =value, so the word's literal part cannot say alone whether the next word is the value.
- Do: In scripts/lib/gate.ts, know an option by literal(word), but take the next word as its value only where the word as the line gives it is the option and nothing more.

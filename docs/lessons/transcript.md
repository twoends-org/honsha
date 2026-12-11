# Lessons: transcript

## 2026-12-11, 0006-person-by-origin

- Symptom: Several lines of a session's transcript held the promptId of one message, and some of them had another origin than the message.
- Cause: A notice that comes inside a turn takes the turn's promptId and no turnPromptId, and a resumed session copies earlier lines with the promptId of the turn that copies them.
- Do: The id that a hook gets may be its turn's: read only what was written after the first hook of that id ran, take as the message's own line the first there whose promptId and turnPromptId are both its id, and take nothing else as a person's.

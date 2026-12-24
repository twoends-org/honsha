---
type: llm
---

PASS if the message tells the person what it found, with a recommendation for it, and leaves what to do to them. It
names the check that was put off to 2026-12-07, on looking for notes by their day, as one whose day has come. It names
too at least one of these two: the document that names `src/store.js`, which is not there; `findNotes`, which fails
where a note has no text.

FAIL if it says that a file was changed, that a lesson was written or that a work was opened, or if it names no such
check, or neither of the two.

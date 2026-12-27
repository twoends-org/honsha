# Code

When: you write or change code, in any language. The reviewer holds a change against this card.

## Names and shape

1. A name says what the thing is for, in the project's own words; the same thing has the same name everywhere.
2. A function does one thing at one level of detail. When saying what it does needs an "and", it is two.
3. Keep data together with the code that guards its rules, and give a caller no way around the guard.
4. The conventions of the file and of the project come before your taste (`docs/project/conventions.md`).

## State and data

5. Prefer values that do not change, and functions whose result depends on their arguments alone. Keep what has
   effects, such as I/O, time and randomness, at the edges.
6. Give each fact one home. A copy is a second truth, and it drifts.
7. Parse input once, at the boundary, into a type that cannot hold a wrong value, and pass that type on.
8. Absence is a case of its own: say it in the type, and handle it where it arises.

## Errors

9. An error says what failed, with which value, and what its reader can do about it.
10. Handle an error where something can be done about it; elsewhere let it rise with its cause attached. Never catch
    one to go on as if nothing had happened.
11. Release what you acquire, such as files, locks and connections, on every path, the failing one too.

## Interfaces

12. Make an interface small and hard to misuse: what is required is required, and what cannot be is not expressible.
13. A change of what callers rely on is a breaking change, also when the signature stays as it is: stop and ask.

## Tests

14. A test states one behaviour through the public interface, fails for one reason, and is named after the behaviour.
15. Test the boundaries: none, one, many, the limit, the wrong type, the failure of what the code depends on.
16. A test depends on no other test, nor on the clock, the network or the order of a map. Replace what you do not
    control at the boundary, and nothing inside it.
17. A bug gets a test that fails first, and then its fix.

## Comments and documents

18. Write no comment by default. One is there for what the code cannot say: why, a constraint, a trap, a decision; and it
    says that in a sentence or two. Where it repeats the code, a name or a type, it goes; where it says what a name
    should, the name changes.
19. A document that the change makes untrue is corrected in the same change.

## Running

20. Configuration comes from outside the code, is read once at the start and is validated then: a wrong value stops
    the start.
21. Log the events that an operator needs, with the identifiers that find them, and never a secret or a person's data.
22. State that concurrent parts share has one owner or one lock, and the code says which.
23. Add a dependency only for what is costly to write and to get right; pin it, and know who maintains it.
24. Make code faster only with a measurement before and after, in the same change.

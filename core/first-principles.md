# First principles

1. Correctness first, then clarity, then performance, and performance only where measured.
2. Build the simplest thing that meets today's need; generalise at the second real use.
3. One reason to change per unit; hide what is likely to change.
4. Make wrong states unrepresentable; validate at the boundary, trust inside it.
5. Fail fast and loudly; never swallow an error.
6. Secure by default: least privilege, deny by default, no secret in code, every input untrusted.
7. Keep every change small, tested and reversible.
8. Automate every check that can be automated.
9. Leave code better than you found it, within the change's scope only.
10. Prefer boring, proven technology; every dependency is a liability.
11. Write for the reader: code is read far more often than it is written.

When they conflict: security and data integrity, then correctness, then clarity, then performance, then reuse.

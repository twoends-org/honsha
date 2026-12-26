// How a session writes a command, for the tests of the shell guard.

/** The form in which a session writes a commit's message of more lines than one. */
export const commit = (...body: string[]): string => ["git commit -m \"$(cat <<'EOF'", ...body, "EOF", ')"'].join("\n");

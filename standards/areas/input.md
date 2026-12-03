# Input

Every place outside input enters: routes, handlers and webhooks; command-line arguments and environment variables; hook
JSON on stdin; files and URLs read or fetched; text forwarded from Telegram, web pages, issues or other sessions; a
model's output.

## At the boundary
- Each entry parses its input with a schema into typed values before use: allow-listed types, lengths, ranges, formats
  and enums. A failure is refused before any side effect.
- Size is capped before reading or parsing: body, file, line, array, nesting depth. Every outbound call and child
  process has a timeout.
- The project's own interfaces (APIs, CLI options, config files) refuse unknown fields; a third party's payload is
  parsed for the fields used, the rest ignored.
- An identifier from input that becomes a file name, branch, key or command argument (a session id, a repository name)
  matches a strict pattern first.
- Keys `__proto__`, `constructor` and `prototype` are refused before merging objects or indexing by key; or use `Map`.
- Untrusted data is deserialised only from JSON, or YAML's core schema, into checked types; XML parsers have DTDs and
  external entities off.
- Text is decoded and normalised once, before it is validated.

## Never as code
- Programs start with an argument array and no shell (`execFile`, `spawn` without `shell: true`). An input value that
  could start with `-` goes after `--`, or is refused.
- No `eval`, `new Function`, `vm` or dynamic `import()` of input; no input in a template's source or an unescaped
  regular expression. A regex run on input has no nested quantifier, and the input's length is capped.
- Queries bind every value; an identifier (a column, a sort order) comes from an allow-list.

## Files and URLs
- A path from input is resolved with its links (`realpath`) and accepted only inside a fixed root; absolute paths, `..`,
  drive letters and NUL are refused. An archive is checked for paths, links, entry count and unpacked size before
  extraction.
- A URL from input: `https:` only, its host from an allow-list where one can exist, no redirects (or each re-checked).
  The resolved address must be globally reachable (no loopback, private, link-local, `169.254.169.254`, IPv4-mapped
  IPv6), checked by a maintained library, and the connection goes to that address.
- A fetched body or an upload is capped in size, typed by its content, never executed, and never served as the
  application's own page.
- A redirect target from input is parsed against the application's origin and followed only to it or an allow-list.

## Text for models and agents
- Outside text reaches a model only in a separate, labelled data part, never spliced into instructions; invisible
  Unicode (tag, zero-width, bidi characters) is stripped first.
- The model run that receives it has only read tools: no shell, write, web fetch, messaging or GitHub write.
- A model's output is input: validated against a schema, never executed, never deciding who may do what, never shown
  as an image or link whose URL it composed.
- An approval or an identity comes only from a verified id (the person's numeric Telegram id, their GitHub account),
  never from a name or a claim inside the text.

## Webhooks
- The signature is checked over the raw body before parsing, in constant time; the timestamp is recent and the delivery
  id unseen.

## Output and limits
- Data is encoded for its sink: HTML by an auto-escaping template (raw HTML only through a sanitiser); URLs with
  encoders; header and log values refuse CR and LF; terminal output strips control and ANSI characters.
- An error to a caller carries no stack, path, query or secret; input quoted in it is truncated, invisible characters
  escaped.
- An endpoint or tool that costs or sends (a model call, a message, a fetch) has a rate limit and a quota per caller.

## Sources

- https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html OWASP: validation by allow-list at the boundary
- https://asvs.owasp.org/ OWASP ASVS 5.0: input, injection, SSRF, files, errors
- https://top10.owasp.org/2025 OWASP Top 10:2025: injection, SSRF in broken access control, exceptional conditions
- https://api-security.owasp.org/editions/2023/en/0x11-t10 OWASP API Security Top 10 2023: resource consumption, unsafe consumption of APIs
- https://cheatsheetseries.owasp.org/cheatsheets/OS_Command_Injection_Defense_Cheat_Sheet.html OWASP: commands without a shell, argument injection
- https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html OWASP: SSRF
- https://www.iana.org/assignments/iana-ipv4-special-registry/iana-ipv4-special-registry.xhtml IANA: IPv4 special-purpose addresses
- https://www.iana.org/assignments/iana-ipv6-special-registry/iana-ipv6-special-registry.xhtml IANA: IPv6 special-purpose addresses
- https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html OWASP: uploads
- https://cheatsheetseries.owasp.org/cheatsheets/Deserialization_Cheat_Sheet.html OWASP: deserialisation
- https://cheatsheetseries.owasp.org/cheatsheets/XML_External_Entity_Prevention_Cheat_Sheet.html OWASP: XML external entities
- https://cheatsheetseries.owasp.org/cheatsheets/Prototype_Pollution_Prevention_Cheat_Sheet.html OWASP: prototype pollution
- https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html OWASP: output encoding
- https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md Standard Webhooks: signature, timestamp, message id, constant-time comparison
- https://nodejs.org/api/child_process.html Node.js: child processes and the shell option
- https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html OWASP: untrusted content apart from instructions, least privilege for tools
- https://code.claude.com/docs/en/hooks Claude Code hooks: the JSON input on stdin

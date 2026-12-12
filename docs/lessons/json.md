# Lessons: json

## 2026-12-12, 0010-json-error-without-text

- Symptom: where honsha.json was no JSON, the start context told the session the parser's own message, which quoted a piece of the file's text in the plugin's own voice.
- Cause: Node's JSON.parse quotes up to about twenty characters of the text around the token that it did not expect, and gives the line and the column, at the end of its message, for some errors alone.
- Do: read every file of one JSON object with parseObject in scripts/lib/json.ts, which keeps of the parser's message only the line and the column, as digits; build no error from a JSON.parse message anywhere else.

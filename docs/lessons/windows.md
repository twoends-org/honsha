# Lessons: windows

## 2026-12-11, 0004-launcher-node-lookup

- Symptom: an assessment asks whether a node.exe, node.cmd or node.bat that a project holds runs in place of Node.js when Claude Code starts the hooks of hooks/hooks.json on Windows, which name node without a folder.
- Cause: Claude Code sets NoDefaultCurrentDirectoryInExePath when it starts and hands it to the hooks: started without it, Claude Code 2.1.340 ran no planted node.exe, node.cmd or node.bat from the session's folder, through args or the shell. cmd looks there unless it is set, so bin/honsha.cmd sets it.
- Do: leave hooks/hooks.json naming node, which the plugin cannot name by a path anyway. To check a newer Claude Code, start it without the variable from a folder that holds a copy of node.exe, with a SessionStart hook that writes down process.execPath.

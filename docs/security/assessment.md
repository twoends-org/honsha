# Security assessment

- Assessed: 2026-12-11
- Commit: de042f1420fbc8a2247b1df43df6364b9d006a1f
- Work: 0002-assessment
- Findings: 1 high

## Scans

- secrets, gitleaks: no secret in the history
- dependencies, osv-scanner: no dependency with a known vulnerability

## Findings not committed

Anyone can read this repository (`public` in `honsha.json`), so what was found is not written here. The whole
report is on the machine that made the assessment, in the plugin's folder inside git's own: `assessment/0002-assessment/security-report.md`.

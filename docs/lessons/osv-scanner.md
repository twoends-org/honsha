# Lessons: osv-scanner

## 2026-12-24

- Symptom: a package that a lockfile takes from a git address or at no exact version comes out of osv-scanner's report, with --all-packages, as any other: nothing in it says where the package comes from, and what a manifest leaves open is given at the version of that day.
- Cause: the report (osv-scanner 2.7.1) holds a package's name, version, ecosystem and purl alone, and it resolves the open versions of some manifests by asking a service as it runs, so two reports made one after the other give the same version for both.
- Do: take from two reports names and versions alone, as honsha dependencies does, and read the lockfile's own diff for an address or a checksum that changed.

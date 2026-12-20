# Roadmap

## v0.1 — Org management (this release)
- [x] Add production / sandbox / My Domain orgs via browser sign-in
- [x] List, search, open, set default / Dev Hub, log out
- [x] Org details with token redaction
- [x] SOQL runner, anonymous Apex runner
- [x] Command log, demo mode, macOS + Windows builds in CI

## v0.2 — Everyday jobs (this release)
- [x] Orgs grouped into Production / Sandbox / Scratch / Dev Hub sections
- [x] Deploy & retrieve metadata (pick a project folder, validate, deploy)
- [x] Run Apex tests with results and coverage
- [x] Debug logs viewer
- [x] Rename aliases
- [x] Org limits with usage bars, SOQL CSV download
- [ ] Create / delete scratch orgs and sandboxes
- [ ] Clean up expired scratch orgs (`sf org list --clean`)

## v0.3 — Data
- [ ] CSV / Excel / JSON import & export (Bulk API)
- [ ] Record viewer/editor with change preview
- [ ] SOQL autocomplete from org schema

## Later
- [ ] Signed + notarized macOS builds, signed Windows installer, auto-update
- [ ] Org health checks (API version, connected status)
- [ ] Package build / install
- [ ] Code scanning (Salesforce Code Analyzer)

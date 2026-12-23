# Changelog

## 0.4.0 — 2026-12-23

- New UI: slate sidebar with Active connection card and section
  navigation (Connections, Org Info, Query, Anonymous Apex, Apex
  Tests, Debug Logs, Deploy & Retrieve); Connections home view with
  search, type filter chips, group-by-type / flat list, status pills
  and per-org actions menu; redesigned Add a connection dialog with
  sign-in radio cards. Light and Dark mode both restyled

## 0.3.3 — 2026-12-22

- Fix: orgs whose login URL is login.salesforce.com (the production
  login URL) could appear under Sandboxes. Classification now follows
  the Salesforce standard — login.salesforce.com means production,
  test.salesforce.com / *.sandbox.* domains mean sandbox — and the
  Overview shows the standard login URL for the org kind

## 0.3.2 — 2026-12-22

- Fix: authorising an org as a different user could silently pick the
  previous user, because the browser still held their Salesforce
  session. Add org now logs the browser session out first by default
  ("Ask for username/password" checkbox), so Salesforce always asks
  who is signing in

## 0.3.1 — 2026-12-22

- Moved Support and theme controls to the top of the sidebar: compact
  ♥ Support beside Add org, sun/moon theme icon in the brand row

## 0.3.0 — 2026-12-22

- Light / Dark mode toggle in the sidebar; choice is remembered, and
  the first launch follows your system setting

## 0.2.9 — 2026-12-21

- Toast messages auto-dismiss: success after 2 seconds, errors after 6

## 0.2.8 — 2026-12-21

- Sidebar Refresh / Command log buttons: smaller, equal width, one line

## 0.2.7 — 2026-12-21

- Update donation UPI ID to `sahildholpuria@ptyes` (app dialog + README)

## 0.2.6 — 2026-12-21

- Proper Windows CLI detection: scan PATH for `sf.cmd` (both the npm
  global install and the official installer at
  `C:\Program Files\sf\bin\sf.cmd`) and run the CLI's JS entry point
  with its bundled Node — v0.2.5 only checked for `sf.exe`

## 0.2.5 — 2026-12-21

- Fix Windows Salesforce CLI detection: check `sf.exe` and its usual
  install folders, and run the npm install (`sf.cmd` shim cannot be
  spawned directly) via its JS entry — no more false "CLI not found"

## 0.2.4 — 2026-12-21

- Salesforce Lightning (SLDS) theme throughout: Salesforce Sans font stack,
  brand blue #0176d3, navy #032d42 sidebar, #f3f3f3 page, white cards with
  #dddbda borders, 4px radii, underline tabs, SLDS buttons/badges/tables

## 0.2.3 — 2026-12-21

- "♥ Support this project" button in the sidebar, opening a dialog with
  PayPal and UPI donation options; donation links also in the README and
  GitHub's Sponsor button (FUNDING.yml)

## 0.2.2 — 2026-12-21

- Medium, authentic density: smaller buttons and text (34px buttons, 13.5px
  labels), tighter sidebar, tabs, cards and tables — closer to a professional
  desktop tool than a touch UI

## 0.2.1 — 2026-12-21

- New UI: dark glass sidebar, gradient accents, pill tabs, softer cards and
  shadows, coloured org badges, polished tables, dialogs and code blocks
- Fully responsive at every window size: compact sidebar on tablets, the
  sidebar becomes a top bar with swipeable org chips in small windows, and
  actions/tabs/dialog adapt down to phone width. The window can now shrink
  to 380px wide (was locked at 900px)

## 0.2.0 — 2026-12-20

- Orgs are grouped into sections: Production, Sandboxes, Scratch orgs, Dev Hubs
- Org limits with usage bars on the Overview tab
- Apex tests tab: run all local tests or named classes, with code coverage
- Debug logs tab: list logs and read them in the app
- Deploy / Retrieve tab: pick a project folder, validate (dry run), deploy
  with a test level, or retrieve — production deploys ask first
- Rename an org's alias; download SOQL results as CSV
- Fixes from v0.1.0 testing: opens on your default org, cleaner command preview

## 0.1.0 — 2026-12-19

First release.

- Add production, sandbox and My Domain orgs through a graphical sign-in flow (`sf org login web`) — no terminal needed.
- List and search all authenticated orgs; open orgs; set default org / Dev Hub; log out.
- Org details with token redaction, SOQL query runner, anonymous Apex runner with production confirmation.
- Command log showing every `sf` command run.
- Demo mode with sample orgs.
- macOS (Apple silicon + Intel) and Windows (x64 + ARM64) builds via GitHub Actions.

# Changelog

## 0.7.1 — 2026-12-30

- **Log in again** for expired/disconnected orgs: prominent button in
  the sidebar, org header, Overview and right-click menu. Re-runs web
  login with the same alias, the correct login page for the org kind
  (sandbox → test.salesforce.com, production → login.salesforce.com,
  stored My Domain → that domain), a fresh browser session, and
  default/Dev Hub preserved
- Faster login: shorter fresh-session wait and a single org-list
  refresh after login (no per-org display calls)

## 0.7.0 — 2026-12-27

- Full UI audit fixes: tabs fit without clipping, duplicate Collapse
  button and Recent section removed (orgs shown once per kind +
  Favourites), dialog command preview wraps cleanly, larger click
  targets, better muted-text contrast, consistent spacing
- Much smaller downloads: Windows installer is now a single x64 build
  (was x64+ARM64 in one file, ~231 MB → roughly half; ARM Windows runs
  it via emulation), maximum compression, English-only Electron
  locales, and bundled libraries are no longer packed twice

## 0.6.1 — 2026-12-26

- macOS traffic lights aligned with the toolbar; collapsed sidebar rail
  is wider with a visible expand button and tooltips, and shows each
  org once
- Tabs get fade edges + chevron scroll buttons when they overflow
- Wider content area on large windows; sidebar scrollbar hides until hover

## 0.6.0 — 2026-12-26

- **Cleaner toolbar** — Refresh status, Scratch org and Command log stay
  visible; Clean expired, Export/Import connections and Settings moved
  into a **••• More** glass menu
- **Sidebar org avatars** — coloured initial circles (deterministic per
  org) with a status dot, so orgs are recognisable at a glance
- **Tab icons** — every section tab now has a small icon
- **Table polish** — sticky table headers, clearer row hover, and Users
  "Last login" shown relative ("2 days ago", "Never") with the full
  date on hover
- **Sidebar version** — app version at the bottom of the sidebar, with
  an "Update available" badge when a newer release exists

## 0.5.7 — 2026-12-26

- Users list: **Log in as** button moved right after the user's name

## 0.5.6 — 2026-12-26

- Header truly fixed: app shell is fixed-height and only the content
  scrolls, so the toolbar (search, Refresh status, Scratch org, Clean
  expired, Command log, Export/Import), org header and tabs stay
  stuck on top
- Org header section is now a rounded card, matching the org detail
  section below it

## 0.5.5 — 2026-12-24

- Sticky header: toolbar, org header and tabs stay fixed on top while content scrolls

- **Log in as user** in the Users tab: per-row button + selected-user
  action open the browser signed in as that user (Salesforce
  `servlet.su` login-as via a CLI frontdoor URL). HIG confirm explains
  the org setting ("Administrators Can Log in as Any User") and
  permission needed, with an extra production warning; inactive users
  are disabled. The frontdoor URL is a live credential — opened in
  the main process only, never shown or logged (sid/otp redacted)


## 0.5.4 — 2026-12-24

- Custom Mac popup menus replace every native dropdown (test level,
  sandbox license, scratch Dev Hub/edition, users filter, export
  format, copy target/mode, logging user/duration, backup schedule,
  recent/saved queries): chevron popup button, translucent glass
  menu, checkmark on the current value, accent highlight, full
  keyboard support (arrows/Home/End/Enter/Esc, type-ahead),
  opens upward near the window bottom, listbox/option ARIA roles
- Liquid Glass touch (macOS Tahoe language, HIG-tasteful): glass
  material on the floating/navigation layer only — toolbar, sidebar,
  segmented tab capsule, dialogs, command palette, alerts, context
  and popup menus get backdrop blur+saturate, specular top-edge
  highlight and layered soft shadows; capsule search/primary
  buttons with inner glow; ambient colour behind the glass;
  content cards stay solid for readability; Dark Mode glass
  variants; Reduce Transparency falls back to solid surfaces
- Navigation UX: favourite orgs (star toggle, Favourites section,
  persisted), Recent orgs section, ⌘[ / ⌘] org back/forward
  history, each org remembers its last tab, tab bar arrow-key
  navigation with roving tabindex, scroll position preserved
  per tab, button press + menu pop + tab fade micro-interactions
  (all Reduce Motion safe)

## 0.5.3 — 2026-12-24

- Org detail page properly responsive: Instance / Org ID / Edition /
  Login URL / Username / Status and full org details are now a clean
  label-above-value field grid at every window size; long URLs and IDs
  truncate with a tooltip instead of stretching or clipping, with
  copy buttons (check-mark feedback) on Org ID, username and URLs.
  Limits bars, licenses table, health findings and rename reflow
  cleanly; same treatment for the record viewer, user detail, schema
  field table and backup history
- Mac UX: collapsible sidebar rail (⌃⌘S / Ctrl+B, persisted, org
  initials + status dots + tooltips), right-click org context menu
  (Open, Open Setup, Set as default, Rename, Copy username, Log out),
  native menu bar (OrgDesk / File / Edit / View / Window / Help with
  About, Settings, Check for Updates, toggle sidebar/theme), window
  size/position remembered between launches, Esc closes
  dialogs/palette/record panel, focus-visible rings everywhere
- Empty states with icon + guidance (no orgs, logs, jobs, results,
  backups) and loading skeletons instead of blank panels
- Apple Human Interface Guidelines pass: macOS type scale (22/17/13/11)
  and 8pt spacing tokens, 20px content margins, 252px source-list
  sidebar; on/off settings are now HIG switches (settings, fresh
  login, Tooling API, coverage, auto-refresh, metadata backup) while
  checkboxes remain for multi-select lists; all confirmations are HIG
  alerts with a verb button (Delete / Log Out / Deploy…, red when
  destructive) and Cancel to its left, Return/Esc handling; dialogs
  present as sheets; systemRed destructive colour, hairline separators,
  lighter elevated surfaces in Dark Mode, ≥28px hit targets, and
  Reduce Motion respected; standard shortcuts completed (⌘N, ⌘R, ⌘K,
  ⌘,, ⌘W, ⌘Q, ⌃⌘S) in menus and keyboard

## 0.5.2 — 2026-12-24

- macOS-grade UI polish: SF system typography, inline SVG icons
  (no emoji/glyph buttons), translucent native toolbar with grouped
  actions and macOS-style ⌘K search field, segmented-control tabs,
  refined navy sidebar with pill selection, hairline cards/tables,
  native traffic-light inset on Mac (hiddenInset title bar)
- Utility buttons redesigned: sidebar is clean (orgs + CLI status only);
  a slim toolbar above the org header holds ⌘K search, Refresh status,
  Scratch org, Clean expired, Command log, Export/Import and Settings —
  equal 32px SLDS buttons, icons-only on narrow windows. The duplicate
  list-only Refresh merged into Refresh status

## 0.5.1 — 2026-12-24

Responsive UI polish (same Salesforce Lightning theme):

- Active tab now scrolls into view in the 15-tab bar; fade edges on the
  tab bar and org chips hint at more content; compact tab sizing on
  small windows
- Small-window sidebar fixed: Add org back at the top, footer buttons
  wrap instead of clipping (no more horizontal overflow at 380px)
- Tables, forms, dialogs, command palette and settings fit small
  screens; verified every tab at 1440/1024/820/700/560/420/380px,
  light and dark, with zero page overflow

## 0.5.0 — 2026-12-24

Phase A + B feature expansion, same Salesforce SLDS look:

- **Scratch orgs** — create from a Dev Hub (edition, 1–30 days, alias),
  delete a scratch org, clean expired scratch sign-ins
- **SOQL** — Tooling API toggle, recent + saved queries, result filter,
  copy JSON, save as Excel, delete selected records, click an Id to view
  and edit the record (change preview, confirm first)
- **Anonymous Apex** — saved scripts, run selection
- **Debug logs** — delete selected/all, turn on logging for a user
  (TraceFlag, 30m/2h/24h)
- **Jobs** — abort async jobs, unschedule scheduled jobs, auto-refresh
- **Deploy** — deployment status list with cancel, compare project vs org
- **Users** — freeze/unfreeze, generate password (shown once, never
  logged), permission set list/assign/remove
- **Packages** — install by 04t ID, Dev Hub package + version lists
- **Sandboxes** — refresh (type-to-confirm), clone from a source sandbox
- **Overview** — licenses + inactive-user count, health check findings
- **Schema diagram** — tick objects, draggable SVG cards with lookup
  lines, zoom, copy Mermaid, download SVG
- **Excel** — import .xlsx/.xls, export CSV/Excel/JSON
- **Copy records between orgs** — check counts first, insert or upsert
  on Id (lookup IDs kept as-is)
- **Backup v2** — back up all objects with manifest, history, restore
  with count compare, daily/weekly schedule while the app is open
- **Connections export/import** (no tokens), **settings** (hide tabs,
  command bar), **command palette** (Ctrl/Cmd+K), tab shortcuts
  (Ctrl/Cmd+1–9,0), syntax highlighting in editors, and an update check
  against GitHub releases on startup

## 0.4.0 — 2026-12-24

Nine new tabs, same Salesforce SLDS look:

- **Schema** — searchable object list; click an object for its fields
  (name, label, type, required, references)
- **Users** — read-only user list with profile, role, active status and
  last login, plus search and active/inactive filter
- **Jobs** — scheduled jobs and recent async Apex jobs with status/errors
- **Packages** — installed packages with namespace and version
- **Import & Export** — export an object's fields to CSV; import a CSV
  with Bulk API upsert on an external ID field (confirm first, extra
  warning on production)
- **GraphQL** — query editor with sample, pretty-printed JSON result;
  mutations ask for confirmation
- **Sandboxes** — list a production org's sandboxes, create one
  (Developer / Developer Pro / Partial / Full), delete one with a
  strong confirmation
- **Code Analyzer** — scan a local project folder and see violations in
  a table; one-click install of the Code Analyzer plugin if missing
- **Backup** — one CSV per object (all fields, up to 2000 rows) into a
  chosen folder, with optional metadata retrieve

## 0.3.4 — 2026-12-24

- New **↻ Refresh org status** button in the sidebar: checks every
  org live against Salesforce (not just the saved sign-in list) and
  shows the real status per org — Connected, Session expired,
  Expired (scratch org past its expiry date) or Not connected — with
  a summary toast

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

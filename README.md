# OrgDesk

**A friendly desktop GUI for the Salesforce CLI — manage production, sandbox and scratch orgs on macOS and Windows, without the terminal.**

[![CI](https://github.com/Sahildholpuria/orgdesk/actions/workflows/ci.yml/badge.svg)](https://github.com/Sahildholpuria/orgdesk/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/Sahildholpuria/orgdesk)](https://github.com/Sahildholpuria/orgdesk/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

OrgDesk is a thin, honest layer over Salesforce's official CLI (`sf`, formerly SFDX). Every button runs a real `sf` command on your computer, and the built-in **Command log** shows you exactly what ran. Anything you do in OrgDesk, you could also do in Terminal — OrgDesk just means you don't have to.

The UI follows Salesforce's own **Lightning Design System (SLDS)** — Salesforce Sans, brand blue, navy navigation, underline tabs and the SLDS loading spinner — so it feels like a Salesforce product. It has **Light and Dark mode** (the ☾/☀ toggle at the top of the sidebar; your choice is remembered, and the first launch follows your system setting) and it's fully responsive, from a full desktop window down to a narrow 380px window.

> OrgDesk is a community project. It is not made by, endorsed by, or affiliated with Salesforce. Salesforce and Salesforce CLI are trademarks of Salesforce, Inc.

## Screenshots

| Light mode — org overview | Dark mode |
| --- | --- |
| ![OrgDesk light mode](docs/screenshots/overview-light.png) | ![OrgDesk dark mode](docs/screenshots/overview-dark.png) |

| Add an org (browser sign-in, no terminal) | SOQL query with results |
| --- | --- |
| ![Add an org in OrgDesk](docs/screenshots/add-org.png) | ![SOQL query in OrgDesk](docs/screenshots/soql.png) |

## Install

**macOS — recommended (no Gatekeeper warning):**

```bash
curl -fsSL https://raw.githubusercontent.com/Sahildholpuria/orgdesk/main/install.sh | bash
```

This downloads the latest release and installs OrgDesk into `/Applications`. OrgDesk isn't code-signed with Apple yet (that costs $99/year), so a browser-downloaded `.dmg` triggers macOS's "Apple could not verify…" warning; apps fetched with `curl` don't get that quarantine flag, so this route opens cleanly. Prefer to read first? [install.sh](install.sh) is short. Re-run the same command any time to update.

**Windows:** download `OrgDesk Setup x.y.z.exe` from the [latest release](https://github.com/Sahildholpuria/orgdesk/releases/latest) and run it. SmartScreen may warn because the installer isn't code-signed yet: **More info → Run anyway**.

**Manual Mac download:** grab the `.dmg` from the [latest release](https://github.com/Sahildholpuria/orgdesk/releases/latest). On first open, macOS may block it: **System Settings → Privacy & Security → Open Anyway**.

## Requirements

- macOS 12+ or Windows 10/11
- [Salesforce CLI](https://developer.salesforce.com/tools/salesforcecli) (`sf`) installed — OrgDesk detects it (including the Windows `sf.cmd` npm/installer layouts) and tells you if it's missing

## What it does

- **Add an org with buttons** — choose Sandbox, Production/Dev, or My Domain, give it an alias (e.g. `UAT`), and sign in on Salesforce's own login page in your browser. No terminal, no commands to remember.
- **Orgs grouped into sections** — Production, Sandboxes, Scratch orgs, Dev Hubs and Other, each with its own count — plus search, kind badges, default/Dev Hub markers and scratch expiry.
- **Open an org** in your browser in one click.
- **Session expired? Log in again** — one click re-runs web login with the same alias on the correct Salesforce login page for that org (sandbox, production or its My Domain), keeping default/Dev Hub.
- **Set the default org / default Dev Hub.**
- **Log out** of an org (with confirmation).
- **Org details** — instance URL, org ID, edition, login URL, and full `sf org display` output with tokens removed.
- **Org limits** with usage bars (API requests, storage, async Apex…).
- **Rename an alias** without touching your sign-in.
- **SOQL query runner** — Tooling API toggle, recent/saved queries, result filter, CSV/Excel/JSON download, delete selected records, click an Id to view/edit the record.
- **Anonymous Apex runner** — saved scripts, run selection, extra confirmation on production.
- **Apex tests** — run all local tests or named classes, with code coverage and a pass/fail table.
- **Debug logs** — list, read and delete logs; turn on logging for a user (TraceFlag).
- **Deploy / Retrieve** — validate, deploy, retrieve, deployment status with cancel, and compare your project against the org.
- **Schema** — searchable object list with fields, plus a draggable diagram (lookup lines, zoom, Mermaid/SVG export).
- **Users** — list with search/filter and relative last-login times; **Log in as** any active user in the browser (needs "Administrators Can Log in as Any User" in Setup), freeze/unfreeze, generate password (shown once), permission sets.
- **Jobs** — scheduled + async jobs; abort, unschedule, auto-refresh.
- **Packages** — installed packages, install by 04t ID, Dev Hub package/version lists.
- **Import & Export** — export CSV/Excel/JSON, import CSV/Excel with Bulk upsert, and copy records between orgs (check counts first).
- **GraphQL** — run GraphQL queries against the org and read pretty-printed JSON; mutations ask first.
- **Sandboxes** — list, create, clone, refresh (type-to-confirm) and delete sandboxes.
- **Code Analyzer** — scan your local project with Salesforce Code Analyzer and see violations in a table; installs the plugin for you if it's missing.
- **Backup** — per-object or all-objects backup with manifest, history, restore, and a daily/weekly schedule while the app is open.
- **Scratch orgs** — create from your Dev Hub, delete, clean expired sign-ins.
- **Overview insights** — licenses, inactive users, and a health check (powerful users, limits, failed jobs, coverage).
- **Command palette** (Ctrl/Cmd+K), tab shortcuts (Ctrl/Cmd+1–9,0), settings to hide tabs, connections export/import (no tokens, under the toolbar **••• More** menu), and an update check on startup (version + "Update available" badge at the bottom of the sidebar).
- **Command log** — every `sf` command OrgDesk ran, its duration and output.
- **Toast messages** that dismiss themselves, and the Salesforce SLDS spinner wherever something is loading.
- **Light / Dark mode** — one tap on the ☾/☀ icon at the top of the sidebar; remembered between launches.
- **Demo mode** — try the whole UI with sample orgs, no Salesforce CLI needed (see below).

## Support this project ♥

OrgDesk is free and open source, built for the Salesforce community. If it helps you, a small donation keeps it maintained — there's also a **♥ Support this project** button inside the app:

- **PayPal:** [paypal.me/sahildholpuria1](https://paypal.me/sahildholpuria1)
- **UPI (India):** `sahildholpuria@ptyes`

Thank you!

## Security model

- **OrgDesk never sees or stores your password.** Sign-in happens on Salesforce's login page via `sf org login web`; the Salesforce CLI keeps your sign-ins, encrypted, exactly as it does in Terminal.
- **No tokens in the UI.** Access tokens, auth URLs and passwords are stripped in the app's main process before anything is displayed or logged.
- **Fixed command allowlist, no shell.** OrgDesk can only run the specific `sf` commands listed in [`src/shared/sfCore.ts`](src/shared/sfCore.ts), always as an argument array — never a shell string — so an alias or query can't turn into an arbitrary command.
- **Nothing phones home.** No analytics, no telemetry. The only network traffic is the Salesforce CLI talking to Salesforce.

## FAQ

**What is a Dev Hub?**
A Dev Hub is an org (usually production, or a free Developer Edition org) with Dev Hub enabled in Setup — it's what lets you create scratch orgs. In OrgDesk, the **Dev Hubs** section lists those orgs, and **Set as Dev Hub** tells the CLI to use that org by default for scratch-org creation. If you only work with sandboxes and production, you can ignore it completely.

**OrgDesk says "Salesforce CLI not found" but `sf` works in my terminal.**
Update to the latest OrgDesk — older Windows builds couldn't run the `sf.cmd` shim that both the npm and installer versions of the CLI use. If it still happens, check `sf --version` works in a fresh terminal, then press **Refresh** in OrgDesk.

**Why does macOS warn that it "could not verify" OrgDesk?**
The installers aren't code-signed/notarized yet (Apple charges $99/year for that). Use the one-line installer above to avoid the warning, or right-click → **Open** / **System Settings → Privacy & Security → Open Anyway** once.

**Where are my orgs stored?**
Nowhere in OrgDesk. It reads them from the Salesforce CLI (`sf org list`) every time, so orgs you add in Terminal appear in OrgDesk and vice versa.

## How it maps to the CLI

| In OrgDesk | Command it runs |
| --- | --- |
| Add sandbox `UAT` | `sf org login web --instance-url https://test.salesforce.com --alias UAT --set-default --json` |
| Add production `Prod` | `sf org login web --instance-url https://login.salesforce.com --alias Prod --json` |
| Org list | `sf org list --json` |
| Open org | `sf org open --target-org UAT --json` |
| Org details | `sf org display --target-org UAT --json` |
| Org limits | `sf org list limits --target-org UAT --json` |
| Set default | `sf config set --global target-org=UAT --json` |
| Set Dev Hub | `sf config set --global target-dev-hub=Prod --json` |
| Rename alias | `sf alias set NewName=username --json` |
| Log out | `sf org logout --target-org UAT --no-prompt --json` |
| SOQL | `sf data query --target-org UAT --query "…" --json` |
| Anonymous Apex | `sf apex run --target-org UAT --file <temp-file> --json` |
| Apex tests | `sf apex run test --target-org UAT --wait 30 --json` |
| Debug logs | `sf apex list log --target-org UAT --json` |
| Deploy | `sf project deploy start --target-org UAT --source-dir force-app --json` |
| Retrieve | `sf project retrieve start --target-org UAT --source-dir force-app --json` |
| Schema | `sf sobject list` / `sf sobject describe --sobject Account --target-org UAT --json` |
| Users / Jobs | `sf data query --target-org UAT --query "SELECT … FROM User/AsyncApexJob/CronTrigger" --json` |
| Packages | `sf package installed list --target-org UAT --json` |
| Export | `sf data query --target-org UAT --query "SELECT Id, Name FROM Account" --json` → CSV |
| Import | `sf data upsert bulk --sobject Account --file <csv> --external-id Id --target-org UAT --wait 10 --json` |
| GraphQL | `sf api request graphql --target-org UAT --body <query-file>` |
| Sandboxes | `sf data query --use-tooling-api … FROM SandboxInfo` · `sf org create sandbox --name QADev --license-type Developer --target-org Prod --async --json` · `sf org delete sandbox --target-org QA-Dev --no-prompt --json` |
| Code Analyzer | `sf code-analyzer run --target force-app --output-file <results.json>` |
| Backup | `sf data query … "SELECT FIELDS(ALL) FROM Account LIMIT 2000"` → CSV per object |
| Scratch orgs | `sf org create scratch --target-dev-hub Prod --edition developer --duration-days 7 --alias feat --json` · `sf org delete scratch` · `sf org list --clean --no-prompt` |
| Copy records | `sf data query` (source) → `sf data import bulk` / `sf data upsert bulk --external-id Id` (target) |
| Users actions | Log in as: `sf org open --path /servlet/servlet.su?oid=…&suorgadminid=… --url-only` (frontdoor URL never logged) · `sf data update record --sobject UserLogin` (freeze) · `sf org generate password --on-behalf-of …` · PermissionSetAssignment create/delete |
| Jobs | `System.abortJob('<id>')` via `sf apex run` |
| Deploy status | Tooling `DeployRequest` query · `sf project deploy cancel --job-id …` |

## Run from source

```bash
git clone https://github.com/Sahildholpuria/orgdesk.git
cd orgdesk
npm install

npm run dev            # UI in your browser with demo data
npm start              # build + launch the desktop app (real sf CLI)
ORGDESK_MOCK=1 npm start   # desktop app with demo data
```

## Build installers

```bash
npm run dist:mac   # .dmg + .zip (Apple silicon & Intel) — run on macOS
npm run dist:win   # NSIS installer — run on Windows
```

Releases are built by the **Release** GitHub Actions workflow: publishing a GitHub Release with a tag like `v0.2.9` builds macOS and Windows installers and attaches them to the release. Installers are not code-signed yet, so macOS Gatekeeper / Windows SmartScreen may warn on first open.

## Tech

Electron + React + TypeScript. The renderer has no Node access (`contextIsolation`, sandboxed); a small typed IPC bridge exposes only the actions above, and all `sf` execution happens in the main process.

```bash
npm run typecheck
npm test
npm run build
```

## Roadmap

See [docs/ROADMAP.md](docs/ROADMAP.md) — next up: scratch-org/sandbox creation, data import/export, and signed installers.

## Contributing

Issues and pull requests welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)

# OrgDesk

**A friendly desktop GUI for the Salesforce CLI — manage production, sandbox and scratch orgs on macOS and Windows, without the terminal.**

OrgDesk is a thin, honest layer over Salesforce's official CLI (`sf`, formerly SFDX). Every button runs a real `sf` command on your computer, and the built-in **Command log** shows you exactly what ran. Anything you do in OrgDesk, you could also do in Terminal — OrgDesk just means you don't have to.

> OrgDesk is a community project. It is not made by, endorsed by, or affiliated with Salesforce. Salesforce and Salesforce CLI are trademarks of Salesforce, Inc.

## What it does (v0.2)

- **Add an org with buttons** — choose Sandbox, Production/Dev, or My Domain, give it an alias (e.g. `UAT`), and sign in on Salesforce's own login page in your browser. No terminal, no commands to remember.
- **Orgs grouped into sections** — Production, Sandboxes, Scratch orgs and Dev Hubs, each with its own count — plus search, kind badges, default/Dev Hub markers and scratch expiry.
- **Open an org** in your browser in one click.
- **Set the default org / default Dev Hub.**
- **Log out** of an org (with confirmation).
- **Org details** — instance URL, org ID, edition, login URL, and full `sf org display` output with tokens removed.
- **Org limits** with usage bars (API requests, storage, async Apex…).
- **Rename an alias** without touching your sign-in.
- **SOQL query runner** with a results table and **CSV download**.
- **Anonymous Apex runner**, with an extra confirmation on production orgs.
- **Apex tests** — run all local tests or named classes, with code coverage and a pass/fail table.
- **Debug logs** — list an org's logs and read them in the app.
- **Deploy / Retrieve** — pick your Salesforce project folder, validate (dry run), deploy with a test level, or retrieve metadata. Production deploys ask first.
- **Command log** — every `sf` command OrgDesk ran, its duration and output.
- **Demo mode** — try the whole UI with sample orgs, no Salesforce CLI needed (see below).

## Support this project ♥

OrgDesk is free and open source, built for the Salesforce community. If it
helps you, a small donation keeps it maintained:

- **PayPal:** [paypal.me/sahildholpuria1](https://paypal.me/sahildholpuria1)
- **UPI (India):** `sahildholpuria@ptyes`

Thank you!

## Security model

- **OrgDesk never sees or stores your password.** Sign-in happens on Salesforce's login page via `sf org login web`; the Salesforce CLI keeps your sign-ins, encrypted, exactly as it does in Terminal.
- **No tokens in the UI.** Access tokens, auth URLs and passwords are stripped in the app's main process before anything is displayed or logged.
- **Fixed command allowlist, no shell.** OrgDesk can only run the specific `sf` commands listed in [`src/shared/sfCore.ts`](src/shared/sfCore.ts), always as an argument array — never a shell string — so an alias or query can't turn into an arbitrary command.
- **Nothing phones home.** No analytics, no telemetry. The only network traffic is the Salesforce CLI talking to Salesforce.

## Install

**macOS — recommended (no Gatekeeper warning):**

```bash
curl -fsSL https://raw.githubusercontent.com/Sahildholpuria/orgdesk/main/install.sh | bash
```

This downloads the latest release and installs OrgDesk into
`/Applications`. OrgDesk isn't code-signed with Apple yet (that costs
$99/year), so a browser-downloaded `.dmg` triggers macOS's "Apple could
not verify…" warning; apps fetched with `curl` don't get that quarantine
flag, so this route opens cleanly. Prefer to read first?
[install.sh](install.sh) is short.

**Manual download:** grab the `.dmg` (Mac) or `.exe` (Windows) from the
[latest release](https://github.com/Sahildholpuria/orgdesk/releases/latest).
On first open, macOS may block it: **System Settings → Privacy &
Security → Open Anyway**. On Windows, SmartScreen may warn:
**More info → Run anyway**.

## Requirements

- macOS 12+ or Windows 10/11
- [Salesforce CLI](https://developer.salesforce.com/tools/salesforcecli) (`sf`) installed — OrgDesk detects it and tells you if it's missing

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
npm run dist:win   # NSIS installer (x64 & ARM64) — run on Windows
```

Or use the **Release** GitHub Actions workflow: push a tag like `v0.1.0` and it builds macOS and Windows installers and attaches them to a GitHub Release. Installers are not code-signed yet, so macOS Gatekeeper / Windows SmartScreen may warn on first open.

## How it maps to the CLI

| In OrgDesk | Command it runs |
| --- | --- |
| Add sandbox `UAT` | `sf org login web --instance-url https://test.salesforce.com --alias UAT --set-default --json` |
| Add production `Prod` | `sf org login web --instance-url https://login.salesforce.com --alias Prod --json` |
| Org list | `sf org list --json` |
| Open org | `sf org open --target-org UAT --json` |
| Org details | `sf org display --target-org UAT --json` |
| Set default | `sf config set --global target-org=UAT --json` |
| Log out | `sf org logout --target-org UAT --no-prompt --json` |
| SOQL | `sf data query --target-org UAT --query "…" --json` |
| Anonymous Apex | `sf apex run --target-org UAT --file <temp-file> --json` |

## Tech

Electron + React + TypeScript. The renderer has no Node access (`contextIsolation`, sandboxed); a small typed IPC bridge exposes only the actions above, and all `sf` execution happens in the main process.

```bash
npm run typecheck
npm test
npm run build
```

## Roadmap

See [docs/ROADMAP.md](docs/ROADMAP.md) — next up: deploy/retrieve, Apex tests, debug logs, data import/export, and signed installers.

## Contributing

Issues and pull requests welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)

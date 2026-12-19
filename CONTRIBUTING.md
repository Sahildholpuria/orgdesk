# Contributing

Thanks for helping make the Salesforce CLI friendlier.

## Setup

```bash
npm install
npm run dev        # UI + demo data in your browser
npm start          # real desktop app (needs the sf CLI for real orgs)
npm test           # unit tests for command building / parsing / redaction
npm run typecheck
```

## Ground rules

1. **Buttons, not commands** — but always show the command. Every new action must appear in the command log with the exact `sf` invocation.
2. **Never handle credentials.** New auth flows must delegate to the Salesforce CLI; OrgDesk must not collect passwords or store tokens.
3. **Allowlist only.** Add new CLI actions as argument-array builders in `src/shared/sfCore.ts` with tests. No shell strings, ever.
4. **Confirm destructive or production actions** in the UI before running them.
5. **Demo mode must keep working** — new actions need a mock in `src/main/mock.ts` / `src/renderer/fallbackApi.ts` so the UI can be tried without an org.

## Pull requests

Keep them focused, describe the user-facing change, and make sure `npm test`, `npm run typecheck` and `npm run build` pass.

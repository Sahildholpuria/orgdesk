# Security

OrgDesk is designed so that there is very little to steal:

- It never asks for, sees, or stores Salesforce passwords. Sign-in happens on Salesforce's own page through `sf org login web`, and the Salesforce CLI owns the encrypted sign-in store.
- Access tokens, SFDX auth URLs and passwords returned by the CLI are redacted in the Electron main process before reaching the UI or the command log.
- The renderer runs sandboxed with `contextIsolation` and no Node integration. The only bridge is the typed action list in `src/shared/types.ts`.
- `sf` is spawned with an argument array and `shell: false`, from a fixed allowlist in `src/shared/sfCore.ts`. Aliases and My Domain URLs are validated before use.
- No analytics or telemetry.

Found a vulnerability? Please open a GitHub issue with the details you can safely share, or contact the maintainer privately first for anything sensitive.

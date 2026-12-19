import type { LoginRequest, Org, OrgKind } from './types';

/**
 * Pure, testable core: command construction, org-list parsing and redaction.
 * The Electron main process is the only place that actually spawns `sf`,
 * always with an argument array and never through a shell.
 */

const SECRET_KEYS = new Set([
  'accesstoken',
  'refreshtoken',
  'sfdxauthurl',
  'password',
  'clientsecret',
  'privatekey',
  'sessionid',
]);

/** Remove anything secret-looking from a value before it reaches the UI/log. */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEYS.has(k.toLowerCase().replace(/[^a-z]/g, ''))
        ? '[redacted]'
        : redact(v);
    }
    return out;
  }
  if (typeof value === 'string') {
    return value
      .replace(/force:\/\/[^\s"']+/g, 'force://[redacted]')
      .replace(/\b00D[A-Za-z0-9]{12,15}![A-Za-z0-9._-]+/g, '[redacted-token]')
      .replace(/(accessToken|refreshToken|password)["']?\s*[:=]\s*["'][^"']*["']/gi, '$1: "[redacted]"');
  }
  return value;
}

export function redactText(text: string): string {
  return String(redact(text));
}

/** Aliases become CLI arguments; keep them to a safe, predictable alphabet. */
export function validateAlias(alias: string): string | null {
  const a = alias.trim();
  if (!a) return 'Give this org a short alias, e.g. UAT or Prod.';
  if (a.length > 60) return 'Alias is too long (max 60 characters).';
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(a))
    return 'Use letters, numbers, dots, dashes or underscores — no spaces.';
  return null;
}

export function validateInstanceUrl(raw: string): { url?: string; error?: string } {
  let value = raw.trim();
  if (!value) return { error: 'Enter your My Domain URL, e.g. https://acme.my.salesforce.com' };
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:') return { error: 'The login URL must use https.' };
    if (!/(^|\.)salesforce\.com$|(^|\.)force\.com$|(^|\.)salesforce\.mil$/.test(u.hostname))
      return { error: 'That does not look like a Salesforce domain (*.salesforce.com).' };
    return { url: `https://${u.hostname}` };
  } catch {
    return { error: 'That URL could not be parsed.' };
  }
}

export function loginInstanceUrl(req: LoginRequest): string {
  if (req.kind === 'sandbox') return 'https://test.salesforce.com';
  if (req.kind === 'custom') return validateInstanceUrl(req.instanceUrl ?? '').url ?? '';
  return 'https://login.salesforce.com';
}

/** Argument arrays for every action OrgDesk can run. This is the allowlist. */
export const commands = {
  version: () => ['--version'],
  listOrgs: () => ['org', 'list', '--json'],
  login: (req: LoginRequest) => {
    const args = [
      'org', 'login', 'web',
      '--instance-url', loginInstanceUrl(req),
      '--alias', req.alias.trim(),
    ];
    if (req.setDefault) args.push('--set-default');
    if (req.setDefaultDevHub) args.push('--set-default-dev-hub');
    args.push('--json');
    return args;
  },
  open: (target: string) => ['org', 'open', '--target-org', target, '--json'],
  display: (target: string) => ['org', 'display', '--target-org', target, '--json'],
  setDefault: (target: string, devHub: boolean) => [
    'config', 'set', '--global', '--json',
    `${devHub ? 'target-dev-hub' : 'target-org'}=${target}`,
  ],
  logout: (target: string) => [
    'org', 'logout', '--target-org', target, '--no-prompt', '--json',
  ],
  query: (target: string, soql: string) => [
    'data', 'query', '--target-org', target, '--query', soql, '--json',
  ],
  apex: (target: string, file: string) => [
    'apex', 'run', '--target-org', target, '--file', file, '--json',
  ],
} as const;

export function previewCommand(binary: string, args: string[]): string {
  const shown = args.map((a) =>
    /[\s"']/.test(a) ? `"${a.replace(/"/g, '\\"').slice(0, 120)}"` : a,
  );
  return redactText([binary, ...shown].join(' '));
}

type RawOrg = Record<string, unknown>;

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v ? v : undefined;
}
function bool(v: unknown): boolean {
  return v === true;
}

function kindOf(raw: RawOrg, bucket: string): OrgKind {
  if (bucket === 'scratchOrgs') return 'scratch';
  if (bucket === 'sandboxes' || bool(raw.isSandbox)) return 'sandbox';
  if (bucket === 'devHubs' || bool(raw.isDevHub)) return 'devhub';
  const login = str(raw.loginUrl) ?? '';
  if (login.includes('test.salesforce.com') || login.includes('--')) return 'sandbox';
  if (bucket === 'nonScratchOrgs') return 'production';
  return 'other';
}

/**
 * `sf org list --json` groups orgs into buckets (devHubs, sandboxes,
 * scratchOrgs, nonScratchOrgs, other) and an org can appear in more than
 * one. Flatten, de-duplicate by username, keep the most specific kind.
 */
export function parseOrgList(payload: unknown): Org[] {
  const result =
    payload && typeof payload === 'object'
      ? ((payload as RawOrg).result as RawOrg | undefined)
      : undefined;
  if (!result) return [];

  const buckets = ['sandboxes', 'scratchOrgs', 'devHubs', 'nonScratchOrgs', 'other'];
  const byUsername = new Map<string, Org>();

  for (const bucket of buckets) {
    const list = result[bucket];
    if (!Array.isArray(list)) continue;
    for (const item of list as RawOrg[]) {
      const username = str(item.username);
      if (!username) continue;
      const alias = str(item.alias);
      const existing = byUsername.get(username);
      const org: Org = {
        target: alias ?? username,
        alias,
        username,
        orgId: str(item.orgId),
        instanceUrl: str(item.instanceUrl),
        loginUrl: str(item.loginUrl),
        kind: existing && existing.kind !== 'other' ? existing.kind : kindOf(item, bucket),
        connectedStatus: str(item.connectedStatus) ?? str(item.status),
        isDefault: bool(item.isDefaultUsername) || existing?.isDefault || false,
        isDefaultDevHub:
          bool(item.isDefaultDevHubUsername) || existing?.isDefaultDevHub || false,
        isDevHub: bool(item.isDevHub) || bucket === 'devHubs' || existing?.isDevHub || false,
        isSandbox: bool(item.isSandbox) || bucket === 'sandboxes' || existing?.isSandbox || false,
        expirationDate: str(item.expirationDate),
        edition: str(item.orgEdition) ?? str(item.edition),
      };
      byUsername.set(username, org);
    }
  }

  const order: Record<OrgKind, number> = {
    production: 0, sandbox: 1, devhub: 2, scratch: 3, other: 4,
  };
  return [...byUsername.values()].sort(
    (a, b) =>
      Number(b.isDefault) - Number(a.isDefault) ||
      order[a.kind] - order[b.kind] ||
      a.target.localeCompare(b.target),
  );
}

/** Parse the JSON envelope sf prints, even if warnings precede it. */
export function parseSfJson(stdout: string): { status?: number; result?: unknown; message?: string } {
  const start = stdout.indexOf('{');
  if (start === -1) return {};
  try {
    return JSON.parse(stdout.slice(start));
  } catch {
    return {};
  }
}

export function isProduction(org: Org): boolean {
  return org.kind === 'production' || org.kind === 'devhub';
}

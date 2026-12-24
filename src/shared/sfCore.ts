import type { ApexTestResult, CodeViolation, DebugLog, DeployRequest, InstalledPackage, LoginRequest, Org, OrgKind, OrgLimit, RetrieveRequest, SandboxLicenseType, SchemaObject } from './types';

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

/**
 * Salesforce browser-session logout URL for a login request. The CLI web
 * login reuses whatever Salesforce session the browser already has, so
 * after de-authorising user A, a new login silently re-authorises A
 * instead of asking for user B. Opening this first clears that session.
 */
export function logoutUrlFor(req: LoginRequest): string {
  return `${loginInstanceUrl(req)}/secur/logout.jsp`;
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
  limits: (target: string) => ['org', 'list', 'limits', '--target-org', target, '--json'],
  runTests: (target: string, classNames: string, codeCoverage: boolean) => {
    const args = ['apex', 'run', 'test', '--target-org', target, '--wait', '30'];
    const names = classNames.split(',').map((n) => n.trim()).filter(Boolean);
    if (names.length) args.push('--class-names', names.join(','));
    if (codeCoverage) args.push('--code-coverage');
    args.push('--json');
    return args;
  },
  listLogs: (target: string) => ['apex', 'list', 'log', '--target-org', target, '--json'],
  getLog: (target: string, logId: string) => [
    'apex', 'get', 'log', '--target-org', target, '--log-id', logId, '--json',
  ],
  deploy: (target: string, req: DeployRequest) => {
    const args = ['project', 'deploy', 'start', '--target-org', target, '--wait', '30'];
    if (req.metadata?.trim()) args.push('--metadata', req.metadata.trim());
    else args.push('--source-dir', req.sourceDir.trim() || 'force-app');
    args.push('--test-level', req.testLevel);
    if (req.dryRun) args.push('--dry-run');
    args.push('--json');
    return args;
  },
  retrieve: (target: string, req: RetrieveRequest) => {
    const args = ['project', 'retrieve', 'start', '--target-org', target, '--wait', '30'];
    if (req.metadata?.trim()) args.push('--metadata', req.metadata.trim());
    else args.push('--source-dir', req.sourceDir.trim() || 'force-app');
    args.push('--json');
    return args;
  },
  aliasSet: (alias: string, username: string) => ['alias', 'set', `${alias}=${username}`, '--json'],
  aliasUnset: (alias: string) => ['alias', 'unset', alias, '--json'],
  listObjects: (target: string) => ['sobject', 'list', '--target-org', target, '--json'],
  describeObject: (target: string, objectName: string) => [
    'sobject', 'describe', '--sobject', objectName, '--target-org', target, '--json',
  ],
  toolingQuery: (target: string, soql: string) => [
    'data', 'query', '--use-tooling-api', '--target-org', target, '--query', soql, '--json',
  ],
  installedPackages: (target: string) => [
    'package', 'installed', 'list', '--target-org', target, '--json',
  ],
  upsertBulk: (target: string, objectName: string, file: string, externalId: string) => [
    'data', 'upsert', 'bulk', '--sobject', objectName, '--file', file,
    '--external-id', externalId, '--target-org', target, '--wait', '10', '--json',
  ],
  // Dedicated GraphQL command; --body takes a file path. It does not
  // reliably support --json, so stdout is the raw GraphQL response.
  graphql: (target: string, bodyFile: string) => [
    'api', 'request', 'graphql', '--target-org', target, '--body', bodyFile,
  ],
  createSandbox: (target: string, name: string, licenseType: SandboxLicenseType) => [
    'org', 'create', 'sandbox', '--name', name, '--license-type', licenseType,
    '--target-org', target, '--async', '--no-prompt', '--json',
  ],
  // NOTE: delete has no --name flag; --target-org is the sandbox's own
  // alias/username (the production org is found from its auth record).
  deleteSandbox: (sandboxTarget: string) => [
    'org', 'delete', 'sandbox', '--target-org', sandboxTarget, '--no-prompt', '--json',
  ],
  // Code Analyzer v4+ rejects --json; results go to --output-file.
  codeAnalyzer: (targetPath: string, outputFile: string) => [
    'code-analyzer', 'run', '--target', targetPath, '--output-file', outputFile,
  ],
  installCodeAnalyzer: () => ['plugins', 'install', '@salesforce/plugin-code-analyzer'],
} as const;

export const USERS_SOQL =
  'SELECT Id, Name, Username, Email, Profile.Name, IsActive, LastLoginDate, UserRole.Name ' +
  'FROM User ORDER BY Name LIMIT 500';
export const ASYNC_JOBS_SOQL =
  'SELECT Id, JobType, Status, ExtendedStatus, CreatedDate, CompletedDate, NumberOfErrors ' +
  'FROM AsyncApexJob ORDER BY CreatedDate DESC LIMIT 100';
export const SCHEDULED_JOBS_SOQL =
  'SELECT Id, CronJobDetail.Name, State, NextFireTime, PreviousFireTime ' +
  'FROM CronTrigger ORDER BY NextFireTime LIMIT 100';
export const SANDBOXES_SOQL =
  'SELECT Id, SandboxName, LicenseType, Status, CreatedDate FROM SandboxInfo ' +
  'ORDER BY SandboxName';

/** `sf org list limits --json` result is a list of {name, max, remaining}. */
export function parseLimits(payload: unknown): OrgLimit[] {
  const result = (payload as RawOrg | undefined)?.result;
  const rows: OrgLimit[] = [];
  if (Array.isArray(result)) {
    for (const item of result as RawOrg[]) {
      const name = str(item.name);
      if (name) rows.push({ name, max: Number(item.max ?? 0), remaining: Number(item.remaining ?? 0) });
    }
  } else if (result && typeof result === 'object') {
    for (const [name, value] of Object.entries(result as Record<string, RawOrg>)) {
      if (value && typeof value === 'object')
        rows.push({ name, max: Number(value.max ?? 0), remaining: Number(value.remaining ?? 0) });
    }
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

export function parseTestResult(payload: unknown): ApexTestResult {
  const result = ((payload as RawOrg | undefined)?.result ?? {}) as RawOrg;
  const summary = (result.summary ?? {}) as Record<string, unknown>;
  const tests = Array.isArray(result.tests) ? (result.tests as Record<string, unknown>[]) : [];
  return { summary: redact(summary) as Record<string, unknown>, tests: redact(tests) as Record<string, unknown>[] };
}

export function parseDebugLogs(payload: unknown): DebugLog[] {
  const result = (payload as RawOrg | undefined)?.result;
  if (!Array.isArray(result)) return [];
  return (result as RawOrg[])
    .map((item) => ({
      id: str(item.Id) ?? str(item.id) ?? '',
      operation: str(item.Operation) ?? str(item.operation),
      status: str(item.Status) ?? str(item.status),
      startTime: str(item.StartTime) ?? str(item.startTime),
      logLength: typeof item.LogLength === 'number' ? item.LogLength : undefined,
      logUser: str(item.LogUser) ?? str(item.logUser),
    }))
    .filter((log) => log.id);
}

export function parseLogBody(payload: unknown): string {
  const result = (payload as RawOrg | undefined)?.result;
  if (typeof result === 'string') return redactText(result);
  if (Array.isArray(result) && result.length) {
    const first = result[0] as RawOrg;
    const body = str(first.log) ?? str(first.Log) ?? str(first.body);
    if (body) return redactText(body);
  }
  if (result && typeof result === 'object') {
    const body = str((result as RawOrg).log) ?? str((result as RawOrg).Log);
    if (body) return redactText(body);
  }
  return redactText(JSON.stringify(result ?? {}, null, 2));
}

/** Validate a comma-separated Apex test class list. */
export function validateClassNames(raw: string): string | null {
  const names = raw.split(',').map((n) => n.trim()).filter(Boolean);
  if (names.some((n) => !/^[A-Za-z][A-Za-z0-9_]*$/.test(n)))
    return 'Test class names: letters, numbers and underscores, separated by commas.';
  return null;
}

/** Object/field API names: letters, digits, underscores (incl. __c, ns__). */
export function validateApiName(raw: string, what = 'Object name'): string | null {
  const v = raw.trim();
  if (!v) return `Enter a ${what.toLowerCase()}.`;
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(v))
    return `${what} can only contain letters, numbers and underscores.`;
  return null;
}

/** Sandbox names: alphanumeric, max 10 chars (Salesforce rule). */
export function validateSandboxName(raw: string): string | null {
  const v = raw.trim();
  if (!/^[A-Za-z0-9]{1,10}$/.test(v))
    return 'Sandbox name must be alphanumeric and 10 characters or fewer.';
  return null;
}

/** Sandbox alias/username used as --target-org for delete. */
export function validateSandboxTarget(raw: string): string | null {
  const v = raw.trim();
  if (!v) return 'Enter the sandbox alias or username from your org list.';
  if (!/^[A-Za-z0-9][A-Za-z0-9._@-]*$/.test(v))
    return 'That does not look like a sandbox alias or username.';
  return null;
}

/** Relative path inside a project folder (Code Analyzer target). */
export function validateRelativePath(raw: string): string | null {
  const v = raw.trim();
  if (!v) return 'Enter a path inside the project, e.g. force-app.';
  if (v.startsWith('/') || v.startsWith('\\') || /^[A-Za-z]:/.test(v))
    return 'Use a path relative to the project folder, e.g. force-app.';
  if (v.split(/[\\/]/).includes('..'))
    return 'The path cannot contain "..".';
  if (/[;|&$`<>\n]/.test(v)) return 'That path contains characters OrgDesk will not pass.';
  return null;
}

export function parseObjectList(payload: unknown): string[] {
  const result = (payload as RawOrg | undefined)?.result;
  if (Array.isArray(result))
    return result.filter((x): x is string => typeof x === 'string').sort();
  return [];
}

export function parseDescribe(payload: unknown, fallbackName: string): SchemaObject {
  const result = ((payload as RawOrg | undefined)?.result ?? {}) as RawOrg;
  const fields = Array.isArray(result.fields) ? (result.fields as RawOrg[]) : [];
  return {
    name: str(result.name) ?? fallbackName,
    label: str(result.label),
    fields: fields.map((f) => ({
      name: str(f.name) ?? '',
      label: str(f.label),
      type: str(f.type),
      required: f.nillable === false && f.defaultedOnCreate !== true,
      referenceTo: Array.isArray(f.referenceTo)
        ? (f.referenceTo as unknown[]).join(', ') || undefined
        : undefined,
      custom: f.custom === true,
    })).filter((f) => f.name),
  };
}

export function parsePackages(payload: unknown): InstalledPackage[] {
  const result = (payload as RawOrg | undefined)?.result;
  if (!Array.isArray(result)) return [];
  return (result as RawOrg[]).map((item) => ({
    name: str(item.SubscriberPackageName) ?? str(item.name) ?? str(item.PackageName) ?? '(unknown)',
    namespace: str(item.SubscriberPackageNamespace) ?? str(item.namespace),
    version: str(item.SubscriberPackageVersionName) ??
      (item.SubscriberPackageVersionNumber !== undefined
        ? String(item.SubscriberPackageVersionNumber) : str(item.version)),
    id: str(item.Id) ?? str(item.id),
  }));
}

/** Code Analyzer JSON output: { violations: [...] } (v4/v5 shape, tolerant). */
export function parseViolations(payload: unknown): CodeViolation[] {
  const root = (payload ?? {}) as RawOrg;
  const list = Array.isArray(root.violations) ? root.violations
    : Array.isArray(payload) ? payload : [];
  return (list as RawOrg[]).map((v) => {
    const loc = (Array.isArray(v.locations) ? v.locations[0] : undefined) as RawOrg | undefined;
    return {
      rule: str(v.rule) ?? str(v.ruleName),
      engine: str(v.engine),
      severity: (v.severity as string | number | undefined),
      message: str(v.message),
      file: str(v.file) ?? str(loc?.file),
      line: (v.line as string | number | undefined) ??
        (loc?.startLine as string | number | undefined),
    };
  });
}

/** Records -> CSV text (shared by SOQL download and Backup). */
export function recordsToCsv(records: Record<string, unknown>[]): string {
  if (!records.length) return '';
  const columns = Object.keys(records[0]);
  const esc = (v: unknown) => {
    const text = v === null || v === undefined ? ''
      : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [columns.join(','),
    ...records.map((rec) => columns.map((c) => esc(rec[c])).join(','))].join('\n');
}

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
  // Explicit flag from the CLI wins.
  if (bool(raw.isSandbox)) return 'sandbox';
  const login = (str(raw.loginUrl) ?? '').toLowerCase();
  const instance = (str(raw.instanceUrl) ?? '').toLowerCase();
  // Sandbox signals: test.salesforce.com or a *.sandbox.* My Domain.
  if (
    login.includes('test.salesforce.com') ||
    login.includes('.sandbox.') || instance.includes('.sandbox.')
  ) return 'sandbox';
  // login.salesforce.com is the production login URL (Salesforce
  // standard) — such an org is production even if the CLI bucketed it
  // under sandboxes (e.g. it was first authorised some other way).
  if (login.includes('login.salesforce.com'))
    return bool(raw.isDevHub) || bucket === 'devHubs' ? 'devhub' : 'production';
  if (bucket === 'sandboxes') return 'sandbox';
  if (bucket === 'devHubs' || bool(raw.isDevHub)) return 'devhub';
  if (bucket === 'nonScratchOrgs') return 'production';
  return 'other';
}

/** Show the standard login URL for the org kind, not a stale stored one. */
function displayLoginUrl(raw: RawOrg, kind: OrgKind): string | undefined {
  const login = str(raw.loginUrl);
  if (kind === 'sandbox' && login?.includes('login.salesforce.com'))
    return 'https://test.salesforce.com';
  if ((kind === 'production' || kind === 'devhub') && login?.includes('test.salesforce.com'))
    return 'https://login.salesforce.com';
  return login;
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
        loginUrl: displayLoginUrl(item, kindOf(item, bucket)),
        kind: existing && existing.kind !== 'other' ? existing.kind : kindOf(item, bucket),
        connectedStatus: str(item.connectedStatus) ?? str(item.status),
        isDefault: bool(item.isDefaultUsername) || existing?.isDefault || false,
        isDefaultDevHub:
          bool(item.isDefaultDevHubUsername) || existing?.isDefaultDevHub || false,
        isDevHub: bool(item.isDevHub) || bucket === 'devHubs' || existing?.isDevHub || false,
        isSandbox: kindOf(item, bucket) === 'sandbox' || existing?.isSandbox || false,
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

export interface WindowsSfCandidate {
  label: string;
  /** Executable to spawn; 'ELECTRON_NODE' means Electron-as-Node. */
  bin: string;
  prefixArgs: string[];
}

/**
 * On Windows `sf` is almost always a sf.cmd shim (npm global install or
 * the official installer), which cannot be spawned without a shell.
 * Map each sf.cmd found on PATH to the CLI's JS entry point instead:
 *  - npm:       <dir>\node_modules\@salesforce\cli\bin\run.js
 *  - installer: <dir>\..\client\bin\run.js (bundled node.exe beside it)
 */
export function resolveWindowsSf(
  pathEnv: string,
  exists: (p: string) => boolean,
  joinPath: (...parts: string[]) => string,
): WindowsSfCandidate[] {
  const out: WindowsSfCandidate[] = [];
  const seen = new Set<string>();
  const push = (c: WindowsSfCandidate) => {
    const key = `${c.bin}|${c.prefixArgs.join('|')}`;
    if (!seen.has(key)) { seen.add(key); out.push(c); }
  };
  for (const rawDir of pathEnv.split(';')) {
    const dir = rawDir.trim().replace(/^"|"$/g, '');
    if (!dir) continue;
    if (exists(joinPath(dir, 'sf.exe'))) {
      push({ label: joinPath(dir, 'sf.exe'), bin: joinPath(dir, 'sf.exe'), prefixArgs: [] });
    }
    if (!exists(joinPath(dir, 'sf.cmd'))) continue;
    const npmRun = joinPath(dir, 'node_modules', '@salesforce', 'cli', 'bin', 'run.js');
    if (exists(npmRun)) {
      const nodeExe = joinPath(dir, 'node.exe');
      push({
        label: 'sf (npm)',
        bin: exists(nodeExe) ? nodeExe : 'ELECTRON_NODE',
        prefixArgs: [npmRun],
      });
    }
    const installerRun = joinPath(dir, '..', 'client', 'bin', 'run.js');
    if (exists(installerRun)) {
      const bundledNode = joinPath(dir, '..', 'client', 'bin', 'node.exe');
      push({
        label: 'sf (installer)',
        bin: exists(bundledNode) ? bundledNode : 'ELECTRON_NODE',
        prefixArgs: [installerRun],
      });
    }
  }
  return out;
}

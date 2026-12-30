import type { ApexTestResult, CodeViolation, DebugLog, DeployRequest, InstalledPackage, LoginRequest, Org, OrgKind, OrgLimit, RetrieveRequest, SandboxLicenseType, SchemaField, SchemaObject, ScratchEdition, HealthFinding, BackupManifest } from './types';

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
      // Frontdoor URLs are live credentials: never let sid/otp reach UI/log.
      .replace(/([?&](?:sid|otp)=)[^&\s"']+/gi, '$1[redacted]')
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

/** Statuses that mean the saved sign-in no longer works. */
export function needsRelogin(org: Pick<Org, 'connectedStatus'>): boolean {
  const status = (org.connectedStatus ?? '').trim();
  if (!status || /^(connected|active)$/i.test(status)) return false;
  return /session expired|expired|not connected|invalid_grant|auth|failed/i.test(status);
}

const STANDARD_LOGIN_HOSTS = new Set(['login.salesforce.com', 'test.salesforce.com']);

/**
 * Re-login request for an existing org: same alias, default/Dev Hub
 * preserved, fresh browser session, and the login URL that matches the
 * org — a sandbox never goes to login.salesforce.com (and vice versa).
 * A stored My Domain login URL wins over the standard host so the
 * browser lands on exactly this org; an unusable stored URL falls back
 * to the kind-correct standard host instead of being trusted.
 */
export function reloginRequest(org: Org): LoginRequest {
  const alias = org.alias?.trim() && !validateAlias(org.alias)
    ? org.alias.trim()
    : (org.username.split('@')[0] ?? 'org').replace(/[^A-Za-z0-9._-]/g, '-')
      .replace(/^[^A-Za-z0-9]+/, '') || 'org';
  const base = {
    alias,
    setDefault: org.isDefault,
    setDefaultDevHub: org.isDefaultDevHub,
    freshLogin: true,
  };
  const stored = org.loginUrl ? validateInstanceUrl(org.loginUrl) : {};
  const storedHost = stored.url ? new URL(stored.url).hostname : '';
  const storedIsSandboxDomain = storedHost.includes('.sandbox.');
  if (stored.url && !STANDARD_LOGIN_HOSTS.has(storedHost)
      && storedIsSandboxDomain === (org.kind === 'sandbox')) {
    return { ...base, kind: 'custom', instanceUrl: stored.url };
  }
  if (org.kind === 'sandbox') return { ...base, kind: 'sandbox' };
  if (org.kind === 'scratch') {
    // Scratch orgs only exist on their own My Domain instance.
    const inst = org.instanceUrl ? validateInstanceUrl(org.instanceUrl) : {};
    if (inst.url) return { ...base, kind: 'custom', instanceUrl: inst.url };
  }
  return { ...base, kind: 'production' };
}

/** Exact re-login command (allowlist) for an existing org. */
export function reloginCommand(org: Org): string[] {
  return commands.login(reloginRequest(org));
}

/**
 * Salesforce "Log in as another user" (servlet.su) path. Needs BOTH
 * retURL and targetURL or the tab parks on the servlet URL. Requires
 * the org setting "Administrators Can Log in as Any User" (or the user
 * granting login access) plus Modify All Data / Manage Users.
 */
export function loginAsPath(orgId: string, userId: string):
  { path?: string; error?: string } {
  const orgErr = validateRecordId(orgId, 'Org ID');
  if (orgErr) return { error: orgErr };
  const userErr = validateRecordId(userId, 'User ID');
  if (userErr) return { error: userErr };
  const home = encodeURIComponent('/lightning/page/home');
  return {
    path: `/servlet/servlet.su?oid=${orgId.trim()}` +
      `&suorgadminid=${userId.trim()}&retURL=${home}&targetURL=${home}`,
  };
}

/** Absolute login-as URL on a validated Salesforce instance domain. */
export function loginAsUrl(instanceUrl: string, orgId: string, userId: string):
  { url?: string; error?: string } {
  const inst = validateInstanceUrl(instanceUrl);
  if (!inst.url) return { error: inst.error ?? 'Invalid instance URL.' };
  const built = loginAsPath(orgId, userId);
  if (!built.path) return { error: built.error };
  return { url: `${inst.url}${built.path}` };
}

/** Extract + validate the frontdoor URL from `sf org open --url-only`. */
export function parseFrontdoorUrl(payload: unknown): string | null {
  const result = payload && typeof payload === 'object'
    ? (payload as Record<string, unknown>).result : undefined;
  const url = result && typeof result === 'object'
    ? (result as Record<string, unknown>).url : undefined;
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return null;
    if (!/(^|\.)salesforce\.com$|(^|\.)force\.com$|(^|\.)salesforce\.mil$/
      .test(u.hostname)) return null;
    return url;
  } catch { return null; }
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
  open: (target: string, destination?: 'setup') => [
    'org', 'open', '--target-org', target,
    ...(destination === 'setup'
      ? ['--path', 'lightning/setup/SetupOneHome/home'] : []),
    '--json',
  ],
  display: (target: string) => ['org', 'display', '--target-org', target, '--json'],
  // Frontdoor URL for a path, without launching a browser. The URL in
  // stdout is a live credential — main process opens it, never logs it.
  openUrlOnly: (target: string, path: string) => [
    'org', 'open', '--target-org', target, '--path', path,
    '--url-only', '--json',
  ],
  setDefault: (target: string, devHub: boolean) => [
    'config', 'set', '--global', '--json',
    `${devHub ? 'target-dev-hub' : 'target-org'}=${target}`,
  ],
  logout: (target: string) => [
    'org', 'logout', '--target-org', target, '--no-prompt', '--json',
  ],
  query: (target: string, soql: string, tooling = false) => [
    'data', 'query', ...(tooling ? ['--use-tooling-api'] : []),
    '--target-org', target, '--query', soql, '--json',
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
  createSandbox: (target: string, name: string, licenseType: SandboxLicenseType,
    sourceSandboxName?: string) => [
    'org', 'create', 'sandbox', '--name', name, '--license-type', licenseType,
    ...(sourceSandboxName ? ['--source-sandbox-name', sourceSandboxName] : []),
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
  // Edition values are lowercase in the CLI (developer/enterprise/...).
  createScratch: (devHub: string, alias: string, edition: ScratchEdition, days: number) => [
    'org', 'create', 'scratch', '--target-dev-hub', devHub, '--edition', edition,
    '--duration-days', String(days), '--alias', alias, '--wait', '10', '--json',
  ],
  deleteScratch: (target: string) => [
    'org', 'delete', 'scratch', '--target-org', target, '--no-prompt', '--json',
  ],
  // --clean prompts unless --no-prompt is given.
  cleanScratch: () => ['org', 'list', '--clean', '--no-prompt', '--json'],
  deleteBulk: (target: string, objectName: string, file: string) => [
    'data', 'delete', 'bulk', '--sobject', objectName, '--file', file,
    '--line-ending', 'LF', '--wait', '10', '--target-org', target, '--json',
  ],
  deleteRecord: (target: string, sobject: string, id: string, tooling = false) => [
    'data', 'delete', 'record', ...(tooling ? ['--use-tooling-api'] : []),
    '--sobject', sobject, '--record-id', id, '--target-org', target, '--json',
  ],
  createRecord: (target: string, sobject: string, values: string, tooling = false) => [
    'data', 'create', 'record', ...(tooling ? ['--use-tooling-api'] : []),
    '--sobject', sobject, '--values', values, '--target-org', target, '--json',
  ],
  updateRecord: (target: string, sobject: string, id: string, values: string) => [
    'data', 'update', 'record', '--sobject', sobject, '--record-id', id,
    '--values', values, '--target-org', target, '--json',
  ],
  cancelDeploy: (target: string, jobId: string) => [
    'project', 'deploy', 'cancel', '--job-id', jobId, '--target-org', target, '--json',
  ],
  // Scratch-org oriented: --on-behalf-of must be a locally created user.
  // Length/complexity floors are 20 / 3 in current CLI versions.
  generatePassword: (target: string, username: string) => [
    'org', 'generate', 'password', '--target-org', target,
    '--on-behalf-of', username, '--length', '20', '--complexity', '5', '--json',
  ],
  installPackage: (target: string, packageId: string) => [
    'package', 'install', '--package', packageId, '--target-org', target,
    '--wait', '10', '--json',
  ],
  packageList: (devHub: string) => [
    'package', 'list', '--target-dev-hub', devHub, '--json',
  ],
  packageVersionList: (devHub: string) => [
    'package', 'version', 'list', '--target-dev-hub', devHub, '--json',
  ],
  refreshSandbox: (target: string, name: string) => [
    'org', 'refresh', 'sandbox', '--name', name, '--target-org', target,
    '--async', '--json',
  ],
  importBulk: (target: string, objectName: string, file: string) => [
    'data', 'import', 'bulk', '--sobject', objectName, '--file', file,
    '--line-ending', 'LF', '--wait', '10', '--target-org', target, '--json',
  ],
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
export const DEPLOYMENTS_SOQL =
  'SELECT Id, Status, CreatedDate, CreatedById, NumberComponentsTotal, ' +
  'NumberComponentsDeployed, NumberTestErrors FROM DeployRequest ' +
  'ORDER BY CreatedDate DESC LIMIT 25';
export const LICENSES_SOQL =
  'SELECT Id, Name, TotalLicenses, UsedLicenses, Status FROM UserLicense ORDER BY Name';
export const INACTIVE_USERS_SOQL =
  "SELECT Id FROM User WHERE IsActive = true AND UserType = 'Standard' " +
  'AND (LastLoginDate < LAST_N_DAYS:90 OR LastLoginDate = null) LIMIT 2000';
export const DEBUG_LEVEL_SOQL =
  "SELECT Id, DeveloperName FROM DebugLevel WHERE DeveloperName = 'SFDC_DevConsole' LIMIT 1";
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

/** Salesforce record IDs are 15 or 18 alphanumeric characters. */
export function validateRecordId(raw: string, what = 'Record ID'): string | null {
  return /^[A-Za-z0-9]{15}([A-Za-z0-9]{3})?$/.test(raw.trim())
    ? null : `${what} does not look like a Salesforce ID.`;
}

/** Subscriber package version IDs start with 04t. */
export function validatePackageId(raw: string): string | null {
  const v = raw.trim();
  if (!/^04t[A-Za-z0-9]{12}([A-Za-z0-9]{3})?$/.test(v))
    return 'Enter a package version ID starting with 04t (15 or 18 characters).';
  return null;
}

export function validateUsername(raw: string): string | null {
  const v = raw.trim();
  if (!v || v.length > 80 || /[\s;|&$`<>'"]/.test(v))
    return 'Enter a valid Salesforce username.';
  return null;
}

/** Object name from a SOQL FROM clause (for delete-selected). */
export function parseFromObject(soql: string): string | null {
  const m = /\bFROM\s+([A-Za-z][A-Za-z0-9_]*)/i.exec(soql);
  return m ? m[1] : null;
}

/** Escape a value for a single-quoted SOQL string literal. */
export function soqlEscape(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/** -1 / 0 / 1 semver-ish comparison (leading v ignored). */
export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d < 0 ? -1 : 1;
  }
  return 0;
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
      updateable: f.updateable === true,
      createable: f.createable === true,
      calculated: f.calculated === true,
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


/** Fields safe to copy/insert: no Id, audit, formula or read-only fields. */
const AUDIT_FIELDS = new Set([
  'Id', 'CreatedDate', 'CreatedById', 'LastModifiedDate', 'LastModifiedById',
  'SystemModstamp', 'IsDeleted', 'LastActivityDate', 'LastViewedDate',
  'LastReferencedDate',
]);
export function copyableFields(fields: SchemaField[]): string[] {
  return fields
    .filter((f) => !AUDIT_FIELDS.has(f.name) && !f.calculated &&
      f.createable !== false)
    .map((f) => f.name);
}
export function editableFields(fields: SchemaField[]): string[] {
  return fields.filter((f) => f.updateable && !AUDIT_FIELDS.has(f.name))
    .map((f) => f.name);
}

/** Mermaid erDiagram text for the schema diagram (Copy Mermaid). */
export function buildMermaid(objects: SchemaObject[]): string {
  const names = new Set(objects.map((o) => o.name));
  const lines = ['erDiagram'];
  for (const obj of objects) {
    lines.push(`  ${obj.name} {`);
    for (const f of obj.fields.slice(0, 30))
      lines.push(`    ${(f.type ?? 'string').replace(/[^A-Za-z]/g, '') || 'string'} ${f.name}`);
    lines.push('  }');
    for (const f of obj.fields) {
      for (const ref of (f.referenceTo ?? '').split(',').map((x) => x.trim())) {
        if (ref && names.has(ref) && ref !== obj.name)
          lines.push(`  ${ref} ||--o{ ${obj.name} : "${f.name}"`);
      }
    }
  }
  return lines.join('\n');
}

export interface HealthInput {
  inactiveUsers: number;
  powerfulUsers: number;
  limitsOver80: { name: string; usedPct: number }[];
  failedJobs7d: number;
  coveragePct: number | null;
  fullLicenses: string[];
}
export function buildHealthFindings(input: HealthInput): HealthFinding[] {
  const out: HealthFinding[] = [];
  if (input.powerfulUsers > 0) out.push({
    severity: input.powerfulUsers > 5 ? 'high' : 'medium',
    title: 'Users with Modify/View All Data',
    detail: 'Permission sets grant Modify All Data or View All Data. Review who really needs it.',
    count: input.powerfulUsers,
  });
  for (const l of input.limitsOver80) out.push({
    severity: l.usedPct > 95 ? 'high' : 'medium',
    title: `Limit ${l.name} at ${Math.round(l.usedPct)}%`,
    detail: 'This org limit is close to its ceiling.',
  });
  if (input.inactiveUsers > 0) out.push({
    severity: input.inactiveUsers > 10 ? 'medium' : 'low',
    title: 'Active users not logged in for 90+ days',
    detail: 'Consider freezing or deactivating them to free licenses.',
    count: input.inactiveUsers,
  });
  if (input.failedJobs7d > 0) out.push({
    severity: input.failedJobs7d > 20 ? 'medium' : 'low',
    title: 'Failed async Apex jobs (last 7 days)',
    detail: 'Check the Jobs tab for the errors.',
    count: input.failedJobs7d,
  });
  if (input.coveragePct !== null && input.coveragePct < 75) out.push({
    severity: 'medium',
    title: `Org-wide Apex coverage ${Math.round(input.coveragePct)}%`,
    detail: 'Below the 75% needed for production deploys.',
  });
  for (const name of input.fullLicenses) out.push({
    severity: 'medium', title: `License "${name}" is full`,
    detail: 'All licenses of this type are in use.',
  });
  if (!out.length) out.push({
    severity: 'info', title: 'No issues found',
    detail: 'Users, limits, jobs, coverage and licenses all look healthy.',
  });
  const rank = { high: 0, medium: 1, low: 2, info: 3 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export function buildBackupManifest(
  org: string, objects: BackupManifest['objects'], errors: string[],
  now = new Date(),
): BackupManifest {
  return { createdAt: now.toISOString(), org, objects, errors };
}

/** Small line diff (LCS-free: common prefix/suffix trimmed, capped). */
export function simpleDiff(local: string, org: string, maxLines = 120): string {
  const a = local.split('\n'); const b = org.split('\n');
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length - 1; let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) { endA--; endB--; }
  const out: string[] = [];
  if (start > 0) out.push(`  … ${start} unchanged line(s) …`);
  for (let i = start; i <= endA && out.length < maxLines; i++) out.push(`- ${a[i]}`);
  for (let i = start; i <= endB && out.length < maxLines; i++) out.push(`+ ${b[i]}`);
  if (out.length >= maxLines) out.push('  … diff truncated …');
  return out.join('\n');
}

/** WHERE fragments for copy: no statement chaining or comments. */
export function validateWhere(raw: string): string | null {
  const v = raw.trim();
  if (!v) return null;
  if (v.length > 500 || /;|--|\/\*/.test(v))
    return 'WHERE condition cannot contain ; or comments.';
  return null;
}

import { spawn, type ChildProcess } from 'node:child_process';
import { app, shell } from 'electron';
import { existsSync, statSync } from 'node:fs';
import { mkdir, readdir } from 'node:fs/promises';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ASYNC_JOBS_SOQL, DEBUG_LEVEL_SOQL, DEPLOYMENTS_SOQL, INACTIVE_USERS_SOQL,
  LICENSES_SOQL, SANDBOXES_SOQL, SCHEDULED_JOBS_SOQL, USERS_SOQL, buildBackupManifest,
  buildHealthFindings, compareVersions, copyableFields, editableFields, simpleDiff,
  commands, parseDebugLogs, parseDescribe, parseLimits, parseLogBody, parseObjectList,
  parseOrgList, parsePackages, parseSfJson, parseTestResult, parseViolations,
  previewCommand, recordsToCsv, redact, redactText,
  soqlEscape, validateAlias, validateApiName, validateClassNames, validateInstanceUrl,
  validatePackageId, validateRecordId, validateRelativePath, validateSandboxName,
  validateSandboxTarget, validateUsername, validateWhere,
  resolveWindowsSf, logoutUrlFor, loginAsPath, loginAsUrl, parseFrontdoorUrl,
} from '../shared/sfCore';
import type {
  ActionResult, ApexTestResult, BackupResult, CliStatus, CodeAnalyzerResult,
  CommandLogEntry, DebugLog, DeployRequest, InstalledPackage, JobsResult,
  BackupAllResult, BackupHistoryEntry, CompareResult, CopyCheck, GeneratedPassword,
  HealthFinding, LoginRequest, Org, OrgInsights, OrgLimit, QueryResult, RecordDetail,
  RestoreCheck,
  RetrieveRequest, SandboxLicenseType, SchemaObject, ScratchEdition, UpdateInfo,
} from '../shared/types';
import {
  mockCodeAnalyzer, mockDeployments, mockDescribe, mockDevHubPackages, mockGraphql,
  mockCompare, mockHealth, mockJobs, mockLicenses, mockLimits, mockLogBody, mockLogs,
  mockObjects, mockOrgs,
  mockPackageVersions, mockPackages, mockPermSets, mockQuery, mockSandboxes,
  mockTestResult, mockUsers,
} from './mock';

const MOCK = process.env.ORGDESK_MOCK === '1';
interface CommandSpec {
  label: string;
  bin: string;
  prefixArgs: string[];
  env?: Record<string, string>;
}
let binary: CommandSpec | null = null;
let loginChild: ChildProcess | null = null;
let mockState: Org[] = structuredClone(mockOrgs);

function candidates(): CommandSpec[] {
  const plain = (bin: string): CommandSpec => ({ label: bin, bin, prefixArgs: [] });
  if (process.platform === 'win32') {
    // Windows: `sf` is a sf.cmd shim (npm global or the official
    // installer at C:\Program Files\sf\bin\sf.cmd), which
    // spawn(shell:false) cannot run — that made OrgDesk report
    // "CLI not found" where sf works fine in a terminal. Scan PATH
    // (plus the usual install folders) and map each shim to the
    // CLI's JS entry point, run with its bundled Node or Electron's.
    const knownDirs = [
      process.env.ProgramFiles ? join(process.env.ProgramFiles, 'sf', 'bin') : '',
      process.env['ProgramFiles(x86)'] ? join(process.env['ProgramFiles(x86)'], 'sf', 'bin') : '',
      process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'sf', 'bin') : '',
      process.env.APPDATA ? join(process.env.APPDATA, 'npm') : '',
    ].filter(Boolean);
    const pathEnv = [...knownDirs, process.env.PATH ?? ''].join(';');
    const resolved = resolveWindowsSf(pathEnv, existsSync, join).map((c) => ({
      label: c.label,
      bin: c.bin === 'ELECTRON_NODE' ? process.execPath : c.bin,
      prefixArgs: c.prefixArgs,
      env: c.bin === 'ELECTRON_NODE' ? { ELECTRON_RUN_AS_NODE: '1' } : undefined,
    }));
    return [...resolved, plain('sf.exe'), plain('sfdx.exe')];
  }
  // GUI apps on macOS often miss the shell PATH, so check the usual homes too.
  const extra =
    process.platform === 'darwin'
      ? ['/opt/homebrew/bin/sf', '/usr/local/bin/sf']
      : ['/usr/local/bin/sf'];
  return ['sf', ...extra, 'sfdx'].map(plain);
}

interface RunOutput { code: number; stdout: string; stderr: string; durationMs: number }

function run(spec: CommandSpec, args: string[], timeoutMs = 120_000, cwd?: string): Promise<RunOutput> {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(spec.bin, [...spec.prefixArgs, ...args], {
      shell: false, windowsHide: true, cwd,
      env: spec.env ? { ...process.env, ...spec.env } : process.env,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout, stderr: String(err), durationMs: Date.now() - started });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? -1, stdout, stderr, durationMs: Date.now() - started });
    });
  });
}

async function findBinary(): Promise<CommandSpec | null> {
  if (binary) return binary;
  for (const candidate of candidates()) {
    const res = await run(candidate, commands.version(), 15_000);
    if (res.code === 0) {
      binary = candidate;
      return binary;
    }
  }
  return null;
}

function logEntry(bin: string, args: string[], out: RunOutput, ok: boolean): CommandLogEntry {
  const output = redactText(`${out.stdout}\n${out.stderr}`.trim()).slice(0, 4000);
  return {
    id: Math.random().toString(36).slice(2),
    at: new Date().toISOString(),
    command: previewCommand(bin, args),
    ok,
    durationMs: out.durationMs,
    output,
  };
}

function mockLog(args: string[]): CommandLogEntry {
  return {
    id: Math.random().toString(36).slice(2),
    at: new Date().toISOString(),
    command: `${previewCommand('sf', args)}   (demo data)`,
    ok: true,
    durationMs: 1,
    output: 'Demo mode: no Salesforce CLI command was run.',
  };
}

async function exec<T>(
  args: string[],
  parse: (payload: ReturnType<typeof parseSfJson>) => T,
  timeoutMs?: number,
  cwd?: string,
): Promise<ActionResult<T>> {
  const bin = await findBinary();
  if (!bin) {
    const out: RunOutput = { code: -1, stdout: '', stderr: 'Salesforce CLI not found', durationMs: 0 };
    return {
      ok: false,
      error:
        'Salesforce CLI (sf) was not found on this computer. Install it, then press Refresh.',
      log: logEntry('sf', args, out, false),
    };
  }
  const out = await run(bin, args, timeoutMs, cwd);
  const payload = parseSfJson(out.stdout);
  const ok = out.code === 0 && (payload.status === undefined || payload.status === 0);
  return {
    ok,
    data: ok ? parse(payload) : undefined,
    error: ok
      ? undefined
      : redactText(payload.message || out.stderr || out.stdout || 'The command failed.').slice(0, 600),
    log: logEntry(bin.label, args, out, ok),
  };
}

export async function cliStatus(): Promise<CliStatus> {
  if (MOCK) return { found: true, binary: 'sf (demo)', version: 'demo', mock: true, platform: process.platform };
  const bin = await findBinary();
  if (!bin) return { found: false, mock: false, platform: process.platform };
  const out = await run(bin, commands.version(), 15_000);
  return {
    found: true,
    binary: bin.label,
    version: (out.stdout || out.stderr).trim().split('\n')[0],
    mock: false,
    platform: process.platform,
  };
}

export async function listOrgs(): Promise<ActionResult<Org[]>> {
  if (MOCK) return { ok: true, data: structuredClone(mockState), log: mockLog(commands.listOrgs()) };
  return exec(commands.listOrgs(), (p) => parseOrgList(p));
}

/**
 * Live status check: `sf org list` only reads saved sign-ins, so a
 * session can look Connected long after it expired. Ask the CLI to
 * display every org (which talks to Salesforce) and report the real
 * status — Connected, or Session expired / the CLI's own message.
 */
export async function refreshStatuses(): Promise<ActionResult<Org[]>> {
  const listed = await listOrgs();
  if (!listed.ok || !listed.data) return listed;
  const orgs = listed.data;
  const checked: Org[] = new Array(orgs.length);
  let next = 0;
  async function worker() {
    while (next < orgs.length) {
      const i = next++;
      const org = orgs[i];
      if (org.expirationDate && new Date(org.expirationDate) < new Date()) {
        checked[i] = { ...org, connectedStatus: 'Expired' };
        continue;
      }
      const res = await displayOrg(org.target);
      const status = res.data?.connectedStatus;
      checked[i] = {
        ...org,
        connectedStatus: res.ok
          ? (typeof status === 'string' && status ? status : 'Connected')
          : /expired|invalid_grant|auth|session/i.test(res.error ?? '')
            ? 'Session expired'
            : 'Not connected',
      };
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, orgs.length) }, worker));
  return { ok: true, data: checked, log: listed.log };
}

export async function login(req: LoginRequest): Promise<ActionResult<Org[]>> {
  const aliasError = validateAlias(req.alias);
  if (aliasError) return { ok: false, error: aliasError, log: mockLog(['org', 'login', 'web']) };
  if (req.kind === 'custom') {
    const check = validateInstanceUrl(req.instanceUrl ?? '');
    if (check.error) return { ok: false, error: check.error, log: mockLog(['org', 'login', 'web']) };
  }
  const args = commands.login(req);
  if (MOCK) {
    // Re-login of an existing alias keeps that org (username, kind,
    // instance) and just flips it back to Connected — same as the CLI.
    const existing = mockState.find((o) => o.alias === req.alias.trim());
    mockState = [
      ...mockState.filter((o) => o.alias !== req.alias.trim()).map((o) => ({
        ...o,
        isDefault: req.setDefault ? false : o.isDefault,
        isDefaultDevHub: req.setDefaultDevHub ? false : o.isDefaultDevHub,
      })),
      existing
        ? { ...existing, connectedStatus: 'Connected',
            isDefault: req.setDefault || existing.isDefault,
            isDefaultDevHub: req.setDefaultDevHub || existing.isDefaultDevHub }
        : {
          target: req.alias.trim(), alias: req.alias.trim(),
          username: `you@${req.alias.trim().toLowerCase()}.example`,
          orgId: '00D000000000001',
          instanceUrl: 'https://example.my.salesforce.com',
          kind: req.kind === 'sandbox' ? 'sandbox' : 'production',
          connectedStatus: 'Connected',
          isDefault: req.setDefault, isDefaultDevHub: req.setDefaultDevHub,
          isDevHub: req.setDefaultDevHub, isSandbox: req.kind === 'sandbox',
        },
    ];
    return { ok: true, data: structuredClone(mockState), log: mockLog(args) };
  }

  const bin = await findBinary();
  if (!bin) return exec(args, () => []);
  if (req.freshLogin) {
    // Clear the browser's Salesforce session first, otherwise the OAuth
    // page silently re-authorises the previously signed-in user even
    // after they were de-authorised from the CLI.
    await shell.openExternal(logoutUrlFor(req));
    await new Promise((r) => setTimeout(r, 1200));
  }
  // Web login waits for the person to finish in their browser — no short timeout,
  // and the UI offers Cancel (cancelLogin kills this child).
  const started = Date.now();
  const out = await new Promise<RunOutput>((resolve) => {
    const child = spawn(bin.bin, [...bin.prefixArgs, ...args], {
      shell: false, windowsHide: true,
      env: bin.env ? { ...process.env, ...bin.env } : process.env,
    });
    loginChild = child;
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (err) =>
      resolve({ code: -1, stdout, stderr: String(err), durationMs: Date.now() - started }));
    child.on('close', (code) => {
      loginChild = null;
      resolve({ code: code ?? -1, stdout, stderr, durationMs: Date.now() - started });
    });
  });
  const payload = parseSfJson(out.stdout);
  const ok = out.code === 0 && (payload.status === undefined || payload.status === 0);
  const log = logEntry(bin.label, args, out, ok);
  if (!ok) {
    return {
      ok: false,
      error: redactText(payload.message || out.stderr || 'Login did not finish.').slice(0, 600),
      log,
    };
  }
  // Single refresh: one `sf org list`, no per-org display calls. The
  // org we just authorised is Connected by definition, even if the
  // list still carries its pre-login status.
  const refreshed = await listOrgs();
  const data = (refreshed.data ?? []).map((o) =>
    o.alias === req.alias.trim() || o.target === req.alias.trim()
      ? { ...o, connectedStatus: 'Connected' } : o);
  return { ok: true, data, log };
}

export function cancelLogin(): boolean {
  if (!loginChild) return false;
  loginChild.kill();
  loginChild = null;
  return true;
}

export async function openOrg(
  target: string, destination?: 'setup',
): Promise<ActionResult> {
  const dest = destination === 'setup' ? 'setup' : undefined;
  if (MOCK) return { ok: true, log: mockLog(commands.open(target, dest)) };
  return exec(commands.open(target, dest), () => undefined);
}

/**
 * Log in as another user: build the servlet.su path from the org Id
 * (via org display, tokens redacted) + user Id, ask the CLI for a
 * frontdoor URL to that path, and open it in the browser. The
 * frontdoor URL is a live credential — opened here in the main
 * process, never returned to the renderer or written to the log
 * (redact() strips sid/otp from command output).
 */
export async function loginAsUser(
  target: string, userId: string,
): Promise<ActionResult> {
  const userErr = validateRecordId(userId, 'User ID');
  if (userErr) return { ok: false, error: userErr,
    log: mockLog(['org', 'open', '--target-org', target, '--url-only']) };
  if (MOCK) {
    const org = mockState.find((o) => o.target === target);
    const built = loginAsPath(org?.orgId ?? '', userId);
    if (!built.path) return { ok: false, error: built.error,
      log: mockLog(['org', 'open', '--target-org', target, '--url-only']) };
    return { ok: true, log: mockLog(commands.openUrlOnly(target, built.path)) };
  }
  const display = await displayOrg(target);
  if (!display.ok || !display.data) {
    return { ok: false, error: display.error ?? 'Could not read org details.',
      log: display.log };
  }
  const orgId = String(display.data.orgId ?? display.data.id ?? '');
  const instanceUrl = String(display.data.instanceUrl ?? '');
  const built = loginAsPath(orgId, userId);
  if (!built.path) return { ok: false, error: built.error, log: display.log };
  const args = commands.openUrlOnly(target, built.path);
  const res = await exec(args, (p) => parseFrontdoorUrl(p));
  if (res.ok && res.data) {
    await shell.openExternal(res.data);
    return { ok: true, log: res.log };
  }
  // Older CLI without --url-only (or no URL returned): open the
  // servlet.su URL directly — works when the browser already holds
  // an admin session for this org.
  const direct = loginAsUrl(instanceUrl, orgId, userId);
  if (direct.url) {
    await shell.openExternal(direct.url);
    return { ok: true, log: res.log };
  }
  return { ok: false,
    error: res.error ?? direct.error ?? 'Could not open the login-as page. ' +
      'Check that "Administrators Can Log in as Any User" is enabled in Setup.',
    log: res.log };
}

export async function displayOrg(
  target: string,
): Promise<ActionResult<Record<string, unknown>>> {
  if (MOCK) {
    const org = mockState.find((o) => o.target === target);
    return { ok: true, data: { ...(org ?? {}) }, log: mockLog(commands.display(target)) };
  }
  // Tokens are stripped here, in the main process, before anything is shown.
  return exec(commands.display(target), (p) =>
    redact((p.result ?? {}) as Record<string, unknown>) as Record<string, unknown>,
  );
}

export async function setDefault(target: string, devHub: boolean): Promise<ActionResult<Org[]>> {
  const args = commands.setDefault(target, devHub);
  if (MOCK) {
    mockState = mockState.map((o) => ({
      ...o,
      isDefault: devHub ? o.isDefault : o.target === target,
      isDefaultDevHub: devHub ? o.target === target : o.isDefaultDevHub,
    }));
    return { ok: true, data: structuredClone(mockState), log: mockLog(args) };
  }
  const res = await exec(args, () => undefined);
  if (!res.ok) return { ok: false, error: res.error, log: res.log };
  const refreshed = await listOrgs();
  return { ok: true, data: refreshed.data ?? [], log: res.log };
}

export async function logout(target: string): Promise<ActionResult<Org[]>> {
  const args = commands.logout(target);
  if (MOCK) {
    mockState = mockState.filter((o) => o.target !== target);
    return { ok: true, data: structuredClone(mockState), log: mockLog(args) };
  }
  const res = await exec(args, () => undefined);
  if (!res.ok) return { ok: false, error: res.error, log: res.log };
  const refreshed = await listOrgs();
  return { ok: true, data: refreshed.data ?? [], log: res.log };
}

export async function query(
  target: string, soql: string, tooling = false,
): Promise<ActionResult<QueryResult>> {
  const args = commands.query(target, soql, tooling);
  if (MOCK) return { ok: true, data: mockQuery(soql), log: mockLog(args) };
  return exec(args, parseQueryPayload);
}

export async function runApex(
  target: string,
  code: string,
): Promise<ActionResult<Record<string, unknown>>> {
  if (MOCK) {
    return {
      ok: true,
      data: { success: true, compiled: true, logs: 'Demo mode: Apex was not executed.' },
      log: mockLog(commands.apex(target, '<temp-file>')),
    };
  }
  const dir = await mkdtemp(join(tmpdir(), 'orgdesk-'));
  const file = join(dir, 'anonymous.apex');
  try {
    await writeFile(file, code, 'utf8');
    return await exec(commands.apex(target, file), (p) =>
      redact((p.result ?? {}) as Record<string, unknown>) as Record<string, unknown>,
    );
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}


export async function orgLimits(target: string): Promise<ActionResult<OrgLimit[]>> {
  const args = commands.limits(target);
  if (MOCK) return { ok: true, data: structuredClone(mockLimits), log: mockLog(args) };
  return exec(args, (p) => parseLimits(p));
}

export async function runTests(
  target: string, classNames: string, codeCoverage: boolean,
): Promise<ActionResult<ApexTestResult>> {
  const args = commands.runTests(target, classNames, codeCoverage);
  const invalid = validateClassNames(classNames);
  if (invalid) return { ok: false, error: invalid, log: mockLog(args) };
  if (MOCK) return { ok: true, data: mockTestResult(classNames), log: mockLog(args) };
  // Test runs can take a while; allow up to 35 minutes.
  return exec(args, (p) => parseTestResult(p), 35 * 60_000);
}

export async function listLogs(target: string): Promise<ActionResult<DebugLog[]>> {
  const args = commands.listLogs(target);
  if (MOCK) return { ok: true, data: structuredClone(mockLogs), log: mockLog(args) };
  return exec(args, (p) => parseDebugLogs(p));
}

export async function getLog(target: string, logId: string): Promise<ActionResult<string>> {
  const args = commands.getLog(target, logId);
  if (!/^[A-Za-z0-9]{15,18}$/.test(logId))
    return { ok: false, error: 'That log ID does not look valid.', log: mockLog(args) };
  if (MOCK) return { ok: true, data: mockLogBody, log: mockLog(args) };
  return exec(args, (p) => parseLogBody(p));
}

export async function deploy(
  target: string, req: DeployRequest,
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.deploy(target, req);
  if (!req.projectDir.trim())
    return { ok: false, error: 'Choose your Salesforce project folder first.', log: mockLog(args) };
  if (MOCK) {
    return {
      ok: true,
      data: { status: req.dryRun ? 'Succeeded (validation only)' : 'Succeeded', numberComponentsDeployed: 12, numberComponentErrors: 0 },
      log: mockLog(args),
    };
  }
  return exec(args, (p) => redact((p.result ?? {}) as Record<string, unknown>) as Record<string, unknown>,
    35 * 60_000, req.projectDir);
}

export async function retrieve(
  target: string, req: RetrieveRequest,
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.retrieve(target, req);
  if (!req.projectDir.trim())
    return { ok: false, error: 'Choose your Salesforce project folder first.', log: mockLog(args) };
  if (MOCK) {
    return { ok: true, data: { status: 'Succeeded', numberFilesRetrieved: 12 }, log: mockLog(args) };
  }
  return exec(args, (p) => redact((p.result ?? {}) as Record<string, unknown>) as Record<string, unknown>,
    35 * 60_000, req.projectDir);
}

export async function renameAlias(
  username: string, oldAlias: string | undefined, newAlias: string,
): Promise<ActionResult<Org[]>> {
  const alias = newAlias.trim();
  const invalid = validateAlias(alias);
  const args = commands.aliasSet(alias, username);
  if (invalid) return { ok: false, error: invalid, log: mockLog(args) };
  if (MOCK) {
    mockState = mockState.map((o) =>
      o.username === username ? { ...o, alias, target: alias } : o);
    return { ok: true, data: structuredClone(mockState), log: mockLog(args) };
  }
  const res = await exec(args, () => undefined);
  if (!res.ok) return { ok: false, error: res.error, log: res.log };
  if (oldAlias && oldAlias !== alias) await exec(commands.aliasUnset(oldAlias), () => undefined);
  const refreshed = await listOrgs();
  return { ok: true, data: refreshed.data ?? [], log: res.log };
}

function parseQueryPayload(p: ReturnType<typeof parseSfJson>): QueryResult {
  const r = (p.result ?? {}) as { totalSize?: number; records?: Record<string, unknown>[] };
  const records = (r.records ?? []).map((rec) => {
    const { attributes, ...rest } = rec as Record<string, unknown> & { attributes?: unknown };
    void attributes;
    return redact(rest) as Record<string, unknown>;
  });
  return { totalSize: r.totalSize ?? records.length, records };
}

function invalid<T>(error: string, args: string[]): ActionResult<T> {
  return { ok: false, error, log: mockLog(args) };
}

export async function listObjects(target: string): Promise<ActionResult<string[]>> {
  const args = commands.listObjects(target);
  if (MOCK) return { ok: true, data: [...mockObjects], log: mockLog(args) };
  return exec(args, (p) => parseObjectList(p));
}

export async function describeObject(
  target: string, objectName: string,
): Promise<ActionResult<SchemaObject>> {
  const args = commands.describeObject(target, objectName.trim());
  const bad = validateApiName(objectName);
  if (bad) return invalid(bad, args);
  if (MOCK) return { ok: true, data: mockDescribe(objectName.trim()), log: mockLog(args) };
  return exec(args, (p) => parseDescribe(p, objectName.trim()));
}

export async function listUsers(target: string): Promise<ActionResult<QueryResult>> {
  if (MOCK) return { ok: true, data: structuredClone(mockUsers), log: mockLog(commands.query(target, USERS_SOQL)) };
  return query(target, USERS_SOQL);
}

export async function listJobs(target: string): Promise<ActionResult<JobsResult>> {
  if (MOCK) return { ok: true, data: structuredClone(mockJobs), log: mockLog(commands.query(target, ASYNC_JOBS_SOQL)) };
  const [asyncRes, scheduledRes] = await Promise.all([
    query(target, ASYNC_JOBS_SOQL), query(target, SCHEDULED_JOBS_SOQL),
  ]);
  if (!asyncRes.ok) return { ok: false, error: asyncRes.error, log: asyncRes.log };
  return {
    ok: true,
    data: {
      asyncJobs: asyncRes.data?.records ?? [],
      scheduledJobs: scheduledRes.data?.records ?? [],
    },
    log: asyncRes.log,
  };
}

export async function listPackages(target: string): Promise<ActionResult<InstalledPackage[]>> {
  const args = commands.installedPackages(target);
  if (MOCK) return { ok: true, data: structuredClone(mockPackages), log: mockLog(args) };
  return exec(args, (p) => parsePackages(p));
}

export async function importCsv(
  target: string, objectName: string, externalId: string, csvText: string,
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.upsertBulk(target, objectName.trim(), '<temp-file>', externalId.trim() || 'Id');
  const bad = validateApiName(objectName) ??
    validateApiName(externalId.trim() || 'Id', 'External ID field');
  if (bad) return invalid(bad, args);
  if (!csvText.trim()) return invalid('Choose a CSV file with a header row first.', args);
  if (csvText.length > 20_000_000) return invalid('That CSV is over 20 MB — split it into smaller files.', args);
  if (MOCK) {
    const rows = Math.max(0, csvText.trim().split(/\r?\n/).length - 1);
    return {
      ok: true,
      data: { status: 'Succeeded (demo)', numberRecordsProcessed: rows, numberRecordsFailed: 0 },
      log: mockLog(args),
    };
  }
  const dir = await mkdtemp(join(tmpdir(), 'orgdesk-'));
  const file = join(dir, 'import.csv');
  try {
    await writeFile(file, csvText, 'utf8');
    return await exec(
      commands.upsertBulk(target, objectName.trim(), file, externalId.trim() || 'Id'),
      (p) => redact((p.result ?? {}) as Record<string, unknown>) as Record<string, unknown>,
      15 * 60_000,
    );
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function graphql(
  target: string, queryText: string,
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.graphql(target, '<temp-file>');
  if (!queryText.trim()) return invalid('Enter a GraphQL query first.', args);
  if (MOCK) return { ok: true, data: structuredClone(mockGraphql), log: mockLog(args) };
  const bin = await findBinary();
  if (!bin) return exec(args, () => ({}));
  const dir = await mkdtemp(join(tmpdir(), 'orgdesk-'));
  const file = join(dir, 'query.graphql');
  try {
    await writeFile(file, queryText, 'utf8');
    const realArgs = commands.graphql(target, file);
    const out = await run(bin, realArgs, 120_000);
    const log = logEntry(bin.label, realArgs, out, out.code === 0);
    if (out.code !== 0) {
      return {
        ok: false,
        error: redactText(out.stderr || out.stdout || 'GraphQL request failed.').slice(0, 600),
        log,
      };
    }
    let data: Record<string, unknown>;
    try {
      data = redact(JSON.parse(out.stdout)) as Record<string, unknown>;
    } catch {
      data = { response: redactText(out.stdout.trim()) };
    }
    return { ok: true, data, log };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function listSandboxes(target: string): Promise<ActionResult<QueryResult>> {
  const args = commands.toolingQuery(target, SANDBOXES_SOQL);
  if (MOCK) return { ok: true, data: structuredClone(mockSandboxes), log: mockLog(args) };
  return exec(args, parseQueryPayload);
}

export async function createSandbox(
  target: string, name: string, licenseType: SandboxLicenseType,
  sourceSandboxName?: string,
): Promise<ActionResult<Record<string, unknown>>> {
  const source = sourceSandboxName?.trim() || undefined;
  const args = commands.createSandbox(target, name.trim(), licenseType, source);
  const bad = validateSandboxName(name) ??
    (source ? validateSandboxName(source) : null);
  if (bad) return invalid(bad, args);
  if (!['Developer', 'Developer_Pro', 'Partial', 'Full'].includes(licenseType))
    return invalid('Choose a sandbox license type.', args);
  if (MOCK) {
    return {
      ok: true,
      data: { status: 'Started (demo)', sandboxName: name.trim(), licenseType, sourceSandboxName: source },
      log: mockLog(args),
    };
  }
  return exec(args,
    (p) => redact((p.result ?? {}) as Record<string, unknown>) as Record<string, unknown>,
    15 * 60_000);
}

export async function deleteSandbox(
  sandboxTarget: string,
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.deleteSandbox(sandboxTarget.trim());
  const bad = validateSandboxTarget(sandboxTarget);
  if (bad) return invalid(bad, args);
  if (MOCK) {
    return { ok: true, data: { status: 'Deleted (demo)', sandbox: sandboxTarget.trim() }, log: mockLog(args) };
  }
  return exec(args,
    (p) => redact((p.result ?? {}) as Record<string, unknown>) as Record<string, unknown>,
    15 * 60_000);
}

export async function runCodeAnalyzer(
  projectDir: string, targetPath: string,
): Promise<ActionResult<CodeAnalyzerResult>> {
  const args = commands.codeAnalyzer(targetPath.trim() || 'force-app', '<temp-file>');
  if (!projectDir.trim()) return invalid('Choose your Salesforce project folder first.', args);
  const bad = validateRelativePath(targetPath.trim() || 'force-app');
  if (bad) return invalid(bad, args);
  if (MOCK) return { ok: true, data: structuredClone(mockCodeAnalyzer), log: mockLog(args) };
  const bin = await findBinary();
  if (!bin) return exec(args, () => ({ violations: [], summary: '' }));
  const dir = await mkdtemp(join(tmpdir(), 'orgdesk-'));
  const outputFile = join(dir, 'code-analyzer.json');
  try {
    const realArgs = commands.codeAnalyzer(targetPath.trim() || 'force-app', outputFile);
    const out = await run(bin, realArgs, 20 * 60_000, projectDir);
    let violations: CodeAnalyzerResult['violations'] | null = null;
    try {
      violations = parseViolations(JSON.parse(await readFile(outputFile, 'utf8')));
    } catch { violations = null; }
    const log = logEntry(bin.label, realArgs, out, violations !== null);
    if (violations === null) {
      const text = `${out.stdout}\n${out.stderr}`;
      const pluginMissing = /code-analyzer.*(not found|is not a sf command|command not found)|No such command/i.test(text);
      return {
        ok: false,
        error: pluginMissing
          ? 'Salesforce Code Analyzer plugin is not installed. Use the install button below, then run again.'
          : redactText(out.stderr || out.stdout || 'Code Analyzer did not produce results.').slice(0, 600),
        data: pluginMissing ? { violations: [], summary: '', pluginMissing: true } : undefined,
        log,
      };
    }
    return {
      ok: true,
      data: { violations, summary: `${violations.length} violation(s) found.` },
      log,
    };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function installCodeAnalyzer(): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.installCodeAnalyzer();
  if (MOCK) return { ok: true, data: { status: 'Installed (demo)' }, log: mockLog(args) };
  const bin = await findBinary();
  if (!bin) return exec(args, () => ({}));
  const out = await run(bin, args, 15 * 60_000);
  const ok = out.code === 0;
  return {
    ok,
    data: ok ? { status: 'Code Analyzer plugin installed.' } : undefined,
    error: ok ? undefined
      : redactText(out.stderr || out.stdout || 'Plugin install failed.').slice(0, 600),
    log: logEntry(bin.label, args, out, ok),
  };
}

export async function backup(
  target: string, folder: string, objects: string[], includeMetadata: boolean,
): Promise<ActionResult<BackupResult>> {
  const args = commands.query(target, 'SELECT FIELDS(ALL) FROM <object> LIMIT 2000');
  if (!folder.trim()) return invalid('Choose a backup folder first.', args);
  const names = [...new Set(objects.map((o) => o.trim()).filter(Boolean))];
  if (!names.length) return invalid('Enter at least one object to back up.', args);
  for (const name of names) {
    const bad = validateApiName(name);
    if (bad) return invalid(bad, args);
  }
  if (MOCK) {
    return {
      ok: true,
      data: {
        files: names.map((n) => join(folder, `${n}.csv`)),
        metadataRetrieved: includeMetadata, errors: [],
      },
      log: mockLog(args),
    };
  }
  try {
    if (!statSync(folder).isDirectory())
      return invalid('That backup folder does not exist.', args);
  } catch {
    return invalid('That backup folder does not exist.', args);
  }
  const files: string[] = [];
  const errors: string[] = [];
  let lastLog: CommandLogEntry = mockLog(args);
  for (const name of names) {
    const res = await query(target, `SELECT FIELDS(ALL) FROM ${name} LIMIT 2000`);
    lastLog = res.log;
    if (!res.ok || !res.data) {
      errors.push(`${name}: ${res.error ?? 'query failed'}`);
      continue;
    }
    const file = join(folder, `${name}.csv`);
    await writeFile(file, recordsToCsv(res.data.records), 'utf8');
    files.push(file);
  }
  let metadataRetrieved = false;
  if (includeMetadata) {
    const res = await retrieve(target, {
      projectDir: folder, sourceDir: 'force-app',
      metadata: 'ApexClass,ApexTrigger,LightningComponentBundle',
    });
    lastLog = res.log;
    metadataRetrieved = res.ok;
    if (!res.ok) errors.push(`Metadata: ${res.error ?? 'retrieve failed'}`);
  }
  return {
    ok: files.length > 0 || metadataRetrieved,
    data: { files, metadataRetrieved, errors },
    error: files.length === 0 && !metadataRetrieved ? errors.join('; ') : undefined,
    log: lastLog,
  };
}

/* ---------- v0.5.0 Phase A ---------- */

function recordResult(p: ReturnType<typeof parseSfJson>): Record<string, unknown> {
  const r = p.result;
  if (Array.isArray(r)) return { records: redact(r) };
  return redact((r ?? {}) as Record<string, unknown>) as Record<string, unknown>;
}

async function orgListAfter(
  res: ActionResult<unknown>,
): Promise<ActionResult<Org[]>> {
  if (!res.ok) return { ok: false, error: res.error, log: res.log };
  const refreshed = await listOrgs();
  return { ok: true, data: refreshed.data ?? [], log: res.log };
}

export async function createScratch(
  devHub: string, alias: string, edition: ScratchEdition, durationDays: number,
): Promise<ActionResult<Org[]>> {
  const args = commands.createScratch(devHub, alias.trim(), edition, durationDays);
  const bad = validateAlias(alias) ??
    (!['developer', 'enterprise'].includes(edition) ? 'Choose an edition.' : null) ??
    (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 30
      ? 'Duration must be 1–30 days.' : null);
  if (bad) return invalid(bad, args);
  if (MOCK) {
    mockState = [...mockState.filter((o) => o.alias !== alias.trim()), {
      target: alias.trim(), alias: alias.trim(),
      username: `test-${alias.trim().toLowerCase()}@example.com`,
      orgId: '00D000000000099', instanceUrl: 'https://example.scratch.my.salesforce.com',
      kind: 'scratch', connectedStatus: 'Active', isDefault: false,
      isDefaultDevHub: false, isDevHub: false, isSandbox: false,
      expirationDate: new Date(Date.now() + durationDays * 86400_000).toISOString().slice(0, 10),
      edition: edition === 'developer' ? 'Developer Edition' : 'Enterprise Edition',
    }];
    return { ok: true, data: structuredClone(mockState), log: mockLog(args) };
  }
  return orgListAfter(await exec(args, recordResult, 15 * 60_000));
}

export async function deleteScratch(target: string): Promise<ActionResult<Org[]>> {
  const args = commands.deleteScratch(target);
  if (MOCK) {
    mockState = mockState.filter((o) => o.target !== target);
    return { ok: true, data: structuredClone(mockState), log: mockLog(args) };
  }
  return orgListAfter(await exec(args, recordResult, 5 * 60_000));
}

export async function cleanScratch(): Promise<ActionResult<Org[]>> {
  const args = commands.cleanScratch();
  if (MOCK) {
    mockState = mockState.filter((o) =>
      o.kind !== 'scratch' || !o.expirationDate ||
      new Date(o.expirationDate) >= new Date());
    return { ok: true, data: structuredClone(mockState), log: mockLog(args) };
  }
  return orgListAfter(await exec(args, recordResult, 5 * 60_000));
}

export async function deleteRecords(
  target: string, objectName: string, ids: string[],
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.deleteBulk(target, objectName.trim(), '<temp-file>');
  const bad = validateApiName(objectName) ??
    (!ids.length ? 'Select at least one record.' : null) ??
    ids.map((id) => validateRecordId(id)).find(Boolean) ?? null;
  if (bad) return invalid(bad, args);
  if (MOCK) {
    return { ok: true, data: { status: 'Succeeded (demo)', numberRecordsProcessed: ids.length },
      log: mockLog(args) };
  }
  const dir = await mkdtemp(join(tmpdir(), 'orgdesk-'));
  const file = join(dir, 'delete.csv');
  try {
    await writeFile(file, `Id\n${ids.join('\n')}\n`, 'utf8');
    return await exec(commands.deleteBulk(target, objectName.trim(), file),
      recordResult, 15 * 60_000);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function deleteLogs(
  target: string, ids: string[],
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.deleteRecord(target, 'ApexLog', ids[0] ?? '', true);
  const bad = (!ids.length ? 'Select at least one log.' : null) ??
    ids.map((id) => validateRecordId(id, 'Log ID')).find(Boolean) ?? null;
  if (bad) return invalid(bad, args);
  if (MOCK) {
    return { ok: true, data: { deleted: ids.length }, log: mockLog(args) };
  }
  let last: ActionResult<Record<string, unknown>> | null = null;
  let deleted = 0;
  for (const id of ids) {
    last = await exec(commands.deleteRecord(target, 'ApexLog', id, true), recordResult);
    if (!last.ok) return { ...last, data: { deleted } };
    deleted++;
  }
  return { ok: true, data: { deleted }, log: last!.log };
}

export async function enableLogging(
  target: string, userId: string, minutes: number,
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.createRecord(target, 'TraceFlag', '<values>', true);
  if (![30, 120, 1440].includes(minutes))
    return invalid('Choose 30 minutes, 2 hours or 24 hours.', args);
  if (userId !== 'current') {
    const bad = validateRecordId(userId, 'User ID');
    if (bad) return invalid(bad, args);
  }
  if (MOCK) {
    return { ok: true, data: { status: 'Logging on (demo)', minutes }, log: mockLog(args) };
  }
  let tracedId = userId;
  if (userId === 'current') {
    const display = await displayOrg(target);
    const username = display.data?.username;
    if (!display.ok || typeof username !== 'string')
      return { ok: false, error: 'Could not find the current user for this org.', log: display.log };
    const found = await query(target,
      `SELECT Id FROM User WHERE Username = '${soqlEscape(username)}' LIMIT 1`);
    tracedId = String(found.data?.records[0]?.Id ?? '');
    if (!found.ok || !tracedId)
      return { ok: false, error: found.error ?? 'Current user not found.', log: found.log };
  }
  let level = await query(target, DEBUG_LEVEL_SOQL, true);
  if (level.ok && !level.data?.records.length)
    level = await query(target, 'SELECT Id, DeveloperName FROM DebugLevel LIMIT 1', true);
  const levelId = String(level.data?.records[0]?.Id ?? '');
  if (!level.ok || !levelId) {
    return {
      ok: false,
      error: level.error ??
        'No DebugLevel found in this org. Open Developer Console once (it creates SFDC_DevConsole), then try again.',
      log: level.log,
    };
  }
  const start = new Date();
  // TraceFlag expiration must be < 24h after start.
  const end = new Date(start.getTime() + Math.min(minutes, 1439) * 60_000);
  const values =
    `TracedEntityId=${tracedId} DebugLevelId=${levelId} LogType=USER_DEBUG ` +
    `StartDate=${start.toISOString()} ExpirationDate=${end.toISOString()}`;
  return exec(commands.createRecord(target, 'TraceFlag', values, true), recordResult);
}

export async function abortJob(
  target: string, jobId: string,
): Promise<ActionResult<Record<string, unknown>>> {
  // AsyncApexJob.Status is not updatable; System.abortJob is the
  // supported route (CronTrigger Id for scheduled jobs).
  const bad = validateRecordId(jobId, 'Job ID');
  if (bad) return invalid(bad, commands.apex(target, '<temp-file>'));
  return runApex(target, `System.abortJob('${jobId.trim()}');`);
}

export async function listDeployments(target: string): Promise<ActionResult<QueryResult>> {
  const args = commands.toolingQuery(target, DEPLOYMENTS_SOQL);
  if (MOCK) return { ok: true, data: structuredClone(mockDeployments), log: mockLog(args) };
  return exec(args, parseQueryPayload);
}

export async function cancelDeployment(
  target: string, jobId: string,
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.cancelDeploy(target, jobId.trim());
  const bad = validateRecordId(jobId, 'Deployment job ID');
  if (bad) return invalid(bad, args);
  if (MOCK) return { ok: true, data: { status: 'Canceling (demo)' }, log: mockLog(args) };
  return exec(args, recordResult, 5 * 60_000);
}

export async function freezeUser(
  target: string, userId: string, frozen: boolean,
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.updateRecord(target, 'UserLogin', '<id>', `IsFrozen=${frozen}`);
  const bad = validateRecordId(userId, 'User ID');
  if (bad) return invalid(bad, args);
  if (MOCK) {
    return { ok: true, data: { userId, isFrozen: frozen }, log: mockLog(args) };
  }
  const found = await query(target,
    `SELECT Id, IsFrozen FROM UserLogin WHERE UserId = '${userId.trim()}' LIMIT 1`);
  const loginId = String(found.data?.records[0]?.Id ?? '');
  if (!found.ok || !loginId)
    return { ok: false, error: found.error ?? 'No UserLogin record for this user (Manage Users permission needed).', log: found.log };
  return exec(
    commands.updateRecord(target, 'UserLogin', loginId, `IsFrozen=${frozen}`),
    recordResult);
}

export async function generatePassword(
  target: string, username: string,
): Promise<ActionResult<GeneratedPassword>> {
  const args = commands.generatePassword(target, username.trim());
  const bad = validateUsername(username);
  if (bad) return invalid(bad, args);
  if (MOCK) {
    return {
      ok: true,
      data: { username: username.trim(), password: 'Demo-Password-123!' },
      log: mockLog(args),
    };
  }
  const bin = await findBinary();
  if (!bin) return exec(args, () => ({ username: '', password: '' }));
  const out = await run(bin, args, 120_000);
  const payload = parseSfJson(out.stdout);
  const ok = out.code === 0 && (payload.status === undefined || payload.status === 0);
  // logEntry redacts the password from stdout before it reaches the log.
  const log = logEntry(bin.label, args, out, ok);
  if (!ok) {
    return {
      ok: false,
      error: redactText(payload.message || out.stderr ||
        'Password generation failed. This command works for scratch org users created locally.').slice(0, 600),
      log,
    };
  }
  const result = payload.result as Record<string, unknown> | Record<string, unknown>[] | undefined;
  const row = (Array.isArray(result) ? result[0] : result) ?? {};
  const password = typeof row.password === 'string' ? row.password : '';
  if (!password)
    return { ok: false, error: 'The CLI did not return a password.', log };
  return {
    ok: true,
    data: {
      username: typeof row.username === 'string' ? row.username : username.trim(),
      password,
    },
    log,
  };
}

export async function listPermSets(
  target: string, userId: string,
): Promise<ActionResult<QueryResult>> {
  const soql =
    'SELECT Id, PermissionSet.Name, PermissionSet.Label FROM PermissionSetAssignment ' +
    `WHERE AssigneeId = '${userId.trim()}' AND PermissionSet.IsOwnedByProfile = false ` +
    'ORDER BY PermissionSet.Label LIMIT 200';
  const bad = validateRecordId(userId, 'User ID');
  if (bad) return invalid(bad, commands.query(target, soql));
  if (MOCK) return { ok: true, data: structuredClone(mockPermSets), log: mockLog(commands.query(target, soql)) };
  return query(target, soql);
}

export async function assignPermSet(
  target: string, userId: string, name: string,
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.createRecord(target, 'PermissionSetAssignment', '<values>');
  const bad = validateRecordId(userId, 'User ID') ??
    validateApiName(name, 'Permission set name');
  if (bad) return invalid(bad, args);
  if (MOCK) {
    return { ok: true, data: { status: 'Assigned (demo)', permissionSet: name.trim() }, log: mockLog(args) };
  }
  const found = await query(target,
    `SELECT Id FROM PermissionSet WHERE Name = '${soqlEscape(name.trim())}' ` +
    'AND IsOwnedByProfile = false LIMIT 1');
  const permSetId = String(found.data?.records[0]?.Id ?? '');
  if (!found.ok || !permSetId)
    return { ok: false, error: found.error ?? `No permission set named "${name.trim()}" (use its API name).`, log: found.log };
  return exec(commands.createRecord(target, 'PermissionSetAssignment',
    `AssigneeId=${userId.trim()} PermissionSetId=${permSetId}`), recordResult);
}

export async function removePermSet(
  target: string, assignmentId: string,
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.deleteRecord(target, 'PermissionSetAssignment', assignmentId.trim());
  const bad = validateRecordId(assignmentId, 'Assignment ID');
  if (bad) return invalid(bad, args);
  if (MOCK) return { ok: true, data: { status: 'Removed (demo)' }, log: mockLog(args) };
  return exec(args, recordResult);
}

export async function installPackage(
  target: string, packageId: string,
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.installPackage(target, packageId.trim());
  const bad = validatePackageId(packageId);
  if (bad) return invalid(bad, args);
  if (MOCK) {
    return { ok: true, data: { status: 'SUCCESS (demo)', packageId: packageId.trim() }, log: mockLog(args) };
  }
  return exec(args, recordResult, 20 * 60_000);
}

function parseRecordList(p: ReturnType<typeof parseSfJson>): QueryResult {
  const r = p.result;
  const records = (Array.isArray(r) ? r : []) as Record<string, unknown>[];
  return { totalSize: records.length, records: redact(records) as Record<string, unknown>[] };
}

export async function listDevHubPackages(target: string): Promise<ActionResult<QueryResult>> {
  const args = commands.packageList(target);
  if (MOCK) return { ok: true, data: structuredClone(mockDevHubPackages), log: mockLog(args) };
  return exec(args, parseRecordList);
}

export async function listPackageVersions(target: string): Promise<ActionResult<QueryResult>> {
  const args = commands.packageVersionList(target);
  if (MOCK) return { ok: true, data: structuredClone(mockPackageVersions), log: mockLog(args) };
  return exec(args, parseRecordList);
}

export async function refreshSandbox(
  target: string, name: string,
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.refreshSandbox(target, name.trim());
  const bad = validateSandboxName(name);
  if (bad) return invalid(bad, args);
  if (MOCK) {
    return { ok: true, data: { status: 'Refresh started (demo)', sandboxName: name.trim() }, log: mockLog(args) };
  }
  return exec(args, recordResult, 5 * 60_000);
}

export async function orgInsights(target: string): Promise<ActionResult<OrgInsights>> {
  const args = commands.query(target, LICENSES_SOQL);
  if (MOCK) {
    return {
      ok: true,
      data: { licenses: structuredClone(mockLicenses), inactiveUsers: 3, activeUsers: 22 },
      log: mockLog(args),
    };
  }
  const [licenses, inactive, active] = await Promise.all([
    query(target, LICENSES_SOQL),
    query(target, INACTIVE_USERS_SOQL),
    query(target, 'SELECT Id FROM User WHERE IsActive = true LIMIT 2000'),
  ]);
  if (!licenses.ok) return { ok: false, error: licenses.error, log: licenses.log };
  return {
    ok: true,
    data: {
      licenses: licenses.data?.records ?? [],
      inactiveUsers: inactive.data?.totalSize ?? 0,
      activeUsers: active.data?.totalSize ?? 0,
    },
    log: licenses.log,
  };
}

/** One GET to GitHub on startup; no telemetry, failures are silent. */
export async function checkUpdate(): Promise<UpdateInfo | null> {
  if (MOCK) return null;
  try {
    const current = app.getVersion();
    const res = await fetch(
      'https://api.github.com/repos/Sahildholpuria/orgdesk/releases/latest',
      {
        headers: { 'User-Agent': 'OrgDesk', Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(5000),
      });
    if (!res.ok) return null;
    const data = await res.json() as { tag_name?: string; html_url?: string };
    const latest = (data.tag_name ?? '').replace(/^v/i, '');
    if (!latest || compareVersions(latest, current) <= 0) return null;
    return {
      current, latest,
      url: data.html_url ?? 'https://github.com/Sahildholpuria/orgdesk/releases',
    };
  } catch {
    return null;
  }
}

/* ---------- v0.5.0 Phase B ---------- */

async function describeFields(target: string, objectName: string) {
  const res = await describeObject(target, objectName);
  return res;
}

function copyWhere(where: string): string {
  const w = where.trim();
  return w ? ` WHERE ${w}` : '';
}

export async function copyCheck(
  source: string, target: string, objectName: string, where: string, limit: number,
): Promise<ActionResult<CopyCheck>> {
  const args = commands.query(source, `SELECT Id FROM ${objectName.trim()}`);
  const bad = validateApiName(objectName) ?? validateWhere(where) ??
    (source === target ? 'Source and target org must be different.' : null) ??
    (!Number.isInteger(limit) || limit < 1 || limit > 10000
      ? 'Limit must be 1–10000.' : null);
  if (bad) return invalid(bad, args);
  if (MOCK) {
    return {
      ok: true,
      data: {
        sourceCount: 3, targetCount: 2, existingIds: ['001000000000001'],
        fields: ['Name', 'Industry', 'AnnualRevenue'],
      },
      log: mockLog(args),
    };
  }
  const desc = await describeFields(source, objectName.trim());
  if (!desc.ok || !desc.data) return { ok: false, error: desc.error, log: desc.log };
  const fields = copyableFields(desc.data.fields);
  const src = await query(source,
    `SELECT Id FROM ${objectName.trim()}${copyWhere(where)} LIMIT ${limit}`);
  if (!src.ok || !src.data) return { ok: false, error: src.error, log: src.log };
  const ids = src.data.records.map((r) => String(r.Id));
  const tgt = await query(target, `SELECT Id FROM ${objectName.trim()} LIMIT 10000`);
  const targetIds = new Set((tgt.data?.records ?? []).map((r) => String(r.Id)));
  return {
    ok: true,
    data: {
      sourceCount: ids.length,
      targetCount: tgt.data?.totalSize ?? targetIds.size,
      existingIds: ids.filter((id) => targetIds.has(id)),
      fields,
    },
    log: src.log,
  };
}

export async function copyRecords(
  source: string, target: string, objectName: string, where: string,
  limit: number, mode: 'insert' | 'upsert-id',
): Promise<ActionResult<Record<string, unknown>>> {
  const args = mode === 'insert'
    ? commands.importBulk(target, objectName.trim(), '<temp-file>')
    : commands.upsertBulk(target, objectName.trim(), '<temp-file>', 'Id');
  const bad = validateApiName(objectName) ?? validateWhere(where) ??
    (source === target ? 'Source and target org must be different.' : null) ??
    (!Number.isInteger(limit) || limit < 1 || limit > 10000
      ? 'Limit must be 1–10000.' : null);
  if (bad) return invalid(bad, args);
  if (MOCK) {
    return {
      ok: true,
      data: { status: 'Succeeded (demo)', numberRecordsProcessed: 3, numberRecordsFailed: 0 },
      log: mockLog(args),
    };
  }
  const desc = await describeFields(source, objectName.trim());
  if (!desc.ok || !desc.data) return { ok: false, error: desc.error, log: desc.log };
  const fields = copyableFields(desc.data.fields);
  const select = mode === 'upsert-id' ? ['Id', ...fields] : fields;
  const src = await query(source,
    `SELECT ${select.join(', ')} FROM ${objectName.trim()}${copyWhere(where)} LIMIT ${limit}`);
  if (!src.ok || !src.data) return { ok: false, error: src.error, log: src.log };
  if (!src.data.records.length)
    return { ok: false, error: 'No source records matched.', log: src.log };
  const rows = src.data.records.map((rec) => {
    const out: Record<string, unknown> = {};
    for (const f of select) {
      const v = rec[f];
      out[f] = v === null || v === undefined || typeof v === 'object' ? '' : v;
    }
    return out;
  });
  const dir = await mkdtemp(join(tmpdir(), 'orgdesk-'));
  const file = join(dir, 'copy.csv');
  try {
    await writeFile(file, recordsToCsv(rows), 'utf8');
    const realArgs = mode === 'insert'
      ? commands.importBulk(target, objectName.trim(), file)
      : commands.upsertBulk(target, objectName.trim(), file, 'Id');
    return await exec(realArgs, recordResult, 20 * 60_000);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function backupAll(
  target: string, folder: string,
): Promise<ActionResult<BackupAllResult>> {
  const args = commands.listObjects(target);
  if (!folder.trim()) return invalid('Choose a backup folder first.', args);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const dest = join(folder, `orgdesk-backup-${stamp}`);
  if (MOCK) {
    const manifest = buildBackupManifest(target, [
      { name: 'Account', count: 3, file: 'Account.csv' },
      { name: 'Contact', count: 5, file: 'Contact.csv' },
    ], []);
    return { ok: true, data: { folder: dest, manifest }, log: mockLog(args) };
  }
  try {
    if (!statSync(folder).isDirectory()) return invalid('That folder does not exist.', args);
  } catch { return invalid('That folder does not exist.', args); }
  const listed = await listObjects(target);
  if (!listed.ok || !listed.data)
    return { ok: false, error: listed.error, log: listed.log };
  await mkdir(dest, { recursive: true });
  const objects: BackupAllResult['manifest']['objects'] = [];
  const errors: string[] = [];
  let lastLog = listed.log;
  for (const name of listed.data) {
    const res = await query(target, `SELECT FIELDS(ALL) FROM ${name} LIMIT 2000`);
    lastLog = res.log;
    if (!res.ok || !res.data) { errors.push(`${name}: ${res.error ?? 'query failed'}`); continue; }
    if (!res.data.records.length) continue;
    await writeFile(join(dest, `${name}.csv`), recordsToCsv(res.data.records), 'utf8');
    objects.push({ name, count: res.data.records.length, file: `${name}.csv` });
  }
  const manifest = buildBackupManifest(target, objects, errors);
  await writeFile(join(dest, 'backup.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return { ok: objects.length > 0, data: { folder: dest, manifest },
    error: objects.length ? undefined : 'No objects could be backed up.', log: lastLog };
}

export async function backupHistory(
  folder: string,
): Promise<ActionResult<BackupHistoryEntry[]>> {
  const args = ['backup', 'history', folder];
  if (!folder.trim()) return invalid('Choose a folder first.', args);
  if (MOCK) {
    return {
      ok: true,
      data: [{
        folder: join(folder, 'orgdesk-backup-demo'),
        manifest: buildBackupManifest('UAT',
          [{ name: 'Account', count: 3, file: 'Account.csv' }], []),
      }],
      log: mockLog(args),
    };
  }
  const entries: BackupHistoryEntry[] = [];
  const check = async (dir: string) => {
    try {
      const raw = await readFile(join(dir, 'backup.json'), 'utf8');
      entries.push({ folder: dir, manifest: JSON.parse(raw) });
    } catch { /* not a backup folder */ }
  };
  await check(folder);
  try {
    for (const name of await readdir(folder)) await check(join(folder, name));
  } catch {
    return invalid('That folder could not be read.', args);
  }
  entries.sort((a, b) => b.manifest.createdAt.localeCompare(a.manifest.createdAt));
  return { ok: true, data: entries, log: mockLog(args) };
}

async function readBackupCsv(
  backupFolder: string, objectName: string,
): Promise<{ file: string; rows: number } | null> {
  const file = join(backupFolder, `${objectName.trim()}.csv`);
  try {
    const text = await readFile(file, 'utf8');
    return { file, rows: Math.max(0, text.trim().split(/\r?\n/).length - 1) };
  } catch { return null; }
}

export async function restoreCheck(
  target: string, backupFolder: string, objectName: string,
): Promise<ActionResult<RestoreCheck>> {
  const args = commands.query(target, `SELECT Id FROM ${objectName.trim()}`);
  const bad = validateApiName(objectName) ??
    (!backupFolder.trim() ? 'Choose a backup folder first.' : null);
  if (bad) return invalid(bad, args);
  if (MOCK) {
    return { ok: true, data: { backupCount: 3, orgCount: 2 }, log: mockLog(args) };
  }
  const csv = await readBackupCsv(backupFolder, objectName);
  if (!csv) return invalid(`No ${objectName.trim()}.csv in that backup folder.`, args);
  const org = await query(target, `SELECT Id FROM ${objectName.trim()} LIMIT 10000`);
  if (!org.ok) return { ok: false, error: org.error, log: org.log };
  return {
    ok: true,
    data: { backupCount: csv.rows, orgCount: org.data?.totalSize ?? 0 },
    log: org.log,
  };
}

export async function restoreBackup(
  target: string, backupFolder: string, objectName: string,
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.upsertBulk(target, objectName.trim(), '<backup-file>', 'Id');
  const bad = validateApiName(objectName) ??
    (!backupFolder.trim() ? 'Choose a backup folder first.' : null);
  if (bad) return invalid(bad, args);
  if (MOCK) {
    return { ok: true, data: { status: 'Restored (demo)', numberRecordsProcessed: 3 }, log: mockLog(args) };
  }
  const csv = await readBackupCsv(backupFolder, objectName);
  if (!csv) return invalid(`No ${objectName.trim()}.csv in that backup folder.`, args);
  return exec(commands.upsertBulk(target, objectName.trim(), csv.file, 'Id'),
    recordResult, 20 * 60_000);
}

export async function healthCheck(
  target: string,
): Promise<ActionResult<HealthFinding[]>> {
  const args = commands.query(target, INACTIVE_USERS_SOQL);
  if (MOCK) return { ok: true, data: structuredClone(mockHealth), log: mockLog(args) };
  const [inactive, powerful, limits, failed, coverage, insights] = await Promise.all([
    query(target, INACTIVE_USERS_SOQL),
    query(target,
      'SELECT AssigneeId FROM PermissionSetAssignment WHERE ' +
      '(PermissionSet.PermissionsModifyAllData = true OR ' +
      'PermissionSet.PermissionsViewAllData = true) LIMIT 2000'),
    orgLimits(target),
    query(target,
      "SELECT Id FROM AsyncApexJob WHERE Status = 'Failed' " +
      'AND CreatedDate = LAST_N_DAYS:7 LIMIT 2000'),
    query(target, 'SELECT PercentCovered FROM ApexOrgWideCoverage LIMIT 1', true),
    orgInsights(target),
  ]);
  const findings = buildHealthFindings({
    inactiveUsers: inactive.data?.totalSize ?? 0,
    powerfulUsers: new Set((powerful.data?.records ?? [])
      .map((r) => String(r.AssigneeId))).size,
    limitsOver80: (limits.data ?? [])
      .filter((l) => l.max > 0 && ((l.max - l.remaining) / l.max) * 100 > 80)
      .map((l) => ({ name: l.name, usedPct: ((l.max - l.remaining) / l.max) * 100 })),
    failedJobs7d: failed.data?.totalSize ?? 0,
    coveragePct: typeof coverage.data?.records[0]?.PercentCovered === 'number'
      ? coverage.data.records[0].PercentCovered as number : null,
    fullLicenses: (insights.data?.licenses ?? [])
      .filter((l) => Number(l.TotalLicenses) > 0 &&
        Number(l.UsedLicenses) >= Number(l.TotalLicenses))
      .map((l) => String(l.Name)),
  });
  return { ok: true, data: findings, log: inactive.log };
}

async function listFilesRecursive(root: string, base = ''): Promise<string[]> {
  const out: string[] = [];
  let names: string[] = [];
  try { names = await readdir(join(root, base)); } catch { return out; }
  for (const name of names) {
    const rel = base ? `${base}/${name}` : name;
    try {
      if (statSync(join(root, rel)).isDirectory())
        out.push(...await listFilesRecursive(root, rel));
      else out.push(rel);
    } catch { /* skip unreadable */ }
  }
  return out;
}

export async function compareDeploy(
  target: string, projectDir: string, sourceDir: string, metadata: string,
): Promise<ActionResult<CompareResult>> {
  const meta = metadata.trim() || 'ApexClass,ApexTrigger,LightningComponentBundle';
  const args = commands.retrieve(target,
    { projectDir: '<temp>', sourceDir: 'force-app', metadata: meta });
  if (!projectDir.trim()) return invalid('Choose your Salesforce project folder first.', args);
  const bad = validateRelativePath(sourceDir.trim() || 'force-app');
  if (bad) return invalid(bad, args);
  if (MOCK) return { ok: true, data: structuredClone(mockCompare), log: mockLog(args) };
  const dir = await mkdtemp(join(tmpdir(), 'orgdesk-compare-'));
  try {
    await mkdir(join(dir, 'force-app'), { recursive: true });
    await writeFile(join(dir, 'sfdx-project.json'), JSON.stringify({
      packageDirectories: [{ path: 'force-app', default: true }],
      namespace: '', sourceApiVersion: '62.0',
    }), 'utf8');
    const res = await retrieve(target,
      { projectDir: dir, sourceDir: 'force-app', metadata: meta });
    if (!res.ok) return { ok: false, error: res.error, log: res.log };
    const localRoot = join(projectDir, sourceDir.trim() || 'force-app');
    const orgRoot = join(dir, 'force-app');
    const [localFiles, orgFiles] = await Promise.all([
      listFilesRecursive(localRoot), listFilesRecursive(orgRoot),
    ]);
    const localSet = new Set(localFiles); const orgSet = new Set(orgFiles);
    const different: CompareResult['different'] = [];
    for (const file of localFiles.filter((f) => orgSet.has(f))) {
      if (different.length >= 20) break;
      try {
        const [a, b] = await Promise.all([
          readFile(join(localRoot, file), 'utf8'),
          readFile(join(orgRoot, file), 'utf8'),
        ]);
        if (a !== b) different.push({ file, diff: simpleDiff(a, b) });
      } catch { /* binary/unreadable: skip diff */ }
    }
    return {
      ok: true,
      data: {
        onlyLocal: localFiles.filter((f) => !orgSet.has(f)).slice(0, 100),
        onlyOrg: orgFiles.filter((f) => !localSet.has(f)).slice(0, 100),
        different,
      },
      log: res.log,
    };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function getRecord(
  target: string, objectName: string, id: string,
): Promise<ActionResult<RecordDetail>> {
  const args = commands.query(target, `SELECT FIELDS(ALL) FROM ${objectName.trim()}`);
  const bad = validateApiName(objectName) ?? validateRecordId(id);
  if (bad) return invalid(bad, args);
  if (MOCK) {
    return {
      ok: true,
      data: {
        objectName: objectName.trim(),
        record: {
          Id: id, Name: 'Acme Corporation', Industry: 'Manufacturing',
          AnnualRevenue: 5000000, Description: 'Demo record',
          CreatedDate: '2026-11-01T10:00:00.000Z',
        },
        editableFields: ['Name', 'Industry', 'AnnualRevenue', 'Description'],
      },
      log: mockLog(args),
    };
  }
  const [desc, found] = await Promise.all([
    describeObject(target, objectName.trim()),
    query(target,
      `SELECT FIELDS(ALL) FROM ${objectName.trim()} WHERE Id = '${id.trim()}' LIMIT 1`),
  ]);
  if (!found.ok || !found.data?.records.length)
    return { ok: false, error: found.error ?? 'Record not found.', log: found.log };
  return {
    ok: true,
    data: {
      objectName: objectName.trim(),
      record: found.data.records[0],
      editableFields: desc.data ? editableFields(desc.data.fields) : [],
    },
    log: found.log,
  };
}

export async function updateRecordFields(
  target: string, objectName: string, id: string, values: Record<string, string>,
): Promise<ActionResult<Record<string, unknown>>> {
  const entries = Object.entries(values);
  const args = commands.updateRecord(target, objectName.trim(), id.trim(), '<values>');
  const bad = validateApiName(objectName) ?? validateRecordId(id) ??
    (!entries.length ? 'No changes to save.' : null) ??
    entries.map(([f]) => validateApiName(f, 'Field name')).find(Boolean) ??
    (entries.some(([, v]) => v.length > 2000 || /[\r\n]/.test(v))
      ? 'Values must be single-line and under 2000 characters.' : null);
  if (bad) return invalid(bad, args);
  if (MOCK) {
    return { ok: true, data: { status: 'Updated (demo)', fields: entries.map(([f]) => f) }, log: mockLog(args) };
  }
  const valueText = entries
    .map(([f, v]) => `${f}='${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`)
    .join(' ');
  return exec(commands.updateRecord(target, objectName.trim(), id.trim(), valueText),
    recordResult);
}

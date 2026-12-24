import { spawn, type ChildProcess } from 'node:child_process';
import { shell } from 'electron';
import { existsSync, statSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ASYNC_JOBS_SOQL, SANDBOXES_SOQL, SCHEDULED_JOBS_SOQL, USERS_SOQL,
  commands, parseDebugLogs, parseDescribe, parseLimits, parseLogBody, parseObjectList,
  parseOrgList, parsePackages, parseSfJson, parseTestResult, parseViolations,
  previewCommand, recordsToCsv, redact, redactText,
  validateAlias, validateApiName, validateClassNames, validateInstanceUrl,
  validateRelativePath, validateSandboxName, validateSandboxTarget,
  resolveWindowsSf, logoutUrlFor,
} from '../shared/sfCore';
import type {
  ActionResult, ApexTestResult, BackupResult, CliStatus, CodeAnalyzerResult,
  CommandLogEntry, DebugLog, DeployRequest, InstalledPackage, JobsResult,
  LoginRequest, Org, OrgLimit, QueryResult, RetrieveRequest, SandboxLicenseType,
  SchemaObject,
} from '../shared/types';
import {
  mockCodeAnalyzer, mockDescribe, mockGraphql, mockJobs, mockLimits, mockLogBody,
  mockLogs, mockObjects, mockOrgs, mockPackages, mockQuery, mockSandboxes,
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
    mockState = [
      ...mockState.filter((o) => o.alias !== req.alias.trim()).map((o) => ({
        ...o,
        isDefault: req.setDefault ? false : o.isDefault,
        isDefaultDevHub: req.setDefaultDevHub ? false : o.isDefaultDevHub,
      })),
      {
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
    await new Promise((r) => setTimeout(r, 3000));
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
  const refreshed = await listOrgs();
  return { ok: true, data: refreshed.data ?? [], log };
}

export function cancelLogin(): boolean {
  if (!loginChild) return false;
  loginChild.kill();
  loginChild = null;
  return true;
}

export async function openOrg(target: string): Promise<ActionResult> {
  if (MOCK) return { ok: true, log: mockLog(commands.open(target)) };
  return exec(commands.open(target), () => undefined);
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

export async function query(target: string, soql: string): Promise<ActionResult<QueryResult>> {
  const args = commands.query(target, soql);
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
): Promise<ActionResult<Record<string, unknown>>> {
  const args = commands.createSandbox(target, name.trim(), licenseType);
  const bad = validateSandboxName(name);
  if (bad) return invalid(bad, args);
  if (!['Developer', 'Developer_Pro', 'Partial', 'Full'].includes(licenseType))
    return invalid('Choose a sandbox license type.', args);
  if (MOCK) {
    return {
      ok: true,
      data: { status: 'Started (demo)', sandboxName: name.trim(), licenseType },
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

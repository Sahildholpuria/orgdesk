import { describe, expect, it } from 'vitest';
import {
  commands, parseOrgList, parseSfJson, redact, validateAlias, validateInstanceUrl,
} from '../src/shared/sfCore';

describe('login command', () => {
  it('builds a sandbox web-login with alias and default', () => {
    expect(commands.login({
      kind: 'sandbox', alias: 'UAT', setDefault: true, setDefaultDevHub: false,
    })).toEqual([
      'org', 'login', 'web', '--instance-url', 'https://test.salesforce.com',
      '--alias', 'UAT', '--set-default', '--json',
    ]);
  });

  it('builds a production Dev Hub login', () => {
    const args = commands.login({
      kind: 'production', alias: 'Prod', setDefault: false, setDefaultDevHub: true,
    });
    expect(args).toContain('https://login.salesforce.com');
    expect(args).toContain('--set-default-dev-hub');
    expect(args).not.toContain('--set-default');
  });

  it('uses a validated My Domain URL', () => {
    const args = commands.login({
      kind: 'custom', instanceUrl: 'acme.my.salesforce.com', alias: 'Acme',
      setDefault: false, setDefaultDevHub: false,
    });
    expect(args).toContain('https://acme.my.salesforce.com');
  });
});

describe('validation', () => {
  it('rejects unsafe aliases', () => {
    expect(validateAlias('UAT-1')).toBeNull();
    expect(validateAlias('my org')).not.toBeNull();
    expect(validateAlias('a; rm -rf /')).not.toBeNull();
    expect(validateAlias('')).not.toBeNull();
  });

  it('only accepts https Salesforce domains', () => {
    expect(validateInstanceUrl('https://acme.my.salesforce.com').url)
      .toBe('https://acme.my.salesforce.com');
    expect(validateInstanceUrl('https://evil.example.com').error).toBeTruthy();
    expect(validateInstanceUrl('http://acme.my.salesforce.com').error).toBeTruthy();
  });
});

describe('parseOrgList', () => {
  it('flattens buckets, de-duplicates and classifies', () => {
    const orgs = parseOrgList({
      status: 0,
      result: {
        sandboxes: [{
          username: 'a@acme.com.uat', alias: 'UAT', isSandbox: true,
          isDefaultUsername: true, connectedStatus: 'Connected',
        }],
        nonScratchOrgs: [
          { username: 'a@acme.com.uat', alias: 'UAT' },
          { username: 'admin@acme.com', alias: 'Prod', isDevHub: true },
        ],
        scratchOrgs: [{ username: 'test@example.com', alias: 'feat', expirationDate: '2027-01-01' }],
      },
    });
    expect(orgs).toHaveLength(3);
    expect(orgs[0].alias).toBe('UAT'); // default first
    expect(orgs.find((o) => o.alias === 'UAT')?.kind).toBe('sandbox');
    expect(orgs.find((o) => o.alias === 'Prod')?.isDevHub).toBe(true);
    expect(orgs.find((o) => o.alias === 'feat')?.kind).toBe('scratch');
  });

  it('returns [] for junk', () => {
    expect(parseOrgList(null)).toEqual([]);
    expect(parseOrgList({})).toEqual([]);
  });
});

describe('redaction', () => {
  it('strips tokens and auth URLs', () => {
    const out = redact({
      username: 'a@acme.com',
      accessToken: '00Dxx!secret',
      sfdxAuthUrl: 'force://id:secret@acme.my.salesforce.com',
      nested: { password: 'hunter2' },
    }) as Record<string, unknown>;
    expect(out.username).toBe('a@acme.com');
    expect(out.accessToken).toBe('[redacted]');
    expect(out.sfdxAuthUrl).toBe('[redacted]');
    expect((out.nested as Record<string, unknown>).password).toBe('[redacted]');
  });
});

describe('parseSfJson', () => {
  it('tolerates warnings before the JSON envelope', () => {
    expect(parseSfJson('Warning: something\n{"status":0,"result":1}').result).toBe(1);
    expect(parseSfJson('no json')).toEqual({});
  });
});

import {
  parseDebugLogs, parseLimits, parseLogBody, parseTestResult, validateClassNames, resolveWindowsSf,
} from '../src/shared/sfCore';

describe('v0.2 commands', () => {
  it('builds limits / tests / logs commands', () => {
    expect(commands.limits('UAT')).toEqual(
      ['org', 'list', 'limits', '--target-org', 'UAT', '--json']);
    expect(commands.runTests('UAT', 'A_Test, B_Test', true)).toEqual(
      ['apex', 'run', 'test', '--target-org', 'UAT', '--wait', '30',
       '--class-names', 'A_Test,B_Test', '--code-coverage', '--json']);
    expect(commands.runTests('UAT', '', false)).not.toContain('--class-names');
    expect(commands.listLogs('UAT')).toContain('list');
    expect(commands.getLog('UAT', '07L000000000001')).toContain('--log-id');
  });

  it('builds deploy (dry-run) and retrieve commands', () => {
    const deploy = commands.deploy('UAT', {
      projectDir: '/tmp/proj', sourceDir: 'force-app', testLevel: 'RunLocalTests', dryRun: true,
    });
    expect(deploy).toEqual(['project', 'deploy', 'start', '--target-org', 'UAT', '--wait', '30',
      '--source-dir', 'force-app', '--test-level', 'RunLocalTests', '--dry-run', '--json']);
    const meta = commands.deploy('Prod', {
      projectDir: '/tmp/proj', sourceDir: 'force-app', metadata: 'ApexClass:Foo',
      testLevel: 'NoTestRun', dryRun: false,
    });
    expect(meta).toContain('--metadata');
    expect(meta).not.toContain('--dry-run');
    expect(commands.retrieve('UAT', { projectDir: '/tmp/proj', sourceDir: 'force-app' }))
      .toContain('retrieve');
    expect(commands.aliasSet('UAT2', 'a@acme.com.uat'))
      .toEqual(['alias', 'set', 'UAT2=a@acme.com.uat', '--json']);
  });

  it('parses limits, test results and debug logs', () => {
    const limits = parseLimits({ result: [
      { name: 'DailyApiRequests', max: 1000, remaining: 250 },
      { name: 'DataStorageMB', max: 100, remaining: 90 },
    ] });
    expect(limits[0].name).toBe('DailyApiRequests');
    expect(limits[0].remaining).toBe(250);

    const tests = parseTestResult({ result: {
      summary: { outcome: 'Passed', passing: 2, failing: 0 },
      tests: [{ MethodName: 'a', Outcome: 'Pass' }],
    } });
    expect(tests.summary.passing).toBe(2);
    expect(tests.tests).toHaveLength(1);

    const logs = parseDebugLogs({ result: [
      { Id: '07L000000000001', Operation: 'ExecuteAnonymous', Status: 'Success', LogLength: 1024 },
      { Operation: 'no id' },
    ] });
    expect(logs).toHaveLength(1);
    expect(logs[0].operation).toBe('ExecuteAnonymous');
    expect(parseLogBody({ result: [{ log: 'hello' }] })).toBe('hello');
  });

  it('resolves Windows sf.cmd shims to the CLI entry point', () => {
    const joinPath = (...parts: string[]) => parts.join('\\');
    const files = new Set([
      'C:\\Users\\x\\AppData\\Roaming\\npm\\sf.cmd',
      'C:\\Users\\x\\AppData\\Roaming\\npm\\node_modules\\@salesforce\\cli\\bin\\run.js',
      'C:\\Program Files\\sf\\bin\\sf.cmd',
      'C:\\Program Files\\sf\\bin\\..\\client\\bin\\run.js',
      'C:\\Program Files\\sf\\bin\\..\\client\\bin\\node.exe',
    ]);
    const found = resolveWindowsSf(
      'C:\\Users\\x\\AppData\\Roaming\\npm;C:\\Program Files\\sf\\bin;C:\\Windows',
      (p) => files.has(p), joinPath);
    expect(found).toHaveLength(2);
    expect(found[0].label).toBe('sf (npm)');
    expect(found[0].bin).toBe('ELECTRON_NODE');
    expect(found[1].label).toBe('sf (installer)');
    expect(found[1].bin).toContain('node.exe');
  });

  it('validates test class names', () => {
    expect(validateClassNames('')).toBeNull();
    expect(validateClassNames('FooTest, Bar_Test')).toBeNull();
    expect(validateClassNames('Foo; rm -rf')).not.toBeNull();
  });
});

describe('fresh login (different user)', () => {
  it('builds the browser logout URL per org type', async () => {
    const { logoutUrlFor } = await import('../src/shared/sfCore');
    const base = { alias: 'UAT', setDefault: true, setDefaultDevHub: false };
    expect(logoutUrlFor({ ...base, kind: 'sandbox' }))
      .toBe('https://test.salesforce.com/secur/logout.jsp');
    expect(logoutUrlFor({ ...base, kind: 'production' }))
      .toBe('https://login.salesforce.com/secur/logout.jsp');
    expect(logoutUrlFor({ ...base, kind: 'custom', instanceUrl: 'https://acme.my.salesforce.com' }))
      .toBe('https://acme.my.salesforce.com/secur/logout.jsp');
  });
});

describe('org kind classification', () => {
  it('login.salesforce.com org is production, not sandbox', () => {
    const orgs = parseOrgList({ result: {
      sandboxes: [{ username: 'admin@acme.com', alias: 'Prod',
        loginUrl: 'https://login.salesforce.com' }],
      nonScratchOrgs: [{ username: 'admin@acme.com', alias: 'Prod',
        loginUrl: 'https://login.salesforce.com' }],
    }});
    expect(orgs).toHaveLength(1);
    expect(orgs[0].kind).toBe('production');
    expect(orgs[0].isSandbox).toBe(false);
  });
  it('sandbox My Domain and test login classify as sandbox', () => {
    const orgs = parseOrgList({ result: { other: [
      { username: 'a@acme.com.uat', alias: 'UAT',
        instanceUrl: 'https://acme--uat.sandbox.my.salesforce.com',
        loginUrl: 'https://login.salesforce.com' },
    ]}});
    expect(orgs[0].kind).toBe('sandbox');
    expect(orgs[0].loginUrl).toBe('https://test.salesforce.com');
  });
});

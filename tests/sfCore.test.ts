import { describe, expect, it } from 'vitest';
import {
  ASYNC_JOBS_SOQL, SANDBOXES_SOQL, USERS_SOQL, buildBackupManifest,
  buildHealthFindings, buildMermaid, commands, compareVersions, copyableFields,
  editableFields, loginAsPath, loginAsUrl, logoutUrlFor, needsRelogin,
  reloginCommand, reloginRequest, parseDescribe, parseFrontdoorUrl, parseFromObject, parseObjectList, parseOrgList,
  parsePackages, parseSfJson, parseViolations, recordsToCsv, redact, simpleDiff,
  soqlEscape, validateAlias, validateApiName, validateInstanceUrl,
  validatePackageId, validateRecordId, validateRelativePath, validateSandboxName,
  validateSandboxTarget, validateUsername, validateWhere,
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

describe('v0.4.0 feature commands', () => {
  it('builds schema, packages and tooling commands', () => {
    expect(commands.listObjects('UAT')).toEqual(
      ['sobject', 'list', '--target-org', 'UAT', '--json']);
    expect(commands.describeObject('UAT', 'Account')).toEqual(
      ['sobject', 'describe', '--sobject', 'Account', '--target-org', 'UAT', '--json']);
    expect(commands.installedPackages('Prod')).toEqual(
      ['package', 'installed', 'list', '--target-org', 'Prod', '--json']);
    expect(commands.toolingQuery('Prod', SANDBOXES_SOQL)).toContain('--use-tooling-api');
  });

  it('builds bulk upsert, graphql and code analyzer commands', () => {
    expect(commands.upsertBulk('UAT', 'Account', '/tmp/import.csv', 'External_Id__c')).toEqual([
      'data', 'upsert', 'bulk', '--sobject', 'Account', '--file', '/tmp/import.csv',
      '--external-id', 'External_Id__c', '--target-org', 'UAT', '--wait', '10', '--json',
    ]);
    // Dedicated GraphQL command with body file; no --json (unreliable there).
    expect(commands.graphql('UAT', '/tmp/query.graphql')).toEqual(
      ['api', 'request', 'graphql', '--target-org', 'UAT', '--body', '/tmp/query.graphql']);
    // Code Analyzer v4+ rejects --json; results go to --output-file.
    const analyzer = commands.codeAnalyzer('force-app', '/tmp/out.json');
    expect(analyzer).toEqual(
      ['code-analyzer', 'run', '--target', 'force-app', '--output-file', '/tmp/out.json']);
    expect(analyzer).not.toContain('--json');
    expect(commands.installCodeAnalyzer()).toEqual(
      ['plugins', 'install', '@salesforce/plugin-code-analyzer']);
  });

  it('builds sandbox create/delete with real CLI flags', () => {
    expect(commands.createSandbox('Prod', 'QADev', 'Developer_Pro')).toEqual([
      'org', 'create', 'sandbox', '--name', 'QADev', '--license-type', 'Developer_Pro',
      '--target-org', 'Prod', '--async', '--no-prompt', '--json',
    ]);
    // Delete has no --name flag; --target-org is the sandbox itself.
    expect(commands.deleteSandbox('QA-Dev')).toEqual(
      ['org', 'delete', 'sandbox', '--target-org', 'QA-Dev', '--no-prompt', '--json']);
  });

  it('fixed queries target the right objects', () => {
    expect(USERS_SOQL).toContain('FROM User');
    expect(ASYNC_JOBS_SOQL).toContain('FROM AsyncApexJob');
    expect(SANDBOXES_SOQL).toContain('FROM SandboxInfo');
  });
});

describe('v0.4.0 validators', () => {
  it('validates API names', () => {
    expect(validateApiName('Account')).toBeNull();
    expect(validateApiName('Order__c')).toBeNull();
    expect(validateApiName('ns__Thing__c')).toBeNull();
    expect(validateApiName('Account; DROP')).not.toBeNull();
    expect(validateApiName('')).not.toBeNull();
    expect(validateApiName('9Lives')).not.toBeNull();
  });

  it('validates sandbox names and targets', () => {
    expect(validateSandboxName('QADev')).toBeNull();
    expect(validateSandboxName('ThisNameIsTooLong')).not.toBeNull();
    expect(validateSandboxName('has-dash')).not.toBeNull();
    expect(validateSandboxTarget('QA-Dev')).toBeNull();
    expect(validateSandboxTarget('admin@acme.com.qadev')).toBeNull();
    expect(validateSandboxTarget('a; rm -rf')).not.toBeNull();
  });

  it('validates relative project paths', () => {
    expect(validateRelativePath('force-app')).toBeNull();
    expect(validateRelativePath('force-app/main/default/classes')).toBeNull();
    expect(validateRelativePath('../outside')).not.toBeNull();
    expect(validateRelativePath('/etc/passwd')).not.toBeNull();
    expect(validateRelativePath('C:\\project')).not.toBeNull();
    expect(validateRelativePath('a;rm')).not.toBeNull();
  });
});

describe('v0.4.0 parsers', () => {
  it('parses object list and describe', () => {
    expect(parseObjectList({ result: ['Contact', 'Account', 42] }))
      .toEqual(['Account', 'Contact']);
    const schema = parseDescribe({ result: {
      name: 'Account', label: 'Account',
      fields: [
        { name: 'Name', label: 'Account Name', type: 'string', nillable: false },
        { name: 'ParentId', label: 'Parent', type: 'reference', nillable: true,
          referenceTo: ['Account'] },
      ],
    } }, 'Account');
    expect(schema.fields[0].required).toBe(true);
    expect(schema.fields[1].referenceTo).toBe('Account');
  });

  it('parses installed packages and violations', () => {
    expect(parsePackages({ result: [{
      SubscriberPackageName: 'CPQ', SubscriberPackageNamespace: 'SBQQ',
      SubscriberPackageVersionName: 'Winter 2026', Id: '033x',
    }] })).toEqual([{ name: 'CPQ', namespace: 'SBQQ', version: 'Winter 2026', id: '033x' }]);
    const violations = parseViolations({ violations: [{
      rule: 'ApexCRUDViolation', engine: 'pmd', severity: 2, message: 'm',
      locations: [{ file: 'A.cls', startLine: 7 }],
    }] });
    expect(violations[0]).toMatchObject({ rule: 'ApexCRUDViolation', file: 'A.cls', line: 7 });
    expect(parseViolations(null)).toEqual([]);
  });

  it('builds CSV with quoting', () => {
    expect(recordsToCsv([{ Id: '1', Name: 'Acme, Inc' }, { Id: '2', Name: 'Say "hi"' }]))
      .toBe('Id,Name\n1,"Acme, Inc"\n2,"Say ""hi"""');
    expect(recordsToCsv([])).toBe('');
  });
});


describe('v0.5.0 Phase A commands', () => {
  it('builds scratch org commands with lowercase edition', () => {
    expect(commands.createScratch('Prod', 'feat', 'developer', 7)).toEqual([
      'org', 'create', 'scratch', '--target-dev-hub', 'Prod', '--edition',
      'developer', '--duration-days', '7', '--alias', 'feat', '--wait', '10', '--json',
    ]);
    expect(commands.deleteScratch('feat')).toContain('--no-prompt');
    expect(commands.cleanScratch()).toEqual(
      ['org', 'list', '--clean', '--no-prompt', '--json']);
  });

  it('adds tooling flag only when asked', () => {
    expect(commands.query('UAT', 'SELECT Id FROM ApexClass', true))
      .toContain('--use-tooling-api');
    expect(commands.query('UAT', 'SELECT Id FROM Account'))
      .not.toContain('--use-tooling-api');
  });

  it('builds delete/package/sandbox commands', () => {
    expect(commands.deleteBulk('UAT', 'Account', 'ids.csv')).toEqual([
      'data', 'delete', 'bulk', '--sobject', 'Account', '--file', 'ids.csv',
      '--line-ending', 'LF', '--wait', '10', '--target-org', 'UAT', '--json',
    ]);
    expect(commands.installPackage('UAT', '04t000000000001'))
      .toContain('--package');
    expect(commands.packageList('Prod')).toEqual(
      ['package', 'list', '--target-dev-hub', 'Prod', '--json']);
    expect(commands.refreshSandbox('Prod', 'UAT')).toContain('--async');
    expect(commands.createSandbox('Prod', 'QA2', 'Developer', 'UAT'))
      .toContain('--source-sandbox-name');
    expect(commands.generatePassword('scratch', 'test@example.com'))
      .toEqual(expect.arrayContaining(['--length', '20', '--complexity', '5']));
    expect(commands.cancelDeploy('UAT', '0Af000000000001'))
      .toContain('--job-id');
  });

  it('validates ids, usernames and FROM parsing', () => {
    expect(validateRecordId('001000000000001')).toBeNull();
    expect(validateRecordId('001000000000001AAA')).toBeNull();
    expect(validateRecordId('nope')).not.toBeNull();
    expect(validatePackageId('04t000000000001')).toBeNull();
    expect(validatePackageId('0Ho000000000001')).not.toBeNull();
    expect(validateUsername('a@acme.com.uat')).toBeNull();
    expect(validateUsername('a b@c.com')).not.toBeNull();
    expect(parseFromObject('SELECT Id FROM Account WHERE Name != null'))
      .toBe('Account');
    expect(parseFromObject('SELECT Id')).toBeNull();
    expect(soqlEscape("O'Brien")).toBe("O\\'Brien");
  });

  it('compares versions for the update check', () => {
    expect(compareVersions('0.5.0', '0.4.0')).toBe(1);
    expect(compareVersions('v0.4.0', '0.4.0')).toBe(0);
    expect(compareVersions('0.4.0', '0.5.0')).toBe(-1);
    expect(compareVersions('1.0.0', '0.9.9')).toBe(1);
  });

  it('redacts generated passwords from log text', () => {
    const out = JSON.stringify({ result: [{ username: 'a@b.c', password: 'S3cret!x' }] });
    expect(redact(JSON.parse(out))).toEqual(
      { result: [{ username: 'a@b.c', password: '[redacted]' }] });
  });
});

describe('v0.5.0 Phase B pure logic', () => {
  const fields = [
    { name: 'Id', required: true, createable: false, updateable: false },
    { name: 'Name', type: 'string', required: true, createable: true, updateable: true },
    { name: 'Total__c', type: 'currency', required: false, calculated: true, createable: false },
    { name: 'CreatedDate', type: 'datetime', required: false, createable: false },
    { name: 'AccountId', type: 'reference', required: false, createable: true, updateable: true, referenceTo: 'Account' },
  ];

  it('filters copyable and editable fields', () => {
    expect(copyableFields(fields)).toEqual(['Name', 'AccountId']);
    expect(editableFields(fields)).toEqual(['Name', 'AccountId']);
  });

  it('builds mermaid with relationships', () => {
    const text = buildMermaid([
      { name: 'Account', fields: [fields[1]] },
      { name: 'Contact', fields: [fields[4]] },
    ]);
    expect(text).toContain('erDiagram');
    expect(text).toContain('Account ||--o{ Contact : "AccountId"');
  });

  it('builds health findings worst-first', () => {
    const findings = buildHealthFindings({
      inactiveUsers: 3, powerfulUsers: 9,
      limitsOver80: [{ name: 'DailyApiRequests', usedPct: 97 }],
      failedJobs7d: 2, coveragePct: 60, fullLicenses: ['Salesforce'],
    });
    expect(findings[0].severity).toBe('high');
    expect(findings.map((f) => f.title).join(' ')).toContain('coverage');
    expect(buildHealthFindings({
      inactiveUsers: 0, powerfulUsers: 0, limitsOver80: [],
      failedJobs7d: 0, coveragePct: 90, fullLicenses: [],
    })[0].severity).toBe('info');
  });

  it('builds backup manifest and simple diff', () => {
    const manifest = buildBackupManifest('UAT',
      [{ name: 'Account', count: 3, file: 'Account.csv' }], [],
      new Date('2026-12-24T10:00:00Z'));
    expect(manifest).toMatchObject({ org: 'UAT', createdAt: '2026-12-24T10:00:00.000Z' });
    expect(simpleDiff('a\nb\nc', 'a\nB\nc')).toContain('- b');
    expect(simpleDiff('a\nb\nc', 'a\nB\nc')).toContain('+ B');
    expect(validateWhere("Industry = 'Tech'")).toBeNull();
    expect(validateWhere('x = 1; DELETE')).not.toBeNull();
  });

  it('builds bulk import command', () => {
    expect(commands.importBulk('UAT', 'Account', 'in.csv')).toEqual([
      'data', 'import', 'bulk', '--sobject', 'Account', '--file', 'in.csv',
      '--line-ending', 'LF', '--wait', '10', '--target-org', 'UAT', '--json',
    ]);
  });
});


describe('login as user', () => {
  it('builds servlet.su path with oid, suorgadminid, retURL and targetURL', () => {
    const built = loginAsPath('00D5g000004ABCD', '005000000000002');
    expect(built.path).toBe(
      '/servlet/servlet.su?oid=00D5g000004ABCD&suorgadminid=005000000000002' +
      '&retURL=%2Flightning%2Fpage%2Fhome&targetURL=%2Flightning%2Fpage%2Fhome');
    expect(commands.openUrlOnly('UAT', built.path!)).toEqual([
      'org', 'open', '--target-org', 'UAT', '--path', built.path,
      '--url-only', '--json',
    ]);
  });

  it('rejects bad org/user IDs and non-Salesforce instance URLs', () => {
    expect(loginAsPath('nope', '005000000000002').error).toBeTruthy();
    expect(loginAsPath('00D5g000004ABCD', 'x; rm -rf').error).toBeTruthy();
    expect(loginAsPath('00D5g000004ABCD', '').error).toBeTruthy();
    expect(loginAsUrl('https://evil.example.com',
      '00D5g000004ABCD', '005000000000002').error).toBeTruthy();
    expect(loginAsUrl('https://acme--uat.sandbox.my.salesforce.com',
      '00D5g000004ABCD', '005000000000002').url)
      .toContain('https://acme--uat.sandbox.my.salesforce.com/servlet/servlet.su?');
  });

  it('parses only https Salesforce frontdoor URLs', () => {
    expect(parseFrontdoorUrl({ result: {
      url: 'https://acme.my.salesforce.com/secur/frontdoor.jsp?sid=abc&retURL=%2Fx',
    } })).toContain('frontdoor.jsp');
    expect(parseFrontdoorUrl({ result: { url: 'https://evil.example.com/?sid=abc' } }))
      .toBeNull();
    expect(parseFrontdoorUrl({ result: {} })).toBeNull();
    expect(parseFrontdoorUrl(null)).toBeNull();
  });

  it('redacts frontdoor sid/otp so they never reach the command log', () => {
    const out = redact({
      result: { url: 'https://acme.my.salesforce.com/secur/frontdoor.jsp?sid=SECRET123&otp=OTP456&retURL=%2Flightning' },
    }) as { result: { url: string } };
    expect(out.result.url).not.toContain('SECRET123');
    expect(out.result.url).not.toContain('OTP456');
    expect(out.result.url).toContain('sid=[redacted]');
  });
});

describe('expired-session re-login', () => {
  const org = (over: Record<string, unknown>) => ({
    target: 'UAT', alias: 'UAT', username: 'admin@acme.example.uat',
    kind: 'sandbox', connectedStatus: 'Session expired',
    isDefault: true, isDefaultDevHub: false, isDevHub: false, isSandbox: true,
    ...over,
  }) as never;

  it('detects disconnected statuses only', () => {
    expect(needsRelogin(org({}))).toBe(true);
    expect(needsRelogin(org({ connectedStatus: 'Expired' }))).toBe(true);
    expect(needsRelogin(org({ connectedStatus: 'Not connected' }))).toBe(true);
    expect(needsRelogin(org({ connectedStatus: 'Connected' }))).toBe(false);
    expect(needsRelogin(org({ connectedStatus: 'Active' }))).toBe(false);
    expect(needsRelogin(org({ connectedStatus: undefined }))).toBe(false);
  });

  it('sandbox re-login uses test.salesforce.com, same alias, default kept', () => {
    expect(reloginCommand(org({
      loginUrl: 'https://login.salesforce.com',
    }))).toEqual([
      'org', 'login', 'web', '--instance-url', 'https://test.salesforce.com',
      '--alias', 'UAT', '--set-default', '--json',
    ]);
    expect(reloginRequest(org({})).freshLogin).toBe(true);
    expect(logoutUrlFor(reloginRequest(org({}))))
      .toBe('https://test.salesforce.com/secur/logout.jsp');
  });

  it('production re-login never uses the sandbox host', () => {
    const args = reloginCommand(org({
      target: 'Prod', alias: 'Prod', kind: 'production', isSandbox: false,
      isDefault: false, isDefaultDevHub: true, isDevHub: true,
      loginUrl: 'https://test.salesforce.com',
    }));
    expect(args).toContain('https://login.salesforce.com');
    expect(args).not.toContain('https://test.salesforce.com');
    expect(args).toContain('--set-default-dev-hub');
    expect(args).not.toContain('--set-default');
  });

  it('stored My Domain login URL wins so the right org opens', () => {
    expect(reloginCommand(org({
      loginUrl: 'https://acme--uat.sandbox.my.salesforce.com',
    }))).toContain('https://acme--uat.sandbox.my.salesforce.com');
    expect(reloginCommand(org({
      target: 'Prod', alias: 'Prod', kind: 'production', isSandbox: false,
      loginUrl: 'https://acme.my.salesforce.com',
    }))).toContain('https://acme.my.salesforce.com');
  });

  it('untrusted or kind-mismatched stored URLs fall back to standard host', () => {
    expect(reloginCommand(org({ loginUrl: 'https://evil.example.com' })))
      .toContain('https://test.salesforce.com');
    expect(reloginCommand(org({
      target: 'Prod', alias: 'Prod', kind: 'production', isSandbox: false,
      loginUrl: 'https://acme--uat.sandbox.my.salesforce.com',
    }))).toContain('https://login.salesforce.com');
  });

  it('open / open-setup go through sf org open frontdoor, no raw URL', () => {
    expect(commands.open('UAT')).toEqual(
      ['org', 'open', '--target-org', 'UAT', '--json']);
    expect(commands.open('UAT', 'setup')).toEqual([
      'org', 'open', '--target-org', 'UAT',
      '--path', 'lightning/setup/SetupOneHome/home', '--json',
    ]);
  });
});

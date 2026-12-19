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

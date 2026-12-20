import type { Org, QueryResult } from '../shared/types';

/** Sample orgs for trying the UI without a Salesforce CLI (ORGDESK_MOCK=1). */
export const mockOrgs: Org[] = [
  {
    target: 'Prod', alias: 'Prod', username: 'admin@acme.example',
    orgId: '00D5g000004ABCD', instanceUrl: 'https://acme.my.salesforce.com',
    loginUrl: 'https://login.salesforce.com', kind: 'production',
    connectedStatus: 'Connected', isDefault: false, isDefaultDevHub: true,
    isDevHub: true, isSandbox: false, edition: 'Enterprise Edition',
  },
  {
    target: 'UAT', alias: 'UAT', username: 'admin@acme.example.uat',
    orgId: '00D8c000001WXYZ', instanceUrl: 'https://acme--uat.sandbox.my.salesforce.com',
    loginUrl: 'https://test.salesforce.com', kind: 'sandbox',
    connectedStatus: 'Connected', isDefault: true, isDefaultDevHub: false,
    isDevHub: false, isSandbox: true, edition: 'Enterprise Edition',
  },
  {
    target: 'QA-Dev', alias: 'QA-Dev', username: 'qa@acme.example.qadev',
    orgId: '00D8c000002PQRS', instanceUrl: 'https://acme--qadev.sandbox.my.salesforce.com',
    loginUrl: 'https://test.salesforce.com', kind: 'sandbox',
    connectedStatus: 'Connected', isDefault: false, isDefaultDevHub: false,
    isDevHub: false, isSandbox: true, edition: 'Developer Edition',
  },
  {
    target: 'feature-login', alias: 'feature-login', username: 'test-abc@example.com',
    orgId: '00DS8000000LMNO', instanceUrl: 'https://acme-dev-ed.scratch.my.salesforce.com',
    kind: 'scratch', connectedStatus: 'Active', isDefault: false,
    isDefaultDevHub: false, isDevHub: false, isSandbox: false,
    expirationDate: '2027-01-15', edition: 'Developer Edition',
  },
];

export function mockQuery(soql: string): QueryResult {
  void soql;
  return {
    totalSize: 3,
    records: [
      { Id: '001000000000001', Name: 'Acme Corporation', Industry: 'Manufacturing' },
      { Id: '001000000000002', Name: 'Globex', Industry: 'Technology' },
      { Id: '001000000000003', Name: 'Initech', Industry: 'Finance' },
    ],
  };
}

import type { ApexTestResult, DebugLog, OrgLimit } from '../shared/types';

export const mockLimits: OrgLimit[] = [
  { name: 'DailyApiRequests', max: 100000, remaining: 87412 },
  { name: 'DailyBulkApiRequests', max: 10000, remaining: 9980 },
  { name: 'DataStorageMB', max: 1024, remaining: 640 },
  { name: 'FileStorageMB', max: 512, remaining: 402 },
  { name: 'DailyAsyncApexExecutions', max: 250000, remaining: 249120 },
  { name: 'HourlyODataCallout', max: 20000, remaining: 20000 },
];

export function mockTestResult(classNames: string): ApexTestResult {
  const names = classNames.split(',').map((n) => n.trim()).filter(Boolean);
  const classes = names.length ? names : ['AccountServiceTest', 'OrderTriggerTest'];
  return {
    summary: {
      outcome: 'Passed', testsRan: classes.length * 4, passing: classes.length * 4,
      failing: 0, skipped: 0, passRate: '100%', orgWideCoverage: '86%',
      testStartTime: new Date().toISOString(),
    },
    tests: classes.flatMap((cls) =>
      ['testCreate', 'testUpdate', 'testDelete', 'testBulk'].map((m) => ({
        ApexClass: { Name: cls }, MethodName: m, Outcome: 'Pass', RunTime: 120,
      }))),
  };
}

export const mockLogs: DebugLog[] = [
  { id: '07L000000000001', operation: '/apexrest/OrderService', status: 'Success', startTime: '2026-12-20T10:15:00.000Z', logLength: 48210, logUser: 'admin@acme.example.uat' },
  { id: '07L000000000002', operation: 'ExecuteAnonymous', status: 'Success', startTime: '2026-12-20T09:58:00.000Z', logLength: 6120, logUser: 'admin@acme.example.uat' },
  { id: '07L000000000003', operation: 'Workflow:Account', status: 'Success', startTime: '2026-12-20T09:41:00.000Z', logLength: 22140, logUser: 'admin@acme.example.uat' },
];

export const mockLogBody = `64.0 APEX_CODE,DEBUG;APEX_PROFILING,INFO;CALLOUT,INFO;DB,INFO;SYSTEM,DEBUG;VALIDATION,INFO;VISUALFORCE,INFO;WORKFLOW,INFO
10:15:00.1 (1000000)|EXECUTION_STARTED
10:15:00.1 (2000000)|CODE_UNIT_STARTED|[EXTERNAL]|OrderService.create
10:15:00.2 (3000000)|USER_DEBUG|[12]|DEBUG|Order created for account Acme
10:15:00.3 (4000000)|CODE_UNIT_FINISHED|OrderService.create
10:15:00.3 (5000000)|EXECUTION_FINISHED
(Demo mode sample log)`;

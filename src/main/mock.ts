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
    connectedStatus: 'Session expired', isDefault: false, isDefaultDevHub: false,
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

import type {
  CodeAnalyzerResult, InstalledPackage, JobsResult, QueryResult as QR, SchemaObject,
} from '../shared/types';

export const mockObjects = [
  'Account', 'Case', 'Contact', 'Lead', 'Opportunity', 'Order__c', 'Task', 'User',
];

export function mockDescribe(objectName: string): SchemaObject {
  const base = [
    { name: 'Id', label: 'Record ID', type: 'id', required: true },
    { name: 'Name', label: `${objectName} Name`, type: 'string', required: true },
    { name: 'OwnerId', label: 'Owner ID', type: 'reference', required: true, referenceTo: 'User' },
    { name: 'CreatedDate', label: 'Created Date', type: 'datetime', required: false },
    { name: 'LastModifiedDate', label: 'Last Modified Date', type: 'datetime', required: false },
  ];
  const extra: Record<string, SchemaObject['fields']> = {
    Account: [
      { name: 'Industry', label: 'Industry', type: 'picklist', required: false },
      { name: 'AnnualRevenue', label: 'Annual Revenue', type: 'currency', required: false },
      { name: 'ParentId', label: 'Parent Account', type: 'reference', required: false, referenceTo: 'Account' },
    ],
    Contact: [
      { name: 'Email', label: 'Email', type: 'email', required: false },
      { name: 'AccountId', label: 'Account', type: 'reference', required: false, referenceTo: 'Account' },
    ],
    Opportunity: [
      { name: 'StageName', label: 'Stage', type: 'picklist', required: true },
      { name: 'Amount', label: 'Amount', type: 'currency', required: false },
      { name: 'CloseDate', label: 'Close Date', type: 'date', required: true },
      { name: 'AccountId', label: 'Account', type: 'reference', required: false, referenceTo: 'Account' },
    ],
  };
  return {
    name: objectName, label: objectName,
    fields: [...base, ...(extra[objectName] ?? [
      { name: 'Description', label: 'Description', type: 'textarea', required: false },
    ])],
  };
}

export const mockUsers: QR = {
  totalSize: 4,
  records: [
    { Id: '005000000000001', Name: 'Sahil Dholpuria', Username: 'admin@acme.example.uat', Email: 'sahil@acme.example', Profile: { Name: 'System Administrator' }, IsActive: true, LastLoginDate: '2026-12-24T09:12:00.000Z', UserRole: { Name: 'CEO' } },
    { Id: '005000000000002', Name: 'Priya Sharma', Username: 'priya@acme.example.uat', Email: 'priya@acme.example', Profile: { Name: 'Sales User' }, IsActive: true, LastLoginDate: '2026-12-23T14:40:00.000Z', UserRole: { Name: 'Sales Manager' } },
    { Id: '005000000000003', Name: 'Rahul Verma', Username: 'rahul@acme.example.uat', Email: 'rahul@acme.example', Profile: { Name: 'Support User' }, IsActive: true, LastLoginDate: '2026-12-20T08:05:00.000Z', UserRole: null },
    { Id: '005000000000004', Name: 'Old Contractor', Username: 'contractor@acme.example.uat', Email: 'contractor@acme.example', Profile: { Name: 'Read Only' }, IsActive: false, LastLoginDate: '2026-06-01T10:00:00.000Z', UserRole: null },
  ],
};

export const mockJobs: JobsResult = {
  asyncJobs: [
    { Id: '707000000000001', JobType: 'BatchApex', Status: 'Completed', ExtendedStatus: null, CreatedDate: '2026-12-24T06:00:00.000Z', CompletedDate: '2026-12-24T06:04:31.000Z', NumberOfErrors: 0 },
    { Id: '707000000000002', JobType: 'Future', Status: 'Completed', ExtendedStatus: null, CreatedDate: '2026-12-24T05:30:00.000Z', CompletedDate: '2026-12-24T05:30:12.000Z', NumberOfErrors: 0 },
    { Id: '707000000000003', JobType: 'Queueable', Status: 'Failed', ExtendedStatus: 'First error: UNABLE_TO_LOCK_ROW', CreatedDate: '2026-12-23T22:15:00.000Z', CompletedDate: '2026-12-23T22:15:40.000Z', NumberOfErrors: 1 },
  ],
  scheduledJobs: [
    { Id: '08e000000000001', CronJobDetail: { Name: 'Nightly Account Sync' }, State: 'WAITING', NextFireTime: '2026-12-25T01:00:00.000Z', PreviousFireTime: '2026-12-24T01:00:00.000Z' },
    { Id: '08e000000000002', CronJobDetail: { Name: 'Weekly Report Email' }, State: 'WAITING', NextFireTime: '2026-12-29T07:00:00.000Z', PreviousFireTime: '2026-12-22T07:00:00.000Z' },
  ],
};

export const mockPackages: InstalledPackage[] = [
  { name: 'Salesforce CPQ', namespace: 'SBQQ', version: 'Winter 2026', id: '033000000000001' },
  { name: 'DocuSign Apps Launcher', namespace: 'dsfs', version: '7.4', id: '033000000000002' },
  { name: 'OrgDesk Helper', namespace: 'orgdesk', version: '1.2', id: '033000000000003' },
];

export const mockSandboxes: QR = {
  totalSize: 2,
  records: [
    { Id: '0GR000000000001', SandboxName: 'UAT', LicenseType: 'Partial', Status: 'Completed', CreatedDate: '2026-11-02T10:00:00.000Z' },
    { Id: '0GR000000000002', SandboxName: 'QADev', LicenseType: 'Developer', Status: 'Completed', CreatedDate: '2026-12-01T10:00:00.000Z' },
  ],
};

export const mockGraphql = {
  data: {
    uiapi: {
      query: {
        Account: {
          edges: [
            { node: { Id: '001000000000001', Name: { value: 'Acme Corporation' } } },
            { node: { Id: '001000000000002', Name: { value: 'Globex' } } },
          ],
        },
      },
    },
  },
};

export const mockCodeAnalyzer: CodeAnalyzerResult = {
  summary: 'Demo scan: 3 violation(s) found.',
  violations: [
    { rule: 'ApexCRUDViolation', engine: 'pmd', severity: 2, message: 'Validate CRUD permission before SOQL/DML operation', file: 'force-app/main/default/classes/AccountService.cls', line: 42 },
    { rule: 'AvoidGlobalModifier', engine: 'pmd', severity: 3, message: 'Avoid using global modifier', file: 'force-app/main/default/classes/LegacyApi.cls', line: 8 },
    { rule: '@salesforce-ux/slds/no-hardcoded-values-slds2', engine: 'eslint', severity: 3, message: 'Hardcoded color value; use an SLDS styling hook', file: 'force-app/main/default/lwc/accountCard/accountCard.css', line: 5 },
  ],
};

export const mockLicenses = [
  { Id: '100000000000001', Name: 'Salesforce', TotalLicenses: 25, UsedLicenses: 18, Status: 'Active' },
  { Id: '100000000000002', Name: 'Salesforce Platform', TotalLicenses: 10, UsedLicenses: 4, Status: 'Active' },
  { Id: '100000000000003', Name: 'Chatter Free', TotalLicenses: 5000, UsedLicenses: 12, Status: 'Active' },
];
export const mockDeployments: QR = {
  totalSize: 3,
  records: [
    { Id: '0Af000000000001', Status: 'Succeeded', CreatedDate: '2026-12-24T08:30:00.000Z', CreatedById: '005000000000001', NumberComponentsTotal: 42, NumberComponentsDeployed: 42, NumberTestErrors: 0 },
    { Id: '0Af000000000002', Status: 'InProgress', CreatedDate: '2026-12-24T10:05:00.000Z', CreatedById: '005000000000002', NumberComponentsTotal: 18, NumberComponentsDeployed: 11, NumberTestErrors: 0 },
    { Id: '0Af000000000003', Status: 'Failed', CreatedDate: '2026-12-23T16:12:00.000Z', CreatedById: '005000000000001', NumberComponentsTotal: 9, NumberComponentsDeployed: 7, NumberTestErrors: 2 },
  ],
};
export const mockPermSets: QR = {
  totalSize: 2,
  records: [
    { Id: '0Pa000000000001', PermissionSet: { Name: 'Sales_Console_User', Label: 'Sales Console User' } },
    { Id: '0Pa000000000002', PermissionSet: { Name: 'API_Enabled', Label: 'API Enabled' } },
  ],
};
export const mockDevHubPackages: QR = {
  totalSize: 2,
  records: [
    { Id: '0Ho000000000001', Name: 'OrgDesk Helper', NamespacePrefix: 'orgdesk', Description: 'Helper package' },
    { Id: '0Ho000000000002', Name: 'Acme Utils', NamespacePrefix: null, Description: 'Shared utilities' },
  ],
};
export const mockPackageVersions: QR = {
  totalSize: 2,
  records: [
    { SubscriberPackageVersionId: '04t000000000001', Package2Name: 'OrgDesk Helper', Version: '1.2.0.1', IsReleased: true },
    { SubscriberPackageVersionId: '04t000000000002', Package2Name: 'Acme Utils', Version: '0.9.0.3', IsReleased: false },
  ],
};

export const mockHealth = [
  { severity: 'medium' as const, title: 'Users with Modify/View All Data', detail: 'Permission sets grant Modify All Data or View All Data. Review who really needs it.', count: 3 },
  { severity: 'low' as const, title: 'Active users not logged in for 90+ days', detail: 'Consider freezing or deactivating them to free licenses.', count: 3 },
  { severity: 'low' as const, title: 'Failed async Apex jobs (last 7 days)', detail: 'Check the Jobs tab for the errors.', count: 2 },
];
export const mockCompare = {
  onlyLocal: ['classes/NewHelper.cls'],
  onlyOrg: ['classes/LegacyOnly.cls'],
  different: [{
    file: 'classes/AccountService.cls',
    diff: '  … 10 unchanged line(s) …\n-     return [SELECT Id FROM Account];\n+     return [SELECT Id, Name FROM Account];',
  }],
};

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

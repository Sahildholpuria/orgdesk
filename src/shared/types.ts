export type OrgKind = 'production' | 'sandbox' | 'scratch' | 'devhub' | 'other';

export interface Org {
  /** alias when set, otherwise username — what --target-org receives */
  target: string;
  alias?: string;
  username: string;
  orgId?: string;
  instanceUrl?: string;
  loginUrl?: string;
  kind: OrgKind;
  connectedStatus?: string;
  isDefault: boolean;
  isDefaultDevHub: boolean;
  isDevHub: boolean;
  isSandbox: boolean;
  expirationDate?: string;
  edition?: string;
}

export interface CliStatus {
  found: boolean;
  binary?: string;
  version?: string;
  mock: boolean;
  platform: string;
}

export interface CommandLogEntry {
  id: string;
  at: string;
  /** human-readable, redacted command preview */
  command: string;
  ok: boolean;
  durationMs: number;
  output: string;
}

export interface ActionResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
  log: CommandLogEntry;
}

export type LoginKind = 'production' | 'sandbox' | 'custom';

export interface LoginRequest {
  kind: LoginKind;
  /** required for custom (My Domain), ignored otherwise */
  instanceUrl?: string;
  alias: string;
  setDefault: boolean;
  setDefaultDevHub: boolean;
  /** log the browser out of Salesforce first so it cannot silently
      re-authorise the previously signed-in user */
  freshLogin?: boolean;
}

export interface QueryResult {
  totalSize: number;
  records: Record<string, unknown>[];
}

export interface OrgLimit {
  name: string;
  max: number;
  remaining: number;
}

export interface ApexTestResult {
  summary: Record<string, unknown>;
  tests: Record<string, unknown>[];
}

export interface DebugLog {
  id: string;
  operation?: string;
  status?: string;
  startTime?: string;
  logLength?: number;
  logUser?: string;
}

export type TestLevel = 'NoTestRun' | 'RunSpecifiedTests' | 'RunLocalTests' | 'RunAllTestsInOrg';

export interface DeployRequest {
  projectDir: string;
  sourceDir: string;
  metadata?: string;
  testLevel: TestLevel;
  dryRun: boolean;
}

export interface RetrieveRequest {
  projectDir: string;
  sourceDir: string;
  metadata?: string;
}

export interface OrgDeskApi {
  cliStatus(): Promise<CliStatus>;
  listOrgs(): Promise<ActionResult<Org[]>>;
  refreshStatuses(): Promise<ActionResult<Org[]>>;
  login(req: LoginRequest): Promise<ActionResult<Org[]>>;
  cancelLogin(): Promise<boolean>;
  openOrg(target: string): Promise<ActionResult>;
  displayOrg(target: string): Promise<ActionResult<Record<string, unknown>>>;
  setDefault(target: string, devHub: boolean): Promise<ActionResult<Org[]>>;
  logout(target: string): Promise<ActionResult<Org[]>>;
  query(target: string, soql: string): Promise<ActionResult<QueryResult>>;
  runApex(target: string, code: string): Promise<ActionResult<Record<string, unknown>>>;
  openExternal(url: string): Promise<void>;
  orgLimits(target: string): Promise<ActionResult<OrgLimit[]>>;
  runTests(target: string, classNames: string, codeCoverage: boolean): Promise<ActionResult<ApexTestResult>>;
  listLogs(target: string): Promise<ActionResult<DebugLog[]>>;
  getLog(target: string, logId: string): Promise<ActionResult<string>>;
  deploy(target: string, req: DeployRequest): Promise<ActionResult<Record<string, unknown>>>;
  retrieve(target: string, req: RetrieveRequest): Promise<ActionResult<Record<string, unknown>>>;
  renameAlias(username: string, oldAlias: string | undefined, newAlias: string): Promise<ActionResult<Org[]>>;
  chooseFolder(): Promise<string | null>;
}

declare global {
  interface Window {
    orgdesk?: OrgDeskApi;
  }
}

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

export interface SchemaField {
  name: string; label?: string; type?: string; required: boolean;
  referenceTo?: string; custom?: boolean;
  updateable?: boolean; createable?: boolean; calculated?: boolean;
}
export interface SchemaObject {
  name: string; label?: string; fields: SchemaField[];
}
export interface InstalledPackage {
  name: string; namespace?: string; version?: string; id?: string;
}
export interface JobsResult {
  asyncJobs: Record<string, unknown>[];
  scheduledJobs: Record<string, unknown>[];
}
export type SandboxLicenseType = 'Developer' | 'Developer_Pro' | 'Partial' | 'Full';
export interface CodeViolation {
  rule?: string; engine?: string; severity?: string | number;
  message?: string; file?: string; line?: string | number;
}
export interface CodeAnalyzerResult {
  violations: CodeViolation[];
  summary: string;
  pluginMissing?: boolean;
}
export type ScratchEdition = 'developer' | 'enterprise';
export interface UpdateInfo { current: string; latest: string; url: string; }
export interface OrgInsights {
  licenses: Record<string, unknown>[];
  inactiveUsers: number;
  activeUsers: number;
}
export interface GeneratedPassword { username: string; password: string; }
export interface BackupResult {
  files: string[];
  metadataRetrieved: boolean;
  errors: string[];
}

export interface HealthFinding {
  severity: 'high' | 'medium' | 'low' | 'info';
  title: string; detail: string; count?: number;
}
export interface CopyCheck {
  sourceCount: number; targetCount: number;
  existingIds: string[]; fields: string[];
}
export interface BackupManifestObject { name: string; count: number; file: string; }
export interface BackupManifest {
  createdAt: string; org: string;
  objects: BackupManifestObject[]; errors: string[];
}
export interface BackupAllResult { folder: string; manifest: BackupManifest; }
export interface BackupHistoryEntry { folder: string; manifest: BackupManifest; }
export interface RestoreCheck { backupCount: number; orgCount: number; }
export interface CompareResult {
  onlyLocal: string[]; onlyOrg: string[];
  different: { file: string; diff: string }[];
}
export interface RecordDetail {
  objectName: string;
  record: Record<string, unknown>;
  editableFields: string[];
}

export interface OrgDeskApi {
  cliStatus(): Promise<CliStatus>;
  listOrgs(): Promise<ActionResult<Org[]>>;
  refreshStatuses(): Promise<ActionResult<Org[]>>;
  login(req: LoginRequest): Promise<ActionResult<Org[]>>;
  cancelLogin(): Promise<boolean>;
  openOrg(target: string, destination?: 'setup'): Promise<ActionResult>;
  loginAsUser(target: string, userId: string): Promise<ActionResult>;
  displayOrg(target: string): Promise<ActionResult<Record<string, unknown>>>;
  setDefault(target: string, devHub: boolean): Promise<ActionResult<Org[]>>;
  logout(target: string): Promise<ActionResult<Org[]>>;
  query(target: string, soql: string, tooling?: boolean): Promise<ActionResult<QueryResult>>;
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
  listObjects(target: string): Promise<ActionResult<string[]>>;
  describeObject(target: string, objectName: string): Promise<ActionResult<SchemaObject>>;
  listUsers(target: string): Promise<ActionResult<QueryResult>>;
  listJobs(target: string): Promise<ActionResult<JobsResult>>;
  listPackages(target: string): Promise<ActionResult<InstalledPackage[]>>;
  importCsv(target: string, objectName: string, externalId: string, csvText: string):
    Promise<ActionResult<Record<string, unknown>>>;
  graphql(target: string, queryText: string): Promise<ActionResult<Record<string, unknown>>>;
  listSandboxes(target: string): Promise<ActionResult<QueryResult>>;
  createSandbox(target: string, name: string, licenseType: SandboxLicenseType,
    sourceSandboxName?: string): Promise<ActionResult<Record<string, unknown>>>;
  deleteSandbox(sandboxTarget: string): Promise<ActionResult<Record<string, unknown>>>;
  runCodeAnalyzer(projectDir: string, targetPath: string):
    Promise<ActionResult<CodeAnalyzerResult>>;
  installCodeAnalyzer(): Promise<ActionResult<Record<string, unknown>>>;
  backup(target: string, folder: string, objects: string[], includeMetadata: boolean):
    Promise<ActionResult<BackupResult>>;
  createScratch(devHub: string, alias: string, edition: ScratchEdition, durationDays: number):
    Promise<ActionResult<Org[]>>;
  deleteScratch(target: string): Promise<ActionResult<Org[]>>;
  cleanScratch(): Promise<ActionResult<Org[]>>;
  deleteRecords(target: string, objectName: string, ids: string[]):
    Promise<ActionResult<Record<string, unknown>>>;
  deleteLogs(target: string, ids: string[]): Promise<ActionResult<Record<string, unknown>>>;
  enableLogging(target: string, userId: string, minutes: number):
    Promise<ActionResult<Record<string, unknown>>>;
  abortJob(target: string, jobId: string): Promise<ActionResult<Record<string, unknown>>>;
  listDeployments(target: string): Promise<ActionResult<QueryResult>>;
  cancelDeployment(target: string, jobId: string):
    Promise<ActionResult<Record<string, unknown>>>;
  freezeUser(target: string, userId: string, frozen: boolean):
    Promise<ActionResult<Record<string, unknown>>>;
  generatePassword(target: string, username: string):
    Promise<ActionResult<GeneratedPassword>>;
  listPermSets(target: string, userId: string): Promise<ActionResult<QueryResult>>;
  assignPermSet(target: string, userId: string, name: string):
    Promise<ActionResult<Record<string, unknown>>>;
  removePermSet(target: string, assignmentId: string):
    Promise<ActionResult<Record<string, unknown>>>;
  installPackage(target: string, packageId: string):
    Promise<ActionResult<Record<string, unknown>>>;
  listDevHubPackages(target: string): Promise<ActionResult<QueryResult>>;
  listPackageVersions(target: string): Promise<ActionResult<QueryResult>>;
  refreshSandbox(target: string, name: string):
    Promise<ActionResult<Record<string, unknown>>>;
  orgInsights(target: string): Promise<ActionResult<OrgInsights>>;
  checkUpdate(): Promise<UpdateInfo | null>;
  copyCheck(source: string, target: string, objectName: string, where: string, limit: number):
    Promise<ActionResult<CopyCheck>>;
  copyRecords(source: string, target: string, objectName: string, where: string,
    limit: number, mode: 'insert' | 'upsert-id'):
    Promise<ActionResult<Record<string, unknown>>>;
  backupAll(target: string, folder: string): Promise<ActionResult<BackupAllResult>>;
  backupHistory(folder: string): Promise<ActionResult<BackupHistoryEntry[]>>;
  restoreCheck(target: string, backupFolder: string, objectName: string):
    Promise<ActionResult<RestoreCheck>>;
  restoreBackup(target: string, backupFolder: string, objectName: string):
    Promise<ActionResult<Record<string, unknown>>>;
  healthCheck(target: string): Promise<ActionResult<HealthFinding[]>>;
  compareDeploy(target: string, projectDir: string, sourceDir: string, metadata: string):
    Promise<ActionResult<CompareResult>>;
  getRecord(target: string, objectName: string, id: string):
    Promise<ActionResult<RecordDetail>>;
  /** Native menu actions (Electron only; absent in browser fallback). */
  onMenuAction?(handler: (action: string) => void): () => void;
  updateRecordFields(target: string, objectName: string, id: string,
    values: Record<string, string>): Promise<ActionResult<Record<string, unknown>>>;
}

declare global {
  interface Window {
    orgdesk?: OrgDeskApi;
  }
}

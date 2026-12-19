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
}

export interface QueryResult {
  totalSize: number;
  records: Record<string, unknown>[];
}

export interface OrgDeskApi {
  cliStatus(): Promise<CliStatus>;
  listOrgs(): Promise<ActionResult<Org[]>>;
  login(req: LoginRequest): Promise<ActionResult<Org[]>>;
  cancelLogin(): Promise<boolean>;
  openOrg(target: string): Promise<ActionResult>;
  displayOrg(target: string): Promise<ActionResult<Record<string, unknown>>>;
  setDefault(target: string, devHub: boolean): Promise<ActionResult<Org[]>>;
  logout(target: string): Promise<ActionResult<Org[]>>;
  query(target: string, soql: string): Promise<ActionResult<QueryResult>>;
  runApex(target: string, code: string): Promise<ActionResult<Record<string, unknown>>>;
  openExternal(url: string): Promise<void>;
}

declare global {
  interface Window {
    orgdesk?: OrgDeskApi;
  }
}

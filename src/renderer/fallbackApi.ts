import {
  mockCodeAnalyzer, mockCompare, mockDeployments, mockDescribe, mockDevHubPackages,
  mockGraphql, mockHealth, mockJobs, mockLicenses, mockLimits, mockLogBody,
  mockLogs, mockObjects, mockOrgs, mockPackageVersions, mockPackages, mockPermSets,
  mockQuery, mockSandboxes, mockTestResult, mockUsers,
} from '../main/mock';
import { buildBackupManifest } from '../shared/sfCore';
import type { ActionResult, LoginRequest, Org, OrgDeskApi } from '../shared/types';

/**
 * When the UI runs in a plain browser (`npm run dev`) there is no Electron
 * bridge, so serve demo data. The packaged app always uses the real bridge.
 */
let state: Org[] = structuredClone(mockOrgs);

function result<T>(data: T, command: string): ActionResult<T> {
  return {
    ok: true,
    data,
    log: {
      id: Math.random().toString(36).slice(2),
      at: new Date().toISOString(),
      command: `${command}   (demo data)`,
      ok: true,
      durationMs: 1,
      output: 'Browser demo mode: no Salesforce CLI command was run.',
    },
  };
}

export const fallbackApi: OrgDeskApi = {
  cliStatus: async () => ({ found: true, binary: 'sf (demo)', version: 'demo', mock: true, platform: 'browser' }),
  listOrgs: async () => result(structuredClone(state), 'sf org list --json'),
  refreshStatuses: async () => result(structuredClone(state), 'sf org display (each org)'),
  login: async (req: LoginRequest) => {
    const existing = state.find((o) => o.alias === req.alias.trim());
    state = [
      ...state.filter((o) => o.alias !== req.alias.trim()).map((o) => ({
        ...o,
        isDefault: req.setDefault ? false : o.isDefault,
        isDefaultDevHub: req.setDefaultDevHub ? false : o.isDefaultDevHub,
      })),
      existing
        ? { ...existing, connectedStatus: 'Connected',
            isDefault: req.setDefault || existing.isDefault,
            isDefaultDevHub: req.setDefaultDevHub || existing.isDefaultDevHub }
        : {
          target: req.alias.trim(), alias: req.alias.trim(),
          username: `you@${req.alias.trim().toLowerCase()}.example`,
          kind: req.kind === 'sandbox' ? 'sandbox' : 'production',
          connectedStatus: 'Connected', isDefault: req.setDefault,
          isDefaultDevHub: req.setDefaultDevHub, isDevHub: req.setDefaultDevHub,
          isSandbox: req.kind === 'sandbox',
        },
    ];
    return result(structuredClone(state), `sf org login web --alias ${req.alias.trim()}`);
  },
  cancelLogin: async () => true,
  openOrg: async (target, destination) => result(undefined,
    `sf org open --target-org ${target}${destination === 'setup' ? ' --path lightning/setup/SetupOneHome/home' : ''}`),
  loginAsUser: async (target, userId) => result(undefined,
    `sf org open --target-org ${target} --path /servlet/servlet.su (user ${userId}) --url-only`),
  displayOrg: async (target) =>
    result({ ...(state.find((o) => o.target === target) ?? {}) }, `sf org display --target-org ${target}`),
  setDefault: async (target, devHub) => {
    state = state.map((o) => ({
      ...o,
      isDefault: devHub ? o.isDefault : o.target === target,
      isDefaultDevHub: devHub ? o.target === target : o.isDefaultDevHub,
    }));
    return result(structuredClone(state), `sf config set --global ${devHub ? 'target-dev-hub' : 'target-org'}=${target}`);
  },
  logout: async (target) => {
    state = state.filter((o) => o.target !== target);
    return result(structuredClone(state), `sf org logout --target-org ${target}`);
  },
  query: async (target, soql) => result(mockQuery(soql), `sf data query --target-org ${target}`),
  runApex: async (target) =>
    result({ success: true, compiled: true, logs: 'Demo mode: Apex was not executed.' },
      `sf apex run --target-org ${target}`),
  openExternal: async (url) => { window.open(url, '_blank', 'noopener'); },
  orgLimits: async (target) => result(structuredClone(mockLimits), `sf org list limits --target-org ${target}`),
  runTests: async (target, classNames) => result(mockTestResult(classNames), `sf apex run test --target-org ${target}`),
  listLogs: async (target) => result(structuredClone(mockLogs), `sf apex list log --target-org ${target}`),
  getLog: async (target, logId) => result(mockLogBody, `sf apex get log --target-org ${target} --log-id ${logId}`),
  deploy: async (target, req) => result(
    { status: req.dryRun ? 'Succeeded (validation only)' : 'Succeeded', numberComponentsDeployed: 12 },
    `sf project deploy start --target-org ${target}`),
  retrieve: async (target) => result(
    { status: 'Succeeded', numberFilesRetrieved: 12 }, `sf project retrieve start --target-org ${target}`),
  renameAlias: async (username, _old, newAlias) => {
    state = state.map((o) => o.username === username ? { ...o, alias: newAlias, target: newAlias } : o);
    return result(structuredClone(state), `sf alias set ${newAlias}=${username}`);
  },
  chooseFolder: async () => '/demo/salesforce-project',
  listObjects: async (target) => result([...mockObjects], `sf sobject list --target-org ${target}`),
  describeObject: async (target, objectName) =>
    result(mockDescribe(objectName), `sf sobject describe --sobject ${objectName} --target-org ${target}`),
  listUsers: async (target) => result(structuredClone(mockUsers), `sf data query --target-org ${target} (User)`),
  listJobs: async (target) => result(structuredClone(mockJobs), `sf data query --target-org ${target} (Jobs)`),
  listPackages: async (target) =>
    result(structuredClone(mockPackages), `sf package installed list --target-org ${target}`),
  importCsv: async (target, objectName, externalId, csvText) => result(
    { status: 'Succeeded (demo)', numberRecordsProcessed: Math.max(0, csvText.trim().split(/\r?\n/).length - 1), numberRecordsFailed: 0 },
    `sf data upsert bulk --sobject ${objectName} --external-id ${externalId} --target-org ${target}`),
  graphql: async (target) => result(structuredClone(mockGraphql), `sf api request graphql --target-org ${target}`),
  listSandboxes: async (target) =>
    result(structuredClone(mockSandboxes), `sf data query --use-tooling-api --target-org ${target} (SandboxInfo)`),
  createSandbox: async (target, name, licenseType, sourceSandboxName) => result(
    { status: 'Started (demo)', sandboxName: name, licenseType, sourceSandboxName },
    `sf org create sandbox --name ${name} --license-type ${licenseType} --target-org ${target}`),
  deleteSandbox: async (sandboxTarget) => result(
    { status: 'Deleted (demo)', sandbox: sandboxTarget },
    `sf org delete sandbox --target-org ${sandboxTarget}`),
  runCodeAnalyzer: async (_projectDir, targetPath) =>
    result(structuredClone(mockCodeAnalyzer), `sf code-analyzer run --target ${targetPath}`),
  installCodeAnalyzer: async () =>
    result({ status: 'Installed (demo)' }, 'sf plugins install @salesforce/plugin-code-analyzer'),
  backup: async (target, folder, objects, includeMetadata) => result(
    { files: objects.map((o) => `${folder}/${o}.csv`), metadataRetrieved: includeMetadata, errors: [] },
    `sf data query --target-org ${target} (backup)`),
  createScratch: async (devHub, alias, edition, days) => {
    state = [...state.filter((o) => o.alias !== alias), {
      target: alias, alias, username: `test-${alias.toLowerCase()}@example.com`,
      kind: 'scratch', connectedStatus: 'Active', isDefault: false,
      isDefaultDevHub: false, isDevHub: false, isSandbox: false,
      expirationDate: new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10),
      edition: edition === 'developer' ? 'Developer Edition' : 'Enterprise Edition',
    }];
    return result(structuredClone(state),
      `sf org create scratch --target-dev-hub ${devHub} --edition ${edition} --alias ${alias}`);
  },
  deleteScratch: async (target) => {
    state = state.filter((o) => o.target !== target);
    return result(structuredClone(state), `sf org delete scratch --target-org ${target}`);
  },
  cleanScratch: async () => {
    state = state.filter((o) => o.kind !== 'scratch' || !o.expirationDate ||
      new Date(o.expirationDate) >= new Date());
    return result(structuredClone(state), 'sf org list --clean --no-prompt');
  },
  deleteRecords: async (target, objectName, ids) => result(
    { status: 'Succeeded (demo)', numberRecordsProcessed: ids.length },
    `sf data delete bulk --sobject ${objectName} --target-org ${target}`),
  deleteLogs: async (target, ids) => result({ deleted: ids.length },
    `sf data delete record --use-tooling-api --sobject ApexLog --target-org ${target}`),
  enableLogging: async (target, _userId, minutes) => result(
    { status: 'Logging on (demo)', minutes },
    `sf data create record --use-tooling-api --sobject TraceFlag --target-org ${target}`),
  abortJob: async (target, jobId) => result({ success: true },
    `sf apex run --target-org ${target} (System.abortJob('${jobId}'))`),
  listDeployments: async (target) => result(structuredClone(mockDeployments),
    `sf data query --use-tooling-api --target-org ${target} (DeployRequest)`),
  cancelDeployment: async (target, jobId) => result({ status: 'Canceling (demo)' },
    `sf project deploy cancel --job-id ${jobId} --target-org ${target}`),
  freezeUser: async (target, userId, frozen) => result({ userId, isFrozen: frozen },
    `sf data update record --sobject UserLogin --target-org ${target}`),
  generatePassword: async (target, username) => result(
    { username, password: 'Demo-Password-123!' },
    `sf org generate password --target-org ${target} --on-behalf-of ${username}`),
  listPermSets: async (target) => result(structuredClone(mockPermSets),
    `sf data query --target-org ${target} (PermissionSetAssignment)`),
  assignPermSet: async (target, _userId, name) => result(
    { status: 'Assigned (demo)', permissionSet: name },
    `sf data create record --sobject PermissionSetAssignment --target-org ${target}`),
  removePermSet: async (target) => result({ status: 'Removed (demo)' },
    `sf data delete record --sobject PermissionSetAssignment --target-org ${target}`),
  installPackage: async (target, packageId) => result(
    { status: 'SUCCESS (demo)', packageId },
    `sf package install --package ${packageId} --target-org ${target}`),
  listDevHubPackages: async (target) => result(structuredClone(mockDevHubPackages),
    `sf package list --target-dev-hub ${target}`),
  listPackageVersions: async (target) => result(structuredClone(mockPackageVersions),
    `sf package version list --target-dev-hub ${target}`),
  refreshSandbox: async (target, name) => result(
    { status: 'Refresh started (demo)', sandboxName: name },
    `sf org refresh sandbox --name ${name} --target-org ${target}`),
  orgInsights: async (target) => result(
    { licenses: structuredClone(mockLicenses), inactiveUsers: 3, activeUsers: 22 },
    `sf data query --target-org ${target} (UserLicense)`),
  checkUpdate: async () => null,
  copyCheck: async (source, _target, objectName) => result(
    { sourceCount: 3, targetCount: 2, existingIds: ['001000000000001'],
      fields: ['Name', 'Industry', 'AnnualRevenue'] },
    `sf data query --target-org ${source} (${objectName})`),
  copyRecords: async (_source, target, objectName) => result(
    { status: 'Succeeded (demo)', numberRecordsProcessed: 3, numberRecordsFailed: 0 },
    `sf data import bulk --sobject ${objectName} --target-org ${target}`),
  backupAll: async (target, folder) => result(
    { folder: `${folder}/orgdesk-backup-demo`,
      manifest: buildBackupManifest(target,
        [{ name: 'Account', count: 3, file: 'Account.csv' }], []) },
    `sf sobject list --target-org ${target} (backup all)`),
  backupHistory: async (folder) => result(
    [{ folder: `${folder}/orgdesk-backup-demo`,
       manifest: buildBackupManifest('UAT',
         [{ name: 'Account', count: 3, file: 'Account.csv' }], []) }],
    'backup history (demo)'),
  restoreCheck: async (target, _folder, objectName) => result(
    { backupCount: 3, orgCount: 2 },
    `sf data query --target-org ${target} (${objectName})`),
  restoreBackup: async (target, _folder, objectName) => result(
    { status: 'Restored (demo)', numberRecordsProcessed: 3 },
    `sf data upsert bulk --sobject ${objectName} --target-org ${target}`),
  healthCheck: async (target) => result(structuredClone(mockHealth),
    `sf data query --target-org ${target} (health check)`),
  compareDeploy: async (target) => result(structuredClone(mockCompare),
    `sf project retrieve start --target-org ${target} (compare)`),
  getRecord: async (target, objectName, id) => result(
    { objectName, record: { Id: id, Name: 'Acme Corporation', Industry: 'Manufacturing',
        AnnualRevenue: 5000000, Description: 'Demo record' },
      editableFields: ['Name', 'Industry', 'AnnualRevenue', 'Description'] },
    `sf data query --target-org ${target} (${objectName} by Id)`),
  updateRecordFields: async (target, objectName, _id, values) => result(
    { status: 'Updated (demo)', fields: Object.keys(values) },
    `sf data update record --sobject ${objectName} --target-org ${target}`),
};

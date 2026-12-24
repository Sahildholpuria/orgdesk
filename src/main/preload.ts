import { contextBridge, ipcRenderer } from 'electron';
import type { LoginRequest, OrgDeskApi } from '../shared/types';

const api: OrgDeskApi = {
  cliStatus: () => ipcRenderer.invoke('cli:status'),
  listOrgs: () => ipcRenderer.invoke('orgs:list'),
  refreshStatuses: () => ipcRenderer.invoke('orgs:refresh-statuses'),
  login: (req: LoginRequest) => ipcRenderer.invoke('orgs:login', req),
  cancelLogin: () => ipcRenderer.invoke('orgs:cancel-login'),
  openOrg: (target, destination) => ipcRenderer.invoke('orgs:open', target, destination),
  loginAsUser: (target, userId) => ipcRenderer.invoke('orgs:login-as', target, userId),
  displayOrg: (target) => ipcRenderer.invoke('orgs:display', target),
  setDefault: (target, devHub) => ipcRenderer.invoke('orgs:set-default', target, devHub),
  logout: (target) => ipcRenderer.invoke('orgs:logout', target),
  query: (target, soql, tooling) => ipcRenderer.invoke('data:query', target, soql, tooling),
  runApex: (target, code) => ipcRenderer.invoke('apex:run', target, code),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  orgLimits: (target) => ipcRenderer.invoke('orgs:limits', target),
  runTests: (target, classNames, codeCoverage) =>
    ipcRenderer.invoke('apex:run-tests', target, classNames, codeCoverage),
  listLogs: (target) => ipcRenderer.invoke('apex:list-logs', target),
  getLog: (target, logId) => ipcRenderer.invoke('apex:get-log', target, logId),
  deploy: (target, req) => ipcRenderer.invoke('project:deploy', target, req),
  retrieve: (target, req) => ipcRenderer.invoke('project:retrieve', target, req),
  renameAlias: (username, oldAlias, newAlias) =>
    ipcRenderer.invoke('orgs:rename-alias', username, oldAlias, newAlias),
  chooseFolder: () => ipcRenderer.invoke('dialog:choose-folder'),
  listObjects: (target) => ipcRenderer.invoke('schema:list-objects', target),
  describeObject: (target, objectName) =>
    ipcRenderer.invoke('schema:describe', target, objectName),
  listUsers: (target) => ipcRenderer.invoke('orgs:users', target),
  listJobs: (target) => ipcRenderer.invoke('orgs:jobs', target),
  listPackages: (target) => ipcRenderer.invoke('orgs:packages', target),
  importCsv: (target, objectName, externalId, csvText) =>
    ipcRenderer.invoke('data:import-csv', target, objectName, externalId, csvText),
  graphql: (target, queryText) => ipcRenderer.invoke('data:graphql', target, queryText),
  listSandboxes: (target) => ipcRenderer.invoke('sandboxes:list', target),
  createSandbox: (target, name, licenseType, sourceSandboxName) =>
    ipcRenderer.invoke('sandboxes:create', target, name, licenseType, sourceSandboxName),
  deleteSandbox: (sandboxTarget) => ipcRenderer.invoke('sandboxes:delete', sandboxTarget),
  runCodeAnalyzer: (projectDir, targetPath) =>
    ipcRenderer.invoke('analyzer:run', projectDir, targetPath),
  installCodeAnalyzer: () => ipcRenderer.invoke('analyzer:install'),
  backup: (target, folder, objects, includeMetadata) =>
    ipcRenderer.invoke('orgs:backup', target, folder, objects, includeMetadata),
  createScratch: (devHub, alias, edition, days) =>
    ipcRenderer.invoke('orgs:create-scratch', devHub, alias, edition, days),
  deleteScratch: (target) => ipcRenderer.invoke('orgs:delete-scratch', target),
  cleanScratch: () => ipcRenderer.invoke('orgs:clean-scratch'),
  deleteRecords: (target, objectName, ids) =>
    ipcRenderer.invoke('data:delete-records', target, objectName, ids),
  deleteLogs: (target, ids) => ipcRenderer.invoke('apex:delete-logs', target, ids),
  enableLogging: (target, userId, minutes) =>
    ipcRenderer.invoke('apex:enable-logging', target, userId, minutes),
  abortJob: (target, jobId) => ipcRenderer.invoke('jobs:abort', target, jobId),
  listDeployments: (target) => ipcRenderer.invoke('deploy:list', target),
  cancelDeployment: (target, jobId) =>
    ipcRenderer.invoke('deploy:cancel', target, jobId),
  freezeUser: (target, userId, frozen) =>
    ipcRenderer.invoke('users:freeze', target, userId, frozen),
  generatePassword: (target, username) =>
    ipcRenderer.invoke('users:generate-password', target, username),
  listPermSets: (target, userId) => ipcRenderer.invoke('users:permsets', target, userId),
  assignPermSet: (target, userId, name) =>
    ipcRenderer.invoke('users:assign-permset', target, userId, name),
  removePermSet: (target, assignmentId) =>
    ipcRenderer.invoke('users:remove-permset', target, assignmentId),
  installPackage: (target, packageId) =>
    ipcRenderer.invoke('packages:install', target, packageId),
  listDevHubPackages: (target) => ipcRenderer.invoke('packages:devhub-list', target),
  listPackageVersions: (target) => ipcRenderer.invoke('packages:versions', target),
  refreshSandbox: (target, name) =>
    ipcRenderer.invoke('sandboxes:refresh', target, name),
  orgInsights: (target) => ipcRenderer.invoke('orgs:insights', target),
  checkUpdate: () => ipcRenderer.invoke('app:check-update'),
  copyCheck: (source, target, objectName, where, limit) =>
    ipcRenderer.invoke('data:copy-check', source, target, objectName, where, limit),
  copyRecords: (source, target, objectName, where, limit, mode) =>
    ipcRenderer.invoke('data:copy-records', source, target, objectName, where, limit, mode),
  backupAll: (target, folder) => ipcRenderer.invoke('orgs:backup-all', target, folder),
  backupHistory: (folder) => ipcRenderer.invoke('orgs:backup-history', folder),
  restoreCheck: (target, backupFolder, objectName) =>
    ipcRenderer.invoke('orgs:restore-check', target, backupFolder, objectName),
  restoreBackup: (target, backupFolder, objectName) =>
    ipcRenderer.invoke('orgs:restore', target, backupFolder, objectName),
  healthCheck: (target) => ipcRenderer.invoke('orgs:health', target),
  compareDeploy: (target, projectDir, sourceDir, metadata) =>
    ipcRenderer.invoke('deploy:compare', target, projectDir, sourceDir, metadata),
  getRecord: (target, objectName, id) =>
    ipcRenderer.invoke('data:get-record', target, objectName, id),
  onMenuAction: (handler) => {
    const listener = (_e: unknown, action: string) => handler(String(action));
    ipcRenderer.on('menu:action', listener);
    return () => ipcRenderer.removeListener('menu:action', listener);
  },
  updateRecordFields: (target, objectName, id, values) =>
    ipcRenderer.invoke('data:update-record', target, objectName, id, values),
};

contextBridge.exposeInMainWorld('orgdesk', api);

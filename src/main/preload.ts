import { contextBridge, ipcRenderer } from 'electron';
import type { LoginRequest, OrgDeskApi } from '../shared/types';

const api: OrgDeskApi = {
  cliStatus: () => ipcRenderer.invoke('cli:status'),
  listOrgs: () => ipcRenderer.invoke('orgs:list'),
  refreshStatuses: () => ipcRenderer.invoke('orgs:refresh-statuses'),
  login: (req: LoginRequest) => ipcRenderer.invoke('orgs:login', req),
  cancelLogin: () => ipcRenderer.invoke('orgs:cancel-login'),
  openOrg: (target) => ipcRenderer.invoke('orgs:open', target),
  displayOrg: (target) => ipcRenderer.invoke('orgs:display', target),
  setDefault: (target, devHub) => ipcRenderer.invoke('orgs:set-default', target, devHub),
  logout: (target) => ipcRenderer.invoke('orgs:logout', target),
  query: (target, soql) => ipcRenderer.invoke('data:query', target, soql),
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
};

contextBridge.exposeInMainWorld('orgdesk', api);

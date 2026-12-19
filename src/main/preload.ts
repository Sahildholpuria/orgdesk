import { contextBridge, ipcRenderer } from 'electron';
import type { LoginRequest, OrgDeskApi } from '../shared/types';

const api: OrgDeskApi = {
  cliStatus: () => ipcRenderer.invoke('cli:status'),
  listOrgs: () => ipcRenderer.invoke('orgs:list'),
  login: (req: LoginRequest) => ipcRenderer.invoke('orgs:login', req),
  cancelLogin: () => ipcRenderer.invoke('orgs:cancel-login'),
  openOrg: (target) => ipcRenderer.invoke('orgs:open', target),
  displayOrg: (target) => ipcRenderer.invoke('orgs:display', target),
  setDefault: (target, devHub) => ipcRenderer.invoke('orgs:set-default', target, devHub),
  logout: (target) => ipcRenderer.invoke('orgs:logout', target),
  query: (target, soql) => ipcRenderer.invoke('data:query', target, soql),
  runApex: (target, code) => ipcRenderer.invoke('apex:run', target, code),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
};

contextBridge.exposeInMainWorld('orgdesk', api);

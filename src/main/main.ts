import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { join } from 'node:path';
import * as sf from './sf';
import type { DeployRequest, LoginRequest, RetrieveRequest, SandboxLicenseType } from '../shared/types';

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 380,
    minHeight: 520,
    title: 'OrgDesk',
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  const devUrl = process.env.ORGDESK_DEV_URL;
  if (devUrl) void win.loadURL(devUrl);
  else void win.loadFile(join(__dirname, '..', 'dist', 'index.html'));
}

const ALLOWED_EXTERNAL = [
  'https://developer.salesforce.com/',
  'https://github.com/Sahildholpuria/orgdesk',
  'https://paypal.me/sahildholpuria1',
];

app.whenReady().then(() => {
  ipcMain.handle('cli:status', () => sf.cliStatus());
  ipcMain.handle('orgs:list', () => sf.listOrgs());
  ipcMain.handle('orgs:refresh-statuses', () => sf.refreshStatuses());
  ipcMain.handle('orgs:login', (_e, req: LoginRequest) => sf.login(req));
  ipcMain.handle('orgs:cancel-login', () => sf.cancelLogin());
  ipcMain.handle('orgs:open', (_e, target: string) => sf.openOrg(String(target)));
  ipcMain.handle('orgs:display', (_e, target: string) => sf.displayOrg(String(target)));
  ipcMain.handle('orgs:set-default', (_e, target: string, devHub: boolean) =>
    sf.setDefault(String(target), Boolean(devHub)));
  ipcMain.handle('orgs:logout', (_e, target: string) => sf.logout(String(target)));
  ipcMain.handle('data:query', (_e, target: string, soql: string) =>
    sf.query(String(target), String(soql)));
  ipcMain.handle('apex:run', (_e, target: string, code: string) =>
    sf.runApex(String(target), String(code)));
  ipcMain.handle('orgs:limits', (_e, target: string) => sf.orgLimits(String(target)));
  ipcMain.handle('apex:run-tests', (_e, target: string, classNames: string, coverage: boolean) =>
    sf.runTests(String(target), String(classNames), Boolean(coverage)));
  ipcMain.handle('apex:list-logs', (_e, target: string) => sf.listLogs(String(target)));
  ipcMain.handle('apex:get-log', (_e, target: string, logId: string) =>
    sf.getLog(String(target), String(logId)));
  ipcMain.handle('project:deploy', (_e, target: string, req: DeployRequest) =>
    sf.deploy(String(target), req));
  ipcMain.handle('project:retrieve', (_e, target: string, req: RetrieveRequest) =>
    sf.retrieve(String(target), req));
  ipcMain.handle('orgs:rename-alias', (_e, username: string, oldAlias: string | undefined, newAlias: string) =>
    sf.renameAlias(String(username), oldAlias ? String(oldAlias) : undefined, String(newAlias)));
  ipcMain.handle('schema:list-objects', (_e, target: string) => sf.listObjects(String(target)));
  ipcMain.handle('schema:describe', (_e, target: string, objectName: string) =>
    sf.describeObject(String(target), String(objectName)));
  ipcMain.handle('orgs:users', (_e, target: string) => sf.listUsers(String(target)));
  ipcMain.handle('orgs:jobs', (_e, target: string) => sf.listJobs(String(target)));
  ipcMain.handle('orgs:packages', (_e, target: string) => sf.listPackages(String(target)));
  ipcMain.handle('data:import-csv',
    (_e, target: string, objectName: string, externalId: string, csvText: string) =>
      sf.importCsv(String(target), String(objectName), String(externalId), String(csvText)));
  ipcMain.handle('data:graphql', (_e, target: string, queryText: string) =>
    sf.graphql(String(target), String(queryText)));
  ipcMain.handle('sandboxes:list', (_e, target: string) => sf.listSandboxes(String(target)));
  ipcMain.handle('sandboxes:create',
    (_e, target: string, name: string, licenseType: SandboxLicenseType) =>
      sf.createSandbox(String(target), String(name), licenseType));
  ipcMain.handle('sandboxes:delete', (_e, sandboxTarget: string) =>
    sf.deleteSandbox(String(sandboxTarget)));
  ipcMain.handle('analyzer:run', (_e, projectDir: string, targetPath: string) =>
    sf.runCodeAnalyzer(String(projectDir), String(targetPath)));
  ipcMain.handle('analyzer:install', () => sf.installCodeAnalyzer());
  ipcMain.handle('orgs:backup',
    (_e, target: string, folder: string, objects: string[], includeMetadata: boolean) =>
      sf.backup(String(target), String(folder),
        Array.isArray(objects) ? objects.map(String) : [], Boolean(includeMetadata)));
  ipcMain.handle('dialog:choose-folder', async () => {
    const win = BrowserWindow.getFocusedWindow();
    const result = win
      ? await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
      : await dialog.showOpenDialog({ properties: ['openDirectory'] });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });
  ipcMain.handle('shell:open-external', (_e, url: string) => {
    if (ALLOWED_EXTERNAL.some((prefix) => String(url).startsWith(prefix))) {
      return shell.openExternal(String(url));
    }
    return undefined;
  });

  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

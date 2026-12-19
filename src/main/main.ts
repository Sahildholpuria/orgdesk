import { app, BrowserWindow, ipcMain, shell } from 'electron';
import { join } from 'node:path';
import * as sf from './sf';
import type { LoginRequest } from '../shared/types';

function createWindow() {
  const win = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 900,
    minHeight: 600,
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
];

app.whenReady().then(() => {
  ipcMain.handle('cli:status', () => sf.cliStatus());
  ipcMain.handle('orgs:list', () => sf.listOrgs());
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

import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as sf from './sf';
import type { DeployRequest, LoginRequest, RetrieveRequest, SandboxLicenseType, ScratchEdition } from '../shared/types';

interface WindowState {
  x?: number; y?: number; width: number; height: number; maximized?: boolean;
}
function windowStatePath() {
  return join(app.getPath('userData'), 'window-state.json');
}
function loadWindowState(): WindowState {
  try {
    const raw = JSON.parse(readFileSync(windowStatePath(), 'utf8'));
    const num = (v: unknown, fallback: number) =>
      typeof v === 'number' && Number.isFinite(v) ? v : fallback;
    return {
      x: typeof raw.x === 'number' ? raw.x : undefined,
      y: typeof raw.y === 'number' ? raw.y : undefined,
      width: Math.max(380, num(raw.width, 1180)),
      height: Math.max(520, num(raw.height, 780)),
      maximized: raw.maximized === true,
    };
  } catch {
    return { width: 1180, height: 780 };
  }
}

function sendMenuAction(action: string) {
  BrowserWindow.getFocusedWindow()?.webContents.send('menu:action', action);
}

/** Native menu bar — Mac-first, with a basic equivalent on Windows. */
function buildMenu() {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{
      label: app.name,
      submenu: [
        { role: 'about' as const, label: 'About OrgDesk' },
        { label: 'Check for Updates…', click: () => sendMenuAction('check-updates') },
        { type: 'separator' as const },
        { label: 'Settings…', accelerator: 'CmdOrCtrl+,',
          click: () => sendMenuAction('settings') },
        { type: 'separator' as const },
        { role: 'services' as const },
        { type: 'separator' as const },
        { role: 'hide' as const }, { role: 'hideOthers' as const },
        { role: 'unhide' as const },
        { type: 'separator' as const },
        { role: 'quit' as const },
      ],
    }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Add Org…', accelerator: 'CmdOrCtrl+N',
          click: () => sendMenuAction('add-org') },
        { label: 'Refresh Org Status', accelerator: 'CmdOrCtrl+R',
          click: () => sendMenuAction('refresh-status') },
        { type: 'separator' as const },
        { role: 'close' as const, label: 'Close Window' },
        ...(isMac ? [] : [
          { type: 'separator' as const },
          { label: 'Settings…', accelerator: 'CmdOrCtrl+,',
            click: () => sendMenuAction('settings') },
          { label: 'Check for Updates…',
            click: () => sendMenuAction('check-updates') },
          { type: 'separator' as const },
          { role: 'quit' as const },
        ]),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' },
        { role: 'delete' }, { type: 'separator' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Command Palette…', accelerator: 'CmdOrCtrl+K',
          click: () => sendMenuAction('command-palette') },
        { label: 'Toggle Sidebar', accelerator: isMac ? 'Ctrl+Cmd+S' : 'Ctrl+B',
          click: () => sendMenuAction('toggle-sidebar') },
        { label: 'Toggle Light / Dark Mode',
          click: () => sendMenuAction('toggle-theme') },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' }, { role: 'zoom' },
        ...(isMac
          ? [{ type: 'separator' as const }, { role: 'front' as const }]
          : [{ role: 'close' as const }]),
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'OrgDesk on GitHub',
          click: () => void shell.openExternal(
            'https://github.com/Sahildholpuria/orgdesk') },
        { label: 'Salesforce CLI Docs',
          click: () => void shell.openExternal(
            'https://developer.salesforce.com/tools/salesforcecli') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const state = loadWindowState();
  const win = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: 380,
    minHeight: 520,
    title: 'OrgDesk',
    // Native macOS chrome: traffic lights inset into our toolbar/sidebar.
    ...(process.platform === 'darwin'
      ? { titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 16, y: 18 } }
      : {}),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  if (state.maximized) win.maximize();
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  const saveState = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        const bounds = win.getNormalBounds();
        writeFileSync(windowStatePath(), JSON.stringify({
          ...bounds, maximized: win.isMaximized(),
        }));
      } catch { /* window state is best-effort */ }
    }, 300);
  };
  win.on('resize', saveState);
  win.on('move', saveState);
  win.on('close', saveState);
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
  ipcMain.handle('orgs:open', (_e, target: string, destination?: string) =>
    sf.openOrg(String(target), destination === 'setup' ? 'setup' : undefined));
  ipcMain.handle('orgs:display', (_e, target: string) => sf.displayOrg(String(target)));
  ipcMain.handle('orgs:login-as', (_e, target: string, userId: string) =>
    sf.loginAsUser(String(target), String(userId)));
  ipcMain.handle('orgs:set-default', (_e, target: string, devHub: boolean) =>
    sf.setDefault(String(target), Boolean(devHub)));
  ipcMain.handle('orgs:logout', (_e, target: string) => sf.logout(String(target)));
  ipcMain.handle('data:query', (_e, target: string, soql: string, tooling?: boolean) =>
    sf.query(String(target), String(soql), Boolean(tooling)));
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
    (_e, target: string, name: string, licenseType: SandboxLicenseType, source?: string) =>
      sf.createSandbox(String(target), String(name), licenseType,
        source ? String(source) : undefined));
  ipcMain.handle('sandboxes:delete', (_e, sandboxTarget: string) =>
    sf.deleteSandbox(String(sandboxTarget)));
  ipcMain.handle('analyzer:run', (_e, projectDir: string, targetPath: string) =>
    sf.runCodeAnalyzer(String(projectDir), String(targetPath)));
  ipcMain.handle('analyzer:install', () => sf.installCodeAnalyzer());
  ipcMain.handle('orgs:backup',
    (_e, target: string, folder: string, objects: string[], includeMetadata: boolean) =>
      sf.backup(String(target), String(folder),
        Array.isArray(objects) ? objects.map(String) : [], Boolean(includeMetadata)));
  ipcMain.handle('orgs:create-scratch',
    (_e, devHub: string, alias: string, edition: ScratchEdition, days: number) =>
      sf.createScratch(String(devHub), String(alias), edition, Number(days)));
  ipcMain.handle('orgs:delete-scratch', (_e, target: string) =>
    sf.deleteScratch(String(target)));
  ipcMain.handle('orgs:clean-scratch', () => sf.cleanScratch());
  ipcMain.handle('data:delete-records',
    (_e, target: string, objectName: string, ids: string[]) =>
      sf.deleteRecords(String(target), String(objectName),
        Array.isArray(ids) ? ids.map(String) : []));
  ipcMain.handle('apex:delete-logs', (_e, target: string, ids: string[]) =>
    sf.deleteLogs(String(target), Array.isArray(ids) ? ids.map(String) : []));
  ipcMain.handle('apex:enable-logging',
    (_e, target: string, userId: string, minutes: number) =>
      sf.enableLogging(String(target), String(userId), Number(minutes)));
  ipcMain.handle('jobs:abort', (_e, target: string, jobId: string) =>
    sf.abortJob(String(target), String(jobId)));
  ipcMain.handle('deploy:list', (_e, target: string) =>
    sf.listDeployments(String(target)));
  ipcMain.handle('deploy:cancel', (_e, target: string, jobId: string) =>
    sf.cancelDeployment(String(target), String(jobId)));
  ipcMain.handle('users:freeze', (_e, target: string, userId: string, frozen: boolean) =>
    sf.freezeUser(String(target), String(userId), Boolean(frozen)));
  ipcMain.handle('users:generate-password', (_e, target: string, username: string) =>
    sf.generatePassword(String(target), String(username)));
  ipcMain.handle('users:permsets', (_e, target: string, userId: string) =>
    sf.listPermSets(String(target), String(userId)));
  ipcMain.handle('users:assign-permset',
    (_e, target: string, userId: string, name: string) =>
      sf.assignPermSet(String(target), String(userId), String(name)));
  ipcMain.handle('users:remove-permset', (_e, target: string, assignmentId: string) =>
    sf.removePermSet(String(target), String(assignmentId)));
  ipcMain.handle('packages:install', (_e, target: string, packageId: string) =>
    sf.installPackage(String(target), String(packageId)));
  ipcMain.handle('packages:devhub-list', (_e, target: string) =>
    sf.listDevHubPackages(String(target)));
  ipcMain.handle('packages:versions', (_e, target: string) =>
    sf.listPackageVersions(String(target)));
  ipcMain.handle('sandboxes:refresh', (_e, target: string, name: string) =>
    sf.refreshSandbox(String(target), String(name)));
  ipcMain.handle('orgs:insights', (_e, target: string) =>
    sf.orgInsights(String(target)));
  ipcMain.handle('app:check-update', () => sf.checkUpdate());
  ipcMain.handle('data:copy-check',
    (_e, source: string, target: string, objectName: string, where: string, limit: number) =>
      sf.copyCheck(String(source), String(target), String(objectName),
        String(where), Number(limit)));
  ipcMain.handle('data:copy-records',
    (_e, source: string, target: string, objectName: string, where: string,
      limit: number, mode: 'insert' | 'upsert-id') =>
      sf.copyRecords(String(source), String(target), String(objectName),
        String(where), Number(limit), mode === 'upsert-id' ? 'upsert-id' : 'insert'));
  ipcMain.handle('orgs:backup-all', (_e, target: string, folder: string) =>
    sf.backupAll(String(target), String(folder)));
  ipcMain.handle('orgs:backup-history', (_e, folder: string) =>
    sf.backupHistory(String(folder)));
  ipcMain.handle('orgs:restore-check',
    (_e, target: string, backupFolder: string, objectName: string) =>
      sf.restoreCheck(String(target), String(backupFolder), String(objectName)));
  ipcMain.handle('orgs:restore',
    (_e, target: string, backupFolder: string, objectName: string) =>
      sf.restoreBackup(String(target), String(backupFolder), String(objectName)));
  ipcMain.handle('orgs:health', (_e, target: string) => sf.healthCheck(String(target)));
  ipcMain.handle('deploy:compare',
    (_e, target: string, projectDir: string, sourceDir: string, metadata: string) =>
      sf.compareDeploy(String(target), String(projectDir), String(sourceDir),
        String(metadata)));
  ipcMain.handle('data:get-record',
    (_e, target: string, objectName: string, id: string) =>
      sf.getRecord(String(target), String(objectName), String(id)));
  ipcMain.handle('data:update-record',
    (_e, target: string, objectName: string, id: string,
      values: Record<string, string>) =>
      sf.updateRecordFields(String(target), String(objectName), String(id),
        values && typeof values === 'object' ? values : {}));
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

  app.setAboutPanelOptions({
    applicationName: 'OrgDesk',
    applicationVersion: app.getVersion(),
    copyright: 'Salesforce CLI, with buttons. Not affiliated with Salesforce.',
  });
  buildMenu();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

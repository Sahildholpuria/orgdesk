import { mockLimits, mockLogBody, mockLogs, mockOrgs, mockQuery, mockTestResult } from '../main/mock';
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
    state = [
      ...state.filter((o) => o.alias !== req.alias.trim()).map((o) => ({
        ...o,
        isDefault: req.setDefault ? false : o.isDefault,
        isDefaultDevHub: req.setDefaultDevHub ? false : o.isDefaultDevHub,
      })),
      {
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
  openOrg: async (target) => result(undefined, `sf org open --target-org ${target}`),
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
};

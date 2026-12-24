import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  commands, isProduction, previewCommand, recordsToCsv, validateAlias,
  validateApiName, validateInstanceUrl, validateSandboxName,
} from '../shared/sfCore';
import type {
  ActionResult, ApexTestResult, BackupResult, CliStatus, CodeAnalyzerResult,
  CommandLogEntry, DebugLog, InstalledPackage, JobsResult, LoginKind,
  Org, OrgLimit, QueryResult, SandboxLicenseType, SchemaObject, TestLevel,
} from '../shared/types';
import { fallbackApi } from './fallbackApi';

const api = window.orgdesk ?? fallbackApi;
const KIND_LABEL: Record<Org['kind'], string> = {
  production: 'Production', sandbox: 'Sandbox', scratch: 'Scratch',
  devhub: 'Dev Hub', other: 'Org',
};

/** Sidebar sections, in the order people think about their orgs. */
const ORG_SECTIONS: { kind: Org['kind']; title: string; match: (o: Org) => boolean }[] = [
  // A Dev Hub is usually also a production org, so it appears in both sections,
  // exactly like the buckets in `sf org list`.
  { kind: 'production', title: 'Production', match: (o) => o.kind === 'production' || o.kind === 'devhub' },
  { kind: 'sandbox', title: 'Sandboxes', match: (o) => o.kind === 'sandbox' },
  { kind: 'scratch', title: 'Scratch orgs', match: (o) => o.kind === 'scratch' },
  { kind: 'devhub', title: 'Dev Hubs', match: (o) => o.kind === 'devhub' || o.isDefaultDevHub },
  { kind: 'other', title: 'Other orgs', match: (o) => o.kind === 'other' },
];

function Spinner({ label }: { label?: string }) {
  return (
    <span className="spinner-wrap" role="status" aria-label={label ?? 'Loading'}>
      <span className="slds-spinner" aria-hidden />
      {label && <span>{label}</span>}
    </span>
  );
}

export default function App() {
  const [status, setStatus] = useState<CliStatus | null>(null);
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<
    'overview' | 'schema' | 'soql' | 'graphql' | 'import' | 'users' | 'jobs' |
    'packages' | 'sandboxes' | 'apex' | 'tests' | 'logs' | 'deploy' |
    'analyzer' | 'backup'>('overview');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [logs, setLogs] = useState<CommandLogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showDonate, setShowDonate] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('orgdesk-theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('orgdesk-theme', theme);
  }, [theme]);
  const [details, setDetails] = useState<Record<string, unknown> | null>(null);

  const org = orgs.find((o) => o.target === selected) ?? orgs[0] ?? null;

  const record = useCallback(<T,>(res: ActionResult<T>, success?: string): T | undefined => {
    setLogs((prev) => [res.log, ...prev].slice(0, 50));
    if (!res.ok) {
      setError(res.error ?? 'Something went wrong.');
      return undefined;
    }
    setError(null);
    if (success) setNotice(success);
    return res.data;
  }, []);

  const refresh = useCallback(async () => {
    setBusy('refresh');
    const [cli, list] = await Promise.all([api.cliStatus(), api.listOrgs()]);
    setStatus(cli);
    const data = record(list);
    if (data) {
      setOrgs(data);
      setSelected((prev) =>
        prev && data.some((o) => o.target === prev)
          ? prev
          : data.find((o) => o.isDefault)?.target ?? data[0]?.target ?? null);
    }
    setBusy(null);
  }, [record]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { setDetails(null); }, [org?.target]);
  // Toasts vanish on their own: success after 2s, errors after 6s.
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2000);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 6000);
    return () => clearTimeout(t);
  }, [error]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orgs;
    return orgs.filter((o) =>
      [o.alias, o.username, o.instanceUrl, o.kind].join(' ').toLowerCase().includes(q));
  }, [orgs, search]);

  async function refreshStatuses() {
    setBusy('status');
    setNotice(null);
    try {
      const data = record(await api.refreshStatuses());
      if (data) {
        setOrgs(data);
        const bad = data.filter((o) =>
          o.connectedStatus && o.connectedStatus !== 'Connected').length;
        setNotice(bad === 0
          ? `Status refreshed — all ${data.length} orgs connected.`
          : `Status refreshed — ${data.length - bad} connected, ${bad} need attention (expired / not connected).`);
      }
    } finally {
      setBusy(null);
    }
  }

  async function act<T>(label: string, run: () => Promise<ActionResult<T>>, success?: string) {
    setBusy(label);
    setNotice(null);
    try {
      return record(await run(), success);
    } finally {
      setBusy(null);
    }
  }

  async function applyOrgList(label: string, run: () => Promise<ActionResult<Org[]>>, success: string) {
    const data = await act(label, run, success);
    if (data) {
      setOrgs(data);
      if (!data.some((o) => o.target === selected)) setSelected(data[0]?.target ?? null);
    }
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden>☁</div>
          <div>
            <strong>OrgDesk</strong>
            <span>Salesforce CLI, with buttons</span>
          </div>
          <button
            className="theme-icon"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          >
            {theme === 'dark' ? '☀' : '☾'}
          </button>
        </div>

        <div className="sidebar-actions">
          <button className="primary" onClick={() => setShowAdd(true)}>
            + Add org
          </button>
          <button className="donate" onClick={() => setShowDonate(true)}
            title="Support this project">
            <span aria-hidden>♥</span> Support
          </button>
        </div>
        <input
          className="search" placeholder="Search orgs…" value={search}
          onChange={(e) => setSearch(e.target.value)} aria-label="Search orgs"
        />
        <button
          className="refresh-status" disabled={busy !== null}
          onClick={() => void refreshStatuses()}
          title="Check every org live — connected, session expired, or expired org"
        >
          {busy === 'status'
            ? <Spinner label="Checking org statuses…" />
            : '↻ Refresh org status'}
        </button>

        <nav className="org-list" aria-label="Authenticated orgs">
          {ORG_SECTIONS.map((section) => {
            const inSection = filtered.filter(section.match);
            if (inSection.length === 0) return null;
            return (
              <div key={section.kind} className="org-section">
                <div className="org-section-title">
                  <span>{section.title}</span>
                  <span className="count">{inSection.length}</span>
                </div>
                {inSection.map((o) => (
                  <button
                    key={`${section.kind}-${o.username}`}
                    className={`org-item ${org?.username === o.username ? 'active' : ''}`}
                    onClick={() => setSelected(o.target)}
                  >
                    <span className={`dot ${o.kind}`} aria-hidden />
                    <span className="org-item-text">
                      <strong>{o.alias ?? o.username}</strong>
                      <small>
                        {o.username}
                        {o.isDefault ? ' · default' : ''}
                        {o.isDefaultDevHub ? ' · Dev Hub' : ''}
                        {o.connectedStatus
                          ? ` · ${o.connectedStatus === 'Connected' ? '● Connected' : `⚠ ${o.connectedStatus}`}`
                          : ''}
                      </small>
                    </span>
                  </button>
                ))}
              </div>
            );
          })}
          {filtered.length === 0 && (
            <p className="muted pad">
              {orgs.length === 0
                ? 'No orgs yet. Press “Add org” and sign in through your browser — no terminal needed.'
                : 'No org matches that search.'}
            </p>
          )}
        </nav>



        <footer className="sidebar-footer">
          <div className={status?.found ? 'cli ok' : 'cli bad'}>
            {status === null
              ? <Spinner label="Checking Salesforce CLI…" />
              : status.found
                ? `● ${status.version ?? 'sf'}${status.mock ? ' (demo data)' : ''}`
                : '● Salesforce CLI not found'}
          </div>
          {!status?.found && status !== null && (
            <button
              className="link"
              onClick={() => void api.openExternal(
                'https://developer.salesforce.com/tools/salesforcecli')}
            >
              Install Salesforce CLI →
            </button>
          )}
          <div className="row">
            <button onClick={() => void refresh()} disabled={busy !== null}>
              {busy === 'refresh' ? <Spinner label="Refreshing…" /> : '↻ Refresh'}
            </button>
            <button onClick={() => setShowLogs((v) => !v)}>
              Command log{logs.length ? ` (${logs.length})` : ''}
            </button>
          </div>
        </footer>
      </aside>

      <main className="main">
        {error && <div className="banner error" role="alert">{error}</div>}
        {notice && <div className="banner ok">{notice}</div>}

        {!org ? (
          <section className="empty">
            <h1>Your Salesforce orgs, one window</h1>
            <p>
              Add a production org, sandbox or My Domain and OrgDesk runs the
              official <code>sf org login web</code> flow for you. You type your
              password only on Salesforce's own login page — OrgDesk never sees
              or stores it.
            </p>
            <button className="primary" onClick={() => setShowAdd(true)}>+ Add your first org</button>
          </section>
        ) : (
          <>
            <header className="org-header">
              <div>
                <h1>{org.alias ?? org.username}</h1>
                <p className="muted">{org.username}</p>
                <div className="badges">
                  <span className={`badge ${org.kind}`}>{KIND_LABEL[org.kind]}</span>
                  {org.isDefault && <span className="badge">Default org</span>}
                  {org.isDefaultDevHub && <span className="badge">Default Dev Hub</span>}
                  {org.connectedStatus && <span className="badge">{org.connectedStatus}</span>}
                  {org.expirationDate && <span className="badge">Expires {org.expirationDate}</span>}
                </div>
              </div>
              <div className="actions">
                <button
                  className="primary" disabled={busy !== null}
                  onClick={() => void act('open', () => api.openOrg(org.target),
                    `Opening ${org.target} in your browser…`)}
                >
                  Open org ↗
                </button>
                {!org.isDefault && (
                  <button disabled={busy !== null} onClick={() => void applyOrgList(
                    'default', () => api.setDefault(org.target, false),
                    `${org.target} is now your default org.`)}>
                    Set as default
                  </button>
                )}
                {!org.isDefaultDevHub && (
                  <button disabled={busy !== null} onClick={() => void applyOrgList(
                    'devhub', () => api.setDefault(org.target, true),
                    `${org.target} is now your default Dev Hub.`)}>
                    Set as Dev Hub
                  </button>
                )}
                <button
                  className="danger" disabled={busy !== null}
                  onClick={() => {
                    if (window.confirm(
                      `Log out of ${org.target} (${org.username})?\n\n` +
                      'This removes the CLI sign-in from this computer. ' +
                      'You can add the org again any time.')) {
                      void applyOrgList('logout', () => api.logout(org.target),
                        `Logged out of ${org.target}.`);
                    }
                  }}
                >
                  Log out
                </button>
              </div>
            </header>

            <div className="tabs" role="tablist">
              {([
                ['overview', 'Overview'],
                ['schema', 'Schema'],
                ['soql', 'SOQL query'],
                ['graphql', 'GraphQL'],
                ['import', 'Import & Export'],
                ['users', 'Users'],
                ['jobs', 'Jobs'],
                ['packages', 'Packages'],
                ['sandboxes', 'Sandboxes'],
                ['apex', 'Anonymous Apex'],
                ['tests', 'Apex tests'],
                ['logs', 'Debug logs'],
                ['deploy', 'Deploy / Retrieve'],
                ['analyzer', 'Code Analyzer'],
                ['backup', 'Backup'],
              ] as const).map(([t, label]) => (
                <button key={t} role="tab" aria-selected={tab === t}
                  className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
                  {label}
                </button>
              ))}
            </div>

            {tab === 'overview' && (
              <section className="card">
                <dl className="facts">
                  <div><dt>Instance</dt><dd>{org.instanceUrl ?? '—'}</dd></div>
                  <div><dt>Org ID</dt><dd>{org.orgId ?? '—'}</dd></div>
                  <div><dt>Edition</dt><dd>{org.edition ?? '—'}</dd></div>
                  <div><dt>Login URL</dt><dd>{org.loginUrl ?? '—'}</dd></div>
                </dl>
                <button disabled={busy !== null} onClick={async () => {
                  const data = await act('display', () => api.displayOrg(org.target));
                  if (data) setDetails(data);
                }}>
                  {busy === 'display' ? <Spinner label="Loading…" /> : 'Load full org details'}
                </button>
                {details && <pre className="output">{JSON.stringify(details, null, 2)}</pre>}
                <p className="muted small">
                  Access tokens are removed by OrgDesk before details are shown.
                </p>
                <LimitsPanel org={org} act={act} />
                <RenameAlias org={org} busy={busy !== null} onRename={async (alias) => {
                  const data = await act('rename',
                    () => api.renameAlias(org.username, org.alias, alias),
                    `Alias changed to ${alias}.`);
                  if (data) { setOrgs(data); setSelected(alias); }
                }} />
              </section>
            )}

            {tab === 'schema' && <SchemaPanel key={org.target} org={org} act={act} />}
            {tab === 'soql' && <SoqlPanel org={org} act={act} />}
            {tab === 'graphql' && <GraphqlPanel org={org} act={act} />}
            {tab === 'import' && <ImportExportPanel org={org} act={act} />}
            {tab === 'users' && <UsersPanel key={org.target} org={org} act={act} />}
            {tab === 'jobs' && <JobsPanel key={org.target} org={org} act={act} />}
            {tab === 'packages' && <PackagesPanel key={org.target} org={org} act={act} />}
            {tab === 'sandboxes' && (
              <SandboxesPanel key={org.target} org={org} orgs={orgs} act={act} />)}
            {tab === 'analyzer' && <CodeAnalyzerPanel act={act} />}
            {tab === 'backup' && <BackupPanel org={org} act={act} />}
            {tab === 'apex' && <ApexPanel org={org} act={act} />}
            {tab === 'tests' && <TestsPanel org={org} act={act} />}
            {tab === 'logs' && <LogsPanel org={org} act={act} />}
            {tab === 'deploy' && <DeployPanel org={org} act={act} />}
          </>
        )}

        {showLogs && (
          <section className="card log" aria-label="Command log">
            <h2>Command log</h2>
            <p className="muted small">
              Every button runs a real <code>sf</code> command. This is exactly what ran.
            </p>
            {logs.length === 0 && <p className="muted">Nothing yet.</p>}
            {logs.map((entry) => (
              <details key={entry.id}>
                <summary>
                  <span className={entry.ok ? 'ok-text' : 'bad-text'}>
                    {entry.ok ? '✓' : '✗'}
                  </span>{' '}
                  <code>{entry.command}</code>
                  <span className="muted"> · {entry.durationMs} ms</span>
                </summary>
                <pre className="output">{entry.output || '(no output)'}</pre>
              </details>
            ))}
          </section>
        )}
      </main>

      {showDonate && <DonateDialog onClose={() => setShowDonate(false)} />}

      {showAdd && (
        <AddOrgDialog
          onClose={() => setShowAdd(false)}
          onDone={(data) => {
            setOrgs(data);
            setShowAdd(false);
            setNotice('Org added. It is ready in the list on the left.');
          }}
          record={record}
        />
      )}
    </div>
  );
}

function AddOrgDialog({ onClose, onDone, record }: {
  onClose: () => void;
  onDone: (orgs: Org[]) => void;
  record: <T>(res: ActionResult<T>) => T | undefined;
}) {
  const [kind, setKind] = useState<LoginKind>('sandbox');
  const [alias, setAlias] = useState('');
  const [instanceUrl, setInstanceUrl] = useState('');
  const [setDefault, setSetDefault] = useState(true);
  const [setDefaultDevHub, setSetDefaultDevHub] = useState(false);
  const [freshLogin, setFreshLogin] = useState(true);
  const [waiting, setWaiting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const req = { kind, alias, instanceUrl, setDefault, setDefaultDevHub, freshLogin };
  const preview = previewCommand('sf', commands.login({
    ...req, alias: alias.trim() || (kind === 'sandbox' ? 'UAT' : 'Prod'),
  }));

  async function submit() {
    const aliasError = validateAlias(alias);
    if (aliasError) return setFormError(aliasError);
    if (kind === 'custom') {
      const check = validateInstanceUrl(instanceUrl);
      if (check.error) return setFormError(check.error);
    }
    setFormError(null);
    setWaiting(true);
    const data = record(await api.login(req));
    setWaiting(false);
    if (data) onDone(data);
    else setFormError('Login did not finish — see the message behind this dialog and the command log.');
  }

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Add org">
      <div className="dialog">
        <h2>Add an org</h2>
        <p className="muted">
          Your browser will open Salesforce's login page. Enter your username,
          password and verification there — never in OrgDesk.
        </p>

        <label>Org type</label>
        <div className="segmented">
          {([
            ['sandbox', 'Sandbox'],
            ['production', 'Production / Dev'],
            ['custom', 'My Domain'],
          ] as [LoginKind, string][]).map(([value, label]) => (
            <button key={value} className={kind === value ? 'active' : ''}
              onClick={() => setKind(value)} disabled={waiting}>
              {label}
            </button>
          ))}
        </div>
        <p className="muted small">
          {kind === 'sandbox' && 'Signs in at test.salesforce.com — use your sandbox username, e.g. you@company.com.uat'}
          {kind === 'production' && 'Signs in at login.salesforce.com — production, Developer Edition or Dev Hub.'}
          {kind === 'custom' && 'For orgs that require their My Domain login page.'}
        </p>

        {kind === 'custom' && (
          <>
            <label htmlFor="domain">My Domain URL</label>
            <input id="domain" placeholder="https://acme.my.salesforce.com"
              value={instanceUrl} onChange={(e) => setInstanceUrl(e.target.value)}
              disabled={waiting} />
          </>
        )}

        <label htmlFor="alias">Alias (short name in OrgDesk)</label>
        <input id="alias" placeholder={kind === 'sandbox' ? 'UAT' : 'Prod'}
          value={alias} onChange={(e) => setAlias(e.target.value)} disabled={waiting} />

        <label className="check">
          <input type="checkbox" checked={setDefault} disabled={waiting}
            onChange={(e) => setSetDefault(e.target.checked)} />
          Make this my default org
        </label>
        <label className="check">
          <input type="checkbox" checked={setDefaultDevHub} disabled={waiting}
            onChange={(e) => setSetDefaultDevHub(e.target.checked)} />
          Make this my default Dev Hub
        </label>
        <label className="check">
          <input type="checkbox" checked={freshLogin} disabled={waiting}
            onChange={(e) => setFreshLogin(e.target.checked)} />
          Ask for username/password — don't reuse the browser's previous user
        </label>
        <p className="muted small">
          Without this, Salesforce may silently sign in whoever is already
          logged in in your browser, even if you de-authorised them.
        </p>

        <div className="preview">
          <span>Will run</span>
          <code>{preview}</code>
        </div>
        {formError && <div className="banner error">{formError}</div>}
        {waiting && (
          <div className="banner ok">
            <Spinner label="Waiting for you to finish signing in in the browser…" />
          </div>
        )}

        <div className="row end">
          {waiting ? (
            <button onClick={() => void api.cancelLogin()}>Cancel login</button>
          ) : (
            <button onClick={onClose}>Cancel</button>
          )}
          <button className="primary" onClick={() => void submit()} disabled={waiting}>
            {waiting ? <Spinner label="Waiting…" /> : 'Sign in with browser'}
          </button>
        </div>
      </div>
    </div>
  );
}

type Act = <T>(
  label: string,
  run: () => Promise<ActionResult<T>>,
  success?: string,
) => Promise<T | undefined>;

function SoqlPanel({ org, act }: { org: Org; act: Act }) {
  const [soql, setSoql] = useState('SELECT Id, Name FROM Account LIMIT 20');
  const [result, setResult] = useState<QueryResult | null>(null);
  const [running, setRunning] = useState(false);
  const columns = result?.records[0] ? Object.keys(result.records[0]) : [];

  return (
    <section className="card">
      <label htmlFor="soql">SOQL against {org.target}</label>
      <textarea id="soql" rows={4} value={soql} onChange={(e) => setSoql(e.target.value)} />
      <div className="row">
        <button className="primary" disabled={running || !soql.trim()} onClick={async () => {
          setRunning(true);
          const data = await act('query', () => api.query(org.target, soql.trim()));
          setRunning(false);
          if (data) setResult(data);
        }}>
          {running ? <Spinner label="Running…" /> : 'Run query'}
        </button>
        {result && <span className="muted">{result.totalSize} record(s)</span>}
        {result && result.records.length > 0 && (
          <button onClick={() => downloadCsv(org.target, result)}>Download CSV</button>
        )}
      </div>
      {result && result.records.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr>{columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
            <tbody>
              {result.records.map((rec, i) => (
                <tr key={i}>
                  {columns.map((c) => (
                    <td key={c}>{typeof rec[c] === 'object' ? JSON.stringify(rec[c]) : String(rec[c] ?? '')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {result && result.records.length === 0 && <p className="muted">No records returned.</p>}
    </section>
  );
}

function ApexPanel({ org, act }: { org: Org; act: Act }) {
  const [code, setCode] = useState("System.debug('Hello from OrgDesk');");
  const [output, setOutput] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  return (
    <section className="card">
      <label htmlFor="apex">Anonymous Apex against {org.target}</label>
      {isProduction(org) && (
        <div className="banner error">
          This is a production org. Apex you run here executes for real — double-check it.
        </div>
      )}
      <textarea id="apex" rows={8} value={code} onChange={(e) => setCode(e.target.value)} />
      <button className="primary" disabled={running || !code.trim()} onClick={async () => {
        if (isProduction(org) && !window.confirm(
          `Run this Apex in production org ${org.target}?`)) return;
        setRunning(true);
        const data = await act('apex', () => api.runApex(org.target, code));
        setRunning(false);
        if (data) setOutput(JSON.stringify(data, null, 2));
      }}>
        {running ? <Spinner label="Running…" /> : 'Run Apex'}
      </button>
      {output && <pre className="output">{output}</pre>}
    </section>
  );
}

function downloadCsv(target: string, result: QueryResult, filename?: string) {
  const url = URL.createObjectURL(
    new Blob([recordsToCsv(result.records)], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename ?? `orgdesk-${target}-query.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function LimitsPanel({ org, act }: { org: Org; act: Act }) {
  const [limits, setLimits] = useState<OrgLimit[] | null>(null);
  const [running, setRunning] = useState(false);
  useEffect(() => { setLimits(null); }, [org.target]);
  return (
    <div className="subpanel">
      <div className="row">
        <h3>Org limits</h3>
        <button disabled={running} onClick={async () => {
          setRunning(true);
          const data = await act('limits', () => api.orgLimits(org.target));
          setRunning(false);
          if (data) setLimits(data);
        }}>
          {running ? <Spinner label="Loading…" /> : limits ? 'Refresh limits' : 'Load org limits'}
        </button>
      </div>
      {limits && (
        <div className="limits">
          {limits.map((limit) => {
            const used = limit.max > 0 ? Math.min(100, ((limit.max - limit.remaining) / limit.max) * 100) : 0;
            return (
              <div key={limit.name} className="limit-row">
                <span className="limit-name">{limit.name}</span>
                <span className="limit-bar" aria-hidden>
                  <span className={used > 90 ? 'fill bad' : used > 70 ? 'fill warn' : 'fill'}
                    style={{ width: `${used}%` }} />
                </span>
                <span className="muted small">
                  {limit.remaining.toLocaleString()} / {limit.max.toLocaleString()} left
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function RenameAlias({ org, busy, onRename }: {
  org: Org; busy: boolean; onRename: (alias: string) => Promise<void>;
}) {
  const [alias, setAlias] = useState('');
  return (
    <div className="subpanel">
      <h3>Rename alias</h3>
      <div className="row">
        <input placeholder={org.alias ?? 'New alias'} value={alias}
          onChange={(e) => setAlias(e.target.value)} aria-label="New alias" />
        <button disabled={busy || !alias.trim() || alias.trim() === org.alias}
          onClick={() => void onRename(alias.trim())}>
          Rename
        </button>
      </div>
      <p className="muted small">Runs <code>sf alias set</code>; your sign-in is untouched.</p>
    </div>
  );
}

function TestsPanel({ org, act }: { org: Org; act: Act }) {
  const [classNames, setClassNames] = useState('');
  const [coverage, setCoverage] = useState(true);
  const [result, setResult] = useState<ApexTestResult | null>(null);
  const [running, setRunning] = useState(false);
  const summary = result?.summary ?? {};
  return (
    <section className="card">
      <label htmlFor="test-classes">Apex test classes in {org.target} (optional)</label>
      <input id="test-classes" placeholder="AccountServiceTest, OrderTriggerTest — leave empty for all local tests"
        value={classNames} onChange={(e) => setClassNames(e.target.value)} />
      <label className="check">
        <input type="checkbox" checked={coverage}
          onChange={(e) => setCoverage(e.target.checked)} />
        Include code coverage
      </label>
      <button className="primary" disabled={running} onClick={async () => {
        setRunning(true);
        const data = await act('tests', () => api.runTests(org.target, classNames, coverage));
        setRunning(false);
        if (data) setResult(data);
      }}>
        {running ? 'Running tests… (can take a few minutes)' : 'Run Apex tests'}
      </button>
      {result && (
        <>
          <div className="badges">
            <span className="badge">{String(summary.outcome ?? 'Finished')}</span>
            <span className="badge">{String(summary.passing ?? 0)} passed</span>
            <span className="badge">{String(summary.failing ?? 0)} failed</span>
            {summary.orgWideCoverage !== undefined &&
              <span className="badge">Org coverage {String(summary.orgWideCoverage)}</span>}
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Class</th><th>Method</th><th>Outcome</th><th>Message</th></tr></thead>
              <tbody>
                {result.tests.map((t, i) => {
                  const cls = t.ApexClass as { Name?: string } | undefined;
                  return (
                    <tr key={i}>
                      <td>{cls?.Name ?? String(t.ApexClassId ?? '')}</td>
                      <td>{String(t.MethodName ?? '')}</td>
                      <td className={t.Outcome === 'Pass' ? 'ok-text' : 'bad-text'}>
                        {String(t.Outcome ?? '')}
                      </td>
                      <td>{String(t.Message ?? '')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function LogsPanel({ org, act }: { org: Org; act: Act }) {
  const [logs, setLogs] = useState<DebugLog[] | null>(null);
  const [body, setBody] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  return (
    <section className="card">
      <div className="row">
        <h3>Debug logs in {org.target}</h3>
        <button className="primary" disabled={running} onClick={async () => {
          setRunning(true);
          const data = await act('logs', () => api.listLogs(org.target));
          setRunning(false);
          if (data) { setLogs(data); setBody(null); }
        }}>
          {running ? <Spinner label="Loading…" /> : logs ? 'Refresh logs' : 'Load debug logs'}
        </button>
      </div>
      {logs && logs.length === 0 && (
        <p className="muted">No debug logs found. Logs appear after Apex runs with a debug level set for your user.</p>
      )}
      {logs && logs.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Started</th><th>Operation</th><th>Status</th><th>Size</th><th /></tr></thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id}>
                  <td>{log.startTime ?? log.id}</td>
                  <td>{log.operation ?? ''}</td>
                  <td>{log.status ?? ''}</td>
                  <td>{log.logLength ? `${Math.round(log.logLength / 1024)} KB` : ''}</td>
                  <td>
                    <button disabled={running} onClick={async () => {
                      setRunning(true);
                      const data = await act('log', () => api.getLog(org.target, log.id));
                      setRunning(false);
                      if (data) setBody(data);
                    }}>View</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {body && <pre className="output">{body}</pre>}
    </section>
  );
}

function DeployPanel({ org, act }: { org: Org; act: Act }) {
  const [projectDir, setProjectDir] = useState('');
  const [sourceDir, setSourceDir] = useState('force-app');
  const [metadata, setMetadata] = useState('');
  const [testLevel, setTestLevel] = useState<TestLevel>('RunLocalTests');
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const production = isProduction(org);

  async function run(kind: 'validate' | 'deploy' | 'retrieve') {
    if (kind === 'deploy' && !window.confirm(
      `Deploy to ${org.target}${production ? ' — this is a PRODUCTION org' : ''}?`)) return;
    if (kind === 'retrieve' && !window.confirm(
      `Retrieve from ${org.target} into ${projectDir}? Local files may be overwritten.`)) return;
    setRunning(kind);
    const data = kind === 'retrieve'
      ? await act('retrieve', () => api.retrieve(org.target, { projectDir, sourceDir, metadata }),
          `Retrieved from ${org.target}.`)
      : await act(kind, () => api.deploy(org.target, {
          projectDir, sourceDir, metadata, testLevel, dryRun: kind === 'validate',
        }), kind === 'validate' ? 'Validation finished.' : `Deployed to ${org.target}.`);
    setRunning(null);
    if (data) setResult(data);
  }

  return (
    <section className="card">
      {production && (
        <div className="banner error">
          {org.target} is a production org — deploy here changes real users' metadata.
          Validate first.
        </div>
      )}
      <label htmlFor="project-dir">Salesforce project folder</label>
      <div className="row">
        <input id="project-dir" placeholder="/path/to/your/sfdx-project" value={projectDir}
          onChange={(e) => setProjectDir(e.target.value)} />
        <button onClick={async () => {
          const folder = await api.chooseFolder();
          if (folder) setProjectDir(folder);
        }}>Choose folder…</button>
      </div>
      <label htmlFor="source-dir">Source folder (inside the project)</label>
      <input id="source-dir" value={sourceDir} onChange={(e) => setSourceDir(e.target.value)} />
      <label htmlFor="metadata">Or specific metadata (optional, overrides source folder)</label>
      <input id="metadata" placeholder="ApexClass:MyClass,CustomObject:Account"
        value={metadata} onChange={(e) => setMetadata(e.target.value)} />
      <label htmlFor="test-level">Test level for deploy</label>
      <select id="test-level" value={testLevel}
        onChange={(e) => setTestLevel(e.target.value as TestLevel)}>
        <option value="NoTestRun">NoTestRun</option>
        <option value="RunLocalTests">RunLocalTests</option>
        <option value="RunAllTestsInOrg">RunAllTestsInOrg</option>
        <option value="RunSpecifiedTests">RunSpecifiedTests</option>
      </select>
      <div className="row">
        <button disabled={running !== null || !projectDir.trim()}
          onClick={() => void run('validate')}>
          {running === 'validate' ? <Spinner label="Validating…" /> : 'Validate (dry run)'}
        </button>
        <button className="primary" disabled={running !== null || !projectDir.trim()}
          onClick={() => void run('deploy')}>
          {running === 'deploy' ? <Spinner label="Deploying…" /> : `Deploy to ${org.target}`}
        </button>
        <button disabled={running !== null || !projectDir.trim()}
          onClick={() => void run('retrieve')}>
          {running === 'retrieve' ? <Spinner label="Retrieving…" /> : `Retrieve from ${org.target}`}
        </button>
      </div>
      <p className="muted small">
        Runs <code>sf project deploy start</code> / <code>sf project retrieve start</code> inside
        your project folder. Exact commands are in the command log.
      </p>
      {result && <pre className="output">{JSON.stringify(result, null, 2)}</pre>}
    </section>
  );
}


const PAYPAL_URL = 'https://paypal.me/sahildholpuria1';
const UPI_ID = 'sahildholpuria@ptyes';

function DonateDialog({ onClose }: { onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Support OrgDesk">
      <div className="dialog donate-dialog">
        <div className="donate-heart" aria-hidden>♥</div>
        <h2>Support OrgDesk</h2>
        <p className="muted">
          OrgDesk is a free, open-source community project for the Salesforce
          community, built and maintained in spare time. If it saved you from
          the terminal, a small donation keeps it going — any amount helps,
          and thank you either way for using it.
        </p>
        <button className="primary wide" onClick={() => void api.openExternal(PAYPAL_URL)}>
          Donate with PayPal
        </button>
        <p className="muted small donate-or">or, in India, pay with any UPI app:</p>
        <div className="upi-row">
          <code>{UPI_ID}</code>
          <button onClick={async () => {
            try {
              await navigator.clipboard.writeText(UPI_ID);
              setCopied(true);
            } catch { setCopied(false); }
          }}>
            {copied ? 'Copied ✓' : 'Copy UPI ID'}
          </button>
        </div>
        <div className="row end">
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- v0.4.0 panels: Schema, Users, Jobs, Packages, Import &
   Export, GraphQL, Sandboxes, Code Analyzer, Backup. Same SLDS
   cards/tables/buttons as the existing tabs. ---------- */

function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'object') {
    const name = (v as { Name?: unknown }).Name;
    return typeof name === 'string' ? name : JSON.stringify(v);
  }
  return String(v);
}

function RecordsTable({ records, columns }: {
  records: Record<string, unknown>[]; columns?: string[];
}) {
  const cols = columns ?? (records[0] ? Object.keys(records[0]) : []);
  if (!records.length) return <p className="muted">No records returned.</p>;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {records.map((rec, i) => (
            <tr key={i}>{cols.map((c) => <td key={c}>{cellText(rec[c])}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SchemaPanel({ org, act }: { org: Org; act: Act }) {
  const [objects, setObjects] = useState<string[] | null>(null);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<SchemaObject | null>(null);
  const [running, setRunning] = useState(false);
  const load = useCallback(async () => {
    setRunning(true);
    const data = await act('objects', () => api.listObjects(org.target));
    setRunning(false);
    if (data) setObjects(data);
  }, [org.target]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  const shown = (objects ?? []).filter((o) =>
    o.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <section className="card">
      <div className="row">
        <h3>Schema in {org.target}</h3>
        <button disabled={running} onClick={() => void load()}>
          {running ? <Spinner label="Loading…" /> : 'Refresh objects'}
        </button>
        {objects && <span className="muted">{objects.length} object(s)</span>}
      </div>
      <input placeholder="Search objects… e.g. Account" value={search}
        onChange={(e) => setSearch(e.target.value)} aria-label="Search objects" />
      <div className="object-list" role="listbox" aria-label="Objects">
        {shown.slice(0, 200).map((name) => (
          <button key={name} className={selected?.name === name ? 'active' : ''}
            disabled={running} onClick={async () => {
              setRunning(true);
              const data = await act('describe', () => api.describeObject(org.target, name));
              setRunning(false);
              if (data) setSelected(data);
            }}>
            {name}
          </button>
        ))}
        {objects && shown.length === 0 && <p className="muted pad">No object matches.</p>}
      </div>
      {selected && (
        <>
          <h3>{selected.name}{selected.label ? ` — ${selected.label}` : ''}
            <span className="muted small"> · {selected.fields.length} field(s)</span>
          </h3>
          <div className="table-wrap">
            <table>
              <thead><tr>
                <th>Field</th><th>Label</th><th>Type</th><th>Required</th><th>References</th>
              </tr></thead>
              <tbody>
                {selected.fields.map((f) => (
                  <tr key={f.name}>
                    <td><code>{f.name}</code></td><td>{f.label ?? ''}</td>
                    <td>{f.type ?? ''}</td><td>{f.required ? 'Yes' : ''}</td>
                    <td>{f.referenceTo ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function UsersPanel({ org, act }: { org: Org; act: Act }) {
  const [result, setResult] = useState<QueryResult | null>(null);
  const [filter, setFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [search, setSearch] = useState('');
  const [running, setRunning] = useState(false);
  const load = useCallback(async () => {
    setRunning(true);
    const data = await act('users', () => api.listUsers(org.target));
    setRunning(false);
    if (data) setResult(data);
  }, [org.target]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  const records = (result?.records ?? []).filter((r) =>
    (filter === 'all' || r.IsActive === (filter === 'active')) &&
    JSON.stringify(r).toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <section className="card">
      <div className="row">
        <h3>Users in {org.target}</h3>
        <button disabled={running} onClick={() => void load()}>
          {running ? <Spinner label="Loading…" /> : 'Refresh users'}
        </button>
        {result && <span className="muted">{records.length} of {result.totalSize} user(s) · read-only</span>}
      </div>
      <div className="row">
        <input placeholder="Search name, username, profile…" value={search}
          onChange={(e) => setSearch(e.target.value)} aria-label="Search users" />
        <select value={filter} aria-label="Active filter"
          onChange={(e) => setFilter(e.target.value as typeof filter)}>
          <option value="all">All users</option>
          <option value="active">Active only</option>
          <option value="inactive">Inactive only</option>
        </select>
      </div>
      {result && (
        <RecordsTable records={records}
          columns={['Name', 'Username', 'Email', 'Profile', 'UserRole', 'IsActive', 'LastLoginDate']} />
      )}
    </section>
  );
}

function JobsPanel({ org, act }: { org: Org; act: Act }) {
  const [jobs, setJobs] = useState<JobsResult | null>(null);
  const [running, setRunning] = useState(false);
  const load = useCallback(async () => {
    setRunning(true);
    const data = await act('jobs', () => api.listJobs(org.target));
    setRunning(false);
    if (data) setJobs(data);
  }, [org.target]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  return (
    <section className="card">
      <div className="row">
        <h3>Jobs in {org.target}</h3>
        <button disabled={running} onClick={() => void load()}>
          {running ? <Spinner label="Loading…" /> : 'Refresh jobs'}
        </button>
      </div>
      {jobs && (
        <>
          <h3>Scheduled jobs</h3>
          <RecordsTable records={jobs.scheduledJobs}
            columns={['CronJobDetail', 'State', 'NextFireTime', 'PreviousFireTime']} />
          <h3>Recent async Apex jobs</h3>
          <RecordsTable records={jobs.asyncJobs}
            columns={['JobType', 'Status', 'ExtendedStatus', 'CreatedDate', 'CompletedDate', 'NumberOfErrors']} />
        </>
      )}
    </section>
  );
}

function PackagesPanel({ org, act }: { org: Org; act: Act }) {
  const [packages, setPackages] = useState<InstalledPackage[] | null>(null);
  const [running, setRunning] = useState(false);
  const load = useCallback(async () => {
    setRunning(true);
    const data = await act('packages', () => api.listPackages(org.target));
    setRunning(false);
    if (data) setPackages(data);
  }, [org.target]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  return (
    <section className="card">
      <div className="row">
        <h3>Installed packages in {org.target}</h3>
        <button disabled={running} onClick={() => void load()}>
          {running ? <Spinner label="Loading…" /> : 'Refresh packages'}
        </button>
        {packages && <span className="muted">{packages.length} package(s)</span>}
      </div>
      {packages && (
        <RecordsTable
          records={packages as unknown as Record<string, unknown>[]}
          columns={['name', 'namespace', 'version']} />
      )}
    </section>
  );
}

function ImportExportPanel({ org, act }: { org: Org; act: Act }) {
  const [exportObject, setExportObject] = useState('Account');
  const [exportFields, setExportFields] = useState('Id, Name');
  const [importObject, setImportObject] = useState('Account');
  const [externalId, setExternalId] = useState('Id');
  const [csvName, setCsvName] = useState('');
  const [csvText, setCsvText] = useState('');
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const production = isProduction(org);
  const rowCount = csvText ? Math.max(0, csvText.trim().split(/\r?\n/).length - 1) : 0;

  async function doExport() {
    const fields = exportFields.split(',').map((f) => f.trim()).filter(Boolean);
    const bad = validateApiName(exportObject) ??
      fields.map((f) => validateApiName(f, 'Field name')).find(Boolean) ??
      (fields.length ? null : 'Enter at least one field.');
    if (bad) { window.alert(bad); return; }
    setRunning('export');
    const soql = `SELECT ${fields.join(', ')} FROM ${exportObject.trim()} LIMIT 2000`;
    const data = await act('export', () => api.query(org.target, soql));
    setRunning(null);
    if (data) {
      if (data.records.length) downloadCsv(org.target, data, `${exportObject.trim()}.csv`);
      setResult({ exported: data.records.length, object: exportObject.trim() });
    }
  }

  async function doImport() {
    const bad = validateApiName(importObject) ??
      validateApiName(externalId || 'Id', 'External ID field');
    if (bad) { window.alert(bad); return; }
    if (!window.confirm(
      `Upsert ${rowCount} row(s) from ${csvName} into ${importObject.trim()} ` +
      `in ${org.target}${production ? ' — this is a PRODUCTION org' : ''}?\n\n` +
      `Rows are matched on ${externalId || 'Id'}; existing records will be updated.`)) return;
    setRunning('import');
    const data = await act('import',
      () => api.importCsv(org.target, importObject.trim(), externalId.trim() || 'Id', csvText),
      `Import finished for ${importObject.trim()}.`);
    setRunning(null);
    if (data) setResult(data);
  }

  return (
    <section className="card">
      {production && (
        <div className="banner error">
          {org.target} is a production org — imports here change real data.
        </div>
      )}
      <h3>Export to CSV</h3>
      <label htmlFor="export-object">Object</label>
      <input id="export-object" value={exportObject}
        onChange={(e) => setExportObject(e.target.value)} />
      <label htmlFor="export-fields">Fields (comma separated, max 2000 rows)</label>
      <input id="export-fields" value={exportFields}
        onChange={(e) => setExportFields(e.target.value)} />
      <div className="row">
        <button className="primary" disabled={running !== null}
          onClick={() => void doExport()}>
          {running === 'export' ? <Spinner label="Exporting…" /> : 'Export CSV'}
        </button>
      </div>
      <div className="subpanel">
        <h3>Import CSV (upsert)</h3>
        <label htmlFor="import-object">Object</label>
        <input id="import-object" value={importObject}
          onChange={(e) => setImportObject(e.target.value)} />
        <label htmlFor="external-id">External ID field (match rows on this)</label>
        <input id="external-id" value={externalId}
          onChange={(e) => setExternalId(e.target.value)} />
        <label htmlFor="import-file">CSV file with a header row</label>
        <input id="import-file" type="file" accept=".csv,text/csv"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setCsvName(file.name);
            setCsvText(await file.text());
          }} />
        {csvName && <p className="muted small">{csvName} · {rowCount} data row(s)</p>}
        <div className="row">
          <button className="primary" disabled={running !== null || !csvText}
            onClick={() => void doImport()}>
            {running === 'import'
              ? <Spinner label="Importing… (Bulk API)" />
              : `Import into ${org.target}`}
          </button>
        </div>
        <p className="muted small">
          Runs <code>sf data upsert bulk</code>. You will be asked to confirm first.
        </p>
      </div>
      {result && <pre className="output">{JSON.stringify(result, null, 2)}</pre>}
    </section>
  );
}

const GRAPHQL_SAMPLE = `query {
  uiapi {
    query {
      Account(first: 5) {
        edges {
          node {
            Id
            Name { value }
          }
        }
      }
    }
  }
}`;

function GraphqlPanel({ org, act }: { org: Org; act: Act }) {
  const [queryText, setQueryText] = useState(GRAPHQL_SAMPLE);
  const [output, setOutput] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  return (
    <section className="card">
      <label htmlFor="graphql">GraphQL against {org.target}</label>
      <textarea id="graphql" rows={12} value={queryText}
        onChange={(e) => setQueryText(e.target.value)} />
      <div className="row">
        <button className="primary" disabled={running || !queryText.trim()}
          onClick={async () => {
            if (/\bmutation\b/.test(queryText) && !window.confirm(
              `This is a GraphQL mutation — it will change data in ${org.target}` +
              `${isProduction(org) ? ' (PRODUCTION)' : ''}. Run it?`)) return;
            setRunning(true);
            const data = await act('graphql', () => api.graphql(org.target, queryText));
            setRunning(false);
            if (data) setOutput(JSON.stringify(data, null, 2));
          }}>
          {running ? <Spinner label="Running…" /> : 'Run GraphQL'}
        </button>
        <span className="muted small">Runs <code>sf api request graphql</code></span>
      </div>
      {output && <pre className="output">{output}</pre>}
    </section>
  );
}

function SandboxesPanel({ org, orgs, act }: { org: Org; orgs: Org[]; act: Act }) {
  const [result, setResult] = useState<QueryResult | null>(null);
  const [name, setName] = useState('');
  const [licenseType, setLicenseType] = useState<SandboxLicenseType>('Developer');
  const [deleteTarget, setDeleteTarget] = useState('');
  const [output, setOutput] = useState<string | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const load = useCallback(async () => {
    setRunning('list');
    const data = await act('sandboxes', () => api.listSandboxes(org.target));
    setRunning(null);
    if (data) setResult(data);
  }, [org.target]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);

  return (
    <section className="card">
      <p className="muted small">
        Sandboxes belong to a production org — select your production / Dev Hub
        org on the left, then list, create or delete its sandboxes here.
        Currently selected: <strong>{org.target}</strong>
        {org.isSandbox ? ' (this is a sandbox, so the list will probably be empty)' : ''}
      </p>
      <div className="row">
        <h3>Sandboxes of {org.target}</h3>
        <button disabled={running !== null} onClick={() => void load()}>
          {running === 'list' ? <Spinner label="Loading…" /> : 'Refresh sandboxes'}
        </button>
      </div>
      {result && (
        <RecordsTable records={result.records}
          columns={['SandboxName', 'LicenseType', 'Status', 'CreatedDate']} />
      )}
      <div className="subpanel">
        <h3>Create sandbox</h3>
        <label htmlFor="sandbox-name">Name (alphanumeric, max 10 characters)</label>
        <input id="sandbox-name" placeholder="QADev" value={name}
          onChange={(e) => setName(e.target.value)} />
        <label htmlFor="sandbox-license">License type</label>
        <select id="sandbox-license" value={licenseType}
          onChange={(e) => setLicenseType(e.target.value as SandboxLicenseType)}>
          <option value="Developer">Developer</option>
          <option value="Developer_Pro">Developer Pro</option>
          <option value="Partial">Partial</option>
          <option value="Full">Full</option>
        </select>
        <div className="row">
          <button className="primary" disabled={running !== null || !name.trim()}
            onClick={async () => {
              const bad = validateSandboxName(name);
              if (bad) { window.alert(bad); return; }
              if (!window.confirm(
                `Create ${licenseType} sandbox "${name.trim()}" from ${org.target}?\n\n` +
                'This uses one of your sandbox licenses and can take a while ' +
                'to finish copying.')) return;
              setRunning('create');
              const data = await act('create-sandbox',
                () => api.createSandbox(org.target, name.trim(), licenseType),
                `Sandbox ${name.trim()} creation started.`);
              setRunning(null);
              if (data) setOutput(JSON.stringify(data, null, 2));
            }}>
            {running === 'create' ? <Spinner label="Starting…" /> : 'Create sandbox'}
          </button>
        </div>
      </div>
      <div className="subpanel">
        <h3>Delete sandbox</h3>
        <p className="muted small">
          Deleting needs the sandbox's own alias or username from your org list
          (that is how the Salesforce CLI identifies it).
        </p>
        <label htmlFor="sandbox-delete">Sandbox alias / username</label>
        <div className="row">
          <input id="sandbox-delete" placeholder="e.g. QA-Dev" value={deleteTarget}
            onChange={(e) => setDeleteTarget(e.target.value)} />
          <select aria-label="Pick a sandbox org" value=""
            onChange={(e) => setDeleteTarget(e.target.value)}>
            <option value="">Pick from org list…</option>
            {orgs.filter((o) => o.isSandbox).map((o) => (
              <option key={o.username} value={o.target}>{o.target}</option>
            ))}
          </select>
        </div>
        <div className="row">
          <button className="danger" disabled={running !== null || !deleteTarget.trim()}
            onClick={async () => {
              if (!window.confirm(
                `Delete sandbox "${deleteTarget.trim()}" permanently?\n\n` +
                'All its data and metadata will be lost. This cannot be undone.')) return;
              setRunning('delete');
              const data = await act('delete-sandbox',
                () => api.deleteSandbox(deleteTarget.trim()),
                `Sandbox ${deleteTarget.trim()} deleted.`);
              setRunning(null);
              if (data) { setOutput(JSON.stringify(data, null, 2)); void load(); }
            }}>
            {running === 'delete' ? <Spinner label="Deleting…" /> : 'Delete sandbox'}
          </button>
        </div>
      </div>
      {output && <pre className="output">{output}</pre>}
    </section>
  );
}

function CodeAnalyzerPanel({ act }: { act: Act }) {
  const [projectDir, setProjectDir] = useState('');
  const [targetPath, setTargetPath] = useState('force-app');
  const [result, setResult] = useState<CodeAnalyzerResult | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  return (
    <section className="card">
      <h3>Salesforce Code Analyzer</h3>
      <p className="muted small">
        Scans your local project code (Apex, LWC, flows) with Salesforce's
        Code Analyzer plugin. Some engines also need Java 11+ installed.
      </p>
      <label htmlFor="analyzer-dir">Salesforce project folder</label>
      <div className="row">
        <input id="analyzer-dir" placeholder="/path/to/your/sfdx-project"
          value={projectDir} onChange={(e) => setProjectDir(e.target.value)} />
        <button onClick={async () => {
          const folder = await api.chooseFolder();
          if (folder) setProjectDir(folder);
        }}>Choose folder…</button>
      </div>
      <label htmlFor="analyzer-target">Path to scan (inside the project)</label>
      <input id="analyzer-target" value={targetPath}
        onChange={(e) => setTargetPath(e.target.value)} />
      <div className="row">
        <button className="primary" disabled={running !== null || !projectDir.trim()}
          onClick={async () => {
            setRunning('run');
            const data = await act('analyzer',
              () => api.runCodeAnalyzer(projectDir, targetPath.trim() || 'force-app'));
            setRunning(null);
            if (data) setResult(data);
          }}>
          {running === 'run' ? <Spinner label="Scanning… (can take minutes)" /> : 'Run Code Analyzer'}
        </button>
        <button disabled={running !== null} onClick={async () => {
          if (!window.confirm(
            'Install the Salesforce Code Analyzer plugin?\n\n' +
            'Runs: sf plugins install @salesforce/plugin-code-analyzer')) return;
          setRunning('install');
          await act('analyzer-install', () => api.installCodeAnalyzer(),
            'Code Analyzer plugin installed. Run the scan again.');
          setRunning(null);
        }}>
          {running === 'install'
            ? <Spinner label="Installing plugin…" />
            : 'Install Code Analyzer plugin'}
        </button>
      </div>
      {result && (
        <>
          <p className="muted">{result.summary}</p>
          <RecordsTable
            records={result.violations as unknown as Record<string, unknown>[]}
            columns={['severity', 'rule', 'engine', 'message', 'file', 'line']} />
        </>
      )}
    </section>
  );
}

function BackupPanel({ org, act }: { org: Org; act: Act }) {
  const [folder, setFolder] = useState('');
  const [objects, setObjects] = useState('Account, Contact, Opportunity, Lead, Case');
  const [includeMetadata, setIncludeMetadata] = useState(false);
  const [result, setResult] = useState<BackupResult | null>(null);
  const [running, setRunning] = useState(false);
  return (
    <section className="card">
      <h3>Backup {org.target}</h3>
      <p className="muted small">
        Writes one CSV per object (all fields, up to 2000 rows each) into a
        folder on this computer. Nothing is changed in the org.
      </p>
      <label htmlFor="backup-folder">Backup folder</label>
      <div className="row">
        <input id="backup-folder" placeholder="/path/to/backup-folder" value={folder}
          onChange={(e) => setFolder(e.target.value)} />
        <button onClick={async () => {
          const chosen = await api.chooseFolder();
          if (chosen) setFolder(chosen);
        }}>Choose folder…</button>
      </div>
      <label htmlFor="backup-objects">Objects (comma separated)</label>
      <input id="backup-objects" value={objects}
        onChange={(e) => setObjects(e.target.value)} />
      <label className="check">
        <input type="checkbox" checked={includeMetadata}
          onChange={(e) => setIncludeMetadata(e.target.checked)} />
        Also retrieve metadata (Apex classes, triggers, LWC) into this folder
      </label>
      <div className="row">
        <button className="primary" disabled={running || !folder.trim()}
          onClick={async () => {
            const names = objects.split(',').map((o) => o.trim()).filter(Boolean);
            const bad = names.map((n) => validateApiName(n)).find(Boolean) ??
              (names.length ? null : 'Enter at least one object.');
            if (bad) { window.alert(bad); return; }
            if (!window.confirm(
              `Back up ${names.join(', ')} from ${org.target} into ${folder}?\n\n` +
              'Existing CSV files with the same names will be overwritten.')) return;
            setRunning(true);
            const data = await act('backup',
              () => api.backup(org.target, folder, names, includeMetadata),
              `Backup of ${org.target} finished.`);
            setRunning(false);
            if (data) setResult(data);
          }}>
          {running ? <Spinner label="Backing up…" /> : `Back up ${org.target}`}
        </button>
      </div>
      {result && (
        <>
          {result.files.length > 0 && (
            <ul className="file-list">
              {result.files.map((f) => <li key={f}><code>{f}</code></li>)}
            </ul>
          )}
          {result.metadataRetrieved && <p className="muted">Metadata retrieved into the folder.</p>}
          {result.errors.map((e) => <div key={e} className="banner error">{e}</div>)}
        </>
      )}
    </section>
  );
}

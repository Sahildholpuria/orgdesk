import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  commands, isProduction, previewCommand, validateAlias, validateInstanceUrl,
} from '../shared/sfCore';
import type {
  ActionResult, ApexTestResult, CliStatus, CommandLogEntry, DebugLog, LoginKind,
  Org, OrgLimit, QueryResult, TestLevel,
} from '../shared/types';
import { fallbackApi } from './fallbackApi';

const api = window.orgdesk ?? fallbackApi;
const KIND_LABEL: Record<Org['kind'], string> = {
  production: 'Production', sandbox: 'Sandbox', scratch: 'Scratch',
  devhub: 'Dev Hub', other: 'Org',
};

type View = 'connections' | 'overview' | 'soql' | 'apex' | 'tests' | 'logs' | 'deploy';

const GROUP_ORDER: { kind: Org['kind']; title: string }[] = [
  { kind: 'production', title: 'Production' },
  { kind: 'devhub', title: 'Developer orgs' },
  { kind: 'sandbox', title: 'Sandboxes' },
  { kind: 'scratch', title: 'Scratch orgs' },
  { kind: 'other', title: 'Other orgs' },
];

const KIND_GLYPH: Record<Org['kind'], string> = {
  production: '▦', sandbox: '⧉', devhub: '</>', scratch: '✦', other: '☁',
};

function OrgIcon({ org }: { org: Org }) {
  return (
    <span className={`org-icon ${org.kind}`} aria-hidden>
      {KIND_GLYPH[org.kind]}
    </span>
  );
}

function domainOf(org: Org): string {
  const url = org.instanceUrl ?? org.loginUrl ?? '';
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '') || org.edition || '';
}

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

  const [view, setView] = useState<View>('connections');
  const [filter, setFilter] = useState<'all' | Org['kind']>('all');
  const [grouped, setGrouped] = useState(true);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  const visible = filtered.filter((o) => filter === 'all' || o.kind === filter);
  const countOf = (kind: Org['kind']) => orgs.filter((o) => o.kind === kind).length;

  const openOrg = (o: Org) => void act('open', () => api.openOrg(o.target),
    `Opening ${o.target} in your browser…`);
  const makeDefault = (o: Org, devHub: boolean) => void applyOrgList(
    devHub ? 'devhub' : 'default', () => api.setDefault(o.target, devHub),
    devHub ? `${o.target} is now your default Dev Hub.`
      : `${o.target} is now your default org.`);
  const logoutOrg = (o: Org) => {
    if (window.confirm(
      `Log out of ${o.target} (${o.username})?\n\n` +
      'This removes the CLI sign-in from this computer. ' +
      'You can add the org again any time.')) {
      void applyOrgList('logout', () => api.logout(o.target),
        `Logged out of ${o.target}.`);
    }
  };

  const nav: { view: View; label: string; icon: string; badge?: number }[] = [
    { view: 'connections', label: 'Connections', icon: '☁', badge: orgs.length },
    { view: 'overview', label: 'Org Info', icon: 'ⓘ' },
    { view: 'soql', label: 'Query', icon: '▦' },
    { view: 'apex', label: 'Anonymous Apex', icon: '</>' },
    { view: 'tests', label: 'Apex Tests', icon: '⚗' },
    { view: 'logs', label: 'Debug Logs', icon: '☰' },
    { view: 'deploy', label: 'Deploy & Retrieve', icon: '⇅' },
  ];

  const orgRow = (o: Org) => {
    const active = org?.username === o.username;
    const status = o.connectedStatus ?? 'Connected';
    const okStatus = /connected|active/i.test(status);
    return (
      <div key={o.username} className={`conn-row ${active ? 'active' : ''}`}
        onClick={() => setSelected(o.target)}>
        <span className="conn-check">
          <input type="checkbox" checked={active} aria-label={`Select ${o.target}`}
            onChange={() => setSelected(o.target)}
            onClick={(e) => e.stopPropagation()} />
        </span>
        <span className="conn-name">
          <OrgIcon org={o} />
          <span className="conn-name-text">
            <strong>
              {o.alias ?? o.username}
              {active && <span className="pill active-pill">Active</span>}
              {(o.isDevHub || o.isDefaultDevHub) && <span className="pill devhub-pill">Dev Hub</span>}
              {o.isDefault && <span className="pill default-pill">Default</span>}
            </strong>
            <small>{o.username}</small>
          </span>
        </span>
        <span className="conn-type">
          <span>{KIND_LABEL[o.kind]}{o.kind === 'sandbox' ? '' : o.kind === 'devhub' ? ' org' : ''}</span>
          <small>{domainOf(o)}</small>
        </span>
        <span className="conn-status">
          <span className={`status-pill ${okStatus ? 'ok' : 'warn'}`}>● {status}</span>
        </span>
        <span className="conn-used muted">
          {o.isDefault ? 'Default org' : o.expirationDate ? `Expires ${o.expirationDate}` : '—'}
        </span>
        <span className="conn-actions" onClick={(e) => e.stopPropagation()}>
          <button className="icon-btn" title={`Open ${o.target} in browser`}
            aria-label={`Open ${o.target} in browser`} disabled={busy !== null}
            onClick={() => openOrg(o)}>↗</button>
          <span className="menu-wrap">
            <button className="icon-btn" title="More actions" aria-label={`More actions for ${o.target}`}
              onClick={() => setMenuFor(menuFor === o.username ? null : o.username)}>•••</button>
            {menuFor === o.username && (
              <span className="menu" role="menu">
                <button onClick={() => { setMenuFor(null); openOrg(o); }}>Open org</button>
                {!o.isDefault && (
                  <button onClick={() => { setMenuFor(null); makeDefault(o, false); }}>
                    Set as default</button>
                )}
                {!o.isDefaultDevHub && (
                  <button onClick={() => { setMenuFor(null); makeDefault(o, true); }}>
                    Set as Dev Hub</button>
                )}
                <button className="danger" onClick={() => { setMenuFor(null); logoutOrg(o); }}>
                  Log out</button>
              </span>
            )}
          </span>
        </span>
      </div>
    );
  };

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="active-label">Active connection</div>
        {org ? (
          <div className="active-card">
            <OrgIcon org={org} />
            <span className="active-card-text">
              <strong>{org.alias ?? org.username}</strong>
              <small><span className="green-dot" /> {org.connectedStatus ?? 'Connected'}</small>
            </span>
            <button className="icon-btn light" title="Open org in browser"
              aria-label="Open active org in browser" disabled={busy !== null}
              onClick={() => openOrg(org)}>↗</button>
            <button className="icon-btn light" title="Switch connection"
              aria-label="Switch connection" onClick={() => setView('connections')}>⇅</button>
          </div>
        ) : (
          <div className="active-card empty-card">
            <span className="active-card-text"><strong>No org yet</strong>
              <small>Add a connection to start</small></span>
          </div>
        )}

        <nav className="side-nav" aria-label="OrgDesk">
          {nav.map((item) => (
            <button key={item.view}
              className={`nav-item ${view === item.view ? 'active' : ''}`}
              onClick={() => setView(item.view)}>
              <span className="nav-icon" aria-hidden>{item.icon}</span>
              <span className="nav-label">{item.label}</span>
              {item.badge !== undefined && <span className="nav-badge">{item.badge}</span>}
            </button>
          ))}
        </nav>

        <footer className="sidebar-footer">
          <div className="settings-label">⚙ Settings</div>
          <div className="row nowrap">
            <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
              {theme === 'dark' ? '☀ Light' : '☾ Dark'}
            </button>
            <button className="donate" onClick={() => setShowDonate(true)}
              title="Support this project">♥ Support</button>
          </div>
          <div className={status?.found ? 'cli ok' : 'cli bad'}>
            {status === null
              ? <Spinner label="Checking Salesforce CLI…" />
              : status.found
                ? `● ${status.version ?? 'sf'}${status.mock ? ' (demo data)' : ''}`
                : '● Salesforce CLI not found'}
          </div>
          {!status?.found && status !== null && (
            <button className="link" onClick={() => void api.openExternal(
              'https://developer.salesforce.com/tools/salesforcecli')}>
              Install Salesforce CLI →
            </button>
          )}
          <button onClick={() => setShowLogs((v) => !v)}>
            Command log{logs.length ? ` (${logs.length})` : ''}
          </button>
        </footer>
      </aside>

      <main className="main" onClick={() => menuFor && setMenuFor(null)}>
        {error && <div className="banner error" role="alert">{error}</div>}
        {notice && <div className="banner ok">{notice}</div>}

        {view === 'connections' ? (
          <>
            <header className="page-header">
              <div>
                <h1>Connections</h1>
                <p className="muted">
                  {orgs.length} connection{orgs.length === 1 ? '' : 's'}
                  {org ? ` · Active: ${org.alias ?? org.username}` : ''}
                </p>
              </div>
              <div className="header-tools">
                <span className="search-pill">
                  <span aria-hidden>⌕</span>
                  <input placeholder="Search alias or username" value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    aria-label="Search alias or username" />
                </span>
                <button className="icon-btn circle" title="Refresh" aria-label="Refresh"
                  disabled={busy !== null} onClick={() => void refresh()}>
                  {busy === 'refresh' ? <Spinner /> : '↻'}
                </button>
                <button className="primary pill-btn" onClick={() => setShowAdd(true)}>
                  + Add connection
                </button>
              </div>
            </header>

            <div className="chips-row">
              <div className="chips" role="tablist" aria-label="Filter by type">
                <button className={filter === 'all' ? 'active' : ''}
                  onClick={() => setFilter('all')}>All <span>{orgs.length}</span></button>
                {countOf('production') > 0 && (
                  <button className={filter === 'production' ? 'active' : ''}
                    onClick={() => setFilter('production')}>
                    Production <span>{countOf('production')}</span></button>
                )}
                {countOf('devhub') > 0 && (
                  <button className={filter === 'devhub' ? 'active' : ''}
                    onClick={() => setFilter('devhub')}>
                    Developer <span>{countOf('devhub')}</span></button>
                )}
                {countOf('sandbox') > 0 && (
                  <button className={filter === 'sandbox' ? 'active' : ''}
                    onClick={() => setFilter('sandbox')}>
                    Sandboxes <span>{countOf('sandbox')}</span></button>
                )}
                {countOf('scratch') > 0 && (
                  <button className={filter === 'scratch' ? 'active' : ''}
                    onClick={() => setFilter('scratch')}>
                    Scratch <span>{countOf('scratch')}</span></button>
                )}
              </div>
              <select className="group-select" aria-label="Grouping"
                value={grouped ? 'grouped' : 'flat'}
                onChange={(e) => setGrouped(e.target.value === 'grouped')}>
                <option value="grouped">Group by type</option>
                <option value="flat">Flat list</option>
              </select>
            </div>

            {orgs.length === 0 ? (
              <section className="empty">
                <h2>Your Salesforce orgs, one window</h2>
                <p>
                  Add a production org, sandbox or My Domain and OrgDesk runs the
                  official <code>sf org login web</code> flow for you. You type your
                  password only on Salesforce's own login page — OrgDesk never sees
                  or stores it.
                </p>
                <button className="primary pill-btn" onClick={() => setShowAdd(true)}>
                  + Add your first connection</button>
              </section>
            ) : visible.length === 0 ? (
              <p className="muted pad">No connection matches that search/filter.</p>
            ) : (
              <section className="conn-table" aria-label="Connections">
                <div className="conn-head">
                  <span /><span>Name</span><span className="conn-type">Type</span>
                  <span className="conn-status">Status</span><span className="conn-used">Last used</span><span />
                </div>
                {grouped
                  ? GROUP_ORDER.map((g) => {
                      const rows = visible.filter((o) => o.kind === g.kind);
                      if (!rows.length) return null;
                      return (
                        <div key={g.kind}>
                          <div className="group-head">{g.title} <span>{rows.length}</span></div>
                          {rows.map(orgRow)}
                        </div>
                      );
                    })
                  : visible.map(orgRow)}
              </section>
            )}
          </>
        ) : !org ? (
          <section className="empty">
            <h2>No active connection</h2>
            <p>Add a connection first, then this section works against it.</p>
            <button className="primary pill-btn" onClick={() => setShowAdd(true)}>
              + Add connection</button>
          </section>
        ) : (
          <>
            <header className="page-header">
              <div>
                <h1>{nav.find((n) => n.view === view)?.label}</h1>
                <p className="muted">{org.alias ?? org.username} · {org.username}</p>
                <div className="badges">
                  <span className={`badge ${org.kind}`}>{KIND_LABEL[org.kind]}</span>
                  {org.isDefault && <span className="badge">Default org</span>}
                  {org.isDefaultDevHub && <span className="badge">Default Dev Hub</span>}
                  {org.connectedStatus && <span className="badge">{org.connectedStatus}</span>}
                  {org.expirationDate && <span className="badge">Expires {org.expirationDate}</span>}
                </div>
              </div>
              <div className="actions">
                <button className="primary pill-btn" disabled={busy !== null}
                  onClick={() => openOrg(org)}>Open org ↗</button>
                {!org.isDefault && (
                  <button className="pill-btn" disabled={busy !== null}
                    onClick={() => makeDefault(org, false)}>Set as default</button>
                )}
                {!org.isDefaultDevHub && (
                  <button className="pill-btn" disabled={busy !== null}
                    onClick={() => makeDefault(org, true)}>Set as Dev Hub</button>
                )}
                <button className="danger pill-btn" disabled={busy !== null}
                  onClick={() => logoutOrg(org)}>Log out</button>
              </div>
            </header>

            {view === 'overview' && (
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
            {view === 'soql' && <SoqlPanel org={org} act={act} />}
            {view === 'apex' && <ApexPanel org={org} act={act} />}
            {view === 'tests' && <TestsPanel org={org} act={act} />}
            {view === 'logs' && <LogsPanel org={org} act={act} />}
            {view === 'deploy' && <DeployPanel org={org} act={act} />}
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
            setNotice('Connection added. It is ready in the list.');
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
  const [kind, setKind] = useState<LoginKind>('production');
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

  const options: { value: LoginKind; title: string; sub: string }[] = [
    { value: 'production', title: 'Production or Developer Edition', sub: 'login.salesforce.com' },
    { value: 'sandbox', title: 'Sandbox', sub: 'test.salesforce.com' },
    { value: 'custom', title: 'My Domain URL', sub: 'For orgs that use their own sign-in address' },
  ];

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Add a connection">
      <div className="dialog">
        <h2>Add a connection</h2>
        <p className="muted">
          Your password goes only to Salesforce. OrgDesk never sees or stores it.
        </p>

        <label className="field-label">Where do you sign in?</label>
        <div className="radio-cards" role="radiogroup" aria-label="Where do you sign in?">
          {options.map((o) => (
            <button key={o.value} role="radio" aria-checked={kind === o.value}
              className={`radio-card ${kind === o.value ? 'selected' : ''}`}
              onClick={() => setKind(o.value)} disabled={waiting}>
              <span className="radio-dot" aria-hidden />
              <span>
                <strong>{o.title}</strong>
                <small>{o.sub}</small>
              </span>
            </button>
          ))}
        </div>

        {kind === 'custom' && (
          <>
            <label htmlFor="domain">My Domain URL</label>
            <input id="domain" placeholder="https://acme.my.salesforce.com"
              value={instanceUrl} onChange={(e) => setInstanceUrl(e.target.value)}
              disabled={waiting} />
          </>
        )}

        <label htmlFor="alias">Name this connection</label>
        <input id="alias" placeholder="e.g. acme-uat"
          value={alias} onChange={(e) => setAlias(e.target.value)} disabled={waiting} />
        <p className="muted small">This becomes the alias you can use in sf commands.</p>

        <label className="check">
          <input type="checkbox" checked={setDefault} disabled={waiting}
            onChange={(e) => setSetDefault(e.target.checked)} />
          Also make it the default org for sf in Terminal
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
            <button className="pill-btn" onClick={() => void api.cancelLogin()}>Cancel login</button>
          ) : (
            <button className="pill-btn" onClick={onClose}>Cancel</button>
          )}
          <button className="primary pill-btn" onClick={() => void submit()} disabled={waiting}>
            {waiting ? <Spinner label="Waiting…" /> : 'Continue in browser'}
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

function downloadCsv(target: string, result: QueryResult) {
  const columns = result.records[0] ? Object.keys(result.records[0]) : [];
  const esc = (v: unknown) => {
    const text = v === null || v === undefined ? ''
      : typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv = [columns.join(','),
    ...result.records.map((rec) => columns.map((c) => esc(rec[c])).join(','))].join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `orgdesk-${target}-query.csv`;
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

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  commands, isProduction, previewCommand, validateAlias, validateInstanceUrl,
} from '../shared/sfCore';
import type {
  ActionResult, CliStatus, CommandLogEntry, LoginKind, Org, QueryResult,
} from '../shared/types';
import { fallbackApi } from './fallbackApi';

const api = window.orgdesk ?? fallbackApi;
const KIND_LABEL: Record<Org['kind'], string> = {
  production: 'Production', sandbox: 'Sandbox', scratch: 'Scratch',
  devhub: 'Dev Hub', other: 'Org',
};

export default function App() {
  const [status, setStatus] = useState<CliStatus | null>(null);
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'overview' | 'soql' | 'apex'>('overview');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [logs, setLogs] = useState<CommandLogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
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

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden>☁</div>
          <div>
            <strong>OrgDesk</strong>
            <span>Salesforce CLI, with buttons</span>
          </div>
        </div>

        <button className="primary wide" onClick={() => setShowAdd(true)}>
          + Add org
        </button>
        <input
          className="search" placeholder="Search orgs…" value={search}
          onChange={(e) => setSearch(e.target.value)} aria-label="Search orgs"
        />

        <nav className="org-list" aria-label="Authenticated orgs">
          {filtered.map((o) => (
            <button
              key={o.username}
              className={`org-item ${org?.username === o.username ? 'active' : ''}`}
              onClick={() => setSelected(o.target)}
            >
              <span className={`dot ${o.kind}`} aria-hidden />
              <span className="org-item-text">
                <strong>{o.alias ?? o.username}</strong>
                <small>{KIND_LABEL[o.kind]}{o.isDefault ? ' · default' : ''}</small>
              </span>
            </button>
          ))}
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
              ? 'Checking Salesforce CLI…'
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
              {busy === 'refresh' ? 'Refreshing…' : '↻ Refresh'}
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
              {(['overview', 'soql', 'apex'] as const).map((t) => (
                <button key={t} role="tab" aria-selected={tab === t}
                  className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
                  {t === 'overview' ? 'Overview' : t === 'soql' ? 'SOQL query' : 'Anonymous Apex'}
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
                  {busy === 'display' ? 'Loading…' : 'Load full org details'}
                </button>
                {details && <pre className="output">{JSON.stringify(details, null, 2)}</pre>}
                <p className="muted small">
                  Access tokens are removed by OrgDesk before details are shown.
                </p>
              </section>
            )}

            {tab === 'soql' && <SoqlPanel org={org} act={act} />}
            {tab === 'apex' && <ApexPanel org={org} act={act} />}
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
  const [waiting, setWaiting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const req = { kind, alias, instanceUrl, setDefault, setDefaultDevHub };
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

        <div className="preview">
          <span>Will run</span>
          <code>{preview}</code>
        </div>
        {formError && <div className="banner error">{formError}</div>}
        {waiting && (
          <div className="banner ok">
            Waiting for you to finish signing in in the browser…
          </div>
        )}

        <div className="row end">
          {waiting ? (
            <button onClick={() => void api.cancelLogin()}>Cancel login</button>
          ) : (
            <button onClick={onClose}>Cancel</button>
          )}
          <button className="primary" onClick={() => void submit()} disabled={waiting}>
            {waiting ? 'Waiting…' : 'Sign in with browser'}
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
          {running ? 'Running…' : 'Run query'}
        </button>
        {result && <span className="muted">{result.totalSize} record(s)</span>}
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
        {running ? 'Running…' : 'Run Apex'}
      </button>
      {output && <pre className="output">{output}</pre>}
    </section>
  );
}

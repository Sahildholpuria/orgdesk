import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildMermaid, commands, isProduction, needsRelogin, parseFromObject,
  previewCommand, reloginRequest,
  recordsToCsv, validateAlias, validateApiName, validateInstanceUrl,
  validateSandboxName,
} from '../shared/sfCore';
import type {
  ActionResult, ApexTestResult, BackupHistoryEntry, BackupResult, CliStatus,
  CodeAnalyzerResult, CommandLogEntry, CompareResult, CopyCheck, DebugLog,
  HealthFinding, InstalledPackage, JobsResult, LoginKind, Org, OrgInsights,
  OrgLimit, QueryResult, RecordDetail, SandboxLicenseType, SchemaObject,
  ScratchEdition, TestLevel, UpdateInfo,
} from '../shared/types';
import { fallbackApi } from './fallbackApi';
import { version as APP_VERSION } from '../../package.json';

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

const TABS = [
  ['overview', 'Overview'], ['schema', 'Schema'], ['soql', 'SOQL'],
  ['graphql', 'GraphQL'], ['import', 'Import/Export'], ['users', 'Users'],
  ['jobs', 'Jobs'], ['packages', 'Packages'], ['sandboxes', 'Sandboxes'],
  ['apex', 'Anon Apex'], ['tests', 'Apex tests'], ['logs', 'Debug logs'],
  ['deploy', 'Deploy'], ['analyzer', 'Analyzer'],
  ['backup', 'Backup'],
] as const;
type Tab = typeof TABS[number][0];
const TAB_ICONS: Record<Tab, string> = {
  overview: 'home', schema: 'schema', soql: 'database', graphql: 'nodes',
  import: 'swap', users: 'users', jobs: 'clock', packages: 'box',
  sandboxes: 'layers', apex: 'code', tests: 'flask', logs: 'fileText',
  deploy: 'rocket', analyzer: 'scan', backup: 'archive',
};


/* Inline SVG icons — consistent 16px stroke style, no emoji in chrome */
const ICON_PATHS: Record<string, React.ReactNode> = {
  refresh: <><path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 3v4h-4"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  trash: <><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m3 0-1 13a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1L6 7"/><path d="M10 11v6M14 11v6"/></>,
  list: <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>,
  download: <><path d="M12 4v11m0 0 4-4m-4 4-4-4"/><path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2"/></>,
  upload: <><path d="M12 15V4m0 0 4 4m-4-4L8 8"/><path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2"/></>,
  gear: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/></>,
  heart: <path d="M12 20.5S4 15.5 4 9.8A4.6 4.6 0 0 1 12 6a4.6 4.6 0 0 1 8 3.8c0 5.7-8 10.7-8 10.7Z"/>,
  search: <><circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/></>,
  moon: <path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5Z"/>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.6 4.6l1.8 1.8M17.6 17.6l1.8 1.8M19.4 4.6l-1.8 1.8M6.4 17.6l-1.8 1.8"/></>,
  external: <><path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M19 13.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5.5"/></>,
  cloud: <path d="M7 18.5h10a4.5 4.5 0 0 0 .9-8.9A6 6 0 0 0 6.2 11 4 4 0 0 0 7 18.5Z"/>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></>,
  check: <path d="m4.5 12.5 5 5 10-11"/>,
  sidebar: <><rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M9.5 5v14"/></>,
  inbox: <><path d="M4 13.5 6.2 5.8A2 2 0 0 1 8.1 4.5h7.8a2 2 0 0 1 1.9 1.3L20 13.5V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/><path d="M4 13.5h5l1.2 2h3.6l1.2-2h5"/></>,
  fileText: <><path d="M7 3.5h7L19 8v12a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 20V5A1.5 1.5 0 0 1 7 3.5Z"/><path d="M14 3.5V8h5M8.5 13h7M8.5 16.5h7"/></>,
  briefcase: <><rect x="3.5" y="8" width="17" height="11" rx="2"/><path d="M9 8V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3.5 13h17"/></>,
  database: <><ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/><path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8"/></>,
  chevronLeft: <path d="m14 6-6 6 6 6"/>,
  chevronRight: <path d="m10 6 6 6-6 6"/>,
  chevrons: <path d="m8 9 4-4 4 4M8 15l4 4 4-4"/>,
  star: <path d="m12 3.6 2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8Z"/>,
  loginAs: <><circle cx="10" cy="8" r="3.5"/><path d="M4 20c.6-3.2 3-5 6-5 1.2 0 2.3.3 3.2.8M15.5 15.5H21m0 0-2.5-2.5m2.5 2.5-2.5 2.5"/></>,
  users: <><circle cx="9" cy="8.5" r="3.5"/><path d="M3 20c.6-3.2 2.9-5 6-5s5.4 1.8 6 5M16 5.6a3.5 3.5 0 0 1 0 5.9M17.8 15.3c1.7.7 2.8 2.3 3.2 4.7"/></>,
  ellipsis: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="2.6" />,
  home: <><path d="m4 11 8-7 8 7"/><path d="M6 9.5V20h12V9.5M10 20v-5h4v5"/></>,
  schema: <><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/><path d="M11 7.5h5a2 2 0 0 1 2 2V13M13 16.5H8a2 2 0 0 1-2-2V11"/></>,
  nodes: <><circle cx="6" cy="6" r="2.6"/><circle cx="18" cy="8" r="2.6"/><circle cx="9" cy="18" r="2.6"/><path d="m8.3 7 7.1.6M7.2 8.4l1 7M16.4 10.2l-5 5.6"/></>,
  swap: <><path d="M4 8h13m0 0-3.5-3.5M17 8l-3.5 3.5M20 16H7m0 0 3.5 3.5M7 16l3.5-3.5"/></>,
  clock: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></>,
  box: <><path d="m12 3.5 8 4.5v8l-8 4.5-8-4.5v-8Z"/><path d="m4 8 8 4.5L20 8M12 12.5v8"/></>,
  layers: <><path d="m12 4 9 4.5-9 4.5-9-4.5Z"/><path d="m3.5 13.5 8.5 4.2 8.5-4.2M3.5 17.5l8.5 4.2 8.5-4.2"/></>,
  code: <path d="m8.5 7-5 5 5 5M15.5 7l5 5-5 5M13.5 4.5l-3 15"/>,
  flask: <><path d="M10 3.5h4M10.5 3.5v5L5 18a2 2 0 0 0 1.8 3h10.4A2 2 0 0 0 19 18l-5.5-9.5v-5"/><path d="M7.5 14.5h9"/></>,
  rocket: <><path d="M12 15c5-3.5 6.5-8 6.5-11.5C15 3.5 10.5 5 7 10l-2.5 6L12 15Z"/><circle cx="14" cy="9" r="2"/><path d="M7 10c-2 .5-3.5 2-4 5 3-.5 4.5-2 5-4M12 15c-.5 2-2 3.5-5 4 .5-3 2-4.5 4-5"/></>,
  scan: <><path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="m9.5 15.5-1.8 1.8M14.8 9.2a3.6 3.6 0 1 0-5 5 3.6 3.6 0 0 0 5-5Z"/></>,
  archive: <><rect x="3.5" y="5" width="17" height="4.5" rx="1"/><path d="M5.5 9.5V19a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5M10 13.5h4"/></>,
};
function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"
      strokeLinejoin="round" aria-hidden focusable="false">
      {ICON_PATHS[name]}
    </svg>
  );
}

/* Sidebar org avatar: deterministic colour from alias/username hash,
   initials in a circle, status dot pinned to its corner. */
const AVATAR_GRADIENTS = [
  'linear-gradient(145deg,#1b96ff,#014486)', 'linear-gradient(145deg,#06a59a,#056764)',
  'linear-gradient(145deg,#7c5cff,#4b2eaa)', 'linear-gradient(145deg,#e8830c,#b85c00)',
  'linear-gradient(145deg,#d6457a,#9c2b57)', 'linear-gradient(145deg,#2e9e5b,#177245)',
  'linear-gradient(145deg,#0e8fb5,#075e7a)', 'linear-gradient(145deg,#5b7fb8,#33527f)',
];
function orgInitials(o: Org): string {
  const name = (o.alias ?? o.username.split('@')[0]).trim();
  const words = name.split(/[\s._-]+/).filter(Boolean);
  return ((words[0]?.[0] ?? '?') + (words[1]?.[0] ?? '')).toUpperCase();
}
function orgAvatarBg(o: Org): string {
  const key = (o.alias ?? '') + o.username;
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return AVATAR_GRADIENTS[h % AVATAR_GRADIENTS.length];
}
function OrgAvatar({ org: o }: { org: Org }) {
  const status = o.connectedStatus ?? '';
  const dotClass = status === 'Connected' ? 'ok'
    : /expired|not connected|failed/i.test(status) ? 'bad' : o.kind;
  return (
    <span className="org-avatar" aria-hidden style={{ background: orgAvatarBg(o) }}>
      <span className="org-avatar-initials">{orgInitials(o)}</span>
      <span className={`dot org-avatar-dot ${dotClass}`}
        title={status || KIND_LABEL[o.kind]} />
    </span>
  );
}

/** "2 days ago" for a Salesforce datetime; "Never" when empty. */
function relativeTime(value: unknown): string {
  if (!value) return 'Never';
  const t = new Date(String(value)).getTime();
  if (Number.isNaN(t)) return String(value);
  const secs = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (secs < 60) return 'Just now';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return mins === 1 ? '1 minute ago' : `${mins} minutes ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return days === 1 ? '1 day ago' : `${days} days ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return months === 1 ? '1 month ago' : `${months} months ago`;
  const years = Math.floor(days / 365);
  return years === 1 ? '1 year ago' : `${years} years ago`;
}

function Spinner({ label }: { label?: string }) {
  return (
    <span className="spinner-wrap" role="status" aria-label={label ?? 'Loading'}>
      <span className="slds-spinner" aria-hidden />
      {label && <span>{label}</span>}
    </span>
  );
}

/** Copy-to-clipboard button with a brief check-mark confirmation. */
function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="copy-btn" title={`Copy ${label}`}
      aria-label={`Copy ${label}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch { /* clipboard unavailable */ }
      }}>
      <Icon name={copied ? 'check' : 'copy'} size={13} />
    </button>
  );
}

/** Label + value field; long values truncate with tooltip, copy on demand. */
function Fact({ label, value, copy = false, mono = false }: {
  label: string; value?: string | null; copy?: boolean; mono?: boolean;
}) {
  const text = value?.trim() ? value : '—';
  return (
    <div className="fact">
      <dt>{label}</dt>
      <dd>
        <span className={mono ? 'fact-value mono' : 'fact-value'} title={text}>
          {text}
        </span>
        {copy && value?.trim() && <CopyButton value={value} label={label} />}
      </dd>
    </div>
  );
}

function EmptyState({ icon = 'inbox', title, text, compact = false }: {
  icon?: string; title: string; text?: string; compact?: boolean;
}) {
  return (
    <div className={compact ? 'empty-state compact' : 'empty-state'} role="status">
      <span className="empty-state-icon" aria-hidden><Icon name={icon} size={compact ? 18 : 22} /></span>
      <strong>{title}</strong>
      {text && <p>{text}</p>}
    </div>
  );
}

/** Shimmering placeholder rows while a panel loads. */
function Skeleton({ rows = 4, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div className="skeleton" role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-row" aria-hidden>
          <span style={{ width: `${88 - (i % 3) * 18}%` }} />
        </div>
      ))}
    </div>
  );
}


/* Apple HIG switch: on/off settings use a switch, not a checkbox.
   (Checkboxes stay for multi-select lists: records, logs, tabs.) */
function Toggle({ label, checked, onChange, disabled }: {
  label: string; checked: boolean;
  onChange: (v: boolean) => void; disabled?: boolean;
}) {
  return (
    <label className="toggle-row">
      <span>{label}</span>
      <button type="button" role="switch" aria-checked={checked}
        aria-label={label} disabled={disabled}
        className={`switch${checked ? ' on' : ''}`}
        onClick={() => onChange(!checked)}>
        <span className="switch-knob" aria-hidden />
      </button>
    </label>
  );
}


/* Mac popup menu (NSPopUpButton style): replaces native <select>,
   whose menu cannot be styled and clashes with the app. Glass menu,
   checkmark on the current value, full keyboard support. */
type PopupOption = { value: string; label: string; disabled?: boolean };
function PopupMenu({ id, ariaLabel, value, options, onChange, placeholder,
  className, disabled }: {
  id?: string; ariaLabel: string; value: string; options: PopupOption[];
  onChange: (value: string) => void; placeholder?: string;
  className?: string; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const typeRef = useRef<{ buf: string; at: number }>({ buf: '', at: 0 });
  const selected = options.find((o) => o.value === value);
  const label = selected?.label ?? placeholder ?? 'Select…';
  const listId = `${id ?? ariaLabel.replace(/\W+/g, '-').toLowerCase()}-listbox`;

  const openMenu = useCallback((fromEnd = false) => {
    const rect = btnRef.current?.getBoundingClientRect();
    if (rect) {
      const need = Math.min(320, options.length * 30 + 12);
      setUp(window.innerHeight - rect.bottom < need && rect.top > need);
    }
    const idx = options.findIndex((o) => o.value === value && !o.disabled);
    setHighlight(idx >= 0 ? idx
      : fromEnd ? options.length - 1
      : Math.max(0, options.findIndex((o) => !o.disabled)));
    setOpen(true);
  }, [options, value]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown, true);
    return () => document.removeEventListener('mousedown', onDown, true);
  }, [open]);

  const choose = (o: PopupOption) => {
    if (o.disabled) return;
    setOpen(false);
    btnRef.current?.focus();
    if (o.value !== value) onChange(o.value);
  };
  const move = (dir: 1 | -1) => {
    setHighlight((h) => {
      let next = h;
      for (let i = 0; i < options.length; i++) {
        next = (next + dir + options.length) % options.length;
        if (!options[next].disabled) break;
      }
      return next;
    });
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault(); openMenu(e.key === 'ArrowUp');
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      setOpen(false); btnRef.current?.focus();
    } else if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Home') { e.preventDefault(); setHighlight(0); }
    else if (e.key === 'End') {
      e.preventDefault(); setHighlight(options.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (options[highlight]) choose(options[highlight]);
    } else if (e.key === 'Tab') setOpen(false);
    else if (e.key.length === 1) {
      const now = Date.now();
      const buf = now - typeRef.current.at < 700
        ? typeRef.current.buf + e.key.toLowerCase() : e.key.toLowerCase();
      typeRef.current = { buf, at: now };
      const idx = options.findIndex((o) => !o.disabled
        && o.label.toLowerCase().startsWith(buf));
      if (idx >= 0) setHighlight(idx);
    }
  };
  return (
    <div className={`popup-wrap${className ? ` ${className}` : ''}`}
      ref={wrapRef} onKeyDown={onKey}>
      <button type="button" id={id} ref={btnRef} disabled={disabled}
        className="popup-button" aria-label={ariaLabel}
        aria-haspopup="listbox" aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && options[highlight]
          ? `${listId}-${highlight}` : undefined}
        title={label}
        onClick={() => (open ? setOpen(false) : openMenu())}>
        <span className={`popup-label${selected ? '' : ' placeholder'}`}>
          {label}
        </span>
        <span className="popup-chevrons" aria-hidden>
          <Icon name="chevrons" size={13} />
        </span>
      </button>
      {open && (
        <div className={`popup-menu${up ? ' up' : ''}`} id={listId}
          role="listbox" aria-label={ariaLabel}>
          {options.length === 0 && (
            <div className="popup-empty">No items</div>
          )}
          {options.map((o, i) => (
            <div key={`${o.value}-${i}`} id={`${listId}-${i}`} role="option"
              aria-selected={o.value === value}
              aria-disabled={o.disabled || undefined}
              className={'popup-item'
                + (i === highlight ? ' highlighted' : '')
                + (o.disabled ? ' disabled' : '')}
              title={o.label}
              onMouseEnter={() => { if (!o.disabled) setHighlight(i); }}
              onMouseDown={(e) => { e.preventDefault(); choose(o); }}>
              <span className="popup-check" aria-hidden>
                {o.value === value && <Icon name="check" size={13} />}
              </span>
              <span className="popup-item-label">{o.label}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* Apple HIG alert: verb button (right, red when destructive),
   Cancel to its left, Return = default, Esc = cancel. Replaces
   window.confirm's generic OK/Cancel everywhere. */
type AlertRequest = { title: string; message: string; verb: string; info?: boolean;
  destructive: boolean; resolve: (v: boolean) => void };
let alertSetter: ((r: AlertRequest | null) => void) | null = null;
function confirmAction(text: string): Promise<boolean> {
  const [head, ...rest] = text.split('\n\n');
  const title = head.replace(/\?$/, '');
  const first = title.split(' ')[0];
  const verbMap: Record<string, string> = {
    Delete: 'Delete', Clean: 'Clean', Log: 'Log Out', Save: 'Save',
    Run: 'Run', Deploy: 'Deploy', Retrieve: 'Retrieve', Install: 'Install',
    Upsert: 'Import', Copy: 'Copy', Create: 'Create', Back: 'Back Up',
    Restore: 'Restore', Cancel: 'Cancel Deployment', Freeze: 'Freeze',
    Unfreeze: 'Unfreeze', Generate: 'Generate', Remove: 'Remove',
    Assign: 'Assign', Abort: 'Abort', Unschedule: 'Unschedule',
    Refresh: 'Refresh',
  };
  const loginAs = title.startsWith('Log in as');
  const verb = loginAs ? 'Log In' : verbMap[first] ?? 'Continue';
  const destructive = !loginAs && ['Delete', 'Clean', 'Log Out',
    'Cancel Deployment', 'Abort', 'Unschedule', 'Remove'].includes(verb);
  return new Promise((resolve) => {
    if (!alertSetter) { resolve(false); return; }
    alertSetter({ title: `${title}?`, message: rest.join('\n\n'),
      verb, destructive, resolve });
  });
}
function infoAlert(text: string) {
  alertSetter?.({ title: text, message: '', verb: 'OK',
    destructive: false, info: true, resolve: () => undefined });
}
function AlertHost() {
  const [req, setReq] = useState<AlertRequest | null>(null);
  useEffect(() => {
    alertSetter = setReq;
    return () => { alertSetter = null; };
  }, []);
  useEffect(() => {
    if (!req) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { req.resolve(false); setReq(null); }
      if (e.key === 'Enter' && !req.destructive) {
        req.resolve(true); setReq(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [req]);
  if (!req) return null;
  const done = (v: boolean) => { req.resolve(v); setReq(null); };
  return (
    <div className="overlay alert-overlay" role="alertdialog"
      aria-modal="true" aria-label={req.title}>
      <div className="alert-sheet">
        <h2>{req.title}</h2>
        {req.message && <p className="muted">{req.message}</p>}
        <div className="row end">
          {!req.info && <button onClick={() => done(false)}>Cancel</button>}
          <button autoFocus={!req.destructive}
            className={req.destructive ? 'destructive' : 'primary'}
            onClick={() => done(true)}>{req.verb}</button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [status, setStatus] = useState<CliStatus | null>(null);
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [logs, setLogs] = useState<CommandLogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showDonate, setShowDonate] = useState(false);
  const [showScratch, setShowScratch] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showMore) return;
    const onDown = (e: MouseEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) setShowMore(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowMore(false);
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [showMore]);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [hiddenTabs, setHiddenTabs] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('orgdesk-hidden-tabs') ?? '[]'); }
    catch { return []; }
  });
  const [showCommandBar, setShowCommandBar] = useState(
    () => localStorage.getItem('orgdesk-command-bar') === '1');
  const [importedOrgs, setImportedOrgs] = useState<
    { alias?: string; username?: string; loginUrl?: string; kind?: string }[] | null>(null);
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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => localStorage.getItem('orgdesk-sidebar-collapsed') === '1');
  const [orgMenu, setOrgMenu] = useState<
    { x: number; y: number; org: Org } | null>(null);
  const [favourites, setFavourites] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('orgdesk-favourite-orgs') ?? '[]'); }
    catch { return []; }
  });
  const [recentOrgs, setRecentOrgs] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('orgdesk-recent-orgs') ?? '[]'); }
    catch { return []; }
  });
  const orgHistoryRef = useRef<{ stack: string[]; index: number }>(
    { stack: [], index: -1 });
  const navigatingRef = useRef(false);
  const tabByOrgRef = useRef<Record<string, Tab>>((() => {
    try { return JSON.parse(localStorage.getItem('orgdesk-tab-by-org') ?? '{}'); }
    catch { return {}; }
  })());
  const scrollByTabRef = useRef<Record<string, number>>({});
  const mainRef = useRef<HTMLElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const [tabsScroll, setTabsScroll] = useState(
    { overflow: false, left: false, right: false });
  const updateTabsScroll = useCallback(() => {
    const el = tabsRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setTabsScroll({
      overflow: max > 4,
      left: el.scrollLeft > 4,
      right: el.scrollLeft < max - 4,
    });
  }, []);
  useEffect(() => {
    localStorage.setItem('orgdesk-sidebar-collapsed', sidebarCollapsed ? '1' : '0');
  }, [sidebarCollapsed]);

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
  useEffect(() => { void api.checkUpdate().then(setUpdate).catch(() => undefined); }, []);
  useEffect(() => {
    localStorage.setItem('orgdesk-hidden-tabs', JSON.stringify(hiddenTabs));
  }, [hiddenTabs]);
  useEffect(() => {
    localStorage.setItem('orgdesk-command-bar', showCommandBar ? '1' : '0');
  }, [showCommandBar]);
  const visibleTabs = TABS.filter(([t]) => !hiddenTabs.includes(t));
  // Keep the active tab visible in the scrolling tab bar (keyboard,
  // palette and org switches can select a tab that's off-screen).
  useEffect(() => {
    document.querySelector('.tabs button.active')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab, org?.target]);
  useEffect(() => {
    updateTabsScroll();
    const el = tabsRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateTabsScroll);
    ro.observe(el);
    return () => ro.disconnect();
  }, [updateTabsScroll, tab, org?.target, hiddenTabs, sidebarCollapsed]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // Close the topmost layer only, like a native Mac app.
        if (orgMenu) setOrgMenu(null);
        else if (showPalette) setShowPalette(false);
        else if (showSettings) setShowSettings(false);
        else if (showScratch) setShowScratch(false);
        else if (showDonate) setShowDonate(false);
        else if (showAdd) setShowAdd(false);
        else if (showLogs) setShowLogs(false);
        return;
      }
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'k') {
        e.preventDefault(); setShowPalette((v) => !v); return;
      }
      if (key === ',') {
        e.preventDefault(); setShowSettings(true); return;
      }
      if (key === 'n' && !e.shiftKey) {
        e.preventDefault(); setShowAdd(true); return;
      }
      if (key === 'b' || (key === 's' && e.ctrlKey && e.metaKey)) {
        e.preventDefault(); setSidebarCollapsed((v) => !v); return;
      }
      if (key === '[' || key === ']') {
        e.preventDefault();
        const h = orgHistoryRef.current;
        const next = h.index + (key === '[' ? -1 : 1);
        if (next >= 0 && next < h.stack.length) {
          h.index = next;
          navigatingRef.current = true;
          setSelected(h.stack[next]);
        }
        return;
      }
      const n = e.key === '0' ? 10 : parseInt(e.key, 10);
      if (n >= 1 && n <= 10 && visibleTabs[n - 1]) {
        e.preventDefault(); setTab(visibleTabs[n - 1][0]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visibleTabs, orgMenu, showPalette, showSettings, showScratch,
    showDonate, showAdd, showLogs]);
  // Native menu bar actions (Mac menu / Windows menu via Electron).
  useEffect(() => api.onMenuAction?.((action) => {
    if (action === 'toggle-sidebar') setSidebarCollapsed((v) => !v);
    if (action === 'toggle-theme')
      setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
    if (action === 'command-palette') setShowPalette(true);
    if (action === 'add-org') setShowAdd(true);
    if (action === 'settings') setShowSettings(true);
    if (action === 'refresh-status') void refreshStatusesRef.current();
    if (action === 'check-updates') {
      void api.checkUpdate().then((info) => {
        if (info) setUpdate(info);
        else setNotice('OrgDesk is up to date.');
      }).catch(() => setNotice('Could not check for updates right now.'));
    }
  }), []);
  useEffect(() => { setDetails(null); }, [org?.target]);
  useEffect(() => {
    localStorage.setItem('orgdesk-favourite-orgs', JSON.stringify(favourites));
  }, [favourites]);
  // Org switching: remember recent orgs, back/forward history (⌘[ / ⌘]),
  // and the tab each org was last on.
  const orgTarget = org?.target;
  const prevOrgRef = useRef<string | null>(null);
  useEffect(() => {
    if (!orgTarget || prevOrgRef.current === orgTarget) return;
    prevOrgRef.current = orgTarget;
    setRecentOrgs((prev) => {
      const next = [orgTarget, ...prev.filter((t) => t !== orgTarget)].slice(0, 3);
      localStorage.setItem('orgdesk-recent-orgs', JSON.stringify(next));
      return next;
    });
    if (!navigatingRef.current) {
      const h = orgHistoryRef.current;
      h.stack = [...h.stack.slice(0, h.index + 1), orgTarget].slice(-30);
      h.index = h.stack.length - 1;
    }
    navigatingRef.current = false;
    const savedTab = tabByOrgRef.current[orgTarget];
    if (savedTab && TABS.some(([t]) => t === savedTab)) setTab(savedTab);
  }, [orgTarget]);
  useEffect(() => {
    if (!orgTarget) return;
    tabByOrgRef.current[orgTarget] = tab;
    localStorage.setItem('orgdesk-tab-by-org',
      JSON.stringify(tabByOrgRef.current));
  }, [tab, orgTarget]);
  // Preserve scroll position per tab (main is the scroller).
  const prevTabRef = useRef<Tab>(tab);
  useEffect(() => {
    const main = mainRef.current;
    if (!main) return;
    scrollByTabRef.current[prevTabRef.current] = main.scrollTop;
    prevTabRef.current = tab;
    main.scrollTop = scrollByTabRef.current[tab] ?? 0;
  }, [tab]);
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

  const filtered = orgs;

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

  const refreshStatusesRef = useRef(refreshStatuses);
  refreshStatusesRef.current = refreshStatuses;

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

  /** One-click re-login for an expired/disconnected org: same alias,
      kind-correct login URL, fresh browser session, defaults kept.
      The login call returns the refreshed list, so no extra refresh. */
  async function relogin(o: Org) {
    setSelected(o.target);
    setNotice(`Opening Salesforce sign-in for ${o.alias ?? o.username}…`);
    await applyOrgList('relogin', () => api.login(reloginRequest(o)),
      `${o.alias ?? o.username} logged in again — Connected.`);
  }

  return (
    <div className={sidebarCollapsed ? 'app sidebar-collapsed' : 'app'}>
      <AlertHost />
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark" aria-hidden><Icon name="cloud" size={20} /></div>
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
            {theme === 'dark' ? <Icon name="sun" /> : <Icon name="moon" />}
          </button>
        </div>

        <button type="button" className="rail-expand"
          aria-pressed={sidebarCollapsed}
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={() => setSidebarCollapsed((v) => !v)}>
          <Icon name={sidebarCollapsed ? 'chevronRight' : 'chevronLeft'} size={16} />
          <span className="sb-label">{sidebarCollapsed ? 'Expand' : 'Collapse'}</span>
        </button>

        <div className="sidebar-actions">
          <button className="primary" onClick={() => setShowAdd(true)}
            title="Add org">
            <Icon name="plus" size={15} /><span className="sb-label">Add org</span>
          </button>
          <button className="donate" onClick={() => setShowDonate(true)}
            title="Support this project">
            <Icon name="heart" size={15} /><span className="sb-label">Support</span>
          </button>
        </div>

        <nav className="org-list" aria-label="Authenticated orgs">
          {(() => {
            const favOrgs = filtered.filter((o) => favourites.includes(o.username));
            const recentList = recentOrgs
              .map((t) => filtered.find((o) => o.target === t))
              .filter((o): o is Org => !!o
                && !favourites.includes(o.username));
            const sections = sidebarCollapsed
              ? [{ kind: 'all', title: 'Orgs',
                  orgs: [...new Map(filtered.map((o) => [o.username, o])).values()] }]
              : [
              ...(favOrgs.length
                ? [{ kind: 'favourites', title: 'Favourites', orgs: favOrgs }]
                : []),
              ...ORG_SECTIONS.map((section) => ({
                kind: section.kind as string, title: section.title,
                orgs: filtered.filter(section.match),
              })),
            ].filter((section) => section.orgs.length > 0);
            return sections.map((section) => (
              <div key={section.kind} className="org-section">
                <div className="org-section-title">
                  <span>{section.title}</span>
                  <span className="count">{section.orgs.length}</span>
                </div>
                {section.orgs.map((o) => {
                  const isFav = favourites.includes(o.username);
                  return (
                  <div
                    key={`${section.kind}-${o.username}`}
                    role="button" tabIndex={0}
                    aria-current={org?.username === o.username || undefined}
                    className={`org-item ${org?.username === o.username ? 'active' : ''}`}
                    title={`${o.alias ?? o.username} — ${o.username}`}
                    onClick={() => setSelected(o.target)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault(); setSelected(o.target);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setSelected(o.target);
                      setOrgMenu({ x: e.clientX, y: e.clientY, org: o });
                    }}
                  >
                    <OrgAvatar org={o} />
                    <span className="org-item-text">
                      <strong>{o.alias ?? o.username}</strong>
                      <small>
                        {o.username}
                        {o.isDefault ? ' · default' : ''}
                        {o.isDefaultDevHub ? ' · Dev Hub' : ''}
                        {o.connectedStatus
                          ? ` · ${o.connectedStatus}`
                          : ''}
                      </small>
                    </span>
                    {needsRelogin(o) && !sidebarCollapsed && (
                      <button type="button" className="relogin-btn"
                        disabled={busy !== null}
                        title={`Session expired — log in again as ${o.username}`}
                        onClick={(e) => { e.stopPropagation(); void relogin(o); }}>
                        {busy === 'relogin' ? 'Waiting…' : 'Log in again'}
                      </button>
                    )}
                    <button type="button"
                      className={`fav-btn${isFav ? ' active' : ''}`}
                      aria-pressed={isFav}
                      aria-label={isFav
                        ? `Remove ${o.alias ?? o.username} from favourites`
                        : `Add ${o.alias ?? o.username} to favourites`}
                      title={isFav ? 'Remove from favourites' : 'Add to favourites'}
                      onClick={(e) => {
                        e.stopPropagation();
                        setFavourites((prev) => isFav
                          ? prev.filter((u) => u !== o.username)
                          : [...prev, o.username]);
                      }}>
                      <Icon name="star" size={14} />
                    </button>
                  </div>
                  );
                })}
              </div>
            ));
          })()}
          {filtered.length === 0 && (
            <EmptyState compact icon="cloud" title="No orgs yet"
              text="Press “Add org” and sign in through your browser — no terminal needed." />
          )}
        </nav>



        <footer className="sidebar-footer">
          <div className={status?.found ? 'cli ok' : 'cli bad'}>
            {status === null
              ? <Spinner label="Checking Salesforce CLI…" />
              : status.found
                ? `${status.version ?? 'sf'}${status.mock ? ' (demo data)' : ''}`
                : 'Salesforce CLI not found'}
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
          <div className="app-version">
            <span>OrgDesk v{update?.current ?? APP_VERSION}</span>
            {update && (
              <button type="button" className="update-badge"
                title={`OrgDesk ${update.latest} is available — view release`}
                onClick={() => void api.openExternal(update.url)}>
                Update available
              </button>
            )}
          </div>
        </footer>
      </aside>

      <main className="main" ref={mainRef}>
        <div className="utility-toolbar" role="toolbar" aria-label="App tools">
          <button className="sidebar-toggle" aria-pressed={sidebarCollapsed}
            title={sidebarCollapsed
              ? 'Show sidebar (Ctrl+Cmd+S / Ctrl+B)'
              : 'Hide sidebar (Ctrl+Cmd+S / Ctrl+B)'}
            aria-label="Toggle sidebar"
            onClick={() => setSidebarCollapsed((v) => !v)}>
            <Icon name="sidebar" size={16} />
          </button>
          <button className="palette-search" onClick={() => setShowPalette(true)}
            title="Command palette (Ctrl/Cmd+K)">
            <Icon name="search" size={15} />
            <span className="palette-search-text">Search or command</span>
            <kbd>⌘K</kbd>
          </button>
          <div className="utility-actions">
            <button disabled={busy !== null} onClick={() => void refreshStatuses()}
              title="Refresh org list and check every org live — connected, session expired, or expired org">
              {busy === 'status'
                ? <Spinner label="Checking…" />
                : <><Icon name="refresh" size={15} /><span className="tb-label">Refresh status</span></>}
            </button>
            <button onClick={() => setShowScratch(true)} title="Create scratch org">
              <Icon name="plus" size={15} /><span className="tb-label">Scratch org</span>
            </button>
            <span className="utility-sep" aria-hidden />
            <button onClick={() => setShowLogs((v) => !v)} title="Command log"
              aria-pressed={showLogs}>
              <Icon name="list" size={15} />
              <span className="tb-label">Command log{logs.length ? ` (${logs.length})` : ''}</span>
            </button>
            <div className="more-wrap" ref={moreRef}>
              <button onClick={() => setShowMore((v) => !v)} title="More actions"
                aria-label="More actions" aria-haspopup="menu"
                aria-expanded={showMore}>
                <Icon name="ellipsis" size={16} />
                <span className="tb-label">More</span>
              </button>
              {showMore && (
                <div className="more-menu" role="menu" aria-label="More actions">
                  <button role="menuitem" disabled={busy !== null}
                    title="Remove local sign-ins for expired scratch orgs"
                    onClick={async () => {
                      setShowMore(false);
                      if (await confirmAction('Clean expired scratch orgs?\n\nRemoves local sign-ins for non-active scratch orgs only.'))
                        void applyOrgList('clean', () => api.cleanScratch(),
                          'Expired scratch orgs cleaned.');
                    }}>
                    <Icon name="trash" size={15} /> Clean expired
                  </button>
                  <button role="menuitem" title="Export connections (no tokens)"
                    onClick={() => {
                      setShowMore(false);
                      downloadText('orgdesk-connections.json',
                        JSON.stringify(orgs.map((o) => ({
                          alias: o.alias, username: o.username,
                          loginUrl: o.loginUrl, kind: o.kind,
                        })), null, 2), 'application/json');
                    }}>
                    <Icon name="download" size={15} /> Export connections
                  </button>
                  <label className="more-menu-item" title="Import connections">
                    <Icon name="upload" size={15} /> Import connections
                    <input type="file" accept=".json,application/json" hidden
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        setShowMore(false);
                        if (!file) return;
                        try {
                          const parsed = JSON.parse(await file.text());
                          if (Array.isArray(parsed)) setImportedOrgs(parsed);
                        } catch { setError('That connections file could not be read.'); }
                        e.target.value = '';
                      }} />
                  </label>
                  <span className="more-menu-sep" aria-hidden />
                  <button role="menuitem" title="Settings"
                    onClick={() => { setShowMore(false); setShowSettings(true); }}>
                    <Icon name="gear" size={15} /> Settings
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
        {update && (
          <div className="banner ok">
            OrgDesk {update.latest} is available (you have {update.current}).{' '}
            <button className="link" onClick={() => void api.openExternal(update.url)}>
              View release →
            </button>
          </div>
        )}
        {importedOrgs && (
          <section className="card">
            <div className="row">
              <h3>Imported connections</h3>
              <button onClick={() => setImportedOrgs(null)}>Dismiss</button>
            </div>
            <p className="muted small">
              No tokens are imported — sign in to each org through the browser.
            </p>
            {importedOrgs.map((o, i) => (
              <div key={i} className="row">
                <span><strong>{o.alias ?? o.username ?? 'Org'}</strong>
                  <span className="muted"> {o.username ?? ''} {o.kind ? `· ${o.kind}` : ''}</span>
                </span>
                <button onClick={() => setShowAdd(true)}>Add / sign in</button>
              </div>
            ))}
          </section>
        )}
        {error && <div className="banner error" role="alert">{error}</div>}
        {notice && <div className="banner ok">{notice}</div>}

        {!org ? (
          <section className="empty">
            <span className="empty-state-icon large" aria-hidden>
              <Icon name="cloud" size={26} />
            </span>
            <h1>Your Salesforce orgs, one window</h1>
            <p>
              Add a production org, sandbox or My Domain and OrgDesk runs the
              official <code>sf org login web</code> flow for you. You type your
              password only on Salesforce's own login page — OrgDesk never sees
              or stores it.
            </p>
            <button className="primary" onClick={() => setShowAdd(true)}><Icon name="plus" size={15} /> Add your first org</button>
          </section>
        ) : (
          <>
            <div className="sticky-orgbar">
            <header className="org-header">
              <div>
                <h1>{org.alias ?? org.username}</h1>
                <p className="muted org-username">
                  <span title={org.username}>{org.username}</span>
                  <CopyButton value={org.username} label="username" />
                </p>
                <div className="badges">
                  <span className={`badge ${org.kind}`}>{KIND_LABEL[org.kind]}</span>
                  {org.isDefault && <span className="badge">Default org</span>}
                  {org.isDefaultDevHub && <span className="badge">Default Dev Hub</span>}
                  {org.connectedStatus && (
                    <span className={`badge${needsRelogin(org) ? ' badge-expired' : ''}`}>
                      {org.connectedStatus}
                    </span>
                  )}
                  {org.expirationDate && <span className="badge">Expires {org.expirationDate}</span>}
                </div>
              </div>
              <div className="actions">
                {needsRelogin(org) && (
                  busy === 'relogin' ? (
                    <button className="primary" onClick={() => void api.cancelLogin()}>
                      <Spinner label="Waiting for browser… Cancel" />
                    </button>
                  ) : (
                    <button className="primary relogin-primary"
                      disabled={busy !== null}
                      title={`Log in again as ${org.username} (same alias, correct Salesforce login page)`}
                      onClick={() => void relogin(org)}>
                      Log in again
                    </button>
                  )
                )}
                <button
                  className={needsRelogin(org) ? '' : 'primary'}
                  disabled={busy !== null}
                  onClick={() => void act('open', () => api.openOrg(org.target),
                    `Opening ${org.target} in your browser…`)}
                >
                  Open org <Icon name="external" size={14} />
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
                {org.kind === 'scratch' && (
                  <button className="danger" disabled={busy !== null}
                    onClick={async () => {
                      if (await confirmAction(
                        `Delete scratch org ${org.target}?\n\nThis deletes the org itself, not just the sign-in.`))
                        void applyOrgList('delete-scratch',
                          () => api.deleteScratch(org.target),
                          `Scratch org ${org.target} deleted.`);
                    }}>
                    Delete scratch org
                  </button>
                )}
                <button
                  className="danger" disabled={busy !== null}
                  onClick={async () => {
                    if (await confirmAction(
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

            <div className={`tabs-wrap${tabsScroll.overflow ? ' has-overflow' : ''}${tabsScroll.left ? ' can-left' : ''}${tabsScroll.right ? ' can-right' : ''}`}>
              {tabsScroll.overflow && (
              <button type="button" className="tabs-scroll left" aria-label="Scroll tabs left"
                title="More tabs" disabled={!tabsScroll.left}
                onClick={() => tabsRef.current
                  ?.scrollBy({ left: -240, behavior: 'smooth' })}>
                <Icon name="chevronLeft" size={15} />
              </button>
              )}
            <div className="tabs" ref={tabsRef} onScroll={updateTabsScroll} role="tablist" aria-label="Org sections"
              onKeyDown={(e) => {
                if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key))
                  return;
                e.preventDefault();
                const idx = visibleTabs.findIndex(([t]) => t === tab);
                const next = e.key === 'Home' ? 0
                  : e.key === 'End' ? visibleTabs.length - 1
                  : (idx + (e.key === 'ArrowRight' ? 1 : -1)
                    + visibleTabs.length) % visibleTabs.length;
                setTab(visibleTabs[next][0]);
                requestAnimationFrame(() => {
                  document.querySelector<HTMLElement>('.tabs button.active')
                    ?.focus();
                });
              }}>
              {visibleTabs.map(([t, label]) => (
                <button key={t} role="tab" aria-selected={tab === t}
                  tabIndex={tab === t ? 0 : -1}
                  className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
                  <Icon name={TAB_ICONS[t]} size={14} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
              {tabsScroll.overflow && (
              <button type="button" className="tabs-scroll right" aria-label="Scroll tabs right"
                title="More tabs" disabled={!tabsScroll.right}
                onClick={() => tabsRef.current
                  ?.scrollBy({ left: 240, behavior: 'smooth' })}>
                <Icon name="chevronRight" size={15} />
              </button>
              )}
            </div>
            </div>

            <div key={`${org.target}-${tab}`} className="tab-panel">
            {tab === 'overview' && (
              <section className="card">
                {needsRelogin(org) && (
                  <div className="relogin-banner" role="alert">
                    <div>
                      <strong>{org.connectedStatus} — this org needs a fresh sign-in.</strong>
                      <span> Log in again with the same alias ({org.alias ?? org.target});
                        OrgDesk opens the correct Salesforce login page for this org.</span>
                    </div>
                    <button className="primary" disabled={busy !== null}
                      onClick={() => void relogin(org)}>
                      {busy === 'relogin' ? 'Waiting for browser…' : 'Log in again'}
                    </button>
                  </div>
                )}
                <dl className="facts">
                  <Fact label="Instance" value={org.instanceUrl} copy mono />
                  <Fact label="Org ID" value={org.orgId} copy mono />
                  <Fact label="Edition" value={org.edition} />
                  <Fact label="Login URL" value={org.loginUrl} copy mono />
                  <Fact label="Username" value={org.username} copy />
                  <Fact label="Status" value={org.connectedStatus} />
                </dl>
                <button disabled={busy !== null} onClick={async () => {
                  const data = await act('display', () => api.displayOrg(org.target));
                  if (data) setDetails(data);
                }}>
                  {busy === 'display' ? <Spinner label="Loading…" /> : 'Load full org details'}
                </button>
                {busy === 'display' && !details && <Skeleton rows={4} label="Loading org details" />}
                {details && (
                  <>
                    <dl className="facts detail-facts">
                      {Object.entries(details).map(([key, value]) => (
                        <Fact key={key} label={key} mono
                          copy={typeof value === 'string' && value.length > 12}
                          value={value === null || value === undefined
                            ? '—'
                            : typeof value === 'object'
                              ? JSON.stringify(value) : String(value)} />
                      ))}
                    </dl>
                    <details className="raw-details">
                      <summary>Raw JSON</summary>
                      <pre className="output">{JSON.stringify(details, null, 2)}</pre>
                    </details>
                  </>
                )}
                <p className="muted small">
                  Access tokens are removed by OrgDesk before details are shown.
                </p>
                <InsightsPanel org={org} act={act} />
                <HealthPanel org={org} act={act} />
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
            {tab === 'import' && <ImportExportPanel org={org} orgs={orgs} act={act} />}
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
            </div>
          </>
        )}

        {showLogs && (
          <section className="card log" aria-label="Command log">
            <h2>Command log</h2>
            <p className="muted small">
              Every button runs a real <code>sf</code> command. This is exactly what ran.
            </p>
            {logs.length === 0 && (
              <EmptyState compact icon="list" title="No commands yet"
                text="Every button you press will show its sf command here." />
            )}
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

      {orgMenu && (
        <>
          <div className="context-menu-backdrop" aria-hidden
            onClick={() => setOrgMenu(null)}
            onContextMenu={(e) => { e.preventDefault(); setOrgMenu(null); }} />
          <div className="context-menu" role="menu" aria-label="Org actions"
            style={{
              left: Math.min(orgMenu.x, window.innerWidth - 232),
              top: Math.min(orgMenu.y, window.innerHeight - 292),
            }}>
            <div className="context-menu-title">
              {orgMenu.org.alias ?? orgMenu.org.username}
            </div>
            {needsRelogin(orgMenu.org) && (
              <button role="menuitem" onClick={() => {
                const o = orgMenu.org; setOrgMenu(null); void relogin(o);
              }}>Log in again</button>
            )}
            <button role="menuitem" onClick={async () => {
              const target = orgMenu.org.target; setOrgMenu(null);
              void act('open', () => api.openOrg(target),
                `Opening ${target} in your browser…`);
            }}>Open org</button>
            <button role="menuitem" onClick={() => {
              const target = orgMenu.org.target; setOrgMenu(null);
              void act('open-setup', () => api.openOrg(target, 'setup'),
                `Opening Setup for ${target}…`);
            }}>Open Setup</button>
            <div className="context-menu-sep" aria-hidden />
            {!orgMenu.org.isDefault && (
              <button role="menuitem" onClick={() => {
                const target = orgMenu.org.target; setOrgMenu(null);
                void applyOrgList('default',
                  () => api.setDefault(target, false),
                  `${target} is now your default org.`);
              }}>Set as default</button>
            )}
            <button role="menuitem" onClick={() => {
              setOrgMenu(null); setTab('overview');
              setTimeout(() =>
                document.getElementById('rename-alias-input')?.focus(), 60);
            }}>Rename alias…</button>
            <button role="menuitem" onClick={() => {
              void navigator.clipboard.writeText(orgMenu.org.username)
                .catch(() => undefined);
              setNotice(`Copied ${orgMenu.org.username}`);
              setOrgMenu(null);
            }}>Copy username</button>
            <div className="context-menu-sep" aria-hidden />
            <button role="menuitem" className="danger" onClick={async () => {
              const target = orgMenu.org.target;
              const username = orgMenu.org.username;
              setOrgMenu(null);
              if (await confirmAction(
                `Log out of ${target} (${username})?\n\n` +
                'This removes the CLI sign-in from this computer.')) {
                void applyOrgList('logout', () => api.logout(target),
                  `Logged out of ${target}.`);
              }
            }}>Log out</button>
          </div>
        </>
      )}

      {showDonate && <DonateDialog onClose={() => setShowDonate(false)} />}

      {showCommandBar && logs[0] && (
        <div className="command-bar" title={logs[0].command}>
          <span className={logs[0].ok ? 'ok-text' : 'bad-text'}>
            {logs[0].ok ? '✓' : '✗'}
          </span> <code>{logs[0].command}</code>
        </div>
      )}
      {showScratch && (
        <ScratchDialog orgs={orgs} selected={org}
          onClose={() => setShowScratch(false)}
          onDone={(data) => {
            setOrgs(data); setShowScratch(false);
            setNotice('Scratch org created.');
          }}
          record={record} />
      )}
      {showPalette && (
        <CommandPalette orgs={orgs} tabs={visibleTabs}
          onClose={() => setShowPalette(false)}
          onTab={(t) => { setTab(t); setShowPalette(false); }}
          onOrg={(target) => { setSelected(target); setShowPalette(false); }}
          onAction={(action) => {
            setShowPalette(false);
            if (action === 'add') setShowAdd(true);
            if (action === 'scratch') setShowScratch(true);
            if (action === 'refresh-status') void refreshStatuses();
            if (action === 'open' && org)
              void act('open', () => api.openOrg(org.target));
          }} />
      )}
      {showSettings && (
        <SettingsDialog hiddenTabs={hiddenTabs} setHiddenTabs={setHiddenTabs}
          showCommandBar={showCommandBar} setShowCommandBar={setShowCommandBar}
          onClose={() => setShowSettings(false)} />
      )}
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

        <Toggle label="Make this my default org" checked={setDefault}
          disabled={waiting} onChange={setSetDefault} />
        <Toggle label="Make this my default Dev Hub" checked={setDefaultDevHub}
          disabled={waiting} onChange={setSetDefaultDevHub} />
        <Toggle checked={freshLogin} disabled={waiting} onChange={setFreshLogin}
          label="Ask for username/password — don't reuse the browser's previous user" />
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
  const [tooling, setTooling] = useState(false);
  const [filter, setFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [copied, setCopied] = useState(false);
  const [recent, setRecent] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem('orgdesk-recent-soql') ?? '[]'); }
    catch { return []; }
  });
  const [recordView, setRecordView] = useState<RecordDetail | null>(null);
  const columns = result?.records[0] ? Object.keys(result.records[0]) : [];
  const shown = (result?.records ?? []).filter((r) =>
    JSON.stringify(r).toLowerCase().includes(filter.trim().toLowerCase()));
  const objectName = parseFromObject(soql);
  const hasId = columns.includes('Id');

  async function run() {
    setRunning(true);
    const data = await act('query', () => api.query(org.target, soql.trim(), tooling));
    setRunning(false);
    if (data) {
      setResult(data); setSelectedIds(new Set());
      const next = [soql.trim(), ...recent.filter((q) => q !== soql.trim())].slice(0, 10);
      setRecent(next);
      localStorage.setItem('orgdesk-recent-soql', JSON.stringify(next));
    }
  }

  return (
    <section className="card">
      <label htmlFor="soql">SOQL against {org.target}</label>
      <CodeEditor id="soql" rows={4} value={soql} onChange={setSoql} />
      <div className="row">
        <button className="primary" disabled={running || !soql.trim()}
          onClick={() => void run()}>
          {running ? <Spinner label="Running…" /> : 'Run query'}
        </button>
        <Toggle label="Tooling API" checked={tooling} onChange={setTooling} />
        <PopupMenu ariaLabel="Recent queries" value=""
          placeholder="Recent queries…"
          options={recent.map((q) => ({
            value: q, label: q.length > 60 ? `${q.slice(0, 60)}…` : q,
          }))}
          onChange={(v) => { if (v) setSoql(v); }} />
        {result && <span className="muted">{result.totalSize} record(s)</span>}
      </div>
      <SavedBar storageKey="orgdesk-saved-soql" current={soql}
        onLoad={setSoql} label="queries" />
      {result && result.records.length > 0 && (
        <>
          <div className="row">
            <input placeholder="Filter results…" value={filter}
              onChange={(e) => setFilter(e.target.value)} aria-label="Filter results" />
            <button onClick={() => downloadCsv(org.target,
              { totalSize: shown.length, records: shown })}>Download CSV</button>
            <button onClick={() => downloadExcel(shown,
              `orgdesk-${org.target}-query.xlsx`)}>Save as Excel</button>
            <button onClick={async () => {
              try {
                await navigator.clipboard.writeText(JSON.stringify(shown, null, 2));
                setCopied(true);
              } catch { setCopied(false); }
            }}>{copied ? 'Copied ✓' : 'Copy JSON'}</button>
            {hasId && objectName && (
              <button className="danger" disabled={running || !selectedIds.size}
                onClick={async () => {
                  if (!await confirmAction(
                    `Delete ${selectedIds.size} ${objectName} record(s) from ${org.target}` +
                    `${isProduction(org) ? ' — this is a PRODUCTION org' : ''}?\n\n` +
                    'Deleted records go to the Recycle Bin.')) return;
                  setRunning(true);
                  const data = await act('delete-records',
                    () => api.deleteRecords(org.target, objectName, [...selectedIds]),
                    `Deleted ${selectedIds.size} record(s).`);
                  setRunning(false);
                  if (data) void run();
                }}>
                Delete selected ({selectedIds.size})
              </button>
            )}
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr>
                {hasId && <th aria-label="Select" />}
                {columns.map((c) => <th key={c}>{c}</th>)}
              </tr></thead>
              <tbody>
                {shown.map((rec, i) => (
                  <tr key={i}>
                    {hasId && (
                      <td>
                        <input type="checkbox" aria-label={`Select ${String(rec.Id)}`}
                          checked={selectedIds.has(String(rec.Id))}
                          onChange={(e) => {
                            const next = new Set(selectedIds);
                            if (e.target.checked) next.add(String(rec.Id));
                            else next.delete(String(rec.Id));
                            setSelectedIds(next);
                          }} />
                      </td>
                    )}
                    {columns.map((c) => (
                      <td key={c}>
                        {c === 'Id' && objectName ? (
                          <button className="link" title="View record"
                            onClick={async () => {
                              const data = await act('record',
                                () => api.getRecord(org.target, objectName, String(rec.Id)));
                              if (data) setRecordView(data);
                            }}>
                            {String(rec[c] ?? '')}
                          </button>
                        ) : typeof rec[c] === 'object'
                          ? JSON.stringify(rec[c]) : String(rec[c] ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {running && !result && <Skeleton rows={4} label="Running query" />}
      {result && result.records.length === 0 && (
        <EmptyState icon="search" title="No records returned"
          text="Try loosening the WHERE clause or check the object name." />
      )}
      {recordView && (
        <RecordViewer org={org} act={act} detail={recordView}
          onClose={() => setRecordView(null)} />
      )}
    </section>
  );
}

function RecordViewer({ org, act, detail, onClose }: {
  org: Org; act: Act; detail: RecordDetail; onClose: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [running, setRunning] = useState(false);
  const changes = Object.entries(draft).filter(
    ([f, v]) => v !== String(detail.record[f] ?? ''));
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="subpanel record-viewer">
      <div className="row record-head">
        <h3>{detail.objectName} · <span className="mono" title={String(detail.record.Id ?? '')}>
          {String(detail.record.Id ?? '')}</span>
          {detail.record.Id !== undefined && (
            <CopyButton value={String(detail.record.Id)} label="record Id" />
          )}
        </h3>
        {!editing && (
          <button disabled={!detail.editableFields.length}
            title={detail.editableFields.length ? '' : 'No editable fields'}
            onClick={() => {
              const d: Record<string, string> = {};
              for (const f of detail.editableFields)
                d[f] = detail.record[f] === null || detail.record[f] === undefined
                  ? '' : String(detail.record[f]);
              setDraft(d); setEditing(true);
            }}>
            Edit
          </button>
        )}
        <button onClick={onClose}>Close</button>
      </div>
      <dl className="record-fields">
        {Object.entries(detail.record).map(([field, value]) => (
          <div key={field} className="record-field">
            <dt><code title={field}>{field}</code></dt>
            <dd>
              {editing && detail.editableFields.includes(field) ? (
                <input value={draft[field] ?? ''} aria-label={field}
                  onChange={(e) => setDraft({ ...draft, [field]: e.target.value })} />
              ) : (
                <span className="fact-value"
                  title={value !== null && typeof value === 'object'
                    ? JSON.stringify(value) : String(value ?? '')}>
                  {value !== null && typeof value === 'object'
                    ? JSON.stringify(value) : String(value ?? '')}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {editing && (
        <>
          {changes.length > 0 && (
            <pre className="output">{changes.map(([f, v]) =>
              `${f}: ${String(detail.record[f] ?? '')} → ${v}`).join('\n')}</pre>
          )}
          <div className="row">
            <button className="primary" disabled={running || !changes.length}
              onClick={async () => {
                if (!await confirmAction(
                  `Save ${changes.length} change(s) to this ${detail.objectName} ` +
                  `in ${org.target}${isProduction(org) ? ' (PRODUCTION)' : ''}?`)) return;
                setRunning(true);
                const data = await act('update-record',
                  () => api.updateRecordFields(org.target, detail.objectName,
                    String(detail.record.Id), Object.fromEntries(changes)),
                  'Record updated.');
                setRunning(false);
                if (data) { setEditing(false); onClose(); }
              }}>
              {running ? <Spinner label="Saving…" /> : 'Save changes'}
            </button>
            <button onClick={() => setEditing(false)}>Cancel edit</button>
          </div>
        </>
      )}
    </div>
  );
}

function ApexPanel({ org, act }: { org: Org; act: Act }) {
  const [code, setCode] = useState("System.debug('Hello from OrgDesk');");
  const [output, setOutput] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const editorRef = useRef<HTMLTextAreaElement>(null);
  const selection = () => {
    const el = editorRef.current;
    if (!el || el.selectionStart === el.selectionEnd) return '';
    return code.slice(el.selectionStart, el.selectionEnd);
  };
  const [hasSelection, setHasSelection] = useState(false);
  async function run(toRun: string) {
    if (isProduction(org) && !await confirmAction(
      `Run this Apex in production org ${org.target}?`)) return;
    setRunning(true);
    const data = await act('apex', () => api.runApex(org.target, toRun));
    setRunning(false);
    if (data) setOutput(JSON.stringify(data, null, 2));
  }
  return (
    <section className="card">
      <label htmlFor="apex">Anonymous Apex against {org.target}</label>
      {isProduction(org) && (
        <div className="banner error">
          This is a production org. Apex you run here executes for real — double-check it.
        </div>
      )}
      <div onSelect={() => setHasSelection(Boolean(selection()))}>
        <CodeEditor id="apex" rows={8} value={code} onChange={setCode}
          textareaRef={editorRef} />
      </div>
      <SavedBar storageKey="orgdesk-saved-apex" current={code}
        onLoad={setCode} label="scripts" />
      <div className="row">
        <button className="primary" disabled={running || !code.trim()}
          onClick={() => void run(code)}>
          {running ? <Spinner label="Running…" /> : 'Run Apex'}
        </button>
        <button disabled={running || !hasSelection}
          title={hasSelection ? '' : 'Select some code first'}
          onClick={() => void run(selection())}>
          Run selection
        </button>
      </div>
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
      {running && !limits && <Skeleton rows={5} label="Loading org limits" />}
      {limits && limits.length === 0 && (
        <EmptyState compact icon="database" title="No limits reported"
          text="Salesforce returned no org limits for this org." />
      )}
      {limits && limits.length > 0 && (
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
      <div className="row rename-row">
        <input id="rename-alias-input" placeholder={org.alias ?? 'New alias'} value={alias}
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
      <Toggle label="Include code coverage" checked={coverage} onChange={setCoverage} />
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [traceUserId, setTraceUserId] = useState('current');
  const [traceMinutes, setTraceMinutes] = useState(30);
  const load = useCallback(async () => {
    setRunning(true);
    const data = await act('logs', () => api.listLogs(org.target));
    setRunning(false);
    if (data) { setLogs(data); setBody(null); setSelectedIds(new Set()); }
  }, [org.target]); // eslint-disable-line react-hooks/exhaustive-deps
  async function deleteSelected(ids: string[]) {
    if (!await confirmAction(
      `Delete ${ids.length} debug log(s) from ${org.target}` +
      `${isProduction(org) ? ' (PRODUCTION)' : ''}?`)) return;
    setRunning(true);
    const data = await act('delete-logs', () => api.deleteLogs(org.target, ids),
      `Deleted ${ids.length} log(s).`);
    setRunning(false);
    if (data) void load();
  }
  return (
    <section className="card">
      <div className="row">
        <h3>Debug logs in {org.target}</h3>
        <button className="primary" disabled={running} onClick={() => void load()}>
          {running ? <Spinner label="Loading…" /> : logs ? 'Refresh logs' : 'Load debug logs'}
        </button>
        {logs && logs.length > 0 && (
          <>
            <button className="danger" disabled={running || !selectedIds.size}
              onClick={() => void deleteSelected([...selectedIds])}>
              Delete selected ({selectedIds.size})
            </button>
            <button className="danger" disabled={running}
              onClick={() => void deleteSelected(logs.map((l) => l.id))}>
              Delete all shown
            </button>
          </>
        )}
      </div>
      <div className="subpanel">
        <h3>Turn on logging</h3>
        <div className="row">
          <PopupMenu ariaLabel="User to trace"
            value={traceUserId === 'current' ? 'current' : 'other'}
            options={[
              { value: 'current', label: 'Current user (me)' },
              { value: 'other', label: 'Another user (enter Id)' },
            ]}
            onChange={(v) => setTraceUserId(v === 'current' ? 'current' : '')} />
          {traceUserId !== 'current' && (
            <input placeholder="User Id (005…)" value={traceUserId}
              onChange={(e) => setTraceUserId(e.target.value)} aria-label="User Id" />
          )}
          <PopupMenu ariaLabel="Logging duration" value={String(traceMinutes)}
            options={[
              { value: '30', label: '30 minutes' },
              { value: '120', label: '2 hours' },
              { value: '1440', label: '24 hours' },
            ]}
            onChange={(v) => setTraceMinutes(Number(v))} />
          <button className="primary" disabled={running || !traceUserId.trim()}
            onClick={async () => {
              setRunning(true);
              const data = await act('enable-logging',
                () => api.enableLogging(org.target, traceUserId.trim(), traceMinutes),
                'Debug logging turned on.');
              setRunning(false);
              if (data) void load();
            }}>
            Turn on logging
          </button>
        </div>
        <p className="muted small">
          Creates a TraceFlag (USER_DEBUG). Needs a DebugLevel in the org —
          opening Developer Console once creates one.
        </p>
      </div>
      {running && !logs && <Skeleton rows={5} label="Loading debug logs" />}
      {logs && logs.length === 0 && (
        <EmptyState icon="fileText" title="No debug logs"
          text="Turn on logging above, run some Apex, then refresh." />
      )}
      {logs && logs.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr>
              <th aria-label="Select" /><th>Started</th><th>Operation</th>
              <th>Status</th><th>Size</th><th />
            </tr></thead>
            <tbody>
              {logs.map((log) => (
                <tr key={log.id}>
                  <td>
                    <input type="checkbox" aria-label={`Select log ${log.id}`}
                      checked={selectedIds.has(log.id)}
                      onChange={(e) => {
                        const next = new Set(selectedIds);
                        if (e.target.checked) next.add(log.id);
                        else next.delete(log.id);
                        setSelectedIds(next);
                      }} />
                  </td>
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
    if (kind === 'deploy' && !await confirmAction(
      `Deploy to ${org.target}${production ? ' — this is a PRODUCTION org' : ''}?`)) return;
    if (kind === 'retrieve' && !await confirmAction(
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
      <PopupMenu id="test-level" ariaLabel="Test level for deploy"
        value={testLevel} className="popup-field"
        options={['NoTestRun', 'RunLocalTests', 'RunAllTestsInOrg',
          'RunSpecifiedTests'].map((v) => ({ value: v, label: v }))}
        onChange={(v) => setTestLevel(v as TestLevel)} />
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
      <DeploymentsSection org={org} act={act} />
      <CompareSection org={org} act={act} projectDir={projectDir}
        sourceDir={sourceDir} metadata={metadata} />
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
        <div className="donate-heart" aria-hidden><Icon name="heart" size={26} /></div>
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
  if (!records.length) return (
    <EmptyState compact icon="inbox" title="No records"
      text="Nothing was returned for this org." />
  );
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {records.map((rec, i) => (
            <tr key={i}>{cols.map((c) => (
              <td key={c} title={cellText(rec[c])}>
                <span className="cell-clip">{cellText(rec[c])}</span>
              </td>
            ))}</tr>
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
  const [view, setView] = useState<'fields' | 'diagram'>('fields');
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [diagram, setDiagram] = useState<SchemaObject[]>([]);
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
        <div className="segmented" role="tablist" aria-label="Schema view">
          <button className={view === 'fields' ? 'active' : ''}
            onClick={() => setView('fields')}>Fields</button>
          <button className={view === 'diagram' ? 'active' : ''}
            onClick={() => setView('diagram')}>Diagram</button>
        </div>
      </div>
      <input placeholder="Search objects… e.g. Account" value={search}
        onChange={(e) => setSearch(e.target.value)} aria-label="Search objects" />
      {view === 'diagram' && (
        <p className="muted small">
          Tick objects below, then Draw diagram. Lines are lookup /
          master-detail fields between the ticked objects.
        </p>
      )}
      {running && !objects && <Skeleton rows={4} label="Loading objects" />}
      <div className="object-list" role="listbox" aria-label="Objects">
        {shown.slice(0, 200).map((name) => (
          <span key={name} className="object-chip">
            {view === 'diagram' && (
              <input type="checkbox" aria-label={`Include ${name} in diagram`}
                checked={checked.has(name)}
                onChange={(e) => {
                  const next = new Set(checked);
                  if (e.target.checked) next.add(name); else next.delete(name);
                  setChecked(next);
                }} />
            )}
            <button className={selected?.name === name ? 'active' : ''}
              disabled={running} onClick={async () => {
                setRunning(true);
                const data = await act('describe', () => api.describeObject(org.target, name));
                setRunning(false);
                if (data) setSelected(data);
              }}>
              {name}
            </button>
          </span>
        ))}
        {objects && shown.length === 0 && (
          <EmptyState compact icon="search" title="No object matches"
            text="Try a different search." />
        )}
      </div>
      {view === 'diagram' && (
        <>
          <div className="row">
            <button className="primary" disabled={running || checked.size < 1}
              onClick={async () => {
                setRunning(true);
                const described: SchemaObject[] = [];
                for (const name of [...checked].slice(0, 12)) {
                  const data = await act('describe',
                    () => api.describeObject(org.target, name));
                  if (data) described.push(data);
                }
                setRunning(false);
                setDiagram(described);
              }}>
              {running ? <Spinner label="Describing…" /> : `Draw diagram (${checked.size} ticked, max 12)`}
            </button>
          </div>
          {diagram.length > 0 && <SchemaDiagram objects={diagram} />}
        </>
      )}
      {view === 'fields' && selected && (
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
                    <td title={f.name}><code className="cell-clip">{f.name}</code></td>
                    <td title={f.label ?? ''}><span className="cell-clip">{f.label ?? ''}</span></td>
                    <td>{f.type ?? ''}</td><td>{f.required ? 'Yes' : ''}</td>
                    <td title={f.referenceTo ?? ''}><span className="cell-clip">{f.referenceTo ?? ''}</span></td>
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

function SchemaDiagram({ objects }: { objects: SchemaObject[] }) {
  const CARD_W = 210;
  const [zoom, setZoom] = useState(1);
  const [copied, setCopied] = useState(false);
  const [positions, setPositions] = useState<Record<string, { x: number; y: number }>>(
    () => Object.fromEntries(objects.map((o, i) => [
      o.name, { x: 20 + (i % 3) * (CARD_W + 50), y: 20 + Math.floor(i / 3) * 240 },
    ])));
  useEffect(() => {
    setPositions(Object.fromEntries(objects.map((o, i) => [
      o.name, { x: 20 + (i % 3) * (CARD_W + 50), y: 20 + Math.floor(i / 3) * 240 },
    ])));
  }, [objects]);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ name: string; dx: number; dy: number } | null>(null);
  const names = new Set(objects.map((o) => o.name));
  const links: { from: string; to: string; field: string }[] = [];
  for (const obj of objects)
    for (const f of obj.fields)
      for (const ref of (f.referenceTo ?? '').split(',').map((x) => x.trim()))
        if (ref && names.has(ref) && ref !== obj.name)
          links.push({ from: ref, to: obj.name, field: f.name });
  const height = Math.max(300,
    ...objects.map((o) => (positions[o.name]?.y ?? 0) + 230));
  const width = Math.max(700,
    ...objects.map((o) => (positions[o.name]?.x ?? 0) + CARD_W + 30));
  return (
    <div className="subpanel">
      <div className="row">
        <button onClick={() => setZoom((z) => Math.min(2, z + 0.2))}>Zoom +</button>
        <button onClick={() => setZoom((z) => Math.max(0.4, z - 0.2))}>Zoom −</button>
        <span className="muted small">{Math.round(zoom * 100)}% · drag cards to arrange</span>
        <button onClick={async () => {
          try {
            await navigator.clipboard.writeText(buildMermaid(objects));
            setCopied(true);
          } catch { setCopied(false); }
        }}>{copied ? 'Copied ✓' : 'Copy Mermaid'}</button>
        <button onClick={() => {
          if (svgRef.current)
            downloadText('orgdesk-schema.svg',
              new XMLSerializer().serializeToString(svgRef.current), 'image/svg+xml');
        }}>Download SVG</button>
      </div>
      <div className="diagram-wrap">
        <svg ref={svgRef} width={width * zoom} height={height * zoom}
          viewBox={`0 0 ${width} ${height}`} role="img"
          aria-label="Schema diagram"
          onPointerMove={(e) => {
            if (!drag.current || !svgRef.current) return;
            const rect = svgRef.current.getBoundingClientRect();
            const x = (e.clientX - rect.left) / zoom - drag.current.dx;
            const y = (e.clientY - rect.top) / zoom - drag.current.dy;
            setPositions((prev) => ({
              ...prev,
              [drag.current!.name]: { x: Math.max(0, x), y: Math.max(0, y) },
            }));
          }}
          onPointerUp={() => { drag.current = null; }}>
          {links.map((link, i) => {
            const a = positions[link.from]; const b = positions[link.to];
            if (!a || !b) return null;
            return (
              <g key={i}>
                <line x1={a.x + CARD_W / 2} y1={a.y + 30}
                  x2={b.x + CARD_W / 2} y2={b.y + 30}
                  stroke="#0176d3" strokeWidth={1.5} />
                <text x={(a.x + b.x) / 2 + CARD_W / 2}
                  y={(a.y + b.y) / 2 + 24} fontSize={11} fill="#0176d3"
                  textAnchor="middle">{link.field}</text>
              </g>
            );
          })}
          {objects.map((obj) => {
            const pos = positions[obj.name] ?? { x: 20, y: 20 };
            const fields = obj.fields.slice(0, 10);
            const cardH = 34 + fields.length * 17 + 8;
            return (
              <g key={obj.name} transform={`translate(${pos.x},${pos.y})`}
                onPointerDown={(e) => {
                  const rect = svgRef.current?.getBoundingClientRect();
                  if (!rect) return;
                  drag.current = {
                    name: obj.name,
                    dx: (e.clientX - rect.left) / zoom - pos.x,
                    dy: (e.clientY - rect.top) / zoom - pos.y,
                  };
                }}
                style={{ cursor: 'grab' }}>
                <rect width={CARD_W} height={cardH} rx={4}
                  fill="#ffffff" stroke="#c9c9c9" />
                <rect width={CARD_W} height={28} rx={4} fill="#032d42" />
                <text x={10} y={19} fontSize={13} fontWeight={700} fill="#ffffff">
                  {obj.name}
                </text>
                {fields.map((f, i) => (
                  <text key={f.name} x={10} y={48 + i * 17} fontSize={11.5}
                    fill="#181818">
                    {f.name} <tspan fill="#706e6b">{f.type ?? ''}</tspan>
                  </text>
                ))}
                {obj.fields.length > 10 && (
                  <text x={10} y={48 + fields.length * 17} fontSize={11}
                    fill="#706e6b">… {obj.fields.length - 10} more fields</text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function UsersPanel({ org, act }: { org: Org; act: Act }) {
  const [result, setResult] = useState<QueryResult | null>(null);
  const [filter, setFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [search, setSearch] = useState('');
  const [running, setRunning] = useState(false);
  const [selectedUser, setSelectedUser] = useState<Record<string, unknown> | null>(null);
  const [permSets, setPermSets] = useState<QueryResult | null>(null);
  const [permSetName, setPermSetName] = useState('');
  const [generated, setGenerated] = useState<{ username: string; password: string } | null>(null);
  const production = isProduction(org);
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
  const confirmProd = async (what: string) => await confirmAction(
    `${what} in ${org.target}${production ? ' — this is a PRODUCTION org' : ''}?`);
  async function loginAs(user: Record<string, unknown>) {
    const ok = await confirmAction(
      `Log in as ${cellText(user.Name)} in ${org.target}?` +
      '\n\nOpens your browser signed in as this user. The org must have ' +
      '"Administrators Can Log in as Any User" enabled in Setup (or the ' +
      'user must grant you login access), and you need Modify All Data / ' +
      'Manage Users permission.' +
      (production
        ? '\n\nThis is a PRODUCTION org — anything you do will be as this user.'
        : ''));
    if (!ok) return;
    setRunning(true);
    await act('login-as', () => api.loginAsUser(org.target, String(user.Id)),
      `Opening browser as ${cellText(user.Name)}…`);
    setRunning(false);
  }
  async function loadPermSets(user: Record<string, unknown>) {
    setRunning(true);
    const data = await act('permsets',
      () => api.listPermSets(org.target, String(user.Id)));
    setRunning(false);
    if (data) setPermSets(data);
  }
  return (
    <section className="card">
      <div className="row">
        <h3>Users in {org.target}</h3>
        <button disabled={running} onClick={() => void load()}>
          {running ? <Spinner label="Loading…" /> : 'Refresh users'}
        </button>
        {result && <span className="muted">{records.length} of {result.totalSize} user(s) · click a user for actions</span>}
      </div>
      <div className="row">
        <input placeholder="Search name, username, profile…" value={search}
          onChange={(e) => setSearch(e.target.value)} aria-label="Search users" />
        <PopupMenu value={filter} ariaLabel="Active filter"
          options={[
            { value: 'all', label: 'All users' },
            { value: 'active', label: 'Active only' },
            { value: 'inactive', label: 'Inactive only' },
          ]}
          onChange={(v) => setFilter(v as typeof filter)} />
      </div>
      {running && !result && <Skeleton rows={6} label="Loading users" />}
      {result && records.length === 0 && (
        <EmptyState icon="users" title="No users match"
          text="Try a different search or filter." />
      )}
      {result && records.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr>
              <th>Name</th><th>Username</th><th>Email</th><th>Profile</th>
              <th>Role</th><th>Active</th><th>Last login</th>
            </tr></thead>
            <tbody>
              {records.map((r) => (
                <tr key={String(r.Id)}
                  className={selectedUser?.Id === r.Id ? 'selected-row' : ''}
                  onClick={() => {
                    setSelectedUser(r); setPermSets(null); setGenerated(null);
                  }}>
                  <td title={cellText(r.Name)}>
                    <span className="user-name-cell">
                      <span className="cell-clip">{cellText(r.Name)}</span>
                      <button className="row-action login-as-btn"
                        disabled={running || r.IsActive !== true}
                        title={r.IsActive === true
                          ? `Log in as ${cellText(r.Name)} in the browser`
                          : 'Inactive users cannot be logged in as'}
                        onClick={(e) => { e.stopPropagation(); void loginAs(r); }}>
                        <Icon name="loginAs" size={14} /> Log in as
                      </button>
                    </span>
                  </td>
                  <td title={cellText(r.Username)}><span className="cell-clip">{cellText(r.Username)}</span></td>
                  <td title={cellText(r.Email)}><span className="cell-clip">{cellText(r.Email)}</span></td>
                  <td title={cellText(r.Profile)}><span className="cell-clip">{cellText(r.Profile)}</span></td>
                  <td>{cellText(r.UserRole)}</td><td>{cellText(r.IsActive)}</td>
                  <td title={r.LastLoginDate
                    ? new Date(String(r.LastLoginDate)).toLocaleString()
                    : 'Never logged in'}>{relativeTime(r.LastLoginDate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {selectedUser && (
        <div className="subpanel">
          <h3>{cellText(selectedUser.Name)}</h3>
          <dl className="facts user-facts">
            <Fact label="Username" value={cellText(selectedUser.Username)} copy />
            <Fact label="Email" value={cellText(selectedUser.Email)} copy />
            <Fact label="Profile" value={cellText(selectedUser.Profile)} />
            <Fact label="Role" value={cellText(selectedUser.UserRole)} />
            <Fact label="Active" value={cellText(selectedUser.IsActive)} />
            <Fact label="Last login" value={cellText(selectedUser.LastLoginDate)} />
          </dl>
          <div className="row user-actions">
            <button className="primary" disabled={running || selectedUser.IsActive !== true}
              title={selectedUser.IsActive === true
                ? 'Open the browser signed in as this user'
                : 'Inactive users cannot be logged in as'}
              onClick={() => void loginAs(selectedUser)}>
              <Icon name="loginAs" size={15} /> Log in as {cellText(selectedUser.Name)}
            </button>
            <button disabled={running} onClick={async () => {
              if (!(await confirmProd(`Freeze ${cellText(selectedUser.Name)} (blocks login, keeps license)`))) return;
              setRunning(true);
              await act('freeze',
                () => api.freezeUser(org.target, String(selectedUser.Id), true),
                'User frozen.');
              setRunning(false);
            }}>Freeze</button>
            <button disabled={running} onClick={async () => {
              if (!(await confirmProd(`Unfreeze ${cellText(selectedUser.Name)}`))) return;
              setRunning(true);
              await act('unfreeze',
                () => api.freezeUser(org.target, String(selectedUser.Id), false),
                'User unfrozen.');
              setRunning(false);
            }}>Unfreeze</button>
            <button disabled={running} onClick={async () => {
              if (!(await confirmProd(
                `Generate a new password for ${cellText(selectedUser.Username)}` +
                '\n\nWorks for scratch org users created locally with the CLI. ' +
                'The password is shown once here and never logged'))) return;
              setRunning(true);
              const data = await act('generate-password',
                () => api.generatePassword(org.target, String(selectedUser.Username)));
              setRunning(false);
              if (data) setGenerated(data);
            }}>Generate password</button>
            <button disabled={running}
              onClick={() => void loadPermSets(selectedUser)}>
              Permission sets
            </button>
          </div>
          {generated && (
            <div className="banner ok">
              Password for {generated.username}: <code>{generated.password}</code>{' '}
              <button onClick={() => void navigator.clipboard.writeText(generated.password)}>
                Copy
              </button>{' '}
              <button onClick={() => setGenerated(null)}>Hide</button>
              <div className="muted small">Shown once — copy it now. It is not in the command log.</div>
            </div>
          )}
          {permSets && (
            <>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Permission set</th><th /></tr></thead>
                  <tbody>
                    {permSets.records.map((r) => (
                      <tr key={String(r.Id)}>
                        <td>{cellText(r.PermissionSet)}</td>
                        <td>
                          <button className="danger" disabled={running}
                            onClick={async () => {
                              if (!(await confirmProd(
                                `Remove ${cellText(r.PermissionSet)} from ${cellText(selectedUser.Name)}`))) return;
                              setRunning(true);
                              const data = await act('remove-permset',
                                () => api.removePermSet(org.target, String(r.Id)),
                                'Permission set removed.');
                              setRunning(false);
                              if (data) void loadPermSets(selectedUser);
                            }}>Remove</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="row">
                <input placeholder="Permission set API name, e.g. Sales_Console_User"
                  value={permSetName} aria-label="Permission set API name"
                  onChange={(e) => setPermSetName(e.target.value)} />
                <button className="primary" disabled={running || !permSetName.trim()}
                  onClick={async () => {
                    if (!(await confirmProd(
                      `Assign ${permSetName.trim()} to ${cellText(selectedUser.Name)}`))) return;
                    setRunning(true);
                    const data = await act('assign-permset',
                      () => api.assignPermSet(org.target,
                        String(selectedUser.Id), permSetName.trim()),
                      'Permission set assigned.');
                    setRunning(false);
                    if (data) { setPermSetName(''); void loadPermSets(selectedUser); }
                  }}>Assign</button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}

function JobsPanel({ org, act }: { org: Org; act: Act }) {
  const [jobs, setJobs] = useState<JobsResult | null>(null);
  const [running, setRunning] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const load = useCallback(async () => {
    setRunning(true);
    const data = await act('jobs', () => api.listJobs(org.target));
    setRunning(false);
    if (data) setJobs(data);
  }, [org.target]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!autoRefresh) return;
    const t = setInterval(() => void load(), 15_000);
    return () => clearInterval(t);
  }, [autoRefresh, load]);
  async function abort(id: string, what: string) {
    if (!await confirmAction(
      `${what} in ${org.target}${isProduction(org) ? ' (PRODUCTION)' : ''}?`)) return;
    setRunning(true);
    const data = await act('abort-job', () => api.abortJob(org.target, id),
      'Job aborted.');
    setRunning(false);
    if (data) void load();
  }
  const abortable = (status: unknown) =>
    ['Queued', 'Holding', 'Preparing', 'Processing'].includes(String(status));
  return (
    <section className="card">
      <div className="row">
        <h3>Jobs in {org.target}</h3>
        <button disabled={running} onClick={() => void load()}>
          {running ? <Spinner label="Loading…" /> : 'Refresh jobs'}
        </button>
        <Toggle label="Auto-refresh every 15s" checked={autoRefresh} onChange={setAutoRefresh} />
      </div>
      {running && !jobs && <Skeleton rows={6} label="Loading jobs" />}
      {jobs && (
        <>
          <h3>Scheduled jobs</h3>
          {jobs.scheduledJobs.length === 0 && (
            <EmptyState compact icon="briefcase" title="No scheduled jobs"
              text="Nothing is scheduled to run in this org." />
          )}
          {jobs.scheduledJobs.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr>
                <th>Name</th><th>State</th><th>Next fire</th><th>Previous fire</th><th />
              </tr></thead>
              <tbody>
                {jobs.scheduledJobs.map((r) => (
                  <tr key={String(r.Id)}>
                    <td>{cellText(r.CronJobDetail)}</td><td>{cellText(r.State)}</td>
                    <td>{cellText(r.NextFireTime)}</td>
                    <td>{cellText(r.PreviousFireTime)}</td>
                    <td>
                      <button className="danger" disabled={running}
                        onClick={() => void abort(String(r.Id),
                          `Unschedule "${cellText(r.CronJobDetail)}"`)}>Unschedule</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
          <h3>Recent async Apex jobs</h3>
          {jobs.asyncJobs.length === 0 && (
            <EmptyState compact icon="briefcase" title="No async jobs"
              text="No batch, queueable or future jobs ran recently." />
          )}
          {jobs.asyncJobs.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead><tr>
                <th>Type</th><th>Status</th><th>Detail</th><th>Created</th>
                <th>Completed</th><th>Errors</th><th />
              </tr></thead>
              <tbody>
                {jobs.asyncJobs.map((r) => (
                  <tr key={String(r.Id)}>
                    <td>{cellText(r.JobType)}</td><td>{cellText(r.Status)}</td>
                    <td>{cellText(r.ExtendedStatus)}</td>
                    <td>{cellText(r.CreatedDate)}</td>
                    <td>{cellText(r.CompletedDate)}</td>
                    <td>{cellText(r.NumberOfErrors)}</td>
                    <td>
                      {abortable(r.Status) && (
                        <button className="danger" disabled={running}
                          onClick={() => void abort(String(r.Id),
                            `Abort this ${cellText(r.JobType)} job`)}>Abort</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </>
      )}
    </section>
  );
}

function PackagesPanel({ org, act }: { org: Org; act: Act }) {
  const [packages, setPackages] = useState<InstalledPackage[] | null>(null);
  const [running, setRunning] = useState(false);
  const [packageId, setPackageId] = useState('');
  const [devHubPackages, setDevHubPackages] = useState<QueryResult | null>(null);
  const [versions, setVersions] = useState<QueryResult | null>(null);
  const load = useCallback(async () => {
    setRunning(true);
    const data = await act('packages', () => api.listPackages(org.target));
    setRunning(false);
    if (data) setPackages(data);
  }, [org.target]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); }, [load]);
  const isDevHub = org.isDevHub || org.isDefaultDevHub || org.kind === 'devhub';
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
      <div className="subpanel">
        <h3>Install package</h3>
        <div className="row">
          <input placeholder="Package version ID (04t…)" value={packageId}
            onChange={(e) => setPackageId(e.target.value)}
            aria-label="Package version ID" />
          <button className="primary" disabled={running || !packageId.trim()}
            onClick={async () => {
              if (!await confirmAction(
                `Install package ${packageId.trim()} into ${org.target}` +
                `${isProduction(org) ? ' — this is a PRODUCTION org' : ''}?`)) return;
              setRunning(true);
              const data = await act('install-package',
                () => api.installPackage(org.target, packageId.trim()),
                'Package installed.');
              setRunning(false);
              if (data) { setPackageId(''); void load(); }
            }}>
            {running ? <Spinner label="Installing… (can take minutes)" /> : 'Install'}
          </button>
        </div>
      </div>
      {isDevHub && (
        <div className="subpanel">
          <h3>Dev Hub packages</h3>
          <div className="row">
            <button disabled={running} onClick={async () => {
              setRunning(true);
              const [pkgs, vers] = await Promise.all([
                act('devhub-packages', () => api.listDevHubPackages(org.target)),
                act('package-versions', () => api.listPackageVersions(org.target)),
              ]);
              setRunning(false);
              if (pkgs) setDevHubPackages(pkgs);
              if (vers) setVersions(vers);
            }}>
              {running ? <Spinner label="Loading…" /> : 'Load Dev Hub packages & versions'}
            </button>
          </div>
          {devHubPackages && (
            <>
              <h3>Packages</h3>
              <RecordsTable records={devHubPackages.records}
                columns={['Name', 'NamespacePrefix', 'Description', 'Id']} />
            </>
          )}
          {versions && (
            <>
              <h3>Versions</h3>
              <RecordsTable records={versions.records}
                columns={['Package2Name', 'Version', 'IsReleased', 'SubscriberPackageVersionId']} />
            </>
          )}
        </div>
      )}
    </section>
  );
}

function ImportExportPanel({ org, orgs, act }: { org: Org; orgs: Org[]; act: Act }) {
  const [exportObject, setExportObject] = useState('Account');
  const [exportFields, setExportFields] = useState('Id, Name');
  const [exportFormat, setExportFormat] = useState<'csv' | 'xlsx' | 'json'>('csv');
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
    if (bad) { infoAlert(bad); return; }
    setRunning('export');
    const soql = `SELECT ${fields.join(', ')} FROM ${exportObject.trim()} LIMIT 2000`;
    const data = await act('export', () => api.query(org.target, soql));
    setRunning(null);
    if (data) {
      if (data.records.length) {
        if (exportFormat === 'csv')
          downloadCsv(org.target, data, `${exportObject.trim()}.csv`);
        else if (exportFormat === 'xlsx')
          downloadExcel(data.records, `${exportObject.trim()}.xlsx`);
        else downloadText(`${exportObject.trim()}.json`,
          JSON.stringify(data.records, null, 2), 'application/json');
      }
      setResult({ exported: data.records.length, object: exportObject.trim() });
    }
  }

  async function doImport() {
    const bad = validateApiName(importObject) ??
      validateApiName(externalId || 'Id', 'External ID field');
    if (bad) { infoAlert(bad); return; }
    if (!await confirmAction(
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
      <h3>Export</h3>
      <label htmlFor="export-object">Object</label>
      <input id="export-object" value={exportObject}
        onChange={(e) => setExportObject(e.target.value)} />
      <label htmlFor="export-fields">Fields (comma separated, max 2000 rows)</label>
      <input id="export-fields" value={exportFields}
        onChange={(e) => setExportFields(e.target.value)} />
      <div className="row">
        <PopupMenu ariaLabel="Export format" value={exportFormat}
          options={[
            { value: 'csv', label: 'CSV' },
            { value: 'xlsx', label: 'Excel (.xlsx)' },
            { value: 'json', label: 'JSON' },
          ]}
          onChange={(v) => setExportFormat(v as typeof exportFormat)} />
        <button className="primary" disabled={running !== null}
          onClick={() => void doExport()}>
          {running === 'export' ? <Spinner label="Exporting…" /> : 'Export'}
        </button>
      </div>
      <div className="subpanel">
        <h3>Import CSV / Excel (upsert)</h3>
        <label htmlFor="import-object">Object</label>
        <input id="import-object" value={importObject}
          onChange={(e) => setImportObject(e.target.value)} />
        <label htmlFor="external-id">External ID field (match rows on this)</label>
        <input id="external-id" value={externalId}
          onChange={(e) => setExternalId(e.target.value)} />
        <label htmlFor="import-file">CSV or Excel file (first sheet, header row)</label>
        <input id="import-file" type="file"
          accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            setCsvName(file.name);
            if (/\.xlsx?$/i.test(file.name)) {
              const XLSX = await import('xlsx');
              const book = XLSX.read(await file.arrayBuffer());
              const sheet = book.Sheets[book.SheetNames[0]];
              setCsvText(XLSX.utils.sheet_to_csv(sheet));
            } else {
              setCsvText(await file.text());
            }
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
      <CopyRecordsSection org={org} orgs={orgs} act={act} />
      {result && <pre className="output">{JSON.stringify(result, null, 2)}</pre>}
    </section>
  );
}

function CopyRecordsSection({ org, orgs, act }: {
  org: Org; orgs: Org[]; act: Act;
}) {
  const [target, setTarget] = useState('');
  const [objectName, setObjectName] = useState('Account');
  const [where, setWhere] = useState('');
  const [limit, setLimit] = useState(200);
  const [mode, setMode] = useState<'insert' | 'upsert-id'>('insert');
  const [check, setCheck] = useState<CopyCheck | null>(null);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const targetOrg = orgs.find((o) => o.target === target);
  return (
    <div className="subpanel">
      <h3>Copy records to another org</h3>
      <p className="muted small">
        Copies from <strong>{org.target}</strong> (selected org) into the target.
        Formula, audit and read-only fields are skipped. Lookup IDs are kept
        as-is — that works production → sandbox, but lookups may not resolve
        between unrelated orgs.
      </p>
      <label htmlFor="copy-target">Target org</label>
      <PopupMenu id="copy-target" ariaLabel="Target org" value={target}
        className="popup-field"
        options={[{ value: '', label: 'Pick a target org…' },
          ...orgs.filter((o) => o.target !== org.target).map((o) => ({
            value: o.target, label: `${o.target} (${o.kind})`,
          }))]}
        onChange={(v) => { setTarget(v); setCheck(null); }} />
      <label htmlFor="copy-object">Object</label>
      <input id="copy-object" value={objectName}
        onChange={(e) => { setObjectName(e.target.value); setCheck(null); }} />
      <label htmlFor="copy-where">WHERE condition (optional, without the word WHERE)</label>
      <input id="copy-where" placeholder="Industry = 'Technology'" value={where}
        onChange={(e) => { setWhere(e.target.value); setCheck(null); }} />
      <div className="row">
        <label>Limit{' '}
          <input type="number" min={1} max={10000} value={limit}
            style={{ width: 90 }} aria-label="Copy limit"
            onChange={(e) => setLimit(Number(e.target.value))} />
        </label>
        <PopupMenu ariaLabel="Copy mode" value={mode}
          options={[
            { value: 'insert', label: 'Insert new records' },
            { value: 'upsert-id', label: 'Upsert on Id (sandbox copy)' },
          ]}
          onChange={(v) => setMode(v as typeof mode)} />
        <button disabled={running !== null || !target}
          onClick={async () => {
            setRunning('check');
            const data = await act('copy-check',
              () => api.copyCheck(org.target, target, objectName.trim(), where, limit));
            setRunning(null);
            if (data) setCheck(data);
          }}>
          {running === 'check' ? <Spinner label="Checking…" /> : 'Check first'}
        </button>
        <button className="primary" disabled={running !== null || !target || !check}
          title={check ? '' : 'Run Check first'}
          onClick={async () => {
            if (!await confirmAction(
              `Copy up to ${check?.sourceCount ?? limit} ${objectName.trim()} ` +
              `record(s) from ${org.target} to ${target}` +
              `${targetOrg && isProduction(targetOrg) ? ' — TARGET IS PRODUCTION' : ''}?\n\n` +
              (mode === 'insert'
                ? 'New records will be inserted (duplicates possible).'
                : 'Records are upserted on Id; matching records will be updated.'))) return;
            setRunning('copy');
            const data = await act('copy-records',
              () => api.copyRecords(org.target, target, objectName.trim(),
                where, limit, mode),
              'Copy finished.');
            setRunning(null);
            if (data) setResult(data);
          }}>
          {running === 'copy' ? <Spinner label="Copying… (Bulk API)" /> : 'Copy records'}
        </button>
      </div>
      {check && (
        <p className="muted">
          Source matches: {check.sourceCount} · target has {check.targetCount}{' '}
          {objectName.trim()} record(s) · {check.existingIds.length} of the source
          Ids already exist in target · fields copied: {check.fields.join(', ')}
        </p>
      )}
      {result && <pre className="output">{JSON.stringify(result, null, 2)}</pre>}
    </div>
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
      <CodeEditor id="graphql" rows={12} value={queryText} onChange={setQueryText} />
      <div className="row">
        <button className="primary" disabled={running || !queryText.trim()}
          onClick={async () => {
            if (/\bmutation\b/.test(queryText) && !await confirmAction(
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
  const [sourceName, setSourceName] = useState('');
  const [refreshName, setRefreshName] = useState('');
  const [refreshConfirm, setRefreshConfirm] = useState('');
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
        <label htmlFor="sandbox-source">Clone from existing sandbox (optional)</label>
        <input id="sandbox-source" placeholder="Source sandbox name, e.g. UAT"
          value={sourceName} onChange={(e) => setSourceName(e.target.value)} />
        <label htmlFor="sandbox-license">License type</label>
        <PopupMenu id="sandbox-license" ariaLabel="License type"
          value={licenseType} className="popup-field"
          options={[
            { value: 'Developer', label: 'Developer' },
            { value: 'Developer_Pro', label: 'Developer Pro' },
            { value: 'Partial', label: 'Partial' },
            { value: 'Full', label: 'Full' },
          ]}
          onChange={(v) => setLicenseType(v as SandboxLicenseType)} />
        <div className="row">
          <button className="primary" disabled={running !== null || !name.trim()}
            onClick={async () => {
              const bad = validateSandboxName(name);
              if (bad) { infoAlert(bad); return; }
              if (!await confirmAction(
                `Create ${licenseType} sandbox "${name.trim()}" ` +
                `${sourceName.trim() ? `cloned from "${sourceName.trim()}" ` : ''}` +
                `from ${org.target}?\n\n` +
                'This uses one of your sandbox licenses and can take a while ' +
                'to finish copying.')) return;
              setRunning('create');
              const data = await act('create-sandbox',
                () => api.createSandbox(org.target, name.trim(), licenseType,
                  sourceName.trim() || undefined),
                `Sandbox ${name.trim()} creation started.`);
              setRunning(null);
              if (data) setOutput(JSON.stringify(data, null, 2));
            }}>
            {running === 'create' ? <Spinner label="Starting…" /> : 'Create sandbox'}
          </button>
        </div>
      </div>
      <div className="subpanel">
        <h3>Refresh sandbox</h3>
        <p className="muted small">
          Refresh re-copies the sandbox from its source and replaces its data.
          Type the sandbox name again to confirm.
        </p>
        <div className="row">
          <input placeholder="Sandbox name, e.g. UAT" value={refreshName}
            onChange={(e) => setRefreshName(e.target.value)}
            aria-label="Sandbox name to refresh" />
          <input placeholder="Type the name again" value={refreshConfirm}
            onChange={(e) => setRefreshConfirm(e.target.value)}
            aria-label="Confirm sandbox name" />
          <button className="danger"
            disabled={running !== null || !refreshName.trim() ||
              refreshConfirm.trim() !== refreshName.trim()}
            onClick={async () => {
              setRunning('refresh-sandbox');
              const data = await act('refresh-sandbox',
                () => api.refreshSandbox(org.target, refreshName.trim()),
                `Sandbox ${refreshName.trim()} refresh started.`);
              setRunning(null);
              if (data) setOutput(JSON.stringify(data, null, 2));
            }}>
            {running === 'refresh-sandbox'
              ? <Spinner label="Starting refresh…" /> : 'Refresh sandbox'}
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
          <PopupMenu ariaLabel="Pick a sandbox org" value=""
            placeholder="Pick from org list…"
            options={orgs.filter((o) => o.isSandbox).map((o) => ({
              value: o.target, label: o.target,
            }))}
            onChange={setDeleteTarget} />
        </div>
        <div className="row">
          <button className="danger" disabled={running !== null || !deleteTarget.trim()}
            onClick={async () => {
              if (!await confirmAction(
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
          if (!await confirmAction(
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
  const [running, setRunning] = useState<string | null>(null);
  const [history, setHistory] = useState<BackupHistoryEntry[] | null>(null);
  const [restoreFolder, setRestoreFolder] = useState('');
  const [restoreObject, setRestoreObject] = useState('Account');
  const [restoreInfo, setRestoreInfo] = useState<string | null>(null);
  const [schedule, setSchedule] = useState<{ freq: string; time: string; lastRun: string }>(
    () => {
      try {
        return JSON.parse(localStorage.getItem('orgdesk-backup-schedule') ??
          '{"freq":"off","time":"09:00","lastRun":""}');
      } catch { return { freq: 'off', time: '09:00', lastRun: '' }; }
    });

  const runBackupAll = useCallback(async () => {
    if (!folder.trim()) return;
    setRunning('all');
    const data = await act('backup-all', () => api.backupAll(org.target, folder),
      `Full backup of ${org.target} finished.`);
    setRunning(null);
    if (data) {
      setResult({
        files: data.manifest.objects.map((o) => `${data.folder}/${o.file}`),
        metadataRetrieved: false, errors: data.manifest.errors,
      });
      setRestoreFolder(data.folder);
    }
  }, [folder, org.target]); // eslint-disable-line react-hooks/exhaustive-deps

  // Scheduled backup runs only while OrgDesk is open.
  useEffect(() => {
    localStorage.setItem('orgdesk-backup-schedule', JSON.stringify(schedule));
  }, [schedule]);
  useEffect(() => {
    if (schedule.freq === 'off' || !folder.trim()) return;
    const check = () => {
      const now = new Date();
      const [hh, mm] = schedule.time.split(':').map(Number);
      const due = new Date(now); due.setHours(hh || 9, mm || 0, 0, 0);
      const last = schedule.lastRun ? new Date(schedule.lastRun) : null;
      const interval = schedule.freq === 'daily' ? 86400_000 : 7 * 86400_000;
      if (now >= due && (!last || now.getTime() - last.getTime() >= interval)) {
        setSchedule((s) => ({ ...s, lastRun: now.toISOString() }));
        void runBackupAll();
      }
    };
    check();
    const t = setInterval(check, 60_000);
    return () => clearInterval(t);
  }, [schedule, folder, runBackupAll]);

  return (
    <section className="card">
      <h3>Backup {org.target}</h3>
      <p className="muted small">
        Writes CSV files into a folder on this computer. Nothing is changed
        in the org.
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
      <Toggle label="Also retrieve metadata (Apex classes, triggers, LWC) into this folder" checked={includeMetadata} onChange={setIncludeMetadata} />
      <div className="row">
        <button className="primary" disabled={running !== null || !folder.trim()}
          onClick={async () => {
            const names = objects.split(',').map((o) => o.trim()).filter(Boolean);
            const bad = names.map((n) => validateApiName(n)).find(Boolean) ??
              (names.length ? null : 'Enter at least one object.');
            if (bad) { infoAlert(bad); return; }
            if (!await confirmAction(
              `Back up ${names.join(', ')} from ${org.target} into ${folder}?\n\n` +
              'Existing CSV files with the same names will be overwritten.')) return;
            setRunning('some');
            const data = await act('backup',
              () => api.backup(org.target, folder, names, includeMetadata),
              `Backup of ${org.target} finished.`);
            setRunning(null);
            if (data) setResult(data);
          }}>
          {running === 'some' ? <Spinner label="Backing up…" /> : `Back up ${org.target}`}
        </button>
        <button disabled={running !== null || !folder.trim()}
          onClick={async () => {
            if (await confirmAction(
              `Back up ALL objects from ${org.target}?\n\n` +
              'Every object with records is exported (up to 2000 rows each) ' +
              'into a new timestamped folder with a backup.json manifest. ' +
              'This can take a while.'))
              void runBackupAll();
          }}>
          {running === 'all'
            ? <Spinner label="Backing up all objects…" /> : 'Back up all objects'}
        </button>
        <button disabled={running !== null || !folder.trim()}
          onClick={async () => {
            setRunning('history');
            const data = await act('backup-history',
              () => api.backupHistory(folder));
            setRunning(null);
            if (data) setHistory(data);
          }}>
          {running === 'history' ? <Spinner label="Scanning…" /> : 'Backup history'}
        </button>
      </div>
      <div className="row">
        <label>Scheduled full backup{' '}
          <PopupMenu ariaLabel="Backup schedule frequency"
            value={schedule.freq}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'daily', label: 'Daily' },
              { value: 'weekly', label: 'Weekly' },
            ]}
            onChange={(v) => setSchedule({ ...schedule, freq: v })} />
        </label>
        <input type="time" value={schedule.time} aria-label="Backup time"
          style={{ width: 120 }}
          onChange={(e) => setSchedule({ ...schedule, time: e.target.value })} />
        <span className="muted small">
          Runs while OrgDesk is open, into the folder above.
          {schedule.lastRun ? ` Last run: ${schedule.lastRun.slice(0, 16).replace('T', ' ')}` : ''}
        </span>
      </div>
      {history && (
        <div className="subpanel">
          <h3>Backup history</h3>
          {history.length === 0 && (
            <EmptyState compact icon="database" title="No backups found"
              text="No backup.json was found in that folder. Run a backup first." />
          )}
          {history.map((h) => (
            <div key={h.folder} className="row backup-history-row">
              <span>
                <strong>{h.manifest.createdAt.slice(0, 16).replace('T', ' ')}</strong>
                <span className="muted"> · {h.manifest.org} ·{' '}
                  {h.manifest.objects.length} object(s),{' '}
                  {h.manifest.objects.reduce((n, o) => n + o.count, 0)} record(s)
                </span>
                <div className="muted small backup-folder" title={h.folder}><code>{h.folder}</code></div>
              </span>
              <button onClick={() => setRestoreFolder(h.folder)}>
                Use for restore
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="subpanel">
        <h3>Restore from backup</h3>
        <label htmlFor="restore-folder">Backup folder (contains the CSVs)</label>
        <div className="row">
          <input id="restore-folder" placeholder="/path/to/orgdesk-backup-…"
            value={restoreFolder}
            onChange={(e) => setRestoreFolder(e.target.value)} />
          <button onClick={async () => {
            const chosen = await api.chooseFolder();
            if (chosen) setRestoreFolder(chosen);
          }}>Choose folder…</button>
        </div>
        <label htmlFor="restore-object">Object</label>
        <input id="restore-object" value={restoreObject}
          onChange={(e) => setRestoreObject(e.target.value)} />
        <div className="row">
          <button disabled={running !== null || !restoreFolder.trim()}
            onClick={async () => {
              setRunning('restore-check');
              const data = await act('restore-check',
                () => api.restoreCheck(org.target, restoreFolder, restoreObject.trim()));
              setRunning(null);
              if (data) setRestoreInfo(
                `Backup has ${data.backupCount} ${restoreObject.trim()} record(s); ` +
                `${org.target} currently has ${data.orgCount}.`);
            }}>
            {running === 'restore-check' ? <Spinner label="Checking…" /> : 'Compare counts'}
          </button>
          <button className="primary"
            disabled={running !== null || !restoreFolder.trim()}
            onClick={async () => {
              if (!await confirmAction(
                `Restore ${restoreObject.trim()} into ${org.target}` +
                `${isProduction(org) ? ' (PRODUCTION)' : ''}?\n\n` +
                'Records are upserted on Id from the backup CSV; ' +
                'matching records will be overwritten.')) return;
              setRunning('restore');
              const data = await act('restore',
                () => api.restoreBackup(org.target, restoreFolder, restoreObject.trim()),
                'Restore finished.');
              setRunning(null);
              if (data) setRestoreInfo(JSON.stringify(data));
            }}>
            {running === 'restore' ? <Spinner label="Restoring…" /> : 'Restore (upsert)'}
          </button>
        </div>
        {restoreInfo && <p className="muted">{restoreInfo}</p>}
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

function DeploymentsSection({ org, act }: { org: Org; act: Act }) {
  const [result, setResult] = useState<QueryResult | null>(null);
  const [running, setRunning] = useState(false);
  const load = useCallback(async () => {
    setRunning(true);
    const data = await act('deployments', () => api.listDeployments(org.target));
    setRunning(false);
    if (data) setResult(data);
  }, [org.target]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="subpanel">
      <div className="row">
        <h3>Deployment status in {org.target}</h3>
        <button disabled={running} onClick={() => void load()}>
          {running ? <Spinner label="Loading…" /> : result ? 'Refresh deployments' : 'Load deployments'}
        </button>
      </div>
      {result && (
        <div className="table-wrap">
          <table>
            <thead><tr>
              <th>Status</th><th>Created</th><th>Components</th>
              <th>Test errors</th><th>Job Id</th><th />
            </tr></thead>
            <tbody>
              {result.records.map((r) => (
                <tr key={String(r.Id)}>
                  <td>{cellText(r.Status)}</td>
                  <td>{cellText(r.CreatedDate)}</td>
                  <td>{cellText(r.NumberComponentsDeployed)} / {cellText(r.NumberComponentsTotal)}</td>
                  <td>{cellText(r.NumberTestErrors)}</td>
                  <td><code>{String(r.Id)}</code></td>
                  <td>
                    {['InProgress', 'Pending', 'Queued'].includes(String(r.Status)) && (
                      <button className="danger" disabled={running}
                        onClick={async () => {
                          if (!await confirmAction(
                            `Cancel deployment ${String(r.Id)} in ${org.target}?`)) return;
                          setRunning(true);
                          const data = await act('cancel-deploy',
                            () => api.cancelDeployment(org.target, String(r.Id)),
                            'Deployment cancel requested.');
                          setRunning(false);
                          if (data) void load();
                        }}>Cancel</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CompareSection({ org, act, projectDir, sourceDir, metadata }: {
  org: Org; act: Act; projectDir: string; sourceDir: string; metadata: string;
}) {
  const [result, setResult] = useState<CompareResult | null>(null);
  const [running, setRunning] = useState(false);
  return (
    <div className="subpanel">
      <div className="row">
        <h3>Compare with org</h3>
        <button disabled={running || !projectDir.trim()}
          title={projectDir.trim() ? '' : 'Choose your project folder above first'}
          onClick={async () => {
            setRunning(true);
            const data = await act('compare',
              () => api.compareDeploy(org.target, projectDir, sourceDir, metadata));
            setRunning(false);
            if (data) setResult(data);
          }}>
          {running ? <Spinner label="Retrieving & comparing…" /> : `Compare with ${org.target}`}
        </button>
      </div>
      <p className="muted small">
        Retrieves {metadata.trim() || 'ApexClass, ApexTrigger, LightningComponentBundle'}{' '}
        into a temp folder and diffs it against your project. Nothing is changed.
      </p>
      {result && (
        <>
          <p className="muted">
            {result.different.length} different · {result.onlyLocal.length} only
            local · {result.onlyOrg.length} only in org
          </p>
          {result.onlyLocal.length > 0 && (
            <p className="small">Only local: {result.onlyLocal.join(', ')}</p>
          )}
          {result.onlyOrg.length > 0 && (
            <p className="small">Only in org: {result.onlyOrg.join(', ')}</p>
          )}
          {result.different.map((d) => (
            <details key={d.file}>
              <summary><code>{d.file}</code></summary>
              <pre className="output">{d.diff}</pre>
            </details>
          ))}
          {result.different.length === 0 && result.onlyLocal.length === 0 &&
            result.onlyOrg.length === 0 && (
            <p className="muted">No differences found.</p>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- v0.5.0 shared helpers ---------- */

function downloadText(filename: string, text: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

async function downloadExcel(records: Record<string, unknown>[], filename: string) {
  const XLSX = await import('xlsx');
  const sheet = XLSX.utils.json_to_sheet(records.map((r) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r))
      out[k] = v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
    return out;
  }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Records');
  XLSX.writeFile(book, filename);
}

interface SavedItem { name: string; text: string; }
function loadSaved(key: string): SavedItem[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}
function storeSaved(key: string, items: SavedItem[]) {
  localStorage.setItem(key, JSON.stringify(items.slice(0, 30)));
}

const KEYWORDS = new Set((
  'select from where and or not in like order by group having limit offset ' +
  'insert update delete upsert public private protected global static void ' +
  'class trigger if else for while return new true false null this super ' +
  'query mutation subscription fragment on system string integer boolean ' +
  'list map set id'
).split(' '));

function highlighted(text: string) {
  const parts = text.split(
    /('(?:[^'\\]|\\.)*'|\/\/[^\n]*|\/\*[\s\S]*?\*\/|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g);
  return parts.map((part, i) => {
    if (!part) return null;
    let cls = '';
    if (part.startsWith("'")) cls = 'tok-string';
    else if (part.startsWith('//') || part.startsWith('/*')) cls = 'tok-comment';
    else if (/^\d/.test(part)) cls = 'tok-number';
    else if (KEYWORDS.has(part.toLowerCase())) cls = 'tok-keyword';
    return cls ? <span key={i} className={cls}>{part}</span> : part;
  });
}

/** Textarea with a highlighted <pre> behind it (same font/padding). */
function CodeEditor({ id, rows, value, onChange, textareaRef }: {
  id: string; rows: number; value: string;
  onChange: (v: string) => void;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const preRef = useRef<HTMLPreElement>(null);
  const innerRef = useRef<HTMLTextAreaElement>(null);
  const ref = textareaRef ?? innerRef;
  return (
    <div className="code-editor">
      <pre ref={preRef} aria-hidden>{highlighted(value)}{'\n'}</pre>
      <textarea id={id} rows={rows} value={value} ref={ref} spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => {
          if (preRef.current) {
            preRef.current.scrollTop = e.currentTarget.scrollTop;
            preRef.current.scrollLeft = e.currentTarget.scrollLeft;
          }
        }} />
    </div>
  );
}

function SavedBar({ storageKey, current, onLoad, label }: {
  storageKey: string; current: string;
  onLoad: (text: string) => void; label: string;
}) {
  const [items, setItems] = useState<SavedItem[]>(() => loadSaved(storageKey));
  const [name, setName] = useState('');
  return (
    <div className="row">
      <PopupMenu ariaLabel={`Saved ${label}`} value=""
        placeholder={`Saved ${label}…`}
        options={items.map((i) => ({ value: i.name, label: i.name }))}
        onChange={(v) => {
          const item = items.find((i) => i.name === v);
          if (item) onLoad(item.text);
        }} />
      <input placeholder={`Name to save this ${label}`} value={name}
        onChange={(e) => setName(e.target.value)} aria-label="Saved item name" />
      <button disabled={!name.trim() || !current.trim()} onClick={() => {
        const next = [{ name: name.trim(), text: current },
          ...items.filter((i) => i.name !== name.trim())];
        setItems(next); storeSaved(storageKey, next); setName('');
      }}>Save</button>
      <button disabled={!items.length} onClick={() => {
        const pick = window.prompt(`Delete which saved ${label}? Type its name:`);
        if (!pick) return;
        const next = items.filter((i) => i.name !== pick.trim());
        setItems(next); storeSaved(storageKey, next);
      }}>Delete saved</button>
    </div>
  );
}

function ScratchDialog({ orgs, selected, onClose, onDone, record }: {
  orgs: Org[]; selected: Org | null;
  onClose: () => void; onDone: (orgs: Org[]) => void;
  record: <T>(res: ActionResult<T>) => T | undefined;
}) {
  const devHubs = orgs.filter((o) => o.isDevHub || o.isDefaultDevHub);
  const [devHub, setDevHub] = useState(
    selected?.isDevHub ? selected.target : devHubs[0]?.target ?? '');
  const [alias, setAlias] = useState('');
  const [edition, setEdition] = useState<ScratchEdition>('developer');
  const [days, setDays] = useState(7);
  const [waiting, setWaiting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Create scratch org">
      <div className="dialog">
        <h2>Create scratch org</h2>
        <p className="muted">
          A temporary org from your Dev Hub. It expires automatically —
          delete it early to free the slot.
        </p>
        <label htmlFor="scratch-devhub">Dev Hub</label>
        <PopupMenu id="scratch-devhub" ariaLabel="Dev Hub" value={devHub}
          className="popup-field"
          options={[{ value: '', label: 'Pick a Dev Hub…' },
            ...orgs.map((o) => ({
              value: o.target,
              label: `${o.target}${o.isDevHub || o.isDefaultDevHub ? ' (Dev Hub)' : ''}`,
            }))]}
          onChange={setDevHub} />
        <label htmlFor="scratch-alias">Alias</label>
        <input id="scratch-alias" placeholder="feature-login" value={alias}
          onChange={(e) => setAlias(e.target.value)} />
        <label htmlFor="scratch-edition">Edition</label>
        <PopupMenu id="scratch-edition" ariaLabel="Edition" value={edition}
          className="popup-field"
          options={[
            { value: 'developer', label: 'Developer' },
            { value: 'enterprise', label: 'Enterprise' },
          ]}
          onChange={(v) => setEdition(v as ScratchEdition)} />
        <label htmlFor="scratch-days">Duration (days, 1–30)</label>
        <input id="scratch-days" type="number" min={1} max={30} value={days}
          onChange={(e) => setDays(Number(e.target.value))} />
        <div className="preview">
          <span>Will run</span>
          <code>{previewCommand('sf', commands.createScratch(
            devHub || '<dev-hub>', alias.trim() || '<alias>', edition, days || 7))}</code>
        </div>
        {formError && <div className="banner error">{formError}</div>}
        <div className="row end">
          <button onClick={onClose} disabled={waiting}>Cancel</button>
          <button className="primary" disabled={waiting || !devHub}
            onClick={async () => {
              const bad = validateAlias(alias) ??
                (days < 1 || days > 30 ? 'Duration must be 1–30 days.' : null);
              if (bad) { setFormError(bad); return; }
              setFormError(null); setWaiting(true);
              const data = record(await api.createScratch(devHub, alias.trim(), edition, days));
              setWaiting(false);
              if (data) onDone(data);
              else setFormError('Scratch org creation did not finish — see the command log.');
            }}>
            {waiting ? <Spinner label="Creating… (can take minutes)" /> : 'Create scratch org'}
          </button>
        </div>
      </div>
    </div>
  );
}

function CommandPalette({ orgs, tabs, onClose, onTab, onOrg, onAction }: {
  orgs: Org[]; tabs: readonly (readonly [Tab, string])[];
  onClose: () => void; onTab: (t: Tab) => void;
  onOrg: (target: string) => void;
  onAction: (a: 'add' | 'scratch' | 'refresh-status' | 'open') => void;
}) {
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const items = useMemo(() => {
    const all: { label: string; hint: string; run: () => void }[] = [
      ...tabs.map(([t, label]) => ({
        label, hint: 'Tab', run: () => onTab(t),
      })),
      ...orgs.map((o) => ({
        label: o.alias ?? o.username, hint: `Org · ${o.kind}`,
        run: () => onOrg(o.target),
      })),
      { label: 'Add org', hint: 'Action', run: () => onAction('add') },
      { label: 'Create scratch org', hint: 'Action', run: () => onAction('scratch') },
      { label: 'Refresh org status', hint: 'Action', run: () => onAction('refresh-status') },
      { label: 'Open selected org', hint: 'Action', run: () => onAction('open') },
    ];
    const q = query.trim().toLowerCase();
    return q ? all.filter((i) => i.label.toLowerCase().includes(q)) : all;
  }, [query, orgs, tabs, onTab, onOrg, onAction]);
  return (
    <div className="overlay palette-overlay" role="dialog" aria-modal="true"
      aria-label="Command palette" onClick={onClose}>
      <div className="dialog palette" onClick={(e) => e.stopPropagation()}>
        <input autoFocus placeholder="Search tabs, orgs, actions…"
          value={query} aria-label="Command palette search"
          onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault(); setIndex((i) => Math.min(i + 1, items.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault(); setIndex((i) => Math.max(i - 1, 0));
            } else if (e.key === 'Enter') {
              items[index]?.run();
            } else if (e.key === 'Escape') onClose();
          }} />
        <div className="palette-list" role="listbox">
          {items.slice(0, 30).map((item, i) => (
            <button key={`${item.hint}-${item.label}`}
              className={i === index ? 'active' : ''}
              onMouseEnter={() => setIndex(i)} onClick={item.run}>
              <span>{item.label}</span>
              <small className="muted">{item.hint}</small>
            </button>
          ))}
          {items.length === 0 && <p className="muted pad">No matches.</p>}
        </div>
        <p className="muted small">↑↓ to move · Enter to open · Esc to close · Ctrl/Cmd+1–9,0 switch tabs</p>
      </div>
    </div>
  );
}

function SettingsDialog({ hiddenTabs, setHiddenTabs, showCommandBar,
  setShowCommandBar, onClose }: {
  hiddenTabs: string[]; setHiddenTabs: (v: string[]) => void;
  showCommandBar: boolean; setShowCommandBar: (v: boolean) => void;
  onClose: () => void;
}) {
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Settings">
      <div className="dialog">
        <h2>Settings</h2>
        <h3>Show tabs</h3>
        <div className="settings-tabs">
          {TABS.map(([t, label]) => (
            <label key={t} className="check">
              <input type="checkbox" checked={!hiddenTabs.includes(t)}
                disabled={t === 'overview'}
                onChange={(e) => setHiddenTabs(e.target.checked
                  ? hiddenTabs.filter((x) => x !== t)
                  : [...hiddenTabs, t])} />
              {label}
            </label>
          ))}
        </div>
        <Toggle label="Show last sf command at the bottom" checked={showCommandBar} onChange={setShowCommandBar} />
        <p className="muted small">
          Keyboard: ⌘N add org · ⌘R refresh status · ⌘K command palette · ⌘, settings · ⌘1–9,0 switch tabs · ⌃⌘S / Ctrl+B toggle sidebar · ⌘W close window · ⌘Q quit · Esc closes dialogs.
        </p>
        <div className="row end">
          <button className="primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}

function InsightsPanel({ org, act }: { org: Org; act: Act }) {
  const [insights, setInsights] = useState<OrgInsights | null>(null);
  const [running, setRunning] = useState(false);
  useEffect(() => { setInsights(null); }, [org.target]);
  return (
    <div className="subpanel">
      <div className="row">
        <h3>Licenses &amp; users</h3>
        <button disabled={running} onClick={async () => {
          setRunning(true);
          const data = await act('insights', () => api.orgInsights(org.target));
          setRunning(false);
          if (data) setInsights(data);
        }}>
          {running ? <Spinner label="Loading…" /> : insights ? 'Refresh' : 'Load licenses'}
        </button>
        {insights && (
          <span className="muted">
            {insights.activeUsers} active user(s) · {insights.inactiveUsers} not
            logged in for 90+ days
          </span>
        )}
      </div>
      {running && !insights && <Skeleton rows={3} label="Loading licenses" />}
      {insights && (
        <RecordsTable records={insights.licenses}
          columns={['Name', 'TotalLicenses', 'UsedLicenses', 'Status']} />
      )}
    </div>
  );
}

function HealthPanel({ org, act }: { org: Org; act: Act }) {
  const [findings, setFindings] = useState<HealthFinding[] | null>(null);
  const [running, setRunning] = useState(false);
  useEffect(() => { setFindings(null); }, [org.target]);
  return (
    <div className="subpanel">
      <div className="row">
        <h3>Health check</h3>
        <button disabled={running} onClick={async () => {
          setRunning(true);
          const data = await act('health', () => api.healthCheck(org.target));
          setRunning(false);
          if (data) setFindings(data);
        }}>
          {running ? <Spinner label="Checking…" /> : findings ? 'Re-run health check' : 'Run health check'}
        </button>
      </div>
      {running && !findings && <Skeleton rows={4} label="Running health check" />}
      {findings && findings.length === 0 && (
        <EmptyState compact icon="check" title="All clear"
          text="No health findings for this org." />
      )}
      {findings?.map((f, i) => (
        <div key={i} className={`finding ${f.severity}`}>
          <strong>{f.severity === 'info' ? '✓' : '⚠'} {f.title}
            {f.count !== undefined ? ` (${f.count})` : ''}</strong>
          <span className="muted small"> — {f.detail}</span>
        </div>
      ))}
    </div>
  );
}

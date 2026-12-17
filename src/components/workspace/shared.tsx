'use client';

import Link from 'next/link';
import { Database, Download, Eye, Loader2 } from 'lucide-react';
import { ReactNode } from 'react';
import { apiRoot, State, statusNames } from './api';
import { dashboardLink } from './navigation';

export function Brand({ href = '/dashboard' }: { href?: string }) {
  return <Link className="ops-brand" href={href}>
    <span className="ops-brand-icon"><Database size={19} aria-hidden="true" /></span>
    <span>清扬 DataOps</span>
  </Link>;
}

export function Busy({ label = '正在加载' }: { label?: string }) {
  return <p className="ops-busy" role="status"><Loader2 size={17} className="animate-spin" />{label}</p>;
}

export function ErrorNotice({ error, retry }: { error: Error | null; retry?: () => void }) {
  if (!error) return null;
  return <div className="ops-error" role="alert">
    <span>{error.message}</span>
    {retry && <button type="button" className="ops-link" onClick={retry}>重试</button>}
  </div>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="ops-empty"><strong>{title}</strong>{children && <div>{children}</div>}</div>;
}

export function Badge({ status, cancelling }: { status: State; cancelling?: boolean }) {
  return <span className={'ops-badge ops-state-' + status}>{cancelling && status === 'running' ? '正在取消' : statusNames[status]}</span>;
}

export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="ops-panel"><header className="ops-panel-head"><h2>{title}</h2>{action}</header>{children}</section>;
}

export function Pager({ offset, next, setOffset, size = 50 }: { size?: number; offset: number; next: number | null; setOffset: (value: number) => void }) {
  if (!offset && next === null) return null;
  return <div className="ops-pager">
    <button className="ops-button" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - size))}>上一页</button>
    <span>第 {Math.floor(offset / size) + 1} 页</span>
    <button className="ops-button" disabled={next === null} onClick={() => next !== null && setOffset(next)}>下一页</button>
  </div>;
}

export function AssetOutput({ workspace, asset, label, filename, title }: {
  workspace: string; asset: string; label: string; filename?: string; title?: string;
}) {
  return <span className="ops-actions">
    <Link className="ops-button" href={dashboardLink({ workspace, view: 'assets', asset })}>
      <Eye size={14} aria-hidden="true" />预览{label}
    </Link>
    <a className="ops-button" href={apiRoot + '/workspaces/' + workspace + '/assets/' + encodeURIComponent(asset) + '/content'}
      download={filename ?? true} title={title ?? '下载' + label} aria-label={'下载' + label}>
      <Download size={14} aria-hidden="true" />
    </a>
  </span>;
}

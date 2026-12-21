'use client';

import Link from 'next/link';
import { useState } from 'react';
import Live from './live';
import { Activity, Maximize2, Minimize2, ScanSearch } from 'lucide-react';
import { apiRoot, type Workspace } from './api';
import { useAssetChoices } from './asset-choices';
import { dashboardLink } from './navigation';
import './research.css';

export default function ChatBI({ workspace, assetId }: { workspace: Workspace; assetId: string | null }) {
  const writable = workspace.role !== 'viewer';
  const assets = useAssetChoices(workspace.id, writable);
  const [file, choose] = useState(assetId ?? '');
  const [discovery] = useState(() => (window.location.hash.startsWith('#discover=') ? window.location.hash : ''));
  const [live, toggle] = useState(false);
  const [full, expand] = useState(false);
  const url = apiRoot + '/workspaces/' + workspace.id + '/chatbi/index.html';
  return (
    <section className={'ops-bi' + (full ? ' expanded' : '')}>
      <header>
        {!live && writable && (
          <select
            aria-label="从我的文件导入"
            value={file}
            onFocus={() => assets.setOpen(true)}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="">从我的文件导入 CSV、TSV 或 XLSX</option>
            {assets.items
              ?.filter((item) => /\.(csv|tsv|xlsx)$/i.test(item.name))
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
          </select>
        )}
        <button className="lv-tab" aria-pressed={live} onClick={() => toggle(!live)}>
          <Activity size={15} />
          {live ? '返回问数' : '实时分析'}
        </button>
        <Link href={dashboardLink({ workspace: workspace.id, view: 'spider' })}>
          <ScanSearch size={16} /> 去采集
        </Link>
        <button onClick={() => expand(!full)} aria-label={full ? '退出专注模式' : '专注模式'}>
          {full ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
        </button>
      </header>
      {assets.error && <p role="alert">{assets.error.message}</p>}
      {live && (
        <Live
          workspace={workspace}
          analyze={(id) => {
            choose(id);
            toggle(false);
          }}
        />
      )}
      <iframe
        hidden={live}
        title="ChatBI 智能问数"
        src={url + (file ? '?asset=' + encodeURIComponent(file) : discovery)}
        allow="clipboard-write; fullscreen"
      />
    </section>
  );
}

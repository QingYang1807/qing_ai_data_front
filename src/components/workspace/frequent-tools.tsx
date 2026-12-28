'use client';

import { Blocks, ChevronRight, Globe } from 'lucide-react';
import Link from 'next/link';
import { useState, useEffect } from 'react';
import type { Capability, Workspace } from './api';
import type { Task } from './factory';
import { dashboardLink, menuNames } from './navigation';
import { availableGroups, description, toolHref } from './tool-library';
import { rankTools, type ToolUsage, type UsageSnapshot } from './tool-usage';

const shortNames: Record<string, string> = {
  'document.extract': '文档提取',
  'image.ocr': '高精度 OCR',
  'image.convert': '图片转换',
  assets: '我的文件',
  jobs: '运行记录',
  production: '训练集与评测',
  governance: '成员与权限',
};

const colors: Record<string, string> = {
  video: 'purple', chat: 'purple', production: 'purple', 'media.transcribe': 'purple',
  'table.workflow': 'green', datasets: 'green', 'image.ocr': 'orange', assets: 'orange',
  'image.convert': 'teal', chatbi: 'teal', knowledge: 'teal', spider: 'teal',
};

export function FrequentTools({ workspace, usage, caps, tasks, working, choose }: {
  workspace: Workspace;
  usage: ToolUsage;
  caps?: Capability[];
  tasks?: Task[];
  working: boolean;
  choose: (id: string) => void;
}) {
  const [history, setHistory] = useState<UsageSnapshot>();
  useEffect(() => {
    let active = true;
    function refresh() {
      if (document.visibilityState !== 'hidden') {
        void usage.refresh().then(snapshot => { if (active) setHistory(snapshot); });
      }
    }
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [usage]);
  const tools = new Map(availableGroups(workspace, caps).flatMap((group) =>
    group.tools.map((tool) => [tool.href ?? tool.recipe ?? tool.view, tool] as const),
  ));
  const ids = history && tasks && rankTools([...tools.keys()], history.visits, tasks, history.now);
  return (
    <section className="fx-frequent" aria-label="常用工具与应用">
      <header>
        <h2>常用工具与应用</h2>
        <Link href="/atlas" style={{ marginLeft: 'auto' }}><Globe size={15} aria-hidden="true" /> 数据源地图</Link>
        <Link href={dashboardLink({ workspace: workspace.id, view: 'tools' })}>
          <Blocks size={15} aria-hidden="true" /> 全部工具 <ChevronRight size={14} aria-hidden="true" />
        </Link>
      </header>
      <div className="fx-recipes" aria-busy={!ids}>
        {!ids && Array.from({ length: 6 }, (_, i) => <span className="fx-placeholder" aria-hidden="true" key={i} />)}
        {ids?.map((id) => {
          const tool = tools.get(id)!;
          const label = shortNames[id] ?? tool.title ?? menuNames[tool.view];
          const content = (
            <>
              <span className={'fx-tool ' + (colors[id] ?? 'blue')}><tool.icon size={19} aria-hidden="true" /></span>
              <strong>{label}</strong>
            </>
          );
          const title = description(tool, workspace);
          return tool.recipe ? (
            <button key={id} title={title} type="button" disabled={working} onClick={() => choose(id)}>{content}</button>
          ) : (
            <Link key={id} title={title} href={toolHref(workspace, tool)}>{content}</Link>
          );
        })}
      </div>
    </section>
  );
}

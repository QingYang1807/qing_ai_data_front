'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api, post, type Workspace } from './api';
import { canOpenView, consoleSections, dashboardLink } from './navigation';
import { Busy } from './shared';

type Ticket = { ticket: string; origin: string };
type Props = { workspace: Workspace; asset: string | null; pairing: boolean };

async function issue(workspace: string) {
  const data = await api<Ticket>('/workspaces/' + workspace + '/assistant/ticket', post({}));
  const url = new URL(data.origin);
  if (url.origin !== data.origin || (url.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(url.hostname)))
    throw new Error('请检查问答服务地址。');
  return data;
}

export default function Assistant({ workspace, asset, pairing }: Props) {
  const router = useRouter();
  const frame = useRef<HTMLIFrameElement>(null);
  const [origin, setOrigin] = useState('');
  const [error, setError] = useState('');
  const [connected, setConnected] = useState(false);
  const [generation, retry] = useState(0);
  const popup = pairing && Boolean(window.opener);
  const id = workspace.id;
  useEffect(() => {
    if (popup) return;
    let active = true;
    let target = '';
    let ticket = '';
    const timer = setTimeout(() => setError('问答服务连接超时，请重试。'), 45000);
    async function receive(e: MessageEvent) {
      const child = frame.current?.contentWindow;
      if (!child || child !== e.source || e.origin !== target || e.data?.version !== 1) return;
      if (e.data.type === 'qy.ready') {
        try {
          const auth = ticket ? { ticket, origin: target } : await issue(id);
          if (!active || auth.origin !== target) return;
          ticket = '';
          child.postMessage({ version: 1, type: 'qy.connect', ticket: auth.ticket, asset }, target);
        } catch { if (active) setError('工作区授权失败，请刷新登录状态。'); }
      }
      if (e.data.type === 'qy.connected') {
        clearTimeout(timer);
        setConnected(true);
      }
    }
    window.addEventListener('message', receive);
    issue(id).then(data => {
      if (!active) return;
      target = data.origin;
      ticket = data.ticket;
      setOrigin(target);
    }).catch(err => { if (active) setError(err.message); });
    return () => { active = false; clearTimeout(timer); window.removeEventListener('message', receive); };
  }, [id, asset, generation, popup]);

  useEffect(() => {
    function open(event: MessageEvent) {
      if (!origin || event.origin !== origin || event.source !== frame.current?.contentWindow ||
          event.data?.type !== 'qy.navigate' || event.data.version !== 1) return;
      const view = consoleSections.find(name => name === event.data.view);
      if (view && view !== 'assistant' && canOpenView(workspace, view))
        router.push(dashboardLink({ workspace: id, view }));
    }
    window.addEventListener('message', open);
    return () => window.removeEventListener('message', open);
  }, [origin, id, workspace, router]);

  async function allow() {
    try {
      const auth = await issue(id);
      window.opener.postMessage({ type: 'qy.connect', version: 1, ticket: auth.ticket }, auth.origin);
      setConnected(true);
      window.close();
    } catch { setError('连接失败，请从问答页重新发起。'); }
  }
  if (popup) return <section className="ops-panel">
    <h2>连接至清扬 AI 问答</h2>
    <p>允许问答页在本次登录期间使用你在「{workspace.name}」中获准的工具。写入操作仍需确认。</p>
    <button className="ops-button ops-primary" disabled={connected} onClick={allow}>连接当前工作区</button>{' '}
    <button className="ops-button" onClick={() => window.close()}>取消</button>
    {error && <p role="alert">{error}</p>}
  </section>;
  return <section aria-label="工作区 AI 问答">
    {error ? <div className="ops-panel">
      <p role="alert">{error}</p>
      <button className="ops-button" onClick={() => { setError(''); setOrigin(''); setConnected(false); retry(n => n + 1); }}>重新连接</button>{' '}
      <Link className="ops-link" href={dashboardLink({ workspace:id, view:'chat', asset:asset ?? undefined })}>打开原对话</Link>
    </div> : <>
      {!origin && <Busy label="正在连接问答服务" />}
      {origin && <iframe title="清扬 AI 问答" src={origin + '/embed/workspace'} ref={frame}
        referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"
        style={{ display: 'block', width: '100%', height: 'calc(100dvh - 116px)', minHeight: 420, border: 0 }} />}
    </>}
  </section>;
}

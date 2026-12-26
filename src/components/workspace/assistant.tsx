'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api, post, type Workspace } from './api';
import { canOpenView, consoleSections, dashboardLink } from './navigation';
import { Busy } from './shared';

type Ticket = { ticket: string; origin: string };
type Props = { workspace: Workspace; username: string; asset: string | null; pairing: boolean };

async function issue(workspace: string, signal?: AbortSignal) {
  const data = await api<Ticket>('/workspaces/' + workspace + '/assistant/ticket', { ...post({}), signal });
  const url = new URL(data.origin);
  if (url.origin !== data.origin || (url.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(url.hostname)))
    throw new Error('请检查问答服务地址。');
  return data;
}

function PairWorkspace({ workspace, username }: Pick<Props, 'workspace' | 'username'>) {
  const pending = useRef<AbortController | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  useLayoutEffect(() => () => pending.current?.abort(), []);

  async function allow() {
    if (pending.current) return;
    const opener = window.opener;
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    setSending(true);
    setError('');
    async function checkAccount() {
      const account = await api<{ username: string }>('/session', { signal });
      if (account.username !== username) throw new Error('登录账号已切换，请刷新并重新确认授权。');
      if (opener !== window.opener || !opener || opener.closed) throw new Error('请从问答页重新发起连接。');
    }
    try {
      await checkAccount();
      const auth = await issue(workspace.id, signal);
      await checkAccount();
      if (signal.aborted) return;
      opener.postMessage({ type: 'qy.connect', version: 1, ticket: auth.ticket }, auth.origin);
      window.close();
    } catch (err) {
      if (signal.aborted) return;
      pending.current = null;
      setSending(false);
      setError(err instanceof Error ? err.message : '连接失败，请从问答页重新发起。');
    }
  }

  if (!window.opener || window.opener.closed)
    return <p role="alert">授权窗口已失去连接，请从清扬 AI 问答重新发起。</p>;
  return <section className="ops-panel">
    <h2>连接至清扬 AI 问答</h2>
    <p>允许问答页在本次登录期间使用账号「{username}」在「{workspace.name}」中获准的工具。写入操作仍需确认。</p>
    <p>如需更换租户或工作区，请打开工作区菜单重新选择。</p>
    <button className="ops-button ops-primary" disabled={sending} onClick={allow}>连接当前工作区</button>{' '}
    <button className="ops-button" onClick={() => { pending.current?.abort(); window.close(); }}>取消</button>
    {error && <p role="alert">{error}</p>}
  </section>;
}

export default function Assistant({ workspace, username, asset, pairing }: Props) {
  return pairing
    ? <PairWorkspace workspace={workspace} username={username} />
    : <EmbeddedAssistant workspace={workspace} asset={asset} />;
}

function EmbeddedAssistant({ workspace, asset }: Pick<Props, 'workspace' | 'asset'>) {
  const router = useRouter();
  const frame = useRef<HTMLIFrameElement>(null);
  const [origin, setOrigin] = useState('');
  const [error, setError] = useState('');
  const [generation, retry] = useState(0);
  const id = workspace.id;
  useEffect(() => {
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
  }, [id, asset, generation]);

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

  return <section aria-label="工作区 AI 问答">
    {error ? <div className="ops-panel">
      <p role="alert">{error}</p>
      <button className="ops-button" onClick={() => { setError(''); setOrigin(''); retry(n => n + 1); }}>重新连接</button>{' '}
      <Link className="ops-link" href={dashboardLink({ workspace:id, view:'chat', asset:asset ?? undefined })}>打开原对话</Link>
    </div> : <>
      {!origin && <Busy label="正在连接问答服务" />}
      {origin && <iframe title="清扬 AI 问答" src={origin + '/embed/workspace'} ref={frame}
        referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads"
        style={{ display: 'block', width: '100%', height: 'calc(100dvh - 116px)', minHeight: 420, border: 0 }} />}
    </>}
  </section>;
}

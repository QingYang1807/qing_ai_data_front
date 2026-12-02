'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api, formatDate, type Page, type State, post, type Workspace } from './api';
import { FieldSelect } from './select';
import { Badge, Busy, Empty, ErrorNotice, Pager, Panel } from './shared';

const operations = { 'media.to_audio': '提取音轨', 'media.extract_subtitles': '提取内嵌字幕', 'speech.transcribe': 'Whisper 转写', 'meeting.analyze': '本地会议纪要', 'image.ocr': 'Apple Vision OCR' };
type Operation = keyof typeof operations;
type Handle = { handle: string; operations: Operation[] };
type Device = { id: string; name: string; handles: Handle[]; last_seen_at: string | null; revoked_at: string | null };
type MediaTask = { id: string; device_id: string; handle: string; operation: Operation; status: State | 'cancelling';
  error: string | null; attempt: number; created_at: string };

export function PrivateMedia({ workspace }: { workspace: Workspace }) {
  const base = '/workspaces/' + workspace.id + '/private-media';
  const cache = useQueryClient();
  const [deviceId, chooseDevice] = useState('');
  const [handle, chooseHandle] = useState('');
  const [operation, chooseOperation] = useState('');
  const [enrollment, setEnrollment] = useState<{ device: Device; token: string }>();
  const [offset, setOffset] = useState(0);
  const taskIntent = useRef<{ fingerprint: string; key: string } | null>(null);
  const devices = useQuery({ queryKey: [workspace.id, 'private-devices'], queryFn: () => api<Page<Device>>(base + '/devices'), refetchInterval: 8000 });
  const tasks = useQuery({ queryKey: [workspace.id, 'private-tasks', offset],
    queryFn: () => api<Page<MediaTask>>(base + '/tasks?offset=' + offset), refetchInterval: 3500 });
  const register = useMutation({
    mutationFn: ({ name, method }: { name: string; method: Operation }) => api<{ device: Device; token: string }>(
      base + '/devices', post({ name, handles: [{ handle: crypto.randomUUID(), operations: [method] }] })),
    onSuccess: result => {
      setEnrollment(result);
      void cache.invalidateQueries({ queryKey: [workspace.id, 'private-devices'] });
    },
  });
  const submit = useMutation({
    mutationFn: () => {
      const body = { device_id: deviceId, handle, operation };
      const fingerprint = JSON.stringify(body);
      if (taskIntent.current?.fingerprint !== fingerprint) taskIntent.current = { fingerprint, key: crypto.randomUUID() };
      const request = post(body);
      const headers = new Headers(request.headers);
      headers.set('Idempotency-Key', taskIntent.current.key);
      return api<MediaTask>(base + '/tasks', { ...request, headers });
    },
    onSuccess: () => {
      taskIntent.current = null;
      setOffset(0);
      void cache.invalidateQueries({ queryKey: [workspace.id, 'private-tasks'] });
    },
  });
  const cancel = useMutation({
    mutationFn: (id: string) => api<MediaTask>(base + '/tasks/' + id + '/cancel', post()),
    onSettled: () => cache.invalidateQueries({ queryKey: [workspace.id, 'private-tasks'] }),
  });
  const writable = workspace.role !== 'viewer';
  const enrollmentAllowed = workspace.role === 'admin' && workspace.menus.includes('governance');
  const active = (devices.data?.items ?? []).filter(item => !item.revoked_at);
  const device = active.find(item => item.id === deviceId);
  const capability = device?.handles.find(item => item.handle === handle);
  return <div className="ops-stack">
    {enrollmentAllowed && <Panel title="登记 Mac 节点">
      <form className="ops-form" onSubmit={event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        register.mutate({ name: String(fields.get('name')), method: String(fields.get('method')) as Operation });
      }}>
        <label>设备名称<input name="name" maxLength={80} required /></label>
        <FieldSelect label="本地处理能力" name="method" required options={Object.entries(operations).map(([id, label]) => ({ id, label }))} />
        <ErrorNotice error={register.error} />
        <button type="submit" className="ops-button ops-primary" disabled={register.isPending}>生成连接令牌</button>
      </form>
      {enrollment && <div className="ops-stack">
        <p role="status">请在 Mac 客户端配置令牌和本地资产标识。令牌仅在这里显示一次。</p>
        <label>连接令牌<input readOnly value={enrollment.token} /></label>
        <label>本地资产标识<input readOnly value={enrollment.device.handles[0]?.handle ?? ''} /></label>
        <button type="button" className="ops-button" onClick={() => setEnrollment(undefined)}>隐藏令牌</button>
      </div>}
    </Panel>}
    {writable && <Panel title="提交 Mac 私有任务">
      <ErrorNotice error={devices.error ?? submit.error} />
      {devices.isPending && <Busy />}
      {devices.data && active.length === 0 && <Empty title="暂无已登记的 Mac 节点" />}
      {!!active.length && <form className="ops-form" onSubmit={event => {
        event.preventDefault();
        if (device && capability?.operations.includes(operation as Operation) && !submit.isPending) submit.mutate();
      }}>
        <FieldSelect label="Mac 节点" options={active.map(item => ({ id: item.id, label: item.name,
          detail: item.last_seen_at ? '最近连接 ' + formatDate(item.last_seen_at) : '等待首次连接' }))}
          value={deviceId || null} onChange={id => { chooseDevice(id); chooseHandle(''); chooseOperation(''); }} required />
        <FieldSelect label="本地资产标识" options={(device?.handles ?? []).map(item => ({ id: item.handle, label: item.handle }))}
          value={handle || null} onChange={id => { chooseHandle(id); chooseOperation(''); }} required />
        <FieldSelect label="处理方式" options={(capability?.operations ?? []).map(id => ({ id, label: operations[id] }))}
          value={operation || null} onChange={chooseOperation} required />
        <p className="ops-muted">控制台可查看处理状态。原始文件、文本及输出在 Mac 上打开。</p>
        <button type="submit" className="ops-button ops-primary" disabled={!operation || submit.isPending}>提交 Mac 任务</button>
      </form>}
    </Panel>}
    <Panel title="Mac 任务记录">
      {tasks.isPending && <Busy />}
      <ErrorNotice error={tasks.error ?? cancel.error} />
      {tasks.data?.items.length === 0 && <Empty title="暂无 Mac 任务" />}
      {!!tasks.data?.items.length && <div className="ops-table-wrap"><table className="ops-table">
        <thead><tr><th>处理方式</th><th>状态</th><th>提交时间</th>{writable && <th>操作</th>}</tr></thead>
        <tbody>{tasks.data.items.map(item => <tr key={item.id}>
          <td>{operations[item.operation]}<span className="ops-row-note">{item.id.slice(0, 8)}</span></td>
          <td><Badge status={item.status === 'cancelling' ? 'running' : item.status} cancelling={item.status === 'cancelling'} />{item.error && <span className="ops-row-note">{item.error}</span>}</td>
          <td>{formatDate(item.created_at)}</td>
          {writable && <td>{(item.status === 'queued' || item.status === 'running') &&
            <button className="ops-link" type="button" disabled={cancel.isPending} onClick={() => cancel.mutate(item.id)}>取消 Mac 任务</button>}</td>}
        </tr>)}</tbody>
      </table></div>}
      {tasks.data && <Pager offset={offset} next={tasks.data.next_offset} setOffset={setOffset} />}
    </Panel>
  </div>;
}

'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronDown, ExternalLink, RefreshCw, Share2, ShieldCheck } from 'lucide-react';
import { useId, useState } from 'react';
import { api, post, roleNames, type Role, type Workspace } from './api';
import { Busy, ErrorNotice } from './shared';
import { consumers, productIds, type Consumer } from './weekly-model';
import './material-shares.css';

type Kind = 'document' | 'dataset';
type Reader = Exclude<Role, 'admin'>;
type Rule = 'allow' | 'deny';
type Source = { kind: Kind; key: string; name: string; revision: string; columns: string[] };
type Share = Source & {
  id: string; stamp: string; products: Consumer[]; roles: Reader[];
  users: Record<string, Rule>; revoked: boolean; pending: number; saved?: number; erasing?: number; available: boolean;
};
type Access = Pick<Share, 'products' | 'roles' | 'users' | 'columns'>;
type Catalog = { sources: Source[]; members: { username: string; role: Role }[]; items: Share[] };
type Command = { path: string; body: object; notice: string };
type Props = { workspace: Workspace; kind: Kind };
const names = { document: '文档', dataset: '数据集' };
const maxColumns = 80;
const readerRoles: Reader[] = ['editor', 'viewer'];

function toggle<T>(values: T[], value: T, checked: boolean) {
  return checked ? [...values, value] : values.filter(other => other !== value);
}

function link(product: Consumer, id: string) {
  const url = new URL('/s/dataops/materials.html', 'https://' + consumers[product].host + '.qingyang.ai');
  url.hash = new URLSearchParams({ share: id }).toString();
  return url.href;
}

export function MaterialShares({ workspace, kind }: Props) {
  const [open, show] = useState(false);
  const panel = useId();
  if (workspace.role !== 'admin' || !workspace.menus.includes('governance') ||
      !workspace.menus.includes('assets') || !workspace.menus.includes('datasets')) return null;
  return <section className="ops-material-shares">
    <button className="ms-toggle" type="button" aria-controls={panel} aria-expanded={open} onClick={() => show(!open)}>
      <Share2 aria-hidden size={17} />同步到独立产品
      <span aria-hidden>ChatBI · 报告中心 · PPT Studio</span>
      <ChevronDown aria-hidden size={17} />
    </button>
    <div id={panel} hidden={!open}>
      {open && <Manager workspace={workspace} kind={kind} key={workspace.id + kind} />}
    </div>
  </section>;
}

function Manager({ workspace, kind }: Props) {
  const base = '/workspaces/' + workspace.id + '/material-shares';
  const [editing, edit] = useState<Share>();
  const [revoking, revoke] = useState<Share>();
  const [notice, notify] = useState('');
  const [generation, restart] = useState(0);
  const query = useQuery({
    queryKey: [workspace.id, 'material-shares'],
    queryFn: ({ signal }) => api<Catalog>(base, { signal }),
    retry: false, gcTime: 0, refetchOnWindowFocus: 'always',
    refetchInterval: q => q.state.error ? false : q.state.data?.items.some(i => i.pending > 0 || i.erasing) ? 5000 : 15000,
  });
  const change = useMutation({
    mutationFn: ({ path, body }: Command) => api(base + path, post(body)),
    onMutate: () => notify(''),
    onSuccess: async (_, action) => {
      edit(undefined);
      revoke(undefined);
      restart(n => n + 1);
      notify(action.notice);
      await query.refetch();
    },
    onError: () => { void query.refetch(); },
  });
  const busy = change.isPending;
  if (query.isPending) return <Busy label="正在读取共享范围" />;
  if (query.isError) return <ErrorNotice error={query.error} retry={() => void query.refetch()} />;
  const data = query.data;
  const items = data.items.filter(item => item.kind === kind);
  const sources = data.sources.filter(source => source.kind === kind &&
    !items.some(item => !item.revoked && item.id !== editing?.id && item.key === source.key));
  const active = items.filter(item => !item.revoked);
  function manage(item?: Share) {
    edit(item);
    revoke(undefined);
    notify('');
    change.reset();
    restart(n => n + 1);
  }
  return <div className="ms-body">
    <div className="ms-line">
      <strong>{editing ? '管理共享' : '共享' + names[kind]}</strong>
      <button className="ops-link" type="button" disabled={busy || query.isFetching}
        onClick={() => void query.refetch()}><RefreshCw size={14} aria-hidden />刷新列表</button>
    </div>
    {notice && <p className="ms-success" role="status">{notice}</p>}
    {!!change.error && <ErrorNotice error={change.error} />}
    {editing || sources.length ?
      <ShareEditor key={generation} kind={kind} editing={editing} sources={sources} members={data.members}
        conflict={!!editing && !active.some(i => i.id === editing.id && i.stamp === editing.stamp)}
        busy={busy} cancel={() => manage()} submit={change.mutate} />
      : <p>{active.length ? '当前可用的' + names[kind] + '都已共享。可在下方调整权限。' :
        kind === 'document' ? '上传可读取的文档后，在这里选择要共享的文件。' : '发布数据集后，在这里勾选允许共享的列。'}</p>}
    {items.length > 0 && <div className="ms-history">
      <div className="ms-line"><strong>共享记录</strong><span>共享中 {active.length} · 已撤销 {items.length - active.length}</span></div>
      {items.map(item => <article key={item.id} className="ms-item">
        <div className="ms-line">
          <strong>{item.name}</strong>
          <span className={'ms-state ' + (item.revoked ? 'off' : item.available ? 'on' : 'warn')}>
            {item.revoked ? '已撤销' : item.available ? '共享中' : '来源不可用'}
          </span>
        </div>
        <p>版本 {item.revision?.slice(0, 12) || '未知'}{kind === 'dataset' && ' · 已选 ' + item.columns.length + ' 列'}
          {' · '}{item.revoked ? '未确认清理' : '使用中或未确认清理'} {item.pending} 页
          {' · 受控文稿 '}{item.saved ?? 0} 份{' · 待清理文件 '}{item.erasing ?? 0} 个</p>
        <div className="ms-line">
          <div className="ms-links">
            {item.products.map(id => !item.revoked && item.available ?
              <span key={id} className="ms-links">
                <a className="ops-link" href={link(id, item.id)} target="_blank" rel="noreferrer">
                  {consumers[id].title}<ExternalLink aria-hidden size={13} />
                </a>
                <a className="ops-link" aria-label={'进入' + consumers[id].title + '原生工作台'} target="_blank" rel="noreferrer"
                  href={'https://' + consumers[id].host + '.qingyang.ai/' + (id === 'report' ? 'reports' : '') + '#dataops=' + encodeURIComponent(item.id)}>工作台</a>
              </span> : <span key={id}>{consumers[id].title}</span>)}
          </div>
          {!item.revoked && <div className="ms-links">
            <button type="button" disabled={busy} className="ops-link" onClick={() => manage(item)}>管理共享</button>
            <button type="button" disabled={busy} className="ms-danger" onClick={() => revoke(item)}>撤销共享</button>
          </div>}
        </div>
        {!item.revoked && revoking?.id === item.id && <div className="ms-warning">
          <p>将停止所有产品的同步，清除在线视图及已保存的受控文稿。原始{names[kind]}保留。已导出到个人设备的文件无法收回。</p>
          <div className="ms-links">
            <button className="ops-button ops-danger" type="button" disabled={busy || revoking.stamp !== item.stamp}
              onClick={() => change.mutate({ path: '/' + item.id + '/revoke', body: { stamp: revoking.stamp, confirm: true },
                notice: '已撤销共享，清理结果将在共享记录中自动更新。' })}>确认撤销</button>
            <button className="ops-button" type="button" disabled={busy} onClick={() => revoke(undefined)}>取消</button>
            {revoking.stamp !== item.stamp && <span>配置已变更，请重新确认。</span>}
          </div>
        </div>}
      </article>)}
    </div>}
  </div>;
}

type EditorProps = {
  kind: Kind; editing?: Share; sources: Source[]; members: Catalog['members'];
  conflict: boolean; busy: boolean; cancel: () => void; submit: (command: Command) => void;
};

function ShareEditor({ kind, editing, sources, members, conflict, busy, submit, cancel }: EditorProps) {
  const dataset = kind === 'dataset';
  const [source, select] = useState(() => sources.find(i => i.key === editing?.key));
  const [sameDocument, keepEdits] = useState(false);
  const [access, setAccess] = useState<Access>(() => ({
    products: editing?.products ?? [], roles: editing?.roles ?? [], users: editing?.users ?? {},
    columns: dataset ? editing?.columns ?? [] : [],
  }));
  const current = sources.find(s => s.key === source?.key);
  const sourceChanged = !!source && (!current || current.revision !== source.revision);
  const staleColumns = access.columns.filter(c => !source?.columns?.includes(c));
  const readers = members.filter((m): m is { username: string; role: Reader } => m.role !== 'admin');
  const previous = Object.keys(access.users).filter(name => !readers.some(m => m.username === name));
  const ready = !!source && !sourceChanged && !conflict && !previous.length && access.products.length > 0 &&
    (!dataset || (access.columns.length > 0 && access.columns.length <= maxColumns && staleColumns.length === 0));
  function rule(name: string, value: string) {
    const users = { ...access.users };
    if (value === 'allow' || value === 'deny') users[name] = value;
    else delete users[name];
    setAccess({ ...access, users });
  }
  function choose(next?: Source) {
    select(next);
    keepEdits(false);
    setAccess({ ...access, columns: [] });
  }
  function save() {
    if (!ready || !source) return;
    submit({
      path: editing ? '/' + editing.id : '',
      body: { kind, key: source.key, revision: source.revision, ...access, ...(editing && { stamp: editing.stamp }),
        ...(sameDocument && { same_document: true }) },
      notice: editing ? '共享设置已保存。' : '已开启共享，可在下方打开独立产品。',
    });
  }
  return <div className="ms-editor">
    <fieldset disabled={busy}>
      <legend>共享范围</legend>
      <p>编辑者和管理员可在报告库和「我的文稿」保存个人文稿。撤权、降为只读或缩小可见列范围会清除相应的受控文稿。</p>
      <label className="ms-source">选择{names[kind]}
        <select aria-label={'选择' + names[kind]} disabled={dataset && !!editing} value={source?.key ?? ''}
          onChange={e => choose(sources.find(s => s.key === e.target.value))}>
          <option value="">请选择{names[kind]}</option>
          {sources.map(item => <option value={item.key} key={item.key}>{item.name} · {item.revision.slice(0, 12)}</option>)}
        </select>
      </label>
      <p>{dataset ? '自动跟随已发布版本。最多 5,000 行、80 列。只同步勾选的列，新增列不会自动开放。'
        : '共享完整正文，最多 20 万字符。Excel 会包含全部工作表和公式原文，按列授权请改用数据集。更新时，进入管理共享并选择新文件。'}</p>
      {editing && !source && dataset && <p className="ms-warning">原数据集不可用。恢复来源后重新打开，或在记录中撤销共享。</p>}
      {editing && !dataset && source && editing.key !== source.key && <div className="ms-warning">
        将「{editing.name}」版本 {editing.revision?.slice(0, 12) || '未知'} 更新为「{source.name}」版本 {source.revision.slice(0, 12)}。
        保存后，下方获准的成员将看到新版本。默认清理原文档的受控文稿。
        <label><input type="checkbox" checked={sameDocument} onChange={e => keepEdits(e.target.checked)} />
          同一文档换版，保留仍有权限的成员的编辑</label>
      </div>}
      {sourceChanged && <div className="ms-warning" role="alert">
        来源已更新或不可用，请重新核对。{current &&
          <button type="button" className="ops-link" onClick={() => choose(current)}>载入最新版本</button>}
      </div>}
      {dataset && source && <>
        <strong>选择列 · 已选 {access.columns.length}</strong>
        {!source.columns.length && <p className="ms-warning">当前版本没有可共享的标量列。请先将复杂字段展开为单列。</p>}
        <div className="ms-choices ms-columns">
          {source.columns.map(column => <label key={column}>
            <input type="checkbox" checked={access.columns.includes(column)}
              disabled={access.columns.length >= maxColumns && !access.columns.includes(column)}
              onChange={e => setAccess({ ...access, columns: toggle(access.columns, column, e.target.checked) })} />
            <span>{column}</span>
          </label>)}
        </div>
        {!!staleColumns.length && <p className="ms-warning">本版缺少 {staleColumns.join('、')}。
          <button type="button" className="ops-link" onClick={() => choose(source)}>重新选列</button></p>}
      </>}
    </fieldset>
    <fieldset disabled={busy}>
      <legend>接收产品</legend>
      <div className="ms-choices">
        {productIds.map(id => <label key={id}>
          <input type="checkbox" checked={access.products.includes(id)}
            onChange={e => setAccess({ ...access, products: toggle(access.products, id, e.target.checked) })} />
          {consumers[id].title}
        </label>)}
      </div>
      <p>{editing ? '取消勾选并保存可停止某个产品的同步。全部停用请在记录中撤销共享。'
        : '至少选择一个产品。各站使用当前浏览器中已登录的 DataOps 账号核验权限。'}</p>
    </fieldset>
    <fieldset disabled={busy}>
      <legend>允许查看的角色</legend>
      <div className="ms-choices">
        {readerRoles.map(role => <label key={role}>
          <input type="checkbox" checked={access.roles.includes(role)}
            onChange={e => setAccess({ ...access, roles: toggle(access.roles, role, e.target.checked) })} />
          {roleNames[role]}
        </label>)}
      </div>
      <p>默认仅管理员可查看。个人设置优先于角色，仍需拥有工作区及对应菜单的权限。</p>
      {(!!readers.length || !!previous.length) && <div className="ms-members">
        {readers.map(({ username, role }) => {
          const override = Object.prototype.hasOwnProperty.call(access.users, username) ? access.users[username] : undefined;
          const allowed = override === 'allow' || (!override && access.roles.includes(role));
          return <label key={username}>
            <span>{username}<small>{roleNames[role]} · {allowed ? '允许' : '拒绝'}</small></span>
            <select aria-label={username + ' 的共享权限'} value={override || 'inherit'} onChange={e => rule(username, e.target.value)}>
              <option value="inherit">跟随角色</option><option value="allow">允许</option><option value="deny">拒绝</option>
            </select>
          </label>;
        })}
        {previous.map(name => <div key={name}>{name} 已不在可配置成员中。
          <button type="button" className="ops-link" onClick={() => rule(name, 'inherit')}>移除旧规则</button>
        </div>)}
      </div>}
    </fieldset>
    {conflict && <p role="alert" className="ms-warning">其他操作已更改共享，请取消后重新打开。</p>}
    <div className="ms-links">
      <button className="ops-button ops-primary" type="button" disabled={!ready || busy} onClick={save}>
        <ShieldCheck size={16} aria-hidden />{editing ? '保存共享' : '开启共享'}
      </button>
      {editing && <button className="ops-button" type="button" disabled={busy} onClick={cancel}>取消编辑</button>}
    </div>
  </div>;
}

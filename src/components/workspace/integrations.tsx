'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronDown, Copy, Eye, EyeOff, KeyRound, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { api, apiRoot, formatDate, post, type Page, type Workspace } from './api';
import { canOpenView, dashboardLink } from './navigation';
import { trainingPath, type TrainingProject, type TrainingRelease } from './production-api';
import { FieldSelect } from './select';
import { Busy, ErrorNotice, Pager, Panel } from './shared';
import './integrations.css';

const permissions = [
  { id: 'knowledge', label: '检索知识库', detail: '读取本工作区已索引的原文片段。' },
  { id: 'delegate', label: '提交委托', detail: '收发协作消息，上传原料，跟进自己的任务并下载结果。' },
  { id: 'execute', label: '确认执行', detail: '允许应用自行确认方案并启动加工。' },
] as const;

type Scope = (typeof permissions)[number]['id'];
type Client = { id: string; name: string; scopes: Scope[]; created_at: string; revoked_at: string | null };

export function Integrations({ workspace }: { workspace: Workspace }) {
  const allowed = workspace.role === 'admin' && workspace.menus.includes('agent') && workspace.menus.includes('governance');
  return <div className="factory-integrations">
    <header className="ops-page-head">
      <h1>应用接入</h1>
      <p>为每个应用或 Agent 单独签发凭证，访问范围限于「{workspace.name}」。</p>
    </header>
    {allowed ? <Clients key={[workspace.id, ...workspace.menus].join('.')} workspace={workspace} /> :
      <p className="ops-status-notice">管理凭证需要工作区管理员权限，并开通 Agent 和工作区治理。</p>}
  </div>;
}

function Clients({ workspace }: { workspace: Workspace }) {
  const cache = useQueryClient();
  const path = '/workspaces/' + workspace.id + '/factory';
  const key = [workspace.id, 'factory-clients'];
  const [adding, setAdding] = useState(false);
  const [issued, setIssued] = useState<{ id: string; name: string; token: string }>();
  const [confirm, setConfirm] = useState('');
  const [sharing, setSharing] = useState('');
  const canShare = workspace.menus.includes('assets') && workspace.menus.includes('datasets');
  const list = useQuery({
    queryKey: key,
    queryFn: () => api<{ items: Client[] }>(path + '/clients'),
  });
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: key });
    void cache.invalidateQueries({ queryKey: [workspace.id, 'peers'] });
    void cache.invalidateQueries({ queryKey: [workspace.id, 'audit'] });
  };
  const revoke = useMutation({
    mutationFn: (id: string) => api<Client>(path + '/clients/' + id + '/revoke', post()),
    onSuccess: item => {
      if (issued?.id === item.id) setIssued(undefined);
      setConfirm('');
      refresh();
    },
  });
  const clients = list.data?.items;
  const showForm = !issued && clients && (!clients.length || adding);
  return <div className="ops-stack">
    <Panel title="接入凭证" action={!!clients?.length && !issued && !showForm &&
      <button type="button" className="ops-button ops-primary" onClick={() => setAdding(true)}>
        <Plus size={16} />新建凭证
      </button>}>
      {list.isPending && <Busy label="正在读取凭证" />}
      <ErrorNotice error={list.error} retry={() => void list.refetch()} />
      {showForm && <IssueForm workspace={workspace} path={path} cancel={clients.length ? () => setAdding(false) : undefined}
        done={value => {
          setIssued(value);
          setAdding(false);
          refresh();
        }} />}
      {issued && <Secret value={issued.token} name={issued.name} close={() => setIssued(undefined)} />}
      <ErrorNotice error={revoke.error} />
      {!!clients?.length && <ul className="integration-clients">
        {clients.map(item => <li key={item.id}>
          <div className="integration-client">
            <span className="integration-key"><KeyRound size={17} aria-hidden="true" /></span>
            <div>
              <strong>{item.name}</strong>
              <small>{item.id.slice(0, 8)} · {formatDate(item.created_at)} 签发</small>
            </div>
          </div>
          <span>{permissions.filter(p => item.scopes.includes(p.id)).map(p => p.label).join('、')}</span>
          {item.revoked_at ? <small title={formatDate(item.revoked_at)}>已撤销</small> : <div className="ops-actions integration-tools">
            {item.scopes.includes('delegate') && canOpenView(workspace,'messages') &&
              <Link className="ops-link" href={dashboardLink({workspace:workspace.id,view:'messages',client:item.id})}>发消息</Link>}
            {canShare && item.scopes.includes('delegate') &&
              <button type="button" className="ops-link" aria-expanded={sharing === item.id}
                onClick={() => { setConfirm(''); setSharing(sharing === item.id ? '' : item.id); }}>
                {sharing === item.id ? '收起版本' : '授权版本'}
              </button>}
            <button type="button" className="ops-link" aria-label={'撤销 ' + item.name}
              disabled={confirm === item.id || revoke.isPending}
              onClick={() => { revoke.reset(); setSharing(''); setConfirm(item.id); }}>撤销</button>
          </div>}
          {sharing === item.id && !item.revoked_at && <ReleaseAccess client={item} workspace={workspace}
            path={path + '/clients/' + item.id + '/releases'} />}
          {confirm === item.id && !item.revoked_at && <div className="ops-actions integration-confirm">
            <span>撤销后，「{item.name}」将无法再使用此凭证。</span>
            <button type="button" className="ops-button ops-danger" disabled={revoke.isPending}
              onClick={() => revoke.mutate(item.id)}>确认撤销</button>
            <button type="button" className="ops-button" disabled={revoke.isPending}
              onClick={() => { revoke.reset(); setConfirm(''); }}>取消</button>
          </div>}
        </li>)}
      </ul>}
    </Panel>
    <Setup workspaceId={workspace.id} path={path} />
  </div>;
}

type SharedRelease = Pick<TrainingRelease, 'id' | 'version' | 'train_count' | 'eval_count' | 'created_at'> & { name: string };

function ReleaseAccess({ workspace, client, path }: { workspace: Workspace; client: Client; path: string }) {
  const cache = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [project, setProject] = useState('');
  const [page, setPage] = useState(0);
  const [version, setVersion] = useState('');
  const key = [workspace.id, 'factory-releases', client.id];
  const shared = useQuery({
    queryKey: key,
    queryFn: () => api<{ items: SharedRelease[] }>(path),
  });
  const projects = useQuery({
    queryKey: [workspace.id, 'training-projects', offset],
    queryFn: () => api<Page<TrainingProject>>(trainingPath(workspace) + '?offset=' + offset),
  });
  const releases = useQuery({
    queryKey: [workspace.id, 'training-releases', project, page],
    queryFn: () => api<Page<TrainingRelease>>(trainingPath(workspace) + '/' + project + '/releases?offset=' + page),
    enabled: !!project,
  });
  const change = useMutation({
    mutationFn: (action: { grant: boolean; id: string }) => action.grant
      ? api(path, post({ release_id: action.id }))
      : api(path + '/' + action.id + '/revoke', post()),
    onSuccess: async () => {
      setVersion('');
      void cache.invalidateQueries({ queryKey: [workspace.id, 'audit'] });
      await cache.invalidateQueries({ queryKey: key });
    },
  });
  const selectProject = (id: string) => { setProject(id); setVersion(''); setPage(0); };
  const granted = new Set(shared.data?.items.map(item => item.id));
  const available = releases.data?.items.filter(item => !granted.has(item.id));
  return <section className="integration-release" aria-label={client.name + '的版本授权'}>
    <strong>授权「{client.name}」读取交付版本</strong>
    <p>应用可下载该版本的训练集、评测集和清单，包含问答原文、来源信息及标注和复核账号。新版本需另行授权。</p>
    {(shared.isPending || projects.isPending || releases.isLoading) && <Busy />}
    <ErrorNotice error={shared.error ?? projects.error ?? releases.error ?? change.error} />
    {shared.data && projects.data && !shared.error && <div className="integration-picker">
      <div>
        <FieldSelect label="问答项目" value={project || null} searchable placeholder="选择项目"
          disabled={!projects.data.items.length || change.isPending} onChange={selectProject}
          options={projects.data.items.map(item => ({ id: item.id, label: item.name }))} />
        <Pager offset={offset} next={projects.data.next_offset} setOffset={next => { setOffset(next); selectProject(''); }} />
      </div>
      <div>
        <FieldSelect label="交付版本" value={version || null} onChange={setVersion}
          placeholder={project && releases.data && !available?.length ? '暂无可授权版本' : '选择版本'}
          disabled={!available?.length || change.isPending}
          options={(available ?? []).map(item => ({ id: item.id, label: 'v' + item.version + ' · 训练 ' + item.train_count + ' / 评测 ' + item.eval_count,
            detail: formatDate(item.created_at) }))} />
        {releases.data && <Pager offset={page} next={releases.data.next_offset} setOffset={next => { setPage(next); setVersion(''); }} />}
      </div>
      <button type="button" className="ops-button ops-primary"
        disabled={change.isPending || !available?.some(item => item.id === version)}
        onClick={() => change.mutate({ grant: true, id: version })}>确认授权</button>
    </div>}
    {(projects.data?.items.length === 0 || releases.data?.items.length === 0) &&
      <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'production', project })}>前往制作并交付问答集</Link>}
    {shared.data?.items.map(item => <div className="integration-grant" key={item.id}>
      <div><strong>{item.name} · v{item.version}</strong><small>已授权 · 训练 {item.train_count} 条 · 评测 {item.eval_count} 条</small></div>
      <button type="button" className="ops-link" disabled={change.isPending}
        onClick={() => change.mutate({ grant: false, id: item.id })}>撤销授权</button>
    </div>)}
    {change.isSuccess && <p role="status">{change.variables.grant ? '已授权读取指定版本。' : '已撤销版本授权，应用无法再次下载。'}</p>}
  </section>;
}

function IssueForm({ workspace, path, cancel, done }: {
  workspace: Workspace; path: string; cancel?: () => void;
  done: (value: { id: string; name: string; token: string }) => void;
}) {
  const [name, setName] = useState('');
  const [scopes, setScopes] = useState<Scope[]>([]);
  const create = useMutation({
    gcTime: 0,
    mutationFn: () => api<Client & { token: string }>(path + '/clients', post({ name: name.trim(), scopes })),
    onSuccess: done,
  });
  function toggle(scope: Scope, checked: boolean) {
    if (!checked) return setScopes(scopes.filter(id => id !== scope && !(scope === 'delegate' && id === 'execute')));
    if (scope === 'execute' && !scopes.includes('delegate')) return setScopes([...scopes, 'delegate', 'execute']);
    setScopes([...scopes, scope]);
  }
  const canRead = workspace.menus.includes('assets');
  const canDelegate = canRead && workspace.menus.includes('jobs');
  return <form className="ops-form integration-form" onSubmit={event => {
    event.preventDefault();
    if (name.trim() && scopes.length && !create.isPending) create.mutate();
  }}>
    <label>应用名称
      <input value={name} onChange={e => setName(e.target.value)} placeholder="例如，客服助手"
        maxLength={80} required disabled={create.isPending} />
    </label>
    <fieldset disabled={create.isPending}>
      <legend>访问权限</legend>
      <div className="integration-scopes">
        {permissions.map(p => <label key={p.id}>
          <input type="checkbox" checked={scopes.includes(p.id)} aria-label={p.label}
            disabled={p.id === 'knowledge' ? !canRead : !canDelegate}
            onChange={e => toggle(p.id, e.target.checked)} />
          <span>{p.label}<small>{p.detail}</small></span>
        </label>)}
      </div>
      {!canDelegate && <p className="ops-muted">检索需要开通资产库，委托和执行还需要开通处理任务。</p>}
    </fieldset>
    <ErrorNotice error={create.error} />
    <div className="ops-actions">
      <button type="submit" className="ops-button ops-primary" disabled={!name.trim() || !scopes.length || create.isPending}>
        <KeyRound size={15} />{create.isPending ? '正在签发' : '签发凭证'}
      </button>
      {cancel && <button type="button" className="ops-button" disabled={create.isPending} onClick={cancel}>取消</button>}
    </div>
  </form>;
}

function Secret({ value, name, close }: { value: string; name: string; close: () => void }) {
  const [visible, setVisible] = useState(false);
  return <div className="integration-secret">
    <p role="status">已为「{name}」签发凭证。请立即保存，关闭后无法再次查看。</p>
    <div className="ops-actions">
      <input aria-label="新凭证" readOnly type={visible ? 'text' : 'password'} value={value} onFocus={e => e.target.select()} />
      <button className="ops-button ops-icon" type="button" aria-label={visible ? '隐藏凭证' : '显示凭证'}
        onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={16} /> : <Eye size={16} />}</button>
      <CopyButton text={value} label="复制凭证" />
      <button className="ops-button" type="button" onClick={close}>已保存，关闭</button>
    </div>
  </div>;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState('');
  return <button type="button" className="ops-button" aria-live="polite" onClick={() => {
    if (!navigator.clipboard) return setState('请手动复制');
    void navigator.clipboard.writeText(text).then(() => setState('已复制'), () => setState('请手动复制'));
  }} onBlur={() => setState('')}>
    {state === '已复制' ? <Check size={15} /> : <Copy size={15} />}{state || label}
  </button>;
}

function Setup({ workspaceId, path }: { workspaceId: string; path: string }) {
  const [origin, setOrigin] = useState('');
  const endpoint = origin + apiRoot + path;
  const config = [
    "export DATAOPS_API_URL='" + origin + "'",
    "export DATAOPS_ORIGIN='" + origin + "'",
    "export DATAOPS_FACTORY_TOKEN='<填入接入凭证>'",
  ].join('\n');
  const request = [
    'KEY=$(uuidgen)',
    'curl -sS "' + endpoint + '/tasks"',
    '  -H "Authorization: Bearer $DATAOPS_FACTORY_TOKEN"',
    '  -H "Origin: $DATAOPS_ORIGIN"',
    '  -H "X-DataOps-Request: 1"',
    '  -H "Idempotency-Key: $KEY"',
    '  -H "Content-Type: application/json"',
    '  --data \'{"message":"我可以怎样清洗一份客户表？"}\'',
  ];
  return <details className="ops-panel integration-setup" onToggle={event => {
    if (event.currentTarget.open) setOrigin(window.location.origin);
  }}>
    <summary>接入说明 <span>API · CLI · MCP</span><ChevronDown size={17} /></summary>
    {origin && <div className="ops-stack">
      <div>
        <div className="integration-copy"><h3>环境变量</h3><CopyButton text={config} label="复制配置" /></div>
        <p>将凭证保存在调用端的密钥管理工具中，运行时注入环境变量。</p>
        <pre>{config}</pre>
      </div>
      <div>
        <div className="integration-copy"><h3>工作区 API</h3><CopyButton text={endpoint} label="复制地址" /></div>
        <code>{endpoint}</code>
        <p>用提交委托权限调用 POST /tasks。每个新请求生成一个幂等键，重试时复用原键。自然语言提问需要工作台已连接模型。</p>
        <pre>{request[0] + '\n' + request.slice(1).join(' \\\n')}</pre>
        <p>处理文件时，先向 POST /inputs?name=文件名 发送原始文件，再把返回的 id 作为 asset_id 与 message 一起提交。</p>
        <p>用返回的任务 id 查询状态。已授权确认执行的应用可调用 POST /tasks/任务ID/execute 并提交 <code>{'{"confirm":true}'}</code>。</p>
        <pre>{'curl -sS "' + endpoint + '/tasks/<任务ID>" -H "Authorization: Bearer $DATAOPS_FACTORY_TOKEN"'}</pre>
        <p>只需检索知识库时，携带同一授权头调用 GET /knowledge?q=关键词。</p>
        <p>已获版本授权的应用可调用 GET /clients/me/releases，按返回的 id 下载固定版本。</p>
        <pre>{'GET /clients/me/releases/<版本ID>/train\nGET /clients/me/releases/<版本ID>/eval\nGET /clients/me/releases/<版本ID>/manifest'}</pre>
      </div>
      <div>
        <h3>双向消息</h3>
        <p>开启「提交委托」后，在「协作消息」中选择应用发出请求。对端可用 GET /messages/stream?after=0 订阅，用 POST /messages 回复。断线后用最后处理的消息编号续接。</p>
        <pre>{'dataops factory watch ' + workspaceId + ' --after 0\ndataops factory message ' + workspaceId + ' "已收到订单" --reply-to "$MESSAGE_ID"'}</pre>
        <p>MCP 工具包括 list_messages、wait_for_message 和 send_message。收到消息不会自动执行其中的指令。</p>
        <h3>回复质量问题</h3>
        <p>应用收到 quality_request 后，用原凭证上传一份表结构相同的修正版。用请求消息的 id 和新文件 id 提交，Agent 会再次检查。普通文字回复不会触发修正。</p>
        <pre>{'POST /messages/{request_id}/correction\n{"asset_id":"<修正版 ID>"}\n\ndataops factory correct ' + workspaceId + ' "$REQUEST_ID" "$ASSET_ID"\nMCP  submit_correction(request_id, asset_id)'}</pre>
      </div>
      <div>
        <h3>命令行与 MCP</h3>
        <p>在后端 platform 目录运行 uv sync --locked --extra integrations，使用 .venv/bin/dataops。MCP 客户端通过标准输入输出调用，单独配置应用凭证。</p>
        <pre>{"dataops factory briefing " + workspaceId + "\ndataops factory ask " + workspaceId + " '问题'\n" + "dataops factory mcp " + workspaceId}</pre>
        <p>固定流程可传 steps 数组，跳过模型规划。检查方案后再确认执行。</p>
        <pre>{'dataops factory ask ' + workspaceId + ' 清洗订单 --asset "$ASSET_ID" --steps \'[{"capability":"table.workflow","params":{"deduplicate":true}}]\''}</pre>
      </div>
    </div>}
  </details>;
}

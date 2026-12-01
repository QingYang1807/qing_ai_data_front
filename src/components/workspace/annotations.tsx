'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useRef, useState } from 'react';
import { api, apiRoot, type Asset, formatDate, type Page, post, sizeLabel, type Workspace } from './api';
import { useAssetChoices } from './asset-choices';
import { dashboardLink } from './navigation';
import { FieldSelect } from './select';
import { Busy, Empty, ErrorNotice, Pager, Panel } from './shared';

type Project = { id: string; name: string; source_asset_id: string; source_name: string; row_count: number; columns: string[] };
type SourceAsset = Asset & { metadata: { columns?: string[]; rows?: number } };
type Row = { id: string; offset: number; values: Record<string, string | null>; truncated_columns: string[] };
type Verdict = 'match' | 'non_match' | 'uncertain';
type Status = 'pending' | 'approved' | 'rejected';
type Task = {
  id: string; revision: number; left: Row; right: Row; verdict: Verdict; note: string; status: Status;
  annotator: string; reviewer: string | null; review_note: string | null; created_at: string; reviewed_at: string | null;
};

const verdicts = { match: '匹配', non_match: '不匹配', uncertain: '不确定' } satisfies Record<Verdict, string>;
const statuses = { pending: '待复核', approved: '已通过', rejected: '已驳回' } satisfies Record<Status, string>;
const statusStyle = { pending: 'ops-state-running', approved: 'ops-state-succeeded', rejected: 'ops-state-failed' };

export function Annotations({ workspace, username }: { workspace: Workspace; username: string }) {
  const client = useQueryClient();
  const base = '/workspaces/' + workspace.id + '/annotation-projects';
  const key = [workspace.id, 'annotation-projects'];
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<Project>();
  const [creating, setCreating] = useState(false);
  const projects = useQuery({
    queryKey: [...key, offset], queryFn: ({ signal }) => api<Page<Project>>(base + '?offset=' + offset, { signal }),
  });
  const project = selected ?? projects.data?.items[0];
  const writable = workspace.role !== 'viewer';
  return <div className="ops-stack">
    <Panel title="标注项目" action={writable && !!projects.data?.items.length &&
      <button type="button" className="ops-button" aria-expanded={creating} onClick={() => setCreating(!creating)}>
        {creating ? '关闭新建表单' : '新建项目'}
      </button>}>
      {projects.isPending && <Busy />}
      <ErrorNotice error={projects.error} retry={() => void projects.refetch()} />
      {!!projects.data?.items.length && <FieldSelect label="当前项目" searchable value={project?.id ?? null}
        options={projects.data.items.map(item => ({ id: item.id, label: item.name, detail: item.source_name }))}
        onChange={id => setSelected(projects.data.items.find(item => item.id === id))} />}
      {projects.data && <Pager offset={offset} next={projects.data.next_offset} setOffset={next => {
        setOffset(next); setSelected(undefined);
      }} />}
      {!writable && projects.data?.items.length === 0 && <Empty title="还没有标注项目" />}
      {writable && projects.data && (creating || !projects.data.items.length) &&
        <ProjectForm workspace={workspace} base={base} onCreate={item => {
          setSelected(item); setOffset(0); setCreating(false);
          void client.invalidateQueries({ queryKey: key });
        }} />}
    </Panel>
    {project && <nav className="ops-actions" aria-label="标注项目操作">
      <a className="ops-link" href="#annotation-review">前往独立复核</a>
      {writable && <a className="ops-link" href="#annotation-export">前往金标导出</a>}
    </nav>}
    {project && <ProjectReview key={project.id} workspace={workspace} username={username} project={project}
      path={base + '/' + project.id} writable={writable} />}
  </div>;
}

function ProjectForm({ workspace, base, onCreate }: { workspace: Workspace; base: string; onCreate: (project: Project) => void }) {
  const assets = useAssetChoices(workspace.id);
  const [asset, setAsset] = useState('');
  const [columns, setColumns] = useState<string[]>([]);
  const [columnSearch, setColumnSearch] = useState('');
  const source = useQuery({
    queryKey: [workspace.id, 'annotation-source', asset], enabled: !!asset,
    queryFn: ({ signal }) => api<SourceAsset>('/workspaces/' + workspace.id + '/assets/' + asset, { signal }),
  });
  const create = useMutation({
    mutationFn: (name: string) => api<Project>(base, post({ name, source_asset_id: asset, columns })),
    onSuccess: onCreate,
  });
  const available = Array.from(new Set(source.data?.metadata.columns ?? []));
  const options = available.filter(name => name.length <= 200 && name.toLowerCase().includes(columnSearch.trim().toLowerCase()));
  const rows = source.data?.metadata.rows;
  const eligible = rows !== undefined && rows >= 2 && rows <= 1_000_000;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!eligible || !columns.length) return;
    create.mutate(String(new FormData(event.currentTarget).get('name')).trim());
  }

  return <form className="ops-form" onSubmit={submit} style={{ marginTop: 12 }}>
    <div className="ops-form-grid">
      <label>项目名称<input name="name" maxLength={80} required /></label>
      <FieldSelect label="来源表格" searchable required value={asset || null} placeholder="请选择文件" loading={assets.loading}
        options={(assets.items ?? []).filter(item => item.kind === 'table' && item.size_bytes <= 32 * 1024 ** 2 &&
          /\.(csv|tsv|jsonl|ndjson|parquet)$/i.test(item.name)).map(item => ({ id: item.id, label: item.name, detail: sizeLabel(item.size_bytes) }))}
        onOpenChange={assets.setOpen} onChange={id => { setAsset(id); setColumns([]); setColumnSearch(''); create.reset(); }} />
    </div>
    <ErrorNotice error={assets.error ?? source.error} />
    {asset && source.isPending && <Busy label="正在读取证据字段" />}
    {source.data && (eligible ? <fieldset className="ops-fieldset">
      <legend>证据字段（已选 {columns.length}/8）</legend>
      {available.length > 12 && <label>筛选字段<input value={columnSearch} onChange={event => setColumnSearch(event.target.value)} /></label>}
      <div className="ops-form-grid ops-preview-table">
        {options.map(name => <label className="ops-checkbox break-all" key={name}>
          <input type="checkbox" checked={columns.includes(name)} disabled={columns.length === 8 && !columns.includes(name)}
            onChange={event => setColumns(current => event.target.checked ? [...current, name] : current.filter(column => column !== name))} />
          {name}
        </label>)}
      </div>
      {!options.length && <p className="ops-muted">没有符合条件的字段。</p>}
    </fieldset> : <p className="ops-status-notice">选择包含 2 至 100 万行的来源表格。</p>)}
    <ErrorNotice error={create.error} />
    <button className="ops-button ops-primary ops-fit" type="submit" disabled={!eligible || !columns.length || create.isPending}>
      {create.isPending ? '正在创建' : '创建标注项目'}
    </button>
  </form>;
}

function ProjectReview({ project, path, workspace, username, writable }: {
  project: Project; path: string; workspace: Workspace; username: string; writable: boolean;
}) {
  const client = useQueryClient();
  const pageSize = 20;
  const [rowOffset, setRowOffset] = useState(0);
  const [taskOffset, setTaskOffset] = useState(0);
  const [filter, setFilter] = useState('');
  const [taskId, setTaskId] = useState<string>();
  const [left, setLeft] = useState<Row>();
  const [right, setRight] = useState<Row>();
  const [replaces, setReplaces] = useState<Task>();
  const [verdict, setVerdict] = useState('');
  const [note, setNote] = useState('');
  const [feedback, setFeedback] = useState('');
  const labelForm = useRef<HTMLFormElement>(null);
  const key = [workspace.id, 'annotation-projects', project.id];
  const assetHref = (asset: string) => dashboardLink({ tenant: workspace.tenant_id, workspace: workspace.id, view: 'assets', asset });
  const rows = useQuery({
    queryKey: [...key, 'rows', rowOffset], queryFn: ({ signal }) => api<Page<Row>>(
      path + `/rows?offset=${rowOffset}&limit=${pageSize}`, { signal }),
  });
  const tasks = useQuery({
    queryKey: [...key, 'tasks', filter, taskOffset], queryFn: ({ signal }) => {
      const params = new URLSearchParams({ offset: String(taskOffset) });
      if (filter) params.set('status', filter);
      return api<Page<Task>>(path + '/tasks?' + params, { signal });
    },
  });
  const task = tasks.data?.items.find(item => item.id === taskId) ?? tasks.data?.items[0];
  const submit = useMutation({
    mutationFn: () => api<Task>(path + '/tasks', post({
      left_offset: left?.offset, right_offset: right?.offset, verdict, note, replaces_task_id: replaces?.id,
    })),
    onSuccess: item => {
      setLeft(undefined); setRight(undefined); setReplaces(undefined); setVerdict(''); setNote('');
      setTaskId(item.id); setTaskOffset(0); setFilter(''); setFeedback('已提交，等待另一位成员复核。');
      void client.invalidateQueries({ queryKey: [...key, 'tasks'] });
    },
  });
  const review = useMutation({
    mutationFn: (input: { task: string; decision: 'approve' | 'reject'; note: string }) => api<Task>(
      path + '/tasks/' + input.task + '/review', post({ decision: input.decision, note: input.note })),
    onSuccess: item => {
      setFeedback(item.status === 'approved' ? '已通过复核。' : '已驳回标注。');
      void client.invalidateQueries({ queryKey: [...key, 'tasks'] });
    },
    onError: () => void client.invalidateQueries({ queryKey: [...key, 'tasks'] }),
  });
  const save = useMutation({
    mutationFn: () => api<Asset>(path + '/export', post()),
    onSuccess: () => void client.invalidateQueries({ queryKey: [workspace.id, 'assets'] }),
  });

  function revise(item: Task) {
    submit.reset(); setFeedback('');
    setLeft(item.left); setRight(item.right); setReplaces(item); setVerdict(item.verdict); setNote(item.note);
    labelForm.current?.focus();
  }

  function label(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (left && right && verdict) submit.mutate();
  }

  function adjudicate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const decision = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value');
    if (task && (decision === 'approve' || decision === 'reject')) {
      const reviewNote = String(new FormData(event.currentTarget).get('note') ?? '').trim();
      review.mutate({ task: task.id, decision, note: reviewNote });
    }
  }

  return <>
    <Panel title="来源证据" action={<Link className="ops-link" href={assetHref(project.source_asset_id)}>{project.source_name}</Link>}>
      <div className="ops-form">
        <p className="ops-muted">{project.row_count.toLocaleString('zh-CN')} 行{writable ? ' · 从表中选择记录 A 和记录 B。' : ''}</p>
        {rows.isPending && <Busy />}
        <ErrorNotice error={rows.error} retry={() => void rows.refetch()} />
        {!!rows.data?.items.length && <div className="ops-table-wrap ops-preview-table" tabIndex={0} aria-label="来源记录表">
          <table className="ops-table"><thead><tr><th>源行</th>{project.columns.map(col => <th key={col}>{col}</th>)}
            {writable && <th>选入配对</th>}</tr></thead>
            <tbody>{rows.data.items.map(row => <tr key={row.id} className={row.id === left?.id || row.id === right?.id ? 'ops-active-row' : undefined}>
              <td>{row.offset + 1}</td>
              {project.columns.map(col => <td key={col} style={{ minWidth: '6ch' }}><EvidenceValue row={row} column={col} /></td>)}
              {writable && <td><div className="ops-actions" style={{ minWidth: 94 }}>
                <button type="button" className={'ops-button' + (row.id === left?.id ? ' ops-primary' : '')}
                  aria-label={`选择第 ${row.offset + 1} 行为记录 A`} aria-pressed={row.id === left?.id}
                  disabled={!!replaces || row.id === right?.id} onClick={() => { setLeft(row); submit.reset(); setFeedback(''); }}>A</button>
                <button type="button" className={'ops-button' + (row.id === right?.id ? ' ops-primary' : '')}
                  aria-label={`选择第 ${row.offset + 1} 行为记录 B`} aria-pressed={row.id === right?.id}
                  disabled={!!replaces || row.id === left?.id} onClick={() => { setRight(row); submit.reset(); setFeedback(''); }}>B</button>
              </div></td>}
            </tr>)}</tbody>
          </table>
        </div>}
        {rows.data && (!!rowOffset || rows.data.next_offset !== null) && <div className="ops-pager">
          <button type="button" className="ops-button" disabled={rowOffset === 0} onClick={() => setRowOffset(rowOffset - pageSize)}>上一页</button>
          <span>第 {Math.floor(rowOffset / pageSize) + 1} 页</span>
          <button type="button" className="ops-button" disabled={rows.data.next_offset === null}
            onClick={() => rows.data.next_offset !== null && setRowOffset(rows.data.next_offset)}>下一页</button>
        </div>}
        {writable && <form className="ops-form" ref={labelForm} tabIndex={-1} onSubmit={label}>
          <fieldset className="ops-fieldset">
            <legend>{replaces ? '修订标注' : '配对结论'}</legend>
            <PairEvidence columns={project.columns} left={left} right={right} />
            <div className="ops-form-grid">
              <FieldSelect label="实体匹配结论" placeholder="选择结论" value={verdict || null} onChange={setVerdict} required
                options={Object.entries(verdicts).map(([id, label]) => ({ id, label }))} />
              <label>依据备注<textarea value={note} maxLength={1000} rows={2} onChange={event => setNote(event.target.value)} /></label>
            </div>
            <div className="ops-actions">
              <button className="ops-button ops-primary" disabled={!left || !right || !verdict || submit.isPending} type="submit">
                {submit.isPending ? '正在提交' : '提交复核'}
              </button>
              {(left || right) && <button type="button" className="ops-button" onClick={() => {
                setLeft(undefined); setRight(undefined); setReplaces(undefined); setVerdict(''); setNote(''); submit.reset();
              }}>{replaces ? '取消修订' : '清空配对'}</button>}
            </div>
            <ErrorNotice error={submit.error} />
          </fieldset>
        </form>}
      </div>
    </Panel>
    <div id="annotation-review" tabIndex={-1} style={{ scrollMarginTop: 96 }}><Panel title="独立复核">
      <div className="ops-form">
        <FieldSelect label="状态" value={filter || 'all'} options={[
          { id: 'all', label: '全部状态' }, ...Object.entries(statuses).map(([id, label]) => ({ id, label })),
        ]} onChange={value => { setFilter(value === 'all' ? '' : value); setTaskOffset(0); setTaskId(undefined); review.reset(); }} />
        {feedback && <p role="status" className="ops-muted">{feedback}</p>}
        {tasks.isPending && <Busy />}
        <ErrorNotice error={tasks.error} retry={() => void tasks.refetch()} />
        <ErrorNotice error={review.error} />
        {tasks.data?.items.length === 0 && <Empty title="此状态暂无标注" />}
        {!!tasks.data?.items.length && <FieldSelect label="标注记录" searchable value={task?.id ?? null} options={tasks.data.items.map(item => ({
          id: item.id,
          label: `第 ${item.left.offset + 1} / ${item.right.offset + 1} 行 · ${verdicts[item.verdict]}`,
          detail: `${statuses[item.status]} · ${item.annotator} · 修订 ${item.revision}`,
        }))} onChange={id => { setTaskId(id); review.reset(); setFeedback(''); }} />}
        {task && <>
          <PairEvidence columns={project.columns} left={task.left} right={task.right} />
          <div className="ops-actions">
            <span className={'ops-badge ' + statusStyle[task.status]}>{statuses[task.status]}</span>
            <span className="ops-muted">{task.annotator} · {verdicts[task.verdict]} · {formatDate(task.created_at)}</span>
          </div>
          {task.note && <p className="ops-muted break-all">依据备注 · {task.note}</p>}
          {task.reviewer && <p className="ops-muted">复核人 {task.reviewer}{task.reviewed_at ? ' · ' + formatDate(task.reviewed_at) : ''}</p>}
          {task.review_note && <p className="ops-muted break-all">复核备注 · {task.review_note}</p>}
          {writable && task.status === 'pending' && (task.annotator === username ?
            <p className="ops-muted">该标注由你提交，需要另一位工作区编辑者复核。</p> :
            <form className="ops-form" key={task.id} onSubmit={adjudicate}>
              <label>复核备注<textarea name="note" rows={2} maxLength={1000} /></label>
              <div className="ops-actions">
                <button type="submit" value="approve" className="ops-button ops-primary" disabled={review.isPending}>通过标注</button>
                <button type="submit" value="reject" className="ops-button ops-danger" disabled={review.isPending}>驳回标注</button>
              </div>
            </form>)}
          {writable && task.status === 'rejected' && <button type="button" className="ops-button ops-fit" onClick={() => revise(task)}>修订这对记录</button>}
        </>}
      </div>
      {tasks.data && <Pager offset={taskOffset} next={tasks.data.next_offset} setOffset={value => { setTaskId(undefined); setTaskOffset(value); }} />}
    </Panel>
    </div>
    {writable && <div id="annotation-export" tabIndex={-1} style={{ scrollMarginTop: 96 }}><Panel title="金标资产">
      <div className="ops-form">
        <p className="ops-muted">导出已复核通过的匹配和不匹配记录。正式发布可从资产库提交表格快照。</p>
        <button type="button" className="ops-button ops-primary ops-fit" onClick={() => save.mutate()} disabled={save.isPending}>
          {save.isPending ? '正在导出' : '导出金标 Parquet'}
        </button>
        <ErrorNotice error={save.error} />
        {save.data && <div className="ops-actions" role="status">
          <span>金标资产已保存</span>
          <Link href={assetHref(save.data.id)} className="ops-link">查看资产</Link>
          <a href={`${apiRoot}/workspaces/${workspace.id}/assets/${save.data.id}/content`} className="ops-link">下载 Parquet</a>
        </div>}
      </div>
    </Panel></div>}
  </>;
}

function PairEvidence({ columns, left, right }: { columns: string[]; left?: Row; right?: Row }) {
  if (!left && !right) return <p className="ops-muted">尚未选择配对记录。</p>;
  return <div className="ops-table-wrap"><table className="ops-table">
    <thead><tr><th>证据字段</th><th>记录 A{left && ` · 第 ${left.offset + 1} 行`}</th><th>记录 B{right && ` · 第 ${right.offset + 1} 行`}</th></tr></thead>
    <tbody>{columns.map(column => <tr key={column}><td>{column}</td>
      <td>{left ? <EvidenceValue row={left} column={column} /> : '未选择'}</td>
      <td>{right ? <EvidenceValue row={right} column={column} /> : '未选择'}</td>
    </tr>)}</tbody>
  </table></div>;
}

function EvidenceValue({ row, column }: { row: Row; column: string }) {
  const value = row.values[column];
  if (value == null || value === '') return <span className="ops-muted">空</span>;
  return <>{value}{row.truncated_columns.includes(column) && <span className="ops-row-note">已截断</span>}</>;
}

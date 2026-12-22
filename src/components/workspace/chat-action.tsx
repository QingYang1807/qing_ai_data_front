'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Clock3, Database, Download, Pause, Play, RefreshCw, Workflow } from 'lucide-react';
import { useState } from 'react';
import { api, apiRoot, formatDate, outputNames, post, statusNames, type AssetPreview, type PreviewGrid, type Workspace } from './api';
import type { ActionState, DataSource } from './chat-api';
import { AssetOutput, Busy, ErrorNotice } from './shared';

const confirmations = {
  workflow: '确认运行工作流',
  automation: '确认启用自动化',
  update: '确认更新自动化',
  run: '确认立即运行',
  pause: '确认暂停',
  resume: '确认恢复',
  inspect: '',
};
const states: Record<string, string> = {
  ...statusNames, waiting: '等待上游', blocked: '已阻塞', pending: '待执行', skipped: '已跳过', retrying: '等待重试',
};
const triggers: Record<string, string> = { interval: '定时', manual: '手动', upload: '文件上传' };
const active = ['queued', 'running', 'retrying'];

type Props = {
  workspace: Workspace;
  exchange: string;
  title: string;
  latest: boolean;
  disabled: boolean;
  choose: (item: DataSource) => void;
  suggest: (message: string) => void;
};

export function ActionCard(props: Props) {
  const [runId, select] = useState<string | null>(null);
  return <ActionView {...props} runId={runId} select={select} />;
}

export function ActionView({ workspace, exchange, title, latest, disabled, choose, suggest, runId, select }: Props & {
  runId: string | null;
  select: (id: string | null) => void;
}) {
  const cache = useQueryClient();
  const path = '/workspaces/' + workspace.id + '/chat/actions/' + encodeURIComponent(exchange);
  const key = [workspace.id, 'chat-action', exchange];
  const history = runId ? 'run_id=' + encodeURIComponent(runId) : '';
  const query = useQuery({
    queryKey: runId ? [...key, runId] : key,
    queryFn: ({ signal }) => api<ActionState>(history ? path + '?' + history : path, { signal }),
    refetchInterval: query => {
      const data = query.state.data;
      if (!data?.confirmed || query.state.error) return false;
      if (active.includes(data.status ?? '')) return 1500;
      if (runId) return false;
      if (active.includes(data.rule?.history[0]?.status ?? '')) return 1500;
      return latest && data.rule?.enabled ? 12000 : false;
    },
  });
  const confirm = useMutation({
    mutationFn: () => api<ActionState>(path + '/confirm', post()),
    onSuccess: data => {
      cache.setQueryData(key, data);
      for (const list of ['automations', 'watch', 'factory', 'runs']) {
        void cache.invalidateQueries({ queryKey: [workspace.id, list] });
      }
    },
    // A change to one rule also changes its earlier cards in this conversation.
    onSettled: () => cache.invalidateQueries({ queryKey: [workspace.id, 'chat-action'] }),
  });
  const data = query.data;
  const editable = workspace.role !== 'viewer';
  const button = !runId && data && !data.confirmed && confirmations[data.action];
  const Icon = runId || data?.schedule || data?.rule ? Clock3 : Workflow;
  const heading = runId ? '历史运行' + (data?.rule ? ' · ' + data.rule.name : '') : data?.title ?? title;
  return (
    <section className="qc-data qc-action-plan" aria-label={heading} data-history-run={runId}
      data-action={data?.action} data-confirmed={data?.confirmed} data-status={data?.status}>
      <div className="qc-data-head">
        <strong><Icon size={17} />{heading}</strong>
        <div className="ops-actions" aria-live="polite">
          {button && <span className="ops-badge">待确认</span>}
          {data?.status && <Status value={data.status} />}
          {!runId && data?.confirmed && !data.status && !data.rule && <span className="ops-badge">已确认</span>}
          {runId && <button className="qc-action" autoFocus onClick={() => select(null)}>
            <ArrowLeft size={14} />返回当前
          </button>}
          {data && <button aria-label="刷新运行状态" title="刷新运行状态" disabled={query.isFetching || confirm.isPending}
            onClick={() => void query.refetch()}><RefreshCw size={14} /></button>}
        </div>
      </div>
      {query.isPending && <Busy label={runId ? '正在读取历史运行…' : '正在读取方案…'} />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {data && !query.error && (
        <>
          {!runId && (data.schedule || data.rule) && <Automation data={data} select={select} />}
          {(data.inputs.length > 0 || data.nodes.length > 0) && <Plan data={data} historical={!!runId} />}
          {data.run_id && <p className="qc-run-id">运行编号 <code>{data.run_id}</code></p>}
          {button && <div className="qc-approval">
            <ErrorNotice error={confirm.error} />
            {editable ? (
              <button className="ops-button ops-primary" disabled={disabled || confirm.isPending}
                onClick={() => confirm.mutate()}>
                {data.action === 'pause' ? <Pause size={15} /> : <Play size={15} />}
                {confirm.isPending ? '正在提交…' : button}
              </button>
            ) : <p>只读成员无法确认此操作。</p>}
          </div>}
          {data.confirmed && data.outputs.map(output => (
            <section key={output.name} data-output={output.name} className="qc-output">
              <div className="qc-output-head">
                <strong>
                  {output.name.replace(/^step(\d+)_(.+)$/, (_, step: string, role: string) =>
                    '步骤 ' + step + ' · ' + (outputNames[role] ?? role))}
                  {output.rows != null && ' · ' + output.rows.toLocaleString('zh-CN') + ' 行'}
                </strong>
                <div className="ops-actions">
                  {output.kind === 'table' ? ['csv', 'xlsx'].map(format => (
                    <a key={format} className="ops-link" download data-format={format}
                      href={apiRoot + path + '/export/' + encodeURIComponent(output.name) + '?format=' + format + (history ? '&' + history : '')}>
                      <Download size={14} />{format.toUpperCase()}
                    </a>
                  )) : <AssetOutput workspace={workspace.id} asset={output.asset_id} label={output.name} />}
                  <button className="qc-action" disabled={disabled} onClick={() => choose({ asset_id: output.asset_id })}>
                    <Database size={14} />用此结果
                  </button>
                </div>
              </div>
              {output.truncated && <p className="ops-status-notice">查询结果已达到行数上限，下载也只包含保留的行。</p>}
              {output.kind === 'table' && <OutputPreview workspace={workspace.id} asset={output.asset_id} title={output.name} />}
            </section>
          ))}
          {!runId && data.action === 'workflow' && data.status === 'succeeded' && latest && editable && (
            <div className="qc-suggestions ops-actions">
              <small>复用流程</small>
              <button className="qc-action" disabled={disabled}
                onClick={() => suggest('请把刚运行成功的工作流设为每 60 分钟运行一次的自动化，先让我确认规则。')}>
                设为定时任务
              </button>
              <button className="qc-action" disabled={disabled}
                onClick={() => suggest('为刚运行成功的工作流创建上传触发的自动化。用新上传的同格式文件替换第一份输入，其余输入保持不变。')}>
                上传时触发
              </button>
              <button className="qc-action" disabled={disabled} onClick={() => suggest('用当前输入重新运行上一个工作流。')}>
                重新运行工作流
              </button>
            </div>
          )}
          {!runId && data.confirmed && latest && editable && data.rule && (
            <div className="qc-suggestions ops-actions">
              <small>继续提问</small>
              {(data.rule.enabled ? ['立即运行一次', '暂停这条自动化', '查看运行情况'] : ['恢复这条自动化', '查看运行情况'])
                .map(text => (
                  <button key={text} className="qc-action" disabled={disabled} onClick={() => suggest(text)}>{text}</button>
                ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Status({ value }: { value: string }) {
  return <span className={'ops-badge ops-state-' + value}>{states[value] ?? value}</span>;
}

function Plan({ data, historical }: { data: ActionState; historical: boolean }) {
  return (
    <details className="qc-plan" open={historical || !data.confirmed || (!data.rule && data.status !== 'succeeded') || data.status === 'failed'}>
      <summary>{historical ? '实际输入与执行步骤' : '工作流方案'} · {data.inputs.length} 份输入 · {data.nodes.length} 个步骤</summary>
      <dl className="qc-bindings">
        {data.inputs.map(item => (
          <div key={item.key}>
            <dt><code>{item.key}</code></dt>
            <dd>{item.name}{item.version && <small> · 版本 {item.version.slice(0, 8)}</small>}</dd>
          </div>
        ))}
      </dl>
      <ol className="qc-steps">
        {data.nodes.map((node, index) => {
          const sql = node.params.sql;
          const params = typeof sql === 'string'
            ? Object.fromEntries(Object.entries(node.params).filter(([key]) => !['sql', 'limit', 'require_complete'].includes(key)))
            : node.params;
          return (
            <li key={node.id}>
              <span className="qc-step-number">{index + 1}</span>
              <div>
                <div className="ops-actions">
                  <strong>{node.title}</strong>
                  <small>{node.id} · {node.operator}</small>
                  {node.status && <Status value={node.status} />}
                </div>
                <div className="qc-ports">
                  {Object.entries(node.inputs).map(([port, from]) => (
                    <code key={port}>{port} ← {from}</code>
                  ))}
                </div>
                {typeof sql === 'string' && (
                  <>
                    <pre aria-label="SQL"><code>{sql}</code></pre>
                    {typeof node.params.limit === 'number' && <p>最多输出 {node.params.limit.toLocaleString('zh-CN')} 行（limit）</p>}
                    {node.params.require_complete === true && <p>超过上限时停止，避免结果不完整</p>}
                    {node.params.require_complete === false && <p>超过上限时只保留前面的记录</p>}
                  </>
                )}
                {!!Object.keys(params).length && <pre aria-label="运行参数">{JSON.stringify(params, null, 2)}</pre>}
                {node.error && <p role="alert">{node.error}</p>}
              </div>
            </li>
          );
        })}
      </ol>
    </details>
  );
}

function Automation({ data, select }: { data: ActionState; select: (id: string | null) => void }) {
  const rule = data.rule;
  const schedule = data.schedule;
  const updating = data.action === 'update' && !data.confirmed;
  return (
    <div className="qc-rule">
      <div className="ops-actions">
        <strong>{rule?.name ?? schedule?.name}</strong>
        {rule && <span className={'ops-badge' + (rule.enabled ? ' ops-state-succeeded' : '')}>
          {rule.enabled ? '已启用' : '已暂停'}
        </span>}
      </div>
      {schedule && <p>
        {data.action === 'update' && (updating ? '确认后改为' : '当前规则 · ')}
        {schedule.trigger === 'interval'
          ? '每 ' + schedule.interval_minutes + ' 分钟运行一次'
          : '上传同格式文件时触发' + (schedule.prefix ? ' · 文件名以「' + schedule.prefix + '」开头' : '') +
            '。新文件替换第一份输入，其余输入保持不变。'}
      </p>}
      {rule && (
        <>
          <p>共运行 {rule.run_count} 次{!updating && rule.enabled && rule.next_run_at && ' · 下次运行 ' + formatDate(rule.next_run_at)}</p>
          {rule.last_error && <p role="alert">{rule.last_error}</p>}
          {rule.history.length > 0 && (
            <details open className="qc-runs">
              <summary>最近运行记录</summary>
              {rule.history.map((run, index) => (
                <div key={run.run_id ?? index} data-run-id={run.run_id}>
                  <div className="ops-actions">
                    <time>{formatDate(run.created_at)}</time>
                    <span>{triggers[run.trigger] ?? run.trigger}</span>
                    <span>{run.asset_name}</span>
                    <Status value={run.status} />
                    {run.run_id && <code>{run.run_id}</code>}
                    {run.run_id && <button className="qc-action" onClick={() => select(run.run_id)}>查看结果</button>}
                  </div>
                  {run.error && <p role="alert">{run.error}</p>}
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </div>
  );
}

function OutputPreview({ workspace, asset, title }: { workspace: string; asset: string; title: string }) {
  const preview = useQuery({
    queryKey: [workspace, 'chat-preview', asset],
    queryFn: ({ signal }) => api<AssetPreview>(
      '/workspaces/' + workspace + '/assets/' + encodeURIComponent(asset) + '/preview?limit=20', { signal }),
  });
  if (preview.isPending) return <Busy label="正在读取结果…" />;
  if (preview.isError) return <ErrorNotice error={preview.error} retry={() => void preview.refetch()} />;
  const grid = preview.data.data;
  if (!grid.columns || !grid.rows) return <p>{grid.message ?? '暂无表格预览，请下载查看。'}</p>;
  return (
    <>
      {preview.data.truncated && <p>预览仅显示部分内容，共展示 {grid.rows.length} 行。</p>}
      <ChatTable title={title} columns={grid.columns} rows={grid.rows} />
    </>
  );
}

export function ChatTable({ title, columns, rows }: Pick<PreviewGrid, 'columns' | 'rows'> & { title: string }) {
  return (
    <div className="ops-table-wrap">
      <table className="ops-table" aria-label={title}>
        <thead><tr>{columns.map((column, i) => <th key={i}>{column}</th>)}</tr></thead>
        <tbody>{rows.map((row, i) => (
          <tr key={i}>{row.map((cell, j) => (
            <td key={j}>{cell == null ? <span className="ops-muted">空值</span>
              : typeof cell === 'object' ? JSON.stringify(cell) : String(cell)}</td>
          ))}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}

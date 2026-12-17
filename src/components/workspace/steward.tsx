'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, FileSpreadsheet, History, Pause, Play, Radar, Workflow } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, formatDate, type Page, post, type Workspace } from './api';
import { canOpenView, dashboardLink } from './navigation';
import { Busy, Empty, ErrorNotice, Pager } from './shared';
import './steward.css';

const labels = {
  decision: '待我决策',
  repairing: '修复中',
  waiting: '等应用回复',
  done: '已完成',
  dismissed: '已保留现状',
  skipped: '已跳过',
};

type Item = {
  id: string;
  kind: 'quality' | 'pipeline';
  title: string;
  summary: string;
  status: keyof typeof labels;
  action: 'clean' | 'retry' | null;
  asset_id: string | null;
  asset_name: string | null;
  run_id: string | null;
  task_id: string | null;
  client_id: string | null;
  peer_message_id: number | null;
  evidence: { replacement_id?: string; output_asset_id?: string; repaired?: boolean };
  updated_at: string;
  events: { status: keyof typeof labels; summary: string; created_at: string }[];
};
type Report = Page<Item> & {
  enabled: boolean;
  worker_ready: boolean;
  scanning: boolean;
  last_scan_at: string | null;
  next_scan_at: string | null;
  error: string | null;
  counts: {
    inspected: number;
    repaired: number;
    waiting: number;
    decision: number;
    repairing: number;
    skipped: number;
  };
};

const scanTime = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
const path = (workspace: Workspace) => '/workspaces/' + workspace.id + '/factory/steward';
const link = (workspace: Workspace) => dashboardLink({ workspace: workspace.id, view: 'steward' });

function useReport(workspace: Workspace, status = '', offset = 0, poll = false) {
  const params = new URLSearchParams({ offset: String(offset) });
  if (status) params.set('status', status);
  return useQuery({
    queryKey: [workspace.id, 'steward', status, offset],
    queryFn: () => api<Report>(path(workspace) + '?' + params),
    staleTime: 4000,
    // The header refreshes the first page, shared with the home summary and its decision.
    refetchInterval:
      poll || status || offset
        ? (q) => (q.state.data?.scanning ? 2000 : q.state.data?.counts.repairing ? 4000 : 12000)
        : false,
  });
}

export function StewardPulse({ workspace }: { workspace: Workspace }) {
  const report = useReport(workspace, '', 0, true);
  const data = report.data;
  const available = !report.error && data?.enabled && data.worker_ready && !data.error;
  const text = report.error
    ? '状态不可用'
    : !data
      ? '连接中'
      : !data.enabled
        ? '巡检已暂停'
        : !data.worker_ready
          ? '加工服务离线'
          : data.error
            ? '巡检异常'
            : data.counts.decision
              ? data.counts.decision + ' 项待决策'
              : data.scanning
                ? '正在巡检'
                : data.last_scan_at
                  ? 'Agent 值班中'
                  : '等待首次巡检';
  return (
    <Link className={'studio-pulse' + (available && !data.counts.decision ? ' ready' : '')} href={link(workspace)}>
      <i />
      {text}
    </Link>
  );
}

function Totals({ counts }: { counts: Report['counts'] }) {
  return (
    <span className="steward-totals">
      <span title="已检查的表格数">
        已检查 <b>{counts.inspected}</b> 份表格
      </span>
      <span title="已修复的流水线数">
        已修复 <b>{counts.repaired}</b> 条流水线
      </span>
      <span>
        等回复 <b>{counts.waiting}</b>
      </span>
      <span className={counts.decision ? 'attention' : ''}>
        待我决策 <b>{counts.decision}</b>
      </span>
    </span>
  );
}

export function StewardBrief({ workspace }: { workspace: Workspace }) {
  const report = useReport(workspace);
  if (report.error) return <ErrorNotice error={report.error} retry={() => void report.refetch()} />;
  const data = report.data;
  if (!data) return <Busy label="正在读取巡检记录" />;
  return (
    <Link href={link(workspace)} className="steward-brief">
      <span>
        {!data.enabled
          ? '巡检已暂停'
          : !data.worker_ready
            ? '加工服务离线'
            : data.error
              ? '巡检异常，查看原因'
              : data.last_scan_at
                ? '上次巡检 ' + scanTime.format(new Date(data.last_scan_at))
                : '等待首次巡检'}
        <ChevronRight size={14} />
      </span>
      <Totals counts={data.counts} />
    </Link>
  );
}

type Command = { kind: 'scan' | 'pause' | 'resume' } | { kind: 'approve' | 'dismiss'; item: Item };
function useCommand(workspace: Workspace) {
  const cache = useQueryClient();
  const command = useMutation({
    mutationFn: (request: Command) => {
      if ('item' in request)
        return api(
          path(workspace) + '/' + request.item.id + '/' + request.kind,
          post({ updated_at: request.item.updated_at }),
        );
      return api(path(workspace) + '/' + request.kind, post());
    },
    onSettled: async (_, error, request) => {
      if (!error && request.kind === 'approve') {
        void cache.invalidateQueries({ queryKey: [workspace.id, 'factory'] });
        void cache.invalidateQueries({ queryKey: [workspace.id, 'watch'] });
      }
      await cache.invalidateQueries({ queryKey: [workspace.id, 'steward'] });
    },
  });
  const reset = command.reset;
  useEffect(() => {
    if (!command.isSuccess) return;
    const timer = window.setTimeout(reset, 5000);
    return () => window.clearTimeout(timer);
  }, [command.isSuccess, reset]);
  return command;
}

function Feedback({ command }: { command: ReturnType<typeof useCommand> }) {
  if (command.error) return <ErrorNotice error={command.error} />;
  if (!command.isSuccess) return null;
  const request = command.variables;
  const feedback = {
    scan: '已请求立即巡检，结果将自动更新。',
    pause: '巡检已暂停。已启动的任务和自动化规则照常运行。',
    resume: '已恢复自动巡检。',
    approve: '已确认，进度可在巡检记录中查看。',
    dismiss: '已保留现状。',
  };
  return (
    <div role="status" className="steward-feedback">
      {'item' in request && request.item.title + ' · '}
      {feedback[request.kind]}
    </div>
  );
}

function Decisions({
  item,
  command,
  enabled,
}: {
  item: Item;
  command: ReturnType<typeof useCommand>;
  enabled: boolean;
}) {
  const busy = command.isPending && 'item' in command.variables && command.variables.item.id === item.id;
  return (
    <div className="ops-actions steward-actions">
      {item.action && (
        <button
          className="ops-button ops-primary"
          disabled={!enabled || command.isPending}
          onClick={() => command.mutate({ kind: 'approve', item })}
        >
          {busy && command.variables.kind === 'approve'
            ? '正在提交…'
            : item.action === 'clean'
              ? '生成去重副本'
              : '重试失败节点'}
        </button>
      )}
      <button
        className="ops-button"
        disabled={command.isPending}
        title="结束本次决策，不更改文件或重试流水线"
        onClick={() => command.mutate({ kind: 'dismiss', item })}
      >
        {busy && command.variables.kind === 'dismiss' ? '正在提交…' : '保留现状'}
      </button>
      {item.action && !enabled && <small>恢复巡检后可执行</small>}
    </div>
  );
}

export function StewardDecision({ workspace }: { workspace: Workspace }) {
  const report = useReport(workspace);
  const command = useCommand(workspace);
  const item = report.data?.items.find((row) => row.status === 'decision');
  if (report.error || !report.data) return null;
  if (!item) return <Feedback command={command} />;
  return (
    <section className="steward-decision" aria-label="待我决策">
      <div>
        <Link className="steward-question" href={link(workspace)}>
          <b>待我决策</b>
          <strong>{item.title}</strong>
          <ChevronRight size={15} />
        </Link>
        <p>{item.summary}</p>
      </div>
      <Decisions item={item} enabled={report.data.enabled} command={command} />
      <Feedback command={command} />
    </section>
  );
}

export function Steward({ workspace }: { workspace: Workspace }) {
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const report = useReport(workspace, status, offset);
  const data = report.data;
  const command = useCommand(workspace);
  return (
    <div className="desk steward">
      <header>
        <div>
          <h1>Agent 值班</h1>
          <p>自动检查表格质量，尝试修复失败的流水线，必要时向来源应用索取修正版。</p>
        </div>
        {data && !report.error && (
          <div className="ops-actions steward-controls">
            <button
              className="ops-button"
              disabled={command.isPending}
              onClick={() => command.mutate({ kind: data.enabled ? 'pause' : 'resume' })}
            >
              {data.enabled ? <Pause size={15} /> : <Play size={15} />}
              {data.enabled ? '暂停巡检' : '恢复巡检'}
            </button>
            {data.enabled && (
              <button
                className="ops-button ops-primary"
                disabled={command.isPending || !data.worker_ready}
                onClick={() => command.mutate({ kind: 'scan' })}
              >
                <Radar size={16} />
                立即巡检
              </button>
            )}
          </div>
        )}
      </header>
      <ErrorNotice error={report.error} retry={() => void report.refetch()} />
      {data && !report.error && (
        <section className="steward-overview" aria-label="巡检状态">
          <div className="steward-times">
            <span className={'desk-label' + (data.enabled && data.worker_ready && !data.error ? ' on' : '')}>
              {!data.enabled
                ? '已暂停'
                : !data.worker_ready
                  ? '加工服务离线'
                  : data.error
                    ? '巡检异常'
                    : data.scanning
                      ? '正在巡检'
                      : '自动巡检已开启'}
            </span>
            {data.last_scan_at ? (
              <span>上次巡检 {scanTime.format(new Date(data.last_scan_at))}</span>
            ) : (
              <span>尚未完成首次巡检</span>
            )}
            {data.enabled && data.worker_ready && data.next_scan_at && (
              <span>下次计划 {scanTime.format(new Date(data.next_scan_at))}</span>
            )}
          </div>
          <Totals counts={data.counts} />
          {!data.enabled && <p>仅暂停工作区巡检。已启动的任务和自动化规则照常运行。</p>}
          {data.error && (
            <p role="alert" className="ops-error">
              {data.error}
            </p>
          )}
        </section>
      )}
      <Feedback command={command} />
      <section className="steward-list" aria-label="巡检记录">
        <div ref={list} className="desk-row">
          <h2>巡检记录</h2>
          <select
            aria-label="筛选巡检状态"
            value={status}
            onChange={(event) => {
              setOffset(0);
              setStatus(event.target.value);
            }}
          >
            <option value="">全部状态</option>
            {Object.entries(labels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
        {report.isPending && <Busy label="正在读取巡检记录" />}
        {data && !report.error && (
          <>
            {!data.items.length && (
              <Empty
                title={
                  offset
                    ? '本页已无记录'
                    : status
                      ? '暂无「' + labels[status as keyof typeof labels] + '」记录'
                      : '暂无巡检记录'
                }
              >
                {!status && !offset && '工作区出现表格或流水线异常后，处理记录会显示在这里。'}
              </Empty>
            )}
            {data.items.map((item) => (
              <article className="steward-item" key={item.id}>
                <span
                  className="steward-icon"
                  aria-label={item.kind === 'quality' ? '表格质量' : '流水线'}
                  role="img"
                >
                  {item.kind === 'quality' ? <FileSpreadsheet size={17} /> : <Workflow size={17} />}
                </span>
                <div>
                  <div className="steward-subject">
                    <h3>{item.title}</h3>
                    <span className={'steward-state ' + item.status}>
                      {item.status === 'done' && item.evidence.repaired
                        ? item.kind === 'pipeline'
                          ? '已修复'
                          : '已复检'
                        : item.status === 'waiting' && item.evidence.replacement_id
                          ? '复检中'
                          : labels[item.status]}
                    </span>
                    <time dateTime={item.updated_at}>{formatDate(item.updated_at)}</time>
                  </div>
                  <p>{item.summary}</p>
                  {item.status === 'decision' && <Decisions command={command} item={item} enabled={data.enabled} />}
                  <div className="steward-links">
                    {item.asset_id && (
                      <Link href={dashboardLink({ workspace: workspace.id, view: 'assets', asset: item.asset_id })}>
                        {item.asset_name && item.title !== item.asset_name ? item.asset_name : '查看原文件'}
                      </Link>
                    )}
                    {item.evidence.replacement_id && (
                      <Link
                        href={dashboardLink({
                          workspace: workspace.id,
                          view: 'assets',
                          asset: item.evidence.replacement_id,
                        })}
                      >
                        查看修正版
                      </Link>
                    )}
                    {item.evidence.output_asset_id && (
                      <Link
                        href={dashboardLink({
                          workspace: workspace.id,
                          view: 'assets',
                          asset: item.evidence.output_asset_id,
                        })}
                      >
                        查看去重副本
                      </Link>
                    )}
                    {item.run_id && (
                      <Link href={dashboardLink({ workspace: workspace.id, view: 'workflows', run: item.run_id })}>
                        流水线详情
                      </Link>
                    )}
                    {item.task_id && (
                      <Link href={dashboardLink({ workspace: workspace.id, view: 'factory', task: item.task_id })}>
                        查看委托
                      </Link>
                    )}
                    {item.client_id && canOpenView(workspace, 'messages') && (
                      <Link
                        href={dashboardLink({ workspace: workspace.id, view: 'messages', client: item.client_id })}
                      >
                        协作消息
                      </Link>
                    )}
                  </div>
                  {!!item.events.length && (
                    <details>
                      <summary>
                        <History size={14} />
                        处理记录 <ChevronRight size={14} />
                      </summary>
                      <ol>
                        {item.events.map((event, index) => (
                          <li key={index}>
                            <time dateTime={event.created_at}>{scanTime.format(new Date(event.created_at))}</time>
                            <span>{event.summary}</span>
                          </li>
                        ))}
                      </ol>
                    </details>
                  )}
                </div>
              </article>
            ))}
            <Pager
              size={20}
              offset={offset}
              next={data.next_offset}
              setOffset={(value) => {
                setOffset(value);
                list.current?.scrollIntoView();
              }}
            />
          </>
        )}
      </section>
    </div>
  );
}

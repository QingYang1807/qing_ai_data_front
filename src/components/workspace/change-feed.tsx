'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, Download, Pause, Play } from 'lucide-react';
import { api, apiRoot, post } from './api';

const operations = { INSERT: '新增', UPDATE: '更新', DELETE: '删除', SNAPSHOT: '初始行' };
type Row = Record<string, unknown> | null;
type Change = { id: string; op: keyof typeof operations; at: string; before: Row; after: Row };
type Setup = { sql?: string; table?: string; mode?: string; enabled?: boolean; offset?: number };
type Feed = { events: Change[]; cursor: string };
const format = (value: unknown) => (value === undefined ? '—' : JSON.stringify(value));
const describe = (value: Row, prior: Row) =>
  value
    ? Object.keys(value)
        .filter((key) => !prior || format(value[key]) !== format(prior[key]))
        .map((key) => key + ' = ' + format(value[key]))
        .join(' · ') || '字段未变化'
    : '—';

export default function ChangeFeed({
  path,
  fields,
  admin,
  platform,
}: {
  path: string;
  fields: string[];
  admin: boolean;
  platform: boolean;
}) {
  const [expanded, expand] = useState(false);
  const [running, run] = useState(false);
  const cursor = useRef('0');
  const [position, seek] = useState('0');
  const [events, show] = useState<Change[]>([]);
  const [filter, select] = useState('');
  const [metric, measure] = useState('');
  const [status, report] = useState('');
  const [secret, reveal] = useState('');
  const [busy, wait] = useState(false);
  const setup = useQuery({
    queryKey: [path, 'setup'],
    enabled: admin && !platform && expanded,
    queryFn: () => api<Setup>(path + '/setup'),
  });
  useEffect(() => {
    if (!running) return;
    let timer: number | undefined;
    let connection: EventSource;
    let failures = 0;
    function connect() {
      connection = new EventSource(apiRoot + path + '/stream?after=' + cursor.current);
      connection.addEventListener('ready', () => {
        failures = 0;
        report('正在监听');
      });
      connection.addEventListener('unavailable', (event) => {
        connection.close();
        report(JSON.parse((event as MessageEvent).data).message);
        run(false);
      });
      connection.onmessage = (event) => {
        failures = 0;
        const batch: Feed = JSON.parse(event.data);
        cursor.current = batch.cursor;
        seek(batch.cursor);
        show((previous) => [...batch.events.reverse(), ...previous].slice(0, 200));
        report('正在监听');
      };
      connection.onerror = () => {
        connection.close();
        if (++failures >= 4) {
          report('连接中断，请检查登录状态和权限后继续监听。');
          run(false);
          return;
        }
        report('正在从游标续读');
        timer = window.setTimeout(connect, 1800);
      };
    }
    connect();
    return () => {
      connection.close();
      window.clearTimeout(timer);
    };
  }, [running, path]);
  const rows = events.filter((row) => !filter || row.op === filter);
  const numeric = fields.filter((name) =>
    events.some((row) => [row.before, row.after].some((obj) => typeof obj?.[name] === 'number')),
  );
  const changes = rows.map((row) => Number(row.after?.[metric] ?? 0) - Number(row.before?.[metric] ?? 0));
  async function key(enabled: boolean) {
    if (!window.confirm(enabled ? '生成新密钥会立即停用旧密钥，继续吗？' : '撤销后外部投递将停止，继续吗？')) return;
    wait(true);
    try {
      const result = await api<{ key: string }>(path + '/key?enabled=' + enabled, post());
      reveal(result.key);
      await setup.refetch();
    } catch (e) {
      report(e instanceof Error ? e.message : '操作失败');
    } finally {
      wait(false);
    }
  }
  function download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(rows, null, 2)], { type: 'application/json' }));
    link.download = 'cdc-' + cursor.current + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return (
    <section className="lv-box lv-cdc">
      <div className="lv-row">
        <div>
          <h3>逐条 CDC</h3>
          <p>
            {platform
              ? '从启用时开始记录，保留每次已提交的行变更。'
              : '查看源端记录的行变更。' + (admin ? '首次使用请先配置采集方式。' : '由管理员配置采集方式。')}
          </p>
        </div>
        <button
          aria-expanded={expanded}
          onClick={() => {
            expand(!expanded);
            run(false);
            reveal('');
            report('');
          }}
        >
          <Activity size={15} />
          {expanded ? '收起变更流' : '查看变更流'}
        </button>
      </div>
      {expanded && (
        <>
          {setup.error && <p role="alert">{setup.error.message}</p>}
          {setup.data?.sql && (
            <details>
              <summary>配置源端触发器</summary>
              <p>
                仅适用于基表。请 DBA 评估写入开销，在源库执行一次并授予当前账号对 {setup.data.table} 的 SELECT
                权限。移除连接不会删除源端对象。
              </p>
              <pre>{setup.data.sql}</pre>
              <button onClick={() => navigator.clipboard.writeText(setup.data?.sql ?? '')}>复制 SQL</button>
            </details>
          )}
          {setup.data?.mode === 'delivery' && (
            <details>
              <summary>外部 CDC 投递 · {setup.data.enabled ? '已启用' : '尚未启用'}</summary>
              <p>
                由源端连接器按提交顺序投递。使用独立密钥，每批 1–100 条，最多 1 MB。操作码 c、u、d、r
                分别表示新增、更新、删除、初始行。更新需包含前后值。批次从 {setup.data.offset} 继续。
              </p>
              <pre>
                {[
                  'POST ' + window.location.origin + apiRoot + path + '/ingest',
                  'Origin: ' + window.location.origin,
                  'X-DataOps-Request: 1',
                  'X-DataOps-Delivery: <投递密钥>',
                  'Content-Type: application/json',
                  '',
                  JSON.stringify(
                    {
                      offset: setup.data.offset,
                      events: [{ op: 'c', ts_ms: setup.dataUpdatedAt, before: null, after: { [fields[0]]: '示例值' } }],
                    },
                    null,
                    2,
                  ),
                ].join('\n')}
              </pre>
              <div className="lv-actions">
                <button disabled={busy} onClick={() => key(true)}>
                  {setup.data.enabled ? '轮换密钥' : '生成投递密钥'}
                </button>
                {setup.data.enabled && (
                  <button disabled={busy} onClick={() => key(false)}>
                    撤销密钥
                  </button>
                )}
              </div>
              {secret && (
                <label>
                  仅显示一次，请立即安全保存
                  <input readOnly value={secret} onFocus={(e) => e.target.select()} />
                </label>
              )}
            </details>
          )}
          {!running && (
            <label className="lv-cursor">
              从游标之后续读
              <input
                inputMode="numeric"
                value={position}
                onChange={(e) => {
                  const value = e.target.value;
                  if (!/^\d{0,19}$/.test(value) || BigInt(value) > BigInt('9223372036854775807')) return;
                  seek(value);
                  cursor.current = value || '0';
                  show([]);
                  measure('');
                  report('已调整起点');
                }}
              />
            </label>
          )}
          <div className="lv-actions">
            <button
              className="lv-primary"
              onClick={() => {
                run(!running);
                report(running ? '已暂停' : '正在连接');
              }}
            >
              {running ? <Pause size={15} /> : <Play size={15} />}
              {running ? '暂停监听' : events.length ? '继续监听' : '开始监听'}
            </button>
            <select aria-label="变更类型" value={filter} onChange={(e) => select(e.target.value)}>
              <option value="">全部变更</option>
              {Object.entries(operations).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            {numeric.length > 0 && (
              <select aria-label="净变化指标" value={metric} onChange={(e) => measure(e.target.value)}>
                <option value="">分析数值变化</option>
                {numeric.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            )}
            <button disabled={!rows.length} onClick={download}>
              <Download size={15} />
              导出 JSON
            </button>
          </div>
          <div className="lv-badges" role="status">
            {status} · 游标 {position || 0} · 最近 {events.length} 条
            {Object.entries(operations).map(([k, v]) => (
              <b key={k}>
                {v} {events.filter((e) => e.op === k).length}
              </b>
            ))}
            {metric && (
              <b>
                {metric} 净变化{' '}
                {changes.every(Number.isFinite)
                  ? changes.reduce((a, b) => a + b, 0).toLocaleString('zh-CN', { maximumFractionDigits: 6 })
                  : '含非数值'}
              </b>
            )}
          </div>
          {rows.length > 0 ? (
            <div className="lv-table">
              <table>
                <thead>
                  <tr>
                    <th>时间 / 游标</th>
                    <th>操作</th>
                    <th>变更前</th>
                    <th>变更后</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        {new Date(row.at).toLocaleString('zh-CN')} · {row.id}
                      </td>
                      <td>{operations[row.op]}</td>
                      <td>
                        <span className="lv-when">变更前</span>
                        {describe(row.before, row.after)}
                      </td>
                      <td>
                        <span className="lv-when">变更后</span>
                        {describe(row.after, row.before)}
                        <details>
                          <summary>完整行</summary>
                          <pre>{JSON.stringify(row, null, 2)}</pre>
                        </details>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>暂无匹配的变更。监听后会自动续读，保留最近 200 条供分析和导出。</p>
          )}
        </>
      )}
    </section>
  );
}

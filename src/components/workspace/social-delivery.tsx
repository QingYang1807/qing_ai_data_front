import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, Folder, RefreshCw } from 'lucide-react';
import { api, apiRoot } from './api';
import { fields, submit, type Context, type Delivery, type Field } from './social-model';
import { Dialog } from './social-shared';

type Dataset = { name: string; version_id: string; rows: number; fields: Field[] };
type Preview = {
  preview_id: string;
  expires: string;
  count: number;
  fields: Field[];
  format: Delivery['format'];
  name: string;
  items: Record<string, string>[];
};
type Step = 'export' | 'dataset' | 'history';

function Grid({ items, columns }: { items: Record<string, string>[]; columns: Field[] }) {
  return (
    <div className="sm-grid">
      <table>
        <thead>
          <tr>
            {columns.map((k) => (
              <th key={k}>{fields[k]}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.slice(0, 8).map((row, i) => (
            <tr key={i}>
              {columns.map((k) => (
                <td key={k}>{row[k]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Receipt({ ctx, job, retry }: { ctx: Context; job: Delivery; retry?: () => void }) {
  const status = useQuery({
    queryKey: ['social-delivery', ctx.username, ctx.workspace, job.id],
    queryFn: ({ signal }) => api<Delivery>(ctx.base + '/deliveries/' + encodeURIComponent(job.id), { signal }),
    initialData: job,
    enabled: ctx.can('social.export.status') || job.format === 'dataset',
    refetchInterval: (q) => (['queued', 'running'].includes(q.state.data?.status ?? '') ? 1200 : false),
    retry: false,
  });
  const item = status.data,
    dataset = item.format === 'dataset',
    done = item.status === 'succeeded';
  const back = useQuery({
    queryKey: ['social-readback', ctx.username, ctx.workspace, item.name, item.version_id],
    queryFn: ({ signal }) =>
      api<Dataset & { items: Record<string, string>[] }>(ctx.base + '/datasets/' + encodeURIComponent(item.name), {
        signal,
      }),
    enabled: done && dataset && ctx.can('social.dataset.list'),
    retry: false,
  });
  const [error, setError] = useState('');
  async function download() {
    setError('');
    try {
      const response = await fetch(
        apiRoot + ctx.base + '/deliveries/' + encodeURIComponent(item.id) + '/download',
        { cache: 'no-store' },
      );
      if (!response.ok)
        throw new Error(
          (await response.json().catch(() => null))?.message || '文件不可用，可能已过期或权限已变化。',
        );
      const blob = await response.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = (item.name || '社媒检索').replace(/[\\/]/g, '-') + '.' + item.format;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <section className="sm-receipt">
      <strong>
        {item.name || item.format.toUpperCase()} · {item.count} 条
      </strong>
      <span role="status">
        {{ queued: '排队中', running: '正在生成', succeeded: '已完成', failed: '失败' }[item.status]} {item.error}
      </span>
      {item.status === 'failed' &&
        (retry ? (
          <button type="button" data-qy-action="S-export.progress" onClick={retry}>
            修改并重试
          </button>
        ) : (
          <small>请重新选择结果和交付字段，再次预览后提交。</small>
        ))}
      {!!item.expires && !dataset && <small>到期时间 {new Date(item.expires).toLocaleString('zh-CN')}</small>}
      {done && !dataset && ctx.can('social.export') && ctx.can('social.export.download') && (
        <button className="sm-primary" type="button" data-qy-action="S-export.download" onClick={download}>
          <Download size={17} />
          下载 {item.format.toUpperCase()}
        </button>
      )}
      {done && dataset && back.data && (
        <>
          <small>
            已回读 {back.data.rows} 条，当前版本 {back.data.version_id}
            {item.version_id !== back.data.version_id && '（版本已更新）'}
          </small>
          <Grid items={back.data.items} columns={item.fields} />
        </>
      )}
      <small>追踪号 {item.trace_id ?? item.id}</small>
      {(error || status.error || back.error) && (
        <p role="alert">{error || status.error?.message || back.error?.message}</p>
      )}
    </section>
  );
}

export function DeliveryDialog({
  ctx,
  ids,
  start,
  close,
}: {
  ctx: Context;
  ids: string[];
  start: Step;
  close: () => void;
}) {
  const { can, base } = ctx;
  const [step, setStep] = useState(start),
    [format, setFormat] = useState<'csv' | 'xlsx' | 'jsonl'>('csv');
  const [name, setName] = useState(''),
    [version, setVersion] = useState('');
  const [selected, setSelected] = useState(
    ctx.catalog.fields.filter((k) => Object.prototype.hasOwnProperty.call(fields, k)),
  );
  const [preview, setPreview] = useState<Preview>(),
    [job, setJob] = useState<Delivery>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const idempotency = useRef('');
  const datasets = useQuery({
    queryKey: ['social-datasets', ctx.username, ctx.workspace],
    queryFn: ({ signal }) => api<{ items: Dataset[] }>(base + '/datasets', { signal }),
    enabled: step === 'dataset' && can('social.dataset.list'),
    retry: false,
  });
  const history = useQuery({
    queryKey: ['social-deliveries', ctx.username, ctx.workspace],
    queryFn: ({ signal }) => api<{ items: Delivery[] }>(base + '/deliveries', { signal }),
    enabled: step === 'history' && can('social.export.status'),
    retry: false,
  });
  const active = datasets.data?.items.find((d) => d.version_id === version);
  const dataset = step === 'dataset';
  const valid =
    ids.length > 0 &&
    selected.length > 0 &&
    (dataset
      ? can('social.dataset.write') && (!!active || (can('social.dataset.create') && !!name.trim() && !version))
      : can('social.export'));
  async function prepare() {
    setBusy(true);
    setError('');
    try {
      const result = await submit<Preview>(base + '/deliveries/preview', {
        ids,
        fields: active?.fields ?? selected,
        format: dataset ? 'dataset' : format,
        ...(dataset ? { name: active?.name || name.trim(), version_id: active?.version_id } : {}),
      });
      idempotency.current = crypto.randomUUID();
      setPreview(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    if (!preview || !valid || busy) return;
    setBusy(true);
    setError('');
    try {
      setJob(
        await submit<Delivery>(
          base + '/deliveries',
          { preview_id: preview.preview_id },
          undefined,
          idempotency.current,
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function leavePreview(exit: boolean) {
    if (busy) return;
    if (job || !preview) {
      if (exit) close();
      return;
    }
    setBusy(true);
    try {
      await api(base + '/deliveries/preview/' + encodeURIComponent(preview.preview_id), { method: 'DELETE' });
      setPreview(undefined);
      setError('');
      if (exit) close();
    } catch (e) {
      setPreview(undefined);
      setError('无法确认预览已撤销。未提交的预览将在 5 分钟内过期。' + (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const action = dataset ? 'S-dataset.append' : 'S-export.' + format;
  return (
    <Dialog
      title={step === 'history' ? '交付记录' : dataset ? '保存到数据集' : '导出检索结果'}
      action={action}
      close={() => void leavePreview(true)}
      wide
    >
      {job ? (
        <Receipt
          ctx={ctx}
          job={job}
          retry={
            step === 'history'
              ? undefined
              : () => {
                  setJob(undefined);
                  setPreview(undefined);
                  setError('');
                  if (dataset) void datasets.refetch();
                }
          }
        />
      ) : step === 'history' ? (
        <>
          <button type="button" data-qy-action="S-export.progress" onClick={() => void history.refetch()}>
            <RefreshCw size={16} />
            刷新交付记录
          </button>
          {history.data?.items.map((item) => (
            <button
              type="button"
              data-qy-action="S-export.progress"
              className="sm-row"
              key={item.id}
              onClick={() => setJob(item)}
            >
              {item.name || item.format.toUpperCase()} · {item.count} 条 ·{' '}
              {new Date(item.created).toLocaleString('zh-CN')}
            </button>
          ))}
          {!history.data?.items.length && (
            <p>{history.isPending ? '加载中…' : history.error?.message || '暂无交付记录'}</p>
          )}
        </>
      ) : preview ? (
        <>
          <p>
            已获准交付 {preview.count} 条，{preview.fields.length} 个字段。
            {dataset ? '写入 ' + preview.name + ' 的新版本。' : '生成 ' + format.toUpperCase() + ' 文件。'}
          </p>
          <Grid items={preview.items} columns={preview.fields} />
          <small>
            提交时将重新检查所选内容和字段权限。预览于 {new Date(preview.expires).toLocaleTimeString('zh-CN')}{' '}
            失效。
          </small>
          <footer>
            <button
              type="button"
              disabled={busy}
              data-qy-action={action}
              onClick={() => void leavePreview(false)}
            >
              返回修改
            </button>
            <button
              type="button"
              data-qy-action={action}
              className="sm-primary"
              onClick={confirm}
              disabled={busy || !valid || preview.count < 1}
            >
              {busy ? '正在提交…' : dataset ? '确认保存' : '确认导出'}
            </button>
          </footer>
        </>
      ) : (
        <>
          <p>已选 {ids.length} 条，交付前将预览本次可用的字段和记录。</p>
          {dataset ? (
            <>
              <label>
                目标数据集
                <select
                  data-qy-action="S-dataset.target"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                >
                  <option value="">{can('social.dataset.create') ? '新建数据集' : '选择可写数据集'}</option>
                  {datasets.data?.items.map((d) => (
                    <option key={d.version_id} value={d.version_id}>
                      {d.name} · {d.rows} 条
                    </option>
                  ))}
                </select>
              </label>
              {active ? (
                <p>将基于版本 {active.version_id} 追加记录。</p>
              ) : can('social.dataset.create') ? (
                <label>
                  名称
                  <input
                    data-qy-action="S-dataset.create"
                    value={name}
                    maxLength={80}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="输入新数据集名称"
                  />
                </label>
              ) : null}
              {!active && !datasets.isFetching && !datasets.error && !datasets.data?.items.length && (
                <details>
                  <summary data-qy-action="S-dataset.target">申请数据集写入权限</summary>
                  <label>
                    请复制申请内容，填写目标数据集名称后发给工作区管理员。
                    <textarea
                      rows={3}
                      aria-label="权限申请内容"
                      data-qy-action="S-dataset.target"
                      defaultValue={`请为账号 ${ctx.username} 在工作区 ${ctx.workspace} 开通社媒检索结果写入权限。目标数据集为____。`}
                      onFocus={(event) => event.target.select()}
                    />
                  </label>
                </details>
              )}
              {datasets.error && <p role="alert">{datasets.error.message}</p>}
            </>
          ) : (
            <div className="sm-options">
              {(['csv', 'xlsx', 'jsonl'] as const).map((f) => (
                <button
                  key={f}
                  data-qy-action={'S-export.' + f}
                  aria-pressed={f === format}
                  type="button"
                  onClick={() => setFormat(f)}
                >
                  {f.toUpperCase()}
                </button>
              ))}
            </div>
          )}
          <fieldset className="sm-options">
            <legend>交付字段</legend>
            {ctx.catalog.fields
              .filter((k) => Object.prototype.hasOwnProperty.call(fields, k))
              .map((k) => (
                <label key={k}>
                  <input
                    type="checkbox"
                    data-qy-action={action}
                    disabled={!!active}
                    checked={(active?.fields ?? selected).includes(k)}
                    onChange={(e) =>
                      setSelected(e.target.checked ? [...selected, k] : selected.filter((f) => f !== k))
                    }
                  />
                  {fields[k]}
                </label>
              ))}
            {!ctx.catalog.fields.length && <p>当前没有可交付字段。</p>}
          </fieldset>
          <footer>
            {can('social.export.status') && (
              <button type="button" data-qy-action="S-export.progress" onClick={() => setStep('history')}>
                交付记录
              </button>
            )}
            <button
              type="button"
              data-qy-action={action}
              disabled={!valid || busy}
              className="sm-primary"
              onClick={prepare}
            >
              {dataset ? <Folder size={17} /> : <Download size={17} />}
              {busy ? '正在核验…' : '预览交付'}
            </button>
          </footer>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </Dialog>
  );
}

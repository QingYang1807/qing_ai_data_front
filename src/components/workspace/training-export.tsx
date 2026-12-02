'use client';

import Link from 'next/link';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { api, apiRoot, type Job, submitJob, type Workspace } from './api';
import { useAssetChoices } from './asset-choices';
import { dashboardLink } from './navigation';
import { FieldSelect } from './select';
import { Badge, Busy, ErrorNotice, Panel } from './shared';

export function TrainingExport({ workspace }: { workspace: Workspace }) {
  const base = '/workspaces/' + workspace.id;
  const [asset, setAsset] = useState('');
  const [prompt, setPrompt] = useState('');
  const [answer, setAnswer] = useState('');
  const [jobId, setJobId] = useState('');
  const choices = useAssetChoices(workspace.id);
  const pending = useRef<{ signature: string; key: string } | null>(null);
  const columns = useQuery({
    queryKey: [workspace.id, 'training-columns', asset],
    queryFn: () => api<{ columns: string[] }>(base + '/assets/' + asset + '/columns'),
    enabled: !!asset,
  });
  const run = useMutation({
    mutationFn: (seed: number) => {
      const body = { capability: 'table.training_export', asset_id: asset, params: { prompt_column: prompt, answer_column: answer, seed } };
      const signature = JSON.stringify(body);
      if (signature !== pending.current?.signature) pending.current = { signature, key: crypto.randomUUID() };
      return submitJob(base + '/jobs', body, pending.current.key);
    },
    onMutate: () => setJobId(''),
    onSuccess: job => { pending.current = null; setJobId(job.id); },
  });
  const job = useQuery({
    queryKey: [workspace.id, 'training-job', jobId],
    queryFn: () => api<Job>(base + '/jobs/' + jobId),
    enabled: !!jobId,
    refetchInterval: query => ['queued', 'running'].includes(query.state.data?.status ?? '') ? 1000 : false,
  });
  const labels: Record<string, string> = { train: '训练 JSONL', validation: '验证 JSONL', test: '测试 JSONL', summary: '切分报告' };
  const fields = (columns.data?.columns ?? []).map(name => ({ id: name, label: name }));
  return <Panel title="导出聊天训练数据">
    <form className="ops-form" onSubmit={event => {
      event.preventDefault();
      if (asset && prompt && answer && prompt !== answer) run.mutate(Number(new FormData(event.currentTarget).get('seed')));
    }}>
      <FieldSelect label="训练源表" options={(choices.items ?? []).filter(item => item.kind === 'table').map(item => ({ id: item.id, label: item.name }))}
        value={asset || null} onChange={id => { setAsset(id); setPrompt(''); setAnswer(''); }} required searchable onOpenChange={choices.setOpen} />
      <FieldSelect label="提示字段" options={fields.filter(item => item.id !== answer)} value={prompt || null} onChange={setPrompt} required disabled={!fields.length} />
      <FieldSelect label="答案字段" options={fields.filter(item => item.id !== prompt)} value={answer || null} onChange={setAnswer} required disabled={!fields.length} />
      <label>切分种子<input name="seed" defaultValue="42" min={0} max={2147483647} type="number" required /></label>
      <p className="ops-muted">相同提示固定进入同一分组。提示或答案为空的行会记录在报告中，答案冲突需先复核。</p>
      <ErrorNotice error={choices.error ?? columns.error ?? run.error} />
      <button className="ops-button ops-primary" type="submit" disabled={!asset || !prompt || !answer || run.isPending}>生成训练文件</button>
    </form>
    {jobId && job.isPending && <Busy />}
    {job.data && <div className="ops-stack">
      <div className="ops-actions">
        <Badge status={job.data.status} />
        <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'jobs', job: jobId })}>查看导出任务</Link>
      </div>
      {job.data.error && <p role="alert">{job.data.error.message}</p>}
      <div className="ops-actions">{Object.entries(job.data.outputs).map(([type, id]) =>
        <a key={type} className="ops-button" href={apiRoot + base + '/assets/' + id + '/content'} download>{labels[type] ?? type}</a>)}</div>
    </div>}
    <ErrorNotice error={job.error} />
  </Panel>;
}

'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, CopyPlus, EyeOff, Plus, RotateCcw, Sparkles, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, type Page, post, type Workspace } from './api';
import { trainingPath, type TrainingProject } from './production-api';
import { FieldSelect } from './select';
import { Busy, Empty, ErrorNotice } from './shared';
import './sample-review.css';

const statuses = { open: '待标注', pending: '待复核', approved: '已通过', excluded: '已排除' };
const issues: Record<string, string> = {
  blank_prompt: '缺少问题', blank_answer: '缺少答案', duplicate: '问答重复', conflict: '同问异答',
  phone: '手机号', email: '电子邮箱', id_card: '身份证号',
};
const outcomes = {
  create: '已保存，待标注', submit: '已提交复核', approve: '已通过复核', reject: '已退回修改',
  exclude: '已排除，可在「已排除」中恢复', restore: '已恢复，待标注', redact: '已保存脱敏结果，请检查后再提交',
};
const pageSize = 20;
type Sample = {
  id: string; offset: number; revision: number; status: keyof typeof statuses;
  prompt: string; answer: string; issues: string[]; note: string;
  annotator: string | null; reviewer: string | null;
  origin: 'source' | 'manual' | 'augmented'; parent_id: string | null;
};
type Draft = {
  creating: boolean; sample?: Sample; prompt: string; answer: string; note: string;
};

export function SampleReview({ workspace, project, username, initialFilter, onChange }: {
  workspace: Workspace; project: TrainingProject; username: string; initialFilter: string; onChange: () => void;
}) {
  const client = useQueryClient();
  const writable = workspace.role !== 'viewer';
  const counts = project.counts;
  const filters = [
    { id: 'all', label: '全部样本', count: counts.total },
    { id: 'open', label: statuses.open, count: counts.open },
    { id: 'blocked', label: '质检异常', count: counts.blocked },
    ...(writable ? [{ id: 'mine', label: '待我复核', count: counts.reviewable }] : []),
    ...(['pending', 'approved', 'excluded'] as const).map(id => ({ id, label: statuses[id], count: counts[id] })),
  ];
  const [filter, setFilter] = useState(filters.find(item => item.id === initialFilter)?.id ?? 'all');
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string>();
  const [draft, setDraft] = useState<Draft>();
  const [excluding, setExcluding] = useState(false);
  const [feedback, setFeedback] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const path = trainingPath(workspace) + '/' + project.id + '/samples';
  const key = [workspace.id, 'training-samples', project.id];
  const queue = useQuery({
    queryKey: [...key, filter, offset],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams({ offset: String(offset), limit: String(pageSize) });
      if (filter !== 'all') params.set('status', filter);
      return api<Page<Sample>>(path + '?' + params, { signal });
    },
  });
  const items = queue.data?.items ?? [];
  const current = items.find(item => item.id === selected) ?? items[0];
  const form = draft ?? {
    creating: false, sample: current, prompt: current?.prompt ?? '', answer: current?.answer ?? '', note: '',
  };
  const sample = form.creating ? undefined : form.sample;
  const editable = writable && (form.creating || sample?.status === 'open');
  const canReview = writable && sample?.status === 'pending' && (project.mode === 'personal' || sample.annotator !== username);
  const changed = form.prompt !== (form.sample?.prompt ?? '') || form.answer !== (form.sample?.answer ?? '');
  const dirty = changed || !!form.note;
  const sensitive = form.sample?.issues.some(code => ['phone', 'email', 'id_card'].includes(code));
  const source = editable && workspace.menus.includes('agent') && !sensitive && form.sample?.answer &&
    (form.creating || !form.sample.prompt) ? form.sample : undefined;
  const primary = form.creating ? 'create' : editable ? 'submit' : canReview ? 'approve' : null;
  const incomplete = editable && (!form.prompt.trim() || !form.answer.trim() ||
    (form.creating && form.prompt.trim() === form.sample?.prompt) || (!!sample?.issues.length && !changed));
  const suggestion = useMutation({
    mutationFn: (item: Sample) => api<{ prompt: string; answer: string; model: string }>(path + '/' + item.id + '/suggest',
      post({ revision: item.revision, intent: form.creating ? 'variant' : 'question' })),
    onMutate: () => {
      setFeedback('');
      setDraft(form);
    },
    onSuccess: result => setDraft({ ...form, prompt: result.prompt }),
  });
  const update = useMutation({
    mutationFn: (action: keyof typeof outcomes) => {
      const content = { prompt: form.prompt, answer: form.answer };
      if (action === 'create') return api<Sample>(path, post({ ...content, parent_id: form.sample?.id, note: form.note }));
      if (!sample) throw new Error('请先选择样本。');
      return api<Sample>(path + '/' + sample.id, post({
        revision: sample.revision, action, note: form.note,
        ...(action === 'submit' || action === 'redact' ? content : {}),
      }));
    },
    onSuccess: async (saved, action) => {
      suggestion.reset();
      onChange();
      await client.invalidateQueries({ queryKey: key });
      setDraft(undefined);
      setExcluding(false);
      setFeedback('样本 #' + (saved.offset + 1) + ' ' + outcomes[action]);
      if (action === 'create' || action === 'restore' || (action === 'redact' && filter === 'blocked')) {
        setFilter('all');
        setOffset(Math.floor(saved.offset / pageSize) * pageSize);
        setSelected(saved.id);
        return;
      }
      if (action === 'redact') {
        setSelected(saved.id);
        return;
      }
      const page = client.getQueryData<Page<Sample>>([...key, filter, offset]);
      const rows = page?.items ?? [];
      const eligible = rows.filter(row => row.status === sample?.status &&
        (row.status !== 'pending' || project.mode === 'personal' || row.annotator !== username));
      const next = eligible.find(row => row.offset > saved.offset);
      if (!next && page?.next_offset != null) {
        setOffset(page.next_offset);
        setSelected(undefined);
        return;
      }
      if (!rows.length && offset) setOffset(offset - pageSize);
      setSelected(next?.id ?? eligible[0]?.id ?? saved.id);
    },
  });
  const busy = update.isPending || suggestion.isPending;

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [sample?.id]);

  function switchTo(status: string, start = 0, id?: string, next?: Draft) {
    if (busy || (dirty && !window.confirm('当前修改尚未保存。放弃修改并切换？'))) return;
    setFilter(status);
    setOffset(start);
    setSelected(id);
    setDraft(next);
    setFeedback('');
    setExcluding(false);
    suggestion.reset();
    update.reset();
  }

  function create(parent?: Sample) {
    switchTo(filter, offset, sample?.id, {
      creating: true, sample: parent, prompt: parent?.prompt ?? '', answer: parent?.answer ?? '', note: '',
    });
  }

  function edit(field: 'prompt' | 'answer' | 'note', value: string) {
    update.reset();
    suggestion.reset();
    setFeedback('');
    setExcluding(false);
    setDraft({ ...form, [field]: value });
  }

  return <section className="sample-review" aria-label="标注与复核">
    <div className="sample-layout">
      <aside className="sample-queue">
        <div className="sample-tools">
          <FieldSelect hideLabel label="状态筛选" value={filter} disabled={busy}
            options={filters.map(item => ({ id: item.id, label: item.label + ' · ' + item.count.toLocaleString('zh-CN') }))}
            onChange={value => switchTo(value)} />
          {writable && <button type="button" className="ops-button" disabled={busy || form.creating}
            onClick={() => create()}><Plus size={15} aria-hidden="true" />新增样本</button>}
        </div>
        <div ref={list} className="sample-list" role="group" aria-label="样本队列"
          onKeyDown={event => {
            if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(event.key)) return;
            event.preventDefault();
            const row = event.target as HTMLButtonElement;
            const next = ['ArrowDown', 'ArrowRight'].includes(event.key) ? row.nextElementSibling : row.previousElementSibling;
            if (next instanceof HTMLButtonElement) { next.focus(); next.click(); }
          }}>
          {items.map(item => <button type="button" key={item.id} className="sample-row"
            aria-current={item.id === sample?.id ? 'true' : undefined} disabled={busy}
            onClick={() => { if (item.id !== sample?.id) switchTo(filter, offset, item.id); }}>
            <span className="sample-row-meta"><span>#{item.offset + 1}</span>
              {item.issues.length > 0 && <TriangleAlert size={14} aria-label="质检异常" />}
              <span className={'sample-status is-' + item.status}>{statuses[item.status]}</span>
            </span>
            <span className="sample-preview">{item.prompt || item.answer || '空白样本'}</span>
          </button>)}
        </div>
        {(offset > 0 || queue.data?.next_offset != null) && <div className="sample-pager">
          <button type="button" aria-label="上一页" className="ops-button ops-icon" disabled={!offset || busy}
            onClick={() => switchTo(filter, offset - pageSize)}><ChevronLeft size={16} /></button>
          <span>第 {offset / pageSize + 1} 页</span>
          <button type="button" aria-label="下一页" className="ops-button ops-icon"
            disabled={queue.data?.next_offset == null || busy}
            onClick={() => switchTo(filter, offset + pageSize)}><ChevronRight size={16} /></button>
        </div>}
      </aside>
      <div className="sample-pane">
        {feedback && <p role="status" className="sample-success"><Check size={16} aria-hidden="true" />{feedback}</p>}
        <ErrorNotice error={queue.error} retry={() => void queue.refetch()} />
        {queue.isPending && <Busy label="正在加载样本" />}
        {queue.data && !sample && !form.creating && <Empty title="当前队列已清空">
          {writable && counts.reviewable > 0 && filter !== 'mine' ?
            <button className="ops-button ops-primary" onClick={() => switchTo('mine')}>开始复核</button> :
            <button className="ops-button" onClick={() => switchTo('all')}>查看全部样本</button>}
        </Empty>}
        {(form.creating || sample) && <div className="ops-form sample-form" onKeyDown={event => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || !(event.ctrlKey || event.metaKey)) return;
          event.preventDefault();
          if (!event.repeat && primary && !incomplete && !busy && !excluding) update.mutate(primary);
        }}>
          {sample ? <header className="sample-head">
            <h3>样本 #{sample.offset + 1}</h3>
            <span className={'sample-status is-' + sample.status}>{statuses[sample.status]}</span>
            <span>{sample.origin === 'source' ? '原料第 ' + (sample.offset + 1) + ' 条' : sample.origin === 'manual' ? '手动录入' : '增强变体'}</span>
            {sample.annotator && <span>标注 {sample.annotator}</span>}
            {sample.reviewer && <span>复核 {sample.reviewer}</span>}
          </header> : <header className="sample-head">
            <h3>{form.sample ? '创建变体' : '新增样本'}</h3>
            {form.sample && <span>源自样本 #{form.sample.offset + 1} · 改写问题并核对答案</span>}
          </header>}
          {source && !excluding && <div className="sample-ai" role="status">
            <span>{suggestion.data ? '本机 ' + suggestion.data.model + ' 已起草问题，请核对后' + (form.creating ? '保存。' : '提交复核。') :
              dirty ? '有未保存的修改，AI 不会覆盖当前内容。' :
              form.creating ? '用本机模型改写原题，保留参考答案。' : '为这段原文补写问题，或让本机模型起草。'}</span>
            {!suggestion.data && <button type="button" className="ops-button" disabled={busy || dirty}
              onClick={() => { update.reset(); suggestion.mutate(source); }}>
              <Sparkles size={15} aria-hidden="true" />{suggestion.isPending ? '正在起草…' : form.creating ? 'AI 改写' : 'AI 拟题'}
            </button>}
          </div>}
          <ErrorNotice error={suggestion.error} />
          {!!sample?.issues.length && !source && <div className="sample-warning">
            <span><TriangleAlert size={16} aria-hidden="true" />{sample.issues.map(code => issues[code] ?? code).join(' · ')}</span>
            {sensitive && editable && <button type="button" className="ops-button" disabled={busy} title="替换手机号、邮箱和身份证号，保存当前问答"
              onClick={() => update.mutate('redact')}><EyeOff size={15} aria-hidden="true" />一键脱敏</button>}
            {editable && <p>{changed ? '提交时重新检查修改后的内容。' :
              sample.issues.some(code => code === 'duplicate' || code === 'conflict') ? '请改写问题、核对答案，或排除重复记录。' : '请修正后提交复核。'}</p>}
          </div>}
          {sample?.note && <p className="sample-comment">{sample.status === 'open' && sample.reviewer ? '退回意见' : '已有备注'} · {sample.note}</p>}
          {(['prompt', 'answer'] as const).map(field => {
            const title = field === 'prompt' ? '问题' : '参考答案';
            return editable ? <label key={field}>{title}
              <textarea aria-label={title} rows={field === 'prompt' ? 2 : 5} readOnly={busy} value={form[field]}
                onChange={event => edit(field, event.target.value)} maxLength={16384}
                placeholder={field === 'prompt' ? '输入模型需要回答的问题' : '写下准确、完整的参考答案'} />
            </label> : <div className="sample-read" key={field}><strong>{title}</strong><p>{form[field] || '空'}</p></div>;
          })}
          {(editable || canReview) && <label>备注
            <input placeholder={canReview ? '填写复核意见或退回原因（选填）' : '补充依据或说明（选填）'} value={form.note}
              onChange={event => edit('note', event.target.value)} readOnly={busy} maxLength={1000} />
          </label>}
          {!writable && <p className="ops-muted">当前账号只有查看权限。</p>}
          {writable && sample?.status === 'pending' && !canReview && <p className="ops-muted">等待另一位成员复核你提交的样本。</p>}
          <ErrorNotice error={update.error} />
          {writable && <footer className="sample-actions">
            {excluding ? <>
              <span>排除后不会进入交付集{changed && '，未提交的修改将丢弃'}。</span>
              <button type="button" className="ops-button" disabled={busy} onClick={() => setExcluding(false)}>取消</button>
              <button type="button" className="ops-button ops-danger" disabled={busy}
                onClick={() => update.mutate('exclude')}>确认排除</button>
            </> : <>
              {sample?.status === 'open' && <button type="button" className="ops-link sample-exclude"
                disabled={busy} onClick={() => setExcluding(true)}>排除样本</button>}
              {sample && editable && !sensitive && changed && <button type="button" className="ops-link" disabled={busy}
                title="替换手机号、邮箱和身份证号，保存当前问答" onClick={() => update.mutate('redact')}>一键脱敏</button>}
              {sample?.status === 'excluded' && <button type="button" className="ops-button" disabled={busy}
                onClick={() => update.mutate('restore')}><RotateCcw size={15} aria-hidden="true" />恢复样本</button>}
              {sample?.status === 'approved' && !sample.parent_id && <button type="button" className="ops-button"
                disabled={busy} onClick={() => create(sample)}><CopyPlus size={15} aria-hidden="true" />创建变体</button>}
              {form.creating && <button type="button" className="ops-button" disabled={busy}
                onClick={() => switchTo(filter, offset, current?.id)}>取消</button>}
              {!form.creating && dirty && <button type="button" className="ops-link" disabled={busy}
                onClick={() => switchTo(filter, offset, sample?.id)}>还原修改</button>}
              {canReview && <button type="button" className="ops-button" disabled={busy}
                onClick={() => update.mutate('reject')}>退回修改</button>}
              {primary && <button type="button" className="ops-button ops-primary" disabled={incomplete || busy}
                aria-keyshortcuts="Control+Enter Meta+Enter" title="Ctrl / ⌘ + Enter" onClick={() => update.mutate(primary)}>
                {primary === 'create' ? '保存样本' : primary === 'submit' ? '提交复核' : '通过复核'}
                <kbd aria-hidden="true">⌘ ↵</kbd>
              </button>}
            </>}
          </footer>}
        </div>}
      </div>
    </div>
  </section>;
}

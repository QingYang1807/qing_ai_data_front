'use client';

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useRef, useState } from 'react';
import { api, type Page, post, type Workspace } from './api';
import { FieldSelect } from './select';
import { Busy, Empty, ErrorNotice, Pager, Panel } from './shared';

type Bookmark = { id: string; kind: 'query' | 'chart'; title: string; job_id: string };
type Summary = { id: string; title: string; created_at: string };
type Dashboard = Summary & { charts: Bookmark[] };

export function AnalysisDashboards({ workspace, renderChart }: {
  workspace: Workspace; renderChart: (chart: Bookmark) => ReactNode;
}) {
  const client = useQueryClient();
  const base = '/workspaces/' + workspace.id + '/queries';
  const key = [workspace.id, 'analysis-dashboards'];
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState('');
  const [creating, setCreating] = useState(false);
  const [chartIds, setChartIds] = useState<string[]>([]);
  const intent = useRef<{ id: string; signature: string } | null>(null);
  const list = useQuery({
    queryKey: [...key, offset], queryFn: ({ signal }) => api<Page<Summary>>(base + '/dashboards?offset=' + offset, { signal }),
  });
  const active = selected || list.data?.items[0]?.id;
  const detail = useQuery({
    queryKey: [...key, 'detail', active], enabled: !!active,
    queryFn: ({ signal }) => api<Dashboard>(base + '/dashboards/' + active, { signal }),
  });
  const bookmarks = useInfiniteQuery({
    queryKey: [workspace.id, 'saved-analysis', 'dashboard-picker'], enabled: creating,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => api<Page<Bookmark>>(base + '/saved?offset=' + pageParam, { signal }),
    getNextPageParam: page => page.next_offset ?? undefined,
  });
  const options = bookmarks.data?.pages.flatMap(page => page.items.filter(item => item.kind === 'chart')) ?? [];
  const save = useMutation({
    mutationFn: (title: string) => {
      const body = { title, chart_ids: chartIds };
      const signature = JSON.stringify(body);
      if (intent.current?.signature !== signature) intent.current = { id: crypto.randomUUID(), signature };
      return api<Dashboard>(base + '/dashboards', post({ id: intent.current.id, ...body }));
    },
    onSuccess: item => {
      intent.current = null;
      client.setQueryData([...key, 'detail', item.id], item);
      setSelected(item.id); setOffset(0); setCreating(false); setChartIds([]);
      void client.invalidateQueries({ queryKey: key });
    },
  });
  return <Panel title="工作区仪表板" action={workspace.role !== 'viewer' &&
    <button type="button" className="ops-button" aria-expanded={creating} onClick={() => setCreating(!creating)}>
      {creating ? '关闭新建表单' : '新建仪表板'}
    </button>}>
    <div className="ops-stack">
      {creating && <form className="ops-form" onSubmit={event => {
        event.preventDefault();
        const title = String(new FormData(event.currentTarget).get('title') ?? '').trim();
        if (title && chartIds.length && !save.isPending) save.mutate(title);
      }}>
        <label>仪表板名称<input name="title" required maxLength={120} /></label>
        <fieldset className="ops-fieldset">
          <legend>冻结图表（已选 {chartIds.length}/4）</legend>
          {bookmarks.isPending && <Busy />}
          <ErrorNotice error={bookmarks.error} retry={() => void bookmarks.refetch()} />
          {bookmarks.isSuccess && options.length === 0 && <p className="ops-muted">先将查询结果保存为冻结图表。</p>}
          <div className="ops-form-grid ops-preview-table">
            {options.map(item => <label className="ops-checkbox break-all" key={item.id}>
              <input type="checkbox" checked={chartIds.includes(item.id)} disabled={chartIds.length === 4 && !chartIds.includes(item.id)}
                onChange={event => setChartIds(ids => event.target.checked ? [...ids, item.id] : ids.filter(id => id !== item.id))} />
              {item.title}
            </label>)}
          </div>
          {bookmarks.hasNextPage && <button className="ops-button ops-fit" type="button" disabled={bookmarks.isFetchingNextPage}
            onClick={() => void bookmarks.fetchNextPage()}>加载更多收藏</button>}
        </fieldset>
        <ErrorNotice error={save.error} />
        <button className="ops-button ops-primary ops-fit" type="submit" disabled={!chartIds.length || save.isPending}>
          {save.isPending ? '正在保存' : '保存仪表板'}
        </button>
      </form>}
      {list.isPending && <Busy />}
      <ErrorNotice error={list.error} retry={() => void list.refetch()} />
      {!creating && list.data?.items.length === 0 && <Empty title="还没有仪表板" />}
      {!!list.data?.items.length && <FieldSelect label="当前仪表板" value={active || null} searchable
        options={list.data.items.map(item => ({ id: item.id, label: item.title }))} onChange={setSelected} />}
      {list.data && <Pager offset={offset} next={list.data.next_offset} setOffset={next => { setOffset(next); setSelected(''); }} />}
      {active && detail.isPending && <Busy />}
      <ErrorNotice error={detail.error} retry={() => void detail.refetch()} />
      {detail.data && <div className="ops-form-grid">
        {detail.data.charts.map(chart => <article key={chart.id} aria-label={chart.title} className="ops-panel ops-form">
          <h3 className="font-semibold break-all">{chart.title}</h3>
          {renderChart(chart)}
        </article>)}
      </div>}
    </div>
  </Panel>;
}

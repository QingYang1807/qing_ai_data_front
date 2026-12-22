import type { Workspace } from './api';
import type { DataItem, DataPanel, DataSource, Exchange, Options } from './chat-api';
import { canOpenView, consoleSections, dashboardLink } from './navigation';

export type ChatBoard = Extract<DataPanel, { kind: 'workbench' }>;

export function lastSource(row?: Exchange): DataSource {
  const board = row?.context.panels?.filter(panel => panel.kind === 'workbench').at(-1);
  if (board) return board;
  if (row?.context.source) return { ...row.context.source, workbench_id: row.options.workbench_id ?? undefined };
  return {
    asset_id: row?.options.asset_id ?? undefined,
    dataset: row?.context.dataset,
    version: row?.options.dataset_version_id ?? undefined,
    workbench_id: row?.options.workbench_id ?? undefined,
  };
}

export function operatorRequest(panel: Extract<DataPanel, { kind: 'operator' }>) {
  const source = panel.version ? { dataset_version_id: panel.version } : { asset_id: panel.asset_id };
  return { capability: panel.operator, params: panel.params, ...source };
}

// Replacing a file must also replace its version and workbench, including explicit removal.
export function sourceOptions(source: DataSource): Pick<Options, 'asset_id' | 'dataset_version_id' | 'workbench_id'> {
  return {
    asset_id: source.asset_id ?? null,
    dataset_version_id: source.version ?? null,
    workbench_id: source.workbench_id ?? null,
  };
}

export function latestBoards(rows: Exchange[]) {
  const boards = new Map<string, ChatBoard>();
  for (const row of rows) {
    for (const panel of row.context.panels ?? []) {
      if (panel.kind === 'workbench') boards.set(panel.workbench_id, panel);
    }
  }
  return boards;
}

export function destination(workspace: Workspace, item: Partial<DataItem>) {
  const view = item.view ?? (item.dataset ? 'datasets' : item.job ? 'jobs' : item.operator ? 'operators'
    : item.run ? 'workflows' : item.asset_id ? 'assets' : undefined);
  if (!view || !consoleSections.includes(view) || !canOpenView(workspace, view)) return;
  const href = dashboardLink({
    workspace: workspace.id,
    view,
    asset: item.asset_id,
    dataset: item.dataset,
    version: item.version,
    workbench: item.workbench_id,
    operator: item.operator,
    job: item.job,
    run: item.run,
  });
  return { view, href };
}

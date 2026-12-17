import type { Asset, Workspace } from './api';

export type TrainingProject = {
  id: string; name: string; source_asset_id: string; source_name: string; source_sha256: string;
  prompt_column: string; answer_column: string; created_at: string; created_by: string;
  mode: 'personal' | 'team';
  counts: {
    total: number; open: number; pending: number; approved: number; approved_originals: number;
    excluded: number; blocked: number; reviewable: number;
  };
};

export type TrainingRelease = {
  id: string; version: number; created_by: string; created_at: string;
  eval_percent: number; train_count: number; eval_count: number; excluded_count: number;
  train: Asset; eval: Asset; manifest: Asset;
};

export function trainingPath(workspace: Workspace) {
  return '/workspaces/' + workspace.id + '/training-projects';
}

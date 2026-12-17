'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  KeyRound,
  Link2,
  Loader2,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { api, jsonRequest, type Workspace } from './api';
import { canOpenView, dashboardLink } from './navigation';
import { Busy, ErrorNotice } from './shared';
import './model-settings.css';

type ModelProfile = {
  source: 'system' | 'workspace';
  model: string;
  base_url: string;
  key_set: boolean;
  available: boolean;
  local: boolean;
};
type Probe = { model: string; latency_ms: number };
type Operation = 'test' | 'save' | 'restore';

export function ModelSettings({ workspace }: { workspace: Workspace }) {
  const path = '/workspaces/' + workspace.id + '/model-settings';
  const query = useQuery({
    queryKey: [workspace.id, 'model-settings'],
    queryFn: ({ signal }) => api<ModelProfile>(path, { signal }),
    refetchOnWindowFocus: false,
  });

  return (
    <div className="model-settings">
      <header>
        <h1>系统设置</h1>
        <p>管理「{workspace.name}」的 AI 模型连接。设置仅在当前工作区生效。</p>
      </header>
      {query.isPending && <Busy label="读取模型配置…" />}
      <ErrorNotice error={query.error} retry={() => void query.refetch()} />
      {query.data && <Connection key={workspace.id} workspace={workspace} path={path} current={query.data} />}
    </div>
  );
}

function Connection({ workspace, path, current }: { workspace: Workspace; path: string; current: ModelProfile }) {
  const client = useQueryClient();
  const key = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<{ base?: string; model?: string }>({});
  const [entered, setEntered] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const base = draft.base ?? current.base_url;
  const model = draft.model ?? current.model;
  const sameAddress = base.trim().replace(/\/+$/, '') === current.base_url.replace(/\/+$/, '');
  const reuse = sameAddress && current.key_set;
  const changed = entered || !sameAddress || model.trim() !== current.model;
  const custom = current.source === 'workspace';
  const action = useMutation({
    gcTime: 0,
    mutationFn: (operation: Operation): Promise<ModelProfile | Probe> => {
      if (operation === 'restore') return api<ModelProfile>(path, { method: 'DELETE' });
      // Keep credentials out of the query cache, mutation variables and persistent browser state.
      const secret = key.current?.value.trim();
      const body = { base_url: base.trim(), model: model.trim(), api_key: secret || undefined };
      if (operation === 'test') return api<Probe>(path + '/test', jsonRequest('POST', body));
      return api<ModelProfile & Probe>(path, jsonRequest('PUT', body));
    },
    onSuccess: (result) => {
      if (!('source' in result)) return;
      reset();
      client.setQueryData([workspace.id, 'model-settings'], result);
      void client.invalidateQueries({
        predicate: ({ queryKey }) =>
          queryKey.some(
            (part) =>
              typeof part === 'string' &&
              [
                'agent-model',
                'agent-status',
                'factory-caps',
                'operators',
                'job-operators',
                'workflow-source-operators',
              ].includes(part),
          ),
      });
    },
  });
  function reset() {
    if (key.current) key.current.value = '';
    setEntered(false);
    setDraft({});
    setConfirm(false);
  }
  function edit() {
    action.reset();
    setConfirm(false);
  }
  const testing = action.isPending && action.variables === 'test';
  const saving = action.isPending && action.variables === 'save';

  return (
    <div className="model-layout">
      <form
        className="model-connection"
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault();
          if (action.isPending || confirm) return;
          const button = (event.nativeEvent as SubmitEvent).submitter;
          action.mutate(button?.getAttribute('value') === 'save' ? 'save' : 'test');
        }}
      >
        <div className="model-title">
          <SlidersHorizontal size={19} aria-hidden="true" />
          <h2>模型连接</h2>
          {changed && <span>未保存</span>}
        </div>
        <fieldset disabled={action.isPending}>
          <label htmlFor="model-base">Base URL</label>
          <div className="model-field">
            <Link2 size={17} aria-hidden="true" />
            <input
              id="model-base"
              type="url"
              autoCapitalize="none"
              spellCheck={false}
              required
              maxLength={512}
              placeholder="https://api.example.com/v1"
              value={base}
              aria-describedby="model-base-tip"
              onChange={(event) => {
                edit();
                if (key.current) key.current.value = '';
                setEntered(false);
                setDraft({ ...draft, base: event.target.value });
              }}
            />
          </div>
          <p id="model-base-tip">
            填写兼容 OpenAI Chat Completions 的接口根地址，通常以 <code>/v1</code> 结尾。
            {current.local ? (
              <>
                连接本机 Ollama 可用 <code>http://localhost:11434/api</code>。
              </>
            ) : (
              '仅支持公网 HTTPS 地址。'
            )}
          </p>
          <label htmlFor="model-name">模型名称</label>
          <div className="model-field">
            <Bot size={18} aria-hidden="true" />
            <input
              id="model-name"
              required
              maxLength={160}
              autoCapitalize="none"
              spellCheck={false}
              placeholder="填写服务商提供的模型 ID"
              value={model}
              onChange={(event) => {
                edit();
                setDraft({ ...draft, model: event.target.value });
              }}
            />
          </div>
          <label htmlFor="model-secret">API Key</label>
          <div className="model-field">
            <KeyRound size={16} aria-hidden="true" />
            <input
              id="model-secret"
              ref={key}
              type="password"
              required={!reuse}
              maxLength={4096}
              autoComplete="new-password"
              aria-describedby="model-secret-tip"
              placeholder={reuse ? '留空沿用当前密钥' : '输入该服务的密钥'}
              onChange={(event) => {
                edit();
                setEntered(!!event.target.value);
              }}
            />
          </div>
          <p id="model-secret-tip">
            {!sameAddress ? '接口地址已更改，请重新填写密钥。' : '已保存的密钥不会回显。更换地址需重新填写。'}
            {current.local && (
              <>
                本机 Ollama 未设置密钥时可填 <code>ollama</code>。
              </>
            )}
          </p>
          <div className="model-callout">
            <ShieldCheck size={17} aria-hidden="true" />
            <span>测试和保存都会向模型发送一次简短测试请求，不包含业务文件。测试通过后才会更新配置。</span>
          </div>
          <div className="ops-actions">
            <button className="ops-button" type="submit" value="test">
              {testing ? <Loader2 size={16} className="animate-spin" /> : <Activity size={16} />}
              {testing ? '正在测试…' : '测试连接'}
            </button>
            <button className="ops-button ops-primary" type="submit" value="save" disabled={!changed}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              {saving ? '测试并保存中…' : '保存并启用'}
            </button>
            {changed && (
              <button
                className="ops-link"
                type="button"
                onClick={() => {
                  edit();
                  reset();
                }}
              >
                放弃修改
              </button>
            )}
          </div>
        </fieldset>
        {action.variables !== 'restore' && <ErrorNotice error={action.error} />}
        {action.isSuccess && (
          <p className="model-success" role="status">
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>
              {action.variables === 'restore'
                ? '已恢复系统默认配置。'
                : action.variables === 'save'
                  ? '已保存并启用。'
                  : '连接测试通过。'}
              {'latency_ms' in action.data &&
                action.data.model + ' · ' + action.data.latency_ms.toLocaleString() + ' ms'}
            </span>
          </p>
        )}
      </form>
      <aside aria-label="当前配置">
        <div className="model-active">
          <div className="model-title">
            <h2>当前生效</h2>
            <span>{custom ? '工作区自定义' : '系统默认'}</span>
          </div>
          <strong>{current.available ? current.model : '尚未配置模型'}</strong>
          {current.available && <p>{current.base_url}</p>}
          {custom && !current.key_set && <p role="alert">已保存的密钥不可用。请重新填写 API Key 并保存，或恢复系统默认配置。</p>}
          {canOpenView(workspace, 'factory') && (
            <Link className="ops-link" href={dashboardLink({ workspace: workspace.id, view: 'factory' })}>
              返回工作台 <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          )}
        </div>
        <section>
          <h3>生效范围</h3>
          <p>
            工作区 Agent、接入应用的委托、文本摘要和分类都会使用此连接。相关对话和处理所需的数据将发送给所选服务商。
          </p>
          <p>本地训练集拟题仍使用原有配置。</p>
        </section>
        {custom && (
          <section>
            {!confirm ? (
              <button
                type="button"
                className="ops-link"
                disabled={action.isPending}
                onClick={() => {
                  action.reset();
                  setConfirm(true);
                }}
              >
                <RotateCcw size={14} />
                恢复系统默认
              </button>
            ) : (
              <>
                <h3>恢复系统默认设置？</h3>
                <p>将清除当前工作区的自定义连接和密钥，放弃未保存的修改。</p>
                <div className="ops-actions">
                  <button
                    type="button"
                    className="ops-button ops-danger"
                    disabled={action.isPending}
                    onClick={() => action.mutate('restore')}
                  >
                    {action.isPending ? '正在恢复…' : '确认恢复'}
                  </button>
                  <button className="ops-button" type="button" disabled={action.isPending} onClick={edit}>
                    取消
                  </button>
                </div>
                <ErrorNotice error={action.error} />
              </>
            )}
          </section>
        )}
      </aside>
    </div>
  );
}
